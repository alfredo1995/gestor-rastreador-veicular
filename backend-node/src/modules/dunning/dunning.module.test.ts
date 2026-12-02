import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'
import { hojeComoDia, somarDias } from '../../core/dates.js'

/**
 * Regua de cobranca — o modulo mais complexo do sistema (CC 36) e o unico que
 * age sozinho sobre o cliente: envia mensagem, bloqueia veiculo e cancela
 * cadastro. Ate aqui nao tinha nenhum teste.
 *
 * O que estes testes travam:
 *   - o casamento entre dias de atraso e `dias_offset` do passo (foi exatamente
 *     onde o bug de fuso fazia toda etapa disparar um dia antes)
 *   - `dry_run` nao pode escrever nada
 *   - um passo ja executado nao repete
 *   - a janela de busca cobre os offsets configurados
 *
 * Toda a massa criada aqui usa uma regra propria, identificada por nome, e e
 * removida no final. Os dados de demonstracao nao sao tocados.
 */

const MARCA = 'TESTE_AUTOMATIZADO_DUNNING'

let api: ApiDeTeste
let tenantId: bigint
let regraId: bigint
let clienteId: bigint
const passos = new Map<number, bigint>()   // dias_offset -> step id
const faturas = new Map<number, bigint>()  // dias de atraso -> invoice id

/** Cria um passo da regua com o offset pedido. */
async function criarPasso(diasOffset: number, ordem: number): Promise<bigint> {
  const p = await prisma.dunning_steps.create({
    data: {
      tenant_id: tenantId, dunning_rule_id: regraId, ordem,
      dias_offset: diasOffset, canal: 'whatsapp', acao: 'notificar',
      assunto: MARCA, mensagem: `${MARCA} · offset ${diasOffset}`,
      ativo: 1, created_at: new Date(), updated_at: new Date(),
    },
  })
  return p.id
}

/**
 * Cria uma fatura pendente vencendo ha `diasAtraso` dias (negativo = futuro).
 *
 * ─── Por que a fatura nasce COM linha digitavel ──────────────────────
 *
 * Ate 31/08/2026 esta fixture criava fatura sem meio de pagamento nenhum, e os
 * testes passavam porque nada impedia a regua de cobrar uma fatura impagavel.
 * Com a guarda `temComoPagar`, essa fatura passou a ser corretamente RECUSADA —
 * e os seis testes abaixo reprovaram.
 *
 * O que estava errado era a PREPARACAO, e nao a regra: o que estes testes
 * afirmam e casamento de offset, idempotencia e nao repeticao, e nada disso
 * tem a ver com a fatura ser pagavel. A fixture passou a representar uma
 * cobranca de verdade — que e a unica que a regua deve alcancar.
 *
 * A recusa em si tem suite propria: `dunning.sem-como-pagar.test.ts`.
 */
async function criarFatura(diasAtraso: number): Promise<bigint> {
  const venc = somarDias(hojeComoDia(), -diasAtraso)
  // A fatura em ATRASO REAL nasceu quando venceu (ou antes) — nao hoje. Este
  // detalhe da preparacao passou a importar quando a regua deixou de contar o
  // atraso pelo vencimento cru e passou a contar de `max(vencimento, criacao)`
  // (ver dunning.worker.ts): uma fatura vencida ha 7 dias mas CRIADA hoje e
  // retroativa, e de proposito nao casa mais com o passo D+7 — foi assim que a
  // regua disparou o aviso de suspensao em massa em 30/08. O que estes testes
  // afirmam e o casamento de offset para atraso REAL, entao a fixture recua a
  // criacao junto com o vencimento. Correcao da PREPARACAO, nao da regra —
  // como o cabecalho acima ja fez uma vez com temComoPagar. A fatura futura
  // (offset negativo) nasce hoje, que e o correto: ela ainda vai vencer.
  const criadaEm = venc < hojeComoDia() ? venc : new Date()
  const f = await prisma.invoices.create({
    data: {
      tenant_id: tenantId, client_id: clienteId, valor: 123.45,
      status: 'pendente', vencimento: venc,
      linha_digitavel: `${MARCA}-LINHA-DIGITAVEL`,
      created_at: criadaEm, updated_at: criadaEm,
    },
  })
  return f.id
}

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantId = BigInt(await tenantDeTeste())

  const cliente = await prisma.clients.findFirst({
    where: { tenant_id: tenantId }, select: { id: true },
  })
  if (!cliente) throw new Error('sem cliente no tenant — rode o seed de demonstracao')
  clienteId = cliente.id

  const regra = await prisma.dunning_rules.create({
    data: {
      tenant_id: tenantId, nome: MARCA, descricao: 'regra criada por teste',
      ativo: 1, is_default: 0, created_at: new Date(), updated_at: new Date(),
    },
  })
  regraId = regra.id

  // Um passo para cada marco relevante: antes do vencimento, no dia, e depois.
  for (const [i, off] of [-2, 0, 1, 7].entries()) passos.set(off, await criarPasso(off, 100 + i))
  for (const atraso of [-2, 0, 1, 7]) faturas.set(atraso, await criarFatura(atraso))
})

