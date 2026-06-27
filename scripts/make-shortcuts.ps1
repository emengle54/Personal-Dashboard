# Creates Desktop and Start Menu shortcuts to the standalone Master Agent Dashboard exe.
$ErrorActionPreference = "Stop"

# Profile-root folder (not an MSIX-virtualized known-folder) so the exe is
# reachable identically from Explorer and from inside the Claude app sandbox.
$appDir = Join-Path $env:USERPROFILE "Apps\MasterAgentDashboard"
$exe = Join-Path $appDir "MasterAgentDashboard.exe"

if (-not (Test-Path $exe)) {
  throw "Executable not found at $exe"
}

$shell = New-Object -ComObject WScript.Shell

function New-Shortcut($linkPath) {
  $lnk = $shell.CreateShortcut($linkPath)
  $lnk.TargetPath = $exe
  $lnk.WorkingDirectory = $appDir
  $lnk.IconLocation = "$exe,0"
  $lnk.Description = "Master Agent Dashboard"
  $lnk.Save()
  Write-Output "Created: $linkPath"
}

$desktop = [Environment]::GetFolderPath("Desktop")
New-Shortcut (Join-Path $desktop "Master Agent Dashboard.lnk")

$startMenuPrograms = Join-Path ([Environment]::GetFolderPath("StartMenu")) "Programs"
New-Shortcut (Join-Path $startMenuPrograms "Master Agent Dashboard.lnk")

Write-Output "EXE_PATH=$exe"
