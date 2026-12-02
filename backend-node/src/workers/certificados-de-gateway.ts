/**
 * Quanto falta para o certificado de um gateway vencer.
 *
 * ─── Por que isto existe ──────────────────────────────────────────────
 *
 * O certificado do **Banco Inter vale 1 ano e NAO renova no lugar**: vencido,
 * e preciso gerar uma APLICACAO NOVA no Internet Banking e reconfigurar as
 * permissoes. A Cora tem certificado proprio por ambiente, com o mesmo
 * problema de prazo.
 *
 * Isso quer dizer que **a cobranca para de funcionar num dia futuro sem
 * ninguem ter mexido em nada**. E a pior forma de defeito que este projeto ja
 * catalogou: o sintoma e "parou", sem causa aparente, e a investigacao comeca
 * procurando o que mudou — quando justamente nada mudou.
 *
 * Um certificado vencido tambem nao da erro que pareca de credencial: falha no
 * handshake TLS, e aparece como "socket hang up".
 *
 * Por isso o vigia olha o prazo, e nao o resultado. Quando ele avisa, ainda ha
 * tempo de agir; quando a cobranca para, ja nao ha.
 */

import { X509Certificate } from 'node:crypto'
import { prisma } from '../config/database.js'
import { maybeDecrypt } from '../core/crypto.js'
import { env } from '../config/env.js'
import { logger } from '../utils/logger.js'

/** Avisa a partir daqui. 30 dias e o prazo para agendar acesso ao banco. */
export const DIAS_DE_AVISO = 30

/**
 * Onde mora o certificado de cada gateway que usa mTLS.
 *
 * `token` na Cora e no Inter — a coincidencia e util e nao e garantida: se um
 * gateway novo guardar o certificado noutra coluna, ele entra aqui, e nao numa
 * suposicao espalhada pelo codigo.
 */
const CERTIFICADO_POR_GATEWAY: Record<string, 'token' | 'senha' | 'api_secret'> = {
  cora: 'api_secret',
  inter: 'token',
}

export interface CertificadoVencendo {
  tenantId: string
  gateway: string
  /** Dias que faltam. Negativo quer dizer que JA venceu. */
  diasRestantes: number
  venceEm: string
}

/**
 * Le a data de validade de um PEM.
 *
 * `null` quando nao da para ler — e nao uma data qualquer. Certificado
 * ilegivel e um problema diferente de certificado vencendo, e trata-los igual
 * faria o vigia gritar sobre prazo quando o defeito e outro.
 */
export function validadeDoCertificado(pem: string): Date | null {
  try {
    const cert = new X509Certificate(pem)
    const quando = new Date(cert.validTo)
    return Number.isNaN(quando.getTime()) ? null : quando
  } catch {
    return null
  }
}

/** Dias inteiros entre agora e a validade. Negativo = ja venceu. */
export function diasAte(validade: Date, agora = new Date()): number {
  return Math.floor((validade.getTime() - agora.getTime()) / 86_400_000)
}

/**
 * Os certificados que vencem dentro do prazo de aviso — ou que ja venceram.
 *
 * Certificado ilegivel NAO entra na lista: ele e registrado como aviso proprio
 * no log. Quem le "3 certificados vencendo" precisa poder confiar que os tres
 * sao de prazo.
 */
export async function certificadosVencendo(
  dias = DIAS_DE_AVISO,
  agora = new Date()
): Promise<CertificadoVencendo[]> {
  const integracoes = await prisma.tenant_integrations.findMany({
    where: { tipo: { in: Object.keys(CERTIFICADO_POR_GATEWAY) }, status: 'ativo' },
    select: { tenant_id: true, tipo: true, api_secret: true, token: true, senha: true },
  })

  const vencendo: CertificadoVencendo[] = []

  for (const integ of integracoes) {
    const coluna = CERTIFICADO_POR_GATEWAY[integ.tipo]
    if (!coluna) continue

    const cru = integ[coluna]
    if (!cru) continue

    const pem = maybeDecrypt(cru, env.APP_KEY)
    const validade = validadeDoCertificado(pem)
    if (!validade) {
      logger.warn(
        { evento: 'certificado_ilegivel', gateway: integ.tipo, tenant_id: String(integ.tenant_id) },
        'certificado de gateway nao pode ser lido — confira se o PEM foi colado inteiro'
      )
      continue
    }

    const restantes = diasAte(validade, agora)
    if (restantes <= dias) {
      vencendo.push({
        tenantId: String(integ.tenant_id),
        gateway: integ.tipo,
        diasRestantes: restantes,
        venceEm: validade.toISOString().slice(0, 10),
      })
    }
  }

  return vencendo
}
