import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { criarTenantVizinho, removerTenantVizinho, type TenantVizinho } from '../../test-support/dois-tenants.js'
import { prisma } from '../../config/database.js'
import { isEncrypted } from '../../core/crypto.js'
import {
  normalizarNumero, normalizarTexto, numeroValido, numerosComFalha,
  loadSmsConfig, enviarSms, SMS_MAX_CARACTERES,
} from '../../services/sms/sms-service.js'

/**
 * Gateway de SMS.
 *
 * O gateway e um servico externo pago: cada envio gasta credito e chega no
 * celular de alguem. Por isso nenhum teste aqui dispara envio de verdade —
 * o que se verifica e tudo que acontece ANTES da chamada HTTP:
 *
 *   - o numero e o texto que sairiam (DDI, acento, limite de 160)
 *   - o token gravado cifrado e lido de volta
 *   - o escopo por empresa no historico e na consulta de entrega
 *   - a recusa limpa quando nao ha integracao configurada
 *
 * O envio real e exercitado apontando a integracao para um host inexistente:
 * a chamada falha na rede, e o que se verifica e que a tentativa ficou
 * registrada em sms_queue com status 'falha' — o rastro que permite saber
 * depois que a cobranca nao chegou ao cliente.
 */

let api: ApiDeTeste
let tenantA: bigint
let vizinho: TenantVizinho
const linhasCriadas: bigint[] = []

const TOKEN_FALSO = 'tmx_token_de_teste_nao_vale_nada_123456'

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantA = BigInt(await tenantDeTeste())
  vizinho = await criarTenantVizinho()
})

afterAll(async () => {
  await prisma.tenant_integrations.deleteMany({ where: { tipo: 'sms', tenant_id: { in: [tenantA, vizinho.tenantId] } } })
  if (linhasCriadas.length) await prisma.sms_queue.deleteMany({ where: { id: { in: linhasCriadas } } })
  await prisma.sms_queue.deleteMany({ where: { tenant_id: vizinho.tenantId } })
  await removerTenantVizinho(vizinho)
  await api.encerrar()
})

/** Integracao de SMS apontada para um host que nao existe. */
async function configurarSms(tenantId: bigint, url = 'https://sms-inexistente.invalido'): Promise<void> {
  await prisma.tenant_integrations.deleteMany({ where: { tenant_id: tenantId, tipo: 'sms' } })
  await api.post('/api/integrations', { tipo: 'sms', url, api_key: TOKEN_FALSO, status: 'ativo' })
}

async function removerIntegracao(tenantId: bigint): Promise<void> {
  await prisma.tenant_integrations.deleteMany({ where: { tenant_id: tenantId, tipo: 'sms' } })
}

// ────────────────────────────────────────────────────────────

describe('numero para o gateway', () => {
  it('adiciona o DDI 55 em celular e fixo brasileiros', () => {
    expect(normalizarNumero('(85) 99999-8888')).toBe('5585999998888')
    expect(normalizarNumero('85 3333-4444')).toBe('558533334444')
  })

  it('nao duplica DDI de numero que ja veio completo', () => {
    expect(normalizarNumero('5585999998888')).toBe('5585999998888')
    expect(normalizarNumero('+55 85 99999-8888')).toBe('5585999998888')
  })

  it('recusa numero curto demais para ser telefone', () => {
    expect(numeroValido('99999')).toBe(false)
    expect(numeroValido('')).toBe(false)
    expect(numeroValido('(85) 99999-8888')).toBe(true)
  })
})

describe('texto para o gateway', () => {
  it('troca acento por ASCII — acento forcaria UCS-2 e cortaria o limite pela metade', () => {
    expect(normalizarTexto('Cobrança em atraso: não perca o acesso')).toBe('Cobranca em atraso: nao perca o acesso')
  })

  it('trunca em 160 caracteres em vez de deixar o gateway recusar', () => {
    const longo = 'a'.repeat(400)
    const saida = normalizarTexto(longo)
    expect(saida).toHaveLength(SMS_MAX_CARACTERES)
    expect(saida.endsWith('...')).toBe(true)
  })

  it('mantem intacta a mensagem que ja cabe', () => {
    expect(normalizarTexto('Fatura 123 vence hoje.')).toBe('Fatura 123 vence hoje.')
  })
})

describe('falhas de um envio em lote', () => {
  // O gateway devolve totais, nao um id por numero. Estes casos fixam ate
  // onde da para atribuir a falha ao destinatario certo sem chutar.
  it('reconhece o numero tanto em erro de texto quanto em objeto', () => {
    const achados = numerosComFalha([
      'numero 5585999998888 recusado pela operadora',
      { number: '5511988887777', reason: 'blacklist' },
    ])
    expect(achados.has('5585999998888')).toBe(true)
    expect(achados.has('5511988887777')).toBe(true)
  })

  it('normaliza o numero do erro para casar com o que foi enviado', () => {
    expect(numerosComFalha(['falha em 85999998888']).has('5585999998888')).toBe(true)
  })

  it('nao inventa destinatario quando o erro nao cita numero', () => {
    expect(numerosComFalha(['saldo insuficiente', { code: 402 }]).size).toBe(0)
  })
})

