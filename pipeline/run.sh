#!/usr/bin/env bash
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
WORK="${SIXHOPS_WORK:-$HOME/dev/me/sixhops-data}"
MONTH="${SIXHOPS_PAGEVIEWS_MONTH:-$(date -u -d "$(date -u +%Y-%m-01) -1 month" +%Y-%m)}"
LAUNCH="${SIXHOPS_LAUNCH:-$(date -u -d tomorrow +%Y-%m-%d)}"
MIN_VIEWS="${SIXHOPS_MIN_VIEWS:-1000}"
DAYS="${SIXHOPS_DAYS:-365}"
UA="SixHopsBuild/0.1 (https://sixhops.xyz)"
DUMPS="https://dumps.wikimedia.org/enwiki/latest"
PV_FILE="pageviews-${MONTH/-/}-user.bz2"
PV_URL="https://dumps.wikimedia.org/other/pageview_complete/monthly/${MONTH%%-*}/${MONTH}/${PV_FILE}"
BIN="$REPO/pipeline/graph/target/release/sixhops-pipeline"

mkdir -p "$WORK/dumps" "$WORK/graph" "$WORK/out"
cd "$WORK/dumps"
for table in page redirect linktarget pagelinks; do
  curl -sS -C - -A "$UA" -o "enwiki-latest-$table.sql.gz" "$DUMPS/enwiki-latest-$table.sql.gz"
done
curl -sS -C - -A "$UA" -o "$PV_FILE" "$PV_URL"
curl -sS -C - -A "$UA" -o enwiki-latest-pages-articles.xml.bz2 "$DUMPS/enwiki-latest-pages-articles.xml.bz2"

(cd "$REPO/pipeline/graph" && cargo build --release)
node "$REPO/pipeline/scripts/fetch_vital.ts"

"$BIN" graph --dumps "$WORK/dumps" --out "$WORK/graph"
"$BIN" lead --articles "$WORK/dumps/enwiki-latest-pages-articles.xml.bz2" --graph "$WORK/graph"
"$BIN" views --pageviews "$WORK/dumps/$PV_FILE" --graph "$WORK/graph"
rm -rf "$WORK/out/shards"
"$BIN" build --graph "$WORK/graph" --config "$REPO/pipeline/config" --out "$WORK/out" \
  --min-views "$MIN_VIEWS" --days "$DAYS" --launch "$LAUNCH"
node "$REPO/pipeline/scripts/build_slice.ts" --data "$WORK/out" --debug "$WORK/graph/pairs_debug.json" \
  --out "$REPO/tests/fixtures/data"
cat "$WORK/graph/build_stats.json"
