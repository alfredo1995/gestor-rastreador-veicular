import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { MINIMO_DE_CARACTERES } from '../core/senha.js'
import { semComentarios } from '../test-support/sem-comentarios.js'

/**
 * A TELA NAO PODE PROMETER UM MINIMO DE SENHA DIFERENTE DO QUE A API EXIGE.
 *
 * O campo de senha do cadastro de Nova Empresa dizia "Min. 6 caracteres". A
 * API recusa abaixo de 12 desde 08/09/2026 (v6.8.44), quando o minimo do
 * `seed-base.mjs` — que ja era 12 para producao — finalmente alcancou a rota.
 *
 * O texto da tela ficou para tras. Quem digitasse seis caracteres levava uma
 * recusa por uma regra que a tela acabara de dizer que nao existia, e o
 * caminho de volta e adivinhar quanto e "o suficiente".
 *
 * ─── Por que uma guarda, e nao so corrigir o numero ───────────────────
 *
 * Porque sao duas copias que ninguem confronta: o painel nao consegue importar
 * de `backend-node/`, entao o numero e escrito a mao dos dois lados. Foi assim
 * que divergiu, e corrigir sem amarrar deixaria a proxima mudanca de politica
 * repetir exatamente isto.
 *
 * O mesmo motivo de `guarda-entre-duas-copias`: o que pega a divergencia e um
 * terceiro ponto que leia os DOIS.
 *
 * ─── Desde 01/10/2026 o minimo e ZERO, e a guarda continua valendo ────
 *
 * O dono mandou retirar a exigencia de comprimento. A pergunta desta guarda
 * NAO era "o minimo e 12?" — era "a tela promete o que a API cobra?", e ela
 * continua sendo a mesma com o minimo em zero: agora a tela nao pode prometer
 * minimo NENHUM. Prometer "minimo de 0 caracteres" seria a mesma divergencia
 * com outra cara.
 *
 * Por isso a guarda nao foi afrouxada nem apagada junto com a regra: ela cobre
 * os dois estados, e volta a cobrar o numero no dia em que o minimo voltar.
 */

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const TELA = path.resolve(AQUI, '../../../frontend/src/pages/Tenants.jsx')

describe('minimo da senha: a tela diz o que a API cobra', () => {
  const codigo = fs.readFileSync(TELA, 'utf8')

  /**
   * O COMENTARIO QUE EXPLICA O DEFEITO NAO PODE SER ACUSADO COMO O DEFEITO.
   *
   * A primeira versao desta guarda reprovou o proprio cabecalho de
   * `Tenants.jsx`, que CITA "Min. 6 caracteres" para preservar o motivo. Guarda
   * que acusa a documentacao vira guarda desligada por barulho — foi a licao da
   * v6.8.49, e `semComentarios` existe desde a v6.8.13 exatamente para isto
   * (ela normaliza o fim de linha antes de qualquer regex, porque este
   * repositorio e CRLF e `/\/\/.*$/` nao casa em linha terminada em `
`).
   */
  const vivo = semComentarios(codigo)

  it('a guarda enxerga os dois lados', () => {
    // Arquivo lido pela metade, ou constante sumida, dariam o mesmo verde de
    // guarda satisfeita.
    //
    // Ate 01/10/2026 a ancora aqui era `MINIMO_DE_CARACTERES > 0`, e ela
    // deixou de servir no dia em que zero virou um valor legitimo: a ancora
    // tem que provar que a constante CHEGOU, nao que ela tem certo valor —
    // senao a guarda reprova a decisao em vez da divergencia.
    expect(codigo.length).toBeGreaterThan(1000)
    expect(typeof MINIMO_DE_CARACTERES, 'a constante da API nao chegou aqui').toBe('number')
    expect(Number.isInteger(MINIMO_DE_CARACTERES)).toBe(true)
    expect(codigo, 'MINIMO_DA_SENHA sumiu de Tenants.jsx').toMatch(/const MINIMO_DA_SENHA = \d+/)
  })

  it('o numero da tela e o mesmo da regra', () => {
    const m = codigo.match(/const MINIMO_DA_SENHA = (\d+)/)
    expect(
      Number(m![1]),
      `A tela promete ${m![1]} caracteres e a API recusa abaixo de ` +
      `${MINIMO_DE_CARACTERES}. Quem digitar entre os dois leva uma recusa por ` +
      'uma regra que a tela disse que nao existia. Acerte MINIMO_DA_SENHA em ' +
      'frontend/src/pages/Tenants.jsx.'
    ).toBe(MINIMO_DE_CARACTERES)
  })

  it('nenhum texto solto volta a prometer outro minimo', () => {
    // O placeholder antigo era literal ("Min. 6 caracteres"). Interpolar a
    // constante resolve hoje; esta afirmacao impede que alguem volte a
    // escrever o numero na mao ao lado dela.
    expect(vivo.length, 'sobrou codigo depois de tirar os comentarios').toBeGreaterThan(500)
    const soltos = [...vivo.matchAll(/[Mm][ií]n[.imo]*\s*(?:de\s*)?(\d+)\s*caracteres/g)]
      .map((m) => m[0])
    expect(
      soltos,
      'Minimo de senha escrito a mao na tela. Use `${MINIMO_DA_SENHA}`, que e ' +
      'o unico numero que esta guarda consegue comparar com a regra. ' + soltos.join(' | ')
    ).toEqual([])
  })

  it('sem minimo na API, a tela nao promete minimo nenhum', () => {
    // Interpolar `${MINIMO_DA_SENHA}` no placeholder resolvia enquanto o
    // numero era 12 e passou a MENTIR em zero: "minimo de 0 caracteres" e
    // uma promessa pior que o silencio. A tela precisa decidir se escreve a
    // dica, e nao so qual numero coloca dentro dela.
    if (MINIMO_DE_CARACTERES > 0) return

    expect(
      vivo,
      'A tela precisa de uma dica CONDICIONAL (algo como ' +
      '`MINIMO_DA_SENHA > 0 ? ... : vazio`) para parar de prometer comprimento ' +
      'quando a API nao cobra nenhum.'
    ).toMatch(/MINIMO_DA_SENHA\s*>\s*0\s*\?/)

    const promessas = [...vivo.matchAll(/placeholder=\{`[^`]*(?:[Mm][ií]n|[Cc]aracteres)[^`]*`\}/g)]
      .map((m) => m[0])
      .filter((t) => !t.includes('DICA_DE_SENHA'))
    expect(
      promessas,
      'Placeholder de senha prometendo comprimento com o minimo em zero: ' + promessas.join(' | ')
    ).toEqual([])
  })
})
