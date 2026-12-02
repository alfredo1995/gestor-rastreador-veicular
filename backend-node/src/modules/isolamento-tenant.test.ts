/**
 * ISOLAMENTO ENTRE EMPRESAS — a varredura de 16/09/2026.
 *
 * ─── O que este arquivo acrescenta aos anteriores ─────────────────────
 *
 * `seguranca.multitenant.test.ts` (19/08) e `seguranca.vinculo-cruzado.test.ts`
 * (10/09) testam rotas ESCOLHIDAS a mao. Cada correcao ali nasceu de uma rota
 * que ninguem tinha listado — e a lista a mao e justamente o que esquece.
 *
 * Aqui a lista sai da APLICACAO: o teste percorre a pilha de rotas do Express
 * e chama TODA rota autenticada que recebe um id, com o id de um registro da
 * outra empresa. Rota nova entra na varredura sem ninguem lembrar dela.
 *
 * E a prova e no BANCO, nao no status: antes e depois da varredura o teste tira
 * uma impressao de TODAS as tabelas com `tenant_id` da empresa B. Uma rota que
 * responda 404 e mesmo assim tenha gravado algo reprova igual.
 *
 * Tambem cobre o que a revisao encontrou alem de IDOR: perfil com permissao
 * demais dentro da propria empresa, JOIN que resolvia nome de cliente de outra
 * empresa a partir de dado legado, e a regua de cobranca que cancelava cliente
 * alheio. Ver docs/SEGURANCA-MULTITENANT-2026-09-16.md.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { randomBytes } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../test-support/api.js'
import { criarTenantVizinho, type TenantVizinho } from '../test-support/dois-tenants.js'
import { itensDa } from '../test-support/contrato-crud.js'
import { FAIXA_ISOLAMENTO_TENANT, geradorDeIp } from '../test-support/enderecos-de-teste.js'
import { prisma } from '../config/database.js'
import { encode } from '../core/jwt.js'
import { createApp } from '../app.js'
import { runWorker } from './dunning/dunning.worker.js'

const MARCA_A = 'ISO16SET'
const proximoIp = geradorDeIp(FAIXA_ISOLAMENTO_TENANT)
const agora = () => new Date()

let api: ApiDeTeste
let tenantA: bigint
let vizinho: TenantVizinho
let tenantB: bigint

/** Ids da empresa B por recurso, alem dos que o fixture padrao ja cria. */
const idsB: Record<string, bigint> = {}
/** Textos que so existem na empresa B. Nenhuma resposta dada a A pode conte-los. */
const segredosB: string[] = ['ISOLAMENTO_TESTE', 'SIGILO', 'CONFIDENCIAL']

/** Registros de A criados por este arquivo — removidos no fim, por id. */
const criadosA = {
  users: [] as bigint[], sellers: [] as bigint[], clients: [] as bigint[], invoices: [] as bigint[],
  tickets: [] as bigint[], ordens: [] as bigint[], modelos: [] as bigint[], contratos: [] as bigint[],
  instaladores: [] as bigint[],
}
const tokens: Record<string, string> = {}

// ─── Utilitarios ───────────────────────────────────────────────────────

/** Modelos do schema que carregam `tenant_id` — a mesma lista nos dois bancos. */
const MODELOS_COM_TENANT = Prisma.dmmf.datamodel.models
  .filter((m) => m.fields.some((f) => f.name === 'tenant_id'))
  .map((m) => m.name)

type Delegado = { findMany: (a: unknown) => Promise<unknown[]>; deleteMany: (a: unknown) => Promise<unknown> }
const delegado = (modelo: string) => (prisma as unknown as Record<string, Delegado>)[modelo]!

function serializar(v: unknown): string {
  return JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x))
}

/** Impressao de TODOS os dados da empresa B, tabela por tabela. */
async function impressaoDaEmpresa(tenantId: bigint): Promise<Record<string, string>> {
  const saida: Record<string, string> = {}
  for (const modelo of MODELOS_COM_TENANT) {
    const linhas = await delegado(modelo).findMany({ where: { tenant_id: tenantId }, orderBy: { id: 'asc' } })
      .catch(() => delegado(modelo).findMany({ where: { tenant_id: tenantId } }))
    saida[modelo] = serializar(linhas)
  }
  return saida
}

function semSegredoDeB(texto: string): string | null {
  return segredosB.find((s) => s && texto.includes(s)) ?? null
}

async function tokenDe(perfil: string, tenantId: bigint): Promise<{ token: string; userId: bigint }> {
  const sufixo = randomBytes(4).toString('hex')
  const u = await prisma.users.create({
    data: {
      tenant_id: tenantId, nome: `${MARCA_A} ${perfil}`, email: `iso16set.${perfil}.${sufixo}@isolamento-teste.local`,
      senha: 'nao-usada', perfil: perfil as never, status: 'ativo', created_at: agora(), updated_at: agora(),
    },
  })
  criadosA.users.push(u.id)
  return { token: await encode({ sub: Number(u.id), tenant_id: Number(tenantId), perfil }), userId: u.id }
}

