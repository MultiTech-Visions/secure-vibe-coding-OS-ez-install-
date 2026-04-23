@echo off
setlocal EnableExtensions EnableDelayedExpansion

rem Secure Vibe Coding OS - double-click installer for Windows.
rem Always operate from the folder this .bat lives in (critical for double-click).
pushd "%~dp0" >nul

echo.
echo =====================================================
echo   Secure Vibe Coding OS - Installer
echo =====================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed.
  echo.
  echo Please install Node.js 18 or newer from:
  echo     https://nodejs.org/
  echo.
  echo Once installed, double-click this installer again.
  goto :end_pause
)

for /f "tokens=1 delims=." %%A in ('node -p "process.versions.node"') do set NODE_MAJOR=%%A
if !NODE_MAJOR! LSS 18 (
  for /f "delims=" %%V in ('node -v') do set NODE_VER=%%V
  echo Node.js 18+ required. You have !NODE_VER!.
  echo Update from: https://nodejs.org/
  goto :end_pause
)

for /f "delims=" %%V in ('node -v') do set NODE_VER=%%V
echo [OK] Node !NODE_VER! detected
echo  *  Launching installer...
echo.

node scripts\install-wizard.mjs
set EXIT_CODE=%ERRORLEVEL%

if not "%EXIT_CODE%"=="0" (
  echo.
  echo Installer exited with an error ^(code %EXIT_CODE%^).
  echo Scroll up for details. You can safely re-run this installer -- every step is idempotent.
)

:end_pause
echo.
echo Press any key to close this window . . .
pause >nul
popd >nul
endlocal
exit /b %EXIT_CODE%
