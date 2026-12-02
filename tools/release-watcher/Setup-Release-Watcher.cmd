@echo off
rem Sets up the AlmostCAD release watcher on this PC (once): the GitHub CLI and your sign-in, then a scheduled task that
rem makes the GitHub release for each AlmostCAD update that lands in this folder. Keep this file next to
rem Setup-Release-Watcher.ps1 and Release-Watcher.ps1 in the JDCAD-install folder, then double-click it.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Setup-Release-Watcher.ps1"
pause
