@echo off
rem Starts Dual in browser-app mode (no Electron needed). Close the Dual window to quit.
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is required: https://nodejs.org & pause & exit /b 1)
if not exist dist\index.html (echo Building... & call npm install --no-audit --no-fund && call npm run build || (pause & exit /b 1))
start "Dual" /min node electron\server.cjs
