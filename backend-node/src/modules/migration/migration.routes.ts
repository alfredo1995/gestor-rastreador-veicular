import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../config/database.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { success, errors } from '../../core/response.js'
import { httpRequest } from '../../services/http-client.js'
import bcrypt from 'bcrypt'
import crypto from 'node:crypto'
import { ident, placeholders } from '../../config/dialeto.js'

export const migrationRouter = Router()
migrationRouter.use('/migration', requireAuth, requireTenant, requireProfile('admin'))

function tid(req: { auth?: { tenantId: number | null } }): number {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return req.auth.tenantId
}

// ============================================================
// CATALOGO DE PLATAFORMAS (Traccar v5/v6 + TrackMax)
// ============================================================

interface PlatformDef {
  nome: string
  auth_type: 'session' | 'session_or_token'
  auth_fields: Array<{ key: string; label: string; type: string; placeholder?: string; required: boolean; hint?: string }>
  tables: Record<string, { endpoint: string; label: string }>
}

const PLATFORMS: Record<string, PlatformDef> = {
  trackmax: {
    nome: 'TrackMax',
    auth_type: 'session',
    auth_fields: [
      { key: 'url', label: 'URL do Servidor', type: 'url', placeholder: 'http://sistema.trackmax.com.br', required: true, hint: 'Sem /api no final' },
      { key: 'port', label: 'Porta', type: 'text', placeholder: '8082', required: false, hint: 'Padrao: 8082 (deixe vazio se nao souber)' },
      { key: 'email', label: 'Email (perfil admin/revenda)', type: 'email', placeholder: 'revenda@exemplo.com', required: true },
      { key: 'password', label: 'Senha', type: 'password', placeholder: '********', required: true },
    ],
    tables: {
      devices: { endpoint: '/api/devices', label: 'Dispositivos/Veiculos' },
      groups: { endpoint: '/api/groups', label: 'Grupos (Clientes)' },
      users: { endpoint: '/api/users', label: 'Usuarios' },
      positions: { endpoint: '/api/positions', label: 'Ultimas Posicoes' },
      notifications: { endpoint: '/api/notifications', label: 'Regras de Notificacao' },
    },
  },
  traccar_v5: {
    nome: 'Traccar v5',
    auth_type: 'session',
    auth_fields: [
      { key: 'url', label: 'URL do Servidor', type: 'url', placeholder: 'https://traccar.exemplo.com', required: true, hint: 'Sem /api no final' },
      { key: 'port', label: 'Porta', type: 'text', placeholder: '8082', required: false, hint: 'Padrao: 8082 (deixe vazio para porta padrao)' },
      { key: 'email', label: 'Email (admin/revenda)', type: 'email', placeholder: 'admin@exemplo.com', required: true },
      { key: 'password', label: 'Senha', type: 'password', placeholder: '********', required: true },
    ],
    tables: {
      devices: { endpoint: '/api/devices', label: 'Dispositivos/Veiculos' },
      groups: { endpoint: '/api/groups', label: 'Grupos (Clientes)' },
      users: { endpoint: '/api/users', label: 'Usuarios' },
      positions: { endpoint: '/api/positions', label: 'Ultimas Posicoes' },
      geofences: { endpoint: '/api/geofences', label: 'Geocercas' },
      drivers: { endpoint: '/api/drivers', label: 'Motoristas' },
      notifications: { endpoint: '/api/notifications', label: 'Regras de Notificacao' },
      commands: { endpoint: '/api/commands', label: 'Comandos Salvos' },
    },
  },
  traccar_v6: {
    nome: 'Traccar v6',
    auth_type: 'session_or_token',
    auth_fields: [
      { key: 'url', label: 'URL do Servidor', type: 'url', placeholder: 'https://traccar.exemplo.com', required: true, hint: 'Sem /api no final' },
      { key: 'port', label: 'Porta', type: 'text', placeholder: '8082', required: false, hint: 'Padrao: 8082 (deixe vazio para porta padrao)' },
      { key: 'email', label: 'Email (admin/revenda)', type: 'email', placeholder: 'admin@exemplo.com', required: false },
      { key: 'password', label: 'Senha', type: 'password', placeholder: '********', required: false },
      { key: 'token', label: 'Token API (alternativo)', type: 'text', placeholder: 'Token gerado no painel Traccar', required: false, hint: 'Use email+senha OU token' },
    ],
    tables: {
      devices: { endpoint: '/api/devices', label: 'Dispositivos/Veiculos' },
      groups: { endpoint: '/api/groups', label: 'Grupos (Clientes)' },
      users: { endpoint: '/api/users', label: 'Usuarios' },
      positions: { endpoint: '/api/positions', label: 'Ultimas Posicoes' },
      geofences: { endpoint: '/api/geofences', label: 'Geocercas' },
      drivers: { endpoint: '/api/drivers', label: 'Motoristas' },
      notifications: { endpoint: '/api/notifications', label: 'Regras de Notificacao' },
      commands: { endpoint: '/api/commands', label: 'Comandos Salvos' },
    },
  },
}

