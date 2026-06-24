$ErrorActionPreference = 'Stop'

# Title: Execution plan for: Install python
# Compiled dynamically for target OS: win32
# Package Managers available: 

# --- Step 1: INSTALL_TOOL ---
Write-Output "==> Executing: INSTALL_TOOL"
# Installing python
# Installing python via Chocolatey
if (-not (Get-Command choco -ErrorAction SilentlyContinue)) {
  $env:Path += ";" + "$env:LOCALAPPDATA\Chocolatey\bin"
}
if (-not (Get-Command choco -ErrorAction SilentlyContinue)) {
  Write-Host "Chocolatey is missing! Attempting to install Chocolatey..."
  Set-ExecutionPolicy Bypass -Scope Process -Force; [System.Net.ServicePointManager]::SecurityProtocol = [System.Net.ServicePointManager]::SecurityProtocol -bor 3072; $env:ChocolateyInstall = "$env:LOCALAPPDATA\Chocolatey"; iex ((New-Object System.Net.WebClient).DownloadString('https://community.chocolatey.org/install.ps1'))
  $env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User") + ";" + "$env:LOCALAPPDATA\Chocolatey\bin"
  if (-not (Get-Command choco -ErrorAction SilentlyContinue)) {
    Write-Error "Failed to install Chocolatey. Please check your internet connection."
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
