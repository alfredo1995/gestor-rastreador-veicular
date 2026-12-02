import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { prisma } from '../config/database.js'
import { hojeComoDia, somarDias } from '../core/dates.js'
import { contarCobrancaSemComoPagar, ANTECEDENCIA_SEM_COMO_PAGAR_DIAS } from './vigia.js'

/**
 * O ALARME PARA A COBRANCA QUE NINGUEM CONSEGUE PAGAR.
 *
 * ─── Por que a verificacao precisa existir ───────────────────────────
 *
 * Desde 31/08/2026 a regua RECUSA cobrar fatura sem PIX, boleto ou linha
 * digitavel (`temComoPagar`, em `dunning.worker.ts`). A recusa esta certa e
 * cria um problema novo: **o defeito deixou de chegar ao cliente e passou a
 * nao chegar a ninguem.** A rodada da regua relata menos passos, o que se
 * parece com um dia de pouco movimento.
 *
 * Trocar "o cliente recebe promessa falsa" por "ninguem fica sabendo" nao
 * seria conserto, seria mudanca de esconderijo. E o que esta verificacao
 * impede.
 *
 * ─── O que estes testes travam ───────────────────────────────────────
 *
 * As tres condicoes que fazem o alarme valer alguma coisa, e que sao
 * exatamente as tres que erram sozinhas com o tempo:
 *
 *   1. fatura impagavel ao alcance da regua E acusada;
 *   2. fatura pagavel NAO e acusada (senao o alerta vira ruido e ninguem le);
 *   3. empresa com a regua DESLIGADA nao e acusada — sem regua ninguem sera
 *      cobrado, e nao ha promessa a cumprir.
 */

const MARCA = 'TESTE_VIGIA_SEM_COMO_PAGAR'

let tenantId: bigint
let regraId: bigint
let clienteId: bigint
const faturas: bigint[] = []

/**
 * O passo desta suite e D-3, entao ele dispara no dia em que a fatura ainda
 * tem 3 dias para vencer. Uma fatura que vence daqui a 3 dias e cobrada HOJE;
 * uma que vence daqui a 13 dias sera cobrada daqui a 10.
 *
 * A conta e escrita assim, e nao com numeros soltos, porque foi o que revelou
 * o erro da primeira versao destes testes: eles usavam "vence em 2 dias"
 * imaginando que a regua alcancaria a fatura, quando o passo D-3 dela ja
 * tinha ficado para tras.
 */
const OFFSET_DO_PASSO = -3
const venceQuandoOPassoDisparaEm = (dias: number): number => dias - OFFSET_DO_PASSO

/** Fatura vencendo daqui a `emDias`, com o meio de pagamento informado. */
async function criarFatura(emDias: number, meio: Record<string, string> = {}): Promise<bigint> {
  const f = await prisma.invoices.create({
    data: {
      tenant_id: tenantId, client_id: clienteId, valor: 42,
      status: 'pendente', vencimento: somarDias(hojeComoDia(), emDias),
      created_at: new Date(), updated_at: new Date(),
      ...meio,
    },
  })
  faturas.push(f.id)
  return f.id
}

async function ligarRegua(ligada: boolean): Promise<void> {
  await prisma.dunning_rules.update({
    where: { id: regraId },
    data: { ativo: ligada ? 1 : 0, updated_at: new Date() },
  })
}

beforeAll(async () => {
  // Empresa PROPRIA, e nao a de demonstracao: a verificacao conta o sistema
  // inteiro, entao medir "quantas ha" seria disputar o numero com qualquer
  // outra suite que criasse fatura. O que se mede aqui e a DIFERENCA que cada
  // caso provoca — ver `delta` abaixo.
  const t = await prisma.tenants.create({
    data: {
      empresa_nome: MARCA, status: 'ativo',
      // CNPJ e obrigatorio e unico. Valor reservado a esta suite para duas
      // rodadas simultaneas nao disputarem a mesma linha.
      cnpj: '00000000000199',
      email: 'vigia-sem-como-pagar@teste.local',
      created_at: new Date(), updated_at: new Date(),
    },
  })
  tenantId = t.id

  const c = await prisma.clients.create({
    data: {
      tenant_id: tenantId, nome: MARCA, status: 'ativo',
      created_at: new Date(), updated_at: new Date(),
    },
  })
  clienteId = c.id

  const regra = await prisma.dunning_rules.create({
    data: {
      tenant_id: tenantId, nome: MARCA, descricao: 'regra criada por teste',
      ativo: 1, is_default: 0, created_at: new Date(), updated_at: new Date(),
    },
  })
  regraId = regra.id

  // Um passo D-3, como o primeiro toque da regua padrao.
  await prisma.dunning_steps.create({
    data: {
      tenant_id: tenantId, dunning_rule_id: regraId, ordem: 800,
      dias_offset: OFFSET_DO_PASSO, canal: 'whatsapp', acao: 'notificar',
      assunto: MARCA, mensagem: MARCA + ' {link}',
      ativo: 1, created_at: new Date(), updated_at: new Date(),
    },
  })
})

