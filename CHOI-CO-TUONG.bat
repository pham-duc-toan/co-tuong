@echo off
chcp 65001 >nul
title Co Tuong - Pikafish
cd /d "%~dp0"
where node >nul 2>nul
if %errorlevel%==0 (
  node server.js
  goto :eof
)
where python >nul 2>nul
if %errorlevel%==0 (
  echo Dang chay bang Python tai http://localhost:8765/
  start "" "http://localhost:8765/"
  python -m http.server 8765
  goto :eof
)
echo Khong tim thay Node.js hay Python - mo truc tiep file (engine ban nhe).
start "" "%~dp0index.html"
pause
