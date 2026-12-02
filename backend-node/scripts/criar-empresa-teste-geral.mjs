/**
 * Cria UMA empresa de teste com os SEIS perfis e dado para cada um exercitar.
 *
 * ─── Por que este script existe, se ja ha `criar-empresas-de-teste.mjs` ───
 *
 * Aquele prova o ONBOARDING (tres empresas de portes diferentes, so admin) e
 * nao cria nenhum outro perfil. O que faltava — e o que a memoria
 * `seis-perfis-de-teste-na-63` cobra — e uma empresa onde CADA perfil tenha o
 * que exercitar: financeiro entrando em Faturas VAZIAS e suporte em Tickets
 * VAZIOS parecem "login funciona" na agenda e sao o oposto disso na reuniao.
 *
 * Entao aqui cada perfil nasce com dado proprio:
 *   admin       tudo, mais os avisos em Notificacoes e o cadastro de Indicadores
 *   financeiro  4 faturas (2 a vencer, 1 vencida, 1 paga), 3 despesas (2 pagas),
 *               e por isso o fluxo de caixa do mes tem entrada E saida
 *   supervisor  clientes, placas, OS, funil (com o lead que veio por indicacao)
 *   vendedor    cadastro em `sellers` ligado por `user_id`, 3 planos, 4 leads,
 *               1 comissao lancada pela ativacao da placa antiga
 *   instalador  cadastro em `installers` ligado por `user_id`, 3 OS no celular
 *               (sempre de hoje em diante) e 1 concluida no historico
 *   suporte     2 tickets abertos
 *
 * A segunda metade disso e o "passado" da empresa, e esta em `completar` —
 * ver o cabecalho daquela secao para por que ele nao podia ser so mais cadastro.
 *
 * ─── A REGUA E DESLIGADA ANTES DE EXISTIR FATURA ──────────────────────
 *
 * Desde 18/09/2026 empresa nova nasce com a regua LIGADA (`padroes-da-empresa.ts`),
 * e `regua-cobranca` roda todo dia as 09:00 em producao. Criar uma fatura
 * vencida numa empresa com regua ligada arma exatamente o mecanismo do disparo
 * em massa de 30/08 — ver a memoria `regua-conta-da-criacao-nao-do-vencimento`.
 * Por isso a ordem aqui nao e negociavel: DESLIGAR a regua, depois faturar.
 *
 * ─── Pelas rotas, e nao pelo banco ────────────────────────────────────
 *
 * Escrever em `tenants` por SQL produz empresa sem ninguem que consiga entrar;
 * escrever usuario por SQL pula a politica de senha. Tudo aqui passa pela
 * mesma porta que a tela usa, entao o que este script prova e o que o sistema
 * faz de verdade.
 *
 * Uso, DE DENTRO do container da api:
 *   docker exec rastor-api node /app/scripts/criar-empresa-teste-geral.mjs
 *   docker exec rastor-api node /app/scripts/criar-empresa-teste-geral.mjs --resumo
 */

import { encode } from '../dist/core/jwt.js'
import { prisma } from '../dist/config/database.js'

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:3000'
const SO_RESUMO = process.argv.includes('--resumo')

/**
 * A senha unica de todas as contas desta empresa.
 *
 * Esta escrita aqui porque a empresa e ficticia e descartavel, e porque quem
 * testa precisa entrar sem depender de mim. Ela cumpre a politica de
 * `core/senha.ts`: 17 caracteres, fora da lista de recusa, e sem pedaco do
 * nome ou do e-mail de nenhuma das contas.
 */
const SENHA = 'Girassol#Azul2026'

const EMPRESA = {
  empresa_nome: 'TESTE GERAL RASTREAMENTO LTDA',
  nome_fantasia: 'Teste Geral',
  cnpj: '44444444000164',
  email: 'contato.testegeral@rastor.com.br',
  telefone: '4433221100',
  endereco: 'AVENIDA BRASIL',
  numero: '1200',
  bairro: 'CENTRO',
  cep: '86010000',
  cidade: 'LONDRINA',
  estado: 'PR',
  // Manual: sem plataforma configurada, nada aqui e sobrescrito pela
  // sincronizacao e nenhum bloqueio alcanca aparelho de verdade.
  modo_operacao: 'manual',
  admin_nome: 'Diretor Teste Geral',
  admin_email: 'admin.geral@rastor.com.br',
  admin_senha: SENHA,
}

/** Os cinco perfis que nascem DEPOIS da empresa, pela `POST /users`. */
const EQUIPE = [
  { perfil: 'financeiro', nome: 'Financeiro Teste Geral', email: 'financeiro.geral@rastor.com.br', telefone: '44999000001' },
  { perfil: 'supervisor', nome: 'Supervisor Teste Geral', email: 'supervisor.geral@rastor.com.br', telefone: '44999000002' },
  { perfil: 'vendedor', nome: 'Vendedor Teste Geral', email: 'vendedor.geral@rastor.com.br', telefone: '44999000003', comissao: 10 },
  { perfil: 'instalador', nome: 'Tecnico Teste Geral', email: 'tecnico.geral@rastor.com.br', telefone: '44999000004' },
  { perfil: 'suporte', nome: 'Suporte Teste Geral', email: 'suporte.geral@rastor.com.br', telefone: '44999000005' },
]

const PLANOS = [
  { nome: 'Rastreamento Essencial', valor: 79.9 },
  { nome: 'Rastreamento Plus', valor: 69.9 },
  { nome: 'Frota', valor: 54.9 },
]

