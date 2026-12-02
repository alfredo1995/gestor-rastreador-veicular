import { useState, useEffect, useCallback } from 'react'
import api from '../services/api'
import PageHeader from '../components/PageHeader'

// Nome tecnico do job -> o que ele faz, em portugues de quem opera.
const JOBS = {
  'fila-whatsapp': {
    label: 'Fila de WhatsApp',
    icone: '💬',
    desc: 'Entrega as mensagens que a régua, o NPS e a agenda deixaram na fila.',
  },
  'sync-posicoes': {
    label: 'Posições do Mapa',
    icone: '🛰️',
    desc: 'Busca na plataforma de rastreamento onde cada veículo está agora.',
  },
  'regua-cobranca': {
    label: 'Régua de Cobrança',
    icone: '📣',
    desc: 'Percorre as faturas e dispara os passos da régua no horário marcado.',
  },
  'faturas-recorrentes': {
    label: 'Faturas Recorrentes',
    icone: '🧾',
    desc: 'Cria a fatura do mês para quem tem mensalidade e ainda não recebeu.',
  },
  // Os oito abaixo entraram em 01/10/2026. Até então o mapa cobria QUATRO dos
  // doze jobs, e os outros apareciam com o nome técnico cru — `sync-eventos`,
  // `ipca`, `retencao-de-dados` — e sem uma linha de explicação. Quem opera
  // via oito caixas que não dizem o que fazem, e a mais perigosa delas
  // (`sync-cadastros`, a única que sobrescreve cadastro) era indistinguível
  // das outras sete.
  'sync-eventos': {
    label: 'Eventos do Rastreador',
    icone: '🚨',
    desc: 'Traz da plataforma os alarmes do aparelho — corte de energia, pânico, violação. Só lê e guarda: nada aqui age sobre o veículo.',
  },
  'fila-plataforma': {
    label: 'Fila para a Plataforma',
    icone: '📤',
    desc: 'Insiste no que a plataforma recusou — cadastro, suspensão, reativação. Sem ele, uma recusa morria no log e ninguém tentava de novo.',
  },
  'sync-cadastros': {
    label: 'Cadastros da Plataforma',
    icone: '⬇️',
    desc: 'ÚNICO que escreve POR CIMA do cadastro do RASTOR: traz clientes, geocercas, modelos e aparelhos da plataforma e sobrescreve. Por isso nasce desligado.',
  },
  'conferir-cobrancas': {
    label: 'Conferir Cobranças',
    icone: '🔎',
    desc: 'Pergunta ao gateway se as cobranças em aberto foram pagas. É a rede para quando o webhook se perde — e ele se perde.',
  },
  'emitir-cobrancas': {
    label: 'Emitir Cobranças',
    icone: '💳',
    desc: 'Gera o PIX ou o boleto das faturas recorrentes. Sem ele a fatura existe e o cliente não tem como pagar.',
  },
  ipca: {
    label: 'IPCA (IBGE)',
    icone: '📈',
    desc: 'Baixa o índice do mês do IBGE para alimentar o reajuste anual. Só lê uma API pública.',
  },
  vigia: {
    label: 'Vigia',
    icone: '🛡️',
    desc: 'Confere as invariantes do sistema e avisa por Telegram e e-mail quando alguma quebra.',
  },
  'retencao-de-dados': {
    label: 'Descarte de Dados (LGPD)',
    icone: '🗑️',
    desc: 'Apaga histórico de rota, mensagens e leads que passaram do prazo do cadastro da empresa. Prazo zero = não apaga nada, e é o padrão.',
  },
}

function quandoFoi(iso) {
  if (!iso) return 'ainda não rodou'
  const d = new Date(iso)
  const minutos = Math.floor((Date.now() - d.getTime()) / 60000)
  if (minutos < 1) return 'agora há pouco'
  if (minutos < 60) return `há ${minutos} min`
  if (minutos < 1440) return `há ${Math.floor(minutos / 60)} h`
  return d.toLocaleString('pt-BR')
}

// Como cada contador do resultado se lê: [singular, plural]. O nome técnico
// da chave sozinho produz "1 empresas", e a tela mostra isso o dia inteiro.
const CONTADORES = {
  empresas: ['empresa', 'empresas'],
  enviadas: ['mensagem enviada', 'mensagens enviadas'],
  adiadas: ['adiada para depois', 'adiadas para depois'],
  desistidas: ['desistida', 'desistidas'],
  destravadas: ['destravada', 'destravadas'],
  gravadas: ['posição gravada', 'posições gravadas'],
  sem_veiculo: ['posição sem veículo cadastrado', 'posições sem veículo cadastrado'],
  geradas: ['fatura gerada', 'faturas geradas'],
  avaliadas: ['fatura avaliada', 'faturas avaliadas'],
  passos: ['passo disparado', 'passos disparados'],
}

