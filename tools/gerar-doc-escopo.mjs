/**
 * Gera docs/escopo-lancamento-rastor.docx — o relatorio da reuniao de escopo
 * em formato que o Google Drive converte em Google Doc mantendo titulos,
 * tabelas e negrito.
 *
 * O conteudo esta aqui dentro, e nao num .md convertido, porque as descricoes
 * de modulo precisam acompanhar o codigo: quando um modulo mudar de tamanho ou
 * ganhar teste, e este arquivo que se atualiza e o documento se regenera.
 *
 * Dependencia unica, NAO declarada no projeto (e ferramenta avulsa):
 *   npm i docx
 *   node tools/gerar-doc-escopo.mjs docs/escopo-lancamento-rastor.docx
 *
 * Numeros conferidos com tools/map-modules.mjs.
 */
import fs from 'node:fs'
import {
  Document, Packer, Paragraph, TextRun, HeadingLevel,
  Table, TableRow, TableCell, WidthType, BorderStyle, ShadingType,
} from 'docx'

const AZUL = '0B5FD0'
const CINZA = '6B7686'
const LARANJA = '9A5300'
const VERDE = '0E6E45'
const VERMELHO = 'B42318'
const ROXO = '7A3E9D'
const FUNDO_CAB = 'ECEFF4'

// ── helpers de composição ────────────────────────────────────────────────
const p = (texto, o = {}) => new Paragraph({
  spacing: { after: o.after ?? 120, before: o.before ?? 0 },
  alignment: o.align,
  children: [new TextRun({ text: texto, size: o.size ?? 21, color: o.cor, bold: o.bold, italics: o.italico })],
})

/** Parágrafo com trechos em negrito: partes = [[texto, negrito?], ...] */
const pRico = (partes, o = {}) => new Paragraph({
  spacing: { after: o.after ?? 120, before: o.before ?? 0 },
  indent: o.indent,
  children: partes.map(([t, b]) => new TextRun({
    text: t, size: o.size ?? 21, bold: b, color: o.cor,
  })),
})

const h1 = (t) => new Paragraph({
  heading: HeadingLevel.HEADING_1, spacing: { before: 360, after: 140 },
  children: [new TextRun({ text: t, size: 30, bold: true, color: '101419' })],
})

const h2 = (t, etiqueta, cor) => new Paragraph({
  heading: HeadingLevel.HEADING_2, spacing: { before: 320, after: 60 },
  children: [
    new TextRun({ text: t, size: 26, bold: true, color: '101419' }),
    ...(etiqueta ? [new TextRun({ text: `   ${etiqueta}`, size: 18, bold: true, color: cor })] : []),
  ],
})

const celula = (filhos, o = {}) => new TableCell({
  children: Array.isArray(filhos) ? filhos : [filhos],
  width: o.largura ? { size: o.largura, type: WidthType.PERCENTAGE } : undefined,
  shading: o.fundo ? { type: ShadingType.CLEAR, fill: o.fundo } : undefined,
  margins: { top: 90, bottom: 90, left: 130, right: 130 },
})

const BORDA = { style: BorderStyle.SINGLE, size: 2, color: 'D8DEE7' }
const bordas = { top: BORDA, bottom: BORDA, left: BORDA, right: BORDA, insideHorizontal: BORDA, insideVertical: BORDA }

/** Tabela simples: cabeçalhos + linhas de strings. */
function tabela(cabs, linhas, larguras) {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: bordas,
    rows: [
      new TableRow({
        tableHeader: true,
        children: cabs.map((c, i) => celula(
          p(c, { bold: true, size: 18, cor: CINZA, after: 0 }),
          { largura: larguras?.[i], fundo: FUNDO_CAB }
        )),
      }),
      ...linhas.map((l) => new TableRow({
        children: l.map((c, i) => celula(
          p(String(c), { size: 19, after: 0, cor: i === 0 ? '101419' : undefined, bold: i === 0 }),
          { largura: larguras?.[i] }
        )),
      })),
    ],
  })
}

