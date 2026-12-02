/**
 * Datas de DIA CIVIL — para trabalhar com colunas `DATE` do MariaDB.
 *
 * ─── O problema que este modulo resolve ───────────────────────────────
 * Uma coluna `DATE` (vencimento, data_agendada, data_compra...) nao tem hora
 * nem fuso: guarda um dia do calendario. O driver, porem, devolve um `Date`
 * do JavaScript, que e um INSTANTE — e o ancora em meia-noite UTC.
 *
 *   vencimento = 2026-08-12   ->   2026-08-12T00:00:00.000Z
 *
 * O erro classico e comparar esse valor com uma data montada em hora LOCAL:
 *
 *   const hoje = new Date(); hoje.setHours(0, 0, 0, 0)   // 2026-08-13T03:00:00Z em BRT
 *   vencimento < hoje                                    // 00:00Z < 03:00Z -> true (!)
 *
 * A fatura vence HOJE e e classificada como atrasada. Em qualquer fuso a
 * oeste de UTC — o Brasil inteiro — as comparacoes escorregam um dia.
 *
 * Pior ainda e aplicar `setHours(0,0,0,0)` sobre um valor que veio do banco:
 * em BRT, 2026-08-12T00:00:00Z e "11/08 as 21h" no horario local, e o
 * setHours joga a data para 11/08. O dia volta um.
 *
 * ─── A regra ──────────────────────────────────────────────────────────
 * Todo valor vindo de coluna DATE passa por `diaDaColunaDate`.
 * Todo "hoje"/"amanha" de regra de negocio passa por `hojeComoDia`.
 * Comparacoes e diferencas usam sempre os dois lados normalizados.
 *
 * ─── Fuso do servidor ─────────────────────────────────────────────────
 * `hojeComoDia` usa o fuso do PROCESSO para decidir que dia e hoje, o que
 * preserva o comportamento historico do sistema. Em producao vale fixar
 * `TZ=America/Sao_Paulo` no ambiente: sem isso, num servidor em UTC, das
 * 21h a meia-noite o sistema ja considera o dia seguinte para o usuario.
 */

const UM_DIA_MS = 86_400_000

/**
 * Dia civil de um valor vindo de coluna DATE, ancorado em meia-noite UTC.
 * Usa os componentes UTC porque e assim que o driver entrega o valor.
 */
export function diaDaColunaDate(valor: Date | string): Date {
  const d = valor instanceof Date ? valor : new Date(valor)
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))
}

/**
 * Dia civil de hoje (no fuso do servidor), ancorado em meia-noite UTC —
 * pronto para comparar com colunas DATE.
 */
export function hojeComoDia(referencia: Date = new Date()): Date {
  return new Date(Date.UTC(referencia.getFullYear(), referencia.getMonth(), referencia.getDate()))
}

/** Mesmo dia civil deslocado em `dias` (aceita negativo). */
export function somarDias(dia: Date, dias: number): Date {
  return new Date(dia.getTime() + dias * UM_DIA_MS)
}

/**
 * Instante de `n` meses atras.
 *
 * Existe para tirar `DATE_SUB(NOW(), INTERVAL n MONTH)` de dentro do SQL: a
 * sintaxe e exclusiva do MySQL e, calculando aqui, a data vai como parametro
 * e a consulta roda em qualquer banco. De quebra, a referencia de "agora"
 * passa a ser a do processo, e nao a do servidor de banco.
 */
export function mesesAtras(n: number, referencia: Date = new Date()): Date {
  const d = new Date(referencia)
  d.setMonth(d.getMonth() - n)
  return d
}

/** Primeiro dia do mes de `referencia`, a meia-noite (hora local). */
export function inicioDoMes(referencia: Date = new Date()): Date {
  return new Date(referencia.getFullYear(), referencia.getMonth(), 1, 0, 0, 0, 0)
}

/** Ultimo instante do mes de `referencia`. */
export function fimDoMes(referencia: Date = new Date()): Date {
  return new Date(referencia.getFullYear(), referencia.getMonth() + 1, 0, 23, 59, 59, 999)
}

/**
 * Diferenca em dias civis inteiros: quantos dias `ate` esta a frente de `de`.
 * Ambos devem ja estar normalizados (`diaDaColunaDate` / `hojeComoDia`).
 * Positivo = `ate` e posterior.
 */
export function diferencaEmDias(de: Date, ate: Date): number {
  return Math.round((ate.getTime() - de.getTime()) / UM_DIA_MS)
}

/**
 * Dias de atraso de um vencimento em relacao a hoje. Zero no dia do
 * vencimento e enquanto ele nao chegou — nunca negativo.
 */
export function diasDeAtraso(vencimento: Date | string, hoje: Date = hojeComoDia()): number {
  return Math.max(0, diferencaEmDias(diaDaColunaDate(vencimento), hoje))
}

/** `true` se o vencimento ja passou. Vencer HOJE nao e estar atrasado. */
export function estaVencida(vencimento: Date | string | null | undefined, hoje: Date = hojeComoDia()): boolean {
  if (!vencimento) return false
  return diaDaColunaDate(vencimento).getTime() < hoje.getTime()
}

/**
 * Formata um dia civil como dd/mm/aaaa.
 *
 * Usa os componentes UTC de proposito: `toLocaleDateString('pt-BR')` sobre um
 * valor de coluna DATE mostra o dia ANTERIOR em fusos a oeste de UTC, porque
 * meia-noite UTC ja e "ontem a noite" no horario local. Era o que fazia a
 * regua de cobranca enviar ao cliente uma data de vencimento errada.
 */
export function formatarDia(valor: Date | string | null | undefined): string {
  if (!valor) return ''
  const d = diaDaColunaDate(valor)
  const dia = String(d.getUTCDate()).padStart(2, '0')
  const mes = String(d.getUTCMonth() + 1).padStart(2, '0')
  return `${dia}/${mes}/${d.getUTCFullYear()}`
}

/** Primeiro instante do dia (meia-noite UTC) — para intervalos `BETWEEN`. */
export function inicioDoDia(valor: Date | string): Date {
  return diaDaColunaDate(valor)
}

/** Ultimo instante do dia (23:59:59.999 UTC) — para intervalos `BETWEEN`. */
export function fimDoDia(valor: Date | string): Date {
  const d = diaDaColunaDate(valor)
  return new Date(d.getTime() + UM_DIA_MS - 1)
}
