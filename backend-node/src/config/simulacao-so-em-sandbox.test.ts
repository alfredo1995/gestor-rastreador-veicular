/**
 * Script que inventa dado nao roda em empresa de verdade.
 *
 * ─── O defeito que originou esta guarda ───────────────────────────────
 *
 * Em 28/08/2026 `scripts/simular-empresa.mjs` rodou contra a empresa 2 —
 * COMERCIAL J PERES / APOLLOSAT, real, 110 clientes e 403 placas. Ele arbitrou
 * preco por faixa de porte de frota e gravou em 393 placas. O faturamento gerou
 * 96 faturas em cima disso e a emissao mandou 32 ao Asaas, com e-mail
 * automatico a cada uma. Trinta e dois clientes reais — inclusive uma
 * prefeitura — receberam boleto de um valor que ninguem negociou, e a empresa
 * avisou a base inteira que a propria cobranca dela era tentativa de golpe.
 *
 * O script tinha `Number(process.env.BASE_TENANT ?? 2)`: o padrao era a real.
 *
 * ─── Por que a trava anterior nao pegou ───────────────────────────────
 *
 * Ela EXISTIA, em dois dos cinco scripts, escrita como `if (TENANT === 2)`.
 * Certa na intencao, errada no mecanismo: lista de id envelhece. A segunda
 * empresa real a ser cadastrada nasce fora da lista e nenhum script a recusa —
 * e as tres empresas de teste criadas em 28/08 ja tinham provado que a base
 * cresce. Por isso esta guarda REPROVA a volta desse formato: nao basta ter
 * alguma trava, tem de ser a que nao envelhece.
 *
 * ─── O que ela afirma ─────────────────────────────────────────────────
 *
 * Todo script que escreve dado inventado chama `exigirSandbox`, que pergunta a
 * `tenants.ambiente` — com sandbox sendo opt-in, para empresa nova nascer
 * protegida.
 *
 * Como as outras guardas de texto deste projeto, ela afirma sobre a COLHEITA
 * antes de afirmar sobre o resultado: guarda que varre zero arquivo tem o mesmo
 * verde de guarda satisfeita, e ja nasceu cega quatro vezes aqui.
 */

import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { semComentarios } from '../test-support/sem-comentarios.js'

const SCRIPTS = join(process.cwd(), 'scripts')

/**
 * Os scripts que ESCREVEM dado inventado.
 *
 * Nomeados um a um, e nao detectados por heuristica: a lista e curta, e um
 * detector do tipo "tem POST" incluiria qualquer roteiro de leitura e faria a
 * guarda gritar a toa — guarda que grita a toa e desligada.
 *
 * `criar-empresas-de-teste.mjs` fica de FORA de proposito: ele CRIA a empresa
 * (como super_admin, sem tenant), entao nao ha `tenants.ambiente` para
 * perguntar antes de ela existir. Quem ele cria e sandbox por construcao.
 */
const QUE_INVENTAM_DADO = [
  'simular-empresa.mjs',
  'base-simulada.mjs',
  'fluxo-simulado.mjs',
  'aceite-ponta-a-ponta.mjs',
  'aceite-segunda-leva.mjs',
  // Este e o unico da lista que alcanca um BANCO: cada emissao vira cobranca
  // registrada na Cora. Alem da trava de sandbox, ele tem a propria
  // (`exigirStage`), porque as duas perguntas sao diferentes — "posso inventar
  // dado nesta empresa?" e "isto vai virar boleto no mundo?".
  'exercicio-cora.mjs',
  // Mesmo caso da Cora, com um agravante: a cobranca v3 do Inter NAO tem chave
  // de idempotencia, entao uma segunda emissao da mesma fatura vira um SEGUNDO
  // boleto vivo — e o cadastro dele aparece no DDA do sacado.
  'exercicio-inter.mjs',
]

function ler(nome: string): string {
  return semComentarios(readFileSync(join(SCRIPTS, nome), 'utf8'))
}

