import { useState, useEffect, useCallback, useRef } from 'react'
import CrudPage from '../components/CrudPage'
import VincularChips from '../components/VincularChips'
import IconeDoChip from '../components/IconeDoChip'
import FichaDoChip from '../components/FichaDoChip'
import { corDaOperadora } from '../utils/corDaOperadora'
import { STATUS_FILTERS_CHIPS } from '../utils/statusFilters'
import { Toast } from '../utils/ui'
import api from '../services/api'

const columns = [
  // O ICCID vem PRIMEIRO porque a primeira coluna nao e so a primeira coluna:
  // ela e o TITULO do cartao e o rotulo que a confirmacao de excluir/inativar
  // mostra. `linha` ocupava esse lugar e e OPCIONAL no cadastro (so o ICCID e
  // obrigatorio), entao chip sem linha gravada caia no `#id` — o numero
  // interno que nao aparece em lugar nenhum da lista, e que e exatamente o
  // defeito que o rotulo pela primeira coluna existe para evitar. O ICCID
  // existe em todo chip e e o que se confere digito a digito contra o aparelho
  // (e o que o clique no titulo copia).
  // O ICCID e um numero de 20 digitos sem rotulo nenhum no cartao, e em
  // 06/10/2026 o dono perguntou, olhando a tela: "o que representa aquele
  // numero?". O desenho do SIM a esquerda responde de relance, e o `title`
  // diz o nome por extenso quando o mouse passa.
  {
    key: 'iccid', label: 'ICCID',
    iconeDoTitulo: (item) => (
      <IconeDoChip chip={item} tamanho={18}
        title="ICCID — o número de série do chip, impresso no corpo do SIM" />
    ),
  },
  { key: 'linha', label: 'Linha' },
  // Chips por tipo de informacao: operadora (roxo, quem transmite) e pacote de
  // dados (verde, a franquia) — mesma linguagem de Clientes/Veiculos. ICCID e
  // valor seguem em texto, que e onde se conferem digito a digito.
  // A pastilha da operadora muda de cor COM a operadora: Claro vermelho, TIM
  // azul, Vivo roxo, Algar verde, Arqia laranja. Ate 06/10/2026 eram todas
  // roxas — numa lista de 166 chips a cor nao dizia nada, e descobrir de quem
  // era a linha exigia ler palavra por palavra. Revendedor (Chip Max,
  // TrackMax) fica cinza: ele vende o chip, nao transmite nada.
  { key: 'operadora', label: 'Operadora', chip: (item) => corDaOperadora(item.operadora), chipIcone: '📡' },
  { key: 'fornecedor', label: 'Fornecedor' },
  { key: 'valor', label: 'Valor', money: true },
  { key: 'pacote_dados', label: 'Pacote Dados', chip: 'green', chipIcone: '📦' },
  // Em que rastreador este chip esta. Vem da listagem (rastreador_imei); sem
  // esta coluna o vinculo ficaria gravado e invisivel.
  { key: 'rastreador_imei', label: 'Rastreador' },
  { key: 'status', label: 'Status' },
]
// Nenhuma coluna saiu ao passar para grade, e isso foi decisao e nao inercia:
// `columns` alimenta TAMBEM o CSV do botao Exportar (CrudPage monta a planilha
// a partir desta lista). Tirar `fornecedor` ou `valor` — os dois candidatos
// obvios, porque sao os que menos pesam na operacao do dia — deixaria de fora
// da planilha justo o par com que se confere a fatura do fornecedor de chips,
// e sem nenhum aviso de que faltou algo.

/**
 * Seletores acima da tabela. `optionsKey` e o nome da lista em /chips/facets.
 *
 * Operadora e fornecedor sao texto livre no cadastro: o mesmo fornecedor
 * aparece como TRACK MAX e TRACKMAX. O backend agrupa as grafias, entao cada
 * opcao aqui ja traz todos os chips daquele fornecedor, e nao so os de uma
 * das grafias.
 *
 * Status repete os cartoes contadores de proposito: os dois escrevem o MESMO
 * filtro, entao escolher pelo cartao marca a lista suspensa e vice-versa —
 * com a diferenca de que a lista mostra tambem status fora dos quatro
 * cartoes, se houver algum no banco.
 */
