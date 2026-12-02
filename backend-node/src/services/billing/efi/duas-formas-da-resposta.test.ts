import { describe, it, expect } from 'vitest'
import { adaptadorEfiCom } from './efi.adaptador.js'
import { EfiCliente } from './efi-cliente.js'

/**
 * A MESMA COBRANCA, EM DUAS FORMAS.
 *
 * ─── O que foi medido, em producao, em 17/09/2026 ────────────────────
 *
 * A cobranca 1065310713 nasceu por `POST /v1/charge/one-step` e foi lida de
 * volta por `GET /v1/charge/1065310713`. As duas respostas descrevem a mesma
 * cobranca e NAO tem o mesmo formato:
 *
 *   emissao ....  payment: 'banking_billet'
 *                 barcode, link, billet_link, pdf, expire_at, pix   NO TOPO
 *
 *   consulta ...  payment: { method: 'banking_billet', banking_billet: {
 *                   barcode, link, billet_link, pdf, expire_at, pix } }
 *                 e NADA disso no topo
 *
 * ─── Por que isso nao era um detalhe ─────────────────────────────────
 *
 * O adaptador lia sempre o topo. Entao toda consulta devolvia uma cobranca
 * sem linha digitavel, sem link e sem PIX — e com `meio: 'indefinido'`, porque
 * `c.payment === 'banking_billet'` compara uma string com um objeto.
 *
 * Quem paga o preco:
 *
 *   - `POST /cobrancas/faturas/:id/sincronizar`, que grava `meio_pagamento`
 *     sem condicao: sincronizar uma cobranca de boleto a rebaixava para
 *     `indefinido` (as faturas 17 a 20 da empresa 62 estao assim no banco);
 *   - `conferir-cobrancas`, o job diario que existe para COMPLETAR o que
 *     falta: para a Efi ele gastaria tres requisicoes por fatura e nunca
 *     completaria nada, registrando todo dia o mesmo `warn` de "cobranca sem
 *     como pagar" — alarme que repete e alarme que se para de ler.
 *
 * ─── Por que o exercicio de 16/09 passou ─────────────────────────────
 *
 * O passo de consulta conferia id, status e valor. Sao exatamente os tres
 * campos que ficam no topo nas DUAS formas. Um teste sobre a forma da emissao
 * tambem passaria — e passou, por um mes.
 *
 * Os corpos abaixo sao RECORTES DO REAL, com a imagem do QR abreviada.
 */

/** `GET /v1/charge/1065310713`, producao, 17/09/2026. */
const CONSULTA = {
  charge_id: 1065310713,
  total: 500,
  status: 'waiting',
  custom_id: '31',
  created_at: '2026-09-17 11:26:26',
  notification_url: 'https://painel.rastor.com.br/api/webhooks/cobranca/efi/62',
  payment: {
    method: 'banking_billet',
    created_at: '2026-09-17 11:26:26',
    message: 'EXERCICIO EFI PRODUCAO 17/09',
    banking_billet: {
      barcode: '36490.00035 00095.269106 00000.000026 6 00000000000500',
      pix: {
        qrcode: '00020101021226940014BR.GOV.BCB.PIX2572qrcodespix.sejaefi.com.br/bolix/v2/cobv/f2ca8da5',
        qrcode_image: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0i',
      },
      link: 'https://download.sejaefi.com.br/v1/952691_2_ENACOR2/952691-2-ZEDRA7',
      billet_link: 'https://visualizacao.gerencianet.com.br/emissao/952691_2_ENACOR2/A4XB-952691-2-ZEDRA7',
      pdf: { charge: 'https://download.sejaefi.com.br/952691_2_ENACOR2/952691-2-ZEDRA7.pdf' },
      expire_at: '2026-09-18',
    },
  },
}

