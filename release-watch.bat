@echo off
title Nabbit release watcher
rem Leave this running: it builds and posts a release whenever .nabbit-release appears in this folder
rem (so a release can be started from elsewhere, with no one at the keyboard). See scripts\release-watch.js.
cd /d "%~dp0"
node scripts\release-watch.js
pause
