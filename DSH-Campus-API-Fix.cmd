@echo off
setlocal
chcp 65001 >nul
set "LS_ROOT=%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo [DSH Campus API Fix] No Node.js found. Install Node.js 20 or newer and try again.
  echo [DSH Campus API Fix] Download: https://nodejs.org/
  if not defined LS_NO_PAUSE pause
  exit /b 1
)
node "%LS_ROOT%src\cli.js" %*
set "LS_CODE=%ERRORLEVEL%"
endlocal & exit /b %LS_CODE%
