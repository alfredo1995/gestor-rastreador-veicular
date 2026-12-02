/**
 * SEGUNDO FATOR: o codigo de seis digitos que muda a cada 30 segundos.
 *
 * ─── Por que escrito aqui, e nao uma dependencia ──────────────────────
 *
 * TOTP e uma especificacao FECHADA e pequena (RFC 6238, sobre a RFC 4226):
 * um HMAC, um truncamento e um resto de divisao. Sao ~40 linhas, e — o que
 * decide a escolha — **a RFC publica vetores de teste oficiais**. Este arquivo
 * e conferido contra os DEZ vetores do apendice B da RFC 6238, nas tres
 * funcoes de hash. Uma biblioteca daria a mesma resposta e nao daria essa
 * prova; e ela entraria numa arvore de dependencia que, desde 08/09/2026, o CI
 * barra por falha moderada.
 *
 * O que NAO se escreve a mao aqui e a criptografia: o HMAC vem do
 * `node:crypto`, que e OpenSSL.
 *
 * ─── SHA-1, e isso esta certo ─────────────────────────────────────────
 *
 * `SHA-1` esta quebrado para ASSINATURA (colisao), e nao para HMAC — e nao ha
 * ataque pratico conhecido contra HMAC-SHA-1. Mais importante: **todo
 * autenticador real usa SHA-1 por padrao** (Google Authenticator, Authy,
 * 1Password, Microsoft). Escolher SHA-256 "porque e mais moderno" produziria
 * um QR Code que a maioria dos aplicativos le e valida ERRADO, em silencio —
 * o usuario digitaria codigos corretos e ouviria que estao errados.
 */

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

/** Segundos por codigo. 30 e o padrao universal dos autenticadores. */
export const PASSO_EM_SEGUNDOS = 30

/** Quantos digitos. Seis, tambem por convencao dos aplicativos. */
export const DIGITOS = 6

/**
 * Quantos passos para tras e para frente sao aceitos.
 *
 * 1 = ±30s, ou seja, uma janela util de ate 90 segundos.
 *
 * Nao e frouxidao: o relogio do celular quase nunca bate com o do servidor, e
 * o usuario leva alguns segundos entre ler o codigo e apertar Entrar. Com
 * janela ZERO, a autenticacao falha de forma intermitente e sem explicacao —
 * e o suporte recebe "meu codigo esta certo e nao entra".
 *
 * O preco esta medido: a janela triplica o espaco aceito num instante, de 1 em
 * 10^6 para 3 em 10^6. O que segura a forca bruta nao e a janela, e o limite
 * de tentativas (ver `totp.service.ts`).
 */
export const JANELA_DE_PASSOS = 1

// ─────────────────────────────────────────────────────────────────────
// Base32 — o alfabeto que o QR Code e a digitacao manual usam
// ─────────────────────────────────────────────────────────────────────

const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

/**
 * Base32 (RFC 4648), SEM o `=` de preenchimento.
 *
 * O padrao permite o preenchimento; os autenticadores, na pratica, nao o
 * esperam dentro de um `otpauth://`, e varios recusam o segredo com `=`.
 */
