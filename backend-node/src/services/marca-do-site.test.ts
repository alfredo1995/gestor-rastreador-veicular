import { describe, it, expect } from 'vitest'
import {
  normalizarSite, iconesDeclarados, logosDeclarados, buscarMarcaDoSite, marcaDeUmaImagem,
} from './marca-do-site.js'
import { _validarDestino } from './destino-permitido.js'

/**
 * O QUE SE ESCOLHE DO SITE, E O QUE NAO SE BUSCA DE JEITO NENHUM.
 *
 * O HTML de teste e o do site que originou o recurso (Drive Rastreamento), com
 * a mesma bagunca que qualquer site real tem: cinco favicons de tamanhos
 * diferentes, o logo repetido no topo e no rodape, uma versao de celular e um
 * cartao de compartilhamento de 1200x630. Escolher errado entre eles nao da
 * erro nenhum — da uma marca feia, e ninguem liga a feiura a um `<img>`.
 */
const HTML = `
<!doctype html><html><head>
  <title>Drive Rastreamento | Rastreamento Veicular 4G</title>
  <link rel="icon" type="image/x-icon" href="assets/img/favicon.ico">
  <link rel="icon" type="image/png" sizes="16x16" href="assets/img/favicon-16x16.png">
  <link rel="icon" type="image/png" sizes="32x32" href="assets/img/favicon-32x32.png">
  <link rel="icon" type="image/png" sizes="192x192" href="assets/img/favicon-192x192.png">
  <link rel="icon" type="image/png" sizes="512x512" href="assets/img/favicon-512x512.png">
  <link rel="apple-touch-icon" sizes="180x180" href="assets/img/apple-touch-icon.png">
  <meta property="og:image" content="assets/img/og-image.png">
</head><body>
  <img src="assets/img/logo-dark.png" alt="Drive Rastreamento" width="900" height="219" />
  <img src="assets/img/logo-mobile.png" alt="Drive Rastreamento" />
  <img src="assets/img/foto-frota.jpg" alt="Frota" />
  <img src="assets/img/og-image.png" alt="Drive Rastreamento logo" />
  <img src="assets/img/logo-light.png" alt="Drive Rastreamento" class="footer__logo" />
</body></html>`

const BASE = 'https://driverastreamento.com.br/'

describe('endereco do site', () => {
  it('completa o esquema que ninguem digita', () => {
    expect(normalizarSite('driverastreamento.com.br')).toBe('https://driverastreamento.com.br/')
    expect(normalizarSite('  https://x.com.br/  ')).toBe('https://x.com.br/')
  })

  it('recusa o que nao e site', () => {
    for (const v of ['', '   ', 'ftp://x.com.br', 'localhost', 'so-um-nome']) {
      expect(normalizarSite(v), `aceitou ${v}`).toBeNull()
    }
  })
})

describe('escolha do icone', () => {
  const escolhidos = iconesDeclarados(HTML, BASE)

  it('prefere o MAIOR declarado — a aba reduz bem, mas nao amplia', () => {
    expect(escolhidos[0]).toBe('https://driverastreamento.com.br/assets/img/favicon-512x512.png')
  })

  it('ignora .ico e resolve o caminho relativo', () => {
    expect(escolhidos.join(' ')).not.toContain('favicon.ico')
    for (const u of escolhidos) expect(u.startsWith('https://driverastreamento.com.br/')).toBe(true)
  })

  it('o apple-touch-icon entra na lista — e um icone quadrado como os outros', () => {
    expect(escolhidos).toContain('https://driverastreamento.com.br/assets/img/apple-touch-icon.png')
  })
})

