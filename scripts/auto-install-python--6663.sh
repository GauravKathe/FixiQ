#!/bin/bash
set -euo pipefail

# Title: Execution plan for: install python

# Compiled dynamically for target OS: darwin
# Package Managers available: brew, npm

# --- Step 1: INSTALL_TOOL ---
echo "==> Executing: INSTALL_TOOL"
# Installing python
# Installing python via Homebrew
if ! command -v brew >/dev/null 2>&1; then
  echo "ERROR: brew is not installed or not on PATH" >&2
  exit 1
fi
if eval 'brew install python'; then
  echo "SUCCESS: python installed"
else
  status=$?
  echo "ERROR: Command failed" >&2
  exit $status
fi

echo "==> Script completed successfully"
