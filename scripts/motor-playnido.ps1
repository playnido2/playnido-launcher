# motor-playnido.ps1 - el motor de imagen de Playnido Capture (native\capfix\bin\ConsoleEnhancerEngine.exe), sin Neural Rendering.
#
# (10-12-2026, el usuario: «Solo de Playnido») Playnido no lleva Neural Rendering («DLSS 5»): usaba una DLL de NVIDIA que no se puede
# usar fuera de sus juegos. El motor que reparte Playnido es el de ConsoleEnhancer con cuatro archivos cambiados (scripts\motor-sin-dlss5:
# EngineDlss5*.cs sin nada de Neural Rendering, ni el cargador de PrismaNr ni el shader del antiparpadeo que venía de Magpie); el resto,
# igual byte a byte. ConsoleEnhancer (su código y su repositorio) no se toca: todo se hace en la copia de Playnido (native\capfix\fuente-ce).
#
# (10-12-2026, y los parches de scripts\motor-sin-dlss5\parches.txt -trozos de texto «antes» -> «después», con su porqué; los pone
# scripts\parches-ce.ps1-: el VFG x4 con la red de x2 / x3 de serie -«con el vfg x4 de repente el pelo y así tiene muchísimos fallos»: la
# ligera, la de x4 desde el 08-12, solo si el lanzador la pide-, ni el Neural Rendering oficial de Streamline ni su texto en un aviso)
#
# Cada vez que ConsoleEnhancer cambie su motor:
#   1. copia su código (src\Motor\*.cs, src\Version.cs y los recursos que usa) a native\capfix\fuente-ce; lo que ya no esté allí, fuera;
#   2. pone encima los cuatro de scripts\motor-sin-dlss5 y los parches de scripts\motor-sin-dlss5\parches.txt (si uno no encaja, se para y
#      dice cuál: se rehace a mano en parches.txt con el texto nuevo);
#   3. compila en una carpeta temporal con la misma orden que build_motor.bat (sin copiar las DLL de Streamline: Playnido no las cambia);
#   4. comprueba que el exe no lleva nada de Neural Rendering (ver el paso 4);
#   5. lo deja en native\capfix\bin\ConsoleEnhancerEngine.exe (con una copia «.antes-capturadora» del anterior la primera vez; Playnido no
#      la empaqueta) y dice su SHA-256.
# Si no compila, es que el motor nuevo usa algo de EngineDlss5*.cs que los de motor-sin-dlss5 no tienen: se añade allí, sin cargar nada.
#
#   powershell -ExecutionPolicy Bypass -File scripts\motor-playnido.ps1 [-Ce C:\ConsoleEnhancer] [-SinCopiar]
#   (-SinCopiar: compila lo que ya hay en fuente-ce, sin traer otra vez el código de ConsoleEnhancer)
param([string]$Ce = 'C:\ConsoleEnhancer', [switch]$SinCopiar)
$ErrorActionPreference = 'Stop'
$env:PATH = "$env:WINDIR\System32;" + $env:PATH   # (las herramientas de Windows antes que otras con el mismo nombre en el PATH)
$P = Split-Path $PSScriptRoot -Parent
$F = Join-Path $P 'native\capfix\fuente-ce'
$Sin = Join-Path $PSScriptRoot 'motor-sin-dlss5'
$Bin = Join-Path $P 'native\capfix\bin\ConsoleEnhancerEngine.exe'
$csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $csc)) { throw "No está $csc (.NET Framework 4.8)" }
$cuatro = 'EngineDlss5.cs', 'EngineDlss5Q.cs', 'EngineDlss5Amd.cs', 'EngineDlss5Halo.cs'
foreach ($n in $cuatro + 'parches.txt') { if (-not (Test-Path (Join-Path $Sin $n))) { throw "Falta $Sin\$n" } }
$hay = { foreach ($x in 'bin', 'obj') { if (Test-Path (Join-Path $F $x)) { throw "Hay una carpeta $x en $F (no debería: se compila fuera)" } } }
& $hay

