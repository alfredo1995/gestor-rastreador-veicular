import { Prisma } from '@prisma/client'
import { prisma, sql, empty } from '../../config/database.js'
import { errors } from '../../core/response.js'
import { hojeComoDia } from '../../core/dates.js'
import { logger } from '../../utils/logger.js'
import { statusCounts } from '../../core/status-counts.js'
import { condicaoDoTermo } from '../../core/termo-de-busca.js'
import { parametros } from '../empresa/empresa.parametros.js'
import { apagarArquivo, gravarArquivo, type ArquivoRecebido } from './service-orders.anexos.js'
import {
  ESTADOS_VALIDOS,
  MOMENTO,
  ehFormaValida,
  formaSugerida,
  modeloDeChecklist,
  compararPassagens,
  type FormaDoVeiculo,
  type MomentoDoChecklist,
  type RespostaGravada,
} from './checklist.catalogo.js'
import { ativarPelaConclusaoDaOs, conferirAtivacaoInformada, diaInformadoComoData } from './ativacao-comercial.js'
import { medirTransmissao } from './transmissao.js'
import { exigeMontagem } from './tipo-de-servico.catalogo.js'
import { coordenadasDoAtendimento } from './mapa-do-atendimento.js'
import { type Geolocalizacao } from './geolocalizacao.js'
import {
  exigirClienteDoTenant,
  exigirVeiculoDoTenant,
  exigirInstaladorDoTenant,
  exigirVendedorDoTenant,
  exigirPontoDeInstalacaoDoTenant,
  exigirDispositivoDoTenant,
} from '../../core/vinculos.js'

const FILLABLE = [
  'tipo_servico', 'client_id', 'vehicle_id', 'device_id', 'installer_id',
  // O contrato que originou a ordem. Nulo em ordem aberta a mao — que segue
  // sendo caso legitimo (manutencao, retirada, correcao administrativa).
  'contract_id',
  // Onde o servico foi prestado, e quem vendeu. Ate 27/08/2026 o relatorio
  // atribuia a ordem ao ponto procurando o NOME dele dentro de `endereco`.
  // Ver prisma/sql/2026-08-27-os-ponto-e-vendedor.sql.
  'installation_point_id', 'seller_id',
  // `hora_agendada` entrou aqui em 05/10/2026, junto com o campo no schema do
  // controller: ela estava na tabela e na tela, mas nao neste `pick` — e o que
  // nao esta aqui nao e gravado. Ver o comentario em `createSchema`.
  'endereco', 'valor', 'data_agendada', 'hora_agendada', 'descricao_problema', 'observacoes',
] as const
const UPDATABLE = [...FILLABLE, 'status'] as const

function pick<K extends string>(input: Record<string, unknown>, fields: readonly K[]): Record<K, unknown> {
  const out = {} as Record<K, unknown>
  for (const f of fields) if (f in input) out[f] = input[f]
  return out
}

const CHAVES_ESTRANGEIRAS = [
  'client_id', 'vehicle_id', 'device_id', 'installer_id', 'contract_id',
  'installation_point_id', 'seller_id',
] as const

function coerceFKs(data: Record<string, unknown>): void {
  for (const f of CHAVES_ESTRANGEIRAS) {
    // AUSENTE nao e nulo, e a diferenca e o que separa "nao mexer" de
    // "limpar". Sem esta linha, o laco percorre todas as chaves e grava nulo
    // nas que nem vieram no corpo — uma edicao de observacao apagaria cliente,
    // veiculo, instalador, ponto e vendedor de uma vez. Antes o `delete` de
    // valor nulo tornava isso inofensivo por acidente; ao fazer o nulo LIMPAR,
    // deixou de ser. Ha teste so para isto.
    if (!(f in data)) continue
    const v = data[f]
    if (v != null && v !== '' && typeof v !== 'bigint') {
      data[f] = BigInt(v as string | number)
    } else if (v == null || v === '') {
      // NULO EXPLICITO LIMPA o vinculo, e ate 27/08/2026 ele era descartado.
      //
      // A tela manda SEMPRE a chave (`installer_id: form.installer_id ?
      // Number(...) : null`), entao apagar o campo aqui tornava impossivel
      // desatribuir: quem escolhesse "nenhum" via a tela salvar sem erro e o
      // tecnico anterior continuava na ordem. Distinguir "ausente" de "nulo"
      // ja e trabalho do `pick`, que so copia a chave que veio no corpo — e o
      // unico chamador interno (`os-da-assinatura`) omite por espalhamento,
      // nunca manda nulo. Ver o teste em service-orders.vinculos.test.ts.
      data[f] = null
    }
  }
  if (data.data_agendada && typeof data.data_agendada === 'string') {
    data.data_agendada = new Date(data.data_agendada)
  }
}

/**
 * Toda chave estrangeira que veio do CORPO pertence a esta empresa?
 *
 * ─── Por que passou a existir aqui ───────────────────────────────────
 *
 * `core/vinculos.ts` documenta sete modulos em que o mesmo defeito apareceu:
 * a rota confere que o REGISTRO e do tenant, grava o id que veio no corpo sem
 * conferir nada, e a listagem depois resolve o nome por `LEFT JOIN`. Isso
 * transforma a tela num oraculo enumeravel de nome e telefone de outra
 * empresa.
 *
 * Ordens de servico eram o OITAVO caso, e ninguem tinha notado: `list()` faz
 * `LEFT JOIN installers i ON i.id = so.installer_id` e devolve `installer_nome`
 * — bastava gravar o id de um instalador alheio e abrir a listagem.
 *
 * Descoberto ao acrescentar `seller_id` e `installation_point_id`: validar so
 * as duas novas ao lado de tres antigas sem validacao seria indefensavel.
 *
 * Nulo passa em todas: o vinculo e opcional, e limpar e caso legitimo.
 */
async function exigirVinculosDoTenant(
  data: Record<string, unknown>,
  tenantId: number
): Promise<void> {
  const id = (f: string): bigint | null => (data[f] as bigint | null | undefined) ?? null
  await Promise.all([
    exigirClienteDoTenant(id('client_id'), tenantId),
    exigirVeiculoDoTenant(id('vehicle_id'), tenantId),
    exigirInstaladorDoTenant(id('installer_id'), tenantId),
    exigirVendedorDoTenant(id('seller_id'), tenantId),
    exigirPontoDeInstalacaoDoTenant(id('installation_point_id'), tenantId),
    exigirDispositivoDoTenant(id('device_id'), tenantId),
  ])
}

export interface ListParams {
  tenantId: number
  page: number
  per_page: number
  search?: string
  status?: string
  tipo_servico?: string
  client_id?: number
  /** Escopo do tecnico: so as ordens deste instalador. Ver `instaladorDaSessao`. */
  installer_id?: bigint | null
}

// O escopo do tecnico (so as ordens dele) mora em `core/escopo-do-dono.ts`
// desde 26/09/2026; aqui chega apenas o `installer_id` ja resolvido.

/**
 * A BUSCA DA LISTA DE ORDENS — a mesma da Agenda, pelo mesmo helper.
 *
 * ─── O que havia ──────────────────────────────────────────────────
 *
 * `UPPER(so.numero_os) LIKE ... OR UPPER(c.nome) LIKE ...`: numero da ordem
 * e nome do cliente, nada mais. Quem tinha a PLACA na mao — que e o que o
 * cliente diz ao telefone — nao achava a ordem; quem procurava pelo tecnico,
 * pelo endereco ou pelo telefone, idem. E o `UPPER` resolvia maiuscula e so:
 * "jose" continuava sem achar "JOSÉ", e "43999887766" sem achar
 * "(43) 99988-7766", porque o cadastro guarda a mascara.
 *
 * Pedido do dono em 08/10/2026, logo depois da barra da Agenda: "colocar a
 * mesma barra de pesquisa nas ordens de servico". Mesma barra quer dizer a
 * mesma CAPACIDADE — e ela mora em `core/termo-de-busca.ts`, com os tres
 * tropecos (maiuscula, acento, mascara) documentados e testados num lugar
 * so. Duas implementacoes da mesma busca divergem na primeira correcao.
 *
 * ─── Onde procura, e por que cada coluna ──────────────────────────
 *
 * Tudo que alguem consegue lembrar de cabeca ao procurar uma ordem: o
 * numero, o cliente (nome e fantasia), a PLACA e o modelo do veiculo, o
 * tecnico, o ponto de instalacao, o vendedor, o endereco do atendimento, o
 * tipo de servico, a nota e o problema relatado. Telefone e documento entram
 * pelos digitos.
 */
