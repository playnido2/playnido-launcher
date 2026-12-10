# parches-ce.ps1 - pone los cambios de Playnido encima del código de ConsoleEnhancer copiado en native\capfix\fuente-ce.
#
# (10-12-2026) Lo usan scripts\lanzador-playnido.ps1 (el lanzador, scripts\lanzador-sin-nr\parches.txt) y scripts\motor-playnido.ps1 (el
# motor, scripts\motor-sin-dlss5\parches.txt). ConsoleEnhancer no se toca nunca: los cambios van en la copia de Playnido.
#
# Formato de un archivo de parches (UTF-8). Fuera de los bloques, las líneas que empiezan por «#» son comentarios. Cada bloque:
#   @@@ src\Lanzador\Archivo.cs | por qué (en castellano)
#   <<<<<<< antes
#   (el texto de ConsoleEnhancer, tal cual: líneas enteras)
#   =======
#   (lo que queda en la compilación de Playnido; lleva siempre la marca «Playnido» en un comentario: si falta, se para)
#   >>>>>>> despues
# El texto de «antes» tiene que estar UNA sola vez en el archivo: si no está (ConsoleEnhancer ha cambiado ese trozo), se para y dice
# cuál, para rehacer ese parche a mano con el código nuevo. Si ya está lo de «después», ese parche ya estaba puesto (por ejemplo con
# -SinCopiar) y se salta. Los saltos de línea dan igual (CRLF o LF: se deja el del archivo) y el BOM se respeta.
function Invoke-ParchesCe {
  param([Parameter(Mandatory)][string]$Raiz, [Parameter(Mandatory)][string]$Archivo)
  $utf8 = New-Object Text.UTF8Encoding($false)
  $lineas = ([IO.File]::ReadAllText($Archivo, $utf8) -replace "`r`n", "`n") -split "`n"
  $bloques = New-Object Collections.Generic.List[object]
  for ($i = 0; $i -lt $lineas.Count; $i++) {
    if (-not $lineas[$i].StartsWith('@@@ ')) { continue }
    $cab = $lineas[$i].Substring(4); $n = $i + 1
    $p = $cab.IndexOf(' | ')
    $ruta = if ($p -ge 0) { $cab.Substring(0, $p).Trim() } else { $cab.Trim() }
    $motivo = if ($p -ge 0) { $cab.Substring($p + 3).Trim() } else { '' }
    $i++
    if ($i -ge $lineas.Count -or $lineas[$i] -ne '<<<<<<< antes') { throw "$Archivo, línea $n`: falta «<<<<<<< antes»" }
    $a = New-Object Collections.Generic.List[string]; $i++
    while ($i -lt $lineas.Count -and $lineas[$i] -ne '=======') { $a.Add($lineas[$i]); $i++ }
    $b = New-Object Collections.Generic.List[string]; $i++
    while ($i -lt $lineas.Count -and $lineas[$i] -ne '>>>>>>> despues') { $b.Add($lineas[$i]); $i++ }
    if ($i -ge $lineas.Count) { throw "$Archivo, línea $n`: falta «>>>>>>> despues»" }
    if ($a.Count -eq 0) { throw "$Archivo, línea $n`: el bloque no tiene texto de antes" }
    # (la marca hace único lo de después: así se sabe si un parche ya estaba puesto y no se confunde con código que ya había)
    if (-not (($b -join "`n").Contains('Playnido'))) { throw "$Archivo, línea $n`: lo de después tiene que llevar la marca «Playnido» (en un comentario)" }
    $bloques.Add([pscustomobject]@{ Ruta = $ruta; Motivo = $motivo; Antes = ($a -join "`n"); Despues = ($b -join "`n"); Linea = $n })
  }
  if ($bloques.Count -eq 0) { throw "$Archivo no tiene ningún parche" }
  $cuenta = {
    param([string]$t, [string]$x)
    $c = 0; $k = 0
    while (($k = $t.IndexOf($x, $k, [StringComparison]::Ordinal)) -ge 0) { $c++; $k += $x.Length }
    $c
  }
  $puestos = 0; $yaEstaban = 0
  foreach ($g in ($bloques | Group-Object Ruta)) {
    $f = Join-Path $Raiz $g.Name
    if (-not (Test-Path -LiteralPath $f)) { throw "Parche de la línea $($g.Group[0].Linea): no está $f" }
    $bytes = [IO.File]::ReadAllBytes($f)
    $bom = $bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF
    $orig = $utf8.GetString($bytes, $(if ($bom) { 3 } else { 0 }), $bytes.Length - $(if ($bom) { 3 } else { 0 }))
    $crlf = $orig.Contains("`r`n")
    $t = $orig -replace "`r`n", "`n"
    foreach ($bl in $g.Group) {
      # (primero si ya está lo de después -con su marca «Playnido»-: los parches que solo añaden una línea dejan el texto de antes
      # entero y, si no, se pondrían otra vez)
      if ((& $cuenta $t $bl.Despues) -ge 1) { $yaEstaban++; continue }
      $c = & $cuenta $t $bl.Antes
      if ($c -eq 1) {
        $k = $t.IndexOf($bl.Antes, [StringComparison]::Ordinal)
        $t = $t.Substring(0, $k) + $bl.Despues + $t.Substring($k + $bl.Antes.Length)
        $puestos++
      }
      else {
        $donde = if ($c -eq 0) { 'no está (¿ha cambiado ConsoleEnhancer ese trozo?)' } else { "está $c veces (tiene que estar una)" }
        throw "Parche de la línea $($bl.Linea) de $(Split-Path $Archivo -Leaf) ($($g.Name): $($bl.Motivo)): el texto de antes $donde"
      }
    }
    if ($crlf) { $t = $t.Replace("`n", "`r`n") }
    [byte[]]$nuevo = $utf8.GetBytes($t)
    if ($bom) { [byte[]]$nuevo = @([byte]0xEF, [byte]0xBB, [byte]0xBF) + $nuevo }
    if (-not [Linq.Enumerable]::SequenceEqual([byte[]]$nuevo, [byte[]]$bytes)) { [IO.File]::WriteAllBytes($f, $nuevo) }
  }
  [pscustomobject]@{ Parches = $bloques.Count; Puestos = $puestos; YaEstaban = $yaEstaban; Archivos = @($bloques | Select-Object -ExpandProperty Ruta -Unique).Count }
}
