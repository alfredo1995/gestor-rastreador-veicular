/**
 * Confere o catalogo de tutoriais em video contra o codigo e contra o git.
 *
 * ─── O defeito que este script existe para impedir ────────────────────
 *
 * Video envelhece SOZINHO. A tela muda, o video continua no ar, e o tutorial
 * passa a ensinar com confianca um caminho que nao existe mais — o que e pior
 * do que nao ter tutorial nenhum, porque o usuario confia no que assistiu. E
 * exatamente assim que quase todo tutorial em video de sistema interno morre
 * em um ano: ninguem tem como saber que ele ficou errado.
 *
 * O git sabe. Cada item do catalogo declara QUAIS paginas ele mostra e a data
 * em que essas paginas estavam quando o video foi gravado; aqui a data e
 * comparada com `git log -1` de cada pagina. Se a tela mudou depois, o video
 * esta desatualizado e isto reprova, dizendo qual.
 *
 * Confere tambem o que so aparece quando se olha o conjunto:
 *   - rota declarada que nao existe no `App.jsx` (erro de digitacao no slug);
 *   - pagina declarada que nao existe mais no disco (tela renomeada);
 *   - perfil que nao existe no sistema;
 *   - slug repetido;
 *   - arquivo de video que o catalogo promete e que nao esta na pasta local
 *     de trabalho (aviso, nao erro: em producao ele vive no volume);
 *   - peso total acima do teto — a conta do 4G da oficina, nao a do escritorio;
 *   - tutorial marcado como animacao SEM cenas escritas (botao que abriria o
 *     player vazio), e cena escrita que nao esta no catalogo (trabalho que
 *     ninguem ve);
 *   - tipo de cena que o player nao sabe desenhar;
 *   - fala com tempo depois do fim da propria cena: ela nunca apareceria, e
 *     esse e o erro mais facil de cometer ao encurtar uma cena.
 *
 * ─── Estado em 23/09/2026 ─────────────────────────────────────────────
 *
 * Os 15 tutoriais existem como ANIMACAO (cenas em `cenas.js`), nenhum video
 * foi gravado, e nada esta ligado no painel: o dono pediu para preparar e nao
 * implementar. Neste estado o script informa o que falta e sai com 0 —
 * catalogo sem video nao e defeito, e ainda nao ha nada no ar para mentir.
 *
 * Uso, de `frontend/`:
 *   npm run conferir:tutoriais
 *   npm run conferir:tutoriais -- --estrito   # sem video gravado tambem reprova
 */

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TUTORIAIS, TETO_DE_PESO_MB, FORMATOS } from '../src/tutoriais/catalogo.js'
import { TUTORIAIS as CENAS } from '../src/tutoriais/cenas.js'

const AQUI = dirname(fileURLToPath(import.meta.url))
const FRONTEND = resolve(AQUI, '..')
const RAIZ = resolve(FRONTEND, '..')
const APP_JSX = join(FRONTEND, 'src/App.jsx')
/** Onde os videos ficam na maquina de trabalho, se alguem tiver copiado. */
const PASTA_LOCAL = join(RAIZ, 'midia/tutoriais')

const estrito = process.argv.includes('--estrito')

/** Os tipos de cena que o player sabe desenhar (ver o cabecalho de `cenas.js`). */
const TIPOS_DE_CENA = new Set(['comparacao', 'corrente', 'fichas', 'juncao', 'passos', 'estado', 'aviso', 'tela'])

/** Perfis que o sistema realmente tem (ver `CLAUDE.md` e `middleware/profile.ts`). */
const PERFIS = new Set([
  'super_admin', 'admin', 'financeiro', 'supervisor', 'vendedor', 'instalador', 'suporte',
])

const erros = []
const avisos = []

function dataDoUltimoCommit(caminhoRelativo) {
  try {
    const saida = execFileSync(
      'git',
      ['log', '-1', '--format=%cd', '--date=short', '--', caminhoRelativo],
      { cwd: RAIZ, encoding: 'utf8' },
    ).trim()
    return saida || null
  } catch {
    return null
  }
}

