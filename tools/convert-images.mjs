// Converte prints e logos pra WebP. Logos ganham fundo transparente
// via alpha threshold (pixels claros viram transparentes).
//
// Uso: node convert-images.mjs

import sharp from 'sharp'
import { readdir, mkdir, stat } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve('..')
const PRINT_DIR = path.join(ROOT, 'PRINT_WEB')
const SCREENS_OUT = path.join(ROOT, 'site/assets/screens')
const LOGO_OUT = path.join(ROOT, 'site/assets')

// 1) PRINTS - convertem pra WebP com qualidade 85
const PRINT_MAP = {
  'painel.rastor.com.br_ (1).png':  'dashboard.webp',
  'painel.rastor.com.br_ (2).png':  'funil-vendas.webp',
  'painel.rastor.com.br_ (3).png':  'rastreadores.webp',
  'painel.rastor.com.br_ (4).png':  'faturas.webp',
  'painel.rastor.com.br_ (5).png':  'fechamento-tecnicos.webp',
  'painel.rastor.com.br_ (6).png':  'indicadores.webp',
  'painel.rastor.com.br_ (7).png':  'integracoes.webp',
  'painel.rastor.com.br_ (8).png':  'configuracoes.webp',
  'painel.rastor.com.br_ (9).png':  'automacoes.webp',
  'painel.rastor.com.br_ (10).png': 'indicacoes.webp',
  'painel.rastor.com.br_ (11).png': 'clientes.webp',
}

console.log('=== Convertendo prints (PNG -> WebP q85) ===')
let totalIn = 0, totalOut = 0
for (const [src, dst] of Object.entries(PRINT_MAP)) {
  const srcPath = path.join(PRINT_DIR, src)
  const dstPath = path.join(SCREENS_OUT, dst)
  if (!existsSync(srcPath)) {
    console.log(`  - skip ${src} (nao encontrado)`)
    continue
  }
  const srcSize = (await stat(srcPath)).size
  await sharp(srcPath)
    .webp({ quality: 85, effort: 5 })
    .toFile(dstPath)
  const dstSize = (await stat(dstPath)).size
  const reduction = Math.round((1 - dstSize / srcSize) * 100)
  console.log(`  ${dst.padEnd(28)} ${(srcSize/1024).toFixed(0).padStart(4)}KB -> ${(dstSize/1024).toFixed(0).padStart(4)}KB (-${reduction}%)`)
  totalIn += srcSize
  totalOut += dstSize
}
console.log(`Total prints: ${(totalIn/1024).toFixed(0)}KB -> ${(totalOut/1024).toFixed(0)}KB (-${Math.round((1-totalOut/totalIn)*100)}%)`)

// 2) LOGOS - remove fundo claro + converte pra WebP transparente
//    Threshold: pixels com R,G,B >= 245 e baixa saturacao viram transparentes
async function makeTransparentWebP(srcPath, dstPath) {
  const img = sharp(srcPath)
  const meta = await img.metadata()
  const { data, info } = await img
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })

  const channels = info.channels
  const out = Buffer.from(data)
  const THRESHOLD = 240 // pixel "branco-ish"
  const SATURATION_TOL = 18 // diferenca max entre canais R/G/B pra ser considerado "neutro"

  for (let i = 0; i < out.length; i += channels) {
    const r = out[i]
    const g = out[i + 1]
    const b = out[i + 2]
    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    const isLight = r >= THRESHOLD && g >= THRESHOLD && b >= THRESHOLD
    const isNeutral = (max - min) <= SATURATION_TOL
    if (isLight && isNeutral) {
      out[i + 3] = 0 // alpha = 0 (transparente)
    } else if (max >= 230 && isNeutral) {
      // Suaviza bordas (anti-alias contra branco): proporcional
      const factor = (max - 230) / (THRESHOLD - 230)
      out[i + 3] = Math.round(out[i + 3] * (1 - factor * 0.7))
    }
  }

  await sharp(out, { raw: { width: info.width, height: info.height, channels } })
    .webp({ quality: 95, effort: 6, alphaQuality: 100 })
    .toFile(dstPath)

  const srcSize = (await stat(srcPath)).size
  const dstSize = (await stat(dstPath)).size
  console.log(`  ${path.basename(dstPath).padEnd(32)} ${(srcSize/1024).toFixed(0).padStart(4)}KB -> ${(dstSize/1024).toFixed(0).padStart(4)}KB ${meta.width}x${meta.height}`)
}

console.log('\n=== Convertendo logos (PNG -> WebP transparente) ===')
await makeTransparentWebP(
  path.join(LOGO_OUT, 'logo-horizontal.png'),
  path.join(LOGO_OUT, 'logo-horizontal.webp'),
)
await makeTransparentWebP(
  path.join(LOGO_OUT, 'logo-vertical.png'),
  path.join(LOGO_OUT, 'logo-vertical.webp'),
)

console.log('\nOK!')
