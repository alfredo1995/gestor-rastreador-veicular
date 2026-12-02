---
name: credenciais e contas do RASTOR
description: Todos os usuários (produção e local), IPs, paths e comandos rápidos pra acessar VPS e cada perfil.
type: reference
---

# Credenciais e referências do RASTOR

> **Este arquivo vai para o repositório (não é ignorado).** Por isso ele guarda
> QUAIS contas existem e a que empresa cada uma pertence — nunca uma senha de
> produção. Senha de produção não se escreve aqui: já mentiu antes
> (`Super@2025` documentado depois de trocado, até 21/08/2026). Ver o
> `CLAUDE.md`, seção Credenciais.

## URLs

- **Painel produção:** https://painel.rastor.com.br
- **GitHub:** https://github.com/alfredo1995/rastor-rastreamento-veicular (privado)
- **VPS:** root@169.58.49.81 (`tec.trackmax.com.br`, Ubuntu 24.04) — alias
  `ssh rastor-tec`. Contabo, Lauterbourg/França. 161.97.163.168 NÃO serve mais
  o painel. Detalhes em [[vps_acesso]].

## Todos os usuários — PRODUÇÃO (painel.rastor.com.br)

Censo conferido no banco em **25/09/2026** — 14 contas. **As senhas NÃO estão
aqui, por princípio** — a coluna diz apenas onde obtê-las.

| e-mail | perfil | empresa | senha |
|---|---|---|---|
| super@rastor.com.br | super_admin | plataforma | redefinida em 16/09/2026 — está com o dono |
| admin@rastor.com.br | admin | 1 · RASTOR Demo | redefinida em 25/09 com o lote de teste |
| apollopneus.2@hotmail.com | admin | 2 · APOLLOSAT | do dono (**empresa real** — não redefinir por iniciativa própria) |
| sela@rastor.com.br | admin | 61 · REST LTDA | redefinida em 25/09 com o lote de teste |
| admin.tecteste@rastor.com.br | admin | 63 · Teste Técnico | lote de teste de 25/09 |
| financeiro.teste@rastor.com.br | financeiro | 63 | criada em 25/09 (lote de teste) |
| supervisor.teste@rastor.com.br | supervisor | 63 | criada em 25/09 (lote de teste) |
| vendedor.teste@rastor.com.br | vendedor | 63 | lote de teste de 25/09 |
| tecnico.teste@rastor.com.br | instalador | 63 | lote de teste de 25/09 |
| suporte.teste@rastor.com.br | suporte | 63 | criada em 25/09 (lote de teste) |
| admin@roteiroteste.local | admin | 64 · Roteiro Teste | lote de teste de 25/09 |
| vendedor@roteiroteste.local | vendedor | 64 | lote de teste de 25/09 |
| instalador@roteiroteste.local | instalador | 64 | lote de teste de 25/09 |
| admin@driverastreamento.com.br | admin | 65 · Drive Rastreamento | **igualada à senha da PLATAFORMA dela em 28/09/2026**, a pedido do dono — a senha viva é `tenants.api_senha` da empresa 65 |

- **A senha do admin da Drive (65) foi trocada DUAS VEZES em 28/09/2026**, por
  SQL dentro do `rastor-api` (bcrypt custo 12), a pedido do dono. O estado
  final: ela é **a mesma senha que a empresa usa na plataforma de
  rastreamento** — quem precisar dela lê `tenants.api_senha` da empresa 65 e
  decifra com a `APP_KEY`, em vez de procurar um valor escrito aqui.
  **Duas consequências que não são descuido, e sim decisão registrada:**
  (1) ela tem 9 caracteres e o mínimo do sistema é 12
  (`core/senha.ts:65`), então foi gravada POR CIMA de `motivoDeSenhaFraca` — a
  tela de Minha Conta recusaria essa mesma senha se o cliente tentasse
  redigitá-la; (2) painel e plataforma passaram a abrir com a mesma chave, e a
  da plataforma vive no banco do RASTOR (cifrada, mas reversível com a
  `APP_KEY`).
  **O cliente tinha logado naquele mesmo dia às 15:15** — a senha que ele
  conhecia parou de funcionar na primeira troca. Continua valendo a regra:
  esta é empresa REAL, e redefinir a senha dela sem autorização explícita
  derruba o acesso de alguém que está usando o sistema.

