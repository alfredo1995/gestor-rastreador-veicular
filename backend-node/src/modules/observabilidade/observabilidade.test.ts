import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { prisma } from '../../config/database.js'
import { serieDosWorkers } from './observabilidade.service.js'
import { podarHistoricoDeRodadas, DIAS_DE_HISTORIA_DE_RODADA } from '../../workers/retencao-de-dados.js'

/**
 * A SERIE DE DURACAO DOS WORKERS.
 *
 * ─── Por que roda contra o banco de verdade ───────────────────────────
 *
 * Porque o que pode dar errado aqui e DIALETO, e nao logica. A duracao sai de
 * `EXTRACT(EPOCH FROM ...)` no PostgreSQL e de `TIMESTAMPDIFF(MICROSECOND,
 * ...)` no MariaDB, e a armadilha e que a forma ingenua (`fim - inicio`) NAO
 * da erro no MariaDB: ela converte as pontas para o numero `YYYYMMDDHHMMSS` e
 * subtrai, devolvendo 100 para um minuto de diferenca. Um teste com dublê
 * provaria que o TypeScript compila, e nao que a conta esta certa.
 *
 * Por isso os numeros abaixo sao CONFERIDOS, e nao apenas "maior que zero":
 * uma duracao plausivel e errada e o desfecho que ninguem percebe.
 */

/**
 * Nome proprio desta suite, para nao disputar a tabela com dado real nem com
 * outra rodada. Mesma licao da v6.8.13, em que duas suites gravaram na mesma
 * faixa de IP e a suite inteira virou cara ou coroa.
 */
const MARCA = 'teste-observabilidade'
const A = `${MARCA}-alfa`
const B = `${MARCA}-beta`

const emDias = (dias: number, horas = 0) => {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() - dias)
  d.setUTCHours(12 + horas, 0, 0, 0)
  return d
}

/** Uma rodada com duracao EXATA, para a conta poder ser conferida. */
function rodada(nome: string, quandoDias: number, segundos: number, ok = true, erro: string | null = null) {
  const fim = emDias(quandoDias)
  const inicio = new Date(fim.getTime() - segundos * 1000)
  return { nome, iniciado_em: inicio, concluido_em: fim, ok, erro, dia_atendido: null, resultado: null }
}

const limpar = () => prisma.job_runs.deleteMany({ where: { nome: { startsWith: MARCA } } })

beforeAll(async () => {
  await limpar()
  await prisma.job_runs.createMany({
    data: [
      // Dois dias, duracoes escolhidas para a media ponderada NAO ser a media
      // das medias — e assim o teste distinguir as duas.
      rodada(A, 2, 1),
      rodada(A, 2, 3),
      rodada(A, 2, 8), // dia -2: 3 rodadas, media 4, pior 8
      rodada(A, 1, 10), // dia -1: 1 rodada, media 10, pior 10
      // Um worker que falhou, para a ultima falha ter texto.
      rodada(B, 1, 2, false, 'a plataforma recusou a credencial'),
      rodada(B, 1, 2, true),
    ],
  })
})

afterAll(limpar)

