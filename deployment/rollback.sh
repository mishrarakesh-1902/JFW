#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
docker image inspect jfw-app:previous >/dev/null
JFW_RELEASE=previous docker compose up --no-build --no-deps -d --wait --wait-timeout 180 jobsforwomen
curl -fsS --max-time 15 https://jobsforwomen.info/api/v1/ready

