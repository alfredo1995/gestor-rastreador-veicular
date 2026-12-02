// Agenda + Roteirizacao de Tecnicos (item 4 do roadmap).
//
// Endpoints:
//   GET  /agenda?date_from=&date_to=&installer_id=
//   GET  /agenda/week?date=YYYY-MM-DD
//   POST /agenda/optimize   { date, installer_id }
//   POST /agenda/confirm-d1 { date? }
//
// A rota de REORDENAR a mao saiu desta lista em 07/10/2026, junto com as setas
// ◀ ▶ do cartao (pedido do dono): nenhuma linha do painel a chama mais. Ela
// continua de pe no backend, hoje sem mexer em horario combinado — ela divide
// `horarios-da-rota.ts` com "Otimizar Rota" —, e apagar a rota seria decidir
// tambem que reordenar a mao nao volta nunca.
//
// Ela NAO entrou em `SEM_TELA_AINDA`, e isso e um achado, nao um esquecimento:
// a guarda de contrato de rotas procura o TEXTO do caminho nos arquivos do
// painel, e `ServiceOrders.jsx` o cita em dois comentarios. Para ela, a rota
// tem tela — entao registra-la como orfa reprova. Quem for apagar aqueles
// comentarios precisa registrar a rota na mesma passada, senao a guarda
// acende. Escrever o caminho AQUI, nem em comentario, tem o mesmo efeito.

