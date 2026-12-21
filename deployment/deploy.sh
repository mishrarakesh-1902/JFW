#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
docker compose config -q
dir=/srv/jobsforwomen/resumes
if [[ ! -d $dir ]]; then
  sudo install -d -o 1000 -g 1000 -m 0700 "$dir"
fi
current=$(docker compose ps -q jobsforwomen)
if [[ -n "$current" && $(docker inspect -f '{{.State.Health.Status}}' "$current") == healthy ]]; then
  docker image tag "$(docker inspect -f '{{.Image}}' "$current")" jfw-app:previous
fi
docker compose build jobsforwomen
docker compose up -d --wait --wait-timeout 600
docker compose ps
docker compose exec -T jobsforwomen node -e '
const mongoose = require("mongoose");
(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  await mongoose.connection.transaction(async session => {
    await mongoose.connection.collection("users").findOne({}, {session, projection:{_id:1}})
  });
  console.log("Database transaction passed");
})().catch(() => {console.error("Database verification failed"); process.exitCode=1}).finally(()=>mongoose.disconnect())'
curl -fsS --retry 5 --retry-all-errors --max-time 15 https://jobsforwomen.info/api/v1/ready
echo

