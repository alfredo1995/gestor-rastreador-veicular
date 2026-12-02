import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { prisma } from '../config/database.js'
import {
  processarFilaDoTenant,
  processarFilaDeTodosOsTenants,
  MAX_TENTATIVAS,
  type EnviadorDeMensagem,
} from './fila-whatsapp.js'

/**
 * Worker da fila de WhatsApp.
 *
 * O que estes testes travam e o que distingue este worker do processador que
 * ele substituiu — e cada item aqui e uma forma conhecida de perder ou
 * duplicar mensagem de cliente:
 *
 *   - falha nao mata a mensagem: adia, com o motivo escrito na linha
 *   - depois de MAX_TENTATIVAS desiste, e nao fica insistindo para sempre
 *   - `proxima_tentativa` no futuro e respeitada (backoff de verdade)
 *   - a fila de uma empresa nao e tocada ao processar a de outra
 *   - sem integracao configurada nada e reservado, para nao gastar tentativa
 *   - mensagem presa em `enviando` volta para a fila; recente NAO volta
 *
 * Duas empresas proprias sao criadas e removidas ao final. Nenhum dado de
 * demonstracao e tocado: todo filtro passa pelos tenants criados aqui.
 */

const MARCA = 'TESTE_WORKER_FILA'

let tenantA: bigint
let tenantB: bigint

/**
 * Empresa com integracao de WhatsApp ativa apontando para lugar nenhum.
 * `ordem` entra no CNPJ porque ele e unico e dois sufixos consecutivos de
 * `Date.now()` produzem os mesmos digitos nos grupos do meio.
 */
async function criarEmpresaComWhatsApp(sufixo: string, ordem: number): Promise<bigint> {
  const agora = new Date()
  const t = await prisma.tenants.create({
    data: {
      empresa_nome: `${MARCA} ${sufixo}-${ordem}`,
      cnpj: `97.${sufixo.slice(0, 3)}.${sufixo.slice(3, 6)}/000${ordem}-97`,
      email: `fila.${sufixo}.${ordem}@worker-teste.local`,
      status: 'ativo', plano: 'basico', created_at: agora, updated_at: agora,
    },
  })
  await prisma.tenant_integrations.create({
    data: {
      tenant_id: t.id, tipo: 'whatsapp', status: 'ativo',
      url: 'http://127.0.0.1:9/nao-existe', session_id: 'default',
      created_at: agora, updated_at: agora,
    },
  })
  return t.id
}

/** Enfileira uma mensagem e devolve o id. */
async function enfileirar(
  tenantId: bigint,
  texto: string,
  extra: Partial<{ status: string; tentativas: number; proxima_tentativa: Date | null; updated_at: Date }> = {}
): Promise<bigint> {
  const m = await prisma.whatsapp_queue.create({
    data: {
      tenant_id: tenantId,
      numero: '11900000000',
      cliente_nome: MARCA,
      texto,
      status: extra.status ?? 'pendente',
      tentativas: extra.tentativas ?? 0,
      proxima_tentativa: extra.proxima_tentativa ?? null,
      created_at: new Date(),
      updated_at: extra.updated_at ?? new Date(),
    },
  })
  return m.id
}

const ler = (id: bigint) => prisma.whatsapp_queue.findUniqueOrThrow({ where: { id } })

/** Envio que sempre aceita — nao toca a rede. */
const sempreAceita: EnviadorDeMensagem = async () => ({ ok: true })
/** Envio que sempre recusa, com motivo. */
const sempreRecusa: EnviadorDeMensagem = async () => ({ ok: false, detalhe: 'HTTP 502: provedor fora' })

const semDormir = { dormir: async () => {} }

beforeAll(async () => {
  const base = String(Date.now()).slice(-8)
  tenantA = await criarEmpresaComWhatsApp(base, 1)
  tenantB = await criarEmpresaComWhatsApp(base, 2)
})

beforeEach(async () => {
  await prisma.whatsapp_queue.deleteMany({ where: { tenant_id: { in: [tenantA, tenantB] } } })
})

afterAll(async () => {
  await prisma.whatsapp_queue.deleteMany({ where: { tenant_id: { in: [tenantA, tenantB] } } })
  await prisma.tenant_integrations.deleteMany({ where: { tenant_id: { in: [tenantA, tenantB] } } })
  await prisma.tenants.deleteMany({ where: { id: { in: [tenantA, tenantB] } } })
})

describe('envio aceito', () => {
  it('marca como enviado, carimba a hora e conta a tentativa', async () => {
    const id = await enfileirar(tenantA, 'ola')

    const r = await processarFilaDoTenant(Number(tenantA), { enviar: sempreAceita, ...semDormir })

    expect(r.enviadas).toBe(1)
    expect(r.adiadas).toBe(0)
    const m = await ler(id)
    expect(m.status).toBe('enviado')
    expect(m.enviado_em).not.toBeNull()
    expect(m.tentativas).toBe(1)
    expect(m.erro).toBeNull()
  })

  it('respeita o tamanho do lote', async () => {
    await enfileirar(tenantA, 'um')
    await enfileirar(tenantA, 'dois')
    await enfileirar(tenantA, 'tres')

    const r = await processarFilaDoTenant(Number(tenantA), { enviar: sempreAceita, lote: 2, ...semDormir })

    expect(r.enviadas).toBe(2)
    const pendentes = await prisma.whatsapp_queue.count({ where: { tenant_id: tenantA, status: 'pendente' } })
    expect(pendentes).toBe(1)
  })
})

