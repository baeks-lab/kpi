@echo off
rem SOLKO KPI Dashboard - make a zip for a new server (no passwords, key or data). Output: dist-package
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\make-package.ps1"
echo.
pause
