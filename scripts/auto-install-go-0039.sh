#!/bin/bash
set -euo pipefail

# Title: Execution plan for: install go
# Compiled dynamically for target OS: darwin
# Package Managers available: brew, npm

# --- Step 1: INSTALL_TOOL ---
echo "==> Executing: INSTALL_TOOL"
# Installing go
# Installing go via Homebrew
if ! command -v brew >/dev/null 2>&1; then
  echo "ERROR: brew is not installed or not on PATH" >&2
  exit 1
fi
if eval 'brew install go'; then
  echo "SUCCESS: go installed"
else
  status=$?
  echo "ERROR: Command failed" >&2
  exit $status
fi

echo "==> Script completed successfully"
