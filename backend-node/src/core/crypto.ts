import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto'

/**
 * Compativel bit-a-bit com PHP api/core/Crypto.php (AES-256-CBC).
 *
 * Formato: ENC:base64(iv || ciphertext)
 * Chave: APP_KEY com prefixo "base64:" (32 bytes apos decode) ou string
 *        qualquer (deriva 32 bytes via SHA-256).
 */

const PREFIX = 'ENC:'
const IV_LENGTH = 16
const KEY_LENGTH = 32

function parseKey(appKey: string): Buffer {
  if (appKey.startsWith('base64:')) {
    const decoded = Buffer.from(appKey.slice(7), 'base64')
    if (decoded.length !== KEY_LENGTH) {
      throw new Error(`APP_KEY invalida: esperado ${KEY_LENGTH} bytes, obtido ${decoded.length}`)
    }
    return decoded
  }
  return createHash('sha256').update(appKey).digest()
}

export function isEncrypted(value: string): boolean {
  return value.startsWith(PREFIX)
}

export function encrypt(value: string, appKey: string): string {
  const key = parseKey(appKey)
  const iv = randomBytes(IV_LENGTH)
  const cipher = createCipheriv('aes-256-cbc', key, iv)
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
  return PREFIX + Buffer.concat([iv, encrypted]).toString('base64')
}

export function decrypt(value: string, appKey: string): string {
  if (!isEncrypted(value)) return value

  const key = parseKey(appKey)
  const data = Buffer.from(value.slice(PREFIX.length), 'base64')
  if (data.length < IV_LENGTH + 1) {
    throw new Error('Valor cifrado corrompido: payload muito curto')
  }
  const iv = data.subarray(0, IV_LENGTH)
  const ciphertext = data.subarray(IV_LENGTH)
  const decipher = createDecipheriv('aes-256-cbc', key, iv)
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
}

/**
 * Versao defensiva: decifra se ENC:; senao retorna como esta.
 * Falha silenciosa para nao quebrar leituras de campos legados.
 */
export function maybeDecrypt(value: string | null | undefined, appKey: string): string {
  if (!value) return ''
  if (!isEncrypted(value)) return value
  try {
    return decrypt(value, appKey)
  } catch {
    return value
  }
}

export function maybeEncrypt(value: string | null | undefined, appKey: string): string {
  if (!value || isEncrypted(value)) return value ?? ''
  try {
    return encrypt(value, appKey)
  } catch {
    return value
  }
}

export function constantTimeEquals(a: string, b: string): boolean {
  const ba = Buffer.from(a)
  const bb = Buffer.from(b)
  if (ba.length !== bb.length) return false
  return timingSafeEqual(ba, bb)
}
