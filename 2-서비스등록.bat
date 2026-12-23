@echo off
rem SOLKO KPI Dashboard - register and start Windows services (asks for admin rights)
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\install-services.ps1"
echo.
pause
