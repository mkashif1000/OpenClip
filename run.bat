@echo off
echo ==========================================
echo   OpenClip - Starting...
echo ==========================================
echo.

cd /d "%~dp0"

:: Free the dev port if a previous run is still holding it.
powershell -Command "Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }"

:: Install dependencies on first run.
if not exist "node_modules" (
    echo Installing dependencies - this only happens once...
    call npm install
)

echo Starting OpenClip on http://localhost:5173 ...
start "OpenClip" /min cmd /k "cd /d %~dp0 && npm run dev"

ping -n 6 127.0.0.1 >nul
start http://localhost:5173

echo.
echo ==========================================
echo   OpenClip is running at http://localhost:5173
echo   Everything runs in your browser - no server, no uploads.
echo.
echo   Press any key to stop.
echo ==========================================
pause >nul

powershell -Command "Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }"
echo Stopped.
