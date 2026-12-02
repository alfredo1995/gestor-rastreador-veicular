/**
 * Base simulada para a empresa de testes (RASTOR Demo, tenant 1).
 *
 * ─── Por que existe ───────────────────────────────────────────────────
 *
 * A APOLLOSAT (tenant 2) tem 403 placas, e TODAS entraram pela sincronizacao
 * com a plataforma. Isso significa que o caminho de CADASTRO — o que uma
 * empresa nova percorre no primeiro dia — nunca foi exercitado com volume:
 * duplicidade de placa, IMEI repetido, CPF/CNPJ ja usado, montagem de conjunto,
 * vinculo de cliente. Sao justamente as regras que a sincronizacao pula.
 *
 * Este script cadastra a mao, pelo mesmo caminho de quem usa a tela.
 *
 * ─── A decisao que faz isto valer alguma coisa ────────────────────────
 *
 * Ele fala com a API por HTTP, e nao com o banco por SQL. Escrever direto em
 * `clients`/`vehicles` seria mais rapido e nao provaria nada: pularia a
 * validacao, o escopo de empresa, a normalizacao de placa e documento, e os
 * indices unicos so seriam exercitados por acidente. O que se quer testar aqui
 * E a porta.
 *
 * (Em 28/08/2026 o projeto aprendeu isso do jeito caro: as rotas do reajuste
 * respondiam 403 para todo mundo havia um dia, com 17 testes verdes, porque
 * eles chamavam a regra e nunca a rota.)
 *
 * ─── Idempotente ──────────────────────────────────────────────────────
 *
 * Roda quantas vezes quiser: cada registro e procurado antes de ser criado,
 * pela mesma chave que o banco considera unica. Rodar de novo nao duplica e
 * nao apaga — e o proprio segundo passe vira teste das restricoes de
 * unicidade.
 *
 * Uso, DE DENTRO do container da api:
 *   docker exec rastor-api node scripts/base-simulada.mjs           # cadastra
 *   docker exec rastor-api node scripts/base-simulada.mjs --resumo  # so conta
 */

import { encode } from '../dist/core/jwt.js'
import { prisma } from '../dist/config/database.js'
import { exigirSandbox } from './exigir-sandbox.mjs'

const TENANT = Number(process.env.BASE_TENANT ?? 1)
const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:3000'
const SO_RESUMO = process.argv.includes('--resumo')

/**
 * Data-base das instalacoes.
 *
 * Fixa (nunca `new Date()`) para duas rodadas produzirem as mesmas datas —
 * mesma razao de nao haver `Math.random` aqui. Recuada mais de um ano para a
 * base ter historico: quando as OS forem concluidas, havera placa com
 * aniversario de contrato ja vencido, que e o que o reajuste precisa para
 * deixar de nascer vazio.
 */
const REFERENCIA = new Date(Date.UTC(2025, 5, 15))

// ─── Os dados ──────────────────────────────────────────────────────────
//
// Interior de SP, que e onde a operacao real acontece. Mistura proposital:
// PF e PJ, frota grande e placa unica, com e sem e-mail — porque e a mistura
// que faz o cadastro errar.

