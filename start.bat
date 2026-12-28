@echo off
rem Runs Nabbit from this folder (development mode).
rem First it gets the newest version from GitHub (git pull). It only ever downloads, and only when
rem nothing of yours is in the way: offline, no git, or files you've changed, and it just starts.
rem Edits to these files show up with Ctrl+R. The installed app in dist\ never changes
rem until you rebuild it with build.bat.
title Nabbit (dev)
cd /d "%~dp0"
if "%~1"=="pulled" goto :pulled
if not exist .git goto :run
git --version >nul 2>nul
if errorlevel 1 goto :run
set "OLD=none"
for /f %%r in ('git rev-parse HEAD 2^>nul') do set "OLD=%%r"
set "GIT_TERMINAL_PROMPT=0"
echo Looking for updates...
rem The pull can replace this very file while it runs, so these lines are read in one go and then the
rem (new) file starts over from the top.
(
  git -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=8 pull --ff-only --quiet
  if errorlevel 1 echo Couldn't update, so this is the version you had. The reason is above.
  "%~f0" pulled %OLD%
)

:pulled
rem New versions of the parts Nabbit is built with (Electron and so on): installed when their list changed.
if "%~2"=="" goto :run
if "%~2"=="none" goto :run
git diff --quiet %~2 HEAD -- package-lock.json 2>nul
if not errorlevel 1 goto :run
if not exist node_modules goto :run
echo Updating dependencies...
call npm install --no-save
if errorlevel 1 goto :fail

:run
if not exist node_modules (
  echo Installing dependencies...
  call npm install || goto :fail
)
if not exist bin\yt-dlp.exe (
  call npm run setup || goto :fail
)
call npm start
exit /b 0

:fail
echo.
echo Something went wrong. Scroll up for the error.
pause
exit /b 1
