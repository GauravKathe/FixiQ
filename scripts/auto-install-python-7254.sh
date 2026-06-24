$ErrorActionPreference = 'Stop'

# Title: Execution plan for: install python
# Compiled dynamically for target OS: win32
# Package Managers available: 

# --- Step 1: INSTALL_TOOL ---
Write-Output "==> Executing: INSTALL_TOOL"
# Installing python
# Installing python via Chocolatey
if (-not (Get-Command choco -ErrorAction SilentlyContinue)) {
  $env:Path += ";C:\ProgramData\chocolatey\bin"
}
if (-not (Get-Command choco -ErrorAction SilentlyContinue)) {
  Write-Host "Chocolatey is missing! Attempting to install Chocolatey..."
  Set-ExecutionPolicy Bypass -Scope Process -Force; [System.Net.ServicePointManager]::SecurityProtocol = [System.Net.ServicePointManager]::SecurityProtocol -bor 3072; iex ((New-Object System.Net.WebClient).DownloadString('https://community.chocolatey.org/install.ps1'))
  $env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User") + ";C:\ProgramData\chocolatey\bin"
  if (-not (Get-Command choco -ErrorAction SilentlyContinue)) {
    Write-Error "Failed to install Chocolatey. You MUST run UniFix as an Administrator on Windows to install system tools!"
    exit 1
  }
}
choco install python -y
if (-not $?) {
  Write-Error "ERROR: Command failed"
  exit 1
}
Write-Host "SUCCESS: python installed"

Write-Output "==> Script completed successfully"