const CLIENTES = [
  { nome: 'TRANSPORTES SAO JORGE LTDA', cpf_cnpj: '11222333000181', tipo: 'pj', cidade: 'PRESIDENTE PRUDENTE', placas: 6 },
  { nome: 'AGROPECUARIA BOA VISTA LTDA', cpf_cnpj: '22333444000172', tipo: 'pj', cidade: 'ALVARES MACHADO', placas: 4 },
  { nome: 'CONSTRUTORA PONTAL LTDA', cpf_cnpj: '33444555000163', tipo: 'pj', cidade: 'REGENTE FEIJO', placas: 3 },
  { nome: 'DISTRIBUIDORA OESTE LTDA', cpf_cnpj: '44555666000154', tipo: 'pj', cidade: 'MARTINOPOLIS', placas: 3 },
  { nome: 'LOCADORA CENTRO OESTE LTDA', cpf_cnpj: '55666777000145', tipo: 'pj', cidade: 'PRESIDENTE PRUDENTE', placas: 2 },
  { nome: 'ANTONIO CARLOS FERREIRA', cpf_cnpj: '52998224725', tipo: 'pf', cidade: 'PIRAPOZINHO', placas: 2 },
  { nome: 'MARIA HELENA DA SILVA', cpf_cnpj: '87748248800', tipo: 'pf', cidade: 'PRESIDENTE PRUDENTE', placas: 1 },
  { nome: 'JOSE ROBERTO ALMEIDA', cpf_cnpj: '11144477735', tipo: 'pf', cidade: 'ALVARES MACHADO', placas: 1 },
  { nome: 'CLAUDIA REGINA MORAES', cpf_cnpj: '19119119100', tipo: 'pf', cidade: 'REGENTE FEIJO', placas: 1 },
  { nome: 'PAULO SERGIO NUNES', cpf_cnpj: '12345678909', tipo: 'pf', cidade: 'MARTINOPOLIS', placas: 1 },
  // Sem placa de proposito: cliente cadastrado antes da instalacao existe, e a
  // tela precisa saber lidar com ele.
  { nome: 'MERCADO UNIAO LTDA', cpf_cnpj: '66777888000136', tipo: 'pj', cidade: 'PIRAPOZINHO', placas: 0 },
  { nome: 'FERNANDO AUGUSTO LIMA', cpf_cnpj: '39053344705', tipo: 'pf', cidade: 'PRESIDENTE PRUDENTE', placas: 0 },
]

const MODELOS = [
  { marca: 'VOLKSWAGEN', modelo: 'GOL 1.6', tipo: 'carro' },
  { marca: 'FIAT', modelo: 'STRADA WORKING', tipo: 'carro' },
  { marca: 'CHEVROLET', modelo: 'ONIX LT', tipo: 'carro' },
  { marca: 'FORD', modelo: 'CARGO 1719', tipo: 'caminhao' },
  { marca: 'MERCEDES-BENZ', modelo: 'ACCELO 1016', tipo: 'caminhao' },
  { marca: 'TOYOTA', modelo: 'HILUX SRV', tipo: 'caminhonete' },
  { marca: 'HONDA', modelo: 'CG 160 FAN', tipo: 'moto' },
  { marca: 'IVECO', modelo: 'DAILY 35S14', tipo: 'utilitario' },
]
const CORES = ['BRANCO', 'PRATA', 'PRETO', 'CINZA', 'VERMELHO', 'AZUL']

const PLANOS = [
  { nome: 'Rastreamento Basico', valor: 59.9, descricao: 'Localizacao e historico' },
  { nome: 'Rastreamento + Bloqueio', valor: 89.9, descricao: 'Basico + corte de motor' },
  { nome: 'Frota', valor: 44.9, descricao: 'Preco por placa em frota' },
]

// ─── Geradores determinísticos ─────────────────────────────────────────
//
// Sem `Math.random`: rodar duas vezes tem de produzir as MESMAS placas e os
// MESMOS IMEIs, senao a segunda rodada cria uma base nova em vez de reconhecer
// a anterior — e a idempotencia deixaria de existir.

const LETRAS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

/** Placa Mercosul deste indice: LLLNLNN, no formato que o RASTOR normaliza. */
function placaDe(i) {
  const a = LETRAS[(i * 7) % 26], b = LETRAS[(i * 3 + 5) % 26], c = LETRAS[(i * 11 + 2) % 26]
  const d = LETRAS[(i * 5 + 9) % 26]
  return `${a}${b}${c}${(i % 10)}${d}${((i * 3) % 10)}${((i * 7) % 10)}`
}

