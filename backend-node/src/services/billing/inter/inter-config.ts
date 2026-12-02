/**
 * A credencial de Banco Inter da empresa, decifrada.
 *
 * Mora em `tenant_integrations` (tipo `inter`, status `ativo`):
 *
 *   api_key      Client ID
 *   api_secret   Client Secret
 *   token        certificado do cliente, em PEM
 *   senha        chave privada, em PEM
 *   usuario      conta corrente (opcional; so quando a aplicacao tem varias)
 *   url          base da API; em branco = producao. Contendo "sandbox" ou
 *                "uatinter", usa o ambiente de testes.
 *
 * As QUATRO colunas de segredo sao cifradas por `integrations.routes.ts`
 * (`ENCRYPTED_FIELDS = ['api_key','api_secret','senha','token']`) — e sao
 * exatamente as quatro de que o Inter precisa. Isto foi anotado por engano, em
 * 23/08/2026, como "nao cabe sem gambiarra": a conclusao veio de olhar o NOME
 * das colunas, e `senha` nao parece campo de chave privada, mas e cifrada
 * igual.
 */

import { prisma } from '../../../config/database.js'
import { maybeDecrypt } from '../../../core/crypto.js'
import { env } from '../../../config/env.js'
import type { ConfigInter } from './inter-cliente.js'

/** Um PEM precisa parecer um PEM — ver o mesmo comentario em `cora-config.ts`. */
function ehPem(valor: string): boolean {
  return valor.includes('-----BEGIN') && valor.includes('-----END')
}

/**
 * Decifra os quatro segredos e recusa se algum nao servir.
 *
 * Separado da montagem da config para que a conferencia de formato fique
 * num lugar so: PEM sem `-----BEGIN` (o que acontece ao colar de um campo
 * que corta) falha no handshake, e o erro nao diz que o problema e o
 * formato — diz "socket hang up".
 */
function decifrarCampos(integ: {
  api_key: string | null; api_secret: string | null
  token: string | null; senha: string | null
}): { clientId: string; clientSecret: string; certificado: string; chavePrivada: string } | null {
  if (!integ.api_key || !integ.api_secret || !integ.token || !integ.senha) return null

  const clientId = maybeDecrypt(integ.api_key, env.APP_KEY).trim()
  const clientSecret = maybeDecrypt(integ.api_secret, env.APP_KEY).trim()
  const certificado = maybeDecrypt(integ.token, env.APP_KEY).trim()
  const chavePrivada = maybeDecrypt(integ.senha, env.APP_KEY).trim()

  if (!clientId || !clientSecret || !ehPem(certificado) || !ehPem(chavePrivada)) return null
  return { clientId, clientSecret, certificado, chavePrivada }
}

export async function carregarConfigInter(tenantId: bigint): Promise<ConfigInter | null> {
  const integ = await prisma.tenant_integrations.findFirst({
    where: { tenant_id: tenantId, tipo: 'inter', status: 'ativo' },
  })
  if (!integ) return null

  const decifrado = decifrarCampos(integ)
  if (!decifrado) return null
  const { clientId, clientSecret, certificado, chavePrivada } = decifrado

  const url = (integ.url ?? '').trim()
  const u = url.toLowerCase()
  return {
    clientId,
    clientSecret,
    certificado,
    chavePrivada,
    contaCorrente: (integ.usuario ?? '').trim() || undefined,
    baseUrl: url,
    sandbox: u.includes('sandbox') || u.includes('uatinter'),
    tenantId,
  }
}
