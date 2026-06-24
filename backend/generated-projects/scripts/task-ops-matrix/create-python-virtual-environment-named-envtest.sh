#!/bin/bash
set -euo pipefail

python3 -m venv "$HOME/envtest"
if [[ -d "$HOME/envtest/bin" ]]; then
  echo "SUCCESS: Python virtual environment created at $HOME/envtest"
else
  echo "ERROR: Failed to create Python virtual environment"
  exit 1
fi