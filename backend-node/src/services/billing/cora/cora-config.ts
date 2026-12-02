/**
 * A credencial de Cora da empresa, decifrada.
 *
 * Mora em `tenant_integrations` (tipo `cora`, status `ativo`):
 *
 *   api_key      Client ID
 *   api_secret   certificado do cliente, em PEM
 *   token        chave privada, em PEM
 *   url          base da API; em branco = producao. Contendo "stage", usa
 *                o ambiente de testes.
 *
 * As tres colunas sao cifradas por `integrations.routes.ts`
 * (`ENCRYPTED_FIELDS`), inclusive a chave privada. **Nada vai para o disco**:
 * `undici` aceita o PEM em string, e escrever a chave num arquivo do container
 * a exporia a tudo que le o sistema de arquivos, alem de exigir persistencia
 * que a imagem nao tem.
 *
 * ATENCAO: certificado de stage NAO serve em producao, e vice-versa. Sao pares
 * distintos por ambiente — trocar a URL sem trocar o certificado da falha de
 * handshake, que aparece como "socket hang up" e nao parece erro de credencial.
 */

import { prisma } from '../../../config/database.js'
import { maybeDecrypt } from '../../../core/crypto.js'
import { env } from '../../../config/env.js'
import type { ConfigCora } from './cora-cliente.js'

/**
 * Um PEM precisa parecer um PEM.
 *
 * Certificado colado sem a linha `-----BEGIN` (acontece ao copiar de um campo
 * de texto que corta) falha no handshake, e o erro nao diz que o problema e o
 * formato. Recusar aqui deixa a tela dizer "credencial invalida" em vez de
 * "gateway fora do ar".
 */
function ehPem(valor: string): boolean {
  return valor.includes('-----BEGIN') && valor.includes('-----END')
}

export async function carregarConfigCora(tenantId: bigint): Promise<ConfigCora | null> {
  const integ = await prisma.tenant_integrations.findFirst({
    where: { tenant_id: tenantId, tipo: 'cora', status: 'ativo' },
  })
  if (!integ?.api_key || !integ.api_secret || !integ.token) return null

  const clientId = maybeDecrypt(integ.api_key, env.APP_KEY).trim()
  const certificado = maybeDecrypt(integ.api_secret, env.APP_KEY).trim()
  const chavePrivada = maybeDecrypt(integ.token, env.APP_KEY).trim()

  if (!clientId || !ehPem(certificado) || !ehPem(chavePrivada)) return null

  const url = (integ.url ?? '').trim()
  return {
    clientId,
    certificado,
    chavePrivada,
    baseUrl: url,
    stage: url.toLowerCase().includes('stage'),
    tenantId,
  }
}
