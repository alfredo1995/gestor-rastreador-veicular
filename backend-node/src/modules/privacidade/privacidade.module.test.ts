import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { criarTenantVizinho, removerTenantVizinho, type TenantVizinho } from '../../test-support/dois-tenants.js'
import { prisma } from '../../config/database.js'

/**
 * DIREITOS DO TITULAR — o que precisa dar certo na primeira vez.
 *
 * Eliminacao nao tem desfazer. Se estes testes nao existissem, a primeira
 * execucao de verdade seria a primeira vez que alguem descobriria se a rota
 * apaga o que deve, mantem o que a lei manda manter, e conta o que fez.
 *
 * O caso mais perigoso nao e "nao apagou": e **apagar demais**. Arrastar a
 * fatura junto destroi documento fiscal que nao e do titular apagar.
 */

let api: ApiDeTeste
let tenantA: number
let vizinho: TenantVizinho
let tokenVizinho: string
const criados: bigint[] = []

/**
 * Cada titular precisa de documento e placa PROPRIOS.
 *
 * Ate 27/08/2026 esta funcao usava o mesmo CPF fixo em toda chamada, e a
 * segunda pessoa "completa" nascia com o documento da primeira. Passava porque
 * nada no banco impedia — e era exatamente o defeito que os indices unicos
 * daquele dia fecharam: dois titulares com o mesmo CPF sao, para a LGPD, um
 * problema serio, e este e um teste de LGPD.
 */
let seqTitular = 0

async function criarTitularCompleto(nome: string) {
  const tid = BigInt(tenantA)
  seqTitular++
  const documento = `111.222.${String(300 + seqTitular).padStart(3, '0')}-44`
  const cliente = await prisma.clients.create({
    data: {
      tenant_id: tid, nome, cpf_cnpj: documento, status: 'ativo',
      telefone: '11955554444', whatsapp: '11955554444',
      email: 'titular@teste.local', endereco: 'Rua do Teste, 1', cidade: 'Sao Paulo',
      created_at: new Date(), updated_at: new Date(),
    },
  })
  criados.push(cliente.id)

  const veiculo = await prisma.vehicles.create({
    data: {
      tenant_id: tid, client_id: cliente.id, placa: `TST${String(seqTitular).padStart(4, '0')}`,
      status: 'ativo', created_at: new Date(), updated_at: new Date(),
    } as Record<string, unknown> as never,
  })

  await prisma.last_positions.create({
    data: {
      tenant_id: tid, vehicle_id: veiculo.id,
      latitude: -23.55, longitude: -46.63, endereco: 'Av. Paulista, 1000',
      data_hora: new Date(),
    } as Record<string, unknown> as never,
  })
  await prisma.whatsapp_queue.create({
    data: {
      tenant_id: tid, numero: '11955554444', cliente_nome: nome,
      texto: 'Sua fatura de R$ 100,00 vence amanha.', status: 'pendente',
      created_at: new Date(),
    },
  })
  const fatura = await prisma.invoices.create({
    data: {
      tenant_id: tid, client_id: cliente.id, valor: 100, status: 'pago',
      vencimento: new Date(), created_at: new Date(), updated_at: new Date(),
    } as Record<string, unknown> as never,
  })

  return { cliente, veiculo, fatura, documento }
}

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantA = await tenantDeTeste()
  vizinho = await criarTenantVizinho()
  tokenVizinho = await api.autenticar({ email: vizinho.email, senha: vizinho.senha })
  await api.autenticar()
})

afterAll(async () => {
  for (const id of criados) {
    const veics = await prisma.vehicles.findMany({ where: { client_id: id }, select: { id: true } })
    const ids = veics.map((v) => v.id)
    if (ids.length) {
      await prisma.last_positions.deleteMany({ where: { vehicle_id: { in: ids } } })
      await prisma.position_history.deleteMany({ where: { vehicle_id: { in: ids } } })
      await prisma.vehicles.deleteMany({ where: { id: { in: ids } } })
    }
    await prisma.invoices.deleteMany({ where: { client_id: id } })
    await prisma.nps_responses.deleteMany({ where: { client_id: id } })
    await prisma.client_status_history.deleteMany({ where: { client_id: id } })
    await prisma.clients.deleteMany({ where: { id } })
  }
  await prisma.whatsapp_queue.deleteMany({ where: { numero: '11955554444' } })
  await removerTenantVizinho(vizinho)
  await api.encerrar()
})

describe('o levantamento fica disponivel a quem opera', () => {
  it('lista as tabelas com finalidade e prazo', async () => {
    const r = await api.get('/api/privacidade/catalogo')
    expect(r.status).toBe(200)
    const tabelas = r.json.data.tabelas as Array<Record<string, unknown>>
    expect(tabelas.length).toBeGreaterThan(15)
    expect(tabelas.every((t) => typeof t.finalidade === 'string' && t.finalidade)).toBe(true)
  })

  it('avisa que nao e parecer juridico', async () => {
    // Entregar um levantamento tecnico como se fosse conformidade e a forma
    // mais facil de alguem deixar de procurar quem entende.
    const r = await api.get('/api/privacidade/catalogo')
    expect(String(r.json.data.aviso).toLowerCase()).toContain('juridica')
  })
})

