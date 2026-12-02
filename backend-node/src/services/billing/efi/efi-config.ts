/**
 * A credencial de Efi da empresa, decifrada.
 *
 * Mora em `tenant_integrations` (tipo `efi`, status `ativo`), nas mesmas
 * colunas cifradas que o Asaas ja usava — `integrations.routes.ts` cifra
 * `api_key`, `api_secret`, `senha` e `token`:
 *
 *   api_key      Client_Id
 *   api_secret   Client_Secret
 *   url          base da API; em branco = producao. Contendo "-h" ou
 *                "homolog", aponta para homologacao.
 *
 * NAO ha certificado aqui, e isso e proposital: o P12 e da API Pix da Efi. A
 * API de Cobrancas, que e a usada, autentica so pelo par acima.
 */

import { prisma } from '../../../config/database.js'
import { maybeDecrypt } from '../../../core/crypto.js'
import { env } from '../../../config/env.js'
import type { ConfigEfi } from './efi-cliente.js'

/**
 * Homologacao e reconhecida pela URL, como no Asaas — mas por DOIS sinais.
 *
 * O host de teste e `cobrancas-h.api.efipay.com.br`: o marcador e um `-h`
 * discreto no meio do nome, facil de digitar errado. Aceitar tambem
 * "homolog" evita que um erro de digitacao mande cobranca de teste para
 * producao, cobrando cliente de verdade.
 */
function ehHomologacao(url: string): boolean {
  const u = url.toLowerCase()
  return u.includes('-h.') || u.includes('homolog')
}

export async function carregarConfigEfi(tenantId: bigint): Promise<ConfigEfi | null> {
  const integ = await prisma.tenant_integrations.findFirst({
    where: { tenant_id: tenantId, tipo: 'efi', status: 'ativo' },
  })
  if (!integ?.api_key || !integ.api_secret) return null

  const clientId = maybeDecrypt(integ.api_key, env.APP_KEY).trim()
  const clientSecret = maybeDecrypt(integ.api_secret, env.APP_KEY).trim()
  // Um dos dois em branco e o mesmo que nao ter credencial: melhor devolver
  // "nao configurou" do que deixar a Efi responder 401 e parecer indisponivel.
  if (!clientId || !clientSecret) return null

  const url = (integ.url ?? '').trim()
  return {
    clientId,
    clientSecret,
    baseUrl: url,
    homologacao: ehHomologacao(url),
    tenantId,
  }
}
