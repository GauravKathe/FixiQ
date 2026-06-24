#!/bin/bash
set -euo pipefail

# Title: Deterministic script for: install python version 3.9
# Compiled dynamically for target OS: darwin
# Package Managers available: brew, npm

# --- Step 1: Run deterministic shell script ---
echo "==> Executing: Run deterministic shell script"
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

echo "Installing python via Homebrew..."
  $BREW_CMD install "python"

if $BREW_CMD list --versions "python" >/dev/null 2>&1; then
  echo "Verified Homebrew package python is installed."
else
  echo "Failed to verify Homebrew package python."
  exit 1
fi

echo "SUCCESS: python setup completed."

echo "==> Script completed successfully"
