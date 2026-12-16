# lanzador-playnido.ps1 - el lanzador de Playnido Capture (native\capfix\bin\ConsoleEnhancer.exe), sin Neural Rendering.
#
# (10-12-2026, el usuario: «quita lo de neural rendering de la app de capturadora y remoteplay») El motor de Playnido ya no lleva Neural
# Rendering («DLSS 5», scripts\motor-playnido.ps1), pero el lanzador de ConsoleEnhancer lo seguía enseñando: la fila «Neural Rendering ·
# No instalado» del menú de ajustes (también con Remote Play), «Añadir / Quitar Neural Rendering» en la bandeja, en la ventana de ajustes
# y en el asistente, sus atajos (A, X / Y / B, bumpers y gatillos, Ctrl+D) y sus avisos, sus textos de ayuda y la búsqueda de su DLL al
# arrancar. El lanzador de Playnido es el de ConsoleEnhancer con los cambios de scripts\lanzador-sin-nr\parches.txt (trozos de texto
# «antes» -> «después», cada uno con su porqué; los pone scripts\parches-ce.ps1) y languages\en.txt sin las líneas de Neural Rendering /
# DLSS 5. ConsoleEnhancer (su código y su repositorio) no se toca: todo se hace en la copia de Playnido (native\capfix\fuente-ce).
# (Y el VFG x4 -«con el vfg x4 de repente el pelo y así tiene muchísimos fallos»-: con «Calidad de VFG» en Calidad, x4 usa la misma red
# que x2 / x3; la ligera, que x4 usaba siempre desde el 08-12, solo en Rendimiento. Parche de XeFgPerfil.cs; el motor, motor-playnido.ps1)
#
# Cada vez que ConsoleEnhancer cambie su lanzador:
#   1. copia su código (src\Lanzador, src\Deteccion y src\Ajustes: solo los .cs -sus copias «.bak-» no son código-; src\Version.cs,
#      languages\*.txt y los recursos) a native\capfix\fuente-ce; lo que ya no esté allí, fuera;
#   2. copia el código nuevo de Playnido (scripts\lanzador-sin-nr\*.cs) y pone los parches de scripts\lanzador-sin-nr\parches.txt. Si uno no encaja (ConsoleEnhancer cambió ese trozo), se para y dice cuál:
#      se rehace a mano en parches.txt con el texto nuevo (y, si ConsoleEnhancer añade otro sitio con Neural Rendering, otro parche);
#   3. quita de languages\en.txt las líneas de Neural Rendering / DLSS 5;
#   4. compila en una carpeta temporal con la misma orden que build.bat (solo ConsoleEnhancer.exe: «ConsoleEnhancer Settings.exe» solo
#      abre la ventana de ajustes de este exe y no cambia);
#   5. comprueba el exe: que lleva los parches (SinNeuralRendering) y que no están los textos que quitan los parches (los de $fuera);
#      quedan otros con «Neural Rendering» en código al que ya no se llega (las ayudas de las filas que no salen, los diálogos de añadir /
#      quitar, el registro y las pruebas): se dice cuántos;
#   6. lo deja en native\capfix\bin\ConsoleEnhancer.exe (y languages\en.txt en native\capfix\bin\languages) con una copia
#      «.antes-capturadora» del anterior la primera vez (Playnido no la empaqueta), y dice su SHA-256. lib\capinstall.js los pone en
#      la carpeta de la capturadora de cada PC.
# (native\capfix\bin\README.txt, que capinstall.js también pone, no sale de aquí: es el README.txt del zip de ConsoleEnhancer 2.3.1 sin
#  lo de «DLSS 5», hecho a mano; si ConsoleEnhancer cambia el suyo, se rehace igual)
#
#   powershell -ExecutionPolicy Bypass -File scripts\lanzador-playnido.ps1 [-Ce C:\ConsoleEnhancer] [-SinCopiar] [-SinPoner]
#   (-SinCopiar: compila lo que ya hay en fuente-ce, sin traer otra vez el código de ConsoleEnhancer: los parches ya puestos se saltan.
#    -SinPoner: compila y comprueba, pero no cambia native\capfix\bin; deja el exe en la carpeta temporal y dice dónde)
param([string]$Ce = 'C:\ConsoleEnhancer', [switch]$SinCopiar, [switch]$SinPoner)
$ErrorActionPreference = 'Stop'
$env:PATH = "$env:WINDIR\System32;" + $env:PATH   # (las herramientas de Windows antes que otras con el mismo nombre en el PATH)
$P = Split-Path $PSScriptRoot -Parent
$F = Join-Path $P 'native\capfix\fuente-ce'
$Parches = Join-Path $PSScriptRoot 'lanzador-sin-nr\parches.txt'
$BinDir = Join-Path $P 'native\capfix\bin'
$Bin = Join-Path $BinDir 'ConsoleEnhancer.exe'
$FW = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319"
$csc = Join-Path $FW 'csc.exe'
$WINMD = "$env:WINDIR\System32\WinMetadata"
if (-not (Test-Path $csc)) { throw "No está $csc (.NET Framework 4.8)" }
if (-not (Test-Path $Parches)) { throw "Falta $Parches" }
. (Join-Path $PSScriptRoot 'parches-ce.ps1')
$hay = { foreach ($x in 'bin', 'obj') { if (Test-Path (Join-Path $F $x)) { throw "Hay una carpeta $x en $F (no debería: se compila fuera)" } } }
& $hay
$utf8 = New-Object Text.UTF8Encoding($false)

