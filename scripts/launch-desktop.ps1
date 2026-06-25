$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$logPath = Join-Path $env:TEMP "master-agent-dashboard-desktop-launch.log"

Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class WindowTools {
  [DllImport("user32.dll")]
  public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")]
  public static extern bool SetForegroundWindow(IntPtr hWnd);
}
"@ -ErrorAction SilentlyContinue

function Show-DashboardWindow {
  $process = Get-Process master-agent-dashboard -ErrorAction SilentlyContinue |
    Where-Object { $_.MainWindowHandle -ne 0 } |
    Select-Object -First 1

  if ($process) {
    [WindowTools]::ShowWindowAsync($process.MainWindowHandle, 9) | Out-Null
    [WindowTools]::SetForegroundWindow($process.MainWindowHandle) | Out-Null
    return $true
  }

  return $false
}

if (Show-DashboardWindow) {
  exit 0
}

$command = "cd /d `"$projectRoot`" && npm run desktop:dev > `"$logPath`" 2>&1"
Start-Process -FilePath "cmd.exe" -ArgumentList "/d", "/c", $command -WorkingDirectory $projectRoot -WindowStyle Hidden

for ($i = 0; $i -lt 20; $i++) {
  Start-Sleep -Milliseconds 500
  if (Show-DashboardWindow) {
    exit 0
  }
}

Write-Host "Master Agent Dashboard is starting. If the window does not appear, check $logPath"
