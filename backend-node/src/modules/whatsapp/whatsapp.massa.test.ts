import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { criarTenantVizinho, removerTenantVizinho, type TenantVizinho } from '../../test-support/dois-tenants.js'
import { prisma } from '../../config/database.js'
import { montarTexto, TETO_POR_DISPARO } from './whatsapp.massa.js'

/**
 * DISPARO EM MASSA — o que protege quem aperta o botao.
 *
 * Manda para a base inteira e nao tem desfazer. Mensagem enviada nao volta, e
 * um erro no texto vira 110 clientes lendo o erro. Estes testes cobrem as
 * quatro decisoes que existem por causa disso, e nao o caminho feliz:
 *
 *   1. previa NAO enfileira
 *   2. o mesmo numero recebe UMA vez
 *   3. quem fica de fora aparece, com o motivo
 *   4. a empresa vizinha nao entra no publico
 */

let api: ApiDeTeste
let tenantA: number
let vizinho: TenantVizinho
const criados: bigint[] = []

const TEXTO = 'Ola {cliente_nome}, mensagem de teste do disparo em massa.'

async function limparFila() {
  await prisma.whatsapp_queue.deleteMany({
    where: { tenant_id: BigInt(tenantA), texto: { contains: 'disparo em massa' } },
  })
}

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantA = await tenantDeTeste()
  vizinho = await criarTenantVizinho()
})

afterAll(async () => {
  await limparFila()
  if (criados.length) await prisma.clients.deleteMany({ where: { id: { in: criados } } })
  await removerTenantVizinho(vizinho)
  await api.encerrar()
})

describe('a previa nao manda nada', () => {
  it('sem confirmar, a fila continua do mesmo tamanho', async () => {
    const antes = await prisma.whatsapp_queue.count({ where: { tenant_id: BigInt(tenantA) } })

    const r = await api.post('/api/whatsapp/massa', { mensagem: TEXTO, publico: 'todos' })
    expect(r.status).toBe(200)
    expect(r.json.data.confirmado).toBe(false)
    expect(r.json.data.enfileiradas).toBe(0)
    // "enviado", e nao "enfileirado": desde 26/09/2026 o disparo escolhe o
    // canal (WhatsApp, SMS, e-mail), e so o WhatsApp passa por fila. Quem le a
    // previa precisa saber que NADA saiu por canal nenhum — "nada foi
    // enfileirado" deixaria o e-mail de fora da promessa.
    expect(r.json.message).toContain('Nada foi enviado')

    const depois = await prisma.whatsapp_queue.count({ where: { tenant_id: BigInt(tenantA) } })
    expect(depois).toBe(antes)
  })

  it('a previa mostra como a mensagem vai chegar, com o nome trocado', async () => {
    const r = await api.post('/api/whatsapp/massa', { mensagem: TEXTO, publico: 'todos' })
    const amostra = r.json.data.amostra as Array<{ nome: string; texto: string }>
    expect(amostra.length).toBeGreaterThan(0)
    for (const a of amostra) {
      expect(a.texto).toContain(a.nome)
      expect(a.texto).not.toContain('{cliente_nome}')
    }
  })

  it('a amostra e curta: cem nomes nao ajudam a decidir', async () => {
    const r = await api.post('/api/whatsapp/massa', { mensagem: TEXTO, publico: 'todos' })
    expect(r.json.data.amostra.length).toBeLessThanOrEqual(5)
    expect(r.json.data.destinatarios).toBeGreaterThan(r.json.data.amostra.length)
  })
})

describe('quem fica de fora, e por que', () => {
  it('cliente sem telefone e descartado com o motivo, e nao em silencio', async () => {
    // "87 enviados" sem dizer que 23 ficaram para tras e o numero que engana.
    const mudo = await prisma.clients.create({
      data: {
        tenant_id: BigInt(tenantA), nome: 'CLIENTE SEM TELEFONE MASSA',
        status: 'ativo', telefone: null, whatsapp: null,
        created_at: new Date(), updated_at: new Date(),
      },
    })
    criados.push(mudo.id)

    const r = await api.post('/api/whatsapp/massa', { mensagem: TEXTO, publico: 'ativos' })
    const motivos = r.json.data.motivos_de_descarte as Array<{ nome: string; motivo: string }>
    const meu = motivos.find((m) => m.nome === 'CLIENTE SEM TELEFONE MASSA')
    expect(meu, 'o cliente mudo precisa aparecer na lista de descarte').toBeTruthy()
    expect(meu!.motivo).toContain('sem telefone')
  })

  it('o mesmo numero em dois cadastros recebe UMA vez', async () => {
    // Duas mensagens iguais no mesmo aparelho e como se perde um cliente.
    const numero = '11988887777'
    for (const nome of ['DUPLICADO MASSA A', 'DUPLICADO MASSA B']) {
      const c = await prisma.clients.create({
        data: {
          tenant_id: BigInt(tenantA), nome, status: 'ativo',
          telefone: numero, whatsapp: numero,
          created_at: new Date(), updated_at: new Date(),
        },
      })
      criados.push(c.id)
    }

    const r = await api.post('/api/whatsapp/massa', { mensagem: TEXTO, publico: 'ativos' })
    const amostraCompleta = r.json.data
    const motivos = amostraCompleta.motivos_de_descarte as Array<{ nome: string; motivo: string }>
    expect(motivos.some((m) => m.motivo.includes('repetido'))).toBe(true)
  })

  it('numero incompleto nao vira mensagem', async () => {
    const c = await prisma.clients.create({
      data: {
        tenant_id: BigInt(tenantA), nome: 'NUMERO CURTO MASSA', status: 'ativo',
        telefone: '1234', whatsapp: null,
        created_at: new Date(), updated_at: new Date(),
      },
    })
    criados.push(c.id)

    const r = await api.post('/api/whatsapp/massa', { mensagem: TEXTO, publico: 'ativos' })
    const motivos = r.json.data.motivos_de_descarte as Array<{ nome: string; motivo: string }>
    expect(motivos.find((m) => m.nome === 'NUMERO CURTO MASSA')?.motivo).toContain('incompleto')
  })
})

