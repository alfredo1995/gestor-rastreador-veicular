/**
 * O MRR — a receita recorrente que a FATURA cobraria.
 *
 * ─── O defeito que isto corrige ───────────────────────────────────────
 *
 * Ate 03/09/2026 o MRR era `SUM(clients.valor_mensal)`. O preco deixou de morar
 * no cliente e passou a morar na PLACA na v6.8.29/36 — e o indicador continuou
 * olhando para o campo antigo. Medido em producao naquele dia:
 *
 *     RASTOR Demo    painel R$ 0,00   e 24 placas ativadas e precificadas
 *     Frota Segura   painel R$ 0,00   e  6 placas ativadas e precificadas
 *
 * E nao era so o MRR: `ARR = mrr * 12`, `ARPU = mrr / clientes`, e dali saem
 * LTV e payback. Um campo errado contaminava cinco indicadores.
 *
 * ─── A regra e a MESMA da cobranca, e isso nao e opcional ─────────────
 *
 * Painel e fatura discordando sobre o mesmo cliente e o defeito que a v6.8.18
 * ja corrigiu uma vez (o anual contado doze vezes). A decisao aqui e copiada de
 * `calcularMensalidade`, passo a passo:
 *
 *   1. so PLACA ATIVADA conta — `device_assignments.ativado_em IS NOT NULL`.
 *      Placa cadastrada, montada e ate precificada que nunca foi ativada por
 *      uma OS concluida NAO e faturada, e portanto nao e receita recorrente;
 *   2. o preco da placa e o REAJUSTE vigente, se houver, e o do plano se nao;
 *   3. se TODAS as placas do cliente tem plano e ele nao e anual, o valor e a
 *      soma dos planos;
 *   4. se alguma placa esta sem plano, o preco sai do cadastro do cliente —
 *      exatamente como a fatura faz, e pelo mesmo motivo;
 *   5. cliente ANUAL nao usa plano por placa (recusa deliberada de
 *      `calcularMensalidade`) e seu `valor_mensal` guarda o valor do ANO,
 *      entao entra dividido por doze;
 *   6. o desconto e um VALOR, aplicado uma vez por cliente.
 *
 * O que NAO se copia e o pro rata: MRR e regime permanente, e nao a primeira
 * fatura. Aqui o mes conta sempre inteiro.
 *
 * ─── O numero baixo nao e defeito, e diagnostico ──────────────────────
 *
 * Empresa com 60 placas precificadas e 6 ativadas tem MRR de 6 placas — porque
 * e isso que ela fatura. Mostrar as 60 esconderia 54 placas instaladas que
 * nunca comecaram a ser cobradas, que e um problema de dinheiro de verdade.
 * Por isso o retorno carrega a contagem: quem le o numero precisa poder ver a
 * distancia entre o que esta no ar e o que esta sendo faturado.
 */
import { prisma } from '../../config/database.js'

/**
 * A COMPETENCIA que o MRR mede: o proximo mes INTEIRO.
 *
 * Nao e o mes corrente, e a escolha tem duas razoes.
 *
 * A primeira e o PRO RATA. `calcularMensalidade` cobra a placa ativada no dia
 * 15 por meio mes (clausula 12.2), e isso e correto na fatura e errado no MRR:
 * receita RECORRENTE e o que se repete, e nao a primeira cobranca quebrada.
 * Medindo o proximo mes cheio, toda placa ja ativada conta o mes inteiro.
 *
 * A segunda e o REAJUSTE. A cobranca usa o preco vigente no INICIO da
 * competencia — um reajuste que passa a valer no dia 10 entra na fatura do mes
 * seguinte. O MRR acompanha, senao os dois discordariam pelos dez dias em que a
 * regra do reajuste ainda nao pegou.
 *
 * Somando: dado o mesmo periodo, `mrrDaEmpresa` e `calcularMensalidade` tem de
 * devolver o MESMO numero para cada cliente — e ha teste que compara os dois,
 * cliente a cliente, contra o banco.
 *
 * A soma dos meses e feita a mao, e nao com `setMonth(+1)`: em 31 de janeiro
 * aquilo devolve 3 de marco, e o "mes seguinte" pularia fevereiro inteiro.
 */
export interface Competencia {
  inicio: Date
  fim: Date
}

