#!/bin/bash
set -euo pipefail

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "UniFix: automated MongoDB install targets macOS + Homebrew only."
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

  echo "Tapping MongoDB Homebrew repo..."
  $BREW_CMD tap mongodb/brew

  # Pick the newest available community formula
  formula=""
  for f in mongodb-community@8.0 mongodb-community@7.0 mongodb-community@6.0 mongodb-community; do
    if $BREW_CMD info "$f" >/dev/null 2>&1; then
      formula="$f"
      break
    fi
  done

  if [[ -z "$formula" ]]; then
    echo "Could not find a MongoDB Community formula via Homebrew."
    echo "Try: brew search mongodb-community"
    exit 1
  fi

  echo "Installing $formula..."
  $BREW_CMD install "$formula"

  if $BREW_CMD list --versions "$formula" >/dev/null 2>&1; then
    echo "Verified Homebrew package $formula is installed."
  else
    echo "Failed to verify Homebrew package $formula."
    exit 1
  fi

  if command -v brew >/dev/null 2>&1 && $BREW_CMD services --help >/dev/null 2>&1; then
    echo "Starting MongoDB with brew services..."
    $BREW_CMD services start "$formula" || true
  fi

  echo "SUCCESS: MongoDB install complete."
  echo "Verify with one of:"
  echo "  - mongosh --eval 'db.runCommand({ ping: 1 })'"
  echo "  - ps aux | grep -i mongod"
  exit 0