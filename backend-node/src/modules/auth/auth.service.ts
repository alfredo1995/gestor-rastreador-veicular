import bcrypt from 'bcrypt'
import { prisma } from '../../config/database.js'
import { decode, encode, refresh as refreshJwt } from '../../core/jwt.js'
import { errors } from '../../core/response.js'
import { logger } from '../../utils/logger.js'
import { igual } from '../../core/busca.js'
import { exigeSegundoFator, criarDesafio, DESAFIO_EM_SEGUNDOS } from './totp.service.js'
import { sessaoRevogada } from '../../middleware/auth.js'

export interface LoginInput {
  email: string
  senha: string
  ip: string
}

/**
 * O login com segundo fator ligado NAO devolve token.
 *
 * Devolve um desafio de 5 minutos que **nao serve para chamar rota nenhuma** —
 * se servisse, o segundo fator seria opcional na pratica: bastaria parar no
 * meio e usar o que veio. Ver `totp.service.ts`.
 */
export interface DesafioDeSegundoFator {
  requer_segundo_fator: true
  desafio: string
  expira_em: number
}

export interface LoginOutput {
  access_token: string
  token_type: 'bearer'
  expires_in: number
  user: {
    id: number
    nome: string
    email: string
    telefone: string | null
    perfil: string
    tenant_id: number | null
    modo_operacao: string
    tenant_logo_url: string | null
    tenant_nome: string | null
  }
  tenant_id: number | null
}

/**
 * Normaliza o prefixo do hash bcrypt para uma variante que o npm bcrypt aceita.
 *
 * O PHP grava com `$2y$`; o bcrypt 5.1.1 do npm nao reconhece essa variante e
 * devolve false mesmo com a senha correta. `$2y$` e `$2b$` sao o mesmo
 * algoritmo — muda apenas o rotulo — entao a troca e segura e necessaria:
 * sem ela nenhum usuario criado pelo backend PHP consegue autenticar.
 */
export function normalizarHashBcrypt(hash: string): string {
  return hash.startsWith('$2y$') ? `$2b$${hash.slice(4)}` : hash
}

/**
 * O usuario como o login o carrega — derivado da PROPRIA consulta.
 *
 * Escrito a mao, ele divergiria do `include` no primeiro campo novo, e o erro
 * apareceria como um campo `undefined` na resposta, e nao como erro de tipo.
 */
type UsuarioDoLogin = NonNullable<Awaited<ReturnType<typeof carregarParaLogin>>>

function carregarParaLogin(email: string) {
  return prisma.users.findFirst({
    // `igual` e nao `email` direto: no PostgreSQL a comparacao de texto
    // diferencia maiusculas, entao quem digitasse "Super@rastor.com.br" para um
    // cadastro gravado em minusculas ouvia "Credenciais invalidas" e ia procurar
    // a senha. O teclado do celular capitaliza a primeira letra sozinho.
    where: { email: igual(email) },
    include: { tenant: { select: { status: true, modo_operacao: true, empresa_nome: true, nome_fantasia: true } } },
  })
}

