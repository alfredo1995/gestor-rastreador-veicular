<img width="1568" height="669" alt="rastor-demonstracao-plataforma" src="https://github.com/user-attachments/assets/c6cf6c11-e74f-4b26-b3f0-42bd862fb4b4" />


# 🛠️ Documentação Técnica — RASTOR

> **Produto do TrackMax Hub de Soluções**  
> 📅 **Gerado em:** 18 de Agosto de 2026 · 🔖 **Commit:** `8ab369d` · **Índice revalidado em 16/09/2026** (ver [`VALIDACAO-DOCUMENTACAO-2026-09-16.md`](./VALIDACAO-DOCUMENTACAO-2026-09-16.md))  
> 📌 *Os documentos desta pasta são de **somente leitura** e servem para orientação técnica sem necessidade de reinterpretar todo o código-fonte.*

---

## 🧭 Comece por aqui

**[`ORIENTACAO.md`](./ORIENTACAO.md)** — as regras de quem mexe neste projeto:
multi-tenant, segredos, banco, testes, commits e publicação. Cada regra traz o
defeito real que a originou. **Leia antes de escrever a primeira linha.**

**[`ONBOARDING-DEV.md`](./ONBOARDING-DEV.md)** — como rodar o projeto local.

**[`revisao-2026-08/`](./revisao-2026-08/)** — a revisão de 19/08/2026:
arquitetura, segurança, banco, repositório, testes e dependências, com prova em
`arquivo:linha`. É onde está a dívida técnica conhecida.

**[`arquitetura/`](./arquitetura/)** — mapa verificado em 16/09/2026 contra o código
e a VPS de produção (`arquitetura-rastor.json` + `.html`): endpoints, jobs,
integrações, bancos, infraestrutura e divergências. É a lista exaustiva que os
demais documentos não repetem.

> Os links do índice abaixo foram conferidos em 16/09/2026 e apontam para
> arquivos existentes.

---

## 💡 O que é o RASTOR?

O **RASTOR** é um **ERP SaaS Multi-tenant** que gerencia a operação completa de empresas de rastreamento veicular (incluindo CRM, vendas, faturamento recorrente, ordens de serviço, contratos, régua de cobrança, NPS e indicações). 

> ⚠️ **Nota:** O RASTOR **não** recebe posições de GPS nem decodifica protocolos de rastreadores diretamente. Ele se integra via API com as plataformas de rastreamento (Traccar / TrackMax).

---

## ⚡ Stack Tecnológica Atual

