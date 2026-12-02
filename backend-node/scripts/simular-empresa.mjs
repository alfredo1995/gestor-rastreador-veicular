/**
 * Planos, equipe e preco por placa — simulados, para destravar os testes.
 *
 * ─── Por que simular ──────────────────────────────────────────────────
 *
 * Os itens que sobraram no check-list nao dependiam de codigo: dependiam de
 * decisao comercial (quais planos, qual preco em qual placa, quem e a equipe).
 * Como as 403 placas da empresa 2 vieram de uma sincronizacao feita para TESTE,
 * nao ha decisao comercial de verdade a tomar sobre elas — e esperar por uma
 * mantinha o modulo de faturamento, o de comissao e o de reajuste todos sem
 * dado nenhum.
 *
 * Entao os dados sao inventados de proposito, e isso fica dito em todo lugar:
 * o nome dos planos, dos tecnicos, dos vendedores e dos pontos nao pertence a
 * ninguem real. O que NAO e inventado e a corrente que eles fazem funcionar.
 *
 * ─── A escala de preco ────────────────────────────────────────────────
 *
 * Por TAMANHO DE FROTA, que e como o setor precifica: quanto mais placas, menor
 * o preco de cada uma. Medido na empresa 2 antes de escolher as faixas:
 *
 *     frota 10+     9 clientes    184 placas
 *     frota 4-9    15 clientes     84 placas
 *     frota 2-3    34 clientes     80 placas
 *     placa unica  45 clientes     45 placas
 *
 * As faixas seguem essa distribuicao real em vez de numeros redondos: uma faixa
 * que nao pega ninguem nao testa nada.
 *
 * ─── O que ele NAO faz ────────────────────────────────────────────────
 *
 * Nao gera fatura e nao liga a regua. Os dois ACONTECEM com o cliente final —
 * fatura e dinheiro, regua e mensagem no WhatsApp de gente de verdade — e
 * continuam sendo decisao do dono, com data. Aqui so entra cadastro e o preco
 * na placa, que sao reversiveis e nao saem do sistema.
 *
 * Uso, DE DENTRO do container da api:
 *   BASE_TENANT=2 docker exec rastor-api node /app/simular-empresa.mjs
 *   BASE_TENANT=2 docker exec rastor-api node /app/simular-empresa.mjs --resumo
 */

import { encode } from '../dist/core/jwt.js'
import { prisma } from '../dist/config/database.js'
import { exigirSandbox } from './exigir-sandbox.mjs'

// SEM PADRAO, de proposito. Ate 01/09/2026 esta linha era `?? 2` — a empresa
// REAL —, entao rodar o script sem variavel nenhuma apontava para ela. Foi
// assim que 393 placas da APOLLOSAT receberam preco inventado. `exigirSandbox`
// abaixo ja recusaria, mas um padrao que aponta para producao e uma armadilha
// que nao precisa existir: agora quem roda declara a empresa.
const TENANT = Number(process.env.BASE_TENANT ?? 0)
const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:3000'
const SO_RESUMO = process.argv.includes('--resumo')

/**
 * Os planos, do mais caro por placa ao mais barato.
 *
 * `ate` e o tamanho maximo de frota da faixa; a ultima nao tem teto. A ordem
 * importa: a primeira faixa que couber e a escolhida.
 */
const PLANOS = [
  { nome: 'Rastreamento Essencial', valor: 79.9, ate: 1, descricao: 'Localizacao, historico e alertas — placa unica' },
  { nome: 'Rastreamento Plus', valor: 69.9, ate: 3, descricao: 'Essencial + bloqueio remoto e cercas' },
  { nome: 'Frota', valor: 54.9, ate: 9, descricao: 'Preco por placa para frota pequena' },
  { nome: 'Frota Corporativa', valor: 44.9, ate: null, descricao: 'Preco por placa para frota grande' },
]

const VENDEDORES = [
  { nome: 'RODRIGO MENDES CAMARGO', cidade: 'PRESIDENTE PRUDENTE', comissao: 5, meta_mensal: 6000 },
  { nome: 'PATRICIA GOMES DE ARAUJO', cidade: 'MARTINOPOLIS', comissao: 7, meta_mensal: 4000 },
  { nome: 'LUCIANO BARRETO SILVA', cidade: 'PIRAPOZINHO', comissao: 6, meta_mensal: 4500 },
]

const TECNICOS = [
  { nome: 'CARLOS EDUARDO DIAS', cidade: 'PRESIDENTE PRUDENTE', valor_instalacao: 90, codigo: 'TEC01' },
  { nome: 'MARCOS VINICIUS ROCHA', cidade: 'REGENTE FEIJO', valor_instalacao: 80, codigo: 'TEC02' },
  { nome: 'ANDERSON LUIS PEREIRA', cidade: 'ALVARES MACHADO', valor_instalacao: 85, codigo: 'TEC03' },
]

