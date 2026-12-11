#!/usr/bin/env bash
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
HOST="${SIXHOPS_PIPELINE_HOST:-thinkpad}"
WORK="${SIXHOPS_WORK:-dev/me/sixhops-data}"
mkdir -p "$REPO/app/public/data"
rsync -a --delete "$HOST:$WORK/out/" "$REPO/app/public/data/"
rsync -a --delete "$HOST:$WORK/repo/tests/fixtures/data/" "$REPO/tests/fixtures/data/"
du -sh "$REPO/app/public/data"