// ─── Montagem ──────────────────────────────────────────────────────────

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantA = BigInt(await tenantDeTeste())
  vizinho = await criarTenantVizinho()
  tenantB = vizinho.tenantId
  const B = tenantB
  const r = vizinho.recursos

  // Os segredos concretos de B: documento, IMEI, ICCID e placa do fixture.
  const [cli, dev, chip, veic] = await Promise.all([
    prisma.clients.findUnique({ where: { id: r.clients! }, select: { cpf_cnpj: true } }),
    prisma.devices.findUnique({ where: { id: r.devices! }, select: { imei: true } }),
    prisma.chips.findUnique({ where: { id: r.chips! }, select: { iccid: true } }),
    prisma.vehicles.findUnique({ where: { id: r.vehicles! }, select: { placa: true } }),
  ])
  segredosB.push(cli!.cpf_cnpj!, dev!.imei, chip!.iccid!, veic!.placa!)

  // Um registro de B em cada tabela que tem rota com id e o fixture padrao nao cobre.
  const n = (x: string) => `ISOLAMENTO_TESTE ${x}`
  const t = { created_at: agora(), updated_at: agora() }
  const modelo = await prisma.contract_templates.create({ data: { tenant_id: B, nome: n('modelo'), conteudo: 'CONFIDENCIAL', ...t } })
  const contrato = await prisma.contracts.create({
    data: { tenant_id: B, client_id: r.clients!, template_id: modelo.id, conteudo: 'CONFIDENCIAL', token: randomBytes(32).toString('hex'), status: 'pendente', ...t },
  })
  const cerca = await prisma.geofences.create({ data: { tenant_id: B, nome: n('cerca'), ...t } })
  const lead = await prisma.client_leads.create({ data: { tenant_id: B, nome: n('lead'), ...t } })
  const ponto = await prisma.installation_points.create({ data: { tenant_id: B, nome: n('ponto'), ...t } })
  const fornecedor = await prisma.fornecedores.create({ data: { tenant_id: B, nome: n('fornecedor'), ...t } })
  const operadora = await prisma.operadoras.create({ data: { tenant_id: B, nome: n('operadora'), ...t } })
  const apn = await prisma.apns.create({ data: { tenant_id: B, nome: n('apn'), apn: 'sigilo.apn', ...t } })
  const pacote = await prisma.pacotes_mb.create({ data: { tenant_id: B, nome: n('pacote'), ...t } })
  const tecnologia = await prisma.tecnologias.create({ data: { tenant_id: B, nome: n('tecnologia'), ...t } })
  const integracao = await prisma.tenant_integrations.create({ data: { tenant_id: B, tipo: 'smtp', url: 'smtp.sigilo.example', status: 'ativo', ...t } })
  const regua = await prisma.dunning_rules.create({ data: { tenant_id: B, nome: n('regua'), ...t } })
  const passo = await prisma.dunning_steps.create({ data: { tenant_id: B, dunning_rule_id: regua.id, dias_offset: 3, ...t } })
  const indicacao = await prisma.referrals.create({ data: { tenant_id: B, indicador_client_id: r.clients!, codigo_usado: 'SIGILO01', ...t } })
  const aviso = await prisma.notifications.create({ data: { tenant_id: B, mensagem: 'CONFIDENCIAL', status: 'pendente', ...t } })
  const fechamento = await prisma.payouts.create({
    data: { tenant_id: B, tipo: 'vendedor', pessoa_id: r.sellers!, pessoa_nome: n('fechamento'), periodo: '1998-01', valor_total: 1, status: 'pendente', ciclo: 'mensal', ...t },
  })
  const montagem = await prisma.device_assignments.create({ data: { tenant_id: B, device_id: r.devices!, vehicle_id: r.vehicles!, status: 'ativo', ...t } })
  const modeloRastreador = await prisma.device_models.create({ data: { tenant_id: B, nome: n('modelo rastreador'), status: 'ativo', ...t } })
  const nota = await prisma.fiscal_notes.create({ data: { tenant_id: B, periodo: '1998-01', ...t } })
  Object.assign(idsB, {
    ...r, contracts: modelo.id, contratos: contrato.id, geofences: cerca.id, leads: lead.id,
    'installation-points': ponto.id, fornecedores: fornecedor.id, operadoras: operadora.id, apns: apn.id,
    'pacotes-mb': pacote.id, tecnologias: tecnologia.id, integrations: integracao.id, reguas: regua.id,
    passos: passo.id, referrals: indicacao.id, notifications: aviso.id, payouts: fechamento.id,
    montagens: montagem.id, 'device-models': modeloRastreador.id, notas: nota.id,
  })
  segredosB.push(contrato.token)

  // Perfis da empresa A.
  for (const perfil of ['vendedor', 'instalador', 'suporte', 'financeiro', 'supervisor']) {
    tokens[perfil] = (await tokenDe(perfil, tenantA)).token
  }
  const adminB = await prisma.users.findFirst({ where: { tenant_id: B, perfil: 'admin' }, select: { id: true } })
  tokens.adminB = await encode({ sub: Number(adminB!.id), tenant_id: Number(B), perfil: 'admin' })
}, 60_000)

