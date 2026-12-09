// Playnido Capture: el programa que pone la capturadora en pantalla (y mejora la imagen de YouTube y las demás apps) viene de serie
// con Playnido, en la carpeta «capture» junto a Playnido.exe (el .zip de Releases ya la trae).
// (el usuario: «lo de la aplicación de la capturadora inclúyela de serie en la aplicación, ya que YouTube y así lo usa también»)
// Si falta (alguien borró la carpeta, o es una compilación sin ella), se descarga e instala sola en %LOCALAPPDATA%Playnidocapture.
// (el usuario: «la aplicación de la capturadora que venga instalada en la app y no pongas ConsoleEnhancer»)
// Va a %LOCALAPPDATA%\Playnido\capture. Se comprueba la huella (SHA-256) antes de instalar: si no coincide, no se instala.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

// De dónde se baja (09-12): el zip que la publicación de cada versión de Playnido sube ya limpio (sin NO_VAN), comprobado con la huella
// que da GitHub; si su API no contesta (límite de consultas, red que la bloquea…), con la huella que va al lado (.sha256); y si no hay
// ninguno de los dos, el zip de siempre con su huella fija. Lo que no se pueda bajar o no coincida pasa al siguiente.
const REL = 'https://github.com/playnido2/playnido-launcher/releases';
const API = 'https://api.github.com/repos/playnido2/playnido-launcher/releases/latest';
const OLD = { url: REL + '/download/capture-engine/playnido-capture.zip', sha: '60c75607f5b3d1306b4f20e7182e8a1d69844a1efd170dd66b5aa76d2ed54a5d' };
const UA = 'Playnido/1.0 (+https://playnido2.github.io/playnido/)';
const DIR = path.join(process.env.LOCALAPPDATA || '', 'Playnido', 'capture');
const EXE = path.join(DIR, 'ConsoleEnhancer.exe');
const BUNDLED = path.join(path.dirname(process.execPath), 'capture', 'ConsoleEnhancer.exe');
// (el que hay: el de serie y, si no, el descargado)
const exe = () => (fs.existsSync(BUNDLED) ? BUNDLED : fs.existsSync(EXE) ? EXE : null);
const installed = () => !!exe();
let busy = null;

// Piezas de ConsoleEnhancer que Playnido no reparte (el zip antiguo las traía): las que se saltan la comprobación de NVIDIA («DLSS 5»:
// PrismaNr y su runtime de AMD) y las DLL de AMD modificadas (FSR4Fast), con sus licencias. Sin ellas el motor usa el FSR oficial de
// AMD y Neural Rendering no se ofrece (ce.nrMotor). La publicación (release.yml) quita lo mismo.
const NO_VAN = ['engine/PrismaNr.dll', 'engine/PrismaNrAmd.dll', 'engine/amd', 'engine/fsr4fast'];
const NO_VAN_LIC = /^(FSR4Fast-|LICENSE-DLSSNR-|LICENSE-lmxxf|README-DLSS5)/i;
const NOTA = path.join(__dirname, '..', 'native', 'capfix', 'LEEME-Playnido.txt');
function limpia(dir) {
  for (const p of NO_VAN) fs.rmSync(path.join(dir, p), { recursive: true, force: true });
  const lic = path.join(dir, 'licenses', 'amd');
  try { for (const f of fs.readdirSync(lic)) if (NO_VAN_LIC.test(f)) fs.rmSync(path.join(lic, f), { force: true }); } catch {}
  try { fs.mkdirSync(path.join(dir, 'licenses'), { recursive: true }); fs.writeFileSync(path.join(dir, 'licenses', 'LEEME-Playnido.txt'), fs.readFileSync(NOTA)); } catch {}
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
  out.push(OLD);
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
// (09-12: Neural Rendering en vez de DLSS 5, la escala con VFG en Calidad / Rendimiento)
const FIXDIR = path.join(__dirname, '..', 'native', 'capfix', 'bin').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
const sha = f => { try { return crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'); } catch { return null; } };
function patch(log = () => {}) {
  const target = exe(); if (!target) return 0;
  const dir = path.dirname(target);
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

module.exports = { install, installed, exe, patch, DIR, EXE, BUNDLED };
