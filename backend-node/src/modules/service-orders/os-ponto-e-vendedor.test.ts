import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { criarTenantVizinho, removerTenantVizinho, type TenantVizinho } from '../../test-support/dois-tenants.js'
import { prisma } from '../../config/database.js'

/**
 * A ordem de servico passa a saber ONDE foi feita e QUEM vendeu.
 *
 * ─── O que estes testes protegem ──────────────────────────────────────
 *
 * 1. **A atribuicao ao ponto vem da COLUNA, e nao do endereco.** Ate
 *    27/08/2026 o relatorio de instalacoes fazia:
 *
 *        LEFT JOIN service_orders so
 *          ON UPPER(so.endereco) LIKE UPPER(CONCAT('%', ip.nome, '%'))
 *
 *    Um ponto chamado "CENTRO" recebia toda ordem cujo endereco contivesse a
 *    palavra; um ponto cujo nome ninguem digitou igual nao recebia nenhuma; e
 *    a mesma ordem contava para dois pontos se os dois nomes aparecessem. O
 *    caso montado aqui e exatamente esse conflito, e ele REPROVA contra a
 *    consulta antiga.
 *
 * 2. **Ordem sem ponto aparece.** Sendo LEFT JOIN sobre LIKE, o que nao casava
 *    sumia da conta e o relatorio parecia completo. `sem_ponto` existe para a
 *    soma das linhas nao se passar pelo total do periodo.
 *
 * 3. **Vinculo de outra empresa e recusado.** `core/vinculos.ts` documenta o
 *    mesmo defeito em sete modulos; ordens de servico eram o OITAVO, com
 *    `installer_id` vindo do corpo sem checagem e `installer_nome` saindo
 *    resolvido na listagem — um oraculo de nome enumeravel id por id.
 *
 * 4. **Nulo LIMPA o vinculo.** `coerceFKs` descartava a chave quando o valor
 *    era nulo, e a tela manda sempre a chave. Escolher "nenhum" salvava sem
 *    erro e mantinha o anterior.
 */

let api: ApiDeTeste
let tenantA: number
let vizinho: TenantVizinho

const ordens: bigint[] = []
const pontos: bigint[] = []
const vendedores: bigint[] = []

/** Mes corrente, que e onde as ordens criadas agora caem. */
function mesCorrente(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

async function criarPonto(nome: string, endereco?: string): Promise<number> {
  const p = await prisma.installation_points.create({
    data: {
      tenant_id: BigInt(tenantA), nome, endereco: endereco ?? null,
      cidade: 'PRESIDENTE PRUDENTE', status: 'ativo',
      created_at: new Date(), updated_at: new Date(),
    },
    select: { id: true },
  })
  pontos.push(p.id)
  return Number(p.id)
}

async function criarVendedor(nome: string): Promise<number> {
  const s = await prisma.sellers.create({
    data: {
      tenant_id: BigInt(tenantA), nome, comissao: 5, status: 'ativo',
      created_at: new Date(), updated_at: new Date(),
    },
    select: { id: true },
  })
  vendedores.push(s.id)
  return Number(s.id)
}

async function clienteDaCasa(): Promise<number> {
  const c = await prisma.clients.findFirst({
    where: { tenant_id: BigInt(tenantA) }, select: { id: true },
  })
  if (!c) throw new Error('semente sem cliente para a empresa de teste')
  return Number(c.id)
}

/**
 * Ordem de MANUTENCAO de proposito: instalacao exige veiculo e montagem
 * (v6.8.17), e nada aqui e sobre isso. O que se mede e o vinculo.
 */
async function criarOrdem(extra: Record<string, unknown> = {}): Promise<number> {
  const r = await api.post('/api/service-orders', {
    tipo_servico: 'manutencao',
    client_id: await clienteDaCasa(),
    ...extra,
  })
  expect(r.status, `criar OS devolveu ${r.status}: ${r.texto.slice(0, 200)}`).toBe(201)
  const id = Number(r.json.data.id)
  ordens.push(BigInt(id))
  return id
}

async function relatorio(): Promise<Record<string, unknown>> {
  const r = await api.get(`/api/reports/installations?mes=${mesCorrente()}`)
  expect(r.status, `relatorio devolveu ${r.status}: ${r.texto.slice(0, 200)}`).toBe(200)
  return r.json.data as Record<string, unknown>
}

const linhaDoPonto = (d: Record<string, unknown>, id: number) =>
  (d.por_ponto as Array<{ id: number | bigint; total_os: unknown }>)
    .find((p) => Number(p.id) === id)

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantA = await tenantDeTeste()
  vizinho = await criarTenantVizinho()
})

