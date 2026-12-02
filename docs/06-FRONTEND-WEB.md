> ## ⚠️ Fotografia de 05/08/2026 — conferida contra o código em 16/09/2026
>
> O corpo deste arquivo é um retrato datado (commit `8ab369d`) e **não** foi
> reescrito: ele ajuda a entender COMO o sistema chegou onde está. Em 16/09/2026
> o retrato foi conferido contra o código. A tabela abaixo lista o que ele diz
> e que **não vale mais** — quando o corpo contradisser a tabela, vale a tabela.
> Referências `arquivo:linha` do corpo podem ter se deslocado desde agosto.
>
> | O retrato diz | O código diz hoje (16/09/2026) | Fonte |
> |---|---|---|
> | MariaDB 10.11 é o banco | **PostgreSQL 16 é o banco de produção** desde 19/08/2026 (`DB_PROVIDER=postgres`); o MariaDB segue no compose como plano de volta. Atenção: o *default* do código e do compose ainda é `mysql` | `docker-compose.yml` (serviços `postgres`/`mariadb`, `DB_PROVIDER`), `backend-node/src/config/database.ts:56` |
> | O backend PHP (`api/`) ainda roda no cPanel | O PHP **não roda em lugar nenhum**; é só referência de compatibilidade (crypto `ENC:`, JWT). O nginx do container nega `*.php` | `api/LEIA-ME.md`, `docker/nginx/conf.d/rastor.conf:61` |
> | Runtime só axios/react/react-dom/react-router-dom; "sem biblioteca de mapa" | Runtime inclui **`leaflet`**; `Tracking.jsx` usa `components/MapaDispositivos.jsx` | `frontend/package.json`, `frontend/src/pages/Tracking.jsx:2` |
> | 3 rotas públicas (login, NPS, indicação) | **7**: `/login`, `/portal/nps/:token`, `/portal/indique/:code`, `/portal/contrato/:token`, `/portal/fatura/:token`, `/portal/conferir`, `/portal/conferir/:impressao` | `frontend/src/App.jsx:90-102` |
> | Rotas autenticadas (lista de ~48) | Entraram, entre outras: `/minha-conta`, `/admin/precos`, `/admin/observabilidade`, `/cobrancas`, `/reajustes`, `/billing/asaas`, `/fiscal`, `/whatsapp/massa`, `/sms`, `/comissoes`, `/fechamentos/indicadores`, `/fechamentos/pontos`, `/auditoria`, `/privacidade`, `/info-updates`. **Saiu** `/api-docs` (só `/admin/api-docs`) | `frontend/src/App.jsx:104-194` |
> | 401 apaga a sessão e manda para `/login` | 401 tenta **uma** renovação em `POST /api/auth/refresh` (single-flight) e repete a requisição; só depois encerra a sessão. No `/auth/login`, 401 é "senha errada" | `frontend/src/services/api.js:28-108` |
> | `login`/`logout` só locais | Login tem segundo fator (`POST /auth/login/2fa`); `logout` chama `POST /auth/logout` (trilha de auditoria) | `frontend/src/contexts/AuthContext.jsx:35-36`, `:100` |
> | 7 componentes, 4 utils; `cupertino.css` ~2189 linhas; `CrudPage` ~560 linhas; `useCrud` `per_page: 15` fixo | 20 componentes, 8 utils; `cupertino.css` 2743 linhas; `CrudPage.jsx` 1374 linhas; `useCrud` usa `per_page` configurável (`perPage`) | `frontend/src/components/`, `frontend/src/utils/`, `frontend/src/hooks/useCrud.js:48` |
> | Sem gate de perfil por rota no front | **Continua valendo**: o controle é só no backend | `frontend/src/App.jsx` |
> | (listas exaustivas) | Mapa verificado de endpoints, jobs, integrações e banco | `docs/arquitetura/arquitetura-rastor.json` (373 endpoints + `POST /api/bot/webhook/:tenantId`, criado em 16/09/2026 = **374**) |
> | (operação) | Instalação, atualização, backup, restauração e rollback | `deploy/vps/RUNBOOK.md` |
> | (banco) | Deltas de banco e o migrador | `backend-node/prisma/migrar.mjs`, `backend-node/prisma/sql/`, `docs/ORIENTACAO.md` §2.4 |
> | (ambiente) | Variáveis de ambiente | `.env.docker.example`, `backend-node/.env.example`, `backend-node/src/config/env.ts` |
>
> **Antes de confiar numa afirmação do corpo, confira na fonte da linha
> correspondente.**

