// Integración con ConsoleEnhancer: lo encuentra solo, lee su estado y cambia sus ajustes principales.
const fs = require('fs');
const path = require('path');
const os = require('os');

const SET = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'ConsoleEnhancer', 'settings');
const G = f => path.join(SET, 'games', f);
const INI = path.join(SET, 'consoleenhancer.ini');

const read = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
const exists = p => { try { fs.accessSync(p); return true; } catch { return false; } };

// Busca ConsoleEnhancer.exe en las carpetas habituales y se queda con el más reciente.
function find(extraDirs = []) {
  // (Playnido Capture, el que instala Playnido: lib/capinstall.js) primero
  const own = require('./capinstall').exe();
  if (exists(own)) { lastExe = own; return own; }
  const home = os.homedir();
  const bases = [...extraDirs, path.join(home, 'Downloads'), path.join(home, 'Desktop'), path.join(home, 'Documents'), path.join(home, 'OneDrive', 'Desktop'), 'C:\\', 'D:\\', 'E:\\', 'C:\\Juegos', 'D:\\Juegos'];
  const found = [];
  const look = dir => {
    const exe = path.join(dir, 'ConsoleEnhancer.exe');
    if (exists(exe)) try { found.push({ exe, t: fs.statSync(exe).mtimeMs }); } catch {}
  };
  for (const b of bases) {
    look(b);
    let ents = [];
    try { ents = fs.readdirSync(b, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) if (e.isDirectory() && /console\s*enhancer/i.test(e.name)) {
      look(path.join(b, e.name));
      try { for (const s of fs.readdirSync(path.join(b, e.name), { withFileTypes: true })) if (s.isDirectory()) look(path.join(b, e.name, s.name)); } catch {}
    }
  }
  // Las copias de compilación (carpetas bin/src de un código fuente) van al final.
  const dev = p => /\\(bin|src|obj|debug|release)\\/i.test(p);
  found.sort((a, b) => dev(a.exe) - dev(b.exe) || b.t - a.t);
  lastExe = found.length ? found[0].exe : null;
  return lastExe;
}

// ---------- Neural Rendering: el archivo del usuario ----------
// (el usuario: «llámalo Neural Rendering y que pregunte si tengo el archivo, para que sea
// totalmente legal») Ni Playnido ni ConsoleEnhancer traen este archivo ni lo descargan: solo se usa si el usuario lo tiene y lo elige.
// Se copia a la carpeta extras de ConsoleEnhancer, que es donde lo busca su motor.
let lastExe = null;
const NR_DLL = 'nvngx_dlssnr.dll';
const nrPath = () => lastExe ? path.join(path.dirname(lastExe), 'extras', NR_DLL) : null;
const nrHas = () => { const p = nrPath(); return !!p && exists(p); };
function nrAdd(src) {
  const dst = nrPath(); if (!dst) throw new Error('Falta instalar Playnido Capture');
  const fd = fs.openSync(src, 'r'), b = Buffer.alloc(2); fs.readSync(fd, b, 0, 2, 0); fs.closeSync(fd);
  if (b.toString('latin1') !== 'MZ') throw new Error('Ese archivo no es una DLL');
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  return true;
}
function nrRemove() {
  const p = nrPath(); if (p && exists(p)) fs.unlinkSync(p);
  try { fileSet('dlss5_on.txt', '0'); } catch {}
  return true;
}

// ---------- lectura del .ini (la última línea de cada clave es la que vale) ----------
function iniGet(key) {
  const txt = read(INI);
  if (!txt) return null;
  let v = null;
  for (const line of txt.split(/\r?\n/)) { const m = line.match(/^([a-z0-9_]+)=(.*)$/i); if (m && m[1] === key) v = m[2].trim(); }
  return v;
}
function iniSet(key, value) {
  const txt = read(INI);
  if (txt == null) throw new Error('No encuentro los ajustes de la capturadora');
  const bak = INI + '.nexoplay-copia';
  if (!exists(bak)) fs.writeFileSync(bak, txt);
  const lines = txt.split(/\r?\n/);
  let idx = -1;
  lines.forEach((l, i) => { if (l.startsWith(key + '=')) idx = i; });
  if (idx >= 0) lines[idx] = `${key}=${value}`; else lines.push(`${key}=${value}`);
  fs.writeFileSync(INI, lines.join('\r\n'));
}
// (una prueba del 08-12 que no funcionó: con la mejora de imagen de una app se ponía mando_app=xi:9 para que la consola no leyera el mando,
// pero lo lee igual y, al cerrarse, la consola guarda sus ajustes y lo dejaba puesto. padOff(false) lo quita si quedó así)
const PAD_SAVE = () => path.join(path.dirname(INI), 'playnido-mando_app.txt');
function padOff() {
  const f = PAD_SAVE();
  if (!exists(f) && iniGet('mando_app') !== 'xi:9') return;
  const v = exists(f) ? (read(f) || '').replace(/^v=/, '').trim() : '';
  if (v && v !== 'xi:9') iniSet('mando_app', v);
  else { const txt = read(INI); if (txt != null) fs.writeFileSync(INI, txt.split(/\r?\n/).filter(l => !l.startsWith('mando_app=')).join('\r\n')); }
  if (exists(f)) fs.unlinkSync(f);
}
const fileGet = f => { const t = read(G(f)); return t == null ? null : t.trim(); };
const fileSet = (f, v) => fs.writeFileSync(G(f), String(v));
function kvGet(f, key) { const t = read(G(f)) || ''; const m = t.match(new RegExp('^' + key + '=(.*)$', 'm')); return m ? m[1].trim() : null; }
function kvSet(f, key, v) {
  let t = read(G(f)) || '';
  const re = new RegExp('^' + key + '=.*$', 'm');
  t = re.test(t) ? t.replace(re, `${key}=${v}`) : (t.replace(/\s*$/, '') + `\r\n${key}=${v}\r\n`);
  fs.writeFileSync(G(f), t);
}

// ---------- ajustes que se pueden cambiar con el mando ----------
const lista = k => (iniGet(k) || '').split(',').map(s => s.trim()).filter(Boolean);
const SETTINGS = [
  { id: 'modo', name: 'Modo de imagen', desc: 'Fotogramas por segundo a los que trabaja la cadena.',
    get: () => fileGet('mode.txt') || '60', opts: () => ['30', '60', ...(iniGet('permitir_120') === '0' ? [] : ['120'])],
    label: v => `${v} FPS`, set: v => fileSet('mode.txt', v) },
  { id: 'framegen', name: 'Generación de fotogramas', desc: 'Inventa fotogramas intermedios para que se vea más fluido.',
    get: () => fileGet('framegen.txt') || '0', opts: () => ['0', '1'], label: v => (v === '1' ? 'Activada' : 'Desactivada'), set: v => fileSet('framegen.txt', v) },
  { id: 'gentipo', name: 'Tipo de generación', desc: 'Qué tecnología genera los fotogramas.',
    // (sin FSR 3.1 FG ni Enhanced FG: quitadas de la consola; quedan XeFG, VFG y Smooth Motion)
    get: () => iniGet('generacion_tipo') || 'smooth', opts: () => { const l = (lista('generacion_lista_60').length ? lista('generacion_lista_60') : ['smooth', 'xess']).filter(t => t !== 'fsr3' && t !== 'efg' && t !== 'dlss'); if (!l.includes('vfg') && lista('generacion_lista_60').includes('vfg')) l.push('vfg'); return l.length ? l : ['smooth', 'xess']; },
    label: v => ({ smooth: 'Smooth Motion (NVIDIA)', xess: 'XeFG (Intel)', fsr3: 'FSR 3 (AMD)', vfg: 'VFG', efg: 'Enhanced FG' }[v] || v),
    set: v => { iniSet('generacion_tipo', v); iniSet('generacion_tipo_60', v); iniSet('generacion_tipo_30', v); } },
  { id: 'dlss5', name: 'Neural Rendering', desc: 'Afina la imagen con tu propio archivo de Neural Rendering (no viene con Playnido).',
    get: () => fileGet('dlss5_on.txt') || '0', opts: () => ['0', '1'], label: v => (v === '1' ? 'Activado' : 'Desactivado'), set: v => fileSet('dlss5_on.txt', v) },
  { id: 'dlss5nivel', name: 'Nivel de Neural Rendering', desc: 'Más nivel, más detalle y más carga para la gráfica.',
    get: () => fileGet('dlss5_level.txt') || '1', opts: () => ['1', '2', '3', '4'], label: v => `Nivel ${v}`, set: v => fileSet('dlss5_level.txt', v) },
  { id: 'rtxhdr', name: 'RTX HDR', desc: 'Convierte la imagen de la consola a HDR con la gráfica NVIDIA.',
    get: () => iniGet('rtx_hdr') || '0', opts: () => ['0', '1'], label: v => (v === '1' ? 'Activado' : 'Desactivado'), set: v => iniSet('rtx_hdr', v) },
  { id: 'autops5', name: 'Abrir al encender la PS5', desc: 'La consola se abre sola cuando la capturadora ve la PS5.',
    get: () => kvGet('encendido.txt', 'auto_ps5') || '0', opts: () => ['0', '1'], label: v => (v === '1' ? 'Sí' : 'No'), set: v => kvSet('encendido.txt', 'auto_ps5', v) },
  { id: 'autosw2', name: 'Abrir al encender la Switch 2', desc: 'La consola se abre sola cuando la capturadora ve la Switch 2.',
    get: () => kvGet('encendido.txt', 'auto_switch2') || '0', opts: () => ['0', '1'], label: v => (v === '1' ? 'Sí' : 'No'), set: v => kvSet('encendido.txt', 'auto_switch2', v) },
  { id: 'apagar', name: 'Al apagar la consola', desc: 'Qué hace el PC cuando apagas la consola.',
    get: () => (iniGet('apagar_pc') === '1' ? (iniGet('apagar_pc_modo') || 'apagar') : 'nada'), opts: () => ['nada', 'espera', 'apagar'],
    label: v => ({ nada: 'No hacer nada', espera: 'Reposo (como una consola)', apagar: 'Apagar el PC' }[v]),
    set: v => { if (v === 'nada') iniSet('apagar_pc', '0'); else { iniSet('apagar_pc', '1'); iniSet('apagar_pc_modo', v); } } },
];

function settings() {
  // (Neural Rendering, solo si el usuario ha puesto su archivo)
  return SETTINGS.filter(s => !/^dlss5/.test(s.id) || nrHas()).map(s => { const v = s.get(); return { id: s.id, name: s.name, desc: s.desc, value: v, label: s.label(v), options: s.opts().map(o => ({ v: o, label: s.label(o) })) }; });
}
function cycle(id) {
  const s = SETTINGS.find(x => x.id === id);
  if (!s) throw new Error('Ajuste desconocido');
  const opts = s.opts(), v = s.get();
  const nv = opts[(opts.indexOf(v) + 1) % opts.length];
  s.set(nv);
  return settings();
}

// ---------- estado: consola, último juego y juegos reconocidos ----------
const CONSOLE_NAME = { ps5: 'PlayStation 5', switch2: 'Nintendo Switch 2', ps4: 'PlayStation 4', xbox: 'Xbox' };
function info() {
  if (!exists(SET)) return { installed: false };
  const last = {};
  for (const l of (read(G('console_last_game.txt')) || '').split(/\r?\n/)) {
    const m = l.match(/^([a-z0-9]+)\|(.+)$/i);
    if (m) last[m[1]] = m[2].replace(/^PS5:\s*/, '');
  }
  const games = [];
  for (const l of (read(G('profiles.txt')) || '').split(/\r?\n/)) {
    if (!l || l.startsWith('#')) continue;
    const p = l.split('|');
    const name = p[0];
    if (!name || name === 'Consola') continue;
    const m = name.match(/^(PS5|PS4|Switch 2|Switch2):\s*(.+)$/i);
    games.push({ name: m ? m[2] : name, console: m ? (/ps/i.test(m[1]) ? m[1].toLowerCase() : 'switch2') : 'switch2', mode: p[6] || null });
  }
  const cons = fileGet('console.txt') || null;
  return {
    installed: true, console: cons, consoleName: CONSOLE_NAME[cons] || cons,
    lastGame: fileGet('last_game.txt') ? fileGet('last_game.txt').replace(/^PS5:\s*/, '') : null,
    lastByConsole: last, games, version: (read(path.join(SET, 'version.txt')) || '').split(/\r?\n/)[0] || null,
  };
}

// ---------- formato de vídeo y audio de la capturadora (lo único que se elige desde Playnido) ----------
// Las resoluciones salen de lo que lista TU capturadora (hardware.txt, lo escribe el asistente de ConsoleEnhancer);
// solo las 16:9 que llegan a 60 fps (las consolas sacan 16:9; el modo 120 lo gestiona ConsoleEnhancer solo).
const PIX = { yuyv422: 'YUY2', nv12: 'NV12' };
function capSizes(device) {
  const t = read(path.join(SET, 'hardware.txt')) || '';
  const out = new Set();
  let inDev = false;
  for (const l of t.split(/\r?\n/)) {
    if (/^ {2}\S/.test(l)) inDev = !!device && l.trim().startsWith(device);
    if (!inDev) continue;
    for (const m of l.matchAll(/(\d{3,4})x(\d{3,4}) \w+ (\d+)(?: \(([\d,]+)-(\d+)\))? fps/g)) {
      const w = +m[1], h = +m[2], max = +m[3];
      if (w * 9 === h * 16 && [720, 1080, 1440, 2160].includes(h) && max >= 59) out.add(`${w}x${h}`);
    }
  }
  const list = [...out].sort((a, b) => +b.split('x')[1] - +a.split('x')[1]);
  return list.length ? list : ['3840x2160', '2560x1440', '1920x1080', '1280x720'];
}
function capture() {
  if (!exists(INI)) return null;
  const device = iniGet('device');
  return {
    device, size: iniGet('video_size') || fileGet('capture.txt') || null, sizes: capSizes(device),
    pix: iniGet('pixel_format') || 'yuyv422', pixes: Object.keys(PIX),
    audio: iniGet('console_audio') === '0' ? 'off' : 'cap',
  };
}
function captureSet(kind, v) {
  const c = capture();
  if (!c) throw new Error('No encuentro los ajustes de la capturadora');
  if (kind === 'size') { if (!c.sizes.includes(v)) throw new Error('Tu capturadora no da esa resolución'); iniSet('video_size', v); try { fileSet('capture.txt', v); } catch {} }
  else if (kind === 'pix') { if (!PIX[v]) throw new Error('Formato desconocido'); iniSet('pixel_format', v); }
  else if (kind === 'audio') { iniSet('console_audio', v === 'off' ? '0' : '1'); if (v !== 'off' && c.device && !iniGet('audio_dispositivo')) iniSet('audio_dispositivo', c.device); }
  else throw new Error('Ajuste desconocido');
  return capture();
}

// ---------- Remote Play (PS5 y Xbox Series): la consola por la red, con todo lo de la capturadora ----------
// Lo abre Playnido (su icono en la pestaña Consola): pone remoteplay=ps5 | xbox en los ajustes antes de abrir la consola y lo
// devuelve a «no» al cerrarse (así, la capturadora sigue siendo lo de siempre). La PS5 va integrada (CePuentePs5.exe: imagen,
// sonido y mando, sin otra app); la Xbox, por xbox.com/play en una ventana de Edge propia o la app de Xbox si ya está abierta.
const PUENTE_DIR = path.join(SET, 'puente');
const puenteExe = ceExe => (ceExe ? path.join(path.dirname(ceExe), 'puente', 'CePuentePs5.exe') : null);
// web: la ventana de una app de navegador de Playnido (Netflix, YouTube, DAZN…) con el VFG y el escalado de la consola; hwnd = esa ventana
function setRemote(mode, hwnd) {
  const v = mode === 'ps5' ? 'ps5' : mode === 'xbox' ? 'xbox' : mode === 'web' && hwnd ? 'web' : 'no';
  if ((iniGet('remoteplay') || 'no') !== v) iniSet('remoteplay', v);
  const w = v === 'web' ? 'hwnd:' + hwnd : '';
  if ((iniGet('remoteplay_ventana') || '') !== w) iniSet('remoteplay_ventana', w);
}
function remoteConn() {
  const out = { host: '', cuenta: '' };
  for (const l of (read(path.join(PUENTE_DIR, 'conexion.txt')) || '').split(/\r?\n/)) {
    const m = l.match(/^\s*(host|cuenta)\s*=\s*(.*)$/i); if (m) out[m[1].toLowerCase()] = m[2].trim();
  }
  return out;
}
function saveConn(host, cuenta) {
  fs.mkdirSync(PUENTE_DIR, { recursive: true });
  const f = path.join(PUENTE_DIR, 'conexion.txt'), keep = [];
  let h = false, c = false;
  for (const l of (read(f) || '# IP de tu PS5 y tu ID de cuenta de PSN en base64 (8 bytes). Los pone Playnido al emparejar.').split(/\r?\n/)) {
    if (/^\s*host\s*=/i.test(l)) { if (!h) keep.push('host=' + host); h = true; }
    else if (/^\s*cuenta\s*=/i.test(l)) { if (!c) keep.push('cuenta=' + cuenta); c = true; }
    else if (l.trim()) keep.push(l);
  }
  if (!h) keep.push('host=' + host);
  if (!c) keep.push('cuenta=' + cuenta);
  fs.writeFileSync(f, keep.join('\r\n') + '\r\n');
}
// El ID de cuenta de PSN (número de 64 bits) como lo quiere el puente: sus 8 bytes, al revés (little-endian), en base64
function cuentaB64(id) {
  const s = String(id || '').trim();
  if (/^[A-Za-z0-9+/]{11}=$/.test(s)) return s;
  if (!/^\d{5,20}$/.test(s)) return null;
  const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(s)); return b.toString('base64');
}
// Una orden corta del puente (estado / emparejar): sus líneas «CE-PUENTE …»
function puente(ceExe, args, ms) {
  const exe = puenteExe(ceExe);
  return new Promise(res => {
    if (!exe || !exists(exe)) return res({ missing: true, lines: [] });
    const { execFile } = require('child_process');
    execFile(exe, [...args, '--dir', PUENTE_DIR], { windowsHide: true, timeout: ms || 10000 }, (err, out) => {
      res({ code: err ? (err.code || -1) : 0, lines: String(out || '').split(/\r?\n/).filter(l => l.startsWith('CE-PUENTE ')).map(l => l.slice(10).trim()) });
    });
  });
}
async function remoteInfo(ceExe) {
  const r = await puente(ceExe, ['estado'], 8000);
  const e = r.lines.find(l => l.startsWith('estado ')) || '';
  const g = k => { const m = e.match(new RegExp(k + '=(\\S+)')); return m ? m[1] : ''; };
  const conn = remoteConn();
  return { ps5: { available: !r.missing, paired: e.startsWith('estado emparejada'), nick: g('nick'), host: g('host') || conn.host }, xbox: { available: true } };
}
const PAIR_ERR = { 'regist-fallido': 'No se pudo emparejar: PIN equivocado o caducado, IP incorrecta, o la PS5 apagada o sin Remote Play activado', 'pin-invalido': 'El PIN son 8 cifras' };
async function remotePair(ceExe, host, pin, accountId) {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(host || '')) return { error: 'La IP de la PS5 no es válida' };
  if (!/^\d{8}$/.test(pin || '')) return { error: 'El PIN son 8 cifras' };
  const cuenta = cuentaB64(accountId);
  if (!cuenta) return { needPsn: true, error: accountId === undefined ? 'Para vincular la PS5 hace falta tu cuenta de PlayStation: conéctala en Cuentas (en este PC) y vuelve a probar' : 'No se ha podido saber tu ID de cuenta de PlayStation. Vuelve a conectar tu cuenta de PlayStation en Cuentas y prueba otra vez' };
  saveConn(host, cuenta);
  const r = await puente(ceExe, ['emparejar', '--host', host, '--pin', pin, '--cuenta', cuenta], 40000);
  if (r.missing) return { error: 'Falta el Remote Play de la consola (puente\\CePuentePs5.exe)' };
  if (r.lines.includes('emparejado ok')) return { ok: true, info: await remoteInfo(ceExe) };
  const err = (r.lines.find(l => l.startsWith('error ')) || '').slice(6).trim();
  return { error: PAIR_ERR[err.split(' ')[0]] || (err ? 'No se pudo emparejar (' + err + ')' : 'La PS5 no ha respondido a tiempo: ¿está encendida (o en reposo) y en la misma red?') };
}
// La PS5 ha cambiado de IP (el router le da otra): se apunta la nueva, con el mismo ID de cuenta
function setHost(host) {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(host || '')) return false;
  const c = remoteConn(); if (!c.cuenta) return false;
  saveConn(host, c.cuenta); return true;
}
// Buscar la PS5 en tu red (el aviso de descubrimiento de Remote Play, puerto 9302): su IP y su nombre
function discoverPs5(ms = 2500) {
  return new Promise(res => {
    const dgram = require('dgram'), found = new Map();
    let s; try { s = dgram.createSocket({ type: 'udp4', reuseAddr: true }); } catch { return res([]); }
    const done = () => { try { s.close(); } catch {} res([...found.values()]); };
    s.on('error', done);
    s.on('message', (m, ri) => {
      const t = m.toString('utf8');
      if (!/host-type:\s*PS5/i.test(t)) return;
      const name = (t.match(/host-name:\s*(.+)/i) || [])[1], st = (t.match(/^HTTP\/1\.1\s+(\d+)/) || [])[1];
      found.set(ri.address, { host: ri.address, name: name ? name.trim() : 'PS5', on: st === '200' });
    });
    s.bind(() => {
      try { s.setBroadcast(true); } catch {}
      const q = Buffer.from('SRCH * HTTP/1.1\ndevice-discovery-protocol-version:00030010\n');
      for (const a of ['255.255.255.255']) for (let i = 0; i < 3; i++) setTimeout(() => s.send(q, 9302, a, () => {}), i * 400);
      setTimeout(done, ms);
    });
  });
}

// El idioma de Playnido también para ConsoleEnhancer (solo tiene español e inglés): lo elegido (settings\language.txt) y el ini
function setLang(l) {
  const v = l === 'es' ? 'es' : 'en';
  try { if (exists(SET)) fs.writeFileSync(path.join(SET, 'language.txt'), v); } catch {}
  try { if (read(INI) != null && iniGet('idioma') !== v) iniSet('idioma', v); } catch {}
}

module.exports = { nrHas, nrAdd, nrRemove, NR_DLL, padOff, find, info, settings, cycle, capture, captureSet, setRemote, remoteInfo, remotePair, discoverPs5, setHost, setLang };
