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
> | Checklist "Fotografar instalação" sem captura nativa; "não há dependência de câmera" | `expo-image-picker` está nas dependências e `InstallerOSDetailScreen` fotografa (câmera ou galeria) e colhe assinatura do cliente (`QuadroDeAssinatura`) | `mobile/package.json`, `mobile/src/screens/InstallerOSDetailScreen.tsx:11`, `:91-108`, `:139` |
> | 8 componentes-base; ~25 listagens; ~10 placeholders | 9 componentes (+`QuadroDeAssinatura`), 26 listagens em `listings.tsx`, 10 placeholders em `placeholders.tsx`, 7 telas nativas | `mobile/src/components/`, `mobile/src/screens/` |
> | `axios` ^1.16.0; dependências listadas | `axios` ^1.20.0; entraram `expo-file-system`, `expo-image-picker`, `expo-sharing`, `react-native-svg` | `mobile/package.json` |
> | (não citado) | Sem renovação de token: 401 força logout. App **não publicado** nas lojas (publicação adiada) e defasado em relação ao web (faltam módulos como cobranças, fiscal, auditoria, 2FA) | `mobile/src/contexts/AuthContext.tsx:61`, `mobile/PUBLICACAO.md` |
> | (listas exaustivas) | Mapa verificado de endpoints, jobs, integrações e banco | `docs/arquitetura/arquitetura-rastor.json` (373 endpoints + `POST /api/bot/webhook/:tenantId`, criado em 16/09/2026 = **374**) |
> | (operação) | Instalação, atualização, backup, restauração e rollback | `deploy/vps/RUNBOOK.md` |
> | (banco) | Deltas de banco e o migrador | `backend-node/prisma/migrar.mjs`, `backend-node/prisma/sql/`, `docs/ORIENTACAO.md` §2.4 |
> | (ambiente) | Variáveis de ambiente | `.env.docker.example`, `backend-node/.env.example`, `backend-node/src/config/env.ts` |
>
> **Antes de confiar numa afirmação do corpo, confira na fonte da linha
> correspondente.**

> Gerado em 2026-08-05 · Commit 8ab369d · RASTOR (produto TrackMax Hub) · Somente leitura

# App Mobile (React Native / Expo)

O app fica em `mobile/`, construído com **Expo SDK 54 + React Native 0.81 + TypeScript** (`mobile/package.json:17-21`). Consome a mesma API do painel web (`https://painel.rastor.com.br/api`) com o mesmo JWT. A New Architecture do RN está habilitada (`mobile/app.json:10`).

O app tem dois modos de execução: um ERP completo em drawer (perfis administrativos) e um app simplificado de campo (perfil instalador).

---

## 1. Estrutura de `src/`

| Diretório/arquivo | Papel | Referência |
|-------------------|-------|-----------|
| `mobile/App.tsx` | Raiz. Providers (`GestureHandlerRootView`, `SafeAreaProvider`, `NavigationContainer`, `AuthProvider`) e roteador que decide o fluxo por perfil. | `mobile/App.tsx:54-67` |
| `mobile/src/theme.ts` | Tokens de design Cupertino (cores SF system, `radius`, `spacing`, `font`), alinhados ao painel web. | `mobile/src/theme.ts:3-52` |
| `mobile/src/services/api.ts` | Cliente axios + factories de listagem + funções por módulo. | `mobile/src/services/api.ts:13-387` |
| `mobile/src/services/storage.ts` | Persistência de auth em AsyncStorage. | `mobile/src/services/storage.ts:1-23` |
| `mobile/src/contexts/AuthContext.tsx` | Estado de autenticação. | `mobile/src/contexts/AuthContext.tsx:23-78` |
| `mobile/src/components/` | Componentes-base: `Screen`, `Header`, `ListItem`, `ListScreen`, `SearchBar`, `FilterChips`, `States` (Loading/Empty/Error), `Pill`. | `mobile/src/components/*.tsx` |
| `mobile/src/navigation/` | `DrawerNavigator.tsx`, `InstallerStack.tsx`. | - |
| `mobile/src/screens/` | Telas (listagens, placeholders, Dashboard, Login, Reports, Fechamentos, Installer). | - |

