# Windows x64 con .NET Framework 4.8 y, para las pruebas WARP, cl.exe y Windows SDK.
# Trabaja con copias locales de confianza y un perfil aislado.
param(
    [string]$ReferenceEngine = (Join-Path $PSScriptRoot '..\..\bin\ConsoleEnhancerEngine.exe.antes-nido8'),
    [string]$Engine = (Join-Path $PSScriptRoot '..\..\bin\ConsoleEnhancerEngine.exe'),
    [switch]$SkipWarp
)
$ErrorActionPreference = 'Stop'
$out = Join-Path ([IO.Path]::GetTempPath()) ('Enhanced-' + [Guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Path $out
Write-Output "Directorio de pruebas $out"
$previous = $env:CE_PC_DIR
try {
$fw="$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319";$wm="$env:WINDIR\System32\WinMetadata";
Push-Location (Join-Path $PSScriptRoot '..')
try {
 $common=@('/nologo','/warn:0','/optimize+','/codepage:65001','/target:exe','/win32icon:resources\prisma.ico','/resource:resources\prisma.ico,Prisma.ico','/r:System.dll','/r:System.Core.dll','/r:System.Drawing.dll','/r:System.Windows.Forms.dll')
 $libs=@('System.Web.Extensions.dll','System.IO.Compression.dll','System.IO.Compression.FileSystem.dll','WPF\UIAutomationClient.dll','WPF\UIAutomationTypes.dll','WPF\WindowsBase.dll','System.Runtime.dll','System.Runtime.InteropServices.WindowsRuntime.dll') | ForEach-Object { "/r:$fw\$_" }
 $win=@('Windows.Foundation.winmd','Windows.Devices.winmd','Windows.Media.winmd')|ForEach-Object {"/r:$wm\$_"}
 & "$fw\csc.exe" @common /main:ConsoleEnhancer.TrayApp "/out:$out\CaptureOptions.exe" /win32manifest:resources\app.manifest /r:System.Xml.dll /r:System.Management.dll /r:System.Security.dll @libs @win 'src\Lanzador\*.cs' 'src\Deteccion\*.cs' src\Version.cs tests\EnhancedOptions.cs
 if($LASTEXITCODE){throw 'Error al compilar lanzador'}
 $env:CE_PC_DIR=Join-Path $out "isolated-$([Guid]::NewGuid().ToString('N').Substring(0,8))"
 & "$out\CaptureOptions.exe" "--datos=$env:CE_PC_DIR"
 if ($LASTEXITCODE){throw 'native options failed'}
} finally {Pop-Location}

Push-Location (Join-Path $PSScriptRoot '..')
try {& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /warn:0 /unsafe /platform:x64 /optimize+ /codepage:65001 /target:exe /main:ConsoleEnhancer.Motor.Engine "/out:$out\EnhancedTests.exe" /r:System.dll /r:System.Core.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll '/recurse:src\Motor\*.cs' src\Version.cs tests\EnhancedTests.cs
if($LASTEXITCODE){throw 'compile failed'}
Push-Location $out
try { & '.\EnhancedTests.exe'; if($LASTEXITCODE){throw 'shader checks failed'} }finally{Pop-Location}
}finally{Pop-Location}
} finally { $env:CE_PC_DIR = $previous }
if ($SkipWarp) { return }

function Export-EnhancedShader([string] $exe, [string] $tag) {
 $asm=[Reflection.Assembly]::Load([IO.File]::ReadAllBytes((Resolve-Path -LiteralPath $exe).Path))
 $s=[Activator]::CreateInstance($asm.GetType('ConsoleEnhancer.Motor.Settings'))
 $engine=[Activator]::CreateInstance($asm.GetType('ConsoleEnhancer.Motor.Engine'),@($s,[IntPtr]::Zero,256,144))
 $flags=[Reflection.BindingFlags]'NonPublic,Instance'
 $fg=$engine.GetType().GetMethod('EfgFinSrc',$flags,$null,[type[]]@([bool]),$null).Invoke($engine,@($true))
 $sources=$engine.GetType().GetMethod('EfgLatSources',$flags).Invoke($engine,$null)
 $lat=$sources[2]
 $qsel=$asm.GetType('ConsoleEnhancer.Motor.EfgShaders').GetField('Sel').GetRawConstantValue()
 [IO.File]::WriteAllText("$out\$tag-qsel.hlsl",$qsel,[Text.UTF8Encoding]::new($false))
 $inject=$asm.GetType('ConsoleEnhancer.Motor.EfgNvShaders').GetField('Inject').GetRawConstantValue()
 [IO.File]::WriteAllText("$out\$tag-nv.hlsl",$inject,[Text.UTF8Encoding]::new($false))
 foreach($name in 'Prep','Down','Height','MvCoarse','MvFine','Trace','Sobel','Atrous','Accum','Dilate','Filter','Flat','Estab','Comp') {
    $shader=$asm.GetType('ConsoleEnhancer.Motor.RtShaders').GetField($name).GetRawConstantValue()
    [IO.File]::WriteAllText("$out\$tag-rt-$name.hlsl",$shader,[Text.UTF8Encoding]::new($false))
 }
 [IO.File]::WriteAllText("$out\$tag-sel.hlsl",$sources[1],[Text.UTF8Encoding]::new($false))
 [IO.File]::WriteAllText("$out\$tag-ref.hlsl",$sources[3],[Text.UTF8Encoding]::new($false))
 [IO.File]::WriteAllText("$out\$tag-fg.hlsl",$fg,[Text.UTF8Encoding]::new($false))
 [IO.File]::WriteAllText("$out\$tag-lat.hlsl",$lat,[Text.UTF8Encoding]::new($false))
}
Export-EnhancedShader $ReferenceEngine base
Export-EnhancedShader $Engine current
$asm=[Reflection.Assembly]::Load([IO.File]::ReadAllBytes((Resolve-Path -LiteralPath $Engine).Path));$sh=$asm.GetType('ConsoleEnhancer.Motor.RtShaders').GetField('Filter').GetRawConstantValue()
[IO.File]::WriteAllText("$out\rt-filter.hlsl",$sh,[Text.UTF8Encoding]::new($false))
Push-Location $out
try {
    & cl.exe /nologo /O2 /EHsc /std:c++17 /utf-8 (Join-Path $PSScriptRoot 'EnhancedProbes.cpp') d3d11.lib d3dcompiler.lib
    if ($LASTEXITCODE) { throw 'No se pudieron compilar las pruebas WARP' }
    & .\EnhancedProbes.exe
    if ($LASTEXITCODE) { throw "Fallo en WARP ($LASTEXITCODE)" }
    & .\EnhancedProbes.exe ui
    if ($LASTEXITCODE) { throw "Fallo en interfaz y estabilización RT ($LASTEXITCODE)" }
    & .\EnhancedProbes.exe night
    if ($LASTEXITCODE) { throw "Fallo en iluminación de escenas oscuras ($LASTEXITCODE)" }
    & .\EnhancedProbes.exe surface
    if ($LASTEXITCODE) { throw "Fallo en materiales o movimiento RT ($LASTEXITCODE)" }
    & .\EnhancedProbes.exe fractional
    if ($LASTEXITCODE) { throw "Fallo en máscaras al girar RT ($LASTEXITCODE)" }
    & .\EnhancedProbes.exe character
    if ($LASTEXITCODE) { throw "Fallo en siluetas y desoclusiones FG ($LASTEXITCODE)" }
    & .\EnhancedProbes.exe camera
    if ($LASTEXITCODE) { throw "Fallo en la predicción de cámara FG ($LASTEXITCODE)" }
    & .\EnhancedProbes.exe full
    if ($LASTEXITCODE) { throw "Fallo de seleccion de movimiento ($LASTEXITCODE)" }
    & .\EnhancedProbes.exe fast
    if ($LASTEXITCODE) { throw "Fallo de movimiento rápido y oclusión ($LASTEXITCODE)" }
    & .\EnhancedProbes.exe exposure
    if ($LASTEXITCODE) { throw "Fallo en cambios de luz FG ($LASTEXITCODE)" }
    & .\EnhancedProbes.exe mixed
    if ($LASTEXITCODE) { throw "Fallo de capas, giros y texturas ($LASTEXITCODE)" }
} finally { Pop-Location }
