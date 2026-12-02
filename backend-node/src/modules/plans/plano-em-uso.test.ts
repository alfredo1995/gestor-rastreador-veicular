import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * QUANTAS PLACAS USAM CADA PLANO — `GET /plans` e `GET /plans/:id`.
 *
 * Entrou em 09/10/2026, junto com o redesenho da tela de Planos. A tela
 * mostrava oito preços e nenhuma pista de quais planos estão em uso, e é
 * justamente isso que decide a ação seguinte: mexer no valor de um plano com
 * 40 placas muda a próxima fatura de 40 clientes; no de um plano com zero, não
 * muda a de ninguém. Duas ações idênticas na tela, consequências opostas.
 *
 * ─── O que este teste protege, e por que nada disso é óbvio ──────────
 *
 * 1. **Placa vinculada NÃO é placa cobrada.** Faturar exige `status = 'ativo'`
 *    E `ativado_em IS NOT NULL` em `device_assignments` — as duas condições,
 *    que são diferentes: a primeira diz que o aparelho está montado, a segunda
 *    que o serviço começou a valer. É o par exato que `invoices/mensalidade.ts`
 *    usa para faturar. Por isso a fixture tem as TRÊS variações (ativada,
 *    montada-mas-não-ativada, e sem montagem nenhuma): com só uma placa boa,
 *    uma contagem que ignorasse qualquer das duas condições passaria — e a
 *    tela prometeria mensalidade que não existe.
 *
 * 2. **A conta é POR EMPRESA.** Há aqui uma segunda empresa com plano e placa
 *    próprios: sem ela, uma consulta que esquecesse o `tenant_id` passaria no
 *    teste e a tela somaria a frota da vizinha. É a mesma família de defeito de
 *    [[fk-nao-protege-multi-empresa]].
 *
 * 3. **A ordenação por preço vale no SERVIDOR.** A tela pede `menor_valor`
 *    porque a pergunta dela é "qual vale mais", e a lista é paginada: ordenar
 *    na tela ordenaria só a página aberta, o que dá uma tabela de preços que
 *    muda de ordem ao virar a página. E o DEFAULT tem de continuar por nome —
 *    é o que os seletores de plano do resto do painel esperam.
 *
 * 4. **A ficha mostra o modelo de contrato pelo NOME.** `modelo_contrato_id` é
 *    um número, e sozinho não responde "qual contrato este plano gera".
 */

let api: ApiDeTeste
let token: string

const MARCA = `PLANOUSO${String(Date.now()).slice(-6)}`
const agora = () => new Date()

/** A empresa do seed de demonstração, dona do login `admin@rastor.com.br`. */
const TENANT = 1n

let modeloId: bigint
let planoUsadoId: bigint
let planoVazioId: bigint
let planoCaroId: bigint
let clienteId: bigint
/**
 * DOIS rastreadores, e não um.
 *
 * `device_assignments` tem índice único em (tenant_id, device_id): um aparelho
 * está montado em UM lugar. A primeira versão desta fixture reusava o mesmo
 * rastreador nas duas montagens e o banco recusou — o que é o banco fazendo o
 * trabalho dele, e vale registrar aqui para que a próxima versão não tente de
 * novo.
 */
const devices: bigint[] = []
const veiculos: bigint[] = []

/** A vizinha: plano e placa próprios, para provar que a conta não as soma. */
let vizinhaTenantId: bigint
let vizinhaPlanoId: bigint
let vizinhaVeiculoId: bigint
let vizinhaClienteId: bigint

async function criarVeiculo(tenantId: bigint, clientId: bigint, placa: string): Promise<bigint> {
  const v = await prisma.vehicles.create({
    data: {
      tenant_id: tenantId, client_id: clientId, placa,
      marca: 'FIXTURE', modelo: MARCA, status: 'ativo',
      created_at: agora(), updated_at: agora(),
    },
    select: { id: true },
  })
  return v.id
}

