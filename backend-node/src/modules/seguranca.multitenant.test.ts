import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../test-support/api.js'
import { criarTenantVizinho, removerTenantVizinho, type TenantVizinho } from '../test-support/dois-tenants.js'
import { itensDa } from '../test-support/contrato-crud.js'
import { prisma } from '../config/database.js'
import { encode } from '../core/jwt.js'

/**
 * Isolamento entre tenants — IDOR / BOLA / Broken Access Control.
 *
 * Cria uma SEGUNDA empresa completa e tenta, com o token da primeira, ler,
 * alterar e apagar os registros dela trocando o id na URL. E o teste que
 * so faz sentido com dois tenants no banco: com um so, qualquer consulta
 * "passa" e o vazamento fica invisivel.
 *
 * As chamadas vao direto na API, sem passar pelo frontend — esconder botao
 * nao e controle de acesso.
 */

let api: ApiDeTeste
let vizinho: TenantVizinho
let tenantA: number

/** Um acesso negado corretamente responde 403 (sem permissao) ou 404 (nao existe para voce). */
const NEGADO = [403, 404]

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()               // token do tenant A (admin do seed)
  tenantA = await tenantDeTeste()
  vizinho = await criarTenantVizinho() // tenant B, com dados proprios
})

afterAll(async () => {
  await removerTenantVizinho(vizinho)
  await api.encerrar()
})

describe('leitura cruzada entre tenants (IDOR em GET)', () => {
  for (const [recurso, _] of Object.entries({
    clients: 1, vehicles: 1, devices: 1, chips: 1, invoices: 1,
    'service-orders': 1, sellers: 1, installers: 1, expenses: 1,
    plans: 1, 'support-tickets': 1, users: 1,
  })) {
    it(`nao devolve ${recurso} do outro tenant pelo id direto`, async () => {
      const id = vizinho.recursos[recurso]!
      const r = await api.get(`/api/${recurso}/${id}`)
      expect(NEGADO, `GET /api/${recurso}/${id} devolveu ${r.status}`).toContain(r.status)
    })
  }
})

describe('escrita cruzada entre tenants (IDOR em PUT e DELETE)', () => {
  for (const recurso of ['clients', 'vehicles', 'devices', 'invoices', 'service-orders', 'sellers', 'expenses', 'plans']) {
    it(`nao altera ${recurso} do outro tenant`, async () => {
      const id = vizinho.recursos[recurso]!
      const r = await api.put(`/api/${recurso}/${id}`, { nome: 'INVADIDO', descricao: 'INVADIDO' })
      expect(NEGADO, `PUT /api/${recurso}/${id} devolveu ${r.status}`).toContain(r.status)
    })
  }

  it('nao apaga cliente do outro tenant, nem com o corpo valido', async () => {
    // DELETE /clients/:id exige `motivo`. Sem ele a resposta e 422 pela
    // validacao, o que mascara a checagem de autorizacao — entao o teste
    // envia o corpo COMPLETO e valido, para chegar de fato na autorizacao.
    const id = vizinho.recursos.clients!
    const r = await api.chamar('DELETE', `/api/clients/${id}`, {
      body: { motivo_tipo: 'outros', motivo_detalhe: 'tentativa de invasao' },
    })
    expect(NEGADO, `DELETE com corpo valido devolveu ${r.status}`).toContain(r.status)

    const aindaExiste = await prisma.clients.findUnique({ where: { id } })
    expect(aindaExiste, 'o cliente do outro tenant foi APAGADO').not.toBeNull()
  })

  it('DELETE sem corpo nao permite enumerar ids validos', async () => {
    // A validacao do corpo roda ANTES de qualquer consulta ao banco, entao a
    // resposta e a mesma para id do vizinho, id proprio e id inexistente.
    // Isso e desejavel: se os status divergissem, daria para mapear quais ids
    // existem so observando o codigo de retorno.
    const [doVizinho, inexistente, proprio] = await Promise.all([
      api.delete(`/api/clients/${vizinho.recursos.clients}`),
      api.delete('/api/clients/99999999'),
      api.delete('/api/clients/1'),
    ])
    expect(doVizinho.status).toBe(422)
    expect(inexistente.status).toBe(422)
    expect(proprio.status).toBe(422)
    expect(doVizinho.json.message).toBe(inexistente.json.message)
  })
})

