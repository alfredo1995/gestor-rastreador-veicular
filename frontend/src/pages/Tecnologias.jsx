import CrudPage from '../components/CrudPage'
import { STATUS_FILTERS_ATIVO_INATIVO } from '../utils/statusFilters'

const columns = [
  { key: 'nome', label: 'Nome' },
  { key: 'descricao', label: 'Conexão/Dados' },
  { key: 'status', label: 'Status' },
]

const formFields = [
  { key: 'nome', label: 'Nome', required: true, secao: 'Tecnologia', secaoIcone: '📶' },
  { key: 'descricao', label: 'Conexão/Dados', type: 'textarea', secao: 'Tecnologia' },
]

export default function Tecnologias() {
  return (
    <CrudPage
      title="Tecnologias"
      pageIcon="⚡"
      pageColor="red"
      endpoint="/tecnologias"
      // GRADE de cartoes, e nao uma faixa de largura cheia por tecnologia. Esta
      // e a lista mais curta do painel — nome e uma linha de conexao/dados —, e
      // em faixa cada registro gastava 1.200px de largura para uns 200 de
      // texto: uma planilha de uma coluna, crescendo so para baixo. O mesmo
      // desenho de Clientes, Indicacoes e do Funil.
      //
      // 330px e a largura dos cartoes do RESTO do painel (Clientes,
      // Cobrancas), e nao um numero escolhido aqui. Nao subir dela sem
      // medir: num celular de 360 CSS px sobram 336 dentro do
      // `.app-content`, entao de 340 para cima o cartao ja e mais largo que
      // o util — e so nao rola a pagina de lado porque a grade do CrudPage
      // trava o minimo da trilha com `min(..., 100%)`.
      grade
      larguraDoCartao={330}
      columns={columns}
      formFields={formFields}
      statusFilters={STATUS_FILTERS_ATIVO_INATIVO}
      emptyIcon="📶"
    />
  )
}
