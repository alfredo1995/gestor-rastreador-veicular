import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * O MRR do painel nao pode contar o cliente anual doze vezes.
 *
 * ─── O defeito, e como ele apareceu ───────────────────────────────────
 *
 * `clients.valor_mensal` MENTE no nome quando o cliente e anual: para ele o
 * campo guarda o valor do ANO. Isso e a convencao que a v6.8.18 fixou, junto
 * com a decisao de que cliente anual recebe UMA fatura por ano — e
 * `faturas-recorrentes` fatura exatamente assim.
 *
 * `GET /reports/strategic` somava os dois juntos. Cada cliente anual entrava no
 * MRR **doze vezes**, e no ARR (que e `mrr * 12`) **cento e quarenta e quatro**.
 *
 * Apareceu em 02/09/2026, quando o cadastro do cliente 102 da empresa 2 foi
 * corrigido para `anual` a pedido do dono — justamente para ele NAO ser cobrado
 * doze vezes. A correcao estava certa e o painel passou a anunciar
 * **R$ 30.132,00** de MRR numa empresa cuja receita mensal de verdade e
 * R$ 4.465,33: os R$ 28.000 da prefeitura sao anuais, ou R$ 2.333,33 por mes.
 *
 * ─── Por que o teste mede o DELTA ─────────────────────────────────────
 *
 * O banco de teste ja tem clientes, e o valor absoluto do MRR depende de quem
 * mais esta la — inclusive do que outras suites criam. Medir antes e depois
 * isola a contribuicao destes dois clientes, e o numero afirmado passa a ser o
 * da REGRA, e nao o do estado do banco.
 *
 * ─── Por que pela ROTA ────────────────────────────────────────────────
 *
 * Porque e a rota que o painel abre. Este projeto ja publicou um modulo inteiro
 * que respondia 403 para todo mundo com 17 testes de regra verdes
 * (`reajuste.routes.ts`, v6.8.34): testar a regra nao testa a porta.
 *
 * ─── Por que os dois clientes precisam de PLACA (03/09/2026) ──────────
 *
 * Ate esta data a preparacao criava so os dois cadastros. Isso bastava porque o
 * MRR somava `clients.valor_mensal`, e o campo sozinho ja produzia numero.
 *
 * Com o MRR lendo a placa, cliente sem placa ATIVADA contribui ZERO — e esta
 * certo assim: a fatura tambem nao sai para ele. Sem a montagem, o delta seria
 * 0 e o teste reprovaria sem que a regra do anual tivesse nada de errado.
 *
 * Foi a PREPARACAO que foi corrigida, e nao a regra — como na v6.8.17 e na
 * v6.8.20. Um cliente de verdade que paga mensalidade tem placa no ar; a
 * fixture antiga descrevia um estado que o sistema nao fatura.
 *
 * As placas entram SEM plano de proposito: assim os dois caem no valor do
 * cadastro, que e o caminho onde a periodicidade decide — que e o que este
 * arquivo existe para afirmar.
 */

let api: ApiDeTeste
let tenantId: number
let idMensal: bigint
let idAnual: bigint
const paraApagar = { montagens: [] as bigint[], veiculos: [] as bigint[], rastreadores: [] as bigint[] }

/**
 * Uma placa ativada para o cliente — montagem viva, com data de ativacao no
 * passado. Sem `ativado_em` a placa esta instalada e nao faturada, que e outra
 * coisa (v6.8.14).
 */
