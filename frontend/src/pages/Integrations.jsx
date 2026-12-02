import { useState, useEffect, useCallback } from 'react'
import api from '../services/api'
import { Toast } from '../utils/ui'
import { copyToClipboard } from '../utils/formatting'
import PageHeader from '../components/PageHeader'

/**
 * Integracoes da empresa.
 *
 * ─── Duas fontes, e a que vale ────────────────────────────────────────
 * O WhatsApp e lido de `GET /integrations` (tabela `tenant_integrations`) e
 * NAO das colunas `integ_whatsapp_*` de `tenants`, que os outros cartoes ainda
 * usam. A razao e simples: `tenant_integrations` e de onde o worker da fila
 * tira a credencial na hora de enviar. Mostrar a coluna antiga faria a tela
 * dizer "configurado" para uma empresa cujas mensagens nao sairiam — e o
 * contrario tambem.
 *
 * Os outros quatro cartoes continuam na fonte antiga por enquanto. Quando
 * ganharem formulario, devem migrar para ca pelo mesmo motivo.
 */

/**
 * A cor da borda do cartão, pelo mesmo tom do badge.
 *
 * Verde está ligado, laranja está cadastrado e NÃO envia, cinza nem existe.
 * A borda repete o badge de propósito: é ela que se lê de longe, e a pergunta
 * desta tela é "o que ainda falta ligar?".
 */
const HEX_DO_TOM = {
  green: '#34C759',
  orange: '#FF9500',
  red: '#FF3B30',
  gray: 'var(--color-text-tertiary)',
}

/** Cabeçalho de seção do formulário: ícone + título (padrão do painel). */
function SecaoTitulo({ icone, titulo }) {
  return (
    <div className="ios-list-header" style={{
      padding: '2px 2px 8px', display: 'flex', alignItems: 'center', gap: 7, marginTop: 4,
    }}>
      <span style={{ fontSize: 15 }}>{icone}</span>{titulo}
    </div>
  )
}

/** Rotulo e campos por provedor de WhatsApp. */
const PROVEDORES_WHATSAPP = {
  zapmax: {
    nome: 'ZapMax Brasil',
    precisaUrl: false,
    ajudaToken:
      'Token da CONEXAO, nao da conta. No painel ZapMax: menu "Conexoes" > editar a conexao > campo de token.',
  },
  wppconnect: {
    nome: 'WPPConnect / Wuzapi',
    precisaUrl: true,
    ajudaToken: 'Chave da API do seu servidor WPPConnect.',
  },
}

