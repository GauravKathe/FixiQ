#!/bin/bash
set -euo pipefail

mkdir -p "$HOME"
printf '%s' 'world' > "$HOME/hello.txt"
if [[ -f "$HOME/hello.txt" ]]; then
  echo "SUCCESS: File created at $HOME/hello.txt"
else
  echo "ERROR: Failed to create file $HOME/hello.txt"
  exit 1
fi