> Gerado em 2026-08-05 · Commit 8ab369d · RASTOR (produto TrackMax Hub) · Somente leitura

# Frontend Web (PWA React)

O painel web fica em `frontend/`, construído com **React 19 + Vite 7** (`frontend/package.json:14-27`). O build do Vite gera os artefatos em `public/` (servido em produção por `https://painel.rastor.com.br`). O design segue a linguagem Cupertino (iOS), com uma folha de estilo única de ~2189 linhas (`frontend/src/styles/cupertino.css`).

Dependências de runtime são deliberadamente enxutas: apenas `axios`, `react`, `react-dom` e `react-router-dom` (`frontend/package.json:12-17`). Não há biblioteca de mapa nem de gráficos; toda visualização de dados é feita com `div` + CSS (confirmado abaixo, seção 5).

---

## 1. Estrutura e bootstrap

| Arquivo | Papel | Referência |
|---------|-------|-----------|
| `frontend/src/main.jsx` | Entry point. Monta `<BrowserRouter>` (sem `basename`) envolvendo `<AuthProvider>` e `<App>`. Importa `cupertino.css`. | `frontend/src/main.jsx:23-31` |
| `frontend/src/App.jsx` | Tabela de rotas, `PrivateRoute`, `SmartDashboard`. | `frontend/src/App.jsx:71-149` |
| `frontend/src/services/api.js` | Instância axios com `baseURL: '/api'` e interceptores de JWT. | `frontend/src/services/api.js:3-30` |
| `frontend/src/contexts/AuthContext.jsx` | Estado de autenticação. | `frontend/src/contexts/AuthContext.jsx:6-51` |

### Service worker desligado

`main.jsx` **não registra** service worker. Ao contrário, faz um kill switch defensivo: em todo pageload desregistra qualquer SW pré-existente e limpa todos os caches (`frontend/src/main.jsx:8-21`). O motivo documentado no código é que o SW antigo cacheava assets versionados e às vezes devolvia HTML no lugar de JS, quebrando o carregamento de módulos. Ver seção 6 para detalhes.

### services/api.js

Instância axios com base `/api` e `Content-Type: application/json` (`frontend/src/services/api.js:3-6`). Dois interceptores:

- **Request**: lê o token de `localStorage` sob a chave `rastor_token` e injeta `Authorization: Bearer <token>` (`frontend/src/services/api.js:9-15`).
- **Response** *(corrigido em 16/09/2026)*: em `401` tenta uma única renovação por `POST /api/auth/refresh` com o token atual (single-flight entre requisições simultâneas) e repete a requisição; se a renovação falhar ou o 401 se repetir, `encerrarSessao()` limpa `rastor_token`/`rastor_user` e manda para `/login`. Em `/auth/login` o 401 é repassado (senha errada). Sem resposta de rede, sintetiza status 0 com mensagem de instabilidade (`frontend/src/services/api.js:28-108`).

---

## 2. Roteamento

O roteamento é centralizado em `frontend/src/App.jsx`. Todas as rotas autenticadas ficam aninhadas sob `/` protegido por `PrivateRoute` (que renderiza `<Layout>` com `<Outlet>`), exceto três rotas públicas.

### Portões de acesso

- **`PrivateRoute`** (`frontend/src/App.jsx:53-61`): enquanto `loading`, mostra spinner; depois exige `isAuthenticated`, senão `<Navigate to="/login" />`.
- **`SmartDashboard`** (`frontend/src/App.jsx:63-69`): no index `/`, se `user.perfil === 'super_admin'` redireciona para `/admin`; caso contrário renderiza `<Dashboard>`.