# 1. El código del motor de ConsoleEnhancer tal cual (solo los .cs: sus copias «.bak-» no son código) y lo que ya no esté allí, fuera
if (-not $SinCopiar) {
  $o = Join-Path $Ce 'src\Motor'
  if (-not (Test-Path (Join-Path $o 'Engine\Engine.cs'))) { throw "No está el motor de ConsoleEnhancer en $o" }
  $d = Join-Path $F 'src\Motor'
  $van = @{}
  Get-ChildItem $o -Recurse -File | Where-Object { $_.Extension -eq '.cs' } | ForEach-Object {
    $rel = $_.FullName.Substring($o.Length + 1); $van[$rel.ToLowerInvariant()] = 1
    $t = Join-Path $d $rel
    New-Item -ItemType Directory -Force (Split-Path $t -Parent) | Out-Null
    Copy-Item -LiteralPath $_.FullName -Destination $t -Force
  }
  Get-ChildItem $d -Recurse -File | Where-Object { -not $van.ContainsKey($_.FullName.Substring($d.Length + 1).ToLowerInvariant()) } | Remove-Item -Force -Confirm:$false
  Get-ChildItem $d -Recurse -Directory | Sort-Object { $_.FullName.Length } -Descending | Where-Object { -not (Get-ChildItem -LiteralPath $_.FullName -Force) } | Remove-Item -Force -Confirm:$false
  Copy-Item (Join-Path $Ce 'src\Version.cs') (Join-Path $F 'src\Version.cs') -Force
  New-Item -ItemType Directory -Force (Join-Path $F 'resources') | Out-Null
  foreach ($r in 'prisma.ico', 'engine.manifest') { Copy-Item (Join-Path $Ce "resources\$r") (Join-Path $F "resources\$r") -Force }
  "1. De $Ce`: $($van.Count) archivos de src\Motor, src\Version.cs, resources\prisma.ico y resources\engine.manifest"
}

# 2. Los cuatro sin Neural Rendering, encima, y los parches de Playnido
foreach ($n in $cuatro) { Copy-Item (Join-Path $Sin $n) (Join-Path $F "src\Motor\Engine\$n") -Force }
"2. Puestos los de motor-sin-dlss5: " + ($cuatro -join ', ')
. (Join-Path $PSScriptRoot 'parches-ce.ps1')
$r = Invoke-ParchesCe -Raiz $F -Archivo (Join-Path $Sin 'parches.txt')
"   y los parches de motor-sin-dlss5\parches.txt: $($r.Parches) en $($r.Archivos) archivos ($($r.Puestos) puestos ahora, $($r.YaEstaban) ya estaban)"

