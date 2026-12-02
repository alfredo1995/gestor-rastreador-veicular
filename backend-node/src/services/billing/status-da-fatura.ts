import type { StatusDeCobranca } from './porta.js'

/**
 * O estado da COBRANCA no gateway -> o que a coluna `invoices.status` guarda.
 *
 * Sao duas perguntas diferentes, e ate 17/09/2026 eram tratadas como uma.
 *
 * O gateway diz `atrasado` quando a cobranca venceu sem pagamento. A fatura do
 * RASTOR NAO grava isso: "atrasado nao e um valor gravado, e uma data que
 * passou" (`invoices.service.ts`, `filtroDeSituacao`). A tela de Faturas, os
 * contadores, `/invoices/overdue` e a regua leem `status = 'pendente'` com
 * vencimento no passado. Uma fatura gravada como `atrasado` SUMIA de todos
 * eles — do cartao "Atrasadas" inclusive, que e o defeito de 24/08 voltando
 * por outra porta.
 *
 * E quem gravava era justamente a rede de seguranca: a conferencia diaria e o
 * botao "Conferir" copiavam o status do gateway sem traduzir, e o webhook de
 * gateway traduzia `atrasado` para `atrasado`. No Asaas a cobranca vira
 * OVERDUE no dia seguinte ao vencimento — toda fatura vencida passaria a ser
 * invisivel as 07:00.
 *
 * `estornado` vira `cancelado` pelo mesmo criterio que o webhook ja usava: o
 * dinheiro voltou, a fatura deixa de contar como receita, e uma competencia
 * cancelada volta a poder ser faturada pelas recorrentes.
 *
 * Um lugar so, usado por webhook, conferencia e "Conferir": tres tabelas
 * escritas a mao e o que deixou uma delas divergir.
 */
const PARA_A_FATURA: Record<StatusDeCobranca, string> = {
  pendente: 'pendente',
  atrasado: 'pendente',
  pago: 'pago',
  cancelado: 'cancelado',
  estornado: 'cancelado',
}

export function statusDaFatura(statusDaCobranca: string): string {
  return PARA_A_FATURA[statusDaCobranca as StatusDeCobranca] ?? 'pendente'
}
