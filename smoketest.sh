#!/bin/sh
# Rebuilds and restarts the container, then checks that it answers.
set -eu

HEALTH_URL="http://localhost:3000/health"
MAX_ATTEMPTS=30

docker-compose down
docker-compose build --no-cache --pull
docker-compose up -d

attempt=1
until curl --fail --silent --show-error --max-time 5 "$HEALTH_URL" > /dev/null; do
  if [ "$attempt" -ge "$MAX_ATTEMPTS" ]; then
    echo "Smoke test failed"
    docker-compose logs --tail 50 || true
    docker-compose down
    exit 1
  fi
  attempt=$((attempt + 1))
  sleep 2
done

echo "Smoke test passed"

# Remove dangling images left behind by the rebuild.
docker image prune -f
