@echo off
setlocal
set "NODE_EXE=node"
set "NPM_CMD=npm.cmd"
if exist "%~dp0runtime\node\node.exe" set "NODE_EXE=%~dp0runtime\node\node.exe"
if exist "%~dp0runtime\node\npm.cmd" set "NPM_CMD=%~dp0runtime\node\npm.cmd"
cd /d "%~dp0web-engine"
if not exist package-lock.json goto failed
call "%NPM_CMD%" ci --ignore-scripts --no-fund --no-audit
if errorlevel 1 goto failed
"%NODE_EXE%" -e "const pw=require('playwright-core');(async()=>{const b=await pw.chromium.launch({channel:'msedge',headless:true,chromiumSandbox:true});await b.close()})().catch(()=>process.exit(1))"
if errorlevel 1 goto failed
echo Edge and Playwright are ready. Enable dynamic pages and reconnect.
pause
exit /b 0
:failed
echo Check npm connectivity, Node.js and Microsoft Edge. Static reading is still available.
pause
exit /b 1
