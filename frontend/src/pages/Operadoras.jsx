import CrudPage from '../components/CrudPage'
import { STATUS_FILTERS_ATIVO_INATIVO } from '../utils/statusFilters'

const columns = [
  { key: 'nome', label: 'Nome' },
  { key: 'tipo', label: 'Tipo', chip: 'blue' },
  { key: 'fornecedor_nome', label: 'Fornecedor' },
  { key: 'tecnologias', label: 'Tecnologias', pills: true },
  { key: 'site', label: 'Site' },
  { key: 'status', label: 'Status' },
]

const formFields = [
  { key: 'nome', label: 'Nome', required: true, secao: 'Dados', secaoIcone: '📡' },
  { key: 'tipo', label: 'Tipo', type: 'select', secao: 'Dados', options: [
    { value: 'movel', label: 'Movel' },
    { value: 'fixa', label: 'Fixa' },
    { value: 'mvno', label: 'MVNO' },
  ]},
  { key: 'fornecedor_id', label: 'Fornecedor', type: 'select', endpoint: '/fornecedores', optionLabel: 'nome', optionValue: 'id', secao: 'Vínculos', secaoIcone: '🔗' },
  { key: 'tecnologias', label: 'Tecnologias', type: 'multi-select', endpoint: '/tecnologias', optionLabel: 'nome', optionValue: 'id', secao: 'Vínculos' },
  { key: 'contato', label: 'Contato', secao: 'Contato', secaoIcone: '📞' },
  { key: 'telefone', label: 'Telefone', mask: 'phone', maxDigits: 11, placeholder: '(00) 00000-0000', secao: 'Contato' },
  { key: 'site', label: 'Site', lowercase: true, secao: 'Contato' },
  { key: 'observacao', label: 'Observação', type: 'textarea', secao: 'Observação', secaoIcone: '📝' },
  /*
    O APN E O PACOTE NASCEM COM A OPERADORA.

    O APN e dado DA operadora, e quem a cadastra tem o APN na mesma folha de
    papel que o contato e o site. Ate 09/10/2026 era outra tela: salvar aqui,
    abrir APNs, achar a operadora na lista e preencher de novo. Medido em
    producao no mesmo dia: 4 das 8 operadoras nao tem APN nenhum e 3 nao tem
    pacote — e chip sem APN nao conecta, o que aparece la na ponta como
    rastreador que nunca reporta posicao.

    So no CADASTRO: a operadora pode ter varios APNs e varios pacotes, e o
    lugar de acrescentar o segundo e a tela propria. Repetido na edicao, este
    bloco criaria um APN novo toda vez que alguem salvasse a operadora para
    corrigir o telefone.
  */
  { key: 'apn.nome', label: 'Nome do APN', secao: 'APN', secaoIcone: '🌐',
    placeholder: 'Ex: VIVO M2M',
    ajuda: 'Opcional. Preenchendo nome e endereço, o APN já nasce ligado a esta operadora.',
    visivelSe: (_form, editando) => !editando },
  { key: 'apn.apn', label: 'Endereço (APN)', lowercase: true, placeholder: 'Ex: zap.vivo.com.br',
    secao: 'APN', visivelSe: (_form, editando) => !editando },
  { key: 'apn.usuario', label: 'Usuário do APN', lowercase: true,
    secao: 'APN', visivelSe: (_form, editando) => !editando },
  // `lowercase` aqui NAO quer dizer minusculas: no CrudPage ele significa "nao
  // passe por `caixaDoPainel`", que MAIUSCULIZA e tira acento. Sem ele, a
  // senha "vivo" era gravada "VIVO" e o chip nao conecta — credencial de
  // operadora diferencia caixa. Achado no print, em 09/10/2026, com o campo ao
  // lado (Usuario) saindo certo porque ja tinha a marca. Mesma declaracao da
  // tela de APNs. Guarda: `npm run conferir:credenciais`.
  { key: 'apn.senha', label: 'Senha do APN', lowercase: true,
    secao: 'APN', visivelSe: (_form, editando) => !editando },
  { key: 'pacote.nome', label: 'Nome do pacote', secao: 'Pacote de dados', secaoIcone: '📦',
    placeholder: 'Ex: 50 MB mensal',
    ajuda: 'Opcional. O pacote de dados também já nasce ligado a esta operadora.',
    visivelSe: (_form, editando) => !editando },
  { key: 'pacote.franquia_mb', label: 'Franquia (MB)', type: 'number',
    secao: 'Pacote de dados', visivelSe: (_form, editando) => !editando },
  { key: 'pacote.valor', label: 'Valor (R$)', type: 'number',
    secao: 'Pacote de dados', visivelSe: (_form, editando) => !editando },
]

export default function Operadoras() {
  return (
    <CrudPage
      title="Operadoras"
      pageIcon="📡"
      pageColor="pink"
      endpoint="/operadoras"
      // GRADE de cartoes, e nao uma faixa de largura cheia por operadora. Tipo,
      // fornecedor, tecnologias e site cabem num cartao, e em faixa sobrava
      // meia tela de branco entre o texto e os botoes.
      //
      // 330px e a largura dos cartoes do RESTO do painel (Clientes,
      // Cobrancas), e nao um numero escolhido aqui. Nao subir dela sem
      // medir: num celular de 360 CSS px sobram 336 dentro do
      // `.app-content`, entao de 340 para cima o cartao ja e mais largo que
      // o util — e so nao rola a pagina de lado porque a grade do CrudPage
      // trava o minimo da trilha com `min(..., 100%)`.
      // As PILULAS de tecnologia (2G, 3G, 4G, LTE-M, NB-IoT) quebram para a
      // linha de baixo quando sao muitas, e o cartao cresce para baixo.
      grade
      larguraDoCartao={330}
      columns={columns}
      formFields={formFields}
      statusFilters={STATUS_FILTERS_ATIVO_INATIVO}
      emptyIcon="📶"
    />
  )
}
