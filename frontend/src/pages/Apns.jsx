import CrudPage from '../components/CrudPage'
import { STATUS_FILTERS_ATIVO_INATIVO } from '../utils/statusFilters'

const columns = [
  { key: 'nome', label: 'Nome' },
  { key: 'apn', label: 'APN' },
  { key: 'usuario', label: 'Usuário' },
  { key: 'operadora_nome', label: 'Operadora', chip: 'purple', chipIcone: '📡' },
  { key: 'status', label: 'Status' },
]

const formFields = [
  { key: 'nome', label: 'Nome', required: true, secao: 'APN', secaoIcone: '📡' },
  { key: 'apn', label: 'APN', required: true, lowercase: true, secao: 'APN' },
  { key: 'usuario', label: 'Usuário', lowercase: true, secao: 'Acesso', secaoIcone: '🔑' },
  { key: 'senha', label: 'Senha', lowercase: true, secao: 'Acesso' },
  { key: 'operadora_id', label: 'Operadora', type: 'select', endpoint: '/operadoras', optionLabel: 'nome', optionValue: 'id', secao: 'Vínculo', secaoIcone: '🔗' },
  { key: 'observacao', label: 'Observação', type: 'textarea', secao: 'Observação', secaoIcone: '📝' },
]

export default function Apns() {
  return (
    <CrudPage
      title="APNs"
      pageIcon="🌐"
      pageColor="cyan"
      endpoint="/apns"
      // GRADE de cartoes, e nao uma faixa de largura cheia por APN. Uma APN tem
      // tres campos curtos — `zap.vivo.com.br`, o usuario e a operadora —, e
      // numa faixa de 1.200px eles ocupavam o quarto da esquerda enquanto o
      // resto ficava branco ate os botoes. O mesmo desenho de Clientes,
      // Indicacoes e do Funil.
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
      emptyIcon="📡"
    />
  )
}
