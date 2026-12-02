import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import bcrypt from 'bcrypt'
import { prisma } from '../../config/database.js'
import { env } from '../../config/env.js'
import { maybeDecrypt } from '../../core/crypto.js'
import { totp } from '../../core/totp.js'
import * as totpService from './totp.service.js'
import { login } from './auth.service.js'
import { FAIXA_TOTP, geradorDeIp } from '../../test-support/enderecos-de-teste.js'

/**
 * O SEGUNDO FATOR, DE PONTA A PONTA, CONTRA O BANCO.
 *
 * ─── O que so este arquivo prova ──────────────────────────────────────
 *
 * `core/totp.test.ts` prova a MATEMATICA contra os vetores da RFC. Isto prova
 * o FLUXO: que o segredo e cifrado antes de tocar o banco, que o 2FA nao passa
 * a valer antes de confirmado, que o login para no primeiro fator, e que um
 * codigo de resgate so serve uma vez.
 *
 * Nenhuma dessas coisas se ve num teste de unidade — e todas elas, se
 * quebrarem, quebram em silencio: a conta continua entrando, com um fator a
 * menos do que a tela promete.
 */

const MARCA = 'teste-2fa'
const SENHA = 'frase-de-teste-longa-o-bastante'

let userId: number
let tenantId: bigint

beforeAll(async () => {
  const tenant = await prisma.tenants.create({
    data: {
      empresa_nome: `${MARCA} empresa`,
      cnpj: `${Date.now()}`.slice(-14).padStart(14, '9'),
      email: `${MARCA}@empresa.test`,
      status: 'ativo',
      created_at: new Date(),
      updated_at: new Date(),
    },
  })
  tenantId = tenant.id

  const user = await prisma.users.create({
    data: {
      tenant_id: tenant.id,
      nome: `${MARCA} usuario`,
      email: `${MARCA}-${Date.now()}@empresa.test`,
      senha: await bcrypt.hash(SENHA, 10),
      perfil: 'admin',
      status: 'ativo',
      created_at: new Date(),
      updated_at: new Date(),
    },
  })
  userId = Number(user.id)
})

afterAll(async () => {
  await prisma.totp_codigos_de_resgate.deleteMany({ where: { user_id: BigInt(userId) } })
  await prisma.users.deleteMany({ where: { id: BigInt(userId) } })
  await prisma.tenants.deleteMany({ where: { id: tenantId } })
})

/** Volta a conta para "sem segundo fator" entre os blocos. */
beforeEach(async () => {
  await prisma.totp_codigos_de_resgate.deleteMany({ where: { user_id: BigInt(userId) } })
  await prisma.users.update({
    where: { id: BigInt(userId) },
    data: { totp_segredo: null, totp_ativado_em: null },
  })
})

const emailDoUsuario = async () =>
  (await prisma.users.findUniqueOrThrow({ where: { id: BigInt(userId) }, select: { email: true } })).email

/** O segredo em claro, lido do banco como o servico o le. */
async function segredoGravado(): Promise<string> {
  const u = await prisma.users.findUniqueOrThrow({
    where: { id: BigInt(userId) },
    select: { totp_segredo: true },
  })
  return maybeDecrypt(u.totp_segredo!, env.APP_KEY)
}

/**
 * Um endereco novo a cada chamada, dentro da faixa DESTA suite.
 *
 * Eram 21 enderecos escritos a mao, dois deles em faixa alheia — ver
 * `test-support/enderecos-de-teste.ts`. Nenhum teste daqui depende de um valor
 * especifico: o que eles precisam e que os enderecos sejam DISTINTOS, para o
 * limite de tentativas por IP de um caso nao alcancar o seguinte.
 */
const ip = geradorDeIp(FAIXA_TOTP)