export function proximaCompetencia(agora: Date = new Date()): Competencia {
  return {
    inicio: new Date(agora.getFullYear(), agora.getMonth() + 1, 1, 0, 0, 0, 0),
    fim: new Date(agora.getFullYear(), agora.getMonth() + 2, 0, 23, 59, 59, 999),
  }
}

/**
 * Uma placa ativada, com o preco que vale hoje.
 *
 * `removido_em` e nulo enquanto a montagem esta viva. Ele existe porque a serie
 * mes a mes precisa saber quando a placa deixou de ser faturada — remover uma
 * montagem e baixa logica, entao a linha antiga fica.
 */
export interface PlacaFaturavel {
  client_id: number
  ativado_em: Date
  removido_em: Date | null
  /** Nulo quando a placa nao tem plano — e o que joga o cliente no valor de cadastro. */
  preco: number | null
}

export interface ClienteParaMrr {
  id: number
  nome: string
  periodicidade: string | null
  valor_mensal: number
  desconto: number
}

export interface MrrDeUmCliente {
  client_id: number
  nome: string
  /** A mesma nomenclatura de `calcularMensalidade`. */
  origem: 'planos' | 'valor_do_cliente' | 'sem_cobranca'
  placas_ativadas: number
  placas_sem_plano: number
  /** Contribuicao MENSAL. Anual ja vem dividido por doze. */
  valor: number
}

export interface MrrDaEmpresa {
  mrr: number
  clientes_ativos: number
  /** Quantos de fato contribuem — os outros nao sao faturados. */
  clientes_faturaveis: number
  placas_ativadas: number
  /** Montadas e no ar, mas sem ativacao comercial: instaladas e nao cobradas. */
  placas_montadas_sem_ativacao: number
  por_cliente: MrrDeUmCliente[]
}

const numero = (v: unknown) => Number(v ?? 0)
const centavos = (v: number) => Math.round(v * 100) / 100

/** O mesmo criterio de `ehAnual` da cobranca — divergir faria os dois discordarem. */
const ehAnual = (p: string | null) => String(p ?? '').trim().toLowerCase() === 'anual'

/**
 * A contribuicao de UM cliente, dadas as placas dele que estavam faturaveis.
 *
 * Recebe as placas ja filtradas, e nao um momento: e o que permite a serie
 * mes a mes usar exatamente esta decisao, sem uma segunda escrita da regra.
 */
export function contribuicaoDoCliente(c: ClienteParaMrr, placas: PlacaFaturavel[]): MrrDeUmCliente {
  const semPlano = placas.filter((p) => p.preco == null).length
  const base = {
    client_id: c.id,
    nome: c.nome,
    placas_ativadas: placas.length,
    placas_sem_plano: semPlano,
  }

  // Sem placa ativada nao ha servico prestado — e a fatura tambem nao sai.
  if (placas.length === 0) return { ...base, origem: 'sem_cobranca', valor: 0 }

  const desconto = numero(c.desconto)
  const anual = ehAnual(c.periodicidade)

  if (semPlano === 0 && !anual) {
    const soma = placas.reduce((a, p) => a + numero(p.preco), 0)
    return { ...base, origem: 'planos', valor: centavos(Math.max(soma - desconto, 0)) }
  }

  const doCliente = numero(c.valor_mensal)
  if (doCliente <= 0) return { ...base, origem: 'sem_cobranca', valor: 0 }

  const liquido = Math.max(doCliente - desconto, 0)
  return { ...base, origem: 'valor_do_cliente', valor: centavos(anual ? liquido / 12 : liquido) }
}

/**
 * Todas as placas ATIVADAS da empresa — inclusive as ja removidas.
 *
 * As removidas vem porque a serie mes a mes precisa delas: uma placa retirada
 * em junho contribuiu ate junho. Filtrar aqui pelas vivas obrigaria uma segunda
 * consulta para a serie, e duas consultas divergem.
 *
 * O reajuste vem por subconsulta correlacionada, e nao por `LATERAL`: a versao
 * com LATERAL so roda no PostgreSQL, e este projeto declara os dois bancos.
 */