beforeAll(async () => {
  api = await subirApi()
  token = await api.autenticar()

  const modelo = await prisma.contract_templates.create({
    data: {
      tenant_id: TENANT, nome: `${MARCA} MODELO`, conteudo: 'corpo do contrato',
      created_at: agora(), updated_at: agora(),
    },
    select: { id: true },
  })
  modeloId = modelo.id

  // Três preços deliberadamente FORA da ordem alfabética dos nomes: é assim
  // que a ordenação por valor se distingue da ordenação por nome. Com nomes
  // em ordem crescente de preço, as duas ordens dariam a mesma lista e o
  // teste aprovaria uma ordenação quebrada.
  const criarPlano = async (nome: string, valor: number, modeloContrato?: bigint) => {
    const p = await prisma.plans.create({
      data: {
        tenant_id: TENANT, nome, valor, periodicidade: 'mensal', tempo_contrato: 12,
        modelo_contrato_id: modeloContrato ?? null, status: 'ativo',
        created_at: agora(), updated_at: agora(),
      },
      select: { id: true },
    })
    return p.id
  }
  planoUsadoId = await criarPlano(`${MARCA} A USADO`, 70, modeloId)
  planoVazioId = await criarPlano(`${MARCA} B VAZIO`, 30)
  planoCaroId = await criarPlano(`${MARCA} C CARO`, 150)

  const cliente = await prisma.clients.create({
    data: {
      tenant_id: TENANT, nome: `${MARCA} CLIENTE`, cpf_cnpj: `11.${MARCA.slice(-6)}/0001-11`,
      status: 'ativo', tipo_cadastro: 'completo', created_at: agora(), updated_at: agora(),
    },
    select: { id: true },
  })
  clienteId = cliente.id

  for (const n of [1, 2]) {
    const device = await prisma.devices.create({
      data: {
        tenant_id: TENANT, imei: `99${MARCA.slice(-6)}0000${n}`, status: 'ativo',
        created_at: agora(), updated_at: agora(),
      },
      select: { id: true },
    })
    devices.push(device.id)
  }

  // As três variações da mesma pergunta "esta placa fatura?".
  const faturando = await criarVeiculo(TENANT, clienteId, `${MARCA.slice(-5)}A`)
  const montadaSemAtivar = await criarVeiculo(TENANT, clienteId, `${MARCA.slice(-5)}B`)
  const semMontagem = await criarVeiculo(TENANT, clienteId, `${MARCA.slice(-5)}C`)
  veiculos.push(faturando, montadaSemAtivar, semMontagem)

  for (const vehicleId of veiculos) {
    await prisma.plan_vehicle.create({
      data: {
        tenant_id: TENANT, vehicle_id: vehicleId, plan_id: planoUsadoId, client_id: clienteId,
        created_at: agora(), updated_at: agora(),
      },
    })
  }

  await prisma.device_assignments.create({
    data: {
      tenant_id: TENANT, device_id: devices[0]!, vehicle_id: faturando,
      status: 'ativo', ativado_em: agora(), created_at: agora(), updated_at: agora(),
    },
  })
  // Montada e NÃO ativada: equipamento em comodato aguardando assinatura.
  // Satisfaz `status = 'ativo'` e não satisfaz `ativado_em`.
  await prisma.device_assignments.create({
    data: {
      tenant_id: TENANT, device_id: devices[1]!, vehicle_id: montadaSemAtivar,
      status: 'ativo', ativado_em: null, created_at: agora(), updated_at: agora(),
    },
  })

  // A vizinha, no mesmo id de plano NÃO — plano é por empresa. O que ela tem é
  // uma linha em `plan_vehicle` do tenant dela, que a consulta não pode somar.
  const vizinha = await prisma.tenants.create({
    data: {
      empresa_nome: `${MARCA} VIZINHA`, cnpj: `88.${MARCA.slice(-6)}/0001-88`,
      email: `vizinha.${MARCA.toLowerCase()}@teste.local`, status: 'ativo', plano: 'basico',
      created_at: agora(), updated_at: agora(),
    },
    select: { id: true },
  })
  vizinhaTenantId = vizinha.id
  const vp = await prisma.plans.create({
    data: {
      tenant_id: vizinhaTenantId, nome: `${MARCA} VIZINHA PLANO`, valor: 70,
      periodicidade: 'mensal', status: 'ativo', created_at: agora(), updated_at: agora(),
    },
    select: { id: true },
  })
  vizinhaPlanoId = vp.id
  const vc = await prisma.clients.create({
    data: {
      tenant_id: vizinhaTenantId, nome: `${MARCA} CLIENTE VIZINHO`,
      cpf_cnpj: `88.${MARCA.slice(-6)}/0001-88`, status: 'ativo', tipo_cadastro: 'completo',
      created_at: agora(), updated_at: agora(),
    },
    select: { id: true },
  })
  vizinhaClienteId = vc.id
  vizinhaVeiculoId = await criarVeiculo(vizinhaTenantId, vizinhaClienteId, `${MARCA.slice(-5)}V`)
  await prisma.plan_vehicle.create({
    data: {
      tenant_id: vizinhaTenantId, vehicle_id: vizinhaVeiculoId, plan_id: vizinhaPlanoId,
      client_id: vizinhaClienteId, created_at: agora(), updated_at: agora(),
    },
  })
})

