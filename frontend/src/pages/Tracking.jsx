import { useState, useEffect, useCallback } from 'react'
import { rotuloDoTipo } from '../utils/tipoDoVeiculo'
import IconeDoVeiculo from '../components/IconeDoVeiculo'
import MapaDispositivos from '../components/MapaDispositivos'
import api from '../services/api'
import { ignicaoTexto, ignicaoClasse } from '../utils/formatting'
import PageHeader from '../components/PageHeader'
import PageSizeSelect, { lerPorPaginaSalvo, salvarPorPagina } from '../components/PageSizeSelect'

const MAX_MAP_DEVICES = 10

/**
 * Frescor das posições.
 *
 * Um mapa parado tem exatamente a mesma cara de um mapa atual — foi assim que
 * esta tela passou dois dias mostrando onde os veículos estavam anteontem, sem
 * nada avisando. A rotina automática busca posições a cada 120s; quando ela
 * falha (plataforma fora do ar, credencial vencida, worker desligado) o mapa
 * volta a envelhecer em silêncio. Estes limites existem para que isso apareça.
 *
 * `updated_at` é quando NÓS gravamos a posição, não a hora do aparelho. É ele
 * que responde "a sincronização está viva?". Um veículo desligado há uma
 * semana tem `data_hora` antiga e `updated_at` recente — e está tudo certo.
 */
const FRESCOR_EM_DIA_MIN = 5
const FRESCOR_ATRASADO_MIN = 30

/** Com que frequência a tela busca posições novas, em ms. */
const INTERVALO_RECARGA_MS = 60_000
/** Com que frequência o rótulo "há X min" é recalculado, em ms. */
const INTERVALO_RELOGIO_MS = 30_000

/**
 * Tipos de evento da plataforma (Traccar) traduzidos para o português.
 *
 * A tabela `tracking_events` guarda o CÓDIGO cru da plataforma — `ignitionOn`,
 * `deviceOverspeed`, `geofenceEnter`. A tela mostrava esse código em inglês, e
 * quem investiga "o que aconteceu com o carro" lia jargão. Medido na APOLLOSAT
 * em 30/09/2026: os sete tipos abaixo cobrem 7.678 eventos reais.
 *
 * Fallback é o próprio código: um tipo novo da plataforma aparece legível
 * (ainda que em inglês) em vez de sumir — traduzir escondendo o desconhecido
 * seria pior que mostrá-lo cru.
 */
const ROTULO_DE_EVENTO = {
  ignitionOn: 'Ignição ligada',
  ignitionOff: 'Ignição desligada',
  deviceOverspeed: 'Excesso de velocidade',
  deviceMoving: 'Em movimento',
  deviceStopped: 'Parado',
  deviceOnline: 'Comunicando',
  deviceOffline: 'Sem comunicação',
  deviceUnknown: 'Status desconhecido',
  deviceInactive: 'Inativo',
  geofenceEnter: 'Entrou na cerca',
  geofenceExit: 'Saiu da cerca',
  deviceFuelDrop: 'Queda de combustível',
  deviceFuelIncrease: 'Abastecimento',
  commandResult: 'Resposta de comando',
  queuedCommandSent: 'Comando enviado',
  maintenance: 'Manutenção',
  textMessage: 'Mensagem',
  driverChanged: 'Troca de motorista',
  media: 'Mídia',
  alarm: 'Alarme',
}

/**
 * Subtipos de alarme que ainda chegam com o código cru em `descricao`
 * (a maioria já vem em PT: "Bateria Baixa", "Vibrando"). Só os que faltam.
 */
const ROTULO_DE_ALARME = {
  powerCut: 'corte de energia',
  removing: 'violação/remoção',
  sos: 'SOS (pânico)',
  tow: 'reboque',
  lowBattery: 'bateria baixa',
  overspeed: 'excesso de velocidade',
}

function rotuloDeEvento(tipo) {
  if (!tipo) return 'evento'
  return ROTULO_DE_EVENTO[tipo] || tipo
}

/* ── Ícones dos eventos (SVG inline, 20px, herdam a cor pelo `currentColor`) ──
 * Sem lib de UI no projeto: cada ícone é um traço simples, legível a 20px, que
 * diz de relance a NATUREZA do evento. É isso que separa "li a lista" de
 * "bati o olho e entendi" — um alarme vermelho salta antes de qualquer texto. */
const Svg = (props) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...props} />
)
const IconeAlarme = () => <Svg><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" /><line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" /></Svg>
const IconeIgnicaoOn = () => <Svg><circle cx="12" cy="12" r="9" /><polyline points="9 12 11 14 15 10" /></Svg>
const IconeIgnicaoOff = () => <Svg><circle cx="12" cy="12" r="9" /><line x1="12" y1="7" x2="12" y2="12" /></Svg>
const IconeVelocidade = () => <Svg><path d="M12 15a3 3 0 1 0 0-6" /><path d="M3.5 18a9 9 0 1 1 17 0" /><line x1="12" y1="12" x2="7" y2="9" /></Svg>
const IconeCerca = () => <Svg><path d="M21 10c0 6-9 12-9 12s-9-6-9-12a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></Svg>
const IconeSinal = () => <Svg><path d="M5 12.55a11 11 0 0 1 14 0" /><path d="M8.5 16.03a6 6 0 0 1 7 0" /><line x1="12" y1="20" x2="12.01" y2="20" /></Svg>
const IconePonto = () => <Svg><circle cx="12" cy="12" r="4" /></Svg>

/* ── Chave e cadeado: os dois estados que o cartao do veiculo responde ──
 *
 * Pedido do dono em 01/10/2026, depois de olhar um cartao com os chips
 * "Desligada" e "Desligado" lado a lado e perguntar: "o que esta desligado?".
 * A pergunta estava certa — os dois falavam da MESMA ignicao (o segundo era o
 * estado derivado dela) e nenhum dizia se o motor esta cortado.
 *
 * Desenho antes de palavra, porque sao duas perguntas diferentes que a palavra
 * sozinha nao separa: chave = o motor esta ligado, cadeado = o motor pode
 * ligar. A cor fecha a leitura de relance — azul/cinza para a ignicao,
 * VERMELHO para bloqueado, que e a unica das quatro situacoes que exige acao.
 */
