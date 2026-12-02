/**
 * O QUE O RASTOR GUARDA DE DADO PESSOAL, POR QUE, E POR QUANTO TEMPO.
 *
 * Isto e o registro das operacoes de tratamento (o "ROPA" do art. 37 da LGPD)
 * escrito como CODIGO, e nao como documento. A diferenca importa: documento
 * envelhece em silencio, e uma tabela nova entra no sistema sem ninguem
 * lembrar de atualizar o Word. Aqui ha uma guarda automatica
 * (`dados-pessoais.test.ts`) que reprova qualquer tabela com coluna de pessoa
 * que nao esteja classificada abaixo.
 *
 * ─── O papel do RASTOR nao e o mesmo em todos os dados ────────────────
 *
 * O sistema e multiempresa, e isso muda quem responde pelo que:
 *
 *   CONTROLADOR — o RASTOR decide a finalidade. Vale para o cadastro das
 *                 EMPRESAS clientes e dos usuarios do painel.
 *   OPERADOR    — quem decide e a empresa contratante; o RASTOR so processa
 *                 por conta dela. Vale para TODO o dado do cliente final:
 *                 CPF, endereco, telefone e, sobretudo, a posicao do veiculo.
 *
 * Confundir os dois faz o RASTOR responder por decisao que nao tomou, ou
 * deixar de responder por uma que tomou.
 *
 * ─── A retencao comeca DESLIGADA, de proposito ────────────────────────
 *
 * `retencao_dias: 0` significa "nao apaga". Apagar dado e irreversivel, e
 * escolher prazo por conta propria seria decidir, no lugar do dono do negocio,
 * quanto tempo ele consegue provar o que fez. Os prazos sugeridos estao
 * anotados em `sugestao`; ligar cada um e um ato deliberado no cadastro da
 * empresa.
 *
 * ─── Isto NAO e parecer juridico ──────────────────────────────────────
 *
 * E o levantamento tecnico de onde o dado esta e o que o sistema sabe fazer
 * com ele. As bases legais indicadas sao a leitura de quem escreveu o codigo,
 * e precisam de revisao de quem responde por isso.
 */

export type Papel = 'controlador' | 'operador'

export type BaseLegal =
  | 'execucao_de_contrato'   // art. 7, V — o servico contratado nao existe sem o dado
  | 'obrigacao_legal'        // art. 7, II — fiscal, trabalhista
  | 'legitimo_interesse'     // art. 7, IX — precisa de teste de proporcionalidade
  | 'consentimento'          // art. 7, I — revogavel a qualquer tempo

/**
 * O parametro do cadastro da empresa que apaga esta tabela por PRAZO.
 *
 * `null` quer dizer que nao ha temporizador — e na maioria das tabelas isso
 * esta CERTO: o criterio nao e tempo desde a criacao da linha, e sim o fim da
 * relacao ("5 anos apos o fim do contrato", "enquanto houver comissao a
 * apurar"). Um prazo fixo ali apagaria a prova de um contrato ainda vigente.
 */
export type ParametroDeDescarte =
  | 'retencao_historico_rota_dias'
  | 'retencao_mensagens_dias'
  | 'retencao_leads_dias'
  | 'retencao_nps_dias'

export interface TabelaComDadoPessoal {
  tabela: string
  /** De quem e o dado. Escrito como a pessoa se reconheceria. */
  titular: string
  papel: Papel
  base_legal: BaseLegal
  /** Para que serve. Se nao der para escrever, o dado nao deveria estar la. */
  finalidade: string
  /** As colunas que carregam dado de pessoa. Nao e a lista de colunas. */
  campos: string[]
  /** 0 = nao apaga. Ver o cabecalho. */
  retencao_dias: number
  /**
   * QUEM apaga esta tabela, quando o dono ligar o prazo.
   *
   * ─── O defeito que este campo corrige ───────────────────────────────
   *
   * A tela mostrava "Retencao (dias)" nas 22 tabelas, e isso se lia como 22
   * interruptores desligados. Sao SEIS: o worker `retencao-de-dados` apaga
   * `position_history`, as tres de mensagem, `client_leads` e `nps_responses`,
   * e mais nada. Nas outras 16 o numero podia ser preenchido e **nenhuma linha
   * de codigo agiria** — prazo declarado que ninguem cumpre e pior que prazo
   * nenhum, porque parece cumprido.
   *
   * `null` NAO e lacuna: e a afirmacao de que o descarte daquela tabela nao e
   * por tempo. Ver `ParametroDeDescarte`.
   */
  descarte: ParametroDeDescarte | null
  /** O prazo que faz sentido, e o porque. Vira o texto da tela. */
  sugestao: string
  /** Some junto com o cliente quando o titular pede eliminacao? */
  segue_o_cliente: boolean
  /** Merece cuidado acima do resto, e por que. */
  atencao?: string
}

