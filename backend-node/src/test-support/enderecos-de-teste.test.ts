/**
 * Duas suites nao podem disputar a mesma faixa de IP, nem apagar o contador
 * uma da outra.
 *
 * ─── O defeito que esta guarda impede ─────────────────────────────────
 *
 * Em 26/08/2026 a suite completa passou a falhar de forma intermitente, com o
 * nome do teste MUDANDO a cada rodada:
 *
 *     rodada 1: (verde)
 *     rodada 2: auth.ratelimit > nao vaza o bloqueio de um IP para outro
 *     rodada 3: ip-do-cliente > endereco inventado + auth.ratelimit > 429
 *
 * Eram duas causas com o mesmo tema — estado global sem dono:
 *
 *   1. `limparRateLimit()` fazia `DELETE FROM rate_limits` sem WHERE de dono,
 *      e `autenticar()` a chamava em TODA autenticacao, em 44 suites. Qualquer
 *      vizinho fazendo login apagava a contagem que o `auth.ratelimit` estava
 *      montando. Sintoma: `expected 401 to be 429`.
 *
 *   2. `ip-do-cliente` afirmava que nao existia linha de auditoria com o IP
 *      `203.0.113.9`, sem saber que o gerador do `auth.ratelimit` percorre
 *      `203.0.113.1` ate `.250` e grava na trilha a cada login.
 *
 * As duas passavam sozinhas. So quebravam em rodada cheia — o pior tipo de
 * vermelho, porque some quando alguem vai investigar.
 */

import { describe, it, expect } from 'vitest'
import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { codigoDe } from './sem-comentarios.js'
import { FAIXAS_RESERVADAS, geradorDeIp } from './enderecos-de-teste.js'

/**
 * Todos os .ts de src/, menos os DOIS arquivos que precisam citar as faixas:
 * o modulo que as declara e esta propria guarda, que as usa como exemplo.
 */
const ISENTOS = ['src/test-support/enderecos-de-teste.ts', 'src/test-support/enderecos-de-teste.test.ts']

function arquivosDeCodigo(dir = 'src'): string[] {
  const achados: string[] = []
  for (const nome of readdirSync(join(process.cwd(), dir))) {
    const rel = `${dir}/${nome}`
    if (statSync(join(process.cwd(), rel)).isDirectory()) achados.push(...arquivosDeCodigo(rel))
    else if (nome.endsWith('.ts') && !ISENTOS.includes(rel)) achados.push(rel)
  }
  return achados
}

const ARQUIVOS = arquivosDeCodigo()

describe('faixas de IP de teste', () => {
  it('o extrator enxerga — varreu a arvore e achou os suspeitos de sempre', () => {
    // Sem esta afirmacao, um caminho errado faria os testes abaixo passarem
    // sobre uma lista vazia. Foi assim que tres guardas deste projeto
    // nasceram cegas.
    expect(ARQUIVOS.length).toBeGreaterThan(200)
    expect(ARQUIVOS).toContain('src/modules/auth/auth.ratelimit.test.ts')
    expect(ARQUIVOS).toContain('src/test-support/api.ts')
  })

  it('as faixas declaradas nao se sobrepoem', () => {
    expect(new Set(FAIXAS_RESERVADAS).size).toBe(FAIXAS_RESERVADAS.length)
  })

  it('nenhum arquivo escreve uma faixa reservada a mao', () => {
    const infratores: string[] = []
    for (const rel of ARQUIVOS) {
      const codigo = codigoDe(rel)
      for (const faixa of FAIXAS_RESERVADAS) {
        if (codigo.includes(faixa)) infratores.push(`${rel} -> ${faixa}`)
      }
    }
    expect(
      infratores,
      'faixa escrita a mao volta a criar a coordenacao por comentario que ' +
        'deixou a suite intermitente. Importe de test-support/enderecos-de-teste.ts.'
    ).toEqual([])
  })

  it('a limpeza de rate limit nunca apaga sem dono', () => {
    const api = codigoDe('src/test-support/api.ts')

    // Era exatamente esta linha, e ela roda em toda autenticacao de 44 suites.
    expect(
      api,
      'DELETE sem WHERE de dono em rate_limits apaga o contador das suites vizinhas'
    ).not.toMatch(/DELETE\s+FROM\s+rate_limits\s+WHERE\s+action\s+IN\s*\([^)]*\)\s*`/i)

    // E a limpeza precisa continuar poupando as faixas dos outros.
    expect(api).toContain('FAIXAS_RESERVADAS')
  })

  it('cada gerador tem contador PROPRIO — dois nao repetem a sequencia', () => {
    const a = geradorDeIp('203.0.113')
    const b = geradorDeIp('198.51.100')
    // Com um `seq` de modulo compartilhado, `b()` continuaria de onde `a()`
    // parou e as duas suites andariam em passos diferentes a cada ordem de
    // execucao — instavel do mesmo jeito, por outro caminho.
    expect(a()).toBe('203.0.113.2')
    expect(a()).toBe('203.0.113.3')
    expect(b()).toBe('198.51.100.2')
  })
})
