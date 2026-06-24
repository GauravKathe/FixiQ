#!/bin/bash
set -euo pipefail

if command -v node >/dev/null 2>&1; then
  result="$(node --version 2>&1 || true)"
  echo "$result"
  echo "SUCCESS: Version retrieved for node"
else
  echo "ERROR: node is not installed"
  exit 1
fi