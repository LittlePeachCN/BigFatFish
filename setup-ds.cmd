@echo off
setlocal
cd /d "%~dp0"
set "NODE_EXE=node"
set "NPM_CMD=npm.cmd"
if exist "%~dp0runtime\node\node.exe" set "NODE_EXE=%~dp0runtime\node\node.exe"
if exist "%~dp0runtime\node\npm.cmd" set "NPM_CMD=%~dp0runtime\node\npm.cmd"
if exist node_modules\@honeybbq\teamspeak if exist node_modules\opus-decoder if exist node_modules\sherpa-onnx-node goto kws
call "%NPM_CMD%" install --no-audit --no-fund --ignore-scripts
if errorlevel 1 goto fail
:kws
set "name=sherpa-onnx-kws-zipformer-wenetspeech-3.3M-2024-01-01"
if exist "%name%\tokens.txt" goto verify
curl.exe -fL --retry 2 -C - -o fish-kws.tar.bz2 "https://github.com/k2-fsa/sherpa-onnx/releases/download/kws-models/%name%.tar.bz2"
if errorlevel 1 goto fail
tar.exe -xf fish-kws.tar.bz2
if errorlevel 1 goto fail
:verify
"%NODE_EXE%" main.mjs check
if errorlevel 1 goto fail
echo OK
pause
exit /b 0
:fail
echo Failed. Check network and files.
pause
exit /b 1
