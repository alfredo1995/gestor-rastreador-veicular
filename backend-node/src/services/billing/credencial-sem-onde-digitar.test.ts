import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { codigoDe } from '../../test-support/sem-comentarios.js'
import { GATEWAYS } from './registro.js'

/**
 * COLUNA QUE O CARREGADOR LE TEM DE SER PEDIDA NA TELA.
 *
 * ─── O defeito que isto impede, achado em 16/09/2026 ─────────────────
 *
 * `carregarConfigInter` le `integ.usuario` desde 23/08/2026 e o cliente HTTP
 * manda esse valor no cabecalho `x-conta-corrente`. So que `usuario` nunca
 * esteve em `registro.credenciais` do Inter — e `gravarCredencialDeCobranca`
 * **recusa pelo nome** todo campo fora daquela lista:
 *
 *     Banco Inter nao usa usuario — o adaptador nunca leria esse campo.
 *
 * Ou seja: um campo que o adaptador LE, gravado numa coluna que existe, e que
 * nenhuma tela do sistema tinha como preencher. Nao ha erro em lugar nenhum —
 * o valor simplesmente fica nulo e o cabecalho nao sai.
 *
 * O custo aparece so em uma configuracao especifica, e por isso ninguem
 * procuraria: quando a aplicacao do Inter tem acesso a MAIS DE UMA conta
 * corrente, ele recusa toda requisicao sem o cabecalho. A recusa fala de
 * conta, nao de credencial, e o unico conserto seria um `UPDATE` no banco.
 *
 * ─── E a terceira vez desta MESMA forma ──────────────────────────────
 *
 * O `url` da Cora e do Inter (15/09/2026, guarda irma em
 * `ambiente-escolhivel.test.ts`) e o numero do endereco da empresa
 * (v6.8.50) sao o mesmo defeito: a tela parece completa porque mostra varios
 * campos, entao ninguem procura o que falta. A diferenca entre esquecimento e
 * decisao nao aparece na tela — as duas tem exatamente a mesma cara.
 *
 * ─── Por que a pergunta e feita ao CODIGO e ao SCHEMA ────────────────
 *
 * Uma lista de colunas escrita aqui seria uma terceira copia do mesmo fato, e
 * copia contra copia concorda quando as duas esquecem a mesma coluna — foi
 * assim que cinco testes verdes conviveram com o numero do endereco faltando
 * em quatro lugares. Entao:
 *
 *   quais colunas existem   -> `prisma/schema.postgres.prisma`
 *   quais o gateway le      -> o proprio `*-config.ts`, sem comentarios
 *   quais a tela pede       -> `registro.credenciais`
 *
 * Gateway novo, ou coluna nova lida por um carregador, nasce coberto.
 *
 * ─── O que ela de proposito NAO cobra: `url` ─────────────────────────
 *
 * Nao por ser menos importante — por ter guarda PROPRIA, mais exigente, com
 * uma excecao deliberada que esta aqui nao saberia respeitar: o Mercado Pago
 * le `integ.url` e NAO deve pedi-la, porque ali o ambiente sai da credencial
 * (`TEST-`) e o campo nao mudaria nada. Cobrar a url nos dois lugares faria
 * esta guarda reprovar uma decisao que a irma tomou de propósito.
 */

/** A coluna com guarda propria (`ambiente-escolhivel.test.ts`). */
const COM_GUARDA_PROPRIA = new Set(['url'])

const RAIZ_BILLING = join(process.cwd(), 'src', 'services', 'billing')
const SCHEMA = join(process.cwd(), 'prisma', 'schema.postgres.prisma')

/**
 * As colunas de `tenant_integrations`, lidas do schema.
 *
 * Do schema, e nao de uma lista minha: a tabela e que decide o que existe, e
 * uma copia aqui aprovaria `integ.contaCorrente` — nome plausivel de uma
 * coluna que nao ha, e que devolveria `undefined` para sempre.
 */
function colunasDaTabela(): Set<string> {
  const texto = readFileSync(SCHEMA, 'utf8')
  const bloco = /model\s+tenant_integrations\s*\{([\s\S]*?)\n\}/.exec(texto)
  if (!bloco) throw new Error('model tenant_integrations nao encontrado no schema')

  const colunas = new Set<string>()
  for (const linha of bloco[1].split('\n')) {
    const m = /^\s*([a-z_][a-z0-9_]*)\s+\S/i.exec(linha)
    if (m) colunas.add(m[1])
  }
  return colunas
}

/** Todo `.ts` de producao sob `services/billing`, inclusive em subpasta. */
function arquivosDeBilling(dir = RAIZ_BILLING, prefixo = 'src/services/billing'): string[] {
  const achados: string[] = []
  for (const nome of readdirSync(dir)) {
    const cheio = join(dir, nome)
    if (statSync(cheio).isDirectory()) {
      achados.push(...arquivosDeBilling(cheio, `${prefixo}/${nome}`))
      continue
    }
    if (!nome.endsWith('.ts') || nome.endsWith('.test.ts')) continue
    achados.push(`${prefixo}/${nome}`)
  }
  return achados
}