> **Importante:** não existe gate de perfil por rota no frontend. Qualquer usuário autenticado consegue navegar para qualquer path (ex.: um `vendedor` digitar `/users` na URL rende o componente). O que muda por perfil é apenas quais itens aparecem no menu (`Sidebar.jsx`, ver seção 3) e o redirect do `SmartDashboard`. O **controle de autorização real é feito no backend** (middlewares `ProfileMiddleware`/`TenantMiddleware`), que responde 403 quando o perfil não pode acessar o endpoint. O front confia nisso.

### Rotas públicas (fora do `PrivateRoute`)

| Path | Componente | Referência |
|------|-----------|-----------|
| `/login` | `Login` | `frontend/src/App.jsx:74` |
| `/portal/nps/:token` | `NpsRespond` | `frontend/src/App.jsx:75` |
| `/portal/indique/:code` | `ReferralLanding` | `frontend/src/App.jsx:76` |

### Rotas autenticadas

Todas em `frontend/src/App.jsx:78-144`. Agrupadas pelos comentários de seção do próprio arquivo:

| Path | Componente | Grupo |
|------|-----------|-------|
| `/` (index) | `SmartDashboard` → `Dashboard`/`AdminDashboard` | - |
| `/admin` | `AdminDashboard` | Super Admin |
| `/admin/tenants` | `Tenants` | Super Admin |
| `/admin/platform-plans` | `PlatformPlans` | Super Admin |
| `/admin/bulk-import` | `BulkImport` | Super Admin |
| `/admin/migration-api` | `Migration` | Super Admin |
| `/admin/api-docs` | `ApiDocs` | Super Admin |
| `/leads` | `Leads` | CRM |
| `/referrals` | `Referrals` | CRM |
| `/clients` | `Clients` | CRM |
| `/vehicles` | `Vehicles` | CRM |
| `/devices` | `Devices` | CRM |
| `/chips` | `Chips` | CRM |
| `/device-models` | `DeviceModels` | CRM |
| `/fornecedores` | `Fornecedores` | CRM |
| `/apns` | `Apns` | CRM |
| `/operadoras` | `Operadoras` | CRM |
| `/pacotes-mb` | `PacotesMb` | CRM |
| `/tecnologias` | `Tecnologias` | CRM |
| `/plans` | `Plans` | CRM (rota) / Gestão (menu) |
| `/agenda` | `Agenda` | Operacional |
| `/service-orders` | `ServiceOrders` | Operacional |
| `/installation-points` | `InstallationPoints` | Operacional |
| `/contracts` | `Contracts` | Operacional (rota) / Gestão (menu) |
| `/dunning` | `Dunning` | Financeiro |
| `/invoices` | `Invoices` | Financeiro |
| `/expenses` | `Expenses` | Financeiro |
| `/cashflow` | `Cashflow` | Financeiro |
| `/tracking` | `Tracking` | Rastreamento |
| `/geofences` | `Geofences` | Rastreamento |
| `/whatsapp` | `WhatsApp` | Comunicação |
| `/support-tickets` | `SupportTickets` | Comunicação |
| `/notifications` | `Notifications` | Comunicação |
| `/nps` | `Nps` | Comunicação |
| `/sellers` | `Sellers` | Equipe |
| `/installers` | `Installers` | Equipe |
| `/users` | `Users` | Equipe |
| `/strategic` | `Strategic` | Gestão |
| `/reports` | `Reports` | Gestão |
| `/fechamentos/vendedores` | `Fechamentos` (props `tipo="vendedor"`) | Gestão |
| `/fechamentos/tecnicos` | `Fechamentos` (props `tipo="tecnico"`) | Gestão |
| `/automations` | `Automations` | Gestão |
| `/settings` | `Settings` | Gestão |
| `/integrations` | `Integrations` | Gestão |
| `/api-docs` | `ApiDocs` | Gestão |
| `/vehicle-assembly` | `VehicleAssembly` | Gestão |
| `/sync` | `Sync` | Gestão |
| `*` | `<Navigate to="/" />` | fallback |

O componente `Fechamentos` é reutilizado por duas rotas com props distintas (`frontend/src/App.jsx:136-137`).

