// OptiScaler en un juego (FPS objetivo › la ficha del juego). OptiScaler (github.com/optiscaler/OptiScaler, GPL-3.0) es un proyecto libre
// que se pone en la carpeta de un juego y cambia su escalado (DLSS / FSR / XeSS) por otro y le añade generación de fotogramas (FSR FG)
// aunque la gráfica no la tenga. (el usuario: «podriamos añadir optiscaler integrado ... el optiscaler desbloquea cosas en gpus que no
// son compatibles con el multiframe gen y asi»; «el tema es que sin optiscaler algunos juegos no pueden tener frame gen»)
// Cómo va:
//  - Solo si el usuario lo permite en Ajustes › FPS objetivo y lo pone él en cada juego. Nunca en juegos competitivos u online ni con
//    antitrampas (lo pueden tomar por trampa: riesgo de baneo).
//  - El paquete oficial de su GitHub (una versión fija, comprobada: tamaño y SHA-256), descargado la primera vez y guardado para poder
//    ponerlo sin conexión. Playnido no lo lleva dentro. Se abre con el tar de Windows (o 7-Zip, si está).
//  - Se pone como dice su instalador (setup_windows.bat): todo junto al .exe del juego (en Unreal, <Proyecto>\Binaries\Win64) y
//    OptiScaler.dll con el nombre dxgi.dll (si ya hay uno, winmm.dll, version.dll o dbghelp.dll). Lo que hubiera con el mismo nombre se
//    guarda antes (copia de seguridad en los datos de Playnido) y se apunta todo en optiscaler.json, para quitarlo dejándolo como estaba.
//  - Quitar: fuera lo puesto (si nadie lo ha cambiado después: si una actualización del juego lo cambió, se deja) y vuelve lo de antes.
// Todo lo de OptiScaler se apaga con ENABLED = false.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');

const ENABLED = true;
const VERSION = '0.9.5';
// (la versión comprobada: el .7z de la release v0.9.5 -16-11-2026-, con su SHA-256 tal como lo da GitHub; sus DLL de AMD, Intel y
// Microsoft van firmadas por ellos y OptiScaler.dll por la SignPath Foundation)
const PIN = { tag: 'v0.9.5', file: 'Optiscaler_0.9.5-final.20261116.7z', size: 70418897, sha256: '77e3ed76bed04e1fb32bacb5a72799ff172f3da22ed5231c0cf3e84fe6761662' };
// (pruebas: PLAYNIDO_OS_URL, solo de este PC -127.0.0.1-; lo descargado tiene que dar el mismo SHA-256 igualmente)
const URL_DL = /^http:\/\/127\.0\.0\.1[:/]/.test(process.env.PLAYNIDO_OS_URL || '') ? process.env.PLAYNIDO_OS_URL : `https://github.com/optiscaler/OptiScaler/releases/download/${PIN.tag}/${PIN.file}`;
const LINKS = { source: 'https://github.com/optiscaler/OptiScaler', release: 'https://github.com/optiscaler/OptiScaler/releases/tag/' + PIN.tag, license: 'https://github.com/optiscaler/OptiScaler/blob/master/LICENSE' };
const PROXIES = ['dxgi.dll', 'winmm.dll', 'version.dll', 'dbghelp.dll'];
// (lo del paquete que no va al juego: sus instaladores, el «léeme» y lo de Windows 10 -D3D12_Optiscaler, solo para FSR 4 en Windows 10-)
const SKIP = /^(setup_windows\.bat|setup_linux\.sh|!!.*\.txt|d3d12_optiscaler[\\/].*)$/i;
// (lo que OptiScaler crea al jugar: su instalador también lo borra al quitarlo)
const LOGS = ['OptiScaler.log', 'fakenvapi.log', 'dlssg_to_fsr3.log'];
const RATIO = { dlaa: 1.0, q: 1.5, b: 1.7, p: 2.0, up: 3.0 };