const FILTROS_DE_VALOR = [
  { key: 'operadora', label: 'Operadora', optionsKey: 'operadoras' },
  { key: 'fornecedor', label: 'Fornecedor', optionsKey: 'fornecedores' },
  { key: 'pacote_dados', label: 'Pacote', optionsKey: 'pacotes' },
  { key: 'status', label: 'Status', optionsKey: 'status', sempreVisivel: true },
]

export default function Chips() {
  const [vincularAberto, setVincularAberto] = useState(false)
  /** O chip aberto na ficha de leitura. */
  const [vendo, setVendo] = useState(null)
  /* A porta para o formulario de edicao, que vive DENTRO da CrudPage — o lapis
     do cartao nao existe mais (`editarSoNaFicha`), entao o caminho antigo das
     fichas (clicar no `[data-editar]` pelo DOM) nao teria onde clicar. */
  const abrirEdicao = useRef(null)
  const [operadoras, setOperadoras] = useState([])
  const [fornecedores, setFornecedores] = useState([])
  const [pacotes, setPacotes] = useState([])
  const [apns, setApns] = useState([])

  /**
   * Cadastro onde o proprio nome e o valor gravado no chip.
   *
   * `chips.operadora`, `fornecedor` e `pacote_dados` sao colunas de TEXTO, nao
   * chaves estrangeiras: o seletor guarda o nome.
   */
  const buscarPorNome = useCallback(async (caminho) => {
    const r = await api.get(caminho)
    return (r.data.data || []).map(i => ({ value: i.nome, label: i.nome }))
  }, [])

  /** Pacotes guardam tambem o valor, para preencher o campo Valor junto. */
  const buscarPacotes = useCallback(async () => {
    const r = await api.get('/pacotes-mb')
    return (r.data.data || []).map(p => ({
      value: p.nome,
      label: p.valor ? `${p.nome} — R$ ${Number(p.valor).toFixed(2)}` : p.nome,
      valor: p.valor,
    }))
  }, [])

  /**
   * APN guarda o ENDERECO (`trackmax.br`), nao o apelido do cadastro
   * (`CHIPMAX`): e o endereco que o rastreador precisa para conectar, e e ele
   * que a coluna `chips.apn` sempre guardou.
   */
  const buscarApns = useCallback(async () => {
    const r = await api.get('/apns')
    return (r.data.data || []).map(a => ({
      value: a.apn,
      label: a.nome && a.nome !== a.apn ? `${a.apn} (${a.nome})` : a.apn,
    }))
  }, [])

  useEffect(() => {
    buscarPorNome('/operadoras').then(setOperadoras).catch(() => {})
    buscarPorNome('/fornecedores').then(setFornecedores).catch(() => {})
    buscarPacotes().then(setPacotes).catch(() => {})
    buscarApns().then(setApns).catch(() => {})
  }, [buscarPorNome, buscarPacotes, buscarApns])

  const formFields = [
    // Padrao internacional sem separador. A mascara antiga gravava
    // "(11) 98755-2412", que nao serve para discar nem para casar com a
    // plataforma — e faz o mesmo numero parecer dois quando escrito diferente.
    // `soDigitos` recusa a tecla nao numerica na hora; o servidor confere de
    // novo, porque a tela pode ser contornada.
    {
      key: 'linha', label: 'Linha', soDigitos: true, maxLength: 13,
      secao: 'Identificação', secaoIcone: '🔢',
      placeholder: '5511999998877',
      ajuda: 'Código do país + DDD + número, só dígitos. Máximo 13.',
    },
    {
      key: 'iccid', label: 'ICCID', required: true, soDigitos: true, maxLength: 20,
      secao: 'Identificação',
      ajuda: 'Só dígitos. Máximo 20.',
    },
    {
      key: 'operadora', label: 'Operadora', type: 'select', options: operadoras,
      secao: 'Conexão', secaoIcone: '📡',
      criarOpcao: {
        rotulo: '+ Não está na lista? Criar operadora...',
        titulo: 'Nova operadora',
        ajuda: 'Entra no cadastro de Operadoras e ja fica escolhida aqui.',
        campos: [{ key: 'nome', label: 'Operadora', required: true, placeholder: 'Ex: CHIP MAX' }],
        criar: async (dados) => {
          await api.post('/operadoras', dados)
          setOperadoras(await buscarPorNome('/operadoras'))
          return dados.nome
        },
      },
    },
    { key: 'multioperadora', label: 'Multioperadora', type: 'select', secao: 'Conexão', options: [
      { value: '0', label: 'Não' },
      { value: '1', label: 'Sim' },
    ]},
    {
      key: 'apn', label: 'APN', type: 'select', options: apns,
      secao: 'Conexão',
      criarOpcao: {
        rotulo: '+ Não está na lista? Criar APN...',
        titulo: 'Nova APN',
        // Dois campos porque o cadastro exige os dois: o apelido para achar na
        // lista, e o endereco em si, que e o que vai para o rastreador.
        ajuda: 'Entra no cadastro de APNs e ja fica escolhida aqui.',
        campos: [
          { key: 'nome', label: 'Apelido', required: true, placeholder: 'Ex: CHIPMAX' },
          { key: 'apn', label: 'Endereço', required: true, placeholder: 'Ex: trackmax.br', caixa: 'baixa' },
        ],
        criar: async (dados) => {
          await api.post('/apns', dados)
          setApns(await buscarApns())
          return dados.apn
        },
      },
    },
    {
      key: 'fornecedor', label: 'Fornecedor', type: 'select', options: fornecedores,
      secao: 'Fornecimento', secaoIcone: '📦',
      criarOpcao: {
        rotulo: '+ Não está na lista? Criar fornecedor...',
        titulo: 'Novo fornecedor',
        ajuda: 'Entra no cadastro de Fornecedores e ja fica escolhido aqui.',
        campos: [{ key: 'nome', label: 'Fornecedor', required: true, placeholder: 'Ex: TRACKMAX' }],
        criar: async (dados) => {
          await api.post('/fornecedores', dados)
          setFornecedores(await buscarPorNome('/fornecedores'))
          return dados.nome
        },
      },
    },
    { key: 'valor', label: 'Valor', type: 'number', secao: 'Fornecimento' },
    {
      key: 'pacote_dados', label: 'Pacote de Dados', type: 'select', options: pacotes,
      secao: 'Fornecimento',
      // O pacote sabe quanto custa, entao escolhe-lo preenche o Valor —
      // SO SE estiver vazio. Quem digitou um valor diferente do tabelado tinha
      // motivo (desconto, contrato antigo), e sobrescrever apagaria isso sem
      // avisar.
      aoEscolher: (nome, atual) => {
        if (atual.valor !== undefined && atual.valor !== null && String(atual.valor) !== '') return null
        const p = pacotes.find(o => o.value === nome)
        return p?.valor ? { valor: p.valor } : null
      },
      criarOpcao: {
        rotulo: '+ Não está na lista? Criar pacote...',
        titulo: 'Novo pacote de dados',
        ajuda: 'Entra no cadastro de Pacotes MB e ja fica escolhido aqui.',
        campos: [
          { key: 'nome', label: 'Pacote', required: true, placeholder: 'Ex: 20MB COMPARTILHADO' },
          { key: 'valor', label: 'Valor mensal', placeholder: 'Ex: 8.99', caixa: 'original' },
        ],
        criar: async (dados) => {
          await api.post('/pacotes-mb', dados)
          setPacotes(await buscarPacotes())
          return dados.nome
        },
      },
    },
  ]
  const [aviso, setAviso] = useState('')

  /**
   * Desvincular o chip do rastreador.
   *
   * `DELETE /chips/:id/vinculo` existia e nenhuma tela o chamava — havia como
   * VINCULAR (o botao do cabecalho) e nao havia como desfazer. Chip que sai do
   * aparelho para outro ficava preso ao antigo, e a coluna Rastreador passava
   * a mentir. Achado em 25/08/2026 pela guarda de contrato de rotas.
   */
  const acoesDeLinha = [
    {
      chave: 'ver',
      /* "Ficha", e nao o desenho do SIM que esteve aqui algumas horas no
         mesmo dia (09/10/2026). O pedido anterior — "em chip o icone pra ver
         pode ser um chip" — foi atendido enquanto o botao era um quadrado
         AZUL de 32x32 onde so cabia um glifo. O botao padrao cabe a palavra,
         e ela diz o que o icone so sugeria. */
      rotulo: 'Ficha',
      // A ESQUERDA das outras: olhar vem antes de mexer.
      antesDoEditar: true,
      titulo: 'Ver a ficha do chip',
      cor: 'var(--color-blue)',
      // `soLeitura`: abre um quadro e nao muda nada — recarregar a lista aqui
      // seria uma consulta a mais sem nada ter mudado.
      soLeitura: true,
      aoClicar: (item) => { setVendo(item) },
    },
    {
      chave: 'desvincular',
      rotulo: 'Desvincular',
      titulo: 'Desvincular o chip do rastreador',
      cor: 'var(--color-orange)',
      // So aparece onde HA vinculo: botao que nao faz nada em 90% das linhas
      // ensina a ignorar a coluna inteira.
      aparece: (item) => Boolean(item.rastreador_imei),
      aoClicar: (item) => api.delete(`/chips/${item.id}/vinculo`),
    },
  ]

  return (
    <>
    <CrudPage
      title="Chips"
      pageIcon="📶"
      pageColor="pink"
      endpoint="/chips"
      // GRADE de cartoes, e nao uma faixa de largura cheia por chip: o que um
      // chip tem para mostrar e curto (ICCID, linha, operadora, pacote, valor),
      // entao numa faixa de 1.200px o texto parava no terco da esquerda e
      // sobrava meia tela de branco ate os botoes. Mesmo desenho de Vendedores,
      // Suporte e Clientes.
      //
      // Os 340px saem de medir a linha que NAO pode quebrar: o titulo e o ICCID
      // com 20 digitos (~155px em 15px negrito) e ao lado dele vai o badge de
      // status ("Disponivel", ~100px com o vao) — ~255px —, e o cartao ainda
      // gasta ~34px em padding e na borda colorida do status. Abaixo de ~295px
      // o ICCID comeca a quebrar no meio, e ele e exatamente o numero que se
      // confere digito a digito contra o chip na mao. A folga que resta absorve
      // um pacote de nome comprido ("20MB COMPARTILHADO"), que vira chip com
      // `whiteSpace: nowrap` e nao tem como refluir.
      // Mais largo nao resolveria nada: num conteudo de 1.200px, 340 e 360 dao
      // os MESMOS tres cartoes por faixa — os 20px extras voltariam a virar
      // branco, que e o problema que esta grade vem corrigir.
      grade
      larguraDoCartao={340}
      columns={columns}
      formFields={formFields}
      statusFilters={STATUS_FILTERS_CHIPS}
      rowActions={acoesDeLinha}
      // As opcoes saem do que existe cadastrado, nao de uma lista fixa: quem
      // opera troca de operadora e de fornecedor sem passar por aqui, e uma
      // lista escrita a mao envelheceria no primeiro lote novo.
      facetsEndpoint="/chips/facets"
      facetFilters={FILTROS_DE_VALOR}
      /* O LAPIS SAI DO CARTAO, e o Editar passa a morar na ficha (pedido do
         dono, 09/10/2026, estendendo o que Rastreadores recebeu no mesmo dia).
         Das acoes do cartao as duas que restavam ESCREVIAM, e conferir um
         ICCID digito a digito contra o SIM na mao obrigava a abrir o
         formulario e sair sem salvar. */
      editarSoNaFicha
      portaDeEdicao={abrirEdicao}
      headerActions={({ recarregar }) => (
        <>
          <button className="ios-btn ios-btn-secondary" onClick={() => setVincularAberto(true)}>
            Vincular a rastreadores
          </button>
          <VincularChips
            aberto={vincularAberto}
            onFechar={() => setVincularAberto(false)}
            onPronto={(msg) => {
              setAviso(msg)
              setTimeout(() => setAviso(''), 5000)
              // A lista e os seletores precisam refletir o vinculo na hora: o
              // chip acabou de mudar de status e ganhou rastreador.
              recarregar()
            }}
          />
        </>
      )}
    />
    {vendo && (
      <FichaDoChip
        chip={vendo}
        aoFechar={() => setVendo(null)}
        /* Fecha a ficha e abre o formulario da CrudPage no MESMO registro. O
           item vai guardado numa constante porque `setVendo(null)` apaga o
           estado antes de a linha seguinte rodar. */
        aoEditar={() => {
          const item = vendo
          setVendo(null)
          abrirEdicao.current?.(item)
        }}
      />
    )}
    <Toast message={aviso} />
    </>
  )
}
