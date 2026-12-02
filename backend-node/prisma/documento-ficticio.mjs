/**
 * CPF e CNPJ ficticios que FECHAM A CONTA.
 *
 * ─── Por que existe ───────────────────────────────────────────────────
 *
 * Ate 31/08/2026 o seed de demonstracao sorteava tambem os dois ultimos
 * digitos, entao ~99% dos documentos gerados nao fechavam. Nada acusava: o seed
 * grava direto pelo Prisma e nao passa pela validacao da rota.
 *
 * Passou a importar no dia em que o cadastro ganhou conferencia de documento
 * (`src/core/documento.ts`). Sem isto, **o proprio seed plantaria o defeito que
 * o resto do sistema agora recusa** — e o cliente de demonstracao seria
 * impossivel de cobrar, porque o gateway recusa documento que nao fecha e a
 * recusa e permanente.
 *
 * ─── Por que a conta esta repetida aqui ───────────────────────────────
 *
 * Os seeds rodam com `node`, sem o build do TypeScript, e nao alcancam
 * `src/core/documento.ts`. A duplicacao e deliberada e tem coleira:
 * `documento-ficticio.test.ts` gera centenas de documentos por aqui e exige que
 * o validador de PRODUCAO os aceite. Se as duas contas divergirem, ele reprova.
 *
 * Modulo separado do seed de proposito: `seed-demo.mjs` executa `main()` ao ser
 * importado, entao um teste que o importasse rodaria o seed contra o banco.
 */

/** Nao pode ser todos iguais: `11111111111` PASSA na conta, e e placeholder. */
function semRepetirTudo(base) {
  return new RegExp(`^(\\d)\\1{${base.length - 1}}$`).test(base)
    ? `${base.slice(0, -1)}${(Number(base[base.length - 1]) + 1) % 10}`
    : base
}

/** Recebe os 9 primeiros digitos e devolve o CPF completo, so digitos. */
export function cpfComDigitos(base9) {
  const d = semRepetirTudo(String(base9)).split('').map(Number)
  for (const tamanho of [9, 10]) {
    let soma = 0
    for (let i = 0; i < tamanho; i++) soma += d[i] * (tamanho + 1 - i)
    const resto = (soma * 10) % 11
    d.push(resto === 10 ? 0 : resto)
  }
  return d.join('')
}

/** Recebe os 12 primeiros digitos e devolve o CNPJ completo, so digitos. */
export function cnpjComDigitos(base12) {
  const d = semRepetirTudo(String(base12)).split('').map(Number)
  for (const tamanho of [12, 13]) {
    const pesos = tamanho === 12
      ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
      : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    let soma = 0
    for (let i = 0; i < tamanho; i++) soma += d[i] * pesos[i]
    const resto = soma % 11
    d.push(resto < 2 ? 0 : 11 - resto)
  }
  return d.join('')
}
