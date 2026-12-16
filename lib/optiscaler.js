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
// (11-12-2026, el usuario: «para llegar a más de 60 fps usa siempre frame gen ... si no tienen de por sí actívalo con optiscaler») FPS
// objetivo lo pone SOLO en el juego que no trae generación de fotogramas que valga en esa gráfica (auto: true), sin antitrampas ni online,
// y lo quita cuando ya no hace falta (FPS objetivo apagado, objetivo de 60 o menos…). El paquete se descarga y se abre una vez, de fondo
// (prefetch), y se guarda abierto (pkg-<versión>): ponerlo antes de abrir el juego es solo copiar.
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
// (puesto por FPS objetivo -no por el usuario desde la ficha-: se quita solo cuando ya no hace falta)
function isAuto(key) { const r = rec(key); return !!(r && r.auto); }
// (los archivos que ha añadido Playnido -no los que ya tenía el juego-, en minúsculas: lo que el juego trae se mira sin ellos)
function ownFiles(key) { const r = man().installs[key]; if (!r) return new Set(); return new Set((r.files || []).filter(f => !f.bak).map(f => path.join(r.dir, f.n).toLowerCase())); }
function list() { const m = man(); return Object.keys(m.installs).map(k => ({ key: k, title: m.installs[k].title || k, dir: m.installs[k].dir, at: m.installs[k].at, ok: m.installs[k].state === 'ok', auto: !!m.installs[k].auto })); }
// (14-12-2026, el usuario) La lista segura: juegos de un solo jugador, sin antitrampas y sin Denuvo ni otro anti-tamper conocido, en los que
// OptiScaler -cambia archivos de la carpeta del juego- no se arriesga a un baneo ni choca con la licencia. En los demás, Playnido avisa antes
// de ponerlo (Aceptar / Cancelar, se recuerda por juego: fpsobjetivo, osRisk). Los competitivos u online, nunca (eligible)
const SAFE_APPS = new Set([
  1091500,   // Cyberpunk 2077
  292030,    // The Witcher 3: Wild Hunt
  1716740,   // Starfield
  870780,    // Control
  1903340,   // Clair Obscur: Expedition 33
  1771300,   // Kingdom Come: Deliverance II
  1643320,   // S.T.A.L.K.E.R. 2: Heart of Chornobyl
  1817070,   // Marvel's Spider-Man Remastered
  1895880,   // Ratchet & Clank: Rift Apart
  1182900,   // A Plague Tale: Requiem
  2461850,   // Senua's Saga: Hellblade II
]);
const safeN = t => String(t || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const SAFE_TITLES = new Set(['cyberpunk 2077', 'the witcher 3 wild hunt', 'starfield', 'control', 'control ultimate edition', 'clair obscur expedition 33',
  'kingdom come deliverance ii', 'kingdom come deliverance 2', 's t a l k e r 2 heart of chornobyl', 'stalker 2 heart of chornobyl',
  'marvel s spider man remastered', 'ratchet clank rift apart', 'a plague tale requiem', 'senua s saga hellblade ii']);
// ¿Está en la lista segura? (g: { key: 'steam:<id>' | …, title })
function osSafe(g) {
  if (!g) return false;
  const m = /^steam:(\d+)$/.exec(String(g.key || ''));
  return (!!m && SAFE_APPS.has(+m[1])) || SAFE_TITLES.has(safeN(g.title));
}
// Si se puede poner en este juego (ctx: { comp, tech, gpu, dir }): el porqué de cada «no»
function eligible(ctx) {
  const why = [];
  if (!ENABLED) why.push('osoff');
  const c = ctx.comp || {}, t = ctx.tech || {};
  if (c.ac) why.push('ac');                 // (antitrampas: nunca, aunque el usuario diga que no es competitivo)
  else if (c.v) why.push('comp');           // (competitivo u online)
  if (!(t.dlss || t.sl || t.fsr || t.xess)) why.push('noup');   // (sin DLSS, FSR ni XeSS no tiene de dónde sacar la imagen)
  // (11-12-2026, el usuario: «no entiendo por qué no usas OptiScaler en los juegos que no son DirectX 12, sí que se puede; lo de no darlo
  // era para los competitivos») se ofrece en DirectX 11, 12 y Vulkan: fuera de DirectX 12, para el escalado (su generación de fotogramas solo
  // va en DirectX 12: eso lo decide FPS objetivo -lib/fpsobjetivo.js, plan-)
  if (!ctx.dir) why.push('nodir');
  // (los de la Microsoft Store antiguos, en WindowsApps: Windows no deja escribir en su carpeta)
  else if (/\\windowsapps\\/i.test(String(ctx.dir) + '\\')) why.push('store');
  return { ok: !why.length, why };
}
// De dónde saca OptiScaler la generación de fotogramas: siempre del escalado del juego (OptiFG, «upscaler»). (11-12-2026, el usuario: «en
// Expedition 33 habías puesto uno que no es OptiFG, entonces no funcionaba») antes, en AMD / Intel, si el juego traía DLSS Frame Generation
// se sacaba de ella («dlssg») y en Intel de la FSR FG del juego («fsrfg»): las dos solo funcionan con la generación del juego encendida en
// su menú, y Playnido no la enciende. OptiFG solo necesita que el juego use su escalado
function fgInput(ctx) {
  const t = ctx.tech || {};
  return t.dlss || t.sl || t.fsr || t.xess ? 'upscaler' : null;
}
async function status(g, ctx) {
  const m = man(), r = m.installs[g.key] || null;
  let cached = false;
  try { const s = fs.statSync(path.join(base(), PIN.file)); cached = s.size === PIN.size; } catch {}
  return { enabled: ENABLED, version: VERSION, links: LINKS, cached: cached || pkgOk(), ready: pkgOk(), pre: preState(), eligible: eligible(ctx),
    installed: !!(r && r.state === 'ok'), broken: !!(r && r.state === 'ok' && !installed(g.key)), dir: r ? r.dir : null, proxy: r ? r.proxy : null, fg: !!(r && r.fgIn), auto: !!(r && r.auto) };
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
// ---------- el paquete ya abierto (pkg-<versión>): abrir el .7z tarda; copiarlo al juego, unos segundos ----------
const pkgDir = () => path.join(base(), 'pkg-' + VERSION);
function pkgOk() { try { const d = pkgDir(); return fs.existsSync(path.join(d, 'OptiScaler.dll')) && fs.existsSync(path.join(d, 'OptiScaler.ini')) && fs.existsSync(path.join(d, '.playnido-ok')); } catch { return false; } }
// (descargado -comprobado con su SHA-256- y abierto, una vez; lo abierto va a una carpeta aparte y se cambia de nombre al final: a medias
// no cuenta)
async function ensurePkg(prog) {
  if (pkgOk()) return { dir: pkgDir() };
  const arc = await ensureArchive(prog || (() => {})); if (arc.error) return arc;
  if (prog) prog({ stage: 'extract' });
  const tmp = path.join(base(), 'tmp-' + Date.now().toString(36));
  const ex = await extract(arc.file, tmp); if (ex.error) { await rmrf(tmp); log('no se ha podido abrir el paquete: ' + ex.msg); return ex; }
  try {
    await fsp.writeFile(path.join(tmp, '.playnido-ok'), PIN.sha256);
    await rmrf(pkgDir());
    await fsp.rename(tmp, pkgDir());
  } catch (e) { await rmrf(tmp); return { error: 'extract', msg: e.message }; }
  return { dir: pkgDir() };
}
// Descargarlo y abrirlo de fondo (FPS objetivo, para el próximo juego que lo necesite). pre: cómo va (stage, pct, error)
let preP = null, pre = null;
function prefetch() {
  if (!ENABLED) return Promise.resolve({ error: 'osoff' });
  if (pkgOk()) return Promise.resolve({ ok: true });
  if (preP) return preP;
  pre = { stage: 'download', pct: 0, at: Date.now() };
  preP = one(() => ensurePkg(x => { pre = Object.assign({ at: pre.at }, x); }))
    .then(r => { if (r && r.error) { pre = { error: r.error, at: Date.now() }; log('no se ha podido preparar (' + r.error + (r.msg ? ': ' + r.msg : '') + '): se vuelve a probar más tarde'); } else { pre = null; log('preparado ' + VERSION + ' (descargado y abierto)'); } return r; })
    .catch(e => { pre = { error: 'download', at: Date.now() }; return { error: 'download', msg: e.message }; })
    .finally(() => { preP = null; });
  return preP;
}
const preState = () => preP ? Object.assign({ busy: true }, pre) : pre && pre.error ? { error: pre.error, at: pre.at } : null;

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
const INI_BASE = { Hotfix: { CheckForUpdate: 'false', DisableOverlays: 'false' }, FrameGen: { Enabled: 'false' }, Menu: { DisableSplash: 'true' } };   // (sin su aviso «press Insert» al abrir el juego)
async function writeIni(file, sets) { const txt = await fsp.readFile(file, 'utf8'); await fsp.writeFile(file, iniSet(txt, sets)); }
// (el usuario: «antes de modificar cualquier .ini … deja una copia .bak») la primera vez que Playnido cambia un .ini de OptiScaler en un juego
// (OptiScaler.ini, fakenvapi.ini), una copia tal cual venía, al lado: <archivo>.bak. Una sola vez: si ya hay una -de antes o del usuario-, no
// se toca. Las hechas por Playnido se apuntan (r.baks) y se van con OptiScaler al quitarlo
async function bakOnce(r, n) {
  const f = inside(r.dir, n), b = inside(r.dir, n + '.bak');
  if (!f || !b || fs.existsSync(b) || !fs.existsSync(f)) return false;
  await fsp.copyFile(f, b);
  r.baks = [...new Set([...(r.baks || []), n + '.bak'])];
  return true;
}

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
  if (!pkgOk()) prog({ stage: 'download', pct: 0 });
  const pk = await ensurePkg(prog); if (pk.error) return pk;
  const tmp = pk.dir;   // (el paquete abierto: se copia de ahí y se queda para la próxima vez)
  const m = man();
  const r = { at: Date.now(), title: ctx.title || g.title, dir: target, proxy, ver: VERSION, state: 'installing', files: [], dirs: [], fgIn: fgInput(ctx), auto: !!ctx.auto };
  try {
    // (el .dll de OptiScaler -el que carga el juego- el último, y su .ini ya preparado antes: si el juego se abre mientras se copia -FPS
    // objetivo lo pone justo antes de abrirlo-, o lo encuentra todo o no lo carga; nunca a medias)
    const files = (await listFiles(tmp)).filter(x => !SKIP.test(x)).sort((a, b) => (a === 'OptiScaler.dll') - (b === 'OptiScaler.dll'));
    if (!files.includes('OptiScaler.dll') || !files.includes('OptiScaler.ini')) return { error: 'badpkg' };
    // (carpetas que no había -Licenses-: para quitarlas luego si se quedan vacías)
    for (const d of new Set(files.filter(x => x.includes('\\')).map(x => x.split('\\')[0]))) if (!fs.existsSync(path.join(target, d))) r.dirs.push(d);
    m.installs[g.key] = r; saveMan(m);   // (apuntado ANTES de copiar: si algo falla a medias, se deshace con esto)
    const bak = path.join(base(), 'bak', safe(g.key));
    prog({ stage: 'copy' });
    for (const rel of files) {
      const destRel = rel === 'OptiScaler.dll' ? proxy : rel;
      const dest = inside(target, destRel); if (!dest) continue;
      if (rel === 'OptiScaler.dll') { await bakOnce(r, 'OptiScaler.ini'); await writeIni(path.join(target, 'OptiScaler.ini'), ctx.conf ? Object.assign({}, INI_BASE, confSets(r, ctx.conf)) : INI_BASE); }
      const ent = { n: destRel, bak: false, pend: true };
      if (fs.existsSync(dest)) { const b = path.join(bak, destRel); await fsp.mkdir(path.dirname(b), { recursive: true }); await fsp.copyFile(dest, b); ent.bak = true; }
      r.files.push(ent); saveMan(m);
      await fsp.mkdir(path.dirname(dest), { recursive: true });
      await fsp.copyFile(path.join(tmp, rel), dest);
      const s = await fsp.stat(dest); ent.size = s.size; ent.mt = s.mtimeMs; delete ent.pend;
    }
    r.state = 'ok'; saveMan(m);
    log(`puesto en ${r.title}${r.auto ? ' (por FPS objetivo)' : ''}: ${target} (${proxy}), generación desde ${r.fgIn || '-'}`);
    prog({ stage: 'done' });
    return { ok: true };
  } catch (e) {
    log(`no se ha podido poner en ${r.title}: ${e.message}`);
    await removeRun(g.key).catch(() => {});
    return { error: e.code === 'EPERM' || e.code === 'EACCES' ? 'perm' : e.code === 'EBUSY' ? 'busy' : 'copy', msg: e.message };
  }
}
// El escalado que pone OptiScaler en cada gráfica (claves y valores del OptiScaler.ini de la v0.9.5, [Upscalers]). Sin decirlo, en Direct3D
// 12 pone XeSS en todas (también en NVIDIA, en lugar de su DLSS): NVIDIA RTX, DLSS; AMD, FSR 3.1 / 4 (fsr31, y en Direct3D 11 por
// Direct3D 12); Intel, XeSS (en Direct3D 11 nativo solo en Arc); lo demás, FSR
function upscalersFor(o) {
  const v = o.vendor, rtx = v === 'nvidia' && /^rtx/.test(o.fam || '');
  if (rtx) return { Dx11Upscaler: 'dlss', Dx12Upscaler: 'dlss', VulkanUpscaler: 'dlss' };
  if (v === 'amd') return { Dx11Upscaler: 'fsr31_12', Dx12Upscaler: 'fsr31', VulkanUpscaler: 'fsr31' };
  if (v === 'intel' && o.expedition) return { Dx11Upscaler: 'fsr31_12', Dx12Upscaler: 'fsr31', VulkanUpscaler: 'fsr31' };
  if (v === 'intel') return { Dx11Upscaler: o.fam === 'arc' ? 'xess' : 'xess_12', Dx12Upscaler: 'xess', VulkanUpscaler: 'xess' };
  return { Dx11Upscaler: 'fsr22', Dx12Upscaler: 'fsr31', VulkanUpscaler: 'fsr31' };
}
// La generación de OptiScaler: de dónde la saca (FGInput: el escalado del juego, o la generación DLSS FG / FSR FG del juego) y cuál sale
// (FGOutput: XeFG en Intel, FSR FG en las demás). [FrameGen] y [OptiFG] del OptiScaler.ini de la v0.9.5
const fgOutFor = o => o.vendor === 'intel' ? 'xefg' : 'fsrfg';
// La nitidez de las texturas con el escalado forzado ([Mipmap] MipmapBiasOverride del OptiScaler.ini de la v0.9.5: de -15 a 15; sin más,
// solo cambia el de las texturas que el juego ya afinaba -bias negativo-): el juego pone el de su modo elegido en el menú, no el de la
// proporción que fuerza OptiScaler. El que toca a la resolución de verdad: log2(resolución interna / la de salida) -lo que recomienda Intel
// para XeSS; DLSS y FSR le restan 1 más: más nitidez, pero más parpadeo en lo fino-. Con 1,5 (Calidad) -0,58; con 2 (Rendimiento) -1
const mipOf = ratio => ratio > 0 ? (Math.round(-Math.log2(ratio) * 100) / 100 + 0).toFixed(2) : 'auto';
// La latencia con lo de OptiScaler (su generación y su límite de FPS, que va con Reflex): en AMD e Intel, fakenvapi -viene en el paquete-
// hace de Reflex con Anti-Lag 2 (AMD) o XeLL (Intel) y, si no, LatencyFlex. OptiScaler lo carga ([NvApi] OverrideNvapiDll) y su
// fakenvapi.ini (force_reflex: 0 lo del juego, 1 apagado, 2 encendido) lo enciende aunque el juego lo tenga apagado en su menú: el juego
// tiene que traer Reflex. En NVIDIA, el Reflex de verdad del propio juego: no se fuerza nada. o.lat: lo pide FPS objetivo (nunca en
// competitivos: ahí no hay OptiScaler)
const latOn = o => !!(o && o.lat) && (o.vendor === 'amd' || o.vendor === 'intel');
// Antes de abrir el juego (FPS objetivo): el escalado que toca (OptiScaler lo fuerza, sea cual sea el modo elegido en el juego: su
// proporción -ScaleFactor, [UpscaleRatio]- es la de cada paso del plan, y learn la sube o la baja un paso según lo medido), la nitidez de
// las texturas para esa proporción, su generación de fotogramas, su límite de FPS ([Framerate] FramerateLimit, con Reflex; 0 / auto, sin
// límite) y la latencia. o: { mode, fg, vendor, fam, tech, lim, lat }
// (lo que va en el OptiScaler.ini; r: lo apuntado de ese juego)
function confSets(r, o) {
  const ratio = RATIO[o.mode];
  // (lo que hay en el juego ahora -puede haber cambiado desde que se puso, o la gráfica-; si no se sabe, lo de entonces)
  const fgIn = o.tech ? fgInput({ tech: o.tech, gpu: { vendor: o.vendor } }) : r.fgIn;
  const fgOn = !!(o.fg && fgIn);
  return {
    Upscalers: upscalersFor(o),
    UpscaleRatio: ratio ? { UpscaleRatioOverrideEnabled: 'true', UpscaleRatioOverrideValue: ratio.toFixed(1) } : { UpscaleRatioOverrideEnabled: 'false', UpscaleRatioOverrideValue: 'auto' },
    Mipmap: { MipmapBiasOverride: ratio ? mipOf(ratio) : 'auto' },
    FrameGen: fgOn ? { Enabled: 'true', FGInput: fgIn, FGOutput: fgOutFor(o) } : { Enabled: 'false', FGInput: 'auto', FGOutput: 'auto' },
    // (con la generación sacada del escalado, sin HUDFix el menú y los textos del juego se deforman: lo dice su OptiScaler.ini)
    OptiFG: { HUDFix: fgOn && fgIn === 'upscaler' ? 'true' : 'auto' },
    Framerate: { FramerateLimit: o.lim > 0 && o.lim <= 1000 ? (+o.lim).toFixed(1) : 'auto' },
    NvApi: { OverrideNvapiDll: latOn(o) ? 'true' : 'auto' },
    // (13-12-2026, el usuario: «quita la notificación que sale de OptiScaler al abrir un juego, que sale press Insert y eso») sin su aviso
    // al arrancar ([Menu] DisableSplash de la v0.9.5); su menú sigue con Insert
    Menu: { DisableSplash: 'true' },
  };
}
async function configure(key, o) {
  const m = man(), r = m.installs[key]; if (!r || r.state !== 'ok') return { error: 'noinst' };
  const sets = confSets(r, o);
  const f = inside(r.dir, 'OptiScaler.ini'); if (!f || !fs.existsSync(f)) return { error: 'noini' };
  let nb = await bakOnce(r, 'OptiScaler.ini');
  await writeIni(f, sets);
  // (fakenvapi.ini, si está -el paquete lo trae-: Reflex encendido para la latencia y el límite de OptiScaler; si no, lo del juego)
  const lat = latOn(o), fk = inside(r.dir, 'fakenvapi.ini');
  let latOk = false;
  if (fk && fs.existsSync(fk)) { nb = (await bakOnce(r, 'fakenvapi.ini')) || nb; await writeIni(fk, { fakenvapi: { force_reflex: lat ? '2' : '0' } }); latOk = lat; }
  if (nb) saveMan(m);
  const fe = sets.FrameGen.Enabled === 'true', mip = sets.Mipmap.MipmapBiasOverride;
  return { ok: true, fg: fe ? { in: sets.FrameGen.FGInput, out: sets.FrameGen.FGOutput } : null, up: sets.Upscalers.Dx12Upscaler, ratio: RATIO[o.mode] || null,
    mip: mip === 'auto' ? null : +mip, lim: sets.Framerate.FramerateLimit === 'auto' ? 0 : Math.round(+sets.Framerate.FramerateLimit), lat: latOk ? (o.vendor === 'amd' ? 'al2' : 'xell') : null };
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
    // (lo nuestro: como se dejó -mismo tamaño y fecha-; OptiScaler.ini y fakenvapi.ini los cambia Playnido al abrir el juego; a medias, lo
    // que haya)
    const ours = !!s && (f.pend || f.n === 'OptiScaler.ini' || f.n === 'fakenvapi.ini' || (s.size === f.size && Math.abs(s.mtimeMs - (f.mt || 0)) < 2000));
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
  // (las copias .bak de sus .ini que hizo Playnido: son de OptiScaler, se van con él)
  for (const n of r.baks || []) { const p = inside(r.dir, n); if (p) await fsp.unlink(p).catch(() => {}); }
  for (const d of r.dirs || []) { const p = inside(r.dir, d); if (p) { try { if (!(await fsp.readdir(p)).length) await fsp.rmdir(p); } catch {} } }
  await rmrf(bak);
  delete m.installs[key]; saveMan(m);
  log(`quitado de ${r.title}${left.length ? ' (se dejan, cambiados por el juego: ' + left.join(', ') + ')' : ''}`);
  return { ok: true, left };
}

// ---------- OptiScaler que no ha puesto Playnido (a mano o con un mod: el usuario, 12-12-2026: «añade botón de quitar OptiScaler para
// borrarlo de los archivos») ----------
// Cómo se reconoce, en cada carpeta: con su OptiScaler.ini al lado; o (12-12-2026) con su .dll / .asi con su nombre (OptiScaler.dll;
// OptiScaler.asi, como plugin de un cargador ASI, en plugins\ o scripts\), con el nvngx.ini de las versiones de antes de la 0.6 y una DLL
// suya, o con una DLL con los nombres con los que se pone que por dentro es OptiScaler de verdad (su nombre y las claves de su .ini: que
// solo lo nombre no basta, ReShade y otros lo mencionan). Entonces es suyo: ese .ini, sus registros, sus instaladores, D3D12_Optiscaler y
// los .dll con los nombres con los que se pone (dxgi, winmm, version, dbghelp…, nvngx) que por dentro son OptiScaler (llevan su nombre); y
// fakenvapi (nvapi64.dll + fakenvapi.ini; en la 0.9, fakenvapi.dll). Las DLL de AMD, Intel y Microsoft (FSR, XeSS…) se dejan: pueden ser
// del juego. No se borra: se mueve a los datos de Playnido (optiscaler\quitado\<juego>), por si hiciera falta
// (12-12-2026, el usuario: «Lo de quitar OptiScaler no aparece en el menú de FPS objetivo en los juegos que ya había instalado OptiScaler»)
// antes solo se miraba en las carpetas dadas -la del juego y las de sus .exe ya vistos- y solo con OptiScaler.ini: en Unreal va en
// <Proyecto>\Binaries\Win64, que no se miraba si su .exe aún no se había visto, y como .asi va en plugins\. Ahora, con root -la carpeta
// del juego-, se busca también por toda ella (lookDirs)
const OS_MARK = Buffer.from('OptiScaler', 'latin1'), NV_MARK = Buffer.from('fakenvapi', 'latin1');
const OS_STRONG = ['Dx12Upscaler', 'UpscaleRatioOverride', 'OptiScaler.ini'].flatMap(s => [Buffer.from(s, 'latin1'), Buffer.from(s, 'utf16le')]);
const OS_DLLS = [...PROXIES, 'OptiScaler.dll', 'OptiScaler.asi', 'd3d12.dll', 'dinput8.dll', 'wininet.dll', 'winhttp.dll', 'nvngx.dll'];
const OS_OTHER = ['OptiScaler.ini', 'OptiScaler.ini.bak', 'fakenvapi.ini.bak', 'nvngx.ini', ...LOGS, 'setup_windows.bat', 'setup_linux.sh', 'remove_optiscaler.bat'];
// (lo que dice un archivo por dentro: os, lleva el nombre de OptiScaler; strong, además las claves de su .ini -es OptiScaler-; nv, fakenvapi)
async function marks(file) {
  try {
    const s = await fsp.stat(file); if (!s.isFile() || s.size > 300e6) return {};
    const b = await fsp.readFile(file), os = b.indexOf(OS_MARK) >= 0;
    return { os, strong: os && OS_STRONG.some(m => b.indexOf(m) >= 0), nv: b.indexOf(NV_MARK) >= 0 };
  } catch { return {}; }
}
// (las carpetas de la del juego con algo por lo que mirarlas -su .ini, una DLL con los nombres con los que se pone-: por niveles, primero
// lo de arriba, y sin pasarse: 6 niveles, 1500 carpetas, 40000 entradas. La raíz de un disco, nunca: no es la carpeta de un juego)
const OS_LOOK = new Set([...OS_DLLS, 'OptiScaler.ini', 'nvngx.ini'].map(n => n.toLowerCase()));
const LOOK_SKIP = /^(\..*|__.*|_commonredist|commonredist|redist|redistributables?|directx|vcredist|prereq.*|movies|videos?|cinematics|localization|shadercache|saved|logs?|crashreportclient|streamingassets|soundbanks?|audio|music|sound|wwise|fmod|licenses|d3d12_optiscaler)$/i;
const LOOK_MAX = { depth: 6, dirs: 1500, ents: 40000, out: 60 };
async function lookDirs(root) {
  const r0 = path.resolve(String(root)), out = [];
  if (path.parse(r0).root.toLowerCase() === r0.toLowerCase()) return out;
  let level = [r0], dirs = 0, ents = 0;
  for (let depth = 0; depth <= LOOK_MAX.depth && level.length; depth++) {
    const next = [];
    for (const d of level) {
      if (++dirs > LOOK_MAX.dirs || ents > LOOK_MAX.ents || out.length >= LOOK_MAX.out) return out;
      let es; try { es = await fsp.readdir(d, { withFileTypes: true }); } catch { continue; }
      ents += es.length;
      if (es.some(e => !e.isDirectory() && OS_LOOK.has(e.name.toLowerCase()))) out.push(d);
      for (const e of es) if (e.isDirectory() && !LOOK_SKIP.test(e.name)) next.push(path.join(d, e.name));
    }
    level = next;
  }
  return out;
}
// (lo de OptiScaler en una carpeta, o null si no lo hay)
async function osIn(dir) {
  let names; try { names = await fsp.readdir(dir); } catch { return null; }
  const low = new Map(names.map(n => [n.toLowerCase(), n]));
  const named = ['optiscaler.dll', 'optiscaler.asi'].filter(n => low.has(n)).map(n => low.get(n)), dll = [];
  for (const n of OS_DLLS) { const real = low.get(n.toLowerCase()); if (real && !named.includes(real)) dll.push([real, await marks(path.join(dir, real))]); }
  if (!(low.has('optiscaler.ini') || named.length || (low.has('nvngx.ini') && dll.some(x => x[1].os)) || dll.some(x => x[1].strong))) return null;
  const files = [...named], sub = [];
  for (const n of OS_OTHER) if (low.has(n.toLowerCase())) files.push(low.get(n.toLowerCase()));
  for (const n of names) if (/^!!.*\.txt$/i.test(n)) files.push(n);
  // (si alguna DLL es OptiScaler de verdad, solo las que lo son: un ReShade que solo lo nombra, junto a él, se queda; si no, las que
  // llevan su nombre)
  const strong = dll.some(x => x[1].strong);
  for (const [real, m] of dll) if (strong ? m.strong : m.os) files.push(real);
  const nv = low.get('nvapi64.dll'), fk = low.get('fakenvapi.dll'), fi = low.get('fakenvapi.ini');
  if (nv && fi && (await marks(path.join(dir, nv))).nv) files.push(nv, fi);
  if (fk && (await marks(path.join(dir, fk))).nv) files.push(fk, ...(fi ? [fi] : []), ...(low.has('fakenvapi.log') ? [low.get('fakenvapi.log')] : []));
  if (low.has('d3d12_optiscaler')) sub.push(low.get('d3d12_optiscaler'));
  return { dir, files: [...new Set(files)], dirs: sub };
}
async function foreign(key, dirs, root) {
  const r = man().installs[key], ownDir = r && r.dir ? path.resolve(r.dir).toLowerCase() : null, seen = new Set(), out = [];
  const all = [...(dirs || []), ...(root ? await lookDirs(root).catch(() => []) : [])];
  for (const d0 of all) {
    if (!d0) continue;
    const dir = path.resolve(String(d0)), dl = dir.toLowerCase();
    if (seen.has(dl) || dl === ownDir) continue;   // (lo puesto por Playnido se quita con remove)
    seen.add(dl);
    const it = await osIn(dir); if (it) out.push(it);
  }
  return out;
}
async function moveOut(src, dest) {
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  try { await fsp.rename(src, dest); }
  catch (e) {
    if (e.code !== 'EXDEV') throw e;   // (otro disco: se copia y se borra)
    await fsp.cp(src, dest, { recursive: true, force: true });
    await fsp.rm(src, { recursive: true, force: true });
  }
}
function wipeForeign(key, list) { return one(() => wipeRun(key, list)); }
async function wipeRun(key, list) {
  const root = path.join(base(), 'quitado', safe(key));
  await rmrf(root);   // (la copia de la vez anterior en este juego)
  const left = [];
  let moved = 0;
  for (const [i, it] of (list || []).entries()) {
    for (const n of [...it.files, ...it.dirs]) {
      const src = inside(it.dir, n); if (!src) continue;
      try { await moveOut(src, path.join(root, String(i), n)); moved++; }
      catch (e) { left.push(n); log(`no se ha podido quitar ${n} (${key}): ${e.code || e.message}`); }
    }
  }
  if (moved) log(`OptiScaler puesto a mano en ${key}: ${moved} archivos fuera (copia en los datos de Playnido: optiscaler\\quitado\\${safe(key)})${left.length ? '; se quedan: ' + left.join(', ') : ''}`);
  return left.length ? { error: 'busy', moved, left } : { ok: true, moved, bak: root };
}
function init(d) {
  deps = d;
  if (!ENABLED) return;
  // (Playnido cerrado a mitad de ponerlo: se deshace; y fuera las carpetas temporales que quedaran)
  setTimeout(async () => {
    try {
      const m = man();
      for (const k of Object.keys(m.installs)) if (m.installs[k].state !== 'ok') await one(() => removeRun(k));
      for (const n of await fsp.readdir(base()).catch(() => [])) if (/^tmp-/.test(n) && !preP) await rmrf(path.join(base(), n));
      for (const n of await fsp.readdir(base()).catch(() => [])) if (/\.part$/.test(n) && !preP) await fsp.unlink(path.join(base(), n)).catch(() => {});
      // (el paquete abierto de otra versión: ya no vale)
      for (const n of await fsp.readdir(base()).catch(() => [])) if (/^pkg-/.test(n) && n !== 'pkg-' + VERSION) await rmrf(path.join(base(), n));
    } catch (e) { log(e.message); }
  }, 25e3);
}
// (ready: el paquete está abierto y ponerlo es solo copiar; prefetch: prepararlo de fondo; isAuto: puesto por FPS objetivo)
module.exports = { ENABLED, VERSION, LINKS, init, safe: osSafe, installed, canFg, isAuto, ownFiles, list, status, eligible, fgInput, install, configure, remove, foreign, wipeForeign, ready: pkgOk, prefetch, preState,
  _t: { iniSet, ensureArchive, ensurePkg, extract, removeRun, installRun, upscalersFor, confSets, mipOf, latOn, PIN, man } };
