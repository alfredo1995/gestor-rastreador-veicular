import { useState, useEffect, useRef } from 'react'
import GatewayDeCobranca from '../components/GatewayDeCobranca'
import PageSizeSelect from '../components/PageSizeSelect'
import useJanelaVirtual from '../hooks/useJanelaVirtual'
import useCrud from '../hooks/useCrud'
import api from '../services/api'
import { caixaDoPainel, copyToClipboard, MOTIVO_OPTIONS } from '../utils/formatting'
import { getStatusBadge, Toast } from '../utils/ui'
import { buscarEnderecoPorCep, digitosDoCep, mascaraDeCep } from '../utils/cep'
import { mensagemDeRecusa as montarMensagemDeRecusa } from '../utils/erroDeValidacao'
import CadastroEmpresa from '../components/CadastroEmpresa'
import AssinaturasDaEmpresa from '../components/AssinaturasDaEmpresa'
import PageHeader from '../components/PageHeader'

const up = (v) => caixaDoPainel(v)

/**
 * O NOME DO CAMPO NA MENSAGEM DE ERRO.
 *
 * A API devolve `errors: { admin_senha: ['String must contain at least 6...'] }`.
 * A tela mostrava `Object.values(errors)[0]` — com seis campos faltando, isso
 * era a palavra **"Required"**, em ingles, sem dizer QUAL campo. E os campos
 * obrigatorios do admin ficam no FIM do modal, entao a pessoa clicava Salvar,
 * lia uma palavra que nao ajudava, e nao tinha como saber o que preencher.
 *
 * Achado em 03/09/2026, quando o dono foi cadastrar a primeira empresa pela
 * tela e o Salvar "nao fazia nada".
 */
/**
 * O MINIMO QUE A API EXIGE — e que a tela prometia errado.
 *
 * O campo dizia "Min. 6 caracteres" e a API passou a recusar abaixo de 12 em
 * 08/09/2026 (v6.8.44, `core/senha.ts`). Quem digitasse seis levava uma recusa
 * por uma regra que a tela nunca contou.
 *
 * **Hoje e `0`: o dono mandou tirar a exigencia de comprimento em 01/10/2026**
 * (o porque, e o preco, estao em `core/senha.ts`). Zero significa SEM MINIMO,
 * e por isso a tela nao pode mais prometer numero nenhum — prometer "minimo de
 * 0 caracteres" seria pior que nao dizer nada.
 *
 * `config/minimo-da-senha.test.ts` compara este numero com
 * `MINIMO_DE_CARACTERES` do backend: o painel nao importa de la, e duas copias
 * que ninguem confronta e exatamente como esta divergiu.
 */
const MINIMO_DA_SENHA = 0

/**
 * O que o campo de senha escreve sobre comprimento — nada, quando nao ha
 * minimo. Fica numa constante so para os dois campos (trocar senha e empresa
 * nova) nao divergirem no dia em que o minimo voltar.
 */
const DICA_DE_SENHA = MINIMO_DA_SENHA > 0 ? ` (mín. ${MINIMO_DA_SENHA} caracteres)` : ''

const ROTULO_DO_CAMPO = {
  empresa_nome: 'Razao Social',
  nome_fantasia: 'Nome Fantasia',
  cnpj: 'CNPJ',
  email: 'Email',
  telefone: 'Telefone',
  endereco: 'Endereco',
  numero: 'Numero',
  complemento: 'Complemento',
  bairro: 'Bairro',
  cep: 'CEP',
  cidade: 'Cidade',
  estado: 'UF',
  site: 'Site da Empresa',
  dns_rastor: 'DNS para o Rastor',
  plano: 'Plano',
  platform_plan_id: 'Plano da Plataforma',
  faturamento_dia: 'Dia do Faturamento',
  faturamento_emite_nota: 'Emitir nota fiscal para a empresa',
  modulos: 'Módulos e serviços adicionais',
  modo_operacao: 'Modo de Operacao',
  api_plataforma: 'Plataforma',
  api_url: 'URL do Servidor',
  api_porta: 'Porta',
  api_email: 'Usuário / E-mail da plataforma',
  api_senha: 'Senha da plataforma',
  api_token: 'Token da plataforma',
  api_verify_tls: 'Validar certificado TLS da plataforma',
  admin_nome: 'Admin da Empresa - Nome',
  admin_email: 'Admin da Empresa - Email',
  admin_senha: 'Admin da Empresa - Senha',
}

/**
 * `traduzir` e `mensagemDeRecusa` NASCERAM AQUI, em 03/09/2026, e ficaram aqui
 * sozinhas ate 08/09 — quando o mesmo `Required` sem nome de campo apareceu no
 * cadastro de rastreador, e a varredura mostrou vinte telas com o defeito
 * intacto.
 *
 * Elas viveram numa copia so porque a correcao vinha ATADA a um mapa de
 * rotulos escrito a mao: leva-la adiante significaria manter vinte mapas.
 * `utils/erroDeValidacao.js` desfaz o no — o `CrudPage` extrai o mapa do
 * proprio `formFields`, e quem monta o formulario a mao (esta tela) passa o
 * seu, que e o que `ROTULO_DO_CAMPO` acima ja era.
 */
const mensagemDeRecusa = (errors, fallback) =>
  montarMensagemDeRecusa(errors, ROTULO_DO_CAMPO, fallback)

/**
 * Um campo do formulário de empresa.
 *
 * ─── Por que virou componente ─────────────────────────────────────────
 *
 * Havia CINCO cópias deste mesmo bloco — dados gerais, WhatsApp, pagamento,
 * SMTP e SMS. Em 28/08/2026 isso cobrou o preço previsto: o tratamento de
 * segredo ("Gravada — digite para trocar") existia em UMA cópia, a da senha da
 * plataforma, e faltava nas outras quatro.
 *
 * O efeito, com a chave do Asaas: o dono salvava, reabria, via o campo VAZIO e
 * concluía que não tinha gravado. Tinha — o servidor nunca devolve segredo ao
 * navegador, e manda `<campo>_definido: true` no lugar. A tela ignorava o
 * sinal.
 *
 * ─── Segredo é `password`, e não `text` ───────────────────────────────
 *
 * A chave aparecia em texto puro na tela, legível por qualquer um atrás do
 * ombro e visível em qualquer print — foi assim que uma chave de produção
 * acabou num screenshot. Campo de segredo se digita mascarado.
 */
