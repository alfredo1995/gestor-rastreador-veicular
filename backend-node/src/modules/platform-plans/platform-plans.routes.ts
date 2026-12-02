import { Router } from 'express'
import * as ctrl from './platform-plans.controller.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireProfile } from '../../middleware/profile.js'

export const platformPlansRouter = Router()

platformPlansRouter.use('/admin/platform-plans', requireAuth, requireProfile('super_admin'))

platformPlansRouter.get('/admin/platform-plans', ctrl.list)
platformPlansRouter.post('/admin/platform-plans', ctrl.create)
platformPlansRouter.get('/admin/platform-plans/:id', ctrl.show)
// As placas que OCUPAM o plano, por empresa. Antes de `:id` nao precisa ir:
// o caminho e mais especifico que o `:id` e o Express casa na ordem.
platformPlansRouter.get('/admin/platform-plans/:id/placas', ctrl.placas)
platformPlansRouter.put('/admin/platform-plans/:id', ctrl.update)
platformPlansRouter.delete('/admin/platform-plans/:id', ctrl.destroy)
