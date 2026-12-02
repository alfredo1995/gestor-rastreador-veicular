/**
 * Quais horarios gravar quando a ROTA de um dia e reordenada.
 *
 * ─── O defeito, em duas rodadas ───────────────────────────────────────
 *
 * **Rodada 1, 05/10/2026.** Reclamacao do cliente: "meus colaboradores
 * agendam e a agenda se altera sozinho, o RASTOR esta mudando os horarios".
 * `POST /agenda/reorder` e `POST /agenda/optimize` gravavam `08:00 + indice`
 * em TODAS as ordens do dia daquele tecnico, jogando fora o horario que havia
 * ali. A correcao daquele dia transformou a reescrita em PERMUTACAO: os
 * relogios do dia ficavam, e a nova ordem decidia quem atendia em cada um.
 *
 * **Rodada 2, 08/10/2026 — este arquivo.** Mesma pessoa, mesma frase: "o
 * agendamento ainda troca o horario". E estava trocando mesmo. A permutacao
 * parou de DESTRUIR horario, e continuou MOVENDO: com 09:00 na RUA A e 14:00
 * na RUA B, reordenar devolvia 14:00 para a RUA A. O conjunto do dia era o
 * mesmo — e o cliente da RUA A, que combinou 09:00 por telefone, passou a ser
 * esperado as 14:00. O teste de regressao da rodada 1 chegou a se chamar
 * `mover a ultima parada para a frente TROCA as duas de horario`: a guarda
 * afirmava como correto exatamente o que o cliente relatava como defeito.
 *
 * ─── A regra, e por que ela e esta ────────────────────────────────────
 *
 * **O horario combinado pertence a ORDEM, nao a posicao na rota.** Quem
 * marcou 09:00 marcou com AQUELE cliente, e mover a parada na lista nao
 * desmarca nada: so quem ligar para o cliente pode mudar a hora dele, e isso
 * se faz editando a visita — nao arrastando um cartao.
 *
 * Reordenar, entao, nao mexe em horario nenhum que exista. O que sobrou para
 * esta funcao e o unico caso em que nao ha combinado a respeitar: a parada
 * **sem hora**, que recebe o proximo horario livre depois do ultimo combinado
 * do dia — ou a sequencia das 08:00 quando o dia esta inteiro em branco, que
 * e o comportamento original e o mais comum em producao (medido em
 * 05/10/2026: 100 ordens, 7 com hora).
 *
 * Consequencia que e feature, nao perda: num dia em que toda visita tem hora
 * combinada, "Otimizar Rota" nao tem o que fazer — e dizer isso em voz alta
 * ("8 visitas mantidas no horario combinado") e mais util do que mostrar uma
 * reordenacao que o cliente nao autorizou.
 *
 * ─── Por que a lista entra NA ORDEM DA ROTA ───────────────────────────
 *
 * A assinatura antiga era `(horariosAtuais, paradas)` e usava os horarios
 * como CONJUNTO — a ordem do que entrava nao importava. Era essa assinatura
 * que tornava a troca possivel de escrever. Agora cada posicao da lista e uma
 * parada, e o horario devolvido na posicao `i` e o da parada `i`: quem chama
 * nao tem mais como pedir "redistribua estes relogios".
 */

/** Primeira hora do dia de trabalho, quando nao ha nenhum horario combinado. */
const PRIMEIRA_HORA = 8

/**
 * Ultima hora que a sequencia automatica aceita.
 *
 * Antes o codigo fazia `Math.min(hour, 19)`: da 12a ordem em diante TODAS
 * recebiam 19:00. Dez paradas no mesmo relogio nao e agenda, e a tela ainda
 * as desempatava por id — ou seja, a ordem que o operador acabou de definir
 * nao se refletia em nada. Agora o que nao cabe no dia fica SEM hora, que e
 * a verdade, e aparece como `--:--` para alguem resolver.
 */
const ULTIMA_HORA = 23

const HORA_VALIDA = /^([01]\d|2[0-3]):[0-5]\d$/

/** `"14:30"` -> 870. Devolve `null` para o que nao e hora. */
function emMinutos(hora: string | null | undefined): number | null {
  if (!hora || !HORA_VALIDA.test(hora)) return null
  const [h, m] = hora.split(':')
  return Number(h) * 60 + Number(m)
}

/** 870 -> `"14:30"`. */
function emTexto(minutos: number): string {
  const h = Math.floor(minutos / 60)
  const m = minutos % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

/**
 * Horarios a aplicar, **na ordem da rota**.
 *
 * Recebe o horario atual de cada parada, na ordem em que a rota ficou, e
 * devolve um horario por parada, na mesma ordem.
 *
 * - `['14:00', '09:00']` -> `['14:00', '09:00']`
 *   (cada um fica com o SEU horario combinado; reordenar nao troca nada)
 * - `[null, null, null]` -> `['08:00', '09:00', '10:00']` (dia em branco)
 * - `['14:00', null]` -> `['14:00', '15:00']` (o branco entra depois do combinado)
 *
 * Devolve `null` na posicao que nao cabe mais no dia, em vez de empilhar
 * todo mundo no mesmo relogio.
 */
export function horariosDaRota(horariosNaOrdemDaRota: Array<string | null | undefined>): Array<string | null> {
  const combinados = horariosNaOrdemDaRota.map(emMinutos)

  // Os relogios que o dia JA tem. Servem para o branco nao cair em cima de um
  // horario combinado — inclusive de um combinado que aparece depois dele na
  // rota, e por isso o conjunto se monta antes de distribuir.
  const usados = new Set(combinados.filter((m): m is number => m !== null))

  // O branco entra DEPOIS do ultimo combinado do dia, nao no primeiro buraco:
  // visita sem hora e visita que ainda vai ser combinada, e o fim do dia e o
  // lugar que nao empurra ninguem. Dia em branco comeca as 08:00 — e so por
  // isso a agenda da maioria das empresas continua igual.
  const ultimoCombinado = usados.size > 0 ? Math.max(...usados) : null
  let proximo = ultimoCombinado !== null ? ultimoCombinado + 60 : PRIMEIRA_HORA * 60

  return combinados.map((minutos) => {
    // Combinado com o cliente: fica exatamente onde esta. E a regra inteira.
    if (minutos !== null) return emTexto(minutos)

    while (usados.has(proximo) && proximo <= ULTIMA_HORA * 60) proximo += 60
    if (proximo > ULTIMA_HORA * 60) return null

    const hora = proximo
    usados.add(hora)
    proximo += 60
    return emTexto(hora)
  })
}