const IconeChave = () => <Svg><circle cx="7.5" cy="15.5" r="4.5" /><path d="M10.7 12.3 21 2" /><path d="m17 6 3 3" /></Svg>
/* Os dois cadeados sao EMOJI, e nao SVG — e a razao e medida, nao gosto.
 *
 * O desenho vetorial foi tentado duas vezes. Na primeira, os dois tinham o
 * mesmo corpo vazado e mudava so o fim do arco; na segunda, o fechado ganhou
 * corpo cheio. O dono olhou no celular as duas vezes e disse que continuavam
 * iguais — e estava certo: no tamanho em que o icone e visto, a parte que
 * distingue cadeado aberto de fechado e o ARCO, e ele cabe em um ou dois
 * pixels de traco. Ampliei os dois lado a lado para conferir antes de insistir
 * uma terceira vez.
 *
 * O emoji ja vem com a forma inteira resolvida: o 🔓 tem o arco deslocado para
 * fora, o 🔒 tem o arco pousado, e isso se le de relance sem depender de
 * espessura de traco. A cor semantica continua no TEXTO do chip (vermelho em
 * "Bloqueado"), que e o que o padrao da casa pede. */
const IconeCadeadoFechado = () => <span style={{ fontSize: 13, lineHeight: 1 }}>🔒</span>
const IconeCadeadoAberto = () => <span style={{ fontSize: 13, lineHeight: 1 }}>🔓</span>
/**
 * Quando a posicao chegou, por extenso.
 *
 * O cartao ja dizia "ha 3 min", e isso responde "esta fresco?" — nao responde
 * "de quando e". Sao perguntas diferentes: a primeira serve para confiar no
 * dado agora, a segunda para conferir contra o que o cliente conta ao
 * telefone ("ele passou aqui as 14h30"). Pedido do dono em 01/10/2026.
 */
function quandoPorExtenso(iso) {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleString('pt-BR', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  })
}

/**
 * Traduz o `tipo` cru num par (cor semântica, ícone). A cor é o que faz a lista
 * "sentir": vermelho = perigo (alarme), verde = ligou, laranja = atenção
 * (velocidade), azul = lugar (cerca), cinza = rotina/conectividade.
 */
function visualDoEvento(tipo) {
  switch (tipo) {
    case 'alarm':            return { cor: 'var(--color-red)',    Icone: IconeAlarme }
    case 'ignitionOn':       return { cor: 'var(--color-green)',  Icone: IconeIgnicaoOn }
    case 'ignitionOff':      return { cor: 'var(--color-text-secondary)', Icone: IconeIgnicaoOff }
    case 'deviceOverspeed':  return { cor: 'var(--color-orange)', Icone: IconeVelocidade }
    case 'geofenceEnter':
    case 'geofenceExit':     return { cor: 'var(--color-blue)',   Icone: IconeCerca }
    case 'deviceOffline':
    case 'deviceOnline':
    case 'deviceUnknown':
    case 'deviceInactive':   return { cor: 'var(--color-text-secondary)', Icone: IconeSinal }
    case 'deviceMoving':
    case 'deviceStopped':    return { cor: 'var(--color-blue)',   Icone: IconePonto }
    default:                 return { cor: 'var(--color-blue)',   Icone: IconePonto }
  }
}

/** Um `rgba` translúcido a partir do token, para o fundo do badge do ícone. */
const FUNDO_DO_EVENTO = {
  'var(--color-red)': 'rgba(255,59,48,0.12)',
  'var(--color-green)': 'rgba(52,199,89,0.14)',
  'var(--color-orange)': 'rgba(255,149,0,0.14)',
  'var(--color-blue)': 'rgba(0,122,255,0.12)',
  'var(--color-text-secondary)': 'rgba(142,142,147,0.14)',
}

/**
 * Agrupa os eventos por dia — "Hoje", "Ontem" ou a data — para a lista contar
 * uma história em vez de derramar 200 linhas iguais. A ordem já vem
 * decrescente do backend; preservamos.
 */
function agruparEventosPorDia(eventos) {
  const grupos = []
  let atual = null
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0)
  const ontem = new Date(hoje); ontem.setDate(ontem.getDate() - 1)
  for (const ev of eventos) {
    const iso = ev.data_hora || ev.created_at
    const d = iso ? new Date(iso) : null
    let rotulo = 'Sem data'
    if (d && !Number.isNaN(d.getTime())) {
      const dia = new Date(d); dia.setHours(0, 0, 0, 0)
      if (dia.getTime() === hoje.getTime()) rotulo = 'Hoje'
      else if (dia.getTime() === ontem.getTime()) rotulo = 'Ontem'
      else rotulo = d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' })
    }
    if (!atual || atual.rotulo !== rotulo) {
      atual = { rotulo, itens: [] }
      grupos.push(atual)
    }
    atual.itens.push(ev)
  }
  return grupos
}

/**
 * Detalhe legível do evento a partir de `descricao`.
 *
 * Remove o "alarme: " redundante (o rótulo em negrito já diz "Alarme") e
 * traduz o punhado de subtipos que ainda vêm em inglês. Devolve `null` quando
 * a descrição não acrescenta nada além do que o rótulo já mostra — é o caso de
 * `ignitionOn`, onde `descricao === tipo`.
 */
function detalheDoEvento(ev) {
  const desc = ev.descricao
  if (!desc || desc === ev.tipo) return null
  const semPrefixo = desc.replace(/^alarme:\s*/i, '')
  const traduzido = ROTULO_DE_ALARME[semPrefixo] || semPrefixo
  return traduzido
}

function minutosDesde(iso, agora) {
  if (!iso) return null
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return null
  return Math.max(0, Math.floor((agora - t) / 60000))
}

function textoDeIdade(minutos) {
  if (minutos === null) return 'sem data'
  if (minutos < 1) return 'agora há pouco'
  if (minutos < 60) return `há ${minutos} min`
  const horas = Math.floor(minutos / 60)
  if (horas < 24) return `há ${horas} h`
  const dias = Math.floor(horas / 24)
  return `há ${dias} dia${dias > 1 ? 's' : ''}`
}

/**
 * Estado da sincronização, a partir da posição gravada mais recentemente.
 * A rota já devolve ordenado por `updated_at` desc, mas o máximo é calculado
 * aqui para não depender dessa ordem continuar valendo.
 */