- **"Lote de teste de 25/09"** = onze contas com uma senha única, montadas para
  a reunião de entrega. A senha foi entregue ao dono NO CHAT e não se escreve
  aqui — ver [[entregar-credencial-do-que-eu-crio]]. A empresa **63 tem um login
  por perfil**, os seis que existem dentro de um tenant, e o mapa de 403 medido
  está em [[seis-perfis-de-teste-na-63]].
- **Nenhuma conta do sistema tem 2FA ligado** (medido em 25/09/2026). O arquivo
  afirmou por duas semanas que duas contas da empresa 62 tinham — a 62 foi
  apagada em 18/09 e as contas com ela.
- **A empresa de teste é a 63**, em modo manual — nunca a 2/APOLLOSAT nem a
  65/Drive. Ver [[nunca-testar-com-cliente-real]].
- **Sumiram no expurgo de 18/09/2026**, com as empresas 3, 4, 5 e 62:
  `admin@rastreiasul.com.br`, `admin@guardiaorastreamento.com.br`,
  `admin@frotasegura.com.br`, `tecnico8@frotasegura.com.br`,
  `alfredoltda@gmail.com` e `roteiro@teste.local`. As senhas `Teste@2026` que
  este arquivo documentava eram delas e não abrem mais nada.
- **`instalador@rastor.com.br` / `Instalador@2025` NÃO EXISTE em produção**,
  apesar de `memory/project_estado_v6_3.md` e `docs/04-BANCO-DE-DADOS.md` ainda
  o prometerem. Vinha do delta `installer_user.sql`, que nunca rodou aqui.
- **Quem esqueceu a senha:** o super_admin redefine pela tela de Usuários. Não
  há por que uma senha de produção viver neste arquivo.

- **Medido em 16/09/2026, contra o hash de produção:** `Super@2025`, `Super@2026`,
  `Super@2024`, `Admin@2025`, `Admin@2026`, `Teste@2026`, `Rastor@2025` e
  `Rastor@2026` **NÃO conferem** para o `super@rastor.com.br`. Não vale a pena
  testá-las de novo. `Super@2025` funciona só no banco LOCAL, porque vem do seed.
- **E quando NEM o super_admin entra**, o desbloqueio é por SQL direto: gerar a
  senha e o hash bcrypt **custo 12** dentro do `rastor-api` (o módulo é `bcrypt`,
  não `bcryptjs`) e dar `UPDATE users SET senha = :'h' WHERE id = 1`. Duas
  armadilhas medidas nesse caminho: o psql **não interpola `:'var'` em `-c`**
  (só via stdin), e o Prisma client PADRÃO do container aponta para o schema
  MariaDB `tracktvo_rastor_v1`, que não tem `totp_ativado_em` — quem consultar
  por ele leva `P2022` achando que é coluna faltando. Use `psql` no `rastor-pg`.
- **Redefinir por SQL não entra em `trilha_de_auditoria`**, que só grava o que
  passa pela API. A prova de que deu certo é o `POST /api/auth/login` responder
  200 com `access_token` — o `UPDATE 1` sozinho não prova nada.

## Todos os usuários — BANCO LOCAL de desenvolvimento

Criados por `prisma/seed-base.mjs` + `prisma/seed-demo.mjs`. Estas senhas são
públicas por design (estão no seed, no repositório) e são as que a suite usa.

