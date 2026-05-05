#!/usr/bin/env bash
# SSH tunnel for local dev against mediaos.
# Forwards Postgres (9801) and Redis (6379) from the server to localhost.
# Run in a separate terminal and leave open while developing.

set -euo pipefail

SERVER="${MEDIAOS_HOST:-root@91.99.102.124}"

echo "Tunneling marketing Postgres (:2420) + Redis (:6379) from ${SERVER} ..."
echo "Ctrl-C to close."

exec ssh -N \
  -L 2420:127.0.0.1:2420 \
  -L 6379:127.0.0.1:6379 \
  -i "${HOME}/.ssh/id_ed25519" \
  "${SERVER}"
