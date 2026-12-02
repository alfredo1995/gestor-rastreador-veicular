import type { Prisma } from '@prisma/client'
import { prisma } from '../../config/database.js'
import { errors } from '../../core/response.js'
import { statusCounts } from '../../core/status-counts.js'
import { contem } from '../../core/busca.js'
import { exigirModeloDeContratoDoTenant } from '../../core/vinculos.js'

const FILLABLE = [
  'nome', 'descricao', 'valor', 'periodicidade', 'tempo_contrato',
  'modelo_contrato_id', 'carencia_dias', 'promocional',
] as const
const UPDATABLE = [...FILLABLE, 'status'] as const

function pick<K extends string>(input: Record<string, unknown>, fields: readonly K[]): Record<K, unknown> {
  const out = {} as Record<K, unknown>
  for (const f of fields) if (f in input) out[f] = input[f]
  return out
}

function coerceTypes(data: Record<string, unknown>): void {
  if (data.modelo_contrato_id != null && typeof data.modelo_contrato_id !== 'bigint') {
    data.modelo_contrato_id = BigInt(data.modelo_contrato_id as number | string)
  }
  if ('promocional' in data) {
    const p = data.promocional
    data.promocional = p === true || p === 1 || p === '1' ? 1 : 0
  }
}

function enrich<T extends { promocional?: number | null }>(plan: T): T & { promocional_label: string } {
  return { ...plan, promocional_label: plan.promocional ? 'Sim' : 'Nao' }
}

export interface ListParams {
  tenantId: number
  page: number
  per_page: number
  search?: string
  status?: string
  ordenar?: Ordenacao
}

/**
 * COMO A TABELA DE PREÇOS SE ORDENA.
 *
 * Por nome continua sendo o default, porque é o que o resto do painel espera
 * de `/plans` (o seletor de plano da placa, o do contrato, o da importação), e
 * mudar a ordem padrão mexeria em telas que ninguém pediu.
 *
 * Mas a tela de Planos pede `valor`: a pergunta dela é "qual vale mais", e
 * isso só se responde com os preços em sequência. Em ordem alfabética,
 * "Frota Full" a R$ 39,90 caía entre "Frota" a R$ 54,90 e "Frota Light" a
 * R$ 49,90 — três preços embaralhados em três nomes parecidos, e comparar
 * exigia ler os oito cartões e guardar os números de cabeça.
 */
const ORDENS = {
  nome: { nome: 'asc' },
  menor_valor: { valor: 'asc' },
  maior_valor: { valor: 'desc' },
} as const satisfies Record<string, Prisma.plansOrderByWithRelationInput>

export type Ordenacao = keyof typeof ORDENS

export const ORDENACOES = Object.keys(ORDENS) as [Ordenacao, ...Ordenacao[]]

/** O que cada plano tem de placa — e quantas delas realmente faturam. */
export interface UsoDoPlano {
  /** Placas vinculadas ao plano (`plan_vehicle`), ativadas ou não. */
  placas: number
  /** Dessas, as comercialmente ativas: é o que vira mensalidade. */
  faturando: number
}

/**
 * QUANTAS PLACAS OCUPAM CADA PLANO.
 *
 * Sem este número, a tela de Planos mostrava oito preços e nenhuma pista de
 * quais estão em uso — e a decisão que se toma ali é justamente "posso mexer
 * neste preço?" ou "posso desativar este plano?". Mexer no valor de um plano
 * com 40 placas muda a próxima fatura de 40 clientes; no de um plano com zero,
 * não muda a de ninguém. São duas ações idênticas na tela com consequências
 * opostas, e nada as distinguia.
 *
 * ─── Por que DUAS contagens, e não uma ──────────────────────
 *
 * Porque placa vinculada não é placa cobrada. Quem fatura é
 * `device_assignments` com `status = 'ativo'` E `ativado_em IS NOT NULL` — as
 * duas condições, que são diferentes: a primeira diz que o aparelho está
 * montado, a segunda que o serviço começou a valer. É o par exato que
 * `invoices/mensalidade.ts` usa, e [[mrr-le-o-plano-da-placa]] registra que
 * placa sem `ativado_em` não entra no MRR. Um número só — "12 placas" —
 * faria a tela prometer doze mensalidades onde talvez haja três.
 *
 * ─── Por que `SUM/COUNT(CASE ...)` e não `COUNT(...) FILTER` ──────
 *
 * `FILTER` só existe no PostgreSQL, e este projeto ainda declara os dois
 * dialetos (`schema.prisma` é a base de tipos MySQL). A forma com `CASE` roda
 * nos dois e não custa nada a mais.
 */
