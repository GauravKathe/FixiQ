#!/bin/bash
set -euo pipefail

if command -v python3 >/dev/null 2>&1; then
  result="$(python3 --version 2>&1 || true)"
  echo "$result"
  echo "SUCCESS: Version retrieved for python"
else
  echo "ERROR: python3 is not installed"
  exit 1
fi