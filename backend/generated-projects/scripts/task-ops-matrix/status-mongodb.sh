#!/bin/bash
set -euo pipefail

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "UniFix: service status helpers target macOS + Homebrew only."
  exit 1
fi

if ! command -v brew >/dev/null 2>&1; then
  [ -x "/opt/homebrew/bin/brew" ] && export PATH="/opt/homebrew/bin:$PATH"
  [ -x "/usr/local/bin/brew" ] && export PATH="/usr/local/bin:$PATH"
fi

if ! command -v brew >/dev/null 2>&1; then
  echo "Homebrew is required on macOS."
  exit 1
fi

if brew services list | grep -q "^mongodb-community[[:space:]]"; then
  brew services list | grep "^mongodb-community[[:space:]]"
  echo "SUCCESS: Service status retrieved for mongodb-community"
else
  echo "ERROR: Service mongodb-community is not registered with brew services"
  exit 1
fi