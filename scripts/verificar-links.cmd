@echo off
rem Roda a cada 30 minutos: se houver links colados em LINKS-GERADOS.txt no GitHub, importa.
rem Conteudo que ja foi tentado nao e tentado de novo aqui; a rodada do dia cuida do que sobrou.
rem
rem Trava: se a rodada do dia (rodar-local.cmd) estiver rodando, sai sem fazer nada
rem (anota em logs\trava.log); daqui a 30 min tenta de novo.
chcp 65001 >nul
cd /d "%~dp0.."
if not exist logs mkdir logs
set COMECOU=
set RESULTADO=
(call :com_trava) 9>"logs\trava.lock" 2>nul
if defined COMECOU exit /b %RESULTADO%
>>"logs\trava.log" echo %date% %time% verificar-links: trava ocupada pela rodada do dia, sai sem fazer nada
exit /b 0

:com_trava
set COMECOU=1
set PECHINCAR_TRAVA=1
call :verificar
set RESULTADO=%errorlevel%
set PECHINCAR_TRAVA=
exit /b %RESULTADO%

:verificar
set GIT_TERMINAL_PROMPT=0
set GCM_INTERACTIVE=never
git fetch -q origin main
if errorlevel 1 (
  >>"logs\rodar-local.log" echo %date% %time% verificar-links: ERRO no git fetch
  exit /b 1
)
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
exit /b 0
