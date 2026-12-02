import { useState, useEffect, useMemo } from 'react'
import api, { carregarTodos } from '../services/api'
import PageHeader from '../components/PageHeader'
import SeletorComBusca from '../components/SeletorComBusca'

/** Chip de atributo, no padrao do painel. */
function ChipS({ icone, children, cor, fundo }) {
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5,
      padding: '3px 10px', borderRadius: 999,
      fontSize: 12, fontWeight: 600, lineHeight: 1.4,
      color: cor ?? 'var(--color-text-secondary)',
      background: fundo ?? 'var(--color-surface-tertiary)',
    }}>
      {icone && <span aria-hidden="true">{icone}</span>}
      {children}
    </span>
  )
}

/**
 * O que cada rotina automática traz, em português de quem opera.
 * A chave é o nome técnico do job no agendador do backend.
 */
const ROTINAS = {
  'sync-posicoes': {
    label: 'Posições dos veículos',
    desc: 'Onde cada veículo está agora. É a única que precisa de ritmo curto.',
  },
  'sync-cadastros': {
    label: 'Clientes, geocercas, modelos e aparelhos',
    desc: 'Traz o cadastro da plataforma. Desligada, isso só acontece no botão "Sincronizar Agora".',
    aviso: 'Quando ligada, o que a plataforma informa substitui o que foi digitado aqui.',
  },
}

function quandoFoi(iso) {
  if (!iso) return 'ainda não rodou'
  const minutos = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (minutos < 1) return 'agora há pouco'
  if (minutos < 60) return `há ${minutos} min`
  if (minutos < 1440) return `há ${Math.floor(minutos / 60)} h`
  return new Date(iso).toLocaleString('pt-BR')
}

