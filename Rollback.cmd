@echo off
setlocal
chcp 65001 >nul
title DSH Campus API Fix - Rollback Hosts
net session >nul 2>&1
if errorlevel 1 (
  echo Requesting administrator permission to restore Windows hosts safely...
  set "LS_SELF=%~f0"
  powershell -NoLogo -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath $env:LS_SELF -Verb RunAs"
  exit /b
)
where node >nul 2>nul
if errorlevel 1 (echo [DSH Campus API Fix] No Node.js found. & pause & exit /b 1)
node "%~dp0src\cli.js" rollback %*
echo.
pause
endlocal
