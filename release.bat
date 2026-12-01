@echo off
rem Builds Nabbit and posts it to GitHub Releases, no questions asked: double-click this.
rem (The same as "build.bat release"; the notes come from CHANGELOG.md, see scripts\release.js.)
call "%~dp0build.bat" release
if errorlevel 1 pause
