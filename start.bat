@echo off
rem Runs Nabbit from this folder (development mode).
rem Edits to these files show up with Ctrl+R. The installed app in dist\ never changes
rem until you rebuild it with build.bat.
title Nabbit (dev)
cd /d "%~dp0"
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
