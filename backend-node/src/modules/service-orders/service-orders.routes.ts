import { Router } from 'express'
import * as ctrl from './service-orders.controller.js'
import * as recados from './recados.js'
import { uploadDeImagem } from './service-orders.anexos.js'
import { receberArquivo } from '../../core/multipart.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { prisma } from '../../config/database.js'
import { soODono, escopoDoTecnico } from '../../core/escopo-do-dono.js'

export const serviceOrdersRouter = Router()
serviceOrdersRouter.use('/service-orders', requireAuth, requireTenant)

// O tecnico so alcanca a ordem DELE, por qualquer sub-rota: abrir, editar,
// fotos, check-list, assinatura, concluir. Ver `core/escopo-do-dono.ts`.
serviceOrdersRouter.use('/service-orders/:id', soODono(
  escopoDoTecnico,
  async (id, tenantId) => (await prisma.service_orders.findFirst({
    where: { id, tenant_id: tenantId }, select: { installer_id: true },
  }))?.installer_id,
  'Ordem de servico'
))

const broad = requireProfile('admin', 'supervisor', 'instalador')
const supervisorAdmin = requireProfile('admin', 'supervisor')

serviceOrdersRouter.get('/service-orders', broad, ctrl.list)
serviceOrdersRouter.post('/service-orders', broad, ctrl.create)
// Os tipos de servico, com o rotulo e o efeito de cada um. A tela LE daqui em
// vez de manter a propria copia: era assim que `migracao` conseguia faltar em
// duas listas ao mesmo tempo, sem nada reclamar.
//
// ANTES de `/:id`, e nao perto das outras rotas de OS: registrada depois, o
// Express casa `tipos` como se fosse um id de ordem e a chamada cai em `show`.
// Foi exatamente o que aconteceu no primeiro deploy de 27/08/2026 — a rota
// respondia 401 sem token (existia!) e mesmo assim a tela nunca recebia a
// lista, caindo na reserva de dois itens sem ninguem notar.
serviceOrdersRouter.get('/service-orders/tipos', broad, ctrl.tiposDeServico)

serviceOrdersRouter.get('/service-orders/:id', broad, ctrl.show)
serviceOrdersRouter.put('/service-orders/:id', broad, ctrl.update)
serviceOrdersRouter.delete('/service-orders/:id', supervisorAdmin, ctrl.destroy)

serviceOrdersRouter.get('/service-orders/:id/pendencias', broad, ctrl.pendencias)
serviceOrdersRouter.post('/service-orders/:id/finish', broad, ctrl.finish)
// Reabrir ordem encerrada: so admin, e com motivo. Ver `reabrir` no service —
// ela NAO desfaz ativacao da placa nem comissao.
serviceOrdersRouter.post('/service-orders/:id/reabrir', requireProfile('admin'), ctrl.reabrir)
// `POST /service-orders/:id/cancel` foi REMOVIDA em 25/08/2026.
//
// `ctrl.cancel` e `ctrl.destroy` chamavam a MESMA funcao (`svc.cancel`), entao
// ela era um segundo nome para `DELETE /service-orders/:id`. Nenhuma das duas
// tinha tela; a que fica e a do verbo que descreve o efeito.

serviceOrdersRouter.post('/service-orders/:id/items', broad, ctrl.addItem)
// O id do item no CAMINHO. No corpo do DELETE ele dependia de o cliente HTTP
// mandar body em DELETE, que varios nao mandam — mesmo caso das fotos.
serviceOrdersRouter.delete('/service-orders/:id/items/:itemId', broad, ctrl.removeItem)
serviceOrdersRouter.delete('/service-orders/:id/items', supervisorAdmin, ctrl.removeItem)

serviceOrdersRouter.get('/service-orders/:id/checklist-modelo', broad, ctrl.checklistModelo)
serviceOrdersRouter.post('/service-orders/:id/checklist', broad, ctrl.saveChecklist)

// "O rastreador esta transmitindo?" — a pergunta que a instalacao fechava sem
// responder. POST, e nao GET: a chamada sai para a plataforma de rastreamento
// e GRAVA o resultado na ordem (`transmissao_status`), entao nao e a leitura
// repetivel e sem efeito que um GET promete. `broad` inclui o INSTALADOR de
// proposito: quem precisa da resposta e quem esta ao lado do carro.
serviceOrdersRouter.post('/service-orders/:id/transmissao', broad, ctrl.conferirTransmissao)

// Fotos e assinatura sao MULTIPART. O `uploadDeImagem` le o arquivo do campo
// `file` para a memoria; ver service-orders.anexos.ts para os limites e para o
// motivo de o download passar pela API em vez do nginx.
serviceOrdersRouter.post('/service-orders/:id/photos', broad, receberArquivo(uploadDeImagem), ctrl.addPhoto)
serviceOrdersRouter.get('/service-orders/:id/photos/:photoId', broad, ctrl.getPhoto)
serviceOrdersRouter.delete('/service-orders/:id/photos/:photoId', broad, ctrl.removePhoto)
// Rota antiga, com o id no corpo. Mantida porque a remocao por corpo ja estava
// publicada; a de cima e a que os clientes novos devem usar.
serviceOrdersRouter.delete('/service-orders/:id/photos', supervisorAdmin, ctrl.removePhoto)

serviceOrdersRouter.post('/service-orders/:id/assinatura', broad, receberArquivo(uploadDeImagem), ctrl.setAssinatura)
serviceOrdersRouter.get('/service-orders/:id/assinatura', broad, ctrl.getAssinatura)

/*
 * OS RECADOS DA ORDEM — a conversa entre o tecnico e o escritorio.
 *
 * `broad` (admin, supervisor, instalador) porque sao os tres que trabalham a
 * ordem: o tecnico manda o recado de campo, e o escritorio responde. O
 * instalador continua alcancando so a ordem DELE — quem garante isso e o
 * `soODono` la em cima, que vale para TODA sub-rota de `/service-orders/:id`.
 */
serviceOrdersRouter.get('/service-orders/:id/mensagens', broad, recados.listar)
serviceOrdersRouter.post('/service-orders/:id/mensagens', broad, recados.criar)
// Encerrar a conversa e ato da GESTAO: o tecnico nao cala o escritorio no meio
// de uma pendencia. `supervisorAdmin`, e nao `broad`, e o que torna isso
// verdade — tela escondida nao e trava (memoria
// `testar-a-regra-nao-testa-a-porta`).
serviceOrdersRouter.post('/service-orders/:id/mensagens/encerrar', supervisorAdmin, recados.encerrar)
serviceOrdersRouter.post('/service-orders/:id/mensagens/reabrir', supervisorAdmin, recados.reabrir)
