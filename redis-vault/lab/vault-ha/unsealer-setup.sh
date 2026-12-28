#!/bin/sh
# Prepares the transit key that the HA cluster uses to auto-unseal.
set -eu
until vault status >/dev/null 2>&1; do sleep 1; done
vault secrets list | grep -q '^transit/' || vault secrets enable transit
vault read transit/keys/autounseal >/dev/null 2>&1 || vault write -f transit/keys/autounseal
echo "transit key ready"
