import { Router } from 'express'
import * as ctrl from './plans.controller.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'

export const plansRouter = Router()
plansRouter.use('/plans', requireAuth, requireTenant)

// LER a tabela de planos e de quem vende; MUDAR preco continua so do admin.
// Ate 22/09/2026 o GET inteiro era admin: o vendedor saia para a rua sem
// saber quanto custa o que ele vende, e a tela respondia "Perfil sem
// permissao" — o preco acabava passado por WhatsApp, fora do sistema e sem
// garantia de ser o vigente. `plans` nao tem custo nem margem: so nome,
// descricao, valor, periodicidade e prazo, que e o que se diz ao cliente.
const leitura = requireProfile('admin', 'supervisor', 'vendedor')
const escrita = requireProfile('admin')

plansRouter.get('/plans', leitura, ctrl.list)
plansRouter.post('/plans', escrita, ctrl.create)
plansRouter.get('/plans/:id', leitura, ctrl.show)
plansRouter.put('/plans/:id', escrita, ctrl.update)
plansRouter.delete('/plans/:id', escrita, ctrl.destroy)