describe('escolha do logo', () => {
  const escolhidos = logosDeclarados(HTML, BASE)

  it('pega o logo do topo, e nao o de celular nem o cartao de compartilhamento', () => {
    expect(escolhidos[0]).toBe('https://driverastreamento.com.br/assets/img/logo-dark.png')
  })

  it('og-image fica atras mesmo com "logo" no alt', () => {
    // 1200x630 com texto: vira uma tarja na barra lateral. O `alt` dizendo
    // "logo" e comum e nao pode decidir sozinho.
    const i = escolhidos.indexOf('https://driverastreamento.com.br/assets/img/og-image.png')
    expect(i === -1 || i > 1, 'og-image ficou entre os primeiros').toBe(true)
  })

  it('imagem que nao e logo nao entra', () => {
    expect(escolhidos.join(' ')).not.toContain('foto-frota')
  })

  it('o logo do RODAPE nao ganha do logo do topo', () => {
    // `class="footer__logo"` casa "logo" e somava um ponto — o rodape vencia o
    // topo pelo proprio nome da classe, que informa o contrario. E o do rodape
    // costuma ser a versao para fundo escuro, que some num painel claro.
    const topo = escolhidos.indexOf('https://driverastreamento.com.br/assets/img/logo-dark.png')
    const rodape = escolhidos.indexOf('https://driverastreamento.com.br/assets/img/logo-light.png')
    expect(topo).toBeLessThan(rodape)
  })
})

describe('endereco que aponta direto para uma imagem', () => {
  /**
   * Nasceu de um caso real: a empresa subiu `logo-fundo-preto.png` ao servidor
   * dela e NAO o referenciou em pagina nenhuma — o extrator de pagina nao
   * acharia nunca, porque le o que o HTML declara. O endereco do arquivo era o
   * que ela tinha na mao.
   */
  const PNG = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(64),
  ])

  it('endereco de imagem vira LOGO, com a origem preservada', () => {
    const url = 'https://driverastreamento.com.br/assets/img/logo-fundo-preto.png'
    const r = marcaDeUmaImagem({ bytes: PNG, url })

    expect(r?.logo?.origem).toBe(url)
    expect(r?.logo?.ext).toBe('.png')
    expect(r?.icone).toBeNull()
  })

  it('nome com "favicon" vira ICONE — gravar como logo poria um quadrado na barra lateral', () => {
    const url = 'https://driverastreamento.com.br/assets/img/favicon-512x512.png'
    const r = marcaDeUmaImagem({ bytes: PNG, url })

    expect(r?.icone?.origem).toBe(url)
    expect(r?.logo).toBeNull()
  })

  it('pagina HTML nao e confundida com imagem', () => {
    // Sem isto, o `<!doctype html>` de qualquer site seria gravado como logo e
    // o painel mostraria uma imagem quebrada.
    const html = Buffer.from('<!doctype html><html><body>oi</body></html>')
    expect(marcaDeUmaImagem({ bytes: html, url: 'https://x.com.br/' })).toBeNull()
  })
})

describe('para onde a busca NAO vai', () => {
  /**
   * A URL vem do cadastro, digitada por um admin de empresa qualquer. Sem a
   * trava, o sistema vira sonda da rede interna: a API roda ao lado do banco,
   * e o endereco de metadados da nuvem devolve credencial sem pedir senha.
   */
  it('recusa endereco da rede interna', async () => {
    // Testa a REGRA (`_validarDestino`), e nao `buscarMarcaDoSite`: a suite
    // roda com `HTTP_PERMITIR_REDE_INTERNA` ligado (vitest.config.ts) para os
    // testes de rastreamento falarem com servidor local, e essa chave DESLIGA
    // o guard. Passando por `buscarMarcaDoSite` o teste so "passava" onde nao
    // havia rota para esses IPs; no CI (runner em nuvem) o 169.254.169.254
    // RESPONDE e a busca resolvia. `_validarDestino` e exportado justamente
    // para verificar a regra sem a chave que a liga/desliga — mesmo padrao de
    // `destino-permitido.test.ts`.
    for (const alvo of ['http://127.0.0.1:3000/', 'http://169.254.169.254/latest/meta-data/']) {
      await expect(_validarDestino(alvo), `aceitou ${alvo}`).rejects.toThrow()
    }
  })

  it('recusa o que nem e endereco antes de tentar qualquer rede', async () => {
    await expect(buscarMarcaDoSite('nao é um site')).rejects.toThrow(/invalido/i)
  })
})
