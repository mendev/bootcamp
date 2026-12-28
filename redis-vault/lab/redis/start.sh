#!/bin/sh
# Writes the ACL file from environment variables, then starts Redis with $REDIS_CONF.
# Passwords are stored as SHA-256 hashes (#<hash>), never in plain text.
set -eu
: "${REDIS_OPS_PASSWORD:?missing}"
: "${REDIS_APP_PASSWORD:?missing}"
hash() { printf %s "$1" | sha256sum | cut -d' ' -f1; }
cat > /data/users.acl <<ACL
user default off
user ops on #$(hash "$REDIS_OPS_PASSWORD") ~* &* +@all
user shop on #$(hash "$REDIS_APP_PASSWORD") ~shop:* &shop:* +@all -@dangerous
ACL
# REDIS_EXTRA_ARGS: temporary overrides, e.g. "--appendonly no" for an RDB restore
# shellcheck disable=SC2086
exec redis-server "${REDIS_CONF:-/opt/lab/redis.conf}" ${REDIS_EXTRA_ARGS:-}