/**
 * Tabelas que TEM coluna com cara de pessoa e NAO guardam dado pessoal.
 *
 * Existe para a guarda poder exigir decisao sobre todas: sem esta lista, o
 * jeito de "resolver" um alerta seria afrouxar o detector, e ai a proxima
 * tabela de verdade passaria batido. Cada linha e uma decisao registrada.
 */
export const SEM_DADO_PESSOAL: Record<string, string> = {
  plans: 'nome do plano comercial',
  platform_plans: 'nome do plano de plataforma',
  catalogo_pacotes: 'nome do pacote de modulo',
  fiscal_packages: 'nome do pacote fiscal',
  apns: 'nome do ponto de acesso da operadora',
  pacotes_mb: 'nome do pacote de dados',
  tecnologias: 'nome da tecnologia de rastreamento',
  device_models: 'nome do modelo de aparelho',
  contract_templates: 'nome do modelo de contrato',
  dunning_rules: 'nome da regra de cobranca',
  geofences: 'nome da cerca virtual',
  schema_migrations: 'nome do arquivo de migracao',
  job_runs: 'nome do job do agendador',
  atos_do_sistema:
    'aponta para cliente e usuario por ID e nunca copia dado deles. Nao ha nome, ' +
    'e-mail, telefone nem texto de mensagem: o resumo diz o CANAL, nunca o ' +
    'destino. Mesmo desenho da trilha de auditoria, e pelo mesmo motivo: uma ' +
    'segunda copia do cadastro sobreviveria ao titular eliminado. O conteudo do ' +
    'que saiu vive na tabela do modulo (whatsapp_history, payments).',
  fiscal_notes: 'numero da nota fiscal, nao de telefone',
  reports: 'caminho do arquivo de relatorio gerado pelo sistema',
  chips:
    'linha e ICCID sao da EMPRESA, nao de pessoa: o chip fica no rastreador, ' +
    'nao num celular de alguem. Se um dia a linha for atribuida a um motorista, ' +
    'esta classificacao muda.',
  devices:
    'a foto e do APARELHO na bancada. Foto de instalacao, que mostra o veiculo, ' +
    'e outra tabela (service_order_photos) e essa e pessoal.',
}

