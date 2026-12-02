/**
 * Guarda: campo com dica continua sendo um campo.
 *
 * ─── O defeito que originou ───────────────────────────────────────────
 *
 * Em 08/09/2026, no percurso de usabilidade, o cadastro de chip parecia
 * travado: Linha e ICCID mostravam a dica em cinza no lugar onde o valor
 * deveria aparecer, e clicar ali nao dava foco em nada. Medido no navegador,
 * os dois `input` tinham `width: 0` — o valor entrava (por teclado fisico ou
 * colagem) e nao havia onde clicar. O ICCID e o UNICO campo obrigatorio do
 * chip: sem ele, ninguem cadastra chip por esta tela.
 *
 * A causa e a soma de duas coisas certas em separado:
 *
 *   1. `.ios-form-row` e `display: flex` e NAO quebra linha;
 *   2. o input carrega `min-width: 0`, posto de proposito para o `<select>`
 *      nao estourar o modal em Montar Veiculo;
 *   3. a dica e um IRMAO de flex com `width: 100%`.
 *
 * A dica pede a linha inteira, e o campo, autorizado a encolher ate zero,
 * some. Nao ha erro em lugar nenhum — a tela fica com cara de formulario
 * pronto, que e o que faz ninguem reparar.
 *
 * Field-level `ajuda` existia em exatamente DOIS campos no painel inteiro, e
 * os dois eram estes. O recurso "campo com dica" nunca funcionou uma vez.
 *
 * ─── A regra ──────────────────────────────────────────────────────────
 *
 * Quem desenha a linha do formulario tem de deixa-la QUEBRAR quando ha dica,
 * e a dica tem de ocupar a linha de baixo (`flexBasis: '100%'`) em vez de
 * disputar a de cima com o campo.
 *
 * Le o JSX como texto de proposito: nao ha runner de teste no frontend, e o
 * defeito e de layout — o que da para afirmar aqui e que as duas decisoes que
 * o evitam continuam escritas.
 */

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const RAIZ = resolve(import.meta.dirname, '../../..')
const CRUD_PAGE = join(RAIZ, 'frontend', 'src', 'components', 'CrudPage.jsx')

/** O bloco que renderiza a dica, do `field.ajuda &&` ate o fecho do estilo. */
function blocoDaDica(fonte: string): string {
  const i = fonte.indexOf('{field.ajuda && (')
  expect(i, 'CrudPage.jsx nao renderiza mais `field.ajuda` — a guarda ficou sem alvo').toBeGreaterThan(-1)
  const fim = fonte.indexOf('}}', i)
  expect(fim, 'nao achei o fim do estilo da dica').toBeGreaterThan(i)
  return fonte.slice(i, fim)
}

/** A abertura da linha do formulario. */
function blocoDaLinha(fonte: string): string {
  const i = fonte.indexOf('className="ios-form-row"')
  expect(i, 'CrudPage.jsx nao desenha mais `.ios-form-row` — a guarda ficou sem alvo').toBeGreaterThan(-1)
  const ini = fonte.lastIndexOf('<div', i)
  const fim = fonte.indexOf('>', fonte.indexOf('style=', i))
  return fonte.slice(ini, fim > i ? fim : i + 400)
}

describe('a dica do campo nao pode engolir o campo', () => {
  const fonte = readFileSync(CRUD_PAGE, 'utf8')

  // A COLHEITA, antes do resultado: guarda que nao acha o que julga tem o
  // mesmo verde de guarda satisfeita, e isso ja aconteceu quatro vezes aqui.
  it('acha os dois trechos que julga', () => {
    expect(blocoDaDica(fonte).length).toBeGreaterThan(50)
    expect(blocoDaLinha(fonte)).toContain('ios-form-row')
  })

  it('a linha do formulario quebra quando ha dica', () => {
    const linha = blocoDaLinha(fonte)
    expect(
      /flexWrap:\s*'wrap'/.test(linha),
      'sem `flexWrap`, a dica de `width: 100%` expulsa o campo da linha e ele fica com largura zero',
    ).toBe(true)
    expect(
      linha.includes('field.ajuda'),
      'o `flexWrap` tem de ser condicionado a existencia da dica',
    ).toBe(true)
  })

  it('a dica ocupa a linha de baixo, e nao a do campo', () => {
    const dica = blocoDaDica(fonte)
    expect(
      /flexBasis:\s*'100%'/.test(dica),
      'sem `flexBasis: 100%` a dica nao desce de linha; com `width: 100%` sozinho ela disputa a linha do campo',
    ).toBe(true)
  })

  it('a dica nao volta a usar `width: 100%`, que foi a forma do defeito', () => {
    const dica = blocoDaDica(fonte)
    expect(
      /width:\s*'100%'/.test(dica),
      '`width: 100%` num irmao de flex e exatamente o que zerou o ICCID',
    ).toBe(false)
  })
})