const PONTOS = [
  { nome: 'OFICINA CENTRO', responsavel: 'JOAO BATISTA NUNES', cidade: 'PRESIDENTE PRUDENTE', estado: 'SP', valor_por_instalacao: 45 },
  { nome: 'AUTO ELETRICA PONTAL', responsavel: 'SERGIO LOPES', cidade: 'MARTINOPOLIS', estado: 'SP', valor_por_instalacao: 40 },
  { nome: 'CENTRO AUTOMOTIVO OESTE', responsavel: 'ELIANE CAMPOS', cidade: 'PIRAPOZINHO', estado: 'SP', valor_por_instalacao: 42 },
]

/** A primeira faixa que couber. */
function planoDaFrota(qtd) {
  return PLANOS.find((p) => p.ate === null || qtd <= p.ate) ?? PLANOS[PLANOS.length - 1]
}

// ─── HTTP ──────────────────────────────────────────────────────────────

let TOKEN = ''

async function autenticar() {
  await exigirSandbox(prisma, TENANT, 'criar planos, equipe e preco por placa')
  const admin = await prisma.users.findFirst({
    where: { tenant_id: BigInt(TENANT), perfil: 'admin', status: 'ativo' },
    select: { id: true, email: true },
  })
  if (!admin) throw new Error(`a empresa ${TENANT} nao tem admin ativo`)
  TOKEN = await encode({ sub: Number(admin.id), tenant_id: TENANT, perfil: 'admin' })
  return admin.email
}

