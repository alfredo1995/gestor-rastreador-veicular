import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { adaptadorEfiCom } from './efi.adaptador.js'
import { EfiCliente } from './efi-cliente.js'
import { semComentarios } from '../../../test-support/sem-comentarios.js'

/**
 * A IMAGEM DO QR CODE PRECISA CHEGAR INTEIRA NA TELA.
 *
 * ─── O defeito, medido em PRODUCAO em 16/09/2026 ─────────────────────
 *
 * A Efi devolve a imagem assim:
 *
 *     data:image/svg+xml;base64,PHN2ZyB4bWxucz0i...    (3.790 chars)
 *
 * **SVG**, e como data URI. O adaptador tirava o prefixo com
 * `^data:image/\w+;base64,` — e essa expressao **nao casa com `svg+xml`**,
 * porque `\w` nao aceita o `+`. O prefixo ficava, a tela montava
 *
 *     data:image/png;base64,data:image/svg+xml;base64,PHN2...
 *
 * e a imagem nao aparecia. E o desfecho exato que o comentario do adaptador
 * dizia estar evitando — escrito contra `image/png`, que e o que os OUTROS
 * gateways mandam.
 *
 * ─── Por que ninguem tinha visto ─────────────────────────────────────
 *
 * Em HOMOLOGACAO a Efi nao devolve `pix` nenhum: o ambiente fabrica boleto sem
 * registrar nada (o codigo de barras de la e so zeros). O campo so existe em
 * producao — entao nenhum exercicio de homologacao poderia ter encontrado
 * isto, e um teste sobre cliente falso so encontraria se alguem tivesse
 * adivinhado o SVG.
 *
 * ─── ONDE estava o defeito, para nao se contar a historia errada ────
 *
 * Nao no adaptador. Com `svg+xml` o regex antigo **nao casava**, entao ele ja
 * deixava o data URI inteiro passar — a saida do adaptador e a MESMA antes e
 * depois da correcao. Tira-lo e limpeza: ele so teria efeito sobre um
 * `data:image/png;...`, que a Efi nao manda, e ai mutilaria o que nao devia.
 *
 * O defeito vivo estava nas TELAS, que acrescentavam o prefixo por cima. E por
 * isso o teste que reprova de verdade e o ultimo daqui — o que le os dois
 * arquivos do painel.
 *
 * ─── A string deste teste e a REAL ───────────────────────────────────
 *
 * Nao e um exemplo plausivel: e o comeco do que a Efi mandou. Um teste com
 * `data:image/png;base64,` teria passado com o regex antigo, que e como o
 * defeito sobreviveu.
 */

/** O comeco EXATO do que a Efi devolveu em producao, 16/09/2026. */
const IMAGEM_REAL = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciPg=='
const COPIA_E_COLA_REAL = '00020101021226940014BR.GOV.BCB.PIX2572qrcodespix.sejaefi.com.br/bolix/v2/abc'

function efiQueDevolvePix(pix: Record<string, unknown> | undefined) {
  const api = new EfiCliente({
    clientId: 'id', clientSecret: 'seg',
    baseUrl: 'https://cobrancas.api.efipay.com.br', homologacao: false,
    tenantId: BigInt(62),
  })
  // @ts-expect-error substituicao proposital para teste
  api.chamar = async () => ({
    success: true, http_code: 200,
    data: { charge_id: 1, status: 'waiting', total: 500, payment: 'banking_billet', pix },
  })
  return adaptadorEfiCom(api)
}

describe('Efí — a imagem do QR Code chega inteira', () => {
  it('o data URI de SVG sobrevive sem ser mutilado', async () => {
    const r = await efiQueDevolvePix({ qrcode: COPIA_E_COLA_REAL, qrcode_image: IMAGEM_REAL })
      .consultarCobranca('1')

    expect(r.ok).toBe(true)
    expect(r.ok && r.dados.pix?.qrcodeBase64).toBe(IMAGEM_REAL)
  })

  it('o copia-e-cola vem junto, e e ele que o cliente cola no banco', async () => {
    const r = await efiQueDevolvePix({ qrcode: COPIA_E_COLA_REAL, qrcode_image: IMAGEM_REAL })
      .consultarCobranca('1')
    expect(r.ok && r.dados.pix?.copiaECola).toBe(COPIA_E_COLA_REAL)
  })

  it('sem copia-e-cola nao ha PIX — nem com imagem', async () => {
    // A imagem sozinha nao paga nada: o que o app do banco le e o EMV. Devolver
    // um `DadosPix` sem ele daria a tela um QR que nao leva a lugar nenhum.
    const r = await efiQueDevolvePix({ qrcode_image: IMAGEM_REAL }).consultarCobranca('1')
    expect(r.ok && r.dados.pix).toBeNull()
  })

  it('cobranca sem PIX devolve null, e nao um objeto vazio', async () => {
    // E o caso de HOMOLOGACAO, e o de conta sem chave Pix.
    const r = await efiQueDevolvePix(undefined).consultarCobranca('1')
    expect(r.ok && r.dados.pix).toBeNull()
  })

  // ─── A PROVA DE QUE O DEFEITO ERA REAL ───────────────────────────
  it('a expressao antiga NAO removia o prefixo de svg+xml', () => {
    // Guardada aqui para que ninguem a traga de volta achando que resolve. Com
    // `image/png` ela funciona — e foi por isso que pareceu certa por um mes.
    const antiga = /^data:image\/\w+;base64,/
    expect(antiga.test('data:image/png;base64,AAAA'), 'com PNG ela casa').toBe(true)
    expect(antiga.test(IMAGEM_REAL), 'com svg+xml ela NAO casa').toBe(false)
    expect(IMAGEM_REAL.replace(antiga, '')).toBe(IMAGEM_REAL)
  })

  /**
   * E as TELAS precisam perguntar se ja ha prefixo.
   *
   * Sem isto, o adaptador devolve o data URI correto e a tela o estraga de
   * novo, montando `data:image/png;base64,data:image/svg+xml;base64,...`. A
   * correcao so vale se as duas pontas souberem — e sao DUAS telas: a do
   * painel e a do portal publico, que e a que o cliente abre.
   */
  it('as telas que montam a imagem aceitam as duas formas', () => {
    const telas = [
      'frontend/src/pages/Cobrancas.jsx',
      'frontend/src/pages/FaturaPublica.jsx',
    ]
    const raiz = join(process.cwd(), '..')

    for (const relativo of telas) {
      const codigo = semComentarios(readFileSync(join(raiz, relativo), 'utf8'))
      expect(codigo, `${relativo}: a imagem tem de passar por fonteDoQrCode`)
        .toContain('fonteDoQrCode')
      expect(codigo, `${relativo}: nao pode mais concatenar o prefixo direto no src`)
        .not.toMatch(/src=\{`data:image\/png;base64,\$\{/)
    }
  })
})
