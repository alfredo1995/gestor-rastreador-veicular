import { describe, it, expect } from 'vitest'
import { _paraTeste } from './agendador.js'

/**
 * Janela dos jobs diarios.
 *
 * A regra parece obvia e nao e: "rodar as 09:00" tem que sobreviver a um
 * container que subiu 09:04, e ao mesmo tempo NAO pode disparar a cobranca da
 * manha quando alguem faz deploy as 15h. Os dois casos ja aconteceram em
 * sistemas parecidos e sao caros — o segundo manda mensagem em massa para
 * cliente real sem ninguem esperando.
 *
 * A funcao e pura de proposito: da para fixar esse comportamento sem relogio
 * falso, sem banco e sem subir o agendador.
 */

const { jobDiarioVenceu, minutosDoHorario, diaLocal, JANELA_DIARIA_MINUTOS } = _paraTeste

/** Um Date no dia de hoje, na hora local pedida. */
function hojeAs(hora: number, minuto: number): Date {
  const d = new Date()
  d.setHours(hora, minuto, 0, 0)
  return d
}

/** Job diario minimo, com o dia ainda nao atendido. */
function job(horario: string, diaAtendido: string | null = null) {
  return { horario, diaAtendido } as Parameters<typeof jobDiarioVenceu>[0]
}

describe('leitura do horario', () => {
  it('aceita HH:MM com uma ou duas casas na hora', () => {
    expect(minutosDoHorario('09:00')).toBe(540)
    expect(minutosDoHorario('9:30')).toBe(570)
    expect(minutosDoHorario('23:59')).toBe(1439)
  })

  it('recusa horario invalido em vez de virar meia-noite', () => {
    // -1 e o "nunca dispara". Um typo na variavel de ambiente tem que deixar
    // o job parado e visivel, nao rodando na hora errada.
    expect(minutosDoHorario('25:00')).toBe(-1)
    expect(minutosDoHorario('09:70')).toBe(-1)
    expect(minutosDoHorario('nove horas')).toBe(-1)
    expect(minutosDoHorario('')).toBe(-1)
  })
})

describe('quando o job diario vence', () => {
  it('nao dispara antes da hora', () => {
    expect(jobDiarioVenceu(job('09:00'), hojeAs(8, 59))).toBe(false)
  })

  it('dispara na hora exata', () => {
    expect(jobDiarioVenceu(job('09:00'), hojeAs(9, 0))).toBe(true)
  })

  it('ainda dispara para quem subiu poucos minutos depois', () => {
    // O caso do reinicio: sem a janela, este dia seria perdido inteiro.
    expect(jobDiarioVenceu(job('09:00'), hojeAs(9, 30))).toBe(true)
  })

  it('nao dispara fora da janela', () => {
    // O caso do deploy da tarde: a regua da manha NAO pode sair agora.
    expect(jobDiarioVenceu(job('09:00'), hojeAs(15, 0))).toBe(false)
    expect(jobDiarioVenceu(job('09:00'), hojeAs(9, JANELA_DIARIA_MINUTOS))).toBe(false)
  })

  it('nao repete no dia ja atendido', () => {
    const agora = hojeAs(9, 10)
    expect(jobDiarioVenceu(job('09:00', diaLocal(agora)), agora)).toBe(false)
  })

  it('volta a valer no dia seguinte', () => {
    const ontem = new Date()
    ontem.setDate(ontem.getDate() - 1)
    expect(jobDiarioVenceu(job('09:00', diaLocal(ontem)), hojeAs(9, 5))).toBe(true)
  })

  it('horario invalido nunca dispara', () => {
    expect(jobDiarioVenceu(job('99:99'), hojeAs(9, 0))).toBe(false)
  })
})

describe('dia local', () => {
  it('usa o fuso do processo, com zero a esquerda', () => {
    const d = new Date(2026, 0, 5, 23, 30)
    expect(diaLocal(d)).toBe('2026-01-05')
  })

  it('nao escorrega para o dia seguinte perto da meia-noite', () => {
    // `toISOString().slice(0,10)` daria 2026-01-06 aqui em qualquer fuso a
    // oeste de UTC — o erro de fuso que ja mordeu a regua uma vez.
    const quaseMeiaNoite = new Date(2026, 0, 5, 23, 59)
    expect(diaLocal(quaseMeiaNoite)).toBe('2026-01-05')
  })
})
