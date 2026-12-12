@echo off
rem Compila binpad.exe (el botón central de cualquier mando: con un toque vuelve a Playnido) con el csc de .NET Framework 4.8 de Windows.
setlocal
set FW=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319
cd /d "%~dp0"
if not exist bin mkdir bin
"%FW%\csc.exe" /nologo /target:exe /codepage:65001 /optimize+ /platform:x64 /out:bin\pad.exe /r:System.dll /r:System.Core.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:"%FW%\WPF\UIAutomationClient.dll" /r:"%FW%\WPF\UIAutomationTypes.dll" /r:"%FW%\WPF\WindowsBase.dll" Pad.cs PadHub.cs CeStubs.cs AutoPlay.cs Apps.cs Nav.cs Consola.cs SinBordes.cs Info.cs
if errorlevel 1 (echo *** ERROR de compilacion *** & exit /b 1)
echo OK bin\pad.exe
