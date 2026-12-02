/**
 * O SEGUNDO FATOR, DA ATIVACAO AO LOGIN.
 *
 * ─── O que ele defende ────────────────────────────────────────────────
 *
 * Uma conta de admin comprometida entrega a empresa inteira: clientes,
 * contratos, historico de posicao e as credenciais de gateway — que sao
 * cifradas no banco, e a tela as edita. Senha vaza por reuso, por phishing e
 * por vazamento de outro servico; o segundo fator e o que faz a senha sozinha
 * nao bastar.
 *
 * ─── As tres decisoes que definem este arquivo ────────────────────────
 *
 * **1. O segredo so vale depois de CONFIRMADO.** Entre gerar o QR Code e
 * digitar o primeiro codigo existe uma janela em que o segredo ja esta no
 * banco. Se o 2FA passasse a valer nesse instante, quem fechasse a tela no
 * meio ficaria trancado para fora de uma conta cujo segredo nenhum aplicativo
 * guardou. Por isso a chave e `totp_ativado_em`, e nao a existencia do
 * segredo.
 *
 * **2. O desafio do login NAO e uma sessao.** Depois da senha certa, a API
 * devolve um desafio de curta duracao em vez do JWT. Ele e assinado, expira em
 * 5 minutos e **nao serve para chamar rota nenhuma** — se servisse, o segundo
 * fator seria opcional na pratica: bastaria parar no meio e usar o que veio.
 *
 * **3. O limite de tentativas e o que segura a forca bruta, e nao a janela.**
 * Sao 10^6 codigos e a janela de ±30s aceita tres deles. Sem limite, um
 * atacante com a senha correta tenta a noite inteira; com 5 tentativas por 5
 * minutos, ele leva seculos. O limite e por USUARIO e por IP, porque as duas
 * formas de abuso sao diferentes: muitos IPs contra uma conta, e um IP contra
 * muitas contas.
 */

import bcrypt from 'bcrypt'
import { randomBytes, createHmac, timingSafeEqual } from 'node:crypto'
import { prisma } from '../../config/database.js'
import { env } from '../../config/env.js'
import { errors } from '../../core/response.js'
import { logger } from '../../utils/logger.js'
import { maybeDecrypt, maybeEncrypt } from '../../core/crypto.js'
import { rateLimit, clearRateLimit } from '../../core/security.js'
import { conferir, gerarSegredo, enderecoParaAplicativo } from '../../core/totp.js'

/** Quantos codigos de resgate o usuario recebe. */
export const QUANTOS_RESGATES = 10

/** Quanto tempo o desafio do login sobrevive. */
export const DESAFIO_EM_SEGUNDOS = 5 * 60

/** Tentativas de codigo por janela, por usuario e por IP. */
const TENTATIVAS = 5
const JANELA_DO_LIMITE = 5 * 60

// ─────────────────────────────────────────────────────────────────────
// O desafio entre a senha e o codigo
// ─────────────────────────────────────────────────────────────────────

/**
 * Assinado com o `APP_KEY`, e nao com o `JWT_SECRET`.
 *
 * Segredos diferentes para propositos diferentes: se um dia o
 * `JWT_SECRET` for trocado para invalidar sessoes, os desafios em voo nao
 * precisam morrer junto — e, sobretudo, um desafio jamais pode ser confundido
 * com um token de sessao por um `decode` distraido.
 */
function assinarDesafio(userId: number, expiraEm: number): string {
  const corpo = `${userId}.${expiraEm}`
  const mac = createHmac('sha256', env.APP_KEY).update(corpo).digest('base64url')
  return `${corpo}.${mac}`
}

export function criarDesafio(userId: number, agora: Date = new Date()): string {
  return assinarDesafio(userId, Math.floor(agora.getTime() / 1000) + DESAFIO_EM_SEGUNDOS)
}

