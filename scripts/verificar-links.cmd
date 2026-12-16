@echo off
rem Roda a cada 30 minutos: se houver links colados em LINKS-GERADOS.txt no GitHub, importa.
rem Conteudo que ja foi tentado nao e tentado de novo aqui; a rodada do dia cuida do que sobrou.
cd /d "%~dp0.."
if not exist logs mkdir logs
set GIT_TERMINAL_PROMPT=0
set GCM_INTERACTIVE=never
git fetch -q origin main
if errorlevel 1 exit /b 1
git show origin/main:LINKS-GERADOS.txt | findstr /r "[a-zA-Z]" >nul
if errorlevel 1 exit /b 0
set VERSAO=
set TENTADA=
for /f %%v in ('git rev-parse origin/main:LINKS-GERADOS.txt') do set VERSAO=%%v
if exist logs\links-tentados.txt set /p TENTADA=<logs\links-tentados.txt
if "%VERSAO%"=="%TENTADA%" exit /b 0
call "%~dp0rodar-local.cmd" links
if errorlevel 1 exit /b 1
>logs\links-tentados.txt echo %VERSAO%
