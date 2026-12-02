---
name: Mobile - React Native (Expo) base
description: Projeto mobile/ inicial com Expo + RN. Estrutura, telas portadas e o que falta para chegar a paridade com o web.
type: project
---

# Mobile React Native (Expo) - base

## Estado em 2026-05-09

Pasta `mobile/` criada com Expo SDK 54 + RN 0.81 + TypeScript. **3 telas portadas** como prova de conceito consumindo `https://painel.rastor.com.br/api`:

- **Login** — `email` + `senha`, JWT persistido em AsyncStorage, `KeyboardAvoidingView` para iOS, toggle Mostrar/Ocultar senha.
- **Dashboard** — KPIs (Clientes / Veiculos / OS Abertas / Faturas Pendentes) em cards 2x2 com borda colorida lateral, `pull-to-refresh`, ação rápida → Clientes.
- **Clientes (lista)** — `FlatList` com busca debounced (350ms), avatar com iniciais coloridas, status badge, `RefreshControl`.

## Stack

```
expo            ~54.0.33
react-native    0.81.5
react           19.1
typescript      5.9
axios           via expo install
@react-navigation/native + native-stack
@react-native-async-storage/async-storage
react-native-safe-area-context + screens
expo-constants  (le apiBaseUrl do app.json)
```

`tsc --noEmit` limpo.

## Estrutura

```
mobile/
  App.tsx                          (NavigationContainer + AuthProvider + Stack)
  app.json                         (RASTOR / com.trackmax.rastor / extra.apiBaseUrl)
  src/
    theme.ts                       (tokens Cupertino: colors/radius/spacing/font)
    components/
      Pill.tsx                     (botao capsule, variantes primary/tinted/plain)
    contexts/
      AuthContext.tsx              (login/logout + persist JWT, hook useAuth)
    services/
      api.ts                       (axios + interceptor JWT + setOnUnauthorized)
      storage.ts                   (saveAuth/loadAuth/clearAuth via AsyncStorage)
    screens/
      LoginScreen.tsx
      DashboardScreen.tsx
      ClientsScreen.tsx
```

## API base

`Constants.expoConfig?.extra?.apiBaseUrl` -> `https://painel.rastor.com.br/api` (via `app.json` -> `extra`). Para apontar outro ambiente, mudar 1 linha no `app.json`.

## Auth

- Login chama `POST /api/auth/login` com `{ email, senha }`.
- Resposta tem `access_token` (mesmo formato do web). Salvamos em AsyncStorage (`rastor.token`) + user (`rastor.user`).
- Interceptor de request injeta `Authorization: Bearer <token>` em toda chamada.
- 401 dispara `setOnUnauthorized` → `logout()` (limpa storage e volta pra Login).

## Como rodar

```bash
cd mobile
npx expo start         # abre o Metro bundler + QR Code
# Pressione 'a' para Android emulator, 'i' para iOS simulator (so Mac), 'w' para web
# Ou escaneie QR Code no Expo Go (Android) / Camera (iOS)
```

Para builds nativos (TestFlight / Play Console), usar EAS:

```bash
npm install -g eas-cli
eas login              # precisa conta Expo
eas build:configure
eas build --platform ios
eas build --platform android
```

`bundleIdentifier`/`package` ja configurados como `com.trackmax.rastor` no `app.json`.

## Compatibilidade BIT-A-BIT com o web

- Mesma URL de API (`painel.rastor.com.br/api`)
- Mesmo JWT (HS256, decode-able pelo backend Node)
- Mesmas senhas bcrypt $2b$/$2y$ (compat)
- Logado no web e no app simultaneamente OK

## O que FALTA (porte das 30+ paginas restantes)

Lista por prioridade de uso pelo cliente final:

1. **Veiculos** (CRUD lista + detalhe) - mesmo shape de Clients, copiar e adaptar
2. **Tracking / Mapa** - vai precisar `react-native-maps` (Google Maps) ou Apple Maps. Marcadores dos veiculos.
3. **Ordens de Servico** - lista + detalhe + foto checklist (camera)
4. **Faturas** - lista + segunda via boleto/PIX
5. **Notificacoes push** - configurar Expo Push API + integrar com `whatsapp_history` ou criar tabela `push_tokens` no banco
6. **Settings / Perfil** - alterar dados, trocar senha
7. **Demais CRUDs** (Devices, Chips, Sellers, etc) - portagem mecanica como Clients

Componentes reutilizaveis a criar:
- `<ListItem>` generico (avatar + titulo + subtitulo + chevron + action)
- `<FormSheet>` (modal-sheet com header sticky e botao salvar)
- `<KpiCard>` ja existe inline, extrair
- `<Header>` com back button padronizado
- `<Toast>` para feedback

## Pendencias tecnicas

- Splash screen com logo (`assets/splash-icon.png` precisa ser substituido pelo logo R)
- App icon Android (`assets/adaptive-icon.png`)
- Permission strings no `app.json` ios.infoPlist (camera, location, photo library) - antes de pedir
- Deep links / push notifications - configurar `scheme: rastor` ja esta, falta wire
- Testes e2e via Detox ou Maestro

## Why Expo (e nao RN CLI puro)

- Build managed: nao precisa Xcode/Android Studio para desenvolver, so para release
- OTA updates: corrige bug em produ sem passar pela App Store/Play (so se estiver no Expo Updates)
- Plugins prontos para camera/location/notifications/biometria
- EAS Build: build na nuvem, sem precisar de Mac para iOS

Trade-off: bundle final e ~5-10 MB maior que CLI puro. Aceitavel para sistema admin.
