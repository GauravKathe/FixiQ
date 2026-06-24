#!/bin/bash
set -euo pipefail

mkdir -p "$HOME"
printf '%s' 'test-note' > "$HOME/notes.md"
if [[ -f "$HOME/notes.md" ]]; then
  echo "SUCCESS: File created at $HOME/notes.md"
else
  echo "ERROR: Failed to create file $HOME/notes.md"
  exit 1
fi