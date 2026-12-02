import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'
import { avaliar, periodoAtual, provedorDe } from '../../services/fiscal/nfse-service.js'
import {
  montarEnvelope, extrairResultado, escaparXml, pareceErro,
} from '../../services/fiscal/captureservices-client.js'
import { mapearStatus, extrairProtocolo } from '../../services/fiscal/captureservices-nfse.js'
import { limparSessoes } from '../../services/fiscal/captureservices-gateway.js'

/**
 * NFS-e pelo CaptureServices (portalenfse.com.br).
 *
 * Como no teste do Asaas, nenhuma nota e emitida de verdade: emissao gera
 * documento fiscal com validade juridica, e cancelar depois nao desfaz o fato.
 * O que se verifica aqui e o que o provedor traz de diferente:
 *
 *   - o envelope SOAP sai no formato do ASMX, com os valores escapados
 *   - o retorno, que e string dentro de HTTP 200, e lido como sucesso ou
 *     recusa — e na duvida NAO vira nota autorizada
 *   - a franquia do pacote e a MESMA do Asaas: trocar o provedor nao pode
 *     afrouxar nem endurecer quantas notas cabem no mes
 *   - sem credencial do portal, a recusa vem antes de qualquer pacote sair
 *     para a internet
 */

let api: ApiDeTeste
let token: string
let tenantId: bigint
let clienteId: number
let pacote: bigint

const hoje = () => new Date()

async function limpar(t: bigint) {
  await prisma.fiscal_notes.deleteMany({ where: { tenant_id: t } })
  await prisma.tenant_assinaturas.deleteMany({ where: { tenant_id: t, modulo: 'nfe' } })
  await prisma.fiscal_settings.deleteMany({ where: { tenant_id: t } })
  await prisma.tenant_integrations.deleteMany({ where: { tenant_id: t, tipo: 'captureservices' } })
  limparSessoes()
}

/**
 * O contrato vem do sistema NOVO desde 14/09/2026 — ver `nfse-service`.
 *
 * O CNPJ saiu daqui junto: ele nao e mais copiado para o contrato, e sim lido
 * do cadastro da empresa. Estes testes conferem a identificacao da equipe no
 * CaptureServices, e ela passa a usar o CNPJ do tenant de teste.
 */
async function contratar(t: bigint) {
  return prisma.tenant_assinaturas.create({
    data: {
      tenant_id: t, modulo: 'nfe', pacote_id: pacote,
      status: 'ativo', inicio: hoje(), fim: null, created_at: hoje(), updated_at: hoje(),
    },
  })
}

/** Configuracao completa para o CaptureServices. */
async function configurar(t: bigint, extra: Record<string, unknown> = {}) {
  return prisma.fiscal_settings.create({
    data: {
      tenant_id: t, provider: 'captureservices',
      municipal_service_code: '1401', municipal_service_name: 'Rastreamento veicular',
      inscricao_municipal: '123456', tributacao_rps: 'T',
      aliquota_iss: 2, iss_retido: 0, deducoes: 0, dias_para_emitir: 0,
      created_at: hoje(), updated_at: hoje(),
      ...extra,
    },
  })
}

/**
 * Um cliente DA PROPRIA empresa, para as tentativas de emissao.
 *
 * Os testes mandavam `client_id: 1` fixo. Funcionava por acidente, so em banco
 * virgem: o `seed-demo` apaga e recria os clientes da empresa 1 a cada rodada,
 * e as ids avancam — hoje elas comecam em 419. Com id inexistente, a rota
 * responde **404** (`exigirClienteDoTenant`, da revisao de 16/09/2026, que
 * recusa vinculo alheio ANTES de gravar) e nunca chega ao 422 que estes testes
 * afirmam. O produto esta certo; a pergunta e que estava mal feita.
 */
async function clienteDoTenant(t: bigint): Promise<number> {
  const existente = await prisma.clients.findFirst({
    where: { tenant_id: t }, select: { id: true }, orderBy: { id: 'asc' },
  })
  if (existente) return Number(existente.id)
  const novo = await prisma.clients.create({
    data: {
      tenant_id: t, nome: 'CLIENTE FISCAL DE TESTE', status: 'ativo',
      tipo_cadastro: 'completo', created_at: new Date(), updated_at: new Date(),
    },
  })
  return Number(novo.id)
}

beforeAll(async () => {
  api = await subirApi()
  token = await api.autenticar()
  tenantId = BigInt(await tenantDeTeste())
  clienteId = await clienteDoTenant(tenantId)

  const p = await prisma.catalogo_pacotes.create({
    data: {
      modulo: 'nfe', nome: 'TESTE capture', franquia: 2, valor_mensal: 40,
      valor_excedente: null, status: 'ativo', created_at: hoje(), updated_at: hoje(),
    },
  })
  pacote = p.id
})

