/**
 * Privacidade e direitos do titular.
 *
 * Rotas de ADMIN, e nao publicas: o pedido do titular chega pelo canal da
 * empresa (o encarregado), e quem atende e alguem do painel. Expor eliminacao
 * numa rota publica seria dar a qualquer um o poder de apagar o cadastro de
 * outra pessoa.
 */

import { Router } from 'express'
import { z } from 'zod'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { success, errors } from '../../core/response.js'
import { catalogoParaTela, dossieDoTitular, eliminarTitular } from './privacidade.service.js'
import { anotarNaTrilha } from '../../middleware/trilha-de-auditoria.js'

export const privacidadeRouter = Router()
privacidadeRouter.use('/privacidade', requireAuth, requireTenant)

const somenteAdmin = requireProfile('admin')

function contexto(req: { auth?: { tenantId: number | null; userId: number } }) {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return { tenantId: req.auth.tenantId, userId: req.auth.userId }
}

/**
 * O levantamento de dado pessoal — o que o sistema guarda, por que, e por
 * quanto tempo. Leitura liberada a qualquer perfil do painel: quem opera
 * precisa saber o que esta manuseando.
 */
privacidadeRouter.get('/privacidade/catalogo', (_req, res) => {
  success(res, {
    aviso:
      'Levantamento técnico de onde o dado esta. As bases legais indicadas são a ' +
      'leitura de quem escreveu o código e precisam de revisao juridica.',
    tabelas: catalogoParaTela(),
  })
})

/** Direito de acesso e de portabilidade, num objeto so. */
privacidadeRouter.get('/privacidade/titular/:clientId', somenteAdmin, async (req, res, next) => {
  try {
    const { tenantId } = contexto(req)
    success(res, await dossieDoTitular(tenantId, Number(req.params.clientId)))
  } catch (e) { next(e) }
})

const eliminacaoSchema = z.object({
  motivo: z.string().min(10).max(500),
  /**
   * Duas etapas de proposito. Nao ha desfazer: sem a confirmacao explicita,
   * uma chamada acidental apaga o historico de posicoes de alguem.
   */
  confirmo_que_e_irreversivel: z.literal(true),
})

privacidadeRouter.post('/privacidade/titular/:clientId/eliminar', somenteAdmin, async (req, res, next) => {
  try {
    const { tenantId, userId } = contexto(req)
    const entrada = eliminacaoSchema.parse(req.body ?? {})
    const r = await eliminarTitular(tenantId, Number(req.params.clientId), userId, entrada.motivo)
    const apagados = Object.values(r.apagado).reduce((s, n) => s + n, 0)

    // A acao mais irreversivel do sistema. A trilha registra sozinha quem e
    // quando; o que ela nao tem como saber e QUANTO sumiu e por que — e sao
    // essas duas coisas que uma reclamacao futura vai perguntar.
    anotarNaTrilha(req, {
      resumo: `${apagados} registro(s) apagado(s) — ${entrada.motivo}`,
    })
    success(
      res, r,
      `Titular anonimizado. ${apagados} registro(s) apagado(s). ` +
      `${r.mantido.length} conjunto(s) mantido(s) por obrigacao legal — ver "mantido".`
    )
  } catch (e) { next(e) }
})
