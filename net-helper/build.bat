@echo off
rem Builds Nabbit's built-in Tailscale helper (Settings -> Remote access) into ..\bin\nabbit-net.exe.
rem Needs Go (free): winget install GoLang.Go   (then open a new window and run this again)
rem Everything it does is also written to net-helper\build-log.txt.
setlocal
cd /d "%~dp0"
set LOG=%~dp0build-log.txt
echo Nabbit net-helper build %DATE% %TIME% > "%LOG%"
where go >nul 2>&1 || (echo [X] Go isn't installed. Run: winget install GoLang.Go  then open a new window and run this again. & echo Go not found >> "%LOG%" & exit /b 1)
go version >> "%LOG%" 2>&1
echo [..] Getting Tailscale's library (first time only, can take a few minutes)...
go get tailscale.com@latest >> "%LOG%" 2>&1 || goto fail
go mod tidy >> "%LOG%" 2>&1 || goto fail
echo [..] Building bin\nabbit-net.exe...
set CGO_ENABLED=0
go build -trimpath -ldflags "-s -w" -o ..\bin\nabbit-net.exe . >> "%LOG%" 2>&1 || goto fail
echo [OK] Built bin\nabbit-net.exe. Restart Nabbit, then Settings -^> Remote access.
echo OK >> "%LOG%"
exit /b 0
:fail
echo [X] The build failed. What went wrong is in net-helper\build-log.txt:
type "%LOG%"
exit /b 1
