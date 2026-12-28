#!/usr/bin/env bash
# Issues a Redis server certificate from pki_int/roles/redis into .secrets/tls/.
set -euo pipefail
cd "$(dirname "$0")/.."
export VAULT_ADDR="${VAULT_ADDR:-http://127.0.0.1:8200}"
TTL="${1:-72h}"
out=.secrets/tls
vault write -format=json pki_int/issue/redis \
  common_name=redis-tls alt_names="redis-tls.lab.example.test,localhost" ip_sans=127.0.0.1 \
  ttl="$TTL" > "$out/issue.json"
jq -r '.data.certificate, .data.issuing_ca' "$out/issue.json" > "$out/redis.crt"   # leaf + intermediate
jq -r .data.private_key "$out/issue.json" > "$out/redis.key"
cp "$out/root-ca.crt" "$out/ca-chain.crt"
chmod 644 "$out"/redis.key   # LAB ONLY: the Redis container runs as another user
rm -f "$out/issue.json"
openssl x509 -in "$out/redis.crt" -noout -subject -enddate -ext subjectAltName