| e-mail | perfil | empresa | senha |
|---|---|---|---|
| super@rastor.com.br | super_admin | plataforma | `Super@2025` ✔ confere |
| admin@rastor.com.br | admin | 1 | `Admin@2025` ✔ confere |
| vendedor1..4@demo.rastor.local | vendedor | 1 | **desconhecida** — ver aviso |
| instalador1..3@demo.rastor.local | instalador | 1 | **desconhecida** — ver aviso |

- **Aviso medido em 09/09/2026:** o comentário do `seed-demo.mjs` diz que os
  usuários demo têm senha `Demo@2025`, mas o hash gravado **não confere** com
  ela (nem com `Demo@2026`/`Teste@2026`). É documentação errada dentro do
  código — não confie no comentário. Para entrar como um deles no local, use
  `node prisma/seed-base.mjs --redefinir-senhas` ou redefina o hash à mão.
- `NODE_ENV=production` faz o `seed-base` se recusar a rodar com senha padrão —
  em produção ele exige `SEED_SUPER_SENHA`/`SEED_ADMIN_SENHA` de fora.

## SSH

```bash
ssh rastor-tec          # alias em ~/.ssh/config, chave ~/.ssh/rastor_tec_novo
```

Desde 08/09/2026 o SSH aceita **só chave** — senha não entra. Ver [[ssh-so-por-chave]].

## Banco

```bash
# PRODUÇÃO é PostgreSQL desde 19/08/2026 (container rastor-pg):
ssh rastor-tec "docker exec -i rastor-pg psql -U rastor -d rastor"

# LOCAL é o container Docker na porta 55432 (NÃO é túnel — é máquina de teste):
docker exec -i rastor-pg psql -U rastor -d rastor
#   provar que é local: tenants sem coluna 'nome', ids de cliente ~4.500

# MariaDB (rastor-db) segue de pé como plano de volta e NÃO recebe escrita —
# não leia dado de lá achando que é atual:
DBPW=$(ssh rastor-tec 'grep DB_ROOT_PASSWORD /opt/rastor/.env | cut -d= -f2')
ssh rastor-tec "docker exec -i rastor-db mysql -uroot -p$DBPW tracktvo_rastor_v1"
```

⚠️ **Antes de rodar a suite, conferir o destino do `.env`** — ele já apontou
para produção duas vezes e apagou dados. Ver [[suite-aponta-para-producao]].

## Vigia (estado do sistema, sem login)

```bash
ssh rastor-tec 'cd /opt/rastor && T=$(grep -E "^VIGIA_TOKEN=" .env | cut -d= -f2-) \
  && curl -s -H "X-Vigia-Token: $T" https://painel.rastor.com.br/api/health/vigia'
```

## Deploy (código não chega por git pull)

```bash
# backend / código em geral:
git archive HEAD | ssh rastor-tec "tar -x -C /opt/rastor"
ssh rastor-tec "cd /opt/rastor && docker compose up -d --build api"

# recarregar nginx do container (após mexer em public/):
ssh rastor-tec "docker exec rastor-web nginx -s reload"
```

Ver [[deploy-vps-conferir-antes]] — o archive sobrescreve tudo, e outras
pessoas também publicam ali.

## Ambiente local: subir a API para testar o fluxo

- Porta 3000 é de **outro projeto** (sabemi) — usar `PORT=3999`.
- Subir com **todos os workers desligados** por variável de ambiente, senão a
  régua e a fila falam para fora. Ver [[bateria-09-09-prontidao]].

## Token de teste da API (produção, precisa de senha válida)

```bash
TOKEN=$(curl -s -X POST https://painel.rastor.com.br/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"admin@rastor.com.br","senha":"<a-senha-de-producao>"}' \
  | sed -n 's/.*"access_token":"\([^"]*\)".*/\1/p')
# contas com 2FA (empresa 62) NÃO devolvem token aqui — devolvem um desafio.
```

## Mobile RN

```bash
cd mobile && npm install && npx expo start
```

API base em `mobile/app.json` → `extra.apiBaseUrl` = `https://painel.rastor.com.br/api`.
