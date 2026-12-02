/**
 * Cadastro da Empresa — a tela.
 *
 * Um componente so, usado nos dois lugares:
 *
 *   Configuracoes            o admin abre a propria empresa  (tenantId = null)
 *   Empresas › ver cadastro  o super_admin abre qualquer uma (tenantId = 7)
 *
 * NAO ha lista de campos aqui. Os grupos, os campos, os tipos, os rotulos e as
 * opcoes vem de `GET /empresa/catalogo`, que os le do mesmo arquivo que valida
 * a gravacao no servidor. Manter uma copia da lista no frontend seria recriar
 * a segunda lista esquecida que originou este modulo — a tela gravava num
 * lugar e o contrato lia de outro.
 *
 * Consequencia pratica: parametro novo aparece aqui sozinho, sem tocar neste
 * arquivo.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import api from '../services/api'
import { Toast } from '../utils/ui'
import { removeAccents, formatCpfCnpj, formatPhone, paraCampoDeData } from '../utils/formatting'
import { buscarEnderecoPorCep, mascaraDeCep } from '../utils/cep'

/**
 * Caixa alta — o formato do painel inteiro, e agora tambem deste cadastro.
 *
 * QUEM decide nao e esta tela: cada campo chega do catalogo com `caixa` ja
 * resolvida (`empresa.catalogo.ts`), porque ha texto que o computador le e em
 * que maiuscula quebra — dominio proprio, URL do logo, e-mail, fuso horario,
 * chave PIX aleatoria. Deduzir aqui "e texto, entao e maiusculo" transformaria
 * `America/Sao_Paulo` em `AMERICA/SAO_PAULO` e derrubaria o agendamento.
 *
 * O servidor aplica a mesma regra ao gravar; esta linha existe para a pessoa
 * VER o que vai ser gravado enquanto digita, e nao descobrir na proxima carga.
 */
function caixaDoPainel(campo, valor) {
  return campo.caixa === 'alta' ? String(valor).toUpperCase() : valor
}

function aplicarMascara(mascara, valor) {
  if (!mascara) return valor
  if (mascara === 'cnpj' || mascara === 'cpf') return formatCpfCnpj(valor)
  if (mascara === 'telefone') return formatPhone(valor)
  if (mascara === 'cep') return mascaraDeCep(valor)
  return valor
}

const COR_GRUPO = {
  identificacao: '#007AFF', endereco: '#34C759', contato: '#5856D6',
  fiscal: '#FF9500', financeiro: '#30B0C7', cobranca: '#FF2D55',
  contratos: '#AF52DE', ordens_servico: '#FF6482', operacional: '#8E8E93',
  comunicacao: '#32ADE6', marketing: '#FFCC00', plataforma: '#00C7BE',
  assinatura: '#A2845E',
}

