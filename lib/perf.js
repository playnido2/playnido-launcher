// Rendimiento en los juegos (tarjeta del juego en el menú rápido), como en la Steam Deck:
//  - Límite de FPS por juego, con lo que tenga el PC (native/perf/bin/perf.exe): el driver de NVIDIA, el de AMD (Radeon Chill con el
//    mínimo = el máximo o Frame Rate Target Control, por ADLX: native/perf/AmdX.cs; sin ADLX, el FRTC de ADL) o RivaTuner. Se pone al
//    abrir ese juego y, al cerrarlo, vuelve lo que hubiera antes en el PC (en AMD, todo: Chill, FRTC, Anti-Lag y Boost; si Playnido se
//    cerró mal con un límite puesto, se quita al volver a abrirlo). Si el PC no tiene con qué, la opción no sale.
//  - Contador encima del juego: apagado, solo los FPS o avanzado (FPS, CPU, GPU, RAM, VRAM y temperaturas). Lo dibuja perf.exe en una
//    ventana por capas de Windows (sin Chromium: con AMD, una ventana de Chromium encima del juego daba tirones) que no coge ni el foco
//    ni el ratón, arriba a la izquierda de la pantalla DEL JUEGO (con dos pantallas, la suya). Solo con un juego de PC abierto delante:
//    con Playnido, la capturadora, el Remote Play o una app delante no se ve ni se mide (abajo, «solo los juegos de PC»).
// Los FPS salen de Windows (ETW, como la Game Bar; hace falta un permiso que se pide una vez) o de RivaTuner si está abierto.
// (el usuario: «con el overlay activado en mi PC de doble monitor dan lagazos») perf.exe solo mide lo que hace falta: con el contador en
// «Solo FPS», solo los FPS; lo caro (GPU, temperaturas) solo en «Avanzado» o con el menú rápido abierto, y con una consulta cada 2 s.
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

let deps = null;   // { readJ, writeJ, log, running: () => [keys], dirOf: key => carpeta, game: key => g, foCap: key => fps | null, autoLimit?: key => fps, onManual?: (key, fps) => Promise, gen?: key => { mult, name } | null }
let proc = null, buf = '', last = null, caps = null, limitWait = [], curWait = [], capsWait = [], permWait = [], statsOn = 0, hudSent = 'off', gamesSent = null;
const STEPS = [0, 30, 40, 45, 50, 60, 72, 90, 100, 120, 144, 165, 240];
const MODES = ['off', 'fps', 'full'];
let restarts = [], stopping = false, idleT = null;
// (FPS objetivo, lib/fpsobjetivo.js: mide los FPS y la GPU de un juego un rato aunque no haya contador; quién lo pide y a quién avisar)
const extWant = new Map(), statsFns = new Set();
// (los cambios en los perfiles del driver de NVIDIA, de uno en uno: el límite de aquí y los de FPS objetivo -otro perf.exe- no se pisan)
let drsQ = Promise.resolve();
function drsLock(fn) { const p = drsQ.then(fn, fn); drsQ = p.catch(() => {}); return p; }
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

