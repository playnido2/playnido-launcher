// Playnido Capture: el programa que pone la capturadora en pantalla (y mejora la imagen de YouTube y las demás apps) viene de serie
// con Playnido, en la carpeta «capture» junto a Playnido.exe (el .zip de Releases ya la trae).
// (el usuario: «lo de la aplicación de la capturadora inclúyela de serie en la aplicación, ya que YouTube y así lo usa también»)
// Si falta (alguien borró la carpeta, o es una compilación sin ella), se descarga e instala sola en %LOCALAPPDATA%Playnidocapture.
// (el usuario: «la aplicación de la capturadora que venga instalada en la app y no pongas ConsoleEnhancer»)
// Va a %LOCALAPPDATA%\Playnido\capture. Se comprueba la huella (SHA-256) antes de instalar: si no coincide, no se instala.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile, spawn } = require('child_process');

// De dónde se baja (09-12): el zip que la publicación de cada versión de Playnido sube ya limpio (sin NO_VAN), comprobado con la huella
// que da GitHub; si su API no contesta (límite de consultas, red que la bloquea…), con la huella que va al lado (.sha256); y si no hay
// ninguno de los dos, nada (10-12-2026: el zip viejo de «capture-engine», con las piezas que Playnido no reparte, se ha borrado de GitHub).
// Lo que no se pueda bajar o no coincida pasa al siguiente.
const REL = 'https://github.com/playnido2/playnido-launcher/releases';
const API = 'https://api.github.com/repos/playnido2/playnido-launcher/releases/latest';
const UA = 'Playnido/1.0 (+https://playnido2.github.io/playnido/)';
const DIR = path.join(process.env.LOCALAPPDATA || '', 'Playnido', 'capture');
const EXE = path.join(DIR, 'ConsoleEnhancer.exe');
const BUNDLED = path.join(path.dirname(process.execPath), 'capture', 'ConsoleEnhancer.exe');
// (12-12-2026, el usuario, en su otro PC: «Playnido Capture no ha podido prepararse», «no viene instalada la app, ya que pone para instalar en
// Ajustes», «falta el programa de la consola») las tres cosas a la vez solo salen si ConsoleEnhancer.exe estaba al abrir Playnido y ha
// desaparecido después -reproducido borrándolo con Playnido abierto-: lo que hace el antivirus con un programa nuevo y sin firma por cómo se
// comporta, aunque analizado salga limpio (Defender ya se lo llevó así dos veces en noviembre: DefenderAviso.cs). Playnido no se enteraba.
// Ahora se mira que estén las piezas sin las que no funciona (faltan), no solo el exe; las que trae Playnido se reponen al momento y
// sin internet (repone), y se busca quién se las ha llevado (causa)
// Lo que se baja y lo que ocupa, en MB como los cuenta Windows (de 1024; el instalador y los porcentajes, igual). De los archivos publicados
// el 12-12-2026: playnido-capture.zip, 157 MB -253 MB en el disco-, más XeSS y FSR, 157 MB -181 MB-
const MB = n => Math.round(n / 1048576), TAM = { baja: 315, ocupa: 435 };
const PIEZAS = ['ConsoleEnhancer.exe', 'engine/ConsoleEnhancerEngine.exe', 'scripts/components.json'];
const tiene = f => { try { return fs.statSync(f).size > 0; } catch { return false; } };
const faltan = dir => PIEZAS.filter(p => !tiene(path.join(dir, p)));
const DIRS = [path.dirname(BUNDLED), DIR];
// (el que hay: el de serie y, si no, el descargado; antes el que esté entero)
const exe = () => { const d = DIRS.find(x => !faltan(x).length) || DIRS.find(x => tiene(path.join(x, 'ConsoleEnhancer.exe'))); return d ? path.join(d, 'ConsoleEnhancer.exe') : null; };
const installed = () => DIRS.some(d => !faltan(d).length);
let busy = null;

