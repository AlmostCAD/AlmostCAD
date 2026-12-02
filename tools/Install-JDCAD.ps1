# Full install of AlmostCAD on a PC (a new PC, or over an older AlmostCAD): checks the downloaded zip, unpacks it into
# %LOCALAPPDATA%\Programs\AlmostCAD, adds Desktop and Start menu shortcuts named AlmostCAD and starts it. An AlmostCAD already there
# is kept next to it as AlmostCAD.previous-<date> (nothing is deleted). Settings, recent files and autosave live in
# %APPDATA%\AlmostCAD and are left as they are. Windows PowerShell 5.1 or newer.
#   powershell -NoProfile -ExecutionPolicy Bypass -File Install-JDCAD.ps1 -Zip <AlmostCAD-<ver>-win32-x64.zip> -Sha256 <hash>
param(
  [string]$Zip = '',
  [string]$Sha256 = '',
  [string]$Dest = (Join-Path $env:LOCALAPPDATA 'Programs\AlmostCAD'),
  [switch]$NoShortcuts,
  [switch]$NoLaunch
)
$ErrorActionPreference = 'Stop'
function Say($m) { Write-Host "[AlmostCAD install] $m" }

try {
  $here = Split-Path -Parent $MyInvocation.MyCommand.Path
  # the zip: the one named, else the newest AlmostCAD-*-win32-x64.zip (or the first of its parts) next to this script
  if (-not $Zip) {
    $found = Get-ChildItem -Path $here -Filter 'AlmostCAD-*win32-x64.zip' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($found) { $Zip = $found.FullName }
    else {
      $first = Get-ChildItem -Path $here -Filter 'AlmostCAD-*win32-x64.zip.001' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
      if (-not $first) { throw "no AlmostCAD-...-win32-x64.zip next to this script ($here)" }
      $Zip = $first.FullName.Substring(0, $first.FullName.Length - 4)
    }
  }
  # downloaded in parts (<zip>.001, .002 ...: a chat takes 30 MB a file): put them back together first
  $parts = @(Get-ChildItem -LiteralPath (Split-Path -Parent $Zip) -Force |
    Where-Object { $_.Name.StartsWith([IO.Path]::GetFileName($Zip) + '.') -and $_.Name -match '\.\d{3}$' } | Sort-Object Name)
  if (-not (Test-Path -LiteralPath $Zip) -and $parts.Count) {
    $want = [int]($parts[-1].Name.Substring($parts[-1].Name.Length - 3))
    if ($parts.Count -ne $want) { throw "only $($parts.Count) of the $want parts are here: download the missing ones into this folder" }
    Say "putting the $($parts.Count) downloaded parts back together ..."
    $out = [IO.File]::Create($Zip)
    try {
      foreach ($p in $parts) { $in = [IO.File]::OpenRead($p.FullName); try { $in.CopyTo($out) } finally { $in.Dispose() } }
    } finally { $out.Dispose() }
  }
  if (-not (Test-Path -LiteralPath $Zip)) { throw "the download is not there: $Zip" }
  if (Get-Process -Name AlmostCAD -ErrorAction SilentlyContinue) { throw 'AlmostCAD is open: save your work, close AlmostCAD, then run this again' }

  Say "checking $([IO.Path]::GetFileName($Zip)) ..."
  if ($Sha256) {
    $h = (Get-FileHash -LiteralPath $Zip -Algorithm SHA256).Hash.ToLower()
    if ($h -ne $Sha256.ToLower()) { throw "the download is damaged or incomplete (SHA-256 $h): download it again" }
    Say 'download OK'
  }
  # a file from the internet carries a "downloaded" mark; unpacked files would inherit it and Windows would warn
  try { Unblock-File -LiteralPath $Zip } catch { }

  # unpack next to the install folder (same drive: the move below is a rename)
  $parent = Split-Path -Parent $Dest
  New-Item -ItemType Directory -Force -Path $parent | Out-Null
  $tmp = Join-Path $parent ('AlmostCAD-new-' + [guid]::NewGuid().ToString('N'))
  Say 'unpacking (a minute or so) ...'
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [System.IO.Compression.ZipFile]::ExtractToDirectory($Zip, $tmp)
  $src = Join-Path $tmp 'AlmostCAD-win32-x64'
  if (-not (Test-Path -LiteralPath (Join-Path $src 'AlmostCAD.exe'))) {
    # a zip made without the top folder
    if (Test-Path -LiteralPath (Join-Path $tmp 'AlmostCAD.exe')) { $src = $tmp } else { throw 'AlmostCAD.exe is not in the download' }
  }

  # an AlmostCAD already installed stays next to it, renamed (nothing is deleted)
  if (Test-Path -LiteralPath $Dest) {
    $old = $Dest + '.previous-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
    Move-Item -LiteralPath $Dest -Destination $old
    Say "the AlmostCAD that was installed is kept as $old"
  }
  Move-Item -LiteralPath $src -Destination $Dest
  if ($src -ne $tmp -and (Test-Path -LiteralPath $tmp) -and -not (Get-ChildItem -LiteralPath $tmp -Force)) { Remove-Item -LiteralPath $tmp -Force }
  $exe = Join-Path $Dest 'AlmostCAD.exe'
  Say "installed: $exe"

  if (-not $NoShortcuts) {
    $ws = New-Object -ComObject WScript.Shell
    foreach ($dir in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) {
      $oldLnk = Join-Path $dir 'JDCAD.lnk'
      $lnk = Join-Path $dir 'AlmostCAD.lnk'
      if (Test-Path -LiteralPath $oldLnk) {
        # an older "AlmostCAD" shortcut is renamed (a rename that only changes letter case goes through a temporary name)
        $tmpLnk = Join-Path $dir 'AlmostCAD-renaming.lnk'
        Move-Item -LiteralPath $oldLnk -Destination $tmpLnk -Force
        Move-Item -LiteralPath $tmpLnk -Destination $lnk -Force
      }
      $s = $ws.CreateShortcut($lnk)
      $s.TargetPath = $exe
      $s.WorkingDirectory = $Dest
      $s.IconLocation = "$exe,0"
      $s.Description = 'AlmostCAD - AlmostCAD, AlmostCAM, AlmostTakeoff and AlmostPDF in one window'
      $s.Save()
    }
    try { Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\ie4uinit.exe') -ArgumentList '-show' -Wait -WindowStyle Hidden } catch { }
    Say 'shortcuts on the Desktop and in the Start menu: AlmostCAD'
  }
  if (-not $NoLaunch) { Start-Process -FilePath $exe -WorkingDirectory $Dest; Say 'AlmostCAD started' }
  Say 'done'
  exit 0
} catch {
  Say "STOPPED: $($_.Exception.Message)"
  exit 1
}
