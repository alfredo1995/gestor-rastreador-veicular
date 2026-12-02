import { Router } from 'express'
import { z } from 'zod'
import * as ctrl from './users.controller.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { prisma } from '../../config/database.js'
import { success, errors } from '../../core/response.js'
import { lerPermissoes, permissoesEfetivas } from '../../core/permissoes.js'
import { catalogoParaTela, CHAVES_DAS_TELAS } from '../../core/permissoes.catalogo.js'
import { findOrFail } from './users.service.js'

export const usersRouter = Router()

usersRouter.use('/users', requireAuth, requireTenant, requireProfile('admin'))

// ─── Permissoes por tela (26/09/2026) ─────────────────────────────────
// Ver `core/permissoes.ts`. Declaradas ANTES de `/users/:id`, que engoliria
// `/users/permissoes/catalogo` como se "permissoes" fosse um id.

/** As telas por grupo e o padrao de cada perfil — o "Aplicar um perfil". */
usersRouter.get('/users/permissoes/catalogo', (_req, res) => {
  success(res, catalogoParaTela())
})

function tid(req: { auth?: { tenantId: number | null } }): number {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return req.auth.tenantId
}

usersRouter.get('/users/:id/permissoes', async (req, res, next) => {
  try {
    const u = await findOrFail(Number(req.params.id), tid(req))
    const linha = await prisma.users.findUnique({ where: { id: BigInt(u.id) }, select: { permissoes: true } })
    const salvas = lerPermissoes(linha?.permissoes)
    success(res, {
      perfil: u.perfil,
      personalizado: salvas !== null,
      efetivas: permissoesEfetivas(String(u.perfil), salvas),
    })
  } catch (e) { next(e) }
})

const NIVEL = z.enum(['nenhum', 'ver', 'alterar'])
const permissoesSchema = z.object({
  // Nulo = volta ao padrao do perfil. Chave fora do catalogo e recusada pelo
  // `.strict()`: sem isso, um "users":"alterar" enviado na mao seria gravado
  // e so nao valeria por sorte da regra 2 — melhor nem entrar.
  permissoes: z.union([
    z.record(z.string(), NIVEL).refine(
      (m) => Object.keys(m).every((k) => (CHAVES_DAS_TELAS as string[]).includes(k)),
      'Tela desconhecida nas permissoes.'
    ),
    z.null(),
  ]),
})

usersRouter.put('/users/:id/permissoes', async (req, res, next) => {
  try {
    const u = await findOrFail(Number(req.params.id), tid(req))
    // Conta de ADMINISTRADOR tambem se ajusta aqui, desde 28/09/2026 (regra 1
    // em `core/permissoes.ts`). Ate entao esta linha respondia 422 e a tela
    // nem oferecia o quadro. O que impedia trancar a empresa para fora nao
    // era este 422 e sim a regra 2: Usuarios esta fora do catalogo, entao a
    // porta de volta nao e alcancavel por caixinha nenhuma — nem o zod
    // `permissoesSchema` aceita a chave, porque ela nao existe em
    // CHAVES_DAS_TELAS.
    const { permissoes } = permissoesSchema.parse(req.body ?? {})
    await prisma.users.update({
      where: { id: BigInt(u.id) },
      data: { permissoes: permissoes === null ? null : JSON.stringify(permissoes), updated_at: new Date() },
    })
    const salvas = lerPermissoes(permissoes === null ? null : JSON.stringify(permissoes))
    success(res, {
      personalizado: salvas !== null,
      efetivas: permissoesEfetivas(String(u.perfil), salvas),
    }, 'Permissões salvas.')
  } catch (e) { next(e) }
})

usersRouter.get('/users', ctrl.list)
usersRouter.post('/users', ctrl.create)
usersRouter.get('/users/:id', ctrl.show)
usersRouter.put('/users/:id', ctrl.update)
usersRouter.delete('/users/:id', ctrl.destroy)
