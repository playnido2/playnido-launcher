// Actualizaciones de Playnido (Ajustes › Actualizaciones; y un aviso solo cuando sale una nueva).
// (el usuario: «hay que añadir un actualizador automático del launcher, que si hay update te avise y en ajustes haya un sitio para
// buscar actualizaciones»)
// Mira la última versión publicada en GitHub (Releases de playnido2/playnido-launcher). Para actualizar se baja «Playnido-update.zip»
// (Playnido sin Playnido Capture, que no cambia: ~160 MB en vez de ~600), se comprueba su huella (SHA-256, la que da GitHub), se
// descomprime y un pequeño script copia los archivos nuevos encima en cuanto Playnido se cierra, y lo vuelve a abrir.
// Tus datos (cuentas, ajustes, horas) no están en esa carpeta: no se tocan. La carpeta «capture» tampoco (lo que Playnido ya no lleva lo
// quita luego lib/capinstall.js al abrirse).
const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, spawn } = require('child_process');

const REPO = 'playnido2/playnido-launcher';
const ASSET = 'Playnido-update.zip';
const UA = { 'User-Agent': 'Playnido/' + app.getVersion() + ' (+https://playnido2.github.io/playnido/)', Accept: 'application/vnd.github+json' };

// 1.2.0 > 1.1.9
const newer = (a, b) => { const x = String(a).replace(/^v/, '').split('.').map(n => +n || 0), y = String(b).replace(/^v/, '').split('.').map(n => +n || 0);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
const nice = v => String(v).replace(/^v/, '').replace(/\.0$/, '');   // 1.1.0 → 1.1

// (12-12-2026) La 1.0 se ha vuelto a publicar varias veces con arreglos y el mismo número: las copias ya instaladas no se enteraban y había que
// reinstalar a mano. Cada publicación lleva ahora su número de compilación (el de la acción de GitHub, que siempre sube): dentro de Playnido,
// en package.json («build», release.yml), y fuera, en «playnido-build.json» de la versión publicada, con la huella del .zip que le toca. Con el
// mismo número de versión, hay nueva si su compilación es mayor. Sin bucles: lo que se instala lleva ese mismo número; si lo publicado aún se
// está subiendo (la huella no es la del .zip de ahora) no se ofrece; y si se instaló y Playnido sigue en la de antes, no se vuelve a avisar solo
// (Ajustes sí la ofrece). Las copias sin número (en desarrollo, las hechas a mano), como hasta ahora: solo la versión
const BUILD = (() => { try { const n = +require('../package.json').build; return Number.isInteger(n) && n > 0 ? n : 0; } catch { return 0; } })();
const TRY = () => path.join(app.getPath('userData'), 'update-build.json');
async function buildOf(assets, zip) {
  const b = assets.find(x => x.name === 'playnido-build.json'); if (!b || !zip) return 0;
  try {
    const r = await fetch(b.browser_download_url, { headers: { 'User-Agent': UA['User-Agent'] }, signal: AbortSignal.timeout(15000) });
    const j = r.ok ? await r.json() : null;
    return j && Number.isInteger(j.build) && j.build > 0 && 'sha256:' + j.sha256 === zip.digest ? j.build : 0;
  } catch { return 0; }
}

let last = null;   // { id, mal, at, current, latest, available, name, notes, url, size, sha }
async function check() {
  const cur = app.getVersion();
  const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: UA, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('No se ha podido mirar (' + r.status + ')');
  const j = await r.json();
  const a = (j.assets || []).find(x => x.name === ASSET);
  const latest = String(j.tag_name || '').replace(/^v/, '');
  const same = !!(a && latest && !newer(latest, cur) && !newer(cur, latest)), build = BUILD && same ? await buildOf(j.assets || [], a) : 0, otra = build > BUILD;
  let mal = false; try { const t = JSON.parse(fs.readFileSync(TRY(), 'utf8')); mal = otra && t.build === build; } catch {}   // (ya se instaló esa y aquí sigue la de antes)
  last = { id: nice(latest) + (otra ? '+' + build : ''), otra, mal, build, at: Date.now(), current: nice(cur), latest: nice(latest), available: !!(a && latest && (newer(latest, cur) || otra)),
    name: j.name || ('Playnido ' + nice(latest)), notes: String(j.body || '').slice(0, 2000),
    url: a && a.browser_download_url, size: a && a.size, sha: a && /^sha256:[0-9a-f]{64}$/.test(a.digest || '') ? a.digest.slice(7) : null };
  return last;
}

// El script, sin ninguna ventana y vivo aunque Playnido se cierre. (11-12-2026, el usuario: «le he dado a actualizar, se ha descargado y se
// ha quedado todo en negro y una ventana en negro hasta que la he cerrado con el ratón») Antes se abría con cmd.exe «detached»: así cmd
// no tiene consola y cada programa de consola que abre (tasklist, timeout, powershell, robocopy) saca la suya, visible -medido: 6 ventanas
// de terminal-; con Playnido como interfaz de Windows, encima de la pantalla negra. Cerrarla con el ratón podía cortar la copia a medias.
// Ahora lo abre PowerShell con CREATE_NO_WINDOW (una consola sin ventana que heredan todos los del script). PowerShell va sin «detached»
// (sin consola propia: ninguna ventana) y cmd, al ser su hijo, ya no es de Playnido: sigue al cerrarse Playnido. Se espera a que PowerShell
// lo haya abierto (como mucho 10 s) antes de cerrar Playnido
function runHidden(cmd) {
  return new Promise(res => {
    const ps = "$p = New-Object System.Diagnostics.ProcessStartInfo $env:ComSpec, ('/d /s /c \"\"' + $env:PLAYNIDO_UPD_CMD + '\"\"'); $p.UseShellExecute = $false; $p.CreateNoWindow = $true; [void][System.Diagnostics.Process]::Start($p)";
    let done = false; const fin = ok => { if (!done) { done = true; res(ok); } };
    // (las comillas dobles y /s: con «&» o paréntesis en el nombre del usuario, cmd partía la ruta y no se actualizaba)
    // (sin PowerShell o si falla: como antes -con sus ventanas-, pero la actualización se hace y Playnido vuelve a abrirse)
    const old = () => { try { spawn('cmd.exe', ['/d', '/s', '/c', `""${cmd}""`], { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true }).unref(); } catch {} };
    try {
      const c = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps], { stdio: 'ignore', windowsHide: true, env: { ...process.env, PLAYNIDO_UPD_CMD: cmd } });
      c.on('exit', code => { if (code !== 0) old(); fin(code === 0); });
      c.on('error', () => { old(); fin(false); });
    } catch { old(); fin(false); }
    // (PowerShell sin acabar en 10 s: también como antes. Si los dos llegan a abrirlo, el script solo corre una vez: run.lock)
    setTimeout(() => { if (!done) old(); fin(false); }, 10000);
  });
}

