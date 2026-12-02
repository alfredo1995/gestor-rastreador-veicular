import type { Request } from 'express'

/**
 * O IP de quem fez a requisicao — o de verdade, nao o que ele disse ser.
 *
 * ─── O defeito que isto substitui ─────────────────────────────────────
 * Cinco pontos do sistema liam assim:
 *
 *     req.headers['x-forwarded-for']?.toString().split(',')[0]
 *
 * `X-Forwarded-For` e uma LISTA que cresce da esquerda para a direita: cada
 * proxy ANEXA o endereco de quem falou com ele. O primeiro elemento, portanto,
 * e o que o cliente mandou — texto livre, escolhido por ele.
 *
 * O nginx da frente anexa o endereco real do socket ao final da lista. Entao,
 * quando o atacante envia `X-Forwarded-For: 1.2.3.4`, o que chega aqui e
 * `"1.2.3.4, <ip real>"` — e `split(',')[0]` devolve exatamente o valor
 * inventado. Trocando esse valor a cada tentativa, o rate limit do login, o
 * das quatro rotas publicas e o do portal do cliente contam sempre "primeira
 * tentativa deste IP". Na pratica, nao existiam.
 *
 * ─── Por que `req.ip` resolve ─────────────────────────────────────────
 * `app.set('trust proxy', N)` (app.ts) diz ao Express quantos proxies
 * confiaveis ha na frente. Ele descarta essa quantidade de enderecos a partir
 * do socket e devolve o primeiro que sobra — que o cliente nao controla.
 * Entradas inventadas a esquerda passam a ser ignoradas.
 *
 * ─── O numero tem de ser EXATO, e por muito tempo nao foi ─────────────
 * O aviso "se um dia houver mais de um proxy, o numero precisa acompanhar"
 * estava escrito aqui, e ja havia dois desde sempre:
 *
 *     cliente → nginx do HOST → container rastor-web → container da API
 *
 * Com `1`, o Express descartava so o socket e devolvia o ULTIMO item do
 * `X-Forwarded-For`, que e o endereco que o rastor-web anexou. Em producao,
 * portanto, TODA requisicao vinha de `172.18.0.1` — o gateway do Docker.
 *
 * O estrago nao era cosmetico. O limite de tentativas de login e **por IP**
 * (5 a cada 5 minutos): com um IP so para o mundo inteiro, cinco senhas
 * erradas de qualquer pessoa **travavam o login de todas as empresas**. Um
 * freio contra forca bruta virou um jeito de derrubar o painel, e o mesmo
 * valia para o limite das rotas publicas e o do portal do cliente.
 *
 * Descoberto em 25/08/2026 pela trilha de auditoria, na primeira linha que ela
 * gravou em producao: o IP registrado era o do Docker. Antes disso nada
 * mostrava esse valor a ninguem — ele so era usado para CONTAR.
 *
 * Errar para os dois lados custa:
 *
 *   numero MENOR que a fila   `req.ip` vira o endereco de um proxy seu, igual
 *                             para todo mundo (o defeito acima).
 *   numero MAIOR que a fila   volta a valer o que o CLIENTE escreveu no
 *                             cabecalho, e o rate limit deixa de existir.
 *
 * A fila e definida pelo `docker-compose.yml` e pelo nginx do host descrito em
 * `deploy/vps/nginx-painel.modelo.conf` — mudou um dos dois, mude o numero.
 */
export function ipDoCliente(req: Request): string {
  return (req.ip ?? '0.0.0.0').trim() || '0.0.0.0'
}
