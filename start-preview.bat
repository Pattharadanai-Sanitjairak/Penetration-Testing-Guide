@echo off
setlocal
title Test Case Library - Site Preview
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

echo Building the static site from data\library.json ...
call npm run build
if errorlevel 1 (
  echo [ERROR] Build failed. Fix the errors above and try again.
  pause
  exit /b 1
)

set "PORT=4320"
if not "%PREVIEW_PORT%"=="" set "PORT=%PREVIEW_PORT%"

echo.
echo   Static site preview: http://127.0.0.1:%PORT%/
echo   Stop: press Ctrl+C in this window
echo.

node scripts/serve-dist.mjs --open

echo.
echo The preview server has stopped.
pause
endlocal