/** `POST /v1/charge/one-step`, a MESMA cobranca, no momento em que nasceu. */
const EMISSAO = {
  charge_id: 1065310713,
  total: 500,
  status: 'waiting',
  custom_id: '31',
  payment: 'banking_billet',
  barcode: '36490.00035 00095.269106 00000.000026 6 00000000000500',
  link: 'https://download.sejaefi.com.br/v1/952691_2_ENACOR2/952691-2-ZEDRA7',
  billet_link: 'https://visualizacao.gerencianet.com.br/emissao/952691_2_ENACOR2/A4XB-952691-2-ZEDRA7',
  pdf: { charge: 'https://download.sejaefi.com.br/952691_2_ENACOR2/952691-2-ZEDRA7.pdf' },
  expire_at: '2026-09-18',
  pix: {
    qrcode: '00020101021226940014BR.GOV.BCB.PIX2572qrcodespix.sejaefi.com.br/bolix/v2/cobv/f2ca8da5',
    qrcode_image: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0i',
  },
}

function efiQueResponde(corpo: unknown) {
  const api = new EfiCliente({
    clientId: 'id', clientSecret: 'seg',
    baseUrl: 'https://cobrancas.api.efipay.com.br', homologacao: false,
    tenantId: BigInt(62),
  })
  // @ts-expect-error substituicao proposital para teste
  api.chamar = async () => ({ success: true, http_code: 200, data: corpo })
  return adaptadorEfiCom(api)
}

describe('Efí — a consulta e a emissão descrevem a mesma cobrança', () => {
  it('a CONSULTA traz linha digitável, links e PIX, que vêm aninhados', async () => {
    const r = await efiQueResponde(CONSULTA).consultarCobranca('1065310713')

    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.dados.linhaDigitavel, 'linha digitável').toContain('36490')
    expect(r.dados.linkBoleto, 'PDF do boleto').toContain('.pdf')
    expect(r.dados.linkPagamento, 'link de pagamento').toContain('download.sejaefi')
    expect(r.dados.pix?.copiaECola, 'copia-e-cola do PIX').toContain('BR.GOV.BCB.PIX')
    expect(r.dados.pix?.qrcodeBase64, 'imagem do QR').toContain('data:image/svg+xml')
    expect(r.dados.vencimento, 'vencimento').toBe('2026-09-18')
  })

  it('a consulta reconhece o meio: boleto, e NÃO indefinido', async () => {
    // Este e o campo que `sincronizar` grava sem condicao — errar aqui apaga
    // do banco o meio de pagamento de uma fatura que ja estava certa.
    const r = await efiQueResponde(CONSULTA).consultarCobranca('1065310713')
    expect(r.ok && r.dados.meio).toBe('boleto')
  })

  it('a EMISSÃO continua lida como antes — a forma antiga não pode quebrar', async () => {
    const r = await efiQueResponde(EMISSAO).criarCobranca({
      valor: 5, vencimento: new Date('2026-09-18T00:00:00Z'), descricao: 'X',
      referenciaExterna: '31', meio: 'pix', pagador: {
        nome: 'CLIENTE FICTICIO EXERCICIO EFI', documento: '28653041753',
        email: 'exercicio-efi@example.invalid', telefone: '18999990003',
      },
    }, '28653041753')

    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.dados.linhaDigitavel).toContain('36490')
    expect(r.dados.pix?.copiaECola).toContain('BR.GOV.BCB.PIX')
    expect(r.dados.meio).toBe('boleto')
    expect(r.dados.vencimento).toBe('2026-09-18')
  })

  /**
   * A prova de que as duas leituras concordam.
   *
   * Comparar campo a campo, e nao "as duas trazem alguma coisa": foi
   * justamente uma delas trazer `null` em silencio que produziu o defeito.
   */
  it('as duas formas produzem a MESMA cobrança', async () => {
    const consulta = await efiQueResponde(CONSULTA).consultarCobranca('1065310713')
    const emissao = await efiQueResponde(EMISSAO).consultarCobranca('1065310713')

    expect(consulta.ok && emissao.ok).toBe(true)
    if (!consulta.ok || !emissao.ok) return
    expect(consulta.dados).toEqual(emissao.dados)
  })
})
