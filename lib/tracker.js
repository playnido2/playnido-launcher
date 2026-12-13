// Cuenta el tiempo de juego mirando cada 10 s qué programas están abiertos y en qué carpeta están.
const { spawn } = require('child_process');
const disco = require('./disco');
const nx = require('./nxhelper');

const HELPER_RX = /\\(crashreportclient[^\\]*|crashpad_handler|[^\\]*crashhandler[^\\]*|[^\\]*crashreport[^\\]*|[^\\]*errorreport[^\\]*|unitycrashhandler(32|64)?|unrealcefsubprocess|cefsharp\.browsersubprocess|qtwebengineprocess|steamerrorreporter(64)?|easyanticheat_(eos_)?setup|vc_?redist[^\\]*|dxsetup|ue[45]?prereqsetup[^\\]*|unins\d*|[^\\]*uninstall[^\\]*|bugsplat[^\\]*|sentry[^\\]*|redprelauncher)\.exe$/i;
// (en UTF-8: con las letras de la consola de Windows, un juego en una carpeta con acentos -«C:\Juegos de José»- no se reconocía nunca)
const LOOP ="[Console]::OutputEncoding=[Text.Encoding]::UTF8;while($true){$p=(Get-Process | Where-Object {$_.Path} | ForEach-Object {$_.Path} | Sort-Object -Unique) -join '|';" +
  "[Console]::Out.WriteLine($p);[Console]::Out.Flush();Start-Sleep -Seconds 10}";

// Las horas guardadas (playtime.json y, si no se puede leer, la copia de antes); de lo que hay, lo que tiene sentido
function horas(file) {
  for (const f of [file, file + '.bak']) {
    try {
      const j = JSON.parse(disco.lee(f).toString('utf8')); if (!j || typeof j !== 'object' || Array.isArray(j)) continue;
      const o = {}; for (const [k, v] of Object.entries(j)) if (v && typeof v === 'object') { v.sec = Math.max(0, +v.sec || 0); o[k] = v; }
      return o;
    } catch {}
  }
  return {};
}

class Tracker {
  constructor(file) {
    this.file = file;
    this.data = horas(file);
    this.targets = [];
    this.running = new Set();
    this.last = Date.now();
    this.onChange = () => {};
    this.onGhost = () => {};
    this.onNoWin = () => {};
    this.ghost = new Set(); this.noWin = new Map(); this.hadWin = new Set();
    this.shut = new Map();   // (cerrados desde Playnido: hasta cuándo no cuentan; ver closed)
    this.savedAt = 0;
  }

