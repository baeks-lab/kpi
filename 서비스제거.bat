@echo off
rem SOLKO KPI Dashboard - stop and unregister services, remove firewall rule (asks for admin rights)
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\install-services.ps1" -Uninstall -Ask
echo.
pause