export function paraBase32(bytes: Buffer): string {
  let bits = 0
  let valor = 0
  let saida = ''

  for (const byte of bytes) {
    valor = (valor << 8) | byte
    bits += 8
    while (bits >= 5) {
      saida += ALFABETO[(valor >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) saida += ALFABETO[(valor << (5 - bits)) & 31]

  return saida
}

/**
 * O caminho de volta. Tolerante de proposito com o que uma PESSOA digita:
 * espacos, minusculas e o `=` que ela copiou de outro lugar.
 */
export function deBase32(texto: string): Buffer {
  const limpo = texto.toUpperCase().replace(/[\s=]/g, '')

  let bits = 0
  let valor = 0
  const bytes: number[] = []

  for (const ch of limpo) {
    const i = ALFABETO.indexOf(ch)
    if (i < 0) throw new Error(`caractere invalido em base32: ${ch}`)
    valor = (valor << 5) | i
    bits += 5
    if (bits >= 8) {
      bytes.push((valor >>> (bits - 8)) & 255)
      bits -= 8
    }
  }

  return Buffer.from(bytes)
}

/**
 * Um segredo novo.
 *
 * 20 bytes = 160 bits, que e o tamanho recomendado pela RFC 4226 e o que os
 * autenticadores esperam. Sai em base32 porque e nesse formato que ele viaja
 * no QR Code e e digitado a mao.
 */
export function gerarSegredo(): string {
  return paraBase32(randomBytes(20))
}

// ─────────────────────────────────────────────────────────────────────
// HOTP / TOTP
// ─────────────────────────────────────────────────────────────────────

/**
 * O codigo de um CONTADOR (RFC 4226, "dynamic truncation").
 *
 * Exportada porque e sobre ela que os vetores de teste da RFC incidem.
 */
export function hotp(segredo: Buffer, contador: number, algoritmo = 'sha1', digitos = DIGITOS): string {
  // O contador viaja como inteiro de 8 bytes, big-endian. `BigInt` porque o
  // numero de passos desde 1970 passa de 2^32 em 2038 — e um `<<` de 32 bits
  // daria a volta em silencio, produzindo o codigo de outro instante.
  const buf = Buffer.alloc(8)
  buf.writeBigUInt64BE(BigInt(contador))

  const mac = createHmac(algoritmo, segredo).update(buf).digest()

  // O deslocamento sai dos 4 bits mais baixos do ultimo byte.
  const desloc = mac[mac.length - 1]! & 0x0f
  const truncado =
    ((mac[desloc]! & 0x7f) << 24) |
    ((mac[desloc + 1]! & 0xff) << 16) |
    ((mac[desloc + 2]! & 0xff) << 8) |
    (mac[desloc + 3]! & 0xff)

  return String(truncado % 10 ** digitos).padStart(digitos, '0')
}

/** O contador do instante: passos inteiros desde 1970. */
export function passoDe(agora: Date): number {
  return Math.floor(agora.getTime() / 1000 / PASSO_EM_SEGUNDOS)
}

/** O codigo esperado num instante. */
export function totp(segredoBase32: string, agora: Date, algoritmo = 'sha1'): string {
  return hotp(deBase32(segredoBase32), passoDe(agora), algoritmo)
}

/**
 * O codigo digitado confere?
 *
 * ─── Comparacao em tempo constante ────────────────────────────────────
 * `===` sai no primeiro digito diferente, e a diferenca de tempo entre "errou
 * no primeiro" e "errou no ultimo" e mensuravel pela rede. Com seis digitos e
 * um oraculo de tempo, a busca cai de 10^6 para ~60 tentativas. O projeto ja
 * tinha essa correcao no `VIGIA_TOKEN` (v6.8.43); aqui ela vale desde o
 * primeiro dia.
 */
export function conferir(segredoBase32: string, codigo: string, agora: Date = new Date()): boolean {
  const digitado = codigo.replace(/\s/g, '')
  if (!/^\d{6}$/.test(digitado)) return false

  const segredo = deBase32(segredoBase32)
  const passo = passoDe(agora)
  const alvo = Buffer.from(digitado, 'utf8')

  let bateu = false
  for (let d = -JANELA_DE_PASSOS; d <= JANELA_DE_PASSOS; d++) {
    const esperado = Buffer.from(hotp(segredo, passo + d), 'utf8')
    // Sem `break` ao acertar: sair mais cedo devolveria a informacao de QUAL
    // passo bateu pelo tempo de resposta. Sao tres HMACs, custo desprezivel.
    if (esperado.length === alvo.length && timingSafeEqual(esperado, alvo)) bateu = true
  }

  return bateu
}

/**
 * O endereco `otpauth://` que vira o QR Code.
 *
 * O rotulo e `Emissor:conta` e o parametro `issuer` REPETE o emissor — os dois
 * sao necessarios: aplicativos antigos leem o rotulo, os novos leem o
 * parametro, e omitir um faz a conta aparecer sem nome em parte deles.
 *
 * Cada parte e codificada em separado, e nao a linha inteira: o nome da
 * empresa pode ter espaco, `&` e acento, e uma codificacao unica quebraria a
 * estrutura da URL.
 */
export function enderecoParaAplicativo(input: {
  segredo: string
  conta: string
  emissor: string
}): string {
  const rotulo = `${encodeURIComponent(input.emissor)}:${encodeURIComponent(input.conta)}`
  const params = new URLSearchParams({
    secret: input.segredo,
    issuer: input.emissor,
    algorithm: 'SHA1',
    digits: String(DIGITOS),
    period: String(PASSO_EM_SEGUNDOS),
  })
  return `otpauth://totp/${rotulo}?${params.toString()}`
}