function filtroDaBusca(search: string | undefined): Prisma.Sql | null {
  return search
    ? condicaoDoTermo(search, {
      texto: [
        'so.numero_os', 'c.nome', 'c.nome_fantasia', 'v.placa', 'v.modelo',
        'i.nome', 'ip.nome', 's.nome', 'so.endereco', 'so.tipo_servico',
        'so.observacoes', 'so.descricao_problema',
      ],
      digitos: ['c.telefone', 'c.whatsapp', 'c.cpf_cnpj'],
    })
    : null
}

export async function list(p: ListParams) {
  const tid = BigInt(p.tenantId)

  const busca = filtroDaBusca(p.search)
  const filterSearch = busca ? sql`AND ${busca}` : empty
  const filterStatus = p.status ? sql`AND so.status = ${p.status}` : empty
  const filterTipo = p.tipo_servico ? sql`AND so.tipo_servico = ${p.tipo_servico}` : empty
  const filterClient = p.client_id ? sql`AND so.client_id = ${BigInt(p.client_id)}` : empty
  const filterInstalador = p.installer_id ? sql`AND so.installer_id = ${p.installer_id}` : empty

  /*
   * A CONTAGEM precisa dos MESMOS JOINs da listagem.
   *
   * Ate aqui ela so juntava `clients`, porque a busca so olhava duas colunas.
   * Com a placa e o tecnico no filtro, um `COUNT` sem esses joins quebra a
   * consulta — e o estrago nao seria so um erro: `total` alimenta o "ha mais
   * do que isto" da tela, entao contagem e lista precisam responder a MESMA
   * pergunta. Duas consultas com filtros diferentes dariam um total que nao
   * bate com o que esta na tela, sem erro nenhum.
   */
  const juncoes = sql`
    LEFT JOIN clients c ON c.id = so.client_id AND c.tenant_id = so.tenant_id
    LEFT JOIN vehicles v ON v.id = so.vehicle_id AND v.tenant_id = so.tenant_id
    LEFT JOIN installers i ON i.id = so.installer_id AND i.tenant_id = so.tenant_id
    LEFT JOIN installation_points ip ON ip.id = so.installation_point_id AND ip.tenant_id = so.tenant_id
    LEFT JOIN sellers s ON s.id = so.seller_id AND s.tenant_id = so.tenant_id
  `

  const totalRows = await prisma.$queryRaw<Array<{ total: bigint }>>(sql`
    SELECT COUNT(*) AS total
    FROM service_orders so
    ${juncoes}
    WHERE so.tenant_id = ${tid} ${filterSearch} ${filterStatus} ${filterTipo} ${filterClient} ${filterInstalador}
  `)
  const total = Number(totalRows[0]?.total ?? 0)

  const [items, counts] = await Promise.all([
    prisma.$queryRaw(sql`
      SELECT so.*, c.nome AS client_nome,
             v.placa AS vehicle_placa, v.modelo AS vehicle_modelo,
             -- As duas colunas de tipo, para a tela escolher o icone do
             -- veiculo. Com tipo_veiculo preenchido, tipo fica no default
             -- "carro" e sozinho erraria 98 veiculos. Ver utils/tipoDoVeiculo.js.
             v.tipo AS vehicle_tipo, v.tipo_veiculo AS vehicle_tipo_veiculo,
             v.cor AS vehicle_cor,
             i.nome AS installer_nome,
             ip.nome AS ponto_nome, s.nome AS seller_nome
      FROM service_orders so
      -- Pelo ID, e nao pelo nome dentro do endereco: era assim que o
      -- relatorio adivinhava o ponto ate 27/08/2026.
      ${juncoes}
      WHERE so.tenant_id = ${tid} ${filterSearch} ${filterStatus} ${filterTipo} ${filterClient} ${filterInstalador}
      ORDER BY so.created_at DESC
      LIMIT ${p.per_page} OFFSET ${(p.page - 1) * p.per_page}
    `),
    statusCounts(prisma, 'service_orders', p.tenantId, ['aberta', 'agendada', 'em_andamento', 'aguardando_peca', 'concluida', 'cancelada']),
  ])
  return { items, total, counts }
}

export async function findOrFail(id: number, tenantId: number) {
  const o = await prisma.service_orders.findFirst({
    where: { id: BigInt(id), tenant_id: BigInt(tenantId) },
  })
  if (!o) throw errors.notFound('Ordem de serviço não encontrada.')
  return o
}

/**
 * Estados em que a ordem TERMINOU. Dali ela nao sai, e nada nela muda.
 *
 * ─── O defeito (analise de 17/09/2026) ───────────────────────────────
 *
 * Nenhuma funcao conferia o status atual antes de agir:
 *
 *   - `concluir` concluia ordem CANCELADA — e concluir ativa a placa e gera
 *     comissao (`ativacao-comercial.ts`), entao uma ordem cancelada passava a
 *     cobrar do cliente;
 *   - `POST /agenda/os/:id/start` devolvia uma ordem concluida para
 *     `em_andamento`, e o `PUT` para `aberta`; concluida de novo, ela ganhava
 *     outra `data_conclusao` (e mudava de mes no fechamento do tecnico) e o
 *     cliente recebia outro aviso de conclusao;
 *   - o `DELETE` cancelava ordem ja concluida, tirando o valor do fechamento
 *     do tecnico com a placa continuando ativa;
 *   - check-list, fotos e assinatura seguiam editaveis depois de concluida — e
 *     reassinar APAGA o arquivo anterior. A prova do estado do veiculo, que e
 *     o que se consulta numa reclamacao de avaria, podia ser reescrita depois.
 *
 * A tela web ja escondia esses botoes numa ordem encerrada; a API aceitava.
 *
 * Reabrir uma ordem encerrada NAO existe de proposito: desfazer uma conclusao
 * teria de desfazer ativacao e comissao junto, e isso e decisao de negocio que
 * ainda nao foi tomada. Ate la, o erro diz o que aconteceu em vez de deixar o
 * dado mudar em silencio.
 */
export const STATUS_ENCERRADOS = ['concluida', 'cancelada'] as const

export function exigirOrdemAberta(ordem: { status: string }, acao: string): void {
  if ((STATUS_ENCERRADOS as readonly string[]).includes(ordem.status)) {
    throw errors.unprocessable(`Ordem de serviço ${ordem.status}: não e possível ${acao}.`)
  }
}

