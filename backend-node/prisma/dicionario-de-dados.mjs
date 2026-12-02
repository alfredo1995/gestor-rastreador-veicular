/**
 * GERA O DICIONARIO DE DADOS A PARTIR DOS SCHEMAS. NAO EDITE A SAIDA.
 *
 *   node prisma/dicionario-de-dados.mjs            # escreve docs/DICIONARIO-DE-DADOS.md
 *   node prisma/dicionario-de-dados.mjs --conferir # so diz se esta defasado (usado no CI)
 *
 * ─── Por que gerado, e nao escrito ────────────────────────────────────
 *
 * A vistoria de 04/09/2026 pediu um dicionario "gerado a partir dos schemas, e
 * nao escrito a mao — documentacao copiada e documentacao que diverge". Este
 * projeto tem a cicatriz: `technical_history` ficou listada no `CLAUDE.md` da
 * v3.0 ate 27/08/2026 como tabela do sistema, e **nunca existiu** — nem no
 * schema, nem no banco. Documentacao que promete tabela inexistente e pior que
 * documentacao ausente, porque manda procurar o que nao ha.
 *
 * Gerando, isso deixa de poder acontecer: o dicionario nao consegue descrever
 * uma tabela que o schema nao tem, e nao consegue esquecer uma que ele tem. Ha
 * guarda (`config/dicionario-de-dados.test.ts`) que reprova saida defasada.
 *
 * ─── De onde sai cada coisa ───────────────────────────────────────────
 *
 *   estrutura      prisma/schema.postgres.prisma (o banco de PRODUCAO)
 *   o "por que"    os comentarios `///` do proprio schema — 135 deles, e
 *                  varios carregam o defeito real que originou a coluna
 *   sensibilidade  modules/privacidade/sensibilidade.catalogo.ts
 *   dado pessoal   modules/privacidade/dados-pessoais.catalogo.ts
 *
 * Nada e digitado aqui. O texto deste arquivo e so a moldura.
 *
 * ─── Por que le o schema do PostgreSQL, e nao os dois ─────────────────
 *
 * Porque o dicionario descreve o banco que esta no ar. O MariaDB e plano de
 * volta desde 19/08/2026 e nao recebe escrita; gerar um dicionario que some os
 * dois descreveria um banco que nao existe em lugar nenhum. Ha guarda separada
 * (`config/`) para os dois schemas nao divergirem.
 *
 * ─── Por que `node` puro, sem TypeScript ──────────────────────────────
 *
 * Igual aos outros `prisma/*.mjs`: precisa rodar sem build. Os dois catalogos
 * sao lidos como TEXTO, e nao importados — e ha guarda cobrando que o que este
 * arquivo extrai bata com o que os modulos exportam de verdade.
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const RAIZ_BACKEND = path.resolve(AQUI, '..')
const RAIZ_REPO = path.resolve(RAIZ_BACKEND, '..')

const SCHEMA = path.join(RAIZ_BACKEND, 'prisma', 'schema.postgres.prisma')
const CAT_PESSOAL = path.join(RAIZ_BACKEND, 'src/modules/privacidade/dados-pessoais.catalogo.ts')
const CAT_SENSIVEL = path.join(RAIZ_BACKEND, 'src/modules/privacidade/sensibilidade.catalogo.ts')
export const DESTINO = path.join(RAIZ_REPO, 'docs', 'DICIONARIO-DE-DADOS.md')

// ─────────────────────────────────────────────────────────────────────
// Leitura do schema
// ─────────────────────────────────────────────────────────────────────

/**
 * Um modelo do schema, com o comentario `///` que vem antes dele e o de cada
 * coluna.
 *
 * O `///` e o que faz este dicionario valer alguma coisa. Sem ele a saida
 * seria uma lista de nomes e tipos, que qualquer um obtem com `\\d` no psql —
 * e nenhum deles diz POR QUE a coluna existe.
 */
