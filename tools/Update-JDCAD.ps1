# Updates the installed AlmostCAD to a new app.asar (the Electron runtime stays as it is).
#   powershell -ExecutionPolicy Bypass -File Update-JDCAD.ps1 -Asar <AlmostCAD-x.y.z-app.asar> -Sha256 <hash> [-Launch]
#     [-Patcher <patch-exe.cjs> -Icon <jdcad.ico> -Version <x.y.z>]
# Run it from the user's Downloads\JDCAD-install folder, next to the new asar (release/AlmostCAD-win32-x64/resources/app.asar
# after `node build.mjs --release && node tools/pack-win.mjs`): the previous asar is kept there as app.asar.previous and
# the reinstall zip AlmostCAD-win32-x64.zip in that folder is refreshed from the installed copy.
# With -Patcher and -Icon, AlmostCAD.exe also gets the AlmostCAD logo icon and name (a patched copy is swapped in; the old exe
# is kept as AlmostCAD.exe.previous next to the asar backup) and the Desktop / Start menu shortcuts become "AlmostCAD".
# Safe by design: it refuses to run while AlmostCAD is open (so no unsaved work is lost), checks the file hash before and
# after copying, keeps the previous app.asar (and exe) as a backup, and rolls back if the updated app does not start.
param(
  [Parameter(Mandatory = $true)][string]$Asar,
  [Parameter(Mandatory = $true)][string]$Sha256,
  [string]$InstallDir = (Join-Path $env:LOCALAPPDATA 'Programs\AlmostCAD'),
  [string]$InstallerZip = '',
  [string]$Patcher = '',
  [string]$Icon = '',
  [string]$Version = '',
  [switch]$Launch
)
$ErrorActionPreference = 'Stop'
# Windows PowerShell 5.1 leaves $PSScriptRoot empty while the param block is bound: resolve the folder here
$here = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
if (-not $InstallerZip) { $InstallerZip = Join-Path $here 'AlmostCAD-win32-x64.zip' }
function Say($m) { Write-Output "[AlmostCAD update] $m" }

$target = Join-Path $InstallDir 'resources\app.asar'
$exe = Join-Path $InstallDir 'AlmostCAD.exe'
if (-not (Test-Path $exe)) { throw "AlmostCAD is not installed at $InstallDir" }
if (-not (Test-Path $Asar)) { throw "Update file not found: $Asar" }

$hash = (Get-FileHash $Asar -Algorithm SHA256).Hash.ToLower()
if ($hash -ne $Sha256.ToLower()) { throw "Update file is damaged (SHA-256 $hash, expected $Sha256)" }
Say 'update file verified'

if (Get-Process -Name AlmostCAD -ErrorAction SilentlyContinue) {
  Say 'AlmostCAD is open: save your work and close it, then run this again. Nothing was changed.'
  exit 2
}

$backup = Join-Path $here 'app.asar.previous'   # outside the install folder (keeps the reinstall zip clean)
Copy-Item $target $backup -Force
Copy-Item $Asar $target -Force
$after = (Get-FileHash $target -Algorithm SHA256).Hash.ToLower()
if ($after -ne $Sha256.ToLower()) {
  Copy-Item $backup $target -Force
  throw 'Copy failed (hash mismatch after copy); the previous version was restored'
}
Say "installed $Asar -> $target (previous version kept as $backup)"

