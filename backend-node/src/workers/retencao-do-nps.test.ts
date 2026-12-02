/**
 * O PRAZO DAS RESPOSTAS DE PESQUISA ERA UMA PROMESSA SEM CODIGO.
 *
 * ─── O que faltava, medido em 30/08/2026 ──────────────────────────────
 *
 * O levantamento da LGPD declara, para `nps_responses`, "24 meses. O
 * comentario e texto livre e pode conter qualquer coisa". Ele diz isso desde
 * que existe — e ate esta data **nenhum codigo apagava uma linha sequer**: nao
 * havia parametro no cadastro da empresa nem descarte no worker.
 *
 * O titular que abrisse a tela de Privacidade leria um prazo que o sistema nao
 * tinha como cumprir. E o mesmo defeito que o historico de WhatsApp teve em
 * 28/08: prazo declarado, dado guardado para sempre.
 *
 * ─── O que NAO foi decidido aqui ──────────────────────────────────────
 *
 * O prazo nasce ZERO, como os outros tres. O catalogo e explicito sobre por
 * que: "escolher prazo por conta propria seria decidir, no lugar do dono do
 * negocio, quanto tempo ele consegue provar o que fez". O que este trabalho
 * entrega e a CAPACIDADE; a decisao continua sendo um ato no cadastro.
 *
 * Por isso o primeiro teste e o do prazo zero: ele afirma que ligar continua
 * sendo escolha de gente.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

const prazos = vi.fn()
vi.mock('../modules/empresa/empresa.parametros.js', () => ({
  parametros: () => prazos(),
}))

const apagados: Record<string, unknown> = {}
function tabelaFalsa(nome: string, quantos = 0) {
  return {
    deleteMany: (arg: unknown) => {
      apagados[nome] = arg
      return Promise.resolve({ count: quantos })
    },
  }
}

vi.mock('../config/database.js', () => ({
  prisma: {
    position_history: tabelaFalsa('position_history'),
    whatsapp_queue: tabelaFalsa('whatsapp_queue'),
    sms_queue: tabelaFalsa('sms_queue'),
    whatsapp_history: tabelaFalsa('whatsapp_history'),
    client_leads: tabelaFalsa('client_leads'),
    nps_responses: tabelaFalsa('nps_responses', 3),
  },
}))

const { aplicarRetencaoDoTenant } = await import('./retencao-de-dados.js')

beforeEach(() => {
  prazos.mockReset()
  for (const k of Object.keys(apagados)) delete apagados[k]
})

describe('descarte das respostas de pesquisa', () => {
  it('prazo ZERO nao apaga — ligar continua sendo decisao de gente', async () => {
    prazos.mockResolvedValue({})

    const r = await aplicarRetencaoDoTenant(2)

    expect(apagados.nps_responses).toBeUndefined()
    expect(r.apagado.nps_responses).toBeUndefined()
  })

  it('com prazo, apaga o que passou dele', async () => {
    prazos.mockResolvedValue({ retencao_nps_dias: 730 })

    const r = await aplicarRetencaoDoTenant(2)

    expect(r.apagado.nps_responses).toBe(3)
    const arg = apagados.nps_responses as { where: { tenant_id: bigint; created_at: { lt: Date } } }
    expect(arg.where.tenant_id).toBe(2n)
    // O corte tem de ficar ~730 dias atras. Sem a conta, um erro de sinal
    // apagaria o que e RECENTE e guardaria o antigo — e nao ha desfazer.
    const diasAtras = (Date.now() - arg.where.created_at.lt.getTime()) / 86_400_000
    expect(diasAtras).toBeGreaterThan(725)
    expect(diasAtras).toBeLessThan(735)
  })

  it('o prazo do NPS nao contamina os outros descartes', async () => {
    // Cada prazo governa a SUA tabela. Um `if` no lugar errado faria ligar o
    // NPS apagar mensagem, ou o contrario — e apagar dado e irreversivel.
    prazos.mockResolvedValue({ retencao_nps_dias: 730 })

    await aplicarRetencaoDoTenant(2)

    expect(apagados.whatsapp_history).toBeUndefined()
    expect(apagados.whatsapp_queue).toBeUndefined()
    expect(apagados.client_leads).toBeUndefined()
    expect(apagados.position_history).toBeUndefined()
  })
})
