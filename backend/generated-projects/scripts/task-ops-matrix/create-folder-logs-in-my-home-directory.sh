#!/bin/bash
set -euo pipefail

mkdir -p "$HOME/logs"
if [[ -d "$HOME/logs" ]]; then
  echo "SUCCESS: Directory created at $HOME/logs"
else
  echo "ERROR: Failed to create directory $HOME/logs"
  exit 1
fi