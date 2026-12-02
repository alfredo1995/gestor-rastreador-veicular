# RASTOR

Plataforma de gestão para empresas de rastreamento veicular.

> Texto de apresentação. As afirmações técnicas foram conferidas contra o código em 16/09/2026 e corrigidas onde divergiam; números de uso e benefícios comerciais não são verificáveis no código.

## O que é

O RASTOR é um ERP SaaS multi-tenant que reúne em um só lugar tudo o que uma empresa de rastreamento precisa para operar e crescer. Cobre o ciclo inteiro do negócio: do primeiro contato com o lead até a régua de cobrança automatizada, passando por instalação no campo, monitoramento dos veículos, faturamento recorrente, suporte ao cliente e gestão financeira mensal.

A plataforma é entregue em três frentes: um painel web (responsivo e instalável no celular), um aplicativo nativo iOS/Android com tela dedicada para o técnico instalador (ainda não publicado nas lojas), e a API do Portal do Cliente, documentada, para apps e sistemas da própria empresa mostrarem faturas ao cliente final.

## Para quem é

Empresas que vendem rastreamento de veículos como serviço recorrente, sejam carros, motos, caminhões, frotas ou bens pessoais (TAGs Bluetooth). É especialmente útil para operações que tenham vários técnicos no campo, vendedores comissionados, ou times pequenos a médios que querem profissionalizar a gestão sem precisar de equipe interna de TI.

A arquitetura multi-tenant também atende provedores que revendem o sistema para várias empresas de rastreamento ao mesmo tempo, com ambientes isolados, planos diferentes e branding personalizado por empresa.

---

## As quatro alavancas do negócio

Toda empresa de rastreamento ganha ou perde dinheiro em quatro pontos: o quanto consegue **adquirir** clientes novos, o quanto consegue **reter** os atuais, o quanto consegue **entregar** o serviço com custo unitário baixo, e o quanto consegue **cobrar** de forma consistente. O RASTOR foi construído em torno dessas quatro alavancas.

### Adquirir clientes

- **Funil de Vendas em kanban** com 6 estágios (novo, qualificado, proposta, negociação, ganho, perdido). Cada lead carrega origem, valor estimado, vendedor responsável e próxima ação. Conversão de lead em cliente acontece em um clique, com dados já preenchidos.
- **Programa de Indicação** ("Indique e Ganhe"): cada cliente recebe um código único e um link personalizado pronto para compartilhar. Quando alguém indicado preenche o formulário, o lead entra automaticamente no funil vinculado ao indicador, que ganha crédito quando a venda fecha.
- **Análise de canais** com taxa de conversão por origem (Google Ads, Instagram, indicação, telefone, etc.) e por vendedor, para o gestor saber onde investir mais e onde cortar.
- **Cadastro de cliente com auto-preenchimento**: BrasilAPI (consulta CNPJ), ViaCEP (endereço por CEP), validação de duplicidade por CPF/CNPJ e e-mail em tempo real, máscaras automáticas de documento e telefone.
- **Cadastro fictício** para testar fluxos sem comprometer dados reais.

### Reter clientes

- **Pesquisa NPS automática** enviada por WhatsApp sempre que uma ordem de serviço é concluída. O cliente recebe um link único, avalia de 0 a 10 e pode deixar comentário.
- **Painel NPS** com pontuação consolidada, distribuição promotores/neutros/detratores, histograma de respostas e tabela com comentários textuais.
- **Indicadores SaaS estratégicos** que mostram saúde real do negócio: MRR (receita recorrente mensal), ARR, ARPU, LTV, CAC, Payback, Churn nos últimos 3, 6 e 12 meses, e Retention Cohort por mês de cadastro.
- **Histórico de status do cliente**: cada inativação, suspensão, cancelamento ou reativação fica registrada com data, usuário responsável e motivo categorizado (inadimplente, serviços cancelados, outros).
- **Suporte com tickets**: a equipe registra os chamados do cliente no painel, o suporte responde, fica histórico completo da conversa.

