/**
 * O reajuste anual que a clausula 12.3 promete e ninguem aplicava.
 *
 * ─── O que o contrato diz, e de onde sai cada peca ────────────────────
 *
 *   12.3  "Os valores serao reajustados anualmente, a cada 12 (doze) meses
 *          contados do INICIO DA VIGENCIA, pela variacao acumulada do IPCA."
 *   13.1  "O contrato vigorara pelo prazo indicado (...) contado da ATIVACAO."
 *
 * Juntas, as duas dizem que o aniversario e 12 meses depois de
 * `device_assignments.ativado_em` — a MESMA data que ja decide a primeira
 * fatura (12.2) e a vigencia. Nao houve nada a inventar aqui: a regra estava
 * escrita, e o sistema so nao a executava.
 *
 * Medido em 27/08/2026, quando este arquivo nasceu: de 346 placas ativadas,
 * **168 ja tinham passado dos 12 meses** e quatro, ativadas em 2023, ja tinham
 * DOIS aniversarios vencidos. Nao e receita hipotetica — e receita que o
 * contrato autoriza e que nunca foi cobrada.
 *
 * ─── Tres recusas, e o motivo de cada uma ─────────────────────────────
 *
 * 1. NAO REAJUSTA SEM O INDICE COMPLETO. Se faltar um mes da janela de 12, a
 *    placa sai com `motivo` dizendo quais faltam e o valor NAO muda. A
 *    tentacao seria pular o mes ausente e acumular os 11 que ha — o resultado
 *    seria um numero plausivel, indistinguivel do certo, aplicado ao que o
 *    cliente paga. Indice incompleto e a unica coisa pior que indice nenhum.
 *
 * 2. NAO APLICA SOZINHO. Este modulo CALCULA e PROPOE; quem aplica e uma
 *    chamada explicita. Reajuste e aumento de preco em contrato vigente, e a
 *    empresa costuma querer avisar antes, escalonar, ou abrir mao para um
 *    cliente especifico. Um worker que subisse o preco de 168 placas de
 *    madrugada seria descoberto pela reclamacao, nao pelo relatorio.
 *
 * 3. NAO INVENTA O VALOR BASE. Placa sem preco nenhum — e sao muitas: 86
 *    clientes com placa no ar e nenhum valor cadastrado — nao entra. Reajustar
 *    zero da zero, e apresentar isso como "reajustado" esconderia o problema
 *    de baixo do problema.
 *
 * ─── Por que o valor vigente e o do ULTIMO reajuste ───────────────────
 *
 * `reajustes.valor_novo` guarda o valor final, e nao so o fator. Uma placa de
 * 2023 tem dois aniversarios: remultiplicar os fatores a cada fatura faria o
 * resultado depender da ordem e do arredondamento de cada etapa, e duas
 * consultas poderiam devolver centavos diferentes para o mesmo mes. Com o
 * valor final gravado, o preco vigente e uma leitura, nao uma conta.
 */

import { prisma } from '../../config/database.js'

/** O indice que a clausula 12.3 nomeia. */
export const INDICE_PADRAO = 'ipca'

export interface JanelaDoIndice {
  /** Primeiro mes contado, dia 1. */
  inicio: Date
  /** Ultimo mes contado, dia 1. */
  fim: Date
}

export interface PlacaParaReajustar {
  vehicle_id: number
  placa: string | null
  cliente: string
  client_id: number
  ativado_em: string
  /** Quantos aniversarios ja venceram e nao foram aplicados. */
  aniversarios_vencidos: number
  /** O aniversario que ESTA proposta atende. */
  vigencia: string
  valor_atual: number
  /** Nulo quando nao da para calcular — `motivo` diz por que. */
  valor_novo: number | null
  variacao_pct: number | null
  janela: { inicio: string; fim: string } | null
  motivo?: string
}

/** Primeiro dia do mes de uma data, em UTC. */
function mes(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1))
}

function iso(d: Date): string {
  return d.toISOString().slice(0, 10)
}

/** Soma meses ao primeiro dia do mes. */
function somarMeses(d: Date, n: number): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1))
}

/**
 * A janela de 12 meses que reajusta um aniversario.
 *
 * Termina no mes ANTERIOR ao aniversario, e nao no mes dele: o IPCA de agosto
 * so e publicado em setembro. Usar o mes corrente faria a placa cujo
 * aniversario cai hoje esperar a divulgacao — e, pior, faria o mesmo
 * aniversario dar resultado diferente conforme o dia em que alguem rodasse.
 */
