# RASTOR — Painel web (React + Vite)

> Conferido contra o código em 16/09/2026. Até esta data este arquivo era o
> README padrão do template do Vite, em inglês, sem nada do projeto.

SPA do painel RASTOR, servida em produção em **https://painel.rastor.com.br**
pelo container `rastor-web` (nginx), que também faz proxy de `/api` para o
backend Node (`../backend-node`).

## Stack

- React 19 + React Router 7 + Vite 7, **JavaScript/JSX** (sem TypeScript).
- axios (`src/services/api.js`, `baseURL: '/api'`, JWT em `localStorage`
  `rastor_token`/`rastor_user`, renovação por `POST /api/auth/refresh` num 401).
- leaflet para mapas. Sem biblioteca de componentes: o visual é o CSS próprio
  em `src/styles/cupertino.css` (Cupertino/iOS, claro/escuro).
- Nenhuma variável `import.meta.env` — o endereço da API é sempre relativo.

## Onde está cada coisa

```
src/
├── main.jsx            # BrowserRouter (sem basename) + AuthProvider; desregistra service workers antigos
├── App.jsx             # rotas (públicas /login e /portal/*, autenticadas e /admin do super_admin)
├── components/         # Layout, Sidebar, Topbar, CrudPage (base das telas de cadastro), ...
├── pages/              # uma tela por arquivo
├── contexts/AuthContext.jsx   # login, segundo fator (/auth/login/2fa), logout
├── hooks/              # useCrud, useJanelaVirtual
├── services/api.js
├── utils/              # formatting, ui, glossary, cep, planilha, ...
└── data/infoUpdates.js
```

O controle de acesso por perfil é feito **no backend**. O painel só esconde
itens de menu; não há guarda de rota por perfil.

## Rodar em desenvolvimento

```bash
npm ci
npm run dev        # proxy /api -> http://127.0.0.1:3000 (backend-node em npm run dev)
```

`vite.config.js` ainda mantém um proxy para `/sistemas/rastor/rastor_v1/api`
(`https://trackmax.com.br`), resto da época do cPanel; nenhuma tela o usa.

## Build e publicação

```bash
npm run build      # gera em ../public (raiz do repositório), emptyOutDir: false
```

- O build **é versionado** em `public/` e entra no ar quando o código chega ao
  servidor: o `rastor-web` monta `./public` como volume somente leitura, sem
  rebuild de imagem. Ver `deploy/vps/RUNBOOK.md`.
- Como `../public` é ao mesmo tempo `outDir` e onde moram logos, ícones e
  `manifest.json`, ele não pode ser o `publicDir` do Vite; um plugin de dev em
  `vite.config.js` serve esses arquivos durante `npm run dev`.
- `deploy/vps/deploy.sh` apaga de `public/assets` os bundles que o
  `index.html` atual não referencia.

## PWA

`public/manifest.json` existe (o painel é instalável), mas **não há modo
offline**: `public/sw.js` é um *kill switch* que apaga caches e se desregistra,
e `main.jsx` não registra service worker nenhum.

## Qualidade

- `npm run lint` (ESLint) existe, mas **não roda no CI**.
- **Não há testes** no painel. O CI (`.github/workflows/ci.yml`, job `frontend`)
  roda só `npm ci` + `npm run build`, mais `npm audit` (que barra) no job de
  dependências.