let deps = null;   // { dir, log, readJ, writeJ }
const base = () => path.join(deps.dir, 'optiscaler');
const MAN = 'optiscaler.json';
function man() { const m = deps.readJ(MAN, {}) || {}; m.installs = m.installs || {}; return m; }
function saveMan(m) { deps.writeJ(MAN, m); }
const safe = k => String(k).replace(/[^a-z0-9._-]+/gi, '_').slice(0, 90);
const inside = (dir, rel) => { const d = path.resolve(dir), f = path.resolve(dir, rel); return f.toLowerCase().startsWith(d.toLowerCase() + path.sep) ? f : null; };
const log = m => deps && deps.log('[OptiScaler] ' + m);   // (una línea en error.log; los fallos de verdad van con su Error y su traza)
let busy = Promise.resolve();
const one = fn => { const p = busy.then(fn, fn); busy = p.catch(() => {}); return p; };

// ---------- lo que se sabe de un juego ----------
function rec(key) { const r = man().installs[key]; return r && r.state === 'ok' ? r : null; }
function installed(key) { const r = rec(key); try { return !!(r && fs.existsSync(path.join(r.dir, r.proxy))); } catch { return false; } }
function canFg(key) { const r = rec(key); return !!(r && r.fgIn) && installed(key); }
function list() { const m = man(); return Object.keys(m.installs).map(k => ({ key: k, title: m.installs[k].title || k, dir: m.installs[k].dir, at: m.installs[k].at, ok: m.installs[k].state === 'ok' })); }
// Si se puede poner en este juego (ctx: { comp, tech, gpu, dir }): el porqué de cada «no»
function eligible(ctx) {
  const why = [];
  if (!ENABLED) why.push('osoff');
  const c = ctx.comp || {}, t = ctx.tech || {};
  if (c.ac) why.push('ac');                 // (antitrampas: nunca, aunque el usuario diga que no es competitivo)
  else if (c.v) why.push('comp');           // (competitivo u online)
  if (!(t.dlss || t.sl || t.fsr || t.xess)) why.push('noup');   // (sin DLSS, FSR ni XeSS no tiene de dónde sacar la imagen)
  if (!ctx.dir) why.push('nodir');
  return { ok: !why.length, why };
}
// De dónde saca OptiScaler la generación de fotogramas: del escalado del juego (OptiFG); en AMD / Intel, si el juego trae DLSS Frame
// Generation, de ella (OptiScaler hace pasar la gráfica por NVIDIA y la cambia por FSR FG)
function fgInput(ctx) {
  const t = ctx.tech || {}, v = (ctx.gpu || {}).vendor;
  if (t.dlssg && (v === 'amd' || v === 'intel')) return 'dlssg';
  return t.dlss || t.sl || t.fsr || t.xess ? 'upscaler' : null;
}
async function status(g, ctx) {
  const m = man(), r = m.installs[g.key] || null;
  let cached = false;
  try { const s = fs.statSync(path.join(base(), PIN.file)); cached = s.size === PIN.size; } catch {}
  return { enabled: ENABLED, version: VERSION, links: LINKS, cached, eligible: eligible(ctx),
    installed: !!(r && r.state === 'ok'), broken: !!(r && r.state === 'ok' && !installed(g.key)), dir: r ? r.dir : null, proxy: r ? r.proxy : null, fg: !!(r && r.fgIn) };
}