describe('confirmando, vai para a FILA — e nao para o provedor', () => {
  it('enfileira uma linha por destinatario, com status pendente', async () => {
    await limparFila()
    const r = await api.post('/api/whatsapp/massa', {
      mensagem: TEXTO, publico: 'inadimplentes', confirmar: true,
    })

    if (r.status === 422) {
      // Sem inadimplente na base o disparo e recusado, e isso tambem esta
      // certo: fila vazia nao e sucesso.
      expect(r.json.message).toContain('Nenhum destinatario')
      return
    }

    expect(r.status).toBe(200)
    expect(r.json.data.confirmado).toBe(true)

    const naFila = await prisma.whatsapp_queue.findMany({
      where: { tenant_id: BigInt(tenantA), texto: { contains: 'disparo em massa' } },
    })
    expect(naFila.length).toBe(r.json.data.enfileiradas)
    // `pendente` e o que o worker procura. Gravar 'enviado' aqui faria a
    // mensagem nunca sair e o historico dizer que saiu.
    for (const linha of naFila) {
      expect(linha.status).toBe('pendente')
      expect(linha.enviado_em).toBeNull()
      expect(linha.texto).not.toContain('{cliente_nome}')
    }
  })
})

describe('limites e isolamento', () => {
  it('o publico de uma empresa nao alcanca a outra', async () => {
    const r = await api.post('/api/whatsapp/massa', { mensagem: TEXTO, publico: 'todos' })
    const nomes = (r.json.data.amostra as Array<{ nome: string }>).map((a) => a.nome)
    const doVizinho = await prisma.clients.findMany({
      where: { tenant_id: vizinho.tenantId }, select: { nome: true },
    })
    for (const c of doVizinho) expect(nomes).not.toContain(c.nome)
  })

  it('recusa mensagem curta demais para ser intencional', async () => {
    const r = await api.post('/api/whatsapp/massa', { mensagem: 'oi', publico: 'ativos' })
    expect(r.status).toBe(422)
  })

  it('o teto existe e e menor que a base inteira de um SaaS', () => {
    // Nao e limite tecnico: e o ponto em que "mandei sem querer" vira bloqueio
    // de numero pela operadora.
    expect(TETO_POR_DISPARO).toBeGreaterThan(0)
    expect(TETO_POR_DISPARO).toBeLessThanOrEqual(1000)
  })

  it('a substituicao troca TODAS as ocorrencias do nome', () => {
    expect(montarTexto('{cliente_nome}, ola {cliente_nome}', 'ANA')).toBe('ANA, ola ANA')
  })
})

/**
 * O CANAL (26/09/2026): WhatsApp, SMS e/ou e-mail. Ver comunicacao.massa.ts.
 */
describe('disparo por canal', () => {
  it('e-mail sem assunto e recusado antes de qualquer coisa', async () => {
    const r = await api.post('/api/whatsapp/massa', { mensagem: TEXTO, publico: 'ativos', canais: ['email'] })
    expect(r.status).toBe(422)
  })

  it('a previa traz um bloco por canal, e diz se o canal esta configurado', async () => {
    const r = await api.post('/api/whatsapp/massa', {
      mensagem: TEXTO, publico: 'todos', canais: ['whatsapp', 'sms', 'email'], assunto: 'Aviso de teste',
    })
    expect(r.status, r.texto.slice(0, 200)).toBe(200)
    const canais = r.json.data.canais as Array<{ canal: string; configurado: boolean; destinatarios: number }>
    expect(canais.map((c) => c.canal).sort()).toEqual(['email', 'sms', 'whatsapp'])
    for (const c of canais) expect(typeof c.configurado).toBe('boolean')
    expect(r.json.data.confirmado).toBe(false)
  })

  it('SMS sem configuracao nao confirma: sairia na hora e falharia inteiro', async () => {
    const previa = await api.post('/api/whatsapp/massa', { mensagem: TEXTO, publico: 'todos', canais: ['sms'] })
    const sms = (previa.json.data.canais as Array<{ canal: string; configurado: boolean }>)[0]
    if (sms?.configurado) return // ambiente com SMS configurado: o caso nao se aplica
    const r = await api.post('/api/whatsapp/massa', { mensagem: TEXTO, publico: 'todos', canais: ['sms'], confirmar: true })
    expect(r.status).toBe(422)
    expect(r.json.message).toMatch(/sem configura[çc][ãa]o/)
  })
})