### Entregar serviço com eficiência

- **Agenda de Técnicos** com vista de dia e de semana. O gestor vê todas as OS de cada instalador no calendário, com horário, cliente, endereço e status.
- **Otimização de rota**: com um clique, as OS do dia são reordenadas por proximidade de endereço e ganham horários sequenciais a partir das 08:00. Reduz quilometragem e aumenta o número de instalações por dia.
- **Confirmação D-1** automática: o cliente recebe um WhatsApp de lembrete um dia antes da visita técnica, com horário e nome do técnico.
- **App nativo do instalador**: o técnico abre o aplicativo no celular e vê apenas as OS dele para o dia, sem o ERP completo. Tem acesso ao endereço com link para o Maps, telefone do cliente clicável (ligar ou WhatsApp), checklist de instalação com 11 itens marcáveis, campo de observações e assinatura digital. Iniciar e concluir a OS é direto no app, e a conclusão dispara automaticamente a pesquisa NPS.
- **Vehicle Assembly (Montar Veículo)**: operação única que combina dispositivo, chip e veículo em uma transação só, com validação de IMEI, ICCID e placa.
- **Service Orders detalhadas**: items de peças utilizadas, photos antes/depois, checklist por tipo de serviço; o histórico de troca de rastreador, chip e veículo fica nas montagens (`device_assignments`).
- **Pontos de Instalação** cadastrados (oficinas parceiras) com cidade, UF, capacidade e horários de atendimento.
- **Sincronização com plataformas de tracking** (Traccar v5/v6 e TrackMax): posições sincronizadas periodicamente (job de 2 em 2 minutos, ligado por instalação), eventos, histórico de rotas com cálculo Haversine, geocercas, e comando remoto ao rastreador pela API (`POST /tracking/command`, sem tela no painel por decisão: cortar motor exige ato humano).

### Cobrar com consistência

- **Régua de Cobrança configurável**: o gestor define até 7 passos da régua, do D-3 (lembrete amigável antes do vencimento) até o D+30 (cancelamento automático), passando por D+1 atraso, D+3 e-mail formal, D+5 último aviso, D+10 bloqueio do rastreador.
- **Disparo real**: WhatsApp via ZapMax Brasil ou servidor compatível com WPPConnect/Wuzapi (o padrão quando a integração não indica o provedor), e-mail via SMTP do tenant, SMS, suspensão do rastreamento na plataforma, e atualização do status do cliente para cancelado. A execução diária automática existe e é ligada por instalação (vem desligada).
- **Mensagens com variáveis dinâmicas**: o texto de cada passo aceita placeholders como `{cliente_nome}`, `{valor}`, `{vencimento}`, `{numero}` e `{link}` que são substituídos no momento do envio.
- **Log de execuções** com auditoria completa: cada ação ficou registrada, com canal usado, data, status (sucesso, falha, simulado, sem integração) e detalhes textuais. Anti-duplicação garante que a mesma ação não rode duas vezes na mesma fatura.
- **Múltiplos gateways de cobrança**: Asaas, Efí, Cora, Banco Inter e Mercado Pago (além do webhook legado PayTrackMax). Emissão de boleto, PIX e carnê pela tela de Cobranças; a emissão automática para faturas recorrentes é opcional (`FATURAS_EMITEM_COBRANCA`, desligada por padrão).
- **Assinaturas e links de pagamento**: consulta de assinatura e segunda via pelo Portal do Cliente, e fatura pública por link (`/portal/fatura/:token`).

---

## Funções por área

### CRM e vendas
- Funil de Vendas em kanban com 6 estágios
- Programa de Indicação com landing pública e crédito de recompensa
- Cadastro completo de clientes com BrasilAPI, ViaCEP, máscaras automáticas, validação de duplicidade
- Veículos com consulta automática de placa via wdapi2 (com cache para reduzir custo de API)
- Histórico de status com motivos categorizados
- Coluna "Tipo de cadastro" (completo / fictício)
- Filtros por status (ativos, inativos, suspensos, cancelados, inadimplentes, fictícios)

