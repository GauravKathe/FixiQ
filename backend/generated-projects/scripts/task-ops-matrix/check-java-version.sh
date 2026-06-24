#!/bin/bash
set -euo pipefail

if command -v java >/dev/null 2>&1; then
  result="$(java -version 2>&1 || true)"
  echo "$result"
  echo "SUCCESS: Version retrieved for java"
else
  echo "ERROR: java is not installed"
  exit 1
fi