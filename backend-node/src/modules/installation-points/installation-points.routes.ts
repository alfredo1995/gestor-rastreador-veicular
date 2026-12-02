import { Router } from 'express'
import * as ctrl from './installation-points.controller.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'

export const installationPointsRouter = Router()
installationPointsRouter.use('/installation-points', requireAuth, requireTenant, requireProfile('admin', 'supervisor'))

installationPointsRouter.get('/installation-points', ctrl.list)
installationPointsRouter.post('/installation-points', ctrl.create)
installationPointsRouter.get('/installation-points/:id', ctrl.show)
installationPointsRouter.put('/installation-points/:id', ctrl.update)
installationPointsRouter.delete('/installation-points/:id', ctrl.destroy)
