import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'
import { hojeComoDia, somarDias } from '../../core/dates.js'

/**
 * A REGUA NAO SALTA PARA O AVISO DE SUSPENSAO.
 *
 * ─── O incidente que isto trava (28-30/08/2026) ──────────────────────
 *
 * Em 28/08 o faturamento emitiu 96 faturas com vencimento 18 dias no PASSADO
 * (decisao do dono de "emitir vencido"). A regua contava o atraso pelo
 * vencimento cru, entao tratou cada uma como atrasada ha 18 dias — e em 30/08
 * o passo D+20, "ultimo aviso antes da suspensao", casou para as 96 de uma vez,
 * como PRIMEIRO e unico contato com clientes que nunca tinham recebido a
 * fatura. Esse disparo em massa de cobranca indevida fez o dono desligar a
 * cobranca inteira.
 *
 * A causa: uma fatura nao pode estar "atrasada" antes de existir. O atraso
 * passou a contar de `max(vencimento, criacao)` — ver `base_regua` no worker.
 *
 * ─── Por que dois casos, e nao um ────────────────────────────────────
 *
 * O caso 1 prova que a fatura RETROATIVA nao salta para a suspensao. Sozinho,
 * ele passaria verde numa regua que simplesmente parou de cobrar todo mundo —
 * a cegueira que este projeto ja pegou varias vezes. O caso 2 e a COLHEITA:
 * uma fatura em atraso REAL (que existe ha 20 dias) tem de continuar recebendo
 * o passo D+20. Ele reprova se a trava virar "nunca dispara passo avancado".
 */

const MARCA = 'TESTE_NAO_SALTA'
const OFFSET_SUSPENSAO = 20

let api: ApiDeTeste
let tenantId: bigint
let regraId: bigint
let clienteId: bigint
let passoInicialId: bigint
let passoSuspensaoId: bigint
const faturas: bigint[] = []

/**
 * Cria fatura COM linha digitavel — senao `temComoPagar` a barra antes de o
 * offset importar, e o teste mediria a guarda errada.
 */
async function criarFatura(vencimento: Date, criadaEm: Date): Promise<bigint> {
  const f = await prisma.invoices.create({
    data: {
      tenant_id: tenantId, client_id: clienteId, valor: 99.9,
      status: 'pendente', vencimento,
      linha_digitavel: MARCA + '-LINHA',
      created_at: criadaEm, updated_at: criadaEm,
    },
  })
  faturas.push(f.id)
  return f.id
}

/** Os step_id que a regua dispararia hoje para a fatura, na simulacao. */
async function passosPara(fid: bigint): Promise<Set<number>> {
  const r = await api.post('/api/dunning/run', { dry_run: true })
  expect(r.status).toBe(200)
  const detalhes: Array<{ invoice_id: number; step_id: number }> = r.json.data.detalhes ?? []
  return new Set(detalhes.filter((x) => x.invoice_id === Number(fid)).map((x) => x.step_id))
}

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantId = BigInt(await tenantDeTeste())

  const cliente = await prisma.clients.findFirst({ where: { tenant_id: tenantId }, select: { id: true } })
  if (!cliente) throw new Error('sem cliente no tenant — rode o seed de demonstracao')
  clienteId = cliente.id

  const regra = await prisma.dunning_rules.create({
    data: {
      tenant_id: tenantId, nome: MARCA, descricao: 'regra criada por teste',
      ativo: 1, is_default: 0, created_at: new Date(), updated_at: new Date(),
    },
  })
  regraId = regra.id

  const inicial = await prisma.dunning_steps.create({
    data: {
      tenant_id: tenantId, dunning_rule_id: regraId, ordem: 800,
      dias_offset: 0, canal: 'whatsapp', acao: 'notificar',
      assunto: MARCA, mensagem: MARCA + ' · sua fatura venceu hoje: {link}',
      ativo: 1, created_at: new Date(), updated_at: new Date(),
    },
  })
  passoInicialId = inicial.id

  const suspensao = await prisma.dunning_steps.create({
    data: {
      tenant_id: tenantId, dunning_rule_id: regraId, ordem: 820,
      dias_offset: OFFSET_SUSPENSAO, canal: 'whatsapp', acao: 'notificar',
      assunto: MARCA, mensagem: MARCA + ' · ULTIMO AVISO antes da suspensao: {link}',
      ativo: 1, created_at: new Date(), updated_at: new Date(),
    },
  })
  passoSuspensaoId = suspensao.id
})

afterAll(async () => {
  if (faturas.length) {
    await prisma.dunning_executions.deleteMany({ where: { invoice_id: { in: faturas } } })
    await prisma.whatsapp_queue.deleteMany({ where: { invoice_id: { in: faturas } } })
    await prisma.invoices.deleteMany({ where: { id: { in: faturas } } })
  }
  await prisma.dunning_steps.deleteMany({ where: { dunning_rule_id: regraId } })
  await prisma.dunning_rules.delete({ where: { id: regraId } }).catch(() => {})
  await api.encerrar()
})

describe('regua — fatura recem-criada com vencimento no passado', () => {
  it('NAO dispara o aviso de suspensao como primeiro contato', async () => {
    // Vencida ha 20 dias, mas CRIADA hoje — o caso exato de 28/08.
    const fid = await criarFatura(somarDias(hojeComoDia(), -OFFSET_SUSPENSAO), new Date())
    const passos = await passosPara(fid)

    expect(
      passos.has(Number(passoSuspensaoId)),
      'a fatura nasceu hoje: o passo D+20 (suspensao) NAO pode ser o primeiro contato'
    ).toBe(false)

    // O outro lado: ela nao fica muda. Como a base e a criacao (hoje), ela
    // esta em D0 e recebe o aviso inicial, na ordem gentil.
    expect(
      passos.has(Number(passoInicialId)),
      'contada da criacao, a fatura esta em D0 e deve receber o aviso inicial'
    ).toBe(true)
  })
})

describe('regua — fatura em atraso REAL (a colheita)', () => {
  it('continua disparando o passo D+20 para quem esta vencido ha 20 dias de verdade', async () => {
    // Vencida ha 20 dias E criada ha 20 dias: o cliente foi avisado ao longo
    // do caminho, e o D+20 e legitimo. Se este reprova, a trava virou
    // "nunca dispara passo avancado" e a regua parou de cobrar de verdade.
    const vinteDiasAtras = somarDias(hojeComoDia(), -OFFSET_SUSPENSAO)
    const fid = await criarFatura(vinteDiasAtras, vinteDiasAtras)
    const passos = await passosPara(fid)

    expect(
      passos.has(Number(passoSuspensaoId)),
      'atraso real de 20 dias deve acionar o passo D+20'
    ).toBe(true)
  })
})
