@echo off
setlocal EnableExtensions
chcp 65001 >nul
title Lumiera RP - Install LIVE ADMIN bridge

set "PANEL_ROOT=%~dp0"
set "SERVER_ROOT=E:\Lumiera RP"

echo.
echo  LUMIERA RP - УСТАНОВКА ИГРОВОГО МОСТА LIVE ADMIN
echo.

set /p "INPUT_ROOT=Путь к корню сервера [E:\Lumiera RP]: "
if not "%INPUT_ROOT%"=="" set "SERVER_ROOT=%INPUT_ROOT%"

set "RESOURCE=%SERVER_ROOT%\dotnet\resources\NeptuneEvo"
set "SOURCE=%PANEL_ROOT%server-addon\WebAdminBridge.cs"
set "TARGET=%RESOURCE%\WebAdminBridge.cs"
set "BRIDGE_URL=http://127.0.0.1:8787/"

if not exist "%SOURCE%" (
  echo [ОШИБКА] Не найден файл:
  echo %SOURCE%
  pause
  exit /b 1
)

if not exist "%RESOURCE%\NeptuneEvo.csproj" (
  echo [ОШИБКА] Не найден NeptuneEvo.csproj:
  echo %RESOURCE%
  echo Проверь путь к корню сервера.
  pause
  exit /b 1
)

if not exist "%SERVER_ROOT%\settings\adminWebApi.json" (
  echo [ОШИБКА] Не найдена settings\adminWebApi.json.
  echo Сначала запусти SETUP_LUMIERA_ADMIN.bat и заверши настройку.
  pause
  exit /b 1
)

tasklist /FI "IMAGENAME eq ragemp-server.exe" | find /I "ragemp-server.exe" >nul
if not errorlevel 1 (
  echo [ОШИБКА] Игровой сервер ragemp-server.exe ещё запущен.
  echo Останови сервер перед сборкой, иначе DLL может быть заблокирована.
  pause
  exit /b 1
)

if exist "%TARGET%" copy /y "%TARGET%" "%TARGET%.backup" >nul

copy /y "%SOURCE%" "%TARGET%" >nul
if errorlevel 1 (
  echo [ОШИБКА] Не удалось скопировать WebAdminBridge.cs.
  pause
  exit /b 1
)

echo [OK] WebAdminBridge.cs скопирован.
echo.
echo Проверка разрешения Windows HTTP.sys...
netsh http show urlacl url=%BRIDGE_URL% 2>nul | findstr /i /c:"%USERNAME%" >nul
if errorlevel 1 (
  netsh http add urlacl url=%BRIDGE_URL% user="%USERDOMAIN%\%USERNAME%" >nul 2>&1
  if errorlevel 1 (
    echo [ОШИБКА] Windows не разрешила зарезервировать локальный URL.
    echo Закрой это окно, запусти INSTALL_SERVER_BRIDGE.bat от имени администратора
    echo и повтори установку.
    pause
    exit /b 1
  )
)

echo.
echo Сборка NeptuneEvo (Debug)...
dotnet build "%RESOURCE%\NeptuneEvo.csproj" -c Debug
if errorlevel 1 (
  echo.
  echo [ОШИБКА] Сборка завершилась с ошибкой. Исходник моста оставлен на месте.
  echo Пришли полный текст ошибки сборки.
  pause
  exit /b 1
)

echo.
echo [ГОТОВО] Мост собран.
echo Перезапусти RAGE:MP сервер, затем открой LIVE ADMIN в панели.
echo Игровой сервер и панель должны работать на одном компьютере.
pause
