import { parametros } from '../empresa/empresa.parametros.js'
import type { Prisma } from '@prisma/client'
import { prisma, sql } from '../../config/database.js'
import { errors } from '../../core/response.js'
import { gerarCodigoIndicacaoUnico } from '../../core/referral-code.js'
import {
  agruparCampo,
  chaveCrua,
  GRUPO_VAZIO,
  type DelegadoAgrupavel,
  type Grupo,
} from '../../core/facetas.js'
import { igual } from '../../core/busca.js'
import { padronizarCaixa } from '../../core/caixa-do-cadastro.js'
import { documentoJaUsado } from '../sync/conflito-de-identidade.js'
import { criarVeiculoDoCadastro } from './veiculo-do-cadastro.js'
import { condicaoDoTermo } from '../../core/termo-de-busca.js'

const FILLABLE_FIELDS = [
  'nome', 'nome_fantasia', 'cpf_cnpj', 'telefone', 'whatsapp', 'telefone_fixo',
  'contato_emergencia', 'telefone_emergencia',
  'email', 'email_secundario',
  'endereco', 'numero_endereco', 'complemento', 'bairro',
  'cidade', 'estado', 'cep', 'pais', 'referencia',
  'usuario_plataforma', 'tipo_cadastro',
  'forma_pagamento', 'periodicidade', 'valor_mensal', 'desconto', 'quant_veiculos',
  'vendedor_id', 'modelo_contrato',
] as const

export const UPDATABLE_FIELDS = [...FILLABLE_FIELDS, 'status'] as const

/**
 * A caixa do cadastro de cliente — a MESMA que a tela aplica ao digitar.
 *
 * Existe no servidor porque a tela nao e o unico caminho: a conversao de lead
 * (`POST /leads/:id/convert`) cria cliente por aqui, e o lead pode ter vindo
 * do formulario do site; a importacao de planilha e a API tambem chegam neste
 * ponto. Antes disto, o MESMO cliente nascia "Joao Silva" ou "JOAO SILVA"
 * conforme a porta de entrada, e a busca nao junta as duas grafias.
 *
 * As excecoes sao as mesmas declaradas na tela de Clientes: e-mail e usuario
 * da plataforma em minusculas (sao endereco e identidade de acesso), e os
 * codigos de opcao intocados — `forma_pagamento`, `periodicidade`, `status` e
 * `tipo_cadastro` sao COMPARADOS pelo codigo (`status === 'ativo'`), e em
 * maiusculas nenhuma comparacao bate.
 */
export const CAIXA_DO_CLIENTE = {
  minusculas: ['email', 'email_secundario', 'usuario_plataforma'],
  intocadas: ['forma_pagamento', 'periodicidade', 'status', 'tipo_cadastro'],
} as const

export interface Filtros {
  search?: string
  /**
   * Os ids que o texto da busca alcancou, ja resolvidos em SQL por
   * `idsQueCasam`. `null`/ausente = ninguem buscou nada; lista VAZIA = a
   * busca nao achou ninguem, e a listagem tem de vir vazia.
   *
   * Nao vem da query: quem preenche sao `list` e `facets`, que sao async.
   * `montarWhere` e sincrona e usada pelas duas, e nao teria como consultar.
   */
  idsDaBusca?: bigint[] | null
  status?: string
  tipo_cadastro?: string
  forma_pagamento?: string
  periodicidade?: string
  /**
   * So os clientes DESTE vendedor (`users.id`). Nao vem da query: o controller
   * preenche a partir da sessao — ver `core/escopo-do-dono.ts`.
   */
  vendedor_id?: bigint
}

export interface ListParams extends Filtros {
  tenantId: number
  page: number
  per_page: number
}

/** Campos que ganham seletor acima da tabela. */
export type CampoFacetado = 'forma_pagamento' | 'periodicidade'
const FACETADOS = ['forma_pagamento', 'periodicidade'] as const

const ROTULOS: Record<CampoFacetado, Record<string, string>> = {
  forma_pagamento: {
    boleto: 'Boleto', pix: 'PIX', cartao: 'Cartão', dinheiro: 'Dinheiro',
    cortesia: 'Cortesia', em_teste: 'Em teste',
    [GRUPO_VAZIO]: '(não informada)',
  },
  periodicidade: {
    mensal: 'Mensal', bimestral: 'Bimestral', trimestral: 'Trimestral',
    semestral: 'Semestral', anual: 'Anual',
    [GRUPO_VAZIO]: '(não informada)',
  },
}

