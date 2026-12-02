import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * O AGENDAMENTO QUE VOLTA DIFERENTE DO QUE FOI SALVO.
 *
 * ─── O prejuizo real, medido em 08/10/2026 ────────────────────────────
 *
 * Relato, tres vezes em dois dias: "o agendamento fica trocando o horario", e
 * depois "o agendamento AINDA troca o horario". O campo e a Proxima Acao do
 * lead — o unico `<input type="datetime-local">` do painel.
 *
 * O defeito foi corrigido na camada errada pela manha, e a razao e esta: o
 * fuso da coluna foi DEDUZIDO do codigo em vez de medido no banco. Medido
 * depois, pelo Prisma, contra a coluna de verdade:
 *
 *   instante enviado:    2026-10-08T16:40:00.000Z   (13:40 em Sao Paulo)
 *   gravado na coluna:   13:40            <- a HORA DE PAREDE, nao o instante
 *   Prisma devolve:      13:40:00.000Z    <- um `Z` que e MENTIRA
 *
 * `timestamp without time zone` nao guarda fuso: o Prisma converte o instante
 * pelo fuso da SESSAO do PostgreSQL na ESCRITA e **nao converte na LEITURA**.
 * Essa assimetria era a causa. A correcao da manha trocou o recorte do ISO por
 * conversao na tela — e so inverteu o SINAL do erro, de +3h para -3h.
 *
 * ─── Por que o teste e de IDA E VOLTA ─────────────────────────────────
 *
 * A guarda que existia media a tela contra a tela. Esta mede o unico contrato
 * que importa para quem agenda: **o instante que foi salvo e o instante que a
 * API devolve.** Ela reprova nos DOIS defeitos — no de +3h e no de -3h —
 * porque nenhum dos dois sobrevive a uma ida e volta honesta.
 *
 * E ela nao olha para o relogio de hoje: `TZ` do processo de teste pode ser
 * qualquer um, e o que se afirma e a IGUALDADE entre o que entrou e o que
 * saiu. Guarda ancorada em "deve ser 13:40" fica vermelha so por rodar no CI,
 * que roda em UTC (ver [[tres-relogios-vps-app-banco]]).
 */

const MARCA = 'AGENDAMENTO_INSTANTE'

let api: ApiDeTeste
let tenantId: number
const criados: bigint[] = []

/** 13:40 em Sao Paulo, e 16:40 em Greenwich — a diferenca que o defeito tinha. */
const INSTANTE = '2026-10-09T16:40:00.000Z'

function corpoDoLead(extra: Record<string, unknown> = {}) {
  const sufixo = String(Date.now()).slice(-9)
  return { nome: `${MARCA} ${sufixo}`, telefone: `119${sufixo.slice(0, 8)}`, ...extra }
}

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantId = await tenantDeTeste()
})

afterAll(async () => {
  if (criados.length > 0) await prisma.client_leads.deleteMany({ where: { id: { in: criados } } })
  await api.encerrar()
})

async function criar(extra: Record<string, unknown> = {}): Promise<bigint> {
  const r = await api.post('/api/leads', corpoDoLead(extra))
  expect(r.status).toBe(201)
  const id = BigInt(r.json.data.id)
  criados.push(id)
  return id
}

async function lerPelaRota(id: bigint): Promise<string | null> {
  const r = await api.get(`/api/leads/${id}`)
  expect(r.status, 'nao consegui reler o lead pela rota').toBe(200)
  const v = r.json.data.proxima_acao
  return v === null || v === undefined ? null : String(v)
}

