import { describe, it, expect } from 'vitest'
import { gerarCodigoIndicacao, pareceCodigoDeIndicacao } from './referral-code.js'

/**
 * O codigo de indicacao e o identificador de uma rota PUBLICA
 * (/portal/indique/:code). Acertar um codigo revela nome do cliente e da
 * empresa, e permite registrar indicacoes em nome dele — entao a
 * imprevisibilidade E o controle de acesso.
 *
 * Ate esta mudanca o codigo nao era gerado por lugar nenhum do sistema.
 */

describe('codigo de indicacao', () => {
  it('tem prefixo e comprimento estaveis', () => {
    const c = gerarCodigoIndicacao()
    expect(c).toMatch(/^IND/)
    expect(c).toHaveLength(11) // IND + 8
  })

  it('cabe na coluna varchar(20)', () => {
    expect(gerarCodigoIndicacao().length).toBeLessThanOrEqual(20)
  })

  it('evita caracteres que se confundem ao ler ou digitar', () => {
    // O codigo e ditado por telefone e impresso em material de divulgacao.
    // Só a parte aleatoria: o prefixo "IND" tem um I de proposito.
    const amostra = Array.from({ length: 300 }, () => gerarCodigoIndicacao().slice(3)).join('')
    for (const proibido of ['0', 'O', '1', 'I', 'L', '5', 'S']) {
      expect(amostra, `nao pode conter ${proibido}`).not.toContain(proibido)
    }
  })

  it('nao e sequencial nem repete em 500 geracoes', () => {
    // O ponto central: com codigos sequenciais, varrer a base e trivial e o
    // rate limit por IP so atrasa o ataque.
    const codigos = Array.from({ length: 500 }, gerarCodigoIndicacao)
    expect(new Set(codigos).size).toBe(500)
  })

  it('distribui os caracteres — nao viciado em poucos valores', () => {
    const amostra = Array.from({ length: 500 }, gerarCodigoIndicacao)
      .map((c) => c.slice(3))
      .join('')
    const distintos = new Set(amostra).size
    // Alfabeto tem 29 simbolos; com 4000 sorteios espera-se ver quase todos.
    expect(distintos).toBeGreaterThan(20)
  })

  it('reconhece o proprio formato e recusa os demais', () => {
    expect(pareceCodigoDeIndicacao(gerarCodigoIndicacao())).toBe(true)
    expect(pareceCodigoDeIndicacao('IND0001')).toBe(false)      // formato antigo, sequencial
    expect(pareceCodigoDeIndicacao('ABC12345678')).toBe(false)  // sem o prefixo
    expect(pareceCodigoDeIndicacao('')).toBe(false)
    expect(pareceCodigoDeIndicacao('IND' + 'O'.repeat(8))).toBe(false) // caractere fora do alfabeto
  })

  it('aceita o codigo em minusculas e com espacos (o cliente digita)', () => {
    const c = gerarCodigoIndicacao()
    expect(pareceCodigoDeIndicacao(`  ${c.toLowerCase()}  `)).toBe(true)
  })
})
