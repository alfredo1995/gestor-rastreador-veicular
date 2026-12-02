import type { RequestHandler } from 'express'
import { z } from 'zod'
import * as svc from './tenants.service.js'
import { createSchema } from './tenants.schema.js'
import { paginationSchema } from '../../utils/pagination.js'
import { success, paginated } from '../../core/response.js'
import { TraccarClientFactory } from '../../services/tracking/traccar-client-factory.js'
import { registroParaTela } from '../../services/billing/registro.js'
import {
  situacaoDoGateway, gravarCredencialDeCobranca, escolherGateway, testarGatewayDaEmpresa,
} from '../../services/billing/credencial-do-tenant.js'
import { testConnSchema, testarConexaoDePlataforma } from '../migration/migration.routes.js'

const listQuerySchema = paginationSchema.extend({
  search: z.string().optional(),
  status: z.string().optional(),
})


export const list: RequestHandler = async (req, res, next) => {
  try {
    const params = listQuerySchema.parse(req.query)
    const result = await svc.list(params)
    paginated(res, result.items, result.total, params.page, params.per_page)
  } catch (err) {
    next(err)
  }
}

export const show: RequestHandler = async (req, res, next) => {
  try {
    const id = Number(req.params.id)
    const tenant = await svc.show(id)
    success(res, tenant)
  } catch (err) {
    next(err)
  }
}

export const create: RequestHandler = async (req, res, next) => {
  try {
    const input = createSchema.parse(req.body)
    const tenant = await svc.create(input)
    success(res, tenant, 'Empresa criada com sucesso.', 201)
  } catch (err) {
    next(err)
  }
}

export const update: RequestHandler = async (req, res, next) => {
  try {
    const id = Number(req.params.id)
    const tenant = await svc.update(id, req.body ?? {})
    success(res, tenant, 'Empresa atualizada com sucesso.')
  } catch (err) {
    next(err)
  }
}

export const destroy: RequestHandler = async (req, res, next) => {
  try {
    const id = Number(req.params.id)
    await svc.softDelete(id)
    success(res, null, 'Empresa desativada.')
  } catch (err) {
    next(err)
  }
}

export const generatePortalToken: RequestHandler = async (req, res, next) => {
  try {
    const id = Number(req.params.id)
    const result = await svc.generatePortalToken(id)
    success(res, result, 'Token do portal gerado com sucesso.')
  } catch (err) {
    next(err)
  }
}

export const stats: RequestHandler = async (_req, res, next) => {
  try {
    const data = await svc.stats()
    success(res, data)
  } catch (err) {
    next(err)
  }
}

/**
 * Testa a conexao com a plataforma usando a credencial JA GRAVADA da empresa.
 *
 * Antes, a tela mandava email e senha do proprio formulario para
 * /migration/test-connection. Como a leitura devolvia os campos cifrados, o
 * que ia no teste era o texto "ENC:..." — a plataforma recusava e a tela
 * exibia "Falhou - Perfil sem permissao", acusando a conta em vez da
 * credencial ilegivel.
 *
 * Testar pelo servidor tambem encerra o vaivem do segredo: a senha nao precisa
 * sair do banco para ser conferida.
 */
export const testConnection: RequestHandler = async (req, res, next) => {
  try {
    const id = Number(req.params.id)
    const tenant = await svc.findById(id)

    if (tenant.modo_operacao !== 'api') {
      success(res, { connected: false, message: 'Empresa em modo manual: não ha integração para testar.' })
      return
    }

    const traccar = await TraccarClientFactory.forTenant(id)
    if (!traccar) {
      success(res, { connected: false, message: 'Configuração incompleta: informe URL, email e senha da plataforma.' })
      return
    }

    const r = await traccar.getAllDevices()
    const total = r.success && Array.isArray(r.data) ? (r.data as unknown[]).length : 0

    success(res, {
      connected: r.success,
      devices_count: total,
      message: r.success
        ? `Conectado! ${total} dispositivos encontrados na plataforma.`
        : `Falha na conexao: ${r.error ?? `HTTP ${r.http_code ?? '?'}`}`,
    })
  } catch (e) { next(e) }
}

