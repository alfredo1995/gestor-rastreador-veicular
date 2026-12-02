/**
 * Descarte do dado pessoal que passou do prazo.
 *
 * ─── Por que este worker precisava existir HOJE ───────────────────────
 *
 * Porque sem ele os tres prazos que entraram no cadastro da empresa
 * (`retencao_historico_rota_dias`, `retencao_mensagens_dias`,
 * `retencao_leads_dias`) seriam mais um caso de parametro que aparece na tela,
 * o operador preenche, a tela salva — e nenhuma linha de codigo le. Foi
 * exatamente isso que aconteceu com `exigir_checklist` e companhia, e o que a
 * guarda `parametros-lidos.test.ts` passou a impedir.
 *
 * Prometer descarte na politica de privacidade e nao descartar e pior do que
 * nao prometer.
 *
 * ─── Zero significa NAO APAGA, e e o padrao ───────────────────────────
 *
 * Nenhuma empresa comeca com prazo definido. Enquanto o valor for zero, este
 * worker nao toca em nada — ele pode rodar todo dia sem consequencia. Ligar
 * cada prazo e um ato deliberado no cadastro, porque apagar nao tem volta.
 *
 * ─── O que ele NAO faz ────────────────────────────────────────────────
 *
 * Nao mexe em fatura, nota fiscal, contrato assinado nem ordem de servico. Sao
 * documentos com prazo legal proprio, e um worker de limpeza nao e o lugar
 * para decidir sobre eles. O que sai daqui e o que so serve para identificar
 * ou seguir a pessoa.
 */

import { prisma } from '../config/database.js'
import { logger } from '../utils/logger.js'
import { parametros } from '../modules/empresa/empresa.parametros.js'
import { somarDias, hojeComoDia } from '../core/dates.js'

export interface ResultadoDaRetencao {
  tenant_id: number
  /** Tabela -> quantas linhas sairam. Vazio quando nenhum prazo esta ligado. */
  apagado: Record<string, number>
  /** Prazos configurados, para o registro dizer POR QUE nao apagou nada. */
  prazos: Record<string, number>
}

const CHAVES = [
  'retencao_historico_rota_dias',
  'retencao_mensagens_dias',
  'retencao_leads_dias',
  'retencao_nps_dias',
] as const

export async function aplicarRetencaoDoTenant(tenantId: number): Promise<ResultadoDaRetencao> {
  const cfg = await parametros(tenantId, [...CHAVES])
  const prazos = Object.fromEntries(CHAVES.map((c) => [c, Number(cfg[c] ?? 0)]))
  const tid = BigInt(tenantId)
  const apagado: Record<string, number> = {}

  // Corte em dia civil, e nao `new Date()`: o prazo e contado em DIAS, e usar o
  // instante atual faria a linha de ontem as 23h sobreviver algumas horas a
  // mais que a de ontem as 01h. Mesma regra do resto do sistema (core/dates).
  const hoje = hojeComoDia()

  if (prazos.retencao_historico_rota_dias! > 0) {
    const corte = somarDias(hoje, -prazos.retencao_historico_rota_dias!)
    apagado.position_history = (await prisma.position_history.deleteMany({
      where: { tenant_id: tid, data_hora: { lt: corte } },
    })).count
  }

  if (prazos.retencao_mensagens_dias! > 0) {
    const corte = somarDias(hoje, -prazos.retencao_mensagens_dias!)
    // So o que JA SAIU. Mensagem pendente com data antiga e uma entrega que
    // ainda nao aconteceu: apaga-la seria cancelar o aviso sem avisar ninguem.
    apagado.whatsapp_queue = (await prisma.whatsapp_queue.deleteMany({
      where: { tenant_id: tid, created_at: { lt: corte }, status: { not: 'pendente' } },
    })).count
    apagado.sms_queue = (await prisma.sms_queue.deleteMany({
      where: { tenant_id: tid, created_at: { lt: corte }, status: { not: 'pendente' } },
    })).count
    // O HISTORICO segue o mesmo prazo da fila, e ate 28/08/2026 nao seguia
    // nada: a fila era apagada e o historico ficava para sempre. O catalogo da
    // LGPD ja dizia "180 dias, igual a fila", e o codigo nao cumpria — dado
    // pessoal guardado alem do prazo declarado e o oposto do que a declaracao
    // promete a quem a le.
    //
    // Sem a guarda de `status` que a fila tem: aqui nao existe "pendente".
    // Toda linha do historico e algo que JA aconteceu.
    apagado.whatsapp_history = (await prisma.whatsapp_history.deleteMany({
      where: { tenant_id: tid, created_at: { lt: corte } },
    })).count
  }

  if (prazos.retencao_leads_dias! > 0) {
    const corte = somarDias(hoje, -prazos.retencao_leads_dias!)
    // Lead que VIROU cliente nao e apagado: o `client_id` preenchido diz que a
    // pessoa contratou, e ai o dado passa a ter a base legal do contrato.
    apagado.client_leads = (await prisma.client_leads.deleteMany({
      where: { tenant_id: tid, created_at: { lt: corte }, client_id: null },
    })).count
  }

  if (prazos.retencao_nps_dias! > 0) {
    const corte = somarDias(hoje, -prazos.retencao_nps_dias!)
    // ─── A promessa que nao era cumprida ────────────────────────────
    //
    // O levantamento da LGPD declara 24 meses para `nps_responses` desde que
    // existe, e ate 30/08/2026 NENHUM codigo apagava uma linha sequer: nao
    // havia parametro nem descarte. O titular que lesse a tela de Privacidade
    // acreditaria num prazo que o sistema nao tinha como cumprir.
    //
    // E o mesmo defeito que o historico de WhatsApp teve em 28/08, no arquivo
    // acima: prazo declarado, dado guardado para sempre.
    //
    // O que torna esta tabela sensivel nao e a nota, e o COMENTARIO: e texto
    // livre, e a pessoa escreve ali o que quiser — nome de terceiro, queixa
    // sobre um funcionario, o que for.
    apagado.nps_responses = (await prisma.nps_responses.deleteMany({
      where: { tenant_id: tid, created_at: { lt: corte } },
    })).count
  }

  const total = Object.values(apagado).reduce((s, n) => s + n, 0)
  if (total > 0) {
    // Nivel de aviso, e nao de informacao: apagar dado pessoal e irreversivel,
    // e precisa aparecer sem ninguem ir procurar.
    logger.warn({ evento: 'retencao_aplicada', tenant_id: tenantId, apagado, prazos },
      'dado pessoal descartado por prazo de retencao')
  }

  return { tenant_id: tenantId, apagado, prazos }
}