const clientes = () => prisma.clients as unknown as DelegadoAgrupavel

/**
 * QUEM CASA COM O TEXTO DIGITADO — resolvido em SQL, antes do Prisma.
 *
 * ─── Por que uma consulta a parte, e nao um `OR` no `where` ───────────
 *
 * A busca de Clientes era um `OR` de seis `contains` do Prisma (nome,
 * documento, telefone, whatsapp, e-mail, cidade). Isso resolve maiuscula
 * (`core/busca.ts`) e nada alem disso:
 *
 *   · "jose" nao achava "JOSÉ" — e o cadastro guarda com acento;
 *   · "43999887766" nao achava "(43) 99988-7766" — e a ficha MOSTRA com
 *     mascara, entao e assim que a pessoa copia o numero;
 *   · "jose silva" nao achava "JOSE ANDRE SILVA", porque o `contains` procura
 *     a frase inteira e "ANDRE" esta no meio;
 *   · e a PLACA nao achava ninguem, embora "o dono da ABC1D23" seja uma das
 *     perguntas mais comuns do atendimento — a placa vive em `vehicles`.
 *
 * O Prisma nao tem como dobrar acento nem comparar digitos de uma coluna
 * mascarada; isso exige SQL. Mas reescrever a listagem inteira em SQL cru
 * levaria junto os contadores por status, os seletores de faceta e a
 * paginacao — tres coisas que funcionam e nao tem nada a ver com busca.
 *
 * Entao a busca resolve PRIMEIRO quais ids casam, e o resto da listagem
 * continua como esta, filtrando por `id IN (...)`. O motor e o mesmo da
 * Agenda e de Ordens de Servico (`core/termo-de-busca.ts`), que e o ponto:
 * a mesma palavra tem de achar a mesma pessoa nas tres telas.
 *
 * `DISTINCT` por causa do `LEFT JOIN` com veiculos — um cliente com cinco
 * placas voltaria cinco vezes.
 *
 * ─── O teto ───────────────────────────────────────────────────────────
 *
 * Cinco mil ids e um `IN` grande, mas ainda saudavel; acima disso a busca nao
 * esta ajudando ninguem a achar nada. Quem chama recebe a lista e nao precisa
 * saber do teto — a listagem pagina em cima dela como paginava antes.
 */
async function idsQueCasam(tenantId: number, search?: string): Promise<bigint[] | null> {
  const condicao = search
    ? condicaoDoTermo(search, {
      texto: [
        'c.nome', 'c.nome_fantasia', 'c.email', 'c.email_secundario',
        'c.cidade', 'c.bairro', 'c.endereco', 'c.referencia',
        'c.usuario_plataforma', 'c.referral_code',
        'v.placa', 'v.modelo',
      ],
      digitos: ['c.telefone', 'c.whatsapp', 'c.telefone_fixo', 'c.cpf_cnpj', 'c.cep'],
    })
    : null
  if (!condicao) return null

  const linhas = await prisma.$queryRaw<Array<{ id: bigint }>>(sql`
    SELECT DISTINCT c.id
    FROM clients c
    LEFT JOIN vehicles v ON v.client_id = c.id AND v.tenant_id = c.tenant_id
    WHERE c.tenant_id = ${BigInt(tenantId)} AND ${condicao}
    LIMIT 5000
  `)
  return linhas.map((l) => l.id)
}

/**
 * O `where` da listagem.
 *
 * `ignorar` serve as contagens dos seletores, que precisam do recorte SEM o
 * proprio filtro: com uma forma de pagamento escolhida, a lista de formas
 * continua inteira (da para trocar) e a de periodicidades mostra so as
 * daquela forma.
 */
