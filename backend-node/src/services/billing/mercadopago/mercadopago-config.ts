/**
 * A credencial de Mercado Pago da empresa, decifrada.
 *
 * Mora em `tenant_integrations` (tipo `mercadopago`, status `ativo`):
 *
 *   api_key      Access Token (`APP_USR-...` em producao, `TEST-...` em teste)
 *   api_secret   segredo do webhook — usado por `modules/webhooks` para
 *                conferir o header `x-signature`. NAO e usado para emitir.
 *
 * Os dois sao campos distintos de proposito. Ate 23/08/2026 o `api_secret` era
 * comparado byte a byte com o `x-signature` recebido, o que nunca podia bater:
 * um e a chave, o outro e a assinatura que ela gera.
 */

import { prisma } from '../../../config/database.js'
import { maybeDecrypt } from '../../../core/crypto.js'
import { env } from '../../../config/env.js'
import type { ConfigMercadoPago } from './mercadopago-cliente.js'

export async function carregarConfigMercadoPago(tenantId: bigint): Promise<ConfigMercadoPago | null> {
  const integ = await prisma.tenant_integrations.findFirst({
    where: { tenant_id: tenantId, tipo: 'mercadopago', status: 'ativo' },
  })
  if (!integ?.api_key) return null

  const accessToken = maybeDecrypt(integ.api_key, env.APP_KEY).trim()
  if (!accessToken) return null

  // `url` NAO escolhe ambiente aqui — o Mercado Pago tem host unico, e quem
  // separa teste de producao e o proprio token. O campo so existe para apontar
  // a um proxy, se a instalacao usar um.
  const url = (integ.url ?? '').trim()
  return { accessToken, baseUrl: url || undefined }
}
