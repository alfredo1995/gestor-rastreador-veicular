// ============================================================================
// FONTE ÚNICA da área "Info / Updates" (catálogo de recursos + changelog).
// Editar AQUI para adicionar/alterar recurso ou publicar versão. O layout
// (pages/InfoUpdates.jsx) não deve conter dados de recurso.
//
// "nome" = linguagem de cliente (comercial). "tec" = descrição curta do
// recurso mostrada no card. "ref"/"falta" só aparecem no modo Interno.
// Cada recurso tem origem rastreável na documentação (docs/) ou no código.
// ============================================================================

// --- Status possíveis (cor, rótulo, ícone) ---
// `ic` era `✓ ◐ ⟳ ◇` — símbolo tipográfico, que em 11px vira borrão e não se
// distingue de ruído. Emoji tem forma e cor próprias e lê de longe, que é o
// que um indicador de status precisa fazer.
export const STATUS = {
  IMPLEMENTADO:       { label: 'Implementado',       fg: '#34C759', bg: 'rgba(52,199,89,0.14)',  dot: '●', ic: '✅' },
  PARCIAL:            { label: 'Parcial',             fg: '#FF9500', bg: 'rgba(255,149,0,0.14)',  dot: '●', ic: '🧩' },
  EM_DESENVOLVIMENTO: { label: 'Em desenvolvimento',  fg: '#007AFF', bg: 'rgba(0,122,255,0.14)',  dot: '●', ic: '🔨' },
  PLANEJADO:          { label: 'Planejado',           fg: '#8E8E93', bg: 'rgba(142,142,147,0.16)', dot: '○', ic: '📋' },
}
export const STATUS_ORDER = ['IMPLEMENTADO', 'PARCIAL', 'EM_DESENVOLVIMENTO', 'PLANEJADO']

// --- Categorias (adaptadas ao RASTOR, que é gestão e integra com a
//     plataforma de rastreamento; não faz recepção de GPS/vídeo/CAN) ---
// O `icon` era a SIGLA da categoria (`CV`, `FI`, `OP`…) dentro de um círculo
// colorido. Duas letras não são um ícone: elas se parecem entre si e quem lê
// decora, em vez de reconhecer. As cores seguem as do menu da esquerda.
export const CATEGORIES = [
  { id: 'crm',         nome: 'CRM e Vendas',            icon: '🤝', color: '#34C759' },
  { id: 'financeiro',  nome: 'Financeiro e Cobrança',   icon: '💰', color: '#FF3B30' },
  { id: 'operacional', nome: 'Operacional de Campo',    icon: '🔧', color: '#FF9500' },
  { id: 'rastreamento',nome: 'Rastreamento',            icon: '🛰️', color: '#007AFF' },
  { id: 'retencao',    nome: 'Retenção e Satisfação',   icon: '⭐', color: '#FF2D55' },
  { id: 'cadastros',   nome: 'Cadastros',               icon: '🗂️', color: '#5856D6' },
  { id: 'apps',        nome: 'Aplicativos',             icon: '📱', color: '#30B0C7' },
  { id: 'integracoes', nome: 'Integrações',             icon: '🔌', color: '#32ADE6' },
  { id: 'gestao',      nome: 'Gestão e Infraestrutura', icon: '⚙️', color: '#AF52DE' },
]

// Compatibilidade padrão (a maioria das telas de gestão)
const WEB = { plataformas: 'Web (PWA), Android, iOS', navegadores: 'Chrome, Edge, Safari, Firefox', rastreadores: 'N/A (gestão)' }

