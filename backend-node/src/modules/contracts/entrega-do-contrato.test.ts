import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { criarTenantVizinho, removerTenantVizinho, type TenantVizinho } from '../../test-support/dois-tenants.js'
import { prisma } from '../../config/database.js'
import { FAIXA_CONTRATOS } from '../../test-support/enderecos-de-teste.js'
import { textoDoAviso } from './entrega-do-contrato.js'

/**
 * Entrega do contrato — o envio automatico e o aviso da assinatura.
 *
 * ─── O que estas guardas impedem ──────────────────────────────────────
 *
 * As duas pontas automatizadas em 24/09/2026 falham do mesmo jeito perigoso:
 * **com cara de sucesso**. Um botao que responde "enviado" sem ter enfileirado
 * nada, ou uma assinatura que nao avisa ninguem, nao produzem erro em lugar
 * nenhum — produzem um cliente que nunca recebeu o contrato e uma empresa que
 * so descobre dias depois. Por isso cada caso aqui confere o EFEITO no banco,
 * e nao o texto da resposta.
 *
 * Os casos passam pela ROTA, e nao pela funcao: e a rota que tem o 404 de
 * outra empresa e o 422 de "nao ha por onde enviar", e testar a funcao direto
 * deixaria a porta sem guarda.
 *
 * Nao ha SMTP no ambiente de teste — e isso e util aqui: o canal de e-mail
 * falha de verdade, e o caso do WhatsApp prova que um canal caido nao leva o
 * outro junto, que era o motivo de separar os desfechos.
 */

let api: ApiDeTeste
let tenantA: bigint
let vizinho: TenantVizinho
let templateId: number
let clienteA: bigint

const MARCA = 'ENTREGA_TESTE'

async function limparRateLimitPublico() {
  await prisma.rate_limits.deleteMany({ where: { action: 'pub_contrato' } })
}

async function gerarContrato(): Promise<{ id: bigint; token: string }> {
  const r = await api.post(`/api/contracts/${templateId}/generate`, { client_id: Number(clienteA) })
  expect(r.status, `generate devolveu ${r.status}`).toBe(200)
  const id = BigInt(r.json.data.contract_id ?? r.json.data.id)
  const c = await prisma.contracts.findUnique({ where: { id }, select: { token: true } })
  return { id, token: c!.token }
}

/** Deixa o cliente com o contato que o caso precisa, e so ele. */
async function contatoDoCliente(dados: { whatsapp?: string | null; telefone?: string | null; email?: string | null }) {
  await prisma.clients.update({
    where: { id: clienteA },
    data: {
      whatsapp: dados.whatsapp ?? null,
      telefone: dados.telefone ?? null,
      email: dados.email ?? null,
      updated_at: new Date(),
    },
  })
}

/**
 * So as mensagens DESTE cliente. `whatsapp_queue` nao tem coluna de cliente —
 * so `numero` e `cliente_nome` —, entao o nome e o recorte disponivel. Apagar
 * por empresa levaria junto o que outros arquivos enfileiraram.
 */
async function limparFila() {
  await prisma.whatsapp_queue.deleteMany({
    where: { tenant_id: tenantA, cliente_nome: NOME_DO_CLIENTE },
  })
}

function daFila() {
  return { tenant_id: tenantA, cliente_nome: NOME_DO_CLIENTE }
}

/**
 * ESTE ARQUIVO CRIA O PROPRIO CLIENTE. NAO USE O DA EMPRESA.
 *
 * A primeira versao pegava `clients.findFirst(tenant_id)` — o mesmo cliente que
 * os outros arquivos usam — e mexia no contato dele, inclusive deixando-o SEM
 * telefone no ultimo caso. O custo apareceu longe: `parametros-em-uso` abria
 * uma ordem de servico, o aviso de abertura nao tinha numero para onde ir, e
 * falhava com "a mensagem de abertura precisa existir na fila". Modulo
 * diferente, mensagem que nao menciona contrato nenhum.
 *
 * Restaurar no `afterAll` nao resolve de verdade: o estado quebrado ja fica
 * GRAVADO no banco de teste entre rodadas, e a rodada seguinte captura o valor
 * corrompido como se fosse o original. A correcao que funciona e nao tocar em
 * dado compartilhado.
 */
