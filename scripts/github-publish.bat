@echo off
rem Puts Nabbit on GitHub: makes this folder a git repository, commits everything .gitignore allows,
rem creates a PRIVATE repository on your account and pushes. Needs Git and the GitHub CLI (gh).
rem Usage: scripts\github-publish.bat [name] [public]
setlocal
cd /d "%~dp0.."
set NAME=%~1
if "%NAME%"=="" set NAME=nabbit
set VIS=--private
if /i "%~2"=="public" set VIS=--public

where git >nul 2>nul || (echo Git isn't installed: winget install Git.Git & goto :end)
where gh  >nul 2>nul || (echo The GitHub CLI isn't installed: winget install GitHub.cli & goto :end)
gh auth status >nul 2>nul || gh auth login --web || goto :end

if not exist .git (
  git init -b main || goto :end
)
git add -A || goto :end
git diff --cached --quiet && (echo Nothing new to commit.) || git commit -m "Nabbit: download, convert, trim and compress media" || goto :end

git remote get-url origin >nul 2>nul
if errorlevel 1 (
  gh repo create %NAME% %VIS% --source . --remote origin --push --description "Download, convert, trim and compress your media, all from one window." || goto :end
) else (
  rem Changes made on GitHub since: brought in first, yours go on top, then pushed. Never forced.
  git pull --rebase origin main
  if errorlevel 1 (
    git rebase --abort >nul 2>nul
    echo.
    echo GitHub has changes that clash with yours ^(the same lines edited in both^). Nothing was pushed.
    echo Run "git pull --rebase origin main" here, fix the files it lists, then run this again.
    goto :end
  )
  git push -u origin main || goto :end
)
echo.
gh repo view --web >nul 2>nul
echo Done.
:end
pause