function montarWhere(tenantId: number, p: Filtros, ignorar?: CampoFacetado): Prisma.clientsWhereInput {
  const where: Prisma.clientsWhereInput = { tenant_id: BigInt(tenantId) }
  if (p.vendedor_id !== undefined) where.vendedor_id = p.vendedor_id

  // Lista VAZIA nao e "sem filtro": e "o texto nao casou com ninguem", e
  // precisa devolver zero. Por isso o teste e contra `null`, e nao contra o
  // tamanho — foi assim que uma busca sem resultado quase virou "mostra todo
  // mundo", que e o pior resultado possivel numa tela de cadastro.
  if (p.idsDaBusca != null) where.id = { in: p.idsDaBusca }

  const foraDaListagem: Prisma.clientsWhereInput[] = []

  if (p.status) {
    where.status = p.status
  } else {
    // O EXCLUIDO SAI DA LISTAGEM PADRAO.
    //
    // Excluir cliente e baixa logica (`status = 'excluido'`, ver `remove`): a
    // linha fica, porque fatura, veiculo e ordem de servico apontam para ela e
    // apagar de verdade levaria o historico junto. So que a listagem nao
    // filtrava, entao quem clicava em Excluir via o cliente continuar ali — e
    // a edicao dele responde 403. A conclusao obvia de quem usa e que o botao
    // nao funcionou, e a segunda tentativa tambem "falha".
    //
    // Sai so quando NAO ha filtro explicito de status: o cartao "Excluidos"
    // manda `status=excluido` e continua levando a eles, que e como se
    // consulta o que foi excluido.
    foraDaListagem.push({ status: 'excluido' })
  }

  if (p.tipo_cadastro) {
    where.tipo_cadastro = p.tipo_cadastro
  } else {
    // Sem filtro explicito de tipo: exclui ficticios da listagem padrao
    foraDaListagem.push({ tipo_cadastro: 'ficticio' })
  }

  if (foraDaListagem.length > 0) where.NOT = foraDaListagem

  const facetas = condicoesDasFacetas(p, ignorar)
  if (facetas.length) where.AND = facetas

  return where
}

/**
 * As condicoes dos seletores de forma de pagamento e periodicidade.
 *
 * Enum: a chave e o proprio valor do banco. O grupo dos sem valor pega o nulo
 * E o texto vazio, que convivem na mesma coluna.
 *
 * Fora de `montarWhere` porque nao tem nada a ver com o recorte da listagem —
 * e porque era este laco que levava aquela funcao acima do teto de
 * complexidade do lint quando a busca por ids entrou.
 */
function condicoesDasFacetas(p: Filtros, ignorar?: CampoFacetado): Prisma.clientsWhereInput[] {
  const condicoes: Prisma.clientsWhereInput[] = []
  for (const campo of FACETADOS) {
    const chave = p[campo]
    if (!chave || campo === ignorar) continue
    condicoes.push(
      chave === GRUPO_VAZIO
        ? { OR: [{ [campo]: null }, { [campo]: '' }] as Prisma.clientsWhereInput[] }
        : ({ [campo]: chave } as Prisma.clientsWhereInput)
    )
  }
  return condicoes
}

/** As opcoes dos seletores, contadas dentro do recorte atual. */
export async function facets(tenantId: number, p: Filtros) {
  // UMA vez, e nao dentro do map: sao duas facetas, e resolver por faceta
  // faria a mesma consulta duas vezes para responder a mesma pergunta.
  const comIds: Filtros = { ...p, idsDaBusca: await idsQueCasam(tenantId, p.search) }
  const [formas_pagamento, periodicidades] = await Promise.all(
    FACETADOS.map(async (campo) => {
      const grupos = await agruparCampo(clientes(), campo, montarWhere(tenantId, comIds, campo), chaveCrua)
      return grupos.map((g) => ({ ...g, rotulo: ROTULOS[campo][g.chave] ?? g.rotulo })) as Grupo[]
    })
  )
  return { formas_pagamento, periodicidades }
}

