@echo off
chcp 65001 >nul
title Lumiera RP - Firebase Bridge
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0INSTALL_FIREBASE_BRIDGE.ps1"
pause
