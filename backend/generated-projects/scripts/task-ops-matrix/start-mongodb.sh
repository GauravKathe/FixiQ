#!/bin/bash
set -euo pipefail

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "UniFix: automated shell helpers target macOS + Homebrew only."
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

echo "Starting mongodb via Homebrew services..."
  $BREW_CMD tap "mongodb/brew"
  $BREW_CMD install "mongodb-community"

if $BREW_CMD list --versions "mongodb-community" >/dev/null 2>&1; then
  echo "Verified Homebrew package mongodb-community is installed."
else
  echo "Failed to verify Homebrew package mongodb-community."
  exit 1
fi

if $BREW_CMD services --help >/dev/null 2>&1; then
  echo "Starting mongodb-community using brew services..."
  $BREW_CMD services start "mongodb-community"
  echo "Verified service command for mongodb-community was issued."
fi

echo "SUCCESS: mongodb start command completed."