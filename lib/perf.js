// Rendimiento en los juegos (tarjeta del juego en el menú rápido), como en la Steam Deck:
//  - Límite de FPS por juego (el del driver de NVIDIA; native/perf/bin/perf.exe). Se pone al abrir ese juego y, al cerrarlo, vuelve el
//    que hubiera antes en el PC (si Playnido se cerró mal con un límite puesto, se quita al volver a abrirlo).
//  - Contador encima del juego: apagado, solo los FPS o avanzado (FPS, CPU, GPU, RAM, VRAM y temperaturas). Una ventana transparente que
//    no coge ni el foco ni el ratón, arriba a la izquierda de la pantalla del juego.
// Los FPS salen de RivaTuner Statistics Server si está abierto (sin él, Windows solo deja medirlos con permisos de administrador).
const { BrowserWindow, screen } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

let deps = null;   // { readJ, writeJ, log, running: () => [keys], gameTitle: key => title }
let proc = null, buf = '', last = null, limitWait = [], curWait = [], hud = null, statsOn = false;
const STEPS = [0, 30, 40, 45, 50, 60, 72, 90, 100, 120, 144, 165, 240];
const MODES = ['off', 'fps', 'full'];

function exePath() {
  const p = path.join(__dirname, '..', 'native', 'perf', 'bin', 'perf.exe').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
  return fs.existsSync(p) ? p : null;
}
function cfg() { const c = deps.readJ('config.json', {}); return c.perf || {}; }
function setCfg(fn) { const c = deps.readJ('config.json', {}); c.perf = c.perf || {}; fn(c.perf); deps.writeJ('config.json', c); return c.perf; }

function start() {
  if (proc) return proc;
  const e = exePath(); if (!e) return null;
  let p;
  try { p = spawn(e, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }); } catch (err) { deps.log(err); return null; }
  proc = p; buf = '';
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', d => {
    buf += d; let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (l.startsWith('{')) { try { last = JSON.parse(l); last.at = Date.now(); hudSend(); } catch {} }
      else if (l.startsWith('limit ')) { const [, r, n] = l.split(' '); const w = limitWait; limitWait = []; for (const f of w) f({ r, n: +n }); }
      else if (l.startsWith('curfps ')) { const w = curWait; curWait = []; for (const f of w) f(+l.slice(7)); }
    }
  });
  p.on('error', err => { deps.log(err); if (proc === p) proc = null; });
  p.on('exit', () => { if (proc === p) { proc = null; statsOn = false; } });
  if (statsOn) write('stats 1');
  return p;
}
function write(s) { const p = start(); if (!p) return false; try { p.stdin.write(s + '\n'); return true; } catch { return false; } }
function ask(line, list, ms) {
  return new Promise(r => {
    if (!write(line)) return r(null);
    list.push(r);
    setTimeout(() => { const i = list.indexOf(r); if (i >= 0) { list.splice(i, 1); r(null); } }, ms || 6000);
  });
}
const curLimit = () => ask('getfps', curWait);
const setLimit = n => ask('fps ' + Math.max(0, Math.round(n)), limitWait);
function stats(on) {
  if (on === statsOn) return;
  statsOn = on;
  if (on) write('stats 1');
  else if (proc) { try { proc.stdin.write('stats 0\n'); } catch {} }
}

// ---------- el límite: el del juego abierto o el de antes ----------
let applied = null;   // { key, n }
async function apply() {
  const run = deps.running();
  const lim = cfg().limits || {};
  const key = run.find(k => lim[k] > 0) || null;
  const want = key ? lim[key] : null;
  if (want) {
    if (applied && applied.n === want) return { r: 'ok', n: want };
    // (lo que había antes en el PC: se guarda una vez para poder devolverlo)
    if (cfg().orig == null) { const c = await curLimit(); if (c == null || c < 0) return { r: 'nonvidia' }; setCfg(p => { p.orig = c; }); }
    const r = await setLimit(want);
    if (r && r.r === 'ok') applied = { key, n: want };
    if (r && r.r !== 'ok') deps.log(new Error('[rendimiento] límite de FPS ' + want + ': ' + r.r));
    return r || { r: 'error' };
  }
  const orig = cfg().orig;
  if (orig != null) {
    const r = await setLimit(orig);
    if (r && r.r === 'ok') { setCfg(p => { delete p.orig; }); applied = null; }
    return r || { r: 'error' };
  }
  applied = null;
  return { r: 'ok', n: 0 };
}