function frescorDasPosicoes(positions, agora) {
  if (positions.length === 0) return null

  const maisRecente = positions.reduce((maior, p) => {
    const t = p.updated_at ? new Date(p.updated_at).getTime() : 0
    return t > maior ? t : maior
  }, 0)
  if (!maisRecente) return null

  const minutos = minutosDesde(new Date(maisRecente).toISOString(), agora)
  if (minutos <= FRESCOR_EM_DIA_MIN) {
    return { nivel: 'ok', cor: 'var(--color-green)', rotulo: 'Posições em dia', minutos }
  }
  if (minutos <= FRESCOR_ATRASADO_MIN) {
    return { nivel: 'atraso', cor: 'var(--color-orange)', rotulo: 'Posições atrasando', minutos }
  }
  return { nivel: 'parado', cor: 'var(--color-red)', rotulo: 'Posições PARADAS', minutos }
}

/**
 * Estado do veículo cruzando ignição e velocidade — a leitura que o operador
 * faz de cabeça ("tá andando? tá parado? desligado?"). Usado no cartão da lista
 * e no Detalhe, para os dois contarem a mesma história com a mesma cor.
 */
function estadoDoVeiculo(ign, vel) {
  if (ign === 1 || ign === true) {
    return (vel && vel > 0)
      ? { txt: 'Em movimento', cor: 'var(--color-green)' }
      : { txt: 'Ligado, parado', cor: 'var(--color-orange)' }
  }
  if (ign === 0 || ign === false) return { txt: 'Desligado', cor: 'var(--color-text-secondary)' }
  return { txt: 'Sem info', cor: 'var(--color-text-secondary)' }
}

