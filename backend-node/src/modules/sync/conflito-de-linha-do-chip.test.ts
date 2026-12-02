import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { prisma } from '../../config/database.js'
import { gravarDispositivos } from './sync.routes.js'

/**
 * Telefone repetido vindo da plataforma NAO derruba a leva inteira.
 *
 * ─── Por que este arquivo existe, e por que so agora ──────────────────
 * O `if` que este teste exercita — `donoDaLinha`, em `sync.routes.ts` — existe
 * desde que o sync grava chip: quando a plataforma manda o mesmo numero em dois
 * dispositivos, ele DESCARTA a linha do segundo e conta o caso em
 * `chips_linha_em_conflito`. Ate 29/09/2026 esse ramo nunca tinha sido
 * exercitado: o contador so aparecia como `0` numa fixture.
 *
 * Enquanto nao havia unico no banco para `(tenant_id, linha)`, a falta de teste
 * custava pouco — sem a guarda, o pior era gravar duas linhas do cadastro
 * dizendo ser o mesmo telefone. Com o indice `uk_chips_tenant_linha`, criado
 * em 29/09/2026, o preco mudou de lugar: a violacao passa a acontecer DENTRO
 * da transacao que cobre a leva inteira, e no PostgreSQL um erro ali aborta
 * tudo o que vem depois ("current transaction is aborted").
 *
 * Ou seja: um numero repetido do outro lado passaria a perder os 403
 * dispositivos da rodada, todo dia, ate alguem corrigir na plataforma. E
 * exatamente o modo de falha que `conflito-de-identidade.test.ts` tranca para
 * placa e documento; o chip tinha ficado de fora.
 *
 * O cenario nao e exotico: e o que acontece quando um chip e trocado de
 * aparelho e o cadastro antigo nao e limpo — por alguns dias o mesmo numero
 * aparece em dois dispositivos.
 *
 * ─── Por que e teste de BANCO, e nao de unidade ───────────────────────
 * A guarda so protege se a comparacao dela casar com a do indice. Um teste de
 * unidade sobre a funcao passaria mesmo se o indice normalizasse de outro
 * jeito, e a explosao aconteceria em producao. Aqui os dois estao no mesmo
 * lugar: a guarda evita chegar ao indice, e o indice esta la se ela falhar.
 */

const TENANT = 99_812n

/**
 * O formato que a plataforma devolve, reduzido ao que importa aqui.
 *
 * `icc` e `phone` sao os nomes do outro lado (ver `sync.mapeamento.ts`), e a
 * linha chega dali SO COM DIGITO: o mapeamento aplica `replace(/\D/g, '')`
 * antes de qualquer coisa. Por isso a fixture manda numero com pontuacao em um
 * dos casos — para provar que a guarda enxerga o mesmo telefone que o indice
 * normalizado enxergaria, e nao dois textos diferentes.
 */
function aparelho(n: number, iccid: string, telefone: string) {
  return {
    id: 972000 + n,
    name: `LINHA${n}`,
    uniqueId: `LINHACONF${n}`,
    // Aparelho sem grupo nao vira veiculo (e rastreador de prateleira). O chip
    // e gravado de qualquer forma, mas manter o grupo deixa a fixture igual ao
    // que a plataforma produz para aparelho em uso.
    groupId: 9002,
    imeiequipamento: `86977100000000${n}`,
    placa: `LNH${n}A11`,
    icc: iccid,
    phone: telefone,
    disabled: false,
  }
}

const ICCID = (n: number) => `8955000000000091${String(n).padStart(2, '0')}`

async function limpar() {
  await prisma.device_assignments.deleteMany({ where: { tenant_id: TENANT } })
  await prisma.vehicles.deleteMany({ where: { tenant_id: TENANT } })
  await prisma.devices.deleteMany({ where: { tenant_id: TENANT } })
  await prisma.chips.deleteMany({ where: { tenant_id: TENANT } })
  await prisma.clients.deleteMany({ where: { tenant_id: TENANT } })
}

async function linhasGravadas(): Promise<Array<string | null>> {
  const chips = await prisma.chips.findMany({
    where: { tenant_id: TENANT },
    orderBy: { iccid: 'asc' },
    select: { linha: true },
  })
  return chips.map((c) => c.linha)
}

