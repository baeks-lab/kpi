@echo off
rem SOLKO KPI Dashboard - start services (asks for admin rights)
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\services.ps1" -Action Start
echo.
pause