---

## 3. Componentes reutilizáveis e utils

### Componentes (`frontend/src/components/`)

| Componente | Função | Referência |
|-----------|--------|-----------|
| `Layout.jsx` | Casca da área autenticada: `<Sidebar>` + `<main>` com `<Topbar>` e `<Outlet>`. Gerencia dois estados: `sidebarOpen` (drawer mobile ≤768px) e `sidebarCompact` (modo recolhido no desktop, persistido em `localStorage` sob `rastor.sidebar.compact`). | `frontend/src/components/Layout.jsx:12-45` |
| `Sidebar.jsx` | Menu lateral condicional por perfil. `super_admin` vê `adminSections`; tenant vê `tenantSections`. Quando `modo_operacao === 'manual'`, a seção "Rastreamento" é filtrada (`Sidebar.jsx:249-260`). Cada categoria é expansível, com estado persistido em `rastor.sidebar.expanded`; auto-expande a categoria da rota ativa somente na mudança de rota (`useRef` evita reabrir categoria fechada manualmente, `Sidebar.jsx:269-288`). Ícones SVG inline por categoria e "pills" coloridas por item. | `frontend/src/components/Sidebar.jsx:243-406` |
| `Topbar.jsx` | Barra superior glass. Hambúrguer SVG (visível só ≤768px), botão recolher/expandir sidebar (desktop), menu de perfil com avatar de iniciais, atalho para Configurações e botão **Sair** (`logout` + navigate `/login`). | `frontend/src/components/Topbar.jsx:5-148` |
| `PageHeader.jsx` | Cabeçalho padronizado de página: ícone redondo na cor da categoria (paleta local `PALETTE`, `PageHeader.jsx:10-21`) + título + subtítulo + slot `right` (botões). | `frontend/src/components/PageHeader.jsx:23-47` |
| `StatusFilterCards.jsx` | Cards horizontais com contadores por status. Cada card aplica um filtro ao ser clicado; o card ativo ganha tint/borda da cor. Números formatados em `pt-BR`. | `frontend/src/components/StatusFilterCards.jsx:15-36` |
| `CrudPage.jsx` | **Motor genérico de CRUD** (ver destaque abaixo). | `frontend/src/components/CrudPage.jsx:16-560` |
| `Term.jsx` | `<T term="MRR">` renderiza o termo com sublinhado pontilhado e tooltip vindo de `glossary.js`, funcionando por hover (desktop) e tap (mobile). | `frontend/src/components/Term.jsx:8-83` |

### Utils (`frontend/src/utils/`)

| Arquivo | Conteúdo | Referência |
|---------|----------|-----------|
| `formatting.js` | `removeAccents`, `formatCpfCnpj`, `formatPhone(val, maxDigits)`, `copyToClipboard(text, setToast)` (com toast singleton de 1800ms), `MOTIVO_OPTIONS` (inadimplente/serviços cancelados/outros), `actionBtnStyle(color, fontSize)` (botão 30×30), `STATUS_BADGE_MAP`. | `frontend/src/utils/formatting.js:4-80` |
| `ui.jsx` | `getStatusBadge(status)` (span `ios-badge-*`, troca `_` por espaço e UPPERCASE) e `Toast({message})` (notificação preta fixa no rodapé). | `frontend/src/utils/ui.jsx:3-20` |
| `statusFilters.js` | Presets de filtros por status para `StatusFilterCards`: `STATUS_FILTERS_ATIVO_INATIVO`, `_DEVICES`, `_CHIPS`, `_VEHICLES`, `_INVOICES`, `_EXPENSES`, `_OS`, `_MODEL_TYPE`, `_MODEL_TECH`, `_TICKETS`. As keys (exceto `todos`) casam com os enums do banco. | `frontend/src/utils/statusFilters.js:5-81` |
| `glossary.js` | Dicionário `GLOSSARY` (chave UPPERCASE → definição PT). Termos SaaS (MRR, ARR, ARPU, LTV, CAC, PAYBACK, CHURN, COHORT, RETENTION, KPI), funil (LEAD, PIPELINE, WIN_RATE), cobrança (DUNNING, DSO), NPS, hardware (IMEI, ICCID, APN...). Consumido por `Term.jsx` via `lookup()`. | `frontend/src/utils/glossary.js:8-40+` |

