@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 18 или новее не найден.
  echo Установи Node.js, затем запусти этот файл повторно.
  pause
  exit /b 1
)
if not exist "backend\instance-config.json" (
  echo Не найдена конфигурация панели.
  echo Сначала запусти SETUP_LUMIERA_ADMIN.bat.
  pause
  exit /b 1
)
node backend\server.js
pause