export async function login(input: LoginInput): Promise<LoginOutput | DesafioDeSegundoFator> {
  const user = await carregarParaLogin(input.email)

  // Mensagem generica para nao vazar existencia do email
  if (!user) throw errors.unauthorized('Credenciais inválidas.')

  const ok = await bcrypt.compare(input.senha, normalizarHashBcrypt(user.senha))
  if (!ok) throw errors.unauthorized('Credenciais inválidas.')

  if (user.status !== 'ativo') throw errors.forbidden('Usuário inativo. Contate o administrador.')

  // `must_change_password` era gravado pelo importador de plataformas e nunca
  // lido por ninguem — na pratica, um campo decorativo. Como todo usuario
  // importado nascia com a MESMA senha (e ela estava escrita no repositorio),
  // qualquer pessoa entrava nessas contas.
  //
  // Enquanto nao existir troca de senha pelo proprio usuario, a conta fica
  // bloqueada ate um administrador definir uma senha na tela de Usuarios —
  // que e o que ja limpa a marca. Bloquear e melhor do que deixar entrar: a
  // conta importada carrega dados de cliente e de venda.
  if (user.must_change_password === 1) {
    throw errors.forbidden('Esta conta precisa de uma senha definida pelo administrador antes do primeiro acesso.')
  }

  if (user.perfil !== 'super_admin') {
    if (!user.tenant_id || user.tenant?.status !== 'ativo') {
      throw errors.forbidden('Conta da empresa suspensa.')
    }
  }

  // ─── O segundo fator entra AQUI, e a posicao e a regra ──────────────
  //
  // Depois de senha, status, `must_change_password` e empresa ativa: quem nao
  // passou nessas nao merece nem saber que a conta tem 2FA. E ANTES do token,
  // que e o ponto inteiro — o JWT so nasce com os dois fatores conferidos.
  //
  // `last_login` tambem fica para depois: parar no primeiro fator nao e
  // entrar, e carimbar aqui poria no historico um acesso que nao aconteceu.
  if (await exigeSegundoFator(Number(user.id))) {
    return {
      requer_segundo_fator: true,
      desafio: criarDesafio(Number(user.id)),
      expira_em: DESAFIO_EM_SEGUNDOS,
    }
  }

  return montarSessao(user)
}

/**
 * O que sai quando os fatores exigidos ja foram conferidos.
 *
 * Separada de `login` porque ha DOIS caminhos ate aqui — a senha sozinha, e a
 * senha mais o codigo. Duplicar a montagem faria as duas respostas divergirem
 * no primeiro campo novo, e a tela trataria o segundo login como se fosse
 * outro usuario.
 */
export async function montarSessao(user: UsuarioDoLogin): Promise<LoginOutput> {
  // Atualiza last_login (sem await crítico para nao atrasar response)
  prisma.users.update({ where: { id: user.id }, data: { last_login: new Date() } }).catch((err) => {
    logger.warn({ err, userId: user.id }, 'falha ao atualizar last_login')
  })

  const idAsNumber = Number(user.id)
  const tenantIdAsNumber = user.tenant_id == null ? null : Number(user.tenant_id)

  // Logo white-label do tenant, gravado pelo Cadastro da Empresa.
  let tenantLogoUrl: string | null = null
  if (tenantIdAsNumber) {
    const t = await prisma.tenants.findUnique({
      where: { id: BigInt(tenantIdAsNumber) },
      select: { logo_url: true },
    })
    tenantLogoUrl = t?.logo_url ?? null
  }

  const token = await encode({
    sub: idAsNumber,
    tenant_id: tenantIdAsNumber,
    perfil: user.perfil,
  })

  return {
    access_token: token,
    token_type: 'bearer',
    expires_in: 60 * 60,
    user: {
      id: idAsNumber,
      nome: user.nome,
      email: user.email,
      telefone: user.telefone,
      perfil: user.perfil,
      tenant_id: tenantIdAsNumber,
      modo_operacao: user.tenant?.modo_operacao ?? 'manual',
      tenant_logo_url: tenantLogoUrl,
      tenant_nome: user.tenant?.nome_fantasia || user.tenant?.empresa_nome || null,
    },
    tenant_id: tenantIdAsNumber,
  }
}

/**
 * A sessao de um usuario que JA passou pelos dois fatores.
 *
 * ─── Por que reconfere a conta ────────────────────────────────────────
 *
 * Entre a senha e o codigo passam ate cinco minutos, e nesse intervalo um
 * administrador pode ter inativado o usuario ou a empresa pode ter sido
 * suspensa. Confiar no que foi conferido no primeiro passo daria uma sessao a
 * quem perdeu o acesso enquanto digitava — a mesma cegueira que o `refresh`
 * tinha ate a v6.8.43, quando renovar nao reconferia nada.
 */
export async function sessaoDoUsuario(userId: number): Promise<LoginOutput> {
  const user = await prisma.users.findUnique({
    where: { id: BigInt(userId) },
    include: { tenant: { select: { status: true, modo_operacao: true, empresa_nome: true, nome_fantasia: true } } },
  })

  if (!user) throw errors.unauthorized('Credenciais inválidas.')
  if (user.status !== 'ativo') throw errors.forbidden('Usuário inativo. Contate o administrador.')
  if (user.perfil !== 'super_admin' && (!user.tenant_id || user.tenant?.status !== 'ativo')) {
    throw errors.forbidden('Conta da empresa suspensa.')
  }

  return montarSessao(user)
}

