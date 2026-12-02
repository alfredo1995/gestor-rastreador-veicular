/**
 * MIGRAR API — ler a base de OUTRA plataforma de rastreamento e trazer para o
 * RASTOR, tabela por tabela.
 *
 * ─── O que mudou em 07/10/2026 ────────────────────────────────────────
 *
 * Pedido do dono sobre o menu de migracao inteiro: "transformar em card o que
 * for planilha". Aqui a planilha era literal — a amostra da leitura saia numa
 * `<table>` de oito colunas, a unica tela do painel com tabela crua.
 *
 * A tabela estava ANOTADA como excecao legitima na vistoria de UI, com um
 * argumento que era bom: em cartao, oito colunas anonimas viram oito linhas de
 * "coluna: valor" sem hierarquia nenhuma. O que resolveu a objecao foi o
 * `DadoDeFicha`, que separa o nome da coluna (pequeno, cinza, em caixa alta)
 * do VALOR (grande, escuro) — a hierarquia que faltava. E resolveu junto o que
 * a tabela nunca resolveu: num celular, oito colunas so existem para quem
 * rola de lado, e a amostra existe justamente para ser CONFERIDA antes de
 * gravar numa empresa de producao.
 *
 * As pecas repetidas (cabecalho de secao, chip, trilha de passos) sairam
 * daqui para `components/`: eram copias escritas dentro desta tela, e a tela
 * vizinha — Migracoes/Sincronismo, o mesmo item de menu — tinha as suas,
 * desenhadas diferente.
 */
import { useState, useEffect } from 'react'
import api from '../services/api'
import PageHeader from '../components/PageHeader'
// `Secao` e nao `SecaoDaTela`: e o nome que o componente tem na tela.
import Secao from '../components/SecaoDaTela'
import PassosDoAssistente from '../components/PassosDoAssistente'
import Chip from '../components/ChipDeCartao'
import Dado, { GradeDeDados } from '../components/DadoDeFicha'
import {
  IconeEmpresa, IconePlug, IconeChaveDeAcesso, IconeTabela, IconeCaminhao,
  IconeConferir, IconeVisto, IconeAlerta, IconeEspera, IconeLupa,
  IconeSeta, IconePlanilha,
} from '../components/IconesDaMigracao'

