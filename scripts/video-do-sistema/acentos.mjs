/**
 * O TEXTO QUE APARECE NO VIDEO, acentuado.
 *
 * O roteiro (`telas.mjs`) e codigo, e codigo neste repositorio e escrito sem
 * acento. O video nao e codigo: ele vai ser mostrado para gente, e "estagio"
 * e "negociacao" na legenda de um video de apresentacao parecem erro de
 * digitacao. Entao a legenda vive aqui, em portugues de verdade, e o passo de
 * montagem troca o texto do quadro — a imagem nao muda, so a faixa.
 */
export const CAPAS = {
  capa: {
    kicker: 'ERP de rastreamento veicular',
    titulo: 'RASTOR',
    linhas: [
      'O sistema que faz uma empresa de rastreamento funcionar como negócio:',
      'cliente, contrato, instalação, estoque de rastreadores, cobrança e comissão.',
    ],
  },
  aviso: {
    kicker: 'Antes de começar',
    titulo: 'A diferença que explica tudo',
    linhas: [
      'A plataforma de rastreamento sabe ONDE o veículo está.',
      'O RASTOR sabe DE QUEM ele é, se o cliente pagou, quem instalou e quanto de comissão gerou.',
      '<br>Este vídeo roda na empresa de teste — nenhum dado de cliente real aparece.',
    ],
  },
  fim: {
    kicker: 'Resumo',
    titulo: 'Do lead ao recebimento, num só lugar',
    linhas: [
      'Venda → contrato assinado → ordem de serviço → montagem do conjunto → ativação da placa → cobrança e comissão.',
      '<br>Cada empresa vê apenas os próprios dados, com usuário, perfil e integrações separados.',
    ],
  },
}

/** Uma entrada por seção, NA MESMA ORDEM de `telas.mjs`. */
export const SECOES_TEXTO = [
  { titulo: 'Visão geral', legenda: 'Onde o dono do negócio começa o dia' },
  { titulo: '1. CRM e vendas', legenda: 'Como o cliente entra: lead, indicação, cadastro' },
  { titulo: '2. Cadastros técnicos', legenda: 'O estoque que sustenta a instalação' },
  { titulo: '3. Operação e campo', legenda: 'A instalação: agenda, ordem de serviço, montagem' },
  { titulo: '4. Rastreamento', legenda: 'Onde o veículo está — e o que a plataforma reporta' },
  { titulo: '5. Financeiro', legenda: 'Faturar, cobrar, receber e controlar o caixa' },
  { titulo: '6. Rede de vendas', legenda: 'Quem vende, quem indica, quem instala — e quanto recebe' },
  { titulo: '7. Comunicação com o cliente', legenda: 'WhatsApp, SMS, suporte e satisfação' },
  { titulo: '8. Gestão e controle', legenda: 'Relatórios, auditoria e automação' },
  { titulo: '9. Configuração da empresa', legenda: 'Usuários, integrações e os ajustes do dia a dia' },
]