/** IMEI de 15 digitos com digito verificador de Luhn — o formato que a rota exige. */
function imeiDe(i) {
  const base = String(35000000000000n + BigInt(i) * 137n).slice(0, 14)
  let soma = 0
  for (let k = 0; k < 14; k++) {
    let n = Number(base[13 - k])
    if (k % 2 === 0) { n *= 2; if (n > 9) n -= 9 }
    soma += n
  }
  return base + String((10 - (soma % 10)) % 10)
}

/** ICCID de 20 digitos, prefixo 8955 (Brasil). */
const iccidDe = (i) => `8955${String(1000000000000000 + i * 7919).slice(0, 16)}`
const linhaDe = (i) => `1899${String(1000000 + i * 37).slice(0, 7)}`

// ─── Cliente HTTP ──────────────────────────────────────────────────────

let TOKEN = ''

/**
 * O token e assinado pelo PROPRIO servidor, de dentro dele.
 *
 * Nao ha senha envolvida em lugar nenhum: `encode` e a mesma funcao que o login
 * usa depois de conferir a senha, e aqui ela roda dentro do container que ja
 * tem a chave. O que interessa e que a requisicao chega em `requireAuth`,
 * `requireTenant` e `requireProfile` exatamente como a da tela.
 */
async function autenticar() {
  await exigirSandbox(prisma, TENANT, 'cadastrar estoque simulado')
  const admin = await prisma.users.findFirst({
    where: { tenant_id: BigInt(TENANT), perfil: 'admin', status: 'ativo' },
    select: { id: true, email: true },
  })
  if (!admin) throw new Error(`a empresa ${TENANT} nao tem admin ativo — nao ha por onde cadastrar`)
  TOKEN = await encode({ sub: Number(admin.id), tenant_id: TENANT, perfil: 'admin' })
  return admin.email
}

async function chamar(metodo, caminho, corpo) {
  const r = await fetch(`${BASE}/api${caminho}`, {
    method: metodo,
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      authorization: `Bearer ${TOKEN}`,
    },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  })
  const texto = await r.text()
  let json
  try { json = JSON.parse(texto) } catch { json = { raw: texto } }
  return { status: r.status, json }
}

const get = (c) => chamar('GET', c)
const post = (c, b) => chamar('POST', c, b)

/**
 * Cria se nao existir.
 *
 * A busca vem ANTES, e pela mesma chave que o banco considera unica. Assim a
 * segunda rodada nao duplica — e, quando ela acha o registro, esta provando
 * que a listagem enxerga o que a criacao gravou.
 */
async function garantir(rotulo, achar, criar) {
  const existente = await achar()
  if (existente) return { id: existente, novo: false }
  const r = await criar()
  if (r.status >= 300) {
    throw new Error(`${rotulo}: HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`)
  }
  const id = r.json?.data?.id ?? r.json?.id
  if (!id) throw new Error(`${rotulo}: criado sem id na resposta — ${JSON.stringify(r.json).slice(0, 200)}`)
  return { id: Number(id), novo: true }
}

// ─── O cadastro ────────────────────────────────────────────────────────

const conta = { clientes: 0, planos: 0, chips: 0, rastreadores: 0, veiculos: 0, montagens: 0, jaExistiam: 0 }

async function cadastrarPlanos() {
  const ids = []
  for (const p of PLANOS) {
    const r = await garantir(
      `plano ${p.nome}`,
      async () => {
        const l = await prisma.plans.findFirst({ where: { tenant_id: BigInt(TENANT), nome: p.nome }, select: { id: true } })
        return l ? Number(l.id) : null
      },
      () => post('/plans', { nome: p.nome, valor: p.valor, descricao: p.descricao, periodicidade: 'mensal' })
    )
    ids.push(r.id)
    r.novo ? conta.planos++ : conta.jaExistiam++
  }
  return ids
}

