@echo off
title Tab Buddy setup
REM One-time setup for the tower: songs folder, start with Windows, the https address for phones.
cd /d "%~dp0"
where py >nul 2>nul || where python >nul 2>nul || (
  echo Python 3 isn't installed on this computer.
  echo Get it from https://www.python.org/downloads/ and tick "Add python.exe to PATH", then run this again.
  pause
  exit /b 1
)
if not exist "songs" mkdir "songs"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tower\setup.ps1"
echo.
pause
