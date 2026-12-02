import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../test-support/api.js'
import { prisma } from '../config/database.js'
import { encode } from '../core/jwt.js'

/**
 * O VENDEDOR NÃO TEM PODER DE ADMIN.
 *
 * Pedido do dono em 07/10/2026, depois de ver o roteiro dele: "o vendedor não
 * deve ter acesso sobre ele creditar, pagar; ele só visualiza e faz os seus
 * cadastros, ver suas comissões, seus clientes etc.".
 *
 * ─── O que estava aberto, e o que não estava ──────────────────────────
 *
 * As ROTAS já recusavam os três atos deste teste — creditar indicação (admin),
 * pagar comissão (admin/financeiro) e excluir cliente (admin/financeiro). O
 * que estava aberto era a TELA: "Creditar" aparecia no cartão de Indicações e
 * a lixeira no cartão de Clientes, para quem tem as duas no menu. O vendedor
 * clicava, confirmava num modal que ainda pede motivo, e levava 403.
 *
 * Botão que só existe para dar erro é pior que botão nenhum — ensina que o
 * sistema não funciona, e some com a confiança no resto da tela.
 *
 * ─── Por que o teste existe, se o conserto foi na tela ────────────────
 *
 * Porque esconder o botão NÃO é a trava: a trava é o servidor recusar
 * (`memory/testar-a-regra-nao-testa-a-porta`). Quem um dia acrescentar
 * 'vendedor' a um desses `requireProfile` — para "resolver" um chamado —
 * reabre o buraco com a tela já escondida, que é a pior combinação: ninguém vê
 * e ninguém percebe. Este arquivo bate na ROTA, com o token dele.
 *
 * E afirma também o que ele PODE, no mesmo lugar: cadastrar cliente, ver a
 * carteira e ler as próprias comissões. Guarda que só diz "não" acaba sendo
 * afrouxada pelo caminho mais curto no dia em que apertar.
 */

let api: ApiDeTeste
let tenantA: number
let tokenVendedor: string
let vendedorId: bigint
let sellerId: bigint
let outroSellerId: bigint
const usuarios: bigint[] = []
const sellers: bigint[] = []
const clientes: bigint[] = []
const fechamentos: bigint[] = []

const agora = () => new Date()
const MARCA = `VENDA ${String(Date.now()).slice(-6)}`

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantA = await tenantDeTeste()
  const t = BigInt(tenantA)

  const u = await prisma.users.create({
    data: {
      tenant_id: t, nome: `${MARCA} VENDEDOR`, email: `vendedor.${Date.now()}@teste.local`,
      senha: 'nao-usada', perfil: 'vendedor', status: 'ativo', created_at: agora(), updated_at: agora(),
    },
    select: { id: true },
  })
  vendedorId = u.id
  usuarios.push(u.id)
  tokenVendedor = await encode({ sub: Number(u.id), tenant_id: tenantA, perfil: 'vendedor' })

  // O cadastro de vendedor DELE (é por `sellers.user_id` que "Minhas
  // Comissões" encontra o percentual e as comissões).
  const s = await prisma.sellers.create({
    data: {
      tenant_id: t, nome: `${MARCA} VENDEDOR`, user_id: u.id, comissao: 10,
      status: 'ativo', created_at: agora(), updated_at: agora(),
    },
    select: { id: true },
  })
  sellerId = s.id
  sellers.push(s.id)

  // E o de um COLEGA, que ele não pode olhar.
  const outro = await prisma.sellers.create({
    data: {
      tenant_id: t, nome: `${MARCA} COLEGA`, comissao: 10,
      status: 'ativo', created_at: agora(), updated_at: agora(),
    },
    select: { id: true },
  })
  outroSellerId = outro.id
  sellers.push(outro.id)
}, 60_000)

afterAll(async () => {
  if (fechamentos.length) await prisma.payouts.deleteMany({ where: { id: { in: fechamentos } } })
  if (clientes.length) await prisma.clients.deleteMany({ where: { id: { in: clientes } } })
  if (sellers.length) await prisma.sellers.deleteMany({ where: { id: { in: sellers } } })
  if (usuarios.length) await prisma.users.deleteMany({ where: { id: { in: usuarios } } })
  await api.encerrar()
})

/**
 * FUNCAO, e nao constante.
 *
 * `const comoVendedor = { token: tokenVendedor }` no topo do arquivo e avaliado
 * quando o MODULO carrega — antes do `beforeAll` —, e `tokenVendedor` ainda e
 * `undefined` ali. O helper trata `undefined` como "use o token padrao", que e
 * o do ADMIN: os cinco testes passariam a bater como administrador e a guarda
 * inteira ficaria verde por engano. Foi o que aconteceu na primeira rodada.
 */
const comoVendedor = () => ({ token: tokenVendedor })

