/**
 * Ordens de Serviço.
 *
 * A tela anterior tinha 33 linhas e era um `CrudPage` genérico: pedia ao
 * operador digitar **ID Cliente**, **ID Veículo** e **ID Instalador** como
 * números crus. Era a única tela do sistema que ainda fazia isso — e ninguém
 * decora o id do cliente.
 *
 * Debaixo dela a API já servia itens, check-list, fotos, assinatura e
 * conclusão, e nada disso tinha por onde ser alcançado.
 *
 * ─── Quem decide se a OS pode ser concluída ───────────────────────────
 *
 * O servidor, com as regras da empresa (`exigir_checklist`, `minimo_fotos`,
 * `exigir_assinatura_cliente`). A tela pergunta e mostra o que falta; ela não
 * repete a regra por conta própria, senão haveria duas versões da mesma
 * exigência e uma delas ficaria para trás.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import api, { carregarTodos } from '../services/api'
import PageHeader from '../components/PageHeader'
import OrdemDeServicoCampo, { ImagemDaApi } from '../components/OrdemDeServicoCampo'
import VisorDeImagem from '../components/VisorDeImagem'
import ConversaDaOrdem from '../components/ConversaDaOrdem'
import { corDaOperadora } from '../utils/corDaOperadora'
import MapaDoEndereco from '../components/MapaDoEndereco'
import SeletorComBusca from '../components/SeletorComBusca'
import { Toast } from '../utils/ui'
import { caixaDoPainel, paraCampoDeData } from '../utils/formatting'
import { useAuth } from '../contexts/AuthContext'
import { dataBr } from '../utils/formatting'
import { rotuloDoTipo } from '../utils/tipoDoVeiculo'
import IconeDoVeiculo from '../components/IconeDoVeiculo'

/**
 * Reserva usada só enquanto `GET /service-orders/tipos` não respondeu.
 *
 * A lista de verdade vem da API, do mesmo catálogo que o `z.enum` da rota usa.
 * Até 27/08/2026 esta cópia era independente — e foi assim que `migracao`
 * conseguiu faltar aqui E no enum ao mesmo tempo, sem nada reclamar: o
 * operador não tinha a opção, escolhia "manutenção", e a placa não ativava.
 *
 * A reserva existe para o `select` não nascer vazio numa rede ruim; ela não
 * tem `efeito` de propósito, para nunca parecer autoridade sobre cobrança.
 */
const TIPOS_RESERVA = [
  { chave: 'instalacao', rotulo: 'Instalação' },
  { chave: 'manutencao', rotulo: 'Manutenção' },
]

const STATUS = [
  { valor: '', rotulo: 'Todas' },
  { valor: 'aberta', rotulo: 'Abertas' },
  { valor: 'agendada', rotulo: 'Agendadas' },
  { valor: 'em_andamento', rotulo: 'Em andamento' },
  { valor: 'aguardando_peca', rotulo: 'Aguardando peça' },
  { valor: 'concluida', rotulo: 'Concluídas' },
  { valor: 'cancelada', rotulo: 'Canceladas' },
]

/** Os dois desfechos — mesmo vocabulario do `STATUS_ENCERRADOS` do backend.
 *  Ordem nestes estados nao aceita edicao nem check-list; so leitura. */
const ENCERRADAS = ['concluida', 'cancelada']

const COR_DO_STATUS = {
  aberta: 'ios-badge-blue',
  agendada: 'ios-badge-purple',
  em_andamento: 'ios-badge-orange',
  aguardando_peca: 'ios-badge-orange',
  concluida: 'ios-badge-green',
  cancelada: 'ios-badge-gray',
}

/** Cor (hex) da borda esquerda do cartao, por status — o mesmo vocabulario do
 *  badge acima, em cor CSS para a moldura do card. */
const HEX_DO_STATUS = {
  aberta: '#007AFF',
  agendada: '#AF52DE',
  em_andamento: '#FF9500',
  aguardando_peca: '#FF9500',
  concluida: '#34C759',
  cancelada: '#8E8E93',
}

const dinheiro = (v) =>
  v == null ? '—' : `R$ ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`

// `dataBr` vive em utils/formatting: quatro telas mantinham a mesma copia, e
// as que NAO mantinham mostravam a data um dia antes.

const rotuloDeTipo = (tipos, t) => tipos.find((x) => x.chave === t)?.rotulo ?? (t ?? '—')

/** O teto de `endereco` na ordem — `service-orders.controller.ts` (`max(255)`). */
const TETO_DO_ENDERECO = 255

/**
 * O ENDERECO QUE O CLIENTE JA CADASTROU, numa linha so.
 *
 * Pedido do dono em 09/10/2026, com o print de "Nova ordem de servico" aberto
 * no seletor de ponto: "conseguir pegar o endereco que o cliente selecionado
 * cadastrou". O atendimento NO CLIENTE e a maioria das ordens — o detalhe da
 * OS ja o trata como o caso normal (ver `OndeIr`) — e, ate aqui, o endereco
 * tinha de ser redigitado a mao numa tela que ja o conhecia: `clientes` chega
 * inteiro no seletor, com logradouro, bairro, cidade, UF e CEP.
 *
 * Redigitar nao custa so trabalho. O MAPA do atendimento sai do TEXTO gravado
 * na ordem (`modules/service-orders/mapa-do-atendimento.ts`), entao uma letra
 * trocada tira o pino do tecnico — e sem pino sobra o endereco escrito, que e
 * o que este campo ja era.
 *
 * ─── A forma nao e enfeite: e dela que sai a coordenada ───────────────
 *
 *   LOGRADOURO, NUMERO - COMPLEMENTO - BAIRRO - CIDADE/UF - CEP
 *
 * Duas regras do servidor dependem exatamente disso:
 *
 * 1. `semComplemento` corta no PRIMEIRO ` - ` antes de consultar o Nominatim,
 *    entao o que vai na pergunta e "RUA X, 123" — medido em 08/10/2026, e a
 *    forma que acha; com bairro junto, nao acha.
 * 2. `cidadeNoEndereco` so reconhece a cidade na forma `CIDADE/UF`, conferida
 *    contra as 27 UFs. Escrita assim, ela VENCE a cidade do cadastro — que e
 *    o certo quando o servico e feito noutro municipio, e foi o defeito da
 *    OS-000022 da empresa 65 (cliente em Sao Paulo, instalacao em Taubate).
 *
 * Caixa alta e sem acento como o resto do painel: o endereco sai impresso na
 * ordem que o tecnico leva a campo, ao lado do nome do cliente e da placa.
 */
function enderecoDoCadastro(cliente) {
  if (!cliente) return ''
  const pedacos = [
    [cliente.endereco, cliente.numero_endereco].filter(Boolean).join(', '),
    cliente.complemento,
    cliente.bairro,
    [cliente.cidade, cliente.estado].filter(Boolean).join('/'),
    cliente.cep,
  ].map((p) => caixaDoPainel(String(p ?? '')).trim()).filter(Boolean)

  // Monta ate onde couber, em vez de montar tudo e cortar no fim. O campo
  // aceita 255 caracteres e um texto maior volta 422 "Dados invalidos" sem
  // dizer qual campo passou do tamanho — e cortar no 255 cru partiria o CEP ao
  // meio, que e dado errado com cara de dado certo. As partes estao em ordem
  // de importancia, entao o que fica de fora e sempre o menos util.
  let texto = ''
  for (const p of pedacos) {
    const tentativa = texto ? `${texto} - ${p}` : p
    if (tentativa.length > TETO_DO_ENDERECO) break
    texto = tentativa
  }
  return texto
}

/** Onde o servico acontece — e o que o formulario pergunta por causa disso. */
const NO_PONTO = 'ponto'
const NO_CLIENTE = 'cliente'

/**
 * O que dizer depois de concluir.
 *
 * A conclusão de uma OS de instalação faz DUAS coisas silenciosas e caras: grava
 * a data de ativação (de onde saem a primeira fatura e a vigência do contrato) e
 * lança a comissão do vendedor. As duas podem não acontecer por motivos
 * legítimos — placa sem plano, ordem sem vendedor, montagem que ninguém fez.
 *
 * O backend já devolvia o desfecho da ativação desde a v6.8.14, com o comentário
 * "volta na resposta para a tela poder DIZER o que aconteceu" — e nenhuma tela
 * lia. Quem concluía via só "Ordem concluída" e descobriria a placa sem data no
 * fechamento do mês, que é tarde para corrigir de graça.
 */
const DESFECHO_DA_ATIVACAO = {
  ativada: 'Ordem concluída e placa ativada.',
  ativacao_herdada: 'Ordem concluída. A placa mantém a data de ativação original.',
  ja_ativada: 'Ordem concluída. A placa já estava ativa.',
  nao_ativa: 'Ordem concluída. Este tipo de serviço não ativa a placa.',
  sem_montagem: 'Ordem concluída, mas a placa NÃO foi ativada: não há conjunto montado.',
  os_sem_veiculo: 'Ordem concluída, mas a placa NÃO foi ativada: a ordem não tem veículo.',
  sem_ativacao_anterior: 'Ordem concluída, mas a placa NÃO foi ativada: é uma troca numa placa que nunca foi ativada.',
  ativacao_falha: 'Ordem concluída, mas a ativação da placa falhou. Confira a placa.',
}

const DESFECHO_DA_COMISSAO = {
  sem_vendedor_na_os: 'Sem comissão: a ordem não tem vendedor.',
  sem_preco_na_placa: 'Sem comissão: a placa não tem plano, então não há valor sobre o que comissionar.',
  vendedor_inativo: 'Sem comissão: o vendedor da ordem não está ativo.',
  percentual_zero: 'Sem comissão: o vendedor tem 0%.',
  comissao_falha: 'A comissão do vendedor não pôde ser lançada. Confira em Vendedores.',
}

function desfechoDaConclusao(ativacao) {
  if (!ativacao) return 'Ordem concluída.'
  const base = DESFECHO_DA_ATIVACAO[ativacao.status] ?? 'Ordem concluída.'
  const c = ativacao.comissao
  if (c?.status === 'comissionada' && c.valor != null) {
    return `${base} Comissão de R$ ${Number(c.valor).toFixed(2)} lançada.`
  }
  const aviso = DESFECHO_DA_COMISSAO[c?.status]
  return aviso ? `${base} ${aviso}` : base
}

/** Duracao do aviso: a rotina, e a do desfecho da conclusao. Ver `avisar`. */
const SEGUNDOS_NORMAL = 3200
const SEGUNDOS_DESFECHO = 12000

const FORM_VAZIO = {
  tipo_servico: 'instalacao',
  client_id: '',
  vehicle_id: '',
  installer_id: '',
  installation_point_id: '',
  // ONDE O SERVICO E FEITO — a pergunta que o formulario nao fazia.
  //
  // Nao existe no banco: a ordem ja diz isso pelo que ela TEM. Com ponto, o
  // carro vai ate a oficina; sem ponto e com endereco, o tecnico vai ate o
  // cliente. `OndeIr`, no detalhe, le exatamente assim desde 07/10/2026.
  //
  // So que o formulario deixava isso implicito: dois campos soltos, e a regra
  // ("deixe em branco quando for no cliente") escrita numa linha de ajuda
  // embaixo do seletor. Quem nao lia a linha escolhia um ponto por achar que
  // era obrigatorio — e a ordem passava a dizer que o carro ia para a oficina.
  // Nasce em `ponto` para a tela abrir como sempre abriu.
  local_do_atendimento: NO_PONTO,
  seller_id: '',
  endereco: '',
  valor: '',
  data_agendada: '',
  // A hora do atendimento nao tinha campo em tela nenhuma ate 05/10/2026 — a
  // coluna existia e so `/agenda/reorder` a escrevia, com 08:00 + indice.
  hora_agendada: '',
  descricao_problema: '',
  observacoes: '',
}