export async function usoDosPlanos(tenantId: number): Promise<Map<number, UsoDoPlano>> {
  const linhas = await prisma.$queryRaw<Array<{
    plan_id: bigint; placas: bigint | number; faturando: bigint | number
  }>>`
    SELECT pv.plan_id,
           COUNT(DISTINCT pv.vehicle_id) AS placas,
           COUNT(DISTINCT CASE WHEN da.id IS NOT NULL THEN pv.vehicle_id END) AS faturando
      FROM plan_vehicle pv
      LEFT JOIN device_assignments da
             ON da.vehicle_id = pv.vehicle_id
            AND da.tenant_id = pv.tenant_id
            AND da.status = 'ativo'
            AND da.ativado_em IS NOT NULL
     WHERE pv.tenant_id = ${BigInt(tenantId)}
     GROUP BY pv.plan_id
  `
  const mapa = new Map<number, UsoDoPlano>()
  for (const l of linhas) {
    mapa.set(Number(l.plan_id), { placas: Number(l.placas), faturando: Number(l.faturando) })
  }
  return mapa
}

export async function list(p: ListParams) {
  const where: Prisma.plansWhereInput = { tenant_id: BigInt(p.tenantId) }
  if (p.search) where.nome = contem(p.search)
  if (p.status) where.status = p.status

  const [total, plans, counts, uso] = await Promise.all([
    prisma.plans.count({ where }),
    prisma.plans.findMany({
      where, orderBy: ORDENS[p.ordenar ?? 'nome'],
      skip: (p.page - 1) * p.per_page, take: p.per_page,
    }),
    statusCounts(prisma, 'plans', p.tenantId, ['ativo', 'inativo']),
    usoDosPlanos(p.tenantId),
  ])
  const items = plans.map((plano) => {
    const u = uso.get(Number(plano.id)) ?? { placas: 0, faturando: 0 }
    return { ...enrich(plano), placas: u.placas, placas_faturando: u.faturando }
  })
  return { items, total, counts }
}

export async function findOrFail(id: number, tenantId: number) {
  const p = await prisma.plans.findFirst({ where: { id: BigInt(id), tenant_id: BigInt(tenantId) } })
  if (!p) throw errors.notFound('Plano não encontrado.')
  return p
}

/** Teto de placas listadas na ficha. Lista que para em silêncio mente por omissão. */
const TETO_DE_PLACAS = 300

export interface PlacaDoPlano {
  vehicle_id: number
  placa: string | null
  marca: string | null
  modelo: string | null
  cliente_nome: string | null
  /** `true` quando a placa está comercialmente ativa — a que vira mensalidade. */
  faturando: boolean
}

/**
 * A FICHA DO PLANO — o registro inteiro, o nome do modelo de contrato, e as
 * placas que estão nele.
 *
 * `GET /plans/:id` devolvia só a linha de `plans`: quem quisesse ver o que um
 * plano guarda além do preço tinha de abrir o FORMULÁRIO de edição, que é a
 * tela onde cada tecla reescreve a tabela de preços da empresa. É o mesmo
 * caminho que a ficha do Lead, a do Indicador e a do plano da PLATAFORMA já
 * tinham fechado — ler dentro da tela que escreve convida a salvar por cima de
 * um campo que a pessoa nem sabia que existia.
 *
 * `modelo_contrato_id` é um número: sozinho ele não responde "qual contrato
 * este plano gera", que é a pergunta de quem o abre. Por isso o nome vem
 * junto, e vem de consulta própria — `plans` não declara relação para
 * `contract_templates` no schema.
 */