let busy = null;
// Baja y prepara la nueva; al acabar, quit() cierra Playnido y el script la pone y la abre
function install(onProgress = () => {}) {
  if (busy) return busy;
  busy = (async () => {
    const u = last && last.available ? last : await check();
    if (!u.available || !u.url) throw new Error('Ya tienes la última versión');
    const work = path.join(os.tmpdir(), 'playnido-update'), zip = path.join(work, 'update.zip'), dir = path.join(work, 'new');
    fs.rmSync(work, { recursive: true, force: true }); require('./capinstall').cabe(os.tmpdir(), 1e9); fs.mkdirSync(dir, { recursive: true });
    let full = null;
    // (con su huella, la descarga sigue por donde iba si se corta: capinstall.bajar)
    if (u.sha) { let lp = -1; full = await require('./capinstall').bajar({ url: u.url, sha: u.sha, bytes: u.size }, (n, t) => { const pct = t ? Math.floor(n * 100 / t) : 0; if (pct !== lp) { lp = pct; onProgress({ stage: 'download', pct }); } }); }
    else {
    const r = await fetch(u.url, { headers: { 'User-Agent': UA['User-Agent'] } });
    if (!r.ok) throw new Error('No se ha podido descargar (' + r.status + ')');
    const total = +r.headers.get('content-length') || u.size || 0, out = fs.createWriteStream(zip);
    let got = 0, lastPct = -1;
    try {
      for await (const c of r.body) {
        got += c.length;
        if (!out.write(c)) await new Promise(res => out.once('drain', res));
        const pct = total ? Math.floor(got * 100 / total) : 0;
        if (pct !== lastPct) { lastPct = pct; onProgress({ stage: 'download', pct }); }
      }
    } finally { await new Promise(res => out.end(res)); }
    }
    onProgress({ stage: 'install', pct: 100 });
    await new Promise((res, rej) => execFile(path.join(process.env.WINDIR || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', full || zip, '-C', dir], { windowsHide: true, maxBuffer: 1 << 24 }, e => e ? rej(new Error('La descarga no es la correcta: vuelve a intentarlo')) : res()));
    if (full) try { fs.unlinkSync(full); } catch {}
    // (el .zip trae la carpeta de Playnido dentro o sus archivos sueltos: se busca la que tiene Playnido.exe)
    let src = dir;
    if (!fs.existsSync(path.join(src, 'Playnido.exe'))) { const sub = fs.readdirSync(dir).map(d => path.join(dir, d)).find(d => fs.existsSync(path.join(d, 'Playnido.exe'))); if (!sub) throw new Error('La actualización no trae Playnido'); src = sub; }
    const appDir = path.dirname(process.execPath), exe = process.execPath;
    const args = process.argv.slice(1).filter(a => /^--shell$/.test(a)).join(' ');
    const log = path.join(app.getPath('userData'), 'update.log');
    const cmd = path.join(work, 'update.cmd'), q = s => s.replace(/%/g, '%%');   // (en un .cmd, un «%» de la ruta va doble)
    // (espera a que Playnido se cierre; copia; si algo falla, abre la que había igualmente)
    fs.writeFileSync(cmd, [
      '@echo off', 'chcp 65001 >nul',
      // (una sola vez aunque se abra dos veces -runHidden y su plan B-)
      `mkdir "${q(path.join(work, 'run.lock'))}" 2>nul || exit /b 0`, `set "PN_DIR=${q(appDir.replace(/\\+$/, ''))}\\"`, `set "PN_EXE=${q(exe)}"`,
      `:wait`, `tasklist /FI "PID eq ${process.pid}" /NH | find "${process.pid}" >nul && (timeout /t 1 /nobreak >nul & goto wait)`,
      `timeout /t 1 /nobreak >nul`,
      // (los ayudantes de Playnido que sigan abiertos: si no, sus archivos no se pueden cambiar. 12-12-2026: solo los suyos. Con todo lo que
      // empezase por su carpeta, se cerraba también lo de «Playnido juegos» o, con Playnido suelto en D:\, cualquier programa de ese disco)
      `powershell -NoProfile -NonInteractive -Command "$d=$env:PN_DIR; Get-Process | Where-Object { $p=$_.Path; $p -and ($p -eq $env:PN_EXE -or $p.StartsWith($d+'resources\\','OrdinalIgnoreCase') -or $p.StartsWith($d+'capture\\','OrdinalIgnoreCase')) } | Stop-Process -Force" >nul 2>&1`,
      // (el punto: «D:\» acabado en comillas se leería mal)
      `robocopy "${q(src)}" "%PN_DIR%." /E /R:5 /W:1 /NFL /NDL /NP /XD capture > "${q(log)}" 2>&1`,
      `start "" "%PN_EXE%" ${args}`,
      `(goto) 2>nul & rmdir /s /q "${q(work)}"`,
    ].join('\r\n'));
    if (u.otra) try { fs.writeFileSync(TRY(), JSON.stringify({ build: u.build, at: Date.now() })); } catch {}
    // (la nueva, al abrirse, se pone delante: main.js, updated.json)
    try { fs.writeFileSync(path.join(app.getPath('userData'), 'updated.json'), JSON.stringify({ at: Date.now(), from: app.getVersion() })); } catch {}
    return { ready: true, version: u.latest, run: () => runHidden(cmd) };
  })().catch(e => { try { fs.rmSync(path.join(os.tmpdir(), 'playnido-update'), { recursive: true, force: true }); } catch {} throw e; });   // (lo que quedó a medias -hasta 500 MB- no se deja en el disco)
  return busy.finally(() => { busy = null; });
}

module.exports = { check, install, last: () => last, version: () => nice(app.getVersion()) };
