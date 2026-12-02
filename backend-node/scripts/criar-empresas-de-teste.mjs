/**
 * Cria EMPRESAS de rastreamento para teste, pelo cadastro de verdade.
 *
 * ─── O que este script existe para exercitar ──────────────────────────
 *
 * O RASTOR e um ERP multi-empresa que, em toda a sua historia, teve DUAS
 * empresas: a demo que nasceu com o seed e a APOLLOSAT, que entrou por
 * migracao. **O onboarding — o caminho que uma empresa nova percorre no
 * primeiro dia — nunca foi percorrido.**
 *
 * Isso deixa sem prova coisas que so aparecem ao criar a terceira empresa: o
 * admin nasce junto e consegue entrar? o `platform_plan_id` e respeitado? os
 * indices unicos sao mesmo POR EMPRESA (o mesmo CNPJ de cliente, a mesma placa
 * e o mesmo IMEI podem existir em duas)? o cadastro de uma vaza para a outra?
 *
 * Cada empresa nasce com PORTE diferente de proposito. Tres copias do mesmo
 * tamanho testariam a mesma coisa tres vezes; com portes diferentes, a mesma
 * tela e a mesma consulta sao exercitadas com 3, 18 e 60 placas.
 *
 * ─── Pelas rotas, e nao pelo banco ────────────────────────────────────
 *
 * `POST /admin/tenants` cria a empresa E o usuario admin dela na mesma
 * transacao — e e por isso que passar por ele importa: escrever em `tenants`
 * por SQL produziria uma empresa sem ninguem que consiga entrar, que e um
 * estado que o sistema real nunca cria.
 *
 * Uso, DE DENTRO do container da api:
 *   docker exec rastor-api node /app/criar-empresas-de-teste.mjs
 *   docker exec rastor-api node /app/criar-empresas-de-teste.mjs --resumo
 */

import { encode } from '../dist/core/jwt.js'
import { prisma } from '../dist/config/database.js'

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:3000'
const SO_RESUMO = process.argv.includes('--resumo')

/**
 * As tres empresas.
 *
 * `senha` e de TESTE e esta aqui de proposito, para o dono conseguir entrar sem
 * depender de mim. Nao ha segredo a proteger: sao empresas ficticias, criadas
 * para serem descartadas. Trocar no primeiro acesso continua sendo o certo.
 */
const EMPRESAS = [
  {
    empresa_nome: 'RASTREIA SUL LTDA', nome_fantasia: 'Rastreia Sul',
    cnpj: '11111111000191', email: 'contato@rastreiasul.com.br',
    cidade: 'LONDRINA', estado: 'PR', telefone: '4333221100',
    admin_nome: 'Diretor Rastreia Sul', admin_email: 'admin@rastreiasul.com.br',
    admin_senha: 'Teste@2026',
    porte: { clientes: 3, placasPorCliente: [3, 2, 1] },   //  6 placas
  },
  {
    empresa_nome: 'GUARDIAO RASTREAMENTO LTDA', nome_fantasia: 'Guardiao',
    cnpj: '22222222000182', email: 'contato@guardiaorastreamento.com.br',
    cidade: 'CAMPO GRANDE', estado: 'MS', telefone: '6733445566',
    admin_nome: 'Diretor Guardiao', admin_email: 'admin@guardiaorastreamento.com.br',
    admin_senha: 'Teste@2026',
    porte: { clientes: 8, placasPorCliente: [6, 4, 3, 2, 1, 1, 1, 0] },  // 18 placas
  },
  {
    empresa_nome: 'FROTA SEGURA TECNOLOGIA LTDA', nome_fantasia: 'Frota Segura',
    cnpj: '33333333000173', email: 'contato@frotasegura.com.br',
    cidade: 'GOIANIA', estado: 'GO', telefone: '6299887766',
    admin_nome: 'Diretor Frota Segura', admin_email: 'admin@frotasegura.com.br',
    admin_senha: 'Teste@2026',
    porte: { clientes: 12, placasPorCliente: [20, 12, 8, 6, 4, 3, 2, 2, 1, 1, 1, 0] }, // 60 placas
  },
]

const PLANOS = [
  { nome: 'Rastreamento Essencial', valor: 79.9, ate: 1 },
  { nome: 'Rastreamento Plus', valor: 69.9, ate: 3 },
  { nome: 'Frota', valor: 54.9, ate: 9 },
  { nome: 'Frota Corporativa', valor: 44.9, ate: null },
]

const NOMES_PJ = ['TRANSPORTES', 'LOGISTICA', 'DISTRIBUIDORA', 'CONSTRUTORA', 'AGROPECUARIA',
                  'LOCADORA', 'COMERCIO', 'SERVICOS', 'ENGENHARIA', 'ALIMENTOS']
