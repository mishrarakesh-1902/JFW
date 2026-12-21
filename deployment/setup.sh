#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
if [[ -e .env || -e .env.production ]]; then
  echo 'Existing configuration detected. Preserve both files and edit them in place.' >&2
  exit 1
fi
docker compose version
read -rp 'Existing Traefik network name: ' network
[[ $network =~ ^[a-zA-Z0-9][a-zA-Z0-9_.-]*$ ]]
docker network inspect "$network" >/dev/null
read -rsp 'Mumbai SES SMTP username: ' login; echo
read -rsp 'Mumbai SES SMTP password: ' password; echo
[[ $login =~ ^[A-Za-z0-9+/=._-]+$ && $password =~ ^[A-Za-z0-9+/=]+$ ]] || { echo 'Check SES credentials.'; exit 1; }
secrets=$(openssl rand -hex 160)
[[ ${#secrets} == 320 ]]
set -C
cat >.env <<EOF
TRAEFIK_NETWORK=$network
MONGO_ROOT_PASSWORD=${secrets:0:64}
MONGO_APP_PASSWORD=${secrets:64:64}
MONGO_REPLICA_KEY=${secrets:128:64}
EOF
while IFS= read -r line || [[ -n $line ]]; do
  case "$line" in
    AUTH_SECRET=) line="AUTH_SECRET=${secrets:192:64}" ;;
    OTP_HMAC_SECRET=) line="OTP_HMAC_SECRET=${secrets:256:64}" ;;
    SMTP_USER=) line="SMTP_USER=$login" ;;
    SMTP_PASS=) line="SMTP_PASS=$password" ;;
  esac
  printf '%s\n' "$line"
done <production.env.example >.env.production
echo 'Configuration saved. Back up both hidden files securely.'