function clearPending() {
  for (const list of [curWait,limitWait,capsWait,permWait]) for (const done of list.splice(0)) done(null);
}
function start() {
  if (stopping) return null;
  if (proc) return proc;
  const e = exePath(); if (!e) return null;
  let p;
  try { p = spawn(e, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }); } catch (err) { deps.log(err); return null; }
  proc = p; buf = '';
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', d => {
    if (proc !== p) return;
    buf += d; let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (l.startsWith('{')) { try { last = JSON.parse(l); last.at = Date.now(); if (last.lim !== undefined && caps) caps.lim = last.lim || null; if (last.hudErr) deps.log(new Error('[rendimiento] contador: ' + last.hudErr)); for (const f of statsFns) { try { f(last); } catch {} } } catch {} }
      // (AMD: via, con qué se ha puesto -chill, frtc, adl, state- y, si ha fallado, por qué; st, todo lo de antes en una palabra -Chill,
      // FRTC, Anti-Lag, Boost: native/perf/AmdX.cs- para devolverlo tal cual)
      else if (l.startsWith('limit ')) { const [, r, n, by, via] = l.split(' '); const w = limitWait; limitWait = []; for (const f of w) f({ r, n: +n, by: by && by !== '-' ? by : null, via: via || null }); }
      else if (l.startsWith('curfps ')) { const [, n, by, st] = l.split(' '); const w = curWait; curWait = []; for (const f of w) f({ n: +n, by: by && by !== '-' ? by : null, st: st || null }); }
      else if (l.startsWith('caps ')) { try { caps = JSON.parse(l.slice(5)); } catch { caps = { lim: null }; } capsLog(caps); const w = capsWait; capsWait = []; for (const f of w) f(caps); }
      else if (l.startsWith('perm ')) { const w = permWait; permWait = []; for (const f of w) f(l.slice(5).trim()); }
      if (!l.startsWith('{') && statsOn === 0) idleLater();
    }
  });
  const unavailable = () => {
    if (proc !== p) return;
    proc = null; statsOn = 0; hudSent = 'off'; gamesSent = null; last = null;
    clearPending();
    // (si se ha caído con el contador puesto, vuelve; como mucho 3 veces por minuto)
    restarts = restarts.filter(t => Date.now() - t < 60000);
    if (!stopping && restarts.length < 3) { restarts.push(Date.now()); setTimeout(() => { if (!stopping) hudSync(); }, 2000); }
  };
  p.on('error', err => { deps.log(err); unavailable(); });
  p.on('exit', unavailable);
  // Una tubería cerrada no siempre va seguida de exit de inmediato.
  p.stdin.on('error', () => {
    if (proc !== p) return;
    unavailable();
    try { p.kill(); } catch {}
  });
  write('caps');
  gamesSent = null; gamesSync();   // (qué juegos hay abiertos, antes que nada más: sin eso no mide ni dibuja nada)
  return p;
}
function write(s) {
  const p = start();
  if (!p || p.stdin.destroyed || p.stdin.writableEnded || p.stdin.writable===false) return false;
  try { p.stdin.write(s + '\n'); return true; } catch { return false; }
}
function ask(line, list, ms) {
  return new Promise(r => {
    const done = value => { clearTimeout(timer); r(value); };
    const fail = () => {
      const i = list.indexOf(done);
      if (i >= 0) { list.splice(i,1); done(null); }
    };
    const timer=setTimeout(fail,ms || 6000);
    list.push(done);
    if (!write(line)) fail();
  });
}
// (24 s: en AMD, perf.exe puede tener que volver a mirar con qué limita -11 s, Lim.Best en native/perf/Perf.cs, si ADLX no contestó al
// arrancar- y luego preguntarlo -10,5 s-; con menos se daba por «sin respuesta» y la respuesta, tarde, le llegaba a la pregunta siguiente)
const curLimit = by => drsLock(() => ask('getfps' + (by ? ' ' + by : ''), curWait, 24000));
// (st: en AMD, lo de antes -curLimit- para devolverlo tal cual al quitar el límite)
const setLimit = (n, by, st) => drsLock(() => ask('fps ' + Math.max(0, Math.round(n)) + (by ? ' ' + by + (st && /^[\w:.-]+$/.test(st) ? ' ' + st : '') : ''), limitWait, 24000));
// (12-12-2026) con qué limita el driver de AMD (Radeon Chill o FRTC, por ADLX; o el FRTC de ADL), una vez por sesión en error.log: para
// saber qué pasa en otros PC
let capsLogged = false;
function capsLog(c) { if (capsLogged || !c || c.lim !== 'amd') return; capsLogged = true; try { deps.log('[rendimiento] AMD: el límite de FPS va con ' + (c.via === 'chill' ? 'Radeon Chill (ADLX)' : c.via === 'frtc' ? 'Frame Rate Target Control (ADLX)' : 'Frame Rate Target Control (ADL, driver sin ADLX)')); } catch {} }

