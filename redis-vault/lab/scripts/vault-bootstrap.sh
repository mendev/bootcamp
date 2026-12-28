#!/usr/bin/env bash
# Configures the lab Vault: KV v2, Transit, policies, userpass users, AppRole for the app,
# and the app's Redis password. Safe to re-run. Uses the root token from .secrets/init.json.
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a
export VAULT_ADDR="${VAULT_ADDR:-http://127.0.0.1:8200}"
export VAULT_TOKEN="${VAULT_TOKEN:-$(jq -r .root_token .secrets/init.json)}"

mounted() { vault secrets list -format=json | jq -e --arg p "$1/" 'has($p)' >/dev/null; }
authed()  { vault auth list -format=json | jq -e --arg p "$1/" 'has($p)' >/dev/null; }

mounted secret  || vault secrets enable -path=secret kv-v2
mounted transit || vault secrets enable transit
vault read transit/keys/shop-pii >/dev/null 2>&1 || vault write -f transit/keys/shop-pii

for p in admin shop-app dev; do vault policy write "$p" "policies/$p.hcl" >/dev/null; done

authed userpass || vault auth enable userpass
vault write auth/userpass/users/ops password="$VAULT_OPS_PASSWORD" token_policies=admin token_ttl=8h >/dev/null
vault write auth/userpass/users/dev password="$VAULT_DEV_PASSWORD" token_policies=dev token_ttl=8h >/dev/null

authed approle || vault auth enable approle
vault write auth/approle/role/shop-app \
  token_policies=shop-app token_ttl=1h token_max_ttl=4h \
  secret_id_ttl=24h secret_id_num_uses=0 >/dev/null

mkdir -p .secrets/approle && chmod 755 .secrets/approle    # LAB ONLY permissions
vault read -field=role_id auth/approle/role/shop-app/role-id > .secrets/approle/role-id
vault write -f -field=secret_id auth/approle/role/shop-app/secret-id > .secrets/approle/secret-id
chmod 644 .secrets/approle/*                                  # containers run as other users

vault kv put secret/shop/redis username=shop password="$REDIS_APP_PASSWORD" >/dev/null
echo "bootstrap done. Log in as an admin with: vault login -method=userpass username=ops"
