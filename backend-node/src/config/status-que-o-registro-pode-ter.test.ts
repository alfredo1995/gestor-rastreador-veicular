/**
 * Guarda: o seletor de Status so oferece estados que o registro pode ter.
 *
 * ─── O defeito que originou ───────────────────────────────────────────
 *
 * Em 08/09/2026, no percurso de usabilidade, editar um rastreador EM ESTOQUE
 * mostrava DOIS campos chamados "Status", um sob o outro:
 *
 *     Status   Em estoque     <- o campo proprio do modulo, certo
 *     Status   ATIVO          <- o bloco generico, com quatro opcoes fixas
 *     [ Reativar ]            <- um botao verde, no aparelho saudavel
 *
 * O segundo nao estava certo nem por acaso: `estoque` nao e nenhuma das quatro
 * opcoes fixas, entao o navegador desenhava a PRIMEIRA — "ATIVO" — para um
 * registro que nao esta ativo. E `status !== 'ativo'` fazia o "Reativar"
 * aparecer; clicar nele gravaria `ativo` num rastreador, estado que NENHUM
 * cartao de Rastreadores conta — o aparelho sumiria de EM ESTOQUE,
 * INSTALADOS, MANUTENCAO e CANCELADOS ao mesmo tempo.
 *
 * No caminho contrario, o formulario de Usuarios oferecia SUSPENSO e
 * CANCELADO, que o ENUM `users_status` do banco RECUSA.
 *
 * ─── A regra ──────────────────────────────────────────────────────────
 *
 * Os estados vem dos CARTOES da tela (que sao os que ela conta), mais o estado
 * ATUAL do registro. Lista fixa no meio do componente e o que produz as duas
 * formas do defeito: oferecer o que nao existe, e nao oferecer o que existe.
 */

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const RAIZ = resolve(import.meta.dirname, '../../..')
const CRUD = join(RAIZ, 'frontend', 'src', 'components', 'CrudPage.jsx')
const PRESETS = join(RAIZ, 'frontend', 'src', 'utils', 'statusFilters.js')

const fonte = readFileSync(CRUD, 'utf8')

describe('o seletor de Status sai dos cartoes, e nao de lista fixa', () => {
  // A COLHEITA, antes do resultado.
  it('acha o bloco de Status no CrudPage', () => {
    expect(fonte).toContain('hasStatusColumn')
    expect(fonte).toContain('opcoesDeStatusDoRegistro')
  })

  it('nao ha mais lista fixa de <option> de status', () => {
    // As quatro juntas eram a lista fixa. Uma sozinha pode ser legitima em
    // outro seletor, entao a guarda so acusa o CONJUNTO.
    const fixas = ["value=\"ativo\"", "value=\"inativo\"", "value=\"suspenso\"", "value=\"cancelado\""]
    const presentes = fixas.filter((f) => fonte.includes('<option ' + f))
    expect(
      presentes.length,
      `voltou a lista fixa de status: ${presentes.join(', ')} — ela oferece estado que o modulo nao tem`,
    ).toBe(0)
  })

  it('as opcoes derivam dos cartoes da propria tela', () => {
    expect(fonte, 'as opcoes precisam sair de `opcoesDeStatus(statusFilters)`').toMatch(
      /opcoesDeStatus\(\s*statusFilters\s*\)/,
    )
  })

  it('o estado atual do registro entra mesmo fora da lista', () => {
    // Sem isto o seletor mostra OUTRO valor, e salvar troca o estado de quem
    // ninguem mandou trocar — a mesma mentira, ao contrario.
    const bloco = fonte.slice(fonte.indexOf('function opcoesDeStatusDoRegistro'))
    expect(bloco.slice(0, 900)).toMatch(/!base\.some\(/)
  })

  it('a tela que tem campo `status` proprio nao ganha um segundo', () => {
    expect(fonte).toMatch(/temCampoStatusProprio/)
    expect(fonte, 'o bloco generico tem de ser desligado por ele').toMatch(
      /hasStatusColumn\s*=[^\n]*&&\s*!temCampoStatusProprio/,
    )
  })

  it('o Reativar so aparece onde `ativo` e um estado possivel', () => {
    const i = fonte.indexOf("editing.status !== 'ativo'")
    expect(i, 'nao achei a condicao do Reativar').toBeGreaterThan(-1)
    const trecho = fonte.slice(i, i + 200)
    expect(
      trecho.includes("o.value === 'ativo'"),
      'o Reativar voltou a aparecer em modulo que nao tem estado `ativo` — em Rastreadores ele corrompia um aparelho em estoque',
    ).toBe(true)
  })
})

describe('a peca de derivacao continua existindo', () => {
  it('`opcoesDeStatus` descarta `todos`, que e filtro e nao estado', () => {
    const presets = readFileSync(PRESETS, 'utf8')
    expect(presets).toContain('export function opcoesDeStatus')
    expect(presets).toMatch(/f\.key !== 'todos'/)
  })
})
