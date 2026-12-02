import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import { prisma } from '../config/database.js'
import {
  registrarExecucao,
  carregarUltimasRodadas,
  limparRodadasAntigas,
} from './registro-de-execucoes.js'
import { _paraTeste } from './agendador.js'

/**
 * O agendador precisa lembrar do que fez antes do restart.
 *
 * Sem isto acontecem duas coisas, e a segunda e cara:
 *
 *  1. `GET /automations/workers` devolve `ultima_execucao: null` para os jobs
 *     diarios depois de qualquer deploy, e a tela de Sincronizacao afirma
 *     "ainda nao rodou" sobre um job que rodou. Em 21/08/2026 isso levou a
 *     conclusao de que a sincronizacao estava quebrada — ela nao estava.
 *
 *  2. `diaAtendido` some, e a janela diaria tem 55 minutos. Um restart as
 *     04:30 refaz a rodada das 04:00. Em `sync-cadastros` e trabalho repetido;
 *     em `regua-cobranca` e a mesma cobranca saindo duas vezes para os mesmos
 *     clientes.
 */

const PREFIXO = 'teste-registro-'
const nome = (s: string) => PREFIXO + s

async function limpar(): Promise<void> {
  await prisma.job_runs.deleteMany({ where: { nome: { startsWith: PREFIXO } } })
}

beforeEach(limpar)
afterAll(limpar)

describe('registro de execucoes', () => {
  it('grava a rodada e devolve a mais recente', async () => {
    const j = nome('gravar')
    await registrarExecucao({
      nome: j, diaAtendido: null,
      iniciadoEm: new Date('2026-08-21T10:00:00Z'),
      concluidoEm: new Date('2026-08-21T10:00:05Z'),
      ok: true, resultado: { veiculos: 402 }, erro: null,
    })

    const mapa = await carregarUltimasRodadas([j])
    expect(mapa.get(j)?.ok).toBe(true)
    expect(mapa.get(j)?.concluidoEm.toISOString()).toBe('2026-08-21T10:00:05.000Z')
  })

  it('entre varias rodadas, traz a ULTIMA — nao a primeira', async () => {
    const j = nome('varias')
    for (const [h, ok] of [[10, true], [11, false], [12, true]] as const) {

      await registrarExecucao({
        nome: j, diaAtendido: null,
        iniciadoEm: new Date(`2026-08-21T${h}:00:00Z`),
        concluidoEm: new Date(`2026-08-21T${h}:00:01Z`),
        ok, resultado: null, erro: ok ? null : 'falhou',
      })
    }
    const mapa = await carregarUltimasRodadas([j])
    expect(mapa.get(j)?.concluidoEm.toISOString()).toBe('2026-08-21T12:00:01.000Z')
    expect(mapa.get(j)?.ok).toBe(true)
  })

  it('guarda o dia atendido do job diario — e o que impede a repeticao', async () => {
    const j = nome('diario')
    await registrarExecucao({
      nome: j, diaAtendido: '2026-08-21',
      iniciadoEm: new Date(), concluidoEm: new Date(),
      ok: true, resultado: null, erro: null,
    })
    expect((await carregarUltimasRodadas([j])).get(j)?.diaAtendido).toBe('2026-08-21')
  })

  it('job sem historico simplesmente nao aparece no mapa', async () => {
    const mapa = await carregarUltimasRodadas([nome('nunca-rodou')])
    expect(mapa.has(nome('nunca-rodou'))).toBe(false)
  })

  it('lista vazia nao vai ao banco', async () => {
    expect((await carregarUltimasRodadas([])).size).toBe(0)
  })

  it('resultado gigante e cortado — a tabela e para saber SE rodou', async () => {
    const j = nome('gigante')
    await registrarExecucao({
      nome: j, diaAtendido: null,
      iniciadoEm: new Date(), concluidoEm: new Date(),
      ok: true, resultado: { lixo: 'x'.repeat(50_000) }, erro: null,
    })
    const linha = await prisma.job_runs.findFirst({ where: { nome: j } })
    expect((linha?.resultado ?? '').length).toBeLessThanOrEqual(2000)
  })

  it('erro de gravacao NAO derruba o job — a rodada ja aconteceu', async () => {
    // `nome` tem 60 caracteres no banco. Passar de 60 faz o insert falhar, e
    // `registrarExecucao` tem de engolir: o trabalho ja foi feito, e dar o job
    // por falho porque o registro nao coube seria trocar o efeito pelo relato.
    await expect(
      registrarExecucao({
        nome: 'x'.repeat(200), diaAtendido: null,
        iniciadoEm: new Date(), concluidoEm: new Date(),
        ok: true, resultado: null, erro: null,
      })
    ).resolves.toBeUndefined()
  })

  it('a poda apaga o antigo e preserva o recente', async () => {
    const velho = nome('velho')
    const novo = nome('novo')
    const haMuito = new Date(Date.now() - 90 * 24 * 3600 * 1000)
    await registrarExecucao({
      nome: velho, diaAtendido: null, iniciadoEm: haMuito, concluidoEm: haMuito,
      ok: true, resultado: null, erro: null,
    })
    await registrarExecucao({
      nome: novo, diaAtendido: null, iniciadoEm: new Date(), concluidoEm: new Date(),
      ok: true, resultado: null, erro: null,
    })

    await limparRodadasAntigas(30)

    expect(await prisma.job_runs.count({ where: { nome: velho } })).toBe(0)
    expect(await prisma.job_runs.count({ where: { nome: novo } })).toBe(1)
  })
})

describe('a janela diaria — por que perder o `diaAtendido` custa caro', () => {
  it('dentro da janela e sem dia atendido, o job diario roda', () => {
    const job = { horario: '04:00', diaAtendido: null } as never
    const dentroDaJanela = new Date(2026, 7, 21, 4, 30)
    expect(_paraTeste.jobDiarioVenceu(job, dentroDaJanela)).toBe(true)
  })

  it('com o dia ja atendido, NAO roda de novo — restart as 04:30 nao repete', () => {
    const job = { horario: '04:00', diaAtendido: '2026-08-21' } as never
    const dentroDaJanela = new Date(2026, 7, 21, 4, 30)
    expect(_paraTeste.jobDiarioVenceu(job, dentroDaJanela)).toBe(false)
  })

  it('a marca de ONTEM nao pode bloquear a rodada de hoje', () => {
    const job = { horario: '04:00', diaAtendido: '2026-08-20' } as never
    const hojeNaJanela = new Date(2026, 7, 21, 4, 10)
    expect(_paraTeste.jobDiarioVenceu(job, hojeNaJanela)).toBe(true)
  })
})
