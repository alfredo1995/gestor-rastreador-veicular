/**
 * Guarda: a tela de contratos nao mantem catalogo proprio de variaveis.
 *
 * ─── O defeito que originou ───────────────────────────────────────────
 *
 * Havia duas listas de variaveis de contrato, e elas nao se conheciam:
 *
 *   backend  `variaveisDaEmpresa` (derivada do catalogo) + os literais da
 *            geracao — mais de 100 chaves
 *   painel   `templateVars` e `sampleData`, escritas a mao em `Contracts.jsx`
 *            — 21 chaves, congeladas
 *
 * A do backend cresceu na v6.3.0, quando o Cadastro da Empresa virou fonte
 * unica e as variaveis de empresa passaram de DUAS (nome e CNPJ) para dezenas.
 * A do painel ficou parada nas duas.
 *
 * O estrago, medido em 10/09/2026 abrindo a tela `Analisar` sobre o contrato
 * PADRAO do proprio sistema: **13 variaveis acusadas como "invalidas"** —
 * `{multa_atraso}`, `{juros_atraso}`, `{foro}`, `{empresa_endereco}`,
 * `{dia_vencimento}`, `{encarregado_nome}` e companhia. Todas entregues
 * normalmente pela geracao.
 *
 * E nao era um alarme falso, eram tres, porque a mesma lista alimentava tres
 * coisas:
 *
 *   Analisar     dizia que o contrato certo estava errado
 *   Visualizar   mostrava `{multa_atraso}` cru, como se fosse sair assim no
 *                documento assinado
 *   Painel       nao oferecia as variaveis de empresa para inserir — quem
 *                quisesse uma delas tinha de saber que existe, digitar a mao,
 *                e entao levar "invalida" de volta
 *
 * As duas primeiras sao piores que ruido: mandam a pessoa "consertar" um
 * documento que estava certo, e o proximo passo natural e apagar a clausula
 * de multa do contrato.
 *
 * ─── O que esta guarda afirma, e por que assim ────────────────────────
 *
 * Nao basta existir a rota: o defeito volta no dia em que alguem acrescentar
 * "so mais uma listinha" no painel para nao depender da rede. Entao ela
 * afirma as duas metades:
 *
 *   1. o painel PEDE a lista ao servidor;
 *   2. o painel NAO declara catalogo proprio no escopo de modulo.
 *
 * O escopo importa: dentro do componente, `text.includes('{cliente_nome}')` e
 * legitimo — sao conferencias pontuais de variaveis importantes, e nao um
 * catalogo. O que nao pode voltar e a lista de nivel de modulo, que foi
 * exatamente a forma das duas que sairam.
 */
import { describe, it, expect } from 'vitest'
import { codigoDe } from '../test-support/sem-comentarios.js'

const TELA = '../frontend/src/pages/Contracts.jsx'
const ROTAS = 'src/modules/contracts/contracts.routes.ts'

/** O que vem antes de `export default function` — o escopo de modulo. */
function escopoDeModulo(codigo: string): string {
  const i = codigo.indexOf('export default function')
  expect(i, 'nao achei o componente em Contracts.jsx — a guarda perdeu o alvo').toBeGreaterThan(0)
  return codigo.slice(0, i)
}

