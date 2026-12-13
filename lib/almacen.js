'use strict';
// Ajustes › Almacenamiento: los discos de este PC (SSD, disco duro, USB, red…), lo llenos que están y lo que ocupan en cada uno los juegos
// que Playnido conoce. (11-12-2026, el usuario: «En ajustes pon apartado donde se ve nuestro almacenamiento como esta de lleno con iconos y asi»)
// Sin internet y sin parar nada: lo de la última vez sale al momento (almacen.json, en la carpeta de datos) y lo nuevo se mira detrás, en
// procesos aparte con poca prioridad:
//  - los discos: PowerShell (Win32_LogicalDisk, todas las unidades, también las de red; Get-Partition, Get-Disk y Get-PhysicalDisk dicen si es
//    SSD, NVMe, disco duro o USB). Al abrir la página, el espacio libre de los discos de este PC se mira al momento (fs.statfs).
//  - lo que ocupa cada juego: Steam y Epic lo apuntan en sus archivos (al momento); los demás se miden recorriendo su carpeta (sin seguir
//    enlaces ni uniones), una vez, y otra a la semana o si la carpeta cambia.
// En cualquier PC: varios discos, unidades que se quitan (USB), de red sin conexión, carpetas sin permiso… lo que no se puede leer se salta
// y queda apuntado en error.log («almacen: …»).
const fs = require('fs'), path = require('path'), { execFile, spawn } = require('child_process');
const { app } = require('electron');

const DAY = 864e5, MEASURE_AGAIN = 7 * DAY, MEASURE_FAIL = DAY, PS_DRIVES_MS = 30e3, PS_MEASURE_MS = 15 * 60e3;
let log = () => {};
const setLog = f => { if (typeof f === 'function') log = m => f(new Error(m)); };
const file = n => path.join(app.getPath('userData'), n);
// C: { drives: [...], dAt: cuándo se miraron, sizes: { <carpeta>: { b: bytes (-1 = no se pudo), at, m: su fecha } }, real: { <carpeta>: la de verdad } }
let C = null;
function load() {
  if (C) return C;
  try { C = JSON.parse(fs.readFileSync(file('almacen.json'), 'utf8')); } catch {}
  if (!C || typeof C !== 'object') C = {};
  if (!Array.isArray(C.drives)) C.drives = [];
  if (!C.sizes || typeof C.sizes !== 'object') C.sizes = {};
  if (!C.real || typeof C.real !== 'object') C.real = {};
  return C;
}
let saveT = null;
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(() => { try { fs.writeFileSync(file('almacen.json'), JSON.stringify(C)); } catch (e) { log('almacen: no se ha podido guardar: ' + e.message); } }, 400);
}
const psArgs = s => ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(s, 'utf16le').toString('base64')];
const LOW = "try { (Get-Process -Id $PID).PriorityClass = 'BelowNormal' } catch {}\n";

