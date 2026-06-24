#!/bin/bash
set -euo pipefail

mkdir -p "$HOME/mygoservice"
cd "$HOME/mygoservice"
if [[ ! -f go.mod ]]; then
  go mod init "$(basename "$PWD")" >/dev/null 2>&1
fi
mkdir -p cmd internal pkg
if [[ -f go.mod ]]; then
  echo "SUCCESS: Go project created at $HOME/mygoservice"
else
  echo "ERROR: Failed to create Go project"
  exit 1
fi