| Camada | Tecnologias Utilizadas |
| :--- | :--- |
| **Backend** | ![NodeJS](https://img.shields.io/badge/Node.js_22-339933?style=flat&logo=nodedotjs&logoColor=white) ![Express](https://img.shields.io/badge/Express_5-000000?style=flat&logo=express&logoColor=white) ![Prisma](https://img.shields.io/badge/Prisma_ORM-2D3748?style=flat&logo=prisma&logoColor=white) |
| **Frontend Web** | ![React](https://img.shields.io/badge/React_19-61DAFB?style=flat&logo=react&logoColor=black) ![Vite](https://img.shields.io/badge/Vite-646CFF?style=flat&logo=vite&logoColor=white) |
| **Mobile** | ![React Native](https://img.shields.io/badge/React_Native-61DAFB?style=flat&logo=react&logoColor=black) ![Expo](https://img.shields.io/badge/Expo-000000?style=flat&logo=expo&logoColor=white) |
| **Banco de Dados** | ![PostgreSQL](https://img.shields.io/badge/PostgreSQL_16-4169E1?style=flat&logo=postgresql&logoColor=white) *(produção)* / ![MariaDB](https://img.shields.io/badge/MariaDB_10.11-003545?style=flat&logo=mariadb&logoColor=white) *(plano de volta)* — via Prisma |

---

## 🚀 Guia de Início Rápido para Desenvolvedores

Se você é novo na equipe, siga este fluxo de leitura:

1. [`00-INVENTARIO.md`](./00-INVENTARIO.md) — a escala do sistema.
2. [`01-ARQUITETURA.md`](./01-ARQUITETURA.md) — visão geral e fluxos.
3. Depois, o documento da camada da sua tarefa (índice abaixo).

---

## 📚 Índice de Documentos

| Documento | Descrição |
| :--- | :--- |
| [`ORIENTACAO.md`](./ORIENTACAO.md) | **As regras do projeto.** Leia antes de escrever código |
| [`ONBOARDING-DEV.md`](./ONBOARDING-DEV.md) | Acesso, como rodar local, convenções, backlog |
| [`00-INVENTARIO.md`](./00-INVENTARIO.md) | Escala do sistema: módulos, volume de código, rotas |
| [`01-ARQUITETURA.md`](./01-ARQUITETURA.md) | Visão geral, topologia e diagramas |
| [`02-BACKEND-PHP.md`](./02-BACKEND-PHP.md) | Backend PHP **legado** (`api/`). Código morto, mantido como referência |
| [`03-BACKEND-NODE.md`](./03-BACKEND-NODE.md) | A API em produção: Node 22, Express 5, middlewares, services |
| [`04-BANCO-DE-DADOS.md`](./04-BANCO-DE-DADOS.md) | `schema.prisma`, relacionamentos, migrations, seeders |
| [`05-API-ENDPOINTS.md`](./05-API-ENDPOINTS.md) | Catálogo de rotas, autenticação, DTOs e validações |
| [`06-FRONTEND-WEB.md`](./06-FRONTEND-WEB.md) | Painel React 19 + Vite, hooks, estado e PWA |
| [`07-MOBILE.md`](./07-MOBILE.md) | App React Native / Expo |
| [`08-INTEGRACOES.md`](./08-INTEGRACOES.md) | Traccar/TrackMax, gateways (Asaas, Efí, Cora, Inter, Mercado Pago), webhooks, NFS-e, WhatsApp, bot, SMS, SMTP, placas, IBGE, Telegram, Sentry |
| [`09-INFRAESTRUTURA-DEPLOY.md`](./09-INFRAESTRUTURA-DEPLOY.md) | Containers, nginx, jobs, cron do host, backup, variáveis de ambiente, deploy |
| [`10-COMPATIBILIDADES.md`](./10-COMPATIBILIDADES.md) | Requisitos de versão e navegadores |
| [`11-MODULOS.md`](./11-MODULOS.md) | Módulos funcionais, um a um, com o estado real de cada |
| [`11-DEPLOY-AUDITORIA-2026-08.md`](./11-DEPLOY-AUDITORIA-2026-08.md) | Auditoria do deploy de agosto/2026 |
| [`12-LIMPEZA-CADASTROS.md`](./12-LIMPEZA-CADASTROS.md) | Limpeza de cadastros |
| [`13-GUIA-INTEGRACAO-TRACKMAX.md`](./13-GUIA-INTEGRACAO-TRACKMAX.md) | Contrato da API TrackMax, campo a campo, e o que ela **não** tem |
| [`API_PORTAL_CLIENTE.md`](./API_PORTAL_CLIENTE.md) | API do portal do cliente final |
| [`revisao-2026-08/`](./revisao-2026-08/) | Revisão de 19/08/2026: arquitetura, segurança, banco, repositório |
| [`DICIONARIO-DE-DADOS.md`](./DICIONARIO-DE-DADOS.md) | Tabelas e colunas, **gerado** por `npm run docs:dicionario` (não editar à mão) |
| [`privacidade/`](./privacidade/) | LGPD: catálogo de dados pessoais e minuta de política de privacidade |
| [`arquitetura/`](./arquitetura/) | Mapa verificado de 16/09/2026 (JSON + HTML) |

> Dois arquivos com o prefixo `11` convivem por acidente histórico
> (`11-MODULOS` e `11-DEPLOY-AUDITORIA-2026-08`). Renomear quebraria as
> referências que apontam para eles.
>
> `dashboard-design-brief.md` **não é deste projeto** — é do sistema CentralMax,
> e está aqui por engano. Não use como referência.

### 🎨 Recursos Visuais
- 🗺️ [`arquitetura/arquitetura-rastor.html`](./arquitetura/arquitetura-rastor.html) — Mapa interativo de arquitetura.
- 📊 [`arquitetura/arquitetura-rastor.json`](./arquitetura/arquitetura-rastor.json) — Dados estruturados da arquitetura.

---

## 📐 Convenções da Documentação

- **`[EXPRESS-ROUTER]`** — Define arquivos de roteamento e middlewares do Express 5 em `backend-node/src/modules/<modulo>/<modulo>.routes.ts` (montados em `backend-node/src/app.ts`) e `backend-node/src/middleware/`.
- **`[PRISMA-SERVICE]`** — Indica uso de modelos, schemas e consultas via Prisma Client em `backend-node/prisma/schema.postgres.prisma` (ativo) e `schema.prisma` (MariaDB).
- **`[REACT-HOOK]`** — Refere-se a hooks customizados ou novidades do React 19 no frontend.
- **Referências de Código:** Utilizam sempre a notação `caminho/arquivo:linha` (ex: `backend-node/src/modules/auth/auth.service.ts:42`).
- **Segurança:** Credenciais são tratadas como referências de variáveis de ambiente (`process.env.VAR`), nunca como valores legíveis.
- **`NÃO DETERMINADO`:** Utilizado para indicar trechos sem evidência explícita no código.
