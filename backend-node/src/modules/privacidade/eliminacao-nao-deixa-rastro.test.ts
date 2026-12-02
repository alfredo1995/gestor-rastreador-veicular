import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'
import { variacoesDeNumero } from './privacidade.service.js'

/**
 * A ELIMINACAO LGPD DEIXAVA DADO PESSOAL PARA TRAS (17/09/2026).
 *
 * `cadastroAnonimo` limpava nome, documento, e-mail, telefone e endereco — e
 * esquecia cidade, estado, numero, telefone fixo, contato de emergencia e o
 * `provider_customer_id`, que aponta para um cadastro COM nome e documento do
 * lado do gateway. O proprio catalogo desta pasta ja listava `cidade` como
 * dado pessoal.
 *
 * Pior: a conversa com a pessoa ficava inteira. `whatsapp_queue` e `sms_queue`
 * eram limpas (o que ainda nao saiu), mas `whatsapp_history`, as mensagens de
 * suporte e as anotacoes internas — todas marcadas "segue o cliente" no
 * catalogo — continuavam no banco. E a busca era pelo numero EXATAMENTE como
 * esta no cadastro, com mascara: o historico, que guarda so digitos, nao casava
 * nunca.
 *
 * A empresa respondia ao titular que havia apagado.
 */

const MARCA = 'LGPD_SEM_RASTRO'
const TELEFONE = '(11) 97777-1234'
const SO_DIGITOS = '5511977771234'

let api: ApiDeTeste
let tenant: bigint
let clienteId: bigint
let ticketId: bigint

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenant = BigInt(await tenantDeTeste())
  const agora = new Date()

  const c = await prisma.clients.create({
    data: {
      tenant_id: tenant, nome: `Cliente ${MARCA}`, cpf_cnpj: `777${String(Date.now()).slice(-8)}`,
      telefone: TELEFONE, whatsapp: TELEFONE, status: 'ativo',
      cidade: 'Sao Paulo', estado: 'SP', numero_endereco: '1000',
      telefone_fixo: '(11) 3333-4444', contato_emergencia: 'Irma da titular',
      telefone_emergencia: '(11) 96666-5555', referencia: 'proximo a padaria',
      usuario_plataforma: 'titular.teste', provider_customer_id: 'cus_do_gateway',
      created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  clienteId = c.id

  // O historico guarda o numero como o provedor mandou: so digitos, com o 55.
  await prisma.whatsapp_history.create({
    data: {
      tenant_id: tenant, numero: SO_DIGITOS, mensagem: 'sua fatura de setembro venceu',
      created_at: agora,
    },
  })
  await prisma.client_notes.create({
    data: { tenant_id: tenant, client_id: clienteId, nota: 'cliente reclamou do tecnico', created_at: agora },
  })
  const t = await prisma.support_tickets.create({
    data: {
      tenant_id: tenant, client_id: clienteId, assunto: 'rastreador offline',
      descricao: 'moro na rua tal, numero 1000, pode vir de tarde',
      status: 'aberto', created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  ticketId = t.id
  await prisma.support_messages.create({
    data: { tenant_id: tenant, ticket_id: ticketId, mensagem: 'meu telefone e 11977771234', created_at: agora },
  })
}, 60_000)

afterAll(async () => {
  if (ticketId) {
    await prisma.support_messages.deleteMany({ where: { ticket_id: ticketId } })
    await prisma.support_tickets.deleteMany({ where: { id: ticketId } })
  }
  if (clienteId) {
    await prisma.client_notes.deleteMany({ where: { client_id: clienteId } })
    await prisma.client_status_history.deleteMany({ where: { client_id: clienteId } })
    await prisma.clients.deleteMany({ where: { id: clienteId } })
  }
  await prisma.whatsapp_history.deleteMany({ where: { tenant_id: tenant, numero: SO_DIGITOS } })
  await api.encerrar()
})

describe('as formas do mesmo telefone', () => {
  it('cobre mascara, so digitos, com e sem o 55', () => {
    const v = variacoesDeNumero([TELEFONE])
    expect(v).toContain(TELEFONE)
    expect(v).toContain('11977771234')
    expect(v).toContain(SO_DIGITOS)
  })

  it('ignora vazio e nulo', () => {
    expect(variacoesDeNumero([null, undefined, '  '])).toEqual([])
  })
})

describe('eliminar o titular', () => {
  it('nao deixa dado pessoal no cadastro nem conversa no banco', async () => {
    const r = await api.post(`/api/privacidade/titular/${Number(clienteId)}/eliminar`,
      { motivo: 'pedido do titular por e-mail em 17/09/2026', confirmo_que_e_irreversivel: true })
    expect(r.status, r.texto.slice(0, 300)).toBe(200)

    const c = await prisma.clients.findUniqueOrThrow({ where: { id: clienteId } })
    for (const [campo, valor] of Object.entries({
      cpf_cnpj: c.cpf_cnpj, telefone: c.telefone, whatsapp: c.whatsapp,
      cidade: c.cidade, estado: c.estado, numero_endereco: c.numero_endereco,
      telefone_fixo: c.telefone_fixo, contato_emergencia: c.contato_emergencia,
      telefone_emergencia: c.telefone_emergencia, referencia: c.referencia,
      usuario_plataforma: c.usuario_plataforma, provider_customer_id: c.provider_customer_id,
    })) {
      expect(valor, `${campo} continua identificando a pessoa`).toBeNull()
    }

    // O historico achado pelo numero SO DIGITOS, que a mascara do cadastro
    // nunca casaria.
    expect(await prisma.whatsapp_history.count({ where: { tenant_id: tenant, numero: SO_DIGITOS } })).toBe(0)
    expect(await prisma.client_notes.count({ where: { client_id: clienteId } })).toBe(0)
    expect(await prisma.support_messages.count({ where: { ticket_id: ticketId } })).toBe(0)

    // O chamado FICA — e registro de atendimento prestado —, sem o texto.
    const ticket = await prisma.support_tickets.findUniqueOrThrow({ where: { id: ticketId } })
    expect(ticket.descricao).not.toContain('rua tal')
  })
})