/** Bloco de módulo da zona de decisão: nome, métricas, descrição, peso. */
function blocoModulo(m) {
  const saida = [
    new Paragraph({
      spacing: { before: 220, after: 30 },
      children: [
        new TextRun({ text: m.nome, size: 22, bold: true, color: '101419', font: 'Consolas' }),
        new TextRun({ text: `   ${m.metricas}`, size: 17, color: CINZA }),
      ],
    }),
    p(m.desc, { size: 21, after: m.peso ? 60 : 140 }),
  ]
  if (m.peso) {
    saida.push(pRico(
      [['Pesa na decisão: ', true], [m.peso, false]],
      { size: 20, cor: m.alerta ? VERMELHO : LARANJA, after: 140, indent: { left: 220 } }
    ))
  }
  return saida
}

// ── conteúdo ─────────────────────────────────────────────────────────────
const DECISAO = [
  { nome: 'dunning', metricas: '676 linhas · 11 rotas · CC 15 · com teste',
    desc: 'Régua de cobrança automática. Define regras e passos — 3 dias após vencer manda WhatsApp, 15 dias bloqueia o veículo — e executa em lote.',
    peso: 'é o maior módulo do sistema e o que mais toca o cliente final. Bloquear veículo por engano é dano direto e imediato. Era aqui que cada passo disparava um dia antes.' },
  { nome: 'payouts', metricas: '445 linhas · 10 rotas · CC 26 · com teste',
    desc: 'Fechamento de pagamento de vendedores e técnicos por período. Calcula a partir das comissões e das OS concluídas, aceita comprovante e nota fiscal anexados.',
    peso: 'a segunda função mais densa do sistema. Três defeitos já encontrados aqui, um deles só apareceu ao escrever o teste.' },
  { nome: 'reports', metricas: '434 linhas · 5 rotas · CC 24 · SEM teste',
    desc: 'Cinco relatórios: financeiro, vendedores, instalações, clientes e estratégico.',
    peso: 'sem teste, alta complexidade, e carrega TODOS os clientes do tenant na memória para montar o relatório. Degrada conforme o cliente cresce.', alerta: true },
  { nome: 'service-orders', metricas: '404 linhas · 12 rotas · CC 9 · SEM teste',
    desc: 'Ordem de serviço de instalação e manutenção: itens usados, checklist, fotos, concluir e cancelar.',
    peso: '12 rotas sem nenhum teste. É o registro do trabalho do técnico em campo — se a operação usa técnico próprio, dificilmente sai.' },
  { nome: 'agenda', metricas: '396 linhas · 8 rotas · CC 12 · com teste',
    desc: 'Agenda do instalador: o dia dele, iniciar e concluir OS pelo celular, visão semanal, otimização de rota e confirmação D-1 por WhatsApp.',
    peso: 'depende de service-orders. Se a OS sair do escopo, a agenda vai junto — decida os dois na mesma conversa.' },
  { nome: 'leads', metricas: '386 linhas · 8 rotas · CC 24 · SEM teste',
    desc: 'Funil comercial: cadastro do lead, transição entre etapas e conversão em cliente.',
    peso: 'complexidade alta, nenhum teste, sem camada de serviço. Tem o perfil de coisa construída rápido para ver se pega — dos candidatos mais prováveis a estar parado.' },
  { nome: 'contracts', metricas: '374 linhas · 10 rotas · CC 24 · rota pública · com teste',
    desc: 'Modelos de contrato, geração para um cliente, envio por WhatsApp e assinatura digital numa página pública protegida por token.',
    peso: 'a assinatura tem valor jurídico e a página é aberta na internet. Sair do escopo significa decidir o que acontece com os contratos já assinados.' },
  { nome: 'sellers', metricas: '319 linhas · 8 rotas · CC 8 · SEM teste',
    desc: 'Cadastro de vendedores, ranking por período e comissões — consultar e marcar como pagas.',
    peso: 'alimenta payouts; os dois andam juntos. Foi aqui que apareceu o vendedor sem usuário vinculado somando as vendas da empresa inteira.' },
  { nome: 'referrals', metricas: '282 linhas · 7 rotas · CC 12 · rota pública · SEM teste',
    desc: 'Programa de indicação: cada cliente recebe um código, a página pública registra a indicação como lead e o indicador ganha crédito.',
    peso: 'tem rota aberta na internet e nenhum teste. Se o programa não está no ar comercialmente, é superfície exposta sem contrapartida.' },
  { nome: 'devices', metricas: '279 linhas · 6 rotas · CC 7 · SEM teste',
    desc: 'Cadastro de rastreadores (IMEI, modelo, status) e vínculo do aparelho com o veículo.',
    peso: 'é difícil imaginar a operação sem ele — provavelmente pertence ao núcleo, não a esta lista. Vale confirmar na reunião.' },
  { nome: 'nps', metricas: '250 linhas · 4 rotas · CC 12 · rota pública · SEM teste',
    desc: 'Pesquisa de satisfação: após a OS, o cliente recebe um link com token, responde a nota, e o painel mostra a estatística.',
    peso: 'depende de service-orders para disparar e do WhatsApp para chegar ao cliente. Sem os dois no ar, não produz nada.' },
  { nome: 'vehicle-assembly', metricas: '250 linhas · 4 rotas · CC 6 · SEM teste',
    desc: '"Montar veículo": junta rastreador, chip e veículo numa operação só, em vez de três cadastros separados.',
    peso: 'é atalho de usabilidade sobre devices, chips e vehicles — nada se perde ao congelar, só ganha-se cliques.' },
  { nome: 'geofences', metricas: '205 linhas · 7 rotas · CC 17 · SEM teste',
    desc: 'Cercas virtuais e quais veículos pertencem a cada uma.',
    peso: 'o alerta de entrada e saída de cerca depende da plataforma de rastreamento. Confirme se está de fato configurado lá antes de mantê-lo.' },
  { nome: 'support-tickets', metricas: '197 linhas · 7 rotas · CC 9 · SEM teste',
    desc: 'Chamados de suporte com histórico de mensagens, resposta e encerramento.',
    peso: 'concorre com o WhatsApp, que já é o canal real de atendimento. Se o suporte acontece por lá, isto é tela que ninguém abre.' },
  { nome: 'bulk-import', metricas: '195 linhas · 1 rota · CC 12 · SEM teste',
    desc: 'Importação em massa por planilha — clientes, veículos, rastreadores e chips. Exclusivo do super_admin.',
    peso: 'NÃO É PRODUTO. É ferramenta de onboarding, usada por você uma vez por cliente. Não deveria estar nesta pauta — nem congelar (você vai usar no piloto) nem entrar no padrão de teste de funcionalidade.', alerta: true },
  { nome: 'expenses', metricas: '180 linhas · 6 rotas · CC 8 · SEM teste',
    desc: 'Contas a pagar: lançamento por categoria e baixa de pagamento.',
    peso: 'só faz sentido junto com cashflow. Se a empresa usa contador ou outro financeiro, é duplicação de trabalho.' },
  { nome: 'installation-points', metricas: '169 linhas · 5 rotas · CC 4 · SEM teste',
    desc: 'Pontos de instalação — oficinas e parceiros onde a instalação acontece.',
    peso: 'o mais simples da lista (CC 4). Só serve se a operação tem rede de parceiros; com técnico próprio, não tem uso.' },
  { nome: 'notifications', metricas: '104 linhas · 4 rotas · CC 6 · SEM teste',
    desc: 'Notificações internas do painel, com contador de não lidas no topo.',
    peso: 'quem gera as notificações? Se nenhum outro módulo escreve nelas, o sino nunca acende.' },
  { nome: 'cashflow', metricas: '82 linhas · 1 rota · CC 8 · SEM teste',
    desc: 'Fluxo de caixa: consolida faturas a receber com despesas a pagar numa visão só.',
    peso: 'o menor módulo do sistema, uma rota. Vive de invoices e expenses — sem despesas lançadas, mostra metade da verdade.' },
]