describe('vazamento nas listagens', () => {
  for (const recurso of ['clients', 'vehicles', 'devices', 'invoices', 'service-orders', 'sellers', 'expenses']) {
    it(`a listagem de ${recurso} nao inclui registros do outro tenant`, async () => {
      const r = await api.get(`/api/${recurso}?per_page=100`)
      expect(r.status).toBe(200)
      const ids = itensDa(r.json).map((x: any) => String(x?.id))
      expect(ids).not.toContain(String(vizinho.recursos[recurso]))
    })
  }
})

describe('subrecursos e rotas aninhadas', () => {
  it('nao lista veiculos de cliente do outro tenant', async () => {
    const r = await api.get(`/api/clients/${vizinho.recursos.clients}/vehicles`)
    if (r.status === 200) {
      // Se responder 200, ao menos nao pode devolver dado do vizinho.
      expect(itensDa(r.json)).toHaveLength(0)
    } else {
      expect(NEGADO).toContain(r.status)
    }
  })

  it('nao lista faturas de cliente do outro tenant', async () => {
    const r = await api.get(`/api/clients/${vizinho.recursos.clients}/payments`)
    if (r.status === 200) expect(itensDa(r.json)).toHaveLength(0)
    else expect(NEGADO).toContain(r.status)
  })

  it('nao acessa historico de cliente do outro tenant', async () => {
    const r = await api.get(`/api/clients/${vizinho.recursos.clients}/history`)
    if (r.status === 200) expect(itensDa(r.json)).toHaveLength(0)
    else expect(NEGADO).toContain(r.status)
  })

  it('nao calcula encargos de fatura do outro tenant', async () => {
    const r = await api.get(`/api/invoices/${vizinho.recursos.invoices}/calculate`)
    expect(NEGADO).toContain(r.status)
  })
})

describe('tenant forjado no token', () => {
  it('ignora o tenant_id do token — o real vem do banco', async () => {
    // Token do usuario A, mas dizendo pertencer ao tenant B.
    const uA = await prisma.users.findFirst({
      where: { email: 'admin@rastor.com.br' }, select: { id: true },
    })
    const forjado = await encode({
      sub: Number(uA!.id),
      tenant_id: Number(vizinho.tenantId),
      perfil: 'admin',
    })

    const r = await api.get('/api/clients?per_page=100', { token: forjado })
    if (r.status === 200) {
      const ids = itensDa(r.json).map((x: any) => String(x?.id))
      expect(ids, 'o tenant_id do token foi respeitado — vazou dado do outro tenant')
        .not.toContain(String(vizinho.recursos.clients))
    } else {
      expect(NEGADO).toContain(r.status)
    }
  })

  it('usuario do tenant B nao enxerga dados do tenant A', async () => {
    // Caminho inverso: entra como a outra empresa e tenta ler o tenant 1.
    const login = await api.post('/api/auth/login',
      { email: vizinho.email, senha: vizinho.senha }, { token: null })
    expect(login.status, 'usuario do tenant vizinho deveria conseguir logar').toBe(200)
    const tokenB = login.json.data.access_token

    const clienteA = await prisma.clients.findFirst({
      where: { tenant_id: BigInt(tenantA) }, select: { id: true },
    })
    const r = await api.get(`/api/clients/${clienteA!.id}`, { token: tokenB })
    expect(NEGADO, `tenant B leu cliente do tenant A (HTTP ${r.status})`).toContain(r.status)
  })
})