export async function show(id: number, tenantId: number) {
  const order = await findOrFail(id, tenantId)
  const tid = BigInt(tenantId)

  const [client, vehicle, installer, items, photos, checklists, installation_point] = await Promise.all([
    order.client_id
      ? prisma.clients.findFirst({
          where: { id: order.client_id, tenant_id: tid },
          select: { id: true, nome: true, cpf_cnpj: true, telefone: true, email: true },
        })
      : null,
    order.vehicle_id
      ? prisma.vehicles.findFirst({
          where: { id: order.vehicle_id, tenant_id: tid },
          // `tipo_veiculo`, `tipo`, `cor` e `ano` sao o que o DESENHO do
          // veiculo usa (forma pelo tipo, cor pela cor cadastrada). Sem eles o
          // detalhe da ordem caia no reserva e desenhava carro cinza para
          // qualquer coisa — inclusive para moto e caminhao. Ver
          // `components/IconeDoVeiculo.jsx` e `utils/tipoDoVeiculo.js`.
          select: {
            id: true, placa: true, marca: true, modelo: true,
            tipo_veiculo: true, tipo: true, cor: true, ano: true,
          },
        })
      : null,
    order.installer_id
      ? prisma.installers.findFirst({
          where: { id: order.installer_id, tenant_id: tid },
          select: { id: true, nome: true, telefone: true },
        })
      : null,
    prisma.service_order_items.findMany({ where: { service_order_id: BigInt(id), tenant_id: tid } }),
    prisma.service_order_photos.findMany({ where: { service_order_id: BigInt(id), tenant_id: tid } }),
    prisma.service_order_checklists.findMany({
      where: { service_order_id: BigInt(id), tenant_id: tid },
    }),
    // O PONTO vem no detalhe porque e para la que o tecnico vai (22/09/2026).
    // A lista de pontos e da gestao e fica fechada a ele — ela traz
    // `valor_por_instalacao`, que e o que a empresa paga ao ponto. Aqui sai so
    // o que serve para chegar e ser atendido.
    order.installation_point_id
      ? prisma.installation_points.findFirst({
          where: { id: order.installation_point_id, tenant_id: tid },
          // `latitude`/`longitude` entraram em 06/10/2026: e com elas que a
          // ficha desenha o ponto no mapa, e para o tecnico em campo o mapa e
          // a parte que resolve. Nao sao dado sensivel — sao o endereco que ja
          // esta duas linhas acima, em outra forma.
          select: {
            id: true, nome: true, responsavel: true, endereco: true,
            cidade: true, estado: true, telefone: true,
            latitude: true, longitude: true,
          },
        })
      : null,
  ])
  const montagem = await montagemDaOrdem(order.vehicle_id, tid)

  // A comparacao sai JUNTO com o detalhe, e nao numa rota a parte.
  //
  // Ela e a resposta para "a instalacao quebrou alguma coisa?", e quem abre a
  // OS depois de uma reclamacao esta perguntando exatamente isso. Numa rota
  // separada, so quem soubesse que ela existe encontraria — e o valor das duas
  // passagens e justamente nao depender de alguem conferir 21 pares a mao.
  //
  // Nao custa consulta nova: as linhas ja vieram acima.
  const comparacao = compararPassagens(checklists as unknown as RespostaGravada[])

  return { ...order, client, vehicle, installer, installation_point, montagem, items, photos, checklists, comparacao }
}

/**
 * O conjunto que a gestao montou para esta placa — o que o TECNICO confere.
 *
 * Quem monta (rastreador + chip + placa) e a gestao, em Montar Veiculo; o
 * tecnico nao monta, ele RECEBE o conjunto e confere, na mao, se o IMEI e o
 * ICCID da tela sao os do equipamento que levou (decisao do dono, 22/09/2026).
 * Ate aqui o dado so existia na tela de montagem, fechada a ele: o tecnico
 * instalava sem ter como saber se o aparelho no carro era o do cadastro — e o
 * que a plataforma rastreia e o IMEI do cadastro.
 *
 * So campos de identificacao e instalacao: `valor`, `fornecedor` e dados de
 * compra ficam de fora, porque o detalhe da OS e aberto pelo tecnico.
 */
async function montagemDaOrdem(vehicleId: bigint | null, tid: bigint) {
  if (!vehicleId) return null
  const m = await prisma.device_assignments.findFirst({
    where: { tenant_id: tid, vehicle_id: vehicleId, status: 'ativo' },
    orderBy: { id: 'desc' },
    select: { id: true, device_id: true, chip_id: true, data_instalacao: true, service_order_id: true },
  })
  if (!m) return null
  const [device, chip] = await Promise.all([
    prisma.devices.findFirst({
      where: { id: m.device_id, tenant_id: tid },
      select: {
        id: true, imei: true, identificador: true, modelo: true, fabricante: true,
        tecnologia: true, local_instalacao: true, info_instalacao: true,
      },
    }),
    m.chip_id
      ? prisma.chips.findFirst({
          where: { id: m.chip_id, tenant_id: tid },
          select: { id: true, iccid: true, linha: true, operadora: true, apn: true },
        })
      : null,
  ])
  return { ...m, device, chip }
}

export async function create(input: Record<string, unknown>, tenantId: number) {
  // `prefixo_numeracao` e `prazo_padrao_horas` estavam no cadastro da empresa
  // desde a v6.3.0 e ninguem os lia: o prefixo era 'OS-' escrito aqui, e o
  // prazo nao existia em lugar nenhum. Quem trocasse o prefixo na tela veria
  // a proxima ordem sair com 'OS-' assim mesmo.
  const cfg = await parametros(tenantId, [
    'prefixo_numeracao', 'prazo_padrao_horas', 'valor_instalacao_padrao',
  ])
  const prefixo = String(cfg.prefixo_numeracao ?? 'OS').trim() || 'OS'

  const maxRow = await prisma.service_orders.aggregate({
    where: { tenant_id: BigInt(tenantId) },
    _max: { id: true },
  })
  const lastId = Number(maxRow._max.id ?? 0)
  const numero_os = `${prefixo}-${String(lastId + 1).padStart(6, '0')}`

  const data = pick(input, FILLABLE)
  coerceFKs(data)
  await exigirVinculosDoTenant(data, tenantId)

  // Sem data marcada, a ordem nasce com o prazo de atendimento da empresa.
  // Antes ficava sem data nenhuma, e some da agenda do tecnico — que filtra
  // por dia. Ordem que ninguem ve e ordem que ninguem faz.
  //
  // O prazo vira DIA CIVIL, e nao um instante. `new Date(Date.now() + 48h)`
  // gravava a hora da criacao dentro da coluna — a agenda a le como dia UTC,
  // entao ordem aberta as 22h caia no dia SEGUINTE ao que "48 horas" significa
  // para quem abriu, e o dia da ordem passava a depender da hora do relogio.
  // Em producao da para ver o rastro: OS-000001 da empresa 1 esta agendada
  // para "2026-09-26 12:35", hora que ninguem escolheu. Ver core/dates.ts.
  if (!data.data_agendada) {
    const horas = Number(cfg.prazo_padrao_horas ?? 48)
    data.data_agendada = hojeComoDia(new Date(Date.now() + horas * 60 * 60 * 1000))
  }

  // Valor de instalacao da empresa, quando a ordem e de instalacao e ninguem
  // digitou preco. Antes o campo existia no cadastro e a ordem nascia com
  // valor zero — o que some do faturamento sem ninguem notar.
  const valorPadrao = Number(cfg.valor_instalacao_padrao ?? 0)
  if (data.tipo_servico === 'instalacao' && !data.valor && valorPadrao > 0) {
    data.valor = valorPadrao
  }

  // O endereco vira coordenada AQUI, uma vez, e nao a cada abertura de tela —
  // e o que faz o detalhe da ordem desenhar o atendimento no mapa mesmo quando
  // nao ha ponto de instalacao. Ver `mapa-do-atendimento.ts`.
  const mapa = await coordenadasDoAtendimento(data, tenantId)

  const ordem = await prisma.service_orders.create({
    data: {
      tenant_id: BigInt(tenantId),
      numero_os,
      status: 'aberta',
      ...data, ...mapa,
      tipo_servico: data.tipo_servico as string,
      client_id: (data.client_id as bigint),
      created_at: new Date(),
      updated_at: new Date(),
    } as Prisma.service_ordersUncheckedCreateInput,
  })

  await avisarCliente(tenantId, ordem, 'abertura')
  return ordem
}

/**
 * Ordem aberta NAO fica sem data — porque ordem sem data e ordem invisivel.
 *
 * Medido em 05/10/2026, montando o caso em producao: uma edicao mandando a
 * data em branco respondia 200, gravava `data_agendada: null`, e a ordem
 * sumia de TODA a agenda — nao existe dia nenhum onde ela apareca. Continuava
 * aberta e continuava na lista de Ordens de Servico, entao para quem monta a
 * agenda ela simplesmente "sumiu", sem erro e sem aviso. Era a outra metade
 * de "a agenda some ou se altera sozinho".
 *
 * A criacao ja nao permite isso: ordem sem data nasce com o prazo da empresa,
 * exatamente para nao sumir da agenda do tecnico. A edicao era a porta que
 * tinha ficado aberta — e a incoerencia entre as duas e o defeito.
 *
 * Tirar da agenda tem porta propria, que deixa rastro: cancelar a ordem.
 */