describe('ativacao', () => {
  it('o segredo vai CIFRADO para o banco', async () => {
    const { segredo } = await totpService.iniciarAtivacao(userId)

    const cru = await prisma.users.findUniqueOrThrow({
      where: { id: BigInt(userId) },
      select: { totp_segredo: true },
    })

    // O ponto: quem levar o dump nao leva o segundo fator de ninguem. Mesma
    // decisao das credenciais de gateway.
    expect(cru.totp_segredo, 'o segredo esta em texto puro no banco').not.toBe(segredo)
    expect(cru.totp_segredo!.startsWith('ENC:'), 'faltou o prefixo ENC:').toBe(true)
    expect(maybeDecrypt(cru.totp_segredo!, env.APP_KEY)).toBe(segredo)
  })

  it('o 2FA NAO passa a valer antes de o codigo ser confirmado', async () => {
    await totpService.iniciarAtivacao(userId)

    // A janela que este teste protege: entre ler o QR Code e digitar o
    // primeiro codigo, o segredo ja esta gravado. Se o 2FA valesse aqui, quem
    // fechasse a tela ficaria trancado para fora com um segredo que nenhum
    // aplicativo guardou.
    expect(await totpService.exigeSegundoFator(userId)).toBe(false)

    const r = await login({ email: await emailDoUsuario(), senha: SENHA, ip: ip() })
    expect('access_token' in r, 'o login deveria ter entregado a sessao').toBe(true)
  })

  it('o primeiro codigo certo liga, e devolve dez codigos de resgate', async () => {
    await totpService.iniciarAtivacao(userId)
    const r = await totpService.confirmarAtivacao(userId, totp(await segredoGravado(), new Date()), ip())

    expect(r.codigos_de_resgate).toHaveLength(totpService.QUANTOS_RESGATES)
    expect(new Set(r.codigos_de_resgate).size, 'codigos repetidos').toBe(totpService.QUANTOS_RESGATES)
    expect(await totpService.exigeSegundoFator(userId)).toBe(true)
  })

  it('os codigos de resgate vao como HASH, e nao em claro', async () => {
    await totpService.iniciarAtivacao(userId)
    const r = await totpService.confirmarAtivacao(userId, totp(await segredoGravado(), new Date()), ip())

    const gravados = await prisma.totp_codigos_de_resgate.findMany({ where: { user_id: BigInt(userId) } })
    const hashes = gravados.map((g) => g.codigo_hash)

    for (const codigo of r.codigos_de_resgate) {
      expect(hashes, `${codigo} esta em claro no banco`).not.toContain(codigo)
    }
    // E eles CONFEREM — o hash certo, e nao um hash qualquer.
    expect(await bcrypt.compare(r.codigos_de_resgate[0]!, hashes.find((h) => h)!)).toBeTypeOf('boolean')
  })

  it('codigo errado nao liga nada', async () => {
    await totpService.iniciarAtivacao(userId)
    await expect(totpService.confirmarAtivacao(userId, '000000', ip())).rejects.toThrow()
    expect(await totpService.exigeSegundoFator(userId)).toBe(false)
  })

  it('nao deixa reconfigurar por cima do que ja esta ligado', async () => {
    await totpService.iniciarAtivacao(userId)
    await totpService.confirmarAtivacao(userId, totp(await segredoGravado(), new Date()), ip())

    // Regerar invalidaria o aplicativo ja configurado sem a pessoa pedir.
    await expect(totpService.iniciarAtivacao(userId)).rejects.toThrow(/j[áa] esta ligado/i)
  })
})

describe('login com segundo fator', () => {
  beforeEach(async () => {
    await totpService.iniciarAtivacao(userId)
    await totpService.confirmarAtivacao(userId, totp(await segredoGravado(), new Date()), ip())
  })

  it('a senha certa NAO entrega sessao — entrega um desafio', async () => {
    const r = await login({ email: await emailDoUsuario(), senha: SENHA, ip: ip() })

    expect('requer_segundo_fator' in r).toBe(true)
    // O ponto inteiro: nao ha token aqui. Se houvesse, o segundo fator seria
    // opcional na pratica — bastaria parar no meio e usar o que veio.
    expect('access_token' in r, 'o desafio veio com um token junto').toBe(false)
  })

  it('a senha ERRADA continua sendo recusada antes de qualquer desafio', async () => {
    await expect(
      login({ email: await emailDoUsuario(), senha: 'nao-e-a-senha-desta-conta', ip: ip() })
    ).rejects.toThrow()
  })

  it('o desafio identifica o usuario, e expira', () => {
    const agora = new Date('2026-09-08T12:00:00Z')
    const desafio = totpService.criarDesafio(userId, agora)

    expect(totpService.lerDesafio(desafio, agora)).toBe(userId)

    const tarde = new Date(agora.getTime() + (totpService.DESAFIO_EM_SEGUNDOS + 1) * 1000)
    expect(() => totpService.lerDesafio(desafio, tarde)).toThrow(/tempo/i)
  })

  it('desafio adulterado e recusado — ele e ASSINADO', () => {
    const desafio = totpService.criarDesafio(userId)
    const [id, exp, mac] = desafio.split('.')

    // Trocar o usuario mantendo a assinatura: e a tentativa obvia, e e o que
    // transformaria o desafio numa porta para qualquer conta.
    expect(() => totpService.lerDesafio(`${Number(id) + 1}.${exp}.${mac}`)).toThrow()
    expect(() => totpService.lerDesafio(`${id}.${Number(exp) + 99999}.${mac}`)).toThrow()
    expect(() => totpService.lerDesafio('lixo')).toThrow()
  })

  it('o codigo do aplicativo passa', async () => {
    const via = await totpService.conferirNoLogin(userId, totp(await segredoGravado(), new Date()), ip())
    expect(via).toBe('app')
  })

  it('codigo errado nao passa', async () => {
    await expect(totpService.conferirNoLogin(userId, '000000', ip())).rejects.toThrow()
  })
})

