#!/usr/bin/env bash
# Invalidates one product, then sends N concurrent requests for it and prints the stats.
# Usage: LOCK=off N=50 scripts/stampede.sh 42
set -euo pipefail
URL="${URL:-http://127.0.0.1:3000}"; ID="${1:-42}"; N="${N:-50}"; LOCK="${LOCK:-on}"
curl -fsS -X POST "$URL/stats/reset" >/dev/null
curl -fsS -X POST "$URL/products/$ID/invalidate" >/dev/null
seq "$N" | xargs -P "$N" -I{} curl -fsS -o /dev/null "$URL/products/$ID?lock=$LOCK"
curl -fsS "$URL/stats"; echo
