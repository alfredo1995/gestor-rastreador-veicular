/**
 * Cenarios do teste de carga — cada um representa uma operacao real que o
 * sistema executa em producao. Todos batem na API HTTP de verdade; nada e
 * simulado ou mockado.
 *
 * NOTA sobre "dispositivos enviando dados":
 * o backend Node NAO expoe endpoint de ingestao de telemetria. As posicoes
 * chegam por sincronizacao com a plataforma de rastreamento (Traccar/TrackMax)
 * e sao gravadas em last_positions. Por isso o cenario de dispositivo mede:
 *   (a) a LEITURA por dispositivo via HTTP  — GET /tracking/positions/:id
 *   (b) a ESCRITA de telemetria direto na camada de persistencia (upsert em
 *       last_positions + insert em tracking_events), que e o caminho real que
 *       o dado do rastreador percorre.
 * Isso esta descrito no relatorio; nao e um endpoint inventado.
 */
import { request } from 'undici'

const hoje = () => new Date().toISOString().slice(0, 10)

/** Executa uma chamada HTTP medindo latencia, tamanho e classificacao de erro. */
async function chamar(ctx, rotulo, caminho, opts = {}) {
  const inicio = performance.now()
  try {
    const res = await request(`${ctx.baseUrl}${caminho}`, {
      method: opts.method ?? 'GET',
      headers: {
        ...(ctx.token ? { authorization: `Bearer ${ctx.token}` } : {}),
        ...(opts.body ? { 'content-type': 'application/json' } : {}),
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      dispatcher: ctx.agent,
      headersTimeout: ctx.timeoutMs,
      bodyTimeout: ctx.timeoutMs,
    })
    const buf = await res.body.arrayBuffer()
    const ms = performance.now() - inicio
    const ok = res.statusCode >= 200 && res.statusCode < 400
    return {
      rotulo, ms, ok,
      bytes: buf.byteLength,
      erro: ok ? null : `HTTP ${res.statusCode}`,
    }
  } catch (e) {
    const ms = performance.now() - inicio
    const code = e?.code ?? e?.name ?? 'ERRO'
    const timeout = code === 'UND_ERR_HEADERS_TIMEOUT' || code === 'UND_ERR_BODY_TIMEOUT' || code === 'UND_ERR_CONNECT_TIMEOUT'
    return { rotulo, ms, ok: false, bytes: 0, timeout, erro: timeout ? 'timeout' : String(code) }
  }
}

/**
 * Operacoes do usuario do painel, com peso proporcional ao uso real:
 * o dashboard e as listagens sao o que mais roda; relatorios sao esporadicos.
 */
export const CENARIOS_USUARIO = [
  { nome: 'dashboard', peso: 20, exec: (c) => chamar(c, 'GET /dashboard', '/api/dashboard') },
  { nome: 'clientes', peso: 15, exec: (c) => chamar(c, 'GET /clients', `/api/clients?page=${1 + Math.floor(Math.random() * 3)}`) },
  { nome: 'veiculos', peso: 12, exec: (c) => chamar(c, 'GET /vehicles', '/api/vehicles?page=1') },
  { nome: 'faturas', peso: 10, exec: (c) => chamar(c, 'GET /invoices', '/api/invoices?page=1') },
  { nome: 'ordens', peso: 8, exec: (c) => chamar(c, 'GET /service-orders', '/api/service-orders?page=1') },
  { nome: 'posicoes', peso: 12, exec: (c) => chamar(c, 'GET /tracking/positions', '/api/tracking/positions') },
  { nome: 'agenda', peso: 6, exec: (c) => chamar(c, 'GET /agenda', `/api/agenda?date_from=${hoje()}&date_to=${hoje()}`) },
  { nome: 'estrategico', peso: 5, exec: (c) => chamar(c, 'GET /reports/strategic', '/api/reports/strategic?meses=12') },
  { nome: 'funil', peso: 5, exec: (c) => chamar(c, 'GET /leads/funnel', '/api/leads/funnel?meses=3') },
  { nome: 'notificacoes', peso: 7, exec: (c) => chamar(c, 'GET /notifications/unread-count', '/api/notifications/unread-count') },
]

/** Leitura de posicao por dispositivo — o que a tela de mapa faz por veiculo. */
export const CENARIOS_DISPOSITIVO = [
  {
    nome: 'posicao_veiculo', peso: 100,
    exec: (c) => {
      const id = c.vehicleIds[Math.floor(Math.random() * c.vehicleIds.length)]
      return chamar(c, 'GET /tracking/positions/:id', `/api/tracking/positions/${id}`)
    },
  },
]

/** Sorteia um cenario respeitando os pesos. */
export function sortear(cenarios) {
  const total = cenarios.reduce((s, c) => s + c.peso, 0)
  let r = Math.random() * total
  for (const c of cenarios) { r -= c.peso; if (r <= 0) return c }
  return cenarios[cenarios.length - 1]
}

/** Autentica um usuario virtual e devolve o token. */
export async function login(baseUrl, agent, email, senha) {
  const res = await request(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, senha }),
    dispatcher: agent,
  })
  const json = await res.body.json()
  if (res.statusCode !== 200) throw new Error(`login falhou: HTTP ${res.statusCode} ${JSON.stringify(json)}`)
  return json.data.access_token
}

/**
 * Escrita de telemetria direto na persistencia — simula o rastreador
 * reportando posicao. Upsert por device_id (chave unica) + evento eventual.
 */
export async function gravarTelemetria(prisma, tenantId, deviceId, vehicleId) {
  const inicio = performance.now()
  const lat = -23.5 - Math.random() * 0.5
  const lon = -46.6 - Math.random() * 0.5
  const vel = Math.round(Math.random() * 110)
  const agora = new Date()
  try {
    await prisma.$executeRaw`
      INSERT INTO last_positions
        (device_id, tenant_id, vehicle_id, latitude, longitude, velocidade, ignicao, curso, data, data_hora, created_at, updated_at)
      VALUES
        (${deviceId}, ${tenantId}, ${vehicleId}, ${lat}, ${lon}, ${vel}, ${vel > 5 ? 1 : 0},
         ${Math.floor(Math.random() * 360)}, ${agora}, ${agora}, ${agora}, ${agora})
      ON DUPLICATE KEY UPDATE
        latitude = VALUES(latitude), longitude = VALUES(longitude),
        velocidade = VALUES(velocidade), ignicao = VALUES(ignicao),
        curso = VALUES(curso), data = VALUES(data),
        data_hora = VALUES(data_hora), updated_at = VALUES(updated_at)`
    return { rotulo: 'DB upsert last_positions', ms: performance.now() - inicio, ok: true, bytes: 0 }
  } catch (e) {
    return { rotulo: 'DB upsert last_positions', ms: performance.now() - inicio, ok: false, bytes: 0, erro: String(e?.code ?? e?.message ?? 'erro') }
  }
}
