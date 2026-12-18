@echo off
rem Pede os dados do Mercado Livre pela API neste computador e envia para o GitHub.
rem
rem   rodar-local.cmd            rodada do dia (ranking so na segunda e na terca)
rem   rodar-local.cmd ranking    rodada completa, com o ranking agora
rem   rodar-local.cmd links      so importa os links colados
rem
rem O resultado fica em logs\rodar-local.log.
rem Trava: as duas tarefas (esta e verificar-links.cmd) seguram logs\trava.lock aberto
rem enquanto rodam, entao nunca rodam juntas. Esta espera a outra terminar (ate 10 min);
rem verificar-links.cmd, que roda a cada 30 min, sai sem fazer nada se a trava estiver ocupada.
rem Esperas e desistencias ficam em logs\trava.log.
rem
rem Codigo de saida: 0 deu certo; 1 nao sincronizou com o GitHub; 2 algum script falhou;
rem 3 desistiu porque a outra tarefa nao terminou. O Agendador mostra esse codigo.
chcp 65001 >nul
cd /d "%~dp0.."
if not exist logs mkdir logs

rem Chamado por verificar-links.cmd, que ja segura a trava.
if "%PECHINCAR_TRAVA%"=="1" goto ja_travado

set ESPERAS=0
:pegar_trava
set COMECOU=
set RESULTADO=
(call :com_trava %1) 9>"logs\trava.lock" 2>nul
if defined COMECOU exit /b %RESULTADO%
set /a ESPERAS+=1
if %ESPERAS% gtr 20 (
  >>"logs\trava.log" echo %date% %time% rodar-local %1: desisti, a outra tarefa ainda esta rodando depois de 10 min
  exit /b 3
)
>>"logs\trava.log" echo %date% %time% rodar-local %1: trava ocupada pela outra tarefa, espero 30 s ^(espera %ESPERAS% de 20^)
powershell -NoProfile -Command "Start-Sleep -Seconds 30"
goto pegar_trava

:com_trava
set COMECOU=1
set PECHINCAR_TRAVA=1
call :rodar %1 >>"logs\rodar-local.log" 2>&1
set RESULTADO=%errorlevel%
set PECHINCAR_TRAVA=
exit /b %RESULTADO%

:ja_travado
call :rodar %1 >>"logs\rodar-local.log" 2>&1
exit /b %errorlevel%

:rodar
set GIT_TERMINAL_PROMPT=0
set GCM_INTERACTIVE=never
set SO_O_QUE_FALHOU=
set FALHOU_SCRIPT=
rem Leitura de paginas do Mercado Livre (HTML do ranking e dos produtos): DESLIGADA.
rem O guia de boas praticas do DevCenter proibe web crawling; os dados vem so da API oficial.
rem Nao mude para 1 sem autorizacao por escrito do Mercado Livre.
set LER_PAGINAS_ML=0
echo.
echo ==== %date% %time% %1

call :puxar
if errorlevel 1 goto falhou

rem Os links colados entram antes do ranking: a ordem deles segue a lista
rem PRECISA-DE-LINK.txt do aviso, e o ranking novo reescreve essa lista.
node scripts/importar-links.js
if errorlevel 1 set FALHOU_SCRIPT=%FALHOU_SCRIPT% importar-links
if "%1"=="links" goto enviar
if "%1"=="ranking" goto ranking
for /f %%d in ('powershell -NoProfile -Command "[int](Get-Date).DayOfWeek"') do set DIA=%%d
if "%DIA%"=="1" goto ranking
if not "%DIA%"=="2" goto dados
set SO_O_QUE_FALHOU=1

:ranking
node scripts/buscar-mais-vendidos.js
if errorlevel 1 set FALHOU_SCRIPT=%FALHOU_SCRIPT% buscar-mais-vendidos

:dados
node scripts/atualizar-dados.js
if errorlevel 1 set FALHOU_SCRIPT=%FALHOU_SCRIPT% atualizar-dados

:enviar
git add dados PRECISA-DE-LINK.txt LINKS-GERADOS.txt
git diff --staged --quiet -- dados PRECISA-DE-LINK.txt LINKS-GERADOS.txt
if errorlevel 1 git commit -q -m "Dados atualizados no computador" -- dados PRECISA-DE-LINK.txt LINKS-GERADOS.txt
git push
if not errorlevel 1 goto pronto
call :puxar
if errorlevel 1 goto falhou
git push
if errorlevel 1 goto falhou

:pronto
if defined FALHOU_SCRIPT goto falhou_script
echo ---- terminou %time%
exit /b 0

:falhou_script
echo ---- ERRO: falhou:%FALHOU_SCRIPT% %time%
exit /b 2

:falhou
echo ---- ERRO: nao consegui sincronizar com o GitHub %time%
exit /b 1

rem git pull com ate 3 novas tentativas, 30 s entre elas.
rem Se o mesmo trecho mudou nos dois lados, fica o que esta no GitHub (links recem-colados).
:puxar
set TENTATIVA=1
:puxar_de_novo
git pull --rebase --autostash -X ours
if not errorlevel 1 exit /b 0
git rebase --abort 2>nul
if %TENTATIVA% geq 4 (
  echo ! git pull falhou 4 vezes. Desisti.
  exit /b 1
)
echo ! git pull falhou ^(tentativa %TENTATIVA% de 4^). Nova tentativa em 30 s.
set /a TENTATIVA+=1
powershell -NoProfile -Command "Start-Sleep -Seconds 30"
goto puxar_de_novo
