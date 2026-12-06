@echo off
setlocal EnableExtensions
title Nabbit - Build
cd /d "%~dp0"

echo.
echo  =====================================
echo    Nabbit - Windows build
echo  =====================================
echo.
echo  Usage: build.bat [clean] [release]
echo    clean    = delete node_modules, dist and vendor first (full rebuild)
echo    release  = after building, post it to GitHub Releases (no questions: see scripts\release.js)
echo.
set "CLEAN="
set "RELEASE="
for %%a in (%*) do (
  if /i "%%~a"=="clean" set "CLEAN=1"
  if /i "%%~a"=="release" set "RELEASE=1"
)

rem ---- 1. Check Node.js ----
where node >nul 2>&1
if errorlevel 1 (
  echo [X] Node.js was not found. Install the LTS version from https://nodejs.org and run this again.
  goto :fail
)
for /f "delims=" %%v in ('node -v') do echo [OK] Node.js %%v

rem ---- Optional clean ----
if defined CLEAN (
  echo [..] Cleaning old build files...
  if exist node_modules rmdir /s /q node_modules
  if exist dist rmdir /s /q dist
  if exist vendor rmdir /s /q vendor
  if exist bin\yt-dlp.exe del /q bin\yt-dlp.exe
  if exist bin\deno.exe del /q bin\deno.exe
)

rem ---- Release: bring in GitHub's changes first, so the installer has them ----
if defined RELEASE (
  echo.
  echo [..] Bringing in changes from GitHub...
  call node scripts\release.js --sync
  if errorlevel 1 (
    echo [X] Couldn't bring in GitHub's changes. Scroll up for why.
    goto :fail
  )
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
if not exist "bin\deno.exe" set "NEED_SETUP=1"
if not exist "vendor\engines\ffmpeg.exe" set "NEED_SETUP=1"
if not exist "vendor\engines\gswin64c.exe" set "NEED_SETUP=1"
if defined NEED_SETUP (
  echo [..] Downloading engines: yt-dlp, Deno, ffmpeg, Ghostscript (npm run setup^)...
  call npm run setup
  if errorlevel 1 (
    echo [X] Setup failed. Check your internet connection and try again.
    goto :fail
  )
) else (
  echo [OK] Engines already present: bin\yt-dlp.exe, bin\deno.exe and vendor\engines
)

rem ---- 3b. Nabbit's built-in Tailscale helper (Remote access), when Go is installed ----
where go >nul 2>&1
if errorlevel 1 (
  if not exist "bin\nabbit-net.exe" echo [!] Go isn't installed, so Remote access's helper isn't built (winget install GoLang.Go^). The app works without it.
) else (
  echo [..] Building the Remote access helper (net-helper\build.bat^)...
  call net-helper\build.bat
  if errorlevel 1 echo [!] Couldn't build the Remote access helper (the app works without it^).
  cd /d "%~dp0"
)

rem ---- 4. Run the converter tests ----
echo.
echo [..] Running tests (npm test)...
call npm test
if errorlevel 1 (
  echo [X] Tests failed. Scroll up for details.
  goto :fail
)

rem ---- 5. Build the Chrome extension (from the Firefox one; shipped with the app) ----
echo.
echo [..] Building the Chrome extension (npm run pack:chrome)...
call npm run pack:chrome
if errorlevel 1 (
  echo [X] Couldn't build the Chrome extension.
  goto :fail
)

rem ---- 6. Build the installer ----
echo.
echo [..] Building the Windows installer (npm run dist)...
call npm run dist
if errorlevel 1 (
  echo [X] Build failed. Scroll up for the error.
  goto :fail
)

rem ---- 7. Pack the Firefox extension ----
echo.
echo [..] Packing the Firefox extension...
call npm run pack:ext
if errorlevel 1 echo [!] Couldn't pack the extension (the app build is fine).

rem ---- 8. Post it to GitHub Releases (build.bat release) ----
if defined RELEASE (
  echo.
  call node scripts\release.js
  if errorlevel 1 (
    echo [X] The release wasn't posted. Scroll up for why.
    goto :fail
  )
)

rem ---- Done ----
echo.
echo  =====================================
echo    Build complete!
echo  =====================================
for %%f in ("dist\*.exe") do echo    Installer: %%~ff
if exist "dist\nabbit-firefox.xpi" echo    Firefox extension: %~dp0dist\nabbit-firefox.xpi
if exist "dist\nabbit-chrome.zip" echo    Chrome extension: %~dp0dist\nabbit-chrome.zip
echo.
if defined RELEASE exit /b 0
if exist dist start "" explorer "%~dp0dist"
pause
exit /b 0

:fail
echo.
echo  Build did not finish.
if not defined RELEASE pause
exit /b 1
