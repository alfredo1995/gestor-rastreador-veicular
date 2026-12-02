import { describe, it, expect } from 'vitest'
import { startOfDay, endOfDay } from './agenda.routes.js'

/**
 * REGRESSAO: service_orders.data_agendada e uma coluna DATE, entao os valores
 * voltam do driver ancorados em meia-noite UTC. Os helpers montavam o intervalo
 * em meia-noite LOCAL; em qualquer fuso a oeste de UTC (todo o Brasil) a janela
 * deslizava e a agenda devolvia o dia SEGUINTE — a OS de hoje 00:00Z caia antes
 * do inicio do intervalo e a de amanha 00:00Z caia dentro do fim.
 */
describe('intervalo de dia da agenda', () => {
  it('startOfDay ancora em meia-noite UTC, nao no fuso local', () => {
    const d = startOfDay('2026-08-12')
    expect(d.toISOString()).toBe('2026-08-12T00:00:00.000Z')
  })

  it('endOfDay ancora no ultimo milissegundo do mesmo dia em UTC', () => {
    const d = endOfDay('2026-08-12')
    expect(d.toISOString()).toBe('2026-08-12T23:59:59.999Z')
  })

  it('inclui uma data DATE do proprio dia (o caso que quebrava)', () => {
    // Como o driver devolve uma coluna DATE de 2026-08-12
    const doBanco = new Date('2026-08-12T00:00:00.000Z')
    expect(doBanco >= startOfDay('2026-08-12')).toBe(true)
    expect(doBanco <= endOfDay('2026-08-12')).toBe(true)
  })

  it('NAO inclui a data do dia seguinte', () => {
    const amanha = new Date('2026-08-13T00:00:00.000Z')
    expect(amanha <= endOfDay('2026-08-12')).toBe(false)
  })

  it('NAO inclui a data do dia anterior', () => {
    const ontem = new Date('2026-08-11T00:00:00.000Z')
    expect(ontem >= startOfDay('2026-08-12')).toBe(false)
  })

  it('o intervalo cobre exatamente 24h menos 1ms', () => {
    const ms = endOfDay('2026-08-12').getTime() - startOfDay('2026-08-12').getTime()
    expect(ms).toBe(24 * 60 * 60 * 1000 - 1)
  })

  it('funciona na virada de mes e de ano', () => {
    expect(startOfDay('2026-01-01').toISOString()).toBe('2026-01-01T00:00:00.000Z')
    expect(endOfDay('2026-12-31').toISOString()).toBe('2026-12-31T23:59:59.999Z')
    expect(endOfDay('2028-02-29').toISOString()).toBe('2028-02-29T23:59:59.999Z') // bissexto
  })

  it('e independente do fuso do servidor (usa UTC explicito)', () => {
    // Se os helpers usassem hora local, o resultado mudaria com TZ.
    // Como usam Date.UTC, o ISO e sempre o mesmo.
    const antes = startOfDay('2026-06-15').toISOString()
    process.env.TZ = 'America/Sao_Paulo'
    expect(startOfDay('2026-06-15').toISOString()).toBe(antes)
    process.env.TZ = 'UTC'
    expect(startOfDay('2026-06-15').toISOString()).toBe(antes)
  })
})