describe('rotas administrativas', () => {
  it('admin de tenant nao acessa a lista de empresas', async () => {
    const r = await api.get('/api/admin/tenants')
    expect(r.status).toBe(403)
  })

  it('admin de tenant nao acessa estatisticas da plataforma', async () => {
    const r = await api.get('/api/admin/stats')
    expect(r.status).toBe(403)
  })

  it('admin de tenant nao altera outra empresa', async () => {
    const r = await api.put(`/api/admin/tenants/${vizinho.tenantId}`, { empresa_nome: 'INVADIDO' })
    expect(r.status).toBe(403)
  })
})

/**
 * Dois buracos encontrados na revisao de 19/08/2026. Os testes acima nao os
 * pegavam porque nenhum deles cobria estes dois modulos: `device-models` nao
 * esta na lista de recursos do fixture, e `vehicle-assembly` recebe os ids no
 * CORPO da requisicao, nao na URL — que e onde a varredura por id olhava.
 */
describe('modelos de rastreador (IDOR encontrado em 19/08/2026)', () => {
  let modeloDoVizinho: bigint
  let modeloGlobal: bigint | null = null

  beforeAll(async () => {
    const agora = new Date()
    const m = await prisma.device_models.create({
      data: {
        tenant_id: vizinho.tenantId, nome: 'MODELO SIGILOSO DO VIZINHO',
        fabricante: 'CONFIDENCIAL', status: 'ativo', created_at: agora, updated_at: agora,
      },
    })
    modeloDoVizinho = m.id

    // O catalogo padrao (tenant_id NULL) e leitura para todos, mas ninguem
    // pode edita-lo: um tenant renomeando o GT06N afetaria os outros.
    const g = await prisma.device_models.findFirst({ where: { tenant_id: null }, select: { id: true } })
    modeloGlobal = g?.id ?? null
  })

  afterAll(async () => {
    await prisma.device_models.deleteMany({ where: { id: modeloDoVizinho } })
  })

  it('nao mostra o modelo de outra empresa', async () => {
    const r = await api.get(`/api/device-models/${modeloDoVizinho}`)
    expect(NEGADO, `GET devolveu ${r.status}`).toContain(r.status)
  })

  it('nao edita o modelo de outra empresa', async () => {
    const r = await api.put(`/api/device-models/${modeloDoVizinho}`, { nome: 'INVADIDO' })
    expect(NEGADO, `PUT devolveu ${r.status}`).toContain(r.status)

    const depois = await prisma.device_models.findUnique({ where: { id: modeloDoVizinho } })
    expect(depois?.nome).toBe('MODELO SIGILOSO DO VIZINHO')
  })

  it('nao apaga o modelo de outra empresa', async () => {
    const r = await api.delete(`/api/device-models/${modeloDoVizinho}`)
    expect(NEGADO, `DELETE devolveu ${r.status}`).toContain(r.status)
    expect(await prisma.device_models.findUnique({ where: { id: modeloDoVizinho } })).not.toBeNull()
  })

  it('le o catalogo padrao, mas nao pode altera-lo', async () => {
    if (!modeloGlobal) return
    const leitura = await api.get(`/api/device-models/${modeloGlobal}`)
    expect(leitura.status, 'o catalogo global deve ser legivel').toBe(200)

    const escrita = await api.put(`/api/device-models/${modeloGlobal}`, { nome: 'INVADIDO' })
    expect(NEGADO, `PUT no catalogo global devolveu ${escrita.status}`).toContain(escrita.status)
  })
})

