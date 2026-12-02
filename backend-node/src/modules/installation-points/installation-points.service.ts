import type { Prisma } from '@prisma/client'
import { prisma } from '../../config/database.js'
import { errors } from '../../core/response.js'
import { statusCounts } from '../../core/status-counts.js'
import { contem } from '../../core/busca.js'
import { geocodificarComMotivo } from '../../services/geocodificacao.js'

const FILLABLE = ['nome', 'responsavel', 'endereco', 'cidade', 'estado', 'telefone', 'valor_por_instalacao'] as const
const UPDATABLE = [...FILLABLE, 'status'] as const

function pick<K extends string>(input: Record<string, unknown>, fields: readonly K[]): Record<K, unknown> {
  const out = {} as Record<K, unknown>
  for (const f of fields) if (f in input) out[f] = input[f]
  return out
}

export interface ListParams {
  tenantId: number
  page: number
  per_page: number
  search?: string
  status?: string
}

export async function list(p: ListParams) {
  const where: Prisma.installation_pointsWhereInput = { tenant_id: BigInt(p.tenantId) }
  if (p.search) {
    where.OR = [
      { nome: contem(p.search) },
      { responsavel: contem(p.search) },
      { cidade: contem(p.search) },
    ]
  }
  if (p.status) where.status = p.status

  const [total, items, counts] = await Promise.all([
    prisma.installation_points.count({ where }),
    prisma.installation_points.findMany({
      where, orderBy: { nome: 'asc' },
      skip: (p.page - 1) * p.per_page, take: p.per_page,
    }),
    statusCounts(prisma, 'installation_points', p.tenantId, ['ativo', 'inativo']),
  ])
  return { items, total, counts }
}

export async function findOrFail(id: number, tenantId: number) {
  const p = await prisma.installation_points.findFirst({
    where: { id: BigInt(id), tenant_id: BigInt(tenantId) },
  })
  if (!p) throw errors.notFound('Ponto de instalação não encontrado.')
  return p
}

export async function show(id: number, tenantId: number) {
  const point = await findOrFail(id, tenantId)
  /*
   * As ordens DESTE ponto saem da COLUNA, e nao do nome dentro do endereco.
   *
   * Ate 06/10/2026 a conta era `UPPER(endereco) LIKE '%' || nome || '%'`, a
   * mesma heuristica que o relatorio de instalacoes abandonou em 27/08/2026 —
   * um ponto chamado "CENTRO" colhia toda ordem cujo endereco contivesse a
   * palavra, e um ponto que ninguem digitou igual no endereco ficava zerado.
   * `service_orders.installation_point_id` existe desde aquela data e e quem
   * responde isso sem adivinhar. Ver `os-ponto-e-vendedor.test.ts`.
   */
  const stats = await prisma.$queryRaw<Array<{ total_os: bigint; concluidas: bigint; pendentes: bigint }>>`
    SELECT COUNT(*) AS total_os,
           SUM(CASE WHEN status = 'concluida' THEN 1 ELSE 0 END) AS concluidas,
           SUM(CASE WHEN status IN ('aberta','agendada','em_andamento') THEN 1 ELSE 0 END) AS pendentes
    FROM service_orders
    WHERE tenant_id = ${BigInt(tenantId)} AND installation_point_id = ${BigInt(id)}
  `
  return {
    ...point,
    os_stats: stats[0]
      ? {
          total_os: Number(stats[0].total_os),
          concluidas: Number(stats[0].concluidas ?? 0),
          pendentes: Number(stats[0].pendentes ?? 0),
        }
      : { total_os: 0, concluidas: 0, pendentes: 0 },
  }
}

/**
 * A COORDENADA do ponto, para ele poder ser desenhado no mapa.
 *
 * Roda no cadastro e sempre que o endereco MUDA — nao a cada abertura de tela:
 * o geocodificador e um servico de cortesia com limite de uma consulta por
 * segundo (ver `services/geocodificacao.ts`).
 *
 * `geocodificado_em` e gravado mesmo quando nao se acha nada. Sem essa marca,
 * endereco que o Nominatim nao conhece seria reconsultado em toda edicao, para
 * sempre, e o cadastro ficaria lento de graca.
 *
 * Nada aqui lanca: ponto sem coordenada e um ponto normal, so sem mapa.
 */
const CAMPOS_DO_ENDERECO = ['endereco', 'cidade', 'estado'] as const

/**
 * O valor que vale DEPOIS da edicao: o que veio no corpo, ou o que ja estava.
 *
 * A edicao parcial manda so o campo mexido, e `undefined` nao e "apagou": e
 * "nao falei disso". Sem esta distincao, trocar so a cidade mandaria o
 * endereco vazio ao geocodificador e o ponto perderia o mapa.
 */
