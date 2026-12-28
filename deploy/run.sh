#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

if [[ ! -f .env ]]; then
  echo "Missing .env file in $SCRIPT_DIR (copy .env.example to .env first)" >&2
  exit 1
fi

mkdir -p "$SCRIPT_DIR/data"

docker pull vlad2000andrei/trip-planner:latest
docker rm -f trip-planner >/dev/null 2>&1 || true

docker run -d \
  --name trip-planner \
  --label "wud.watch=true" \
  --label "wud.watch.digest=true" \
  --network host \
  --restart always \
  --env-file .env \
  -v "$SCRIPT_DIR/data:/data" \
  vlad2000andrei/trip-planner:latest

sudo tailscale serve -bg --https=18083 localhost:19094
