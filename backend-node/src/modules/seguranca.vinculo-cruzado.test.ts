/**
 * VINCULO DE OUTRA EMPRESA NO CORPO — a varredura completa.
 *
 * ─── O incidente que originou ─────────────────────────────────────────
 *
 * Em 10/09/2026, durante o percurso manual, o dono emitiu uma fatura digitando
 * `ID Cliente` a mao. O numero que ele digitou era de um cliente de OUTRA
 * empresa, e a fatura ENTROU:
 *
 *     fatura 4 · tenant 5 (Frota Segura) · client_id = 1
 *     cliente 1 · tenant 62              <- outra empresa
 *
 * E a listagem, que faz `LEFT JOIN clients c ON c.id = inv.client_id` sem
 * filtro de empresa, passou a mostrar o NOME do cliente alheio na tela da
 * Frota Segura.
 *
 * Duas coisas ja estavam escritas no projeto e nao se encontraram:
 *
 *   - `CLAUDE.md` v6.8.15: "FK simples NAO protege multi-tenancy — aceita
 *     cliente de OUTRA empresa. Isso segue sendo trabalho do codigo."
 *   - `core/vinculos.ts`, escrito em 19/08 exatamente para esse trabalho, e
 *     aplicado em SETE modulos. Faturas nao era um deles.
 *
 * ─── Por que um arquivo NOVO, e nao mais casos no antigo ──────────────
 *
 * `seguranca.multitenant.test.ts` cobre os sete de 19/08 e a montagem. Este
 * cobre o RESTO — o resultado da varredura de 10/09, que enumerou todo campo
 * `*_id` aceito no corpo em 26 modulos. Separados porque respondem a perguntas
 * de datas diferentes: aquele guarda uma correcao feita, este guarda a
 * varredura que provou nao haver mais nenhuma.
 *
 * ─── O que conta como negado, e por que 404 e nao 403 ─────────────────
 *
 * "Nao encontrado", igual a id inexistente. Quem sonda ids nao pode distinguir
 * "existe, mas e de outra empresa" de "nao existe" — a diferenca ja seria
 * informacao. E 422 tambem serve: e a recusa de validacao, que diz a mesma
 * coisa sem confirmar existencia.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../test-support/api.js'
import { criarTenantVizinho, removerTenantVizinho, type TenantVizinho } from '../test-support/dois-tenants.js'
import { prisma } from '../config/database.js'

let api: ApiDeTeste
let vizinho: TenantVizinho
let tenantA: number

/** Recusa correta: 403 (sem permissao), 404 (nao existe para voce) ou 422 (dado invalido). */
const NEGADO = [403, 404, 422]

/**
 * Placa unica por rodada, derivada do id do vizinho.
 *
 * Sem isto a SEGUNDA execucao recebe 422 do indice unico de placa e o teste
 * passa por duplicidade, e nao por isolamento. Aconteceu em 10/09/2026 com
 * `vendedor_id`: ele reprovou na primeira rodada e "passou" na segunda.
 */
const placa = (n: number) => 'T' + String(vizinho.tenantId).slice(-5).padStart(5, '0') + n

/** Nome/marca do vizinho. Nenhuma resposta pode devolve-lo. */
const MARCA_DO_VIZINHO = /ISOLAMENTO_TESTE/i

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantA = await tenantDeTeste()
  vizinho = await criarTenantVizinho()
})

afterAll(async () => {
  // Limpa o que ESTE arquivo possa ter criado no tenant A antes de devolver o
  // vizinho: se algum POST passar (defeito), a linha fica orfa apontando para
  // um registro que o `removerTenantVizinho` vai apagar.
  await prisma.invoices.deleteMany({
    where: { tenant_id: BigInt(tenantA), client_id: vizinho.recursos.clients },
  })
  await prisma.vehicles.deleteMany({
    where: { tenant_id: BigInt(tenantA), client_id: vizinho.recursos.clients },
  })
  await prisma.vehicles.deleteMany({
    where: { tenant_id: BigInt(tenantA), placa: { startsWith: 'T' + String(vizinho.tenantId).slice(-5).padStart(5, '0') } },
  })
  await prisma.client_leads.deleteMany({ where: { tenant_id: BigInt(tenantA), nome: 'LEAD DE TESTE DE VINCULO' } })
  await prisma.clients.deleteMany({ where: { tenant_id: BigInt(tenantA), nome: 'CLIENTE DE TESTE DE VINCULO' } })
  await prisma.payouts.deleteMany({ where: { tenant_id: BigInt(tenantA), pessoa_nome: 'NOME QUE O ATACANTE ESCOLHEU' } })
  await removerTenantVizinho(vizinho)
  await api.encerrar()
})

