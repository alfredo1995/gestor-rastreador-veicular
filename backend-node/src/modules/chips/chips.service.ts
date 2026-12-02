import type { Prisma } from '@prisma/client'
import { prisma } from '../../config/database.js'
import { statusCounts } from '../../core/status-counts.js'
import {
  agruparCampo,
  condicaoDoGrupo,
  chaveCrua,
  GRUPO_VAZIO,
  type DelegadoAgrupavel,
  type Grupo,
} from '../../core/facetas.js'
import { contem } from '../../core/busca.js'

/** Os quatro estados do chip. Mesma lista dos cartoes contadores da tela. */
export const STATUS_DE_CHIP = ['disponivel', 'em_uso', 'cancelado', 'defeito'] as const

const ROTULO_DO_STATUS: Record<string, string> = {
  disponivel: 'Disponível',
  em_uso: 'Em uso',
  cancelado: 'Cancelado',
  defeito: 'Defeito',
}

/**
 * Campos que ganham seletor acima da tabela.
 *
 * `operadora` e `fornecedor` sao texto livre e passam pelo agrupamento de
 * grafias (CHIP MAX / CHIPMAX, TRACK MAX / TRACKMAX aparecem juntos no mesmo
 * parque). `status` e enum e usa a chave crua: e o mesmo parametro que os
 * <StatusFilterCards> ja mandam, entao cartao e lista suspensa apontam para o
 * mesmo recorte em vez de brigarem pela query string.
 */
export type CampoFacetado = 'operadora' | 'fornecedor' | 'pacote_dados' | 'status'
const TEXTO_LIVRE = ['operadora', 'fornecedor', 'pacote_dados'] as const

export interface FiltrosDeBusca {
  tenantId: number
  search?: string
  status?: string
  operadora?: string
  fornecedor?: string
  pacote_dados?: string
}

const chips = () => prisma.chips as unknown as DelegadoAgrupavel

/** Chip sem status gravado: o `status` e NOT NULL, entao o vazio e string. */
function condicaoDeStatus(chave: string): Prisma.chipsWhereInput {
  return chave === GRUPO_VAZIO ? { status: '' } : { status: chave }
}

/**
 * O `where` da listagem. Os filtros entram num `AND` em vez de virarem chaves
 * soltas do objeto porque busca e grupo usam `OR` cada um — postos lado a
 * lado, o segundo apagaria o primeiro.
 *
 * `ignorar` serve as contagens dos seletores, que precisam do recorte SEM o
 * proprio filtro.
 */
async function montarWhere(
  p: FiltrosDeBusca,
  ignorar?: CampoFacetado
): Promise<Prisma.chipsWhereInput> {
  const where: Prisma.chipsWhereInput = { tenant_id: BigInt(p.tenantId) }
  const condicoes: Prisma.chipsWhereInput[] = []

  if (p.search) {
    condicoes.push({
      OR: [
        { iccid: contem(p.search) },
        { numero: contem(p.search) },
        { linha: contem(p.search) },
        { operadora: contem(p.search) },
        { fornecedor: contem(p.search) },
      ],
    })
  }

  if (p.status && ignorar !== 'status') condicoes.push(condicaoDeStatus(p.status))

  for (const campo of TEXTO_LIVRE) {
    const chave = p[campo]
    if (!chave || campo === ignorar) continue
    condicoes.push(
      (await condicaoDoGrupo(
        chips(),
        campo,
        { tenant_id: BigInt(p.tenantId) },
        chave
      )) as Prisma.chipsWhereInput
    )
  }

  if (condicoes.length) where.AND = condicoes
  return where
}

/** Troca o valor do banco pelo nome que se le na tela, sem perder a chave. */
function rotularStatus(grupos: Grupo[]): Grupo[] {
  return grupos.map((g) => ({ ...g, rotulo: ROTULO_DO_STATUS[g.chave] ?? g.rotulo }))
}

/**
 * As opcoes dos tres seletores, ja contadas dentro do recorte atual.
 *
 * Cada lista ignora o proprio filtro e respeita os demais — e o que evita o
 * beco sem saida: com uma operadora escolhida, a lista de operadoras continua
 * inteira (da para trocar), enquanto a de fornecedores mostra so os daquela
 * operadora, com o numero que a listagem vai de fato devolver.
 */
export async function facets(p: FiltrosDeBusca) {
  const [operadoras, fornecedores, pacotes, status] = await Promise.all([
    montarWhere(p, 'operadora').then((w) => agruparCampo(chips(), 'operadora', w)),
    montarWhere(p, 'fornecedor').then((w) => agruparCampo(chips(), 'fornecedor', w)),
    // "1GB", "1 GB" e "1gb" sao o mesmo pacote escrito de tres jeitos,
    // entao ele passa pelo mesmo agrupamento de grafias dos demais.
    montarWhere(p, 'pacote_dados').then((w) => agruparCampo(chips(), 'pacote_dados', w)),
    montarWhere(p, 'status')
      .then((w) => agruparCampo(chips(), 'status', w, chaveCrua))
      .then(rotularStatus),
  ])
  return { operadoras, fornecedores, pacotes, status }
}

