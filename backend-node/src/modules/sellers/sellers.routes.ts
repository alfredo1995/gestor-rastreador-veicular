import { Router } from 'express'
import * as ctrl from './sellers.controller.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'

export const sellersRouter = Router()
sellersRouter.use('/sellers', requireAuth, requireTenant)

const broad = requireProfile('admin', 'supervisor', 'vendedor')
const supervisorAdmin = requireProfile('admin', 'supervisor')
const financeiroVendedor = requireProfile('admin', 'financeiro', 'vendedor')

// /sellers/ranking ANTES de :id
sellersRouter.get('/sellers/ranking', supervisorAdmin, ctrl.ranking)

sellersRouter.get('/sellers', broad, ctrl.list)
// Criar, editar e desativar vendedor e ato de GESTAO: o cadastro carrega o
// percentual de comissao e a meta, e e dele que `comissao-da-ativacao.ts` le
// quanto pagar. Com `broad`, o proprio vendedor subia a propria comissao para
// 100% e desativava colegas (revisao multi-tenant de 16/09/2026).
sellersRouter.post('/sellers', supervisorAdmin, ctrl.create)
sellersRouter.get('/sellers/:id', broad, ctrl.show)
sellersRouter.put('/sellers/:id', supervisorAdmin, ctrl.update)
sellersRouter.delete('/sellers/:id', supervisorAdmin, ctrl.destroy)

sellersRouter.get('/sellers/:id/commissions', financeiroVendedor, ctrl.commissions)

// COMISSAO SE PAGA EM UM LUGAR SO: Fechamentos > Vendedores (09/10/2026).
//
// Aqui existia `POST /sellers/:id/commissions/pay`, o botao "$" da tela de
// Vendedores, que marcava as comissoes pendentes como pagas. Era a SEGUNDA
// porta de pagamento da mesma comissao, e em 04/09/2026 ela e o fechamento
// foram usadas para a mesma comissao: o vendedor recebeu duas vezes.
//
// Em 17/09/2026 as duas portas passaram a escrever na mesma coluna
// (`seller_commissions.status`), o que fechou METADE do buraco: o que ja foi
// pago nao volta a ser apurado. Sobrou a ordem inversa, que nada impedia —
// gerar o fechamento (que congela `valor_total` e fica `pendente`), clicar no
// "$", e depois clicar em "Pagar" no fechamento. O "$" nao mexe no fechamento
// ja gerado: a tela continua dizendo "PENDENTE / R$ x a pagar" e o segundo
// pagamento sai sem nenhum aviso.
//
// Avisar nao resolve — quem opera le o numero da tela, nao o aviso. Entao a
// porta sumiu. `Comissoes.jsx` ja dizia, no cabecalho, "o pagamento continua
// em Fechamentos: aqui se OLHA, nao se paga"; enquanto o "$" existisse, essa
// frase era falsa. Quem precisa quitar fora do ciclo cria um fechamento
// manual do periodo (`POST /payouts`) e o quita — o mesmo caminho, com
// registro de valor, forma de pagamento e comprovante, que o "$" nao tinha.
