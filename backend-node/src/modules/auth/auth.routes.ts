import { Router } from 'express'
import * as ctrl from './auth.controller.js'
import { requireAuth } from '../../middleware/auth.js'

export const authRouter = Router()

// Publico
authRouter.post('/auth/login', ctrl.login)

// O segundo passo do login. PUBLICO, e tem de ser: quem chega aqui ainda nao
// tem token — e o token e justamente o que esta rota entrega. Quem autoriza e
// o desafio assinado, que carrega de quem ele e e quando morre.
authRouter.post('/auth/login/2fa', ctrl.loginSegundoFator)

// Protegido
authRouter.post('/auth/logout', requireAuth, ctrl.logout)
authRouter.get('/auth/me', requireAuth, ctrl.me)

// Sem `requireAuth`, e de proposito: renovar so faz sentido com o token JA
// VENCIDO, e o middleware recusaria antes de chegar aqui. Quem valida e o
// proprio `core/jwt.ts` refresh — ele confere a ASSINATURA (token forjado nao
// passa) e so entao verifica se ainda esta dentro da janela de renovacao.
authRouter.post('/auth/refresh', ctrl.refresh)