function recusarDataApagada(input: Record<string, unknown>): void {
  if (!('data_agendada' in input)) return // ausente = nao mexer, e isso e legitimo
  const v = input.data_agendada
  if (v === null || v === '') {
    throw errors.unprocessable('A ordem precisa de uma data agendada. Para tirá-la da agenda, cancele a ordem.')
  }
}

export async function update(id: number, tenantId: number, input: Record<string, unknown>) {
  const ordem = await findOrFail(id, tenantId)
  exigirOrdemAberta(ordem, 'editar')
  recusarDataApagada(input)
  const data = pick(input, UPDATABLE)
  coerceFKs(data)
  await exigirVinculosDoTenant(data, tenantId)
  // So mexe no mapa se o endereco (ou o cliente, que da a cidade) mudou, ou se
  // a ordem AINDA NAO TEM coordenada — a funcao devolve `{}` nos outros casos.
  // Espalhar `latitude: null` numa edicao de status apagaria o mapa de uma
  // ordem que ja o tinha; e nao tentar de novo deixava a ordem sem mapa para
  // sempre, embaixo de uma tela que manda salvar de novo. Por isso a coordenada
  // atual entra na conta — ver `mapa-do-atendimento.ts`.
  const mapa = await coordenadasDoAtendimento(data, tenantId, {
    endereco: ordem.endereco, client_id: ordem.client_id, latitude: ordem.latitude,
  })
  return prisma.service_orders.update({
    where: { id: BigInt(id) },
    data: { ...data, ...mapa, updated_at: new Date() } as Prisma.service_ordersUncheckedUpdateInput,
  })
}

// ============================================================
// CONCLUSAO
//
// Havia DOIS caminhos para concluir a mesma OS, e eles faziam coisas
// diferentes:
//
//   POST /agenda/os/:id/finish     gravava assinatura, observacao e DISPARAVA
//                                  a pesquisa de NPS
//   POST /service-orders/:id/finish  so trocava o status
//
// O primeiro e o que o aplicativo do tecnico usa; o segundo e o que a API
// oferece a qualquer outro cliente. Concluir pelo painel e concluir pelo app
// deixavam o banco em estados diferentes, e nenhum teste apontava isso porque
// cada rota era testada contra si mesma.
//
// Alem disso, os tres parametros que a empresa configura em Configuracoes >
// Ordens de Servico — `exigir_checklist`, `minimo_fotos` e
// `exigir_assinatura_cliente` — apareciam na tela, eram gravados, e NENHUMA
// linha de codigo os lia. Quem ligasse "exigir assinatura do cliente"
// acreditaria que ninguem fecha OS sem assinar. Fechava.
//
// Agora ha um caminho so, e ele e quem confere.
// ============================================================

export interface PendenciaDeConclusao {
  /**
   * `montagem` e `veiculo` NAO dependem de configuracao da empresa, e as
   * outras quatro dependem.
   *
   * As quatro primeiras a empresa liga e desliga em Configuracoes › Ordens de
   * Servico — sao politica. As duas ultimas sao o FLUXO: nao se termina uma
   * instalacao sem ter montado o equipamento, e nao se monta sem saber em qual
   * veiculo. Deixar isso configuravel permitiria desligar a unica coisa que
   * garante que a placa saia da instalacao com data de ativacao.
   */
  chave: 'checklist' | 'checklist_depois' | 'fotos' | 'assinatura' | 'itens' | 'montagem' | 'veiculo'
  mensagem: string
}

/**
 * O que falta para esta OS poder ser concluida, segundo o que a empresa exige.
 *
 * Devolve a lista inteira, e nao para no primeiro problema: o tecnico esta na
 * rua e cada ida e volta custa tempo. Saber de uma vez que faltam a assinatura
 * E duas fotos e melhor que descobrir uma por vez.
 */
/**
 * Conta contra o MODELO, e nao contra "tem alguma linha gravada". Uma resposta
 * so passaria por check-list preenchido, e a exigencia existe justamente para
 * que nenhum ponto fique sem resposta.
 */
function faltaChecklist(
  forma: unknown,
  respondidos: number,
  momento: MomentoDoChecklist = MOMENTO.ANTES
): PendenciaDeConclusao | null {
  // O texto diz QUAL passagem falta. Com duas, "Checklist nao preenchido" sem
  // qualificacao manda o tecnico conferir a que ele ja fez.
  // Acento a mao: a guarda de acentos ve a linha que ENTREGA o texto
  // (`mensagem:`, `errors.*`, `success(`), e aqui a frase e montada antes, num
  // `const`. Nao da para saber, de fora, que um literal guardado numa variavel
  // vai virar tela — e chutar renomearia codigo. Ver o print de 06/10/2026:
  // "Checklist ANTES da instalacao nao preenchido" era o que o tecnico lia.
  const qual = momento === MOMENTO.DEPOIS
    ? 'Checklist DEPOIS da instalação'
    : 'Checklist ANTES da instalação'
  const chave: PendenciaDeConclusao['chave'] =
    momento === MOMENTO.DEPOIS ? 'checklist_depois' : 'checklist'

  if (!ehFormaValida(forma)) return { chave, mensagem: `${qual} não preenchido.` }

  const esperados = modeloDeChecklist(forma).length
  if (respondidos >= esperados) return null
  return {
    chave,
    mensagem: `${qual} incompleto: ${respondidos} de ${esperados} itens respondidos.`,
  }
}

/**
 * Conta SO o que a empresa exige — quem nao pede foto nao paga a contagem de
 * fotos. Sao tres consultas no pior caso, e nenhuma no caso comum (nenhuma
 * exigencia ligada).
 */
async function contarOQueAEmpresaExige(
  onde: { service_order_id: bigint; tenant_id: bigint },
  exige: {
    exigirChecklist: boolean; exigirChecklistDepois: boolean
    minimoFotos: number; exigirItens: boolean
  }
): Promise<{ antes: number; depois: number; fotos: number; itens: number }> {
  // A contagem e POR PASSAGEM, e nao do total de linhas da ordem.
  //
  // Somando as duas, um tecnico que preenchesse SO o depois fecharia a
  // exigencia do antes: 21 linhas gravadas, 21 esperadas, conta batida — e a
  // vistoria de chegada, que e a prova de avaria preexistente, nunca teria
  // sido feita. O total nao distingue as duas coisas.
  const [antes, depois, fotos, itens] = await Promise.all([
    exige.exigirChecklist
      ? prisma.service_order_checklists.count({ where: { ...onde, momento: MOMENTO.ANTES } })
      : 0,
    exige.exigirChecklistDepois
      ? prisma.service_order_checklists.count({ where: { ...onde, momento: MOMENTO.DEPOIS } })
      : 0,
    exige.minimoFotos > 0 ? prisma.service_order_photos.count({ where: onde }) : 0,
    exige.exigirItens ? prisma.service_order_items.count({ where: onde }) : 0,
  ])
  return { antes, depois, fotos, itens }
}

