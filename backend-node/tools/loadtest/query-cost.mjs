/**
 * Mede o custo de banco de cada endpoint: quantas queries o MariaDB executa
 * para atender UMA requisicao, e a latencia sem concorrencia.
 *
 * Usa o delta de SHOW GLOBAL STATUS 'Queries' entre antes e depois de N
 * chamadas sequenciais, descontando as proprias queries de medicao.
 *
 *   node tools/loadtest/query-cost.mjs --url http://127.0.0.1:3001
 */
import { request, Agent } from 'undici'
import { PrismaClient } from '@prisma/client'
import { login } from './scenarios.mjs'
import { Recorder } from './metrics.mjs'

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : d }
const BASE = arg('url', 'http://127.0.0.1:3001')
const REPETICOES = Number(arg('n', 12))
const hoje = () => new Date().toISOString().slice(0, 10)

const ENDPOINTS = [
  ['GET /dashboard', '/api/dashboard'],
  ['GET /reports/strategic', '/api/reports/strategic?meses=12'],
  ['GET /clients', '/api/clients?page=1'],
  ['GET /vehicles', '/api/vehicles?page=1'],
  ['GET /invoices', '/api/invoices?page=1'],
  ['GET /service-orders', '/api/service-orders?page=1'],
  ['GET /tracking/positions', '/api/tracking/positions'],
  ['GET /agenda', `/api/agenda?date_from=${hoje()}&date_to=${hoje()}`],
  ['GET /leads/funnel', '/api/leads/funnel?meses=3'],
  ['GET /notifications/unread-count', '/api/notifications/unread-count'],
]

const prisma = new PrismaClient()
const agent = new Agent({ connections: 4 })

async function queriesTotais() {
  const r = await prisma.$queryRawUnsafe("SHOW GLOBAL STATUS LIKE 'Queries'")
  return Number(r[0].Value)
}

async function main() {
  const token = await login(BASE, agent, arg('email', 'admin@rastor.com.br'), arg('senha', 'Admin@2025'))
  const headers = { authorization: `Bearer ${token}` }

  // Custo da propria medicao (1 SHOW GLOBAL STATUS por chamada)
  const c0 = await queriesTotais()
  const c1 = await queriesTotais()
  const overhead = c1 - c0

  console.log(`\n${'endpoint'.padEnd(34)} ${'queries/req'.padStart(11)} ${'p50 ms'.padStart(9)} ${'p95 ms'.padStart(9)} ${'KB/resp'.padStart(9)}`)
  console.log('─'.repeat(78))

  const resultados = []
  for (const [rotulo, caminho] of ENDPOINTS) {
    // aquece
    await request(`${BASE}${caminho}`, { headers, dispatcher: agent }).then((r) => r.body.dump())

    const antes = await queriesTotais()
    const lat = []
    let bytes = 0
    for (let i = 0; i < REPETICOES; i++) {
      const t = performance.now()
      const res = await request(`${BASE}${caminho}`, { headers, dispatcher: agent })
      const buf = await res.body.arrayBuffer()
      lat.push(performance.now() - t)
      bytes += buf.byteLength
    }
    const depois = await queriesTotais()

    const queriesPorReq = Math.round(((depois - antes - overhead) / REPETICOES) * 10) / 10
    const l = Recorder.resumoLatencia(lat)
    const kb = Math.round((bytes / REPETICOES / 1024) * 10) / 10
    resultados.push({ endpoint: rotulo, queries_por_req: queriesPorReq, p50_ms: l.p50, p95_ms: l.p95, kb_resposta: kb })
    console.log(`${rotulo.padEnd(34)} ${String(queriesPorReq).padStart(11)} ${String(l.p50).padStart(9)} ${String(l.p95).padStart(9)} ${String(kb).padStart(9)}`)
  }

  console.log('\nObs: toda requisicao autenticada paga +1 query fixa em requireAuth')
  console.log('     (SELECT em users a cada request, sem cache).')

  const idx = process.argv.indexOf('--out')
  if (idx !== -1 && process.argv[idx + 1]) {
    const fs = await import('node:fs')
    fs.writeFileSync(process.argv[idx + 1], JSON.stringify({ gerado_em: new Date().toISOString(), repeticoes: REPETICOES, endpoints: resultados }, null, 2))
    console.log(`\nsalvo em ${process.argv[idx + 1]}`)
  }

  await prisma.$disconnect()
  await agent.close()
}

main().catch((e) => { console.error(e); process.exit(1) })