export function janelaDoAniversario(vigencia: Date): JanelaDoIndice {
  const fim = somarMeses(mes(vigencia), -1)
  return { inicio: somarMeses(fim, -11), fim }
}

/**
 * Acumula a variacao dos meses da janela.
 *
 * Composto, e nao somado: 1% ao mes por 12 meses da 12,68% e nao 12%. Somar
 * seria subestimar sempre — e a favor de quem paga, o que faz o defeito nao
 * gerar reclamacao e nunca ser descoberto.
 */
export function acumular(variacoesPct: number[]): number {
  const fator = variacoesPct.reduce((f, v) => f * (1 + v / 100), 1)
  return Math.round((fator - 1) * 100 * 10_000) / 10_000
}

/** Os meses da janela que o banco conhece, em ordem. */
async function variacoesDaJanela(
  indice: string, janela: JanelaDoIndice
): Promise<Map<string, number>> {
  const linhas = await prisma.indices_economicos.findMany({
    where: { indice, competencia: { gte: janela.inicio, lte: janela.fim } },
    select: { competencia: true, variacao_pct: true },
  })
  return new Map(linhas.map((l) => [iso(l.competencia), Number(l.variacao_pct)]))
}

/** Os 12 meses que a janela exige, em ordem. */
function mesesDaJanela(janela: JanelaDoIndice): string[] {
  const meses: string[] = []
  for (let i = 0; i < 12; i++) meses.push(iso(somarMeses(janela.inicio, i)))
  return meses
}

export interface AcumuladoDaJanela {
  variacao_pct: number | null
  faltando: string[]
}

/**
 * O acumulado da janela, ou a lista do que falta.
 *
 * Nunca devolve os dois: ou a janela esta completa e ha um numero, ou ha
 * buraco e nao ha numero nenhum. Ver a recusa 1 no cabecalho.
 */
export async function acumuladoDaJanela(
  indice: string, janela: JanelaDoIndice
): Promise<AcumuladoDaJanela> {
  const conhecidas = await variacoesDaJanela(indice, janela)
  const exigidos = mesesDaJanela(janela)
  const faltando = exigidos.filter((m) => !conhecidas.has(m))
  if (faltando.length > 0) return { variacao_pct: null, faltando }
  return { variacao_pct: acumular(exigidos.map((m) => conhecidas.get(m) as number)), faltando: [] }
}

interface LinhaCandidata {
  vehicle_id: bigint
  placa: string | null
  client_id: bigint
  cliente: string
  ativado_em: Date
  valor_plano: unknown
  valor_cliente: unknown
  ultimo_reajuste: Date | null
  valor_vigente: unknown
}

/**
 * Placas ativadas ha 12 meses ou mais, com o preco que vale HOJE.
 *
 * ─── Por que o preco tem de vir do PLANO DA PLACA ─────────────────────
 *
 * A primeira versao desta consulta caia para `clients.valor_mensal` quando a
 * placa nao tinha plano, do mesmo jeito que `mensalidade.ts` faz para faturar.
 * Estava errado, e o erro era caro: `valor_mensal` e um valor por CLIENTE. Um
 * cliente com cinco placas nesse caminho geraria CINCO propostas de reajuste
 * do mesmo valor — e aplicar duas delas subiria o preco dele duas vezes, sobre
 * uma mensalidade que a fatura cobra UMA vez.
 *
 * Reajuste por placa exige preco por placa. Onde o preco ainda e do cliente, a
 * placa sai em `impedidas` dizendo isso — e o caminho para destravar e o mesmo
 * que o sistema ja quer: atribuir plano a placa.
 *
 * `valor_vigente` e o ultimo reajuste quando ha um, e o valor do plano quando
 * nao ha — a mesma precedencia que `mensalidade.ts` usa. Se as duas
 * discordassem, o reajuste subiria um valor que a fatura nao cobra.
 */
