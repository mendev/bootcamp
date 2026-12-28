#!/bin/sh
# Creates the cluster once: 3 primaries + 3 replicas. Safe to re-run.
set -eu
PW=lab-only-cluster-pw
NODES="10.250.1.11:6379 10.250.1.12:6379 10.250.1.13:6379 10.250.1.14:6379 10.250.1.15:6379 10.250.1.16:6379"
for n in $NODES; do
  until redis-cli -h "${n%:*}" -a "$PW" --no-auth-warning ping >/dev/null 2>&1; do sleep 1; done
done
if redis-cli -h 10.250.1.11 -a "$PW" --no-auth-warning cluster info | grep -q 'cluster_state:ok'; then
  echo "cluster already created"; exit 0
fi
# shellcheck disable=SC2086
redis-cli -a "$PW" --no-auth-warning --cluster create $NODES --cluster-replicas 1 --cluster-yes
