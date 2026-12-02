# Setup-Release-Watcher.ps1 (run by Setup-Release-Watcher.cmd, once): gets the GitHub CLI and its sign-in ready and
# schedules Release-Watcher.ps1 every 15 minutes (and at sign-in) for this Windows user, hidden. Run it again any time:
# it replaces the scheduled task and keeps the sign-in.
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$repo = 'AlmostCAD/AlmostCAD'
$taskName = 'AlmostCAD Release Watcher'
function Say([string]$m) { Write-Host $m }

# 1. the GitHub CLI
$gh = (Get-Command gh -ErrorAction SilentlyContinue).Source
if (-not $gh -and (Test-Path "$env:ProgramFiles\GitHub CLI\gh.exe")) { $gh = "$env:ProgramFiles\GitHub CLI\gh.exe" }
if (-not $gh) {
  $yes = Read-Host 'The GitHub CLI (gh) is not installed. Install it now with winget? (Y/N)'
  if ($yes -notmatch '^[Yy]') { Say 'Nothing set up: the watcher needs the GitHub CLI.'; exit 1 }
  winget install --id GitHub.cli -e --accept-source-agreements --accept-package-agreements
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
  $gh = (Get-Command gh -ErrorAction SilentlyContinue).Source
  if (-not $gh -and (Test-Path "$env:ProgramFiles\GitHub CLI\gh.exe")) { $gh = "$env:ProgramFiles\GitHub CLI\gh.exe" }
  if (-not $gh) { Say 'The GitHub CLI did not install. Install it from cli.github.com and run this again.'; exit 1 }
}
Say "GitHub CLI: $gh"

# 2. the sign-in (yours, in your browser; the watcher never sees a password)
$ErrorActionPreference = 'Continue'
& $gh auth status --hostname github.com *> $null
if ($LASTEXITCODE -ne 0) {
  Say 'Sign in to GitHub: a browser window opens; copy the code it shows here into it.'
  & $gh auth login --hostname github.com --git-protocol https --web
  if ($LASTEXITCODE -ne 0) { Say 'Not signed in: nothing set up.'; exit 1 }
}
& $gh repo view $repo --json name *> $null
if ($LASTEXITCODE -ne 0) { Say "This GitHub account cannot see ${repo}: sign in with the account that owns it (gh auth login) and run this again."; exit 1 }
$ErrorActionPreference = 'Stop'
Say "Signed in, and $repo is reachable."

# 3. settings for the watcher
@{ gh = $gh; repo = $repo; publish = 'live'; minVersion = '0.110.0' } | ConvertTo-Json | Set-Content -Path (Join-Path $here 'release-watcher.json') -Encoding UTF8

# 4. a hidden launcher (no window flashes every 15 minutes) and the scheduled task
$vbs = Join-Path $here 'Release-Watcher.vbs'
$ps1 = Join-Path $here 'Release-Watcher.ps1'
Set-Content -Path $vbs -Encoding ASCII -Value ('CreateObject("WScript.Shell").Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -File ""' + $ps1 + '""", 0, False')
$action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument ('"' + $vbs + '"')
$every = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 15) -RepetitionDuration (New-TimeSpan -Days 3650)
$logon = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstancesPolicy IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 2) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger @($every, $logon) -Settings $settings -Description 'Makes the GitHub release for each AlmostCAD update that lands in the JDCAD-install folder (Release-Watcher.ps1).' -Force | Out-Null
Say "Scheduled: '$taskName' every 15 minutes and at sign-in (Task Scheduler > Task Scheduler Library to turn it off)."

# 5. a first run now
Say 'Checking now...'
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $ps1
Say ''
Say 'Done. What it does is written to release-watcher.log in this folder.'
