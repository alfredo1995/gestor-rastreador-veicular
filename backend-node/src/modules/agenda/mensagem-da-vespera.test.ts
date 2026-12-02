import { describe, it, expect } from 'vitest'
import { mensagemDaVespera } from './agenda.routes.js'

/**
 * O TEXTO QUE O CLIENTE RECEBE na véspera da visita.
 *
 * Este teste nasceu de um erro meu, em 07/10/2026, e é por isso que ele existe:
 * ao tirar a mensagem de dentro do handler (ela estava numa linha única com
 * cinco condicionais, ilegível), reescrevi o texto SEM OS ACENTOS — "Ola",
 * "esta agendada para amanha", "Tecnico". Nada quebrou: compila, o lint passa,
 * o teste da rota continua verde, e a empresa manda WhatsApp escrito errado para
 * o cliente que paga. A guarda de acentos do repositório (`conferir:acentos`) só
 * varre o frontend — texto de cliente que mora no backend não tinha ninguém
 * olhando.
 *
 * Por isso a afirmação é sobre o TRECHO ESCRITO, e não sobre "tem alguma coisa":
 * é o acento que precisa estar lá.
 *
 * As reservas também são afirmadas uma a uma. Ordem sem número vira "visita
 * técnica" e ordem sem hora cai nas 08:00; técnico e endereço ausentes
 * simplesmente não são citados. Um `undefined` no meio da frase não deixa a tela
 * torta — deixa a empresa parecendo amadora no telefone de quem paga.
 */
const completa = {
  numero_os: 'OS-000123',
  hora_agendada: '14:30',
  client_nome: 'TRANSPORTES SANTA RITA',
  installer_nome: 'Marcelo Rocha',
  endereco: 'AV. BRASIL, 3455',
}

describe('a mensagem de confirmação da véspera', () => {
  it('escreve a frase completa, com acento', () => {
    const texto = mensagemDaVespera(completa)
    expect(texto).toContain('Olá TRANSPORTES SANTA RITA!')
    expect(texto).toContain('sua OS OS-000123 está agendada para amanhã às 14:30.')
    expect(texto).toContain('Técnico: Marcelo Rocha.')
    expect(texto).toContain('Local: AV. BRASIL, 3455.')
    expect(texto).toContain('confirme respondendo SIM ou NAO')
  })

  it('sem número de ordem, chama de "visita técnica"', () => {
    const texto = mensagemDaVespera({ ...completa, numero_os: null })
    expect(texto).toContain('sua visita técnica está agendada')
    expect(texto).not.toContain('OS null')
  })

  it('sem hora marcada, combina as 08:00', () => {
    const texto = mensagemDaVespera({ ...completa, hora_agendada: null })
    expect(texto).toContain('às 08:00.')
  })

  it('sem técnico e sem endereço, não cita nenhum dos dois', () => {
    const texto = mensagemDaVespera({ ...completa, installer_nome: null, endereco: null })
    expect(texto).not.toContain('Técnico')
    expect(texto).not.toContain('Local')
    // A frase continua inteira: começo, meio e pedido de confirmação.
    expect(texto).toContain('Olá TRANSPORTES SANTA RITA!')
    expect(texto).toContain('confirme respondendo SIM ou NAO')
  })

  it('nunca escreve "undefined" nem "null" na frase', () => {
    const vazia = {
      numero_os: null, hora_agendada: null, client_nome: null,
      installer_nome: null, endereco: null,
    }
    const texto = mensagemDaVespera(vazia)
    expect(texto).not.toContain('undefined')
    expect(texto).not.toContain('null')
  })
})
