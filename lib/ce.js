// Integración con ConsoleEnhancer: lo encuentra solo, lee su estado y cambia sus ajustes principales.
const fs = require('fs');
const path = require('path');
const os = require('os');

// (10-12-2026) CE_PC_DIR, la misma variable de pruebas que usa ConsoleEnhancer (en lugar de %LOCALAPPDATA%\ConsoleEnhancer), también aquí:
// un Playnido de prueba con NEXO_USERDATA cambiaba los ajustes de la capturadora de verdad (el idioma: una prueba en inglés la dejaba en inglés)
const PC = process.env.CE_PC_DIR ? path.resolve(process.env.CE_PC_DIR) : path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'ConsoleEnhancer');
const SET = path.join(PC, 'settings');
const G = f => path.join(SET, 'games', f);
const INI = path.join(SET, 'consoleenhancer.ini');

const read = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
const exists = p => { try { fs.accessSync(p); return true; } catch { return false; } };

// El programa de la consola: el de Playnido Capture (lib/capinstall.js) y ningún otro. (12-12-2026: antes, si faltaba, se buscaba un
// ConsoleEnhancer en Descargas, el escritorio, C:\… y se abría ese, de otra versión y sin los arreglos: «no ha podido prepararse» sin que se
// supiera por qué. Si falta, se repone o se instala: main.js capRevisa)
function find() { lastExe = require('./capinstall').exe(); return lastExe; }
let lastExe = null;

