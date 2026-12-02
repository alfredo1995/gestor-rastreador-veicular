/**
 * Cruza o mapa de modulos com quem consome cada um:
 *   fanIn    outros modulos do backend que importam este
 *   web      o painel React chama alguma rota deste modulo
 *   mobile   o app React Native chama alguma rota deste modulo
 *   sidebar  aparece no menu do painel (ou seja, o usuario acha sozinho)
 *
 * Um modulo com fanIn 0, sem web e sem mobile nao tem nenhum consumidor
 * conhecido — e o candidato obvio a sair. Um com fanIn > 0 nao pode sair
 * sozinho, mesmo que ninguem clique nele.
 */
import fs from 'node:fs'
import path from 'node:path'

const RAIZ = 'c:/Users/Alfredo Gomes/Documents/GitHub/rastor-v1'
const mapa = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))

function arquivos(dir, ext, acc = []) {
  if (!fs.existsSync(dir)) return acc
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) arquivos(p, ext, acc)
    else if (ext.some((x) => e.name.endsWith(x))) acc.push(p)
  }
  return acc
}

const texto = (p) => fs.readFileSync(p, 'utf8')

// --- fan-in entre modulos do backend -----------------------------------
const fontesBackend = arquivos(path.join(RAIZ, 'backend-node/src/modules'), ['.ts'])
  .filter((p) => !p.endsWith('.test.ts'))

const fanIn = {}
for (const m of mapa.modulos) fanIn[m.nome] = new Set()

for (const arq of fontesBackend) {
  const dono = path.basename(path.dirname(arq))
  const src = texto(arq)
  for (const m of mapa.modulos) {
    if (m.nome === dono) continue
    // import ... from '../<modulo>/algo.js'
    if (new RegExp(`from ['"]\\.\\./${m.nome}/`).test(src)) fanIn[m.nome].add(dono)
  }
}

// --- consumo pelo painel web e pelo app --------------------------------
const fontesWeb = arquivos(path.join(RAIZ, 'frontend/src'), ['.jsx', '.js'])
const fontesApp = arquivos(path.join(RAIZ, 'mobile/src'), ['.tsx', '.ts'])
const blobWeb = fontesWeb.map(texto).join('\n')
const blobApp = fontesApp.map(texto).join('\n')
const sidebar = fs.existsSync(path.join(RAIZ, 'frontend/src/components/Sidebar.jsx'))
  ? texto(path.join(RAIZ, 'frontend/src/components/Sidebar.jsx'))
  : ''

/** Prefixos de rota distintos que o modulo expoe: /dunning, /admin/tenants... */
function prefixos(m) {
  const s = new Set()
  for (const e of m.endpoints) {
    const partes = e.rota.replace(/^\/api\//, '').split('/')
    // /admin/tenants -> admin/tenants ; /clients/:id/vehicles -> clients
    s.add(partes[0] === 'admin' ? `${partes[0]}/${partes[1]}` : partes[0])
  }
  return [...s].filter(Boolean)
}

const chamado = (blob, pfx) =>
  pfx.some((p) => new RegExp(`['\`"]/${p}(['\`"/?])`).test(blob))

const linhas = mapa.modulos.map((m) => {
  const pfx = prefixos(m)
  return {
    modulo: m.nome,
    endpoints: m.qtdEndpoints,
    linhas: m.linhas,
    ccMax: m.cc_max,
    teste: m.temTeste,
    tabelas: m.tabelas,
    integracoes: m.integracoes,
    perfis: m.perfis,
    publico: m.publico,
    fanIn: [...fanIn[m.nome]].sort(),
    web: chamado(blobWeb, pfx),
    mobile: chamado(blobApp, pfx),
    sidebar: pfx.some((p) => new RegExp(`/${p.split('/').pop()}`).test(sidebar)),
  }
})

linhas.sort((a, b) => b.linhas - a.linhas)

console.log('modulo'.padEnd(22) + 'lin'.padStart(5) + 'end'.padStart(4)
  + '  fanIn'.padEnd(9) + ' web app menu teste')
console.log('─'.repeat(78))
for (const l of linhas) {
  console.log(
    l.modulo.padEnd(22)
    + String(l.linhas).padStart(5)
    + String(l.endpoints).padStart(4)
    + String(l.fanIn.length).padStart(7)
    + (l.web ? '   S ' : '   - ')
    + (l.mobile ? '  S ' : '  - ')
    + (l.sidebar ? '   S ' : '   - ')
    + (l.teste ? '   S' : '   -')
  )
}

const orfaos = linhas.filter((l) => !l.web && !l.mobile && l.fanIn.length === 0)
console.log(`\nSem nenhum consumidor conhecido (${orfaos.length}): ${orfaos.map((o) => o.modulo).join(', ')}`)
console.log(`Linhas nesses modulos: ${orfaos.reduce((s, o) => s + o.linhas, 0)}`)

fs.writeFileSync(process.argv[3], JSON.stringify(linhas, null, 2))
