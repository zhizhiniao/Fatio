@echo off
setlocal
cd /d "%~dp0" || exit /b 1
node "scripts\radar-trial.cjs"
if errorlevel 1 pause
