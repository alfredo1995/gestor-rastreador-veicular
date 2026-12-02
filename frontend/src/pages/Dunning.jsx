// Regua de Cobranca - configuracao + execucao manual + log de execucoes.
//
// Endpoints:
//   GET    /dunning/rules
//   POST   /dunning/rules
//   PUT    /dunning/rules/:id
//   DELETE /dunning/rules/:id
//   GET    /dunning/rules/:id/steps
//   POST   /dunning/steps
//   PUT    /dunning/steps/:id
//   DELETE /dunning/steps/:id
//   POST   /dunning/run    (executa worker)
//   GET    /dunning/executions
//   GET    /dunning/stats

import { useState, useEffect, useCallback } from 'react'
import api from '../services/api'
import PageHeader from '../components/PageHeader'
import T from '../components/Term'

const CANAIS = [
  { value: 'whatsapp', label: 'WhatsApp', color: '#34C759' },
  { value: 'email',    label: 'E-mail',   color: '#5856D6' },
  { value: 'sms',      label: 'SMS',      color: '#FF9500' },
  { value: 'sistema',  label: 'Sistema',  color: '#8E8E93' },
]
/*
 * "Bloquear rastreador" era ambíguo do jeito que mais importa: quem lê pode
 * entender que o carro para. Não para. A ação desliga o dispositivo na
 * plataforma, e o efeito é o cliente deixar de ver o veículo — a suspensão do
 * serviço que ele paga. Quem corta motor é outra coisa, e não está na régua.
 */
const ACOES = [
  { value: 'notificar',   label: 'Notificar' },
  { value: 'bloquear',    label: 'Suspender rastreamento' },
  { value: 'desbloquear', label: 'Reativar rastreamento' },
  { value: 'cancelar',    label: 'Cancelar contrato' },
]

const fmtBRL = (v) => Number(v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const fmtNum = (v) => Number(v ?? 0).toLocaleString('pt-BR')
const fmtDate = (d) => d ? new Date(d).toLocaleString('pt-BR') : '-'

// Status friendly do worker dunning - traduz strings tecnicas para PT
const STATUS_LABEL = {
  sucesso:                   { label: 'Sucesso',                color: '#34C759' },
  falha:                     { label: 'Falha',                  color: '#FF3B30' },
  simulado:                  { label: 'Simulado',               color: '#8E8E93' },
  enfileirado_whatsapp:      { label: 'WhatsApp enfileirado',   color: '#34C759' },
  sem_integracao_whatsapp:   { label: 'Sem WhatsApp config',    color: '#FF9500' },
  email_enviado:             { label: 'E-mail enviado',         color: '#34C759' },
  email_falha:               { label: 'E-mail falhou',          color: '#FF3B30' },
  sem_integracao_email:      { label: 'Sem SMTP config',        color: '#FF9500' },
  rastreador_bloqueado:      { label: 'Rastreamento suspenso',  color: '#34C759' },
  rastreador_parcial:        { label: 'Suspensão parcial',      color: '#FF9500' },
  rastreador_falha:          { label: 'Suspensão falhou',       color: '#FF3B30' },
  // Não é falha: somos nós recusando escrever na base do cliente. Somado a
  // `rastreador_falha`, mandava procurar defeito numa integração que está boa.
  plataforma_somente_leitura: { label: 'Trava de leitura ligada', color: '#8E8E93' },
  rastreamento_reativado:    { label: 'Rastreamento reativado', color: '#34C759' },
  reativacao_parcial:        { label: 'Reativação parcial',     color: '#FF9500' },
  reativacao_falha:          { label: 'Reativação falhou',      color: '#FF3B30' },
  simulado_desbloquear:      { label: 'Simulado (sem GPS)',     color: '#8E8E93' },
  sem_integracao_traccar:    { label: 'Sem Traccar config',     color: '#FF9500' },
  simulado_bloquear:         { label: 'Simulado (sem GPS)',     color: '#8E8E93' },
  cliente_cancelado:         { label: 'Cliente cancelado',      color: '#FF3B30' },
  simulado_cancelar:         { label: 'Simulado (sem cliente)', color: '#8E8E93' },
}
function statusFriendly(s) {
  return STATUS_LABEL[s] ?? { label: s, color: '#5AC8FA' }
}

const card = { background: 'var(--color-bg-elevated, #fff)', borderRadius: 12, border: '1px solid var(--color-separator)', padding: '16px 18px' }
const sectionTitle = { fontSize: 13, fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 12 }

function diasLabel(dias) {
  if (dias === 0) return 'No vencimento'
  if (dias < 0) return `${Math.abs(dias)}d antes`
  return `D+${dias}`
}

const CHIP = {
  blue:   { cor: 'var(--color-blue)',           fundo: 'rgba(0,122,255,0.10)' },
  purple: { cor: 'var(--color-purple)',         fundo: 'rgba(175,82,222,0.12)' },
  green:  { cor: 'var(--color-green)',          fundo: 'rgba(52,199,89,0.14)' },
  orange: { cor: 'var(--color-orange)',         fundo: 'rgba(255,149,0,0.14)' },
  gray:   { cor: 'var(--color-text-secondary)', fundo: 'var(--color-surface-tertiary)' },
}

/** Chip colorido por TIPO de informação (padrão do painel). */
function Chip({ cor = 'blue', icone, children }) {
  const c = CHIP[cor] ?? CHIP.blue
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5,
      padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600,
      color: c.cor, background: c.fundo, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums',
    }}>{icone && <span>{icone}</span>}{children}</span>
  )
}

