@echo off
setlocal
cd /d "%~dp0"
title CodeScope - verify and build Windows installer
echo ==============================================
echo  CodeScope: verify and build Windows .exe files
echo  (needs internet; allow extra time for browser test setup)
echo ==============================================
where node >nul 2>nul
if errorlevel 1 goto nonode
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=18)?0:1)"
if errorlevel 1 goto oldnode

echo.
echo [1/6] Installing dependencies...
call npm ci
if errorlevel 1 goto fail

echo.
echo [2/6] Checking TypeScript types...
call npm run typecheck
if errorlevel 1 goto fail

echo.
echo [3/6] Running unit tests...
call npm test
if errorlevel 1 goto fail

echo.
echo [4/6] Installing Chromium for UI tests and running them...
call npx playwright-core install chromium
if errorlevel 1 goto fail
call npm run test:e2e
if errorlevel 1 goto fail

echo.
echo [5/6] Running Electron desktop smoke test...
call npm run test:electron
if errorlevel 1 goto fail

echo.
echo [6/6] Building installer and portable exe...
call npm run package:win
if errorlevel 1 goto fail

echo.
echo ==============================================
echo  DONE. Your files are in the "release" folder:
echo    - CodeScope Setup x.y.z.exe   (installer)
echo    - CodeScope x.y.z.exe         (portable, no install)
echo  Windows may show a SmartScreen warning because the app is unsigned.
echo ==============================================
if exist release explorer release
pause
exit /b 0

:nonode
echo Node.js was not found. Install Node.js 22 LTS (22.18 or newer) from https://nodejs.org and run this file again.
pause
exit /b 1

:oldnode
echo Your Node.js is too old. Install Node.js 22.18 or newer from https://nodejs.org and run this file again.
node -v
pause
exit /b 1

:fail
echo.
echo BUILD FAILED. Copy the error text above and send it for review.
pause
exit /b 1
