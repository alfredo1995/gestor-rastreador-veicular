import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { subirApi, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'
import { encode } from '../../core/jwt.js'

/**
 * Importacao de chips por planilha.
 *
 * O caso real que motivou isto: 376 chips vieram da sincronizacao com a
 * plataforma, todos SEM pacote de dados, porque nenhum campo do Device carrega
 * MB ou GB. O pacote so existe numa planilha da operadora, e a importacao
 * antiga PULAVA todo ICCID ja cadastrado — as 376 linhas cairiam em `skipped`
 * e o relatorio diria "concluida" sem ter mudado nada.
 *
 * O que estes testes travam:
 *   - chip que ja existe e completado, nao pulado
 *   - `completar` (default) nunca sobrescreve valor que ja esta la
 *   - `substituir` sobrescreve, e so quem pede recebe isso
 *   - `ignorar` preserva o comportamento antigo, para quem depende dele
 *   - ICCID de outra empresa nao e encontrado nem alterado
 *   - coluna fora da whitelist nao entra no UPDATE
 *
 * Uma empresa propria e criada e removida ao final; nenhum chip de
 * demonstracao e tocado.
 */

const MARCA = 'TESTE_IMPORT_CHIPS'

let api: ApiDeTeste
let tokenSuper: string
let tenantId: bigint
let vizinhoId: bigint

/** Empresa minima, so para ter escopo proprio. */
async function criarEmpresa(ordem: number): Promise<bigint> {
  const sufixo = String(Date.now()).slice(-8)
  const agora = new Date()
  const t = await prisma.tenants.create({
    data: {
      empresa_nome: `${MARCA} ${sufixo}-${ordem}`,
      cnpj: `96.${sufixo.slice(0, 3)}.${sufixo.slice(3, 6)}/000${ordem}-96`,
      email: `import.${sufixo}.${ordem}@chips-teste.local`,
      status: 'ativo', plano: 'basico', created_at: agora, updated_at: agora,
    },
  })
  return t.id
}

async function criarChip(tenant: bigint, iccid: string, campos: Record<string, unknown> = {}) {
  const agora = new Date()
  return prisma.chips.create({
    data: {
      tenant_id: tenant, iccid, operadora: 'VIVO', status: 'disponivel',
      created_at: agora, updated_at: agora, ...campos,
    },
  })
}

const lerChip = (id: bigint) => prisma.chips.findUniqueOrThrow({ where: { id } })

/** Chama a rota como super_admin. */
function importar(rows: Array<Record<string, unknown>>, modo?: string, tenant = tenantId) {
  const body: Record<string, unknown> = { tenant_id: Number(tenant), entity: 'chips', rows }
  if (modo) body.modo = modo
  return api.post('/api/admin/bulk-import', body, { token: tokenSuper })
}

beforeAll(async () => {
  api = await subirApi()
  const su = await prisma.users.findFirst({ where: { perfil: 'super_admin' }, select: { id: true } })
  if (!su) throw new Error('sem super_admin no banco — rode o seed')
  tokenSuper = await encode({ sub: Number(su.id), tenant_id: null, perfil: 'super_admin' })

  tenantId = await criarEmpresa(1)
  vizinhoId = await criarEmpresa(2)
})

beforeEach(async () => {
  await prisma.chips.deleteMany({ where: { tenant_id: { in: [tenantId, vizinhoId] } } })
})

afterAll(async () => {
  await prisma.chips.deleteMany({ where: { tenant_id: { in: [tenantId, vizinhoId] } } })
  await prisma.tenants.deleteMany({ where: { id: { in: [tenantId, vizinhoId] } } })
  await api.encerrar()
})

describe('chip que ja existe', () => {
  it('recebe o pacote de dados em vez de ser pulado', async () => {
    // Exatamente o estado dos 376: cadastrado pela sincronizacao, sem pacote.
    const chip = await criarChip(tenantId, '8955000000000000001', { pacote_dados: null })

    const r = await importar([{ iccid: '8955000000000000001', pacote_dados: '300MB' }])

    expect(r.status).toBe(200)
    expect(r.json.data.updated).toBe(1)
    expect(r.json.data.skipped).toBe(0)
    expect(r.json.data.imported).toBe(0)
    expect((await lerChip(chip.id)).pacote_dados).toBe('300MB')
  })

  it('trata string vazia como vazio — e como a sincronizacao deixa o campo', async () => {
    const chip = await criarChip(tenantId, '8955000000000000002', { pacote_dados: '' })

    await importar([{ iccid: '8955000000000000002', pacote_dados: '1GB' }])

    expect((await lerChip(chip.id)).pacote_dados).toBe('1GB')
  })

  it('em completar, nao sobrescreve o que ja tem valor', async () => {
    const chip = await criarChip(tenantId, '8955000000000000003', { pacote_dados: '500MB' })

    const r = await importar([{ iccid: '8955000000000000003', pacote_dados: '2GB' }])

    expect(r.json.data.updated).toBe(0)
    expect(r.json.data.skipped).toBe(1)
    expect((await lerChip(chip.id)).pacote_dados).toBe('500MB')
  })

  it('em substituir, sobrescreve', async () => {
    const chip = await criarChip(tenantId, '8955000000000000004', { pacote_dados: '500MB' })

    const r = await importar([{ iccid: '8955000000000000004', pacote_dados: '2GB' }], 'substituir')

    expect(r.json.data.updated).toBe(1)
    expect((await lerChip(chip.id)).pacote_dados).toBe('2GB')
  })

  it('em ignorar, mantem o comportamento antigo de pular', async () => {
    const chip = await criarChip(tenantId, '8955000000000000005', { pacote_dados: null })

    const r = await importar([{ iccid: '8955000000000000005', pacote_dados: '300MB' }], 'ignorar')

    expect(r.json.data.skipped).toBe(1)
    expect(r.json.data.updated).toBe(0)
    expect((await lerChip(chip.id)).pacote_dados).toBeNull()
  })

  it('completa varios campos da mesma linha de planilha', async () => {
    const chip = await criarChip(tenantId, '8955000000000000006', { operadora: '' })

    await importar([{
      iccid: '8955000000000000006',
      pacote_dados: '300MB', operadora: 'CLARO', apn: 'claro.com.br',
      fornecedor: 'CHIP MAX', linha: '5511999999999',
    }])

    const c = await lerChip(chip.id)
    expect(c.pacote_dados).toBe('300MB')
    expect(c.operadora).toBe('CLARO')
    expect(c.apn).toBe('claro.com.br')
    expect(c.fornecedor).toBe('CHIP MAX')
    expect(c.linha).toBe('5511999999999')
  })
})

describe('chip que nao existe', () => {
  it('e criado, com o pacote junto', async () => {
    const r = await importar([{ iccid: '8955000000000000010', pacote_dados: '300MB', operadora: 'TIM' }])

    expect(r.json.data.imported).toBe(1)
    expect(r.json.data.updated).toBe(0)
    const c = await prisma.chips.findFirstOrThrow({ where: { tenant_id: tenantId, iccid: '8955000000000000010' } })
    expect(c.pacote_dados).toBe('300MB')
    expect(c.status).toBe('disponivel')
  })

  it('linha sem iccid nem numero e pulada', async () => {
    const r = await importar([{ pacote_dados: '300MB' }])
    expect(r.json.data.skipped).toBe(1)
    expect(r.json.data.imported).toBe(0)
  })
})

describe('escopo e seguranca', () => {
  it('nao enxerga nem altera o chip de outra empresa', async () => {
    const doVizinho = await criarChip(vizinhoId, '8955000000000000020', { pacote_dados: null })

    // Mesmo ICCID, importado para a NOSSA empresa: tem que criar aqui e
    // deixar o do vizinho intacto.
    const r = await importar([{ iccid: '8955000000000000020', pacote_dados: '5GB' }])

    expect(r.json.data.imported).toBe(1)
    expect((await lerChip(doVizinho.id)).pacote_dados).toBeNull()
    const nosso = await prisma.chips.findFirstOrThrow({ where: { tenant_id: tenantId, iccid: '8955000000000000020' } })
    expect(nosso.pacote_dados).toBe('5GB')
  })

  it('coluna fora da whitelist nao entra no update', async () => {
    const chip = await criarChip(tenantId, '8955000000000000021', { pacote_dados: null })

    // `tenant_id` e `id` numa planilha seriam a forma de mover um chip de
    // empresa, ou de colidir com outra linha, passando pela importacao.
    const r = await importar([{
      iccid: '8955000000000000021', pacote_dados: '300MB',
      tenant_id: Number(vizinhoId), id: 999999,
    }])

    expect(r.json.data.updated).toBe(1)
    const c = await lerChip(chip.id)
    expect(c.pacote_dados).toBe('300MB')
    expect(c.tenant_id).toBe(tenantId)
  })

  it('exige super_admin', async () => {
    const r = await api.post('/api/admin/bulk-import',
      { tenant_id: Number(tenantId), entity: 'chips', rows: [{ iccid: '1' }] }, { token: null })
    expect(r.status).toBe(401)
  })
})
