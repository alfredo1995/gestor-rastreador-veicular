import { httpRequest, utcIso8601, type HttpClientResult } from '../http-client.js'
import { env } from '../../config/env.js'
import { logger } from '../../utils/logger.js'

/**
 * Cliente Traccar/TrackMax. NUNCA instanciar diretamente:
 * use TraccarClientFactory.forTenant(tenantId).
 */

export class TraccarService {
  private bearerToken: string | null = null
  private verifyTls: boolean | null = null

  constructor(
    private readonly baseUrl: string,
    private readonly basicAuth: string,
    public readonly version: 'v5' | 'v6' = 'v6'
  ) {
    this.baseUrl = baseUrl.replace(/\/$/, '')
  }

  setBearerToken(token: string): void {
    this.bearerToken = token
  }
  setVerifyTls(verify: boolean | null): void {
    this.verifyTls = verify
  }

  private async req(method: string, endpoint: string, data: Record<string, unknown> = {}): Promise<HttpClientResult> {
    // Trava de somente leitura (TRACKING_SOMENTE_LEITURA). Recusa aqui, no
    // unico ponto por onde toda chamada passa, e nao em cada rota: assim vale
    // para caminho novo, automacao e bug igualmente.
    //
    // Nao lanca excecao — devolve falha como dado, que e o contrato do resto
    // do cliente. Quem chama ja sabe tratar `success: false`; uma excecao aqui
    // derrubaria fluxos que hoje so registram o erro e seguem.
    if (env.TRACKING_SOMENTE_LEITURA && method.toUpperCase() !== 'GET') {
      logger.warn(
        { evento: 'plataforma_escrita_bloqueada', metodo: method, endpoint },
        'escrita na plataforma bloqueada pela trava de somente leitura'
      )
      return {
        success: false,
        http_code: 0,
        data: '',
        error: `Escrita na plataforma bloqueada: TRACKING_SOMENTE_LEITURA esta ligada (tentativa de ${method.toUpperCase()} ${endpoint}).`,
      }
    }

    const headers = ['Content-Type: application/json', 'Accept: application/json']
    if (this.bearerToken) headers.push('Authorization: Bearer ' + this.bearerToken)
    else if (this.basicAuth) headers.push('Authorization: Basic ' + this.basicAuth)

    const opts: { verify_tls?: boolean } = {}
    if (this.verifyTls !== null) opts.verify_tls = this.verifyTls

    return httpRequest(method, this.baseUrl + endpoint, data, headers, 30, opts)
  }

  /**
   * Busca a colecao inteira quando quem chama tem permissao para isso.
   *
   * A API decide o que devolver pelo dono da credencial: sem parametro, GET
   * /devices e /groups retornam apenas o que pertence AO USUARIO. Uma conta de
   * revenda, que normalmente nao tem dispositivo pendurado nela mesma, recebe
   * uma lista vazia — e o sistema relata "conectado, 0 dispositivos", que se le
   * como base vazia em vez de consulta errada.
   *
   * `all=true` traz tudo, mas so admin/manager pode usar: para os demais a
   * plataforma responde 400 (documentado como "No permission"). Por isso a
   * tentativa cai de volta para a consulta sem parametro em vez de tratar o
   * 400 como falha — assim funciona nos dois tipos de conta.
   */
  /*
   * NAO troque isto por consulta por grupo. Medido contra a base real em
   * 20/08/2026: `GET /api/devices?groupId=9734` devolveu os 402 dispositivos
   * da conta, e nao os 26 daquele grupo — o fork IGNORA o filtro. Os campos
   * vem identicos aos de `all=true`.
   *
   * Ou seja, buscar por grupo "traz tudo", mas por defeito do filtro. Iterar
   * os 109 grupos faria 109 chamadas para receber 109 vezes a mesma lista, e
   * no dia em que o filtro passar a funcionar a sincronizacao perderia os 10
   * dispositivos que NAO tem grupo nenhum.
   *
   * O que o grupo tem de valioso e o cadastro do cliente que vem dentro dele
   * (cpfcnpj, endereco, valorplano, tipocobranca, datavencimento) — lido em
   * `sync.cliente.ts`, a partir de `getGroups`.
   */
  private async colecao(caminho: string): Promise<HttpClientResult> {
    const comTudo = await this.req('GET', `${caminho}?all=true`)
    if (comTudo.success) return comTudo
    if (comTudo.http_code === 400 || comTudo.http_code === 403) {
      return this.req('GET', caminho)
    }
    return comTudo
  }

  // DEVICES
  getDevice(deviceId: string) { return this.req('GET', '/api/devices/' + deviceId) }
  getAllDevices() { return this.colecao('/api/devices') }
  createDevice(data: Record<string, unknown>) { return this.req('POST', '/api/devices', data) }
  updateDevice(deviceId: string, data: Record<string, unknown>) {
    return this.req('PUT', '/api/devices/' + deviceId, { ...data, id: Number(deviceId) })
  }
  deleteDevice(deviceId: string) { return this.req('DELETE', '/api/devices/' + deviceId) }

  /**
   * GET-merge-PUT para nao sobrescrever atributos concorrentes.
   * Spec do TrackMax integration guidelines.
   */
  async safeUpdateDeviceAttrs(deviceId: string, newAttrs: Record<string, unknown>): Promise<HttpClientResult> {
    const current = await this.getDevice(deviceId)
    if (!current.success || !current.data || typeof current.data !== 'object') {
      return {
        success: false,
        http_code: current.http_code,
        data: '',
        error: 'Nao foi possivel ler device ' + deviceId + ' antes do update',
      }
    }
    const dev = current.data as Record<string, unknown>
    const currentAttrs = (dev.attributes && typeof dev.attributes === 'object') ? dev.attributes as Record<string, unknown> : {}
    const merged = { ...dev, attributes: { ...currentAttrs, ...newAttrs }, id: Number(deviceId) }
    return this.req('PUT', '/api/devices/' + deviceId, merged)
  }