afterAll(async () => {
  const A = tenantA
  const B = tenantB
  // Nunca apaga sem filtro: a limpeza por empresa so roda com um id de B
  // valido e diferente do tenant do seed.
  if (typeof B !== 'bigint' || B <= 0n || B === A) throw new Error('tenant B invalido — limpeza abortada')

  // O que este arquivo criou em A, e o que um defeito poderia ter criado em A
  // apontando para B.
  const idsDeB = Object.values(idsB)
  await prisma.dunning_steps.deleteMany({ where: { tenant_id: A, dunning_rule_id: idsB.reguas } })
  await prisma.fiscal_notes.deleteMany({ where: { tenant_id: A, invoice_id: { in: idsDeB } } })
  await prisma.plans.deleteMany({ where: { tenant_id: A, nome: { startsWith: MARCA_A } } })
  await prisma.operadoras.deleteMany({ where: { tenant_id: A, nome: { startsWith: MARCA_A } } })
  await prisma.devices.deleteMany({ where: { tenant_id: A, identificador: { startsWith: MARCA_A } } })
  await prisma.service_orders.deleteMany({ where: { tenant_id: A, OR: [{ id: { in: criadosA.ordens } }, { contract_id: { in: criadosA.contratos } }] } })
  await prisma.support_messages.deleteMany({ where: { tenant_id: A, ticket_id: { in: criadosA.tickets } } }).catch(() => {})
  await prisma.support_tickets.deleteMany({ where: { tenant_id: A, id: { in: criadosA.tickets } } })
  await prisma.contracts.deleteMany({ where: { tenant_id: A, id: { in: criadosA.contratos } } })
  await prisma.contract_templates.deleteMany({ where: { tenant_id: A, id: { in: criadosA.modelos } } })
  await prisma.payments.deleteMany({ where: { tenant_id: A, invoice_id: { in: criadosA.invoices } } })
  await prisma.invoices.deleteMany({ where: { tenant_id: A, id: { in: criadosA.invoices } } })

  // A empresa B inteira. Varias passadas: a ordem das chaves estrangeiras nao
  // e conhecida aqui, e cada passada remove o que ja ficou sem dependente.
  const cercas = await prisma.geofences.findMany({ where: { tenant_id: B }, select: { id: true } })
  await prisma.geofence_vehicles.deleteMany({ where: { geofence_id: { in: cercas.map((c) => c.id) } } })
  for (let passada = 0; passada < 6; passada++) {
    for (const modelo of MODELOS_COM_TENANT) {
      await delegado(modelo).deleteMany({ where: { tenant_id: B } }).catch(() => {})
    }
  }
  await prisma.tenants.delete({ where: { id: B } }).catch(() => {})
  if (await prisma.tenants.findUnique({ where: { id: B }, select: { id: true } })) {
    throw new Error(`a empresa de teste ${B} ficou no banco — alguma tabela ainda aponta para ela`)
  }

  // Por ultimo os cadastros de A: a regua do teste deixou em B uma fatura
  // apontando para cliente de A, que so sai junto com a empresa B.
  await prisma.client_status_history.deleteMany({ where: { tenant_id: A, client_id: { in: criadosA.clients } } })
  await prisma.clients.deleteMany({ where: { tenant_id: A, id: { in: criadosA.clients } } })
  await prisma.sellers.deleteMany({ where: { tenant_id: A, id: { in: criadosA.sellers } } })
  await prisma.installers.deleteMany({ where: { tenant_id: A, id: { in: criadosA.instaladores } } })
  await prisma.users.deleteMany({ where: { tenant_id: A, id: { in: criadosA.users } } })
  await prisma.indices_economicos.deleteMany({ where: { indice: 'teste_iso' } })
  await api.encerrar()
}, 120_000)

// ─── 1. Varredura automatica de toda rota com id ──────────────────────

interface Rota { metodo: string; caminho: string }

/** Todas as rotas da aplicacao, lidas da pilha do Express (e nao de uma lista). */
function rotasDaAplicacao(): Rota[] {
  const app = createApp() as unknown as { router: { stack: unknown[] } }
  const saida: Rota[] = []
  const percorrer = (pilha: unknown[]) => {
    for (const camada of pilha as Array<{ route?: { path: string; methods: Record<string, boolean> }; handle?: { stack?: unknown[] } }>) {
      if (camada.route) {
        for (const m of Object.keys(camada.route.methods)) {
          if (m !== '_all') saida.push({ metodo: m.toUpperCase(), caminho: camada.route.path })
        }
      } else if (camada.handle?.stack) {
        percorrer(camada.handle.stack)
      }
    }
  }
  percorrer(app.router.stack)
  return saida
}

/**
 * Qual registro de B vai no id de cada rota. `null` = fora da varredura (rota
 * publica por token, area do super_admin, ou id que nao e de registro).
 */
