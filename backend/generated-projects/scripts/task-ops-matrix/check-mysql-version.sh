#!/bin/bash
set -euo pipefail

if command -v mysql >/dev/null 2>&1; then
  result="$(mysql --version 2>&1 || true)"
  echo "$result"
  echo "SUCCESS: Version retrieved for mysql"
else
  echo "ERROR: mysql is not installed"
  exit 1
fi