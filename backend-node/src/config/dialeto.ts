import { env } from './env.js'
import type { Prisma } from '@prisma/client'
import { raw } from './database.js'

/**
 * As poucas diferencas de sintaxe entre MariaDB e PostgreSQL.
 *
 * ─── Por que este arquivo existe ──────────────────────────────────────
 * Quase todo o sistema fala com o banco pelo Prisma, que ja resolve dialeto
 * sozinho, e as consultas cruas usam os construtores `sql`/`join` do cliente
 * ATIVO (ver config/database.ts), que embutem a sintaxe de parametro certa.
 *
 * Sobram tres lugares que montam SQL como texto porque a lista de colunas so
 * se conhece em tempo de execucao: a gravacao de posicoes, a importacao por
 * planilha e o importador de plataformas. Nesses, dialeto e responsabilidade
 * de quem escreve — e ficou em MySQL puro: crase para identificador, `?` para
 * parametro e `ON DUPLICATE KEY UPDATE`. Rodando a suite contra PostgreSQL,
 * exatamente esses dois modulos falham e o resto passa.
 *
 * Em vez de um `if` solto em cada um, as diferencas ficam aqui, nomeadas.
 */

export const ehPostgres = env.DB_PROVIDER === 'postgres'

/**
 * Nome de tabela ou coluna, citado como o banco espera.
 *
 * MariaDB usa crase, PostgreSQL usa aspas duplas. O nome NAO pode vir de fora:
 * quem chama passa valor de whitelist. A checagem aqui e a ultima linha, para
 * o caso de alguem esquecer disso um dia.
 */
export function ident(nome: string): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(nome)) {
    throw new Error(`identificador invalido em SQL: ${nome}`)
  }
  return ehPostgres ? `"${nome}"` : `\`${nome}\``
}

/**
 * `$1, $2, ...` no PostgreSQL; `?, ?, ...` no MariaDB.
 *
 * `inicio` e o numero do primeiro parametro (base 1) e so importa no
 * PostgreSQL, onde a numeracao e continua na consulta inteira — por isso quem
 * monta VALUES em bloco precisa ir somando.
 */
export function placeholders(quantos: number, inicio = 1): string {
  if (!ehPostgres) return Array.from({ length: quantos }, () => '?').join(', ')
  return Array.from({ length: quantos }, (_, i) => `$${inicio + i}`).join(', ')
}

/**
 * Parametro que carrega data/hora.
 *
 * O valor viaja como TEXTO em UTC (ver `paraTimestamp`), e o PostgreSQL nao
 * converte texto para `timestamp` sozinho num INSERT: recusa com
 * "column is of type timestamp but expression is of type text". O cast
 * explicito resolve. O MariaDB aceita o texto direto e nao tem sintaxe `::`.
 */
export function placeholderDeTempo(posicao: number): string {
  return ehPostgres ? `$${posicao}::timestamp` : '?'
}

/** Um parametro so, na posicao pedida. */
export function placeholder(posicao: number): string {
  return ehPostgres ? `$${posicao}` : '?'
}

/**
 * A clausula de "inserir ou atualizar" de cada banco.
 *
 * MariaDB     ON DUPLICATE KEY UPDATE col = VALUES(col)
 * PostgreSQL  ON CONFLICT (chave) DO UPDATE SET col = EXCLUDED.col
 *
 * `chaveDeConflito` so e usada no PostgreSQL, que exige saber sobre qual
 * restricao unica o conflito acontece; o MariaDB descobre sozinho.
 */
export function inserirOuAtualizar(colunas: string[], chaveDeConflito: string[]): string {
  if (ehPostgres) {
    const sets = colunas.map((c) => `${ident(c)} = EXCLUDED.${ident(c)}`).join(', ')
    return `ON CONFLICT (${chaveDeConflito.map(ident).join(', ')}) DO UPDATE SET ${sets}`
  }
  const sets = colunas.map((c) => `${ident(c)} = VALUES(${ident(c)})`).join(', ')
  return `ON DUPLICATE KEY UPDATE ${sets}`
}

/**
 * INSERIR, e nao fazer nada se a linha ja existe.
 *
 * MariaDB     ON DUPLICATE KEY UPDATE tenant_id = tenant_id   (atualizacao vazia)
 * PostgreSQL  ON CONFLICT (chave) DO NOTHING
 *
 * O MariaDB nao tem `DO NOTHING`; `INSERT IGNORE` existe mas muda o comeco do
 * comando e engole QUALQUER erro, inclusive dado invalido e chave estrangeira
 * quebrada. A atualizacao vazia ignora so o conflito de chave, que e o que se
 * quer — o mesmo alcance do `DO NOTHING`.
 *
 * `chaveDeConflito` so e usada no PostgreSQL, que exige saber sobre qual
 * restricao unica o conflito acontece; o MariaDB descobre sozinho.
 */
