import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

/**
 * A suite so pode rodar num banco MARCADO como descartavel.
 *
 * 17/09/2026: o `.env` de uma maquina de desenvolvimento apontava
 * `DATABASE_URL_POSTGRES` para `127.0.0.1:55432`, e essa porta era um tunel SSH
 * para o PostgreSQL de PRODUCAO. A suite faz `deleteMany` em tabelas reais
 * (`test-support/dois-tenants.ts`, `api.ts`) e nada a impedia de rodar ali.
 *
 * A trava e o `globalSetup` do vitest (`scripts/trava-do-banco-de-teste.mjs`),
 * que recusa banco sem a marca gravada por `npm run test:marcar-banco`. Este
 * arquivo existe porque a trava e facil de remover "para o teste passar" —
 * basta apagar uma linha do `vitest.config.ts` — e ninguem notaria ate o dia
 * em que ela faltasse.
 */

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const ler = (rel: string) => readFileSync(path.join(RAIZ, rel), 'utf8')

describe('suite so roda em banco descartavel', () => {
  it('vitest.config.ts carrega a trava como globalSetup', () => {
    expect(ler('vitest.config.ts')).toMatch(/globalSetup:\s*\[\s*'\.\/scripts\/trava-do-banco-de-teste\.mjs'\s*\]/)
    expect(existsSync(path.join(RAIZ, 'scripts', 'trava-do-banco-de-teste.mjs'))).toBe(true)
  })

  it('a trava falha fechada: sem variavel que a desligue', () => {
    const trava = ler('scripts/trava-do-banco-de-teste.mjs')
    // Uma saida por variavel de ambiente seria copiada de um .env para outro
    // sem olhar o destino — exatamente o erro que a trava existe para barrar.
    expect(trava).not.toMatch(/process\.env\.[A-Z_]*(PULAR|IGNORAR|SKIP|DESLIGA)/)
    expect(trava).toMatch(/throw new Error/)
  })

  it('trava e script de marcacao usam a MESMA marca', async () => {
    const { MARCA } = await import('../../scripts/banco-de-teste.mjs')
    expect(MARCA).toBe('rastor:banco-de-teste-descartavel')
    expect(ler('scripts/trava-do-banco-de-teste.mjs')).toMatch(/bancoEstaMarcado/)
  })

  it('o CI marca o banco antes de rodar a suite', () => {
    const ci = readFileSync(path.join(RAIZ, '..', '.github', 'workflows', 'ci.yml'), 'utf8')
    const marcar = ci.indexOf('npm run test:marcar-banco')
    const testar = ci.indexOf('run: npm test')
    expect(marcar).toBeGreaterThan(-1)
    expect(testar).toBeGreaterThan(marcar)
  })
})