// ---------- Neural Rendering: ya no va con Playnido ----------
// (10-12-2026, el usuario: «Solo de Playnido») usaba una DLL de NVIDIA (nvngx_dlssnr.dll) que no se puede usar fuera de sus juegos. El
// motor de Playnido ya no lo tiene (native/capfix/bin) y capinstall.js quita sus piezas de la carpeta de la capturadora. Playnido no lo
// enciende nunca; esto lo apaga en los ajustes de la capturadora (games\dlss5_on.txt; sin ese archivo la consola lo da por encendido)
// para que la consola no lo cuente como pedido. main.js lo hace una sola vez. Devuelve lo que había ('1' = lo había encendido alguien,
// '0', '' = sin elegir) o null si aún no hay ajustes (o no se ha podido)
function nrOff() {
  try {
    if (!hasIni() && !exists(path.join(SET, 'games'))) return null;
    const antes = fileGet('dlss5_on.txt') || '';
    if (antes !== '0') { fs.mkdirSync(path.join(SET, 'games'), { recursive: true }); fileSet('dlss5_on.txt', '0'); }
    return antes;
  } catch { return null; }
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
  if (idx >= 0) lines[idx] = `${key}=${value}`;
  else { let at = lines.length; while (at > 0 && lines[at - 1] === '') at--; lines.splice(at, 0, `${key}=${value}`); }   // (antes de las líneas vacías del final)
  // (entero o nada: si se va la luz a medias, queda el de antes y no uno cortado)
  const tmp = INI + '.nuevo';
  fs.writeFileSync(tmp, lines.join('\r\n'));
  try { fs.renameSync(tmp, INI); } catch (e) { try { fs.unlinkSync(tmp); } catch {} fs.writeFileSync(INI, lines.join('\r\n')); }
}
// (12-12-2026, el usuario: «baja un poquito el contraste y saturación del RTX HDR») la imagen de la consola y de las apps mejoradas, como en los
// juegos (fpsobjetivo.js HDR_LOOK, con el gris medio): los de serie se ven cargados en una tele. Solo lo que nadie haya tocado: sin poner, o
// con los valores que había antes (old: los de serie o los que puso un Playnido anterior). main.js lo hace una vez por versión de HDR_LOOK
// (config.hdrLook). → true si hay ajustes
function hdrLook(look, old) {
  try {
    if (!hasIni()) return false;
    const was = old || {};
    for (const [k, p] of [['rtx_hdr_contraste', 'contrast'], ['rtx_hdr_saturacion', 'sat'], ['rtx_hdr_gris', 'gray']]) {
      const a = iniGet(k);
      if (a == null || a.trim() === '' || a.trim() === String(was[p])) iniSet(k, look[p]);
    }
    return true;
  } catch { return false; }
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
// ¿Tiene ya la consola sus ajustes en este PC? (en un PC donde nunca se ha abierto, no: main.js la prepara con --dry-run antes de abrirla)
const hasIni = () => exists(INI);
// La gráfica con la que trabaja la consola: la que apuntó su detección (gpu_fabricante) o, si aún no, la que ve Playnido (setGpu)
let gpuSeen = '';
const setGpu = v => { gpuSeen = String(v || '').toLowerCase(); };
const gpuVendor = () => { const v = (iniGet('gpu_fabricante') || '').trim().toLowerCase(); return v || gpuSeen || ''; };
const isNvidia = () => { const v = gpuVendor(); return !v || v === 'nvidia'; };   // (sin saberlo, como hasta ahora)
// (11-12-2026) solo la que apuntó la consola ('' = sin gpu_fabricante: ella lo toma por NVIDIA), para ver si sus ajustes son de otra
// gráfica (main.js ceGpuMal)
const gpuIni = () => (iniGet('gpu_fabricante') || '').trim().toLowerCase();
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
const fgSlot = () => ['30', '40'].includes(fileGet('mode.txt')) ? '30' : '60';
const SETTINGS = [
  { id: 'modo', name: 'Captura', desc: 'Fotogramas por segundo a los que trabaja la cadena.',
    get: () => fileGet('mode.txt') || '60', opts: () => ['30', '60', ...(iniGet('permitir_120') === '0' ? [] : ['120'])],
    label: v => `${v} FPS`, set: v => fileSet('mode.txt', v) },
  { id: 'framegen', name: 'Generación de fotogramas', desc: 'Inventa fotogramas intermedios para que se vea más fluido.',
    get: () => fileGet('framegen.txt') || '0', opts: () => ['0', '1'], label: v => (v === '1' ? 'Activada' : 'Desactivada'), set: v => fileSet('framegen.txt', v) },
  { id: 'gentipo', name: 'Tipo de generación', desc: 'Qué tecnología genera los fotogramas.',
    // (09-12-2026, el usuario en su PC con AMD: lo que la gráfica no puede hacer no sale. Smooth Motion y VFG son de NVIDIA; sin NVIDIA
    // vale lo que la consola apunte para esa gráfica, FSR 3 incluido)
    get: () => kvGet('framegen_type.txt', fgSlot()) || iniGet('generacion_tipo_' + fgSlot()) || iniGet('generacion_tipo') || (isNvidia() ? 'smooth' : 'xess'), opts: () => {
      const nv = isNvidia(), base = lista('generacion_lista_60').length ? lista('generacion_lista_60') : (nv ? ['smooth', 'xess'] : ['xess']);
      const canEfg = iniGet('generacion_disponible') !== '0' && fileGet('mode.txt') !== '120';
      const l = base.filter(t => t !== 'dlss' && t !== 'efg' && (nv ? t !== 'fsr3' : t !== 'smooth' && t !== 'vfg'));
      if (!l.length) l.push(...(nv ? ['smooth', 'xess'] : ['xess']));
      // El menú en juego recibe la lista filtrada por los Hz y la GPU desde el motor.
      if (canEfg) l.push('efg');
      return l;
    },
    label: v => ({ smooth: 'Smooth Motion (NVIDIA)', xess: 'XeFG (Intel)', fsr3: 'FSR 3 (AMD)', vfg: 'VFG', efg: 'Nido FG (100 Hz o más)' }[v] || v),
    // (11-12-2026, el usuario: «En mi otro PC (AMD) sigue sin funcionar Remote, ni YouTube mejorado, ni nada que use la app de la
    // capturadora») la consola solo usa FSR 3 FG con generacion_fsr3=1 (de serie no la ofrece: fallos medidos en NVIDIA) y XeFG si
    // generacion_xess no es 0; sin esa línea, lo elegido aquí no se cumplía y en AMD iba Enhanced FG. Elegirla aquí la enciende también allí
    set: v => {
      fs.mkdirSync(path.join(SET, 'games'), { recursive: true });
      kvSet('framegen_type.txt', fgSlot(), v);
      if (v === 'fsr3') iniSet('generacion_fsr3', '1'); else if (v === 'xess') iniSet('generacion_xess', '1');
    } },
  { id: 'rt', name: 'Nido RT', desc: 'Estima sombras y luz rebotada a partir de la imagen capturada.',
    get: () => {
      const file = fileGet('enhanced_rt.txt');
      const v = /^[0-5]$/.test(file || '') ? file : (iniGet('enhanced_rt') || '').toLowerCase();
      return /^(1|bajo|low)$/.test(v) ? '1' : /^(3|alto|high)$/.test(v) ? '3' : /^(2|4|5|50%?|100%?|medio|medium|true|s[ií]|on|yes)$/.test(v) ? '2' : '0';
    },
    opts: () => ['0', '1', '2', '3'], label: v => ['Desactivado', 'Baja', 'Media', 'Alta'][v],
    set: v => { fs.mkdirSync(path.join(SET, 'games'), { recursive: true }); fileSet('enhanced_rt.txt', v); } },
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
  // (RTX HDR, solo con NVIDIA)
  return SETTINGS.filter(s => s.id !== 'rtxhdr' || isNvidia()).map(s => { const v = s.get(); return { id: s.id, name: s.name, desc: s.desc, value: v, label: s.label(v), options: s.opts().map(o => ({ v: o, label: s.label(o) })) }; });
}
function cycle(id) {
  const s = SETTINGS.find(x => x.id === id);
  if (!s) throw new Error('Ajuste desconocido');
  const opts = s.opts(), v = s.get();
  const nv = opts[(opts.indexOf(v) + 1) % opts.length];
  s.set(nv);
  return settings();
}

// ---------- pantallas y apps de la consola que no son juegos ----------
// (el usuario: «se piensa que ajustes de la consola es un juego y le carga ajustes») la consola lee el nombre del juego del menú de la
// PS5 / Xbox con OCR; versiones de antes guardaron como «juegos» pantallas suyas («PS5: Cargar/doscargar datos guardados», «PS5:
// Bicnvonida», «PS5: moto Play»…). Playnido no las enseña como juegos ni como «último juego». Lo mismo que JuegoConsola.cs
// (EsAppSistema / EsPantallaConsolaDifusa / LecturaBasura) de la consola
const normTxt = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9+&' ]+/g, ' ').replace(/\s+/g, ' ').trim();
const SYS_APPS = ['remote play', 'ps remote play', 'galeria de contenido multimedia', 'galeria multimedia', 'galeria', 'media gallery', 'gallery',
  'playstation store', 'ps store', 'playstation plus', 'ps plus', 'explorar', 'explore', 'biblioteca de juegos', 'game library', 'biblioteca', 'library',
  'ajustes', 'settings', 'configuracion', 'tv y video', 'tv & video', 'tv and video', 'share factory', 'sharefactory', 'consejos de ps5', 'ps5 tips',
  'ayuda de juego', 'game help', 'game base', 'playstation vr2', 'ps vr2', 'playstation app', 'notificaciones', 'notifications', 'musica', 'music',
  'microsoft store', 'tienda', 'store', 'game pass', 'xbox game pass', 'capturas', 'captures', 'mis juegos y aplicaciones', 'my games & apps',
  'my games and apps', 'biblioteca completa', 'full library', 'microsoft edge', 'edge', 'reproductor multimedia', 'media player', 'accesorios de xbox',
  'xbox accessories', 'consejos de xbox', 'xbox tips', 'netflix', 'youtube', 'spotify', 'prime video', 'amazon prime video', 'disney+', 'disney plus',
  'twitch', 'apple tv', 'hbo max', 'max', 'movistar plus+', 'movistar+', 'dazn', 'crunchyroll', 'plex', 'rtve play', 'atresplayer', 'mitele',
  'skyshowtime', 'filmin', 'pluto tv', 'tidal', 'deezer', 'apple music'];
const SYS_SCREENS = ['bienvenida', 'welcome', 'cargar descargar datos guardados', 'descargar datos guardados', 'cargar datos guardados', 'datos guardados',
  'save data', 'upload download saved data', 'biblioteca', 'library', 'ajustes', 'settings', 'centro de control', 'control center', 'elegir usuario',
  'choose user', 'juegos', 'games', 'multimedia', 'media', 'explorar', 'explore', 'notificaciones', 'notifications', 'descargas', 'downloads', 'inicio',
  'home', 'tienda', 'store', 'playstation store', 'playstation plus', 'ps plus', 'game pass', 'consola'];
const SYS_PHRASES = ['te damos la bienvenida', 'de nuevo a playstation', 'welcome back', 'quien esta usando', 'who s using', 'elige un usuario',
  'selecciona un usuario', 'nueva captura', 'new screenshot', 'captura de pantalla', 'videoclip', 'propiedad intelectual', 'intellectual property',
  'se ha guardado', 'has been saved', 'trofeo', 'trophy', 'se cerrara', 'will be closed', 'uso a distancia', 'remote play', 'ote play', 'datos guardados', 'saved data'];
function lev(a, b) {
  const m = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) m[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return m[a.length][b.length];
}
// (una app de varias palabras leída con erratas o sin el principio: «moto Play» = Remote Play; AppDifusa de la consola)
function lcs(a, b) {
  const m = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) m[i][j] = a[i - 1] === b[j - 1] ? m[i - 1][j - 1] + 1 : Math.max(m[i - 1][j], m[i][j - 1]);
  return m[a.length][b.length];
}
function appFuzzy(n) {
  const pn = n.split(' ');
  if (n.length < 6 || pn.length < 2) return false;
  const un = pn[pn.length - 1];
  for (const a of SYS_APPS) {
    if (!a.includes(' ') || a.length < 8) continue;
    const pa = a.split(' '), ua = pa[pa.length - 1];
    if (!(un === ua || (ua.length >= 5 && lev(un, ua) <= 1))) continue;
    if (n.length * 10 < a.length * 6 || n.length > a.length + 2) continue;
    if (lcs(n, a) >= n.length - Math.max(1, Math.floor(n.length / 6))) return true;
  }
  return false;
}
function isSystemName(name) {
  const raw = String(name || '').replace(/^(PS5|PS4|Xbox(?: Series)?|Switch ?2?)\s*:\s*/i, '').trim();
  if (raw.length < 3) return true;
  const n = normTxt(raw);
  if (!n) return true;
  if (!n.split(' ').some(w => w.length >= 3)) return true;                       // («Sc ha»: ninguna palabra de verdad)
  if (raw.split(/[^\p{L}\p{N}]+/u).some(p => p.length >= 5 && /\p{L}\d+\p{L}/u.test(p))) return true;   // («B10DdbornQTY»)
  for (const a of SYS_APPS) if (n === a || (a.includes(' ') && n.includes(a))) return true;
  if (appFuzzy(n)) return true;
  for (const f of SYS_PHRASES) if (n.includes(f)) return true;
  for (const f of SYS_SCREENS) { const l = Math.max(n.length, f.length); if (Math.abs(n.length - f.length) <= Math.max(1, l >> 2) && lev(n, f) <= Math.max(1, l >> 2)) return true; }
  return false;
}