// ─── Documentos com digito verificador de verdade ──────────────────────
//
// `clients` valida CPF/CNPJ (core/documento.ts). Numero inventado a mao seria
// recusado na criacao do cliente — e a recusa apareceria no meio do roteiro,
// nao aqui.

function digitoCpf(digitos) {
  const qtd = digitos.length
  let s = 0
  for (let i = 0; i < qtd; i++) s += digitos[i] * (qtd + 1 - i)
  const r = (s * 10) % 11
  return r === 10 ? 0 : r
}

function cpfDe(n) {
  const base = String(52000000000 + n * 137).slice(0, 9).split('').map(Number)
  const d1 = digitoCpf(base)
  const d2 = digitoCpf([...base, d1])
  return `${base.join('')}${d1}${d2}`
}

function cnpjDe(n) {
  const base = `${String(41000000 + n * 173).slice(0, 8)}0001`
  const pesos1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
  const pesos2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
  const dv = (digitos, pesos) => {
    const s = digitos.reduce((a, d, i) => a + d * pesos[i], 0)
    const r = s % 11
    return r < 2 ? 0 : 11 - r
  }
  const d = base.split('').map(Number)
  const d1 = dv(d, pesos1)
  const d2 = dv([...d, d1], pesos2)
  return `${base}${d1}${d2}`
}

// ─── Placa, IMEI e ICCID deterministicos ───────────────────────────────

const LETRAS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const placaDe = (i) => `TG${LETRAS[(i * 5) % 26]}${i}${LETRAS[(i * 7 + 3) % 26]}${(i * 3) % 10}${(i * 9) % 10}`

function imeiDe(i) {
  const base = String(35900000000000n + BigInt(i) * 4177n).slice(0, 14)
  let soma = 0
  for (let k = 0; k < 14; k++) {
    let n = Number(base[13 - k])
    if (k % 2 === 0) { n *= 2; if (n > 9) n -= 9 }
    soma += n
  }
  return base + String((10 - (soma % 10)) % 10)
}

const iccidDe = (i) => `8955${String(2000000000000000 + i * 104729).slice(0, 16)}`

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
const get = (c, t) => chamar('GET', c, undefined, t)
const put = (c, b, t) => chamar('PUT', c, b, t)

async function garantir(rotulo, achar, criar) {
  const existente = await achar()
  if (existente) { conta.jaExistiam++; return { id: existente, novo: false } }
  const r = await criar()
  if (r.status >= 300) throw new Error(`${rotulo}: HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`)
  const id = r.json?.data?.id ?? r.json?.id
  if (!id) throw new Error(`${rotulo}: criado sem id — ${JSON.stringify(r.json).slice(0, 200)}`)
  return { id: Number(id), novo: true }
}

const conta = { criados: 0, jaExistiam: 0 }
const marcar = (r) => { if (r.novo) conta.criados++; return r.id }

const hoje = new Date()
const dia = (offset) => {
  const d = new Date(hoje)
  d.setUTCDate(d.getUTCDate() + offset)
  return d.toISOString().slice(0, 10)
}

// ─── Etapas ────────────────────────────────────────────────────────────

async function autenticarComoMaster() {
  const s = await prisma.users.findFirst({
    where: { perfil: 'super_admin', status: 'ativo' },
    select: { id: true, email: true },
  })
  if (!s) throw new Error('nao ha super_admin ativo — nao ha quem crie empresa')
  TOKEN = await encode({ sub: Number(s.id), tenant_id: null, perfil: 'super_admin' })
  return s.email
}

async function criarEmpresa() {
  const r = await garantir('empresa',
    async () => {
      const t = await prisma.tenants.findFirst({ where: { cnpj: EMPRESA.cnpj }, select: { id: true } })
      return t ? Number(t.id) : null
    },
    () => post('/admin/tenants', EMPRESA))
  return marcar(r)
}

async function tokenDoUsuario(tenantId, perfil) {
  const u = await prisma.users.findFirst({
    where: { tenant_id: BigInt(tenantId), perfil, status: 'ativo' },
    select: { id: true },
  })
  if (!u) throw new Error(`empresa ${tenantId} sem usuario de perfil ${perfil}`)
  return encode({ sub: Number(u.id), tenant_id: tenantId, perfil })
}

async function criarEquipe(tenantId, tk) {
  const ids = {}
  for (const p of EQUIPE) {
    const r = await garantir(`usuario ${p.email}`,
      async () => {
        const u = await prisma.users.findFirst({
          where: { tenant_id: BigInt(tenantId), email: p.email }, select: { id: true },
        })
        return u ? Number(u.id) : null
      },
      () => post('/users', {
        nome: p.nome, email: p.email, senha: SENHA, telefone: p.telefone,
        perfil: p.perfil, comissao: p.comissao ?? 0,
      }, tk))
    ids[p.perfil] = marcar(r)
  }
  return ids
}

/**
 * Desliga a regua ANTES de existir qualquer fatura. Ver o cabecalho.
 */
async function desligarRegua(tenantId, tk) {
  const r = await get('/dunning/rules', tk)
  const regras = r.json?.data ?? []
  for (const regra of regras) {
    if (Number(regra.ativo) === 0) continue
    const u = await put(`/dunning/rules/${regra.id}`, { ativo: 0 }, tk)
    if (u.status >= 300) throw new Error(`desligar regua ${regra.id}: HTTP ${u.status}`)
    console.log(`  regua "${regra.nome}" DESLIGADA (id ${regra.id})`)
  }
  const ativas = await prisma.dunning_rules.count({ where: { tenant_id: BigInt(tenantId), ativo: 1 } })
  if (ativas > 0) throw new Error(`ainda ha ${ativas} regua(s) ligada(s) — nao vou criar fatura`)
}

