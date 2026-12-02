/**
 * A SERIE TEMPORAL QUE O SISTEMA NAO TINHA.
 *
 * ─── O buraco que isto fecha ──────────────────────────────────────────
 *
 * A vistoria de 04/09/2026 mediu: sem `prom-client`, sem OpenTelemetry, sem
 * serie temporal nenhuma de latencia, erro ou tamanho de fila. E o diagnostico
 * dela e exato:
 *
 *   "O vigia e binario: esta quebrado ou nao. Nao existe nada que responda
 *    'a sincronizacao esta ficando mais lenta?' ou 'a fila cresce toda
 *    segunda?'. Degradacao lenta nao dispara alarme nenhum — ela so aparece
 *    quando vira falha."
 *
 * O vigia responde "algum estado conhecido esta errado AGORA?". Ele nao tem
 * como responder "isto esta piorando ha tres semanas?", porque nao guarda
 * historia. Um job que levava 2 segundos e passou a levar 50 esta funcionando
 * — ate o dia em que passa da janela e para de rodar.
 *
 * ─── Por que `job_runs`, e nao uma dependencia nova ───────────────────
 *
 * Porque a medicao JA ESTA GRAVADA. `job_runs` guarda `iniciado_em`,
 * `concluido_em`, `ok` e `erro` desde 21/08/2026, e nada nunca leu isso para
 * outra coisa que nao fosse "quando foi a ultima rodada". Medido em producao
 * em 08/09/2026: **12.864 linhas em 4 dias, 7 jobs distintos** — a serie
 * existe, so nao tinha quem a olhasse.
 *
 * Prometheus resolveria mais, e custaria um servico a mais para subir, vigiar
 * e fazer backup, num sistema cujo vigia externo existe justamente porque o
 * que roda dentro da VPS cai junto com ela. O check-list pediu "o menor passo
 * util", e o menor passo util e ler o que ja se escreve.
 *
 * ─── Por que agrega no BANCO ──────────────────────────────────────────
 *
 * 3.200 linhas por dia. Uma janela de 30 dias sao ~96 mil linhas, e traze-las
 * para o Node so para somar seria transformar uma tela de diagnostico no
 * processo mais pesado do sistema — bem no momento em que alguem a abre
 * porque acha que o sistema esta lento.
 */

import { prisma } from '../../config/database.js'
import { literal, duracaoEmSegundos, diaCivilDe } from '../../config/dialeto.js'

/** Um dia de um worker. */
export interface DiaDoWorker {
  dia: string
  rodadas: number
  falhas: number
  /** Segundos. */
  media: number
  /** Segundos. O que denuncia travada — a media a esconde. */
  pior: number
}

export interface SerieDoWorker {
  nome: string
  rodadas: number
  falhas: number
  media: number
  pior: number
  /** A rodada mais recente que falhou, se houver. */
  ultimaFalha: { quando: Date; erro: string | null } | null
  dias: DiaDoWorker[]
}

/** Teto da janela. Ver `serieDosWorkers`. */
export const DIAS_MAXIMO = 90

const numero = (v: unknown): number => {
  const n = typeof v === 'bigint' ? Number(v) : Number(v ?? 0)
  return Number.isFinite(n) ? n : 0
}

/**
 * Duracao e desfecho de cada worker, por dia.
 *
 * ─── Por que MEDIA e PIOR, e nao percentil ────────────────────────────
 *
 * `percentile_cont` existe no PostgreSQL e nao no MariaDB 10.11, e o plano de
 * volta para o MariaDB continua de pe (`DB_PROVIDER`). Uma tela que so
 * funciona num dos dois bancos e uma tela que quebra no dia da emergencia.
 *
 * E o par media/pior responde a pergunta que importa: a media mostra a
 * TENDENCIA (esta ficando mais lento?), e o maximo mostra a TRAVADA — que e
 * o que a media esconde. Uma rodada de 50 segundos no meio de 2.880 de 0,05s
 * quase nao mexe na media e salta no maximo.
 */
