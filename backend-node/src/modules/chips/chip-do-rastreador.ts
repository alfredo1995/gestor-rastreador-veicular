/**
 * O CHIP QUE NASCE COM O RASTREADOR.
 *
 * ─── Por que existe (09/10/2026) ──────────────────────────────────────
 *
 * O aparelho quase sempre chega do fornecedor com o chip dentro: medido em
 * producao, **408 dos 579 chips estao vinculados a um rastreador**. Mesmo
 * assim eram dois cadastros e duas telas — cadastrar o rastreador, ir a Chips,
 * cadastrar o chip, voltar e usar "vincular" para casar os dois. Tres passos
 * para registrar uma caixa que veio fechada.
 *
 * Enquanto o chip nao existe, o aparelho fica em estoque sem linha: nao da
 * para conferir APN, nem saber de quem e a franquia, e a montagem no veiculo
 * acontece com meia informacao.
 *
 * ─── O que este arquivo NAO faz ───────────────────────────────────────
 *
 * Nao monta o conjunto no veiculo. Chip dentro de aparelho e estoque
 * (`chips.device_id`); rastreador instalado num carro e `device_assignments`,
 * nasce na ORDEM DE SERVICO e e trabalho da gestao. Sao duas perguntas
 * diferentes — "o que tem nesta caixa" e "em qual carro esta esta caixa" — e
 * misturar as duas foi o que o fluxo do sistema separou de proposito.
 *
 * `devices.com_chip` continua sendo ESPELHO: quem decide e `chips.device_id`,
 * e a marca e escrita aqui pelo mesmo caminho que `chips.vinculo.ts` usa —
 * nunca por um campo de formulario (ver `com-chip-nao-e-editavel.test.ts`).
 */

import { z } from 'zod'
import type { Prisma } from '@prisma/client'
import { prisma } from '../../config/database.js'
import { errors } from '../../core/response.js'

/**
 * Linha e ICCID: so digito, com teto de tamanho.
 *
 * Vieram de `chips.routes.ts` para ca quando o cadastro de rastreador passou a
 * criar chip: duas copias da mesma regra ficam iguais ate alguem corrigir uma
 * delas, e a porta esquecida passa a aceitar o que a outra recusa.
 *
 * Os tetos sao MAXIMO, nao tamanho exato: o parque tem 6 linhas mais curtas
 * (identificadores de rastreador que entraram nesse campo pela plataforma) e
 * rejeita-las impediria de editar qualquer outro dado desses chips.
 */
const SO_DIGITOS = /^[0-9]+$/
export const MAX_ICCID = 20
export const MAX_LINHA = 13

/**
 * As mensagens vao escritas porque a padrao do zod chega ate a tela: sem elas,
 * quem cadastra le "String must contain at most 13 character(s)".
 */
export const iccidValido = z
  .string()
  .min(1, 'ICCID e obrigatorio.')
  .max(MAX_ICCID, `ICCID deve ter no maximo ${MAX_ICCID} digitos.`)
  .regex(SO_DIGITOS, 'ICCID deve conter apenas numeros.')

export const linhaValida = z
  .string()
  .max(MAX_LINHA, `Linha deve ter no maximo ${MAX_LINHA} digitos.`)
  .regex(SO_DIGITOS, 'Linha deve conter apenas numeros, no padrao 5511999998877.')

/**
 * Recusa ICCID ou linha que ja existam na empresa.
 *
 * Validacao no SERVIDOR, e nao so na tela: a tela pode ser contornada, e um
 * dia outro cliente da API vai gravar por aqui.
 *
 * O QUE ISTO NAO COBRE, e e bom estar escrito: a sincronizacao grava chip
 * direto pelo Prisma (`sync.routes.ts`), sem passar por aqui. Ela tem a
 * propria protecao — procura por ICCID e COMPLETA o chip existente em vez de
 * criar outro — mas nao olha a linha. Tambem nao ha indice unico no banco;
 * colocar um exigiria antes conferir o passivo das outras empresas, o que nao
 * foi feito. Esta checagem cobre o caminho por onde uma pessoa cadastra.
 *
 * `ignorarId` existe para a EDICAO: sem ele, salvar um chip sem mexer no ICCID
 * acusaria conflito com ele mesmo.
 */
