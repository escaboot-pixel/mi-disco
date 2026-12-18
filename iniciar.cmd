@echo off
title MI DISCO
cd /d "%~dp0"
echo Iniciando MI DISCO...
echo.
node server.js
echo.
echo El servidor se detuvo. Presiona una tecla para cerrar.
pause > nul
