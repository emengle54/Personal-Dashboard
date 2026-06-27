# Rebuilds the standalone Master Agent Dashboard exe and installs it to a stable
# location, then refreshes the Desktop/Start Menu shortcuts.
#
# Usage (from the master-agent-dashboard folder):
#   powershell -ExecutionPolicy Bypass -File scripts/build-desktop.ps1
$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $projectRoot

# Build into a local temp target dir (avoids OneDrive file-lock errors in target/).
$env:CARGO_TARGET_DIR = Join-Path $env:TEMP "master-agent-dashboard-tauri-target"

Write-Host "Building standalone desktop app (this takes a few minutes)..." -ForegroundColor Cyan
npx tauri build --no-bundle
if ($LASTEXITCODE -ne 0) { throw "tauri build failed with exit code $LASTEXITCODE" }

$builtExe = Join-Path $env:CARGO_TARGET_DIR "release\master-agent-dashboard.exe"
if (-not (Test-Path $builtExe)) { throw "Built exe not found at $builtExe" }

# NOTE: %LOCALAPPDATA% is MSIX-virtualized when this build runs from inside the
# Claude desktop app, so writes there land in Claude's private package cache
# (…\AppData\Local\Packages\Claude_*\LocalCache\Local\…) instead of the real
# folder the user's shortcut reads. Install to a profile-root folder, which is
# NOT a virtualized known-folder, so the exe is reachable everywhere.
$appDir = Join-Path $env:USERPROFILE "Apps\MasterAgentDashboard"
New-Item -ItemType Directory -Force -Path $appDir | Out-Null

# A running instance locks the exe; close it before swapping in the new build.
Get-Process -Name MasterAgentDashboard, master-agent-dashboard -ErrorAction SilentlyContinue | ForEach-Object {
  Write-Host "Closing running app (PID $($_.Id)) so it can be updated..." -ForegroundColor Yellow
  $_ | Stop-Process -Force
}
Start-Sleep -Milliseconds 800

Copy-Item $builtExe (Join-Path $appDir "MasterAgentDashboard.exe") -Force
Write-Host "Installed to $appDir\MasterAgentDashboard.exe" -ForegroundColor Green

& (Join-Path $PSScriptRoot "make-shortcuts.ps1")
Write-Host "Done. Pin the Desktop or Start Menu shortcut to your taskbar." -ForegroundColor Green
