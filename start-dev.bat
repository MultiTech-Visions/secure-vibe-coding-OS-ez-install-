@echo off
setlocal EnableExtensions

rem Double-click to launch Convex dev + Next.js dev in their own windows.
pushd "%~dp0" >nul

echo.
echo Starting dev servers...
echo.

if not exist ".env.local" (
  echo .env.local not found. Run install.bat first.
  echo.
  echo Press any key to close this window . . .
  pause >nul
  popd >nul
  exit /b 1
)

start "Convex Dev"  cmd /k "cd /d %~dp0 && npx convex dev"
start "Next.js Dev" cmd /k "cd /d %~dp0 && npm run dev"

echo [OK] Both dev servers are starting in new windows.
echo  *  The Next.js URL will appear in the "Next.js Dev" window.
echo.
echo This window can be closed. Press any key to exit . . .
pause >nul

popd >nul
endlocal
exit /b 0
