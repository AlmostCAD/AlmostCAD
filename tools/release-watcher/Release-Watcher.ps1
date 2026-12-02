# Release-Watcher.ps1: makes the GitHub release for each AlmostCAD update that has landed in this install folder.
#
# Runs on the user's PC every 15 minutes (Task Scheduler, set up by Setup-Release-Watcher.cmd), under the user's own
# GitHub sign-in (the GitHub CLI, gh). For each GitHub-release-<version>.md in this folder it looks for
# updates\AlmostCAD-Setup-<version>.exe, checks the installer's SHA-256 against the one the notes name (so a half-copied
# or wrong installer is never uploaded), waits until the version's commit ("AlmostCAD <version>") is on GitHub, and then:
#   - no release yet:        creates it (tag v<version> on that commit, the notes, the installer attached)
#   - a draft:               attaches the installer if missing, sets the notes and the tag's commit, publishes it
#   - already published:     leaves it alone
# The newest version is marked Latest. Nothing is ever deleted on GitHub. Log: release-watcher.log beside this file.
#
# Windows PowerShell 5.1. Settings: release-watcher.json beside this file (written by the setup).
param(
  [string]$Folder = $PSScriptRoot,
  [string]$Gh = '',            # path of gh.exe (default: from release-watcher.json, then PATH)
  [switch]$DryRun              # say what would be done, change nothing on GitHub
)
$ErrorActionPreference = 'Stop'
$log = Join-Path $Folder 'release-watcher.log'
function Log([string]$m) {
  $line = (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + '  ' + $m
  Add-Content -Path $log -Value $line -Encoding UTF8
  Write-Host $line   # (never the output stream: a log line inside a function would join what it returns)
}
# a "skipped" or "waiting" line is written once, not every 15 minutes (release-watcher.state.json remembers it)
$statePath = Join-Path $Folder 'release-watcher.state.json'
$said = @{}
if (Test-Path $statePath) { try { (Get-Content $statePath -Raw | ConvertFrom-Json).PSObject.Properties | ForEach-Object { $said[$_.Name] = $_.Value } } catch { } }
function LogOnce([string]$key, [string]$m) {
  if ($said[$key] -ne $m) { Log $m; $said[$key] = $m; try { $said | ConvertTo-Json | Set-Content -Path $statePath -Encoding UTF8 } catch { } }
}
if ((Test-Path $log) -and (Get-Item $log).Length -gt 1MB) {
  $keep = Get-Content $log -Tail 2000; Set-Content -Path $log -Value $keep -Encoding UTF8
}

# one run at a time
$mutex = New-Object System.Threading.Mutex($false, 'Local\AlmostCADReleaseWatcher')
if (-not $mutex.WaitOne(0)) { exit 0 }
try {
  $cfgPath = Join-Path $Folder 'release-watcher.json'
  $cfg = if (Test-Path $cfgPath) { Get-Content $cfgPath -Raw | ConvertFrom-Json } else { $null }
  $repo = if ($cfg -and $cfg.repo) { $cfg.repo } else { 'AlmostCAD/AlmostCAD' }
  $minVersion = [version]$(if ($cfg -and $cfg.minVersion) { $cfg.minVersion } else { '0.110.0' })
  $live = -not ($cfg -and $cfg.publish -eq 'draft')
  if (-not $Gh) { $Gh = if ($cfg -and $cfg.gh -and (Test-Path $cfg.gh)) { $cfg.gh } else { (Get-Command gh -ErrorAction SilentlyContinue).Source } }
  if (-not $Gh -or -not (Test-Path $Gh)) { Log 'GitHub CLI (gh) not found: run Setup-Release-Watcher.cmd again'; exit 1 }

  function GhRun([string[]]$ghArgs, [switch]$Quiet) {
    # (Windows PowerShell turns a native program's stderr into errors: 'Stop' would end the run on gh's first message)
    $prev = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
    $out = & $Gh @ghArgs 2>&1
    $code = $LASTEXITCODE
    $ErrorActionPreference = $prev
    if ($code -ne 0 -and -not $Quiet) { Log ("gh " + ($ghArgs -join ' ') + " failed: " + (($out | Out-String).Trim())) }
    return @{ code = $code; out = (($out | Out-String).Trim()) }
  }

  # the update notes this folder holds, oldest first
  $notes = @(Get-ChildItem -Path $Folder -Filter 'GitHub-release-*.md' -File | ForEach-Object {
    if ($_.Name -match '^GitHub-release-(\d+\.\d+\.\d+)\.md$') { [pscustomobject]@{ v = [version]$Matches[1]; s = $Matches[1]; md = $_.FullName } }
  } | Where-Object { $_.v -ge $minVersion } | Sort-Object v)
  if ($notes.Count -eq 0) { exit 0 }

  # the ones whose installer is here and matches the notes
  $ready = @()
  foreach ($n in $notes) {
    $exe = Join-Path $Folder ('updates\AlmostCAD-Setup-' + $n.s + '.exe')
    if (-not (Test-Path $exe)) { continue }
    $text = Get-Content $n.md -Raw -Encoding UTF8
    if ($text -notmatch 'SHA-256 ([0-9a-fA-F]{64})') { LogOnce $n.s "$($n.s): the notes name no SHA-256, skipped"; continue }
    $want = $Matches[1].ToLower()
    $have = (Get-FileHash -Path $exe -Algorithm SHA256).Hash.ToLower()
    if ($have -ne $want) { LogOnce $n.s "$($n.s): installer SHA-256 $have is not the notes' $want, skipped"; continue }
    $n | Add-Member -NotePropertyName exe -NotePropertyValue $exe
    $ready += $n
  }
  if ($ready.Count -eq 0) { exit 0 }
  $newest = ($ready | Sort-Object v | Select-Object -Last 1).s

  $commits = $null
  foreach ($n in $ready) {
    $tag = 'v' + $n.s
    $view = GhRun @('release', 'view', $tag, '--repo', $repo, '--json', 'isDraft,assets,tagName') -Quiet
    $rel = if ($view.code -eq 0) { $view.out | ConvertFrom-Json } else { $null }
    $assetName = Split-Path $n.exe -Leaf
    if ($rel -and -not $rel.isDraft) {
      if (@($rel.assets | Where-Object { $_.name -eq $assetName }).Count -gt 0) { continue }   # done before
      Log "$($n.s): published without the installer - attaching it"
      if (-not $DryRun) { $r = GhRun @('release', 'upload', $tag, $n.exe, '--repo', $repo); if ($r.code -eq 0) { Log "$($n.s): installer attached" } }
      continue
    }
    # the commit the tag goes on: the one whose first line is "AlmostCAD <version>"
    if (-not $commits) {
      $c = GhRun @('api', "repos/$repo/commits?sha=main&per_page=100")
      if ($c.code -ne 0) { break }
      $commits = $c.out | ConvertFrom-Json
    }
    $hit = $commits | Where-Object { ($_.commit.message -split "`n")[0].Trim() -eq ('AlmostCAD ' + $n.s) } | Select-Object -First 1
    if (-not $hit) { LogOnce $n.s "$($n.s): its commit is not on GitHub yet - waiting"; continue }
    $sha = $hit.sha
    $latest = if ($n.s -eq $newest) { '--latest' } else { '--latest=false' }
    $title = 'AlmostCAD ' + $n.s
    if (-not $rel) {
      $a = @('release', 'create', $tag, $n.exe, '--repo', $repo, '--title', $title, '--notes-file', $n.md, '--target', $sha, $latest)
      if (-not $live) { $a += '--draft' }
      Log ("$($n.s): creating the release on " + $sha.Substring(0, 7) + $(if ($live) { '' } else { ' (draft)' }) + $(if ($DryRun) { ' [dry run]' } else { '' }))
      if (-not $DryRun) { $r = GhRun $a; if ($r.code -eq 0) { Log "$($n.s): released ($($r.out))" } }
    } else {
      Log ("$($n.s): finishing the draft on " + $sha.Substring(0, 7) + $(if ($DryRun) { ' [dry run]' } else { '' }))
      if ($DryRun) { continue }
      if (@($rel.assets | Where-Object { $_.name -eq $assetName }).Count -eq 0) {
        $r = GhRun @('release', 'upload', $tag, $n.exe, '--repo', $repo); if ($r.code -ne 0) { continue }
      }
      $e = @('release', 'edit', $tag, '--repo', $repo, '--title', $title, '--notes-file', $n.md, '--target', $sha, $latest)
      if ($live) { $e += '--draft=false' }
      $r = GhRun $e; if ($r.code -eq 0) { Log ("$($n.s): " + $(if ($live) { 'published' } else { 'draft ready' }) + " ($($r.out))") }
    }
  }
} catch {
  Log ('stopped: ' + $_.Exception.Message)
  exit 1
} finally {
  $mutex.ReleaseMutex() | Out-Null
}
