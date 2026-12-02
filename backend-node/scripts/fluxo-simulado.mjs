/**
 * A corrente operacional sobre a base simulada — empresa de testes (tenant 1).
 *
 * ─── O que ele prova ──────────────────────────────────────────────────
 *
 * `base-simulada.mjs` cadastra o ESTOQUE: clientes, placas, rastreadores,
 * chips, montagens. Isso deixa a empresa pronta e **sem faturar nada** — que e
 * o estado correto, porque montar nao ativa.
 *
 * Este script percorre o resto do fluxo, na ordem em que ele acontece:
 *
 *   rede de vendas -> PRECO POR PLACA (a venda) -> OS de instalacao
 *     -> conclusao (ATIVA a placa e comissiona) -> faturamento -> regua
 *
 * Cada etapa e a que trava a seguinte, e e por isso que a ordem importa:
 * sem ativacao nao ha primeira fatura (clausula 12.2), sem preco na placa a
 * cobranca volta a sair do cadastro do cliente, e sem fatura a regua nao cobra
 * ninguem.
 *
 * ─── Por que fazer isto na empresa de testes ──────────────────────────
 *
 * Os quatro itens que sobraram no check-list dependem de decisao comercial
 * sobre a empresa REAL — quais planos, qual preco em qual placa, quem e a
 * equipe. Nenhuma dessas decisoes precisa ser tomada para saber se a corrente
 * FUNCIONA. Aqui ela roda inteira, com volume, sobre dado inventado: o que
 * sobrar de defeito aparece agora, e nao no dia em que a empresa real ligar.
 *
 * ─── Idempotente, pelas mesmas razoes ─────────────────────────────────
 *
 * Tudo e procurado antes de criado. A OS ja concluida nao e reaberta, a placa
 * ja ativada nao e reativada (reativar reiniciaria a vigencia do contrato e
 * recalcularia a mensalidade de quem ja paga), e o faturamento e idempotente
 * por mes na propria consulta do worker.
 *
 * Uso, DE DENTRO do container da api:
 *   docker exec rastor-api node /app/fluxo-simulado.mjs
 *   docker exec rastor-api node /app/fluxo-simulado.mjs --resumo
 *   docker exec rastor-api node /app/fluxo-simulado.mjs --refazer  # so na empresa 1
 */

import { encode } from '../dist/core/jwt.js'
import { prisma } from '../dist/config/database.js'
import { exigirSandbox } from './exigir-sandbox.mjs'

const TENANT = Number(process.env.BASE_TENANT ?? 1)
const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:3000'
const SO_RESUMO = process.argv.includes('--resumo')
const REFAZER = process.argv.includes('--refazer')

// ─── A rede ────────────────────────────────────────────────────────────

const VENDEDORES = [
  { nome: 'RODRIGO MENDES', cidade: 'PRESIDENTE PRUDENTE', comissao: 5, meta_mensal: 4000 },
  { nome: 'PATRICIA GOMES', cidade: 'MARTINOPOLIS', comissao: 7, meta_mensal: 3000 },
]

const TECNICOS = [
  { nome: 'CARLOS EDUARDO DIAS', cidade: 'PRESIDENTE PRUDENTE', valor_instalacao: 90, codigo: 'TEC01' },
  { nome: 'MARCOS VINICIUS ROCHA', cidade: 'REGENTE FEIJO', valor_instalacao: 80, codigo: 'TEC02' },
]

const PONTOS = [
  { nome: 'OFICINA CENTRO', responsavel: 'JOAO BATISTA', cidade: 'PRESIDENTE PRUDENTE', estado: 'SP', valor_por_instalacao: 45 },
  { nome: 'AUTO ELETRICA PONTAL', responsavel: 'SERGIO LOPES', cidade: 'MARTINOPOLIS', estado: 'SP', valor_por_instalacao: 40 },
]

/**
 * Qual plano vai em qual placa.
 *
 * A regra e por TAMANHO DE FROTA, e nao placa a placa: e a forma que uma
 * empresa de verdade usaria para precificar 400 placas sem abrir 400
 * formularios. Frota grande paga menos por placa — que e o motivo de existir
 * um plano chamado "Frota".
 */
function planoDaFrota(qtdPlacas) {
  if (qtdPlacas >= 4) return 'Frota'
  if (qtdPlacas >= 2) return 'Rastreamento Basico'
  return 'Rastreamento + Bloqueio'
}

// ─── HTTP ──────────────────────────────────────────────────────────────

let TOKEN = ''

