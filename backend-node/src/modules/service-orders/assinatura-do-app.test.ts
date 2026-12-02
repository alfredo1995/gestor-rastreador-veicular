import { describe, it, expect } from 'vitest'
import zlib from 'node:zlib'
import { codificarPngCinza, codificarPngPretoEBranco, paraBase64 } from '../../../../mobile/src/lib/png'
import { rasterizar, temTraco, paraDataUrl } from '../../../../mobile/src/lib/assinatura'

/**
 * O CODIFICADOR DE PNG DO APLICATIVO DO TECNICO.
 *
 * ─── Por que um teste do backend importa codigo do mobile ─────────────
 *
 * Porque e aqui que ha suite e CI. O projeto `mobile/` nao tem runner de
 * teste, e o codigo em questao produz um DOCUMENTO — a assinatura do cliente
 * na ordem de servico. Codigo que gera prova nao pode ser a unica parte do
 * sistema sem verificacao automatica.
 *
 * Nao e novidade nesta base: `config/portabilidade.test.ts` le `frontend/src` e
 * `public/`, e `bloqueio.nomes-honestos.test.ts` le as telas. A fronteira entre
 * os projetos ja e atravessada por teste quando o que esta do outro lado
 * importa.
 *
 * ─── O que estes testes provam de verdade ─────────────────────────────
 *
 * O `zlib` do Node e uma implementacao INDEPENDENTE da minha. Se ele
 * descompacta o IDAT e os bytes voltam identicos aos que entraram, entao o
 * fluxo zlib montado a mao (blocos nao comprimidos), o Adler-32 e os CRC-32
 * dos blocos estao todos certos. Sem isso, o defeito apareceria como "a
 * assinatura nao abre" — no dia em que alguem precisasse dela.
 */

const LARGURA = 137
const ALTURA = 61

/** Imagem com padrao reconhecivel: gradiente e uma linha preta no meio. */
function imagemDeProva(): Uint8Array {
  const pixels = new Uint8Array(LARGURA * ALTURA)
  for (let y = 0; y < ALTURA; y++) {
    for (let x = 0; x < LARGURA; x++) {
      pixels[y * LARGURA + x] = y === 30 ? 0 : Math.floor((x * 255) / LARGURA)
    }
  }
  return pixels
}

/** Percorre os blocos do PNG conferindo o CRC de cada um. */
function blocosDe(png: Uint8Array): Map<string, Buffer> {
  const buf = Buffer.from(png)
  const tabela = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    tabela[n] = c >>> 0
  }
  const crc = (b: Buffer) => {
    let c = 0xffffffff
    for (const x of b) c = tabela[(c ^ x) & 0xff]! ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }

  const saida = new Map<string, Buffer>()
  let i = 8
  while (i < buf.length) {
    const len = buf.readUInt32BE(i)
    const tipo = buf.toString('ascii', i + 4, i + 8)
    const dados = buf.subarray(i + 8, i + 8 + len)
    expect(crc(buf.subarray(i + 4, i + 8 + len)), `CRC do bloco ${tipo}`).toBe(buf.readUInt32BE(i + 8 + len))
    saida.set(tipo, Buffer.concat([saida.get(tipo) ?? Buffer.alloc(0), dados]))
    i += 12 + len
  }
  return saida
}

