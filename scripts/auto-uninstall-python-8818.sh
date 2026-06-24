#!/bin/bash
set -euo pipefail

# Title: Deterministic script for: uninstall python
# Compiled dynamically for target OS: darwin
# Package Managers available: brew, npm

# --- Step 1: Run deterministic shell script ---
echo "==> Executing: Run deterministic shell script"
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

echo "Removing python via Homebrew..."
if ! $BREW_CMD list --formula "python" >/dev/null 2>&1; then
  echo "Formula python is not installed."
else
  dependents="$($BREW_CMD uses --installed --formula "python" 2>/dev/null || true)"
  if [[ -n "$dependents" && "${UNIFIX_BREW_FORCE_UNINSTALL:-}" != "1" ]]; then
    echo "Homebrew blocked uninstall for python, usually because another formula depends on it." >&2
    printf '%s
' "$dependents" | sed 's/^/DEPENDENT: /' >&2
    echo "ERROR: brew uninstall blocked. Remove dependent packages first, or rerun with UNIFIX_BREW_FORCE_UNINSTALL=1 if you intentionally want to override dependencies." >&2
    exit 1
  fi
  if [[ "${UNIFIX_BREW_FORCE_UNINSTALL:-}" == "1" ]]; then
    echo "Force-removing python with --ignore-dependencies..." >&2
    $BREW_CMD uninstall --ignore-dependencies --formula "python"
  else
    $BREW_CMD uninstall --formula "python"
  fi
  echo "Removed Homebrew formula python."
fi

if $BREW_CMD list --versions "python" >/dev/null 2>&1; then
  echo "Failed to uninstall Homebrew package python."
  exit 1
else
  echo "Verified Homebrew package python is removed."
fi

echo "SUCCESS: python removal completed."

echo "==> Script completed successfully"