async function popular(tenantId, tk, equipe) {
  const t = BigInt(tenantId)
  const achou = (id) => (id ? Number(id) : null)

  // ── planos (tabela de precos do vendedor) ──
  const planos = []
  for (const p of PLANOS) {
    const r = await garantir(`plano ${p.nome}`,
      async () => achou((await prisma.plans.findFirst({ where: { tenant_id: t, nome: p.nome }, select: { id: true } }))?.id),
      () => post('/plans', { nome: p.nome, valor: p.valor, periodicidade: 'mensal', tempo_contrato: 12 }, tk))
    planos.push(marcar(r))
  }

  // ── ponto de instalacao ──
  const ponto = marcar(await garantir('ponto de instalacao',
    async () => achou((await prisma.installation_points.findFirst({ where: { tenant_id: t }, select: { id: true } }))?.id),
    () => post('/installation-points', {
      nome: 'Oficina Central', responsavel: 'Tecnico Teste Geral',
      endereco: 'RUA DAS OFICINAS, 45', cidade: EMPRESA.cidade, estado: EMPRESA.estado,
      telefone: '4433220000', valor_por_instalacao: 80,
    }, tk)))

  // ── instalador ligado ao LOGIN do tecnico ──
  //
  // Sem `user_id`, `instaladorDaSessao` devolve null e o celular do tecnico
  // lista as ordens de TODA a empresa (service-orders.service.ts).
  const instalador = marcar(await garantir('instalador',
    async () => achou((await prisma.installers.findFirst({ where: { tenant_id: t }, select: { id: true } }))?.id),
    () => post('/installers', {
      nome: 'Tecnico Teste Geral', telefone: '44999000004', cidade: EMPRESA.cidade,
      valor_instalacao: 60, codigo: 'TEC01', user_id: equipe.instalador,
    }, tk)))

  // ── vendedor ligado ao LOGIN do vendedor ──
  //
  // Sem este vinculo, "Minhas Comissoes" so sabe dizer que ele nao tem cadastro.
  const vendedor = marcar(await garantir('vendedor',
    async () => achou((await prisma.sellers.findFirst({ where: { tenant_id: t }, select: { id: true } }))?.id),
    () => post('/sellers', {
      nome: 'Vendedor Teste Geral', telefone: '44999000003', cidade: EMPRESA.cidade,
      comissao: 10, meta_mensal: 5000, user_id: equipe.vendedor,
    }, tk)))

  // ── clientes ──
  const CLIENTES = [
    { nome: 'TRANSPORTES AURORA LTDA', doc: cnpjDe(1), placas: 2, email: 'financeiro@transportesaurora.teste' },
    { nome: 'LOCADORA HORIZONTE LTDA', doc: cnpjDe(2), placas: 1, email: 'contato@locadorahorizonte.teste' },
    { nome: 'MARIA FERNANDES DA SILVA', doc: cpfDe(3), placas: 1, email: null },
  ]
  const clientes = []
  for (const [i, c] of CLIENTES.entries()) {
    const r = await garantir(`cliente ${c.nome}`,
      async () => achou((await prisma.clients.findFirst({ where: { tenant_id: t, cpf_cnpj: c.doc }, select: { id: true } }))?.id),
      () => post('/clients', {
        nome: c.nome, cpf_cnpj: c.doc, email: c.email,
        // Numero ficticio, e de proposito: a empresa esta em modo manual e sem
        // integracao de WhatsApp, entao nada sai — mas se um dia sair, nao sai
        // para o telefone de ninguem.
        whatsapp: `4499911${String(1000 + i).slice(0, 4)}`,
        endereco: 'RUA DOS TESTES', numero_endereco: String(100 + i),
        cidade: EMPRESA.cidade, estado: EMPRESA.estado,
        forma_pagamento: 'boleto', periodicidade: 'mensal',
      }, tk))
    clientes.push({ id: marcar(r), placas: c.placas, nome: c.nome })
  }

  // ── estoque, veiculo e MONTAGEM, na ordem em que a operacao acontece ──
  //
  // Quem monta e a GESTAO (o tecnico leva 403 em /vehicle-assembly). O conjunto
  // montado existe para o tecnico CONFERIR IMEI e ICCID contra o aparelho.
  let n = 0
  const veiculos = []
  for (const c of clientes) {
    for (let k = 0; k < c.placas; k++) {
      n++
      const iccid = iccidDe(n)
      const chip = await garantir(`chip ${iccid}`,
        async () => achou((await prisma.chips.findFirst({ where: { tenant_id: t, iccid }, select: { id: true } }))?.id),
        () => post('/chips', { iccid, operadora: ['VIVO', 'CLARO', 'TIM'][n % 3], apn: 'internet' }, tk))
      marcar(chip)

      const imei = imeiDe(n)
      const dev = await garantir(`rastreador ${imei}`,
        async () => achou((await prisma.devices.findFirst({ where: { tenant_id: t, imei }, select: { id: true } }))?.id),
        () => post('/devices', {
          imei, modelo: ['GT06N', 'ST310U', 'J16'][n % 3],
          fabricante: ['CONCOX', 'SUNTECH', 'JIMI'][n % 3],
          tecnologia: n % 2 === 0 ? '4G' : '2G',
        }, tk))
      marcar(dev)

      const placa = placaDe(n)
      const vei = await garantir(`veiculo ${placa}`,
        async () => achou((await prisma.vehicles.findFirst({ where: { tenant_id: t, placa }, select: { id: true } }))?.id),
        () => post('/vehicles', {
          client_id: c.id, placa,
          marca: ['VOLKSWAGEN', 'FIAT', 'TOYOTA', 'HONDA'][n % 4],
          modelo: ['GOL 1.6', 'STRADA', 'HILUX', 'CG 160'][n % 4],
          tipo_veiculo: ['carro', 'carro', 'caminhonete', 'moto'][n % 4],
          cor: ['BRANCO', 'PRATA', 'PRETO', 'VERMELHO'][n % 4],
          ano_fabricacao: String(2018 + (n % 6)), ano_modelo: String(2018 + (n % 6)),
          municipio: EMPRESA.cidade, uf: EMPRESA.estado,
          combustivel: n % 4 === 3 ? 'gasolina' : 'flex',
          // O PRECO VEM ANTES DA OS: sem plano na placa, concluir a ordem nao
          // comissiona ninguem e a placa nao entra no MRR.
          plan_id: planos[n % planos.length],
        }, tk))
      const vid = marcar(vei)
      veiculos.push({ id: vid, placa, client_id: c.id, device_id: dev.id, imei, iccid })

      const jaMontado = await prisma.device_assignments.findFirst({
        where: { tenant_id: t, vehicle_id: BigInt(vid), status: 'ativo' }, select: { id: true },
      })
      if (jaMontado) { conta.jaExistiam++; continue }
      const m = await post('/vehicle-assembly', {
        device_id: dev.id, chip_id: chip.id, vehicle_id: vid, data_instalacao: dia(-30 - n),
      }, tk)
      if (m.status >= 300) throw new Error(`montagem ${placa}: HTTP ${m.status} ${JSON.stringify(m.json).slice(0, 200)}`)
      conta.criados++
    }
  }

  // ── ordens de servico do TECNICO ──
  const ORDENS = [
    { tipo_servico: 'instalacao', v: 0, status: 'aberta', quando: 0, desc: 'Instalacao do rastreador no veiculo do cliente. Conferir IMEI e ICCID antes de fechar.' },
    { tipo_servico: 'instalacao', v: 1, status: 'agendada', quando: 1, desc: 'Instalacao agendada. Cliente pede para ligar 30 minutos antes.' },
    { tipo_servico: 'manutencao', v: 2, status: 'agendada', quando: 2, desc: 'Cliente relata que o rastreador parou de reportar posicao ha dois dias.' },
  ]
  const ordens = []
  for (const [i, o] of ORDENS.entries()) {
    const v = veiculos[o.v]
    const r = await garantir(`OS ${o.tipo_servico} ${v.placa}`,
      async () => achou((await prisma.service_orders.findFirst({
        where: { tenant_id: t, vehicle_id: BigInt(v.id), tipo_servico: o.tipo_servico }, select: { id: true },
      }))?.id),
      () => post('/service-orders', {
        tipo_servico: o.tipo_servico, client_id: v.client_id, vehicle_id: v.id, device_id: v.device_id,
        installer_id: instalador, installation_point_id: ponto, seller_id: vendedor,
        endereco: `RUA DOS TESTES, ${100 + i} — ${EMPRESA.cidade}/${EMPRESA.estado}`,
        valor: [150, 150, 90][i],
        data_agendada: `${dia(o.quando)}T13:00:00.000Z`,
        descricao_problema: o.desc,
      }, tk))
    const oid = marcar(r)
    ordens.push(oid)
    if (r.novo && o.status !== 'aberta') await put(`/service-orders/${oid}`, { status: o.status }, tk)
  }

  // ── funil do vendedor ──
  //
  // `vendedor_id` do lead aponta para `users`, e nao para `sellers` — os dois
  // se chamam "vendedor" e sao tabelas diferentes (memoria
  // `vendedor-tem-dois-significados`).
  const LEADS = [
    { nome: 'CARLOS EDUARDO MARTINS', estagio: 'novo', origem: 'site', valor: 79.9, veiculos: 1, obs: 'Pediu orcamento pelo site.' },
    { nome: 'AGROPECUARIA VALE VERDE LTDA', estagio: 'qualificado', origem: 'indicacao', valor: 549, veiculos: 10, obs: 'Frota de 10 caminhonetes, indicado por cliente atual.' },
    { nome: 'JULIANA PEREIRA RAMOS', estagio: 'proposta', origem: 'whatsapp', valor: 159.8, veiculos: 2, obs: 'Proposta enviada, aguardando retorno.' },
    { nome: 'EXPRESSO NORTE TRANSPORTES LTDA', estagio: 'negociacao', origem: 'google_ads', valor: 1098, veiculos: 20, obs: 'Negociando desconto por volume.' },
  ]
  for (const l of LEADS) {
    const r = await garantir(`lead ${l.nome}`,
      async () => achou((await prisma.client_leads.findFirst({ where: { tenant_id: t, nome: l.nome }, select: { id: true } }))?.id),
      () => post('/leads', {
        nome: l.nome, estagio: l.estagio, origem: l.origem,
        telefone: '44999880000', whatsapp: '44999880000',
        cidade: EMPRESA.cidade, estado: EMPRESA.estado,
        veiculo_quantidade: l.veiculos, valor_estimado: l.valor,
        vendedor_id: equipe.vendedor, observacao: l.obs, proxima_acao: dia(2),
      }, tk))
    marcar(r)
  }

  // ── financeiro: faturas, despesas ──
  //
  // A vencida existe para a tela de inadimplencia ter o que mostrar. Ela so e
  // segura porque a regua desta empresa esta DESLIGADA (ver `desligarRegua`).
  //
  // A PROCURA E POR "cliente ja tem fatura em aberto?", e nao pela data de
  // vencimento. O vencimento sai de `dia(+10)`, que depende do DIA em que o
  // script roda: procurar por ele faz o script achar nada tres dias depois e
  // criar tudo de novo — foi o que aconteceu em 28/09/2026, quando a segunda
  // rodada duplicou as tres faturas de 25/09. A pergunta certa nao e "existe
  // a fatura que eu criaria hoje", e sim "este cliente ja esta faturado".
  // De quebra, isso respeita a fatura que `faturas-recorrentes` emitir sozinho.
  const FATURAS = [
    { cliente: 0, valor: 159.8, venc: 10 },
    { cliente: 1, valor: 79.9, venc: 20 },
    { cliente: 2, valor: 79.9, venc: -8 },
  ]
  for (const f of FATURAS) {
    const c = clientes[f.cliente]
    const venc = dia(f.venc)
    const r = await garantir(`fatura em aberto de ${c.nome}`,
      async () => achou((await prisma.invoices.findFirst({
        where: { tenant_id: t, client_id: BigInt(c.id), status: { notIn: ['pago', 'cancelado'] } }, select: { id: true },
      }))?.id),
      () => post('/invoices', { client_id: c.id, valor: f.valor, vencimento: venc, recorrente: false }, tk))
    marcar(r)
  }

  const DESPESAS = [
    { descricao: 'Compra de 4 rastreadores', categoria: 'equipamento', valor: 640, data: dia(-12), fornecedor: 'DISTRIBUIDORA DE RASTREADORES LTDA' },
    { descricao: 'Mensalidade da plataforma de rastreamento', categoria: 'plataforma', valor: 350, data: dia(-5), fornecedor: 'PLATAFORMA TESTE' },
    { descricao: 'Instalacoes do mes — tecnico', categoria: 'instalacao', valor: 180, data: dia(-3), fornecedor: 'Tecnico Teste Geral' },
  ]
  for (const d of DESPESAS) {
    const r = await garantir(`despesa ${d.descricao}`,
      async () => achou((await prisma.expenses.findFirst({ where: { tenant_id: t, descricao: d.descricao }, select: { id: true } }))?.id),
      () => post('/expenses', d, tk))
    marcar(r)
  }

  // ── suporte: tickets ──
  const TICKETS = [
    { cliente: 0, assunto: 'Aplicativo nao mostra a posicao do caminhao', prioridade: 'alta', descricao: 'Cliente informa que a placa parou de atualizar no app desde ontem a noite.' },
    { cliente: 2, assunto: 'Trocar o e-mail do boleto', prioridade: 'baixa', descricao: 'Cliente pede para enviar a fatura em outro e-mail a partir do proximo mes.' },
  ]
  for (const tk2 of TICKETS) {
    const c = clientes[tk2.cliente]
    const r = await garantir(`ticket ${tk2.assunto}`,
      async () => achou((await prisma.support_tickets.findFirst({ where: { tenant_id: t, assunto: tk2.assunto }, select: { id: true } }))?.id),
      () => post('/support-tickets', {
        client_id: c.id, assunto: tk2.assunto, descricao: tk2.descricao, prioridade: tk2.prioridade,
      }, tk))
    marcar(r)
  }

  return { veiculos, ordens, clientes, planos, vendedor, instalador, ponto, equipe }
}