# 3. Compilar: la orden de build_motor.bat, desde la raíz de fuente-ce y con la salida en una carpeta temporal
$tmp = Join-Path ([IO.Path]::GetTempPath()) ('motor-playnido-' + [Guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Force $tmp | Out-Null
$exe = Join-Path $tmp 'ConsoleEnhancerEngine.exe'
try {
  Push-Location $F
  try {
    $cuando = Get-Date
    $sale = & $csc /nologo /unsafe /platform:x64 /optimize+ /codepage:65001 /target:winexe "/out:$exe" `
      /win32icon:resources\prisma.ico /win32manifest:resources\engine.manifest /resource:resources\prisma.ico,Prisma.ico `
      /r:System.dll /r:System.Core.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll `
      /recurse:src\Motor\*.cs src\Version.cs
    $err = $LASTEXITCODE
  } finally { Pop-Location }
  $sale | Where-Object { $_ -match ': error ' }
  if ($err -or -not (Test-Path $exe)) { throw "*** ERROR de compilación (csc $err) ***" }
  $ver = if ((Get-Content (Join-Path $F 'src\Version.cs') -Raw) -match 'Texto\s*=\s*"([^"]+)"') { $Matches[1] } else { '?' }
  "3. Compilado (ConsoleEnhancer $ver, $(@($sale | Where-Object { $_ -match ': warning ' }).Count) avisos del compilador)"

  # 4. Nada de Neural Rendering en el exe. Los nombres van en UTF-8 (metadatos) y los textos del código en UTF-16 (desde cualquier byte):
  #    se mira de las tres formas. Lo de $nunca no puede salir: el cargador (PrismaNr / PrismaNrAmd y sus funciones PNR_ / PNA_), el
  #    runtime de AMD y el shader del antiparpadeo que venía de Magpie. Del código que no cambia quedan, y no cargan nada, los nombres de
  #    los ajustes NrAntiFlicker / NrAntiFlickerMs (Common.cs, se siguen leyendo del ini) y el texto "nvngx_dlssnr.dll" de
  #    EngineCambioCaptura.cs (mira si está antes de pedir el inicio, que aquí nunca se hace). Si ConsoleEnhancer añade otro, se mira y,
  #    si no carga nada, se añade aquí.
  $b = [IO.File]::ReadAllBytes($exe)
  $a = [Text.Encoding]::GetEncoding(28591).GetString($b)
  $u = [Text.Encoding]::Unicode.GetString($b), [Text.Encoding]::Unicode.GetString($b, 1, $b.Length - 1)
  $n = { param($s, $re) [regex]::Matches($s, $re).Count }
  $mal = @()
  foreach ($t in 'PrismaNr', 'PNR_', 'PNA_', 'MochizukiNr', 'NrAntiFlickerShader', 'HistoryWeight', 'maximumError', 'DLSSNR', 'dlssnr-amd', 'dlssnr_extract') {
    $c = (& $n $a ([regex]::Escape($t))) + (& $n $u[0] ([regex]::Escape($t))) + (& $n $u[1] ([regex]::Escape($t)))
    if ($c) { $mal += "$t ($c)" }
  }
  $af = & $n $a 'NrAntiFlicker'; $afOk = & $n $a '(?<=\x00)NrAntiFlicker(Ms)?(?=\x00)'
  $afU = (& $n $u[0] 'NrAntiFlicker') + (& $n $u[1] 'NrAntiFlicker')
  if ($af -ne $afOk -or $afOk -gt 2 -or $afU) { $mal += "NrAntiFlicker (UTF-8 $af, de los ajustes $afOk; UTF-16 $afU)" }
  $nv = & $n $a 'nvngx_dlssnr'
  $nvU = (& $n $u[0] 'nvngx_dlssnr') + (& $n $u[1] 'nvngx_dlssnr'); $nvOk = (& $n $u[0] 'nvngx_dlssnr\.dll') + (& $n $u[1] 'nvngx_dlssnr\.dll')
  if ($nv -or $nvU -ne $nvOk -or $nvU -gt 1) { $mal += "nvngx_dlssnr (UTF-8 $nv, UTF-16 $nvU)" }
  if ($mal.Count) { throw ("El motor lleva algo de Neural Rendering: " + ($mal -join ', ') + ". No se copia a native\capfix\bin") }
  "4. Comprobado: sin PrismaNr, PNR_/PNA_, runtime de AMD ni el shader de Magpie (NrAntiFlicker: $afOk nombres de ajuste; nvngx_dlssnr.dll: $nvU texto de EngineCambioCaptura.cs)"

  # 5. A native\capfix\bin (lib\capinstall.js lo pone en la carpeta de la capturadora de Playnido de quien no lo tenga igual)
  if ((Test-Path $Bin) -and -not (Test-Path "$Bin.antes-capturadora")) { Copy-Item $Bin "$Bin.antes-capturadora" }
  Copy-Item $exe $Bin -Force
} finally { Remove-Item -Recurse -Force $tmp -Confirm:$false -ErrorAction SilentlyContinue }
& $hay
$h = (Get-FileHash $Bin -Algorithm SHA256).Hash.ToLowerInvariant()
"5. $Bin"
"   $((Get-Item $Bin).Length) bytes, compilado el $($cuando.ToString('yyyy-MM-dd HH:mm:ss')), SHA-256 $h"
