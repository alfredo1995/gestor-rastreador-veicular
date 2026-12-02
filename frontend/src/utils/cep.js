/**
 * BUSCA DE ENDERECO PELO CEP — UM LUGAR SO.
 *
 * A tela de Clientes ja fazia isto desde a v5.3, com a chamada escrita dentro
 * dela. Quando o cadastro de EMPRESA precisou do mesmo comportamento
 * (03/09/2026, a pedido do dono), copiar seria criar a segunda copia de uma
 * regra que tem detalhe: o CEP so vale com 8 digitos, o ViaCEP responde
 * `{ erro: true }` com HTTP 200, e o painel grava endereco em MAIUSCULAS SEM
 * ACENTO — o que vem da API vem com acento e em caixa mista.
 *
 * ─── Por que ViaCEP, e nao "a API dos Correios" ───────────────────────
 * Os Correios nao publicam uma API aberta de CEP: a deles exige contrato e
 * credencial. O ViaCEP e o servico publico que o mercado usa, nao pede chave,
 * e ja era o que a tela de Clientes consultava — trocar por outro aqui faria a
 * mesma empresa ser preenchida de dois jeitos conforme a tela.
 *
 * ─── Falha nao trava o cadastro ───────────────────────────────────────
 * CEP inexistente, internet fora ou ViaCEP fora devolvem `null`, e quem chama
 * segue com o que a pessoa digitou. Endereco e opcional no cadastro; recusar o
 * salvamento porque um servico de terceiro nao respondeu trocaria uma
 * conveniencia por um bloqueio.
 */
import { caixaDoPainel } from './formatting'

const SO_DIGITOS = /\D/g

/** Como o painel grava texto de endereco: sem acento e em caixa alta. */
const comoOPainelGrava = (v) => (v ? caixaDoPainel(v) : '')

/**
 * Os digitos do CEP, no maximo 8.
 *
 * Exportada porque quem chama precisa saber QUANDO buscar — a busca dispara ao
 * oitavo digito, e nao a cada tecla.
 */
export function digitosDoCep(valor) {
  return String(valor || '').replace(SO_DIGITOS, '').slice(0, 8)
}

/** `00000-000` enquanto se digita; sem o hifen ate o sexto digito. */
export function mascaraDeCep(valor) {
  const d = digitosDoCep(valor)
  return d.length > 5 ? d.slice(0, 5) + '-' + d.slice(5) : d
}

/**
 * O endereco daquele CEP, ou `null`.
 *
 * Devolve so os campos que o painel usa, ja no formato em que ele grava. Quem
 * chama decide o que fazer com cada um — a tela de Clientes tem `complemento`
 * e a de Empresas nao, entao sobrescrever tudo aqui apagaria campo que nao
 * existe do outro lado.
 */
export async function buscarEnderecoPorCep(cep) {
  const digitos = digitosDoCep(cep)
  if (digitos.length !== 8) return null

  try {
    const resposta = await fetch(`https://viacep.com.br/ws/${digitos}/json/`)
    if (!resposta.ok) return null

    const dados = await resposta.json()
    // O ViaCEP responde 200 com `{ erro: true }` para CEP que nao existe —
    // conferir so o status deixaria passar um endereco todo vazio por cima do
    // que a pessoa ja tinha digitado.
    if (!dados || dados.erro) return null

    return {
      endereco: comoOPainelGrava(dados.logradouro),
      complemento: comoOPainelGrava(dados.complemento),
      bairro: comoOPainelGrava(dados.bairro),
      cidade: comoOPainelGrava(dados.localidade),
      estado: comoOPainelGrava(dados.uf),
    }
  } catch {
    // Sem internet, ou ViaCEP fora: quem chama segue com o que foi digitado.
    return null
  }
}