/**
 * Quais colunas de `tenant_integrations` cada gateway le, segundo o codigo.
 *
 * O dono sai do CAMINHO do arquivo, como na guarda irma: `inter/inter-config.ts`
 * e do Inter. Casar pelo nome evita uma tabela de-para que envelheceria junto
 * com a pasta.
 */
function colunasLidasPorGateway(): Map<string, Set<string>> {
  const colunas = colunasDaTabela()
  const chaves = GATEWAYS.map((g) => g.chave)
  const lidas = new Map<string, Set<string>>()

  for (const relativo of arquivosDeBilling()) {
    const dono = chaves.find((c) => relativo.toLowerCase().includes(c))
    if (!dono) continue

    const codigo = codigoDe(relativo)
    for (const m of codigo.matchAll(/\binteg\.([a-z_][a-z0-9_]*)/gi)) {
      const coluna = m[1]
      if (!colunas.has(coluna)) continue
      if (COM_GUARDA_PROPRIA.has(coluna)) continue
      if (!lidas.has(dono)) lidas.set(dono, new Set())
      lidas.get(dono)!.add(coluna)
    }
  }

  return lidas
}

/** A regra, aplicavel a qualquer par (lidas, declaradas) — e nao so ao de hoje. */
function semOndeDigitar(lidas: Set<string>, declaradas: readonly { campo: string }[]): string[] {
  const pedidas = new Set(declaradas.map((c) => c.campo))
  return [...lidas].filter((c) => !pedidas.has(c)).sort()
}

describe('credencial que o adaptador le precisa ter onde ser digitada', () => {
  // ─── A COLHEITA VEM ANTES DO RESULTADO ───────────────────────────
  // Guarda que colhe zero tem o mesmo verde de guarda satisfeita, e neste
  // projeto isso ja aconteceu cinco vezes. Antes de afirmar sobre as listas,
  // prove que o detector enxerga o que deveria enxergar.
  it('le as colunas da tabela a partir do schema', () => {
    const colunas = colunasDaTabela()
    expect(colunas.has('usuario')).toBe(true)
    expect(colunas.has('api_key')).toBe(true)
    expect(colunas.has('token')).toBe(true)
    // Nome plausivel que NAO existe: prova que a lista veio da tabela, e nao
    // de um `any` que aceita qualquer coisa.
    expect(colunas.has('conta_corrente')).toBe(false)
  })

  it('enxerga os carregadores lendo as colunas que eles de fato leem', () => {
    const lidas = colunasLidasPorGateway()
    expect(lidas.get('inter')).toBeDefined()
    // O Inter e o unico que precisa dos quatro segredos — se o detector
    // deixasse de casar, esta linha cairia antes de qualquer conclusao.
    for (const c of ['api_key', 'api_secret', 'token', 'senha', 'usuario']) {
      expect(lidas.get('inter')!.has(c), `inter deveria ler ${c}`).toBe(true)
    }
    expect(lidas.get('cora')!.has('api_secret')).toBe(true)
  })

  it('nenhum gateway le coluna que a tela nao pede', () => {
    const lidas = colunasLidasPorGateway()
    expect(lidas.size).toBeGreaterThan(0)

    const problemas: string[] = []
    for (const [chave, colunas] of lidas) {
      const g = GATEWAYS.find((x) => x.chave === chave)
      if (!g) continue
      for (const c of semOndeDigitar(colunas, g.credenciais)) problemas.push(`${chave}.${c}`)
    }

    expect(
      problemas,
      `${problemas.join(', ')}: o carregador le esta coluna e registro.credenciais nao a declara. ` +
        `gravarCredencialDeCobranca recusa campo nao declarado, entao NAO HA tela que preencha isso — ` +
        `o valor fica nulo para sempre e nada acusa. Declare o campo, ou pare de le-lo.`
    ).toEqual([])
  })

  // ─── A PROVA DE QUE ELA REPROVA ──────────────────────────────────
  it('reprova a lista de campos que o Inter tinha antes de 16/09/2026', () => {
    const comoEra = [
      { campo: 'api_key' }, { campo: 'api_secret' },
      { campo: 'token' }, { campo: 'senha' }, { campo: 'url' },
    ]
    const lidas = colunasLidasPorGateway().get('inter')!

    expect(semOndeDigitar(lidas, comoEra)).toEqual(['usuario'])

    const inter = GATEWAYS.find((g) => g.chave === 'inter')!
    expect(semOndeDigitar(lidas, inter.credenciais)).toEqual([])
  })

  it('a conta corrente do Inter e campo aberto, e avisa quando preencher', () => {
    // Aberto porque e um numero de conta que o operador CONFERE contra o
    // Internet Banking — segredo nao volta para a tela, e um campo que nao se
    // pode ler e um campo que nao se pode corrigir.
    //
    // E o aviso e metade da correcao: preenchido a toa, com a conta errada, o
    // Inter recusa TODAS as chamadas — e a recusa fala de conta, nao de
    // credencial. Em branco, ele usa a conta unica da aplicacao.
    const inter = GATEWAYS.find((g) => g.chave === 'inter')!
    const conta = inter.credenciais.find((c) => c.campo === 'usuario')!
    expect(conta.segredo).toBe(false)
    expect((conta.ajuda ?? '').toLowerCase()).toContain('mais de uma conta')
  })
})
