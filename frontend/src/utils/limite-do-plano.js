/**
 * Quando o aviso de estouro de plano pode ficar calado.
 *
 * Mora fora do componente por dois motivos. O primeiro é a regra do projeto
 * (`react-refresh/only-export-components`): arquivo de componente exporta
 * componente, e mais nada. O segundo é melhor — esta é a única regra do aviso
 * que **erra em silêncio**. Um `>=` no lugar do `>` esconderia para sempre um
 * estouro que piorou, e não haveria sintoma: o modal simplesmente não
 * apareceria de novo, e ninguém sente falta de um aviso que nunca viu.
 *
 * Aqui ela é uma função pura, com teste próprio.
 */

export const CHAVE_DA_DISPENSA = 'rastor.aviso.limite-do-plano'

export function hoje(agora = new Date()) {
  return agora.toISOString().slice(0, 10)
}

/**
 * Já foi dispensado de um jeito que ainda vale?
 *
 * Duas coisas devolvem o aviso à tela, e só elas:
 *
 *   1. virou o dia;
 *   2. o excesso CRESCEU desde o último "Entendi".
 *
 * A segunda é a que importa. Estourar em 2 placas e estourar em 40 são
 * conversas comerciais diferentes, e a segunda não pode ficar escondida atrás
 * de um botão clicado quando o problema era a primeira.
 */
export function jaDispensado(dispensa, excedentes, agora = new Date()) {
  if (!dispensa || dispensa.dia !== hoje(agora)) return false
  return Number(excedentes) <= Number(dispensa.excedentes ?? 0)
}

/** Lê a dispensa guardada. localStorage bloqueado: o aviso volta, e tudo bem. */
export function lerDispensa() {
  try {
    const bruto = localStorage.getItem(CHAVE_DA_DISPENSA)
    return bruto ? JSON.parse(bruto) : null
  } catch {
    return null
  }
}

export function gravarDispensa(excedentes, agora = new Date()) {
  try {
    localStorage.setItem(
      CHAVE_DA_DISPENSA,
      JSON.stringify({ dia: hoje(agora), excedentes: Number(excedentes) })
    )
  } catch {
    // Preferência não persiste; o aviso volta na próxima carga. Falhar assim
    // é melhor que quebrar a tela de quem navega em janela privada.
  }
}
