> **OBSOLETO — NÃO SIGA ESTE ARQUIVO.** Conferido em 16/09/2026.
>
> Descreve o deploy da **v1.0.0 em Laravel** no cPanel (março/2026). Essa stack
> foi abandonada em 06/03/2026 (v2.0 reescreveu em PHP puro) e o PHP também não
> roda mais em lugar nenhum desde 08/05/2026 (`api/LEIA-ME.md`). Não existe
> `artisan`, `composer.json` nem `vendor/` neste repositório.
>
> O deploy real é por Docker na VPS: `deploy/vps/deploy.sh`, com o passo a passo
> em `deploy/vps/RUNBOOK.md`. Mantido só como registro histórico.
>
> A senha de banco que aparecia no passo 3 foi substituída por um marcador em
> 16/09/2026; ela continua no histórico do git e deve ser tratada como vazada.

# RASTOR V1.0.0 - Instruções de Deploy

## Arquivo: rastor-v1.0.0.zip (26.6 MB, 9861 arquivos)

## Estrutura interna do ZIP
```
rastor-v1.0.0.zip
├── .env                 ← Configuração (banco, JWT, app)
├── .htaccess            ← Redireciona para public/
├── artisan              ← CLI Laravel
├── composer.json
├── composer.lock
├── app/                 ← Código da aplicação (104 arquivos)
│   ├── Console/Commands/     5 commands CRON
│   ├── Http/Controllers/Api/ 13 controllers REST
│   ├── Http/Middleware/      2 middlewares
│   ├── Http/Requests/        3 form requests
│   ├── Models/               51 models
│   ├── Services/             12 serviços de integração
│   ├── Traits/               1 trait (BelongsToTenant)
│   └── Providers/            1 service provider
├── bootstrap/           ← Bootstrap do Laravel
├── config/              ← 12 arquivos de configuração
├── database/
│   ├── migrations/      11 migration files
│   ├── factories/
│   └── seeders/
├── public/              ← Document root
│   ├── index.php
│   ├── .htaccess
│   ├── favicon.ico
│   └── robots.txt
├── resources/           ← Views e assets
├── routes/
│   ├── api.php          59 rotas REST
│   ├── console.php      5 CRON schedules
│   └── web.php
├── storage/             ← Logs, cache, uploads
└── vendor/              ← Dependências PHP (9686 arquivos)
```

## Passo a Passo

### 1. Upload
- Acesse o **Gerenciador de Arquivos** do cPanel
- Navegue até a pasta onde o domínio/subdomínio aponta
- Faça upload do `rastor-v1.0.0.zip`
- Extraia o ZIP no servidor

### 2. Permissões
Execute via SSH ou Terminal do cPanel:
```bash
chmod -R 775 storage/
chmod -R 775 bootstrap/cache/
```

### 3. Verificar .env
O arquivo .env já vem configurado com:
```
DB_HOST=localhost
DB_DATABASE=tracktvo_rastor_v1
DB_USERNAME=tracktvo_rastor_v1
DB_PASSWORD=<REDIGIDO — ver aviso no topo>
```
Ajuste se necessário.

### 4. Gerar cache de configuração (opcional, melhora performance)
Via SSH:
```bash
php artisan config:cache
php artisan route:cache
```

### 5. Testar
Acesse no navegador:
```
https://SEU_DOMINIO/api/auth/login
```
Deve retornar um JSON de erro de validação (prova que funciona).

### 6. Login
POST para `/api/auth/login` com:
```json
{
    "email": "admin@rastor.com.br",
    "senha": "Admin@2025"
}
```

### 7. CRON Jobs (configurar no cPanel)
```
* * * * * cd /home/USUARIO/PASTA_DO_PROJETO && php artisan schedule:run >> /dev/null 2>&1
```

## Banco de Dados
O banco já foi importado via `rastor_v1_schema.sql`.
- 42 tabelas criadas
- Tenant demo + admin + planos + modelos de rastreador
