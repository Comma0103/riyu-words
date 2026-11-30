@echo off
cd /d "%~dp0"
where pythonw.exe >nul 2>&1
if errorlevel 1 (
    python launcher.py
) else (
    start "" pythonw launcher.py
)
