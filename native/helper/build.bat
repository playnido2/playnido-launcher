@echo off
rem Compila bin\nxhelper.exe (ventanas, barra de tareas y programas abiertos: antes, tres PowerShell de ~70 MB) con el csc de .NET Framework 4.8.
rem El C# de las ventanas y la barra sale de lib\winwatch.js y lib\taskbar.js (gen.js): el codigo esta en un solo sitio.
setlocal
set FW=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319
cd /d "%~dp0"
node gen.js
if errorlevel 1 (echo *** ERROR en gen.js *** & exit /b 1)
if not exist bin mkdir bin
"%FW%\csc.exe" /nologo /target:exe /codepage:65001 /optimize+ /platform:x64 /out:bin\nxhelper.exe /r:System.dll /r:System.Core.dll Helper.cs ww.gen.cs tb.gen.cs Info.cs
if errorlevel 1 (echo *** ERROR de compilacion *** & exit /b 1)
echo OK bin\nxhelper.exe
