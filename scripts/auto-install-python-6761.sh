$ErrorActionPreference = 'Stop'

# Title: Execution plan for: install python
# Compiled dynamically for target OS: win32
# Package Managers available: 

# --- Step 1: INSTALL_TOOL ---
Write-Output "==> Executing: INSTALL_TOOL"
# Installing python
# Installing python via Chocolatey
if eval 'choco install python -y'; then
  echo "SUCCESS: python installed"
else
  status=$?
  echo "ERROR: Command failed" >&2
  exit $status
fi

Write-Output "==> Script completed successfully"
