/**
 * Token de gateway guardado por empresa, com renovacao antes de vencer.
 *
 * ─── Por que existe ───────────────────────────────────────────────────
 *
 * O Asaas nao precisava disto: a chave de API vai direto no header, nao ha
 * token a renovar. Os quatro gateways que entram depois precisam, e com
 * validades que nao se parecem:
 *
 *   Efi   `POST /v1/authorize`      →   600 s (10 minutos)
 *   Cora  `POST /token`             → 86400 s (24 horas)
 *   Inter `POST /oauth/v2/token`    → por sessao
 *
 * Pedir token a cada chamada e caro e, com a Efi, quase garante bater em
 * limite de requisicao numa regua de cobranca que emite dezenas de faturas
 * seguidas. Guardar um token por PROCESSO e pior: em multi-tenant, a segunda
 * empresa usaria o token da primeira e cobraria os clientes dela na conta
 * errada. Por isso a chave e `(gateway, tenant)`, sempre.
 *
 * ─── As duas armadilhas que este arquivo evita ────────────────────────
 *
 * 1. **Vencer no meio do lote.** Um token de 600 s pedido no inicio de uma
 *    remessa expira antes do fim dela. A `MARGEM` faz o cache considerar
 *    vencido o que ainda tem pouco tempo, entao a renovacao acontece ANTES da
 *    chamada falhar — e nao depois, como retentativa.
 *
 * 2. **Corrida de renovacao.** Dez emissoes simultaneas com o cache vazio
 *    pediriam dez tokens; alguns gateways invalidam o anterior a cada emissao,
 *    entao nove das dez chamadas seguintes falhariam com 401 — sintoma
 *    intermitente que so aparece sob carga e some quando se investiga uma
 *    requisicao por vez. Guardar a PROMESSA em curso, e nao so o resultado,
 *    faz as dez esperarem a mesma busca.
 */

import { logger } from '../../utils/logger.js'

/** Renova quando falta isto para vencer. */
const MARGEM_SEGUNDOS = 60

interface Entrada {
  token: string
  /** Epoch em ms a partir do qual este token nao deve mais ser usado. */
  venceEm: number
}

const guardados = new Map<string, Entrada>()
/** Buscas em curso, para que chamadas simultaneas nao pecam token em duplicidade. */
const emCurso = new Map<string, Promise<string>>()

function chaveDe(gateway: string, tenantId: bigint): string {
  return `${gateway}:${tenantId}`
}

export interface TokenObtido {
  token: string
  /** Validade em segundos, como o gateway a informa. */
  expiraEmSegundos: number
}

/**
 * O token valido da empresa, buscando so quando preciso.
 *
 * `buscar` e chamada no maximo uma vez por renovacao, mesmo sob concorrencia.
 * Falha nao fica em cache: o proximo pedido tenta de novo, porque token
 * negado por indisponibilidade momentanea nao deve travar a empresa ate o
 * processo reiniciar.
 */
export async function tokenDoGateway(
  gateway: string,
  tenantId: bigint,
  buscar: () => Promise<TokenObtido>
): Promise<string> {
  const chave = chaveDe(gateway, tenantId)

  const guardado = guardados.get(chave)
  if (guardado && guardado.venceEm > Date.now()) return guardado.token

  const jaBuscando = emCurso.get(chave)
  if (jaBuscando) return jaBuscando

  const busca = (async () => {
    const { token, expiraEmSegundos } = await buscar()
    // Validade util = a informada menos a margem, nunca menor que zero. Um
    // gateway que devolvesse 30 s daria validade 0 e o cache simplesmente nao
    // guardaria — que e o comportamento correto, e nao um token ja vencido.
    const utilSegundos = Math.max(0, expiraEmSegundos - MARGEM_SEGUNDOS)
    guardados.set(chave, { token, venceEm: Date.now() + utilSegundos * 1000 })
    logger.debug(
      { evento: 'token_de_gateway', gateway, tenant_id: String(tenantId), valido_por_s: utilSegundos },
      'token renovado'
    )
    return token
  })()

  emCurso.set(chave, busca)
  try {
    return await busca
  } finally {
    emCurso.delete(chave)
  }
}

/**
 * Esquece o token da empresa.
 *
 * Serve para o 401: o gateway pode invalidar um token antes da hora
 * (credencial trocada no painel dele, sessao derrubada). Sem isto, o cache
 * insistiria num token morto ate a validade nominal acabar, e a empresa
 * ficaria sem cobrar por ate 24 horas no caso da Cora.
 */
export function esquecerToken(gateway: string, tenantId: bigint): void {
  guardados.delete(chaveDe(gateway, tenantId))
}

/** Limpa tudo. Existe para teste — em producao nada chama isto. */
export function limparTokens(): void {
  guardados.clear()
  emCurso.clear()
}