// ---------- el paquete ----------
async function sha256(file) {
  const h = crypto.createHash('sha256');
  await pipeline(fs.createReadStream(file), new Transform({ transform(c, e, cb) { h.update(c); cb(); } }));
  return h.digest('hex');
}
async function ensureArchive(prog) {
  await fsp.mkdir(base(), { recursive: true });
  const file = path.join(base(), PIN.file);
  const m = man();
  try {
    const s = await fsp.stat(file);
    if (s.size === PIN.size) {
      if (m.verified && m.verified.file === PIN.file && m.verified.mt === s.mtimeMs) return { file };
      if (await sha256(file) === PIN.sha256) { m.verified = { file: PIN.file, mt: s.mtimeMs }; saveMan(m); return { file }; }
    }
    await fsp.unlink(file).catch(() => {});
  } catch {}
  // (la primera vez: de GitHub, comprobando el tamaño y el SHA-256 antes de usarlo)
  let r;
  try { r = await fetch(URL_DL, { headers: { 'User-Agent': 'Playnido (Windows game launcher)' }, redirect: 'follow', signal: AbortSignal.timeout(15 * 60e3) }); }
  catch { return { error: 'offline' }; }
  if (!r.ok || !r.body) return { error: 'download', msg: 'HTTP ' + r.status };
  const part = file + '.part', h = crypto.createHash('sha256');
  let got = 0, lastPct = -1;
  try {
    await pipeline(Readable.fromWeb(r.body), new Transform({ transform(c, e, cb) {
      h.update(c); got += c.length;
      if (got > PIN.size) return cb(new Error('más grande de lo esperado'));
      const pct = Math.floor(got * 100 / PIN.size); if (pct !== lastPct) { lastPct = pct; prog({ stage: 'download', pct }); }
      cb(null, c);
    } }), fs.createWriteStream(part));
  } catch (e) { await fsp.unlink(part).catch(() => {}); return { error: 'download', msg: e.message }; }
  const hex = h.digest('hex');
  if (got !== PIN.size || hex !== PIN.sha256) { await fsp.unlink(part).catch(() => {}); log(`descarga distinta de la esperada (${got} bytes, ${hex})`); return { error: 'verify' }; }
  await fsp.rename(part, file);
  const s = await fsp.stat(file);
  m.verified = { file: PIN.file, mt: s.mtimeMs }; saveMan(m);
  return { file };
}
// (el .7z: con el tar de Windows -Windows 11 y los Windows 10 recientes lo abren- o con 7-Zip si está instalado)
function extract(arc, dest) {
  return new Promise(res => {
    try { fs.mkdirSync(dest, { recursive: true }); } catch (e) { return res({ error: 'extract', msg: e.message }); }
    const ok = () => fs.existsSync(path.join(dest, 'OptiScaler.dll')) && fs.existsSync(path.join(dest, 'OptiScaler.ini'));
    const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
    const pf = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.ProgramW6432].filter(Boolean);
    const z7 = pf.map(p => path.join(p, '7-Zip', '7z.exe')).find(p => fs.existsSync(p));
    const viaZ7 = why => {
      if (!z7) return res({ error: 'extract', msg: why });
      execFile(z7, ['x', '-y', '-o' + dest, arc], { windowsHide: true, timeout: 300000 }, e => res(!e && ok() ? { ok: true } : { error: 'extract', msg: (e && e.message) || why }));
    };
    if (!fs.existsSync(tar)) return viaZ7('sin tar.exe');
    execFile(tar, ['-xf', arc, '-C', dest], { windowsHide: true, timeout: 300000 }, e => { if (!e && ok()) res({ ok: true }); else viaZ7(e ? e.message : 'faltan archivos'); });
  });
}
async function listFiles(dir) {
  const out = [];
  const walk = async (d, rel) => {
    for (const e of await fsp.readdir(d, { withFileTypes: true })) {
      const r = rel ? rel + '\\' + e.name : e.name;
      if (e.isDirectory()) await walk(path.join(d, e.name), r); else if (e.isFile()) out.push(r);
    }
  };
  await walk(dir, '');
  return out;
}
const rmrf = p => fsp.rm(p, { recursive: true, force: true }).catch(() => {});

