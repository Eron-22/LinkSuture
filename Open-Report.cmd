@echo off
setlocal
chcp 65001 >nul
set "LS_ROOT=%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo [DSH Campus API Fix] No Node.js found. Open %%LOCALAPPDATA%%\dsh-campus-api-fix\data\reports\latest.html directly.
  pause
  exit /b 1
)
node "%LS_ROOT%src\cli.js" report --open %*
if errorlevel 1 pause
endlocal