export async function list(p: ListParams) {
  const where = montarWhere(p.tenantId, { ...p, idsDaBusca: await idsQueCasam(p.tenantId, p.search) })

  // Contadores por status, independentes do filtro que o usuario aplicou.
  //
  // Eram 7 subconsultas em UNION ALL, com o apelido entre CRASES porque `key`
  // e palavra reservada no MySQL — sintaxe que nao existe no PostgreSQL. Um
  // groupBy do ORM cobre todos os status de uma vez e funciona nos dois bancos.
  //
  // A pagina e a contagem seguem numa transacao (snapshot consistente entre
  // total e itens); os contadores dos cartoes rodam em paralelo, porque sao
  // uma visao geral do tenant e nao precisam do mesmo instante da pagina.
  const [[total, items], counts] = await Promise.all([
    prisma.$transaction([
      prisma.clients.count({ where }),
      prisma.clients.findMany({
        where,
        orderBy: { nome: 'asc' },
        skip: (p.page - 1) * p.per_page,
        take: p.per_page,
      }),
    ]),
    contarPorStatus(p.tenantId, p.vendedor_id),
  ])
  return { items, total, counts }
}

/**
 * Contadores dos cartoes de filtro da tela de clientes.
 *
 * `todos` e os status contam apenas cadastros completos; os ficticios sao
 * contados a parte, como antes. Todo status esperado aparece no resultado,
 * mesmo zerado — o frontend desenha um cartao por status e nao pode ter buraco.
 */
/*
 * `excluido` entrou na lista em 08/10/2026, e isso conserta duas coisas.
 *
 * 1. O cartao "Excluidos" NAO EXISTIA na tela, embora `montarWhere` o
 *    pressuponha ("o cartao Excluidos manda status=excluido e continua
 *    levando a eles"). Sem ele, cliente com baixa logica era inalcancavel
 *    pelo painel: a listagem padrao o esconde de proposito e nao havia porta
 *    nenhuma para ve-lo.
 * 2. O cartao "TODOS" dizia 80 e o seletor de status dizia "Todos (73)", na
 *    mesma tela, um do lado do outro. A diferenca eram os 7 excluidos, que
 *    `todos` somava e nenhum cartao mostrava — dois numeros se contradizendo
 *    em silencio, sem nada que explicasse qual estava certo.
 */
const STATUS_DE_CLIENTE = ['ativo', 'inativo', 'suspenso', 'cancelado', 'inadimplente', 'excluido'] as const

async function contarPorStatus(tenantId: number, vendedorId?: bigint): Promise<Record<string, number>> {
  const tid = BigInt(tenantId)
  // Os cartoes do vendedor contam so os clientes dele, como a lista.
  const doVendedor = vendedorId !== undefined ? { vendedor_id: vendedorId } : {}

  const [porStatus, ficticios] = await Promise.all([
    prisma.clients.groupBy({
      by: ['status'],
      where: { tenant_id: tid, tipo_cadastro: { not: 'ficticio' }, ...doVendedor },
      _count: { _all: true },
    }),
    prisma.clients.count({ where: { tenant_id: tid, tipo_cadastro: 'ficticio', ...doVendedor } }),
  ])

  const counts: Record<string, number> = { todos: 0, ficticio: ficticios }
  for (const s of STATUS_DE_CLIENTE) counts[s] = 0

  let todos = 0
  for (const linha of porStatus) {
    const qtd = linha._count._all
    todos += qtd
    const status = String(linha.status ?? '')
    if (status in counts) counts[status] = qtd
  }
  counts.todos = todos

  return counts
}

export async function findOrFail(id: number, tenantId: number) {
  const c = await prisma.clients.findFirst({
    where: { id: BigInt(id), tenant_id: BigInt(tenantId) },
  })
  if (!c) throw errors.notFound('Cliente não encontrado.')
  return c
}

export async function show(id: number, tenantId: number) {
  const client = await findOrFail(id, tenantId)
  const [vehicles_count, invoices_count] = await prisma.$transaction([
    prisma.vehicles.count({ where: { client_id: BigInt(id), tenant_id: BigInt(tenantId) } }),
    prisma.invoices.count({ where: { client_id: BigInt(id), tenant_id: BigInt(tenantId) } }),
  ])
  return { ...client, vehicles_count, invoices_count }
}

function pickFields<K extends string>(input: Record<string, unknown>, fields: readonly K[]): Record<K, unknown> {
  const out = {} as Record<K, unknown>
  for (const f of fields) {
    if (f in input) out[f] = input[f]
  }
  return out
}