// Piezas de ConsoleEnhancer que Playnido no reparte ni deja en la carpeta de su capturadora (el zip antiguo las traía): Neural Rendering
// («DLSS 5»: PrismaNr, su runtime de AMD y la nvngx_dlssnr.dll que se ponía en extras, una DLL de NVIDIA que no se puede usar fuera de sus
// juegos; el usuario: «Solo de Playnido») y las DLL de AMD modificadas (FSR4Fast), con sus licencias. Sin ellas el motor usa el FSR
// oficial de AMD; el motor de Playnido (native/capfix/bin) ya no tiene Neural Rendering. La publicación (release.yml) quita lo mismo.
const NO_VAN = ['engine/PrismaNr.dll', 'engine/PrismaNrAmd.dll', 'engine/amd', 'engine/fsr4fast', 'extras/nvngx_dlssnr.dll'];
// (en licenses/amd, las de FSR4Fast y las de Neural Rendering en AMD: DLSSNR-AMD, lmxxf, RenoDX y su README. La de FSR 1 se queda: el
// motor sigue llevando su FSR 1)
const NO_VAN_LIC = /^(FSR4Fast-|LICENSE-DLSSNR-|LICENSE-lmxxf|LICENSE-RenoDX|README-DLSS5)/i;
// (las de Neural Rendering: si se quita alguna, main.js lo dice una vez)
const NR_PIEZAS = ['engine/PrismaNr.dll', 'engine/PrismaNrAmd.dll', 'engine/amd', 'extras/nvngx_dlssnr.dll'];
const NOTA = path.join(__dirname, '..', 'native', 'capfix', 'LEEME-Playnido.txt');
// Quita de dir lo de NO_VAN y deja al lado de las licencias la nota de Playnido. Devuelve lo que había y se ha quitado; lo que no se pueda
// quitar (abierto por la capturadora) se queda hasta la próxima vez
function limpia(dir) {
  const fuera = [];
  for (const p of NO_VAN) {
    const f = path.join(dir, p);
    if (!fs.existsSync(f)) continue;
    try { fs.rmSync(f, { recursive: true, force: true }); fuera.push(p); } catch {}
  }
  const lic = path.join(dir, 'licenses', 'amd');
  try { for (const f of fs.readdirSync(lic)) if (NO_VAN_LIC.test(f)) try { fs.rmSync(path.join(lic, f), { force: true }); fuera.push('licenses/amd/' + f); } catch {} } catch {}
  try {
    const nota = fs.readFileSync(NOTA), to = path.join(dir, 'licenses', 'LEEME-Playnido.txt');
    let old = null; try { old = fs.readFileSync(to); } catch {}
    if (!old || !old.equals(nota)) { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, nota); }
  } catch {}
  return fuera;
}

async function fuentes() {
  const out = [];
  try {
    const r = await fetch(API, { headers: { 'User-Agent': UA, Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(15000) });
    const a = r.ok ? ((await r.json()).assets || []).find(x => x && x.name === 'playnido-capture.zip') : null;
    if (a && /^sha256:[0-9a-f]{64}$/.test(a.digest || '')) out.push({ url: a.browser_download_url, sha: a.digest.slice(7) });
  } catch {}
  if (!out.length) try {
    const r = await fetch(REL + '/latest/download/playnido-capture.zip.sha256', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) });
    const m = r.ok ? /^\s*([0-9a-f]{64})\b/i.exec(await r.text()) : null;
    if (m) out.push({ url: REL + '/latest/download/playnido-capture.zip', sha: m[1].toLowerCase() });
  } catch {}
  return out;
}