// ─────────────────────────────────────────────────────────────────────
// SEGUNDA LEVA — 28/09/2026
//
// O que `popular` monta e a empresa no PRIMEIRO dia: cadastro feito, nada
// tendo acontecido ainda. Serve para o tecnico e o supervisor, e deixa cinco
// telas vazias — e tela vazia nao prova revisao nenhuma:
//
//   Indicadores        cadastro novo (Equipe), sem uma linha para olhar
//   Minhas Comissoes   zero, porque comissao nasce na ATIVACAO da placa
//   Fluxo de caixa     so le fatura PAGA e despesa PAGA; nao havia nenhuma
//   Reajuste anual     so lista placa ativada ha mais de 12 meses
//   Notificacoes       vazia
//
// As cinco se resolvem com HISTORIA: a empresa precisa de um passado, e nao
// de mais cadastro. Por isso aqui ha uma instalacao de 13 meses atras, que e
// concluida pela rota de verdade (ativa a placa e lanca a comissao sozinha) e
// so DEPOIS tem as datas recuadas — nao existe rota que crie passado, e
// inventar a comissao por SQL provaria o SQL, e nao o sistema.
// ─────────────────────────────────────────────────────────────────────

/** Ha quantos meses a placa "antiga" foi ativada. >12 para cair no reajuste. */
const MESES_DE_HISTORIA = 13

