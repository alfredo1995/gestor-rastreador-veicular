/**
 * O ritmo que o Asaas aceita, e a pausa que sai dele.
 *
 * ─── Por que isto e um modulo, e nao um numero em cada worker ─────────
 *
 * O limite e do GATEWAY e vale para todo mundo que fala com ele. Em 30/08/2026
 * a emissao aprendeu isso do jeito caro — HTTP 403 do CloudFront na nona
 * cobranca, e as 82 restantes falhando junto — e ganhou pausa. A conferencia
 * diaria fala com o MESMO gateway, no mesmo IP, e nao tinha nenhuma: ela nao
 * tinha sido exercitada com volume ainda.
 *
 * Com o numero em dois lugares, o segundo envelheceria calado. Aqui a conta e
 * uma so, e quem chama declara quantas idas ao gateway faz por item — que e a
 * unica parte que muda de um caminho para o outro.
 *
 * ─── De onde sai o limite, e como reconferir ──────────────────────────
 *
 * Nao e chute: o Asaas publica no cabecalho de toda resposta.
 *
 *     ratelimit-limit: 10
 *     ratelimit-remaining: 9
 *     ratelimit-reset: 9
 *
 * Dez requisicoes a cada ~9 segundos. Qualquer `GET /finance/balance` devolve
 * os tres cabecalhos num dia futuro em que este numero precise ser conferido.
 */

/** `ratelimit-limit: 10` a cada `ratelimit-reset: 9` segundos, medido. */
export const LIMITE_REQ_POR_SEGUNDO = 10 / 9

/**
 * Quanto do teto usar. Metade: o limite e por IP e a VPS e compartilhada com
 * outros sistemas, entao consumi-lo inteiro deixaria o vizinho sem cota — e a
 * historia de 30/08 mostrou que margem apertada nao sobrevive a variacao de
 * rede (1,5s e depois 5s foram bloqueados, os dois escolhidos a dedo).
 */
export const FOLGA = 0.5

/**
 * Quanto esperar entre um item e o proximo, dado quantas idas ao gateway cada
 * item custa.
 *
 * A pausa e CALCULADA de proposito. Numero escolhido a dedo ja falhou duas
 * vezes aqui, e pela mesma razao nas duas: a contagem de chamadas por item
 * estava errada. Assim, mudar quantas chamadas um caminho faz muda a pausa
 * junto, em vez de deixar um numero antigo mentindo.
 */
export function pausaParaChamadas(chamadasPorItem: number): number {
  return Math.ceil((chamadasPorItem / (LIMITE_REQ_POR_SEGUNDO * FOLGA)) * 1000)
}

export const esperar = (ms: number): Promise<void> =>
  new Promise((r) => { setTimeout(r, ms) })

/**
 * O erro e "voce esta pedindo demais"?
 *
 * ─── Por que reconhecer isto pelo TEXTO ──────────────────────────────
 *
 * O bloqueio nao vem da API: vem do CloudFront na frente dela, em HTML, sem o
 * corpo `{errors:[...]}` que o Asaas usa. Chega aqui como a frase que
 * `motivoDaFalha` conseguiu extrair — e "403" sozinho faz pensar em permissao,
 * nao em excesso. Quem investigar vai conferir a chave, que esta certa.
 *
 * Capturado em flagrante em 30/08/2026, na 11a fatura de uma rodada de
 * conferencia:
 *
 *     content-type: text/html
 *     x-cache: Error from cloudfront
 *     ratelimit-*: ausentes
 *
 * ─── A licao que o texto sozinho nao conta ───────────────────────────
 *
 * A ausencia dos cabecalhos `ratelimit-*` e o achado: **este bloqueio nao e o
 * limite que o Asaas publica**. O publicado e de TAXA (10 a cada 10s) e a API
 * o informa em toda resposta; este e de VOLUME numa janela, decidido antes de
 * a requisicao chegar a API. Por isso respeitar a taxa publicada, com folga de
 * metade, NAO evita o 403 — em 30/08 ele caiu depois de ~30 chamadas em ~54s,
 * a 0,555 req/s.
 *
 * A consequencia pratica, e o motivo de esta funcao existir: contra bloqueio
 * por volume, pausa maior so adia. O que resolve e **parar a rodada** quando
 * ele aparece e **gastar menos chamadas por item**.
 */
export function ehBloqueioDeTaxa(motivo: string): boolean {
  const m = motivo.toLowerCase()
  return m.includes('429')
    || m.includes('request blocked')
    || m.includes('rate limit')
    || m.includes('too many requests')
    || m.includes('http 403')
}
