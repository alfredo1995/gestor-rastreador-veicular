import { describe, it, expect } from 'vitest'
import {
  diaDaColunaDate, hojeComoDia, somarDias, diferencaEmDias,
  diasDeAtraso, estaVencida, inicioDoDia, fimDoDia,
} from './dates.js'

/**
 * Estes testes fixam o contrato que a mesma classe de bug ja quebrou em
 * quatro lugares do sistema: agenda (mostrava o dia seguinte), faturas
 * atrasadas no dashboard, portal do cliente (aplicava multa em fatura que
 * vencia no proprio dia) e regua de cobranca (contava 1 dia a mais, fazendo
 * cada etapa disparar um dia antes do configurado).
 */

/** Como o driver entrega uma coluna DATE: ancorada em meia-noite UTC. */
const daColuna = (iso: string) => new Date(`${iso}T00:00:00.000Z`)

describe('dia civil de coluna DATE', () => {
  it('preserva o dia, sem escorregar pelo fuso', () => {
    expect(diaDaColunaDate(daColuna('2026-08-12')).toISOString()).toBe('2026-08-12T00:00:00.000Z')
  })

  it('nao volta um dia — o erro que o setHours local causava', () => {
    // Em America/Sao_Paulo, 2026-08-12T00:00:00Z e "11/08 as 21h" local.
    // setHours(0,0,0,0) levaria para 11/08; diaDaColunaDate mantem 12/08.
    const d = diaDaColunaDate(daColuna('2026-08-12'))
    expect(d.getUTCDate()).toBe(12)
  })

  it('descarta a hora de valores com horario', () => {
    expect(diaDaColunaDate(new Date('2026-08-12T18:45:30.000Z')).toISOString())
      .toBe('2026-08-12T00:00:00.000Z')
  })
})

describe('hoje como dia civil', () => {
  it('usa a data local e ancora em meia-noite UTC', () => {
    const ref = new Date(2026, 7, 13, 22, 30) // 13/08 22:30 no fuso local
    expect(hojeComoDia(ref).toISOString()).toBe('2026-08-13T00:00:00.000Z')
  })

  it('nao vira o dia por causa da hora', () => {
    const cedo = hojeComoDia(new Date(2026, 7, 13, 0, 1))
    const tarde = hojeComoDia(new Date(2026, 7, 13, 23, 59))
    expect(cedo.getTime()).toBe(tarde.getTime())
  })
})

describe('diferenca em dias', () => {
  it('conta dias inteiros', () => {
    expect(diferencaEmDias(daColuna('2026-08-12'), daColuna('2026-08-13'))).toBe(1)
    expect(diferencaEmDias(daColuna('2026-08-01'), daColuna('2026-08-31'))).toBe(30)
  })

  it('e zero no mesmo dia e negativo para o futuro', () => {
    expect(diferencaEmDias(daColuna('2026-08-13'), daColuna('2026-08-13'))).toBe(0)
    expect(diferencaEmDias(daColuna('2026-08-15'), daColuna('2026-08-13'))).toBe(-2)
  })

  it('atravessa horario de verao sem erro de arredondamento', () => {
    // Trocas de horario de verao criam dias de 23h/25h em hora local; em UTC
    // a contagem permanece exata.
    expect(diferencaEmDias(daColuna('2026-02-10'), daColuna('2026-02-20'))).toBe(10)
    expect(diferencaEmDias(daColuna('2026-10-10'), daColuna('2026-10-25'))).toBe(15)
  })
})

describe('dias de atraso', () => {
  const hoje = daColuna('2026-08-13')

  it('e ZERO no dia do vencimento — o caso que quebrava', () => {
    expect(diasDeAtraso(daColuna('2026-08-13'), hoje)).toBe(0)
  })

  it('conta 1 no dia seguinte ao vencimento', () => {
    // A regua de cobranca calculava 2 aqui, disparando cada etapa um dia antes.
    expect(diasDeAtraso(daColuna('2026-08-12'), hoje)).toBe(1)
  })

  it('conta corretamente atrasos longos', () => {
    expect(diasDeAtraso(daColuna('2026-07-29'), hoje)).toBe(15)
  })

  it('nunca e negativo para vencimento futuro', () => {
    expect(diasDeAtraso(daColuna('2026-08-20'), hoje)).toBe(0)
  })
})

describe('esta vencida', () => {
  const hoje = daColuna('2026-08-13')

  it('fatura que vence HOJE nao esta vencida', () => {
    // O portal do cliente marcava como atrasada e aplicava multa e juros.
    expect(estaVencida(daColuna('2026-08-13'), hoje)).toBe(false)
  })

  it('fatura de ontem esta vencida', () => {
    expect(estaVencida(daColuna('2026-08-12'), hoje)).toBe(true)
  })

  it('fatura futura nao esta vencida', () => {
    expect(estaVencida(daColuna('2026-08-14'), hoje)).toBe(false)
  })

  it('trata ausencia de vencimento como nao vencida', () => {
    expect(estaVencida(null, hoje)).toBe(false)
    expect(estaVencida(undefined, hoje)).toBe(false)
  })
})

describe('intervalos e deslocamento', () => {
  it('inicio e fim do dia cobrem 24h menos 1ms', () => {
    const i = inicioDoDia(daColuna('2026-08-13'))
    const f = fimDoDia(daColuna('2026-08-13'))
    expect(i.toISOString()).toBe('2026-08-13T00:00:00.000Z')
    expect(f.toISOString()).toBe('2026-08-13T23:59:59.999Z')
    expect(f.getTime() - i.getTime()).toBe(24 * 60 * 60 * 1000 - 1)
  })

  it('o intervalo inclui o proprio dia e exclui o seguinte', () => {
    const f = fimDoDia(daColuna('2026-08-13'))
    expect(daColuna('2026-08-13') <= f).toBe(true)
    expect(daColuna('2026-08-14') <= f).toBe(false)
  })

  it('somarDias atravessa mes e ano', () => {
    expect(somarDias(daColuna('2026-08-31'), 1).toISOString()).toBe('2026-09-01T00:00:00.000Z')
    expect(somarDias(daColuna('2026-01-01'), -1).toISOString()).toBe('2025-12-31T00:00:00.000Z')
    expect(somarDias(daColuna('2028-02-28'), 1).toISOString()).toBe('2028-02-29T00:00:00.000Z')
  })
})
