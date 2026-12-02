import { useState, useEffect, useCallback, useRef } from 'react'
import CrudPage from '../components/CrudPage'
import IconeDoRastreador from '../components/IconeDoRastreador'
import FichaDoRastreador from '../components/FichaDoRastreador'
import { corDoModelo } from '../utils/corDoModelo'
import { STATUS_FILTERS_DEVICES, opcoesDeStatus } from '../utils/statusFilters'
import api from '../services/api'

/**
 * Onze colunas nao cabiam em tela nenhuma — a tabela so existia atras da barra
 * de rolagem lateral. Viraram seis, juntando o que se le junto (`sub` empilha
 * o segundo campo sob o primeiro), sem esconder um dado sequer.
 *
 * `p` e a prioridade: quanto maior, mais cedo a coluna sai quando falta
 * largura. As tres primeiras nao tem `p` porque nunca saem — IMEI identifica o
 * aparelho, o modelo diz o que ele e, e "comunicando agora?" e a pergunta que
 * leva alguem a abrir esta tela.
 */
/**
 * As cinco colunas que quem opera pediu em 25/08/2026.
 *
 * Sairam `Técnico` e `Comunicação`. Não é enxugar por enxugar: numa grade com
 * 403 linhas, coluna que não se lê empurra para a direita a que se lê, e
 * `tecnologia` — que estava escondida como subtítulo do modelo — é o que se
 * usa para separar o parque 2G do 4G, que é a decisão de troca de aparelho.
 *
 * O que saiu não se perdeu: `Técnico` e `local_instalacao` continuam no
 * formulário e na busca, e `Comunicação` (se o rastreador falou agora) vive em
 * Rastreamento › Mapa/Posições, que é a tela de quem quer saber disso.
 *
 * A grade (02/10/2026) NÃO cobrou outro corte: nenhuma destas cinco vira par
 * "rótulo: valor" no cartão — o IMEI é o título, `status` é badge e as outras
 * três são chips, que não quebram no meio e só descem de linha. O que estreita
 * de verdade um cartão é coluna de texto corrido, e aqui não há nenhuma.
 */
const columns = [
  // So o IMEI no titulo. O `identificador` da plataforma saiu do cartao a
  // pedido do dono (30/09): quando coincide com o IMEI e repeticao, e o dado
  // continua visivel e editavel no formulario. Cartao mais limpo no celular.
  // O desenho do RASTREADOR a esquerda do numero, com a tecnologia nas ondas
  // (2G uma, 3G duas, 4G tres). Mesmo motivo do ICCID em Chips, e a mesma
  // pergunta do dono olhando a tela em 06/10/2026: "o que sao esses numeros?".
  // O titulo do cartao e um numero de 15 digitos sem rotulo nenhum; o icone
  // responde de relance, e o `title` diz o nome por extenso no hover.
  {
    key: 'imei', label: 'ID / IMEI',
    iconeDoTitulo: (item) => (
      <IconeDoRastreador aparelho={item} tamanho={18}
        title="IMEI — o número de série do rastreador, de 15 dígitos, gravado no aparelho" />
    ),
  },
  // Chips por tipo de informacao: modelo (azul), fabricante (roxo, quem FEZ),
  // tecnologia (verde) — a mesma linguagem visual de Clientes/Veiculos.
  // UMA COR POR MODELO, igual a do icone do titulo: azul para todos dizia so
  // "isto e um modelo", que o icone 📟 ja dizia. Com 21 modelos no parque, a
  // cor e o que separa um ST310U de um GT06N sem ler letra por letra.
  { key: 'modelo', label: 'Modelo', chip: (item) => corDoModelo(item.modelo), chipIcone: '📟' },
  // `fabricante` e quem FEZ o rastreador (vem de `vendor`, 381 dos 401
  // preenchidos). `fornecedor`, quem vendeu, e digitacao manual e continua so
  // no formulario.
  { key: 'fabricante', label: 'Fabricante', chip: 'purple', chipIcone: '🏭' },
  // Deixou de ser subtitulo do modelo e virou coluna propria: como subtitulo
  // ela nao dava para ordenar com o olho nem para comparar linha a linha.
  { key: 'tecnologia', label: 'Tecnologia', chip: 'green', chipIcone: '📶' },
  { key: 'status', label: 'Status' },
]

