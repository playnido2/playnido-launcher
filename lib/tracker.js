// Cuenta el tiempo de juego mirando cada 10 s qué programas están abiertos y en qué carpeta están.
const { spawn } = require('child_process');
const fs = require('fs');
const nx = require('./nxhelper');

const LOOP = "while($true){$p=(Get-Process | Where-Object {$_.Path} | ForEach-Object {$_.Path} | Sort-Object -Unique) -join '|';" +
  "[Console]::Out.WriteLine($p);[Console]::Out.Flush();Start-Sleep -Seconds 10}";

class Tracker {
  constructor(file) {
    this.file = file;
    this.data = {};
    try { this.data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
    this.targets = [];
    this.running = new Set();
    this.last = Date.now();
    this.onChange = () => {};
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
    const exe = nx.exe();
    this.proc = exe ? spawn(exe, ['procs'], { windowsHide: true }) : spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand',
      Buffer.from(LOOP, 'utf16le').toString('base64')], { windowsHide: true });
    let buf = '';
    this.proc.stdout.on('data', d => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) { this.tick(buf.slice(0, i).trim()); buf = buf.slice(i + 1); }
    });
    this.proc.on('error', () => { if (exe) { nx.broke(); this.start(); } });
  }

  tick(line) {
    const now = Date.now();
    const dt = Math.min((now - this.last) / 1000, 30);
    this.last = now;
    const paths = line.toLowerCase().split('|');
    const run = new Set();
    for (const t of this.targets) if (paths.some(p => p.startsWith(t.dir))) run.add(t.key);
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
    if (run.size || ended.length) this.save();
    if (started.length || ended.length) this.onChange([...run], ended, started);
  }

  save() { try { fs.writeFileSync(this.file, JSON.stringify(this.data)); } catch {} }

  stop() { try { this.proc && this.proc.kill(); } catch {} this.save(); }
}

module.exports = Tracker;