describe('montagem de veiculo (IDOR encontrado em 19/08/2026)', () => {
  it('nao monta com veiculo, rastreador ou chip de outra empresa', async () => {
    const r = await api.post('/api/vehicle-assembly', {
      vehicle_id: Number(vizinho.recursos.vehicles),
      device_id: Number(vizinho.recursos.devices),
      chip_id: Number(vizinho.recursos.chips),
      data_instalacao: '2026-08-19',
    })
    expect(NEGADO, `POST devolveu ${r.status}`).toContain(r.status)

    // O estrago que o defeito causava: gravar status no rastreador e no chip
    // do vizinho, e devolver placa, IMEI e ICCID dele na resposta.
    const rastreador = await prisma.devices.findUnique({ where: { id: vizinho.recursos.devices } })
    expect(rastreador?.status).toBe('estoque')
    const chip = await prisma.chips.findUnique({ where: { id: vizinho.recursos.chips } })
    expect(chip?.status).toBe('disponivel')
    expect(r.texto).not.toMatch(/CONFIDENCIAL|SIGILO/i)

    const montagem = await prisma.device_assignments.findFirst({
      where: { device_id: vizinho.recursos.devices },
    })
    expect(montagem, 'nenhuma montagem pode ter sido criada').toBeNull()
  })

  it('nao monta misturando veiculo proprio com rastreador alheio', async () => {
    const meuVeiculo = await prisma.vehicles.findFirst({
      where: { tenant_id: BigInt(tenantA) }, select: { id: true },
    })
    if (!meuVeiculo) return

    const r = await api.post('/api/vehicle-assembly', {
      vehicle_id: Number(meuVeiculo.id),
      device_id: Number(vizinho.recursos.devices),
      data_instalacao: '2026-08-19',
    })
    expect(NEGADO, `POST misto devolveu ${r.status}`).toContain(r.status)
  })
})

/**
 * FK vinda do CORPO da requisicao — a terceira variante da mesma omissao.
 *
 * Os testes acima varrem id na URL. Estes cobrem o outro caminho: gravar no
 * proprio registro um `user_id` / `client_id` / `operadora_id` de outra
 * empresa e, com isso, fazer a listagem devolver o nome resolvido pelo JOIN —
 * um oraculo enumeravel de nome, e-mail e ICCID.
 */
describe('FK de outra empresa no corpo (encontrado em 19/08/2026)', () => {
  it('vendedor nao aceita user_id de outra empresa', async () => {
    const r = await api.post('/api/sellers', {
      nome: 'Vendedor de teste', comissao: 5,
      user_id: Number(vizinho.recursos.users),
    })
    expect(NEGADO, `POST devolveu ${r.status}`).toContain(r.status)
    expect(r.texto).not.toMatch(/ISOLAMENTO_TESTE/i)
  })

  it('instalador nao aceita user_id de outra empresa', async () => {
    const r = await api.post('/api/installers', {
      nome: 'Instalador de teste',
      user_id: Number(vizinho.recursos.users),
    })
    expect(NEGADO, `POST devolveu ${r.status}`).toContain(r.status)
  })

  it('ticket de suporte nao aceita client_id de outra empresa', async () => {
    const r = await api.post('/api/support-tickets', {
      client_id: Number(vizinho.recursos.clients),
      assunto: 'teste', descricao: 'teste',
    })
    expect(NEGADO, `POST devolveu ${r.status}`).toContain(r.status)
  })

  it('notificacao nao aceita client_id de outra empresa', async () => {
    const r = await api.post('/api/notifications', {
      client_id: Number(vizinho.recursos.clients),
      tipo: 'email', mensagem: 'teste',
    })
    expect(NEGADO, `POST devolveu ${r.status}`).toContain(r.status)
  })

  it('vinculo de rastreador nao aceita chip de outra empresa', async () => {
    const meuVeiculo = await prisma.vehicles.findFirst({
      where: { tenant_id: BigInt(tenantA) }, select: { id: true },
    })
    const meuDevice = await prisma.devices.findFirst({
      where: { tenant_id: BigInt(tenantA) }, select: { id: true },
    })
    if (!meuVeiculo || !meuDevice) return

    const r = await api.post(`/api/devices/${meuDevice.id}/assign`, {
      vehicle_id: Number(meuVeiculo.id),
      chip_id: Number(vizinho.recursos.chips),
      data_instalacao: '2026-08-19',
    })
    expect(NEGADO, `POST devolveu ${r.status}`).toContain(r.status)

    const vinculo = await prisma.device_assignments.findFirst({
      where: { chip_id: vizinho.recursos.chips },
    })
    expect(vinculo, 'nenhum vinculo pode ter sido criado com o chip do vizinho').toBeNull()
  })
})
