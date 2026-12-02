/**
 * A COLEIRA DA CONTA DUPLICADA.
 *
 * `prisma/documento-ficticio.mjs` repete o calculo do digito verificador que
 * vive em `core/documento.ts`. A duplicacao e deliberada — os seeds rodam com
 * `node`, sem o build do TypeScript, e nao alcancam `src/` —, mas duplicacao
 * sem coleira diverge no primeiro ajuste.
 *
 * Aqui as duas contas se encontram: o gerador produz centenas de documentos e o
 * validador de PRODUCAO tem de aceitar todos. Divergiram, este arquivo reprova.
 *
 * ─── O defeito que isto impede ────────────────────────────────────────
 *
 * Ate 31/08/2026 o seed de demonstracao sorteava tambem os dois ultimos
 * digitos: ~99% dos documentos nao fechavam a conta. Como o seed grava direto
 * pelo Prisma, nada acusava — e no dia em que o cadastro ganhou conferencia, o
 * proprio seed passaria a plantar o defeito que o resto do sistema recusa.
 */

import { describe, it, expect } from 'vitest'
import { cpfComDigitos, cnpjComDigitos } from '../../prisma/documento-ficticio.mjs'
import { documentoValido, tipoDeDocumento } from './documento.js'

/** Bases determinadas, e nao sorteadas: teste que varia nao se investiga. */
function bases(quantos: number, tamanho: number): string[] {
  const saida: string[] = []
  for (let i = 0; i < quantos; i++) {
    saida.push(String(i * 7919 + 100000000).slice(-tamanho).padStart(tamanho, '0'))
  }
  return saida
}

describe('o gerador dos seeds e o validador de producao concordam', () => {
  it('todo CPF gerado fecha a conta', () => {
    const ruins = bases(300, 9)
      .map((b) => cpfComDigitos(b))
      .filter((cpf) => !documentoValido(cpf))

    expect(ruins, `o gerador produziu CPF que o validador recusa: ${ruins.slice(0, 5).join(', ')}`).toEqual([])
  })

  it('todo CNPJ gerado fecha a conta', () => {
    const ruins = bases(300, 12)
      .map((b) => cnpjComDigitos(b))
      .filter((cnpj) => !documentoValido(cnpj))

    expect(ruins, `o gerador produziu CNPJ que o validador recusa: ${ruins.slice(0, 5).join(', ')}`).toEqual([])
  })

  it('o gerado tem o tamanho de CPF e de CNPJ', () => {
    expect(tipoDeDocumento(cpfComDigitos('123456789'))).toBe('cpf')
    expect(tipoDeDocumento(cnpjComDigitos('112223330001'))).toBe('cnpj')
  })

  /**
   * `111111111` produziria `11111111111`, que PASSA na conta do digito
   * verificador e e recusado a parte por ser o placeholder mais comum que
   * existe. O gerador desvia do repetido — senao produziria, de vez em quando,
   * exatamente o documento que o validador nega.
   */
  it('nao produz o documento de digito repetido, que o validador recusa', () => {
    expect(documentoValido(cpfComDigitos('111111111')), 'gerou um CPF todo igual').toBe(true)
    expect(documentoValido(cnpjComDigitos('000000000000')), 'gerou um CNPJ todo igual').toBe(true)
  })

  /**
   * A prova de que o teste ENXERGA: com a conta errada de proposito, ele
   * reprova. Sem isto, "300 documentos aceitos" seria indistinguivel de um
   * validador que aceita qualquer coisa.
   */
  it('o validador reprovaria um gerador com a conta errada', () => {
    const errado = (base: string) => `${base}00`
    const ruins = bases(50, 9).map(errado).filter((cpf) => !documentoValido(cpf))
    expect(ruins.length, 'o validador aceitou CPF de digito inventado').toBeGreaterThan(40)
  })
})