const rotasDoApp = new Set()
if (existsSync(APP_JSX)) {
  const app = readFileSync(APP_JSX, 'utf8')
  for (const m of app.matchAll(/path="([^"]+)"/g)) rotasDoApp.add(m[1].startsWith('/') ? m[1] : `/${m[1]}`)
  rotasDoApp.add('/')
} else {
  avisos.push('App.jsx nao encontrado — as rotas nao foram conferidas.')
}

const vistos = new Set()
let pesoTotal = 0
const desatualizados = []
const semArquivo = []

for (const t of TUTORIAIS) {
  const onde = `${t.slug}`

  if (vistos.has(t.slug)) erros.push(`${onde}: slug repetido no catalogo.`)
  vistos.add(t.slug)

  if (rotasDoApp.size && !rotasDoApp.has(t.rota)) {
    erros.push(`${onde}: rota "${t.rota}" nao existe no App.jsx.`)
  }

  for (const p of t.perfis) {
    if (!PERFIS.has(p)) erros.push(`${onde}: perfil "${p}" nao existe no sistema.`)
  }

  if (!t.paginas?.length) {
    erros.push(`${onde}: nao declara nenhuma pagina em "paginas" — a guarda de envelhecimento fica cega.`)
    continue
  }

  for (const pagina of t.paginas) {
    if (!existsSync(join(RAIZ, pagina))) {
      erros.push(`${onde}: a pagina "${pagina}" nao existe mais (tela renomeada ou removida?).`)
      continue
    }
    const mudouEm = dataDoUltimoCommit(pagina)
    if (!mudouEm) {
      avisos.push(`${onde}: nao consegui ler a data de "${pagina}" no git.`)
      continue
    }
    if (mudouEm > t.telaMudouEm) {
      desatualizados.push({ slug: t.slug, pagina, mudouEm, carimbo: t.telaMudouEm, gravado: Boolean(t.arquivo) })
    }
  }

  if (!t.arquivo) {
    semArquivo.push(t.slug)
    continue
  }

  if (existsSync(PASTA_LOCAL)) {
    const caminho = join(PASTA_LOCAL, t.arquivo)
    if (!existsSync(caminho)) {
      avisos.push(`${onde}: "${t.arquivo}" nao esta em midia/tutoriais/ (em producao ele vive no volume).`)
    } else {
      const mb = statSync(caminho).size / 1024 / 1024
      pesoTotal += mb
      if (mb > 5) avisos.push(`${onde}: ${mb.toFixed(1)} MB — acima dos 5 MB por video (4G da oficina).`)
    }
  }
}

if (existsSync(PASTA_LOCAL) && pesoTotal > TETO_DE_PESO_MB) {
  erros.push(`peso total ${pesoTotal.toFixed(1)} MB acima do teto de ${TETO_DE_PESO_MB} MB.`)
}

// ─── As cenas: conteudo sem catalogo, e catalogo sem conteudo ─────────
//
// Os dois arquivos existem separados de proposito — o catalogo diz ONDE o
// tutorial aparece, as cenas dizem O QUE ele mostra. Separados, eles podem
// divergir em silencio: tutorial no catalogo sem cena nenhuma vira botao que
// abre o player vazio, e cena sem catalogo e trabalho escrito que ninguem ve.

const porSlug = new Map(CENAS.map((c) => [c.slug, c]))
let cenasTotal = 0
let duracaoTotal = 0

