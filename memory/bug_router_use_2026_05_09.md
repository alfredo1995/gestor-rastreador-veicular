---
name: Bug Router.use() sem path no backend Node
description: Por que /api/clients (e outras 35+ rotas) retornavam "Perfil sem permissao" mesmo com perfil correto. Como foi corrigido.
type: project
---

# Bug: Router.use sem path captura todas as requests do `api.use(router)`

## Sintoma

Logado como `admin@rastor.com.br` (perfil admin do tenant 1), TODAS as chamadas a endpoints de tenant retornavam:

```json
{"success":false,"message":"Perfil sem permissao."}
```

`/api/auth/me` funcionava. `/api/clients`, `/api/vehicles`, etc, retornavam 403.

## Causa raiz

Padrao em todos os 37 routers do backend-node:

```typescript
clientsRouter.use(requireAuth, requireTenant, requireProfile('admin', 'financeiro', 'supervisor', 'vendedor'))
clientsRouter.get('/clients', ctrl.list)
```

Em `app.ts` os routers eram montados SEM path prefix:

```typescript
api.use(tenantsRouter)         // tenantsRouter.use(requireAuth, requireProfile('super_admin'))
api.use(platformPlansRouter)
api.use(clientsRouter)
...
```

`router.use(middleware)` SEM path executa o middleware para QUALQUER request que entra no router. Como o router e montado em `/` (sem prefix), TODA request `/api/*` passa pelo `tenantsRouter` PRIMEIRO. O middleware `requireProfile('super_admin')` roda - usuario admin nao casa - retorna 403 antes do Express tentar achar a rota no proximo router.

Era literal "todas as rotas iam pra dentro do middleware super_admin" porque era o primeiro router com middleware no `app.ts`.

## Como descobri

Adicionei log temporario em `requireProfile`:

```typescript
console.error(`[requireProfile] perfil="${req.auth.perfil}" allowed=${JSON.stringify(allowed)}`)
```

Logs mostraram `allowed=["super_admin"]` em request a `/api/clients` - completamente errado, deveria ser `["admin","financeiro","supervisor","vendedor"]`. Confirmou que era outro middleware (do tenantsRouter) interceptando.

## Fix aplicado

Para CADA router, mudou:

```typescript
xxxRouter.use(requireAuth, requireTenant, requireProfile(...))
```

Para:

```typescript
xxxRouter.use('/path-prefix', requireAuth, requireTenant, requireProfile(...))
```

Onde `path-prefix` e o segmento comum dos paths declarados no router. Exemplo:

```typescript
// clients router (todas as rotas comecam com /clients)
clientsRouter.use('/clients', requireAuth, requireTenant, requireProfile('admin','financeiro','supervisor','vendedor'))
clientsRouter.get('/clients/check-duplicate', ctrl.checkDuplicate)
clientsRouter.get('/clients', ctrl.list)
```

Agora o middleware so executa quando o path da request casa com `/clients`. Outros routers nao sao afetados.

Refactor automatizado via `backend-node/fix-routers.js` (Node script que detectou o prefixo comum por router e reescreveu o `.use(...)` automaticamente). Script foi removido apos uso.

37 arquivos `.routes.ts` modificados. tsc limpo. Deploy via tar+scp+rebuild api container.

## Why isso passou direto na migracao Node

A migracao foi feita em 11 lotes incrementais. **Todos** os routers replicaram o padrao de `xxxRouter.use(mws)` global porque foi assim que o primeiro lote foi feito. Os testes Vitest cobriam apenas o `/health` e o crypto, nao validavam permissoes em rotas de tenant. O bug so apareceu quando logamos com user nao-super_admin pela primeira vez.

## How to apply

> **Why:** o padrao Express idiomatico para isolar middleware e mount path. `router.use(mws)` SEM path em router montado em `/` afeta tudo.

> **How to apply:** ao adicionar novo `Router.use(middleware)` em qualquer router que va ser montado em `app.use(router)` SEM prefix, SEMPRE incluir o path prefix como primeiro argumento. Idealmente, refatorar para `api.use('/prefix', router)` em app.ts e ter rotas internas relativas (`router.get('/', ...)` ao inves de `router.get('/prefix', ...)`). Por ora mantemos o padrao com path no `router.use(...)` porque o refactor maior nao trazia ganho proporcional.
