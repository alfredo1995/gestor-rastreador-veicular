import { Prisma } from '@prisma/client'
import { prisma, sql, join } from '../../config/database.js'
import { errors } from '../../core/response.js'
import { statusCounts } from '../../core/status-counts.js'
import { planoDaPlaca, definirPlanoDaPlaca } from './plano-da-placa.js'
import { TraccarClientFactory } from '../../services/tracking/traccar-client-factory.js'
import { enfileirarSeRepetivel, ehRepetivel, OPERACOES } from '../sync/fila-de-repique.js'
import { descreverFalha } from '../../services/http-client.js'

const FILLABLE = [
  'client_id', 'placa', 'marca', 'modelo', 'ano', 'ano_fabricacao', 'ano_modelo',
  'cor', 'municipio', 'uf', 'chassi', 'renavam', 'tipo', 'tipo_veiculo', 'combustivel',
] as const

const UPDATABLE = [...FILLABLE, 'status'] as const

function pickFields<K extends string>(input: Record<string, unknown>, fields: readonly K[]): Record<K, unknown> {
  const out = {} as Record<K, unknown>
  for (const f of fields) {
    if (f in input) out[f] = input[f]
  }
  return out
}

function truncateYears(data: Record<string, unknown>): void {
  for (const f of ['ano', 'ano_fabricacao', 'ano_modelo']) {
    const v = data[f]
    if (typeof v === 'string' && v.length > 4) data[f] = v.slice(0, 4)
  }
}

export interface ListParams {
  tenantId: number
  page: number
  per_page: number
  search?: string
  status?: string
  client_id?: number
}

/**
 * Valor de `status` que nao e um status.
 *
 * Os demais filtros da tela perguntam em que situacao o veiculo esta; este
 * pergunta se o cadastro dele esta pronto. Viaja pelo mesmo parametro porque
 * do ponto de vista de quem usa e mais um botao na mesma fileira — e nao
 * colide com nada, ja que `vehicles.status` so guarda ativo, inativo, suspenso
 * e cancelado.
 */
export const STATUS_INCOMPLETO = 'incompleto'

/**
 * O outro pseudo-status: placa que ainda nao tem preco.
 *
 * ─── Por que ele e o filtro mais importante desta tela hoje ──────────
 *
 * Medido em producao (28/08/2026): 403 veiculos ativos, **ZERO** com plano.
 * Enquanto `plan_vehicle` estiver vazia, o preco sai do cadastro do CLIENTE —
 * e 93 dos 103 clientes com placa ativa nao tem valor nenhum. E o maior buraco
 * de receita do sistema.
 *
 * Sem este filtro, achar as placas sem preco significaria percorrer 403 linhas
 * a olho. Com ele, a tela responde "quais faltam" e a atribuicao em lote
 * resolve o resto.
 *
 * Viaja pelo mesmo parametro `status` que `incompleto`, pelo mesmo motivo
 * escrito la em cima: para quem usa, e mais um botao na mesma fileira.
 */
export const STATUS_SEM_PLANO = 'sem_plano'

/**
 * O que falta para o cadastro estar completo.
 *
 * A escolha dos cinco campos e o que separa um filtro util de um inutil. Estes
 * sao os que impedem de operar o veiculo: sem PLACA nao se identifica em campo,
 * sem CLIENTE nao se cobra, e sem MARCA, MODELO ou ANO nao se atende um chamado
 * nem se emite relatorio.
 *
 * Chassi e renavam ficaram DE FORA de proposito: a sincronizacao quase nunca os
 * traz, entao exigi-los marcaria os 401 veiculos como incompletos e o filtro
 * nao apontaria nada.
 *
 * Vazio conta como ausente junto com nulo: importacao antiga gravou string
 * vazia em vez de deixar em branco, e um cadastro com `marca = ''` esta tao
 * incompleto quanto um com `marca IS NULL`.
 */