async function candidatas(tenantId: number, agora: Date): Promise<LinhaCandidata[]> {
  return prisma.$queryRaw<LinhaCandidata[]>`
    SELECT da.vehicle_id, v.placa, v.client_id, c.nome AS cliente, da.ativado_em,
           p.valor AS valor_plano,
           c.valor_mensal AS valor_cliente,
           r.vigencia AS ultimo_reajuste,
           COALESCE(r.valor_novo, p.valor) AS valor_vigente
      FROM device_assignments da
      JOIN vehicles v ON v.id = da.vehicle_id AND v.tenant_id = da.tenant_id
      JOIN clients  c ON c.id = v.client_id AND c.tenant_id = v.tenant_id
      LEFT JOIN plan_vehicle pv ON pv.vehicle_id = v.id AND pv.tenant_id = da.tenant_id
      LEFT JOIN plans p ON p.id = pv.plan_id AND p.tenant_id = da.tenant_id
      LEFT JOIN LATERAL (
        SELECT vigencia, valor_novo FROM reajustes
         WHERE tenant_id = da.tenant_id AND vehicle_id = da.vehicle_id
         ORDER BY vigencia DESC LIMIT 1
      ) r ON TRUE
     WHERE da.tenant_id = ${tenantId}
       AND da.status = 'ativo'
       AND da.ativado_em IS NOT NULL
       AND da.ativado_em <= ${agora}::timestamp - interval '12 months'
     ORDER BY c.nome, v.placa
  `
}

/**
 * O proximo aniversario a reajustar de uma placa, e quantos ficaram para tras.
 *
 * Quem tem dois aniversarios vencidos e reajustado UM DE CADA VEZ, do mais
 * antigo para o mais novo: cada um tem a sua janela de indice e o seu valor de
 * partida, e juntar os dois num salto so daria um numero que nao corresponde a
 * clausula nenhuma. As quatro placas de 2023 estao nesse caso.
 */
export function proximoAniversario(
  ativadoEm: Date, ultimoAplicado: Date | null, agora: Date
): { vigencia: Date; vencidos: number } | null {
  const base = mes(ativadoEm)
  const dia = ativadoEm.getUTCDate()
  let n = 1
  if (ultimoAplicado) {
    // Quantos aniversarios ja foram cobertos.
    const anos = ultimoAplicado.getUTCFullYear() - ativadoEm.getUTCFullYear()
    const meses = anos * 12 + (ultimoAplicado.getUTCMonth() - base.getUTCMonth())
    n = Math.floor(meses / 12) + 1
  }
  const vigencia = new Date(Date.UTC(ativadoEm.getUTCFullYear() + n, ativadoEm.getUTCMonth(), dia))
  if (vigencia > agora) return null

  let vencidos = 0
  for (let k = n; ; k++) {
    const d = new Date(Date.UTC(ativadoEm.getUTCFullYear() + k, ativadoEm.getUTCMonth(), dia))
    if (d > agora) break
    vencidos++
  }
  return { vigencia, vencidos }
}

export interface PrevisaoDoReajuste {
  tenant_id: number
  indice: string
  /** Placas cujo valor mudaria. */
  a_reajustar: PlacaParaReajustar[]
  /** Placas vencidas que NAO dao para reajustar, com o motivo. */
  impedidas: PlacaParaReajustar[]
  total_atual: number
  total_novo: number
}

function centavos(v: number): number {
  return Math.round(v * 100) / 100
}

/**
 * A decisao sobre UMA placa: reajusta, ou nao reajusta e por que.
 *
 * Separada de `preverReajuste` porque aquela decide QUEM entra na rodada e
 * esta decide O QUE acontece com cada uma. Juntas passavam do teto de
 * complexidade, e a mistura escondia o que importa: as duas unicas saidas sem
 * reajuste — placa sem preco proprio, e janela de indice incompleta — ficavam
 * a trinta linhas uma da outra.
 *
 * Devolve `null` quando o proximo aniversario ainda nao chegou: nao e recusa,
 * e ausencia de assunto, e nao deve aparecer em lista nenhuma.
 */
async function avaliarPlaca(
  l: LinhaCandidata, indice: string, agora: Date
): Promise<PlacaParaReajustar | null> {
  const prox = proximoAniversario(l.ativado_em, l.ultimo_reajuste, agora)
  if (!prox) return null

  const atual = Number(l.valor_vigente ?? 0)
  const base: PlacaParaReajustar = {
    vehicle_id: Number(l.vehicle_id),
    placa: l.placa,
    cliente: l.cliente,
    client_id: Number(l.client_id),
    ativado_em: iso(l.ativado_em),
    aniversarios_vencidos: prox.vencidos,
    vigencia: iso(prox.vigencia),
    valor_atual: centavos(atual),
    valor_novo: null,
    variacao_pct: null,
    janela: null,
  }

  if (atual <= 0) {
    const doCliente = Number(l.valor_cliente ?? 0) > 0
    return {
      ...base,
      motivo: doCliente
        ? 'o preco desta placa ainda sai do cadastro do cliente — atribua um plano a ela '
          + 'para poder reajustar sem mexer no valor das outras placas dele'
        : 'placa sem preco — nao ha o que reajustar',
    }
  }

  const janela = janelaDoAniversario(prox.vigencia)
  const acc = await acumuladoDaJanela(indice, janela)
  const j = { inicio: iso(janela.inicio), fim: iso(janela.fim) }

  if (acc.variacao_pct === null) {
    return {
      ...base, janela: j,
      motivo: `faltam ${acc.faltando.length} mes(es) de ${indice.toUpperCase()}: ${acc.faltando.join(', ')}`,
    }
  }

  return {
    ...base,
    janela: j,
    variacao_pct: acc.variacao_pct,
    valor_novo: centavos(atual * (1 + acc.variacao_pct / 100)),
  }
}