interface MappingDef {
  rastor_table: 'vehicles' | 'clients' | 'users' | 'position_history' | 'geofences'
  fields: Record<string, string>
}

const DEFAULT_MAPPING: Record<string, MappingDef> = {
  devices: {
    rastor_table: 'vehicles',
    fields: { name: 'modelo', uniqueId: 'placa', phone: 'telefone', model: 'tipo', contact: 'observacao' },
  },
  groups: {
    rastor_table: 'clients',
    fields: { name: 'nome' },
  },
  users: {
    rastor_table: 'users',
    fields: { name: 'nome', email: 'email', phone: 'telefone' },
  },
  positions: {
    rastor_table: 'position_history',
    fields: {
      latitude: 'latitude', longitude: 'longitude', speed: 'velocidade',
      course: 'curso', altitude: 'altitude', address: 'endereco', deviceTime: 'data_hora',
    },
  },
  geofences: {
    rastor_table: 'geofences',
    fields: { name: 'nome', description: 'tipo', area: 'coordenadas' },
  },
}

// ============================================================
// HELPERS
// ============================================================

function buildBaseUrl(url: string, port: string): string {
  let cleaned = (url || '').replace(/\/$/, '')
  let scheme = 'http'
  let host = cleaned
  const m = cleaned.match(/^(https?):\/\/(.+)$/i)
  if (m) {
    scheme = m[1]?.toLowerCase() ?? 'http'
    host = m[2] ?? cleaned
  }
  host = host.replace(/:\d+$/, '').split('/')[0] ?? host
  return port ? `${scheme}://${host}:${port}` : `${scheme}://${host}`
}

interface AuthCtx {
  success: boolean
  method?: 'cookie' | 'bearer'
  cookie?: string | null
  token?: string
  http_code?: number
  error?: string | null
}

async function authenticate(platform: PlatformDef, baseUrl: string, body: Record<string, unknown>): Promise<AuthCtx> {
  if (platform.auth_type === 'session_or_token') {
    const tk = String(body.token ?? '')
    if (tk) return { success: true, method: 'bearer', token: tk, http_code: 200 }
  }

  const email = String(body.email ?? '')
  const password = String(body.password ?? '')

  const r = await httpRequest(
    'POST',
    baseUrl + '/api/session',
    { email, password },
    ['Content-Type: application/x-www-form-urlencoded'],
    15,
    { form: true, return_headers: true }
  )

  if (r.error) return { success: false, error: 'Erro de conexao: ' + r.error, http_code: 0 }

  return {
    success: r.success,
    method: 'cookie',
    cookie: r.cookie ?? null,
    http_code: r.http_code,
    error: r.success ? null : (r.http_code === 401 ? 'Email ou senha incorretos' : `HTTP ${r.http_code}`),
  }
}

async function authedGet(url: string, auth: AuthCtx) {
  const headers: string[] = []
  const opts: { cookie?: string } = {}
  if (auth.method === 'cookie' && auth.cookie) opts.cookie = auth.cookie
  if (auth.method === 'bearer' && auth.token) headers.push('Authorization: Bearer ' + auth.token)
  return httpRequest('GET', url, {}, headers, 30, opts)
}

// ============================================================
// ROUTES
// ============================================================