const NOME_DO_CLIENTE = 'CLIENTE ENTREGA_TESTE'

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantA = BigInt(await tenantDeTeste())
  vizinho = await criarTenantVizinho()

  const cli = await prisma.clients.create({
    data: {
      tenant_id: tenantA,
      nome: NOME_DO_CLIENTE,
      status: 'ativo',
      whatsapp: '11988887777',
      telefone: '1133334444',
      email: 'cliente@entrega-teste.local',
      created_at: new Date(),
      updated_at: new Date(),
    },
  })
  clienteA = cli.id

  const t = await prisma.contract_templates.create({
    data: {
      tenant_id: tenantA,
      nome: MARCA,
      conteudo: 'Contrato de {cliente_nome}.',
      created_at: new Date(),
      updated_at: new Date(),
    },
  })
  templateId = Number(t.id)
})

afterAll(async () => {
  await limparFila()
  await prisma.notifications.deleteMany({ where: { tenant_id: tenantA, client_id: clienteA } })
  // Ordem que respeita as chaves: as ordens de servico nascem da assinatura
  // (`abrirOsPelaAssinatura`) e apontam para o cliente, entao saem antes dele.
  await prisma.service_orders.deleteMany({ where: { tenant_id: tenantA, client_id: clienteA } })
  await prisma.contracts.deleteMany({ where: { tenant_id: tenantA, client_id: clienteA } })
  await prisma.contract_templates.deleteMany({ where: { tenant_id: tenantA, nome: MARCA } })
  await prisma.clients.deleteMany({ where: { tenant_id: tenantA, nome: NOME_DO_CLIENTE } })
  await removerTenantVizinho(vizinho)
})

describe('a frase do aviso nao se repete', () => {
  /**
   * O defeito medido em producao em 24/09/2026, no contrato #6: o aviso dizia
   * "CLIENTE X assinou o contrato #6 em nome de CLIENTE X". O caso comum e
   * justamente esse — a pagina publica ja chega com o nome do cadastro
   * preenchido, entao quase sempre os dois nomes sao iguais.
   */
  it('mesmo nome: nao diz "em nome de"', () => {
    const t = textoDoAviso('CLIENTE DEMONSTRACAO', '#6', 'CLIENTE DEMONSTRACAO')
    expect(t).toBe('CLIENTE DEMONSTRACAO assinou o contrato #6. A ordem de instalacao foi aberta.')
  })

  it('nome diferente: diz quem assinou — e essa e a informacao que importa', () => {
    const t = textoDoAviso('TRANSPORTADORA XYZ', '#7', 'Maria Souza')
    expect(t).toContain('por Maria Souza')
  })

  /**
   * Quem assina DIGITA o nome a mao. Sem normalizar, "Joao da Silva" e
   * "JOAO DA SILVA " seriam pessoas diferentes e a frase voltaria a se
   * repetir — o mesmo defeito, so que disfarcado de caso legitimo.
   */
  it('caixa, acento e espaco sobrando nao criam uma segunda pessoa', () => {
    expect(textoDoAviso('João da Silva', '#8', '  JOAO  DA SILVA ')).not.toContain('por ')
  })
})