/**
 * Os ids que a fixture conseguiu criar, sem os `undefined`.
 *
 * O `beforeAll` pode parar no meio — foi o que aconteceu na primeira versão
 * deste arquivo — e aí metade das variáveis continua indefinida. O Prisma
 * recusa `undefined` dentro de um `in`, então a limpeza falhava inteira e
 * deixava NO BANCO tudo o que a fixture já tinha criado, inclusive uma empresa.
 * Limpeza que depende do caminho feliz é limpeza que não acontece justamente
 * quando mais faz falta.
 */
const ids = (...v: Array<bigint | undefined>) => v.filter((x): x is bigint => x != null)

afterAll(async () => {
  // Ordem inversa da criação: `plan_vehicle` e `device_assignments` antes das
  // placas, e as placas antes dos clientes.
  await prisma.plan_vehicle.deleteMany({ where: { tenant_id: { in: ids(TENANT, vizinhaTenantId) }, plan_id: { in: ids(planoUsadoId, vizinhaPlanoId) } } })
  await prisma.device_assignments.deleteMany({ where: { tenant_id: TENANT, device_id: { in: devices } } })
  await prisma.vehicles.deleteMany({ where: { id: { in: ids(...veiculos, vizinhaVeiculoId) } } })
  await prisma.devices.deleteMany({ where: { id: { in: devices } } })
  await prisma.clients.deleteMany({ where: { id: { in: ids(clienteId, vizinhaClienteId) } } })
  await prisma.plans.deleteMany({ where: { id: { in: ids(planoUsadoId, planoVazioId, planoCaroId, vizinhaPlanoId) } } })
  await prisma.contract_templates.deleteMany({ where: { id: { in: ids(modeloId) } } })
  if (vizinhaTenantId != null) {
    await prisma.users.deleteMany({ where: { tenant_id: vizinhaTenantId } })
    await prisma.tenants.deleteMany({ where: { id: vizinhaTenantId } })
  }
  await api.encerrar()
})

/** Acha o plano da fixture na resposta, sem depender da página em que caiu. */
async function buscar(query: string) {
  const r = await api.get(`/api/plans?search=${MARCA}&per_page=50${query}`, { token })
  expect(r.status).toBe(200)
  return r.json.data as Array<Record<string, unknown>>
}

describe('GET /plans — quantas placas usam cada plano', () => {
  it('separa placa VINCULADA de placa que FATURA', async () => {
    const lista = await buscar('')
    const usado = lista.find((p) => Number(p.id) === Number(planoUsadoId))
    expect(usado, 'o plano da fixture tem de estar na listagem').toBeTruthy()

    // Três vinculadas: a ativada, a montada-sem-ativar e a sem montagem.
    expect(usado!.placas).toBe(3)
    // Uma só fatura — e é esta diferença que a tela precisa mostrar. Se as
    // duas contagens fossem iguais, a contagem de faturando estaria ignorando
    // `ativado_em` ou `status`, e a tela prometeria o triplo da receita.
    expect(usado!.placas_faturando).toBe(1)
  })

  it('plano sem placa nenhuma vem com zero, e nao sem o campo', async () => {
    const lista = await buscar('')
    const vazio = lista.find((p) => Number(p.id) === Number(planoVazioId))
    // Zero EXPLÍCITO: campo ausente faria o cartão mostrar "nenhuma placa"
    // sem ter perguntado nada — que é diferente de ter perguntado e não achar.
    expect(vazio!.placas).toBe(0)
    expect(vazio!.placas_faturando).toBe(0)
  })

  it('nao soma a placa da empresa vizinha', async () => {
    const lista = await buscar('')
    // A vizinha tem uma placa num plano DELA, com o mesmo preço e a mesma
    // marca de nome. Uma consulta sem `tenant_id` a encontraria.
    expect(lista.map((p) => Number(p.tenant_id))).not.toContain(Number(vizinhaTenantId))
    const usado = lista.find((p) => Number(p.id) === Number(planoUsadoId))
    expect(usado!.placas).toBe(3)
  })
})

