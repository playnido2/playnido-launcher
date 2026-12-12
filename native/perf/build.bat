@echo off
rem Compila bin\perf.exe (rendimiento para el menú rápido: límite y contador de FPS, CPU, GPU, RAM y temperaturas) con el csc de .NET Framework 4.8.
setlocal
set FW=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319
cd /d "%~dp0"
if not exist bin mkdir bin
"%FW%\csc.exe" /nologo /target:exe /codepage:65001 /optimize+ /platform:x64 /out:bin\perf.exe /r:System.dll /r:System.Core.dll /r:System.Management.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:System.Web.Extensions.dll Perf.cs NvProf.cs AmdX.cs Info.cs
if errorlevel 1 (echo *** ERROR de compilacion *** & exit /b 1)
echo OK bin\perf.exe