/** De quem e este desafio — ou recusa. */
export function lerDesafio(desafio: string, agora: Date = new Date()): number {
  const partes = desafio.split('.')
  if (partes.length !== 3) throw errors.unauthorized('Desafio inválido. Entre de novo.')

  const [id, exp] = partes
  const esperado = Buffer.from(assinarDesafio(Number(id), Number(exp)), 'utf8')
  const recebido = Buffer.from(desafio, 'utf8')

  if (esperado.length !== recebido.length || !timingSafeEqual(esperado, recebido)) {
    throw errors.unauthorized('Desafio inválido. Entre de novo.')
  }
  if (Number(exp) * 1000 < agora.getTime()) {
    throw errors.unauthorized('O tempo para digitar o código acabou. Entre de novo.')
  }

  return Number(id)
}

// ─────────────────────────────────────────────────────────────────────
// Codigos de resgate
// ─────────────────────────────────────────────────────────────────────

/**
 * Dez codigos legiveis, agrupados de quatro em quatro.
 *
 * Alfabeto sem `0`, `O`, `1`, `I` e `L`: eles sao para ser impressos ou
 * copiados a mao, e essas confusoes produzem "meu codigo nao funciona" numa
 * hora em que a pessoa ja perdeu o celular.
 */
const ALFABETO_RESGATE = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'

