import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

/**
 * O MAPA DE ARQUITETURA CONTRA O CODIGO.
 *
 * `docs/arquitetura/arquitetura-rastor.json` e a unica descricao completa do
 * sistema — 58 modulos, 377 rotas, jobs, filas, integracoes. O `CLAUDE.md`
 * manda consultar ele em vez de repetir a lista, justamente para a lista nao
 * envelhecer em dois lugares.
 *
 * ─── Por que esta guarda existe ──────────────────────────────────────
 *
 * Ele foi gerado em 16/09/2026 e, em 18/09, ja divergia: tres rotas novas
 * (`/contracts/:id/cancelar`, `/service-orders/:id/reabrir`,
 * `/cobrancas/gateway/webhook`) nao estavam la. Nenhum sintoma — mapa
 * desatualizado nao quebra nada, so faz quem le decidir sobre um sistema que
 * nao existe mais. Foi assim que o `CLAUDE.md` passou a afirmar 69 rotas de
 * painel quando havia 70, e "cinco empresas" quando havia tres.
 *
 * ─── O que ela NAO cobre, de proposito ───────────────────────────────
 *
 * Os campos `producao.*` do mapa (qual job esta ligado, quantas rodadas) sao
 * FOTOGRAFIA de um instante: em 18/09 seis jobs mudaram de estado no mesmo
 * dia. Guarda sobre isso seria vermelha toda semana por motivo legitimo, e
 * guarda que grita a toa e guarda que se desliga. A fonte para estado e o log
 * do agendador; o mapa avisa isso no proprio `meta.leia_antes`.
 *
 * Aqui se afirma sobre o que NAO deveria mudar sem alguem perceber: o conjunto
 * de rotas publicadas.
 */

const RAIZ = path.resolve(process.cwd(), 'src/modules')
const MAPA = path.resolve(process.cwd(), '../docs/arquitetura/arquitetura-rastor.json')

/** `nomeRouter.get('/caminho'` — o jeito como toda rota e declarada aqui. */
const DECLARACAO = /^\s*[a-zA-Z_]+Router\.(get|post|put|patch|delete)\(\s*'([^']+)'/gm

function arquivosDeRota(dir: string): string[] {
  const achados: string[] = []
  for (const entrada of fs.readdirSync(dir)) {
    const caminho = path.join(dir, entrada)
    if (fs.statSync(caminho).isDirectory()) achados.push(...arquivosDeRota(caminho))
    else if (entrada.endsWith('.routes.ts')) achados.push(caminho)
  }
  return achados
}

function rotasDoCodigo(): Set<string> {
  const rotas = new Set<string>()
  for (const arquivo of arquivosDeRota(RAIZ)) {
    const fonte = fs.readFileSync(arquivo, 'utf8')
    for (const m of fonte.matchAll(DECLARACAO)) {
      rotas.add(`${(m[1] ?? '').toUpperCase()} ${m[2]}`)
    }
  }
  return rotas
}

function rotasDoMapa(): Set<string> {
  const json = JSON.parse(fs.readFileSync(MAPA, 'utf8')) as {
    api?: { modulos?: Array<{ rotas?: Array<{ metodo?: string; caminho?: string }> }> }
  }
  const rotas = new Set<string>()
  for (const modulo of json.api?.modulos ?? []) {
    for (const r of modulo.rotas ?? []) {
      const metodo = (r.metodo ?? '').toUpperCase()
      const caminho = (r.caminho ?? '').replace(/^\/api/, '')
      if (metodo && caminho) rotas.add(`${metodo} ${caminho}`)
    }
  }
  return rotas
}

describe('mapa de arquitetura x codigo', () => {
  it('toda rota do codigo esta no mapa', () => {
    const doCodigo = rotasDoCodigo()
    const doMapa = rotasDoMapa()

    expect(doCodigo.size, 'nao achei rota nenhuma — o padrao de declaracao mudou?')
      .toBeGreaterThan(300)

    const ausentes = [...doCodigo].filter((r) => !doMapa.has(r)).sort()
    expect(
      ausentes,
      'rota publicada e fora do mapa: acrescente em docs/arquitetura/arquitetura-rastor.json ' +
      '(api.modulos[].rotas), com metodo, caminho e acesso'
    ).toEqual([])
  })

  it('o mapa nao promete rota que nao existe mais', () => {
    const doCodigo = rotasDoCodigo()
    const doMapa = rotasDoMapa()

    const fantasmas = [...doMapa].filter((r) => !doCodigo.has(r)).sort()
    expect(
      fantasmas,
      'o mapa descreve rota que o codigo nao tem — quem ler vai integrar com o que nao existe'
    ).toEqual([])
  })
})