### Destaque: CrudPage (motor de ~21 telas CRUD)

`CrudPage` é o componente-motor que renderiza uma listagem CRUD completa por configuração declarativa (`frontend/src/components/CrudPage.jsx:16`). Recebe props `title`, `subtitle`, `pageIcon`, `pageColor`, `endpoint`, `columns`, `formFields`, `renderForm`, `readOnly`, `statusFilters`, `extraFilters`.

Responsabilidades embutidas:

- Consome o hook `useCrud(endpoint)` para listar/criar/editar/remover (`CrudPage.jsx:17`).
- `PageHeader` + botão "+ Novo", `StatusFilterCards` opcionais, busca com debounce de 400ms (`CrudPage.jsx:187-194`).
- Tabela com colunas configuráveis; cada célula é **click-to-copy** com toast (`CrudPage.jsx:289-315`); formatação de dinheiro/data/pills e badge de status (`CrudPage.jsx:158-178`).
- Modal de criar/editar com selects dinâmicos que carregam opções de um endpoint (`field.endpoint`) uma vez na montagem (`CrudPage.jsx:35-49`); máscaras `cnpj`/`cpf_cnpj`/`phone` e UPPERCASE + `removeAccents` automáticos em campos de texto (`CrudPage.jsx:137-156`).
- **Action modal** unificado para Inativar/Excluir/Reativar com motivo obrigatório; ao mudar o status para não-ativo no formulário de edição, dispara o modal de motivo (`CrudPage.jsx:104-125`, `507-534`).
- Paginação (Anterior/Próximo) baseada em `crud.meta` (`CrudPage.jsx:321-329`).

Segundo o `CLAUDE.md`, cerca de 21 páginas CRUD são renderizadas por esse componente (as páginas custom, como `Clients`, `Vehicles`, `Dashboard`, não usam).

---

## 4. Estado

### AuthContext (`frontend/src/contexts/AuthContext.jsx`)

`AuthProvider` mantém `user` e `loading`. Na montagem, lê `rastor_token` e `rastor_user` do `localStorage` e reidrata o usuário (`AuthContext.jsx:10-22`).

- `login(email, senha)`: `POST /auth/login`; em sucesso grava `access_token` em `rastor_token`, `user` em `rastor_user`, limpa `rastor.sidebar.expanded` e seta `user` (`AuthContext.jsx:24-38`).
- `logout()`: remove ambas as chaves e zera `user` (`AuthContext.jsx:40-44`).
- Expõe `isAuthenticated: !!user`. `useAuth()` lança erro se usado fora do provider (`AuthContext.jsx:53-57`).

### Hook useCrud (`frontend/src/hooks/useCrud.js`)

Hook genérico de CRUD parametrizado por `endpoint`. Estados: `items`, `meta`, `loading`, `search`, `page`, `filters`. `fetchItems` monta `params` com `page`, `per_page: 15`, `search` e filtros extras não-vazios, e chama `api.get(endpoint, { params })` (`useCrud.js:13-31`). Expõe `create`, `update(id)`, `remove(id)`, `getOne(id)`, todos revalidando a lista após sucesso (`useCrud.js:37-67`). Suporta `filters`/`setFilters` genéricos usados pelos cards de status.

---

## 5. Tema, marca e ausência de libs de mapa/gráfico

O design system é a folha `frontend/src/styles/cupertino.css` (~2189 linhas), no estilo iOS/Cupertino, com variáveis de cor SF system (`--color-blue #007AFF`, `--color-green`, etc.) e suporte a dark mode via `@media (prefers-color-scheme: dark)` (`cupertino.css:66`).