describe('falha de envio', () => {
  it('nao mata a mensagem: volta a pendente com motivo e hora de retorno', async () => {
    const id = await enfileirar(tenantA, 'vai falhar')

    const r = await processarFilaDoTenant(Number(tenantA), { enviar: sempreRecusa, ...semDormir })

    expect(r.adiadas).toBe(1)
    expect(r.desistidas).toBe(0)
    const m = await ler(id)
    expect(m.status).toBe('pendente')
    expect(m.tentativas).toBe(1)
    expect(m.erro).toContain('502')
    expect(m.proxima_tentativa).not.toBeNull()
    expect(m.proxima_tentativa!.getTime()).toBeGreaterThan(Date.now())
  })

  it('nao pega mensagem cuja proxima tentativa ainda nao chegou', async () => {
    const daquiUmaHora = new Date(Date.now() + 3_600_000)
    const id = await enfileirar(tenantA, 'esperando', { tentativas: 1, proxima_tentativa: daquiUmaHora })

    const r = await processarFilaDoTenant(Number(tenantA), { enviar: sempreAceita, ...semDormir })

    expect(r.enviadas).toBe(0)
    expect((await ler(id)).status).toBe('pendente')
  })

  it('desiste na ultima tentativa, guardando o motivo', async () => {
    // Ja falhou o suficiente para que esta rodada seja a ultima.
    const id = await enfileirar(tenantA, 'ultima chance', { tentativas: MAX_TENTATIVAS - 1 })

    const r = await processarFilaDoTenant(Number(tenantA), { enviar: sempreRecusa, ...semDormir })

    expect(r.desistidas).toBe(1)
    const m = await ler(id)
    expect(m.status).toBe('erro')
    expect(m.tentativas).toBe(MAX_TENTATIVAS)
    expect(m.erro).toContain('provedor fora')
    // Nula de proposito: desistiu, nao volta a ser buscada.
    expect(m.proxima_tentativa).toBeNull()
  })

  it('excecao do provedor conta como falha, nao derruba a rodada', async () => {
    const id = await enfileirar(tenantA, 'explode')
    const explode: EnviadorDeMensagem = async () => { throw new Error('socket hang up') }

    const r = await processarFilaDoTenant(Number(tenantA), { enviar: explode, ...semDormir })

    expect(r.adiadas).toBe(1)
    expect((await ler(id)).erro).toContain('socket hang up')
  })
})

describe('mensagens presas em enviando', () => {
  it('devolve a fila o que ficou reservado tempo demais', async () => {
    const meiaHoraAtras = new Date(Date.now() - 30 * 60_000)
    const id = await enfileirar(tenantA, 'presa', { status: 'enviando', updated_at: meiaHoraAtras })

    const r = await processarFilaDoTenant(Number(tenantA), { enviar: sempreAceita, ...semDormir })

    expect(r.destravadas).toBe(1)
    // Destravada e enviada na mesma rodada — e o comportamento desejado.
    expect((await ler(id)).status).toBe('enviado')
  })

  it('nao devolve reserva recente, que pode estar em voo', async () => {
    const id = await enfileirar(tenantA, 'em voo', { status: 'enviando', updated_at: new Date() })

    const r = await processarFilaDoTenant(Number(tenantA), { enviar: sempreAceita, ...semDormir })

    expect(r.destravadas).toBe(0)
    expect(r.enviadas).toBe(0)
    expect((await ler(id)).status).toBe('enviando')
  })
})

describe('isolamento entre empresas', () => {
  it('processar uma empresa nao toca a fila da outra', async () => {
    const daA = await enfileirar(tenantA, 'da empresa A')
    const daB = await enfileirar(tenantB, 'SEGREDO da empresa B')

    const enviados: string[] = []
    const espiao: EnviadorDeMensagem = async (_s, _n, texto) => { enviados.push(texto); return { ok: true } }

    await processarFilaDoTenant(Number(tenantA), { enviar: espiao, ...semDormir })

    expect(enviados).toEqual(['da empresa A'])
    expect((await ler(daA)).status).toBe('enviado')
    expect((await ler(daB)).status).toBe('pendente')
  })

  it('cada empresa e uma rodada propria na varredura geral', async () => {
    await enfileirar(tenantA, 'A1')
    await enfileirar(tenantB, 'B1')

    const rs = await processarFilaDeTodosOsTenants({ enviar: sempreAceita, ...semDormir })
    const meus = rs.filter((r) => r.tenant_id === Number(tenantA) || r.tenant_id === Number(tenantB))

    expect(meus).toHaveLength(2)
    expect(meus.every((r) => r.enviadas === 1)).toBe(true)
  })
})

describe('empresa sem integracao ativa', () => {
  it('nao reserva nem gasta tentativa, e avisa que ha fila parada', async () => {
    await prisma.tenant_integrations.updateMany({
      where: { tenant_id: tenantA, tipo: 'whatsapp' },
      data: { status: 'inativo' },
    })
    const id = await enfileirar(tenantA, 'sem provedor')

    try {
      const r = await processarFilaDoTenant(Number(tenantA), { enviar: sempreAceita, ...semDormir })

      expect(r.sem_integracao).toBe(true)
      expect(r.enviadas).toBe(0)
      const m = await ler(id)
      expect(m.status).toBe('pendente')
      // O ponto do teste: a mensagem nao pode ter gasto uma das suas chances
      // por um problema de configuracao da empresa.
      expect(m.tentativas).toBe(0)
    } finally {
      await prisma.tenant_integrations.updateMany({
        where: { tenant_id: tenantA, tipo: 'whatsapp' },
        data: { status: 'ativo' },
      })
    }
  })
})