afterAll(async () => {
  await limpar(tenantId)
  await prisma.catalogo_pacotes.deleteMany({ where: { id: pacote } })
  await api.encerrar()
})

beforeEach(async () => {
  await limpar(tenantId)
})

describe('envelope SOAP', () => {
  it('sai no formato do ASMX, com namespace e a operacao como no do corpo', () => {
    const xml = montarEnvelope('Auth', { sUser: 'joao', sPass: 'segredo' })

    expect(xml).toContain('<soap:Envelope')
    expect(xml).toContain('<Auth xmlns="http://tempuri.org/">')
    expect(xml).toContain('<sUser>joao</sUser>')
    expect(xml).toContain('<sPass>segredo</sPass>')
  })

  it('escapa o que quebraria o XML — descricao de servico e texto livre', () => {
    const xml = montarEnvelope('eNFSe', { sDescricaoNFSe: 'Servico A & B <urgente>' })

    expect(xml).toContain('Servico A &amp; B &lt;urgente&gt;')
    expect(xml, 'nao pode sobrar tag aberta pelo conteudo').not.toContain('<urgente>')
  })

  it('preserva a ordem dos parametros', () => {
    const xml = montarEnvelope('X', { a: '1', b: '2', c: '3' })
    expect(xml.indexOf('<a>')).toBeLessThan(xml.indexOf('<b>'))
    expect(xml.indexOf('<b>')).toBeLessThan(xml.indexOf('<c>'))
  })

  it('escaparXml cobre aspas e apostrofo', () => {
    expect(escaparXml(`a"b'c`)).toBe('a&quot;b&apos;c')
  })
})

describe('leitura do retorno', () => {
  const envelopar = (corpo: string) =>
    `<?xml version="1.0"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">` +
    `<soap:Body>${corpo}</soap:Body></soap:Envelope>`

  it('desembrulha OperacaoResult', () => {
    const xml = envelopar('<AuthResponse xmlns="http://tempuri.org/"><AuthResult>CHAVE-123</AuthResult></AuthResponse>')
    expect(extrairResultado(xml, 'Auth')).toBe('CHAVE-123')
  })

  it('desembrulha mesmo com prefixo de namespace no no', () => {
    const xml = envelopar('<t:AuthResponse xmlns:t="http://tempuri.org/"><t:AuthResult>CHAVE-9</t:AuthResult></t:AuthResponse>')
    expect(extrairResultado(xml, 'Auth')).toBe('CHAVE-9')
  })

  it('desescapa XML devolvido dentro do resultado', () => {
    const xml = envelopar('<NFSe_STResult>&lt;nota&gt;&lt;status&gt;Autorizada&lt;/status&gt;&lt;/nota&gt;</NFSe_STResult>')
    expect(extrairResultado(xml, 'NFSe_ST')).toBe('<nota><status>Autorizada</status></nota>')
  })

  it('devolve null quando o no esperado nao veio', () => {
    expect(extrairResultado(envelopar('<Outra/>'), 'Auth')).toBeNull()
  })
})

describe('sucesso ou recusa: o servico responde HTTP 200 nos dois casos', () => {
  it('texto com marca de erro e recusa', () => {
    expect(pareceErro('Erro: usuario ou senha invalidos')).toBe(true)
    expect(pareceErro('Acesso negado')).toBe(true)
    expect(pareceErro('Nota rejeitada pela prefeitura')).toBe(true)
  })

  it('as formas curtas de recusa deste servico tambem contam', () => {
    expect(pareceErro('0')).toBe(true)
    expect(pareceErro('false')).toBe(true)
    expect(pareceErro('')).toBe(true)
  })

  it('chave de acesso e protocolo passam', () => {
    expect(pareceErro('A1B2C3D4-E5F6')).toBe(false)
    expect(pareceErro('123456')).toBe(false)
  })
})

describe('status da nota', () => {
  it('reconhece o vocabulario da prefeitura', () => {
    expect(mapearStatus('Autorizada')).toBe('AUTHORIZED')
    expect(mapearStatus('NOTA EMITIDA')).toBe('AUTHORIZED')
    expect(mapearStatus('Cancelada')).toBe('CANCELED')
    expect(mapearStatus('Cancelamento negado')).toBe('CANCELLATION_DENIED')
    expect(mapearStatus('Rejeitada: aliquota invalida')).toBe('ERROR')
    expect(mapearStatus('Agendada')).toBe('SCHEDULED')
  })

  it('texto desconhecido fica "na prefeitura", nunca "emitida"', () => {
    // Ver um status inventado e dizer que a nota saiu faria o operador parar
    // de acompanhar uma nota que talvez nunca tenha existido.
    expect(mapearStatus('XPTO-42')).toBe('SYNCHRONIZED')
    expect(mapearStatus('')).toBe('SYNCHRONIZED')
  })
})

