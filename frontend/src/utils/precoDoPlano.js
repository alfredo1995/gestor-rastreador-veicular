/**
 * A ARITMÉTICA DA TABELA DE PREÇOS — num lugar só.
 *
 * Três telas falam do preço de um plano (o cartão, a ficha e a proposta que o
 * vendedor copia), e as três precisam responder a mesma pergunta: "quanto isso
 * dá por mês?". Um plano anual de R$ 599,00 e um mensal de R$ 54,90 não se
 * comparam lado a lado sem essa conta, e foi exatamente isso que a tela de
 * Planos nunca ofereceu: oito preços, cada um na sua periodicidade, e a
 * comparação ficava de cabeça.
 *
 * ─── Por que arredondar AQUI, e não na formatação ─────────────────────
 *
 * Porque `599 / 12` é `49.916666666666664`, e `79.90 * 3` é
 * `239.70000000000002` — já apareceu num campo de formulário do painel
 * ([[dinheiro-em-ponto-flutuante-na-tela]]). Formatar esconde o resto; somar
 * depois, não. Quem arredonda é a função que CALCULA, em centavos, e quem
 * formata recebe um número que já é dinheiro.
 */

/**
 * Quantos MESES cada periodicidade cobre, e como o preço se lê.
 *
 * `semanal` e `quinzenal` entram porque o `zod` do backend os aceita
 * (`plans.controller.ts`), mesmo que o formulário de hoje só ofereça de mensal
 * a anual: plano gravado por script ou por importação chega aqui, e um
 * período desconhecido faria a tela mostrar "NaN/mês" em vez do preço.
 *
 * 30,4375 é a média de dias do mês no ciclo de 4 anos (365,25 / 12). Com 30
 * cravado, o semanal daria 4,286 semanas por mês e o equivalente mensal sairia
 * ~1,4% alto — pequeno, mas é preço, e preço errado numa tabela de preços é o
 * tipo de número que alguém repassa ao cliente.
 */
const PERIODOS = {
  semanal: { sufixo: '/semana', meses: 7 / 30.4375, nome: 'semanal' },
  quinzenal: { sufixo: '/quinzena', meses: 15 / 30.4375, nome: 'quinzenal' },
  mensal: { sufixo: '/mês', meses: 1, nome: 'mensal' },
  bimestral: { sufixo: '/bimestre', meses: 2, nome: 'bimestral' },
  trimestral: { sufixo: '/trimestre', meses: 3, nome: 'trimestral' },
  semestral: { sufixo: '/semestre', meses: 6, nome: 'semestral' },
  anual: { sufixo: '/ano', meses: 12, nome: 'anual' },
}

/** Periodicidade vazia é mensal — é o `@default("mensal")` da coluna. */
export function periodoDoPlano(periodicidade) {
  return PERIODOS[String(periodicidade || 'mensal').toLowerCase()] ?? PERIODOS.mensal
}

/** Arredonda em CENTAVOS. É o único lugar onde o resto binário é cortado. */
export function centavos(valor) {
  return Math.round(Number(valor || 0) * 100) / 100
}

export function fmtBRL(valor) {
  return Number(valor || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

/**
 * O preço quebrado em pedaços, para o cartão montar a hierarquia.
 *
 * Devolve `reais` e `centavos` separados porque o destaque é o número INTEIRO:
 * num cartão, "119" em 30px com ",90" em 16px lê-se de relance, e os quatro
 * dígitos no mesmo corpo não. É a mesma leitura de uma etiqueta de preço.
 */
export function partesDoPreco(valor) {
  const v = centavos(valor)
  const inteiro = Math.floor(Math.abs(v))
  const resto = Math.round((Math.abs(v) - inteiro) * 100)
  return {
    sinal: v < 0 ? '-' : '',
    reais: inteiro.toLocaleString('pt-BR'),
    centavos: String(resto).padStart(2, '0'),
  }
}

/**
 * O que o plano custa POR MÊS, qualquer que seja a periodicidade.
 *
 * É este número que compara dois planos — e `null` quando a periodicidade já é
 * mensal, para que o cartão não escreva "equivale a R$ 54,90/mês" embaixo de
 * "R$ 54,90/mês". Linha que repete a de cima gasta espaço e ensina a pular.
 */
export function equivalenteMensal(plano) {
  const p = periodoDoPlano(plano?.periodicidade)
  if (p.meses === 1) return null
  return centavos(Number(plano?.valor || 0) / p.meses)
}

/**
 * O TOTAL do contrato: o que o cliente vai pagar até o fim da fidelidade.
 *
 * É a pergunta que o cliente faz depois de ouvir a mensalidade ("então, no
 * total, quanto fica?"), e o vendedor respondia de cabeça. Sem fidelidade não
 * há total a prometer, e aí é `null` de propósito.
 */
export function totalDoContrato(plano) {
  const meses = Number(plano?.tempo_contrato || 0)
  if (meses <= 0) return null
  const porMes = equivalenteMensal(plano) ?? Number(plano?.valor || 0)
  return centavos(porMes * meses)
}

/**
 * A PROPOSTA em texto, pronta para colar no WhatsApp.
 *
 * O vendedor já passa preço por mensagem — é o que o acesso de leitura a
 * `/plans` reconhece desde 22/09/2026. O que ele fazia era digitar de novo, e
 * texto digitado de novo é onde o preço vigente vira preço de ontem.
 */
export function propostaDoPlano(plano) {
  const p = periodoDoPlano(plano?.periodicidade)
  const linhas = [`${plano?.nome ?? 'Plano'} — ${fmtBRL(plano?.valor)}${p.sufixo}`]

  const porMes = equivalenteMensal(plano)
  if (porMes != null) linhas.push(`Equivale a ${fmtBRL(porMes)} por mês.`)

  const meses = Number(plano?.tempo_contrato || 0)
  if (meses > 0) {
    const total = totalDoContrato(plano)
    linhas.push(`Fidelidade de ${meses} ${meses === 1 ? 'mês' : 'meses'}${total ? ` (total de ${fmtBRL(total)})` : ''}.`)
  } else {
    linhas.push('Sem fidelidade.')
  }

  const carencia = Number(plano?.carencia_dias || 0)
  if (carencia > 0) linhas.push(`Primeira cobrança só depois de ${carencia} dias.`)

  if (plano?.descricao) linhas.push('', String(plano.descricao).trim())

  return linhas.join('\n')
}
