@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
title HORIZON WAY
if not defined PORT set PORT=3000
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   Node.js 20+ is required: https://nodejs.org/
  echo.
  pause
  exit /b 1
)
if not exist "node_modules\three\build\three.module.js" (
  echo   Installing dependencies, first run only...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo   npm install failed. Check the network and try again.
    pause
    exit /b 1
  )
)
if not defined HW_NO_BROWSER start "" /b powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Milliseconds 900; Start-Process 'http://localhost:%PORT%'"
node server.js %PORT%
if errorlevel 1 pause
