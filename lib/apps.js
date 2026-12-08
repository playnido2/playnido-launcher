// Apps de la pestaña Apps y del menú rápido: Discord, Spotify, YouTube, Netflix, Prime Video, Disney+, HBO Max, Twitch…
// Todo legal: se abren sus apps oficiales o sus webs oficiales, sin tocar nada de ellas.
//  - Si la app está instalada (la de la Microsoft Store, la de escritorio o una app web que hayas instalado), esa.
//  - Si no, su web en una ventana de Chrome o Edge en modo app, a pantalla completa (llevan la protección de vídeo -DRM- que piden
//    Netflix, Prime Video, Disney+, HBO Max o Spotify; Playnido no la tiene).
//  - YouTube, en Playnido mismo con su versión para teles (youtube.com/tv, hecha para manejarse con mando); Twitch, con el navegador de
//    Playnido (como las tiendas).
// Con el mando: pad.exe hace de ratón y teclado en esas ventanas (Apps.cs) y el botón central abre el menú rápido.
// Las que no se usan se cierran solas (Ajustes → Cerrar apps sin usar): sin estar delante ni sonando 10 minutos.
const { execFile, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const APPS = [
  { id: 'youtube', n: 'YouTube', sub: 'Vídeos, con la versión para teles', c: '#ff0033', g: 'linear-gradient(135deg,#2a0606,#ff0033)', tv: 'https://www.youtube.com/tv' },
  { id: 'spotify', n: 'Spotify', sub: 'Música y pódcasts', c: '#1db954', g: 'linear-gradient(135deg,#06210f,#1db954)', url: 'https://open.spotify.com/', start: /^spotify$/i, proc: 'Spotify' },
  // (el usuario: "Discord haz que sea de navegador también": su web en la ventana de apps, aunque esté la app de escritorio)
  { id: 'discord', n: 'Discord', sub: 'Chat y voz con tus amigos', c: '#5865f2', g: 'linear-gradient(135deg,#141834,#5865f2)', url: 'https://discord.com/app' },
  { id: 'netflix', n: 'Netflix', sub: 'Series y películas', c: '#e50914', g: 'linear-gradient(135deg,#1c0203,#e50914)', url: 'https://www.netflix.com/browse', start: /^netflix$/i },
  { id: 'prime', n: 'Prime Video', sub: 'Amazon', c: '#1a98ff', g: 'linear-gradient(135deg,#04172b,#1a98ff)', url: 'https://www.primevideo.com/', start: /^(amazon )?prime video/i },
  { id: 'disney', n: 'Disney+', sub: 'Disney, Pixar, Marvel, Star Wars', c: '#113ccf', g: 'linear-gradient(135deg,#050c2b,#2f5bff)', url: 'https://www.disneyplus.com/', start: /^disney\+?$/i },
  { id: 'hbomax', n: 'HBO Max', sub: 'Series y películas', c: '#7b2ff7', g: 'linear-gradient(135deg,#0b0630,#5a2be0)', url: 'https://play.hbomax.com/', start: /^(hbo )?max$/i },
  { id: 'twitch', n: 'Twitch', sub: 'Directos', c: '#9146ff', g: 'linear-gradient(135deg,#170b33,#9146ff)', web: 'https://www.twitch.tv/' },
  { id: 'dazn', n: 'DAZN', sub: 'Deporte en directo', c: '#f7ff1a', g: 'linear-gradient(135deg,#111,#3b3d0a)', url: 'https://www.dazn.com/', start: /^dazn$/i },
  { id: 'crunchyroll', n: 'Crunchyroll', sub: 'Anime', c: '#f47521', g: 'linear-gradient(135deg,#2a1204,#f47521)', url: 'https://www.crunchyroll.com/', start: /^crunchyroll$/i },
  { id: 'movistar', n: 'Movistar Plus+', sub: 'Televisión', c: '#00a9e0', g: 'linear-gradient(135deg,#031d2b,#00a9e0)', url: 'https://ver.movistarplus.es/', start: /^movistar ?plus/i },
];

// (el mismo agente que el YouTube para teles de dentro de Playnido, lib/browser.js)
const TV_UA = 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.5) AppleWebKit/537.36 (KHTML, like Gecko) 85.0.4183.93/6.5 TV Safari/537.36';
let deps = null;   // { ww, padSend, audioPids, browser, getWin, bringBack, log, enabled() }
const sleep = ms => new Promise(r => setTimeout(r, ms));
function init(d) { deps = d; }