### Operação no campo
- Ordens de serviço completas (instalação, manutenção, retirada, troca, vistoria, suporte técnico)
- Items de OS, photos antes/depois, checklist por tipo, histórico de montagens
- Agenda visual com otimização de rota
- Confirmação D-1 automática por WhatsApp
- App nativo do instalador com checklist e assinatura digital
- Pontos de Instalação cadastrados (rede de oficinas parceiras)
- Vehicle Assembly (montagem unificada)

### Dispositivos e equipamentos
- Cadastro de modelos de rastreador (4G, 2G, satelital, TAG Bluetooth)
- Inventário de IMEI, ICCID, com_chip, fornecedor, valor, lote, contingência
- Fornecedores com CNPJ, contato, telefone, e-mail, site
- Operadoras com tipo (móvel/fixa/MVNO), fornecedor vinculado, tecnologias suportadas (pills)
- APN com usuário/senha vinculada à operadora
- Pacotes de dados (MB) com franquia, valor, periodicidade, vinculados à operadora
- Tecnologias com categoria de Conexão/Dados (CELULAR, SATELITAL, IOT, CELULAR + WIFI)
- Linha completa de TAGs Bluetooth (V1 a V6) com autonomia de até 3 anos, certificação IP67, fixação magnética, formato chaveiro ou cabeada para frota

### Rastreamento
- Mapa de posições (última posição sincronizada da plataforma)
- Histórico de rotas com cálculo Haversine
- Geocercas (cercas virtuais) com vinculação por veículo
- Comando remoto ao rastreador via API (sem tela no painel)
- Sincronização com Traccar v5/v6 e TrackMax (clientes, geocercas, modelos, dispositivos, posições e eventos)
- Position history com retenção configurável

### Financeiro
- Faturas com cobrança automática, segunda via, link de pagamento
- Régua de Cobrança configurável com disparo real (WhatsApp + e-mail + SMS + suspensão do rastreamento + cancelamento)
- Despesas em 7 categorias (instalação, comissão, marketing, plataforma, operacional, equipamento, outros)
- Fluxo de caixa consolidado
- Fechamento mensal de comissões a vendedores e pagamentos a técnicos
- Upload de comprovantes e notas fiscais (PDF, PNG, JPG, WebP)
- Fatura pública por link e segunda via pelo Portal do Cliente
- Múltiplos gateways: Asaas, Efí, Cora, Banco Inter, Mercado Pago (+ webhook PayTrackMax)
- NFS-e (Asaas ou CaptureServices) e reajuste de contrato por IPCA

### Comunicação
- WhatsApp integrado com fila de envio, histórico, status (pendente/enviado/erro)
- Bot WhatsApp configurável: texto da mensagem, hora de início e fim de disparo, ativação/desativação
- Webhook para receber mensagens do provedor, por empresa e protegido por token (`/api/bot/webhook/:tenantId`)
- NPS pós-OS automático
- Suporte com tickets, mensagens e prioridade configurável (baixa/média/alta/urgente)
- Central de notificações com unread count e marcação como lida
- E-mail SMTP plugável por tenant (Gmail, SendGrid, Mailgun), com o SMTP da plataforma como reserva
- SMS (gateway SMS TrackMax)

### Gestão estratégica
- Painel "Indicadores Estratégicos" com MRR, ARR, ARPU, LTV, CAC, Payback, Churn rate (3m/6m/12m), Retention Cohort por mês de cadastro
- Série mês a mês com gráfico de barras de novos vs churn vs MRR fim
- Movimentação detalhada de MRR mês a mês
- Relatórios mensais segmentados em Financeiro, Vendedores, Instalações e Clientes
- Dashboard inicial com 8 cards do roadmap completo, todos clicáveis para drill-down
- Tooltips em termos técnicos (MRR, LTV, Churn, IMEI, ICCID, etc.) nas telas que usam o componente `Term`