const SOBRENOMES = ['SILVA', 'SOUZA', 'OLIVEIRA', 'PEREIRA', 'COSTA', 'RODRIGUES',
                    'ALMEIDA', 'NUNES', 'BARBOSA', 'RAMOS', 'CARDOSO', 'TEIXEIRA']
const PRENOMES = ['ANTONIO', 'MARIA', 'JOSE', 'ANA', 'CARLOS', 'PAULA',
                  'MARCOS', 'JULIA', 'RAFAEL', 'BEATRIZ', 'LUCAS', 'CLARA']
const MODELOS = [
  ['VOLKSWAGEN', 'GOL 1.6', 'carro'], ['FIAT', 'STRADA', 'carro'],
  ['CHEVROLET', 'ONIX', 'carro'], ['FORD', 'CARGO 1719', 'caminhao'],
  ['MERCEDES-BENZ', 'ACCELO', 'caminhao'], ['TOYOTA', 'HILUX', 'caminhonete'],
  ['HONDA', 'CG 160', 'moto'], ['IVECO', 'DAILY', 'utilitario'],
]
const CORES = ['BRANCO', 'PRATA', 'PRETO', 'CINZA', 'VERMELHO', 'AZUL']
const LETRAS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

/**
 * Geradores DETERMINISTICOS, com um tempero por empresa.
 *
 * Sem `Math.random`: rodar duas vezes tem de produzir a mesma base, senao a
 * idempotencia deixa de existir. O tempero (`s`) faz cada empresa ter placas e
 * IMEIs proprios — mesmo que os indices sejam por empresa e a colisao fosse
 * aceita, base identica em tres empresas nao testaria a separacao entre elas.
 */
const placaDe = (s, i) => {
  const n = s * 1000 + i
  return LETRAS[(n * 7) % 26] + LETRAS[(n * 3 + 5) % 26] + LETRAS[(n * 11 + 2) % 26] +
         (n % 10) + LETRAS[(n * 5 + 9) % 26] + ((n * 3) % 10) + ((n * 7) % 10)
}

function imeiDe(s, i) {
  const base = String(35000000000000n + BigInt(s * 100000 + i) * 137n).slice(0, 14)
  let soma = 0
  for (let k = 0; k < 14; k++) {
    let n = Number(base[13 - k])
    if (k % 2 === 0) { n *= 2; if (n > 9) n -= 9 }
    soma += n
  }
  return base + String((10 - (soma % 10)) % 10)
}

const iccidDe = (s, i) => `8955${String(1000000000000000 + (s * 100000 + i) * 7919).slice(0, 16)}`

/** CNPJ/CPF de teste: digitos repetidos nao existem na Receita, e e o ponto. */
const docPJ = (s, i) => `${String(10 + s).padStart(2, '0')}${String(100000 + i * 7).slice(0, 6)}0001${String(10 + (i % 80)).slice(0, 2)}`
const docPF = (s, i) => String(10000000000 + (s * 1000000 + i * 8237)).slice(0, 11)

// ─── HTTP ──────────────────────────────────────────────────────────────

let TOKEN = ''

async function chamar(metodo, caminho, corpo, token = TOKEN) {
  const r = await fetch(`${BASE}/api${caminho}`, {
    method: metodo,
    headers: { 'content-type': 'application/json', accept: 'application/json', authorization: `Bearer ${token}` },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  })
  const texto = await r.text()
  let json
  try { json = JSON.parse(texto) } catch { json = { raw: texto } }
  return { status: r.status, json }
}
const post = (c, b, t) => chamar('POST', c, b, t)

async function garantir(rotulo, achar, criar) {
  const existente = await achar()
  if (existente) return { id: existente, novo: false }
  const r = await criar()
  if (r.status >= 300) throw new Error(`${rotulo}: HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`)
  const id = r.json?.data?.id ?? r.json?.id
  if (!id) throw new Error(`${rotulo}: criado sem id — ${JSON.stringify(r.json).slice(0, 200)}`)
  return { id: Number(id), novo: true }
}

const conta = { empresas: 0, clientes: 0, veiculos: 0, rastreadores: 0, chips: 0, montagens: 0, planos: 0, jaExistiam: 0 }

// ─── Etapas ────────────────────────────────────────────────────────────

/** O super_admin do sistema — quem pode criar empresa. */
async function autenticarComoMaster() {
  const s = await prisma.users.findFirst({
    where: { perfil: 'super_admin', status: 'ativo' },
    select: { id: true, email: true },
  })
  if (!s) throw new Error('nao ha super_admin ativo — nao ha quem crie empresa')
  TOKEN = await encode({ sub: Number(s.id), tenant_id: null, perfil: 'super_admin' })
  return s.email
}