// ---------- estado: consola, último juego y juegos reconocidos ----------
const CONSOLE_NAME = { ps5: 'PlayStation 5', switch2: 'Nintendo Switch 2', ps4: 'PlayStation 4', xbox: 'Xbox' };
function info() {
  if (!exists(SET)) return { installed: false };
  const last = {};
  for (const l of (read(G('console_last_game.txt')) || '').split(/\r?\n/)) {
    const m = l.match(/^([a-z0-9]+)\|(.+)$/i);
    if (m && !isSystemName(m[2])) last[m[1]] = m[2].replace(/^PS5:\s*/, '');
  }
  const games = [];
  for (const l of (read(G('profiles.txt')) || '').split(/\r?\n/)) {
    if (!l || l.startsWith('#')) continue;
    const p = l.split('|');
    const name = p[0];
    if (!name || name === 'Consola' || isSystemName(name)) continue;   // (pantallas de la consola leídas como juegos)
    const m = name.match(/^(PS5|PS4|Switch 2|Switch2):\s*(.+)$/i);
    games.push({ name: m ? m[2] : name, console: m ? (/ps/i.test(m[1]) ? m[1].toLowerCase() : 'switch2') : 'switch2', mode: p[6] || null });
  }
  const cons = fileGet('console.txt') || null;
  return {
    installed: true, console: cons, consoleName: CONSOLE_NAME[cons] || cons,
    lastGame: fileGet('last_game.txt') && !isSystemName(fileGet('last_game.txt')) ? fileGet('last_game.txt').replace(/^PS5:\s*/, '') : null,
    lastByConsole: last, games, version: (read(path.join(SET, 'version.txt')) || '').split(/\r?\n/)[0] || null,
  };
}

