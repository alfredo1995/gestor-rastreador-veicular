import { useAuth } from '../contexts/AuthContext'
import { nivelDoEndpoint } from '../utils/permissoes'
import { useState, useEffect, useRef } from 'react'
import useCrud from '../hooks/useCrud'
import useJanelaVirtual from '../hooks/useJanelaVirtual'
import api, { carregarTodos } from '../services/api'
import { baixarCsv } from '../utils/planilha'
import { opcoesDeStatus } from '../utils/statusFilters'
import PageHeader from './PageHeader'
import StatusFilterCards from './StatusFilterCards'
import FacetFilters from './FacetFilters'
import PageSizeSelect from './PageSizeSelect'
import SeletorComBusca from './SeletorComBusca'
import {
  removeAccents,
  formatCpfCnpj,
  formatPhone,
  motivoDeTelefoneInvalido,
  telefoneMudou,
  copyToClipboard,
  MOTIVO_OPTIONS,
  dataBr,
  dataDoInstanteBr,
  caixaDoPainel,
  paraCampoDeData,
} from '../utils/formatting'
import { getStatusBadge, Toast } from '../utils/ui'
import { erroAoSalvar, rotulosDe } from '../utils/erroDeValidacao'

/**
 * Valor do item "criar" dentro do seletor.
 *
 * Precisa ser impossivel de colidir com dado real: se algum dia existisse um
 * modelo chamado assim, escolhe-lo abriria o modal em vez de seleciona-lo.
 */
const VALOR_CRIAR_OPCAO = '__criar_nova_opcao__'

/**
 * Cor da bolinha de status no cartão. Cada módulo tem seu vocabulário de
 * status, então o mapa é por PALAVRA-CHAVE, com fallback cinza: verde = bom
 * (ativo, pago, concluído), laranja = atenção (pendente, aberto, suspenso),
 * vermelho = ruim (cancelado, vencido, inadimplente), cinza = neutro/inativo.
 */
const COR_POR_STATUS = {
  ativo: '#34C759', ativa: '#34C759', pago: '#34C759', paga: '#34C759', concluido: '#34C759',
  concluida: '#34C759', aprovado: '#34C759', aprovada: '#34C759', entregue: '#34C759', enviado: '#34C759',
  pendente: '#FF9500', aberto: '#FF9500', aberta: '#FF9500', suspenso: '#FF9500', suspensa: '#FF9500',
  processando: '#FF9500', em_teste: '#FF9500', agendado: '#FF9500', agendada: '#FF9500',
  cancelado: '#FF3B30', cancelada: '#FF3B30', vencido: '#FF3B30', vencida: '#FF3B30',
  inadimplente: '#FF2D55', erro: '#FF3B30', falha: '#FF3B30', recusado: '#FF3B30',
  inativo: '#8E8E93', inativa: '#8E8E93', arquivado: '#8E8E93', fechado: '#8E8E93', fechada: '#8E8E93',
}
function corDeStatus(status) {
  if (!status) return '#8E8E93'
  return COR_POR_STATUS[String(status).toLowerCase()] || '#007AFF'
}

/**
 * Cores dos CHIPS de atributo no cartao (texto + fundo tenue), por TIPO de
 * informacao — a mesma linguagem visual das telas de Clientes e Veiculos, onde
 * o dono aprovou "cores para as respectivas informacoes". Uma coluna vira chip
 * declarando `chip: '<cor>'` na sua config; sem isso, continua sendo
 * "rotulo: valor" em texto, e as outras ~19 telas nao mudam.
 *
 * `chip` tambem aceita uma FUNCAO `(item) => '<cor>'`, para quando a cor diz
 * algo sobre o VALOR e nao sobre o tipo do campo: a prioridade do chamado e
 * vermelha quando urgente e verde quando baixa (pedido do dono em 02/10/2026).
 * Chip de cor fixa para um campo que tem escala e informacao jogada fora — a
 * tela de Chamados mostrava "urgente" e "baixa" com exatamente a mesma cor.
 */
const CHIP_CORES = {
  blue: { cor: 'var(--color-blue)', fundo: 'rgba(0,122,255,0.10)' },
  purple: { cor: 'var(--color-purple)', fundo: 'rgba(175,82,222,0.12)' },
  green: { cor: 'var(--color-green)', fundo: 'rgba(52,199,89,0.14)' },
  orange: { cor: 'var(--color-orange)', fundo: 'rgba(255,149,0,0.14)' },
  red: { cor: 'var(--color-red)', fundo: 'rgba(255,59,48,0.12)' },
  // O amarelo do sistema (#ffcc00) e ILEGIVEL como texto sobre fundo claro —
  // por isso a cor da letra sai de `--color-yellow-texto`, que e ambar no tema
  // claro e amarelo vivo no escuro. O fundo e o amarelo de sempre nos dois.
  yellow: { cor: 'var(--color-yellow-texto)', fundo: 'rgba(255,204,0,0.18)' },
  gray: { cor: 'var(--color-text-secondary)', fundo: 'var(--color-surface-tertiary)' },
}

/**
 * Caixa do texto digitado no mini-formulario de criar opcao.
 *
 * `alta` e o padrao do painel inteiro e existe para o catalogo nao ganhar
 * "Suntech", "SUNTECH" e "suntech" como tres coisas diferentes — foi assim
 * que o parque chegou a 22 grafias de modelo.
 *
 * `baixa` NAO e capricho: protocolo no catalogo e minusculo (`queclink`,
 * `gt06`, `watch`, vindos da plataforma). Gravar `GT06` a mao poria o mesmo
 * protocolo escrito de duas formas lado a lado na tela de Modelos.
 */
function aplicarCaixa(texto, caixa) {
  if (caixa === 'original') return texto
  if (caixa === 'baixa') return removeAccents(texto).toLowerCase()
  return caixaDoPainel(texto)
}

/**
 * `avisoDeExclusao(item)` deixa a pagina contar a verdade quando "excluir" nao
 * quer dizer apagar. Devolve `{ titulo, aviso }` ou nada, para manter o texto
 * padrao — que serve as 20 outras telas e nao muda.
 *
 * Existe porque em Modelos de Rastreador excluir uma linha do catalogo padrao
 * NAO apaga: ela e a mesma para todas as empresas, entao so sai da lista de
 * quem pediu. Dizer "permanentemente, nao pode ser desfeita" ali seria assustar
 * com uma coisa e fazer outra.
 */
/**
 * `grade`: os cartoes LADO A LADO, em vez de uma faixa de largura cheia por
 * registro. Opcional e por tela, porque e decisao de desenho e nao de dado:
 * numa faixa de 1.200px o conteudo de um chamado ocupa o terco da esquerda e
 * sobra meia tela de branco; num cartao de ~340px cabem tres por faixa e a
 * lista encolhe a terca parte — o mesmo desenho que Clientes, Indicacoes e o
 * Funil ja usam. As ~20 telas que nao passam a prop continuam como estao.
 *
 * `larguraDoCartao` e o minimo de cada coluna da grade: quem tem muito texto
 * por registro (assunto de chamado) pede mais largura que quem tem pouco.
 * Ele entra como `minmax(min(Npx, 100%), 1fr)`, e o `min()` NAO e enfeite: com
 * `minmax(360px, 1fr)` cru, a faixa deixa de encolher abaixo de 360px e a
 * PAGINA passa a rolar de lado num celular de 320px — a mesma correcao que as
 * telas do financeiro levaram em b6b7edd.
 */
/**
 * CHAVE ANINHADA: `'login.email'` escreve em `formData.login.email`.
 *
 * Serve ao padrao "ao cadastrar X, ja vincula o que nasce com ele" — o
 * vendedor que ja vem com login, a operadora que ja vem com APN, o rastreador
 * que ja vem com o chip. O backend recebe um OBJETO (`login`, `apn`, `chip`)
 * no mesmo corpo e grava as duas linhas na mesma transacao.
 *
 * Por que aninhado e nao achatado (`login_email`): o que viaja precisa ser um
 * objeto, senao o `z.object` do servidor DESCARTA a chave desconhecida em
 * silencio — 200, "salvo", e nenhum login criado. Foi assim que
 * `hora_agendada` passou meses sem conseguir ser gravado.
 */
function leiaCampo(form, chave) {
  if (!chave.includes('.')) return form[chave]
  const [pai, filho] = chave.split('.')
  return form[pai]?.[filho]
}

function escrevaCampo(form, chave, valor) {
  if (!chave.includes('.')) return { ...form, [chave]: valor }
  const [pai, filho] = chave.split('.')
  return { ...form, [pai]: { ...(form[pai] || {}), [filho]: valor } }
}

/**
 * Tira do corpo o bloco aninhado que ninguem preencheu.
 *
 * Sem isto, abrir o formulario e salvar sem tocar na secao mandaria
 * `login: { email: '', senha: '' }` — e o servidor teria de adivinhar que
 * objeto com campos vazios quer dizer "nao quero criar acesso". Quem decide
 * isso e a tela, que sabe o que a pessoa digitou.
 */
/**
 * Os campos que ESTAO na tela agora.
 *
 * `visivelSe(formData, editing)` existe para o bloco "o que nasce com este
 * cadastro": dar login a um vendedor so faz sentido enquanto ele nao tem um —
 * com conta ligada, trocar e-mail e senha e assunto da tela de Usuarios, que
 * registra historico e derruba as sessoes antigas.
 *
 * Quem nao esta na tela nao e conferido nem enviado: um `required` ou uma
 * regra de telefone num campo escondido travaria o Salvar por causa de algo
 * que ninguem pode preencher.
 */
function camposNaTela(formFields, formData, editing) {
  return (formFields || []).filter((f) => !f.visivelSe || f.visivelSe(formData, editing))
}

function semBlocosVazios(form) {
  const limpo = {}
  for (const [k, v] of Object.entries(form)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const preenchido = Object.values(v).some((x) => x !== '' && x != null)
      if (preenchido) limpo[k] = v
      continue
    }
    limpo[k] = v
  }
  return limpo
}

