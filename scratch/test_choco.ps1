Write-Host "Attempting to install Chocolatey as non-admin..."
Set-ExecutionPolicy Bypass -Scope Process -Force
[System.Net.ServicePointManager]::SecurityProtocol = [System.Net.ServicePointManager]::SecurityProtocol -bor 3072
$env:ChocolateyInstall = "$env:LOCALAPPDATA\Chocolatey"
iex ((New-Object System.Net.WebClient).DownloadString('https://community.chocolatey.org/install.ps1'))
$env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User") + ";" + "$env:LOCALAPPDATA\Chocolatey\bin"
if (-not (Get-Command choco -ErrorAction SilentlyContinue)) {
  Write-Error "Failed to install Chocolatey."
  exit 1
}
Write-Host "SUCCESS: Chocolatey installed"