// ---------- los discos ----------
// (en UTF-8: un disco que se llama «Música» salía «M?sica»)
const PS_DRIVES = `[Console]::OutputEncoding=[Text.Encoding]::UTF8; $ErrorActionPreference='SilentlyContinue'
${LOW}$o = @{ d = @(); p = @{}; k = @{} }
$o.d = @(Get-CimInstance Win32_LogicalDisk | ForEach-Object { @{ l = [string]$_.DeviceID; t = [int]$_.DriveType; n = [string]$_.VolumeName; f = [string]$_.FileSystem; s = [double]$_.Size; r = [double]$_.FreeSpace; pv = [string]$_.ProviderName } })
foreach ($x in Get-Partition) { if ([string]$x.DriveLetter -match '^[A-Za-z]$') { $o.p[([string]$x.DriveLetter).ToUpper()] = [string]$x.DiskNumber } }
foreach ($x in Get-Disk) { $o.k[[string]$x.Number] = @{ b = [string]$x.BusType; n = [string]$x.FriendlyName; m = '' } }
foreach ($x in Get-PhysicalDisk) { $i = [string]$x.DeviceId; if ($o.k.ContainsKey($i)) { $o.k[$i].m = [string]$x.MediaType } }
$o | ConvertTo-Json -Depth 4 -Compress`;
// Qué es: nvme | ssd | hdd | usb | sd | net | cd | virt | disk (no se sabe). media: ssd | hdd en los USB
function kindOf(t, dk) {
  if (t === 4) return 'net';
  if (t === 5) return 'cd';
  const bus = String((dk && dk.b) || '').toLowerCase(), m = String((dk && dk.m) || '').toLowerCase();
  if (bus === 'usb') return 'usb';
  if (bus === 'sd' || bus === 'mmc') return 'sd';
  if (t === 2) return 'usb';
  if (/virtual/.test(bus)) return 'virt';
  if (bus === 'nvme') return 'nvme';
  if (m === 'ssd' || m === 'scm') return 'ssd';
  if (m === 'hdd') return 'hdd';
  return 'disk';
}
const sysLetter = () => (String(process.env.SystemDrive || 'C:').match(/^([A-Za-z]):/) || [, 'C'])[1].toUpperCase();
function psDrives() {
  return new Promise(res => execFile('powershell.exe', psArgs(PS_DRIVES), { windowsHide: true, timeout: PS_DRIVES_MS, maxBuffer: 4 * 1024 * 1024 }, (e, out) => {
    let j = null; try { j = JSON.parse(String(out || '').trim()); } catch {}
    if (!j || !Array.isArray(j.d)) { log('almacen: no se han podido leer los discos (PowerShell): ' + ((e && (e.killed ? 'tardó demasiado' : e.message)) || 'respuesta vacía')); return res(null); }
    const sys = sysLetter(), out2 = [];
    for (const d of j.d) {
      const l = (String(d.l || '').match(/^([A-Za-z]):$/) || [])[1]; if (!l) continue;
      const L = l.toUpperCase(), dk = j.k && j.p && j.p[L] != null ? j.k[String(j.p[L])] : null, kind = kindOf(+d.t, dk);
      const total = Math.max(0, +d.s || 0), free = Math.max(0, Math.min(total, +d.r || 0));
      // (lectores de tarjetas y DVD vacíos: nada que enseñar. Las de red sin conexión sí salen, para que se sepa)
      if (!total && kind !== 'net') continue;
      out2.push({ l: L, kind, label: String(d.n || '').slice(0, 40), fs: String(d.f || '').slice(0, 12), total, free, sys: L === sys,
        media: kind === 'usb' ? String((dk && dk.m) || '').toLowerCase().replace(/^(?!ssd$|hdd$).*/, '') : '', bus: String((dk && dk.b) || '').slice(0, 20),
        model: String((dk && dk.n) || '').trim().slice(0, 60), net: kind === 'net' ? String(d.pv || '').slice(0, 120) : '' });
    }
    res(out2.sort((a, b) => a.l.localeCompare(b.l)));
  }));
}
// (el espacio libre de un disco de este PC, al momento; con un tope por si no contesta)
const statfs = (l, ms) => Promise.race([fs.promises.statfs(l + ':\\').then(s => ({ total: s.blocks * s.bsize, free: s.bavail * s.bsize })), new Promise(r => setTimeout(() => r(null), ms))]).catch(e => ({ gone: e && /ENOENT|ENODEV|EINVAL|ENOTREADY|EBUSY/i.test(e.code || e.message || '') }));
let dBusy = null, lastSig = '';
function refreshDrives() {
  if (dBusy) return dBusy;
  dBusy = (async () => {
    const c = load();
    // 1. lo libre de los que ya se conocían (al momento): los que ya no están (un USB quitado) se quitan de la lista
    if (c.drives.length) {
      const r = await Promise.all(c.drives.map(d => d.kind === 'net' || d.kind === 'cd' ? null : statfs(d.l, 1500)));
      const keep = [];
      c.drives.forEach((d, i) => { const x = r[i]; if (x && x.gone) return; if (x && x.total > 0) { d.total = x.total; d.free = Math.min(x.free, x.total); } keep.push(d); });
      c.drives = keep;
    }
    // 2. la lista entera, con lo que es cada uno (unos segundos, en otro proceso)
    const l = await psDrives();
    if (l) { c.drives = l; c.dAt = Date.now(); }
    else if (!c.dAt) {
      // (sin PowerShell -PC muy cerrados-: las letras de la C a la Z, una a una y sin esperar a las que no contestan)
      const L = 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split(''), r = await Promise.all(L.map(x => statfs(x, 1500)));
      c.drives = L.map((x, i) => r[i] && r[i].total > 0 ? { l: x, kind: 'disk', label: '', fs: '', total: r[i].total, free: Math.min(r[i].free, r[i].total), sys: x === sysLetter(), media: '', bus: '', model: '', net: '' } : null).filter(Boolean);
      c.dAt = Date.now();
    }
    const sig = c.drives.map(d => d.l + ':' + d.kind + (d.bus ? '/' + d.bus : '')).join(' ');
    if (sig !== lastSig) { if (lastSig || !l) log('almacen: unidades: ' + (sig || 'ninguna') + (l ? '' : ' (sin PowerShell)')); lastSig = sig; }
    save();
  })().catch(e => log('almacen: discos: ' + (e && e.message || e))).finally(() => { dBusy = null; });
  return dBusy;
}

