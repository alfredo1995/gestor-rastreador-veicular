/**
 * A porta pela qual o cliente abre a PROPRIA fatura, sem login.
 *
 * ─── Por que nao da para usar o `id` ──────────────────────────────────
 * Ate 25/08/2026 a regua de cobranca mandava `/portal/faturas/{id}`. Alem de
 * a pagina nao existir, o endereco era o proprio numero sequencial da fatura:
 * quem recebesse o link da fatura 4012 abriria a 4011 trocando um digito — de
 * outro cliente, e possivelmente de outra empresa. Endereco adivinhavel para
 * dado financeiro nao e detalhe de implementacao, e a falha inteira.
 *
 * Contrato (`contracts.token`) e pesquisa de satisfacao (`nps_responses.token`)
 * ja resolviam isso do jeito certo desde antes. Esta e a terceira copia do
 * mesmo padrao, e por isso ela mora num arquivo proprio em vez de nascer solta
 * dentro do worker da regua.
 *
 * ─── Por que sob demanda, e nao na criacao da fatura ──────────────────
 * Token e porta aberta. Fatura que ninguem cobrou nao precisa de uma. Gerar
 * so na hora de montar o link mantem a superficie do tamanho do que
 * efetivamente saiu para o cliente — e evita ter de preencher o campo em todas
 * as faturas que ja existem.
 *
 * ─── Por que 32 bytes ─────────────────────────────────────────────────
 * 64 caracteres hexadecimais, o mesmo tamanho do token de contrato. Adivinhar
 * um por tentativa e inviavel, e o limite de rota publica cobre o resto.
 */

import crypto from 'node:crypto'
import { prisma } from '../../config/database.js'

/** Um token novo, no formato que a coluna aceita (VarChar(64)). */
export function novoTokenPublico(): string {
  return crypto.randomBytes(32).toString('hex')
}

/**
 * O token publico da fatura — o que ja existe, ou um recem-criado.
 *
 * Reaproveitar e proposital: a mesma fatura e cobrada varias vezes pela regua
 * (aviso, vencimento, atraso). Um token novo por disparo faria o link do
 * primeiro aviso parar de funcionar quando o segundo saisse, e o cliente que
 * guardou a mensagem antiga cairia num "fatura nao encontrada" que parece
 * defeito do sistema.
 */
export async function tokenPublicoDaFatura(invoiceId: bigint | number): Promise<string> {
  const id = BigInt(invoiceId)

  const atual = await prisma.invoices.findUnique({
    where: { id },
    select: { token_publico: true },
  })
  if (atual?.token_publico) return atual.token_publico

  const token = novoTokenPublico()
  await prisma.invoices.update({ where: { id }, data: { token_publico: token } })
  return token
}
