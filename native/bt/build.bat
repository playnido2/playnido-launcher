@echo off
rem Compila bin\bt.exe (el ayudante Bluetooth de Playnido) con el csc de .NET Framework 4.8 que trae Windows: nada que instalar.
setlocal
set FW=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319
set WINMD=%WINDIR%\System32\WinMetadata
cd /d "%~dp0"
if not exist bin mkdir bin
"%FW%\csc.exe" /nologo /target:exe /codepage:65001 /optimize+ /out:bin\bt.exe ^
  /r:System.dll /r:System.Core.dll /r:"%FW%\System.Web.Extensions.dll" ^
  /r:"%FW%\System.Runtime.dll" /r:"%FW%\System.Runtime.InteropServices.WindowsRuntime.dll" ^
  /r:"%WINMD%\Windows.Foundation.winmd" /r:"%WINMD%\Windows.Devices.winmd" /r:"%WINMD%\Windows.Media.winmd" ^
  BtNativo.cs Host.cs
if errorlevel 1 (echo *** ERROR de compilacion *** & exit /b 1)
echo OK bin\bt.exe