/**
 * Renova o token — e reconfere a CONTA antes de assinar o proximo.
 *
 * ─── O que faltava ────────────────────────────────────────────────────
 * `refreshJwt` olha a assinatura e a janela de renovacao, e mais nada: o
 * token novo nascia do CONTEUDO do antigo, sem uma consulta sequer ao banco.
 * E como cada renovacao carimba um `iat` novo, a janela recomeca — na pratica
 * a corrente nao termina enquanto o cliente for renovando.
 *
 * Duas consequencias, e a segunda e a que doi:
 *
 *   1. Usuario DESATIVADO seguia emitindo token novo. Ele nao passaria pelo
 *      `requireAuth`, que le o estado no banco — mas continuava com uma
 *      credencial viva na mao, indefinidamente.
 *
 *   2. Empresa SUSPENSA nao derrubava ninguem. `login` recusa quando o tenant
 *      nao esta ativo (e a suspensao por inadimplencia passa por ali), e o
 *      `requireAuth` NAO reconfere o tenant. Sem esta checagem, suspender uma
 *      empresa nao tirava do ar quem ja estava logado: bastava o navegador ir
 *      renovando.
 *
 * As regras aqui sao as MESMAS do login, de proposito. Duas listas de motivo
 * para recusar acesso divergem no primeiro ajuste, e a que ficar para tras e a
 * que continua deixando entrar.
 *
 * O efeito pratico: desativar a conta ou suspender a empresa passa a encerrar
 * a sessao em ate uma hora (o TTL do token), em vez de nunca.
 */
/**
 * Todas as razoes para NAO renovar, reunidas — e nas MESMAS regras do login.
 *
 * Separada de `refreshToken` como `decidir()` esta separada em
 * `dunning.reativacao`: intercalar as recusas com o ato deixa a ultima a trinta
 * linhas da primeira, e e assim que uma delas some numa edicao futura.
 *
 * Duas listas de motivo para recusar acesso divergem no primeiro ajuste, e a
 * que ficar para tras e a que continua deixando entrar — por isso o criterio
 * aqui e o mesmo de `login`, e nao um parecido.
 */
async function exigirContaRenovavel(userId: number): Promise<void> {
  const user = await prisma.users.findFirst({
    where: { id: BigInt(userId), status: 'ativo' },
    select: { perfil: true, tenant_id: true, tenant: { select: { status: true } } },
  })
  if (!user) throw errors.unauthorized('Conta inativa ou inexistente. Entre novamente.')

  if (user.perfil !== 'super_admin' && (!user.tenant_id || user.tenant?.status !== 'ativo')) {
    throw errors.forbidden('Conta da empresa suspensa.')
  }
}

export async function refreshToken(token: string): Promise<string> {
  const newToken = await refreshJwt(token)
  if (!newToken) throw errors.unauthorized('Não foi possível renovar o token.')

  // O token novo acabou de ser assinado por nos, entao `decode` nao falha — o
  // `?? 0` existe so para o tipo, e id invalido cai na recusa logo abaixo.
  const payload = await decode(newToken)
  const userId = Number(payload?.sub ?? 0)
  if (!Number.isInteger(userId) || userId <= 0) {
    throw errors.unauthorized('Não foi possível renovar o token.')
  }

  await exigirContaRenovavel(userId)

  // A renovacao tambem respeita a revogacao. Sem esta checagem, o token antigo
  // continuaria trocavel por um novo — e o token novo, com `iat` de agora,
  // passaria por `requireAuth` como se nada tivesse acontecido.
  const anterior = await decode(token)
  const dono = await prisma.users.findUnique({
    where: { id: BigInt(userId) },
    select: { sessoes_validas_apos: true },
  })
  if (sessaoRevogada(anterior?.iat, dono?.sessoes_validas_apos ?? null)) {
    throw errors.unauthorized('Sessão encerrada. Entre novamente.')
  }

  return newToken
}