/**
 * Preenche o que o formulario deixou em branco com o padrao da empresa.
 *
 * `periodicidade_padrao`, `forma_pagamento_padrao` e `valor_mensalidade_padrao`
 * estavam no cadastro desde a v6.3.0 e nada os lia. A empresa configurava
 * "mensal, boleto, R$ 89,90" e cada cliente novo nascia com os tres em branco —
 * o operador digitava de novo, cliente a cliente, e a configuracao servia de
 * enfeite.
 *
 * So preenche o que veio VAZIO: o que o operador escolheu na tela sempre vence
 * o padrao.
 */
async function aplicarPadroesComerciais(
  data: Record<string, unknown>, tenantId: number
): Promise<void> {
  const p = await parametros(tenantId, [
    'periodicidade_padrao', 'forma_pagamento_padrao', 'valor_mensalidade_padrao',
  ])
  const vazio = (v: unknown) => v == null || v === ''

  if (vazio(data.periodicidade)) data.periodicidade = p.periodicidade_padrao
  if (vazio(data.forma_pagamento)) data.forma_pagamento = p.forma_pagamento_padrao
  if (vazio(data.valor_mensal) && Number(p.valor_mensalidade_padrao) > 0) {
    data.valor_mensal = Number(p.valor_mensalidade_padrao)
  }
}

/**
 * O CLIENTE E TUDO QUE NASCE COM ELE, dentro da transacao de QUEM CHAMA.
 *
 * Exportada porque ha um segundo caminho que cria cliente: a conversao de lead
 * (`POST /leads/:id/convert`). Ate 18/09/2026 ela fazia um `clients.create`
 * proprio, e o que nascia por ali era um cliente PIOR — sem codigo de
 * indicacao (e a pagina publica `/portal/indique/:code` depende dele), sem a
 * linha de historico e sem o registro da venda do vendedor que trouxe o
 * negocio. Dois caminhos que criam a mesma coisa de jeitos diferentes divergem
 * sempre; o que muda e so quanto tempo leva.
 *
 * Recebe a transacao em vez de abrir a propria para que quem converte possa
 * marcar o lead no MESMO commit — ver a rota de conversao.
 */
export async function criarNaTransacao(
  tx: Prisma.TransactionClient,
  input: Record<string, unknown>,
  tenantId: number,
  currentUserId: number
) {
  const data = padronizarCaixa(pickFields(input, FILLABLE_FIELDS), CAIXA_DO_CLIENTE)

  await aplicarPadroesComerciais(data, tenantId)

  if (data.vendedor_id && typeof data.vendedor_id === 'number') {
    data.vendedor_id = BigInt(data.vendedor_id)
  } else if (data.vendedor_id == null) {
    delete data.vendedor_id
  }

  // O codigo de indicacao aparece numa rota PUBLICA (/portal/indique/:code) e
  // ate aqui nao era gerado em lugar nenhum do sistema — vinha preenchido de
  // fora, e um formato sequencial tornaria a base varrivel. Ver core/referral-code.ts.
  const referral_code = await gerarCodigoIndicacaoUnico()

  {
    const client = await tx.clients.create({
      data: {
        tenant_id: BigInt(tenantId),
        status: 'ativo',
        referral_code,
        ...data,
        nome: data.nome as string,
        tipo_cadastro: (data.tipo_cadastro as string) ?? 'completo',
        created_at: new Date(),
        updated_at: new Date(),
      } as Prisma.clientsUncheckedCreateInput,
    })

    // History de ativacao inicial
    await tx.client_status_history.create({
      data: {
        tenant_id: BigInt(tenantId),
        client_id: client.id,
        status_anterior: 'novo',
        status_novo: 'ativo',
        motivo: 'Cadastro inicial',
        user_id: BigInt(currentUserId),
        created_at: new Date(),
      },
    })

    await registrarVenda(tx, tenantId, client.id, data)

    // A PLACA NASCE COM O CLIENTE, quando o pedido ja a trouxe.
    //
    // `input.veiculo` e o unico campo do corpo que NAO passa por
    // `pickFields`: ele nao e coluna de `clients`. Deixa-lo entrar em `data`
    // faria o Prisma recusar a gravacao inteira — a mesma separacao que
    // `vehicles/plano-da-placa.ts` faz com `plan_id`.
    //
    // Depois do cliente porque o veiculo precisa do `client_id`; dentro da
    // MESMA transacao porque placa sem cliente, ou cliente sem a placa que o
    // operador digitou, sao dois cadastros errados que ninguem veria. Ver
    // `veiculo-do-cadastro.ts`.
    await criarVeiculoDoCadastro(tx, input.veiculo, tenantId, client.id)

    return client
  }
}