/**
 * Testa a conexao com credenciais SOLTAS (empresa nova, ou senha recem-digitada).
 *
 * Gemea de `testConnection`, mas para quando ainda nao ha `:id` gravado. E o que
 * conserta o "Falhou - Perfil sem permissao": a tela de Empresas so existe para
 * super_admin, e antes caia em `/migration/test-connection`, que exige perfil
 * `admin` de empresa — 403 garantido. Aqui a rota ja e super_admin (ver
 * tenants.routes.ts) e a logica de plataforma vem de `migration`, sem copia.
 */
export const testConnectionRaw: RequestHandler = async (req, res, next) => {
  try {
    const input = testConnSchema.parse(req.body ?? {})
    success(res, await testarConexaoDePlataforma(input))
  } catch (e) { next(e) }
}

const resetSenhaSchema = z.object({ senha: z.string() })

/**
 * Redefine a senha de um usuario da empresa, pelo super_admin.
 *
 * A senha atual NAO pode ser mostrada (e hash irreversivel), entao o painel de
 * Empresas oferece "redefinir", nao "ver". `:id` e a empresa, `:userId` o
 * usuario; o service confere que o usuario pertence aquela empresa.
 */
export const resetUserPassword: RequestHandler = async (req, res, next) => {
  try {
    const tenantId = Number(req.params.id)
    const userId = Number(req.params.userId)
    const { senha } = resetSenhaSchema.parse(req.body ?? {})
    const r = await svc.resetarSenhaDeUsuario(tenantId, userId, senha)
    success(res, r)
  } catch (e) { next(e) }
}

/**
 * O catalogo de gateways, sem empresa nenhuma.
 *
 * Existe para o cadastro de empresa NOVA, que ainda nao tem id e portanto nao
 * pode perguntar pelo caminho abaixo. A tela precisa da lista antes de existir
 * a empresa — senao o `select` nasceria vazio e alguem escreveria de novo uma
 * copia da lista no painel, que e o defeito que este trabalho corrigiu.
 */
export const gateways: RequestHandler = async (_req, res, next) => {
  try {
    success(res, { disponiveis: registroParaTela() })
  } catch (err) {
    next(err)
  }
}

/** O catalogo mais o que ESTA empresa ja escolheu e preencheu. */
export const gateway: RequestHandler = async (req, res, next) => {
  try {
    const id = Number(req.params.id)
    success(res, await situacaoDoGateway(id))
  } catch (err) {
    next(err)
  }
}

const gatewaySchema = z.object({
  // Vazio e valido: e como se desliga a cobranca automatica sem apagar a
  // credencial gravada.
  tipo: z.string(),
  credenciais: z.record(z.unknown()).default({}),
})

export const saveGateway: RequestHandler = async (req, res, next) => {
  try {
    const id = Number(req.params.id)
    const input = gatewaySchema.parse(req.body ?? {})
    // A escolha primeiro: sem gateway escolhido, credencial gravada nao emite
    // nada, e a tela mostraria "sem gateway" logo depois de salvar.
    await escolherGateway(id, input.tipo)
    const r = input.tipo
      ? await gravarCredencialDeCobranca(id, input.tipo, input.credenciais)
      : { alterados: [] }
    // Diz QUAIS campos mudaram, e nao so "ok": com campo em branco valendo
    // "nao mexi", uma resposta generica nao distingue "gravou a chave" de
    // "nao gravou nada porque tudo veio vazio".
    success(res, r, r.alterados.length > 0
      ? `Credencial gravada (${r.alterados.join(', ')}).`
      : 'Nenhum campo novo — a credencial gravada continua valendo.')
  } catch (err) {
    next(err)
  }
}

/** O mesmo teste da tela de Cobrancas, para o suporte conferir sem entrar na conta do cliente. */
export const testGateway: RequestHandler = async (req, res, next) => {
  try {
    success(res, await testarGatewayDaEmpresa(Number(req.params.id)))
  } catch (err) {
    next(err)
  }
}
