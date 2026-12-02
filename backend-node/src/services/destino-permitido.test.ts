import { describe, it, expect } from 'vitest'
import { _validarDestino, _ehInterno } from './destino-permitido.js'

/**
 * Para onde o sistema pode fazer requisicao de saida.
 *
 * O ataque: a URL da plataforma, do WhatsApp, do SMS e a do importador de
 * plataformas vem do banco ou do corpo da requisicao. Como a API roda numa
 * rede Docker com o banco e o nginx, apontar para `http://mariadb:3306` ou
 * `http://169.254.169.254` transformava o sistema numa sonda da rede interna —
 * e, nas integracoes, mandava junto o `Authorization` com a credencial do
 * tenant.
 *
 * Testes sem rede: a classificacao de IP e pura, e os casos de recusa param
 * antes de qualquer resolucao ou conexao.
 */

describe('classificacao de endereco', () => {
  it('recusa as faixas internas de IPv4', () => {
    for (const ip of [
      '127.0.0.1', '127.1.2.3',        // loopback
      '10.0.0.1', '10.255.255.255',    // 10/8
      '172.16.0.1', '172.31.255.254',  // 172.16/12
      '192.168.0.1',                   // 192.168/16
      '169.254.169.254',               // metadados da nuvem — o caso classico
      '100.64.0.1',                    // CGNAT
      '0.0.0.0',
      '224.0.0.1',                     // multicast
    ]) {
      expect(_ehInterno(ip), `${ip} deveria ser recusado`).toBe(true)
    }
  })

  it('aceita endereco publico', () => {
    for (const ip of ['8.8.8.8', '1.1.1.1', '172.15.0.1', '172.32.0.1', '192.169.0.1', '200.150.1.1']) {
      expect(_ehInterno(ip), `${ip} deveria passar`).toBe(false)
    }
  })

  it('recusa loopback e faixas privadas de IPv6, inclusive mapeado de IPv4', () => {
    for (const ip of ['::1', 'fc00::1', 'fd12::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1']) {
      expect(_ehInterno(ip), `${ip} deveria ser recusado`).toBe(true)
    }
    expect(_ehInterno('2001:4860:4860::8888')).toBe(false)
  })

  /**
   * O furo de 16/09/2026: o `URL` do Node reescreve `[::ffff:127.0.0.1]` como
   * `::ffff:7f00:1`, e a regex antiga so reconhecia a forma com pontos.
   */
  it('recusa IPv4 mapeado escrito em hexadecimal, compativel e NAT64', () => {
    for (const ip of [
      '::ffff:7f00:1',            // 127.0.0.1
      '::ffff:a9fe:a9fe',         // 169.254.169.254
      '::ffff:ac11:2',            // 172.17.0.2 (Docker)
      '0:0:0:0:0:ffff:0a00:0001', // 10.0.0.1 por extenso
      '::7f00:1',                 // ::/96 compativel
      '64:ff9b::a9fe:a9fe',       // NAT64 para os metadados
      '::', 'ff02::1',
    ]) {
      expect(_ehInterno(ip), `${ip} deveria ser recusado`).toBe(true)
    }
    expect(_ehInterno('::ffff:808:808'), '8.8.8.8 mapeado e publico').toBe(false)
  })

  it('recusa o que nao consegue interpretar, em vez de deixar passar', () => {
    expect(_ehInterno('nao-e-ip')).toBe(true)
    expect(_ehInterno('10.0.0')).toBe(true)
  })
})

describe('destino de requisicao', () => {
  // `_validarDestino`, e nao `exigirDestinoPermitido`: a suite roda com
  // HTTP_PERMITIR_REDE_INTERNA ligado (ver vitest.config.ts) para poder falar
  // com servidor local, e a funcao publica sai cedo por causa disso. O que
  // precisa de teste e a regra, nao a chave.
  const recusa = async (url: string) => {
    await expect(_validarDestino(url), `${url} deveria ser recusado`).rejects.toThrow()
  }

  it('recusa endereco de rede interna', async () => {
    await recusa('http://127.0.0.1:3000/api')
    await recusa('http://10.0.0.5/x')
    await recusa('http://192.168.1.1/')
    await recusa('http://169.254.169.254/latest/meta-data/')
    await recusa('http://[::1]:8080/')
    // A URL que o Node normaliza para hexadecimal antes de chegar a checagem.
    await recusa('http://[::ffff:127.0.0.1]:3000/')
    await recusa('http://[::ffff:169.254.169.254]/latest/meta-data/')
  })

  it('recusa nome de servico da rede do compose', async () => {
    // `mariadb`, `api` e `web` sao os vizinhos na bridge do Docker. Nome sem
    // ponto nao e dominio publico.
    await recusa('http://mariadb:3306')
    await recusa('http://api:3000/api/health')
    await recusa('http://localhost/')
  })

  it('recusa protocolo que nao seja http nem https', async () => {
    await recusa('file:///etc/passwd')
    await recusa('gopher://alvo/')
    await recusa('ftp://alvo/')
  })

  it('recusa URL malformada', async () => {
    await recusa('nao e uma url')
    await recusa('')
  })

  it('aceita destino publico', async () => {
    // Sem trafego: a checagem so resolve o nome.
    await expect(_validarDestino('https://api.asaas.com/v3/payments')).resolves.toBeUndefined()
  })
})
