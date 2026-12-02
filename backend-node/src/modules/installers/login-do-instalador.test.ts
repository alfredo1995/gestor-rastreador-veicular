import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * O ACESSO AO APLICATIVO QUE NASCE COM O TECNICO — pela ROTA.
 *
 * Medido em producao em 09/10/2026: 9 dos 21 instaladores nao tinham login.
 * Sem conta ligada, `/agenda/me` devolve `installer: null` — o tecnico abre o
 * celular e nao ha visita nenhuma, sem erro em lugar nenhum.
 *
 * A ultima afirmacao e a que mais importa aqui: a conta criada por esta porta
 * fica ligada a UM cadastro so. Um login em dois cadastros faz
 * `escopoDoTecnico` escolher um deles com `findFirst` sem ordem, e as ordens
 * do outro passam a responder 404 para o proprio tecnico — o defeito que
 * `um-login-um-cadastro.test.ts` guarda pelo lado do `user_id` vindo do corpo.
 */
describe('o acesso que nasce com o instalador', () => {
  let api: ApiDeTeste
  let tenantId: number
  const sufixo = String(Date.now()).slice(-7)
  const cadastros: bigint[] = []
  const contas: bigint[] = []

  const SENHA = 'Trilha#Verde2026'

  beforeAll(async () => {
    api = await subirApi()
    await api.autenticar()
    tenantId = await tenantDeTeste()
  })

  afterAll(async () => {
    if (cadastros.length) await prisma.installers.deleteMany({ where: { id: { in: cadastros } } })
    if (contas.length) await prisma.users.deleteMany({ where: { id: { in: contas } } })
    await api.encerrar()
  })

  async function cadastrar(corpo: Record<string, unknown>) {
    const r = await api.post('/api/installers', corpo)
    const id = r.json?.data?.id
    if (id) {
      cadastros.push(BigInt(id))
      const i = await prisma.installers.findUnique({ where: { id: BigInt(id) }, select: { user_id: true } })
      if (i?.user_id) contas.push(i.user_id)
    }
    return r
  }

  it('o e-mail e a senha informados viram o acesso do tecnico', async () => {
    const email = `tec.${sufixo}@ensaio-login.local`
    const r = await cadastrar({
      nome: `TECNICO COM LOGIN ${sufixo}`, telefone: '(43) 99911-2233', login: { email, senha: SENHA },
    })
    expect(r.status, r.texto).toBe(201)

    const inst = await prisma.installers.findUniqueOrThrow({ where: { id: BigInt(r.json.data.id) } })
    expect(inst.user_id, 'o instalador nasceu sem o vinculo com a conta').not.toBeNull()

    const conta = await prisma.users.findUniqueOrThrow({ where: { id: inst.user_id! } })
    expect(conta.email).toBe(email)
    expect(conta.perfil).toBe('instalador')
    expect(Number(conta.tenant_id)).toBe(tenantId)
    expect(conta.senha.startsWith('$2')).toBe(true)

    // A resposta DIZ que o acesso nasceu junto.
    expect(String(r.json.message)).toContain(email)
  })

  it('a conta criada fica ligada a UM cadastro so', async () => {
    const email = `umso.${sufixo}@ensaio-login.local`
    const r = await cadastrar({ nome: `TECNICO UNICO ${sufixo}`, login: { email, senha: SENHA } })
    expect(r.status, r.texto).toBe(201)
    const inst = await prisma.installers.findUniqueOrThrow({ where: { id: BigInt(r.json.data.id) } })

    const quantos = await prisma.installers.count({
      where: { tenant_id: BigInt(tenantId), user_id: inst.user_id },
    })
    expect(quantos, 'o mesmo login ficou em mais de um cadastro de instalador').toBe(1)
  })

  it('e-mail ja usado recusa e NAO deixa o instalador para tras', async () => {
    const email = `repete.${sufixo}@ensaio-login.local`
    const primeiro = await cadastrar({ nome: `DONO DO EMAIL ${sufixo}`, login: { email, senha: SENHA } })
    expect(primeiro.status, primeiro.texto).toBe(201)

    const nome = `SEGUNDO DO MESMO EMAIL ${sufixo}`
    const r = await cadastrar({ nome, login: { email, senha: SENHA } })
    expect(r.status, r.texto).toBe(422)

    const sobrou = await prisma.installers.findMany({ where: { tenant_id: BigInt(tenantId), nome } })
    expect(sobrou, 'o e-mail foi recusado mas o instalador ficou gravado').toHaveLength(0)
  })

  it('a edicao da acesso a quem ja estava cadastrado', async () => {
    const r = await cadastrar({ nome: `TECNICO ANTIGO ${sufixo}` })
    expect(r.status, r.texto).toBe(201)
    const id = BigInt(r.json.data.id)

    const email = `antigo.tec.${sufixo}@ensaio-login.local`
    const edicao = await api.put(`/api/installers/${id}`, { login: { email, senha: SENHA } })
    expect(edicao.status, edicao.texto).toBe(200)

    const inst = await prisma.installers.findUniqueOrThrow({ where: { id } })
    expect(inst.user_id, 'a edicao nao ligou a conta ao cadastro').not.toBeNull()
    contas.push(inst.user_id!)
    expect((await prisma.users.findUniqueOrThrow({ where: { id: inst.user_id! } })).perfil).toBe('instalador')
  })
})
