/**
 * CPF e CNPJ: o documento fecha a conta?
 *
 * ─── O defeito que este arquivo existe para impedir ───────────────────
 *
 * Ate 31/08/2026 **nada no RASTOR validava CPF ou CNPJ**. O cadastro de
 * cliente declarava `cpf_cnpj: z.string().max(20)` — qualquer texto de ate
 * vinte caracteres —, e a busca por "digito verificador" no projeto inteiro
 * nao devolvia um arquivo.
 *
 * O preco apareceu na primeira cobranca de verdade. Medido em producao naquele
 * dia, entre as 68 faturas que ainda nao tinham cobranca no gateway:
 *
 *     6 clientes com o campo VAZIO
 *     1 CPF  28643674880    digito verificador nao fecha
 *     1 CNPJ 07795190000101 digito verificador nao fecha
 *
 * Os dois errados entraram pelo cadastro meses antes e so foram recusados por
 * um TERCEIRO — o Asaas, na hora de criar o pagador. E a recusa dele e
 * permanente: nenhuma retentativa conserta um digito verificador.
 *
 * Pior, elas estavam nas posicoes 1, 2, 3, 4 e 6 da fila de emissao (ordenada
 * por vencimento). Toda rodada diaria COMECAVA gastando requisicoes em faturas
 * que nao podiam sair, contra um gateway que corta por volume.
 *
 * ─── Duas perguntas diferentes, e confundi-las quebra alguma coisa ────
 *
 * `motivoDeDocumentoInvalido`  — o CADASTRO aceita? Vazio SIM: seis dos oito
 *   clientes reais estao assim, a sincronizacao traz cliente da plataforma sem
 *   documento, e exigir o campo faria uma edicao de TELEFONE ser recusada por
 *   causa de um dado que ninguem tem a mao. O que se combate e o documento
 *   PREENCHIDO e errado, que passa por certo.
 *
 * `motivoQueOGatewayRecusa`    — a COBRANCA sai? Vazio NAO: o gateway exige o
 *   documento para criar o pagador, e foi essa a recusa real.
 *
 * Uma funcao so, com um booleano de "exigir", esconderia essa diferenca no
 * ponto de chamada — e o ponto de chamada e onde ela importa.
 */

/** So os digitos. `123.456.789-09` e `12345678909` sao o mesmo documento. */
export function apenasDigitos(valor: string | null | undefined): string {
  return (valor ?? '').replace(/\D/g, '')
}

/**
 * Todos os digitos iguais (`00000000000`, `11111111111`).
 *
 * Recusado a parte porque **passa na conta do digito verificador** — e e
 * exatamente o que alguem digita para preencher um campo obrigatorio sem ter o
 * documento. Sem esta guarda, o validador aprovaria o placeholder mais comum
 * que existe.
 */
function todosIguais(d: string): boolean {
  return new RegExp(`^(\\d)\\1{${d.length - 1}}$`).test(d)
}

function cpfFecha(d: string): boolean {
  if (d.length !== 11 || todosIguais(d)) return false
  const digito = (ate: number): number => {
    let soma = 0
    for (let i = 0; i < ate; i++) soma += Number(d[i]) * (ate + 1 - i)
    const resto = (soma * 10) % 11
    return resto === 10 ? 0 : resto
  }
  return digito(9) === Number(d[9]) && digito(10) === Number(d[10])
}

function cnpjFecha(d: string): boolean {
  if (d.length !== 14 || todosIguais(d)) return false
  const digito = (ate: number): number => {
    const pesos = ate === 12
      ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
      : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    let soma = 0
    for (let i = 0; i < ate; i++) soma += Number(d[i]) * (pesos[i] as number)
    const resto = soma % 11
    return resto < 2 ? 0 : 11 - resto
  }
  return digito(12) === Number(d[12]) && digito(13) === Number(d[13])
}

/** `cpf`, `cnpj`, ou `null` quando nao tem tamanho de nenhum dos dois. */
export function tipoDeDocumento(valor: string | null | undefined): 'cpf' | 'cnpj' | null {
  const d = apenasDigitos(valor)
  if (d.length === 11) return 'cpf'
  if (d.length === 14) return 'cnpj'
  return null
}

/**
 * O documento pode ser GRAVADO? Devolve o motivo, ou `null` quando esta bom.
 *
 * Vazio devolve `null`: nao ha o que conferir. Ver o cabecalho.
 */
export function motivoDeDocumentoInvalido(valor: string | null | undefined): string | null {
  const d = apenasDigitos(valor)
  if (d.length === 0) return null

  if (d.length !== 11 && d.length !== 14) {
    return `CPF tem 11 digitos e CNPJ tem 14; este tem ${d.length}.`
  }
  if (d.length === 11 && !cpfFecha(d)) {
    return 'CPF invalido: o digito verificador nao confere.'
  }
  if (d.length === 14 && !cnpjFecha(d)) {
    return 'CNPJ invalido: o digito verificador nao confere.'
  }
  return null
}

/** Atalho de leitura para quem so quer o sim ou nao. */
export function documentoValido(valor: string | null | undefined): boolean {
  return motivoDeDocumentoInvalido(valor) === null
}

/**
 * Ha documento, E ele fecha a conta?
 *
 * A TERCEIRA pergunta, e ela existe porque eu errei ao escolher entre as duas
 * primeiras. `documentoValido('')` devolve **`true`** — vazio nao tem o que
 * conferir, que e o certo para o CADASTRO. Usado onde o que se quer e "da para
 * gravar este documento?", ele deixa a string vazia passar adiante como se
 * fosse um documento.
 *
 * Aconteceu em 31/08/2026, no sanitizador da sincronizacao: `cpfCnpjValido('')`
 * passou a devolver `''` em vez de `null`, e um teste que ja existia pegou.
 *
 * Quem quer copiar, gravar ou cobrar usa ESTA. Quem esta validando um
 * formulario onde o campo pode ficar em branco usa `motivoDeDocumentoInvalido`.
 */
export function documentoUtilizavel(valor: string | null | undefined): boolean {
  return apenasDigitos(valor).length > 0 && documentoValido(valor)
}

/**
 * O GATEWAY vai recusar este documento? Devolve o motivo, ou `null`.
 *
 * Diferente da de cima em um ponto so, e e o ponto que importa: **ausente
 * conta como recusa**. O gateway exige o documento para criar o pagador, e
 * cliente sem documento produz exatamente a mesma falha permanente que um
 * documento errado — foi metade dos casos reais de 31/08.
 */
export function motivoQueOGatewayRecusa(valor: string | null | undefined): string | null {
  if (apenasDigitos(valor).length === 0) {
    return 'Cliente sem CPF/CNPJ: o gateway exige o documento para criar a cobranca.'
  }
  return motivoDeDocumentoInvalido(valor)
}