// Chave desconhecida: tira o "s" final no singular. Cobre os contadores que
// vierem a existir sem que a tela precise ser editada junto.
function rotuloDoContador(chave, valor) {
  const par = CONTADORES[chave]
  if (par) return par[valor === 1 ? 0 : 1]
  const nome = chave.replace(/_/g, ' ')
  return valor === 1 ? nome.replace(/s$/, '') : nome
}

// O resultado de cada job tem forma própria; percorrer os contadores evita
// ter que ensinar a tela sobre cada um deles.
function resumoDoResultado(r) {
  if (!r || typeof r !== 'object') return null
  const partes = Object.entries(r)
    .filter(([, v]) => typeof v === 'number' && v > 0)
    .map(([k, v]) => `${v} ${rotuloDoContador(k, v)}`)
  return partes.length ? partes.join(' · ') : 'nada a fazer'
}

/**
 * O CANAL dá o ícone e a cor do chip; a AÇÃO dá a cor da borda do cartão.
 *
 * São duas perguntas diferentes e as duas se fazem de relance: "por onde isto
 * sai?" e "isto é grave?". Antes o cartão respondia uma só, e com a LETRA do
 * canal (W, S, @) dentro de um quadrado colorido — o mesmo símbolo-que-não-é-
 * símbolo que o painel deixou de usar em 01/10.
 *
 * Mantido como campo próprio, e não deduzido do ícone: o agrupamento por canal
 * passava por `a.icon === 'W'`, então trocar o desenho quebraria a tela.
 */
const CANAL = {
  whatsapp: { rotulo: 'WhatsApp', icone: '💬', chip: 'green' },
  sms:      { rotulo: 'SMS',      icone: '📱', chip: 'blue' },
  email:    { rotulo: 'E-mail',   icone: '✉️', chip: 'orange' },
  sistema:  { rotulo: 'Sistema',  icone: '⚙️', chip: 'purple' },
}

/** Cor da borda: o que a ação FAZ. Vermelho cobra vencido, verde é boa notícia. */
const COR_DA_ACAO = {
  cobranca: '#FF3B30',
  lembrete: '#FF9500',
  confirmacao: '#34C759',
  operacao: '#5856D6',
}

/*
 * O primeiro item desta lista dizia "Bloquear Inadimplentes / Bloqueia
 * clientes com faturas vencidas", em vermelho e com ícone de alerta. Ele muda
 * um rótulo no CRM: nenhum veículo para, e nenhum deixa de ser rastreado.
 *
 * Quem clicasse teria toda razão em acreditar que os carros pararam — e essa
 * crença dura até o cliente inadimplente aparecer rodando. Três coisas
 * diferentes se chamavam "bloqueio" no sistema; ver o cabeçalho de
 * `automations.routes.ts` para as três.
 */
const automations = [
  { key: 'marcar-inadimplentes', label: 'Marcar Inadimplentes', canal: 'sistema', acao: 'lembrete', desc: 'Muda o status no CRM de quem tem fatura vencida. O veículo continua sendo rastreado e continua circulando.' },
  { key: 'generate-invoices', label: 'Gerar Faturas Recorrentes', canal: 'sistema', acao: 'operacao', desc: 'Cria faturas para o próximo ciclo' },
  { key: 'notify-overdue', label: 'Notificar Atraso', canal: 'whatsapp', acao: 'cobranca', desc: 'Envia lembrete de faturas vencidas via WhatsApp' },
  { key: 'notify-due-soon', label: 'Lembrete de Vencimento', canal: 'whatsapp', acao: 'lembrete', desc: 'Avisa faturas próximas do vencimento via WhatsApp' },
  { key: 'notify-payment', label: 'Confirmar Pagamento', canal: 'whatsapp', acao: 'confirmacao', desc: 'Notifica pagamentos confirmados via WhatsApp' },
  { key: 'process-whatsapp-queue', label: 'Processar Fila', canal: 'whatsapp', acao: 'operacao', desc: 'Processa mensagens pendentes na fila' },
  { key: 'notify-overdue-sms', label: 'Notificar Atraso', canal: 'sms', acao: 'cobranca', desc: 'Envia SMS de cobrança para faturas vencidas' },
  { key: 'notify-due-soon-sms', label: 'Lembrete de Vencimento', canal: 'sms', acao: 'lembrete', desc: 'Envia SMS avisando vencimento próximo' },
  { key: 'notify-payment-sms', label: 'Confirmar Pagamento', canal: 'sms', acao: 'confirmacao', desc: 'Envia SMS confirmando pagamento recebido' },
  { key: 'notify-overdue-email', label: 'Notificar Atraso', canal: 'email', acao: 'cobranca', desc: 'Envia e-mail de cobrança para faturas vencidas' },
  { key: 'notify-due-soon-email', label: 'Lembrete de Vencimento', canal: 'email', acao: 'lembrete', desc: 'Envia e-mail avisando vencimento próximo' },
  { key: 'notify-payment-email', label: 'Confirmar Pagamento', canal: 'email', acao: 'confirmacao', desc: 'Envia e-mail confirmando pagamento recebido' },
]

