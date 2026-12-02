/**
 * A BUSCA QUE RODA NA TELA, sobre uma lista ja carregada na memoria.
 *
 * ─── Por que ela nao pode ser um `includes` ───────────────────────────
 *
 * O backend ja aprendeu isto a duras penas em `core/termo-de-busca.ts`, e o
 * seletor da tela filtrava com um `includes` simples. Os dois defeitos que
 * aquele arquivo documenta nascem de novo aqui, porque a lista de clientes
 * mistura as duas grafias do documento na MESMA lista: o CPF aparece cru
 * (`52000277055`) e o CNPJ aparece com mascara (`11.333.448/0001-43`).
 *
 * 1. MASCARA. Quem copia o CNPJ da ficha do cliente cola `11.333.448/0001-43`;
 *    quem copia do contrato cola `11333448000143`. Com `includes`, um dos dois
 *    acha e o outro nao — e achar sem a mascara e nao achar com ela ensina que
 *    o campo e capricho. Ninguem reporta isso: so para de usar a busca.
 *
 * 2. DIGITO DE DENTRO DE CODIGO NAO E NUMERO. Comparar por digitos sem olhar
 *    se a palavra E um numero devolve a pessoa ERRADA com cara de acerto: da
 *    placa `RTS4F21` saem os digitos `421`, que casam com o CEP `80442-134` de
 *    alguem que nao tem nada a ver com ela. Resultado errado e pior que
 *    resultado nenhum.
 *
 * ─── As regras, iguais as do backend ──────────────────────────────────
 *
 * - Acento e caixa nao contam, dos DOIS lados (ver
 *   [[normalizar-sem-tirar-o-acento-primeiro]]: NFD antes de qualquer coisa).
 * - Cada PALAVRA digitada precisa aparecer em ALGUM campo (OR entre campos,
 *   AND entre palavras) — "jose silva" acha "JOSE ANDRE SILVA".
 * - Termo SEM NENHUMA LETRA e um numero so, por mais ponto, traco e
 *   parenteses que tenha: nao se quebra em palavras, vale inteiro pelos
 *   digitos.
 * - Comparacao por digitos so vale entre palavras que SAO numero, dos dois
 *   lados, e com piso de 3 digitos (com um ou dois, todo documento casaria e a
 *   lista inteira voltaria travestida de busca).
 */
import { removeAccents } from './formatting'

/** Teto de palavras: cada palavra a mais multiplica a comparacao pelo numero
 *  de campos, e ninguem procura um cliente com uma frase de vinte palavras. */
const TETO_DE_PALAVRAS = 6

/** Piso de digitos, pelo mesmo motivo do backend. */
const MINIMO_DE_DIGITOS = 3

const TEM_LETRA = /\p{L}/u

function soDigitos(v) {
  return String(v ?? '').replace(/\D/g, '')
}

/** A pessoa digitou um NUMERO, e nao palavras? */
function ehNumeroSozinho(termo) {
  return /\d/.test(termo) && !TEM_LETRA.test(termo)
}

/** Sem acento e em maiusculas — o jeito como os dois lados sao comparados. */
function normalizar(v) {
  return removeAccents(v).toUpperCase()
}

/**
 * O termo `bruto` casa com algum dos `campos` (strings)?
 *
 * Termo vazio casa com tudo: quem nao digitou nada nao filtrou nada.
 */
export function casaTermo(bruto, campos) {
  const termo = normalizar(bruto).trim()
  if (!termo) return true

  const palavras = ehNumeroSozinho(termo)
    ? [termo]
    : termo.split(/\s+/).filter(Boolean).slice(0, TETO_DE_PALAVRAS)
  if (!palavras.length) return true

  const textos = campos.map(normalizar).filter(Boolean)

  // Os numeros do ALVO — e so eles. Uma palavra com letra (placa, nome,
  // numero de OS) nunca entra aqui: e dela que saia o `421` da placa.
  const numerosDoAlvo = textos
    .flatMap((t) => t.split(/\s+/))
    .filter((p) => p && !TEM_LETRA.test(p))
    .map(soDigitos)
    .filter((d) => d.length >= MINIMO_DE_DIGITOS)

  return palavras.every((palavra) => {
    if (textos.some((t) => t.includes(palavra))) return true
    // Palavra com letra ja foi procurada como texto; por digitos ela nao vale.
    if (TEM_LETRA.test(palavra)) return false
    const d = soDigitos(palavra)
    if (d.length < MINIMO_DE_DIGITOS) return false
    return numerosDoAlvo.some((n) => n.includes(d))
  })
}
