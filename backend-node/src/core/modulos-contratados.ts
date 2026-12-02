/**
 * Modulo contratado — o que a empresa PAGA para usar, alem do plano.
 *
 * A contratacao mora em `tenant_assinaturas` (uma linha ativa por modulo), e
 * quem a cria e o super_admin em Modulos e Precos, depois do "Quero ativar"
 * da Minha Conta. Ate 26/09/2026 a Nota Fiscal aparecia no MENU de toda
 * empresa, tivesse contratado ou nao (a emissao ja era recusada sem contrato).
 * O dono pediu: "servico opcional, contratado por CNPJ" — so aparece para quem
 * contratou.
 *
 * Medido em producao no mesmo dia, antes de fechar: so a empresa 2 tinha a
 * NFS-e contratada, e NENHUMA empresa tinha nota emitida ou configuracao
 * fiscal — fechar nao tirou nada de quem usava.
 *
 * O MENU pergunta aqui (via `/auth/me`). A API da Nota Fiscal ja tinha a
 * propria regra — sem contrato, `/fiscal/status` explica "nao contratada" e a
 * emissao responde 422 `sem_contrato` (fiscal.module.test.ts) —, entao nao
 * ganhou trava extra: um 403 generico apagaria a explicacao que a tela mostra.
 */

import { prisma } from '../config/database.js'

/** Os modulos com assinatura vigente hoje nesta empresa. */
export async function modulosContratados(tenantId: number | bigint): Promise<string[]> {
  const hoje = new Date()
  const linhas = await prisma.tenant_assinaturas.findMany({
    where: {
      tenant_id: BigInt(tenantId),
      status: 'ativo',
      inicio: { lte: hoje },
      OR: [{ fim: null }, { fim: { gte: hoje } }],
    },
    select: { modulo: true },
  })
  return [...new Set(linhas.map((l) => l.modulo))]
}