export default function Tracking() {
  const [positions, setPositions] = useState([])
  const [loading, setLoading] = useState(true)
  const [status, setStatus] = useState(null)
  const [selected, setSelected] = useState([])
  const [showMap, setShowMap] = useState(false)
  const [search, setSearch] = useState('')
  const [porPagina, setPorPagina] = useState(lerPorPaginaSalvo)
  const [pagina, setPagina] = useState(1)

  // Relógio próprio. Sem ele o rótulo "há 2 min" congelaria junto com a aba
  // aberta e continuaria dizendo "2 min" uma hora depois — a mesma mentira que
  // o indicador existe para evitar.
  const [agora, setAgora] = useState(() => Date.now())

  /**
   * Eventos do rastreador — `GET /tracking/events`.
   *
   * A rota existia e nenhuma tela a chamava (achado em 25/08/2026 pela guarda
   * de contrato de rotas). É a única leitura de `tracking_events` no sistema:
   * ignição, alarme, cerca virada, bateria. Sem ela, o operador vê ONDE o
   * veículo está e nunca vê O QUE aconteceu com ele — que é a pergunta que
   * vem logo depois de "o cliente ligou reclamando".
   */
  /**
   * Detalhe e Eventos abrem em MODAL, e não em cartão no topo da página.
   *
   * ─── O defeito que originou ───────────────────────────────────────────
   *
   * Filmado no celular em 29/09/2026, na APOLLOSAT (413 veículos): o operador
   * rola a lista, toca em "Detalhe" ou "Eventos" numa linha lá embaixo, e a
   * tela NÃO MUDA — 23 segundos de vídeo, nenhum pixel diferente. Os dois
   * botões pareciam mortos.
   *
   * Eles funcionavam. O painel nascia como cartão no COMEÇO da página, antes
   * do status e da tabela, e ninguém rolava a página de volta para ele. Pior:
   * o Chrome ancora a rolagem quando conteúdo entra acima da área visível,
   * então nem o solavanco que denunciaria a inserção aparecia. Resposta que
   * chega fora do campo de visão é indistinguível de botão quebrado — e o
   * custo foi um chamado de defeito sobre código que estava certo.
   *
   * O modal aparece onde a pessoa está olhando, em qualquer rolagem, e no
   * toque vira sheet de tela cheia (ver `@media` de toque no cupertino.css).
   * `aberto` é separado dos dados de propósito: o modal sobe no gesto, com
   * "Carregando...", em vez de esperar a resposta da API para dar sinal de
   * vida — que é a mesma falha vista de outro ângulo.
   */
  const [eventos, setEventos] = useState(null)
  const [eventosDe, setEventosDe] = useState(null)
  const [eventosAberto, setEventosAberto] = useState(false)
  const [carregandoEventos, setCarregandoEventos] = useState(false)
  // `meta` da API (total, page, last_page). A API pagina de 20 em 20; sem o
  // total real o cabeçalho dizia "(20)" para um veículo com 200 eventos, e não
  // havia como ver os mais antigos. Guardamos o meta e anexamos página a página.
  const [eventosMeta, setEventosMeta] = useState(null)
  const [carregandoMais, setCarregandoMais] = useState(false)

  /** Detalhe da última posição de UM veículo — `GET /tracking/positions/:id`. */
  const [detalhe, setDetalhe] = useState(null)
  const [detalheAberto, setDetalheAberto] = useState(false)
  // A posição da LINHA clicada. A rota `/positions/:id` traz placa e modelo,
  // mas não o cliente — e o cliente é quem o operador procura. Guardamos a
  // linha para completar o cabeçalho sem uma segunda chamada.
  const [detalheDe, setDetalheDe] = useState(null)

  useEffect(() => {
    Promise.all([
      api.get('/tracking/status').then(r => r.data.data).catch(() => null),
      api.get('/tracking/positions').then(r => r.data.data || []).catch(() => []),
    ]).then(([st, pos]) => {
      setStatus(st)
      setPositions(pos)
    }).finally(() => setLoading(false))
  }, [])

  // Busca posições sem piscar a tela. Usada pela recarga automática; o botão
  // "Atualizar" mostra o estado de carregando porque ali o usuário pediu e
  // espera retorno visível.
  const buscarPosicoes = useCallback(async () => {
    try {
      const r = await api.get('/tracking/positions')
      setPositions(r.data.data || [])
    } catch {
      // Falha de rede não pode limpar o que está na tela: o indicador de
      // frescor vai envelhecer sozinho e denunciar que parou de atualizar.
    }
    setAgora(Date.now())
  }, [])

  useEffect(() => {
    const recarga = setInterval(buscarPosicoes, INTERVALO_RECARGA_MS)
    const relogio = setInterval(() => setAgora(Date.now()), INTERVALO_RELOGIO_MS)
    return () => { clearInterval(recarga); clearInterval(relogio) }
  }, [buscarPosicoes])

  /**
   * Eventos, do veículo escolhido ou de todos.
   *
   * `vehicle_id` é opcional na rota, e a diferença importa: sem ele a lista é
   * do tenant inteiro (o que aconteceu hoje), com ele é a linha do tempo
   * daquele veículo (o que aconteceu com ESTE carro).
   */
  async function verEventos(pos) {
    setEventosAberto(true)
    setEventos(null)
    setEventosMeta(null)
    setCarregandoEventos(true)
    setEventosDe(pos ?? null)
    try {
      const params = { page: 1 }
      if (pos?.vehicle_id) params.vehicle_id = pos.vehicle_id
      const r = await api.get('/tracking/events', { params })
      setEventos(r.data.data || [])
      setEventosMeta(r.data.meta || null)
    } catch {
      setEventos([])
    } finally {
      setCarregandoEventos(false)
    }
  }

  // Anexa a próxima página à lista aberta, sem reabrir o modal e sem perder o
  // que já está na tela. A ordem (data_hora DESC) se mantém porque o backend
  // sempre devolve os mais recentes primeiro e nós só empilhamos ao fim.
  async function carregarMaisEventos() {
    if (!eventosMeta || carregandoMais) return
    const proxima = eventosMeta.page + 1
    if (proxima > eventosMeta.last_page) return
    setCarregandoMais(true)
    try {
      const params = { page: proxima }
      if (eventosDe?.vehicle_id) params.vehicle_id = eventosDe.vehicle_id
      const r = await api.get('/tracking/events', { params })
      setEventos(prev => [...(prev || []), ...(r.data.data || [])])
      setEventosMeta(r.data.meta || null)
    } catch {
      // Silêncio: o botão continua na tela para tentar de novo.
    } finally {
      setCarregandoMais(false)
    }
  }

  function fecharEventos() {
    setEventosAberto(false)
    setEventos(null)
    setEventosMeta(null)
    setEventosDe(null)
  }

  async function verDetalhe(pos) {
    setDetalheAberto(true)
    setDetalhe(null)
    setDetalheDe(pos ?? null)
    // Posição sem `vehicle_id` existe: o rastreador reporta antes de ser
    // montado num veículo do cadastro. Antes o clique era ENGOLIDO aqui, sem
    // nada na tela — o mesmo sintoma de botão morto, por outra causa. Quem
    // não pode responder ainda deve pelo menos dizer por quê.
    if (!pos?.vehicle_id) {
      setDetalhe({ erro: 'Esta posição ainda não está ligada a um veículo do cadastro.' })
      return
    }
    try {
      const r = await api.get(`/tracking/positions/${pos.vehicle_id}`)
      setDetalhe(r.data.data)
    } catch (err) {
      setDetalhe({ erro: err.response?.data?.message || 'Posição não encontrada.' })
    }
  }

  function fecharDetalhe() {
    setDetalheAberto(false)
    setDetalhe(null)
    setDetalheDe(null)
  }

  // Abre o modal de eventos deste veículo a partir do Detalhe, fechando o
  // Detalhe — dois cartões sobrepostos brigariam pelo mesmo espaço.
  function verEventosDoDetalhe() {
    const alvo = detalheDe
    fecharDetalhe()
    if (alvo) verEventos(alvo)
  }

  function refresh() {
    setLoading(true)
    buscarPosicoes().finally(() => setLoading(false))
  }

  function toggleSelect(pos) {
    setSelected(prev => {
      const exists = prev.find(p => p.id === pos.id || (p.placa && p.placa === pos.placa))
      if (exists) return prev.filter(p => p !== exists)
      if (prev.length >= MAX_MAP_DEVICES) return prev
      return [...prev, pos]
    })
  }

  function isSelected(pos) {
    return selected.some(p => p.id === pos.id || (p.placa && p.placa === pos.placa))
  }

  function openMap() {
    if (selected.length === 0) return
    setShowMap(true)
  }

  const filtered = positions.filter(p => {
    if (!search) return true
    const s = search.toLowerCase()
    return (p.placa || '').toLowerCase().includes(s) ||
      (p.veiculo_modelo || '').toLowerCase().includes(s) ||
      (p.client_nome || '').toLowerCase().includes(s)
  })

  /**
   * A lista é PAGINADA, como as outras do painel.
   *
   * Medido na tela em 05/10/2026: com 140 veículos a página ficou com 11.312px
   * de altura — doze telas. A APOLLOSAT tem 413, o que daria por volta de
   * 33.000px: trinta e cinco telas de rolagem para chegar ao rodapé, e um
   * navegador montando 413 cartões a cada recarga automática (que acontece
   * sozinha, a cada 2 minutos).
   *
   * Paginação no NAVEGADOR, e não na API, de propósito: `/tracking/positions`
   * devolve a frota inteira numa resposta só, e é dela que saem o indicador de
   * frescor do topo e a busca por placa. Paginar no servidor faria a busca só
   * enxergar a página atual — procurar uma placa que está na página 7 não
   * acharia nada, que é pior do que rolar.
   */
  const porPaginaValido = Math.max(1, porPagina)
  const ultimaPagina = Math.max(1, Math.ceil(filtered.length / porPaginaValido))
  // A recarga automática pode ENCOLHER a lista (veículo que saiu, busca nova).
  // Sem este travamento a pessoa ficaria numa página que deixou de existir,
  // olhando uma grade vazia com o contador dizendo que há 140 veículos.
  const paginaAtual = Math.min(pagina, ultimaPagina)
  const inicio = (paginaAtual - 1) * porPaginaValido
  const exibidos = filtered.slice(inicio, inicio + porPaginaValido)

  const selectedWithCoords = selected.filter(p => p.latitude && p.longitude)
  const frescor = frescorDasPosicoes(positions, agora)

  return (
    <div>
      <PageHeader
        title="Mapa / Posições"
        icon="📍"
        color="blue"
        subtitle="Onde cada veículo estava na última posição recebida."
        right={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {selected.length > 0 && (
              <button className="ios-btn ios-btn-primary ios-btn-sm" onClick={openMap}>
                🗺️ Ver no mapa ({selected.length}/{MAX_MAP_DEVICES})
              </button>
            )}
            <button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={() => verEventos(null)} disabled={carregandoEventos}>
              {carregandoEventos ? 'Carregando...' : '🚨 Eventos'}
            </button>
            <button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={refresh}>Atualizar</button>
          </div>
        }
      />

      {(status || frescor) && (
        <div className="ios-card" style={{ padding: 16, marginBottom: 16, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          {status && (
            <>
              <span className={`ios-badge ${status.connected ? 'ios-badge-green' : 'ios-badge-red'}`}>
                {status.connected ? 'Traccar Conectado' : 'Traccar Desconectado'}
              </span>
              <span style={{ fontSize: 14, color: 'var(--color-text-secondary)' }}>{status.message}</span>
            </>
          )}

          {frescor && (
            <div style={{
              display: 'flex', alignItems: 'center', gap: 8, marginLeft: 'auto',
              padding: '6px 12px', borderRadius: 8,
              background: frescor.nivel === 'ok' ? 'rgba(52,199,89,0.10)'
                : frescor.nivel === 'atraso' ? 'rgba(255,149,0,0.12)' : 'rgba(255,59,48,0.12)',
            }}>
              <span style={{ width: 9, height: 9, borderRadius: 5, background: frescor.cor, flexShrink: 0 }} />
              <span style={{ fontSize: 14, fontWeight: 600, color: frescor.cor }}>{frescor.rotulo}</span>
              <span style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
                última {textoDeIdade(frescor.minutos)}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Só aparece quando há motivo: mapa parado é o defeito que esta tela
          precisa denunciar, e o operador tem que saber onde olhar. */}
      {frescor?.nivel === 'parado' && (
        <div style={{
          padding: '12px 16px', marginBottom: 16, borderRadius: 10,
          background: 'rgba(255,59,48,0.08)', border: '1px solid rgba(255,59,48,0.25)',
          fontSize: 13, color: 'var(--color-text)', lineHeight: 1.6,
        }}>
          <strong style={{ color: 'var(--color-red)' }}>As posições abaixo não são as atuais.</strong>{' '}
          A última chegou {textoDeIdade(frescor.minutos)} e a busca automática roda a cada 2 minutos —
          ou seja, ela não está conseguindo falar com a plataforma de rastreamento.
          Confira o estado da rotina em <em>Gestão → Automações</em>, e a credencial em <em>Rastreamento → Sincronização</em>.
        </div>
      )}

      {selected.length > 0 && (
        <div style={{
          padding: '10px 14px', marginBottom: 12, borderRadius: 8,
          background: 'rgba(0,122,255,0.08)', fontSize: 14, color: 'var(--color-blue)',
          display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', alignItems: 'center',
        }}>
          <span>{selected.length} dispositivo{selected.length > 1 ? 's' : ''} selecionado{selected.length > 1 ? 's' : ''} (máximo {MAX_MAP_DEVICES})</span>
          <button
            className="ios-btn ios-btn-plain"
            style={{ color: 'var(--color-red)' }}
            onClick={() => setSelected([])}
          >
            Limpar seleção
          </button>
        </div>
      )}

      <div className="ios-search" style={{ marginBottom: 16 }}>
        <span className="ios-search-icon">🔍</span>
        {/* Busca nova volta para a primeira página: sem isso, quem estava na
            página 5 e digita uma placa cai numa página que o resultado filtrado
            não tem, e a tela responde com grade vazia a uma busca que achou. */}
        <input type="text" placeholder="Buscar por placa, modelo, cliente..." value={search} onChange={e => { setSearch(e.target.value); setPagina(1) }} />
      </div>

      {loading ? (
        <div className="ios-loading"><div className="ios-spinner" /></div>
      ) : filtered.length === 0 ? (
        <div className="ios-card">
          <div className="ios-empty">
            <div style={{ fontSize: 46, marginBottom: 10, lineHeight: 1 }}>📍</div>
            <div className="ios-empty-title">Nenhuma posição recebida</div>
            <div className="ios-empty-text">
              A posição vem da plataforma de rastreamento, não do RASTOR. Se a empresa está em
              {' '}modo <strong>manual</strong>, nada chega aqui; em modo API, confira a
              {' '}sincronização e se o rastreador está transmitindo.
            </div>
          </div>
        </div>
      ) : (
        // Grade de CARTÕES no lugar da tabela. A tabela mostrava latitude e
        // longitude como colunas — dois números que ninguém lê — e no celular
        // rolava de lado atrás delas. O cartão põe o que importa (placa,
        // estado com cor, endereço, frescor) e reflui: 1 coluna no telefone,
        // várias no desktop, sem rolagem horizontal.
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 12 }}>
          {exibidos.map((p, i) => {
            const sel = isSelected(p)
            const canSelect = sel || selected.length < MAX_MAP_DEVICES
            const estado = estadoDoVeiculo(p.ignicao, p.velocidade)
            const lat = Number(p.latitude)
            const lng = Number(p.longitude)
            const temCoords = Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0)
            const min = p.data_hora ? minutosDesde(new Date(p.data_hora).toISOString(), agora) : null
            // `Icone` e opcional: os chips de ignicao e bloqueio levam desenho,
            // o de velocidade nao precisa (a unidade ja o identifica).
            const chip = (texto, cor, Icone, titulo) => (
              <span title={titulo} style={{
                display: 'inline-flex', alignItems: 'center', gap: 5,
                fontSize: 12, fontWeight: 600, padding: '3px 9px', borderRadius: 'var(--radius-full)',
                color: cor || 'var(--color-text-secondary)',
                background: FUNDO_DO_EVENTO[cor] || 'var(--color-surface-tertiary)',
                whiteSpace: 'nowrap',
              }}>
                {Icone && <span style={{ display: 'flex', width: 15, height: 15 }} aria-hidden="true">
                  <Icone />
                </span>}
                {texto}
              </span>
            )
            return (
              <div
                key={i}
                onClick={() => canSelect && toggleSelect(p)}
                style={{
                  background: 'var(--color-surface)', borderRadius: 'var(--radius-lg)',
                  // Borda esquerda na cor do ESTADO (movimento/parado/desligado);
                  // a seleção para o mapa vira um anel azul por box-shadow, para
                  // não brigar com a borda de status.
                  borderLeft: `4px solid ${estado.cor}`,
                  boxShadow: sel ? '0 0 0 2px var(--color-blue)' : 'var(--shadow-card)',
                  padding: 14, paddingLeft: 16,
                  cursor: canSelect ? 'pointer' : 'not-allowed',
                  opacity: canSelect ? 1 : 0.55,
                  display: 'flex', flexDirection: 'column', gap: 10,
                }}
              >
                {/* Linha 1: placa + seleção + frescor */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  {/* O icone do TIPO antes da placa. Na APOLLOSAT, 87 dos 413
                      veiculos nao tem placa e o titulo do cartao e so
                      "Sem placa" — o desenho e o unico sinal, de relance, de
                      que aquilo e uma moto e nao um caminhao. */}
                  <IconeDoVeiculo veiculo={p} tamanho={20} style={{ flexShrink: 0 }}
                    title={[rotuloDoTipo(p), p.cor].filter(Boolean).join(' · ') || 'Tipo não informado'} />
                  <span style={{ fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.3 }}>{p.placa || 'Sem placa'}</span>
                  <span style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 12, color: 'var(--color-text-tertiary)', whiteSpace: 'nowrap' }}>
                      {min != null ? textoDeIdade(min) : ''}
                    </span>
                    <input
                      type="checkbox"
                      checked={sel}
                      disabled={!canSelect}
                      onChange={() => {}}
                      title="Selecionar para o mapa"
                      style={{ width: 18, height: 18, cursor: 'pointer', flexShrink: 0 }}
                    />
                  </span>
                </div>

                {/* Linha 2: modelo · cliente */}
                <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  <span style={{ textTransform: 'uppercase' }}>{p.veiculo_modelo || 'Modelo não informado'}</span>
                  {p.client_nome && <span> · {p.client_nome}</span>}
                </div>

                {/* Linha 3: endereço (coordenadas viram apoio) */}
                <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13 }}>
                  <span style={{ color: 'var(--color-blue)', flexShrink: 0, marginTop: 1 }}><IconeCerca /></span>
                  <span style={{ minWidth: 0 }}>
                    {p.endereco
                      ? <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', display: 'block' }}>{p.endereco}</span>
                      : <span style={{ fontFamily: 'monospace', fontSize: 12, color: 'var(--color-text-tertiary)' }}>
                          {temCoords ? `${lat.toFixed(5)}, ${lng.toFixed(5)}` : 'sem localização'}
                        </span>}
                  </span>
                </div>

                {/* Linha 4: chips de estado */}
                {/* Linha 4: chips de estado — IGNIÇÃO e BLOQUEIO, cada um com o
                    seu desenho. O chip de "estado" que havia aqui saiu: ele era
                    derivado da ignição e repetia a mesma informação com outra
                    palavra ("Desligada" + "Desligado"), que foi o que levou o
                    dono a perguntar qual das duas era qual. A cor do estado
                    continua na borda esquerda do cartão. */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {chip(
                    p.ignicao == null ? 'Ignição —' : (p.ignicao ? 'Ignição ligada' : 'Ignição desligada'),
                    p.ignicao ? 'var(--color-blue)' : 'var(--color-text-secondary)',
                    IconeChave,
                    p.ignicao == null ? 'O aparelho não informa a ignição' : undefined,
                  )}
                  {chip(`${p.velocidade ?? 0} km/h`)}
                  {chip(
                    p.bloqueio == null ? 'Bloqueio —' : (p.bloqueio ? 'Bloqueado' : 'Desbloqueado'),
                    p.bloqueio ? 'var(--color-red)' : 'var(--color-text-secondary)',
                    p.bloqueio ? IconeCadeadoFechado : IconeCadeadoAberto,
                    p.bloqueio == null
                      ? 'O aparelho não sabe responder se o motor está cortado'
                      : (p.bloqueio ? 'Motor cortado' : 'Motor livre'),
                  )}
                </div>

                {/* Quando a posição chegou. O "há 3 min" lá em cima diz se o
                    dado está fresco; esta linha diz DE QUANDO ele é — é o que
                    se confere contra o que o cliente conta por telefone. */}
                {quandoPorExtenso(p.data_hora) && (
                  <div style={{ fontSize: 12, color: 'var(--color-text-tertiary)' }}>
                    Última posição: {quandoPorExtenso(p.data_hora)}
                  </div>
                )}

                {/* Linha 5: ações. `stopPropagation` para o clique no botão não
                    marcar o veículo para o mapa. */}
                <div style={{ display: 'flex', gap: 8, marginTop: 2 }} onClick={(e) => e.stopPropagation()}>
                  <button className="ios-btn ios-btn-secondary ios-btn-sm" style={{ flex: 1 }} onClick={() => verDetalhe(p)}>Detalhe</button>
                  <button className="ios-btn ios-btn-secondary ios-btn-sm" style={{ flex: 1 }} onClick={() => verEventos(p)}>Eventos</button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Rodapé de paginação, no mesmo formato de Auditoria e Clientes: contador
          à esquerda, tamanho da página e navegação à direita. */}
      {!loading && filtered.length > 0 && (
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          gap: 12, flexWrap: 'wrap', marginTop: 14,
        }}>
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
            {inicio + 1}-{inicio + exibidos.length} de {filtered.length}
            {search && positions.length !== filtered.length && ` (de ${positions.length} no total)`}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <PageSizeSelect
              value={porPagina}
              onChange={(n) => { salvarPorPagina(n); setPorPagina(n); setPagina(1) }}
            />
            <button className="ios-btn ios-btn-secondary" disabled={paginaAtual <= 1}
              onClick={() => setPagina(Math.max(1, paginaAtual - 1))}>Anterior</button>
            <span style={{ fontSize: 13 }}>{paginaAtual} / {ultimaPagina}</span>
            <button className="ios-btn ios-btn-secondary" disabled={paginaAtual >= ultimaPagina}
              onClick={() => setPagina(paginaAtual + 1)}>Próxima</button>
          </div>
        </div>
      )}

      {/* ======== MODAL DETALHE ======== */}
      {detalheAberto && (
        <div className="ios-modal-overlay" onClick={fecharDetalhe}>
          <div className="ios-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 520 }}>
            <div className="ios-modal-header">
              <button className="ios-btn ios-btn-plain" onClick={fecharDetalhe}>Fechar</button>
              <h2>{detalhe?.placa || detalheDe?.placa || 'Veículo'}</h2>
              <span />
            </div>
            <div className="ios-modal-body" style={{ padding: 0 }}>
              {!detalhe ? (
                <div style={{ padding: 16 }}>
                  {/* Esqueleto: mapa + linha, a forma do que vem. */}
                  <div style={{ height: 200, borderRadius: 'var(--radius-md)', background: 'var(--color-surface-tertiary)', marginBottom: 16 }} />
                  <div style={{ height: 12, width: '50%', borderRadius: 6, background: 'var(--color-surface-tertiary)' }} />
                </div>
              ) : detalhe.erro ? (
                <div style={{ padding: 32, textAlign: 'center' }}>
                  <div style={{ color: 'var(--color-red)', fontWeight: 600, marginBottom: 4 }}>Sem posição</div>
                  <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>{detalhe.erro}</div>
                </div>
              ) : (() => {
                const lat = Number(detalhe.latitude)
                const lng = Number(detalhe.longitude)
                const temCoords = Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0)
                const ign = detalhe.ignicao
                const vel = detalhe.velocidade
                const min = detalhe.data_hora ? minutosDesde(new Date(detalhe.data_hora).toISOString(), agora) : null
                const tile = (rotulo, valor, cor) => (
                  <div style={{ flex: 1, background: 'var(--color-surface-secondary)', borderRadius: 'var(--radius-md)', padding: '10px 12px', textAlign: 'center', minWidth: 0 }}>
                    <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: 0.3, textTransform: 'uppercase', color: 'var(--color-text-tertiary)', marginBottom: 4 }}>{rotulo}</div>
                    <div style={{ fontWeight: 600, color: cor || 'var(--color-text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{valor}</div>
                  </div>
                )
                return (
                  <>
                    {/* O MAPA vem primeiro: numa tela de rastreamento, "onde
                        está" é a pergunta — mostrar dois números não responde,
                        um pino num mapa responde. */}
                    {temCoords ? (
                      <MapaDispositivos posicoes={[detalhe]} altura={200} />
                    ) : (
                      <div style={{ height: 120, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6, background: 'var(--color-surface-tertiary)', color: 'var(--color-text-tertiary)' }}>
                        <IconeCerca />
                        <span style={{ fontSize: 13 }}>Sem coordenadas para mapear</span>
                      </div>
                    )}

                    <div style={{ padding: 16 }}>
                      {(detalhe.veiculo_modelo || detalheDe?.veiculo_modelo || detalheDe?.client_nome) && (
                        <div style={{ marginBottom: 14 }}>
                          <div style={{ fontWeight: 600, textTransform: 'uppercase' }}>
                            {detalhe.veiculo_modelo || detalheDe?.veiculo_modelo || '—'}
                          </div>
                          {detalheDe?.client_nome && (
                            <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>{detalheDe.client_nome}</div>
                          )}
                        </div>
                      )}

                      {/* Chips de status: cor faz o estado saltar. O terceiro
                          era "Estado", derivado da ignição — dizia "Desligado"
                          ao lado de "Desligada" e não acrescentava nada. Deu
                          lugar ao BLOQUEIO, que é a outra pergunta de quem olha
                          a frota e que a tela não respondia em lugar nenhum. */}
                      <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
                        {tile('Ignição', ign == null ? '—' : (ign ? 'Ligada' : 'Desligada'), ign ? 'var(--color-blue)' : 'var(--color-text-secondary)')}
                        {tile('Velocidade', `${vel ?? 0} km/h`)}
                        {tile('Bloqueio', detalhe.bloqueio == null ? '—' : (detalhe.bloqueio ? 'Bloqueado' : 'Livre'),
                          detalhe.bloqueio ? 'var(--color-red)' : 'var(--color-text-secondary)')}
                      </div>

                      {/* Endereço em destaque; coordenadas viram apoio, não o
                          protagonista. */}
                      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '12px 14px', background: 'var(--color-surface-secondary)', borderRadius: 'var(--radius-md)', marginBottom: 10 }}>
                        <span style={{ color: 'var(--color-blue)', flexShrink: 0, marginTop: 1 }}><IconeCerca /></span>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 500 }}>
                            {detalhe.endereco || 'Endereço não informado pela plataforma'}
                          </div>
                          <div style={{ fontSize: 12, fontFamily: 'monospace', color: 'var(--color-text-tertiary)', marginTop: 2 }}>
                            {temCoords ? `${lat.toFixed(5)}, ${lng.toFixed(5)}` : 'sem coordenadas'}
                          </div>
                        </div>
                      </div>

                      {/* Quando reportou — relativo em destaque, exato ao lado. */}
                      <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 16 }}>
                        Atualizado {min != null ? textoDeIdade(min) : 'sem data'}
                        {detalhe.data_hora && (
                          <span style={{ color: 'var(--color-text-tertiary)' }}> · {new Date(detalhe.data_hora).toLocaleString('pt-BR')}</span>
                        )}
                      </div>

                      <button className="ios-btn ios-btn-secondary" style={{ width: '100%' }} onClick={verEventosDoDetalhe}>
                        Ver eventos deste veículo
                      </button>
                    </div>
                  </>
                )
              })()}
            </div>
          </div>
        </div>
      )}

      {/* ======== MODAL EVENTOS ======== */}
      {eventosAberto && (
        <div className="ios-modal-overlay" onClick={fecharEventos}>
          <div className="ios-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 640 }}>
            <div className="ios-modal-header">
              <button className="ios-btn ios-btn-plain" onClick={fecharEventos}>Fechar</button>
              {/* Só "Eventos" no título — o veículo e o total vão na faixa de
                  resumo, com mais espaço. Antes o título montava
                  `Eventos — ${placa}` e, quando a placa era nula, estampava
                  literalmente "Eventos — null" (visto na APOLLOSAT, veículo sem
                  placa no cadastro). */}
              <h2>Eventos</h2>
              <span />
            </div>
            <div className="ios-modal-body" style={{ padding: 0 }}>
              {/* Faixa de resumo: DE QUEM é esta lista e QUANTOS eventos há.
                  É o contexto que faltava — a tela dizia "null (3)" sem dizer
                  de qual carro nem de quando. */}
              <div style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                gap: 12, padding: '12px 16px', borderBottom: '0.5px solid var(--color-separator)',
                position: 'sticky', top: 0, background: 'var(--color-surface)', zIndex: 1,
              }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {eventosDe
                      ? (eventosDe.placa || eventosDe.veiculo_modelo || 'Veículo sem placa')
                      : 'Todos os veículos'}
                  </div>
                  {eventosDe?.client_nome && (
                    <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {eventosDe.client_nome}
                    </div>
                  )}
                </div>
                {eventosMeta && (
                  <span className="ios-badge" style={{ flexShrink: 0, background: 'var(--color-surface-tertiary)', color: 'var(--color-text-secondary)' }}>
                    {eventosMeta.total} {eventosMeta.total === 1 ? 'evento' : 'eventos'}
                  </span>
                )}
              </div>

              <div style={{ padding: 16 }}>
                {carregandoEventos || !eventos ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {/* Esqueleto: dá a forma da lista enquanto carrega, em vez de
                        um "Carregando..." solto que não diz o que vem. */}
                    {[0, 1, 2].map((i) => (
                      <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 4px' }}>
                        <div style={{ width: 40, height: 40, borderRadius: 'var(--radius-full)', background: 'var(--color-surface-tertiary)' }} />
                        <div style={{ flex: 1 }}>
                          <div style={{ height: 12, width: '55%', borderRadius: 6, background: 'var(--color-surface-tertiary)', marginBottom: 8 }} />
                          <div style={{ height: 10, width: '35%', borderRadius: 6, background: 'var(--color-surface-tertiary)' }} />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : eventos.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '40px 20px', color: 'var(--color-text-secondary)' }}>
                    <div style={{
                      width: 56, height: 56, margin: '0 auto 14px', borderRadius: 'var(--radius-full)',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      background: 'var(--color-surface-tertiary)', color: 'var(--color-text-tertiary)',
                    }}>
                      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M12 8v4l3 2" /><circle cx="12" cy="12" r="9" />
                      </svg>
                    </div>
                    <div style={{ fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: 4 }}>
                      Nenhum evento ainda
                    </div>
                    <div style={{ fontSize: 13, maxWidth: 300, margin: '0 auto', lineHeight: 1.5 }}>
                      Ignição, alarmes, excesso de velocidade e cercas aparecem aqui assim que a
                      plataforma reportar. Este veículo não registrou nada no período.
                    </div>
                  </div>
                ) : (
                  <>
                    {agruparEventosPorDia(eventos).map((grupo) => (
                      <div key={grupo.rotulo} style={{ marginBottom: 18 }}>
                        <div style={{
                          fontSize: 12, fontWeight: 700, letterSpacing: 0.4, textTransform: 'uppercase',
                          color: 'var(--color-text-tertiary)', margin: '2px 4px 8px',
                        }}>
                          {grupo.rotulo}
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          {grupo.itens.map((ev) => {
                            const { cor, Icone } = visualDoEvento(ev.tipo || ev.evento)
                            const detalhe = detalheDoEvento(ev)
                            const iso = ev.data_hora || ev.created_at
                            const dt = iso ? new Date(iso) : null
                            return (
                              <div key={ev.id} style={{
                                display: 'flex', alignItems: 'center', gap: 12,
                                padding: '10px 12px', borderRadius: 'var(--radius-md)',
                                background: 'var(--color-surface-secondary)',
                              }}>
                                {/* Badge do ícone: cor forte no traço, fundo
                                    translúcido da mesma cor. O olho classifica o
                                    evento antes de ler a palavra. */}
                                <div style={{
                                  width: 40, height: 40, flexShrink: 0, borderRadius: 'var(--radius-full)',
                                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                                  color: cor, background: FUNDO_DO_EVENTO[cor] || 'var(--color-surface-tertiary)',
                                }}>
                                  <Icone />
                                </div>
                                <div style={{ flex: 1, minWidth: 0 }}>
                                  <div style={{ fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                    {rotuloDeEvento(ev.tipo || ev.evento)}
                                  </div>
                                  {(ev.placa || detalhe) && (
                                    <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                      {ev.placa && <span>{ev.placa}</span>}
                                      {ev.placa && detalhe && <span> · </span>}
                                      {detalhe && <span>{detalhe}</span>}
                                    </div>
                                  )}
                                </div>
                                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                                  {/* Tempo relativo em cima ("há 2 h" — o que o
                                      operador pensa), hora exata embaixo. */}
                                  <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--color-text-secondary)', whiteSpace: 'nowrap' }}>
                                    {dt ? textoDeIdade(minutosDesde(dt.toISOString(), agora)) : '—'}
                                  </div>
                                  <div style={{ fontSize: 11, color: 'var(--color-text-tertiary)', whiteSpace: 'nowrap' }}>
                                    {dt ? dt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : ''}
                                  </div>
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    ))}

                    {/* "Carregar mais": só enquanto o que está na tela < total real. */}
                    {eventosMeta && eventos.length < eventosMeta.total && (
                      <div style={{ textAlign: 'center', marginTop: 4 }}>
                        <button
                          className="ios-btn ios-btn-secondary"
                          onClick={carregarMaisEventos}
                          disabled={carregandoMais}
                        >
                          {carregandoMais
                            ? 'Carregando...'
                            : `Carregar mais (${eventos.length} de ${eventosMeta.total})`}
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ======== MODAL MAPA ======== */}
      {showMap && (
        <div className="ios-modal-overlay" onClick={() => setShowMap(false)}>
          <div className="ios-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 900, width: '95vw' }}>
            <div className="ios-modal-header">
              <button className="ios-btn ios-btn-plain" onClick={() => setShowMap(false)}>Fechar</button>
              <h2>Mapa - {selected.length} Dispositivo{selected.length > 1 ? 's' : ''}</h2>
              <span />
            </div>
            <div className="ios-modal-body" style={{ padding: 0 }}>
              {selectedWithCoords.length === 0 ? (
                <div style={{ padding: 40, textAlign: 'center', color: 'var(--color-text-secondary)' }}>
                  Nenhum dispositivo selecionado possui coordenadas válidas.
                </div>
              ) : (
                <>
                  {/* Antes havia aqui um iframe do Google Maps Embed com a
                      chave vazia — que o Google recusa — e, por cima dele, uma
                      div cinza em position:absolute cobrindo tudo. O mapa nao
                      carregava, e mesmo carregando ninguem veria. */}
                  <MapaDispositivos posicoes={selectedWithCoords} altura={450} />

                  <div style={{ padding: 16 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8, color: 'var(--color-text-secondary)' }}>
                      DISPOSITIVOS NO MAPA
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {selectedWithCoords.map((p, i) => (
                        <div key={i} style={{
                          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                          padding: '10px 14px', background: 'var(--color-bg-secondary)', borderRadius: 8,
                        }}>
                          <div>
                            <div style={{ fontWeight: 600, textTransform: 'uppercase' }}>{p.placa || 'S/Placa'}</div>
                            <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
                              {p.veiculo_modelo || '-'} {p.client_nome ? `- ${p.client_nome}` : ''}
                            </div>
                          </div>
                          <div style={{ textAlign: 'right' }}>
                            <div style={{ fontSize: 12, fontFamily: 'monospace' }}>
                              {p.latitude}, {p.longitude}
                            </div>
                            <div style={{ fontSize: 12 }}>
                              {p.velocidade ?? 0} km/h
                              <span className={`ios-badge ${ignicaoClasse(p.ignicao)}`} style={{ marginLeft: 6 }}>
                                {ignicaoTexto(p.ignicao)}
                              </span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div style={{ marginTop: 16, fontSize: 12, color: 'var(--color-text-secondary)' }}>
                      Posições da última sincronização. Clique num pino para ver placa,
                      velocidade e ignição.
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