const REGRAS: Array<[RegExp, string | null]> = [
  [/^\/(admin|portal|webhooks|bot)\//, null],
  [/^\/contracts\/(sign|verificar)\//, null],
  [/^\/(auditoria|sms)\//, null],
  [/^\/cobrancas\/(carnes|assinaturas)\//, null],
  [/^\/contracts\/:id\/(send-whatsapp|pdf)$/, 'contratos'],
  [/^\/(cobrancas\/faturas|billing\/asaas\/invoices)\/:id/, 'invoices'],
  [/^\/billing\/asaas\/clients\/:id/, 'clients'],
  [/^\/agenda\/os\/:id/, 'service-orders'],
  [/^\/tracking\/[a-z]+\/:id/, 'vehicles'],
  [/^\/privacidade\/titular\/:clientId/, 'clients'],
  [/^\/referrals\/code\/:client_id/, 'clients'],
  [/^\/dunning\/rules\/:id/, 'reguas'],
  [/^\/dunning\/steps\/:id/, 'passos'],
  [/^\/fiscal\/notas\/:id/, 'notas'],
  [/^\/vehicle-assembly\/:id/, 'montagens'],
  [/^\/([a-z-]+)\/:id/, '$1'],
]

function alvoDa(caminho: string): { url: string; recurso: string } | null {
  for (const [re, chave] of REGRAS) {
    const m = caminho.match(re)
    if (!m) continue
    if (chave === null) return null
    const recurso = chave === '$1' ? m[1]! : chave
    const id = idsB[recurso]
    if (!id) return null
    let primeiro = true
    const url = caminho.replace(/:[A-Za-z_]+/g, () => {
      if (primeiro) { primeiro = false; return String(id) }
      return '1'
    })
    return { url: `/api${url}`, recurso }
  }
  return null
}

/** Corpo "valido o bastante" para passar da validacao e chegar na autorizacao. */
function corpoDeAtaque(): Record<string, unknown> {
  return {
    nome: 'INVADIDO', descricao: 'INVADIDO', assunto: 'INVADIDO', mensagem: 'INVADIDO', nota: 'INVADIDO',
    conteudo: 'INVADIDO', observacao: 'tentativa de acesso cruzado', observacoes: 'tentativa de acesso cruzado',
    motivo_tipo: 'outros', motivo_detalhe: 'teste de isolamento', motivo: 'teste de isolamento',
    valor: 1, valor_pago: 1, dias_offset: 1, estagio: 'ganho', status: 'ativo',
    client_id: Number(idsB.clients), vehicle_ids: [Number(idsB.vehicles)],
    forma: 'carro', respostas: [{ chave: 'x', status: 1 }], descricao_servico: 'x',
  }
}

/**
 * O corpo de uma resposta a A contem o `tenant_id` de B?
 *
 * ─── Por que isto existe, alem das strings-marcador ───────────────────
 * Ate 29/09/2026 o detector so pegava vazamento quando o corpo tinha uma
 * string secreta conhecida (`ISOLAMENTO_TESTE`, CPF/IMEI/placa do fixture). Um
 * GET-por-id que devolvesse registro de OUTRA empresa SEM um desses marcadores
 * passava batido — o caso de `fiscal_notes` (so `periodo`), `device_assignments`
 * e qualquer rota GET nova cujo dado nao tenha texto obvio. As rotas em si
 * estao escopadas (auditoria de 29/09), mas o detector nao PROVAVA isso para
 * elas: era ponto cego de teste.
 *
 * `tenant_id` e o carimbo que TODO registro de B carrega e que jamais pode
 * aparecer numa resposta dada a A. Verificar isso independe de marcador e
 * fecha o cego para qualquer rota futura. Anda pelo JSON inteiro (o registro
 * pode vir aninhado em `data`, numa lista, num subobjeto).
 */
function corpoRevelaTenantB(texto: string): boolean {
  const alvo = Number(tenantB)
  let obj: unknown
  try {
    obj = JSON.parse(texto)
  } catch {
    // Corpo nao-JSON (ex.: PDF, CSV): cai na comparacao textual crua.
    return texto.includes(`"tenant_id":${alvo}`) || texto.includes(`"tenant_id": ${alvo}`)
  }
  let achou = false
  const visitar = (v: unknown): void => {
    if (achou || v === null || typeof v !== 'object') return
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (achou) return
      if (k === 'tenant_id' && val != null && Number(val) === alvo) { achou = true; return }
      if (typeof val === 'object') visitar(val)
    }
  }
  visitar(obj)
  return achou
}

/** O que ha de errado na resposta de uma rota da varredura — ou `null`. */
function problemaDa(r: Rota, status: number, texto: string): string | null {
  const rotulo = `${r.metodo} ${r.caminho} -> ${status}`
  const vazou = semSegredoDeB(texto)
  if (vazou) return `${rotulo} devolveu "${vazou}" de B`
  if (status >= 500) return `${rotulo} (quebrou com id de outra empresa)`
  const sucesso = status >= 200 && status < 300
  if (sucesso && r.metodo !== 'GET') return `${rotulo} (aceitou escrita com id de outra empresa)`
  // GET 200 com o `tenant_id` de B no corpo = vazamento, mesmo sem marcador.
  if (sucesso && r.metodo === 'GET' && corpoRevelaTenantB(texto)) {
    return `${rotulo} (vazou registro de B: tenant_id ${Number(tenantB)} no corpo)`
  }
  return null
}

describe('varredura: toda rota autenticada com id, usando o id da OUTRA empresa', () => {
  it('nenhuma devolve dado de B, nenhuma quebra, e o banco de B fica identico', async () => {
    const rotas = rotasDaAplicacao()
    // A varredura so prova algo se enxergar a aplicacao inteira.
    expect(rotas.length, 'a leitura da pilha do Express nao achou as rotas').toBeGreaterThan(300)

    const alvos = rotas
      .map((r) => ({ ...r, alvo: alvoDa(r.caminho) }))
      .filter((r): r is Rota & { alvo: { url: string; recurso: string } } => r.alvo !== null)
    expect(alvos.length, 'poucas rotas cobertas — o mapa de recursos quebrou').toBeGreaterThan(120)

    const antes = await impressaoDaEmpresa(tenantB)
    const problemas: string[] = []
    let negadas = 0

    for (const r of alvos) {
      const resp = await api.chamar(r.metodo as 'GET', r.alvo.url, {
        body: r.metodo === 'GET' ? undefined : corpoDeAtaque(),
        ip: proximoIp(),
      })
      const problema = problemaDa(r, resp.status, resp.texto)
      if (problema) problemas.push(problema)
      else if ([403, 404, 422].includes(resp.status)) negadas++
    }

    const depois = await impressaoDaEmpresa(tenantB)
    for (const modelo of MODELOS_COM_TENANT) {
      if (antes[modelo] !== depois[modelo]) problemas.push(`tabela ${modelo} da empresa B foi ALTERADA pela varredura`)
    }

    expect(problemas, problemas.join('\n')).toEqual([])
    // Colheita: a maioria tem de ser recusa explicita, e nao sucesso vazio.
    expect(negadas, `so ${negadas} de ${alvos.length} rotas recusaram`).toBeGreaterThan(alvos.length * 0.8)
  }, 300_000)

  it('ids vizinhos (id-1, id+1) de registros de A, tentados por B, nunca entregam dado de A', async () => {
    const recursos: Array<[string, () => Promise<Array<{ id: bigint }>>]> = [
      ['clients', () => prisma.clients.findMany({ where: { tenant_id: tenantA }, select: { id: true }, take: 3 })],
      ['vehicles', () => prisma.vehicles.findMany({ where: { tenant_id: tenantA }, select: { id: true }, take: 3 })],
      ['invoices', () => prisma.invoices.findMany({ where: { tenant_id: tenantA }, select: { id: true }, take: 3 })],
      ['service-orders', () => prisma.service_orders.findMany({ where: { tenant_id: tenantA }, select: { id: true }, take: 3 })],
      ['users', () => prisma.users.findMany({ where: { tenant_id: tenantA }, select: { id: true }, take: 3 })],
    ]
    const vazamentos: string[] = []
    for (const [recurso, buscar] of recursos) {
      const ids = await buscar()
      for (const { id } of ids) {
        for (const tentativa of [id - 1n, id, id + 1n]) {
          const resp = await api.get(`/api/${recurso}/${tentativa}`, { token: tokens.adminB, ip: proximoIp() })
          if (resp.status === 200 && String(resp.json?.data?.tenant_id) !== String(tenantB)) {
            vazamentos.push(`${recurso}/${tentativa} entregou registro do tenant ${resp.json?.data?.tenant_id}`)
          }
        }
      }
    }
    expect(vazamentos, vazamentos.join('\n')).toEqual([])
  }, 60_000)
})

// ─── 2. Listagens ──────────────────────────────────────────────────────

describe('listagens de A nunca trazem registro de B', () => {
  const LISTAS = [
    'clients', 'vehicles', 'devices', 'chips', 'invoices', 'service-orders', 'sellers', 'installers',
    'expenses', 'plans', 'support-tickets', 'users', 'contracts', 'contracts/signed', 'geofences', 'leads',
    'installation-points', 'operadoras', 'fornecedores', 'apns', 'pacotes-mb', 'tecnologias', 'integrations',
    'dunning/rules', 'dunning/executions', 'payouts', 'referrals', 'notifications', 'vehicle-assembly',
    'device-models', 'fiscal/notas', 'agenda', 'tracking/positions', 'cobrancas/pagamentos', 'whatsapp/history',
  ]
  for (const lista of LISTAS) {
    it(`GET /${lista}`, async () => {
      const r = await api.get(`/api/${lista}?per_page=100`, { ip: proximoIp() })
      expect(r.status, `GET /${lista} respondeu ${r.status}`).toBeLessThan(500)
      expect(semSegredoDeB(r.texto), `GET /${lista} devolveu dado de B`).toBeNull()
    })
  }
})

// ─── 3. Referencia a B no corpo de uma escrita de A ───────────────────

describe('escrita de A com id de B no corpo e recusada (vinculos de 16/09/2026)', () => {
  let meuTicket: bigint
  let meuCliente: bigint

  beforeAll(async () => {
    const c = await prisma.clients.create({
      data: { tenant_id: tenantA, nome: `${MARCA_A} cliente`, status: 'ativo', tipo_cadastro: 'completo', created_at: agora(), updated_at: agora() },
    })
    meuCliente = c.id
    criadosA.clients.push(c.id)
    const t = await prisma.support_tickets.create({
      data: { tenant_id: tenantA, client_id: c.id, assunto: `${MARCA_A} ticket`, descricao: 'x', status: 'aberto', prioridade: 'media', created_at: agora(), updated_at: agora() },
    })
    meuTicket = t.id
    criadosA.tickets.push(t.id)
  })

  it('ticket nao aceita responsavel (user_id) de B na edicao', async () => {
    const r = await api.put(`/api/support-tickets/${meuTicket}`, { user_id: Number(idsB.users) })
    expect(r.status).toBe(404)
    const t = await prisma.support_tickets.findUnique({ where: { id: meuTicket }, select: { user_id: true } })
    expect(t?.user_id).toBeNull()
  })

  it('operadora nao aceita fornecedor de B', async () => {
    const r = await api.post('/api/operadoras', { nome: `${MARCA_A} operadora`, fornecedor_id: Number(idsB.fornecedores) })
    expect(r.status).toBe(404)
    expect(await prisma.operadoras.count({ where: { tenant_id: tenantA, fornecedor_id: idsB.fornecedores } })).toBe(0)
  })

  it('rastreador nao aceita modelo exclusivo de B', async () => {
    const r = await api.post('/api/devices', {
      imei: `99${randomBytes(6).toString('hex').replace(/\D/g, '').padEnd(12, '7').slice(0, 13)}`,
      identificador: `${MARCA_A}-DEV`, device_model_id: Number(idsB['device-models']),
    })
    expect(r.status).toBe(404)
    expect(await prisma.devices.count({ where: { tenant_id: tenantA, device_model_id: idsB['device-models'] } })).toBe(0)
  })

  it('plano nao aceita modelo de contrato de B', async () => {
    const r = await api.post('/api/plans', { nome: `${MARCA_A} plano`, valor: 10, modelo_contrato_id: Number(idsB.contracts) })
    expect(r.status).toBe(404)
    expect(await prisma.plans.count({ where: { tenant_id: tenantA, modelo_contrato_id: idsB.contracts } })).toBe(0)
  })

  it('passo de regua nao aceita regua de B', async () => {
    const r = await api.post('/api/dunning/steps', { dunning_rule_id: Number(idsB.reguas), dias_offset: 2 })
    expect(r.status).toBe(404)
    expect(await prisma.dunning_steps.count({ where: { tenant_id: tenantA, dunning_rule_id: idsB.reguas } })).toBe(0)
  })

  it('nota fiscal nao aceita fatura de B', async () => {
    const r = await api.post('/api/fiscal/notas', { invoice_id: Number(idsB.invoices) })
    expect(r.status).toBe(404)
    expect(await prisma.fiscal_notes.count({ where: { tenant_id: tenantA, invoice_id: idsB.invoices } })).toBe(0)
  })

  it('ordem de servico nao aceita rastreador de B', async () => {
    const r = await api.post('/api/service-orders', {
      tipo_servico: 'manutencao', client_id: Number(meuCliente), device_id: Number(idsB.devices),
    })
    expect(r.status).toBe(404)
    expect(await prisma.service_orders.count({ where: { tenant_id: tenantA, device_id: idsB.devices } })).toBe(0)
  })

  it('gerar contrato nao aceita cliente de B', async () => {
    const m = await prisma.contract_templates.create({ data: { tenant_id: tenantA, nome: `${MARCA_A} modelo`, conteudo: 'x', created_at: agora(), updated_at: agora() } })
    criadosA.modelos.push(m.id)
    const r = await api.post(`/api/contracts/${m.id}/generate`, { client_id: Number(idsB.clients) })
    expect(r.status).toBe(404)
    expect(await prisma.contracts.count({ where: { tenant_id: tenantA, client_id: idsB.clients } })).toBe(0)
  })

  it('cerca de A nao aceita veiculo de B', async () => {
    const cerca = await prisma.geofences.create({ data: { tenant_id: tenantA, nome: `${MARCA_A} cerca`, created_at: agora(), updated_at: agora() } })
    try {
      await api.post(`/api/geofences/${cerca.id}/vehicles`, { vehicle_ids: [Number(idsB.vehicles)] })
      expect(await prisma.geofence_vehicles.count({ where: { geofence_id: cerca.id } })).toBe(0)
    } finally {
      await prisma.geofence_vehicles.deleteMany({ where: { geofence_id: cerca.id } })
      await prisma.geofences.deleteMany({ where: { id: cerca.id, tenant_id: tenantA } })
    }
  })
})

// ─── 4. Dado legado com vinculo cruzado nao vaza por JOIN ─────────────

describe('linha LEGADA de A apontando para B nao resolve nome de B', () => {
  // O caso real de 10/09/2026: fatura da empresa 5 com client_id da empresa 62.
  // A escrita ja e recusada; estas linhas simulam o que ficou no banco antes.
  beforeAll(async () => {
    const f = await prisma.invoices.create({
      data: { tenant_id: tenantA, client_id: idsB.clients!, valor: 1, status: 'pendente', vencimento: agora(), created_at: agora(), updated_at: agora() },
    })
    criadosA.invoices.push(f.id)
    const o = await prisma.service_orders.create({
      data: { tenant_id: tenantA, numero_os: `OS-ISO16-${randomBytes(3).toString('hex')}`, tipo_servico: 'manutencao', client_id: idsB.clients!, vehicle_id: idsB.vehicles!, installer_id: idsB.installers!, status: 'aberta', data_agendada: agora(), created_at: agora(), updated_at: agora() },
    })
    criadosA.ordens.push(o.id)
    const t = await prisma.support_tickets.create({
      data: { tenant_id: tenantA, client_id: idsB.clients!, user_id: idsB.users!, assunto: `${MARCA_A} legado`, descricao: 'x', status: 'aberto', prioridade: 'media', created_at: agora(), updated_at: agora() },
    })
    criadosA.tickets.push(t.id)
  })

  for (const rota of ['/api/dashboard', '/api/service-orders?per_page=100', '/api/support-tickets?per_page=100', '/api/agenda', '/api/invoices?per_page=100']) {
    it(`GET ${rota}`, async () => {
      const r = await api.get(rota, { ip: proximoIp() })
      expect(r.status).toBe(200)
      expect(semSegredoDeB(r.texto), `${rota} resolveu nome de B pelo JOIN`).toBeNull()
    })
  }

  it('a regua de cobranca de B nao cancela cliente de A (worker)', async () => {
    // Fatura de B apontando para cliente de A, vencendo hoje, com passo
    // "cancelar" no dia 0 — o `prisma.clients.update({ where: { id } })`
    // antigo cancelava o cliente da outra empresa.
    const clienteA = await prisma.clients.create({
      data: { tenant_id: tenantA, nome: `${MARCA_A} alvo da regua`, status: 'ativo', tipo_cadastro: 'completo', created_at: agora(), updated_at: agora() },
    })
    criadosA.clients.push(clienteA.id)
    const regua = await prisma.dunning_rules.create({ data: { tenant_id: tenantB, nome: 'ISOLAMENTO_TESTE regua ativa', ativo: 1, created_at: agora(), updated_at: agora() } })
    await prisma.dunning_steps.create({
      data: { tenant_id: tenantB, dunning_rule_id: regua.id, dias_offset: 0, canal: 'sistema', acao: 'cancelar', ativo: 1, created_at: agora(), updated_at: agora() },
    })
    await prisma.invoices.create({
      data: { tenant_id: tenantB, client_id: clienteA.id, valor: 5, status: 'pendente', vencimento: agora(), link_boleto: 'https://exemplo.invalid/boleto', linha_digitavel: '0000', created_at: agora(), updated_at: agora() },
    })

    await runWorker(tenantB, false, async () => 'simulado_bloquear')

    const depois = await prisma.clients.findUnique({ where: { id: clienteA.id }, select: { status: true } })
    expect(depois?.status, 'a regua de B cancelou cliente de A').toBe('ativo')
  })
})

// ─── 5. Perfis dentro da propria empresa ──────────────────────────────

describe('perfis: o que cada um NAO pode fazer (revisao de 16/09/2026)', () => {
  let vendedorProprio: bigint
  let vendedorColega: bigint
  let faturaA: bigint
  let clienteA: bigint
  let ordemA: bigint

  beforeAll(async () => {
    const eu = await prisma.users.findFirst({ where: { id: { in: criadosA.users }, perfil: 'vendedor' }, select: { id: true } })
    const t = { tenant_id: tenantA, status: 'ativo', created_at: agora(), updated_at: agora() }
    const proprio = await prisma.sellers.create({ data: { ...t, nome: `${MARCA_A} eu`, comissao: 5, user_id: eu!.id } })
    const colega = await prisma.sellers.create({ data: { ...t, nome: `${MARCA_A} colega`, comissao: 7 } })
    vendedorProprio = proprio.id
    vendedorColega = colega.id
    criadosA.sellers.push(proprio.id, colega.id)

    // ─── O cliente e a ordem sao DO ATOR, de proposito ──────────────────
    //
    // Desde 26/09/2026 (`core/escopo-do-dono.ts`) o vendedor so alcanca o
    // cliente dele e o tecnico so a ordem dele; fora disso a resposta e 404,
    // para o numero do registro nao virar um jeito de contar a base.
    //
    // Com um cliente de outro, os casos abaixo passariam a receber 404 em vez
    // do 403 que esperam — e, pior, passariam a provar o ESCOPO em vez da
    // regra de campo que dizem proteger ("vendedor nao muda status", "tecnico
    // nao muda valor"). Essas regras ficariam sem guarda nenhuma, e o vermelho
    // apareceria como se fosse defeito do escopo. Sendo o registro dele, o
    // escopo passa e quem responde e a regra sob teste.
    const instalador = await prisma.users.findFirst({ where: { id: { in: criadosA.users }, perfil: 'instalador' }, select: { id: true } })
    const cadastroDoTecnico = await prisma.installers.create({
      data: { ...t, nome: `${MARCA_A} tecnico`, user_id: instalador!.id },
    })
    criadosA.instaladores.push(cadastroDoTecnico.id)

    const c = await prisma.clients.create({
      data: { tenant_id: tenantA, nome: `${MARCA_A} perfis`, status: 'inadimplente', tipo_cadastro: 'completo', vendedor_id: eu!.id, created_at: agora(), updated_at: agora() },
    })
    clienteA = c.id
    criadosA.clients.push(c.id)
    const f = await prisma.invoices.create({
      data: { tenant_id: tenantA, client_id: c.id, valor: 10, status: 'pendente', vencimento: agora(), created_at: agora(), updated_at: agora() },
    })
    faturaA = f.id
    criadosA.invoices.push(f.id)
    const o = await prisma.service_orders.create({
      data: { tenant_id: tenantA, numero_os: `OS-ISO16-${randomBytes(3).toString('hex')}`, tipo_servico: 'manutencao', client_id: c.id, valor: 50, status: 'aberta', installer_id: cadastroDoTecnico.id, created_at: agora(), updated_at: agora() },
    })
    ordemA = o.id
    criadosA.ordens.push(o.id)
  })

  it('vendedor nao cria, nao edita e nao desativa vendedor — nem a propria comissao', async () => {
    const tk = { token: tokens.vendedor }
    expect((await api.post('/api/sellers', { nome: `${MARCA_A} novo` }, tk)).status).toBe(403)
    expect((await api.put(`/api/sellers/${vendedorProprio}`, { comissao: 100 }, tk)).status).toBe(403)
    expect((await api.delete(`/api/sellers/${vendedorColega}`, tk)).status).toBe(403)
    const proprio = await prisma.sellers.findUnique({ where: { id: vendedorProprio }, select: { comissao: true } })
    const colega = await prisma.sellers.findUnique({ where: { id: vendedorColega }, select: { status: true } })
    expect(Number(proprio?.comissao)).toBe(5)
    expect(colega?.status).toBe('ativo')
  })

  it('vendedor so enxerga o proprio cadastro e as proprias comissoes', async () => {
    const tk = { token: tokens.vendedor }
    const lista = await api.get('/api/sellers?per_page=100', tk)
    expect(lista.status).toBe(200)
    const ids = itensDa(lista.json).map((s: any) => String(s.id))
    expect(ids).toEqual([String(vendedorProprio)])
    expect((await api.get(`/api/sellers/${vendedorColega}`, tk)).status).toBe(404)
    expect((await api.get(`/api/sellers/${vendedorColega}/commissions`, tk)).status).toBe(404)
    expect((await api.get(`/api/sellers/${vendedorProprio}`, tk)).status).toBe(200)
  })

  it('supervisor segue gerindo vendedores (a restricao nao virou "ninguem pode")', async () => {
    const r = await api.put(`/api/sellers/${vendedorColega}`, { meta_mensal: 1000 }, { token: tokens.supervisor })
    expect(r.status).toBe(200)
  })

  it('vendedor e supervisor nao mudam status de cliente pela edicao', async () => {
    for (const perfil of ['vendedor', 'supervisor']) {
      const r = await api.put(`/api/clients/${clienteA}`, { status: 'ativo' }, { token: tokens[perfil] })
      expect(r.status, perfil).toBe(403)
    }
    const c = await prisma.clients.findUnique({ where: { id: clienteA }, select: { status: true } })
    expect(c?.status).toBe('inadimplente')
    // Reenviar o status ATUAL (o que a tela faz ao salvar) continua aceito.
    const mesmo = await api.put(`/api/clients/${clienteA}`, { status: 'inadimplente', cidade: 'X' }, { token: tokens.vendedor })
    expect(mesmo.status).toBe(200)
  })

  /**
   * A baixa manual tem UMA porta, e ela e do financeiro desde 07/10/2026.
   *
   * Este teste pedia 403 no `/pay` para o financeiro, e estava descrevendo um
   * DEFEITO: o perfil cujo trabalho e receber era o unico que nao conseguia
   * dar baixa, e a tela de Faturas oferecia o botao para ele. O percurso do
   * financeiro em producao bateu nisso (ver `invoices/quem-da-baixa.test.ts`).
   *
   * O que continua valendo, e e o ponto do teste: mudar `status` pela EDICAO
   * segue sendo do admin. Sao coisas diferentes — `/pay` registra o pagamento
   * (valor, data, forma) e deixa rastro; `PUT status: 'pago'` so reescreve a
   * palavra, e uma fatura "paga" sem pagamento nenhum nao aparece no caixa,
   * nao gera comissao e so se descobre no fechamento do mes.
   */
  it('financeiro da baixa pela porta da baixa, nao pela edicao', async () => {
    const tk = { token: tokens.financeiro }
    expect((await api.put(`/api/invoices/${faturaA}`, { status: 'pago' }, tk)).status).toBe(403)
    expect((await prisma.invoices.findUnique({ where: { id: faturaA }, select: { status: true } }))?.status).toBe('pendente')

    expect((await api.post(`/api/invoices/${faturaA}/pay`, {}, tk)).status).toBe(200)
    expect((await prisma.invoices.findUnique({ where: { id: faturaA }, select: { status: true } }))?.status).toBe('pago')

    // E, paga, o financeiro nao a devolve para pendente pela edicao.
    expect((await api.put(`/api/invoices/${faturaA}`, { status: 'pendente' }, tk)).status).toBe(403)
    expect((await prisma.invoices.findUnique({ where: { id: faturaA }, select: { status: true } }))?.status).toBe('pago')
  })

  it('instalador nao muda valor, vendedor nem cliente da ordem', async () => {
    const tk = { token: tokens.instalador }
    for (const corpo of [{ valor: 9999 }, { seller_id: Number(vendedorProprio) }, { client_id: Number(clienteA) }]) {
      const r = await api.put(`/api/service-orders/${ordemA}`, corpo, tk)
      expect(r.status, JSON.stringify(corpo)).toBe(403)
    }
    const o = await prisma.service_orders.findUnique({ where: { id: ordemA }, select: { valor: true, seller_id: true } })
    expect(Number(o?.valor)).toBe(50)
    expect(o?.seller_id).toBeNull()
    // O que e de campo continua liberado.
    expect((await api.put(`/api/service-orders/${ordemA}`, { observacoes: 'chegou no local' }, tk)).status).toBe(200)
  })

  it('ninguem conclui ou cancela ordem pelo PUT (contornaria /finish e o DELETE)', async () => {
    for (const status of ['concluida', 'cancelada']) {
      const r = await api.put(`/api/service-orders/${ordemA}`, { status })
      expect(r.status, status).toBe(422)
    }
    expect((await prisma.service_orders.findUnique({ where: { id: ordemA }, select: { status: true } }))?.status).toBe('aberta')
  })

  it('painel inicial nao entrega financeiro a instalador, suporte e vendedor', async () => {
    for (const perfil of ['instalador', 'suporte', 'vendedor']) {
      const r = await api.get('/api/dashboard', { token: tokens[perfil] })
      expect(r.status, perfil).toBe(200)
      expect(r.json.data.receita_mensal, perfil).toBeNull()
      expect(r.json.data.lucro_mensal, perfil).toBeNull()
      expect(r.json.data.faturas_recentes, perfil).toEqual([])
    }
    const fin = await api.get('/api/dashboard', { token: tokens.financeiro })
    expect(typeof fin.json.data.receita_mensal).toBe('number')
  })

  it('rotas administrativas e de dinheiro recusam o perfil errado', async () => {
    const casos: Array<[string, 'post' | 'delete', string, unknown]> = [
      ['vendedor', 'post', `/api/referrals/${idsB.referrals}/credit`, { valor: 1 }],
      ['suporte', 'post', '/api/sms/send-bulk', { numeros: ['11999990000'], mensagem: 'x' }],
      ['instalador', 'post', '/api/notifications', { tipo: 'sistema', mensagem: 'aviso falso' }],
      ['supervisor', 'delete', '/api/vehicles/999999999?action=excluir_api', undefined],
    ]
    for (const [perfil, metodo, rota, corpo] of casos) {
      const r = metodo === 'post'
        ? await api.post(rota, corpo, { token: tokens[perfil] })
        : await api.delete(rota, { token: tokens[perfil] })
      expect(r.status, `${perfil} ${metodo} ${rota}`).toBe(403)
    }
    expect(await prisma.notifications.count({ where: { tenant_id: tenantA, mensagem: 'aviso falso' } })).toBe(0)
  })
})

// ─── 6. Dados e estado compartilhados ─────────────────────────────────

describe('estado compartilhado entre empresas', () => {
  it('serie de indice (global) nao e reescrita por uma empresa', async () => {
    const competencia = new Date('1990-01-01T00:00:00Z')
    await prisma.indices_economicos.deleteMany({ where: { indice: 'teste_iso' } })
    await prisma.indices_economicos.create({
      data: { indice: 'teste_iso', competencia, variacao_pct: 0.5, fonte: 'teste', created_at: agora(), updated_at: agora() },
    })
    const r = await api.post('/api/indices', { indice: 'teste_iso', competencia: '1990-01', variacao_pct: 49 })
    expect(r.status).toBe(409)
    const linha = await prisma.indices_economicos.findFirst({ where: { indice: 'teste_iso', competencia } })
    expect(Number(linha?.variacao_pct)).toBe(0.5)
  })

  it('estado dos workers nao lista ids de outras empresas', async () => {
    const r = await api.get('/api/automations/workers')
    expect(r.status).toBe(200)
    for (const job of r.json.data as Array<{ ultimo_resultado: unknown }>) {
      const res = job.ultimo_resultado
      if (res && typeof res === 'object') {
        for (const v of Object.values(res)) expect(Array.isArray(v)).toBe(false)
      }
    }
  })

  it('empresa suspensa perde a sessao ja aberta', async () => {
    const antes = await api.get('/api/clients', { token: tokens.adminB })
    expect(antes.status).toBe(200)
    await prisma.tenants.update({ where: { id: tenantB }, data: { status: 'suspenso' } })
    try {
      const r = await api.get('/api/clients', { token: tokens.adminB })
      expect(r.status).toBe(403)
    } finally {
      await prisma.tenants.update({ where: { id: tenantB }, data: { status: 'ativo' } })
    }
  })

  it('assinatura simultanea do mesmo contrato grava uma vez so', async () => {
    const c = await prisma.clients.create({
      data: { tenant_id: tenantA, nome: `${MARCA_A} assinante`, status: 'ativo', tipo_cadastro: 'completo', created_at: agora(), updated_at: agora() },
    })
    criadosA.clients.push(c.id)
    const token = randomBytes(32).toString('hex')
    const contrato = await prisma.contracts.create({
      data: { tenant_id: tenantA, client_id: c.id, conteudo: 'x', token, status: 'pendente', created_at: agora(), updated_at: agora() },
    })
    criadosA.contratos.push(contrato.id)

    const tentativas = await Promise.all(['PRIMEIRO', 'SEGUNDO', 'TERCEIRO'].map((nome) =>
      api.post(`/api/contracts/sign/${token}`, { nome, cpf: '00000000000' }, { token: null, ip: proximoIp() })))
    expect(tentativas.filter((t) => t.status === 200)).toHaveLength(1)
    const vencedor = tentativas.find((t) => t.status === 200)!
    const gravado = await prisma.contracts.findUnique({ where: { id: contrato.id }, select: { assinatura_nome: true } })
    expect(['PRIMEIRO', 'SEGUNDO', 'TERCEIRO']).toContain(gravado?.assinatura_nome)
    expect(vencedor.status).toBe(200)
  })
})

describe('respostas que nao ajudam quem sonda', () => {
  it('id que nao e numero responde 404, e nao 500', async () => {
    for (const rota of ['/api/clients/abc', '/api/invoices/1.5', '/api/vehicles/%20']) {
      const r = await api.get(rota)
      expect(r.status, rota).toBe(404)
    }
  })

  it('/health nao diz em que ambiente o servidor roda', async () => {
    const r = await api.get('/api/health', { token: null })
    expect(r.json).not.toHaveProperty('env')
  })
})