# 1. El código del lanzador de ConsoleEnhancer tal cual y lo que ya no esté allí, fuera
if (-not $SinCopiar) {
  if (-not (Test-Path (Join-Path $Ce 'src\Lanzador\Switch2Magpie.cs'))) { throw "No está el lanzador de ConsoleEnhancer en $Ce\src\Lanzador" }
  $n = 0
  foreach ($sub in 'src\Lanzador', 'src\Deteccion', 'src\Ajustes') {
    $o = Join-Path $Ce $sub; $d = Join-Path $F $sub
    New-Item -ItemType Directory -Force $d | Out-Null
    $van = @{}
    Get-ChildItem $o -File | Where-Object { $_.Extension -eq '.cs' } | ForEach-Object {
      $van[$_.Name.ToLowerInvariant()] = 1
      Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $d $_.Name) -Force; $n++
    }
    Get-ChildItem $d -File | Where-Object { -not $van.ContainsKey($_.Name.ToLowerInvariant()) } | Remove-Item -Force -Confirm:$false
  }
  Copy-Item (Join-Path $Ce 'src\Version.cs') (Join-Path $F 'src\Version.cs') -Force
  New-Item -ItemType Directory -Force (Join-Path $F 'languages'), (Join-Path $F 'resources') | Out-Null
  Get-ChildItem (Join-Path $Ce 'languages') -File | Where-Object { $_.Extension -eq '.txt' } | ForEach-Object { Copy-Item -LiteralPath $_.FullName (Join-Path $F "languages\$($_.Name)") -Force }
  foreach ($r in 'prisma.ico', 'app.manifest', 'base.ini', 'ConsoleEnhancer.exe.config') { Copy-Item (Join-Path $Ce "resources\$r") (Join-Path $F "resources\$r") -Force }
  "1. De $Ce`: $n archivos de src\Lanzador, src\Deteccion y src\Ajustes, src\Version.cs, languages y resources"
}

# 2. Los parches de Playnido
$r = Invoke-ParchesCe -Raiz $F -Archivo $Parches
"2. Parches de lanzador-sin-nr\parches.txt: $($r.Parches) en $($r.Archivos) archivos ($($r.Puestos) puestos ahora, $($r.YaEstaban) ya estaban)"
# y los archivos de código nuevos de Playnido (lanzador-sin-nr\*.cs), que ConsoleEnhancer no tiene
$propios = @(Get-ChildItem (Split-Path $Parches -Parent) -File | Where-Object { $_.Extension -eq '.cs' })
foreach ($x in $propios) { Copy-Item -LiteralPath $x.FullName -Destination (Join-Path $F "src\Lanzador\$($x.Name)") -Force }
"   Código propio: $(($propios | ForEach-Object { $_.Name }) -join ', ')"

