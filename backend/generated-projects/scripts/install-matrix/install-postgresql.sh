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

echo "Installing postgresql via Homebrew..."
  $BREW_CMD install "postgresql@16"

if $BREW_CMD list --versions "postgresql@16" >/dev/null 2>&1; then
  echo "Verified Homebrew package postgresql@16 is installed."
else
  echo "Failed to verify Homebrew package postgresql@16."
  exit 1
fi

if $BREW_CMD services --help >/dev/null 2>&1; then
  echo "Starting postgresql@16 using brew services..."
  $BREW_CMD services start "postgresql@16"
  if $BREW_CMD services list | grep -q "^postgresql@16[[:space:]]"; then
    echo "Service postgresql@16 is registered with brew services."
  else
    echo "Failed to verify service postgresql@16."
    exit 1
  fi
fi

echo "SUCCESS: postgresql setup completed."