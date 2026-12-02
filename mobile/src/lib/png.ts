/**
 * Codificador de PNG em JavaScript puro, em tons de cinza, 8 bits.
 *
 * ─── Por que escrever isto em vez de instalar algo ────────────────────
 *
 * A assinatura precisa chegar ao servidor como IMAGEM — `POST
 * /service-orders/:id/assinatura` aceita `data:image/png;base64,...`, que e o
 * que o `<canvas>` do painel web produz de graca. No React Native nao ha
 * canvas: o desenho aparece com `react-native-svg`, que sabe DESENHAR e nao
 * sabe exportar bitmap.
 *
 * O caminho comum seria `react-native-view-shot`, uma terceira biblioteca
 * nativa so para fotografar uma View. Aqui os tracos ja estao em memoria como
 * coordenadas: rasteriza-los e encoda-los custa este arquivo, nao depende de
 * modulo nativo nenhum, e roda igual no Expo Go e num build de loja.
 *
 * ─── Por que "stored deflate", e por que 1 bit ────────────────────────
 *
 * O PNG exige que os dados estejam num fluxo zlib. Nao ha zlib no React
 * Native, e trazer um faria voltar a dependencia que este arquivo evita.
 * O formato deflate permite blocos NAO comprimidos (BTYPE=00), que sao
 * cabecalho + tamanho + bytes crus. Sem compressao, o tamanho e o numero de
 * pixels — medido: uma assinatura de 850x450 em 8 bits deu **383 KB**.
 *
 * Por isso a assinatura sai em **1 bit por pixel**. Ela e preta no branco: nao
 * ha meio-tom nenhum para preservar, e o mesmo desenho cai para ~48 KB. Num
 * tecnico que fecha dezenas de ordens por dia, em dado movel, a diferenca e o
 * que separa "anexa a assinatura" de "deixa para depois".
 */

const ASSINATURA_PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

