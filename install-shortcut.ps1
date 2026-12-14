# Adds "Dual" to the Start menu (and optionally the desktop) so you can find it with Windows search.
#   powershell -ExecutionPolicy Bypass -File install-shortcut.ps1            Start menu
#   powershell -ExecutionPolicy Bypass -File install-shortcut.ps1 -Desktop   Start menu + desktop
#   powershell -ExecutionPolicy Bypass -File install-shortcut.ps1 -Remove    remove shortcuts
param([switch]$Desktop, [switch]$Remove)
$ErrorActionPreference = 'Stop'

$dir = $PSScriptRoot
$startMenu = Join-Path ([Environment]::GetFolderPath('Programs')) 'Dual.lnk'
$desk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Dual.lnk'

if ($Remove) {
  foreach ($p in $startMenu, $desk) { if (Test-Path $p) { Remove-Item $p; "Removed $p" } }
  return
}

$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { $node = Join-Path $env:LOCALAPPDATA 'Programs\nodejs\node.exe' }
if (-not (Test-Path $node)) { throw 'Node.js not found. Install it from https://nodejs.org first.' }
if (-not (Test-Path (Join-Path $dir 'dist\index.html'))) {
  Write-Host 'Building Dual first...'
  Push-Location $dir; try { npm install --no-audit --no-fund; npm run build } finally { Pop-Location }
}

$shell = New-Object -ComObject WScript.Shell
$targets = @($startMenu); if ($Desktop) { $targets += $desk }
foreach ($path in $targets) {
  $lnk = $shell.CreateShortcut($path)
  # conhost --headless runs the background server with no console window at all.
  $lnk.TargetPath = Join-Path $env:WINDIR 'System32\conhost.exe'
  $lnk.Arguments = "--headless `"$node`" electron\server.cjs"
  $lnk.WorkingDirectory = $dir
  $lnk.IconLocation = (Join-Path $dir 'build\icon.ico') + ',0'
  $lnk.Description = 'Watch Claude and Codex work together'
  $lnk.WindowStyle = 7
  $lnk.Save()
  "Created $path"
}
'Type "Dual" in Windows search to open it.'
