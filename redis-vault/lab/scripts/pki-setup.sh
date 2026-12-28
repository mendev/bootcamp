#!/usr/bin/env bash
# Builds a two-tier lab CA in Vault: root (pki/) signs intermediate (pki_int/),
# and the role "redis" issues short-lived server certificates. Safe to re-run.
set -euo pipefail
cd "$(dirname "$0")/.."
export VAULT_ADDR="${VAULT_ADDR:-http://127.0.0.1:8200}"
mkdir -p .secrets/tls && chmod 755 .secrets/tls
mounted() { vault secrets list -format=json | jq -e --arg p "$1/" 'has($p)' >/dev/null; }

if ! mounted pki; then
  vault secrets enable pki
  vault secrets tune -max-lease-ttl=87600h pki
  vault write -field=certificate pki/root/generate/internal \
    common_name="Lab Root CA" issuer_name=lab-root ttl=87600h > .secrets/tls/root-ca.crt
fi

if ! mounted pki_int; then
  vault secrets enable -path=pki_int pki
  vault secrets tune -max-lease-ttl=43800h pki_int
  vault write -format=json pki_int/intermediate/generate/internal \
    common_name="Lab Intermediate CA" | jq -r .data.csr > .secrets/tls/int.csr
  vault write -format=json pki/root/sign-intermediate issuer_ref=lab-root \
    csr=@.secrets/tls/int.csr format=pem_bundle ttl=43800h | jq -r .data.certificate > .secrets/tls/int.crt
  vault write pki_int/intermediate/set-signed certificate=@.secrets/tls/int.crt
fi

vault write pki_int/roles/redis \
  allowed_domains="lab.example.test,redis-tls" allow_bare_domains=true allow_subdomains=true \
  allow_localhost=true key_type=ec key_bits=256 max_ttl=720h ttl=72h >/dev/null
echo "PKI ready: issue certificates with scripts/pki-issue.sh"
