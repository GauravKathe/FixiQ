#!/bin/bash
set -euo pipefail

mkdir -p "$HOME/demo-folder"
if [[ -d "$HOME/demo-folder" ]]; then
  echo "SUCCESS: Directory created at $HOME/demo-folder"
else
  echo "ERROR: Failed to create directory $HOME/demo-folder"
  exit 1
fi