export async function ficha(id: number, tenantId: number) {
  const plano = await findOrFail(id, tenantId)

  const [modelo, placas, uso] = await Promise.all([
    plano.modelo_contrato_id == null
      ? Promise.resolve(null)
      : prisma.contract_templates.findFirst({
        where: { id: plano.modelo_contrato_id, tenant_id: BigInt(tenantId) },
        select: { id: true, nome: true },
      }),
    prisma.$queryRaw<Array<{
      vehicle_id: bigint; placa: string | null; marca: string | null; modelo: string | null
      cliente_nome: string | null; faturando: bigint | number
    }>>`
      SELECT v.id AS vehicle_id, v.placa, v.marca, v.modelo,
             c.nome AS cliente_nome,
             COUNT(da.id) AS faturando
        FROM plan_vehicle pv
        JOIN vehicles v ON v.id = pv.vehicle_id AND v.tenant_id = pv.tenant_id
        LEFT JOIN clients c ON c.id = v.client_id AND c.tenant_id = pv.tenant_id
        LEFT JOIN device_assignments da
               ON da.vehicle_id = v.id
              AND da.tenant_id = pv.tenant_id
              AND da.status = 'ativo'
              AND da.ativado_em IS NOT NULL
       WHERE pv.tenant_id = ${BigInt(tenantId)} AND pv.plan_id = ${BigInt(id)}
       GROUP BY v.id, v.placa, v.marca, v.modelo, c.nome
       ORDER BY v.placa ASC
       LIMIT ${TETO_DE_PLACAS + 1}
    `,
    usoDosPlanos(tenantId),
  ])

  const u = uso.get(Number(plano.id)) ?? { placas: 0, faturando: 0 }
  const lista: PlacaDoPlano[] = placas.slice(0, TETO_DE_PLACAS).map((l) => ({
    vehicle_id: Number(l.vehicle_id),
    placa: l.placa,
    marca: l.marca,
    modelo: l.modelo,
    cliente_nome: l.cliente_nome,
    faturando: Number(l.faturando) > 0,
  }))

  return {
    ...enrich(plano),
    placas: u.placas,
    placas_faturando: u.faturando,
    modelo_contrato_nome: modelo?.nome ?? null,
    veiculos: lista,
    // O corte É ANUNCIADO: lista que para em silêncio se lê como "e só isso
    // que existe", e aqui a conclusão errada seria "dá para mexer no preço".
    veiculos_nao_listados: Math.max(0, u.placas - lista.length),
  }
}

export async function create(input: Record<string, unknown>, tenantId: number) {
  const data = pick(input, FILLABLE)
  coerceTypes(data)
  await exigirModeloDeContratoDoTenant(data.modelo_contrato_id as bigint | undefined, tenantId)
  return prisma.plans.create({
    data: {
      tenant_id: BigInt(tenantId), status: 'ativo',
      ...data,
      nome: data.nome as string, valor: data.valor as number,
      created_at: new Date(), updated_at: new Date(),
    } as Prisma.plansUncheckedCreateInput,
  })
}

export async function update(id: number, tenantId: number, input: Record<string, unknown>) {
  await findOrFail(id, tenantId)
  const data = pick(input, UPDATABLE)
  coerceTypes(data)
  await exigirModeloDeContratoDoTenant(data.modelo_contrato_id as bigint | undefined, tenantId)
  return prisma.plans.update({
    where: { id: BigInt(id) },
    data: { ...data, updated_at: new Date() } as Prisma.plansUncheckedUpdateInput,
  })
}

export async function softDelete(id: number, tenantId: number) {
  await findOrFail(id, tenantId)
  await prisma.plans.update({
    where: { id: BigInt(id) },
    data: { status: 'inativo', updated_at: new Date() },
  })
}
