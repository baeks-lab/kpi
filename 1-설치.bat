@echo off
rem SOLKO KPI Dashboard - setup: check prerequisites, build, tests (no admin rights needed)
rem   1-setup.bat /notest   skip automated tests
cd /d "%~dp0"
set ARGS=
if /i "%~1"=="/notest" set ARGS=-SkipTests
powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\setup.ps1" %ARGS%
echo.
pause