function cadastroIncompleto() {
  return sql`(
       v.placa     IS NULL OR v.placa  = ''
    OR v.client_id IS NULL
    OR v.marca     IS NULL OR v.marca  = ''
    OR v.modelo    IS NULL OR v.modelo = ''
    OR v.ano       IS NULL OR v.ano    = ''
  )`
}

/**
 * As condicoes da listagem, montadas UMA vez.
 *
 * Separada de `list` porque a funcao passou do teto de tamanho quando o filtro
 * `sem_plano` entrou — e porque e ela que garante o que o comentario de `list`
 * promete: contagem e linhas filtram exatamente igual.
 */
function condicoesDaBusca(p: ListParams) {
  const cond = [sql`v.tenant_id = ${BigInt(p.tenantId)}`]

  if (p.search) {
    const t = `%${p.search}%`
    // `nome_plataforma` entra na busca porque, para os 91 veiculos sem placa,
    // e o unico nome que eles tem: "ID 019808301380" nao esta em outra coluna.
    cond.push(sql`(v.placa LIKE ${t} OR v.modelo LIKE ${t} OR v.marca LIKE ${t} OR v.nome_plataforma LIKE ${t})`)
  }

  if (p.status === STATUS_INCOMPLETO) cond.push(cadastroIncompleto())
  // `NOT EXISTS` e nao `LEFT JOIN ... IS NULL`: a contagem nao faz o JOIN com
  // `plan_vehicle`, e um filtro que dependesse dele valeria so para as linhas —
  // o total da paginacao discordaria do que a lista mostra.
  else if (p.status === STATUS_SEM_PLANO) {
    cond.push(sql`NOT EXISTS (
      SELECT 1 FROM plan_vehicle pv2
       WHERE pv2.vehicle_id = v.id AND pv2.tenant_id = v.tenant_id
    )`)
  }
  else if (p.status) cond.push(sql`v.status = ${p.status}`)

  if (p.client_id) cond.push(sql`v.client_id = ${BigInt(p.client_id)}`)
  return cond
}

