import { describe, it, expect } from 'vitest'
import { encrypt, decrypt, maybeDecrypt, isEncrypted } from './crypto.js'

const APP_KEY = 'base64:CbRzKfPh1UNzpJ8FL3H9s7Nv+oUFB2Ymny+7Z2pEJQk='

describe('crypto - compat com PHP Core\\Crypto', () => {
  it('roundtrip basico', () => {
    const enc = encrypt('hello world', APP_KEY)
    expect(enc.startsWith('ENC:')).toBe(true)
    expect(decrypt(enc, APP_KEY)).toBe('hello world')
  })

  it('roundtrip senha real do banco', () => {
    const original = 'maxrastor_v1'
    const enc = encrypt(original, APP_KEY)
    expect(decrypt(enc, APP_KEY)).toBe(original)
  })

  it('decifra valor cifrado pelo PHP (golden test)', () => {
    // Valor cifrado no PHP (Crypto::encrypt('maxrastor_v1', APP_KEY))
    // gerado via php -r e copiado aqui
    const phpCipher = 'ENC:IdTmhAJ0fGUJ2cTUm5K8d2J7WXDVPeLuULVTt3Eynqo='
    expect(decrypt(phpCipher, APP_KEY)).toBe('maxrastor_v1')
  })

  it('maybeDecrypt: passa valor texto plano sem mudar', () => {
    expect(maybeDecrypt('foo', APP_KEY)).toBe('foo')
    expect(maybeDecrypt('', APP_KEY)).toBe('')
    expect(maybeDecrypt(null, APP_KEY)).toBe('')
    expect(maybeDecrypt(undefined, APP_KEY)).toBe('')
  })

  it('isEncrypted detecta prefixo ENC:', () => {
    expect(isEncrypted('ENC:abc')).toBe(true)
    expect(isEncrypted('plain')).toBe(false)
  })

  it('nunca devolve o texto original com APP_KEY incorreta', () => {
    // ATENCAO ao formato desta asercao.
    //
    // A versao anterior era `expect(...).toThrow()` e falhava de forma
    // intermitente. O motivo nao e o ambiente: AES-256-CBC NAO e autenticado.
    // Decifrar com a chave errada sempre produz lixo, mas o erro so aparece se
    // o padding PKCS#7 do lixo for invalido — o que acontece em ~255 de 256
    // casos. Em cerca de 0,4% das execucoes o padding e valido por acaso,
    // nenhuma excecao e lancada, e o teste falhava sem que nada estivesse
    // errado no codigo.
    //
    // A garantia que interessa e deterministica: com a chave errada o segredo
    // NAO volta. E o que se verifica aqui, repetido o suficiente para que a
    // chance de todas as tentativas caírem no caso raro seja desprezivel.
    const segredo = 'segredo-que-nao-pode-vazar'
    const chaveErrada = 'base64:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='

    for (let i = 0; i < 20; i++) {
      const enc = encrypt(segredo, APP_KEY) // IV novo a cada chamada
      let resultado: string | null = null
      try {
        resultado = decrypt(enc, chaveErrada)
      } catch {
        continue // padding invalido: o caso comum, e o desejado
      }
      expect(resultado, 'chave errada devolveu o texto original').not.toBe(segredo)
    }
  })

  it('a chave correta continua devolvendo o original', () => {
    const enc = encrypt('valor sensivel', APP_KEY)
    expect(decrypt(enc, APP_KEY)).toBe('valor sensivel')
  })
})
