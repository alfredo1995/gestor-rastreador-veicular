import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'
import { hojeComoDia } from '../../core/dates.js'

/**
 * A REGUA REGISTRA O QUE MANDOU — e so o que MANDOU.
 *
 * ─── Por que isto passou a existir em 18/09/2026 ─────────────────────
 *
 * `notifications` tinha ZERO linhas em producao e a tela de Notificacoes nunca
 * teve o que mostrar. Os quatro desencontros de campo dela foram corrigidos em
 * 25/08 e ela continuou vazia, porque o que faltava nao era a tela: era alguem
 * CRIAR a linha. A regua e quem fala com o cliente por conta propria, entao e
 * dela que o registro sai.
 *
 * ─── A metade que mais importa e a negativa ──────────────────────────
 *
 * Registrar "sem integracao" ou "falha de envio" como notificacao enviada
 * faria a tela mentir na direcao mais cara que existe neste sistema: dizendo
 * que o cliente FOI avisado quando ele nao foi. Quem abre a tela para decidir
 * se liga para o inadimplente tomaria a decisao errada com a tela "certa".
 *
 * Por isso os dois lados sao afirmados aqui: o passo que despachou grava, e o
 * passo que nao tinha como despachar nao grava. E a simulacao (`dry_run`)
 * tambem nao grava — ela existe para ver o que ACONTECERIA.
 */

const MARCA = 'TESTE_NOTIFICACAO_REGUA'

let api: ApiDeTeste
let tenantId: bigint
let clienteId: bigint
let regraId: bigint
let integracaoId: bigint | null = null
const faturas: bigint[] = []

async function criarFatura(vencimento: Date): Promise<bigint> {
  const f = await prisma.invoices.create({
    data: {
      tenant_id: tenantId, client_id: clienteId, valor: 123.45,
      status: 'pendente', vencimento,
      // Sem "como pagar" a regua para antes do passo — ver `temComoPagar`.
      linha_digitavel: MARCA + '-LINHA',
      created_at: vencimento, updated_at: vencimento,
    },
    select: { id: true },
  })
  faturas.push(f.id)
  return f.id
}

/** Executa a regua DE VERDADE (nao simulacao) e devolve o que ela fez. */
async function rodarDeVerdade() {
  const r = await api.post('/api/dunning/run', { dry_run: false })
  expect(r.status, r.texto).toBe(200)
  return r
}

async function notificacoesDoCliente() {
  return prisma.notifications.findMany({
    where: { tenant_id: tenantId, client_id: clienteId },
    orderBy: { id: 'desc' },
  })
}

async function limparNotificacoes() {
  await prisma.notifications.deleteMany({ where: { tenant_id: tenantId, client_id: clienteId } })
}

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantId = BigInt(await tenantDeTeste())

  // Um cliente COM telefone: sem numero, `acaoWhatsApp` nao despacha e o teste
  // mediria a guarda errada.
  const cliente = await prisma.clients.findFirst({
    where: { tenant_id: tenantId, OR: [{ telefone: { not: null } }, { whatsapp: { not: null } }] },
    select: { id: true },
  })
  if (!cliente) throw new Error('sem cliente com telefone no tenant — rode o seed de demonstracao')
  clienteId = cliente.id

  const regra = await prisma.dunning_rules.create({
    data: {
      tenant_id: tenantId, nome: MARCA, descricao: 'regra criada por teste',
      ativo: 1, is_default: 0, created_at: new Date(), updated_at: new Date(),
    },
    select: { id: true },
  })
  regraId = regra.id

  await prisma.dunning_steps.create({
    data: {
      tenant_id: tenantId, dunning_rule_id: regraId, ordem: 900,
      dias_offset: 0, canal: 'whatsapp', acao: 'notificar',
      assunto: null, mensagem: MARCA + ' · sua fatura de {valor} vence hoje: {link}',
      ativo: 1, created_at: new Date(), updated_at: new Date(),
    },
  })
})

afterAll(async () => {
  await limparNotificacoes()
  if (faturas.length) {
    await prisma.dunning_executions.deleteMany({ where: { invoice_id: { in: faturas } } })
    await prisma.whatsapp_queue.deleteMany({ where: { invoice_id: { in: faturas } } })
    await prisma.invoices.deleteMany({ where: { id: { in: faturas } } })
  }
  await prisma.dunning_steps.deleteMany({ where: { dunning_rule_id: regraId } })
  await prisma.dunning_rules.delete({ where: { id: regraId } }).catch(() => {})
  if (integracaoId !== null) {
    await prisma.tenant_integrations.delete({ where: { id: integracaoId } }).catch(() => {})
  }
  await api.encerrar()
})

describe('a regua registra a notificacao enviada', () => {
  it('SEM integracao de WhatsApp, nao inventa notificacao', async () => {
    // Estado de partida: a empresa de teste nao tem integracao de whatsapp
    // ativa. O passo roda, o resultado e `sem_integracao_whatsapp`, e e
    // exatamente aqui que a tela mentiria se registrasse mesmo assim.
    await limparNotificacoes()
    await criarFatura(hojeComoDia())

    await rodarDeVerdade()

    const linhas = await notificacoesDoCliente()
    expect(
      linhas.length,
      'registrou notificacao sem ter como enviar: a tela diria que o cliente foi avisado'
    ).toBe(0)
  })

  it('COM integracao, o despacho vira linha na tela de Notificacoes', async () => {
    await limparNotificacoes()

    const integracao = await prisma.tenant_integrations.create({
      data: {
        tenant_id: tenantId, tipo: 'whatsapp', status: 'ativo',
        url: 'http://127.0.0.1:9/naovaisair', token: MARCA + '-TOKEN',
        created_at: new Date(), updated_at: new Date(),
      },
      select: { id: true },
    })
    integracaoId = integracao.id

    await criarFatura(hojeComoDia())
    await rodarDeVerdade()

    const linhas = await notificacoesDoCliente()
    expect(linhas.length, 'despachou e nao registrou — a tela continua vazia').toBeGreaterThanOrEqual(1)

    const n = linhas[0]!
    expect(n.canal, 'o dashboard filtra por canal').toBe('whatsapp')
    expect(n.tipo).toBe('cobranca')
    // `enviado` conta como NAO LIDA na tela; `lido` e o que o botao grava.
    expect(n.status).toBe('enviado')
    expect(String(n.mensagem ?? ''), 'a mensagem gravada nao e a que foi enviada').toContain(MARCA)
    expect(n.destinatario, 'sem destinatario nao da para conferir quem recebeu').toBeTruthy()
  })

  /**
   * A SIMULACAO NAO PODE DEIXAR RASTRO.
   *
   * `dry_run` existe para o operador ver o que a regua FARIA antes de deixa-la
   * agir. Se ela registrasse notificacao, simular viraria avisar — e a tela
   * mostraria mensagens que nunca sairam.
   */
  it('a simulacao nao registra nada', async () => {
    await limparNotificacoes()
    await criarFatura(hojeComoDia())

    const r = await api.post('/api/dunning/run', { dry_run: true })
    expect(r.status, r.texto).toBe(200)

    const linhas = await notificacoesDoCliente()
    expect(linhas.length, 'a simulacao gravou notificacao — simular virou avisar').toBe(0)
  })
})
