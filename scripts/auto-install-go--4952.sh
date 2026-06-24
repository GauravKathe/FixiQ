$ErrorActionPreference = 'Stop'

# Title: Execution plan for: install go 
# Compiled dynamically for target OS: win32
# Package Managers available: 

# --- Step 1: INSTALL_TOOL ---
Write-Output "==> Executing: INSTALL_TOOL"
# Installing go
# Installing go via Chocolatey
if eval 'choco install go -y'; then
  echo "SUCCESS: go installed"
else
  status=$?
  echo "ERROR: Command failed" >&2
  exit $status
fi

Write-Output "==> Script completed successfully"
