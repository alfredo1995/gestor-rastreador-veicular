/**
 * De quem e cada faixa de IP nos testes — e por que isso precisa estar num
 * lugar so.
 *
 * ─── O defeito que este arquivo impede ────────────────────────────────
 *
 * `rate_limits` e `trilha_de_auditoria` sao tabelas GLOBAIS, e o vitest roda
 * ARQUIVOS em paralelo. Ate 26/08/2026 a coordenacao entre as suites era feita
 * por COMENTARIO: `auth.integration.test.ts` preservava a faixa `203.0.113.%`
 * na limpeza dela "de proposito", e `auth.ratelimit.test.ts` avisava, no
 * proprio cabecalho, que trocar o prefixo sem trocar la de volta faria o teste
 * do 429 falhar de vez em quando.
 *
 * Comentario nao e coordenacao. Duas colisoes existiam sem ninguem saber:
 *
 *   - `core/ip-do-cliente.test.ts` afirmava que NAO existe linha de auditoria
 *     com o IP `203.0.113.9`, sem saber que o gerador do `auth.ratelimit`
 *     percorre `203.0.113.1` ate `.250` e grava na trilha a cada login.
 *   - `middleware/trilha-de-auditoria.test.ts` marca com `198.51.100.77`, que
 *     esta DENTRO da faixa que `seguranca.rotas-publicas.test.ts` sorteia.
 *
 * Todas passavam sozinhas e se derrubavam em rodada cheia, com o nome do teste
 * mudando a cada execucao — o pior tipo de vermelho, porque some quando alguem
 * vai investigar.
 *
 * ─── A regra ──────────────────────────────────────────────────────────
 *
 * Uma faixa por suite, declarada aqui. Quem gera IP le daqui; quem LIMPA
 * tambem — e e por isso que a limpeza consegue poupar o que nao e dela.
 * `enderecos-de-teste.test.ts` reprova quem escrever uma faixa a mao.
 *
 * ─── Por que estas faixas ─────────────────────────────────────────────
 *
 * As tres primeiras sao as reservadas para documentacao pela RFC 5737. Como
 * ela so oferece tres /24 e ha CINCO suites, as duas ultimas vem de
 * 198.18.0.0/15, reservada pela RFC 2544 para teste de desempenho. Nenhuma das
 * cinco existe na internet, entao nenhum endereco de verdade cai aqui.
 */

/** TEST-NET-3 — contadores de rate limit por IP no login. */
export const FAIXA_RATE_LIMIT = '203.0.113'

/** TEST-NET-2 — rate limit das rotas publicas. */
export const FAIXA_ROTAS_PUBLICAS = '198.51.100'

/** TEST-NET-1 — assinatura da pagina publica de contrato. */
export const FAIXA_CONTRATOS = '192.0.2'

/** RFC 2544 — marca das linhas gravadas pela trilha de auditoria. */
export const FAIXA_TRILHA = '198.18.1'

/** RFC 2544 — resolucao de IP atraves da cadeia de proxies. */
export const FAIXA_IP_DO_CLIENTE = '198.18.2'

/**
 * RFC 2544 — segundo fator (ativacao, login e codigos de resgate).
 *
 * A suite do TOTP nasceu em 08/09/2026, um mes DEPOIS desta regra, e escrevia
 * as faixas a mao — inclusive `198.18.1` e `198.18.2`, que ja eram da trilha e
 * do ip-do-cliente. Nao era so desarrumacao: `ip-do-cliente` AFIRMA que nao
 * existe linha de auditoria na faixa dele, e o TOTP fazia login ali — e login
 * grava na trilha. A colisao da v6.8.13, replantada inteira.
 */
export const FAIXA_TOTP = '198.18.3'

/** RFC 2544 — autenticacao do webhook do bot de WhatsApp (16/09/2026). */
export const FAIXA_WEBHOOK_BOT = '198.18.4'

/** RFC 2544 — isolamento entre empresas (IDOR/BOLA, acesso cruzado de tenant). */
export const FAIXA_ISOLAMENTO_TENANT = '198.18.5'

/**
 * Toda faixa que pertence a ALGUMA suite.
 *
 * Uma limpeza de rate limit nunca pode apagar identificador que comece por um
 * destes prefixos: seria apagar o contador que a suite vizinha esta montando
 * neste instante. Ver `limparRateLimit` em `api.ts`.
 */
export const FAIXAS_RESERVADAS: readonly string[] = [
  FAIXA_RATE_LIMIT,
  FAIXA_ROTAS_PUBLICAS,
  FAIXA_CONTRATOS,
  FAIXA_TRILHA,
  FAIXA_IP_DO_CLIENTE,
  FAIXA_TOTP,
  FAIXA_WEBHOOK_BOT,
  FAIXA_ISOLAMENTO_TENANT,
]

/**
 * Gerador de IP unico dentro de uma faixa.
 *
 * O contador e por INSTANCIA, e nao de modulo: com um `seq` compartilhado, a
 * segunda suite continuaria a sequencia de onde a primeira parou e as duas
 * andariam em passos diferentes conforme a ordem de execucao — instavel do
 * mesmo jeito, por outro caminho.
 */
export function geradorDeIp(faixa: string): () => string {
  let seq = 0
  return () => `${faixa}.${(++seq % 250) + 1}`
}
