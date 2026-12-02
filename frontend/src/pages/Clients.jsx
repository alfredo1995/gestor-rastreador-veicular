import { useState, useRef, useEffect, useMemo } from 'react'
import PageSizeSelect from '../components/PageSizeSelect'
import useJanelaVirtual from '../hooks/useJanelaVirtual'
import useCrud from '../hooks/useCrud'
import api from '../services/api'
import PageHeader from '../components/PageHeader'
import { useAuth } from '../contexts/AuthContext'
import StatusFilterCards from '../components/StatusFilterCards'
import FacetFilters from '../components/FacetFilters'
import {
  caixaDoPainel,
  formatCpfCnpj,
  formatPhone,
  motivoDeTelefoneInvalido,
  telefoneMudou,
  copyToClipboard,
  removeAccents,
  MOTIVO_OPTIONS,
} from '../utils/formatting'
import { getStatusBadge, Toast } from '../utils/ui'
import { buscarEnderecoPorCep, digitosDoCep, mascaraDeCep } from '../utils/cep'
import IconeDoVeiculo from '../components/IconeDoVeiculo'
import { TIPOS_CONHECIDOS, ROTULO_DO_TIPO, tipoDaConsultaDePlaca } from '../utils/tipoDoVeiculo'
import { MARCAS_DE_VEICULO } from '../utils/marcasDeVeiculo'
import { CORES_CONHECIDAS, corDoVeiculo, nomeDaCorConhecida } from '../utils/corDoVeiculo'
import IconeDoCliente from '../components/IconeDoCliente'

/** Altura unica do cartao de cliente, em px.
 *
 * Cabe o pior caso do cartao padrao: o titulo com o selo, DUAS faixas de chips
 * (documento + cobranca + fantasia nao cabem numa so num cartao de 330px), as
 * tres linhas de atributo e a fileira de acoes. Mexer aqui sem conferir a
 * segunda faixa de chips corta a ultima linha — o cartao tem `overflow:
 * hidden`, entao o que nao cabe some sem aviso.
 *
 * Medido na empresa 66 em 09/10/2026, e nao estimado: com 212 px, NOVE dos
 * vinte cartoes da primeira tela perdiam 3 px — os de razao social comprida,
 * que sao justamente os que tem nome fantasia e por isso quebram os chips em
 * duas faixas. `scripts/roteiros/` tem o medidor (`scrollHeight` contra
 * `clientHeight`), porque a olho 3 px cortados nao se ve. */
const ALTURA_DO_CARTAO = 218

const DRAFT_KEY = 'rastor_client_draft'

/** Placa brasileira, antiga ou Mercosul: sempre sete caracteres. */
const TAMANHO_DA_PLACA = 7

/**
 * Compara texto de cadastro ignorando acento, caixa e espaco repetido.
 *
 * A MESMA funcao do funil, e pelo mesmo motivo: a frota tem a mesma coisa
 * escrita de varios jeitos ("Mercedes-Benz"/"MERCEDES BENZ"), e casar pelo
 * texto cru deixaria o campo sem sugestao justamente onde ela ja existe.
 */
const chaveComparavel = (texto) => removeAccents(String(texto || '')).toUpperCase().replace(/\s+/g, ' ').trim()

/** A placa como a API quer, e como ela e comparada: so letra e numero, maiuscula. */
const placaLimpa = (v) => String(v || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase()

/**
 * O que "Consultar placa" sabe preencher — os campos que a wdapi2 devolve E
 * que `POST /clients` aceita dentro de `veiculo`. A mesma lista da tela de
 * Veiculos; o resto do retorno (especie, cilindradas, situacao) nao tem onde
 * ser gravado.
 */
const CAMPOS_DA_CONSULTA_DE_PLACA = [
  'marca', 'modelo', 'ano_fabricacao', 'ano_modelo', 'cor',
  'tipo_veiculo', 'combustivel', 'chassi', 'municipio', 'uf',
]

/** Como cada valor gravado se le na tela. */
const ROTULO_FORMA = {
  boleto: 'Boleto', pix: 'PIX', cartao: 'Cartao', dinheiro: 'Dinheiro',
  cortesia: 'Cortesia', em_teste: 'Em teste',
}
const ROTULO_PERIODICIDADE = {
  semanal: 'Semanal', quinzenal: 'Quinzenal', mensal: 'Mensal',
  bimestral: 'Bimestral', trimestral: 'Trimestral', semestral: 'Semestral',
  anual: 'Anual',
}

/**
 * Os estados do cliente, na ordem em que aparecem nos cartoes contadores.
 * Uma lista so alimenta os dois controles, entao eles nao podem divergir.
 */
const ESTADOS_DO_CLIENTE = [
  { key: 'ativo',        label: 'Ativos',        color: '#34C759' },
  { key: 'inativo',      label: 'Inativos',      color: '#8E8E93' },
  { key: 'suspenso',     label: 'Suspensos',     color: '#FF9500' },
  { key: 'cancelado',    label: 'Cancelados',    color: '#FF3B30' },
  { key: 'inadimplente', label: 'Inadimplentes', color: '#FF2D55' },
  /* Excluir cliente e baixa logica (a linha fica, porque fatura, veiculo e
     ordem apontam para ela). A listagem padrao esconde o excluido — e ate
     08/10/2026 nao havia cartao nenhum levando a ele, entao ele era
     INALCANCAVEL pelo painel, apesar de o servico pressupor este cartao.
     Cinza de proposito: nao e um estado de operacao, e um arquivo. */
  { key: 'excluido',     label: 'Excluídos',     color: '#8E8E93' },
]

/** Cor do status para o anel do avatar no cartão. Mesma paleta dos filtros. */
const COR_DO_STATUS = Object.fromEntries(ESTADOS_DO_CLIENTE.map((e) => [e.key, e.color]))
function corDoStatus(status) {
  return COR_DO_STATUS[status] || '#8E8E93'
}

/**
 * Amostra da cor real do veículo, pelo nome — para o chip de cor mostrar a
 * COR, não só a palavra. Torna a informação visual: "Preto" com uma pastilha
 * preta ao lado lê-se de relance.
 */
const SWATCH_DE_COR = {
  preto: '#1c1c1e', branco: '#f2f2f7', prata: '#c7c7cc', cinza: '#8e8e93', cinzento: '#8e8e93',
  vermelho: '#ff3b30', azul: '#007aff', verde: '#34c759', amarelo: '#ffcc00', laranja: '#ff9500',
  marrom: '#8b5a2b', bege: '#d9c8a9', dourado: '#d4af37', rosa: '#ff2d55', roxo: '#af52de', vinho: '#7b1e2b',
}
function swatchDeCor(nome) {
  if (!nome) return null
  return SWATCH_DE_COR[String(nome).trim().toLowerCase()] || null
}

/**
 * Chip descritivo: um dado vira uma pastilha com fundo tênue e (opcional)
 * ícone/amostra. Cada TIPO de informação ganha sua cor, para a leitura ficar
 * visual e não uma linha cinza corrida.
 */
function ChipInfo({ children, cor, fundo }) {
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 500,
      padding: '3px 9px', borderRadius: 'var(--radius-full)', whiteSpace: 'nowrap',
      background: fundo || 'var(--color-surface-tertiary)', color: cor || 'var(--color-text-secondary)',
    }}>{children}</span>
  )
}

/**
 * Uma linha "Rotulo: valor" do cartao da lista — a mesma de Ordens de Serviço.
 *
 * Nunca vaza da coluna (corta com reticencias) e nunca some: o valor ausente
 * vira "—" para que todos os cartoes da faixa tenham a mesma altura.
 *
 * `aoCopiar` envolve o valor no mesmo clique-para-copiar que o cartao sempre
 * teve. Telefone e e-mail sao o que se copia daqui para ligar ou escrever, e
 * tirar isso ao trocar o desenho seria perder funcao numa mudanca de aparencia.
 */
function LinhaDoCartao({ rotulo, valor, aoCopiar }) {
  return (
    <div style={{ fontSize: 13, display: 'flex', gap: 5, minWidth: 0, marginTop: 2 }} title={valor || undefined}>
      <span style={{ color: 'var(--color-text-tertiary)', flexShrink: 0 }}>{rotulo}:</span>
      <span style={{
        color: 'var(--color-text-secondary)',
        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0,
      }}>{valor ? (aoCopiar ? aoCopiar(valor, '') : valor) : '—'}</span>
    </div>
  )
}

/**
 * Ícone da seção pelo nome — usado no formulário (Editar/Novo) E no perfil
 * (Visualizar), para os dois falarem a mesma língua: Identificação=documento,
 * Contato=telefone, Endereço=pino, Cobrança=cartão, E-mail=envelope.
 */