  // GROUPS
  getGroups() { return this.colecao('/api/groups') }

  /** Geocercas. Mesma regra de `all=true` das demais colecoes. */
  getGeofences() { return this.colecao('/api/geofences') }

  // POSITIONS
  /**
   * Ultima posicao de UM dispositivo.
   *
   * A API exige `from` e `to` sempre que `deviceId` e informado — sem eles a
   * consulta e recusada. Como o que se quer aqui e "a ultima", a janela e
   * fechada no servidor: do horario pedido (ou 24h atras) ate agora.
   */
  getPosition(deviceId: string, desdeIso?: string) {
    const to = utcIso8601()
    const from = desdeIso ?? utcIso8601(new Date(Date.now() - 24 * 60 * 60 * 1000))
    const q = `?deviceId=${encodeURIComponent(deviceId)}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
    return this.req('GET', '/api/positions' + q)
  }

  getPositions(deviceIds: Array<string | number> = []) {
    let query = ''
    if (deviceIds.length) {
      query = this.version === 'v6'
        ? '?' + deviceIds.map((id) => `deviceId=${id}`).join('&')
        : '?deviceId=' + deviceIds.join(',')
    }
    return this.req('GET', '/api/positions' + query)
  }

  /**
   * Historico de posicoes em intervalo. Datas em UTC ISO8601.
   */
  getPositionsInRange(deviceId: string, fromIso: string, toIso: string) {
    const q = `?deviceId=${encodeURIComponent(deviceId)}&from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}`
    return this.req('GET', '/api/reports/route' + q)
  }

  /**
   * Eventos de um conjunto de aparelhos num intervalo. Datas em UTC ISO8601.
   *
   * ─── A ARMADILHA: sem `deviceId` a resposta e 200 com lista VAZIA ────
   * Medido contra a base da APOLLOSAT em 27/08/2026:
   *
   *   GET /api/reports/events?from=...&to=...                 -> 200 []
   *   GET /api/reports/events?deviceId=X&deviceId=Y&from=...  -> 200 [164 eventos]
   *
   * Nao e erro, nao e 400, nao e "sem permissao": e um array vazio, que se le
   * exatamente como "nao houve evento nenhum". Quem escrevesse a chamada sem o
   * filtro veria a ingestao rodando limpa todo dia, sem uma linha gravada, e
   * concluiria que a frota nao gera evento.
   *
   * Por isso a lista de aparelhos e OBRIGATORIA aqui, e uma lista vazia devolve
   * falha em vez de ir a rede — pedir para nenhum aparelho e um defeito do
   * chamador, e a resposta honesta a isso nao e `[]`.
   *
   * `type=allEvents` foi conferido no mesmo dia e devolve exatamente o mesmo
   * conjunto; por isso nao vai no pedido. Um parametro que nao muda nada e um
   * parametro que alguem vai um dia "corrigir" sem saber para o que servia.
   *
   * ─── Quantos aparelhos por pedido ────────────────────────────────────
   * Todos os ids vao na URL, um `deviceId=` cada. A frota de 403 daria uma URL
   * de varios milhares de caracteres, e proxy nenhum garante isso — quem
   * chama divide em blocos. Ver `sync.evento.ts`.
   */
  getEvents(deviceIds: Array<string | number>, fromIso: string, toIso: string) {
    if (deviceIds.length === 0) {
      return Promise.resolve({
        success: false,
        http_code: 0,
        data: '',
        error: 'getEvents exige ao menos um aparelho: sem deviceId a plataforma devolve 200 com lista vazia.',
      })
    }
    const q = deviceIds.map((id) => `deviceId=${encodeURIComponent(String(id))}`).join('&')
    return this.req(
      'GET',
      `/api/reports/events?${q}&from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}`
    )
  }

  // COMMANDS
  sendCommand(deviceId: string, command: string, params: Record<string, unknown> = {}) {
    const payload: Record<string, unknown> = {
      deviceId: Number(deviceId),
      type: command,
    }
    if (Object.keys(params).length) payload.attributes = params
    return this.req('POST', '/api/commands/send', payload)
  }

  // USERS
  createUser(data: Record<string, unknown>) { return this.req('POST', '/api/users', data) }
  enableUser(userId: string) { return this.req('PUT', '/api/users/' + userId, { id: Number(userId), disabled: false }) }
  disableUser(userId: string) { return this.req('PUT', '/api/users/' + userId, { id: Number(userId), disabled: true }) }

  /**
   * Da a um usuario acesso a UM dispositivo.
   *
   * No Traccar o vinculo nao mora no usuario nem no dispositivo: e uma linha em
   * `/api/permissions`, e por isso e um POST e nao um PUT no usuario. Um por
   * chamada — nao ha versao em lote nessa API.
   *
   * Sem isto, `createUser` cria alguem que entra na plataforma e **nao ve
   * veiculo nenhum**, o que se parece com sistema quebrado.
   */
  linkDeviceToUser(userId: string, deviceId: string) {
    return this.req('POST', '/api/permissions', { userId: Number(userId), deviceId: Number(deviceId) })
  }
}

export { utcIso8601 }