describe('variaveis do contrato: uma lista so', () => {
  it('o painel pede a lista de variaveis ao servidor', () => {
    const tela = codigoDe(TELA)
    expect(
      /api\.get\(\s*['"`]\/contracts\/variaveis/.test(tela),
      'Contracts.jsx nao chama GET /contracts/variaveis. Sem isso a tela volta ' +
        'a opinar sobre validade com uma lista que ela mesma mantem.'
    ).toBe(true)
  })

  it('o painel nao declara catalogo proprio de variaveis', () => {
    const topo = escopoDeModulo(codigoDe(TELA))
    const literais = [...new Set([...topo.matchAll(/['"`]\{(\w+)\}['"`]/g)].map((m) => m[1]))]

    expect(
      literais,
      'Variavel de contrato escrita a mao no escopo de modulo de Contracts.jsx.\n' +
        'Foi exatamente essa forma que congelou em 21 chaves enquanto a geracao\n' +
        'passava de 100, e fez o Analisar acusar o contrato padrao do sistema.\n' +
        'A lista vem de GET /contracts/variaveis:\n  ' + literais.join('\n  ')
    ).toEqual([])
  })

  it('a rota de variaveis vem ANTES de /contracts/:id', () => {
    const rotas = codigoDe(ROTAS)
    const variaveis = rotas.indexOf("'/contracts/variaveis'")
    const porId = rotas.indexOf("'/contracts/:id'")

    expect(variaveis, 'a rota GET /contracts/variaveis sumiu').toBeGreaterThan(0)
    expect(porId, 'nao achei /contracts/:id — a guarda perdeu o alvo').toBeGreaterThan(0)
    expect(
      variaveis < porId,
      'GET /contracts/variaveis foi registrada depois de /contracts/:id. O Express ' +
        'casa a primeira que bate, entao "variaveis" viraria um id e a tela receberia ' +
        '"Modelo nao encontrado" — o defeito que a v6.8.29 ja pagou uma vez.'
    ).toBe(true)
  })

  it('a geracao monta as variaveis pelo catalogo, e nao por literais', () => {
    const rotas = codigoDe(ROTAS)

    expect(
      /valoresDoDocumento\(/.test(rotas),
      'a geracao deixou de usar `valoresDoDocumento`. Enquanto ela montar as ' +
        'variaveis com literais proprios, a tela nao tem como saber quais existem.'
    ).toBe(true)

    // Literal `'{chave}':` no arquivo da geracao e o retorno do defeito: uma
    // variavel que o documento entrega e a tela nao lista.
    const literais = [...new Set([...rotas.matchAll(/['"`]\{(\w+)\}['"`]\s*:/g)].map((m) => m[1]))]
    expect(
      literais,
      'Variavel montada a mao em contracts.routes.ts. Ela entra no contrato e NAO\n' +
        'aparece no painel, que e a metade backend do defeito de 10/09/2026.\n' +
        'Declare em contracts.variaveis.ts:\n  ' + literais.join('\n  ')
    ).toEqual([])
  })

  /**
   * A colheita, antes do resultado — a licao do byte 0x08.
   *
   * As duas afirmacoes acima sao do tipo "nao encontrei nada". Guarda que le o
   * arquivo errado, ou cujo regex nao casa com nada, produz o MESMO verde de
   * guarda satisfeita. Isto prova que os extratores enxergam.
   */
  it('os extratores enxergam de verdade', () => {
    const tela = codigoDe(TELA)
    expect(tela.length, 'nao li Contracts.jsx').toBeGreaterThan(5000)
    expect(escopoDeModulo(tela).length, 'escopo de modulo vazio').toBeGreaterThan(200)

    // O componente CONTINUA citando variaveis pontuais, e isso e legitimo —
    // se este numero for zero, o extrator nao esta achando nada e a guarda de
    // cima estaria passando por cegueira.
    const noComponente = [...tela.matchAll(/['"`]\{(\w+)\}['"`]/g)].length
    expect(noComponente, 'nao achei nenhuma variavel citada na tela').toBeGreaterThan(3)

    // E o mesmo padrao acha literais de verdade quando eles existem.
    const plantado = [...new Set([...`const x = [{ key: '{multa_atraso}' }]`
      .matchAll(/['"`]\{(\w+)\}['"`]/g)].map((m) => m[1]))]
    expect(plantado, 'o padrao nao casa com uma lista escrita a mao').toEqual(['multa_atraso'])

    const rotas = codigoDe(ROTAS)
    expect(rotas.length, 'nao li contracts.routes.ts').toBeGreaterThan(5000)
  })
})
