/**
 * Orquestrador do teste de carga do RASTOR.
 *
 * Executa estagios com carga crescente (normal -> alta -> pico -> estresse ->
 * reducao), medindo latencia, throughput, erros e recursos do servidor em cada
 * um, e aponta onde comeca a degradacao.
 *
 *   node tools/loadtest/run.mjs
 *   node tools/loadtest/run.mjs --url http://127.0.0.1:3000 --out resultado.json
 *   node tools/loadtest/run.mjs --estagios 5,25,75,150 --duracao 20
 *   node tools/loadtest/run.mjs --dispositivos 200      # telemetria concorrente
 *
 * Criterios de degradacao (avaliados por estagio):
 *   - p95 acima de 1000 ms
 *   - taxa de erro acima de 1%
 *   - RPS deixa de crescer apesar do aumento de usuarios (saturação)
 */
import { Agent } from 'undici'
import os from 'node:os'
import fs from 'node:fs'
import path from 'node:path'
import { PrismaClient } from '@prisma/client'
import { Recorder, SystemSampler, pidNaPorta } from './metrics.mjs'
import { CENARIOS_USUARIO, CENARIOS_DISPOSITIVO, sortear, login, gravarTelemetria } from './scenarios.mjs'

// ── argumentos ──
const arg = (nome, padrao) => {
  const i = process.argv.indexOf(`--${nome}`)
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : padrao
}
const BASE_URL = arg('url', 'http://127.0.0.1:3000')
const EMAIL = arg('email', 'admin@rastor.com.br')
const SENHA = arg('senha', 'Admin@2025')
const DURACAO_S = Number(arg('duracao', 20))
const TIMEOUT_MS = Number(arg('timeout', 10000))
const DISPOSITIVOS = Number(arg('dispositivos', 0))
const SAIDA = arg('out', null)
const ESTAGIOS = arg('estagios', '5,25,75,150,300,25')
  .split(',').map((n) => Number(n.trim())).filter((n) => n > 0)

const LIMITE_P95_MS = Number(arg('limite-p95', 1000))
const LIMITE_ERRO_PCT = Number(arg('limite-erro', 1))

const PORTA = Number(new URL(BASE_URL).port || 80)

const agent = new Agent({
  connections: 512,
  pipelining: 1,
  keepAliveTimeout: 30_000,
  connectTimeout: TIMEOUT_MS,
})

const dorme = (ms) => new Promise((r) => setTimeout(r, ms))

/** Marca que identifica os rastreadores criados so para o teste de carga. */
const LOTE_TESTE = 'LOADTEST'

/**
 * Garante N rastreadores de teste no tenant e os associa a veiculos reais.
 * last_positions tem FK para devices.id, entao a telemetria precisa de
 * device_id existente. Sao criados uma vez e reaproveitados nas execucoes
 * seguintes; `--limpar` remove tudo.
 */
async function provisionarDispositivos(prisma, tenantId, quantidade, vehicleIds) {
  const existentes = await prisma.devices.findMany({
    where: { tenant_id: BigInt(tenantId), lote: LOTE_TESTE },
    select: { id: true }, orderBy: { id: 'asc' },
  })
  const faltam = quantidade - existentes.length
  for (let i = 0; i < faltam; i++) {
    await prisma.devices.create({
      data: {
        tenant_id: BigInt(tenantId),
        imei: `99${String(Date.now()).slice(-8)}${String(i).padStart(5, '0')}`,
        identificador: `LOADTEST-${i}`, modelo: 'SIMULADO', lote: LOTE_TESTE,
        status: 'instalado', created_at: new Date(), updated_at: new Date(),
      },
    })
  }
  const todos = await prisma.devices.findMany({
    where: { tenant_id: BigInt(tenantId), lote: LOTE_TESTE },
    select: { id: true }, orderBy: { id: 'asc' }, take: quantidade,
  })
  return todos.map((d, i) => ({ device_id: Number(d.id), vehicle_id: vehicleIds[i % vehicleIds.length] }))
}

async function limparDispositivos(prisma, tenantId) {
  const ids = await prisma.devices.findMany({
    where: { tenant_id: BigInt(tenantId), lote: LOTE_TESTE }, select: { id: true },
  })
  if (!ids.length) { console.log('nenhum dispositivo de teste para remover'); return }
  await prisma.$executeRaw`DELETE FROM last_positions WHERE device_id IN (${ids.map((d) => d.id).join(',')})`
    .catch(() => prisma.$executeRawUnsafe(`DELETE FROM last_positions WHERE device_id IN (${ids.map((d) => Number(d.id)).join(',')})`))
  await prisma.devices.deleteMany({ where: { tenant_id: BigInt(tenantId), lote: LOTE_TESTE } })
  console.log(`removidos ${ids.length} dispositivos de teste e suas posicoes`)
}

/**
 * Um usuario virtual: repete operacoes ate o sinal de parada.
 * `pensar` simula o intervalo entre acoes de um humano no painel.
 */