export async function list(p: ListParams) {
  // As condicoes sao montadas UMA vez e servem a contagem e as linhas. Antes a
  // contagem usava `prisma.vehicles.count` com um `where` de Prisma e as linhas
  // usavam SQL cru com outro: dois lugares para manter iguais, e o primeiro
  // filtro que existisse so num deles faria o total da paginacao discordar do
  // que a lista mostra.
  const filtro = join(condicoesDaBusca(p), ' AND ')

  const [totalRows, rows, counts] = await Promise.all([
    prisma.$queryRaw<Array<{ total: bigint | number }>>`
      SELECT COUNT(*) AS total FROM vehicles v WHERE ${filtro}
    `,
    prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT v.*, c.nome AS client_nome, c.cpf_cnpj AS client_cpf_cnpj,
             pv.plan_id, p.nome AS plano_nome, p.valor AS plano_valor
      FROM vehicles v
      LEFT JOIN clients c ON c.id = v.client_id AND c.tenant_id = v.tenant_id
      -- O plano entra na LISTA, e nao so no detalhe: e olhando a frota inteira
      -- que se percebe a placa que ficou sem preco — uma por uma, ninguem nota.
      LEFT JOIN plan_vehicle pv ON pv.vehicle_id = v.id AND pv.tenant_id = v.tenant_id
      LEFT JOIN plans p ON p.id = pv.plan_id AND p.tenant_id = pv.tenant_id
      WHERE ${filtro}
      -- Veiculo sem placa por ultimo. No MySQL o NULL vem na FRENTE no ASC, e
      -- com 91 maquinas agricolas sem placa as primeiras paginas vinham
      -- inteiras sem placa — o painel passava a impressao de que nenhum
      -- veiculo tinha uma.
      --
      -- A coluna sem_placa e GERADA pelo banco (0 ou 1, ver
      -- prisma/sql/2026-08-17-vehicles-ordem-sem-filesort.sql). Aqui era
      -- (v.placa IS NULL) escrito na consulta, e expressao nenhum indice
      -- atende: o banco lia a faixa inteira do tenant e ordenava na memoria a
      -- cada listagem. Medido numa copia de 100 mil linhas, a primeira pagina
      -- caiu de 185ms para 8ms, e o plano saiu de "Using filesort" para so
      -- "Using where".
      --
      -- Tambem uniformiza os dois bancos: PostgreSQL poe NULL por ultimo no
      -- ASC e MySQL na frente, entao a expressao dava ordem diferente em cada
      -- um. Com 0/1 os dois concordam.
      ORDER BY v.sem_placa ASC, v.placa ASC
      LIMIT ${p.per_page} OFFSET ${(p.page - 1) * p.per_page}
    `,
    statusCounts(prisma, 'vehicles', p.tenantId, ['ativo', 'inativo', 'cancelado']),
  ])
  // COUNT devolve BIGINT, que no driver do MySQL chega como BigInt e no do
  // PostgreSQL como string. `Number` normaliza os dois; a contagem de veiculos
  // de um tenant nao chega perto do limite do inteiro seguro.
  const total = Number(totalRows[0]?.total ?? 0)
  return { items: rows, total, counts }
}

export async function findOrFail(id: number, tenantId: number) {
  const v = await prisma.vehicles.findFirst({
    where: { id: BigInt(id), tenant_id: BigInt(tenantId) },
  })
  if (!v) throw errors.notFound('Veículo não encontrado.')
  return v
}

export async function show(id: number, tenantId: number) {
  const vehicle = await findOrFail(id, tenantId)

  let client = null
  if (vehicle.client_id) {
    client = await prisma.clients.findFirst({
      where: { id: vehicle.client_id, tenant_id: BigInt(tenantId) },
      select: { id: true, nome: true, cpf_cnpj: true, telefone: true },
    })
  }

  // O CHIP entra no mesmo JOIN que o rastreador (08/10/2026, com a ficha do
  // veiculo): o conjunto que vive no carro sao os dois, e a montagem guarda os
  // dois (`device_id` e `chip_id`). Devolver so o IMEI obrigava quem abre a
  // ficha a ir ate Montar Veiculo descobrir qual linha esta naquela placa —
  // que e a pergunta de todo chamado de "parou de transmitir".
  const device_assignments = await prisma.$queryRaw`
    SELECT da.*, d.imei, d.modelo AS device_modelo,
           ch.iccid AS chip_iccid, ch.linha AS chip_linha, ch.operadora AS chip_operadora
    FROM device_assignments da
    LEFT JOIN devices d ON d.id = da.device_id AND d.tenant_id = da.tenant_id
    LEFT JOIN chips ch ON ch.id = da.chip_id AND ch.tenant_id = da.tenant_id
    WHERE da.vehicle_id = ${BigInt(id)} AND da.tenant_id = ${BigInt(tenantId)}
    ORDER BY da.created_at DESC
  `

  // O plano vem SOLTO, e nao dentro de `vehicle`: ele nao e coluna de
  // `vehicles` e fingir que e faria a proxima pessoa procurar por ele no
  // `UPDATABLE` — e nao achar. Ver `plano-da-placa.ts`.
  const plano = await planoDaPlaca(tenantId, id)
  return {
    ...vehicle,
    plan_id: plano?.plan_id ?? null,
    plano_nome: plano?.plano_nome ?? null,
    plano_valor: plano?.plano_valor ?? null,
    client,
    device_assignments,
  }
}

/**
 * O plano da plataforma ainda tem vaga para mais um veiculo nao cancelado?
 *
 * Mora numa funcao porque sao DOIS caminhos que ocupam vaga: criar e
 * reativar. Ate 16/09/2026 so a criacao conferia — com a cota cheia, bastava
 * cancelar N placas, cadastrar N novas e depois devolver as canceladas para
 * `ativo` pelo PUT, passando do `max_veiculos` contratado.
 */
export async function exigirVagaNoPlano(
  tenantId: number,
  db: Prisma.TransactionClient = prisma,
): Promise<void> {
  const tenant = await db.tenants.findUnique({
    where: { id: BigInt(tenantId) },
    include: { platform_plan: { select: { max_veiculos: true, nome: true } } },
  })
  if (tenant?.platform_plan) {
    const ativos = await db.vehicles.count({
      where: { tenant_id: BigInt(tenantId), status: { not: 'cancelado' } },
    })
    if (ativos >= tenant.platform_plan.max_veiculos) {
      throw errors.unprocessable(
        `Limite de veículos atingido. Seu plano (${tenant.platform_plan.nome}) permite ate ${tenant.platform_plan.max_veiculos} veículos. Você já tem ${ativos} cadastrados. Entre em contato com o suporte para fazer upgrade.`
      )
    }
  }
}

/**
 * O VEICULO, dentro da transacao de QUEM CHAMA.
 *
 * Exportada porque ha um segundo caminho que cria veiculo: o cadastro do
 * CLIENTE, quando o formulario ja traz a placa — e a conversao de lead, que
 * carrega `veiculo_placa` desde sempre e ate 08/10/2026 a jogava fora. Ver
 * `clients/veiculo-do-cadastro.ts`.
 *
 * O cliente e a placa dele precisam nascer no MESMO commit: cliente gravado e
 * veiculo perdido deixaria a frota faltando uma placa sem nada acusando, e
 * repetir o cadastro criaria o cliente duas vezes. E a mesma razao pela qual o
 * historico e a venda do vendedor ja moram na transacao do cliente.
 *
 * NAO aplica o plano da placa: `definirPlanoDaPlaca` releria o veiculo pelo
 * cliente global, que nao enxerga linha ainda nao comitada. Quem chama de fora
 * de uma transacao usa `create`, logo abaixo.
 */
export async function criarNaTransacao(
  tx: Prisma.TransactionClient,
  input: Record<string, unknown>,
  tenantId: number,
) {
  const data = pickFields(input, FILLABLE)
  truncateYears(data)
  if (!data.ano && data.ano_fabricacao) data.ano = data.ano_fabricacao
  if (data.client_id && typeof data.client_id === 'number') data.client_id = BigInt(data.client_id)
  else if (!data.client_id) delete data.client_id

  return tx.vehicles.create({
    data: {
      tenant_id: BigInt(tenantId),
      status: 'ativo',
      ...data,
      placa: data.placa as string,
      created_at: new Date(),
      updated_at: new Date(),
    } as Prisma.vehiclesUncheckedCreateInput,
  })
}

export async function create(input: Record<string, unknown>, tenantId: number) {
  await exigirVagaNoPlano(tenantId)
  const veiculo = await criarNaTransacao(prisma, input, tenantId)
  await aplicarPlano(input, tenantId, Number(veiculo.id))
  return veiculo
}

/**
 * Grava o plano da placa, quando o formulario mandou um.
 *
 * `plan_id` viaja no MESMO corpo do cadastro do veiculo mas NAO passa por
 * `pickFields`: ele nao e coluna de `vehicles`, e deixa-lo entrar em `data`
 * faria o Prisma recusar a gravacao inteira. A separacao esta aqui, num lugar
 * so, porque criar e atualizar precisam dela igual.
 *
 * A ausencia da chave e a presenca dela com `null` sao coisas DIFERENTES:
 * ausente significa "esta edicao nao fala de plano" (a tela de status, por
 * exemplo) e nao pode apagar o plano de quem ja tem; `null` explicito e o
 * operador escolhendo "sem plano".
 */
async function aplicarPlano(
  input: Record<string, unknown>, tenantId: number, vehicleId: number
): Promise<void> {
  if (!('plan_id' in input)) return
  const bruto = input.plan_id
  const planId = bruto === null || bruto === '' ? null : Number(bruto)
  await definirPlanoDaPlaca({
    tenantId,
    vehicleId,
    planId,
    vendedorId: input.vendedor_id == null || input.vendedor_id === '' ? null : Number(input.vendedor_id),
  })
}

export async function update(id: number, tenantId: number, input: Record<string, unknown>) {
  const atual = await findOrFail(id, tenantId)
  const data = pickFields(input, UPDATABLE)
  if (atual.status === 'cancelado' && data.status !== undefined && data.status !== 'cancelado') {
    await exigirVagaNoPlano(tenantId)
  }
  truncateYears(data)
  if (data.client_id && typeof data.client_id === 'number') data.client_id = BigInt(data.client_id)
  else if (!data.client_id && 'client_id' in data) delete data.client_id

  const veiculo = await prisma.vehicles.update({
    where: { id: BigInt(id) },
    data: { ...data, updated_at: new Date() } as Prisma.vehiclesUncheckedUpdateInput,
  })

  await aplicarPlano(input, tenantId, id)
  return veiculo
}

export type DestroyAction = 'inativar' | 'excluir' | 'excluir_api'

/**
 * Excluir o veiculo DEVOLVE o rastreador e o chip ao estoque.
 *
 * Ate 17/09/2026 a exclusao apagava as montagens e pronto: o rastreador ficava
 * `instalado` e o chip `em_uso` para sempre, apontando para um veiculo que nao
 * existe mais. Como a lista de disponiveis para montar so oferece
 * `estoque`/`ativo`, o aparelho sumia do estoque — sem estar em lugar nenhum.
 * Sumia junto o historico (`ativado_em`), que e o que diz desde quando a placa
 * cobrava.
 *
 * O `deleteMany` fica: a montagem nao sobrevive ao veiculo, e a baixa logica
 * (que preserva historico) e a de `vehicle-assembly`, nao esta.
 */
async function excluirComEstoque(id: number, tenantId: number): Promise<void> {
  const tid = BigInt(tenantId)
  const vid = BigInt(id)
  const ativas = await prisma.device_assignments.findMany({
    where: { tenant_id: tid, vehicle_id: vid, status: 'ativo' },
    select: { device_id: true, chip_id: true },
  })
  const devices = ativas.map((a) => a.device_id)
  const chips = ativas.map((a) => a.chip_id).filter((c): c is bigint => c != null)

  await prisma.$transaction([
    ...(devices.length
      ? [prisma.devices.updateMany({
          where: { tenant_id: tid, id: { in: devices } },
          data: { status: 'estoque', updated_at: new Date() },
        })]
      : []),
    ...(chips.length
      ? [prisma.chips.updateMany({
          where: { tenant_id: tid, id: { in: chips } },
          data: { status: 'disponivel', updated_at: new Date() },
        })]
      : []),
    prisma.device_assignments.deleteMany({ where: { vehicle_id: vid, tenant_id: tid } }),
    prisma.vehicles.delete({ where: { id: vid } }),
  ])
}

export async function destroy(id: number, tenantId: number, action: DestroyAction): Promise<string> {
  const vehicle = await findOrFail(id, tenantId)

  switch (action) {
    case 'inativar':
      await prisma.vehicles.update({
        where: { id: BigInt(id) },
        data: { status: 'inativo', updated_at: new Date() },
      })
      return 'Veiculo inativado com sucesso.'

    case 'excluir':
      await excluirComEstoque(id, tenantId)
      return 'Veiculo excluido do banco com sucesso.'

    case 'excluir_api': {
      await excluirComEstoque(id, tenantId)
      return 'Veiculo excluido do banco. ' + (await removerDaPlataforma(vehicle, tenantId))
    }
  }
}

/**
 * Apaga o aparelho na plataforma de rastreamento.
 *
 * ─── O defeito que esta funcao corrige ────────────────────────────────
 * Ate 27/08/2026 esta acao NAO EXISTIA. No lugar dela havia um `TODO Lote 6`,
 * e a rota respondia **"Veiculo excluido do banco e plataforma."** com um
 * complemento entre parenteses dizendo "pendente Lote 6" — texto que so faz
 * sentido para quem conhece o planejamento interno.
 *
 * Quem operava a tela escolhia "Excluir Banco + Plataforma API", lia que tinha
 * dado certo e seguia. O aparelho continuava na TrackMax: contando na
 * franquia do plano, aparecendo para a conta do cliente e voltando ao RASTOR
 * na proxima sincronizacao de cadastros — que recria o veiculo que alguem
 * acabou de mandar excluir.
 *
 * ─── Local primeiro, plataforma depois ────────────────────────────────
 * A ordem importa e foi escolhida. Se a plataforma fosse primeiro e a exclusao
 * local falhasse, o aparelho sumiria de la e continuaria aqui — orfao, sem
 * posicao, sem forma de recuperar. Do jeito atual, o pior caso e o inverso:
 * saiu daqui e ainda esta la, o que a fila resolve sozinha.
 *
 * ─── 404 nao e falha ──────────────────────────────────────────────────
 * Aparelho ja apagado do outro lado responde 404, e isso e exatamente o estado
 * desejado. Tratar como erro faria a fila insistir cinco vezes para conseguir
 * o que ja estava conseguido, e terminar marcando `erro` numa exclusao que deu
 * certo.
 */
async function removerDaPlataforma(
  vehicle: { id_traccar: number | bigint | null },
  tenantId: number
): Promise<string> {
  if (!vehicle.id_traccar) return 'Nao havia aparelho vinculado na plataforma.'
  const alvo = String(vehicle.id_traccar)

  // ─── Por que NADA aqui pode lancar ──────────────────────────────────
  // O veiculo JA foi apagado do banco quando esta funcao roda. Deixar uma
  // excecao subir devolveria 500 a uma exclusao que aconteceu: o operador leria
  // "erro", tentaria de novo, receberia "veiculo nao encontrado" e concluiria
  // que o sistema esta quebrado — sem nunca saber que o aparelho continua na
  // plataforma, que era a unica coisa de fato pendente.
  try {
    const svc = await TraccarClientFactory.forTenant(tenantId)
    if (!svc) return 'Plataforma nao configurada: o aparelho NAO foi removido dela.'

    const r = await svc.deleteDevice(alvo)
    if (r.success || r.http_code === 404) return 'Aparelho removido da plataforma.'

    await enfileirarSeRepetivel(r, {
      tenantId, operacao: OPERACOES.DEVICE_EXCLUIR, alvo, origem: 'tela:veiculos',
    })

    // A mensagem diz o que aconteceu de verdade, nas duas saidas. A anterior
    // afirmava sucesso sempre — e foi por isso que o defeito durou meses.
    return ehRepetivel(r)
      ? `Aparelho ${alvo} ainda NAO saiu da plataforma (${descreverFalha(r)}); nova tentativa agendada.`
      : `Aparelho ${alvo} NAO foi removido da plataforma: ${descreverFalha(r)}`
  } catch (e) {
    // Falha de rede ou do proprio montador do cliente. Repetivel por natureza:
    // vai para a fila, como iria um timeout.
    const motivo = e instanceof Error ? e.message : String(e)
    await enfileirarSeRepetivel(
      { success: false, http_code: 0, data: '', error: motivo },
      { tenantId, operacao: OPERACOES.DEVICE_EXCLUIR, alvo, origem: 'tela:veiculos' }
    )
    return `Aparelho ${alvo} ainda NAO saiu da plataforma (${motivo}); nova tentativa agendada.`
  }
}

