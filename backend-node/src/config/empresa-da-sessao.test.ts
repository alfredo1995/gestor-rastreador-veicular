/**
 * De onde as rotas tiram a empresa da sessao.
 *
 * ─── O defeito que originou esta guarda ───────────────────────────────
 *
 * `reajuste.routes.ts` lia `req.tenantId`. A propriedade NAO EXISTE — quem
 * `requireAuth` preenche e `req.auth.tenantId`, e e de la que os outros 47
 * modulos leem. O resultado foi total e silencioso: as cinco rotas do modulo
 * responderam **403 "Empresa nao identificada" para todo mundo**, e a tela de
 * Reajuste Anual nunca mostrou uma linha desde que foi publicada em 27/08/2026.
 *
 * O TypeScript nao pegou porque foi CALADO A MAO: o parametro era um tipo
 * estrutural inventado ali (`{ tenantId?: number }`), opcional, e cada chamada
 * vinha com `tid(req as never)` — que desliga a verificacao no ponto exato onde
 * ela acusaria.
 *
 * A suite nao pegou porque os testes do modulo chamavam a REGRA
 * (`preverReajuste()`) e nunca a ROTA.
 *
 * ─── O que esta guarda afirma ─────────────────────────────────────────
 *
 * Nenhum arquivo de rota le a empresa de outro lugar que nao `req.auth`. E uma
 * afirmacao de TEXTO porque o erro e de texto: um nome de propriedade errado que
 * compila. Ela nao substitui teste de rota — substitui a esperanca de que
 * ninguem repita a divergencia.
 *
 * Como as outras guardas de texto deste projeto, ela afirma sobre a COLHEITA
 * antes de afirmar sobre o resultado: guarda que varre zero arquivo tem o mesmo
 * verde de guarda satisfeita, e ja nasceu cega quatro vezes aqui.
 */

import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { semComentarios } from '../test-support/sem-comentarios.js'

const RAIZ = join(process.cwd(), 'src', 'modules')

function arquivosDeRota(dir: string, achados: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) arquivosDeRota(p, achados)
    else if (e.name.endsWith('.routes.ts') && !e.name.includes('.test.')) achados.push(p)
  }
  return achados
}

describe('a empresa da sessao vem de um lugar so', () => {
  const rotas = arquivosDeRota(RAIZ)

  /**
   * A COLHEITA. Sem isto, um erro no caminho ou na extensao faria a varredura
   * percorrer zero arquivo e passar verde — que e como uma guarda deste
   * projeto ja passou dois dias aceitando o defeito que existia para pegar.
   */
  it('a varredura encontra os arquivos de rota', () => {
    expect(rotas.length, 'nenhum .routes.ts encontrado — a varredura esta cega').toBeGreaterThan(30)
    expect(
      rotas.some((p) => p.endsWith('reajuste.routes.ts')),
      'o arquivo onde o defeito aconteceu nao esta entre os varridos'
    ).toBe(true)
  })

  it('nenhuma rota le `req.tenantId`, que nao existe', () => {
    const achados: string[] = []
    for (const p of rotas) {
      const codigo = semComentarios(readFileSync(p, 'utf8'))
      // `req.tenantId` sem o `.auth.` no meio. `req.auth.tenantId` nao casa.
      for (const l of codigo.split('\n')) {
        if (/\breq\.tenantId\b/.test(l)) achados.push(`${p.replace(process.cwd(), '')}: ${l.trim()}`)
      }
    }
    expect(
      achados,
      'a empresa da sessao mora em `req.auth.tenantId`. Ler `req.tenantId` compila, ' +
      'devolve undefined e faz a rota responder 403 para todo mundo — sem erro em log ' +
      'nenhum.\n' + achados.join('\n')
    ).toEqual([])
  })

  /**
   * Prova que ela ENXERGA: o texto do defeito real, submetido ao mesmo
   * detector, tem de ser encontrado. Sem isto, "0 problemas" seria
   * indistinguivel de "nao sei olhar".
   */
  it('o detector reconhece o defeito original', () => {
    const plantado = semComentarios(
      'function tid(req: { tenantId?: number }): number {\n' +
      '  const id = req.tenantId\n' +
      '  if (!id) throw errors.forbidden("Empresa nao identificada.")\n' +
      '  return id\n' +
      '}\n'
    )
    const casou = plantado.split('\n').filter((l) => /\breq\.tenantId\b/.test(l))
    expect(casou.length, 'o detector nao acha o proprio defeito que originou a guarda').toBe(1)

    // E o jeito CERTO nao pode ser acusado, senao a guarda vira ruido e alguem
    // a desliga.
    const correto = 'if (!req.auth?.tenantId) throw errors.forbidden("x")\nreturn req.auth.tenantId'
    expect(correto.split('\n').filter((l) => /\breq\.tenantId\b/.test(l))).toEqual([])
  })
})