describe('GET /plans — a ordem da tabela de precos', () => {
  const nomes = (lista: Array<Record<string, unknown>>) => lista.map((p) => String(p.nome))

  it('o DEFAULT continua por nome', async () => {
    // O resto do painel (os seletores de plano da placa, do contrato e da
    // importação) depende desta ordem. Mudá-la para agradar uma tela mexeria
    // em telas que ninguém pediu.
    const lista = await buscar('')
    expect(nomes(lista)).toEqual([`${MARCA} A USADO`, `${MARCA} B VAZIO`, `${MARCA} C CARO`])
  })

  it('ordenar=menor_valor devolve do mais barato ao mais caro', async () => {
    const lista = await buscar('&ordenar=menor_valor')
    // B custa 30, A custa 70, C custa 150 — ordem diferente da alfabética de
    // propósito, senão o teste aprovaria uma ordenação que não mudou nada.
    expect(nomes(lista)).toEqual([`${MARCA} B VAZIO`, `${MARCA} A USADO`, `${MARCA} C CARO`])
  })

  it('ordenar=maior_valor devolve do mais caro ao mais barato', async () => {
    const lista = await buscar('&ordenar=maior_valor')
    expect(nomes(lista)).toEqual([`${MARCA} C CARO`, `${MARCA} A USADO`, `${MARCA} B VAZIO`])
  })

  it('ordenacao desconhecida e RECUSADA, e nao ignorada em silencio', async () => {
    // `ordenar` vira `ORDER BY` — valor vindo de fora tem de bater numa lista
    // fechada. E recusar é melhor que ignorar: ignorado, o painel mostraria
    // outra ordem sem dizer por quê.
    const r = await api.get('/api/plans?ordenar=valor%3B%20drop', { token })
    expect(r.status).toBe(422)
  })
})

describe('GET /plans/:id — a ficha', () => {
  it('traz o modelo de contrato pelo NOME e as placas que estao no plano', async () => {
    const r = await api.get(`/api/plans/${planoUsadoId}`, { token })
    expect(r.status).toBe(200)
    const f = r.json.data

    expect(f.modelo_contrato_nome).toBe(`${MARCA} MODELO`)
    expect(f.placas).toBe(3)
    expect(f.placas_faturando).toBe(1)
    expect(f.veiculos_nao_listados).toBe(0)

    expect(f.veiculos).toHaveLength(3)
    // O cliente vem junto: a pergunta depois de "quais placas" é sempre "de
    // quem são", porque é a quem avisar antes de mexer no preço.
    for (const v of f.veiculos) expect(v.cliente_nome).toBe(`${MARCA} CLIENTE`)
    expect(f.veiculos.filter((v: { faturando: boolean }) => v.faturando)).toHaveLength(1)
  })

  it('plano sem placa diz zero, com a lista vazia', async () => {
    const r = await api.get(`/api/plans/${planoVazioId}`, { token })
    expect(r.status).toBe(200)
    expect(r.json.data.placas).toBe(0)
    expect(r.json.data.veiculos).toEqual([])
    // Sem modelo de contrato o campo é `null`, e não o id cru: a ficha escreve
    // travessão, e "0" ou "null" como texto se leria como nome de modelo.
    expect(r.json.data.modelo_contrato_nome).toBeNull()
  })

  it('a ficha de um plano de OUTRA empresa da 404', async () => {
    // Não 403: o plano da vizinha não existe para esta empresa, e dizer
    // "proibido" confirmaria que ele existe.
    const r = await api.get(`/api/plans/${vizinhaPlanoId}`, { token })
    expect(r.status).toBe(404)
  })
})
