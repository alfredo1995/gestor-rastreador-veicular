import { describe, it, expect, afterEach } from 'vitest'
import { AsaasService } from './asaas-service.js'
import { env } from '../../config/env.js'

/**
 * O cliente do Asaas fala com o undici DIRETO, e nao por `httpRequest`.
 *
 * ─── O buraco que este teste guarda ───────────────────────────────────
 * `services/destino-permitido.ts` existe para que nenhuma URL vinda do BANCO
 * alcance a rede interna. Toda saida do sistema passa por `httpRequest`, que o
 * chama — MENOS esta classe, que foi escrita sobre o undici e por isso ficou
 * de fora da unica trava que existia.
 *
 * E a base dela nao e constante: o construtor aceita a URL cadastrada pela
 * empresa (`tenants.integ_billing_url`, `tenant_integrations.url`), que um
 * admin de QUALQUER empresa edita pela tela de Integracoes. Bastava gravar
 * `http://rastor-pg:5432` e clicar em "Testar" para a API abrir a conexao de
 * dentro da rede do compose e devolver o resultado na mensagem do teste.
 *
 * ─── Por que ele afirma sobre a MENSAGEM, e nao so sobre o codigo ─────
 * `http_code: 0` e o mesmo valor que sai quando a conexao e simplesmente
 * recusada pelo sistema operacional. Com o guarda REMOVIDO, uma chamada a
 * `127.0.0.1:9` tambem devolveria `http_code: 0` — e este teste passaria
 * verde sobre o defeito, que e a cegueira que ja aconteceu quatro vezes neste
 * projeto. Quem prova que a RECUSA veio do guarda e o texto: so ele diz
 * "rede interna".
 *
 * A suite roda com `HTTP_PERMITIR_REDE_INTERNA` ligado (vitest.config.ts) para
 * poder falar com servidor local. Aqui ela e desligada de proposito, e
 * devolvida no fim — senao os vizinhos que apontam para `127.0.0.1` quebram.
 */

const original = env.HTTP_PERMITIR_REDE_INTERNA

afterEach(() => {
  ;(env as { HTTP_PERMITIR_REDE_INTERNA: boolean }).HTTP_PERMITIR_REDE_INTERNA = original
})

function comTravaLigada(): void {
  ;(env as { HTTP_PERMITIR_REDE_INTERNA: boolean }).HTTP_PERMITIR_REDE_INTERNA = false
}

describe('saida do cliente Asaas', () => {
  it('recusa URL apontada para a rede interna, dizendo o motivo', async () => {
    comTravaLigada()
    // Porta 9 (discard): mesmo sem o guarda a conexao falharia — e por isso a
    // afirmacao e sobre o TEXTO da recusa, e nao sobre ter falhado.
    const r = await new AsaasService('chave-de-teste', 'http://127.0.0.1:9').balance()

    expect(r.success).toBe(false)
    expect(r.http_code).toBe(0)
    expect(String(r.error)).toMatch(/rede interna/i)
  })

  it('recusa o endereco de metadados da nuvem', async () => {
    comTravaLigada()
    const r = await new AsaasService('chave-de-teste', 'http://169.254.169.254/latest').balance()

    expect(r.success).toBe(false)
    expect(String(r.error)).toMatch(/rede interna/i)
  })

  it('recusa nome de servico da rede do compose', async () => {
    comTravaLigada()
    // Sem ponto no nome: e como os containers se enxergam (`rastor-pg`,
    // `api`, `web`). Dominio publico sempre tem ponto.
    const r = await new AsaasService('chave-de-teste', 'http://rastor-pg:5432').balance()

    expect(r.success).toBe(false)
    expect(String(r.error)).toMatch(/rede interna/i)
  })

  it('nao recusa o destino legitimo antes de tentar', async () => {
    // Existe para o guarda nao virar um "recusa tudo" que passaria os tres
    // testes acima sem servir para nada. `api.asaas.com` resolve para endereco
    // publico; a chamada falha por credencial ou rede, nunca pela trava.
    comTravaLigada()
    const r = await new AsaasService('chave-de-teste').balance()

    expect(String(r.error ?? '')).not.toMatch(/rede interna/i)
  })
})
