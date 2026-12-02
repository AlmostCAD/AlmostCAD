# Installs AlmostCAD from its installer (AlmostCAD-Setup-<version>.exe) on a PC that has the older zip install, or none.
#   powershell -ExecutionPolicy Bypass -File Install-JDCAD-Setup.ps1 -Setup <AlmostCAD-Setup-x.y.z.exe> -Sha256 <hash> [-Launch]
# (the installer itself, or its parts <name>.001, .002 ... next to where it would be: they are joined first)
# From then on AlmostCAD updates itself (Preferences > Updates; Home shows Restart and Update when a new version is ready).
# The installer is per user (no admin) and installs into %LOCALAPPDATA%\Programs\AlmostCAD with the AlmostCAD shortcuts on
# the Desktop and in the Start menu and an entry in Apps & Features. A JDCAD installed by its own installer
# (%LOCALAPPDATA%\Programs\JDCAD) is removed by this installer, silently; its settings (%APPDATA%\JDCAD) stay and AlmostCAD
# copies them to %APPDATA%\AlmostCAD the first time it starts (the old folder is never deleted).
# Safe by design: it refuses to run while AlmostCAD or JDCAD is open (no unsaved work is lost), checks the installer's
# SHA-256, copies an older zip install of AlmostCAD to AlmostCAD.previous-<date> first (nothing is deleted), starts the new
# AlmostCAD once and puts the old copy back if it does not open its window.
param(
  [Parameter(Mandatory = $true)][string]$Setup,
  [Parameter(Mandatory = $true)][string]$Sha256,
  [string]$InstallDir = (Join-Path $env:LOCALAPPDATA 'Programs\AlmostCAD'),
  [switch]$Launch
)
$ErrorActionPreference = 'Stop'
function Say($m) { Write-Output "[AlmostCAD install] $m" }

# the installer may come in parts (<setup>.001, .002 ... : the chat takes 30 MB a file): join them first
if (-not (Test-Path -LiteralPath $Setup) -and (Test-Path -LiteralPath "$Setup.001")) {
  $parts = Get-ChildItem -LiteralPath (Split-Path -Parent $Setup) -Filter ((Split-Path -Leaf $Setup) + '.*') | Where-Object { $_.Name -match '\.\d{3}$' } | Sort-Object Name
  $out = [System.IO.File]::Create("$Setup.joining")
  try { foreach ($part in $parts) { $in = [System.IO.File]::OpenRead($part.FullName); try { $in.CopyTo($out) } finally { $in.Close() } } } finally { $out.Close() }
  Move-Item -LiteralPath "$Setup.joining" -Destination $Setup -Force
  Say "joined $($parts.Count) parts into $Setup"
}
if (-not (Test-Path -LiteralPath $Setup)) { throw "Installer not found: $Setup" }
$hash = (Get-FileHash -LiteralPath $Setup -Algorithm SHA256).Hash.ToLower()
if ($hash -ne $Sha256.ToLower()) { throw "The installer is damaged (SHA-256 $hash, expected $Sha256)" }
Say 'installer verified'
if (Get-Process -Name AlmostCAD, JDCAD -ErrorAction SilentlyContinue) {
  Say 'AlmostCAD (or the older JDCAD) is open: save your work and close it, then run this again. Nothing was changed.'
  exit 2
}
try { Unblock-File -LiteralPath $Setup } catch { }

# an older install without the installer (the zip install): keep a copy of it first
$exe = Join-Path $InstallDir 'AlmostCAD.exe'
$uninstaller = Join-Path $InstallDir 'Uninstall AlmostCAD.exe'
$previous = ''
if ((Test-Path -LiteralPath $exe) -and -not (Test-Path -LiteralPath $uninstaller)) {
  $previous = "$InstallDir.previous-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
  Copy-Item -LiteralPath $InstallDir -Destination $previous -Recurse
  Say "the older AlmostCAD is kept in $previous"
}

# the installer: one click, silent (/S), per user
$p = Start-Process -FilePath $Setup -ArgumentList '/S' -Wait -PassThru
if ($p.ExitCode -ne 0) { throw "The installer stopped with code $($p.ExitCode)" }
foreach ($f in @($exe, $uninstaller, (Join-Path $InstallDir 'resources\app.asar'), (Join-Path $InstallDir 'resources\app-update.yml'))) {
  if (-not (Test-Path -LiteralPath $f)) { throw "Missing after the install: $f" }
}
$ver = (Get-Item -LiteralPath $exe).VersionInfo.ProductVersion
Say "installed AlmostCAD $ver in $InstallDir"
Say ("update address: " + ((Get-Content -LiteralPath (Join-Path $InstallDir 'resources\app-update.yml')) -match '^url:' | Select-Object -First 1))

function Restore-Previous {
  Get-Process -Name AlmostCAD -ErrorAction SilentlyContinue | Stop-Process -Force
  Start-Sleep -Seconds 1
  if ($previous) {
    Copy-Item -Path (Join-Path $previous '*') -Destination $InstallDir -Recurse -Force
    Say "the older AlmostCAD was put back from $previous"
  }
}

# start it once to make sure it comes up (the loading screen is "Starting AlmostCAD", then the window "AlmostCAD ...")
$q = $null
$sp = Start-Process -FilePath $exe -PassThru
$ok = $false
for ($i = 0; $i -lt 120; $i++) {
  Start-Sleep -Milliseconds 500
  $q = Get-Process -Id $sp.Id -ErrorAction SilentlyContinue
  if (-not $q) { break }
  $t = $q.MainWindowTitle
  if ($t -like '*AlmostCAD*' -and $t -notlike 'Starting*') { $ok = $true; break }
}
if (-not $ok) {
  Restore-Previous
  throw 'The new AlmostCAD did not open its window'
}
Say "AlmostCAD started: $($q.MainWindowTitle)"
if (-not $Launch) { $q.CloseMainWindow() | Out-Null }
Say 'done'