**Sem bibliotecas de gráfico.** *(Corrigido em 16/09/2026: `leaflet` entrou nas dependências e o mapa de `Tracking.jsx` é `components/MapaDispositivos.jsx`; o texto original dizia "não há Leaflet".)* Não há Chart.js, Recharts nem similar. Gráficos (barras de uso de plano, KPIs do dashboard) são construídos com `div` + CSS puro; classes como `.kpi-grid`, `.dashboard-mini-grid`, `.finance-grid`, `.cm-stat-carousel` no CSS confirmam isso (`cupertino.css:1318`, `1397`, `1443`, `1507-1509`). O mapa da tela de rastreamento (`Tracking.jsx`) abre em modal/host externo, não uma lib no bundle.

---

## 6. PWA e responsividade

### Manifest e ícones

- `public/manifest.json`: `name "RASTOR - Rastreamento Veicular"`, `display: standalone`, `orientation: portrait`, `theme_color #007AFF`, `lang pt-BR`, categorias business/productivity. Ícones: `icon.svg` (any maskable), `apple-touch-icon.png` 180×180, `icon-192.png`, `icon-512.png` (`public/manifest.json:1-38`).
- `public/index.html`: liga manifest, apple-touch-icon 180×180, meta `apple-mobile-web-app-capable`, status bar `black-translucent`, `viewport-fit=cover` e `theme-color` claro/escuro (`public/index.html:5-19`).

### Service worker

`public/sw.js` é um **kill switch v3** (`public/sw.js:1-32`): no `install` faz `skipWaiting`; no `activate` apaga todos os caches, chama `registration.unregister()` e força `client.navigate` para recarregar as abas; o handler de `fetch` é passthrough total (não intercepta nada). Ou seja, o PWA hoje roda como SPA estática sem cache offline. O código deixa a nota de que um SW novo, atrelado ao hash de build, poderá ser reintroduzido no futuro.

### Responsividade e safe-area

`cupertino.css` tem media queries em vários breakpoints: `min-width: 768px` (`:551`), `max-width: 768px` (`:829`, `:957`, `:1156`, `:2032`, `:2187`), `max-width: 1024px` (`:1151`), `max-width: 640px`/`600px`/`420px` para grids do dashboard. Safe-area para iPhone com notch via `@supports (padding: env(safe-area-inset-top))` aplicando `env(safe-area-inset-*)` em topbar e sidebar (`cupertino.css:2157-2168`). O drawer mobile é controlado no `Layout`/`Sidebar` (overlay + `open`/`onClose`, fechamento por ESC).

---

## 7. Mapa "tela → endpoint → tabela"

Endpoints extraídos da leitura de cada página e das chamadas `api.*` (custom) ou da prop `endpoint` (CrudPage). As tabelas de banco são inferidas do schema descrito no `CLAUDE.md` e dos controllers PHP correspondentes; onde a correspondência tabela-endpoint não é 1:1 óbvia, marco a incerteza.

