@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js 24 LTS from https://nodejs.org/ first. & pause & exit /b 1)
npm ci || (echo Dependency install failed. & pause & exit /b 1)
npm run build || (echo Build failed. & pause & exit /b 1)
echo Open http://127.0.0.1:8787/ in your browser after the server starts.
npm run preview
pause
