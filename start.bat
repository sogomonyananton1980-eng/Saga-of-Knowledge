@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"

node -e "process.exit(process.versions.node.split('.')[0] === '24' ? 0 : 1)"
if errorlevel 1 (
    echo Требуется Node.js 24 LTS. Установи его и снова открой start.bat.
    pause
    exit /b 1
)

node -e "require('@libsql/client').createClient({url:'file::memory:'}).close()" >nul 2>&1
if errorlevel 1 (
    if /i "%~1"=="--offline" (
        echo Зависимости не установлены. Один раз запусти start.bat с интернетом.
        pause
        exit /b 1
    )
    call npm.cmd ci --no-audit --no-fund
    if errorlevel 1 (
        pause
        exit /b 1
    )
)

node scripts\start-local.mjs %*
if errorlevel 1 (
    pause
    exit /b 1
)
