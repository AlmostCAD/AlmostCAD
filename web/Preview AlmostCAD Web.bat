@echo off
title AlmostCAD web version (preview)
cd /d "%~dp0"
python serve.py
if errorlevel 1 pause