const NUCLEO = [
  ['auth', 'Login, logout, renovação de token e "quem sou eu". bcrypt para senha, JWT para sessão, e o rate limit que impede força bruta.', '230 · 4 · teste'],
  ['clients', 'O CRM. Cadastro completo, duplicidade em tempo real, histórico de status com motivo, veículos, pagamentos, inativar e reativar. Segundo maior módulo.', '636 · 14 · teste'],
  ['tenants', 'Gestão das empresas na plataforma (super_admin): criar, alterar, estatísticas e geração do token do portal. É a fronteira mais alta do sistema.', '399 · 7 · teste'],
  ['dashboard', 'Uma única rota que devolve todos os KPIs da tela inicial: MRR, churn, funil, faturas vencidas, uso do plano, ranking. Saiu de 56 para 21 consultas.', '367 · 1 · sem teste'],
  ['invoices', 'Faturas: emissão, baixa, cálculo de multa e juros, listagem de vencidas e geração automática de cobrança no Asaas.', '354 · 8 · teste'],
  ['vehicles', 'Cadastro de veículos com validação de limite pelo plano, e exclusão com três destinos: inativar, apagar do banco, ou apagar também na plataforma.', '279 · 5 · sem teste'],
  ['users', 'Usuários da empresa e seus perfis — admin, financeiro, supervisor, vendedor, instalador, suporte.', '254 · 5 · sem teste'],
  ['settings', 'Configuração da empresa: percentual de multa, juros ao dia, chave PIX, logotipo e parâmetros do bot.', '177 · 4 · sem teste'],
  ['plans', 'Planos comerciais que a empresa vende ao cliente final: valor, periodicidade, tempo de contrato e carência.', '165 · 5 · sem teste'],
  ['health', 'Sonda de saúde: responde se a API está no ar e se o banco responde. É o que o monitoramento consulta.', '37 · 2 · sem teste'],
]

