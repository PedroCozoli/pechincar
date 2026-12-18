' Roda um .cmd sem abrir janela, espera terminar e devolve o codigo de saida dele.
' Usado pelo Agendador de Tarefas (o conhost --headless perdia o codigo de erro).
'   wscript.exe //B //Nologo sem-janela.vbs "C:\...\rodar-local.cmd" [argumento]
Dim args, linha, i
Set args = WScript.Arguments
If args.Count = 0 Then WScript.Quit 9
linha = "cmd.exe /d /c """"" & args(0) & """"
For i = 1 To args.Count - 1
  linha = linha & " " & args(i)
Next
linha = linha & """"
WScript.Quit CreateObject("WScript.Shell").Run(linha, 0, True)
