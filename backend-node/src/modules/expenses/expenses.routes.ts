import { Router } from 'express'
import * as ctrl from './expenses.controller.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'

export const expensesRouter = Router()
expensesRouter.use('/expenses', requireAuth, requireTenant, requireProfile('admin', 'financeiro'))

expensesRouter.get('/expenses', ctrl.list)
expensesRouter.post('/expenses', ctrl.create)
expensesRouter.get('/expenses/:id', ctrl.show)
expensesRouter.put('/expenses/:id', ctrl.update)
expensesRouter.delete('/expenses/:id', ctrl.destroy)
expensesRouter.post('/expenses/:id/pay', ctrl.markAsPaid)
