import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { criarTenantVizinho, removerTenantVizinho, type TenantVizinho } from '../../test-support/dois-tenants.js'
import { prisma } from '../../config/database.js'
import { isEncrypted } from '../../core/crypto.js'
import { mensagemDeErro, AsaasService, ASAAS_URL_PRODUCAO, ASAAS_URL_SANDBOX } from '../../services/billing/asaas-service.js'
import { carregarConfigAsaas, registrarPagamento, STATUS_ASAAS_PARA_FATURA } from '../../services/billing/asaas-gateway.js'

/**
 * Gate de cobranca Asaas.
 *
 * O Asaas move dinheiro: cada cobranca emitida chega ao cliente e cada
 * webprint aceito marca fatura como paga. Nenhum teste aqui fala com o Asaas
 * de verdade — o que se verifica e tudo que decide o que sai e o que entra:
 *
 *   - qual ambiente a credencial aponta (sandbox nao pode virar producao)
 *   - a credencial gravada cifrada e lida de volta pelo gate
 *   - o webhook so aceita notificacao autenticada quando ha token cadastrado
 *   - o mesmo pagamento nao entra duas vezes, por mais que o Asaas reenvie
 *   - o escopo por empresa nas rotas do gate
 *
 * O caminho de emissao e exercitado contra uma URL inexistente: a chamada
 * falha na rede e o que se verifica e que o erro chega legivel a quem pediu,
 * em vez de a fatura nascer sem cobranca em silencio — que era o defeito
 * original.
 */

let api: ApiDeTeste
let tenantA: bigint
let vizinho: TenantVizinho
const criados: { invoices: bigint[]; payments: bigint[] } = { invoices: [], payments: [] }

const CHAVE_FALSA = '$aact_chave_de_teste_nao_vale_nada_987654321'
const TOKEN_WEBHOOK = 'token-do-webhook-secreto-123456'
const URL_MORTA = 'https://asaas-inexistente.invalido/v3'

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantA = BigInt(await tenantDeTeste())
  vizinho = await criarTenantVizinho()
})

afterAll(async () => {
  if (criados.payments.length) await prisma.payments.deleteMany({ where: { id: { in: criados.payments } } })
  await prisma.payments.deleteMany({ where: { provider: 'asaas', provider_id: { startsWith: 'pay_teste_' } } })
  if (criados.invoices.length) await prisma.invoices.deleteMany({ where: { id: { in: criados.invoices } } })
  await prisma.tenant_integrations.deleteMany({
    where: { tipo: 'asaas', tenant_id: { in: [tenantA, vizinho.tenantId] } },
  })
  await removerTenantVizinho(vizinho)
  await api.encerrar()
})

/** Integracao Asaas apontada para um host que nao existe. */
async function configurarAsaas(opts: { webhookToken?: string; url?: string } = {}): Promise<void> {
  await prisma.tenant_integrations.deleteMany({ where: { tenant_id: tenantA, tipo: 'asaas' } })
  await api.post('/api/integrations', {
    tipo: 'asaas',
    url: opts.url ?? URL_MORTA,
    api_key: CHAVE_FALSA,
    ...(opts.webhookToken ? { api_secret: opts.webhookToken } : {}),
    status: 'ativo',
  })
}

async function removerIntegracao(): Promise<void> {
  await prisma.tenant_integrations.deleteMany({ where: { tenant_id: tenantA, tipo: 'asaas' } })
}

/** Fatura do tenant de teste, com ou sem cobranca vinculada. */
async function criarFatura(dados: { providerId?: string; status?: string } = {}): Promise<bigint> {
  const cliente = await prisma.clients.findFirst({ where: { tenant_id: tenantA }, select: { id: true } })
  const agora = new Date()
  const inv = await prisma.invoices.create({
    data: {
      tenant_id: tenantA,
      client_id: cliente?.id ?? null,
      valor: 149.9,
      status: dados.status ?? 'pendente',
      vencimento: agora,
      ...(dados.providerId ? { provider: 'asaas', provider_id: dados.providerId } : {}),
      created_at: agora, updated_at: agora,
    },
  })
  criados.invoices.push(inv.id)
  return inv.id
}

