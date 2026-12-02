/**
 * A serie do IPCA, buscada na fonte oficial.
 *
 * ─── Por que isto e codigo, e nao uma tarefa mensal ───────────────────
 *
 * O modulo de reajuste (v6.8.23) ficou pronto e `indices_economicos` nasceu
 * VAZIA. Sem os doze meses da janela, `acumuladoDaJanela` recusa e cada placa
 * cai em "impedidas" dizendo quais meses faltam — o reajuste existe e nao
 * reajusta nada.
 *
 * A alternativa era digitar doze linhas a mao. Ela resolve HOJE e cria uma
 * obrigacao mensal para sempre: todo mes alguem precisa lembrar de acrescentar
 * a competencia nova, e o mes esquecido nao da erro — ele BLOQUEIA o reajuste
 * de todo mundo, em silencio, ate alguem investigar por que ninguem foi
 * reajustado. Tarefa recorrente que nao avisa quando falha e uma tarefa que
 * vai falhar.
 *
 * ─── De onde vem o numero ─────────────────────────────────────────────
 *
 * SIDRA/IBGE, agregado 1737, variavel 63 — "IPCA - Variacao mensal", em %.
 * API publica, sem credencial. E a mesma fonte que a clausula 12.3 do contrato
 * cita ("indice oficial"), e por isso `fonte` fica gravado em cada linha: numa
 * disputa sobre quanto o cliente passou a pagar, a resposta e "porque o IBGE
 * publicou este numero para este mes", e nao "porque alguem digitou".
 *
 * ─── O que este modulo NAO faz ────────────────────────────────────────
 *
 * Nao aplica reajuste nenhum. Ele alimenta a serie; quem propoe e aplica
 * continua sendo `reajuste.ts`, placa a placa, com alguem decidindo. A
 * separacao e de proposito: buscar dado publico e seguro de automatizar,
 * mudar quanto um cliente paga nao e.
 */

import { prisma } from '../../config/database.js'
import { logger } from '../../utils/logger.js'
import { INDICE_PADRAO } from './reajuste.js'

/** Agregado 1737, variavel 63: IPCA, variacao mensal, Brasil. */
const AGREGADO = 1737
const VARIAVEL = 63
const BASE = 'https://servicodados.ibge.gov.br/api/v3/agregados'

export const FONTE = `IBGE/SIDRA agregado ${AGREGADO} variavel ${VARIAVEL}`

/**
 * Quantos meses pedir de uma vez.
 *
 * A janela do reajuste sao 12 meses, e o pedido cobre 18 de proposito: assim
 * uma rodada que falhou no mes passado se conserta sozinha na proxima, sem
 * ninguem precisar notar. Reler mes que ja esta na serie custa nada — o upsert
 * o atualiza com o mesmo valor.
 */
const MESES_POR_RODADA = 18

/**
 * Quantos meses pedir quando a serie ainda esta curta.
 *
 * Os 18 acima bastam para o REGIME PERMANENTE — a janela do reajuste sao 12
 * meses, e a folga cobre a rodada que falhou no mes passado. Eles NAO bastam
 * para o passivo: placa ativada ha tres anos e nunca reajustada tem aniversario
 * vencido em 2024, e a janela dela pede meses que os 18 nao alcancam.
 *
 * Medido em 28/08/2026, logo depois de a serie de 18 meses entrar: das 168
 * placas vencidas da empresa 2, **107 continuavam impedidas** — todas por falta
 * de mes anterior a fev/2025. Com 48, zero. E o sintoma era o de sempre: nao
 * havia erro, so placas que nunca eram reajustadas.
 *
 * Nao e desperdicio pedir 48 sempre? Seria: sao 48 linhas para reescrever todo
 * dia em vez de 18. Por isso a carga larga acontece so enquanto a serie for
 * curta — na pratica, na primeira rodada de cada instalacao.
 */
const MESES_NA_PRIMEIRA_CARGA = 48

/** Abaixo disto a serie ainda nao cobre o passivo de quem nunca foi reajustado. */
const SERIE_CURTA = 24

/** Timeout curto: e o IBGE, e a rodada nao pode pendurar o agendador. */
const TIMEOUT_MS = 15_000

export interface ResultadoDaImportacao {
  ok: boolean
  novos: number
  atualizados: number
  /** Meses que vieram sem numero utilizavel — o IBGE usa "..." para o que ainda nao publicou. */
  ignorados: number
  erro?: string
}

/** `202607` -> `2026-07-01T00:00:00Z`. */
function competenciaDe(chave: string): Date | null {
  if (!/^\d{6}$/.test(chave)) return null
  return new Date(`${chave.slice(0, 4)}-${chave.slice(4, 6)}-01T00:00:00Z`)
}

/**
 * O IBGE devolve string, e nem toda string e numero.
 *
 * Mes ainda nao divulgado vem como "..." e mes sem informacao como "-". Tratar
 * qualquer um deles como zero gravaria uma inflacao de 0% que NUNCA existiu, e
 * o acumulado sairia menor do que o real — a favor de quem paga, e errado do
 * mesmo jeito. Sem numero, a linha nao entra.
 */