const recuado = (meses) => {
  const d = new Date(hoje)
  d.setUTCMonth(d.getUTCMonth() - meses)
  d.setUTCHours(13, 0, 0, 0)
  return d
}

const INDICADORES = [
  {
    nome: 'JOSE CARLOS DE OLIVEIRA - OFICINA DO ZECA', cpf_cnpj: cpfDe(21),
    telefone: '44999770001', email: 'zeca@oficinadozeca.teste', chave_pix: '44999770001',
    recompensa_padrao: 50,
    observacao: 'Mecanico. Indica os clientes da oficina; recebe por cliente que fecha.',
  },
  {
    nome: 'DESPACHANTE VALE DO IVAI LTDA', cpf_cnpj: cnpjDe(22),
    telefone: '44999770002', email: 'contato@despachantevale.teste', chave_pix: 'contato@despachantevale.teste',
    recompensa_padrao: 80,
    observacao: 'Despachante. Indica frota na hora de transferir o veiculo.',
  },
  {
    nome: 'ANA PAULA RIBEIRO - CORRETORA DE SEGUROS', cpf_cnpj: cpfDe(23),
    telefone: '44999770003', email: null, chave_pix: cpfDe(23),
    // Nulo e diferente de zero: aqui ainda nao se combinou valor nenhum, e
    // zero diria "combinamos nao pagar" (ver o comentario da coluna).
    recompensa_padrao: null,
    observacao: 'Corretora. Ainda sem valor combinado.',
  },
]

