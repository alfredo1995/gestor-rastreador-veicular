/**
 * O ROTEIRO DO VIDEO — a ordem em que as telas aparecem.
 *
 * A ordem NAO e a do menu: e a do negocio (venda -> contrato -> OS -> montagem
 * -> ativacao -> cobranca), porque o video existe para alguem ENTENDER o
 * sistema, e o menu nao conta historia nenhuma.
 *
 * `abrirForm: true` manda o gravador clicar no botao "Novo" e fotografar o
 * formulario — e ai que a tela mostra o que ela FAZ, e nao so o que ela lista.
 * Nunca envia nada: fotografa e aperta Esc.
 */
export const SECOES = [
  {
    titulo: 'Visao geral',
    legenda: 'Onde o dono do negocio comeca o dia',
    telas: [
      { rota: '/', nome: 'Painel', desc: 'Indicadores do mes: clientes, placas ativas, faturamento e o que precisa de atencao hoje' },
      { rota: '/strategic', nome: 'Painel Estrategico', desc: 'A leitura de longo prazo: crescimento, retencao e receita recorrente (MRR)' },
      { rota: '/indicadores', nome: 'Indicadores', desc: 'Numeros de operacao e de venda, lado a lado' },
    ],
  },
  {
    titulo: '1. CRM e vendas',
    legenda: 'Como o cliente entra: lead, indicacao, cadastro',
    telas: [
      { rota: '/leads', nome: 'Funil de Vendas', desc: 'Cada oportunidade em seu estagio — novo, contato, proposta, negociacao, fechado', abrirForm: true },
      { rota: '/referrals', nome: 'Indicacoes', desc: 'Cliente que indica cliente: link proprio, acompanhamento e premio' },
      { rota: '/clients', nome: 'Clientes', desc: 'A ficha do cliente: documento, contato, endereco, situacao e historico', abrirForm: true },
      { rota: '/plans', nome: 'Planos / Tabela de Precos', desc: 'O que se vende: mensalidade, periodicidade e o que esta incluso', abrirForm: true },
      { rota: '/contracts', nome: 'Contratos', desc: 'Contrato gerado do modelo, enviado por WhatsApp e assinado pelo cliente no link' },
    ],
  },
  {
    titulo: '2. Cadastros tecnicos',
    legenda: 'O estoque que sustenta a instalacao',
    telas: [
      { rota: '/devices', nome: 'Rastreadores', desc: 'Cada aparelho por IMEI: modelo, situacao e em qual veiculo esta', abrirForm: true },
      { rota: '/chips', nome: 'Chips', desc: 'ICCID, linha, operadora e pacote de dados de cada chip', abrirForm: true },
      { rota: '/device-models', nome: 'Modelos de Rastreador', desc: 'Catalogo de modelos e o protocolo de cada um' },
      { rota: '/operadoras', nome: 'Operadoras', desc: 'Quem fornece a conexao dos chips' },
      { rota: '/apns', nome: 'APNs', desc: 'A configuracao de rede que o rastreador precisa para falar' },
      { rota: '/pacotes-mb', nome: 'Pacotes de Dados', desc: 'Franquia contratada por chip, e o custo dela' },
      { rota: '/tecnologias', nome: 'Tecnologias', desc: '2G, 4G, satelital — o que cada aparelho fala' },
      { rota: '/fornecedores', nome: 'Fornecedores', desc: 'De quem se compra rastreador e chip' },
      { rota: '/vehicles', nome: 'Veiculos', desc: 'A placa: de quem e, qual plano, e desde quando esta ativa', abrirForm: true },
    ],
  },
  {
    titulo: '3. Operacao e campo',
    legenda: 'A instalacao: agenda, ordem de servico, montagem',
    telas: [
      { rota: '/installation-points', nome: 'Pontos de Instalacao', desc: 'As oficinas e parceiros que instalam, com comissao propria' },
      { rota: '/installers', nome: 'Instaladores', desc: 'O tecnico de campo, que abre a ordem no celular' },
      { rota: '/agenda', nome: 'Agenda', desc: 'O dia da equipe de campo: quem atende quem, e onde' },
      { rota: '/service-orders', nome: 'Ordens de Servico', desc: 'Instalacao, manutencao, retirada — com foto, checklist e conferencia de IMEI', abrirForm: true },
      { rota: '/vehicle-assembly', nome: 'Montagem de Veiculo', desc: 'O vinculo rastreador + chip + placa. E aqui que a placa nasce rastreada' },
    ],
  },
  {
    titulo: '4. Rastreamento',
    legenda: 'Onde o veiculo esta — e o que a plataforma reporta',
    telas: [
      { rota: '/tracking', nome: 'Rastreamento', desc: 'Mapa com a ultima posicao de cada veiculo, ignicao e velocidade' },
      { rota: '/sync', nome: 'Sincronizacao', desc: 'A ponte com a plataforma (Traccar/TrackMax): cadastros, posicoes e eventos' },
    ],
  },
  {
    titulo: '5. Financeiro',
    legenda: 'Faturar, cobrar, receber e controlar o caixa',
    telas: [
      { rota: '/invoices', nome: 'Faturas', desc: 'A mensalidade de cada cliente: vencimento, valor e situacao', abrirForm: true },
      { rota: '/cobrancas', nome: 'Cobrancas', desc: 'A cobranca no gateway: boleto, PIX e cartao, com baixa automatica' },
      { rota: '/dunning', nome: 'Regua de Cobranca', desc: 'O que o sistema faz sozinho quando atrasa: lembrete, aviso, suspensao' },
      { rota: '/reajustes', nome: 'Reajustes', desc: 'Correcao anual por indice (IPCA), placa por placa' },
      { rota: '/expenses', nome: 'Contas a Pagar', desc: 'A despesa: fornecedor, categoria, vencimento e pagamento', abrirForm: true },
      { rota: '/cashflow', nome: 'Fluxo de Caixa', desc: 'Entrou, saiu, sobrou — no mes e no acumulado' },
      { rota: '/billing/asaas', nome: 'Asaas', desc: 'A integracao de cobranca: clientes, cobrancas e conciliacao' },
      { rota: '/fiscal', nome: 'Nota Fiscal (NFS-e)', desc: 'Emissao da nota do servico, com os dados do municipio' },
    ],
  },
  {
    titulo: '6. Rede de vendas',
    legenda: 'Quem vende, quem indica, quem instala — e quanto recebe',
    telas: [
      { rota: '/sellers', nome: 'Vendedores', desc: 'O cadastro do vendedor e a regra de comissao dele' },
      { rota: '/comissoes', nome: 'Comissoes', desc: 'A comissao nasce na ATIVACAO da placa — e aqui que ela e paga' },
      { rota: '/fechamentos/vendedores', nome: 'Fechamento de Vendedores', desc: 'O periodo fechado: o que cada vendedor recebe' },
      { rota: '/fechamentos/tecnicos', nome: 'Fechamento de Tecnicos', desc: 'O que a equipe de campo recebe por servico feito' },
      { rota: '/fechamentos/indicadores', nome: 'Fechamento de Indicadores', desc: 'O premio de quem indicou e virou cliente' },
      { rota: '/fechamentos/pontos', nome: 'Fechamento de Pontos', desc: 'O repasse para a oficina parceira' },
    ],
  },
  {
    titulo: '7. Comunicacao com o cliente',
    legenda: 'WhatsApp, SMS, suporte e satisfacao',
    telas: [
      { rota: '/whatsapp', nome: 'WhatsApp', desc: 'Fila de envio, historico e o bot que responde o cliente' },
      { rota: '/whatsapp/massa', nome: 'WhatsApp em Massa', desc: 'Aviso para muitos clientes de uma vez, com filtro de quem recebe' },
      { rota: '/sms', nome: 'SMS', desc: 'O caminho curto quando o WhatsApp nao chega' },
      { rota: '/support-tickets', nome: 'Suporte', desc: 'O chamado do cliente, do aberto ao resolvido' },
      { rota: '/nps', nome: 'NPS', desc: 'A pergunta de satisfacao e a nota que o cliente deu' },
      { rota: '/notifications', nome: 'Notificacoes', desc: 'O que o sistema avisou para a equipe' },
    ],
  },
  {
    titulo: '8. Gestao e controle',
    legenda: 'Relatorios, auditoria e automacao',
    telas: [
      { rota: '/reports', nome: 'Relatorios', desc: 'Os numeros para exportar: clientes, placas, faturamento, operacao' },
      { rota: '/automations', nome: 'Automacoes', desc: 'As rotinas que rodam sozinhas, e em que horario' },
      { rota: '/auditoria', nome: 'Auditoria', desc: 'Quem fez o que, quando, e de qual tela — a trilha que nao se apaga' },
      { rota: '/info-updates', nome: 'Novidades', desc: 'O que mudou no sistema, para a equipe acompanhar' },
    ],
  },
  {
    titulo: '9. Configuracao da empresa',
    legenda: 'Usuarios, integracoes e os ajustes do dia a dia',
    telas: [
      { rota: '/users', nome: 'Usuarios', desc: 'Quem entra no sistema e com qual perfil: admin, financeiro, vendedor, instalador, suporte' },
      { rota: '/integrations', nome: 'Integracoes', desc: 'Plataforma de rastreamento, cobranca, WhatsApp, e-mail — credencial por empresa' },
      { rota: '/settings', nome: 'Configuracoes', desc: 'Marca, dominio proprio, dia de vencimento e as regras da empresa' },
      { rota: '/minha-conta', nome: 'Minha Conta', desc: 'Dados do proprio usuario e troca de senha' },
    ],
  },
]