/** Token do admin DA empresa: e ele quem cadastra cliente, placa e rastreador. */
async function tokenDoAdmin(tenantId) {
  const u = await prisma.users.findFirst({
    where: { tenant_id: BigInt(tenantId), perfil: 'admin', status: 'ativo' },
    select: { id: true },
  })
  if (!u) throw new Error(`empresa ${tenantId} nasceu sem admin — o cadastro deveria ter criado um`)
  return encode({ sub: Number(u.id), tenant_id: tenantId, perfil: 'admin' })
}

async function criarEmpresa(e) {
  const r = await garantir(`empresa ${e.nome_fantasia}`,
    async () => {
      const t = await prisma.tenants.findFirst({ where: { cnpj: e.cnpj }, select: { id: true } })
      return t ? Number(t.id) : null
    },
    () => post('/admin/tenants', {
      empresa_nome: e.empresa_nome, nome_fantasia: e.nome_fantasia, cnpj: e.cnpj,
      email: e.email, telefone: e.telefone, cidade: e.cidade, estado: e.estado,
      // Manual: sem plataforma configurada, nada nesta empresa e sobrescrito
      // pela sincronizacao — que e o que se quer numa base de teste.
      modo_operacao: 'manual',
      admin_nome: e.admin_nome, admin_email: e.admin_email, admin_senha: e.admin_senha,
    }))
  r.novo ? conta.empresas++ : conta.jaExistiam++
  return r.id
}

const planoDaFrota = (q) => PLANOS.find((p) => p.ate === null || q <= p.ate) ?? PLANOS[PLANOS.length - 1]

async function popular(tenantId, e, semente) {
  const tk = await tokenDoAdmin(tenantId)
  const t = BigInt(tenantId)

  // planos
  const porNome = new Map()
  for (const p of PLANOS) {
    const r = await garantir(`plano ${p.nome}`,
      async () => {
        const l = await prisma.plans.findFirst({ where: { tenant_id: t, nome: p.nome }, select: { id: true } })
        return l ? Number(l.id) : null
      },
      () => post('/plans', { nome: p.nome, valor: p.valor, periodicidade: 'mensal' }, tk))
    porNome.set(p.nome, r.id)
    r.novo ? conta.planos++ : conta.jaExistiam++
  }

  // clientes
  const clientes = []
  for (let i = 0; i < e.porte.clientes; i++) {
    const pj = i % 3 !== 2
    const nome = pj
      ? `${NOMES_PJ[i % NOMES_PJ.length]} ${SOBRENOMES[(i + semente) % SOBRENOMES.length]} LTDA`
      : `${PRENOMES[i % PRENOMES.length]} ${SOBRENOMES[(i + 3) % SOBRENOMES.length]}`
    const doc = pj ? docPJ(semente, i) : docPF(semente, i)
    const r = await garantir(`cliente ${nome}`,
      async () => {
        const l = await prisma.clients.findFirst({ where: { tenant_id: t, cpf_cnpj: doc }, select: { id: true } })
        return l ? Number(l.id) : null
      },
      () => post('/clients', {
        nome, cpf_cnpj: doc,
        email: pj ? `financeiro@${NOMES_PJ[i % NOMES_PJ.length].toLowerCase()}${i}.com.br` : null,
        whatsapp: `${e.telefone.slice(0, 2)}9${String(80000000 + semente * 1000 + i * 7).slice(0, 8)}`,
        cidade: e.cidade, estado: e.estado,
        forma_pagamento: 'boleto', periodicidade: 'mensal',
      }, tk))
    clientes.push({ id: r.id, placas: e.porte.placasPorCliente[i] ?? 0 })
    r.novo ? conta.clientes++ : conta.jaExistiam++
  }

  // estoque + veiculos + montagem, na ordem em que a operacao acontece
  const totalPlacas = e.porte.placasPorCliente.reduce((a, b) => a + b, 0)
  let n = 0
  const base = new Date(Date.UTC(2025, 5, 15))

  for (const c of clientes) {
    for (let k = 0; k < c.placas; k++) {
      n++
      const iccid = iccidDe(semente, n)
      const chip = await garantir(`chip ${iccid}`,
        async () => {
          const l = await prisma.chips.findFirst({ where: { tenant_id: t, iccid }, select: { id: true } })
          return l ? Number(l.id) : null
        },
        () => post('/chips', { iccid, operadora: ['VIVO', 'CLARO', 'TIM'][n % 3], apn: 'internet' }, tk))
      chip.novo ? conta.chips++ : conta.jaExistiam++

      const imei = imeiDe(semente, n)
      const dev = await garantir(`rastreador ${imei}`,
        async () => {
          const l = await prisma.devices.findFirst({ where: { tenant_id: t, imei }, select: { id: true } })
          return l ? Number(l.id) : null
        },
        () => post('/devices', {
          imei, modelo: ['GT06N', 'ST310U', 'J16', 'TK303'][n % 4],
          fabricante: ['CONCOX', 'SUNTECH', 'JIMI', 'COBAN'][n % 4],
          tecnologia: n % 5 === 0 ? '4G' : '2G',
        }, tk))
      dev.novo ? conta.rastreadores++ : conta.jaExistiam++

      const placa = placaDe(semente, n)
      const m = MODELOS[n % MODELOS.length]
      const vei = await garantir(`veiculo ${placa}`,
        async () => {
          const l = await prisma.vehicles.findFirst({ where: { tenant_id: t, placa }, select: { id: true } })
          return l ? Number(l.id) : null
        },
        () => post('/vehicles', {
          client_id: c.id, placa, marca: m[0], modelo: m[1], tipo_veiculo: m[2],
          cor: CORES[n % CORES.length],
          ano_fabricacao: String(2016 + (n % 9)), ano_modelo: String(2016 + (n % 9)),
          municipio: e.cidade, uf: e.estado,
          combustivel: m[2] === 'moto' ? 'gasolina' : 'flex',
        }, tk))
      vei.novo ? conta.veiculos++ : conta.jaExistiam++

      // O PRECO VEM ANTES DA OS: e a etapa 1 do fluxo (a venda). Precificar
      // depois faria a conclusao da OS nao comissionar ninguem — o defeito que
      // `fluxo-simulado.mjs` documenta.
      const plano = porNome.get(planoDaFrota(c.placas).nome)
      const semPlano = await prisma.plan_vehicle.findFirst({ where: { vehicle_id: BigInt(vei.id) }, select: { id: true } })
      if (!semPlano) await post('/vehicles/plano-em-lote', { plan_id: plano, vehicle_ids: [vei.id] }, tk)

      const jaMontado = await prisma.device_assignments.findFirst({
        where: { tenant_id: t, vehicle_id: BigInt(vei.id), status: 'ativo' }, select: { id: true },
      })
      if (jaMontado) { conta.jaExistiam++; continue }
      const dia = new Date(base)
      dia.setUTCDate(dia.getUTCDate() - n * 7)
      const mont = await post('/vehicle-assembly', {
        device_id: dev.id, chip_id: chip.id, vehicle_id: vei.id,
        data_instalacao: dia.toISOString().slice(0, 10),
      }, tk)
      if (mont.status >= 300) throw new Error(`montagem ${placa}: HTTP ${mont.status} ${JSON.stringify(mont.json).slice(0, 200)}`)
      conta.montagens++
    }
  }
  return totalPlacas
}

