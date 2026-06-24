$ErrorActionPreference = 'Stop'

# Title: Execution plan for: install go
# Compiled dynamically for target OS: win32
# Package Managers available: 

# --- Step 1: INSTALL_TOOL ---
Write-Output "==> Executing: INSTALL_TOOL"
# Installing go
# Installing go via Chocolatey
choco install go -y
if ($LASTEXITCODE -ne 0 -and $LASTEXITCODE -ne $null) {
  Write-Error "ERROR: Command failed"
  exit $LASTEXITCODE
}
Write-Host "SUCCESS: go installed"

Write-Output "==> Script completed successfully"
