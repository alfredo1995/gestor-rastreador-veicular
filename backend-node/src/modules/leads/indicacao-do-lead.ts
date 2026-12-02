/**
 * A recompensa do parceiro que indicou o lead, CONGELADA na conversao.
 *
 * O Fechamento de Indicadores soma `client_leads.indicador_recompensa`, e nao
 * `indicadores.recompensa_padrao`. Se somasse o valor combinado de hoje, subir
 * de R$ 50 para R$ 80 reescreveria todo mes ja apurado — e o fechamento de
 * agosto, ja pago, passaria a dizer que se deve mais.
 *
 * Todo caminho que torna o lead GANHO passa por aqui: o cadastro ja ganho, a
 * edicao, o arrastar no funil (`/transition`) e o converter em cliente
 * (`/convert`). Esquecer um deles e o parceiro que trouxe o negocio sumir do
 * fechamento sem erro nenhum.
 */

import type { Prisma } from '@prisma/client'
import { prisma } from '../../config/database.js'

export async function recompensaDoIndicador(
  tenantId: bigint,
  indicadorId: bigint | null | undefined
): Promise<Prisma.Decimal | null> {
  if (indicadorId == null) return null
  const ind = await prisma.indicadores.findFirst({
    where: { id: indicadorId, tenant_id: tenantId },
    select: { recompensa_padrao: true },
  })
  return ind?.recompensa_padrao ?? null
}

/**
 * Campos a gravar quando o lead passa a GANHO: data da conversao (se ainda nao
 * havia) e a recompensa congelada. `data_conversao` entra aqui porque o
 * cadastro e a edicao marcavam `convertido` SEM data — e o fechamento, que
 * filtra por data, nunca veria esses leads.
 */
export async function camposDaConversao(
  tenantId: bigint,
  indicadorId: bigint | null | undefined,
  dataAtual: Date | null | undefined
): Promise<{ data_conversao: Date; indicador_recompensa: Prisma.Decimal | null }> {
  return {
    data_conversao: dataAtual ?? new Date(),
    indicador_recompensa: await recompensaDoIndicador(tenantId, indicadorId),
  }
}