// ────────────────────────────────────────────────────────────

describe('ambiente da credencial', () => {
  // Emitir em producao achando que era sandbox cobra o cliente de verdade.
  it('sem URL configurada, aponta para producao', () => {
    expect(new AsaasService('k').url).toBe(ASAAS_URL_PRODUCAO)
  })

  it('a palavra sandbox na configuracao leva ao ambiente de testes', () => {
    expect(new AsaasService('k', true).url).toBe(ASAAS_URL_SANDBOX)
    expect(new AsaasService('k', 'sandbox').url).toBe(ASAAS_URL_SANDBOX)
    expect(new AsaasService('k', true).sandbox).toBe(true)
  })

  it('URL completa do tenant e respeitada — nao quebra quem usa o host antigo', () => {
    const svc = new AsaasService('k', 'https://sandbox.asaas.com/api/v3')
    expect(svc.url).toBe('https://sandbox.asaas.com/api/v3')
    expect(svc.sandbox).toBe(true)
  })
})

describe('erro do Asaas vira texto legivel', () => {
  // Sem isto, "CPF invalido" chegava ao operador como "HTTP 400".
  it('extrai a descricao do formato errors[]', () => {
    const msg = mensagemDeErro({ errors: [{ code: 'invalid_cpfCnpj', description: 'CPF ou CNPJ invalido' }] })
    expect(msg).toBe('CPF ou CNPJ invalido')
  })

  it('junta multiplos erros numa linha so', () => {
    const msg = mensagemDeErro({ errors: [{ description: 'A' }, { description: 'B' }] })
    expect(msg).toBe('A · B')
  })

  it('devolve null quando nao ha erro reconhecivel', () => {
    expect(mensagemDeErro({ ok: true })).toBeNull()
    expect(mensagemDeErro(null)).toBeNull()
  })
})

describe('mapa de status', () => {
  it('so trata como pago o que o Asaas confirma como recebido', () => {
    expect(STATUS_ASAAS_PARA_FATURA.RECEIVED).toBe('pago')
    expect(STATUS_ASAAS_PARA_FATURA.CONFIRMED).toBe('pago')
    expect(STATUS_ASAAS_PARA_FATURA.PENDING).toBe('pendente')
    // Vencida continua `pendente`: a fatura calcula o atraso pela data, e uma
    // gravada como `atrasado` sumia da tela de Faturas e da regua (17/09/2026).
    expect(STATUS_ASAAS_PARA_FATURA.OVERDUE).toBe('pendente')
    // Estorno nao pode continuar contando como receita.
    expect(STATUS_ASAAS_PARA_FATURA.REFUNDED).toBe('cancelado')
  })
})

describe('credencial do tenant', () => {
  it('e gravada cifrada e volta legivel para o gate', async () => {
    await configurarAsaas({ webhookToken: TOKEN_WEBHOOK })

    const linha = await prisma.tenant_integrations.findFirst({
      where: { tenant_id: tenantA, tipo: 'asaas' }, select: { api_key: true, api_secret: true },
    })
    expect(linha?.api_key, 'chave em texto claro no banco').not.toBe(CHAVE_FALSA)
    expect(isEncrypted(String(linha?.api_key))).toBe(true)
    expect(isEncrypted(String(linha?.api_secret)), 'token do webhook nao esta cifrado').toBe(true)

    const cfg = await carregarConfigAsaas(tenantA)
    expect(cfg?.apiKey).toBe(CHAVE_FALSA)
    expect(cfg?.webhookToken).toBe(TOKEN_WEBHOOK)
    expect(cfg?.origem).toBe('tenant_integrations')
  })

  it('nao vaza chave nem token do webhook na resposta de status', async () => {
    await configurarAsaas({ webhookToken: TOKEN_WEBHOOK })
    const r = await api.get('/api/billing/asaas/status')
    expect(r.texto).not.toContain(CHAVE_FALSA)
    expect(r.texto).not.toContain(TOKEN_WEBHOOK)
  })

  it('status responde configurado:false quando nao ha integracao', async () => {
    await removerIntegracao()
    const r = await api.get('/api/billing/asaas/status')
    expect(r.status).toBe(200)
    expect(r.json.data.configurado).toBe(false)
  })

  it('status avisa que o webhook esta sem autenticacao', async () => {
    await configurarAsaas() // sem api_secret
    const r = await api.get('/api/billing/asaas/status')
    expect(r.status).toBe(200)
    expect(r.json.data.webhook_autenticado, 'pendencia de seguranca some da tela').toBe(false)
  })
})

