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

// (revisión legal del 10-12; el usuario: «¿no hay alguna forma de mejorar la imagen pero sin lo de la protección por hardware?») para que
// la consola capturase Netflix y compañía con la imagen mejorada, su navegador se abría sin el descifrado por hardware del vídeo: eso es
// desactivar una protección del contenido, que sus condiciones prohíben («circumvent … deactivate … any of the content protections»). En
// true: las apps con DRM (drm: true, y los accesos directos a esas webs) se abren como en cualquier PC, con su protección intacta y sin
// capturarlas, y el navegador de las apps ya nunca se abre sin ella. Su imagen la mejora, si está activada, la propia gráfica (RTX Video
// de NVIDIA: Chrome y Edge se la piden ellos solos para cada vídeo; ver gpuVideo). false = como antes
const DRM_PROTEGIDO = true;

const APPS = [
  { id: 'youtube', n: 'YouTube', sub: 'Vídeos, con la versión para teles', c: '#ff0033', g: 'linear-gradient(135deg,#2a0606,#ff0033)', tv: 'https://www.youtube.com/tv' },
  { id: 'spotify', n: 'Spotify', sub: 'Música y pódcasts', c: '#1db954', g: 'linear-gradient(135deg,#06210f,#1db954)', url: 'https://open.spotify.com/', start: /^spotify$/i, proc: 'Spotify', noVfg: true },
  // (el usuario: "Discord haz que sea de navegador también": su web en la ventana de apps, aunque esté la app de escritorio)
  // (el usuario: "he abierto Discord en el otro PC y era todo blanco") en la ventana de Chrome / Edge de las apps, en algunos PC no se
  // pintaba. Ahora va en una ventana del propio Playnido (own): el mismo motor que ya funciona en ese PC, con la sesión guardada aparte
  { id: 'discord', n: 'Discord', sub: 'Chat y voz con tus amigos', c: '#5865f2', g: 'linear-gradient(135deg,#141834,#5865f2)', url: 'https://discord.com/app', own: true, noVfg: true, bg: '#1e1f22', hosts: /^https:\/\/([a-z0-9-]+\.)*(discord\.com|discordapp\.com|discord\.gg|hcaptcha\.com)\//i },
  { id: 'netflix', n: 'Netflix', sub: 'Series y películas', c: '#e50914', g: 'linear-gradient(135deg,#1c0203,#e50914)', url: 'https://www.netflix.com/browse', start: /^netflix$/i, drm: true },
  { id: 'prime', n: 'Prime Video', sub: 'Amazon', c: '#1a98ff', g: 'linear-gradient(135deg,#04172b,#1a98ff)', url: 'https://www.primevideo.com/', start: /^(amazon )?prime video/i, drm: true },
  { id: 'disney', n: 'Disney+', sub: 'Disney, Pixar, Marvel, Star Wars', c: '#113ccf', g: 'linear-gradient(135deg,#050c2b,#2f5bff)', url: 'https://www.disneyplus.com/', start: /^disney\+?$/i, drm: true },
  { id: 'hbomax', n: 'HBO Max', sub: 'Series y películas', c: '#7b2ff7', g: 'linear-gradient(135deg,#0b0630,#5a2be0)', url: 'https://play.hbomax.com/', start: /^(hbo )?max$/i, drm: true },
  { id: 'twitch', n: 'Twitch', sub: 'Directos', c: '#9146ff', g: 'linear-gradient(135deg,#170b33,#9146ff)', web: 'https://www.twitch.tv/' },
  { id: 'dazn', n: 'DAZN', sub: 'Deporte en directo', c: '#f7ff1a', g: 'linear-gradient(135deg,#111,#3b3d0a)', url: 'https://www.dazn.com/', start: /^dazn$/i, drm: true },
  { id: 'crunchyroll', n: 'Crunchyroll', sub: 'Anime', c: '#f47521', g: 'linear-gradient(135deg,#2a1204,#f47521)', url: 'https://www.crunchyroll.com/', start: /^crunchyroll$/i, drm: true },
  // (el usuario: «añade Google Chrome a las aplicaciones y que se pueda usar con el mando») el navegador entero (pestañas y barra de
  // direcciones), con el mando como ratón (con la imagen mejorada si se enciende para él: conMejora). Debajo, los accesos directos (webs como apps)
  { id: 'chrome', n: 'Google Chrome', sub: 'El navegador, con el mando como ratón', c: '#4285f4', g: 'linear-gradient(135deg,#0d1f3a,#4285f4)', url: 'https://www.google.com/', full: true },
  { id: 'movistar', n: 'Movistar Plus+', sub: 'Televisión', c: '#00a9e0', g: 'linear-gradient(135deg,#031d2b,#00a9e0)', url: 'https://ver.movistarplus.es/', start: /^movistar ?plus/i, drm: true },
];
// Las webs de vídeo con DRM, para los accesos directos que se haga el usuario a ellas: tampoco llevan la imagen mejorada
const DRM_HOSTS = /(^|\.)(netflix\.com|primevideo\.com|disneyplus\.com|hbomax\.com|max\.com|dazn\.com|crunchyroll\.com|movistarplus\.es|skyshowtime\.com|filmin\.(es|pt)|atresplayer\.com|tv\.apple\.com|paramountplus\.com|rakuten\.tv|mubi\.com)$/i;
// Sin la imagen mejorada de la consola: las que no son de vídeo (noVfg) y, con DRM_PROTEGIDO, las de DRM
// (10-12-2026, el usuario: «si no estoy metido en YouTube quita que aparezca si quiero mejorar la imagen») de serie, la imagen mejorada es solo
// de YouTube (dentro de Playnido)
// (12-12-2026, el usuario: «si es posible añade lo de mejorar imagen a Chrome, por si quiero añadir acceso directo de una página que retransmite
// cosas en mala calidad; mira a ver si es legal») también en Chrome y en los accesos directos a webs, SOLO si se enciende en cada uno (vfg: en
// el acceso directo; config.json vfgChrome en Chrome); de serie, apagada, y en las demás apps no sale. Revisión legal: solo cambia cómo se ve
// en la pantalla de quien mira lo que el navegador ya le enseña -no graba, no guarda, no reenvía nada-; nunca con las webs con protección de
// vídeo (DRM_HOSTS: ni por su acceso directo ni entrando en ellas desde Chrome: main.js vfgPageWatch) ni tocando esa protección, y Playnido
// no trae ni propone páginas (TJUE C-527/15 «Filmspeler»: lo ilícito era el aparato preparado con enlaces a fuentes ilegales)
const conMejora = a => a.id === 'youtube' || a.id === 'chrome' || (!!a.sc && !a.file && !!a.url);
const sinMejora = a => !conMejora(a) || !!a.noVfg || (DRM_PROTEGIDO && !!a.drm);
const drmUrl = u => DRM_PROTEGIDO && DRM_HOSTS.test(hostOf(/^[a-z]+:\/\//i.test(String(u || '')) ? u : 'https://' + u));
// (¿la quiere en esa app? YouTube: el ajuste general; Chrome y los accesos directos: el suyo)
const wantsVfg = a => !!(deps && deps.webVfg) && !sinMejora(a) && (a.id === 'youtube' ? deps.webVfg.wanted() : !!a.vfg && (deps.webVfg.can ? deps.webVfg.can() : deps.webVfg.wanted()));
// (la app de un id, con lo que el usuario ha elegido para ella)
const appOf = id => {
  if (String(id).startsWith('sc:')) return shortcuts().map(scApp).find(y => y.id === id) || null;
  const a = APPS.find(x => x.id === id) || null;
  return a && a.id === 'chrome' ? { ...a, vfg: !!(deps && deps.vfgChrome && deps.vfgChrome()) } : a;
};
// ¿Puede llevarla esa app? (la tarjeta «Imagen» del menú rápido y el botón de su ficha)
const vfgOk = id => { const a = appOf(id); return !!a && !sinMejora(a); };

// (el mismo agente que el YouTube para teles de dentro de Playnido, lib/browser.js)
const TV_UA = 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.5) AppleWebKit/537.36 (KHTML, like Gecko) 85.0.4183.93/6.5 TV Safari/537.36';
let deps = null;   // { ww, padSend, audioPids, browser, getWin, bringBack, log, enabled() }
const sleep = ms => new Promise(r => setTimeout(r, ms));
function init(d) {
  deps = d;
  // (la mejora de vídeo de la gráfica, ya leída para la pantalla de carga de la primera app con DRM; unos segundos después de arrancar:
  // son 0,2 s de lecturas del registro)
  if (DRM_PROTEGIDO) { const t = setTimeout(gpuVideo, 8000); if (t.unref) t.unref(); }
}

// ---------- dónde está instalada cada una (menú Inicio de Windows: apps de la Store, de escritorio y apps web) ----------
let startApps = null, startAt = 0, startPending = null;
function loadStart() {
  if (startApps && Date.now() - startAt < 10 * 60e3) return Promise.resolve(startApps);
  if (startPending) return startPending;
  return startPending = new Promise(r => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | ForEach-Object { $_.Name + [char]9 + $_.AppID }"],
    { windowsHide: true, timeout: 20000, maxBuffer: 4 << 20 }, (e, out) => {
      const l = String(out || '').split(/\r?\n/).map(x => x.split('\t')).filter(x => x.length === 2 && x[1]);
      if (l.length) { startApps = l; startAt = Date.now(); }
      startPending = null;
      if (!l.length) { startApps ||= []; startAt = Date.now() - 9 * 60e3; }
      r(startApps);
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
      const out = require('./regq').leeYa([`${hive}\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${exe}`, '/ve']);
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

// Los accesos directos (config.json › shortcuts: { id, n, url, vfg }): una web abierta como app (vfg: con la imagen mejorada, si se elige)
const shortcuts = () => { try { return (deps && deps.shortcuts && deps.shortcuts()) || []; } catch { return []; } };
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
const scDrm = s => DRM_PROTEGIDO && !s.file && !!s.url && DRM_HOSTS.test(hostOf(s.url));
// (10-12-2026) la app de una página del navegador de dentro de Playnido (Twitch: a.web), para su tarjeta del menú rápido
const webOf = u => { const h = hostOf(String(u || '')), a = h ? APPS.find(x => x.web && hostOf(x.web) === h) : null; return a ? { id: a.id, n: a.n } : null; };
function scApp(s) { return s.file ? { id: 'sc:' + s.id, n: s.n, file: s.file, args: s.args || '', vfg: false, sc: true, noVfg: true } : { id: 'sc:' + s.id, n: s.n, url: s.url, vfg: !!s.vfg, sc: true, drm: scDrm(s) }; }
async function list(onRefresh) {
  const st = startApps || [];
  if (!startPending && (!startApps || Date.now()-startAt >= 10*60e3)) loadStart().then(() => onRefresh?.()).catch(() => {});
  const chromeName = appBrowser() && /msedge/i.test(appBrowser()) ? 'Microsoft Edge' : 'Google Chrome';
  return APPS.map(a => ({ id: a.id, n: a.id === 'chrome' ? chromeName : a.n, sub: a.sub, c: a.c, g: a.g, installed: !!startFor(a, st), how: a.tv ? 'tv' : a.web ? 'web' : startFor(a, st) ? 'app' : 'browser', open: open_.has(a.id) || false, drm: DRM_PROTEGIDO && !!a.drm, ...(a.id === 'chrome' ? { vfgOk: true, vfg: !!appOf('chrome').vfg } : {}) }))
    // (vfgOk: puede llevar la imagen mejorada; vfg: la lleva)
    .concat(shortcuts().map(s => ({ id: 'sc:' + s.id, n: s.n, sub: s.file ? 'Programa de este PC' : hostOf(s.url), local: !!s.file, c: '#8a94ad', g: 'linear-gradient(135deg,#141822,#3a4256)', sc: true, vfg: !!s.vfg && vfgOk('sc:' + s.id), vfgOk: vfgOk('sc:' + s.id), drm: scDrm(s), how: 'browser', open: open_.has('sc:' + s.id) })));
}

// ---------- la mejora de vídeo de la gráfica (solo se mira: Playnido no la cambia) ----------
// Chrome y Edge le piden a una NVIDIA RTX su «RTX Video» (Super Resolution) para cada fotograma de vídeo que no va protegido por hardware
// (comprobado el 10-12 con Widevine por software, como suele ir Netflix en Chrome: lo piden en cada fotograma); el driver lo pone si está
// activado en la app de NVIDIA (Sistema › Vídeo › Mejoras del vídeo RTX). NVIDIA no da una forma pública de activarlo desde otro programa:
// su valor del registro necesita administrador y reiniciar el driver, y el NvCpl.dll de su app no está documentado (en el PC del usuario ni
// deja leerlo). Así que solo se lee lo que guarda el driver, para decirlo en pantalla. Sin NVIDIA, o si no se puede leer, no se dice nada
const GPU_CLASS = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}';
// (sin nombre: las subclaves de la clave; con nombre: ese valor, o null si no está)
const regRead = (key, v) => new Promise(r => execFile('reg', ['query', key, ...(v ? ['/v', v] : [])], { windowsHide: true, timeout: 8000, maxBuffer: 1 << 20 }, (e, out) => {
  const s = e ? '' : String(out || '');
  if (!v) return r(s);
  const m = s.match(/REG_\w+\s+(.*?)\s*$/m); r(m ? m[1] : null);
}));
let gpuVid = null, gpuVidAt = 0, gpuVidRun = null;
async function gpuVideoRead() {
  const info = await require('electron').app.getGPUInfo('basic').catch(() => null);
  // (la NVIDIA aunque no sea la primera, como en los portátiles con dos gráficas: es la que pone RTX Video)
  const dev = ((info && info.gpuDevice) || []).find(d => d.vendorId === 0x10de);
  if (!dev) return { nv: false };
  const id = ('000' + Number(dev.deviceId || 0).toString(16)).slice(-4);
  const keys = (await regRead(GPU_CLASS)).split(/\r?\n/).map(l => l.trim()).filter(l => /\\\d{4}$/.test(l));
  let best = null;
  await Promise.all(keys.map(async k => {
    const [mid, name, vsr] = await Promise.all(['MatchingDeviceId', 'DriverDesc', '_User_Global_VAL_SuperResolution'].map(v => regRead(k, v)));
    if (!/^pci\\ven_10de/i.test(mid || '')) return;
    // (las gráficas que hubo antes en el PC dejan su entrada: la de esta, por su número de dispositivo. Sin el valor = desactivada)
    const it = { name: name || '', vsr: Number(vsr) || 0, same: String(mid).toLowerCase().includes('dev_' + id) };
    if (!best || (it.same && !best.same) || (it.same === best.same && it.vsr > best.vsr)) best = it;
  }));
  return { nv: true, rtx: !!best && /\bRTX\b/i.test(best.name), vsr: best ? best.vsr : 0 };
}
// Lo último leído, al momento (para la pantalla de carga); se vuelve a mirar en segundo plano si tiene más de 2 minutos
function gpuVideo() {
  if (!gpuVidRun && Date.now() - gpuVidAt > 120e3) gpuVidRun = gpuVideoRead().catch(() => null).then(v => { gpuVid = v; gpuVidAt = Date.now(); gpuVidRun = null; return v; });
  return gpuVid;
}
const gpuVideoOn = g => !!(g && g.rtx && g.vsr > 0);
const gpuVideoTxt = g => !g ? 'sin mirar aún' : !g.nv ? 'no hay NVIDIA' : !g.rtx ? 'NVIDIA sin RTX' : g.vsr > 0 ? `RTX Video activada (Super Resolution ${g.vsr === 5 ? 'auto' : 'calidad ' + g.vsr})` : 'RTX Video desactivada en la app de NVIDIA';

// ---------- abrir ----------
const open_ = new Map();   // id → { hwnds:Set, at, lastUse, proc }
const isFull = (w, sc) => w.w >= sc.width - 2 && w.h >= sc.height - 2;
// Las pantallas, de izquierda a derecha (como las cuenta main.js), y la de Playnido
const elScreen = () => require('electron').screen;
const sortedDisplays = () => elScreen().getAllDisplays().slice().sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y);
function hereDisplay() { const w = deps && deps.getWin(); try { return elScreen().getDisplayMatching(w.getBounds()); } catch { return elScreen().getPrimaryDisplay(); } }
// (el usuario: «al abrirlo no quites del monitor en el que estaba el launcher») la pantalla elegida; si no se elige, la de Playnido
function targetDisplay(opt) {
  const l = sortedDisplays(), i = opt && opt.display != null ? +opt.display : -1;
  return l[i] || hereDisplay();
}

// ---------- apps en una ventana del propio Playnido (Discord) ----------
const hwndOf = w => { try { return String(w.getNativeWindowHandle().readBigUInt64LE(0)); } catch { return ''; } };
function ownSession(a) {
  const { session } = require('electron');
  const s = session.fromPartition('persist:app-' + a.id);
  if (!s.__playnido) {
    s.__playnido = true;
    // (agente de navegador normal, sin «Electron»; micrófono y avisos para las llamadas de voz)
    s.setUserAgent(s.getUserAgent().replace(/\s(Electron|Playnido|playnido|NexoPlay|nexoplay)\/\S+/g, ''));
    const OK = ['media', 'notifications', 'clipboard-sanitized-write', 'clipboard-read', 'fullscreen', 'speaker-selection'];
    s.setPermissionRequestHandler((wc, p, cb) => cb(OK.includes(p)));
    s.setPermissionCheckHandler((wc, p) => OK.includes(p));
  }
  return s;
}
function openOwn(a, r, disp) {
  const { BrowserWindow, shell } = require('electron');
  ownSession(a);
  const b = disp.bounds, consola = !deps.consola || deps.consola();
  // (el usuario: «en Discord el modo no ratón no funciona, no deja mover nada») su página lleva el manejo con mando de la tienda
  // (browserpad.js: recuadro, teclado en pantalla, desplazar), que solo actúa con «Mando como ratón: No»; con «Sí», el mando hace de
  // ratón (pad.exe) y la página no hace nada. La accesibilidad de Windows no ve dentro de estas ventanas: el recuadro de pad.exe no vale
  const pre = deps.browser && deps.browser.PRELOAD;
  const wp = { partition: 'persist:app-' + a.id, contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false, autoplayPolicy: 'no-user-gesture-required', ...(pre ? { preload: pre } : {}) };
  const bw = new BrowserWindow({ x: b.x, y: b.y, width: b.width, height: b.height, show: false, fullscreen: consola && !r.bg, backgroundColor: a.bg || '#000000', autoHideMenuBar: true, title: a.n,
    webPreferences: wp });
  // (r.bg: abierta de fondo -openBg-, escondida. Al enseñarla -desde Playnido o al pulsar uno de sus avisos-, como cualquier otra: a
  // pantalla completa en modo consola, maximizada en escritorio, con el mando)
  bw.on('show', () => {
    if (!r.bg || bw.isDestroyed()) return;
    r.bg = false; r.lastUse = Date.now();
    if (!deps.consola || deps.consola()) bw.setFullScreen(true); else bw.maximize();
    deps.padSend('center ' + hwndOf(bw));
  });
  bw.setMenuBarVisibility(false);
  if (pre) deps.browser.padHost(bw.webContents);
  bw.webContents.setWindowOpenHandler(({ url }) => {
    if (a.hosts && a.hosts.test(url)) return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, backgroundColor: a.bg || '#000000', webPreferences: { ...wp } } };
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  // (sus ventanas que se abren -iniciar sesión, permisos-: también con el mando, como la principal)
  bw.webContents.on('did-create-window', child => {
    try {
      child.setMenuBarVisibility(false);
      if (pre) deps.browser.padHost(child.webContents);
      const ch = hwndOf(child);
      deps.padSend('appown +' + ch);
      child.on('closed', () => deps.padSend('apphwnd -' + ch));
    } catch {}
  });
  // (R3 del mando y F11: pantalla completa, como en las demás apps)
  bw.webContents.on('before-input-event', (e, i) => { if (i.type === 'keyDown' && i.key === 'F11') { e.preventDefault(); bw.setFullScreen(!bw.isFullScreen()); } });
  const h = hwndOf(bw);
  r.ewin = bw; r.hwnds.add(h); r.exe = null;
  deps.padSend((pre ? 'appown +' : 'apphwnd +') + h);
  // (12-12-2026, el usuario: «Al cerrar Discord o cualquier app no reabras el juego xd, simplemente cambia el foco a la pantalla del juego otra
  // vez») cerrada por la persona estando delante (su X, Alt+F4): Windows pondría delante otra ventana de Playnido; con un juego abierto, vuelve
  // el juego (main.js, appGoneBack). Cerrarla desde el menú rápido o por no usarse es destroy(): no pasa por aquí
  let wasFront = false;
  bw.on('close', () => { try { wasFront = bw.isFocused(); } catch {} });
  bw.on('closed', () => { deps.padSend('apphwnd -' + h); if (open_.get(a.id) === r) open_.delete(a.id); if (wasFront && deps.appGone) setTimeout(() => deps.appGone(a.id), 150); });
  bw.once('ready-to-show', () => {
    if (bw.isDestroyed() || r.bg) return;
    bw.show();
    if (consola) bw.setFullScreen(true); else bw.maximize();
    bw.focus();
    if (disp.id !== hereDisplay().id) deps.padSend('center ' + h); else { deps.padSend('fronth ' + h); }
  });
  // (12-12-2026) sin internet: qué pasa y volver a intentarlo, en vez de una ventana negra; y si su página se cae, otra vez (o fuera, si se repite)
  if (deps.browser) deps.browser.onFail(bw.webContents);
  // (de fondo y sin internet: se vuelve a probar sola cada 2 minutos, sin enseñar nada)
  bw.webContents.on('did-fail-load', (e, code, d, u, main) => { if (main && code !== -3 && r.bg) setTimeout(() => { if (!bw.isDestroyed() && r.bg) bw.loadURL(a.url).catch(() => {}); }, 120000); });
  let fell = 0;
  bw.webContents.on('render-process-gone', (e, d) => { if (bw.isDestroyed() || (d && d.reason === 'clean-exit')) return; if (Date.now() - fell < 60000) return bw.destroy(); fell = Date.now(); setTimeout(() => { try { bw.webContents.reload(); } catch {} }, 500); });
  bw.loadURL(a.url).catch(() => {});
  // La ventana aún está oculta. La animación acaba al recibir el foco en ready-to-show.
  return { ok: true, waitForFocus: !r.bg && disp.id === hereDisplay().id };
}
// (13-12-2026, el usuario: «en Discord, en el menú rápido, un botón para que se abra de fondo Discord al iniciar: así, si me llaman o me mandan
// algo, me llega la notificación») su ventana de Playnido, abierta y escondida: sin nada delante, sin quitar el foco y, en modo consola, sin que
// se vea Windows; sus avisos llegan como los de cualquier app. Si ya está abierto (el de Playnido o el Discord de escritorio), nada
async function openBg(id) {
  const a = appOf(id);
  if (!a || !a.own || !deps) return false;
  const rec = open_.get(id);
  if (rec && rec.ewin && !rec.ewin.isDestroyed()) return false;
  if ((await procPids(a.n)).length) return false;   // (Discord.exe: el de escritorio ya avisa él)
  if (open_.has(id)) return false;   // (pedido otra vez mientras se miraba)
  const r0 = { hwnds: new Set(), at: Date.now(), lastUse: Date.now(), proc: null, browser: false, exe: null, vfg: false, bg: true };
  open_.set(id, r0);
  openOwn(a, r0, hereDisplay());
  deps.log && deps.log(`App abierta de fondo: ${a.n}`);
  return true;
}
// YouTube / una app web en otra pantalla: su propia ventana allí (lib/browser.js la usa en vez de la de Playnido)
let awayHost = null;
function openInsideAway(a, disp) {
  const { BrowserWindow } = require('electron');
  if (awayHost && !awayHost.isDestroyed()) { try { awayHost.destroy(); } catch {} }
  const b = disp.bounds;
  const host = awayHost = new BrowserWindow({ x: b.x, y: b.y, width: b.width, height: b.height, show: false, frame: false, fullscreen: true, backgroundColor: '#000000', title: a.n,
    autoHideMenuBar: true, webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false } });
  const h = hwndOf(host);
  // (al cerrarla, el mando vuelve a Playnido)
  const done = () => { try { if (!host.isDestroyed()) host.destroy(); } catch {} if (awayHost === host) awayHost = null; deps.padSend('front'); };
  host.on('close', () => { try { if (deps.browser.isOpen()) deps.browser.close(true); } catch {} });
  host.once('ready-to-show', () => { if (host.isDestroyed()) return; host.show(); host.setFullScreen(true); host.focus(); deps.padSend('center ' + h); });
  host.loadURL('about:blank').catch(() => {});
  deps.browser.open(host, a.tv ? a.tv : (deps.affiliate ? deps.affiliate(a.web) : a.web), { tv: !!a.tv, onClose: done });
  return { ok: true, away: true };
}
// Una app propia a otra pantalla ('next' o su número): con Electron, a pantalla completa allí
async function ownMove(id, to) {
  const r = open_.get(id); const bw = r && r.ewin;
  if (!bw || bw.isDestroyed()) return false;
  const l = sortedDisplays(); let cur; try { cur = elScreen().getDisplayMatching(bw.getBounds()); } catch { cur = l[0]; }
  const i = Math.max(0, l.findIndex(d => d.id === cur.id)), d = to === 'next' ? l[(i + 1) % l.length] : l[+to];
  if (!d) return false;
  const fs_ = bw.isFullScreen();
  if (fs_) { bw.setFullScreen(false); await sleep(250); }
  if (bw.isMinimized()) bw.restore();
  bw.setBounds(d.workArea);
  if (fs_ || !deps.consola || deps.consola()) { await sleep(150); bw.setFullScreen(true); }
  bw.focus(); deps.padSend('center ' + hwndOf(bw));
  return true;
}

async function open(id, adhoc, opt) {
  let a = adhoc || appOf(id);
  if (!a || !deps) return { error: 'App desconocida' };
  if (opt && opt.url && /^https?:\/\//i.test(opt.url)) a = { ...a, url: opt.url };   // (Chrome abierto otra vez, en la página en la que estaba: reopen)
  try { require('./fpsobjetivo').appOpened(a, opt); } catch {}   // (10-12-2026, RTX HDR también en las apps de vídeo: el HDR de Windows mientras estén abiertas; todo en lib/fpsobjetivo.js)
  const win = deps.getWin();
  if (deps.extAllow) deps.extAllow(!!(a.sc && a.file));   // (un programa de este PC abierto a propósito: se deja ver aunque sea de fondo)
  const disp = targetDisplay(opt), away = disp.id !== hereDisplay().id;
  // YouTube para teles, siempre dentro de Playnido. (el usuario: "quita lo de que para activar o desactivar el modo se abra en otra
  // pestaña, si estoy viendo un vídeo no quiero que se cierre") con la mejora de imagen, la consola captura la ventana de Playnido (con
  // YouTube dentro): activarla o quitarla solo abre o cierra la consola, el vídeo sigue. Antes iba en una ventana de Chrome aparte
  const tvVfg = false;
  // (el usuario: «da a elegir en qué monitor quiero abrirlas, con más de un monitor, con todas las apps») YouTube y las apps web van
  // dentro de Playnido; en otra pantalla, en una ventana a pantalla completa allí, con el mismo navegador (B la cierra) y Playnido en la suya
  if ((a.tv || a.web) && away) return openInsideAway(a, disp);
  if (a.tv) {
    deps.bringBack(); deps.browser.open(win, a.tv, { tv: true });
    if (deps.webVfg && deps.webVfg.wanted() && deps.webVfg.self) setTimeout(() => { if (deps.browser.isTv()) deps.webVfg.start(deps.webVfg.self(), a.n).catch(() => {}); }, 2500);
    return { ok: true, inside: true };
  }
  if (a.web) { deps.bringBack(); deps.browser.open(win, deps.affiliate ? deps.affiliate(a.web) : a.web); return { ok: true, inside: true }; }
  const { ww, padSend } = deps;
  // Ya abierta: delante
  const rec = open_.get(id);
  if (rec && rec.ewin && !rec.ewin.isDestroyed()) {
    const bw = rec.ewin; rec.lastUse = Date.now();
    if (opt && opt.display != null) { let cur; try { cur = elScreen().getDisplayMatching(bw.getBounds()); } catch {} if (!cur || cur.id !== disp.id) { await ownMove(id, sortedDisplays().findIndex(d => d.id === disp.id)); return { ok: true }; } }
    if (bw.isMinimized()) bw.restore();
    bw.show(); bw.focus(); deps.padSend('center ' + hwndOf(bw));   // (si estaba de fondo, su 'show' la pone a pantalla completa)
    return { ok: true };
  }
  let windows;
  if (rec && rec.ewin) open_.delete(id);
  else if (rec && rec.hwnds.size) {
    windows = await ww.list();
    for (const h of rec.hwnds) { const w = windows.find(x => x.hwnd === h); if (w) { await ww.front(h); rec.lastUse = Date.now(); if (rec.vfg && wantsVfg(a)) await deps.webVfg.start(h, a.n); else if (!rec.browser && (!deps.consola || deps.consola())) padSend('cover ' + h); return { ok: true }; } }
  }
  if (a.own) { const r0 = { hwnds: new Set(), at: Date.now(), lastUse: Date.now(), proc: null, browser: false, exe: null, vfg: false }; open_.set(id, r0); return openOwn(a, r0, disp); }
  const [snapshot, programs] = await Promise.all([windows || ww.list(), tvVfg || a.file ? null : loadStart()]);
  const before = new Set(snapshot.map(w => w.hwnd));
  const sid = tvVfg ? null : a.file ? a.file : startFor(a, programs);
  const sc0 = disp.bounds;
  let vfg = false, brExe = '';
  // (con la mejora de imagen: la pantalla de carga de Playnido encima mientras se abre la app y arranca la consola; no se ve la ventana
  // pequeña cargando. La quita main.js cuando la imagen de la consola ya está)
  // (Chrome y los accesos directos, si se ha elegido en cada uno: wantsVfg)
  const willVfg = !sid && !!appBrowser() && !away && (tvVfg || (wantsVfg(a) && !drmUrl(a.url)));
  // (el usuario: «todas las apps que se abran, que se vean abiertas enteras: no quiero ver cómo empieza siendo una ventana pequeña y
  // luego se hace grande») la pantalla de carga de Playnido encima mientras se abre y se pone a pantalla completa. Si va a otra pantalla,
  // Playnido se queda en la suya tal cual
  const consolaUi = !deps.consola || deps.consola();
  const covered = consolaUi && !away && !!(deps.webVfg && deps.webVfg.cover);
  // (el usuario: «al entrar a Spotify o Discord me sale mejorando imagen, para qué quiero que se mejore la imagen ahí») la pantalla de
  // carga dice «Abriendo…»; «Mejorando la imagen», solo si se le va a poner la mejora. Spotify y Discord no la llevan nunca (noVfg: no
  // son de vídeo)
  // (las de DRM no la llevan: si su navegador le pide a la gráfica su mejora de vídeo -RTX Video activado-, se dice eso)
  const drm = DRM_PROTEGIDO && !!a.drm, gv = drm && !sid ? gpuVideo() : null;
  if (drm && !sid) deps.log(`[apps] ${a.n}: con su protección de vídeo, sin la imagen mejorada; mejora de vídeo de la gráfica: ${gpuVideoTxt(gv)}`);
  if (covered) deps.webVfg.cover(a.n, willVfg ? '' : gpuVideoOn(gv) ? 'Mejora de vídeo de la gráfica' : 'Abriendo…');
  if (sid) {
    // (el usuario: "al abrir lo de Spotify me pone clase no registrada") con Playnido como interfaz de Windows no hay explorer.exe de
    // escritorio y «explorer.exe shell:AppsFolder\…» falla con «Clase no registrada». Las de escritorio (su ID es la ruta del .exe) se
    // abren directamente; las de la Store, con el activador de apps de Windows (sin pasar por explorer)
    const exe = desktopExe(sid);
    if (a.file && !exe) require('electron').shell.openPath(a.file).catch(() => {});
    else if (exe) {
      const args = a.file ? (String(a.args || '').match(/"[^"]*"|\S+/g) || []).map(x => x.replace(/^"|"$/g, '')) : [];
      // (main.js launchExe: también los que piden permiso de administrador, y dice si no se ha podido)
      if (!await deps.launchExe(exe, args, path.dirname(exe))) { if (covered && deps.webVfg.uncover) deps.webVfg.uncover(); return { error: 'No se ha podido abrir' }; }
    }
    else activateApp(sid);
  } else {
    const b = appBrowser();
    if (!b) { require('electron').shell.openExternal(a.url); return { ok: true }; }
    brExe = path.basename(b).toLowerCase();
    // (el usuario: "que las apps que abran navegador se abran directamente en grande, sin ver cómo primero se abre pequeño") con el
    // navegador ya abierto, Chrome / Edge no hacían caso a --start-fullscreen (la ventana nueva iba al navegador de siempre) y luego se
    // le daba F11: un perfil propio de Playnido para las apps (otro proceso, que sí lo hace) y la ventana ya del tamaño de la pantalla.
    // Las sesiones (Netflix, DAZN…) se quedan guardadas en ese perfil.
    // (YouTube para teles, en un perfil aparte: necesita el agente de una tele, y Chrome solo lo coge al abrir un proceso nuevo)
    const prof = path.join(require('electron').app.getPath('userData'), tvVfg ? 'apps-navegador-tv' : 'apps-navegador');
    // Con la mejora de imagen (VFG y escalado de la consola, main.js webVfgStart): la consola captura la ventana. Sin las capas de vídeo
    // directas (con ellas, la captura no ve el vídeo: el arreglo de Chromium con su nombre de dentro, como en main.js. 12-12-2026: antes iba
    // --disable-direct-composition, y con Chrome 158 la ventana se quedaba en blanco). Sin pantalla completa: la consola pone la ventana a 1920x1080 (su tamaño de captura) y
    // se ve ella encima, escalada (a escala 1: la página como en una tele de 1080p, no como en un móvil con la escala de Windows de una
    // tele 4K; la barra de título que pinta el navegador la recorta la consola); y sin que el navegador deje de pintar la ventana tapada.
    // (antes, para que el vídeo con DRM -Netflix, DAZN…- no saliera negro, también sin el descifrado por hardware: con DRM_PROTEGIDO, eso
    // ya no; las apps con DRM no llevan la mejora)
    vfg = willVfg;   // (en otra pantalla, no: la consola pinta en la de Playnido)
    const feats = ['Translate'].concat(vfg ? [...(DRM_PROTEGIDO ? [] : ['HardwareSecureDecryption', 'HardwareSecureDecryptionExperiment', 'HardwareSecureDecryptionFallback']), 'CalculateNativeWinOcclusion'] : []);
    // (Chrome entero -a.full-: con sus pestañas y su barra de direcciones, maximizado, para moverse con el mando como ratón)
    // (en otra pantalla: la posición ya dentro de ella, en píxeles de verdad -con escalas distintas en cada pantalla, Chrome la ponía en
    // la de Playnido-; en la de Playnido, como siempre)
    let pos = `${sc0.x},${sc0.y}`;
    if (away) { try { const p = elScreen().dipToScreenPoint({ x: sc0.x + 60, y: sc0.y + 60 }); pos = `${Math.round(p.x)},${Math.round(p.y)}`; } catch { pos = `${sc0.x + 60},${sc0.y + 60}`; } }
    spawn(b, [...(a.full ? ['--new-window', a.url] : ['--app=' + (tvVfg ? a.tv : a.url)]), '--user-data-dir=' + prof, ...(tvVfg ? ['--user-agent=' + TV_UA] : []), ...(vfg ? ['--force-device-scale-factor=1', `--window-position=${pos}`, '--window-size=1920,1112'] : [a.full ? '--start-maximized' : '--start-fullscreen', `--window-position=${pos}`, `--window-size=${sc0.width},${sc0.height}`]),
      '--no-first-run', '--no-default-browser-check', '--disable-features=' + feats.join(','), '--autoplay-policy=no-user-gesture-required',
      ...(vfg ? ['--disable_direct_composition_video_overlays', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] : [])],
      { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
  }
  const r = { hwnds: new Set(), at: Date.now(), lastUse: Date.now(), proc: a.proc || null, browser: !sid, exe: null, vfg, drm };
  open_.set(id, r);
  // Su ventana: la nueva que salga (hasta 20 s). Se le da el mando (ratón y teclado) y se pone a pantalla completa
  const sc = disp.bounds;
  for (let t0 = Date.now(); Date.now() - t0 < 20000;) {
    await sleep(Date.now() - t0 < 8000 ? 150 : 500);   // (al principio, más a menudo: se coloca en cuanto sale)
    // (12-12-2026, el usuario: «al darle a comprar en key4games … no se ve la página») abriendo el navegador, solo una ventana suya: la
    // primera ventana nueva de cualquier programa -la consola precargándose, un aviso- se daba por la de la web y se ponía delante esa, y la
    // web se quedaba detrás de Playnido
    const w = (await ww.list()).find(x => !before.has(x.hwnd) && !x.min && x.w >= 400 && x.h >= 300 && !/\\(Playnido|electron)\.exe$/i.test(x.path) && (!brExe || path.basename(x.path || '').toLowerCase() === brExe));
    if (!w) { if (Date.now() - t0 >= 19400 && brExe && !r.late) { r.late = true; deps.log(`[apps] ${a.n}: su ventana de ${brExe} no ha salido en 20 s`); } continue; }
    r.hwnds.add(w.hwnd); r.exe = w.path; padSend((tvVfg ? 'apptv +' : 'apphwnd +') + w.hwnd);
    // (las tiendas abiertas así -openWeb-, en modo consola: B cierra su ventana y vuelve a Playnido -pad.exe «appweb», webGone-)
    if (a.shop && consolaUi) padSend('appweb +' + w.hwnd);
    // (en la pantalla elegida: si salió en otra -las apps de escritorio salen donde se cerraron-, se pasa allí ya, maximizada; antes se
    // esperaba casi un segundo y se movía con PowerShell: se veía primero en la pantalla de Playnido)
    if (consolaUi && elScreen().getAllDisplays().length > 1 && deps.placeWin) {
      const idx = sortedDisplays().findIndex(d => d.id === disp.id);
      if (idx >= 0 && /ok/.test(await deps.placeWin(w.hwnd, idx))) await sleep(300);
    }
    await sleep(away ? 300 : 700);
    const now = (await ww.list()).find(x => x.hwnd === w.hwnd) || w;
    padSend('fronth ' + w.hwnd); await ww.front(w.hwnd);
    if (away && consolaUi) padSend('center ' + w.hwnd);
    // (con la mejora de imagen, la consola encima de la app; si no se puede -la consola ya abierta-, la app a pantalla completa como siempre)
    if (vfg && await deps.webVfg.start(w.hwnd, a.n)) return { ok: true };
    if (!consolaUi) { if (a.full) await ww.maximize(w.hwnd); }
    else if (a.full) await ww.maximize(w.hwnd);
    // (las de escritorio -Spotify, las de la Microsoft Store…-: tapando toda su pantalla, también donde va la barra de tareas; maximizadas,
    // Windows les deja esa franja y la barra se veía debajo. El usuario: «que sea como si fuera una consola, que ni se vea nada de Windows»)
    else if (!isFull(now, sc)) { if (r.browser) await ww.key('f11'); else { padSend('cover ' + w.hwnd); await sleep(450); } }
    if (covered) await sleep(700);   // (que acabe de ponerse grande antes de quitar la pantalla de carga)
    break;
  }
  if ((covered || willVfg) && deps.webVfg.uncover) deps.webVfg.uncover();   // (sin la consola: la app tal cual)
  return { ok: true };
}

// ---------- cerrar las que no se usan ----------
const IDLE_MS = 10 * 60e3;
const procPids = name => new Promise(r => execFile('tasklist', ['/FI', `IMAGENAME eq ${name}.exe`, '/NH', '/FO', 'CSV'], { windowsHide: true }, (e, out) =>
  r([...String(out || '').matchAll(/"[^"]+","(\d+)"/g)].map(m => +m[1]))));
const lastSeen = {};   // proc → última vez en uso (Spotify y Discord, aunque no los haya abierto Playnido)
async function closeApp(id) {
  const a = APPS.find(x => x.id === id), rec = open_.get(id);
  if (rec && rec.ewin) { try { if (!rec.ewin.isDestroyed()) rec.ewin.destroy(); } catch {} }
  else if (rec) for (const h of rec.hwnds) { await deps.ww.close(h); deps.padSend('apphwnd -' + h); }
  open_.delete(id);
  const proc = a && a.proc;
  if (proc) {
    // (Spotify y Discord se esconden en la bandeja al cerrar la ventana: se cierran de verdad)
    // (se mira cada 300 ms si ya se ha cerrado; antes se esperaban 2,5 s siempre. Si en 1,5 s sigue, a la fuerza)
    await new Promise(r => execFile('taskkill', ['/IM', proc + '.exe'], { windowsHide: true }, () => r()));
    let left = true;
    for (let i = 0; i < 5 && left; i++) { await sleep(300); left = (await procPids(proc)).length > 0; }
    if (left) await new Promise(r => execFile('taskkill', ['/IM', proc + '.exe', '/F', '/T'], { windowsHide: true }, () => r()));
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
    if (r.proc) continue;   // (Spotify, abajo)
    // (las de Playnido -Discord-: delante o sonando; Discord suena mientras hablan en una llamada)
    if (r.ewin) {
      if (r.ewin.isDestroyed()) { open_.delete(id); continue; }
      if (r.bg) continue;   // (de fondo, escondida: se queda para los avisos)
      if (r.ewin.isFocused() || r.ewin.webContents.isCurrentlyAudible()) r.lastUse = now;
      // (con «Abrir al encender» puesto, sin usarla se vuelve a esconder en vez de cerrarse: siguen llegando los avisos)
      if (now - Math.max(r.at, r.lastUse) > IDLE_MS) { if (deps.keepBg && deps.keepBg(id)) { r.bg = true; r.ewin.hide(); } else await closeApp(id); }
      continue;
    }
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
  const dr = open_.get('discord');
  return { spotify: { running: spotRunning, song }, discord: { running: dc, bg: !!(dr && dr.bg) } };
}
// La app que hay delante (para «Cerrar la app» del menú rápido)
async function frontApp(hwnd, pid) {
  for (const [id, r] of open_) if (r.hwnds.has(String(hwnd))) return id;
  for (const a of APPS.filter(x => x.proc)) if ((await procPids(a.proc)).includes(pid)) return a.id;
  return null;
}
// La app de navegador abierta con la mejora de imagen posible (para «Mejorar la imagen» del menú rápido): la última usada
async function vfgApp() {
  if (!deps || !deps.webVfg) return null;
  const wins = await deps.ww.list();
  const l = [...open_].filter(([i, r]) => r.vfg && wantsVfg(appOf(i) || {}) && [...r.hwnds].some(h => wins.some(w => w.hwnd === h))).sort((x, y) => y[1].lastUse - x[1].lastUse);
  // (YouTube dentro de Playnido: la ventana de Playnido)
  if (!l.length) return deps.webVfg.wanted() && deps.browser.isTv() && deps.webVfg.self ? { id: 'youtube', n: 'YouTube', inside: true, hwnd: deps.webVfg.self() } : null;
  const [id, r] = l[0], a = appOf(id);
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
  const [id, r] = l[0], a = APPS.find(x => x.id === id) || (String(id).startsWith('sc:') ? shortcuts().map(scApp).find(y => y.id === id) : null);
  // (las de DRM: sin la imagen mejorada; la tarjeta dice en su lugar si la gráfica les mejora el vídeo -renderer/qc.js-)
  return { id, n: a ? a.n : id, vfg: !!r.vfg, hwnd: [...r.hwnds].find(h => wins.some(w => w.hwnd === h)), ...(r.drm ? { drm: true, gpu: gpuVideo() } : {}) };
}
// Activar o quitar la mejora de imagen con la app abierta: se vuelve a abrir como toca (con la mejora va en otra ventana y con otros
// ajustes del navegador). Si ya estaba abierta preparada para ella, solo se le pone
// (url: Chrome, en la página en la que estaba)
async function reopen(id, url) {
  const cur = await browserApp();
  // (las de DRM no llevan la mejora: no se cierran y se abren para nada, solo vuelven delante)
  if (cur && cur.id === id && cur.drm) { if (cur.hwnd) { await deps.ww.front(cur.hwnd); deps.padSend('fronth ' + cur.hwnd); } return { ok: false }; }
  if (!cur || cur.id !== id) return open(id);
  if (cur.vfg && cur.hwnd && wantsVfg(appOf(id) || {})) { await deps.ww.front(cur.hwnd); deps.padSend('fronth ' + cur.hwnd); return { ok: await deps.webVfg.start(cur.hwnd, cur.n) }; }
  if (cur.inside) deps.browser.close(true); else { await closeApp(id); await sleep(1500); }   // (que el navegador de antes acabe de cerrarse)
  return open(id, null, url ? { url } : undefined);
}
// Una web suelta en la ventana de navegador de las apps (Chrome / Edge de verdad): para las tiendas cuya verificación anti-bots no deja
// pasar al navegador de Playnido (el usuario: "en AllYouPlay no deja entrar por lo de la verificación"). Con el mando como ratón
function openWeb(url, n) {
  let host = 'web'; try { host = new URL(url).hostname; } catch {}
  open_.delete('web:' + host);   // (cada vez, con la ficha nueva)
  return open('web:' + host, { id: 'web:' + host, n: n || host, url, noVfg: true, shop: true });
}
// (12-12-2026, el usuario: «si doy al B en key4games déjame salir de la web») B en una de esas ventanas (pad.exe «webb <hwnd>»): ya se está
// cerrando; fuera de las abiertas, y de vuelta a Playnido (o al juego) como al cerrar una app
function webGone(h) {
  h = String(h);
  for (const [id, r] of [...open_]) {
    if (!r.hwnds || !r.hwnds.has(h)) continue;
    r.hwnds.delete(h); deps.padSend('apphwnd -' + h);
    if (!r.hwnds.size) open_.delete(id);
    if (deps.appGone) setTimeout(() => deps.appGone(id), 150);
    return true;
  }
  return false;
}
// Las apps abiertas desde Playnido con su ventana (para «Pantallas» del menú rápido: moverlas a otro monitor)
// (withMin: también las minimizadas, para la tarjeta «Ventanas» del menú rápido, que las puede volver a poner)
async function openWins(withMin) {
  if (!deps) return [];
  const wins = await deps.ww.list().catch(() => []);
  const out = [];
  for (const [id, r] of open_) {
    const x = APPS.find(y => y.id === id) || (String(id).startsWith('sc:') ? shortcuts().map(scApp).find(y => y.id === id) : null) || {};
    // (last: cuándo se usó por última vez -la tarjeta de la app del menú rápido, sin ninguna delante: la última-)
    if (r.ewin) { if (!r.ewin.isDestroyed() && !r.bg && (withMin || !r.ewin.isMinimized())) out.push({ id, n: x.n || id, hwnd: [...r.hwnds][0], min: r.ewin.isMinimized(), own: true, last: r.lastUse || r.at }); continue; }
    const w = [...r.hwnds].map(h => wins.find(v => v.hwnd === h)).find(v => v && (withMin || !v.min));
    if (w) out.push({ id, n: x.n || id, hwnd: w.hwnd, min: !!w.min, exe: r.exe || null, last: r.lastUse || r.at });
  }
  return out;
}
// (¿es la sesión de una app de Playnido en su ventana -Discord-? También la de sus ventanas que se abren)
function isOwnSession(ses) { try { const { session } = require('electron'); return APPS.some(a => a.own && session.fromPartition('persist:app-' + a.id) === ses); } catch { return false; } }
// (13-12-2026, el usuario: «haz que haya modo ratón en todas las apps como en Discord y Spotify, incluido Chrome») el mando como ratón también
// en estas, las abra Playnido o no (por el nombre de su proceso: pad.exe, AppMode). Solo programas que no son juegos: navegadores, chat,
// música y vídeo y las ventanas de Windows; los juegos siguen con su mando
const MOUSE_APPS = ['Discord', 'chrome', 'msedge', 'firefox', 'brave', 'opera', 'opera_gx', 'vivaldi', 'Telegram', 'WhatsApp', 'Slack', 'Teams', 'ms-teams', 'Zoom',
  'vlc', 'Netflix', 'PrimeVideo', 'Disney+', 'Twitch', 'notepad', 'SystemSettings', 'ApplicationFrameHost', 'mspaint', 'Photos', 'Microsoft.Photos'];
module.exports = { openBg, activateApp, vfgOk, drmUrl, wantsVfg: id => wantsVfg(appOf(id) || {}), isOwnSession, insideAway: () => !!(awayHost && !awayHost.isDestroyed()), hostOf, ownMove, openWins, openWeb, webGone, browserApp, reopen, vfgApp, init, list, open, closeApp, startIdle, stopIdle, quick, frontApp, names: () => [...new Set([...APPS.filter(a => a.proc).map(a => a.proc), ...MOUSE_APPS])].join(','), info: id => APPS.find(a => a.id === id), webOf };
