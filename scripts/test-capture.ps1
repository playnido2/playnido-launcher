$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$target = Join-Path ([IO.Path]::GetTempPath()) ('pn-capture-' + [Guid]::NewGuid().ToString() + '.exe')
Push-Location (Join-Path $root 'native/capfix/fuente-ce')
try {
    & "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /unsafe /platform:x64 /optimize+ /codepage:65001 /target:exe "/out:$target" /main:ConsoleEnhancer.Motor.CaptureTest /r:System.dll /r:System.Core.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll '/recurse:src\Motor\*.cs' src\Version.cs "$PSScriptRoot\test-capture.cs"
    if ($LASTEXITCODE) {throw 'No se pudo compilar el banco de pruebas'}
    & $target
    if ($LASTEXITCODE) {throw 'Fallo en el motor de captura'}
} finally {
    Pop-Location
    if (Test-Path -LiteralPath $target) {Remove-Item -LiteralPath $target}
}
