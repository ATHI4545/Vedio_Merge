@echo off
cd /d "%~dp0"
echo Starting BoardPrep 360 Intro Merger...
start "" http://localhost:3000
node server.js
pause