describe('protocolo da emissao', () => {
  it('sai do campo conhecido quando o retorno e estruturado', () => {
    expect(extrairProtocolo({ ok: true, texto: '{"id":"NF-77"}', dados: { id: 'NF-77' }, httpCode: 200 })).toBe('NF-77')
  })

  it('texto de uma palavra vale como protocolo', () => {
    expect(extrairProtocolo({ ok: true, texto: 'PROTO-9', httpCode: 200 })).toBe('PROTO-9')
  })

  it('frase nao vira protocolo — id inventado quebra a consulta de status depois', () => {
    expect(extrairProtocolo({ ok: true, texto: 'Nota enviada com sucesso', httpCode: 200 })).toBeNull()
  })
})

describe('o provedor troca o transporte, nao a regra do pacote', () => {
  it('sem contrato nao emite, mesmo com o CaptureServices escolhido', async () => {
    await configurar(tenantId)

    const a = await avaliar(tenantId)
    expect(a.pode).toBe(false)
    expect(a.motivo).toBe('sem_contrato')
  })

  it('franquia esgotada bloqueia igual ao Asaas', async () => {
    await contratar(tenantId)
    await configurar(tenantId)
    for (let i = 0; i < 2; i++) {
      await prisma.fiscal_notes.create({
        data: {
          tenant_id: tenantId, provider: 'captureservices', provider_id: `cap_${i}_${Date.now()}`,
          status: 'AUTHORIZED', valor: 100, periodo: periodoAtual(), created_at: hoje(), updated_at: hoje(),
        },
      })
    }

    const a = await avaliar(tenantId)
    expect(a.pode).toBe(false)
    expect(a.motivo).toBe('franquia_esgotada')

    const r = await api.post('/api/fiscal/notas', { client_id: clienteId }, { token })
    expect(r.status).toBe(422)
    expect(r.json.motivo).toBe('franquia_esgotada')
  })
})

describe('configuracao propria do CaptureServices', () => {
  it('sem inscricao municipal a emissao nem e tentada', async () => {
    await contratar(tenantId)
    await configurar(tenantId, { inscricao_municipal: null })

    const a = await avaliar(tenantId)
    expect(a.pode).toBe(false)
    expect(a.motivo).toBe('sem_configuracao')
    expect(a.mensagem).toMatch(/inscricao municipal/i)
  })

  it('a mesma configuracao passa no Asaas — a exigencia e do provedor', async () => {
    await contratar(tenantId)
    await configurar(tenantId, { provider: 'asaas', inscricao_municipal: null })

    const a = await avaliar(tenantId)
    expect(a.pode, a.mensagem).toBe(true)
  })

  it('sem credencial do portal, a recusa vem antes de qualquer chamada externa', async () => {
    await contratar(tenantId)
    await configurar(tenantId)

    const r = await api.post('/api/fiscal/notas', { client_id: clienteId }, { token })
    expect(r.status).toBe(422)
    expect(r.json.motivo).toBe('sem_provedor')
    expect(r.json.message).toMatch(/CaptureServices/i)
    expect(await prisma.fiscal_notes.count({ where: { tenant_id: tenantId } }), 'nao pode nascer nota').toBe(0)
  })
})

describe('status e configuracao pela API', () => {
  it('o status informa qual provedor emite', async () => {
    await contratar(tenantId)
    await configurar(tenantId)

    const r = await api.get('/api/fiscal/status', { token })
    expect(r.status).toBe(200)
    expect(r.json.data.provedor).toBe('captureservices')
    expect(r.json.data.provedor_nome).toBe('CaptureServices')
    expect(r.json.data.provedor_pronto, 'sem integracao cadastrada').toBe(false)
  })

  it('salvar a configuracao aceita provedor e tributos federais', async () => {
    const r = await api.put('/api/fiscal/config', {
      provider: 'captureservices',
      municipal_service_code: '1401',
      municipal_service_name: 'Rastreamento veicular',
      inscricao_municipal: '987654',
      tributacao_rps: 'T',
      aliquota_iss: 2,
      aliquota_pis: 0.65,
      aliquota_cofins: 3,
      layout_2026: true,
    }, { token })

    expect(r.status).toBe(200)
    const salvo = await prisma.fiscal_settings.findUnique({ where: { tenant_id: tenantId } })
    expect(salvo?.provider).toBe('captureservices')
    expect(salvo?.inscricao_municipal).toBe('987654')
    expect(Number(salvo?.aliquota_pis)).toBe(0.65)
    expect(salvo?.layout_2026).toBe(1)
  })

  it('provedor desconhecido no banco cai no padrao historico, sem quebrar', () => {
    expect(provedorDe(null)).toBe('asaas')
    expect(provedorDe('inventado')).toBe('asaas')
    expect(provedorDe('CaptureServices')).toBe('captureservices')
  })
})
