import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { criarTenantVizinho, removerTenantVizinho, type TenantVizinho } from '../../test-support/dois-tenants.js'
import { prisma } from '../../config/database.js'
import { avaliar, periodoAtual, usoDoPeriodo } from '../../services/fiscal/nfse-service.js'

/**
 * Nota fiscal de servico — o servico OPCIONAL, vendido por CNPJ.
 *
 * Nenhum teste emite nota de verdade: emissao gera documento fiscal com
 * validade juridica na prefeitura, e cancelar depois nao desfaz o fato. O que
 * se verifica e tudo que acontece ANTES da chamada externa, que e onde moram
 * as regras do produto:
 *
 *   - quem nao contratou nao emite, e ouve isso, nao "erro interno"
 *   - contrato fora da vigencia nao vale
 *   - franquia estourada bloqueia quando o pacote nao admite excedente
 *   - e, quando admite, a nota passa MARCADA como excedente (e o que permite
 *     cobrar depois sem recontar tudo)
 *   - nota recusada pela prefeitura (ERROR) nao consome franquia
 *   - uma empresa nao ve nem cancela nota da outra
 *
 * O caminho de emissao e exercitado sem credencial de gateway: a recusa
 * esperada e `sem_provedor`, e o que importa e que ela vem ANTES de qualquer
 * pacote sair para a internet.
 */

let api: ApiDeTeste
let token: string
let tenantId: bigint
let clienteId: number
let vizinho: TenantVizinho
let pacoteComExcedente: bigint
let pacoteSemExcedente: bigint

const hoje = () => new Date()
const emDias = (n: number) => new Date(Date.now() + n * 24 * 60 * 60 * 1000)

/**
 * A PREPARACAO PASSOU A USAR O SISTEMA NOVO.
 *
 * Ela montava contrato em `fiscal_contracts` e pacote em `fiscal_packages` — as
 * tabelas que a v6.5.0 migrou e esvaziou. Enquanto o `nfse-service` tambem as
 * lia, a suite ficava verde sobre um modulo que, em producao, respondia "nao
 * contratada" para toda empresa: os testes e o defeito concordavam.
 *
 * Corrigida a PREPARACAO, e nao a regra: o que cada teste afirma — franquia,
 * excedente, contrato vencido, nota que nao consome — continua identico.
 */
async function limparFiscal(t: bigint) {
  await prisma.fiscal_notes.deleteMany({ where: { tenant_id: t } })
  await prisma.tenant_assinaturas.deleteMany({ where: { tenant_id: t, modulo: 'nfe' } })
  await prisma.fiscal_settings.deleteMany({ where: { tenant_id: t } })
}

async function contratar(t: bigint, packageId: bigint, inicio = hoje(), fim: Date | null = null) {
  return prisma.tenant_assinaturas.create({
    data: {
      tenant_id: t, modulo: 'nfe', pacote_id: packageId,
      status: 'ativo', inicio, fim, created_at: hoje(), updated_at: hoje(),
    },
  })
}

async function configurar(t: bigint) {
  return prisma.fiscal_settings.create({
    data: {
      tenant_id: t, provider: 'asaas',
      municipal_service_code: '1401', municipal_service_name: 'Rastreamento veicular',
      aliquota_iss: 2, iss_retido: 0, deducoes: 0, dias_para_emitir: 0,
      created_at: hoje(), updated_at: hoje(),
    },
  })
}

/** Simula notas ja emitidas no mes, sem tocar no provedor. */
async function notasNoPeriodo(t: bigint, quantidade: number, status = 'AUTHORIZED') {
  for (let i = 0; i < quantidade; i++) {
    await prisma.fiscal_notes.create({
      data: {
        tenant_id: t, provider: 'asaas', provider_id: `nf_${t}_${status}_${i}_${Date.now()}`,
        status, valor: 100, periodo: periodoAtual(), created_at: hoje(), updated_at: hoje(),
      },
    })
  }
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
  vizinho = await criarTenantVizinho()
  clienteId = await clienteDoTenant(tenantId)

  const agora = hoje()
  // `franquia` no catalogo novo e o que `notas_incluidas` era no legado.
  const comExc = await prisma.catalogo_pacotes.create({
    data: { modulo: 'nfe', nome: 'TESTE com excedente', franquia: 2, valor_mensal: 50, valor_excedente: 1.5, status: 'ativo', created_at: agora, updated_at: agora },
  })
  const semExc = await prisma.catalogo_pacotes.create({
    data: { modulo: 'nfe', nome: 'TESTE sem excedente', franquia: 2, valor_mensal: 30, valor_excedente: null, status: 'ativo', created_at: agora, updated_at: agora },
  })
  pacoteComExcedente = comExc.id
  pacoteSemExcedente = semExc.id
})

afterAll(async () => {
  await limparFiscal(tenantId)
  await limparFiscal(vizinho.tenantId)
  await prisma.catalogo_pacotes.deleteMany({ where: { id: { in: [pacoteComExcedente, pacoteSemExcedente] } } })
  await removerTenantVizinho(vizinho)
  await api.encerrar()
})