export async function create(input: Record<string, unknown>, tenantId: number, currentUserId: number) {
  return prisma.$transaction((tx) => criarNaTransacao(tx, input, tenantId, currentUserId))
}

/**
 * A VENDA do vendedor que trouxe o cliente — e nao mais a comissao.
 *
 * ─── O que mudou em 27/08/2026 (v6.8.26) ─────────────────────────────
 *
 * Esta funcao criava tambem a linha de `seller_commissions`, sobre
 * `clients.valor_mensal`. Isso pagava o vendedor no CADASTRO: antes de existir
 * instalacao, antes de o servico comecar e antes de a empresa receber o
 * primeiro centavo. Negocio que nunca chegasse a ser instalado ja tinha
 * comissao lancada, e nada a estornava.
 *
 * A comissao passou para a ATIVACAO da placa, que e o marco que o contrato
 * define para comecar a cobrar (clausulas 6.2 e 12.2) — comissao e faturamento
 * passam a comecar juntos. Ver `service-orders/comissao-da-ativacao.ts`.
 *
 * ─── Por que a VENDA continua aqui ───────────────────────────────────
 *
 * Sao dois fatos diferentes, e nao um so. A venda ACONTECEU no cadastro: o
 * vendedor trouxe o cliente naquele dia, e apagar esse registro perderia
 * quando e por quem. O que nao aconteceu ainda e o direito ao dinheiro.
 *
 * Registrado de proposito: `seller_sales` hoje e escrita que NINGUEM le —
 * nenhuma consulta, relatorio ou fechamento a consulta (conferido em
 * 27/08/2026). Nao foi apagada porque o dado e legitimo e barato; fica dito
 * para quem for construir o relatorio de vendas nao supor que ela nao existe.
 *
 * Dentro da MESMA transacao do cadastro: cliente gravado sem a venda deixaria
 * o registro dela dependendo de uma segunda escrita que pode falhar.
 */
async function registrarVenda(
  tx: Prisma.TransactionClient,
  tenantId: number,
  clientId: bigint,
  data: Record<string, unknown>
): Promise<void> {
  const bruto = data.vendedor_id
  if (!bruto) return

  const vendedorId = typeof bruto === 'bigint' ? bruto : BigInt(String(bruto))
  const seller = await tx.sellers.findFirst({
    where: { user_id: vendedorId, tenant_id: BigInt(tenantId), status: 'ativo' },
  })
  if (!seller) return

  const valor = Number(data.valor_mensal ?? 0)
  await tx.seller_sales.create({
    data: {
      tenant_id: BigInt(tenantId), seller_id: seller.id, client_id: clientId,
      valor, data: new Date(), created_at: new Date(),
    },
  })

  // A comissao NAO nasce aqui desde 27/08/2026. Ver o cabecalho desta funcao e
  // `service-orders/comissao-da-ativacao.ts`.
}

export async function update(id: number, tenantId: number, input: Record<string, unknown>) {
  await findOrFail(id, tenantId)
  const data = padronizarCaixa(pickFields(input, UPDATABLE_FIELDS), CAIXA_DO_CLIENTE)
  if (data.vendedor_id && typeof data.vendedor_id === 'number') {
    data.vendedor_id = BigInt(data.vendedor_id)
  } else if (data.vendedor_id == null) {
    delete data.vendedor_id
  }
  return prisma.clients.update({
    where: { id: BigInt(id) },
    data: { ...data, updated_at: new Date() } as Prisma.clientsUncheckedUpdateInput,
  })
}

export interface DestroyInput {
  motivo_tipo: string
  motivo_detalhe?: string
}