describe('vinculo cruzado no corpo — varredura de 10/09/2026', () => {
  /**
   * O caso que originou tudo. Ele reprova contra o codigo de antes desta data.
   */
  it('fatura nao aceita client_id de outra empresa', async () => {
    const r = await api.post('/api/invoices', {
      client_id: Number(vizinho.recursos.clients),
      valor: 99,
      vencimento: '2026-12-12',
    })
    expect(NEGADO, `POST /invoices devolveu ${r.status} — a fatura ENTROU com cliente alheio`).toContain(r.status)
    expect(r.texto).not.toMatch(MARCA_DO_VIZINHO)
  })

  it('fatura nao aceita client_id de outra empresa na EDICAO', async () => {
    // Criar limpo, depois tentar repontar. A edicao e o caminho que passa
    // despercebido: quem so protege o POST deixa o PUT abrir a mesma porta.
    const meu = await prisma.clients.findFirst({
      where: { tenant_id: BigInt(tenantA) }, select: { id: true },
    })
    if (!meu) return

    const criada = await api.post('/api/invoices', {
      client_id: Number(meu.id), valor: 10, vencimento: '2026-12-12',
    })
    const id = criada.json?.data?.id
    if (!id) return

    try {
      const r = await api.put(`/api/invoices/${id}`, {
        client_id: Number(vizinho.recursos.clients),
      })
      expect(NEGADO, `PUT /invoices devolveu ${r.status}`).toContain(r.status)
    } finally {
      await prisma.invoices.deleteMany({ where: { id: BigInt(id) } })
    }
  })

  it('veiculo nao aceita client_id de outra empresa', async () => {
    const r = await api.post('/api/vehicles', {
      placa: placa(1), client_id: Number(vizinho.recursos.clients),
    })
    expect(NEGADO, `POST /vehicles devolveu ${r.status}`).toContain(r.status)
    expect(r.texto).not.toMatch(MARCA_DO_VIZINHO)
  })

  it('veiculo nao aceita plan_id de outra empresa', async () => {
    const r = await api.post('/api/vehicles', {
      placa: placa(2), plan_id: Number(vizinho.recursos.plans),
    })
    expect(NEGADO, `POST /vehicles devolveu ${r.status}`).toContain(r.status)
  })

  it('veiculo nao aceita vendedor_id de outra empresa', async () => {
    const r = await api.post('/api/vehicles', {
      placa: placa(3), vendedor_id: Number(vizinho.recursos.users),
    })
    expect(NEGADO, `POST /vehicles devolveu ${r.status}`).toContain(r.status)
  })

  it('plano em lote nao aceita plan_id de outra empresa', async () => {
    const meuVeiculo = await prisma.vehicles.findFirst({
      where: { tenant_id: BigInt(tenantA) }, select: { id: true },
    })
    if (!meuVeiculo) return

    const r = await api.post('/api/vehicles/plano-em-lote', {
      plan_id: Number(vizinho.recursos.plans),
      vehicle_ids: [Number(meuVeiculo.id)],
    })
    expect(NEGADO, `POST /vehicles/plano-em-lote devolveu ${r.status}`).toContain(r.status)
  })

  it('cliente nao aceita vendedor_id de outra empresa', async () => {
    const r = await api.post('/api/clients', {
      nome: 'CLIENTE DE TESTE DE VINCULO', cpf_cnpj: '',
      vendedor_id: Number(vizinho.recursos.users),
    })
    expect(NEGADO, `POST /clients devolveu ${r.status}`).toContain(r.status)
    // Se passou, nao deixa lixo.
    const id = r.json?.data?.id
    if (id) await prisma.clients.deleteMany({ where: { id: BigInt(id) } })
  })

  it('lead nao aceita vendedor_id de outra empresa', async () => {
    const r = await api.post('/api/leads', {
      nome: 'LEAD DE TESTE DE VINCULO',
      vendedor_id: Number(vizinho.recursos.users),
    })
    expect(NEGADO, `POST /leads devolveu ${r.status}`).toContain(r.status)
    const id = r.json?.data?.id
    if (id) await prisma.client_leads.deleteMany({ where: { id: BigInt(id) } })
  })

  it('SMS nao aceita client_id de outra empresa', async () => {
    // Mandar mensagem para o telefone de um cliente alheio é o caso mais
    // direto: o dado sai do sistema, para fora, sem passar por tela nenhuma.
    const r = await api.post('/api/sms/send', {
      numero: '11999990000',
      client_id: Number(vizinho.recursos.clients),
      mensagem: 'teste de isolamento',
    })
    expect(NEGADO, `POST /sms/send devolveu ${r.status}`).toContain(r.status)
    expect(r.texto).not.toMatch(MARCA_DO_VIZINHO)
  })

  it('SMS nao aceita invoice_id de outra empresa', async () => {
    const r = await api.post('/api/sms/send', {
      numero: '11999990000',
      invoice_id: Number(vizinho.recursos.invoices),
      mensagem: 'teste de isolamento',
    })
    expect(NEGADO, `POST /sms/send devolveu ${r.status}`).toContain(r.status)
  })

  it('carne de cobranca nao aceita client_id de outra empresa', async () => {
    const r = await api.post('/api/cobrancas/carne', {
      client_id: Number(vizinho.recursos.clients),
      valor_total: 120, parcelas: 2, primeiro_vencimento: '2026-12-12',
    })
    expect(NEGADO, `POST /cobrancas/carne devolveu ${r.status}`).toContain(r.status)
    expect(r.texto).not.toMatch(MARCA_DO_VIZINHO)
  })

  it('assinatura de cobranca nao aceita client_id de outra empresa', async () => {
    const r = await api.post('/api/cobrancas/assinatura', {
      client_id: Number(vizinho.recursos.clients),
      valor: 50, ciclo: 'MONTHLY', primeiro_vencimento: '2026-12-12',
    })
    expect(NEGADO, `POST /cobrancas/assinatura devolveu ${r.status}`).toContain(r.status)
  })

  it('fechamento nao aceita pessoa_id de outra empresa', async () => {
    const r = await api.post('/api/payouts', {
      tipo: 'vendedor', pessoa_id: Number(vizinho.recursos.sellers),
      pessoa_nome: 'NOME QUE O ATACANTE ESCOLHEU',
      periodo: '2026-12', valor_total: 100,
    })
    expect(NEGADO, `POST /payouts devolveu ${r.status}`).toContain(r.status)
    expect(r.texto).not.toMatch(MARCA_DO_VIZINHO)
  })

  it('agenda nao reordena a rota de instalador de outra empresa', async () => {
    const r = await api.post('/api/agenda/reorder', {
      installer_id: Number(vizinho.recursos.installers),
      date: '2026-12-12', ordered_so_ids: [Number(vizinho.recursos['service-orders'])],
    })
    expect(NEGADO, `POST /agenda/reorder devolveu ${r.status}`).toContain(r.status)
  })

  /**
   * A COLHEITA, antes do resultado.
   *
   * Todos os casos acima afirmam "foi negado". Um `api.post` que falhasse de
   * outro jeito — rota inexistente, token invalido, servidor fora — devolveria
   * 404 e passaria por isolamento funcionando. Isto prova que o vizinho existe,
   * que o token e do tenant A, e que uma chamada legitima e ACEITA.
   */
  it('a montagem do teste enxerga: o vizinho existe e a chamada legitima passa', async () => {
    expect(Number(vizinho.recursos.clients), 'o vizinho nao tem cliente').toBeGreaterThan(0)
    expect(Number(vizinho.tenantId), 'o vizinho nao tem empresa').toBeGreaterThan(0)
    expect(Number(vizinho.tenantId)).not.toBe(tenantA)

    const meu = await prisma.clients.findFirst({
      where: { tenant_id: BigInt(tenantA) }, select: { id: true },
    })
    expect(meu, 'o tenant A nao tem cliente — os testes acima passariam por vazio').toBeTruthy()

    const legitima = await api.post('/api/invoices', {
      client_id: Number(meu!.id), valor: 1, vencimento: '2026-12-12',
    })
    expect(
      legitima.status,
      `a fatura do PROPRIO cliente foi recusada (${legitima.status}) — a correcao virou "recusa tudo"`
    ).toBe(201)

    const id = legitima.json?.data?.id
    if (id) await prisma.invoices.deleteMany({ where: { id: BigInt(id) } })
  })
})