export async function serieDosWorkers(dias: number): Promise<SerieDoWorker[]> {
  const janela = Math.min(Math.max(Math.trunc(dias) || 1, 1), DIAS_MAXIMO)

  const desde = new Date()
  desde.setUTCDate(desde.getUTCDate() - janela)

  const duracao = literal(duracaoEmSegundos('iniciado_em', 'concluido_em'))
  const dia = literal(diaCivilDe('concluido_em'))

  const linhas = await prisma.$queryRaw<
    Array<{ nome: string; dia: string; rodadas: unknown; falhas: unknown; media: unknown; pior: unknown }>
  >`
    SELECT nome,
           ${dia}                                        AS dia,
           COUNT(*)                                      AS rodadas,
           SUM(CASE WHEN ok THEN 0 ELSE 1 END)           AS falhas,
           AVG(${duracao})                               AS media,
           MAX(${duracao})                               AS pior
    FROM job_runs
    WHERE concluido_em >= ${desde}
    GROUP BY nome, ${dia}
    ORDER BY nome, dia
  `

  // A ultima falha vem numa consulta a parte, e nao no agregado: o agregado
  // conta falhas e nao consegue trazer o TEXTO do erro (ele nao esta no GROUP
  // BY, e nao faz sentido estar). Sem o texto, a tela diria "3 falhas" e
  // mandaria alguem entrar no container para saber quais — que e exatamente o
  // trabalho que `job_runs` existe para evitar.
  const falhas = await prisma.$queryRaw<Array<{ nome: string; concluido_em: Date; erro: string | null }>>`
    SELECT j.nome, j.concluido_em, j.erro
    FROM job_runs j
    WHERE j.ok = false
      AND j.concluido_em >= ${desde}
      AND j.concluido_em = (
        SELECT MAX(j2.concluido_em) FROM job_runs j2
        WHERE j2.nome = j.nome AND j2.ok = false AND j2.concluido_em >= ${desde}
      )
  `
  const ultimaFalhaPorNome = new Map(falhas.map((f) => [f.nome, { quando: f.concluido_em, erro: f.erro }]))

  return montarSerie(linhas, ultimaFalhaPorNome)
}

/** Uma linha do agregado, como o banco devolve. */
interface LinhaAgregada {
  nome: string
  dia: string
  rodadas: unknown
  falhas: unknown
  media: unknown
  pior: unknown
}

/**
 * Agrupa o agregado por worker e resume cada um.
 *
 * Separada de `serieDosWorkers` porque sao duas coisas: uma fala com o banco
 * (e e onde mora o dialeto), a outra so faz aritmetica sobre o resultado. A
 * segunda da para ler sem saber SQL, e e nela que estao as duas decisoes que
 * mudam o numero: a media ponderada e o pior de todos os dias.
 */
function montarSerie(
  linhas: LinhaAgregada[],
  ultimaFalhaPorNome: Map<string, { quando: Date; erro: string | null }>,
): SerieDoWorker[] {
  const porNome = new Map<string, DiaDoWorker[]>()
  for (const l of linhas) {
    const lista = porNome.get(l.nome) ?? []
    lista.push({
      dia: l.dia,
      rodadas: numero(l.rodadas),
      falhas: numero(l.falhas),
      // Tres casas: a rodada tipica da fila do WhatsApp leva 0,05s. Arredondar
      // para inteiro faria a serie inteira virar uma linha de zeros.
      media: Math.round(numero(l.media) * 1000) / 1000,
      pior: Math.round(numero(l.pior) * 1000) / 1000,
    })
    porNome.set(l.nome, lista)
  }

  return [...porNome.entries()]
    .map(([nome, diasDoWorker]) => {
      const rodadas = diasDoWorker.reduce((s, d) => s + d.rodadas, 0)
      return {
        nome,
        rodadas,
        falhas: diasDoWorker.reduce((s, d) => s + d.falhas, 0),
        // Media PONDERADA pelas rodadas do dia. A media das medias diarias
        // daria peso igual a um dia de 2.880 rodadas e a um dia de 2 — e o
        // numero resultante nao seria a duracao media de nada.
        media:
          rodadas === 0
            ? 0
            : Math.round((diasDoWorker.reduce((s, d) => s + d.media * d.rodadas, 0) / rodadas) * 1000) / 1000,
        pior: diasDoWorker.reduce((s, d) => Math.max(s, d.pior), 0),
        ultimaFalha: ultimaFalhaPorNome.get(nome) ?? null,
        dias: diasDoWorker,
      }
    })
    .sort((a, b) => b.rodadas - a.rodadas)
}