export async function pendenciasParaConcluir(
  id: number,
  tenantId: number
): Promise<PendenciaDeConclusao[]> {
  const ordem = await findOrFail(id, tenantId)
  const onde = { service_order_id: BigInt(id), tenant_id: BigInt(tenantId) }

  const regras = await parametros(tenantId, [
    'exigir_checklist', 'exigir_checklist_depois', 'minimo_fotos',
    'exigir_assinatura_cliente', 'permitir_finalizar_sem_itens',
  ])
  const exigirChecklist = Boolean(regras.exigir_checklist)
  const exigirChecklistDepois = Boolean(regras.exigir_checklist_depois)
  const minimoFotos = Number(regras.minimo_fotos ?? 0)
  const exigirAssinatura = Boolean(regras.exigir_assinatura_cliente)
  const exigirItens = regras.permitir_finalizar_sem_itens === false

  const { antes, depois, fotos, itens } = await contarOQueAEmpresaExige(
    onde, { exigirChecklist, exigirChecklistDepois, minimoFotos, exigirItens }
  )

  const pendencias: Array<PendenciaDeConclusao | null> = [
    exigirChecklist ? faltaChecklist(ordem.checklist_forma, antes, MOMENTO.ANTES) : null,

    // A segunda passagem e o que prova que a instalacao nao quebrou nada. Fica
    // atras de parametro proprio (nasce desligado) porque e POLITICA da
    // empresa, e nao fluxo: ha quem so precise registrar avaria preexistente.
    // Ver v6.8.17 para a distincao entre as duas coisas.
    exigirChecklistDepois ? faltaChecklist(ordem.checklist_forma, depois, MOMENTO.DEPOIS) : null,

    minimoFotos > 0 && fotos < minimoFotos
      ? { chave: 'fotos', mensagem: `Envie ao menos ${minimoFotos} foto(s) da instalação. Enviada(s): ${fotos}.` }
      : null,

    exigirAssinatura && !ordem.assinatura
      ? { chave: 'assinatura', mensagem: 'Falta a assinatura do cliente.' }
      : null,

    exigirItens && itens === 0
      ? { chave: 'itens', mensagem: 'Informe ao menos um item ou material usado.' }
      : null,

    await faltaMontagem(ordem),
  ]

  return pendencias.filter((p): p is PendenciaDeConclusao => p !== null)
}

/**
 * Nao se termina uma instalacao sem ter montado o equipamento.
 *
 * ─── O fluxo, dito pelo dono em 26/08/2026 ───────────────────────────
 *
 *   cliente e venda -> contrato assinado -> OS de instalacao
 *     -> o tecnico instala, e e AI que a montagem nasce
 *       -> ativacao -> faturamento -> regua -> bloqueio
 *
 * A montagem (rastreador + chip + placa) nasce DURANTE a instalacao, na tela
 * Montar Veiculo. A OS fecha no fim dela.
 *
 * ─── Por que isto e uma PENDENCIA, e nao um aviso ────────────────────
 *
 * `ativarPelaConclusaoDaOs` procura a montagem ativa do veiculo quando a OS
 * fecha. Se o tecnico concluir ANTES de montar, ela grava `sem_montagem` e a
 * placa fica sem data de ativacao — que e o marco de onde nascem a primeira
 * fatura (pro rata, clausula 12.2) e a vigencia do contrato (13.1).
 *
 * Nada impedia a ordem errada, porque **a OS e a montagem nao se conhecem**:
 * nao ha coluna ligando as duas, e a ativacao adivinha o vinculo pelo
 * `vehicle_id`. Ate existir esse vinculo, barrar a conclusao e o que garante a
 * ordem — e barrar e melhor que avisar, porque aviso na resposta de uma API
 * que o aplicativo do tecnico consome nao e lido por ninguem.
 *
 * ─── Por que so instalacao ───────────────────────────────────────────
 *
 * Manutencao acontece em placa que ja tem montagem; retirada e o oposto de
 * montar. Exigir montagem nelas travaria OS legitima.
 *
 * Quem responde e `tipo-de-servico.catalogo.ts`, o MESMO lugar que decide o
 * efeito na cobranca — duas definicoes divergiriam no primeiro ajuste.
 *
 * E as duas perguntas nao dao a mesma resposta, o que so ficou claro ao
 * separa-las: a MIGRACAO ativa a placa e NAO exige montagem, porque migrar
 * pode ser apenas apontar para a nossa plataforma o aparelho que ja esta no
 * carro, sem ninguem ir a campo. Com uma pergunta so, ou a migracao nao
 * ativaria, ou passaria a travar por um equipamento que ninguem precisa
 * montar.
 */
async function faltaMontagem(
  ordem: { tipo_servico: string | null; vehicle_id: bigint | null; tenant_id: bigint }
): Promise<PendenciaDeConclusao | null> {
  if (!exigeMontagem(ordem.tipo_servico)) return null
  if (!ordem.vehicle_id) {
    return { chave: 'veiculo', mensagem: 'Vincule o veículo a esta ordem antes de concluir.' }
  }

  const montagem = await prisma.device_assignments.findFirst({
    where: { tenant_id: ordem.tenant_id, vehicle_id: ordem.vehicle_id, status: 'ativo' },
    select: { id: true },
  })
  if (montagem) return null

  return {
    chave: 'montagem',
    mensagem:
      'Monte o conjunto (rastreador + chip + placa) em Montar Veiculo antes de concluir. ' +
      'Sem a montagem a placa fica sem data de ativacao, e e dela que saem a primeira ' +
      'fatura e a vigencia do contrato.',
  }
}

export interface DadosDeConclusao {
  observacoes?: string | null
  /** Nome de quem assinou. A imagem entra por `registrarAssinatura`. */
  assinatura_nome?: string | null
  /**
   * Dia `AAAA-MM-DD` em que a prestacao passa a valer. Ausente = hoje.
   *
   * Existe para RECEBER uma base que ja estava instalada: sem ele a cobranca
   * so pode comecar no instante do clique. Quem pode informa-lo e o que
   * acontece se a data nao fizer sentido estao em
   * `ativacao-comercial.conferirAtivacaoInformada`.
   */
  ativado_em?: string | null
  /** Perfil de quem esta concluindo — so a gestao data a ativacao. */
  perfil?: string | null
}

/**
 * Conclui a OS. Unico caminho — a rota da agenda e a de service-orders chamam
 * esta funcao.
 *
 * `aoConcluir` existe para o NPS. Nao e por dependencia circular — `nps` nao
 * importa este modulo. E para que a pesquisa de satisfacao seja EXPLICITAMENTE
 * um efeito de quem chama, e nao uma surpresa escondida na conclusao: quem le
 * a rota ve o gancho, e quem concluir uma OS por outro caminho (uma correcao
 * administrativa, por exemplo) escolhe nao disparar pesquisa nenhuma.
 */
/**
 * A data de ativacao informada faz sentido? — conferida ANTES de concluir.
 *
 * Extraida de `concluir` so por tamanho; o motivo de rodar aqui, e nao depois
 * de gravar, esta em `ativacao-comercial.conferirAtivacaoInformada`: uma data
 * recusada no meio do caminho deixaria a OS fechada e a placa sem ativacao,
 * que e o estado que a ativacao comercial existe para acabar.
 */
/** O dia informado como `Date`, ou nada — e ai a ativacao e hoje. */
function dataInformadaDe(dados: DadosDeConclusao): Date | undefined {
  if (!dados.ativado_em) return undefined
  return diaInformadoComoData(dados.ativado_em)
}

async function conferirDataInformada(
  tenantId: number,
  ordem: { id: bigint; tipo_servico: string | null; vehicle_id: bigint | null },
  dados: DadosDeConclusao
): Promise<void> {
  if (!dados.ativado_em) return
  await conferirAtivacaoInformada({
    tenantId: BigInt(tenantId),
    ordem: { id: ordem.id, tipo_servico: ordem.tipo_servico ?? null, vehicle_id: ordem.vehicle_id ?? null },
    dia: dados.ativado_em,
    perfil: dados.perfil,
    hoje: hojeComoDia(),
  })
}

