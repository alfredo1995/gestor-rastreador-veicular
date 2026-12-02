import { Router } from 'express'
import * as ctrl from './clients.controller.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { prisma } from '../../config/database.js'
import { soODono, escopoDoVendedor } from '../../core/escopo-do-dono.js'

export const clientsRouter = Router()

clientsRouter.use('/clients', requireAuth, requireTenant)

// O vendedor so alcanca o cliente DELE — abrir, editar, veiculos, notas,
// pagamentos. Ver `core/escopo-do-dono.ts`.
clientsRouter.use('/clients/:id', soODono(
  escopoDoVendedor,
  async (id, tenantId) => (await prisma.clients.findFirst({
    where: { id, tenant_id: tenantId }, select: { vendedor_id: true },
  }))?.vendedor_id,
  'Cliente'
))

const broadProfile = requireProfile('admin', 'financeiro', 'supervisor', 'vendedor')
const financeiroProfile = requireProfile('admin', 'financeiro')
const supportProfile = requireProfile('admin', 'suporte')

// check-duplicate e facets ANTES de :id para nao confundir com show
clientsRouter.get('/clients/check-duplicate', broadProfile, ctrl.checkDuplicate)
clientsRouter.get('/clients/facets', broadProfile, ctrl.facets)

// CRUD basico
clientsRouter.get('/clients', broadProfile, ctrl.list)
clientsRouter.post('/clients', broadProfile, ctrl.create)
clientsRouter.get('/clients/:id', broadProfile, ctrl.show)
clientsRouter.put('/clients/:id', broadProfile, ctrl.update)
clientsRouter.delete('/clients/:id', financeiroProfile, ctrl.destroy)

// Subrecursos
clientsRouter.get('/clients/:id/payments', requireProfile('admin', 'financeiro', 'vendedor'), ctrl.payments)
clientsRouter.get('/clients/:id/history', financeiroProfile, ctrl.history)
clientsRouter.get('/clients/:id/vehicles', broadProfile, ctrl.vehicles)
clientsRouter.get('/clients/:id/tickets', supportProfile, ctrl.tickets)
clientsRouter.get('/clients/:id/notes', broadProfile, ctrl.notesList)
clientsRouter.post('/clients/:id/notes', broadProfile, ctrl.noteAdd)
clientsRouter.post('/clients/:id/inactivate', financeiroProfile, ctrl.inactivate)
clientsRouter.post('/clients/:id/reactivate', financeiroProfile, ctrl.reactivate)
