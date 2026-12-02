import { Router } from 'express'
import * as ctrl from './devices.controller.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'

export const devicesRouter = Router()

devicesRouter.use('/devices', requireAuth, requireTenant, requireProfile('admin', 'supervisor'))

devicesRouter.get('/devices', ctrl.list)
devicesRouter.post('/devices', ctrl.create)
// ANTES de `/devices/:id`: registrada depois, "facets" cairia no parametro
// `:id`, viraria NaN e responderia 404 em vez das opcoes de filtro.
devicesRouter.get('/devices/facets', ctrl.facets)
devicesRouter.get('/devices/:id', ctrl.show)
devicesRouter.put('/devices/:id', ctrl.update)
devicesRouter.delete('/devices/:id', ctrl.destroy)
// `POST /devices/:id/assign` foi REMOVIDA em 25/08/2026.
//
// Ela montava rastreador + chip + veiculo — exatamente o que
// `POST /vehicle-assembly` faz, e que a tela Montar Veiculo usa. Duas rotas
// para a mesma montagem sao duas regras que divergem no primeiro campo novo, e
// o vinculo rastreador→veiculo e problema do RASTOR: a plataforma nunca soube
// dele, entao nao ha uma terceira fonte para desempatar. Achada pela guarda de
// contrato de rotas, que a acusou por nao ter tela.