const AVISOS = [
  { assunto: 'Bem-vindo ao RASTOR', mensagem: 'Esta empresa e de TESTE. Nada aqui alcanca cliente de verdade: nao ha integracao de WhatsApp, SMS, e-mail nem cobranca configurada.' },
  { assunto: 'Regua de cobranca desligada', mensagem: 'A regua desta empresa esta DESLIGADA de proposito, para que a fatura vencida nao dispare mensagem nenhuma.' },
  { assunto: 'Fatura vencida na carteira', mensagem: 'Ha uma fatura vencida em aberto. Ela existe para a tela de inadimplencia ter o que mostrar.' },
]

/**
 * O passado da empresa: a placa antiga, a comissao, o caixa e os avisos.
 */
async function completar(tenantId, tk, base) {
  const t = BigInt(tenantId)
  const achou = (id) => (id ? Number(id) : null)

  // ── Indicadores (Equipe > Indicadores, cadastro de 26/09/2026) ──
  const indicadores = []
  for (const i of INDICADORES) {
    const r = await garantir(`indicador ${i.nome}`,
      async () => achou((await prisma.indicadores.findFirst({ where: { tenant_id: t, nome: i.nome }, select: { id: true } }))?.id),
      () => post('/indicadores', i, tk))
    indicadores.push(marcar(r))
  }

  // ── O lead que veio por indicacao aponta QUEM indicou ──
  //
  // Sem isso o campo novo do funil fica nulo em todos os leads, e a coluna
  // "Indicado por" parece nao funcionar.
  const leadIndicado = await prisma.client_leads.findFirst({
    where: { tenant_id: t, origem: 'indicacao' }, select: { id: true, indicador_id: true },
  })
  if (leadIndicado && leadIndicado.indicador_id === null) {
    const u = await put(`/leads/${leadIndicado.id}`, { indicador_id: indicadores[0] }, tk)
    if (u.status >= 300) throw new Error(`lead indicado: HTTP ${u.status} ${JSON.stringify(u.json).slice(0, 200)}`)
    conta.criados++
  } else { conta.jaExistiam++ }

  // ── Os clientes tem DONO ──
  //
  // Desde 26/09/2026 o vendedor so ve o cliente cujo `vendedor_id` e o login
  // dele (`core/escopo-do-dono.ts`). `popular` cria os clientes pelo admin, e
  // sem dono: medido em 28/09, a tela de Clientes do vendedor respondia 200
  // com ZERO registros — que na tela e indistinguivel de "a empresa esta
  // vazia", exatamente o engano que esta empresa existe para nao repetir.
  // Os leads ja nasciam com `vendedor_id`; os clientes nao.
  for (const c of base.clientes) {
    const dono = await prisma.clients.findFirst({ where: { tenant_id: t, id: BigInt(c.id) }, select: { vendedor_id: true } })
    if (dono?.vendedor_id) { conta.jaExistiam++; continue }
    const u = await put(`/clients/${c.id}`, { vendedor_id: base.equipe.vendedor }, tk)
    if (u.status >= 300) throw new Error(`dono do cliente ${c.id}: HTTP ${u.status} ${JSON.stringify(u.json).slice(0, 200)}`)
    conta.criados++
  }

  // ── Um cadastro FICTICIO ──
  //
  // `tipo_cadastro: 'ficticio'` e o cliente anotado as pressas — so o nome, sem
  // documento. Ele fica FORA da listagem padrao e fora da contagem por status
  // (clients.service), e por isso a unica forma de conferir que o recorte
  // funciona e ter um: sem nenhum, o filtro "Ficticios" abre vazio tanto se
  // estiver certo quanto se estiver quebrado.
  const FICTICIO = 'CONTATO DA FEIRA — ORCAMENTO DE 6 CAMINHOES'
  const ficticio = await garantir(`cliente ficticio`,
    async () => achou((await prisma.clients.findFirst({ where: { tenant_id: t, tipo_cadastro: 'ficticio' }, select: { id: true } }))?.id),
    () => post('/clients', {
      nome: FICTICIO, tipo_cadastro: 'ficticio',
      whatsapp: '44999660000', observacoes: 'Pediu proposta na feira. Documento ainda nao informado.',
      vendedor_id: base.equipe.vendedor,
    }, tk))
  marcar(ficticio)

  // ── Avisos (Notificacoes) ──
  //
  // `tipo: sistema` de proposito: whatsapp/sms/email nesta tela sao registro
  // de mensagem enviada, e esta empresa nao envia nada a ninguem.
  for (const a of AVISOS) {
    const r = await garantir(`aviso ${a.assunto}`,
      async () => achou((await prisma.notifications.findFirst({ where: { tenant_id: t, assunto: a.assunto }, select: { id: true } }))?.id),
      () => post('/notifications', { tipo: 'sistema', assunto: a.assunto, mensagem: a.mensagem }, tk))
    marcar(r)
  }

  // ── A instalacao de 13 meses atras ──
  //
  // A quarta placa (a que nenhuma OS pendente usa) e a que ja esta no ar ha
  // mais de um ano. Concluir a ordem pela rota faz TRES coisas de uma vez:
  // grava `device_assignments.ativado_em` (ativacao comercial), lanca a
  // comissao do vendedor da ordem, e da ao tecnico um servico no historico.
  const antiga = base.veiculos[3]
  const quando = recuado(MESES_DE_HISTORIA)
  const osAntiga = await garantir(`OS historica ${antiga.placa}`,
    async () => achou((await prisma.service_orders.findFirst({
      where: { tenant_id: t, vehicle_id: BigInt(antiga.id), tipo_servico: 'instalacao' }, select: { id: true },
    }))?.id),
    () => post('/service-orders', {
      tipo_servico: 'instalacao', client_id: antiga.client_id, vehicle_id: antiga.id, device_id: antiga.device_id,
      installer_id: base.instalador, installation_point_id: base.ponto, seller_id: base.vendedor,
      endereco: `RUA DOS TESTES, 104 - ${EMPRESA.cidade}/${EMPRESA.estado}`,
      valor: 150,
      data_agendada: quando.toISOString(),
      descricao_problema: 'Instalacao do primeiro veiculo do cliente.',
    }, tk))
  marcar(osAntiga)

  const jaConcluida = await prisma.service_orders.findFirst({
    where: { id: BigInt(osAntiga.id), tenant_id: t, status: 'concluida' }, select: { id: true },
  })
  if (jaConcluida) {
    conta.jaExistiam++
  } else {
    const f = await post(`/service-orders/${osAntiga.id}/finish`, {
      observacoes: 'Instalacao concluida e equipamento transmitindo.',
      assinatura_nome: 'MARIA FERNANDES DA SILVA',
    }, tk)
    if (f.status >= 300) throw new Error(`concluir OS ${osAntiga.id}: HTTP ${f.status} ${JSON.stringify(f.json).slice(0, 300)}`)
    console.log(`  OS ${osAntiga.id} concluida — ativacao: ${f.json?.data?.ativacao?.status ?? '?'}`)
    conta.criados++

    // ── E SO AGORA o passado ──
    //
    // As rotas gravam sempre "agora", e esta certo: nao existe (nem deve
    // existir) rota que conclua uma ordem no ano passado. Recuar aqui, DEPOIS
    // de o sistema ter feito o que faz, e o unico jeito de a tela de Reajuste
    // anual ter uma placa com aniversario vencido para mostrar.
    const receber = new Date(quando)
    receber.setUTCDate(receber.getUTCDate() + 30)
    await prisma.service_orders.updateMany({
      where: { id: BigInt(osAntiga.id), tenant_id: t },
      data: { data_conclusao: quando, data_agendada: quando, created_at: quando, updated_at: quando },
    })
    await prisma.device_assignments.updateMany({
      where: { tenant_id: t, vehicle_id: BigInt(antiga.id), status: 'ativo' },
      data: { ativado_em: quando, data_instalacao: quando },
    })
    await prisma.seller_commissions.updateMany({
      where: { tenant_id: t, vehicle_id: BigInt(antiga.id) },
      data: { created_at: quando, data_receber: receber },
    })
  }

  // ── Fluxo de caixa: ele so soma fatura PAGA e despesa PAGA ──
  //
  // As tres faturas de `popular` ficam como estao (duas a vencer, uma
  // vencida) — baixar uma delas apagaria a inadimplencia da tela. A receita
  // do caixa vem de uma QUARTA, vencida no mes passado e ja recebida.
  //
  // Procurada por "ja existe fatura PAGA nesta empresa?", e nao pela data —
  // pelo mesmo motivo das tres de cima: o vencimento vem de `dia(-24)` e muda
  // todo dia, entao a busca por data faria uma fatura paga nova por rodada.
  const cliente = base.clientes[0]
  const vencimentoDaPaga = dia(-24)
  const paga = await garantir('fatura ja recebida',
    async () => achou((await prisma.invoices.findFirst({
      where: { tenant_id: t, status: 'pago' }, select: { id: true },
    }))?.id),
    () => post('/invoices', { client_id: cliente.id, valor: 159.8, vencimento: vencimentoDaPaga, recorrente: false }, tk))
  marcar(paga)
  const statusDaPaga = await prisma.invoices.findFirst({ where: { id: BigInt(paga.id) }, select: { status: true } })
  if (statusDaPaga?.status !== 'pago') {
    const b = await post(`/invoices/${paga.id}/pay`, {}, tk)
    if (b.status >= 300) throw new Error(`baixa da fatura ${paga.id}: HTTP ${b.status} ${JSON.stringify(b.json).slice(0, 200)}`)
    conta.criados++
  } else { conta.jaExistiam++ }

  // Duas das tres despesas pagas; a terceira fica em aberto, para Contas a
  // Pagar nao ficar vazia.
  const despesas = await prisma.expenses.findMany({
    where: { tenant_id: t }, orderBy: { id: 'asc' }, select: { id: true, status: true },
  })
  for (const d of despesas.slice(0, 2)) {
    if (d.status === 'pago') { conta.jaExistiam++; continue }
    const b = await post(`/expenses/${d.id}/pay`, {}, tk)
    if (b.status >= 300) throw new Error(`baixa da despesa ${d.id}: HTTP ${b.status}`)
    conta.criados++
  }

  // ── A agenda do tecnico nao pode nascer no passado ──
  //
  // As ordens pendentes sao criadas com data relativa ao dia em que o script
  // roda. Numa demonstracao uma semana depois, a agenda de hoje aparece vazia
  // e as tres ordens ficam atrasadas — parece defeito, e e so o calendario.
  // Aqui elas voltam para hoje, amanha e depois.
  const pendentes = await prisma.service_orders.findMany({
    where: { tenant_id: t, status: { in: ['aberta', 'agendada', 'em_andamento'] } },
    orderBy: { id: 'asc' }, select: { id: true, data_agendada: true },
  })
  const inicioDeHoje = new Date(`${dia(0)}T00:00:00.000Z`)
  for (const [i, o] of pendentes.entries()) {
    if (o.data_agendada && o.data_agendada >= inicioDeHoje) { conta.jaExistiam++; continue }
    const u = await put(`/service-orders/${o.id}`, { data_agendada: `${dia(i)}T13:00:00.000Z` }, tk)
    if (u.status >= 300) throw new Error(`reagendar OS ${o.id}: HTTP ${u.status} ${JSON.stringify(u.json).slice(0, 200)}`)
    console.log(`  OS ${o.id} reagendada para ${dia(i)}`)
    conta.criados++
  }

  return { indicadores, osAntiga: osAntiga.id, placaAntiga: antiga.placa }
}

