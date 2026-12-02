import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * A lista de Instaladores diz quem consegue abrir a ordem no celular.
 *
 * O cadastro e o login sao duas coisas, e ate 29/09/2026 a diferenca nao
 * aparecia em lugar nenhum do painel: dava para atribuir uma OS a um tecnico
 * que nunca conseguiria abri-la — a lista dele esconde (o escopo esta certo) e
 * a conferencia de transmissao responde 404. Nada da erro.
 *
 * `acesso_app` e o que a coluna "Acesso" imprime. Este teste existe porque ele
 * e derivado no SERVICO, e nao uma coluna do banco: uma limpeza que devolvesse
 * `items` cru tiraria a coluna da tela sem quebrar nada, sem erro e sem teste
 * vermelho — o campo sumiria e o painel voltaria a nao contar essa diferenca.
 *
 * NAO se afirma sobre `user_id` aqui: o que a pessoa precisa ler e a resposta,
 * e nao o numero. Afirmar sobre o id deixaria passar a troca do texto por algo
 * ilegivel.
 */

let api: ApiDeTeste
let semLogin: bigint
let comLogin: bigint
let usuario: bigint

const agora = () => new Date()
const MARCA = `ACESSO ${String(Date.now()).slice(-6)}`

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  const tenantId = BigInt(await tenantDeTeste())

  const u = await prisma.users.create({
    data: {
      tenant_id: tenantId, nome: `${MARCA} COM`, email: `acesso.${Date.now()}@teste.local`,
      senha: 'x', perfil: 'instalador', status: 'ativo', created_at: agora(), updated_at: agora(),
    },
    select: { id: true },
  })
  usuario = u.id

  const a = await prisma.installers.create({
    data: { tenant_id: tenantId, nome: `${MARCA} COM`, user_id: u.id, status: 'ativo', created_at: agora(), updated_at: agora() },
    select: { id: true },
  })
  comLogin = a.id

  const b = await prisma.installers.create({
    data: { tenant_id: tenantId, nome: `${MARCA} SEM`, user_id: null, status: 'ativo', created_at: agora(), updated_at: agora() },
    select: { id: true },
  })
  semLogin = b.id
}, 60_000)

afterAll(async () => {
  await prisma.installers.deleteMany({ where: { id: { in: [comLogin, semLogin] } } })
  await prisma.users.deleteMany({ where: { id: usuario } })
  await api.encerrar()
})

describe('a lista de instaladores mostra quem tem acesso', () => {
  it('separa "Com login" de "Sem login" na mesma lista', async () => {
    const r = await api.get('/api/installers?per_page=1000&search=' + encodeURIComponent(MARCA))
    expect(r.status).toBe(200)

    const achar = (id: bigint) => r.json.data.find((i: { id: number }) => String(i.id) === String(id))
    // Sem esta afirmacao, os dois `expect` abaixo passariam por vacuidade se a
    // busca nao encontrasse nada — a guarda cega que este projeto ja pegou.
    expect(achar(comLogin), 'o instalador com login sumiu da lista').toBeDefined()
    expect(achar(semLogin), 'o instalador sem login sumiu da lista').toBeDefined()

    expect(achar(comLogin).acesso_app).toBe('Com login')
    expect(achar(semLogin).acesso_app).toBe('Sem login')
  })
})