async function cadastrarClientes() {
  const ids = []
  for (const c of CLIENTES) {
    const r = await garantir(
      `cliente ${c.nome}`,
      async () => {
        const l = await prisma.clients.findFirst({
          where: { tenant_id: BigInt(TENANT), cpf_cnpj: c.cpf_cnpj }, select: { id: true },
        })
        return l ? Number(l.id) : null
      },
      () => post('/clients', {
        nome: c.nome,
        cpf_cnpj: c.cpf_cnpj,
        // Cliente sem e-mail existe, e a regua precisa saber lidar com ele.
        email: c.tipo === 'pj' ? `contato@${c.nome.split(' ')[0].toLowerCase()}.com.br` : null,
        whatsapp: `1899${String(8000000 + ids.length * 137).slice(0, 7)}`,
        cidade: c.cidade,
        estado: 'SP',
        forma_pagamento: 'boleto',
        periodicidade: 'mensal',
      })
    )
    ids.push({ id: r.id, ...c })
    r.novo ? conta.clientes++ : conta.jaExistiam++
  }
  return ids
}

async function cadastrarChipsERastreadores(quantos) {
  const chips = [], devices = []
  for (let i = 1; i <= quantos; i++) {
    const iccid = iccidDe(i)
    const rc = await garantir(
      `chip ${iccid}`,
      async () => {
        const l = await prisma.chips.findFirst({ where: { tenant_id: BigInt(TENANT), iccid }, select: { id: true } })
        return l ? Number(l.id) : null
      },
      () => post('/chips', {
        iccid, linha: linhaDe(i),
        operadora: ['VIVO', 'CLARO', 'TIM'][i % 3],
        apn: 'internet', valor: 9.9,
      })
    )
    chips.push(rc.id); rc.novo ? conta.chips++ : conta.jaExistiam++

    const imei = imeiDe(i)
    const rd = await garantir(
      `rastreador ${imei}`,
      async () => {
        const l = await prisma.devices.findFirst({ where: { tenant_id: BigInt(TENANT), imei }, select: { id: true } })
        return l ? Number(l.id) : null
      },
      () => post('/devices', {
        imei,
        modelo: ['GT06N', 'ST310U', 'J16', 'TK303'][i % 4],
        fabricante: ['CONCOX', 'SUNTECH', 'JIMI', 'COBAN'][i % 4],
        tecnologia: i % 5 === 0 ? '4G' : '2G',
        comodato: i % 3 === 0 ? 1 : 0,
      })
    )
    devices.push(rd.id); rd.novo ? conta.rastreadores++ : conta.jaExistiam++
  }
  return { chips, devices }
}

async function cadastrarVeiculos(clientes) {
  const veiculos = []
  let i = 0
  for (const c of clientes) {
    for (let k = 0; k < c.placas; k++) {
      i++
      const placa = placaDe(i)
      const m = MODELOS[i % MODELOS.length]
      const r = await garantir(
        `veiculo ${placa}`,
        async () => {
          const l = await prisma.vehicles.findFirst({ where: { tenant_id: BigInt(TENANT), placa }, select: { id: true } })
          return l ? Number(l.id) : null
        },
        () => post('/vehicles', {
          client_id: c.id, placa,
          marca: m.marca, modelo: m.modelo, tipo_veiculo: m.tipo,
          cor: CORES[i % CORES.length],
          // TEXTO, e nao numero: o schema da rota usa `z.string()` para os anos, e a
          // tela sempre manda string. Mandar numero devolve 422 — foi o primeiro
          // achado deste cadastro, e o tipo de rigidez que so aparece quando alguem
          // fala com a API sem ser pela tela.
          ano_fabricacao: String(2016 + (i % 9)), ano_modelo: String(2016 + (i % 9)),
          municipio: c.cidade, uf: 'SP',
          combustivel: m.tipo === 'moto' ? 'gasolina' : 'flex',
        })
      )
      veiculos.push({ id: r.id, placa, cliente: c.id })
      r.novo ? conta.veiculos++ : conta.jaExistiam++
    }
  }
  return veiculos
}

/**
 * Monta o conjunto rastreador + chip + veiculo.
 *
 * E o passo que a sincronizacao NAO faz — `device_assignments` e problema do
 * RASTOR, e a plataforma nunca soube dele. Por isso e o mais importante de
 * exercitar aqui.
 */
