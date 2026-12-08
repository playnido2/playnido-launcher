// Playnido Capture: el programa que pone la capturadora en pantalla viene con Playnido. Para no hacer el .zip de Playnido de 600 MB
// para todos, se descarga e instala solo cuando dices que tienes capturadora (primeros pasos o Ajustes › Capturadora).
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

const installed = () => fs.existsSync(EXE);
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

module.exports = { install, installed, DIR, EXE };
