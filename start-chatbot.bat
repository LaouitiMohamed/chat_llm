@echo off
setlocal
cd /d "%~dp0"

if not exist node_modules (
  call npm install
)

start "ChatBot Server" /min cmd /k "npm start"
timeout /t 5 /nobreak >nul
start "" "http://localhost:3000"