// --- Catálogo de recursos ---
export const FEATURES = [
  // ===== CRM e Vendas =====
  { id: 'funil', cat: 'crm', nome: 'Funil de Vendas', status: 'IMPLEMENTADO',
    tec: 'Acompanhe cada oportunidade em um quadro visual, do primeiro contato ao fechamento, e converta um interessado em cliente com um clique. O lead pode apontar o parceiro que indicou, e cada vendedor vê só os leads dele.',
    compat: WEB, ref: 'backend-node/src/modules/leads · frontend/src/pages/Leads.jsx · tabela client_leads · core/escopo-do-dono.ts', atualizado: '2026-09-26' },
  { id: 'clientes', cat: 'crm', nome: 'Cadastro de Clientes', status: 'IMPLEMENTADO',
    tec: 'Cadastro ágil com preenchimento automático de dados por CNPJ e endereço por CEP, aviso de cliente duplicado e máscaras automáticas.',
    compat: WEB, ref: 'frontend/src/pages/Clients.jsx · modules/clients (BrasilAPI/ViaCEP) · tabela clients', atualizado: '2026-05-10' },
  { id: 'indicacao', cat: 'crm', nome: 'Indique e Ganhe', status: 'PARCIAL',
    tec: 'Cada cliente recebe um link exclusivo para indicar novos clientes; a indicação cai direto no funil vinculada a quem indicou.',
    falta: 'A recompensa ainda não vira desconto automático na fatura (hoje é crédito registrado manualmente).',
    compat: WEB, ref: 'modules/referrals · pages/{Referrals,ReferralLanding}.jsx · tabela referrals', atualizado: '2026-05-10' },
  { id: 'vendedores', cat: 'crm', nome: 'Vendedores e Comissões', status: 'IMPLEMENTADO',
    tec: 'Ranking de vendedores, comissões pagas e pendentes, e o vendedor acompanha as próprias comissões.',
    compat: WEB, ref: 'modules/sellers · pages/{Sellers,Comissoes}.jsx · tabelas seller_sales, seller_commissions', atualizado: '2026-09-26' },

  { id: 'indicadores-parceiros', cat: 'crm', nome: 'Indicadores Parceiros', status: 'IMPLEMENTADO',
    tec: 'Cadastre mecânicos, despachantes e corretores que indicam clientes sem serem clientes. O lead aponta quem indicou, e a recompensa entra no fechamento mensal.',
    compat: WEB, ref: 'modules/indicadores · pages/Indicadores.jsx · leads/indicacao-do-lead.ts', atualizado: '2026-09-26' },
  { id: 'comissao-ativacao', cat: 'crm', nome: 'Comissão na Ativação', status: 'IMPLEMENTADO',
    tec: 'Ao concluir a instalação, o serviço é ativado e a comissão do vendedor é gerada automaticamente.',
    compat: WEB, ref: 'service-orders/{ativacao-comercial,comissao-da-ativacao}.ts', atualizado: '2026-09-26' },

  // ===== Financeiro e Cobrança =====
  { id: 'faturas', cat: 'financeiro', nome: 'Faturamento Recorrente', status: 'IMPLEMENTADO',
    tec: 'Geração de faturas com cobrança automática, baixa de pagamento e controle de vencidas.',
    compat: WEB, ref: 'modules/invoices · pages/Invoices.jsx · gateways de cobrança (modules/cobrancas) · tabela invoices', atualizado: '2026-05-10' },
  { id: 'dunning', cat: 'financeiro', nome: 'Cobrança Automática', status: 'IMPLEMENTADO',
    tec: 'Régua de cobrança do lembrete antes do vencimento ao aviso de suspensão, por WhatsApp ou e-mail, sem esforço manual. Oito passos, de D-3 a D+25 (sete avisos e a suspensão).',
    falta: 'Empresas novas já nascem com a régua ligada, inclusive o passo de suspensão (D+25); dá para desligá-lo na tela da Régua. Quando o cliente quita tudo, o rastreamento volta sozinho.',
    compat: WEB, ref: 'modules/dunning · workers/agendador (regua-cobranca 09:00, fila-whatsapp 30s) · tenants/padroes-da-empresa.ts', atualizado: '2026-09-26' },
  { id: 'despesas', cat: 'financeiro', nome: 'Contas a Pagar e Fluxo de Caixa', status: 'IMPLEMENTADO',
    tec: 'Controle de despesas por categoria e visão consolidada do caixa.',
    compat: WEB, ref: 'modules/expenses, modules/cashflow · pages/{Expenses,Cashflow}.jsx', atualizado: '2026-05-10' },
  { id: 'fechamentos', cat: 'financeiro', nome: 'Fechamentos Mensais', status: 'IMPLEMENTADO',
    tec: 'Fechamento mensal de vendedores, técnicos, indicadores (clientes e parceiros) e pontos de instalação, com anexo de comprovante e nota fiscal.',
    compat: WEB, ref: 'modules/payouts · pages/Fechamentos.jsx · tabela payouts', atualizado: '2026-09-26' },

  { id: 'cobrancas', cat: 'financeiro', nome: 'Cobranças', status: 'IMPLEMENTADO',
    tec: 'Emita boleto, PIX, carnê ou assinatura e dê baixa, conforme o que o banco da sua empresa oferece.',
    compat: WEB, ref: 'modules/cobrancas · pages/Cobrancas.jsx', atualizado: '2026-09-26' },
  { id: 'nota-fiscal', cat: 'financeiro', nome: 'Nota Fiscal de Serviço (NFS-e)', status: 'IMPLEMENTADO',
    tec: 'Emissão de NFS-e, inclusive automática ao receber o pagamento. Módulo opcional: aparece no menu só para quem contratou.',
    compat: WEB, ref: 'modules/fiscal · pages/Fiscal.jsx · core/modulos-contratados.ts', atualizado: '2026-09-26' },
  { id: 'reajuste', cat: 'financeiro', nome: 'Reajuste Anual pelo IPCA', status: 'IMPLEMENTADO',
    tec: 'Mostra, placa por placa, o reajuste no aniversário do contrato pelo IPCA, e você escolhe onde aplicar.',
    compat: WEB, ref: 'modules/reajuste · pages/Reajustes.jsx', atualizado: '2026-09-26' },

  // ===== Operacional de Campo =====
  { id: 'os', cat: 'operacional', nome: 'Ordens de Serviço', status: 'IMPLEMENTADO',
    tec: 'Ordens de serviço com itens, check-list e fotos, do agendamento à conclusão. No celular, o técnico preenche o check-list, fotografa, colhe a assinatura e confere se o rastreador está transmitindo antes de encerrar. Cada técnico vê só as ordens dele.',
    compat: WEB, ref: 'modules/service-orders (transmissao.ts) · components/OrdemDeServicoCampo.jsx · core/escopo-do-dono.ts', atualizado: '2026-09-26' },
  { id: 'agenda', cat: 'operacional', nome: 'Agenda de Técnicos', status: 'PARCIAL',
    tec: 'Agenda por dia e semana, com as visitas do técnico organizadas por endereço e lembrete de véspera ao cliente por WhatsApp. O técnico vê só a agenda dele.',
    falta: 'A organização agrupa por endereço, sem cálculo de trajeto no mapa. O lembrete da véspera é disparado por um botão na Agenda, e não sozinho.',
    compat: WEB, ref: 'modules/agenda · pages/Agenda.jsx', atualizado: '2026-09-26' },
  { id: 'app-instalador', cat: 'operacional', nome: 'App do Instalador', status: 'PARCIAL',
    tec: 'Aplicativo para o técnico ver as ordens do dia, preencher checklist, colher assinatura e concluir a instalação no local.',
    falta: 'O técnico já faz tudo isso pelo painel no navegador do celular. O aplicativo nativo está em espera por decisão da empresa, e não está publicado nas lojas.',
    compat: { plataformas: 'Android, iOS', navegadores: 'N/A', rastreadores: 'N/A' },
    ref: 'components/OrdemDeServicoCampo.jsx · mobile/ (Expo, PUBLICACAO.md)', atualizado: '2026-09-26' },
  { id: 'pontos', cat: 'operacional', nome: 'Pontos de Instalação', status: 'IMPLEMENTADO',
    tec: 'Cadastro de pontos e locais de instalação.',
    compat: WEB, ref: 'modules/installation-points · pages/InstallationPoints.jsx', atualizado: '2026-05-09' },

  { id: 'transmissao', cat: 'operacional', nome: 'Teste de Transmissão na Instalação', status: 'IMPLEMENTADO',
    tec: 'Antes de encerrar a ordem, o técnico confere se o rastreador está transmitindo, e o sistema diz o motivo quando não dá para saber.',
    compat: WEB, ref: 'modules/service-orders/transmissao.ts', atualizado: '2026-09-26' },

  // ===== Rastreamento =====
  { id: 'sync', cat: 'rastreamento', nome: 'Sincronização com o Rastreamento', status: 'IMPLEMENTADO',
    tec: 'Conecta o RASTOR à plataforma de rastreamento e mantém veículos, dispositivos e posições em sincronia, por empresa.',
    compat: { plataformas: 'Web', navegadores: 'Chrome, Edge, Safari', rastreadores: 'Via plataforma de rastreamento' },
    ref: 'services/tracking/traccar-client-factory.ts · modules/sync · pages/Sync.jsx', atualizado: '2026-05-08' },
  { id: 'montar', cat: 'rastreamento', nome: 'Montagem de Veículo', status: 'IMPLEMENTADO',
    tec: 'Vincula rastreador, chip e veículo em uma única operação guiada.',
    compat: WEB, ref: 'modules/vehicle-assembly · pages/VehicleAssembly.jsx', atualizado: '2026-05-09' },
  { id: 'tracking', cat: 'rastreamento', nome: 'Localização no Mapa', status: 'IMPLEMENTADO',
    tec: 'Últimas posições dos veículos em lista e no mapa, com o histórico de eventos de cada veículo.',
    compat: WEB, ref: 'pages/Tracking.jsx · components/MapaDispositivos.jsx (OpenStreetMap, sem chave)', atualizado: '2026-09-26' },
  // O nome deste item era "Bloqueio Remoto do Veículo", e isso é uma promessa
  // de venda que o sistema não cumpre: a régua desliga o dispositivo na
  // plataforma — o cliente para de VER o carro. O carro continua andando.
  // Corte de motor existe em `POST /tracking/command`, sem tela, e não é
  // acionado por régua nenhuma.
  { id: 'bloqueio', cat: 'rastreamento', nome: 'Suspensão do Rastreamento', status: 'PARCIAL',
    tec: 'Suspende e reativa o rastreamento pela régua de cobrança quando o cliente fica inadimplente. Suspende o serviço; não imobiliza o veículo.',
    falta: 'Nas empresas novas o passo de suspensão já nasce ligado, e a empresa pode desligá-lo. A reativação acontece sozinha quando o cliente quita o que deve. Requer o veículo vinculado à plataforma.',
    compat: { plataformas: 'Web', navegadores: '-', rastreadores: 'Via plataforma de rastreamento' },
    ref: 'services/tracking/traccar-service.ts · modules/dunning (blockClientDevices)', atualizado: '2026-08-30' },
  { id: 'placa', cat: 'rastreamento', nome: 'Consulta de Placa', status: 'PARCIAL',
    tec: 'Preenche dados do veículo a partir da placa, com cache para agilizar cadastro e importação.',
    falta: 'Franquia de 100 consultas por mês sem contratar nada; acima disso depende do pacote. O cache evita repetir a mesma placa.',
    compat: WEB, ref: 'modules/plates (wdapi2) · tabela plate_cache', atualizado: '2026-08-30' },
  // A TELA SAIU EM 18/09/2026, e o catálogo precisa dizer isso.
  //
  // Quem dispara o alerta de cerca é a PLATAFORMA (TrackMax/Traccar), que
  // mantém os próprios vínculos aparelho→cerca; os eventos chegam prontos em
  // `tracking_events`. O cadastro daqui nunca chegou até lá — `geofence_vehicles`
  // era lido e escrito só pela própria tela de CRUD, e nenhuma automação,
  // notificação ou regra o consultava (medido em 31/08/2026,
  // `modules/geofences/geofences.espelho.ts`).
  //
  // Uma tela que cadastra cerca sem cercar nada é pior que nenhuma: ela promete
  // vigilância que não existe. Cerca se cadastra na plataforma.
  // `status` precisa ser uma chave de STATUS: 'NA PLATAFORMA' deixava o cartão
  // sem etiqueta e fora da contagem (visto em 26/09/2026).
  { id: 'geocercas', cat: 'rastreamento', nome: 'Cercas Virtuais', status: 'PLANEJADO',
    tec: 'Cercas e alertas de entrada e saída são configurados na plataforma de rastreamento; os eventos aparecem no histórico do veículo no RASTOR.',
    falta: 'Não há tela de cercas no RASTOR: cadastrar cerca aqui não chegaria à plataforma, que é quem dispara o alerta.',
    compat: WEB, ref: 'plataforma TrackMax/Traccar · modules/geofences (API) · geofences.espelho.ts', atualizado: '2026-09-18' },

  // ===== Retenção e Satisfação =====
  { id: 'nps', cat: 'retencao', nome: 'Pesquisa de Satisfação', status: 'PARCIAL',
    tec: 'Ao concluir um serviço, o cliente recebe um link para avaliar de 0 a 10; o painel mostra a nota geral e os comentários.',
    falta: 'O disparo sai pelo gancho da conclusão da ordem de serviço, e não por agendamento próprio — pesquisa sem atendimento não faz sentido.',
    compat: WEB, ref: 'modules/nps · pages/{Nps,NpsRespond}.jsx · tabela nps_responses', atualizado: '2026-08-30' },
  { id: 'indicadores', cat: 'retencao', nome: 'Indicadores do Negócio (menu Métricas)', status: 'IMPLEMENTADO',
    tec: 'Receita recorrente, ticket médio, valor do cliente, custo de aquisição, churn e retenção, com evolução mês a mês.',
    compat: WEB, ref: 'endpoint /reports/strategic · pages/Strategic.jsx', atualizado: '2026-05-10' },
  { id: 'historico-status', cat: 'retencao', nome: 'Histórico do Cliente', status: 'IMPLEMENTADO',
    tec: 'Registro de cada mudança de situação do cliente com data, responsável e motivo.',
    compat: WEB, ref: 'tabela client_status_history · modules/clients', atualizado: '2026-03-08' },

  { id: 'disparo-massa', cat: 'retencao', nome: 'Disparo em Massa (WhatsApp, SMS e E-mail)', status: 'IMPLEMENTADO',
    tec: 'Envie um comunicado para um público escolhido pelo WhatsApp, SMS e/ou e-mail, com prévia obrigatória antes de enviar e sem mensagem repetida para o mesmo contato.',
    compat: WEB, ref: 'modules/whatsapp/comunicacao.massa.ts · pages/WhatsAppMassa.jsx', atualizado: '2026-09-26' },

  // ===== Cadastros =====
  { id: 'cad-rastreadores', cat: 'cadastros', nome: 'Rastreadores, Chips e Modelos', status: 'IMPLEMENTADO',
    tec: 'Cadastro de dispositivos, chips e modelos, inclusive TAGs Bluetooth com bateria e vida útil.',
    compat: WEB, ref: 'modules/{devices,chips,device-models} · tabelas devices, chips, device_models', atualizado: '2026-05-09' },
  { id: 'cad-telecom', cat: 'cadastros', nome: 'Operadoras e Conectividade', status: 'IMPLEMENTADO',
    tec: 'Cadastro de fornecedores, operadoras, APNs, pacotes de dados e tecnologias.',
    compat: WEB, ref: 'modules/{fornecedores,apns,operadoras,pacotes-mb,tecnologias}', atualizado: '2026-05-09' },
  { id: 'planos', cat: 'cadastros', nome: 'Planos e Contratos', status: 'IMPLEMENTADO',
    tec: 'Planos com periodicidade e tempo de contrato, e modelos de contrato enviados ao cliente por WhatsApp e e-mail num botão; o cliente assina desenhando na tela, a assinatura sai no PDF e o contrato pode ser conferido pelo código do rodapé.',
    compat: WEB, ref: 'modules/{plans,contracts} · pages/{Plans,Contracts}.jsx · tabelas plans, contract_templates, contracts', atualizado: '2026-03-07' },

  // ===== Aplicativos =====
  { id: 'painel-pwa', cat: 'apps', nome: 'Painel Web Instalável', status: 'IMPLEMENTADO',
    tec: 'Painel que instala como aplicativo no celular e no computador, com visual adaptado ao toque.',
    compat: WEB, ref: 'frontend/ · public/manifest.json (sem modo offline: public/sw.js se desregistra)', atualizado: '2026-09-26' },
  { id: 'app-mobile', cat: 'apps', nome: 'Aplicativo Android e iOS', status: 'PARCIAL',
    tec: 'Aplicativo nativo com o painel na palma da mão.',
    falta: 'As telas hoje são principalmente de consulta; faltam edição no app, mapa nativo e notificações. A publicação nas lojas está em espera por decisão da empresa.',
    compat: { plataformas: 'Android, iOS', navegadores: 'N/A', rastreadores: 'N/A' },
    ref: 'mobile/ (Expo · bundle com.trackmax.rastor)', atualizado: '2026-05-10' },
  { id: 'portal-cliente', cat: 'apps', nome: 'Portal do Cliente', status: 'IMPLEMENTADO',
    tec: 'O cliente recebe o link da fatura e, sem precisar de senha, vê a segunda via com boleto e PIX. Faturas, pagamentos e assinatura também ficam disponíveis por API para o aplicativo de rastreamento.',
    compat: WEB, ref: 'modules/client-portal (/portal/*) · docs/API_PORTAL_CLIENTE.md', atualizado: '2026-05-08' },
  { id: 'push', cat: 'apps', nome: 'Notificações Push', status: 'PLANEJADO',
    tec: 'Avisos em tempo real no aplicativo e no painel.',
    falta: 'Ainda não implementado (requer serviço de notificações e registro de dispositivos).',
    compat: { plataformas: 'Android, iOS, Web', navegadores: '-', rastreadores: 'N/A' },
    ref: '—', atualizado: '2026-05-10' },

  // ===== Integrações =====
  { id: 'int-rastreamento', cat: 'integracoes', nome: 'Integração com o Rastreamento', status: 'IMPLEMENTADO',
    tec: 'Conexão com a plataforma de rastreamento (Traccar/TrackMax) para posições, dispositivos, eventos e suspensão do rastreamento, configurável por empresa.',
    compat: { plataformas: 'Web', navegadores: '-', rastreadores: 'Traccar, TrackMax' },
    ref: 'services/tracking/traccar-client-factory.ts', atualizado: '2026-05-08' },
  { id: 'int-asaas', cat: 'integracoes', nome: 'Cobrança Online (Asaas)', status: 'IMPLEMENTADO',
    tec: 'Emite boleto e PIX, manda o link ao cliente e dá baixa sozinho quando ele paga — sem ninguém conferir extrato.',
    falta: 'Provado de ponta a ponta em 30/08/2026, com o Asaas chamando o painel: baixa recebida, fatura quitada, pagamento gravado. Em produção: 29 cobranças emitidas. O PIX exige a conta aprovada e uma chave criada.',
    compat: WEB, ref: 'services/billing/{asaas-service,asaas-gateway}.ts → modules/cobrancas (tela Cobranças) → webhook /webhooks/payments', atualizado: '2026-08-31' },
  { id: 'int-gateways', cat: 'integracoes', nome: 'Outros meios de pagamento', status: 'PARCIAL',
    tec: 'Além do Asaas, o sistema fala com Efí, Mercado Pago, Cora e Banco Inter pela mesma porta: boleto, PIX, carnê e assinatura, com baixa automática.',
    falta: 'Efí e Cora já cobraram de verdade e o Mercado Pago foi provado em ambiente de teste. Falta só o Banco Inter, que depende de conta PJ (não MEI) para liberar a API.',
    compat: WEB, ref: 'services/billing/registro.ts (campo exercitado) → modules/cobrancas', atualizado: '2026-09-26' },
  { id: 'int-whatsapp', cat: 'integracoes', nome: 'WhatsApp', status: 'PARCIAL',
    tec: 'Envio de mensagens e atendimento automático, usado por cobrança, satisfação, indicação e agenda.',
    falta: 'O provedor confirma o aceite da mensagem, não a entrega ao destinatário — não há endpoint de status. Queda da conexão só aparece na tentativa de envio.',
    compat: WEB, ref: 'services/whatsapp/whatsapp-service.ts · tabela whatsapp_queue', atualizado: '2026-08-30' },
  { id: 'int-email', cat: 'integracoes', nome: 'E-mail Transacional', status: 'PARCIAL',
    tec: 'Envio de e-mails do sistema com o servidor de e-mail da própria empresa.',
    falta: 'Empresa sem servidor próprio usa o da plataforma. Uma verificação diária abre a conexão de verdade e acusa quando o servidor passa a recusar.',
    compat: WEB, ref: 'services/email/email-service.ts · modules/dunning', atualizado: '2026-08-30' },
  { id: 'int-doc', cat: 'integracoes', nome: 'API para Integração', status: 'IMPLEMENTADO',
    tec: 'API documentada para o aplicativo de rastreamento mostrar faturas e segunda via ao cliente final. A documentação fica com a equipe da plataforma.',
    compat: WEB, ref: 'pages/ApiDocs.jsx (/admin/api-docs) · docs/API_PORTAL_CLIENTE.md', atualizado: '2026-09-26' },

  { id: 'sms', cat: 'integracoes', nome: 'SMS', status: 'IMPLEMENTADO',
    tec: 'Envio individual ou em lote, saldo de créditos e confirmação de entrega pela operadora.',
    compat: WEB, ref: 'modules/sms · pages/Sms.jsx', atualizado: '2026-09-26' },

  // ===== Gestão e Infraestrutura =====
  { id: 'multitenant', cat: 'gestao', nome: 'Multiempresa e Perfis de Acesso', status: 'IMPLEMENTADO',
    tec: 'Uma plataforma para várias empresas com dados isolados, seis perfis de acesso e permissões por usuário, tela a tela.',
    compat: WEB, ref: 'middleware tenant/profile · core/permissoes.ts · tabela tenants', atualizado: '2026-09-26' },
  { id: 'seguranca', cat: 'gestao', nome: 'Segurança e Criptografia', status: 'IMPLEMENTADO',
    tec: 'Credenciais criptografadas, proteção contra ataques, login com token e senhas com hash forte.',
    falta: 'O limite de login por IP e por e-mail está ativo. Ele depende de o número de proxies estar certo na configuração — com o valor errado, o mundo inteiro conta como um IP só.',
    compat: WEB, ref: 'backend-node/src/core/{crypto,security,senha}.ts', atualizado: '2026-08-30' },
  { id: 'relatorios', cat: 'gestao', nome: 'Relatórios', status: 'IMPLEMENTADO',
    tec: 'Relatórios financeiros, de vendedores, de instalações e de clientes.',
    compat: WEB, ref: 'modules/reports · pages/Reports.jsx', atualizado: '2026-05-10' },
  { id: 'automacoes', cat: 'gestao', nome: 'Automações', status: 'PARCIAL',
    tec: 'Ações de cobrança em um clique (marcar inadimplentes, gerar faturas, lembretes por WhatsApp) e acompanhamento das rotinas automáticas.',
    falta: 'Os botões de SMS e e-mail desta tela ainda não funcionam — use o Disparo em Massa ou a Régua. Régua, faturas recorrentes e fila de WhatsApp já rodam sozinhas todo dia.',
    compat: WEB, ref: 'modules/automations · pages/Automations.jsx · workers/agendador.ts', atualizado: '2026-09-26' },
  { id: 'suporte', cat: 'gestao', nome: 'Suporte ao Cliente', status: 'IMPLEMENTADO',
    tec: 'Abertura de chamados com responsável escolhido, respostas e a conversa completa: quem respondeu, com qual perfil, e o que foi feito.',
    compat: WEB, ref: 'modules/support-tickets · pages/SupportTickets.jsx · components/ConversaDoChamado.jsx', atualizado: '2026-09-26' },
  { id: 'bulk', cat: 'gestao', nome: 'Importação em Massa', status: 'IMPLEMENTADO',
    tec: 'Importação por planilha de veículos, clientes, rastreadores e chips, com detecção de duplicados, feita pela nossa equipe na implantação.',
    compat: WEB, ref: 'modules/bulk-import · pages/BulkImport.jsx (/admin/bulk-import)', atualizado: '2026-09-26' },
  { id: 'permissoes', cat: 'gestao', nome: 'Permissões por Usuário', status: 'IMPLEMENTADO',
    tec: 'Marque, tela a tela, o que cada pessoa pode ver ou alterar. O menu mostra só o que ela pode abrir, e o sistema recusa o resto.',
    compat: WEB, ref: 'core/permissoes.ts · components/PermissoesDoUsuario.jsx', atualizado: '2026-09-26' },
  { id: 'escopo-dono', cat: 'gestao', nome: 'Cada Um Vê o Que É Seu', status: 'IMPLEMENTADO',
    tec: 'O técnico vê só as próprias ordens e a própria agenda; o vendedor vê só os próprios leads e clientes.',
    compat: WEB, ref: 'core/escopo-do-dono.ts', atualizado: '2026-09-26' },
  { id: 'minha-conta', cat: 'gestao', nome: 'Minha Conta: Plano e Módulos', status: 'IMPLEMENTADO',
    tec: 'Veja o plano contratado, quanto paga e os módulos ativos. Para um módulo que ainda não tem, clique em "Quero ativar" e nosso comercial entra em contato.',
    compat: WEB, ref: 'modules/empresa/empresa.contratacao.ts · pages/MinhaConta.jsx', atualizado: '2026-09-26' },
  { id: 'dominio-proprio', cat: 'gestao', nome: 'Domínio e Marca Própria', status: 'PARCIAL',
    tec: 'Links de cobrança, pesquisa e contrato saem no domínio da sua empresa, com seu logo no login, na aba e no ícone do celular.',
    falta: 'Apontar o domínio e emitir o certificado é feito pela nossa equipe.',
    compat: WEB, ref: 'core/dominio-do-tenant.ts · modules/marca', atualizado: '2026-09-26' },
  { id: 'notificacoes', cat: 'gestao', nome: 'Central de Notificações', status: 'IMPLEMENTADO',
    tec: 'Avisos do sistema dentro do painel, com contador de não lidas.',
    compat: WEB, ref: 'modules/notifications · pages/Notifications.jsx', atualizado: '2026-09-26' },
  { id: 'auditoria', cat: 'gestao', nome: 'Auditoria', status: 'IMPLEMENTADO',
    tec: 'Registro de quem alterou o quê e quando, em português, visível ao administrador.',
    compat: WEB, ref: 'modules/auditoria · pages/Auditoria.jsx', atualizado: '2026-09-26' },
  { id: 'aviso-plano', cat: 'gestao', nome: 'Aviso de Limite do Plano', status: 'IMPLEMENTADO',
    tec: 'O painel avisa quando a empresa passa do número de veículos do plano contratado.',
    compat: WEB, ref: 'components/AvisoDeLimiteDoPlano.jsx', atualizado: '2026-09-26' },
  { id: 'deploy', cat: 'gestao', nome: 'Infraestrutura em Nuvem', status: 'IMPLEMENTADO',
    tec: 'Ambiente em contêineres com banco, API e servidor web, publicação repetível e HTTPS.',
    compat: { plataformas: 'Servidor (VPS)', navegadores: '-', rastreadores: 'N/A' },
    ref: 'docker-compose.yml · deploy/vps/ · docs/09-INFRAESTRUTURA-DEPLOY.md', atualizado: '2026-08-05' },
  { id: 'video', cat: 'gestao', nome: 'Vídeo Embarcado e Telemetria', status: 'PLANEJADO',
    tec: 'Câmeras embarcadas e telemetria avançada (CAN) são recursos da plataforma de rastreamento; no RASTOR entrariam como visão integrada.',
    falta: 'Sem tela dedicada no RASTOR hoje; depende de definição de integração.',
    compat: { plataformas: '-', navegadores: '-', rastreadores: 'Via plataforma de rastreamento' },
    ref: '— (fora do escopo atual do RASTOR)', atualizado: '2026-08-05' },
]