export async function recusarChipJaExistente(
  tenantId: number,
  campos: { iccid?: unknown; linha?: unknown },
  ignorarId?: bigint
): Promise<void> {
  const checagens: Array<{ campo: 'iccid' | 'linha'; valor: string; rotulo: string }> = []
  if (typeof campos.iccid === 'string' && campos.iccid !== '') {
    checagens.push({ campo: 'iccid', valor: campos.iccid, rotulo: 'ICCID' })
  }
  if (typeof campos.linha === 'string' && campos.linha !== '') {
    checagens.push({ campo: 'linha', valor: campos.linha, rotulo: 'Numero' })
  }

  for (const c of checagens) {
    const existente = await prisma.chips.findFirst({
      where: {
        tenant_id: BigInt(tenantId),
        [c.campo]: c.valor,
        ...(ignorarId ? { id: { not: ignorarId } } : {}),
      },
      select: { id: true },
    })
    if (existente) {
      // 409 e nao 422: o dado enviado esta bem formado, o problema e que ele
      // ja esta em uso. A mensagem diz o valor de volta para quem digitou
      // conferir se errou um digito.
      throw errors.conflict(`Esse ${c.rotulo} já existe: ${c.valor}.`)
    }
  }
}

/**
 * O chip como o cadastro do RASTREADOR o aceita.
 *
 * Subconjunto do corpo de `POST /chips`: `status` nao vem (chip dentro de
 * aparelho nasce `em_uso`, e nao em estoque) e `multioperadora` tambem nao —
 * e detalhe de contrato que quem registra a caixa chegando nao tem a mao.
 */
export const chipDoRastreadorSchema = z.object({
  iccid: iccidValido,
  linha: linhaValida.optional().nullable(),
  numero: z.string().max(20).optional().nullable(),
  operadora: z.string().max(50).optional().nullable(),
  apn: z.string().max(100).optional().nullable(),
  pacote_dados: z.string().max(50).optional().nullable(),
  fornecedor: z.string().max(100).optional().nullable(),
  valor: z.coerce.number().nonnegative().optional().nullable(),
})

export type ChipDoRastreador = z.infer<typeof chipDoRastreadorSchema>

/** O pedido traz chip para valer? Sem ICCID nao ha chip que se identifique. */
export function temChip(bruto: unknown): boolean {
  if (!bruto || typeof bruto !== 'object') return false
  const iccid = (bruto as { iccid?: unknown }).iccid
  return typeof iccid === 'string' && iccid.trim() !== ''
}

/**
 * Grava o chip ja dentro do aparelho, na transacao de quem chama.
 *
 * `status: 'em_uso'` e `com_chip: 1` sao exatamente o que `vincular` escreve
 * — chip dentro de aparelho nao esta mais em estoque, e a listagem de
 * rastreadores le o espelho.
 */
export async function gravarChipDoRastreador(
  tx: Prisma.TransactionClient,
  chip: ChipDoRastreador,
  tenantId: number,
  deviceId: bigint,
): Promise<void> {
  const agora = new Date()
  await tx.chips.create({
    data: {
      tenant_id: BigInt(tenantId),
      device_id: deviceId,
      iccid: chip.iccid,
      linha: chip.linha ?? null,
      numero: chip.numero ?? null,
      operadora: chip.operadora ?? null,
      apn: chip.apn ?? null,
      pacote_dados: chip.pacote_dados ?? null,
      fornecedor: chip.fornecedor ?? null,
      valor: chip.valor ?? null,
      status: 'em_uso',
      created_at: agora,
      updated_at: agora,
    } as Prisma.chipsUncheckedCreateInput,
  })
  await tx.devices.update({ where: { id: deviceId }, data: { com_chip: 1, updated_at: agora } })
}
