$ErrorActionPreference = 'Stop'

# Title: Deterministic script for: install java
# Compiled dynamically for target OS: win32
# Package Managers available: 

# --- Step 1: Run deterministic shell script ---
Write-Output "==> Executing: Run deterministic shell script"
#!/bin/bash
set -euo pipefail

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "UniFix: automated install helpers target macOS + Homebrew only."
  exit 1
fi

if ! command -v brew >/dev/null 2>&1; then
  [ -x "/opt/homebrew/bin/brew" ] && export PATH="/opt/homebrew/bin:$PATH"
  [ -x "/usr/local/bin/brew" ] && export PATH="/usr/local/bin:$PATH"
fi

if ! command -v brew >/dev/null 2>&1; then
  echo "Homebrew is required on macOS."
  echo "Install it from: https://brew.sh/"
  exit 1
fi

BREW_CMD="brew"
if [[ $EUID -eq 0 ]]; then
  REAL_USER="${SUDO_USER:-$(stat -f '%Su' /dev/console)}"
  BREW_CMD="sudo -H -u $REAL_USER brew"
fi

echo "Installing java via Homebrew..."
  $BREW_CMD install "openjdk"

if $BREW_CMD list --versions "openjdk" >/dev/null 2>&1; then
  echo "Verified Homebrew package openjdk is installed."
else
  echo "Failed to verify Homebrew package openjdk."
  exit 1
fi

echo "SUCCESS: java setup completed."

Write-Output "==> Script completed successfully"