describe('envio automatico do link', () => {
  it('usa o cadastro: sem telefone digitado, o WhatsApp sai mesmo assim', async () => {
    await contatoDoCliente({ whatsapp: '11988887777' })
    await limparFila()
    const { id } = await gerarContrato()

    // Corpo VAZIO de proposito: e o caso do botao, e o motivo de ele existir.
    const r = await api.post(`/api/contracts/${id}/enviar`, {})
    expect(r.status, r.texto).toBe(200)
    expect(r.json.data.whatsapp.ok).toBe(true)

    const fila = await prisma.whatsapp_queue.findMany({ where: daFila() })
    expect(fila.length, 'respondeu sucesso sem enfileirar nada').toBe(1)
    expect(fila[0]!.numero).toBe('11988887777')
  })

  it('o destino volta MASCARADO — a tela confirma sem repetir o cadastro', async () => {
    await contatoDoCliente({ whatsapp: '11988887777', email: 'cliente@exemplo.com' })
    await limparFila()
    const { id } = await gerarContrato()

    const r = await api.post(`/api/contracts/${id}/enviar`, {})
    expect(r.status).toBe(200)
    expect(r.json.data.destinos.whatsapp).not.toContain('88887777')
    expect(r.json.data.destinos.email).not.toContain('cliente@')
    expect(r.json.data.destinos.email).toContain('@exemplo.com')
  })

  it('e-mail sem SMTP nao derruba o WhatsApp', async () => {
    await contatoDoCliente({ whatsapp: '11988887777', email: 'cliente@exemplo.com' })
    await limparFila()
    const { id } = await gerarContrato()

    const r = await api.post(`/api/contracts/${id}/enviar`, {})
    expect(r.status, 'um canal caido derrubou a requisicao inteira').toBe(200)
    expect(r.json.data.whatsapp.ok, 'o WhatsApp deixou de sair por causa do e-mail').toBe(true)
    expect(r.json.data.email.ok).toBe(false)

    const fila = await prisma.whatsapp_queue.count({ where: daFila() })
    expect(fila).toBe(1)
  })

  it('cliente sem contato nenhum: 422, e NADA foi enfileirado', async () => {
    await contatoDoCliente({})
    await limparFila()
    const { id } = await gerarContrato()

    const r = await api.post(`/api/contracts/${id}/enviar`, {})
    expect(r.status, 'disse que enviou um contrato sem ter para onde').toBe(422)

    const fila = await prisma.whatsapp_queue.count({ where: daFila() })
    expect(fila, 'enfileirou mesmo devolvendo erro').toBe(0)
  })

  it('numero curto nao vira linha na fila', async () => {
    await contatoDoCliente({ whatsapp: '9999' })
    await limparFila()
    const { id } = await gerarContrato()

    const r = await api.post(`/api/contracts/${id}/enviar`, {})
    expect(r.status, 'aceitou um numero que nao e telefone').toBe(422)
    expect(await prisma.whatsapp_queue.count({ where: daFila() })).toBe(0)
  })

  it('contrato de outra empresa nao e enviado', async () => {
    await contatoDoCliente({ whatsapp: '11988887777' })
    const alheio = await prisma.contracts.create({
      data: {
        tenant_id: vizinho.tenantId,
        template_id: BigInt(templateId),
        // O cliente tem de ser DO VIZINHO: com `client_id` do tenant A o caso
        // passaria pelo motivo errado, e `contracts.client_id` e NOT NULL.
        client_id: vizinho.recursos.clients!,
        token: `alheio-${Date.now()}`,
        conteudo: 'contrato de outra empresa',
        status: 'pendente',
        created_at: new Date(),
        updated_at: new Date(),
      },
    })

    const r = await api.post(`/api/contracts/${alheio.id}/enviar`, {})
    expect(r.status, 'enviou contrato de outra empresa').toBe(404)

    await prisma.contracts.delete({ where: { id: alheio.id } })
  })
})

describe('recebimento automatico apos a assinatura', () => {
  it('a empresa e avisada no painel, e a via do cliente entra na fila', async () => {
    await contatoDoCliente({ whatsapp: '11988887777' })
    await limparFila()
    await prisma.notifications.deleteMany({ where: { tenant_id: tenantA, client_id: clienteA, tipo: 'sistema' } })

    const { id, token } = await gerarContrato()
    await limparRateLimitPublico()

    const assinou = await api.post(
      `/api/contracts/sign/${token}`,
      { nome: 'Fulano de Tal', cpf: '123.456.789-00' },
      { token: null, ip: `${FAIXA_CONTRATOS}.77` }
    )
    expect(assinou.status, assinou.texto).toBe(200)

    const avisos = await prisma.notifications.findMany({
      where: { tenant_id: tenantA, client_id: clienteA, tipo: 'sistema' },
    })
    expect(avisos.length, 'assinou e a empresa nao foi avisada').toBe(1)
    expect(avisos[0]!.assunto).toContain(String(id))

    const fila = await prisma.whatsapp_queue.findMany({ where: daFila() })
    expect(fila.length, 'o cliente assinou e nao recebeu a via dele').toBe(1)
    expect(fila[0]!.texto ?? '').toContain(token)
  })

  it('cliente sem WhatsApp ainda assina, e a empresa ainda e avisada', async () => {
    await contatoDoCliente({})
    await limparFila()
    await prisma.notifications.deleteMany({ where: { tenant_id: tenantA, client_id: clienteA, tipo: 'sistema' } })

    const { token } = await gerarContrato()
    await limparRateLimitPublico()

    const assinou = await api.post(
      `/api/contracts/sign/${token}`,
      { nome: 'Fulano de Tal', cpf: '123.456.789-00' },
      { token: null, ip: `${FAIXA_CONTRATOS}.78` }
    )
    // A assinatura e o ato juridico: falta de canal de aviso nao pode
    // atrapalha-la. Este caso existe porque o contrario seria invisivel —
    // um 500 aqui viraria "nao consegui assinar" para o cliente final.
    expect(assinou.status, 'a falta de contato do cliente quebrou a assinatura').toBe(200)

    const avisos = await prisma.notifications.count({ where: { tenant_id: tenantA, client_id: clienteA, tipo: 'sistema' } })
    expect(avisos).toBe(1)
    expect(await prisma.whatsapp_queue.count({ where: daFila() })).toBe(0)
  })
})