| Página | Endpoints da API consumidos | Tabelas do banco por trás |
|--------|-----------------------------|---------------------------|
| **Dashboard** (`Dashboard.jsx`) | `GET /dashboard` (:214), `GET /reports/strategic` (:227), `GET /leads/funnel` (:228), `GET /nps/stats` (:229), `GET /referrals/stats` (:230), `GET /dunning/stats` (:231), `GET /agenda` (:232), `GET /payouts` (:233) | Agregações sobre `clients`, `vehicles`, `invoices`, `payments`, `expenses`, `client_leads`, `nps_*`, `referrals`, `dunning_*`, `service_orders`, `payouts` (leitura/KPIs; NÃO DETERMINADO o nome exato das tabelas de NPS/referrals/dunning/payouts, não estão no schema listado no CLAUDE.md) |
| **Clients** (`Clients.jsx`, custom) | `GET /clients` (:84), `GET /clients/check-duplicate` (:201), `POST /clients` / `PUT /clients/:id` (via crud), `POST /clients/:id/inactivate` (:464), `POST /clients/:id/reactivate` (:476), `DELETE /clients/:id` (:474), `GET /clients/:id/vehicles` (:495), `GET /clients/:id/history` (:508) | `clients`, `client_status_history` (motivo ao inativar/excluir), `vehicles` (veículos vinculados), `client_contacts`/`client_notes` (relacionadas) |
| **Vehicles** (`Vehicles.jsx`, custom) | `GET /vehicles` (:47), `GET /clients?per_page=500` (:60), `GET /auth/me` (:61), `GET /plates/lookup` (:93), `POST /vehicles` / `PUT /vehicles/:id` (:140), `DELETE /vehicles/:id?action=` (:171), `PUT /vehicles/:id` reativar (:442) | `vehicles`, `clients` (select), `plate_cache` (consulta placa wdapi2), `tenants` (`modo_operacao` via `/auth/me`); delete com `action` pode remover na plataforma externa (Traccar/TrackMax) |
| **Invoices** (`Invoices.jsx`, CrudPage `endpoint="/invoices"`, :19) | `GET/POST /invoices`, `PUT/DELETE /invoices/:id` (via `useCrud`) | `invoices`, `payments`; integração Asaas gera cobrança no `store` |
| **Leads** (`Leads.jsx`, custom) | `GET /leads` (:119), `GET /leads/funnel` (:121), `GET /users` (:134), `POST /leads` / `PUT /leads/:id` (:180-181), `POST /leads/:id/transition` (:197,209), `POST /leads/:id/convert` (:225), `DELETE /leads/:id` (:238) | `client_leads` (funil/pipeline), `users` (responsável); `convert` cria registro em `clients` |
| **Dunning** (`Dunning.jsx`, custom) | `GET /dunning/rules` (:104), `GET /dunning/stats` (:105), `GET /dunning/rules/:id/steps` (:113,128), `POST /dunning/steps` / `PUT /dunning/steps/:id` (:168,170), `DELETE /dunning/steps/:id` (:184), `POST /dunning/run` (:196), `GET /dunning/executions` (:200,213) | Régua de cobrança: tabelas `dunning_rules`, `dunning_steps`, `dunning_executions` (NÃO DETERMINADO os nomes exatos; não constam no schema listado no CLAUDE.md), lê `invoices` para executar |
| **Nps** (`Nps.jsx`, custom) | `GET /nps/stats` (:63), `GET /nps` (:64) | Tabelas de NPS (`nps_surveys`/`nps_responses` prováveis; NÃO DETERMINADO, não listadas no schema) |
| **Referrals** (`Referrals.jsx`, custom) | `GET /referrals/stats` (:59), `GET /referrals` (:60), `POST /referrals/:id/credit` (:75), `PUT /referrals/:id` (:86), `GET /referrals/code/:clientId` (:94) | Tabelas de indicação (`referrals`, códigos por cliente; NÃO DETERMINADO nomes exatos, não listadas no schema), lê `clients` |
| **Agenda** (`Agenda.jsx`, custom) | `GET /installers` (:89), `GET /agenda` (:100), `GET /agenda/week` (:111), `POST /agenda/optimize` (:141), `POST /agenda/confirm-d1` (:153), `PUT /service-orders/:id` (:175) | `installers`, `service_orders` (agendamentos/OS), possíveis campos de agenda em `service_orders` |
| **Strategic** (`Strategic.jsx`, custom) | `GET /reports/strategic` (:154) | Agregação de indicadores SaaS sobre `clients`, `invoices`, `payments`, `client_leads` (KPIs calculados, sem tabela dedicada) |
| **Tracking** (`Tracking.jsx`, custom) | `GET /tracking/status` (:16), `GET /tracking/positions` (:17,26) | `last_positions`, `tracking_devices`, `tracking_accounts` (dados vindos da plataforma Traccar/TrackMax) |
| **Settings** (`Settings.jsx`, custom) | `GET /settings` (:49), `PUT /settings` (:60), `POST /settings/logo` (:659), `DELETE /settings/logo` (:681) | `tenant_settings` (config da empresa: fuso, financeiro, WhatsApp, marketing), `tenants` (logo) |

Observação metodológica: as tabelas marcadas com NÃO DETERMINADO (NPS, referrals, dunning, payouts) correspondem a módulos posteriores ao schema base descrito no `CLAUDE.md`; os endpoints existem e são consumidos pelo front, mas o nome da tabela exata precisaria ser confirmado no backend (controllers/migrations) que estão fora do escopo desta leitura de frontend.
