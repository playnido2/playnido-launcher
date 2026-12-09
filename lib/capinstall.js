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

const URL = 'https://github.com/playnido2/playnido-launcher/releases/download/capture-engine/playnido-capture.zip';
const SHA256 = '60c75607f5b3d1306b4f20e7182e8a1d69844a1efd170dd66b5aa76d2ed54a5d';
const DIR = path.join(process.env.LOCALAPPDATA || '', 'Playnido', 'capture');
const EXE = path.join(DIR, 'ConsoleEnhancer.exe');
const BUNDLED = path.join(path.dirname(process.execPath), 'capture', 'ConsoleEnhancer.exe');
// (el que hay: el de serie y, si no, el descargado)
const exe = () => (fs.existsSync(BUNDLED) ? BUNDLED : fs.existsSync(EXE) ? EXE : null);
const installed = () => !!exe();
let busy = null;

// onProgress({ stage: 'download' | 'install', pct })
function install(onProgress = () => {}) {
  if (busy) return busy;
  busy = (async () => {
    const tmp = DIR + '.zip.part', stage = DIR + '.new';
    fs.mkdirSync(path.dirname(DIR), { recursive: true });
    const r = await fetch(URL, { headers: { 'User-Agent': 'Playnido/1.0 (+https://playnido2.github.io/playnido/)' } });
    if (!r.ok) throw new Error('No se ha podido descargar (' + r.status + ')');
    const total = +r.headers.get('content-length') || 0;
    const hash = crypto.createHash('sha256'), out = fs.createWriteStream(tmp);
    let got = 0, last = -1;
    try {
      for await (const chunk of r.body) {
        hash.update(chunk); got += chunk.length;
        if (!out.write(chunk)) await new Promise(res => out.once('drain', res));
        const pct = total ? Math.floor(got * 100 / total) : 0;
        if (pct !== last) { last = pct; onProgress({ stage: 'download', pct }); }
      }
    } finally { await new Promise(res => out.end(res)); }
    if (hash.digest('hex') !== SHA256) { try { fs.unlinkSync(tmp); } catch {} throw new Error('La descarga no es la correcta: vuelve a intentarlo'); }
    onProgress({ stage: 'install', pct: 100 });
    fs.rmSync(stage, { recursive: true, force: true }); fs.mkdirSync(stage, { recursive: true });
    // (tar.exe de Windows 10/11 abre los .zip)
    await new Promise((res, rej) => execFile(path.join(process.env.WINDIR || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', tmp, '-C', stage], { windowsHide: true, maxBuffer: 1 << 24 }, e => e ? rej(e) : res()));
    fs.mkdirSync(path.join(stage, 'extras'), { recursive: true });
    fs.rmSync(DIR, { recursive: true, force: true });
    fs.renameSync(stage, DIR);
    try { fs.unlinkSync(tmp); } catch {}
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
  for (const [src, dst] of [['ConsoleEnhancer.exe', 'ConsoleEnhancer.exe'], ['ConsoleEnhancerEngine.exe', path.join('engine', 'ConsoleEnhancerEngine.exe')]]) {
    const from = path.join(FIXDIR, src), to = path.join(dir, dst);
    if (!fs.existsSync(from) || !fs.existsSync(to)) continue;
    const want = sha(from); if (!want || want === sha(to)) continue;
    try {
      const bak = to + '.antes-playnido'; if (!fs.existsSync(bak)) fs.copyFileSync(to, bak);
      fs.copyFileSync(from, to + '.nuevo'); fs.renameSync(to + '.nuevo', to); n++;
    } catch (e) { try { fs.unlinkSync(to + '.nuevo'); } catch {} log(new Error('[capture] no se ha podido poner el arreglo de ' + src + ': ' + e.message)); }
  }
  if (n) log(new Error('[capture] arreglos puestos: ' + n));
  return n;
}

module.exports = { install, installed, exe, patch, DIR, EXE, BUNDLED };