export default function ServiceOrders() {
  // Reabrir ordem encerrada e so do admin (a API tambem recusa os outros).
  const { user } = useAuth()
  /**
   * O tecnico so EXECUTA a ordem: criar e editar sao da gestao, e a API recusa
   * os campos que o formulario sempre manda (cliente, instalador, valor). Com
   * os botoes a mostra, "Editar" abria vazio e terminava em "Perfil sem
   * permissao para alterar: valor, seller_id..." — e a tela avisava "Nao foi
   * possivel carregar os cadastros dos seletores" toda vez que abria.
   */
  const ehTecnico = user?.perfil === 'instalador'
  const [ordens, setOrdens] = useState([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [toast, setToast] = useState('')
  const [status, setStatus] = useState('')
  const [tipo, setTipo] = useState('')
  /* `busca` e o que esta DIGITADO; `buscaAplicada` e o que ja foi perguntado
     ao servidor. Separados por causa do atraso de 350ms: sem ele, cada letra
     vira uma consulta e as respostas voltam fora de ordem — a de "ISA"
     chegando depois da de "ISABELA" repoe o resultado curto por cima do
     certo. Ate 08/10/2026 esta tela consultava a cada tecla. */
  const [busca, setBusca] = useState('')
  const [buscaAplicada, setBuscaAplicada] = useState('')
  /* Quantas ordens o filtro acha NO TOTAL — a lista traz 100 por vez. Sem este
     numero a tela nao tem como dizer que cortou. */
  const [total, setTotal] = useState(0)

  const [form, setForm] = useState(null)
  const [salvando, setSalvando] = useState(false)
  const [detalhe, setDetalhe] = useState(null)

  /** Do catálogo da API. A reserva vale só até a resposta chegar. */
  const [tipos, setTipos] = useState(TIPOS_RESERVA)

  const [clientes, setClientes] = useState([])
  const [veiculos, setVeiculos] = useState([])
  const [instaladores, setInstaladores] = useState([])
  const [pontos, setPontos] = useState([])
  const [vendedores, setVendedores] = useState([])

  /**
   * O AVISO DA CONCLUSAO PRECISA DAR TEMPO DE SER LIDO.
   *
   * 3,2 s e a duracao certa para "Ordem criada." — uma confirmacao do que a
   * pessoa acabou de fazer e ja sabe. A mensagem da CONCLUSAO e outra coisa:
   * ela e o unico lugar onde o sistema conta os dois fatos caros e invisiveis
   * da operacao — que a placa passou a faturar, e que nasceu uma comissao no
   * nome de alguem. E as variantes de FALHA ("a comissao nao pode ser
   * lancada. Confira em Vendedores.") sao justamente as que exigem acao.
   *
   * Em 08/09/2026, no percurso de usabilidade, ela sumiu antes de eu conseguir
   * ler — e eu sabia que ela existia e estava esperando por ela.
   */
  const relogioDoAviso = useRef(null)
  const avisar = useCallback((m, duracao = SEGUNDOS_NORMAL) => {
    // Sem limpar o anterior, dois avisos seguidos fazem o timer curto do
    // primeiro apagar o segundo antes da hora — e o segundo e sempre o mais
    // recente, que e o que a pessoa esta esperando ver.
    clearTimeout(relogioDoAviso.current)
    setToast(m)
    relogioDoAviso.current = setTimeout(() => setToast(''), duracao)
  }, [])

  const [parametros, setParametros] = useSearchParams()

  const carregar = useCallback(async () => {
    setCarregando(true)
    setErro('')
    try {
      const { data } = await api.get('/service-orders', {
        params: { per_page: 100, status: status || undefined, tipo_servico: tipo || undefined, search: buscaAplicada || undefined },
      })
      setOrdens(data?.data ?? [])
      setTotal(Number(data?.meta?.total ?? (data?.data?.length ?? 0)))
    } catch (e) {
      setErro(e.response?.data?.message ?? 'Não foi possível carregar as ordens.')
    } finally { setCarregando(false) }
  }, [status, tipo, buscaAplicada])

  useEffect(() => { void carregar() }, [carregar])

  // 350ms depois da ultima tecla. O `clearTimeout` da volta descarta o termo
  // intermediario: so a pausa de quem parou de digitar chega ao servidor.
  useEffect(() => {
    const t = setTimeout(() => setBuscaAplicada(busca.trim()), 350)
    return () => clearTimeout(t)
  }, [busca])

  /**
   * `?abrir=<id>` ABRE a ordem assim que a tela monta.
   *
   * E o outro lado do botao "🧾 OS" do cartao da agenda (07/10/2026): sem
   * isto, o botao levaria a LISTA e a pessoa teria de procurar a ordem pelo
   * numero — que e exatamente o trabalho que o botao existe para evitar.
   *
   * O parametro sai da URL depois de usado (`replace`), senao recarregar a
   * pagina ou voltar no navegador reabriria o quadro sem ninguem ter pedido.
   * E erra em silencio de proposito: ordem de outra empresa, numero inventado
   * ou ordem que o tecnico nao alcanca respondem 404, e a pessoa fica na lista
   * — que e o destino do botao de qualquer forma.
   */
  useEffect(() => {
    const pedido = parametros.get('abrir')
    if (!pedido) return
    setParametros({}, { replace: true })
    void (async () => {
      try {
        const [{ data }, pend] = await Promise.all([
          api.get(`/service-orders/${pedido}`),
          api.get(`/service-orders/${pedido}/pendencias`).catch(() => null),
        ])
        setDetalhe({ ordem: data.data, pendencias: pend?.data?.data ?? null })
      } catch { /* a lista ja esta na tela */ }
    })()
  }, [parametros, setParametros])

  // Os seletores carregam uma vez. `carregarTodos` respeita o teto de 100 por
  // página da API — pedir `per_page=500` devolve 422 e deixa o seletor vazio,
  // que foi o defeito que já impediu vincular veículo a cliente.
  useEffect(() => {
    void (async () => {
      // O CATALOGO DE TIPOS DISPARA PRIMEIRO, e nao atras dos cinco cadastros.
      //
      // Ele alimenta o rotulo do chip de CADA cartao da lista, e enquanto nao
      // chega `rotuloDeTipo` cai na reserva e escreve a CHAVE do banco —
      // "suporte_tecnico", "troca_equipamento". Medido em 02/10/2026: a lista
      // aparecia aos 983ms e o rotulo so se corrigia aos 2954ms, porque este
      // pedido esperava o `Promise.all` abaixo terminar. Eram ~2s de chave
      // crua na tela, nao um piscar.
      //
      // `.catch` aqui, e nao no `await` la embaixo: a promessa comeca agora, e
      // sem tratador uma falha dela viraria "unhandled rejection" antes de
      // alguem esperar por ela.
      const pedidoDeTipos = api.get('/service-orders/tipos').catch(() => null)

      // O tecnico nao tem formulario, e essas cinco listas sao fechadas a ele.
      if (!ehTecnico) {
        try {
          const [c, v, i, p, s] = await Promise.all([
            carregarTodos('/clients'),
            carregarTodos('/vehicles'),
            carregarTodos('/installers'),
            carregarTodos('/installation-points'),
            carregarTodos('/sellers'),
          ])
          setClientes(c)
          setVeiculos(v)
          setInstaladores(i)
          setPontos(p)
          setVendedores(s)
        } catch { avisar('Não foi possível carregar os cadastros dos seletores.') }
      }

      // Separado do resto de propósito: uma falha aqui não pode derrubar os
      // seletores de cliente e veículo, que é o que trava a tela — por isso o
      // `.catch` lá em cima devolve `null` em vez de estourar, e a tela segue
      // com a reserva.
      const { data } = (await pedidoDeTipos) ?? {}
      if (Array.isArray(data?.data) && data.data.length) setTipos(data.data)
    })()
  }, [avisar, ehTecnico])

  /**
   * Só os veículos do cliente escolhido. Uma lista de 403 placas sem filtro
   * torna quase certo vincular o veículo de outra pessoa à OS.
   */
  const veiculosDoCliente = useMemo(() => {
    if (!form?.client_id) return []
    return veiculos.filter((v) => String(v.client_id) === String(form.client_id))
  }, [veiculos, form?.client_id])

  const opcoesDeCliente = useMemo(
    () => clientes.map((c) => ({ valor: c.id, rotulo: c.nome, detalhe: c.cpf_cnpj || c.cidade || '' })),
    [clientes]
  )
  const opcoesDeVeiculo = useMemo(
    () => veiculosDoCliente.map((v) => ({
      valor: v.id,
      rotulo: v.placa || 'sem placa',
      detalhe: [v.marca, v.modelo].filter(Boolean).join(' '),
    })),
    [veiculosDoCliente]
  )
  // QUEM NAO TEM LOGIN NAO ABRE A ORDEM NO CELULAR.
  //
  // Instalador e um CADASTRO; quem abre a ordem no aparelho e um LOGIN, e os
  // dois so se encontram por `installers.user_id`. Atribuir a um cadastro sem
  // esse vinculo produz uma ordem que tecnico nenhum consegue abrir: ela nao
  // aparece na lista dele e a conferencia de transmissao responde 404 — as
  // duas coisas CERTAS (o escopo esconde o que nao e dele), e o trabalho
  // parado mesmo assim.
  //
  // Achado em 29/09/2026 rodando o roteiro operacional. Medido na mesma hora:
  // 8 instaladores sem login em producao, e a empresa que de fato opera com os
  // TRES assim. O aviso fica aqui, no instante da escolha, porque e o unico
  // lugar em que a pessoa ainda pode escolher outro — depois de salvo, o
  // silencio ja aconteceu.
  //
  // Nao bloqueia: cadastro sem login e legitimo para quem so registra o tecnico
  // para agenda e relatorio. O vigia (`ordem_de_servico_sem_dono_no_celular`)
  // cobra depois, se a ordem ficar aberta.
  const opcoesDeInstalador = useMemo(
    () => instaladores.map((i) => ({
      valor: i.id,
      rotulo: i.nome,
      detalhe: i.user_id
        ? (i.telefone || '')
        : ['sem login — não abre no celular', i.telefone].filter(Boolean).join(' · '),
    })),
    [instaladores]
  )
  // `form?.` E OBRIGATORIO: `form` nasce `null` e so vira objeto quando o modal
  // abre (linha 153). Sem a interrogacao, este `useMemo` roda na primeira
  // renderizacao da LISTA — antes de qualquer modal — e derruba a pagina
  // inteira com "Cannot read properties of null".
  //
  // Nao e hipotese: aconteceu em producao em 29/09/2026. O `npm run build`
  // compilou, o lint passou limpo e a tela de Ordens de Servico ficou BRANCA.
  // Foi vista abrindo a pagina, e nao no CI ([[build-ok-nao-prova-que-abre]]).
  const instaladorEscolhidoSemLogin = useMemo(
    () => instaladores.find((i) => String(i.id) === String(form?.installer_id) && !i.user_id) || null,
    [instaladores, form?.installer_id]
  )
  const opcoesDePonto = useMemo(
    () => pontos.map((p) => ({
      valor: p.id,
      rotulo: p.nome,
      detalhe: [p.cidade, p.estado].filter(Boolean).join('/') || p.endereco || '',
    })),
    [pontos]
  )
  const opcoesDeVendedor = useMemo(
    () => vendedores.map((s) => ({ valor: s.id, rotulo: s.nome, detalhe: s.cidade || '' })),
    [vendedores]
  )

  /**
   * O vendedor do CLIENTE, quando existe — usado só para pré-selecionar.
   *
   * `clients.vendedor_id` guarda um **usuário**, e o vendedor que recebe é uma
   * linha de `sellers` (que pode não ter conta no painel). A ponte é
   * `sellers.user_id`, e ela pode não existir: nesse caso não há sugestão, e o
   * campo fica em branco em vez de apontar para alguém errado.
   */
  const vendedorDoCliente = useCallback((clientId) => {
    const cliente = clientes.find((c) => String(c.id) === String(clientId))
    if (!cliente?.vendedor_id) return ''
    const s = vendedores.find((x) => x.user_id && String(x.user_id) === String(cliente.vendedor_id))
    return s ? s.id : ''
  }, [clientes, vendedores])

  // ─── O endereco do atendimento ──────────────────────────────────────

  /** O cadastro do cliente escolhido no formulario (ou `null`). */
  const clienteDoForm = useMemo(
    () => clientes.find((c) => String(c.id) === String(form?.client_id)) ?? null,
    [clientes, form?.client_id]
  )
  /** O endereco DELE, ja na forma que a ordem guarda. Vazio = cadastro sem endereco. */
  const enderecoDoCliente = useMemo(() => enderecoDoCadastro(clienteDoForm), [clienteDoForm])

  /**
   * TEXTO DIGITADO NUNCA E SOBRESCRITO — so o que o proprio sistema escreveu.
   *
   * Todo preenchimento automatico daqui passa por esta pergunta: o que esta no
   * campo veio de um cadastro (do ponto ou do cliente), ou alguem escreveu
   * ali? "AV. DUQUE DE CAXIAS, 455 — EM FRENTE AO POSTO" e trabalho de quem
   * atendeu o telefone, e apagar isso ao trocar de cliente por engano seria
   * perder a unica instrucao que leva o tecnico ao portao certo.
   *
   * A comparacao e feita na caixa do painel porque o endereco do PONTO entra
   * cru (foi assim que ele sempre entrou) e o do cliente entra maiusculizado.
   */
  const mesmoEndereco = useCallback(
    (a, b) => !!String(a ?? '').trim() && caixaDoPainel(String(a ?? '')).trim() === caixaDoPainel(String(b ?? '')).trim(),
    []
  )
  const enderecoEscritoAMao = useCallback((f) => {
    const texto = String(f.endereco ?? '').trim()
    if (!texto) return false
    const doPonto = pontos.find((p) => String(p.id) === String(f.installation_point_id))?.endereco ?? ''
    const doCliente = enderecoDoCadastro(clientes.find((c) => String(c.id) === String(f.client_id)))
    return !mesmoEndereco(texto, doPonto) && !mesmoEndereco(texto, doCliente)
  }, [clientes, pontos, mesmoEndereco])

  /**
   * Trocar de cliente leva o endereco JUNTO — quando ele ainda era do cadastro.
   *
   * Sem isto o campo ficaria com o endereco do cliente ANTERIOR, que e pior do
   * que ficar vazio: e um endereco plausivel, em caixa alta, com cara de ter
   * sido conferido — e o tecnico iria ate ele.
   */
  const escolherCliente = useCallback((v) => {
    setForm((f) => ({
      ...f,
      client_id: v,
      vehicle_id: '',
      // Sugestão visível, e não herança silenciosa: quem vendeu o CLIENTE
      // costuma ser quem vendeu este serviço, mas uma segunda placa dois anos
      // depois pode ser de outra pessoa — e comissão é dinheiro. Só sugere
      // quando o campo ainda está vazio, para não desfazer uma escolha feita.
      seller_id: f.seller_id || vendedorDoCliente(v),
      endereco: f.local_do_atendimento === NO_CLIENTE && !enderecoEscritoAMao(f)
        ? enderecoDoCadastro(clientes.find((c) => String(c.id) === String(v)))
        : f.endereco,
    }))
  }, [clientes, vendedorDoCliente, enderecoEscritoAMao])

  /** A troca entre "na oficina" e "no cliente" — e o que cada lado leva junto. */
  const trocarLocal = useCallback((destino) => {
    setForm((f) => {
      if (f.local_do_atendimento === destino) return f
      const escritoAMao = enderecoEscritoAMao(f)
      if (destino === NO_PONTO) {
        // O endereco do CLIENTE nao tem o que fazer numa ordem de oficina: ele
        // apontaria para a casa dele enquanto o carro esta na oficina, e e
        // desse texto que sai o pino do mapa. Some so se foi o sistema que o
        // escreveu; recado de gente fica.
        return { ...f, local_do_atendimento: NO_PONTO, endereco: escritoAMao ? f.endereco : '' }
      }
      return {
        ...f,
        local_do_atendimento: NO_CLIENTE,
        // Sem ponto: e assim que a ordem DIZ que o atendimento e no cliente —
        // `OndeIr` e os relatorios leem a ausencia do ponto, nao um campo novo.
        installation_point_id: '',
        endereco: escritoAMao
          ? f.endereco
          : enderecoDoCadastro(clientes.find((c) => String(c.id) === String(f.client_id))),
      }
    })
  }, [clientes, enderecoEscritoAMao])

  async function salvar(evento) {
    evento.preventDefault()
    setSalvando(true)
    try {
      const corpo = {
        tipo_servico: form.tipo_servico,
        client_id: Number(form.client_id),
        vehicle_id: form.vehicle_id ? Number(form.vehicle_id) : null,
        installer_id: form.installer_id ? Number(form.installer_id) : null,
        installation_point_id: form.installation_point_id ? Number(form.installation_point_id) : null,
        seller_id: form.seller_id ? Number(form.seller_id) : null,
        endereco: form.endereco || null,
        valor: form.valor === '' ? null : Number(form.valor),
        data_agendada: form.data_agendada || null,
        hora_agendada: form.hora_agendada || null,
        descricao_problema: form.descricao_problema || null,
        observacoes: form.observacoes || null,
      }
      if (form.id) await api.put(`/service-orders/${form.id}`, corpo)
      else await api.post('/service-orders', corpo)
      avisar(form.id ? 'Ordem atualizada.' : 'Ordem criada.')
      setForm(null)
      await carregar()
    } catch (e) {
      avisar(e.response?.data?.message ?? 'Não foi possível salvar.')
    } finally { setSalvando(false) }
  }

  async function abrirDetalhe(ordem) {
    try {
      const [{ data }, pend] = await Promise.all([
        api.get(`/service-orders/${ordem.id}`),
        api.get(`/service-orders/${ordem.id}/pendencias`).catch(() => null),
      ])
      setDetalhe({ ordem: data.data, pendencias: pend?.data?.data ?? null })
    } catch (e) {
      avisar(e.response?.data?.message ?? 'Não foi possível abrir a ordem.')
    }
  }

  async function recarregarDetalhe() {
    if (detalhe?.ordem) await abrirDetalhe(detalhe.ordem)
  }

  /**
   * Reabrir ordem encerrada — so admin, e com motivo.
   *
   * O motivo nao e formalidade: ele fica em `motivos_de_acao` e e o que a tela
   * de Auditoria mostra depois. Reabrir NAO desfaz a ativacao da placa nem a
   * comissao, e o aviso abaixo diz isso antes de a pessoa confirmar — quem
   * reabre precisa saber que a cobranca do cliente continua de pe.
   */
  async function reabrir(ordem) {
    const motivo = window.prompt(
      'Por que esta ordem está sendo reaberta?\n\n'
      + 'Reabrir NÃO desfaz a ativação da placa nem a comissão do vendedor — '
      + 'isso se ajusta em Cobranças e Fechamentos.'
    )
    if (motivo === null) return
    try {
      await api.post(`/service-orders/${ordem.id}/reabrir`, { motivo })
      avisar('Ordem reaberta. O motivo ficou registrado na auditoria.')
      setDetalhe(null)
      await carregar()
    } catch (e) {
      avisar(e.response?.data?.message ?? 'Não foi possível reabrir.')
    }
  }

  async function concluir(ordem, ativadoEm) {
    try {
      // Campo ausente (e nao string vazia) quando nao ha data escolhida: o
      // servidor le a AUSENCIA como "hoje", e mandar "" faria o zod recusar a
      // conclusao inteira por formato.
      const { data } = await api.post(`/service-orders/${ordem.id}/finish`,
        ativadoEm ? { ativado_em: ativadoEm } : {})
      avisar(desfechoDaConclusao(data?.data?.ativacao), SEGUNDOS_DESFECHO)
      setDetalhe(null)
      await carregar()
    } catch (e) {
      // O 422 traz a lista do que falta. Mostrar só a primeira frase faria o
      // operador voltar aqui uma vez por pendência.
      avisar(e.response?.data?.message ?? 'Não foi possível concluir.')
      await recarregarDetalhe()
    }
  }

  return (
    <div>
      <PageHeader
        title="Ordens de Serviço"
        icon="🔧"
        color="indigo"
        subtitle="Agendamento, execução em campo e conclusão."
        right={ehTecnico ? null : (
          <button className="ios-btn ios-btn-primary"
            onClick={() => setForm({ ...FORM_VAZIO })}>Nova ordem</button>
        )}
      />

      {/* Filtros compactos: no celular os tres em altura cheia empurravam a
          primeira ordem para baixo da dobra, e o tecnico abria a tela sem ver
          nenhuma OS. */}
      {/* ─── A BARRA DE PESQUISA ───────────────────────────────────────
          A MESMA da Agenda (pedido do dono em 08/10/2026, logo depois de
          vê-la lá): mesmo desenho, mesma linha dizendo onde ela procura, e o
          mesmo motor no servidor (`core/termo-de-busca.ts`) — então "jose"
          acha "JOSÉ" e "43999887766" acha "(43) 99988-7766".

          Em faixa própria, e não junto dos dois seletores: o que se digita
          aqui é texto livre e é o filtro mais usado dos três; espremido entre
          dois `<select>` num celular ele ficava com um terço da largura. Os
          seletores continuam na linha compacta logo abaixo. */}
      <div className="ios-card" style={{ padding: 12, marginBottom: 12 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontSize: 16, lineHeight: 1 }} aria-hidden="true">🔍</span>
          <input
            className="ios-input"
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            aria-label="Procurar ordem de serviço"
            placeholder="Procurar: nº da OS, cliente, placa, técnico, endereço, telefone..."
            style={{ flex: '1 1 240px', minWidth: 0 }}
          />
          {!!busca && (
            <button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={() => setBusca('')}>
              Limpar
            </button>
          )}
        </div>
        <div style={{ fontSize: 11, color: 'var(--color-text-secondary)', marginTop: 8, lineHeight: 1.5 }}>
          Procura por número da OS, cliente, placa e modelo, técnico, ponto de instalação,
          vendedor, endereço, tipo de serviço e o que está escrito na nota. Telefone e
          CPF/CNPJ valem com ou sem máscara.
        </div>
        {/* O CORTE DECLARADO. A lista traz 100 por vez e a tela não pagina:
            sem esta linha, procurar um nome comum mostrava 100 ordens como se
            fossem todas, e a 101ª sumia sem sinal — o mesmo buraco que a busca
            da Agenda tinha. */}
        {total > ordens.length && (
          <div style={{ fontSize: 11.5, color: 'var(--color-orange)', fontWeight: 600, marginTop: 6 }}>
            Mostrando {ordens.length} de {total} — escreva mais para estreitar a busca.
          </div>
        )}
      </div>

      <div className="ios-filtros-compactos">
        <select className="ios-input" value={status} onChange={(e) => setStatus(e.target.value)}
          aria-label="Status">
          {STATUS.map((s) => <option key={s.valor} value={s.valor}>{s.rotulo}</option>)}
        </select>
        {/* Instalacao e manutencao sao dias diferentes para o tecnico: uma leva
            equipamento novo, a outra vai ao carro que ja tem. */}
        <select className="ios-input" value={tipo} onChange={(e) => setTipo(e.target.value)}
          aria-label="Tipo de serviço">
          <option value="">Todos os tipos</option>
          {tipos.map((t) => <option key={t.chave} value={t.chave}>{t.rotulo}</option>)}
        </select>
      </div>

      {erro && <div className="ios-card" style={{ padding: 16, marginBottom: 16 }}>{erro}</div>}

      {carregando ? (
        <div className="ios-loading">Carregando...</div>
      ) : ordens.length === 0 ? (
        /* "Nenhuma ordem de servico — crie a primeira em Nova ordem" era a
           resposta para QUALQUER lista vazia, inclusive depois de procurar um
           nome. Numa empresa com centenas de ordens, a tela convidava a criar
           a primeira: dizer o errado com confianca e pior que nao dizer. Com
           filtro ligado, o vazio e do FILTRO, e a saida e limpa-lo. */
        <div className="ios-empty">
          <div className="ios-empty-title">
            {buscaAplicada || status || tipo ? 'Nada encontrado' : 'Nenhuma ordem de serviço'}
          </div>
          <div className="ios-empty-text">
            {buscaAplicada
              ? <>Nenhuma ordem casa com “{buscaAplicada}”{(status || tipo) && ' com estes filtros'}. A busca olha número da OS, cliente, placa, técnico, endereço e telefone.</>
              : status || tipo
                ? 'Nenhuma ordem com estes filtros. Tente "Todos os status" ou "Todos os tipos".'
                : ehTecnico ? 'Nenhuma ordem atribuída a você.' : <>Crie a primeira em &quot;Nova ordem&quot;.</>}
          </div>
        </div>
      ) : (
        // GRADE de cartões, e não mais uma faixa de largura cheia por ordem.
        //
        // A faixa já era cartão — borda esquerda na cor do status, número da OS
        // + badge no topo, tipo/veículo/valor como chips e cliente/instalador/
        // data em texto —, mas gastava 1.250px de linha com uns 400 de texto e
        // meia tela de branco até a borda. Era a planilha de novo, só que sem
        // cabeçalho: uma ordem por faixa, e a lista do dia inteiro só se lê
        // rolando. Em grade cabem três ou quatro por faixa (pedido do dono em
        // 02/10/2026, o mesmo desenho de Clientes, do Funil e de Indicações).
        //
        // ALTURA IGUAL para todos (`height: 100%` no cartão, dentro da célula
        // da grade): cliente, instalador e data são linhas RESERVADAS mesmo
        // vazias e as ações ficam no pé com `marginTop: auto`. Sem isso, ordem
        // sem instalador ou sem data sai mais curta e a faixa fica escalonada.
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(330px, 1fr))', gap: 12 }}>
          {ordens.map((o) => (
            <div key={o.id} className="ios-card" style={{
              padding: 14, paddingLeft: 16,
              borderLeft: `4px solid ${HEX_DO_STATUS[o.status] ?? '#8E8E93'}`,
              height: '100%', boxSizing: 'border-box',
              display: 'flex', flexDirection: 'column', gap: 6, overflow: 'hidden',
            }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, minWidth: 0 }}>
                  <span style={{ fontWeight: 700, fontSize: 15, flexShrink: 0 }}>{o.numero_os ?? `OS #${o.id}`}</span>
                  {/* `flexShrink: 0`: "aguardando peca" e o status mais longo e,
                      apertado, quebrava dentro da propria pilula. */}
                  <span className={`ios-badge ${COR_DO_STATUS[o.status] ?? 'ios-badge-gray'}`}
                    style={{ flexShrink: 0 }}>
                    {String(o.status ?? '').replace(/_/g, ' ')}
                  </span>
                </div>
                {/* Atributos como CHIPS: tipo (azul), placa (cinza), valor
                    (verde). Continuam QUEBRANDO linha (`wrap`), e não cortados:
                    "Troca de equipamento" + placa + valor não cabem lado a lado
                    num cartão de 330px, e esconder o valor da OS para manter o
                    cartão bonito seria esconder dinheiro. Quebrar não desalinha
                    nada — com `height: 100%` os cartões da mesma faixa já se
                    igualam pelo mais alto. */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6, minWidth: 0 }}>
                  <Chip cor="blue">🧾 {rotuloDeTipo(tipos, o.tipo_servico)}</Chip>
                  {o.vehicle_placa && <Chip cor="gray" titulo={rotuloDoTipo(o) || undefined}><IconeDoVeiculo veiculo={o} tamanho={14} /> {o.vehicle_placa}</Chip>}
                  {o.valor != null && o.valor !== '' && <Chip cor="green">💳 {dinheiro(o.valor)}</Chip>}
                </div>
                {/* Cliente, instalador e data em texto, uma linha cada — e
                    sempre as três, com "—" quando não há valor, para os cartões
                    da mesma faixa terminarem na mesma altura. Cortam com
                    reticências: nome de cliente comprido vazava do cartão. */}
                <LinhaDeTexto rotulo="Cliente" valor={o.client_nome} />
                <LinhaDeTexto rotulo="Instalador" valor={o.installer_nome} />
                {/* Data E hora: mostrar so a data fazia o horario combinado
                    ficar invisivel na listagem, mesmo quando gravado. */}
                <LinhaDeTexto rotulo="Agendada" valor={o.data_agendada
                  ? `${dataBr(o.data_agendada)}${o.hora_agendada ? ` às ${o.hora_agendada}` : ''}`
                  : ''} />
              </div>
              {/* `flexBasis: 'auto'` desfaz AQUI o `flex-basis: 100%` da classe
                  `.acoes-cartao`: o eixo principal do cartão em grade é a
                  COLUNA, então `flex-basis` passaria a valer como ALTURA e a
                  linha de botões esticaria até o pé, crescendo os botões junto.
                  `marginTop: auto` é o que cola as ações no pé; a classe
                  continua valendo pela centralização (regra de 02/10/2026). */}
              <div className="acoes-cartao" style={{
                display: 'flex', gap: 5, flexShrink: 0,
                marginTop: 'auto', flexBasis: 'auto', justifyContent: 'center', alignItems: 'center',
              }}>
                <button className="ios-btn ios-btn-secondary ios-btn-sm"
                  onClick={() => abrirDetalhe(o)}>Abrir</button>
                {/* Ordem encerrada nao se edita: a API recusa
                    (`exigirOrdemAberta`, 422 "nao e possivel editar"), e o
                    botao era uma porta fechada com maçaneta. Medido em
                    06/10/2026: as doze primeiras ordens da empresa de teste
                    estavam canceladas, e Editar falhava em todas — era o
                    "nao esta sendo possivel editar OS". Voltar atras tem porta
                    propria: Abrir a ordem e Reabrir, que exige motivo. */}
                {!ehTecnico && !ENCERRADAS.includes(o.status) && <button className="ios-btn ios-btn-secondary ios-btn-sm"
                  onClick={() => setForm({
                    id: o.id,
                    // So para o cabecalho do quadro dizer QUAL ordem esta
                    // aberta. Nao vai no corpo do PUT (ver `salvar`): o numero
                    // e do servidor, e deixar a tela mandar um seria dar a ela
                    // a chance de renumerar a ordem por engano.
                    numero_os: o.numero_os ?? '',
                    tipo_servico: o.tipo_servico ?? 'instalacao',
                    client_id: o.client_id ?? '',
                    vehicle_id: o.vehicle_id ?? '',
                    installer_id: o.installer_id ?? '',
                    installation_point_id: o.installation_point_id ?? '',
                    // A ordem ja CONTA onde foi feita — nao ha coluna nova a
                    // ler. Ponto preenchido = oficina; sem ponto = no cliente,
                    // com ou sem endereco escrito (ordem antiga costuma nao
                    // ter, e e justamente nela que o botao de trazer o
                    // endereco do cadastro vale).
                    local_do_atendimento: o.installation_point_id ? NO_PONTO : NO_CLIENTE,
                    seller_id: o.seller_id ?? '',
                    endereco: o.endereco ?? '',
                    valor: o.valor ?? '',
                    data_agendada: (o.data_agendada ?? '').slice(0, 10),
                    hora_agendada: o.hora_agendada ?? '',
                    descricao_problema: o.descricao_problema ?? '',
                    observacoes: o.observacoes ?? '',
                  })}>Editar</button>}
              </div>
            </div>
          ))}
        </div>
      )}

      {form && (
        <Sobreposicao onFechar={() => setForm(null)} largura={560}>
          <form className="ios-modal" onSubmit={salvar}>
            {/* O cabecalho diz QUAL ordem esta aberta. Editando, o titulo era
                so "Editar ordem": com duas abas abertas — ou depois de rolar a
                lista procurando a certa — nada na tela confirmava que o
                formulario era o da OS que se clicou. O numero e o que a
                operacao usa para falar da ordem no telefone. */}
            <div className="ios-modal-header">
              <div style={{ minWidth: 0 }}>
                <h2 style={{ margin: 0, fontSize: 17 }}>
                  {form.id ? `Editar ${form.numero_os || 'ordem'}` : 'Nova ordem de serviço'}
                </h2>
                <p className="os-modal-subtitulo">
                  Campos com <span className="ios-rotulo-obrigatorio">*</span> são obrigatórios.
                </p>
              </div>
              <button type="button" className="ios-btn ios-btn-secondary ios-btn-icone"
                aria-label="Fechar" onClick={() => setForm(null)}>✕</button>
            </div>
            <div className="ios-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <Secao icone="🧾" titulo="Serviço">
              <Campo rotulo="Tipo de serviço" obrigatorio>
                <select className="ios-input" required value={form.tipo_servico}
                  onChange={(e) => setForm({ ...form, tipo_servico: e.target.value })}>
                  {tipos.map((t) => <option key={t.chave} value={t.chave}>{t.rotulo}</option>)}
                </select>
                {/* O aviso é o que faltava na tela: o tipo escolhido decide se
                    a placa passa a ser cobrada, e isso não aparecia em lugar
                    nenhum. Escolher "instalação" quando era "manutenção" grava
                    uma data de ativação que vira fatura. */}
                {(() => {
                  const t = tipos.find((x) => x.chave === form.tipo_servico)
                  if (!t?.efeito || t.efeito === 'nao') return null
                  return (
                    <p style={{ fontSize: 12, color: 'var(--color-text-secondary)', margin: '6px 0 0' }}>
                      {t.efeito === 'herda'
                        ? 'Ao concluir, a placa mantém a data de ativação original — a vigência do contrato não recomeça.'
                        : 'Ao concluir, esta ordem ATIVA a placa: é dela que saem a primeira fatura e a vigência do contrato.'}
                    </p>
                  )
                })()}
              </Campo>
              </Secao>

              <Secao icone="👤" titulo="Cliente e veículo">
              {/* Busca, e não lista rolável: são 110 clientes e 403 veículos em
                  produção. Ver SeletorComBusca. */}
              <Campo rotulo="Cliente" obrigatorio>
                <SeletorComBusca
                  obrigatorio
                  itens={opcoesDeCliente}
                  valor={form.client_id}
                  aoEscolher={escolherCliente}
                  placeholder="Digite o nome ou o CPF/CNPJ"
                />
              </Campo>

              <Campo rotulo="Veículo" ajuda={
                form.client_id && veiculosDoCliente.length === 0
                  ? 'Este cliente não tem veículo cadastrado.'
                  : 'Só aparecem os veículos do cliente escolhido.'
              }>
                <SeletorComBusca
                  itens={opcoesDeVeiculo}
                  valor={form.vehicle_id}
                  desabilitado={!form.client_id}
                  aoEscolher={(v) => setForm({ ...form, vehicle_id: v })}
                  placeholder="Digite a placa ou o modelo"
                  vazio="Nenhum veículo deste cliente"
                />
              </Campo>
              </Secao>

              <Secao icone="🔧" titulo="Execução">
              <Campo
                rotulo="Instalador"
                ajuda={instaladorEscolhidoSemLogin
                  ? `${instaladorEscolhidoSemLogin.nome} não tem login: esta ordem não vai aparecer no celular de ninguém. Vincule um usuário em Cadastros › Instaladores, ou acompanhe a ordem pelo painel.`
                  : undefined}
              >
                <SeletorComBusca
                  itens={opcoesDeInstalador}
                  valor={form.installer_id}
                  aoEscolher={(v) => setForm({ ...form, installer_id: v })}
                  placeholder="Digite o nome do instalador"
                />
              </Campo>

              <Campo rotulo="Vendedor" ajuda="Quem vendeu ESTE serviço — pode não ser quem vendeu o cliente.">
                <SeletorComBusca
                  itens={opcoesDeVendedor}
                  valor={form.seller_id}
                  aoEscolher={(v) => setForm({ ...form, seller_id: v })}
                  placeholder="Digite o nome do vendedor"
                  vazio="Nenhum vendedor cadastrado"
                />
              </Campo>
              </Secao>

              {/* ─── ONDE O SERVICO E FEITO ────────────────────────────────
                  A pergunta vem ANTES dos campos, porque e ela que decide
                  quais campos valem. Ate 09/10/2026 havia dois campos soltos
                  no meio de "Execucao" — "Ponto de instalacao" e "Endereco do
                  atendimento" — e a regra que os liga ("deixe em branco quando
                  o servico for feito no cliente") vivia numa linha de ajuda
                  cinza embaixo do seletor. Quem nao a lia escolhia um ponto
                  por achar que era campo obrigatorio, e a ordem passava a
                  dizer que o carro ia para a oficina. */}
              <Secao icone="📍" titulo="Local do atendimento">
              <div className="ios-escolha-grade">
                <button type="button" className="ios-escolha-cartao"
                  aria-pressed={form.local_do_atendimento === NO_PONTO}
                  onClick={() => trocarLocal(NO_PONTO)}>
                  <span className="ios-escolha-icone" aria-hidden="true">🏢</span>
                  <span className="ios-escolha-texto">
                    <span className="ios-escolha-titulo">Num ponto de instalação</span>
                    <span className="ios-escolha-nota">O cliente leva o veículo até a oficina.</span>
                  </span>
                </button>
                <button type="button" className="ios-escolha-cartao"
                  aria-pressed={form.local_do_atendimento === NO_CLIENTE}
                  onClick={() => trocarLocal(NO_CLIENTE)}>
                  <span className="ios-escolha-icone" aria-hidden="true">🚚</span>
                  <span className="ios-escolha-texto">
                    <span className="ios-escolha-titulo">No endereço do cliente</span>
                    <span className="ios-escolha-nota">O técnico vai até lá, no endereço do cadastro.</span>
                  </span>
                </button>
              </div>

              {form.local_do_atendimento === NO_PONTO && (
                <Campo rotulo="Ponto de instalação" ajuda={
                  pontos.length === 0
                    ? 'Nenhum ponto cadastrado — em Cadastros › Pontos Instalação.'
                    : undefined
                }>
                  <SeletorComBusca
                    itens={opcoesDePonto}
                    valor={form.installation_point_id}
                    aoEscolher={(v) => {
                      const p = pontos.find((x) => String(x.id) === String(v))
                      setForm((f) => ({
                        ...f,
                        installation_point_id: v,
                        // O endereço vem do ponto quando ainda está em branco.
                        // Escolher o ponto e digitar o endereço à mão eram duas
                        // tarefas para o mesmo fato — e era do texto digitado que
                        // o relatório tentava adivinhar o ponto até 27/08/2026.
                        endereco: f.endereco || p?.endereco || '',
                      }))
                    }}
                    placeholder="Digite o nome do ponto"
                    vazio="Nenhum ponto cadastrado"
                  />
                </Campo>
              )}

              {/* Endereco e descricao em caixa alta como o resto do painel:
                  os dois saem impressos na ordem que o tecnico leva a campo e
                  que o cliente assina, ao lado do nome do cliente e da placa,
                  que ja vinham em maiusculas. */}
              <Campo rotulo="Endereço do atendimento" ajuda={
                form.local_do_atendimento === NO_PONTO
                  ? 'Vem do ponto escolhido. Mude aqui se o serviço for noutro endereço.'
                  : 'É deste texto que sai o mapa que o técnico abre no celular.'
              }>
                <input className="ios-input" value={form.endereco}
                  maxLength={TETO_DO_ENDERECO}
                  placeholder={form.local_do_atendimento === NO_CLIENTE && !form.client_id
                    ? 'Escolha o cliente para trazer o endereço dele'
                    : 'Rua, número — ponto de referência'}
                  onChange={(e) => setForm({ ...form, endereco: caixaDoPainel(e.target.value) })} />
              </Campo>

              {/* O BOTAO QUE TRAZ O ENDERECO DO CADASTRO.
                  Ele existe alem do preenchimento automatico porque o
                  automatico, de proposito, nunca passa por cima do que foi
                  digitado — entao quem apagou o texto e quer o do cadastro de
                  volta precisa de uma porta. So aparece quando ha o que
                  trazer, e some quando o campo ja tem exatamente aquilo: botao
                  que nao muda nada e botao que ensina a nao clicar. */}
              {form.local_do_atendimento === NO_CLIENTE && enderecoDoCliente
                && !mesmoEndereco(form.endereco, enderecoDoCliente) && (
                <div className="os-endereco-sugestao">
                  <span className="os-endereco-sugestao-texto">
                    <span className="os-endereco-sugestao-rotulo">No cadastro do cliente</span>
                    {enderecoDoCliente}
                  </span>
                  <button type="button" className="ios-btn ios-btn-secondary ios-btn-sm"
                    onClick={() => setForm((f) => ({ ...f, endereco: enderecoDoCliente }))}>
                    Usar este
                  </button>
                </div>
              )}

              {/* Cadastro SEM endereco e um fato, e o formulario tem de dize-lo
                  aqui: sem isso o campo fica em branco e parece que a tela
                  falhou em buscar algo que, na verdade, nao existe. */}
              {form.local_do_atendimento === NO_CLIENTE && form.client_id && !enderecoDoCliente && (
                <p className="os-endereco-aviso">
                  {clienteDoForm?.nome ?? 'Este cliente'} não tem endereço no cadastro.
                  Escreva abaixo, ou complete a ficha em CRM › Clientes.
                </p>
              )}
              </Secao>

              <Secao icone="📅" titulo="Agenda e valor">
              {/* `flexWrap` porque sao tres campos: no celular eles quebram em
                  vez de ficarem com 60px cada um. */}
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                <Campo rotulo="Data agendada" style={{ flex: '1 1 140px' }}>
                  <input className="ios-input" type="date" value={paraCampoDeData(form.data_agendada)}
                    onChange={(e) => setForm({ ...form, data_agendada: e.target.value })} />
                </Campo>
                {/* Sem este campo, o horario combinado com o cliente nao tinha
                    onde ser escrito: a hora da visita so existia na coluna que
                    `/agenda/reorder` preenchia com 08:00, 09:00, 10:00... */}
                <Campo rotulo="Hora agendada" style={{ flex: '1 1 110px' }}>
                  <input className="ios-input" type="time" value={paraCampoDeData(form.hora_agendada, 'time')}
                    onChange={(e) => setForm({ ...form, hora_agendada: e.target.value })} />
                </Campo>
                <Campo rotulo="Valor (R$)" style={{ flex: '1 1 110px' }}>
                  <input className="ios-input" type="number" step="0.01" min="0" value={form.valor}
                    onChange={(e) => setForm({ ...form, valor: e.target.value })} />
                </Campo>
              </div>
              </Secao>

              <Secao icone="📝" titulo="Descrição">
              <Campo rotulo="Descrição do serviço">
                <textarea className="ios-input" rows={3} value={form.descricao_problema}
                  onChange={(e) => setForm({ ...form, descricao_problema: caixaDoPainel(e.target.value) })} />
              </Campo>
              </Secao>
            </div>
            {/* O rodape GRUDA no pe do quadro (`.ios-modal-rodape`). Com
                cinco secoes, Salvar ficava abaixo da dobra: quem preenchia os
                campos de cima e nao rolava ate o fim via um formulario sem
                botao nenhum. Era o mesmo problema do painel no topo da pagina
                de 07/10/2026 — resposta fora do campo de visao. */}
            <div className="ios-modal-rodape">
              <button type="button" className="ios-btn ios-btn-secondary"
                onClick={() => setForm(null)}>Cancelar</button>
              <button type="submit" className="ios-btn ios-btn-primary" disabled={salvando}>
                {salvando ? 'Salvando...' : form.id ? 'Salvar alterações' : 'Criar ordem'}
              </button>
            </div>
          </form>
        </Sobreposicao>
      )}

      {detalhe && (
        <Sobreposicao onFechar={() => setDetalhe(null)} largura={760}>
          <Detalhe
            dados={detalhe}
            tipos={tipos}
            onFechar={() => setDetalhe(null)}
            onConcluir={(dia) => concluir(detalhe.ordem, dia)}
            onReabrir={() => reabrir(detalhe.ordem)}
            podeReabrir={user?.perfil === 'admin'}
            ehTecnico={ehTecnico}
            onMudar={recarregarDetalhe}
            avisar={avisar}
          />
        </Sobreposicao>
      )}

      {toast && <Toast message={toast} />}
    </div>
  )
}

