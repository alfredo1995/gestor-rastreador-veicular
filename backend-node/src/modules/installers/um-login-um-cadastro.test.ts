import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * UM LOGIN, UM CADASTRO de instalador.
 *
 * ─── O defeito replantado aqui ────────────────────────────────────────
 *
 * Medido em 07/10/2026, semeando a agenda da empresa de teste: um mesmo login
 * virou o acesso de DOIS cadastros — o antigo, com 33 ordens, e um novo, com
 * zero. Nenhuma das duas gravacoes era invalida por si, e nada deu erro.
 *
 * O prejuizo vem depois: `escopoDoTecnico` (core/escopo-do-dono.ts) resolve
 * "qual cadastro e o meu?" com um `findFirst` sem ordenacao. Com dois, o banco
 * escolhe — e as ordens do outro cadastro passam a responder 404 PARA O PROPRIO
 * TECNICO. Ele abre o celular e as visitas dele nao existem. Foi assim que a
 * conversa da ordem recusou o recado do tecnico na ordem dele mesmo.
 *
 * O teste vai pela ROTA, nas duas portas que gravam o vinculo (POST e PUT):
 * guarda que vive no servico e e exercitada so por chamada de funcao deixa de
 * valer no dia em que a rota para de chamar o servico
 * (`memory/testar-a-regra-nao-testa-a-porta`).
 *
 * E afirma TAMBEM o caso que nao e conflito: salvar o proprio cadastro
 * reenviando o `user_id` que ele ja tem. Sem essa afirmacao, a guarda poderia
 * nascer larga demais e travar a edicao de todo instalador que ja tem login —
 * o conserto viraria um defeito pior que o original.
 */

let api: ApiDeTeste
let tenantId: bigint
let usuario: bigint
let comLogin: bigint
let semLogin: bigint

const agora = () => new Date()
const MARCA = `UMLOGIN ${String(Date.now()).slice(-6)}`

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantId = BigInt(await tenantDeTeste())

  const u = await prisma.users.create({
    data: {
      tenant_id: tenantId, nome: `${MARCA} TECNICO`, email: `umlogin.${Date.now()}@teste.local`,
      senha: 'x', perfil: 'instalador', status: 'ativo', created_at: agora(), updated_at: agora(),
    },
    select: { id: true },
  })
  usuario = u.id

  const a = await prisma.installers.create({
    data: {
      tenant_id: tenantId, nome: `${MARCA} DONO DO LOGIN`, user_id: u.id,
      status: 'ativo', created_at: agora(), updated_at: agora(),
    },
    select: { id: true },
  })
  comLogin = a.id

  const b = await prisma.installers.create({
    data: {
      tenant_id: tenantId, nome: `${MARCA} SEM LOGIN`, user_id: null,
      status: 'ativo', created_at: agora(), updated_at: agora(),
    },
    select: { id: true },
  })
  semLogin = b.id
}, 60_000)

afterAll(async () => {
  // Apaga por MARCA, e nao so pelos tres ids: se a guarda falhar e a rota criar
  // o cadastro que ela devia recusar, essa linha sobraria no banco de teste e o
  // proximo arquivo herdaria o lixo (`memory/teste-nao-limpa-dado-compartilhado`).
  await prisma.installers.deleteMany({ where: { tenant_id: tenantId, nome: { startsWith: MARCA } } })
  await prisma.users.deleteMany({ where: { id: usuario } })
  await api.encerrar()
})

describe('um login pertence a um cadastro de instalador so', () => {
  it('recusa CRIAR um segundo cadastro com o login que ja e de outro', async () => {
    const r = await api.post('/api/installers', {
      nome: `${MARCA} SEGUNDO`, user_id: Number(usuario),
    })
    expect(r.status).toBe(422)
    // A mensagem precisa dizer QUAL cadastro esta no caminho: sem o nome, quem
    // recebe o 422 nao tem como descobrir onde desvincular.
    expect(String(r.json.message)).toContain('DONO DO LOGIN')

    const quantos = await prisma.installers.count({
      where: { tenant_id: tenantId, user_id: usuario },
    })
    // O 422 e so a resposta. Esta e a afirmacao que importa: o vinculo duplo
    // NAO existe no banco.
    expect(quantos).toBe(1)
  })

  it('recusa LIGAR um cadastro existente ao login que ja e de outro', async () => {
    const r = await api.put(`/api/installers/${semLogin}`, { user_id: Number(usuario) })
    expect(r.status).toBe(422)
    expect(String(r.json.message)).toContain('DONO DO LOGIN')

    const depois = await prisma.installers.findUnique({
      where: { id: semLogin }, select: { user_id: true },
    })
    expect(depois?.user_id).toBeNull()
  })

  it('deixa salvar o PROPRIO cadastro com o login que ele ja tem', async () => {
    const r = await api.put(`/api/installers/${comLogin}`, {
      user_id: Number(usuario), cidade: 'MARINGA',
    })
    expect(r.status).toBe(200)
    const depois = await prisma.installers.findUnique({
      where: { id: comLogin }, select: { user_id: true, cidade: true },
    })
    expect(String(depois?.user_id)).toBe(String(usuario))
    expect(depois?.cidade).toBe('MARINGA')
  })

  it('deixa o cadastro sem login receber um login proprio', async () => {
    const outro = await prisma.users.create({
      data: {
        tenant_id: tenantId, nome: `${MARCA} OUTRO`, email: `umlogin2.${Date.now()}@teste.local`,
        senha: 'x', perfil: 'instalador', status: 'ativo', created_at: agora(), updated_at: agora(),
      },
      select: { id: true },
    })
    try {
      const r = await api.put(`/api/installers/${semLogin}`, { user_id: Number(outro.id) })
      expect(r.status).toBe(200)
      const depois = await prisma.installers.findUnique({
        where: { id: semLogin }, select: { user_id: true },
      })
      expect(String(depois?.user_id)).toBe(String(outro.id))
    } finally {
      await prisma.installers.updateMany({ where: { id: semLogin }, data: { user_id: null } })
      await prisma.users.deleteMany({ where: { id: outro.id } })
    }
  })
})