async function usuarioVirtual(ctx, rec, parar, pensarMs) {
  while (!parar.ativo) {
    const cenario = sortear(CENARIOS_USUARIO)
    const r = await cenario.exec(ctx)
    if (parar.ativo) break
    rec.registrar(r)
    if (pensarMs > 0) await dorme(pensarMs * (0.5 + Math.random()))
  }
}

/** Dispositivo virtual: le a propria posicao e reporta telemetria. */
async function dispositivoVirtual(ctx, rec, parar, prisma, deviceId, vehicleId, intervaloMs) {
  while (!parar.ativo) {
    const leitura = await sortear(CENARIOS_DISPOSITIVO).exec(ctx)
    if (!parar.ativo) rec.registrar(leitura)

    if (prisma && !parar.ativo) {
      const escrita = await gravarTelemetria(prisma, ctx.tenantId, deviceId, vehicleId)
      if (!parar.ativo) rec.registrar(escrita)
    }
    if (intervaloMs > 0) await dorme(intervaloMs * (0.5 + Math.random()))
  }
}

/** Roda um estagio com `vus` usuarios simultaneos por `duracaoS` segundos. */
async function rodarEstagio({ vus, duracaoS, ctx, prisma, sampler, dispositivos, deviceIds }) {
  const rec = new Recorder()
  rec.iniciar()
  const parar = { ativo: false }
  const inicio = Date.now()

  const tarefas = []
  for (let i = 0; i < vus; i++) tarefas.push(usuarioVirtual(ctx, rec, parar, 0))
  for (let i = 0; i < dispositivos; i++) {
    const d = deviceIds[i % deviceIds.length]
    tarefas.push(dispositivoVirtual(ctx, rec, parar, prisma, d.device_id, d.vehicle_id, 0))
  }

  await dorme(duracaoS * 1000)
  parar.ativo = true
  await Promise.allSettled(tarefas)

  const fim = Date.now()
  return {
    vus,
    dispositivos,
    duracao_s: Math.round(((fim - inicio) / 1000) * 100) / 100,
    ...rec.resumo(fim - inicio),
    recursos: sampler.janela(inicio, fim),
    inicio, fim,
  }
}