# 3. languages\*.txt («español<TAB>inglés» por línea) sin las líneas de Neural Rendering / DLSS 5 (textos que ya no salen)
$q = 0
foreach ($t in Get-ChildItem (Join-Path $F 'languages') -File -Filter *.txt) {
  $txt = [IO.File]::ReadAllText($t.FullName, $utf8)
  $eol = if ($txt.Contains("`r`n")) { "`r`n" } else { "`n" }
  $lin = $txt -split "`r?`n"
  $quedan = @($lin | Where-Object { $_ -notmatch '(?i)neural rendering|dlss ?5|pasadas no llega' })
  if ($quedan.Count -ne $lin.Count) { $q += $lin.Count - $quedan.Count; [IO.File]::WriteAllText($t.FullName, ($quedan -join $eol), $utf8) }
}
"3. languages: $q líneas de Neural Rendering / DLSS 5 fuera"
# 3b. (13-12-2026, el usuario: «en todos lados donde ponga Console Enhancer cambia el nombre por Consolenido») el nombre que se ve en las
# ventanas, los avisos y el dibujo de Steam: PrismaUi.AppName (parches.txt lo deja en «Consolenido»; los textos traducidos, Tx.Marca).
# Los nombres de archivo, carpeta, registro y la descarga (UserAgent) no se tocan: las instalaciones que ya hay siguen funcionando
$mk = 0
foreach ($cf in Get-ChildItem (Join-Path $F 'src\Lanzador') -File -Filter *.cs) {
  $by = [IO.File]::ReadAllBytes($cf.FullName); $bom = $by.Length -ge 3 -and $by[0] -eq 0xEF -and $by[1] -eq 0xBB -and $by[2] -eq 0xBF
  $t = $utf8.GetString($by, $(if ($bom) { 3 } else { 0 }), $by.Length - $(if ($bom) { 3 } else { 0 })); $o = $t
  $t = $t -replace '"ConsoleEnhancer"(\s*,\s*MessageBoxButtons)', 'PrismaUi.AppName$1'
  $t = $t -replace '(MessageBox\.Show\([^;\r\n]*?),\s*"ConsoleEnhancer"\)', '$1, PrismaUi.AppName)'
  $t = $t -replace '\bText = "ConsoleEnhancer"', 'Text = PrismaUi.AppName'
  $t = $t -replace '"ConsoleEnhancer · Aviso"', 'PrismaUi.AppName + " · Aviso"'
  $t = $t -replace '(Lema\(g, |MeasureString\()"ConsoleEnhancer"', '$1PrismaUi.AppName'
  $t = $t -replace 'Assembly(Title|Product)\("ConsoleEnhancer"\)', 'Assembly$1("Consolenido")'
  if ($t -cne $o) { $nb = $utf8.GetBytes($t); if ($bom) { $nb = [byte[]](@(0xEF, 0xBB, 0xBF) + $nb) }; [IO.File]::WriteAllBytes($cf.FullName, $nb); $mk++ }
}
"3b. Consolenido: el nombre que se ve, en $mk archivos"