describe('direito de acesso', () => {
  it('reune cadastro, veiculos, faturas e mensagens da pessoa', async () => {
    const { cliente, documento } = await criarTitularCompleto('TITULAR ACESSO TESTE')
    const r = await api.get(`/api/privacidade/titular/${cliente.id}`)
    expect(r.status).toBe(200)
    const d = r.json.data
    expect(d.cadastro.cpf_cnpj).toBe(documento)
    expect(d.veiculos.length).toBe(1)
    expect(d.faturas.length).toBe(1)
    expect(d.mensagens_enviadas.length).toBeGreaterThan(0)
    expect(d.posicoes_guardadas).toBe(1)
  })

  it('a empresa vizinha nao alcanca o titular da primeira', async () => {
    const { cliente } = await criarTitularCompleto('TITULAR ISOLAMENTO TESTE')
    const r = await api.get(`/api/privacidade/titular/${cliente.id}`, { token: tokenVizinho })
    expect(r.status).toBe(404)
  })
})

describe('eliminacao', () => {
  it('exige motivo e confirmacao explicita', async () => {
    const { cliente, documento } = await criarTitularCompleto('TITULAR GUARDA TESTE')

    const semConfirmar = await api.post(`/api/privacidade/titular/${cliente.id}/eliminar`, {
      motivo: 'Pedido do titular por e-mail em 24/08.',
    })
    expect(semConfirmar.status).toBe(422)

    const motivoCurto = await api.post(`/api/privacidade/titular/${cliente.id}/eliminar`, {
      motivo: 'pediu', confirmo_que_e_irreversivel: true,
    })
    expect(motivoCurto.status).toBe(422)

    // Nada pode ter acontecido nas duas recusas.
    const intacto = await prisma.clients.findUnique({ where: { id: cliente.id } })
    expect(intacto!.cpf_cnpj).toBe(documento)
  })

  it('apaga posicao e mensagem, anonimiza o cadastro, e MANTEM a fatura', async () => {
    const { cliente, veiculo, fatura } = await criarTitularCompleto('TITULAR ELIMINACAO TESTE')

    const r = await api.post(`/api/privacidade/titular/${cliente.id}/eliminar`, {
      motivo: 'Pedido do titular recebido pelo encarregado em 24/08/2026.',
      confirmo_que_e_irreversivel: true,
    })
    expect(r.status, r.texto.slice(0, 200)).toBe(200)

    // O que revela a rotina: some.
    expect(await prisma.last_positions.count({ where: { vehicle_id: veiculo.id } })).toBe(0)
    expect(await prisma.whatsapp_queue.count({
      where: { tenant_id: BigInt(tenantA), numero: '11955554444' },
    })).toBe(0)

    // O cadastro: fica, sem identificar.
    const depois = await prisma.clients.findUnique({ where: { id: cliente.id } })
    expect(depois, 'a linha do cliente NAO pode sumir').toBeTruthy()
    expect(depois!.cpf_cnpj).toBeNull()
    expect(depois!.telefone).toBeNull()
    expect(depois!.email).toBeNull()
    expect(depois!.nome).toContain('ELIMINADO')

    // A fatura: intacta. Apagar documento fiscal nao e do titular pedir.
    const notaFiscal = await prisma.invoices.findUnique({ where: { id: fatura.id } })
    expect(notaFiscal, 'a fatura NAO pode ser apagada').toBeTruthy()
    expect(Number(notaFiscal!.valor)).toBe(100)
  })

  it('a resposta conta o que apagou E o que manteve, com o motivo', async () => {
    const { cliente } = await criarTitularCompleto('TITULAR RELATORIO TESTE')
    const r = await api.post(`/api/privacidade/titular/${cliente.id}/eliminar`, {
      motivo: 'Pedido do titular registrado no chamado 1234.',
      confirmo_que_e_irreversivel: true,
    })
    const d = r.json.data
    expect(d.anonimizado).toBe(true)
    expect(Object.keys(d.apagado).length).toBeGreaterThan(0)
    // Prometer eliminacao total e manter a nota fiscal seria pior do que
    // explicar antes.
    expect(d.mantido.length).toBeGreaterThan(0)
    expect(d.mantido.every((m: { motivo: string }) => m.motivo.length > 10)).toBe(true)
    expect(r.json.message).toContain('obrigacao legal')
  })

  it('deixa registrado no historico do cliente quem pediu e por que', async () => {
    const { cliente } = await criarTitularCompleto('TITULAR HISTORICO TESTE')
    await api.post(`/api/privacidade/titular/${cliente.id}/eliminar`, {
      motivo: 'Pedido formal do titular, protocolo ABC-99.',
      confirmo_que_e_irreversivel: true,
    })
    const historico = await prisma.client_status_history.findFirst({
      where: { client_id: cliente.id }, orderBy: { id: 'desc' },
    })
    expect(historico!.motivo).toContain('LGPD')
    expect(historico!.motivo).toContain('ABC-99')
    expect(historico!.user_id).toBeTruthy()
  })
})
