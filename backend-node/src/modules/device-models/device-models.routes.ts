import { Router } from 'express'
import * as ctrl from './device-models.controller.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'

export const deviceModelsRouter = Router()

deviceModelsRouter.use('/device-models', requireAuth, requireTenant, requireProfile('admin', 'supervisor'))

deviceModelsRouter.get('/device-models', ctrl.list)
deviceModelsRouter.post('/device-models', ctrl.create)
// ANTES de `/device-models/:id`: registradas depois, "facets" e "sync" cairiam
// no parametro `:id`, virariam NaN e responderiam 404.
deviceModelsRouter.get('/device-models/facets', ctrl.facets)
// Escrever no cadastro a partir da plataforma e ato de administrador, nao de
// supervisor: ele cria linha nova para a empresa inteira.
deviceModelsRouter.post('/device-models/sync', requireProfile('admin'), ctrl.sync)
deviceModelsRouter.get('/device-models/:id', ctrl.show)
deviceModelsRouter.put('/device-models/:id', ctrl.update)
deviceModelsRouter.delete('/device-models/:id', ctrl.destroy)
