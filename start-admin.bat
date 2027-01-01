@echo off
setlocal
title Test Case Library - Local Management
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js was not found on PATH. Install Node.js 18 or newer, then run this script again.
  pause
  exit /b 1
)

if not exist "node_modules\express" (
  echo Installing dependencies ^(first run only^)...
  call npm install
  if errorlevel 1 (
    echo [ERROR] npm install failed. Check your internet connection and try again.
    pause
    exit /b 1
  )
)

set "PORT=4310"
for /f "usebackq delims=" %%p in (`node -e "try{process.stdout.write(String(require('./config.json').port||4310))}catch(e){process.stdout.write('4310')}"`) do set "PORT=%%p"
if "%PORT%"=="" set "PORT=4310"

echo.
echo   Test Case Library - local management app
echo   URL:     http://127.0.0.1:%PORT%/
echo   Config:  config.json  (GitHub + DeepSeek settings; restart after editing)
echo   Stop:    press Ctrl+C in this window
echo.

node local/server.mjs --open

echo.
echo The management app has stopped.
pause
endlocal