function valorDepoisDaEdicao(
  campo: (typeof CAMPOS_DO_ENDERECO)[number],
  data: Record<string, unknown>,
  atual?: PontoAtual
): string | null {
  return (campo in data ? data[campo] : atual?.[campo]) as string | null
}

/**
 * O ponto como ele esta no banco — endereco E coordenada.
 *
 * A coordenada entra aqui por causa de uma promessa que a tela fazia e o
 * servidor nao cumpria: sem mapa, a ficha diz "salve o cadastro de novo para
 * tentar outra vez", e salvar de novo NAO tentava nada, porque a reconsulta so
 * acontecia quando o endereco MUDAVA. Ponto que ficou sem coordenada — porque
 * o geocodificador recusou naquele minuto, ou porque foi cadastrado antes do
 * mapa existir — nunca mais ganhava mapa por si so.
 */
interface PontoAtual {
  endereco: string | null
  cidade: string | null
  estado: string | null
  latitude: unknown
}

async function coordenadasDoEndereco(
  data: Record<string, unknown>,
  atual?: PontoAtual
): Promise<Record<string, unknown>> {
  const mudou = CAMPOS_DO_ENDERECO.some(
    (c) => c in data && String(data[c] ?? '') !== String(atual?.[c] ?? '')
  )
  // Ponto SEM coordenada tenta de novo a cada gravacao que traga o endereco —
  // e o que faz a instrucao da tela ser verdade. Ponto que ja tem mapa fica
  // intocado: nao gasta consulta, e nenhuma edicao de telefone o apaga.
  const pediuDeNovo = atual != null && atual.latitude == null && 'endereco' in data
  if (atual && !mudou && !pediuDeNovo) return {}

  const r = await geocodificarComMotivo(
    valorDepoisDaEdicao('endereco', data, atual),
    valorDepoisDaEdicao('cidade', data, atual),
    valorDepoisDaEdicao('estado', data, atual)
  )

  /*
   * 429 NAO APAGA COORDENADA BOA.
   *
   * Antes a funcao chamava `geocodificar`, que devolve so a coordenada: "o
   * servico nao conhece este endereco" e "o servico recusou atender" viravam
   * o mesmo `null`, e a gravacao zerava latitude e longitude e carimbava
   * `geocodificado_em` — a marca que diz "ja tentamos, nao tente de novo".
   *
   * O prejuizo e conhecido e esta medido em `services/geocodificacao.ts`: em
   * 07/10/2026, um minuto de 429 do Nominatim marcou 42 enderecos BONS da
   * empresa 66 como irresoluveis para sempre. Ali o conserto foi criar
   * `geocodificarComMotivo`; aqui o caller continuava usando a porta antiga,
   * entao o ponto de instalacao seguia exposto — e agora MAIS exposto, porque
   * o retorno acima faz ponto sem coordenada consultar a cada gravacao, o que
   * multiplica as chances de cair numa recusa.
   *
   * `servico_indisponivel` e temporario: nao se escreve nada, o que estava no
   * banco fica, e a proxima gravacao tenta de novo.
   */
  if (r.motivo === 'servico_indisponivel') return {}

  return {
    latitude: r.coordenada?.latitude ?? null,
    longitude: r.coordenada?.longitude ?? null,
    geocodificado_em: new Date(),
  }
}

export async function create(input: Record<string, unknown>, tenantId: number) {
  const data = pick(input, FILLABLE)
  const mapa = await coordenadasDoEndereco(data)
  return prisma.installation_points.create({
    data: {
      tenant_id: BigInt(tenantId), status: 'ativo',
      ...data, ...mapa, nome: data.nome as string,
      created_at: new Date(),
    } as Prisma.installation_pointsUncheckedCreateInput,
  })
}

export async function update(id: number, tenantId: number, input: Record<string, unknown>) {
  const atual = await findOrFail(id, tenantId)
  const data = pick(input, UPDATABLE)
  const mapa = await coordenadasDoEndereco(data, {
    endereco: atual.endereco, cidade: atual.cidade, estado: atual.estado,
    latitude: atual.latitude,
  })
  return prisma.installation_points.update({
    where: { id: BigInt(id) },
    data: { ...data, ...mapa, updated_at: new Date() } as Prisma.installation_pointsUncheckedUpdateInput,
  })
}

export async function softDelete(id: number, tenantId: number) {
  await findOrFail(id, tenantId)
  await prisma.installation_points.update({
    where: { id: BigInt(id) },
    data: { status: 'inativo', updated_at: new Date() },
  })
}
