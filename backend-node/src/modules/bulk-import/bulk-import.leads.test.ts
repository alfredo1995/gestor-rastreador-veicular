import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { subirApi, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'
import { encode } from '../../core/jwt.js'

/**
 * Importacao de LEADS por planilha (07/10/2026).
 *
 * Por que existe: ate aqui o funil so aceitava lead digitado um por um, e toda
 * empresa que entra no sistema chega com uma lista pronta — export do WhatsApp
 * Business, do CRM antigo, a planilha do vendedor.
 *
 * O que estes testes travam, e cada um e um jeito de a importacao parecer ter
 * funcionado sem ter funcionado:
 *
 *   - `estagio` e `origem` em portugues ("Em negociação", "Facebook") viram o
 *     codigo do funil; valor inventado RECUSA a linha, porque estagio
 *     desconhecido nao da erro em lugar nenhum e faz o lead desaparecer do
 *     quadro
 *   - `created_at` preenchido: as consultas de `/leads/funnel` filtram por ele,
 *     e nulo tiraria o lead importado de todo o painel do funil
 *   - lead que ja esta no funil e PULADO, inclusive quando o telefone de la
 *     esta com mascara e o da planilha nao
 *   - contato repetido DENTRO da planilha entra uma vez
 *   - responsavel vem por e-mail e so vale dentro da empresa: e-mail de
 *     usuario da empresa vizinha recusa a linha, em vez de gravar um
 *     `vendedor_id` de outra empresa (a coluna nao tem chave estrangeira)
 *   - UF que nao cabe em `varchar(2)` recusa a linha em vez de virar "SA"
 *   - "R$ 1.500,00" vira 1500, e nao 1,5
 *   - coluna fora da whitelist nao entra
 *
 * Duas empresas proprias sao criadas e removidas ao final; nenhum lead de
 * demonstracao e tocado.
 */

const MARCA = 'TESTE_IMPORT_LEADS'

let api: ApiDeTeste
let tokenSuper: string
let tenantId: bigint
let vizinhoId: bigint
let emailDoVendedor: string
let vendedorId: bigint
let emailDoVizinho: string

async function criarEmpresa(ordem: number): Promise<bigint> {
  const sufixo = String(Date.now()).slice(-8)
  const agora = new Date()
  const t = await prisma.tenants.create({
    data: {
      empresa_nome: `${MARCA} ${sufixo}-${ordem}`,
      cnpj: `94.${sufixo.slice(0, 3)}.${sufixo.slice(3, 6)}/000${ordem}-94`,
      email: `import.${sufixo}.${ordem}@leads-teste.local`,
      status: 'ativo', plano: 'basico', created_at: agora, updated_at: agora,
    },
  })
  return t.id
}

async function criarUsuario(tenant: bigint, apelido: string): Promise<{ id: bigint; email: string }> {
  const agora = new Date()
  const email = `${apelido}.${String(Date.now()).slice(-8)}@leads-teste.local`
  const u = await prisma.users.create({
    data: {
      tenant_id: tenant, nome: `${MARCA} ${apelido}`, email,
      // Hash fixo e invalido de proposito: nenhum destes testes faz login.
      senha: '$2a$12$0000000000000000000000000000000000000000000000000000',
      perfil: 'vendedor', status: 'ativo', created_at: agora, updated_at: agora,
    },
  })
  return { id: u.id, email }
}

/** Chama a rota como super_admin, para a empresa de teste. */
function importar(rows: Array<Record<string, unknown>>, tenant = tenantId) {
  return api.post(
    '/api/admin/bulk-import',
    { tenant_id: Number(tenant), entity: 'leads', rows },
    { token: tokenSuper }
  )
}

const leadsDaEmpresa = (tenant = tenantId) =>
  prisma.client_leads.findMany({ where: { tenant_id: tenant }, orderBy: { id: 'asc' } })

beforeAll(async () => {
  api = await subirApi()
  const su = await prisma.users.findFirst({ where: { perfil: 'super_admin' }, select: { id: true } })
  if (!su) throw new Error('sem super_admin no banco — rode o seed')
  tokenSuper = await encode({ sub: Number(su.id), tenant_id: null, perfil: 'super_admin' })

  tenantId = await criarEmpresa(1)
  vizinhoId = await criarEmpresa(2)
  const vendedor = await criarUsuario(tenantId, 'vendedor')
  vendedorId = vendedor.id
  emailDoVendedor = vendedor.email
  emailDoVizinho = (await criarUsuario(vizinhoId, 'vizinho')).email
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

describe('a planilha de contatos entra no funil', () => {
  it('grava o lead com a caixa do painel e o estagio padrao', async () => {
    const r = await importar([
      { nome: 'José da Silva', telefone: '(11) 98888-7777', email: 'Jose@Exemplo.COM', cidade: 'São Paulo', estado: 'SP' },
    ])
    expect(r.status).toBe(200)
    expect(r.json.data).toMatchObject({ imported: 1, skipped: 0, errors: 0 })

    const [lead] = await leadsDaEmpresa()
    expect(lead?.nome).toBe('JOSE DA SILVA')
    expect(lead?.cidade).toBe('SAO PAULO')
    // E-mail em minusculas: duas grafias do mesmo endereco contam como dois contatos.
    expect(lead?.email).toBe('jose@exemplo.com')
    // So digitos: e o que cabe no varchar(20) e o que a comparacao usa.
    expect(lead?.telefone).toBe('11988887777')
    expect(lead?.estagio).toBe('novo')
    expect(lead?.status).toBe('novo')
    expect(lead?.veiculo_quantidade).toBe(1)
    expect(Number(lead?.valor_estimado)).toBe(0)
  })

  it('preenche created_at, senao o lead nao aparece em nenhuma coluna do funil', async () => {
    // `/leads/funnel` filtra `created_at >= mesesAtras(m)`: nulo nunca satisfaz
    // a comparacao, e a importacao de 300 contatos deixaria o painel vazio.
    await importar([{ nome: 'Com Data', telefone: '11911110000' }])
    const [lead] = await leadsDaEmpresa()
    expect(lead?.created_at).toBeInstanceOf(Date)
    expect(lead?.updated_at).toBeInstanceOf(Date)
  })

  it('traduz estagio e origem escritos como gente escreve', async () => {
    await importar([
      { nome: 'Em Negociacao', telefone: '11922220000', estagio: 'Em negociação', origem: 'Facebook' },
      { nome: 'Fechado', telefone: '11933330000', estagio: 'Fechado', origem: 'Indicado' },
      { nome: 'Proposta', telefone: '11944440000', estagio: 'Proposta Enviada', origem: 'Google' },
    ])
    const leads = await leadsDaEmpresa()
    expect(leads.map((l) => l.estagio)).toEqual(['negociacao', 'ganho', 'proposta'])
    expect(leads.map((l) => l.origem)).toEqual(['facebook_ads', 'indicacao', 'google_ads'])
    // `status` sai de `estagio`: relatorio e fechamento filtram por ele.
    expect(leads.map((l) => l.status)).toEqual(['novo', 'convertido', 'novo'])
    // Lead ganho sem data de conversao nunca apareceria no fechamento.
    expect(leads[1]?.data_conversao).toBeInstanceOf(Date)
  })

  it('le valor em real brasileiro sem dividir por mil', async () => {
    // `Number('1.500')` e 1,5 — entra calado e o funil soma mil vezes menos.
    await importar([{ nome: 'Com Valor', telefone: '11955550000', valor_estimado: 'R$ 1.500,00', veiculo_quantidade: '3' }])
    const [lead] = await leadsDaEmpresa()
    expect(Number(lead?.valor_estimado)).toBe(1500)
    expect(lead?.veiculo_quantidade).toBe(3)
  })
})

describe('o que ja esta no funil nao e reescrito', () => {
  it('pula o contato que ja existe, mesmo com mascara diferente', async () => {
    const agora = new Date()
    await prisma.client_leads.create({
      data: {
        tenant_id: tenantId, nome: 'JA TRABALHADO', telefone: '(11) 96666-5555',
        estagio: 'negociacao', status: 'novo', observacao: 'LIGAR DEPOIS DAS 18H',
        created_at: agora, updated_at: agora,
      },
    })

    const r = await importar([{ nome: 'Ja Trabalhado', telefone: '11966665555', estagio: 'Novo', observacao: 'contato frio' }])
    expect(r.json.data).toMatchObject({ imported: 0, skipped: 1, errors: 0 })

    const leads = await leadsDaEmpresa()
    expect(leads).toHaveLength(1)
    // O trabalho do funil fica de pe: nem o estagio nem a anotacao voltam atras.
    expect(leads[0]?.estagio).toBe('negociacao')
    expect(leads[0]?.observacao).toBe('LIGAR DEPOIS DAS 18H')
  })

  it('conta uma vez o contato repetido dentro da propria planilha', async () => {
    const r = await importar([
      { nome: 'Repetido', whatsapp: '11977770000' },
      { nome: 'Repetido De Novo', telefone: '(11) 97777-0000' },
    ])
    expect(r.json.data).toMatchObject({ imported: 1, skipped: 1 })
    expect(await leadsDaEmpresa()).toHaveLength(1)
  })

  it('nao confunde com lead de outra empresa', async () => {
    const agora = new Date()
    await prisma.client_leads.create({
      data: {
        tenant_id: vizinhoId, nome: 'DO VIZINHO', telefone: '11988880000',
        estagio: 'novo', status: 'novo', created_at: agora, updated_at: agora,
      },
    })
    const r = await importar([{ nome: 'Mesmo Telefone', telefone: '11988880000' }])
    expect(r.json.data).toMatchObject({ imported: 1, skipped: 0 })
    expect(await leadsDaEmpresa()).toHaveLength(1)
    expect(await leadsDaEmpresa(vizinhoId)).toHaveLength(1)
  })
})

describe('a linha recusada diz qual e, e nao derruba as outras', () => {
  it('recusa estagio que nao existe no funil', async () => {
    const r = await importar([
      { nome: 'Linha Boa', telefone: '11911112222' },
      { nome: 'Linha Ruim', telefone: '11911113333', estagio: 'Primeiro Contato Frio' },
    ])
    expect(r.json.data.imported).toBe(1)
    expect(r.json.data.errors).toBe(1)
    // Linha 3 = segunda linha de dados (a primeira e o cabecalho).
    expect(r.json.data.errorDetails[0]).toMatchObject({ line: 3 })
    expect(String(r.json.data.errorDetails[0].message)).toContain('Estágio')
    expect(await leadsDaEmpresa()).toHaveLength(1)
  })

  it('recusa UF que nao cabe na coluna, em vez de cortar para "SA"', async () => {
    const r = await importar([{ nome: 'Uf Errada', telefone: '11911114444', estado: 'São Paulo' }])
    expect(r.json.data).toMatchObject({ imported: 0, errors: 1 })
    expect(String(r.json.data.errorDetails[0].message)).toContain('UF')
    expect(await leadsDaEmpresa()).toHaveLength(0)
  })

  it('recusa documento invalido antes de o gateway recusar meses depois', async () => {
    const r = await importar([{ nome: 'Doc Ruim', telefone: '11911115555', cpf_cnpj: '111.111.111-11' }])
    expect(r.json.data).toMatchObject({ imported: 0, errors: 1 })
    expect(String(r.json.data.errorDetails[0].message)).toContain('CPF/CNPJ')
  })
})

describe('o responsavel do lead', () => {
  it('vem por e-mail e aponta para o usuario da empresa', async () => {
    await importar([{ nome: 'Com Dono', telefone: '11922221111', vendedor_email: emailDoVendedor.toUpperCase() }])
    const [lead] = await leadsDaEmpresa()
    expect(lead?.vendedor_id).toBe(vendedorId)
  })

  it('recusa a linha quando o e-mail e de usuario de outra empresa', async () => {
    // `client_leads.vendedor_id` nao tem chave estrangeira: um id de outra
    // empresa entraria calado, e o lead apareceria no ranking de ninguem.
    const r = await importar([{ nome: 'Dono Alheio', telefone: '11922223333', vendedor_email: emailDoVizinho }])
    expect(r.json.data).toMatchObject({ imported: 0, errors: 1 })
    expect(String(r.json.data.errorDetails[0].message)).toContain('não tem login nesta empresa')
    expect(await leadsDaEmpresa()).toHaveLength(0)
  })
})

describe('whitelist de colunas', () => {
  it('ignora coluna que a importacao nao oferece', async () => {
    const r = await importar([
      { nome: 'Sem Motivo', telefone: '11933331111', motivo_perda: 'preco', client_id: '99999', tenant_id: '1' },
    ])
    expect(r.json.data).toMatchObject({ imported: 1, errors: 0 })
    const [lead] = await leadsDaEmpresa()
    expect(lead?.motivo_perda).toBeNull()
    expect(lead?.client_id).toBeNull()
    // A empresa e a escolhida na tela, nunca a que a planilha disser.
    expect(lead?.tenant_id).toBe(tenantId)
  })

  it('recusa entidade desconhecida', async () => {
    const r = await api.post(
      '/api/admin/bulk-import',
      { tenant_id: Number(tenantId), entity: 'leeds', rows: [{ nome: 'x' }] },
      { token: tokenSuper }
    )
    expect(r.status).toBe(422)
  })
})