// ---------- solo los juegos de PC ----------
// (10-12-2026, el usuario: «desactiva el contador de FPS y eso de la capturadora y remote y de las aplicaciones, tiene que funcionar
// únicamente en juegos») el rendimiento -contador y límite- es de los juegos de PC de la biblioteca que están abiertos. La capturadora y
// el Remote Play (ConsoleEnhancer) y las apps no son juegos de la biblioteca; un añadido a mano que sea un navegador, la capturadora, un
// Remote Play, Spotify, Discord o Steam, tampoco cuenta
const NOT_PC = /\\(chrome|msedge|firefox|opera|brave|vivaldi|iexplore|chromium|librewolf|waterfox|floorp|thorium|spotify|discord|steam|steamwebhelper|consoleenhancer(engine)?|cepuente[^\\]*|remoteplay|xboxpcapp|playnido|electron|obs(32|64)?|vlc|parsecd|moonlight|losslessscaling)\.exe$/i;
// (las apps que Steam vende y la biblioteca trae como juegos: Lossless Scaling -va a la vez que el juego: su límite se pondría a todo-,
// Wallpaper Engine, SteamVR, OBS, Soundpad)
const pcExecutable = exe => !NOT_PC.test(String(exe || ''));
const APP_DIR = /\\(lossless scaling|wallpaper_engine|steamvr|obs studio|soundpad)\\$/i;
function isPc(key) {
  let g = null; try { g = deps.game ? deps.game(key) : null; } catch {}
  if (g && g.store === 'custom' && g.launch && !pcExecutable(g.launch.exe)) return false;
  let d = null; try { d = deps.dirOf ? deps.dirOf(key) : null; } catch {}
  return !(d && APP_DIR.test(String(d)));
}
const pcKeys = () => deps.running().filter(isPc);
// A perf.exe, las carpetas de esos juegos: solo mide y dibuja el contador con uno de ellos delante (ni con la capturadora, ni con una app,
// ni con Playnido, aunque haya un juego abierto detrás), y lo quita en el acto si delante pasa otra cosa
// (una carpeta demasiado general -un añadido a mano suelto en C:\ o en Archivos de programa- valdría para cualquier programa: esa no)
const {installFolder} = require('./fpsmodel');
// (12-12-2026, el usuario: «si activas Smooth Motion o AFMF, muestra los FPS que se tienen con él puesto») con la generación del driver en
// el juego (lib/fpsobjetivo.js genFor), su carpeta va con «*2*Smooth Motion*o»: el contador enseña los FPS de la pantalla y, en «Avanzado», los del juego (o: ETW ya cuenta los generados)
function gamesSync() {
  if (!proc) { gamesSent = null; return; }
  const gen = k => { try { const x = deps.gen ? deps.gen(k) : null; return x && x.mult > 1 ? '*' + Math.round(x.mult) + '*' + String(x.name || '').replace(/[|*\r\n]/g, ' ').trim() + (x.seen ? '*o' : '') : ''; } catch { return ''; } };
  const l = pcKeys().map(k => { let d = null; try { d = deps.dirOf ? deps.dirOf(k) : null; } catch {} return installFolder(d) ? d + gen(k) : null; }).filter(Boolean).join('|');
  if (l !== gamesSent && write('games ' + l)) gamesSent = l;
}
// (10-12-2026, el usuario: «si se activa lo de FPS objetivo no dejes modificar lo del FPS lock») con FPS objetivo en ese juego, el límite
// es el suyo (lib/fpsobjetivo.js, isActive / limitFor): el del menú rápido ni se cambia ni cuenta. null = sin FPS objetivo; si no, sus FPS
// (0 = ninguno)
function foCap(key) { try { const v = deps.foCap ? deps.foCap(key) : null; return v == null ? null : Math.max(0, +v || 0); } catch { return null; } }

// Lo que se mide: 0 nada, 'fps' solo los FPS, 'full' todo (contador avanzado o menú rápido abierto, o FPS objetivo midiendo un juego)
function statsSync() {
  const h = hudWanted() ? cfg().hud : 'off';
  let want = h === 'full' ? 'full' : h === 'fps' ? 'fps' : 0;
  for (const v of extWant.values()) if (v === 'full' || (v === 'fps' && !want)) want = v;
  if (want === statsOn && (want === 0 || proc)) return;
  if (!want && !proc) { statsOn = 0; return; }
  statsOn = want;
  if (want) { clearTimeout(idleT); write('stats ' + want); }
  else if (proc) { try { proc.stdin.write('stats 0\n'); } catch {} idleLater(); }
}