export function inserirIgnorandoRepetido(chaveDeConflito: string[]): string {
  if (ehPostgres) {
    return `ON CONFLICT (${chaveDeConflito.map(ident).join(', ')}) DO NOTHING`
  }
  const col = ident(chaveDeConflito[0] ?? 'id')
  return `ON DUPLICATE KEY UPDATE ${col} = ${col}`
}

/** Trecho literal de SQL, ja no formato que o cliente ativo aceita. */
export function literal(texto: string): Prisma.Sql {
  return raw(texto)
}

/**
 * Data/hora para parametro de SQL cru.
 *
 * As colunas de tempo dos dois bancos sao SEM FUSO (`datetime(3)` no MariaDB,
 * `timestamp(3) without time zone` no PostgreSQL): elas guardam um relogio de
 * parede, nao um instante. Passar um `Date` do JavaScript direto deixa a
 * conversao com o driver — e o do PostgreSQL escreve a hora LOCAL do processo.
 * Num servidor em America/Sao_Paulo, a posicao das 10:30Z virava 07:30 no
 * banco, e voltava lida como 07:30Z: tres horas a menos, em silencio.
 *
 * Enviando o texto ja em UTC, os dois bancos guardam exatamente o que se
 * mandou, e a leitura devolve o mesmo instante.
 */
export function paraTimestamp(d: Date): string {
  return d.toISOString().replace('T', ' ').replace('Z', '')
}

/**
 * Quantos SEGUNDOS ha entre duas colunas de tempo.
 *
 * Nao ha nada em comum entre os dois bancos aqui, e a diferenca e do tipo que
 * nao da erro — da NUMERO ERRADO:
 *
 *   PostgreSQL   EXTRACT(EPOCH FROM (fim - inicio))   subtracao vira intervalo
 *   MariaDB      TIMESTAMPDIFF(MICROSECOND, ...)      subtracao vira NUMERO
 *
 * No MariaDB, `fim - inicio` entre dois `datetime` nao devolve duracao: ele
 * converte as duas pontas para o numero `YYYYMMDDHHMMSS` e subtrai. Duas
 * rodadas separadas por um minuto dao 100, e nao 60. Um grafico de duracao
 * montado sobre isso ficaria plausivel e errado — que e o pior desfecho, porque
 * ninguem confere um numero que parece razoavel.
 *
 * MICROSECOND e nao SECOND porque quase toda rodada deste sistema dura menos
 * de um segundo (medido em producao: a fila do WhatsApp roda em 0,05s).
 * `TIMESTAMPDIFF(SECOND, ...)` devolveria zero para praticamente tudo, e a
 * serie inteira seria uma linha reta no chao.
 */
export function duracaoEmSegundos(inicio: string, fim: string): string {
  if (ehPostgres) return `EXTRACT(EPOCH FROM (${ident(fim)} - ${ident(inicio)}))`
  return `TIMESTAMPDIFF(MICROSECOND, ${ident(inicio)}, ${ident(fim)}) / 1000000`
}

/**
 * O dia civil de uma coluna de tempo, como texto `YYYY-MM-DD`.
 *
 * Texto, e nao data, de proposito: e chave de agrupamento e vai direto para o
 * JSON da resposta. Devolver `date` faria cada driver converter para `Date` do
 * JavaScript e aplicar fuso — e as colunas deste banco sao SEM FUSO (ver
 * `paraTimestamp`), entao a conversao inventaria um deslocamento que nao
 * existe e o grafico mudaria de dia conforme o servidor.
 */
export function diaCivilDe(coluna: string): string {
  if (ehPostgres) return `to_char(${ident(coluna)}, 'YYYY-MM-DD')`
  return `DATE_FORMAT(${ident(coluna)}, '%Y-%m-%d')`
}

/**
 * Uma expressao de tempo (timestamp/datetime) reduzida ao DIA como DATE nativa,
 * para comparar e passar por `GREATEST` ao lado de uma coluna `date`.
 *
 * Diferente de `diaCivilDe`, que devolve TEXTO 'YYYY-MM-DD': aqui o resultado
 * continua sendo uma data do banco. Usado pela regua para nao tratar uma fatura
 * como atrasada antes de ela existir — ver `dunning.worker.ts`.
 *
 * Aceita a expressao com o alias ja embutido (`i.created_at`), porque quem
 * chama a interpola dentro de um `GREATEST(...)` num `$queryRaw`.
 */
export function comoDataNativa(expr: string): string {
  return ehPostgres ? `(${expr})::date` : `DATE(${expr})`
}
