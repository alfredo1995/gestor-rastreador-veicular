/**
 * "Testar conexao" — o que separa credencial SALVA de credencial que FUNCIONA.
 *
 * ─── Por que este teste existe (11/09/2026) ───────────────────────────
 *
 * Ate aqui, a unica forma de descobrir se a credencial de um gateway servia
 * era EMITIR — ou seja, descobrir na primeira cobranca de um cliente real. Com
 * quatro adaptadores `exercitado: false`, isso punha a primeira prova de cada
 * um em cima de um cliente que nao pediu para ser cobaia.
 *
 * ─── O que ele afirma, e o que nao consegue afirmar ───────────────────
 *
 * Que os CINCO adaptadores respondem ao teste e que a traducao do resultado
 * esta certa: sucesso vira `ok` com o ambiente, recusa vira `ok: false` com o
 * motivo que o gateway deu.
 *
 * **Nao afirma que o endpoint escolhido em cada gateway e o certo** — o cliente
 * aqui e falso. O que prova isso e uma homologacao de verdade, e e por isso que
 * `exercitado` continua `false` nos quatro.
 *
 * O teste da PORTA e o mais importante: gateway novo que entrar sem
 * `testarConexao` reprova aqui, em vez de a tela oferecer um botao que devolve
 * "nao suportado" e o operador concluir que o gateway esta quebrado.
 */

import { describe, it, expect } from 'vitest'
import { adaptadorAsaasCom } from './asaas/asaas.adaptador.js'
import { adaptadorEfiCom } from './efi/efi.adaptador.js'
import { adaptadorCoraCom } from './cora/cora.adaptador.js'
import { adaptadorInterCom } from './inter/inter.adaptador.js'
import { adaptadorMercadoPagoCom } from './mercadopago/mercadopago.adaptador.js'
import { EfiCliente } from './efi/efi-cliente.js'
import { CoraCliente } from './cora/cora-cliente.js'
import { InterCliente } from './inter/inter-cliente.js'
import { MercadoPagoCliente } from './mercadopago/mercadopago-cliente.js'
import { AsaasService } from './asaas-service.js'
import { GATEWAYS } from './registro.js'
import type { GatewayDeCobranca } from './porta.js'

const PEM = '-----BEGIN CERTIFICATE-----\nfalso\n-----END CERTIFICATE-----'

/** Os cinco adaptadores, cada um sobre um cliente falso que responde `resposta`. */
function adaptadores(resposta: { ok: boolean; ambiente: string; erro?: string; meios?: number }) {
  const efi = new EfiCliente({ clientId: 'id', clientSecret: 's', baseUrl: '', homologacao: true, tenantId: BigInt(1) })
  const cora = new CoraCliente({ clientId: 'id', certificado: PEM, chavePrivada: PEM, baseUrl: '', stage: true, tenantId: BigInt(1) })
  const inter = new InterCliente({ clientId: 'id', clientSecret: 's', certificado: PEM, chavePrivada: PEM, baseUrl: '', sandbox: true, tenantId: BigInt(1) })
  const mp = new MercadoPagoCliente({ accessToken: 'TEST-123' })
  const asaas = new AsaasService('chave', 'https://sandbox.asaas.com/api/v3')

  for (const cliente of [efi, cora, inter, mp]) {
    // @ts-expect-error substituicao proposital para teste
    cliente.testarConexao = async () => resposta
  }
  // O Asaas nao delega: ele le o saldo, que e a leitura mais barata que exige
  // a chave. Consultar cobranca inexistente nao serviria — o Asaas responde
  // 404 com chave boa ou ruim.
  // @ts-expect-error substituicao proposital para teste
  asaas.balance = async () => (resposta.ok
    ? { success: true, http_code: 200, data: { balance: 42 } }
    : { success: false, http_code: 401, data: null, error: resposta.erro })

  return {
    asaas: adaptadorAsaasCom(asaas),
    efi: adaptadorEfiCom(efi),
    cora: adaptadorCoraCom(cora),
    inter: adaptadorInterCom(inter),
    mercadopago: adaptadorMercadoPagoCom(mp),
  } as Record<string, GatewayDeCobranca>
}

describe('testar conexao', () => {
  it('todo gateway do registro sabe responder ao teste', () => {
    const montados = adaptadores({ ok: true, ambiente: 'sandbox' })

    // A colheita primeiro: sem esta linha, um registro vazio daria o mesmo
    // verde de "todos implementam".
    expect(GATEWAYS.length).toBe(5)

    for (const g of GATEWAYS) {
      const adaptador = montados[g.chave]
      expect(adaptador, `${g.nome} nao tem adaptador montavel no teste`).toBeDefined()
      expect(
        typeof adaptador.testarConexao,
        `${g.nome} entrou no registro sem saber responder a um teste de conexao`
      ).toBe('function')
    }
  })

  it('credencial boa vira ok com o ambiente — e o ambiente importa', async () => {
    for (const [chave, adaptador] of Object.entries(adaptadores({ ok: true, ambiente: 'sandbox' }))) {
      const r = await adaptador.testarConexao!()
      expect(r.ok, chave).toBe(true)
      // O ambiente e metade da resposta: "conectou" sem dizer ONDE deixaria
      // alguem homologar achando que testou producao, ou o contrario.
      if (r.ok) expect(r.dados.ambiente, chave).toBeTruthy()
    }
  })

  it('credencial recusada vira ok:false com o motivo do gateway', async () => {
    const recusa = { ok: false, ambiente: 'sandbox', erro: 'HTTP 401: credencial invalida' }
    for (const [chave, adaptador] of Object.entries(adaptadores(recusa))) {
      const r = await adaptador.testarConexao!()
      expect(r.ok, chave).toBe(false)
      // O texto do gateway TEM de chegar: "falhou" sem motivo manda o operador
      // adivinhar entre chave errada, conta suspensa e rede fora.
      if (!r.ok) expect(r.erro, chave).toContain('401')
    }
  })

  it('o Asaas mede pelo saldo, e o saldo aparece no detalhe', async () => {
    const r = await adaptadores({ ok: true, ambiente: 'sandbox' }).asaas.testarConexao!()
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.dados.ambiente).toBe('sandbox')
      expect(r.dados.detalhe).toContain('42')
    }
  })
})