describe('emissao de cobranca', () => {
  it('sem integracao, a rota recusa em vez de fingir que emitiu', async () => {
    await removerIntegracao()
    const invoiceId = await criarFatura()
    const r = await api.post(`/api/billing/asaas/invoices/${invoiceId}/charge`)
    expect(r.status).toBe(422)
  })

  it('gateway fora do ar devolve o motivo, nao um sucesso vazio', async () => {
    await configurarAsaas()
    const invoiceId = await criarFatura()
    const r = await api.post(`/api/billing/asaas/invoices/${invoiceId}/charge`)
    expect(r.status).toBe(422)
    expect(r.json.message, 'falha sem motivo legivel').toBeTruthy()

    const depois = await prisma.invoices.findUnique({
      where: { id: invoiceId }, select: { provider_id: true },
    })
    expect(depois?.provider_id, 'fatura marcada como cobrada sem cobranca real').toBeNull()
  })

  it('recusa emitir duas vezes para a mesma fatura', async () => {
    await configurarAsaas()
    const invoiceId = await criarFatura({ providerId: 'pay_teste_ja_existe' })
    const r = await api.post(`/api/billing/asaas/invoices/${invoiceId}/charge`)
    expect(r.status).toBe(409)
  })

  it('PIX exige cobranca emitida antes', async () => {
    await configurarAsaas()
    const invoiceId = await criarFatura()
    const r = await api.get(`/api/billing/asaas/invoices/${invoiceId}/pix`)
    expect(r.status).toBe(422)
  })
})

describe('pagamento nao entra duas vezes', () => {
  // O Asaas reenvia a notificacao ate receber 200. Sem a chave unica, cada
  // reentrega viraria um pagamento novo e o caixa passaria a mentir.
  it('a segunda gravacao do mesmo pagamento e ignorada', async () => {
    const invoiceId = await criarFatura({ providerId: 'pay_teste_idem' })
    const dados = {
      tenantId: tenantA, invoiceId, valor: 149.9,
      metodo: 'PIX', providerId: 'pay_teste_idem', dataPagamento: new Date(),
    }

    const primeira = await registrarPagamento(dados)
    const segunda = await registrarPagamento(dados)

    expect(primeira.registrado).toBe(true)
    expect(segunda.registrado, 'reentrega criou pagamento duplicado').toBe(false)

    const qtd = await prisma.payments.count({ where: { provider: 'asaas', provider_id: 'pay_teste_idem' } })
    expect(qtd).toBe(1)
  })
})