// ---------- formato de vídeo y audio de la capturadora (lo único que se elige desde Playnido) ----------
// Las resoluciones y los formatos salen de lo que lista TU capturadora (hardware.txt, lo escribe el asistente de ConsoleEnhancer al
// abrirla), con el mismo criterio que el asistente (Capturadoras.Mejor): solo 16:9 (las consolas sacan 16:9; el modo 120 lo gestiona
// ConsoleEnhancer solo) y, en cada una, solo los formatos que dan 59,94-60 fps DE VERDAD (uno que solo lista 120 o 240 fijos no vale para
// el modo 60). El usuario: «estudia todas las capturadoras para que no falle y las opciones que das»: antes salían YUY2 y NV12 siempre,
// aunque a esa resolución no llegaran a 60 (una USB de 5 Gbit/s a 4K, una USB 2.0 a 1080p) y nunca los de las que dan otro formato.
// Orden y recomendado como el asistente: YUY2 > NV12; si ninguno da 60 ahí, RGB24, luego UYVY (Blackmagic / AJA) y, solo hasta 1080p,
// MJPEG (las USB 2.0; a 4K la descompresión no llega). Nunca vacío: el automático del motor podía caer en un RGB24 que lista 60 y da
// 53 (la GC573 a 4K).
const PIX = { yuyv422: 'YUY2', nv12: 'NV12', bgr24: 'RGB24', bgr0: 'RGB32', uyvy422: 'UYVY', mjpeg: 'MJPG' };
const SIZES_STD = ['3840x2160', '2560x1440', '1920x1080', '1280x720'];
const PIX_STD = ['yuyv422', 'nv12'];
const FMT_PIX = { YUY2: 'yuyv422', NV12: 'nv12', RGB24: 'bgr24', RGB32: 'bgr0', UYVY: 'uyvy422', HDYC: 'uyvy422', MJPG: 'mjpeg', MJPEG: 'mjpeg' };
function capRead(device) {
  const t = read(path.join(SET, 'hardware.txt')) || '';
  const modes = {}, groups = [];
  let active = null, rec = null;
  const num = x => parseFloat(String(x).replace(',', '.'));
  const name = device?.trim().toLowerCase();
  for (const l of t.split(/\r?\n/)) {
    if (/^ {2}\S/.test(l)) {
      const n = l.trim().toLowerCase();
      active = name && (n === name || n.startsWith(name + ' [')) ? { lines: [] } : null;
      if (active) groups.push(active);
    }
    const pm = l.match(/^ {2}(?:Capturadora|Capture): (.+?) -> (\d{3,4}x\d{3,4}) (\w+)/i);
    if (pm && name && pm[1].trim().toLowerCase() === name) rec = { size: pm[2], pix: FMT_PIX[pm[3].toUpperCase()] || null };
    if (active) {
      const id = l.match(/^\s+video_id=([a-f0-9]{64})\s*$/i);
      if (id) active.id = id[1].toLowerCase();
      else active.lines.push(l);
    }
  }
  const route = iniGet('device_path');
  const id = route && require('node:crypto').createHash('sha256').update(route.trim().toUpperCase()).digest('hex');
  // Un informe anterior carece de identificador. No mezclar sus formatos con otra tarjeta homónima.
  const cards = id && groups.some(x => x.id) ? groups.filter(x => x.id === id) : groups;
  const card = cards.find(x => x.lines.some(l => /\bfps\b/i.test(l))) || cards[0];
  for (const l of card?.lines || []) {
    for (const m of l.matchAll(/(\d{3,4})x(\d{3,4})\s+(\w+)\s+(\d+(?:[.,]\d+)?)(?:\s*\((\d+(?:[.,]\d+)?)\s*-\s*(\d+(?:[.,]\d+)?)\))?\s*fps/gi)) {
      const w = +m[1], h = +m[2], f = FMT_PIX[m[3].toUpperCase()], max = num(m[4]), min = m[5] ? num(m[5]) : max;
      if (!f || w * 9 !== h * 16 || ![720, 1080, 1440, 2160].includes(h) || !(min <= 60.05 && max >= 59.9)) continue;
      if (f === 'mjpeg' && h > 1080) continue;
      const k = `${w}x${h}`; (modes[k] = modes[k] || new Set()).add(f);
    }
  }
  return { modes, rec };
}
// Los formatos a ofrecer en ese tamaño, el recomendado primero
function capPixes(modes, size) {
  const have = modes[size]; if (!have) return [];
  for (const group of [['yuyv422', 'nv12'], ['bgr24', 'bgr0'], ['uyvy422'], ['mjpeg']]) {
    const l = group.filter(p => have.has(p)); if (l.length) return l;
  }
  return [];
}
function capture() {
  if (!exists(INI)) return null;
  const device = iniGet('device');
  const { modes, rec } = capRead(device);
  const read1 = Object.keys(modes).filter(k => capPixes(modes, k).length).sort((a, b) => +b.split('x')[1] - +a.split('x')[1]);
  const known = read1.length > 0;
  const size = iniGet('video_size') || fileGet('capture.txt') || null;
  // (sin leer aún -el asistente no la ha abierto-: las de siempre; si una no la da, el motor coge la más parecida que sí)
  const sizes = known ? read1 : SIZES_STD;
  const pixes = known ? (size ? capPixes(modes, size) : []) : PIX_STD;
  return {
    device, size, sizes, known, pix: iniGet('pixel_format') || '', pixes,
    rec: rec && rec.size === size && pixes.includes(rec.pix) ? rec.pix : pixes[0] || null,
    audio: iniGet('console_audio') === '0' ? 'off' : 'cap',
  };
}
function captureSet(kind, v) {
  const c = capture();
  if (!c) throw new Error('No encuentro los ajustes de la capturadora');
  v = String(v == null ? '' : v);
  if (kind === 'size') {
    if (!c.sizes.includes(v)) throw new Error('Tu capturadora no da esa resolución');
    iniSet('video_size', v); try { fileSet('capture.txt', v); } catch {}
    // (si el formato puesto no da 60 fps a la nueva resolución, el recomendado ahí: nunca una combinación que no va)
    const n = capture();
    if (n.known && n.pixes.length && !n.pixes.includes(n.pix)) setPix(n.pixes[0], n);
  }
  else if (kind === 'pix') {
    if (v === c.pix) return c;   // (el que ya está: nada; también si es uno raro del ini, que se ve marcado pero no se ofrece)
    if (!PIX[v]) throw new Error('Formato desconocido');
    if (!c.pixes.includes(v)) throw new Error('Tu capturadora no da ese formato a 60 fps en esta resolución');
    setPix(v, c);
  }
  else if (kind === 'audio') { iniSet('console_audio', v === 'off' ? '0' : '1'); if (v !== 'off' && c.device && !iniGet('audio_dispositivo')) iniSet('audio_dispositivo', c.device); }
  else throw new Error('Ajuste desconocido');
  return capture();
}
// (pixel_format_4k -el formato solo para la captura a 4K, puesto a mano en el ini- se quita si el elegido también da 60 a 4K: lo elegido
// aquí vale para todas; si a 4K no llega, se deja el de 4K, que sí)
function setPix(v, c) {
  iniSet('pixel_format', v);
  if (!iniGet('pixel_format_4k')) return;
  const { modes } = capRead(c.device);
  if (!modes['3840x2160'] || capPixes(modes, '3840x2160').includes(v)) iniSet('pixel_format_4k', '');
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
// El puente negocia HEVC si el sistema lo admite y recurre a H.264 si falla.
const videoFile = path.join(PUENTE_DIR, 'conexion.txt');
const videoRates = [15000,30000,45000];
function videoRate() {
  const values = [...(read(videoFile) || '').matchAll(/^\s*bitrate\s*=\s*(\d+)/gmi)];
  const rate = Number(values.at(-1)?.[1]);
  return rate >= 5000 && rate <= 50000 ? rate : 30000;
}
function setVideoRate(rate) {
  if (!videoRates.includes(rate)) throw new Error('Calidad de vídeo desconocida');
  fs.mkdirSync(PUENTE_DIR, {recursive:true});
  // No sustituir el fichero de vinculación si no se ha podido leer.
  let previous='';
  try { previous=fs.readFileSync(videoFile,'utf8'); }
  catch(e) { if(e.code !== 'ENOENT') throw e; }
  const lines=previous.split(/\r?\n/).filter(l=>!/^\s*bitrate\s*=/i.test(l));
  while (lines.length && !lines.at(-1).trim()) lines.pop();
  lines.push('bitrate='+rate,'');
  const temp=videoFile+'.nuevo';
  try {
    fs.writeFileSync(temp,lines.join('\r\n'));
    fs.renameSync(temp,videoFile);
  } finally { try {fs.unlinkSync(temp);} catch {} }
  return videoRate();
}
async function remoteInfo(ceExe) {
  const r = await puente(ceExe, ['estado'], 8000);
  const e = r.lines.find(l => l.startsWith('estado ')) || '';
  const g = k => { const m = e.match(new RegExp(k + '=(\\S+)')); return m ? m[1] : ''; };
  const conn = remoteConn();
  return { ps5: { bitrate: videoRate(), available: !r.missing, paired: e.startsWith('estado emparejada'), nick: g('nick'), host: g('host') || conn.host }, xbox: { available: true } };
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

// ---------- qué ha pasado: lo último del registro de la consola (para error.log de Playnido y para decir el porqué) ----------
// (el usuario, en otro PC: «pone que está iniciando y se cierra y vuelve al launcher») sus líneas desde «since» (ms) y la razón, si la dice
// (dir: la carpeta de datos; de serie settings\. 12-12-2026: también la raíz -pcDir-, donde escribe la consola cuando se abre como prueba)
function logSince(since, max = 40, dir = SET) {
  let txt = '';
  try {
    const f = path.join(dir, 'logs', 'consoleenhancer.log'), st = fs.statSync(f), n = Math.min(st.size, 96 * 1024);
    const fd = fs.openSync(f, 'r'), b = Buffer.alloc(n); fs.readSync(fd, b, 0, n, st.size - n); fs.closeSync(fd); txt = b.toString('utf8');
  } catch { return { lines: [], reason: null, fatal: false }; }
  const out = [];
  for (const l of txt.split(/\r?\n/)) {
    const m = l.match(/^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d)\.(\d{3})\s+(.*)$/);
    if (!m) continue;
    const t = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6], +m[7]).getTime();
    if (t >= since - 1000) out.push(m[8]);
  }
  const find = rx => out.find(l => rx.test(l));
  const fatal = find(/^FATAL: /);
  let reason = null;
  if (fatal) reason = fatal.slice(7).replace(/\s+/g, ' ').trim();
  else if (find(/No se pudo leer la configuracion/i)) reason = 'No se han podido leer sus ajustes';
  else if (find(/Ya hay otra instancia en marcha; saliendo/i)) reason = 'Ya estaba abierta en segundo plano';
  else if (find(/Remote Play integrado: arrancando el puente|Remote Play: abriendo la app/i)) reason = 'No se ha podido abrir el Remote Play';
  else if (find(/El motor propio no arranca/i)) reason = 'El motor de imagen no arranca con esta gráfica';
  return { lines: out.slice(-max), reason, fatal: !!fatal };   // (fatal: la consola se ha cerrado ella misma con un aviso, «FATAL:»)
}