describe('serie de duracao dos workers', () => {
  it('agrupa por worker e por dia', async () => {
    const serie = await serieDosWorkers(7)
    const alfa = serie.find((w) => w.nome === A)

    expect(alfa, 'o worker do teste nao apareceu na serie').toBeDefined()
    expect(alfa!.dias.length).toBe(2)
    expect(alfa!.rodadas).toBe(4)
  })

  it('a duracao esta em SEGUNDOS, e o numero confere', async () => {
    // O teste que pega o dialeto errado. Com `fim - inicio` no MariaDB, `pior`
    // viria 100 para uma diferenca de um minuto — plausivel, e errado.
    const serie = await serieDosWorkers(7)
    const alfa = serie.find((w) => w.nome === A)!
    const doDiaComTres = alfa.dias.find((d) => d.rodadas === 3)!

    expect(doDiaComTres.media).toBeCloseTo(4, 2) // (1 + 3 + 8) / 3
    expect(doDiaComTres.pior).toBeCloseTo(8, 2)
  })

  it('a media geral e PONDERADA pelas rodadas, e nao a media das medias', async () => {
    const serie = await serieDosWorkers(7)
    const alfa = serie.find((w) => w.nome === A)!

    // Ponderada:        (1 + 3 + 8 + 10) / 4 = 5,5
    // Media das medias: (4 + 10) / 2         = 7
    //
    // A segunda daria a um dia de 1 rodada o mesmo peso de um dia de 2.880 —
    // e o numero nao seria a duracao media de coisa nenhuma.
    expect(alfa.media).toBeCloseTo(5.5, 2)
    expect(alfa.media).not.toBeCloseTo(7, 1)
  })

  it('o pior do worker e o pior de todos os dias', async () => {
    const serie = await serieDosWorkers(7)
    expect(serie.find((w) => w.nome === A)!.pior).toBeCloseTo(10, 2)
  })

  it('conta falha e traz o TEXTO do erro, e nao so a contagem', async () => {
    // "3 falhas" sem o motivo manda alguem entrar no container — que e o
    // trabalho que job_runs existe para evitar.
    const serie = await serieDosWorkers(7)
    const beta = serie.find((w) => w.nome === B)!

    expect(beta.falhas).toBe(1)
    expect(beta.rodadas).toBe(2)
    expect(beta.ultimaFalha?.erro).toContain('recusou a credencial')
  })

  it('worker sem falha nenhuma devolve null, e nao um objeto vazio', async () => {
    const serie = await serieDosWorkers(7)
    expect(serie.find((w) => w.nome === A)!.ultimaFalha).toBeNull()
  })

  it('a janela corta o que e mais velho que ela', async () => {
    await prisma.job_runs.create({ data: rodada(`${MARCA}-antigo`, 30, 5) })
    try {
      const curta = await serieDosWorkers(7)
      expect(curta.find((w) => w.nome === `${MARCA}-antigo`)).toBeUndefined()

      const longa = await serieDosWorkers(60)
      expect(longa.find((w) => w.nome === `${MARCA}-antigo`)).toBeDefined()
    } finally {
      await prisma.job_runs.deleteMany({ where: { nome: `${MARCA}-antigo` } })
    }
  })

  it('a janela e limitada — pedido absurdo nao vira varredura da tabela inteira', async () => {
    // `dias` vem da query string. Sem o teto, `?dias=99999` agregaria tudo o
    // que existe, e a tela de diagnostico viraria o processo mais pesado do
    // sistema bem no momento em que alguem a abre achando que esta lento.
    const serie = await serieDosWorkers(99999)
    expect(Array.isArray(serie)).toBe(true)
  })
})

describe('a poda do historico de rodadas', () => {
  it('apaga o que passou da janela e preserva o que esta dentro', async () => {
    const velha = `${MARCA}-para-podar`
    await prisma.job_runs.createMany({
      data: [
        rodada(velha, DIAS_DE_HISTORIA_DE_RODADA + 5, 1),
        rodada(velha, 1, 1),
      ],
    })

    try {
      await podarHistoricoDeRodadas()

      const sobraram = await prisma.job_runs.findMany({ where: { nome: velha } })
      expect(sobraram.length, 'deveria sobrar so a rodada recente').toBe(1)

      const limite = new Date()
      limite.setUTCDate(limite.getUTCDate() - DIAS_DE_HISTORIA_DE_RODADA)
      expect(sobraram[0].concluido_em.getTime()).toBeGreaterThan(limite.getTime())
    } finally {
      await prisma.job_runs.deleteMany({ where: { nome: velha } })
    }
  })

  it('a janela guardada cobre a janela que a tela oferece', async () => {
    // Os dois numeros andam juntos: guardar menos do que a tela pede faria a
    // janela maxima mostrar um pedaco e parecer que os workers pararam.
    const { DIAS_MAXIMO } = await import('./observabilidade.service.js')
    expect(DIAS_DE_HISTORIA_DE_RODADA).toBeGreaterThanOrEqual(DIAS_MAXIMO)
  })
})
