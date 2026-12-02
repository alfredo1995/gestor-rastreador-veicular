/**
 * A guarda do traco desenhado.
 *
 * Ela protege uma rota PUBLICA que grava num contrato, e o que passa por aqui
 * tem dois destinos: o `src` de uma `<img>` na via do cliente e o `doc.image()`
 * do pdfkit. Por isso os casos abaixo sao quase todos de RECUSA — a guarda so
 * vale pelo que ela barra, e um teste que apenas prova "aceita PNG" ficaria
 * verde com a funcao inteira trocada por `return valor`.
 *
 * Cada recusa aqui e um caminho de ataque ou um defeito silencioso:
 * SVG e script na origem do painel; base64 sujo e imagem corrompida gravada
 * sem erro (o `Buffer.from` do Node DESCARTA byte invalido em silencio); rotulo
 * PNG sobre bytes de outra coisa e excecao dentro da geracao de um documento
 * ja assinado.
 */

import { describe, it, expect } from 'vitest'
import { assinaturaDesenhada, pngDaAssinatura, LIMITE_DE_CARACTERES } from './assinatura-desenhada.js'

/** PNG 1x1 de verdade — bytes magicos, IHDR, IDAT e IEND. */
const PNG_1X1 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const PNG = `data:image/png;base64,${PNG_1X1}`

describe('assinaturaDesenhada', () => {
  it('aceita um PNG de verdade e devolve a data URL', () => {
    expect(assinaturaDesenhada(PNG)).toBe(PNG)
  })

  it('trata ausencia como ausencia, e nao como erro', () => {
    // A rota aceita assinatura sem traco de proposito: quem usa leitor de tela
    // ou um navegador em que o canvas nao responde precisa ter como assinar.
    expect(assinaturaDesenhada(undefined)).toBeNull()
    expect(assinaturaDesenhada(null)).toBeNull()
    expect(assinaturaDesenhada('')).toBeNull()
  })

  it('RECUSA SVG, que e o formato que carrega script', () => {
    // O ataque: `<svg><script>` roda na origem do painel toda vez que alguem
    // abre o contrato. E o unico formato de imagem que executa codigo.
    const svg = 'data:image/svg+xml;base64,' + Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
    ).toString('base64')
    expect(() => assinaturaDesenhada(svg)).toThrow()
  })

  it('RECUSA data URL que nao e imagem', () => {
    expect(() => assinaturaDesenhada('data:text/html;base64,PGgxPm9pPC9oMT4=')).toThrow()
    expect(() => assinaturaDesenhada('javascript:alert(1)')).toThrow()
    expect(() => assinaturaDesenhada('https://exemplo.com/assinatura.png')).toThrow()
  })

  it('RECUSA JPEG, mesmo sendo imagem de verdade', () => {
    // Nao e implicancia com formato: um tipo so e o que mantem esta conferencia
    // simples o bastante para continuar certa. O canvas da pagina exporta PNG.
    expect(() => assinaturaDesenhada('data:image/jpeg;base64,' + PNG_1X1)).toThrow()
  })

  it('RECUSA base64 sujo, que o Node aceitaria calado', () => {
    const sujo = `data:image/png;base64,${PNG_1X1.slice(0, 20)}!!!${PNG_1X1.slice(23)}`
    expect(() => assinaturaDesenhada(sujo)).toThrow()

    // A prova de que a guarda e necessaria: sem ela, isto grava uma imagem
    // corrompida sem erro nenhum.
    expect(Buffer.from(sujo.slice('data:image/png;base64,'.length), 'base64').length)
      .toBeGreaterThan(0)
  })

  it('RECUSA bytes que nao sao PNG, mesmo rotulados como PNG', () => {
    // O rotulo e texto escrito pelo cliente. Sem a conferencia dos bytes
    // magicos, isto so explodiria depois, dentro do pdfkit, ao gerar o PDF de
    // um contrato que ja foi assinado e ja foi para o cliente.
    const zip = 'data:image/png;base64,' + Buffer.from('PKqualquer coisa').toString('base64')
    expect(() => assinaturaDesenhada(zip)).toThrow()
  })

  it('RECUSA imagem acima do teto', () => {
    // A rota e publica: sem teto, quem tem o token do link escolhe quantos
    // megabytes empurrar para dentro da tabela.
    const gigante = `data:image/png;base64,${'A'.repeat(LIMITE_DE_CARACTERES)}`
    expect(() => assinaturaDesenhada(gigante)).toThrow()
  })

  it('RECUSA o que nao e texto', () => {
    expect(() => assinaturaDesenhada(42)).toThrow()
    expect(() => assinaturaDesenhada({ png: PNG })).toThrow()
  })
})

describe('pngDaAssinatura', () => {
  it('devolve os bytes do PNG para o pdfkit desenhar', () => {
    const bytes = pngDaAssinatura(PNG)
    expect(bytes).not.toBeNull()
    expect(bytes!.subarray(1, 4).toString('latin1')).toBe('PNG')
  })

  it('devolve null em vez de lancar, para o PDF nunca deixar de sair', () => {
    // O documento e de um contrato ASSINADO, e a prova (nome, CPF, data, IP)
    // esta nas linhas do aceite. Recusar o contrato inteiro por causa de uma
    // imagem quebrada seria trocar defeito visual por documento indisponivel.
    expect(pngDaAssinatura(null)).toBeNull()
    expect(pngDaAssinatura('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=')).toBeNull()
    expect(pngDaAssinatura('data:image/png;base64,bm9wZQ==')).toBeNull()
  })
})
