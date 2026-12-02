import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { subirApi, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'
import { encode } from '../../core/jwt.js'

/**
 * IMPORTAR PLANILHA DE LEADS PELO FUNIL (07/10/2026).
 *
 * A importacao em massa existia so em `POST /admin/bulk-import`, que e da
 * PLATAFORMA: quem chama esta fora de qualquer empresa e por isso MANDA a
 * empresa no corpo. O dono pediu a planilha "na parte de cadastrar lead", e a
 * rota nova (`POST /leads/importar`) e chamada de dentro de uma empresa — o
 * que muda tudo sobre de quem e o dado.
 *
 * O que estes testes travam, e cada um e um jeito de a importacao parecer ter
 * funcionado sem ter funcionado:
 *
 *   - a EMPRESA sai da sessao. Se a rota lesse `tenant_id` do corpo como a da
 *     plataforma le, qualquer admin escreveria no funil da empresa vizinha
 *     mudando um numero no navegador
 *   - o VENDEDOR importa como DONO. Ele so enxerga o lead dele
 *     (`escopoDoVendedor`): sem forcar o vendedor_id, ele subiria 300 contatos
 *     e veria o funil continuar VAZIO — os leads existiriam para todo mundo
 *     menos para quem os importou
 *   - e ele nao importa no nome de outro. A coluna `vendedor_email` da planilha
 *     e sobrescrita, senao a atribuicao de carteira passaria a ser decidida
 *     por quem edita o arquivo
 *   - planilha vazia e planilha grande demais recusam com 422, e nao com 500
 *     no meio da gravacao
 */

const MARCA = 'TESTE_IMPORT_FUNIL'

let api: ApiDeTeste
let tenantId: bigint
let vizinhoId: bigint
let tokenAdmin: string
let tokenVendedor: string
let vendedorId: bigint
let outroVendedorEmail: string

async function criarEmpresa(ordem: number): Promise<bigint> {
  const sufixo = String(Date.now()).slice(-8)
  const agora = new Date()
  const t = await prisma.tenants.create({
    data: {
      empresa_nome: `${MARCA} ${sufixo}-${ordem}`,
      cnpj: `93.${sufixo.slice(0, 3)}.${sufixo.slice(3, 6)}/000${ordem}-93`,
      email: `funil.${sufixo}.${ordem}@leads-teste.local`,
      status: 'ativo', plano: 'basico', created_at: agora, updated_at: agora,
    },
  })
  return t.id
}

async function criarUsuario(tenant: bigint, perfil: string, apelido: string) {
  const agora = new Date()
  const email = `${apelido}.${String(Date.now()).slice(-8)}@funil-teste.local`
  const u = await prisma.users.create({
    data: {
      tenant_id: tenant, nome: `${MARCA} ${apelido}`, email,
      // Hash invalido de proposito: nenhum destes testes faz login.
      senha: '$2a$12$0000000000000000000000000000000000000000000000000000',
      perfil, status: 'ativo', created_at: agora, updated_at: agora,
    },
  })
  const token = await encode({ sub: Number(u.id), tenant_id: Number(tenant), perfil })
  return { id: u.id, email, token }
}

const leadsDa = (tenant: bigint) =>
  prisma.client_leads.findMany({ where: { tenant_id: tenant }, orderBy: { id: 'asc' } })

beforeAll(async () => {
  api = await subirApi()
  tenantId = await criarEmpresa(1)
  vizinhoId = await criarEmpresa(2)

  tokenAdmin = (await criarUsuario(tenantId, 'admin', 'admin')).token
  const vendedor = await criarUsuario(tenantId, 'vendedor', 'vendedor')
  tokenVendedor = vendedor.token
  vendedorId = vendedor.id
  outroVendedorEmail = (await criarUsuario(tenantId, 'vendedor', 'outro')).email
})

beforeEach(async () => {
  await prisma.client_leads.deleteMany({ where: { tenant_id: { in: [tenantId, vizinhoId] } } })
})

afterAll(async () => {
  await prisma.client_leads.deleteMany({ where: { tenant_id: { in: [tenantId, vizinhoId] } } })
  await prisma.users.deleteMany({ where: { tenant_id: { in: [tenantId, vizinhoId] } } })
  await prisma.tenants.deleteMany({ where: { id: { in: [tenantId, vizinhoId] } } })
  await api.encerrar()
})

describe('a planilha entra pelo funil da empresa', () => {
  it('o admin importa, e o lead nasce na empresa da SESSAO', async () => {
    const r = await api.post('/api/leads/importar', {
      // `tenant_id` no corpo nao e campo desta rota. Vai aqui de proposito:
      // se um dia ela passar a ler, este teste e quem acusa.
      tenant_id: Number(vizinhoId),
      linhas: [
        { nome: 'Carlos Imoveis', telefone: '(43) 99100-1010', cidade: 'Londrina', estado: 'PR' },
        { nome: 'Padaria Aurora', telefone: '4331112222', estagio: 'qualificado' },
      ],
    }, { token: tokenAdmin })

    expect(r.status).toBe(200)
    expect(r.json.data).toMatchObject({ imported: 2, skipped: 0, errors: 0 })

    const meus = await leadsDa(tenantId)
    expect(meus).toHaveLength(2)
    expect(await leadsDa(vizinhoId)).toHaveLength(0)
    expect(meus.map((l) => l.nome)).toEqual(['CARLOS IMOVEIS', 'PADARIA AURORA'])
  })

  it('o vendedor importa e os leads ficam no NOME DELE', async () => {
    const r = await api.post('/api/leads/importar', {
      linhas: [
        { nome: 'Oficina do Ze', telefone: '43991112233' },
        { nome: 'Transportes Uniao', telefone: '43991112244' },
      ],
    }, { token: tokenVendedor })

    expect(r.status).toBe(200)
    expect(r.json.data.imported).toBe(2)

    const meus = await leadsDa(tenantId)
    // Sem isto o vendedor abre o funil depois de importar e ve a tela vazia:
    // `escopoDoVendedor` filtra por `vendedor_id`, e lead sem dono nao e dele.
    expect(meus.every((l) => l.vendedor_id === vendedorId)).toBe(true)
  })

  it('o vendedor nao importa no nome de outro vendedor', async () => {
    const r = await api.post('/api/leads/importar', {
      // A coluna existe na planilha e e aceita para admin/supervisor. Para o
      // vendedor ela e SOBRESCRITA: quem edita o arquivo decidiria a carteira.
      linhas: [{ nome: 'Lead Alheio', telefone: '43991119999', vendedor_email: outroVendedorEmail }],
    }, { token: tokenVendedor })

    expect(r.status).toBe(200)
    const [lead] = await leadsDa(tenantId)
    expect(lead?.vendedor_id).toBe(vendedorId)
  })

  it('o admin ainda pode atribuir a planilha a um vendedor por e-mail', async () => {
    const r = await api.post('/api/leads/importar', {
      linhas: [{ nome: 'Lead Atribuido', telefone: '43991118888', vendedor_email: outroVendedorEmail }],
    }, { token: tokenAdmin })

    expect(r.status).toBe(200)
    expect(r.json.data.imported).toBe(1)
    const [lead] = await leadsDa(tenantId)
    expect(lead?.vendedor_id).not.toBe(null)
    expect(lead?.vendedor_id).not.toBe(vendedorId)
  })

  it('a linha pulada diz POR QUE foi pulada, com o numero dela', async () => {
    // "3 pulados" numa planilha de 300 contatos nao diz QUAIS, e sobra
    // conferir os 300 na mao. O caso que mais confunde e o contato que ja
    // estava no funil com OUTRO NOME e o mesmo telefone — sem o motivo, isso
    // parece defeito da importacao.
    await api.post('/api/leads/importar', {
      linhas: [{ nome: 'Primeiro Contato', telefone: '43991117777' }],
    }, { token: tokenAdmin })

    const r = await api.post('/api/leads/importar', {
      linhas: [
        { nome: 'Outro Nome Mesmo Telefone', telefone: '(43) 99111-7777' },
        { nome: '', telefone: '43991116666' },
      ],
    }, { token: tokenAdmin })

    expect(r.status).toBe(200)
    expect(r.json.data).toMatchObject({ imported: 0, skipped: 2 })
    const motivos = r.json.data.skippedDetails as Array<{ line: number; message: string }>
    expect(motivos).toHaveLength(2)
    expect(motivos[0]).toMatchObject({ line: 2 })
    expect(motivos[0]?.message).toContain('43991117777')
    expect(motivos[1]).toMatchObject({ line: 3 })
    expect(motivos[1]?.message).toContain('Sem nome')
  })

  it('planilha sem linha nenhuma recusa com 422', async () => {
    const r = await api.post('/api/leads/importar', { linhas: [] }, { token: tokenAdmin })
    expect(r.status).toBe(422)
    expect(await leadsDa(tenantId)).toHaveLength(0)
  })

  it('planilha grande demais recusa ANTES de gravar a primeira linha', async () => {
    // Recusar no meio deixaria metade dos contatos dentro e o relatorio de
    // importacao sem numero de linha para a outra metade.
    const linhas = Array.from({ length: 2001 }, (_, i) => ({
      nome: `Lead ${i}`, telefone: `4399${String(i).padStart(7, '0')}`,
    }))
    const r = await api.post('/api/leads/importar', { linhas }, { token: tokenAdmin })
    expect(r.status).toBe(422)
    expect(await leadsDa(tenantId)).toHaveLength(0)
  })
})