export async function destroy(id: number, tenantId: number, currentUserId: number, input: DestroyInput) {
  const client = await findOrFail(id, tenantId)
  const motivo = input.motivo_tipo + (input.motivo_detalhe ? ' - ' + input.motivo_detalhe : '')

  await prisma.$transaction([
    prisma.client_status_history.create({
      data: {
        tenant_id: BigInt(tenantId),
        client_id: BigInt(id),
        status_anterior: client.status,
        status_novo: 'excluido',
        motivo,
        motivo_tipo: input.motivo_tipo,
        user_id: BigInt(currentUserId),
        created_at: new Date(),
      },
    }),
    prisma.clients.update({
      where: { id: BigInt(id) },
      data: { status: 'excluido', updated_at: new Date() },
    }),
  ])
}

/**
 * ESTA CHECAGEM RESPONDIA "NAO HA DUPLICATA" PARA TODO MUNDO, DESDE SEMPRE.
 *
 * ─── O defeito, achado no percurso de 08/09/2026 ──────────────────────
 *
 * O comentario que estava aqui dizia *"CPF/CNPJ nao precisa — sao digitos"*, e
 * a comparacao era literal (`[field]: value`). Mas as duas metades da mesma
 * tela discordavam do formato:
 *
 *     a tela consulta com   11144477735       (Clients.jsx manda `digits`)
 *     o banco guarda        111.444.777-35    (a mesma tela grava com mascara)
 *
 * Como TODO cliente cadastrado pelo painel entra com mascara, a igualdade
 * literal nunca casava. A checagem estava **estruturalmente garantida a nao
 * encontrar nada** — para todo cliente, desde que existe.
 *
 * ─── Por que passou meses sem ninguem notar ───────────────────────────
 *
 * O desfecho ruim nunca acontecia: o indice unico normalizado da v6.8.20
 * (`uk_clients_cpf_cnpj`) recusava o cadastro no fim, com uma mensagem boa. De
 * fora, o recurso "funcionava" — ninguem conseguia duplicar.
 *
 * O que se perdia nao era a protecao: era o MOMENTO. Esta funcao existe para
 * avisar ANTES de a pessoa preencher vinte campos, e virava uma ida ao
 * servidor por campo perdido para sempre responder a mesma coisa. E o e-mail
 * acertava (passa por `igual`), entao metade do recurso funcionava — que e o
 * que fez ninguem desconfiar da outra metade.
 *
 * ─── Por que `documentoJaUsado`, e nao uma comparacao nova aqui ───────
 *
 * A expressao correta JA EXISTIA no projeto, em `sync/conflito-de-identidade`,
 * repetindo exatamente a do indice. Escrever uma terceira versao aqui criaria
 * mais um lugar para divergir — e divergir neste ponto e o proprio defeito.
 *
 * O e-mail continua por `igual`: no PostgreSQL a comparacao de texto diferencia
 * maiusculas, e sem isso "Joao@x.com" e "joao@x.com" viram dois clientes com a
 * tela avisando que esta tudo certo.
 */
export async function checkDuplicate(tenantId: number, field: 'cpf_cnpj' | 'email', value: string, excludeId?: number): Promise<boolean> {
  if (!value) return false

  const exceto = excludeId && excludeId > 0 ? BigInt(excludeId) : null

  if (field === 'cpf_cnpj') {
    return documentoJaUsado(prisma, BigInt(tenantId), value, exceto)
  }

  const where: Prisma.clientsWhereInput = {
    tenant_id: BigInt(tenantId),
    email: igual(value),
  }
  if (exceto !== null) where.NOT = { id: exceto }
  const found = await prisma.clients.findFirst({ where, select: { id: true } })
  return !!found
}

export async function vehicles(id: number, tenantId: number) {
  await findOrFail(id, tenantId)
  return prisma.vehicles.findMany({
    where: { client_id: BigInt(id), tenant_id: BigInt(tenantId) },
    orderBy: { placa: 'asc' },
    // Alem de placa/marca/modelo/cor/status, os campos que o cartao do modal
    // "Ver veiculos" mostra como detalhe: ano, tipo e o nome na plataforma
    // (unico identificador do veiculo sem placa).
    select: {
      id: true, placa: true, modelo: true, marca: true, cor: true, status: true,
      ano: true, ano_fabricacao: true, ano_modelo: true, tipo_veiculo: true, nome_plataforma: true,
      // `tipo` ALEM de `tipo_veiculo`: o segundo e nulo em 424 dos 568 veiculos,
      // e sem o reserva o icone do cartao cairia em carro para caminhao e trator.
      tipo: true,
    },
  })
}