// ---------- dónde está instalada cada una (menú Inicio de Windows: apps de la Store, de escritorio y apps web) ----------
let startApps = null, startAt = 0;
function loadStart() {
  if (startApps && Date.now() - startAt < 10 * 60e3) return Promise.resolve(startApps);
  return new Promise(r => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | ForEach-Object { $_.Name + [char]9 + $_.AppID }"],
    { windowsHide: true, timeout: 20000, maxBuffer: 4 << 20 }, (e, out) => {
      const l = String(out || '').split(/\r?\n/).map(x => x.split('\t')).filter(x => x.length === 2 && x[1]);
      if (l.length) { startApps = l; startAt = Date.now(); }
      r(startApps || []);
    }));
}
// La mejor entrada del menú Inicio para una app: la de verdad (Store / escritorio) antes que una app web de Chrome o Edge
function startFor(a, list) {
  if (!a.start) return null;
  const hits = list.filter(([n]) => a.start.test(n.trim()));
  if (!hits.length) return null;
  hits.sort((x, y) => /_crx_|MSEdge\._/i.test(x[1]) - /_crx_|MSEdge\._/i.test(y[1]));
  return hits[0][1];
}
function appPath(exe) {
  for (const hive of ['HKCU', 'HKLM']) {
    try {
      const out = require('child_process').execFileSync('reg', ['query', `${hive}\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${exe}`, '/ve'], { windowsHide: true }).toString();
      const m = out.match(/REG_SZ\s+(.+)/); if (m) { const p = m[1].trim().replace(/^"|"$/g, ''); if (fs.existsSync(p)) return p; }
    } catch {}
  }
  return null;
}
let browserExe;
const appBrowser = () => browserExe !== undefined ? browserExe : (browserExe = appPath('chrome.exe') || appPath('msedge.exe') ||
  ['C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'].find(p => fs.existsSync(p)) || null);

// El .exe de una entrada de escritorio del menú Inicio (su AppID es la ruta, a veces con una carpeta conocida delante: {GUID}\…\app.exe)
const KNOWN = { '{6D809377-6AF0-444B-8957-A3773F02200E}': process.env.ProgramW6432 || process.env.ProgramFiles, '{7C5A40EF-A0FB-4BFC-874A-C0F2E0B9FA8E}': process.env['ProgramFiles(x86)'],
  '{F38BF404-1D43-42F2-9305-67DE0B28FC23}': process.env.WINDIR, '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}': process.env.WINDIR && path.join(process.env.WINDIR, 'System32') };
function desktopExe(id) {
  if (!/\.exe$/i.test(id)) return null;
  let p = id;
  const m = p.match(/^(\{[0-9A-F-]+\})\\(.*)$/i);
  if (m) { const base = KNOWN[m[1].toUpperCase()]; if (!base) return null; p = path.join(base, m[2]); }
  p = p.replace(/%([^%]+)%/g, (x, v) => process.env[v] || x);
  return fs.existsSync(p) ? p : null;
}
// Apps de la Store (y apps web instaladas): IApplicationActivationManager, como hace el menú Inicio, sin explorer.exe
function activateApp(aumid) {
  const ps = "$c=@'\nusing System;using System.Runtime.InteropServices;\n[ComImport,Guid(\"2e941141-7f97-4756-ba1d-9decde894a3d\"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]\npublic interface IAAM{[PreserveSig]int ActivateApplication([MarshalAs(UnmanagedType.LPWStr)]string a,[MarshalAs(UnmanagedType.LPWStr)]string b,int o,out uint p);int f1();int f2();}\n[ComImport,Guid(\"45BA127D-10A8-46EA-8AB7-56EA9078943C\")]public class AAM{}\npublic static class Act{public static uint Go(string id){uint p;((IAAM)new AAM()).ActivateApplication(id,null,0,out p);return p;}}\n'@;Add-Type -TypeDefinition $c;[Act]::Go($env:PLAYNIDO_AUMID)";
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, env: { ...process.env, PLAYNIDO_AUMID: aumid } }, err => {
    // (si no se deja, como antes: el shell de Windows)
    if (err) spawn('cmd.exe', ['/d', '/c', 'start', '""', 'shell:AppsFolder\\' + aumid], { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref();
  });
}