describe('PNG escrito a mao pelo aplicativo', () => {
  it('tem a assinatura do formato e os tres blocos obrigatorios', () => {
    const png = codificarPngCinza(LARGURA, ALTURA, imagemDeProva())
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const blocos = blocosDe(png)
    expect([...blocos.keys()]).toEqual(expect.arrayContaining(['IHDR', 'IDAT', 'IEND']))
  })

  it('declara no IHDR as dimensoes e o formato que realmente usa', () => {
    const png = codificarPngCinza(LARGURA, ALTURA, imagemDeProva())
    const ihdr = blocosDe(png).get('IHDR')!
    expect(ihdr.readUInt32BE(0)).toBe(LARGURA)
    expect(ihdr.readUInt32BE(4)).toBe(ALTURA)
    expect(ihdr[8]).toBe(8)  // bits por amostra
    expect(ihdr[9]).toBe(0)  // tons de cinza
  })

  it('o zlib do Node descompacta o fluxo, e os pixels voltam identicos', () => {
    // A prova central. O cabecalho `0x78 0x01` precisa ser multiplo de 31 e o
    // Adler-32 precisa fechar; errando qualquer um, alguns visualizadores
    // abrem e outros recusam — o pior defeito possivel num documento.
    const pixels = imagemDeProva()
    const png = codificarPngCinza(LARGURA, ALTURA, pixels)
    const cru = zlib.inflateSync(blocosDe(png).get('IDAT')!)

    expect(cru.length).toBe(ALTURA * (LARGURA + 1))
    for (let y = 0; y < ALTURA; y++) {
      expect(cru[y * (LARGURA + 1)], `byte de filtro da linha ${y}`).toBe(0)
      for (let x = 0; x < LARGURA; x++) {
        expect(cru[y * (LARGURA + 1) + 1 + x], `pixel (${x},${y})`).toBe(pixels[y * LARGURA + x])
      }
    }
  })

  it('atravessa o limite de 65535 bytes por bloco sem se perder', () => {
    // Um bloco nao comprimido cabe 64 KB. A assinatura em escala 2.5 passa
    // disso com folga, entao o caminho de VARIOS blocos e o caminho normal —
    // e nao um caso raro.
    const l = 400, a = 400
    const pixels = new Uint8Array(l * a).map((_, i) => i % 256)
    const cru = zlib.inflateSync(blocosDe(codificarPngCinza(l, a, pixels)).get('IDAT')!)
    expect(cru.length).toBeGreaterThan(65535)
    expect(cru[0]).toBe(0)
    expect(cru[cru.length - 1]).toBe(pixels[pixels.length - 1])
  })

  it('recusa contagem de pixels que nao bate com as dimensoes', () => {
    expect(() => codificarPngCinza(10, 10, new Uint8Array(99))).toThrow(/99/)
  })

  it('em 1 bit, cada pixel volta preto ou branco na posicao certa', () => {
    // Empacotar 8 pixels por byte na ordem errada produz a imagem espelhada em
    // blocos de oito — defeito que so aparece ao ABRIR o arquivo, nunca ao
    // gera-lo. O inflate independente do Node e o que pega isso.
    const l = 13, a = 5   // 13 nao e multiplo de 8: exercita o enchimento
    const pixels = new Uint8Array(l * a)
    for (let y = 0; y < a; y++) for (let x = 0; x < l; x++) pixels[y * l + x] = (x + y) % 2 ? 255 : 0

    const png = codificarPngPretoEBranco(l, a, pixels)
    const ihdr = blocosDe(png).get('IHDR')!
    expect(ihdr[8], 'bits por amostra').toBe(1)

    const porLinha = Math.ceil(l / 8)
    const cru = zlib.inflateSync(blocosDe(png).get('IDAT')!)
    expect(cru.length).toBe(a * (porLinha + 1))

    for (let y = 0; y < a; y++) {
      for (let x = 0; x < l; x++) {
        const byte = cru[y * (porLinha + 1) + 1 + Math.floor(x / 8)]!
        const bit = (byte >> (7 - (x % 8))) & 1
        expect(bit, `pixel (${x},${y})`).toBe(pixels[y * l + x]! > 127 ? 1 : 0)
      }
      // Os bits de enchimento sao BRANCOS: pretos virariam uma faixa escura na
      // borda direita sempre que a largura nao fosse multipla de 8.
      const ultimo = cru[y * (porLinha + 1) + porLinha]!
      for (let x = l; x < porLinha * 8; x++) {
        expect((ultimo >> (7 - (x % 8))) & 1, `enchimento em x=${x}`).toBe(1)
      }
    }
  })

  it('1 bit ocupa oito vezes menos que 8 bits para o mesmo desenho', () => {
    // O motivo de existir: em dado movel, 383 KB contra ~48 KB e o que separa
    // "anexa a assinatura" de "deixa para depois".
    const l = 850, a = 450
    const pixels = new Uint8Array(l * a).fill(255)
    for (let x = 0; x < l; x++) pixels[Math.floor(a / 2) * l + x] = 0
    const oito = codificarPngCinza(l, a, pixels).length
    const um = codificarPngPretoEBranco(l, a, pixels).length
    expect(um).toBeLessThan(oito / 7)
  })

  it('o base64 proprio bate com o do Node, inclusive no enchimento', () => {
    // O React Native nao garante `btoa` nem `Buffer`. Os tamanhos 1 e 2 sao os
    // que produzem "=" — e onde uma implementacao caseira erra.
    for (const n of [0, 1, 2, 3, 4, 5, 255, 256, 1000]) {
      const amostra = new Uint8Array(n).map((_, k) => (k * 37) % 256)
      expect(paraBase64(amostra), `${n} bytes`).toBe(Buffer.from(amostra).toString('base64'))
    }
  })
})