function lerSchema() {
  const fonte = fs.readFileSync(SCHEMA, 'utf8').replace(/\r\n?/g, '\n')
  const linhas = fonte.split('\n')
  const modelos = []

  let docPendente = []
  let atual = null

  for (const linha of linhas) {
    const doc = linha.match(/^\s*\/\/\/ ?(.*)$/)
    if (doc) {
      docPendente.push(doc[1])
      continue
    }

    const abre = linha.match(/^model (\w+) \{/)
    if (abre) {
      atual = { modelo: abre[1], tabela: abre[1], doc: docPendente, colunas: [], indices: [] }
      docPendente = []
      continue
    }

    if (atual && /^\}/.test(linha)) {
      modelos.push(atual)
      atual = null
      docPendente = []
      continue
    }

    if (!atual) {
      docPendente = []
      continue
    }

    // O nome REAL da tabela. Sem isto o dicionario listaria o nome do modelo
    // Prisma, e quem for ao psql nao acharia a tabela.
    const mapa = linha.match(/@@map\("([^"]+)"\)/)
    if (mapa) {
      atual.tabela = mapa[1]
      docPendente = []
      continue
    }

    const indice = linha.match(/^\s*@@(unique|index|id)\((.+)\)\s*$/)
    if (indice) {
      atual.indices.push({ tipo: indice[1], corpo: indice[2] })
      docPendente = []
      continue
    }

    const col = linha.match(/^ {2}(\w+)\s+(\S+)(.*)$/)
    if (col) {
      const [, nome, tipoBruto, resto] = col
      atual.colunas.push({
        nome,
        tipo: tipoBruto.replace(/\?$/, ''),
        opcional: tipoBruto.endsWith('?'),
        tipoNoBanco: (resto.match(/@db\.(\w+(?:\([^)]*\))?)/) || [])[1] ?? null,
        chave: /@id\b/.test(resto),
        padrao: (resto.match(/@default\(([^)]*)\)/) || [])[1] ?? null,
        doc: docPendente,
      })
      docPendente = []
      continue
    }

    if (linha.trim() === '') docPendente = []
  }

  return modelos
}

// ─────────────────────────────────────────────────────────────────────
// Leitura dos catalogos (como TEXTO — ver o cabecalho)
// ─────────────────────────────────────────────────────────────────────

/** { tabela -> [colunas com dado pessoal] } */
function lerCatalogoPessoal() {
  const fonte = fs.readFileSync(CAT_PESSOAL, 'utf8')
  const mapa = new Map()
  for (const bloco of fonte.matchAll(/tabela:\s*'([^']+)'([\s\S]*?)campos:\s*\[([\s\S]*?)\]/g)) {
    const campos = [...bloco[3].matchAll(/'([^']+)'/g)].map((m) => m[1])
    mapa.set(bloco[1], campos)
  }
  return mapa
}