export interface ListParams extends FiltrosDeBusca {
  page: number
  per_page: number
}

export async function list(p: ListParams) {
  const where = await montarWhere(p)

  const [total, items, counts] = await Promise.all([
    prisma.chips.count({ where }),
    prisma.chips.findMany({
      where,
      orderBy: { created_at: 'desc' },
      skip: (p.page - 1) * p.per_page,
      take: p.per_page,
    }),
    statusCounts(prisma, 'chips', p.tenantId, [...STATUS_DE_CHIP]),
  ])

  // O rastreador de cada chip vem numa segunda consulta, so para os da PAGINA:
  // sao no maximo algumas dezenas de ids, e o vinculo nao existe como relacao
  // no Prisma (device_id e coluna solta, sem chave estrangeira declarada).
  // Sem isto o vinculo seria invisivel na tela — gravado e mudo.
  const idsDeRastreador = [...new Set(items.map((c) => c.device_id).filter((id): id is bigint => id !== null))]
  const rastreadores = idsDeRastreador.length
    ? await prisma.devices.findMany({
        where: { id: { in: idsDeRastreador }, tenant_id: BigInt(p.tenantId) },
        select: { id: true, imei: true, modelo: true },
      })
    : []
  const porId = new Map(rastreadores.map((d) => [String(d.id), d]))

  const comRastreador = items.map((c) => {
    const d = c.device_id === null ? null : porId.get(String(c.device_id))
    return { ...c, rastreador_imei: d?.imei ?? null, rastreador_modelo: d?.modelo ?? null }
  })

  return { items: comRastreador, total, counts }
}

/**
 * UM CHIP, com a CADEIA inteira: chip → rastreador → veiculo → cliente.
 *
 * Entrou em 09/10/2026 com a ficha de leitura do chip. Ate aqui
 * `GET /chips/:id` devolvia a linha crua da tabela — menos do que a propria
 * LISTAGEM, que ja junta o IMEI do rastreador. Abrir um registro e receber
 * menos do que a lista mostra e a definicao de rota que ninguem usou.
 *
 * A cadeia e o que a ficha existe para responder, e ela nao cabe em lugar
 * nenhum do cartao: quando a conta do fornecedor de chips chega com uma linha
 * consumindo dados demais, a pergunta seguinte e "esse chip esta no carro de
 * quem?" — e hoje ela custa tres telas (Chips → Rastreadores → Veiculos).
 *
 * Tudo recortado por `tenant_id` em CADA passo, e nao so no chip: a chave
 * estrangeira diz que a linha existe, nao de quem ela e
 * ([[fk-nao-protege-multi-empresa]]). Um `device_id` apontando para aparelho
 * de outra empresa devolve `rastreador: null`, que e a verdade desta empresa.
 */
export async function show(id: number, tenantId: number) {
  const chip = await prisma.chips.findFirst({
    where: { id: BigInt(id), tenant_id: BigInt(tenantId) },
  })
  if (!chip) return null

  if (chip.device_id === null) {
    return { ...chip, rastreador: null, montagem: null }
  }

  const rastreador = await prisma.devices.findFirst({
    where: { id: chip.device_id, tenant_id: BigInt(tenantId) },
    select: { id: true, imei: true, modelo: true, fabricante: true, tecnologia: true, status: true },
  })
  if (!rastreador) return { ...chip, rastreador: null, montagem: null }

  /* A montagem de HOJE, e nao a ultima criada: remover um conjunto e baixa
     logica (`status='removido'` + `data_remocao`), entao a linha antiga fica na
     tabela. Pegar a mais recente sem filtrar por `ativo` mostraria o carro
     anterior de um rastreador que ja trocou de veiculo — com cara de resposta
     certa, que e o modo de errar que ninguem percebe. */
  const [montagem] = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    SELECT da.id, da.data_instalacao, da.ativado_em,
           v.id AS vehicle_id, v.placa, v.marca, v.modelo AS veiculo_modelo,
           c.id AS client_id, c.nome AS client_nome
    FROM device_assignments da
    LEFT JOIN vehicles v ON v.id = da.vehicle_id AND v.tenant_id = da.tenant_id
    LEFT JOIN clients c ON c.id = v.client_id AND c.tenant_id = v.tenant_id
    WHERE da.device_id = ${rastreador.id} AND da.tenant_id = ${BigInt(tenantId)}
      AND da.status = 'ativo' AND da.data_remocao IS NULL
    ORDER BY da.created_at DESC
    LIMIT 1
  `
  return { ...chip, rastreador, montagem: montagem ?? null }
}
