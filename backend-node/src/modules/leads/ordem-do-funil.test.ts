import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { subirApi, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'
import { encode } from '../../core/jwt.js'

/**
 * A ORDEM DO QUADRO DO FUNIL (07/10/2026).
 *
 * Pedido do dono olhando o funil: "o que entrou hoje ficar listado na parte de
 * cima, e os dias anteriores vindo atras". A lista vinha ordenada por
 * `proxima_acao asc`, e o efeito na tela era uma coluna embaralhada — um lead
 * de "2mes", depois um de "1mes", depois um de "3mes" —, porque a ordem nao
 * tinha nada a ver com a data de entrada.
 *
 * Duas armadilhas que este arquivo trava, e as duas devolvem 200 com a lista
 * na ordem errada (nenhuma quebra nada, nenhuma aparece no log):
 *
 *   - voltar para `proxima_acao`, ou qualquer campo que nao seja a entrada do
 *     lead. O teste monta tres leads cuja ordem por proxima acao e o INVERSO
 *     da ordem por criacao: se alguem trocar o campo de volta, a lista sai
 *     exatamente ao contrario e o teste acusa
 *   - `created_at` aceita NULO, e o `DESC` do Postgres poe NULL PRIMEIRO. Sem
 *     `nulls: 'last'` o lead sem data de criacao encabeca a coluna — o lugar
 *     reservado para "o que entrou hoje"
 */

const MARCA = 'TESTE_ORDEM_FUNIL'

let api: ApiDeTeste
let tenantId: bigint
let token: string

const dia = (iso: string) => new Date(`${iso}T12:00:00.000Z`)

async function criarLead(nome: string, criadoEm: Date | null, proximaAcao: Date | null) {
  await prisma.client_leads.create({
    data: {
      tenant_id: tenantId,
      nome,
      estagio: 'novo',
      created_at: criadoEm,
      updated_at: dia('2026-10-07'),
      proxima_acao: proximaAcao,
    },
  })
}

/** Os nomes na ordem em que a ROTA entrega — e a ordem que vira coluna na tela. */
async function nomesDaLista(): Promise<string[]> {
  const r = await api.get('/api/leads', { token })
  expect(r.status).toBe(200)
  return (r.json.data as Array<{ nome: string }>).map((l) => l.nome)
}

beforeAll(async () => {
  api = await subirApi()
  const sufixo = String(Date.now()).slice(-8)
  const agora = new Date()
  const t = await prisma.tenants.create({
    data: {
      empresa_nome: `${MARCA} ${sufixo}`,
      cnpj: `94.${sufixo.slice(0, 3)}.${sufixo.slice(3, 6)}/0001-94`,
      email: `ordem.${sufixo}@funil-teste.local`,
      status: 'ativo', plano: 'basico', created_at: agora, updated_at: agora,
    },
  })
  tenantId = t.id
  const u = await prisma.users.create({
    data: {
      tenant_id: tenantId, nome: `${MARCA} admin`, email: `ordem.${sufixo}@ordem-teste.local`,
      // Hash invalido de proposito: este teste nao faz login, usa o token direto.
      senha: '$2a$12$0000000000000000000000000000000000000000000000000000',
      perfil: 'admin', status: 'ativo', created_at: agora, updated_at: agora,
    },
  })
  token = await encode({ sub: Number(u.id), tenant_id: Number(tenantId), perfil: 'admin' })
})

beforeEach(async () => {
  await prisma.client_leads.deleteMany({ where: { tenant_id: tenantId } })
})

afterAll(async () => {
  await prisma.client_leads.deleteMany({ where: { tenant_id: tenantId } })
  await prisma.users.deleteMany({ where: { tenant_id: tenantId } })
  await prisma.tenants.deleteMany({ where: { id: tenantId } })
  await api.encerrar()
})

describe('o funil lista do mais novo para o mais antigo', () => {
  it('o lead de hoje vem na frente, e os dias anteriores atras', async () => {
    // A proxima acao vai de proposito na ordem INVERSA da criacao: enquanto a
    // rota ordenava por ela, esta lista saia de tras para frente.
    await criarLead('ANTEONTEM', dia('2026-10-05'), dia('2026-10-08'))
    await criarLead('HOJE', dia('2026-10-07'), dia('2026-10-20'))
    await criarLead('ONTEM', dia('2026-10-06'), dia('2026-10-14'))

    expect(await nomesDaLista()).toEqual(['HOJE', 'ONTEM', 'ANTEONTEM'])
  })

  it('lead SEM data de criacao vai para o fim, e nao para o topo', async () => {
    // `created_at` e anulavel no schema, e `ORDER BY ... DESC` do Postgres poe
    // NULL PRIMEIRO. Sem `nulls: 'last'` este lead ocuparia o lugar do "entrou
    // hoje" — que e justamente o que o dono pediu para ver la em cima.
    await criarLead('SEM DATA', null, null)
    await criarLead('DE HOJE', dia('2026-10-07'), null)
    await criarLead('DE ONTEM', dia('2026-10-06'), null)

    expect(await nomesDaLista()).toEqual(['DE HOJE', 'DE ONTEM', 'SEM DATA'])
  })

  it('dois leads do MESMO instante saem do mais recente para o mais antigo', async () => {
    // Importacao de planilha grava o lote inteiro com o mesmo `created_at`:
    // sem o desempate por `id desc`, a ordem dentro do lote fica por conta do
    // banco e muda de uma carga para a outra.
    const mesmoInstante = dia('2026-10-07')
    await criarLead('PRIMEIRO DO LOTE', mesmoInstante, null)
    await criarLead('SEGUNDO DO LOTE', mesmoInstante, null)
    await criarLead('TERCEIRO DO LOTE', mesmoInstante, null)

    expect(await nomesDaLista()).toEqual(['TERCEIRO DO LOTE', 'SEGUNDO DO LOTE', 'PRIMEIRO DO LOTE'])
  })
})