// ---------- lo que ocupa cada juego ----------
const letterOf = d => { const m = /^([A-Za-z]):[\\/]/.exec(d || ''); return m ? m[1].toUpperCase() : null; };
// (una carpeta de juego de verdad: nunca la raíz de un disco)
const deep = d => String(d).split(/[\\/]+/).filter(Boolean).length >= 2;
// Steam: «SizeOnDisk» en su appmanifest (steamapps\appmanifest_<id>.acf, dos carpetas por encima de la del juego)
const steamMem = new Map();
function steamSize(g, dir) {
  const k = g.id + '|' + dir, c = steamMem.get(k);
  if (c && Date.now() - c.at < 60e3) return c.b;
  let b = null;
  try { const t = fs.readFileSync(path.join(dir, '..', '..', 'appmanifest_' + g.id + '.acf'), 'utf8'), m = /"SizeOnDisk"\s+"(\d+)"/i.exec(t); if (m) b = +m[1]; } catch {}
  steamMem.set(k, { b, at: Date.now() });
  return b;
}
// Epic: «InstallSize» en sus manifiestos (ProgramData\Epic\EpicGamesLauncher\Data\Manifests\*.item)
let epicMem = { at: 0, m: new Map() };
function epicSizes() {
  if (Date.now() - epicMem.at < 60e3) return epicMem.m;
  const m = new Map(), dir = path.join(process.env.ProgramData || 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
  try { for (const f of fs.readdirSync(dir)) if (f.endsWith('.item')) { try { const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); if (j.AppName && +j.InstallSize > 0) m.set(j.AppName, +j.InstallSize); } catch {} } } catch {}
  epicMem = { at: Date.now(), m };
  return m;
}
// Medir carpetas: un PowerShell con poca prioridad que las recorre con .NET (sin seguir uniones ni enlaces; lo que no deja leer, se salta)
// y dice cada una en cuanto la acaba («n<TAB>bytes»; -1 si no existe o no deja entrar)
const PS_MEASURE = `$ErrorActionPreference='SilentlyContinue'
try { (Get-Process -Id $PID).PriorityClass = 'Idle' } catch {}
$l = Get-Content -LiteralPath $env:PN_DIRS -Raw -Encoding UTF8 | ConvertFrom-Json   # (sin @(): en PowerShell 5 la lista llega entera como un solo objeto)
$n = 0
foreach ($p in $l) {
  $t = [long]-1
  try {
    $r = New-Object System.IO.DirectoryInfo ([string]$p)
    if ($r.Exists) {
      $t = [long]0
      $st = New-Object 'System.Collections.Generic.Stack[System.IO.DirectoryInfo]'
      $st.Push($r)
      while ($st.Count -gt 0) {
        $c = $st.Pop()
        try { foreach ($i in $c.EnumerateFileSystemInfos()) {
          if (($i.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { continue }
          if ($i -is [IO.DirectoryInfo]) { $st.Push($i) } else { $t += $i.Length }
        } } catch { if ($c -eq $r) { $t = [long]-1; break } }
      }
    }
  } catch {}
  [Console]::Out.WriteLine("$n" + [char]9 + "$t"); [Console]::Out.Flush()
  $n++
}`;
const pend = new Set(), now = new Set();   // (por medir; midiéndose)
let mBusy = null, mProc = null;
function measure(dirs) {
  for (const d of dirs) if (!now.has(d)) pend.add(d);
  if (mBusy || !pend.size) return;
  mBusy = (async () => {
    while (pend.size) {
      const list = [...pend].slice(0, 300); list.forEach(d => { pend.delete(d); now.add(d); });
      try { await measureNow(list); } finally { list.forEach(d => now.delete(d)); }
    }
  })().catch(e => log('almacen: medir: ' + (e && e.message || e))).finally(() => { mBusy = null; mProc = null; });
}
async function measureNow(list) {
  const c = load(), tmp = file('almacen-carpetas.json'), t0 = Date.now();
  // (su fecha, para saber luego si ha cambiado; y la carpeta de verdad, por si es una unión a otro disco)
  const st = await Promise.all(list.map(d => fs.promises.stat(d).then(s => s.mtimeMs, () => 0)));
  try { fs.writeFileSync(tmp, JSON.stringify(list)); } catch (e) { log('almacen: medir: ' + e.message); return; }
  const done = new Set();
  await new Promise(res => {
    let buf = '';
    const p = mProc = spawn('powershell.exe', psArgs(PS_MEASURE), { windowsHide: true, env: { ...process.env, PN_DIRS: tmp } });
    const kill = setTimeout(() => { log('almacen: medir: tardó más de 15 minutos; se sigue la próxima vez'); try { p.kill(); } catch {} }, PS_MEASURE_MS);
    p.stdout.on('data', d => {
      buf += d; let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        const m = /^(\d+)\t(-?\d+)$/.exec(line); if (!m || !list[+m[1]]) continue;
        const k = +m[1], b = +m[2]; done.add(k);
        c.sizes[list[k]] = { b, at: Date.now(), m: st[k] || 0 };
        if (b < 0) log('almacen: no se ha podido medir ' + list[k]);
        save();
      }
    });
    p.on('error', e => { log('almacen: medir: ' + e.message); });
    p.on('close', () => { clearTimeout(kill); res(); });
  });
  // (las que no llegó a medir -PowerShell no está, o se cortó-: se vuelve a probar mañana, no a cada momento)
  list.forEach((d, i) => { if (!done.has(i)) c.sizes[d] = { b: -1, at: Date.now() - MEASURE_AGAIN + MEASURE_FAIL, m: st[i] || 0 }; });
  if (done.size) log('almacen: medidas ' + done.size + ' carpetas de juegos en ' + Math.round((Date.now() - t0) / 1000) + ' s');
  try { fs.unlinkSync(tmp); } catch {}
  save();
}
// (al abrir la página: si la carpeta de un juego ya medido ha cambiado -actualizado, instalado otra vez-, se vuelve a medir; y la de verdad
// de cada una, por si es una unión que lleva a otro disco)
let checkAt = 0;
async function check(dirs) {
  if (Date.now() - checkAt < 60e3) return; checkAt = Date.now();
  const c = load(), again = [];
  await Promise.all(dirs.map(async d => {
    try { const r = await fs.promises.realpath(d); if (r && r !== d) c.real[d] = r; else delete c.real[d]; } catch {}
    const s = c.sizes[d]; if (!s || s.b < 0) return;
    try { const m = (await fs.promises.stat(d)).mtimeMs; if (s.m && m && Math.abs(m - s.m) > 1000) again.push(d); } catch {}
  }));
  save();
  if (again.length) measure(again);
}

