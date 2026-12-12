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
// (el que hay: el de serie y, si no, el descargado)
const exe = () => (fs.existsSync(BUNDLED) ? BUNDLED : fs.existsSync(EXE) ? EXE : null);
const installed = () => !!exe();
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

// (si la descarga se queda parada 60 s, se corta en vez de esperar para siempre)
async function bajar({ url, sha }, tmp, onProgress) {
  const ac = new AbortController(); let idle = setTimeout(() => ac.abort(), 30000), wErr = null, out = null;
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: ac.signal });
    if (!r.ok) throw new Error('No se ha podido descargar (' + r.status + ')');
    const total = +r.headers.get('content-length') || 0;
    const hash = crypto.createHash('sha256');
    out = fs.createWriteStream(tmp);
    out.on('error', e => { wErr = wErr || e; ac.abort(); });
    let got = 0, last = -1;
    for await (const chunk of r.body) {
      clearTimeout(idle); idle = setTimeout(() => ac.abort(), 60000);
      if (wErr) throw wErr;
      hash.update(chunk); got += chunk.length;
      if (!out.write(chunk)) await new Promise((res, rej) => {
        const d = () => { out.off('error', f); res(); }, f = e => { out.off('drain', d); rej(e); };
        out.once('drain', d); out.once('error', f);
      });
      const pct = total ? Math.floor(got * 100 / total) : 0;
      if (pct !== last) { last = pct; onProgress({ stage: 'download', pct }); }
    }
    await new Promise((res, rej) => out.end(e => (e ? rej(e) : res())));
    if (wErr) throw wErr;
    if (hash.digest('hex') !== sha) throw new Error('La descarga no es la correcta: vuelve a intentarlo');
  } catch (e) {
    if (out && !out.destroyed) await new Promise(res => { out.once('close', res); out.destroy(); });
    try { fs.unlinkSync(tmp); } catch {}
    throw wErrMsg(wErr || e);
  } finally { clearTimeout(idle); }
}
// (los errores, en algo que se entienda)
function wErrMsg(e) {
  const c = e && (e.code || (e.cause && e.cause.code));
  if (c === 'ENOSPC') return new Error('No hay espacio en el disco: hacen falta unos 2 GB libres');
  if (e && e.name === 'AbortError') return new Error('La descarga se ha quedado parada: vuelve a intentarlo');
  if (e && e.name === 'TypeError' && /fetch/i.test(e.message || '')) return new Error('Sin conexión a internet: conéctate y vuelve a intentarlo');
  return e instanceof Error ? e : new Error(String(e));
}

// onProgress({ stage: 'download' | 'install', pct })
function install(onProgress = () => {}) {
  if (busy) return busy;
  busy = (async () => {
    const tmp = DIR + '.zip.part', stage = DIR + '.new';
    fs.mkdirSync(path.dirname(DIR), { recursive: true });
    let err = null, ok = false;
    for (const f of await fuentes()) {
      try { await bajar(f, tmp, onProgress); ok = true; break; } catch (e) { err = err && !/\(404\)/.test(err.message) ? err : e; }
    }
    if (!ok) throw err || new Error('No se ha podido descargar');
    onProgress({ stage: 'install', pct: 100 });
    try {
      fs.rmSync(stage, { recursive: true, force: true }); fs.mkdirSync(stage, { recursive: true });
      // (tar.exe de Windows 10/11 abre los .zip)
      await new Promise((res, rej) => execFile(path.join(process.env.WINDIR || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', tmp, '-C', stage], { windowsHide: true, maxBuffer: 1 << 24 }, e => e ? rej(e) : res()));
      if (!fs.existsSync(path.join(stage, 'ConsoleEnhancer.exe'))) throw new Error('La descarga no es la correcta: vuelve a intentarlo');
      limpia(stage);
      fs.mkdirSync(path.join(stage, 'extras'), { recursive: true });
      fs.rmSync(DIR, { recursive: true, force: true });
      fs.renameSync(stage, DIR);
    } catch (e) { try { fs.rmSync(stage, { recursive: true, force: true }); } catch {} throw wErrMsg(e); }
    finally { try { fs.unlinkSync(tmp); } catch {} }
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
// Se ponen sin ventana: «ConsoleEnhancer.exe --componentes=<su carpeta>» (Componentes.Prueba de la consola: los baja de sus páginas
// oficiales -las releases de Intel y de AMD en GitHub-, comprueba su huella SHA-256, los saca en xess\ y fsr\ y apunta lo que ha pasado en
// componentes.log). Pone todos los «al_abrir»: unos 330 MB la primera vez. datos: la carpeta de sus ajustes (la de Playnido, como la prueba)
let compBusy = null;
function componentesPoner(f = exe(), datos) {
  if (compBusy) return compBusy;
  compBusy = new Promise(res => {
    if (!f) return res({ ok: false, code: 'sin exe', ms: 0, log: '', quedan: [] });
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
  }).finally(() => { compBusy = null; });
  return compBusy;
}

module.exports = { install, installed, exe, patch, nrQuitado, estado, componentes, componentesPoner, DIR, EXE, BUNDLED };
