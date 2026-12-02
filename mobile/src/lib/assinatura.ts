/**
 * Converte os tracos da assinatura em bitmap.
 *
 * O quadro na tela desenha com `react-native-svg`, que sabe desenhar e nao
 * sabe exportar imagem. Os pontos ja estao em memoria, entao a exportacao e
 * rasterizar as mesmas coordenadas — sem fotografar a tela e sem biblioteca
 * nativa para isso. Ver o cabecalho de `png.ts`.
 */

import { codificarPngPretoEBranco, paraDataUrlPng } from './png'

export interface Ponto { x: number; y: number }
/** Um traco e o caminho de um toque, do encostar ao soltar o dedo. */
export type Traco = Ponto[]

/** Fundo BRANCO, e nao transparente. */
const BRANCO = 255
const PRETO = 0

/**
 * Rasteriza em resolucao maior que o quadro da tela.
 *
 * Assinatura e documento: pode acabar impressa num termo, ou ampliada numa
 * discussao sobre quem assinou. Gravar exatamente os ~340 pixels de largura do
 * celular deixaria o traco serrilhado no primeiro zoom.
 */
export const ESCALA_PADRAO = 2.5

export function rasterizar(
  tracos: Traco[],
  larguraTela: number,
  alturaTela: number,
  escala = ESCALA_PADRAO,
  espessuraTela = 2
): { largura: number; altura: number; pixels: Uint8Array } {
  const largura = Math.max(1, Math.round(larguraTela * escala))
  const altura = Math.max(1, Math.round(alturaTela * escala))
  const pixels = new Uint8Array(largura * altura).fill(BRANCO)
  const raio = Math.max(1, (espessuraTela * escala) / 2)

  const marcar = (cx: number, cy: number) => {
    const r = Math.ceil(raio)
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > raio * raio) continue
        const x = Math.round(cx) + dx
        const y = Math.round(cy) + dy
        if (x < 0 || y < 0 || x >= largura || y >= altura) continue
        pixels[y * largura + x] = PRETO
      }
    }
  }

  for (const traco of tracos) {
    if (traco.length === 1) {
      // Um toque sem arrasto ainda e tinta no papel.
      marcar(traco[0]!.x * escala, traco[0]!.y * escala)
      continue
    }
    for (let i = 1; i < traco.length; i++) {
      const a = traco[i - 1]!
      const b = traco[i]!
      const x0 = a.x * escala
      const y0 = a.y * escala
      const x1 = b.x * escala
      const y1 = b.y * escala
      // Passo de meio pixel: com passo inteiro, um movimento rapido do dedo
      // deixa a linha pontilhada.
      const passos = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2))
      for (let s = 0; s <= passos; s++) {
        const t = s / passos
        marcar(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t)
      }
    }
  }

  return { largura, altura, pixels }
}

/** `true` se ha traco de verdade — a rota recusa canvas em branco. */
export function temTraco(tracos: Traco[]): boolean {
  return tracos.some((t) => t.length > 0)
}

export function paraDataUrl(
  tracos: Traco[],
  larguraTela: number,
  alturaTela: number,
  espessuraTela = 2
): string {
  const { largura, altura, pixels } = rasterizar(tracos, larguraTela, alturaTela, ESCALA_PADRAO, espessuraTela)
  // 1 bit: a assinatura e preta no branco, sem meio-tom nenhum a preservar.
  // Em 8 bits o mesmo desenho ocupa oito vezes mais — ver o cabecalho de png.ts.
  return paraDataUrlPng(codificarPngPretoEBranco(largura, altura, pixels))
}

/** O `d` de um `<Path>` do SVG, para o desenho aparecer enquanto o dedo anda. */
export function paraCaminhoSvg(traco: Traco): string {
  if (!traco.length) return ''
  const [primeiro, ...resto] = traco
  return `M ${primeiro!.x} ${primeiro!.y}` + resto.map((p) => ` L ${p.x} ${p.y}`).join('')
}
