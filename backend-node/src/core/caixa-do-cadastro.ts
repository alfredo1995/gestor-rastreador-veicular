/**
 * A CAIXA DO CADASTRO — a regra de maiusculas do painel, no servidor.
 *
 * O painel grava texto de cadastro em MAIUSCULAS SEM ACENTO desde sempre, e
 * ate 28/09/2026 isso vivia so no navegador (`caixaDoPainel`, em
 * `frontend/src/utils/formatting.js`). Regra que so existe na tela nao e
 * regra: o mesmo cliente entra por importacao de planilha, pela conversao de
 * um lead vindo do site e pela API — e por esses caminhos entrava como veio.
 *
 * O resultado aparecia semanas depois: "Sao Paulo" e "SAO PAULO" como duas
 * cidades no relatorio, o mesmo nome achado ou nao conforme quem digitou, e o
 * catalogo de modelos com 22 grafias do mesmo fabricante.
 *
 * ─── O que NAO se padroniza, e por que ───────────────────────────────
 *
 *   minusculas   e-mail e usuario: sao endereco e identidade de acesso. A
 *                caixa nao os identifica, mas duas grafias do mesmo e-mail
 *                contam como dois contatos.
 *
 *   intocadas    codigo de opcao (`pix`, `mensal`, `ativo`), que o codigo
 *                COMPARA e nao le; e texto tecnico (URL, dominio, token,
 *                protocolo, APN, fuso horario, chave PIX aleatoria), em que
 *                maiuscula nao padroniza nada: quebra.
 *
 * A excecao e sempre DECLARADA por quem chama, nunca deduzida do tipo do
 * dado — deduzir "e texto, entao e maiusculo" e exatamente o que
 * transformaria `America/Sao_Paulo` num fuso que nao existe.
 */

/** Maiusculas e sem acento — a forma em que o painel guarda texto de cadastro. */
export function caixaAlta(valor: string): string {
  return valor.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()
}

export interface RegraDeCaixa {
  /** Chaves que vao para minusculas (e-mail, usuario de plataforma). */
  minusculas?: readonly string[]
  /** Chaves que ficam exatamente como chegaram (codigo de opcao, texto tecnico). */
  intocadas?: readonly string[]
}

/**
 * Aplica a regra a um objeto de entrada, no lugar.
 *
 * So mexe em `string`: numero, data e nulo passam intactos, e por isso a
 * funcao pode ser chamada com o corpo inteiro da requisicao sem uma lista de
 * "quais sao texto" que envelheceria a cada campo novo.
 */
export function padronizarCaixa<T extends Record<string, unknown>>(dados: T, regra: RegraDeCaixa = {}): T {
  const minusculas = new Set(regra.minusculas ?? [])
  const intocadas = new Set(regra.intocadas ?? [])

  for (const [chave, valor] of Object.entries(dados)) {
    if (typeof valor !== 'string' || !valor) continue
    if (intocadas.has(chave)) continue
    ;(dados as Record<string, unknown>)[chave] = minusculas.has(chave)
      ? valor.toLowerCase()
      : caixaAlta(valor)
  }
  return dados
}
