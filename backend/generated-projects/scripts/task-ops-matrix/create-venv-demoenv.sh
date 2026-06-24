#!/bin/bash
set -euo pipefail

python3 -m venv "$HOME/demoenv"
if [[ -d "$HOME/demoenv/bin" ]]; then
  echo "SUCCESS: Python virtual environment created at $HOME/demoenv"
else
  echo "ERROR: Failed to create Python virtual environment"
  exit 1
fi