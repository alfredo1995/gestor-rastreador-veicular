import type { RequestHandler } from 'express'
import { prisma } from '../config/database.js'
import { logger } from '../utils/logger.js'

/**
 * Guarda o motivo de inativar, excluir e reativar.
 *
 * ─── O defeito que isto corrige ───────────────────────────────────────
 * O painel EXIGE motivo nessas acoes: o botao fica desabilitado enquanto nao
 * se escolhe um. Em ~21 telas — todas as que usam `CrudPage` — mais Empresas,
 * Planos da Plataforma e Veiculos, esse motivo era coletado e jogado fora: a
 * tela chamava `update(id, { status: 'inativo' })` sem enviar o campo. So
 * Clientes gravava de verdade, em `client_status_history`.
 *
 * O resultado e pior do que nao perguntar: quem preencheu acredita que ficou
 * registrado, e nao ficou. Quando alguem for atras de "por que este veiculo
 * foi desativado em marco", nao ha resposta.
 *
 * ─── Por que um middleware, e nao codigo em cada rota ─────────────────
 * Sao 24 telas atingindo mais de 20 modulos. Repetir a gravacao em cada um
 * significa que a proxima rota nova nasce esquecida, e o defeito volta pelo
 * mesmo caminho. Aqui a regra e uma so: chegou `motivo_tipo` no corpo de um
 * PUT/PATCH/DELETE e a resposta foi de sucesso, entao o motivo e gravado.
 *
 * ─── Por que depois da resposta ───────────────────────────────────────
 * Gravar antes registraria motivo de acao que falhou — inativacao recusada por
 * regra de negocio, id inexistente, sem permissao. O `finish` da resposta e o
 * unico momento em que se sabe que a acao aconteceu de fato.
 *
 * O registro nunca derruba a requisicao: a acao do usuario ja terminou quando
 * este codigo roda, e falhar aqui viraria erro numa operacao que deu certo.
 * Falha vira aviso no log.
 */

/** Recurso e id a partir de `/api/vehicles/12` ou `/api/clients/9/inactivate`. */
function alvoDaRota(caminho: string): { entidade: string; registroId: string } | null {
  const partes = caminho.replace(/^\/+|\/+$/g, '').split('/')
  // ['api', 'vehicles', '12', ...] — o `/api` ja foi consumido pelo mount,
  // entao o caminho aqui costuma comecar no recurso.
  const inicio = partes[0] === 'api' ? 1 : 0
  const entidade = partes[inicio]
  const registroId = partes[inicio + 1]
  if (!entidade || !registroId || !/^\d+$/.test(registroId)) return null
  return { entidade, registroId }
}

/** `inativar`, `excluir` ou `reativar` — o que a requisicao quis dizer. */
function acaoDaRequisicao(metodo: string, corpo: Record<string, unknown>): string | null {
  if (metodo === 'DELETE') return 'excluir'
  const status = typeof corpo.status === 'string' ? corpo.status.toLowerCase() : null
  if (status === 'ativo') return 'reativar'
  if (status) return 'inativar'
  // PUT sem status, mas com motivo: acao de inativacao por rota dedicada
  // (`/clients/:id/inactivate`), onde o status nao viaja no corpo.
  return 'inativar'
}

export const registrarMotivoDaAcao: RequestHandler = (req, res, next) => {
  const corpo = (req.body ?? {}) as Record<string, unknown>
  const motivoTipo = typeof corpo.motivo_tipo === 'string' ? corpo.motivo_tipo.trim() : ''

  if (!motivoTipo || !['PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    next()
    return
  }

  const alvo = alvoDaRota(req.baseUrl + req.path)
  if (!alvo) {
    next()
    return
  }

  const detalhe = typeof corpo.motivo_detalhe === 'string' ? corpo.motivo_detalhe.trim() : null
  const acao = acaoDaRequisicao(req.method, corpo)

  res.on('finish', () => {
    if (res.statusCode >= 400) return
    void prisma.motivos_de_acao
      .create({
        data: {
          tenant_id: req.auth?.tenantId ? BigInt(req.auth.tenantId) : null,
          usuario_id: req.auth?.userId ? BigInt(req.auth.userId) : null,
          entidade: alvo.entidade.slice(0, 60),
          registro_id: alvo.registroId.slice(0, 40),
          acao: (acao ?? 'inativar').slice(0, 20),
          motivo_tipo: motivoTipo.slice(0, 60),
          motivo_detalhe: detalhe,
          created_at: new Date(),
        },
      })
      .catch((err) => {
        logger.warn({ err, entidade: alvo.entidade, registro_id: alvo.registroId },
          'nao foi possivel registrar o motivo da acao')
      })
  })

  next()
}