// (11-12-2026, el usuario: «En mi otro PC (AMD) sigue sin funcionar Remote, ni YouTube mejorado, ni nada que use la app de la capturadora»)
// sin ese PC delante, lo que diga el motor de imagen tiene que llegar a error.log: el último arranque del motor desde «since» (ms), de
// settings\logs\engine.log (o engine_<pid>.log, el que usa si engine.log lo tenía abierto otro motor). Sus líneas solo llevan la hora;
// cada arranque empieza con «---- ConsoleEnhancerEngine <argumentos>» (con ellos: escalador, generación, streamline…), que se deja
function engineLog(since, max = 25) {
  try {
    const dir = path.join(SET, 'logs');
    let best = null;
    for (const n of fs.readdirSync(dir)) {
      if (!/^engine(_\d+)?\.log$/i.test(n)) continue;
      const st = fs.statSync(path.join(dir, n));
      if (st.mtimeMs >= since - 1000 && (!best || st.mtimeMs > best.t)) best = { f: path.join(dir, n), t: st.mtimeMs, size: st.size };
    }
    if (!best) return [];
    const n = Math.min(best.size, 64 * 1024), b = Buffer.alloc(n), fd = fs.openSync(best.f, 'r');
    try { fs.readSync(fd, b, 0, n, best.size - n); } finally { fs.closeSync(fd); }
    const l = b.toString('utf8').split(/\r?\n/).filter(Boolean);
    let i = -1; l.forEach((x, k) => { if (/---- ConsoleEnhancerEngine/.test(x)) i = k; });
    const out = l.slice(Math.max(i, 0)).map(x => x.length > 500 ? x.slice(0, 500) + '…' : x);
    return out.length > max ? [out[0], '…', ...out.slice(-(max - 1))] : out;
  } catch { return []; }
}

