import { Router } from 'express'
import * as ctrl from './installers.controller.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'

export const installersRouter = Router()
installersRouter.use('/installers', requireAuth, requireTenant, requireProfile('admin', 'supervisor'))

installersRouter.get('/installers', ctrl.list)
installersRouter.post('/installers', ctrl.create)
installersRouter.get('/installers/:id', ctrl.show)
installersRouter.put('/installers/:id', ctrl.update)
installersRouter.delete('/installers/:id', ctrl.destroy)