export default function Migration() {
  const [step, setStep] = useState(0)

  // Step 0: Selecionar empresa
  const [tenants, setTenants] = useState([])
  const [loadingTenants, setLoadingTenants] = useState(true)
  const [selectedTenantId, setSelectedTenantId] = useState('')
  const [tenantSearch, setTenantSearch] = useState('')

  // Step 1: Plataformas (carregadas da API)
  const [platforms, setPlatforms] = useState([])
  const [platformKey, setPlatformKey] = useState('')
  const [loadingPlatforms, setLoadingPlatforms] = useState(true)

  // Step 2: Conexão (campos dinamicos)
  const [connFields, setConnFields] = useState({})
  const [connStatus, setConnStatus] = useState(null) // null, 'testing', 'ok', 'error'
  const [connMessage, setConnMessage] = useState('')

  // Step 3: Leitura
  const [sourceTables, setSourceTables] = useState([])
  const [reading, setReading] = useState(false)
  const [expandedTable, setExpandedTable] = useState(null)

  // Step 4: Mapping + Migração
  const [rastorTables, setRastorTables] = useState({})
  const [selectedTables, setSelectedTables] = useState([])
  const [mappings, setMappings] = useState([])
  const [migrating, setMigrating] = useState(false)
  const [migrationResults, setMigrationResults] = useState(null)

  const selectedPlatform = platforms.find(p => p.key === platformKey)
  const selectedTenant = tenants.find(t => String(t.id) === String(selectedTenantId))

  // Carregar empresas
  useEffect(() => {
    api.get('/admin/tenants?per_page=100')
      .then(res => setTenants(res.data.data || []))
      .catch(() => {})
      .finally(() => setLoadingTenants(false))
  }, [])

  // Carregar plataformas da API
  useEffect(() => {
    api.get('/migration/platforms')
      .then(res => setPlatforms(res.data.data || []))
      .catch(() => {})
      .finally(() => setLoadingPlatforms(false))
  }, [])

  function getConnPayload() {
    return { platform: platformKey, tenant_id: selectedTenantId, ...connFields }
  }

  const filteredTenants = tenants.filter(t => {
    if (!tenantSearch) return true
    const s = tenantSearch.toLowerCase()
    return (t.empresa_nome || '').toLowerCase().includes(s) || (t.cnpj || '').includes(s)
  })

  // Step 2: Testar conexao
  async function testConnection() {
    setConnStatus('testing')
    setConnMessage('')
    try {
      const res = await api.post('/migration/test-connection', getConnPayload())
      const d = res.data.data
      setConnStatus(d.connected ? 'ok' : 'error')
      setConnMessage(d.message)
    } catch (err) {
      setConnStatus('error')
      setConnMessage(err.response?.data?.message || 'Erro ao conectar')
    }
  }

  // Step 3: Ler tabelas da plataforma
  async function readTables() {
    setReading(true)
    setSourceTables([])
    try {
      const res = await api.post('/migration/read-tables', getConnPayload())
      setSourceTables(res.data.data.tables || [])
    } catch (err) {
      setConnMessage(err.response?.data?.message || 'Erro ao ler tabelas')
    } finally {
      setReading(false)
    }
  }

  // Step 4: Carregar tabelas RASTOR + mappings
  async function loadStep4() {
    setStep(4)
    try {
      const [tablesRes, mapRes] = await Promise.all([
        api.get('/migration/rastor-tables'),
        api.get('/migration/mapping', { params: { platform: platformKey } }),
      ])
      setRastorTables(tablesRes.data.data || {})
      setMappings(mapRes.data.data || [])
    } catch (err) {
      // Falha ao carregar tabelas e mapeamento: a tela fica sem opcoes e o
      // usuario nao entenderia o motivo sem isto no console.
      console.warn('nao foi possivel carregar tabelas/mapeamento da migracao', err)
    }
  }

  function toggleTable(key) {
    setSelectedTables(prev =>
      prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]
    )
  }

  // Executar migração
  async function executeMigration() {
    if (!confirm(`Deseja migrar ${selectedTables.length} tabela(s)? Os dados serão inseridos no RASTOR.`)) return
    setMigrating(true)
    setMigrationResults(null)
    try {
      const res = await api.post('/migration/execute', {
        ...getConnPayload(),
        tables: selectedTables,
      })
      setMigrationResults(res.data.data)
    } catch (err) {
      setMigrationResults({ error: err.response?.data?.message || 'Erro na migração' })
    } finally {
      setMigrating(false)
    }
  }

  // Descricao amigavel do tipo de auth
  function authDescription(type) {
    switch (type) {
      case 'session': return 'Autenticação por sessão (email + senha)'
      case 'session_or_token': return 'Sessao (email + senha) ou Token API'
      case 'basic': return 'Autenticação básica (email + senha)'
      default: return ''
    }
  }

  return (
    <div>
      <PageHeader
        title="Migrar API"
        icon={<IconeCaminhao tamanho={22} />}
        color="purple"
        subtitle={selectedTenant
          ? selectedTenant.empresa_nome
          : 'Ler a base de outra plataforma e trazer para o RASTOR.'}
      />

      {/* A MESMA trilha de Migracoes/Sincronismo, o item de menu vizinho — as
          duas eram escritas separado, com desenhos diferentes para a mesma
          ideia. E o passo ja concluido volta com UM toque: antes, sair da
          migracao para trocar de empresa custava quatro cliques em "Voltar",
          cada um no fim da pagina. */}
      <PassosDoAssistente
        passos={[
          { n: 0, rotulo: 'Empresa',    icone: <IconeEmpresa tamanho={15} /> },
          { n: 1, rotulo: 'Plataforma', icone: <IconePlug tamanho={15} /> },
          { n: 2, rotulo: 'Conexão',    icone: <IconeChaveDeAcesso tamanho={15} /> },
          { n: 3, rotulo: 'Leitura',    icone: <IconeLupa tamanho={15} /> },
          { n: 4, rotulo: 'Migrar',     icone: <IconeCaminhao tamanho={15} /> },
        ]}
        atual={step}
        aoIr={(n) => setStep(n)}
      />

      {/* STEP 0: Selecionar empresa */}
      {step === 0 && (
        <>
        <Secao
          icone={<IconeEmpresa tamanho={15} />}
          titulo="Para qual empresa"
          descricao="A base lida entra NESTA empresa. Migração é escrita em cima de dado real — escolha com cuidado."
        />
        <div className="ios-card" style={{ padding: 20 }}>
          {loadingTenants ? (
            <div className="ios-loading"><div className="ios-spinner" /></div>
          ) : (
            <>
              <input
                type="text"
                placeholder="Buscar por nome ou CNPJ..."
                value={tenantSearch}
                onChange={e => setTenantSearch(e.target.value)}
                style={{
                  width: '100%', padding: '10px 14px', borderRadius: 10, marginBottom: 16,
                  border: '1px solid var(--color-border)', fontSize: 14,
                  background: 'var(--color-bg-secondary)',
                }}
              />

              {/* GRADE de cartoes, e nao uma faixa por empresa. A lista
                  rolava dentro de uma caixa de 400px mostrando tres empresas
                  por vez, cada uma ocupando a largura inteira do cartao para
                  dizer um nome e um CNPJ. Em grade cabem seis sem rolar. */}
              <div style={{
                display: 'grid', gap: 10, maxHeight: 420, overflowY: 'auto',
                gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
              }}>
                {filteredTenants.map(t => {
                  const escolhida = String(selectedTenantId) === String(t.id)
                  return (
                    <div
                      key={t.id}
                      onClick={() => setSelectedTenantId(String(t.id))}
                      role="button"
                      tabIndex={0}
                      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedTenantId(String(t.id)) } }}
                      style={{
                        padding: 14, borderRadius: 12, cursor: 'pointer', minWidth: 0,
                        border: `2px solid ${escolhida ? 'var(--color-blue)' : 'var(--color-border)'}`,
                        background: escolhida ? 'rgba(0,122,255,0.05)' : 'var(--color-surface)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                        <span style={{
                          width: 34, height: 34, borderRadius: 10, flexShrink: 0,
                          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                          background: 'rgba(0,122,255,0.12)', color: 'var(--color-blue)',
                        }}><IconeEmpresa tamanho={19} /></span>
                        <div style={{ fontWeight: 700, fontSize: 14.5, minWidth: 0, overflowWrap: 'anywhere' }}>
                          {t.empresa_nome}
                        </div>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                        <Chip cor={t.status === 'ativo' ? 'verde' : 'vermelho'}>{t.status}</Chip>
                        {/* O MODO importa aqui mais do que em qualquer outra
                            tela: empresa em modo manual nao tem plataforma de
                            rastreamento, e e justamente de uma plataforma que
                            esta migracao le. */}
                        <Chip cor={t.modo_operacao === 'api' ? 'azul' : 'cinza'}>
                          {t.modo_operacao === 'api' ? 'Modo API' : 'Modo manual'}
                        </Chip>
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--color-text-tertiary)', marginTop: 8, overflowWrap: 'anywhere' }}>
                        CNPJ {t.cnpj || '—'}
                      </div>
                    </div>
                  )
                })}
                {filteredTenants.length === 0 && (
                  <div className="ios-empty" style={{ padding: '26px 10px' }}>
                    <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 8, color: 'var(--color-text-tertiary)' }}>
                      <IconeLupa tamanho={40} />
                    </div>
                    <div className="ios-empty-title">Nenhuma empresa encontrada</div>
                    <div className="ios-empty-text">
                      {tenantSearch
                        ? <>Nada bate com <strong>{tenantSearch}</strong>. A busca olha nome e CNPJ.</>
                        : 'Não há empresa cadastrada na plataforma.'}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          <div style={{ marginTop: 20, textAlign: 'right' }}>
            <button className="ios-btn ios-btn-primary" disabled={!selectedTenantId} onClick={() => setStep(1)}>
              Próximo →
            </button>
          </div>
        </div>
        </>
      )}

      {/* STEP 1: Escolher plataforma */}
      {step === 1 && (
        <>
        <Secao
          icone={<IconePlug tamanho={15} />}
          titulo="De onde vem o dado"
          descricao="A plataforma que a empresa usa hoje. Cada uma autentica de um jeito, e os campos do próximo passo mudam conforme a escolha."
        />
        {/* GRADE, e nao uma faixa por plataforma. Com duas plataformas
            cadastradas, duas faixas de 1.200px diziam um nome e uma frase
            cada, com meia tela de branco a direita — e o cartao de escolha,
            que e a acao do passo, parecia um paragrafo. */}
        <div className="ios-card" style={{ padding: 20 }}>
          {loadingPlatforms ? (
            <div className="ios-loading"><div className="ios-spinner" /></div>
          ) : (
            <div style={{
              display: 'grid', gap: 12,
              gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
            }}>
              {platforms.map(p => {
                const escolhida = platformKey === p.key
                return (
                  <div
                    key={p.key}
                    onClick={() => { setPlatformKey(p.key); setConnFields({}); setConnStatus(null) }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPlatformKey(p.key); setConnFields({}); setConnStatus(null) } }}
                    style={{
                      padding: 16, borderRadius: 12, cursor: 'pointer', minWidth: 0,
                      border: `2px solid ${escolhida ? 'var(--color-blue)' : 'var(--color-border)'}`,
                      background: escolhida ? 'rgba(0,122,255,0.05)' : 'var(--color-surface)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 11, minWidth: 0 }}>
                      <span style={{
                        width: 38, height: 38, borderRadius: 10, flexShrink: 0,
                        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                        background: 'rgba(175,82,222,0.12)', color: 'var(--color-purple)',
                      }}><IconePlug tamanho={21} /></span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: 15.5, overflowWrap: 'anywhere' }}>{p.nome}</div>
                        <div style={{ fontSize: 12.5, color: 'var(--color-text-secondary)', marginTop: 2 }}>
                          {authDescription(p.auth_type)}
                        </div>
                      </div>
                    </div>
                    {/* As tabelas que esta plataforma sabe entregar: e o que
                        decide a escolha, e nao o nome dela. */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 11 }}>
                      {p.tables.map(t => <Chip key={t} icone={<IconeTabela tamanho={12} />}>{t}</Chip>)}
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          <div style={{ marginTop: 20, display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <button className="ios-btn ios-btn-plain" onClick={() => setStep(0)}>← Voltar</button>
            <button className="ios-btn ios-btn-primary" disabled={!platformKey} onClick={() => setStep(2)}>
              Próximo →
            </button>
          </div>
        </div>
        </>
      )}

      {/* STEP 2: Dados de conexao (campos dinamicos) */}
      {step === 2 && selectedPlatform && (
        <>
        <Secao
          icone={<IconeChaveDeAcesso tamanho={15} />}
          titulo={`Acesso à ${selectedPlatform.nome}`}
          descricao={authDescription(selectedPlatform.auth_type)}
        />
        <div className="ios-card" style={{ padding: 20 }}>
          <div className="ios-list" style={{ background: 'var(--color-surface-secondary)' }}>
            {/* `flexWrap` na linha do formulario: `.ios-form-row` e um flex de
                UMA linha (rotulo a esquerda, campo a direita), e a dica do
                campo — um terceiro filho — ia parar GRUDADA no campo, na mesma
                linha. Na tela aparecia "Token APITraccar v6: Configuracoes →
                Conta → Token", com a dica lida como se fosse valor digitado.
                Com a quebra e `flexBasis: 100%` ela desce para a linha de
                baixo, que e onde uma legenda mora. */}
            {(selectedPlatform.auth_fields || []).map(field => (
              <div key={field.key} className="ios-form-row" style={{ flexWrap: 'wrap' }}>
                <label>
                  {field.label}
                  {field.required && <span style={{ color: 'var(--color-red)', marginLeft: 4 }}>*</span>}
                </label>
                <input
                  type={field.type || 'text'}
                  placeholder={field.placeholder || field.label}
                  value={connFields[field.key] || ''}
                  onChange={e => setConnFields(prev => ({ ...prev, [field.key]: e.target.value }))}
                  required={field.required}
                />
                {field.hint && (
                  <div style={{
                    flexBasis: '100%', fontSize: 11.5, lineHeight: 1.4,
                    color: 'var(--color-text-tertiary)', marginTop: 5,
                  }}>
                    {field.hint}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Dica para Traccar v6 */}
          {selectedPlatform.auth_type === 'session_or_token' && (
            <div style={{
              marginTop: 12, padding: '10px 14px', borderRadius: 10,
              background: 'rgba(0,122,255,0.08)', borderLeft: '3px solid var(--color-blue)',
              fontSize: 13, color: 'var(--color-text-secondary)',
            }}>
              <strong>Dica:</strong> preencha e-mail + senha <em>ou</em> informe o Token API.
              {' '}Com os dois preenchidos, vale o token.
            </div>
          )}

          <div style={{ marginTop: 16, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <button className="ios-btn ios-btn-secondary" onClick={testConnection}
              disabled={connStatus === 'testing' || !connFields.url}>
              {connStatus === 'testing' ? 'Testando...' : 'Testar conexão'}
            </button>
            {connStatus === 'ok'    && <Chip cor="green" icone={<IconeVisto tamanho={12} />}>Conectado</Chip>}
            {connStatus === 'error' && <Chip cor="red"   icone={<IconeAlerta tamanho={12} />}>{connMessage}</Chip>}
          </div>

          <div style={{ marginTop: 20, display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <button className="ios-btn ios-btn-plain" onClick={() => setStep(1)}>← Voltar</button>
            <button className="ios-btn ios-btn-primary" disabled={connStatus !== 'ok'} onClick={() => setStep(3)}>
              Próximo →
            </button>
          </div>
        </div>
        </>
      )}

      {/* STEP 3: Leitura das tabelas */}
      {step === 3 && (
        <>
        <Secao
          icone={<IconeLupa tamanho={15} />}
          titulo={`O que existe na ${selectedPlatform?.nome ?? 'plataforma'}`}
          descricao="A leitura só OLHA: nada entra no RASTOR neste passo. Confira a amostra antes de migrar."
          acao={
            <button className="ios-btn ios-btn-primary ios-btn-sm" onClick={readTables} disabled={reading}>
              {reading ? 'Lendo...' : sourceTables.length ? 'Reler' : 'Fazer leitura'}
            </button>
          }
        />
        <div className="ios-card" style={{ padding: 20 }}>
          {reading && <div className="ios-loading"><div className="ios-spinner" /></div>}

          {!reading && sourceTables.length === 0 && (
            <div className="ios-empty" style={{ padding: '26px 10px' }}>
              <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 8, color: 'var(--color-text-tertiary)' }}>
                <IconeTabela tamanho={40} />
              </div>
              <div className="ios-empty-title">Nada lido ainda</div>
              <div className="ios-empty-text">
                Toque em <strong>Fazer leitura</strong> para ver quantos registros existem em cada
                {' '}tabela da plataforma, com uma amostra de cinco linhas. A leitura não escreve nada.
              </div>
            </div>
          )}

          {!reading && sourceTables.length > 0 && (
            <div style={{ display: 'grid', gap: 12 }}>
              {sourceTables.map(t => (
                /* Borda VERDE na tabela que tem dado, cinza na vazia: as
                   duas vinham com a mesma moldura, e a contagem era um selo
                   pequeno no canto direito. Tabela vazia nao migra nada. */
                <div key={t.key} style={{
                  border: '1px solid var(--color-border)',
                  borderLeft: `4px solid ${t.count > 0 ? 'var(--color-green)' : 'var(--color-text-tertiary)'}`,
                  borderRadius: 10, overflow: 'hidden',
                }}>
                  <div onClick={() => setExpandedTable(expandedTable === t.key ? null : t.key)}
                    style={{
                      padding: '12px 16px', cursor: 'pointer', display: 'flex',
                      justifyContent: 'space-between', alignItems: 'center',
                      background: 'var(--color-bg-secondary)',
                    }}>
                    <div>
                      <strong>{t.label}</strong>
                      <span style={{ marginLeft: 10, color: 'var(--color-text-secondary)', fontSize: 13 }}>
                        ({t.key})
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <Chip cor={t.count > 0 ? 'green' : 'gray'} icone={<IconeTabela tamanho={12} />}>
                        {t.count} {t.count === 1 ? 'registro' : 'registros'}
                      </Chip>
                      <span style={{
                        display: 'inline-flex', color: 'var(--color-text-tertiary)',
                        /* O MESMO desenho girando, e nao dois glifos diferentes:
                           a seta para baixo e a para cima do teclado tem alturas
                           distintas, e o cabecalho "pulava" ao abrir a tabela. */
                        transform: expandedTable === t.key ? 'rotate(-90deg)' : 'rotate(90deg)',
                        transition: 'transform .15s ease',
                      }}><IconeSeta tamanho={15} /></span>
                    </div>
                  </div>

                  {/* A AMOSTRA EM CARTOES, um por registro (07/10/2026).
                      Era a unica `<table>` crua do painel: oito colunas lado
                      a lado, com nome de coluna de banco alheio no cabecalho
                      (`uniqueid`, `attributes`) e o valor embaixo, do mesmo
                      tamanho e da mesma cor. Num celular, da quinta coluna em
                      diante so existia para quem rolasse de lado — e esta
                      amostra existe exatamente para ser CONFERIDA antes de
                      escrever numa empresa de producao.

                      O que faltava para o cartao funcionar era hierarquia: o
                      `Dado` poe o nome da coluna pequeno, cinza e em caixa
                      alta EM CIMA, e o valor escuro embaixo. */}
                  {expandedTable === t.key && t.count > 0 && (
                    <div style={{ overflow: 'auto', maxHeight: 460, padding: '12px 14px' }}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
                        <Chip cor="cinza" icone={<IconePlanilha tamanho={12} />}>
                          {t.columns.length} {t.columns.length === 1 ? 'coluna' : 'colunas'}
                        </Chip>
                        {t.count > 5 && (
                          <Chip cor="azul">amostra de 5 de {t.count} registros</Chip>
                        )}
                      </div>

                      <div style={{
                        display: 'grid', gap: 10,
                        gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))',
                      }}>
                        {(t.preview || []).map((row, i) => (
                          <div key={i} style={{
                            padding: 12, borderRadius: 10, minWidth: 0,
                            border: '1px solid var(--color-border)',
                            background: 'var(--color-surface)',
                          }}>
                            <div style={{
                              fontSize: 11, fontWeight: 700, letterSpacing: '.06em',
                              textTransform: 'uppercase', color: 'var(--color-text-tertiary)',
                              marginBottom: 10,
                            }}>
                              Registro {i + 1}
                            </div>
                            <GradeDeDados minimo={125}>
                              {/* TODAS as colunas, e nao as oito primeiras.
                                  O corte existia porque a nona coluna nao
                                  cabia na largura da tabela; em grade ela
                                  desce para a linha de baixo. E quem confere
                                  uma amostra antes de migrar precisa ver o
                                  campo que a migracao vai gravar, que nem
                                  sempre esta entre os oito primeiros. */}
                              {t.columns.map(c => {
                                const v = row[c]
                                const texto = v == null ? ''
                                  : typeof v === 'object' ? JSON.stringify(v) : String(v)
                                return (
                                  <Dado key={c} rotulo={c} title={texto}>
                                    {texto}
                                  </Dado>
                                )
                              })}
                            </GradeDeDados>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          <div style={{ marginTop: 20, display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <button className="ios-btn ios-btn-plain" onClick={() => setStep(2)}>← Voltar</button>
            <button className="ios-btn ios-btn-primary" disabled={sourceTables.length === 0} onClick={loadStep4}>
              Próximo: migrar →
            </button>
          </div>
        </div>
        </>
      )}

      {/* STEP 4: Selecionar tabelas e migrar */}
      {step === 4 && (
        <div>
          <Secao
            icone={<IconeConferir tamanho={15} />}
            titulo="O que migrar"
            descricao="Só tabela com mapeamento pode ser escolhida — sem mapeamento o RASTOR não sabe em qual coluna guardar o quê."
          />
          <div className="ios-card" style={{ padding: 20, marginBottom: 16 }}>
            {/* GRADE: eram faixas de largura cheia com um nome e dois chips,
                como todo o resto desta tela antes de 07/10/2026. */}
            <div style={{
              display: 'grid', gap: 10,
              gridTemplateColumns: 'repeat(auto-fit, minmax(330px, 1fr))',
            }}>
              {sourceTables.filter(t => t.count > 0).map(t => {
                const map = mappings.find(m => m.source_table === t.key)
                return (
                  <div key={t.key} onClick={() => map && toggleTable(t.key)} style={{
                    padding: '12px 16px', borderRadius: 10, cursor: map ? 'pointer' : 'not-allowed',
                    border: selectedTables.includes(t.key) ? '2px solid var(--color-blue)' : '2px solid var(--color-border)',
                    background: selectedTables.includes(t.key) ? 'rgba(0,122,255,0.05)' : map ? 'transparent' : 'var(--color-bg-secondary)',
                    opacity: map ? 1 : 0.5,
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                  }}>
                    <div style={{ minWidth: 0 }}>
                      {/* O quadrado de selecao DESENHADO. O ☑/☐ do teclado sai
                          em tamanhos diferentes conforme a fonte do sistema, e
                          no Windows o marcado fica visivelmente maior que o
                          vazio — a linha inteira mexia ao selecionar. */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: 9, fontWeight: 700, minWidth: 0 }}>
                        <span style={{
                          width: 19, height: 19, borderRadius: 5, flexShrink: 0,
                          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                          border: `2px solid ${selectedTables.includes(t.key) ? 'var(--color-blue)' : 'var(--color-border-strong)'}`,
                          background: selectedTables.includes(t.key) ? 'var(--color-blue)' : 'transparent',
                          color: '#FFFFFF',
                        }}>
                          {selectedTables.includes(t.key) && <IconeVisto tamanho={12} />}
                        </span>
                        <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{t.label}</span>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                        <Chip cor="green" icone={<IconeTabela tamanho={12} />}>{t.count} {t.count === 1 ? 'registro' : 'registros'}</Chip>
                        {map
                          ? <Chip cor="blue" icone={<IconeSeta tamanho={12} />}>RASTOR: {map.rastor_table}</Chip>
                          : <Chip cor="orange" icone={<IconeAlerta tamanho={12} />}>Sem mapeamento</Chip>}
                      </div>
                      {map && (
                        <div style={{ fontSize: 11, color: 'var(--color-text-tertiary)', marginTop: 6, lineHeight: 1.45 }}>
                          {Object.entries(map.fields).map(([a, b]) => `${a} → ${b}`).join(' · ')}
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          <Secao
            icone={<IconeTabela tamanho={15} />}
            titulo="Para onde vai"
            descricao="Quanto cada tabela do RASTOR já tem HOJE. Tabela com conteúdo vai receber dado por cima — confira antes."
          />
          <div className="ios-card" style={{ padding: 20, marginBottom: 16 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 12 }}>
              {Object.entries(rastorTables).map(([key, t]) => (
                /* Borda LARANJA quando o destino ja tem dado: migrar para
                   tabela cheia nao e o mesmo que migrar para tabela vazia, e
                   a contagem vinha em cinza do mesmo tamanho das colunas. */
                <div key={key} style={{
                  padding: 14, borderRadius: 10, border: '1px solid var(--color-border)',
                  borderLeft: `4px solid ${t.count > 0 ? 'var(--color-orange)' : 'var(--color-green)'}`,
                }}>
                  <div style={{ fontWeight: 600, fontSize: 14 }}>{t.label}</div>
                  <div style={{ marginTop: 7 }}>
                    <Chip cor={t.count > 0 ? 'orange' : 'green'} icone={<IconeTabela tamanho={12} />}>
                      {t.count > 0 ? `${t.count} já no RASTOR` : 'vazia'}
                    </Chip>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--color-text-tertiary)', marginTop: 7, lineHeight: 1.45 }}>
                    {t.columns.join(' · ')}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <Secao
            icone={<IconeCaminhao tamanho={15} />}
            titulo="Executar"
            descricao="A partir daqui o dado é ESCRITO no RASTOR, e não há desfazer nesta tela."
          />
          <div className="ios-card" style={{ padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
              <button className="ios-btn ios-btn-plain" onClick={() => setStep(3)}>← Voltar</button>
              <button className="ios-btn ios-btn-primary" onClick={executeMigration}
                disabled={migrating || selectedTables.length === 0}>
                {migrating ? 'Migrando...' : `Migrar ${selectedTables.length} tabela(s)`}
              </button>
            </div>

            {migrating && (
              <div style={{ marginTop: 16, textAlign: 'center' }}>
                <div className="ios-spinner" />
                <p style={{ marginTop: 10, fontSize: 14 }}>Migrando dados, aguarde...</p>
              </div>
            )}

            {migrationResults && !migrationResults.error && (
              <div style={{ marginTop: 20 }}>
                <div className="ios-list-header" style={{
                  padding: '4px 2px 8px', display: 'flex', alignItems: 'center', gap: 7,
                }}>
                  <IconeConferir tamanho={15} /> Resultado
                </div>
                {Object.entries(migrationResults.results || {}).map(([key, r]) => {
                  const ok = r.status === 'done'
                  const ruim = r.status === 'error'
                  /* `imported de total` com erro no meio era texto corrido: uma
                     migracao que trouxe 3 de 900 tinha a mesma cara de uma que
                     trouxe 900 de 900. */
                  return (
                    <div key={key} style={{
                      padding: '12px 16px', marginBottom: 8, borderRadius: 10,
                      borderLeft: `4px solid ${ok ? 'var(--color-green)' : ruim ? 'var(--color-red)' : 'var(--color-text-tertiary)'}`,
                      background: ok ? 'rgba(52,199,89,0.08)' : ruim ? 'rgba(255,59,48,0.08)' : 'var(--color-surface-tertiary)',
                    }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <strong>{key}</strong>
                        <Chip cor={ok ? 'green' : ruim ? 'red' : 'gray'} icone={ok ? <IconeVisto tamanho={12} /> : ruim ? <IconeAlerta tamanho={12} /> : <IconeEspera tamanho={12} />}>
                          {ok ? 'Concluída' : ruim ? 'Falhou' : r.status}
                        </Chip>
                      </div>
                      {ok && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                          <Chip cor="blue"  icone={<IconeTabela tamanho={12} />}>{r.table}</Chip>
                          <Chip cor="green" icone={<IconeVisto tamanho={12} />}>{r.imported} de {r.total} importados</Chip>
                          {r.errors > 0 && <Chip cor="red" icone={<IconeAlerta tamanho={12} />}>{r.errors} com erro</Chip>}
                        </div>
                      )}
                      {r.message && <div style={{ fontSize: 13, marginTop: 6, lineHeight: 1.45 }}>{r.message}</div>}
                    </div>
                  )
                })}
              </div>
            )}

            {migrationResults?.error && (
              <div style={{
                marginTop: 16, padding: '12px 16px', borderRadius: 10,
                borderLeft: '4px solid var(--color-red)',
                background: 'rgba(255,59,48,0.08)', color: 'var(--color-red)',
                display: 'flex', alignItems: 'flex-start', gap: 8, lineHeight: 1.45,
              }}>
                <span style={{ display: 'inline-flex', flexShrink: 0, marginTop: 1 }}>
                  <IconeAlerta tamanho={16} />
                </span>
                {migrationResults.error}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
