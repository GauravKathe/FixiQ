#!/bin/bash
set -euo pipefail

if command -v redis-server >/dev/null 2>&1; then
  result="$(redis-server --version 2>&1 || true)"
  echo "$result"
  echo "SUCCESS: Version retrieved for redis"
else
  echo "ERROR: redis-server is not installed"
  exit 1
fi