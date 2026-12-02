/**
 * Seletores de filtro por valor de campo (fabricante, modelo, ...).
 *
 * Diferente do <StatusFilterCards>: la os valores sao um enum conhecido, com
 * cor e cartao para cada um. Aqui o conjunto de valores vem do banco, muda
 * sozinho conforme o cadastro cresce e pode ter dezenas de itens — o que cabe
 * numa lista suspensa, nao numa fileira de cartoes.
 *
 * Cada opcao mostra a propria contagem porque a pergunta que leva alguem a
 * abrir a lista costuma ser justamente essa: quantos sao de cada tipo. Assim a
 * resposta vem sem precisar aplicar o filtro para descobrir.
 *
 * Uso:
 *   <FacetFilters
 *     filters={[{ key: 'fabricante', label: 'Fabricante', optionsKey: 'fabricantes' }]}
 *     options={{ fabricantes: [{ chave, rotulo, total }] }}
 *     values={{ fabricante: 'TRACKMAX' }}
 *     onChange={(key, valor) => ...}
 *   />
 */

const fmtNum = (v) => Number(v ?? 0).toLocaleString('pt-BR')

export default function FacetFilters({ filters, options, values, onChange, loading }) {
  if (!filters?.length) return null

  const ativos = filters.filter((f) => values?.[f.key])
  // Nenhum seletor com o que separar: a barra inteira sai, em vez de deixar
  // uma linha vazia entre a busca e a tabela.
  const algumUtil = filters.some(
    (f) => f.sempreVisivel || (options?.[f.optionsKey || f.key] || []).length > 1 || values?.[f.key]
  )
  if (!algumUtil) return null

  return (
    <div className="ios-facet-filters">
      {filters.map((f) => {
        const lista = options?.[f.optionsKey || f.key] || []
        const valor = values?.[f.key] || ''

        // Seletor com um grupo so nao separa nada: escolher a unica opcao
        // devolve a mesma lista que "Todos". E o caso do pacote de dados dos
        // chips, onde os 376 estao sem valor.
        //
        // Mas isso vale para campo de CADASTRO, que existe conforme alguem
        // preenche. Campo de PROCESSO — status, tipo, forma de pagamento — e
        // outra coisa: a lista de valores e fixa e conhecida, e "hoje todos os
        // chips estao em uso" e justamente um fato que o operador quer ver e
        // poder recortar amanha, quando houver o segundo. Sumir dali foi o que
        // tirou o filtro de Status da tela de Chips depois da limpeza de
        // cadastro. Por isso `sempreVisivel`.
        //
        // Some apenas enquanto NAO estiver em uso: filtro ativo continua
        // visivel, senao a lista fica recortada sem nada explicando por que.
        if (!f.sempreVisivel && lista.length <= 1 && !valor) return null
        // Um valor filtrado que sumiu da lista (o cadastro mudou embaixo, ou a
        // combinacao com outro filtro o excluiu) precisa continuar aparecendo:
        // sem isto o <select> mostraria "Todos" enquanto a listagem continua
        // filtrada, e a tela estaria mentindo sobre o que esta vendo.
        const orfao = valor && !lista.some((o) => o.chave === valor)

        return (
          <label key={f.key} className="ios-facet-filter">
            <span>{f.label}</span>
            <select
              className={valor ? 'ativo' : ''}
              value={valor}
              disabled={loading && lista.length === 0}
              onChange={(e) => onChange(f.key, e.target.value)}
            >
              <option value="">
                {lista.length ? `Todos (${fmtNum(lista.reduce((s, o) => s + Number(o.total || 0), 0))})` : 'Todos'}
              </option>
              {orfao && <option value={valor}>{valor} (0)</option>}
              {lista.map((o) => (
                <option key={o.chave} value={o.chave}>
                  {o.rotulo} ({fmtNum(o.total)})
                </option>
              ))}
            </select>
          </label>
        )
      })}

      {ativos.length > 0 && (
        <button
          type="button"
          className="ios-facet-clear"
          onClick={() => ativos.forEach((f) => onChange(f.key, ''))}
        >
          Limpar filtros
        </button>
      )}
    </div>
  )
}
