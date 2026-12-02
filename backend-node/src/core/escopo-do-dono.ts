/**
 * Cada um ve os DADOS dele — o tecnico as ordens dele, o vendedor os leads e
 * clientes dele.
 *
 * ─── O que havia ──────────────────────────────────────────────────────
 *
 * As permissoes por tela (`permissoes.ts`) decidem QUAIS telas a pessoa abre.
 * Dentro da tela, ate 26/09/2026, o tecnico e o vendedor viam a empresa
 * inteira (levantamento rota a rota daquele dia):
 *
 *   - o tecnico so tinha a LISTA de ordens filtrada, e so quando o vinculo com
 *     o cadastro existia. Pelo numero, abria, editava, fotografava e concluia
 *     a ordem de qualquer colega; a agenda mostrava a semana de todos;
 *   - o vendedor via, editava e convertia TODOS os leads e clientes, com
 *     telefone e endereco de clientes que nao eram dele.
 *
 * ─── A regra ──────────────────────────────────────────────────────────
 *
 *   tecnico   a ordem e dele quando `service_orders.installer_id` e o cadastro
 *             de instalador ligado ao login (`installers.user_id`);
 *   vendedor  o lead e o cliente sao dele quando `vendedor_id` e o proprio
 *             login (`users.id` — as duas colunas apontam para `users`).
 *
 * Fora do dono, a resposta e 404, e nao 403: 403 confirmaria que a ordem 812
 * existe, e a numeracao viraria um jeito de contar as ordens da empresa.
 *
 * ─── Sem vinculo, ve NADA ─────────────────────────────────────────────
 *
 * Ate hoje, tecnico sem vinculo via TUDO ("cegar o tecnico seria trocar 've
 * demais' por 'nao trabalha'"). Isso valia quando o vinculo era um campo que
 * alguem esquecia de preencher. Desde 26/09/2026 a conta com perfil tecnico ou
 * vendedor ja NASCE ligada (`users/cadastro-de-campo.ts`), e medido em
 * producao no mesmo dia: toda conta ativa desses perfis estava ligada. Entao o
 * padrao agora falha FECHADO — conta sem vinculo e defeito a corrigir, nao
 * motivo para abrir a empresa inteira.
 */

import type { Request, RequestHandler } from 'express'
import { prisma } from '../config/database.js'
import { errors } from './response.js'

export type Escopo = { restrito: false } | { restrito: true; dono: bigint | null }

const SEM_RESTRICAO: Escopo = { restrito: false }

/** O cadastro de instalador do tecnico logado. Outros perfis: sem restricao. */
export async function escopoDoTecnico(req: Request): Promise<Escopo> {
  const a = req.auth
  if (!a || a.perfil !== 'instalador' || !a.tenantId) return SEM_RESTRICAO
  const i = await prisma.installers.findFirst({
    where: { tenant_id: BigInt(a.tenantId), user_id: BigInt(a.userId) },
    select: { id: true },
  })
  return { restrito: true, dono: i?.id ?? null }
}

/** O proprio login do vendedor. Outros perfis: sem restricao. */
export function escopoDoVendedor(req: Request): Escopo {
  const a = req.auth
  if (!a || a.perfil !== 'vendedor') return SEM_RESTRICAO
  return { restrito: true, dono: BigInt(a.userId) }
}

/** Id numerico do caminho, ou null (`/clients/facets` nao e um cliente). */
function idDoCaminho(req: Request): bigint | null {
  const bruto = req.params.id
  return typeof bruto === 'string' && /^\d+$/.test(bruto) ? BigInt(bruto) : null
}

/**
 * Guarda de `/<recurso>/:id` e de tudo abaixo dele.
 *
 * `donoDe` le o dono do registro (ou `undefined` quando o registro nao existe
 * nesta empresa). Montada com `router.use('/x/:id', ...)`, cobre as rotas que
 * existem hoje e as que vierem depois — um sub-recurso novo nao nasce aberto.
 */
export function soODono(
  escopo: (req: Request) => Promise<Escopo> | Escopo,
  donoDe: (id: bigint, tenantId: bigint) => Promise<bigint | null | undefined>,
  rotulo: string
): RequestHandler {
  return async (req, _res, next) => {
    try {
      const id = idDoCaminho(req)
      if (id === null || !req.auth?.tenantId) return next()
      const e = await escopo(req)
      if (!e.restrito) return next()
      const dono = await donoDe(id, BigInt(req.auth.tenantId))
      if (e.dono === null || dono == null || dono !== e.dono) {
        return next(errors.notFound(`${rotulo} não encontrado(a).`))
      }
      next()
    } catch (err) { next(err) }
  }
}