// (12-12-2026, el usuario: otra vez «Playnido Capture no ha podido prepararse en este PC») sin ese PC delante, lo que hay en la carpeta de
// los ajustes, para error.log: si settings\ existe y se puede escribir, si hay ajustes en la raíz (de una prueba o de un Playnido de antes)
// y qué registros se han escrito desde «since» (ms)
function iniDiag(since) {
  const out = [];
  let w = 'no existe';
  if (exists(SET)) {
    w = 'existe';
    try { const f = path.join(SET, '.playnido-escribir'); fs.writeFileSync(f, ''); fs.unlinkSync(f); w += ' y se puede escribir'; } catch (e) { w += ' pero NO se puede escribir (' + (e.code || e.message) + ')'; }
  }
  out.push('settings ' + w);
  out.push('ajustes en la raíz: ' + (exists(path.join(PC, 'consoleenhancer.ini')) ? 'sí' : 'no'));
  const nuevos = [];
  for (const d of [path.join(SET, 'logs'), path.join(PC, 'logs')]) {
    try { for (const n of fs.readdirSync(d)) { try { if (fs.statSync(path.join(d, n)).mtimeMs >= since - 1000) nuevos.push(path.join(d, n)); } catch {} } } catch {}
  }
  out.push('registros escritos: ' + (nuevos.length ? nuevos.join(', ') : 'ninguno'));
  return out.join(' · ');
}