describe('simulacao so em sandbox', () => {
  it('a colheita existe — os scripts estao onde a guarda procura', () => {
    expect(existsSync(SCRIPTS)).toBe(true)
    const naPasta = readdirSync(SCRIPTS).filter((f) => f.endsWith('.mjs'))
    expect(naPasta.length).toBeGreaterThan(0)

    // O script que causou o incidente TEM de estar entre os varridos. Sem esta
    // linha, renomea-lo faria a guarda passar varrendo os outros quatro.
    expect(QUE_INVENTAM_DADO).toContain('simular-empresa.mjs')
    for (const nome of QUE_INVENTAM_DADO) {
      expect(naPasta, `${nome} sumiu da pasta scripts/`).toContain(nome)
    }
  })

  it('a trava existe como modulo, e nao copiada em cada script', () => {
    expect(existsSync(join(SCRIPTS, 'exigir-sandbox.mjs'))).toBe(true)
    const fonte = ler('exigir-sandbox.mjs')
    // Ela pergunta a EMPRESA, e nao a uma lista escrita no codigo.
    expect(fonte).toContain('ambiente')
    expect(fonte).toContain('sandbox')
    // E falha fechada: recusa tambem quando nao consegue responder.
    expect(fonte).toMatch(/catch/)
    expect(fonte).toMatch(/process\.exit\(1\)/)
  })

  it('todo script que inventa dado chama exigirSandbox', () => {
    for (const nome of QUE_INVENTAM_DADO) {
      const fonte = ler(nome)
      expect(fonte, `${nome} nao importa a trava`).toContain('exigir-sandbox.mjs')
      expect(fonte, `${nome} importa a trava e nao a CHAMA`).toMatch(/await\s+exigirSandbox\s*\(/)
    }
  })

  it('a chamada vem ANTES de qualquer escrita — junto da autenticacao', () => {
    for (const nome of QUE_INVENTAM_DADO) {
      const fonte = ler(nome)
      const trava = fonte.search(/await\s+exigirSandbox\s*\(/)
      // Nenhuma escrita acontece sem token: travar antes de o token ser
      // emitido cobre o script inteiro, sem depender de achar cada POST.
      const token = fonte.search(/TOKEN\s*=\s*await\s+encode\s*\(/)
      expect(trava, `${nome}: trava nao encontrada`).toBeGreaterThan(-1)
      expect(token, `${nome}: emissao de token nao encontrada`).toBeGreaterThan(-1)
      expect(trava, `${nome}: a trava vem DEPOIS do token`).toBeLessThan(token)
    }
  })

  it('nenhum script volta a travar por id fixo', () => {
    for (const nome of QUE_INVENTAM_DADO) {
      const fonte = ler(nome)
      // `if (TENANT === 2)` e formas proximas. O problema nao e o numero 2: e
      // comparar a empresa com uma constante, que nao acompanha a base crescer.
      expect(fonte, `${nome} voltou a comparar TENANT com um id fixo`)
        .not.toMatch(/TENANT\s*===?\s*\d+/)
    }
  })

  it('nenhum script tem empresa de producao como padrao', () => {
    // `?? 2` era o padrao de simular-empresa.mjs, e apontava para a real.
    // Sandbox conhecidos (0, 1, 3, 4, 5) seguem valendo como padrao; o que a
    // guarda impede e um padrao que ninguem declarou como descartavel.
    const SANDBOX_CONHECIDOS = new Set(['0', '1', '3', '4', '5'])
    for (const nome of QUE_INVENTAM_DADO) {
      const fonte = ler(nome)
      const m = /BASE_TENANT\s*\?\?\s*(\d+)/.exec(fonte)
      if (!m) continue
      expect(SANDBOX_CONHECIDOS.has(m[1]), `${nome} tem BASE_TENANT padrao ${m[1]}, que nao e sandbox`).toBe(true)
    }
  })

  it('a coluna que a trava consulta existe nos DOIS schemas', () => {
    // Trava que consulta coluna inexistente falha fechada — e correto, e
    // inutil: nenhum script rodaria. Os dois dialetos precisam declara-la.
    for (const schema of ['schema.prisma', 'schema.postgres.prisma']) {
      const fonte = readFileSync(join(process.cwd(), 'prisma', schema), 'utf8')
      expect(fonte, `${schema} nao declara tenants.ambiente`).toMatch(/ambiente\s+String\s+@default\("producao"\)/)
    }
  })

  it('o delta que cria a coluna existe e roda nos dois bancos', () => {
    const delta = join(process.cwd(), 'prisma', 'sql', '2026-09-01-empresa-sandbox-ou-producao.sql')
    expect(existsSync(delta)).toBe(true)
    const fonte = readFileSync(delta, 'utf8')
    expect(fonte).toMatch(/^-- dialeto: ambos/m)
    expect(fonte).toContain('ADD COLUMN IF NOT EXISTS ambiente')
    // A empresa 2 NAO pode ser marcada como sandbox pelo delta.
    const marca = /UPDATE tenants SET ambiente = 'sandbox' WHERE id IN \(([^)]*)\)/.exec(fonte)
    expect(marca, 'o delta nao marca sandbox nenhum').not.toBeNull()
    const ids = marca![1].split(',').map((s) => s.trim())
    expect(ids, 'o delta marcaria a empresa REAL como sandbox').not.toContain('2')
  })
})
