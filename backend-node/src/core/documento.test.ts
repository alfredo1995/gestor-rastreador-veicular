import { describe, it, expect } from 'vitest'
import {
  apenasDigitos,
  documentoValido,
  motivoDeDocumentoInvalido,
  motivoQueOGatewayRecusa,
  tipoDeDocumento,
} from './documento.js'

/**
 * OS DOCUMENTOS DESTE ARQUIVO SAO OS DE PRODUCAO.
 *
 * `28643674880` e `07795190000101` sao os dois que impediram a cobranca em
 * 31/08/2026 — clientes 64 e 41 da empresa 2. Inventar um invalido aqui provaria
 * a aritmetica; usar os reais prova que a aritmetica reconhece **o caso que
 * aconteceu**, que e o motivo de este arquivo existir.
 */
const CPF_DE_PRODUCAO_QUE_NAO_FECHA = '28643674880'
const CNPJ_DE_PRODUCAO_QUE_NAO_FECHA = '07795190000101'

describe('CPF e CNPJ', () => {
  it('reconhece os dois documentos reais que travaram a cobranca', () => {
    expect(documentoValido(CPF_DE_PRODUCAO_QUE_NAO_FECHA)).toBe(false)
    expect(documentoValido(CNPJ_DE_PRODUCAO_QUE_NAO_FECHA)).toBe(false)
    expect(motivoDeDocumentoInvalido(CPF_DE_PRODUCAO_QUE_NAO_FECHA)).toMatch(/CPF/)
    expect(motivoDeDocumentoInvalido(CNPJ_DE_PRODUCAO_QUE_NAO_FECHA)).toMatch(/CNPJ/)
  })

  it('aceita documento que fecha a conta, com ou sem pontuacao', () => {
    // Gerados pela propria regra de digito verificador, e conferidos a mao.
    for (const cpf of ['529.982.247-25', '52998224725', '111.444.777-35']) {
      expect(documentoValido(cpf), `recusou o CPF valido ${cpf}`).toBe(true)
    }
    for (const cnpj of ['11.222.333/0001-81', '11222333000181']) {
      expect(documentoValido(cnpj), `recusou o CNPJ valido ${cnpj}`).toBe(true)
    }
  })

  /**
   * `11111111111` PASSA na conta do digito verificador — e e o que alguem
   * digita para vencer um campo obrigatorio sem ter o documento. Sem a recusa
   * explicita, o validador aprovaria o placeholder mais comum que existe, e o
   * gateway recusaria depois assim mesmo.
   */
  it('recusa documento de digito repetido, que a conta aprovaria', () => {
    for (const d of ['00000000000', '11111111111', '99999999999', '11111111111111']) {
      expect(documentoValido(d), `aceitou o repetido ${d}`).toBe(false)
    }
  })

  it('recusa tamanho que nao e de CPF nem de CNPJ, dizendo quantos digitos vieram', () => {
    const motivo = motivoDeDocumentoInvalido('12345')
    expect(motivo).toContain('5')
    expect(motivo).toMatch(/11|14/)
  })

  it('tipoDeDocumento separa CPF de CNPJ pelo tamanho', () => {
    expect(tipoDeDocumento('529.982.247-25')).toBe('cpf')
    expect(tipoDeDocumento('11.222.333/0001-81')).toBe('cnpj')
    expect(tipoDeDocumento('123')).toBe(null)
    expect(tipoDeDocumento(null)).toBe(null)
  })

  it('apenasDigitos derruba a pontuacao', () => {
    expect(apenasDigitos('529.982.247-25')).toBe('52998224725')
    expect(apenasDigitos(null)).toBe('')
    expect(apenasDigitos(undefined)).toBe('')
  })
})

/**
 * A DIFERENCA ENTRE AS DUAS PERGUNTAS.
 *
 * Este bloco e o que impede alguem "simplificar" as duas funcoes numa so. As
 * duas discordam em um caso — o campo VAZIO — e as duas estao certas:
 *
 *   cadastro  aceita vazio, porque seis dos oito clientes reais estao assim e
 *             a sincronizacao traz cliente sem documento da plataforma
 *   gateway   recusa vazio, porque exige o documento para criar o pagador
 */
describe('cadastro e gateway discordam sobre o campo vazio, e os dois estao certos', () => {
  it('o cadastro aceita vazio, nulo e indefinido', () => {
    for (const v of ['', '   ', null, undefined, '---']) {
      expect(motivoDeDocumentoInvalido(v), `cadastro recusou ${JSON.stringify(v)}`).toBe(null)
    }
  })

  it('o gateway recusa vazio, e o motivo diz que e ausencia', () => {
    for (const v of ['', null, undefined]) {
      const motivo = motivoQueOGatewayRecusa(v)
      expect(motivo, `gateway aceitou ${JSON.stringify(v)}`).not.toBe(null)
      expect(motivo).toMatch(/sem CPF\/CNPJ/i)
    }
  })

  it('nos demais casos as duas concordam', () => {
    for (const v of [CPF_DE_PRODUCAO_QUE_NAO_FECHA, CNPJ_DE_PRODUCAO_QUE_NAO_FECHA, '12345', '529.982.247-25']) {
      expect(motivoQueOGatewayRecusa(v), `divergiram em ${v}`).toBe(motivoDeDocumentoInvalido(v))
    }
  })
})