# 4. Compilar: la orden de build.bat, desde la raíz de fuente-ce y con la salida en una carpeta temporal
$tmp = Join-Path ([IO.Path]::GetTempPath()) ('lanzador-playnido-' + [Guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Force $tmp | Out-Null
$exe = Join-Path $tmp 'ConsoleEnhancer.exe'
$borrar = $true
try {
  Push-Location $F
  try {
    $cuando = Get-Date
    $sale = & $csc /nologo /target:winexe /codepage:65001 /optimize+ "/out:$exe" `
      /win32icon:resources\prisma.ico /win32manifest:resources\app.manifest '/resource:resources\prisma.ico,Prisma.ico' '/resource:resources\titulos-nido.txt,TitulosNido.txt' `
      /r:System.dll /r:System.Core.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:System.Xml.dll /r:System.Management.dll `
      "/r:$FW\System.Web.Extensions.dll" "/r:$FW\System.IO.Compression.dll" "/r:$FW\System.IO.Compression.FileSystem.dll" `
      "/r:$FW\WPF\UIAutomationClient.dll" "/r:$FW\WPF\UIAutomationTypes.dll" "/r:$FW\WPF\WindowsBase.dll" `
      /r:System.Security.dll "/r:$FW\System.Runtime.dll" "/r:$FW\System.Runtime.InteropServices.WindowsRuntime.dll" `
      "/r:$WINMD\Windows.Foundation.winmd" "/r:$WINMD\Windows.Devices.winmd" "/r:$WINMD\Windows.Media.winmd" `
      src\Lanzador\*.cs src\Deteccion\*.cs src\Version.cs
    $err = $LASTEXITCODE
  } finally { Pop-Location }
  $sale | Where-Object { $_ -match ': error ' }
  if ($err -or -not (Test-Path $exe)) { throw "*** ERROR de compilación (csc $err) ***" }
  $ver = if ((Get-Content (Join-Path $F 'src\Version.cs') -Raw) -match 'Texto\s*=\s*"([^"]+)"') { $Matches[1] } else { '?' }
  "4. Compilado (ConsoleEnhancer $ver, $(@($sale | Where-Object { $_ -match ': warning ' }).Count) avisos del compilador)"

  # 5. Comprobar. Los nombres van en UTF-8 (metadatos) y los textos del código en UTF-16 (desde cualquier byte): se mira de las tres formas
  $b = [IO.File]::ReadAllBytes($exe)
  $a = [Text.Encoding]::GetEncoding(28591).GetString($b)
  $u = [Text.Encoding]::Unicode.GetString($b), [Text.Encoding]::Unicode.GetString($b, 1, $b.Length - 1)
  $cuenta = { param($t) $e = [regex]::Escape($t); [regex]::Matches($a, $e).Count + [regex]::Matches($u[0], $e).Count + [regex]::Matches($u[1], $e).Count }
  if (-not (& $cuenta 'SinNeuralRendering')) { throw "El exe no lleva los parches (falta SinNeuralRendering)" }
  # (textos que solo estaban en lo que quitan los parches: si sale alguno, un parche no ha hecho lo que debía)
  $fuera = 'Neural Rendering: nivel ', 'Neural Rendering: 2 pasadas', '1/2/3 pasadas de Neural Rendering', '1/2/3 Neural Rendering passes',
           'Neural Rendering sí / no (si tienes la DLL)', 'A = Neural Rendering sí / no', 'A = Neural Rendering on / off',
           'solo con Neural Rendering apagado', 'Neural Rendering (DLSSNR): ', '# Neural Rendering: ', 'sí (no oficial)',
           'hay una DLL de NVIDIA modificada por la comunidad', 'Neural Rendering (opcional, no oficial)', 'Cambiar el archivo de Neural Rendering',
           'Abrir la carpeta extras'
  $mal = @($fuera | Where-Object { & $cuenta $_ })
  if ($mal.Count) { throw ("El exe aún lleva textos que los parches quitan: " + ($mal -join ' | ')) }
  if (-not ((& $cuenta ' vfg_modo_x4=') -and (& $cuenta 'SinNeuralRendering'))) { throw "El exe no lleva el arreglo del VFG x4 (vfg_modo_x4)" }
  $nr = ([regex]::Matches($u[0], 'Neural Rendering').Count + [regex]::Matches($u[1], 'Neural Rendering').Count)
  "5. Comprobado: lleva los parches (SinNeuralRendering, vfg_modo_x4) y ninguno de los $($fuera.Count) textos quitados; quedan $nr «Neural Rendering» en código al que ya no se llega"

  # 6. A native\capfix\bin (lib\capinstall.js lo pone en la carpeta de la capturadora de Playnido de quien no lo tenga igual)
  if ($SinPoner) { $borrar = $false; "6. (-SinPoner) native\capfix\bin sin cambiar; el exe nuevo: $exe"; return }
  if ((Test-Path $Bin) -and -not (Test-Path "$Bin.antes-capturadora")) { Copy-Item $Bin "$Bin.antes-capturadora" }
  Copy-Item $exe $Bin -Force
  New-Item -ItemType Directory -Force (Join-Path $BinDir 'languages') | Out-Null
  Copy-Item (Join-Path $F 'languages\en.txt') (Join-Path $BinDir 'languages\en.txt') -Force
} finally { if ($borrar) { Remove-Item -Recurse -Force $tmp -Confirm:$false -ErrorAction SilentlyContinue } }
& $hay
$h = (Get-FileHash $Bin -Algorithm SHA256).Hash.ToLowerInvariant()
"6. $Bin"
"   $((Get-Item $Bin).Length) bytes, compilado el $($cuando.ToString('yyyy-MM-dd HH:mm:ss')), SHA-256 $h"
"   y $(Join-Path $BinDir 'languages\en.txt') (SHA-256 $((Get-FileHash (Join-Path $BinDir 'languages\en.txt') -Algorithm SHA256).Hash.ToLowerInvariant()))"