### Equipe
- Sete perfis de usuário (super_admin, admin, financeiro, supervisor, vendedor, instalador, suporte)
- Vendedores com comissão percentual e meta mensal
- Ranking de vendedores com vendas, valor, comissão gerada/paga/pendente, % de meta atingida
- Instaladores com agenda vinculada e valor de instalação configurável
- Fechamento mensal de cada pessoa com lista de comissões/OS, status (pendente, parcial, pago, cancelado), forma de pagamento (PIX, transferência, dinheiro, boleto), ciclo (mensal, quinzenal)
- Anexar comprovante e nota fiscal a cada fechamento

### Contratos
- Templates de contrato com variáveis dinâmicas ({cliente_nome}, {placa}, {valor_mensal}, etc.)
- Editor com painel de variáveis (clique para inserir)
- Visualizador com dados de exemplo
- Analisador automático: contagem de cláusulas, variáveis usadas/não usadas, alertas
- Gerador de checklist técnico a partir das cláusulas
- Exportação para PDF e Excel
- Assinatura digital pública: cliente recebe link único, assina via navegador, registra IP e data
- 4 templates pré-cadastrados: Mensal, Anual (12 meses, 10% desconto), Bienal (24 meses, 20% desconto, comodato), Cortesia (período de teste 30 dias)

### Configurações do tenant
- Dados completos da empresa: nome, fantasia, CNPJ, IE, IM, responsável legal, e-mail, e-mail financeiro, telefone, WhatsApp, site
- Endereço completo: CEP, logradouro, número, complemento, bairro, cidade, UF, país
- Logo white-label (upload PNG/JPG/SVG/WebP)
- Configuração financeira: multa de atraso, juros mensais, dias para bloqueio, dias para notificação
- Chave PIX configurada (4 tipos: CPF, CNPJ, e-mail, telefone, aleatória) com beneficiário
- Templates de texto: contrato padrão, fatura padrão, fatura em atraso, mensagem do bot
- Operacional: timezone (default America/Fortaleza), moeda (default BRL)
- Marketing: Google Analytics ID, Google Tag Manager ID, Facebook Pixel ID, link de afiliado, newsletter ativo

### Multi-tenancy e administração da plataforma
- **Painel Master** (super_admin) com 5 KPIs consolidados (tenants ativos, MRR total, novos do mês, churn, etc.)
- **CRUD de Empresas (Tenants)**: criar, editar, suspender, configurar modo de operação (manual ou via API), DNS personalizado
- **Platform Plans / Tabela de preços**: faixas de mensalidade por quantidade de veículos e pacotes, semeadas por `prisma/seed-precos.mjs` (18 faixas e 10 pacotes); assinaturas por empresa com controle de uso
- **Bulk Import**: importação em lote via planilha CSV/TSV (veículos, clientes, dispositivos, chips), com mapeamento de colunas, verificação de duplicatas, relatório de importados/ignorados/erros
- **Migrar API**: wizard de 4 etapas para puxar dados de plataformas externas (Traccar/TrackMax, ERP antigo) com seleção de tenant destino
- **API Portal Cliente**: documentação interativa com endpoints, exemplos de código (cURL, JavaScript, Kotlin, Dart), fluxo de autenticação, geração de token

### Páginas públicas (sem login)
- Avaliação NPS por link único
- Landing de Indicação com formulário simplificado
- Assinatura digital de contrato (registra IP e data)
- Fatura pública por link e conferência de autenticidade do contrato impresso
- Portal do Cliente API: 6 endpoints para apps de cliente (autenticação por X-Tenant-Token + X-Client-Doc, faturas, segunda via, histórico de pagamentos, assinaturas)

### Automações
- Rotinas automáticas dentro da API, cada uma ligada ou desligada por instalação: fila de WhatsApp, posições e eventos da plataforma, sincronização de cadastros, régua de cobrança, faturas recorrentes, emissão de cobrança, conferência de cobranças no gateway, índice IPCA, retenção de dados (LGPD) e o vigia de invariantes
- Tela de Automações mostra o estado e o histórico de execução das rotinas

---

## Diferenciais técnicos

