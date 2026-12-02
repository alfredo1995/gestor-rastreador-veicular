---
name: estilo de trabalho preferido pelo user (s5willianmax)
description: Padrões de trabalho que o user prefere ou rejeitou ao longo das sessões. Aplicar implicitamente.
type: feedback
---

# Estilo de trabalho — RASTOR

Regras observadas em mais de uma sessão. Aplicar sem citar.

## O user quer ENTREGAS REAIS, não só commits

**Why:** ao longo de várias mensagens o user perguntou "isso está em
produção?" e descobriu que eu havia feito commits sem aplicar na VPS.
Reagiu mal a "feito" sem ter sido testado.

**How to apply:** depois de mexer em backend/frontend/SQL:

1. Deploy de fato (scp + rebuild api + restart web).
2. Smoke real via `curl` ou via teste de UI no painel.
3. Reportar resultado com saída real ("510 invoices avaliadas, 510
   passos disparados") em vez de apenas "feito".

## Não pedir senha root quando puder evitar

**Why:** o user reclamou ("kkkk porque me pediu isso") quando ofereci
"opção 3 — me passa senha root". Considera má prática.

**How to apply:** prefira pedir pra ele rodar o comando, ou autorizar
chave SSH uma vez. Senha só se ele oferecer espontaneamente.

## Honestidade sobre pendências

**Why:** quando perguntou "o que está faltando?", queria lista honesta
das limitações do que entreguei. Ficou satisfeito com a resposta direta
incluindo "worker WhatsApp não foi implementado", "cron não existe",
"SMTP fake usado em teste".

**How to apply:** ao terminar uma feature, ofereça também um parágrafo
do que ficou de fora, status de qualidade ("real", "simulado",
"placeholder"), e o que tem que rodar pra virar real em prod.

## Trabalha com séries longas de tarefas

**Why:** o user manda comandos curtos ("continue", "cl", "CONTINUE")
e espera que eu pegue de onde parou no roadmap. Não quer recomeçar a
conversa do zero.

**How to apply:** mantenha contexto via TaskCreate/TaskUpdate. Quando
ele disser "continue" sem detalhar, retome o item pending mais
recente do task list e comunique brevemente o que vai fazer antes de
mergulhar.

## Showroom visual primeiro, depois robustez

**Why:** quando perguntei se queria implementar worker em background
ou apresentação visual, escolheu "foque em apresentar de forma visual
e implementar no usuário demo".

**How to apply:** features de gestão devem nascer com dados de showroom
ricos no tenant 1, dashboard mostrando o estado, tooltips em siglas.
Só depois automatizar workers/crons.

## Modo de operação na VPS

- `/opt/rastor` é manual (não git pull): scp + docker compose rebuild.
- A senha root do MariaDB vive em `/opt/rastor/.env`. Sempre extrair
  via `grep DB_ROOT_PASSWORD ... | cut -d= -f2` em vez de hardcodar.
- Nginx do container roda em :80, host nginx faz proxy 443 → 8080.

## Idioma

Português brasileiro nas explicações e mensagens de commit. Comentários
em código também em PT-BR. Nomes técnicos (variáveis, funções, tabelas)
em inglês ou pt sem acentuação.

## Comprimento de respostas

Ele tolera respostas longas quando há resumo claro no início e tabelas
estruturadas. Evite muros de texto sem hierarquia.
