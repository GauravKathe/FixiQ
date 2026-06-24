#!/bin/bash
set -euo pipefail

mkdir -p "$HOME/mynodeapp"
cd "$HOME/mynodeapp"
if [[ ! -f package.json ]]; then
  npm init -y >/dev/null 2>&1
fi
if [[ -f package.json ]]; then
  echo "SUCCESS: Node project created at $HOME/mynodeapp"
else
  echo "ERROR: Failed to create Node project"
  exit 1
fi