async function list() {
  const st = await loadStart();
  return APPS.map(a => ({ id: a.id, n: a.n, sub: a.sub, c: a.c, g: a.g, installed: !!startFor(a, st), how: a.tv ? 'tv' : a.web ? 'web' : startFor(a, st) ? 'app' : 'browser', open: open_.has(a.id) || false }));
}

// ---------- abrir ----------
const open_ = new Map();   // id → { hwnds:Set, at, lastUse, proc }
const isFull = (w, sc) => w.w >= sc.width - 2 && w.h >= sc.height - 2;
async function open(id, adhoc) {
  const a = adhoc || APPS.find(x => x.id === id); if (!a || !deps) return { error: 'App desconocida' };
  const win = deps.getWin();
  // YouTube para teles, siempre dentro de Playnido. (el usuario: "quita lo de que para activar o desactivar el modo se abra en otra
  // pestaña, si estoy viendo un vídeo no quiero que se cierre") con la mejora de imagen, la consola captura la ventana de Playnido (con
  // YouTube dentro): activarla o quitarla solo abre o cierra la consola, el vídeo sigue. Antes iba en una ventana de Chrome aparte
  const tvVfg = false;
  if (a.tv) {
    deps.bringBack(); deps.browser.open(win, a.tv, { tv: true });
    if (deps.webVfg && deps.webVfg.wanted() && deps.webVfg.self) setTimeout(() => { if (deps.browser.isTv()) deps.webVfg.start(deps.webVfg.self(), a.n).catch(() => {}); }, 2500);
    return { ok: true, inside: true };
  }
  if (a.web) { deps.bringBack(); deps.browser.open(win, deps.affiliate ? deps.affiliate(a.web) : a.web); return { ok: true, inside: true }; }
  const { ww, padSend } = deps;
  // Ya abierta: delante
  const rec = open_.get(id);
  if (rec) for (const h of rec.hwnds) { const w = (await ww.list()).find(x => x.hwnd === h); if (w) { await ww.front(h); rec.lastUse = Date.now(); if (rec.vfg && deps.webVfg && deps.webVfg.wanted()) await deps.webVfg.start(h, a.n); return { ok: true }; } }
  const before = new Set((await ww.list()).map(w => w.hwnd));
  const sid = tvVfg ? null : startFor(a, await loadStart());
  const sc0 = require('electron').screen.getPrimaryDisplay().bounds;
  let vfg = false;
  // (con la mejora de imagen: la pantalla de carga de Playnido encima mientras se abre la app y arranca la consola; no se ve la ventana
  // pequeña cargando. La quita main.js cuando la imagen de la consola ya está)
  const willVfg = !sid && !!appBrowser() && (tvVfg || (!a.noVfg && !!(deps.webVfg && deps.webVfg.wanted())));
  if (willVfg && deps.webVfg.cover) deps.webVfg.cover(a.n);
  if (sid) {
    // (el usuario: "al abrir lo de Spotify me pone clase no registrada") con Playnido como interfaz de Windows no hay explorer.exe de
    // escritorio y «explorer.exe shell:AppsFolder\…» falla con «Clase no registrada». Las de escritorio (su ID es la ruta del .exe) se
    // abren directamente; las de la Store, con el activador de apps de Windows (sin pasar por explorer)
    const exe = desktopExe(sid);
    if (exe) spawn(exe, [], { detached: true, stdio: 'ignore', cwd: path.dirname(exe) }).on('error', () => {}).unref();
    else activateApp(sid);
  } else {
    const b = appBrowser();
    if (!b) { require('electron').shell.openExternal(a.url); return { ok: true }; }
    // (el usuario: "que las apps que abran navegador se abran directamente en grande, sin ver cómo primero se abre pequeño") con el
    // navegador ya abierto, Chrome / Edge no hacían caso a --start-fullscreen (la ventana nueva iba al navegador de siempre) y luego se
    // le daba F11: un perfil propio de Playnido para las apps (otro proceso, que sí lo hace) y la ventana ya del tamaño de la pantalla.
    // Las sesiones (Netflix, DAZN…) se quedan guardadas en ese perfil.
    // (YouTube para teles, en un perfil aparte: necesita el agente de una tele, y Chrome solo lo coge al abrir un proceso nuevo)
    const prof = path.join(require('electron').app.getPath('userData'), tvVfg ? 'apps-navegador-tv' : 'apps-navegador');
    // Con la mejora de imagen (VFG y escalado de la consola, main.js webVfgStart): la consola captura la ventana. Para que el vídeo con
    // DRM (Netflix, DAZN…) no salga negro: sin el descifrado por hardware ni las capas de vídeo directas (probado el 08-12 con Widevine:
    // con ellas, negro; sin ellas, la imagen). Sin pantalla completa: la consola pone la ventana a 1920x1080 (su tamaño de captura) y
    // se ve ella encima, escalada (a escala 1: la página como en una tele de 1080p, no como en un móvil con la escala de Windows de una
    // tele 4K; la barra de título que pinta el navegador la recorta la consola); y sin que el navegador deje de pintar la ventana tapada
    vfg = !a.noVfg && !!(deps.webVfg && deps.webVfg.wanted());
    const feats = ['Translate'].concat(vfg ? ['HardwareSecureDecryption', 'HardwareSecureDecryptionExperiment', 'HardwareSecureDecryptionFallback', 'CalculateNativeWinOcclusion'] : []);
    spawn(b, ['--app=' + (tvVfg ? a.tv : a.url), '--user-data-dir=' + prof, ...(tvVfg ? ['--user-agent=' + TV_UA] : []), ...(vfg ? ['--force-device-scale-factor=1', `--window-position=${sc0.x},${sc0.y}`, '--window-size=1920,1112'] : ['--start-fullscreen', `--window-position=${sc0.x},${sc0.y}`, `--window-size=${sc0.width},${sc0.height}`]),
      '--no-first-run', '--no-default-browser-check', '--disable-features=' + feats.join(','), '--autoplay-policy=no-user-gesture-required',
      ...(vfg ? ['--disable-direct-composition-video-overlays', '--disable-direct-composition', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] : [])],
      { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
  }
  const r = { hwnds: new Set(), at: Date.now(), lastUse: Date.now(), proc: a.proc || null, browser: !sid, exe: null, vfg };
  open_.set(id, r);
  // Su ventana: la nueva que salga (hasta 20 s). Se le da el mando (ratón y teclado) y se pone a pantalla completa
  const sc = require('electron').screen.getPrimaryDisplay().bounds;
  for (let t0 = Date.now(); Date.now() - t0 < 20000;) {
    await sleep(500);
    const w = (await ww.list()).find(x => !before.has(x.hwnd) && !x.min && x.w >= 400 && x.h >= 300 && !/\\(Playnido|electron)\.exe$/i.test(x.path));
    if (!w) continue;
    r.hwnds.add(w.hwnd); r.exe = w.path; padSend((tvVfg ? 'apptv +' : 'apphwnd +') + w.hwnd);
    await sleep(700);
    const now = (await ww.list()).find(x => x.hwnd === w.hwnd) || w;
    padSend('fronth ' + w.hwnd); await ww.front(w.hwnd);
    // (con la mejora de imagen, la consola encima de la app; si no se puede -la consola ya abierta-, la app a pantalla completa como siempre)
    if (vfg && await deps.webVfg.start(w.hwnd, a.n)) return { ok: true };
    if (!isFull(now, sc)) { if (r.browser) await ww.key('f11'); else await ww.maximize(w.hwnd); }
    break;
  }
  if (willVfg && deps.webVfg.uncover) deps.webVfg.uncover();   // (sin la consola: la app tal cual)
  return { ok: true };
}

// ---------- cerrar las que no se usan ----------
const IDLE_MS = 10 * 60e3;
const procPids = name => new Promise(r => execFile('tasklist', ['/FI', `IMAGENAME eq ${name}.exe`, '/NH', '/FO', 'CSV'], { windowsHide: true }, (e, out) =>
  r([...String(out || '').matchAll(/"[^"]+","(\d+)"/g)].map(m => +m[1]))));
const lastSeen = {};   // proc → última vez en uso (Spotify y Discord, aunque no los haya abierto Playnido)
async function closeApp(id) {
  const a = APPS.find(x => x.id === id), rec = open_.get(id);
  if (rec) for (const h of rec.hwnds) { await deps.ww.close(h); deps.padSend('apphwnd -' + h); }
  open_.delete(id);
  const proc = a && a.proc;
  if (proc) {
    // (Spotify y Discord se esconden en la bandeja al cerrar la ventana: se cierran de verdad)
    await new Promise(r => execFile('taskkill', ['/IM', proc + '.exe'], { windowsHide: true }, () => r()));
    await sleep(2500);
    if ((await procPids(proc)).length) await new Promise(r => execFile('taskkill', ['/IM', proc + '.exe', '/F', '/T'], { windowsHide: true }, () => r()));
  }
  deps.log && deps.log(`App cerrada: ${a ? a.n : id}`);
}
let idleT = null;
const exeName = p => String(p || '').split(/[\\/]/).pop().replace(/\.exe$/i, '');
async function idleTick() {
  if (!deps || !deps.enabled()) return;
  const { ww } = deps;
  // Jugando (Playnido dormido), sin mirar ventanas (el ayudante de ventanas está apagado para dejar memoria al juego):
  // lo que cuenta es si suena. Con Playnido despierto, también si está delante.
  const quiet = deps.quiet && deps.quiet();
  const [fg, wins, sounding] = await Promise.all([quiet ? null : ww.fg(), quiet ? null : ww.list(), deps.audioPids()]);
  const now = Date.now(), snd = new Set(sounding);
  const soundingExe = async name => name ? (await procPids(name)).some(p => snd.has(p)) : false;
  // las abiertas por Playnido (sus ventanas)
  for (const [id, r] of [...open_]) {
    if (r.proc) continue;   // (Spotify y Discord, abajo)
    if (wins && r.hwnds.size && !wins.some(w => r.hwnds.has(w.hwnd))) { for (const h of r.hwnds) deps.padSend('apphwnd -' + h); open_.delete(id); continue; }
    const front = fg && r.hwnds.has(fg.hwnd);
    // (el sonido de Chrome / Edge / las apps de la Store lo pone otro proceso del mismo programa: se mira por su nombre)
    if (front || await soundingExe(exeName(r.exe))) r.lastUse = now;
    if (now - Math.max(r.at, r.lastUse) > IDLE_MS) await closeApp(id);
  }
  // Spotify y Discord (los abra quien los abra): sin estar delante ni sonando 10 minutos (Discord suena mientras estás en una llamada), fuera
  for (const a of APPS.filter(x => x.proc)) {
    const pids = await procPids(a.proc);
    if (!pids.length) { delete lastSeen[a.proc]; continue; }
    const set = new Set(pids);
    if (!lastSeen[a.proc]) lastSeen[a.proc] = now;
    if ((fg && set.has(fg.pid)) || pids.some(p => snd.has(p))) lastSeen[a.proc] = now;
    if (now - lastSeen[a.proc] > IDLE_MS) { delete lastSeen[a.proc]; await closeApp(a.id); }
  }
}
function startIdle() { if (!idleT) idleT = setInterval(() => idleTick().catch(e => deps && deps.log && deps.log(e)), 30000); }
function stopIdle() { clearInterval(idleT); idleT = null; }

// ---------- para el menú rápido: lo que suena en Spotify (el título de su ventana es «Artista - Canción») y si Discord está abierto ----------
async function quick() {
  const wins = await deps.ww.list();
  const sp = wins.find(w => /\\spotify\.exe$/i.test(w.path) || /SpotifyAB\.SpotifyMusic/i.test(w.path));
  const spotRunning = (await procPids('Spotify')).length > 0;
  const song = sp && !/^spotify( premium| free)?$/i.test(sp.title.trim()) && sp.title.includes(' - ') ? sp.title.trim() : null;
  const dc = open_.has('discord') || (await procPids('Discord')).length > 0;   // (Discord va en la ventana de apps; la de escritorio, si la abres tú, también cuenta)
  return { spotify: { running: spotRunning, song }, discord: { running: dc } };
}
// La app que hay delante (para «Cerrar la app» del menú rápido)
async function frontApp(hwnd, pid) {
  for (const [id, r] of open_) if (r.hwnds.has(String(hwnd))) return id;
  for (const a of APPS.filter(x => x.proc)) if ((await procPids(a.proc)).includes(pid)) return a.id;
  return null;
}
// La app de navegador abierta con la mejora de imagen posible (para «Mejorar la imagen» del menú rápido): la última usada
async function vfgApp() {
  if (!deps || !deps.webVfg || !deps.webVfg.wanted()) return null;
  const wins = await deps.ww.list();
  const l = [...open_].filter(([, r]) => r.vfg && [...r.hwnds].some(h => wins.some(w => w.hwnd === h))).sort((x, y) => y[1].lastUse - x[1].lastUse);
  // (YouTube dentro de Playnido: la ventana de Playnido)
  if (!l.length) return deps.browser.isTv() && deps.webVfg.self ? { id: 'youtube', n: 'YouTube', inside: true, hwnd: deps.webVfg.self() } : null;
  const [id, r] = l[0], a = APPS.find(x => x.id === id);
  return { id, n: a ? a.n : id, hwnd: [...r.hwnds].find(h => wins.some(w => w.hwnd === h)) };
}
// La app de vídeo que hay abierta (para la tarjeta «Imagen» del menú rápido): YouTube dentro de Playnido o la última de navegador
// usada (Spotify y Discord no: no son de vídeo)
async function browserApp() {
  if (!deps) return null;
  if (deps.browser.isTv()) return { id: 'youtube', n: 'YouTube', inside: true, vfg: true, hwnd: deps.webVfg && deps.webVfg.self ? deps.webVfg.self() : null };
  const wins = await deps.ww.list();
  const l = [...open_].filter(([id, r]) => r.browser && id !== 'spotify' && id !== 'discord' && [...r.hwnds].some(h => wins.some(w => w.hwnd === h))).sort((x, y) => y[1].lastUse - x[1].lastUse);
  if (!l.length) return null;
  const [id, r] = l[0], a = APPS.find(x => x.id === id);
  return { id, n: a ? a.n : id, vfg: !!r.vfg, hwnd: [...r.hwnds].find(h => wins.some(w => w.hwnd === h)) };
}
// Activar o quitar la mejora de imagen con la app abierta: se vuelve a abrir como toca (con la mejora va en otra ventana y con otros
// ajustes del navegador). Si ya estaba abierta preparada para ella, solo se le pone
async function reopen(id) {
  const cur = await browserApp();
  if (!cur || cur.id !== id) return open(id);
  if (cur.vfg && cur.hwnd && deps.webVfg.wanted()) { await deps.ww.front(cur.hwnd); deps.padSend('fronth ' + cur.hwnd); return { ok: await deps.webVfg.start(cur.hwnd, cur.n) }; }
  if (cur.inside) deps.browser.close(true); else { await closeApp(id); await sleep(1500); }   // (que el navegador de antes acabe de cerrarse)
  return open(id);
}
// Una web suelta en la ventana de navegador de las apps (Chrome / Edge de verdad): para las tiendas cuya verificación anti-bots no deja
// pasar al navegador de Playnido (el usuario: "en AllYouPlay no deja entrar por lo de la verificación"). Con el mando como ratón
function openWeb(url, n) {
  let host = 'web'; try { host = new URL(url).hostname; } catch {}
  open_.delete('web:' + host);   // (cada vez, con la ficha nueva)
  return open('web:' + host, { id: 'web:' + host, n: n || host, url, noVfg: true });
}
// Las apps abiertas desde Playnido con su ventana (para «Pantallas» del menú rápido: moverlas a otro monitor)
async function openWins() {
  if (!deps) return [];
  const wins = await deps.ww.list().catch(() => []);
  const out = [];
  for (const [id, r] of open_) { const h = [...r.hwnds].find(x => wins.some(w => w.hwnd === x && !w.min)); if (h) { const x = APPS.find(y => y.id === id); out.push({ id, n: x ? x.n : id, hwnd: h }); } }
  return out;
}
module.exports = { openWins, openWeb, browserApp, reopen, vfgApp, init, list, open, closeApp, startIdle, stopIdle, quick, frontApp, names: () => APPS.filter(a => a.proc).map(a => a.proc).join(','), info: id => APPS.find(a => a.id === id) };
