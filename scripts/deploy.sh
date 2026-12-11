#!/usr/bin/env bash
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO"
test -f app/public/data/schedule.json || { echo "Run scripts/sync-data.sh first"; exit 1; }
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm exec wrangler d1 migrations apply sixhops --remote
pnpm exec wrangler deploy
