/**
 * Emite a NFS-e quando a empresa pediu emissao automatica.
 *
 * Estava dentro de `cobrancas.service.ts` e era chamada SO pela baixa manual:
 * pagamento confirmado por webhook ou pela conferencia diaria nunca emitia
 * nota, mesmo com `emitir_nota_automatica` ligado. Isso so aparece na apuracao
 * do mes, com o prazo de emissao ja vencido (analise de 17/09/2026).
 *
 * Em modulo proprio porque agora tem DOIS chamadores — a baixa manual e a
 * baixa pelo gateway — e faze-los importar um ao outro criaria ciclo.
 *
 * Nunca derruba a baixa: o dinheiro entrou, e falhar a confirmacao do
 * pagamento porque a prefeitura estava fora do ar seria trocar um problema
 * pequeno por um grande. A nota fica para emissao manual, que a tela ja tem.
 */
import { logger } from '../../utils/logger.js'
import { parametros } from '../empresa/empresa.parametros.js'
import { emitir as emitirNotaFiscal } from '../../services/fiscal/nfse-service.js'

export async function emitirNotaSeAutomatico(
  tenantId: bigint, invoiceId: bigint, clientId: bigint | null, valor: number
): Promise<void> {
  try {
    const cfg = await parametros(Number(tenantId), ['emitir_nota_automatica'])
    if (!cfg.emitir_nota_automatica) return
    const r = await emitirNotaFiscal({ tenantId, invoiceId, clientId, valor })
    if (!r.emitida) {
      logger.warn(
        { evento: 'nfse_automatica_recusada', tenant_id: Number(tenantId), invoice_id: Number(invoiceId), motivo: r.motivo },
        'nota automatica nao saiu; a fatura continua paga'
      )
    }
  } catch (e) {
    logger.error(
      { evento: 'nfse_automatica_falhou', tenant_id: Number(tenantId), invoice_id: Number(invoiceId), erro: String(e) },
      'nota automatica falhou; a fatura continua paga'
    )
  }
}