// A limpeza confere cada id antes de usar: se o `beforeAll` falhar no meio, o
// que vem depois estaria `undefined`, e a enxurrada de erros da limpeza
// esconde o erro DE VERDADE, que e o primeiro.
afterAll(async () => {
  if (faturas.length) await prisma.invoices.deleteMany({ where: { id: { in: faturas } } })
  if (regraId) {
    await prisma.dunning_steps.deleteMany({ where: { dunning_rule_id: regraId } })
    await prisma.dunning_rules.delete({ where: { id: regraId } }).catch(() => {})
  }
  if (clienteId) await prisma.clients.delete({ where: { id: clienteId } }).catch(() => {})
  if (tenantId) await prisma.tenants.delete({ where: { id: tenantId } }).catch(() => {})
})

/** Quanto o contador subiu por causa do que a funcao fez. */
async function delta(acao: () => Promise<unknown>): Promise<number> {
  const antes = await contarCobrancaSemComoPagar()
  await acao()
  return (await contarCobrancaSemComoPagar()) - antes
}

describe('vigia — cobranca sem como pagar', () => {
  it('acusa a fatura impagavel que a regua cobra hoje', async () => {
    expect(await delta(() => criarFatura(venceQuandoOPassoDisparaEm(0)))).toBe(1)
  })

  it('acusa com ANTECEDENCIA, e nao no dia em que a mensagem sairia', async () => {
    // Esta e a razao de a verificacao nao usar a janela da regua. Presa a ela,
    // o alerta chegaria no mesmo dia do disparo — tarde demais para emitir a
    // cobranca que falta, ainda mais com a emissao saindo aos poucos por causa
    // do bloqueio por volume do gateway.
    const daquiAQuaseDezDias = venceQuandoOPassoDisparaEm(ANTECEDENCIA_SEM_COMO_PAGAR_DIAS - 1)
    expect(await delta(() => criarFatura(daquiAQuaseDezDias))).toBe(1)
  })

  it('NAO acusa a fatura que tem como ser paga', async () => {
    // Alarme que dispara para quem esta bem e o que ensina a ignorar os
    // outros onze.
    const hoje = venceQuandoOPassoDisparaEm(0)
    expect(await delta(() => criarFatura(hoje, { linha_digitavel: MARCA + '-LINHA' }))).toBe(0)
    expect(await delta(() => criarFatura(hoje, { provider_id: MARCA + '-PAY' }))).toBe(0)
  })

  it('NAO acusa fatura ainda longe do alcance da regua', async () => {
    // Ela tem semanas para ser emitida pela rodada diaria. Acusa-la todo dia
    // seria alarme sobre trabalho em andamento.
    const bemLonge = venceQuandoOPassoDisparaEm(ANTECEDENCIA_SEM_COMO_PAGAR_DIAS + 30)
    expect(await delta(() => criarFatura(bemLonge))).toBe(0)
  })

  it('NAO acusa fatura cujo passo ja passou', async () => {
    // A regua casa o offset EXATO e nao dispara retroativamente: nenhuma
    // mensagem sairia mais por este passo, entao nao ha promessa a cumprir.
    expect(await delta(() => criarFatura(venceQuandoOPassoDisparaEm(-5)))).toBe(0)
  })

  it('NAO acusa quando a regua da empresa esta desligada', async () => {
    // Mesmo criterio de `bloqueio_travado_pela_metade`: sem regua ativa
    // ninguem sera cobrado, e nao ha promessa a cumprir.
    await ligarRegua(false)
    try {
      expect(await delta(() => criarFatura(venceQuandoOPassoDisparaEm(0)))).toBe(0)
    } finally {
      await ligarRegua(true)
    }
  })

  it('NAO acusa fatura ja paga', async () => {
    expect(await delta(() => criarFatura(venceQuandoOPassoDisparaEm(0), { status: 'pago' }))).toBe(0)
  })
})
