@echo off
title Radiance Lighting System
cd /d "%~dp0"

rem Find Python: the "py" launcher first, then "python".
set "PY="
where py >nul 2>nul && set "PY=py -3"
if not defined PY (
    where python >nul 2>nul && set "PY=python"
)
if not defined PY (
    echo Python 3.10 or newer was not found.
    echo Install it from https://www.python.org/downloads/ and tick "Add python.exe to PATH".
    pause
    exit /b 1
)

%PY% -c "import fastapi, uvicorn" >nul 2>nul
if errorlevel 1 (
    echo Installing required packages ...
    %PY% -m pip install -r requirements.txt
    if errorlevel 1 (
        echo Package install failed. Check your internet connection and try again.
        pause
        exit /b 1
    )
)

echo Starting Radiance Lighting System on http://localhost:5000 ...
%PY% app.py
pause