/**
 * O QUE PEDE CONFIRMACAO, E POR QUE.
 *
 * Achado em 08/09/2026: um clique em "Gerar Faturas Recorrentes" criou duas
 * faturas na hora, sem uma pergunta e sem um total. Ali eram duas; numa frota
 * de quatrocentas placas sao quatrocentas, do mesmo clique.
 *
 * O sistema ja sabe fazer melhor — a atribuicao de plano em lote da v6.8.29
 * mostra quantas placas e quanto por mes ANTES de aplicar, com o argumento de
 * que decidir sem ver o total e decidir no escuro. A acao que literalmente
 * cobra o cliente nao tinha o mesmo cuidado.
 *
 * O criterio e ALCANCE, e nao gravidade sentida: entra tudo que sai do painel
 * — cria documento financeiro ou chega ao cliente. `marcar-inadimplentes` fica
 * de fora porque so muda um rotulo no CRM (o proprio texto dele diz que o
 * veiculo continua rodando), e confirmar o que nao sai daqui ensina a clicar
 * "sim" sem ler, que e o que estraga a confirmacao das outras.
 *
 * NAO ha previa com numeros porque nenhuma destas rotas tem simulacao — invocar
 * uma so para contar exigiria backend novo. Entao a confirmacao diz o que vai
 * acontecer, que e o minimo honesto: prometer um total que nao se sabe seria
 * pior que nao mostrar total nenhum.
 */
const CONSEQUENCIA = {
  'generate-invoices':
    'Cria faturas de verdade para todos os clientes com mensalidade que ainda não receberam a deste ciclo. Não há desfazer em lote.',
  'process-whatsapp-queue':
    'ENVIA agora as mensagens que estao na fila. Elas chegam ao WhatsApp do cliente.',
  'notify-overdue': 'Manda WhatsApp para TODOS os clientes com fatura vencida.',
  'notify-due-soon': 'Manda WhatsApp para todos os clientes com fatura perto do vencimento.',
  'notify-payment': 'Manda WhatsApp para todos os clientes com pagamento confirmado.',
  'notify-overdue-sms': 'Manda SMS para TODOS os clientes com fatura vencida — e SMS tem custo por mensagem.',
  'notify-due-soon-sms': 'Manda SMS para todos os clientes com fatura perto do vencimento — SMS tem custo por mensagem.',
  'notify-payment-sms': 'Manda SMS para todos os clientes com pagamento confirmado — SMS tem custo por mensagem.',
  'notify-overdue-email': 'Manda e-mail de cobranca para TODOS os clientes com fatura vencida.',
  'notify-due-soon-email': 'Manda e-mail para todos os clientes com fatura perto do vencimento.',
  'notify-payment-email': 'Manda e-mail para todos os clientes com pagamento confirmado.',
}

const CHIP = {
  blue:   { cor: 'var(--color-blue)',           fundo: 'rgba(0,122,255,0.10)' },
  purple: { cor: 'var(--color-purple)',         fundo: 'rgba(175,82,222,0.12)' },
  green:  { cor: 'var(--color-green)',          fundo: 'rgba(52,199,89,0.14)' },
  orange: { cor: 'var(--color-orange)',         fundo: 'rgba(255,149,0,0.14)' },
  red:    { cor: '#FF3B30',                     fundo: 'rgba(255,59,48,0.12)' },
  gray:   { cor: 'var(--color-text-secondary)', fundo: 'var(--color-surface-tertiary)' },
}