### services/api.ts

Instância axios com `baseURL` lida de `Constants.expoConfig.extra.apiBaseUrl`, com fallback `https://painel.rastor.com.br/api`, e timeout de 25s (`mobile/src/services/api.ts:9-17`). Interceptores:

- **Request**: lê o token de AsyncStorage sob a chave `rastor.token` e injeta `Authorization: Bearer` (`api.ts:19-26`).
- **Response**: em `401`, chama um handler global `onUnauthorized` (registrado pelo `AuthContext` para forçar logout) (`api.ts:34-40`).

Helpers de desempacotamento do envelope: `unwrap<T>` aceita `data.items[]`, `data[]`, `items[]` ou array direto (`api.ts:46-53`); `unwrapOne<T>` para singletons (`api.ts:55-59`). A factory `createListResource<T>(path)` produz `(params) => T[]` (`api.ts:61-66`), usada para gerar todos os listadores.

### storage.ts

`saveAuth`/`loadAuth`/`clearAuth` usando AsyncStorage. Chaves: `rastor.token` e `rastor.user` (`mobile/src/services/storage.ts:3-4`). Observação: a chave do token (`rastor.token`) difere da do web (`rastor_token`), pois são armazenamentos independentes (AsyncStorage vs localStorage).

### AuthContext.tsx

`AuthProvider` mantém `user`, `token`, `loading`. Na montagem reidrata de `loadAuth` (`AuthContext.tsx:29-41`). `login` chama `apiLogin`, grava via `saveAuth`, seta estado (`AuthContext.tsx:55-71`). Registra `setOnUnauthorized` para deslogar em 401 (`AuthContext.tsx:50-53`). O tipo `User` inclui `perfil` e `tenant_id` (`AuthContext.tsx:5-11`).

---

## 2. Navegação

`App.tsx` decide o fluxo em `Router()` conforme o estado de auth e o perfil (`mobile/App.tsx:29-52`):

```mermaid
flowchart TD
    A[Router] --> B{loading?}
    B -->|sim| S[Spinner]
    B -->|nao| C{token?}
    C -->|nao| L[LoginScreen]
    C -->|sim| D{perfil == instalador?}
    D -->|sim| I[InstallerStack<br/>Home + OS Detail]
    D -->|nao| DR[DrawerNavigator<br/>ERP completo]
```

- **Sem token** → `LoginScreen` (`App.tsx:48`).
- **Perfil `instalador`** → `InstallerStack` (app de campo simplificado) (`App.tsx:44-45`).
- **Demais perfis** → `DrawerNavigator` (ERP completo) (`App.tsx:46`).

O `NavigationContainer` usa um tema derivado do `DefaultTheme` com as cores do `theme.ts` (`App.tsx:17-27`).

### InstallerStack

Native-stack sem drawer, só duas telas: `InstallerHome` e `InstallerOSDetail` (`mobile/src/navigation/InstallerStack.tsx:12-19`).

### DrawerNavigator

Drawer customizado (`CustomDrawerContent`) que espelha a sidebar web, com seções coloridas e item ativo destacado como pill azul (`DrawerNavigator.tsx:156-213`). As seções mudam por perfil:

- **`super_admin`** → `adminSections`: "Painel Master" e "Gestão Plataforma" (Empresas, Planos, Migrações/Sincronismo, Migrar API, API Portal Cliente) (`DrawerNavigator.tsx:137-152`).
- **Demais** → `tenantSections`: Início, CRM, Dispositivos, Cadastros, Rastreamento, Operacional, Financeiro, Comunicação, Equipe, Fechamentos, Gestão (`DrawerNavigator.tsx:55-135`).

O logo do tenant é resolvido de path relativo para URL absoluta com base no host da API (`resolveLogoUrl`, `DrawerNavigator.tsx:20-25`). O drawer tem largura 85% (máx 340px), tipo `front`, e botão **Sair** no rodapé (`DrawerNavigator.tsx:208-230`).