async function autenticar() {
  await exigirSandbox(prisma, TENANT, 'percorrer a operacao com dados simulados')
  const admin = await prisma.users.findFirst({
    where: { tenant_id: BigInt(TENANT), perfil: 'admin', status: 'ativo' },
    select: { id: true, email: true },
  })
  if (!admin) throw new Error(`a empresa ${TENANT} nao tem admin ativo`)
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
const post = (c, b) => chamar('POST', c, b)

async function garantir(rotulo, achar, criar) {
  const existente = await achar()
  if (existente) return { id: existente, novo: false }
  const r = await criar()
  if (r.status >= 300) throw new Error(`${rotulo}: HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`)
  const id = r.json?.data?.id ?? r.json?.id
  if (!id) throw new Error(`${rotulo}: criado sem id — ${JSON.stringify(r.json).slice(0, 200)}`)
  return { id: Number(id), novo: true }
}

/** Por que cada placa NAO comissionou — a resposta traz o motivo, e ele importa. */
const motivosDeComissao = new Map()

const conta = {
  vendedores: 0, tecnicos: 0, pontos: 0,
  ordens: 0, concluidas: 0, ativadas: 0, comissoes: 0,
  placasPrecificadas: 0, faturas: 0, jaExistiam: 0,
}

// ─── Etapas ────────────────────────────────────────────────────────────

async function cadastrarRede() {
  const vend = [], tec = [], pon = []
  for (const v of VENDEDORES) {
    const r = await garantir(`vendedor ${v.nome}`,
      async () => {
        const l = await prisma.sellers.findFirst({ where: { tenant_id: BigInt(TENANT), nome: v.nome }, select: { id: true } })
        return l ? Number(l.id) : null
      },
      () => post('/sellers', v))
    vend.push(r.id); r.novo ? conta.vendedores++ : conta.jaExistiam++
  }
  for (const t of TECNICOS) {
    const r = await garantir(`tecnico ${t.nome}`,
      async () => {
        const l = await prisma.installers.findFirst({ where: { tenant_id: BigInt(TENANT), nome: t.nome }, select: { id: true } })
        return l ? Number(l.id) : null
      },
      () => post('/installers', t))
    tec.push(r.id); r.novo ? conta.tecnicos++ : conta.jaExistiam++
  }
  for (const p of PONTOS) {
    const r = await garantir(`ponto ${p.nome}`,
      async () => {
        const l = await prisma.installation_points.findFirst({ where: { tenant_id: BigInt(TENANT), nome: p.nome }, select: { id: true } })
        return l ? Number(l.id) : null
      },
      () => post('/installation-points', p))
    pon.push(r.id); r.novo ? conta.pontos++ : conta.jaExistiam++
  }
  return { vend, tec, pon }
}

/**
 * Uma OS de instalacao por placa montada, atribuida e concluida.
 *
 * A conclusao e o ato que importa: e ela que grava `ativado_em` na montagem
 * (v6.8.14) e que lanca a comissao do vendedor (v6.8.26). Abrir a OS e so o
 * preparo.
 *
 * `valor` e o que a empresa cobra pelo servico; nao confundir com o
 * `valor_por_instalacao` do ponto nem com o `valor_instalacao` do tecnico —
 * sao tres numeros diferentes, e o fechamento paga cada um do seu jeito.
 */
async function percorrerOrdens(rede) {
  const montagens = await prisma.device_assignments.findMany({
    where: { tenant_id: BigInt(TENANT), status: 'ativo' },
    select: { id: true, vehicle_id: true, device_id: true, data_instalacao: true },
    orderBy: { id: 'asc' },
  })

  let i = 0
  for (const m of montagens) {
    i++
    const veiculo = await prisma.vehicles.findUnique({
      where: { id: m.vehicle_id },
      select: { id: true, placa: true, client_id: true },
    })
    if (!veiculo?.client_id) continue

    const ja = await prisma.service_orders.findFirst({
      where: { tenant_id: BigInt(TENANT), vehicle_id: veiculo.id, tipo_servico: 'instalacao' },
      select: { id: true, status: true },
    })

    let osId
    if (ja) { osId = Number(ja.id); conta.jaExistiam++ }
    else {
      const r = await post('/service-orders', {
        tipo_servico: 'instalacao',
        client_id: Number(veiculo.client_id),
        vehicle_id: Number(veiculo.id),
        device_id: Number(m.device_id),
        installer_id: rede.tec[i % rede.tec.length],
        seller_id: rede.vend[i % rede.vend.length],
        installation_point_id: rede.pon[i % rede.pon.length],
        valor: 150,
        data_agendada: m.data_instalacao?.toISOString().slice(0, 10),
        descricao_problema: 'Instalacao de rastreador — base simulada',
      })
      if (r.status >= 300) throw new Error(`OS ${veiculo.placa}: HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`)
      osId = Number(r.json?.data?.id)
      conta.ordens++
    }

    // Ja concluida nao e reaberta: reconcluir reiniciaria a vigencia do
    // contrato e recalcularia a mensalidade de quem ja esta sendo cobrado.
    const os = await prisma.service_orders.findUnique({ where: { id: BigInt(osId) }, select: { status: true } })
    if (os?.status === 'concluida') { conta.jaExistiam++; continue }

    const f = await post(`/service-orders/${osId}/finish`, {
      observacoes: 'Instalacao concluida — base simulada',
      assinatura_nome: 'RESPONSAVEL NO LOCAL',
    })
    if (f.status >= 300) throw new Error(`concluir OS ${veiculo.placa}: HTTP ${f.status} ${JSON.stringify(f.json).slice(0, 400)}`)
    conta.concluidas++
    // A resposta diz o que aconteceu com a ativacao e com a comissao (v6.8.26).
    // Os nomes vem da resposta REAL, conferida contra `ativacao-comercial.ts`:
    // `{ status, detalhe, comissao: { status, detalhe, valor } }`. A primeira
    // versao deste script leu `ativou`/`comissionou`, que nao existem — os
    // contadores davam ZERO enquanto o banco mostrava 24 ativadas. Contador que
    // le chave inexistente nao acusa nada: ele reporta sucesso como fracasso, e
    // e so por sorte que dessa vez o erro foi nessa direcao.
    const at = f.json?.data?.ativacao
    if (at?.status === 'ativada' || at?.status === 'ativacao_herdada') conta.ativadas++
    if (at?.comissao?.status === 'comissionada') conta.comissoes++
    else if (at?.comissao?.status) motivosDeComissao.set(at.comissao.status, (motivosDeComissao.get(at.comissao.status) ?? 0) + 1)
  }
}

/**
 * O preco por placa — o item 2 do plano, aplicado.
 *
 * Em LOTE, por cliente, com o plano escolhido pelo tamanho da frota. `substituir`
 * fica de fora: placa que ja tem plano e preco acordado, e reprecificar em massa
 * so acontece com pedido explicito.
 */
async function precificar() {
  const planos = await prisma.plans.findMany({
    where: { tenant_id: BigInt(TENANT) }, select: { id: true, nome: true, valor: true },
  })
  const porNome = new Map(planos.map((p) => [p.nome, Number(p.id)]))

  const clientes = await prisma.clients.findMany({
    where: { tenant_id: BigInt(TENANT) }, select: { id: true, nome: true },
  })

  for (const c of clientes) {
    const placas = await prisma.vehicles.findMany({
      where: { tenant_id: BigInt(TENANT), client_id: c.id, status: 'ativo' },
      select: { id: true },
    })
    if (placas.length === 0) continue

    const plano = porNome.get(planoDaFrota(placas.length))
    if (!plano) throw new Error(`plano "${planoDaFrota(placas.length)}" nao existe — rode base-simulada.mjs antes`)

    const r = await post('/vehicles/plano-em-lote', {
      plan_id: plano,
      vehicle_ids: placas.map((p) => Number(p.id)),
    })
    if (r.status >= 300) throw new Error(`plano em lote ${c.nome}: HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`)
    conta.placasPrecificadas += Number(r.json?.data?.atribuidas ?? 0)
    conta.jaExistiam += Number(r.json?.data?.ja_tinham ?? 0)
  }
}

/**
 * O faturamento — o item 3, exercitado onde nao custa dinheiro de ninguem.
 *
 * Mesma funcao do job diario. Idempotente por mes na propria consulta: rodar
 * duas vezes no mesmo mes nao gera fatura na segunda.
 */
async function faturar() {
  const r = await post('/automations/generate-invoices', {})
  if (r.status >= 300) throw new Error(`faturar: HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`)
  conta.faturas = Number(r.json?.data?.faturas_geradas ?? 0)
  return r.json?.data?.vencimento
}

/**
 * Desfaz a operacao para a corrente poder ser percorrida de novo.
 *
 * Existe por um motivo especifico: a conclusao de OS e IDEMPOTENTE de proposito
 * — placa ja ativada nao e reativada, porque reativar reiniciaria a vigencia do
 * contrato e recalcularia a mensalidade de quem ja paga. Isso e a coisa certa em
 * producao e torna impossivel PROVAR uma correcao de ordem no sandbox: as 24 OS
 * ja estao concluidas e nao comissionariam de novo nem com o preco no lugar.
 *
 * So apaga o que este script cria, e so na empresa de teste. A guarda nao e
 * decoracao: apontar `BASE_TENANT` para a empresa real e apagar a operacao dela.
 */
async function refazerOperacao() {
  if (TENANT !== 1) {
    throw new Error(
      `--refazer so roda na empresa 1 (sandbox); veio ${TENANT}. ` +
      'Isto apaga ordens de servico, comissoes, faturas e datas de ativacao.'
    )
  }
  const t = BigInt(TENANT)
  const antes = await prisma.service_orders.count({ where: { tenant_id: t } })

  // Filhos primeiro: as FKs da v6.8.15 recusam apagar a OS com item pendurado,
  // e recusar e o comportamento certo delas.
  const ordens = await prisma.service_orders.findMany({ where: { tenant_id: t }, select: { id: true } })
  const ids = ordens.map((o) => o.id)
  if (ids.length) {
    await prisma.service_order_items.deleteMany({ where: { service_order_id: { in: ids } } })
    await prisma.service_order_photos.deleteMany({ where: { service_order_id: { in: ids } } })
    await prisma.service_order_checklists.deleteMany({ where: { service_order_id: { in: ids } } })
  }
  await prisma.seller_commissions.deleteMany({ where: { tenant_id: t } })
  await prisma.seller_sales.deleteMany({ where: { tenant_id: t } })
  await prisma.service_orders.deleteMany({ where: { tenant_id: t } })
  await prisma.invoices.deleteMany({ where: { tenant_id: t } })
  await prisma.device_assignments.updateMany({ where: { tenant_id: t }, data: { ativado_em: null } })

  console.log(`refeito: ${antes} ordens, comissoes, faturas e datas de ativacao desfeitas`)
}

async function resumo() {
  const t = BigInt(TENANT)
  const [vend, tec, pon, os, osOk, ativ, com, pv, inv, val] = await Promise.all([
    prisma.sellers.count({ where: { tenant_id: t } }),
    prisma.installers.count({ where: { tenant_id: t } }),
    prisma.installation_points.count({ where: { tenant_id: t } }),
    prisma.service_orders.count({ where: { tenant_id: t } }),
    prisma.service_orders.count({ where: { tenant_id: t, status: 'concluida' } }),
    prisma.device_assignments.count({ where: { tenant_id: t, status: 'ativo', ativado_em: { not: null } } }),
    prisma.seller_commissions.count({ where: { tenant_id: t } }),
    prisma.$queryRaw`SELECT COUNT(*)::int AS n FROM plan_vehicle pv JOIN vehicles v ON v.id = pv.vehicle_id WHERE v.tenant_id = ${t}`,
    prisma.invoices.count({ where: { tenant_id: t } }),
    prisma.invoices.aggregate({ where: { tenant_id: t }, _sum: { valor: true } }),
  ])
  console.log(`\n  empresa ${TENANT} — a corrente inteira`)
  console.log(`  vendedores ......... ${vend}`)
  console.log(`  tecnicos ........... ${tec}`)
  console.log(`  pontos ............. ${pon}`)
  console.log(`  ordens de servico .. ${os}  (concluidas: ${osOk})`)
  console.log(`  placas ATIVADAS .... ${ativ}`)
  console.log(`  comissoes .......... ${com}`)
  console.log(`  placas com plano ... ${pv[0]?.n ?? 0}`)
  console.log(`  faturas ............ ${inv}   total R$ ${Number(val._sum.valor ?? 0).toFixed(2)}\n`)
}

async function principal() {
  if (SO_RESUMO) { await resumo(); return }

  const email = await autenticar()
  console.log(`autenticado como ${email} (empresa ${TENANT})\n`)

  if (REFAZER) await refazerOperacao()

  console.log('1/4  rede de vendas')
  const rede = await cadastrarRede()

  // O PRECO VEM ANTES DA OS, e nao depois.
  //
  // A primeira versao deste script concluia as ordens e so entao precificava. As
  // 24 placas ativaram e NENHUMA comissao nasceu: `comissionarAtivacao` le o
  // preco em `plan_vehicle` no momento da conclusao, e ali ele ainda nao existia
  // — saiu `sem_preco_na_placa` 24 vezes, em silencio.
  //
  // Nao e detalhe de script: o proprio codigo diz onde isso mora. O comentario
  // de `plan_id` em vehicles.controller.ts chama o plano da placa de "etapa 1 do
  // fluxo (cliente e venda: escolha do plano)". O preco e decidido na VENDA,
  // antes de o tecnico sair para instalar. Uma empresa que precifique depois
  // paga o vendedor por nada — e so descobre no fechamento do mes.
  console.log('2/4  preco por placa, em lote e por tamanho de frota (etapa 1: a venda)')
  await precificar()

  console.log('3/4  ordens de servico — abrir e concluir (e a conclusao que ATIVA e comissiona)')
  await percorrerOrdens(rede)

  console.log('4/4  faturamento recorrente')
  const venc = await faturar()
  if (venc) console.log(`     vencimento das faturas: ${venc}`)

  console.log('\nfeito agora:')
  for (const [k, v] of Object.entries(conta)) console.log(`  ${k.padEnd(20)} ${v}`)
  await resumo()
}

principal()
  .catch((e) => { console.error('\nFALHOU:', e.message); process.exitCode = 1 })
  .finally(() => prisma.$disconnect())
