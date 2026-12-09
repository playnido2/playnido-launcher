// Rendimiento en los juegos (tarjeta del juego en el menú rápido), como en la Steam Deck:
//  - Límite de FPS por juego, con lo que tenga el PC (native/perf/bin/perf.exe): el driver de NVIDIA, el de AMD (Frame Rate Target
//    Control) o RivaTuner. Se pone al abrir ese juego y, al cerrarlo, vuelve el que hubiera antes en el PC (si Playnido se cerró mal
//    con un límite puesto, se quita al volver a abrirlo). Si el PC no tiene con qué, la opción no sale.
//  - Contador encima del juego: apagado, solo los FPS o avanzado (FPS, CPU, GPU, RAM, VRAM y temperaturas). Lo dibuja perf.exe en una
//    ventana por capas de Windows (sin Chromium: con AMD, una ventana de Chromium encima del juego daba tirones) que no coge ni el foco
//    ni el ratón, arriba a la izquierda de la pantalla DEL JUEGO (con dos pantallas, la suya). Con Playnido delante no se ve.
// Los FPS salen de Windows (ETW, como la Game Bar; hace falta un permiso que se pide una vez) o de RivaTuner si está abierto.
// (el usuario: «con el overlay activado en mi PC de doble monitor dan lagazos») perf.exe solo mide lo que hace falta: con el contador en
// «Solo FPS», solo los FPS; lo caro (GPU, temperaturas) solo en «Avanzado» o con el menú rápido abierto, y con una consulta cada 2 s.
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

let deps = null;   // { readJ, writeJ, log, running: () => [keys] }
let proc = null, buf = '', last = null, caps = null, limitWait = [], curWait = [], capsWait = [], permWait = [], statsOn = 0, hudSent = 'off';
const STEPS = [0, 30, 40, 45, 50, 60, 72, 90, 100, 120, 144, 165, 240];
const MODES = ['off', 'fps', 'full'];
let restarts = [], stopping = false, idleT = null;
// (sin contador ni menú rápido ni nada pendiente durante 1 min, perf.exe se cierra: vuelve solo cuando haga falta)
function idleLater() {
  clearTimeout(idleT);
  idleT = setTimeout(() => {
    if (proc && statsOn === 0 && hudSent === 'off' && ![limitWait, curWait, capsWait, permWait].some(l => l.length)) { try { proc.stdin.write('quit\n'); } catch {} }
  }, 60000);
}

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
      if (l.startsWith('{')) { try { last = JSON.parse(l); last.at = Date.now(); if (last.lim !== undefined && caps) caps.lim = last.lim || null; if (last.hudErr) deps.log(new Error('[rendimiento] contador: ' + last.hudErr)); } catch {} }
      else if (l.startsWith('limit ')) { const [, r, n, by] = l.split(' '); const w = limitWait; limitWait = []; for (const f of w) f({ r, n: +n, by: by && by !== '-' ? by : null }); }
      else if (l.startsWith('curfps ')) { const [, n, by] = l.split(' '); const w = curWait; curWait = []; for (const f of w) f({ n: +n, by: by && by !== '-' ? by : null }); }
      else if (l.startsWith('caps ')) { try { caps = JSON.parse(l.slice(5)); } catch { caps = { lim: null }; } const w = capsWait; capsWait = []; for (const f of w) f(caps); }
      else if (l.startsWith('perm ')) { const w = permWait; permWait = []; for (const f of w) f(l.slice(5).trim()); }
      if (!l.startsWith('{') && statsOn === 0) idleLater();
    }
  });
  p.on('error', err => { deps.log(err); if (proc === p) proc = null; });
  p.on('exit', () => {
    if (proc !== p) return;
    proc = null; statsOn = 0; hudSent = 'off';
    // (si se ha caído con el contador puesto, vuelve; como mucho 3 veces por minuto)
    restarts = restarts.filter(t => Date.now() - t < 60000);
    if (!stopping && restarts.length < 3) { restarts.push(Date.now()); setTimeout(() => { if (!stopping) hudSync(); }, 2000); }
  });
  try { p.stdin.on('error', () => {}); } catch {}
  write('caps');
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
const curLimit = by => ask('getfps' + (by ? ' ' + by : ''), curWait, 12000);
const setLimit = (n, by) => ask('fps ' + Math.max(0, Math.round(n)) + (by ? ' ' + by : ''), limitWait, 15000);