beforeEach(async () => {
  await limparFiscal(tenantId)
})

describe('o servico e opcional: sem contrato, nao emite', () => {
  it('status diz que nao foi contratado, sem parecer defeito', async () => {
    const r = await api.get('/api/fiscal/status', { token })

    expect(r.status).toBe(200)
    expect(r.json.data.contratado).toBe(false)
    expect(r.json.data.pode_emitir).toBe(false)
    expect(r.json.data.motivo).toBe('sem_contrato')
    expect(r.json.data.mensagem).toMatch(/n[ãa]o contratada/i)
  })

  it('a emissao e recusada com motivo legivel por maquina', async () => {
    const r = await api.post('/api/fiscal/notas', { client_id: clienteId }, { token })

    expect(r.status).toBe(422)
    expect(r.json.motivo).toBe('sem_contrato')
    expect(await prisma.fiscal_notes.count({ where: { tenant_id: tenantId } }), 'nao pode nascer nota').toBe(0)
  })
})

describe('vigencia do contrato', () => {
  it('contrato que ainda nao comecou nao vale', async () => {
    await contratar(tenantId, pacoteComExcedente, emDias(10))
    await configurar(tenantId)

    const a = await avaliar(tenantId)
    expect(a.pode).toBe(false)
    expect(a.motivo).toBe('contrato_vencido')
  })

  it('contrato encerrado nao vale', async () => {
    await contratar(tenantId, pacoteComExcedente, emDias(-60), emDias(-1))
    await configurar(tenantId)

    const a = await avaliar(tenantId)
    expect(a.pode).toBe(false)
    expect(a.motivo).toBe('contrato_vencido')
  })

  it('contrato sem data de fim segue valendo', async () => {
    await contratar(tenantId, pacoteComExcedente, emDias(-30), null)
    await configurar(tenantId)

    const a = await avaliar(tenantId)
    expect(a.pode, a.mensagem).toBe(true)
  })
})

describe('franquia do pacote', () => {
  it('pacote sem excedente para quando a franquia acaba', async () => {
    await contratar(tenantId, pacoteSemExcedente)
    await configurar(tenantId)
    await notasNoPeriodo(tenantId, 2) // franquia = 2

    const a = await avaliar(tenantId)
    expect(a.pode).toBe(false)
    expect(a.motivo).toBe('franquia_esgotada')
    expect(a.mensagem).toMatch(/2\/2/)

    const r = await api.post('/api/fiscal/notas', { client_id: clienteId }, { token })
    expect(r.status).toBe(422)
    expect(r.json.motivo).toBe('franquia_esgotada')
  })

  it('pacote com excedente deixa passar, mas marcando a nota', async () => {
    await contratar(tenantId, pacoteComExcedente)
    await configurar(tenantId)
    await notasNoPeriodo(tenantId, 2)

    const a = await avaliar(tenantId)
    expect(a.pode, a.mensagem).toBe(true)
    expect(a.proximaExcedente, 'a proxima nota esta fora da franquia').toBe(true)
  })

  it('nota recusada pela prefeitura nao consome franquia', async () => {
    await contratar(tenantId, pacoteSemExcedente)
    await configurar(tenantId)
    await notasNoPeriodo(tenantId, 2, 'ERROR')

    expect(await usoDoPeriodo(tenantId), 'ERROR nao conta').toBe(0)
    const a = await avaliar(tenantId)
    expect(a.pode, a.mensagem).toBe(true)
  })

  it('nota cancelada continua consumindo — a emissao aconteceu', async () => {
    await contratar(tenantId, pacoteSemExcedente)
    await configurar(tenantId)
    await notasNoPeriodo(tenantId, 2, 'CANCELED')

    expect(await usoDoPeriodo(tenantId)).toBe(2)
    const a = await avaliar(tenantId)
    expect(a.pode, 'emitir e cancelar em looping nao pode devolver credito').toBe(false)
    expect(a.motivo).toBe('franquia_esgotada')
  })

  it('a contagem e por mes: o que saiu em outro periodo nao pesa', async () => {
    await contratar(tenantId, pacoteSemExcedente)
    await configurar(tenantId)
    await prisma.fiscal_notes.create({
      data: {
        tenant_id: tenantId, provider: 'asaas', provider_id: `nf_antiga_${Date.now()}`,
        status: 'AUTHORIZED', valor: 100, periodo: '2020-01', created_at: hoje(), updated_at: hoje(),
      },
    })

    expect(await usoDoPeriodo(tenantId)).toBe(0)
  })
})