/** Tabela do CRC-32 usada pelo PNG, montada uma vez. */
const TABELA_CRC = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = TABELA_CRC[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** Soma de verificacao do fluxo zlib. Calculada sobre os bytes CRUS. */
function adler32(bytes: Uint8Array): number {
  let a = 1
  let b = 0
  for (let i = 0; i < bytes.length; i++) {
    a = (a + bytes[i]!) % 65521
    b = (b + a) % 65521
  }
  return ((b << 16) | a) >>> 0
}

function u32(valor: number): number[] {
  return [(valor >>> 24) & 0xff, (valor >>> 16) & 0xff, (valor >>> 8) & 0xff, valor & 0xff]
}

function bloco(tipo: string, dados: number[]): number[] {
  const corpo = [...tipo.split('').map((c) => c.charCodeAt(0)), ...dados]
  return [...u32(dados.length), ...corpo, ...u32(crc32(Uint8Array.from(corpo)))]
}

/**
 * Envolve os bytes num fluxo zlib usando blocos nao comprimidos.
 *
 * `0x78 0x01` e o cabecalho zlib: janela de 32K, sem dicionario. O par tem de
 * ser multiplo de 31, e 0x7801 e — trocar por outro valor sem refazer a conta
 * produz um PNG que alguns visualizadores abrem e outros recusam, que e o
 * pior dos defeitos possiveis aqui.
 */
function zlibSemCompressao(dados: Uint8Array): number[] {
  const saida: number[] = [0x78, 0x01]
  const MAX = 65535
  for (let i = 0; i < dados.length; i += MAX) {
    const pedaco = dados.subarray(i, Math.min(i + MAX, dados.length))
    const ultimo = i + MAX >= dados.length ? 1 : 0
    const n = pedaco.length
    saida.push(ultimo, n & 0xff, (n >>> 8) & 0xff, ~n & 0xff, (~n >>> 8) & 0xff)
    for (let j = 0; j < n; j++) saida.push(pedaco[j]!)
  }
  saida.push(...u32(adler32(dados)))
  return saida
}

function montar(largura: number, altura: number, bits: 1 | 8, cru: Uint8Array): Uint8Array {
  const ihdr = [
    ...u32(largura), ...u32(altura),
    bits, // bits por amostra
    0,    // tipo de cor: tons de cinza
    0,    // compressao: deflate (o unico que o PNG define)
    0,    // filtro: o padrao
    0,    // sem entrelacamento
  ]
  return Uint8Array.from([
    ...ASSINATURA_PNG,
    ...bloco('IHDR', ihdr),
    ...bloco('IDAT', zlibSemCompressao(cru)),
    ...bloco('IEND', []),
  ])
}

/**
 * `pixels` tem `largura * altura` bytes, um por ponto: 0 preto, 255 branco.
 */
export function codificarPngCinza(largura: number, altura: number, pixels: Uint8Array): Uint8Array {
  if (pixels.length !== largura * altura) {
    throw new Error(`pixels tem ${pixels.length} bytes; esperado ${largura * altura}`)
  }
  // Cada linha do PNG comeca com o byte de filtro. Zero = sem filtro, que e o
  // que permite montar o fluxo sem implementar os cinco filtros do formato.
  const cru = new Uint8Array(altura * (largura + 1))
  for (let y = 0; y < altura; y++) {
    cru[y * (largura + 1)] = 0
    cru.set(pixels.subarray(y * largura, (y + 1) * largura), y * (largura + 1) + 1)
  }
  return montar(largura, altura, 8, cru)
}

/**
 * Mesma entrada do `codificarPngCinza` — um byte por pixel —, saida em 1 bit.
 *
 * Qualquer valor acima de 127 vira branco. Oito pixels por byte, do mais
 * significativo para o menos, que e a ordem que o PNG define; inverte-la
 * produz a imagem espelhada em blocos de oito, defeito que so aparece ao
 * abrir o arquivo.
 *
 * A ultima linha de cada scanline e completada com bits BRANCOS: o PNG exige
 * que a linha feche em byte inteiro, e enchimento preto viraria uma faixa
 * escura na borda direita quando a largura nao e multipla de 8.
 */
export function codificarPngPretoEBranco(largura: number, altura: number, pixels: Uint8Array): Uint8Array {
  if (pixels.length !== largura * altura) {
    throw new Error(`pixels tem ${pixels.length} bytes; esperado ${largura * altura}`)
  }
  const porLinha = Math.ceil(largura / 8)
  const cru = new Uint8Array(altura * (porLinha + 1))
  for (let y = 0; y < altura; y++) {
    const base = y * (porLinha + 1)
    cru[base] = 0
    for (let b = 0; b < porLinha; b++) {
      let byte = 0
      for (let k = 0; k < 8; k++) {
        const x = b * 8 + k
        const branco = x >= largura ? 1 : (pixels[y * largura + x]! > 127 ? 1 : 0)
        byte = (byte << 1) | branco
      }
      cru[base + 1 + b] = byte
    }
  }
  return montar(largura, altura, 1, cru)
}

const ALFABETO_B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/**
 * base64 proprio: o React Native nao garante `btoa`, e `Buffer` so existe
 * quando alguem instala um polyfill. Sao vinte linhas contra mais uma
 * dependencia.
 */
export function paraBase64(bytes: Uint8Array): string {
  let saida = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]!
    const b1 = bytes[i + 1]
    const b2 = bytes[i + 2]
    saida += ALFABETO_B64[b0 >> 2]
    saida += ALFABETO_B64[((b0 & 3) << 4) | ((b1 ?? 0) >> 4)]
    saida += b1 === undefined ? '=' : ALFABETO_B64[((b1 & 15) << 2) | ((b2 ?? 0) >> 6)]
    saida += b2 === undefined ? '=' : ALFABETO_B64[b2 & 63]
  }
  return saida
}

export function paraDataUrlPng(bytes: Uint8Array): string {
  return `data:image/png;base64,${paraBase64(bytes)}`
}