/** Chip colorido por TIPO de informação (padrão do painel). */
function Chip({ cor = 'blue', icone, children }) {
  const c = CHIP[cor] ?? CHIP.blue
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5,
      padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600,
      color: c.cor, background: c.fundo, whiteSpace: 'nowrap',
    }}>{icone && <span>{icone}</span>}{children}</span>
  )
}

/** Cabeçalho de seção: ícone + título, no formato do resto do painel. */
function Secao({ icone, titulo, acao, children }) {
  return (
    <div style={{ marginBottom: 20 }}>
      <div className="ios-list-header" style={{ padding: '4px 2px 8px', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 15 }}>{icone}</span>{titulo}
        {acao}
      </div>
      {children}
    </div>
  )
}

const grade = { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 12 }

export default function Automations() {
  const [results, setResults] = useState({})
  const [running, setRunning] = useState({})
  // Qual acao esta esperando confirmacao. Uma de cada vez: abrir a segunda
  // fecha a primeira, e ninguem confirma no cartao errado.
  const [confirmando, setConfirmando] = useState(null)
  const [workers, setWorkers] = useState(null)

  const carregarWorkers = useCallback(async () => {
    try {
      const res = await api.get('/automations/workers')
      setWorkers(res.data?.data ?? [])
    } catch {
      // Servidor antigo não tem a rota. Sem painel é melhor do que erro na tela.
      setWorkers([])
    }
  }, [])

  useEffect(() => { carregarWorkers() }, [carregarWorkers])

  async function run(auto) {
    setConfirmando(null)
    setRunning(prev => ({ ...prev, [auto.key]: true }))
    try {
      const res = await api.post(`/automations/${auto.key}`)
      setResults(prev => ({ ...prev, [auto.key]: { success: true, message: res.data.message || 'Executado com sucesso!' } }))
    } catch (err) {
      setResults(prev => ({ ...prev, [auto.key]: { success: false, message: err.response?.data?.message || 'Erro ao executar' } }))
    } finally {
      setRunning(prev => ({ ...prev, [auto.key]: false }))
      carregarWorkers()
    }
  }

  // Agrupar por canal — agora pelo campo `canal`, e não pela letra do ícone.
  const porCanal = (c) => automations.filter(a => a.canal === c)

  function renderCard(auto) {
    const canal = CANAL[auto.canal] ?? CANAL.sistema
    const pedeConfirmacao = Boolean(CONSEQUENCIA[auto.key])
    return (
      <div key={auto.key} className="ios-card" style={{
        padding: 16, paddingLeft: 18,
        borderLeft: `4px solid ${COR_DA_ACAO[auto.acao] ?? COR_DA_ACAO.operacao}`,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
          <span style={{
            width: 32, height: 32, borderRadius: 10, flexShrink: 0,
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            background: CHIP[canal.chip].fundo, fontSize: 16,
          }}>{canal.icone}</span>
          <span style={{ fontWeight: 700, fontSize: 15 }}>{auto.label}</span>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
          <Chip cor={canal.chip} icone={canal.icone}>{canal.rotulo}</Chip>
          {/* Quem SAI do painel avisa antes de ser clicado, não depois: é a
              diferença entre "manda para todo mundo" e "mexe num rótulo". */}
          {pedeConfirmacao
            ? <Chip cor="orange" icone="⚠️">pergunta antes</Chip>
            : <Chip cor="gray" icone="🏠">não sai do painel</Chip>}
        </div>

        <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 14, lineHeight: 1.5 }}>{auto.desc}</div>

        {confirmando === auto.key ? (
          <div className="ios-card" style={{
            padding: '12px 14px', marginBottom: 10,
            borderLeft: '4px solid var(--color-orange)',
            background: 'rgba(255,149,0,0.08)',
          }}>
            <div style={{ fontSize: 13, marginBottom: 12, display: 'flex', gap: 8, alignItems: 'flex-start' }}>
              <span style={{ fontSize: 16, flexShrink: 0 }}>⚠️</span>
              <span>{CONSEQUENCIA[auto.key]}</span>
            </div>
            <div className="acoes-cartao" style={{ display: 'flex', gap: 8 }}>
              <button
                className="ios-btn ios-btn-danger ios-btn-sm"
                onClick={() => run(auto)}
                disabled={running[auto.key]}
              >
                {running[auto.key] ? 'Executando...' : 'Confirmar'}
              </button>
              <button className="ios-btn ios-btn-sm" onClick={() => setConfirmando(null)}>
                Cancelar
              </button>
            </div>
          </div>
        ) : (
          <button
            className="ios-btn ios-btn-primary ios-btn-sm"
            // Acao que sai do painel pergunta antes; a que so mexe no CRM, nao.
            onClick={() => (pedeConfirmacao ? setConfirmando(auto.key) : run(auto))}
            disabled={running[auto.key]}
          >
            {running[auto.key] ? 'Executando...' : '▶ Executar agora'}
          </button>
        )}

        {results[auto.key] && (
          <div className="ios-card" style={{
            marginTop: 10, padding: '8px 12px', fontSize: 13,
            borderLeft: `4px solid ${results[auto.key].success ? 'var(--color-green)' : '#FF3B30'}`,
            color: results[auto.key].success ? 'var(--color-green)' : '#FF3B30',
          }}>
            {results[auto.key].success ? '✅ ' : '❌ '}{results[auto.key].message}
          </div>
        )}
      </div>
    )
  }

  function renderWorker(w) {
    const info = JOBS[w.nome] ?? { label: w.nome, desc: '', icone: '⚙️' }
    // Três estados, três cores: rodando agora (azul), ligado e esperando a
    // hora (verde), desligado (cinza). O ponto colorido de 8px dizia os três
    // com a mesma mancha, e "desligado" é o que precisa saltar.
    const estado = w.rodando
      ? { cor: '#007AFF', rotulo: 'rodando agora', chip: 'blue', icone: '⏳' }
      : w.ligado
        ? { cor: '#34C759', rotulo: 'ligado', chip: 'green', icone: '✅' }
        : { cor: '#8E8E93', rotulo: 'desligado', chip: 'gray', icone: '⏸️' }
    const resumo = resumoDoResultado(w.ultimo_resultado)
    return (
      <div key={w.nome} className="ios-card" style={{
        padding: 16, paddingLeft: 18, borderLeft: `4px solid ${estado.cor}`,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
          <span style={{ fontSize: 16 }}>{info.icone ?? '⚙️'}</span>
          <span style={{ fontWeight: 700, fontSize: 15 }}>{info.label}</span>
          <Chip cor={estado.chip} icone={estado.icone}>{estado.rotulo}</Chip>
        </div>

        {info.desc && (
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 10, lineHeight: 1.5 }}>{info.desc}</div>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          <Chip cor="purple" icone="⏰">{w.agendamento}</Chip>
          <Chip cor="gray" icone="🕐">{quandoFoi(w.ultima_execucao)}</Chip>
          {w.execucoes > 0 && (
            <Chip cor="gray" icone="🔁">{w.execucoes} execuç{w.execucoes === 1 ? 'ão' : 'ões'}</Chip>
          )}
        </div>

        {/* O ERRO vem depois dos chips e em bloco próprio: era uma linha
            vermelha de 12px no meio de outras três do mesmo tamanho. */}
        {w.ultimo_erro ? (
          <div style={{
            marginTop: 10, padding: '8px 12px', borderRadius: 10, fontSize: 12,
            background: 'rgba(255,59,48,0.10)', color: '#FF3B30',
          }}>⚠️ {w.ultimo_erro}</div>
        ) : resumo ? (
          <div style={{ marginTop: 10, fontSize: 12, color: 'var(--color-text-secondary)' }}>
            <span style={{ color: 'var(--color-text-tertiary)' }}>Última rodada: </span>{resumo}
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <div>
      <PageHeader
        title="Automações"
        icon="⚙️"
        color="indigo"
        subtitle="O que roda sozinho, e o que você pode disparar agora à mão."
        right={<button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={carregarWorkers}>Atualizar</button>}
      />

      {/* Rotinas automáticas — o que roda sozinho, sem ninguém clicar */}
      {workers && workers.length > 0 && (
        <Secao icone="🤖" titulo="Rotinas automáticas — rodam sozinhas">
          <div style={grade}>{workers.map(renderWorker)}</div>
        </Secao>
      )}

      <Secao icone="⚙️" titulo="Sistema">
        <div style={grade}>{porCanal('sistema').map(renderCard)}</div>
      </Secao>

      <Secao icone="💬" titulo="WhatsApp">
        <div style={grade}>{porCanal('whatsapp').map(renderCard)}</div>
      </Secao>

      <Secao icone="📱" titulo="SMS">
        <div style={grade}>{porCanal('sms').map(renderCard)}</div>
      </Secao>

      <Secao icone="✉️" titulo="E-mail">
        <div style={grade}>{porCanal('email').map(renderCard)}</div>
      </Secao>
    </div>
  )
}