# the logo icon and name on AlmostCAD.exe: patch a copy (AlmostCAD.exe runs the patcher as plain Node), then swap it in
$exeBackup = ''
if ($Patcher -and $Icon) {
  if (-not (Test-Path $Patcher)) { throw "Patcher not found: $Patcher" }
  if (-not (Test-Path $Icon)) { throw "Icon not found: $Icon" }
  if (-not $Version) { $Version = '0.0.0' }
  $newExe = Join-Path $InstallDir 'AlmostCAD.exe.new'
  Copy-Item $exe $newExe -Force
  # AlmostCAD.exe is a windowed program: PowerShell does not wait for it or see its output unless asked to
  $env:ELECTRON_RUN_AS_NODE = '1'
  $plog = Join-Path $here 'patch.log'
  $perr = Join-Path $here 'patch.err'
  $argList = @("`"$Patcher`"", "`"$newExe`"", "`"$Icon`"", $Version, '"AlmostCAD"')
  $pp = Start-Process -FilePath $exe -ArgumentList $argList -Wait -PassThru -NoNewWindow -RedirectStandardOutput $plog -RedirectStandardError $perr
  Remove-Item Env:\ELECTRON_RUN_AS_NODE
  Say ((Get-Content -LiteralPath $plog -Raw) + (Get-Content -LiteralPath $perr -Raw)).Trim()
  if ($pp.ExitCode -eq 0 -and (Get-Item $newExe).Length -gt 50MB) {
    $exeBackup = Join-Path $here 'AlmostCAD.exe.previous'
    Copy-Item $exe $exeBackup -Force
    Move-Item $newExe $exe -Force
    Say "AlmostCAD.exe now carries the AlmostCAD icon (the old one is kept as $exeBackup)"
  } else {
    Remove-Item $newExe -Force -ErrorAction SilentlyContinue
    Say 'the icon patch did not work: AlmostCAD still works, it just keeps its old icon'
  }
  # the shortcuts: named AlmostCAD, with the new icon (an old "JDCAD" shortcut is renamed, not deleted)
  $ws = New-Object -ComObject WScript.Shell
  foreach ($dir in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) {
    $old = Join-Path $dir 'JDCAD.lnk'
    $new = Join-Path $dir 'AlmostCAD.lnk'
    if (Test-Path -LiteralPath $old) {
      # a rename that only changes letter case goes through a temporary name
      $tmpLnk = Join-Path $dir 'AlmostCAD-renaming.lnk'
      Move-Item -LiteralPath $old -Destination $tmpLnk -Force
      Move-Item -LiteralPath $tmpLnk -Destination $new -Force
    }
    $s = $ws.CreateShortcut($new)
    $s.TargetPath = $exe
    $s.WorkingDirectory = $InstallDir
    $s.IconLocation = "$exe,0"
    $s.Description = 'AlmostCAD - AlmostCAD, AlmostCAM, AlmostTakeoff and AlmostPDF in one window'
    $s.Save()
  }
  Say 'shortcuts on the Desktop and in the Start menu: AlmostCAD'
  try { Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\ie4uinit.exe') -ArgumentList '-show' -Wait -WindowStyle Hidden } catch { }
}

function Restore-Previous {
  Get-Process -Name AlmostCAD -ErrorAction SilentlyContinue | Stop-Process -Force
  Start-Sleep -Seconds 1
  Copy-Item $backup $target -Force
  if ($exeBackup) { Copy-Item $exeBackup $exe -Force }
}

# start it once to make sure it comes up; roll back if it does not. It shows its loading screen first ("Starting
# AlmostCAD"), then the main window ("AlmostCAD ...") once AlmostCAD is ready.
$p = Start-Process -FilePath $exe -PassThru
$ok = $false
for ($i = 0; $i -lt 120; $i++) {
  Start-Sleep -Milliseconds 500
  $q = Get-Process -Id $p.Id -ErrorAction SilentlyContinue
  if (-not $q) { break }
  $t = $q.MainWindowTitle
  if ($t -like '*AlmostCAD*' -and $t -notlike 'Starting*') { $ok = $true; break }
}
if (-not $ok) {
  Restore-Previous
  throw 'The updated AlmostCAD did not open its window; the previous version was restored'
}
Say "AlmostCAD started: $($q.MainWindowTitle)"
if (-not $Launch) { $q.CloseMainWindow() | Out-Null }

# keep the reinstall zip in step with what is installed
if (Test-Path (Split-Path $InstallerZip)) {
  for ($i = 0; $i -lt 20 -and (Get-Process -Name AlmostCAD -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Milliseconds 500 }
  if (-not (Get-Process -Name AlmostCAD -ErrorAction SilentlyContinue)) {
    # same layout as the packaged zip: everything under a AlmostCAD-win32-x64\ folder
    $stage = Join-Path $env:TEMP 'AlmostCAD-zip-stage'
    if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
    New-Item -ItemType Directory -Path $stage | Out-Null
    Copy-Item $InstallDir (Join-Path $stage 'AlmostCAD-win32-x64') -Recurse
    $tmp = "$InstallerZip.new.zip"
    if (Test-Path $tmp) { Remove-Item $tmp -Force }
    Compress-Archive -Path (Join-Path $stage 'AlmostCAD-win32-x64') -DestinationPath $tmp -CompressionLevel Optimal
    Move-Item $tmp $InstallerZip -Force
    Remove-Item $stage -Recurse -Force
    Say "reinstall zip refreshed: $InstallerZip"
  } else {
    Say 'AlmostCAD is still open, so the reinstall zip was left as it was'
  }
}
Say 'done'