  // targets: [{ key, dir }]  — dir puede ser una carpeta o la ruta exacta de un .exe
  setTargets(list) {
    this.targets = list.filter(t => t.dir).map(t => {
      const d = t.dir.toLowerCase().replace(/\//g, '\\');
      return { key: t.key, noCount: !!t.noCount, dir: d.endsWith('.exe') ? d : d.replace(/\\+$/, '') + '\\' };
    });
  }

  start() {
    // (nxhelper.exe procs: lo mismo sin PowerShell, ~60 MB menos y sin Get-Process cada 10 s; si no está, PowerShell)
    const exe = nx.exe(); let p = null;
    // (12-12-2026: si se cierra -lo cierra el antivirus, falla- se abre otro a los 5 s; antes, hasta reiniciar Playnido, ningún juego se
    // daba por abierto ni por cerrado y no contaba el tiempo. Si no arranca, con PowerShell)
    const otra = () => { if (this.quit || (p && this.proc !== p)) return; this.proc = null; clearTimeout(this.again); this.again = setTimeout(() => this.start(), 5000); };
    try {
      p = exe ? spawn(exe, ['procs'], { windowsHide: true }) : spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand',
        Buffer.from(LOOP, 'utf16le').toString('base64')], { windowsHide: true });
    } catch (e) { if (exe && nx.broke(e)) return this.start(); return otra(); }
    this.proc = p;
    let buf = '', vivo = false;
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', d => {
      if (this.proc !== p) return;
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); vivo = true; this.tick(l); }
    });
    p.on('error', e => { if (this.proc !== p || this.quit) return; if (exe && nx.broke(e)) this.start(); else otra(); });
    p.on('exit', () => { if (exe && !vivo && this.proc === p && !this.quit) nx.broke(); otra(); });   // (cerrado sin haber dicho nada: no funciona en este PC)
  }

  // (un juego vuelto a abrir desde Playnido: vuelve a contar aunque quedase algo suyo de antes)
  unghost(key) { this.ghost.delete(key); this.noWin.delete(key); this.hadWin.delete(key); this.shut.delete(key); }

  // (12-12-2026, Dark Souls III: «al darle a cerrar juego se queda parado el launcher») cerrado desde Playnido: se avisa ya de que ha acabado
  // (onChange, como cuando se cierra solo: así se quita lo de FPS objetivo) y, durante 15 s, lo que quede de él no lo vuelve a dar por abierto.
  // Antes solo se borraba de la lista: si los programas abiertos se acababan de mirar, el juego «revivía» como recién abierto
  closed(key) {
    this.shut.set(key, Date.now() + 15000);
    if (!this.running.has(key)) return false;
    const run = new Set(this.running); run.delete(key); this.running = run;
    this.savedAt = Date.now(); this.save();
    this.onChange([...run], [key], []);
    return true;
  }

  tick(line) {
    const now = Date.now();
    const dt = Math.max(0, Math.min((now - this.last) / 1000, 30));   // (el reloj de Windows, atrasado a mano o solo: no se restan horas)
    this.last = now;
    // «rutas TAB rutas con ventana» (nxhelper); con PowerShell, solo las rutas
    const [pl, wl] = String(line).toLowerCase().split('\t');
    // (lo que se queda abierto un rato después de cerrar un juego no es el juego: informes de errores, ayudantes de navegador, instaladores)
    const paths = pl.split('|').filter(p => p && !HELPER_RX.test(p));
    this.paths = paths;   // (main.js, al abrir un juego: si de su carpeta solo está abierto su lanzador, aún no es el juego)
    const wins = wl != null ? wl.split('|').filter(Boolean) : null;
    const run = new Set();
    for (const t of this.targets) {
      if (!paths.some(p => p.startsWith(t.dir))) { this.unghost(t.key); continue; }
      if (wins) {
        // El juego tuvo ventana y ya no tiene ninguna (25 s): cerrado, aunque quede algún proceso suyo colgado
        if (wins.some(p => p.startsWith(t.dir))) { this.hadWin.add(t.key); this.noWin.delete(t.key); }
        else if (this.hadWin.has(t.key)) {
          const n0 = this.noWin.get(t.key) || 0, n = n0 + dt; this.noWin.set(t.key, n);
          // (13-12-2026) se acaba de quedar sin ventanas (una vuelta, 4 s): main.js devuelve ya el foco a Playnido -onNoWin-, sin esperar los 25 s
          if (n0 < 3 && n >= 3) { try { this.onNoWin(t.key); } catch {} }
          if (n >= 25 && !this.ghost.has(t.key)) { this.ghost.add(t.key); try { this.onGhost(t.key, paths.filter(p => p.startsWith(t.dir)).map(p => p.split('\\').pop())); } catch {} }
        }
      }
      if (this.shut.has(t.key)) { if (now < this.shut.get(t.key)) continue; this.shut.delete(t.key); }   // (recién cerrado: lo que queda es su despedida)
      if (!this.ghost.has(t.key)) run.add(t.key);
    }
    const nc = new Set(this.targets.filter(t => t.noCount).map(t => t.key));
    for (const k of run) {
      if (nc.has(k)) continue;   // (juegos «que no cuentan»: se sabe que están abiertos, pero no se apunta ni el tiempo ni la última vez)
      const d = this.data[k] || (this.data[k] = { sec: 0 });
      if (this.running.has(k)) d.sec += dt;
      d.last = Math.floor(now / 1000);
    }
    const ended = [...this.running].filter(k => !run.has(k));
    const started = [...run].filter(k => !this.running.has(k));
    this.running = run;
    // (cada 4 s ahora: se guarda cada 30 s y al cambiar algo)
    if (started.length || ended.length || (run.size && Math.abs(now - this.savedAt) > 30000)) { this.savedAt = now; this.save(); }
    if (started.length || ended.length) this.onChange([...run], ended, started);
  }

  save() { disco.pon(this.file, JSON.stringify(this.data), true); }

  stop() { this.quit = true; clearTimeout(this.again); try { this.proc && this.proc.kill(); } catch {} this.save(); }
}

module.exports = Tracker;