// --- Changelog (mais recente primeiro) ---
export const CHANGELOG = [
  { versao: 'v6.8.63', data: '2026-10-01', itens: [
    'Padrão visual novo no painel inteiro: cada lista vira cartão, com cor e ícone por tipo de informação — tabela que rolava para o lado no celular deixou de existir em Relatórios, Fechamentos, Cobranças, Contratos, Régua, Agenda, Dashboard, Auditoria, Nota Fiscal e Indicadores.',
    'Todo botão passa a ter ícone: as letras soltas (V, E, X, $, W, S, @, Q) saíram — elas só se entendiam parando o mouse em cima, o que no celular não existe.',
    'Botão que saía pela direita da tela no celular: corrigido em 28 cabeçalhos.',
    'Tema escuro: 14 cores que caíam no claro por engano, deixando caixas brancas sobre fundo preto.',
    'Automações: cada rotina diz o que faz, e a tela avisa ANTES do clique se a ação vai alcançar o cliente.',
    'Auditoria: linha do tempo por dia, com o que foi recusado em vermelho.',
  ]},
  { versao: 'v6.8.62', data: '2026-09-26', itens: [
    'Permissões por usuário, tela a tela (ver e alterar), e menu de cada perfil só com o que é dele.',
    'Técnico vê só as próprias ordens e agenda; vendedor, só os próprios leads e clientes.',
    'Indicadores parceiros: quem indica sem ser cliente, ligado ao lead e ao fechamento mensal.',
    'Disparo em massa por WhatsApp, SMS e/ou e-mail, com prévia por canal.',
    'Minha Conta com plano, módulos e "Quero ativar"; Nota Fiscal só aparece para quem contratou.',
    'Chamados de suporte com responsável e a conversa completa (botão 👁️).',
    'Auditoria em português; menu "Gestão" passa a se chamar "Métricas".',
  ]},
  { versao: 'Deploy em Nuvem + Documentação', data: '2026-08-05', itens: [
    'RASTOR publicado em novo servidor com HTTPS (painel.rastor.com.br).',
    'Documentação técnica completa da plataforma.',
    'Melhorias de responsividade no celular e tablet.',
  ]},
  { versao: 'v6.3.0', data: '2026-05-10', itens: [
    'Indicadores do negócio, Funil de Vendas e Cobrança Automática.',
    'Agenda e App do Instalador, Pesquisa de Satisfação, Indique e Ganhe, Fechamentos.',
    'Novo painel inicial de gestão.',
  ]},
  { versao: 'v6.2.0', data: '2026-05-09', itens: [
    'Aplicativo Android/iOS com o painel completo.',
  ]},
  { versao: 'v6.1.0', data: '2026-05-09', itens: [
    'Painel pronto para uso no celular (instalável) e base do aplicativo.',
  ]},
  { versao: 'v6.0.0', data: '2026-05-08', itens: [
    'Nova geração do sistema, mais rápida, com primeiro deploy em servidor dedicado.',
  ]},
  { versao: 'v5.5', data: '2026-05-07', itens: [
    'Reforço de segurança e da integração com o rastreamento.',
  ]},
  { versao: 'v5.4', data: '2026-03-09', itens: [
    'Cadastros de rastreadores, operadoras, chips e conectividade.',
  ]},
  { versao: 'v5.3', data: '2026-03-08', itens: [
    'Novo cadastro de clientes com preenchimento automático e histórico.',
  ]},
  { versao: 'v5.0', data: '2026-03-07', itens: [
    'Clientes, Planos e Contratos completos, com assinatura digital.',
  ]},
]