export async function concluir(
  id: number,
  tenantId: number,
  dados: DadosDeConclusao = {},
  aoConcluir?: (orderId: bigint) => Promise<void>
) {
  const antes = await findOrFail(id, tenantId)
  exigirOrdemAberta(antes, 'concluir')

  const pendencias = await pendenciasParaConcluir(id, tenantId)
  if (pendencias.length) {
    throw errors.unprocessable(pendencias.map((p) => p.mensagem).join(' '), { pendencias })
  }

  await conferirDataInformada(tenantId, antes, dados)

  // Condicional NO BANCO, e nao so a conferencia acima: dois toques em
  // "Concluir" (ou a rota da agenda e a de service-orders ao mesmo tempo)
  // passariam os dois pela leitura e concluiriam duas vezes — dois avisos ao
  // cliente e duas rodadas de ativacao. So um `updateMany` com o status na
  // condicao garante que exatamente um deles grava.
  const gravou = await prisma.service_orders.updateMany({
    where: { id: BigInt(id), tenant_id: BigInt(tenantId), status: { notIn: [...STATUS_ENCERRADOS] } },
    data: {
      status: 'concluida',
      data_conclusao: new Date(),
      observacoes: dados.observacoes ?? undefined,
      assinatura_nome: dados.assinatura_nome ?? undefined,
      updated_at: new Date(),
    } as Prisma.service_ordersUncheckedUpdateManyInput,
  })
  if (gravou.count === 0) {
    throw errors.unprocessable('Ordem de serviço já encerrada: não e possível concluir.')
  }
  const ordem = await findOrFail(id, tenantId)

  // ATIVACAO COMERCIAL — dentro de `concluir`, e nao como gancho opcional.
  //
  // O NPS e gancho porque quem conclui uma OS por correcao administrativa pode
  // legitimamente nao querer disparar pesquisa. A ativacao e o contrario: ela
  // E o significado de concluir uma instalacao. Deixar de fora por qual porta a
  // OS foi fechada devolveria o defeito original — placa instalada, OS fechada,
  // e o ERP sem saber que o servico comecou. Ver `ativacao-comercial.ts`.
  const ativacao = await ativarPelaConclusaoDaOs(
    BigInt(tenantId),
    {
      id: ordem.id,
      tipo_servico: ordem.tipo_servico ?? null,
      vehicle_id: ordem.vehicle_id ?? null,
    },
    new Date(),
    dataInformadaDe(dados)
  )

  await avisarCliente(tenantId, ordem, 'conclusao')

  if (aoConcluir) {
    // Falha do gancho nao desfaz a conclusao: a OS FOI concluida, e o tecnico
    // ja foi embora. Deixar a pesquisa de satisfacao derrubar isso trocaria um
    // problema pequeno (nao mandou NPS) por um grande (OS aberta para sempre).
    try { await aoConcluir(ordem.id) } catch { /* nao bloqueia a conclusao */ }
  }

  // A ativacao volta na resposta para a tela poder DIZER o que aconteceu.
  // Sem isso, concluir uma OS de instalacao sem montagem montada devolveria
  // sucesso liso, e a placa ficaria sem data de inicio sem ninguem saber.
  return { ...ordem, ativacao }
}

/** @deprecated Use `concluir`. Mantido so para nao quebrar chamada antiga. */
export const finish = concluir

/**
 * Avisa o cliente pela fila de WhatsApp, se a empresa pediu.
 *
 * `notificar_cliente_abertura` e `notificar_cliente_conclusao` estavam no
 * cadastro desde a v6.3.0 sem nada os lendo: quem ligasse acreditaria que o
 * cliente estava sendo avisado, e ninguem era.
 *
 * Enfileira, nao envia: quem entrega e o worker, que ja sabe repetir com
 * backoff. E nunca derruba o fluxo — a ordem foi criada ou concluida de
 * verdade, e falhar por causa de um aviso seria trocar um problema pequeno
 * por um grande.
 */
/**
 * Para quem mandar, ou `null` quando nao ha para quem.
 *
 * WhatsApp na frente do fixo: quando os dois existem e sao diferentes, o
 * primeiro e o que a pessoa cadastrou PARA receber mensagem. Menos de dez
 * digitos nao e telefone, e enfileirar assim so gera falha na fila.
 */
async function destinatarioDaOrdem(
  tenantId: number, clientId: bigint
): Promise<{ nome: string; numero: string } | null> {
  const cliente = await prisma.clients.findFirst({
    where: { id: clientId, tenant_id: BigInt(tenantId) },
    select: { nome: true, telefone: true, whatsapp: true },
  })
  if (!cliente) return null
  const numero = String(cliente.whatsapp || cliente.telefone || '').replace(/\D/g, '')
  return numero.length >= 10 ? { nome: cliente.nome, numero } : null
}

/** A assinatura da empresa so entra quando ha nome — senao sobra um traco solto. */
function textoDoAviso(
  momento: 'abertura' | 'conclusao', nome: string, os: string, empresa: string
): string {
  const assinatura = empresa ? ` — ${empresa}` : ''
  return momento === 'abertura'
    ? `Ola ${nome}, sua ordem de servico ${os} foi aberta. ` +
      `Avisaremos quando o tecnico estiver a caminho.${assinatura}`
    : `Ola ${nome}, sua ordem de servico ${os} foi concluida. ` +
      `Qualquer duvida, e so responder esta mensagem.${assinatura}`
}

async function avisarCliente(
  tenantId: number,
  ordem: { id: bigint; numero_os: string | null; client_id: bigint | null },
  momento: 'abertura' | 'conclusao'
): Promise<void> {
  try {
    const chave = momento === 'abertura' ? 'notificar_cliente_abertura' : 'notificar_cliente_conclusao'
    const cfg = await parametros(tenantId, [chave, 'empresa_nome'])
    if (!cfg[chave]) return
    if (!ordem.client_id) return

    const quem = await destinatarioDaOrdem(tenantId, ordem.client_id)
    if (!quem) return

    const texto = textoDoAviso(
      momento, quem.nome,
      ordem.numero_os ?? `#${ordem.id}`,
      String(cfg.empresa_nome ?? '').trim()
    )

    await prisma.whatsapp_queue.create({
      data: {
        tenant_id: BigInt(tenantId), numero: quem.numero, cliente_nome: quem.nome,
        texto, status: 'pendente', created_at: new Date(),
      },
    })
  } catch { /* aviso nao desfaz a ordem */ }
}

/**
 * Reabre uma ordem ENCERRADA — so o admin, e com motivo.
 *
 * Quando as travas de estado entraram (17/09/2026), reabrir deixou de existir:
 * `concluida` e `cancelada` viraram finais. Isso resolvia o defeito (qualquer
 * um reabria pelo PUT, sem registro) e criava outro problema — a ordem
 * concluida por engano ficava assim para sempre.
 *
 * Reabrir volta a existir com as tres condicoes que faltavam: perfil admin,
 * MOTIVO obrigatorio gravado em `motivos_de_acao`, e nada de silencio.
 *
 * O QUE REABRIR **NAO** DESFAZ, e precisa estar claro para quem clica: a
 * ativacao comercial da placa e a comissao do vendedor continuam como estao.
 * Desfaze-las seria mexer em cobranca ja emitida e em fechamento possivelmente
 * pago; isso e decisao de quem cuida do financeiro, na tela de Cobrancas e na
 * de Fechamentos. `data_conclusao` tambem fica: ela e o registro de quando a
 * ordem FOI concluida, e sera regravada se ela for concluida de novo.
 */
export async function reabrir(id: number, tenantId: number, motivo: string, usuarioId?: number) {
  const ordem = await findOrFail(id, tenantId)
  if (!(STATUS_ENCERRADOS as readonly string[]).includes(ordem.status)) {
    throw errors.unprocessable(`Ordem de serviço ${ordem.status}: so ordem encerrada pode ser reaberta.`)
  }

  const gravou = await prisma.service_orders.updateMany({
    where: { id: BigInt(id), tenant_id: BigInt(tenantId), status: { in: [...STATUS_ENCERRADOS] } },
    data: { status: 'em_andamento', updated_at: new Date() },
  })
  if (gravou.count === 0) throw errors.unprocessable('Ordem de serviço já foi reaberta.')

  // O motivo vai para a mesma tabela que a tela de Auditoria le. `POST` nao
  // passa pelo middleware `registrarMotivoDaAcao`, que so trata PUT/DELETE.
  await prisma.motivos_de_acao.create({
    data: {
      tenant_id: BigInt(tenantId),
      usuario_id: usuarioId ? BigInt(usuarioId) : null,
      entidade: 'service-orders',
      registro_id: String(id),
      acao: 'reabrir',
      motivo_tipo: 'reabertura_de_os',
      motivo_detalhe: motivo.slice(0, 500),
      created_at: new Date(),
    },
  })

  logger.warn(
    {
      evento: 'os_reaberta', tenant_id: tenantId, service_order_id: id,
      de: ordem.status, usuario_id: usuarioId ?? null,
    },
    'ordem de servico encerrada foi reaberta por um admin'
  )
  return findOrFail(id, tenantId)
}