describe('sem integracao configurada', () => {
  it('status responde configurado:false em vez de erro', async () => {
    await removerIntegracao(tenantA)
    const r = await api.get('/api/sms/status')
    expect(r.status).toBe(200)
    expect(r.json.data.configurado).toBe(false)
  })

  it('envio e recusado com 422, sem gravar nada', async () => {
    await removerIntegracao(tenantA)
    const antes = await prisma.sms_queue.count({ where: { tenant_id: tenantA } })
    const r = await api.post('/api/sms/send', { numero: '85999998888', mensagem: 'teste' })
    expect(r.status).toBe(422)
    expect(await prisma.sms_queue.count({ where: { tenant_id: tenantA } })).toBe(antes)
  })
})

describe('token do gateway', () => {
  it('e gravado cifrado e volta legivel para o servico', async () => {
    await configurarSms(tenantA)

    const linha = await prisma.tenant_integrations.findFirst({
      where: { tenant_id: tenantA, tipo: 'sms' }, select: { api_key: true },
    })
    expect(linha?.api_key, 'token ficou em texto claro no banco').not.toBe(TOKEN_FALSO)
    expect(isEncrypted(String(linha?.api_key))).toBe(true)

    const cfg = await loadSmsConfig(tenantA)
    expect(cfg?.token, 'servico nao conseguiu decifrar o token').toBe(TOKEN_FALSO)
  })

  it('nao aparece em nenhuma resposta da API', async () => {
    await configurarSms(tenantA)
    const r = await api.get('/api/sms/status')
    expect(r.texto).not.toContain(TOKEN_FALSO)
  })

  it('usa o gateway padrao quando a URL fica em branco', async () => {
    await configurarSms(tenantA, '')
    const cfg = await loadSmsConfig(tenantA)
    expect(cfg?.baseUrl).toBe('https://sms.trackmax.com.br')
  })
})

describe('registro do envio', () => {
  it('falha de rede fica registrada como falha, nao some', async () => {
    await configurarSms(tenantA)
    const r = await enviarSms(tenantA, '85999998888', 'Teste de registro')

    expect(r.success, 'host inexistente nao deveria responder sucesso').toBe(false)
    expect(r.queueId, 'tentativa nao foi registrada em sms_queue').not.toBeNull()
    linhasCriadas.push(BigInt(r.queueId!))

    const linha = await prisma.sms_queue.findUnique({ where: { id: BigInt(r.queueId!) } })
    expect(linha?.status).toBe('falha')
    expect(linha?.erro, 'falha registrada sem motivo').toBeTruthy()
    expect(linha?.numero, 'numero gravado sem DDI').toBe('5585999998888')
  })

  it('numero invalido nem chega a gastar chamada no gateway', async () => {
    await configurarSms(tenantA)
    const r = await enviarSms(tenantA, '123', 'Teste')
    expect(r.success).toBe(false)
    expect(r.queueId).toBeNull()
  })
})

describe('isolamento entre empresas', () => {
  it('historico nao mostra SMS de outra empresa', async () => {
    const agora = new Date()
    const doVizinho = await prisma.sms_queue.create({
      data: {
        tenant_id: vizinho.tenantId, numero: '5511999990000',
        texto: 'MENSAGEM CONFIDENCIAL DO VIZINHO', status: 'enviado',
        created_at: agora, updated_at: agora,
      },
    })

    const r = await api.get('/api/sms/history')
    expect(r.status).toBe(200)
    expect(r.texto, 'mensagem de outra empresa vazou no historico').not.toContain('CONFIDENCIAL DO VIZINHO')

    await prisma.sms_queue.delete({ where: { id: doVizinho.id } })
  })

  it('nao consulta entrega de SMS de outra empresa', async () => {
    const agora = new Date()
    const doVizinho = await prisma.sms_queue.create({
      data: {
        tenant_id: vizinho.tenantId, numero: '5511999990000', texto: 'x',
        status: 'enviado', provider_id: 'abc123',
        created_at: agora, updated_at: agora,
      },
    })

    const r = await api.get(`/api/sms/${doVizinho.id}/delivery`)
    expect([403, 404], `consulta cruzada devolveu ${r.status}`).toContain(r.status)

    await prisma.sms_queue.delete({ where: { id: doVizinho.id } })
  })

  it('nao aceita client_id de outra empresa no envio', async () => {
    await configurarSms(tenantA)
    const r = await api.post('/api/sms/send', {
      numero: '85999998888', mensagem: 'teste', client_id: Number(vizinho.recursos.clients),
    })
    expect([403, 404], `envio com cliente alheio devolveu ${r.status}`).toContain(r.status)
  })
})

describe('controle de acesso', () => {
  it('exige autenticacao', async () => {
    const r = await api.get('/api/sms/status', { token: null })
    expect(r.status).toBe(401)
  })

  it('404 para SMS inexistente', async () => {
    const r = await api.get('/api/sms/99999999/delivery')
    expect(r.status).toBe(404)
  })

  it('recusa lote acima do teto do gateway', async () => {
    await configurarSms(tenantA)
    const numeros = Array.from({ length: 1001 }, (_, i) => `8599999${String(i).padStart(4, '0')}`)
    const r = await api.post('/api/sms/send-bulk', { numeros, mensagem: 'teste' })
    expect([400, 422], `lote de 1001 devolveu ${r.status}`).toContain(r.status)
  })
})
