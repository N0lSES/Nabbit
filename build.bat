@echo off
setlocal EnableExtensions
title Nabbit - Build
cd /d "%~dp0"

echo.
echo  =====================================
echo    Nabbit - Windows build
echo  =====================================
echo.
echo  Usage: build.bat [clean]
echo    clean  = delete node_modules, dist and vendor first (full rebuild)
echo.

rem ---- 1. Check Node.js ----
where node >nul 2>&1
if errorlevel 1 (
  echo [X] Node.js was not found. Install the LTS version from https://nodejs.org and run this again.
  goto :fail
)
for /f "delims=" %%v in ('node -v') do echo [OK] Node.js %%v

rem ---- Optional clean ----
if /i "%~1"=="clean" (
  echo [..] Cleaning old build files...
  if exist node_modules rmdir /s /q node_modules
  if exist dist rmdir /s /q dist
  if exist vendor rmdir /s /q vendor
  if exist bin\yt-dlp.exe del /q bin\yt-dlp.exe
)

rem ---- 2. Install dependencies ----
echo.
echo [..] Installing dependencies (npm install)...
call npm install
if errorlevel 1 (
  echo [X] npm install failed.
  goto :fail
)

rem ---- 3. Fetch engines (yt-dlp, converter ffmpeg + Ghostscript) if missing ----
echo.
set "NEED_SETUP="
if not exist "bin\yt-dlp.exe" set "NEED_SETUP=1"
if not exist "vendor\engines\ffmpeg.exe" set "NEED_SETUP=1"
if not exist "vendor\engines\gswin64c.exe" set "NEED_SETUP=1"
if defined NEED_SETUP (
  echo [..] Downloading engines: yt-dlp, ffmpeg, Ghostscript (npm run setup^)...
  call npm run setup
  if errorlevel 1 (
    echo [X] Setup failed. Check your internet connection and try again.
    goto :fail
  )
) else (
  echo [OK] Engines already present: bin\yt-dlp.exe and vendor\engines
)

rem ---- 4. Run the converter tests ----
echo.
echo [..] Running tests (npm test)...
call npm test
if errorlevel 1 (
  echo [X] Tests failed. Scroll up for details.
  goto :fail
)

rem ---- 5. Build the installer ----
echo.
echo [..] Building the Windows installer (npm run dist)...
call npm run dist
if errorlevel 1 (
  echo [X] Build failed. Scroll up for the error.
  goto :fail
)

rem ---- 6. Pack the Firefox extension ----
echo.
echo [..] Packing the Firefox extension...
call npm run pack:ext
if errorlevel 1 echo [!] Couldn't pack the extension (the app build is fine).

rem ---- Done ----
echo.
echo  =====================================
echo    Build complete!
echo  =====================================
for %%f in ("dist\*.exe") do echo    Installer: %%~ff
if exist "dist\nabbit-firefox.xpi" echo    Firefox extension: %~dp0dist\nabbit-firefox.xpi
echo.
if exist dist start "" explorer "%~dp0dist"
pause
exit /b 0

:fail
echo.
echo  Build did not finish.
pause
exit /b 1
