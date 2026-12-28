#!/usr/bin/env bash
# Initializes (once) and unseals the single lab Vault, then enables the file audit device.
# LAB ONLY: all unseal key shares end up in one file, which defeats Shamir's purpose.
set -euo pipefail
cd "$(dirname "$0")/.."
export VAULT_ADDR="${VAULT_ADDR:-http://127.0.0.1:8200}"
mkdir -p .secrets && chmod 700 .secrets

status() { vault status -format=json 2>/dev/null || true; }   # exit code 2 = sealed

until [ -n "$(status)" ]; do echo "waiting for Vault..."; sleep 1; done

if [ "$(status | jq -r .initialized)" = "false" ]; then
  vault operator init -key-shares=3 -key-threshold=2 -format=json > .secrets/init.json
  chmod 600 .secrets/init.json
  echo "initialized: keys and root token in .secrets/init.json"
fi

if [ "$(status | jq -r .sealed)" = "true" ]; then
  for i in 0 1; do
    vault operator unseal "$(jq -r ".unseal_keys_b64[$i]" .secrets/init.json)" >/dev/null
  done
  echo "unsealed"
fi

export VAULT_TOKEN="$(jq -r .root_token .secrets/init.json)"
if ! vault audit list 2>/dev/null | grep -q '^file/'; then
  vault audit enable file file_path=/vault/logs/audit.log
fi
vault status | grep -E 'Sealed|HA Mode|Version'
