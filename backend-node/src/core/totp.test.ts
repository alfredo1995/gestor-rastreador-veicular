import { describe, it, expect } from 'vitest'
import {
  hotp,
  totp,
  conferir,
  gerarSegredo,
  paraBase32,
  deBase32,
  enderecoParaAplicativo,
  passoDe,
  PASSO_EM_SEGUNDOS,
} from './totp.js'

/**
 * O TOTP CONFERIDO CONTRA A ESPECIFICACAO, E NAO CONTRA ELE MESMO.
 *
 * ─── Por que isto e o teste que importa ───────────────────────────────
 *
 * Um teste que gera um codigo com esta funcao e o confere com esta funcao
 * passa mesmo que a implementacao inteira esteja errada — ele so prova que ela
 * e consistente consigo. E aqui "errada" nao daria erro: daria um numero de
 * seis digitos igualmente plausivel, que nenhum autenticador do mundo
 * produziria, e o defeito apareceria como "meu codigo esta certo e nao entra".
 *
 * A saida sao os vetores PUBLICADOS: RFC 4226 apendice D (HOTP) e RFC 6238
 * apendice B (TOTP). Eles vem de fora deste repositorio e sao o mesmo contrato
 * que o Google Authenticator, o Authy e o 1Password cumprem — se estes testes
 * passam, o codigo que o aplicativo do usuario mostra e o que o servidor
 * espera.
 */

// ─────────────────────────────────────────────────────────────────────
// RFC 4226, apendice D — HOTP com o segredo "12345678901234567890"
// ─────────────────────────────────────────────────────────────────────

const SEGREDO_RFC = Buffer.from('12345678901234567890', 'ascii')

describe('HOTP — vetores da RFC 4226, apendice D', () => {
  it.each([
    [0, '755224'],
    [1, '287082'],
    [2, '359152'],
    [3, '969429'],
    [4, '338314'],
    [5, '254676'],
    [6, '287922'],
    [7, '162583'],
    [8, '399871'],
    [9, '520489'],
  ])('contador %i -> %s', (contador, esperado) => {
    expect(hotp(SEGREDO_RFC, contador)).toBe(esperado)
  })
})

// ─────────────────────────────────────────────────────────────────────
// RFC 6238, apendice B — TOTP nos tres algoritmos
// ─────────────────────────────────────────────────────────────────────

/**
 * Os segredos do apendice B, por algoritmo.
 *
 * A RFC diz "seed for HMAC-SHA256: 32 bytes" e "SHA512: 64 bytes", e o valor
 * e a mesma sequencia `12345678901234567890` REPETIDA e cortada no tamanho —
 * ponto em que quase toda reimplementacao erra, porque o texto da RFC mostra
 * o seed em hexadecimal e nao explica a repeticao.
 */
const SEGREDOS = {
  sha1: Buffer.from('12345678901234567890', 'ascii'),
  sha256: Buffer.from('12345678901234567890'.repeat(2).slice(0, 32), 'ascii'),
  sha512: Buffer.from('12345678901234567890'.repeat(4).slice(0, 64), 'ascii'),
}

/** Os codigos do apendice B sao de OITO digitos. */
const oito = (segredo: Buffer, instante: number, alg: string) =>
  hotp(segredo, Math.floor(instante / PASSO_EM_SEGUNDOS), alg, 8)

describe('TOTP — vetores da RFC 6238, apendice B', () => {
  it.each([
    [59, '94287082', '46119246', '90693936'],
    [1111111109, '07081804', '68084774', '25091201'],
    [1111111111, '14050471', '67062674', '99943326'],
    [1234567890, '89005924', '91819424', '93441116'],
    [2000000000, '69279037', '90698825', '38618901'],
    // 2603-10-11 — o vetor que passa de 2^32 passos e denuncia quem escreveu
    // o contador em 32 bits. Sem `BigInt`, este e o unico que reprova.
    [20000000000, '65353130', '77737706', '47863826'],
  ])('t=%i', (t, sha1, sha256, sha512) => {
    expect(oito(SEGREDOS.sha1, t, 'sha1'), 'sha1').toBe(sha1)
    expect(oito(SEGREDOS.sha256, t, 'sha256'), 'sha256').toBe(sha256)
    expect(oito(SEGREDOS.sha512, t, 'sha512'), 'sha512').toBe(sha512)
  })
})

// ─────────────────────────────────────────────────────────────────────

