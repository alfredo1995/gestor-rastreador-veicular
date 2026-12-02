/**
 * Worker de posicoes — o que faz o mapa ser um mapa.
 *
 * ─── O problema ───────────────────────────────────────────────────────
 * Ate aqui as posicoes so entravam quando alguem abria a tela de
 * Sincronizacao e clicava. Em 19/08/2026 a base de producao mostrava, no
 * mapa, as 399 posicoes exatamente como estavam em 17/08 as 11:19 — dois dias
 * paradas. Quem abrisse o painel veria o caminhao onde ele estava anteontem,
 * sem nada na tela dizendo que aquilo era velho.
 *
 * Para um sistema de rastreamento isso nao e uma funcionalidade faltando: e a
 * funcionalidade principal exibindo informacao errada com cara de certa.
 *
 * ─── O que este worker nao e ──────────────────────────────────────────
 * Nao e a sincronizacao inteira. Cliente, geocerca, modelo e rastreador
 * continuam no clique da tela: mudam quando alguem cadastra, e varrer tudo a
 * cada poucos minutos custaria caro para achar nada na maioria das vezes.
 * Aqui so entra posicao, que e o que muda sozinho.
 *
 * ─── Leitura, nunca escrita ───────────────────────────────────────────
 * Este job so faz `GET` na plataforma. Ele nao e afetado por
 * `TRACKING_SOMENTE_LEITURA` e nao pode alterar nada na base do cliente —
 * razao pela qual, diferente da regua de cobranca, ele pode nascer ligado.
 *
 * ─── Quando o vigia acusar "posicoes paradas", leia isto antes ────────
 * Em 27/08/2026 o alerta disparou a noite inteira, de 5 em 5 minutos, ate
 * "paradas ha 116 min". A tentacao e procurar defeito aqui. Nao estava aqui.
 *
 * Medido nas 24h de log, por hora (UTC):
 *
 *     08-13 (05h-10h BRT)    148 sucessos      0 falhas
 *     18-21 (15h-18h BRT)     91 sucessos      9 falhas
 *     22-06 (19h-03h BRT)     20 sucessos    211 falhas
 *
 * Todas as falhas sao `Connect Timeout Error` contra
 * `sistema.trackmax.com.br:443`, e todas gastam ~10,5s — ou seja, batem no
 * `connect.timeout` de 10s do http-client, nunca numa recusa. Firewall que
 * REJEITA responde na hora; o que se ve aqui e SYN sem resposta.
 *
 * A rede desta VPS estava boa na mesma janela: os alertas do proprio vigia
 * sairam para o Telegram as 03:15, 03:20 ... 04:05, pelo mesmo container.
 * E nenhum outro destino externo falhou a noite.
 *
 * Conclusao: quem nao aceitava conexao era a plataforma. O sucesso
 * ocasional (20 em 231) descarta bloqueio e aponta fila de accept cheia —
 * servidor saturado, e nao porta fechada. **A correcao e do outro lado.**
 * Mexer em timeout ou retentativa aqui so mascara, e nao cabe decidir isso
 * sem antes cobrar de quem opera a plataforma.
 */

import { prisma } from '../config/database.js'
import { logger } from '../utils/logger.js'
import { TraccarClientFactory } from '../services/tracking/traccar-client-factory.js'
import { gravarPosicoes } from '../modules/sync/sync.posicao.js'

export interface ResultadoDaSincronizacao {
  tenant_id: number
  recebidas: number
  gravadas: number
  sem_veiculo: number
  /** Empresa em modo `api` mas sem cliente de rastreamento montavel. */
  sem_integracao: boolean
  erro?: string
}

/**
 * Busca e grava as posicoes de UMA empresa.
 *
 * Nao lanca: uma plataforma fora do ar e ocorrencia normal num job que roda
 * o dia inteiro, e derrubar a rodada por causa de uma empresa deixaria as
 * outras sem atualizar.
 */
export async function sincronizarPosicoesDoTenant(tenantId: number): Promise<ResultadoDaSincronizacao> {
  const base: ResultadoDaSincronizacao = {
    tenant_id: tenantId, recebidas: 0, gravadas: 0, sem_veiculo: 0, sem_integracao: false,
  }

  try {
    const traccar = await TraccarClientFactory.forTenant(tenantId)
    if (!traccar) return { ...base, sem_integracao: true }

    const resposta = await traccar.getPositions()
    if (!resposta.success || !Array.isArray(resposta.data)) {
      return { ...base, erro: resposta.error ?? `HTTP ${resposta.http_code}` }
    }

    const r = await gravarPosicoes(resposta.data as Array<Record<string, unknown>>, BigInt(tenantId))
    return { ...base, ...r }
  } catch (e) {
    return { ...base, erro: e instanceof Error ? e.message : String(e) }
  }
}

/**
 * Percorre as empresas em modo `api`.
 *
 * Quem esta em modo manual nao tem plataforma para consultar — cadastra tudo
 * no proprio RASTOR — e nem chega a ser perguntado.
 */
export async function sincronizarPosicoesDeTodosOsTenants(): Promise<ResultadoDaSincronizacao[]> {
  const empresas = await prisma.tenants.findMany({
    where: { modo_operacao: 'api', status: 'ativo' },
    select: { id: true },
  })

  const resultados: ResultadoDaSincronizacao[] = []
  for (const e of empresas) {
    // Sequencial: sao poucas empresas e cada uma fala com uma plataforma
    // externa. Disparar todas juntas so aumenta a chance de estourar limite
    // de requisicao do outro lado.
    const r = await sincronizarPosicoesDoTenant(Number(e.id))
    if (r.erro) logger.warn({ tenant_id: r.tenant_id, erro: r.erro }, 'posicoes: empresa falhou')
    resultados.push(r)
  }
  return resultados
}

/** Soma para o log e para a tela de status dos workers. */
export function somarPosicoes(rs: ResultadoDaSincronizacao[]) {
  return {
    empresas: rs.length,
    gravadas: rs.reduce((a, r) => a + r.gravadas, 0),
    sem_veiculo: rs.reduce((a, r) => a + r.sem_veiculo, 0),
    falharam: rs.filter((r) => r.erro).map((r) => r.tenant_id),
    sem_integracao: rs.filter((r) => r.sem_integracao).map((r) => r.tenant_id),
  }
}
