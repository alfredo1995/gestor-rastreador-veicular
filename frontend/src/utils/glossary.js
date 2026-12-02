// Dicionario centralizado de termos e siglas usados no painel.
// O componente <T term="MRR" /> consulta este dicionario e mostra
// um tooltip ao passar o mouse com a explicacao em portugues simples.
//
// Adicione novos termos aqui (chave em UPPERCASE, valor com explicacao
// curta) sempre que aparecer uma sigla nova nas telas.

export const GLOSSARY = {
  // === Indicadores SaaS ===
  MRR:        'Monthly Recurring Revenue · Receita recorrente mensal: soma das mensalidades de todos os clientes ativos.',
  ARR:        'Annual Recurring Revenue · Receita recorrente anualizada (MRR × 12).',
  ARPU:       'Average Revenue Per User · Receita média por cliente ativo (MRR ÷ nº clientes).',
  LTV:        'Lifetime Value · Valor que um cliente deixa em receita ao longo da vida (ARPU × meses médios de permanência).',
  CAC:        'Customer Acquisition Cost · Custo de aquisição de cliente (gastos de marketing + comissões ÷ novos clientes do período).',
  PAYBACK:    'Tempo, em meses, para um cliente cobrir o seu CAC (CAC ÷ ARPU). Saudável fica abaixo de 12 meses.',
  CHURN:      'Taxa de cancelamento: % do MRR perdido por clientes que saem no período. Saudável fica abaixo de 2% ao mês.',
  COHORT:     'Coorte: grupo de clientes que entrou em um mesmo período (mês de cadastro) usado para medir retenção ao longo do tempo.',
  RETENTION:  'Retention · Quanto % dos clientes de uma coorte continua ativo N meses depois.',
  KPI:        'Key Performance Indicator · Indicador-chave que mede o desempenho de uma área.',

  // === Funil / Vendas ===
  CRM:        'Customer Relationship Management · Sistema/processo de gestão do relacionamento com clientes e leads.',
  LEAD:       'Cliente potencial: pessoa interessada que ainda não comprou. Vive no funil até virar cliente (ganho) ou sair (perdido).',
  PIPELINE:   'Funil de vendas: etapas que um lead percorre do primeiro contato até o fechamento.',
  WIN_RATE:   'Win Rate · % de leads fechados que foram ganhos (ganhos ÷ (ganhos + perdidos)).',

  // === Cobranca ===
  DUNNING:    'Dunning · Régua de cobrança automatizada: sequência de ações (lembretes, bloqueios) executadas em torno do vencimento da fatura.',
  DSO:        'Days Sales Outstanding · Prazo médio em dias para receber uma venda já faturada.',

  // === NPS / Satisfacao ===
  NPS:        'Net Promoter Score · Pesquisa "de 0 a 10, quanto recomendaria?" Score = % Promotores − % Detratores. Acima de 75 é excelente.',
  PROMOTOR:   'Cliente que respondeu nota 9 ou 10 no NPS. Tende a indicar a empresa.',
  NEUTRO:     'Cliente que respondeu nota 7 ou 8 no NPS. Satisfeito mas não engajado.',
  DETRATOR:   'Cliente que respondeu nota de 0 a 6 no NPS. Pode prejudicar a marca.',

  // === Hardware / Telecom ===
  IMEI:       'International Mobile Equipment Identity · Número único de 15 dígitos que identifica o rastreador.',
  ICCID:      'Integrated Circuit Card Identifier · Número único de 19-20 dígitos que identifica um chip SIM.',
  APN:        'Access Point Name · Configuração que o chip usa para acessar a internet móvel.',
  GSM:        'Rede de telefonia móvel celular tradicional (2G/3G/4G).',
  BLE:        'Bluetooth Low Energy · Comunicação sem fio de curto alcance e baixo consumo, usada em TAGs.',
  TAG:        'Etiqueta de rastreamento Bluetooth (sem chip celular). Custo baixo, autonomia anos. Estilo AirTag.',
  IP67:       'Padrão de proteção: resistente a poeira (6) e à imersão em água até 1 metro por 30 minutos (7).',
  GPS:        'Global Positioning System · Sistema de posicionamento por satélite.',
  '4G':       'Quarta geração de telefonia móvel. Maior velocidade que 2G/3G, melhor cobertura para rastreamento em tempo real.',
  '2G':       'Segunda geração de telefonia móvel. Conexão mais lenta mas amplamente disponível.',
  IOT:        'Internet of Things · "Internet das Coisas". Equipamentos conectados que enviam dados sem intervenção humana.',
  MVNO:       'Mobile Virtual Network Operator · Operadora virtual que aluga rede de outras (ex.: chips brancos para rastreamento).',
  TLS:        'Transport Layer Security · Criptografia que protege a comunicação na internet (HTTPS).',

  // === Tech / API ===
  API:        'Application Programming Interface · Interface que permite que sistemas conversem entre si.',
  JWT:        'JSON Web Token · Tipo de token de autenticação assinado, usado em APIs.',
  TOKEN:      'Chave gerada pelo sistema para identificar uma sessão ou link único (ex.: link de NPS).',
  WEBHOOK:    'URL que o sistema externo chama para avisar de um evento (ex.: pagamento confirmado).',
  PWA:        'Progressive Web App · Aplicativo web que roda como app nativo (instalável, offline).',
  SAAS:       'Software as a Service · Software vendido como assinatura mensal (modelo do RASTOR).',
  SMTP:       'Simple Mail Transfer Protocol · Protocolo padrão para envio de e-mails.',

  // === Outros ===
  DASHBOARD:  'Painel central com indicadores principais resumidos.',
  STATUS:     'Estado atual de um registro (ativo, inativo, pendente, etc).',
  D1:         'Linguagem da régua: D-1 = 1 dia ANTES do vencimento, D+1 = 1 dia APÓS, e assim por diante.',
  OS:         'Ordem de Serviço · Tarefa atribuída a um técnico (instalação, manutenção, retirada).',
}

// Aliases (variantes ou sinonimos apontando pra mesma entrada)
const ALIASES = {
  'MRR ': 'MRR',
  'PAYBACK': 'PAYBACK',
  'CHURN RATE': 'CHURN',
  'WIN RATE': 'WIN_RATE',
  'DUNNING': 'DUNNING',
  'PROMOTORES': 'PROMOTOR',
  'NEUTROS': 'NEUTRO',
  'DETRATORES': 'DETRATOR',
  'COHORTS': 'COHORT',
  'COORTE': 'COHORT',
  'COORTES': 'COHORT',
  'RETENCAO': 'RETENTION',
  'RETENÇÃO': 'RETENTION',
  '4G BLE': '4G',
}

export function lookup(term) {
  if (!term) return null
  const key = String(term).toUpperCase().replace(/\s+/g, ' ').trim()
  if (GLOSSARY[key]) return GLOSSARY[key]
  if (ALIASES[key] && GLOSSARY[ALIASES[key]]) return GLOSSARY[ALIASES[key]]
  return null
}
