import { describe, it, expect, afterAll } from 'vitest'
import { createServer, type Server } from 'node:http'
import { httpRequest } from './http-client.js'

/**
 * O TIMEOUT PEDIDO PRECISA VALER PARA O PRIMEIRO BYTE, E NAO SO PARA O CORPO.
 *
 * ─── O defeito que isto impede, medido em 16/09/2026 ─────────────────
 *
 * `httpRequest` recebe `timeoutSec` e o repassava APENAS ao `bodyTimeout`. O
 * `headersTimeout` — o tempo ate a resposta COMECAR — era `10_000`, fixo.
 *
 * Quem pedia 30 s, 60 s ou 90 s recebia dez. E a falha nao se parecia com
 * lentidao do outro lado: chegava como `HTTP 0 - headers timeout after 10000`,
 * que se le como rede caida.
 *
 * O caso real: a emissao da Efi em homologacao leva **~16 segundos** para o
 * primeiro byte (16.391 ms medidos). Toda emissao falhava nos 10 s — com a
 * cobranca JA CRIADA do outro lado, porque a Efi respondia 200 depois. O
 * boleto nascia e o RASTOR nao ficava com o `provider_id`: boleto orfao, que
 * ninguem acha depois.
 *
 * E nao era so a Efi. `cora-cliente.ts` aceita `timeoutSegundos` e a emissao
 * de carne passa **90**, com um comentario explicando que a chamada "pode
 * levar ~40 s e um timeout curto marcaria como falha um carne que deu certo".
 * Aquele 90 nunca valeu um segundo sequer. **Configuracao que existe, nao da
 * erro e nao faz efeito** — a familia de defeito mais cara deste projeto.
 *
 * ─── Por que um servidor de verdade, e nao leitura do codigo ─────────
 *
 * Porque a pergunta e sobre COMPORTAMENTO, e um teste de texto aprovaria
 * `headersTimeout: timeoutSec * 1000` escrito no lugar errado, ou anulado por
 * um `dispatcher` com limite proprio. Aqui o servidor SEGURA a resposta e o
 * teste observa o que acontece — que e a unica forma de saber.
 *
 * Os tempos sao curtos de proposito (1 s de teto, atraso de 1,6 s): com o
 * defeito de volta, o atraso caberia folgado dentro dos 10 s fixos e a
 * requisicao passaria — que e exatamente o que este teste reprova.
 */

let servidor: Server | null = null

/**
 * Sobe um servidor que SEGURA a resposta pelo tempo pedido.
 *
 * O servidor e montado numa variavel LOCAL e so entao guardado na de modulo:
 * atribuir antes do `await` e o que o `require-atomic-updates` acusa, e com
 * razao — duas chamadas concorrentes deixariam um servidor sem quem o feche,
 * e a porta ficaria presa ate o processo morrer.
 */
async function servidorLento(atrasoMs: number): Promise<string> {
  await fechar()
  const novo = createServer((_req, res) => {
    setTimeout(() => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: true }))
    }, atrasoMs)
  })
  await new Promise<void>((r) => novo.listen(0, '127.0.0.1', r))
  servidor = novo
  const porta = (novo.address() as { port: number }).port
  return `http://127.0.0.1:${porta}/`
}

async function fechar(): Promise<void> {
  // Solta a referencia ANTES de esperar o fechamento: zerar depois do `await`
  // e o que o `require-atomic-updates` acusa, porque o valor lido pode ja nao
  // ser o atual quando a atribuicao acontece.
  const atual = servidor
  servidor = null
  if (!atual) return
  await new Promise<void>((r) => atual.close(() => r()))
}

afterAll(fechar)

describe('o timeout pedido vale para o primeiro byte', () => {
  it('resposta dentro do prazo passa', async () => {
    const url = await servidorLento(200)
    const r = await httpRequest('GET', url, {}, [], 2)
    expect(r.success, 'servidor respondeu em 200ms com teto de 2s').toBe(true)
    expect(r.http_code).toBe(200)
  })

  /**
   * O teste que reprova o defeito.
   *
   * Teto de 1 s, resposta em 1,6 s. Com `headersTimeout` fixo em 10 s — como
   * era ate 16/09/2026 — o atraso cabia folgado e a requisicao **passava**,
   * ignorando o teto que quem chamou tinha pedido.
   */
  it('resposta que estoura o prazo PEDIDO falha, mesmo abaixo dos 10s antigos', async () => {
    const url = await servidorLento(1600)
    const r = await httpRequest('GET', url, {}, [], 1)

    expect(r.success, 'o teto de 1s tem de valer para o primeiro byte').toBe(false)
    // `http_code: 0` e a marca de "a requisicao nem chegou a ter resposta".
    expect(r.http_code).toBe(0)
    expect(String(r.error ?? '').toLowerCase()).toContain('timeout')
  })

  /**
   * O outro lado da moeda: prazo LONGO tem de ser respeitado.
   *
   * Sem esta afirmacao, um `headersTimeout` fixo em 1 s passaria no teste de
   * cima e quebraria tudo — inclusive a emissao da Efi, que e o caso que
   * originou a correcao.
   */
  it('prazo longo espera de verdade — 1,6s com teto de 5s passa', async () => {
    const url = await servidorLento(1600)
    const r = await httpRequest('GET', url, {}, [], 5)
    expect(r.success).toBe(true)
    expect(r.http_code).toBe(200)
  })
})