const EXTERNAS = [
  { nome: 'webhooks', metricas: '104 linhas · 1 rota · público · SEM teste',
    desc: 'Recebe a confirmação de pagamento do provedor (Asaas, MercadoPago) e dá baixa na fatura.',
    peso: 'SE PARAR, NINGUÉM PERCEBE. Pagamento confirmado não vira baixa, o cliente que já pagou continua sendo cobrado — e pode ser bloqueado pela régua.', alerta: true },
  { nome: 'client-portal', metricas: '323 linhas · 6 rotas · CC 19 · público · SEM teste',
    desc: 'Portal do cliente final: autentica por CPF/CNPJ, mostra faturas, segunda via de boleto, pagamentos e a assinatura contratada.',
    peso: 'é o único módulo voltado ao cliente do seu cliente — quem o usa não tem login no painel. Já teve rate limit adicionado contra enumeração de CPF.' },
  { nome: 'tracking', metricas: '251 linhas · 6 rotas · CC 9 · SEM teste',
    desc: 'Posições atuais, eventos, histórico de rota com cálculo de distância, e envio de comando ao rastreador — inclusive bloqueio.',
    peso: 'envia comando que imobiliza veículo. É a integração com a plataforma Traccar/TrackMax.' },
  { nome: 'automations', metricas: '299 linhas · 6 rotas · CC 14 · SEM teste',
    desc: 'Seis rotinas por agendamento: bloquear inadimplente, gerar faturas recorrentes, avisar vencimento próximo e vencido, processar fila de WhatsApp, notificar pagamento.',
    peso: 'roda sem ninguém olhando e mexe em cobrança e bloqueio. Sobrepõe-se em parte a dunning — vale conferir qual dos dois está de fato ativo.' },
  { nome: 'sync', metricas: '262 linhas · 3 rotas · CC 16 · SEM teste',
    desc: 'Sincroniza dispositivos, grupos e posições com a plataforma de rastreamento externa.' },
  { nome: 'bot', metricas: '287 linhas · 3 rotas · CC 26 · público · SEM teste',
    desc: 'Webhook do WhatsApp com respostas automáticas: o cliente manda mensagem e o bot responde sobre fatura, segunda via e status.',
    peso: 'porta de entrada pública com a segunda pior complexidade do sistema e nenhum teste. Recebe texto de qualquer pessoa na internet.', alerta: true },
  { nome: 'whatsapp', metricas: '127 linhas · 5 rotas · CC 11 · SEM teste',
    desc: 'Status da sessão, QR code para conectar o número, envio de mensagem e mídia, e histórico do que foi enviado.',
    peso: 'seis módulos gravam na fila de WhatsApp, mas só dois passam por este serviço. Mudar o formato da fila hoje exige achar seis lugares.' },
  { nome: 'plates', metricas: '131 linhas · 2 rotas · CC 27 · SEM teste',
    desc: 'Consulta de placa em API externa paga, com cache local e verificação de saldo de créditos.',
    peso: 'a PIOR função do sistema em complexidade, em apenas 131 linhas. Não é tamanho, é densidade — e não tem teste.', alerta: true },
  { nome: 'migration', metricas: '395 linhas · 6 rotas · CC 24 · SEM teste',
    desc: 'Importa dados de outra plataforma de rastreamento: testa conexão, lê as tabelas de origem, mapeia campos e executa.',
    peso: 'NÃO É PRODUTO. Como bulk-import, é ferramenta de onboarding usada uma vez por cliente. Fica, mas não precisa do padrão de teste de funcionalidade.', alerta: true },
]