> Nota: diferente do web, o drawer mobile **não** filtra a seção "Rastreamento" quando `modo_operacao === 'manual'` (o objeto `User` do mobile nem carrega `modo_operacao`, `AuthContext.tsx:5-11`). Toda a seção Rastreamento aparece, mas suas telas são placeholders (ver seção 3).

---

## 3. Telas e padrão de porte

### Componentes-base

`ListScreen<T>` é o componente genérico que renderiza qualquer listagem: recebe um `fetcher` (função de `services/api`) e um `mapItem` (item → props do `ListItem`), e cuida de header, busca com debounce de 350ms, filter chips, pull-to-refresh e estados Loading/Empty/Error (`mobile/src/components/ListScreen.tsx:25-124`). O parâmetro de filtro default é `status`, mas pode ser trocado por `filterParam` (ex.: `tech`) (`ListScreen.tsx:60`). Os demais componentes-base (`Screen`, `Header`, `ListItem`, `SearchBar`, `FilterChips`, `States`, `Pill`) são exportados de `mobile/src/components/`.

### Padrão de porte: createListResource + ListScreen

Adicionar uma listagem é um "one-liner": no `api.ts`, `export const listXxx = createListResource<T>('/path')` (`api.ts:182-209`); em `listings.tsx`, uma função `XxxScreen()` que instancia `<ListScreen fetcher={listXxx} mapItem={...} />` com 4 a 12 linhas (`mobile/src/screens/listings.tsx`).

### Listagens (`listings.tsx`)

Cerca de 25 telas de listagem, todas thin sobre `ListScreen`, agrupadas por área (CRM, Dispositivos, Cadastros, Rastreamento, Operacional, Financeiro, Comunicação, Equipe, Gestão, Admin). Exemplos: `ClientsScreen`, `VehiclesScreen`, `DevicesScreen`, `ChipsScreen`, `VehicleAssemblyScreen`, `DeviceModelsScreen`, `FornecedoresScreen`, `ApnsScreen`, `OperadorasScreen`, `PacotesMbScreen`, `TecnologiasScreen`, `GeofencesScreen`, `ServiceOrdersScreen`, `InstallationPointsScreen`, `InvoicesScreen`, `ExpensesScreen`, `SupportTicketsScreen`, `NotificationsScreen`, `SellersScreen`, `InstallersScreen`, `UsersScreen`, `PlansScreen`, `ContractsScreen`, `TenantsScreen`, `PlatformPlansScreen` (`mobile/src/screens/listings.tsx:68-487`). Filtros por status usam presets como `FILTERS_CLIENTS`, `FILTERS_INVOICES`, `FILTERS_MODEL_TECH` (`listings.tsx:38-62`).

> Ressalva: `VehicleAssemblyScreen` reusa `listVehicles` como listagem, com legenda "Toque para vincular dispositivo + chip", mas o fluxo de montar veículo em si ainda não está implementado nativo (`listings.tsx:142-157`).

### Placeholders (`placeholders.tsx`)

Cerca de 10 telas que precisam de UI custom (mapa, gráficos, forms longos) e por enquanto mostram um resumo de dados + botão "Abrir no painel web" (`OpenInWebButton`, aponta para `https://painel.rastor.com.br`, `placeholders.tsx:17-29`): `TrackingScreen`, `SyncScreen`, `WhatsAppScreen`, `CashflowScreen`, `AutomationsScreen`, `SettingsScreen`, `IntegrationsScreen`, `ApiDocsScreen`, `BulkImportScreen`, `MigrationApiScreen`. `ReportsScreen` foi promovida a tela nativa e é reexportada daqui para preservar o caminho de import (`placeholders.tsx:162-163`).

### Telas nativas dedicadas

