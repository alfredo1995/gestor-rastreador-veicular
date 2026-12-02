import { useState, useRef, useEffect } from 'react'
import CrudPage from '../components/CrudPage'
import { STATUS_FILTERS_ATIVO_INATIVO, STATUS_FILTERS_MODEL_TECH } from '../utils/statusFilters'
import { Toast } from '../utils/ui'
import api from '../services/api'

const columns = [
  { key: 'nome', label: 'Modelo' },
  { key: 'fabricante', label: 'Fabricante' },
  { key: 'protocolo', label: 'Protocolo' },
  { key: 'tipo', label: 'Tipo' },
  { key: 'alimentacao', label: 'Alimentação' },
  { key: 'vida_util_anos', label: 'Vida (anos)' },
  { key: 'caracteristicas', label: 'Características', pills: true },
  { key: 'status', label: 'Status' },
]

/**
 * Seletores acima da tabela. `optionsKey` e o nome da lista em
 * /device-models/facets.
 *
 * Fabricante e protocolo sao texto livre — no cadastro e no que vem da
 * plataforma. O backend agrupa as grafias (TELTONIKA e Teltonika viram uma
 * opcao so), entao cada opcao aqui ja traz todos os modelos daquele
 * fabricante, e nao so os de uma das grafias.
 */
const FILTROS_DE_VALOR = [
  { key: 'fabricante', label: 'Fabricante', optionsKey: 'fabricantes' },
  { key: 'protocolo', label: 'Protocolo', optionsKey: 'protocolos' },
  { key: 'tipo', label: 'Tipo', optionsKey: 'tipos', sempreVisivel: true },
]

const formFields = [
  { key: 'nome', label: 'Modelo', required: true, placeholder: 'Ex: TAGMAX V1', secao: 'Modelo', secaoIcone: '📟' },
  { key: 'fabricante', label: 'Fabricante', placeholder: 'Ex: TrackMax', secao: 'Modelo' },
  { key: 'modelo', label: 'Variante / Modelo', placeholder: 'Ex: V1 BLE', secao: 'Modelo' },
  // Minusculo como o resto do painel trata protocolo: ele vem da PLATAFORMA
  // nessa forma (suntech, queclink, gt06), e o cadastro rapido de modelo
  // dentro de Rastreadores ja declara 'baixa'. Sem isto, o mesmo protocolo
  // aparece duas vezes na lista de filtros — `gt06` e `GT06` — e escolher um
  // esconde os aparelhos do outro.
  { key: 'protocolo', label: 'Protocolo', lowercase: true, placeholder: 'Ex: suntech', secao: 'Técnico', secaoIcone: '🔧' },
  { key: 'tipo', label: 'Tipo', type: 'select', secao: 'Técnico', options: [
    { value: 'veiculo', label: 'Veículo' },
    { value: 'pessoal', label: 'Pessoal / TAG' },
    { value: 'carga', label: 'Carga' },
  ]},
  { key: 'com_bateria', label: 'Com Bateria', type: 'select', secao: 'Técnico', options: [
    { value: '1', label: 'Sim' },
    { value: '0', label: 'Não (cabeada)' },
  ]},
  { key: 'vida_util_anos', label: 'Vida útil (anos)', type: 'number', step: '1', placeholder: 'Ex: 3', secao: 'Técnico' },
  { key: 'alimentacao', label: 'Alimentação', placeholder: 'Ex: Pilha CR2477 (900-1000 mAh)', secao: 'Técnico' },
  { key: 'caracteristicas', label: 'Características (CSV)', placeholder: 'Ex: BLE,IP67,Magnético', secao: 'Características', secaoIcone: '🏷️' },
  { key: 'portas', label: 'Portas / Variante', placeholder: 'Ex: V1, 2410', secao: 'Características' },
  { key: 'observacao', label: 'Descrição', type: 'textarea', secao: 'Descrição', secaoIcone: '📝' },
]