export const CATALOGO: TabelaComDadoPessoal[] = [
  // ── Titular: o cliente final da empresa ────────────────────────────
  {
    tabela: 'clients',
    titular: 'Cliente final da empresa contratante',
    papel: 'operador',
    base_legal: 'execucao_de_contrato',
    finalidade: 'Identificar de quem e o veiculo, emitir cobranca e prestar suporte.',
    campos: ['nome', 'nome_fantasia', 'cpf_cnpj', 'telefone', 'whatsapp', 'email',
      'email_secundario', 'endereco', 'complemento', 'bairro', 'cidade', 'cep'],
    retencao_dias: 0,
    descarte: null,
    sugestao: '5 anos apos o fim do contrato, pelo prazo de cobranca do Codigo Civil.',
    segue_o_cliente: true,
  },
  {
    tabela: 'client_leads',
    titular: 'Interessado que ainda nao virou cliente',
    papel: 'operador',
    base_legal: 'legitimo_interesse',
    finalidade: 'Retomar contato com quem pediu orcamento.',
    campos: ['nome', 'cpf_cnpj', 'telefone', 'whatsapp', 'email', 'email_secundario',
      'endereco', 'cidade', 'cep'],
    retencao_dias: 0,
    descarte: 'retencao_leads_dias',
    sugestao:
      '12 meses sem contato. Lead e o dado com base legal MAIS FRACA do sistema: ' +
      'a pessoa nunca contratou nada, e guardar para sempre e o que vira reclamacao.',
    segue_o_cliente: false,
    atencao: 'Nao ha contrato: se o titular pedir para sair, nao ha o que ponderar.',
  },
  {
    tabela: 'last_positions',
    titular: 'Cliente final (por meio do veiculo dele)',
    papel: 'operador',
    base_legal: 'execucao_de_contrato',
    finalidade: 'Mostrar onde o veiculo esta. E o servico contratado.',
    campos: ['latitude', 'longitude', 'endereco'],
    retencao_dias: 0,
    descarte: null,
    sugestao: 'Guarda so a posicao ATUAL; nao acumula. Nao ha o que expirar.',
    segue_o_cliente: true,
    atencao:
      'Geolocalizacao revela rotina, religiao, saude e vida privada. Nao e "sensivel" ' +
      'na letra do art. 5, II, e trata-se dela com o mesmo cuidado.',
  },
  {
    tabela: 'position_history',
    titular: 'Cliente final (por meio do veiculo dele)',
    papel: 'operador',
    base_legal: 'execucao_de_contrato',
    finalidade: 'Historico de rota, para conferir trajeto e apurar ocorrencia.',
    campos: ['latitude', 'longitude', 'endereco'],
    retencao_dias: 0,
    descarte: 'retencao_historico_rota_dias',
    sugestao:
      '90 dias. E o dado que mais cresce e o que mais revela: 403 veiculos a cada ' +
      '120s dao ~290 mil linhas por dia. Guardar anos de trajeto de alguem exige ' +
      'motivo que o contrato de rastreamento nao da.',
    segue_o_cliente: true,
    atencao:
      'Hoje NADA escreve nesta tabela — o worker grava so `last_positions`. Antes de ' +
      'ligar o historico, o prazo precisa estar definido: e mais facil nao comecar a ' +
      'acumular do que apagar depois.',
  },
  {
    tabela: 'service_orders',
    titular: 'Cliente final',
    papel: 'operador',
    base_legal: 'execucao_de_contrato',
    finalidade: 'Registrar onde o servico foi feito e quem o recebeu.',
    campos: [
      'endereco', 'assinatura', 'assinatura_nome',
      // Coordenadas: as do atendimento (onde o tecnico estava) e a do
      // rastreador no teste de transmissao. Latitude e longitude ja contam
      // como dado pessoal em `last_positions` e `position_history`, e nao
      // deixam de contar por estarem na linha da OS — sao o mesmo veiculo, do
      // mesmo titular, no dia da instalacao.
      'assinatura_latitude', 'assinatura_longitude',
      'transmissao_latitude', 'transmissao_longitude',
    ],
    retencao_dias: 0,
    descarte: null,
    sugestao: '5 anos: e a prova de que o servico foi prestado, em disputa.',
    segue_o_cliente: true,
    atencao: '`assinatura` e a imagem do punho de alguem.',
  },
  {
    tabela: 'service_order_photos',
    titular: 'Cliente final',
    papel: 'operador',
    base_legal: 'execucao_de_contrato',
    finalidade: 'Provar como a instalacao foi entregue.',
    // A coordenada da foto situa o veiculo do titular num endereco e num
    // horario — mesmo criterio de `last_positions`.
    campos: ['arquivo', 'latitude', 'longitude'],
    retencao_dias: 0,
    descarte: null,
    sugestao: 'Acompanha a ordem de servico.',
    segue_o_cliente: true,
    atencao:
      'A foto mostra ONDE o rastreador foi escondido no veiculo. E o dado que mais ' +
      'ajuda quem quer arrancar o aparelho — por isso o nginx nega a pasta e o ' +
      'download passa pela API.',
  },
  {
    tabela: 'service_order_mensagens',
    titular: 'Cliente final (citado no recado) e quem escreveu',
    papel: 'operador',
    base_legal: 'execucao_de_contrato',
    finalidade: 'Guardar o que o técnico em campo e o escritório combinaram durante a ordem.',
    // `texto` é campo ABERTO: quem escreve digita o que quiser, e o que se
    // escreve numa visita é justamente sobre a pessoa e o lugar dela — "o
    // cliente não estava", "só libera o veículo depois das 14h", "portão pelos
    // fundos". `autor_nome` fica GRAVADO junto do `user_id` de propósito (ver
    // `recados.ts`): conta de funcionário apagada não pode levar embora quem
    // disse o quê — e isso faz da coluna um dado do FUNCIONÁRIO, que sobrevive
    // ao desligamento dele.
    campos: ['autor_nome', 'texto'],
    retencao_dias: 0,
    descarte: null,
    sugestao:
      'Acompanha a ordem de serviço. Apagar por tempo seria apagar o registro do ' +
      'que foi combinado em campo — que é o que se consulta justamente DEPOIS, ' +
      'quando alguém pergunta por que a instalação foi feita daquele jeito.',
    segue_o_cliente: true,
    atencao:
      'Campo aberto escrito por duas pessoas diferentes, uma delas no celular, em ' +
      'campo. Não há como validar o conteúdo na entrada: o que protege aqui é que ' +
      'ninguém apaga nem reescreve recado de outro — cada linha tem autor e hora.',
  },
  {
    tabela: 'contracts',
    titular: 'Cliente final que assinou',
    papel: 'operador',
    base_legal: 'obrigacao_legal',
    finalidade: 'Guardar o contrato assinado e a prova de quem assinou.',
    campos: ['assinatura_ip', 'assinatura_nome', 'assinatura_cpf', 'assinatura_imagem'],
    retencao_dias: 0,
    descarte: null,
    sugestao: 'Enquanto o contrato puder ser discutido. Apagar aqui destroi prova.',
    segue_o_cliente: false,
    atencao:
      'O IP da assinatura e o que torna a assinatura eletronica oponivel. ' +
      '`assinatura_imagem` e a assinatura MANUSCRITA reproduzida: sai do sistema ' +
      'toda vez que o PDF sai, e e o unico campo daqui que alguem pode copiar e ' +
      'colar em outro documento. Ela e a IMAGEM achatada, e nao a sequencia de ' +
      'pontos do gesto — coordenada com tempo seria dado biometrico ' +
      'comportamental (Art. 5o, II), com base legal e avaliacao de impacto ' +
      'proprias, e foi decisao nao coletar isso.',
  },
  {
    tabela: 'invoices',
    titular: 'Cliente final',
    papel: 'operador',
    base_legal: 'obrigacao_legal',
    finalidade: 'Emitir cobranca; o gateway exige CPF e telefone do pagador.',
    campos: ['cpf_cliente', 'telefone_cliente'],
    retencao_dias: 0,
    descarte: null,
    sugestao: '5 anos, prazo fiscal.',
    segue_o_cliente: false,
    atencao: 'Documento fiscal nao se apaga a pedido do titular.',
  },
  {
    tabela: 'whatsapp_queue',
    titular: 'Quem recebeu a mensagem',
    papel: 'operador',
    base_legal: 'execucao_de_contrato',
    finalidade: 'Entregar aviso de cobranca, agenda e pesquisa.',
    campos: ['numero', 'cliente_nome', 'texto'],
    retencao_dias: 0,
    descarte: 'retencao_mensagens_dias',
    sugestao:
      '180 dias. O texto costuma trazer valor de fatura e vencimento — e o corpo da ' +
      'mensagem, e nao so o numero, que faz desta tabela dado pessoal.',
    segue_o_cliente: true,
  },
  {
    tabela: 'whatsapp_history',
    titular: 'Quem recebeu ou enviou a mensagem',
    papel: 'operador',
    base_legal: 'execucao_de_contrato',
    finalidade: 'Registro do que foi trocado com o cliente, nas duas direcoes.',
    // `mensagem`, e nao `texto`. A coluna `texto` existe na tabela — por isso a
    // guarda que confere se o campo existe passava — mas NINGUEM a escreve: o
    // corpo sempre foi para `mensagem`, tanto no bot quanto no envio. O dossie
    // do titular listava uma coluna que e nula em toda linha, e a pessoa
    // receberia o registro do que lhe foi dito com o texto em branco.
    campos: ['numero', 'direcao', 'mensagem'],
    retencao_dias: 0,
    descarte: 'retencao_mensagens_dias',
    sugestao: '180 dias, igual a fila.',
    segue_o_cliente: true,
  },
  {
    tabela: 'sms_queue',
    titular: 'Quem recebeu a mensagem',
    papel: 'operador',
    base_legal: 'execucao_de_contrato',
    finalidade: 'Entregar aviso por SMS.',
    campos: ['numero', 'cliente_nome', 'texto'],
    retencao_dias: 0,
    descarte: 'retencao_mensagens_dias',
    sugestao: '180 dias, igual ao WhatsApp.',
    segue_o_cliente: true,
  },
  {
    tabela: 'nps_responses',
    titular: 'Cliente final que respondeu',
    papel: 'operador',
    base_legal: 'legitimo_interesse',
    finalidade: 'Medir satisfacao com o servico prestado.',
    campos: ['comentario'],
    retencao_dias: 0,
    descarte: 'retencao_nps_dias',
    sugestao: '24 meses. O comentario e texto livre e pode conter qualquer coisa.',
    segue_o_cliente: true,
  },
  {
    tabela: 'support_messages',
    titular: 'Cliente final',
    papel: 'operador',
    base_legal: 'execucao_de_contrato',
    finalidade: 'Atender chamado de suporte.',
    campos: ['arquivo'],
    retencao_dias: 0,
    descarte: null,
    sugestao:
      '24 meses apos o chamado fechar. E o prazo em que ainda se discute um ' +
      'atendimento; depois disso o anexo so ocupa risco.',
    segue_o_cliente: true,
    atencao: 'Anexo de suporte e campo aberto: o cliente manda o que quiser, inclusive documento.',
  },

  // ── Titular: quem trabalha ────────────────────────────────────────
  {
    tabela: 'users',
    titular: 'Usuario do painel (funcionario)',
    papel: 'controlador',
    base_legal: 'execucao_de_contrato',
    finalidade: 'Autenticar e registrar quem fez o que.',
    campos: ['nome', 'email', 'telefone'],
    retencao_dias: 0,
    descarte: null,
    sugestao: 'Enquanto houver acesso, mais o prazo trabalhista.',
    segue_o_cliente: false,
  },
  {
    tabela: 'trilha_de_auditoria',
    titular: 'Usuario do painel (funcionario)',
    papel: 'controlador',
    base_legal: 'legitimo_interesse',
    finalidade: 'Provar quem fez cada acao que mudou dado, e de qual endereco.',
    campos: ['usuario_nome', 'ip'],
    retencao_dias: 0,
    descarte: null,
    sugestao:
      'Nao menos de 6 meses — e o prazo que o Marco Civil (art. 15) exige de ' +
      'registro de acesso a aplicacao. 24 meses cobre o ciclo em que ainda se ' +
      'discute uma cobranca ou uma exclusao.',
    // Nao segue o cliente, e isto NAO e esquecimento: a trilha registra a
    // propria eliminacao do titular. Apaga-la junto destruiria a prova de que
    // a empresa cumpriu o pedido — exatamente quando ela precisa dessa prova.
    segue_o_cliente: false,
    atencao:
      'A trilha guarda NOME DE CAMPO, nunca valor (ver middleware/trilha-de-auditoria.ts). ' +
      'Por isso ela nao vira uma segunda copia do cadastro e nao sobrevive ao CPF de um ' +
      'titular eliminado: o que resta e "alterou cpf_cnpj do cliente 12", sem o numero. ' +
      'Quem mexer nisto para gravar o corpo da requisicao quebra as duas coisas de uma vez.',
  },
  {
    tabela: 'installers',
    titular: 'Instalador (funcionario ou prestador)',
    papel: 'operador',
    base_legal: 'execucao_de_contrato',
    finalidade: 'Agendar e atribuir ordens de servico.',
    campos: ['nome', 'telefone', 'cidade'],
    retencao_dias: 0,
    descarte: null,
    sugestao: 'Enquanto prestar servico, mais o prazo trabalhista.',
    segue_o_cliente: false,
  },
  {
    tabela: 'indicadores',
    titular: 'Indicador (parceiro que traz cliente, sem ser cliente)',
    papel: 'operador',
    base_legal: 'execucao_de_contrato',
    finalidade: 'Saber quem indicou e pagar a recompensa combinada.',
    campos: ['nome', 'cpf_cnpj', 'telefone', 'email', 'cidade', 'chave_pix'],
    retencao_dias: 0,
    descarte: null,
    sugestao: 'Enquanto houver recompensa a apurar ou pagar, mais o prazo fiscal do pagamento.',
    segue_o_cliente: false,
  },
  {
    tabela: 'sellers',
    titular: 'Vendedor (funcionario ou parceiro)',
    papel: 'operador',
    base_legal: 'execucao_de_contrato',
    finalidade: 'Atribuir venda e apurar comissao.',
    campos: ['nome', 'telefone', 'cidade'],
    retencao_dias: 0,
    descarte: null,
    sugestao: 'Enquanto houver comissao a apurar ou pagar.',
    segue_o_cliente: false,
  },

  // ── Titular: contato de outra empresa ─────────────────────────────
  {
    tabela: 'tenants',
    titular: 'Responsavel pela empresa contratante',
    papel: 'controlador',
    base_legal: 'execucao_de_contrato',
    finalidade: 'Cadastro da empresa que contrata o RASTOR.',
    campos: ['nome_fantasia', 'cnpj', 'email', 'telefone', 'endereco', 'bairro',
      'cidade', 'cep', 'numero', 'complemento', 'responsavel'],
    retencao_dias: 0,
    descarte: null,
    sugestao: '5 anos apos o encerramento do contrato.',
    segue_o_cliente: false,
    atencao: 'CNPJ nao e dado pessoal; o nome do RESPONSAVEL e.',
  },
  {
    tabela: 'fornecedores',
    titular: 'Contato do fornecedor',
    papel: 'operador',
    base_legal: 'execucao_de_contrato',
    finalidade: 'Comprar rastreador e chip.',
    campos: ['nome', 'contato', 'telefone', 'email'],
    retencao_dias: 0,
    descarte: null,
    sugestao: 'Enquanto houver relacao comercial.',
    segue_o_cliente: false,
  },
  {
    tabela: 'operadoras',
    titular: 'Contato da operadora',
    papel: 'operador',
    base_legal: 'execucao_de_contrato',
    finalidade: 'Tratar da linha de dados dos chips.',
    campos: ['contato', 'telefone'],
    retencao_dias: 0,
    descarte: null,
    sugestao: 'Enquanto houver relacao comercial.',
    segue_o_cliente: false,
  },
  {
    tabela: 'installation_points',
    titular: 'Responsavel pelo ponto de instalacao',
    papel: 'operador',
    base_legal: 'execucao_de_contrato',
    finalidade: 'Encaminhar o cliente ao ponto certo.',
    campos: ['responsavel', 'telefone'],
    retencao_dias: 0,
    descarte: null,
    sugestao: 'Enquanto o ponto estiver credenciado.',
    segue_o_cliente: false,
  },
  {
    tabela: 'fiscal_contracts',
    titular: 'Empresa contratante (CNPJ)',
    papel: 'controlador',
    base_legal: 'obrigacao_legal',
    finalidade: 'Emitir nota fiscal do servico prestado a empresa.',
    campos: ['cnpj'],
    retencao_dias: 0,
    descarte: null,
    sugestao: '5 anos, prazo fiscal.',
    segue_o_cliente: false,
  },
]

export const POR_TABELA = new Map(CATALOGO.map((t) => [t.tabela, t]))

/** Uma tabela nao pode estar nas duas listas — seria decisao contraditoria. */
for (const t of CATALOGO) {
  if (SEM_DADO_PESSOAL[t.tabela]) {
    throw new Error(`"${t.tabela}" esta no catalogo E na lista de sem dado pessoal.`)
  }
}

/** O que some quando o titular pede eliminacao, em ordem de dependencia. */
export const SEGUEM_O_CLIENTE = CATALOGO.filter((t) => t.segue_o_cliente).map((t) => t.tabela)

/** O que NAO some, e o motivo — a resposta ao titular precisa dizer isso. */
export const NAO_ELIMINAVEIS = CATALOGO
  .filter((t) => !t.segue_o_cliente && t.base_legal === 'obrigacao_legal')
  .map((t) => ({ tabela: t.tabela, motivo: t.finalidade }))
