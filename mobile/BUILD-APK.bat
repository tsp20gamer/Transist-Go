@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 24 LTS, then reopen this file.
  pause
  exit /b 1
)
call npm ci
if errorlevel 1 exit /b 1
call npm run android:apk:arm64
if errorlevel 1 (
  echo Read the errors above and README.md for required Android SDK components.
  pause
  exit /b 1
)
echo APK created in artifacts\transitgo-arm64.apk
pause
