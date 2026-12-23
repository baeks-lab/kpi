@echo off
rem SOLKO KPI Dashboard - stop services before update or rebuild (asks for admin rights)
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\services.ps1" -Action Stop
echo.
pause
