#!/usr/bin/env bash
# Puts OrbitDrop online on an Ubuntu or Debian server, with HTTPS.
#   sudo bash scripts/setup-server.sh files.example.com
# Safe to run again: it keeps your settings and files, and rebuilds the app.
set -euo pipefail
cd "$(dirname "$0")/.."
domain="${1:-}"
[[ "$domain" =~ ^[A-Za-z0-9.-]+$ ]] || { echo "Usage: sudo bash scripts/setup-server.sh files.example.com"; exit 1; }
[[ $EUID -eq 0 ]] || { echo "Run this with sudo."; exit 1; }

if ! docker compose version >/dev/null 2>&1; then
  echo "Installing Docker..."
  tmp=$(mktemp); curl -fsSL https://get.docker.com -o "$tmp"; sh "$tmp"; rm -f "$tmp"
fi
new=0
if [[ ! -f .env ]]; then
  new=1; umask 077; cp .env.example .env
  put() { sed -i "s|^$1=.*|$1=$2|" .env; }
  put APP_URL "https://$domain"; put DOMAIN "$domain"; put TRUST_PROXY 1
  put ORBIT_SETUP_CODE "$(openssl rand -hex 8)"; put ORBIT_MASTER_KEY "$(openssl rand -base64 32)"
elif ! grep -qx "DOMAIN=$domain" .env; then
  echo ".env is already set up for another address. Change APP_URL and DOMAIN there first."; exit 1
fi
echo "Building. The first time takes about 10 minutes..."
docker compose --profile https up -d --build
for _ in $(seq 60); do curl -fs http://localhost:3000/api/health | grep -q '"worker":true' && break; sleep 1; done
curl -fs http://localhost:3000/api/health | grep -q '"worker":true' || { echo "It did not start. See: docker compose logs"; exit 1; }
echo; echo "OrbitDrop is running at https://$domain"
if [[ $new = 1 ]]; then
  echo "Setup code, to create your account now:  $(grep ^ORBIT_SETUP_CODE= .env | cut -d= -f2-)"
  echo "Encryption key, keep a copy somewhere safe:  $(grep ^ORBIT_MASTER_KEY= .env | cut -d= -f2-)"
fi