// (12-12-2026, el usuario: «sigue revisando lo de la app de la capturadora en mi otro PC, me da la sensación de que no se descarga o algo»)
// La descarga era de una sola vez: un corte de la red, la wifi dormida o Playnido cerrado, y los 160 MB (o los 250 del FSR) volvían a
// empezar de cero, sin decir nada. Ahora cada archivo se guarda a medias en %LOCALAPPDATA%\Playnido\descargas, sigue por donde iba (Range)
// -también al volver a abrir Playnido-, se reintenta solo y solo vale si su huella (SHA-256) es la buena.
const DESC = path.join(process.env.LOCALAPPDATA || '', 'Playnido', 'descargas');
const IDLE = 45000;   // (sin recibir nada este rato: se corta y se sigue por donde iba)
const ESPERAS = [1500, 4000, 10000, 20000, 40000, 60000];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const hashFile = f => new Promise((res, rej) => { const h = crypto.createHash('sha256'); fs.createReadStream(f).on('data', d => h.update(d)).on('end', () => res(h.digest('hex'))).on('error', rej); });
const tam = f => { try { return fs.statSync(f).size; } catch { return 0; } };
// Un tramo: de lo que ya hay hasta el final o hasta que se corte. Devuelve el tamaño total si el servidor lo dice
async function tramo(url, part, bytes, onBytes) {
  let have = tam(part);
  const ac = new AbortController(); let idle = setTimeout(() => ac.abort(), IDLE), fh = null;
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, ...(have ? { Range: 'bytes=' + have + '-' } : {}) }, signal: ac.signal });
    if (r.status === 416) { fs.rmSync(part, { force: true }); throw new Error('cortada'); }   // (lo que había no casa con el archivo: de nuevo)
    if (!r.ok) { const e = new Error('No se ha podido descargar (' + r.status + ')'); e.status = r.status; throw e; }
    if (have && r.status !== 206) have = 0;   // (no deja seguir: desde el principio)
    const total = bytes || (+r.headers.get('content-length') ? have + +r.headers.get('content-length') : 0);
    fh = await fs.promises.open(part, have ? 'a' : 'w');
    for await (const chunk of r.body) {
      clearTimeout(idle); idle = setTimeout(() => ac.abort(), IDLE);
      await fh.write(chunk); have += chunk.length; onBytes(have, total);
    }
    if (total && have < total) throw new Error('cortada');
  } finally { clearTimeout(idle); if (fh) await fh.close().catch(() => {}); }
}
// Un archivo entero, comprobado. bytes: lo que ocupa, si se sabe. Devuelve su ruta (en DESC)
async function bajar({ url, sha: want, bytes }, onBytes = () => {}) {
  fs.mkdirSync(DESC, { recursive: true });
  try { for (const n of fs.readdirSync(DESC)) { const f = path.join(DESC, n); if (Date.now() - fs.statSync(f).mtimeMs > 14 * 864e5) fs.rmSync(f, { force: true }); } } catch {}   // (las de versiones de hace tiempo, a medias)
  const part = path.join(DESC, want.slice(0, 16) + '.part'), full = path.join(DESC, want.slice(0, 16) + '.bin');
  if (fs.existsSync(full)) { if (await hashFile(full) === want) { onBytes(tam(full), tam(full)); return full; } fs.rmSync(full, { force: true }); }
  let err = null, malas = 0;
  for (let i = 0, sin = 0; sin <= ESPERAS.length; i++) {
    const antes = tam(part);
    try {
      if (!(bytes && antes === bytes)) await tramo(url, part, bytes, onBytes);
      if (await hashFile(part) === want) { fs.renameSync(part, full); return full; }
      fs.rmSync(part, { force: true }); err = new Error('La descarga no es la correcta: vuelve a intentarlo'); if (++malas >= 2) break;
    } catch (e) {
      err = e;
      if (e.code === 'ENOSPC' || (e.status && e.status !== 408 && e.status !== 429 && e.status < 500)) break;   // (no está o no hay sitio: no se insiste)
    }
    // (si ha avanzado, no cuenta como intento perdido: con una red que se corta a ratos, acaba llegando)
    sin = tam(part) > antes ? 0 : sin + 1;
    if (sin <= ESPERAS.length) await sleep(ESPERAS[Math.min(sin, ESPERAS.length - 1)]);
  }
  throw wErrMsg(err);
}
// (¿cabe? antes de bajar nada: si no, se quedaba a medias con un error que no se entendía)
function cabe(dir, bytes) {
  let d = dir; while (d && !fs.existsSync(d) && path.dirname(d) !== d) d = path.dirname(d);
  let libre = null; try { const s = fs.statfsSync(d); libre = s.bavail * s.bsize; } catch {}
  if (libre != null && libre < bytes) throw new Error(`No hay espacio en el disco: hacen falta ${String(Math.ceil(bytes / 1e8) / 10).replace('.', ',')} GB libres`);
}
// Cambiar una carpeta por otra ya preparada: la de antes solo se borra con la nueva en su sitio (antes se borraba primero y, con un archivo
// abierto -la precarga, el antivirus-, se quedaba a medias y sin la capturadora)
async function cambia(nueva, dir) {
  const vieja = dir + '.vieja';
  fs.rmSync(vieja, { recursive: true, force: true });
  const mueve = async (a, b) => { for (let i = 0; ; i++) { try { return fs.renameSync(a, b); } catch (e) { if (i >= 8) throw e; await sleep(400); } } };   // (el antivirus mirando los archivos recién sacados)
  const habia = fs.existsSync(dir);
  if (habia) await mueve(dir, vieja);
  try { await mueve(nueva, dir); } catch (e) { if (habia) { try { fs.renameSync(vieja, dir); } catch {} } throw e; }
  try { fs.rmSync(vieja, { recursive: true, force: true }); } catch {}
}
// (tar.exe de Windows 10 / 11 abre los .zip)
const saca = (zip, dir) => new Promise((res, rej) => execFile(path.join(process.env.WINDIR || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', zip, '-C', dir], { windowsHide: true, maxBuffer: 1 << 24 }, e => e ? rej(e) : res()));
// (los errores, en algo que se entienda)
function wErrMsg(e) {
  const c = e && (e.code || (e.cause && e.cause.code));
  if (c === 'ENOSPC') return new Error('No hay espacio en el disco: hacen falta unos 2 GB libres');
  if (c === 'EBUSY' || c === 'EPERM' || c === 'EACCES') return new Error('Windows no ha dejado guardar los archivos (están en uso o los frena el antivirus): se vuelve a probar');
  if (e && (e.name === 'AbortError' || e.message === 'cortada' || e.message === 'terminated')) return new Error('La descarga se ha quedado parada: vuelve a intentarlo');
  if (e && (e.name === 'TimeoutError' || (e.name === 'TypeError' && /fetch/i.test(e.message || '')))) return new Error('Sin conexión a internet: conéctate y vuelve a intentarlo');
  return e instanceof Error ? e : new Error(String(e));
}

// onProgress({ stage: 'download' | 'install', pct })
function install(onProgress = () => {}) {
  if (busy) return busy;
  busy = (async () => {
    const stage = DIR + '.new';
    fs.mkdirSync(path.dirname(DIR), { recursive: true });
    try { fs.unlinkSync(DIR + '.zip.part'); } catch {}   // (las descargas a medias de antes, que no se podían seguir)
    cabe(DIR, 1.2e9);
    let err = null, zip = null, last = -1;
    const pct = (n, t) => { const p = t ? Math.floor(n * 100 / t) : 0; if (p !== last) { last = p; onProgress({ stage: 'download', pct: p, mb: MB(t) }); } };
    const l = await fuentes(); if (!l.length) throw new Error('Sin conexión a internet: conéctate y vuelve a intentarlo');
    for (const f of l) { try { zip = await bajar(f, pct); break; } catch (e) { err = err && !/\(404\)/.test(err.message) ? err : e; } }
    if (!zip) throw err || new Error('No se ha podido descargar');
    onProgress({ stage: 'install', pct: 100 });
    try {
      fs.rmSync(stage, { recursive: true, force: true }); fs.mkdirSync(stage, { recursive: true });
      await saca(zip, stage);
      if (faltan(stage).length) throw new Error('La descarga no es la correcta: vuelve a intentarlo');
      limpia(stage);
      fs.mkdirSync(path.join(stage, 'extras'), { recursive: true });
      for (const d of ['xess', 'fsr']) { const a = path.join(DIR, d), b = path.join(stage, d); if (fs.existsSync(a) && !fs.existsSync(b)) try { fs.cpSync(a, b, { recursive: true }); } catch {} }   // (sus componentes, sin bajarlos otra vez)
      await cambia(stage, DIR);
      await sleep(1500);
      if (faltan(DIR).length) { const e = new Error('Nada más instalarse han desaparecido archivos (casi siempre es el antivirus)'); e.quitado = true; throw e; }
      try { fs.unlinkSync(zip); } catch {}
    } catch (e) { try { fs.rmSync(stage, { recursive: true, force: true }); } catch {} throw wErrMsg(e); }
    return EXE;
  })();
  return busy.finally(() => { busy = null; });
}

// Arreglos de Playnido Capture que llegan con Playnido (native/capfix/bin: el programa y su motor, ~5 MB) sin volver a bajar los ~400 MB:
// si los de la carpeta de la capturadora no son esos, se cambian (guardando una copia «.antes-playnido» la primera vez). Solo con la
// capturadora cerrada (si no, Windows no deja: se hace la próxima vez). Si la carpeta no se puede escribir (Archivos de programa), nada.
// (09-12: la escala con VFG en Calidad / Rendimiento. 10-12, «Solo de Playnido»: el motor sin Neural Rendering -scripts/motor-playnido.ps1-
// y, antes de nada, fuera lo de NO_VAN también de las carpetas de antes, que lo traían. 10-12, más tarde: el lanzador sin Neural Rendering
// -scripts/lanzador-playnido.ps1-, con sus textos, y el VFG x4 con la red de x2 / x3)
const FIXDIR = path.join(__dirname, '..', 'native', 'capfix', 'bin').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
const TXTDIR = path.join(__dirname, '..', 'native', 'capfix', 'bin');   // (los textos de ahí no se desempaquetan: se leen de app.asar)
const sha = f => { try { return crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'); } catch { return null; } };
let nrFuera = false;   // (en esta sesión se ha quitado algo de Neural Rendering: main.js lo dice una vez)
function patch(log = () => {}) {
  const target = exe(); if (!target) return 0;
  const dir = path.dirname(target);
  // (solo en las carpetas de la capturadora de Playnido: la de serie junto a Playnido.exe y la que instala él -si están las dos, la que no
  // se usa se queda de antes-; nunca en otra de ConsoleEnhancer)
  for (const d of [path.dirname(BUNDLED), DIR]) {
    if (!fs.existsSync(path.join(d, 'ConsoleEnhancer.exe'))) continue;
    const fuera = limpia(d);
    if (!fuera.length) continue;
    log(new Error('[capture] quitado lo que Playnido no lleva (' + d + '): ' + fuera.join(', ')));
    if (fuera.some(p => NR_PIEZAS.includes(p))) nrFuera = true;
  }
  let n = 0;
  // (y el puente del Remote Play de la PS5: la versión con más calidad de imagen llega así a todos los PC, sin bajar otra vez la capturadora)
  for (const [src, dst] of [['ConsoleEnhancer.exe', 'ConsoleEnhancer.exe'], ['ConsoleEnhancerEngine.exe', path.join('engine', 'ConsoleEnhancerEngine.exe')], ['CePuentePs5.exe', path.join('puente', 'CePuentePs5.exe')]]) {
    const from = path.join(FIXDIR, src), to = path.join(dir, dst);
    if (!fs.existsSync(from) || !fs.existsSync(to)) continue;
    const want = sha(from); if (!want || want === sha(to)) continue;
    try {
      const bak = to + '.antes-playnido'; if (!fs.existsSync(bak)) fs.copyFileSync(to, bak);
      fs.copyFileSync(from, to + '.nuevo'); fs.renameSync(to + '.nuevo', to); n++;
    } catch (e) { try { fs.unlinkSync(to + '.nuevo'); } catch {} log(new Error('[capture] no se ha podido poner el arreglo de ' + src + ': ' + e.message)); }
  }
  // (10-12, «quita lo de neural rendering de la app de capturadora y remoteplay»: languages\en.txt sin sus textos -scripts/lanzador-
  // playnido.ps1- y el README.txt de la carpeta sin «DLSS 5» -el del zip de ConsoleEnhancer 2.3.1 sin esas líneas-. Van dentro de
  // app.asar, no sueltos como los exe; sin copia: son textos)
  for (const f of [path.join('languages', 'en.txt'), 'README.txt']) {
    const from = path.join(TXTDIR, f), to = path.join(dir, f);
    try {
      if (!fs.existsSync(from) || !fs.existsSync(to)) continue;
      const buf = fs.readFileSync(from); if (buf.equals(fs.readFileSync(to))) continue;
      fs.writeFileSync(to + '.nuevo', buf); fs.renameSync(to + '.nuevo', to); n++;
    } catch (e) { try { fs.unlinkSync(to + '.nuevo'); } catch {} log(new Error('[capture] no se ha podido poner ' + f + ': ' + e.message)); }
  }
  syncFuente(dir, log);
  if (n) log(new Error('[capture] arreglos puestos: ' + n));
  return n;
}
// (el puente de la PS5 va bajo la AGPL: su código fuente tiene que ir con él. Se deja el de la versión de Playnido en «puente\fuente»;
// lo que ya es igual no se toca)
const FUENTE = path.join(__dirname, '..', 'native', 'capfix', 'fuente-puente');
function syncFuente(dir, log) {
  const walk = (a, b) => {
    for (const name of fs.readdirSync(a)) {
      const s = path.join(a, name), t = path.join(b, name);
      if (fs.statSync(s).isDirectory()) { fs.mkdirSync(t, { recursive: true }); walk(s, t); continue; }
      const buf = fs.readFileSync(s); let old = null; try { old = fs.readFileSync(t); } catch {}
      if (!old || !old.equals(buf)) fs.writeFileSync(t, buf);
    }
  };
  try {
    const to = path.join(dir, 'puente', 'fuente');
    if (!fs.existsSync(FUENTE) || !fs.existsSync(path.join(dir, 'puente'))) return;
    fs.mkdirSync(to, { recursive: true }); walk(FUENTE, to);
  } catch (e) { log(new Error('[capture] no se ha podido poner el código del puente: ' + e.message)); }
}

const nrQuitado = () => nrFuera;

// Las piezas que faltan y que Playnido lleva dentro (native/capfix/bin: el programa y su motor), otra vez en su sitio, en una carpeta que
// ya es la de Playnido Capture. Devuelve true si con eso queda entera; 'ido' si al rato algo las ha vuelto a quitar; false si hay que bajarla
const PROPIAS = { 'ConsoleEnhancer.exe': 'ConsoleEnhancer.exe', 'engine/ConsoleEnhancerEngine.exe': 'ConsoleEnhancerEngine.exe' };
async function repone(log = () => {}) {
  let ido = false;
  for (const d of DIRS) {
    const f = faltan(d);
    if (!f.length) return true;
    if (!fs.existsSync(path.join(d, 'engine')) || !fs.existsSync(path.join(d, 'scripts')) || f.some(p => !PROPIAS[p])) continue;   // (no hay carpeta o falta algo que hay que bajar)
    try {
      for (const p of f) { const to = path.join(d, p); fs.copyFileSync(path.join(FIXDIR, PROPIAS[p]), to + '.nuevo'); fs.renameSync(to + '.nuevo', to); }
      await sleep(1500);
      const aun = faltan(d);
      log(new Error('[capture] ' + (aun.length ? 'se han vuelto a ir: ' + aun.join(', ') : 'repuesto: ' + f.join(', ')) + ' (' + d + ')'));
      if (!aun.length) return true;
      ido = true;
    } catch (e) { log(new Error('[capture] no se ha podido reponer ' + f.join(', ') + ' en ' + d + ': ' + (e.code || '') + ' ' + e.message)); }
  }
  return ido ? 'ido' : false;
}
// ¿Quién se las ha llevado? Solo se lee (Playnido no toca el antivirus): el registro de Microsoft Defender, que puede leer cualquier
// usuario -sucesos 1116 y 1117 de los últimos 30 días que nombren sus carpetas-, y si está puesto el Control inteligente de aplicaciones
const corre = (f, a) => new Promise(r => { try { execFile(path.join(process.env.WINDIR || 'C:\\Windows', 'System32', f), a, { windowsHide: true, timeout: 8000, maxBuffer: 1 << 23 }, (e, o) => r(String(o || ''))); } catch { r(''); } });
const letras = x => x.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
async function causa() {
  if (process.env.NEXO_USERDATA && process.env.NEXO_CAUSA) return JSON.parse(process.env.NEXO_CAUSA);   // (solo pruebas)
  const x = await corre('wevtutil.exe', ['qe', 'Microsoft-Windows-Windows Defender/Operational', '/q:*[System[(EventID=1116 or EventID=1117) and TimeCreated[timediff(@SystemTime) <= 2592000000]]]', '/f:xml', '/rd:true', '/c:60', '/uni:false']);
  // (por el final de la ruta, sin el nombre del usuario: wevtutil no escribe los acentos en UTF-8)
  const colas = DIRS.map(d => path.join(path.basename(path.dirname(d)), path.basename(d)).toLowerCase() + '\\');
  for (const ev of x.split('</Event>')) {
    const dato = n => { const m = new RegExp('<Data Name=[\'"]' + n + '[\'"]>([^<]*)<').exec(ev); return m ? letras(m[1]) : ''; };
    const p = dato('Path').toLowerCase(); if (!colas.some(c => p.includes(c))) continue;
    const t = /SystemTime=['"]([^'"]+)['"]/.exec(ev);
    return { defender: true, amenaza: dato('Threat Name'), at: t ? Date.parse(t[1]) || 0 : 0 };
  }
  const sac = /VerifiedAndReputablePolicyState\s+REG_DWORD\s+0x1\b/i.test(await corre('reg.exe', ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\CI\\Policy', '/v', 'VerifiedAndReputablePolicyState']));
  return sac ? { sac: true } : null;
}
// (12-12-2026, el usuario: «el fallo de la app de la capturadora era por el antivirus») el antivirus que está activo, con el nombre que da
// Windows (su Centro de seguridad), para decir dónde permitir solo este programa. Solo se lee. Con varios, el que no es Defender (Windows deja
// Defender en segundo plano). → { n: nombre, def: es Microsoft Defender } | null (no se sabe)
async function antivirus() {
  if (process.env.NEXO_USERDATA && process.env.NEXO_AV) return JSON.parse(process.env.NEXO_AV);   // (solo pruebas)
  const x = await corre('WindowsPowerShell\\v1.0\\powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance -Namespace root/SecurityCenter2 -ClassName AntiVirusProduct | ForEach-Object { "$($_.productState)|$($_.displayName)" }']);
  const L = [];
  for (const l of x.split(/\r?\n/)) { const m = /^(\d+)\|(.+)$/.exec(l.trim()); if (m && ((+m[1] >> 12) & 15) === 1) L.push(/defender/i.test(m[2]) ? { n: 'Microsoft Defender', def: true } : { n: m[2].trim().slice(0, 60), def: false }); }
  return L.find(a => !a.def) || L[0] || null;
}

// (12-12-2026, para error.log cuando la consola no prepara sus ajustes: main.js ceEnsureIni) ¿qué ConsoleEnhancer.exe se ha abierto? El de
// Playnido Capture con los arreglos de esta versión, uno sin ellos (no se han podido poner: estaba abierta o la carpeta no se deja
// escribir) u otro ConsoleEnhancer que haya en el PC; o ninguno (¿lo ha quitado el antivirus?)
function estado(f) {
  if (!f) return 'sin ConsoleEnhancer.exe';
  if (!fs.existsSync(f)) return 'el exe ya no está (¿lo ha quitado el antivirus?)';
  const own = [path.dirname(BUNDLED), DIR].some(d => path.resolve(d).toLowerCase() === path.resolve(path.dirname(f)).toLowerCase());
  const want = sha(path.join(FIXDIR, 'ConsoleEnhancer.exe')), it = sha(f);
  return (own ? 'Playnido Capture' : 'otro ConsoleEnhancer, no el de Playnido') + ', ' +
    (!want ? 'sin poder comparar con el de esta versión' : it === want ? 'el de esta versión' : 'NO es el de esta versión (sin sus arreglos)');
}

// (12-12-2026, el usuario: «en el otro PC ya ni me deja activar mejorar imagen ni nada») Los componentes de terceros que la consola
// necesita al abrirse (scripts\components.json, «al_abrir»: XeSS de Intel en xess\ y FSR de AMD en fsr\, el que usa en AMD para escalar y
// generar fotogramas) no vienen en playnido-capture.zip: los baja ella la primera vez, con una ventana que pregunta (ComponentesForm), solo
// con ratón; con alguno sin poner no sigue (cerrar esa ventana la cierra) y con alguno viejo no sigue hasta contestar. Abierta desde
// Playnido (sin --datos=) esa ventana quedaba detrás de su pantalla de carga: ni la consola, ni Remote Play, ni la imagen mejorada (y la
// precarga, escondida, esperándola). Al reinstalar la carpeta (install) se borran los que ya había bajado. Aquí, lo mismo que mira ella
// (Componentes.Estado: el archivo de «comprobar» y su .version = «version sha256»): los que faltan o son de otra versión
function componentes(f = exe()) {
  if (!f) return [];
  const dir = path.dirname(f);
  let l; try { l = JSON.parse(fs.readFileSync(path.join(dir, 'scripts', 'components.json'), 'utf8').replace(/^\uFEFF/, '')).componentes; } catch { return []; }
  const out = [];
  for (const c of Array.isArray(l) ? l : []) {
    if (!c || c.al_abrir !== true || !c.destino || !c.comprobar) continue;
    const d = path.join(dir, c.destino);
    let e = 0;
    if (!fs.existsSync(path.join(d, String(c.comprobar).replace(/\//g, '\\')))) e = 2;
    else {
      try { const m = path.join(d, '.version'); if (fs.existsSync(m) && fs.readFileSync(m, 'utf8').replace(/^\uFEFF/, '').trim() !== c.version + ' ' + String(c.sha256 || '').toLowerCase()) e = 1; } catch {}
    }
    if (e) out.push({ nombre: c.nombre, titulo: c.titulo || c.nombre, version: c.version, falta: e === 2, bytes: +c.bytes || 0 });
  }
  return out;
}
// Los baja Playnido, de sus páginas oficiales y comprobados (12-12-2026: antes los bajaba la consola, sin decir cuánto llevaba ni poder
// seguir, y el FSR entero -254 MB que GitHub manda sin tamaño ni reanudar- para usar tres archivos). Del FSR, solo esos tres y su licencia,
// del mismo repositorio de AMD y la misma versión (87 MB); las huellas son las de los archivos del zip oficial comprobado. Con una versión
// que no esté aquí, o si falla, lo de antes: «ConsoleEnhancer.exe --componentes=<su carpeta>»
const AMD = 'https://raw.githubusercontent.com/GPUOpen-LibrariesAndSDKs/FidelityFX-SDK/v2.4.0/Kits/FidelityFX/';
const SUELTOS = { 'fsr v2.4.0': [
  ['amd_fidelityfx_loader_dx12.dll', AMD + 'signedbin/amd_fidelityfx_loader_dx12.dll', 39184, 'e2191d3c0828be45eb8affd4e3ec0378f2293adc345b772a7170edcf3b021ecb'],
  ['amd_fidelityfx_upscaler_dx12.dll', AMD + 'signedbin/amd_fidelityfx_upscaler_dx12.dll', 57664272, 'aad4fccccb29084a655f9a4f9f613bd22c8c03fb4a0f8840148cc6543b4ccace'],
  ['amd_fidelityfx_framegeneration_dx12.dll', AMD + 'signedbin/amd_fidelityfx_framegeneration_dx12.dll', 29679376, 'e6843252f58b0341a0d80f6a20bc0d840643ee95bc48c22cac08745344577bb6'],
  ['AMD-FSR-SDK-LICENSE.md', AMD + 'docs/license.md', 65770, '32357259b965d6a8001e9e508ba60eda6034027c5923a7d226ffbaff813c2bfb'],
] };
const tabla = dir => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'scripts', 'components.json'), 'utf8').replace(/^\uFEFF/, '')).componentes || []; } catch { return []; } };
// (lo que hay que bajar de un componente: sus archivos sueltos o su zip)
const piezas = c => SUELTOS[c.nombre + ' ' + c.version] || (c.url && /^[0-9a-f]{64}$/i.test(c.sha256 || '') && +c.bytes ? [['', c.url, +c.bytes, String(c.sha256).toLowerCase()]] : null);
const compBytes = (f = exe()) => { const q = componentes(f).map(x => x.nombre); return tabla(path.dirname(f || '')).filter(c => q.includes(c.nombre)).reduce((n, c) => n + (piezas(c) || [[0, 0, +c.bytes || 0]]).reduce((m, p) => m + p[2], 0), 0); };
async function ponUno(dir, c, onBytes) {
  const l = piezas(c); if (!l) throw new Error('sin datos para bajarlo');
  const to = path.join(dir, c.destino), stage = to + '.new', tmp = to + '.zip-sacado'; let hecho = 0; const usados = [];
  fs.rmSync(stage, { recursive: true, force: true }); fs.mkdirSync(stage, { recursive: true });
  try {
    for (const [nombre, url, bytes, h] of l) {
      const f = await bajar({ url, sha: h, bytes }, n => onBytes(hecho + n)); hecho += bytes; usados.push(f);
      if (nombre) { fs.copyFileSync(f, path.join(stage, nombre)); continue; }
      // (un zip: lo que dice su tabla -quitar_prefijo, renombrar, incluir, excluir-, como Componentes.Ruta de la consola)
      fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true }); await saca(f, tmp);
      const R = x => new RegExp(x, 'i');
      const walk = (d, rel) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name), r0 = rel ? rel + '/' + e.name : e.name;
        if (e.isDirectory()) { walk(p, r0); continue; }
        if (!e.isFile()) continue;
        let r = c.quitar_prefijo ? r0.replace(R(c.quitar_prefijo), '') : r0;
        for (const q of c.renombrar || []) if (R(q.de).test(r)) { r = r.replace(R(q.de), q.a); break; }
        if (!(c.incluir || []).some(x => R(x).test(r)) || (c.excluir || []).some(x => R(x).test(r)) || r.split('/').includes('..')) continue;
        const t = path.join(stage, r); fs.mkdirSync(path.dirname(t), { recursive: true }); fs.copyFileSync(p, t);
      } };
      walk(tmp, '');
    }
    if (!fs.existsSync(path.join(stage, c.comprobar))) throw new Error('no trae ' + c.comprobar);
    fs.writeFileSync(path.join(stage, '.version'), c.version + ' ' + String(c.sha256).toLowerCase() + '\r\n');
    await cambia(stage, to);
    for (const f of usados) try { fs.unlinkSync(f); } catch {}
  } finally { for (const d of [stage, tmp]) try { fs.rmSync(d, { recursive: true, force: true }); } catch {} }
}
// datos: la carpeta de sus ajustes (la de Playnido); onProgress({ pct, mb }). Devuelve { ok, code, ms, log, quedan }
let compBusy = null;
function componentesPoner(f = exe(), datos, onProgress = () => {}) {
  if (compBusy) return compBusy;
  compBusy = (async () => {
    if (!f) return { ok: false, code: 'sin exe', ms: 0, log: '', quedan: [] };
    const dir = path.dirname(f), t0 = Date.now(), faltan = componentes(f).map(x => x.nombre), l = tabla(dir).filter(c => faltan.includes(c.nombre)), notas = [];
    const total = compBytes(f); let hecho = 0, last = -1;
    try {
      fs.accessSync(dir, fs.constants.W_OK); cabe(dir, total * 2 + 3e8);
      for (const c of l) {
        const mio = (piezas(c) || []).reduce((n, p) => n + p[2], 0);
        try {
          await ponUno(dir, c, n => { const p = total ? Math.min(99, Math.floor((hecho + n) * 100 / total)) : 0; if (p !== last) { last = p; onProgress({ pct: p, mb: MB(total) }); } });
          notas.push(`${c.titulo} ${c.version}: puesto`);
        } catch (e) { notas.push(`${c.titulo} ${c.version}: ${wErrMsg(e).message}`); }
        hecho += mio;
      }
    } catch (e) { notas.push(wErrMsg(e).message); }
    let quedan = componentes(f);
    const mal = notas.filter(x => !/: puesto$/.test(x));
    if (!quedan.length || mal.some(x => /Sin conexión|espacio|parada/.test(x))) return { ok: !quedan.length, code: quedan.length ? 1 : 0, ms: Date.now() - t0, log: notas.join(' · '), porque: mal.length ? mal[0].replace(/^.*?: /, '') : '', quedan };
    const r = await conLaConsola(f, datos); r.log = notas.concat(r.log || []).join(' · '); r.ms = Date.now() - t0; r.porque = mal.length ? mal[0].replace(/^.*?: /, '') : ''; return r;
  })().finally(() => { compBusy = null; });
  return compBusy;
}
// (lo de antes: la propia consola, sin ventana -Componentes.Prueba-; apunta lo que ha pasado en componentes.log)
function conLaConsola(f, datos) {
  return new Promise(res => {
    const dir = path.dirname(f), t0 = Date.now(), lf = path.join(dir, 'componentes.log');
    let p, t = null, fin = false;
    const done = code => {
      if (fin) return; fin = true; clearTimeout(t);
      let log = '';
      try { if (fs.statSync(lf).mtimeMs >= t0 - 1000) log = fs.readFileSync(lf, 'utf8').trim().split(/\r?\n/).slice(-6).join(' · ').slice(0, 900); } catch {}
      const quedan = componentes(f);
      res({ ok: !quedan.length, code, ms: Date.now() - t0, log, quedan });
    };
    try { p = spawn(f, ['--componentes=' + dir, ...(datos ? ['--datos=' + datos] : [])], { cwd: dir, env: { ...process.env, CE_SIN_MARCA: '1' }, windowsHide: true, stdio: 'ignore' }); }
    catch (e) { return done(e.code || 'error'); }
    t = setTimeout(() => { try { p.kill(); } catch {} done('tiempo (20 min)'); }, 20 * 60e3);
    p.on('exit', (c, sig) => done(c != null ? c : sig || 'cortada')); p.on('error', e => done(e.code || 'error'));
  });
}

module.exports = { cabe, wErrMsg, faltan, repone, causa, antivirus, TAM, compBytes, bajar, install, installed, exe, patch, nrQuitado, estado, componentes, componentesPoner, DIR, EXE, BUNDLED };