afterAll(async () => {
  if (ordens.length) await prisma.service_orders.deleteMany({ where: { id: { in: ordens } } })
  if (pontos.length) await prisma.installation_points.deleteMany({ where: { id: { in: pontos } } })
  if (vendedores.length) await prisma.sellers.deleteMany({ where: { id: { in: vendedores } } })
  await removerTenantVizinho(vizinho)
  await api.encerrar()
})

describe('o ponto sai da coluna, e nao do endereco', () => {
  /**
   * O CASO QUE DENUNCIA A HEURISTICA.
   *
   * A ordem foi feita na OFICINA NORTE, e o endereco dela contem a palavra
   * "CENTRO" — como contem o endereco de meia cidade. A consulta antiga
   * creditaria o ponto CENTRO e deixaria a OFICINA NORTE zerada.
   */
  it('credita o ponto ESCOLHIDO, mesmo quando o endereco cita outro', async () => {
    const centro = await criarPonto('CENTRO')
    const norte = await criarPonto('OFICINA NORTE', 'ROD RAPOSO TAVARES KM 572')

    await criarOrdem({
      installation_point_id: norte,
      endereco: 'AV BRASIL 1200, CENTRO, PRESIDENTE PRUDENTE',
    })

    const d = await relatorio()
    expect(
      Number(linhaDoPonto(d, norte)?.total_os ?? 0),
      'a ordem nao foi creditada ao ponto que alguem escolheu'
    ).toBe(1)
    expect(
      Number(linhaDoPonto(d, centro)?.total_os ?? 0),
      'o ponto foi creditado por a palavra dele aparecer no endereco'
    ).toBe(0)
  })

  /**
   * O outro lado do mesmo defeito: o ponto cujo nome ninguem digitou igual
   * ficava invisivel. Aqui o endereco nao cita ponto nenhum.
   */
  it('credita o ponto mesmo quando o endereco nao cita nome nenhum', async () => {
    const ponto = await criarPonto('BASE SUL')
    await criarOrdem({ installation_point_id: ponto, endereco: 'RUA DAS ACACIAS 45' })

    const d = await relatorio()
    expect(Number(linhaDoPonto(d, ponto)?.total_os ?? 0)).toBe(1)
  })

  /**
   * Sendo LEFT JOIN sobre LIKE, ordem nao casada SUMIA — e a soma das linhas
   * parecia o total do periodo.
   */
  it('a ordem sem ponto aparece em sem_ponto, e nao desaparece', async () => {
    const antes = Number((await relatorio()).sem_ponto ? ((await relatorio()).sem_ponto as { total_os: number }).total_os : 0)
    await criarOrdem({ endereco: 'ATENDIMENTO NA CASA DO CLIENTE' })

    const d = await relatorio()
    expect((d.sem_ponto as { total_os: number }).total_os).toBe(antes + 1)
  })
})

describe('o vendedor da ordem', () => {
  it('e gravado e volta resolvido na listagem', async () => {
    const vendedor = await criarVendedor('MARIA DA VENDA')
    const id = await criarOrdem({ seller_id: vendedor })

    const r = await api.get('/api/service-orders?per_page=100')
    const linha = (r.json.data as Array<Record<string, unknown>>).find((o) => Number(o.id) === id)
    expect(Number(linha?.seller_id)).toBe(vendedor)
    expect(linha?.seller_nome).toBe('MARIA DA VENDA')
  })

  it('aparece no relatorio por vendedor da OS', async () => {
    const vendedor = await criarVendedor('JOAO DO CAMPO')
    await criarOrdem({ seller_id: vendedor, valor: 150 })

    const d = await relatorio()
    const linha = (d.por_vendedor as Array<{ id: number | bigint; total_os: unknown }>)
      .find((v) => Number(v.id) === vendedor)
    expect(Number(linha?.total_os ?? 0)).toBe(1)
  })
})