// ---------- el límite: el del juego abierto o el de antes ----------
let applied = null;   // { key, n }
// (12-12-2026) el límite global de FPS objetivo (AMD: Radeon Chill / FRTC; Intel, RivaTuner; NVIDIA sin el perfil del juego), puesto ya
// antes de abrir el juego -lib/fpsobjetivo.js, beforeLaunchRun-: así el juego arranca con él (el driver de NVIDIA lee el global al arrancar
// cada proceso). pre: los juegos que se están abriendo; si en 3 minutos no se ven abiertos, vuelve lo de antes
const PRE_MS = 180000, pre = new Map();
let preT = null;
function cancelPreLimit(key) {
  pre.delete(key);
  if (!pre.size) clearTimeout(preT);
  return reapply();
}
function preLimit(key) {
  if (!key || !deps) return Promise.resolve(null);
  pre.set(key, Date.now());
  clearTimeout(preT); preT = setTimeout(() => { reapply(); }, PRE_MS + 2000);
  return reapply();
}
// (de uno en uno: dos a la vez -el de antes de abrir el juego y el de verlo abierto- leerían como «lo de antes» el límite recién puesto)
let applyQ = Promise.resolve();
function apply() { const p = applyQ.then(applyRun, applyRun); applyQ = p.catch(() => {}); return p; }
// (por qué no se ha podido poner, una vez por sesión y motivo, en error.log)
const noLimSaid = new Set();
function noLim(n, why) { if (noLimSaid.has(why)) return; noLimSaid.add(why); try { deps.log(new Error('[rendimiento] límite de FPS ' + n + ': no se ha podido poner (' + why + ')')); } catch {} }
async function readOriginal() {
  const vendor = deps.gpuVendor?.();
  const by = vendor === 'intel' ? 'rtss' : ['amd','nvidia'].includes(vendor) ? vendor : null;
  const original = await curLimit(by);
  if (original?.by && original.n >= 0) return original;
  if (by === 'rtss' || original?.by === 'rtss') return original;
  // RivaTuner ya instalado y en ejecución puede ser la única opción en este equipo.
  const other = await curLimit('rtss');
  return other?.by && other.n >= 0 ? other : original;
}
function rememberLimit(c) {
  setCfg(p => {
    p.orig = c.n; p.origBy = c.by;
    if (c.st) p.origSt = c.st; else delete p.origSt;
  });
}
async function setVerified(n,by,state) {
  const result = await setLimit(n,by,state);
  if (result?.r !== 'ok') return result;
  const current = await curLimit(by);
  if (result.by !== by || current?.by !== by || current.n !== n)
    return {...result,r:'verify',actual:current?.n};
  return result;
}
async function applyRun() {
  const now = Date.now(), runNow = pcKeys(), all = cfg().limits || {};
  for (const [k, t] of pre) if (now - t > PRE_MS || runNow.includes(k)) pre.delete(k);
  const run = [...runNow, ...[...pre.keys()].filter(k => !runNow.includes(k))];
  // (los juegos con FPS objetivo: el puesto a mano no cuenta, va el suyo -auto-)
  const lim = {}; for (const k of run) if (all[k] > 0 && foCap(k) == null) lim[k] = all[k];
  // (el que pone el usuario en el menú rápido manda; si no hay, el de FPS objetivo cuando el driver no lo lleva en el perfil del juego:
  // AMD, Intel o RivaTuner, que solo tienen el global)
  const auto = k => { try { return deps.autoLimit ? +deps.autoLimit(k) || 0 : 0; } catch { return 0; } };
  // (10-12-2026, el usuario: «arregla que el fps cap no hace nada») en NVIDIA el límite va al perfil del juego antes de abrirlo
  // (lib/fpsobjetivo.js): el driver solo lo lee al arrancar el juego, y puesto aquí -en el global, con el juego ya abierto- no hacía nada
  const key = (inProfile() ? null : run.find(k => lim[k] > 0)) || run.find(k => auto(k) > 0) || null;
  const want = key ? lim[key] || auto(key) : null;
  if (want) {
    if (applied && applied.n === want) {
      // (el usuario: «en el PC con AMD no se limitan los FPS») puesto antes de abrir el juego -preLimit-: al verlo ya abierto se mira una vez
      // que el driver lo sigue teniendo (en AMD, el juego al arrancar -su perfil de AMD Software- o el propio driver pueden cambiar Radeon
      // Chill / FRTC). Si no, se vuelve a poner y se dice en error.log
      if (applied.key!==key || (!applied.seen && runNow.includes(key))) {
        applied.key=key;
        applied.seen=runNow.includes(key);
        const c = await curLimit(cfg().origBy);
        if (c?.n === want && c.by === applied.by) return {r:'ok',n:want,by:applied.by,via:applied.via,same:true};
        if (!(c?.n >= 0)) { applied = null; return {r:'verify',n:want,by:cfg().origBy}; }
        deps.log(new Error('[rendimiento] límite de FPS ' + want + ': con el juego ya abierto el driver tenía ' + c.n + (c.st ? ' (' + c.st + ')' : '') + ': se vuelve a poner'));
      } else return { r: 'ok', n: want, by: applied.by, via: applied.via, same: true };
    }
    // (lo que había antes en el PC: se guarda una vez, con quién lo pone, para poder devolverlo)
    // (AMD: origSt, todo lo de antes -Chill con sus FPS, FRTC, Anti-Lag y Boost, que el driver apaga al encender Chill-: se guarda antes de
    // tocar nada, así vuelve tal cual también si Playnido se cierra mal -init-)
    if (cfg().orig == null) {
      const c = await readOriginal();
      if (!c || c.n == null || c.n < 0 || !c.by) {
        noLim(want, !c ? 'perf.exe sin respuesta' : !c.by ? 'este PC no tiene con qué: ni el limitador del driver ni RivaTuner' : 'no se sabe el límite de ahora para poder devolverlo');
        return { r: 'none' };
      }
      rememberLimit(c);
      if (c.by === 'amd') deps.log('[rendimiento] AMD: lo de antes: ' + (c.st || c.n + ' FPS'));
    }
    const {orig,origBy,origSt} = cfg();
    let r = await setVerified(want,origBy);
    if (r?.r !== 'ok') {
      applied = null;
      // Un intento fallido puede haber dejado un límite más bajo. No
      // encadenar dos limitadores si no podemos confirmar la recuperación.
      const current = await curLimit(origBy);
      const intact = current?.by === origBy && current?.n === orig && (!origSt || current.st === origSt);
      const restored = intact || (await setVerified(orig,origBy,origSt))?.r === 'ok';
      if (restored && origBy !== 'rtss' && (!orig || orig >= want)) {
        const rtss = await curLimit('rtss');
        if (rtss?.by === 'rtss' && rtss.n >= 0) {
          rememberLimit(rtss);
          r = await setVerified(want,'rtss');
          if (r?.r !== 'ok') await setVerified(rtss.n,'rtss');
        }
      } else if (restored && orig > 0 && orig < want) {
        r = {...(r || {r:'error'}), blockedBy:orig};
      }
    }
    if (r && r.r === 'ok') applied = { key, n: want, by: r.by, via: r.via, seen: runNow.includes(key) };
    if (r && r.r !== 'ok') deps.log(new Error('[rendimiento] límite de FPS ' + want + ' (' + (r.by || 'nada') + (r.via ? ', ' + r.via : '') + '): ' + r.r));
    else if (r && r.by === 'amd') deps.log('[rendimiento] AMD: límite de FPS ' + want + ' puesto (' + (r.via || '?') + ')');
    if (!r) noLim(want, 'perf.exe sin respuesta al ponerlo');
    return r || { r: 'error' };
  }
  const orig = cfg().orig;
  if (orig != null) {
    const r = await setVerified(orig, cfg().origBy, cfg().origSt);
    if (r && r.by === 'amd') deps.log('[rendimiento] AMD: lo de antes, devuelto (' + (cfg().origSt || orig + ' FPS') + '): ' + r.r + (r.via ? ' (' + r.via + ')' : ''));
    else if (!r || r.r !== 'ok') deps.log(new Error('[rendimiento] límite de FPS: no se ha podido devolver el de antes (' + orig + ', ' + (cfg().origBy || '?') + '): ' + (r ? r.r : 'perf.exe sin respuesta')));
    // (ya no hay con qué devolverlo, p. ej. RivaTuner cerrado: se olvida, para no intentarlo cada vez)
    if (r?.r === 'ok') { setCfg(p => { delete p.orig; delete p.origBy; delete p.origSt; }); applied = null; }
    return r || { r: 'error' };
  }
  applied = null;
  return { r: 'ok', n: 0 };
}