export async function aplicarRetencaoDeTodosOsTenants(): Promise<ResultadoDaRetencao[]> {
  const tenants = await prisma.tenants.findMany({
    where: { status: 'ativo' }, select: { id: true },
  })
  const saida: ResultadoDaRetencao[] = []
  for (const t of tenants) {
    try {
      // Sequencial de proposito: cada volta dispara ate quatro DELETE que
      // podem varrer centenas de milhares de linhas de `position_history`.
      // Em paralelo, isso e um pico de I/O as 03:00 em cima do mesmo banco que
      // atende a sincronizacao de posicoes — e a limpeza nao tem pressa.
      saida.push(await aplicarRetencaoDoTenant(Number(t.id)))
    } catch (e) {
      // Uma empresa com problema nao pode impedir o descarte das outras — a
      // obrigacao de descartar e de cada uma, separadamente.
      logger.error({ evento: 'retencao_falhou', tenant_id: Number(t.id), erro: String(e) },
        'retencao de dados falhou para uma empresa')
    }
  }
  return saida
}

/** Resumo para o registro de rodadas do agendador. */
export function somarRetencao(rs: ResultadoDaRetencao[]) {
  const apagado: Record<string, number> = {}
  let comPrazoLigado = 0
  for (const r of rs) {
    if (Object.values(r.prazos).some((p) => p > 0)) comPrazoLigado++
    for (const [tabela, n] of Object.entries(r.apagado)) {
      apagado[tabela] = (apagado[tabela] ?? 0) + n
    }
  }
  return {
    empresas: rs.length,
    // Dito por extenso: "0 apagados" com nenhum prazo ligado e um resultado
    // certo, e "0 apagados" com prazo ligado e outra coisa.
    empresas_com_prazo_definido: comPrazoLigado,
    ...apagado,
  }
}

/**
 * Quantos dias de historia de rodada de worker ficam guardados.
 *
 * ─── Por que NAO e parametro do cadastro da empresa ───────────────────
 *
 * Porque `job_runs` nao tem `tenant_id`: o agendador e um so para a instalacao
 * inteira. Nao ha empresa a quem perguntar, e um parametro por empresa sobre
 * uma tabela global seria pior que numero fixo — cada uma daria uma resposta e
 * a ultima venceria.
 *
 * ─── Por que 90, e o que se perde ─────────────────────────────────────
 *
 * Medido em producao em 08/09/2026: **3.200 rodadas por dia** (a fila do
 * WhatsApp sozinha acorda a cada 30s). Sem poda sao ~1,2 milhao de linhas por
 * ano, numa tabela que a partir de hoje alimenta uma TELA — e a tela ficaria
 * mais lenta exatamente na medida em que o historico ficasse mais util.
 *
 * 90 dias sao ~290 mil linhas e cobrem a janela maxima que a tela oferece
 * (`DIAS_MAXIMO`). Os dois numeros andam juntos de proposito: guardar menos do
 * que a tela pede faria a janela de 90 dias mostrar um pedaco e parecer que os
 * workers pararam de rodar; guardar muito mais seria carregar peso que
 * ninguem consulta.
 *
 * ─── Por que aqui, e nao em zero como os outros ───────────────────────
 *
 * Os outros prazos comecam em ZERO porque apagam DADO DE PESSOA, e escolher
 * quanto tempo o dono do negocio consegue provar o que fez nao e decisao de
 * quem escreve o worker. Este apaga o LOG DE EXECUCAO do proprio sistema: nao
 * ha titular, nao ha prova de nada para ninguem, e o custo de nao decidir e
 * uma tabela que cresce para sempre.
 */
export const DIAS_DE_HISTORIA_DE_RODADA = 90

/**
 * Apaga rodada de worker mais velha que a janela.
 *
 * Fora de `aplicarRetencaoDoTenant` porque nao e por empresa. Roda uma vez por
 * rodada do worker, e nao uma vez por empresa — senao apagaria a mesma coisa N
 * vezes e o numero relatado seria zero em todas menos na primeira.
 */
export async function podarHistoricoDeRodadas(): Promise<number> {
  const limite = somarDias(hojeComoDia(), -DIAS_DE_HISTORIA_DE_RODADA)
  const r = await prisma.job_runs.deleteMany({ where: { concluido_em: { lt: limite } } })
  if (r.count > 0) {
    logger.info({ evento: 'rodadas_podadas', apagadas: r.count, dias: DIAS_DE_HISTORIA_DE_RODADA },
      'historico de rodadas de worker podado')
  }
  return r.count
}
