# Documentação Técnica — RASTOR

> Gerado em 2026-08-05 · Commit `8ab369d` · **RASTOR**, produto do **TrackMax Hub de Soluções** · Documentos **somente leitura** (não alteram código).
>
> **Conferido em 16/09/2026:** este arquivo fica na RAIZ, mas os documentos que ele indexa estão em `docs/` — os caminhos abaixo foram corrigidos para `docs/...`. Os documentos 00–11 são retratos de 05/08/2026 (commit `8ab369d`): cada um abre com uma tabela "O retrato diz / O código diz hoje". Para o estado atual verificado (374 endpoints, 81 tabelas, PostgreSQL 16, 4 containers, 12 jobs) use `docs/arquitetura/arquitetura-rastor.json`. O PHP (`api/`) não roda em lugar nenhum.

A pasta `docs/` documenta o RASTOR com profundidade para manutenção, correção e evolução **lendo a documentação**, sem reentender o código a cada tarefa. Toda afirmação referencia `arquivo:linha`.

## O que é o RASTOR (em uma frase)

ERP SaaS multi-tenant que **gere a operação de uma empresa de rastreamento veicular** (CRM, vendas, faturamento recorrente, ordens de serviço, contratos, régua de cobrança, NPS, indicação), e que **integra via API** com as plataformas que realmente rastreiam os veículos (Traccar/TrackMax). RASTOR **não** recebe posição de GPS nem decodifica protocolo de rastreador.

## Por onde um dev novo começa

1. **`docs/00-INVENTARIO.md`** — tamanho e forma do sistema (contagens, dois backends).
2. **`docs/01-ARQUITETURA.md`** — visão geral + diagramas de fluxo (cliente → painel → API → banco; e RASTOR ↔ plataforma de rastreamento).
3. Escolha a camada da sua tarefa:
   - Mexer em regra de negócio da API → **`docs/03-BACKEND-NODE.md`** (produção) ou **`docs/02-BACKEND-PHP.md`** (legado).
   - Entender/alterar dados → **`docs/04-BANCO-DE-DADOS.md`**.
   - Consumir/estender endpoints → **`docs/05-API-ENDPOINTS.md`**.
   - Tela do painel → **`docs/06-FRONTEND-WEB.md`** (inclui o mapa tela → endpoint → tabela).
   - App → **`docs/07-MOBILE.md`**.
   - Integração externa (rastreamento, cobrança, WhatsApp) → **`docs/08-INTEGRACOES.md`**.
   - Subir/operar → **`docs/09-INFRAESTRUTURA-DEPLOY.md`**.
   - Compatibilidade e limites de hospedagem → **`docs/10-COMPATIBILIDADES.md`**.
   - Módulos do roadmap (dunning, NPS, indicação, agenda, etc.) → **`docs/11-MODULOS.md`**.

## Índice

| Doc | Conteúdo |
|---|---|
| `docs/00-INVENTARIO.md` | Contagens, metodologia, dois backends |
| `docs/01-ARQUITETURA.md` | Visão geral, topologia, diagramas mermaid |
| `docs/02-BACKEND-PHP.md` | `api/` — micro-framework próprio, controllers, models, rotas |
| `docs/03-BACKEND-NODE.md` | `backend-node/` — módulos, rotas, Prisma, services |
| `docs/04-BANCO-DE-DADOS.md` | Tabelas, relacionamentos, migrations, órfãs |
| `docs/05-API-ENDPOINTS.md` | Todos os endpoints, método, auth, params, consumidor |
| `docs/06-FRONTEND-WEB.md` | Páginas, rotas, componentes, PWA, tela→endpoint→tabela |
| `docs/07-MOBILE.md` | App React Native/Expo |
| `docs/08-INTEGRACOES.md` | Traccar/TrackMax, Asaas, Efí, Cora, Banco Inter, Mercado Pago, CaptureServices (NFS-e), ZapMax/WPPConnect (WhatsApp), SMS TrackMax, SMTP, wdapi2, IBGE, Telegram, Sentry, BrasilAPI, ViaCEP |
| `docs/09-INFRAESTRUTURA-DEPLOY.md` | Docker, nginx, VPS, env, deploy (cPanel só como histórico) |
| `docs/10-COMPATIBILIDADES.md` | Versões, browsers, mobile, plataformas suportadas, limites de hospedagem |
| `docs/11-MODULOS.md` | Fichas dos módulos do roadmap v6.3 |
| `docs/ORIENTACAO.md` | Regras do projeto (comece por aqui para mexer no código) |
| `docs/ONBOARDING-DEV.md` | Rodar local |
| `docs/DICIONARIO-DE-DADOS.md` | Dicionário de dados GERADO do schema Prisma |
| `docs/arquitetura/` | Mapa de arquitetura verificado em 16/09/2026 (HTML + JSON) |
| `deploy/vps/RUNBOOK.md` | Instalar, atualizar, backup, restauração, rollback |

### Companheiros visuais (em `docs/arquitetura/`)
- `docs/arquitetura/arquitetura-rastor.html` — mapa de arquitetura navegável (página única).
- `docs/arquitetura/arquitetura-rastor.json` — os mesmos dados, estruturados.
- `docs/arquitetura-rastor.html` / `docs/arquitetura-rastor.json` (soltos em `docs/`) são a versão ANTERIOR do mapa (versionada desde a cópia inicial do repositório) — não use como estado atual.

## Convenções desta documentação

- **[FRAMEWORK-PRÓPRIO]** = micro-framework PHP em `api/core/`. **[APLICAÇÃO]** = código de negócio.
- Referências sempre como `caminho/arquivo:linha`.
- Credenciais: citadas apenas como "credencial presente em `<arquivo>:<linha>`", nunca o valor.
- Trechos de código: no máximo assinatura + 3–5 linhas.
- **NÃO DETERMINADO** quando o código não permite concluir.