export default function Integrations() {
  const [settings, setSettings] = useState(null)
  const [loading, setLoading] = useState(true)
  const [stats, setStats] = useState(null)
  const [linhas, setLinhas] = useState([])
  /** Falso quando o perfil nao pode escrever integracao (rota exige admin). */
  const [podeEditar, setPodeEditar] = useState(false)
  const [toast, setToast] = useState('')

  const [showModal, setShowModal] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [erroForm, setErroForm] = useState('')
  const [form, setForm] = useState({ provedor: 'zapmax', token: '', tokenWebhook: '', url: '', session_id: '', status: 'ativo' })
  /**
   * Endereco e estado do token do webhook do bot (`GET /bot/config`).
   *
   * Desde 16/09/2026 o webhook do bot so aceita chamada com o token que a
   * empresa cadastra — e ate esta data a tela nao tinha onde cadastrar: quem
   * ligasse o bot levaria 401 em toda mensagem, sem pista do motivo.
   */
  const [botWebhook, setBotWebhook] = useState(null)

  const [showSmtp, setShowSmtp] = useState(false)
  const [formSmtp, setFormSmtp] = useState({
    servidor: '', porta: '587', seguro: false, usuario: '', senha: '', remetente: '', status: 'ativo',
  })

  // Um modal de teste so, para os dois tipos. `tipoTeste` decide o rotulo, o
  // exemplo e a rota — duplicar o modal por integracao faria a proxima nascer
  // com um terceiro.
  const [showTeste, setShowTeste] = useState(false)
  const [tipoTeste, setTipoTeste] = useState('whatsapp')
  const [numeroTeste, setNumeroTeste] = useState('')
  const [testando, setTestando] = useState(false)
  const [resultadoTeste, setResultadoTeste] = useState(null)

  const avisar = useCallback((m) => {
    setToast(m)
    setTimeout(() => setToast(''), 1800)
  }, [])

  const carregar = useCallback(async () => {
    const [me, st, lista] = await Promise.all([
      api.get('/auth/me').then(r => r.data?.data).catch(() => null),
      api.get('/integrations/stats').then(r => r.data?.data).catch(() => null),
      // 403 aqui significa perfil sem permissao de escrita — a tela continua
      // aparecendo, so sem os botoes.
      api.get('/integrations').then(r => ({ ok: true, itens: r.data?.data ?? [] })).catch(() => ({ ok: false, itens: [] })),
    ])
    setSettings(me?.tenant || {})
    setStats(st)
    setLinhas(lista.itens)
    setPodeEditar(lista.ok)
  }, [])

  useEffect(() => {
    carregar().finally(() => setLoading(false))
  }, [carregar])

  // Cada cartao le a MESMA fonte que o servico correspondente le na hora de
  // trabalhar. Levantado em 21/08/2026, servico por servico:
  //
  //   whatsapp  -> tenant_integrations           (provedor.ts)
  //   smtp      -> tenant_integrations           (email-service.ts)
  //   sms       -> tenant_integrations           (sms-service.ts)
  //   asaas     -> tenant_integrations, e SO se faltar cai em tenants.integ_billing_*
  //   traccar   -> tenants.api_*, e SO se faltar cai em tenant_integrations
  //
  // Os cartoes de SMTP e SMS liam `tenants.integ_smtp_*` / `integ_sms_*`, que
  // NENHUM servico consulta: diriam "nao configurado" para uma empresa com o
  // e-mail funcionando, e "configurado" para uma que nao envia nada. Mesmo
  // defeito que o cartao do WhatsApp tinha.
  const porTipo = (t) => linhas.find(l => l.tipo === t) || null
  const linhaWhats = porTipo('whatsapp')
  const linhaSmtp = porTipo('smtp')
  const linhaSms = porTipo('sms')
  const linhaAsaas = porTipo('asaas')
  const cfgWhats = (() => {
    try { return linhaWhats?.config_extra ? JSON.parse(linhaWhats.config_extra) : {} } catch { return {} }
  })()
  const provedorWhats = PROVEDORES_WHATSAPP[cfgWhats.provedor] ? cfgWhats.provedor : 'wppconnect'

  /** 32 bytes aleatorios em base64url — forte o bastante e seguro em URL. */
  function gerarTokenWebhook() {
    const bytes = new Uint8Array(32)
    crypto.getRandomValues(bytes)
    const b64 = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    setForm(f => ({ ...f, tokenWebhook: b64 }))
  }

  function abrirModal() {
    setErroForm('')
    setBotWebhook(null)
    api.get('/bot/config').then(r => setBotWebhook(r.data?.data ?? null)).catch(() => setBotWebhook(null))
    if (linhaWhats) {
      setForm({
        provedor: provedorWhats,
        token: '', // nunca vem do servidor; em branco = manter o atual
        tokenWebhook: '', // idem
        url: linhaWhats.url || '',
        session_id: linhaWhats.session_id || '',
        status: linhaWhats.status || 'ativo',
      })
    } else {
      setForm({ provedor: 'zapmax', token: '', tokenWebhook: '', url: '', session_id: '', status: 'ativo' })
    }
    setShowModal(true)
  }

  async function salvar() {
    setErroForm('')
    const meta = PROVEDORES_WHATSAPP[form.provedor]

    // Token so e obrigatorio quando ainda nao ha nenhum gravado. Em edicao,
    // branco quer dizer "nao mexa no que ja esta la" — pedir o token de novo a
    // cada ajuste de URL levaria a colar credencial em lugar errado.
    if (!linhaWhats && !form.token.trim()) {
      setErroForm('Informe o token.')
      return
    }
    if (meta.precisaUrl && !form.url.trim()) {
      setErroForm('Para este provedor a URL do servidor e obrigatória.')
      return
    }

    const corpo = {
      tipo: 'whatsapp',
      status: form.status,
      // String vazia, e NAO `null`, quando o provedor nao usa o campo.
      // No update o backend descarta os campos nulos (e assim que "manter o
      // token atual" funciona) — mandar `null` aqui deixaria a URL do provedor
      // ANTERIOR gravada. Trocando de WPPConnect para ZapMax, os envios iriam
      // parar no servidor velho, com token novo, e ninguem entenderia por que.
      url: meta.precisaUrl ? form.url.trim() : '',
      session_id: meta.precisaUrl ? form.session_id.trim() : '',
      config_extra: { ...cfgWhats, provedor: form.provedor },
    }
    // O token vai no `api_key`, que o backend cifra antes de gravar. Campo
    // ausente no PUT = mantem o que estava.
    if (form.token.trim()) corpo.api_key = form.token.trim()
    // Token do webhook do bot: vai em `api_secret`, que o backend tambem cifra.
    // Mesma regra — em branco mantem o atual.
    if (form.tokenWebhook.trim()) corpo.api_secret = form.tokenWebhook.trim()

    setSalvando(true)
    try {
      // POST faz as duas coisas: cria se nao existe, atualiza se ja ha linha
      // do mesmo `tipo`. E o comportamento do proprio endpoint.
      await api.post('/integrations', corpo)
      setShowModal(false)
      await carregar()
      avisar('Integracao salva.')
    } catch (e) {
      setErroForm(e?.response?.data?.message || 'Não foi possível salvar.')
    } finally {
      setSalvando(false)
    }
  }

  const cfgSmtp = (() => {
    try { return linhaSmtp?.config_extra ? JSON.parse(linhaSmtp.config_extra) : {} } catch { return {} }
  })()

  function abrirModalSmtp() {
    setErroForm('')
    if (linhaSmtp) {
      // `url` chega como "host:port" ou so "host" — o backend aceita os dois.
      const [host, porta] = String(linhaSmtp.url || '').split(':')
      setFormSmtp({
        servidor: host || '',
        porta: porta || String(cfgSmtp.port || 587),
        seguro: typeof cfgSmtp.secure === 'boolean' ? cfgSmtp.secure : Number(porta) === 465,
        usuario: linhaSmtp.usuario || '',
        senha: '', // nunca vem do servidor; em branco = manter a atual
        remetente: '',
        status: linhaSmtp.status || 'ativo',
      })
    } else {
      setFormSmtp({ servidor: '', porta: '587', seguro: false, usuario: '', senha: '', remetente: '', status: 'ativo' })
    }
    setShowSmtp(true)
  }

  async function salvarSmtp() {
    setErroForm('')
    const servidor = formSmtp.servidor.trim()
    const usuario = formSmtp.usuario.trim()
    const porta = Number(formSmtp.porta)

    if (!servidor) { setErroForm('Informe o endereço do servidor (ex.: smtp.gmail.com).'); return }
    if (!Number.isFinite(porta) || porta <= 0) { setErroForm('Porta inválida.'); return }
    if (!usuario) { setErroForm('Informe o usuário do servidor.'); return }
    // Mesma regra do WhatsApp: senha só é obrigatória no cadastro inicial.
    if (!linhaSmtp && !formSmtp.senha.trim()) { setErroForm('Informe a senha.'); return }

    const corpo = {
      tipo: 'smtp',
      status: formSmtp.status,
      url: `${servidor}:${porta}`,
      usuario,
      // `secure` explícito, e não deduzido da porta: há servidor em 587 com TLS
      // implícito e servidor em 465 sem ele. Deduzir acerta na maioria e falha
      // em silêncio na minoria, com erro de handshake que não diz isso.
      config_extra: { ...cfgSmtp, port: porta, secure: formSmtp.seguro },
    }
    if (formSmtp.senha.trim()) corpo.senha = formSmtp.senha.trim()
    // O remetente mora em `api_key` (o backend cifra, e o serviço decifra).
    // Em branco, o próprio usuário vira o remetente.
    if (formSmtp.remetente.trim()) corpo.api_key = formSmtp.remetente.trim()

    setSalvando(true)
    try {
      await api.post('/integrations', corpo)
      setShowSmtp(false)
      await carregar()
      avisar('Servidor de e-mail salvo.')
    } catch (e) {
      setErroForm(e?.response?.data?.message || 'Não foi possível salvar.')
    } finally {
      setSalvando(false)
    }
  }

  function abrirTeste(tipo) {
    setTipoTeste(tipo)
    setResultadoTeste(null)
    setNumeroTeste('')
    setShowTeste(true)
  }

  async function testar() {
    const linha = tipoTeste === 'smtp' ? linhaSmtp : linhaWhats
    if (!linha) return
    setTestando(true)
    setResultadoTeste(null)
    try {
      const destino = numeroTeste.trim() || undefined
      const { data } = await api.post(
        `/integrations/${linha.id}/test`,
        tipoTeste === 'smtp' ? { email: destino } : { numero: destino }
      )
      setResultadoTeste(data?.data || null)
    } catch (e) {
      setResultadoTeste({ success: false, message: e?.response?.data?.message || 'Falha ao testar.' })
    } finally {
      setTestando(false)
    }
  }

  if (loading) {
    return (
      <div>
        <PageHeader title="Integrações" icon="🔗" color="cyan" />
        <div className="ios-loading"><div className="ios-spinner" /></div>
      </div>
    )
  }

  const metaWhats = PROVEDORES_WHATSAPP[provedorWhats]
  const whatsAtivo = Boolean(linhaWhats && linhaWhats.status === 'ativo')

  /**
   * O rotulo do cartao, nas quatro situacoes que existem de verdade.
   *
   * A quarta — cadastrada, ativa e SEM credencial — nao era distinguida: a
   * tela dizia "configurado" para uma linha que nao mandaria nada. Havia uma
   * assim em producao (WhatsApp com URL vazia e sem token). Aqui ela aparece
   * como "incompleta", com o campo que falta escrito no cartao.
   */
  /**
   * A empresa não tem SMTP próprio, mas a PLATAFORMA tem — e o e-mail dela
   * sai por ele. Ver `smtp_plataforma` em `/integrations/stats`.
   */
  const smtpDaPlataforma = Boolean(stats?.smtp_plataforma?.ativo)

  function rotulo(linha, nomeQuandoOk) {
    if (!linha) return { status: 'não configurado', tom: 'gray' }
    if (linha.completa === false) return { status: 'incompleta', tom: 'orange' }
    if (linha.status !== 'ativo') return { status: 'inativo', tom: 'gray' }
    return { status: nomeQuandoOk, tom: 'green' }
  }

  const integrations = [
    {
      titulo: 'WhatsApp',
      icon: '💬',
      color: '#25D366',
      ...rotulo(linhaWhats, whatsAtivo ? metaWhats.nome : 'configurado'),
      linha: linhaWhats,
      onConfigurar: abrirModal,
      rotuloConfigurar: linhaWhats ? 'Editar token' : 'Cadastrar token',
      onTestar: () => abrirTeste('whatsapp'),
      rotuloTestar: 'Testar envio',
      fields: [
        { label: 'Provedor', value: linhaWhats ? metaWhats.nome : null },
        { label: 'Token', value: linhaWhats ? '••••••••' : null },
        { label: 'URL', value: linhaWhats?.url },
        { label: 'Sessão', value: linhaWhats?.session_id },
      ],
    },
    {
      titulo: 'Pagamento',
      icon: '💳',
      color: 'var(--color-green)',
      // `carregarConfigAsaas` tenta `tenant_integrations` e SO cai nas colunas
      // antigas se nao achar. A tela segue a mesma ordem e diz de onde veio —
      // sem isso, uma empresa com configuracao nos DOIS lugares nao teria como
      // saber qual esta valendo.
      status: linhaAsaas ? 'asaas' : (settings?.integ_billing_tipo || 'não configurado'),
      // Gateway escolhido no cadastro antigo SEM token nao cobra nada — mesma
      // armadilha do "manual" verde logo abaixo: o nome do banco aparecia e a
      // cor dizia que estava pronto.
      tom: linhaAsaas
        ? 'green'
        : settings?.integ_billing_tipo
          ? (settings?.integ_billing_token_configurado ? 'green' : 'orange')
          : 'gray',
      // Laranja sem explicacao so troca uma duvida por outra: a tela diz o
      // motivo, porque aqui o custo e nenhuma cobranca sair.
      aviso: (!linhaAsaas && settings?.integ_billing_tipo && !settings?.integ_billing_token_configurado)
        ? `Gateway ${settings.integ_billing_tipo.toUpperCase()} escolhido no cadastro da empresa, mas sem credencial: nenhuma cobrança é emitida. Peça ao administrador da plataforma.`
        : null,
      fields: linhaAsaas
        ? [
            { label: 'Gateway', value: 'ASAAS' },
            { label: 'URL', value: linhaAsaas.url },
            { label: 'Origem', value: 'integrações' },
          ]
        : [
            { label: 'Gateway', value: settings?.integ_billing_tipo?.toUpperCase() },
            { label: 'URL', value: settings?.integ_billing_url },
            { label: 'Token', value: settings?.integ_billing_token_configurado ? '••••••••' : null },
            { label: 'Origem', value: settings?.integ_billing_tipo ? 'cadastro da empresa' : null },
          ],
    },
    {
      titulo: 'Servidor de E-mail (SMTP)',
      icon: '✉️',
      color: '#3498DB',
      /**
       * Três estados, e não dois.
       *
       * `email-service.ts` usa a linha da EMPRESA quando ela existe e, quando
       * não existe, o servidor da PLATAFORMA (`SMTP_*` no ambiente). Mostrar
       * "não configurado" para uma empresa cujo e-mail funciona seria o mesmo
       * defeito que este painel já cometeu duas vezes: exibir o último galho
       * do fallback e fazer quem lê concluir que está quebrado.
       */
      ...(linhaSmtp
        ? rotulo(linhaSmtp, 'configurado')
        : smtpDaPlataforma
          ? { status: 'servidor da plataforma', tom: 'green' }
          : { status: 'não configurado', tom: 'gray' }),
      linha: linhaSmtp,
      onConfigurar: abrirModalSmtp,
      rotuloConfigurar: linhaSmtp ? 'Editar servidor' : 'Cadastrar servidor próprio',
      onTestar: () => abrirTeste('smtp'),
      rotuloTestar: 'Testar envio',
      usage: stats?.email_enviados,
      usageLabel: 'e-mails enviados',
      fields: linhaSmtp
        ? [
            { label: 'Servidor', value: linhaSmtp?.url },
            { label: 'Usuário', value: linhaSmtp?.usuario },
            { label: 'Senha', value: linhaSmtp?.completa ? '••••••••' : null },
          ]
        : smtpDaPlataforma
          ? [
              { label: 'Servidor', value: 'da plataforma' },
              { label: 'Remetente', value: stats?.smtp_plataforma?.remetente },
              // Dito na cara: cadastrar um servidor próprio TROCA o remetente
              // que o cliente final vê, e isso é decisão de quem opera.
              { label: 'Para usar o seu', value: 'cadastre um servidor próprio' },
            ]
          : [],
    },
    {
      titulo: 'SMS',
      icon: '📱',
      color: '#FF6B35',
      // `sms-service.ts` le SO `tenant_integrations` (tipo 'sms').
      // "inativo" tambem saia VERDE pelo padrao de "tem status, logo ligado".
      status: linhaSms ? (linhaSms.status === 'ativo' ? 'configurado' : 'inativo') : 'não configurado',
      tom: linhaSms ? (linhaSms.status === 'ativo' ? 'green' : 'gray') : 'gray',
      usage: stats?.sms_enviados,
      usageLabel: 'SMS enviados',
      fields: [
        { label: 'URL', value: linhaSms?.url },
        { label: 'Usuário', value: linhaSms?.usuario },
      ],
    },
    {
      titulo: 'Plataforma de Rastreamento',
      icon: '🛰️',
      color: 'var(--color-blue)',
      // Aqui a ordem e a INVERSA das outras: `TraccarClientFactory` olha
      // `tenants.api_*` primeiro e so entao `tenant_integrations`. Ler a tabela
      // de integracoes aqui mostraria uma configuracao que nao esta em uso.
      //
      // O TOM precisa ser explicito. Sem ele a tela caia em "tem status, logo
      // verde", e pintava de VERDE a palavra "manual" — que quer dizer
      // exatamente o contrario: a empresa NAO tem plataforma ligada, e nenhuma
      // posicao entra sozinha. Verde ali prometia o oposto do que diz o texto.
      // "pendente" (modo API escolhido e credencial faltando) tambem saia
      // verde, e e justamente o estado que pede acao.
      status: settings?.api_plataforma ? `${settings.api_plataforma}` : settings?.modo_operacao === 'api' ? 'pendente' : 'manual',
      tom: settings?.api_plataforma ? 'green' : settings?.modo_operacao === 'api' ? 'orange' : 'gray',
      fields: [
        { label: 'Modo', value: settings?.modo_operacao?.toUpperCase() },
        { label: 'Plataforma', value: settings?.api_plataforma?.toUpperCase() },
        { label: 'URL', value: settings?.api_url },
      ],
    },
  ]

  return (
    <div>
      <PageHeader
        title="Integrações"
        icon="🔗"
        color="cyan"
        subtitle="O que a sua empresa liga por fora: WhatsApp, e-mail, SMS, cobrança e rastreamento."
      />

      <div className="ios-card" style={{
        padding: 14, marginBottom: 18, borderLeft: '4px solid var(--color-blue)',
        fontSize: 13, color: 'var(--color-text-secondary)', lineHeight: 1.6,
      }}>
        <span style={{ fontSize: 16, marginRight: 6 }}>ℹ️</span>
        O WhatsApp e o servidor de e-mail você configura aqui mesmo — e confere pelo botão
        {' '}<strong>Testar envio</strong>, que é o que separa "salvo" de "funcionando".
        As demais, fale com o administrador da plataforma.
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 12 }}>
        {integrations.map(integ => {
          const configured = integ.status !== 'não configurado'
          const tom = integ.tom || (configured ? 'green' : 'gray')
          // A borda repete o que o badge diz — e é ela que se lê de longe,
          // numa tela cuja pergunta é "o que está faltando ligar?".
          const cor = HEX_DO_TOM[tom] ?? HEX_DO_TOM.gray
          return (
            <div key={integ.titulo} className="ios-card" style={{
              padding: 16, paddingLeft: 18, borderLeft: `4px solid ${cor}`,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
                <span style={{
                  width: 34, height: 34, borderRadius: 11, flexShrink: 0,
                  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  background: `${integ.color}22`, fontSize: 17,
                }}>{integ.icon}</span>
                <span style={{ fontWeight: 700, fontSize: 16 }}>{integ.titulo}</span>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                <span className={`ios-badge ios-badge-${tom}`}>{integ.status}</span>
                {/* `usage`/`usageLabel` existiam desde que a tela nasceu e NUNCA
                    foram desenhados: o número de e-mails e de SMS enviados
                    chegava da API, era guardado e jogado fora. É a prova de que
                    a integração não só está salva — ela ENTREGOU alguma coisa. */}
                {integ.usage != null && (
                  <span style={{
                    display: 'inline-flex', alignItems: 'center', gap: 5,
                    padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600,
                    color: 'var(--color-text-secondary)', background: 'var(--color-surface-tertiary)',
                    fontVariantNumeric: 'tabular-nums',
                  }}>📤 {Number(integ.usage).toLocaleString('pt-BR')} {integ.usageLabel}</span>
                )}
              </div>

              {/* SO O STATUS (26/09/2026, pedido do dono). Provedor, URL, sessao,
                  servidor, usuario e remetente sairam do cartao: sao detalhe
                  tecnico, e a pergunta de quem abre esta tela e "esta
                  funcionando?". Os dados continuam no formulario de edicao, para
                  quem vai mexer neles. A lista `fields` de cada integracao
                  ficou no codigo de proposito, como documentacao de onde cada
                  status sai. */}
              {(integ.aviso || (integ.linha?.completa === false && integ.linha.falta?.length > 0)) && (
                <div style={{
                  marginTop: 12, padding: '8px 12px', borderRadius: 10, fontSize: 12.5, lineHeight: 1.5,
                  background: 'rgba(255,149,0,0.12)', color: 'var(--color-orange)',
                  borderLeft: '3px solid var(--color-orange)',
                }}>
                  ⚠️ {integ.aviso ?? `Está ativa, mas não envia: falta ${integ.linha.falta.join(' e ')}.`}
                </div>
              )}

              {integ.onConfigurar && podeEditar && (
                <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
                  <button className="ios-btn ios-btn-primary ios-btn-sm" style={{ flex: '1 1 130px' }} onClick={integ.onConfigurar}>
                    {integ.linha ? '✏️ ' : '➕ '}{integ.rotuloConfigurar}
                  </button>
                  {integ.linha && integ.onTestar && (
                    <button className="ios-btn ios-btn-secondary ios-btn-sm" style={{ flex: '1 1 130px' }} onClick={integ.onTestar}>
                      📤 {integ.rotuloTestar}
                    </button>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* ======== CADASTRO DO TOKEN ======== */}
      {showModal && (
        <div className="ios-modal-overlay">
          {/* Nao fecha ao clicar fora: perder um token colado pela metade e o
              tipo de coisa que faz a pessoa desistir da tela. */}
          <div className="ios-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 520 }}>
            <div className="ios-modal-header">
              <button className="ios-btn ios-btn-plain" onClick={() => setShowModal(false)}>Cancelar</button>
              <h2>WhatsApp</h2>
              <button className="ios-btn ios-btn-plain" style={{ fontWeight: 600 }} onClick={salvar} disabled={salvando}>
                {salvando ? '...' : 'Salvar'}
              </button>
            </div>

            <div className="ios-modal-body">
              {erroForm && (
                <div style={{ padding: '10px 14px', marginBottom: 16, background: 'rgba(255,59,48,0.08)', borderRadius: 8, fontSize: 14, color: 'var(--color-red)' }}>
                  {erroForm}
                </div>
              )}

              <SecaoTitulo icone="🔌" titulo="Conexão com o provedor" />

              <div style={{ marginBottom: 14 }}>
                <label style={{ display: 'block', fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 6 }}>Provedor</label>
                <select
                  className="ios-input"
                  value={form.provedor}
                  onChange={e => setForm(f => ({ ...f, provedor: e.target.value }))}
                >
                  {Object.entries(PROVEDORES_WHATSAPP).map(([chave, meta]) => (
                    <option key={chave} value={chave}>{meta.nome}</option>
                  ))}
                </select>
              </div>

              <div style={{ marginBottom: 14 }}>
                <label style={{ display: 'block', fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 6 }}>
                  Token {linhaWhats && <span style={{ opacity: 0.7 }}>— em branco mantém o atual</span>}
                </label>
                {/*
                  `type="password"` e sem transformacao nenhuma de propósito.
                  O resto do painel força MAIÚSCULAS e remove acentos nos campos
                  de texto; num token isso destruiria a credencial em silêncio.
                */}
                <input
                  className="ios-input"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={linhaWhats ? '••••••••' : 'Cole o token aqui'}
                  value={form.token}
                  onChange={e => setForm(f => ({ ...f, token: e.target.value }))}
                />
                <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 6, lineHeight: 1.5 }}>
                  {PROVEDORES_WHATSAPP[form.provedor].ajudaToken}
                </div>
              </div>

              {PROVEDORES_WHATSAPP[form.provedor].precisaUrl && (
                <>
                  <div style={{ marginBottom: 14 }}>
                    <label style={{ display: 'block', fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 6 }}>URL do servidor</label>
                    <input
                      className="ios-input"
                      type="text"
                      spellCheck={false}
                      placeholder="https://wpp.suaempresa.com.br"
                      value={form.url}
                      onChange={e => setForm(f => ({ ...f, url: e.target.value }))}
                    />
                  </div>
                  <div style={{ marginBottom: 14 }}>
                    <label style={{ display: 'block', fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 6 }}>Sessão</label>
                    <input
                      className="ios-input"
                      type="text"
                      spellCheck={false}
                      placeholder="default"
                      value={form.session_id}
                      onChange={e => setForm(f => ({ ...f, session_id: e.target.value }))}
                    />
                  </div>
                </>
              )}

              <SecaoTitulo icone="🤖" titulo="Bot de WhatsApp (opcional)" />

              <div style={{ marginBottom: 14 }}>
                <label style={{ display: 'block', fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 6 }}>
                  Token do webhook do bot{' '}
                  {botWebhook?.webhook_token_cadastrado
                    ? <span style={{ opacity: 0.7 }}>— cadastrado; em branco mantém o atual</span>
                    : <span style={{ color: 'var(--color-orange)' }}>— não cadastrado</span>}
                </label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    className="ios-input"
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder={botWebhook?.webhook_token_cadastrado ? '••••••••' : 'Gere ou cole um token'}
                    value={form.tokenWebhook}
                    onChange={e => setForm(f => ({ ...f, tokenWebhook: e.target.value }))}
                    style={{ flex: 1, minWidth: 0 }}
                  />
                  <button type="button" className="ios-btn ios-btn-secondary" onClick={gerarTokenWebhook}>Gerar</button>
                </div>
                <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 6, lineHeight: 1.5 }}>
                  Só é usado se o bot de WhatsApp estiver ligado. Configure no provedor o endereço abaixo e envie
                  este token no cabeçalho <code>x-webhook-token</code> (ou, se o provedor não permitir cabeçalho,
                  como <code>?token=</code> no endereço). Copie o token antes de salvar: ele não é mostrado de novo.
                </div>
                {botWebhook?.webhook_url && (
                  <div
                    style={{ marginTop: 8, padding: '8px 12px', background: 'rgba(0,122,255,0.06)', borderRadius: 8, fontSize: 12, fontFamily: 'ui-monospace, Menlo, monospace', wordBreak: 'break-all', cursor: 'pointer' }}
                    title="Clique para copiar"
                    onClick={() => copyToClipboard(botWebhook.webhook_url, setToast)}
                  >
                    {botWebhook.webhook_url}
                  </div>
                )}
              </div>

              {form.provedor === 'zapmax' && (
                <div style={{ padding: '10px 14px', marginBottom: 14, background: 'rgba(0,122,255,0.06)', borderRadius: 8, fontSize: 12, color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>
                  O ZapMax não tem QR Code nem tela de status: a conexão é feita no
                  painel dele e aqui só entra o token. A única forma de conferir se
                  funciona é o botão <strong>Testar envio</strong>.
                </div>
              )}

              <div style={{ marginBottom: 4 }}>
                <label style={{ display: 'block', fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 6 }}>Status</label>
                <select
                  className="ios-input"
                  value={form.status}
                  onChange={e => setForm(f => ({ ...f, status: e.target.value }))}
                >
                  <option value="ativo">Ativo</option>
                  <option value="inativo">Inativo</option>
                </select>
                <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 6 }}>
                  Só integrações <strong>ativas</strong> enviam. Inativa deixa a fila parada.
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ======== SERVIDOR DE E-MAIL ======== */}
      {showSmtp && (
        <div className="ios-modal-overlay">
          {/* Nao fecha ao clicar fora, pelo mesmo motivo do modal do token. */}
          <div className="ios-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 500 }}>
            <div className="ios-modal-header">
              <button className="ios-btn ios-btn-plain" onClick={() => setShowSmtp(false)}>Cancelar</button>
              <h2>Servidor de e-mail</h2>
              <button className="ios-btn ios-btn-plain" style={{ fontWeight: 600 }} onClick={salvarSmtp} disabled={salvando}>
                {salvando ? '...' : 'Salvar'}
              </button>
            </div>
            <div className="ios-modal-body">
              {erroForm && (
                <div style={{ padding: '10px 14px', marginBottom: 14, borderRadius: 8, fontSize: 13, background: 'rgba(255,59,48,0.08)', color: 'var(--color-red)' }}>
                  {erroForm}
                </div>
              )}

              <SecaoTitulo icone="📨" titulo="Servidor" />

              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12, marginBottom: 14 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 6 }}>Servidor</label>
                  <input
                    className="ios-input" type="text" spellCheck={false} placeholder="smtp.suaempresa.com.br"
                    value={formSmtp.servidor}
                    onChange={e => setFormSmtp(f => ({ ...f, servidor: e.target.value.trim() }))}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 6 }}>Porta</label>
                  <input
                    className="ios-input" type="number" placeholder="587"
                    value={formSmtp.porta}
                    onChange={e => setFormSmtp(f => ({ ...f, porta: e.target.value }))}
                  />
                </div>
              </div>

              <div style={{ marginBottom: 14 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5 }}>
                  <input
                    type="checkbox"
                    checked={formSmtp.seguro}
                    onChange={e => setFormSmtp(f => ({ ...f, seguro: e.target.checked }))}
                  />
                  Conexão segura desde o início (TLS implícito)
                </label>
                <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 6, lineHeight: 1.5 }}>
                  Ligue para a porta <strong>465</strong>. Na <strong>587</strong>, deixe desligado —
                  a segurança entra depois, com STARTTLS. Marcar errado dá erro de conexão, não de senha.
                </div>
              </div>

              <SecaoTitulo icone="🔑" titulo="Acesso" />

              <div style={{ marginBottom: 14 }}>
                <label style={{ display: 'block', fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 6 }}>Usuário</label>
                <input
                  className="ios-input" type="text" spellCheck={false} placeholder="naoresponda@suaempresa.com.br"
                  value={formSmtp.usuario}
                  onChange={e => setFormSmtp(f => ({ ...f, usuario: e.target.value.trim() }))}
                />
              </div>

              <div style={{ marginBottom: 14 }}>
                <label style={{ display: 'block', fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 6 }}>
                  Senha {linhaSmtp && <span style={{ fontWeight: 400 }}>— em branco mantém a atual</span>}
                </label>
                <input
                  className="ios-input" type="password" autoComplete="new-password"
                  placeholder={linhaSmtp ? '••••••••' : ''}
                  value={formSmtp.senha}
                  onChange={e => setFormSmtp(f => ({ ...f, senha: e.target.value }))}
                />
                <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 6, lineHeight: 1.5 }}>
                  Gmail e Outlook não aceitam a senha da conta: é preciso gerar uma
                  <strong> senha de aplicativo</strong> no provedor.
                </div>
              </div>

              <SecaoTitulo icone="✉️" titulo="Como o cliente vê" />

              <div style={{ marginBottom: 14 }}>
                <label style={{ display: 'block', fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 6 }}>
                  Remetente <span style={{ fontWeight: 400 }}>— opcional</span>
                </label>
                <input
                  className="ios-input" type="text" spellCheck={false}
                  placeholder='RASTOR &lt;naoresponda@suaempresa.com.br&gt;'
                  value={formSmtp.remetente}
                  onChange={e => setFormSmtp(f => ({ ...f, remetente: e.target.value }))}
                />
                <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 6, lineHeight: 1.5 }}>
                  É o nome que o cliente vê. Em branco, usa o próprio usuário.
                  Muitos servidores <strong>recusam</strong> remetente diferente do usuário autenticado —
                  se acontecer, o teste com destino avisa.
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 6 }}>Status</label>
                <select
                  className="ios-input"
                  value={formSmtp.status}
                  onChange={e => setFormSmtp(f => ({ ...f, status: e.target.value }))}
                >
                  <option value="ativo">Ativo</option>
                  <option value="inativo">Inativo</option>
                </select>
                <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 6 }}>
                  Só <strong>ativo</strong> envia. Inativo, nenhum e-mail sai — nem fatura, nem contrato, nem NPS.
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ======== TESTE DE ENVIO ======== */}
      {showTeste && (
        <div className="ios-modal-overlay">
          <div className="ios-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 460 }}>
            <div className="ios-modal-header">
              <button className="ios-btn ios-btn-plain" onClick={() => setShowTeste(false)}>Fechar</button>
              <h2>Testar envio</h2>
              <button className="ios-btn ios-btn-plain" style={{ fontWeight: 600 }} onClick={testar} disabled={testando}>
                {testando ? '...' : 'Testar'}
              </button>
            </div>
            <div className="ios-modal-body">
              <div style={{ marginBottom: 14 }}>
                <label style={{ display: 'block', fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 6 }}>
                  {tipoTeste === 'smtp' ? 'E-mail de destino (opcional)' : 'Número de destino'}
                </label>
                <input
                  className="ios-input"
                  type={tipoTeste === 'smtp' ? 'email' : 'text'}
                  spellCheck={false}
                  placeholder={tipoTeste === 'smtp' ? 'voce@suaempresa.com.br' : '(85) 99999-8888'}
                  value={numeroTeste}
                  onChange={e => setNumeroTeste(e.target.value)}
                />
                <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 6, lineHeight: 1.5 }}>
                  {tipoTeste === 'smtp' ? (
                    <>
                      Em branco, o teste confere <strong>servidor, porta e senha</strong> sem mandar nada.
                      Com um endereço, manda uma mensagem de verdade — é o único jeito de provar que o
                      <strong> remetente</strong> é aceito.
                    </>
                  ) : (
                    <>
                      Pode digitar com máscara — o sistema tira os símbolos e põe o 55 antes de enviar.
                      Uma mensagem <strong>de verdade</strong> chegará neste número.
                    </>
                  )}
                </div>
              </div>

              {resultadoTeste && (
                <div style={{
                  padding: '12px 14px', borderRadius: 8, fontSize: 13, lineHeight: 1.5,
                  background: resultadoTeste.success ? 'rgba(52,199,89,0.10)' : 'rgba(255,59,48,0.08)',
                  color: resultadoTeste.success ? 'var(--color-green)' : 'var(--color-red)',
                }}>
                  {resultadoTeste.message}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <Toast message={toast} />
    </div>
  )
}
