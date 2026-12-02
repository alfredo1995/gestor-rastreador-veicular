/**
 * Identidade repetida VINDA DA PLATAFORMA, e por que ela nao pode explodir.
 *
 * ─── O risco que este arquivo neutraliza ──────────────────────────────
 * Em 27/08/2026 entraram os indices unicos de identidade: placa e CPF/CNPJ
 * passaram a ser unicos por empresa, comparados pelo valor NORMALIZADO.
 *
 * Isso criou um modo de falha novo na sincronizacao, e grave. `gravarClientes`
 * e `gravarDispositivos` percorrem TODOS os registros dentro de UMA
 * transacao — para nao deixar a base pela metade se a rodada morrer no meio.
 * Mas no PostgreSQL, um erro dentro da transacao a ABORTA: as consultas
 * seguintes falham com "current transaction is aborted", e nao ha como
 * capturar e seguir sem savepoint.
 *
 * Ou seja: bastaria a plataforma ter DOIS aparelhos com a mesma placa para a
 * sincronizacao dos 403 veiculos inteira parar de gravar. Uma linha errada do
 * outro lado derrubaria tudo, todo dia, ate alguem corrigir la.
 *
 * E o cenario nao e hipotetico: durante a troca de um rastreador e comum o
 * aparelho novo ser cadastrado na plataforma antes de o antigo ser removido —
 * a mesma placa, em dois dispositivos, por alguns dias.
 *
 * ─── A saida: nao gravar o campo, e CONTAR ────────────────────────────
 * O conflito e detectado ANTES da escrita, e o campo em conflito e deixado de
 * fora. O registro entra sem ele.
 *
 * Nao e invencao: `chips_linha_em_conflito` ja fazia exatamente isto desde a
 * sincronizacao de chips — "o numero ja pertencia a outro chip e por isso nao
 * foi copiado". Aqui a regra e a mesma, para placa e documento.
 *
 * ─── Por que nao pular o registro inteiro ─────────────────────────────
 * Porque o veiculo EXISTE do outro lado e tem um rastreador reportando
 * posicao. Descarta-lo deixaria o aparelho invisivel no RASTOR: sem montagem,
 * sem mapa, sem cobranca. Veiculo sem placa ja e um estado suportado — 91 dos
 * 403 em producao sao assim (maquina pesada, implemento) — e aparece no filtro
 * "Incompletos" da tela, que e onde alguem resolve.
 *
 * O mesmo para o cliente: melhor um cadastro sem documento, visivel e
 * corrigivel, do que um cliente que nao existe.
 */

import type { Prisma } from '@prisma/client'

/** O subconjunto do cliente Prisma que serve dentro de uma transacao. */
type Tx = Prisma.TransactionClient

/**
 * Ja existe OUTRO veiculo desta empresa com esta placa?
 *
 * A comparacao repete a expressao do indice (`upper` + `regexp_replace`), e
 * nao a coluna crua: se aqui comparasse texto puro, `ABC-1234` passaria pela
 * verificacao e seria o BANCO a recusar — que e exatamente a explosao que este
 * arquivo existe para evitar. As duas expressoes precisam continuar iguais;
 * ha teste cobrando.
 */
export async function placaJaUsada(
  tx: Tx, tenantId: bigint, placa: string, exceto: bigint | null
): Promise<boolean> {
  const linhas = await tx.$queryRaw<Array<{ existe: number }>>`
    SELECT 1 AS existe FROM vehicles
     WHERE tenant_id = ${tenantId}
       AND placa IS NOT NULL
       AND upper(regexp_replace(placa, '[^A-Za-z0-9]', '', 'g'))
         = upper(regexp_replace(${placa}, '[^A-Za-z0-9]', '', 'g'))
       AND upper(regexp_replace(${placa}, '[^A-Za-z0-9]', '', 'g')) <> ''
       AND (${exceto}::bigint IS NULL OR id <> ${exceto}::bigint)
     LIMIT 1
  `
  return linhas.length > 0
}

/** Ja existe OUTRO cliente desta empresa com este documento? */
export async function documentoJaUsado(
  tx: Tx, tenantId: bigint, documento: string, exceto: bigint | null
): Promise<boolean> {
  const linhas = await tx.$queryRaw<Array<{ existe: number }>>`
    SELECT 1 AS existe FROM clients
     WHERE tenant_id = ${tenantId}
       AND cpf_cnpj IS NOT NULL
       AND regexp_replace(cpf_cnpj, '[^0-9]', '', 'g')
         = regexp_replace(${documento}, '[^0-9]', '', 'g')
       AND regexp_replace(${documento}, '[^0-9]', '', 'g') <> ''
       AND (${exceto}::bigint IS NULL OR id <> ${exceto}::bigint)
     LIMIT 1
  `
  return linhas.length > 0
}

/**
 * A placa deste aparelho ja pertence a outro veiculo daqui?
 *
 * Aceita `unknown` porque quem chama tem o valor recem-lido da plataforma, que
 * pode vir ausente, vazio ou nem ser texto. Nao ser placa util e o mesmo que
 * nao haver conflito — e devolver isso aqui poupa o chamador de repetir a
 * conferencia de tipo antes de perguntar.
 */
export async function placaEmConflito(
  tx: Tx, tenantId: bigint, placa: unknown, exceto: bigint | null
): Promise<boolean> {
  if (typeof placa !== 'string' || placa === '') return false
  return placaJaUsada(tx, tenantId, placa, exceto)
}