export async function cancel(id: number, tenantId: number) {
  // Cancelar ordem CONCLUIDA tirava o valor do fechamento do tecnico e deixava
  // a placa ativa e cobrando. Ver `STATUS_ENCERRADOS`.
  exigirOrdemAberta(await findOrFail(id, tenantId), 'cancelar')
  const gravou = await prisma.service_orders.updateMany({
    where: { id: BigInt(id), tenant_id: BigInt(tenantId), status: { notIn: [...STATUS_ENCERRADOS] } },
    data: { status: 'cancelada', updated_at: new Date() },
  })
  if (gravou.count === 0) {
    throw errors.unprocessable('Ordem de serviço já encerrada: não e possível cancelar.')
  }
  return findOrFail(id, tenantId)
}

// ============================================================
// SUB-RESOURCES
// ============================================================

export async function addItem(orderId: number, tenantId: number, input: { descricao: string; valor?: number; quantidade?: number }) {
  exigirOrdemAberta(await findOrFail(orderId, tenantId), 'incluir item')
  return prisma.service_order_items.create({
    data: {
      tenant_id: BigInt(tenantId),
      service_order_id: BigInt(orderId),
      descricao: input.descricao,
      valor: input.valor ?? 0,
      quantidade: input.quantidade ?? 1,
      created_at: new Date(),
    },
  })
}

export async function removeItem(orderId: number, tenantId: number, itemId: number) {
  exigirOrdemAberta(await findOrFail(orderId, tenantId), 'remover item')
  await prisma.service_order_items.deleteMany({
    where: { id: BigInt(itemId), service_order_id: BigInt(orderId), tenant_id: BigInt(tenantId) },
  })
}

// ============================================================
// CHECK-LIST
// ============================================================

/**
 * Qual modelo de check-list esta OS usa, e os itens dele.
 *
 * A forma vem, em ordem: do que ja foi escolhido nesta OS, do tipo do veiculo
 * vinculado, e por fim do padrao. `vehicles.tipo_veiculo` e texto livre
 * preenchido pela consulta de placa de terceiro — por isso a leitura e por
 * palavra contida, e por isso o resultado e SUGESTAO: quem decide e o tecnico,
 * que esta olhando para o veiculo.
 */
export async function modeloParaOrdem(
  orderId: number,
  tenantId: number,
  /** Para o tecnico espiar o outro modelo antes de trocar. */
  formaPedida?: FormaDoVeiculo
) {
  const ordem = await findOrFail(orderId, tenantId)

  let forma: FormaDoVeiculo
  if (formaPedida) {
    forma = formaPedida
  } else if (ehFormaValida(ordem.checklist_forma)) {
    forma = ordem.checklist_forma
  } else {
    const veiculo = ordem.vehicle_id
      ? await prisma.vehicles.findFirst({
          where: { id: ordem.vehicle_id, tenant_id: BigInt(tenantId) },
          select: { tipo_veiculo: true },
        })
      : null
    forma = formaSugerida(veiculo?.tipo_veiculo)
  }

  return {
    forma,
    escolhida: ehFormaValida(ordem.checklist_forma),
    itens: modeloDeChecklist(forma),
  }
}

export interface RespostaDeChecklist {
  chave: string
  status: number
  observacao?: string | null
}

/**
 * Grava as respostas de UMA passagem. Substitui o conjunto DAQUELA passagem —
 * o tecnico salva o check-list de uma vez, e mesclar parcial deixaria resposta
 * velha de um item que ele mudou de ideia.
 *
 * ─── O `momento` no DELETE nao e detalhe ──────────────────────────────
 * Ate 27/08/2026 o apagar era por ordem, sem escopo de passagem. Assim que a
 * segunda passagem passou a existir, isso viraria destruicao de prova: salvar
 * o DEPOIS apagaria o ANTES, que e exatamente o registro que defende o
 * instalador da acusacao de ter quebrado o que ja estava quebrado.
 *
 * O filtro por `momento` e o que separa "substituir o que eu respondi agora"
 * de "apagar o que respondi na chegada". Ha teste so para isso.
 *
 * As respostas sao validadas CONTRA O MODELO: chave que nao existe no modelo e
 * recusada. Sem isso, um app desatualizado gravaria itens fantasmas e a
 * conferencia de "checklist completo" nunca fecharia a conta.
 *
 * O rotulo humano e gravado junto (`item`) e nao e lido do catalogo na hora de
 * exibir: o comprovante precisa dizer o que o tecnico viu NAQUELE dia, mesmo
 * que o texto do item mude depois.
 */
/**
 * Recusa resposta que nao pertence ao modelo, repetida, ou com estado invalido.
 *
 * Fora da funcao principal porque ela ja estava no teto de tamanho, e porque a
 * regra vale sozinha: um app desatualizado gravaria itens fantasmas e a
 * conferencia de "check-list completo" nunca fecharia a conta.
 */
function conferirRespostas(
  respostas: RespostaDeChecklist[],
  porChave: Map<string, { chave: string }>,
  forma: FormaDoVeiculo
): void {
  const vistas = new Set<string>()
  for (const r of respostas) {
    if (!porChave.has(r.chave)) {
      throw errors.unprocessable(`Item "${r.chave}" não existe no checklist de ${forma}.`)
    }
    if (vistas.has(r.chave)) throw errors.unprocessable(`Item "${r.chave}" respondido duas vezes.`)
    vistas.add(r.chave)
    if (!ESTADOS_VALIDOS.includes(r.status)) {
      throw errors.unprocessable(`Estado inválido para "${r.chave}".`)
    }
  }
}

export async function salvarChecklist(
  orderId: number,
  tenantId: number,
  forma: FormaDoVeiculo,
  respostas: RespostaDeChecklist[],
  momento: MomentoDoChecklist = MOMENTO.ANTES
) {
  // O check-list e a prova do estado do veiculo na chegada e na saida. Depois
  // de encerrada a ordem, regrava-lo e reescrever essa prova.
  exigirOrdemAberta(await findOrFail(orderId, tenantId), 'alterar o check-list')
  if (!respostas.length) throw errors.unprocessable('Informe as respostas do checklist.')

  const modelo = modeloDeChecklist(forma)
  const porChave = new Map(modelo.map((i) => [i.chave, i]))
  conferirRespostas(respostas, porChave, forma)

  const tid = BigInt(tenantId)
  const sid = BigInt(orderId)

  // Uma gravacao so, e nao uma por item: o tecnico salva 21 linhas de uma vez,
  // e 21 idas ao banco dentro de uma transacao seguram a conexao pelo tempo de
  // todas elas — em rede de celular, isso e o que faz o app parecer travado.
  const linhas = respostas.map((r) => {
    const item = porChave.get(r.chave)!
    return {
      tenant_id: tid,
      service_order_id: sid,
      chave: r.chave,
      item: `${item.grupo} · ${item.rotulo}`,
      status: r.status,
      observacao: r.observacao ?? null,
      momento,
      created_at: new Date(),
    } as Prisma.service_order_checklistsUncheckedCreateInput
  })

  return prisma.$transaction(async (tx) => {
    await tx.service_order_checklists.deleteMany({
      where: { service_order_id: sid, tenant_id: tid, momento },
    })
    await tx.service_order_checklists.createMany({ data: linhas })
    // A forma fica na OS, e nao inferida dos itens: e ela que diz quantas
    // respostas fecham o check-list na hora de concluir.
    await tx.service_orders.update({
      where: { id: sid },
      data: { checklist_forma: forma, updated_at: new Date() } as Prisma.service_ordersUncheckedUpdateInput,
    })
    return tx.service_order_checklists.findMany({
      where: { service_order_id: sid, tenant_id: tid, momento },
      orderBy: { id: 'asc' },
    })
  })
}

