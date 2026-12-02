import { describe, it, expect } from 'vitest'
import { montarCsv, nomeDoArquivo } from '../../../frontend/src/utils/planilha.js'

/**
 * A PLANILHA QUE O PAINEL EXPORTA.
 *
 * ─── Por que um teste do backend cobre codigo do frontend ─────────────
 *
 * Porque e aqui que ha suite e CI, e porque o que este arquivo protege nao e
 * cosmetico: e **injecao de formula**. Celula que comeca com `=`, `+`, `-` ou
 * `@` e EXECUTADA pelo Excel ao abrir o arquivo. Um cliente cadastrado como
 * `=HYPERLINK("http://sitemalicioso","Clique")` viraria um link clicavel na
 * planilha de quem exportasse — e quem exporta costuma ser quem tem acesso a
 * tudo. Mesma decisao ja tomada em `assinatura-do-app.test.ts`.
 *
 * O resto e o que faz o Excel em portugues abrir o arquivo direito. Sao quatro
 * detalhes, e errar qualquer um produz uma planilha que "abre" e esta errada —
 * que e pior do que uma que nao abre.
 */

const COLUNAS = [
  { chave: 'nome', rotulo: 'Nome' },
  { chave: 'valor', rotulo: 'Valor' },
]

const linhaDe = (csv: string, i: number) => csv.split('\r\n')[i] ?? ''

describe('injecao de formula', () => {
  it('neutraliza os quatro caracteres que o Excel executa', () => {
    for (const perigoso of ['=1+1', '+1', '-1', '@SUM(A1)']) {
      const csv = montarCsv(COLUNAS, [{ nome: perigoso, valor: 1 }])
      // O apostrofo na frente faz o Excel tratar como TEXTO. Sem ele, abrir a
      // planilha executa a formula.
      expect(linhaDe(csv, 1), perigoso).toContain(`"'${perigoso}"`)
    }
  })

  it('neutraliza o classico HYPERLINK, que e o caso real do ataque', () => {
    const ataque = '=HYPERLINK("http://exemplo.invalido","Clique")'
    const csv = montarCsv(COLUNAS, [{ nome: ataque, valor: 0 }])
    expect(linhaDe(csv, 1)).toContain("\"'=HYPERLINK")
  })

  it('nao estraga texto que apenas CONTEM os caracteres', () => {
    // `A-1` e `x=y` sao dados legitimos; so o INICIO da celula e executavel.
    const csv = montarCsv(COLUNAS, [{ nome: 'APN A-1 x=y', valor: 0 }])
    expect(linhaDe(csv, 1)).toContain('"APN A-1 x=y"')
    expect(linhaDe(csv, 1)).not.toContain("'APN")
  })
})

describe('o Excel em portugues abre o arquivo direito', () => {
  it('comeca com BOM UTF-8, senao os acentos viram lixo', () => {
    // Sem BOM, "João" vira "JoÃ£o" em TODA a coluna de nomes.
    const csv = montarCsv(COLUNAS, [{ nome: 'João Conceição', valor: 1 }])
    expect(csv.charCodeAt(0)).toBe(0xfeff)
    expect(csv).toContain('João Conceição')
  })

  it('separa por ponto e virgula, e nao por virgula', () => {
    // A virgula e o separador DECIMAL no Excel pt-BR: com `,` entre colunas,
    // um valor como 1234,56 quebra a linha em duas celulas.
    const csv = montarCsv(COLUNAS, [{ nome: 'ACME', valor: 1234.56 }])
    expect(linhaDe(csv, 0)).toBe('﻿"Nome";"Valor"')
    expect(linhaDe(csv, 1)).toBe('"ACME";1234,56')
  })

  it('numero sai com virgula decimal, para o Excel conseguir somar', () => {
    const csv = montarCsv([{ chave: 'v', rotulo: 'V' }], [{ v: 39.9 }, { v: 100 }])
    expect(linhaDe(csv, 1)).toBe('39,9')
    expect(linhaDe(csv, 2)).toBe('100')
  })

  it('quebra de linha e CRLF', () => {
    const csv = montarCsv(COLUNAS, [{ nome: 'a', valor: 1 }])
    expect(csv).toContain('\r\n')
  })
})

describe('campos que quebrariam o arquivo', () => {
  it('aspas dentro do texto sao dobradas', () => {
    const csv = montarCsv([{ chave: 'n', rotulo: 'N' }], [{ n: 'Posto "Sao Jorge"' }])
    expect(linhaDe(csv, 1)).toBe('"Posto ""Sao Jorge"""')
  })

  it('ponto e virgula dentro do texto nao vira coluna nova', () => {
    const csv = montarCsv([{ chave: 'n', rotulo: 'N' }], [{ n: 'Rua A; 100' }])
    expect(linhaDe(csv, 1)).toBe('"Rua A; 100"')
  })

  it('quebra de linha dentro do texto fica dentro da celula', () => {
    // O `\n` de dentro NAO separa registro: o separador de linha do arquivo e
    // `\r\n`, e a celula inteira esta entre aspas. E o que permite exportar
    // observacao de varias linhas sem estourar a planilha.
    const csv = montarCsv([{ chave: 'n', rotulo: 'N' }], [{ n: 'linha1\nlinha2' }])
    expect(csv.split('\r\n').length).toBe(2)
    expect(linhaDe(csv, 1)).toBe('"linha1\nlinha2"')
  })

  it('nulo e indefinido saem vazios, e nao como a palavra "null"', () => {
    const csv = montarCsv(COLUNAS, [{ nome: null, valor: undefined }])
    expect(linhaDe(csv, 1)).toBe(';')
  })

  it('booleano sai legivel, e nao como true/false', () => {
    const csv = montarCsv([{ chave: 'b', rotulo: 'B' }], [{ b: true }, { b: false }])
    expect(linhaDe(csv, 1)).toBe('"sim"')
    expect(linhaDe(csv, 2)).toBe('"não"')
  })
})

describe('nome do arquivo', () => {
  it('leva a data, senao a pasta de downloads acumula "(1)" sem dizer qual e qual', () => {
    const nome = nomeDoArquivo('Ordens de Serviço')
    expect(nome).toMatch(/^ordens-de-servi-o-\d{4}-\d{2}-\d{2}\.csv$/)
  })

  it('nao deixa caractere que o sistema de arquivos recusa', () => {
    expect(nomeDoArquivo('Faturas / 2026')).not.toMatch(/[/\\:*?"<>|]/)
  })
})
