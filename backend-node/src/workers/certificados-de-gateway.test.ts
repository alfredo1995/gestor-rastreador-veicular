import { describe, it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { validadeDoCertificado, diasAte, DIAS_DE_AVISO } from './certificados-de-gateway.js'

/**
 * O CERTIFICADO QUE VENCE SOZINHO.
 *
 * O do Banco Inter vale 1 ANO e nao renova no lugar: vencido, exige gerar uma
 * aplicacao NOVA no Internet Banking. A cobranca para de funcionar num dia
 * futuro **sem ninguem ter mexido em nada** — a pior forma de defeito
 * catalogada neste projeto, porque a investigacao comeca procurando o que
 * mudou quando nada mudou.
 *
 * Pior: certificado vencido nao da erro de credencial. Falha no handshake TLS
 * e aparece como "socket hang up".
 *
 * Estes testes provam que o vigia sabe LER o prazo. A consulta ao banco e
 * exercitada pelo teste do vigia; aqui o que importa e a leitura do PEM, que e
 * onde um engano passaria despercebido.
 */

/** Gera um certificado auto-assinado de verdade, com validade escolhida. */
function certificadoDe(dias: number): string | null {
  try {
    return execFileSync(
      'openssl',
      ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', '/dev/null',
        '-days', String(dias), '-subj', '/CN=teste-rastor'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
    )
  } catch {
    // Sem openssl no ambiente: os testes que dependem dele sao pulados, e
    // dizem isso em voz alta. Pular em silencio faria "passou" significar
    // "nao rodou".
    return null
  }
}

describe('leitura da validade do certificado', () => {
  it('lê a validade de um certificado real', () => {
    const pem = certificadoDe(400)
    if (!pem) {
      console.warn('openssl ausente — teste de leitura de certificado nao rodou')
      return
    }

    const validade = validadeDoCertificado(pem)
    expect(validade, 'deveria ter lido a data').not.toBeNull()

    const restantes = diasAte(validade as Date)
    // Uma folga de um dia cobre o arredondamento do proprio openssl.
    expect(restantes).toBeGreaterThanOrEqual(398)
    expect(restantes).toBeLessThanOrEqual(400)
  })

  it('reconhece certificado prestes a vencer', () => {
    const pem = certificadoDe(10)
    if (!pem) return

    const validade = validadeDoCertificado(pem)
    const restantes = diasAte(validade as Date)
    expect(restantes).toBeLessThanOrEqual(DIAS_DE_AVISO)
  })

  /**
   * Certificado ilegivel e um problema DIFERENTE de certificado vencendo.
   * Devolver uma data qualquer faria o vigia gritar sobre prazo quando o
   * defeito e outro — PEM colado pela metade, por exemplo, que acontece ao
   * copiar de um campo de texto que corta.
   */
  it('PEM inválido devolve null, e não uma data qualquer', () => {
    expect(validadeDoCertificado('')).toBeNull()
    expect(validadeDoCertificado('nao sou um certificado')).toBeNull()
    expect(validadeDoCertificado('-----BEGIN CERTIFICATE-----\nlixo\n-----END CERTIFICATE-----')).toBeNull()
  })

  it('certificado já vencido conta dias negativos', () => {
    // `agora` explicito, e nao o padrao de `diasAte`.
    //
    // Com o padrao, este teste era CARA OU COROA: `Date.now()` aqui e o
    // `new Date()` de dentro da funcao sao dois instantes, e bastava a virada
    // de UM milissegundo entre eles para a conta virar 9,99... dias — que
    // `Math.floor` transforma em 9. Passava na maquina ociosa e falhava na
    // ocupada, sem nada ter mudado no codigo. Pego em 25/08/2026, numa suite
    // que rodava junto com um build.
    const agora = new Date()
    const daquiA10Dias = new Date(agora.getTime() + 10 * 86_400_000)
    const dezDiasAtras = new Date(agora.getTime() - 10 * 86_400_000)

    expect(diasAte(daquiA10Dias, agora)).toBe(10)
    // Ja venceu: o numero precisa ser NEGATIVO, e nao zero. Zero seria
    // indistinguivel de "vence hoje", e as duas situacoes pedem urgencias
    // diferentes.
    expect(diasAte(dezDiasAtras, agora)).toBeLessThan(0)
  })

  it('o prazo de aviso dá tempo de agendar acesso ao banco', () => {
    // Trinta dias nao e numero magico: o certificado do Inter sai do Internet
    // Banking PJ, o que depende de alguem com acesso. Uma semana nao daria.
    expect(DIAS_DE_AVISO).toBeGreaterThanOrEqual(14)
  })
})
