/**
 * Os termos da Auditoria em português.
 *
 * A trilha grava o que a ROTA diz (`service-orders`, `test-connection`,
 * `reset-password`) — e deve continuar gravando assim: é o nome estável que a
 * investigação procura, e traduzir no banco quebraria a busca por tudo o que
 * já foi gravado. A tradução é só na TELA (pedido do dono em 26/09/2026).
 *
 * Termo sem tradução aparece como veio, com hífen virando espaço — melhor que
 * sumir: um módulo novo não pode deixar de aparecer na auditoria por falta de
 * uma linha neste arquivo.
 */

const ACOES = {
  criar: 'Criou', alterar: 'Alterou', excluir: 'Excluiu',
  login: 'Entrou no sistema', logout: 'Saiu do sistema', refresh: 'Renovou a sessão',
  '2fa': 'Segundo fator', 'reset-password': 'Redefiniu a senha',
  'test-connection': 'Testou a conexão', testar: 'Testou', 'read-tables': 'Leu as tabelas',
  generate: 'Gerou', 'generate-portal-token': 'Gerou o token do portal',
  gateway: 'Configurou o gateway', webhook: 'Recebeu retorno (webhook)',
  enviar: 'Enviou', 'send-whatsapp': 'Enviou por WhatsApp', 'send-bulk': 'Enviou em lote', send: 'Enviou',
  massa: 'Disparo em massa', reply: 'Respondeu', close: 'Fechou',
  logo: 'Trocou o logo', icone: 'Trocou o ícone', 'marca-do-site': 'Importou a marca do site',
  transmissao: 'Testou a transmissão', optimize: 'Otimizou a rota', reorder: 'Reordenou a rota',
  'confirm-d1': 'Confirmou a véspera (D-1)', start: 'Iniciou', finish: 'Concluiu',
  reabrir: 'Reabriu', cancelar: 'Cancelou', convert: 'Converteu em cliente', transition: 'Moveu no funil',
  pay: 'Marcou como pago', credit: 'Creditou recompensa', inactivate: 'Inativou', reactivate: 'Reativou',
  read: 'Marcou como lida', checklist: 'Salvou o check-list', photos: 'Enviou foto', assinatura: 'Colheu a assinatura',
  items: 'Mexeu nos itens', emitir: 'Emitiu', sincronizar: 'Sincronizou', sync: 'Sincronizou',
  'baixa-manual': 'Deu baixa manual', 'upload-comprovante': 'Enviou o comprovante', 'upload-nf': 'Enviou a nota',
  aplicar: 'Aplicou', permissoes: 'Alterou permissões', interesse: 'Pediu ativação de módulo',
  eliminar: 'Eliminou dados (LGPD)', import: 'Importou', importar: 'Importou', vincular: 'Vinculou',
  desvincular: 'Desvinculou', command: 'Enviou comando ao rastreador', sign: 'Assinou', cancel: 'Cancelou',
  segunda_via: 'Gerou 2ª via', 'segunda-via': 'Gerou 2ª via',
}

const MODULOS = {
  auth: 'Acesso', webhooks: 'Retornos de pagamento', tenants: 'Empresas', empresa: 'Cadastro da empresa',
  users: 'Usuários', settings: 'Configurações', integrations: 'Integrações', automations: 'Automações',
  migration: 'Migração', 'bulk-import': 'Importação em lote', sync: 'Sincronização',
  clients: 'Clientes', leads: 'Funil de vendas', referrals: 'Indicações', indicadores: 'Indicadores (parceiros)',
  contracts: 'Contratos', plans: 'Planos', 'platform-plans': 'Planos da plataforma', precos: 'Preços',
  assinaturas: 'Assinaturas de módulos',
  vehicles: 'Veículos', devices: 'Rastreadores', chips: 'Chips', 'vehicle-assembly': 'Montagem de veículo',
  'device-models': 'Modelos', fornecedores: 'Fornecedores', apns: 'APN', operadoras: 'Operadoras',
  'pacotes-mb': 'Pacotes MB', tecnologias: 'Tecnologias', plates: 'Consulta de placa',
  tracking: 'Rastreamento', geofences: 'Cercas',
  'service-orders': 'Ordens de serviço', agenda: 'Agenda', 'installation-points': 'Pontos de instalação',
  installers: 'Instaladores', sellers: 'Vendedores', payouts: 'Fechamentos',
  invoices: 'Faturas', cobrancas: 'Cobranças', billing: 'Cobrança Asaas', fiscal: 'Nota fiscal',
  dunning: 'Régua de cobrança', reajustes: 'Reajuste anual', indices: 'Índices (IPCA)',
  expenses: 'Despesas', cashflow: 'Fluxo de caixa',
  whatsapp: 'WhatsApp', sms: 'SMS', bot: 'Bot do WhatsApp', 'support-tickets': 'Chamados de suporte',
  notifications: 'Notificações', nps: 'NPS', reports: 'Relatórios', dashboard: 'Painel',
  privacidade: 'Privacidade (LGPD)', auditoria: 'Auditoria', portal: 'Portal do cliente',
}

const PERFIS = {
  super_admin: 'administrador da plataforma', admin: 'administrador', financeiro: 'financeiro',
  supervisor: 'supervisor', vendedor: 'vendedor', instalador: 'técnico', suporte: 'suporte',
}

/**
 * Código de link público (assinatura de contrato, portal) gravado como ação
 * nas linhas anteriores a 26/09/2026. Não é ação nenhuma — é o segredo do
 * link, e por isso a tela não o mostra.
 */
const PARECE_CODIGO = /^[0-9a-f]{16,}$/i

function comoVeio(termo) {
  return String(termo ?? '').replace(/[-_]/g, ' ')
}

export function nomeDaAcao(acao) {
  if (!acao) return '—'
  if (PARECE_CODIGO.test(acao)) return 'Acesso por link'
  return ACOES[acao] ?? comoVeio(acao)
}

export function nomeDoModulo(entidade) {
  if (!entidade) return '—'
  return MODULOS[entidade] ?? comoVeio(entidade)
}

export function nomeDoPerfil(perfil) {
  if (!perfil) return 'sem sessão'
  return PERFIS[perfil] ?? comoVeio(perfil)
}
