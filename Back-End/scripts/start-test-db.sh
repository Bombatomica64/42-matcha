#!/usr/bin/env bash
# Start the throw-away test services (Postgres + PostGIS, Redis, Mailpit) and wait until healthy.
# Ports: TEST_DB_PORT (5433), TEST_REDIS_PORT (6380), TEST_SMTP_PORT (1025), TEST_MAILPIT_PORT (8025).
# If you change them, also export DATABASE_URL / REDIS_URL for `npm test` (see tests/setup.ts).
set -euo pipefail
cd "$(dirname "$0")/.."

docker compose -f docker-compose.test.yml up -d --build --wait

echo "Test services are ready:"
echo "  Postgres: postgres://matcha:matcha@localhost:${TEST_DB_PORT:-5433}/matcha_test"
echo "  Redis:    redis://localhost:${TEST_REDIS_PORT:-6380}"
echo "  Mailpit:  smtp localhost:${TEST_SMTP_PORT:-1025}, http://localhost:${TEST_MAILPIT_PORT:-8025}"
