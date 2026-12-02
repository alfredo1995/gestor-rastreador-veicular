import { describe, it, expect } from 'vitest'
import { horariosDaRota } from './horarios-da-rota.js'

/**
 * REGRESSAO em duas rodadas, 05 e 08/10/2026 — o mesmo relato do cliente nas
 * duas: "o RASTOR esta mudando os horarios".
 *
 * Rodada 1: reordenar gravava `08:00 + indice` em todas as ordens do dia.
 * Rodada 2: parou de destruir e continuou MOVENDO, por permutacao — e a guarda
 * desta rodada chegou a se chamar "PRESERVA os horarios combinados e so troca
 * quem fica em cada um", afirmando como correto o defeito relatado.
 *
 * A pergunta desta guarda mudou de "o CONJUNTO de horarios do dia se preserva"
 * para "cada horario fica com a ORDEM dele". A primeira pergunta fica verde
 * com a troca; a segunda e a que o cliente esta fazendo.
 *
 * Ver o cabecalho de `horarios-da-rota.ts`.
 */
describe('horario combinado nao se move ao reordenar a rota', () => {
  it('reordenar NAO troca os horarios entre as paradas', () => {
    // A rodada 1 devolvia ['08:00','09:00','10:00'] (reescrita).
    // A rodada 2 devolvia ['09:00','14:00','16:30'] (permutacao: a 1a parada
    // ficava com o horario mais cedo do dia, que era de outro cliente).
    expect(horariosDaRota(['14:00', '09:00', '16:30'])).toEqual(['14:00', '09:00', '16:30'])
  })

  it('mover a ultima parada para a frente deixa as duas horas onde estavam', () => {
    // A rota virou [B, A]; B combinou 14:00 e A combinou 09:00.
    expect(horariosDaRota(['14:00', '09:00'])).toEqual(['14:00', '09:00'])
  })

  it('a funcao e idempotente: aplicar de novo nao mexe em nada', () => {
    const uma = horariosDaRota(['09:00', '14:00', null])
    expect(horariosDaRota(uma)).toEqual(uma)
  })

  it('dia inteiro em branco mantem o comportamento antigo (08:00, 09:00, ...)', () => {
    expect(horariosDaRota([null, null, null])).toEqual(['08:00', '09:00', '10:00'])
  })

  it('ordem sem hora entra DEPOIS do ultimo combinado, nao as 08:00', () => {
    expect(horariosDaRota(['14:00', null])).toEqual(['14:00', '15:00'])
  })

  it('o branco nao cai em cima de combinado que vem DEPOIS dele na rota', () => {
    // O 15:00 ja e de alguem: o branco tem de pular para 16:00, e nao roubar
    // o horario de uma parada que a rota ainda vai alcancar.
    expect(horariosDaRota([null, '15:00'])).toEqual(['16:00', '15:00'])
  })

  it('nao duplica horario ja ocupado ao preencher branco', () => {
    const r = horariosDaRota(['09:00', '10:00', null])
    expect(r).toEqual(['09:00', '10:00', '11:00'])
    expect(new Set(r).size).toBe(3)
  })

  it('horario com minuto quebrado sobrevive (nao e arredondado para a hora)', () => {
    expect(horariosDaRota(['08:40', '13:15'])).toEqual(['08:40', '13:15'])
  })

  it('o que nao cabe no dia fica SEM hora, em vez de empilhar tudo as 19:00', () => {
    // Era o `Math.min(hour, 19)`: da 12a parada em diante, todas 19:00.
    const r = horariosDaRota(Array(20).fill(null))
    expect(r.slice(0, 3)).toEqual(['08:00', '09:00', '10:00'])
    expect(r[15]).toBe('23:00')
    expect(r.slice(16)).toEqual([null, null, null, null])
    const comHora = r.filter(Boolean)
    expect(new Set(comHora).size).toBe(comHora.length) // nenhum repetido
  })

  it('horario repetido vindo da agenda antiga FICA repetido, e nao e redistribuido', () => {
    // Tres ordens as 19:00 e heranca do `Math.min` da versao antiga. Consertar
    // isso aqui significaria mover duas delas sem ninguem avisar o cliente —
    // exatamente o defeito. Quem desempata e a pessoa, editando a visita.
    expect(horariosDaRota(['19:00', '19:00', '19:00'])).toEqual(['19:00', '19:00', '19:00'])
  })

  it('mistura de combinado e branco: so o branco recebe hora', () => {
    expect(horariosDaRota(['09:00', null, '14:00', null])).toEqual(['09:00', '15:00', '14:00', '16:00'])
  })

  it('texto que nao e hora e tratado como branco', () => {
    expect(horariosDaRota(['', 'manha', '25:00', null])).toEqual(['08:00', '09:00', '10:00', '11:00'])
  })

  it('rota vazia devolve lista vazia', () => {
    expect(horariosDaRota([])).toEqual([])
  })
})