// Lo que se mide: 0 nada, 'fps' solo los FPS, 'full' todo (contador avanzado o menú rápido abierto)
function statsSync() {
  const h = hudWanted() ? cfg().hud : 'off';
  const want = h === 'full' ? 'full' : h === 'fps' ? 'fps' : 0;
  if (want === statsOn && (want === 0 || proc)) return;
  if (!want && !proc) { statsOn = 0; return; }
  statsOn = want;
  if (want) { clearTimeout(idleT); write('stats ' + want); }
  else if (proc) { try { proc.stdin.write('stats 0\n'); } catch {} idleLater(); }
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
    // (lo que había antes en el PC: se guarda una vez, con quién lo pone, para poder devolverlo)
    if (cfg().orig == null) {
      const c = await curLimit();
      if (!c || c.n == null || c.n < 0 || !c.by) return { r: 'none' };
      setCfg(p => { p.orig = c.n; p.origBy = c.by; });
    }
    const r = await setLimit(want, cfg().origBy);
    if (r && r.r === 'ok') applied = { key, n: want };
    if (r && r.r !== 'ok') deps.log(new Error('[rendimiento] límite de FPS ' + want + ' (' + (r.by || 'nada') + '): ' + r.r));
    return r || { r: 'error' };
  }
  const orig = cfg().orig;
  if (orig != null) {
    const r = await setLimit(orig, cfg().origBy);
    // (ya no hay con qué devolverlo, p. ej. RivaTuner cerrado: se olvida, para no intentarlo cada vez)
    if (r && (r.r === 'ok' || r.r === 'none')) { setCfg(p => { delete p.orig; delete p.origBy; }); applied = null; }
    return r || { r: 'error' };
  }
  applied = null;
  return { r: 'ok', n: 0 };
}

// ---------- el contador encima del juego ----------
function hudWanted() { return MODES.includes(cfg().hud) && cfg().hud !== 'off' && deps.running().length > 0; }
// (perf.exe lo dibuja y lo pone en la pantalla del juego; aquí solo se le dice si va y cómo)
function hudSync() {
  statsSync();
  const m = hudWanted() ? cfg().hud : 'off';
  if (m === hudSent && (m === 'off' || proc)) return;
  if (m === 'off' && !proc) { hudSent = 'off'; return; }
  if (write('hud ' + m)) hudSent = m;
  if (m === 'off') idleLater();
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
  if (!caps && exePath()) start();   // (pregunta con qué se puede limitar; la respuesta llega enseguida)
  const s = last && Date.now() - last.at < 4000 ? last : null;
  return { hud: MODES.includes(c.hud) ? c.hud : 'off', limit: (c.limits || {})[key] || 0, steps: STEPS, lim: caps ? caps.lim || null : undefined,
    etw: s ? s.etw : null, rtss: s ? !!s.rtss : null, permAt: c.permAt || 0, s, ok: !!exePath() };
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
// El permiso de Windows para contar FPS (una vez; Windows lo aplica al volver a iniciar sesión)
async function permFps() {
  const r = await ask('permfps', permWait, 200000);
  if (r === 'ok' || r === 'already') setCfg(p => { p.permAt = Date.now(); });
  return { r: r || 'error' };
}
// (09-12-2026) el menú rápido ya no enseña las cifras: abrirlo no pone a medir nada (antes medía todo, también la GPU, mientras estaba abierto)
function qcOpen(on) { qcStats = !!on; }
function stop() { stopping = true; if (proc) { try { proc.stdin.write('quit\n'); } catch {} const p = proc; setTimeout(() => { try { p.kill(); } catch {} }, 1500); proc = null; } }
// (al salir de Playnido con un juego limitado, el límite se queda hasta volver: así no se pierde a mitad de partida)
module.exports = { init, onRunning, info, stepLimit, setHud, qcOpen, permFps, stop };
