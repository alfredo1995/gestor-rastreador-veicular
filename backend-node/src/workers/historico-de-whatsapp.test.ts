import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { MARCA } from '../test-support/dois-tenants.js'
import { prisma } from '../config/database.js'
import { processarFilaDoTenant } from './fila-whatsapp.js'
import { CATALOGO } from '../modules/privacidade/dados-pessoais.catalogo.js'
import { aplicarRetencaoDoTenant } from './retencao-de-dados.js'

/**
 * O que a empresa MANDOU tem de ficar registrado.
 *
 * ─── Os tres defeitos que estes testes travam ─────────────────────────
 *
 * Ate 28/08/2026 `whatsapp_history` estava em ZERO em producao, e a leitura
 * facil era "o modulo nunca foi exercitado". Medindo o codigo, o quadro era
 * outro e pior — tres defeitos encadeados:
 *
 * 1. **O worker de saida nunca escrevia no historico.** A tabela era escrita
 *    SO pelo bot, e so com `direcao = 'recebida'`. Nada, em lugar nenhum,
 *    gravava mensagem ENVIADA. Mesmo com a fila rodando meses, a tabela
 *    continuaria em zero para o lado que a empresa fala.
 *
 * 2. **A retencao apagava a FILA e nao o historico.** Como a fila era o unico
 *    registro do que saiu, passada a janela de `retencao_mensagens_dias` nao
 *    sobrava registro NENHUM do que a empresa disse ao cliente. E o historico,
 *    que deveria ser o registro permanente, era guardado para sempre — o
 *    oposto do prazo que o catalogo declara.
 *
 * 3. **O catalogo da LGPD nomeava a coluna errada.** `campos: ['numero',
 *    'texto']`, e o corpo sempre foi para `mensagem`. A coluna `texto` existe
 *    — por isso a guarda que so confere existencia passava — mas e nula em
 *    toda linha: o titular receberia o registro do que lhe foi dito em branco.
 */

let tenantA: bigint
const lixo = { fila: [] as bigint[], historico: [] as bigint[] }

/**
 * Empresa PROPRIA, com integracao apontando para lugar nenhum.
 *
 * O envio e injetado (`opcoes.enviar`), entao o endereco nunca e usado — mas
 * sem uma linha de integracao ATIVA o worker nao reserva nada, de proposito:
 * reservar e falhar consumiria as tentativas de mensagens que nunca chegaram a
 * ser oferecidas ao provedor. Empresa propria, e nao a da semente, para nao
 * ligar WhatsApp num tenant que outras suites usam.
 */