/** Seletores acima da tabela. `optionsKey` e o nome da lista em /devices/facets. */
const FILTROS_DE_VALOR = [
  { key: 'fabricante', label: 'Fabricante', optionsKey: 'fabricantes' },
  { key: 'modelo', label: 'Modelo', optionsKey: 'modelos' },
  // Pedido junto com a mudanca de colunas: e por tecnologia que se separa o
  // parque que precisa trocar de aparelho (2G desligando) do que nao precisa.
  { key: 'tecnologia', label: 'Tecnologia', optionsKey: 'tecnologias' },
  // Mesmo parametro dos cartoes contadores: escolher aqui marca o cartao,
  // e escolher o cartao marca aqui.
  { key: 'status', label: 'Status', optionsKey: 'status', sempreVisivel: true },
]

export default function Devices() {
  const [modelOptions, setModelOptions] = useState([])
  /** O rastreador aberto na ficha de leitura. */
  const [vendo, setVendo] = useState(null)
  /* A porta para o formulario de edicao, que vive DENTRO da CrudPage.
     Ate 08/10/2026 as fichas chegavam nele clicando no lapis do cartao pelo
     DOM; aqui o lapis nao existe mais (`editarSoNaFicha`), entao a CrudPage
     entrega a funcao por este ref. Montar um segundo formulario aqui criaria
     duas telas de edicao do mesmo cadastro — que e como as duas divergem. */
  const abrirEdicao = useRef(null)

  // Busca e MONTA as opcoes, sem tocar em estado. Quem grava e quem chamou —
  // assim o efeito abaixo nao chama nada que faca `setState` dentro dele, que
  // e o que o `react-hooks/set-state-in-effect` cobra.
  const buscarModelos = useCallback(async () => {
    const r = await api.get('/device-models')
    const models = r.data.data || []
    return models.map(m => ({
      value: m.nome || m.modelo,
      label: `${m.nome || m.modelo}${m.fabricante ? ` (${m.fabricante})` : ''}`,
    }))
  }, [])

  const [tecnologiaOptions, setTecnologiaOptions] = useState([])
  const [fornecedorOptions, setFornecedorOptions] = useState([])

  /**
   * Cadastro simples, onde o proprio nome e o valor.
   *
   * `devices.tecnologia` e `devices.fornecedor` sao colunas de TEXTO, nao
   * chaves estrangeiras — entao o seletor guarda o nome, e nao o id.
   */
  const buscarPorNome = useCallback(async (caminho) => {
    const r = await api.get(caminho)
    return (r.data.data || []).map(i => ({ value: i.nome, label: i.nome }))
  }, [])

  useEffect(() => {
    buscarModelos().then(setModelOptions).catch(() => {})
    buscarPorNome('/tecnologias').then(setTecnologiaOptions).catch(() => {})
    buscarPorNome('/fornecedores').then(setFornecedorOptions).catch(() => {})
  }, [buscarModelos, buscarPorNome])

  const formFields = [
    { key: 'identificador', label: 'Identificador (ID)', placeholder: 'ID ou IMEI do rastreador', secao: 'Identificação', secaoIcone: '🔑' },
    { key: 'imei', label: 'IMEI', required: true, secao: 'Identificação' },
    {
      key: 'modelo', label: 'Modelo', type: 'select', options: modelOptions,
      secao: 'Especificação', secaoIcone: '📟',
      // O catalogo so tem o que ja foi cadastrado ou sincronizado, e o
      // aparelho novo na bancada normalmente ainda nao esta la. Sem esta
      // saida, quem cadastrava tinha de largar o formulario preenchido, ir em
      // Modelos de Rastreador, criar, e voltar para digitar tudo outra vez.
      criarOpcao: {
        rotulo: '+ Não está na lista? Criar modelo...',
        titulo: 'Novo modelo',
        ajuda: 'Entra no catálogo da sua empresa e ja fica escolhido aqui.',
        // Quatro campos, um obrigatorio. O caminho rapido continua rapido:
        // quem so quer o nome digita e cria.
        //
        // `protocolo` esta aqui porque `docs/13` decidiu que deduzi-lo pelo
        // nome do modelo e PIOR do que deixar vazio — ou seja, nao ha conserto
        // automatico depois. O unico momento barato de perguntar e agora, com
        // o aparelho na mao. Nao perguntar aqui fabrica de novo os 12 modelos
        // sem protocolo que a sincronizacao ja deixou para tras.
        //
        // `variante` ficou de fora: repete o nome na maioria dos casos e
        // transformaria o atalho num segundo formulario longo.
        campos: [
          { key: 'nome', label: 'Modelo', required: true, placeholder: 'Ex: ST-310U' },
          { key: 'fabricante', label: 'Fabricante', placeholder: 'Ex: SUNTECH' },
          // Minusculo: o catalogo veio da plataforma assim (`queclink`,
          // `gt06`, `watch`). `GT06` a mao ficaria ao lado de `gt06`.
          { key: 'protocolo', label: 'Protocolo', placeholder: 'Ex: suntech', caixa: 'baixa' },
          { key: 'tipo', label: 'Tipo', type: 'select', options: [
            { value: 'veiculo', label: 'Veículo' },
            { value: 'pessoal', label: 'Pessoal / TAG' },
            { value: 'carga', label: 'Carga' },
          ]},
        ],
        criar: async (dados) => {
          await api.post('/device-models', dados)
          // Recarrega ANTES de devolver: o valor escolhido precisa existir na
          // lista, senao o `select` fica com valor que nenhuma `option` tem e
          // aparece VAZIO — com o modelo gravado no formulario. Isso e pior
          // que dar erro, porque parece que nao salvou.
          setModelOptions(await buscarModelos())
          return dados.nome
        },
      },
    },
    // Era texto livre, e o resultado esta no parque: "4G" em 364 aparelhos
    // convivendo com um cadastro de Tecnologias que so tinha "GSM M2M". Sai da
    // digitacao para o cadastro, com o "+" para quando faltar.
    {
      key: 'tecnologia', label: 'Tecnologia', type: 'select', options: tecnologiaOptions,
      secao: 'Especificação',
      criarOpcao: {
        rotulo: '+ Não está na lista? Criar tecnologia...',
        titulo: 'Nova tecnologia',
        ajuda: 'Entra no cadastro de Tecnologias e ja fica escolhida aqui.',
        campos: [{ key: 'nome', label: 'Tecnologia', required: true, placeholder: 'Ex: 4G' }],
        criar: async (dados) => {
          await api.post('/tecnologias', dados)
          setTecnologiaOptions(await buscarPorNome('/tecnologias'))
          return dados.nome
        },
      },
    },
    { key: 'comodato', label: 'Comodato', type: 'select', secao: 'Aquisição', secaoIcone: '📦', options: [
      { value: '0', label: 'Não' },
      { value: '1', label: 'Sim' },
    ]},
    // `fornecedor` e quem VENDEU o aparelho — diferente de `fabricante`, que e
    // quem o fez e vem da plataforma. Digitado a mao, os 403 estao vazios.
    {
      key: 'fornecedor', label: 'Fornecedor', type: 'select', options: fornecedorOptions,
      secao: 'Aquisição',
      criarOpcao: {
        rotulo: '+ Não está na lista? Criar fornecedor...',
        titulo: 'Novo fornecedor',
        // So o nome: CNPJ, contato e telefone se completam depois na tela de
        // Fornecedores. Pedir tudo aqui transformaria o atalho no formulario
        // que ele existe para evitar.
        ajuda: 'Entra no cadastro de Fornecedores e ja fica escolhido aqui.',
        campos: [{ key: 'nome', label: 'Fornecedor', required: true, placeholder: 'Ex: TRACKMAX' }],
        criar: async (dados) => {
          await api.post('/fornecedores', dados)
          setFornecedorOptions(await buscarPorNome('/fornecedores'))
          return dados.nome
        },
      },
    },
    { key: 'data_compra', label: 'Data Compra', type: 'date', secao: 'Aquisição' },
    // `valor` e `lote` sobem para perto da compra (mesma secao): antes vinham
    // depois de status/contingencia e quebrariam a secao "Aquisição" em duas.
    { key: 'valor', label: 'Valor', type: 'number', secao: 'Aquisição' },
    { key: 'lote', label: 'Lote', secao: 'Aquisição' },
    // Mesma lista dos cartoes de filtro, e nao uma copia escrita aqui: as duas
    // divergiram e ninguem viu. O formulario oferecia cinco estados que nada
    // grava nem filtra e NAO oferecia `instalado`, que e o de todos os 403
    // rastreadores do parque. Editar um deles abria o status em branco.
    { key: 'status', label: 'Status', type: 'select', secao: 'Situação', secaoIcone: '🏷️', options: opcoesDeStatus(STATUS_FILTERS_DEVICES) },
    // "Com Chip" saiu do FORMULÁRIO em 18/09/2026 — continua na listagem.
    //
    // Quem sabe se o aparelho tem chip é `chips.device_id`, com único no banco.
    // Editar aqui era uma segunda fonte da verdade escrita à mão: dava para
    // marcar "Sim" num rastreador sem chip nenhum. O backend deixou de aceitar
    // o campo; deixá-lo na tela faria o valor voltar ao anterior ao salvar,
    // que é pior do que não oferecer.
    //
    // Para vincular ou desvincular, a tela é a de Chips.
    { key: 'contingencia', label: 'Contingência', placeholder: 'Informação de contingência', secao: 'Situação' },
    { key: 'observacoes', label: 'Observações', type: 'textarea', secao: 'Observações', secaoIcone: '📝' },
    /*
      O CHIP QUE VEIO DENTRO DA CAIXA.

      Medido em producao em 09/10/2026: 408 dos 579 chips estao dentro de um
      rastreador — o aparelho quase sempre chega do fornecedor ja com chip.
      Mesmo assim eram tres passos: cadastrar o rastreador, ir a Chips,
      cadastrar o chip, voltar e usar "vincular".

      NAO e a montagem no veiculo: chip dentro de aparelho e estoque
      (`chips.device_id`); rastreador instalado num carro e
      `device_assignments`, nasce na ordem de servico. Sao duas perguntas
      diferentes, e o fluxo as separa de proposito.

      So no CADASTRO: acrescentar chip a um aparelho que ja existe e o botao
      "vincular" da tela de Chips, que trata tambem o caso de o chip ja estar
      noutro rastreador.
    */
    { key: 'chip.iccid', label: 'ICCID do chip', secao: 'Chip', secaoIcone: '📶',
      placeholder: 'Só números',
      ajuda: 'Opcional. Preenchendo o ICCID, o chip já nasce cadastrado e dentro deste rastreador.',
      visivelSe: (_form, editando) => !editando },
    { key: 'chip.linha', label: 'Linha', secao: 'Chip', placeholder: '5511999998877',
      visivelSe: (_form, editando) => !editando },
    { key: 'chip.operadora', label: 'Operadora do chip', secao: 'Chip',
      visivelSe: (_form, editando) => !editando },
    { key: 'chip.apn', label: 'APN', lowercase: true, secao: 'Chip',
      visivelSe: (_form, editando) => !editando },
    { key: 'chip.pacote_dados', label: 'Pacote de dados', secao: 'Chip',
      visivelSe: (_form, editando) => !editando },
  ]

  return (
    <>
    <CrudPage
      title="Rastreadores"
      pageIcon="🛰️"
      pageColor="purple"
      endpoint="/devices"
      // GRADE de cartoes, e nao uma faixa de largura cheia por rastreador. Um
      // aparelho tem pouco para mostrar aqui — IMEI, modelo, fabricante,
      // tecnologia e status —, entao numa faixa de 1.200px o conteudo acabava
      // antes do terco da esquerda e sobrava meia tela de branco ate os botoes.
      // Com 403 aparelhos no parque, isso e meia tela de branco 403 vezes: a
      // lista encolhe a terca parte so por por tres cartoes na mesma faixa.
      //
      // 320px vem de medir o texto mais comprido que cai no cartao, e nao de
      // chutar. Descontados os 30px de recheio, sobram 290 de conteudo, e:
      //   · IMEI de 15 digitos (121px em 15px/600) + o badge de status ao lado
      //     ("Manutencao", ~79px com o recheio) pedem 216px — a linha do titulo
      //     NAO quebra, que e o que faria o badge parecer solto;
      //   · os chips de modelo e fabricante ficam LADO A LADO no caso comum
      //     ("Teltonika FMB920" 139px + "TELTONIKA"/"QUECLINK" ~104px = 249px),
      //     e e esse o par que se le junto; a tecnologia desce para a segunda
      //     linha de chips, o que e normal e nao corta nada (chip tem
      //     `whiteSpace: nowrap` e o pior caso medido, "GPS TRACKER TK103B",
      //     cabe inteiro em 161px).
      // Mais estreito que isso (288, que daria quatro por faixa) separa modelo
      // de fabricante em linhas diferentes; mais largo (400, para os tres chips
      // na mesma linha) devolve o branco que estamos tirando.
      grade
      larguraDoCartao={320}
      columns={columns}
      formFields={formFields}
      statusFilters={STATUS_FILTERS_DEVICES}
      // As opcoes saem do que existe cadastrado, nao de uma lista fixa: o
      // parque tem 22 grafias de modelo e 9 de fabricante, e uma lista escrita
      // a mao aqui envelheceria no primeiro lote novo. `/devices/facets`
      // devolve os valores agrupados e ja contados.
      facetsEndpoint="/devices/facets"
      facetFilters={FILTROS_DE_VALOR}
      /* O LAPIS SAI DO CARTAO, e o olho entra no lugar dele (pedido do dono,
         09/10/2026: "trocar o botao editar por um botao ver, nesse botao que
         abrir adicionar opção de editar"). Das duas acoes do cartao as duas
         ESCREVIAM, e conferir modelo, chip ou onde o aparelho esta obrigava a
         abrir o formulario e sair sem salvar. */
      editarSoNaFicha
      portaDeEdicao={abrirEdicao}
      rowActions={[{
        chave: 'ver',
        // A PALAVRA, e nao o olho desenhado que esteve aqui: o botao padrao
        // (09/10/2026) cabe o texto, e "Ficha" diz o que abre. A escolha entre
        // emoji e desenho existia so porque o quadradinho de 32x32 nao cabia
        // palavra nenhuma.
        rotulo: 'Ficha',
        // A ESQUERDA da lixeira: olhar vem antes de mexer, e excluir fica na
        // ponta por ser a unica irreversivel.
        antesDoEditar: true,
        titulo: 'Ver a ficha do rastreador',
        cor: 'var(--color-blue)',
        // `soLeitura`: abre um quadro e nao muda nada — recarregar a lista aqui
        // seria uma consulta a mais sem nada ter mudado.
        soLeitura: true,
        aoClicar: (item) => { setVendo(item) },
      }]}
    />
    {vendo && (
      <FichaDoRastreador
        rastreador={vendo}
        aoFechar={() => setVendo(null)}
        /* Fecha a ficha e abre o formulario da CrudPage no MESMO registro.
           O item vai guardado numa constante porque `setVendo(null)` apaga o
           estado antes de a linha seguinte rodar. */
        aoEditar={() => {
          const item = vendo
          setVendo(null)
          abrirEdicao.current?.(item)
        }}
      />
    )}
    </>
  )
}