export default function CadastroEmpresa({ tenantId = null, titulo = 'Cadastro da Empresa' }) {
  const base = tenantId ? `/admin/empresa/${tenantId}` : '/empresa'
  const baseCatalogo = tenantId ? '/admin/empresa/catalogo' : '/empresa/catalogo'

  const [catalogo, setCatalogo] = useState(null)
  const [cadastro, setCadastro] = useState(null)
  const [rascunho, setRascunho] = useState({})
  const [grupoAtivo, setGrupoAtivo] = useState(null)
  const [carregando, setCarregando] = useState(true)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')
  const [toast, setToast] = useState('')
  // `null` = ainda nao sabemos (rota nao respondeu). Ver `LigadoAquiDesligadoLa`.
  const [workers, setWorkers] = useState(null)
  const timerToast = useRef(null)

  function avisar(msg) {
    setToast(msg)
    clearTimeout(timerToast.current)
    timerToast.current = setTimeout(() => setToast(''), 2600)
  }

  async function carregar() {
    setCarregando(true)
    setErro('')
    try {
      const [c, d] = await Promise.all([api.get(baseCatalogo), api.get(base)])
      setCatalogo(c.data.data)
      setCadastro(d.data.data)
      setRascunho({})
      setGrupoAtivo((g) => g || c.data.data.grupos[0]?.chave || null)

      // O estado dos workers vem SEPARADO e DEPOIS, de proposito: ele alimenta
      // um aviso, e nao o formulario. Se entrasse no `Promise.all`, uma rota
      // indisponivel (servidor antigo, permissao) derrubaria o cadastro inteiro
      // — trocando um aviso a menos por uma tela que nao abre.
      try {
        const w = await api.get('/automations/workers')
        setWorkers(w.data?.data ?? [])
      } catch {
        setWorkers(null)
      }
    } catch (e) {
      setErro(e?.response?.data?.message || 'Não foi possível carregar o cadastro.')
    } finally {
      setCarregando(false)
    }
  }

  useEffect(() => { carregar() }, [base])
  useEffect(() => () => clearTimeout(timerToast.current), [])

  // Valor mostrado: o que foi digitado nesta sessao, senao o que veio do servidor.
  function valorDe(chave) {
    if (Object.prototype.hasOwnProperty.call(rascunho, chave)) return rascunho[chave]
    return cadastro?.valores?.[chave] ?? ''
  }

  function mudar(chave, valor) {
    setRascunho((r) => ({ ...r, [chave]: valor }))
  }

  const campoPorChave = useMemo(() => {
    const m = new Map()
    for (const g of catalogo?.grupos ?? []) for (const c of g.campos) m.set(c.chave, c)
    return m
  }, [catalogo])

  /**
   * Valor que veio de FORA (Receita, ViaCEP) posto no formato do campo.
   *
   * O que a pessoa digita ja passa por `caixaDoPainel`; o que chega pronto de
   * um servico, nao. Foi assim que a mesma aba acabou mostrando "JARDIM
   * ORIENTAL" ao lado de "São Paulo" — dois preenchimentos, dois formatos.
   */
  function comoOCampoGrava(chave, valor) {
    const campo = campoPorChave.get(chave)
    if (!campo || typeof valor !== 'string') return valor
    return caixaDoPainel(campo, removeAccents(valor))
  }

  const sujos = useMemo(() => Object.keys(rascunho), [rascunho])

  async function salvar() {
    if (!sujos.length) return
    setSalvando(true)
    setErro('')
    try {
      // So os campos tocados sobem. Mandar o cadastro inteiro faria cada
      // salvamento reescrever campos que ninguem editou — e, com dois
      // operadores na mesma empresa, o segundo desfaria o trabalho do primeiro
      // sem que nenhum dos dois percebesse.
      const { data } = await api.put(base, rascunho)
      setCadastro(data.data.cadastro)
      setRascunho({})
      avisar(data.message || 'Cadastro salvo.')
    } catch (e) {
      const resp = e?.response?.data
      setErro(
        resp?.errors
          ? Object.entries(resp.errors).map(([k, v]) => `${k}: ${[].concat(v).join(', ')}`).join(' · ')
          : resp?.message || 'Erro ao salvar.'
      )
    } finally {
      setSalvando(false)
    }
  }

  /**
   * A busca vive em `utils/cep`. Esta era a TERCEIRA copia da mesma consulta no
   * painel, e a unica que gravava o endereco COM acento e em caixa mista —
   * enquanto Clientes e Empresas gravam em maiusculas sem acento. Mesmo campo,
   * dois formatos, conforme a tela por onde a empresa foi cadastrada.
   *
   * Ela ficou escondida ate 03/09/2026 porque o removedor de comentarios das
   * guardas apagava a URL antes de procurar por ela.
   */
  async function buscarCep() {
    const achado = await buscarEnderecoPorCep(valorDe('cep'))
    if (!achado) return

    setRascunho((s) => ({
      ...s,
      endereco: achado.endereco || s.endereco || valorDe('endereco'),
      bairro: achado.bairro || s.bairro || valorDe('bairro'),
      cidade: achado.cidade || s.cidade || valorDe('cidade'),
      estado: achado.estado || s.estado || valorDe('estado'),
    }))
    avisar('Endereço preenchido pelo CEP.')
  }

  async function buscarCnpj() {
    const cnpj = String(valorDe('cnpj') || '').replace(/\D/g, '')
    if (cnpj.length !== 14) return
    try {
      const r = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`)
      if (!r.ok) return
      const d = await r.json()
      setRascunho((s) => ({
        ...s,
        empresa_nome: comoOCampoGrava('empresa_nome', d.razao_social) || s.empresa_nome || valorDe('empresa_nome'),
        nome_fantasia: comoOCampoGrava('nome_fantasia', d.nome_fantasia) || s.nome_fantasia || valorDe('nome_fantasia'),
        cnae: d.cnae_fiscal ? String(d.cnae_fiscal) : (s.cnae || valorDe('cnae')),
        data_abertura: d.data_inicio_atividade || s.data_abertura || valorDe('data_abertura'),
      }))
      avisar('Dados trazidos da Receita.')
    } catch {
      // idem CEP
    }
  }

  if (carregando) {
    return <div className="ios-card" style={{ padding: 40, textAlign: 'center' }}>Carregando cadastro…</div>
  }
  if (!catalogo || !cadastro) {
    return <div className="ios-card" style={{ padding: 24, color: 'var(--color-red)' }}>{erro || 'Cadastro indisponível.'}</div>
  }

  const grupo = catalogo.grupos.find((g) => g.chave === grupoAtivo) || catalogo.grupos[0]
  const pendencias = cadastro.prontidao.filter((p) => !p.pronto)

  return (
    <div>
      <Cabecalho cadastro={cadastro} titulo={titulo} />

      <Prontidao
        prontidao={cadastro.prontidao}
        onIr={(g) => setGrupoAtivo(g)}
        grupos={catalogo.grupos}
      />

      <LigadoAquiDesligadoLa
        cadastro={cadastro}
        workers={workers}
        onIr={(g) => setGrupoAtivo(g)}
      />

      {erro ? (
        <div style={{
          background: 'rgba(255,59,48,0.1)', color: 'var(--color-red)',
          padding: '12px 16px', borderRadius: 10, marginBottom: 16, fontSize: 14,
        }}>{erro}</div>
      ) : null}

      <Abas
        grupos={catalogo.grupos}
        ativo={grupo.chave}
        onEscolher={setGrupoAtivo}
        pendencias={pendencias}
        rascunho={rascunho}
      />

      <div className="ios-card" style={{ padding: 20, marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 4 }}>
          <span style={{ fontSize: 20 }}>{grupo.icone}</span>
          <div style={{ fontSize: 17, fontWeight: 700 }}>{grupo.rotulo}</div>
          {!grupo.editavel ? (
            <span className="ios-badge ios-badge-gray" style={{ marginLeft: 4 }}>SOMENTE LEITURA</span>
          ) : null}
        </div>
        <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 16 }}>
          {grupo.descricao}
          {!grupo.editavel ? ' Alterações aqui são feitas pelo administrador da plataforma.' : ''}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 0 }}>
          {grupo.campos.map((campo) => (
            <Campo
              key={campo.chave}
              campo={campo}
              valor={valorDe(campo.chave)}
              definido={cadastro.segredos_definidos?.[campo.chave]}
              usandoPadrao={cadastro.usando_padrao?.includes(campo.chave) && !(campo.chave in rascunho)}
              alterado={campo.chave in rascunho}
              onChange={(v) => mudar(campo.chave, v)}
              onBlurCep={campo.chave === 'cep' ? buscarCep : undefined}
              onBlurCnpj={campo.chave === 'cnpj' ? buscarCnpj : undefined}
            />
          ))}
        </div>

        {grupo.chave === 'contato' && !tenantId ? (
          <>
            {/* Vem ANTES dos dois envios de propósito: na maioria das vezes
                ele resolve os dois de uma vez, e quem já tem os arquivos na
                mão continua com os botões logo abaixo. */}
            <MarcaDoSite
              site={valorDe('site')}
              onAchou={({ logo_url, icone_url }) => {
                if (logo_url) mudar('logo_url', logo_url)
                if (icone_url) mudar('icone_url', icone_url)
              }}
              avisar={avisar}
            />
            <EnvioDeImagem
              campo="logo"
              rotulo="logo"
              dica="Aparece no painel, no portal do cliente e no contrato. Formato livre — o horizontal é o mais comum."
              atual={valorDe('logo_url')}
              onChange={(url) => { mudar('logo_url', url || ''); avisar(url ? 'Logo enviado.' : 'Logo removido.') }}
            />
            {/* O ícone e o logo sao coisas diferentes, e por isso sao dois
                envios: o logo e horizontal e vive DENTRO do painel; o icone e
                quadrado e vive na ABA e no atalho do celular. Reduzir um logo
                de 900x219 a 32x32 da uma tira ilegivel. */}
            <EnvioDeImagem
              campo="icone"
              rotulo="ícone"
              dica="QUADRADO, 512x512. É o que aparece na aba do navegador e no atalho instalado no celular."
              atual={valorDe('icone_url')}
              onChange={(url) => { mudar('icone_url', url || ''); avisar(url ? 'Ícone enviado.' : 'Ícone removido.') }}
            />
          </>
        ) : null}
      </div>

      <BarraDeSalvar
        sujos={sujos}
        salvando={salvando}
        onSalvar={salvar}
        onDescartar={() => setRascunho({})}
      />
      <Toast message={toast} />
    </div>
  )
}

// ────────────────────────────────────────────────────────────

function Cabecalho({ cadastro, titulo }) {
  const m = cadastro.meta
  return (
    <div className="ios-card" style={{ padding: 20, marginBottom: 16 }}>
      <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{
          width: 56, height: 56, borderRadius: 12, flexShrink: 0,
          background: 'var(--color-surface-secondary, #f5f5f7)',
          border: '1px solid var(--color-separator, #e5e5e7)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
        }}>
          {cadastro.valores.logo_url
            ? <img src={cadastro.valores.logo_url} alt="" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
            : <span style={{ fontSize: 22 }}>🏢</span>}
        </div>
        <div style={{ flex: 1, minWidth: 200 }}>
          <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', fontWeight: 600, letterSpacing: 0.4 }}>
            {titulo.toUpperCase()}
          </div>
          <div style={{ fontSize: 19, fontWeight: 700 }}>{m.empresa_nome}</div>
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
            {[
              cadastro.valores.cnpj,
              m.plano_nome && `Plano ${m.plano_nome}`,
              m.plataforma,
              m.max_veiculos && `até ${m.max_veiculos} veículos`,
            ].filter(Boolean).join(' · ') || 'Sem plano vinculado'}
          </div>
        </div>
        <div style={{ fontSize: 12, color: 'var(--color-text-tertiary)', textAlign: 'right' }}>
          {m.ultima_sync ? <div>Última sincronização {new Date(m.ultima_sync).toLocaleString('pt-BR')}</div> : null}
          {m.atualizado_em ? <div>Cadastro salvo em {new Date(m.atualizado_em).toLocaleString('pt-BR')}</div> : null}
        </div>
      </div>
    </div>
  )
}

/**
 * O que falta para cada modulo funcionar.
 *
 * Existe porque a pergunta que chega e "por que a nota nao sai?", e ate aqui a
 * resposta exigia abrir log. Em 21/08/2026 a empresa em producao estava sem
 * inscricao municipal, sem regua de cobranca e sem modelo de contrato — e
 * nenhuma tela dizia isso.
 */
/**
 * LIGADO AQUI, DESLIGADO NA PLATAFORMA.
 *
 * ─── O defeito que originou este aviso ────────────────────────────────
 *
 * Em 08/09/2026 esta tela dizia **"Gerar faturas automaticamente: Sim"**, com a
 * explicação de que, desligado, as faturas só sairiam pelo botão em Automações.
 * O parâmetro estava mesmo ligado. E nenhuma fatura sairia:
 * `WORKER_FATURAS_RECORRENTES=false` no servidor.
 *
 * Quem lê "Sim" conclui que a fatura nasce sozinha no dia 10, e espera. A
 * verdade existia — em **Automações**, noutra tela, como "DESLIGADO · ainda não
 * rodou" — e nada aqui apontava para lá.
 *
 * ─── Por que um aviso PRÓPRIO, e não mais uma linha em `Prontidao` ────
 *
 * Porque a causa e a ação são outras. `Prontidao` diz "falta preencher", e quem
 * preenche é quem está lendo. Aqui o campo ESTÁ preenchido: o que falta é uma
 * chave do servidor, que o admin da empresa não alcança. Misturar os dois faria
 * a pessoa procurar um campo em branco que não existe.
 *
 * ─── Por que o worker desligado não é um defeito ──────────────────────
 *
 * É decisão registrada (v6.8.11): a primeira execução de um worker que AGE
 * alcança todo o passivo de uma vez, e não desfaz. O defeito nunca foi ele
 * estar desligado — foi isso ser invisível de onde se configura.
 */
const PARAMETRO_DEPENDE_DO_WORKER = [
  {
    chave: 'gerar_fatura_automatica',
    grupo: 'cobranca',
    worker: 'faturas-recorrentes',
    rotulo: 'Gerar faturas automaticamente',
    recado:
      'Está ligado para esta empresa, mas a rotina que cria as faturas está desligada na plataforma — '
      + 'nenhuma fatura vai nascer sozinha. Até religarem, elas só saem pelo botão "Gerar Faturas '
      + 'Recorrentes", em Automações.',
  },
]

function LigadoAquiDesligadoLa({ cadastro, workers, onIr }) {
  // `workers` nulo = a rota não respondeu (servidor antigo, ou sem permissão).
  // Sem resposta não se afirma nada: dizer "desligado" sem saber seria trocar
  // um silêncio por uma mentira.
  if (!workers) return null

  const estadoDoWorker = new Map(workers.map((w) => [w.nome, w.ligado]))
  const avisos = PARAMETRO_DEPENDE_DO_WORKER.filter((p) => {
    const valor = cadastro?.valores?.[p.chave]
    const ligadoAqui = valor === true || valor === 1 || valor === '1' || valor === 'sim'
    return ligadoAqui && estadoDoWorker.get(p.worker) === false
  })

  if (!avisos.length) return null

  return (
    <div className="ios-card" style={{ padding: 18, marginBottom: 16, borderLeft: '4px solid var(--color-red, #FF3B30)' }}>
      <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>
        Ligado aqui, desligado na plataforma
      </div>
      <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginBottom: 12 }}>
        A configuração está certa; quem executa é que está parado. Isso não se resolve nesta tela.
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {avisos.map((a) => (
          <div key={a.chave}>
            <button className="ios-btn"
              type="button"
              onClick={() => onIr(a.grupo)}
              style={{ border: 'none', cursor: 'pointer', fontWeight: 600, borderRadius: 12, marginBottom: 6,
                background: 'rgba(255,59,48,0.14)', color: '#B3261E' }}
            >{a.rotulo}</button>
            <div style={{ fontSize: 13 }}>{a.recado}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

function Prontidao({ prontidao, grupos, onIr }) {
  const pendentes = prontidao.filter((p) => !p.pronto)
  if (!pendentes.length) {
    return (
      <div className="ios-card" style={{
        padding: '12px 18px', marginBottom: 16, display: 'flex', alignItems: 'center', gap: 10,
        borderLeft: '4px solid var(--color-green)',
      }}>
        <span style={{ fontSize: 18 }}>✅</span>
        <div style={{ fontSize: 14, fontWeight: 600 }}>
          Cadastro completo — todos os módulos têm o que precisam.
        </div>
      </div>
    )
  }
  return (
    <div className="ios-card" style={{ padding: 18, marginBottom: 16, borderLeft: '4px solid var(--color-orange, #FF9500)' }}>
      <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>
        Falta preencher para {pendentes.length === 1 ? 'um módulo funcionar' : `${pendentes.length} módulos funcionarem`}
      </div>
      <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginBottom: 12 }}>
        Sem estes campos o módulo não é executado, ou é executado com dado em branco.
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {pendentes.map((p) => (
          <div key={p.modulo} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13, fontWeight: 600, minWidth: 190 }}>{p.nome}</span>
            <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {p.faltando.map((f) => (
                <button className="ios-btn"
                  key={f.chave}
                  type="button"
                  onClick={() => onIr(f.grupo)}
                  title={`Ir para ${grupos.find((g) => g.chave === f.grupo)?.rotulo || f.grupo}`}
                  style={{ border: 'none', cursor: 'pointer', fontWeight: 600, borderRadius: 12,
                    background: 'rgba(255,149,0,0.14)', color: '#B36A00' }}
                >{f.rotulo}</button>
              ))}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

function Abas({ grupos, ativo, onEscolher, pendencias, rascunho }) {
  const chavesPendentes = new Set(pendencias.flatMap((p) => p.faltando.map((f) => f.grupo)))
  const gruposComRascunho = new Set(
    grupos.filter((g) => g.campos.some((c) => c.chave in rascunho)).map((g) => g.chave)
  )
  return (
    <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 10, marginBottom: 4 }}>
      {grupos.map((g) => {
        const on = g.chave === ativo
        const cor = COR_GRUPO[g.chave] || '#007AFF'
        return (
          <button className="ios-btn"
            key={g.chave}
            type="button"
            onClick={() => onEscolher(g.chave)}
            style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0, borderRadius: 999, cursor: 'pointer', fontWeight: 600,
              border: `1px solid ${on ? cor : 'var(--color-separator, #e5e5e7)'}`,
              background: on ? cor : 'transparent',
              color: on ? '#fff' : 'var(--color-text-primary)' }}
          >
            <span>{g.icone}</span>
            {g.rotulo}
            {gruposComRascunho.has(g.chave) ? (
              <span title="Alterações não salvas" style={{
                width: 7, height: 7, borderRadius: 4,
                background: on ? '#fff' : 'var(--color-blue)',
              }} />
            ) : chavesPendentes.has(g.chave) ? (
              <span title="Campo obrigatório em branco" style={{
                width: 7, height: 7, borderRadius: 4,
                background: on ? '#fff' : 'var(--color-orange, #FF9500)',
              }} />
            ) : null}
          </button>
        )
      })}
    </div>
  )
}

function Campo({ campo, valor, definido, usandoPadrao, alterado, onChange, onBlurCep, onBlurCnpj }) {
  const comum = { disabled: !campo.editavel }

  function texto(e) {
    let v = e.target.value
    if (campo.mascara) v = aplicarMascara(campo.mascara, v)
    else if (campo.tipo === 'texto' && !campo.opcoes) v = caixaDoPainel(campo, removeAccents(v))
    onChange(v)
  }

  return (
    <div className="cadastro-campo" style={{ gridColumn: campo.largo ? '1 / -1' : undefined }}>
      <label>
        {campo.rotulo}
        {campo.exigidoPor?.length ? (
          <span title="Módulo depende deste campo" style={{ color: 'var(--color-orange, #FF9500)', fontSize: 12 }}>•</span>
        ) : null}
        {alterado ? (
          <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--color-blue)' }}>ALTERADO</span>
        ) : usandoPadrao ? (
          <span
            title="A empresa não preencheu este campo; o sistema está usando este valor."
            style={{ fontSize: 11, fontWeight: 700, color: 'var(--color-text-tertiary)' }}
          >PADRÃO</span>
        ) : null}
      </label>

      {campo.tipo === 'selecao' ? (
        <select value={valor ?? ''} onChange={(e) => onChange(e.target.value)} {...comum}>
          <option value="">—</option>
          {(campo.opcoes || []).map((o) => (
            <option key={o.valor} value={o.valor}>{o.rotulo}</option>
          ))}
        </select>
      ) : campo.tipo === 'booleano' ? (
        <select
          value={valor === true || valor === 1 || valor === '1' ? '1' : '0'}
          onChange={(e) => onChange(e.target.value === '1')}
          {...comum}
        >
          <option value="1">Sim</option>
          <option value="0">Não</option>
        </select>
      ) : campo.tipo === 'texto_longo' ? (
        <textarea
          rows={5}
          value={valor ?? ''}
          onChange={(e) => onChange(e.target.value)}
          {...comum}
          style={{ resize: 'vertical' }}
        />
      ) : campo.tipo === 'segredo' ? (
        <input
          type="password"
          value={valor ?? ''}
          onChange={(e) => onChange(e.target.value)}
          placeholder={definido ? '•••••••• (gravado — digite para trocar)' : 'Não configurado'}
          autoComplete="new-password"
          {...comum}
        />
      ) : campo.tipo === 'inteiro' || campo.tipo === 'decimal' ? (
        <input
          type="number"
          step={campo.tipo === 'decimal' ? '0.01' : '1'}
          min={campo.min} max={campo.max}
          value={valor ?? ''}
          onChange={(e) => onChange(e.target.value)}
          {...comum}
        />
      ) : campo.tipo === 'data' ? (
        <input type="date" value={paraCampoDeData(valor ?? '')} onChange={(e) => onChange(e.target.value)} {...comum} />
      ) : campo.tipo === 'hora' ? (
        <input type="time" value={paraCampoDeData(valor ?? '', 'time')} onChange={(e) => onChange(e.target.value)} {...comum} />
      ) : (
        <input
          type={campo.tipo === 'email' ? 'email' : 'text'}
          value={valor ?? ''}
          onChange={texto}
          onBlur={onBlurCep || onBlurCnpj}
          maxLength={campo.tamanho}
          {...comum}
        />
      )}

      {campo.ajuda ? <div className="cadastro-ajuda">{campo.ajuda}</div> : null}
    </div>
  )
}

/**
 * Barra fixa de salvar.
 *
 * So aparece quando ha alteracao pendente, e diz QUANTOS campos vao subir. O
 * botao "Salvar" sempre visivel e sempre habilitado nao distingue "salvei" de
 * "nao havia o que salvar" — e a tela antiga dizia "Configuracoes salvas com
 * sucesso!" nas duas situacoes.
 */
function BarraDeSalvar({ sujos, salvando, onSalvar, onDescartar }) {
  if (!sujos.length) return null
  return (
    <div style={{
      position: 'sticky', bottom: 12, zIndex: 20,
      display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
      padding: '12px 18px', borderRadius: 14,
      background: 'var(--color-surface, #fff)',
      border: '1px solid var(--color-separator, #e5e5e7)',
      boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
    }}>
      <div style={{ fontSize: 14, fontWeight: 600, flex: 1, minWidth: 160 }}>
        {sujos.length} {sujos.length === 1 ? 'campo alterado' : 'campos alterados'}
      </div>
      <button type="button" className="ios-btn ios-btn-plain" onClick={onDescartar} disabled={salvando}>
        Descartar
      </button>
      <button type="button" className="ios-btn ios-btn-primary" onClick={onSalvar} disabled={salvando}>
        {salvando ? 'Salvando…' : 'Salvar alterações'}
      </button>
    </div>
  )
}

/**
 * Envio de imagem da empresa — o logo e o icone, pela mesma mecanica.
 *
 * Eram um so (`EnvioDeLogo`) ate 24/09/2026. Viraram dois porque a pergunta e
 * outra: o logo e a marca DENTRO do painel e costuma ser horizontal; o icone e
 * a marca ANTES do painel — aba, atalho no celular, PWA — e precisa ser
 * quadrado. Derivar um do outro nao funciona: o navegador reduz bem, mas nao
 * inventa o recorte quadrado de uma imagem larga.
 */
/**
 * Puxar o logo e o ícone do SITE da empresa.
 *
 * O caminho normal para configurar a marca era: pedir os arquivos a alguém,
 * esperar, e enviar dois PNGs. Mas eles já estão publicados no site da
 * empresa, nos tamanhos certos — o que falta é a pessoa tê-los na mão na hora
 * do cadastro.
 *
 * O botão não substitui os envios manuais logo abaixo: um site pode não ter
 * as tags, ou ter um logo que não serve. Por isso o resultado vem com a ORIGEM
 * de cada arquivo — quem receber o logo errado precisa saber qual imagem do
 * site foi escolhida, senão a única saída é adivinhar.
 */
function MarcaDoSite({ site, onAchou, avisar }) {
  const [buscando, setBuscando] = useState(false)
  const [resultado, setResultado] = useState(null)
  const [erro, setErro] = useState('')

  async function buscar() {
    setBuscando(true); setErro(''); setResultado(null)
    try {
      const { data } = await api.post('/settings/marca-do-site', { site: site || undefined })
      if (!data.success) { setErro(data.message || 'Não foi possível ler o site.'); return }
      setResultado(data.data)
      onAchou(data.data)
      avisar(data.message)
    } catch (err) {
      setErro(err?.response?.data?.message || 'Não foi possível ler o site.')
    } finally { setBuscando(false) }
  }

  return (
    <div style={{ marginTop: 16, paddingTop: 16, borderTop: '1px solid var(--color-separator, #e5e5e7)' }}>
      <label style={{ fontSize: 13, fontWeight: 600, display: 'block', marginBottom: 4 }}>
        Trazer a marca do site da empresa
      </label>
      <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginBottom: 10 }}>
        Lê o site preenchido no campo <strong>Site</strong> acima e traz o logo e o ícone que ele publica.
      </div>
      <button type="button" className="ios-btn ios-btn-secondary" onClick={buscar} disabled={buscando || !site}>
        {buscando ? 'Lendo o site…' : 'Buscar do site'}
      </button>
      {!site ? (
        <div style={{ fontSize: 12, color: 'var(--color-text-tertiary)', marginTop: 8 }}>
          Preencha o campo Site acima para habilitar.
        </div>
      ) : null}
      {erro ? <div style={{ color: 'var(--color-red)', fontSize: 13, marginTop: 8 }}>{erro}</div> : null}
      {resultado ? (
        <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 8, lineHeight: 1.6 }}>
          {resultado.origem_logo ? <div>Logo: {resultado.origem_logo}</div> : null}
          {resultado.origem_icone ? <div>Ícone: {resultado.origem_icone}</div> : null}
          {(resultado.avisos || []).map((a) => (
            <div key={a} style={{ color: 'var(--color-orange, #ff9500)' }}>{a}</div>
          ))}
        </div>
      ) : null}
    </div>
  )
}

function EnvioDeImagem({ campo, rotulo, dica, atual, onChange }) {
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState('')

  function guardarNoNavegador(url) {
    // Sidebar e Login leem o logo do usuario em localStorage; sem atualizar
    // aqui, o logo novo so apareceria no proximo login. Vale so para o logo:
    // o icone quem le e a aba, por `/api/marca`, e nao a sessao.
    if (campo !== 'logo') return
    const u = JSON.parse(localStorage.getItem('rastor_user') || '{}')
    u.tenant_logo_url = url
    localStorage.setItem('rastor_user', JSON.stringify(u))
  }

  async function enviar(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (file.size > 2 * 1024 * 1024) { setErro('Arquivo maior que 2 MB.'); return }
    setEnviando(true); setErro('')
    try {
      const fd = new FormData()
      fd.append(campo, file)
      const { data } = await api.post(`/settings/${campo}`, fd, { headers: { 'Content-Type': 'multipart/form-data' } })
      if (data.success && data.data?.url) { onChange(data.data.url); guardarNoNavegador(data.data.url) }
      else setErro(data.message || 'Erro no envio.')
    } catch (err) {
      setErro(err?.response?.data?.message || 'Erro de rede.')
    } finally { setEnviando(false) }
  }

  async function remover() {
    try {
      await api.delete(`/settings/${campo}`)
      onChange(''); guardarNoNavegador(null)
    } catch (err) {
      setErro(err?.response?.data?.message || 'Erro ao remover.')
    }
  }

  return (
    <div style={{ marginTop: 16, paddingTop: 16, borderTop: '1px solid var(--color-separator, #e5e5e7)' }}>
      <label style={{ fontSize: 13, fontWeight: 600, display: 'block', marginBottom: 4 }}>
        Enviar arquivo do {rotulo} (PNG, JPG ou WebP, máx 2 MB)
      </label>
      <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginBottom: 10 }}>{dica}</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
        <div style={{
          width: 88, height: 88, borderRadius: 12, flexShrink: 0,
          background: 'var(--color-surface-secondary, #f5f5f7)',
          border: '1px solid var(--color-separator, #e5e5e7)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
        }}>
          {atual
            ? <img src={atual} alt={rotulo} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
            : <span style={{ color: 'var(--color-text-tertiary)', fontSize: 12 }}>Sem {rotulo}</span>}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label className="ios-btn ios-btn-primary" style={{ cursor: 'pointer', textAlign: 'center' }}>
            {enviando ? 'Enviando…' : atual ? `Trocar ${rotulo}` : `Enviar ${rotulo}`}
            {/* SVG fora da lista de proposito: e servido na mesma origem do
                painel e pode conter <script>. Ver settings.routes.ts. */}
            <input type="file" accept="image/png,image/jpeg,image/webp" onChange={enviar} disabled={enviando} style={{ display: 'none' }} />
          </label>
          {atual ? (
            <button type="button" className="ios-btn ios-btn-plain" onClick={remover} style={{ color: 'var(--color-red)' }}>
              Remover {rotulo}
            </button>
          ) : null}
        </div>
      </div>
      {erro ? <div style={{ color: 'var(--color-red)', fontSize: 13, marginTop: 8 }}>{erro}</div> : null}
    </div>
  )
}
