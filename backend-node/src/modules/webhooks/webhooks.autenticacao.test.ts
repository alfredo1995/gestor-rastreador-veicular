import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { subirApi, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'
import crypto from 'node:crypto'
import { assinaturaMercadoPagoConfere } from './webhooks.routes.js'

/**
 * Autenticacao dos webhooks de pagamento.
 *
 * Esta rota MOVE DINHEIRO: um POST aceito marca fatura como paga, o que tira o
 * cliente da regua de cobranca e pode desbloquear rastreador.
 *
 * O que a revisao de 19/08/2026 encontrou:
 *   - MercadoPago e PayTrackMax nao conferiam token NENHUM
 *   - o do Asaas conferia, mas deixava passar quando a empresa nao tinha
 *     cadastrado token — o que dava no mesmo para quem nao configurou
 *
 * Estes testes verificam no BANCO que o status da fatura nao mudou. Resposta
 * 401 nao prova nada sozinha: o que importa e a fatura continuar pendente.
 */

const MARCA = 'TESTE_WEBHOOK_AUTH'
const TOKEN_CERTO = 'token-de-webhook-desta-empresa'

let api: ApiDeTeste
let tenantId: bigint
let clienteId: bigint

async function criarFatura(provider: string, providerId: string): Promise<bigint> {
  const agora = new Date()
  const f = await prisma.invoices.create({
    data: {
      tenant_id: tenantId, client_id: clienteId, valor: 100, status: 'pendente',
      vencimento: agora, provider, provider_id: providerId,
      created_at: agora, updated_at: agora,
    },
  })
  return f.id
}

const statusDa = async (id: bigint) =>
  (await prisma.invoices.findUniqueOrThrow({ where: { id } })).status

/** Cadastra (ou remove) o token de webhook da empresa para um provedor. */
async function definirToken(provedor: string, token: string | null) {
  await prisma.tenant_integrations.deleteMany({ where: { tenant_id: tenantId, tipo: provedor } })
  if (token === null) return
  await prisma.tenant_integrations.create({
    data: {
      tenant_id: tenantId, tipo: provedor, status: 'ativo', api_secret: token,
      created_at: new Date(), updated_at: new Date(),
    },
  })
}

beforeAll(async () => {
  api = await subirApi()
  const sufixo = String(Date.now()).slice(-8)
  const agora = new Date()
  const t = await prisma.tenants.create({
    data: {
      empresa_nome: `${MARCA} ${sufixo}`, cnpj: `94.${sufixo.slice(0, 3)}.${sufixo.slice(3, 6)}/0001-94`,
      email: `wh.${sufixo}@webhook-teste.local`, status: 'ativo', plano: 'basico',
      created_at: agora, updated_at: agora,
    },
  })
  tenantId = t.id
  const c = await prisma.clients.create({
    data: {
      tenant_id: tenantId, nome: `Cliente ${MARCA}`, cpf_cnpj: `944${sufixo}`,
      status: 'ativo', created_at: agora, updated_at: agora,
    },
  })
  clienteId = c.id
})

beforeEach(async () => {
  await prisma.fiscal_notes.deleteMany({ where: { tenant_id: tenantId } })
  await prisma.payments.deleteMany({ where: { tenant_id: tenantId } }).catch(() => {})
  await prisma.invoices.deleteMany({ where: { tenant_id: tenantId } })
  await prisma.tenant_integrations.deleteMany({ where: { tenant_id: tenantId } })
})

afterAll(async () => {
  await prisma.fiscal_notes.deleteMany({ where: { tenant_id: tenantId } })
  await prisma.payments.deleteMany({ where: { tenant_id: tenantId } }).catch(() => {})
  await prisma.invoices.deleteMany({ where: { tenant_id: tenantId } })
  await prisma.tenant_integrations.deleteMany({ where: { tenant_id: tenantId } })
  await prisma.clients.deleteMany({ where: { tenant_id: tenantId } })
  await prisma.tenants.deleteMany({ where: { id: tenantId } })
  await api.encerrar()
})

describe('MercadoPago — nao conferia nada', () => {
  it('sem token cadastrado, a fatura NAO vira paga', async () => {
    const id = await criarFatura('mercadopago', `mp-${Date.now()}`)
    const inv = await prisma.invoices.findUniqueOrThrow({ where: { id } })

    const r = await api.post('/api/webhooks/payments',
      { action: 'payment.updated', data: { id: inv.provider_id } }, { token: null })

    expect(r.status).toBe(401)
    expect(await statusDa(id), 'a fatura tem que continuar pendente').toBe('pendente')
  })

  it('com token cadastrado, o token errado nao passa', async () => {
    await definirToken('mercadopago', TOKEN_CERTO)
    const id = await criarFatura('mercadopago', `mp-${Date.now()}`)
    const inv = await prisma.invoices.findUniqueOrThrow({ where: { id } })

    const r = await api.post('/api/webhooks/payments',
      { action: 'payment.updated', data: { id: inv.provider_id } },
      { token: null, headers: { 'x-webhook-token': 'chute' } })

    expect(r.status).toBe(401)
    expect(await statusDa(id)).toBe('pendente')
  })

  /**
   * ATE 23/08/2026 ESTE TESTE MANDAVA O SEGREDO CRU E ESPERAVA 200 — e passava,
   * porque o codigo comparava `x-signature` com o segredo. Ele codificava o
   * defeito: o Mercado Pago NUNCA manda o segredo, manda a assinatura dele.
   * Um teste escrito contra a implementacao, e nao contra o protocolo, torna
   * o defeito permanente — foi o que aconteceu aqui por quatro dias.
   */
  it('so a assinatura HMAC correta e aceita', async () => {
    await definirToken('mercadopago', TOKEN_CERTO)
    const id = await criarFatura('mercadopago', `mp-${Date.now()}`)
    const inv = await prisma.invoices.findUniqueOrThrow({ where: { id } })

    const requestId = 'req-teste-1'
    const ts = '1704908010'
    const manifesto = `id:${String(inv.provider_id).toLowerCase()};request-id:${requestId};ts:${ts};`
    const v1 = crypto.createHmac('sha256', TOKEN_CERTO).update(manifesto).digest('hex')

    const r = await api.post('/api/webhooks/payments',
      { action: 'payment.updated', data: { id: inv.provider_id } },
      { token: null, headers: { 'x-signature': `ts=${ts},v1=${v1}`, 'x-request-id': requestId } })

    expect(r.status).toBe(200)
    // Ate 17/09/2026 esperava 'pago': assinatura valida bastava para dar baixa.
    // O teste codificava o defeito — o Mercado Pago avisa que o pagamento
    // MUDOU, nao que foi aprovado. Agora a baixa so sai se a CONSULTA ao
    // gateway confirmar; esta empresa nao tem credencial de consulta, entao a
    // notificacao autenticada e aceita e a fatura continua como estava.
    expect(await statusDa(id)).toBe('pendente')
  })

  /**
   * O defeito de 17/09/2026, no caso exato: `payment.created` sai quando o PIX
   * e GERADO. Tratado como pagamento, toda cobranca emitida virava paga no
   * mesmo segundo e desbloqueava o cliente sem um centavo recebido.
   */
  it('payment.created autenticado NAO vira pagamento sem consulta', async () => {
    await definirToken('mercadopago', TOKEN_CERTO)
    const id = await criarFatura('mercadopago', `mp-${Date.now()}`)
    const inv = await prisma.invoices.findUniqueOrThrow({ where: { id } })

    const requestId = 'req-teste-criado'
    const ts = '1704908011'
    const manifesto = `id:${String(inv.provider_id).toLowerCase()};request-id:${requestId};ts:${ts};`
    const v1 = crypto.createHmac('sha256', TOKEN_CERTO).update(manifesto).digest('hex')

    const r = await api.post('/api/webhooks/payments',
      { action: 'payment.created', data: { id: inv.provider_id } },
      { token: null, headers: { 'x-signature': `ts=${ts},v1=${v1}`, 'x-request-id': requestId } })

    expect(r.status).toBe(200)
    expect(await statusDa(id)).toBe('pendente')
    expect(await prisma.payments.count({ where: { invoice_id: id } })).toBe(0)
  })

  /** O caminho antigo, agora provado morto. */
  it('mandar o segredo cru como x-signature NAO passa mais', async () => {
    await definirToken('mercadopago', TOKEN_CERTO)
    const id = await criarFatura('mercadopago', `mp-${Date.now()}`)
    const inv = await prisma.invoices.findUniqueOrThrow({ where: { id } })

    const r = await api.post('/api/webhooks/payments',
      { action: 'payment.updated', data: { id: inv.provider_id } },
      { token: null, headers: { 'x-signature': TOKEN_CERTO } })

    expect(r.status).toBe(401)
    expect(await statusDa(id)).toBe('pendente')
  })
})

describe('PayTrackMax — nao conferia nada', () => {
  it('sem token cadastrado, a fatura NAO vira paga', async () => {
    const id = await criarFatura('paytrackmax', `pt-${Date.now()}`)
    const inv = await prisma.invoices.findUniqueOrThrow({ where: { id } })

    const r = await api.post('/api/webhooks/payments',
      { provider: 'paytrackmax', status: 'paid', payment_id: inv.provider_id }, { token: null })

    expect(r.status).toBe(401)
    expect(await statusDa(id)).toBe('pendente')
  })

  it('com o token certo, a notificacao e aceita', async () => {
    await definirToken('paytrackmax', TOKEN_CERTO)
    const id = await criarFatura('paytrackmax', `pt-${Date.now()}`)
    const inv = await prisma.invoices.findUniqueOrThrow({ where: { id } })

    const r = await api.post('/api/webhooks/payments',
      { provider: 'paytrackmax', status: 'paid', payment_id: inv.provider_id },
      { token: null, headers: { 'x-webhook-token': TOKEN_CERTO } })

    expect(r.status).toBe(200)
    expect(await statusDa(id)).toBe('pago')
  })
})

describe('Asaas — deixava passar sem token', () => {
  it('sem token cadastrado, a fatura NAO vira paga', async () => {
    const id = await criarFatura('asaas', `pay_${Date.now()}`)
    const inv = await prisma.invoices.findUniqueOrThrow({ where: { id } })

    const r = await api.post('/api/webhooks/payments',
      { event: 'PAYMENT_RECEIVED', payment: { id: inv.provider_id, value: 100 } }, { token: null })

    expect(r.status).toBe(401)
    expect(await statusDa(id)).toBe('pendente')
  })

  it('com o token certo, a notificacao e aceita', async () => {
    await definirToken('asaas', TOKEN_CERTO)
    const id = await criarFatura('asaas', `pay_${Date.now()}`)
    const inv = await prisma.invoices.findUniqueOrThrow({ where: { id } })

    const r = await api.post('/api/webhooks/payments',
      { event: 'PAYMENT_RECEIVED', payment: { id: inv.provider_id, value: 100 } },
      { token: null, headers: { 'asaas-access-token': TOKEN_CERTO } })

    expect(r.status).toBe(200)
    expect(await statusDa(id)).toBe('pago')
  })
})

/**
 * Nota fiscal (INVOICE_*) — nao conferia token nenhum ate 16/09/2026.
 *
 * O argumento era "nao muda dinheiro". Mas o evento reescreve status, numero e
 * links da nota, e o `provider_id` aparece para o cliente. Como no pagamento, o
 * que prova a defesa e o BANCO: a nota tem de continuar como estava.
 */
describe('Asaas nota fiscal — nao conferia nada', () => {
  async function criarNota(providerId: string): Promise<bigint> {
    const agora = new Date()
    const n = await prisma.fiscal_notes.create({
      data: {
        tenant_id: tenantId, client_id: clienteId, provider: 'asaas', provider_id: providerId,
        status: 'AUTHORIZED', numero: '123', valor: 100, periodo: '2026-09',
        created_at: agora, updated_at: agora,
      },
    })
    return n.id
  }
  const notaDa = (id: bigint) => prisma.fiscal_notes.findUniqueOrThrow({ where: { id } })
  const eventoCancelada = (providerId: string) => ({
    event: 'INVOICE_CANCELED',
    invoice: { id: providerId, status: 'CANCELED', number: '999', pdfUrl: 'https://atacante.invalid/nota.pdf' },
  })

  it('sem token cadastrado, a nota NAO e reescrita', async () => {
    const pid = `inv_${Date.now()}`
    const id = await criarNota(pid)

    const r = await api.post('/api/webhooks/payments', eventoCancelada(pid), { token: null })

    expect(r.status).toBe(401)
    const nota = await notaDa(id)
    expect(nota.status, 'a nota tem que continuar autorizada').toBe('AUTHORIZED')
    expect(nota.numero).toBe('123')
  })

  it('com token cadastrado, o token errado nao passa', async () => {
    await definirToken('asaas', TOKEN_CERTO)
    const pid = `inv_${Date.now()}`
    const id = await criarNota(pid)

    const r = await api.post('/api/webhooks/payments', eventoCancelada(pid),
      { token: null, headers: { 'asaas-access-token': 'chute' } })

    expect(r.status).toBe(401)
    expect((await notaDa(id)).status).toBe('AUTHORIZED')
  })

  it('com o token certo, o evento e aplicado', async () => {
    await definirToken('asaas', TOKEN_CERTO)
    const pid = `inv_${Date.now()}`
    const id = await criarNota(pid)

    const r = await api.post('/api/webhooks/payments', eventoCancelada(pid),
      { token: null, headers: { 'asaas-access-token': TOKEN_CERTO } })

    expect(r.status).toBe(200)
    expect((await notaDa(id)).status).toBe('CANCELED')
  })

  it('nota desconhecida responde 200 sem agir', async () => {
    const r = await api.post('/api/webhooks/payments', eventoCancelada('inv_nao_existe'), { token: null })
    expect(r.status).toBe(200)
  })

  it('evento INVOICE sem o objeto `invoice` responde 200 sem quebrar', async () => {
    const r = await api.post('/api/webhooks/payments', { event: 'INVOICE_UPDATED' }, { token: null })
    expect(r.status).toBe(200)
  })

  /** O token de PAGAMENTO do Asaas e o mesmo da nota: o header x-webhook-token tambem vale. */
  it('token certo chegando por x-webhook-token tambem e aceito', async () => {
    await definirToken('asaas', TOKEN_CERTO)
    const pid = `inv_${Date.now()}`
    const id = await criarNota(pid)

    const r = await api.post('/api/webhooks/payments', eventoCancelada(pid),
      { token: null, headers: { 'x-webhook-token': TOKEN_CERTO } })

    expect(r.status).toBe(200)
    expect((await notaDa(id)).status).toBe('CANCELED')
  })
})

describe('fatura desconhecida', () => {
  it('responde 200 sem agir — o provedor reenviaria para sempre com erro', async () => {
    const r = await api.post('/api/webhooks/payments',
      { action: 'payment.updated', data: { id: 'nao-existe-em-lugar-nenhum' } }, { token: null })
    expect(r.status).toBe(200)
  })
})

// ────────────────────────────────────────────────────────────

/**
 * A ASSINATURA do Mercado Pago, que nunca foi conferida de verdade.
 *
 * Ate 23/08/2026 o header `x-signature` era lido como se fosse o segredo e
 * comparado byte a byte com ele. Como `x-signature` vale `ts=...,v1=<hmac>`,
 * a comparacao nunca podia dar certo: com segredo cadastrado, TODO webhook
 * legitimo do Mercado Pago era recusado; sem segredo — e com a escapatoria
 * ligada — qualquer POST passava sem conferencia nenhuma.
 *
 * Os dois sintomas parecem opostos e tem a mesma causa, e nenhum deles gera
 * erro visivel: o dinheiro simplesmente nao e reconciliado.
 */
describe('assinatura do Mercado Pago', () => {
  const SEGREDO = 'segredo-do-painel-do-mercado-pago'

  /** Monta o header como o Mercado Pago o monta. */
  function assinar(dataId: string, requestId: string, ts: string, segredo = SEGREDO): string {
    const manifesto = `id:${dataId.toLowerCase()};request-id:${requestId};ts:${ts};`
    const v1 = crypto.createHmac('sha256', segredo).update(manifesto).digest('hex')
    return `ts=${ts},v1=${v1}`
  }

  it('aceita a assinatura correta', () => {
    const ok = assinaturaMercadoPagoConfere(
      SEGREDO, assinar('pay_123', 'req-1', '1704908010'), 'req-1', 'pay_123')
    expect(ok).toBe(true)
  })

  /**
   * A pegadinha que a propria documentacao avisa: `data.id` pode chegar com
   * maiusculas, e o calculo do Mercado Pago usa a forma minuscula. Quem
   * esquece ve a conferencia falhar SEMPRE, com cara de "segredo errado" — e
   * troca a credencial sem resolver nada.
   */
  it('aceita data.id em maiusculas, normalizando para minusculas', () => {
    const assinado = assinar('PAY_ABC', 'req-2', '1704908011')
    expect(assinaturaMercadoPagoConfere(SEGREDO, assinado, 'req-2', 'PAY_ABC')).toBe(true)
  })

  it('recusa assinatura de outro segredo', () => {
    const assinadoComOutro = assinar('pay_123', 'req-3', '1704908012', 'segredo-errado')
    expect(assinaturaMercadoPagoConfere(SEGREDO, assinadoComOutro, 'req-3', 'pay_123')).toBe(false)
  })

  it('recusa quando o request-id nao e o assinado', () => {
    const assinado = assinar('pay_123', 'req-original', '1704908013')
    expect(assinaturaMercadoPagoConfere(SEGREDO, assinado, 'req-trocado', 'pay_123')).toBe(false)
  })

  it('recusa quando o id da cobranca nao e o assinado', () => {
    const assinado = assinar('pay_123', 'req-4', '1704908014')
    expect(assinaturaMercadoPagoConfere(SEGREDO, assinado, 'req-4', 'pay_999')).toBe(false)
  })

  it('recusa header ausente, vazio ou sem as partes', () => {
    expect(assinaturaMercadoPagoConfere(SEGREDO, null, 'r', 'pay_1')).toBe(false)
    expect(assinaturaMercadoPagoConfere(SEGREDO, '', 'r', 'pay_1')).toBe(false)
    expect(assinaturaMercadoPagoConfere(SEGREDO, 'ts=123', 'r', 'pay_1')).toBe(false)
    expect(assinaturaMercadoPagoConfere(SEGREDO, 'v1=abc', 'r', 'pay_1')).toBe(false)
  })

  /**
   * O defeito ORIGINAL, provado: mandar o proprio segredo como `x-signature`
   * — que era o unico jeito de a conferencia antiga passar — nao autentica
   * nada. Sem este teste, "passou" nao distinguiria a correcao do engano.
   */
  it('o segredo cru como x-signature NAO autentica', () => {
    expect(assinaturaMercadoPagoConfere(SEGREDO, SEGREDO, 'req-5', 'pay_123')).toBe(false)
  })

  it('tolera espacos e ordem invertida das partes', () => {
    const manifesto = 'id:pay_x;request-id:req-6;ts:999;'
    const v1 = crypto.createHmac('sha256', SEGREDO).update(manifesto).digest('hex')
    expect(assinaturaMercadoPagoConfere(SEGREDO, `v1=${v1} , ts=999`, 'req-6', 'pay_x')).toBe(true)
  })
})