// El idioma de Playnido también para ConsoleEnhancer (solo tiene español e inglés): lo elegido (settings\language.txt) y el ini
function setLang(l) {
  if (process.env.NEXO_USERDATA && !process.env.CE_PC_DIR) return;   // (un Playnido de prueba no cambia el idioma de la capturadora de verdad)
  const v = l === 'es' ? 'es' : 'en';
  try { if (exists(SET)) fs.writeFileSync(path.join(SET, 'language.txt'), v); } catch {}
  try { if (read(INI) != null && iniGet('idioma') !== v) iniSet('idioma', v); } catch {}
}

// (dataDir: la carpeta de los ajustes de la consola, settings\, la que lee y escribe todo lo de aquí: main.js ceEnsureIni se la da a su
// --dry-run con --datos=, porque sin eso la prueba los dejaba en la raíz -%LOCALAPPDATA%\ConsoleEnhancer- y aquí seguían sin estar)
// ---------- el menú rápido de Playnido y la consola abierta (renderer/qc-captura.js) ----------
// (13-12-2026, el usuario: «Integrar los menus de la app de la capturadora y remoteplay a menu rapido del launcher… que se pueda configurar
// todo (lo del vfg y todo eso y que aparezca ahi que juego es)») la consola (scripts/lanzador-sin-nr/OrdenesPlaynido.cs) mira
// settings\playnido_orden.txt cada 0,3 s: «n=<número>» y una línea «fila=valor» por cada fila de su menú de ajustes que cambia (las mismas
// filas que el menú; «probar=1»: solo cómo quedaría, sin aplicar). Contesta en settings\playnido_estado.json con ese número: el juego, si es
// Remote Play o la capturadora, si ahora se puede cambiar y todas las filas (nombre, valores, el elegido, su explicación), en su idioma.
// Una consola de antes (sin OrdenesPlaynido.cs) no contesta: espera() da null y el menú rápido no enseña nada de esto.
const ORDEN = path.join(SET, 'playnido_orden.txt'), ESTADO = path.join(SET, 'playnido_estado.json');
let ordenN = 0;
function estadoLee() { try { return JSON.parse(fs.readFileSync(ESTADO, 'utf8')); } catch { return null; } }
// pares: [[fila, valor]…] (vacío: solo el estado); → el número de la orden
function orden(pares, probar) {
  ordenN = Math.max(Date.now(), ordenN + 1);
  const l = ['n=' + ordenN].concat(probar ? ['probar=1'] : []).concat((pares || []).filter(p => /^[a-z0-9_]+$/i.test(p[0]) && !/[\r\n]/.test(String(p[1]))).map(p => p[0] + '=' + p[1]));
  const tmp = ORDEN + '.nuevo';
  fs.writeFileSync(tmp, l.join('\r\n') + '\r\n');
  fs.renameSync(tmp, ORDEN);
  return ordenN;
}
// La respuesta a la orden n (hasta ms; la consola mira cada 0,3 s y contesta al momento): el estado o null
async function espera(n, ms = 1600, alAplicar, vigente) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (vigente && !vigente()) return null;
    const e = estadoLee();
    if (e && e.n === n) {
      if (e.res !== 'aplicando') return e;
      // El motor puede necesitar un relevo. Solo se amplía la espera si el
      // lanzador nativo ha recibido esta orden y está verificando la imagen.
      ms = Math.max(ms, 27000);
      if (alAplicar) { alAplicar(e); alAplicar = null; }
    }
    await new Promise(r => setTimeout(r, 90));
  }
  return null;
}
// (13-12-2026, el usuario: «quita el menú de la app, vamos que funcione como si estuviera en un juego») abierta desde Playnido
// (CE_MENU_PLAYNIDO=1) el menú de la consola ya no sale: lo que lo abría -Ctrl+O, su bandeja, avisos de rendimiento…- escribe
// settings\playnido_pide.txt (OrdenesPlaynido.cs PnMenuDePlaynido) y Playnido abre su menú rápido en la tarjeta Consola (main.js watchCe).
// → true una vez por cada petición nueva (la primera lectura solo apunta la que hubiera de antes)
const PIDE = path.join(SET, 'playnido_pide.txt');
let pideVisto = null;
function pide() {
  let t = 0; try { t = fs.statSync(PIDE).mtimeMs; } catch {}
  if (pideVisto === null) { pideVisto = t; return false; }
  if (!t || t === pideVisto) return false;
  // El aviso de rendimiento al cargar un juego no es una pulsación del usuario.
  try {
    const request = fs.readFileSync(PIDE, 'utf8');
    pideVisto = t;
    const m = /^desde=perfil-fps ([1-9]\d{0,2}) (\d{1,3})$/m.exec(request);
    if (m && +m[1] >= 24 && +m[1] <= 480 && +m[2] < +m[1] && Date.now() - t < 10000)
      return { target: +m[1], fps: +m[2] };
    return /^desde=(?:Ctrl\+O|Esc|bandeja|boton GameChat)$/m.test(request);
  } catch { return false; }
}
// Ajustes globales del menú rápido de captura.
function globales() {
  const l = [];
  if (isNvidia()) l.push({ id: 'rtx_hdr', nombre: 'RTX HDR', vals: ['0', '1'], txts: ['No', 'Sí'], val: iniGet('rtx_hdr') === '1' ? '1' : '0' });
  return l;
}
function globalSet(id, v) {
  const g = globales().find(x => x.id === id);
  if (!g || !g.vals.includes(String(v))) throw new Error('Ajuste desconocido');
  iniSet(id, String(v));
  return globales();
}

module.exports = { pide, hasIni, setGpu, gpuVendor, gpuIni, isNvidia, isSystemName, logSince, engineLog, iniDiag, dataDir: SET, pcDir: PC, nrOff, hdrLook, padOff, find, info, settings, cycle, capture, captureSet, setRemote, remoteInfo, setVideoRate, remotePair, discoverPs5, setHost, setLang, orden, espera, estadoLee, globales, globalSet };