// ---------- el contador encima del juego ----------
function hudWanted() { return MODES.includes(cfg().hud) && cfg().hud !== 'off' && deps.running().length > 0; }
function hudSync() {
  const want = hudWanted();
  if (!want) { if (hud && !hud.isDestroyed()) hud.destroy(); hud = null; stats(qcStats); return; }
  stats(true);
  if (hud && !hud.isDestroyed()) { hudSend(); return; }
  const d = screen.getPrimaryDisplay().bounds;
  hud = new BrowserWindow({ x: d.x + 16, y: d.y + 16, width: 380, height: 230, frame: false, transparent: true, resizable: false, movable: false, focusable: false,
    skipTaskbar: true, alwaysOnTop: true, show: false, hasShadow: false, backgroundColor: '#00000000', title: 'Playnido HUD',
    webPreferences: { preload: path.join(__dirname, '..', 'perfpre.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false } });
  hud.setAlwaysOnTop(true, 'screen-saver');
  hud.setIgnoreMouseEvents(true);
  hud.webContents.on('will-navigate', e => e.preventDefault());
  hud.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  hud.loadFile(path.join(__dirname, '..', 'renderer', 'perf.html'));
  hud.webContents.once('did-finish-load', () => { if (hud && !hud.isDestroyed()) { hud.showInactive(); hudSend(); } });
  hud.on('closed', () => { hud = null; });
}
function hudSend() {
  if (!hud || hud.isDestroyed()) return;
  try { hud.webContents.send('perf:data', { mode: cfg().hud, s: last }); } catch {}
}
let qcStats = false;   // (el menú rápido abierto en la tarjeta del juego: los datos al día también sin el contador)

// ---------- lo que usa main.js ----------
function init(d) {
  deps = d;
  // (Playnido cerrado mal con un límite puesto: fuera, si no hay juego)
  if (cfg().orig != null) setTimeout(() => { if (!deps.running().length) apply().catch(deps.log); }, 15000);
}
async function onRunning() { hudSync(); try { await apply(); } catch (err) { deps.log(err); } }
function info(key) {
  const c = cfg();
  return { hud: MODES.includes(c.hud) ? c.hud : 'off', limit: (c.limits || {})[key] || 0, steps: STEPS, nvidia: last ? last.gpuTemp != null : null, rtss: last ? !!last.rtss : null, s: last && Date.now() - last.at < 4000 ? last : null, ok: !!exePath() };
}
async function stepLimit(key, dir) {
  if (!key) return { error: 'Sin juego' };
  const curN = (cfg().limits || {})[key] || 0;
  let i = STEPS.indexOf(curN); if (i < 0) i = STEPS.findIndex(x => x > curN) - 1;
  const n = STEPS[Math.max(0, Math.min(STEPS.length - 1, i + (dir > 0 ? 1 : -1)))];
  setCfg(p => { p.limits = p.limits || {}; if (n > 0) p.limits[key] = n; else delete p.limits[key]; });
  const r = await apply();
  return { n, r: r && r.r };
}
function setHud(mode) {
  if (!MODES.includes(mode)) mode = MODES[(MODES.indexOf(cfg().hud) + 1) % MODES.length] || 'fps';
  setCfg(p => { p.hud = mode; });
  hudSync();
  return mode;
}
function qcOpen(on) { qcStats = !!on; if (!hudWanted()) stats(qcStats); }
function stop() { try { if (hud && !hud.isDestroyed()) hud.destroy(); } catch {} if (proc) { try { proc.stdin.write('quit\n'); } catch {} const p = proc; setTimeout(() => { try { p.kill(); } catch {} }, 1500); proc = null; } }
// (al salir de Playnido con un juego limitado, el límite se queda hasta volver: así no se pierde a mitad de partida)
module.exports = { init, onRunning, info, stepLimit, setHud, qcOpen, stop };