const CADASTROS = [
  ['integrations', 'Credenciais dos serviços externos: chave do Asaas, token do Traccar e do WhatsApp, com teste de conexão. ATENÇÃO: não é cadastro comum — guarda os segredos de maior valor do sistema.', '236 · 7 · teste'],
  ['device-models', 'Modelos de rastreador: fabricante, protocolo, portas e tipo.', '242 · 5 · sem teste'],
  ['platform-plans', 'Planos que a plataforma vende às empresas — não confundir com plans, que é o que a empresa vende ao cliente final. Só super_admin.', '200 · 5 · sem teste'],
  ['installers', 'Instaladores e técnicos que executam as ordens de serviço.', '159 · 5 · sem teste'],
  ['chips', 'Chips de operadora: ICCID, operadora e status. É o que dá conexão ao rastreador.', '142 · 5 · sem teste'],
  ['operadoras', 'Operadoras de telefonia — Vivo, Claro, TIM e MVNOs.', '128 · 5 · sem teste'],
  ['apns', 'APN por operadora: endereço, usuário e senha que o rastreador usa para se conectar à rede de dados.', '104 · 5 · sem teste'],
  ['pacotes-mb', 'Pacotes de dados por operadora: franquia em MB, valor e periodicidade.', '104 · 5 · sem teste'],
  ['fornecedores', 'Fornecedores de equipamento: CNPJ, contato e status.', '93 · 5 · sem teste'],
  ['tecnologias', 'Tecnologias de rastreamento — GPS, GSM, satelital. O menor CRUD do sistema.', '83 · 5 · sem teste'],
]

// ── montagem ─────────────────────────────────────────────────────────────
const filhos = []

