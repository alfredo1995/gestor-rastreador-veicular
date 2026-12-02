import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * O MODULO FISCAL LE UM SISTEMA SO.
 *
 * ─── O defeito que esta guarda impede de voltar ───────────────────────
 *
 * A v6.5.0 generalizou `fiscal_packages`/`fiscal_contracts` em
 * `catalogo_pacotes`/`tenant_assinaturas`, MIGROU o contrato existente e deixou
 * as duas antigas com ZERO linhas. O `nfse-service` continuou lendo as antigas,
 * e o sistema passou a dar duas respostas contraditorias sobre o mesmo fato:
 *
 *   "Plano e modulos" da APOLLOSAT .... NF-e CONTRATADO, R$ 49,90
 *   emitir uma nota .................. "nao contratada para esta empresa"
 *
 * Quem decidia era a errada. `fiscal_notes` esteve em ZERO no sistema inteiro
 * desde entao — nao por falta de uso, mas porque NINGUEM CONSEGUIA EMITIR. O
 * estado nao produzia erro em lugar nenhum: a tela dizia que estava contratado.
 *
 * Unificado em 14/09/2026. Esta guarda existe porque o defeito e invisivel: um
 * `prisma.fiscal_contracts.findFirst` novo compila, passa no lint, e so aparece
 * quando um cliente reclama que nao consegue emitir nota.
 *
 * ─── O que continua permitido, e por que ─────────────────────────────
 *
 * As TABELAS seguem no schema, vazias. O catalogo da LGPD
 * (`dados-pessoais.catalogo.ts`) as NOMEIA porque elas existem e poderiam
 * guardar dado de titular — nomear nao e ler, e apagar a entrada faria o
 * levantamento descrever um banco que nao e o nosso.
 */

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.resolve(AQUI, '..')

/** Arquivos que podem citar as tabelas legadas, com o motivo. */
const PODE_CITAR: Record<string, string> = {
  'modules/privacidade/dados-pessoais.catalogo.ts':
    'o levantamento da LGPD NOMEIA toda tabela que existe; nomear nao e ler',
}

function arquivosTs(dir: string, acc: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) arquivosTs(full, acc)
    else if (e.name.endsWith('.ts')) acc.push(full)
  }
  return acc
}

const relativo = (p: string) => path.relative(SRC, p).split(path.sep).join('/')

describe('fiscal: o contrato vem de um sistema so', () => {
  const arquivos = arquivosTs(SRC)

  it('a guarda enxerga os arquivos', () => {
    // Varredura vazia daria o mesmo verde de "ninguem cita o legado".
    expect(arquivos.length).toBeGreaterThan(200)
    expect(arquivos.map(relativo)).toContain('services/fiscal/nfse-service.ts')
  })

  it('nenhum codigo de producao le fiscal_contracts ou fiscal_packages', () => {
    const culpados = arquivos
      .filter((f) => !f.endsWith('.test.ts'))
      .filter((f) => !(relativo(f) in PODE_CITAR))
      .filter((f) => /prisma\.fiscal_(contracts|packages)\./.test(fs.readFileSync(f, 'utf8')))
      .map(relativo)
      .sort()

    expect(
      culpados,
      'Leitura das tabelas fiscais LEGADAS, que a v6.5.0 esvaziou. Quem ler ' +
      'dali encontra ZERO linhas e responde "emissao de nota fiscal nao ' +
      'contratada" para empresas que a tela mostra como CONTRATADAS — o ' +
      'defeito corrigido em 14/09/2026. O contrato vem de ' +
      '`tenant_assinaturas` (modulo "nfe") com `catalogo_pacotes`. ' +
      culpados.join(', ')
    ).toEqual([])
  })

  it('o nfse-service le mesmo o sistema novo', () => {
    // Afirma o POSITIVO: sem isto, apagar a funcao inteira passaria verde no
    // teste acima, porque deixar de ler o legado tambem e nao ler nada.
    const fonte = fs.readFileSync(path.join(SRC, 'services/fiscal/nfse-service.ts'), 'utf8')
    expect(fonte).toContain('prisma.tenant_assinaturas.findFirst')
    expect(fonte).toContain("modulo: 'nfe'")
    expect(fonte).toContain('prisma.catalogo_pacotes.findUnique')
  })

  it('nenhuma excecao de PODE_CITAR esta vencida', () => {
    const vencidas = Object.keys(PODE_CITAR)
      .filter((rel) => !fs.existsSync(path.join(SRC, rel)))
      .sort()
    expect(vencidas, 'arquivo da lista sumiu: tire a excecao. ' + vencidas.join(', ')).toEqual([])
  })
})