// ============================================================
// TESTE DE TRANSMISSAO
// ============================================================

/**
 * Pergunta a plataforma se o rastreador montado nesta placa esta falando, e
 * grava a resposta na ordem.
 *
 * A medicao inteira vive em `transmissao.ts`, inclusive a razao de o
 * resultado ter sete estados em vez de um booleano. Aqui fica so a decisao de
 * GRAVAR — que tem uma regra propria:
 *
 * ─── Ordem encerrada mede, mas nao regrava ───────────────────────────
 *
 * O que a coluna guarda e "o que se sabia quando o tecnico foi embora". Uma
 * conferencia feita uma semana depois responde outra pergunta: o aparelho
 * pode ter emudecido no caminho, ou ter sido arrancado num furto, e nenhuma
 * das duas coisas diz nada sobre a instalacao. Deixar a medicao nova
 * sobrescrever a antiga apagaria a unica prova de como a instalacao foi
 * entregue — e apagaria justamente no caso em que alguem foi conferir porque
 * havia reclamacao.
 *
 * Entao: enquanto a OS esta aberta, medir grava. Depois de encerrada, medir
 * responde e nao toca no registro. Diferente do check-list, que simplesmente
 * RECUSA alteracao (`exigirOrdemAberta`), porque la a escrita e o unico
 * efeito e aqui a leitura tem valor sozinha.
 */
export async function conferirTransmissao(id: number, tenantId: number) {
  const ordem = await findOrFail(id, tenantId)
  const medida = await medirTransmissao({
    id: ordem.id,
    tenant_id: ordem.tenant_id,
    vehicle_id: ordem.vehicle_id,
  })

  const encerrada = ordem.status === 'concluida' || ordem.status === 'cancelada'
  if (!encerrada) {
    await prisma.service_orders.update({
      where: { id: BigInt(id) },
      data: {
        transmissao_status: medida.status,
        // A frase medida cabe em 255; cortar aqui evita que uma mensagem de
        // erro longa da plataforma derrube a gravacao inteira.
        transmissao_detalhe: medida.mensagem.slice(0, 255),
        transmissao_em: medida.medido_em,
        // "Transmitindo DE ONDE?" — o veredito do local e a coordenada de onde
        // o aparelho reportou. A coordenada vai junto porque a distancia
        // sozinha nao permite reconstruir nada: "12 km" nao diz se o aparelho
        // estava no escritorio da empresa, e e essa a pergunta de quem for
        // investigar um IMEI trocado depois. Ver `local-da-instalacao.ts`.
        transmissao_local_status: medida.local.status,
        transmissao_distancia_m: medida.local.distancia_m,
        transmissao_latitude: medida.local.posicao?.latitude ?? null,
        transmissao_longitude: medida.local.posicao?.longitude ?? null,
        updated_at: new Date(),
      } as Prisma.service_ordersUncheckedUpdateInput,
    })
  }

  return { ...medida, registrado: !encerrada }
}

// ============================================================
// FOTOS E ASSINATURA
// ============================================================

/**
 * Anexa a foto. O arquivo vai para o disco e a linha guarda o caminho.
 *
 * Antes desta versao `addPhoto` recebia `arquivo` como STRING e gravava o que
 * viesse: nao havia rota de upload nenhuma no modulo, entao fotografar a
 * instalacao era impossivel de ponta a ponta — a coluna existia, a API
 * existia, e nao havia como colocar um byte de imagem la dentro.
 */
/** Metadados da foto: o que se sabe sobre ela alem do arquivo. */
export interface DadosDaFoto {
  descricao?: string | null
  geo?: Geolocalizacao
  /** 'antes', 'depois', ou ausente quando o tecnico nao classificou. */
  momento?: MomentoDoChecklist | null
}

export async function anexarFoto(
  orderId: number,
  tenantId: number,
  file: ArquivoRecebido,
  /**
   * O que se sabe sobre a foto alem do arquivo. Agrupados num objeto so porque
   * sao a mesma coisa — metadados do registro — e porque uma lista de seis
   * posicoes posicionais convida a trocar duas delas de lugar sem o compilador
   * reclamar: `descricao` e `momento` sao os dois texto.
   */
  dados: DadosDaFoto = {}
) {
  const { descricao } = dados
  const geo = dados.geo ?? { latitude: null, longitude: null, precisao_m: null }

  exigirOrdemAberta(await findOrFail(orderId, tenantId), 'anexar foto')
  const url = gravarArquivo(tenantId, orderId, 'foto', file)
  return prisma.service_order_photos.create({
    data: {
      tenant_id: BigInt(tenantId),
      service_order_id: BigInt(orderId),
      arquivo: url,
      descricao: descricao ?? null,
      // Onde o aparelho do tecnico disse estar. Nulo quando ele nao informou —
      // ver `geolocalizacao.ts` para o que estes numeros sao e nao sao.
      latitude: geo.latitude,
      longitude: geo.longitude,
      precisao_m: geo.precisao_m,
      momento: dados.momento ?? null,
      created_at: new Date(),
    },
  })
}

export async function fotoDaOrdem(orderId: number, tenantId: number, photoId: number) {
  await findOrFail(orderId, tenantId)
  const foto = await prisma.service_order_photos.findFirst({
    where: { id: BigInt(photoId), service_order_id: BigInt(orderId), tenant_id: BigInt(tenantId) },
  })
  if (!foto) throw errors.notFound('Foto não encontrada.')
  return foto
}

export async function removerFoto(orderId: number, tenantId: number, photoId: number) {
  exigirOrdemAberta(await findOrFail(orderId, tenantId), 'remover foto')
  const foto = await fotoDaOrdem(orderId, tenantId, photoId)
  await prisma.service_order_photos.delete({ where: { id: foto.id } })
  // Depois de apagar a linha: se o disco falhar, sobra arquivo orfao, que so
  // ocupa espaco. Na ordem inversa sobraria LINHA apontando para nada, que a
  // tela mostra como foto quebrada.
  apagarArquivo(foto.arquivo)
}

/**
 * Grava a assinatura do cliente como IMAGEM.
 *
 * O aplicativo pedia ao cliente DIGITAR o nome e guardava esse texto na coluna
 * `assinatura`. Texto digitado por quem esta segurando o celular do tecnico
 * nao prova nada — e a coluna tem 255 caracteres justamente porque nasceu para
 * caber um caminho de arquivo, nao um documento.
 *
 * Agora `assinatura` guarda o caminho do PNG e `assinatura_nome` guarda quem
 * assinou. Sao dados diferentes e passam a ter colunas diferentes.
 */
export async function registrarAssinatura(
  orderId: number,
  tenantId: number,
  file: ArquivoRecebido,
  nome?: string | null,
  geo: Geolocalizacao = { latitude: null, longitude: null, precisao_m: null }
) {
  const ordem = await findOrFail(orderId, tenantId)
  // Antes de gravar o arquivo: reassinar uma ordem encerrada APAGAVA a
  // assinatura que o cliente deu na conclusao (ver o fim desta funcao).
  exigirOrdemAberta(ordem, 'alterar a assinatura')
  const url = gravarArquivo(tenantId, orderId, 'assinatura', file)
  const atualizada = await prisma.service_orders.update({
    where: { id: BigInt(orderId) },
    data: {
      assinatura: url,
      assinatura_nome: nome ?? undefined,
      assinatura_latitude: geo.latitude,
      assinatura_longitude: geo.longitude,
      assinatura_precisao_m: geo.precisao_m,
      updated_at: new Date(),
    } as Prisma.service_ordersUncheckedUpdateInput,
  })
  // Reassinar substitui: o arquivo anterior perde qualquer utilidade e so
  // deixaria rastro do que foi corrigido.
  if (ordem.assinatura && ordem.assinatura !== url) apagarArquivo(ordem.assinatura)
  return atualizada
}
