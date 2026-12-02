/**
 * Memoria das rodadas do agendador, fora do processo.
 *
 * ─── Por que existe ───────────────────────────────────────────────────
 * O estado dos jobs vivia so na memoria: `ultimaExecucao`, `execucoes` e
 * `diaAtendido` nasciam zerados a cada boot. Isso produzia duas coisas ruins,
 * uma visivel e uma silenciosa.
 *
 * **A visivel.** Em 21/08/2026 o `sync-cadastros` rodou as 04:00 — o banco
 * provava, `tenants.ultima_sync` estava gravado — e a tela de Sincronizacao
 * dizia "Ultima execucao ainda nao rodou", porque a API tinha sido reiniciada
 * depois. Quem olhou concluiu que a sincronizacao estava quebrada. Tela que
 * contradiz o sistema e pior que tela sem informacao: manda consertar o que
 * nao esta errado.
 *
 * **A silenciosa, e mais grave.** O job diario roda dentro de uma janela de 55
 * minutos e `diaAtendido` e o que impede a repeticao. Sem persistir, um
 * restart entre 04:00 e 04:55 zerava a marca e o job rodava DE NOVO no mesmo
 * dia. Para `sync-cadastros` seria trabalho repetido; para `regua-cobranca` e
 * a leva inteira de cobrancas saindo duas vezes para os mesmos clientes.
 *
 * ─── Por que uma tabela, e nao um arquivo ─────────────────────────────
 * O container e efemero e nao tem volume para estado da aplicacao; um arquivo
 * sumiria no proximo `docker compose up --build`, que e exatamente o momento
 * em que a memoria ja sumia.
 */

import { prisma } from '../config/database.js'
import { logger } from '../utils/logger.js'

/** Estado de um job recuperado do banco. */
export interface UltimaRodada {
  concluidoEm: Date
  diaAtendido: string | null
  ok: boolean
}

/**
 * Tamanho maximo do resultado gravado.
 *
 * O retorno de `sync-cadastros` traz listas que podem crescer sem limite. A
 * tabela e para saber SE rodou e com que numero, nao para guardar dump.
 */
const MAX_RESULTADO = 2000

function resumir(valor: unknown): string | null {
  if (valor === null || valor === undefined) return null
  try {
    return JSON.stringify(valor).slice(0, MAX_RESULTADO)
  } catch {
    return null
  }
}

/**
 * Grava uma rodada. NUNCA lanca.
 *
 * Um job que fez o trabalho nao pode ser dado como falho porque o registro
 * dele nao coube no banco — o efeito ja aconteceu. A falha vai para o log e a
 * rodada segue valendo.
 */
export async function registrarExecucao(entrada: {
  nome: string
  diaAtendido: string | null
  iniciadoEm: Date
  concluidoEm: Date
  ok: boolean
  resultado: unknown
  erro: string | null
}): Promise<void> {
  try {
    await prisma.job_runs.create({
      data: {
        nome: entrada.nome,
        dia_atendido: entrada.diaAtendido,
        iniciado_em: entrada.iniciadoEm,
        concluido_em: entrada.concluidoEm,
        ok: entrada.ok,
        resultado: entrada.ok ? resumir(entrada.resultado) : null,
        erro: entrada.erro ? entrada.erro.slice(0, MAX_RESULTADO) : null,
      },
    })
  } catch (e) {
    logger.warn({ err: e, job: entrada.nome }, 'agendador: nao foi possivel registrar a rodada')
  }
}

/**
 * Ultima rodada de cada job. NUNCA lanca: banco fora do ar no boot nao pode
 * impedir o agendador de subir — sem historico ele volta ao comportamento
 * antigo, que e pior, mas nao e parado.
 */
export async function carregarUltimasRodadas(nomes: string[]): Promise<Map<string, UltimaRodada>> {
  const mapa = new Map<string, UltimaRodada>()
  if (nomes.length === 0) return mapa

  try {
    // Uma consulta por job, e nao um `DISTINCT ON` numa so: aquilo e sintaxe
    // exclusiva do PostgreSQL, e o MariaDB continua sendo o plano de volta
    // documentado (`DB_PROVIDER=mysql` no compose). SQL que so roda num dos
    // dois transformaria a volta atras numa degradacao silenciosa — este
    // arquivo engole o erro por design, entao ninguem veria.
    //
    // Sao seis consultas indexadas, uma unica vez no boot. O custo e nulo.
    const rodadas = await Promise.all(
      nomes.map((nome) =>
        prisma.job_runs.findFirst({
          where: { nome },
          orderBy: { concluido_em: 'desc' },
          select: { nome: true, concluido_em: true, dia_atendido: true, ok: true },
        })
      )
    )
    for (const l of rodadas) {
      if (l) mapa.set(l.nome, { concluidoEm: l.concluido_em, diaAtendido: l.dia_atendido, ok: l.ok })
    }
  } catch (e) {
    logger.warn({ err: e }, 'agendador: nao foi possivel ler o historico de rodadas')
  }
  return mapa
}

/**
 * Apaga o que passou de `dias`. Chamado pelo proprio agendador.
 *
 * Sem isto a tabela cresce para sempre: `sync-posicoes` sozinho grava a cada
 * 120s, o que da ~720 linhas por dia. O historico serve para saber o que
 * aconteceu ontem, nao no ano passado.
 */
export async function limparRodadasAntigas(dias = 30): Promise<number> {
  try {
    const limite = new Date(Date.now() - dias * 24 * 3600 * 1000)
    const r = await prisma.job_runs.deleteMany({ where: { concluido_em: { lt: limite } } })
    return r.count
  } catch (e) {
    logger.warn({ err: e }, 'agendador: nao foi possivel limpar rodadas antigas')
    return 0
  }
}
