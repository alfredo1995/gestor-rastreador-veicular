/**
 * O endereco de webhook que o painel MANDA cadastrar tem de ser o que a API
 * atende.
 *
 * ─── Por que isto merece guarda (11/09/2026) ──────────────────────────
 *
 * A tela de Cobrancas passou a mostrar, pronto para copiar, o endereco que a
 * empresa cola no painel do banco. Ele e montado por `urlDeWebhookDeCobranca`,
 * e quem o atende e uma rota declarada noutro arquivo. **Sao duas verdades
 * sobre a mesma coisa** — e este projeto ja provou o que acontece quando elas
 * divergem: foi assim que o painel ofereceu `paytrackmax`, que nao existia.
 *
 * O que torna esta divergencia cara e o silencio dela. Renomear a rota nao
 * quebra teste nenhum; o painel segue entregando o endereco velho; o banco
 * entrega a notificacao a um 404 e desiste depois de algumas tentativas. A
 * partir dai **o cliente paga e a fatura fica pendente para sempre**, com a
 * regua perseguindo quem ja pagou. Aconteceu em 28/08/2026, com o webhook do
 * Asaas desligado do lado deles: dois dias sem sintoma nenhum.
 *
 * Como as outras guardas de texto deste projeto, afirma sobre a COLHEITA antes
 * do resultado — guarda que le zero rota tem o mesmo verde de guarda satisfeita.
 */

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { semComentarios } from '../test-support/sem-comentarios.js'
import { urlDeWebhookDeCobranca } from '../core/url-publica.js'
import { CHAVES_DE_GATEWAY } from '../services/billing/registro.js'

const ROTAS = join(process.cwd(), 'src', 'modules', 'webhooks', 'webhooks.routes.ts')

/** O caminho que a API realmente registra para o webhook por contrato. */
function caminhoDaRota(): string | null {
  const codigo = semComentarios(readFileSync(ROTAS, 'utf8'))
  const m = /webhooksRouter\.post\(\s*['"`]([^'"`]*webhooks\/cobranca[^'"`]*)['"`]/.exec(codigo)
  return m ? m[1] : null
}

describe('o webhook anunciado e o webhook atendido', () => {
  it('a colheita existe — a rota do webhook por contrato foi encontrada', () => {
    const caminho = caminhoDaRota()
    expect(caminho, 'a rota de webhook por gateway sumiu de webhooks.routes.ts').toBeTruthy()
    // Os dois parametros TEM de estar la: uma rota sem `:tenantId` atenderia o
    // endereco de qualquer empresa, e o corpo nao diz de quem e a credencial.
    expect(caminho).toContain(':gateway')
    expect(caminho).toContain(':tenantId')
  })

  it('o endereco montado para cada gateway casa com a rota registrada', () => {
    const caminho = caminhoDaRota()!
    expect(CHAVES_DE_GATEWAY.length).toBe(5)

    for (const chave of CHAVES_DE_GATEWAY) {
      const esperado = '/api' + caminho.replace(':gateway', chave).replace(':tenantId', '7')
      const anunciado = urlDeWebhookDeCobranca(chave, 7)
      expect(
        anunciado.endsWith(esperado),
        `o painel manda cadastrar ${anunciado}, mas a API atende ${esperado}`
      ).toBe(true)
    }
  })

  it('ha um endereco POR gateway, e nao um so', () => {
    // A tela mostra o endereco do gateway SELECIONADO, que nem sempre e o
    // gravado. Com um endereco so, quem trocasse de gateway sem salvar veria o
    // do anterior e o colaria no painel do novo — endereco plausivel, aceito
    // pelo gateway, que nunca casaria com cobranca nenhuma.
    const enderecos = new Set(CHAVES_DE_GATEWAY.map((c) => urlDeWebhookDeCobranca(c, 7)))
    expect(enderecos.size).toBe(CHAVES_DE_GATEWAY.length)
  })

  it('o endereco e absoluto e sai de APP_URL — nao de dominio escrito no codigo', () => {
    const u = new URL(urlDeWebhookDeCobranca('efi', 7))
    expect(u.protocol).toMatch(/^https?:$/)
    expect(u.hostname).toBeTruthy()
    // Cada empresa tem o proprio endereco: o id no caminho e o que separa uma
    // notificacao da outra.
    expect(urlDeWebhookDeCobranca('efi', 7)).not.toBe(urlDeWebhookDeCobranca('efi', 8))
    expect(urlDeWebhookDeCobranca('efi', 7)).not.toBe(urlDeWebhookDeCobranca('cora', 7))
  })
})
