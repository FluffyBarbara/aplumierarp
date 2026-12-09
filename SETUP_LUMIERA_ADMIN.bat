@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 18 или новее не установлен.
  pause
  exit /b 1
)
node "%~dp0backend\setup.js" "E:\Lumiera RP"
pause