export default function CrudPage({ title, subtitle, pageIcon, pageColor, endpoint, columns, formFields, readOnly: readOnlyDaTela, statusFilters, extraFilters, facetFilters, facetsEndpoint, headerActions, avisoDeExclusao, rowActions, emptyIcon = '📭', grade = false, larguraDoCartao = 340, editarSoNaFicha = false, portaDeEdicao, corpoDoCartao, ordenacoes }) {
  /* A primeira ordenação declarada é a que a tela nasce usando — e ela vai
     ao servidor desde a primeira busca, senão o controle marcaria uma ordem
     que a lista não tem. */
  const crud = useCrud(endpoint, ordenacoes?.length ? { ordenar: ordenacoes[0].chave } : undefined)
  // "Somente visualização" (permissão por usuário, 26/09/2026): quem só VÊ
  // esta tela não recebe os botões de criar, editar e excluir. A API recusa
  // de qualquer jeito; esconder evita o clique que só daria erro.
  const { user: usuarioDaSessao } = useAuth()
  const readOnly = readOnlyDaTela || nivelDoEndpoint(usuarioDaSessao, endpoint) === 'ver'
  const refCorpo = useRef(null)
  const janela = useJanelaVirtual({ total: crud.items.length, refCorpo })
  // As linhas vazias precisam atravessar a tabela inteira, senao criam uma
  // coluna fantasma que desalinha o cabecalho.
  /**
   * Coluna de acoes: existe quando ha edicao OU quando o modulo declara acoes
   * proprias. Antes ela sumia inteira em `readOnly`, e por isso Geocercas —
   * que e read-only porque vem sincronizada da plataforma — nao tinha onde
   * pendurar o vinculo de veiculos, que e conceito do RASTOR e nao da
   * plataforma.
   */
  const temColunaDeAcoes = !readOnly || (rowActions ?? []).length > 0
  const [showModal, setShowModal] = useState(false)
  const [editing, setEditing] = useState(null)
  const [formData, setFormData] = useState({})
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  /**
   * Acoes por linha que o modulo declara (`rowActions`).
   *
   * ─── Por que isto existe ──────────────────────────────────────────
   * Em 25/08/2026 a guarda de contrato de rotas achou 36 rotas da API que
   * nenhuma tela chamava. Boa parte era do mesmo tipo: uma acao de UM registro
   * — dar baixa em conta a pagar, cancelar OS, responder chamado — num modulo
   * cujo CRUD ja tinha tela. Faltava so o botao, e sem lugar para ele cada
   * modulo teria de abandonar o `CrudPage` e virar pagina propria.
   *
   * `acaoEmCurso` guarda `chave:id`, e nao um booleano: com booleano, clicar
   * numa linha desabilitaria o botao de TODAS, e quem opera leria isso como
   * travamento da tela.
   */
  const [acaoEmCurso, setAcaoEmCurso] = useState(null)
  /** Erro de acao de linha. Separado de `formError`, que so aparece no modal. */
  const [acaoErro, setAcaoErro] = useState('')
  /** Resposta boa da acao (ex.: o calculo de multa e juros de uma fatura). */
  const [acaoAviso, setAcaoAviso] = useState('')

  /**
   * Acao que precisa de um texto antes de acontecer (`acao.pergunta`).
   *
   * Guarda a acao E o item, e nao so um booleano: sem o item, confirmar
   * dispararia contra o ultimo registro clicado, que nem sempre e o da linha
   * onde a pessoa clicou depois de rolar a lista.
   */
  const [perguntando, setPerguntando] = useState(null)
  const [textoDaPergunta, setTextoDaPergunta] = useState('')

  /**
   * Roda a acao e RECARREGA a lista.
   *
   * Recarregar e o ponto: quase toda acao muda o estado do proprio registro
   * (fatura vira paga, OS vira cancelada). Sem isto a linha continua mostrando
   * o estado velho, e quem operou clica de novo achando que nao funcionou.
   *
   * O erro vai para `acaoErro`, com faixa propria acima da tabela — acao que falha em
   * silencio e indistinguivel de acao que nao existe, e foi assim que 36 rotas
   * ficaram sem ninguem por meses.
   */
  /**
   * As acoes do modulo que aparecem NESTE item, de um lado do lapis.
   *
   * `antes = true` devolve as marcadas com `antesDoEditar` — a acao de LEITURA
   * que o modulo quer a esquerda, antes dos dois botoes que escrevem.
   */
  function acoesDaLinha(item, antes) {
    return (rowActions ?? []).filter(
      (a) => (!a.aparece || a.aparece(item)) && Boolean(a.antesDoEditar) === antes
    )
  }

  /**
   * Um botao de acao do modulo — o BOTAO PADRAO, o mesmo dos dois lados do
   * lapis e o mesmo do cartao de Ordens de Servico.
   *
   * ─── Por que deixou de ser quadradinho colorido ──────────────────────
   *
   * Ate 09/10/2026 cada acao era um quadrado de 32x32 pintado de uma cor
   * (`actionBtnStyle`) com um emoji dentro: ✏️ laranja, 🗑️ vermelho, 🔌
   * laranja, 💰 verde. Quatro deles lado a lado num cartao viravam um bloco de
   * icones sem palavra nenhuma, e cada tela escolhia uma cor por conta —
   * Clientes tinha azul/laranja/verde/vermelho, Indicacoes azul/roxo/verde/
   * cinza, e a CrudPage mais duas. Pedido do dono no mesmo dia, depois de ver
   * Clientes e Indicacoes no padrao: "aplicar esse padrao de botao em
   * veiculos, rastreadores e todos os botoes do rastor".
   *
   * Agora e `ios-btn-secondary` com a PALAVRA do que a acao faz. A cor que o
   * modulo declara (`a.cor`) so vale para a acao destrutiva: o vermelho e o
   * unico que ainda precisa saltar, porque e o unico que nao da para desfazer.
   */
  function botaoDaAcao(a, item) {
    const destrutiva = String(a.cor ?? '').includes('red') || String(a.cor ?? '').toUpperCase().includes('FF3B30')
    return (
      <button
        key={a.chave}
        className="crud-action-btn ios-btn ios-btn-secondary ios-btn-sm"
        onClick={() => iniciarAcaoDeLinha(a, item)}
        title={a.titulo}
        disabled={acaoEmCurso === `${a.chave}:${item.id}`}
        style={destrutiva ? { color: 'var(--color-red)' } : undefined}
      >
        {a.rotulo}
      </button>
    )
  }

  /** Abre a pergunta, quando a acao pede uma; senao executa direto. */
  function iniciarAcaoDeLinha(acao, item) {
    if (acao.pergunta) {
      setTextoDaPergunta('')
      setAcaoErro('')
      setPerguntando({ acao, item })
      return
    }
    executarAcaoDeLinha(acao, item)
  }

  async function executarAcaoDeLinha(acao, item, texto) {
    setAcaoErro('')
    setAcaoAviso('')
    setAcaoEmCurso(`${acao.chave}:${item.id}`)
    try {
      // A acao pode devolver um texto para mostrar (consulta), ou nada (efeito).
      const aviso = await acao.aoClicar(item, texto)
      if (typeof aviso === 'string' && aviso) setAcaoAviso(aviso)
      // `soLeitura` existe para a acao que apenas CONSULTA: recarregar a lista
      // ali seria uma consulta a mais sem nada ter mudado.
      if (!acao.soLeitura) await crud.fetchItems()
    } catch (err) {
      setAcaoErro(err.response?.data?.message || err.message || 'Não foi possível concluir a ação.')
    } finally {
      setAcaoEmCurso(null)
    }
  }

  /**
   * Criar, sem sair do formulario, a opcao que falta no seletor.
   *
   * Nasceu do cadastro de rastreador: o seletor de Modelo so oferece o que ja
   * esta no catalogo, e o aparelho novo na bancada normalmente ainda nao esta.
   * Quem cadastrava tinha de abandonar o formulario preenchido, ir em Modelos,
   * criar, e voltar para digitar tudo de novo.
   *
   * `campoCriando` guarda o CAMPO, e nao um booleano: e ele que diz quais
   * campos o mini-formulario mostra e o que fazer com o que for criado.
   */
  const [campoCriando, setCampoCriando] = useState(null)
  const [dadosNovaOpcao, setDadosNovaOpcao] = useState({})
  const [salvandoOpcao, setSalvandoOpcao] = useState(false)
  const [erroNovaOpcao, setErroNovaOpcao] = useState('')

  /**
   * Opcoes do seletor, garantindo que o VALOR ATUAL esteja entre elas.
   *
   * Sem isto, transformar um campo de texto livre em seletor apaga dado em
   * silencio: o registro antigo guarda um valor que o cadastro nao tem, o
   * `select` nao acha a `option` correspondente e mostra VAZIO, e quem abrir
   * para mexer noutro campo salva o vazio por cima.
   *
   * Nao e hipotese. Em 20/08/2026, 364 rastreadores tinham `tecnologia = 4G`
   * e o cadastro de Tecnologias so tinha "GSM M2M": o seletor ingenuo perderia
   * o valor de 366 aparelhos.
   *
   * O rotulo diz que esta fora do cadastro em vez de esconder — quem abrir o
   * registro fica sabendo, e pode cadastrar pelo "+" ali mesmo.
   */
  function opcoesDoCampo(field) {
    const base = field.endpoint ? (dynamicOptions[field.key] || []) : (field.options || [])
    const atual = leiaCampo(formData, field.key)
    if (!atual || base.some(o => String(o.value) === String(atual))) return base
    return [{ value: atual, label: `${atual} (fora do cadastro)` }, ...base]
  }

  function abrirCriacaoDeOpcao(field) {
    setCampoCriando(field)
    setErroNovaOpcao('')
    setDadosNovaOpcao({})
  }

  async function salvarNovaOpcao(e) {
    e?.preventDefault?.()
    const cfg = campoCriando?.criarOpcao
    if (!cfg) return

    const obrigatorio = (cfg.campos || []).find(c => c.required && !String(dadosNovaOpcao[c.key] || '').trim())
    if (obrigatorio) {
      setErroNovaOpcao(`Preencha ${obrigatorio.label}.`)
      return
    }

    setSalvandoOpcao(true)
    setErroNovaOpcao('')
    try {
      // Campo opcional em branco nao vai. Quem nunca digitou ja nao esta no
      // objeto; isto pega quem digitou e apagou, que enviaria "" e gravaria
      // string vazia onde o certo e nao ter valor nenhum.
      const preenchidos = Object.fromEntries(
        Object.entries(dadosNovaOpcao).filter(([, v]) => String(v ?? '').trim() !== '')
      )

      // `criar` devolve o VALOR que deve ficar escolhido. Quem sabe qual e o
      // valor e a tela que configurou o campo — aqui nao se supoe que seja o
      // `id`, porque em Rastreadores o seletor guarda o NOME do modelo.
      const valor = await cfg.criar(preenchidos)
      if (valor) handleField(campoCriando.key, valor)
      setCampoCriando(null)
      setDadosNovaOpcao({})
    } catch (err) {
      setErroNovaOpcao(
        err?.response?.data?.message || err?.message || 'Não foi possível criar.'
      )
    } finally {
      setSalvandoOpcao(false)
    }
  }
  const [dynamicOptions, setDynamicOptions] = useState({})
  const [toastMsg, setToastMsg] = useState('')
  const [exportando, setExportando] = useState(false)
  // Opcoes dos seletores de valor (fabricante, modelo...), com contagem.
  const [facetOptions, setFacetOptions] = useState({})
  const [facetsLoading, setFacetsLoading] = useState(false)
  /**
   * Muda quando uma acao de fora (sincronizar, importar) mexeu nos dados.
   *
   * Recarregar so a lista deixaria os seletores com as opcoes de antes: o
   * modelo recem-criado apareceria na tabela e nao na lista suspensa, que e
   * exatamente o tipo de divergencia que faz duvidar da tela.
   */
  const [versaoDosDados, setVersaoDosDados] = useState(0)

  // Action modal (Inactivate / Delete / Reactivate)
  const [showActionModal, setShowActionModal] = useState(false)
  const [actionType, setActionType] = useState('') // inactivate | delete | reactivate
  const [actionItem, setActionItem] = useState(null)
  const [actionSaving, setActionSaving] = useState(false)
  const [motivoTipo, setMotivoTipo] = useState('')
  const [motivoDetalhe, setMotivoDetalhe] = useState('')

  // Carrega opcoes dinamicas de endpoints para selects (roda apenas 1x na montagem)
  useEffect(() => {
    if (!formFields) return
    formFields.forEach(field => {
      if ((field.type === 'select' || field.type === 'multi-select' || field.type === 'busca') && field.endpoint) {
        const paraOpcoes = items => items.map(item => ({
          value: String(item[field.optionValue || 'id']),
          label: item[field.optionLabel || 'nome'],
          // O detalhe desempata homônimo: dois "JOÃO DA SILVA" numa lista são
          // indistinguíveis sem o CPF ao lado, e escolher o errado numa fatura
          // cobra a pessoa errada.
          detalhe: field.optionDetail ? item[field.optionDetail] : undefined,
        }))

        /*
          `busca` pagina; `select` não.

          O seletor com busca existe justamente para lista grande, e uma única
          página traria os 100 primeiros e esconderia o resto — o cliente 101
          simplesmente não apareceria, sem nada avisar. `carregarTodos` respeita
          o teto de 100 por página da API: pedir `per_page=500` devolve 422 e
          deixa o seletor VAZIO, defeito que já impediu vincular veículo a
          cliente uma vez.
        */
        const promessa = field.type === 'busca'
          ? carregarTodos(field.endpoint).then(paraOpcoes)
          : api.get(field.endpoint).then(({ data }) => paraOpcoes(data.data || data || []))

        promessa
          .then(opts => setDynamicOptions(prev => ({ ...prev, [field.key]: opts })))
          .catch(() => {})
      }
    })
  }, [])

  /**
   * As opcoes dos seletores acompanham o recorte atual: mudou status, busca ou
   * um dos proprios seletores, as contagens mudam junto. Trocar de PAGINA nao
   * refaz — o conjunto filtrado e o mesmo, so a fatia exibida muda.
   *
   * A dependencia e o booleano `temFacets`, e nao o array `facetFilters`:
   * array literal definido no corpo da pagina entra novo a cada render e
   * dispararia a busca em laco.
   */
  const temFacets = !!facetsEndpoint && !!facetFilters?.length
  const filtrosAtuaisKey = JSON.stringify(crud.filters || {})
  useEffect(() => {
    if (!temFacets) return
    let cancelado = false
    setFacetsLoading(true)
    const params = { ...JSON.parse(filtrosAtuaisKey) }
    if (crud.search) params.search = crud.search
    api.get(facetsEndpoint, { params })
      .then(({ data }) => { if (!cancelado) setFacetOptions(data.data || {}) })
      .catch(() => { if (!cancelado) setFacetOptions({}) })
      .finally(() => { if (!cancelado) setFacetsLoading(false) })
    return () => { cancelado = true }
  }, [temFacets, facetsEndpoint, filtrosAtuaisKey, crud.search, versaoDosDados])

  /** Refaz lista e seletores juntos. Passado a quem desenha acoes no topo. */
  async function recarregarTudo() {
    await crud.fetchItems()
    setVersaoDosDados((v) => v + 1)
  }

  function aplicarFacet(key, valor) {
    crud.setPage(1)
    const next = { ...crud.filters }
    if (valor) next[key] = valor
    else delete next[key]
    crud.setFilters(next)
  }

  /*
   * A FAIXA DA RECUSA, para ela nao ficar fora do campo de visao.
   *
   * O Salvar fica no cabecalho FIXO do modal e a faixa vermelha e desenhada no
   * topo do corpo — entao, num formulario mais alto que a tela, quem clica
   * rolado ate o fim nao ve resposta nenhuma: o modal nao fecha, nada muda, e
   * a leitura e que o botao nao funcionou. Clicar de novo repete a recusa.
   *
   * Entrou com as secoes "o que nasce com este cadastro" (login do vendedor,
   * APN da operadora, chip do rastreador), que sao justamente o que fez esses
   * formularios passarem da altura da tela.
   *
   * `scrollIntoView` na PROPRIA faixa, e nao `scrollTo(0)` num contorno: em
   * Clientes a primeira tentativa rolou `.ios-modal-body`, que nao e o
   * elemento que rola (quem rola e o `.ios-modal`), e o conserto ficou com
   * cara de pronto sem fazer nada. `scrollIntoView` sobe por todos os
   * ancestrais roladores sozinho.
   */
  const faixaDaRecusa = useRef(null)
  useEffect(() => {
    if (formError) faixaDaRecusa.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [formError])

  function openCreate() {
    setEditing(null)
    setFormData({})
    setFormError('')
    setShowModal(true)
  }

  /**
   * O QUE ESTA GRAVADO CRU ABRIA CRU NO FORMULARIO.
   *
   * Achado em 07/10/2026 no modal de Indicadores, num print do dono: o telefone
   * aparecia `44999770003` e o documento `52000003192`. Os dois campos declaram
   * mascara, e a mascara funcionava — so que `handleField` so e chamado quando
   * se DIGITA. Abrindo para editar outro campo, o valor vinha do banco e ia
   * direto para a tela sem passar por ela.
   *
   * O estrago nao e so feio: quem abre e salva reescreve o telefone cru por
   * cima, entao o cadastro nunca se corrige sozinho — e, pior, quem olha
   * conclui que a mascara da tela esta quebrada e passa a digitar os parenteses
   * a mao, criando uma terceira grafia do mesmo numero.
   *
   * Mascarar na ABERTURA conserta os dois lados: a tela mostra formatado e o
   * primeiro salvamento grava formatado.
   */
  function valoresComMascara(item) {
    const dados = { ...item }
    ;(formFields || []).forEach(f => {
      // Chave aninhada (`login.email`) nao existe no registro gravado: o bloco
      // so aparece no cadastro, e o que ele cria vive noutra tabela.
      if (f.key.includes('.')) return
      const v = dados[f.key]
      // So texto e numero: `null`, data e objeto nao tem mascara, e passar um
      // deles por `String()` gravaria a literal "null" no campo.
      if (v == null || v === '' || typeof v === 'object') return
      if (f.mask === 'cnpj' || f.mask === 'cpf_cnpj') dados[f.key] = formatCpfCnpj(v)
      else if (f.mask === 'phone') dados[f.key] = formatPhone(v, f.maxDigits || 11)
    })
    return dados
  }

  function openEdit(item) {
    setEditing(item)
    setFormData(valoresComMascara(item))
    setFormError('')
    setShowModal(true)
  }

  /**
   * A PORTA DE EDICAO para quem abriu uma ficha de leitura.
   *
   * Ate 08/10/2026 a unica porta de fora era o DOM: a ficha achava o botao do
   * cartao por `[data-editar="<id>"]` e o clicava. Funciona enquanto o lapis
   * ESTA na tela — e com `editarSoNaFicha` ele deixa de estar, entao aquele
   * caminho passaria a nao achar nada e a ficha teria um "Editar" que nao
   * abre coisa alguma.
   *
   * O ref e preenchido a cada render, sem lista de dependencias de proposito:
   * `openEdit` e recriada em todo render, e guardar a versao da primeira volta
   * faria o formulario abrir com o estado de entao. So escreve num ref — nao
   * ha `setState` aqui, que e o que tornaria isto uma cascata de renderizacao.
   */
  useEffect(() => {
    if (portaDeEdicao) portaDeEdicao.current = openEdit
  })

  async function handleSave(e) {
    if (e) e.preventDefault()

    /*
     * O NONO DIGITO, em todo campo com mascara de telefone.
     *
     * Celular sem o 9 na frente nao completa chamada e o `wa.me` diz que o
     * numero nao existe — e nada disso volta como erro para quem cadastrou.
     * Vale para as cinco telas que montam o formulario aqui (vendedor,
     * instalador, fornecedor, operadora, indicador), e nomeia o campo porque
     * uma delas tem mais de um telefone. Fixo de dez digitos passa: a regra
     * recusa so o que nenhum telefone do Brasil pode ser — ver
     * `motivoDeTelefoneInvalido` em `utils/formatting.js`.
     */
    const comTelefoneRuim = camposNaTela(formFields, formData, editing)
      .filter(f => f.mask === 'phone')
      // Só confere o que está MUDANDO: reenviar o número gravado não escreve
      // nada, e barrar isso travava a edição inteira do cadastro que já tinha
      // um telefone fora da regra. Ver `telefoneMudou` em `utils/formatting`.
      .filter(f => telefoneMudou(leiaCampo(formData, f.key), editing?.[f.key]))
      // Campo chamado `whatsapp` exige celular: fixo ali vira `wa.me` que não
      // entrega nada. Pela CHAVE porque estas telas são genéricas — o rótulo
      // varia ("WhatsApp", "Zap do técnico"), a chave não.
      .map(f => ({ f, motivo: motivoDeTelefoneInvalido(leiaCampo(formData, f.key), { soCelular: String(f.key).includes('whatsapp') }) }))
      .find(x => x.motivo)
    if (comTelefoneRuim) {
      setFormError(`${comTelefoneRuim.f.label}: ${comTelefoneRuim.motivo}`)
      return
    }

    setSaving(true)
    setFormError('')

    try {
      const corpo = semBlocosVazios(formData)
      const result = editing
        ? await crud.update(editing.id, corpo)
        : await crud.create(corpo)

      if (result.success) {
        setShowModal(false)
      } else {
        setFormError(result.message || 'Erro ao salvar')
      }
    } catch (err) {
      // NOMEIA o campo, e TODOS eles. Antes daqui saia `Object.values(errors)[0]`,
      // que descarta a chave: o usuario lia a palavra `Required`, em ingles e
      // sozinha, sem saber a que campo se referia. Ver `utils/erroDeValidacao.js`
      // — o mesmo defeito foi achado em 03/09 no cadastro de empresa e em 08/09
      // no de rastreador, porque a correcao de marco ficou numa copia so.
      setFormError(erroAoSalvar(err, rotulosDe(formFields)))
    } finally {
      setSaving(false)
    }
  }

  // ─── Action modal (Inactivate / Delete / Reactivate) ───

  function openAction(type, item) {
    setActionType(type)
    setActionItem(item)
    setMotivoTipo('')
    setMotivoDetalhe('')
    setShowActionModal(true)
  }

  /**
   * Como o registro se chama na frase de confirmacao.
   *
   * Era `nome || id`. Chip nao tem `nome`, entao a tela perguntava
   * `Alterar status de "377" para INATIVO?` — 377 e a chave interna, que nao
   * aparece em lugar nenhum da lista. A pessoa confirmava uma mudanca de
   * status sem saber em qual dos 377 chips ela ia cair.
   *
   * A primeira coluna e a resposta certa porque e por ela que a lista se
   * identifica em todas as telas: LINHA em Chips, PLACA em Veiculos, NOME nas
   * demais. Confirmar pelo que se ve na lista, e nao por um numero interno.
   */
  function rotuloDoItem(item) {
    if (!item) return ''
    const primeira = columns[0]?.key
    const daColuna = primeira ? item[primeira] : null
    return daColuna || item.nome || `#${item.id}`
  }

  async function handleAction() {
    if ((actionType === 'inactivate' || actionType === 'delete') && !motivoTipo) return
    setActionSaving(true)
    try {
      const novoStatus = actionItem?._novoStatus
      // O motivo VAI junto. Ate 19/08/2026 esta tela exigia o motivo e o
      // descartava: chamava update/remove sem ele, e o campo era coletado a
      // toa em ~21 telas. Quem preenchia acreditava que ficava registrado.
      // Agora um middleware grava (backend: middleware/motivo-da-acao.ts).
      const motivo = { motivo_tipo: motivoTipo, motivo_detalhe: motivoDetalhe || null }

      if (actionType === 'inactivate') {
        await crud.update(actionItem.id, { status: novoStatus || 'inativo', ...motivo })
        if (novoStatus && showModal) {
          setFormData(prev => ({ ...prev, status: novoStatus }))
        }
      } else if (actionType === 'delete') {
        await crud.remove(actionItem.id, motivo)
      } else if (actionType === 'reactivate') {
        await crud.update(actionItem.id, { status: 'ativo', ...motivo })
      }
      setShowActionModal(false)
    } catch (err) {
      alert(err.response?.data?.message || 'Erro ao executar ação')
    } finally {
      setActionSaving(false)
    }
  }

  // Campos que devem ficar em lowercase (email, site, apn, usuario, senha, url, password)
  const lowercaseKeys = new Set()
  const numberTypes = new Set(['number'])
  if (formFields) {
    formFields.forEach(f => {
      if (f.lowercase || f.type === 'email' || f.type === 'password' || f.type === 'url') lowercaseKeys.add(f.key)
      if (f.type === 'number') numberTypes.add(f.key)
    })
  }

  function handleField(key, value) {
    if (typeof value === 'string') {
      const field = formFields?.find(f => f.key === key)
      // Apply mask first
      if (field?.mask === 'cnpj' || field?.mask === 'cpf_cnpj') {
        value = formatCpfCnpj(value)
      } else if (field?.mask === 'phone') {
        value = formatPhone(value, field.maxDigits || 11)
      }
      // Then case transform
      if (!lowercaseKeys.has(key) && !numberTypes.has(key)) {
        if (!field || (field.type !== 'select' && field.type !== 'number')) {
          if (!field?.mask) {
            value = caixaDoPainel(value)
          }
        }
      }
    }
    setFormData(prev => escrevaCampo(prev, key, value))
  }

  // A segunda linha da celula agrupada: nome de campo, ou funcao quando o
  // valor precisa de formato (data, moeda, juncao de dois campos).
  function subValue(item, col) {
    if (typeof col.sub === 'function') return col.sub(item)
    return item[col.sub] ?? null
  }

  function renderCellValue(item, col) {
    // Celula agrupada: dois campos relacionados numa coluna so, um sob o
    // outro. E o que tira a barra de rolagem lateral sem esconder dado —
    // "Modelo/Tecnologia" ocupa a largura de uma coluna e mostra duas.
    //
    // O VALOR PRINCIPAL PASSA PELA MESMA FORMATACAO com `sub` e sem.
    // Ate 08/09/2026 este ramo devolvia `val` CRU e saia antes de tudo o que
    // vem abaixo — entao qualquer coluna que ganhasse um subtitulo perdia
    // calada o `money`, o `date` e o badge de status. Apareceu ao pendurar a
    // conta do pro rata sob o valor da fatura: `R$ 9,00` virou `9`.
    if (col.sub) {
      const sub = subValue(item, col)
      const principal = valorPrincipal(item, col)
      // SUBTITULO IGUAL AO TITULO NAO E SUBTITULO.
      // Em Rastreadores a coluna e "ID / IMEI": o principal e o `imei` e o
      // subtitulo, o `identificador` da plataforma — que na quase totalidade
      // dos aparelhos E o proprio IMEI. A celula imprimia o mesmo numero duas
      // vezes, um sob o outro, sugerindo que sao dois numeros diferentes e
      // que a diferenca importa.
      // Repetido nao informa; escondido, o subtitulo volta a significar o que
      // ele existe para dizer — que ali ha um SEGUNDO dado.
      const repetido = sub != null && String(sub) === String(item[col.key])
      return (
        <>
          <div>{principal}</div>
          {sub && !repetido ? <div className="ios-cell-sub">{sub}</div> : null}
        </>
      )
    }
    return valorPrincipal(item, col)
  }

  function valorPrincipal(item, col) {
    const val = item[col.key]
    if (col.key === 'status') return getStatusBadge(val)
    if (col.money) return val ? parseFloat(val).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : '-'
    // `telefone`: os 11 digitos colados nao se leem. O formulario ja mascara
    // na digitacao, mas a LISTA mostrava o que esta no banco — e o que esta no
    // banco veio de importacao, de API e de cadastro antigo, tudo cru. Quem
    // precisa ligar ou achar o DDD lia `44999770003` e tinha de separar os
    // numeros com o dedo na tela.
    if (col.telefone) return val ? formatPhone(val) : '-'
    // `date` e coluna DATE (vencimento, competencia): mostrada em UTC, senao
    // cai no dia anterior no Brasil. `instante` e coluna COM HORA mostrada so
    // como data (created_at de um ticket): ali o fuso de quem le e o certo.
    if (col.date) return dataBr(val, '-')
    if (col.instante) return dataDoInstanteBr(val, '-')
    // Ultima comunicacao sem a hora nao serve: "hoje" nao diz se o rastreador
    // calou ha cinco minutos ou ha dez horas.
    if (col.datetime) return val ? new Date(val).toLocaleString('pt-BR') : '-'
    if (col.pills && val) {
      const list = String(val).split(',').map(s => s.trim()).filter(Boolean)
      if (list.length === 0) return '-'
      return (
        <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 4 }}>
          {list.map((t, i) => (
            <span key={i} style={{
              padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 600,
              background: 'rgba(0,122,255,0.1)', color: 'var(--color-blue)',
            }}>{t}</span>
          ))}
        </span>
      )
    }
    // `sufixo`: a unidade junto do número. Sozinho num chip, "12" não diz
    // nada — "12 meses" diz. O rótulo da coluna ("Contrato (meses)") não
    // acompanha o valor quando ele vira pílula, e aí a unidade some.
    if (col.sufixo && val != null && val !== '') return `${val} ${col.sufixo}`
    return val ?? '-'
  }

  /** O que vai para a area de transferencia ao clicar na celula. */
  function getCellText(item, col) {
    const val = item[col.key]
    // Formatado tambem aqui, pelo mesmo motivo de `renderCellValue`: sem isto,
    // copiar uma celula com subtitulo entregava o numero cru (`9`) enquanto a
    // tela mostrava `R$ 9,00` — a pessoa cola no WhatsApp do cliente outra
    // coisa do que leu.
    const principal = col.money && val
      ? parseFloat(val).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
      // Copiar entrega o MESMO texto que esta na tela, como no `money`: colar
      // `44999770003` no WhatsApp depois de ler `(44) 99977-0003` e colar outra
      // coisa do que se leu.
      : col.telefone && val
        ? formatPhone(val)
        : col.sufixo && val != null && val !== ''
          ? `${val} ${col.sufixo}`
          : val
    if (col.sub) return [principal, subValue(item, col)].filter(Boolean).join(' ') || null
    if (col.key === 'status') return null
    return principal || null
  }

  // useRef, e nao `let`: uma variavel do corpo do componente e reinicializada
  // a cada render, entao `clearTimeout` sempre limpava `null` e o debounce
  // nunca debouncava — cada tecla disparava uma listagem.
  const searchTimer = useRef(null)
  function handleSearch(value) {
    clearTimeout(searchTimer.current)
    searchTimer.current = setTimeout(() => {
      crud.setPage(1)
      crud.setSearch(value)
    }, 400)
  }

  /*
    O BLOCO DE STATUS GENERICO MENTIA EM TODO MODULO QUE NAO E ativo/inativo.

    Achado em 08/09/2026 editando um rastreador EM ESTOQUE. O modal mostrava
    DOIS campos chamados "Status", um sob o outro:

        Status   Em estoque     <- o campo proprio do modulo, certo
        Status   ATIVO          <- este bloco, com quatro opcoes fixas
        [ Reativar ]            <- e um botao verde, no aparelho saudavel

    O segundo nao estava certo nem por acaso: `estoque` nao e nenhuma das
    quatro opcoes fixas, entao o navegador desenhava a PRIMEIRA — "ATIVO" —
    para um registro que nao esta ativo. E `status !== 'ativo'` fazia o
    "Reativar" aparecer, oferecendo gravar um valor que os cartoes de
    Rastreadores nao contam: o aparelho sumiria de ESTOQUE, INSTALADOS,
    MANUTENCAO e CANCELADOS de uma vez, continuando em TODOS.

    Vale para Chips (`disponivel`), Faturas (`pago`), Contas a pagar,
    Chamados e Ordens de Servico — todo modulo cujos estados nao sao
    ativo/inativo. E o formulario de Usuarios oferecia SUSPENSO e CANCELADO,
    que o ENUM do banco recusa: a pessoa so descobria no Salvar.

    Tres decisoes, e as tres saem da mesma pergunta — "que estados ESTE
    registro pode ter?":

      1. nao desenhar nada quando a tela ja tem campo `status` proprio;
      2. tirar as opcoes dos CARTOES da tela, que sao os estados que ela
         conta, em vez de uma lista fixa;
      3. incluir sempre o estado ATUAL do registro, mesmo fora da lista —
         sem isso o seletor mostraria outro valor e salvar trocaria o estado
         de quem ninguem mandou trocar.
  */
  const temCampoStatusProprio = (formFields || []).some(c => c && c.key === 'status')
  const hasStatusColumn = columns.some(c => c.key === 'status') && !temCampoStatusProprio

  // Os estados oferecidos, na ordem dos cartoes, com o atual garantido.
  function opcoesDeStatusDoRegistro(atual) {
    const base = statusFilters && statusFilters.length
      ? opcoesDeStatus(statusFilters)
      : [
          { value: 'ativo', label: 'ATIVO' },
          { value: 'inativo', label: 'INATIVO' },
          { value: 'suspenso', label: 'SUSPENSO' },
          { value: 'cancelado', label: 'CANCELADO' },
        ]
    if (atual && !base.some(o => o.value === atual)) {
      return [...base, { value: atual, label: String(atual).toUpperCase() }]
    }
    return base
  }

  /**
   * Exporta a listagem INTEIRA, e não a página que está na tela.
   *
   * Exportar 20 de 403 linhas seria a pior das duas opções: o arquivo abre,
   * parece completo, e falta o resto. `carregarTodos` pagina de 100 em 100
   * respeitando o teto da API — pedir `per_page=500` devolve 422.
   *
   * Os filtros ativos vão junto: quem filtrou "Atrasadas" e clicou em exportar
   * espera as atrasadas, não a base toda.
   *
   * ─── E até 25/08/2026 metade deles NÃO ia ─────────────────────────
   * Só `status` e `search` eram repassados. Os seletores de faceta
   * (Fabricante, Modelo, e agora Tecnologia) viviam no mesmo `crud.filters` e
   * ficavam de fora: filtrar TRACKMAX e exportar devolvia os 403 rastreadores,
   * com o arquivo abrindo normalmente. O comentário logo acima já prometia o
   * contrário, o que é pior que não haver comentário.
   *
   * Agora vai `crud.filters` inteiro. `'todos'` é o sentinela de "sem filtro"
   * dos cartões contadores e continua sendo descartado — mandá-lo faria a API
   * procurar por um status chamado "todos".
   */
  async function exportar() {
    setExportando(true)
    try {
      const filtrosAtivos = Object.fromEntries(
        Object.entries(crud.filters || {}).filter(([, v]) => v && v !== 'todos')
      )
      const linhas = await carregarTodos(endpoint, {
        params: {
          ...filtrosAtivos,
          ...(crud.search ? { search: crud.search } : {}),
        },
      })
      if (!linhas.length) { setToastMsg('Nada para exportar com os filtros atuais.'); return }
      baixarCsv(
        title,
        columns.map(c => ({
          chave: c.key,
          rotulo: c.label ?? c.key,
          // `money` e `date` já formatam na tela; a planilha usa o valor cru,
          // que é o que o Excel soma e o que o importador aceita de volta.
          formatar: (v) => (v && typeof v === 'object' ? JSON.stringify(v) : v),
        })),
        linhas
      )
      setToastMsg(`${linhas.length} linha(s) exportada(s).`)
    } catch (e) {
      setToastMsg(e.response?.data?.message ?? 'Não foi possível exportar.')
    } finally { setExportando(false) }
  }

  return (
    <div>
      {pageIcon ? (
        <PageHeader
          title={title}
          subtitle={subtitle}
          icon={pageIcon}
          color={pageColor || 'blue'}
          // Sem acao nenhuma o `right` continua nulo: uma div vazia aqui
          // mudaria o espacamento de todas as telas somente-leitura.
          right={(
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              {typeof headerActions === 'function' ? headerActions({ recarregar: recarregarTudo }) : headerActions}
              <button className="ios-btn ios-btn-secondary" disabled={exportando} onClick={exportar}>
                {exportando ? 'Exportando...' : 'Exportar'}
              </button>
              {!readOnly && (
                <button className="ios-btn ios-btn-primary" onClick={openCreate}>+ Novo</button>
              )}
            </div>
          )}
        />
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', marginBottom: 20 }}>
          <h1 className="app-page-title" style={{ marginBottom: 0 }}>{title}</h1>
          {!readOnly && (
            <button className="ios-btn ios-btn-primary" onClick={openCreate}>
              + Novo
            </button>
          )}
        </div>
      )}

      {/* Cards com contadores por status (opcional) */}
      {statusFilters && statusFilters.length > 0 && (
        <StatusFilterCards
          filters={statusFilters}
          active={crud.filters?.status || statusFilters[0]?.key || 'todos'}
          counts={crud.meta?.counts}
          onChange={(key) => {
            crud.setPage(1)
            const next = { ...crud.filters }
            if (key === 'todos') delete next.status
            else next.status = key
            crud.setFilters(next)
          }}
        />
      )}

      {/* Cards de filtro adicional (ex.: tipo) - opcional */}
      {extraFilters && extraFilters.filters?.length > 0 && (
        <StatusFilterCards
          filters={extraFilters.filters}
          active={crud.filters?.[extraFilters.key] || extraFilters.filters[0]?.key || 'todos'}
          counts={crud.meta?.[extraFilters.countsKey || 'typeCounts']}
          onChange={(key) => {
            crud.setPage(1)
            const next = { ...crud.filters }
            if (key === 'todos') delete next[extraFilters.key]
            else next[extraFilters.key] = key
            crud.setFilters(next)
          }}
        />
      )}

      {/* Search */}
      <div className="ios-search">
        <span className="ios-search-icon">🔍</span>
        <input
          type="text"
          placeholder="Buscar..."
          defaultValue={crud.search}
          onChange={e => handleSearch(e.target.value)}
        />
      </div>

      {/* EM QUE ORDEM a lista sai - opcional.

          Mesmo desenho dos filtros por campo, e logo acima deles, porque é a
          mesma ação para quem opera: arrumar a lista antes de ler. Lista
          suspensa, e não fileira de botões, porque ordenação é escolha ÚNICA
          — três botões lado a lado com um aceso se leem como filtros que se
          somam.

          Nasceu da tela de Planos: oito planos em ordem alfabética, com
          "Frota Full" a R$ 39,90 entre "Frota" a R$ 54,90 e "Frota Light" a
          R$ 49,90. Comparar preço exigia ler os oito e guardar os números de
          cabeça, numa tela cujo nome é tabela de PREÇOS. */}
      {ordenacoes?.length > 1 && (
        <div className="ios-facet-filters">
          <label className="ios-facet-filter">
            <span>Ordenar por</span>
            <select
              value={crud.filters?.ordenar || ordenacoes[0].chave}
              onChange={(e) => {
                crud.setPage(1)
                crud.setFilters({ ...crud.filters, ordenar: e.target.value })
              }}
            >
              {ordenacoes.map((o) => (
                <option key={o.chave} value={o.chave}>{o.rotulo}</option>
              ))}
            </select>
          </label>
        </div>
      )}

      {/* Seletores por valor de campo (fabricante, modelo...) - opcional */}
      <FacetFilters
        filters={facetFilters}
        options={facetOptions}
        values={crud.filters}
        onChange={aplicarFacet}
        loading={facetsLoading}
      />

      {/* Falha de acao de linha. Fica ACIMA da tabela, e nao dentro do modal:
          a acao acontece com o modal fechado, e erro invisivel e o mesmo que
          erro nenhum — foi metade do motivo de estas rotas passarem meses sem
          ninguem notar que nao eram chamadas. */}
      {acaoErro && (
        <div className="ios-card" style={{ marginBottom: 16, borderColor: 'var(--color-red)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, alignItems: 'center', padding: 4 }}>
            <span style={{ color: 'var(--color-red)', fontWeight: 600 }}>{acaoErro}</span>
            <button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={() => setAcaoErro('')}>Fechar</button>
          </div>
        </div>
      )}

      {acaoAviso && (
        <div className="ios-card" style={{ marginBottom: 16, borderColor: 'var(--color-blue)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, alignItems: 'center', padding: 4 }}>
            <span style={{ fontWeight: 600 }}>{acaoAviso}</span>
            <button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={() => setAcaoAviso('')}>Fechar</button>
          </div>
        </div>
      )}

      {perguntando && (
        <div className="ios-modal-overlay">
          <div className="ios-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 480 }}>
            <div className="ios-modal-header">
              {/* "Fechar" escrito, e nao um `X`: o padrao do painel desde
                   30/09 — um X solto num modal de CONFIRMACAO parece o botao
                   que confirma. */}
              <button className="ios-btn ios-btn-plain" onClick={() => setPerguntando(null)}>Fechar</button>
              <h2>{perguntando.acao.pergunta.titulo}</h2>
              <div style={{ width: 44 }} />
            </div>
            <div className="ios-modal-body">
              <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6, color: 'var(--color-text-secondary)' }}>
                {perguntando.acao.pergunta.rotulo}
              </label>
              <textarea
                autoFocus
                value={textoDaPergunta}
                onChange={(e) => setTextoDaPergunta(e.target.value)}
                placeholder={perguntando.acao.pergunta.exemplo ?? ''}
                style={{
                  width: '100%', minHeight: 110, resize: 'vertical', padding: '10px 12px',
                  borderRadius: 10, border: '1px solid var(--color-separator)', fontSize: 14,
                  background: 'var(--color-bg-elevated, #fff)', color: 'var(--color-text)',
                  boxSizing: 'border-box',
                }}
              />
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 18 }}>
                <button className="ios-btn ios-btn-secondary" onClick={() => setPerguntando(null)}>Cancelar</button>
                <button
                  className="ios-btn"
                  disabled={textoDaPergunta.trim().length < (perguntando.acao.pergunta.minimo ?? 1)}
                  onClick={() => {
                    const { acao, item } = perguntando
                    setPerguntando(null)
                    executarAcaoDeLinha(acao, item, textoDaPergunta.trim())
                  }}
                >
                  {perguntando.acao.pergunta.confirmar ?? 'Enviar'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Table */}
      {crud.loading ? (
        <div className="ios-loading"><div className="ios-spinner" /></div>
      ) : crud.items.length === 0 ? (
        <div className="ios-card">
          <div className="ios-empty">
            {/* Icone informativo da tela (emoji), no lugar do "0" cru. Cada
                pagina passa o seu por `emptyIcon`; o default e uma caixa vazia. */}
            <div style={{ fontSize: 46, marginBottom: 10, lineHeight: 1 }}>{emptyIcon}</div>
            <div className="ios-empty-title">Nenhum registro ainda</div>
            {!readOnly && <div className="ios-empty-text">Clique em "+ Novo" para adicionar o primeiro.</div>}
          </div>
        </div>
      ) : (
        // Lista de CARTÕES no lugar da tabela genérica. Vale para as ~21 telas
        // que usam CrudPage: a primeira coluna vira o TÍTULO, a coluna `status`
        // vira bolinha+badge, e as demais viram pares "rótulo: valor" (campo
        // vazio some). Sem rolagem lateral; reflui no celular. `data-linha` no
        // invólucro com o vão embaixo. Em coluna única por padrão; com `grade`
        // os cartões vão lado a lado, e a janela virtual sabe contar quantos
        // dividem a faixa (`porLinha`) desde 02/10/2026.
        (() => {
          const colTitulo = columns[0]
          const colStatus = columns.find(c => c.key === 'status')
          const colsSecundarias = columns.filter(c => c !== colTitulo && c.key !== 'status')
          const temValor = (item, col) => {
            const v = item[col.key]
            if (col.sub) return (v != null && v !== '') || !!subValue(item, col)
            // `ocultarValores`: o valor existe, mas não merece ocupar espaço.
            // Em Planos, "Promocional: Não" é a regra — um chip laranja em
            // TODA linha para dizer que aquele plano NÃO é promocional faz o
            // destaque deixar de destacar, que é o oposto do que o chip serve.
            // O chip aparece só na exceção; a ausência dele já diz "não".
            if (col.ocultarValores?.includes(String(v))) return false
            return v != null && v !== ''
          }
          return (
            <div ref={refCorpo}>
              {janela.alturaAcima > 0 && <div aria-hidden="true" style={{ height: janela.alturaAcima }} />}
              {/* Os espacadores da janela virtual ficam FORA da grade: dentro,
                  cada um viraria uma celula e abriria um buraco no meio dos
                  cartoes (mesmo cuidado de Clientes). Quem carrega os
                  `[data-linha]` e a grade, e a janela conta quantos dividem a
                  faixa — ver `itensPorLinha` em useJanelaVirtual. */}
              <div style={grade ? { display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(min(${larguraDoCartao}px, 100%), 1fr))`, gap: 12 } : undefined}>
              {crud.items.slice(janela.inicio, janela.fim).map((item, i) => {
                const tituloCopia = getCellText(item, colTitulo)
                return (
                  <div key={janela.chaveDoSlot(janela.inicio + i)} data-linha style={{ paddingBottom: grade ? 0 : 10, height: grade ? '100%' : undefined }}>
                    {/* Borda esquerda na cor do status quando há coluna de
                        status; sem ela, borda neutra só para dar a moldura. */}
                    {/* `alignItems: center`: as acoes ficam no MEIO da altura do
                        cartao (02/10/2026). Alinhadas ao topo elas pendiam para
                        o canto, e num cartao de quatro linhas — o caso comum em
                        Clientes — os botoes ficavam longe do que descrevem.
                        Na GRADE o eixo vira COLUNA: o conteudo em cima, as
                        acoes no pe com `marginTop: auto`, e `height: 100%` para
                        que os cartoes da mesma faixa terminem na mesma linha
                        (sem isso um chamado sem responsavel fica mais curto e a
                        faixa sai escalonada). */}
                    <div className="ios-card" style={{
                      padding: 14, paddingLeft: colStatus ? 16 : 14,
                      display: 'flex',
                      flexDirection: grade ? 'column' : 'row',
                      alignItems: grade ? 'stretch' : 'center',
                      gap: grade ? 8 : 12,
                      flexWrap: grade ? 'nowrap' : 'wrap',
                      height: grade ? '100%' : undefined, boxSizing: 'border-box',
                      // `overflow: hidden` na grade e a ULTIMA barreira: um
                      // chip de razao social com 65 caracteres ou um assunto
                      // com IMEI colado passam do cartao de 360px, e numa faixa
                      // de 1.200px isso nunca aparecia. O corte abaixo (chip e
                      // titulo) evita o vazamento; isto evita o estrago quando
                      // alguma coluna nova escapar dos dois.
                      overflow: grade ? 'hidden' : undefined,
                      borderLeft: colStatus ? `4px solid ${corDeStatus(item.status)}` : undefined,
                    }}>
                      {/* `minWidth: 0` na grade (e nao 200): o cartao tem ~340px
                          e um minimo de 200 num filho de flex nao deixa o texto
                          encolher — assunto comprido vazava do cartao. */}
                      {/* O CORPO DO CARTÃO — o que a tela escreve dentro da moldura.

                          Por padrão: título (1ª coluna) + linha de chips, que serve às ~21
                          telas em que um registro é um punhado de campos de mesmo peso.

                          `corpoDoCartao` troca SÓ este pedaço, e existe porque há tela onde
                          os campos NÃO têm o mesmo peso. Em Planos, o preço é a única coisa
                          que se procura, e saía como um chip de 12px idêntico a "mensal" e a
                          "12 meses": três pílulas do mesmo tamanho, e comparar oito planos
                          virava leitura linha a linha. Desenho próprio resolve isso; página
                          inteira escrita à mão custaria reescrever filtro, paginação,
                          formulário, exclusão com motivo e janela virtual — tudo o que já
                          está aqui e já está testado. */}
                      {corpoDoCartao ? (
                        <div style={{ flex: 1, minWidth: grade ? 0 : 200 }}>{corpoDoCartao(item)}</div>
                      ) : (
                      <div style={{ flex: 1, minWidth: grade ? 0 : 200 }}>
                        {/* Título (1ª coluna). O badge de status aparece AQUI no
                            desktop (`badge-no-titulo`); no celular ele some daqui
                            e reaparece na linha dos chips abaixo — no celular a
                            linha do título é estreita e o badge quebrava sozinho,
                            parecendo solto.
                            Na GRADE vale o mesmo, em QUALQUER largura: quem
                            ficou estreito é o cartão, não a janela, e a regra de
                            CSS só sabe medir a janela. Com um assunto de duas
                            linhas num cartão de 360px, o badge descia sozinho
                            para uma terceira — exatamente o que a troca do
                            celular foi criada para evitar. */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: (colStatus || colsSecundarias.length) ? 6 : 0 }}>
                          {/* ÍCONE DO TÍTULO — o que aquele número É.
                              O título do cartão é só um número comprido: em
                              Chips, 20 dígitos sem rótulo nenhum. O dono
                              perguntou, olhando a tela, "o que representa
                              aquele número?" — e essa é a pergunta de quem abre
                              a tela pela primeira vez. O ícone responde de
                              relance, e o `title` dele diz o nome por extenso
                              quando o mouse passa.
                              Fica no mesmo pedaço do título (flex de gap 6)
                              para não se desgarrar dele quando a linha quebra
                              num cartão estreito. */}
                          {colTitulo.iconeDoTitulo ? (
                            <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                              <span style={{ display: 'flex', flexShrink: 0, color: 'var(--color-text-secondary)' }}>
                                {typeof colTitulo.iconeDoTitulo === 'function'
                                  ? colTitulo.iconeDoTitulo(item)
                                  : colTitulo.iconeDoTitulo}
                              </span>
                              <span
                                style={{
                                  fontWeight: 600, fontSize: 15, cursor: tituloCopia ? 'pointer' : 'default',
                                  ...(grade ? { minWidth: 0, overflowWrap: 'anywhere' } : null),
                                }}
                                title={tituloCopia ? 'Clique para copiar' : undefined}
                                onClick={tituloCopia ? () => copyToClipboard(tituloCopia, setToastMsg) : undefined}
                              >{renderCellValue(item, colTitulo)}</span>
                            </span>
                          ) : (
                          <span
                            style={{
                              fontWeight: 600, fontSize: 15, cursor: tituloCopia ? 'pointer' : 'default',
                              // Assunto com IMEI, ICCID ou URL colada não tem
                              // onde quebrar e estourava a largura do cartão.
                              ...(grade ? { minWidth: 0, overflowWrap: 'anywhere' } : null),
                            }}
                            title={tituloCopia ? 'Clique para copiar' : undefined}
                            onClick={tituloCopia ? () => copyToClipboard(tituloCopia, setToastMsg) : undefined}
                          >{renderCellValue(item, colTitulo)}</span>
                          )}
                          {colStatus && !grade && <span className="badge-no-titulo">{getStatusBadge(item.status)}</span>}
                        </div>
                        {/* Linha de atributos: no celular começa com o badge de
                            status (`badge-nos-atributos`, escondido no desktop),
                            depois os CHIPS coloridos por tipo de informação. Na
                            grade o badge vem SEM a classe: ele mora aqui em toda
                            largura, e a classe o esconderia no desktop. */}
                        {(() => {
                          const chips = colsSecundarias.filter(col => col.chip && temValor(item, col))
                          if (!colStatus && !chips.length) return null
                          return (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', marginBottom: 6 }}>
                              {colStatus && <span className={grade ? undefined : 'badge-nos-atributos'}>{getStatusBadge(item.status)}</span>}
                              {chips.map(col => {
                                // `chip` e `chipIcone` podem ser funcao do ITEM
                                // (ver CHIP_CORES): e assim que a prioridade do
                                // chamado pinta a bandeira de vermelho, amarelo
                                // ou verde em vez de uma cor so para todos.
                                const corDoChip = typeof col.chip === 'function' ? col.chip(item) : col.chip
                                // A cor pode vir como NOME da paleta ou como o
                                // par `{ cor, fundo }` pronto. O par entrou em
                                // 06/10/2026 com a cor por modelo de
                                // rastreador: ali sao 21 valores possiveis e a
                                // paleta de nomes tem sete, entao metade dos
                                // modelos cairia no reserva — que e o AZUL, ou
                                // seja, a cor de outro modelo.
                                const c = (corDoChip && typeof corDoChip === 'object')
                                  ? corDoChip
                                  : (CHIP_CORES[corDoChip] || CHIP_CORES.blue)
                                const icone = typeof col.chipIcone === 'function' ? col.chipIcone(item) : col.chipIcone
                                const copia = getCellText(item, col)
                                return (
                                  <span key={col.key}
                                    // O valor INTEIRO no `title`: cortado com
                                    // reticencias, "Clique para copiar" sozinho
                                    // nao diria o que se esta copiando.
                                    title={copia ? `${copia} · clique para copiar` : undefined}
                                    onClick={copia ? () => copyToClipboard(copia, setToastMsg) : undefined}
                                    style={{
                                      display: 'inline-flex', alignItems: 'center', gap: 5,
                                      padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600,
                                      color: c.cor, background: c.fundo, whiteSpace: 'nowrap',
                                      cursor: copia ? 'pointer' : 'default',
                                      // O chip nunca passa da largura do cartao.
                                      // Com `nowrap` e sem teto, uma razao
                                      // social de 65 caracteres ("DISTRIBUIDORA
                                      // DE PECAS E ACESSORIOS VALE DO RIO VERDE
                                      // LTDA") desenhava uma pilula mais larga
                                      // que o cartao e o texto saia por fora
                                      // dela e da borda. Em faixa de 1.200px
                                      // isso nunca aparecia.
                                      maxWidth: '100%', overflow: 'hidden',
                                    }}>
                                    {icone && <span style={{ flexShrink: 0, display: 'inline-flex', alignItems: 'center' }}>{icone}</span>}
                                    {/* O corte vai no VALOR, e nao no chip: as
                                        reticencias precisam de um elemento com
                                        `min-width: 0` — num contêiner de flex
                                        elas nao aparecem. O valor inteiro fica
                                        no `title` e a um clique de ser copiado. */}
                                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
                                      {renderCellValue(item, col)}
                                    </span>
                                  </span>
                                )
                              })}
                            </div>
                          )
                        })()}
                        {/* Campos secundários em texto: rótulo + valor, vazios omitidos.
                            Com `icone`, o DESENHO entra no lugar do rótulo (ver
                            abaixo). */}
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 20px' }}>
                          {colsSecundarias.filter(col => !col.chip && temValor(item, col)).map(col => {
                            const copia = getCellText(item, col)
                            /* O ÍCONE NO LUGAR DO RÓTULO.
                               Pedido do dono em 07/10/2026 olhando Indicadores:
                               "coloca ícone de telefone". O cartão escrevia
                               "Telefone: 44999770003", e a palavra "Telefone"
                               ocupava metade da linha para dizer o que o
                               desenho de um fone diz sem ocupar nada — num
                               cartão de 320px essa metade é o que faltava para
                               o número caber inteiro.
                               O rótulo não some: vai para o `title`, e o leitor
                               de tela continua ouvindo "Telefone" pelo
                               `aria-label` do ícone. */
                            const icone = typeof col.icone === 'function' ? col.icone(item) : col.icone
                            return (
                              <div key={col.key} style={{
                                fontSize: 13, minWidth: 0,
                                ...(icone ? { display: 'inline-flex', alignItems: 'center', gap: 5 } : null),
                              }}>
                                {icone ? (
                                  <span
                                    title={col.label} aria-label={col.label}
                                    style={{
                                      // `flexShrink: 0` para o desenho nao ser
                                      // esmagado quando o valor e comprido, e a
                                      // cor terciaria para ele apoiar o numero
                                      // sem disputar com ele.
                                      display: 'inline-flex', alignItems: 'center', flexShrink: 0,
                                      color: 'var(--color-text-tertiary)',
                                    }}
                                  >{icone}</span>
                                ) : (
                                  <span style={{ color: 'var(--color-text-tertiary)' }}>{col.label}: </span>
                                )}
                                <span
                                  style={{ color: 'var(--color-text-secondary)', cursor: copia ? 'pointer' : 'default' }}
                                  title={copia ? 'Clique para copiar' : undefined}
                                  onClick={copia ? () => copyToClipboard(copia, setToastMsg) : undefined}
                                >{renderCellValue(item, col)}</span>
                              </div>
                            )
                          })}
                        </div>
                      </div>
                      )}
                      {temColunaDeAcoes && (
                        // `acoes-cartao`: no celular estes botões caem em linha
                        // própria e ficavam colados à esquerda; a classe faz a
                        // linha ocupar a largura toda e CENTRALIZA (mesmo padrão
                        // de Clientes/Veículos). Só no mobile — no desktop
                        // seguem inline, à direita do cartão.
                        //
                        // Na GRADE, `flexBasis: auto` desfaz AQUI o
                        // `flex-basis: 100%` da classe: o eixo principal do
                        // cartao e a coluna, entao `flex-basis` passa a valer
                        // como ALTURA e a linha de botoes esticava ate o pe,
                        // crescendo os botoes junto (o defeito que Indicacoes
                        // levou em 02/10/2026). `marginTop: auto` e o que cola
                        // as acoes no pe.
                        <div className="acoes-cartao" style={{
                          display: 'flex', gap: 5, flexShrink: 0,
                          ...(grade ? { marginTop: 'auto', flexBasis: 'auto', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', paddingTop: 2 } : null),
                        }}>
                          {/* `antesDoEditar` poe a acao do modulo ANTES do
                              lapis. Pedido do dono em 07/10/2026, apontando
                              Pontos de Instalacao: "deixar o ver mapa a
                              esquerda e o editar no meio".

                              A ordem dos botoes nao e enfeite — e a ordem em
                              que se LE o cartao. Ver vem antes de editar
                              porque olhar vem antes de mexer, e excluir fica
                              na ponta, longe das outras: e a unica
                              irreversivel. Sem esta chave, toda acao do modulo
                              caia entre o lapis e a lixeira, e a leitura ficava
                              no meio do caminho das duas que escrevem. */}
                          {acoesDaLinha(item, true).map((a) => botaoDaAcao(a, item))}
                          {!readOnly && !editarSoNaFicha && (
                            /* `data-editar` e a porta para o formulario de
                               edicao de FORA da CrudPage. Serve a ficha de
                               leitura que o modulo abre por `rowActions`: quem
                               leu o cadastro e quer corrigi-lo espera um
                               "Editar" ali mesmo, e sem esta porta o modulo
                               teria de montar um SEGUNDO formulario para o
                               mesmo registro — que e exatamente como dois
                               formularios da mesma coisa passam a divergir.
                               Entrou em 07/10/2026 com a ficha do Indicador.

                               `editarSoNaFicha` tira o lapis do cartao: a tela
                               que o passa poe o Editar DENTRO da ficha, e usa
                               `portaDeEdicao` — o DOM nao serve mais, porque o
                               botao que ele procurava deixou de existir. */
                            <button data-editar={item.id} className="crud-action-btn ios-btn ios-btn-secondary ios-btn-sm" onClick={() => openEdit(item)} title="Editar o cadastro">Editar</button>
                          )}
                          {acoesDaLinha(item, false).map((a) => botaoDaAcao(a, item))}
                          {!readOnly && (
                            <button className="crud-action-btn ios-btn ios-btn-secondary ios-btn-sm" style={{ color: 'var(--color-red)' }} onClick={() => openAction('delete', item)} title="Excluir">Excluir</button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
              </div>
              {janela.alturaAbaixo > 0 && <div aria-hidden="true" style={{ height: janela.alturaAbaixo }} />}
            </div>
          )
        })()
      )}

      {/* A barra aparece sempre que houver registro, e nao so quando ha mais de
          uma pagina: com 50 por pagina uma lista de 30 cabe inteira, e se a
          barra sumisse nao haveria como voltar para 10. Os botoes de navegar e
          que ficam condicionados a existir para onde ir. */}
      {crud.meta && crud.meta.total > 0 && (
        <div className="ios-pagination">
          <span>{crud.meta.from}-{crud.meta.to} de {crud.meta.total}</span>
          <div className="ios-pagination-buttons">
            <PageSizeSelect value={crud.perPage} onChange={crud.setPerPage} />
            {crud.meta.last_page > 1 && (
              <>
                <button className="ios-pagination-btn" disabled={crud.meta.current_page <= 1} onClick={() => crud.setPage(crud.meta.current_page - 1)}>Anterior</button>
                <button className="ios-pagination-btn" disabled={crud.meta.current_page >= crud.meta.last_page} onClick={() => crud.setPage(crud.meta.current_page + 1)}>Próximo</button>
              </>
            )}
          </div>
        </div>
      )}

      <Toast message={toastMsg} />

      {/* ════════════════ ACTION MODAL (Inactivate / Delete / Reactivate) ════════════════ */}
      {/* `--acima`: este modal tambem nasce de DENTRO do formulario (o seletor
          de Status abre ele). Sem a camada, ele fica atras do formulario que o
          abriu — e a tela parece travada, sem dizer por que. */}
      {showActionModal && (
        <div className="ios-modal-overlay ios-modal-overlay--acima">
          <div className="ios-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 440 }}>
            <div className="ios-modal-header">
              <button className="ios-btn ios-btn-plain" onClick={() => setShowActionModal(false)}>Fechar</button>
              <h2>
                {actionType === 'inactivate'
                  ? `Alterar Status - ${(actionItem?._novoStatus || 'inativo').toUpperCase()}`
                  : actionType === 'delete' ? `Excluir ${title.replace(/s$/, '')}`
                  : `Reativar ${title.replace(/s$/, '')}`}
              </h2>
              <div style={{ width: 44 }} />
            </div>
            <div className="ios-modal-body">
              <div style={{ marginBottom: 16, fontSize: 14, color: 'var(--color-text-secondary)' }}>
                {actionType === 'reactivate' ? (
                  <span>Deseja reativar <strong>{rotuloDoItem(actionItem)}</strong>?</span>
                ) : (
                  <span>
                    {actionType === 'inactivate'
                      ? `Alterar status de "${rotuloDoItem(actionItem)}" para ${(actionItem?._novoStatus || 'inativo').toUpperCase()}?`
                      : <>{avisoDeExclusao?.(actionItem)?.titulo
                            ?? <>Excluir permanentemente <strong>{rotuloDoItem(actionItem)}</strong>?</>}</>}
                    {actionType === 'delete' && (
                      <><br /><span style={{
                        color: avisoDeExclusao?.(actionItem) ? 'var(--color-text-secondary)' : 'var(--color-red)',
                        fontWeight: 600,
                      }}>
                        {avisoDeExclusao?.(actionItem)?.aviso ?? 'Esta ação não pode ser desfeita.'}
                      </span></>
                    )}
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
                        style={{ width: '100%', borderRadius: 8, border: '1px solid var(--color-separator)', padding: 10, fontSize: 14, resize: 'vertical', textTransform: 'uppercase' }}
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

      {/* ════════════════ EDIT/CREATE MODAL ════════════════ */}
      {showModal && (
        <div className="ios-modal-overlay">
          <div className="ios-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 560 }}>
            <div className="ios-modal-header">
              <button className="ios-btn ios-btn-plain" onClick={() => setShowModal(false)}>Cancelar</button>
              <h2>{editing ? 'Editar' : 'Novo'}</h2>
              <button
                className="ios-btn ios-btn-plain"
                style={{ fontWeight: 600 }}
                onClick={handleSave}
                disabled={saving}
              >
                {saving ? '...' : 'Salvar'}
              </button>
            </div>
            <div className="ios-modal-body">
              {formError && (
                <div ref={faixaDaRecusa} style={{
                  padding: '10px 14px', marginBottom: 16,
                  background: 'rgba(255,59,48,0.08)', borderRadius: 8,
                  fontSize: 14, color: 'var(--color-red)',
                }}>
                  {formError}
                </div>
              )}

              {/* `autoComplete="off"` no formulario inteiro alem de campo a
                  campo: sem ele o navegador ainda trata o conjunto como um
                  login e oferece o par e-mail+senha da sessao aberta. */}
              <form onSubmit={handleSave} autoComplete="off">
                {/* SECOES no formulario: quando a tela declara `secao` (e,
                    opcional, `secaoIcone`) em cada campo, os campos sao
                    agrupados em blocos "icone acima + caixa cinza", o padrao
                    aprovado em Clientes/Veiculos. Campos sem `secao` ficam
                    numa caixa solta. Tela que nao declara `secao` em nenhum
                    campo segue com a lista plana de antes — as ~19 outras
                    telas do CrudPage nao mudam. */}
                {(() => {
                  const campos = camposNaTela(formFields, formData, editing)
                  const temSecoes = campos.some(f => f.secao)
                  const secoes = []
                  campos.forEach(f => {
                    if (!f.secao) { secoes.push({ nome: null, icone: null, campos: [f] }); return }
                    let ultimo = secoes[secoes.length - 1]
                    if (!ultimo || ultimo.nome !== f.secao) {
                      ultimo = { nome: f.secao, icone: f.secaoIcone, campos: [] }
                      secoes.push(ultimo)
                    }
                    ultimo.campos.push(f)
                  })
                  const renderCampo = (field) => (
                    <div
                      key={field.key}
                      className="ios-form-row"
                      /*
                        A DICA ZERAVA O CAMPO.
                        Achado em 08/09/2026 em Chips: o ICCID, que e o unico
                        campo obrigatorio do chip, media ZERO de largura. O
                        valor entrava por teclado fisico e por colagem, mas nao
                        havia onde clicar — a pessoa via a dica em cinza no
                        lugar do campo e concluia que o formulario estava
                        travado.
                        A causa e a soma de duas coisas certas: `.ios-form-row`
                        e um flex que NAO quebra, e a dica e um irmao com
                        `width: 100%`. Ela toma a linha inteira, e o input, que
                        tem `min-width: 0` (posto para o <select> nao estourar
                        o modal em Montar Veiculo), aceita encolher ate sumir.
                        Sem o `wrap` a dica so cabe expulsando o campo.
                      */
                      style={field.ajuda ? { flexWrap: 'wrap' } : undefined}
                    >
                      {/*
                        O asterisco. 44 campos do painel declaram `required: true`
                        e NENHUM mostrava isso — o formulario sabia o que era
                        obrigatorio e nao contava. Quem salvava vazio descobria
                        pela recusa do servidor, que e o pior lugar para aprender
                        a regra. O `required` do HTML ja estava no input e nao
                        salva: o Salvar e um `onClick`, entao o navegador nunca
                        chega a validar.
                      */}
                      <label>{field.label}{field.required && ' *'}</label>
                      {/*
                        `busca` para lista que não cabe num <select>.

                        Nasceu em 10/09/2026: o formulário de Fatura pedia
                        `ID Cliente` como NÚMERO, e o painel não mostra o id do
                        cliente em lugar nenhum — nem na lista, nem no detalhe,
                        nem na exportação. Quem tentava faturar tinha de
                        adivinhar; errando, a chave estrangeira barrava e a
                        resposta era "Estamos passando por uma instabilidade".

                        A peça já existia: `SeletorComBusca`, escrita para a
                        tela de Ordens de Serviço pelo mesmo motivo (110
                        clientes e 403 veículos não cabem numa lista rolável).
                        Aqui ela passa a valer para toda tela montada por
                        CrudPage.
                      */}
                      {field.type === 'busca' ? (
                        <SeletorComBusca
                          /* CrudPage fala {value,label}; SeletorComBusca fala
                             {valor,rotulo}. A tradução mora aqui, num lugar só. */
                          itens={opcoesDoCampo(field).map(o => ({
                            valor: o.value, rotulo: o.label, detalhe: o.detalhe,
                          }))}
                          valor={leiaCampo(formData, field.key) ?? ''}
                          obrigatorio={field.required}
                          placeholder={field.placeholder || 'Digite para buscar'}
                          vazio={field.vazio || 'Nenhum resultado'}
                          aoEscolher={(v) => {
                            handleField(field.key, v)
                            if (field.aoEscolher) {
                              const extra = field.aoEscolher(v, formData)
                              if (extra) setFormData(prev => ({ ...prev, ...extra }))
                            }
                          }}
                        />
                      ) : field.type === 'select' ? (
                        <select
                          value={leiaCampo(formData, field.key) || ''}
                          onChange={e => {
                            // O item de criar nao e um valor: e uma acao. Se
                            // fosse gravado no formulario, salvar sem passar
                            // pelo modal deixaria a literal `__criar__` no
                            // campo.
                            if (e.target.value === VALOR_CRIAR_OPCAO) {
                              abrirCriacaoDeOpcao(field)
                              return
                            }
                            handleField(field.key, e.target.value)
                            // Escolher um traz junto o que o cadastro ja sabe:
                            // o pacote de dados carrega o proprio valor, por
                            // exemplo. `aoEscolher` recebe o formulario atual
                            // para poder NAO sobrescrever o que foi digitado a
                            // mao — quem preencheu um valor diferente do
                            // tabelado tinha motivo.
                            if (field.aoEscolher) {
                              const extra = field.aoEscolher(e.target.value, formData)
                              if (extra) setFormData(prev => ({ ...prev, ...extra }))
                            }
                          }}
                        >
                          <option value="">Selecione</option>
                          {opcoesDoCampo(field).map(opt => (
                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                          ))}
                          {field.criarOpcao && (
                            <option value={VALOR_CRIAR_OPCAO}>
                              {field.criarOpcao.rotulo || '+ Criar novo'}
                            </option>
                          )}
                        </select>
                      ) : field.type === 'multi-select' ? (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, padding: '8px 0' }}>
                          {(field.endpoint ? (dynamicOptions[field.key] || []) : (field.options || [])).map(opt => {
                            const csv = String(leiaCampo(formData, field.key) || '')
                            const selected = csv.split(',').map(s => s.trim()).filter(Boolean).includes(opt.label)
                            return (
                              <button className="ios-btn"
                                key={opt.value}
                                type="button"
                                onClick={() => {
                                  const list = csv.split(',').map(s => s.trim()).filter(Boolean)
                                  const next = selected ? list.filter(x => x !== opt.label) : [...list, opt.label]
                                  handleField(field.key, next.join(','))
                                }}
                                style={{ borderRadius: 999, fontWeight: 600, cursor: 'pointer',
                                  border: selected ? '1px solid var(--color-blue)' : '1px solid var(--color-separator)',
                                  background: selected ? 'rgba(0,122,255,0.1)' : 'var(--color-bg-elevated, #fff)',
                                  color: selected ? 'var(--color-blue)' : 'var(--color-text)',
                                  transition: 'all 0.12s' }}
                              >
                                {opt.label}
                              </button>
                            )
                          })}
                        </div>
                      ) : field.type === 'textarea' ? (
                        <textarea
                          placeholder={field.placeholder || field.label}
                          value={leiaCampo(formData, field.key) || ''}
                          onChange={e => handleField(field.key, e.target.value)}
                          rows={3}
                          style={{ width: '100%', resize: 'vertical', textTransform: lowercaseKeys.has(field.key) ? 'none' : 'uppercase' }}
                        />
                      ) : (
                        <input
                          type={field.type || 'text'}
                          placeholder={field.placeholder || field.label}
                          /* DATA VINDA DA API NAO ENTRA CRUA NUM `type="date"`.
                             Ela chega como ISO (`2026-10-26T00:00:00.000Z`) e o
                             navegador, em vez de reclamar, DESCARTA o valor e
                             desenha o campo vazio — a pessoa ve "dd/mm/aaaa" e
                             conclui que a data nao foi salva, com a data no
                             banco. Nas telas em que ela e obrigatoria (fatura,
                             despesa) e pior: o `required` do HTML reprova o
                             campo vazio e a edicao inteira trava.
                             Medido em 06/10/2026 na Data de Compra do
                             rastreador. Ver `paraCampoDeData`. */
                          /* `field.type || 'text'`: campo sem tipo declarado
                             (nome, cidade, codigo...) cairia no PADRAO da
                             funcao, que e `date` — e seria cortado em 10
                             caracteres. Foi o que aconteceu em 06/10/2026. */
                          value={paraCampoDeData(leiaCampo(formData, field.key), field.type || 'text') || ''}
                          onChange={e => {
                            // `soDigitos` descarta a tecla nao numerica em vez
                            // de deixar digitar e reclamar depois. `maxLength`
                            // do HTML nao vale sozinho: colar texto o ignora em
                            // alguns navegadores, entao o corte e feito aqui.
                            let v = e.target.value
                            if (field.soDigitos) v = v.replace(/\D/g, '')
                            if (field.maxLength) v = v.slice(0, field.maxLength)
                            handleField(field.key, v)
                          }}
                          required={field.required}
                          /*
                            O GERENCIADOR DE SENHAS NAO PODE PREENCHER ESTE
                            FORMULARIO.
                            Achado em 08/09/2026: o modal de "Novo Usuário" abria
                            com o e-mail E a senha do ADMIN que esta com a sessao
                            aberta, oferecidos pelo navegador — sao um campo de
                            e-mail e um `type="password"` na MESMA origem em que
                            a pessoa tem login salvo, que e exatamente o par que
                            dispara o preenchimento.
                            Quem nao reparasse criaria um segundo usuario com a
                            propria credencial, e o formulario ainda pareceria
                            pronto — que e o que faz nao reparar.
                            `new-password` e o que o navegador respeita de
                            verdade num campo de senha; `off` sozinho e ignorado
                            por Chrome em campo de usuario ha anos.
                          */
                          autoComplete={field.type === 'password' ? 'new-password' : 'off'}
                          step={field.step}
                          maxLength={field.maxLength}
                          inputMode={field.soDigitos ? 'numeric' : undefined}
                          style={(!field.type || field.type === 'text') && !lowercaseKeys.has(field.key) ? { textTransform: 'uppercase' } : undefined}
                        />
                      )}
                      {field.ajuda && (
                        <div style={{
                          fontSize: 12, color: 'var(--color-text-secondary)',
                          marginTop: 4, textAlign: 'right',
                          // `flexBasis` e nao so `width`: e ele que manda a
                          // dica para a linha DE BAIXO em vez de disputar a
                          // de cima com o campo.
                          flexBasis: '100%',
                        }}>
                          {field.ajuda}
                        </div>
                      )}
                    </div>
                  )
                  if (!temSecoes) return <div className="ios-list">{campos.map(renderCampo)}</div>
                  return secoes.map((g, idx) => g.nome === null ? (
                    <div className="ios-list" key={`solta-${idx}`} style={{ marginTop: idx ? 12 : 0 }}>
                      {g.campos.map(renderCampo)}
                    </div>
                  ) : (
                    <div key={g.nome}>
                      {/* `secaoIcone` tambem aceita DESENHO, e nao so emoji.
                          Ate 07/10/2026 a linha era `${g.icone} ${g.nome}`:
                          interpolar um elemento de React numa string produz
                          "[object Object]", entao so emoji passava aqui. Emoji
                          nao aceita cor — no cabecalho cinza da secao, o 📞
                          saia vermelho e o 💳 amarelo, cada um puxando o olho
                          para um lado enquanto o texto ao lado e cinza. Com
                          `currentColor`, o desenho pertence ao cabecalho.
                          O `flex` e o que faz os dois casos conviverem: a
                          telas antigas, que mandam emoji, ele so troca o espaco
                          por um `gap`. */}
                      <div className="ios-list-header" style={{
                        marginTop: idx ? 12 : 0, paddingLeft: 4,
                        display: 'flex', alignItems: 'center', gap: 7,
                      }}>
                        {g.icone ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}>{g.icone}</span>
                        ) : null}
                        {g.nome}
                      </div>
                      <div className="ios-list" style={{ background: 'var(--color-surface-secondary)' }}>
                        {g.campos.map(renderCampo)}
                      </div>
                    </div>
                  ))
                })()}

                {/* Status (somente editar) - mesmo padrao do Clients.jsx */}
                {editing && hasStatusColumn && (
                  <div className="ios-list" style={{ marginTop: 12 }}>
                    <div className="ios-form-row">
                      <label>Status</label>
                      <select
                        value={formData.status || 'ativo'}
                        onChange={e => {
                          const novoStatus = e.target.value
                          const statusAtual = formData.status || 'ativo'
                          if (novoStatus !== 'ativo' && novoStatus !== statusAtual) {
                            setActionType('inactivate')
                            setActionItem({ ...editing, _novoStatus: novoStatus })
                            setMotivoTipo('')
                            setMotivoDetalhe('')
                            setShowActionModal(true)
                          } else {
                            setFormData(prev => ({ ...prev, status: novoStatus }))
                          }
                        }}
                      >
                        {opcoesDeStatusDoRegistro(editing && editing.status).map(o => (
                          <option key={o.value} value={o.value}>{String(o.label).toUpperCase()}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </form>

              {/* Botao Reativar - aparece ao editar item nao-ativo */}
              {/* So faz sentido onde "ativo" E um dos estados. Em Rastreadores ele
                  aparecia sobre um aparelho em estoque, e reativar ali gravava
                  um estado que nenhum cartao conta. */}
              {editing && hasStatusColumn && editing.status && editing.status !== 'ativo' &&
                opcoesDeStatusDoRegistro(editing.status).some(o => o.value === 'ativo') && (
                <div style={{ marginTop: 16 }}>
                  <button
                    className="ios-btn"
                    style={{ width: '100%',
                      background: 'rgba(52,199,89,0.1)', color: 'var(--color-green)',
                      border: '1px solid rgba(52,199,89,0.3)', borderRadius: 10, fontWeight: 600 }}
                    onClick={() => openAction('reactivate', editing)}
                    type="button"
                  >
                    Reativar
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Criar a opcao que falta, por cima do formulario.
        *
        * `ios-modal-overlay--acima`: sem isso o mini-modal nasce ATRAS do
        * formulario que o abriu, e o clique cai no que esta embaixo.
        *
        * O formulario de tras continua montado de proposito — o que ja foi
        * digitado nele tem de estar la quando este fechar. Era exatamente o
        * que se perdia mandando a pessoa para a tela de Modelos. */}
      {campoCriando && (
        <div className="ios-modal-overlay ios-modal-overlay--acima">
          <div className="ios-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 420 }}>
            <div className="ios-modal-header">
              <button
                className="ios-btn ios-btn-plain"
                type="button"
                onClick={() => setCampoCriando(null)}
              >
                Cancelar
              </button>
              <h2>{campoCriando.criarOpcao?.titulo || 'Novo'}</h2>
              <button
                className="ios-btn ios-btn-plain"
                style={{ fontWeight: 600 }}
                onClick={salvarNovaOpcao}
                disabled={salvandoOpcao}
                type="button"
              >
                {salvandoOpcao ? '...' : 'Criar'}
              </button>
            </div>
            <div className="ios-modal-body">
              {campoCriando.criarOpcao?.ajuda && (
                <p style={{ fontSize: 13, color: 'var(--color-text-secondary)', margin: '0 0 14px' }}>
                  {campoCriando.criarOpcao.ajuda}
                </p>
              )}
              {erroNovaOpcao && (
                <div style={{
                  padding: '10px 14px', marginBottom: 16,
                  background: 'rgba(255,59,48,0.08)', borderRadius: 8,
                  fontSize: 14, color: 'var(--color-red)',
                }}>
                  {erroNovaOpcao}
                </div>
              )}
              <form onSubmit={salvarNovaOpcao}>
                <div className="ios-list">
                  {(campoCriando.criarOpcao?.campos || []).map(c => (
                    <div key={c.key} className="ios-form-row">
                      <label>{c.label}{c.required && ' *'}</label>
                      {c.type === 'select' ? (
                        <select
                          value={dadosNovaOpcao[c.key] || ''}
                          onChange={e => setDadosNovaOpcao(prev => ({ ...prev, [c.key]: e.target.value }))}
                        >
                          <option value="">Selecione</option>
                          {(c.options || []).map(o => (
                            <option key={o.value} value={o.value}>{o.label}</option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          value={dadosNovaOpcao[c.key] || ''}
                          placeholder={c.placeholder || ''}
                          autoFocus={c.required}
                          onChange={e => {
                            setDadosNovaOpcao(prev => ({ ...prev, [c.key]: aplicarCaixa(e.target.value, c.caixa) }))
                          }}
                        />
                      )}
                    </div>
                  ))}
                </div>
                <button type="submit" style={{ display: 'none' }} />
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
