@echo off
rem SOLKO KPI Dashboard - open the web port in Windows Firewall for other PCs (optional, asks for admin rights)
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\firewall.ps1"
echo.
pause