/** { tabela -> { coluna: motivo } } */
function lerCatalogoSegredos() {
  const fonte = fs.readFileSync(CAT_SENSIVEL, 'utf8')
  const bloco = fonte.match(/export const SEGREDOS[^=]*=\s*\{([\s\S]*?)\n\}/)
  if (!bloco) throw new Error('nao achei SEGREDOS em sensibilidade.catalogo.ts')

  const mapa = new Map()
  for (const tab of bloco[1].matchAll(/^ {2}(\w+):\s*\{([\s\S]*?)^ {2}\},?$/gm)) {
    const colunas = new Map()
    for (const c of tab[2].matchAll(/^ {4}(\w+):\s*\n?\s*((?:'[^']*'(?:\s*\+\s*)?\s*)+)/gm)) {
      const motivo = [...c[2].matchAll(/'([^']*)'/g)].map((m) => m[1]).join('')
      colunas.set(c[1], motivo)
    }
    mapa.set(tab[1], colunas)
  }
  return mapa
}

const PADRAO_FINANCEIRO =
  /^(valor|preco|saldo|total|multa|juros|desconto|comissao|recompensa|custo|tarifa|mensalidade|receita|despesa)/i
const NAO_E_FINANCEIRO = new Set(['total_parcelas', 'total_veiculos', 'total_paginas', 'total_registros'])

/** A MESMA ordem de `sensibilidade.catalogo.ts`: segredo vence pessoal. */
function nivelDe(tabela, coluna, pessoais, segredos) {
  if (segredos.get(tabela)?.has(coluna)) return 'segredo'
  if ((pessoais.get(tabela) ?? []).includes(coluna)) return 'pessoal'
  if (PADRAO_FINANCEIRO.test(coluna) && !NAO_E_FINANCEIRO.has(coluna)) return 'financeiro'
  return 'interno'
}

const SELO = {
  segredo: '🔴 segredo',
  pessoal: '🟠 pessoal',
  financeiro: '🟡 financeiro',
  interno: '—',
}

// ─────────────────────────────────────────────────────────────────────
// Montagem do documento
// ─────────────────────────────────────────────────────────────────────

const escapar = (t) => String(t).replace(/\|/g, '\\|').replace(/\n/g, ' ')

function gerar() {
  const modelos = lerSchema().sort((a, b) => a.tabela.localeCompare(b.tabela))
  const pessoais = lerCatalogoPessoal()
  const segredos = lerCatalogoSegredos()

  const totalColunas = modelos.reduce((s, m) => s + m.colunas.length, 0)
  const comSegredo = modelos.filter((m) => segredos.has(m.tabela)).length
  const comPessoal = modelos.filter((m) => pessoais.has(m.tabela)).length
  const documentadas = modelos.filter((m) => m.doc.length > 0).length

  const L = []

  L.push('# Dicionário de dados — RASTOR')
  L.push('')
  L.push('> **Este arquivo é GERADO. Não edite à mão — sua alteração some na próxima geração.**')
  L.push('>')
  L.push('> ```')
  L.push('> node backend-node/prisma/dicionario-de-dados.mjs')
  L.push('> ```')
  L.push('>')
  L.push('> A fonte é `prisma/schema.postgres.prisma` (o banco de produção), mais os dois')
  L.push('> catálogos de `modules/privacidade/`. Para corrigir algo aqui, corrija lá — e o')
  L.push('> "por quê" de cada coluna sai dos comentários `///` do próprio schema.')
  L.push('>')
  L.push('> Ele existe porque a documentação escrita à mão já mentiu: `technical_history`')
  L.push('> ficou listada como tabela do sistema da v3.0 até 27/08/2026 e **nunca existiu**.')
  L.push('> Gerado, o dicionário não consegue descrever tabela que não há, nem esquecer')
  L.push('> tabela que há.')
  L.push('')

  L.push('## O tamanho do modelo')
  L.push('')
  L.push('| | |')
  L.push('|---|---|')
  L.push(`| Tabelas | **${modelos.length}** |`)
  L.push(`| Colunas | **${totalColunas}** |`)
  L.push(`| Tabelas com o "por quê" escrito no schema | ${documentadas} |`)
  L.push(`| Tabelas com dado pessoal | ${comPessoal} |`)
  L.push(`| Tabelas que guardam credencial | ${comSegredo} |`)
  L.push('')

  L.push('## Como ler a coluna "sensibilidade"')
  L.push('')
  L.push('| Marca | O que significa | Pode sair num relatório? |')
  L.push('|---|---|---|')
  L.push(`| ${SELO.segredo} | Credencial: chave de gateway, token, hash de senha | **Nunca.** Nem em log, nem em print, nem em dossiê de LGPD |`)
  L.push(`| ${SELO.pessoal} | Dado de pessoa — ver \`dados-pessoais.catalogo.ts\` | Sim, com base legal. É o que o titular pede no art. 18 |`)
  L.push(`| ${SELO.financeiro} | Valor, comissão, saldo | Sim para quem é da empresa. É para isso que o sistema existe |`)
  L.push(`| ${SELO.interno} | O resto | Sim |`)
  L.push('')
  L.push('Segredo vence pessoal: `users.senha` identifica a pessoa **e** é credencial, e sai')
  L.push('classificado como segredo — senão apareceria no dossiê que o titular pede e que vai')
  L.push('para fora.')
  L.push('')

  L.push('## Índice')
  L.push('')
  L.push('| Tabela | O que é | Colunas | Sensibilidade |')
  L.push('|---|---|---|---|')
  for (const m of modelos) {
    const resumo = m.doc.find((l) => l.trim().length > 0) ?? ''
    const niveis = new Set(m.colunas.map((c) => nivelDe(m.tabela, c.nome, pessoais, segredos)))
    const marcas = ['segredo', 'pessoal', 'financeiro'].filter((n) => niveis.has(n)).map((n) => SELO[n])
    const alvo = m.tabela.replace(/_/g, '-')
    L.push(
      `| [\`${m.tabela}\`](#${alvo}) | ${escapar(resumo) || '—'} | ${m.colunas.length} | ${marcas.join(' ') || '—'} |`,
    )
  }
  L.push('')

  L.push('---')
  L.push('')
  L.push('## As tabelas')
  L.push('')

  for (const m of modelos) {
    L.push(`### \`${m.tabela}\``)
    L.push('')
    if (m.modelo !== m.tabela) L.push(`*Modelo Prisma: \`${m.modelo}\`.*`)
    if (m.doc.length) {
      L.push('')
      for (const linha of m.doc) L.push(linha.length ? `> ${linha}` : '>')
      L.push('')
    } else {
      L.push('')
      L.push('*Sem comentário no schema.*')
      L.push('')
    }

    L.push('| Coluna | Tipo | Nulo | Sensibilidade | Observação |')
    L.push('|---|---|---|---|---|')
    for (const c of m.colunas) {
      const nivel = nivelDe(m.tabela, c.nome, pessoais, segredos)
      const motivo =
        nivel === 'segredo'
          ? segredos.get(m.tabela).get(c.nome)
          : c.doc.join(' ')
      const tipo = c.tipoNoBanco ? `${c.tipo} (${c.tipoNoBanco})` : c.tipo
      const marcas = [c.chave ? '🔑' : '', c.padrao ? `padrão \`${c.padrao}\`` : ''].filter(Boolean).join(' ')
      L.push(
        `| \`${c.nome}\` | ${tipo} | ${c.opcional ? 'sim' : 'não'} | ${SELO[nivel]} | ${escapar([marcas, motivo].filter(Boolean).join(' · ')) || '—'} |`,
      )
    }
    L.push('')

    if (m.indices.length) {
      L.push('**Índices:**')
      L.push('')
      for (const i of m.indices) L.push(`- \`@@${i.tipo}(${escapar(i.corpo)})\``)
      L.push('')
    }
  }

  return L.join('\n') + '\n'
}

// ─────────────────────────────────────────────────────────────────────

export function gerarDicionario() {
  return gerar()
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('dicionario-de-dados.mjs')) {
  const conteudo = gerar()
  const conferir = process.argv.includes('--conferir')

  if (conferir) {
    const atual = fs.existsSync(DESTINO) ? fs.readFileSync(DESTINO, 'utf8') : ''
    if (atual.replace(/\r\n?/g, '\n') !== conteudo) {
      console.error('DEFASADO: docs/DICIONARIO-DE-DADOS.md nao corresponde aos schemas.')
      console.error('Rode: node backend-node/prisma/dicionario-de-dados.mjs')
      process.exit(1)
    }
    console.log('dicionario em dia.')
  } else {
    fs.mkdirSync(path.dirname(DESTINO), { recursive: true })
    fs.writeFileSync(DESTINO, conteudo)
    console.log(`escrito: ${path.relative(RAIZ_REPO, DESTINO)} (${conteudo.split('\n').length} linhas)`)
  }
}