beforeAll(limpar)
afterAll(async () => {
  await limpar()
  await prisma.tenants.deleteMany({ where: { id: TENANT } })
})

describe('telefone repetido na mesma leva', () => {
  it('grava os DOIS chips, e so a segunda linha fica de fora', async () => {
    const r = await gravarDispositivos(
      [aparelho(1, ICCID(1), '5511977000001'), aparelho(2, ICCID(2), '5511977000001')],
      TENANT
    )

    // O ponto do arquivo: a leva nao foi perdida. Sem a guarda, o indice
    // recusaria o segundo chip dentro da transacao e nada aqui existiria.
    expect(r.chips_criados, 'a transacao inteira caiu por causa de um telefone').toBe(2)
    expect(r.chips_linha_em_conflito).toBe(1)

    // O chip perde o NUMERO, e nao o cadastro: ficar sem o telefone e menos
    // ruim que nao existir.
    expect(await linhasGravadas()).toEqual(['5511977000001', null])
  })

  /**
   * A guarda compara o valor que o mapeamento ja normalizou. Se um dia alguem
   * mover a checagem para antes dessa normalizacao, este caso passa direto e a
   * explosao volta — dentro da transacao, que e o estrago inteiro.
   */
  it('pega o mesmo telefone escrito com pontuacao', async () => {
    const r = await gravarDispositivos(
      [aparelho(3, ICCID(3), '5511977000003'), aparelho(4, ICCID(4), '55 (11) 97700-0003')],
      TENANT
    )
    expect(r.chips_criados).toBe(2)
    expect(r.chips_linha_em_conflito,
      'a guarda nao enxergou o mesmo numero — o indice vai explodir dentro da transacao').toBe(1)
  })

  it('telefones diferentes entram nos dois', async () => {
    const r = await gravarDispositivos(
      [aparelho(5, ICCID(5), '5511977000005'), aparelho(6, ICCID(6), '5511977000006')],
      TENANT
    )
    expect(r.chips_criados).toBe(2)
    expect(r.chips_linha_em_conflito, 'guarda que grita a toa e guarda que sera desligada').toBe(0)
  })
})

describe('telefone que ja estava gravado de uma rodada anterior', () => {
  /**
   * O caso de todo dia: a plataforma nao muda, e a sincronizacao roda de novo.
   * A guarda precisa enxergar o chip que JA ESTA no banco, e nao so os da leva
   * corrente — senao a segunda rodada e que derrubaria tudo.
   */
  it('o numero de um chip existente nao e copiado para um chip novo', async () => {
    await gravarDispositivos([aparelho(7, ICCID(7), '5511977000007')], TENANT)

    const r = await gravarDispositivos([aparelho(8, ICCID(8), '5511977000007')], TENANT)

    expect(r.chips_criados, 'a rodada seguinte caiu inteira').toBe(1)
    expect(r.chips_linha_em_conflito).toBe(1)

    const novo = await prisma.chips.findFirst({
      where: { tenant_id: TENANT, iccid: ICCID(8) }, select: { linha: true },
    })
    expect(novo?.linha, 'o numero foi copiado para o segundo chip').toBeNull()
  })

  /**
   * O contrario tambem precisa valer: o chip que JA E o dono daquele numero
   * continua podendo ser atualizado. Sem a exclusao do proprio id, rodar a
   * sincronizacao duas vezes faria todo chip entrar em conflito consigo mesmo
   * e perder o telefone na segunda passada — um apagamento em massa, em
   * silencio, com o contador subindo como se fosse trabalho bem feito.
   */
  it('o proprio dono do numero nao entra em conflito consigo mesmo', async () => {
    await gravarDispositivos([aparelho(9, ICCID(9), '5511977000009')], TENANT)
    const r = await gravarDispositivos([aparelho(9, ICCID(9), '5511977000009')], TENANT)

    expect(r.chips_linha_em_conflito, 'o chip entrou em conflito com ele mesmo').toBe(0)

    const mesmo = await prisma.chips.findFirst({
      where: { tenant_id: TENANT, iccid: ICCID(9) }, select: { linha: true },
    })
    expect(mesmo?.linha, 'a segunda rodada apagou o telefone do proprio dono')
      .toBe('5511977000009')
  })
})