async function resumo() {
  const linhas = []
  for (const e of EMPRESAS) {
    const t = await prisma.tenants.findFirst({ where: { cnpj: e.cnpj }, select: { id: true, nome_fantasia: true } })
    if (!t) { linhas.push(`${e.nome_fantasia}: NAO CRIADA`); continue }
    const id = t.id
    const [cli, vei, dev, chp, mon, adm] = await Promise.all([
      prisma.clients.count({ where: { tenant_id: id } }),
      prisma.vehicles.count({ where: { tenant_id: id } }),
      prisma.devices.count({ where: { tenant_id: id } }),
      prisma.chips.count({ where: { tenant_id: id } }),
      prisma.device_assignments.count({ where: { tenant_id: id, status: 'ativo' } }),
      prisma.users.findFirst({ where: { tenant_id: id, perfil: 'admin' }, select: { email: true } }),
    ])
    linhas.push(
      `empresa ${String(id).padStart(2)} · ${String(t.nome_fantasia).padEnd(14)} · ` +
      `${String(cli).padStart(2)} clientes · ${String(vei).padStart(2)} placas · ` +
      `${String(dev).padStart(2)} rastreadores · ${String(chp).padStart(2)} chips · ` +
      `${String(mon).padStart(2)} montagens · ${adm?.email ?? 'SEM ADMIN'}`
    )
  }
  console.log('\n' + linhas.join('\n') + '\n')
}

async function principal() {
  if (SO_RESUMO) { await resumo(); return }

  const master = await autenticarComoMaster()
  console.log(`autenticado como ${master} (super_admin)\n`)

  let semente = 1
  for (const e of EMPRESAS) {
    const id = await criarEmpresa(e)
    const placas = await popular(id, e, semente)
    console.log(`  ${e.nome_fantasia.padEnd(14)} → empresa ${id}, ${placas} placas`)
    semente++
  }

  console.log('\ncriado agora:')
  for (const [k, v] of Object.entries(conta)) console.log(`  ${k.padEnd(14)} ${v}`)
  await resumo()

  console.log('  acesso (trocar a senha no primeiro login):')
  for (const e of EMPRESAS) console.log(`    ${e.admin_email.padEnd(38)} ${e.admin_senha}`)
  console.log()
}

principal()
  .catch((e) => { console.error('\nFALHOU:', e.message); process.exitCode = 1 })
  .finally(() => prisma.$disconnect())