| Tela | Arquivo | Nota |
|------|---------|------|
| `LoginScreen` | `mobile/src/screens/LoginScreen.tsx:11` | login por email/senha |
| `DashboardScreen` | `mobile/src/screens/DashboardScreen.tsx:16` | usa `getDashboard`; KPIs, variantes super_admin vs tenant |
| `ReportsScreen` | `mobile/src/screens/ReportsScreen.tsx:32` | relatórios nativos (financial/sellers/installations/clients) |
| `FechamentosVendedoresScreen` / `FechamentosTecnicosScreen` | `mobile/src/screens/FechamentosScreen.tsx:424,428` | fechamentos com preview, geração e upload de comprovante/NF (`api.ts:278-320`) |
| `InstallerHomeScreen` | `mobile/src/screens/InstallerHomeScreen.tsx:33` | lista as OS do dia via `getMyAgenda(date)` (`api.ts:341-344`) |
| `InstallerOSDetailScreen` | `mobile/src/screens/InstallerOSDetailScreen.tsx:39` | detalhe da OS, checklist de 11 itens, ações Iniciar/Concluir via `startServiceOrder`/`finishServiceOrder` (`api.ts:346-354`) |

O módulo Agenda do instalador no `api.ts` expõe `getMyAgenda`, `startServiceOrder`, `finishServiceOrder`, batendo em `/agenda/me`, `/agenda/os/:id/start`, `/agenda/os/:id/finish` (`api.ts:341-354`).

---

## 4. Dependências, build e pendências

### Dependências (`mobile/package.json`)

| Pacote | Versão | Papel |
|--------|--------|-------|
| `expo` | ~54.0.33 | SDK Expo |
| `react` / `react-native` | 19.1.0 / 0.81.5 | core |
| `@react-navigation/native` | ^7.2.4 | container de navegação |
| `@react-navigation/drawer` | ^7.9.11 | drawer ERP |
| `@react-navigation/native-stack` | ^7.14.14 | stack do instalador |
| `@react-native-async-storage/async-storage` | 2.2.0 | persistência de auth |
| `axios` | ^1.16.0 | cliente HTTP |
| `expo-constants` | ~18.0.13 | leitura de `extra.apiBaseUrl` |
| `react-native-gesture-handler` / `react-native-reanimated` / `react-native-screens` / `react-native-safe-area-context` | várias | requisitos de navegação/gestos |

### app.json

- `name "RASTOR"`, `slug "rastor"`, `scheme "rastor"`, `orientation portrait`, `userInterfaceStyle light`, `newArchEnabled true` (`mobile/app.json:2-10`).
- **Bundle id** `com.trackmax.rastor` para iOS (`bundleIdentifier`) e Android (`package`) (`mobile/app.json:17,25`).
- iOS: `NSAllowsArbitraryLoads: false` e `ITSAppUsesNonExemptEncryption: false` (`app.json:19-22`). Android: `edgeToEdgeEnabled: true` (`app.json:30`).
- `extra.apiBaseUrl = https://painel.rastor.com.br/api` (`app.json:36-38`), consumido por `services/api.ts` e `DrawerNavigator`.

### Pendências documentadas no código

- **Mapa**: a tela de rastreamento é placeholder; o comentário indica que o mapa só chega quando `react-native-maps` for adicionado (`mobile/src/screens/placeholders.tsx:65`, `77-80`). Não há dependência de mapa hoje.
- **Automations**: marcada "Em breve" (toggles de bloqueio, faturas recorrentes, disparos WhatsApp) (`placeholders.tsx:169-183`).
- **Câmera** *(corrigido em 16/09/2026)*: `expo-image-picker` está instalado e `InstallerOSDetailScreen` captura foto pela câmera ou galeria (`InstallerOSDetailScreen.tsx:91-108`) e colhe a assinatura do cliente com `QuadroDeAssinatura` (`:139`). Nos Fechamentos o upload de comprovante/NF continua remetendo ao painel web (`FechamentosScreen.tsx:156`).
- **Push notifications**: não há dependência de push (`expo-notifications` ausente do `package.json`). Não há evidência de push implementado. NÃO DETERMINADO plano futuro.
- **Vehicle Assembly / migrações**: `VehicleAssembly`, `BulkImport`, `MigrationApi` são placeholders que redirecionam ao web (`placeholders.tsx:245-275`, `listings.tsx:142-157`).
