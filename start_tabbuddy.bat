@echo off
title Tab Buddy
REM Runs the Tab Buddy tower server. Leave this window open; minimizing it is fine.
cd /d "%~dp0"
set "PY="
where py >nul 2>nul && set "PY=py -3"
if not defined PY where python >nul 2>nul && set "PY=python"
if not defined PY (
  echo Python 3 isn't installed on this computer.
  echo Get it from https://www.python.org/downloads/ and tick "Add python.exe to PATH", then run this again.
  pause
  exit /b 1
)
:run
%PY% tower\server.py %*
set "CODE=%errorlevel%"
if "%CODE%"=="3" goto run
if exist ".updates\just_updated" (
  echo The new version didn't start, so Tab Buddy is going back to the one before.
  %PY% tower\updater.py --rollback
  goto run
)
echo Tab Buddy stopped.
pause
