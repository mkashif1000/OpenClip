@echo off
echo ==========================================
echo   OpenClip - Starting...
echo ==========================================
echo.

cd /d "%~dp0"

:: Free the dev port if a previous run is still holding it.
powershell -Command "Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }"

:: Install dependencies on first run (and when a new one was added).
if not exist "node_modules\@ffmpeg\core\package.json" (
    echo Installing dependencies - this only happens once...
    call npm install
)

:: Link helper: lets OpenClip import YouTube/TikTok links with yt-dlp on this computer.
powershell -Command "Get-NetTCPConnection -LocalPort 5199 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }"
start "OpenClip link helper" /min cmd /c "cd /d %~dp0 && node tools\link-helper.mjs"

if /I "%~1"=="dev" (
    echo Starting the developer server ^(slower, for working on the code^)...
    start "OpenClip" /min cmd /k "cd /d %~dp0 && npm run dev"
    goto opened
)

:: Build the fast version when the code changed since the last build.
:: (The developer server runs React's debug mode, 2-4x slower; this is the real app.)
powershell -NoProfile -Command "$d='packages/frontend/dist/index.html'; if (!(Test-Path $d)) { exit 1 }; $b=(Get-Item $d).LastWriteTime; $n=Get-ChildItem packages/frontend/src,packages/shared/src,packages/frontend/index.html,packages/frontend/public -Recurse -File | Where-Object { $_.LastWriteTime -gt $b } | Select-Object -First 1; if ($n) { exit 1 } else { exit 0 }"
if errorlevel 1 (
    echo Preparing OpenClip - this takes a minute after an update...
    call npm run build --workspace=@viral-clipper/frontend
)

echo Starting OpenClip on http://localhost:5173 ...
start "OpenClip" /min cmd /k "cd /d %~dp0packages\frontend && npx vite preview --port 5173 --strictPort"
:opened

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

powershell -Command "Get-NetTCPConnection -LocalPort 5173,5199 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }"
echo Stopped.
