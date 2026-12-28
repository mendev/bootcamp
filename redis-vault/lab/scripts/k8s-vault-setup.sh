#!/usr/bin/env bash
# Configures the in-cluster dev Vault for the k3d part. Run with a port-forward open:
#   kubectl -n vault port-forward svc/vault 18200:8200
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a
export VAULT_ADDR="${VAULT_ADDR:-http://127.0.0.1:18200}"
export VAULT_TOKEN="${VAULT_TOKEN:-lab-only-root}"
authed()  { vault auth list -format=json | jq -e --arg p "$1/" 'has($p)' >/dev/null; }
mounted() { vault secrets list -format=json | jq -e --arg p "$1/" 'has($p)' >/dev/null; }

# Dev mode already mounts KV v2 at secret/.
mounted transit || vault secrets enable transit
vault read transit/keys/shop-pii >/dev/null 2>&1 || vault write -f transit/keys/shop-pii

vault policy write shop-app policies/shop-app.hcl >/dev/null
vault policy write redis-server k8s/redis-server-policy.hcl >/dev/null

authed kubernetes || vault auth enable kubernetes
# Vault runs in the cluster, so it verifies tokens with its own service account.
vault write auth/kubernetes/config kubernetes_host="https://kubernetes.default.svc:443" >/dev/null

vault write auth/kubernetes/role/shop \
  bound_service_account_names=shop bound_service_account_namespaces=shop \
  audience=vault token_policies=shop-app token_ttl=1h >/dev/null
vault write auth/kubernetes/role/redis \
  bound_service_account_names=redis bound_service_account_namespaces=shop \
  audience=vault token_policies=redis-server token_ttl=1h >/dev/null

vault kv put secret/shop/redis username=shop password="$REDIS_APP_PASSWORD" >/dev/null
vault kv put secret/shop/redis-admin ops_password="$REDIS_OPS_PASSWORD" >/dev/null
echo "in-cluster Vault configured"
