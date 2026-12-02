---
name: Mobile - padrao para portar telas
description: Como adicionar uma nova tela no app RN seguindo o padrao Cupertino. Componentes-base, ListScreen, drawer.
type: feedback
---

# Mobile RN - padrao para portar / criar telas

> **Why:** o usuario pediu "fique nos padroes" para evolucao. Toda nova tela deve seguir esse roteiro para manter consistencia visual e de UX no app.

> **How to apply:** sempre que adicionar/portar uma nova tela no `mobile/`, seguir os passos abaixo. Nao recriar logica de header, busca, lista ou estados (loading/error/empty). Reutilizar os componentes-base.

## Componentes-base disponiveis

Todos em `mobile/src/components/`:

| Componente | Uso |
|---|---|
| `<Screen>` | Wrapper de qualquer tela. SafeArea + StatusBar + container. Aceita `scroll` e `background`. |
| `<Header>` | Header padronizado. Recebe `title`, `leadingType: 'menu' \| 'back'` e `action: { label, onPress }`. |
| `<ListItem>` | Item de lista padrao: avatar colorido + titulo + subtitulo + status badge + chevron. |
| `<ListScreen>` | Tela completa de listagem CRUD. Recebe `fetcher`, `mapItem`, `filterChips`. Faz busca debounced, refresh, todos os estados. |
| `<SearchBar>` | TextInput com placeholder. |
| `<FilterChips>` | Chips horizontais scrollaveis com chip ativa. |
| `<States>` (LoadingState, EmptyState, ErrorState) | Estados padronizados. |
| `<Pill>` | Botao capsule. Variantes `primary \| tinted \| plain`. |

Theme em `mobile/src/theme.ts`: `colors`, `radius`, `spacing`, `font`. **Sempre** importar tokens dele - nao hardcodar cores.

## Passo-a-passo: adicionar nova tela CRUD

### 1. API client (`src/services/api.ts`)

Declarar tipo + factory de listagem:

```typescript
export type Whatever = WithId & { nome?: string; status?: string };
export const listWhatever = createListResource<Whatever>('/whatever');
```

`createListResource(path)` ja desempacota o envelope `{ success, data: { items: [] } }` retornando `T[]`.

### 2. Componente da tela (`src/screens/listings.tsx`)

```typescript
export function WhateverScreen() {
  return (
    <ListScreen<Whatever>
      title="Whatever"
      fetcher={listWhatever}
      filterChips={FILTERS_STATUS_ATIVOS}  // opcional
      mapItem={(w) => ({
        id: w.id,
        title: w.nome ?? '-',
        subtitle: '...',
        avatarLetter: 'W',
        avatarColor: colors.purple,  // cor por categoria
        status: w.status,
      })}
    />
  );
}
```

### 3. Drawer (`src/navigation/DrawerNavigator.tsx`)

Adicionar item na secao apropriada do array `tenantSections` ou `adminSections`:

```typescript
{ route: 'Whatever', label: 'Whatever', letter: 'W', color: colors.purple, component: WhateverScreen },
```

E importar o componente no topo do arquivo.

Pronto. Tela tem header, busca, filtro, lista, refresh, todos os estados, navegacao via drawer.

## Padrao para tela com UI custom (nao listagem)

Quando a tela for um dashboard, mapa, form complexo ou view com graficos, **NAO** usar `<ListScreen>`. Usar:

```typescript
export function MinhaTelaCustom() {
  const { data, loading, error, refreshing, refresh } = useFetch(getMinhaApi);
  return (
    <Screen>
      <Header title="Minha tela" leadingType="menu" />
      <ScrollView refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.blue} />}>
        {loading ? <LoadingState /> : error ? <ErrorState message={error} /> : (
          <>... seu conteudo ...</>
        )}
      </ScrollView>
    </Screen>
  );
}
```

`useFetch` esta em `placeholders.tsx` (extrair para hook proprio quando virar reuso). Padrao.

## Exemplos vivos

- **Listagem simples:** `screens/listings.tsx` -> `FornecedoresScreen` (4 linhas)
- **Listagem com filtros:** `screens/listings.tsx` -> `ClientsScreen`
- **Listagem com rightLabel (valor):** `screens/listings.tsx` -> `InvoicesScreen` (mostra valor R$ a direita)
- **Tela placeholder com info:** `screens/placeholders.tsx` -> `IntegrationsScreen` (lista de KV)
- **Dashboard com KPIs:** `screens/DashboardScreen.tsx` (KpiCard, ActionRow inline)

## Nao fazer

- **Nao** importar `react-native-safe-area-context` direto na tela. Use `<Screen>` que ja resolve.
- **Nao** criar StyleSheet com cores hardcoded. Usar `colors.*`.
- **Nao** copiar logica de busca/refresh para cada tela. Usar `<ListScreen>` ou o pattern `useFetch` documentado.
- **Nao** usar `Stack.Screen` direto - todas as telas autenticadas devem viver no Drawer.
- **Nao** chamar `axios.get(...)` direto. Adicionar funcao no `services/api.ts` (mantem types e auth).

## Arquivos-chave

```
mobile/src/
  theme.ts                      <- tokens de design
  components/
    Screen.tsx, Header.tsx,
    ListItem.tsx, ListScreen.tsx,
    SearchBar.tsx, FilterChips.tsx, States.tsx, Pill.tsx
  services/api.ts               <- API client + tipos + listadores
  contexts/AuthContext.tsx
  navigation/DrawerNavigator.tsx <- registrar nova tela aqui
  screens/
    LoginScreen.tsx
    DashboardScreen.tsx
    listings.tsx                <- todas as telas de listagem
    placeholders.tsx            <- telas custom em construcao
```

## Limitacoes conhecidas

- **Sem mapa nativo (Tracking):** falta integrar `react-native-maps`. Tela atual e placeholder.
- **Sem camera (OS fotos):** falta `expo-camera`.
- **Sem push notifications:** falta `expo-notifications` + tabela `push_tokens` no banco.
- **Sem create/edit/delete inline:** todas as telas hoje sao read-only. Para escrever no banco, abrir no painel web. Quando portar, usar `<FormSheet>` (a criar) que vira sheet fullscreen em mobile.
