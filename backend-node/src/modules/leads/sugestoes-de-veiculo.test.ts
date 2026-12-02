import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * AS SUGESTOES DE MARCA E MODELO DO LEAD (08/10/2026).
 *
 * Pedido do dono: "no campo veiculo tambem tem que puxar as opcoes". A rota
 * junta o que a EMPRESA ja escreveu nas duas pontas do funil — os veiculos do
 * cadastro e os leads anteriores —, por frequencia.
 *
 * O que estes testes travam:
 *
 * 1. A ORDEM. Se ela deixar de ser por uso, a lista continua "funcionando" e
 *    perde o unico motivo de existir: a primeira sugestao e a grafia da casa,
 *    e e ela que a segunda pessoa copia.
 * 2. As DUAS FONTES. Somar so `vehicles` passaria despercebido na empresa que
 *    tem cadastro antigo, e deixaria sem sugestao justamente a que so tem
 *    leads — a empresa no primeiro mes.
 * 3. A EMPRESA. Sugestao e dado de cadastro: oferecer o modelo da frota da
 *    vizinha conta ao vendedor de uma empresa o que a outra tem.
 */

const MARCA_A = 'MARCATESTE ALFA'
const MARCA_B = 'MARCATESTE BETA'

let api: ApiDeTeste
let tenantId: number
const leads: bigint[] = []
const veiculos: bigint[] = []
let clienteId: bigint | null = null

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantId = await tenantDeTeste()

  const sufixo = String(Date.now()).slice(-9)
  // Tres leads com a marca A (dois modelos) e um veiculo com a marca B: a
  // contagem tem que por A na frente, e o veiculo sozinho prova que `vehicles`
  // entra na soma.
  for (const modelo of ['MODELOTESTE UM', 'MODELOTESTE UM', 'MODELOTESTE DOIS']) {
    const r = await api.post('/api/leads', {
      nome: `SUGESTAO ${modelo} ${sufixo}`,
      telefone: `119${sufixo.slice(0, 8)}`,
      veiculo_marca: MARCA_A,
      veiculo_modelo: modelo,
    })
    expect(r.status).toBe(201)
    leads.push(BigInt(r.json.data.id))
  }

  const cliente = await prisma.clients.create({
    data: { tenant_id: BigInt(tenantId), nome: `SUGESTAO CLIENTE ${sufixo}`, status: 'ativo' },
  })
  clienteId = cliente.id
  const veiculo = await prisma.vehicles.create({
    data: {
      tenant_id: BigInt(tenantId), client_id: cliente.id,
      placa: `SUG${sufixo.slice(0, 4)}`, marca: MARCA_B, modelo: 'MODELOTESTE TRES', status: 'ativo',
    },
  })
  veiculos.push(veiculo.id)
})

afterAll(async () => {
  if (veiculos.length) await prisma.vehicles.deleteMany({ where: { id: { in: veiculos } } })
  if (clienteId) await prisma.clients.deleteMany({ where: { id: clienteId } })
  if (leads.length) await prisma.client_leads.deleteMany({ where: { id: { in: leads } } })
  await api.encerrar()
})

describe('GET /leads/veiculos-conhecidos', () => {
  it('traz as marcas das duas fontes, com a mais usada na frente', async () => {
    const r = await api.get('/api/leads/veiculos-conhecidos')
    expect(r.status).toBe(200)
    const marcas: string[] = r.json.data.marcas
    expect(marcas).toContain(MARCA_A)
    expect(marcas).toContain(MARCA_B)
    // A com 3 usos, B com 1: a ordem e por quantidade, nao alfabetica — e
    // alfabetica poria BETA depois de ALFA por acaso, entao a assercao e
    // sobre a POSICAO relativa das duas.
    expect(marcas.indexOf(MARCA_A)).toBeLessThan(marcas.indexOf(MARCA_B))
  })

  it('traz o modelo com a marca dele, para a lista filtrar', async () => {
    const r = await api.get('/api/leads/veiculos-conhecidos')
    const modelos: Array<{ marca: string; modelo: string }> = r.json.data.modelos
    expect(modelos).toContainEqual({ marca: MARCA_A, modelo: 'MODELOTESTE UM' })
    expect(modelos).toContainEqual({ marca: MARCA_B, modelo: 'MODELOTESTE TRES' })
    // Sem duplicata: "MODELOTESTE UM" foi cadastrado duas vezes.
    const umas = modelos.filter((m) => m.modelo === 'MODELOTESTE UM')
    expect(umas).toHaveLength(1)
  })

  it('nao vaza marca de outra empresa', async () => {
    // A EMPRESA VIZINHA E CRIADA AQUI, e nao e a 1 do seed: a primeira versao
    // deste teste usou `tenant_id: 1` e ficou vermelha sem haver defeito —
    // `admin@rastor.com.br` E da empresa 1, entao o "lead da outra" nascia
    // dentro da propria. Guarda que mede a si mesma nao prova isolamento.
    const agora = new Date()
    const carimbo = String(Date.now()).slice(-6)
    const vizinha = await prisma.tenants.create({
      data: {
        empresa_nome: 'EMPRESA VIZINHA DA SUGESTAO',
        email: `vizinha.${carimbo}@sugestao-teste.local`,
        // `varchar(18)`: o CNPJ formatado tem 18 caracteres exatos, e um a
        // mais e recusado pelo banco sem dizer qual coluna estourou.
        cnpj: `92.${carimbo.slice(0, 3)}.${carimbo.slice(3)}0/0001-92`,
        status: 'ativo', plano: 'basico', created_at: agora, updated_at: agora,
      },
    })
    const outra = await prisma.client_leads.create({
      data: {
        tenant_id: vizinha.id, nome: 'SUGESTAO DE OUTRA EMPRESA',
        veiculo_marca: 'MARCATESTE DE OUTRA EMPRESA', estagio: 'novo', status: 'ativo',
      },
    })
    try {
      const r = await api.get('/api/leads/veiculos-conhecidos')
      expect(r.json.data.marcas).not.toContain('MARCATESTE DE OUTRA EMPRESA')
    } finally {
      await prisma.client_leads.delete({ where: { id: outra.id } })
      await prisma.tenants.delete({ where: { id: vizinha.id } })
    }
  })
})