describe('o vendedor cadastra e olha — e nao administra', () => {
  it('NAO paga comissao', async () => {
    // A porta mudou de lugar em 09/10/2026, e este teste mudou com ela.
    //
    // Antes batia em `POST /sellers/:id/commissions/pay`, o botao "$" da tela
    // de Vendedores. Essa rota foi REMOVIDA — era a segunda porta de pagamento
    // da mesma comissao, ver `payouts/comissao-nao-paga-duas-vezes.test.ts`.
    // Apontada para la, a guarda passaria a provar um 404, que e verde por
    // ausencia: nao diria nada sobre o perfil.
    //
    // Hoje quem quita comissao e o fechamento, e e nele que o vendedor tem de
    // esbarrar. Pagar a propria comissao e o conflito de interesse mais direto
    // que esta base permite escrever.
    const fechamento = await prisma.payouts.create({
      data: {
        tenant_id: BigInt(tenantA), tipo: 'vendedor', pessoa_id: sellerId,
        pessoa_origem: 'sellers', pessoa_nome: `${MARCA} VENDEDOR`,
        periodo: '2026-05', valor_total: 100, valor_pago: 0, status: 'pendente',
        ciclo: 'mensal', created_at: agora(), updated_at: agora(),
      },
      select: { id: true },
    })
    fechamentos.push(fechamento.id)

    const r = await api.put(
      `/api/payouts/${Number(fechamento.id)}`,
      { status: 'pago', valor_pago: 100 },
      comoVendedor()
    )
    expect(r.status, 'o vendedor quitou o proprio fechamento').toBe(403)

    const depois = await prisma.payouts.findUniqueOrThrow({
      where: { id: fechamento.id }, select: { status: true },
    })
    expect(depois.status, 'o 403 veio depois de o dado ja ter mudado').toBe('pendente')
  })

  it('NAO credita indicacao', async () => {
    // O id não precisa existir: o perfil é barrado ANTES de a indicação ser
    // procurada, e é isso que se quer provar.
    const r = await api.post('/api/referrals/999999/credit', { valor: 50 }, comoVendedor())
    expect(r.status, 'creditar recompensa e mexer em dinheiro de cliente').toBe(403)
  })

  it('NAO exclui nem inativa cliente', async () => {
    const criado = await api.post('/api/clients', {
      nome: `${MARCA} CLIENTE`, cpf_cnpj: null, telefone: '44999990000',
    }, comoVendedor())
    expect(criado.status, `o vendedor precisa conseguir cadastrar: ${criado.texto.slice(0, 160)}`).toBe(201)
    const id = Number(criado.json.data.id)
    clientes.push(BigInt(id))

    expect((await api.delete(`/api/clients/${id}`, comoVendedor())).status).toBe(403)
    expect((await api.post(`/api/clients/${id}/inactivate`, { motivo: 'teste' }, comoVendedor())).status).toBe(403)

    const aindaExiste = await prisma.clients.findFirst({ where: { id: BigInt(id) }, select: { status: true } })
    expect(aindaExiste, 'o cliente foi apagado mesmo com 403').toBeTruthy()
    expect(aindaExiste?.status).toBe('ativo')
  })

  it('NAO cria nem edita vendedor — nem o proprio percentual', async () => {
    expect((await api.post('/api/sellers', { nome: `${MARCA} NOVO` }, comoVendedor())).status).toBe(403)
    // O caso que o 16/09/2026 fechou: subir a propria comissao para 100%.
    expect((await api.put(`/api/sellers/${sellerId}`, { comissao: 100 }, comoVendedor())).status).toBe(403)

    const meu = await prisma.sellers.findUnique({ where: { id: sellerId }, select: { comissao: true } })
    expect(Number(meu?.comissao), 'o vendedor mudou a propria comissao').toBe(10)
  })

  it('NAO le a comissao do colega — e le a dele', async () => {
    const doColega = await api.get(`/api/sellers/${outroSellerId}/commissions`, comoVendedor())
    expect(doColega.status, 'o vendedor leu a comissao de outro').toBe(404)

    const minhas = await api.get(`/api/sellers/${sellerId}/commissions`, comoVendedor())
    expect(minhas.status, 'o vendedor precisa ver as comissoes dele').toBe(200)

    // A lista de vendedores devolve SO ele: é dela que a tela tira "qual é o
    // meu cadastro", e trazer a dos colegas entregaria o percentual de cada um.
    const lista = await api.get('/api/sellers?per_page=100', comoVendedor())
    expect(lista.status).toBe(200)
    const nomes = (lista.json.data as Array<{ user_id: number | null }>)
    expect(nomes.length, 'a lista de vendedores trouxe mais que o proprio').toBe(1)
    expect(String(nomes[0].user_id)).toBe(String(vendedorId))
  })
})
