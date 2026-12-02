#!/usr/bin/env bash
# =====================================================================
# Bootstrap de uma VPS Ubuntu NOVA (22.04/24.04) para rodar o RASTOR.
# Instala Docker + plugin compose + certbot, configura firewall e
# prepara /opt/rastor. Idempotente: pode rodar mais de uma vez.
#
# Rodar como root na VPS:  bash bootstrap.sh
# =====================================================================
set -euo pipefail

[[ $EUID -eq 0 ]] || { echo "Rode como root (sudo)." >&2; exit 1; }

echo ">> Atualizando apt..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get upgrade -y

echo ">> Pacotes base..."
apt-get install -y ca-certificates curl gnupg git ufw

echo ">> Docker Engine + compose plugin..."
if ! command -v docker >/dev/null; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -y
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  systemctl enable --now docker
else
  echo "   Docker ja instalado: $(docker --version)"
fi

echo ">> Nginx do host + certbot (SSL Let's Encrypt)..."
apt-get install -y nginx certbot python3-certbot-nginx

echo ">> Firewall (ufw): SSH, HTTP, HTTPS..."
ufw allow OpenSSH   >/dev/null 2>&1 || ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

echo ">> Diretorio da stack..."
mkdir -p /opt/rastor
chmod 750 /opt/rastor

cat <<'TXT'

======================================================================
Bootstrap concluido. Proximos passos (ver RUNBOOK.md):

  1. Enviar o codigo para /opt/rastor
       git clone <repo> /opt/rastor        (ou scp do projeto)
  2. Gerar segredos (o dominio desta instalacao e argumento obrigatorio):
       cd /opt/rastor && ./deploy/vps/gen-secrets.sh https://painel.suaempresa.com.br
  3. Subir a stack + banco + seeds:
       ./deploy/vps/deploy.sh
  4. Vhost do nginx do host + SSL (troque pelo SEU dominio):
       D=painel.suaempresa.com.br
       sed "s/SEU_DOMINIO/$D/g" deploy/vps/nginx-painel.modelo.conf \
         > /etc/nginx/sites-available/$D
       ln -sf /etc/nginx/sites-available/$D /etc/nginx/sites-enabled/
       nginx -t && systemctl reload nginx
       certbot --nginx -d $D
======================================================================
TXT
