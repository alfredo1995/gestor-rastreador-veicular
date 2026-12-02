import type { RequestHandler } from 'express'
import { decode } from '../core/jwt.js'
import { runWithAuth } from '../core/auth-context.js'
import { errors } from '../core/response.js'
import { lerPermissoes, recusadoPelaPermissao } from '../core/permissoes.js'
import { prisma } from '../config/database.js'

/**
 * Middleware: valida JWT, carrega user do banco, popula AsyncLocalStorage
 * com AuthState. Equivalente ao AuthMiddleware.php do PHP.
 */
/**
 * Por que a EMPRESA do usuario impede o acesso — ou `null` quando nao impede.
 *
 * Empresa SUSPENSA derruba a sessao ja aberta, e nao so o proximo login.
 * `login` e `refresh` ja recusavam empresa inativa, mas o token emitido antes
 * da suspensao seguia valendo ate expirar — ate uma hora de acesso aos dados
 * de uma empresa que a plataforma acabou de bloquear (revisao de 16/09/2026).
 * A consulta e a mesma que ja carrega o usuario.
 */
/**
 * O token foi emitido ANTES de a conta revogar as sessoes?
 *
 * Sair da conta e trocar a senha gravam `users.sessoes_validas_apos`. Sem esta
 * comparacao, nenhuma das duas coisas derrubava um token ja emitido: ele
 * seguia valido ate expirar e, pior, renovavel para sempre por
 * `/auth/refresh`, que assina um `iat` novo a cada renovacao. Ver o delta
 * `2026-09-17-sessao-que-se-pode-derrubar`.
 *
 * ─── Por que a revogacao e ancorada no PROXIMO segundo ───────────────
 *
 * `iat` tem resolucao de SEGUNDOS (o JWT so guarda segundos), e a coluna tem
 * milissegundos. Comparar direto deixaria passar todo token emitido no mesmo
 * segundo da revogacao — inclusive o caso mais comum de todos: entrar e sair
 * em seguida, que e o que alguem faz ao desconfiar de um acesso indevido.
 *
 * Por isso quem revoga grava `agoraParaRevogacao()`: o proximo segundo cheio.
 * Assim o token do mesmo segundo cai fora, sem folga nenhuma. O preco e que um
 * login feito no MESMO segundo do logout tambem cairia — uma pessoa nao faz
 * isso, e um cliente automatico so precisa entrar de novo.
 */
export function agoraParaRevogacao(agora: Date = new Date()): Date {
  return new Date(Math.floor(agora.getTime() / 1000) * 1000 + 1000)
}

export function sessaoRevogada(iat: number | undefined, revogadasAte: Date | null): boolean {
  if (!revogadasAte || !iat) return false
  return iat * 1000 < revogadasAte.getTime()
}

function recusaDaEmpresa(user: { perfil: string; tenant_id: bigint | null; tenant: { status: string | null } | null }) {
  if (user.perfil === 'super_admin') return null
  if (!user.tenant_id) return errors.forbidden('Usuário sem acesso a tenant.')
  if (user.tenant?.status !== 'ativo') return errors.forbidden('Conta da empresa suspensa.')
  return null
}

/**
 * As colunas que a sessao precisa. Fica fora de `requireAuth` porque doze
 * linhas de `select` nao sao decisao nenhuma e so inflavam a funcao.
 */
const CAMPOS_DA_SESSAO = {
  id: true,
  tenant_id: true,
  nome: true,
  email: true,
  telefone: true,
  perfil: true,
  comissao: true,
  status: true,
  last_login: true,
  created_at: true,
  sessoes_validas_apos: true,
  permissoes: true,
  tenant: { select: { status: true } },
} as const

type TokenLido =
  | { ok: true; id: number; iat: number | undefined }
  | { ok: false; recusa: ReturnType<typeof errors.unauthorized> }

/**
 * Le o header `Authorization` e devolve o id do usuario, ou a recusa exata.
 *
 * As tres recusas tem mensagens DIFERENTES de proposito — falta de token,
 * token que nao decodifica, e token sem `sub` utilizavel. Quem depura
 * autenticacao precisa saber qual das tres aconteceu, entao elas nao podem
 * virar uma so. Saem de `requireAuth` porque sao tres ramos que existem
 * apenas para chegar a um numero.
 */
async function lerToken(authorization: string): Promise<TokenLido> {
  const match = authorization.match(/Bearer\s+(.+)/i)
  if (!match || !match[1]) return { ok: false, recusa: errors.unauthorized('Token não fornecido.') }

  const payload = await decode(match[1])
  if (!payload) return { ok: false, recusa: errors.unauthorized('Token inválido ou expirado.') }

  const id = Number(payload.sub)
  if (!Number.isInteger(id) || id <= 0) {
    return { ok: false, recusa: errors.unauthorized('Token inválido: usuário não identificado.') }
  }
  return { ok: true, id, iat: payload.iat }
}

export const requireAuth: RequestHandler = async (req, res, next) => {
  const token = await lerToken(req.headers.authorization ?? '')
  if (!token.ok) return next(token.recusa)

  const user = await prisma.users.findFirst({
    where: { id: token.id, status: 'ativo' },
    select: CAMPOS_DA_SESSAO,
  })
  if (!user) return next(errors.unauthorized('Usuário não encontrado ou inativo.'))

  const recusa = recusaDaEmpresa(user)
  if (recusa) return next(recusa)

  if (sessaoRevogada(token.iat, user.sessoes_validas_apos)) {
    return next(errors.unauthorized('Sessão encerrada. Entre novamente.'))
  }

  // Prisma devolve BigInt para colunas UnsignedBigInt. Converte para number
  // (IDs ate 2^53 sao seguros e o RASTOR esta longe disso).
  const userIdNum = Number(user.id)
  const tenantIdNum = user.tenant_id == null ? null : Number(user.tenant_id)

  const state = {
    userId: userIdNum,
    tenantId: tenantIdNum,
    perfil: user.perfil as string,
    // Por tela, quando a conta foi personalizada. Ver `core/permissoes.ts`.
    permissoes: lerPermissoes(user.permissoes),
    user: {
      id: userIdNum,
      nome: user.nome,
      email: user.email,
      perfil: user.perfil as string,
      tenant_id: tenantIdNum,
      telefone: user.telefone,
      comissao: Number(user.comissao),
      last_login: user.last_login,
      created_at: user.created_at,
    },
  }
  // A conta personalizada que TIROU esta tela recebe 403 aqui, e nao so no
  // menu: muitas rotas nao tem `requireProfile` (a lista de clientes, por
  // exemplo), e esconder o item sem recusar na API nao protege nada.
  if (recusadoPelaPermissao(req, state)) {
    return next(errors.forbidden('Sem permissão para esta tela.'))
  }

  req.auth = state
  runWithAuth(state, () => next())
}