function iconeDeSecao(titulo, tamanho = 16) {
  const svg = (d) => (
    <svg width={tamanho} height={tamanho} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{d}</svg>
  )
  const c = String(titulo).toLowerCase()
  if (c.includes('identific')) return svg(<><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="9" cy="12" r="2" /><path d="M14 10h4M14 14h4" /></>)
  if (c.includes('emerg')) return svg(<><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" /><line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" /></>)
  if (c.includes('contato')) return svg(<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.9.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" />)
  if (c.includes('email') || c.includes('mail')) return svg(<><rect x="2" y="4" width="20" height="16" rx="2" /><path d="m22 7-10 5L2 7" /></>)
  if (c.includes('endere')) return svg(<><path d="M21 10c0 6-9 12-9 12s-9-6-9-12a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></>)
  if (c.includes('financ') || c.includes('cobran')) return svg(<><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></>)
  if (c.includes('plataforma')) return svg(<><path d="M5 12.55a11 11 0 0 1 14 0" /><path d="M8.5 16.03a6 6 0 0 1 7 0" /><line x1="12" y1="20" x2="12.01" y2="20" /></>)
  if (c.includes('veícul') || c.includes('veicul')) return svg(<><path d="M5 17h14M3 13l2-5a2 2 0 0 1 1.9-1.3h10.2A2 2 0 0 1 19 8l2 5v4a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1H6v1a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" /><circle cx="7.5" cy="13.5" r="1" /><circle cx="16.5" cy="13.5" r="1" /></>)
  if (c.includes('status')) return svg(<><circle cx="12" cy="12" r="9" /><path d="M9 12l2 2 4-4" /></>)
  return svg(<circle cx="12" cy="12" r="9" />)
}

/**
 * Seletores acima da tabela. `optionsKey` e a lista em /clients/facets.
 *
 * `status` esta aqui E nos cartoes de propósito, e os dois ficam sincronizados
 * (ver `aplicarFacet` e `applyFilter`). Os cartoes mostram a distribuicao de
 * uma olhada; a lista suspensa serve para quem ja sabe o que quer, sobretudo
 * no celular, onde a fileira de sete cartoes vira rolagem horizontal. O que
 * nao pode e um controle dizer uma coisa e o outro, outra — por isso a lista
 * de estados e uma so, logo acima.
 */
const FILTROS_DE_VALOR = [
  { key: 'status', label: 'Status', optionsKey: 'status', sempreVisivel: true },
  { key: 'forma_pagamento', label: 'Forma de pagamento', optionsKey: 'formas_pagamento', sempreVisivel: true },
  { key: 'periodicidade', label: 'Periodicidade', optionsKey: 'periodicidades', sempreVisivel: true },
]

// CPF validation
function validaCPF(cpf) {
  cpf = cpf.replace(/\D/g, '')
  if (cpf.length !== 11 || /^(\d)\1+$/.test(cpf)) return false
  let sum = 0
  for (let i = 0; i < 9; i++) sum += parseInt(cpf[i]) * (10 - i)
  let rest = (sum * 10) % 11
  if (rest === 10) rest = 0
  if (rest !== parseInt(cpf[9])) return false
  sum = 0
  for (let i = 0; i < 10; i++) sum += parseInt(cpf[i]) * (11 - i)
  rest = (sum * 10) % 11
  if (rest === 10) rest = 0
  return rest === parseInt(cpf[10])
}

// CNPJ validation
function validaCNPJ(cnpj) {
  cnpj = cnpj.replace(/\D/g, '')
  if (cnpj.length !== 14 || /^(\d)\1+$/.test(cnpj)) return false
  const calc = (digits, weights) => {
    let sum = 0
    for (let i = 0; i < weights.length; i++) sum += parseInt(digits[i]) * weights[i]
    const rest = sum % 11
    return rest < 2 ? 0 : 11 - rest
  }
  const d1 = calc(cnpj, [5,4,3,2,9,8,7,6,5,4,3,2])
  if (d1 !== parseInt(cnpj[12])) return false
  const d2 = calc(cnpj, [6,5,4,3,2,9,8,7,6,5,4,3,2])
  return d2 === parseInt(cnpj[13])
}

function validaEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

export default function Clients() {
  const crud = useCrud('/clients')
  const refCorpo = useRef(null)
  const janela = useJanelaVirtual({ total: crud.items.length, refCorpo })
  const [showModal, setShowModal] = useState(false)
  const [modalMode, setModalMode] = useState('create') // create | edit | view | ficticio
  const [editing, setEditing] = useState(null)
  const [formData, setFormData] = useState({})
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [loadingCnpj, setLoadingCnpj] = useState(false)
  const [loadingCep, setLoadingCep] = useState(false)

  /*
   * O VEICULO QUE NASCE COM O CLIENTE.
   *
   * Ate 08/10/2026 cadastrar o cliente e cadastrar a placa dele eram duas
   * telas: salvar aqui, ir a Veiculos, abrir outro formulario e achar o
   * cliente na lista. E a placa e a unidade que vira dinheiro — e nela que o
   * rastreador e montado e por ela que a mensalidade e cobrada —, entao
   * cliente sem placa e cadastro que nao gera nada.
   *
   * Agora a secao Veiculo viaja no MESMO corpo de `POST /clients`, em
   * `veiculo`, e o servidor cria os dois no mesmo commit (ver
   * `backend-node/src/modules/clients/veiculo-do-cadastro.ts`). So no
   * CADASTRO: para quem ja existe, o lugar de acrescentar placa e a tela de
   * Veiculos, que trata tambem plano, status e montagem.
   */
  const [consultandoPlaca, setConsultandoPlaca] = useState(false)
  /** O VEREDITO da consulta, com texto: `{ ok, texto }`. Ver `consultarPlaca`. */
  const [consultaDaPlaca, setConsultaDaPlaca] = useState(null)
  const [veiculosConhecidos, setVeiculosConhecidos] = useState({ marcas: [], modelos: [] })
  const placaDigitada = placaLimpa(formData.veiculo?.placa)
  /*
   * A FAIXA DA RECUSA, para ela nao ficar fora do campo de visao.
   *
   * Medido em 08/10/2026, ensaiando a placa repetida: a faixa vermelha e
   * desenhada no TOPO do modal, e quem clica em Salvar esta la embaixo, na
   * secao Veiculo (o Salvar fica no cabecalho fixo, entao da para clicar
   * rolado ate o fim). O modal nao fecha, nada aparece, e a leitura e que o
   * botao nao funcionou — clicar de novo repete a recusa. Mesmo defeito ja
   * registrado noutra tela, replantado por um formulario que ficou mais
   * comprido que a tela.
   *
   * A referencia e na PROPRIA FAIXA, e `scrollIntoView`, e nao um
   * `scrollTo(0)` no contorno do modal: a primeira tentativa rolava
   * `.ios-modal-body`, que NAO e o elemento que rola — quem rola e o
   * `.ios-modal` (medido no DOM: `clientHeight` 574 contra `scrollHeight`
   * 1807). O conserto parecia certo no codigo e nao fazia nada na tela.
   * `scrollIntoView` sobe por todos os ancestrais roladores sozinho, entao
   * continua valendo se o CSS mudar de ideia sobre qual deles rola.
   */
  const faixaDaRecusa = useRef(null)
  const searchTimer = useRef(null)
  /* O que esta DIGITADO na barra. `crud.search` e o que ja foi perguntado ao
     servidor — os dois sao diferentes durante os 400ms de atraso, e so o
     primeiro pode desenhar o botao Limpar. O input era `defaultValue`, isto
     e, nao-controlado: nao havia como limpa-lo por botao nem saber que havia
     texto nele. */
  const [textoDaBusca, setTextoDaBusca] = useState('')
  const emailTimer = useRef(null)
  const [toastMsg, setToastMsg] = useState('')

  // Inactivate/Delete confirmation modal
  const [showActionModal, setShowActionModal] = useState(false)
  const [actionType, setActionType] = useState('') // inactivate | delete | reactivate

  /**
   * EXCLUIR e INATIVAR cliente sao de admin e financeiro — e so eles veem.
   *
   * `DELETE /clients/:id` e `POST /clients/:id/inactivate` exigem esses dois
   * perfis; a tela, nao. O VENDEDOR tem Clientes no menu (e a carteira DELE,
   * recortada pelo servidor), via a lixeira em cada cartao e levava 403 ao
   * clicar — depois de confirmar num modal que pede motivo.
   *
   * Ele continua fazendo o que e dele: cadastrar, editar, ver os veiculos e a
   * ficha. Tirar um cliente do ar e decisao de quem responde pela cobranca,
   * porque e ela que para junto.
   */
  const { user } = useAuth()
  const cuidaDoCadastro = user?.perfil === 'admin' || user?.perfil === 'financeiro'
  const [actionItem, setActionItem] = useState(null)
  const [motivoTipo, setMotivoTipo] = useState('')
  const [motivoDetalhe, setMotivoDetalhe] = useState('')
  const [actionSaving, setActionSaving] = useState(false)

  // Filtros ativos
  const [activeFilter, setActiveFilter] = useState('todos')
  const [facetOptions, setFacetOptions] = useState({})
  const [facetsLoading, setFacetsLoading] = useState(false)
  // A CONTAGEM DE FICTICIOS SAIU: era uma ida a API que ninguem lia.
  //
  // `fetchFicticiosCount` pedia `/clients?tipo_cadastro=ficticio` a cada
  // abertura da tela, guardava o total em `ficticiosCount` — e NENHUMA linha
  // lia esse estado. Um round-trip por abertura, na tela mais pesada do
  // sistema, para um numero que nao era mostrado em lugar nenhum. Achado pelo
  // `no-unused-vars` em 14/09/2026. Se o cartao voltar, volta a busca junto.

  /**
   * As opcoes dos seletores acompanham o recorte atual: mudou o cartao de
   * status, a busca ou o outro seletor, as contagens mudam junto. Trocar de
   * PAGINA nao refaz — o conjunto filtrado e o mesmo, so a fatia muda.
   */
  const filtrosKey = JSON.stringify(crud.filters || {})
  useEffect(() => {
    let cancelado = false
    setFacetsLoading(true)
    const params = { ...JSON.parse(filtrosKey) }
    if (crud.search) params.search = crud.search
    api.get('/clients/facets', { params })
      .then(({ data }) => { if (!cancelado) setFacetOptions(data.data || {}) })
      .catch(() => { if (!cancelado) setFacetOptions({}) })
      .finally(() => { if (!cancelado) setFacetsLoading(false) })
    return () => { cancelado = true }
  }, [filtrosKey, crud.search])

  /**
   * As opcoes dos seletores, com a de status montada aqui.
   *
   * Ela NAO vem de /clients/facets como as outras duas: status e um enum
   * conhecido, e as contagens ja chegam em `meta.counts` para os cartoes. Ir
   * ao servidor de novo pelo mesmo numero so criaria a chance de os dois
   * controles mostrarem valores diferentes na mesma tela.
   *
   * Estado zerado continua na lista, com "(0)": faz parte da resposta saber
   * que nao ha nenhum cancelado — sumir a opcao deixaria a pergunta sem
   * resposta.
   */
  const opcoesDosFiltros = useMemo(() => {
    const contagens = crud.meta?.counts || {}
    return {
      ...facetOptions,
      status: ESTADOS_DO_CLIENTE.map((e) => ({
        chave: e.key,
        rotulo: e.label,
        total: Number(contagens[e.key] || 0),
      })),
    }
  }, [facetOptions, crud.meta?.counts])

  function aplicarFacet(key, valor) {
    crud.setPage(1)
    const next = { ...crud.filters }
    if (valor) next[key] = valor
    else delete next[key]

    // Status tem dois controles para o mesmo estado. Escolher na lista tem de
    // acender o cartao correspondente, senao a tela mostra "Todos" iluminado
    // enquanto exibe so os suspensos.
    if (key === 'status') {
      setActiveFilter(valor || 'todos')
      // Saindo de "Ficticios" pela lista de status: o recorte de ficticios era
      // do cartao, nao do status, e ficaria pendurado sem nada indicando.
      if (valor) delete next.tipo_cadastro
    }

    crud.setFilters(next)
  }

  /*
   * AS SUGESTOES DE MARCA E MODELO, do que a empresa JA cadastrou.
   *
   * A mesma rota que o funil usa, e nao `/vehicles`: ela e de admin e
   * supervisor, e o VENDEDOR tambem cadastra cliente — levaria 403 e os campos
   * ficariam sem sugestao. `financeiro` nao alcanca `/leads` e cai no catalogo
   * base (`MARCAS_DE_VEICULO`), que e degradacao aceitavel: quem cadastra
   * veiculo e venda e operacao, nao cobranca.
   *
   * Sem isto a mesma picape entra como "VW", "VOLKSWAGEN" e "VOLKS", e o icone
   * do veiculo e a busca por modelo passam a depender de quem digitou melhor.
   */
  useEffect(() => {
    api.get('/leads/veiculos-conhecidos')
      .then((r) => setVeiculosConhecidos(r.data?.data || { marcas: [], modelos: [] }))
      .catch(() => {})
  }, [])

  // As da empresa na frente, por uso; o catalogo base embaixo, sem repetir — a
  // lista nativa mostra a ordem que receber, e a grafia que esta empresa adotou
  // tem de ganhar da generica.
  const marcasDaEmpresa = veiculosConhecidos.marcas || []
  const marcasJaConhecidas = new Set(marcasDaEmpresa.map(chaveComparavel))
  const marcasSugeridas = [
    ...marcasDaEmpresa,
    ...MARCAS_DE_VEICULO.filter((m) => !marcasJaConhecidas.has(chaveComparavel(m))),
  ]

  // Os modelos filtrados pela marca digitada: sem o filtro, o campo ofereceria
  // os 253 modelos da empresa inteira (medido na APOLLOSAT em 08/10/2026) para
  // quem acabou de escrever "HONDA".
  const marcaNoForm = chaveComparavel(formData.veiculo?.marca)
  const modelosDaMarca = marcaNoForm
    ? (veiculosConhecidos.modelos || []).filter((m) => chaveComparavel(m.marca) === marcaNoForm)
    : []
  const modelosSugeridos = [
    ...new Set((modelosDaMarca.length ? modelosDaMarca : (veiculosConhecidos.modelos || []))
      .map((m) => m.modelo)),
  ]

  // Vehicles modal
  const [showVehiclesModal, setShowVehiclesModal] = useState(false)
  const [vehiclesData, setVehiclesData] = useState([])
  const [vehiclesLoading, setVehiclesLoading] = useState(false)
  const [vehiclesClient, setVehiclesClient] = useState(null)

  // History modal
  const [showHistoryModal, setShowHistoryModal] = useState(false)
  /**
   * A ficha do cliente ganhou abas.
   *
   * Antes o modal mostrava só o histórico de status. Três rotas existiam e
   * nenhuma tela as chamava — achadas em 25/08/2026 pela guarda de contrato de
   * rotas:
   *
   *   GET  /clients/:id/notes     anotações internas
   *   POST /clients/:id/notes     registrar anotação
   *   GET  /clients/:id/payments  o que o cliente já pagou
   *   GET  /clients/:id/tickets   chamados abertos por ele
   *
   * As quatro respondem a mesma pergunta prática — "o que aconteceu com este
   * cliente" — e por isso ficam no mesmo lugar, e não em quatro telas.
   */
  const [fichaAba, setFichaAba] = useState('historico')
  const [fichaId, setFichaId] = useState(null)
  const [notas, setNotas] = useState([])
  const [novaNota, setNovaNota] = useState('')
  const [salvandoNota, setSalvandoNota] = useState(false)
  const [pagamentos, setPagamentos] = useState([])
  const [chamados, setChamados] = useState([])
  const [fichaErro, setFichaErro] = useState('')
  const [historyData, setHistoryData] = useState([])
  const [historyLoading, setHistoryLoading] = useState(false)

  // ─── Helpers ───

  const KEEP_ORIGINAL_FIELDS = ['forma_pagamento', 'periodicidade', 'status', 'tipo_cadastro']
  const FORCE_LOWERCASE_FIELDS = ['email', 'email_secundario', 'usuario_plataforma']

  function handleField(key, value) {
    let val = value
    if (typeof val === 'string') {
      if (FORCE_LOWERCASE_FIELDS.includes(key)) {
        val = val.toLowerCase()
      } else if (!KEEP_ORIGINAL_FIELDS.includes(key)) {
        val = caixaDoPainel(val)
      }
    }
    setFormData(prev => ({ ...prev, [key]: val }))
    setFieldErrors(prev => ({ ...prev, [key]: null }))
  }

  /**
   * Os campos do veiculo moram num objeto proprio dentro de `formData`.
   *
   * Nao sao colunas de `clients`: achatados junto com nome e telefone, o
   * `cleanPayload` os mandaria soltos no corpo e o zod do servidor os
   * DESCARTARIA em silencio — 200, "salvo", e nenhuma placa cadastrada. E o
   * mesmo desfecho que `hora_agendada` teve por meses na Agenda.
   *
   * Em maiusculas sem acento como no funil e na tela de Veiculos: placa,
   * marca, modelo e cor sao comparados e procurados, e duas grafias da mesma
   * coisa nao se encontram.
   */
  function handleVeiculo(key, value) {
    const val = typeof value === 'string' ? caixaDoPainel(value) : value
    setFormData(prev => ({ ...prev, veiculo: { ...(prev.veiculo || {}), [key]: val } }))
    setFieldErrors(prev => ({ ...prev, veiculo_placa: null }))
  }

  /**
   * A PLACA, como ela e gravada: so letra e numero, em maiusculas.
   *
   * `vehicles.placa` e sempre limpa, e e por ela que a montagem, a consulta de
   * Detran e o cruzamento com o funil encontram o veiculo. Gravar "ABC-1D23"
   * aqui criaria uma placa que nenhum desses caminhos acha.
   */
  function mudarPlaca(valor) {
    const limpa = placaLimpa(valor).slice(0, TAMANHO_DA_PLACA)
    setFormData(prev => ({ ...prev, veiculo: { ...(prev.veiculo || {}), placa: limpa } }))
    setFieldErrors(prev => ({ ...prev, veiculo_placa: null }))
    // Resultado de OUTRA placa nao pode ficar na tela: o verde anterior
    // passaria a falar de uma placa que ja nao esta no campo.
    setConsultaDaPlaca(null)
  }

  /**
   * Escrever o MODELO pode preencher a marca sozinho — igual ao funil.
   *
   * So quando o modelo pertence a UMA marca no cadastro desta empresa:
   * "RANGER" de duas marcas diferentes viraria palpite, e palpite em campo de
   * cadastro e pior do que campo vazio.
   */
  function mudarModelo(valor) {
    const chave = chaveComparavel(valor)
    const marcas = [...new Set((veiculosConhecidos.modelos || [])
      .filter((m) => chaveComparavel(m.modelo) === chave)
      .map((m) => m.marca))]
    setFormData(prev => {
      const v = { ...(prev.veiculo || {}) }
      v.modelo = caixaDoPainel(valor)
      if (!v.marca && marcas.length === 1) v.marca = marcas[0]
      return { ...prev, veiculo: v }
    })
  }

  /**
   * CONSULTAR A PLACA e preencher o veiculo do cliente.
   *
   * Copia deliberada do que a tela de Leads faz desde 08/10/2026, e nao uma
   * segunda versao mais simples — tres armadilhas custaram caro la e todas
   * valem aqui:
   *
   *  - a consulta e PAGA (franquia mensal por empresa): so no clique, nenhum
   *    `onBlur` e nenhum automatico ao digitar a setima letra, senao corrigir
   *    um digito gastaria uma consulta por tentativa;
   *  - TIPO e COR passam por tradutor. O documento diz "AUTOMOVEL" e "Branca",
   *    e nenhum dos dois existe nas listas do seletor: gravado cru, o campo
   *    parece preenchido e some ao reabrir a ficha;
   *  - "nada veio" NAO pode parecer sucesso. A consulta responde 200 com os
   *    campos em branco quando o fornecedor so tem a placa, e um visto verde
   *    ali mandaria salvar um veiculo vazio achando que preencheu.
   */
  async function consultarPlaca() {
    const placa = placaDigitada
    if (placa.length !== TAMANHO_DA_PLACA) {
      setConsultaDaPlaca({ ok: false, texto: `Digite a placa completa (${TAMANHO_DA_PLACA} caracteres).` })
      return
    }
    setConsultandoPlaca(true)
    setConsultaDaPlaca(null)
    try {
      const { data } = await api.get('/plates/lookup', { params: { placa } })
      const campos = data.data?.fields || {}

      /*
       * O QUE FOI PREENCHIDO E DECIDIDO AQUI FORA, e nao dentro do
       * `setFormData(prev => ...)`.
       *
       * O updater do `useState` nao roda necessariamente na hora: o React pode
       * adia-lo ate o proximo render. Contar `preenchidos` la dentro e ler o
       * contador logo abaixo e uma corrida — e o lado que perde responde "nao
       * trouxe nada novo" para uma consulta que preencheu tudo. Como a
       * consulta foi disparada por um clique, o `formData` desta closure e o
       * que estava na tela quando ela comecou; e esse estado que decide o que
       * ja estava preenchido.
       */
      const atual = formData.veiculo || {}
      const novos = {}
      const preenchidos = []
      // COMPLETA, nunca sobrescreve: o que alguem digitou olhando o documento
      // vale mais que o retorno da consulta, que atrasa.
      const por = (chave, valor, rotulo) => {
        const texto = String(valor ?? '').trim()
        if (!texto || atual[chave]) return
        novos[chave] = caixaDoPainel(texto)
        preenchidos.push(rotulo)
      }
      por('marca', campos.marca, 'marca')
      por('modelo', campos.modelo, 'modelo')
      por('ano_fabricacao', String(campos.ano_fabricacao || campos.ano || '').slice(0, 4), 'ano fab.')
      por('ano_modelo', String(campos.ano_modelo || '').slice(0, 4), 'ano modelo')
      por('chassi', campos.chassi, 'chassi')
      // Tipo e cor passam por TRADUTOR. O documento diz "AUTOMOVEL" e
      // "Branca", e nenhum dos dois existe nas listas do seletor: gravado cru,
      // o campo parece preenchido e some ao reabrir a ficha.
      const tipo = tipoDaConsultaDePlaca(campos.tipo_veiculo)
      const cor = nomeDaCorConhecida(campos.cor)
      if (tipo && !atual.tipo_veiculo) { novos.tipo_veiculo = tipo; preenchidos.push('tipo') }
      if (cor && !atual.cor) { novos.cor = cor; preenchidos.push('cor') }
      // O municipio e a UF do documento viajam com o VEICULO, nao com o
      // cliente: e onde a placa esta emplacada, que nem sempre e onde a pessoa
      // mora. O endereco do cliente continua vindo do CEP.
      por('municipio', campos.municipio, 'municipio')
      por('uf', String(campos.uf || '').toUpperCase().slice(0, 2), 'UF')

      setFormData(prev => ({ ...prev, veiculo: { ...(prev.veiculo || {}), placa, ...novos } }))

      // "Nada veio" NAO pode parecer sucesso: a consulta responde 200 com os
      // campos em branco quando o fornecedor so tem a placa, e um visto verde
      // ali mandaria salvar um veiculo vazio achando que preencheu.
      if (!preenchidos.length) {
        setConsultaDaPlaca({
          ok: false,
          texto: 'A consulta respondeu, mas não trouxe nada novo. Preencha à mão.',
        })
      } else {
        const custo = data.data?.source === 'cache' ? ' (já consultada antes, sem custo)' : ''
        setConsultaDaPlaca({ ok: true, texto: `Preenchido pela consulta: ${preenchidos.join(', ')}${custo}.` })
      }
    } catch (err) {
      const codigo = err.response?.status
      // Os tres motivos que a pessoa precisa distinguir para saber o que
      // fazer: tentar de novo, conferir a placa, ou falar com o administrador.
      let texto = err.response?.data?.message || 'Não foi possível consultar a placa.'
      if (codigo === 429) texto = 'Limite de consultas do fornecedor atingido. Tente mais tarde.'
      if (codigo === 403) texto = 'Seu perfil não pode consultar placa. Peça ao administrador.'
      setConsultaDaPlaca({ ok: false, texto })
    } finally {
      setConsultandoPlaca(false)
    }
  }

  // A faixa so existe no DOM depois do render que `setFormError` provoca —
  // rolar dentro de `recusar()` miraria um elemento que ainda nao esta la.
  useEffect(() => {
    if (formError) faixaDaRecusa.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [formError])

  function clearFormData() {
    setFormData(modalMode === 'ficticio' ? {} : { pais: 'BRASIL' })
    setFieldErrors({})
    setFormError('')
    clearDraft()
  }

  function saveDraft() {
    if (modalMode === 'create' && Object.keys(formData).length > 1) {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(formData))
    }
  }

  function clearDraft() {
    localStorage.removeItem(DRAFT_KEY)
  }

  function closeModal() {
    if (modalMode === 'create') {
      saveDraft()
    }
    setShowModal(false)
    setEditing(null)
    setModalMode('create')
  }

  // ─── Open modals ───

  function openCreate() {
    setEditing(null)
    setModalMode('create')
    setFormError('')
    setFieldErrors({})
    // Check for saved draft
    const draft = localStorage.getItem(DRAFT_KEY)
    if (draft) {
      try {
        setFormData(JSON.parse(draft))
      } catch {
        setFormData({ pais: 'BRASIL' })
      }
    } else {
      setFormData({ pais: 'BRASIL' })
    }
    setShowModal(true)
  }

  function openEdit(item) {
    setEditing(item)
    setModalMode('edit')
    setFormData({ ...item })
    setFormError('')
    setFieldErrors({})
    setShowModal(true)
  }

  function openView(item) {
    setEditing(item)
    setModalMode('view')
    setFormData({ ...item })
    setFormError('')
    setFieldErrors({})
    setShowModal(true)
  }

  // ─── CPF/CNPJ ───

  /**
   * O ERRO DO CAMPO TEM DE SUMIR QUANDO O CAMPO MUDA.
   *
   * Achado em 08/09/2026: recusado um CPF duplicado, eu troquei por outro
   * valido e inedito — e a faixa vermelha CONTINUOU. Todos os ramos de
   * `handleCpfCnpj` apenas DEFINIAM o erro; nenhum o limpava. A leitura natural
   * e que o numero novo tambem esta duplicado, entao a pessoa desfaz o acerto e
   * tenta um terceiro.
   */
  function limparErroDoCampo(field) {
    setFieldErrors(prev => {
      if (!prev[field]) return prev
      const proximo = { ...prev }
      delete proximo[field]
      return proximo
    })
  }

  /**
   * Qual valor foi o ULTIMO consultado em cada campo.
   *
   * A consulta e assincrona e agora escreve nos DOIS sentidos (acusa e limpa),
   * entao uma resposta atrasada pode chegar depois de o campo ja ter mudado. Sem
   * esta conferencia, um "nao existe" antigo apagaria o aviso de um documento
   * que ESTA duplicado — trocando um alarme falso por um silencio, que e pior.
   */
  const ultimaConsulta = useRef({})

  async function checkDuplicate(field, value) {
    ultimaConsulta.current[field] = value
    try {
      const res = await api.get('/clients/check-duplicate', { params: { field, value, exclude_id: editing?.id } })
      // A resposta so vale se ela ainda descreve o que esta no campo.
      if (ultimaConsulta.current[field] !== value) return
      if (res.data.data?.exists) {
        const msg = field === 'cpf_cnpj' ? 'CPF/CNPJ ja cadastrado nesta empresa' : 'Email ja cadastrado nesta empresa'
        setFieldErrors(prev => ({ ...prev, [field]: msg }))
      } else {
        limparErroDoCampo(field)
      }
    } catch { /* silent */ }
  }

  function handleCpfCnpj(raw) {
    const formatted = formatCpfCnpj(raw)
    handleField('cpf_cnpj', formatted)
    const digits = raw.replace(/\D/g, '')

    // O veredito anterior era sobre OUTRO numero. Limpar antes de decidir
    // impede que ele sobreviva a correcao — inclusive enquanto a consulta de
    // duplicidade ainda esta no ar.
    limparErroDoCampo('cpf_cnpj')

    if (digits.length === 11) {
      if (!validaCPF(digits)) {
        setFieldErrors(prev => ({ ...prev, cpf_cnpj: 'CPF inválido' }))
      } else {
        checkDuplicate('cpf_cnpj', digits)
      }
    } else if (digits.length === 14) {
      if (!validaCNPJ(digits)) {
        setFieldErrors(prev => ({ ...prev, cpf_cnpj: 'CNPJ inválido' }))
      } else {
        checkDuplicate('cpf_cnpj', digits)
        lookupCnpj(digits)
      }
    } else if (digits.length > 14) {
      setFieldErrors(prev => ({ ...prev, cpf_cnpj: 'Documento inválido' }))
    }
  }

  function handleEmailBlur(field) {
    const email = formData[field]
    if (!email || !validaEmail(email)) return
    if (field === 'email') {
      checkDuplicate('email', email)
    }
  }

  function handleEmailChange(field, value) {
    const val = value.toLowerCase()
    setFormData(prev => {
      const next = { ...prev, [field]: val }
      // Verificacao instantanea: email primario vs secundario
      const errs = {}
      if (field === 'email' && next.email_secundario && val === next.email_secundario) {
        errs.email_secundario = 'Emails devem ser diferentes'
      } else if (field === 'email_secundario' && next.email && val === next.email) {
        errs.email_secundario = 'Emails devem ser diferentes'
      }
      if (field === 'email_secundario' && val && next.email && val !== next.email) {
        // Limpar erro se corrigiu
        setFieldErrors(p => ({ ...p, email_secundario: null, ...errs }))
      } else {
        setFieldErrors(p => ({ ...p, [field]: null, ...errs }))
      }
      return next
    })
    if (field === 'email') {
      clearTimeout(emailTimer.current)
      emailTimer.current = setTimeout(() => {
        if (val && validaEmail(val)) {
          checkDuplicate('email', val)
        }
      }, 500)
    }
  }

  // ─── CNPJ lookup ───

  async function lookupCnpj(cnpj) {
    setLoadingCnpj(true)
    try {
      const res = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`)
      if (res.ok) {
        const data = await res.json()
        const up = (v) => v ? caixaDoPainel(v) : ''
        setFormData(prev => ({
          ...prev,
          nome: up(data.razao_social) || prev.nome,
          nome_fantasia: up(data.nome_fantasia) || prev.nome_fantasia,
          endereco: up(data.logradouro) || prev.endereco,
          numero_endereco: data.numero || prev.numero_endereco,
          complemento: up(data.complemento) || prev.complemento,
          bairro: up(data.bairro) || prev.bairro,
          cidade: up(data.municipio) || prev.cidade,
          estado: up(data.uf) || prev.estado,
          cep: data.cep ? data.cep.replace(/\D/g, '') : prev.cep,
          telefone_fixo: data.ddd_telefone_1 ? formatPhone(data.ddd_telefone_1, 10) : prev.telefone_fixo,
          email: data.email && data.email !== '' ? data.email.toLowerCase() : prev.email,
        }))
        // If CEP was found, also do CEP lookup for more address data
        const cepDigits = data.cep ? data.cep.replace(/\D/g, '') : ''
        if (cepDigits.length === 8 && !data.logradouro) {
          lookupCep(cepDigits)
        }
      }
    } catch { /* silently fail */ }
    setLoadingCnpj(false)
  }

  // ─── CEP lookup ───

  /**
   * A busca em si vive em `utils/cep`: o cadastro de EMPRESA passou a precisar
   * do mesmo comportamento em 03/09/2026, e duas copias divergiriam no primeiro
   * ajuste. Aqui fica so o que e desta tela — ela tem `complemento`, e a de
   * empresas nao.
   */
  async function lookupCep(cep) {
    setLoadingCep(true)
    const achado = await buscarEnderecoPorCep(cep)
    setLoadingCep(false)
    if (!achado) return

    setFormData(prev => ({
      ...prev,
      endereco: achado.endereco || prev.endereco,
      complemento: achado.complemento || prev.complemento,
      bairro: achado.bairro || prev.bairro,
      cidade: achado.cidade || prev.cidade,
      estado: achado.estado || prev.estado,
    }))
  }

  // ─── Validate ───

  function validate() {
    const errors = {}
    if (!formData.nome?.trim()) errors.nome = 'Nome obrigatório'

    const cpfDigits = (formData.cpf_cnpj || '').replace(/\D/g, '')
    if (cpfDigits.length === 11 && !validaCPF(cpfDigits)) errors.cpf_cnpj = 'CPF inválido'
    if (cpfDigits.length === 14 && !validaCNPJ(cpfDigits)) errors.cpf_cnpj = 'CNPJ inválido'

    if (formData.email && !validaEmail(formData.email)) errors.email = 'Email inválido'
    if (formData.email_secundario && !validaEmail(formData.email_secundario)) errors.email_secundario = 'Email inválido'
    if (formData.email && formData.email_secundario && formData.email === formData.email_secundario) {
      errors.email_secundario = 'Emails devem ser diferentes'
    }

    const telEmerg = (formData.telefone_emergencia || '').replace(/\D/g, '')
    if (formData.contato_emergencia && !telEmerg) errors.telefone_emergencia = 'Telefone de emergência obrigatório'
    if (telEmerg && telEmerg.length < 10) errors.telefone_emergencia = 'Telefone inválido'

    /*
     * O NONO DÍGITO, nos quatro campos de telefone.
     *
     * Celular sem o 9 na frente não completa chamada e o WhatsApp diz que o
     * número não existe — e nada disso volta como erro para quem cadastrou:
     * volta como cliente que sumiu. Medido em 08/10/2026, 12 clientes de
     * produção estavam nesse estado. A regra é a do backend
     * (`core/telefone.ts`); esta conferência só adianta o aviso para o campo,
     * em vez de deixá-lo chegar como 422 depois do Salvar.
     */
    for (const campo of ['whatsapp', 'telefone', 'telefone_fixo', 'telefone_emergencia']) {
      if (errors[campo]) continue
      /*
       * Só confere o que está MUDANDO. Reenviar o número que já está gravado
       * não é tentativa de escrever nada — e barrar isso travava a edição
       * INTEIRA de quem tinha um telefone fora da regra (13 cadastros em
       * produção, três de empresa de verdade). Ver `telefoneMudou`.
       */
      if (!telefoneMudou(formData[campo], editing?.[campo])) continue
      // `soCelular` só no WhatsApp: é esse campo que vira `wa.me` e mensagem
      // da régua, e fixo ali não devolve erro, devolve silêncio.
      const motivo = motivoDeTelefoneInvalido(formData[campo], { soCelular: campo === 'whatsapp' })
      if (motivo) errors[campo] = motivo
    }

    /*
     * PLACA PELA METADE E O UNICO JEITO DE A SECAO DO VEICULO RECUSAR.
     *
     * O campo e opcional de proposito — cliente sem veiculo e cadastro
     * legitimo. Mas "ABC1" gravado viraria uma linha em `vehicles` que nenhuma
     * consulta de placa, montagem ou fatura consegue usar, e que ninguem
     * procuraria, porque o cadastro disse sucesso. A regra e a do servidor
     * (`clients/veiculo-do-cadastro.ts`); aqui ela so chega antes do Salvar.
     */
    if (placaDigitada && placaDigitada.length !== TAMANHO_DA_PLACA) {
      errors.veiculo_placa = `A placa tem ${TAMANHO_DA_PLACA} caracteres. Deixe vazio se ainda nao souber qual e.`
    }

    setFieldErrors(errors)
    return Object.keys(errors).length === 0
  }

  // ─── Save ───

  // Campos aceitos pelo backend
  const API_FIELDS = [
    'nome', 'nome_fantasia', 'cpf_cnpj', 'telefone', 'whatsapp', 'telefone_fixo',
    'contato_emergencia', 'telefone_emergencia', 'email', 'email_secundario',
    'endereco', 'numero_endereco', 'complemento', 'bairro', 'cidade', 'estado', 'cep', 'pais',
    'usuario_plataforma', 'tipo_cadastro', 'forma_pagamento', 'periodicidade',
    'valor_mensal', 'desconto', 'quant_veiculos', 'vendedor_id', 'modelo_contrato', 'status',
    'referencia',
  ]

  // Remove campos vazios e filtra so os aceitos pelo backend
  //
  // `comVeiculo` so na CRIACAO: `PUT /clients/:id` nao conhece `veiculo` e o
  // zod descartaria a chave em silencio — a tela diria "salvo" e nenhuma placa
  // nasceria. Para quem ja existe, a placa se cadastra pela tela de Veiculos.
  function cleanPayload(data, { comVeiculo = false } = {}) {
    const clean = {}
    for (const [k, v] of Object.entries(data)) {
      if (v !== '' && v !== undefined && v !== null && API_FIELDS.includes(k)) {
        clean[k] = v
      }
    }

    const placa = placaLimpa(data.veiculo?.placa)
    if (comVeiculo && placa) {
      // Campo vazio fora: `uf: ''` passaria pelo `.max(2)` e gravaria vazio
      // por cima do que a consulta de placa traria depois.
      const veiculo = { placa }
      for (const [k, v] of Object.entries(data.veiculo || {})) {
        if (k !== 'placa' && v !== '' && v !== undefined && v !== null) veiculo[k] = v
      }
      clean.veiculo = veiculo
    }
    return clean
  }

  // Extrai mensagem de erro detalhada do backend
  function parseApiError(err) {
    const data = err.response?.data
    if (!data) return 'Erro ao salvar'
    let msg = data.message || 'Erro ao salvar'
    if (data.errors && typeof data.errors === 'object') {
      const details = Object.entries(data.errors)
        .map(([, msgs]) => Array.isArray(msgs) ? msgs.join(', ') : msgs)
        .join('; ')
      if (details) msg += ': ' + details
    }
    return msg
  }

  /** Mostra a recusa. Quem rola ate ela e o efeito abaixo, quando ela existir. */
  function recusar(msg) {
    setFormError(msg)
  }

  async function handleSave(e) {
    e.preventDefault()

    if (modalMode === 'ficticio') {
      if (!formData.nome?.trim()) {
        setFieldErrors({ nome: 'Nome obrigatório' })
        return
      }
      setSaving(true)
      setFormError('')
      try {
        const payload = cleanPayload({ ...formData, tipo_cadastro: 'ficticio' })
        const result = await crud.create(payload)
        if (result.success) {
          setShowModal(false)
          // Muda para filtro Ficticios para mostrar o registro criado
          applyFilter('ficticios')
        } else {
          recusar(result.message || 'Erro ao salvar')
        }
      } catch (err) {
        recusar(parseApiError(err))
      } finally {
        setSaving(false)
      }
      return
    }

    if (!validate()) return
    setSaving(true)
    setFormError('')
    try {
      const payload = cleanPayload(formData, { comVeiculo: !editing })
      const result = editing
        ? await crud.update(editing.id, payload)
        : await crud.create(payload)
      if (result.success) {
        if (modalMode === 'create') clearDraft()
        setShowModal(false)
        // O modal fecha e a lista de CLIENTES volta — nada ali mostraria que a
        // placa tambem foi cadastrada. Sem este aviso, quem informou o veiculo
        // teria de abrir a tela de Veiculos para saber se deu certo.
        if (payload.veiculo) setToastMsg(`Cliente criado e veículo ${payload.veiculo.placa} vinculado a ele.`)
      } else {
        recusar(result.message || 'Erro ao salvar')
      }
    } catch (err) {
      recusar(parseApiError(err))
    } finally {
      setSaving(false)
    }
  }

  // ─── Search ───

  function handleSearch(value) {
    clearTimeout(searchTimer.current)
    searchTimer.current = setTimeout(() => {
      crud.setPage(1)
      crud.setSearch(value)
    }, 400)
  }

  // ─── Action modal (Inativate/Delete/Reactivate) ───

  function openAction(type, item) {
    setActionType(type)
    setActionItem(item)
    setMotivoTipo('')
    setMotivoDetalhe('')
    setShowActionModal(true)
  }

  async function handleAction() {
    if ((actionType === 'inactivate' || actionType === 'delete') && !motivoTipo) return
    setActionSaving(true)
    try {
      const novoStatus = actionItem?._novoStatus
      if (actionType === 'inactivate') {
        await api.post(`/clients/${actionItem.id}/inactivate`, {
          motivo_tipo: motivoTipo,
          motivo_detalhe: motivoDetalhe,
          status: novoStatus || 'inativo',
        })
        // Se veio do modal de editar, atualiza o formData tambem
        if (novoStatus && showModal) {
          setFormData(prev => ({ ...prev, status: novoStatus }))
        }
      } else if (actionType === 'delete') {
        await api.delete(`/clients/${actionItem.id}`, { data: { motivo_tipo: motivoTipo, motivo_detalhe: motivoDetalhe } })
      } else if (actionType === 'reactivate') {
        await api.post(`/clients/${actionItem.id}/reactivate`)
      }
      setShowActionModal(false)
      crud.fetchItems()
    } catch (err) {
      alert(err.response?.data?.message || 'Erro ao executar ação')
    } finally {
      setActionSaving(false)
    }
  }

  // ─── Vehicles modal ───

  async function openVehicles(item) {
    setVehiclesClient(item)
    setVehiclesLoading(true)
    setVehiclesData([])
    setShowVehiclesModal(true)
    try {
      const res = await api.get(`/clients/${item.id}/vehicles`)
      setVehiclesData(res.data.data || [])
    } catch { setVehiclesData([]) }
    setVehiclesLoading(false)
  }

  // ─── History modal ───

  async function openHistory(id) {
    setHistoryLoading(true)
    setHistoryData([])
    setNotas([]); setPagamentos([]); setChamados([])
    setNovaNota(''); setFichaErro('')
    setFichaAba('historico')
    setFichaId(id)
    setShowHistoryModal(true)
    try {
      // As quatro de uma vez: abrir a ficha e esperar quatro cliques para ver
      // quatro coisas do mesmo cliente seria trocar uma espera por quatro.
      // Cada uma falha por conta própria — perfil sem permissão em Chamados
      // não pode esconder o histórico.
      const [h, n, pg, tk] = await Promise.all([
        api.get(`/clients/${id}/history`).then(r => r.data.data || []).catch(() => []),
        api.get(`/clients/${id}/notes`).then(r => r.data.data || []).catch(() => []),
        api.get(`/clients/${id}/payments`).then(r => r.data.data || []).catch(() => []),
        api.get(`/clients/${id}/tickets`).then(r => r.data.data || []).catch(() => []),
      ])
      setHistoryData(h); setNotas(n); setPagamentos(pg); setChamados(tk)
    } catch { setHistoryData([]) }
    setHistoryLoading(false)
  }

  async function adicionarNota() {
    const texto = novaNota.trim()
    if (!texto || !fichaId) return
    setSalvandoNota(true)
    setFichaErro('')
    try {
      await api.post(`/clients/${fichaId}/notes`, { nota: texto })
      const r = await api.get(`/clients/${fichaId}/notes`)
      setNotas(r.data.data || [])
      setNovaNota('')
    } catch (err) {
      setFichaErro(err.response?.data?.message || 'Não foi possível salvar a anotação.')
    } finally {
      setSalvandoNota(false)
    }
  }

  // ─── Render helpers ───

  const isReadOnly = modalMode === 'view'

  function renderInput(key, label, opts = {}) {
    const { type = 'text', placeholder, required, disabled, onChange, suffix } = opts
    return (
      <div className="ios-form-row" key={key}>
        <label>{label}{required && ' *'}</label>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1 }}>
          <input
            type={type}
            placeholder={placeholder || label}
            value={formData[key] || ''}
            onChange={e => onChange ? onChange(e.target.value) : handleField(key, e.target.value)}
            required={required}
            disabled={disabled || isReadOnly}
            style={{ flex: 1 }}
          />
          {suffix}
        </div>
        {fieldErrors[key] && <div style={{ color: 'var(--color-red)', fontSize: 12, marginTop: 2 }}>{fieldErrors[key]}</div>}
      </div>
    )
  }

  function renderSelect(key, label, options) {
    return (
      <div className="ios-form-row" key={key}>
        <label>{label}</label>
        <select value={formData[key] || ''} onChange={e => handleField(key, e.target.value)} disabled={isReadOnly}>
          <option value="">Selecione</option>
          {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>
    )
  }

  // `icone` existe para a secao do Veiculo desenhar o que esta SELECIONADO
  // (tipo e cor): trocar o tipo la embaixo muda o desenho aqui em cima, e e
  // assim que se ve que o cadastro ficou certo sem sair da tela. Mesmo
  // tratamento da secao "Veiculo e plano" do funil.
  function renderSectionTitle(title, icone) {
    // Cabeçalho da seção ACIMA do contêiner (como no perfil Visualizar), para a
    // delimitação de seção ficar visível e os boxes não colarem um no outro.
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, padding: '0 2px' }}>
        <span style={{ color: 'var(--color-blue)', display: 'flex' }}>{icone || iconeDeSecao(title, 15)}</span>
        <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: 0.4, textTransform: 'uppercase', color: 'var(--color-text-secondary)' }}>{title}</span>
      </div>
    )
  }

  // ─── Filtros ───

  function applyFilter(filter) {
    setActiveFilter(filter)
    crud.setPage(1)
    // Os seletores de valor sobrevivem a troca de cartao: quem esta vendo os
    // clientes no boleto e clica em Inadimplentes quer os inadimplentes NO
    // boleto, e nao a lista inteira de volta.
    const mantidos = {}
    for (const f of FILTROS_DE_VALOR) {
      // `status` fica de fora: e o proprio valor que o cartao esta definindo.
      // Mantido junto, o status anterior voltaria por cima da escolha nova e
      // clicar em "Ativos" nao mudaria nada.
      if (f.key === 'status') continue
      if (crud.filters?.[f.key]) mantidos[f.key] = crud.filters[f.key]
    }
    if (filter === 'todos') {
      crud.setFilters({ ...mantidos })
    } else if (filter === 'ficticios') {
      crud.setFilters({ ...mantidos, tipo_cadastro: 'ficticio' })
    } else {
      crud.setFilters({ ...mantidos, status: filter })
    }
  }

  // ─── RENDER ───

  return (
    <div>
      {/* Header */}
      <PageHeader
        title="Clientes"
        icon="🤝"
        color="green"
        right={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <button className="ios-btn ios-btn-primary" onClick={openCreate}>+ Novo</button>
          </div>
        }
      />

      {/* ─── A BARRA DE PESQUISA ───────────────────────────────────────
          A MESMA da Agenda e de Ordens de Serviço (pedido do dono em
          08/10/2026, a terceira tela da sequência): mesmo desenho, mesma linha
          dizendo onde ela procura, e o mesmo motor no servidor
          (`core/termo-de-busca.ts`).

          O campo era um "Buscar..." sem dizer o que fazia — e procurava em
          seis colunas, nenhuma delas a PLACA. "Quem é o dono da ABC1D23?" é
          das perguntas mais comuns do atendimento, e a resposta estava a um
          JOIN de distância. Dizer onde a busca procura é metade do uso: sem a
          linha de baixo, ninguém tenta a placa, porque nada na tela promete
          que ela funciona. */}
      <div className="ios-card" style={{ padding: 12, marginBottom: 12 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontSize: 16, lineHeight: 1 }} aria-hidden="true">🔍</span>
          <input
            className="ios-input"
            type="search"
            value={textoDaBusca}
            onChange={(e) => { setTextoDaBusca(e.target.value); handleSearch(e.target.value) }}
            aria-label="Procurar cliente"
            placeholder="Procurar: nome, CPF/CNPJ, placa, telefone, e-mail, cidade..."
            style={{ flex: '1 1 240px', minWidth: 0 }}
          />
          {!!textoDaBusca && (
            <button className="ios-btn ios-btn-secondary ios-btn-sm"
              onClick={() => { setTextoDaBusca(''); handleSearch('') }}>
              Limpar
            </button>
          )}
        </div>
        <div style={{ fontSize: 11, color: 'var(--color-text-secondary)', marginTop: 8, lineHeight: 1.5 }}>
          Procura por nome e nome fantasia, CPF/CNPJ, telefone, WhatsApp, e-mail, endereço,
          bairro, cidade, usuário da plataforma e também pela <strong>placa ou modelo</strong> de
          qualquer veículo do cliente. Documento e telefone valem com ou sem máscara.
        </div>
      </div>

      {/* Cards com contadores por status */}
      <StatusFilterCards
        filters={[
          { key: 'todos', label: 'Todos', color: '#007AFF' },
          ...ESTADOS_DO_CLIENTE,
        ]}
        active={activeFilter}
        counts={crud.meta?.counts}
        onChange={applyFilter}
      />

      <FacetFilters
        filters={FILTROS_DE_VALOR}
        options={opcoesDosFiltros}
        values={crud.filters}
        onChange={aplicarFacet}
        loading={facetsLoading}
      />

      {/* Table */}
      {crud.loading ? (
        <div className="ios-loading"><div className="ios-spinner" /></div>
      ) : crud.items.length === 0 ? (
        <div className="ios-card">
          <div className="ios-empty">
            <div style={{ fontSize: 46, marginBottom: 10, lineHeight: 1 }}>🤝</div>
            {/* "Nenhum cliente ainda — comece em + Novo" era a resposta para
                QUALQUER lista vazia, inclusive depois de procurar um nome.
                Numa empresa com centenas de clientes, a tela convidava a
                cadastrar o primeiro: dizer o errado com confianca e pior que
                nao dizer. Com busca ou filtro ligado, o vazio e DELES. */}
            <div className="ios-empty-title">
              {crud.search ? 'Nada encontrado' : 'Nenhum cliente ainda'}
            </div>
            <div className="ios-empty-text">
              {crud.search ? (
                /* A segunda frase nao e detalhe: medido em producao em
                   08/10/2026, a placa RTS4F21 devolvia "Nada encontrado"
                   porque o DONO dela esta com status "excluido", e a listagem
                   padrao esconde excluido (ver `montarWhere` no servico).
                   A busca estava certa e a tela dizia a coisa que leva a
                   conclusao errada — "esse cliente nao existe" — para alguem
                   com a placa na mao. O caminho existe: o cartao Excluidos. */
                <>Nenhum cliente casa com “{crud.search}”. A busca olha nome, CPF/CNPJ,
                {' '}telefone, e-mail, endereço, cidade e a placa dos veículos.
                <br />
                Cliente <strong>excluído</strong> não aparece aqui — se ele foi excluído,
                {' '}procure pelo cartão <strong>Excluídos</strong> acima.</>
              ) : (
                <>O cliente é o dono do veículo — é dele que saem o contrato, a fatura e a
                {' '}ordem de instalação. Comece em <strong>+ Novo</strong>.</>
              )}
            </div>
          </div>
        </div>
      ) : (
        // GRADE de cartões, não mais uma faixa de largura cheia por cliente.
        // A tabela de 10 colunas já tinha virado cartão (ela obrigava rolagem
        // lateral atrás de Forma/Periodicidade e mostrava tudo com o mesmo
        // peso); o que faltava era parar de gastar 1.250px de linha com uns
        // 600 de texto. Em grade cabem três por faixa e a lista de 59 encolhe
        // à terça parte — o mesmo desenho de Indicações e do Funil.
        //
        // Os espaçadores da janela virtual ficam FORA da grade: dentro, cada um
        // viraria uma célula e abriria um buraco no meio dos cartões. Quem
        // carrega os `[data-linha]` é a grade, e a janela conta quantos dividem
        // a faixa (`porLinha`) — ver useJanelaVirtual.
        <div ref={refCorpo}>
          {janela.alturaAcima > 0 && <div aria-hidden="true" style={{ height: janela.alturaAcima }} />}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(330px, 1fr))', gap: 12 }}>
            {crud.items.slice(janela.inicio, janela.fim).map((item, i) => {
              const cor = corDoStatus(item.status)
              const nome = item.nome || item.razao_social || 'Sem nome'
              const copiavel = (valor, rotulo) => (
                <span
                  onClick={(e) => { e.stopPropagation(); copyToClipboard(valor, setToastMsg) }}
                  title={valor ? 'Clique para copiar' : ''}
                  style={{ cursor: valor ? 'pointer' : 'default' }}
                >{valor || rotulo}</span>
              )
              const cobranca = [ROTULO_FORMA[item.forma_pagamento] || item.forma_pagamento, ROTULO_PERIODICIDADE[item.periodicidade] || item.periodicidade].filter(Boolean).join(' · ')
              const local = [item.cidade, item.estado].filter(Boolean).join(' / ')
              return (
                <div key={janela.chaveDoSlot(janela.inicio + i)} data-linha>
                  {/* O CARTÃO PADRÃO do sistema, o mesmo de Ordens de Serviço
                      (pedido do dono em 09/10/2026, em cima dos dois prints):
                      borda esquerda na cor do estado, título + selo na primeira
                      linha, os atributos curtos como CHIPS coloridos, os longos
                      como "Rótulo: valor", e as ações no pé em botões PADRÃO
                      (`ios-btn-sm`) centralizados.

                      O que saiu daqui: o avatar de 40px (o cartão padrão não
                      tem avatar — a figura pessoa/empresa continua, inline e em
                      18px, que é o que de fato distinguia um cartão do outro) e
                      a fileira de quatro botões quadrados pintados de azul,
                      laranja, verde e vermelho, que era o único lugar do painel
                      com botão de cor cheia. */}
                  <div className="ios-card" style={{
                    padding: 14, paddingLeft: 16, borderLeft: `4px solid ${cor}`,
                    // ALTURA IGUAL para todos: as três linhas de atributo são
                    // RESERVADAS mesmo vazias, e as ações ficam no pé com
                    // `marginTop: auto`. Sem isso, cliente sem e-mail ou sem
                    // cobrança gerava cartão mais curto e a faixa saía
                    // escalonada — e a janela virtual, que mede UM cartão para
                    // dimensionar os espaçadores, passaria a chutar.
                    height: ALTURA_DO_CARTAO, boxSizing: 'border-box',
                    display: 'flex', flexDirection: 'column', gap: 6, overflow: 'hidden',
                  }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, minWidth: 0 }}>
                        {/* A FIGURA do cliente: prédio para empresa, pessoa para
                            pessoa física (`utils/pessoaOuEmpresa.js`). Era a
                            primeira letra do nome, e a letra nao distinguia
                            nada: numa lista com CARLA, CAIO, CARLA RIBEIRO e
                            COMERCIO DE ALIMENTOS, quatro avatares seguidos eram
                            o mesmo "C". Perdeu o anel de 40px e ficou inline, do
                            tamanho do texto — o estado já é dito duas vezes ao
                            lado (borda e selo). */}
                        <span style={{ flexShrink: 0, color: cor, display: 'inline-flex' }}>
                          <IconeDoCliente cliente={item} tamanho={18} />
                        </span>
                        <span style={{
                          fontWeight: 700, fontSize: 15, cursor: 'pointer', minWidth: 0,
                          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                        }} title={nome}
                          onClick={(e) => { e.stopPropagation(); copyToClipboard(item.nome, setToastMsg) }}>{nome}</span>
                        {/* `flexShrink: 0`: "INADIMPLENTE" é o selo mais longo e,
                            apertado, quebrava dentro da própria pílula. Quem
                            encolhe é o nome, que corta com reticências. */}
                        <span style={{ flexShrink: 0, display: 'inline-flex' }}>{getStatusBadge(item.status)}</span>
                      </div>

                      {/* Atributos curtos como CHIPS: nome fantasia (azul),
                          documento (cinza), cobrança (verde). Quebram linha em
                          vez de serem cortados — esconder a forma de pagamento
                          para manter o cartão bonito seria esconder dinheiro. */}
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6, minWidth: 0 }}>
                        {item.nome_fantasia && (
                          <ChipInfo cor="var(--color-blue)" fundo="rgba(0,122,255,0.12)">
                            <span style={{
                              maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                            }} title={item.nome_fantasia}>🏢 {item.nome_fantasia}</span>
                          </ChipInfo>
                        )}
                        <ChipInfo>📄 {copiavel(item.cpf_cnpj, 'sem documento')}</ChipInfo>
                        {cobranca && (
                          <ChipInfo cor="var(--color-green)" fundo="rgba(52,199,89,0.14)">💳 {cobranca}</ChipInfo>
                        )}
                      </div>

                      {/* Cidade, telefone e e-mail em texto, uma linha cada — e
                          sempre as três, com "—" quando não há valor, para os
                          cartões terminarem na mesma altura. */}
                      <LinhaDoCartao rotulo="Cidade" valor={local} />
                      <LinhaDoCartao rotulo="Telefone" valor={item.whatsapp} aoCopiar={copiavel} />
                      <LinhaDoCartao rotulo="E-mail" valor={item.email} aoCopiar={copiavel} />
                    </div>

                    {/* `flexBasis: 'auto'` desfaz AQUI o `flex-basis: 100%` da
                        classe `.acoes-cartao`: o eixo principal do cartão em
                        grade é a COLUNA, então `flex-basis` passaria a valer
                        como ALTURA e a linha de botões esticaria até o pé.
                        `marginTop: auto` é o que cola as ações no pé; a classe
                        continua valendo pela centralização (regra de
                        02/10/2026). */}
                    <div className="acoes-cartao" style={{
                      display: 'flex', gap: 5, flexShrink: 0,
                      marginTop: 'auto', flexBasis: 'auto', justifyContent: 'center', alignItems: 'center',
                    }}>
                      <button className="ios-btn ios-btn-secondary ios-btn-sm"
                        title="Ver a ficha do cliente" onClick={() => openView(item)}>Ficha</button>
                      <button className="ios-btn ios-btn-secondary ios-btn-sm"
                        title="Editar o cadastro" onClick={() => openEdit(item)}>Editar</button>
                      <button className="ios-btn ios-btn-secondary ios-btn-sm"
                        title="Ver os veículos do cliente" onClick={() => openVehicles(item)}>Veículos</button>
                      {/* Excluir fica na PONTA, longe das três de leitura e
                          edição (pedido do dono em 07/10/2026): é a ação
                          irreversível, e a distância é o que reduz o clique
                          errado. Em vermelho pelo mesmo motivo — é o único
                          botão do cartão que não dá para desfazer. */}
                      {cuidaDoCadastro && (
                        <button className="ios-btn ios-btn-secondary ios-btn-sm"
                          style={{ color: 'var(--color-red)' }}
                          title="Excluir o cliente" onClick={() => openAction('delete', item)}>Excluir</button>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
          {janela.alturaAbaixo > 0 && <div aria-hidden="true" style={{ height: janela.alturaAbaixo }} />}
        </div>
      )}

      {/* Pagination */}
      {crud.meta && crud.meta.total > 0 && (
        <div className="ios-pagination">
          <span>{crud.meta.from}-{crud.meta.to} de {crud.meta.total}</span>
          <div className="ios-pagination-buttons">
            <PageSizeSelect value={crud.perPage} onChange={crud.setPerPage} />
            {crud.meta.last_page > 1 && (<>
              <button className="ios-pagination-btn" disabled={crud.meta.current_page <= 1} onClick={() => crud.setPage(crud.meta.current_page - 1)}>Anterior</button>
              <button className="ios-pagination-btn" disabled={crud.meta.current_page >= crud.meta.last_page} onClick={() => crud.setPage(crud.meta.current_page + 1)}>Próximo</button>
            </>)}
          </div>
        </div>
      )}

      {/* ════════════════ MAIN MODAL (Create / Edit / View / Ficticio) ════════════════ */}
      {showModal && (
        <div className="ios-modal-overlay">
          <div className="ios-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 640 }}>
            <div className="ios-modal-header">
              <button className="ios-btn ios-btn-plain" onClick={closeModal}>Fechar</button>
              <h2>
                {modalMode === 'view' ? 'Visualizar Cliente'
                  : modalMode === 'ficticio' ? 'Cadastro Ficticio'
                  : editing ? 'Editar Cliente' : 'Novo Cliente'}
              </h2>
              {modalMode === 'view' ? (
                <button className="ios-btn ios-btn-plain" onClick={() => openHistory(editing.id)}>Histórico</button>
              ) : (
                <div style={{ display: 'flex', gap: 8 }}>
                  {!editing && <button className="ios-btn ios-btn-plain" style={{ color: 'var(--color-red)' }} onClick={clearFormData} type="button">Limpar</button>}
                  <button className="ios-btn ios-btn-plain" style={{ fontWeight: 600 }} onClick={handleSave} disabled={saving}>
                    {saving ? '...' : 'Salvar'}
                  </button>
                </div>
              )}
            </div>
            <div className="ios-modal-body">
              {formError && (
                <div ref={faixaDaRecusa} style={{ padding: '10px 14px', marginBottom: 16, background: 'rgba(255,59,48,0.08)', borderRadius: 8, fontSize: 14, color: 'var(--color-red)' }}>
                  {formError}
                </div>
              )}

              {/* ── PERFIL DE LEITURA (view) ──
                  Antes, "Visualizar" abria o FORMULÁRIO inteiro com os campos
                  desabilitados — uma parede de inputs cinzas para só LER um
                  cadastro. Aqui os dados viram um perfil: seções com pares
                  rótulo/valor, campo vazio some, e o essencial (nome, status,
                  documento) sobe para o topo. */}
              {modalMode === 'view' ? (() => {
                const c = editing || {}
                const cor = corDoStatus(c.status)
                const linha = (label, valor, copiavel = false, icone = null) => valor ? (
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, padding: '8px 0', borderBottom: '0.5px solid var(--color-separator)' }}>
                    <span style={{ fontSize: 13, color: 'var(--color-text-secondary)', flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      {icone && <span aria-hidden="true">{icone}</span>}{label}
                    </span>
                    <span
                      style={{ fontSize: 14, fontWeight: 500, textAlign: 'right', cursor: copiavel ? 'pointer' : 'default', wordBreak: 'break-word' }}
                      title={copiavel ? 'Clique para copiar' : ''}
                      onClick={copiavel ? () => copyToClipboard(valor, setToastMsg) : undefined}
                    >{valor}</span>
                  </div>
                ) : null
                const secao = (titulo, filhos) => {
                  const validos = filhos.filter(Boolean)
                  return validos.length ? (
                    <div style={{ marginBottom: 18 }}>
                      {/* Cabeçalho com ÍCONE (telefone, pino, cartão...) — a
                          mesma linguagem do formulário. */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, padding: '0 2px' }}>
                        <span style={{ color: 'var(--color-blue)', display: 'flex' }}>{iconeDeSecao(titulo, 15)}</span>
                        <span style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.4, color: 'var(--color-text-secondary)' }}>{titulo}</span>
                      </div>
                      <div style={{ background: 'var(--color-surface-secondary)', borderRadius: 'var(--radius-md)', padding: '2px 12px' }}>{validos}</div>
                    </div>
                  ) : null
                }
                // Linha cujo valor é um CHIP colorido (para dar cor à info).
                const linhaChip = (label, chip) => chip ? (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, padding: '8px 0', borderBottom: '0.5px solid var(--color-separator)' }}>
                    <span style={{ fontSize: 13, color: 'var(--color-text-secondary)', flexShrink: 0 }}>{label}</span>
                    {chip}
                  </div>
                ) : null
                return (
                  <div>
                    {/* Cabeçalho do perfil */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 22 }}>
                      <div style={{
                        width: 52, height: 52, flexShrink: 0, borderRadius: 'var(--radius-full)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 20,
                        color: cor, background: 'var(--color-surface-tertiary)', border: `2px solid ${cor}`,
                      }}><IconeDoCliente cliente={c} tamanho={28} /></div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: 17 }}>{c.nome || 'Sem nome'}</div>
                        {c.nome_fantasia && <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>{c.nome_fantasia}</div>}
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
                          {getStatusBadge(c.status)}
                          {c.cpf_cnpj && <span style={{ fontSize: 13, color: 'var(--color-text-secondary)', cursor: 'pointer' }} title="Clique para copiar" onClick={() => copyToClipboard(c.cpf_cnpj, setToastMsg)}>{c.cpf_cnpj}</span>}
                        </div>
                      </div>
                    </div>

                    {secao('Contato', [
                      linha('WhatsApp', c.whatsapp, true),
                      linha('Telefone fixo', c.telefone_fixo, true),
                      linha('Telefone adicional', c.telefone, true),
                      linha('E-mail', c.email, true),
                      linha('Contato de emergência', c.contato_emergencia),
                      linha('Tel. emergência', c.telefone_emergencia, true),
                    ])}

                    {secao('Endereço', [
                      linha('Logradouro', [c.endereco, c.numero_endereco].filter(Boolean).join(', ')),
                      linha('Complemento', c.complemento),
                      linha('Bairro', c.bairro),
                      linha('Cidade / UF', [c.cidade, c.estado].filter(Boolean).join(' / '), true),
                      linha('CEP', c.cep, true),
                      linha('País', c.pais),
                    ])}

                    {secao('Cobrança', [
                      linhaChip('Forma de pagamento', (ROTULO_FORMA[c.forma_pagamento] || c.forma_pagamento)
                        ? <ChipInfo cor="var(--color-blue)" fundo="rgba(0,122,255,0.12)">{ROTULO_FORMA[c.forma_pagamento] || c.forma_pagamento}</ChipInfo> : null),
                      linhaChip('Periodicidade', (ROTULO_PERIODICIDADE[c.periodicidade] || c.periodicidade)
                        ? <ChipInfo cor="var(--color-purple)" fundo="rgba(175,82,222,0.14)">{ROTULO_PERIODICIDADE[c.periodicidade] || c.periodicidade}</ChipInfo> : null),
                      linhaChip('Valor mensal', c.valor_mensal
                        ? <ChipInfo cor="var(--color-green)" fundo="rgba(52,199,89,0.14)">R$ {Number(c.valor_mensal).toFixed(2)}</ChipInfo> : null),
                      linha('Desconto', c.desconto ? `${c.desconto}%` : null),
                      linha('Qtd. veículos', c.quant_veiculos),
                    ])}

                    {secao('Plataforma de rastreamento', [
                      linha('Usuário', c.usuario_plataforma, true),
                    ])}

                    {/* Atalhos: ver a frota e editar sem fechar/reabrir. */}
                    <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                      <button type="button" className="ios-btn ios-btn-secondary" style={{ flex: 1 }} onClick={() => { closeModal(); openVehicles(c) }}>Ver veículos</button>
                      <button type="button" className="ios-btn ios-btn-primary" style={{ flex: 1 }} onClick={() => openEdit(c)}>Editar</button>
                    </div>
                  </div>
                )
              })() : modalMode === 'ficticio' ? (
                <form onSubmit={handleSave}>
                  {renderSectionTitle('Cadastro Ficticio')}
                    <div className="ios-list" style={{ background: 'var(--color-surface-secondary)', marginBottom: 18 }}>
                    {renderInput('nome', 'Nome / Razao Social', { required: true })}
                    {renderInput('email', 'Email', {
                      type: 'email',
                      placeholder: 'email@exemplo.com',
                      onChange: v => handleEmailChange('email', v),
                    })}
                    {renderInput('usuario_plataforma', 'Usuário da Plataforma de Rastreamento', { placeholder: 'usuário@email.com ou login' })}
                  </div>
                </form>
              ) : (
                /* ── FULL FORM (Create / Edit / View) ── */
                <form onSubmit={handleSave}>
                  {/* Identificacao */}
                  {renderSectionTitle('Identificacao')}
                    <div className="ios-list" style={{ background: 'var(--color-surface-secondary)', marginBottom: 18 }}>
                    {renderInput('cpf_cnpj', 'CPF/CNPJ', {
                      placeholder: '000.000.000-00 ou 00.000.000/0001-00',
                      onChange: handleCpfCnpj,
                      suffix: loadingCnpj && <div className="ios-spinner" style={{ width: 18, height: 18 }} />,
                    })}
                    {renderInput('nome', 'Nome / Razao Social', { required: true })}
                    {(formData.cpf_cnpj || '').replace(/\D/g, '').length >= 14 &&
                      renderInput('nome_fantasia', 'Nome Fantasia', { placeholder: 'Nome fantasia da empresa' })
                    }
                    {renderInput('usuario_plataforma', 'Usuário da Plataforma de Rastreamento', { placeholder: 'usuário@email.com ou login' })}
                  </div>

                  {/* Contato */}
                  {renderSectionTitle('Contato')}
                    <div className="ios-list" style={{ background: 'var(--color-surface-secondary)', marginBottom: 18 }}>
                    {renderInput('whatsapp', 'WhatsApp', {
                      placeholder: '(00) 00000-0000',
                      onChange: v => handleField('whatsapp', formatPhone(v, 11)),
                    })}
                    {renderInput('telefone_fixo', 'Telefone Fixo', {
                      placeholder: '(00) 0000-0000',
                      onChange: v => handleField('telefone_fixo', formatPhone(v, 10)),
                    })}
                    {renderInput('telefone', 'Telefone Adicional', {
                      placeholder: '(00) 00000-0000',
                      onChange: v => handleField('telefone', formatPhone(v, 11)),
                    })}
                  </div>

                  {/* Emergencia */}
                  {renderSectionTitle('Contato de Emergência')}
                    <div className="ios-list" style={{ background: 'var(--color-surface-secondary)', marginBottom: 18 }}>
                    {renderInput('contato_emergencia', 'Nome do Contato', { placeholder: 'Nome do contato de emergência' })}
                    {renderInput('telefone_emergencia', 'Telefone Emergência', {
                      placeholder: '(00) 00000-0000',
                      onChange: v => handleField('telefone_emergencia', formatPhone(v, 11)),
                    })}
                  </div>

                  {/* Email */}
                  {renderSectionTitle('Email')}
                    <div className="ios-list" style={{ background: 'var(--color-surface-secondary)', marginBottom: 18 }}>
                    <div className="ios-form-row">
                      <label>Email Principal</label>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1 }}>
                        <input
                          type="email"
                          placeholder="email@exemplo.com"
                          value={formData.email || ''}
                          onChange={e => handleEmailChange('email', e.target.value)}
                          onBlur={() => handleEmailBlur('email')}
                          disabled={isReadOnly}
                          style={{ flex: 1 }}
                        />
                      </div>
                      {fieldErrors.email && <div style={{ color: 'var(--color-red)', fontSize: 12, marginTop: 2 }}>{fieldErrors.email}</div>}
                    </div>
                    <div className="ios-form-row">
                      <label>Email Secundario</label>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1 }}>
                        <input
                          type="email"
                          placeholder="email2@exemplo.com"
                          value={formData.email_secundario || ''}
                          onChange={e => handleEmailChange('email_secundario', e.target.value)}
                          disabled={isReadOnly}
                          style={{ flex: 1 }}
                        />
                      </div>
                      {fieldErrors.email_secundario && <div style={{ color: 'var(--color-red)', fontSize: 12, marginTop: 2 }}>{fieldErrors.email_secundario}</div>}
                    </div>
                  </div>

                  {/* Endereco */}
                  {renderSectionTitle('Endereco')}
                    <div className="ios-list" style={{ background: 'var(--color-surface-secondary)', marginBottom: 18 }}>
                    {renderInput('cep', 'CEP', {
                      placeholder: '00000-000',
                      onChange: v => {
                        handleField('cep', mascaraDeCep(v))
                        if (digitosDoCep(v).length === 8) lookupCep(v)
                      },
                      suffix: loadingCep && <div className="ios-spinner" style={{ width: 18, height: 18 }} />,
                    })}
                    {renderInput('endereco', 'Logradouro', { placeholder: 'Rua, Avenida...' })}
                    {renderInput('numero_endereco', 'Numero', { placeholder: 'Número' })}
                    {renderInput('complemento', 'Complemento', { placeholder: 'Apto, Sala...' })}
                    {renderInput('bairro', 'Bairro')}
                    {renderInput('cidade', 'Cidade')}
                    {renderInput('estado', 'UF', { placeholder: 'UF' })}
                    {renderInput('pais', 'Pais', { placeholder: 'BRASIL' })}
                  </div>

                  {/* Financeiro */}
                  {renderSectionTitle('Financeiro')}
                    <div className="ios-list" style={{ background: 'var(--color-surface-secondary)', marginBottom: 18 }}>
                    {renderSelect('forma_pagamento', 'Forma Pagamento', [
                      { value: 'boleto', label: 'Boleto' },
                      { value: 'pix', label: 'PIX' },
                      { value: 'cartao', label: 'Cartao' },
                      { value: 'dinheiro', label: 'Dinheiro' },
                      { value: 'cortesia', label: 'Cortesia' },
                      { value: 'em_teste', label: 'Em Teste' },
                    ])}
                    {renderSelect('periodicidade', 'Periodicidade', [
                      { value: 'mensal', label: 'Mensal' },
                      { value: 'bimestral', label: 'Bimestral' },
                      { value: 'trimestral', label: 'Trimestral' },
                      { value: 'semestral', label: 'Semestral' },
                      { value: 'anual', label: 'Anual' },
                    ])}
                    {renderInput('desconto', 'Desconto (%)', { type: 'number', placeholder: '0.00' })}
                    {editing && parseInt(formData.quant_veiculos) > 0 && (
                      <>
                        {renderInput('valor_mensal', 'Valor Mensal', { type: 'number', placeholder: '0.00' })}
                        {renderInput('quant_veiculos', 'Qtd Veículos', { type: 'number', placeholder: '0', disabled: true })}
                      </>
                    )}
                  </div>

                  {/* ── VEICULO: contato primeiro, veiculo depois ──
                      A ordem e a mesma do Novo Lead, e nao e estetica: quem
                      atende anota os dados da pessoa enquanto fala e pergunta
                      o carro no fim. Mesmos campos e mesma consulta de placa,
                      de proposito — quem ja preencheu um lead reconhece.

                      So no CADASTRO: cliente que ja existe acrescenta placa
                      pela tela de Veiculos, que trata tambem plano, status e
                      montagem. Repetir isso aqui criaria um segundo lugar de
                      cadastrar a mesma coisa, e dois lugares divergem sempre. */}
                  {modalMode === 'create' && (
                    <>
                      {renderSectionTitle('Veículo', <IconeDoVeiculo veiculo={formData.veiculo} tamanho={15} />)}
                      <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', margin: '-2px 2px 8px', lineHeight: 1.45 }}>
                        Opcional. Informando a placa, o veículo já nasce cadastrado e vinculado
                        a este cliente — sem passar pela tela de Veículos.
                      </div>
                      <div className="ios-list" style={{ background: 'var(--color-surface-secondary)', marginBottom: 18 }}>
                        {/* PLACA + CONSULTAR no TOPO da secao, e nao no fim: e o
                            primeiro dado que se tem do veiculo, e o botao
                            preenche tudo o que vem abaixo dele. */}
                        <div className="ios-form-row">
                          <label>Placa</label>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 0 }}>
                            <input
                              type="text"
                              placeholder="ABC1D23"
                              value={formData.veiculo?.placa || ''}
                              onChange={e => mudarPlaca(e.target.value)}
                              maxLength={TAMANHO_DA_PLACA}
                              style={{ flex: 1, minWidth: 0, textTransform: 'uppercase', fontWeight: 600 }}
                            />
                            <button
                              type="button"
                              className="ios-btn ios-btn-primary ios-btn-sm"
                              onClick={consultarPlaca}
                              disabled={consultandoPlaca || placaDigitada.length !== TAMANHO_DA_PLACA}
                              title="Busca marca, modelo, ano, tipo e cor pela placa"
                              style={{ whiteSpace: 'nowrap', flex: '0 0 auto' }}
                            >
                              {consultandoPlaca ? 'Consultando…' : 'Consultar'}
                            </button>
                          </div>
                          {fieldErrors.veiculo_placa && (
                            <div style={{ color: 'var(--color-red)', fontSize: 12, marginTop: 2 }}>{fieldErrors.veiculo_placa}</div>
                          )}
                        </div>

                        {/* O resultado fica COLADO no botao, dentro da secao: o
                            aviso de erro do formulario e desenhado no topo do
                            modal, e quem clicou aqui embaixo nao veria resposta
                            nenhuma (a tela de Leads aprendeu isso primeiro). */}
                        {consultaDaPlaca && (
                          <div style={{
                            padding: '8px 14px', fontSize: 12.5, lineHeight: 1.35,
                            color: consultaDaPlaca.ok ? 'var(--color-green)' : 'var(--color-red)',
                            background: consultaDaPlaca.ok ? 'rgba(52,199,89,0.10)' : 'rgba(255,59,48,0.10)',
                          }}>
                            {consultaDaPlaca.texto}
                          </div>
                        )}

                        {/* Os demais campos so aparecem depois da placa completa:
                            sem ela nenhum deles e gravado, e um bloco de oito
                            campos inertes ocuparia a tela de quem nao vai
                            cadastrar veiculo nenhum. */}
                        {placaDigitada.length === TAMANHO_DA_PLACA && (
                          <>
                            {/* SUGESTAO, e nao lista fechada: nao existe catalogo
                                de modelos no RASTOR, e nenhuma lista cobriria o
                                que entra na frota todo ano. */}
                            <div className="ios-form-row">
                              <label>Marca</label>
                              <input type="text" list="marcas-do-cliente" placeholder="—"
                                value={formData.veiculo?.marca || ''}
                                onChange={e => handleVeiculo('marca', e.target.value)}
                                style={{ flex: 1, textTransform: 'uppercase' }} />
                              <datalist id="marcas-do-cliente">
                                {marcasSugeridas.map((m) => <option key={m} value={m} />)}
                              </datalist>
                            </div>
                            <div className="ios-form-row">
                              <label>Modelo</label>
                              <input type="text" list="modelos-do-cliente" placeholder="—"
                                value={formData.veiculo?.modelo || ''}
                                onChange={e => mudarModelo(e.target.value)}
                                style={{ flex: 1, textTransform: 'uppercase' }} />
                              <datalist id="modelos-do-cliente">
                                {modelosSugeridos.map((m) => <option key={m} value={m} />)}
                              </datalist>
                            </div>
                            {/* Tipo e cor sao o que o icone desenha — no cabecalho
                                desta secao, na ficha e na tela de Veiculos. Lista
                                fechada porque o cadastro e NOVO: aqui nao ha
                                grafia antiga para preservar, e texto livre
                                reintroduziria "MOTOCICLETA", que o desenho
                                rejeita e desenha como carro. */}
                            <div className="ios-form-row">
                              <label>Tipo</label>
                              <select value={formData.veiculo?.tipo_veiculo || ''}
                                onChange={e => handleVeiculo('tipo_veiculo', e.target.value)}>
                                <option value="">Não informado</option>
                                {TIPOS_CONHECIDOS.map((t) => <option key={t} value={t}>{ROTULO_DO_TIPO[t]}</option>)}
                              </select>
                            </div>
                            <div className="ios-form-row">
                              <label>Cor</label>
                              <span style={{ display: 'flex', flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 8, minWidth: 0 }}>
                                {/* A pastilha da cor escolhida: o nome sozinho
                                    obriga a imaginar o tom. */}
                                <i style={{
                                  width: 15, height: 15, borderRadius: '50%', flexShrink: 0,
                                  background: corDoVeiculo(formData.veiculo) || 'transparent',
                                  border: corDoVeiculo(formData.veiculo) ? '1px solid rgba(128,128,128,0.45)' : '1px dashed rgba(128,128,128,0.45)',
                                }} />
                                <select style={{ flex: '0 1 auto' }} value={formData.veiculo?.cor || ''}
                                  onChange={e => handleVeiculo('cor', e.target.value)}>
                                  <option value="">Não informada</option>
                                  {CORES_CONHECIDAS.map((c) => (
                                    <option key={c} value={c.toUpperCase()}>{c.charAt(0).toUpperCase() + c.slice(1)}</option>
                                  ))}
                                </select>
                              </span>
                            </div>
                            {/* Os DOIS anos tem campo, como na ficha de Veiculos.
                                A consulta devolve os dois e gravar num campo
                                invisivel e a forma mais silenciosa de perder
                                dado que a empresa PAGOU para obter. */}
                            <div className="ios-form-row">
                              <label>Ano Fab.</label>
                              <input type="text" inputMode="numeric" placeholder="—" maxLength={4}
                                value={formData.veiculo?.ano_fabricacao || ''}
                                onChange={e => handleVeiculo('ano_fabricacao', e.target.value.replace(/\D/g, ''))}
                                style={{ flex: 1 }} />
                            </div>
                            <div className="ios-form-row">
                              <label>Ano Modelo</label>
                              <input type="text" inputMode="numeric" placeholder="—" maxLength={4}
                                value={formData.veiculo?.ano_modelo || ''}
                                onChange={e => handleVeiculo('ano_modelo', e.target.value.replace(/\D/g, ''))}
                                style={{ flex: 1 }} />
                            </div>
                            <div className="ios-form-row">
                              <label>Chassi</label>
                              <input type="text" placeholder="—" value={formData.veiculo?.chassi || ''}
                                onChange={e => handleVeiculo('chassi', e.target.value)}
                                style={{ flex: 1, textTransform: 'uppercase' }} />
                            </div>
                          </>
                        )}
                      </div>
                    </>
                  )}

                  {/* Status (somente editar) */}
                  {editing && modalMode === 'edit' && (
                    <>
                    {renderSectionTitle('Status')}
                      <div className="ios-list" style={{ background: 'var(--color-surface-secondary)', marginBottom: 18 }}>
                      <div className="ios-form-row">
                        <label>Status</label>
                        <select
                          value={formData.status || 'ativo'}
                          disabled={!cuidaDoCadastro}
                          onChange={e => {
                            const novoStatus = e.target.value
                            const statusAtual = formData.status || 'ativo'
                            // Se esta mudando para inativo/cancelado/inadimplente/suspenso, pede motivo
                            if (novoStatus !== 'ativo' && novoStatus !== statusAtual) {
                              setActionType(novoStatus === 'inativo' ? 'inactivate' : 'inactivate')
                              setActionItem({ ...editing, _novoStatus: novoStatus })
                              setMotivoTipo('')
                              setMotivoDetalhe('')
                              setShowActionModal(true)
                            } else {
                              setFormData(prev => ({ ...prev, status: novoStatus }))
                            }
                          }}
                        >
                          <option value="ativo">ATIVO</option>
                          <option value="inativo">INATIVO</option>
                          <option value="suspenso">SUSPENSO</option>
                          <option value="cancelado">CANCELADO</option>
                          <option value="inadimplente">INADIMPLENTE</option>
                        </select>
                      </div>
                    </div>
                    </>
                  )}
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ════════════════ ACTION MODAL (Inactivate / Delete / Reactivate) ════════════════ */}
      {showActionModal && (
        <div className="ios-modal-overlay">
          <div className="ios-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 440 }}>
            <div className="ios-modal-header">
              <button className="ios-btn ios-btn-plain" onClick={() => setShowActionModal(false)}>Fechar</button>
              <h2>
                {actionType === 'inactivate'
                  ? `Alterar Status - ${(actionItem?._novoStatus || 'inativo').toUpperCase()}`
                  : actionType === 'delete' ? 'Excluir Cliente'
                  : 'Reativar Cliente'}
              </h2>
              <div style={{ width: 44 }} />
            </div>
            <div className="ios-modal-body">
              <div style={{ marginBottom: 16, fontSize: 14, color: 'var(--color-text-secondary)' }}>
                {actionType === 'reactivate' ? (
                  <span>Deseja reativar o cliente <strong>{actionItem?.nome}</strong>?</span>
                ) : (
                  <span>
                    {actionType === 'inactivate'
                      ? `Alterar status de "${actionItem?.nome}" para ${(actionItem?._novoStatus || 'inativo').toUpperCase()}?`
                      : <>Excluir permanentemente o cliente <strong>{actionItem?.nome}</strong>?</>}
                    {actionType === 'delete' && <><br /><span style={{ color: 'var(--color-red)', fontWeight: 600 }}>Esta ação não pode ser desfeita.</span></>}
                  </span>
                )}
              </div>

              {(actionType === 'inactivate' || actionType === 'delete') && (
                <>
                  <div style={{ marginBottom: 12 }}>
                    <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-text-secondary)', display: 'block', marginBottom: 8 }}>Motivo *</label>
                    {MOTIVO_OPTIONS.map(opt => (
                      <label key={opt.value} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', cursor: 'pointer', fontSize: 14 }}>
                        <input
                          type="radio"
                          name="motivo_tipo"
                          value={opt.value}
                          checked={motivoTipo === opt.value}
                          onChange={() => setMotivoTipo(opt.value)}
                        />
                        {opt.label}
                      </label>
                    ))}
                  </div>
                  {motivoTipo === 'outros' && (
                    <div style={{ marginBottom: 12 }}>
                      <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-text-secondary)', display: 'block', marginBottom: 4 }}>Detalhe</label>
                      <textarea
                        value={motivoDetalhe}
                        onChange={e => setMotivoDetalhe(caixaDoPainel(e.target.value))}
                        placeholder="Descreva o motivo..."
                        rows={3}
                        style={{ width: '100%', borderRadius: 8, border: '1px solid var(--color-separator)', padding: 10, fontSize: 14, resize: 'vertical' }}
                      />
                    </div>
                  )}
                </>
              )}

              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
                <button className="ios-btn ios-btn-secondary" onClick={() => setShowActionModal(false)}>Cancelar</button>
                {actionType === 'reactivate' ? (
                  <button className="ios-btn" style={{ background: 'var(--color-green)', color: '#fff' }} onClick={handleAction} disabled={actionSaving}>
                    {actionSaving ? '...' : 'Reativar'}
                  </button>
                ) : actionType === 'delete' ? (
                  <button className="ios-btn ios-btn-destructive" onClick={handleAction} disabled={actionSaving || !motivoTipo}>
                    {actionSaving ? '...' : 'Excluir'}
                  </button>
                ) : (
                  <button className="ios-btn" style={{ background: 'var(--color-orange)', color: '#fff' }} onClick={handleAction} disabled={actionSaving || !motivoTipo}>
                    {actionSaving ? '...' : `Confirmar ${(actionItem?._novoStatus || 'inativo').toUpperCase()}`}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════ VEHICLES MODAL ════════════════ */}
      {showVehiclesModal && (
        <div className="ios-modal-overlay">
          <div className="ios-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 600 }}>
            <div className="ios-modal-header">
              <button className="ios-btn ios-btn-plain" onClick={() => setShowVehiclesModal(false)}>Fechar</button>
              <h2>Veículos</h2>
              <span style={{ width: 44 }} />
            </div>
            {/* Faixa de resumo: de quem é a frota e quantos veículos. */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '12px 16px', borderBottom: '0.5px solid var(--color-separator)' }}>
              <div style={{ minWidth: 0, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {vehiclesClient?.nome}
              </div>
              {!vehiclesLoading && (
                <span className="ios-badge" style={{ flexShrink: 0, background: 'var(--color-surface-tertiary)', color: 'var(--color-text-secondary)' }}>
                  {vehiclesData.length} {vehiclesData.length === 1 ? 'veículo' : 'veículos'}
                </span>
              )}
            </div>
            <div className="ios-modal-body">
              {vehiclesLoading ? (
                <div className="ios-loading"><div className="ios-spinner" /></div>
              ) : vehiclesData.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '40px 20px', color: 'var(--color-text-secondary)' }}>
                  <div style={{ fontSize: 40, marginBottom: 8, opacity: 0.4 }}>🚗</div>
                  <div style={{ fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: 4 }}>Nenhum veículo vinculado</div>
                  <div style={{ fontSize: 13 }}>Este cliente ainda não tem veículos cadastrados.</div>
                </div>
              ) : (
                /* Cartões no lugar da tabela crua (Placa/Modelo/Marca/Cor/Status),
                   no mesmo padrão da tela de Veículos. */
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {vehiclesData.map((v, i) => {
                    const cor = corDoStatus(v.status)
                    const marcaModelo = [v.marca, v.modelo].filter(Boolean).join(' ')
                    const ano = [v.ano_fabricacao, v.ano_modelo].filter(a => /^\d{4}$/.test(String(a ?? ''))).join('/') || (/^\d{4}$/.test(String(v.ano ?? '')) ? String(v.ano) : '')
                    const swatch = swatchDeCor(v.cor)
                    return (
                      <div key={v.id || i} className="ios-card" style={{ padding: 12, paddingLeft: 14, display: 'flex', alignItems: 'center', gap: 12, borderLeft: `4px solid ${cor}` }}>
                        {/* O veiculo do cliente, desenhado: a forma diz o tipo e
                            o preenchimento e a cor do cadastro. Numa lista de
                            frota mista — carro, caminhao, moto — e o que separa
                            um item do outro antes de ler a placa. */}
                        <div style={{
                          width: 38, height: 38, flexShrink: 0, borderRadius: '50%',
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                          background: 'var(--color-surface-tertiary)', border: `2px solid ${cor}`,
                        }}>
                          <IconeDoVeiculo veiculo={v} tamanho={22} title={[v.tipo_veiculo || v.tipo, v.cor].filter(Boolean).join(' · ') || undefined} />
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <span style={{ fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.3, cursor: 'pointer' }} title="Clique para copiar" onClick={() => copyToClipboard(v.placa || v.nome_plataforma, setToastMsg)}>{v.placa || v.nome_plataforma || 'Sem placa'}</span>
                            {getStatusBadge(v.status)}
                          </div>
                          <div style={{ fontSize: 13, color: 'var(--color-text-primary)', fontWeight: 500, textTransform: 'uppercase', marginTop: 2 }}>
                            {marcaModelo || 'Modelo não informado'}
                          </div>
                          {/* Cada atributo vira um chip com cor própria: ano
                              (neutro), cor real (com pastilha), tipo (azul),
                              plataforma (roxo). Leitura visual, não linha cinza. */}
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 7 }}>
                            {ano && <ChipInfo>{ano}</ChipInfo>}
                            {v.cor && (
                              <ChipInfo>
                                <span style={{ width: 11, height: 11, borderRadius: '50%', flexShrink: 0, background: swatch || 'var(--color-text-tertiary)', border: '1px solid rgba(128,128,128,0.4)' }} />
                                {v.cor}
                              </ChipInfo>
                            )}
                            {v.tipo_veiculo && <ChipInfo cor="var(--color-blue)" fundo="rgba(0,122,255,0.12)">{v.tipo_veiculo}</ChipInfo>}
                            {v.nome_plataforma && v.placa && (
                              <ChipInfo cor="var(--color-purple)" fundo="rgba(175,82,222,0.14)">📡 {v.nome_plataforma}</ChipInfo>
                            )}
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ════════════════ HISTORY MODAL ════════════════ */}
      {showHistoryModal && (
        <div className="ios-modal-overlay">
          <div className="ios-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 600 }}>
            <div className="ios-modal-header">
              <button className="ios-btn ios-btn-plain" onClick={() => setShowHistoryModal(false)}>Fechar</button>
              <h2>Ficha do Cliente</h2>
              <span style={{ width: 44 }} />
            </div>
            <div className="ios-modal-body">
              {/* As abas trazem o numero junto: sem ele, so da para saber se ha
                  anotacao entrando na aba, e quem abre a ficha quer ver de
                  relance onde ha coisa. */}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
                {[
                  { chave: 'historico', rotulo: `Historico (${historyData.length})` },
                  { chave: 'notas', rotulo: `Anotacoes (${notas.length})` },
                  { chave: 'pagamentos', rotulo: `Pagamentos (${pagamentos.length})` },
                  { chave: 'chamados', rotulo: `Chamados (${chamados.length})` },
                ].map((a) => (
                  <button
                    key={a.chave}
                    className={fichaAba === a.chave ? 'ios-btn' : 'ios-btn ios-btn-secondary'}
                    onClick={() => setFichaAba(a.chave)}
                  >
                    {a.rotulo}
                  </button>
                ))}
              </div>

              {fichaErro && (
                <div style={{ color: 'var(--color-red)', fontWeight: 600, marginBottom: 12 }}>{fichaErro}</div>
              )}

              {historyLoading ? (
                <div className="ios-loading"><div className="ios-spinner" /></div>
              ) : fichaAba === 'historico' ? (
                historyData.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '32px 20px', color: 'var(--color-text-secondary)', fontSize: 13 }}>
                    Nenhuma mudança de status registrada.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {historyData.map((h, i) => (
                      <div key={h.id || i} className="ios-card" style={{ padding: '10px 12px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
                          {getStatusBadge(h.status_anterior)}
                          <span style={{ color: 'var(--color-text-tertiary)' }}>→</span>
                          {getStatusBadge(h.status_novo)}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                          {h.user_nome || 'sistema'} · {h.created_at ? new Date(h.created_at).toLocaleString('pt-BR') : '-'}
                        </div>
                        {h.motivo && <div style={{ fontSize: 13, marginTop: 4 }}>{h.motivo}</div>}
                      </div>
                    ))}
                  </div>
                )
              ) : fichaAba === 'notas' ? (
                <div>
                  <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
                    <input
                      value={novaNota}
                      onChange={(e) => setNovaNota(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') adicionarNota() }}
                      placeholder="Anotação interna sobre este cliente"
                      style={{ flex: 1, padding: '10px 12px', borderRadius: 10, border: '1px solid var(--color-separator)', fontSize: 14 }}
                    />
                    <button className="ios-btn" onClick={adicionarNota} disabled={salvandoNota || !novaNota.trim()}>
                      {salvandoNota ? 'Salvando...' : 'Adicionar'}
                    </button>
                  </div>
                  {notas.length === 0 ? (
                    <div className="ios-empty"><div className="ios-empty-title">Nenhuma anotação</div></div>
                  ) : (
                    <div className="ios-list" style={{ background: 'var(--color-surface-secondary)' }}>
                      {notas.map((n, i) => (
                        <div key={n.id || i} className="ios-list-item" style={{ padding: '10px 12px' }}>
                          <div style={{ fontSize: 14 }}>{n.nota}</div>
                          <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 3 }}>
                            {n.user_nome || 'sistema'} · {n.created_at ? new Date(n.created_at).toLocaleString('pt-BR') : '-'}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : fichaAba === 'pagamentos' ? (
                pagamentos.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '32px 20px', color: 'var(--color-text-secondary)', fontSize: 13 }}>
                    Nenhum pagamento registrado.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {pagamentos.map((pg, i) => (
                      <div key={pg.id || i} className="ios-card" style={{ padding: '12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                        <div>
                          <div style={{ fontWeight: 600, color: 'var(--color-green)' }}>
                            {Number(pg.valor ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                          </div>
                          <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                            {pg.meio_pagamento || pg.forma_pagamento || 'forma não informada'}
                            {pg.invoice_id ? ` · fatura #${pg.invoice_id}` : ''}
                          </div>
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', whiteSpace: 'nowrap' }}>
                          {pg.data_pagamento ? new Date(pg.data_pagamento).toLocaleString('pt-BR') : '-'}
                        </div>
                      </div>
                    ))}
                  </div>
                )
              ) : (
                chamados.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '32px 20px', color: 'var(--color-text-secondary)', fontSize: 13 }}>
                    Nenhum chamado aberto.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {chamados.map((t, i) => (
                      <div key={t.id || i} className="ios-card" style={{ padding: '12px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
                          <span style={{ fontWeight: 600 }}>{t.assunto || 'Sem assunto'}</span>
                          {getStatusBadge(t.status)}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                          {t.protocolo ? `Protocolo ${t.protocolo}` : ''}
                          {t.prioridade ? ` · Prioridade ${t.prioridade}` : ''}
                          {t.created_at ? ` · ${new Date(t.created_at).toLocaleString('pt-BR')}` : ''}
                        </div>
                      </div>
                    ))}
                  </div>
                )
              )}
            </div>
          </div>
        </div>
      )}

      <Toast message={toastMsg} />
    </div>
  )
}