async function darUmaPlacaAtivada(clientId: bigint, marca: string, n: number): Promise<void> {
  const agora = new Date()
  const ontem = new Date(agora.getTime() - 86_400_000)

  const v = await prisma.vehicles.create({
    data: {
      tenant_id: BigInt(tenantId), client_id: clientId,
      placa: `MR${n}${marca.slice(-4)}`, status: 'ativo', created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  const d = await prisma.devices.create({
    data: {
      tenant_id: BigInt(tenantId), imei: `9${n}${marca}${marca}`.slice(0, 15),
      status: 'instalado', created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  const m = await prisma.device_assignments.create({
    data: {
      tenant_id: BigInt(tenantId), device_id: d.id, vehicle_id: v.id,
      status: 'ativo', ativado_em: ontem, created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })

  paraApagar.veiculos.push(v.id)
  paraApagar.rastreadores.push(d.id)
  paraApagar.montagens.push(m.id)
}

const VALOR_MENSAL = 100
const VALOR_ANUAL = 1200
/** 100 por mes + 1200 por ano (= 100/mes). O errado seria 100 + 1200. */
const MRR_ESPERADO = 200
const MRR_SE_O_DEFEITO_VOLTAR = 1300

async function mrrEArr(): Promise<{ mrr: number; arr: number }> {
  const r = await api.get('/api/reports/strategic')
  expect(r.status, `GET /reports/strategic devolveu ${r.status}`).toBe(200)
  return {
    mrr: Number(r.json?.data?.mrr_atual ?? 0),
    arr: Number(r.json?.data?.arr_atual ?? 0),
  }
}

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantId = await tenantDeTeste()
})

afterAll(async () => {
  // Na ordem: montagem, veiculo e rastreador antes do cliente — as chaves
  // estrangeiras da v6.8.15 recusam apagar o pai com filho vivo.
  await prisma.device_assignments.deleteMany({ where: { id: { in: paraApagar.montagens } } })
  await prisma.vehicles.deleteMany({ where: { id: { in: paraApagar.veiculos } } })
  await prisma.devices.deleteMany({ where: { id: { in: paraApagar.rastreadores } } })
  await prisma.clients.deleteMany({ where: { id: { in: [idMensal, idAnual].filter(Boolean) } } })
  api.encerrar()
})

describe('MRR com cliente anual', () => {
  it('conta o anual por um doze avos, e nao doze vezes', async () => {
    const antes = await mrrEArr()

    const agora = new Date()
    const marca = String(Date.now()).slice(-9)
    const base = {
      tenant_id: BigInt(tenantId),
      status: 'ativo' as const,
      created_at: agora,
      updated_at: agora,
    }

    const m = await prisma.clients.create({
      data: { ...base, nome: `MRR MENSAL ${marca}`, valor_mensal: VALOR_MENSAL, periodicidade: 'mensal' },
      select: { id: true },
    })
    idMensal = m.id

    const a = await prisma.clients.create({
      data: { ...base, nome: `MRR ANUAL ${marca}`, valor_mensal: VALOR_ANUAL, periodicidade: 'anual' },
      select: { id: true },
    })
    idAnual = a.id

    await darUmaPlacaAtivada(idMensal, marca, 1)
    await darUmaPlacaAtivada(idAnual, marca, 2)

    const depois = await mrrEArr()
    const delta = Math.round((depois.mrr - antes.mrr) * 100) / 100

    expect(
      delta,
      `o cliente anual entrou no MRR pelo valor do ANO. Esperado ${MRR_ESPERADO}, ` +
      `e ${MRR_SE_O_DEFEITO_VOLTAR} e exatamente o defeito de volta`
    ).toBe(MRR_ESPERADO)
    expect(delta, 'somando valor_mensal sem olhar periodicidade').not.toBe(MRR_SE_O_DEFEITO_VOLTAR)
  })

  /**
   * O ARR e `mrr * 12`, entao o erro do MRR chega aqui MULTIPLICADO: o anual
   * entrava 144 vezes. Afirmado a parte porque um dia alguem pode calcular o
   * ARR por outro caminho, e ai a correcao do MRR nao o alcancaria.
   */
  it('o ARR acompanha, e o anual nao entra 144 vezes', async () => {
    const r = await api.get('/api/reports/strategic')
    const mrr = Number(r.json?.data?.mrr_atual ?? 0)
    const arr = Number(r.json?.data?.arr_atual ?? 0)
    expect(Math.round(arr * 100) / 100).toBe(Math.round(mrr * 12 * 100) / 100)
  })

  /**
   * O criterio tem de ser o MESMO de `ehAnual` — minuscula, sem espaco em
   * volta. Um cadastro com "Anual " (como uma importacao produz) precisa contar
   * igual, senao o painel e a fatura discordam sobre o mesmo cliente.
   */
  it('reconhece a periodicidade escrita com maiuscula e espaco', async () => {
    const antes = await mrrEArr()
    await prisma.clients.update({
      where: { id: idAnual },
      data: { periodicidade: ' Anual ' },
    })
    const depois = await mrrEArr()
    expect(
      Math.round((depois.mrr - antes.mrr) * 100) / 100,
      'a periodicidade nao foi normalizada antes de comparar'
    ).toBe(0)
  })
})