async function montar(veiculos, devices, chips) {
  for (let i = 0; i < veiculos.length && i < devices.length; i++) {
    const v = veiculos[i]
    const ja = await prisma.device_assignments.findFirst({
      where: { tenant_id: BigInt(TENANT), vehicle_id: BigInt(v.id), status: 'ativo' },
      select: { id: true },
    })
    if (ja) { conta.jaExistiam++; continue }
    // `data_instalacao` e OBRIGATORIA, e as datas sao escalonadas para a base ter
    // historico em vez de 24 placas instaladas no mesmo dia.
    //
    // O QUE ELA NAO FAZ: ativar. Montar nao ativa — quem grava `ativado_em` e a
    // CONCLUSAO de uma OS de instalacao (v6.8.14/v6.8.22), e e de `ativado_em` que
    // saem a primeira fatura (clausula 12.2) e o aniversario do reajuste (12.3).
    // Conferido depois de rodar: as 24 montagens ficam com `ativado_em` NULO, que
    // e o estado correto de quem foi montado e ainda nao teve a OS concluida.
    // Para a base virar faturavel, o passo seguinte e percorrer as OS.
    const dia = new Date(REFERENCIA)
    dia.setUTCDate(dia.getUTCDate() - i * 11)
    const r = await post('/vehicle-assembly', {
      device_id: devices[i], chip_id: chips[i], vehicle_id: v.id,
      data_instalacao: dia.toISOString().slice(0, 10),
    })
    if (r.status >= 300) {
      throw new Error(`montagem ${v.placa}: HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`)
    }
    conta.montagens++
  }
}

async function resumo() {
  const t = BigInt(TENANT)
  const [cli, vei, dev, chp, mon, pla] = await Promise.all([
    prisma.clients.count({ where: { tenant_id: t } }),
    prisma.vehicles.count({ where: { tenant_id: t } }),
    prisma.devices.count({ where: { tenant_id: t } }),
    prisma.chips.count({ where: { tenant_id: t } }),
    prisma.device_assignments.count({ where: { tenant_id: t, status: 'ativo' } }),
    prisma.plans.count({ where: { tenant_id: t } }),
  ])
  console.log(`\n  empresa ${TENANT}`)
  console.log(`  clientes ....... ${cli}`)
  console.log(`  veiculos ....... ${vei}`)
  console.log(`  rastreadores ... ${dev}`)
  console.log(`  chips .......... ${chp}`)
  console.log(`  montagens ...... ${mon}`)
  console.log(`  planos ......... ${pla}\n`)
}

async function principal() {
  if (SO_RESUMO) { await resumo(); return }

  const email = await autenticar()
  console.log(`autenticado como ${email} (empresa ${TENANT}), falando com ${BASE}/api`)

  // Confere a porta ANTES de cadastrar: se a listagem nao responde, cadastrar
  // 30 registros so vai produzir 30 erros iguais.
  const ping = await get('/clients?per_page=1')
  if (ping.status !== 200) throw new Error(`a API recusou a sessao: HTTP ${ping.status} ${JSON.stringify(ping.json).slice(0, 200)}`)

  await cadastrarPlanos()
  const clientes = await cadastrarClientes()
  const totalPlacas = CLIENTES.reduce((a, c) => a + c.placas, 0)
  const { chips, devices } = await cadastrarChipsERastreadores(totalPlacas + 4) // sobra de estoque, como na vida real
  const veiculos = await cadastrarVeiculos(clientes)
  await montar(veiculos, devices, chips)

  console.log('\ncriados agora:')
  for (const [k, v] of Object.entries(conta)) console.log(`  ${k.padEnd(14)} ${v}`)
  await resumo()
}

principal()
  .catch((e) => { console.error('\nFALHOU:', e.message); process.exitCode = 1 })
  .finally(() => prisma.$disconnect())
