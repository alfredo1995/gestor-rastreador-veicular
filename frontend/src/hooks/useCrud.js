import { useState, useEffect, useCallback, useRef } from 'react'
import api from '../services/api'
import { lerPorPaginaSalvo, salvarPorPagina } from '../components/PageSizeSelect'

/**
 * `filtrosIniciais` e o estado em que a tela NASCE filtrada ou ordenada.
 *
 * Sem ele a tela so conseguia pedir um recorte depois que alguem clicasse, e
 * isso basta enquanto o default do servidor e o que a tela quer mostrar. Deixa
 * de bastar quando os dois discordam: a tela de Planos quer a lista por PRECO
 * (e a pergunta dela: qual vale mais), e o default de `/plans` e por nome,
 * porque e o que os seletores de plano do resto do painel esperam. Sem um
 * valor inicial, o controle apareceria marcando "Menor preco" enquanto a lista
 * vinha alfabetica — a tela dizendo uma coisa e mostrando outra, que e pior do
 * que nao ter o controle.
 *
 * Vale so na PRIMEIRA renderizacao, como todo valor inicial de `useState`:
 * trocar o objeto depois nao remonta o filtro, e nem deveria — isso apagaria o
 * recorte que a pessoa acabou de escolher.
 */
export default function useCrud(endpoint, filtrosIniciais) {
  const [items, setItems] = useState([])
  const [meta, setMeta] = useState(null)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [perPage, setPerPageState] = useState(lerPorPaginaSalvo)
  const [filters, setFilters] = useState(() => ({ ...filtrosIniciais }))
  const filtersKey = JSON.stringify(filters)

  /**
   * Trocar o tamanho da pagina VOLTA para a primeira.
   *
   * Sem isso, quem esta na pagina 8 de 27 e passa de 15 para 50 por pagina cai
   * numa pagina 8 que agora nao existe — a lista aparece vazia e da a impressao
   * de que o filtro quebrou.
   */
  const setPerPage = useCallback((n) => {
    setPerPageState(n)
    salvarPorPagina(n)
    setPage(1)
  }, [])

  /**
   * Numero da busca mais recente.
   *
   * Duas trocas de filtro em sequencia disparam duas buscas, e nada garante
   * que as respostas voltem na ordem em que sairam. Sem este contador, a
   * resposta ATRASADA da primeira sobrescrevia a lista da segunda: em
   * producao, escolher "(nao informada)" e logo depois "Boleto" deixava o
   * seletor marcando Boleto e a tabela mostrando os 88 clientes sem forma de
   * pagamento. A tela dizia estar filtrada por uma coisa e mostrava outra —
   * pior do que demorar, porque parece pronta.
   */
  const buscaAtual = useRef(0)

  const fetchItems = useCallback(async () => {
    const minhaBusca = ++buscaAtual.current
    // Uma resposta que chega depois de outra busca ter comecado nao vale mais.
    const ficouParaTras = () => minhaBusca !== buscaAtual.current

    setLoading(true)
    try {
      const params = { page, per_page: perPage }
      if (search) params.search = search
      // Adiciona filtros extras (status, tipo_cadastro, etc)
      const parsedFilters = JSON.parse(filtersKey)
      Object.entries(parsedFilters).forEach(([k, v]) => {
        if (v) params[k] = v
      })
      const { data } = await api.get(endpoint, { params })
      if (ficouParaTras()) return
      setItems(data.data || [])
      setMeta(data.meta || null)
    } catch {
      if (!ficouParaTras()) setItems([])
    } finally {
      // A busca que ficou para tras nao apaga o "carregando" da que ainda
      // esta em curso.
      if (!ficouParaTras()) setLoading(false)
    }
  }, [endpoint, page, perPage, search, filtersKey])

  useEffect(() => {
    fetchItems()
  }, [fetchItems])

  async function create(payload) {
    const { data } = await api.post(endpoint, payload)
    if (data.success) {
      await fetchItems()
      return { success: true, data: data.data }
    }
    return { success: false, message: data.message, errors: data.errors }
  }

  async function update(id, payload) {
    const { data } = await api.put(`${endpoint}/${id}`, payload)
    if (data.success) {
      await fetchItems()
      return { success: true, data: data.data }
    }
    return { success: false, message: data.message, errors: data.errors }
  }

  // `corpo` existe para o motivo da exclusao viajar junto. O axios so envia
  // corpo no DELETE pela opcao `data` — passar como segundo argumento, que e o
  // reflexo de quem esta acostumado com post/put, e ignorado em silencio.
  async function remove(id, corpo) {
    const { data } = await api.delete(`${endpoint}/${id}`, corpo ? { data: corpo } : undefined)
    if (data.success) {
      await fetchItems()
      return { success: true }
    }
    return { success: false, message: data.message }
  }

  async function getOne(id) {
    const { data } = await api.get(`${endpoint}/${id}`)
    return data.data
  }

  return {
    items, meta, loading,
    search, setSearch,
    page, setPage,
    perPage, setPerPage,
    filters, setFilters,
    fetchItems, create, update, remove, getOne,
  }
}