### Construído para produção
Backend em Node 22 com TypeScript estrito e Prisma 5 sobre PostgreSQL 16 (MariaDB 10.11 mantido como plano de volta). 81 tabelas modeladas. Deploy em containers Docker numa VPS dedicada, sem dependência de infraestrutura de terceiros para a operação core.

Segurança aplicada em camadas:
- HTTPS via Let's Encrypt
- JWT HS256 nos tokens
- bcrypt com custo 12 em todas as senhas
- Criptografia AES-256-CBC com prefixo `ENC:` em credenciais sensíveis no banco
- Cabeçalhos de segurança e CSP no nginx; bloqueio de arquivos sensíveis e de scripts de servidor no docroot (o WAF de SQLi/XSS do antigo `.htaccess` não foi portado para o nginx)
- Rate limiting no login (5 tentativas/IP/5min, 10/email/15min)
- Rate limiting no portal do cliente (60/IP/5min, 200/token/5min)
- Anti-enumeração de CPF
- Segundo fator (TOTP) opcional por usuário, com códigos de resgate
- Webhooks de cobrança e do bot WhatsApp autenticados por token por empresa
- Token de portal hasheado SHA-256 (texto plano mostrado uma única vez)
- Trilha de auditoria de toda alteração (quem, quando, quais campos) e registro dos atos externos do sistema (cobranças, mensagens)

### Apresentação visual diferenciada
Design system inspirado no iOS (Cupertino) com pills, cards arredondados, modais sheet, transições suaves. Instalável no celular (manifest PWA), sem modo offline: o service worker foi desativado em maio/2026. Tooltips automáticos em todos os termos técnicos com explicação em português ao passar o mouse. Glossary com 40+ definições integradas.

Apresentação responsiva: drawer com overlay+blur em mobile, touch targets >= 44pt, tabelas com scroll horizontal e primeira coluna sticky, modais sheet fullscreen slide-up, suporte a iPhone com notch (safe-area insets), apple-touch-icon, manifest PWA, theme color por modo claro/escuro.

### Mobile nativo de verdade
App em React Native via Expo (ainda não publicado nas lojas) com mais de 30 telas, a maioria listagens,, drawer customizado com seções coloridas iguais ao painel web. Perfil instalador entra em um stack simplificado (`InstallerStack`), sem o ERP completo, projetado para uso prático no campo. A mesma API e o mesmo JWT funcionam no web e no mobile. Bundle ID `com.trackmax.rastor` para iOS/Android.

### Aberto a integrações
- **WhatsApp**: ZapMax Brasil e servidores compatíveis com WPPConnect/Wuzapi (padrão quando a integração não indica o provedor)
- **SMS**: SMS TrackMax
- **NFS-e**: Asaas e CaptureServices
- **Índices**: IBGE (IPCA)
- **E-mail**: SMTP genérico (Gmail, SendGrid, Mailgun, etc.)
- **Tracking**: Traccar v5 e v6, TrackMax (com TraccarClientFactory que carrega configuração de três fontes priorizadas)
- **Pagamento**: Asaas, Efí, Cora, Banco Inter, Mercado Pago, PayTrackMax
- **Marketing**: Google Analytics, Google Tag Manager, Facebook Pixel
- **Consulta de placas**: wdapi2 com cache automático
- **API REST** com autenticação JWT e escopo por perfil de usuário; para terceiros, só a API do Portal do Cliente (token por empresa)

### Operação 24/7
- Worker WhatsApp que processa a fila de envio em background (implementado; ligado por instalação)
- Execução diária da régua de cobrança (implementada; ligada por instalação)
- Geração de faturas recorrentes (implementada; ligada por instalação)
- Vigia de invariantes com alerta por Telegram e e-mail (implementado)
- Notificações push para web e mobile (planejado)

---

## Em uma frase

O RASTOR é o ERP completo da empresa de rastreamento veicular: capta o lead, fecha a venda, agenda a instalação, monitora o veículo, fatura mensalmente, dispara cobrança e mede satisfação, em um único sistema integrado.