function gerarCodigoDeResgate(): string {
  const bytes = randomBytes(12)
  let s = ''
  for (const b of bytes) s += ALFABETO_RESGATE[b % ALFABETO_RESGATE.length]
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`
}

/** Cria a leva nova e apaga a anterior — em transacao. */
async function trocarCodigosDeResgate(userId: bigint): Promise<string[]> {
  const codigos = Array.from({ length: QUANTOS_RESGATES }, gerarCodigoDeResgate)
  // Custo 12, igual a senha: eles VALEM uma senha.
  const hashes = await Promise.all(codigos.map((c) => bcrypt.hash(c, 12)))

  await prisma.$transaction(async (tx) => {
    // Apagar antes de criar, e no mesmo passo: deixar as duas levas vivas por
    // um instante faria o dobro de codigos valer.
    await tx.totp_codigos_de_resgate.deleteMany({ where: { user_id: userId } })
    await tx.totp_codigos_de_resgate.createMany({
      data: hashes.map((h) => ({ user_id: userId, codigo_hash: h, created_at: new Date() })),
    })
  })

  return codigos
}

/**
 * Gasta um codigo de resgate, se ele existir.
 *
 * ─── Por que percorre TODOS, e nao busca pelo hash ────────────────────
 * bcrypt embute um sal aleatorio em cada hash: o mesmo codigo gera hashes
 * diferentes, entao nao ha o que procurar no indice. Sao no maximo dez
 * comparacoes — o preco de guardar os codigos com a mesma forca da senha.
 */
async function gastarCodigoDeResgate(userId: bigint, codigo: string): Promise<boolean> {
  const limpo = codigo.trim().toUpperCase()
  const disponiveis = await prisma.totp_codigos_de_resgate.findMany({
    where: { user_id: userId, usado_em: null },
  })

  for (const linha of disponiveis) {
    // Sequencial DE PROPOSITO, e nao por descuido. Sao duas razoes:
    //
    //  - bcrypt custo 12 e trabalho de CPU. Disparar dez em paralelo travaria
    //    o event loop do processo inteiro por dezenas de milissegundos — um
    //    ataque de negacao de servico que nos mesmos escreveriamos;
    //  - o `continue` para no primeiro que casa, e em geral casa cedo.
    //
    // Mesma decisao, e pelo mesmo motivo, de `conferir-email.ts` (v6.8.5).
    if (!(await bcrypt.compare(limpo, linha.codigo_hash))) continue

    // `updateMany` com a condicao de ainda estar disponivel: duas requisicoes
    // simultaneas com o MESMO codigo so podem gastar uma vez, e quem perder a
    // corrida recebe count 0 em vez de entrar tambem.
    const r = await prisma.totp_codigos_de_resgate.updateMany({
      where: { id: linha.id, usado_em: null },
      data: { usado_em: new Date() },
    })
    return r.count === 1
  }

  return false
}

/** Quantos ainda restam — a tela avisa quando estao acabando. */
export async function resgatesDisponiveis(userId: number): Promise<number> {
  return prisma.totp_codigos_de_resgate.count({
    where: { user_id: BigInt(userId), usado_em: null },
  })
}

// ─────────────────────────────────────────────────────────────────────
// Ativacao
// ─────────────────────────────────────────────────────────────────────

export interface InicioDaAtivacao {
  segredo: string
  endereco: string
}

/**
 * Passo 1: gera o segredo e devolve o que o aplicativo precisa ler.
 *
 * O 2FA ainda NAO vale aqui — ver a decisao 1 no cabecalho.
 */
export async function iniciarAtivacao(userId: number): Promise<InicioDaAtivacao> {
  const user = await prisma.users.findUnique({
    where: { id: BigInt(userId) },
    select: { email: true, totp_ativado_em: true, tenant: { select: { empresa_nome: true, nome_fantasia: true } } },
  })
  if (!user) throw errors.notFound('Usuário não encontrado.')

  if (user.totp_ativado_em) {
    // Regerar por cima invalidaria o aplicativo ja configurado sem a pessoa
    // pedir. Desligar e um ato proprio, e ele exige a senha.
    throw errors.unprocessable('O segundo fator já esta ligado nesta conta. Desligue antes de configurar de novo.')
  }

  const segredo = gerarSegredo()
  await prisma.users.update({
    where: { id: BigInt(userId) },
    data: { totp_segredo: maybeEncrypt(segredo, env.APP_KEY), totp_ativado_em: null },
  })

  const emissor = user.tenant?.nome_fantasia || user.tenant?.empresa_nome || 'RASTOR'

  return {
    // Devolvido em claro DE PROPOSITO, e uma unica vez: e este o valor que a
    // pessoa digita no aplicativo quando a camera nao le o QR Code.
    segredo,
    endereco: enderecoParaAplicativo({ segredo, conta: user.email, emissor }),
  }
}

export interface AtivacaoConcluida {
  ativado_em: Date
  codigos_de_resgate: string[]
}

/**
 * Passo 2: o primeiro codigo certo liga o segundo fator.
 *
 * Exigir o codigo antes de ligar prova que o aplicativo REALMENTE guardou o
 * segredo — sem isso, um erro na leitura do QR Code só apareceria no proximo
 * login, com a pessoa ja trancada para fora.
 */
export async function confirmarAtivacao(userId: number, codigo: string, ip: string): Promise<AtivacaoConcluida> {
  const user = await prisma.users.findUnique({
    where: { id: BigInt(userId) },
    select: { totp_segredo: true, totp_ativado_em: true },
  })
  if (!user?.totp_segredo) throw errors.unprocessable('Comece a configuração antes de confirmar o código.')
  if (user.totp_ativado_em) throw errors.unprocessable('O segundo fator já esta ligado nesta conta.')

  await exigirTentativaDisponivel(userId, ip)

  if (!conferir(maybeDecrypt(user.totp_segredo, env.APP_KEY), codigo)) {
    throw errors.unprocessable('Código incorreto. Confira o relogio do celular e tente o código atual.')
  }

  await limparTentativas(userId, ip)

  const ativado = new Date()
  await prisma.users.update({ where: { id: BigInt(userId) }, data: { totp_ativado_em: ativado } })

  logger.info({ evento: 'totp_ativado', user_id: userId }, 'segundo fator ligado')

  return { ativado_em: ativado, codigos_de_resgate: await trocarCodigosDeResgate(BigInt(userId)) }
}

/**
 * Desliga — e exige a SENHA.
 *
 * Sem isso, um token roubado bastaria para remover a protecao que existe
 * justamente para o caso de o token ou a senha vazarem. Pedir a senha faz o
 * desligamento custar o mesmo que a conta.
 */
export async function desligar(userId: number, senha: string): Promise<void> {
  const user = await prisma.users.findUnique({
    where: { id: BigInt(userId) },
    select: { senha: true, totp_ativado_em: true },
  })
  if (!user) throw errors.notFound('Usuário não encontrado.')
  if (!user.totp_ativado_em) throw errors.unprocessable('O segundo fator não esta ligado nesta conta.')

  const { normalizarHashBcrypt } = await import('./auth.service.js')
  if (!(await bcrypt.compare(senha, normalizarHashBcrypt(user.senha)))) {
    throw errors.unauthorized('Senha incorreta.')
  }

  await prisma.$transaction(async (tx) => {
    await tx.users.update({
      where: { id: BigInt(userId) },
      // O segredo sai junto: guardar um segredo de um 2FA desligado e manter
      // uma credencial viva que ninguem esta usando nem vigiando.
      data: { totp_segredo: null, totp_ativado_em: null },
    })
    await tx.totp_codigos_de_resgate.deleteMany({ where: { user_id: BigInt(userId) } })
  })

  logger.warn({ evento: 'totp_desligado', user_id: userId }, 'segundo fator DESLIGADO')
}

// ─────────────────────────────────────────────────────────────────────
// Login
// ─────────────────────────────────────────────────────────────────────

/** O segundo fator esta ligado nesta conta? */
export async function exigeSegundoFator(userId: number): Promise<boolean> {
  const u = await prisma.users.findUnique({
    where: { id: BigInt(userId) },
    select: { totp_ativado_em: true },
  })
  return u?.totp_ativado_em != null
}

/**
 * Confere o que veio no segundo passo do login: o codigo do aplicativo OU um
 * codigo de resgate.
 *
 * Os dois na mesma porta de proposito: quem perdeu o celular esta digitando
 * numa tela que pede "o codigo", e mandar procurar outro campo numa hora
 * dessas e onde o suporte entra. O formato distingue sozinho — seis digitos
 * contra `XXXX-XXXX-XXXX`.
 */
export async function conferirNoLogin(userId: number, codigo: string, ip: string): Promise<'app' | 'resgate'> {
  await exigirTentativaDisponivel(userId, ip)

  const user = await prisma.users.findUnique({
    where: { id: BigInt(userId) },
    select: { totp_segredo: true, totp_ativado_em: true },
  })
  if (!user?.totp_ativado_em || !user.totp_segredo) {
    throw errors.unauthorized('Segundo fator não configurado. Entre de novo.')
  }

  if (conferir(maybeDecrypt(user.totp_segredo, env.APP_KEY), codigo)) {
    await limparTentativas(userId, ip)
    return 'app'
  }

  if (await gastarCodigoDeResgate(BigInt(userId), codigo)) {
    await limparTentativas(userId, ip)
    // `warn` e nao `info`: gastar um resgate significa que a pessoa perdeu o
    // acesso ao aplicativo, e isso merece aparecer no log sem ninguem procurar.
    logger.warn({ evento: 'totp_resgate_usado', user_id: userId, ip }, 'entrada por codigo de resgate')
    return 'resgate'
  }

  throw errors.unauthorized('Código incorreto.')
}

// ─────────────────────────────────────────────────────────────────────

/**
 * Limite por USUARIO e por IP.
 *
 * As duas formas de abuso sao diferentes e nenhuma das duas contagens sozinha
 * pega as duas: muitos IPs contra uma conta (botnet), e um IP contra muitas
 * contas (lista vazada).
 */
async function exigirTentativaDisponivel(userId: number, ip: string): Promise<void> {
  const porUsuario = await rateLimit('totp_user', String(userId), TENTATIVAS, JANELA_DO_LIMITE)
  const porIp = await rateLimit('totp_ip', ip, TENTATIVAS * 4, JANELA_DO_LIMITE)

  if (!porUsuario || !porIp) {
    logger.warn({ evento: 'totp_limite', user_id: userId, ip }, 'limite de tentativas do segundo fator')
    throw errors.tooMany('Muitas tentativas. Aguarde alguns minutos.')
  }
}

async function limparTentativas(userId: number, ip: string): Promise<void> {
  await clearRateLimit('totp_user', String(userId))
  await clearRateLimit('totp_ip', ip)
}