async function resumo() {
  const t = await prisma.tenants.findFirst({
    where: { cnpj: EMPRESA.cnpj },
    select: { id: true, nome_fantasia: true, modo_operacao: true, ambiente: true },
  })
  if (!t) { console.log('\nempresa NAO CRIADA\n'); return }
  const id = t.id
  const [cli, vei, dev, chp, mon, os, lead, inv, exp, tic, reguaLigada] = await Promise.all([
    prisma.clients.count({ where: { tenant_id: id } }),
    prisma.vehicles.count({ where: { tenant_id: id } }),
    prisma.devices.count({ where: { tenant_id: id } }),
    prisma.chips.count({ where: { tenant_id: id } }),
    prisma.device_assignments.count({ where: { tenant_id: id, status: 'ativo' } }),
    prisma.service_orders.count({ where: { tenant_id: id } }),
    prisma.client_leads.count({ where: { tenant_id: id } }),
    prisma.invoices.count({ where: { tenant_id: id } }),
    prisma.expenses.count({ where: { tenant_id: id } }),
    prisma.support_tickets.count({ where: { tenant_id: id } }),
    prisma.dunning_rules.count({ where: { tenant_id: id, ativo: 1 } }),
  ])
  // A segunda leva tem resumo proprio porque cada linha aqui e uma TELA que
  // ficaria vazia: contar so cadastro nao diria se o passado da empresa existe.
  const [ind, avisos, ativadas, comissoes, pagasInv, pagasExp, concluidas] = await Promise.all([
    prisma.indicadores.count({ where: { tenant_id: id } }),
    prisma.notifications.count({ where: { tenant_id: id } }),
    prisma.device_assignments.count({ where: { tenant_id: id, status: 'ativo', ativado_em: { not: null } } }),
    prisma.seller_commissions.count({ where: { tenant_id: id } }),
    prisma.invoices.count({ where: { tenant_id: id, status: 'pago' } }),
    prisma.expenses.count({ where: { tenant_id: id, status: 'pago' } }),
    prisma.service_orders.count({ where: { tenant_id: id, status: 'concluida' } }),
  ])
  const users = await prisma.users.findMany({
    where: { tenant_id: id }, orderBy: { id: 'asc' }, select: { email: true, perfil: true, status: true },
  })

  console.log(`\nempresa ${id} · ${t.nome_fantasia} · modo ${t.modo_operacao} · ambiente ${t.ambiente ?? '-'}`)
  console.log(`  ${cli} clientes · ${vei} placas · ${dev} rastreadores · ${chp} chips · ${mon} montagens`)
  console.log(`  ${os} ordens (${concluidas} concluida(s)) · ${lead} leads · ${inv} faturas · ${exp} despesas · ${tic} tickets`)
  console.log(`  ${ind} indicadores · ${avisos} avisos · ${ativadas} placa(s) ATIVADA(s) · ${comissoes} comissao(oes)`)
  console.log(`  caixa: ${pagasInv} fatura(s) paga(s), ${pagasExp} despesa(s) paga(s)`)
  console.log(`  reguas LIGADAS: ${reguaLigada}${reguaLigada ? '  <<< ATENCAO' : '  (desligada, como tem de ser)'}`)
  console.log('\n  logins:')
  for (const u of users) console.log(`    ${u.perfil.padEnd(11)} ${u.email.padEnd(34)} ${u.status}`)
  console.log(`\n  senha de todos: ${SENHA}\n`)
}