// ---------- OptiScaler.ini: cambia valores sin tocar lo demás (comentarios, orden, saltos de línea) ----------
function iniSet(txt, sets) {
  const eol = /\r\n/.test(txt) ? '\r\n' : '\n';
  const lines = txt.split(/\r?\n/);
  for (const [sec, kv] of Object.entries(sets)) {
    let s = lines.findIndex(l => l.trim().toLowerCase() === '[' + sec.toLowerCase() + ']');
    if (s < 0) { lines.push('', '[' + sec + ']'); s = lines.length - 1; }
    for (const [k, v] of Object.entries(kv)) {
      let i = s + 1, at = -1;
      for (; i < lines.length && !/^\s*\[/.test(lines[i]); i++) if (new RegExp('^\\s*' + k + '\\s*=', 'i').test(lines[i])) { at = i; break; }
      if (at >= 0) lines[at] = k + '=' + v; else lines.splice(s + 1, 0, k + '=' + v);
    }
  }
  return lines.join(eol);
}
// (lo de Playnido al ponerlo: OptiScaler no mira en internet si hay versión nueva -de eso se encarga Playnido- y no tapa el menú de
// Steam: con su generación lo apaga de serie y con él Steam Input, y con el mando por Steam Input el juego se quedaría sin mando)
const INI_BASE = { Hotfix: { CheckForUpdate: 'false', DisableOverlays: 'false' }, FrameGen: { Enabled: 'false' } };
async function writeIni(file, sets) { const txt = await fsp.readFile(file, 'utf8'); await fsp.writeFile(file, iniSet(txt, sets)); }

// ---------- poner ----------
function install(g, ctx) { if (!ENABLED) return Promise.resolve({ error: 'osoff' }); return one(() => installRun(g, ctx || {})); }
async function installRun(g, ctx) {
  const prog = x => { try { ctx.onProgress && ctx.onProgress(x); } catch {} };
  const el = eligible(ctx); if (!el.ok) return { error: el.why[0] };
  const m0 = man(); if (m0.installs[g.key]) return { error: 'already' };
  // dónde: junto al .exe del juego (el que se ha visto con ventana, o el que parece el principal)
  const dir = path.resolve(ctx.dir || '');
  const exe = (ctx.exes || []).find(p => p && path.resolve(p).toLowerCase().startsWith(dir.toLowerCase() + path.sep) && fs.existsSync(p));
  if (!exe) return { error: 'noexe' };
  const target = path.dirname(exe);
  // (otro OptiScaler -o algo parecido- puesto a mano: no se toca)
  for (const n of ['OptiScaler.ini', 'OptiScaler.dll', 'OptiScaler.asi', 'nvngx.dll']) if (fs.existsSync(path.join(target, n))) return { error: 'other', file: n };
  const proxy = PROXIES.find(n => !fs.existsSync(path.join(target, n)));
  if (!proxy) return { error: 'noproxy' };
  // (que se pueda escribir ahí: las carpetas protegidas -WindowsApps, algunas de Xbox- no dejan)
  try { const t = path.join(target, '.playnido-prueba-' + process.pid); await fsp.writeFile(t, ''); await fsp.unlink(t); } catch { return { error: 'perm' }; }
  prog({ stage: 'download', pct: 0 });
  const arc = await ensureArchive(prog); if (arc.error) return arc;
  prog({ stage: 'extract' });
  const tmp = path.join(base(), 'tmp-' + Date.now().toString(36));
  const ex = await extract(arc.file, tmp); if (ex.error) { await rmrf(tmp); log('no se ha podido abrir el paquete: ' + ex.msg); return ex; }
  const m = man();
  const r = { at: Date.now(), title: ctx.title || g.title, dir: target, proxy, ver: VERSION, state: 'installing', files: [], dirs: [], fgIn: fgInput(ctx) };
  try {
    const files = (await listFiles(tmp)).filter(x => !SKIP.test(x));
    if (!files.includes('OptiScaler.dll') || !files.includes('OptiScaler.ini')) return { error: 'badpkg' };
    // (carpetas que no había -Licenses-: para quitarlas luego si se quedan vacías)
    for (const d of new Set(files.filter(x => x.includes('\\')).map(x => x.split('\\')[0]))) if (!fs.existsSync(path.join(target, d))) r.dirs.push(d);
    m.installs[g.key] = r; saveMan(m);   // (apuntado ANTES de copiar: si algo falla a medias, se deshace con esto)
    const bak = path.join(base(), 'bak', safe(g.key));
    prog({ stage: 'copy' });
    for (const rel of files) {
      const destRel = rel === 'OptiScaler.dll' ? proxy : rel;
      const dest = inside(target, destRel); if (!dest) continue;
      const ent = { n: destRel, bak: false, pend: true };
      if (fs.existsSync(dest)) { const b = path.join(bak, destRel); await fsp.mkdir(path.dirname(b), { recursive: true }); await fsp.copyFile(dest, b); ent.bak = true; }
      r.files.push(ent); saveMan(m);
      await fsp.mkdir(path.dirname(dest), { recursive: true });
      await fsp.copyFile(path.join(tmp, rel), dest);
      const s = await fsp.stat(dest); ent.size = s.size; ent.mt = s.mtimeMs; delete ent.pend;
    }
    await writeIni(path.join(target, 'OptiScaler.ini'), INI_BASE);
    r.state = 'ok'; saveMan(m);
    log(`puesto en ${r.title}: ${target} (${proxy})`);
    prog({ stage: 'done' });
    return { ok: true };
  } catch (e) {
    log(`no se ha podido poner en ${r.title}: ${e.message}`);
    await removeRun(g.key).catch(() => {});
    return { error: e.code === 'EPERM' || e.code === 'EACCES' ? 'perm' : e.code === 'EBUSY' ? 'busy' : 'copy', msg: e.message };
  } finally { await rmrf(tmp); }
}
// Antes de abrir el juego (FPS objetivo): el escalado que toca (OptiScaler lo fuerza, sea cual sea el modo elegido en el juego) y su
// generación de fotogramas, encendida o no
async function configure(key, o) {
  const r = rec(key); if (!r) return { error: 'noinst' };
  const ratio = RATIO[o.mode];
  const sets = {
    UpscaleRatio: ratio ? { UpscaleRatioOverrideEnabled: 'true', UpscaleRatioOverrideValue: ratio.toFixed(1) } : { UpscaleRatioOverrideEnabled: 'false', UpscaleRatioOverrideValue: 'auto' },
    FrameGen: o.fg && r.fgIn ? { Enabled: 'true', FGInput: r.fgIn, FGOutput: 'fsrfg' } : { Enabled: 'false', FGInput: 'auto', FGOutput: 'auto' },
  };
  const f = inside(r.dir, 'OptiScaler.ini'); if (!f || !fs.existsSync(f)) return { error: 'noini' };
  await writeIni(f, sets);
  return { ok: true };
}

// ---------- quitar ----------
function remove(g) { return one(() => removeRun(g.key)); }
async function removeRun(key) {
  const m = man(), r = m.installs[key]; if (!r) return { ok: true, none: true };
  const bak = path.join(base(), 'bak', safe(key));
  const left = [], failed = [];
  for (const f of [...r.files].reverse()) {
    if (f.done) continue;
    const dest = inside(r.dir, f.n); if (!dest) { f.done = true; continue; }
    let s = null; try { s = await fsp.stat(dest); } catch {}
    // (lo nuestro: como se dejó -mismo tamaño y fecha-; OptiScaler.ini lo cambia Playnido al abrir el juego; a medias, lo que haya)
    const ours = !!s && (f.pend || f.n === 'OptiScaler.ini' || (s.size === f.size && Math.abs(s.mtimeMs - (f.mt || 0)) < 2000));
    try {
      if (f.bak) {
        const b = path.join(bak, f.n);
        if ((ours || !s) && fs.existsSync(b)) await fsp.copyFile(b, dest);
        else if (s && !ours) left.push(f.n);   // (el juego lo ha cambiado después -una actualización-: se deja el suyo)
      } else if (s) {
        if (ours) await fsp.unlink(dest); else left.push(f.n);
      }
      f.done = true;
    } catch (e) { failed.push(f.n); log(`${r.title}: ${f.n}: ${e.message}`); }
  }
  // (algo en uso -el juego abierto-: se queda apuntado, con sus copias, para volver a intentarlo)
  if (failed.length) { r.state = 'removing'; saveMan(m); return { error: 'busy', files: failed }; }
  for (const n of LOGS) { const p = inside(r.dir, n); if (p) await fsp.unlink(p).catch(() => {}); }
  for (const d of r.dirs || []) { const p = inside(r.dir, d); if (p) { try { if (!(await fsp.readdir(p)).length) await fsp.rmdir(p); } catch {} } }
  await rmrf(bak);
  delete m.installs[key]; saveMan(m);
  log(`quitado de ${r.title}${left.length ? ' (se dejan, cambiados por el juego: ' + left.join(', ') + ')' : ''}`);
  return { ok: true, left };
}

function init(d) {
  deps = d;
  if (!ENABLED) return;
  // (Playnido cerrado a mitad de ponerlo: se deshace; y fuera las carpetas temporales que quedaran)
  setTimeout(async () => {
    try {
      const m = man();
      for (const k of Object.keys(m.installs)) if (m.installs[k].state !== 'ok') await one(() => removeRun(k));
      for (const n of await fsp.readdir(base()).catch(() => [])) if (/^tmp-/.test(n)) await rmrf(path.join(base(), n));
      for (const n of await fsp.readdir(base()).catch(() => [])) if (/\.part$/.test(n)) await fsp.unlink(path.join(base(), n)).catch(() => {});
    } catch (e) { log(e.message); }
  }, 25e3);
}
module.exports = { ENABLED, VERSION, LINKS, init, installed, canFg, list, status, eligible, install, configure, remove, _t: { iniSet, ensureArchive, extract, removeRun, installRun, PIN, man } };