describe('webhook de pagamento', () => {
  it('com token cadastrado, recusa notificacao sem o header', async () => {
    await configurarAsaas({ webhookToken: TOKEN_WEBHOOK })
    const invoiceId = await criarFatura({ providerId: 'pay_teste_webhook_1' })

    const r = await api.post('/api/webhooks/payments', {
      event: 'PAYMENT_RECEIVED',
      payment: { id: 'pay_teste_webhook_1', value: 149.9, billingType: 'PIX' },
    }, { token: null })

    expect(r.status, `webhook sem token devolveu ${r.status}`).toBe(401)
    const inv = await prisma.invoices.findUnique({ where: { id: invoiceId }, select: { status: true } })
    expect(inv?.status, 'fatura foi paga por requisicao nao autenticada').toBe('pendente')
  })

  it('com token cadastrado, recusa token errado', async () => {
    await configurarAsaas({ webhookToken: TOKEN_WEBHOOK })
    const invoiceId = await criarFatura({ providerId: 'pay_teste_webhook_2' })

    const r = await api.post('/api/webhooks/payments', {
      event: 'PAYMENT_RECEIVED', payment: { id: 'pay_teste_webhook_2', value: 149.9 },
    }, { token: null, headers: { 'asaas-access-token': 'token-errado-mas-do-mesmo-tamanho-12' } })

    expect(r.status).toBe(401)
    const inv = await prisma.invoices.findUnique({ where: { id: invoiceId }, select: { status: true } })
    expect(inv?.status).toBe('pendente')
  })

  it('com o token correto, marca a fatura como paga e registra o pagamento', async () => {
    await configurarAsaas({ webhookToken: TOKEN_WEBHOOK })
    const invoiceId = await criarFatura({ providerId: 'pay_teste_webhook_3' })

    const r = await api.post('/api/webhooks/payments', {
      event: 'PAYMENT_RECEIVED',
      payment: { id: 'pay_teste_webhook_3', value: 149.9, billingType: 'PIX' },
    }, { token: null, headers: { 'asaas-access-token': TOKEN_WEBHOOK } })

    expect(r.status, `webhook autenticado devolveu ${r.status}: ${r.texto.slice(0, 200)}`).toBe(200)

    const inv = await prisma.invoices.findUnique({ where: { id: invoiceId }, select: { status: true } })
    expect(inv?.status).toBe('pago')

    const pagamentos = await prisma.payments.count({
      where: { provider: 'asaas', provider_id: 'pay_teste_webhook_3' },
    })
    expect(pagamentos, 'pagamento nao foi registrado').toBe(1)
  })

  it('reentrega da mesma notificacao nao duplica o pagamento', async () => {
    await configurarAsaas({ webhookToken: TOKEN_WEBHOOK })
    await criarFatura({ providerId: 'pay_teste_webhook_4' })

    const corpo = {
      event: 'PAYMENT_RECEIVED', payment: { id: 'pay_teste_webhook_4', value: 149.9, billingType: 'BOLETO' },
    }
    const opts = { token: null, headers: { 'asaas-access-token': TOKEN_WEBHOOK } }
    await api.post('/api/webhooks/payments', corpo, opts)
    const segunda = await api.post('/api/webhooks/payments', corpo, opts)

    expect(segunda.status, 'reentrega precisa continuar devolvendo 200').toBe(200)
    const qtd = await prisma.payments.count({
      where: { provider: 'asaas', provider_id: 'pay_teste_webhook_4' },
    })
    expect(qtd).toBe(1)
  })

  it('notificacao de fatura desconhecida responde 200 e nao faz nada', async () => {
    // Devolver erro faria o Asaas reenviar para sempre algo que nunca casa.
    const r = await api.post('/api/webhooks/payments', {
      event: 'PAYMENT_RECEIVED', payment: { id: 'pay_que_nao_existe_aqui' },
    }, { token: null })
    expect(r.status).toBe(200)
  })
})

describe('isolamento entre empresas', () => {
  it('nao emite cobranca para fatura de outra empresa', async () => {
    await configurarAsaas()
    const r = await api.post(`/api/billing/asaas/invoices/${vizinho.recursos.invoices}/charge`)
    expect([403, 404], `emissao cruzada devolveu ${r.status}`).toContain(r.status)
  })

  it('nao sincroniza fatura de outra empresa', async () => {
    await configurarAsaas()
    const r = await api.post(`/api/billing/asaas/invoices/${vizinho.recursos.invoices}/sync`)
    expect([403, 404, 422]).toContain(r.status)
  })

  it('nao cadastra no gateway cliente de outra empresa', async () => {
    await configurarAsaas()
    const r = await api.post(`/api/billing/asaas/clients/${vizinho.recursos.clients}/customer`)
    expect([403, 404, 422], `cadastro cruzado devolveu ${r.status}`).toContain(r.status)
  })
})

describe('controle de acesso', () => {
  it('exige autenticacao', async () => {
    const r = await api.get('/api/billing/asaas/status', { token: null })
    expect(r.status).toBe(401)
  })

  it('404 para fatura inexistente', async () => {
    await configurarAsaas()
    const r = await api.post('/api/billing/asaas/invoices/99999999/charge')
    expect(r.status).toBe(404)
  })

  it('id de fatura invalido nao chega ao banco', async () => {
    const r = await api.post('/api/billing/asaas/invoices/abc/charge')
    expect(r.status).toBe(400)
  })
})