/** rota -> como a tela aparece na faixa do vídeo. */
export const TELAS_TEXTO = {
  '/': ['Painel', 'Indicadores do mês: clientes, placas ativas, faturamento e o que precisa de atenção hoje'],
  '/strategic': ['Painel Estratégico', 'A leitura de longo prazo: crescimento, retenção e receita recorrente (MRR)'],
  '/indicadores': ['Indicadores', 'Números de operação e de venda, lado a lado'],
  '/leads': ['Funil de Vendas', 'Cada oportunidade em seu estágio — novo, contato, proposta, negociação, fechado'],
  '/referrals': ['Indicações', 'Cliente que indica cliente: link próprio, acompanhamento e prêmio'],
  '/clients': ['Clientes', 'A ficha do cliente: documento, contato, endereço, situação e histórico'],
  '/plans': ['Planos / Tabela de Preços', 'O que se vende: mensalidade, periodicidade e o que está incluso'],
  '/contracts': ['Contratos', 'Contrato gerado do modelo, enviado por WhatsApp e assinado pelo cliente no link'],
  '/devices': ['Rastreadores', 'Cada aparelho por IMEI: modelo, situação e em qual veículo está'],
  '/chips': ['Chips', 'ICCID, linha, operadora e pacote de dados de cada chip'],
  '/device-models': ['Modelos de Rastreador', 'Catálogo de modelos e o protocolo de cada um'],
  '/operadoras': ['Operadoras', 'Quem fornece a conexão dos chips'],
  '/apns': ['APNs', 'A configuração de rede que o rastreador precisa para falar'],
  '/pacotes-mb': ['Pacotes de Dados', 'Franquia contratada por chip, e o custo dela'],
  '/tecnologias': ['Tecnologias', '2G, 4G, satelital — o que cada aparelho fala'],
  '/fornecedores': ['Fornecedores', 'De quem se compra rastreador e chip'],
  '/vehicles': ['Veículos', 'A placa: de quem é, qual plano, e desde quando está ativa'],
  '/installation-points': ['Pontos de Instalação', 'As oficinas e parceiros que instalam, com comissão própria'],
  '/installers': ['Instaladores', 'O técnico de campo, que abre a ordem no celular'],
  '/agenda': ['Agenda', 'O dia da equipe de campo: quem atende quem, e onde'],
  '/service-orders': ['Ordens de Serviço', 'Instalação, manutenção, retirada — com foto, checklist e conferência de IMEI'],
  '/vehicle-assembly': ['Montagem de Veículo', 'O vínculo rastreador + chip + placa. É aqui que a placa nasce rastreada'],
  '/tracking': ['Rastreamento', 'Mapa com a última posição de cada veículo, ignição e velocidade'],
  '/sync': ['Sincronização', 'A ponte com a plataforma (Traccar/TrackMax): cadastros, posições e eventos'],
  '/invoices': ['Faturas', 'A mensalidade de cada cliente: vencimento, valor e situação'],
  '/cobrancas': ['Cobranças', 'A cobrança no gateway: boleto, PIX e cartão, com baixa automática'],
  '/dunning': ['Régua de Cobrança', 'O que o sistema faz sozinho quando atrasa: lembrete, aviso, suspensão'],
  '/reajustes': ['Reajustes', 'Correção anual por índice (IPCA), placa por placa'],
  '/expenses': ['Contas a Pagar', 'A despesa: fornecedor, categoria, vencimento e pagamento'],
  '/cashflow': ['Fluxo de Caixa', 'Entrou, saiu, sobrou — no mês e no acumulado'],
  '/billing/asaas': ['Asaas', 'A integração de cobrança: clientes, cobranças e conciliação'],
  '/fiscal': ['Nota Fiscal (NFS-e)', 'Emissão da nota do serviço, com os dados do município'],
  '/sellers': ['Vendedores', 'O cadastro do vendedor e a regra de comissão dele'],
  '/comissoes': ['Comissões', 'A comissão nasce na ATIVAÇÃO da placa — é aqui que ela é paga'],
  '/fechamentos/vendedores': ['Fechamento de Vendedores', 'O período fechado: o que cada vendedor recebe'],
  '/fechamentos/tecnicos': ['Fechamento de Técnicos', 'O que a equipe de campo recebe por serviço feito'],
  '/fechamentos/indicadores': ['Fechamento de Indicadores', 'O prêmio de quem indicou e virou cliente'],
  '/fechamentos/pontos': ['Fechamento de Pontos', 'O repasse para a oficina parceira'],
  '/whatsapp': ['WhatsApp', 'Fila de envio, histórico e o bot que responde o cliente'],
  '/whatsapp/massa': ['WhatsApp em Massa', 'Aviso para muitos clientes de uma vez, com filtro de quem recebe'],
  '/sms': ['SMS', 'O caminho curto quando o WhatsApp não chega'],
  '/support-tickets': ['Suporte', 'O chamado do cliente, do aberto ao resolvido'],
  '/nps': ['NPS', 'A pergunta de satisfação e a nota que o cliente deu'],
  '/notifications': ['Notificações', 'O que o sistema avisou para a equipe'],
  '/reports': ['Relatórios', 'Os números para exportar: clientes, placas, faturamento, operação'],
  '/automations': ['Automações', 'As rotinas que rodam sozinhas, e em que horário'],
  '/auditoria': ['Auditoria', 'Quem fez o quê, quando, e de qual tela — a trilha que não se apaga'],
  '/info-updates': ['Novidades', 'O que mudou no sistema, para a equipe acompanhar'],
  '/users': ['Usuários', 'Quem entra no sistema e com qual perfil: admin, financeiro, vendedor, instalador, suporte'],
  '/integrations': ['Integrações', 'Plataforma de rastreamento, cobrança, WhatsApp, e-mail — credencial por empresa'],
  '/settings': ['Configurações', 'Marca, domínio próprio, dia de vencimento e as regras da empresa'],
  '/minha-conta': ['Minha Conta', 'Dados do próprio usuário e troca de senha'],
  '/login': ['Entrada no sistema', 'Um login por pessoa, com perfil próprio — e segundo fator quando a empresa exige'],
}

export const LEGENDA_FORM = 'Formulário em seções — e só leitura: nada foi salvo nesta gravação'
export const LEGENDA_ROLAGEM = 'continuação da mesma tela'
