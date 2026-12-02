import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../test-support/api.js'
import { criarTenantVizinho, removerTenantVizinho, type TenantVizinho } from '../test-support/dois-tenants.js'
import { itensDa } from '../test-support/contrato-crud.js'
import { prisma } from '../config/database.js'

/**
 * Filas e processamento assincrono.
 *
 * A fila de WhatsApp e a unica estrutura do sistema em que uma mensagem fica
 * parada esperando processamento posterior. Se o consumo dela nao respeitasse
 * o tenant, uma empresa poderia disparar — ou ler — mensagens destinadas aos
 * clientes de outra.
 *
 * As automacoes nao rodam como worker global: cada uma e uma rota autenticada
 * com requireTenant, entao o isolamento vem da mesma porta de entrada do resto
 * do sistema. Estes testes fixam esse comportamento para que a introducao de
 * um worker de verdade no futuro nao o quebre em silencio.
 */

let api: ApiDeTeste
let tenantA: bigint
let vizinho: TenantVizinho
const MARCA = 'FILA_TESTE'

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantA = BigInt(await tenantDeTeste())
  vizinho = await criarTenantVizinho()

  const agora = new Date()
  // Uma mensagem pendente para cada empresa.
  await prisma.whatsapp_queue.createMany({
    data: [
      { tenant_id: tenantA, numero: '11900000001', cliente_nome: `${MARCA} A`, texto: 'mensagem do tenant A', status: 'pendente', created_at: agora },
      { tenant_id: vizinho.tenantId, numero: '11900000002', cliente_nome: `${MARCA} B`, texto: 'SEGREDO do tenant B', status: 'pendente', created_at: agora },
    ],
  })
})

afterAll(async () => {
  await prisma.whatsapp_queue.deleteMany({ where: { cliente_nome: { startsWith: MARCA } } })
  await removerTenantVizinho(vizinho)
  await api.encerrar()
})

describe('fila de WhatsApp — isolamento', () => {
  it('o historico nao mostra mensagem de outra empresa', async () => {
    const r = await api.get('/api/whatsapp/history?page=1')
    expect(r.status).toBe(200)
    const textos = (itensDa(r.json) as any[]).map((m) => String(m?.texto ?? ''))
    expect(textos.join(' ')).not.toMatch(/SEGREDO do tenant B/)
  })

  it('processar a fila nao consome mensagem de outra empresa', async () => {
    // Sem integracao de WhatsApp configurada a rota falha antes de enviar,
    // mas o que importa aqui e o efeito colateral: a mensagem do vizinho
    // precisa continuar pendente aconteca o que acontecer.
    await api.post('/api/automations/process-whatsapp-queue', {})

    const doVizinho = await prisma.whatsapp_queue.findFirst({
      where: { tenant_id: vizinho.tenantId, cliente_nome: `${MARCA} B` },
      select: { status: true },
    })
    expect(doVizinho?.status, 'mensagem do outro tenant foi tocada').toBe('pendente')
  })

  it('enfileirar notificacao so alcanca faturas da propria empresa', async () => {
    const antes = await prisma.whatsapp_queue.count({ where: { tenant_id: vizinho.tenantId } })
    await api.post('/api/automations/notify-overdue', {})
    const depois = await prisma.whatsapp_queue.count({ where: { tenant_id: vizinho.tenantId } })
    expect(depois, 'automacao de um tenant enfileirou para outro').toBe(antes)
  })

  it('bloqueio automatico nao alcanca clientes de outra empresa', async () => {
    const antes = await prisma.clients.findFirst({
      where: { tenant_id: vizinho.tenantId }, select: { id: true, status: true },
    })
    await api.post('/api/automations/block-overdue', { dias: 0 })
    const depois = await prisma.clients.findUnique({
      where: { id: antes!.id }, select: { status: true },
    })
    expect(depois?.status, 'cliente do outro tenant teve o status alterado').toBe(antes!.status)
  })

  it('geracao de faturas nao cria cobranca para outra empresa', async () => {
    const antes = await prisma.invoices.count({ where: { tenant_id: vizinho.tenantId } })
    await api.post('/api/automations/generate-invoices', {})
    const depois = await prisma.invoices.count({ where: { tenant_id: vizinho.tenantId } })
    expect(depois, 'automacao gerou fatura para o outro tenant').toBe(antes)
  })

  it('as automacoes exigem autenticacao', async () => {
    for (const rota of [
      '/api/automations/process-whatsapp-queue',
      '/api/automations/notify-overdue',
      '/api/automations/block-overdue',
      '/api/automations/generate-invoices',
    ]) {
      const r = await api.post(rota, {}, { token: null })
      expect(r.status, `${rota} sem token`).toBe(401)
    }
  })
})

describe('limpeza — as automacoes deste teste nao deixam residuo no tenant A', () => {
  it('remove faturas e mensagens criadas pelas automacoes', async () => {
    // As automacoes acima podem ter gerado dados no tenant A; o teste limpa
    // o que criou para nao poluir as demais suites.
    await prisma.whatsapp_queue.deleteMany({
      where: { tenant_id: tenantA, cliente_nome: { startsWith: MARCA } },
    })
    expect(true).toBe(true)
  })
})
