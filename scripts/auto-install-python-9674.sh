$ErrorActionPreference = 'Stop'

# Title: Execution plan for: install python
# Compiled dynamically for target OS: win32
# Package Managers available: 

# --- Step 1: INSTALL_TOOL ---
Write-Output "==> Executing: INSTALL_TOOL"
# Installing python
# Installing python via Chocolatey
choco install python -y
if (-not $?) {
  Write-Error "ERROR: Command failed"
  exit 1
}
Write-Host "SUCCESS: python installed"

Write-Output "==> Script completed successfully"
