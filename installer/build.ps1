# Builds release\DualSetup.exe with the C# compiler that ships with Windows.
#   powershell -ExecutionPolicy Bypass -File installer\build.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$out  = Join-Path $root 'release'
$csc  = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$stage = Join-Path $env:TEMP ("dual-stage-" + [guid]::NewGuid().ToString('N'))

Push-Location $root
try {
  Write-Host 'Building the web UI...'
  npm run build
  if ($LASTEXITCODE -ne 0) { throw 'npm run build failed' }

  # Only what the installed app needs at runtime (no node_modules: the UI is bundled in dist).
  New-Item -ItemType Directory -Force "$stage\electron", "$stage\build" | Out-Null
  foreach ($f in 'server', 'api', 'coordinator', 'store', 'providers', 'proc', 'skills') { Copy-Item "electron\$f.cjs" "$stage\electron\" }
  Copy-Item -Recurse dist "$stage\dist"
  Copy-Item -Recurse skills "$stage\skills"
  # Helper that gives the app window a sharp taskbar icon (Edge only offers 16 px).
  & $csc /nologo /optimize+ /target:winexe /platform:anycpu /out:"$root\build\DualIcon.exe" /win32icon:"$root\build\dual.ico" "$PSScriptRoot\DualIcon.cs"
  if ($LASTEXITCODE -ne 0) { throw 'csc DualIcon failed' }
  Copy-Item build\dual.ico, build\DualIcon.exe "$stage\build\"
  Copy-Item package.json, README.md $stage

  New-Item -ItemType Directory -Force $out | Out-Null
  $zip = Join-Path $out 'dual-app.zip'
  if (Test-Path $zip) { Remove-Item $zip }
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [IO.Compression.ZipFile]::CreateFromDirectory($stage, $zip, 'Optimal', $false)

  & $csc /nologo /optimize+ /target:exe /platform:anycpu `
    /out:"$out\DualSetup.exe" `
    /win32icon:"$root\build\dual.ico" `
    /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll `
    /resource:"$zip,dual-app.zip" `
    /resource:"$PSScriptRoot\bridge.ps1,bridge.ps1" `
    "$PSScriptRoot\DualSetup.cs"
  if ($LASTEXITCODE -ne 0) { throw 'csc failed' }
  Remove-Item $zip
  Write-Host "Built $out\DualSetup.exe ($([math]::Round((Get-Item "$out\DualSetup.exe").Length / 1MB, 1)) MB)"
} finally {
  Pop-Location
  if (Test-Path $stage) { Remove-Item -Recurse -Force $stage }
}