describe('o agendamento do lead e um instante, e volta igual', () => {
  it('a API devolve o MESMO instante que recebeu', async () => {
    const id = await criar({ proxima_acao: INSTANTE })
    const devolvido = await lerPelaRota(id)

    expect(devolvido, 'o agendamento voltou vazio').not.toBeNull()
    expect(
      new Date(devolvido!).getTime(),
      `O agendamento mudou de instante entre o Salvar e o reabrir. Enviado ${INSTANTE}, ` +
        `devolvido ${devolvido}. Diferenca de 3h costuma ser a coluna ter voltado a ser ` +
        '`timestamp without time zone` — ver o cabecalho deste arquivo.',
    ).toBe(new Date(INSTANTE).getTime())
  })

  it('salvar de novo NAO move o horario — tres voltas', async () => {
    /*
     * "Mudou uma vez" e "anda a cada Salvar" sao defeitos diferentes e levam a
     * causas diferentes. O relato era o segundo, e uma unica ida e volta nao o
     * distingue: era preciso reabrir, salvar o que foi lido, e reabrir.
     */
    const id = await criar({ proxima_acao: INSTANTE })
    const vistos: string[] = []

    for (let volta = 0; volta < 3; volta++) {
      const lido = await lerPelaRota(id)
      vistos.push(new Date(lido!).toISOString())
      // Devolve a API exatamente o que ela acabou de entregar — que e o que a
      // tela faz quando a pessoa abre a ficha, mexe noutro campo e salva.
      const r = await api.put(`/api/leads/${id}`, { proxima_acao: lido })
      expect(r.status).toBe(200)
    }

    expect(
      [...new Set(vistos)],
      `O horario andou a cada Salvar: ${vistos.join(' -> ')}. E o defeito de 07-08/10/2026.`,
    ).toEqual([new Date(INSTANTE).toISOString()])
  })

  it('a hora de parede crua, de uma aba antiga, cai no instante certo', async () => {
    /*
     * Aba aberta desde antes do deploy manda "2026-10-09T14:30" sem fuso. O
     * backend resolve no `TZ` do processo. Esta afirmacao e deliberadamente
     * sobre o FUSO DO PROCESSO, e nao sobre um horario fixo: e o unico jeito
     * de ela valer tanto na maquina de quem desenvolve quanto no CI, que roda
     * em UTC.
     */
    const paredeBr = '2026-10-09T14:30'
    const id = await criar({ proxima_acao: paredeBr })
    const devolvido = await lerPelaRota(id)

    expect(new Date(devolvido!).getTime()).toBe(new Date(paredeBr).getTime())
  })

  it('texto que nao e data recebe 422 nomeando o campo, e nao 500', async () => {
    const r = await api.post('/api/leads', corpoDoLead({ proxima_acao: 'semana que vem' }))
    expect(r.status, 'data invalida tem que ser erro de campo, nao erro de servidor').toBe(422)
    expect(JSON.stringify(r.json).toLowerCase()).toContain('proxima')
  })

  it('coluna NAIVE perde o fuso nesta pilha — a medicao que justifica as duas pecas', async () => {
    /*
     * ESTE TESTE NAO OLHA PARA `client_leads`. Ele mede o comportamento do
     * Prisma contra uma coluna `timestamp` e uma `timestamptz` criadas na
     * hora, e e a unica afirmacao deste arquivo que **nao pode ser enganada
     * pelo estado do client gerado**.
     *
     * Medido em 08/10/2026, em producao e na maquina de quem desenvolve, com a
     * sessao do PostgreSQL em `America/Sao_Paulo`:
     *
     *   enviado          2026-10-09T16:40:00.000Z
     *   naive de volta   2026-10-09T13:40:00.000Z   <- 3h a menos
     *   timestamptz      2026-10-09T16:40:00.000Z   <- igual
     *
     * O Prisma converte o instante pelo fuso da SESSAO na escrita e nao
     * converte na leitura: carimba `Z` em hora de parede. Essa assimetria e a
     * causa do agendamento que "troca o horario", e ela nao esta no frontend —
     * foi por isso que a correcao da manha de 08/10 pegou a camada errada.
     *
     * Se um dia o Prisma passar a ler simetricamente, este teste fica vermelho
     * e avisa que o MOTIVO da anotacao mudou — que e a hora de reavaliar, e
     * nao de afrouxar.
     */
    if (process.env.DB_PROVIDER === 'mysql') return

    const alvo = new Date(INSTANTE)
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('CREATE TEMP TABLE t_agendamento (naive timestamp(3), comtz timestamptz(3))')
      await tx.$executeRaw`INSERT INTO t_agendamento VALUES (${alvo}, ${alvo})`
      const [linha] = await tx.$queryRawUnsafe<{ naive: Date; comtz: Date }[]>(
        'SELECT naive, comtz FROM t_agendamento',
      )

      expect(
        linha!.comtz.getTime(),
        'coluna timestamptz devolveu instante diferente do que recebeu — a premissa do conserto caiu',
      ).toBe(alvo.getTime())

      const fusoDaSessao = await tx.$queryRawUnsafe<{ tz: string }[]>("SELECT current_setting('TIMEZONE') AS tz")
      if (fusoDaSessao[0]!.tz === 'UTC') return // em sessao UTC a assimetria se cancela: nada a afirmar

      expect(
        linha!.naive.getTime(),
        `Coluna naive devolveu o instante CERTO com a sessao em ${fusoDaSessao[0]!.tz}. ` +
          'Se isso virou verdade, a assimetria do Prisma acabou e o cabecalho deste teste ' +
          'esta desatualizado — releia antes de mexer na anotacao do schema.',
      ).not.toBe(alvo.getTime())
    })
  })

  it('a coluna e timestamptz no PostgreSQL — o `prisma db push` nao pode reverter', async () => {
    /*
     * A guarda que impede a volta silenciosa. O conserto vive em DUAS pecas, e
     * medi as duas em 08/10/2026:
     *
     * - A anotacao `@db.Timestamptz(3)` conserta o RUNTIME: com ela, o Prisma
     *   le e escreve pelo mesmo caminho e a ida e volta fecha **mesmo sobre
     *   uma coluna naive** (o PostgreSQL converte no implicit cast). Foi por
     *   isso que, ao replantar o defeito so no banco, os testes de ida e volta
     *   acima continuaram verdes: o client gerado ja carregava a anotacao.
     * - O delta que converteu a COLUNA conserta o DADO: o valor guardado passa
     *   a ser um instante de verdade, e para de depender do fuso da sessao do
     *   PostgreSQL — que ninguem declara em lugar nenhum deste repositorio.
     *
     * Entao este `it` nao e redundante com os de cima: ele e o unico que
     * reprova quando a coluna volta a ser naive, e foi assim que eu provei que
     * esta suite reprova (replantei o tipo no banco e so ele ficou vermelho).
     */
    if (process.env.DB_PROVIDER === 'mysql') return

    const [{ data_type: tipo }] = await prisma.$queryRawUnsafe<{ data_type: string }[]>(
      `SELECT data_type FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'client_leads' AND column_name = 'proxima_acao'`,
    )

    expect(
      tipo,
      'client_leads.proxima_acao voltou a ser timestamp sem fuso. Confira se ' +
        '`@db.Timestamptz(3)` continua em prisma/schema.postgres.prisma — sem ela o ' +
        '`db push` do deploy reverte a coluna e o agendamento volta a abrir 3h errado.',
    ).toBe('timestamp with time zone')

    expect(tenantId, 'tenant de teste nao resolveu').toBeGreaterThan(0)
  })
})
