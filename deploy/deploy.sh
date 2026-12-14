#!/usr/bin/env bash
# Deploys the store to the shared EC2 server that also runs VaartaBot and other live sites.
# It only adds its own folder, PM2 process and nginx site, and never changes the others.
# Re-running it updates the site and never overwrites the server's .env or saved orders.
# Usage: deploy/deploy.sh
set -euo pipefail

HOST="${HOST:-ubuntu@3.111.20.166}"
KEY="${KEY:-/Volumes/MILARCHTECH/vaartabot/vaartabot.pem}"
DOMAIN="${DOMAIN:-sweetdesire.3.111.20.166.sslip.io}"
RSH="ssh -i $KEY -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=15"
cd "$(dirname "$0")/.."

rsync -az --delete -e "$RSH" \
  --exclude node_modules --exclude .env --exclude 'data/orders.json' --exclude 'data/events.jsonl' --exclude .DS_Store --exclude tools --exclude ADMIN-LOGIN.txt --exclude 'data/*.tmp' \
  ./ "$HOST:/home/ubuntu/sweetdesire/"

$RSH "$HOST" "DOMAIN='$DOMAIN' bash -s" <<'REMOTE'
set -euo pipefail
cd /home/ubuntu/sweetdesire
npm ci --omit=dev --silent
[ -f .env ] || printf 'NODE_ENV=production\nPORT=3010\nHOST=127.0.0.1\n' > .env
chmod 600 .env
pm2 describe sweetdesire >/dev/null 2>&1 && pm2 restart sweetdesire --update-env >/dev/null || pm2 start server.js --name sweetdesire >/dev/null
pm2 save >/dev/null

if [ ! -f /etc/nginx/sites-available/sweetdesire ]; then
  sed "s/__DOMAIN__/$DOMAIN/" deploy/nginx.conf | sudo tee /etc/nginx/sites-available/sweetdesire >/dev/null
  sudo ln -s /etc/nginx/sites-available/sweetdesire /etc/nginx/sites-enabled/sweetdesire
fi
if ! sudo nginx -t 2>/dev/null; then
  sudo rm -f /etc/nginx/sites-enabled/sweetdesire
  echo "nginx config failed, site removed" >&2
  exit 1
fi
sudo systemctl reload nginx
REMOTE
echo "Deployed to http://$DOMAIN/"
