param([switch]$PruebaMenuNido, [switch]$PruebaPanelNido, [switch]$PruebaPerfilNido, [switch]$PruebaDeteccionNido)
$ErrorActionPreference="Stop"
$root=Split-Path $PSScriptRoot
$exe=Join-Path $root "native\capfix\bin\ConsoleEnhancer.exe"
$FW = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319"
$csc = Join-Path $FW 'csc.exe'
$WINMD = "$env:WINDIR\System32\WinMetadata"
$targetArgs = @('/target:winexe')
$testSource = @()
$seleccionadas = @(@($PruebaMenuNido,$PruebaPanelNido,$PruebaPerfilNido,$PruebaDeteccionNido) | Where-Object { $_ })
$prueba = $seleccionadas.Count -gt 0
if ($seleccionadas.Count -gt 1) { throw 'Selecciona una prueba por ejecución.' }
if ($prueba) {
    $exe = Join-Path ([IO.Path]::GetTempPath()) ('pn-nido-menu-'+[Guid]::NewGuid().ToString()+'.exe')
    $targetArgs = @('/target:exe','/main:ConsoleEnhancer.PruebaMenuNido')
    $testSource = @(Join-Path $PSScriptRoot 'test-nido-menu.cs')
    if ($PruebaDeteccionNido) {
        $targetArgs = @('/target:exe','/main:ConsoleEnhancer.PruebaDeteccionNido')
        $testSource = @(Join-Path $PSScriptRoot 'test-deteccion-nido.cs')
    } elseif ($PruebaPanelNido) {
        $targetArgs = @('/target:exe','/main:ConsoleEnhancer.PruebaPanelNido')
        $testSource = @(Join-Path $PSScriptRoot 'test-panel-nido.cs')
    } elseif ($PruebaPerfilNido) {
        $targetArgs = @('/target:exe','/main:ConsoleEnhancer.TrayApp')
        $testSource = @(Join-Path $PSScriptRoot 'test-cambio-fg.cs')
    }
}
Push-Location (Join-Path $root "native\capfix\fuente-ce")
try {
    $sale = & $csc /nologo @targetArgs /codepage:65001 /optimize+ "/out:$exe" `
      /win32icon:resources\prisma.ico /win32manifest:resources\app.manifest '/resource:resources\prisma.ico,Prisma.ico' '/resource:resources\titulos-nido.txt,TitulosNido.txt' `
      /r:System.dll /r:System.Core.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:System.Xml.dll /r:System.Management.dll `
      "/r:$FW\System.Web.Extensions.dll" "/r:$FW\System.IO.Compression.dll" "/r:$FW\System.IO.Compression.FileSystem.dll" `
      "/r:$FW\WPF\UIAutomationClient.dll" "/r:$FW\WPF\UIAutomationTypes.dll" "/r:$FW\WPF\WindowsBase.dll" `
      /r:System.Security.dll "/r:$FW\System.Runtime.dll" "/r:$FW\System.Runtime.InteropServices.WindowsRuntime.dll" `
      "/r:$WINMD\Windows.Foundation.winmd" "/r:$WINMD\Windows.Devices.winmd" "/r:$WINMD\Windows.Media.winmd" `
      src\Lanzador\*.cs src\Deteccion\*.cs src\Version.cs @testSource
    $err = $LASTEXITCODE
    if ($prueba -and $err -eq 0) {
        if ($PruebaPanelNido -or $PruebaPerfilNido) {
            $anterior = $env:CE_PC_DIR
            $env:CE_PC_DIR = Join-Path ([IO.Path]::GetTempPath()) ('pn-perfil-nido-'+[Guid]::NewGuid().ToString('N'))
            try { & $exe "--datos=$env:CE_PC_DIR" } finally { $env:CE_PC_DIR = $anterior }
        } else { & $exe }
        if ($LASTEXITCODE) {throw 'Fallo en las pruebas de la capturadora'}
    } elseif ($err -eq 0) {
        $motor=Join-Path $root "native\capfix\bin\ConsoleEnhancerEngine.exe"
        $sale = & $csc /nologo /unsafe /platform:x64 /optimize+ /codepage:65001 /target:winexe "/out:$motor" `
          /win32icon:resources\prisma.ico /win32manifest:resources\engine.manifest '/resource:resources\prisma.ico,Prisma.ico' `
          /r:System.dll /r:System.Core.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll `
          '/recurse:src\Motor\*.cs' src\Version.cs
        $err = $LASTEXITCODE
    }
} finally {
    Pop-Location
    if ($prueba -and (Test-Path -LiteralPath $exe)) {Remove-Item -LiteralPath $exe}
}
if ($err) { $sale; throw "Error de compilacion $err" }
