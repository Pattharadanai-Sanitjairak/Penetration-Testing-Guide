@echo off
setlocal
title Test Case Library - Local Management
cd /d "%~dp0"

rem --- locate node.exe: PATH first, then common install locations (incl. Hermes-bundled node) ---
set "NODE_DIR="
for /f "delims=" %%n in ('where node 2^>nul') do if not defined NODE_DIR set "NODE_DIR=%%~dpn"
if defined NODE_DIR goto :node_ready
call :try_dir_node "%LOCALAPPDATA%\hermes\tools\node-*"
call :try_dir_node "%ProgramData%\hermes\tools\node-*"
call :try_node "%ProgramFiles%\nodejs\node.exe"
call :try_node "%ProgramFiles(x86)%\nodejs\node.exe"
call :try_node "%ProgramFiles%\nodejs\node.exe"
call :try_node "%LOCALAPPDATA%\Programs\nodejs\node.exe"
call :try_node "%NVM_SYMLINK%\node.exe"
call :try_dir_node "%APPDATA%\nvm\current"
call :try_dir_node "%APPDATA%\nvm\v*"
call :try_node "%USERPROFILE%\scoop\shims\node.exe"
call :try_node "%USERPROFILE%\scoop\apps\nodejs\current\node.exe"
call :try_node "%USERPROFILE%\.volta\bin\node.exe"
call :try_node "%LOCALAPPDATA%\Volta\bin\node.exe"
if not defined NODE_DIR (
  echo.
  echo [ERROR] Node.js was not found.
  echo         Install Node.js 18 or newer from https://nodejs.org/ ^(LTS^), then run this script again.
  echo.
  pause
  exit /b 1
)
:node_ready
set "PATH=%NODE_DIR%;%PATH%"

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
echo   Node:    %NODE_DIR%node.exe
echo   Config:  config.json  (GitHub + DeepSeek settings; restart after editing)
echo   Stop:    press Ctrl+C in this window
echo.

node local/server.mjs --open

echo.
echo The management app has stopped.
pause
endlocal
exit /b 0

:try_node
if defined NODE_DIR goto :eof
for %%f in ("%~1") do if not defined NODE_DIR if exist "%%~ff" set "NODE_DIR=%%~dpf"
goto :eof

:try_dir_node
if defined NODE_DIR goto :eof
for /d %%d in ("%~1") do if not defined NODE_DIR if exist "%%~fd\node.exe" set "NODE_DIR=%%~fd\"
goto :eof
