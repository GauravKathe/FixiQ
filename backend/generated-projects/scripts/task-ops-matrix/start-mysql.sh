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

echo "Starting mysql via Homebrew services..."
  $BREW_CMD install "mysql"

if $BREW_CMD list --versions "mysql" >/dev/null 2>&1; then
  echo "Verified Homebrew package mysql is installed."
else
  echo "Failed to verify Homebrew package mysql."
  exit 1
fi

if $BREW_CMD services --help >/dev/null 2>&1; then
  echo "Starting mysql using brew services..."
  $BREW_CMD services start "mysql"
  echo "Verified service command for mysql was issued."
fi

echo "SUCCESS: mysql start command completed."