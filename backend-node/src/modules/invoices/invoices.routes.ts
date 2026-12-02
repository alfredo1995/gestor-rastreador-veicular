import { Router } from 'express'
import * as ctrl from './invoices.controller.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'

export const invoicesRouter = Router()
invoicesRouter.use('/invoices', requireAuth, requireTenant, requireProfile('admin', 'financeiro'))

// /invoices/overdue ANTES de :id
invoicesRouter.get('/invoices/overdue', ctrl.overdue)

invoicesRouter.get('/invoices', ctrl.list)
invoicesRouter.post('/invoices', ctrl.create)
invoicesRouter.get('/invoices/:id', ctrl.show)
invoicesRouter.put('/invoices/:id', ctrl.update)
invoicesRouter.delete('/invoices/:id', ctrl.destroy)
// So admin — ver `recusarBaixaForaDoAdmin` em invoices.controller.ts.
/**
 * DAR BAIXA e do financeiro — e so em 07/10/2026 isto ficou verdade.
 *
 * O modulo inteiro e `admin, financeiro`: o financeiro cria, edita, cancela e
 * exclui fatura. So ESTA rota pedia admin — justo a que fecha a conta. E, do
 * outro lado do mesmo trabalho, `POST /expenses/:id/pay` sempre aceitou o
 * financeiro: ele podia marcar uma conta A PAGAR como paga e nao podia dar
 * baixa numa conta A RECEBER.
 *
 * Achado percorrendo a tela com a conta dele: o botao ✅ aparece em todo
 * cartao pendente, e o clique respondia "Perfil sem permissao" num aviso
 * vermelho no alto da lista. O perfil cuja definicao e "contas a receber e a
 * pagar" nao conseguia receber.
 */
invoicesRouter.post('/invoices/:id/pay', requireProfile('admin', 'financeiro'), ctrl.markAsPaid)
invoicesRouter.get('/invoices/:id/calculate', ctrl.calculate)