filhos.push(new Paragraph({
  spacing: { after: 60 },
  children: [new TextRun({ text: 'REUNIÃO DE ESCOPO · BACKEND NODE', size: 17, bold: true, color: CINZA })],
}))
filhos.push(new Paragraph({
  spacing: { after: 160 },
  children: [new TextRun({ text: 'Escopo do lançamento RASTOR', size: 44, bold: true, color: '101419' })],
}))
filhos.push(p('Os 48 módulos descritos um a um: o que cada um faz, quanto custa manter e o que pesa na decisão. Três grupos já estão resolvidos; a pauta é o quarto.',
  { size: 23, cor: '3D4754', after: 240 }))

filhos.push(tabela(
  ['Indicador', 'Valor'],
  [['Módulos', '48'], ['Endpoints', '269'], ['Linhas de rota e serviço', '12.195'],
   ['Com teste dedicado', '9'], ['Em aberto (zona de decisão)', '19 módulos · 5.627 linhas · 46% do código']],
  [40, 60]
))

filhos.push(h1('Antes de discutir módulo'))
filhos.push(p('"Sair" tem três significados, com custos e reversibilidades muito diferentes. Se cada pessoa na sala estiver pensando em um deles, a discussão trava.'))
filhos.push(tabela(
  ['Saída', 'O que significa', 'Custo'],
  [
    ['Manter', 'Fica no lançamento, com teste escrito antes de subir.', 'Tempo de escrever teste agora. É o único caminho que dá confiança real.'],
    ['Congelar', 'O código fica, some do menu. Sem teste, sem correção, sem suporte.', 'Quase zero, e reversível a qualquer momento. A escolha certa na dúvida.'],
    ['Remover', 'Código e tabelas apagados de vez.', 'Trabalho agora, e irreversível. Só vale com prova de que não há dado real.'],
  ],
  [16, 44, 40]
))
filhos.push(pRico([['Recomendação: ', true], ['na dúvida, congelar. Entrega quase todo o benefício — menos superfície, menos suporte, menos teste a escrever — sem fechar portas. Remoção de verdade só depois do piloto, com os dados de uso na mão.', false]],
  { after: 160, before: 140 }))

filhos.push(h1('1. Zona de decisão'))
filhos.push(p('19 módulos · 5.627 linhas · 46% do código · 4 com teste', { bold: true, cor: LARANJA, size: 20 }))
filhos.push(p('Funcionalidades de negócio que podem ou não fazer parte da operação real. Cada decisão aqui muda quanto precisa ser testado até 11/09.', { after: 100 }))
for (const m of DECISAO) filhos.push(...blocoModulo(m))

filhos.push(h1('2. Núcleo'))
filhos.push(p('10 módulos · 2.898 linhas · 4 com teste · MANTER', { bold: true, cor: VERDE, size: 20 }))
filhos.push(p('Sem eles não existe produto. Decisão já tomada.', { after: 140 }))
filhos.push(tabela(['Módulo', 'O que faz', 'lin · rotas'], NUCLEO, [17, 63, 20]))

filhos.push(h1('3. Integrações e entradas externas'))
filhos.push(p('9 módulos · 2.179 linhas · ZERO com teste · MANTER', { bold: true, cor: ROXO, size: 20 }))
filhos.push(p('Acionados de fora do painel. Nenhum tem teste — e é o grupo onde a falha é mais silenciosa, porque não há usuário na tela para perceber.', { after: 100 }))
for (const m of EXTERNAS) filhos.push(...blocoModulo(m))

filhos.push(h1('4. Cadastros base'))
filhos.push(p('10 módulos · 1.491 linhas · 1 com teste · MANTER EM BLOCO', { bold: true, cor: CINZA, size: 20 }))
filhos.push(p('Listas de apoio que o operador monta uma vez. CRUDs pequenos, sem integração externa, baixa complexidade — discutir cada um custa mais caro que mantê-los.', { after: 140 }))
filhos.push(tabela(['Módulo', 'O que faz', 'lin · rotas'], CADASTROS, [17, 63, 20]))

