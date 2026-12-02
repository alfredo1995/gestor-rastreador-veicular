import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import {
  PASSOS_DA_REGUA, NOME_DA_REGUA, DIA_DO_BLOQUEIO, DIA_DO_AVISO_FINAL,
} from './padroes-da-empresa.js'

/**
 * A CADENCIA EXISTE EM DOIS LUGARES, E ELES NAO PODEM DIVERGIR.
 *
 * `prisma/seed-regua.mjs` atende a empresa que JA existe; desde 18/09/2026
 * `padroes-da-empresa.ts` atende a que acabou de ser cadastrada. Juntar os dois
 * num arquivo so foi tentado e desfeito: a guarda de `dunning/regua-padrao.test.ts`
 * le o CODIGO do seed e exige que o prazo do aviso seja interpolado
 * (`${DIAS_ATE_A_SUSPENSAO}`), nunca escrito a mao — mover os textos para JSON
 * desarmaria essa protecao, que nasceu de um aviso real prometendo 5 dias
 * quando a suspensao vinha em 10.
 *
 * Entao as duas copias ficam, e este teste e o preco: divergir os textos faria
 * a empresa nova cobrar com palavras diferentes das da empresa antiga, e
 * ninguem perceberia ate um cliente comparar.
 */
const SEED = path.resolve(process.cwd(), 'prisma/seed-regua.mjs')

type Passo = {
  dias_offset: number
  canal: string
  acao: string
  assunto: string | null
  mensagem: string
}

/** Avalia o literal `PASSOS` do seed, sem executar o resto do arquivo. */
function passosDoSeed(): Passo[] {
  const src = fs.readFileSync(SEED, 'utf8').replace(/\r\n/g, '\n')
  const ini = src.indexOf('const PASSOS = [')
  const fim = src.indexOf('\n]\n', ini)
  expect(ini, 'nao achei o bloco PASSOS no seed').toBeGreaterThan(-1)
  expect(fim, 'nao achei o fim do bloco PASSOS').toBeGreaterThan(ini)

  const corpo = src.slice(ini + 'const PASSOS = ['.length, fim)
  const montar = new Function(
    'DIA_DO_BLOQUEIO', 'DIA_DO_AVISO_FINAL', 'DIAS_ATE_A_SUSPENSAO',
    `return [${corpo}]`
  ) as (b: number, a: number, d: number) => Passo[]

  return montar(DIA_DO_BLOQUEIO, DIA_DO_AVISO_FINAL, DIA_DO_BLOQUEIO - DIA_DO_AVISO_FINAL)
}

describe('padroes da empresa nova', () => {
  it('a cadencia e a MESMA do seed, passo a passo', () => {
    const doSeed = passosDoSeed()

    expect(PASSOS_DA_REGUA.length, 'o seed e o cadastro tem quantidades diferentes de passos')
      .toBe(doSeed.length)

    for (const [i, esperado] of doSeed.entries()) {
      const nosso = PASSOS_DA_REGUA[i]
      const onde = `passo ${i + 1} (D${esperado.dias_offset >= 0 ? '+' : ''}${esperado.dias_offset})`

      expect(nosso?.dias_offset, `${onde}: offset diferente`).toBe(esperado.dias_offset)
      expect(nosso?.canal, `${onde}: canal diferente`).toBe(esperado.canal)
      expect(nosso?.acao, `${onde}: acao diferente`).toBe(esperado.acao)
      expect(nosso?.assunto ?? null, `${onde}: assunto diferente`).toBe(esperado.assunto ?? null)
      expect(nosso?.mensagem, `${onde}: o TEXTO divergiu do seed`).toBe(esperado.mensagem)
    }
  })

  it('o nome da regua e o mesmo, senao o seed criaria uma segunda', () => {
    const src = fs.readFileSync(SEED, 'utf8')
    // O seed so toca a regua com ESTE nome. Se o cadastro usar outro, rodar o
    // seed depois criaria uma regua paralela na mesma empresa.
    expect(src, 'o seed deixou de usar o nome que o cadastro grava')
      .toContain(`const NOME_DA_REGUA = '${NOME_DA_REGUA}'`)
  })

  it('o prazo avisado continua derivado do dia do bloqueio', () => {
    const aviso = PASSOS_DA_REGUA.find((p) => p.dias_offset === DIA_DO_AVISO_FINAL)
    const dias = DIA_DO_BLOQUEIO - DIA_DO_AVISO_FINAL

    expect(dias, 'o aviso final teria de vir ANTES do bloqueio').toBeGreaterThan(0)
    expect(aviso?.mensagem, 'o aviso final sumiu ou parou de dizer o prazo')
      .toContain(`suspenso em ${dias} dias`)
  })
})