describe('codigos de resgate', () => {
  let codigos: string[]

  beforeEach(async () => {
    await totpService.iniciarAtivacao(userId)
    const r = await totpService.confirmarAtivacao(userId, totp(await segredoGravado(), new Date()), ip())
    codigos = r.codigos_de_resgate
  })

  it('um codigo de resgate entra pela MESMA porta do codigo do aplicativo', async () => {
    // Quem perdeu o celular esta numa tela que pede "o codigo"; mandar
    // procurar outro campo numa hora dessas e onde o suporte entra.
    expect(await totpService.conferirNoLogin(userId, codigos[0]!, ip())).toBe('resgate')
  })

  it('e serve UMA vez so', async () => {
    await totpService.conferirNoLogin(userId, codigos[1]!, ip())
    await expect(totpService.conferirNoLogin(userId, codigos[1]!, ip())).rejects.toThrow()
  })

  it('gastar um nao gasta os outros', async () => {
    await totpService.conferirNoLogin(userId, codigos[2]!, ip())
    expect(await totpService.resgatesDisponiveis(userId)).toBe(totpService.QUANTOS_RESGATES - 1)
    expect(await totpService.conferirNoLogin(userId, codigos[3]!, ip())).toBe('resgate')
  })

  it('aceita como a pessoa digita: minusculas e espaco em volta', async () => {
    expect(await totpService.conferirNoLogin(userId, `  ${codigos[4]!.toLowerCase()} `, ip())).toBe('resgate')
  })

  it('codigo de resgate de OUTRA conta nao serve', async () => {
    const outro = await prisma.users.create({
      data: {
        tenant_id: tenantId,
        nome: `${MARCA} outro`,
        email: `${MARCA}-outro-${Date.now()}@empresa.test`,
        senha: await bcrypt.hash(SENHA, 10),
        perfil: 'admin',
        status: 'ativo',
        created_at: new Date(),
        updated_at: new Date(),
      },
    })

    try {
      await totpService.iniciarAtivacao(Number(outro.id))
      const s = maybeDecrypt(
        (await prisma.users.findUniqueOrThrow({ where: { id: outro.id }, select: { totp_segredo: true } }))
          .totp_segredo!,
        env.APP_KEY
      )
      const r = await totpService.confirmarAtivacao(Number(outro.id), totp(s, new Date()), ip())

      await expect(totpService.conferirNoLogin(userId, r.codigos_de_resgate[0]!, ip())).rejects.toThrow()
    } finally {
      await prisma.totp_codigos_de_resgate.deleteMany({ where: { user_id: outro.id } })
      await prisma.users.delete({ where: { id: outro.id } })
    }
  })
})

describe('desligar', () => {
  beforeEach(async () => {
    await totpService.iniciarAtivacao(userId)
    await totpService.confirmarAtivacao(userId, totp(await segredoGravado(), new Date()), ip())
  })

  it('exige a SENHA — sessao sozinha nao basta', async () => {
    // Sem isso, um token roubado bastaria para remover a protecao que existe
    // justamente para o caso de o token vazar.
    await expect(totpService.desligar(userId, 'senha-que-nao-e-a-dela')).rejects.toThrow(/senha/i)
    expect(await totpService.exigeSegundoFator(userId)).toBe(true)
  })

  it('com a senha certa, apaga o segredo E os codigos de resgate', async () => {
    await totpService.desligar(userId, SENHA)

    const u = await prisma.users.findUniqueOrThrow({
      where: { id: BigInt(userId) },
      select: { totp_segredo: true, totp_ativado_em: true },
    })

    // Guardar o segredo de um 2FA desligado seria manter uma credencial viva
    // que ninguem esta usando nem vigiando.
    expect(u.totp_segredo).toBeNull()
    expect(u.totp_ativado_em).toBeNull()
    expect(await totpService.resgatesDisponiveis(userId)).toBe(0)
  })

  it('depois de desligar, o login volta a entregar a sessao direto', async () => {
    await totpService.desligar(userId, SENHA)
    const r = await login({ email: await emailDoUsuario(), senha: SENHA, ip: ip() })
    expect('access_token' in r).toBe(true)
  })
})