/**
 * Traz para o cadastro os modelos que a plataforma conhece.
 *
 * O resultado e sempre dito por extenso, inclusive quando nada muda: "nenhum
 * modelo novo" e uma resposta, "" nao e — sem ela quem clicou fica sem saber
 * se rodou.
 */
function BotaoSincronizar({ recarregar }) {
  const [rodando, setRodando] = useState(false)
  const [aviso, setAviso] = useState('')
  const timer = useRef(null)

  useEffect(() => () => clearTimeout(timer.current), [])

  function avisar(texto, ms = 6000) {
    setAviso(texto)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setAviso(''), ms)
  }

  async function sincronizar() {
    setRodando(true)
    try {
      const { data } = await api.post('/device-models/sync')
      const r = data.data || {}
      const partes = [data.message]
      if (r.sem_modelo) {
        // Nao e detalhe: dispositivo sem `hardware` na plataforma nao vira
        // modelo, e quem ve "3 de 400" precisa saber onde estao os outros.
        partes.push(`${r.sem_modelo} dispositivo(s) sem modelo preenchido na plataforma.`)
      }
      avisar(partes.filter(Boolean).join(' '))
      await recarregar()
    } catch (e) {
      avisar(e?.response?.data?.message || 'Falha ao sincronizar com a plataforma.', 8000)
    } finally {
      setRodando(false)
    }
  }

  return (
    <>
      <button className="ios-btn ios-btn-secondary" onClick={sincronizar} disabled={rodando}>
        {rodando ? 'Sincronizando...' : 'Sincronizar da plataforma'}
      </button>
      <Toast message={aviso} />
    </>
  )
}

export default function DeviceModels() {
  return (
    <CrudPage
      title="Modelos de Rastreador"
      pageIcon="🗂️"
      pageColor="indigo"
      endpoint="/device-models"
      // GRADE de cartoes, e nao uma faixa de largura cheia por modelo. Esta e a
      // lista que mais cresce do painel — cada sincronizacao com a plataforma
      // traz modelo novo —, e em faixa cada registro gastava 1.200px de largura
      // para uns 400 de texto: uma planilha de uma coluna, com centenas de
      // linhas.
      //
      // 330px e a largura dos cartoes do RESTO do painel (Clientes,
      // Cobrancas), e nao um numero escolhido aqui. Nao subir dela sem
      // medir: num celular de 360 CSS px sobram 336 dentro do
      // `.app-content`, entao de 340 para cima o cartao ja e mais largo que
      // o util — e so nao rola a pagina de lado porque a grade do CrudPage
      // trava o minimo da trilha com `min(..., 100%)`.
      // A ALIMENTACAO ("Pilha CR2477 (900-1000 mAh)") e as pilulas de
      // caracteristica sao o que mais pediria largura; quando nao cabem,
      // quebram para a linha de baixo.
      grade
      larguraDoCartao={330}
      columns={columns}
      formFields={formFields}
      statusFilters={STATUS_FILTERS_ATIVO_INATIVO}
      extraFilters={{ key: 'tech', filters: STATUS_FILTERS_MODEL_TECH, countsKey: 'techCounts' }}
      // As opcoes saem do que existe cadastrado, nao de uma lista fixa: o
      // catalogo cresce a cada sincronizacao com a plataforma.
      facetsEndpoint="/device-models/facets"
      facetFilters={FILTROS_DE_VALOR}
      headerActions={({ recarregar }) => <BotaoSincronizar recarregar={recarregar} />}
      // Modelo do catalogo padrao (`tenant_id` nulo) e a MESMA linha para todas
      // as empresas: excluir tira da lista de quem pediu e mantem para as
      // outras. O texto padrao ("permanentemente", "nao pode ser desfeita")
      // descreveria um estrago que nao acontece.
      avisoDeExclusao={(item) => (item && item.tenant_id == null ? {
        titulo: <>Remover <strong>{item.nome}</strong> da sua lista?</>,
        aviso: 'Faz parte do catálogo padrão: continua disponível para as outras empresas.',
      } : null)}
    />
  )
}