export interface InactivateInput {
  motivo_tipo: 'inadimplente' | 'servicos_cancelados' | 'outros'
  motivo_detalhe?: string
  status?: 'inativo' | 'suspenso' | 'cancelado' | 'inadimplente'
}

export async function inactivate(id: number, tenantId: number, currentUserId: number, input: InactivateInput) {
  const client = await findOrFail(id, tenantId)
  const novoStatus = input.status ?? 'inativo'
  const motivo = input.motivo_tipo + (input.motivo_detalhe ? ' - ' + input.motivo_detalhe : '')

  await prisma.$transaction([
    prisma.client_status_history.create({
      data: {
        tenant_id: BigInt(tenantId),
        client_id: BigInt(id),
        status_anterior: client.status,
        status_novo: novoStatus,
        motivo,
        motivo_tipo: input.motivo_tipo,
        user_id: BigInt(currentUserId),
        created_at: new Date(),
      },
    }),
    prisma.clients.update({
      where: { id: BigInt(id) },
      data: { status: novoStatus, updated_at: new Date() },
    }),
  ])
}

export async function reactivate(id: number, tenantId: number, currentUserId: number) {
  const client = await findOrFail(id, tenantId)
  await prisma.$transaction([
    prisma.client_status_history.create({
      data: {
        tenant_id: BigInt(tenantId),
        client_id: BigInt(id),
        status_anterior: client.status,
        status_novo: 'ativo',
        motivo: 'Reativacao manual',
        user_id: BigInt(currentUserId),
        created_at: new Date(),
      },
    }),
    prisma.clients.update({
      where: { id: BigInt(id) },
      data: { status: 'ativo', updated_at: new Date() },
    }),
  ])
}

export async function payments(id: number, tenantId: number) {
  await findOrFail(id, tenantId)
  return prisma.$queryRaw<Array<{
    id: bigint
    valor: unknown
    vencimento: Date | null
    status: string
    created_at: Date | null
    payment_id: bigint | null
    valor_pago: unknown | null
    metodo: string | null
    data_pagamento: Date | null
  }>>`
    SELECT inv.id, inv.valor, inv.vencimento, inv.status, inv.created_at,
           p.id AS payment_id, p.valor AS valor_pago, p.metodo, p.data_pagamento
    FROM invoices inv
    LEFT JOIN payments p ON p.invoice_id = inv.id AND p.tenant_id = inv.tenant_id
    WHERE inv.client_id = ${BigInt(id)} AND inv.tenant_id = ${BigInt(tenantId)}
    ORDER BY inv.vencimento DESC
  `
}

export async function history(id: number, tenantId: number) {
  await findOrFail(id, tenantId)
  return prisma.$queryRaw`
    SELECT csh.*, u.nome AS user_nome
    FROM client_status_history csh
    LEFT JOIN users u ON u.id = csh.user_id
    WHERE csh.client_id = ${BigInt(id)} AND csh.tenant_id = ${BigInt(tenantId)}
    ORDER BY csh.created_at DESC
  `
}

export async function tickets(id: number, tenantId: number) {
  await findOrFail(id, tenantId)
  return prisma.support_tickets.findMany({
    where: { client_id: BigInt(id), tenant_id: BigInt(tenantId) },
    orderBy: { created_at: 'desc' },
    select: { id: true, assunto: true, prioridade: true, status: true, created_at: true, updated_at: true },
  })
}

export async function notes(id: number, tenantId: number) {
  await findOrFail(id, tenantId)
  return prisma.$queryRaw`
    SELECT cn.*, u.nome AS user_nome
    FROM client_notes cn
    LEFT JOIN users u ON u.id = cn.user_id
    WHERE cn.client_id = ${BigInt(id)} AND cn.tenant_id = ${BigInt(tenantId)}
    ORDER BY cn.created_at DESC
  `
}

export async function addNote(id: number, tenantId: number, currentUserId: number, nota: string) {
  await findOrFail(id, tenantId)
  await prisma.client_notes.create({
    data: {
      tenant_id: BigInt(tenantId),
      client_id: BigInt(id),
      user_id: BigInt(currentUserId),
      nota,
      created_at: new Date(),
    },
  })
}