migrationRouter.get('/migration/platforms', async (_req, res, next) => {
  try {
    const result = Object.entries(PLATFORMS).map(([key, p]) => ({
      key,
      nome: p.nome,
      auth_type: p.auth_type,
      auth_fields: p.auth_fields,
      tables: Object.keys(p.tables),
    }))
    success(res, result)
  } catch (e) { next(e) }
})

export const testConnSchema = z.object({
  platform: z.string(),
  url: z.string().optional(),
  port: z.string().optional(),
  email: z.string().optional(),
  password: z.string().optional(),
  token: z.string().optional(),
})
export type TesteDeConexaoInput = z.infer<typeof testConnSchema>

/**
 * Testa a conexao com uma plataforma a partir de credenciais SOLTAS (as que
 * estao no formulario), sem depender de empresa gravada.
 *
 * Exportada porque a tela de Empresas (super_admin) precisa testar a conexao de
 * uma empresa NOVA — que ainda nao tem id — e da senha recem-digitada. Antes
 * essa tela chamava esta MESMA rota (`/migration/test-connection`), que exige
 * perfil `admin` de dentro de uma empresa; o super_admin nao e `admin` e nao
 * tem tenant, entao levava 403 e a tela dizia "Falhou - Perfil sem permissao",
 * acusando a conta em vez de apontar o teste no lugar errado. Agora o super_admin
 * tem rota propria (`/admin/tenants/test-connection`) que chama esta funcao, e
 * a logica de autenticacao por plataforma continua num lugar so.
 */
/** Monta a mensagem da leitura de dispositivos — separada para nao inflar a
 *  complexidade de `testarConexaoDePlataforma` (os `??`/ternarios contam). */
function mensagemDaLeitura(platform: PlatformDef, r: { success: boolean; data?: unknown; http_code?: number }): string {
  if (!r.success) return `Autenticou mas falhou ao ler dados: HTTP ${r.http_code ?? '?'}`
  const total = Array.isArray(r.data) ? r.data.length : '?'
  return `Conexao com ${platform.nome} estabelecida! (${total} devices encontrados)`
}

export async function testarConexaoDePlataforma(input: TesteDeConexaoInput) {
  const platform = PLATFORMS[input.platform]
  if (!platform) throw errors.unprocessable('Plataforma não suportada.')

  const baseUrl = buildBaseUrl(input.url ?? '', input.port ?? '')
  const auth = await authenticate(platform, baseUrl, input as unknown as Record<string, unknown>)

  if (!auth.success) {
    return {
      connected: false,
      message: 'Falha na autenticação: ' + (auth.error ?? `HTTP ${auth.http_code ?? '?'}`),
      http_code: auth.http_code ?? 0,
    }
  }

  const r = await authedGet(baseUrl + '/api/devices', auth)
  return { connected: r.success, message: mensagemDaLeitura(platform, r), http_code: r.http_code }
}

migrationRouter.post('/migration/test-connection', async (req, res, next) => {
  try {
    const input = testConnSchema.parse(req.body ?? {})
    success(res, await testarConexaoDePlataforma(input))
  } catch (e) { next(e) }
})

migrationRouter.post('/migration/read-tables', async (req, res, next) => {
  try {
    const input = testConnSchema.parse(req.body ?? {})
    const platform = PLATFORMS[input.platform]
    if (!platform) throw errors.unprocessable('Plataforma não suportada.')

    const baseUrl = buildBaseUrl(input.url ?? '', input.port ?? '')
    const auth = await authenticate(platform, baseUrl, input as unknown as Record<string, unknown>)
    if (!auth.success) throw errors.unauthorized('Falha na autenticação: ' + (auth.error ?? 'credenciais inválidas'))

    const tables: Array<{ key: string; label: string; count: number; columns: string[]; preview: unknown[]; data: unknown[] }> = []
    for (const [key, info] of Object.entries(platform.tables)) {
      const r = await authedGet(baseUrl + info.endpoint, auth)
      const data = r.success && Array.isArray(r.data) ? (r.data as unknown[]) : []
      const count = data.length
      const columns = count > 0 && typeof data[0] === 'object' && data[0] !== null
        ? Object.keys(data[0] as Record<string, unknown>)
        : []
      tables.push({ key, label: info.label, count, columns, preview: data.slice(0, 5), data })
    }

    success(res, { platform: platform.nome, tables })
  } catch (e) { next(e) }
})

