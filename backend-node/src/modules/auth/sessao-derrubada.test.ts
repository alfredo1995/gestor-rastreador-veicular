import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, limparRateLimit, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'
import { FAIXA_RATE_LIMIT, geradorDeIp } from '../../test-support/enderecos-de-teste.js'

/**
 * SESSAO QUE SE PODE DERRUBAR, E CONTA QUE NINGUEM TRANCA (17/09/2026).
 *
 * Dois defeitos da analise, do mesmo lado do sistema:
 *
 *  1. Nao havia como revogar um token. `logout` so limpava o navegador e
 *     trocar a senha nao invalidava nada — e, como `/auth/refresh` assina um
 *     `iat` novo a cada renovacao, um token vazado valia PARA SEMPRE. Quem
 *     desconfiava de um acesso indevido nao tinha o que fazer: so desativar o
 *     usuario, suspender a empresa ou trocar `JWT_SECRET`, que derruba todos.
 *
 *  2. O limite de tentativas por E-MAIL era conferido antes da senha, entao
 *     qualquer pessoa da internet trancava a conta de qualquer outra com dez
 *     senhas erradas a cada quinze minutos — inclusive a do super_admin.
 */

const MARCA = 'SESSAO_DERRUBADA'
const SENHA = 'Qu@troVentos7413'
const SENHA_NOVA = 'M@rreta9period8'

let api: ApiDeTeste
let email: string
let userId: bigint
const novoIp = geradorDeIp(FAIXA_RATE_LIMIT)

/**
 * O campo e `access_token`. Com o nome errado, `token` fica `undefined` e a
 * chamada seguinte cai no token PADRAO da suite (o do admin) — e o teste passa
 * a exercitar a sessao errada. Foi o que aconteceu na primeira versao deste
 * arquivo: o logout derrubou a sessao do admin.
 */
async function entrar(senha = SENHA, ip = novoIp()): Promise<{ status: number; token: string }> {
  const r = await api.post('/api/auth/login', { email, senha }, { token: null, ip })
  const token = r.json?.data?.access_token
  if (r.status === 200) expect(typeof token, 'login sem access_token').toBe('string')
  return { status: r.status, token }
}

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  const sufixo = String(Date.now()).slice(-8)
  email = `sessao.${sufixo}@derrubada-teste.local`

  const r = await api.post('/api/users', {
    nome: `${MARCA} usuario`, email, senha: SENHA, perfil: 'suporte',
  })
  expect(r.status, r.texto.slice(0, 200)).toBe(201)
  userId = BigInt(r.json.data.id)
}, 60_000)

afterAll(async () => {
  if (userId) await prisma.users.deleteMany({ where: { id: userId } })
  await limparRateLimit(email)
  await api.encerrar()
})

describe('sair da conta derruba o token', () => {
  it('o token de antes do logout deixa de valer, e nao pode ser renovado', async () => {
    await limparRateLimit(email)
    const { status, token } = await entrar()
    expect(status).toBe(200)
    expect((await api.get('/api/auth/me', { token })).status).toBe(200)

    expect((await api.post('/api/auth/logout', {}, { token })).status).toBe(200)

    // Ate 17/09/2026 as duas linhas abaixo devolviam 200: o logout nao
    // invalidava nada, e o refresh ainda trocava o token por um novo.
    expect((await api.get('/api/auth/me', { token })).status).toBe(401)
    const renovado = await api.post('/api/auth/refresh', {}, { token })
    expect(renovado.status).toBe(401)
  })

  it('entrar de novo funciona normalmente depois de sair', async () => {
    // A revogacao vale ate o proximo segundo cheio (ver `agoraParaRevogacao`):
    // um login no MESMO segundo do logout nasceria invalido de proposito.
    await new Promise((r) => setTimeout(r, 1100))
    await limparRateLimit(email)
    const { status, token } = await entrar()
    expect(status).toBe(200)
    expect((await api.get('/api/auth/me', { token })).status).toBe(200)
  })
})

describe('trocar a senha derruba as sessoes', () => {
  it('o token emitido antes da troca deixa de valer', async () => {
    await limparRateLimit(email)
    const { token } = await entrar()
    expect((await api.get('/api/auth/me', { token })).status).toBe(200)

    // O admin redefine a senha pela tela de Usuarios.
    const r = await api.put(`/api/users/${Number(userId)}`, { senha: SENHA_NOVA })
    expect(r.status, r.texto.slice(0, 200)).toBe(200)

    expect((await api.get('/api/auth/me', { token })).status).toBe(401)

    await limparRateLimit(email)
    const depois = await entrar(SENHA_NOVA)
    expect(depois.status).toBe(200)
  })
})

describe('ninguem tranca a conta de ninguem', () => {
  it('dez senhas erradas de OUTRO IP nao impedem o dono de entrar', async () => {
    await limparRateLimit(email)
    const ipDoAtacante = novoIp()

    for (let i = 0; i < 10; i++) {
       
      await api.post('/api/auth/login',
        { email, senha: 'chute-errado-' + i }, { token: null, ip: ipDoAtacante })
    }

    // O atacante queimou a propria cota...
    const dele = await api.post('/api/auth/login',
      { email, senha: SENHA_NOVA }, { token: null, ip: ipDoAtacante })
    expect(dele.status).toBe(429)

    // ...e o dono, de outro IP, entra normalmente. Ate 17/09/2026 isto era 429:
    // o limite era so por e-mail, e dez requisicoes trancavam qualquer conta.
    const dono = await entrar(SENHA_NOVA)
    expect(dono.status, 'o dono da conta nao pode ser trancado por terceiros').toBe(200)
  })
})
