#!/usr/bin/env bash
# Run the whole site with one command:  bash start.sh
set -e
cd "$(dirname "$0")"

# Create the settings file the first time only. An existing .env is never touched.
if [ ! -f .env ]; then
  secret=$(openssl rand -hex 32)
  sed "s/^JWT_SECRET_KEY=.*/JWT_SECRET_KEY=$secret/" .env.example > .env
  echo "Created .env"
fi

echo "When it finishes starting, open: http://localhost:3100"

# This computer's address on the Wi-Fi, so a phone on the same network can open the site.
# The camera on a phone only works over https, which is port 3543.
addr=$(ip route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p' | head -n 1)
if [ -n "$addr" ]; then
  export LAN_IP="${LAN_IP:-$addr}"
  echo "On your phone (same Wi-Fi), open: https://$addr:3543"
fi
docker compose -f docker-compose.yml -f docker-compose.prebuilt.yml up --build
