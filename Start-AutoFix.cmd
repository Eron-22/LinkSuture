@echo off
setlocal
chcp 65001 >nul
title DSH Campus API Fix - Auto Fix
net session >nul 2>&1
if errorlevel 1 (
  echo Requesting administrator permission to manage Windows hosts safely...
  set "LS_SELF=%~f0"
  powershell -NoLogo -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath $env:LS_SELF -Verb RunAs"
  exit /b
)
where node >nul 2>nul
if errorlevel 1 (
  echo [DSH Campus API Fix] No Node.js found. Install Node.js 20 or newer first.
  pause
  exit /b 1
)
echo DSH Campus API Fix Auto Fix is starting. Keep this window open while you use DSH.
echo Press Ctrl+C to stop. A clean exit restores the hosts content that existed before DSH Campus API Fix.
echo.
node "%~dp0src\cli.js" guard %*
set "LS_CODE=%ERRORLEVEL%"
echo.
echo DSH Campus API Fix has stopped. Exit code: %LS_CODE%
echo Run Open-Report.cmd to inspect the latest report and repair history.
echo.
pause
endlocal & exit /b %LS_CODE%
