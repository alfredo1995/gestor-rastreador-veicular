import { Router } from 'express'
import * as ctrl from './tenants.controller.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireProfile } from '../../middleware/profile.js'

export const tenantsRouter = Router()

// Todas as rotas exigem auth + perfil super_admin
tenantsRouter.use('/admin', requireAuth, requireProfile('super_admin'))

// O catalogo de gateways. Antes desta rota o painel guardava a propria lista,
// e ela divergiu: tres gateways a menos e um inexistente a mais.
tenantsRouter.get('/admin/gateways', ctrl.gateways)

tenantsRouter.get('/admin/stats', ctrl.stats)
tenantsRouter.get('/admin/tenants', ctrl.list)
tenantsRouter.post('/admin/tenants', ctrl.create)
// Rota LITERAL antes das com `:id`: testa a conexao de uma empresa que ainda
// nao existe (cadastro novo) ou de uma senha recem-digitada. E a que conserta
// o 403 "Perfil sem permissao" — antes a tela caia em /migration, que so aceita
// perfil `admin` de empresa. Precisa vir antes de `/admin/tenants/:id`.
tenantsRouter.post('/admin/tenants/test-connection', ctrl.testConnectionRaw)
tenantsRouter.get('/admin/tenants/:id', ctrl.show)
tenantsRouter.put('/admin/tenants/:id', ctrl.update)
tenantsRouter.delete('/admin/tenants/:id', ctrl.destroy)
tenantsRouter.post('/admin/tenants/:id/generate-portal-token', ctrl.generatePortalToken)
// Testa a integracao com a credencial gravada — a senha nao trafega pelo navegador.
tenantsRouter.post('/admin/tenants/:id/test-connection', ctrl.testConnection)
// Redefine a senha de um usuario da empresa (o super_admin nao le a senha atual,
// que e hash: ele so grava uma nova). Ver tenants.controller.ts.
tenantsRouter.post('/admin/tenants/:id/users/:userId/reset-password', ctrl.resetUserPassword)

// O gateway de cobranca da empresa: qual e, e a credencial dele.
// A credencial nao cabe em `PUT /admin/tenants/:id` porque nao mora em
// `tenants` — Cora precisa de tres segredos e o Inter de quatro, e as colunas
// `integ_billing_*` sao tres e so servem ao Asaas.
tenantsRouter.get('/admin/tenants/:id/gateway', ctrl.gateway)
tenantsRouter.put('/admin/tenants/:id/gateway', ctrl.saveGateway)
tenantsRouter.post('/admin/tenants/:id/gateway/testar', ctrl.testGateway)