function CampoDaEmpresa({ field, valor, definido, aoMudar, sufixo }) {
  if (field.type === 'select') {
    return (
      <div className="ios-form-row">
        <label>{field.label}</label>
        <select value={valor || ''} onChange={e => aoMudar(e.target.value)}>
          {field.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>
    )
  }

  // Campo vazio num segredo JÁ GRAVADO significa "manter o que está lá" — e a
  // tela precisa dizer isso, senão parece que nada foi salvo.
  const marcador = field.segredo && definido
    ? 'Gravado — digite para trocar'
    : (field.placeholder || field.label)

  return (
    <div className="ios-form-row">
      <label>{field.label}</label>
      <input
        type={field.segredo ? 'password' : (field.inputType || field.type || 'text')}
        placeholder={marcador}
        value={valor || ''}
        onChange={e => aoMudar(field.upper ? up(e.target.value) : e.target.value)}
        required={field.required}
        style={field.upper ? { textTransform: 'uppercase' } : undefined}
      />
      {sufixo}
    </div>
  )
}

export default function Tenants() {
  const crud = useCrud('/admin/tenants')
  const refCorpo = useRef(null)
  const janela = useJanelaVirtual({ total: crud.items.length, refCorpo })
  const [showModal, setShowModal] = useState(false)
  const [editing, setEditing] = useState(null)
  const [formData, setFormData] = useState({})
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const corpoDoModal = useRef(null)
  const [buscandoCep, setBuscandoCep] = useState(false)

  // Acesso do admin da empresa (painel do super_admin). A senha atual e hash e
  // nunca aparece — o painel so lista quem sao os usuarios e redefine a senha.
  const [usuariosDaEmpresa, setUsuariosDaEmpresa] = useState([])
  const [resetParaUsuario, setResetParaUsuario] = useState(null) // id do usuario em edicao de senha
  const [novaSenha, setNovaSenha] = useState('')
  const [resetSalvando, setResetSalvando] = useState(false)
  const [resetAviso, setResetAviso] = useState(null) // { ok, texto }

  /**
   * O CEP preenche logradouro, complemento, bairro, cidade e UF.
   *
   * NUNCA o numero: o ViaCEP responde por LOGRADOURO, e nao por imovel. Quem
   * preenche o numero e a pessoa, sempre.
   *
   * A busca dispara no OITAVO digito, e nao a cada tecla: antes disso o CEP nao
   * identifica endereco nenhum, e consultar a cada letra seria oito chamadas
   * para uma resposta so.
   *
   * O que vem do ViaCEP NAO sobrescreve o que ja estava preenchido — quem
   * digitou o bairro a mao provavelmente sabe de algo que o CEP generico de
   * cidade nao sabe. So preenche campo vazio.
   */
  async function aoMudarCep(valor) {
    const digitos = digitosDoCep(valor)
    handleField('cep', mascaraDeCep(valor))
    if (digitos.length !== 8) return

    setBuscandoCep(true)
    const achado = await buscarEnderecoPorCep(digitos)
    setBuscandoCep(false)
    if (!achado) return

    setFormData(prev => ({
      ...prev,
      endereco: prev.endereco || achado.endereco,
      complemento: prev.complemento || achado.complemento,
      bairro: prev.bairro || achado.bairro,
      cidade: prev.cidade || achado.cidade,
      estado: prev.estado || achado.estado,
    }))
  }

  /**
   * SAIR DO MODAL SEM SER PELO "Cancelar".
   *
   * O padrao deste painel e o modal NAO fechar ao clicar fora, para nao apagar
   * um formulario preenchido por um clique errado. Aqui a regra foi invertida a
   * pedido do dono, em 03/09/2026: enquanto o Salvar recusava sem dizer por que,
   * o Cancelar era a UNICA saida, e a tela dava sensacao de armadilha.
   *
   * O preco fica dito: clique fora ou Esc descartam o que estiver preenchido.
   */
  useEffect(() => {
    if (!showModal) return undefined
    const aoTeclar = (e) => { if (e.key === 'Escape') setShowModal(false) }
    window.addEventListener('keydown', aoTeclar)
    return () => window.removeEventListener('keydown', aoTeclar)
  }, [showModal])
  // Empresa aberta no cadastro completo. O modal de edicao ao lado continua
  // servindo para CRIAR a empresa e para o ajuste rapido; o cadastro completo
  // e onde estao os parametros de todos os modulos.
  const [cadastroDe, setCadastroDe] = useState(null)
  // Qual painel do modal esta aberto. O cadastro e a parametrizacao da
  // empresa; as assinaturas sao o que ela PAGA — juntar os dois numa tela so
  // faria a aba de precos brigar por espaco com 13 grupos de parametro.
  const [painelDaEmpresa, setPainelDaEmpresa] = useState('cadastro')
  const [plans, setPlans] = useState([])
  const [testingApi, setTestingApi] = useState(false)
  const [apiTestResult, setApiTestResult] = useState(null)
  const [generatingToken, setGeneratingToken] = useState(false)
  const [toastMsg, setToastMsg] = useState('')
  // Action modal
  const [showActionModal, setShowActionModal] = useState(false)
  const [actionType, setActionType] = useState('') // inactivate | activate | delete
  const [actionItem, setActionItem] = useState(null)
  const [actionSaving, setActionSaving] = useState(false)
  const [motivoTipo, setMotivoTipo] = useState('')
  const [motivoDetalhe, setMotivoDetalhe] = useState('')

  const copy = (text) => copyToClipboard(text, setToastMsg)

  useEffect(() => {
    api.get('/admin/platform-plans?per_page=100')
      .then(r => setPlans(r.data.data || []))
      .catch(() => {})
  }, [])

  /**
   * Os modulos que a empresa pode contratar, e os pacotes de cada um.
   *
   * Vem da MESMA rota que a aba "Plano e modulos" usa
   * (`/admin/precos/tabela`), e nao de uma lista escrita aqui: foi assim que o
   * `select` de gateway divergiu do registro e passou a oferecer um que nao
   * existe (v6.8.47). Modulo novo aparece nas duas telas sem ninguem editar
   * nada.
   *
   * Falhar NAO trava o cadastro: a empresa pode ser criada sem modulo nenhum,
   * e a tela diz onde contratar depois. Recusar o cadastro porque a tabela de
   * precos nao carregou trocaria um problema pequeno por um bloqueio.
   */
  const [modulosDisponiveis, setModulosDisponiveis] = useState([])
  const [carregandoModulos, setCarregandoModulos] = useState(true)
  const [modulosEscolhidos, setModulosEscolhidos] = useState({})

  useEffect(() => {
    api.get('/admin/precos/tabela')
      .then(r => {
        const dados = r.data?.data || {}
        const pacotes = dados.pacotes || []
        const lista = (dados.catalogo?.modulos || [])
          .map(m => ({ ...m, pacotes: pacotes.filter(p => p.modulo === m.chave) }))
          // Modulo sem pacote nenhum nao tem o que oferecer — e o caso do SMS,
          // cujos pacotes sao contratados fora do RASTOR. Mostrar um `select`
          // com uma opcao so ("Nao contratar") daria a entender que ha escolha.
          .filter(m => m.pacotes.length > 0)
        setModulosDisponiveis(lista)
      })
      .catch(() => setModulosDisponiveis([]))
      .finally(() => setCarregandoModulos(false))
  }, [])

  /** Guarda o pacote escolhido, ou tira o modulo quando volta a "Nao contratar". */
  function escolherModulo(chave, valor) {
    setModulosEscolhidos(prev => {
      const proximo = { ...prev }
      if (!valor) delete proximo[chave]
      else proximo[chave] = valor
      return proximo
    })
  }

  // So a MENSALIDADE. Pacote avulso cobra por uso, e um total que fingisse
  // prever isso mentiria antes mesmo de a empresa existir.
  const totalDosModulos = Object.entries(modulosEscolhidos).reduce((soma, [chave, id]) => {
    const m = modulosDisponiveis.find(x => x.chave === chave)
    const p = m?.pacotes.find(x => String(x.id) === String(id))
    return soma + (p?.valor_mensal || 0)
  }, 0)

  function limparAcessoDoAdmin() {
    setUsuariosDaEmpresa([])
    setResetParaUsuario(null)
    setNovaSenha('')
    setResetAviso(null)
  }

  function openCreate() {
    setEditing(null)
    setFormData({ modo_operacao: 'manual' })
    // Sem isto, a SEGUNDA empresa cadastrada na mesma sessao nasceria com os
    // modulos da primeira ja marcados — e quem nao rolasse ate la nao veria.
    setModulosEscolhidos({})
    setFormError('')
    setApiTestResult(null)
    limparAcessoDoAdmin()
    setShowModal(true)
  }

  async function openEdit(item) {
    setEditing(item)
    setFormData({ ...item })
    setFormError('')
    setApiTestResult(null)
    limparAcessoDoAdmin()
    setShowModal(true)
    // O item da lista nao traz os usuarios; o `show` traz. Sem isto o painel de
    // acesso do admin abriria vazio mesmo com admin cadastrado.
    try {
      const { data } = await api.get(`/admin/tenants/${item.id}`)
      setUsuariosDaEmpresa(data?.data?.users || [])
    } catch { /* silencioso: o resto do modal funciona sem a lista */ }
  }

  /**
   * A faixa fica no TOPO do corpo do modal, e o Salvar fica no cabecalho fixo:
   * quem clicou depois de rolar ate o fim (onde ficam os campos do admin) nao
   * veria a mensagem. Rolar de volta e o que faz a recusa ser lida.
   */
  function mostrarRecusa(errors, message) {
    setFormError(mensagemDeRecusa(errors, message))
    if (corpoDoModal.current) corpoDoModal.current.scrollTop = 0
  }

  async function handleSave(e) {
    if (e) e.preventDefault()
    setSaving(true)
    setFormError('')

    try {
      // `integ_billing_tipo` sai do corpo: quem grava o gateway agora é o
      // componente, pela rota própria. Mandá-lo aqui faria o Salvar reescrever
      // o valor que estava na tela quando ela abriu — desfazendo a escolha
      // recém-gravada, sem nada acusar.
      const { integ_billing_tipo: _gatewayGravadoAParte, ...corpo } = formData

      // Os modulos viajam SO na criacao, e so quando ha algum escolhido.
      //
      // A empresa ainda nao existe aqui — a assinatura precisa do `tenant_id`,
      // que nasce no `tenants.create`. Por isso a escolha vai no corpo e o
      // backend grava as linhas na MESMA transacao: ou a empresa nasce com os
      // modulos que foram vendidos, ou nao nasce.
      //
      // Na EDICAO nao vai nada: quem manda ali e a aba "Plano e modulos", que
      // tambem encerra e negocia valor. Mandar daqui sobrescreveria a escolha
      // feita la, que e o mesmo defeito do `integ_billing_tipo` acima.
      if (!editing) {
        const escolhidos = Object.entries(modulosEscolhidos)
          .map(([modulo, id]) => ({ modulo, pacote_id: Number(id) }))
        if (escolhidos.length) corpo.modulos = escolhidos
      }

      const result = editing
        ? await crud.update(editing.id, corpo)
        : await crud.create(corpo)

      if (result.success) {
        setShowModal(false)
      } else {
        mostrarRecusa(result.errors, result.message)
      }
    } catch (err) {
      mostrarRecusa(err.response?.data?.errors, err.response?.data?.message)
    } finally {
      setSaving(false)
    }
  }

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
      // O motivo VAI junto — ate 19/08/2026 era exigido e descartado.
      const motivo = { motivo_tipo: motivoTipo, motivo_detalhe: motivoDetalhe || null }
      if (actionType === 'inactivate') {
        await crud.update(actionItem.id, { status: actionItem._novoStatus || 'suspenso', ...motivo })
      } else if (actionType === 'reactivate') {
        await crud.update(actionItem.id, { status: 'ativo', ...motivo })
      } else if (actionType === 'delete') {
        await crud.remove(actionItem.id, motivo)
      }
      setShowActionModal(false)
      setShowModal(false)
    } catch (err) {
      alert(err.response?.data?.message || 'Erro ao executar ação')
    } finally {
      setActionSaving(false)
    }
  }

  async function handleTestApi() {
    setTestingApi(true)
    setApiTestResult(null)
    try {
      // Empresa ja gravada: o servidor testa com a credencial dele mesmo. A
      // senha nao precisa sair do banco — e, como a tela nao a recebe mais,
      // mandar o campo daqui enviaria vazio.
      if (editing?.id && !formData.api_senha) {
        const { data } = await api.post(`/admin/tenants/${editing.id}/test-connection`)
        setApiTestResult(data.data)
        return
      }

      // Empresa nova, ou senha digitada agora: testa o que esta no formulario,
      // antes de salvar.
      if (!formData.api_url || !formData.api_email || !formData.api_senha) {
        setApiTestResult({ connected: false, message: 'Preencha URL, Email e Senha.' })
        return
      }
      // Rota do super_admin, e nao /migration: esta tela e super_admin-only, e
      // /migration exige perfil `admin` de empresa (403 "Perfil sem permissao").
      const { data } = await api.post('/admin/tenants/test-connection', {
        platform: formData.api_plataforma || 'trackmax',
        url: formData.api_url,
        port: formData.api_porta || '',
        email: formData.api_email,
        password: formData.api_senha,
        token: formData.api_token || '',
      })
      setApiTestResult(data.data)
    } catch (err) {
      setApiTestResult({ connected: false, message: err.response?.data?.message || 'Erro ao testar.' })
    } finally {
      setTestingApi(false)
    }
  }

  function abrirResetDeSenha(userId) {
    setResetParaUsuario(userId)
    setNovaSenha('')
    setResetAviso(null)
  }

  async function redefinirSenha(userId) {
    if (!editing?.id || !novaSenha) return
    setResetSalvando(true)
    setResetAviso(null)
    try {
      await api.post(`/admin/tenants/${editing.id}/users/${userId}/reset-password`, { senha: novaSenha })
      setResetAviso({ ok: true, texto: 'Senha redefinida. As sessões antigas desse usuário foram encerradas.' })
      setResetParaUsuario(null)
      setNovaSenha('')
    } catch (err) {
      // A API recusa senha fraca com a explicação em `message`; mostrar ela crua.
      setResetAviso({ ok: false, texto: err.response?.data?.message || 'Não foi possível redefinir a senha.' })
    } finally {
      setResetSalvando(false)
    }
  }

  function handleField(key, value) {
    setFormData(prev => ({ ...prev, [key]: value }))
    if (key === 'modo_operacao') setApiTestResult(null)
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

  function getPlanLabel(item) {
    if (item.plano_nome) return item.plano_nome
    if (item.plataforma) return `${item.plataforma} - ${item.max_veiculos} placas`
    return item.plano || '-'
  }

  function getVehicleUsage(item) {
    const used = parseInt(item.vehicles_count) || 0
    const max = parseInt(item.max_veiculos) || 0
    if (!max) return `${used}`
    const pct = Math.round((used / max) * 100)
    return `${used}/${max} (${pct}%)`
  }

  return (
    <div>
      <PageHeader
        title="Empresas"
        icon="🏢"
        color="indigo"
        subtitle="As empresas da plataforma, e o plano de cada uma."
        right={
          <button className="ios-btn ios-btn-primary" onClick={openCreate}>
            + Nova Empresa
          </button>
        }
      />

      <div className="ios-search">
        <span className="ios-search-icon">🔍</span>
        <input
          type="text"
          placeholder="Buscar empresa..."
          defaultValue={crud.search}
          onChange={e => handleSearch(e.target.value)}
        />
      </div>

      {crud.loading ? (
        <div className="ios-loading"><div className="ios-spinner" /></div>
      ) : crud.items.length === 0 ? (
        <div className="ios-card">
          <div className="ios-empty">
            <div style={{ fontSize: 46, marginBottom: 10, lineHeight: 1 }}>🏢</div>
            <div className="ios-empty-title">Nenhuma empresa cadastrada</div>
            <div className="ios-empty-text">
              Cada empresa é um cliente da plataforma, com os próprios usuários, clientes e
              {' '}veículos — separados de todas as outras. Comece em <strong>+ Nova Empresa</strong>.
            </div>
          </div>
        </div>
      ) : (
        /* Uma empresa por CARTÃO, e os cartões LADO A LADO. Era tabela de OITO
           colunas com `nowrap`: sem o TableScroller ela simplesmente passava da
           largura e as últimas — Status e Ações — ficavam fora do alcance, sem
           barra e sem seta. Em cartão o problema não existe, e a janela virtual
           continua: o `data-linha` e as alturas de cima/baixo são do mesmo
           mecanismo.
           A GRADE entrou em 07/10/2026, a pedido do dono: em faixa de largura
           cheia cada empresa ocupava uma linha de 1.200px para caber um nome e
           quatro pílulas curtas, com dois terços de branco à direita e os
           botões soltos no meio — continuava com cara de planilha. É o mesmo
           `grade` que as ~21 telas da CrudPage já usavam. */
        <div ref={refCorpo}>
          {janela.alturaAcima > 0 && <div aria-hidden="true" style={{ height: janela.alturaAcima }} />}
          {/* Os espaçadores da janela virtual ficam FORA da grade: dentro, cada
              um viraria uma célula e abriria um buraco no meio dos cartões
              (mesmo cuidado de Clientes e da CrudPage). Quem carrega os
              `[data-linha]` é a grade, e o hook conta sozinho quantos dividem a
              faixa (`itensPorLinha`). */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(360px, 100%), 1fr))', gap: 12 }}>
          {crud.items.slice(janela.inicio, janela.fim).map((item, i) => {
            const used = parseInt(item.vehicles_count) || 0
            const max = parseInt(item.max_veiculos) || 0
            const overLimit = max > 0 && used >= max
            const plataforma = item.plataforma || item.api_plataforma
            return (
              <div key={janela.chaveDoSlot(janela.inicio + i)} data-linha style={{ height: '100%' }}>
                {/* `height: 100%` + coluna: os cartões da mesma faixa terminam
                    na mesma linha, e as ações descem para o pé com
                    `marginTop: auto`. Sem isso, uma empresa sem plano fica mais
                    curta e a faixa sai escalonada.
                    `overflow: hidden` é a última barreira do cartão estreito:
                    CNPJ ou nome de plano sem espaço não vazam para o vizinho. */}
                <div className="ios-card" style={{
                  padding: 14, paddingLeft: 16,
                  display: 'flex', flexDirection: 'column', height: '100%',
                  boxSizing: 'border-box', overflow: 'hidden',
                  borderLeft: `4px solid ${item.status === 'ativo' ? 'var(--color-green)' : 'var(--color-text-tertiary)'}`,
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                    {/* `overflowWrap: anywhere` porque no cartão estreito o nome
                        da empresa é o texto mais longo e vem sem espaços úteis
                        ("67.882.199 WEVERTON BRANDAO FARIA"): sem ele o nome
                        estoura a largura do cartão. */}
                    <span
                      style={{ fontWeight: 700, fontSize: 15, cursor: 'pointer', minWidth: 0, overflowWrap: 'anywhere' }}
                      title="Clique para copiar"
                      onClick={() => copy(item.empresa_nome)}
                    >{item.empresa_nome}</span>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', marginBottom: 8 }}>
                    {/* O status mora SO na linha de atributos, sem a classe
                        `badge-no-titulo`/`badge-nos-atributos`: essas duas
                        trocam de lugar por MEDIA QUERY, que mede a JANELA — e
                        na grade quem ficou estreito foi o CARTAO. Com a janela
                        larga o badge voltava para o titulo e, num nome que
                        quebra em duas linhas, caia sozinho numa terceira. */}
                    <span>{getStatusBadge(item.status)}</span>
                    {item.cnpj && (
                      <span
                        className="ios-badge ios-badge-gray"
                        style={{ cursor: 'pointer' }}
                        title="Clique para copiar"
                        onClick={() => copy(item.cnpj)}
                      >{item.cnpj}</span>
                    )}
                    <span className={`ios-badge ${item.modo_operacao === 'api' ? 'ios-badge-blue' : 'ios-badge-gray'}`}>
                      {item.modo_operacao === 'api' ? 'API' : 'Manual'}
                    </span>
                    {plataforma && (
                      <span className={`ios-badge ${plataforma === 'trackmax' ? 'ios-badge-blue' : 'ios-badge-green'}`}>
                        {plataforma}
                      </span>
                    )}
                    {/* Frota no limite do plano é a informação que faz vender
                        upgrade — e era a penúltima coluna da tabela. */}
                    <span className={`ios-badge ${overLimit ? 'ios-badge-red' : 'ios-badge-gray'}`}>
                      🚗 {getVehicleUsage(item)}
                    </span>
                  </div>

                  <div style={{ fontSize: 13, marginBottom: 10, minWidth: 0, overflowWrap: 'anywhere' }}>
                    <span style={{ color: 'var(--color-text-tertiary)' }}>Plano: </span>
                    {getPlanLabel(item)}
                    {item.plano_sob_consulta ? (
                      <span style={{ color: 'var(--color-text-secondary)' }}> · sob consulta</span>
                    ) : item.plano_valor ? (
                      <span style={{ color: 'var(--color-text-secondary)' }}> · R$ {parseFloat(item.plano_valor).toFixed(2)}/mês</span>
                    ) : null}
                  </div>

                  {/* `flexBasis: auto` desfaz aqui o `flex-basis: 100%` da
                      classe: o eixo principal do cartão é a COLUNA, então
                      `flex-basis` passaria a valer como ALTURA e a linha de
                      botões esticaria até o pé, crescendo os botões junto.
                      `marginTop: auto` é o que cola as ações no pé do cartão. */}
                  <div className="acoes-cartao" style={{
                    display: 'flex', gap: 5, flexShrink: 0,
                    marginTop: 'auto', flexBasis: 'auto',
                    alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', paddingTop: 2,
                  }}>
                    <button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={() => setCadastroDe(item)} title="Cadastro completo da empresa">Cadastro</button>
                    <button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={() => openEdit(item)} title="Editar a empresa">Editar</button>
                    <button className="ios-btn ios-btn-secondary ios-btn-sm" style={{ color: 'var(--color-red)' }}
                      onClick={() => openAction('delete', item)} title="Excluir">Excluir</button>
                  </div>
                </div>
              </div>
            )
          })}
          </div>
          {janela.alturaAbaixo > 0 && <div aria-hidden="true" style={{ height: janela.alturaAbaixo }} />}
        </div>
      )}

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

      <Toast message={toastMsg} />

      {/* ════════════════ ACTION MODAL (Inativar / Reativar / Excluir) ════════════════ */}
      {/* `--acima`: o seletor de Status, la dentro do formulario, abre este
          modal. Sem a camada ele nasce ATRAS do formulario que o abriu. */}
      {showActionModal && (
        <div className="ios-modal-overlay ios-modal-overlay--acima">
          <div className="ios-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 440 }}>
            <div className="ios-modal-header">
              <button className="ios-btn ios-btn-plain" onClick={() => setShowActionModal(false)}>Fechar</button>
              <h2>
                {actionType === 'inactivate' ? `Alterar Status - ${(actionItem?._novoStatus || 'SUSPENSO').toUpperCase()}`
                  : actionType === 'reactivate' ? 'Reativar Empresa'
                  : 'Excluir Empresa'}
              </h2>
              <div style={{ width: 44 }} />
            </div>
            <div className="ios-modal-body">
              <div style={{ marginBottom: 16, fontSize: 14, color: 'var(--color-text-secondary)' }}>
                {actionType === 'reactivate' ? (
                  <span>Deseja reativar <strong>"{actionItem?.empresa_nome}"</strong>?</span>
                ) : actionType === 'inactivate' ? (
                  <span>Alterar status de <strong>"{actionItem?.empresa_nome}"</strong> para <strong>{(actionItem?._novoStatus || 'suspenso').toUpperCase()}</strong>?</span>
                ) : (
                  <>
                    <span>Excluir permanentemente <strong>"{actionItem?.empresa_nome}"</strong>?</span>
                    <br /><span style={{ color: 'var(--color-red)', fontWeight: 600 }}>Esta ação não pode ser desfeita.</span>
                  </>
                )}
              </div>

              {(actionType === 'inactivate' || actionType === 'delete') && (
                <>
                  <div style={{ marginBottom: 12 }}>
                    <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-text-secondary)', display: 'block', marginBottom: 8 }}>Motivo *</label>
                    {MOTIVO_OPTIONS.map(opt => (
                      <label key={opt.value} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', cursor: 'pointer', fontSize: 14 }}>
                        <input type="radio" name="motivo_tipo_t" value={opt.value} checked={motivoTipo === opt.value} onChange={() => setMotivoTipo(opt.value)} />
                        {opt.label}
                      </label>
                    ))}
                  </div>
                  {motivoTipo === 'outros' && (
                    <div style={{ marginBottom: 12 }}>
                      <textarea value={motivoDetalhe} onChange={e => setMotivoDetalhe(up(e.target.value))} placeholder="Descreva o motivo..." rows={3}
                        style={{ width: '100%', borderRadius: 8, border: '1px solid var(--color-separator)', padding: 10, fontSize: 14, resize: 'vertical', textTransform: 'uppercase' }} />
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
                    {actionSaving ? '...' : `Confirmar ${(actionItem?._novoStatus || 'SUSPENSO').toUpperCase()}`}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {showModal && (
        <div className="ios-modal-overlay" onClick={() => setShowModal(false)}>
          <div className="ios-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 560 }}>
            <div className="ios-modal-header">
              <button className="ios-btn ios-btn-plain" onClick={() => setShowModal(false)}>Cancelar</button>
              <h2>{editing ? 'Editar Empresa' : 'Nova Empresa'}</h2>
              <button className="ios-btn ios-btn-plain" style={{ fontWeight: 600 }} onClick={handleSave} disabled={saving}>
                {saving ? '...' : 'Salvar'}
              </button>
            </div>
            <div className="ios-modal-body" ref={corpoDoModal}>
              {formError && (
                <div style={{
                  padding: '10px 14px', marginBottom: 16,
                  background: 'rgba(255,59,48,0.08)', borderRadius: 8,
                  fontSize: 14, color: 'var(--color-red)',
                }}>
                  {formError}
                </div>
              )}

              {/* Dados da Empresa */}
              <div className="ios-list-header">🏢 Dados da Empresa</div>
              <div className="ios-list">
                {[
                  { key: 'empresa_nome', label: 'Razão Social', required: true, upper: true },
                  { key: 'nome_fantasia', label: 'Nome Fantasia', upper: true },
                  { key: 'cnpj', label: 'CNPJ', required: true },
                  { key: 'email', label: 'Email', type: 'email', required: true },
                  { key: 'telefone', label: 'Telefone' },
                  // O CEP vem ANTES do resto do endereco de proposito: e ele
                  // que preenche os outros quatro.
                  { key: 'cep', label: 'CEP', placeholder: '00000-000' },
                  { key: 'endereco', label: 'Logradouro', upper: true, placeholder: 'Rua, Avenida...' },
                  // NUMERO E COMPLEMENTO FALTAVAM AQUI, e as colunas existem
                  // desde 21/08/2026 (o cadastro central da v6.3.0). Logradouro
                  // sem numero nao e endereco: e o que vai no preambulo do
                  // contrato que o cliente assina ({empresa_endereco}) e no
                  // prestador da nota fiscal. A tela mostrava CEP, Logradouro,
                  // Bairro, Cidade e UF — cinco dos oito campos do grupo
                  // `endereco` do catalogo — e por parecer completa ninguem
                  // procurava o que faltava. Achado em 12/09/2026 pelo dono,
                  // cadastrando empresa pela tela.
                  { key: 'numero', label: 'Número', upper: true, placeholder: 'S/N' },
                  { key: 'complemento', label: 'Complemento', upper: true, placeholder: 'Sala, andar...' },
                  { key: 'bairro', label: 'Bairro', upper: true },
                  { key: 'cidade', label: 'Cidade', upper: true },
                  { key: 'estado', label: 'UF', upper: true },
                  { key: 'site', label: 'Site da Empresa', type: 'url', placeholder: 'https://www.empresa.com.br' },
                  { key: 'dns_rastor', label: 'DNS para o Rastor', placeholder: 'rastor.empresa.com.br' },
                ].map(field => (
                  <CampoDaEmpresa
                    key={field.key}
                    field={field}
                    valor={formData[field.key]}
                    definido={formData[`${field.key}_definido`]}
                    aoMudar={v => (field.key === 'cep' ? aoMudarCep(v) : handleField(field.key, v))}
                    sufixo={field.key === 'cep' && buscandoCep
                      ? <div className="ios-spinner" style={{ width: 18, height: 18 }} />
                      : null}
                  />
                ))}
              </div>

              {/* Modo de Operação */}
              <div className="ios-list-header" style={{ marginTop: 16 }}>⚙️ Modo de Operação</div>
              <div className="ios-list">
                <div className="ios-form-row">
                  <label>Modo</label>
                  <select
                    value={formData.modo_operacao || 'manual'}
                    onChange={e => handleField('modo_operacao', e.target.value)}
                  >
                    <option value="manual">Manual - Cadastros manuais</option>
                    <option value="api">API - Sincronizar com plataforma</option>
                  </select>
                </div>
              </div>

              {/* Info sobre o modo */}
              <div style={{
                padding: '10px 14px', margin: '8px 0 0', borderRadius: 8,
                background: formData.modo_operacao === 'api' ? 'rgba(0,122,255,0.06)' : 'rgba(52,199,89,0.06)',
                fontSize: 13, color: 'var(--color-text-secondary)',
              }}>
                {formData.modo_operacao === 'api'
                  ? 'Dados serão sincronizados automaticamente da plataforma de rastreamento (TrackMax/Traccar). Veículos, clientes e posições são atualizados via API.'
                  : 'Todos os dados (veículos, clientes, dispositivos) serão cadastrados manualmente pelo usuário dentro do sistema.'}
              </div>

              {/* Campos API (somente modo api) */}
              {formData.modo_operacao === 'api' && (
                <>
                  <div className="ios-list-header" style={{ marginTop: 16 }}>🔌 Conexão com Plataforma</div>
                  <div className="ios-list">
                    <div className="ios-form-row">
                      <label>Plataforma</label>
                      <select
                        value={formData.api_plataforma || ''}
                        onChange={e => handleField('api_plataforma', e.target.value)}
                      >
                        <option value="">Selecione...</option>
                        <option value="trackmax">TrackMax</option>
                        <option value="traccar_v5">Traccar v5</option>
                        <option value="traccar_v6">Traccar v6</option>
                      </select>
                    </div>
                    <div className="ios-form-row">
                      <label>URL do Servidor</label>
                      <input
                        type="url"
                        placeholder="http://sistema.trackmax.com.br"
                        value={formData.api_url || ''}
                        onChange={e => handleField('api_url', e.target.value)}
                      />
                    </div>
                    <div className="ios-form-row">
                      <label>Porta</label>
                      <input
                        type="text"
                        placeholder="8082 (deixe vazio para padrão)"
                        value={formData.api_porta || ''}
                        onChange={e => handleField('api_porta', e.target.value)}
                      />
                    </div>
                    <div className="ios-form-row">
                      <label>Email</label>
                      <input
                        type="email"
                        placeholder="admin@plataforma.com"
                        value={formData.api_email || ''}
                        onChange={e => handleField('api_email', e.target.value)}
                      />
                    </div>
                    <div className="ios-form-row">
                      <label>Senha</label>
                      <input
                        type="password"
                        // A senha nunca volta do servidor. Campo vazio ao abrir
                        // significa "manter a que esta gravada"; digitar troca.
                        placeholder={formData.api_senha_definido ? 'Gravada — digite para trocar' : 'Senha da plataforma'}
                        value={formData.api_senha || ''}
                        onChange={e => handleField('api_senha', e.target.value)}
                      />
                    </div>
                    {formData.api_plataforma === 'traccar_v6' && (
                      <div className="ios-form-row">
                        <label>Token API</label>
                        <input
                          type="text"
                          placeholder="Token alternativo (opcional)"
                          value={formData.api_token || ''}
                          onChange={e => handleField('api_token', e.target.value)}
                        />
                      </div>
                    )}
                  </div>

                  {/* Botão testar conexão */}
                  <div style={{ marginTop: 12, display: 'flex', gap: 8, alignItems: 'center' }}>
                    <button
                      className="ios-btn ios-btn-secondary"
                      onClick={handleTestApi}
                      disabled={testingApi}
                      type="button"
                    >
                      {testingApi ? 'Testando...' : 'Testar Conexão'}
                    </button>
                    {apiTestResult && (
                      <span style={{
                        fontSize: 13, fontWeight: 500,
                        color: apiTestResult.connected ? 'var(--color-green)' : 'var(--color-red)',
                      }}>
                        {apiTestResult.connected ? 'Conectado!' : 'Falhou'} - {apiTestResult.message}
                      </span>
                    )}
                  </div>
                </>
              )}

              {/* Plano da Plataforma */}
              <div className="ios-list-header" style={{ marginTop: 16 }}>📋 Plano da Plataforma</div>
              <div className="ios-list">
                <div className="ios-form-row">
                  <label>Plano</label>
                  <select
                    value={formData.platform_plan_id || ''}
                    onChange={e => handleField('platform_plan_id', e.target.value || null)}
                  >
                    <option value="">Selecione um plano...</option>
                    <optgroup label="TrackMax">
                      {plans.filter(p => p.plataforma === 'trackmax' && p.status === 'ativo').map(p => (
                        <option key={p.id} value={p.id}>
                          {p.nome} - {p.sob_consulta
                            ? 'sob consulta'
                            : `R$ ${parseFloat(p.valor).toFixed(2)}/mês`} ({p.max_veiculos} veículos)
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Traccar">
                      {plans.filter(p => p.plataforma === 'traccar' && p.status === 'ativo').map(p => (
                        <option key={p.id} value={p.id}>
                          {p.nome} - {p.sob_consulta
                            ? 'sob consulta'
                            : `R$ ${parseFloat(p.valor).toFixed(2)}/mês`} ({p.max_veiculos} veículos)
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </div>
                {formData.platform_plan_id && (() => {
                  const sel = plans.find(p => String(p.id) === String(formData.platform_plan_id))
                  if (!sel) return null
                  return (
                    <div style={{ padding: '10px 14px', fontSize: 13, color: 'var(--color-text-secondary)', borderTop: '1px solid var(--color-separator)' }}>
                      {sel.plataforma.toUpperCase()} | Até {sel.max_veiculos} veículos | R$ {parseFloat(sel.valor_por_veiculo).toFixed(2)}/veículo
                    </div>
                  )
                })()}
              </div>


              {/*
                FATURAMENTO DA PLATAFORMA — o combinado que só existia no papel.

                A ficha do contratante pede "dia de faturamento" e "precisa de
                nota fiscal", e até 28/09/2026 não havia onde guardar: o
                cadastro sabia QUEM é a empresa e QUANTO ela paga, nunca QUANDO
                a fatura sai. A ficha da DRIVE RASTREAMENTO chegou com os dois
                preenchidos e eles ficaram de fora do sistema.

                Fica aqui, e não no Cadastro da Empresa (`empresa.catalogo.ts`),
                porque é o combinado da PLATAFORMA com a empresa: no outro lugar
                a própria empresa mudaria o dia em que ela é cobrada.

                E NÃO é o `dia_vencimento_padrao` de Configurações › Cobrança,
                que é o dia em que a EMPRESA cobra os CLIENTES dela. Mesma
                palavra, pontas opostas do negócio.
              */}
              <div className="ios-list-header" style={{ marginTop: 16 }}>💰 Faturamento da Plataforma</div>
              <div className="ios-list">
                <div className="ios-form-row">
                  <label>Dia do faturamento</label>
                  <select
                    value={formData.faturamento_dia ?? ''}
                    onChange={e => handleField('faturamento_dia', e.target.value || null)}
                  >
                    <option value="">Não informado</option>
                    {Array.from({ length: 31 }, (_, i) => i + 1).map(d => (
                      <option key={d} value={d}>Dia {d}</option>
                    ))}
                  </select>
                </div>
                <div className="ios-form-row">
                  <label>Emitir nota fiscal</label>
                  <select
                    value={formData.faturamento_emite_nota ?? ''}
                    onChange={e => handleField('faturamento_emite_nota', e.target.value || null)}
                  >
                    <option value="">Não informado</option>
                    <option value="1">Sim</option>
                    <option value="0">Não</option>
                  </select>
                </div>
              </div>
              <div style={{
                padding: '10px 14px', margin: '8px 0 0', borderRadius: 8,
                background: 'rgba(142,142,147,0.08)',
                fontSize: 13, color: 'var(--color-text-secondary)',
              }}>
                Quando o RASTOR fatura <strong>esta empresa</strong>, e se a fatura sai com nota.
                Não confunda com o dia de vencimento que a empresa usa para cobrar os clientes
                dela (Configurações &rsaquo; Cobrança). Hoje nada é emitido automaticamente a
                partir daqui: o campo registra o contrato para quem fatura à mão.
              </div>

              {/*
                MODULOS E SERVICOS ADICIONAIS, NO CADASTRO.

                Ate 14/09/2026 esta secao era um AVISO dizendo onde contratar
                depois. O dono recusou duas vezes: quem cadastra a empresa
                vendeu o pacote inteiro na mesma conversa, e mandar voltar
                noutra tela e o mesmo que nao ter — o que nao se lembra nao e
                cobrado.

                A empresa ainda nao existe quando isto e preenchido, e a
                assinatura precisa do `tenant_id`. Por isso a escolha VIAJA no
                corpo do cadastro (`modulos`) e as linhas nascem na MESMA
                transacao do `tenants.create`: ou a empresa nasce inteira, ou
                nao nasce.

                Na EDICAO a secao nao aparece: ali vale a aba "Plano e módulos"
                (`AssinaturasDaEmpresa`), que faz mais do que contratar — mostra
                o uso do mes, permite encerrar e negociar valor. Duas telas
                escrevendo a mesma coisa divergiriam no primeiro ajuste.
              */}
              {!editing && (
                <>
                  <div className="ios-list-header" style={{ marginTop: 16 }}>🧩 Módulos e serviços adicionais</div>
                  <div className="ios-list">
                    {carregandoModulos ? (
                      <div style={{ padding: '14px', fontSize: 13, color: 'var(--color-text-secondary)' }}>
                        Carregando a tabela de preços...
                      </div>
                    ) : modulosDisponiveis.length === 0 ? (
                      <div style={{ padding: '14px', fontSize: 13, color: 'var(--color-text-secondary)' }}>
                        Não foi possível carregar os módulos. A empresa pode ser cadastrada assim mesmo —
                        eles são contratados depois em <strong>Empresas › botão C › “Plano e módulos”</strong>.
                      </div>
                    ) : modulosDisponiveis.map(m => (
                      <div key={m.chave} className="ios-form-row">
                        <label>{m.icone ? `${m.icone} ` : ''}{m.nome}</label>
                        <select
                          value={modulosEscolhidos[m.chave] ?? ''}
                          onChange={e => escolherModulo(m.chave, e.target.value)}
                        >
                          <option value="">Não contratar</option>
                          {m.pacotes.map(p => (
                            <option key={p.id} value={String(p.id)}>
                              {p.nome} — {p.valor_mensal > 0
                                ? `R$ ${p.valor_mensal.toFixed(2)}/mês`
                                : p.valor_avulso != null
                                  ? `R$ ${p.valor_avulso.toFixed(2)} por ${m.unidade}`
                                  : 'sem mensalidade'}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                    {/*
                      O TOTAL EXISTE PORQUE ESCOLHER SEM VER O DINHEIRO E
                      DECIDIR NO ESCURO — o mesmo motivo do modal de preco por
                      placa (v6.8.29). Ele soma so a MENSALIDADE: pacote avulso
                      cobra por uso, e um numero que fingisse prever isso
                      mentiria.
                    */}
                    {totalDosModulos > 0 && (
                      <div style={{
                        padding: '10px 14px', fontSize: 13, fontWeight: 600,
                        borderTop: '1px solid var(--color-separator)',
                        display: 'flex', justifyContent: 'space-between',
                      }}>
                        <span>Total mensal dos módulos</span>
                        <span>R$ {totalDosModulos.toFixed(2)}</span>
                      </div>
                    )}
                  </div>
                  <div style={{ padding: '8px 14px', fontSize: 12, lineHeight: 1.5, color: 'var(--color-text-secondary)' }}>
                    O plano acima cobre só a plataforma de rastreamento. Depois de criada, a empresa
                    tem estes módulos em <strong>Empresas › botão C › “Plano e módulos”</strong>,
                    onde também aparece o uso do mês.
                  </div>
                </>
              )}

              {/* Integrações */}
              {editing && (
                <>
                  <div className="ios-list-header" style={{ marginTop: 16 }}>💬 Integrações - WhatsApp</div>
                  <div className="ios-list">
                    {[
                      { key: 'integ_whatsapp_url', label: 'URL da API', placeholder: 'https://api.evolution.com' },
                      { key: 'integ_whatsapp_token', label: 'Token/API Key' , segredo: true },
                      { key: 'integ_whatsapp_session', label: 'Session ID' },
                    ].map(field => (
                      <CampoDaEmpresa
                        key={field.key}
                        field={field}
                        valor={formData[field.key]}
                        definido={formData[`${field.key}_definido`]}
                        aoMudar={v => handleField(field.key, v)}
                      />
                    ))}
                  </div>

                  <div className="ios-list-header" style={{ marginTop: 16 }}>💳 Integrações - Pagamento</div>
                  {/*
                    A lista de gateways NÃO mora mais aqui. Ela era escrita à mão
                    com três opções — Asaas, MercadoPago e PayTrackMax — contra os
                    cinco do registro, e `paytrackmax` não existe em nenhum deles:
                    escolhê-lo devolvia "Gateway não existe no RASTOR", sobre uma
                    opção que esta tela ofereceu. Agora vem do backend, e a
                    credencial é gravada onde o adaptador a lê.
                  */}
                  <GatewayDeCobranca
                    base={editing ? `/admin/tenants/${editing.id}/gateway` : null}
                    urlTeste={editing ? `/admin/tenants/${editing.id}/gateway/testar` : null}
                    catalogo="/admin/gateways"
                    titulo="Gateway de cobrança da empresa"
                  />

                  <div className="ios-list-header" style={{ marginTop: 16 }}>✉️ Integrações - Servidor de E-mail (SMTP)</div>
                  <div className="ios-list">
                    {[
                      { key: 'integ_smtp_host', label: 'Host SMTP', placeholder: 'smtp.gmail.com' },
                      { key: 'integ_smtp_porta', label: 'Porta', placeholder: '587' },
                      { key: 'integ_smtp_usuario', label: 'Usuário/E-mail', placeholder: 'noreply@empresa.com.br' },
                      { key: 'integ_smtp_senha', label: 'Senha', segredo: true },
                      { key: 'integ_smtp_criptografia', label: 'Criptografia', type: 'select', options: [
                        { value: '', label: 'Nenhuma' },
                        { value: 'tls', label: 'TLS' },
                        { value: 'ssl', label: 'SSL' },
                      ]},
                      { key: 'integ_smtp_remetente', label: 'Nome Remetente', placeholder: 'Empresa Rastreamento' },
                    ].map(field => (
                      <CampoDaEmpresa
                        key={field.key}
                        field={field}
                        valor={formData[field.key]}
                        definido={formData[`${field.key}_definido`]}
                        aoMudar={v => handleField(field.key, v)}
                      />
                    ))}
                  </div>

                  <div className="ios-list-header" style={{ marginTop: 16 }}>📱 Integrações - Servidor de SMS</div>
                  <div className="ios-list">
                    {[
                      { key: 'integ_sms_provedor', label: 'Provedor', type: 'select', options: [
                        { value: '', label: 'Nenhum' },
                        { value: 'twilio', label: 'Twilio' },
                        { value: 'zenvia', label: 'Zenvia' },
                        { value: 'totalvoice', label: 'TotalVoice' },
                        { value: 'infobip', label: 'Infobip' },
                        { value: 'outro', label: 'Outro' },
                      ]},
                      { key: 'integ_sms_url', label: 'URL da API', placeholder: 'https://api.provedor.com' },
                      { key: 'integ_sms_token', label: 'Token/API Key' , segredo: true },
                      { key: 'integ_sms_remetente', label: 'Remetente/Número', placeholder: '+5511999999999' },
                    ].map(field => (
                      <CampoDaEmpresa
                        key={field.key}
                        field={field}
                        valor={formData[field.key]}
                        definido={formData[`${field.key}_definido`]}
                        aoMudar={v => handleField(field.key, v)}
                      />
                    ))}
                  </div>

                  <div className="ios-list-header" style={{ marginTop: 16 }}>🔐 Portal do Cliente (API App Rastreamento)</div>
                  <div className="ios-list">
                    <div className="ios-form-row">
                      <label>Token da API</label>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flex: 1 }}>
                        <input
                          type="text"
                          placeholder="Clique em Gerar Token"
                          value={formData.portal_api_token || ''}
                          readOnly
                          style={{ flex: 1, background: 'var(--color-bg-secondary)', fontFamily: 'monospace', fontSize: 12 }}
                        />
                        <button
                          type="button"
                          className="ios-btn ios-btn-secondary ios-btn-sm"
                          disabled={generatingToken}
                          onClick={async () => {
                            if (formData.portal_api_token && !confirm('Isso irá substituir o token atual. Continuar?')) return
                            setGeneratingToken(true)
                            try {
                              const { data } = await api.post(`/admin/tenants/${editing.id}/generate-portal-token`)
                              if (data.success) {
                                handleField('portal_api_token', data.data.portal_api_token)
                              }
                            } catch (err) {
                              // Gerar token e acao unica e nao repetivel: se
                              // falhar em silencio, o usuario acha que gerou.
                              console.warn('falha ao gerar o token do portal', err)
                              alert('Não foi possível gerar o token. Tente de novo.')
                            }
                            setGeneratingToken(false)
                          }}
                        >
                          {generatingToken ? '...' : formData.portal_api_token ? 'Regerar' : 'Gerar Token'}
                        </button>
                      </div>
                    </div>
                  </div>
                  <div style={{
                    padding: '10px 14px', margin: '8px 0 0', borderRadius: 8,
                    background: 'rgba(0,122,255,0.06)', fontSize: 12, color: 'var(--color-text-secondary)',
                  }}>
                    Este token permite que o app de rastreamento acesse faturas, cobranças, links de pagamento,
                    segunda via e histórico de pagamentos dos clientes desta empresa.
                    <br />
                    <strong>Headers:</strong> X-Tenant-Token: [token] | X-Client-Doc: [CPF/CNPJ do cliente]
                  </div>
                </>
              )}

              {/* Acesso do admin (somente ao editar).
                  A senha atual e hash irreversivel: nao ha "ver senha", so
                  redefinir. Mostra os usuarios da empresa e permite gravar uma
                  senha nova para qualquer um deles. */}
              {editing && (
                <>
                  <div className="ios-list-header" style={{ marginTop: 16 }}>🔑 Acesso dos usuários</div>
                  <div className="ios-list">
                    {usuariosDaEmpresa.length === 0 && (
                      <div style={{ padding: '12px 14px', fontSize: 13, color: 'var(--color-text-secondary)' }}>
                        Nenhum usuário cadastrado nesta empresa.
                      </div>
                    )}
                    {usuariosDaEmpresa.map(u => (
                      <div key={u.id} style={{ padding: '10px 14px', borderTop: '1px solid var(--color-separator)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: 14, fontWeight: 600, overflowWrap: 'anywhere' }}>{u.email}</div>
                            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                              {u.nome} · {String(u.perfil || '').toUpperCase()}
                              {u.status && u.status !== 'ativo' ? ` · ${u.status}` : ''}
                            </div>
                          </div>
                          {resetParaUsuario !== u.id && (
                            <button
                              type="button"
                              className="ios-btn ios-btn-plain"
                              style={{ fontWeight: 600, whiteSpace: 'nowrap' }}
                              onClick={() => abrirResetDeSenha(u.id)}
                            >
                              Redefinir senha
                            </button>
                          )}
                        </div>
                        {resetParaUsuario === u.id && (
                          <div style={{ marginTop: 10, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                            <input
                              type="text"
                              autoComplete="new-password"
                              placeholder={`Nova senha${DICA_DE_SENHA}`}
                              value={novaSenha}
                              onChange={e => setNovaSenha(e.target.value)}
                              style={{ flex: '1 1 220px', minWidth: 0 }}
                            />
                            <button
                              type="button"
                              className="ios-btn ios-btn-primary"
                              disabled={resetSalvando || !novaSenha}
                              onClick={() => redefinirSenha(u.id)}
                            >
                              {resetSalvando ? 'Salvando...' : 'Salvar senha'}
                            </button>
                            <button
                              type="button"
                              className="ios-btn ios-btn-plain"
                              onClick={() => { setResetParaUsuario(null); setNovaSenha(''); setResetAviso(null) }}
                            >
                              Cancelar
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                    {resetAviso && (
                      <div style={{
                        padding: '10px 14px', fontSize: 13, fontWeight: 500,
                        borderTop: '1px solid var(--color-separator)',
                        color: resetAviso.ok ? 'var(--color-green)' : 'var(--color-red)',
                      }}>
                        {resetAviso.texto}
                      </div>
                    )}
                  </div>

                  <div className="ios-list-header" style={{ marginTop: 16 }}>🚦 Status</div>
                  <div className="ios-list">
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
                        <option value="ativo">ATIVO</option>
                        <option value="inativo">INATIVO</option>
                        <option value="suspenso">SUSPENSO</option>
                        <option value="cancelado">CANCELADO</option>
                      </select>
                    </div>
                  </div>

                  {editing.status && editing.status !== 'ativo' && (
                    <div style={{ marginTop: 16 }}>
                      <button
                        className="ios-btn"
                        style={{ width: '100%',
                          background: 'rgba(52,199,89,0.1)', color: 'var(--color-green)',
                          border: '1px solid rgba(52,199,89,0.3)', borderRadius: 10, fontWeight: 600 }}
                        onClick={() => openAction('reactivate', editing)}
                        type="button"
                      >
                        Reativar Empresa
                      </button>
                    </div>
                  )}
                </>
              )}

              {/* Admin (somente ao criar) */}
              {!editing && (
                <>
                  <div className="ios-list-header" style={{ marginTop: 16 }}>👤 Admin da Empresa</div>
                  <div className="ios-list">
                    <div className="ios-form-row">
                      <label>Nome</label>
                      <input
                        type="text" placeholder="Nome do admin"
                        value={formData.admin_nome || ''}
                        onChange={e => handleField('admin_nome', up(e.target.value))}
                        required
                        style={{ textTransform: 'uppercase' }}
                      />
                    </div>
                    <div className="ios-form-row">
                      <label>Email</label>
                      <input
                        type="email" placeholder="email@empresa.com"
                        value={formData.admin_email || ''}
                        onChange={e => handleField('admin_email', e.target.value)}
                        required
                      />
                    </div>
                    <div className="ios-form-row">
                      <label>Senha</label>
                      <input
                        type="password" placeholder={`Senha de acesso${DICA_DE_SENHA}`}
                        value={formData.admin_senha || ''}
                        onChange={e => handleField('admin_senha', e.target.value)}
                        required
                      />
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {cadastroDe && (
        <div
          className="ios-modal-overlay"
          onClick={(e) => { if (e.target === e.currentTarget) setCadastroDe(null) }}
          style={{
            // `display: block` sobrescrevendo o `flex` da classe, de proposito.
            //
            // `.ios-modal-overlay` alinha o filho pelo eixo (flex-end no
            // celular, centro no desktop). Alinhamento de flex com filho MAIS
            // ALTO que o contedor empurra o excedente para FORA nos dois lados,
            // e a parte que sai por cima nao e alcancavel por rolagem — o
            // scrollTop ja esta em 0. O cabecalho do cadastro ficava cortado e
            // nao havia como chegar nele.
            //
            // Como bloco, o overlay rola normalmente e o `margin: 0 auto` do
            // filho centraliza na horizontal.
            display: 'block',
            position: 'fixed', inset: 0, zIndex: 1000, overflowY: 'auto',
            background: 'rgba(0,0,0,0.45)', backdropFilter: 'blur(4px)',
            padding: '24px 16px',
          }}
        >
          <div style={{ maxWidth: 1040, margin: '0 auto' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', gap: 8 }}>
                {[
                  { chave: 'cadastro', rotulo: 'Cadastro e parâmetros' },
                  { chave: 'assinaturas', rotulo: 'Plano e módulos' },
                ].map((t) => (
                  <button className="ios-btn"
                    key={t.chave}
                    type="button"
                    onClick={() => setPainelDaEmpresa(t.chave)}
                    style={{ borderRadius: 999, cursor: 'pointer', fontWeight: 600,
                      border: '1px solid ' + (painelDaEmpresa === t.chave ? 'var(--color-blue)' : 'rgba(255,255,255,0.35)'),
                      background: painelDaEmpresa === t.chave ? 'var(--color-blue)' : 'rgba(255,255,255,0.9)',
                      color: painelDaEmpresa === t.chave ? '#fff' : 'var(--color-text-primary)' }}
                  >{t.rotulo}</button>
                ))}
              </div>
              <button
                type="button"
                className="ios-btn ios-btn-secondary"
                onClick={() => setCadastroDe(null)}
              >Fechar</button>
            </div>
            {painelDaEmpresa === 'assinaturas' ? (
              <AssinaturasDaEmpresa
                tenantId={cadastroDe.id}
                empresaNome={cadastroDe.nome_fantasia || cadastroDe.empresa_nome}
              />
            ) : (
              <CadastroEmpresa
                tenantId={cadastroDe.id}
                titulo={`Cadastro · ${cadastroDe.empresa_nome}`}
              />
            )}
          </div>
        </div>
      )}
    </div>
  )
}