filhos.push(h1('Quatro observações que só apareceram ao descrever um a um'))
const OBS = [
  ['Dois módulos estão na pauta errada. ', 'bulk-import e migration são ferramentas de onboarding — usadas por você, uma vez por cliente, não pelo cliente. Não cabe congelar (você vai usar as duas no piloto) nem exigir delas o padrão de teste de funcionalidade. Tirando as duas, sobram 17 para decidir.'],
  ['integrations está no grupo dos cadastros pela forma, não pelo risco. ', 'É um CRUD como os outros, mas guarda a chave do Asaas, o token do Traccar e o do WhatsApp — quem os obtém emite cobrança, lê posição de veículo e envia mensagem em nome da empresa. É o único do grupo com teste, e é por isso.'],
  ['devices provavelmente é núcleo, não decisão. ', 'É difícil imaginar a operação sem cadastro de rastreador. Vale confirmar e movê-lo de grupo.'],
  ['Três pares andam juntos. ', 'service-orders + agenda + nps (a agenda depende da OS, e o NPS dispara depois dela); sellers + payouts; expenses + cashflow. Decida cada conjunto na mesma conversa.'],
]
for (const [titulo, corpo] of OBS) {
  filhos.push(pRico([[titulo, true], [corpo, false]], { after: 140 }))
}

filhos.push(h1('O que ainda falta para decidir'))
filhos.push(p('A coluna de uso real continua vazia — e nenhuma leitura do código a preenche com honestidade. 45 dos 48 módulos são chamados pelo painel, porque existe uma página para cada um; isso mede alcance, não uso.'))
filhos.push(p('Quem responde é o banco de produção:'))
filhos.push(new Paragraph({
  spacing: { before: 100, after: 100 },
  shading: { type: ShadingType.CLEAR, fill: 'F1F3F7' },
  children: [new TextRun({
    text: 'docker compose exec -T mariadb mysql -u root -p"$DB_PASSWORD" "$DB_DATABASE" < docs/uso-por-tabela.sql > uso.tsv',
    font: 'Consolas', size: 18,
  })],
}))
filhos.push(p('Devolve, para 53 tabelas: total de linhas, quantas nasceram nos últimos 90 dias e a data do registro mais novo. O que importa é a recência, não o total — 4.000 linhas todas vindas da migração inicial significam morto; 12 linhas da semana passada significam vivo.', { after: 200 }))

filhos.push(pRico([['Saída esperada da reunião: ', true],
  ['cada um dos 17 módulos marcado como manter, congelar ou remover. O total de "manter" define quanto teste falta escrever antes de 11/09 — hoje 4 dos 19 estão cobertos.', false]],
  { after: 260 }))

filhos.push(new Paragraph({
  spacing: { before: 300 },
  border: { top: { style: BorderStyle.SINGLE, size: 4, color: 'D8DEE7' } },
  children: [new TextRun({
    text: 'Descrições derivadas das rotas, tabelas e perfis reais de cada módulo (tools/map-modules.mjs), não de documentação. Linhas contam rotas e serviços — não schema, testes ou frontend. CC é a complexidade ciclomática da função mais ramificada do módulo; acima de 15, revisar mentalmente sem executar deixa de ser confiável.',
    size: 16, color: CINZA, italics: true,
  })],
}))

const doc = new Document({
  creator: 'RASTOR — auditoria de agosto/2026',
  title: 'Escopo do lançamento RASTOR',
  description: 'Os 48 módulos descritos um a um, agrupados pela ação decidida.',
  styles: { default: { document: { run: { font: 'Calibri', size: 21 } } } },
  sections: [{
    properties: { page: { margin: { top: 900, bottom: 900, left: 900, right: 900 } } },
    children: filhos,
  }],
})

const destino = process.argv[2]
const buf = await Packer.toBuffer(doc)
fs.writeFileSync(destino, buf)
console.log(`gerado: ${destino} (${(buf.length / 1024).toFixed(1)} kB)`)