// ============================================================

/**
 * O detalhe da OS.
 *
 * `tipos` chega por PROP, e nao do escopo de cima: ele e estado de
 * `ServiceOrders`, e ler o nome solto aqui derrubava a tela inteira com
 * `ReferenceError: tipos is not defined` — tela BRANCA, e nao um campo vazio,
 * porque a excecao acontece durante a renderizacao e leva o React junto.
 *
 * Achado em 03/09/2026 clicando em "Abrir" no painel de producao: nenhuma
 * ordem de servico podia ser aberta, e sem abrir nao ha como CONCLUIR — que e
 * o ato que ativa a placa e de onde saem a primeira fatura e a vigencia do
 * contrato (clausulas 6.2, 12.2 e 13.1).
 */
function Detalhe({ dados, tipos, onFechar, onConcluir, onReabrir, podeReabrir, ehTecnico, onMudar, avisar }) {
  const { ordem, pendencias } = dados
  const encerrada = ENCERRADAS.includes(ordem.status)

  /**
   * INICIO DA COBRANCA — a data que a clausula 12.2 usa no pro rata.
   *
   * Ate 28/09/2026 nao havia campo: a ativacao era sempre o instante do
   * clique, e por isso nao havia como RECEBER uma base que ja existia. A
   * primeira empresa migrada (DRIVE) tinha dois carros instalados nove dias
   * antes de o cadastro chegar aqui — nove dias de mensalidade que se perdiam
   * em cada placa.
   *
   * Nasce preenchido com a data da MONTAGEM, que e quando o equipamento foi
   * para o carro. Na instalacao normal a montagem e do mesmo dia e o campo ja
   * mostra hoje — nada muda para quem conclui no dia. Quem recebe base antiga
   * ve a data real, vinda do proprio sistema, em vez de digitar de memoria.
   */
  const diaDaMontagem = String(ordem.montagem?.data_instalacao ?? '').slice(0, 10)
  const [ativadoEm, setAtivadoEm] = useState(diaDaMontagem)

  /**
   * O que ainda falta para esta ordem poder ser concluida.
   *
   * Vem de `GET /service-orders/:id/pendencias`, a MESMA conta que o servidor
   * faz ao receber o `finish` — entao o que esta escrito aqui e exatamente o
   * que a API recusaria.
   */
  const falta = pendencias && !pendencias.pode_concluir ? (pendencias.pendencias ?? []) : []
  const refDoQueFalta = useRef(null)
  const [piscando, setPiscando] = useState(false)

  /**
   * Clicar em "Concluir ordem" SEMPRE responde alguma coisa.
   *
   * Com pendencia, leva a pessoa ate a lista do que falta e a destaca por um
   * instante; o aviso de topo sozinho nao serve no celular, onde a pagina da
   * ordem tem milhares de pixels e o toast nasce fora da tela.
   */
  function tentarConcluir() {
    if (falta.length) {
      refDoQueFalta.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      setPiscando(true)
      setTimeout(() => setPiscando(false), 1400)
      return
    }
    onConcluir(podeDatar ? ativadoEm : '')
  }

  /**
   * O efeito vem da API (`GET /service-orders/tipos`), do mesmo catalogo que o
   * servidor usa — e nao de uma lista repetida aqui. Ordem antiga com
   * `tipo_servico` em texto livre ("Instalacao inicial") nao casa por chave e
   * simplesmente nao mostra o campo: o servidor continua gravando hoje, como
   * sempre fez. Esconder de menos seria pior que esconder demais, porque este
   * campo move dinheiro.
   */
  const iniciaCobranca = tipos.find((t) => t.chave === ordem.tipo_servico)?.efeito === 'nova'
  const podeDatar = !encerrada && !ehTecnico && iniciaCobranca

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <section className="ios-card" style={{ padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 20 }}>{ordem.numero_os ?? `OS #${ordem.id}`}</h2>
            <p style={{ margin: '4px 0 0', color: 'var(--color-text-secondary)', fontSize: 14 }}>
              {rotuloDeTipo(tipos, ordem.tipo_servico)} · {ordem.client?.nome ?? '—'}
              {ordem.vehicle?.placa ? ` · ${ordem.vehicle.placa}` : ''}
            </p>
          </div>
          <span className={`ios-badge ${COR_DO_STATUS[ordem.status] ?? 'ios-badge-gray'}`}>
            {String(ordem.status ?? '').replace(/_/g, ' ')}
          </span>
        </div>

        <dl style={{
          display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
          gap: 12, margin: '16px 0 0',
        }}>
          <Dado rotulo="Instalador" valor={ordem.installer?.nome} />
          <Dado rotulo="Agendada" valor={ordem.data_agendada
            ? `${dataBr(ordem.data_agendada)}${ordem.hora_agendada ? ` às ${ordem.hora_agendada}` : ''}`
            : '—'} />
          <Dado rotulo="Valor" valor={dinheiro(ordem.valor)} />
          <Dado rotulo="Concluída" valor={ordem.data_conclusao ? dataBr(ordem.data_conclusao) : '—'} />
        </dl>

        {/* O endereco saiu daqui: aparece em "Onde e com quem", junto do ponto. */}
      </section>

      <OndeIr ordem={ordem} />
      <ConjuntoMontado ordem={ordem} tipos={tipos} />

      {!encerrada && pendencias && (
        <section className="ios-card" style={{ padding: 16 }}>
          <h3 style={{
            margin: '0 0 8px', fontSize: 12, fontWeight: 700, letterSpacing: '.06em',
            textTransform: 'uppercase', color: 'var(--color-text-secondary)',
          }}>✅ Para concluir</h3>
          {pendencias.pode_concluir ? (
            <p style={{ margin: 0, fontSize: 14, color: 'var(--color-green)' }}>
              Nada pendente. A ordem pode ser concluída.
            </p>
          ) : (
            <ul style={{ margin: 0, paddingLeft: 20, fontSize: 14, display: 'grid', gap: 4 }}>
              {pendencias.pendencias.map((p) => <li key={p.chave}>{p.mensagem}</li>)}
            </ul>
          )}

          {/* O ATALHO PARA A MONTAGEM.
              A pendência "monte o conjunto antes de concluir" existe desde a
              v6.8.17 e mandava o técnico para uma tela que ele tinha de achar
              sozinho — e, achando, montava sem vínculo com esta ordem. Com o
              link, a montagem nasce amarrada à OS, e é por esse vínculo que a
              ativação comercial encontra a montagem certa no fechamento. */}
          {!ehTecnico && pendencias.pendencias.some((p) => p.chave === 'montagem') && (
            <Link
              className="ios-btn ios-btn-primary"
              style={{ marginTop: 12, display: 'inline-block', textDecoration: 'none' }}
              to={`/vehicle-assembly?os=${ordem.id}${ordem.vehicle_id ? `&veiculo=${ordem.vehicle_id}` : ''}`}
            >
              Montar o conjunto desta ordem
            </Link>
          )}
          {ehTecnico && pendencias.pendencias.some((p) => p.chave === 'montagem') && (
            <p style={{ margin: '10px 0 0', fontSize: 13, color: 'var(--color-text-secondary)' }}>
              Quem monta o conjunto é a gestão. Avise o escritório antes de sair para a instalação.
            </p>
          )}
        </section>
      )}

      {!encerrada && <OrdemDeServicoCampo ordem={ordem} aoMudar={onMudar} avisar={avisar} />}

      {encerrada && <RegistroDaOrdem ordem={ordem} />}

      {/* A CONVERSA DA ORDEM, para os dois lados.
       *
       * Pedido do dono em 06/10/2026: "o tecnico manda a mensagem dele, e o
       * auditor, admin, supervisor veem a mensagem e conseguem responder". Ate
       * entao os dois escreviam na MESMA caixa de observacao, e quem salvasse
       * por ultimo apagava o recado do outro sem aviso nenhum.
       *
       * Aparece tambem em ordem ENCERRADA, e de proposito: o resto do registro
       * do dia e imutavel (fotos, check-list, assinatura), mas perguntar sobre
       * o que foi feito e justamente o que se faz depois de concluida — e a
       * pergunta precisa ficar onde a resposta vai ser lida. */}
      <section className="ios-card" style={{ padding: 16 }}>
        <h3 style={TITULO_DE_BLOCO}>💬 Conversa da ordem</h3>
        <p style={{ margin: '0 0 10px', fontSize: 13, color: 'var(--color-text-secondary)', lineHeight: 1.5 }}>
          O que o técnico escreve em campo e a resposta do escritório — <strong>técnico à esquerda,
          escritório à direita</strong>. Cada mensagem fica com autor e hora, e nada aqui é apagado
          por quem escreve depois.
        </p>
        <ConversaDaOrdem ordemId={ordem.id} altura={340} />
      </section>

      {podeDatar && (
        <section className="ios-card" style={{ padding: 16 }}>
          <label className="ios-label" htmlFor="os-ativado-em">Início da cobrança</label>
          <input
            id="os-ativado-em"
            className="ios-input"
            type="date"
            value={paraCampoDeData(ativadoEm)}
            max={new Date().toISOString().slice(0, 10)}
            onChange={(e) => setAtivadoEm(e.target.value)}
            style={{ maxWidth: 220 }}
          />
          <p style={{ margin: '8px 0 0', fontSize: 13, color: 'var(--color-text-secondary)' }}>
            A partir desta data a placa entra na mensalidade, proporcional aos dias
            (cláusula 12.2 do contrato). Em branco, vale hoje.
            {diaDaMontagem && ` O equipamento foi instalado em ${dataBr(diaDaMontagem)}.`}
          </p>
        </section>
      )}

      {/* O QUE FALTA, ONDE O BOTAO ESTA.
          Relato do dono em 06/10/2026, no celular: "clico em Concluir ordem e
          o modal continua aberto, so saio em Cancelar". O botao estava
          `disabled` porque faltava check-list (13 de 15 no ANTES, 0 de 15 no
          DEPOIS) — e botao desabilitado nao responde NADA: sem clique, sem
          mensagem, sem pista. A lista do que falta existia, mas no TOPO de uma
          pagina de milhares de pixels, e no telefone ninguem rola de volta
          para ela. Era a mesma armadilha de "resposta fora do campo de visao".
          Agora a lista aparece TAMBEM aqui, colada no botao. */}
      {!encerrada && falta.length > 0 && (
        <div ref={refDoQueFalta} style={{
          border: `1px solid ${piscando ? 'var(--color-orange)' : 'var(--color-separator)'}`,
          background: piscando ? 'rgba(255,149,0,0.12)' : 'var(--color-surface-secondary)',
          borderRadius: 10, padding: '12px 14px', marginBottom: 10,
          transition: 'background .2s ease, border-color .2s ease',
        }}>
          <div style={{
            fontSize: 12, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase',
            color: 'var(--color-orange)', marginBottom: 6,
          }}>Falta para concluir</div>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14 }}>
            {falta.map((p) => <li key={p.chave} style={{ marginBottom: 3 }}>{p.mensagem}</li>)}
          </ul>
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button className="ios-btn ios-btn-secondary" onClick={onFechar}>Fechar</button>
        {encerrada && podeReabrir && (
          <button className="ios-btn ios-btn-secondary" onClick={onReabrir}>
            Reabrir ordem
          </button>
        )}
        {/* NAO fica mais `disabled`: clique que nao faz nada e indistinguivel
            de tela travada. Com pendencia, o clique leva a pessoa ate a lista
            e a destaca; sem pendencia, conclui e o modal fecha. */}
        {!encerrada && (
          <button className="ios-btn ios-btn-primary" onClick={tentarConcluir}>
            Concluir ordem
          </button>
        )}
      </div>
    </div>
  )
}