for (const t of TUTORIAIS) {
  if (!FORMATOS.includes(t.formato)) {
    erros.push(`${t.slug}: formato "${t.formato}" desconhecido (use ${FORMATOS.join(' ou ')}).`)
  }
  if (t.formato !== 'animacao') continue

  const anim = porSlug.get(t.slug)
  if (!anim) {
    erros.push(`${t.slug}: marcado como animacao e nao tem cenas em cenas.js.`)
    continue
  }

  let dur = 0
  anim.cenas.forEach((c, i) => {
    cenasTotal++
    dur += c.dur
    if (!TIPOS_DE_CENA.has(c.tipo)) {
      erros.push(`${t.slug} cena ${i + 1}: tipo "${c.tipo}" nao existe no player.`)
    }
    // Fala depois do fim da cena nunca aparece: o player troca de cena antes.
    for (const f of c.falas || []) {
      if (f.t >= c.dur) {
        erros.push(`${t.slug} cena ${i + 1}: fala em ${f.t}s, mas a cena dura ${c.dur}s — ela nunca seria lida.`)
      }
    }
    if (!(c.falas || []).length) {
      avisos.push(`${t.slug} cena ${i + 1}: sem falas — a cena passa muda (nao ha audio).`)
    }
  })
  duracaoTotal += dur

  // O alvo do catalogo e uma promessa exibida no botao ("Tutorial · 2:30").
  const [mm, ss] = String(t.duracaoAlvo || '0:00').split(':').map(Number)
  const alvo = mm * 60 + ss
  if (alvo && Math.abs(dur - alvo) > alvo * 0.25) {
    avisos.push(`${t.slug}: cenas somam ${dur}s, e o catalogo promete ${t.duracaoAlvo}.`)
  }
}

for (const c of CENAS) {
  if (!TUTORIAIS.some((t) => t.slug === c.slug)) {
    erros.push(`cenas.js tem "${c.slug}", que nao existe no catalogo — conteudo escrito que ninguem ve.`)
  }
}

// ─── Relatorio ────────────────────────────────────────────────────────

console.log('CATALOGO DE TUTORIAIS EM VIDEO\n')
console.log(`  itens no catalogo ............. ${TUTORIAIS.length}`)
console.log(`  gravados ...................... ${TUTORIAIS.length - semArquivo.length}`)
console.log(`  abrem sozinhos (1a visita) .... ${TUTORIAIS.filter((t) => t.abreSozinho).length}`)
console.log(`  animacoes com cenas escritas .. ${TUTORIAIS.filter((t) => t.formato === 'animacao' && porSlug.has(t.slug)).length}`)
console.log(`  cenas no total ................ ${cenasTotal} (${Math.round(duracaoTotal / 60)} min de tutorial)`)
if (existsSync(PASTA_LOCAL)) console.log(`  peso local .................... ${pesoTotal.toFixed(1)} MB de ${TETO_DE_PESO_MB} MB`)

// Um tutorial sem arquivo de video NAO esta faltando: os 15 sao animacao.
// O que falta de verdade e o que nao tem nem cena escrita nem arquivo.
const semNada = semArquivo.filter((slug) => {
  const t = TUTORIAIS.find((x) => x.slug === slug)
  return !(t.formato === 'animacao' && porSlug.has(slug))
})
if (semNada.length) {
  console.log(`\n  sem conteudo nenhum (${semNada.length}):`)
  for (const s of semNada) console.log(`    ${s}`)
}

if (desatualizados.length) {
  console.log('\n  TELA MUDOU DEPOIS DO CARIMBO:')
  for (const d of desatualizados) {
    const marca = d.gravado ? 'VIDEO DESATUALIZADO' : 'so o carimbo (video nao existe)'
    console.log(`    ${d.slug}: ${d.pagina} mudou em ${d.mudouEm}, carimbo diz ${d.carimbo} — ${marca}`)
  }
  console.log('\n    Conserto: reveja o video; se continua verdadeiro, carimbe a data nova em')
  console.log('    `telaMudouEm`. Se nao, regrave e suba o -vN do nome do arquivo.')
}

for (const a of avisos) console.log(`\n  aviso: ${a}`)
for (const e of erros) console.log(`\n  ERRO: ${e}`)

// Video GRAVADO com tela mais nova e defeito; carimbo velho sem video ainda
// nao mente para ninguem — no modo estrito, os dois reprovam.
const desatualizadosQueImportam = desatualizados.filter((d) => d.gravado || estrito)

if (erros.length || desatualizadosQueImportam.length) {
  console.log(`\nREPROVADO: ${erros.length} erro(s), ${desatualizadosQueImportam.length} tutorial(is) desatualizado(s).`)
  process.exit(1)
}

console.log('\nOK: catalogo, cenas e codigo coerentes.')
if (semArquivo.length === TUTORIAIS.length) {
  console.log('    (nenhum video GRAVADO — os 15 sao animacao, e nada esta ligado no painel)')
}
