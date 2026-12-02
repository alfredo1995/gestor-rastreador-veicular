============================================================
 RASTOR V5.5.4 - Deploy completo (com .env e .htaccess)
 db-update.php agora se chama migrations.php (ModSecurity)
============================================================

PASSOS RAPIDOS NO CPANEL:

1) Fazer upload deste ZIP para a pasta:
   /home/tracktvo/trackmax.com.br/sistemas/rastor/rastor_v1/

2) Click direito > Extract > confirmar OVERWRITE em todos os
   arquivos (substitui versao anterior).

3) Apagar o ZIP depois.

4) CORRIGIR PERMISSOES (CRITICO! foi aqui que travou na ultima
   vez). Tem 2 opcoes:

   (A) Via File Manager:
       - Selecionar TODAS as pastas (api, public, etc)
         > Permissions > 0755 > marcar "Recurse" e "Apply to
         directories only" > confirmar.
       - Selecionar TODOS os arquivos (incluindo .htaccess
         e .env)
         > Permissions > 0644 > marcar "Recurse" e "Apply to
         files only" > confirmar.

   (B) Via Terminal/SSH (mais rapido):
       cd /home/tracktvo/trackmax.com.br/sistemas/rastor/rastor_v1
       find . -type d -exec chmod 755 {} \;
       find . -type f -exec chmod 644 {} \;

5) Rodar a migration nova abrindo no navegador:
   https://trackmax.com.br/sistemas/rastor/rastor_v1/api/migrations.php?token=fd4b04fc21cffe423f057d6558d2cf9f8e60625012e89010255283a5c5505e60

   Deve mostrar "1 Pendente" - clicar em Executar Pendentes.

6) Validar versao:
   https://trackmax.com.br/sistemas/rastor/rastor_v1/api/

   Resposta JSON deve ter "version": "5.5.3".

7) Validar guarda do db-update sem token (deve dar 403):
   https://trackmax.com.br/sistemas/rastor/rastor_v1/api/migrations.php

============================================================
 SOBRE O .ENV INCLUIDO NESTE ZIP
============================================================

- Senha do banco: maxrastor_v1 (ja cifrada com APP_KEY)
- DB_UPDATE_TOKEN para abrir migrations
- TLS verify ativo
- CORS allowlist explicita

A APP_KEY usada cifra TODAS as credenciais (DB, JWT, PLATE).
Guarde a APP_KEY em local seguro fora do servidor. Sem ela,
nao se decifra nada se o .env corromper.

============================================================
 TENANTS COM TRACCAR SELF-SIGNED
============================================================

Apos o deploy, se algum tenant em modo API quebrar com erro
de TLS (cert auto-assinado), abrir phpMyAdmin e rodar:

  UPDATE tenants SET api_verify_tls = 0 WHERE id = <id_problematico>;

Para listar candidatos:
  SELECT id, empresa_nome, api_url FROM tenants WHERE modo_operacao = 'api';
