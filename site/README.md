# RASTOR — Site Institucional

Landing page institucional do RASTOR (uma das soluções da TrackMax Hub).
Single-page HTML+CSS+JS inline (`index.html`), sem framework, sem build, mais
um PHP pequeno (`enviar-lead.php`) para o formulário de preços.

Em produção fica em **https://rastor.com.br** (`sitemap.xml`, `robots.txt`),
numa hospedagem cPanel separada da VPS do painel — publicação por FTPS; o
endereço do servidor e as credenciais não estão no repositório (não
verificável no código). O painel (`painel.rastor.com.br`) é outro sistema.

## Como hospedar

### Em hospedagem compartilhada (cPanel, Locaweb, HostGator, Hostinger, etc)

1. Acesse o **File Manager** do seu painel
2. Vá até a pasta `public_html/` (ou pasta raiz do domínio)
3. Faça upload do conteúdo deste pacote
4. **Atenção**: extraia também o arquivo `.htaccess` (alguns gerenciadores escondem arquivos que começam com ponto — habilite "mostrar arquivos ocultos")
5. Pronto: acesse o domínio configurado

### Estrutura final esperada no servidor

```
public_html/
├── index.html       (página principal)
├── enviar-lead.php  (recebe o lead da seção de preços e envia por e-mail)
├── leads/           (CSV dos leads + rate limit; protegida por .htaccess)
├── assets/          (logos e screenshots)
├── .htaccess        (config Apache: HTTPS, cache, segurança)
├── robots.txt       (SEO)
├── sitemap.xml      (SEO)
└── README.md        (este arquivo, pode remover do servidor)
```

## Seção de preços com captura de lead (`#precos`)

A tabela de preços fica **bloqueada** (borrada) até o visitante preencher o
formulário: nome completo, empresa, plataforma de rastreamento, e-mail e
WhatsApp. Depois de enviar, a tabela é liberada e continua liberada por 60
dias naquele navegador (`localStorage`).

**Para onde vai o lead:** `enviar-lead.php` envia um e-mail para
`comercial@trackmax.com.br` (com Reply-To do visitante e botão de WhatsApp)
e grava uma cópia em `leads/leads-AAAA-MM.csv`.

### Requisitos

- **PHP 8.0+ com `mail()` habilitado** (padrão em cPanel). Sem PHP a página
  ainda funciona: o formulário libera a tabela e oferece um link de e-mail
  para o visitante enviar os dados manualmente.
- A pasta `leads/` precisa ser gravável pelo PHP (o próprio script cria a
  pasta e o `.htaccess` de bloqueio na primeira execução).

### Configuração (topo de `enviar-lead.php`)

| Constante | Padrão | O que é |
|---|---|---|
| `LEAD_DESTINO` | `comercial@trackmax.com.br` | Quem recebe os leads |
| `LEAD_REMETENTE` | `no-reply@rastor.com.br` | Remetente (precisa ser do próprio domínio) |
| `LEAD_MAX_HORA` | `5` | Envios aceitos por IP por hora |
| `LEAD_MAX_DIA` | `20` | Envios aceitos por IP por dia |
| `LEAD_TEMPO_MIN` | `3` | Segundos mínimos de preenchimento (anti-bot) |

### Proteções já embutidas

- Honeypot invisível + tempo mínimo de preenchimento
- Rate limit por IP (só conta envios **válidos**, erro de digitação não gasta cota)
- Validação dupla (navegador + servidor): nome com sobrenome, e-mail com
  checagem de MX do domínio, bloqueio de e-mail descartável, WhatsApp com
  DDD válido e 9 dígitos
- Sanitização anti-header-injection nos campos que vão para o e-mail
- `leads/` bloqueada para acesso web (`leads/.htaccess`; `leads/.gitignore` impede
  que CSVs e contadores `.rate-*` entrem no git)

**Limite conhecido:** o IP do rate limit vem de `CF-Connecting-IP`, depois de
`X-Forwarded-For` e só então de `REMOTE_ADDR` (`enviar-lead.php`), sem conferir se
a requisição passou mesmo por um proxy. Quem forjar esses cabeçalhos escapa do
limite por IP; o honeypot e o tempo mínimo continuam valendo.

### Editar os valores da tabela

Tudo em `index.html`, na seção `<section id="precos">`. Cada linha da tabela
tem `data-min` e `data-max` — é o que a calculadora usa para destacar a faixa
do visitante. Se mudar um valor, mantenha esses atributos coerentes.

### Em VPS / nginx

Coloque o conteúdo em `/var/www/html/` (ou onde o nginx serve).
O `.htaccess` é específico de Apache; se for nginx, use as regras
equivalentes:

```nginx
# Compressao
gzip on;
gzip_types text/html text/css application/javascript image/svg+xml;

# Cache
location ~* \.(css|js|png|jpg|jpeg|svg|webp|ico)$ {
    expires 30d;
    add_header Cache-Control "public, immutable";
}

# Headers de seguranca
add_header X-Content-Type-Options "nosniff";
add_header X-Frame-Options "SAMEORIGIN";
add_header Referrer-Policy "strict-origin-when-cross-origin";

# Pagina 404 vai pro index (SPA-like)
error_page 404 /index.html;
```

### Em CDN estática (Netlify, Vercel, Cloudflare Pages, GitHub Pages)

1. Faça upload do diretório inteiro
2. A configuração do `.htaccess` é ignorada — o serviço aplica HTTPS
   e gzip por padrão
3. Configure o domínio personalizado no painel da CDN

## Editar conteúdo

Tudo está em **`index.html`** (HTML + CSS no `<style>` interno + JS no `<script>`
do fim da página, incluindo o gate de preços).

Pra alterar:
- **Texto principal**: procure os títulos de seção e edite
- **Cores**: variáveis CSS no topo do `<style>` (`--blue`, `--indigo`, etc)
- **Contato**: links `mailto:comercial@trackmax.com.br` e `mailto:suporte@trackmax.com.br`
- **Footer**: rodapé da seção `<footer>`

## Domínio

Publicado em `rastor.com.br` — é a URL de `sitemap.xml` e `robots.txt`. Se mudar,
atualize os dois.

## Suporte

Em caso de dúvidas, contato: **suporte@trackmax.com.br**

---

TMAX TELECOM · CNPJ 60.505.378/0001-79 · São Paulo — SP
Mais uma das Soluções da TrackMax Hub.