async function principal() {
  if (SO_RESUMO) { await resumo(); return }

  const master = await autenticarComoMaster()
  console.log(`autenticado como ${master} (super_admin)\n`)

  const tenantId = await criarEmpresa()
  console.log(`  empresa ${tenantId} · ${EMPRESA.nome_fantasia}`)

  const tk = await tokenDoUsuario(tenantId, 'admin')
  const equipe = await criarEquipe(tenantId, tk)
  console.log(`  equipe: ${Object.keys(equipe).join(', ')}`)

  await desligarRegua(tenantId, tk)
  const r = await popular(tenantId, tk, equipe)
  console.log(`  ${r.veiculos.length} placas montadas, ${r.ordens.length} ordens`)

  const extra = await completar(tenantId, tk, r)
  console.log(`  ${extra.indicadores.length} indicadores · placa com historico: ${extra.placaAntiga}`)

  console.log(`\ncriados agora: ${conta.criados} · ja existiam: ${conta.jaExistiam}`)
  await resumo()

  console.log('  conjuntos montados (para conferir no celular):')
  for (const v of r.veiculos) console.log(`    ${v.placa}  IMEI ${v.imei}  ICCID ${v.iccid}`)
  console.log()
}

principal()
  .catch((e) => { console.error('\nFALHOU:', e.message); process.exitCode = 1 })
  .finally(() => prisma.$disconnect())