// Lo que ve la página: { drives, games: [{ key, title, store, l, b (bytes; null = midiendo, -1 = no se pudo), how }], busy, first, at }.
// o.force: al abrir la página (se mira lo libre al momento y la lista otra vez); o.games: también los juegos (solo en la página)
function info(games, o = {}) {
  const c = load();
  if (o.force || !c.dAt || Date.now() - c.dAt > 60e3) refreshDrives();
  let list = [];
  if (o.games) {
    const epic = epicSizes(), need = [], dirs = [], seen = new Map();
    for (const g of Array.isArray(games) ? games : []) {
      if (!g || !g.dir || g.custom || g.store === 'custom' || typeof g.dir !== 'string') continue;
      const dir = path.resolve(g.dir);
      if (!letterOf(dir) || !deep(dir)) continue;
      let b = null, how = null;
      if (g.store === 'steam') { b = steamSize(g, dir); how = 'steam'; }
      else if (g.store === 'epic' && epic.has(g.id)) { b = epic.get(g.id); how = 'epic'; }
      if (!(b > 0)) {
        b = null; how = null;
        const s = c.sizes[dir];
        if (s) { b = s.b; how = 'med'; }
        if (!s || Date.now() - s.at > MEASURE_AGAIN) need.push(dir);
        dirs.push(dir);
      }
      // (dos juegos en la misma carpeta -versiones de Riot…-: se cuenta una vez)
      if (seen.has(dir)) { list[seen.get(dir)].also = (list[seen.get(dir)].also || 0) + 1; continue; }
      seen.set(dir, list.length);
      list.push({ key: g.key, title: String(g.title || '').slice(0, 120), store: g.store, l: letterOf(c.real[dir] || dir), b, how });
    }
    if (need.length) measure(need);
    if (o.force && dirs.length) check(dirs).catch(() => {});
    // (las carpetas que ya no son de ningún juego, fuera del archivo)
    const live = new Set(dirs);
    for (const d of Object.keys(c.sizes)) if (!live.has(d) && !pend.has(d) && !now.has(d)) delete c.sizes[d];
  }
  return { drives: c.drives, games: list, busy: !!(dBusy || mBusy), first: !c.dAt, at: c.dAt || 0 };
}
// (al cerrar Playnido, el que mide no se queda solo)
function stop() { try { if (mProc) mProc.kill(); } catch {} }

module.exports = { info, stop, setLog, kindOf };
