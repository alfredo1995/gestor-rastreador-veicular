/* eslint-disable react-refresh/only-export-components --
 * O arquivo exporta o componente e as constantes de tamanho de pagina que as
 * telas importam. Move-las para outro arquivo mudaria o import de onze telas
 * para agradar o fast-refresh do modo desenvolvimento — zero efeito em
 * producao.
 */
/**
 * Quantos registros a lista mostra por pagina.
 *
 * Nao existe numero certo aqui: quem confere cadastro num notebook quer dez
 * linhas e rolagem curta; quem precisa varrer a frota inteira atras de um
 * veiculo quer tudo de uma vez e usa Ctrl+F. O padrao de 20 atende o uso comum
 * sem pesar a consulta.
 *
 * As opcoes grandes existem para a segunda situacao, com um custo que vale
 * dizer: 1000 registros sao mil linhas montadas no navegador e uma resposta na
 * casa das centenas de KB. Numa base de 401 veiculos isso nem se nota; numa de
 * dezenas de milhares, a pagina demora e a escolha e de quem sabe o que quer.
 */
export const OPCOES_POR_PAGINA = [10, 20, 50, 100, 200, 500, 1000]
export const POR_PAGINA_PADRAO = 20

const CHAVE = 'rastor.itens_por_pagina'

/**
 * A escolha vale para todas as telas e sobrevive ao recarregamento.
 *
 * E preferencia de quem opera, nao de uma tela: quem gosta de dez linhas em
 * Veiculos gosta em Clientes tambem, e reescolher a cada visita seria um
 * incomodo diario. Valor fora da lista e descartado — localStorage e editavel
 * pelo usuario, e um "1000" ali dentro derrubaria a listagem com 422.
 */
export function lerPorPaginaSalvo() {
  try {
    const n = Number(localStorage.getItem(CHAVE))
    return OPCOES_POR_PAGINA.includes(n) ? n : POR_PAGINA_PADRAO
  } catch {
    return POR_PAGINA_PADRAO
  }
}

export function salvarPorPagina(n) {
  try {
    localStorage.setItem(CHAVE, String(n))
  } catch {
    // Navegador com armazenamento bloqueado: a escolha vale so nesta sessao.
  }
}

export default function PageSizeSelect({ value, onChange }) {
  return (
    <label className="ios-page-size">
      <span>Exibir</span>
      <select
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label="Registros por página"
      >
        {OPCOES_POR_PAGINA.map((n) => (
          <option key={n} value={n}>{n}</option>
        ))}
      </select>
      <span>por página</span>
    </label>
  )
}