async function post(caminho, corpo) {
  const r = await fetch(`${BASE}/api${caminho}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify(corpo),
  })
  const texto = await r.text()
  let json
  try { json = JSON.parse(texto) } catch { json = { raw: texto } }
  return { status: r.status, json }
}

async function garantir(rotulo, achar, criar) {
  const existente = await achar()
  if (existente) return { id: existente, novo: false }
  const r = await criar()
  if (r.status >= 300) throw new Error(`${rotulo}: HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`)
  const id = r.json?.data?.id ?? r.json?.id
  if (!id) throw new Error(`${rotulo}: criado sem id — ${JSON.stringify(r.json).slice(0, 200)}`)
  return { id: Number(id), novo: true }
}

const conta = { planos: 0, vendedores: 0, tecnicos: 0, pontos: 0, atribuidas: 0, jaTinham: 0, semCliente: 0, jaExistiam: 0 }

// ─── Etapas ────────────────────────────────────────────────────────────

async function cadastrarPlanos() {
  const porNome = new Map()
  for (const p of PLANOS) {
    const r = await garantir(`plano ${p.nome}`,
      async () => {
        const l = await prisma.plans.findFirst({ where: { tenant_id: BigInt(TENANT), nome: p.nome }, select: { id: true } })
        return l ? Number(l.id) : null
      },
      () => post('/plans', { nome: p.nome, valor: p.valor, descricao: p.descricao, periodicidade: 'mensal' }))
    porNome.set(p.nome, r.id)
    r.novo ? conta.planos++ : conta.jaExistiam++
  }
  return porNome
}

async function cadastrarEquipe() {
  for (const v of VENDEDORES) {
    const r = await garantir(`vendedor ${v.nome}`,
      async () => {
        const l = await prisma.sellers.findFirst({ where: { tenant_id: BigInt(TENANT), nome: v.nome }, select: { id: true } })
        return l ? Number(l.id) : null
      }, () => post('/sellers', v))
    r.novo ? conta.vendedores++ : conta.jaExistiam++
  }
  for (const t of TECNICOS) {
    const r = await garantir(`tecnico ${t.nome}`,
      async () => {
        const l = await prisma.installers.findFirst({ where: { tenant_id: BigInt(TENANT), nome: t.nome }, select: { id: true } })
        return l ? Number(l.id) : null
      }, () => post('/installers', t))
    r.novo ? conta.tecnicos++ : conta.jaExistiam++
  }
  for (const p of PONTOS) {
    const r = await garantir(`ponto ${p.nome}`,
      async () => {
        const l = await prisma.installation_points.findFirst({ where: { tenant_id: BigInt(TENANT), nome: p.nome }, select: { id: true } })
        return l ? Number(l.id) : null
      }, () => post('/installation-points', p))
    r.novo ? conta.pontos++ : conta.jaExistiam++
  }
}

/**
 * Preco por placa, em lote, por cliente.
 *
 * `substituir` fica de fora: placa que ja tem plano nao e reprecificada por um
 * script. Quem ja foi precificado a mao continua como esta, e a contagem
 * `ja_tinham` diz quantas foram poupadas.
 *
 * Placa SEM cliente nao entra — a rota recusa com motivo, e esta certa: plano e
 * o preco acordado com alguem. Sao 10 na empresa 2, e elas aparecem no resumo
 * em vez de sumirem.
 */
async function precificar(porNome) {
  const clientes = await prisma.clients.findMany({
    where: { tenant_id: BigInt(TENANT) }, select: { id: true, nome: true },
  })

  const porFaixa = new Map()
  for (const c of clientes) {
    const placas = await prisma.vehicles.findMany({
      where: { tenant_id: BigInt(TENANT), client_id: c.id, status: 'ativo' },
      select: { id: true },
    })
    if (placas.length === 0) continue

    const plano = planoDaFrota(placas.length)
    const planId = porNome.get(plano.nome)
    if (!planId) throw new Error(`plano "${plano.nome}" nao foi criado`)

    const r = await post('/vehicles/plano-em-lote', {
      plan_id: planId,
      vehicle_ids: placas.map((p) => Number(p.id)),
    })
    if (r.status >= 300) throw new Error(`lote ${c.nome}: HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`)

    const d = r.json?.data ?? {}
    conta.atribuidas += Number(d.atribuidas ?? 0)
    conta.jaTinham += Number(d.ja_tinham ?? 0)
    conta.semCliente += Number(d.sem_cliente ?? 0)

    const f = porFaixa.get(plano.nome) ?? { clientes: 0, placas: 0, valor: plano.valor }
    f.clientes++; f.placas += placas.length
    porFaixa.set(plano.nome, f)
  }
  return porFaixa
}

async function resumo() {
  const t = BigInt(TENANT)
  const [pl, vd, tc, pt, semPlano] = await Promise.all([
    prisma.plans.count({ where: { tenant_id: t } }),
    prisma.sellers.count({ where: { tenant_id: t } }),
    prisma.installers.count({ where: { tenant_id: t } }),
    prisma.installation_points.count({ where: { tenant_id: t } }),
    prisma.$queryRaw`
      SELECT COUNT(*)::int AS n FROM vehicles v
      WHERE v.tenant_id = ${t} AND v.status = 'ativo'
        AND NOT EXISTS (SELECT 1 FROM plan_vehicle pv WHERE pv.vehicle_id = v.id)`,
  ])
  const receita = await prisma.$queryRaw`
    SELECT COALESCE(SUM(p.valor), 0)::float AS total, COUNT(*)::int AS placas
    FROM plan_vehicle pv
    JOIN plans p ON p.id = pv.plan_id
    JOIN vehicles v ON v.id = pv.vehicle_id
    WHERE v.tenant_id = ${t} AND v.status = 'ativo'`

  console.log(`\n  empresa ${TENANT}`)
  console.log(`  planos ............. ${pl}`)
  console.log(`  vendedores ......... ${vd}`)
  console.log(`  tecnicos ........... ${tc}`)
  console.log(`  pontos ............. ${pt}`)
  console.log(`  placas com plano ... ${receita[0]?.placas ?? 0}`)
  console.log(`  placas SEM plano ... ${semPlano[0]?.n ?? 0}   (as sem cliente ficam aqui)`)
  console.log(`  mensalidade somada . R$ ${Number(receita[0]?.total ?? 0).toFixed(2)}\n`)
}

async function principal() {
  if (SO_RESUMO) { await resumo(); return }

  const email = await autenticar()
  console.log(`autenticado como ${email} (empresa ${TENANT})\n`)

  console.log('1/3  planos')
  const porNome = await cadastrarPlanos()

  console.log('2/3  equipe — vendedores, tecnicos e pontos de instalacao')
  await cadastrarEquipe()

  console.log('3/3  preco por placa, por tamanho de frota')
  const porFaixa = await precificar(porNome)

  console.log('\npor faixa:')
  for (const p of PLANOS) {
    const f = porFaixa.get(p.nome)
    if (!f) continue
    const total = (f.placas * f.valor).toFixed(2)
    console.log(`  ${p.nome.padEnd(24)} ${String(f.clientes).padStart(3)} clientes  ${String(f.placas).padStart(4)} placas  R$ ${String(p.valor.toFixed(2)).padStart(6)}/placa  = R$ ${total}`)
  }

  console.log('\nfeito agora:')
  for (const [k, v] of Object.entries(conta)) console.log(`  ${k.padEnd(14)} ${v}`)
  await resumo()
  console.log('  NAO foi feito: gerar fatura e ligar a regua — os dois acontecem')
  console.log('  com o cliente final, e continuam sendo decisao do dono.\n')
}

principal()
  .catch((e) => { console.error('\nFALHOU:', e.message); process.exitCode = 1 })
  .finally(() => prisma.$disconnect())
