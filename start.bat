@echo off
chcp 65001 >nul
cd /d "%~dp0"
where py >nul 2>nul
if %errorlevel%==0 (
    py -3 x.py
    goto :eof
)
where python >nul 2>nul
if %errorlevel%==0 (
    python x.py
    goto :eof
)
echo Python 3 не найден. Установите Python 3 и включите его в PATH.
pause
