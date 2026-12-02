import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * O LOGIN QUE NASCE COM O VENDEDOR — pela ROTA.
 *
 * Medido em producao em 09/10/2026: 8 dos 16 vendedores nao tinham login, e
 * sem ele "Minhas Comissoes" so sabe dizer que a pessoa nao tem cadastro. O
 * caminho de ida (criar a conta em Usuarios liga o cadastro) existe desde
 * 26/09; este e o de volta.
 *
 * Vai pela rota porque sao tres camadas que podem engolir o campo em silencio
 * — o `z.object` do controlador DESCARTA chave desconhecida, o `pick` do
 * servico filtra o que chega ao Prisma, e a transacao decide se o que foi
 * gravado fica. Chamar o servico direto provaria a terceira e mentiria sobre
 * as duas primeiras (`memory/testar-a-regra-nao-testa-a-porta`).
 *
 * O teste da RECUSA e o mais importante dos quatro: ele afirma que o vendedor
 * NAO fica para tras quando o e-mail ja existe. Sem isso, quem corrigisse o
 * e-mail e salvasse de novo criaria o segundo cadastro da mesma pessoa.
 */
describe('o login que nasce com o vendedor', () => {
  let api: ApiDeTeste
  let tenantId: number
  const sufixo = String(Date.now()).slice(-7)
  const vendedores: bigint[] = []
  const contas: bigint[] = []

  const SENHA = 'Trilha#Verde2026'

  beforeAll(async () => {
    api = await subirApi()
    await api.autenticar()
    tenantId = await tenantDeTeste()
  })

  afterAll(async () => {
    if (vendedores.length) await prisma.sellers.deleteMany({ where: { id: { in: vendedores } } })
    if (contas.length) await prisma.users.deleteMany({ where: { id: { in: contas } } })
    await api.encerrar()
  })

  async function cadastrar(corpo: Record<string, unknown>) {
    const r = await api.post('/api/sellers', corpo)
    const id = r.json?.data?.id
    if (id) {
      vendedores.push(BigInt(id))
      const s = await prisma.sellers.findUnique({ where: { id: BigInt(id) }, select: { user_id: true } })
      if (s?.user_id) contas.push(s.user_id)
    }
    return r
  }

  it('o e-mail e a senha informados viram o login do vendedor', async () => {
    const email = `vend.${sufixo}@ensaio-login.local`
    const r = await cadastrar({
      nome: `VENDEDOR COM LOGIN ${sufixo}`, comissao: 7, login: { email, senha: SENHA },
    })
    expect(r.status, r.texto).toBe(201)

    const seller = await prisma.sellers.findUniqueOrThrow({ where: { id: BigInt(r.json.data.id) } })
    expect(seller.user_id, 'o vendedor nasceu sem o vinculo com a conta').not.toBeNull()

    const conta = await prisma.users.findUniqueOrThrow({ where: { id: seller.user_id! } })
    expect(conta.email).toBe(email)
    // O perfil e decidido pela TELA, nunca pelo corpo: aceitar `perfil` do
    // cliente deixaria o formulario de vendedor criar um admin.
    expect(conta.perfil).toBe('vendedor')
    expect(Number(conta.tenant_id)).toBe(tenantId)
    // A senha nao fica em claro nem igual ao que foi digitado.
    expect(conta.senha).not.toBe(SENHA)
    expect(conta.senha.startsWith('$2')).toBe(true)
    // O percentual da COMISSAO acompanha a conta: sem ele, o vendedor nasceria
    // com 0% na tela de Usuarios e as duas telas discordariam.
    expect(Number(conta.comissao)).toBe(7)

    // A resposta DIZ que o acesso nasceu junto: "Vendedor criado com sucesso"
    // descreve metade do que aconteceu, e a outra metade e justamente a que
    // alguem precisa repassar a quem vai entrar.
    expect(String(r.json.message)).toContain(email)
  })

  it('vendedor sem login continua nascendo sozinho', async () => {
    const antes = await prisma.users.count({ where: { tenant_id: BigInt(tenantId) } })
    const r = await cadastrar({ nome: `VENDEDOR SEM LOGIN ${sufixo}` })
    expect(r.status, r.texto).toBe(201)

    const seller = await prisma.sellers.findUniqueOrThrow({ where: { id: BigInt(r.json.data.id) } })
    expect(seller.user_id).toBeNull()
    expect(await prisma.users.count({ where: { tenant_id: BigInt(tenantId) } }), 'nasceu conta sem ninguem pedir')
      .toBe(antes)
  })

  it('e-mail ja usado recusa e NAO deixa o vendedor para tras', async () => {
    const email = `repetido.${sufixo}@ensaio-login.local`
    const primeiro = await cadastrar({ nome: `DONO DO EMAIL ${sufixo}`, login: { email, senha: SENHA } })
    expect(primeiro.status, primeiro.texto).toBe(201)

    const nome = `SEGUNDO DO MESMO EMAIL ${sufixo}`
    const r = await cadastrar({ nome, login: { email, senha: SENHA } })
    expect(r.status, r.texto).toBe(422)
    expect(String(r.json?.message)).toContain(email)

    const sobrou = await prisma.sellers.findMany({ where: { tenant_id: BigInt(tenantId), nome } })
    expect(sobrou, 'o e-mail foi recusado mas o vendedor ficou gravado').toHaveLength(0)
  })

  it('a edicao da acesso a quem ja estava cadastrado', async () => {
    const r = await cadastrar({ nome: `VENDEDOR ANTIGO ${sufixo}` })
    expect(r.status, r.texto).toBe(201)
    const id = BigInt(r.json.data.id)

    const email = `antigo.${sufixo}@ensaio-login.local`
    const edicao = await api.put(`/api/sellers/${id}`, { login: { email, senha: SENHA } })
    expect(edicao.status, edicao.texto).toBe(200)

    const seller = await prisma.sellers.findUniqueOrThrow({ where: { id } })
    expect(seller.user_id, 'a edicao nao ligou a conta ao cadastro').not.toBeNull()
    contas.push(seller.user_id!)
    const conta = await prisma.users.findUniqueOrThrow({ where: { id: seller.user_id! } })
    expect(conta.email).toBe(email)
    expect(conta.perfil).toBe('vendedor')
  })
})