async function main() {
  console.log('══ TESTE DE CARGA RASTOR ══')
  console.log(`alvo        ${BASE_URL}`)
  console.log(`estagios    ${ESTAGIOS.join(' -> ')} usuarios simultaneos`)
  console.log(`duracao     ${DURACAO_S}s por estagio`)
  console.log(`dispositivos ${DISPOSITIVOS} concorrentes`)
  console.log(`maquina     ${os.cpus().length} vCPU · ${Math.round(os.totalmem() / 1024 ** 3)} GB RAM · ${os.platform()}`)
  console.log()

  const prisma = new PrismaClient({ log: [] })

  // Autentica uma vez: o painel real reusa o token entre requisicoes.
  const token = await login(BASE_URL, agent, EMAIL, SENHA)
  const me = await prisma.users.findFirst({ where: { email: EMAIL }, select: { tenant_id: true } })
  const tenantId = Number(me?.tenant_id ?? 1)

  const veiculos = await prisma.vehicles.findMany({
    where: { tenant_id: BigInt(tenantId) }, select: { id: true }, take: 500,
  })
  const vehicleIds = veiculos.map((v) => Number(v.id))
  if (!vehicleIds.length) throw new Error('nenhum veiculo no tenant — rode o seed antes')

  if (process.argv.includes('--limpar')) {
    await limparDispositivos(prisma, tenantId)
    await prisma.$disconnect(); await agent.close()
    return
  }

  // Rastreadores de teste com FK valida para devices.id
  const deviceIds = DISPOSITIVOS > 0
    ? await provisionarDispositivos(prisma, tenantId, DISPOSITIVOS, vehicleIds)
    : vehicleIds.map((v) => ({ device_id: null, vehicle_id: v }))
  if (DISPOSITIVOS > 0) console.log(`${deviceIds.length} rastreadores de teste provisionados (lote ${LOTE_TESTE})`)

  const ctx = { baseUrl: BASE_URL, token, agent, timeoutMs: TIMEOUT_MS, vehicleIds, tenantId }

  const pid = await pidNaPorta(PORTA)
  console.log(pid ? `processo da API: PID ${pid}` : 'AVISO: PID da API nao localizado — CPU/memoria do servidor nao serao medidos')
  const sampler = new SystemSampler(pid, prisma, os.cpus().length)
  sampler.iniciar(1000)

  // aquecimento: evita medir JIT frio e pool de conexoes vazio
  console.log('aquecendo (5s)...')
  await rodarEstagio({ vus: 5, duracaoS: 5, ctx, prisma: null, sampler, dispositivos: 0, deviceIds })

  const resultados = []
  for (const vus of ESTAGIOS) {
    process.stdout.write(`estagio ${String(vus).padStart(4)} VU ... `)
    const r = await rodarEstagio({
      vus, duracaoS: DURACAO_S, ctx, prisma, sampler,
      dispositivos: DISPOSITIVOS, deviceIds,
    })
    resultados.push(r)
    console.log(
      `${String(r.rps).padStart(8)} rps · p50 ${String(r.latencia.p50).padStart(7)}ms · ` +
      `p95 ${String(r.latencia.p95).padStart(8)}ms · p99 ${String(r.latencia.p99).padStart(8)}ms · ` +
      `erro ${String(r.taxa_erro_pct).padStart(6)}% · cpu ${String(r.recursos.cpu_medio_pct ?? '-').padStart(6)}% · ` +
      `conn ${r.recursos.db_conexoes_pico ?? '-'}`
    )
    await dorme(3000) // recuperacao entre estagios
  }

  sampler.parar()

  // ── deteccao de degradacao ──
  const crescentes = resultados.filter((r, i) => i === 0 || r.vus > resultados[i - 1].vus)
  let degradacao = null
  for (let i = 0; i < crescentes.length; i++) {
    const r = crescentes[i]
    const motivos = []
    if (r.latencia.p95 > LIMITE_P95_MS) motivos.push(`p95 ${r.latencia.p95}ms > ${LIMITE_P95_MS}ms`)
    if (r.taxa_erro_pct > LIMITE_ERRO_PCT) motivos.push(`erro ${r.taxa_erro_pct}% > ${LIMITE_ERRO_PCT}%`)
    if (r.timeouts > 0) motivos.push(`${r.timeouts} timeouts`)
    const ant = crescentes[i - 1]
    if (ant && r.rps < ant.rps * 1.05 && r.vus > ant.vus * 1.5) {
      motivos.push(`RPS saturou (${ant.rps} -> ${r.rps} com ${ant.vus} -> ${r.vus} VU)`)
    }
    if (motivos.length && !degradacao) degradacao = { vus: r.vus, motivos }
  }

  const melhor = crescentes.reduce((a, b) => (b.rps > a.rps ? b : a), crescentes[0])
  const saudaveis = crescentes.filter((r) => r.latencia.p95 <= LIMITE_P95_MS && r.taxa_erro_pct <= LIMITE_ERRO_PCT)
  const capacidade = saudaveis.length ? saudaveis[saudaveis.length - 1] : null

  const relatorio = {
    gerado_em: new Date().toISOString(),
    alvo: BASE_URL,
    ambiente: {
      cpus: os.cpus().length,
      modelo_cpu: os.cpus()[0]?.model ?? null,
      memoria_gb: Math.round(os.totalmem() / 1024 ** 3),
      plataforma: `${os.platform()} ${os.release()}`,
      node: process.version,
    },
    configuracao: {
      duracao_por_estagio_s: DURACAO_S,
      estagios: ESTAGIOS,
      dispositivos_concorrentes: DISPOSITIVOS,
      timeout_ms: TIMEOUT_MS,
      limite_p95_ms: LIMITE_P95_MS,
      limite_erro_pct: LIMITE_ERRO_PCT,
    },
    estagios: resultados,
    degradacao,
    pico_rps: { vus: melhor.vus, rps: melhor.rps, p95: melhor.latencia.p95 },
    capacidade_saudavel: capacidade
      ? { vus: capacidade.vus, rps: capacidade.rps, p95: capacidade.latencia.p95 }
      : null,
    amostras_recursos: sampler.amostras,
  }

  console.log('\n── DIAGNOSTICO ──')
  console.log(degradacao
    ? `degradacao a partir de ${degradacao.vus} VU: ${degradacao.motivos.join(' | ')}`
    : 'nenhuma degradacao detectada nos limites configurados')
  console.log(`pico de throughput: ${melhor.rps} rps com ${melhor.vus} VU (p95 ${melhor.latencia.p95}ms)`)
  console.log(capacidade
    ? `capacidade saudavel: ${capacidade.vus} VU · ${capacidade.rps} rps · p95 ${capacidade.latencia.p95}ms`
    : 'nenhum estagio ficou dentro dos limites de saude')

  console.log('\n── LATENCIA POR ENDPOINT (estagio de pico) ──')
  const pico = resultados.reduce((a, b) => (b.vus > a.vus ? b : a), resultados[0])
  const linhas = Object.entries(pico.por_endpoint).sort((a, b) => b[1].latencia.p95 - a[1].latencia.p95)
  for (const [ep, m] of linhas) {
    console.log(`  p95 ${String(m.latencia.p95).padStart(9)}ms | p50 ${String(m.latencia.p50).padStart(8)}ms | ` +
      `${String(m.requisicoes).padStart(6)} req | erro ${String(m.taxa_erro_pct).padStart(6)}% | ${ep}`)
  }

  if (SAIDA) {
    fs.mkdirSync(path.dirname(path.resolve(SAIDA)), { recursive: true })
    fs.writeFileSync(SAIDA, JSON.stringify(relatorio, null, 2))
    console.log(`\nresultado salvo em ${SAIDA}`)
  }

  await prisma.$disconnect()
  await agent.close()
}

main().catch((e) => { console.error('FALHOU:', e); process.exit(1) })
