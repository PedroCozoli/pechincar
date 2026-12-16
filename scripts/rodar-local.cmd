@echo off
rem Le o Mercado Livre neste computador e envia os dados para o GitHub.
rem
rem   rodar-local.cmd            rodada do dia (ranking so na segunda e na terca)
rem   rodar-local.cmd ranking    rodada completa, com o ranking agora
rem   rodar-local.cmd links      so importa os links colados
rem
rem O resultado fica em logs\rodar-local.log. Enquanto uma rodada escreve no log,
rem outra nao consegue abri-lo: e isso que impede duas rodadas ao mesmo tempo.
chcp 65001 >nul
cd /d "%~dp0.."
if not exist logs mkdir logs
set COMECOU=
call :rodar %1 >>"logs\rodar-local.log" 2>&1
if not defined COMECOU exit /b 1
exit /b %errorlevel%

:rodar
set COMECOU=1
set GIT_TERMINAL_PROMPT=0
set GCM_INTERACTIVE=never
set SO_O_QUE_FALHOU=
echo.
echo ==== %date% %time% %1

rem Se o mesmo trecho mudou nos dois lados, fica o que esta no GitHub (links recem-colados).
git pull --rebase --autostash -X ours
if errorlevel 1 goto falhou

if "%1"=="links" goto links
if "%1"=="ranking" goto ranking
for /f %%d in ('powershell -NoProfile -Command "[int](Get-Date).DayOfWeek"') do set DIA=%%d
if "%DIA%"=="1" goto ranking
if not "%DIA%"=="2" goto links
set SO_O_QUE_FALHOU=1

:ranking
node scripts/buscar-mais-vendidos.js

:links
node scripts/importar-links.js
if "%1"=="links" goto enviar
node scripts/atualizar-dados.js

:enviar
git add dados PRECISA-DE-LINK.txt LINKS-GERADOS.txt
git diff --staged --quiet -- dados PRECISA-DE-LINK.txt LINKS-GERADOS.txt
if errorlevel 1 git commit -q -m "Dados atualizados no computador" -- dados PRECISA-DE-LINK.txt LINKS-GERADOS.txt
git push
if not errorlevel 1 goto pronto
git pull --rebase --autostash -X ours
if errorlevel 1 goto falhou
git push
if errorlevel 1 goto falhou

:pronto
echo ---- terminou %time%
exit /b 0

:falhou
git rebase --abort 2>nul
echo ---- ERRO: nao consegui sincronizar com o GitHub %time%
exit /b 1
