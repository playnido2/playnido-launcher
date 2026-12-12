@echo off
rem Compila bin\PlaynidoSetup.exe (el instalador de la web) con el csc de .NET Framework 4.8 de Windows.
setlocal
set FW=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319
cd /d "%~dp0"
if not exist bin mkdir bin
"%FW%\csc.exe" /nologo /target:winexe /codepage:65001 /optimize+ /platform:anycpu /out:bin\PlaynidoSetup.exe /win32icon:..\..\assets\icon.ico /r:System.dll /r:System.Management.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll Setup.cs
if errorlevel 1 (echo *** ERROR de compilacion *** & exit /b 1)
echo OK bin\PlaynidoSetup.exe