/** Rotulo e cor de cada estado do check-list — o mesmo vocabulario do painel
 *  de campo (`ESTADOS` em OrdemDeServicoCampo): 1 OK, 0 Falha, 2 N/A. */
const ESTADO_DO_CHECKLIST = {
  1: { rotulo: 'OK', cor: 'var(--color-green)' },
  0: { rotulo: 'Falha', cor: 'var(--color-red)' },
  2: { rotulo: 'N/A', cor: 'var(--color-text-secondary)' },
}

/** Uma passagem do check-list, como ficou registrada. Declarada FORA do
 *  componente: funcao-componente criada dentro do render perde o estado a cada
 *  desenho, e o lint do projeto reprova (react-hooks/static-components). */
function ListaDoChecklist({ titulo, linhas }) {
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{
        fontSize: 11.5, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase',
        color: 'var(--color-text-secondary)', marginBottom: 6,
      }}>{titulo} · {linhas.length} {linhas.length === 1 ? 'item' : 'itens'}</div>
      {linhas.length === 0 ? (
        <p style={{ margin: 0, fontSize: 13, color: 'var(--color-text-secondary)' }}>Não preenchido.</p>
      ) : (
        <ul style={{ margin: 0, padding: 0, listStyle: 'none', fontSize: 13 }}>
          {linhas.map((c) => {
            const e = ESTADO_DO_CHECKLIST[Number(c.status)] ?? ESTADO_DO_CHECKLIST[2]
            return (
              <li key={c.id} style={{ display: 'flex', gap: 8, padding: '3px 0', alignItems: 'baseline' }}>
                <span style={{ color: e.cor, fontWeight: 700, flexShrink: 0, minWidth: 38 }}>{e.rotulo}</span>
                <span style={{ overflowWrap: 'anywhere' }}>
                  {c.item}{c.observacao ? ` — ${c.observacao}` : ''}
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

/**
 * O QUE FICOU REGISTRADO, numa ordem encerrada.
 *
 * Ate 06/10/2026 esta tela dizia "o check-list, as fotos e a assinatura ficam
 * como foram registrados no dia" — e nao mostrava nenhum dos tres. O painel de
 * campo (`OrdemDeServicoCampo`) so aparece em ordem ABERTA, de proposito:
 * ordem fechada nao se edita. So que conferir nao e editar, e e justamente
 * depois de concluida que alguem vai olhar.
 *
 * O relato que trouxe isto: "entrei na auditoria para ver a OS que simulei
 * como tecnico no celular, mas a assinatura nao apareceu". Ela estava salva —
 * o arquivo existe e a API o entrega. Faltava a tela pedir.
 *
 * Tudo aqui e LEITURA: sem remover foto, sem marcar item, sem substituir
 * assinatura. Para mexer, a porta e Reabrir, que exige motivo e deixa rastro.
 */
function RegistroDaOrdem({ ordem }) {
  /* O QUE ESTA AMPLIADO.
   *
   * Pedido do dono em 06/10/2026, olhando a auditoria de uma ordem concluida:
   * "preciso conseguir visualizar a foto quando clico nela". A miniatura de
   * 150px e indice, nao prova: o para-choque amassado, a etiqueta do
   * rastreador e o chicote ligado so se enxergam em tamanho real. A assinatura
   * entra junto pelo mesmo motivo — e um traco fino num quadro largo. */
  const [ampliada, setAmpliada] = useState(null)
  const fotos = ordem.photos ?? []
  const checklists = ordem.checklists ?? []
  const itens = ordem.items ?? []
  const antes = checklists.filter((c) => c.momento !== 'depois')
  const depois = checklists.filter((c) => c.momento === 'depois')
  return (
    <section className="ios-card" style={{ padding: 16 }}>
      <h3 style={TITULO_DE_BLOCO}>📎 O que ficou registrado</h3>
      <p style={{ margin: '0 0 14px', fontSize: 14, color: 'var(--color-text-secondary)' }}>
        Ordem {ordem.status === 'concluida' ? 'concluída' : 'cancelada'}: isto é o registro do
        dia, e não se edita. Para mexer, reabra a ordem — o motivo fica na auditoria.
      </p>

      {ordem.assinatura && (
        <div style={{ marginBottom: 16 }}>
          <div style={{
            fontSize: 11.5, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase',
            color: 'var(--color-text-secondary)', marginBottom: 6,
          }}>Assinatura{ordem.assinatura_nome ? ` de ${ordem.assinatura_nome}` : ''}</div>
          <ImagemDaApi url={`/service-orders/${ordem.id}/assinatura`}
            alt={`Assinatura de ${ordem.assinatura_nome || 'quem recebeu'}`}
            aoAmpliar={(src) => setAmpliada({
              src,
              legenda: `Assinatura de ${ordem.assinatura_nome || 'quem recebeu'}`,
            })} />
        </div>
      )}
      {!ordem.assinatura && ordem.assinatura_nome && (
        <p style={{ margin: '0 0 16px', fontSize: 14 }}>
          Assinada por <strong>{ordem.assinatura_nome}</strong> — sem imagem gravada.
        </p>
      )}

      {fotos.length > 0 && (
        <div style={{ marginBottom: 16 }}>
          <div style={{
            fontSize: 11.5, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase',
            color: 'var(--color-text-secondary)', marginBottom: 6,
          }}>Fotos · {fotos.length}</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            {fotos.map((f) => (
              <div key={f.id} style={{ width: 150 }}>
                <ImagemDaApi url={`/service-orders/${ordem.id}/photos/${f.id}`}
                  alt={f.descricao || 'Foto da instalação'} altura={110}
                  aoAmpliar={(src) => setAmpliada({
                    src,
                    legenda: [f.momento, f.descricao || dataBr(f.created_at)].filter(Boolean).join(' · '),
                  })} />
                <div style={{ fontSize: 11, color: 'var(--color-text-secondary)', marginTop: 4 }}>
                  {f.momento ? `${f.momento} · ` : ''}{f.descricao || dataBr(f.created_at)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {itens.length > 0 && (
        <div style={{ marginBottom: 16 }}>
          <div style={{
            fontSize: 11.5, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase',
            color: 'var(--color-text-secondary)', marginBottom: 6,
          }}>Itens e peças</div>
          <ul style={{ margin: 0, padding: 0, listStyle: 'none', fontSize: 14 }}>
            {itens.map((i) => (
              <li key={i.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '3px 0' }}>
                <span style={{ overflowWrap: 'anywhere' }}>
                  {i.descricao}{Number(i.quantidade) > 1 ? ` · ${i.quantidade}x` : ''}
                </span>
                <span style={{ flexShrink: 0 }}>{dinheiro(i.valor)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {checklists.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>
          <ListaDoChecklist titulo="Check-list antes" linhas={antes} />
          <ListaDoChecklist titulo="Check-list depois" linhas={depois} />
        </div>
      )}

      {ampliada && (
        <VisorDeImagem src={ampliada.src} legenda={ampliada.legenda}
          aoFechar={() => setAmpliada(null)} />
      )}
    </section>
  )
}

/**
 * Para onde o tecnico vai, e com quem fala (22/09/2026).
 *
 * O ponto de instalacao existia na OS e so a gestao o via: a lista de pontos e
 * fechada ao tecnico, porque traz o que a empresa paga a cada ponto. O detalhe
 * traz so o que serve para chegar. Telefone vira link — no celular, um toque liga.
 */
function OndeIr({ ordem }) {
  const p = ordem.installation_point
  const tel = (t) => (t ? <a href={`tel:${String(t).replace(/\D/g, '')}`}>{t}</a> : null)
  const enderecoDoPonto = p
    ? [p.endereco, [p.cidade, p.estado].filter(Boolean).join('/')].filter(Boolean).join(' — ')
    : ''
  return (
    <section className="ios-card" style={{ padding: 16 }}>
      <h3 style={TITULO_DE_BLOCO}>📍 Onde e com quem</h3>

      {/* O PONTO E O MAPA, numa linha só.
          Pedido do dono em 06/10/2026: "implementar o mapa quando tiver que
          mostrar o endereço na OS; o endereço do ponto e o ponto de instalação
          podem ficar em uma linha só, e nas linhas abaixo as demais
          informações como estão".
          O técnico que abre a ordem no celular quer saber PARA ONDE IR antes
          de qualquer outra coisa — e endereço escrito é uma instrução, mapa é
          um lugar. A coordenada vem do cadastro do ponto, resolvida uma vez
          quando o endereço foi salvo (ver `services/geocodificacao.ts`). */}
      {p && (
        <div style={{ marginBottom: 14 }}>
          <dl style={{ ...GRADE, marginBottom: 12 }}>
            <Dado rotulo="Ponto de instalação" valor={p.nome} />
            <Dado rotulo="Endereço do ponto" valor={enderecoDoPonto} />
          </dl>
          {/* O mapa fica ABAIXO do endereço e na largura inteira — a ordem que
              o dono escolheu em 06/10/2026, olhando o celular: primeiro o nome
              do ponto, depois o endereço escrito, depois o lugar desenhado.
              Lado a lado, como estava, o mapa competia com o texto e no
              telefone a coluna ficava estreita demais para os dois. */}
          <MapaDoEndereco
            latitude={p.latitude} longitude={p.longitude}
            titulo={p.nome} endereco={enderecoDoPonto} altura={220} cor="#0FA3A3"
          />
        </div>
      )}

      {/* O ATENDIMENTO NO CLIENTE, com o mesmo desenho do ponto.
          Pedido do dono em 07/10/2026, com os dois prints lado a lado: "o mapa
          está em alguns, mas não em todos; tem que ficar que nem esse segundo".
          Até aqui a coordenada só existia para o PONTO DE INSTALAÇÃO — e é na
          ordem atendida no cliente que o desenho vale mais: para a oficina
          parceira o técnico já sabe ir; para "AV. DUQUE DE CAXIAS, 455 — EM
          FRENTE AO POSTO", não. A coordenada vem de `service_orders.latitude`,
          resolvida quando o endereço foi gravado (ver
          `modules/service-orders/mapa-do-atendimento.ts`). */}
      {!p && ordem.endereco && (
        <div style={{ marginBottom: 14 }}>
          <dl style={{ ...GRADE, marginBottom: 12 }}>
            <Dado rotulo="Atendimento" valor={ordem.endereco} />
          </dl>
          <MapaDoEndereco
            latitude={ordem.latitude} longitude={ordem.longitude}
            titulo={ordem.client?.nome} endereco={ordem.endereco} altura={220}
          />
        </div>
      )}

      <dl style={GRADE}>
        {p?.responsavel && <Dado rotulo="Responsável no ponto" valor={p.responsavel} />}
        {p?.telefone && <Dado rotulo="Telefone do ponto" valor={tel(p.telefone)} />}
        {!p && !ordem.endereco && <Dado rotulo="Atendimento" valor="No cliente — endereço não informado" />}
        <Dado rotulo="Cliente" valor={ordem.client?.nome} />
        {ordem.client?.telefone && <Dado rotulo="Telefone do cliente" valor={tel(ordem.client.telefone)} />}
        <Dado rotulo="Veículo"
          valor={[ordem.vehicle?.placa, ordem.vehicle?.marca, ordem.vehicle?.modelo].filter(Boolean).join(' · ')} />
        <DesenhoDoVeiculo veiculo={ordem.vehicle} />
      </dl>
      {ordem.descricao_problema && (
        <p style={{ margin: '12px 0 0', fontSize: 14 }}>{ordem.descricao_problema}</p>
      )}
    </section>
  )
}

/**
 * O conjunto que a gestao montou — o tecnico CONFERE, nao monta.
 *
 * Decisao do dono (22/09/2026): montar e da gestao, em Montar Veiculo; o
 * tecnico recebe os dados para validar em campo. O IMEI da tela e o que a
 * plataforma vai rastrear — instalar outro aparelho deixa a placa ativa e
 * cobrando com um rastreador que nunca reporta.
 */
function ConjuntoMontado({ ordem, tipos }) {
  const m = ordem.montagem
  const exige = ['instalacao', 'troca_equipamento'].includes(ordem.tipo_servico)
  if (!m && !exige) return null
  const tipo = tipos.find((t) => t.chave === ordem.tipo_servico)
  return (
    <section className="ios-card" style={{ padding: 16 }}>
      <h3 style={TITULO_DE_BLOCO}>🔧 Conjunto montado</h3>
      {!m ? (
        <p style={{ margin: 0, fontSize: 14, color: 'var(--color-orange, #FF9500)' }}>
          Ainda não há conjunto montado para esta placa. {tipo?.rotulo ?? 'Esta ordem'} precisa do
          rastreador e do chip montados pela gestão antes da instalação.
        </p>
      ) : (
        <>
          <dl style={GRADE}>
            <Dado rotulo="IMEI do rastreador" valor={m.device?.imei} />
            <Dado rotulo="Modelo" valor={[m.device?.fabricante, m.device?.modelo].filter(Boolean).join(' ')
              ? <Chip cor="blue">📟 {[m.device?.fabricante, m.device?.modelo].filter(Boolean).join(' ')}</Chip> : null} />
            <Dado rotulo="ICCID do chip" valor={m.chip?.iccid ?? 'sem chip'} />
            <Dado rotulo="Linha · operadora" valor={(m.chip?.linha || m.chip?.operadora)
              ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  {m.chip?.linha && <span>{m.chip.linha}</span>}
                  {/* A pastilha segue a cor da operadora, como na tela de Chips:
                      Claro vermelho, TIM azul, Vivo roxo. Roxo para todas
                      dizia so "isto e uma operadora", que o rotulo ao lado ja
                      dizia. (`utils/corDaOperadora.js`) */}
                  {m.chip?.operadora && (
                    <Chip cor={corDaOperadora(m.chip.operadora)}>📡 {m.chip.operadora}</Chip>
                  )}
                </span> : null} />
            {m.device?.local_instalacao && <Dado rotulo="Local de instalação" valor={m.device.local_instalacao} />}
            <Dado rotulo="Montado em" valor={dataBr(m.data_instalacao)} />
          </dl>
          {m.device?.info_instalacao && (
            <p style={{ margin: '12px 0 0', fontSize: 14 }}>{m.device.info_instalacao}</p>
          )}
          <p style={{ margin: '12px 0 0', fontSize: 13, color: 'var(--color-text-secondary)' }}>
            Confira o IMEI e o ICCID com a etiqueta do equipamento antes de instalar. Se não
            baterem, não instale: avise o escritório.
          </p>
        </>
      )}
    </section>
  )
}

const TITULO_DE_BLOCO = {
  margin: '0 0 10px', fontSize: 12, fontWeight: 700, letterSpacing: '.06em',
  textTransform: 'uppercase', color: 'var(--color-text-secondary)',
}
const GRADE = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12, margin: 0 }

/**
 * O DESENHO do veículo, na coluna que sobrava vazia ao lado dele.
 *
 * A grade de "Onde e com quem" termina na linha do veículo e deixa uma coluna
 * inteira em branco à direita — o dono circulou esse vazio no print de
 * 06/10/2026 e pediu o ícone ali, em escala maior, com a informação toda no
 * lugar onde já estava. Por isso isto é uma CÉLULA irmã do campo Veículo, e
 * não um enfeite dentro dele: nada do texto se mexe.
 *
 * O mesmo ícone de 14px que a lista de ordens usa no chip, aqui em 64px —
 * quem abre a ordem vê de relance se vai atender uma moto, um caminhão ou um
 * carro, e em que cor, antes de ler qualquer palavra. A forma vem do tipo
 * cadastrado e a cor da cor cadastrada (`components/IconeDoVeiculo.jsx`).
 *
 * Sem veículo na ordem não há desenho — e a célula some, em vez de mostrar uma
 * silhueta genérica que afirmaria um carro que ninguém cadastrou.
 */
function DesenhoDoVeiculo({ veiculo }) {
  if (!veiculo) return null
  const tipo = rotuloDoTipo(veiculo)
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-start' }}>
      <IconeDoVeiculo veiculo={veiculo} tamanho={76}
        title={[tipo, veiculo.cor].filter(Boolean).join(' · ') || 'Veículo'} />
    </div>
  )
}

function Dado({ rotulo, valor }) {
  return (
    <div>
      <dt style={{
        fontSize: 11, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase',
        color: 'var(--color-text-secondary)',
      }}>{rotulo}</dt>
      <dd style={{ margin: '2px 0 0', fontSize: 15 }}>{valor || '—'}</dd>
    </div>
  )
}

/**
 * Uma linha "Rotulo: valor" do cartao da lista.
 *
 * Nunca vaza da coluna (corta com reticencias) e nunca some: o valor ausente
 * vira "—" para que todos os cartoes da faixa tenham a mesma altura. Antes,
 * instalador e data eram condicionais, e a ordem sem instalador desenhava um
 * cartao mais curto — numa lista em grade isso vira uma faixa escalonada.
 */
function LinhaDeTexto({ rotulo, valor }) {
  return (
    <div style={{ fontSize: 13, display: 'flex', gap: 5, minWidth: 0, marginTop: 2 }} title={valor || undefined}>
      <span style={{ color: 'var(--color-text-tertiary)', flexShrink: 0 }}>{rotulo}:</span>
      <span style={{
        color: 'var(--color-text-secondary)',
        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0,
      }}>{valor || '—'}</span>
    </div>
  )
}

/** Chip de atributo colorido por tipo — mesma linguagem das outras telas. */
const CHIP_CORES_OS = {
  blue: { cor: 'var(--color-blue)', fundo: 'rgba(0,122,255,0.10)' },
  purple: { cor: 'var(--color-purple)', fundo: 'rgba(175,82,222,0.12)' },
  green: { cor: 'var(--color-green)', fundo: 'rgba(52,199,89,0.14)' },
  // Vermelho, laranja e amarelo entraram em 06/10/2026 com a cor da operadora
  // (Claro, Arqia, Oi). Faltando a cor, `Chip` cai no azul SEM avisar — e a
  // pastilha da Claro sairia azul, que e exatamente a cor da TIM.
  red: { cor: 'var(--color-red)', fundo: 'rgba(255,59,48,0.12)' },
  orange: { cor: 'var(--color-orange)', fundo: 'rgba(255,149,0,0.14)' },
  yellow: { cor: '#9a7400', fundo: 'rgba(255,204,0,0.20)' },
  gray: { cor: 'var(--color-text-secondary)', fundo: 'var(--color-surface-tertiary)' },
}
function Chip({ cor = 'blue', titulo, children }) {
  const c = CHIP_CORES_OS[cor] || CHIP_CORES_OS.blue
  return (
    <span title={titulo} style={{
      display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 9px',
      borderRadius: 999, fontSize: 12, fontWeight: 600, color: c.cor, background: c.fundo, whiteSpace: 'nowrap',
      // `flexShrink: 0`: na linha de chips do cartao (que e `nowrap`), sem isto
      // o navegador aperta a pilula e o texto sai por baixo da borda arredondada
      // em vez de o chip inteiro ser cortado pelo `overflow` do cartao.
      flexShrink: 0,
    }}>{children}</span>
  )
}

/**
 * `obrigatorio` marca o rotulo, e nao e enfeite: dos dez campos do formulario
 * so DOIS impedem salvar (tipo e cliente), e ate 09/10/2026 nada na tela dizia
 * quais. Quem descobre a exigencia pelo navegador recusando o Salvar aprende
 * a preencher tudo por via das duvidas — e "tudo" aqui inclui escolher um
 * ponto de instalacao numa ordem que vai ser atendida no cliente.
 */
function Campo({ rotulo, ajuda, obrigatorio, children, style }) {
  return (
    <div style={style}>
      <label className="ios-input-label" style={{ display: 'block', marginBottom: 4 }}>
        {rotulo}
        {obrigatorio && <span className="ios-rotulo-obrigatorio" aria-hidden="true"> *</span>}
      </label>
      {children}
      {ajuda && (
        <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--color-text-secondary)' }}>{ajuda}</p>
      )}
    </div>
  )
}

/**
 * Secao do formulario: icone acima de uma caixa cinza, o mesmo padrao das
 * outras telas (Clientes, Rastreadores...). Agrupa Campos relacionados para a
 * ordem de servico nao ser uma pilha unica de dez campos.
 */
function Secao({ icone, titulo, children }) {
  return (
    <div>
      <div className="ios-list-header" style={{ paddingLeft: 4, marginBottom: 6 }}>{icone} {titulo}</div>
      <div style={{
        background: 'var(--color-surface-secondary)', borderRadius: 'var(--radius-md)',
        padding: 14, display: 'flex', flexDirection: 'column', gap: 12,
      }}>
        {children}
      </div>
    </div>
  )
}

/**
 * `overflowY: auto` no overlay, e não no filho: `.ios-modal-overlay` é flex, e
 * um filho mais alto que o contêiner tem o topo cortado e inalcançável por
 * rolagem. Já aconteceu no cadastro da empresa.
 */
function Sobreposicao({ children, onFechar, largura = 560 }) {
  return (
    <div
      className="ios-modal-overlay"
      onClick={(e) => { if (e.target === e.currentTarget) onFechar() }}
      style={{
        display: 'block', position: 'fixed', inset: 0, zIndex: 1000,
        overflowY: 'auto', background: 'rgba(0,0,0,0.45)', padding: '24px 16px',
      }}
    >
      <div style={{ maxWidth: largura, margin: '0 auto' }} onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  )
}
