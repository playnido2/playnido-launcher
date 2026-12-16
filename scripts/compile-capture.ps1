$ErrorActionPreference="Stop"
$root=Split-Path $PSScriptRoot
$exe=Join-Path $root "native\capfix\bin\ConsoleEnhancer.exe"
$FW = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319"
$csc = Join-Path $FW 'csc.exe'
$WINMD = "$env:WINDIR\System32\WinMetadata"
Push-Location (Join-Path $root "native\capfix\fuente-ce")
try {
    $sale = & $csc /nologo /target:winexe /codepage:65001 /optimize+ "/out:$exe" `
      /win32icon:resources\prisma.ico /win32manifest:resources\app.manifest '/resource:resources\prisma.ico,Prisma.ico' `
      /r:System.dll /r:System.Core.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:System.Xml.dll /r:System.Management.dll `
      "/r:$FW\System.Web.Extensions.dll" "/r:$FW\System.IO.Compression.dll" "/r:$FW\System.IO.Compression.FileSystem.dll" `
      "/r:$FW\WPF\UIAutomationClient.dll" "/r:$FW\WPF\UIAutomationTypes.dll" "/r:$FW\WPF\WindowsBase.dll" `
      /r:System.Security.dll "/r:$FW\System.Runtime.dll" "/r:$FW\System.Runtime.InteropServices.WindowsRuntime.dll" `
      "/r:$WINMD\Windows.Foundation.winmd" "/r:$WINMD\Windows.Devices.winmd" "/r:$WINMD\Windows.Media.winmd" `
      src\Lanzador\*.cs src\Deteccion\*.cs src\Version.cs
    $err = $LASTEXITCODE
    if ($err -eq 0) {
        $motor=Join-Path $root "native\capfix\bin\ConsoleEnhancerEngine.exe"
        $sale = & $csc /nologo /unsafe /platform:x64 /optimize+ /codepage:65001 /target:winexe "/out:$motor" `
          /win32icon:resources\prisma.ico /win32manifest:resources\engine.manifest '/resource:resources\prisma.ico,Prisma.ico' `
          /r:System.dll /r:System.Core.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll `
          '/recurse:src\Motor\*.cs' src\Version.cs
        $err = $LASTEXITCODE
    }
} finally { Pop-Location }
if ($err) { $sale; throw "Error de compilacion $err" }