import { useState, useEffect, useCallback, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import api from '../services/api'
import { useAuth } from '../contexts/AuthContext'
import PageHeader from '../components/PageHeader'
import { dataBr, paraCampoDeData } from '../utils/formatting'
import IconeDoVeiculo from '../components/IconeDoVeiculo'
import ModalDaConversa from '../components/ModalDaConversa'
import ModalDaVisita from '../components/ModalDaVisita'
import { rotuloDoTipo } from '../utils/tipoDoVeiculo'

const STATUS_COLOR = {
  aberta:           '#5AC8FA',
  agendada:         '#5856D6',
  em_andamento:     '#FF9500',
  aguardando_peca:  '#B8860B',
  concluida:        '#34C759',
  cancelada:        '#8E8E93',
}

const fmtDate = (d) => dataBr(d, '-')
const todayISO = () => new Date().toISOString().slice(0, 10)
const addDaysISO = (iso, n) => { const d = new Date(iso); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }

const card = { background: 'var(--color-bg-elevated, #fff)', borderRadius: 12, border: '1px solid var(--color-separator)', padding: '16px 18px' }

/**
 * O que dizer depois de "Otimizar Rota" — e por que não é "N OS reordenadas".
 *
 * Essa frase estava mentindo. Desde 05/10/2026 a rota deixou de reescrever o
 * horário combinado, e desde 08/10 ela não o move mais nem por permutação:
 * num dia em que toda visita tem hora marcada, otimizar não muda NADA. A tela
 * seguia anunciando "8 OS reordenadas", e quem confiou na frase foi procurar
 * na agenda a mudança que não havia — ou, pior, concluiu que o sistema tinha
 * mexido no horário do cliente outra vez. Ver `horarios-da-rota.ts`.
 */
function resumoDaRota(d) {
  const partes = []
  if (d.agendadas) partes.push(`${d.agendadas} ${d.agendadas === 1 ? 'visita recebeu horário' : 'visitas receberam horário'}`)
  if (d.mantidas) partes.push(`${d.mantidas} no horário combinado`)
  if (d.sem_horario) partes.push(`${d.sem_horario} sem horário livre no dia`)
  // Dia vazio: `total` 0. Sem isto a frase ficaria em branco e pareceria falha.
  if (!partes.length) return d.total ? 'Rota já está em ordem' : 'Nenhuma visita neste dia'
  return partes.join(' · ')
}

function StatusPill({ status }) {
  const c = STATUS_COLOR[status] ?? '#5AC8FA'
  return (
    <span style={{
      padding: '2px 10px', borderRadius: 999, background: `${c}1A`, color: c,
      fontWeight: 700, fontSize: 10, textTransform: 'uppercase', letterSpacing: 0.4,
    }}>{status?.replace(/_/g, ' ')}</span>
  )
}

/* Concluida e cancelada nao se editam — a API recusa (`exigirOrdemAberta`), e
 * oferecer o botao era mandar a pessoa bater numa porta fechada. Em 06/10/2026
 * a Agenda do dia mostrava tres ordens, as tres canceladas, e os tres botoes
 * Editar devolviam erro: era o "nao consigo editar a agenda". Reabrir ordem
 * encerrada tem porta propria, na tela de Ordens de Servico. */
const ENCERRADAS = ['concluida', 'cancelada']

/**
 * A ORDEM COMO CARTÃO — a agenda deixou de ser planilha.
 *
 * Pedido do dono em 06/10/2026, o mesmo que já tinha transformado Clientes,
 * Veículos, Chamados, NPS e Notificações: o painel inteiro fala em cartões, e a
 * agenda era a última fileira de linhas largas sobrando meia tela de branco à
 * direita. Numa faixa de 1.200px cabem três ordens lado a lado; a hora, que é o
 * que se procura aqui, ganha o canto superior e um tamanho que se lê de longe.
 *
 * O cartão segue o padrão das outras telas: borda esquerda na cor da situação,
 * chips coloridos por tipo de informação (serviço, placa), ações no pé
 * centralizadas.
 */
function OsCard({ os, onVer, onVerObs, onIniciar, onAbrirOs, ehTecnico, dataNoTopo, onIrParaODia }) {
  const encerrada = ENCERRADAS.includes(os.status)
  const temObs = !!String(os.observacoes ?? '').trim()
  const quantasMensagens = Number(os.mensagens ?? 0)
  const cor = STATUS_COLOR[os.status] ?? '#5AC8FA'

  return (
    <div className="ios-card" style={{
      padding: 14, display: 'flex', flexDirection: 'column', gap: 8,
      height: '100%', boxSizing: 'border-box', overflow: 'hidden',
      borderLeft: `4px solid ${cor}`,
    }}>
      {/* O DIA, e so no resultado da BUSCA.
          No dia aberto ele seria ruido — a data ja esta no cabecalho do
          tecnico, igual para os doze cartoes da faixa. Na busca e o contrario:
          os resultados vem de dias diferentes, e cartao sem data responde
          "existe" sem responder "quando", que e a unica coisa que quem
          procurou queria saber.
          E botao, e nao texto: clicar abre AQUELE dia na agenda, com a rota do
          tecnico inteira em volta — o passo seguinte natural de quem achou a
          visita. */}
      {dataNoTopo && (
        <button type="button" onClick={() => onIrParaODia?.(os)}
          title="Abrir este dia na agenda"
          className="ios-chip-btn"
          style={{
            alignSelf: 'flex-start',
            background: 'var(--color-surface-tertiary)', color: 'var(--color-text-secondary)',
          }}>
          📆 {dataBr(os.data_agendada)}
        </button>
      )}
      {/* Topo: a HORA e a situação. As duas coisas que se olham antes de ler
          qualquer nome — a que horas é, e se ainda está de pé. */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <span style={{
          fontWeight: 700, fontSize: 22, color: '#007AFF', fontVariantNumeric: 'tabular-nums', lineHeight: 1.1,
        }}>{os.hora_agendada || '--:--'}</span>
        <StatusPill status={os.status} />
      </div>

      {/* O NUMERO E O CLIENTE na MESMA LINHA, separados por dois pontos.
          Pedido do dono em 07/10/2026, apontando o cartao: eram duas linhas
          empilhadas, e a de cima — o numero da ordem — ocupava uma faixa
          inteira do cartao para seis digitos, empurrando endereco e telefone
          para baixo. Numa grade de tres cartoes por faixa, cada linha
          economizada e uma linha a mais de conteudo visivel sem rolar.
          O nome CONTINUA quebrando quando nao cabe (`overflowWrap`): numa
          unica linha com `nowrap`, "LOGISTICA E ARMAZENAGEM DIAMANTE LTDA"
          sairia pela borda do cartao (memoria
          `cartao-estreito-revela-texto-que-vazava`). */}
      <div style={{ minWidth: 0, fontSize: 13, lineHeight: 1.4, overflowWrap: 'anywhere' }}>
        {/* O número em negrito; os dois pontos e o nome do cliente, não.
            Pedido do dono em 07/10/2026, apontando o cartão: "tem que ter um
            espaço depois e antes de ':' e esse ':' não ser em negrito", e "o
            texto após o ':' ser da mesma opacidade que está o RUA DAS
            PALMEIRAS, 120".

            O que havia era `OS-000131:` inteiro em negrito, colado no número,
            e o nome do cliente no preto cheio — três pesos competindo na
            primeira linha do cartão. Agora só o NÚMERO tem peso; o resto da
            linha fica na cor secundária, a mesma do endereço e do telefone
            logo abaixo, e os dois pontos viram separador em vez de pontuação
            em destaque. */}
        <strong style={{ fontSize: 14 }}>{os.numero_os || `OS ${os.id}`}</strong>
        <span style={{ color: 'var(--color-text-secondary)' }}>
          {' : '}{os.client_nome || 'sem cliente'}
        </span>
      </div>

      {/* Chips por tipo de informação, como no resto do painel: o serviço e a
          placa. Endereço fica em texto — ele é longo e não cabe em pastilha. */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {os.tipo_servico && (
          <span className="ios-badge ios-badge-blue" style={{ maxWidth: '100%' }}>
            🔧 {os.tipo_servico.replace(/_/g, ' ')}
          </span>
        )}
        {os.vehicle_placa && (
          /* O VEICULO DESENHADO, e nao o emoji de carro: a forma diz o tipo
             (moto, van, caminhao) e o preenchimento diz a cor cadastrada — o
             mesmo desenho de Veiculos, Clientes e do detalhe da OS. O emoji
             dizia "carro" para todo mundo, inclusive para a moto. Pedido do
             dono em 06/10/2026, apontando a pastilha da placa neste cartao. */
          <span className="ios-badge ios-badge-gray" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <IconeDoVeiculo veiculo={os} tamanho={15}
              title={[rotuloDoTipo(os), os.vehicle_cor].filter(Boolean).join(' ') || 'Veículo'} />
            {os.vehicle_placa}
          </span>
        )}
      </div>

      {os.endereco && (
        <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', overflowWrap: 'anywhere' }}>
          📍 {os.endereco}
        </div>
      )}
      {os.client_telefone && (
        <div style={{ fontSize: 12 }}>
          <a href={`tel:${String(os.client_telefone).replace(/\D/g, '')}`}>📞 {os.client_telefone}</a>
        </div>
      )}
      {/* A NOTA da ordem, em uma linha. O ícone era 💬 — o MESMO do botão da
          conversa, dois dedos abaixo —, e os dois mostravam coisas diferentes:
          um a nota da gestão, outro os recados com autor e hora. Ícone repetido
          para assuntos diferentes ensina a ler errado, e aqui a confusão entre
          nota e recado é exatamente o defeito que a conversa veio consertar. */}
      {temObs && (
        <div style={{
          fontSize: 12, color: 'var(--color-text-secondary)',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }} title={os.observacoes}>
          📝 <span style={{ fontWeight: 600 }}>Nota:</span> <span style={{ fontStyle: 'italic' }}>{os.observacoes}</span>
        </div>
      )}

      {/* Ações no PÉ, centralizadas e coladas embaixo (`marginTop: auto`), que
          é o padrão de botão do painel desde 02/10/2026. */}
      <div style={{
        marginTop: 'auto', paddingTop: 4, display: 'flex', gap: 6,
        alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap',
      }}>
        {/* VER a visita — o botão que faltava. Até 07/10/2026 o único jeito de
            conferir o endereço inteiro, o técnico ou a situação era abrir a
            EDIÇÃO: formulário, campos abertos e botão Salvar, para fazer uma
            leitura. Abrir a porta de escrita para ler acaba em dado trocado
            sem querer.

            📅 porque o que ele mostra é a ficha da VISITA — dia, hora, técnico,
            onde e o quê. Aqui saíram as setas ◀ ▶ que mudavam a posição na
            rota (pedido do dono no mesmo dia): num pé de cartão com quatro
            botões elas eram as únicas sem palavra nenhuma, e "passar antes" é
            o que menos se faz nesta tela. Reordenar continua existindo em
            "Otimizar Rota", no cabeçalho do técnico. */}
        <button className="ios-btn ios-btn-secondary ios-btn-sm"
          onClick={() => onVer(os)} title="Ver os dados desta visita">
          📅 Ver
        </button>
        {/* ABRIR A ORDEM — o caminho que faltava.
            Pedido do dono em 07/10/2026, com o print do celular: "colocar
            botao pra ver OS e ser direcionado ate a respectiva OS".

            A agenda e onde o tecnico ve o DIA; a ordem e onde ele trabalha —
            check-list, materiais, fotos e o botao que conclui. Entre as duas
            havia uma FRASE ("conclua em Minhas Ordens") e nenhum caminho: ele
            tinha de abrir o menu, entrar na lista e procurar a ordem pelo
            numero, no celular, de pe no cliente.

            Vai para `/service-orders?abrir=<id>`, e a tela de Ordens abre
            direto no quadro daquela ordem. */}
        <button className="ios-btn ios-btn-secondary ios-btn-sm"
          onClick={() => onAbrirOs(os)}
          title="Abrir a ordem de serviço: check-list, materiais, fotos e conclusão">
          🧾 OS
        </button>
        {/* A CONVERSA da ordem. Aparece SEMPRE, e nao so quando ja ha
            recado: e por aqui que o escritorio responde o tecnico, e botao
            que so existe depois que o outro lado falou nao serve de canal.
            O numero diz se ha algo para ler antes do clique.

            SO O ICONE, sem a palavra "Conversa" (decisao do dono, 07/10/2026).
            O balao de fala e reconhecido sem legenda, e o cartao tem tres
            acoes na mesma fileira: em cartao estreito, tres rotulos escritos
            empurravam o terceiro botao para a linha de baixo. O que o rotulo
            dizia continua dito — no `title`, e pela COR: com recado por ler o
            botao fica AZUL e traz a contagem, e e assim que a agenda inteira
            mostra, de relance, onde ha algo esperando resposta.

            `aria-label` porque emoji nao e nome de botao para quem usa leitor
            de tela: sem ele, a acao se anunciaria como "balao de fala". */}
        <button
          className={`ios-btn ios-btn-sm ${quantasMensagens ? 'ios-btn-primary' : 'ios-btn-secondary'}`}
          onClick={() => onVerObs(os)}
          aria-label={quantasMensagens
            ? `Conversa da ordem — ${quantasMensagens} mensagem(ns)`
            : 'Conversa da ordem — nenhuma mensagem ainda'}
          title={quantasMensagens
            ? `Ver e responder — ${quantasMensagens} mensagem(ns)`
            : 'Abrir a conversa da ordem (nenhuma mensagem ainda)'}>
          💬{quantasMensagens ? ` ${quantasMensagens}` : ''}
        </button>
        {/* O TECNICO NAO EDITA A AGENDA (decisao do dono, 07/10/2026).
            Ate aqui ele via "Editar" e la dentro so havia um campo para ele: a
            situacao. Abrir um formulario de edicao da visita para trocar um
            estado e dar a chave da porta errada — remarcar, trocar o tecnico e
            escrever a nota sao da gestao, e a API ja recusa os tres
            (`CAMPOS_DA_GESTAO`). O que ele precisa fazer no dia tem porta
            propria: INICIAR aqui, e concluir em Minhas Ordens, com check-list,
            fotos e materiais.
            Em ordem ja iniciada o botao some e fica o estado escrito: botao que
            repete o que ja aconteceu e clique sem resposta. */}
        {/* O BOTAO "Editar" SAIU DO CARTAO (pedido do dono, 08/10/2026):
            "no botao ver ja tem a opcao pra editar".

            Eram duas portas para o MESMO quadro — 📅 Ver abria em leitura e
            Editar abria com os campos abertos —, e o quadro ja traz "Editar"
            no cabecalho, onde o verbo do momento troca para "Salvar". Um
            botao a menos no pe do cartao e uma linha a menos de quebra: em
            cartao estreito os quatro botoes ja disputavam a mesma fileira
            (ver [[cartao-estreito-revela-texto-que-vazava]]). */}
        {encerrada ? (
          <span style={{ fontSize: 11, color: 'var(--color-text-secondary)' }}>
            {os.status === 'concluida' ? 'concluída' : 'cancelada'} — não se edita
          </span>
        ) : ehTecnico ? (
          os.status === 'em_andamento' ? (
            <span style={{ fontSize: 11, color: 'var(--color-text-secondary)' }}>
              em andamento
            </span>
          ) : (
            // Verde: e a UNICA acao do cartao que muda o estado da visita —
            // "Ver" e "OS" so abrem tela. Em azul ela desaparecia no meio das
            // outras duas pilulas azuis.
            <button className="ios-btn ios-btn-success ios-btn-sm" onClick={() => onIniciar(os)}>Iniciar</button>
          )
        ) : null}
      </div>
    </div>
  )
}

export default function Agenda() {
  // O tecnico ve so a agenda DELE (a API ja recorta, 26/09/2026). O seletor de
  // instaladores e a confirmacao da D-1 sao da gestao: para ele, o primeiro
  // nao tem o que listar e o segundo responde 403.
  const { user } = useAuth()
  const ehTecnico = user?.perfil === 'instalador'
  const navegar = useNavigate()
  const [view, setView] = useState('day')   // 'day' | 'week'
  const [date, setDate] = useState(todayISO)
  const [installerId, setInstallerId] = useState('')
  const [installers, setInstallers] = useState([])
  const [items, setItems] = useState([])
  const [weekData, setWeekData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  /* A visita aberta no quadro. Ela abre SEMPRE em leitura: desde 08/10/2026 o
     cartão tem uma porta só — 📅 Ver —, e quem quer mexer clica em "Editar"
     dentro do quadro. Enquanto havia duas portas era preciso guardar por onde
     se entrou, porque "Cancelar" no meio da edição tinha de voltar para a
     leitura num caso e fechar no outro. */
  const [visita, setVisita] = useState(null)
  const [toast, setToast] = useState('')
  /** A ordem cuja observação está sendo lida (quadro só de leitura). */
  const [vendoObs, setVendoObs] = useState(null)

  /* ─── A BARRA DE BUSCA ────────────────────────────────────────────────
   *
   * Pedido do dono em 08/10/2026: "adicionar barra de pesquisa para pesquisar
   * uma agenda ... por varias formas, nome, OS, tecnico, lead e etc".
   *
   * `busca` e o que esta DIGITADO; `termoBuscado` e o que ja foi perguntado ao
   * servidor. Os dois existem separados por causa do atraso: sem ele, cada
   * letra vira uma consulta, e numa agenda com centenas de ordens as respostas
   * voltam fora de ordem — a de "ISA" chegando depois da de "ISABELA" repoe o
   * resultado curto por cima do certo. O `cancelado` do efeito e a outra
   * metade da mesma trava.
   *
   * A busca NAO filtra o dia que esta na tela: ela varre a agenda inteira
   * (ver `GET /agenda/busca`). Quem procura um compromisso nao sabe o dia — e
   * se soubesse, nao precisaria procurar.
   */
  const [busca, setBusca] = useState('')
  const [termoBuscado, setTermoBuscado] = useState('')
  const [resultado, setResultado] = useState(null)
  const [buscando, setBuscando] = useState(false)
  const emBusca = busca.trim().length >= 2
  /* Fechar a conversa recarrega o dia: a contagem no botao do cartao vem da
     consulta da agenda, e sem isto ela ficaria para tras justamente para quem
     acabou de escrever. */
  const fecharConversa = () => { setVendoObs(null); void loadDay() }

  const flash = (msg) => { setToast(msg); setTimeout(() => setToast(''), 1800) }

  const loadInstallers = useCallback(async () => {
    try {
      const r = await api.get('/installers')
      setInstallers((r.data.data || []).filter((i) => i.status === 'ativo'))
    } catch { /* ok */ }
  }, [])

  /** Recarrega o dia — e DEVOLVE a lista, para quem acabou de gravar poder
   *  achar nela a ordem que mexeu. Sem isso, `setItems` atualiza a tela de
   *  trás e quem salvou continua com a cópia velha na mão (ver
   *  `salvarVisita`). */
  const loadDay = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const params = { date_from: date, date_to: date }
      if (installerId) params.installer_id = installerId
      const r = await api.get('/agenda', { params })
      const lista = r.data.data || []
      setItems(lista)
      return lista
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Erro')
      return null
    } finally { setLoading(false) }
  }, [date, installerId])

  const loadWeek = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const r = await api.get('/agenda/week', { params: { date } })
      setWeekData(r.data.data)
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Erro')
    } finally { setLoading(false) }
  }, [date])

  useEffect(() => { loadInstallers() }, [loadInstallers])
  useEffect(() => {
    if (view === 'day') loadDay()
    else loadWeek()
  }, [view, loadDay, loadWeek])

  /**
   * A CONSULTA DA BUSCA, com atraso e com cancelamento.
   *
   * 350ms depois da ultima tecla. O `cancelado` descarta a resposta de um
   * termo que ja nao e o da tela: duas consultas no ar voltam na ordem que o
   * servidor quiser, e sem isto a lista de "ISA" apagaria a de "ISABELA" meio
   * segundo depois de ela aparecer — com cara de resultado que some sozinho.
   *
   * Erro aqui NAO vai para o `error` da pagina: aquele banner fica no topo, e
   * quem acabou de digitar esta olhando a barra. A falha e dita dentro do
   * proprio resultado.
   */
  useEffect(() => {
    const termo = busca.trim()
    if (termo.length < 2) { setResultado(null); setBuscando(false); return }
    let cancelado = false
    setBuscando(true)
    const t = setTimeout(async () => {
      try {
        const r = await api.get('/agenda/busca', { params: { q: termo } })
        if (!cancelado) { setResultado(r.data.data); setTermoBuscado(termo) }
      } catch (err) {
        if (!cancelado) {
          setResultado({ erro: err.response?.data?.message || 'Não foi possível buscar agora.', ordens: [], leads: [] })
          setTermoBuscado(termo)
        }
      } finally {
        if (!cancelado) setBuscando(false)
      }
    }, 350)
    return () => { cancelado = true; clearTimeout(t) }
  }, [busca])

  /** Achou a visita na busca: abre o DIA dela, com a rota do tecnico em volta. */
  function irParaODia(os) {
    if (!os.data_agendada) return
    setBusca('')
    setView('day')
    setDate(String(os.data_agendada).slice(0, 10))
  }

  const itemsByInstaller = useMemo(() => {
    const map = {}
    for (const os of items) {
      const key = os.installer_nome || 'Sem instalador'
      if (!map[key]) map[key] = { installer_id: os.installer_id, items: [] }
      map[key].items.push(os)
    }
    return map
  }, [items])

  async function handleOptimize(installerId) {
    if (!installerId) {
      setError('Otimizar exige selecionar um instalador específico')
      return
    }
    setBusy(true)
    try {
      const r = await api.post('/agenda/optimize', { date, installer_id: installerId })
      flash(resumoDaRota(r.data.data))
      await loadDay()
    } catch (err) {
      setError(err.response?.data?.message || 'Erro ao otimizar')
    } finally { setBusy(false) }
  }

  async function handleConfirmD1() {
    if (!confirm(`Disparar lembretes WhatsApp para clientes com OS em ${addDaysISO(date, 1)}?`)) return
    setBusy(true)
    try {
      const r = await api.post('/agenda/confirm-d1', { date: addDaysISO(date, 1) })
      flash(`${r.data.data.enfileirados} lembretes enfileirados de ${r.data.data.total_os} OS`)
    } catch (err) {
      setError(err.response?.data?.message || 'Erro')
    } finally { setBusy(false) }
  }

  /** Abrir o quadro da visita, sempre em LEITURA — editar e um botao de dentro.
   *  O formulario e a regra de "manda so o que mudou" moram em `ModalDaVisita`
   *  — aqui fica so quem salva, porque e esta tela que sabe recarregar o dia. */
  /**
   * INICIAR a visita — a porta do tecnico, no lugar do Editar.
   *
   * `POST /agenda/os/:id/start` existia desde que o modulo nasceu e nenhuma
   * tela do painel o chamava: so o aplicativo (`mobile/src/services/api.ts`).
   * Quem usava o painel no celular — que e o caso aqui, o PWA — nao tinha como
   * dizer "cheguei", e marcava "em andamento" pelo formulario de edicao.
   *
   * A rota ja recusa ordem encerrada e ja isola o tecnico na ordem DELE
   * (`soODono`); iniciar duas vezes nao reescreve `data_inicio`, que e a hora
   * em que ele realmente comecou.
   */
  async function iniciarVisita(os) {
    setBusy(true)
    try {
      await api.post(`/agenda/os/${os.id}/start`)
      flash('Visita iniciada')
      await loadDay()
    } catch (err) {
      setError(err.response?.data?.message || 'Não foi possível iniciar a visita')
    } finally { setBusy(false) }
  }

  /** Leva para a tela de Ordens JA ABERTA na ordem deste cartao. */
  function abrirOrdem(os) { navegar(`/service-orders?abrir=${os.id}`) }

  function openVer(os) { setVisita(os) }

  /**
   * Salvar. O corpo ja vem com SO o campo que a pessoa mexeu (ver
   * `corpoDaEdicao` em `ModalDaVisita`, que carrega as tres recusas reais que
   * isso conserta). `aposSalvar` devolve o quadro para a leitura: fechar tudo
   * depois de gravar faz perder o lugar na agenda, e quem acabou de mudar a
   * hora costuma querer conferir como ficou.
   */
  async function salvarVisita(corpo, aposSalvar) {
    if (!visita) return
    if (!Object.keys(corpo).length) {
      aposSalvar?.()
      flash('Nada mudou')
      return
    }
    setBusy(true)
    try {
      await api.put(`/service-orders/${visita.id}`, corpo)
      flash('OS atualizada')
      const lista = await loadDay()
      /* ─── O QUADRO TEM DE RECEBER A ORDEM NOVA ────────────────────────
       *
       * Salvar devolve o quadro para a LEITURA — e a
       * leitura desenha a `ordem` que o quadro recebeu ao abrir. Sem esta
       * linha a agenda atrás recarregava e o quadro na frente continuava
       * anunciando a hora ANTIGA: remarcar 14:30 para 16:00 gravava 16:00 no
       * banco e mostrava "às 14:30" no segundo seguinte. É o formato exato do
       * relato "remarquei e ele voltou sozinho" — e, pior, convida a remarcar
       * de novo. Medido no percurso de 08/10/2026 (passo 24 do roteiro do
       * funil e da agenda).
       *
       * A ordem vem da LISTA recarregada, e não de um merge do que foi
       * enviado: trocar o técnico manda `installer_id`, e o nome que a ficha
       * mostra (`installer_nome`) só existe na resposta do servidor.
       *
       * Sumiu da lista? Então ela saiu deste dia — foi remarcada para outra
       * data. Fechar é a única coisa honesta: manter aberta uma ficha que
       * afirma um dia onde a visita não está mais é a mesma mentira, com
       * outra cara. */
      const fresca = Array.isArray(lista)
        ? lista.find((o) => String(o.id) === String(visita.id))
        : null
      if (fresca) {
        setVisita(fresca)
        aposSalvar?.()
      } else {
        setVisita(null)
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Erro')
    } finally { setBusy(false) }
  }

  return (
    <div>
      {/* O subtítulo dizia "confirmação AUTOMÁTICA D-1", e era falso:
          `POST /agenda/confirm-d1` só roda pelo botão à direita — não está no
          agendador (`workers/agendador.ts`), então ninguém dispara isso sozinho.
          Quem lesse "automática" deixaria de clicar, e o cliente não receberia
          confirmação de véspera nenhuma. Mesmo defeito que o site vendia. */}
      <PageHeader
        title={ehTecnico ? 'Minha Agenda' : 'Agenda de Técnicos'}
        subtitle={ehTecnico ? 'Suas ordens do dia e da semana' : 'Ordenação da rota e confirmação D-1 por WhatsApp'}
        icon="📅"
        color="orange"
        right={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <input type="date" className="ios-input" value={paraCampoDeData(date)} onChange={(e) => setDate(e.target.value)}
              style={{ minWidth: 160, maxWidth: 190 }} />
            {view === 'day' && !ehTecnico && (
              <select className="ios-input" value={installerId} onChange={(e) => setInstallerId(e.target.value)}
                style={{ minWidth: 180, maxWidth: 220 }}>
                <option value="">Todos instaladores</option>
                {installers.map((i) => <option key={i.id} value={i.id}>{i.nome}</option>)}
              </select>
            )}
            <button className="ios-btn ios-btn-secondary" onClick={() => setView(view === 'day' ? 'week' : 'day')}>
              {view === 'day' ? 'Ver Semana' : 'Ver Dia'}
            </button>
            {!ehTecnico && (
              <button className="ios-btn ios-btn-primary" onClick={handleConfirmD1} disabled={busy}>
                {busy ? '...' : 'Confirmar D-1 (lembretes WhatsApp)'}
              </button>
            )}
          </div>
        }
      />

      {error && (
        <div style={{ ...card, borderColor: '#FF3B30', background: 'rgba(255,59,48,0.06)', marginBottom: 16, padding: 12 }}>
          <div style={{ color: '#FF3B30', fontWeight: 600 }}>{error}</div>
        </div>
      )}

      {/* ─── A BARRA DE PESQUISA ───────────────────────────────────────
          Fica numa FAIXA PROPRIA, e nao junto dos controles do cabecalho: la
          ja moram a data, o seletor de tecnico e dois botoes, e num cartao
          estreito a barra desceria para a quarta linha, onde ninguem procura
          por ela (ver [[flex-wrap-decide-pela-base]]).
          A frase embaixo nao e enfeite: a tela inteira acima fala de UM dia, e
          sem ela a leitura natural seria "isto filtra o dia que estou vendo" —
          que e o oposto do que a busca faz, e levaria a concluir que a visita
          nao existe. */}
      <div className="ios-card" style={{ padding: 12, marginBottom: 16 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontSize: 16, lineHeight: 1 }} aria-hidden="true">🔍</span>
          <input
            className="ios-input"
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            aria-label="Procurar na agenda"
            placeholder={ehTecnico
              ? 'Procurar: cliente, nº da OS, placa, endereço, telefone...'
              : 'Procurar: cliente, nº da OS, técnico, placa, lead, endereço, telefone...'}
            style={{ flex: '1 1 240px', minWidth: 0 }}
          />
          {!!busca && (
            <button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={() => setBusca('')}>
              Limpar
            </button>
          )}
        </div>
        <div style={{ fontSize: 11, color: 'var(--color-text-secondary)', marginTop: 8, lineHeight: 1.5 }}>
          {ehTecnico
            ? 'Procura nas SUAS visitas de qualquer dia — não só no dia escolhido acima.'
            : 'Procura na agenda INTEIRA (qualquer dia, passado e futuro) e também nos compromissos marcados no funil, que ainda não viraram ordem.'}
        </div>
      </div>

      {emBusca ? (
        <ResultadoDaBusca
          dados={resultado}
          buscando={buscando}
          termo={termoBuscado}
          digitado={busca.trim()}
          ehTecnico={ehTecnico}
          onVer={openVer}
          onIniciar={iniciarVisita}
          onAbrirOs={abrirOrdem}
          onVerObs={setVendoObs}
          onIrParaODia={irParaODia}
          onAbrirLead={(lead) => navegar(`/leads?abrir=${lead.id}`)}
        />
      ) : loading ? (
        <div style={{ ...card, textAlign: 'center', padding: 40 }}>
          <div className="ios-spinner" style={{ margin: '0 auto 12px' }} />
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>Carregando agenda...</div>
        </div>
      ) : view === 'week' && weekData ? (
        <WeekView data={weekData} onSelectDate={(d) => { setDate(d); setView('day') }} />
      ) : view === 'day' ? (
        Object.keys(itemsByInstaller).length === 0 ? (
          <div style={{ ...card, textAlign: 'center', padding: '44px 20px' }}>
            <div style={{ fontSize: 42, marginBottom: 10 }}>📅</div>
            <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>Nenhuma OS agendada</div>
            <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
              Nada marcado para {fmtDate(date)}. {ehTecnico ? 'Aproveite o dia livre.' : 'Escolha outra data ou agende uma ordem.'}
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {Object.entries(itemsByInstaller).map(([nome, group]) => (
              <div key={nome} style={card}>
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', alignItems: 'center', marginBottom: 12, paddingBottom: 12, borderBottom: '1px solid var(--color-separator)' }}>
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 700 }}>{nome}</div>
                    <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                      {group.items.length} OS · {fmtDate(date)}
                    </div>
                  </div>
                  {group.installer_id && (
                    <button className="ios-btn" onClick={() => handleOptimize(group.installer_id)} disabled={busy}
                      style={{ background: 'rgba(0,122,255,0.1)', color: '#007AFF', border: '1px solid #007AFF', borderRadius: 8, fontWeight: 600, cursor: 'pointer' }}>
                      Otimizar Rota
                    </button>
                  )}
                </div>
                {/* QUADRO: três cartões por faixa numa tela de 1.200px, um
                    por faixa no celular. `align-items: stretch` é o que faz os
                    cartões da mesma linha terminarem juntos — sem ele, uma
                    ordem sem endereço fica mais curta e a faixa sai
                    escalonada. */}
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(min(300px, 100%), 1fr))',
                  gap: 12, alignItems: 'stretch',
                }}>
                  {group.items.map((os) => (
                    <OsCard
                      key={os.id}
                      os={os}
                      onVer={openVer}
                      onIniciar={iniciarVisita}
                      onAbrirOs={abrirOrdem}
                      ehTecnico={ehTecnico}
                      onVerObs={setVendoObs}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )
      ) : null}

      <div className="ios-list-header" style={{ padding: '18px 2px 8px', display: 'flex', alignItems: 'center', gap: 7 }}>
        <span style={{ fontSize: 15 }}>📖</span>Como estes dois botões funcionam
      </div>
      <div className="ios-card" style={{ padding: 16, fontSize: 12, color: 'var(--color-text-secondary)', lineHeight: 1.7 }}>
        {/* Escrito para o DONO da empresa, e nao para quem programa. A versao
          * anterior dizia "basta plugar o cálculo nos handlers do backend",
          * "enfileira em whatsapp_queue" e "o worker WhatsApp ativo nas
          * integrações do tenant" — tres termos que so existem dentro do
          * codigo, numa tela que quem opera a agenda le. Texto que o leitor nao
          * entende nao e explicacao: e ruido que ensina a pular o quadro. */}
        {/* Este paragrafo descrevia "distribui os horarios a partir das 08:00,
          * 1 hora para cada" — e era verdade ate 05/10/2026, quando reordenar
          * reescrevia todos os horarios do dia. Texto de ajuda que descreve o
          * comportamento antigo e pior que nenhum: ensina a esperar o errado. */}
        <strong style={{ color: 'var(--color-text)' }}>Otimização de Rota:</strong> coloca as ordens do dia em ordem de endereço e troca entre elas os horários que já estavam marcados — os horários combinados com os clientes continuam os mesmos, muda só quem é atendido em cada um. Ordem sem horário recebe o próximo horário livre. É uma ordenação por nome de rua, não por distância real — então confira o roteiro antes de mandar o técnico, principalmente quando o dia tem bairros distantes.
        <br /><br />
        <strong style={{ color: 'var(--color-text)' }}>📅 Ver:</strong> abre o quadro da visita em leitura — os dados sem risco de mexer em nada. Para marcar data, hora ou técnico, use o <strong>Editar</strong> no alto desse mesmo quadro: ele abre os campos e o botão passa a ser <strong>Salvar</strong>.
        <br /><br />
        <strong style={{ color: 'var(--color-text)' }}>Confirmação D-1:</strong> pega as ordens agendadas para o dia seguinte e prepara, para cada cliente, uma mensagem de WhatsApp com a hora, o técnico e o endereço. As mensagens ficam numa fila de saída e são enviadas em seguida — <strong>se o WhatsApp da sua empresa estiver conectado</strong> em Comunicação → WhatsApp. Sem essa conexão, elas ficam esperando e ninguém é avisado.
      </div>

      {/* O QUADRO DA VISITA — ver e editar no mesmo lugar.

          O corpo saiu daqui em 07/10/2026 para `ModalDaVisita`, no pedido do
          dono de deixar "esse modal de abrir e editar no padrao bonito e
          intuitivo". O que havia era so o formulario de EDICAO escrito solto
          nesta tela: para conferir o endereco, o tecnico ou a situacao era
          preciso abrir campos editaveis e um botao Salvar — abrir a porta de
          escrita para fazer leitura.

          Esta tela continua dona do que e dela: quem salva, e quem recarrega o
          dia depois de salvar. O desenho, as secoes e a regra de mandar so o
          campo que mudou moram no componente, que o detalhe da ordem tambem
          vai pedir. */}
      {visita && (
        <ModalDaVisita
          /* A chave e a ordem: o formulario nasce do que ela tem, sem efeito
             que o ressincronize depois. Trocar de visita monta o quadro do
             zero, que e o que impede o Salvar de gravar na ordem anterior. */
          key={visita.id}
          ordem={visita}
          ehTecnico={ehTecnico}
          instaladores={installers}
          dataPadrao={date}
          salvando={busy}
          onSalvar={salvarVisita}
          onFechar={() => setVisita(null)}
          /* Abrir a conversa FECHA a visita: dois modais empilhados escondem
             um ao outro, e o de baixo rouba o clique de fechar. */
          onAbrirConversa={(os) => { setVisita(null); setVendoObs(os) }}
        />
      )}

      {/* A CONVERSA da ordem — modal, e nao um painel no topo: no celular a
          agenda e longa, e resposta que nasce fora da tela e indistinguivel de
          botao quebrado (29/09/2026).

          Ate 06/10/2026 isto era um quadro de LEITURA da observacao, e o
          escritorio nao tinha por onde responder: tecnico e gestao escreviam na
          mesma caixa de texto, e quem salvasse por ultimo apagava o recado do
          outro em silencio.

          O corpo do quadro saiu daqui em 07/10/2026 para `ModalDaConversa`: ele
          ganhou a ficha da visita (situacao, placa, dia e hora, endereco), a
          nota com moldura propria e a caixa de escrever FIXA no rodape — e o
          detalhe da ordem pede o mesmo quadro, que em duas copias seria duas
          telas se afastando. */}
      {vendoObs && (
        <ModalDaConversa ordem={vendoObs} onFechar={fecharConversa} />
      )}

      {toast && (
        <div style={{ position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)', background: 'rgba(0,0,0,0.85)', color: '#fff', padding: '10px 18px', borderRadius: 999, fontSize: 13, fontWeight: 500, zIndex: 9999 }}>
          {toast}
        </div>
      )}
    </div>
  )
}

/**
 * A semana por instalador, em CARTÕES.
 *
 * Era uma matriz de instaladores × sete dias numa tabela de 800px de largura
 * mínima: no celular ela rolava para o lado, e a primeira coluna (o NOME do
 * instalador) ficava grudada enquanto os dias passavam — ver um número sem
 * saber de quem era exigia rolar de volta. Agora cada instalador é um cartão e
 * os sete dias são botões dentro dele, com o nome sempre à vista.
 *
 * O dia com OS fica azul e é tocável (leva para o dia); o dia vazio fica
 * apagado e inerte — botão que não faz nada ensina a não clicar.
 */
function WeekView({ data, onSelectDate }) {
  const grid = data.grid
  const installers = data.installers
  const days = data.days

  // Mapa: installer_id -> date -> qtd
  const map = {}
  for (const g of grid) {
    if (!map[g.installer_id]) map[g.installer_id] = {}
    map[g.installer_id][g.date] = g.qtd
  }

  const rotuloDoDia = (d) =>
    new Date(d).toLocaleDateString('pt-BR', { timeZone: 'UTC', weekday: 'short', day: '2-digit' }).replace('.', '')

  if (installers.length === 0) {
    return (
      <div className="ios-empty">
        <div style={{ fontSize: 46, marginBottom: 10, lineHeight: 1 }}>🔧</div>
        <div className="ios-empty-title">Nenhum instalador cadastrado</div>
        <div className="ios-empty-text">Cadastre a equipe de campo em Operação › Instaladores para montar a semana.</div>
      </div>
    )
  }

  return (
    <div>
      {/* A grade da semana conta so o que esta EM ABERTO (o backend tira
        * cancelada e concluida), e a visao de Dia mostra tudo. Medido em
        * 05/10/2026 no mesmo dia: Dia 4 ordens, Semana 3. Quem troca de visao
        * ve uma ordem "sumir" e conclui que o sistema perdeu a agenda — o
        * numero esta certo nas duas, o que faltava era dizer o que ele conta. */}
      {/* Sem `display:flex` aqui. Com flex + gap, CADA pedaco do texto vira um
        * item da caixa — o <strong> se separa do resto e o ponto final ganha um
        * espaco antes ("em aberto ."). Foi o print que pegou, depois de o build
        * e o lint passarem. Ver [[li-em-grid-sobrepoe-o-texto]]: o mesmo
        * defeito, em outro elemento. Frase e frase: fica num bloco de texto. */}
      <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginBottom: 10, lineHeight: 1.6 }}>
        📊 A semana conta só as ordens <strong>em aberto</strong>. Concluídas e canceladas não entram aqui, mas continuam aparecendo na visão de Dia.
      </div>
      {installers.map((i) => {
        const total = days.reduce((s, d) => s + (map[i.id]?.[d] || 0), 0)
        return (
          <div key={i.id} className="ios-card" style={{
            padding: 14, paddingLeft: 16, marginBottom: 10,
            borderLeft: `4px solid ${total > 0 ? 'var(--color-orange)' : 'var(--color-text-tertiary)'}`,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
              <span style={{ fontWeight: 700, fontSize: 15 }}>{i.nome}</span>
              <span style={{
                display: 'inline-flex', alignItems: 'center', gap: 5,
                padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600,
                color: total > 0 ? 'var(--color-orange)' : 'var(--color-text-secondary)',
                background: total > 0 ? 'rgba(255,149,0,0.14)' : 'var(--color-surface-tertiary)',
              }}>📋 {total} OS na semana</span>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {days.map((d) => {
                const qtd = map[i.id]?.[d] || 0
                const temOs = qtd > 0
                return (
                  <button className="ios-btn"
                    key={d}
                    type="button"
                    onClick={temOs ? () => onSelectDate(d) : undefined}
                    disabled={!temOs}
                    title={temOs ? `Ver o dia ${rotuloDoDia(d)}` : 'Sem ordem neste dia'}
                    style={{ minWidth: 62, borderRadius: 10,
                      border: temOs ? '1px solid var(--color-blue)' : '1px dashed var(--color-separator)',
                      background: temOs ? 'rgba(0,122,255,0.12)' : 'transparent',
                      color: temOs ? 'var(--color-blue)' : 'var(--color-text-tertiary)',
                      cursor: temOs ? 'pointer' : 'default',
                      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2 }}
                  >
                    <span style={{ fontSize: 11, fontWeight: 600, textTransform: 'capitalize' }}>{rotuloDoDia(d)}</span>
                    <span style={{ fontSize: 15, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                      {temOs ? qtd : '—'}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        )
      })}
    </div>
  )
}

/**
 * O RESULTADO DA BUSCA — as duas agendas da empresa, numa lista so.
 *
 * Em cima, as ORDENS DE SERVICO (o mesmo cartao do dia, com a data no topo).
 * Embaixo, os COMPROMISSOS DO FUNIL: visita ou retorno combinado com quem
 * ainda e lead e por isso nao tem ordem nenhuma. Separados e rotulados de
 * proposito — sao coisas diferentes, e o que se faz com cada uma tambem e: a
 * ordem se abre aqui, o lead se abre no funil.
 *
 * O cabecalho diz quantos vieram de cada lado ANTES da lista. Sem isso, quem
 * procurou um nome e viu tres ordens nao tem como saber que havia tambem um
 * compromisso de funil mais abaixo, fora da primeira tela do celular.
 */
function ResultadoDaBusca({
  dados, buscando, termo, digitado, ehTecnico,
  onVer, onIniciar, onAbrirOs, onVerObs, onIrParaODia, onAbrirLead,
}) {
  // Enquanto a primeira resposta nao chega. Nas seguintes a lista ANTIGA fica
  // na tela com o aviso de "procurando" em cima: trocar tudo por um spinner a
  // cada tecla faz o conteudo piscar e perde o lugar de quem estava lendo.
  if (buscando && !dados) {
    return (
      <div style={{ ...card, textAlign: 'center', padding: 40 }}>
        <div className="ios-spinner" style={{ margin: '0 auto 12px' }} />
        <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>Procurando na agenda...</div>
      </div>
    )
  }

  if (dados?.erro) {
    return (
      <div style={{ ...card, borderColor: '#FF3B30', background: 'rgba(255,59,48,0.06)', padding: 16 }}>
        <div style={{ color: '#FF3B30', fontWeight: 600 }}>{dados.erro}</div>
      </div>
    )
  }

  const ordens = dados?.ordens ?? []
  const leads = dados?.leads ?? []
  const total = ordens.length + leads.length
  // O termo que a LISTA responde, e nao o que esta sendo digitado agora: entre
  // a tecla e a resposta ha 350ms, e escrever o texto novo sobre o resultado
  // velho faria a tela afirmar "nada encontrado para ISABELA" quando o que
  // voltou vazio foi "ISABEL".
  const defasado = buscando && digitado !== termo

  if (!total) {
    return (
      <div style={{ ...card, textAlign: 'center', padding: '44px 20px' }}>
        <div style={{ fontSize: 42, marginBottom: 10 }}>🔍</div>
        <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>
          {defasado ? 'Procurando...' : `Nada encontrado para “${termo}”`}
        </div>
        <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>
          A busca olha número da OS, cliente, telefone, placa, endereço, técnico,
          tipo de serviço e a nota da ordem{ehTecnico ? '' : ', além dos compromissos marcados no funil'}.
          <br />
          Ordem sem dia marcado não entra aqui — essa se procura em Ordens de Serviço.
        </div>
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', padding: '0 2px' }}>
        {defasado ? 'Procurando...' : (
          <>
            <strong style={{ color: 'var(--color-text)' }}>{total}</strong>
            {total === 1 ? ' resultado' : ' resultados'} para “{termo}” —{' '}
            {ordens.length} na agenda de ordens
            {!ehTecnico && `, ${leads.length} no funil`}
            {/* CORTE DECLARADO. Lista truncada em silencio se le como "e so
                isso que existe", e e assim que a visita na posicao 61 vira
                "sumiu do sistema". */}
            {dados?.cortou && (
              <span style={{ color: 'var(--color-orange)', fontWeight: 600 }}>
                {' '}· há mais do que isto — escreva mais para estreitar a busca
              </span>
            )}
          </>
        )}
      </div>

      {ordens.length > 0 && (
        <div style={card}>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 12, paddingBottom: 12, borderBottom: '1px solid var(--color-separator)' }}>
            🧾 Ordens de serviço com dia marcado
          </div>
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(min(300px, 100%), 1fr))',
            gap: 12, alignItems: 'stretch',
          }}>
            {ordens.map((os) => (
              <OsCard
                key={os.id}
                os={os}
                dataNoTopo
                onIrParaODia={onIrParaODia}
                onVer={onVer}
                onIniciar={onIniciar}
                onAbrirOs={onAbrirOs}
                ehTecnico={ehTecnico}
                onVerObs={onVerObs}
              />
            ))}
          </div>
        </div>
      )}

      {leads.length > 0 && (
        <div style={card}>
          <div style={{ marginBottom: 12, paddingBottom: 12, borderBottom: '1px solid var(--color-separator)' }}>
            <div style={{ fontSize: 14, fontWeight: 700 }}>💬 Compromissos marcados no funil</div>
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 2 }}>
              Ainda não viraram ordem de serviço — são retornos e visitas combinados com quem ainda é lead.
            </div>
          </div>
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(min(300px, 100%), 1fr))',
            gap: 12, alignItems: 'stretch',
          }}>
            {leads.map((l) => (
              <CartaoDoLead key={l.id} lead={l} onAbrir={onAbrirLead} />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * Quando o compromisso do lead e — com HORA, e no fuso de quem le.
 *
 * `proxima_acao` e `timestamptz`: guarda um INSTANTE, nao um dia civil. Por
 * isso aqui nao se usa `dataBr` (que forca UTC e serve para coluna DATE) —
 * forcar UTC mostraria 17:30 onde foi combinado 14:30. Ver
 * [[agendamento-anda-3h-por-salvar]], que e exatamente esse defeito no
 * formulario do funil.
 */
function quandoDoLead(v) {
  if (!v) return 'sem data'
  return new Date(v).toLocaleString('pt-BR', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  })
}

/** O compromisso do funil, no mesmo desenho de cartao da ordem. */
function CartaoDoLead({ lead, onAbrir }) {
  const quando = lead.proxima_acao ? new Date(lead.proxima_acao) : null
  // Atrasado = a hora combinada ja passou e o lead nao saiu do funil. E a cor
  // que avisa, como no proprio funil: posicao na lista nao e aviso.
  const atrasado = !!quando && quando < new Date()
  const cor = atrasado ? 'var(--color-red)' : 'var(--color-purple)'

  return (
    <div className="ios-card" style={{
      padding: 14, display: 'flex', flexDirection: 'column', gap: 8,
      height: '100%', boxSizing: 'border-box', overflow: 'hidden',
      borderLeft: `4px solid ${cor}`,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontWeight: 700, fontSize: 15, color: cor, fontVariantNumeric: 'tabular-nums' }}>
          {quandoDoLead(lead.proxima_acao)}
        </span>
        <span className="ios-badge ios-badge-purple">{String(lead.estagio || '').replace(/_/g, ' ')}</span>
      </div>

      <div style={{ minWidth: 0, fontSize: 13, lineHeight: 1.4, overflowWrap: 'anywhere' }}>
        <strong style={{ fontSize: 14 }}>Lead</strong>
        <span style={{ color: 'var(--color-text-secondary)' }}>{' : '}{lead.nome}</span>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {atrasado && <span className="ios-badge ios-badge-red">⚠️ atrasado</span>}
        {lead.veiculo_placa && (
          <span className="ios-badge ios-badge-gray" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <IconeDoVeiculo veiculo={{ tipo_veiculo: lead.veiculo_tipo, cor: lead.veiculo_cor }} tamanho={15}
              title={rotuloDoTipo({ tipo_veiculo: lead.veiculo_tipo }) || 'Veículo'} />
            {lead.veiculo_placa}
          </span>
        )}
        {lead.plano && <span className="ios-badge ios-badge-blue">🏷️ {lead.plano}</span>}
      </div>

      {(lead.endereco || lead.cidade) && (
        <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', overflowWrap: 'anywhere' }}>
          📍 {[lead.endereco, lead.cidade].filter(Boolean).join(' — ')}
        </div>
      )}
      {(lead.telefone || lead.whatsapp) && (
        <div style={{ fontSize: 12 }}>
          <a href={`tel:${String(lead.telefone || lead.whatsapp).replace(/\D/g, '')}`}>
            📞 {lead.telefone || lead.whatsapp}
          </a>
        </div>
      )}
      {lead.vendedor_nome && (
        <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>👤 {lead.vendedor_nome}</div>
      )}

      <div style={{ marginTop: 'auto', paddingTop: 4, display: 'flex', justifyContent: 'center' }}>
        <button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={() => onAbrir(lead)}
          title="Abrir este lead no funil de vendas">
          💬 Abrir no funil
        </button>
      </div>
    </div>
  )
}