async function criarEmpresaComWhatsApp(): Promise<bigint> {
  const sufixo = String(Date.now()).slice(-8)
  const agora = new Date()
  const t = await prisma.tenants.create({
    data: {
      empresa_nome: `${MARCA} HISTORICO ${sufixo}`,
      cnpj: `96.${sufixo.slice(0, 3)}.${sufixo.slice(3, 6)}/0001-96`,
      email: `historico.${sufixo}@worker-teste.local`,
      status: 'ativo', plano: 'basico', created_at: agora, updated_at: agora,
    },
    select: { id: true },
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

const NUMERO = '5518999990000'
const TEXTO = 'Mensagem de teste do historico de saida.'

/** Envio que sempre da certo, sem tocar em provedor nenhum. */
const enviarOk = async () => ({ ok: true, detalhe: 'aceito pelo provedor falso' })
/** Envio que sempre falha, para provar que fracasso NAO vira historico. */
const enviarFalha = async () => ({ ok: false, detalhe: 'provedor fora do ar' })

async function enfileirar(texto = TEXTO): Promise<bigint> {
  const m = await prisma.whatsapp_queue.create({
    data: {
      tenant_id: tenantA, numero: NUMERO, texto,
      status: 'pendente', tentativas: 0, created_at: new Date(), updated_at: new Date(),
    },
    select: { id: true },
  })
  lixo.fila.push(m.id)
  return m.id
}

async function historicoDoNumero() {
  const linhas = await prisma.whatsapp_history.findMany({
    where: { tenant_id: tenantA, numero: NUMERO },
    orderBy: { id: 'asc' },
  })
  for (const l of linhas) if (!lixo.historico.includes(l.id)) lixo.historico.push(l.id)
  return linhas
}

beforeAll(async () => {
  tenantA = await criarEmpresaComWhatsApp()
})

beforeEach(async () => {
  await prisma.whatsapp_history.deleteMany({ where: { tenant_id: tenantA, numero: NUMERO } })
  await prisma.whatsapp_queue.deleteMany({ where: { tenant_id: tenantA, numero: NUMERO } })
  lixo.fila.length = 0
  lixo.historico.length = 0
})

afterAll(async () => {
  await prisma.whatsapp_history.deleteMany({ where: { tenant_id: tenantA } })
  await prisma.whatsapp_queue.deleteMany({ where: { tenant_id: tenantA } })
  await prisma.tenant_integrations.deleteMany({ where: { tenant_id: tenantA } })
  await prisma.tenant_parametros.deleteMany({ where: { tenant_id: tenantA } })
  await prisma.tenants.delete({ where: { id: tenantA } })
})

describe('a mensagem que sai vira registro', () => {
  it('enviar grava uma linha com direcao "enviada" e o corpo', async () => {
    await enfileirar()

    const r = await processarFilaDoTenant(Number(tenantA), { enviar: enviarOk, dormir: async () => {} })
    expect(r.enviadas, 'a mensagem nao foi enviada').toBe(1)

    const linhas = await historicoDoNumero()
    expect(linhas.length, 'a mensagem saiu e nao virou historico').toBe(1)
    expect(linhas[0]?.direcao).toBe('enviada')
    expect(linhas[0]?.mensagem, 'o corpo nao foi para a coluna que o dossie le').toBe(TEXTO)
    expect(linhas[0]?.status).toBe('enviado')
  })

  /**
   * A fila e apagada pela retencao; o historico e o que sobra. Se o corpo
   * ficasse so na fila, passada a janela ninguem saberia o que foi dito.
   */
  it('o historico guarda o texto, e nao so o numero', async () => {
    await enfileirar('Sua fatura de agosto vence amanha.')
    await processarFilaDoTenant(Number(tenantA), { enviar: enviarOk, dormir: async () => {} })

    const linhas = await historicoDoNumero()
    expect(linhas[0]?.mensagem).toContain('vence amanha')
  })

  it('falha no envio NAO vira registro de envio', async () => {
    await enfileirar()
    const r = await processarFilaDoTenant(Number(tenantA), { enviar: enviarFalha, dormir: async () => {} })

    expect(r.enviadas).toBe(0)
    const linhas = await historicoDoNumero()
    expect(linhas.length, 'registrou como enviada uma mensagem que falhou').toBe(0)
  })

  /**
   * A mensagem JA foi entregue ao provedor quando o historico e gravado.
   * Deixar uma falha ali reverter o envio faria a fila reenviar o que o
   * cliente ja recebeu — duplicada e pior que registro faltando.
   */
  it('a mensagem continua marcada como enviada mesmo com o historico falhando', async () => {
    const id = await enfileirar()
    const original = prisma.whatsapp_history.create.bind(prisma.whatsapp_history)
    ;(prisma.whatsapp_history as any).create = async () => { throw new Error('banco fora') }
    try {
      const r = await processarFilaDoTenant(Number(tenantA), { enviar: enviarOk, dormir: async () => {} })
      expect(r.enviadas, 'a falha do historico derrubou o envio').toBe(1)
    } finally {
        ;(prisma.whatsapp_history as any).create = original
    }

    const linha = await prisma.whatsapp_queue.findUnique({ where: { id }, select: { status: true } })
    expect(linha?.status, 'a mensagem voltou para a fila e seria reenviada').toBe('enviado')
  })
})

describe('o catalogo da LGPD descreve a tabela como ela e', () => {
  it('nomeia a coluna que REALMENTE guarda o corpo', () => {
    const t = CATALOGO.find((x) => x.tabela === 'whatsapp_history')
    expect(t, 'whatsapp_history saiu do catalogo').toBeTruthy()
    expect(
      t?.campos,
      '`texto` existe na tabela mas ninguem a escreve: o dossie sairia em branco'
    ).toContain('mensagem')
    expect(t?.campos).not.toContain('texto')
  })

  it('declara a direcao, que e o que distingue o que a empresa disse do que ouviu', () => {
    const t = CATALOGO.find((x) => x.tabela === 'whatsapp_history')
    expect(t?.campos).toContain('direcao')
  })
})

/** O prazo de retencao de mensagens desta empresa, declarado por caso. */
async function definirPrazo(dias: number): Promise<void> {
  const valores = { retencao_mensagens_dias: dias }
  const existe = await prisma.tenant_parametros.findFirst({
    where: { tenant_id: tenantA, grupo: 'privacidade' }, select: { id: true },
  })
  if (existe) {
    await prisma.tenant_parametros.update({ where: { id: existe.id }, data: { valores, updated_at: new Date() } })
    return
  }
  await prisma.tenant_parametros.create({
    data: { tenant_id: tenantA, grupo: 'privacidade', valores, created_at: new Date(), updated_at: new Date() },
  })
}

describe('a retencao trata o historico como trata a fila', () => {
  /**
   * O defeito mais silencioso dos tres: `retencao-de-dados` apagava
   * `whatsapp_queue` e `sms_queue` sob `retencao_mensagens_dias`, e NAO tocava
   * em `whatsapp_history`.
   *
   * O catalogo da LGPD ja declarava "180 dias, igual a fila" para esta tabela,
   * e o codigo guardava para sempre. Dado pessoal mantido alem do prazo que a
   * propria empresa declara e o oposto do que a declaracao promete a quem a le
   * — e ninguem notaria, porque a tabela estava vazia.
   */
  it('apaga o historico velho junto com a fila velha', async () => {
    await definirPrazo(30)

    const velho = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000)
    const recente = new Date()

    for (const quando of [velho, recente]) {
      await prisma.whatsapp_history.create({
        data: {
          tenant_id: tenantA, numero: NUMERO, direcao: 'enviada',
          mensagem: 'linha de retencao', status: 'enviado', created_at: quando,
        },
      })
    }

    const r = await aplicarRetencaoDoTenant(Number(tenantA))

    expect(r.apagado.whatsapp_history, 'a retencao nao tocou no historico').toBe(1)
    const sobraram = await historicoDoNumero()
    expect(sobraram.length, 'apagou de mais ou de menos').toBe(1)
    expect(sobraram[0]?.created_at?.getTime()).toBeGreaterThan(velho.getTime())
  })

  /** Prazo zero significa "nao apaga" — e vale para o historico tambem. */
  it('prazo zero nao apaga nada', async () => {
    // Declarado de novo, e nao herdado do caso anterior: parametro que vaza
    // entre casos faz o motivo da falha ser outro. Ja aconteceu aqui.
    await definirPrazo(0)
    await prisma.whatsapp_history.create({
      data: {
        tenant_id: tenantA, numero: NUMERO, direcao: 'enviada',
        mensagem: 'nao deve sumir', status: 'enviado',
        created_at: new Date(Date.now() - 900 * 24 * 60 * 60 * 1000),
      },
    })

    const r = await aplicarRetencaoDoTenant(Number(tenantA))

    expect(r.apagado.whatsapp_history ?? 0).toBe(0)
    expect((await historicoDoNumero()).length).toBe(1)
  })
})