describe('vinculo de outra empresa nao entra', () => {
  it('recusa vendedor do vizinho', async () => {
    const r = await api.post('/api/service-orders', {
      tipo_servico: 'manutencao',
      client_id: await clienteDaCasa(),
      seller_id: Number(vizinho.recursos.sellers),
    })
    expect(r.status, 'gravou vendedor de outra empresa').toBe(404)
  })

  /**
   * O OITAVO caso do vazamento que `core/vinculos.ts` descreve, e que estava
   * vivo: a listagem faz `LEFT JOIN installers i ON i.id = so.installer_id` e
   * devolve `installer_nome`.
   */
  it('recusa instalador do vizinho — que era o vazamento antigo', async () => {
    const r = await api.post('/api/service-orders', {
      tipo_servico: 'manutencao',
      client_id: await clienteDaCasa(),
      installer_id: Number(vizinho.recursos.installers),
    })
    expect(r.status, 'gravou instalador de outra empresa').toBe(404)
  })

  it('recusa cliente do vizinho', async () => {
    const r = await api.post('/api/service-orders', {
      tipo_servico: 'manutencao',
      client_id: Number(vizinho.recursos.clients),
    })
    expect(r.status, 'abriu ordem para cliente de outra empresa').toBe(404)
  })

  it('recusa tambem na edicao, e nao so na criacao', async () => {
    const id = await criarOrdem()
    const r = await api.put(`/api/service-orders/${id}`, {
      seller_id: Number(vizinho.recursos.sellers),
    })
    expect(r.status).toBe(404)
  })

  /** A mensagem e a mesma de id inexistente: quem sonda nao distingue. */
  it('nao revela que o registro existe em outra empresa', async () => {
    const r = await api.post('/api/service-orders', {
      tipo_servico: 'manutencao',
      client_id: await clienteDaCasa(),
      seller_id: Number(vizinho.recursos.sellers),
    })
    expect(r.json.message).toBe('Vendedor não encontrado.')
  })
})

describe('nulo limpa o vinculo', () => {
  /**
   * `coerceFKs` DESCARTAVA a chave quando o valor era nulo, e a tela manda
   * sempre a chave (`seller_id: form.seller_id ? Number(...) : null`). Quem
   * escolhesse "nenhum" via a tela salvar sem erro, e o vendedor anterior
   * continuava na ordem — atribuindo a venda a quem ja tinha sido tirado dela.
   */
  it('limpa o vendedor quando a tela manda nulo', async () => {
    const vendedor = await criarVendedor('QUEM SAI DA ORDEM')
    const id = await criarOrdem({ seller_id: vendedor })

    const r = await api.put(`/api/service-orders/${id}`, { seller_id: null })
    expect(r.status).toBe(200)

    const linha = await prisma.service_orders.findUnique({
      where: { id: BigInt(id) }, select: { seller_id: true },
    })
    expect(linha?.seller_id, 'o vendedor anterior continuou na ordem').toBeNull()
  })

  it('limpa o ponto quando a tela manda nulo', async () => {
    const ponto = await criarPonto('PONTO QUE SAI')
    const id = await criarOrdem({ installation_point_id: ponto })

    const r = await api.put(`/api/service-orders/${id}`, { installation_point_id: null })
    expect(r.status).toBe(200)

    const linha = await prisma.service_orders.findUnique({
      where: { id: BigInt(id) }, select: { installation_point_id: true },
    })
    expect(linha?.installation_point_id).toBeNull()
  })

  /**
   * Campo AUSENTE continua significando "nao mexer" — e o que `pick` ja
   * garante, e o que `os-da-assinatura` usa ao omitir por espalhamento.
   */
  it('campo ausente nao apaga o que estava la', async () => {
    const vendedor = await criarVendedor('QUEM FICA')
    const id = await criarOrdem({ seller_id: vendedor })

    const r = await api.put(`/api/service-orders/${id}`, { observacoes: 'so mexeu aqui' })
    expect(r.status).toBe(200)

    const linha = await prisma.service_orders.findUnique({
      where: { id: BigInt(id) }, select: { seller_id: true },
    })
    expect(Number(linha?.seller_id)).toBe(vendedor)
  })
})