/**
 * O que aconteceria se o reajuste fosse aplicado agora. NAO grava nada.
 *
 * E o equivalente do `ensaio` de `faturas-recorrentes`, pela mesma razao: a
 * primeira execucao alcanca o passivo inteiro de uma vez, e aqui ela mexe no
 * que 168 placas pagam.
 */
export async function preverReajuste(
  tenantId: number, opcoes: { indice?: string; agora?: Date } = {}
): Promise<PrevisaoDoReajuste> {
  const indice = opcoes.indice ?? INDICE_PADRAO
  const agora = opcoes.agora ?? new Date()
  const linhas = await candidatas(tenantId, agora)

  const aReajustar: PlacaParaReajustar[] = []
  const impedidas: PlacaParaReajustar[] = []

  for (const l of linhas) {
    // Sequencial: cada placa consulta a sua janela de indice, e sao dezenas
    // por rodada. Paralelizar nao se paga e embaralharia a ordem do relatorio.
    const decidida = await avaliarPlaca(l, indice, agora)
    if (!decidida) continue
    if (decidida.valor_novo === null) impedidas.push(decidida)
    else aReajustar.push(decidida)
  }

  return {
    tenant_id: tenantId,
    indice,
    a_reajustar: aReajustar,
    impedidas,
    total_atual: centavos(aReajustar.reduce((s, p) => s + p.valor_atual, 0)),
    total_novo: centavos(aReajustar.reduce((s, p) => s + (p.valor_novo ?? 0), 0)),
  }
}

export interface ResultadoDaAplicacao {
  aplicados: number
  total_anterior: number
  total_novo: number
  placas: string[]
}

/**
 * Grava os reajustes propostos.
 *
 * `vehicleIds` e obrigatorio e explicito: quem aplica escolhe QUAIS placas, uma
 * a uma ou todas de uma vez, mas nunca por omissao. "Aplicar tudo" tem de ser
 * uma frase que alguem escreveu, e nao o comportamento padrao de um endpoint
 * chamado sem parametro.
 */
export async function aplicarReajuste(
  tenantId: number,
  vehicleIds: number[],
  opcoes: { indice?: string; agora?: Date; usuarioId?: number; observacao?: string } = {}
): Promise<ResultadoDaAplicacao> {
  const previsao = await preverReajuste(tenantId, opcoes)
  const escolhidas = new Set(vehicleIds)
  const alvo = previsao.a_reajustar.filter((p) => escolhidas.has(p.vehicle_id))

  for (const p of alvo) {
    // Sequencial: sao poucas por rodada e cada uma e uma decisao de preco.
    await prisma.reajustes.create({
      data: {
        tenant_id: BigInt(tenantId),
        vehicle_id: BigInt(p.vehicle_id),
        vigencia: new Date(`${p.vigencia}T00:00:00Z`),
        janela_inicio: new Date(`${p.janela?.inicio}T00:00:00Z`),
        janela_fim: new Date(`${p.janela?.fim}T00:00:00Z`),
        indice: previsao.indice,
        variacao_pct: p.variacao_pct ?? 0,
        valor_anterior: p.valor_atual,
        valor_novo: p.valor_novo ?? p.valor_atual,
        ...(opcoes.usuarioId ? { usuario_id: BigInt(opcoes.usuarioId) } : {}),
        ...(opcoes.observacao ? { observacao: opcoes.observacao } : {}),
        created_at: new Date(),
      },
    })
  }

  return {
    aplicados: alvo.length,
    total_anterior: centavos(alvo.reduce((s, p) => s + p.valor_atual, 0)),
    total_novo: centavos(alvo.reduce((s, p) => s + (p.valor_novo ?? 0), 0)),
    placas: alvo.map((p) => p.placa ?? `veiculo ${p.vehicle_id}`),
  }
}