afterAll(async () => {
  const idsFatura = [...faturas.values()]
  if (idsFatura.length) {
    await prisma.dunning_executions.deleteMany({ where: { invoice_id: { in: idsFatura } } })
    await prisma.whatsapp_queue.deleteMany({ where: { invoice_id: { in: idsFatura } } })
    await prisma.invoices.deleteMany({ where: { id: { in: idsFatura } } })
  }
  await prisma.dunning_steps.deleteMany({ where: { dunning_rule_id: regraId } })
  await prisma.dunning_rules.delete({ where: { id: regraId } }).catch(() => {})
  await api.encerrar()
})

/** Executa a regua em simulacao e devolve os passos disparados. */
async function simular(): Promise<Array<{ invoice_id: number; dias_offset: number; step_id: number }>> {
  const r = await api.post('/api/dunning/run', { dry_run: true })
  expect(r.status).toBe(200)
  return r.json.data.detalhes ?? []
}

describe('regua de cobranca — casamento de dias de atraso', () => {
  it('dispara o passo do dia exato do vencimento (offset 0)', async () => {
    const d = await simular()
    const alvo = d.find((x) => x.invoice_id === Number(faturas.get(0)) && x.step_id === Number(passos.get(0)))
    expect(alvo, 'fatura vencendo hoje deveria casar com o passo de offset 0').toBeDefined()
    expect(alvo!.dias_offset).toBe(0)
  })

  it('conta 1 dia de atraso no dia seguinte ao vencimento, nao 2', async () => {
    // REGRESSAO: com o bug de fuso, esta fatura casava com o passo de offset 2
    // e toda a regua andava um dia adiantada.
    const d = await simular()
    const alvo = d.find((x) => x.invoice_id === Number(faturas.get(1)) && x.step_id === Number(passos.get(1)))
    expect(alvo, 'fatura de ontem deveria casar com o passo de offset 1').toBeDefined()
    expect(alvo!.dias_offset).toBe(1)
  })

  it('dispara lembrete antes do vencimento (offset negativo)', async () => {
    const d = await simular()
    const alvo = d.find((x) => x.invoice_id === Number(faturas.get(-2)) && x.step_id === Number(passos.get(-2)))
    expect(alvo, 'fatura que vence em 2 dias deveria casar com o passo de offset -2').toBeDefined()
    expect(alvo!.dias_offset).toBe(-2)
  })

  it('dispara o passo de atraso longo no dia certo', async () => {
    const d = await simular()
    const alvo = d.find((x) => x.invoice_id === Number(faturas.get(7)) && x.step_id === Number(passos.get(7)))
    expect(alvo, 'fatura com 7 dias deveria casar com o passo de offset 7').toBeDefined()
    expect(alvo!.dias_offset).toBe(7)
  })

  it('nao dispara passo de offset que nao corresponde ao atraso', async () => {
    const d = await simular()
    // A fatura de 7 dias nao pode acionar o passo de offset 1, e vice-versa.
    const cruzado = d.find((x) => x.invoice_id === Number(faturas.get(7)) && x.step_id === Number(passos.get(1)))
    expect(cruzado).toBeUndefined()
  })

  it('cada fatura aciona exatamente um passo da regra de teste', async () => {
    const d = await simular()
    const idsPassos = new Set([...passos.values()].map(Number))
    for (const [atraso, fid] of faturas) {
      const doTeste = d.filter((x) => x.invoice_id === Number(fid) && idsPassos.has(x.step_id))
      expect(doTeste.length, `fatura de ${atraso} dia(s)`).toBe(1)
    }
  })
})

describe('regua de cobranca — seguranca da execucao', () => {
  it('dry_run nao grava execucao nem enfileira mensagem', async () => {
    const idsFatura = [...faturas.values()]
    await simular()

    const execucoes = await prisma.dunning_executions.count({ where: { invoice_id: { in: idsFatura } } })
    const fila = await prisma.whatsapp_queue.count({ where: { invoice_id: { in: idsFatura } } })
    expect(execucoes).toBe(0)
    expect(fila).toBe(0)
  })

  it('dry_run e idempotente — rodar duas vezes da o mesmo resultado', async () => {
    const a = await simular()
    const b = await simular()
    const chave = (x: any) => `${x.invoice_id}:${x.step_id}`
    expect(b.map(chave).sort()).toEqual(a.map(chave).sort())
  })

  it('nao repete passo ja executado', async () => {
    const fid = faturas.get(1)!
    const sid = passos.get(1)!

    // Marca como ja executado
    await prisma.dunning_executions.create({
      data: {
        tenant_id: tenantId, invoice_id: fid, dunning_step_id: sid,
        executado_em: new Date(), status: 'sucesso', detalhes: MARCA,
      },
    })

    const d = await simular()
    const repetido = d.find((x) => x.invoice_id === Number(fid) && x.step_id === Number(sid))
    expect(repetido, 'passo ja executado nao deveria disparar de novo').toBeUndefined()

    await prisma.dunning_executions.deleteMany({ where: { invoice_id: fid, dunning_step_id: sid } })
  })

  it('avalia as faturas dentro da janela dos offsets configurados', async () => {
    const r = await api.post('/api/dunning/run', { dry_run: true })
    expect(r.json.data.total_invoices_avaliadas).toBeGreaterThanOrEqual(faturas.size)
  })

  it('exige autenticacao', async () => {
    const r = await api.post('/api/dunning/run', { dry_run: true }, { token: null })
    expect(r.status).toBe(401)
  })
})
