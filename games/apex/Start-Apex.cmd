@echo off
cd /d "%~dp0..\.."
node ./node_modules/vite/bin/vite.js --config games/apex/vite.config.mjs --host 127.0.0.1 --port 4332 --open /region.html
if errorlevel 1 pause