function CanalBadge({ canal }) {
  const c = CANAIS.find((x) => x.value === canal) ?? { color: '#8E8E93', label: canal }
  return <span style={{ padding: '2px 10px', borderRadius: 999, background: `${c.color}1A`, color: c.color, fontWeight: 700, fontSize: 11, textTransform: 'uppercase' }}>{c.label}</span>
}

function KpiBox({ label, value, sublabel, color }) {
  return (
    <div style={{ ...card, textAlign: 'center', padding: '14px 16px' }}>
      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: 0.5 }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, color: color || 'var(--color-text)', marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      {sublabel && <div style={{ fontSize: 11, color: 'var(--color-text-secondary)', marginTop: 2 }}>{sublabel}</div>}
    </div>
  )
}

export default function Dunning() {
  const [rules, setRules] = useState([])
  const [reguaEmFoco, setReguaEmFoco] = useState(null)
  const [steps, setSteps] = useState([])
  const [stats, setStats] = useState(null)
  const [executions, setExecutions] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [running, setRunning] = useState(false)
  const [editingStep, setEditingStep] = useState(null)
  const [stepForm, setStepForm] = useState({})
  const [toast, setToast] = useState('')
  const [showLog, setShowLog] = useState(false)
  /** Resultado da ultima simulacao. `null` = nenhuma. Ver `runNow`. */
  const [simulacao, setSimulacao] = useState(null)

  const loadAll = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [rRules, rStats] = await Promise.all([
        api.get('/dunning/rules'),
        api.get('/dunning/stats'),
      ])
      const rulesList = rRules.data.data || []
      setRules(rulesList)
      setStats(rStats.data.data)
      const def = rulesList.find((r) => r.is_default) || rulesList[0]
      if (def) {
        setReguaEmFoco(def)
        const rSteps = await api.get(`/dunning/rules/${def.id}/steps`)
        setSteps(rSteps.data.data || [])
      }
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Erro')
    } finally { setLoading(false) }
  }, [])

  useEffect(() => { loadAll() }, [loadAll])

  const flash = (msg) => { setToast(msg); setTimeout(() => setToast(''), 1800) }

  /**
   * Criar a régua — o que faltava para esta tela ter entrada.
   *
   * `POST /dunning/rules` existia desde sempre e NENHUMA tela o chamava
   * (achado em 08/09/2026, ao tentar percorrer a cobrança numa empresa nova).
   * Sem régua, a barra de abas não aparece e os controles de passo não
   * existem: a tela mandava "adicione um passo" e não havia nada para clicar.
   *
   * Medido no mesmo dia: das sete empresas, só as três que vieram do seed
   * tinham régua. As outras quatro não tinham como criar uma pelo painel.
   *
   * Nasce DESLIGADA (o servidor também passou a garantir isso): ligada, ela
   * entraria na rodada das 09:00 e a primeira execução alcança todo o passivo
   * de uma vez.
   */
  const [criandoRegua, setCriandoRegua] = useState(false)

  async function criarRegua() {
    setCriandoRegua(true)
    setError('')
    try {
      await api.post('/dunning/rules', {
        nome: 'Régua padrão',
        descricao: 'Sequência de avisos antes e depois do vencimento.',
        is_default: 1,
        ativo: 0,
      })
      flash('Régua criada — desligada. Monte os passos e use "Simular" antes de ligar.')
      await loadAll()
    } catch (err) {
      setError(err.response?.data?.message || 'Não foi possível criar a régua.')
    } finally {
      setCriandoRegua(false)
    }
  }

  /**
   * Ligar/desligar e apagar a régua.
   *
   * `PUT` e `DELETE /dunning/rules/:id` existiam e nenhuma tela os chamava
   * (achado em 25/08/2026). A tela editava PASSOS, mas a régua em si, uma vez
   * criada, não podia ser desligada nem removida pelo painel — e desligar é
   * justamente o que se quer às pressas, quando a cobrança automática começa a
   * mandar mensagem errada para a base inteira.
   */
  async function alternarAtiva(rule) {
    try {
      await api.put(`/dunning/rules/${rule.id}`, { ativo: rule.ativo ? 0 : 1 })
      flash(rule.ativo ? 'Régua desligada.' : 'Régua ligada.')
      await loadAll()
    } catch (err) {
      setError(err.response?.data?.message || 'Não foi possível alterar a régua.')
    }
  }

  async function removerRegua(rule) {
    // A régua leva os passos junto, e não há desfazer. A confirmação diz o
    // nome: numa lista de pastilhas parecidas, "tem certeza?" sozinho não
    // impede apagar a errada.
    if (!confirm(`Remover a régua "${rule.nome}" e todos os passos dela?`)) return
    try {
      await api.delete(`/dunning/rules/${rule.id}`)
      flash('Régua removida.')
      if (reguaEmFoco?.id === rule.id) { setReguaEmFoco(null); setSteps([]) }
      await loadAll()
    } catch (err) {
      setError(err.response?.data?.message || 'Não foi possível remover a régua.')
    }
  }

  async function selectRule(rule) {
    setReguaEmFoco(rule)
    try {
      const r = await api.get(`/dunning/rules/${rule.id}/steps`)
      setSteps(r.data.data || [])
    } catch (err) {
      setError(err.response?.data?.message || 'Erro ao carregar passos')
    }
  }

  function openCreateStep() {
    if (!reguaEmFoco) return
    const maxOrdem = steps.reduce((m, s) => Math.max(m, s.ordem || 0), 0)
    setEditingStep({ id: null })
    setStepForm({
      ordem: maxOrdem + 1,
      dias_offset: 0,
      canal: 'whatsapp',
      acao: 'notificar',
      assunto: '',
      mensagem: '',
      ativo: 1,
    })
  }

  function openEditStep(step) {
    setEditingStep(step)
    setStepForm({
      ordem: step.ordem,
      dias_offset: step.dias_offset,
      canal: step.canal,
      acao: step.acao,
      assunto: step.assunto || '',
      mensagem: step.mensagem || '',
      ativo: step.ativo,
    })
  }

  async function saveStep() {
    if (!reguaEmFoco) return
    setSaving(true)
    try {
      if (editingStep.id) {
        await api.put(`/dunning/steps/${editingStep.id}`, stepForm)
      } else {
        await api.post('/dunning/steps', { ...stepForm, dunning_rule_id: reguaEmFoco.id })
      }
      setEditingStep(null)
      flash('Passo salvo')
      const r = await api.get(`/dunning/rules/${reguaEmFoco.id}/steps`)
      setSteps(r.data.data || [])
    } catch (err) {
      setError(err.response?.data?.message || 'Erro ao salvar')
    } finally { setSaving(false) }
  }

  async function deleteStep(step) {
    if (!confirm(`Excluir passo ${step.ordem} (${diasLabel(step.dias_offset)})?`)) return
    try {
      await api.delete(`/dunning/steps/${step.id}`)
      flash('Passo removido')
      const r = await api.get(`/dunning/rules/${reguaEmFoco.id}/steps`)
      setSteps(r.data.data || [])
    } catch (err) {
      setError(err.response?.data?.message || 'Erro')
    }
  }

  async function runNow(dryRun) {
    setRunning(true)
    try {
      const r = await api.post('/dunning/run', { dry_run: !!dryRun })
      const d = r.data.data
      // As que ficaram de fora entram na MESMA frase, e nao num aviso a parte:
      // "4 passos sobre 92 faturas" lido sozinho parece uma rodada tranquila,
      // quando o que aconteceu foi 59 clientes nao terem sido avisados por nao
      // terem como pagar. Quem dispara a regua precisa ver os dois numeros juntos.
      const foraDaCobranca = d.sem_como_pagar
        ? ` · ${d.sem_como_pagar} sem PIX/boleto emitido, nao cobradas`
        : ''
      flash(`${d.total_passos_executados} passos sobre ${d.total_invoices_avaliadas} faturas${foraDaCobranca}${dryRun ? ' (simulado)' : ''}`)

      /**
       * SIMULAR MOSTRA O QUE SAIRIA — E NAO O LOG, QUE ESTA VAZIO.
       *
       * Ate 08/09/2026 os dois botoes caiam no mesmo lugar: rodavam e abriam o
       * "Log de Execucoes". Numa SIMULACAO esse log esta vazio **por
       * definicao** — ela nao registra nada, que e o motivo de ela existir.
       *
       * O texto de ajuda da propria tela promete que "Simular mostra
       * exatamente o que sairia", e o que a pessoa via era "Sem execucoes
       * registradas". A unica protecao recomendada antes de a cobranca
       * alcancar o cliente nao mostrava nada — e as contagens iam num aviso de
       * tres segundos, encoberto pelo modal.
       *
       * O servidor sempre devolveu `detalhes`; era o painel que os descartava.
       */
      if (dryRun) {
        setSimulacao({
          detalhes: d.detalhes || [],
          avaliadas: d.total_invoices_avaliadas,
          passos: d.total_passos_executados,
          semComoPagar: d.sem_como_pagar || 0,
        })
        return
      }

      const [rExec, rStats] = await Promise.all([
        api.get('/dunning/executions', { params: { limit: 30 } }),
        api.get('/dunning/stats'),
      ])
      setExecutions(rExec.data.data || [])
      setStats(rStats.data.data)
      setShowLog(true)
    } catch (err) {
      setError(err.response?.data?.message || 'Erro')
    } finally { setRunning(false) }
  }

  async function loadLog() {
    try {
      const r = await api.get('/dunning/executions', { params: { limit: 30 } })
      setExecutions(r.data.data || [])
      setShowLog(true)
    } catch (err) { setError(err.response?.data?.message || 'Erro') }
  }

  /* Passo pode estar desligado um a um: "8 passos" e "8 passos ativos" sao
     numeros diferentes, e quem olha a tela para saber o que vai sair precisa
     do segundo. */
  const passosAtivos = steps.filter((s) => s.ativo).length

  return (
    <div>
      <PageHeader
        title="Régua de Cobrança"
        subtitle={<>Sequência <T term="DUNNING">automatizada</T> de notificações e ações para faturas em atraso</>}
        icon="📣"
        color="red"
        right={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <button className="ios-btn ios-btn-secondary" onClick={loadLog}>Ver Log</button>
            <button className="ios-btn ios-btn-secondary" onClick={() => runNow(true)} disabled={running}>
              {running ? '...' : 'Simular'}
            </button>
            <button className="ios-btn ios-btn-primary" onClick={() => runNow(false)} disabled={running}>
              {running ? '...' : 'Executar Agora'}
            </button>
          </div>
        }
      />

      {/* KPIs */}
      {stats && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, marginBottom: 16 }}>
          <KpiBox label="Pendentes" value={fmtNum(stats.pendentes?.qtd)} sublabel={fmtBRL(stats.pendentes?.total)} color="#FF9500" />
          <KpiBox label="Atrasados" value={fmtNum(stats.atrasados?.qtd)} sublabel={fmtBRL(stats.atrasados?.total)} color="#FF3B30" />
          <KpiBox label="Execuções no mês" value={fmtNum(stats.execucoes_mes)} sublabel="ações disparadas" color="#5856D6" />
          {/* ELA ESTÁ DISPARANDO? — este cartão dizia "RÉGUA ATIVA", em verde,
              com o nome de uma régua DESLIGADA: ao lado dele a pastilha dizia
              "(inativa)" e o botão oferecia "Ligar régua". Três lugares da
              mesma tela, dois veredictos sobre a mesma coisa. A causa é o
              nome da variável — `activeRule` era a régua ABERTA na tela, não
              a ligada —, e a legenda foi escrita a partir do nome. Agora o
              rótulo, a cor e o apoio saem todos do mesmo `.ativo`, e quem
              está vendo a régua parada lê "desligada" em cinza. */}
          <KpiBox
            label={reguaEmFoco ? (reguaEmFoco.ativo ? 'Régua ligada' : 'Régua desligada') : 'Régua'}
            value={reguaEmFoco?.nome || '—'}
            sublabel={reguaEmFoco
              ? `${passosAtivos} ${passosAtivos === 1 ? 'passo ativo' : 'passos ativos'} · ${reguaEmFoco.ativo ? 'disparando' : 'não dispara'}`
              : 'nenhuma régua criada'}
            color={reguaEmFoco?.ativo ? '#34C759' : 'var(--color-text-secondary)'}
          />
        </div>
      )}

      {error && (
        <div style={{ ...card, borderColor: '#FF3B30', background: 'rgba(255,59,48,0.06)', marginBottom: 16, padding: 12 }}>
          <div style={{ color: '#FF3B30', fontWeight: 600 }}>{error}</div>
        </div>
      )}

      {/* Tabs de regras (multiplas reguas, mas tem so 1 default) */}
      {rules.length > 0 && (
        <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
          {rules.map((r) => (
            <button className="ios-btn" key={r.id} type="button" onClick={() => selectRule(r)}
              style={{ borderRadius: 999, fontWeight: 600, cursor: 'pointer',
                border: reguaEmFoco?.id === r.id ? '1px solid #007AFF' : '1px solid var(--color-separator)',
                background: reguaEmFoco?.id === r.id ? 'rgba(0,122,255,0.1)' : 'var(--color-bg-elevated, #fff)',
                color: reguaEmFoco?.id === r.id ? '#007AFF' : 'var(--color-text)' }}>
              {r.nome}
              {r.is_default ? ' ★' : ''}
              {r.ativo ? ' (ligada)' : ' (desligada)'}
            </button>
          ))}
        </div>
      )}

      {/* Tabela de passos */}
      <div style={{ ...card, padding: 0 }}>
        {/* `flexWrap`: sem ele o "+ Passo" saía pela DIREITA da tela no
            celular enquanto o título quebrava em quatro linhas à esquerda —
            o mesmo defeito do cabeçalho de Modelos de Contrato, mas aqui
            dentro do cartão, onde a regra do `.app-page-title` não alcança. */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '14px 18px', borderBottom: '1px solid var(--color-separator)' }}>
          <div style={{ ...sectionTitle, marginBottom: 0 }}>{reguaEmFoco?.nome ?? 'Sem régua'} · Passos da sequência</div>
          {reguaEmFoco && (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <button
                className="ios-btn ios-btn-secondary"
                
                onClick={() => alternarAtiva(reguaEmFoco)}
                title={reguaEmFoco.ativo ? 'Parar de disparar esta régua' : 'Voltar a disparar esta régua'}
              >
                {reguaEmFoco.ativo ? 'Desligar régua' : 'Ligar régua'}
              </button>
              <button
                className="ios-btn ios-btn-secondary"
                style={{ color: 'var(--color-red)' }}
                onClick={() => removerRegua(reguaEmFoco)}
              >
                Remover régua
              </button>
              <button className="ios-btn ios-btn-primary"  onClick={openCreateStep}>+ Passo</button>
            </div>
          )}
        </div>

        {loading ? (
          <div style={{ padding: 40, textAlign: 'center' }}>
            <div className="ios-spinner" style={{ margin: '0 auto 12px' }} />
            <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>Carregando...</div>
          </div>
        ) : !reguaEmFoco ? (
          /*
            SEM REGUA NENHUMA — O BECO SEM SAIDA.

            Ate 08/09/2026 esta tela dizia "Sem passos. Adicione um passo para
            comecar." mesmo quando a empresa nao tinha regua alguma. E nao havia
            NADA para clicar: a barra de reguas so aparece com
            `rules.length > 0`, e os controles de passo so com `reguaEmFoco`.
            `POST /dunning/rules` existia e nenhuma tela o chamava.

            O efeito, medido: das sete empresas, so as tres que vieram do seed
            tinham regua. As outras quatro nao tinham como criar uma pelo
            painel — a cobranca automatica era inalcancavel para elas.
          */
          <div style={{ padding: 40, textAlign: 'center' }}>
            <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 6 }}>
              Esta empresa ainda não tem régua de cobrança.
            </div>
            <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 18, maxWidth: 520, margin: '0 auto 18px' }}>
              A régua é a sequência que avisa o cliente antes e depois do vencimento. Ela nasce
              <strong> desligada</strong>: você monta os passos, confere no “Simular”, e só então liga.
            </div>
            <button
              type="button"
              className="ios-btn ios-btn-primary"
              disabled={criandoRegua}
              onClick={criarRegua}
            >
              {criandoRegua ? 'Criando...' : 'Criar régua de cobrança'}
            </button>
          </div>
        ) : steps.length === 0 ? (
          <div style={{ padding: '40px 20px', textAlign: 'center' }}>
            <div style={{ fontSize: 42, marginBottom: 8 }}>📋</div>
            <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>Sem passos</div>
            <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>Adicione um passo para começar a sequência.</div>
          </div>
        ) : (
          // Cada passo num CARTÃO (padrão do painel), e os cartões em GRADE:
          // borda na cor do estado (verde ativo / cinza inativo), "Passo N" +
          // badge no topo, e quando / canal / ação como chips coloridos, com a
          // mensagem abaixo.
          //
          // A grade importa MAIS aqui do que nas outras listas: a régua é uma
          // SEQUÊNCIA, e empilhada em faixas de largura cheia ela não cabia na
          // tela inteira — para comparar o passo 1 com o passo 6 era preciso
          // rolar, que é justamente quando se erra a ordem dos dias. Com três
          // por faixa os seis passos de uma régua comum se veem de uma vez.
          //
          // O `padding` é do invólucro porque o painel de fora é `padding: 0`
          // (ele desenha o próprio cabeçalho): sem isto os cartões encostavam
          // na borda do painel. 18px nas laterais, e não 14, para os cartões
          // começarem na mesma vertical do título da seção logo acima — que usa
          // `14px 18px`. Com 14 eles ficavam 4px à esquerda do título.
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(320px, 100%), 1fr))', gap: 12, padding: '14px 18px' }}>
            {steps.map((s) => (
              // `height: 100%` + coluna: a grade estica a célula até a altura
              // da faixa, e a mensagem de um passo é bem mais longa que a de
              // outro — sem isto os cartões da mesma faixa terminavam em
              // alturas diferentes e os botões ficavam em degrau.
              <div key={s.id} className="ios-card" style={{
                padding: 14, paddingLeft: 16,
                display: 'flex', flexDirection: 'column', height: '100%', boxSizing: 'border-box',
                borderLeft: `4px solid ${s.ativo ? '#34C759' : '#8E8E93'}`,
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                  <span style={{ fontWeight: 700, fontSize: 15 }}>Passo {s.ordem}</span>
                  <span style={{
                    padding: '2px 10px', borderRadius: 999, fontSize: 11, fontWeight: 700,
                    textTransform: 'uppercase', letterSpacing: 0.3,
                    color: s.ativo ? '#34C759' : '#8E8E93',
                    background: s.ativo ? 'rgba(52,199,89,0.14)' : 'var(--color-surface-tertiary)',
                  }}>{s.ativo ? 'Ativo' : 'Inativo'}</span>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                  <span style={{
                    padding: '2px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600,
                    background: s.dias_offset < 0 ? 'rgba(0,122,255,0.1)' : 'rgba(255,59,48,0.1)',
                    color: s.dias_offset < 0 ? '#007AFF' : '#FF3B30',
                  }}>{diasLabel(s.dias_offset)}</span>
                  <CanalBadge canal={s.canal} />
                  <span style={{
                    padding: '2px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600,
                    color: 'var(--color-text-secondary)', background: 'var(--color-surface-tertiary)',
                  }}>{ACOES.find((a) => a.value === s.acao)?.label ?? s.acao}</span>
                </div>
                {s.assunto && <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 2 }}>{s.assunto}</div>}
                <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', lineHeight: 1.4 }}>{s.mensagem || '—'}</div>
                {/* `acoes-cartao`: no celular estes botões ocupam a linha
                    inteira e ficam CENTRALIZADOS, como nos demais cartões do
                    painel. Sem a classe eles encostavam na borda esquerda,
                    fora do alinhamento do resto (apontado pelo dono). */}
                {/* `flexBasis: 'auto'` desfaz o `flex-basis: 100%` da classe: na
                    coluna aquele 100% vale como ALTURA e esticaria a linha de
                    botões até o pé, crescendo os botões junto. `marginTop:
                    auto` é o que cola as ações embaixo, alinhadas entre os
                    cartões da mesma faixa. */}
                <div className="acoes-cartao" style={{
                  display: 'flex', gap: 8, flexWrap: 'wrap',
                  marginTop: 'auto', flexBasis: 'auto', justifyContent: 'center', paddingTop: 10,
                }}>
                  <button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={() => openEditStep(s)}>Editar</button>
                  <button className="ios-btn ios-btn-secondary ios-btn-sm" style={{ color: 'var(--color-red)' }}
                    onClick={() => deleteStep(s)}>Excluir</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Notas */}
      <div style={{ ...card, marginTop: 16, fontSize: 12, color: 'var(--color-text-secondary)', lineHeight: 1.7 }}>
        <strong style={{ color: 'var(--color-text)' }}>Como funciona:</strong> O sistema percorre as faturas pendentes e atrasadas, calcula quantos dias faltam para o vencimento (ou quantos já se passaram), e dispara cada passo cuja janela coincide. Um passo já executado para uma fatura não repete.
        <br /><br />
        <strong style={{ color: 'var(--color-red)' }}>As ações são reais.</strong> Com a integração configurada, o passo de WhatsApp entra na fila de envio, o de e-mail sai pelo SMTP da empresa, o de SMS vai pelo gateway, e a ação de suspender desliga o dispositivo na plataforma. Cancelar muda o status do cliente. Canal sem integração cadastrada não dispara nada e fica registrado como <code>sem_integracao</code> no log — não é erro, é o passo sendo pulado.
        <br /><br />
        <strong style={{ color: 'var(--color-text)' }}>Suspender rastreamento não para o veículo.</strong> O cliente deixa de ver o carro no mapa — é a suspensão do serviço que ele paga. O carro continua circulando normalmente. Corte de motor é outra coisa, não está na régua, e não é feito em lote nem por automação.
        <br /><br />
        <strong style={{ color: 'var(--color-text)' }}>Use "Simular" antes.</strong> Ela mostra exatamente o que sairia, sem enviar nem registrar nada. É a forma de conferir a régua contra a base real antes que ela alcance seus clientes — a primeira execução pega todo o passivo de uma vez.
        <br /><br />
        <strong style={{ color: 'var(--color-text)' }}>Além do botão:</strong> quando a rotina automática está ligada, a régua roda sozinha uma vez por dia. O estado dela fica em <em>Gestão → Automações</em>.
        <br /><br />
        <strong style={{ color: 'var(--color-text)' }}>Variáveis disponíveis na mensagem:</strong> <code>{'{cliente_nome}'}</code>, <code>{'{valor}'}</code>, <code>{'{vencimento}'}</code>, <code>{'{numero}'}</code>, <code>{'{link}'}</code>.
      </div>

      {/* MODAL: Edit/Create Step */}
      {editingStep && (
        <div className="ios-modal-overlay" onClick={() => setEditingStep(null)}>
          <div className="ios-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 520 }}>
            <div className="ios-modal-header">
              <button className="ios-btn ios-btn-plain" onClick={() => setEditingStep(null)}>Cancelar</button>
              <h2>{editingStep.id ? 'Editar Passo' : 'Novo Passo'}</h2>
              <button className="ios-btn ios-btn-plain" style={{ fontWeight: 600 }} onClick={saveStep} disabled={saving}>
                {saving ? '...' : 'Salvar'}
              </button>
            </div>
            <div className="ios-modal-body">
              <div className="ios-list-header" style={{ paddingLeft: 4 }}>⏱️ Quando</div>
              <div className="ios-list" style={{ background: 'var(--color-surface-secondary)' }}>
                <div className="ios-form-row"><label>Ordem</label><input type="number" min={0} value={stepForm.ordem ?? 0} onChange={(e) => setStepForm({ ...stepForm, ordem: e.target.value })} /></div>
                <div className="ios-form-row">
                  <label>Dias offset</label>
                  <input type="number" value={stepForm.dias_offset ?? 0} onChange={(e) => setStepForm({ ...stepForm, dias_offset: e.target.value })} placeholder="-3 = 3 dias antes; 5 = 5 dias após" />
                </div>
              </div>

              <div className="ios-list-header" style={{ marginTop: 12, paddingLeft: 4 }}>📣 Envio</div>
              <div className="ios-list" style={{ background: 'var(--color-surface-secondary)' }}>
                <div className="ios-form-row">
                  <label>Canal</label>
                  <select value={stepForm.canal || 'whatsapp'} onChange={(e) => setStepForm({ ...stepForm, canal: e.target.value })}>
                    {CANAIS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                  </select>
                </div>
                <div className="ios-form-row">
                  <label>Ação</label>
                  <select value={stepForm.acao || 'notificar'} onChange={(e) => setStepForm({ ...stepForm, acao: e.target.value })}>
                    {ACOES.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
                  </select>
                </div>
                {stepForm.canal === 'email' && (
                  <div className="ios-form-row"><label>Assunto</label><input value={stepForm.assunto || ''} onChange={(e) => setStepForm({ ...stepForm, assunto: e.target.value })} /></div>
                )}
                <div className="ios-form-row"><label>Mensagem</label><textarea rows={4} value={stepForm.mensagem || ''} onChange={(e) => setStepForm({ ...stepForm, mensagem: e.target.value })} placeholder="Use {cliente_nome}, {valor}, {vencimento}, {número}, {link}" /></div>
              </div>

              <div className="ios-list-header" style={{ marginTop: 12, paddingLeft: 4 }}>🏷️ Situação</div>
              <div className="ios-list" style={{ background: 'var(--color-surface-secondary)' }}>
                <div className="ios-form-row">
                  <label>Ativo</label>
                  <select value={stepForm.ativo ?? 1} onChange={(e) => setStepForm({ ...stepForm, ativo: Number(e.target.value) })}>
                    <option value={1}>Sim</option>
                    <option value={0}>Não</option>
                  </select>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Log de Execucoes */}
      {simulacao && (
        <div className="ios-modal-overlay" onClick={() => setSimulacao(null)}>
          <div className="ios-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 820 }}>
            <div className="ios-modal-header">
              <button className="ios-btn ios-btn-plain" onClick={() => setSimulacao(null)}>Fechar</button>
              <h2>Simulação — o que sairia hoje</h2>
              <span />
            </div>
            <div className="ios-modal-body">
              <div style={{
                padding: '10px 14px', borderRadius: 8, marginBottom: 14, fontSize: 13,
                background: 'rgba(52,199,89,0.08)', color: 'var(--color-green, #248A3D)',
              }}>
                Nada foi enviado nem registrado. {simulacao.avaliadas} fatura(s) avaliada(s),
                {' '}{simulacao.passos} passo(s) disparariam
                {simulacao.semComoPagar > 0 && <> · {simulacao.semComoPagar} sem PIX/boleto emitido, não seriam cobradas</>}.
              </div>
              {simulacao.detalhes.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '28px 16px' }}>
                  <div style={{ fontSize: 40, marginBottom: 8, lineHeight: 1 }}>🤷</div>
                  <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>Nenhum passo cairia hoje</div>
                  <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
                    Ou nenhuma fatura está na janela de um passo ativo, ou todas já receberam esse passo.
                  </div>
                </div>
              ) : (
                // Um CARTÃO por envio que sairia, em GRADE. Era tabela de seis
                // colunas com 620px de largura mínima: no celular a MENSAGEM —
                // o que o cliente receberia, que é o ponto da simulação — saía
                // da tela, e o aviso "sem integração" junto com ela. Empilhada
                // em faixas resolveu isso e criou outro: a simulação de uma
                // base real traz dezenas de envios, e ver "quantos e para
                // quem" exigia rolar o modal inteiro. 280px porque o modal tem
                // 820 de largura — cabem duas colunas no desktop e uma no
                // celular.
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(280px, 100%), 1fr))', gap: 10 }}>
                  {simulacao.detalhes.map((d, i) => (
                    <div key={i} className="ios-card" style={{
                      padding: 12, paddingLeft: 14,
                      height: '100%', boxSizing: 'border-box',
                      borderLeft: `4px solid ${d.sem_integracao ? 'var(--color-orange)' : 'var(--color-green)'}`,
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
                        <span style={{ fontWeight: 700, fontSize: 14 }}>{d.cliente}</span>
                        <CanalBadge canal={d.canal} />
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                        <Chip cor="gray" icone="🧾">fatura #{d.invoice_id}</Chip>
                        <Chip cor="blue" icone="📅">
                          {d.dias_offset === 0 ? 'no vencimento'
                            : d.dias_offset < 0 ? `${-d.dias_offset}d antes`
                              : `${d.dias_offset}d depois`}
                        </Chip>
                        <Chip cor="purple" icone="⚙️">{d.acao}</Chip>
                      </div>
                      {/* Canal sem integracao nao dispara — e melhor
                          descobrir isso aqui do que no log depois. */}
                      {d.sem_integracao && (
                        <div style={{
                          fontSize: 12, fontWeight: 600, color: 'var(--color-orange)',
                          background: 'rgba(255,149,0,0.12)', borderRadius: 8, padding: '6px 10px', marginBottom: 6,
                        }}>⚠️ sem integração neste canal — este passo seria pulado</div>
                      )}
                      {d.mensagem && (
                        <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', lineHeight: 1.5 }}>
                          <span style={{ color: 'var(--color-text-tertiary)' }}>Mensagem: </span>{d.mensagem}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {showLog && (
        <div className="ios-modal-overlay" onClick={() => setShowLog(false)}>
          <div className="ios-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 720 }}>
            <div className="ios-modal-header">
              <button className="ios-btn ios-btn-plain" onClick={() => setShowLog(false)}>Fechar</button>
              <h2>Log de Execuções</h2>
              <span />
            </div>
            <div className="ios-modal-body">
              {executions.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '28px 16px' }}>
                  <div style={{ fontSize: 40, marginBottom: 8, lineHeight: 1 }}>📋</div>
                  <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>Sem execuções registradas</div>
                  <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
                    Cada passo que a régua dispara entra aqui, com o resultado.
                  </div>
                </div>
              ) : (
                // Um cartão por execução, com a borda na cor do RESULTADO:
                // verde deu certo, laranja foi pulado por falta de integração,
                // vermelho falhou. Na tabela antiga o status era a última
                // coluna — e é a única coisa que se procura num log.
                // Em GRADE: o log cresce a cada rodada da régua, e um cartão de
                // largura cheia para resultado + canal + três chips gastava
                // uma faixa inteira por linha. 260px porque o conteúdo é curto
                // e o modal tem 720 — dá duas colunas no desktop, uma no
                // celular.
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(260px, 100%), 1fr))', gap: 8 }}>
                  {executions.map((e) => {
                    const f = statusFriendly(e.status)
                    return (
                      <div key={e.id} className="ios-card" style={{
                        padding: 12, paddingLeft: 14,
                        height: '100%', boxSizing: 'border-box',
                        borderLeft: `4px solid ${f.color}`,
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
                          <span style={{ fontWeight: 700, fontSize: 14, color: f.color }}>{f.label}</span>
                          <CanalBadge canal={e.step_canal} />
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                          <Chip cor="gray" icone="🕐">{fmtDate(e.executado_em)}</Chip>
                          <Chip cor="gray" icone="🧾">fatura #{e.invoice_id}</Chip>
                          <Chip cor="blue" icone="📅">{diasLabel(e.step_dias_offset)}</Chip>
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

      {toast && (
        <div style={{ position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)', background: 'rgba(0,0,0,0.85)', color: '#fff', padding: '10px 18px', borderRadius: 999, fontSize: 13, fontWeight: 500, zIndex: 9999 }}>
          {toast}
        </div>
      )}
    </div>
  )
}