// ---------- el contador encima del juego ----------
function hudWanted() { return MODES.includes(cfg().hud) && cfg().hud !== 'off' && pcKeys().length > 0; }
// (perf.exe lo dibuja y lo pone en la pantalla del juego; aquí solo se le dice si va, cómo y con qué juegos)
function hudSync() {
  gamesSync();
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
  let now; try { now = deps.limitNow ? deps.limitNow(key) : undefined; } catch { now = undefined; }
  // (fo: con FPS objetivo en este juego, su límite -el menú rápido lo enseña sin poder cambiarlo-; pc: false = no es un juego de PC, sin
  // rendimiento)
  const fc = foCap(key);
  return { key, hud: MODES.includes(c.hud) ? c.hud : 'off', limit: (c.limits || {})[key] || 0, fo: fc == null ? null : { cap: fc }, pc: isPc(key), steps: STEPS, inProfile: inProfile(), limitNow: now, lim: caps ? caps.lim || null : undefined,
    etw: s ? s.etw : null, rtss: s ? !!s.rtss : null, permAt: c.permAt || 0, s, ok: !!exePath() };
}
async function stepLimit(key, dir) {
  if (!key) return { error: 'Sin juego' };
  // (con FPS objetivo en este juego, el límite es el suyo: desde aquí -ni por ningún otro camino- no se cambia)
  const fc = foCap(key); if (fc != null) return { n: fc, r: 'fo' };
  const curN = (cfg().limits || {})[key] || 0;
  let i = STEPS.indexOf(curN); if (i < 0) i = STEPS.findIndex(x => x > curN) - 1;
  const n = STEPS[Math.max(0, Math.min(STEPS.length - 1, i + (dir > 0 ? 1 : -1)))];
  setCfg(p => { p.limits = p.limits || {}; if (n > 0) p.limits[key] = n; else delete p.limits[key]; });
  // (FPS objetivo con su límite en el perfil de NVIDIA de este juego: lo aparta antes, o el de aquí -en el global- no se notaría)
  if (deps.onManual) { try { await deps.onManual(key, n); } catch (err) { deps.log(err); } }
  // (NVIDIA con el juego abierto: no se puede cambiar hasta volver a abrirlo)
  if (inProfile()) { await apply(); return { n, r: deps.running().includes(key) ? 'next' : 'ok' }; }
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
function stop() {
  stopping=true;
  clearTimeout(idleT); clearTimeout(preT); pre.clear();
  const p=proc;
  proc=null;
  clearPending();
  if (!p) return;
  try { if (!p.stdin.destroyed && !p.stdin.writableEnded) p.stdin.write('quit\n'); } catch {}
  const timer=setTimeout(()=>{ try { if (p.exitCode==null) p.kill(); } catch {} },1500);
  p.once('exit',()=>clearTimeout(timer));
  timer.unref?.();
}
// ---------- para FPS objetivo (lib/fpsobjetivo.js) ----------
// Medir un rato aunque el contador esté apagado: want('fpsobj', 'full') / want('fpsobj', 0); onStats recibe cada línea de datos (1 por s)
function want(tag, level) { if (level) extWant.set(tag, level === 'full' ? 'full' : 'fps'); else extWant.delete(tag); statsSync(); if (!level && statsOn === 0) idleLater(); }
function onStats(fn) { statsFns.add(fn); return () => statsFns.delete(fn); }
// (el límite automático de FPS objetivo -AMD, Intel, RivaTuner-: quién lo da, y volver a mirarlo cuando cambia; onManual: avisarle de
// los cambios del menú rápido)
function setAuto(fn, onManual, inProf, now, gpuVendor) { if (deps) { deps.gpuVendor = gpuVendor; deps.autoLimit = fn; deps.onManual = onManual || null; deps.inProfile = inProf || null; deps.limitNow = now || null; } }
function inProfile() { try { return !!(deps.inProfile && deps.inProfile()); } catch { return false; } }
function reapply() { return apply().catch(err => { deps.log(err); return { r: 'error' }; }); }
// (al salir de Playnido con un juego limitado, el límite se queda hasta volver: así no se pierde a mitad de partida)
module.exports = { pcExecutable, init, onRunning, info, stepLimit, setHud, qcOpen, permFps, stop, exePath, drsLock, want, onStats, setAuto, reapply, preLimit, cancelPreLimit };
