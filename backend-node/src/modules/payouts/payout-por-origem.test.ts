/**
 * Duas pessoas de tabelas diferentes com o mesmo id sao DUAS pessoas.
 *
 * ─── O defeito que este arquivo impede ────────────────────────────────
 *
 * `previewTecnicos` devolve duas origens de proposito: `installers`, com o valor
 * apurado das OS, e `users` com perfil instalador/suporte, sempre com 0 ("sem
 * fonte direta de valor a pagar" — a linha existe para alguem ajustar a mao).
 *
 * O unico era `(tenant_id, tipo, pessoa_id, periodo)`, sem `pessoa_origem`. E
 * `installers.id` e `users.id` sao sequencias INDEPENDENTES: colidem o tempo
 * todo. Medido em 28/08/2026, no aceite:
 *
 *     previa:  pessoa_id 8 · installers · R$ 540,00
 *              pessoa_id 8 · users      · R$   0,00
 *     gravado: UMA linha             · R$   0,00
 *
 * O `generate` criava a linha de `installers` e entao encontrava a de `users`
 * como "ja existente" — mesma chave — e atualizava o valor para zero. **O
 * fechamento pagava ZERO a quem trabalhou**, sem erro em lugar nenhum: um zero
 * se le como "nao produziu neste mes".
 *
 * So aparece depois que o tecnico ganha conta no painel. Ate ali existe apenas a
 * linha de `installers`, e foi por isso que o defeito ficou escondido ate o dia
 * em que criamos o usuario do tecnico para testar o app.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { prisma } from '../../config/database.js'
import { tenantDeTeste } from '../../test-support/api.js'

const PERIODO = `20${Date.now().toString().slice(-2)}-01`
let tenant: number
const lixo: bigint[] = []

beforeAll(async () => { tenant = await tenantDeTeste() })
afterAll(async () => { await prisma.payouts.deleteMany({ where: { id: { in: lixo } } }) })

async function criar(origem: string, valor: number, pessoaId = 777) {
  const agora = new Date()
  const p = await prisma.payouts.create({
    data: {
      tenant_id: BigInt(tenant), tipo: 'tecnico', periodo: PERIODO,
      pessoa_id: BigInt(pessoaId), pessoa_origem: origem,
      pessoa_nome: `PESSOA ${origem}`, valor_total: valor,
      status: 'pendente', created_at: agora, updated_at: agora,
    },
  })
  lixo.push(p.id)
  return p
}

describe('fechamento · a identidade da pessoa inclui a origem', () => {
  /**
   * O teste central. Antes da correcao, a segunda chamada violaria o unico
   * `(tenant, tipo, pessoa_id, periodo)` e o `generate` trataria as duas como a
   * mesma pessoa — sobrescrevendo R$ 540 por R$ 0.
   */
  it('mesmo id em tabelas diferentes convive, com valores proprios', async () => {
    const inst = await criar('installers', 540)
    const user = await criar('users', 0)

    expect(inst.id).not.toBe(user.id)
    const linhas = await prisma.payouts.findMany({
      where: { tenant_id: BigInt(tenant), tipo: 'tecnico', periodo: PERIODO, pessoa_id: 777n },
      select: { pessoa_origem: true, valor_total: true },
      orderBy: { valor_total: 'desc' },
    })
    expect(linhas, 'as duas origens tinham de coexistir').toHaveLength(2)
    expect(Number(linhas[0].valor_total), 'o valor apurado nao pode ter sido zerado').toBe(540)
    expect(linhas[0].pessoa_origem).toBe('installers')
  })

  /**
   * O unico continua existindo — so ficou mais especifico. Repetir a MESMA
   * origem para a mesma pessoa e periodo tem de ser recusado, senao o
   * fechamento passaria a poder pagar duas vezes.
   */
  it('a mesma origem repetida continua sendo recusada', async () => {
    await criar('installers', 100, 888)
    await expect(criar('installers', 100, 888)).rejects.toThrow()
  })

  /**
   * A guarda afirma sobre o SCHEMA EM USO, e nao sobre o arquivo de migracao:
   * migracao que nao rodou nao protege nada, e este projeto ja instalou banco
   * com metade dos deltas por rodar so o `db push`.
   */
  it('o indice unico no banco inclui pessoa_origem', async () => {
    const idx = await prisma.$queryRaw<Array<{ indexdef: string }>>`
      SELECT indexdef FROM pg_indexes
       WHERE tablename = 'payouts' AND indexdef LIKE '%UNIQUE%'
    `
    const comOrigem = idx.some((i) => i.indexdef.includes('pessoa_origem'))
    expect(comOrigem, `nenhum unico com pessoa_origem:\n${idx.map((i) => i.indexdef).join('\n')}`).toBe(true)

    // E o antigo, que causava a colisao, nao pode ter sobrado: mantido ao lado,
    // ele continuaria recusando a segunda origem.
    const antigo = idx.some((i) =>
      i.indexdef.includes('tipo, pessoa_id, periodo') && !i.indexdef.includes('pessoa_origem'))
    expect(antigo, 'o indice antigo ainda existe e mantem o defeito de pe').toBe(false)
  })
})