function variacaoDe(bruto: unknown): number | null {
  const texto = String(bruto ?? '').trim()
  if (!texto || !/^-?\d+([.,]\d+)?$/.test(texto)) return null
  const n = Number(texto.replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/** A serie crua do IBGE: `{ '202607': '0.07', ... }`. */
async function buscarSerie(meses: number): Promise<Record<string, unknown>> {
  const url =
    `${BASE}/${AGREGADO}/periodos/-${meses}/variaveis/${VARIAVEL}?localidades=N1[all]`

  const controle = new AbortController()
  const relogio = setTimeout(() => controle.abort(), TIMEOUT_MS)
  try {
    const r = await fetch(url, { signal: controle.signal })
    if (!r.ok) throw new Error(`IBGE respondeu HTTP ${r.status}`)
    const corpo = (await r.json()) as Array<{
      resultados?: Array<{ series?: Array<{ serie?: Record<string, unknown> }> }>
    }>
    const serie = corpo[0]?.resultados?.[0]?.series?.[0]?.serie
    if (!serie || typeof serie !== 'object') {
      throw new Error('resposta do IBGE sem a serie esperada')
    }
    return serie
  } finally {
    clearTimeout(relogio)
  }
}

/**
 * Traz os ultimos meses do IPCA para `indices_economicos`.
 *
 * Idempotente: o upsert de `(indice, competencia)` atualiza o mes que ja
 * existe. Isso e necessario e nao so conveniente — **o IBGE revisa numero ja
 * divulgado**, e a serie tem de poder acompanhar. O historico de quem ja foi
 * reajustado nao muda: `reajustes` guarda o acumulado que foi usado no dia.
 *
 * NAO lanca: e chamado por worker, e uma indisponibilidade do IBGE nao pode
 * derrubar a rodada. Devolve o motivo, e o vigia decide o que fazer com ele.
 */
export async function importarIpca(
  meses?: number
): Promise<ResultadoDaImportacao> {
  const r: ResultadoDaImportacao = { ok: false, novos: 0, atualizados: 0, ignorados: 0 }

  // Serie curta pede carga larga. Quem passa `meses` explicitamente manda —
  // e o caso do teste, que pede 3 para exercitar a ida a rede sem despejar a
  // serie inteira.
  const quantos = meses ?? (
    (await prisma.indices_economicos.count({ where: { indice: INDICE_PADRAO } })) < SERIE_CURTA
      ? MESES_NA_PRIMEIRA_CARGA
      : MESES_POR_RODADA
  )
  let serie: Record<string, unknown>
  try {
    serie = await buscarSerie(quantos)
  } catch (e) {
    r.erro = e instanceof Error ? e.message : String(e)
    logger.warn({ evento: 'ipca_importacao_falhou', erro: r.erro }, 'nao foi possivel ler o IPCA no IBGE')
    return r
  }

  // Uma consulta para saber o que ja existe, e UMA transacao para gravar.
  // Nao e so economia de ida ao banco: em lote, ou os 18 meses entram ou
  // nenhum entra. Serie meio gravada nao produz numero errado (mes faltando
  // faz a janela RECUSAR, que e o comportamento seguro), mas deixa a tabela
  // num estado que ninguem pediu e que so a proxima rodada conserta.
  const agora = new Date()
  const linhas: Array<{ competencia: Date; variacao: number }> = []
  for (const [chave, bruto] of Object.entries(serie)) {
    const competencia = competenciaDe(chave)
    const variacao = variacaoDe(bruto)
    if (!competencia || variacao === null) { r.ignorados++; continue }
    linhas.push({ competencia, variacao })
  }

  const jaExistem = new Set(
    (await prisma.indices_economicos.findMany({
      where: { indice: INDICE_PADRAO, competencia: { in: linhas.map((l) => l.competencia) } },
      select: { competencia: true },
    })).map((l) => l.competencia.getTime())
  )

  await prisma.$transaction(
    linhas.map(({ competencia, variacao }) =>
      prisma.indices_economicos.upsert({
        where: { indice_competencia: { indice: INDICE_PADRAO, competencia } },
        update: { variacao_pct: variacao, fonte: FONTE, updated_at: agora },
        create: {
          indice: INDICE_PADRAO, competencia, variacao_pct: variacao,
          fonte: FONTE, created_at: agora, updated_at: agora,
        },
      })
    )
  )

  for (const l of linhas) {
    if (jaExistem.has(l.competencia.getTime())) r.atualizados++
    else r.novos++
  }
  r.ok = true
  logger.info(
    { evento: 'ipca_importado', novos: r.novos, atualizados: r.atualizados, ignorados: r.ignorados },
    'serie do IPCA atualizada a partir do IBGE'
  )
  return r
}