migrationRouter.get('/migration/rastor-tables', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const tid_bn = BigInt(tenantId)

    const counts = await prisma.$transaction([
      prisma.clients.count({ where: { tenant_id: tid_bn } }),
      prisma.vehicles.count({ where: { tenant_id: tid_bn } }),
      prisma.devices.count({ where: { tenant_id: tid_bn } }),
      prisma.geofences.count({ where: { tenant_id: tid_bn } }),
      prisma.position_history.count({ where: { tenant_id: tid_bn } }),
      prisma.users.count({ where: { tenant_id: tid_bn } }),
    ])

    success(res, {
      clients: { label: 'Clientes', columns: ['nome', 'cpf_cnpj', 'email', 'telefone', 'endereco', 'bairro', 'cidade', 'estado', 'cep', 'plano', 'valor', 'status'], count: counts[0] },
      vehicles: { label: 'Veiculos', columns: ['placa', 'modelo', 'cor', 'ano', 'chassi', 'tipo', 'status', 'client_id'], count: counts[1] },
      devices: { label: 'Dispositivos', columns: ['imei', 'modelo', 'fabricante', 'status'], count: counts[2] },
      geofences: { label: 'Geocercas', columns: ['nome', 'tipo', 'coordenadas', 'raio', 'cor', 'alerta_entrada', 'alerta_saida', 'status'], count: counts[3] },
      position_history: { label: 'Histórico de Posições', columns: ['vehicle_id', 'latitude', 'longitude', 'velocidade', 'ignicao', 'curso', 'altitude', 'endereco', 'data_hora'], count: counts[4] },
      users: { label: 'Usuarios', columns: ['nome', 'email', 'telefone', 'perfil', 'status'], count: counts[5] },
    })
  } catch (e) { next(e) }
})

migrationRouter.get('/migration/mapping', async (req, res, next) => {
  try {
    const platform = String(req.query.platform ?? '')
    if (!PLATFORMS[platform]) throw errors.unprocessable('Plataforma não suportada.')

    const result = Object.entries(DEFAULT_MAPPING).map(([source_table, info]) => ({
      source_table,
      rastor_table: info.rastor_table,
      fields: info.fields,
    }))
    success(res, result)
  } catch (e) { next(e) }
})

const executeSchema = testConnSchema.extend({
  tables: z.array(z.string()).min(1, 'Selecione pelo menos uma tabela para migrar.'),
})

/**
 * As duas conversoes de unidade da migracao, num lugar so.
 *
 * A velocidade do Traccar vem em NOS e a nossa coluna e km/h (x1,852); a area
 * da geocerca pode chegar como OBJETO, e o driver recusa sem o
 * `JSON.stringify`. Os dois sao silenciosos quando faltam: a frota inteira
 * entra com velocidade 46% menor, e a geocerca simplesmente nao grava.
 */
function converterValor(coluna: string, v: unknown): unknown {
  if (v == null) return null
  if (coluna === 'speed') return Math.round(Number(v) * 1.852)
  if (coluna === 'area' && typeof v !== 'string') return JSON.stringify(v)
  return v
}

/**
 * Uma linha da plataforma de origem traduzida para a linha do RASTOR.
 *
 * Em funcao propria desde 07/10/2026: dentro da rota, este bloco era o quinto
 * nivel de bloco aninhado (rota > try > por tabela > por linha > por campo) e
 * o `max-depth` acusava. O laco de fora agora se le em tres linhas — ler,
 * montar, inserir — e as duas conversoes de unidade ficam visiveis em vez de
 * enterradas.
 *
 * As conversoes nao sao enfeite: a velocidade do Traccar vem em NOS e a nossa
 * coluna e km/h (x1,852), e a area da geocerca pode chegar como objeto, que o
 * driver recusa sem o `JSON.stringify`.
 */