describe('rasterizacao dos tracos', () => {
  it('quadro sem toque nenhum sai todo branco', () => {
    const { pixels } = rasterizar([], 100, 40)
    expect(pixels.every((p) => p === 255)).toBe(true)
    expect(temTraco([])).toBe(false)
    expect(temTraco([[]])).toBe(false)
  })

  it('um toque sem arrastar ainda deixa tinta', () => {
    // Assinar com um ponto e raro, mas apagar o unico traco de quem fez isso
    // seria pior do que aceitar.
    const { pixels } = rasterizar([[{ x: 50, y: 20 }]], 100, 40)
    expect(pixels.some((p) => p === 0)).toBe(true)
    expect(temTraco([[{ x: 50, y: 20 }]])).toBe(true)
  })

  it('liga os pontos: movimento rapido nao sai pontilhado', () => {
    // Dois pontos distantes viram uma LINHA. Com passo inteiro em vez de meio
    // pixel, o dedo rapido deixava buracos no traco.
    const { largura, altura, pixels } = rasterizar([[{ x: 5, y: 20 }, { x: 95, y: 20 }]], 100, 40, 2.5, 2)
    const linha = Math.round(20 * 2.5)
    let pretosNaLinha = 0
    for (let x = 0; x < largura; x++) if (pixels[linha * largura + x] === 0) pretosNaLinha++
    // Do x=5 ao x=95 em escala 2.5 sao 225 pixels; exijo a maior parte deles.
    expect(pretosNaLinha).toBeGreaterThan(200)
    expect(altura).toBe(100)
  })

  it('grava em resolucao maior que o quadro da tela', () => {
    // Assinatura pode acabar impressa ou ampliada numa discussao sobre quem
    // assinou; gravar os ~340 pixels do celular deixaria o traco serrilhado.
    const { largura, altura } = rasterizar([], 340, 160)
    expect(largura).toBeGreaterThan(340)
    expect(altura).toBeGreaterThan(160)
  })

  it('nao estoura os limites quando o dedo sai do quadro', () => {
    expect(() => rasterizar([[{ x: -50, y: -50 }, { x: 500, y: 500 }]], 100, 40)).not.toThrow()
  })

  it('produz o data URL que a rota de assinatura aceita', () => {
    // A rota exige `data:image/png;base64,` e recusa abaixo de 256 bytes —
    // ver `decodificarDataUrl` em service-orders.anexos.ts.
    const url = paraDataUrl([[{ x: 10, y: 10 }, { x: 90, y: 30 }]], 100, 40)
    expect(url).toMatch(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/)
    const bytes = Buffer.from(url.split(',')[1]!, 'base64')
    expect(bytes.length).toBeGreaterThan(256)
    expect([...bytes.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47])
  })
})