export default function Sync() {
  const [status, setStatus] = useState(null)
  const [erroDoStatus, setErroDoStatus] = useState(null)
  const [loading, setLoading] = useState(true)
  const [testing, setTesting] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [testResult, setTestResult] = useState(null)
  const [syncResult, setSyncResult] = useState(null)
  const [rotinas, setRotinas] = useState([])

  /**
   * Puxar UM rastreador da plataforma, por nome, placa ou IMEI.
   *
   * `POST /sync/device` existia e nenhuma tela o chamava — achado em
   * 25/08/2026 pela guarda de contrato de rotas. Ele resolve o caso do dia a
   * dia que a sincronizacao inteira nao resolve bem: o aparelho que acabou de
   * ser cadastrado na plataforma e que se quer aqui AGORA, sem varrer as 403
   * placas e sem esperar a rotina diaria.
   *
   * Quando o termo casa com mais de um, a rota devolve os candidatos em vez de
   * escolher por conta propria — importar o rastreador errado e pior que nao
   * importar nenhum.
   */
  const [termoDoDevice, setTermoDoDevice] = useState('')
  const [buscandoDevice, setBuscandoDevice] = useState(false)
  const [resultadoDevice, setResultadoDevice] = useState(null)

  /**
   * Usuario da plataforma — o acesso que o CLIENTE usa para ver o proprio
   * veiculo. `createUser` existia no cliente Traccar e NENHUMA tela o chamava:
   * quando uma empresa entrava, alguem criava o usuario a mao na plataforma.
   *
   * A senha nao volta em lugar nenhum e nao e guardada: ela atravessa para a
   * plataforma e some. Por isso o campo e limpo depois de criar.
   */
  const [novoUsuario, setNovoUsuario] = useState({ nome: '', email: '', senha: '', client_id: '', somente_leitura: true })
  const [criandoUsuario, setCriandoUsuario] = useState(false)
  const [resultadoUsuario, setResultadoUsuario] = useState(null)
  const [clientes, setClientes] = useState([])

  /**
   * A lista de clientes existe para o usuario nascer JA vendo os veiculos
   * certos. Sem cliente ele entra na plataforma e nao ve nada, o que se parece
   * com sistema quebrado — e o campo diz isso na tela, em vez de deixar
   * descobrir depois.
   */
  async function fetchClientes() {
    try {
      // `carregarTodos` e nao `per_page=500`: o teto da API e 1000, e uma
      // empresa que passe disso perderia clientes do fim da lista sem
      // nenhum sinal — o mesmo "nao existe" que a busca veio desfazer.
      setClientes(await carregarTodos('/clients'))
    } catch { /* a tela funciona sem a lista: o campo vira opcional */ }
  }

  useEffect(() => { fetchStatus(); fetchRotinas(); fetchClientes() }, [])

  const opcoesDeCliente = useMemo(
    () => clientes.map((c) => ({ valor: String(c.id), rotulo: c.nome, detalhe: c.cpf_cnpj || '' })),
    [clientes]
  )

  // O estado das rotinas vem de /automations/workers, que já existe. Perfil
  // sem acesso a Automações recebe 403 — nesse caso a seção some, em vez de
  // a tela quebrar.
  async function fetchRotinas() {
    try {
      const { data } = await api.get('/automations/workers')
      setRotinas((data?.data ?? []).filter(w => w.nome in ROTINAS))
    } catch {
      setRotinas([])
    }
  }

  async function fetchStatus() {
    setLoading(true)
    setErroDoStatus(null)
    try {
      const { data } = await api.get('/sync/status')
      setStatus(data.data)
    } catch (err) {
      // NAO cair no cartao de "Modo Manual" quando a consulta falha.
      //
      // Era `catch { setStatus(null) }`, e a tela decidia pelo `!status` — ou
      // seja, 401, 403, queda de rede e plataforma fora do ar viravam todos a
      // mesma frase: "Esta empresa esta configurada em modo manual". Uma
      // empresa que opera em API via a propria configuracao negada por uma
      // falha passageira, e nao havia o que clicar para descobrir.
      setStatus(null)
      setErroDoStatus(err.response?.data?.message || 'Não foi possível consultar a configuração de sincronização.')
    } finally {
      setLoading(false)
    }
  }

  async function handleTest() {
    setTesting(true)
    setTestResult(null)
    try {
      const { data } = await api.post('/sync/test')
      setTestResult(data.data)
    } catch (err) {
      setTestResult({ connected: false, message: err.response?.data?.message || 'Erro ao testar.' })
    } finally {
      setTesting(false)
    }
  }

  async function puxarDevice(e) {
    e?.preventDefault()
    const termo = termoDoDevice.trim()
    if (!termo) return
    setBuscandoDevice(true)
    setResultadoDevice(null)
    try {
      const { data } = await api.post('/sync/device', { termo })
      setResultadoDevice(data.data)
      fetchStatus()
    } catch (err) {
      setResultadoDevice({ message: err.response?.data?.message || 'Não foi possível puxar o rastreador.' })
    } finally {
      setBuscandoDevice(false)
    }
  }

  async function criarUsuarioDaPlataforma(e) {
    e?.preventDefault()
    setCriandoUsuario(true)
    setResultadoUsuario(null)
    try {
      const { data } = await api.post('/sync/platform-user', {
        nome: novoUsuario.nome.trim(),
        email: novoUsuario.email.trim(),
        senha: novoUsuario.senha,
        client_id: novoUsuario.client_id || null,
        somente_leitura: novoUsuario.somente_leitura,
      })
      setResultadoUsuario({ ok: true, message: data.message })
      // A senha sai da tela assim que atravessa. O resto fica, porque quem
      // cria varios usuarios seguidos repete o cliente e o perfil.
      setNovoUsuario((v) => ({ ...v, nome: '', email: '', senha: '' }))
    } catch (err) {
      setResultadoUsuario({ ok: false, message: err.response?.data?.message || 'Não foi possível criar o usuário.' })
    } finally {
      setCriandoUsuario(false)
    }
  }

  async function handleSync() {
    if (!confirm('Iniciar sincronização? Dados existentes serao atualizados.')) return
    setSyncing(true)
    setSyncResult(null)
    try {
      const { data } = await api.post('/sync/execute')
      fetchRotinas()
      setSyncResult(data.data)
      fetchStatus()
    } catch (err) {
      setSyncResult({ message: err.response?.data?.message || 'Erro ao sincronizar.' })
    } finally {
      setSyncing(false)
    }
  }

  if (loading) {
    return <div className="ios-loading"><div className="ios-spinner" /></div>
  }

  // A consulta FALHOU — que nao e a mesma coisa que operar em modo manual.
  // Ver o `catch` de `fetchStatus`: a empresa continua sendo o que e, e o que
  // a tela nao sabe e qual.
  if (erroDoStatus) {
    return (
      <div>
        <PageHeader
          title="Sincronização"
          icon="🔄"
          color="blue"
          subtitle="O que vem da plataforma de rastreamento para o RASTOR."
        />
        <div className="ios-card ios-empty">
          <div style={{ fontSize: 46, marginBottom: 10, lineHeight: 1 }}>⚠️</div>
          <div className="ios-empty-title">Não deu para consultar a sincronização</div>
          <div className="ios-empty-text">{erroDoStatus}</div>
          <button
            className="ios-btn ios-btn-primary"
            style={{ marginTop: 16 }}
            onClick={fetchStatus}
          >
            Tentar de novo
          </button>
        </div>
      </div>
    )
  }

  // Modo manual
  if (!status || status.modo === 'manual') {
    return (
      <div>
        <PageHeader
          title="Sincronização"
          icon="🔄"
          color="blue"
          subtitle="O que vem da plataforma de rastreamento para o RASTOR."
        />
        {/* Estado vazio no padrao da casa: icone de VERDADE, nunca a inicial da
            palavra. Esta tela mostrava um "M" de 48px no meio do cartao — e um
            caractere solto ali parece VALOR medido pelo sistema, justo onde a
            pessoa precisa entender por que nao ha nada para sincronizar. */}
        <div className="ios-card ios-empty">
          <div style={{ fontSize: 46, marginBottom: 10, lineHeight: 1 }}>✍️</div>
          <div className="ios-empty-title">Modo Manual</div>
          <div className="ios-empty-text">
            Esta empresa está configurada em modo manual.
            Todos os dados devem ser cadastrados diretamente no sistema.
          </div>
          <div className="ios-empty-text" style={{ marginTop: 12 }}>
            Para ativar a sincronização com a plataforma de rastreamento,
            solicite ao administrador da plataforma alterar o modo para “API”.
          </div>
        </div>
      </div>
    )
  }

  // Modo API
  const platformNames = {
    trackmax: 'TrackMax',
    traccar_v5: 'Traccar v5',
    traccar_v6: 'Traccar v6',
  }

  return (
    <div>
      <PageHeader
        title="Sincronização"
        icon="🔄"
        color="blue"
        subtitle="O que vem da plataforma de rastreamento para o RASTOR."
        right={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              className="ios-btn ios-btn-secondary ios-btn-sm"
              onClick={handleTest}
              disabled={testing}
            >
              {testing ? 'Testando...' : '🔌 Testar conexão'}
            </button>
            <button
              className="ios-btn ios-btn-primary ios-btn-sm"
              onClick={handleSync}
              disabled={syncing}
            >
              {syncing ? 'Sincronizando...' : '⬇️ Sincronizar agora'}
            </button>
          </div>
        }
      />

      <div className="ios-list-header" style={{ padding: '4px 2px 8px', display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        <span style={{ fontSize: 15, lineHeight: 1.2 }} aria-hidden="true">🔎</span>
        <span>
          Puxar um rastreador
          <span style={{
            display: 'block', marginTop: 3, fontSize: 12, fontWeight: 400,
            textTransform: 'none', letterSpacing: 0, lineHeight: 1.45,
            color: 'var(--color-text-secondary)',
          }}>Traz UM aparelho da plataforma, sem rodar a sincronização inteira.</span>
        </span>
      </div>
      <div className="ios-card" style={{ padding: 16, marginBottom: 4 }}>
        {/* O campo tinha so PLACEHOLDER por rotulo: ao digitar a primeira
            letra o texto some, e quem voltou para a tela depois nao sabe mais
            o que ela esperava ali. */}
        <form onSubmit={puxarDevice}>
          <div className="cadastro-campo">
            <label>Nome, placa ou IMEI na plataforma</label>
            <input
              value={termoDoDevice}
              onChange={(e) => setTermoDoDevice(e.target.value)}
              placeholder="Ex.: ABC1D23"
            />
          </div>
          <button className="ios-btn ios-btn-secondary" type="submit" disabled={buscandoDevice || !termoDoDevice.trim()}>
            {buscandoDevice ? '⏳ Puxando...' : '⬇️ Puxar'}
          </button>
        </form>

        {resultadoDevice && (
          <div style={{
            marginTop: 14, padding: '10px 14px', borderRadius: 10,
            borderLeft: `4px solid ${resultadoDevice.candidatos?.length > 0 ? 'var(--color-orange)' : 'var(--color-green)'}`,
            background: resultadoDevice.candidatos?.length > 0 ? 'rgba(255,149,0,0.08)' : 'rgba(52,199,89,0.08)',
          }}>
            <div style={{ fontWeight: 600, fontSize: 14 }}>
              {resultadoDevice.candidatos?.length > 0 ? '⚠️ ' : '✅ '}{resultadoDevice.message}
            </div>
            {/* Mais de um casou: a rota devolve os candidatos para quem opera
                escolher. Escolher sozinho importaria o rastreador errado. */}
            {resultadoDevice.candidatos?.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginTop: 9 }}>
                {resultadoDevice.candidatos.map((c, i) => (
                  <div key={c.unique_id || i} style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    <ChipS icone="📡">{c.nome}</ChipS>
                    <ChipS icone="🔖">{c.unique_id}</ChipS>
                    {c.imei && <ChipS icone="🆔">IMEI {c.imei}</ChipS>}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Criar o usuario que o CLIENTE usa na plataforma.
          `createUser` existia no cliente Traccar desde sempre e nenhuma tela o
          chamava — varredura de 28/08/2026: zero chamadas. Ate aqui, quando uma
          empresa entrava, alguem criava o usuario a mao na plataforma. */}
      <div className="ios-list-header" style={{ padding: '18px 2px 8px', display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        <span style={{ fontSize: 15, lineHeight: 1.2 }} aria-hidden="true">👤</span>
        <span>
          Acesso do cliente na plataforma
          <span style={{
            display: 'block', marginTop: 3, fontSize: 12, fontWeight: 400,
            textTransform: 'none', letterSpacing: 0, lineHeight: 1.45,
            color: 'var(--color-text-secondary)',
          }}>
            Cria, na plataforma de rastreamento, o login que o cliente usa para ver o
            {' '}próprio veículo. A senha <strong>não fica guardada no RASTOR</strong> — anote
            {' '}e entregue a ele.
          </span>
        </span>
      </div>
      <div className="ios-card" style={{ padding: 16, marginBottom: 4 }}>
        {/* Eram CINCO campos numa linha de flex, cada um identificado apenas
            pelo placeholder — que some na primeira letra digitada. Com rotulo
            de verdade dá para conferir o que foi preenchido antes de criar um
            acesso que o cliente vai usar. */}
        <form onSubmit={criarUsuarioDaPlataforma}>
          <div className="cadastro-campo">
            <label>Nome de quem vai acessar</label>
            <input
              value={novoUsuario.nome}
              onChange={(e) => setNovoUsuario((v) => ({ ...v, nome: e.target.value }))}
              placeholder="Ex.: João da Silva"
            />
          </div>
          <div className="cadastro-campo">
            <label>E-mail</label>
            <input
              type="email"
              value={novoUsuario.email}
              onChange={(e) => setNovoUsuario((v) => ({ ...v, email: e.target.value }))}
              placeholder="joao@email.com"
            />
            <div className="cadastro-ajuda">É com ele que o cliente entra na plataforma.</div>
          </div>
          {/* type password: a senha nao aparece na tela nem em print. Foi assim
              que uma chave de producao acabou num print em 28/08. */}
          <div className="cadastro-campo">
            <label>Senha</label>
            <input
              type="password"
              value={novoUsuario.senha}
              onChange={(e) => setNovoUsuario((v) => ({ ...v, senha: e.target.value }))}
              placeholder="Mínimo de 6 caracteres"
            />
            <div className="cadastro-ajuda">
              Fica só na plataforma. O RASTOR não a guarda, e ela não aparece em print.
            </div>
          </div>
          <div className="cadastro-campo">
            <label>Cliente</label>
            {/* Busca por digitacao: sao 114 clientes na APOLLOSAT (medido em
                09/10/2026), e achar um nome rolando a lista e o que faz este
                campo ser pulado — e pular este campo cria um acesso que nao
                enxerga veiculo nenhum. */}
            <SeletorComBusca
              itens={opcoesDeCliente}
              valor={novoUsuario.client_id}
              aoEscolher={(v) => setNovoUsuario((u) => ({ ...u, client_id: v }))}
              placeholder="Sem cliente — digite o nome ou o CPF/CNPJ"
              vazio="Nenhum cliente com esse nome ou documento"
            />
            <div className="cadastro-ajuda">
              É o cliente que decide QUAIS veículos esse acesso enxerga.
            </div>
          </div>
          <div className="cadastro-campo">
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', minHeight: 44 }}>
              <input
                type="checkbox"
                checked={novoUsuario.somente_leitura}
                onChange={(e) => setNovoUsuario((v) => ({ ...v, somente_leitura: e.target.checked }))}
              />
              Só visualizar — não pode enviar comando ao rastreador
            </label>
          </div>
          <button
            className="ios-btn ios-btn-primary"
            type="submit"
            disabled={criandoUsuario || !novoUsuario.nome.trim() || !novoUsuario.email.trim() || novoUsuario.senha.length < 6}
          >
            {criandoUsuario ? '⏳ Criando...' : '👤 Criar acesso'}
          </button>
        </form>

        {resultadoUsuario && (
          <div style={{ marginTop: 12, fontSize: 13, color: resultadoUsuario.ok ? 'var(--color-success, #34C759)' : 'var(--color-danger, #FF3B30)' }}>
            {resultadoUsuario.message}
          </div>
        )}
      </div>
      {/* Status cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, marginBottom: 20 }}>
        <div className="ios-card" style={{ padding: 16, textAlign: 'center' }}>
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>Plataforma</div>
          <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--color-blue)', marginTop: 4 }}>
            {platformNames[status.plataforma] || status.plataforma || '-'}
          </div>
        </div>
        <div className="ios-card" style={{ padding: 16, textAlign: 'center' }}>
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>Modo</div>
          <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--color-blue)', marginTop: 4 }}>
            API
          </div>
        </div>
        <div className="ios-card" style={{ padding: 16, textAlign: 'center' }}>
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>Veículos</div>
          <div style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>
            {status.counts?.vehicles || 0}
          </div>
        </div>
        <div className="ios-card" style={{ padding: 16, textAlign: 'center' }}>
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>Clientes</div>
          <div style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>
            {status.counts?.clients || 0}
          </div>
        </div>
        <div className="ios-card" style={{ padding: 16, textAlign: 'center' }}>
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>Último cadastro sincronizado</div>
          <div style={{ fontSize: 15, fontWeight: 600, marginTop: 4 }}>
            {status.ultima_sync
              ? new Date(status.ultima_sync).toLocaleString('pt-BR')
              : 'Nunca'}
          </div>
        </div>
      </div>

      {/* O que roda sozinho.
          Sem isto a tela dizia só "Última Sync" — e quem lia concluía que nada
          sincroniza entre um clique e outro, enquanto as posições chegam a
          cada 2 minutos. */}
      {rotinas.length > 0 && (
        <div className="ios-card" style={{ padding: 16, marginBottom: 16 }}>
          <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>🔄 O que sincroniza sozinho</div>
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 14 }}>
            O botão "Sincronizar Agora" traz tudo na hora. Abaixo, o que acontece sem ninguém clicar.
          </div>

          <div style={{ display: 'grid', gap: 10 }}>
            {rotinas.map(r => {
              const info = ROTINAS[r.nome]
              const cor = r.ligado ? 'var(--color-green)' : 'var(--color-text-secondary)'
              return (
                <div key={r.nome} style={{
                  display: 'flex', alignItems: 'flex-start', gap: 10,
                  padding: '10px 12px', borderRadius: 8,
                  background: r.ligado ? 'rgba(52,199,89,0.06)' : 'rgba(120,120,128,0.06)',
                }}>
                  <span style={{ width: 9, height: 9, borderRadius: 5, background: cor, marginTop: 5, flexShrink: 0 }} />
                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 600, fontSize: 14 }}>{info.label}</span>
                      <span style={{ fontSize: 11, fontWeight: 600, textTransform: 'uppercase', color: cor }}>
                        {r.ligado ? r.agendamento : 'desligada'}
                      </span>
                    </div>
                    <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginTop: 2 }}>{info.desc}</div>
                    {info.aviso && (
                      <div style={{ fontSize: 12, color: 'var(--color-orange)', marginTop: 4 }}>{info.aviso}</div>
                    )}
                    <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 4 }}>
                      {r.ligado ? `Última execução ${quandoFoi(r.ultima_execucao)}` : 'Só roda no botão acima'}
                      {r.ultimo_erro && <span style={{ color: 'var(--color-red)' }}> · falhou: {r.ultimo_erro}</span>}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Conexao info */}
      <div className="ios-card" style={{ padding: 16, marginBottom: 16 }}>
        <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>🔌 Configuração da Conexão</div>
        {/* Padrao de formulario: rotulo em cima, valor embaixo. A grade usa
            auto-fit/minmax, entao no celular Porta DESCE para baixo de URL em
            vez de dividir a linha (pedido do dono 30/09). */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--color-text-secondary)' }}>URL</div>
            <div style={{ fontSize: 15, fontWeight: 500, marginTop: 2, wordBreak: 'break-all' }}>{status.url || '-'}</div>
          </div>
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--color-text-secondary)' }}>Porta</div>
            <div style={{ fontSize: 15, fontWeight: 500, marginTop: 2 }}>{status.porta || 'Padrão'}</div>
          </div>
        </div>
      </div>

      {/* Test result */}
      {testResult && (
        <div className="ios-card" style={{
          padding: 16, marginBottom: 16,
          borderLeft: `4px solid ${testResult.connected ? 'var(--color-green)' : 'var(--color-red)'}`,
        }}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>
            {testResult.connected ? 'Conexao OK' : 'Falha na Conexao'}
          </div>
          <div style={{ fontSize: 14, color: 'var(--color-text-secondary)' }}>
            {testResult.message}
          </div>
        </div>
      )}

      {/* Sync result */}
      {syncResult && (
        <div className="ios-card" style={{ padding: 16, borderLeft: '4px solid var(--color-blue)' }}>
          <div style={{ fontWeight: 600, marginBottom: 12 }}>
            {syncResult.message || 'Resultado da Sincronização'}
          </div>
          {syncResult.synced_at && (
            <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 12 }}>
              Sincronizado em: {new Date(syncResult.synced_at).toLocaleString('pt-BR')}
            </div>
          )}
          {/*
            As FALHAS vem antes de tudo, e com o motivo.

            Ate 30/08/2026 `results.falhas` caia no laco generico abaixo: como
            e um ARRAY, `r.label` era undefined e `r.total` tambem, entao a
            tela imprimia a linha "falhas / Total: 0" — indistinguivel de uma
            etapa que rodou e nao trouxe nada. O motivo (por exemplo
            "HTTP 401: Unauthorized") nunca chegava a quem estava justamente
            investigando por que o mapa nao atualiza.
          */}
          {Array.isArray(syncResult.results?.falhas) && syncResult.results.falhas.length > 0 && (
            <div style={{
              background: 'var(--color-red-light, rgba(255,59,48,.08))',
              border: '1px solid var(--color-red, #ff3b30)',
              borderRadius: 8, padding: 12, marginBottom: 12,
            }}>
              <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 6 }}>
                {syncResult.results.falhas.length === 1
                  ? 'Uma etapa não trouxe dado'
                  : `${syncResult.results.falhas.length} etapas nao trouxeram dado`}
              </div>
              {syncResult.results.falhas.map((f, i) => (
                <div key={i} style={{ fontSize: 13, marginTop: 4 }}>
                  <strong>{f.etapa}</strong>: {f.motivo}
                </div>
              ))}
            </div>
          )}

          {syncResult.results && Object.entries(syncResult.results)
            .filter(([key]) => key !== 'falhas')
            .map(([key, r]) => (
            <div key={key} style={{
              display: 'flex', justifyContent: 'space-between', alignItems: 'center',
              padding: '10px 0', borderBottom: '1px solid var(--color-separator)',
            }}>
              <div>
                <div style={{ fontWeight: 500, fontSize: 14 }}>{r.label || key}</div>
                <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
                  {r.status === 'error'
                    ? <span style={{ color: 'var(--color-red, #ff3b30)' }}>{r.message}</span>
                    : <>Total: {r.total || 0}</>}
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                {r.created !== undefined && (
                  <span className="ios-badge ios-badge-green" style={{ marginRight: 4 }}>
                    +{r.created} novos
                  </span>
                )}
                {r.updated !== undefined && r.updated > 0 && (
                  <span className="ios-badge ios-badge-blue" style={{ marginRight: 4 }}>
                    {r.updated} atualizados
                  </span>
                )}
                {r.synced !== undefined && (
                  <span className="ios-badge ios-badge-blue">
                    {r.synced} sincronizados
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