describe('dados exigidos pela prefeitura', () => {
  it('sem servico municipal a emissao nao sai, e diz o que falta', async () => {
    await contratar(tenantId, pacoteComExcedente)

    const a = await avaliar(tenantId)
    expect(a.pode).toBe(false)
    expect(a.motivo).toBe('sem_configuracao')
    expect(a.mensagem).toMatch(/servi[çc]o municipal/i)
  })

  it('config e salva e devolvida pela API', async () => {
    const r = await api.put('/api/fiscal/config', {
      municipal_service_code: '1401',
      municipal_service_name: 'Rastreamento veicular',
      aliquota_iss: 2.5,
      dias_para_emitir: 1,
    }, { token })

    expect(r.status).toBe(200)
    const lido = await api.get('/api/fiscal/config', { token })
    expect(lido.json.data.municipal_service_name).toBe('Rastreamento veicular')
    expect(Number(lido.json.data.aliquota_iss)).toBe(2.5)
    expect(lido.json.data.dias_para_emitir).toBe(1)
  })
})

describe('emissao para antes de sair para a internet quando falta gateway', () => {
  it('recusa com sem_provedor, e nao deixa nota pendente para sempre', async () => {
    await contratar(tenantId, pacoteComExcedente)
    await configurar(tenantId)

    const r = await api.post('/api/fiscal/notas', { client_id: clienteId, valor: 100 }, { token })

    expect(r.status).toBe(422)
    expect(r.json.motivo).toBe('sem_provedor')
    expect(await prisma.fiscal_notes.count({ where: { tenant_id: tenantId } }), 'sem gateway nao se cria rastro').toBe(0)
  })
})

describe('isolamento entre empresas', () => {
  it('nota de outra empresa nao aparece na listagem', async () => {
    await prisma.fiscal_notes.create({
      data: {
        tenant_id: vizinho.tenantId, provider: 'asaas', provider_id: `nf_vizinho_${Date.now()}`,
        status: 'AUTHORIZED', valor: 999, periodo: periodoAtual(), created_at: hoje(), updated_at: hoje(),
      },
    })

    const r = await api.get('/api/fiscal/notas', { token })
    expect(r.status).toBe(200)
    const valores = (r.json.data as Array<{ valor: unknown }>).map((n) => Number(n.valor))
    expect(valores).not.toContain(999)
  })

  it('nao da para consultar nota de outra empresa pelo id', async () => {
    const alheia = await prisma.fiscal_notes.create({
      data: {
        tenant_id: vizinho.tenantId, provider: 'asaas', provider_id: `nf_alheia_${Date.now()}`,
        status: 'AUTHORIZED', valor: 500, periodo: periodoAtual(), created_at: hoje(), updated_at: hoje(),
      },
    })

    const r = await api.get(`/api/fiscal/notas/${alheia.id}`, { token })
    expect(r.status).toBe(404)
  })

  it('nao da para cancelar nota de outra empresa', async () => {
    const alheia = await prisma.fiscal_notes.create({
      data: {
        tenant_id: vizinho.tenantId, provider: 'asaas', provider_id: `nf_cancel_${Date.now()}`,
        status: 'AUTHORIZED', valor: 500, periodo: periodoAtual(), created_at: hoje(), updated_at: hoje(),
      },
    })

    const r = await api.post(`/api/fiscal/notas/${alheia.id}/cancelar`, { motivo: 'tentativa indevida' }, { token })
    expect([404, 422]).toContain(r.status)

    const depois = await prisma.fiscal_notes.findUnique({ where: { id: alheia.id } })
    expect(depois?.status, 'a nota alheia nao pode ter mudado').toBe('AUTHORIZED')
    expect(depois?.motivo_cancelamento).toBeNull()
  })
})

describe('venda do servico (super_admin)', () => {
  /**
   * O catalogo de pacotes de NF-e mudou de lugar em 14/09/2026.
   *
   * Era `/admin/fiscal/pacotes`, que escrevia em `fiscal_packages` — tabela
   * que ninguem mais le. Agora e `/admin/precos/tabela`, a mesma de todos os
   * modulos. O que este teste afirma nao mudou: empresa comum nao mexe no
   * catalogo.
   */
  it('empresa comum nao mexe no catalogo de pacotes', async () => {
    const r = await api.get('/api/admin/precos/tabela', { token })
    expect(r.status).toBe(403)
  })

  it('consumo do periodo separa franquia, excedente e erro', async () => {
    await contratar(tenantId, pacoteComExcedente)
    await configurar(tenantId)
    await notasNoPeriodo(tenantId, 2)
    await prisma.fiscal_notes.create({
      data: {
        tenant_id: tenantId, provider: 'asaas', provider_id: `nf_exc_${Date.now()}`,
        status: 'AUTHORIZED', valor: 100, excedente: 1, periodo: periodoAtual(),
        created_at: hoje(), updated_at: hoje(),
      },
    })
    await notasNoPeriodo(tenantId, 1, 'ERROR')

    const r = await api.get('/api/fiscal/consumo', { token })
    expect(r.status).toBe(200)
    expect(r.json.data.emitidas).toBe(3)
    expect(r.json.data.excedentes).toBe(1)
    expect(r.json.data.erros).toBe(1)
    expect(r.json.data.valor_excedente_total).toBe(1.5)
  })
})
