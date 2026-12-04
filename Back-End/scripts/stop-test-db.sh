#!/usr/bin/env bash
# Stop the test services. Data lives in tmpfs, so it is gone either way; --clean also removes
# volumes and orphans left by older versions of the compose file.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ "${1:-}" = "--clean" ]; then
	docker compose -f docker-compose.test.yml down -v --remove-orphans
else
	docker compose -f docker-compose.test.yml down
fi
