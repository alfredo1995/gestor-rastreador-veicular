/**
 * QUAL VERSAO ESTA NO AR — DO CODIGO E DO MODELO.
 *
 * ─── As duas perguntas que ninguem conseguia fazer ────────────────────
 *
 * **"Que codigo esta publicado?"** `/opt/rastor` nao e um clone git (o deploy
 * e `git archive | tar -x`), nao havia arquivo de commit, e `/api/health`
 * devolvia `version: '6.0.0-node'` — fixa desde maio. Descobrir o que estava no
 * ar exigia comparar arquivo por arquivo com `md5sum`, e foi assim que a
 * vistoria de 04/09/2026 achou um commit atrasado: a correcao do MRR estava no
 * repositorio e nao em producao, e o painel e a cobranca calculavam a mesma
 * coisa de dois jeitos.
 *
 * **"Em que ponto o banco esta?"** `schema_migrations` guarda os deltas
 * aplicados e nada expunha isso. O caso que morde e a restauracao: depois de
 * voltar um backup e preciso lembrar de apagar a mao os deltas que o dump nao
 * contem, senao o migrador os da por aplicados e **nunca mais os roda** —
 * silenciosamente, com o banco faltando estrutura que o codigo espera.
 *
 * ─── Por que le de ARQUIVO, e quem escreve nele ───────────────────────
 *
 * Nao ha git no servidor nem no container: o deploy e
 * `git archive HEAD | ssh ... tar -x`, e `/opt/rastor` nunca foi um clone.
 *
 * Quem preenche o arquivo e o **proprio `git archive`**, pelo `export-subst`
 * declarado no `.gitattributes`: o `backend-node/COMMIT` versionado guarda o
 * texto `$Format:%h %cI$`, e o git o substitui no momento de empacotar.
 *
 * **A escolha e essa justamente para nao haver passo a esquecer.** Um `echo`
 * no `deploy.sh` funcionaria igual — e no dia em que alguem publicasse por
 * outro caminho, ou comentasse a linha, a resposta ficaria ERRADA em vez de
 * ausente: apontaria o commit da publicacao anterior. Aqui o hash vem colado
 * ao proprio empacotamento, e nao ha como um sair sem o outro.
 *
 * Sem arquivo, ou com o texto literal ainda dentro dele, a resposta e `null` e
 * nao um chute: **"nao sei" e uma resposta, e a unica honesta** para uma
 * maquina que nao passou por deploy nenhum.
 *
 * ─── Por que a leitura e feita UMA vez ────────────────────────────────
 *
 * O commit nao muda enquanto o processo vive: cada publicacao recria o
 * container. Reler a cada chamada de `/health` seria I/O de disco numa rota
 * que um monitor externo bate de minuto em minuto.
 */

import fs from 'node:fs'
import path from 'node:path'
import { prisma } from '../../config/database.js'
import { logger } from '../../utils/logger.js'

/**
 * Onde o arquivo cai dentro do container.
 *
 * Ele vive em `backend-node/COMMIT` e o Dockerfile o copia para `/app`, que e
 * o `cwd` do processo. Na raiz do repositorio nao serviria: o que entra na
 * imagem e a pasta `backend-node`.
 */
const ARQUIVO = path.resolve(process.cwd(), 'COMMIT')

/** Uma linha de shell, para o RUNBOOK e para quem depura sem abrir o codigo. */
export const COMO_CONFERIR = 'curl -s https://SEU_DOMINIO/api/health | jq .codigo'

export interface VersaoDoCodigo {
  /** O hash curto, ou `null` quando o arquivo nao veio. */
  commit: string | null
  /** Quando o deploy aconteceu, em ISO. */
  publicado_em: string | null
}

/** Lido uma vez por processo — ver o cabecalho. */
let cache: VersaoDoCodigo | undefined

export function versaoDoCodigo(): VersaoDoCodigo {
  if (cache) return cache

  try {
    // Formato: `<hash> <iso>`, uma linha. Quem preenche e o `export-subst` do
    // proprio `git archive` (ver `.gitattributes`), e nao um passo do deploy —
    // assim nao ha o que esquecer de rodar.
    const bruto = fs.readFileSync(ARQUIVO, 'utf8').trim()

    // Na copia de trabalho o arquivo guarda o texto LITERAL `$Format:...$`,
    // porque nada o substituiu. Isso nao e defeito: e uma maquina que nao
    // passou por deploy nenhum. Devolver o placeholder como se fosse um hash
    // seria pior que devolver nada — daria uma resposta errada a pergunta
    // "que codigo esta no ar?".
    if (bruto.includes('$Format:')) {
      cache = { commit: null, publicado_em: null }
      return cache
    }

    const [commit, publicadoEm] = bruto.split(/\s+/)

    cache = {
      commit: commit || null,
      publicado_em: publicadoEm || null,
    }
  } catch {
    // Ausencia NAO e erro: instalacao de desenvolvimento nao passa pelo
    // deploy, e um `logger.error` aqui encheria o log de toda maquina local.
    cache = { commit: null, publicado_em: null }
  }

  return cache
}

export interface VersaoDoModelo {
  /** Quantos deltas `schema_migrations` conhece. */
  deltas: number
  /** O nome do ultimo — e o que se compara com a pasta `prisma/sql`. */
  ultimo: string | null
  /** Quando ele entrou. */
  aplicado_em: string | null
}

/**
 * O ponto em que o banco esta.
 *
 * Consulta a cada chamada, e nao em cache: ao contrario do commit, isto MUDA
 * com o processo vivo — o migrador roda no mesmo container. Um cache aqui
 * mostraria o estado anterior justamente depois de uma migracao, que e o unico
 * momento em que alguem consulta este campo.
 */
export async function versaoDoModelo(): Promise<VersaoDoModelo> {
  try {
    const linhas = await prisma.$queryRaw<Array<{ nome: string; aplicado_em: Date }>>`
      SELECT nome, aplicado_em FROM schema_migrations ORDER BY aplicado_em DESC, nome DESC LIMIT 1
    `
    const total = await prisma.$queryRaw<Array<{ n: bigint | number }>>`
      SELECT COUNT(*) AS n FROM schema_migrations
    `

    return {
      deltas: Number(total[0]?.n ?? 0),
      ultimo: linhas[0]?.nome ?? null,
      aplicado_em: linhas[0]?.aplicado_em?.toISOString() ?? null,
    }
  } catch (err) {
    // A tabela pode nao existir num banco que nunca passou pelo migrador. Isso
    // e informacao, e nao falha da rota de saude: devolver zero deltas diz
    // exatamente isso a quem le.
    logger.warn({ err }, 'nao consegui ler schema_migrations')
    return { deltas: 0, ultimo: null, aplicado_em: null }
  }
}