describe('base32 — o formato em que o segredo viaja', () => {
  it('vai e volta sem perder byte', () => {
    for (const n of [1, 2, 5, 10, 20, 32, 64]) {
      const bytes = Buffer.from(Array.from({ length: n }, (_, i) => (i * 37) % 256))
      expect(deBase32(paraBase32(bytes)).equals(bytes), `${n} bytes`).toBe(true)
    }
  })

  it('sai SEM o `=` de preenchimento', () => {
    // Varios autenticadores recusam o segredo com `=` dentro de um otpauth://.
    expect(paraBase32(Buffer.from([1, 2, 3]))).not.toContain('=')
  })

  it('aceita o que uma PESSOA digita: minusculas, espacos e o `=` colado', () => {
    const bytes = randomLike(20)
    const b32 = paraBase32(bytes)
    const digitado = b32.toLowerCase().replace(/(.{4})/g, '$1 ').trim() + '='
    expect(deBase32(digitado).equals(bytes)).toBe(true)
  })

  it('recusa caractere que nao existe no alfabeto', () => {
    // `0`, `1` e `8` ficam de fora do base32 justamente para nao se confundirem
    // com O, I e B ao serem lidos de uma tela.
    expect(() => deBase32('ABC0DEF')).toThrow()
  })

  it('o segredo gerado tem 160 bits, como a RFC 4226 recomenda', () => {
    const s = gerarSegredo()
    expect(deBase32(s)).toHaveLength(20)
    expect(s).toMatch(/^[A-Z2-7]+$/)
  })

  it('dois segredos nao sao iguais', () => {
    expect(new Set(Array.from({ length: 50 }, gerarSegredo)).size).toBe(50)
  })
})

function randomLike(n: number) {
  return Buffer.from(Array.from({ length: n }, (_, i) => (i * 61 + 7) % 256))
}

// ─────────────────────────────────────────────────────────────────────

describe('conferir — a janela, e o que ela NAO deixa passar', () => {
  const segredo = gerarSegredo()
  const agora = new Date('2026-09-08T12:00:00Z')

  it('aceita o codigo do instante', () => {
    expect(conferir(segredo, totp(segredo, agora), agora)).toBe(true)
  })

  it('aceita o passo anterior e o seguinte — relogio de celular nao bate', () => {
    const antes = new Date(agora.getTime() - PASSO_EM_SEGUNDOS * 1000)
    const depois = new Date(agora.getTime() + PASSO_EM_SEGUNDOS * 1000)
    expect(conferir(segredo, totp(segredo, antes), agora), 'passo anterior').toBe(true)
    expect(conferir(segredo, totp(segredo, depois), agora), 'passo seguinte').toBe(true)
  })

  it('RECUSA dois passos de distancia — a janela e ±1, e nao "mais ou menos"', () => {
    const longe = new Date(agora.getTime() - PASSO_EM_SEGUNDOS * 2 * 1000)
    expect(conferir(segredo, totp(segredo, longe), agora)).toBe(false)
  })

  it('recusa codigo de outro segredo', () => {
    expect(conferir(segredo, totp(gerarSegredo(), agora), agora)).toBe(false)
  })

  it('recusa o que nao e seis digitos, sem estourar', () => {
    for (const lixo of ['', '12345', '1234567', 'abcdef', '12 34 5', '000000x', '-12345']) {
      expect(conferir(segredo, lixo, agora), lixo).toBe(false)
    }
  })

  it('aceita espacos, porque e como o aplicativo MOSTRA o codigo', () => {
    // Google Authenticator exibe "123 456"; colar isso nao pode falhar.
    const codigo = totp(segredo, agora)
    expect(conferir(segredo, `${codigo.slice(0, 3)} ${codigo.slice(3)}`, agora)).toBe(true)
  })

  it('o passo avanca a cada 30 segundos, e nao antes', () => {
    const t = new Date('2026-09-08T12:00:00Z')
    expect(passoDe(new Date(t.getTime() + 29_000))).toBe(passoDe(t))
    expect(passoDe(new Date(t.getTime() + 30_000))).toBe(passoDe(t) + 1)
  })
})

describe('o endereco que vira QR Code', () => {
  const url = enderecoParaAplicativo({
    segredo: 'JBSWY3DPEHPK3PXP',
    conta: 'alfredo@empresa.com.br',
    emissor: 'RASTOR · J Peres & Cia',
  })

  it('declara os parametros que o aplicativo precisa', () => {
    expect(url).toMatch(/^otpauth:\/\/totp\//)
    const q = new URL(url).searchParams
    expect(q.get('secret')).toBe('JBSWY3DPEHPK3PXP')
    expect(q.get('algorithm')).toBe('SHA1')
    expect(q.get('digits')).toBe('6')
    expect(q.get('period')).toBe('30')
  })

  it('o emissor aparece nos DOIS lugares', () => {
    // Aplicativo antigo le o rotulo, novo le o parametro. Omitir um faz a
    // conta aparecer sem nome em parte deles.
    expect(url).toContain('issuer=')
    expect(decodeURIComponent(url.split('?')[0]!)).toContain('RASTOR · J Peres & Cia:')
  })

  it('nome com espaco, acento e `&` nao quebra a URL', () => {
    // Uma codificacao unica da linha inteira quebraria a estrutura; por isso
    // cada parte e codificada em separado.
    expect(() => new URL(url)).not.toThrow()
    expect(url).not.toMatch(/\s/)
  })
})
