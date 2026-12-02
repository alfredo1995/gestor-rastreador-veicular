import CrudPage from '../components/CrudPage'
import { STATUS_FILTERS_ATIVO_INATIVO } from '../utils/statusFilters'

const columns = [
  { key: 'nome', label: 'Nome' },
  { key: 'operadora_nome', label: 'Operadora', chip: 'purple', chipIcone: '📡' },
  { key: 'franquia_mb', label: 'Franquia (MB)', chip: 'green', chipIcone: '📦' },
  { key: 'valor', label: 'Valor (R$)' },
  { key: 'periodicidade', label: 'Periodicidade', chip: 'blue' },
  { key: 'status', label: 'Status' },
]

const formFields = [
  { key: 'nome', label: 'Nome', required: true, secao: 'Pacote', secaoIcone: '📦' },
  { key: 'operadora_id', label: 'Operadora', type: 'select', endpoint: '/operadoras', optionLabel: 'nome', optionValue: 'id', secao: 'Pacote' },
  { key: 'franquia_mb', label: 'Franquia (MB)', type: 'number', secao: 'Franquia e valor', secaoIcone: '💳' },
  { key: 'valor', label: 'Valor (R$)', type: 'number', step: '0.01', secao: 'Franquia e valor' },
  { key: 'periodicidade', label: 'Periodicidade', type: 'select', secao: 'Franquia e valor', options: [
    { value: 'mensal', label: 'Mensal' },
    { value: 'trimestral', label: 'Trimestral' },
    { value: 'semestral', label: 'Semestral' },
    { value: 'anual', label: 'Anual' },
  ]},
  { key: 'observacao', label: 'Observação', type: 'textarea', secao: 'Observação', secaoIcone: '📝' },
]

export default function PacotesMb() {
  return (
    <CrudPage
      title="Pacotes de Dados (MB)"
      pageIcon="📦"
      pageColor="green"
      endpoint="/pacotes-mb"
      // GRADE de cartoes, e nao uma faixa de largura cheia por pacote. Um
      // pacote e quase todo CHIP — operadora, franquia, periodicidade — mais o
      // valor: numa faixa de 1.200px as quatro pilulas ficavam encostadas na
      // esquerda com meia tela de branco a direita.
      //
      // 330px e a largura dos cartoes do RESTO do painel (Clientes,
      // Cobrancas), e nao um numero escolhido aqui. Nao subir dela sem
      // medir: num celular de 360 CSS px sobram 336 dentro do
      // `.app-content`, entao de 340 para cima o cartao ja e mais largo que
      // o util — e so nao rola a pagina de lado porque a grade do CrudPage
      // trava o minimo da trilha com `min(..., 100%)`.
      // E a maior largura em que os tres chips (operadora, franquia,
      // periodicidade) ainda tentam caber na mesma linha.
      grade
      larguraDoCartao={330}
      columns={columns}
      formFields={formFields}
      statusFilters={STATUS_FILTERS_ATIVO_INATIVO}
      emptyIcon="📦"
    />
  )
}