async function montarLinhaParaInserir(
  row: Record<string, unknown>,
  mapping: { fields: Record<string, string>; rastor_table: string },
  tenantId: bigint,
  senhaProvisoria: () => Promise<string>
): Promise<Record<string, unknown>> {
  const insertData: Record<string, unknown> = { tenant_id: tenantId }
  for (const [src, dst] of Object.entries(mapping.fields)) {
    insertData[dst] = converterValor(src, row[src] ?? null)
  }
  if (!insertData.status && ['clients', 'vehicles', 'devices', 'geofences', 'users'].includes(mapping.rastor_table)) {
    insertData.status = 'ativo'
  }
  if (mapping.rastor_table === 'users') {
    insertData.senha = await senhaProvisoria()
    insertData.perfil = 'vendedor'
    // A coluna existe desde a v5.5.3 justamente por causa desta senha fixa,
    // mas nada a preenchia. Marcar aqui deixa os usuarios importados
    // sinalizados para troca obrigatoria.
    insertData.must_change_password = 1
  }
  insertData.created_at = new Date()
  insertData.updated_at = new Date()
  return insertData
}

migrationRouter.post('/migration/execute', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const tid_bn = BigInt(tenantId)
    const input = executeSchema.parse(req.body ?? {})
    const platform = PLATFORMS[input.platform]
    if (!platform) throw errors.unprocessable('Plataforma não suportada.')

    const baseUrl = buildBaseUrl(input.url ?? '', input.port ?? '')
    const auth = await authenticate(platform, baseUrl, input as unknown as Record<string, unknown>)
    if (!auth.success) throw errors.unauthorized('Falha na autenticação.')

    // Senha ALEATORIA por usuario, que ninguem chega a conhecer.
    //
    // Antes todos recebiam a mesma senha provisoria, escrita como literal
    // aqui — e portanto publica no repositorio. Bastava saber o e-mail de um
    // usuario importado para entrar na conta dele, com os dados de cliente e
    // de venda daquela empresa.
    //
    // A senha nao e devolvida em lugar nenhum de proposito: o usuario nao
    // entra com ela. A conta nasce com `must_change_password = 1`, e o login
    // recusa (auth.service.ts) ate um administrador definir uma senha na tela
    // de Usuarios. O hash existe so para a coluna nao ficar vazia.
    //
    // O custo volta a ser um hash por usuario — com bcrypt cost 12 em ~335ms,
    // sao ~5,6 min de CPU para 1.000 usuarios. E o preco de nao ter senha
    // compartilhada, e importacao de usuario nao e operacao de rotina.
    const senhaProvisoria = (): Promise<string> =>
      bcrypt.hash(crypto.randomBytes(24).toString('base64url'), 12)

    const results: Record<string, unknown> = {}
    for (const tableKey of input.tables) {
      const tableInfo = platform.tables[tableKey]
      const mapping = DEFAULT_MAPPING[tableKey]
      if (!tableInfo || !mapping) {
        results[tableKey] = { status: 'skip', message: 'Sem mapeamento definido' }
        continue
      }

      const r = await authedGet(baseUrl + tableInfo.endpoint, auth)
      if (!r.success || !Array.isArray(r.data)) {
        results[tableKey] = { status: 'error', message: 'Falha ao ler dados', count: 0 }
        continue
      }

      const rows = r.data as Array<Record<string, unknown>>
      let imported = 0, errCount = 0

      for (const row of rows) {
        const insertData = await montarLinhaParaInserir(row, mapping, tid_bn, senhaProvisoria)

        try {
          // Inserts dinamicos via $executeRawUnsafe (input vem da plataforma externa do proprio user)
          // Validamos colunas pelo mapping (whitelist).
          const cols = Object.keys(insertData)
          const sql = `INSERT INTO ${ident(mapping.rastor_table)} (${cols.map(ident).join(', ')}) VALUES (${placeholders(cols.length)})`

          await prisma.$executeRawUnsafe(sql, ...cols.map((c) => insertData[c] as never))
          imported++
        } catch {
          errCount++
        }
      }

      results[tableKey] = { status: 'done', total: rows.length, imported, errors: errCount, table: mapping.rastor_table }
    }

    success(res, { message: 'Migração concluída.', results })
  } catch (e) { next(e) }
})