export async function placasFaturaveis(
  tenantId: bigint | number,
  precoEm: Date
): Promise<PlacaFaturavel[]> {
  const linhas = await prisma.$queryRaw<
    Array<{ client_id: bigint; ativado_em: Date; removido_em: Date | null; preco: unknown }>
  >`
    SELECT v.client_id, da.ativado_em,
           CASE WHEN da.status = 'ativo' THEN NULL ELSE da.data_remocao END AS removido_em,
           COALESCE(
             (SELECT rj.valor_novo FROM reajustes rj
               WHERE rj.tenant_id = da.tenant_id
                 AND rj.vehicle_id = da.vehicle_id
                 AND rj.vigencia <= ${precoEm}
               ORDER BY rj.vigencia DESC LIMIT 1),
             p.valor
           ) AS preco
      FROM device_assignments da
      JOIN vehicles v ON v.id = da.vehicle_id AND v.tenant_id = da.tenant_id
      LEFT JOIN plan_vehicle pv ON pv.vehicle_id = v.id AND pv.tenant_id = da.tenant_id
      LEFT JOIN plans p ON p.id = pv.plan_id AND p.tenant_id = da.tenant_id
     WHERE da.tenant_id = ${tenantId}
       AND da.ativado_em IS NOT NULL
       AND v.client_id IS NOT NULL
  `

  return linhas.map((l) => ({
    client_id: Number(l.client_id),
    ativado_em: l.ativado_em,
    removido_em: l.removido_em,
    preco: l.preco == null ? null : Number(l.preco),
  }))
}

/** Agrupa por cliente uma unica vez — a serie percorre doze meses sobre o mesmo mapa. */
export function agruparPorCliente(placas: PlacaFaturavel[]): Map<number, PlacaFaturavel[]> {
  const mapa = new Map<number, PlacaFaturavel[]>()
  for (const p of placas) {
    const lista = mapa.get(p.client_id)
    if (lista) lista.push(p)
    else mapa.set(p.client_id, [p])
  }
  return mapa
}

/**
 * As placas que estavam sendo faturadas num instante.
 *
 * Ativada ate la e ainda nao removida. E a mesma pergunta que a fatura faz, so
 * que olhando para tras.
 */
export const placasEm = (placas: PlacaFaturavel[], momento: Date): PlacaFaturavel[] =>
  placas.filter((p) => p.ativado_em <= momento && (p.removido_em == null || p.removido_em > momento))

/** Montagens no ar sem ativacao comercial: instaladas, e nao cobradas. */
async function montadasSemAtivacao(tenantId: bigint | number): Promise<number> {
  const r = await prisma.$queryRaw<Array<{ n: bigint | number }>>`
    SELECT count(*) AS n FROM device_assignments
     WHERE tenant_id = ${tenantId} AND status = 'ativo' AND ativado_em IS NULL
  `
  return Number(r[0]?.n ?? 0)
}

/** Os clientes ativos, com o que a cobranca le do cadastro deles. */
export async function clientesAtivos(tenantId: bigint | number): Promise<ClienteParaMrr[]> {
  const linhas = await prisma.clients.findMany({
    where: { tenant_id: BigInt(tenantId), status: 'ativo' },
    select: { id: true, nome: true, periodicidade: true, valor_mensal: true, desconto: true },
    orderBy: { id: 'asc' },
  })

  return linhas.map((c) => ({
    id: Number(c.id),
    nome: c.nome ?? '',
    periodicidade: c.periodicidade ?? null,
    valor_mensal: numero(c.valor_mensal),
    desconto: numero(c.desconto),
  }))
}

export async function mrrDaEmpresa(
  tenantId: bigint | number,
  competencia: Competencia = proximaCompetencia()
): Promise<MrrDaEmpresa> {
  const [clientes, placas, semAtivacao] = await Promise.all([
    clientesAtivos(tenantId),
    placasFaturaveis(tenantId, competencia.inicio),
    montadasSemAtivacao(tenantId),
  ])

  const porCliente = agruparPorCliente(placas)
  const doCliente = (id: number) => placasEm(porCliente.get(id) ?? [], competencia.inicio)

  const linhas = clientes.map((c) => contribuicaoDoCliente(c, doCliente(c.id)))

  return {
    mrr: centavos(linhas.reduce((a, c) => a + c.valor, 0)),
    clientes_ativos: linhas.length,
    clientes_faturaveis: linhas.filter((c) => c.valor > 0).length,
    placas_ativadas: linhas.reduce((a, c) => a + c.placas_ativadas, 0),
    placas_montadas_sem_ativacao: semAtivacao,
    por_cliente: linhas,
  }
}
