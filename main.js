const { app, BrowserWindow, ipcMain, shell, clipboard, screen, powerMonitor } = require('electron');
// (lo que se abre desde Playnido -páginas para iniciar sesión, ajustes de Windows…- no lo esconde el modo consola: extTick)
{ const oe = shell.openExternal.bind(shell); shell.openExternal = (...a) => { try { extAllow(); } catch {} return oe(...a); }; }
const path = require('path');
const fs = require('fs');
const { spawn, execFile } = require('child_process');

let win, tracker, games = [], hiddenFor = null, cePath = null;
const ud = f => path.join(app.getPath('userData'), f);
// Cualquier fallo se guarda en error.log, en la carpeta de datos de Playnido.
// (con tope: pasado 2 MB pasa a error.log.1 y se empieza otro; un fallo que se repite no llena el disco)
// (12-12-2026: un aviso -«[consola] pedida otra vez…»- no es un fallo: en una línea, sin la pila de dónde se apuntó, que solo estorbaba al
// leer el registro de alguien. Con pila, los fallos de verdad)
let logChecks = 0;
const logErr = e => {
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    const f = ud('error.log');
    if (logChecks++ % 50 === 0) { try { if (fs.statSync(f).size > 2 * 1024 * 1024) fs.renameSync(f, f + '.1'); } catch {} }
    const aviso = e instanceof Error && e.name === 'Error' && !e.code && /^\[/.test(e.message);
    fs.appendFileSync(f, `[${new Date().toISOString()}] ${aviso ? e.message : (e && e.stack) || e}\n`);
  } catch {}
};
process.on('uncaughtException', logErr);
process.on('unhandledRejection', logErr);
// (pruebas: la lista de pasos puede ser muy larga y no debe pasar a los programas que abre Playnido -PowerShell no arranca con un
// entorno de más de 64 KB-)
const NEXO_SHOTS = process.env.NEXO_SHOTS || ''; delete process.env.NEXO_SHOTS;
// Los fallos de JavaScript de la interfaz (los «Uncaught…» de la consola) también van a error.log: así, si algo falla en otro PC,
// se ve en su error.log. Solo los de las páginas de Playnido (no las webs), cada uno una vez por sesión y como mucho 40
const pageErrSeen = new Set();
function pageErrLog(wc, who) {
  wc.on('console-message', (e, lvl, msg, line, src) => {
    const level = e && e.level !== undefined ? e.level : lvl, m = String((e && e.message) || msg || '');
    if ((level !== 'error' && level !== 3) || !/^Uncaught/.test(m)) return;
    const s = String((e && e.sourceId) || src || ''), l = (e && e.lineNumber) || line || 0;
    if (s && !/^file:/i.test(s)) return;
    const k = who + '|' + m + '|' + l;
    if (pageErrSeen.has(k) || pageErrSeen.size >= 40) return;
    pageErrSeen.add(k);
    logErr(`[página: ${who}] ${m.slice(0, 600)} (${s ? decodeURI(s).replace(/^.*[\\/]/, '') : '?'}:${l})`);
  });
}
// (la gráfica: Chromium vuelve a abrir su proceso solo; aquí se apunta, para saber por qué un PC va raro)
// (13-12-2026, «en el modo capturadora le doy al boton del centro desde un juego y sale primero una cosa blanca y a veces se buguea todo»: el
// 13-12 a las 00:15, con la consola a 4K con VFG y la memoria de la gráfica llena -5027 de 5161 MB, su engine.log-, al volver a Playnido el proceso
// de la gráfica se cerró tres veces seguidas -código 34: contexto perdido- y la página, tres por falta de memoria. El menú rápido, una ventana
// transparente, se enseñó en medio: sin gráfica que la pinte se ve en blanco) cuándo fue, para no enseñar el menú hasta que haya otra (qcShow); el
// menú escondido se cierra (el siguiente se crea de cero, con su página ya pintada)
let gpuGoneAt = 0;
app.on('child-process-gone', (e, d) => { if (d && d.type === 'GPU' && d.reason !== 'clean-exit') { gpuGoneAt = Date.now(); logErr(new Error(`[gráfica] el proceso de la gráfica se ha cerrado (${d.reason}, código ${d.exitCode}); Chromium lo vuelve a abrir`)); try { qcDrop(qcWin, 'Se perdió el proceso gráfico'); } catch {} } });

const disco = require('./lib/disco'); disco.log = m => logErr(m);
const library = require('./lib/library');
const Tracker = require('./lib/tracker');
const browser = require('./lib/browser');
const consoles = require('./lib/consoles');
consoles.setRiotArt(() => library.riotArt(app.getPath('userData')));   // (carátulas de los juegos de Riot al actualizar la cuenta)
// (10-12-2026) Un Playnido de prueba (NEXO_USERDATA) no toca la capturadora de verdad: sus ajustes van a una carpeta de la prueba (CE_PC_DIR,
// la misma variable que usa ConsoleEnhancer; la capturadora que abra la hereda) y no se le ponen los arreglos (capPatch) salvo con
// NEXO_CAPPATCH=1. Una prueba de otro agente quitó las piezas de Neural Rendering de la carpeta de verdad antes de tiempo
if (process.env.NEXO_USERDATA && !process.env.CE_PC_DIR) process.env.CE_PC_DIR = path.join(process.env.NEXO_USERDATA, 'ce-pc');
const ce = require('./lib/ce');
const taskbar = require('./lib/taskbar');
const storeapi = require('./lib/storeapi');
const ww = require('./lib/winwatch');
const startup = require('./lib/startup');
const { parse, gi } = require('./lib/vdf');
const apps = require('./lib/apps');
const perf = require('./lib/perf');
const fpsobj = require('./lib/fpsobjetivo');   // (Ajustes › FPS objetivo: los juegos de PC a los FPS elegidos)
const wifi = require('./lib/wifi');
const affiliate = require('./lib/affiliate');
const region = require('./lib/region');
const money = require('./lib/money');
const gamecats = require('./lib/gamecats');

// Escritura segura: a un archivo aparte y luego se cambia por el bueno (si el PC se apaga o se reinicia a mitad, no se queda a medias),
// y se guarda una copia (.bak). Si el bueno no se puede leer, se usa la copia: así no se pierden los ajustes (el filtro «Jugando»…)
// (12-12-2026: con «null», un número o una lista donde va un objeto -un archivo a medio escribir o tocado a mano- Playnido no llegaba a
// abrirse: vale como si no se pudiera leer)
const readJ = (f, d) => {
  for (const x of [ud(f), ud(f) + '.bak']) { try { const o = JSON.parse(fs.readFileSync(x, 'utf8')); if (o && typeof o === 'object' && (!d || Array.isArray(o) === Array.isArray(d))) return o; } catch {} }
  return d;
};
// (lib/disco.js: con el disco lleno no se toca el bueno -antes se vaciaba- ni se para lo que se estuviera haciendo: la biblioteca no salía
// porque no se podía guardar su lista)
const writeJ = (f, o) => disco.pon(ud(f), JSON.stringify(o, null, 2), true);
const UA = { 'User-Agent': 'Playnido/0.3 (Windows desktop game launcher)' };
const send = (ch, d) => win && !win.isDestroyed() && win.webContents.send(ch, d);

// NEXO_USERDATA: solo pruebas (otra carpeta de datos, para no tocar tus cuentas de verdad)
if (process.env.NEXO_USERDATA) try { app.setPath('userData', process.env.NEXO_USERDATA); } catch {}
// La app se llamaba antes de otra forma (NexoPlay): si ya tienes datos de entonces (cuentas, ajustes, horas…),
// se sigue usando esa misma carpeta, sin copiar nada, para que no se pierda nada al cambiar de nombre.
try {
  const has = d => fs.existsSync(path.join(d, 'config.json')) || fs.existsSync(path.join(d, 'accounts.dat'));
  if (!has(app.getPath('userData'))) for (const old of ['NexoPlay', 'Playnook']) {
    const d = path.join(app.getPath('appData'), old);
    if (has(d)) { app.setPath('userData', d); break; }
  }
} catch {}
// (12-12-2026: exit, no quit: con quit la segunda copia -Playnido abierto y otro doble clic en su icono- seguía con todo su arranque hasta irse: otra
// ventana, otro pad.exe y otro ayudante de la barra de tareas encima de los de la que ya estaba abierta)
if (!app.requestSingleInstanceLock()) app.exit(0);
// Solo pruebas (PLAYNIDO_DEBUG=1, nunca en el uso normal): DevTools remoto en 127.0.0.1:9339 para mirar las páginas desde fuera
if (process.env.PLAYNIDO_DEBUG) app.commandLine.appendSwitch('remote-debugging-port', '9339');
// (quitado: --expose-gc ponía window.gc en TODAS las páginas, también en las tiendas, y las verificaciones «¿eres humano?» de Cloudflare
// lo ven como un navegador automatizado: no pasaban ni con el ratón. Playnido suelta memoria igual al jugar, sin pedirla a mano)
app.commandLine.appendSwitch('disable-blink-features', 'AutomationControlled');
// (el usuario: "al activar la imagen mejorada ha dejado de responder a mi mando YouTube") con la mejora, la imagen de la consola tapa la
// ventana de Playnido entera y Chromium la daba por no visible: paraba la página (el bucle del mando de browserpad.js, que va con
// requestAnimationFrame, y el vídeo que la consola captura). Como con el Chrome de las apps (lib/apps.js): sin mirar si está tapada
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
// (el usuario: «en YouTube con la imagen mejorada se abren los vídeos en pequeño»: el vídeo solo, en un recuadro en una esquina, encima de
// la imagen de la consola) Chromium le da el vídeo a la gráfica en una capa propia (overlay / MPO, en las NVIDIA, AMD e Intel de ahora), que
// va directa a la pantalla y se veía por encima de la imagen de la consola aunque la ventana de YouTube -la de 1920x1080, arriba a la
// izquierda- estuviese tapada. Sin esa capa, el vídeo se pinta con el resto de la página. El arreglo de Chromium con su nombre de dentro
// (el interruptor «--disable-direct-composition-video-overlays» ya no existe; probado el 10-12 en chrome://gpu: «Supports overlays: false»)
app.commandLine.appendSwitch('disable_direct_composition_video_overlays');
// (el usuario: «sigue optimizando para AMD e Intel») en un portátil con dos gráficas (Intel o AMD integrada + otra dedicada), la interfaz
// se pinta con la dedicada: con la integrada, a 1440p / 4K, iba a tirones
app.commandLine.appendSwitch('force_high_performance_gpu');
// (el usuario: "si tengo Playnido en modo consola y vuelvo a abrir la app estando en Windows, que el PC vuelva a ponerse como si
// acabara de encenderse") con Playnido como interfaz de Windows, abrirlo otra vez desde el escritorio cierra el escritorio (la barra de
// tareas) y Playnido vuelve a pantalla completa con la animación de encendido, como al arrancar el PC
app.on('second-instance', async () => {
  let shell = false; try { shell = startup.isShell() || (await startup.mode()) === 'consola'; } catch {}
  if (shell && uiMode() === 'consola') {
    send('reboot');
    try { await startup.closeDesktop(); } catch (err) { logErr(err); }
  }
  bringBack(true);
  if (shell) setTimeout(() => send('reboot', 'go'), 350);
});

// Modo de la interfaz: 'consola' (pantalla completa, con mando) o 'escritorio' (ventana normal con ratón y teclado, como Playnite).
// Haciendo de interfaz de Windows (--shell) siempre es consola.
const uiMode = () => startup.isShell() ? 'consola' : (readJ('config.json', {}).uiMode === 'escritorio' ? 'escritorio' : 'consola');
// (el usuario: «hazla cómoda también para quien la quiera en modo escritorio o en modo consola pero sin que se inicie con Windows ni se quede
// anclado a la app») modo consola «libre» (config.anchor === false): la misma pantalla con el mando, pero sin tomar el control del PC: no
// esconde la barra de tareas ni las ventanas de otros programas, no bloquea teclas (F11, Win+flechas) ni recupera el foco sola; se sale con
// Alt+Tab o desde Apagar como de cualquier programa. Haciendo de interfaz de Windows (--shell) siempre está anclado.
const anchored = () => uiMode() === 'consola' && (startup.isShell() || readJ('config.json', {}).anchor !== false);
const DESK_W = 1440, DESK_H = 900;
function deskBounds() {
  const b = readJ('config.json', {}).winBounds;
  const ok = b && b.width >= 800 && b.height >= 500 && screen.getAllDisplays().some(d => { const a = d.workArea; return b.x < a.x + a.width - 100 && b.x + b.width > a.x + 100 && b.y >= a.y - 20 && b.y < a.y + a.height - 100; });
  if (ok) return b;
  const a = screen.getPrimaryDisplay().workArea, width = Math.min(DESK_W, a.width - 80), height = Math.min(DESK_H, a.height - 80);
  return { width, height, x: a.x + Math.round((a.width - width) / 2), y: a.y + Math.round((a.height - height) / 2) };
}
function applyUiMode() {
  if (!win || win.isDestroyed()) return;
  if (uiMode() === 'escritorio') {
    win.setFullScreen(false);
    if (win.isMaximized()) win.unmaximize();
    win.setBounds(deskBounds());
    if (readJ('config.json', {}).winMax) win.maximize();
  } else win.setFullScreen(true);
}
// ---------- la pantalla de Playnido (con más de un monitor) ----------
// (el usuario, con dos monitores: «de repente el launcher ha pasado a ponerse en el otro monitor») un juego a pantalla completa que cambia
// la resolución de su monitor hace que Windows recoloque las demás ventanas, y Playnido se quedaba en el otro. Playnido recuerda su
// pantalla (la que se elige en el menú rápido › Ventanas; si no, la principal) y vuelve a ella al volver del juego
function homeDisplay() {
  const ds = screen.getAllDisplays(), h = readJ('config.json', {}).homeDisplay;
  if (h) { const d = ds.find(x => x.id === h.id) || ds.find(x => x.bounds.x === h.x && x.bounds.y === h.y); if (d) return d; }
  return screen.getPrimaryDisplay();
}
function keepOnHome() {
  try {
    if (!win || win.isDestroyed() || uiMode() !== 'consola' || screen.getAllDisplays().length < 2) return;
    const t = homeDisplay(), cur = screen.getDisplayMatching(win.getBounds());
    if (cur.id === t.id) return;
    const fsOn = win.isFullScreen();
    if (fsOn) win.setFullScreen(false);
    win.setBounds(t.workArea);
    win.setFullScreen(true);
    logErr(`[pantallas] Playnido se había ido a otra pantalla: vuelve a la suya (${t.bounds.width}x${t.bounds.height})`);
  } catch (err) { logErr(err); }
}
let backAt = 0, appQuitting = false;   // (backAt: cuándo volvió Playnido delante; ver win.on('close'))
function bringBack(noAnim) {
  if (!win) return;
  backAt = Date.now();
  dormantOff();
  if (win.isMinimized()) win.restore();
  keepOnHome();
  if (uiMode() === 'consola') win.setFullScreen(true);
  win.show();
  // Windows no deja que una ventana de fondo se ponga delante sin más: un instante "siempre encima" la trae al frente.
  win.setAlwaysOnTop(true, 'screen-saver');
  win.focus();
  win.moveTop();
  setTimeout(() => { if (win) win.setAlwaysOnTop(false); }, 400);
  send('returned');
  if (!noAnim) send('homeAnim', 'go');   // (si estaba preparado, entra con la animación; si no, nada. Con el botón central la lanza «ready»)
}
// (quiet: lo que se abre de fondo -la consola precargada, Steam en silencio- no abre el rato en el que se dejan ver las ventanas nuevas: con
// la precarga de la consola al arrancar Windows, la ventana de Fan Control que sale en ese rato se quedaba a la vista)
function launchDetached(exe, args, cwd, env, quiet) {
  if (!quiet) extAllow();   // (lo que abre Playnido no se esconde)
  const p = spawn(exe, args || [], { cwd, detached: true, stdio: 'ignore', env: env ? { ...process.env, ...env } : process.env });
  p.on('error', () => {});
  p.unref();
  return p;
}
// Un juego o un programa, por su .exe → true si se ha abierto. (12-12-2026) los que piden permiso de administrador (Genshin Impact, juegos antiguos,
// algunos programas añadidos a mano) no se dejan abrir así (EACCES): no pasaba nada y se quedaba «Abriendo…» un minuto y medio. Esos, por el shell
// de Windows, que pregunta y los abre. Lo que viene de fuera va en variables, nunca dentro del script
function launchExe(exe, args, cwd) {
  return new Promise(res => {
    const alt = err => { if (err.code !== 'EACCES') { logErr(err); return res(false); }
      const ps = '$a = @{ FilePath = $env:PN_F; ErrorAction = \'Stop\' }; if ($env:PN_A) { $a.ArgumentList = $env:PN_A }; if ($env:PN_D) { $a.WorkingDirectory = $env:PN_D }; Start-Process @a';
      psRun(ps, { PN_F: exe, PN_A: (args || []).map(a => /[\s"]|^$/.test(a) ? '"' + String(a).replace(/"/g, '\\"') + '"' : a).join(' '), PN_D: cwd || '' }, 120000).then(r => { if (r.err) logErr(`[abrir] ${path.basename(exe)}: ${r.err.trim().slice(0, 300)}`); res(!r.err); }, () => res(false)); };
    try { const p = launchDetached(exe, args, cwd); p.once('spawn', () => res(true)); p.once('error', alt); } catch (err) { alt(err); }
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- abrir juegos sin que se vea Steam ----------
// Mientras se abre un juego, Playnido se queda delante con su pantalla de "Abriendo…". Si aparece la ventana grande de
// Steam se minimiza. Cuando sale la ventana del juego (o el lanzador de otra tienda), Playnido se aparta.
const STEAM_RX = /\\steam(webhelper)?\.exe$/i;
const SHELLISH_RX = /\\(explorer|shellexperiencehost|startmenuexperiencehost|searchhost|searchapp|textinputhost|lockapp|applicationframehost|systemsettings|windowsterminal|conhost|taskmgr)\.exe$/i;
const isMine = p => !!p && p.toLowerCase() === process.execPath.toLowerCase();
const isSteamMain = w => STEAM_RX.test(w.path) && /^steam$/i.test(w.title.trim());
// (12-12-2026, «mejora la fluidez») encontrado, vale 10 minutos: preguntárselo a Windows paraba Playnido ~55 ms cada vez, y con un juego actualizándose era cada 2 s
let steamExeC = { at: 0, v: null };
function steamExe() {
  if (steamExeC.v && Date.now() - steamExeC.at < 10 * 60e3 && fs.existsSync(steamExeC.v)) return steamExeC.v;
  try {
    const out = require('./lib/regq').leeYa(['HKCU\\Software\\Valve\\Steam', '/v', 'SteamExe']);
    const m = out.match(/SteamExe\s+REG_SZ\s+(.+)/); steamExeC = { at: Date.now(), v: m ? m[1].trim().replace(/\//g, '\\') : null }; return steamExeC.v;
  } catch { return null; }
}
const procRunning = name => new Promise(r => execFile('tasklist', ['/FI', `IMAGENAME eq ${name}`, '/NH', '/FO', 'CSV'], { windowsHide: true }, (e, out) => r(new RegExp(name.replace('.', '\\.'), 'i').test(String(out || '')))));
// El botón central del mando: que no abra Steam (su ajuste «El botón Guía enfoca Steam», Controller_CheckGuideButton en config.vdf).
// Steam reescribe ese archivo al cerrarse, así que se escribe con Steam cerrado: si está abierto (y no se está jugando) se cierra,
// se pone el ajuste y se vuelve a abrir en segundo plano. Solo hace falta una vez; se vuelve a poner en Steam › Ajustes › Mando.
async function steamGuideOff(opt) {
  if (uiMode() !== 'consola') return;   // (en modo escritorio, Steam como lo tengas)
  const exe = steamExe(); if (!exe || !fs.existsSync(exe)) return;   // (sin Steam en este PC: nada que hacer; se mira otra vez más tarde)
  const cfg = path.join(path.dirname(exe), 'config', 'config.vdf');
  let txt; try { txt = fs.readFileSync(cfg, 'utf8'); } catch { return; }
  // Los dos ajustes de Steam que usan el botón central: «El botón Guía enfoca Steam» y Steam Input para mandos de Xbox (con él,
  // en los juegos de Steam el botón abre su menú). Los juegos siguen viendo el mando normal (como uno de Xbox).
  // (el usuario: «se sigue abriendo Steam al dar botones, bloquéalo») y sus atajos del botón Guía (Guía + otro botón: captura, teclado,
  // Big Picture…; SteamController_Enable_Chord): en modo consola el botón central es de Playnido
  const KEYS = ['Controller_CheckGuideButton', 'SteamController_XBoxSupport', 'SteamController_Enable_Chord'];
  const done = t => KEYS.every(k => new RegExp('"' + k + '"\\s+"0"').test(t));
  // (el usuario: "bloquea que se abran las estadísticas de Steam al dar una vez al botón del centro dentro de un juego") algunos juegos
  // traen Steam Input forzado por su editor (Sparking Zero, p. ej.): con él, el botón central abre el menú de Steam encima del juego
  // aunque esté quitado en general. Se le quita a cada juego de Steam (UseSteamControllerConfig "0" en el localconfig.vdf de cada usuario)
  const ids = (games || []).filter(g => g.store === 'steam' && /^\d+$/.test(String(g.id))).map(g => String(g.id));
  // (el usuario: «en mi otro PC se abre lo de Steam al darle al botón del centro metido en un juego de Steam») también los instalados
  // que Playnido aún no tenía en su lista (otra biblioteca de Steam, cuenta sin conectar…): sus appmanifest en todas las bibliotecas
  try {
    const sp = path.dirname(exe), libs = new Set([path.join(sp, 'steamapps')]);
    const lf = fs.readFileSync(path.join(sp, 'steamapps', 'libraryfolders.vdf'), 'utf8');
    for (const m of lf.matchAll(/"path"\s+"([^"]+)"/g)) libs.add(path.join(m[1].replace(/\\\\/g, '\\'), 'steamapps'));
    for (const d of libs) { let l = []; try { l = fs.readdirSync(d); } catch {} for (const f of l) { const m = f.match(/^appmanifest_(\d+)\.acf$/i); if (m && !ids.includes(m[1])) ids.push(m[1]); } }
  } catch {}
  const locals = () => { try { const u = path.join(path.dirname(exe), 'userdata'); return fs.readdirSync(u).map(d => path.join(u, d, 'config', 'localconfig.vdf')).filter(f => fs.existsSync(f)); } catch { return []; } };
  const localsDone = () => locals().every(f => { try { return !steamLocalPatch(fs.readFileSync(f, 'utf8'), ids); } catch { return true; } });
  if (done(txt) && localsDone()) return;
  // (qué falta, para error.log: si en otro PC no se queda, ahí se ve qué es lo que Steam quita)
  const falta = [...KEYS.filter(k => !new RegExp('"' + k + '"\\s+"0"').test(txt)), ...(locals().some(f => { try { return !!steamOverlayOff(fs.readFileSync(f, 'utf8')); } catch { return false; } }) ? ['EnableGameOverlay'] : []),
    ...(locals().some(f => { try { return !!steamInputPatch(fs.readFileSync(f, 'utf8'), ids); } catch { return false; } }) ? ['juegos'] : [])].join(', ');
  const was = await procRunning('steam.exe');
  if (was && opt && opt.closedOnly) return;   // (al abrir un juego: solo si Steam está cerrado, sin esperar a cerrarlo)
  if (was) {
    // (jugando, aunque sea un juego de Steam abierto fuera de Playnido: su menú gameoverlayui está cargado): luego
    if ((tracker && tracker.running.size) || await procRunning('gameoverlayui64.exe') || await procRunning('gameoverlayui.exe')) { logErr('[steam] botón central: jugando, se pone luego'); return; }
    // (11-12-2026, el usuario acepta que Steam se cierre y se vuelva a abrir en silencio, pero solo cuando haga falta y sin juego: tampoco
    // mientras Playnido abre un juego o instala uno de Steam, con un juego de Steam abierto fuera de Playnido -RunningAppID, ahora que sin
    // menú de Steam en el juego ya no hay gameoverlayui- ni con Steam descargando: luego)
    if (launching || installing) return;
    if (steamRunningApp()) { logErr('[steam] botón central: Steam tiene un juego abierto, se pone luego'); return; }
    if (steamDownloading()) { logErr('[steam] botón central: Steam está descargando, se pone luego'); return; }
    // (si Steam lo vuelve a quitar cada vez que arranca -la nube de Steam, otro programa…-, no se le cierra una y otra vez: dos veces en 6 h
    // como mucho; queda dicho en error.log)
    const now = Date.now(); steamRestarts = steamRestarts.filter(t => now - t < 6 * 3600e3);
    if (steamRestarts.length >= 2) { if (!steamRestartsSaid) { steamRestartsSaid = true; logErr('[steam] botón central: Steam lo vuelve a quitar al arrancar (falta ' + falta + '): no se le cierra más por ahora'); } return; }
    steamRestarts.push(now);
    logErr('[steam] botón central: falta ' + falta + ': se cierra Steam para ponerlo');
    launchDetached(exe, ['-shutdown'], path.dirname(exe), null, true);
    for (let i = 0; i < 90 && await procRunning('steam.exe'); i++) await sleep(1000);
    if (await procRunning('steam.exe')) { logErr('[steam] botón central: Steam no se ha cerrado, se pone luego'); return; }
    try { txt = fs.readFileSync(cfg, 'utf8'); } catch { return; }
  }
  const nl = txt.includes('\r\n') ? '\r\n' : '\n';
  for (const k of KEYS) txt = txt.replace(new RegExp('^[ \\t]*"' + k + '"[^\\n]*\\n', 'gm'), '');
  const m = txt.match(/"Steam"\s*\{[ \t]*\r?\n/);
  if (m) {
    try { if (!fs.existsSync(cfg + '.antes-playnido')) fs.copyFileSync(cfg, cfg + '.antes-playnido'); } catch {}
    const at = m.index + m[0].length;
    if (!done(txt)) try { fs.writeFileSync(cfg, txt.slice(0, at) + KEYS.map(k => '\t\t\t\t"' + k + '"\t\t"0"' + nl).join('') + txt.slice(at)); } catch {}
  }
  for (const f of locals()) {
    try { const t = fs.readFileSync(f, 'utf8'), n = steamLocalPatch(t, ids); if (n) { if (!fs.existsSync(f + '.antes-playnido')) fs.copyFileSync(f, f + '.antes-playnido'); fs.writeFileSync(f, n); } } catch (err) { logErr(err); }
  }
  if (was) { steamCheckAfterStart = true; launchDetached(exe, ['-silent'], path.dirname(exe), null, true); }
  try { logErr('[steam] botón central: ' + (done(fs.readFileSync(cfg, 'utf8')) ? 'quitado de Steam' : 'no se ha podido escribir config.vdf') + (localsDone() ? ' · menú de Steam en el juego quitado' : ' · no se ha podido escribir localconfig.vdf') + (was ? ' · Steam se vuelve a abrir en silencio' : '')); } catch {}
}
// (11-12-2026, el usuario: «sigue abriéndose la mierda de Steam de la hora y resumen de juego y volver al juego y una barra de tareas
// rápida y una de amigos al pulsar una vez el botón del centro en un juego de Steam») eso es la interfaz de Steam en el juego (el
// «overlay»). Comprobado en este PC: con los ajustes del mando quitados, Steam sigue leyendo el botón Guía (steam/logs/controller_ui.txt:
// «Guide button sent to JS» en cada pulsación) y la interfaz del juego, si está cargada, se abre y se cierra con él sin mirar ningún
// ajuste (gameoverlay_renderer.txt: «Showing overlay»). OverlayAppEnable "0" por juego NO la quita: Steam lo guarda pero carga igual
// gameoverlayui64.exe (probado con Duck Game y Dark Souls III). Lo que sí: «Activar la interfaz de Steam en el juego» de Steam › Ajustes
// › En el juego, EnableGameOverlay "0" en el bloque "system" de localconfig.vdf (UserLocalConfigStore): con él Steam ya no abre
// gameoverlayui64 en ningún juego y no hay nada que se pueda abrir. Steam lo tiene en memoria y lo vuelve a escribir al cerrarse, así que
// se pone con Steam cerrado (steamGuideOff). Devuelve el texto cambiado o null si ya está
function steamOverlayOff(t) {
  const nl = t.includes('\r\n') ? '\r\n' : '\n';
  const m = t.match(/\n\t"system"[ \t]*\r?\n\t\{[ \t]*\r?\n/i);
  if (!m) {
    const r = t.match(/"UserLocalConfigStore"[ \t]*\r?\n\{[ \t]*\r?\n/i);
    if (!r) return null;
    const at = r.index + r[0].length;
    return t.slice(0, at) + '\t"system"' + nl + '\t{' + nl + '\t\t"EnableGameOverlay"\t\t"0"' + nl + '\t}' + nl + t.slice(at);
  }
  const open = m.index + m[0].length, close = t.indexOf('\n\t}', open - 1);
  if (close < 0) return null;
  const body = t.slice(open, close);
  if (/^\t\t"EnableGameOverlay"\s+"0"/m.test(body)) return null;
  if (/^\t\t"EnableGameOverlay"/m.test(body)) return t.slice(0, open) + body.replace(/^(\t\t"EnableGameOverlay"\s+)"[^"]*"/m, '$1"0"') + t.slice(close);
  return t.slice(0, open) + '\t\t"EnableGameOverlay"\t\t"0"' + nl + t.slice(open);
}
// localconfig.vdf con todo lo de Playnido puesto (null si ya estaba): la interfaz de Steam en el juego, quitada; y en cada juego, su Steam Input
function steamLocalPatch(t, ids) {
  const a = steamOverlayOff(t) || t, b = steamInputPatch(a, ids) || a;
  return b === t ? null : b;
}
// ¿Steam tiene un juego abierto? (HKCU › Software › Valve › Steam › RunningAppID: el número del juego, 0 sin ninguno)
function steamRunningApp() {
  try { const out = require('child_process').execFileSync('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'RunningAppID'], { windowsHide: true, timeout: 5000 }).toString(); const m = out.match(/RunningAppID\s+REG_DWORD\s+0x([0-9a-f]+)/i); return m ? parseInt(m[1], 16) : 0; } catch { return 0; }
}
// ¿Steam está descargando, instalando o verificando algo? (StateFlags del appmanifest: actualización en marcha, empezada, descargando,
// preparando, aplicando, verificando…; «hace falta actualizar» a secas no, que puede estar así días)
// (1024, «actualización empezada», no: se queda así con la descarga en pausa)
const STEAM_BUSY_FLAGS = 256 | 65536 | 131072 | 262144 | 524288 | 1048576 | 2097152 | 4194304;
function steamDownloading() {
  for (const d of steamAppsDirs()) {
    let l = []; try { l = fs.readdirSync(d); } catch {}
    for (const f of l) {
      if (!/^appmanifest_\d+\.acf$/i.test(f)) continue;
      try { const m = fs.readFileSync(path.join(d, f), 'utf8').match(/"StateFlags"\s+"(\d+)"/); if (m && (+m[1] & STEAM_BUSY_FLAGS)) return true; } catch {}
    }
  }
  return false;
}
// Después de cada arranque de Steam (lo abra Playnido o no) se mira que lo puesto sigue: steam/logs/configstore_log.txt apunta cada vez que
// Steam carga la configuración de un usuario («Loaded store 'userlocal'»). Si Steam lo ha quitado, se apunta en error.log y se vuelve a
// poner (steamGuideOff: con Steam cerrado y sin juego). Mirar el tamaño del archivo cada 15 s no cuesta nada
let steamCheckAfterStart = false, steamCfgLog = null, steamRestarts = [], steamRestartsSaid = false;
function steamStartWatch() {
  const exe = steamExe(); if (!exe) return;
  const f = path.join(path.dirname(exe), 'logs', 'configstore_log.txt');
  let size = -1;
  try { size = fs.statSync(f).size; } catch {}
  steamCfgLog = setInterval(() => {
    let st; try { st = fs.statSync(f); } catch { return; }
    if (size < 0 || st.size < size) { size = st.size; return; }   // (primera vez, o Steam ha empezado el archivo de nuevo)
    if (st.size === size) return;
    let add = '';
    try { const fd = fs.openSync(f, 'r'); const b = Buffer.alloc(Math.min(st.size - size, 256 * 1024)); fs.readSync(fd, b, 0, b.length, st.size - b.length); fs.closeSync(fd); add = b.toString('utf8'); } catch {}
    size = st.size;
    if (!/Loaded store 'userlocal'/i.test(add)) return;
    // (Steam acaba de arrancar o de entrar con un usuario: se mira cuando ya ha cargado todo)
    setTimeout(() => steamCheckSettings(), 20000);
  }, 15000);
}
function steamCheckSettings() {
  if (uiMode() !== 'consola') return;
  const exe = steamExe(); if (!exe) return;
  const sp = path.dirname(exe);
  let cfgOk = false, ovOk = true;
  try { const t = fs.readFileSync(path.join(sp, 'config', 'config.vdf'), 'utf8'); cfgOk = ['Controller_CheckGuideButton', 'SteamController_XBoxSupport', 'SteamController_Enable_Chord'].every(k => new RegExp('"' + k + '"\\s+"0"').test(t)); } catch {}
  try { for (const d of fs.readdirSync(path.join(sp, 'userdata'))) { const f = path.join(sp, 'userdata', d, 'config', 'localconfig.vdf'); if (fs.existsSync(f) && steamOverlayOff(fs.readFileSync(f, 'utf8'))) ovOk = false; } } catch {}
  const after = steamCheckAfterStart; steamCheckAfterStart = false;
  if (cfgOk && ovOk) { if (after) logErr('[steam] tras volver a abrir Steam: botón central y menú de Steam en el juego siguen quitados'); return; }
  logErr(`[steam] Steam ha arrancado sin lo de Playnido (${[cfgOk ? '' : 'botón Guía', ovOk ? '' : 'menú de Steam en el juego'].filter(Boolean).join(' y ')}): se vuelve a poner`);
  steamGuideOff().catch(() => {});
}
// localconfig.vdf con Steam Input y el menú de Steam dentro del juego quitados a esos juegos (null si ya lo están): en su bloque
// "apps" (Software › Valve › Steam › apps).
// (09-12-2026, el usuario: «en todos los juegos de Steam sigue pasando lo de que al darle al botón del centro se abre una interfaz de
// Steam, arréglalo de una vez») Steam lee el botón central por su cuenta aunque sus ajustes de mando estén quitados (su configuración
// de atajos del botón Guía va aparte) y abre su menú DENTRO del juego (steam/logs/gameoverlay_renderer.txt: «Showing overlay» justo
// después de pulsarlo). Ese menú no es una ventana: no se puede esconder desde fuera. Se quita en cada juego (OverlayAppEnable "0",
// lo mismo que desmarcar «Activar la interfaz de Steam en el juego» en sus propiedades): en modo consola el menú es el de Playnido.
// (11-12-2026: ese ajuste por juego no basta -Steam carga su interfaz igual-; lo que la quita es el general: steamOverlayOff)
const STEAM_APP_KV = [['UseSteamControllerConfig', '0'], ['OverlayAppEnable', '0']];
function steamInputPatch(t, ids) {
  const m = t.match(/\n(\t{4})"apps"\s*\r?\n\t{4}\{/i);
  if (!m || !ids.length) return null;
  const nl = t.includes('\r\n') ? '\r\n' : '\n';
  const open = m.index + m[0].length;
  let d = 1, i = open;
  for (; i < t.length && d; i++) {
    if (t[i] === '"') { i++; while (i < t.length && t[i] !== '"') { if (t[i] === '\\') i++; i++; } }
    else if (t[i] === '{') d++; else if (t[i] === '}') d--;
  }
  if (d) return null;
  const close = i - 1;
  let body = t.slice(open, close), changed = false, add = '';
  for (const id of ids) {
    const rx = new RegExp('(\\n\\t{5}"' + id + '"\\s*\\r?\\n\\t{5}\\{)([\\s\\S]*?)(\\r?\\n\\t{5}\\})');
    const b = body.match(rx);
    if (b) {
      let inner = b[2];
      for (const [k, v] of STEAM_APP_KV) {
        if (new RegExp('"' + k + '"\\s+"' + v + '"').test(inner)) continue;
        inner = new RegExp('"' + k + '"').test(inner) ? inner.replace(new RegExp('"' + k + '"\\s+"[^"]*"'), '"' + k + '"\t\t"' + v + '"') : nl + '\t\t\t\t\t\t"' + k + '"\t\t"' + v + '"' + inner;
      }
      if (inner === b[2]) continue;
      body = body.replace(rx, (x, a, _, c) => a + inner + c); changed = true;
    } else { add += nl + '\t\t\t\t\t"' + id + '"' + nl + '\t\t\t\t\t{' + STEAM_APP_KV.map(([k, v]) => nl + '\t\t\t\t\t\t"' + k + '"\t\t"' + v + '"').join('') + nl + '\t\t\t\t\t}'; changed = true; }
  }
  return changed ? t.slice(0, open) + add + body + t.slice(close) : null;
}
// Una dirección steam://: si Steam no está abierto, se abre en silencio (sin su ventana) y hace lo que pide.
async function steamUri(uri) {
  if (!(await procRunning('steam.exe'))) { const exe = steamExe(); if (exe && fs.existsSync(exe)) { launchDetached(exe, ['-silent', uri], path.dirname(exe)); return; } }
  await shell.openExternal(uri);
}
const toFront = () => { if (!win || win.isDestroyed()) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); };
let launching = null;
// Lanzadores (el de Rockstar, Paradox, 2K, CD Projekt…): pad.exe esconde su ventana y pulsa «Jugar» solo; si piden iniciar sesión, la
// enseña con el teclado de Playnido. Sus ventanas (apWins: hwnd → 'hide' | 'login') no cuentan como el juego.
const apWins = new Map();
// (apShown: ventanas de lanzador que pad.exe ha enseñado porque no ha encontrado su botón de jugar: esas sí cuentan, las maneja la persona)
const apShown = new Set();
// Lanzadores por el nombre de su .exe (el de CD Projekt -REDprelauncher, REDlauncher-, Rockstar, Paradox, GTA V, RDR2…): parte del arranque
const LAUNCHER_EXE_RX = /\\[^\\]*(launcher|dowser|playgtav|playrdr2)[^\\]*\.exe$/i;
// (fuera de la carpeta del juego, solo los que son lanzadores de un juego -el de Rockstar es «Launcher.exe»-, no las tiendas: Epic, EA…)
const LAUNCHER_OUT_RX = /\\(launcher|redlauncher|redprelauncher|paradox launcher|dowser)\.exe$/i;
const padSend = l => { try { if (padProc && padProc.stdin.writable) padProc.stdin.write(l + '\n'); } catch {} };
function apMsg(l) {
  const [, what, h, ...rest] = l.split(' ');
  if (what === 'hide') apWins.set(h, 'hide');
  else if (what === 'login') { apWins.set(h, 'login'); send('launchNote', 'login'); }
  else if (what === 'loginend') { apWins.delete(h); if (launching) launching.t0 = Date.now(); }
  else if (what === 'show') { apWins.delete(h); apShown.add(h); }
  // (12-12-2026, el usuario: «en el launcher de Larian salta una notificación que pone "los datos no coinciden" y no puedo quitarla porque no
  // puedo controlarlo con el mando») el lanzador que pad.exe enseña (sin botón de jugar que pulsar, o sin accesibilidad -el de Larian-) es de
  // un lanzador de verdad -su .exe, no una ventana de juego-: el mando lo maneja como las apps (gamePadWin)
  else if (what === 'pad') { apWins.delete(h); apShown.add(h); gamePadWin(h, 'pad.exe'); }
  else if (what === 'click') send('launchNote', 'click');
}
function apStop() { padSend('autoplay stop'); apWins.clear(); apShown.clear(); }
// Se dio por abierto sin ver su ventana (su proceso arrancó, u otra ventana se puso delante): si en 45 s no sale ninguna ventana
// del juego, Playnido vuelve delante y pregunta si cerrarlo (el proceso colgado seguía marcando «Jugando» sin que se viera nada).
// Si el proceso se cierra solo antes, se quita la marca y se avisa de que no se ha abierto.
let stuck = null;
function stuckWatch(key, pre) {
  if (stuck) clearInterval(stuck.t);
  const st = { key, t0: Date.now() }; stuck = st;
  const end = () => { clearInterval(st.t); if (stuck === st) stuck = null; };
  st.t = setInterval(async () => {
    try {
      const age = Date.now() - st.t0;
      const run = tracker && tracker.running.has(key);
      if (hiddenFor !== key) return end();
      const l = await ww.list();
      if (stuck !== st || hiddenFor !== key) return end();
      const seen = l.find(w => !w.min && w.w >= 320 && w.h >= 200 && !apWins.has(String(w.hwnd)) && (pre.length > 3 ? w.path.toLowerCase().startsWith(pre) : !isMine(w.path) && !STEAM_RX.test(w.path) && !SHELLISH_RX.test(w.path)));
      if (seen) {
        end();
        const fg = await ww.fg().catch(()=>null);
        if (!qcOpen && hiddenFor === key && fg && (isMine(fg.path || '') || STEAM_RX.test(fg.path || '')) && pre.length > 3)
          padSend('fronth ' + seen.hwnd);
        return;
      }
      if (qcOpen) return;
      if (!run && age > 8000) { end(); dormantOff(); toFront(); send('launchStuck', { key, gone: true }); return; }
      if (age > 45000) { end(); if (!run) return; dormantOff(); toFront(); send('launchStuck', { key }); }
    } catch {}
  }, 2000);
}

// ---------- actualizaciones de Steam al abrir un juego (el usuario: «si se pone a actualizar, que lo detecte, marque cuánto va y
// avise con ruido y notificación al acabar») ----------
// Steam escribe el estado en appmanifest_<id>.acf: StateFlags 4 = listo; con una actualización en marcha cambia y lleva
// BytesToDownload/BytesDownloaded (y BytesToStage/BytesStaged al instalarla).
function steamAppsDirs() {
  const exe = steamExe(); if (!exe) return [];
  const sp = path.dirname(exe), libs = new Set([path.join(sp, 'steamapps')]);
  try { const lf = fs.readFileSync(path.join(sp, 'steamapps', 'libraryfolders.vdf'), 'utf8'); for (const m of lf.matchAll(/"path"\s+"([^"]+)"/g)) libs.add(path.join(m[1].replace(/\\\\/g, '\\'), 'steamapps')); } catch {}
  return [...libs];
}
function steamManifest(id) {
  for (const d of steamAppsDirs()) {
    let s; try { s = fs.readFileSync(path.join(d, 'appmanifest_' + id + '.acf'), 'utf8'); } catch { continue; }
    const n = k => { const m = s.match(new RegExp('"' + k + '"\\s+"(\\d+)"')); return m ? +m[1] : 0; };
    return { flags: n('StateFlags'), toDl: n('BytesToDownload'), dl: n('BytesDownloaded'), toSt: n('BytesToStage'), st: n('BytesStaged') };
  }
  return null;
}
const steamUpdW = new Map();
// (11-12-2026, el usuario: «he dado a abrir Crimson Desert y ha salido que se está actualizando, me he salido porque tardaba mucho y al de
// unos minutos he vuelto a darle a abrir y no ha vuelto a avisar de que se está actualizando cuando debería») el vigilante de la primera vez
// seguía en marcha y solo avisaba si cambiaba el tanto por ciento (Steam lo apunta en el appmanifest de vez en cuando): ahora en CADA intento
// de abrirlo se avisa al momento de lo que va (force) y, con lo que ha bajado en los últimos minutos, de cuánto falta (eta, en segundos).
// dl: Steam dice en su registro que lo está descargando para abrirlo (steamLaunchWatch), aunque el appmanifest aún no lo diga
function steamUpdWatch(g, dl) {
  if (!g || g.store !== 'steam' || !/^\d+$/.test(String(g.id))) return;
  const old = steamUpdW.get(g.key);
  if (old) { old.force = true; old.t0 = Date.now(); if (dl) old.dl = true; old.tick(); return; }
  const st = { t0: Date.now(), seen: false, last: -1, force: true, dl: !!dl, samples: [], sentAt: 0 }; steamUpdW.set(g.key, st);
  const end = () => { clearInterval(st.t); steamUpdW.delete(g.key); };
  st.tick = () => {
    const m = steamManifest(g.id), age = Date.now() - st.t0, now = Date.now();
    if (!m) return end();
    const run = !!(m.flags & STEAM_BUSY_FLAGS), part = (m.flags & 2) && (m.toDl > m.dl || m.toSt > m.st);
    // (st.dl: Steam ya dice que lo descarga aunque el appmanifest aún sea el de antes -listo, con los bytes de la vez anterior-: 0 %)
    const stale = st.dl && m.flags === 4;
    const busy = st.dl || (m.flags !== 4 && (run || part || ((m.flags & 1024) && (m.toDl > m.dl || m.toSt > m.st))));
    if (busy) {
      if (launching && launching.key === g.key) launching.t0 = now;   // (actualizando no se acaba el tiempo de «Abriendo…»)
      const tot = stale ? 0 : m.toDl + m.toSt, got = stale ? 0 : m.dl + m.st, pct = tot ? Math.min(99, Math.floor(got / tot * 100)) : 0;
      // (cuánto falta: lo que ha bajado en los últimos 3 min, entre lo que queda)
      // (empieza otra descarga, o lleva minuto y medio parada -en pausa, sin red-: se mide de nuevo, sin mezclar lo de antes)
      if (got !== st.gotLast) { st.gotLast = got; st.moveAt = now; }
      if (stale || (st.samples.length && got < st.samples[st.samples.length - 1][1]) || now - (st.moveAt || now) > 90000) st.samples = [];
      if (!stale) st.samples.push([now, got]);
      while (st.samples.length > 2 && now - st.samples[0][0] > 180000) st.samples.shift();
      const [t1, b1] = st.samples[0] || [now, got], rate = now - t1 > 15000 && got > b1 ? (got - b1) / ((now - t1) / 1000) : 0;
      const eta = rate > 0 && tot > got ? Math.round((tot - got) / rate) : 0;
      if (st.force || !st.seen || pct !== st.last || (eta && now - st.sentAt > 15000)) { send('steamUpd', { key: g.key, pct, size: stale ? 0 : m.toDl, eta, again: st.seen && st.force }); st.sentAt = now; }
      if (!st.seen) logErr(`[steam] ${g.title}: Steam lo está actualizando (${pct} %, estado ${m.flags})`);
      st.seen = true; st.last = pct; st.force = false;
    } else if (st.seen && m.flags === 4) {
      end(); send('steamUpd', { key: g.key, done: true });
      notifyOverlay({ where: 'Steam', name: g.title, text: tx('Actualización terminada'), icon: g.tile || g.hero || '' });
    } else if (!st.seen && age > 25000) end();
    if (age > 6 * 3600e3) end();
  };
  st.t = setInterval(st.tick, 2000);
  st.tick();
}
// (steamLaunchWatch: Steam ha dejado de descargar para abrirlo)
const steamUpdTaskOff = key => { const s = steamUpdW.get(key); if (s) s.dl = false; };

// ---------- abrir un juego de Steam: lo que va haciendo Steam ----------
// (11-12-2026, el usuario: «he dado a abrir Kingdom Come 2 en mi otro PC y no abre a la primera, he tenido que intentarlo otra vez y a la
// segunda ponía no sé qué de script de Microsoft en lo de Steam de abriendo juego»; «The Witcher 3 también me ha abierto a la segunda»)
// antes de abrir el juego Steam puede tardar minutos: actualizarlo, instalar lo que necesita la primera vez («Ejecutando script de
// instalación (Microsoft Visual C++…)», DirectX, .NET), sincronizar la nube o preguntar algo (la nube no ha podido sincronizar, otra sesión
// jugando…). Playnido no lo sabía: a los 90 s daba el juego por «tardando», quitaba su pantalla y lo de Steam se quedaba detrás (o se
// minimizaba, si era su ventana grande). Steam apunta cada paso en steam/logs/console_log.txt («GameAction [AppID N, ActionID M] :
// LaunchApp changed task to RunningInstallScript», «… waiting for user response to SynchronizingCloud "syncfailed"», «… failed with
// AppError_16»): mientras se abre se lee lo nuevo de ese archivo, se dice en la pantalla de «Abriendo…» qué hace Steam, no se acaba el
// tiempo mientras Steam trabaja y, si Steam pregunta algo, su ventana se pone delante y se contesta con el mando (A, B y la cruceta, como al
// instalar). Si Steam no puede abrirlo, se dice. (Comprobado en este PC con Duck Game: «RunningInstallScript» 20 s la primera vez)
const STEAM_AUTO_WAIT = /^(ShowInterstitials|CreatingProcess)$/;   // (Steam las da por contestadas al momento)
const STEAM_NOTE = { DownloadingDepots: 'update', DownloadingWorkshop: 'update', RunningInstallScript: 'script', SynchronizingCloud: 'cloud', ProcessingShaderCache: 'shaders', WaitingPrevProcess: 'prev', UpdatingAppInfo: 'steam', UpdatingDRM: 'steam', VerifyingFiles: 'steam' };
let steamLW = null;
function steamLaunchWatch(g) {
  if (steamLW) steamLW.stop();
  const exe = steamExe(); if (!exe || !/^\d+$/.test(String(g.id))) return;
  const f = path.join(path.dirname(exe), 'logs', 'console_log.txt');
  let pos = 0; try { pos = fs.statSync(f).size; } catch {}
  const id = String(g.id), key = g.key, t0 = Date.now();
  const s = { task: '', taskAt: 0, wait: null, waitAt: 0, asked: false, note: '', gotAny: false, before: null };
  steamLW = s;
  ww.list().then(l => { s.before = new Set(l.map(w => w.hwnd)); }).catch(() => { s.before = new Set(); });
  const note = (n, extra) => { if (s.note === n && !extra) return; s.note = n; send('launchNote', { key, note: n, ...(extra || {}) }); };
  const askEnd = () => {
    if (!s.asked) return;
    s.asked = false; padTarget = null;
    if (s.dlgPad) padSend('apphwnd -' + s.dlgH);
    s.dlgH = null; s.dlgPad = false;
    if (launching && launching.key === key) { launching.ask = false; launching.t0 = Date.now(); }
    note('', { ask: false });
    toFront();
  };
  s.stop = () => { clearInterval(s.t); if (steamLW === s) steamLW = null; askEnd(); };
  const line = l => {
    let m = l.match(/GameAction \[AppID (\d+), ActionID \d+\] : LaunchApp changed task to (\w+)/);
    if (m && m[1] === id) { s.gotAny = true; if (m[2] !== s.task) { s.task = m[2]; s.taskAt = Date.now(); } s.wait = null; return; }
    m = l.match(/GameAction \[AppID (\d+), ActionID \d+\] : LaunchApp waiting for user response to (\w+) "([^"]*)"/);
    if (m && m[1] === id) { s.gotAny = true; if (!STEAM_AUTO_WAIT.test(m[2])) { s.wait = { task: m[2], what: m[3] }; s.waitAt = Date.now(); } return; }
    m = l.match(/GameAction \[AppID (\d+), ActionID \d+\] : LaunchApp continues with user response/);
    if (m && m[1] === id) { s.wait = null; return; }
    m = l.match(/GameAction \[AppID (\d+), ActionID \d+\] : LaunchApp failed with (\w+)/);
    if (m && m[1] === id) { s.failed = m[2]; }
  };
  // (otro intento mientras Steam sigue con el de antes -actualizándolo, o esperando una respuesta-: Steam no vuelve a apuntar los pasos. Se
  // parte de lo último que apuntó de ese juego, si es de la última hora y Steam no se ha vuelto a abrir después)
  try {
    const n = Math.min(pos, 256 * 1024), b = Buffer.alloc(n), fd = fs.openSync(f, 'r'); fs.readSync(fd, b, 0, n, pos - n); fs.closeSync(fd);
    for (const l of b.toString('utf8').split(/\r?\n/)) {
      if (/System startup time/i.test(l)) { s.task = ''; s.wait = null; s.failed = null; continue; }
      if (!l.includes('GameAction [AppID ' + id + ',')) continue;
      const t = l.match(/^\[(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)\]/);
      if (t && Date.now() - new Date(t[1] + 'T' + t[2]).getTime() > 3600e3) continue;
      line(l);
    }
    if (/^(Completed|Failed)$/.test(s.task) || s.failed) { s.task = ''; s.wait = null; s.failed = null; }
    s.gotAny = false;
    if (s.task) logErr(`[steam] ${g.title}: Steam sigue con el intento de antes (${s.task}${s.wait ? ', esperando respuesta' : ''})`);
  } catch {}
  s.t = setInterval(async () => {
    try {
      const lg = launching && launching.key === key ? launching : null;
      if (!lg || Date.now() - t0 > 60 * 60e3) return s.stop();   // (cancelado, ya abierto o una hora: se deja de mirar)
      let st; try { st = fs.statSync(f); } catch { return; }
      if (st.size < pos) pos = 0;   // (Steam ha empezado el archivo de nuevo; el de antes es console_log.previous.txt)
      if (st.size > pos) {
        const n = Math.min(st.size - pos, 512 * 1024), b = Buffer.alloc(n);
        try { const fd = fs.openSync(f, 'r'); fs.readSync(fd, b, 0, n, st.size - n); fs.closeSync(fd); } catch { return; }
        pos = st.size;
        for (const l of b.toString('utf8').split(/\r?\n/)) if (l.includes('GameAction [AppID ' + id + ',')) line(l);
      }
      if (s.failed) {
        logErr(`[steam] ${g.title}: Steam no lo ha podido abrir (${s.failed}, en ${s.task || '?'})`);
        note('failed', { code: s.failed });
        const why = s.failed; s.stop(); if (lg.done) lg.done('steamfail:' + why); return;
      }
      // Steam pregunta algo (no lo que contesta él solo): su ventana delante y el mando para ella
      if (s.wait && !s.asked && Date.now() - s.waitAt > 1200) {
        const all = await ww.list().catch(() => []);
        const ok = w => STEAM_RX.test(w.path) && w.w >= 200 && w.h >= 120 && !/^(lista de amigos|friends list|amigos|friends)$/i.test(String(w.title).trim());
        const nw = all.filter(w => ok(w) && !w.min && !isSteamMain(w) && !(s.before && s.before.has(w.hwnd)));
        const dlg = nw[0] || all.find(w => ok(w) && !w.min && !isSteamMain(w)) || all.find(w => ok(w) && isSteamMain(w));
        s.asked = true; lg.ask = true;
        logErr(`[steam] ${g.title}: Steam pregunta algo para abrirlo (${s.wait.task} «${s.wait.what}»)${dlg ? ': su ventana «' + String(dlg.title).slice(0, 60) + '» delante, con el mando' : ': no se encuentra su ventana'}`);
        // (el mando en su ventana: pad.exe -«appdlg»- o, sin él, desde la ventana de Playnido; padDlg)
        if (dlg) { await ww.front(dlg.hwnd).catch(() => {}); s.dlgH = dlg.hwnd; s.dlgPad = padDlg(dlg.hwnd); }
        note('ask', { ask: true, what: s.wait.task, found: !!dlg, pad: !!s.dlgPad });
      } else if (s.asked && !s.wait) askEnd();
      else if (s.asked && s.dlgH) {
        // (su ventana se ha cerrado sin que Steam apunte la respuesta -cancelada-: el mando vuelve a Playnido y el tiempo vuelve a contar)
        const open = (await ww.list().catch(() => [])).some(w => w.hwnd === s.dlgH);
        if (open) s.goneAt = 0; else if (!s.goneAt) s.goneAt = Date.now(); else if (Date.now() - s.goneAt > 3000) { s.wait = null; s.goneAt = 0; s.task = ''; s.gotAny = true; askEnd(); return; }
      }
      if (s.asked) { lg.t0 = Date.now(); return; }   // (contestando: no se acaba el tiempo)
      if (s.task === 'Completed') {
        // (el proceso del juego ya está creado: desde aquí cuenta el tiempo para ver su ventana; si Steam ha tardado, pad.exe vuelve a
        // vigilar el lanzador del juego, que solo vigila 2 min)
        lg.t0 = Date.now(); note('');
        if (Date.now() - (lg.apAt || 0) > 60000) { lg.apAt = Date.now(); padSend('autoplay ' + (lg.pre || '-')); }
        steamUpdTaskOff(key); return s.stop();
      }
      if (s.task) {
        lg.t0 = Date.now();   // (Steam trabaja: no se acaba el tiempo de «Abriendo…»)
        const n = STEAM_NOTE[s.task] || '';
        // (actualizándolo: lo dice el aviso de la actualización, con lo que va -steamUpdWatch-)
        if (n === 'update' && !s.updOn) { s.updOn = true; steamUpdWatch(g, true); }
        else if (n !== 'update' && s.updOn) { s.updOn = false; steamUpdTaskOff(key); }
        // (lo que pasa al momento -casi siempre- no se dice: solo si dura)
        if (n && n !== 'update' && Date.now() - s.taskAt > 1500) note(n); else if (!n) note('');
      } else if (!s.gotAny && Date.now() - t0 > 8000) {
        // (Steam aún no ha empezado: se está abriendo, se actualiza él mismo o pide iniciar sesión)
        note('steamwait');
        if (Date.now() - t0 < 4 * 60e3) lg.t0 = Date.now();
      }
    } catch {}
  }, 700);
}

function watchLaunch(key, dir) {
  if (launching) clearInterval(launching.t);
  let pre = String(dir || '').toLowerCase().replace(/\//g, '\\');
  if (pre.endsWith('.exe')) pre = pre.replace(/[^\\]+$/, '');
  if (pre && !pre.endsWith('\\')) pre += '\\';
  // (ask: Steam está preguntando algo -steamLaunchWatch-: su ventana no se minimiza; apAt: cuándo empezó pad.exe a vigilar lanzadores)
  const st = { key, t0: Date.now(), busy: false, pre, ask: false, apAt: Date.now() };
  launching = st;
  apWins.clear(); apShown.clear(); padSend('autoplay ' + (pre || '-'));
  // Con el juego ya abierto, Playnido se queda detrás SIN minimizarse (preparado en negro para la animación de vuelta): así vuelve al
  // instante con el botón central (una ventana minimizada tarda ~1 s en volver a pintarse). Se pone delante la ventana del juego;
  // si no se encuentra ninguna, se minimiza como antes.
  const done = async (why, gw) => {
    if (launching !== st) return;
    // (11-12-2026: para saber en otro PC por qué no se abrió a la primera: qué hacía Steam, si había un lanzador escondido, si su proceso estaba)
    if (why !== 'game') { try { logErr(`[juego] ${key}: no se ha visto abrirse (${why}${steamLW && steamLW.task ? ', Steam en ' + steamLW.task : ''}${apWins.size ? ', lanzador escondido' : ''}${tracker && tracker.running.has(key) ? ', su proceso está abierto' : ''})`); } catch {} }
    clearInterval(st.t); launching = null; apStop();
    if (String(why).startsWith('steamfail:')) fpsobj.cancelLaunch(key,'failed').catch(logErr);
    send('launched', { key, why });
    if (why !== 'game' || !win || win.isDestroyed()) return;
    hiddenFor = key;
    extGameAt = Date.now();   // (12-12-2026: los programas de fondo encima del juego, mirados cada 2 s otra vez en sus primeros 90 s: extGameTick)
    if (!gw) stuckWatch(key, pre);
    try {
      if (!gw && pre.length > 3) gw = (await ww.list()).find(w => w.path.toLowerCase().startsWith(pre) && !w.min && w.w >= 320 && w.h >= 200 && !apWins.has(String(w.hwnd)));
      const fg = await ww.fg();
      const gameFront = fg && fg.path && !isMine(fg.path) && !STEAM_RX.test(fg.path) && !SHELLISH_RX.test(fg.path);
      if (gw) await ww.front(gw.hwnd);
      if (gw || gameFront) {
        send('homeAnim', 'pre'); dormantOn('juego');
        sinbordes.shown(key).catch(logErr);
        // (el usuario, con dos monitores: «se escucha el juego pero no se ve su ventana») Windows a veces no deja que otra ventana se
        // ponga delante y Playnido, en negro y a pantalla completa, lo tapaba. Se comprueba: si sigue Playnido delante, se pide otra vez
        // desde el ayudante del mando (que sí puede) y, si tampoco, Playnido se minimiza
        // (el usuario: «sigue fallando lo de abrir Dark Souls, que no se vea y se buguee») los juegos a pantalla completa exclusiva (Dark
        // Souls III, los de FromSoftware…) cambian de ventana al pasar a pantalla completa y, si en ese momento no tienen el foco, se quedan
        // minimizados o en negro detrás de Playnido. Se mira varias veces en los primeros segundos (no solo a los 1,5 s): si Playnido sigue
        // delante, la ventana del juego (la de ahora, aunque esté minimizada) se pone delante desde el ayudante del mando; si tampoco, Playnido
        // se minimiza para no taparlo
        if (gw || pre.length > 3) (async () => {
          for (const t of [350, 850, 1600, 3000, 5500, 9000]) {
            await sleep(t);
            try {
              if (hiddenFor !== key || !win || win.isDestroyed() || win.isMinimized()) return;
              // (10-12-2026) con el menú rápido abierto (pedido con el botón central nada más abrirse el juego), no: el juego se ponía encima
              // del menú y Playnido se minimizaba. Al cerrarlo, pad.exe vuelve al juego («back»)
              if (qcOpen) continue;
              const mine = async () => { const f = await ww.fg(); return !!f && (isMine(f.path || '') || (pre.length > 3 && STEAM_RX.test(f.path || ''))); };
              if (!await mine()) continue;
              let h = gw?.hwnd;
              if (pre.length > 3) { const l = (await ww.list().catch(() => [])).filter(w => w.path.toLowerCase().startsWith(pre) && w.w >= 320 && w.h >= 200 && !apWins.has(String(w.hwnd))); const n = l.filter(notLauncher).sort((a,b)=>Number(!!a.min)-Number(!!b.min) || b.w*b.h-a.w*a.h)[0]; h = n?.hwnd; }
              if (!h || hiddenFor !== key || qcOpen) continue;
              padSend('fronth ' + h); await sleep(650);
              if (hiddenFor === key && !qcOpen && await mine()) { logErr('[juego] su ventana no se ponía delante: Playnido se minimiza'); win.minimize(); return; }
            } catch {}
          }
        })();
        return;
      }
    } catch {}
    win.minimize();
    dormantOn('juego');
  };
  st.done = done;   // (steamLaunchWatch: Steam dice que no ha podido abrirlo)
  // (11-12-2026, el usuario: «The Witcher 3 no sé por qué pero también me ha abierto a la segunda») con Steam, The Witcher 3 abre primero el
  // lanzador de CD Projekt (REDprelauncher / REDlauncher, en la carpeta del juego), y otros el suyo (Rockstar, Paradox…). Su proceso en la
  // carpeta del juego hacía que el juego se diese por abierto antes de que pad.exe escondiera su ventana y pulsara «Jugar» (y entonces
  // dejaba de vigilar): ahora el lanzador es parte del arranque y se espera al juego de verdad. Sus ventanas solo cuentan como el juego si
  // pad.exe las enseña (no ha encontrado su botón de jugar: «ap show») o si llevan 30 s a la vista
  const lpOnly = () => { const ps = pre.length > 3 && tracker && tracker.paths ? tracker.paths.filter(p => p.startsWith(pre)) : []; return ps.length > 0 && ps.every(p => LAUNCHER_EXE_RX.test(p)); };
  const lSeen = new Map();
  const notLauncher = w => { const p = String(w.path || ''); if (!(pre.length > 3 && p.toLowerCase().startsWith(pre) ? LAUNCHER_EXE_RX : LAUNCHER_OUT_RX).test(p) || apShown.has(String(w.hwnd))) return true; const h = String(w.hwnd); if (!lSeen.has(h)) lSeen.set(h, Date.now()); return Date.now() - lSeen.get(h) > 30000; };
  st.t = setInterval(async () => {
    if (launching !== st || st.busy) return;
    st.busy = true;
    try {
      const age = Date.now() - st.t0;
      const onlyL = lpOnly();
      // El proceso suele aparecer antes de la ventana (splash, precarga, cambio de ejecutable).
      // Conserva la vigilancia hasta encontrar una ventana real, con salida para juegos sin ventana enumerable.
      const processReady = tracker?.running.has(key) && !apWins.size && !onlyL;
      st.processAt = processReady ? (st.processAt || Date.now()) : 0;
      if (processReady && (!pre || pre.length <= 3 || Date.now() - st.processAt >= 12000)) return done('game');
      // (el lanzador ya está en marcha y pad.exe lleva rato vigilando -Steam tardó en abrirlo-: que vuelva a empezar, que solo vigila 2 min)
      if (onlyL && Date.now() - st.apAt > 90000) { st.apAt = Date.now(); st.t0 = Date.now(); padSend('autoplay ' + (pre || '-')); logErr('[juego] lanzador del juego en marcha: se vuelve a vigilar para pulsar «Jugar»'); }
      const all = await ww.list();
      if (launching !== st) return;
      // La ventana grande de Steam no se enseña: se minimiza y Playnido vuelve delante con su "Abriendo…"
      // (salvo si Steam está preguntando algo para poder abrir el juego: entonces se contesta en su ventana, con el mando)
      let hid = false;
      for (const w of all) if (isSteamMain(w) && !w.min && !st.ask) { await ww.minimize(w.hwnd); hid = true; }
      // (Playnido delante otra vez solo si lo que hay delante es Steam o nada: si el juego ya ha sacado su ventana, quitarle el foco mientras
      // arranca lo dejaba minimizado o en negro -Dark Souls III-)
      if (hid) { const f = await ww.fg().catch(() => null); if (!f || !f.path || STEAM_RX.test(f.path) || isMine(f.path) || SHELLISH_RX.test(f.path)) toFront(); }
      const gw = pre.length > 3 && all.filter(w => w.path?.toLowerCase().startsWith(pre) && !w.min && w.w >= 320 && w.h >= 200 && !apWins.has(String(w.hwnd)) && notLauncher(w))
        .sort((a,b)=>b.w*b.h-a.w*a.h)[0];
      if (gw) { await done('game', gw); return; }
      // Otra ventana delante que no es Playnido, Steam ni Windows (el juego o el lanzador de su tienda)
      const fg = await ww.fg();
      if (!processReady && age > 1500 && fg && fg.path && !apWins.has(String(fg.hwnd)) && !isMine(fg.path) && !STEAM_RX.test(fg.path) && !SHELLISH_RX.test(fg.path) && fg.w >= 320 && fg.h >= 200 && notLauncher(fg)) return done('game');
      // (con el t0 de ahora, no el del principio de la vuelta: el lanzador solo o Steam trabajando lo acaban de mover)
      if (Date.now() - st.t0 > 90000 && ![...apWins.values()].includes('login')) done('timeout');   // (iniciando sesión en el lanzador no se acaba el tiempo)
    } catch {} finally { st.busy = false; }
  }, 500);
}

// ---------- ventana y barra de tareas ----------
// (sin el foco pero en pantalla completa: el auxiliar mira si hay otra ventana delante de verdad; si el foco se lo ha llevado una
// ventana invisible, Playnido sigue tapándolo todo y la barra no tiene que salir. Y, con Playnido sin nada en marcha, lo recupera:
// la consola precargada se lo llevaba al abrirse, escondida, y el mando no hacía nada hasta tocar el teclado)
let installing = false, gameSeenAt = 0, steamAfterT = null;
const idle = () => !launching && !dormant && !ceMode && !(pre && pre.shown) && !installing && Date.now() - gameSeenAt > 20000;
function syncTaskbar() {
  if (!win || win.isDestroyed()) return;
  if (uiMode() === 'consola' && !anchored()) return taskbar.show('consola libre');   // (sin anclar: la barra de Windows, como con cualquier programa)
  if (!win.isVisible() || win.isMinimized() || !win.isFullScreen()) taskbar.show(!win.isVisible() ? 'ventana oculta' : win.isMinimized() ? 'minimizado' : 'sin pantalla completa');
  else if (win.isFocused()) taskbar.hide();
  else taskbar.away(idle());
}
// (12-12-2026) el modo se decidía solo al perder el foco: si en ese momento aún no tocaba recuperarlo (un juego recién cerrado), ya no se
// volvía a mirar y Playnido se quedaba delante sin foco. Sin él, se mira cada 2 s (si no cambia nada, no se hace nada)
setInterval(() => { try { if (win && !win.isDestroyed() && uiMode() === 'consola' && !dormant && !win.isFocused()) syncTaskbar(); } catch {} }, 2000);
function create() {
  const desk = uiMode() === 'escritorio';
  win = new BrowserWindow({
    ...(desk ? { ...deskBounds(), minWidth: 900, minHeight: 560 } : (() => { const b = homeDisplay().bounds; return { x: b.x, y: b.y, width: b.width, height: b.height, fullscreen: true }; })()),
    backgroundColor: '#05070b', autoHideMenuBar: false, title: 'Playnido', icon: path.join(__dirname, 'assets', 'icon.ico'),   // (su icono: el nido con las consolas)
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, autoplayPolicy: 'no-user-gesture-required', backgroundThrottling: false },
  });
  win.setMenuBarVisibility(false);   // (sin barra de menú: ni con Alt sale «File Edit View…»)
  if (desk && readJ('config.json', {}).winMax) win.maximize();
  // En modo escritorio se recuerda dónde y de qué tamaño estaba la ventana
  let boundsT = null;
  const saveBounds = () => { clearTimeout(boundsT); boundsT = setTimeout(() => {
    if (!win || win.isDestroyed() || uiMode() !== 'escritorio' || win.isFullScreen() || win.isMinimized()) return;
    const c = readJ('config.json', {}); c.winMax = win.isMaximized(); if (!c.winMax) c.winBounds = win.getBounds(); writeJ('config.json', c);
  }, 500); };
  win.on('resize', saveBounds); win.on('move', saveBounds); win.on('maximize', saveBounds); win.on('unmaximize', saveBounds);
  // La animación de vuelta (renderer: homing / homeGo): al minimizarse se deja en negro, al volver entra
  win.on('minimize', () => send('homeAnim', 'pre'));
  win.on('restore', () => { if (!homePending) send('homeAnim', 'go'); });   // (con el botón central, la lanza «ready»)
  // NEXO_TAB / NEXO_STORE: solo para pruebas (abrir en una sección o con una tienda abierta).
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'), { hash: process.env.NEXO_TAB || '' });
  win.webContents.once('did-finish-load', () => bootMark('pagina'));
  // Como una consola, nunca una pantalla en blanco ni congelada (el usuario: «que vaya lo más parecido a una consola y que no falle
  // nunca»): si la página se cae (falta de memoria, un fallo de la gráfica, un fallo de Chromium) se vuelve a cargar sola; si se queda
  // colgada 15 s, se reinicia. Con 3 caídas en 2 minutos se espera más entre una y otra (un fallo que se repite no hace un bucle)
  const falls = [];
  const revive = why => {
    const now = Date.now(); while (falls.length && now - falls[0] > 120000) falls.shift(); falls.push(now);
    const wait = falls.length >= 3 ? 10000 : 600;
    logErr(new Error(`[ventana] ${why}: se vuelve a cargar en ${wait / 1000} s (${falls.length} en 2 min)`));
    setTimeout(() => { try { if (win && !win.isDestroyed()) win.webContents.reloadIgnoringCache(); } catch (err) { logErr(err); } }, wait);
  };
  pageErrLog(win.webContents, 'inicio');
  win.on('blur', () => { if (qcInline) qcBlur(win); });
  win.webContents.on('render-process-gone', (e, d) => { if (qcInline) qcClose(true, true); if (d && d.reason !== 'clean-exit') revive(`la página se ha cerrado (${d.reason}, código ${d.exitCode})`); });
  win.webContents.on('did-fail-load', (e, code, desc, url, main) => { if (main && code !== -3) revive(`no se ha podido cargar la página (${code} ${desc})`); });
  let hung = null;
  win.on('unresponsive', () => {
    clearTimeout(hung);
    hung = setTimeout(() => {
      hung = null;
      try { if (win && !win.isDestroyed()) { logErr(new Error('[ventana] colgada 15 s: se reinicia la página')); win.webContents.forcefullyCrashRenderer(); } } catch (err) { logErr(err); }
    }, 15000);
  });
  win.on('responsive', () => { clearTimeout(hung); hung = null; });
  // NEXO_MOVES: pulsaciones simuladas DENTRO de la app (solo pruebas), p. ej. "r,r,r".
  if (process.env.NEXO_MOVES) win.webContents.once('did-finish-load', () => setTimeout(() => {
    const keys = { r: 'ArrowRight', l: 'ArrowLeft', u: 'ArrowUp', d: 'ArrowDown' };
    process.env.NEXO_MOVES.split(',').forEach((k, i) => setTimeout(() => win.webContents.executeJavaScript(k === 'A' ? 'document.activeElement && document.activeElement.click()' : `document.dispatchEvent(new KeyboardEvent('keydown', { key: '${keys[k] || k}', bubbles: true }))`), i * (+process.env.NEXO_MOVE_MS || 350)));
    if (process.env.NEXO_JS) setTimeout(() => win.webContents.executeJavaScript(process.env.NEXO_JS).catch(() => {}), process.env.NEXO_MOVES.split(',').length * (+process.env.NEXO_MOVE_MS || 350) + 500);
  }, 6000));
  // NEXO_PROBE: prueba de diagnóstico (escribe un JSON y cierra). Solo para desarrollo.
  if (process.env.NEXO_PROBE) win.webContents.once('did-finish-load', async () => {
    const out = {};
    if (process.env.NEXO_PROBE === 'cstore') { for (const k of ['nintendo', 'xbox', 'playstation']) { try { const v = await require('./lib/consolestore').section(k, browser.session()); out[k] = { n: v.length, first: v.slice(0, 4) }; } catch (err) { out[k] = 'ERR ' + err.message; } } fs.writeFileSync(process.env.NEXO_PROBE_OUT, JSON.stringify(out, null, 1)); app.quit(); return; }
    if (process.env.NEXO_PROBE === 'prices') { for (const t of ['Split Fiction', 'ELDEN RING', 'Hollow Knight', 'Mario Kart World', 'It Takes Two', 'Fortnite']) { try { out[t] = await require('./lib/consoleprices').prices(t, ['ps', 'xbox', 'nintendo'], browser.session()); } catch (err) { out[t] = 'ERR ' + err.message; } } fs.writeFileSync(process.env.NEXO_PROBE_OUT, JSON.stringify(out, null, 1)); app.quit(); return; }
    if (process.env.NEXO_PROBE === 'psnraw') { try { out.r = await consoles.psnRawProbe(); } catch (err) { out.err = err.stack; } fs.writeFileSync(process.env.NEXO_PROBE_OUT, JSON.stringify(out, null, 1)); app.quit(); return; }
    if (process.env.NEXO_PROBE === 'friends') { try { const r = await consoles.friends(sessionFetch); out.errors = r.errors; out.n = r.list.length; out.list = r.list.slice(0, 40); const f = r.list.find(x => x.plat === 'psn'); if (f) { const d = await consoles.friendDetail('psn', f.id); out.psnDetail = { name: f.name, private: d.private, level: d.level, games: d.games.slice(0, 5), trophies: d.trophies.slice(0, 5) }; } const s = r.list.find(x => x.plat === 'steam'); if (s) { const d = await consoles.friendDetail('steam', s.id); out.steamDetail = { name: s.name, private: d.private, n: d.games.length, games: d.games.filter(g => g.minutes).slice(0, 5) }; } } catch (err) { out.err = err.stack; } fs.writeFileSync(process.env.NEXO_PROBE_OUT, JSON.stringify(out, null, 1)); app.quit(); return; }
    if (process.env.NEXO_PROBE === 'nsf') { try { const l = await consoles.nsf.list(true); out.n = l.length; out.states = l.map(f => f.state); } catch (err) { out.err = err.message; out.code = err.code; } out.conectado = !!consoles.nsf.status(); fs.writeFileSync(process.env.NEXO_PROBE_OUT, JSON.stringify(out, null, 1)); app.quit(); return; }
    if (process.env.NEXO_PROBE === 'moondump') { try { out.r = await consoles.moonDump(); } catch (err) { out.err = err.message + ' ' + (err.body || ''); } fs.writeFileSync(process.env.NEXO_PROBE_OUT, JSON.stringify(out, null, 1)); app.quit(); return; }
    if (process.env.NEXO_PROBE === 'moon') {
      const L = [];
      for (const b of ['300', '350', '400', '450', '500', '550', '650', '700', '750', '800', '900', '1000', '1200', '1500', '2000', '270', '20700', '207000', '2070000']) L.push(['2.7.0', b]);
      try { out.r = await consoles.moonProbe(L); } catch (err) { out.err = err.message + ' ' + (err.body || ''); }
      fs.writeFileSync(process.env.NEXO_PROBE_OUT, JSON.stringify(out, null, 1)); app.quit(); return;
    }
    if (process.env.NEXO_PROBE.startsWith('steamfam')) {
      const sw = require('./lib/steamweb');
      try { out.r = process.env.NEXO_PROBE.includes(':') ? await sw.famApps(process.env.NEXO_PROBE.split(':')[1]) : await sw.famProbe(); } catch (err) { out.err = err.stack; }
      fs.writeFileSync(process.env.NEXO_PROBE_OUT, JSON.stringify(out, null, 1)); app.quit(); return;
    }
    if (process.env.NEXO_PROBE === 'sync') {
      try { const r = await consoles.syncAll(sessionFetch); out.errors = r.errors; out.games = (r.psn && r.psn.games || []).map(g => [g.title, g.minutes, g.app]); out.tro = (r.psn && r.psn.trophies || []).map(t => [t.title, t.platform]); out.ngames = (r.nintendo && r.nintendo.games || []).map(g => g.title); out.nsrc = r.nintendo && r.nintendo.source; out.ntotal = r.nintendo && Math.round(r.nintendo.games.reduce((s, g) => s + g.minutes, 0) / 60); out.n = Object.fromEntries(Object.entries(r).filter(([k, v]) => v && k !== 'errors').map(([k, v]) => [k, { games: (v.games || []).length, owned: (v.owned || []).length, devices: v.devices, sample: [...(v.games || []), ...(v.owned || [])].filter(g => g.minutes).sort((x, y) => y.minutes - x.minutes).slice(0, 5).map(g => g.title + ' ' + g.minutes) }])); } catch (err) { out.err = err.stack; }
      fs.writeFileSync(process.env.NEXO_PROBE_OUT, JSON.stringify(out, null, 1)); app.quit(); return;
    }
    if (process.env.NEXO_PROBE === 'steamsync') {
      try { const r = await require('./lib/steamweb').sync(); out.fam = { n: r.family.length, stats: r.famStats, played: r.family.filter(g => g.minutes > 0).map(g => g.title + ' ' + g.minutes + ' t' + g.type).slice(0, 30), sample: r.family.slice(0, 8).map(g => g.title + ' t' + g.type) }; out.n = r.owned.length; out.user = !!r.user; out.ach = r.ach.slice(0, 5); out.sample = r.owned.slice(0, 4);
        const fid = new Set(r.family.map(g => g.id)); out.famAch = r.ach.filter(x => fid.has(x.id)).map(x => x.title + ' ' + x.cur + '/' + x.total); out.nAch = r.ach.length; const kc = r.family.find(g => g.minutes > 0); out.famList = kc ? [kc.title, (await require('./lib/steamweb').achList(kc.id)).filter(x => x.earned).length] : null; } catch (err) { out.err = err.stack; }
      fs.writeFileSync(process.env.NEXO_PROBE_OUT, JSON.stringify(out, null, 1)); app.quit(); return;
    }
    if (process.env.NEXO_PROBE.startsWith('log:')) {
      const sw = require('./lib/steamweb'); sw.capture.log = [];
      try { await sw.capture(browser.session(), 15000, process.env.NEXO_PROBE.slice(4)); } catch (err) { out.err = err.message; }
      out.log = sw.capture.log;
      fs.writeFileSync(process.env.NEXO_PROBE_OUT, JSON.stringify(out, null, 1)); app.quit(); return;
    }
    if (process.env.NEXO_PROBE.startsWith('inpage:')) {
      const [, page, ...urls] = process.env.NEXO_PROBE.split('|');
      const w = new BrowserWindow({ show: false, webPreferences: { session: browser.session(), sandbox: true, contextIsolation: true } });
      try {
        await w.loadURL(page);
        for (const u0 of urls) { const [u, post] = u0.split('@POST@'); out[u0] = await w.webContents.executeJavaScript(`fetch(${JSON.stringify(u)}, { credentials: 'include', ${post ? 'method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: ' + JSON.stringify(post) : ''} }).then(async r => { const b = new Uint8Array(await r.arrayBuffer()); let s = ''; for (const x of b.subarray(0, 150000)) s += String.fromCharCode(x); return { status: r.status, type: r.headers.get('content-type'), len: b.length, b64: btoa(s) }; }).catch(e => ({ error: String(e) }))`); }
      } catch (err) { out.err = err.message; }
      fs.writeFileSync(process.env.NEXO_PROBE_OUT, JSON.stringify(out, null, 1)); app.quit(); return;
    }
    for (const u of process.env.NEXO_PROBE.split('|')) { try { const r = await sessionFetch(u); { const buf = Buffer.from(await r.arrayBuffer()); out[u] = { status: r.status, type: r.headers.get('content-type'), body: buf.toString('utf8').slice(0, 3000000), b64: buf.subarray(0, 200000).toString('base64') }; } } catch (e) { out[u] = { error: e.message }; } }
    fs.writeFileSync(process.env.NEXO_PROBE_OUT, JSON.stringify(out, null, 1)); app.quit();
  });
  if (process.env.NEXO_STORE) win.webContents.once('did-finish-load', () => setTimeout(() => browser.open(win, process.env.NEXO_STORE), 1500));
  // NEXO_SHOTS: solo pruebas. Lista JSON de pasos [espera ms, código en la página, archivo PNG]: hace el paso y guarda una captura; al acabar, se cierra
  if (NEXO_SHOTS) win.webContents.once('did-finish-load', async () => {
    try {
      for (const [ms, js, file] of JSON.parse(NEXO_SHOTS)) {
        await sleep(ms);
        if (js) { const r = await win.webContents.executeJavaScript(js).catch(err => logErr(err)); if (process.env.NEXO_SHOTS_OUT && r !== undefined) fs.appendFileSync(process.env.NEXO_SHOTS_OUT, JSON.stringify(r) + '\n'); }
        if (file) { await sleep(700); const img = await win.webContents.capturePage(); fs.writeFileSync(file, img.toPNG()); }
      }
    } catch (err) { logErr(err); }
    app.quit();
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  for (const ev of ['focus', 'blur', 'minimize', 'restore', 'enter-full-screen', 'leave-full-screen', 'show', 'hide']) win.on(ev, () => setTimeout(syncTaskbar, 50));
  // (y cada 2 s: lo que hay en marcha cambia sin que la ventana se entere, p. ej. un juego que no llega a abrirse. Solo se le
  // dice algo al auxiliar si cambia)
  setInterval(syncTaskbar, 2000);
  // (10-12-2026) al cerrar la consola -o un juego- con Alt+F4 del teclado, la repetición de la tecla le llegaba a Playnido, que justo
  // volvía delante, y lo cerraba también: 0,75 s después de la consola, a las 13:31:37 y a las 13:38:04. En modo consola, un cierre en
  // el segundo y medio siguiente a volver a Playnido no cuenta (si es Playnido el que se cierra -apagar, actualizar-, sí)
  win.on('close', e => {
    if (appQuitting || uiMode() !== 'consola' || Date.now() - backAt > 1500) return;
    e.preventDefault();
    logErr(new Error('[ventana] cierre ignorado: llegó nada más volver a Playnido (el Alt+F4 de lo que se acababa de cerrar)'));
  });
  win.on('closed', mainClosed);
  // (12-12-2026) Windows se apaga o se cierra la sesión con un juego en pausa detrás: congelado no puede contestar y Windows se quedaba en «Esta
  // aplicación impide apagar», que con el mando no se puede quitar. Antes, se le quita la pausa (y vuelve su sonido: before-quit no llega a saltar)
  win.on('query-session-end', unlockGame);
  taskbar.setWin(win.getNativeWindowHandle().readBigUInt64LE(0));
}

// Tiempos del arranque (boot.log: los últimos arranques, para ver qué tarda)
const bootT = [];
const bootMark = what => {
  bootT.push(what + ' ' + Math.round(process.uptime() * 1000));
  if (what !== 'listo') return;
  try {
    const f = ud('boot.log'), old = fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').slice(-40) : [];
    old.push(new Date().toISOString() + (startup.isShell() ? ' [inicio]' : '') + ' ' + bootT.join(' · '));
    fs.writeFileSync(f, old.filter(Boolean).join('\n'));
  } catch {}
};
ipcMain.on('bootMark', (e, what) => bootMark(String(what)));
app.whenReady().then(() => {
  bootMark('electron');
  // (tráilers de YouTube: su reproductor para webs pide saber qué web lo usa; Playnido se presenta con su propia web)
  // (12-12-2026, revisión legal: ya no se usan los .mp4 de la eShop de Nintendo América -su servidor solo los daba haciéndose pasar por
  // Chrome, y sus condiciones de uso prohíben saltarse sus medidas-; los tráilers de Switch van con el reproductor de YouTube, ver
  // lib/trailers.js)
  try { require('electron').session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ['https://www.youtube-nocookie.com/embed/*'] }, (d, cb) => {
    d.requestHeaders.Referer = 'https://playnido2.github.io/';
    cb({ requestHeaders: d.requestHeaders }); }); } catch {}
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  // (12-12-2026, «mejora la fluidez») la ventana, lo primero: su página y la gráfica arrancan en otros procesos mientras aquí se prepara lo demás (lo que
  // pida la página se contesta al acabar esta función, con todo listo)
  create();
  // (bajado de Internet y descomprimido con Windows, cada archivo lleva la marca «de Internet»: con ella, Windows puede pedir permiso o
  // frenar los ayudantes de Playnido —mando, barra de tareas, capturadora— en otros PC. Son de Playnido: se les quita)
  try {
    const un = path.join(__dirname.replace(/app\.asar$/, 'app.asar.unpacked'), 'native'), cap = path.join(path.dirname(process.execPath), 'capture');
    const files = [path.join(un, 'pad', 'bin', 'pad.exe'), path.join(un, 'helper', 'bin', 'nxhelper.exe'), path.join(un, 'bt', 'bin', 'bt.exe'), process.execPath];
    try { for (const f of fs.readdirSync(cap)) if (/\.(exe|dll)$/i.test(f)) files.push(path.join(cap, f)); } catch {}
    for (const f of files) try { fs.unlinkSync(f + ':Zone.Identifier'); } catch {}
  } catch {}
  consoles.init(app.getPath('userData'));
  consoles.setSteamSession(browser.session());
  capPatch();   // (los arreglos de Playnido Capture que trae Playnido)
  cePath = ce.find(); nrOffOnce();
  // (la gráfica de este PC: lo que solo va con NVIDIA -Smooth Motion, VFG, RTX HDR- no se ofrece en AMD / Intel mientras la consola no
  // haya apuntado la suya; y para error.log)
  app.getGPUInfo('basic').then(g => {
    const d = (g && g.gpuDevice) || [], V = { 0x10de: 'nvidia', 0x1002: 'amd', 0x1022: 'amd', 0x8086: 'intel' };
    const pick = d.find(x => x.vendorId === 0x10de) || d.find(x => x.active) || d[0];
    ce.setGpu(pick ? V[pick.vendorId] || 'otra' : '');
    ceGpuHay = new Set(d.map(x => V[x.vendorId]).filter(Boolean));   // (las de verdad de este PC: ceGpuMal)
    logErr(`[consola] gráfica: ${d.map(x => (V[x.vendorId] || x.vendorId.toString(16)) + (x.active ? ' (activa)' : '')).join(', ') || '?'} · consola: ${cePath ? (ce.hasIni() ? 'con ajustes' : 'sin ajustes aún') : 'no instalada'}${cePath ? ' (' + cePath + ')' : ''}`);
  }).catch(() => {});
  try { ce.padOff(false); } catch {}   // (si la mejora de una app no terminó bien la última vez)
  { const c = readJ('config.json', {}); langApply(uiLang()); affiliate.setEnabled(c.affiliate !== false); regionInit(); }
  gamecats.init(app.getPath('userData'), { findId: t => require('./lib/trailers').findId(t), onNew: () => send('catsReady') });
  // (12-12-2026) una web con una verificación que no deja pasar al navegador de Playnido: en Chrome / Edge, con el mando (lib/browser.js, setExternal).
  // Con el afiliado de Playnido si la página no lo lleva ya puesto; las de IsThereAnyDeal (raw), tal cual. Sin Chrome ni Edge, en el navegador de Windows
  browser.setExternal({ tx, mouse: a => { if (!padProc || !padProc.stdin.writable) return false; padSend('mouse ' + a); return true; }, read: () => readJ('web-verif.json', {}), write: o => writeJ('web-verif.json', o), go: async (u, raw, auto) => {
    let url = u; try { if (!raw && !/[?&](awc|igr)=/i.test(u)) url = affiliate.apply(u); } catch {}
    let n = ''; try { n = new URL(u).hostname.replace(/^www\./, ''); } catch {}
    logErr(`[web] ${n}: ${auto ? 'su verificación no deja pasar al navegador de Playnido: ' : ''}abierta en el navegador del PC`);
    const r = await apps.openWeb(url).catch(e => { logErr(e); return null; });
    if (!r || r.error) { extAllow(45000, true); shell.openExternal(url).catch(logErr); }
  } });
  apps.init({ ww, padSend, launchExe, audioPids, browser, getWin: () => win, bringBack, appGone: () => appGoneBack(), extAllow: loose => extAllow(45000, loose), shortcuts: () => lista(readJ('config.json', {}).shortcuts), placeWin: (h, m) => placeWin(h, m), consola: () => uiMode() === 'consola', quiet: () => dormant, log: logErr, enabled: () => readJ('config.json', {}).appsIdle !== false, keepBg: id => id === 'discord' && readJ('config.json', {}).discordBg === true, affiliate: u => affiliate.apply(u), vfgChrome: () => readJ('config.json', {}).vfgChrome === true, webVfg: { can: () => !!cePath, wanted: webVfgWanted, start: (h, n) => webVfgStart(h, n), cover: (n, k) => vfgCover(n, false, k), uncover: () => vfgUncover(), self: selfHwnd } });
  apps.startIdle();
  // (13-12-2026: Discord de fondo al encender -menú rápido, tarjeta Discord-: un rato después de arrancar, para no quitarle nada al arranque)
  if (readJ('config.json', {}).discordBg === true) setTimeout(() => apps.openBg('discord').catch(logErr), 15000);
  require('./lib/keyprices').setLog(m => logErr(m));   // (por qué se para el precio de Instant Gaming, a error.log)
  tracker = new Tracker(ud('playtime.json'));
  tracker.onChange = (running, ended, started) => {
    if (started && started.length) gameSeenAt = Date.now();   // (un juego que se abre: el foco es suyo, aunque sea con una ventana invisible)
    send('running', running);
    perf.onRunning().catch(logErr);
    fpsobj.onRunning(running, ended, started).catch(logErr);   // (FPS objetivo: medir al abrirse y quitar lo puesto al cerrarse)
    sinbordes.onRunning(running, ended);
    vfgOnGames(running, started).catch(logErr);
    // (12-12-2026: y con el foco de verdad, desde pad.exe: sin él, el mando no mueve nada en Playnido)
    if (hiddenFor && ended.includes(hiddenFor) && !browser.isOpen()) { hiddenFor = null; bringBack(); padSend('front'); }
    if (ended && ended.length && !running.length) gameSeenAt = 0;   // (ya no hay juego: el foco, para Playnido; ver idle)
    // (el usuario: «he cerrado Expedition 33 y se ha abierto la ventana de Steam; bloquea por completo lo de Steam») el ajuste del botón
    // central se deja para «luego» si se estaba jugando: ahora es luego. 45 s después de que acabe el último juego (lo que tarda Steam en
    // subir las partidas a la nube), si sigue sin haber ninguno
    if (ended && ended.length && tracker && !tracker.running.size) {
      clearTimeout(steamAfterT);
      steamAfterT = setTimeout(() => { if (tracker && !tracker.running.size && !launching) steamGuideOff().catch(() => {}); }, 45000);
    }
  };
  // (13-12-2026, el usuario: «tenía Spotify abierto en el monitor de la derecha y en el del centro Rocket League, he cerrado Rocket League desde
  // el propio juego y se ha bugueado y seguía centrado mi mando en Spotify») al cerrarse la ventana del juego, Windows pone delante la última
  // ventana usada (Spotify, en la otra pantalla) y pad.exe le pasa el mando (como ratón: es una app de Playnido). Playnido solo volvía cuando el
  // juego se daba por cerrado, y si sus procesos siguen un rato (guardando, informes de errores, el antitrampas…) eso es 25 s después (sin ventana
  // → cerrado). Ahora, en cuanto el juego se queda sin ninguna ventana (4-8 s), Playnido vuelve delante y con el mando. No en su primer minuto:
  // algunos cierran su lanzador antes de abrir el juego
  tracker.onNoWin = key => {
    if (hiddenFor !== key || qcOpen || browser.isOpen() || !win || win.isDestroyed() || Date.now() - extGameAt < 60000) return;
    logErr(`[juego] ${((games || []).find(g => g.key === key) || {}).title || key}: sin ventanas (cerrado desde el juego): Playnido vuelve delante con el mando`);
    hiddenFor = null; bringBack(); padSend('front');
  };
  tracker.onGhost = (key, procs) => logErr(`[juego] ${((games || []).find(g => g.key === key) || {}).title || key}: sin ventana hace 25 s, se da por cerrado (siguen abiertos: ${procs.join(', ')})`);
  perf.init({ readJ, writeJ, log: logErr, running: () => tracker ? [...tracker.running] : [],
    // (10-12-2026: el contador solo con un juego de PC delante -perf.exe mira si lo de delante es de la carpeta de un juego abierto- y, con
    // FPS objetivo en el juego, el límite es el suyo y no se cambia a mano)
    dirOf: key => { const t = tracker && tracker.targets.find(x => x.key === key); return t ? t.dir : null; }, game: key => (games || []).find(g => g.key === key) || null,
    foCap: key => fpsobj.isActive && fpsobj.isActive(key) ? fpsobj.limitFor(key) : null,
    gen: key => fpsobj.genFor ? fpsobj.genFor(key) : null });   // (Smooth Motion / AFMF puestos en el juego: el contador, con los FPS de la pantalla)
  sbInit();
  fpsobj.init({ ask: true, launching: key => launching?.key === key, readJ, writeJ, perf, send, display, dir: app.getPath('userData'), log: logErr, apps, browser,   // (apps, browser: RTX HDR en las apps de vídeo, qué hay abierto)
    windowHost: {
      fg:ww.fg, front:ww.front,
      valid:async (h,id,exes) => (await ww.list()).some(w=>String(w.hwnd)===h && w.pid===id && require('./lib/fpsventana').matches(w,exes)),
      busy:()=>appQuitting || !!ceOpening || !!preStopping || !!ceMode || !!webVfg || !!(pre && !pre.shown) || !!capAuto?.busy,
      screen:()=>{const d=screen.getPrimaryDisplay(); return {w:Math.round(d.size.width*d.scaleFactor),h:Math.round(d.size.height*d.scaleFactor),hz:Math.round(d.displayFrequency || 60)};}
    },
    installed: () => (games || []).filter(g => g.installed === true && g.fpsEligible !== false),
    running: () => tracker ? [...tracker.running] : [], game: key => (games || []).find(g => g.key === key) || null,
    // (la pantalla de Playnido, que es donde se juega: en píxeles de verdad y sus hercios)
    screen: () => { const d = win && !win.isDestroyed() ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay(); return { w: Math.round(d.size.width * d.scaleFactor), h: Math.round(d.size.height * d.scaleFactor), hz: Math.round(d.displayFrequency || 60) }; },
    // (los .exe del juego que tienen ventana ahora: el perfil del driver se pone a esos)
    gameExes: async key => {
      const g = (games || []).find(x => x.key === key); if (!g || !g.dir) return [];
      let pre = String(g.dir).toLowerCase().replace(/\//g, '\\'); if (pre.endsWith('.exe')) pre = pre.replace(/[^\\]+$/, ''); if (!pre.endsWith('\\')) pre += '\\';
      return [...new Set((await ww.list()).filter(w => w.path && w.path.toLowerCase().startsWith(pre) && /\.exe$/i.test(w.path) && w.w >= 320 && w.h >= 200).map(w => w.path))];
    } });
  // (una pantalla que se enciende, se apaga o cambia de resolución: sin nada abierto, Playnido sigue en la suya)
  let dispT = null;
  const dispChanged = () => { clearTimeout(dispT); dispT = setTimeout(() => { if (!dormant && !(tracker && tracker.running.size) && !launching && win && win.isVisible() && !win.isMinimized()) keepOnHome(); }, 1500); };
  screen.on('display-metrics-changed', dispChanged); screen.on('display-added', dispChanged); screen.on('display-removed', dispChanged);
  // Lo que no hace falta para ver Playnido va después de que la ventana esté pintada (al encender el PC, todo compite por el disco)
  win.webContents.once('did-finish-load', () => setTimeout(() => {
    tracker.start();
    padStart();   // (botón central del mando: un toque vuelve a Playnido)
    // (13-12-2026, el usuario: «he actualizado desde la app y se ha quedado todo en gris y no podía hacer nada») la copia nueva la abre el
    // script de la actualización, un proceso de fondo: Windows no le deja ponerse delante y se quedaba detrás, sin el foco (el mando no le
    // llegaba). Recién actualizada: delante, dos veces (la segunda, cuando el ayudante del mando ya está en marcha)
    try {
      const up = path.join(app.getPath('userData'), 'updated.json'), j = JSON.parse(fs.readFileSync(up, 'utf8')); fs.unlinkSync(up);
      if (Date.now() - (+j.at || 0) < 10 * 60e3) { logErr('[actualizar] abierta la nueva: delante'); for (const ms of [300, 3500]) setTimeout(() => { try { if (win && !win.isDestroyed() && !win.isFocused()) { bringBack(true); padSend('front'); } } catch {} }, ms); setTimeout(() => send('updDone'), 2500); }
    } catch {}
    if (process.env.PLAYNIDO_HOMETEST) setTimeout(() => { try { padProc.stdin.write('home\n'); } catch {} }, +process.env.PLAYNIDO_HOMETEST);   // (prueba: como si se mantuviera el botón)
    setTimeout(() => ww.warm(), 2500);
    preLater(20000);   // (la consola precargada, cuando el arranque ya ha pasado)
    setTimeout(() => ceRunning().catch(() => {}), 15000);   // (12-12-2026: y una prueba de sus ajustes colgada de antes, cerrada: ceAuxClean)
    // (modo consola: las ventanas de otros programas que salgan solas, escondidas. 12-12-2026: antes a los 3 s; al encender el PC, lo que
    // arranca con Windows -Fan Control…- salía en ese rato)
    setTimeout(extStart, 600);
  }, 400));
  setTimeout(() => steamGuideOff().catch(() => {}), 8000);   // (el botón central del mando no abre Steam)
  setTimeout(() => { try { steamStartWatch(); } catch (err) { logErr(err); } }, 9000);   // (y después de cada arranque de Steam, que sigue)
  // (el usuario: «la app de la capturadora, que venga ya de serie») el .zip completo ya la trae; si falta (se actualizó desde una versión
  // sin ella, o es una copia sin la carpeta «capture»), se instala sola en segundo plano, sin preguntar
  // (el usuario: «la app de capturadora no sé por qué pone para instalarla en Ajustes si se supone que ya viene instalada») mientras se
  // instalaba sola, Ajustes decía «Falta instalar» con su botón. Ahora empieza antes (a los 6 s, no a los 30), Ajustes ve que se está
  // instalando sola (capAuto, en ceInfo) y, si falla (sin internet), se vuelve a probar sola cada 10 min (offline-first)
  // (12-12-2026, el usuario: «me da la sensación de que no se descarga o algo», en su otro PC) y sus componentes (XeSS y FSR), que no vienen con
  // ella: antes se empezaban a bajar al querer usarla (o con la precarga), sin decir cuánto llevaban. Ahora, solos al abrir Playnido, detrás
  // de ella, con su porcentaje en Ajustes › Capturadora (capAuto) y siguiendo por donde iban. Jugando, se espera. Si falla, se vuelve a probar:
  // al minuto, a los 3 y luego cada 10
  setTimeout(() => capAutoRun().catch(() => {}), 6000);
  setInterval(() => { if (!gameNow()) capRevisa().catch(() => {}); }, 10 * 60e3);
  // (el usuario: «que no se abra Steam con el botón del medio en todos los PC») no solo al abrir Playnido: también si Steam se instala
  // después, si se estaba jugando, si Steam tardó en cerrarse o si alguien lo vuelve a activar en Steam. Si ya está, no hace nada.
  setInterval(() => steamGuideOff().catch(() => {}), 5 * 60e3);
  setTimeout(gameBarGuideOff, 9000);   // (ni la Xbox Game Bar)
  if (fs.existsSync(dispFile())) dispPend().catch(logErr);   // (un cambio de resolución que se quedó sin confirmar)
  // (¿hay una versión nueva de Playnido? se mira al rato de abrir y cada 6 horas; si la hay, se avisa una vez por versión)
  const updAuto = async () => { try { const u = await require('./lib/updater').check(); if (u.available && !u.mal && readJ('config.json', {}).updSeen !== u.id) send('updateAvailable', u); } catch {} };
  setTimeout(updAuto, 40000); setInterval(updAuto, 6 * 3600e3);
  // (el usuario: «en otros PC no hace lo de que no se abra Steam al darle al botón del centro, y se ve la barra de tareas») un parte de
  // cómo está todo, en error.log, al minuto de abrir: si en otro PC algo no va, ahí se ve qué
  setTimeout(diag, 60000);
  // Reposo: al dormirse, Playnido se queda en negro (lo último que se pinta); al despertar, la animación de encendido. Si Windows
  // pide la contraseña al volver, la animación espera a que se desbloquee (si no, se vería detrás de la pantalla de bloqueo)
  let locked = false, asleep = false;
  for (const ev of ['on-battery','on-ac']) powerMonitor.on(ev,()=>send('foNote',{k:'power'}));
  powerMonitor.on('suspend', () => { asleep = true; send('sleep'); preStop(); });
  powerMonitor.on('lock-screen', () => { locked = true; });
  powerMonitor.on('unlock-screen', () => { locked = false; if (asleep) { asleep = false; send('wake'); } });
  powerMonitor.on('resume', () => { if (!locked) { asleep = false; send('wake'); } preLater(20000); });
});
app.on('before-quit', () => {
  appQuitting = true;
  fpsobj.stopWindow?.();
  try { fpsobj.saveMeasurements(); } catch (e) { logErr(e); }
  taskbar.stop(); ww.stop();
  // (y la de la imagen mejorada: sin Playnido se quedaba encima del navegador, sin el mando ni nada que la quitase)
  if (((pre && !pre.shown) || webVfg) && cePath) { try { const q = spawn(cePath, ['--salir'], { detached: true, stdio: 'ignore', windowsHide: true }); q.on('error', () => {}); q.unref(); } catch {} }
});
// Cerrar la ventana (Alt+F4 incluido) en modo consola abre el escritorio normal, como "Ir al escritorio",
// para no quedarse con la pantalla en negro.
// (también al cerrarse solo la ventana principal: desde la vista de tareas, Alt+F4…. Las demás ventanas, ocultas —menú rápido,
// avisos, la consola precargada—, mantenían Playnido en marcha sin ventana y con la barra de tareas oculta)
let closing = false;
async function mainClosed() {
  if (closing) return; closing = true;
  tracker && tracker.stop(); taskbar.stop(); ww.stop();
  try { if (startup.isShell()) await startup.openDesktop(); } catch (err) { logErr(err); }
  app.quit();
  setTimeout(() => app.exit(0), 4000);   // (si algo se resiste a cerrarse)
}
app.on('window-all-closed', mainClosed);

// ---------- biblioteca y horas ----------
// Al arrancar, los juegos de la última vez salen al momento (games-cache.json); la búsqueda de verdad en las tiendas
// (más de un segundo) va detrás y, si algo cambió, se actualiza la lista
const gameart = require('./lib/gameart');
gameart.init(app.getPath('userData'));
ipcMain.handle('scanQuick', () => {
  const c = readJ('games-cache.json', []).filter(g => g && g.key);
  if (!c.length) return null;
  if (!games || !games.length) { games = c; tracker.setTargets(games.map(g => ({ key: g.key, dir: g.dir, noCount: g.noCount }))); }
  return c;
});
ipcMain.handle('msLibrary', () => shell.openExternal('ms-windows-store://mylibrary'));
let msScan = null, msVersion = 0, msLatest = null;
ipcMain.handle('refreshMS', () => {
  if (!msScan) msScan = library.scanStore('xbox', app.getPath('userData')).then(list => {
    const before = games?.length ? games : lista(readJ('games-cache.json', []));
    games = before.filter(g => g.store !== 'xbox').concat(list);
    msLatest = list; msVersion++;
    gameart.apply(games);
    tracker.setTargets(games.map(g => ({ key:g.key, dir:g.dir, noCount:g.noCount })));
    writeJ('games-cache.json', games);
    artLater();
    return games;
  }).finally(() => { msScan = null; });
  return msScan;
});
ipcMain.handle('scan', async () => {
  const msStart = msVersion;
  const t = Date.now();
  games = (await library.scan(app.getPath('userData'), games && games.length ? games : lista(readJ('games-cache.json', [])))).concat(customGames());
  if (msVersion !== msStart && msLatest) games = games.filter(g => g.store !== 'xbox').concat(msLatest);
  bootMark('scan(' + (Date.now() - t) + 'ms)');
  gameart.apply(games);   // (12-12-2026: las imágenes que su tienda no da -Fortnite de Epic-, lo ya sabido: lib/gameart.js)
  tracker.setTargets(games.map(g => ({ key: g.key, dir: g.dir, noCount: g.noCount })));
  writeJ('games-cache.json', games);
  artLater();
  // (13-12-2026) dónde guarda sus ajustes cada juego, según PCGamingWiki (lib/pcgw.js): poco a poco y por detrás, a los 2 minutos de arrancar
  if (!kdWarmT) kdWarm();
  if (!pcgwWarmed) { pcgwWarmed = true; setTimeout(() => { try { require('./lib/pcgw').warm(games.filter(g => g.store !== 'custom').map(g => ({ app: g.store === 'steam' ? g.id : '', title: g.title }))); } catch {} }, 120e3); }
  return games;
});
let pcgwWarmed = false;
// (14-12-2026, el usuario: «en Chollazos de claves solo salen 2 juegos») la primera vez, la sección esperaba al catálogo y a sus claves -un minuto- y
// mientras salían los 2 de las filas ya abiertas. Ahora se prepara por detrás a los 40 s de arrancar (y cada 12 h, con lo guardado: lib/storeapi.js
// dealPool), así que al entrar ya está
let kdWarmT = null;
function kdWarm() {
  clearTimeout(kdWarmT);
  kdWarmT = setTimeout(async () => {
    try {
      const L = await storeapi.dealPool();
      for (let i = 0; i < L.length; i += 200) await storeapi.keyBatch(L.slice(i, i + 200).map(x => ({ id: x.id, title: x.title, app: x.id, year: x.year })));
    } catch {}
    kdWarm.last = Date.now(); kdWarm();
  }, kdWarm.last ? 12 * 3600e3 : 40e3);
}
// (12-12-2026, el usuario: «No sé por qué Fortnite no tiene icono») lo que aún les falta, por detrás (lib/gameart.js); si se encuentra algo,
// a games-cache.json y a la ventana («gamesArt»: la fila, la ficha y el menú de volver al juego). El menú rápido lo coge de `games`
let artRun = null;
function artLater() {
  if (artRun) return;
  artRun = gameart.fill(games).then(n => {
    const n2 = gameart.apply(games);
    if (!n && !n2) return;
    writeJ('games-cache.json', games);
    send('gamesArt', games.filter(g => g.tile || g.hero).map(g => ({ key: g.key, tile: g.tile || null, hero: g.hero || null })));
  }).catch(logErr).finally(() => { artRun = null; });
}
ipcMain.handle('gameArt', (e, t) => gameart.look(String(t || '').slice(0, 160)).catch(() => ({ tile: null, hero: null })));
// (las horas que pudiera haber de juegos añadidos a mano, de versiones anteriores, tampoco valen)
ipcMain.handle('playtime', () => Object.fromEntries(Object.entries(tracker.data).filter(([k]) => !k.startsWith('custom:'))));
ipcMain.handle('launch', async (e, key) => {
  extAllow(90000);
  const g = games.find(x => x.key === key);
  if (!g) return false;
  // (12-12-2026, el usuario: «… no reabras el juego xd, simplemente cambia el foco a la pantalla del juego otra vez») ya abierto y con su
  // ventana: se vuelve a ella (gameBack), no se abre otra vez. Solo se vuelve a abrir si ya no tiene ventana (y lo ha pedido la persona)
  if (tracker && tracker.running.has(key) && await gameBack(key).catch(() => null)) return 'front';
  const l = g.launch;
  if (tracker) tracker.unghost(key);
  watchLaunch(key, g.dir); steamUpdWatch(g);
  if (g.store === 'steam') { try { steamLaunchWatch(g); } catch (err) { logErr(err); } }   // (lo que va haciendo Steam para abrirlo)
  // (FPS objetivo, el límite de FPS puesto a mano y el RTX HDR: el perfil del driver de este juego antes de que arranque, que es cuando lo lee.
  // Lo normal es 1-3 s; más la primera vez que FPS objetivo le pone OptiScaler -descargarlo, 70 MB, y copiar ~280 MB a la carpeta del juego,
  // en un disco lento- o con el HDR de Windows recién encendido. (12-12-2026, el usuario: «no activas por tu cuenta el reescalado ni cambias
  // ajustes ni activas FG ni nada») antes, como mucho 20 s y el juego se abría igual, sin nada puesto: ahora se espera a que esté todo -la
  // pantalla de «Abriendo…» dice qué se está haciendo-, hasta FO_WAIT. Con B se cancela y no se abre)
  if (fpsobj.wants(g)) {
    // (mientras, el tiempo para verlo abrirse -watchLaunch, 90 s- no corre: cuenta desde que se abre de verdad)
    const t0 = Date.now(), keep = setInterval(() => { if (launching && launching.key === key) launching.t0 = Date.now(); }, 3000);
    try { await fpsobj.beforeLaunch(g,FO_WAIT); } catch (err) { logErr(err); } finally { clearInterval(keep); }
    if (launchCancelAt > t0) { await fpsobj.cancelLaunch(key); return 'cancel'; }
    if (launching && launching.key === key) launching.t0 = Date.now();
  }
  sinbordes.before(g);   // (los que solo tienen pantalla completa exclusiva: sin bordes mientras se juegan)
  // (Steam cerrado al abrir un juego suyo: se le quita el botón central antes de que arranque, que es al momento)
  if (g.store === 'steam' && uiMode() === 'consola') { try { await Promise.race([steamGuideOff({ closedOnly: true }), sleep(1500)]); } catch {} }
  let ok = true;
  try {
    if (l.uri && /^steam:/i.test(l.uri)) await steamUri(l.uri);
    else if (l.uri && /^[a-z]:\\/i.test(l.uri)) ok = !(await shell.openPath(l.uri));   // (un juego propio que es un .bat o un .url)
    else if (l.uri) await shell.openExternal(l.uri);
    else if (l.exe) ok = await launchExe(l.exe, l.args, l.cwd);
    // (los de Xbox, con Playnido como interfaz de Windows: explorer.exe da «Clase no registrada», como pasaba con Spotify -lib/apps.js-)
    else if (l.shell && startup.isShell()) apps.activateApp(l.shell.replace(/^shell:AppsFolder\\/i, ''));
    else if (l.shell) launchDetached('explorer.exe', [l.shell]);
  } catch (err) { logErr(err); ok = false; }
  // (no se ha podido abrir -su tienda ya no está, se ha dicho que no al permiso-: se dice ya, sin esperar el minuto y medio de «Abriendo…»)
  if (!ok) { await fpsobj.cancelLaunch(key,'failed'); logErr(`[juego] ${key}: no se ha podido abrir`); if (launching && launching.key === key) { clearInterval(launching.t); launching = null; apStop(); if (steamLW) steamLW.stop(); } }
  return ok;
});
ipcMain.handle('fpsObj', (e, op, a) => fpsobj.ipc(String(op || ''), a));   // (Ajustes › FPS objetivo y la ficha del juego: lib/fpsobjetivo.js)
// (FO_WAIT: lo más que se espera a FPS objetivo antes de abrir el juego; launchCancelAt: cuándo se canceló con B -para no abrirlo después-)
const FO_WAIT = 240000;
let launchCancelAt = 0;
ipcMain.handle('cancelLaunch', () => { launchCancelAt = Date.now(); if (launching) { fpsobj.cancelLaunch(launching.key).catch(logErr); clearInterval(launching.t); launching = null; } apStop(); if (steamLW) steamLW.stop(); return true; });

// Instalar de Steam con el mando: se abre su diálogo de instalar, se acepta solo (Intro) y se vuelve a Playnido.
// Si el diálogo sigue abierto (o sale otro), el mando lo maneja desde Playnido: A = aceptar, B = cancelar, cruceta = moverse.
// (12-12-2026, el usuario: «al dar a desinstalar se abre bien lo de desinstalar pero no se puede dar con el mando») con la ventana de Steam
// delante, la de Playnido no recibe el mando (Chromium lo lee con Windows.Gaming.Input, que solo se lo da a la ventana activa): lo lleva
// pad.exe, que lo lee siempre («appdlg <hwnd>»: A Intro, B Esc, arriba / abajo flechas). padTarget + padKey (la ventana de Playnido
// leyendo el mando) solo queda para cuando pad.exe no está en marcha
let padTarget = null;
const padDlgOk = () => !!(padProc && padProc.stdin && padProc.stdin.writable);
// (la ventana de Steam al mando: por pad.exe -devuelve true- o, sin él, desde la ventana de Playnido -padTarget-)
function padDlg(h) {
  if (padDlgOk()) { padSend('appdlg +' + h); padSend('fronth ' + h); return true; }
  padTarget = h; return false;
}
const isSteamDialog = (w, before) => STEAM_RX.test(w.path) && !before.has(w.hwnd) && !isSteamMain(w) && !w.min && w.w >= 200 && w.h >= 120 &&
  !/^(lista de amigos|friends list|amigos|friends|steam big picture.*)$/i.test(w.title.trim());
async function installSteam(id) {
  installing = true;
  try { return await installSteamRun(id); } finally { installing = false; }
}
async function installSteamRun(id) {
  const before = new Set((await ww.list()).map(w => w.hwnd));
  send('install', { stage: 'waiting' });
  await steamUri(`steam://install/${id}`);
  const find = async () => {
    const all = await ww.list();
    for (const w of all) if (isSteamMain(w) && !w.min && !before.has(w.hwnd)) await ww.minimize(w.hwnd);
    return all.filter(w => isSteamDialog(w, before));
  };
  let dlg = null;
  for (let t0 = Date.now(); Date.now() - t0 < 45000 && !dlg;) { await sleep(500); dlg = (await find())[0]; }
  if (!dlg) { send('install', { stage: 'nodialog' }); toFront(); return; }
  await sleep(900);   // (que termine de pintarse)
  await ww.front(dlg.hwnd); await sleep(300); await ww.key('enter');
  // Se espera a que no quede ningún diálogo nuevo de Steam; mientras haya alguno, se maneja con el mando
  let quiet = 0, cur = null;
  const mine = new Set();
  for (let t0 = Date.now(); Date.now() - t0 < 10 * 60e3;) {
    await sleep(700);
    const open = await find();
    if (!open.length) { if (++quiet >= 3) break; padTarget = null; cur = null; continue; }
    quiet = 0;
    if (!cur || !open.some(w => w.hwnd === cur)) {
      cur = open[0].hwnd;
      const byPad = padDlg(cur); if (byPad) mine.add(cur);
      send('install', { stage: 'pad', title: open[0].title, pad: byPad });
    }
  }
  for (const h of mine) padSend('apphwnd -' + h);
  padTarget = null;
  send('install', { stage: 'ok' });
  bringBack();
}
ipcMain.handle('padKey', async (e, k) => { if (!padTarget) return false; await ww.front(padTarget); await sleep(60); await ww.key(k); return true; });
// ---------- desinstalar un juego del PC ----------
// (11-12-2026, el usuario: «dándole a Opciones sobre un juego de nuestro ordenador, da opción de desinstalar») lo hace su tienda o el
// desinstalador que el juego dejó apuntado en Windows (los dos preguntan antes): Playnido nunca borra nada por su cuenta. Steam: su ventana
// de desinstalar, con el mando (A acepta, B cancela; no se acepta solo, al revés que al instalar). Xbox / Microsoft Store: sus opciones en
// Configuración de Windows (con el botón Desinstalar). Epic no tiene desinstalador propio: su biblioteca
// (12-12-2026, el usuario: «Lo de desinstalar no está muy fino: no se sabe bien si se ha borrado o se está borrando o qué, y creo que no
// funciona») todo el proceso, cada paso a la vista y comprobando que se ha quitado: lib/uninst.js. Aquí, lo que necesita de Playnido
const uninst = require('./lib/uninst');
uninst.init({
  ww, padSend, log: logErr, steamUri, isMine, procRunning,
  padOk: () => padDlgOk(),   // (pad.exe en marcha: el mando en la ventana de Steam lo lleva él -«appdlg»-)
  send: d => send('uninst', d),
  // (Steam: sus diálogos nuevos; su ventana grande, si sale, minimizada -como al instalar-)
  steamFind: async before => { const all = await ww.list(); for (const w of all) if (isSteamMain(w) && !w.min && !before.has(String(w.hwnd))) await ww.minimize(w.hwnd); return all.filter(w => isSteamDialog(w, { has: h => before.has(String(h)) })); },
  setPadTarget: h => { padTarget = h || null; },
  openExternal: u => shell.openExternal(u),
  launchDetached: (exe, args, cwd) => launchDetached(exe, args, cwd),
  riotClient: () => library.riotClient(),
  scanStore: s => library.scanStore(s, app.getPath('userData')),
  uninstEntry: g => uninstEntry(g),
  xboxRemove: pfn => psRun("$ErrorActionPreference='Stop'; $p = @(Get-AppxPackage | Where-Object { $_.PackageFamilyName -eq $env:PN_PFN }); if ($p.Count) { $p | Remove-AppxPackage }; 'ok'", { PN_PFN: pfn }, 20 * 60e3),
  xboxHas: async pfn => { const r = await psRun("$p = @(Get-AppxPackage | Where-Object { $_.PackageFamilyName -eq $env:PN_PFN }); if ($p.Count) { 'si' } else { 'no' }", { PN_PFN: pfn }, 60000); return /\bsi\b/.test(r.out) ? true : /\bno\b/.test(r.out) ? false : null; },
  // Al acabar: la biblioteca de aquí al día (la ventana pide la suya al recibir «done») y, si lo de delante era lo del desinstalador (o
  // nada), Playnido delante con el resultado (modo consola); si no, un aviso por encima
  after: r => {
    if (r.stage === 'stopped') return;
    if (r.stage === 'done' && Array.isArray(games)) { games = games.filter(x => x.key !== r.g.key); if (tracker) tracker.setTargets(games.map(g => ({ key: g.key, dir: g.dir, noCount: g.noCount }))); writeJ('games-cache.json', games); }
    const front = win && !win.isDestroyed() && win.isFocused();
    if (front) return;
    if (r.ours && uiMode() === 'consola' && !(tracker && tracker.running.size)) { bringBack(true); padSend('front'); return; }
    const T_UN = { done: 'Desinstalado', cancel: 'No se ha desinstalado', fail: 'No se ha podido desinstalar' };
    if (T_UN[r.stage]) notifyOverlay({ where: tx('Desinstalar'), name: r.g.title, text: tx(T_UN[r.stage]), icon: r.g.tile || null });
  },
});
// (12-12-2026, el usuario: «Si alguien me invita a jugar algo en Steam o así, haz que se pueda aceptar desde el launcher») unirse a la
// partida de un amigo de Steam, su chat con el mando y, en modo consola, sus invitaciones: lib/steaminvite.js
const steaminvite = require('./lib/steaminvite');
steaminvite.init({
  fetchText: async u => { const r = await sessionFetch(u); return { status: r.status, url: r.url, text: await r.text() }; },
  steamUri, ww, padSend, log: logErr,
  closed: () => { if (uiMode() !== 'consola' || !win || win.isDestroyed()) return; bringBack(true); padSend('front'); },   // (cerrado el chat: Playnido delante)
  steamDir: () => { const e = steamExe(); return e ? path.dirname(e) : null; },
  send: (ch, d) => send(ch, d),
  consoleMode: () => uiMode() === 'consola',
  gameBusy: () => !!((tracker && tracker.running.size) || launching || (ceRunCache && ceRunCache.v)),
  focused: () => !!(win && !win.isDestroyed() && win.isFocused()),
  friends: async () => ((await friendsGet(3 * 60e3, false)) || {}).list || [],   // (los de hace un rato valen: no se piden a cada aviso)
  notify: d => notifyOverlay({ where: 'Steam', name: d.name || 'Steam', text: d.maybe ? tx('Está en una partida a la que te puedes unir') : d.game ? tx('Te invita a jugar a ' + d.game) : tx('Te invita a jugar'), icon: d.avatar || null }),
  extAllow: ms => extAllow(ms),
});
steaminvite.watch(true);
ipcMain.handle('steamJoinInfo', async (e, id) => { const v = await steaminvite.joinInfo(String(id || '')).catch(() => null); return v ? { inGame: v.inGame, game: v.game, join: !!v.join, kind: v.join ? v.join.kind : null } : null; });
ipcMain.handle('steamJoin', (e, id) => steaminvite.join(String(id || '')).catch(err => ({ error: 'offline', msg: err.message })));
ipcMain.handle('steamChat', (e, id, name) => steaminvite.openChat(String(id || ''), String(name || '').slice(0, 80)).catch(err => ({ error: 'chat', msg: err.message })));
// Un PowerShell con variables de entorno (lo que viene de fuera nunca va dentro del script) → { out, err }
function psRun(script, env, timeout) {
  return new Promise(res => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: timeout || 60000, maxBuffer: 4 << 20, env: { ...process.env, ...(env || {}) } },
    (e, out, err) => res({ out: String(out || ''), err: e ? String(err || '') + ' ' + String(e.message || '') : '' })));
}
// El desinstalador apuntado en Windows (HKLM / HKCU …\Uninstall) de este juego: por su carpeta o por su nombre. null si no hay
function uninstEntry(g) {
  const dir = String(g.dir ? (/\.exe$/i.test(g.dir) ? path.dirname(g.dir) : g.dir) : '').replace(/[\\/]+$/, '');
  const script = `[Console]::OutputEncoding=[Text.Encoding]::UTF8; $ErrorActionPreference='SilentlyContinue'
$r=@()
foreach($k in 'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'){
  foreach($e in Get-ItemProperty $k){ if([string]$e.UninstallString){ $r+=[pscustomobject]@{n=[string]$e.DisplayName;d=[string]$e.InstallLocation;u=[string]$e.UninstallString;q=[string]$e.QuietUninstallString} } }
}
ConvertTo-Json -InputObject $r -Compress`;
  return new Promise(res => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 30000, maxBuffer: 16 * 1024 * 1024 }, (e, out) => {
    let l = []; try { l = JSON.parse(String(out || '').trim() || '[]'); } catch {} if (!Array.isArray(l)) l = [l];
    const norm = x => String(x || '').trim().replace(/^"|"$/g, '').replace(/[\\/]+$/, '').toLowerCase();
    const tn = x => String(x || '').toLowerCase().replace(/[™®©]/g, '').replace(/[^a-z0-9]+/g, '');
    const d = norm(dir), t = tn(g.title);
    // (por la carpeta, solo la misma -una que la contenga sería la de una tienda con sus juegos dentro; una de dentro, otro juego-; por el
    // nombre, solo si es exacto. Nunca los programas de las tiendas)
    const STORE_RX = /^(steam|epic games launcher|ea app|ea|origin|ubisoft connect|uplay|battle\.net|riot client|rockstar games launcher|gog galaxy|xbox|amazon games)$/i;
    const ok = x => !STORE_RX.test(String(x.n || '').trim());
    const hit = (d && d.length > 3 && l.find(x => ok(x) && norm(x.d) && norm(x.d) === d))
      || (t && l.find(x => ok(x) && tn(x.n) === t));
    res(hit ? hit.u : null);
  }));
}
// → { ok, how } y, mientras, «uninst» con cada paso (lib/uninst.js). Con el juego abierto no: se pide cerrarlo antes
ipcMain.handle('uninstall', (e, key) => {
  const g = (games || []).find(x => x.key === String(key || ''));
  if (!g || String(g.key).startsWith('own:') || g.store === 'custom' || String(g.key).startsWith('custom:')) return { ok: false, why: 'nogame' };
  if (tracker && tracker.running.has(g.key)) return { ok: false, why: 'running' };
  logErr(`[desinstalar] ${g.title} (${g.store})`);
  extAllow(120000, true);
  return uninst.start(g);
});
ipcMain.handle('uninstStop', () => uninst.stop());
ipcMain.handle('uninstState', () => uninst.state());
// Instalar un juego que tienes pero no está instalado: lo hace el cliente de su tienda.
ipcMain.handle('install', async (e, g) => {
  const enc = encodeURIComponent;
  if (g.store === 'steam') installSteam(g.id).catch(logErr);
  else if (g.store === 'epic') await shell.openExternal(`com.epicgames.launcher://apps/${enc(g.ns)}%3A${enc(g.cat)}%3A${enc(g.id)}?action=install`);
  else if (g.store === 'gog') await shell.openExternal(`goggalaxy://openGameView/${g.id}`).catch(() => g.url && browser.open(win, g.url));
  else if (g.store === 'riot') {
    // Con el Riot Client instalado, él lo instala; si no, su web de descarga
    const rc = library.riotClient();
    if (rc) launchDetached(rc, [`--launch-product=${g.id}`, '--launch-patchline=live'], path.dirname(rc));
    else await shell.openExternal(g.id === 'valorant' ? 'https://playvalorant.com/es-es/download/' : g.id === 'league_of_legends' ? 'https://www.leagueoflegends.com/es-es/download/' : 'https://www.riotgames.com/es');
  }
  return true;
});

// ---------- tienda ----------
// (el usuario: «hay veces que la tienda se buguea y en algunos juegos no pone precios de nada») una tienda que no contesta nunca (su página,
// abierta en una ventana oculta, colgada) dejaba la sección o la ficha cargando hasta cerrar Playnido: cada consulta tiene un tope
const capped = (p, ms, v) => Promise.race([p, new Promise(r => setTimeout(() => r(v), ms))]);
// (10-12-2026; sin conexión) stale/at: la lista es la última guardada, de esa fecha (lib/storeapi.js: offGet)
ipcMain.handle('storeSection', async (e, k, start) => { try { const cs = require('./lib/consolestore'); return await capped((async () => { const v = cs.KEYS.includes(k) ? await cs.section(k, browser.session(), start) : await storeapi.genre(k, start); return { items: v, stale: !!v.stale, at: (v.stale && +v.when) || 0 }; })(), 45000, { error: 'La tienda no ha contestado a tiempo' }); } catch (err) { return { error: err.message }; } });
ipcMain.handle('storeSearch', async (e, q) => { try { return { items: await storeapi.search(q) }; } catch (err) { return { error: err.message }; } });
// (10-12-2026, el usuario: «haz que haya los precios de todo») los precios de Steam que no llegaron con la lista: la Tienda los pide aquí
ipcMain.handle('storePrices', async (e, ids) => { try { return await capped(storeapi.prices(Array.isArray(ids) ? ids.slice(0, 200) : []), 20000, null); } catch { return null; } });
ipcMain.handle('storeDetails', (e, id, hint, prio) => capped(storeapi.details(id, hint ? String(hint).slice(0, 120) : null, !!prio), 20000, null));   // (prio: la ficha que miras; la precarga, no)
// (12-12-2026, el usuario: «mejora lo rápido que cargan las cosas en la tienda y se ven los precios») lo guardado, sin pedir nada, para enseñarlo al
// momento mientras llega lo de ahora: la última lista de una sección (storeSaved) y lo que se sabe de unos juegos -su ficha, Steam, GOG, las demás
// tiendas de PC y las de consola- (storeKnown). Y storePart: lo que va llegando de la ficha, sin esperar a lo demás
const YEAR = s => (String(s || '').match(/(\d{4})/) || [])[1];
ipcMain.handle('storeSaved', async (e, k) => { try { await capped(money.load().catch(() => {}), 400); return storeapi.savedSec(String(k)); } catch { return null; } });
ipcMain.handle('storeKnown', async (e, items) => {
  try {
    await capped(money.load().catch(() => {}), 400);
    const L = (Array.isArray(items) ? items : []).slice(0, 200), out = storeapi.known(L), cp = require('./lib/consoleprices');
    for (const x of L) { const r = out[x.id], c = cp.known(String(x.title || ''), ['ps', 'xbox', 'nintendo'], x.year || YEAR(r && r.d && r.d.date)); if (Object.keys(c).length) (out[x.id] = r || {}).con = c; }
    return out;
  } catch { return {}; }
});
storeapi.setPart((id, d) => send('storePart', { id, d }));
// (el servidor de Playnido deja de contestar o vuelve: la Tienda pide entonces lo que le falte, sin esperar a que te muevas)
require('./lib/srv').onChange(up => { if (up) storeapi.netBack(); send('storeNet', up); });
// (11-12-2026) las webs de claves de los juegos de una fila (las tarjetas: «desde 12,99 € en Fanatical») y las de un juego que no es de
// Steam (las secciones Epic y GOG), por su nombre: ver keyBatch y titleOffers en lib/storeapi.js
// (13-12-2026) la nota de Metacritic que da Steam (lib/storeapi.js mcScores): lo sabido, y lo que falta se pide despacio y llega con «mcReady»
ipcMain.handle('metacritic', (e, ids, ask, front) => { try { return storeapi.mcScores(Array.isArray(ids) ? ids : [], !!ask, !!front); } catch { return {}; } });
storeapi.mcOnNew(got => send('mcReady', got));
// (13-12-2026) Chollazos de claves: el catálogo con que se comparan (lib/storeapi.js dealPool); 'saved': lo guardado, sin esperar a nada
ipcMain.handle('storeDealPool', async (e, mode) => { try { return mode === 'saved' ? storeapi.dealPool.saved() : await capped(storeapi.dealPool(), 240000, null); } catch { return null; } });
ipcMain.handle('storeKeySaved', (e, items) => { try { return storeapi.keySaved(Array.isArray(items) ? items.slice(0, 200) : []); } catch { return null; } });
ipcMain.handle('storeKeyPrices', async (e, items) => { try { return await capped(storeapi.keyBatch(Array.isArray(items) ? items.slice(0, 200) : []), 25000, null); } catch { return null; } });
ipcMain.handle('storeTitleOffers', (e, title, prio) => capped(storeapi.titleOffers(String(title || '').slice(0, 120), !!prio).catch(() => null), 20000, null));
// (12-12-2026) el precio de Instant Gaming de un juego en una consola (la tarjeta de Instant Gaming de la ficha; lib/keyprices.js
// igPlatPrice) → { o: su oferta, como las de storeapi, o null si no lo vende ahí; out: lo vende, pero está agotado } | { later: true } (ahora no se sabe: en pausa, apagado,
// tope por hora, sin conexión)
const igPlatOut = async p => {
  try {
    const r = await capped(p(), 30000, undefined);
    if (r === undefined) return { later: true, why: require('./lib/keyprices').igWhy() };
    if (r && r.off) return { o: null, off: true };
    if (!r || r.out) return { o: null, out: !!(r && r.out) };
    await money.load().catch(() => {});
    const v = money.conv(r.price, r.cur), fx = r.cur !== region.currency();
    return v == null || !isFinite(v) ? { o: null } : { o: { storeID: 'ig', eur: v, cur: fx ? r.cur : null, orig: fx ? r.price : null, disc: r.disc || 0, url: r.url, src: 'ig', drm: r.drm || '', ed: r.ed || '', at: r.at || 0 }, ...(r.at ? { later: true, why: require('./lib/keyprices').igWhy() } : {}) };
  } catch { return { later: true }; }
};
// (plat 'pc': el de PC, por su número de Steam -app- si lo tiene)
ipcMain.handle('igPlatPrice', (e, title, plat, app) => igPlatOut(() => { const k = require('./lib/keyprices'), t = String(title || '').slice(0, 120); return plat === 'pc' ? k.igPrice({ appid: app, title: t }) : k.igPlatPrice(t, String(plat || '')); }));
// (12-12-2026, el usuario: «pon los precios de las tarjetas de PS Store y eso en llaves como con los juegos») lo mismo, de una tarjeta de saldo;
// igGifts: qué importes hay para tu país
ipcMain.handle('igGift', (e, gift, amt) => igPlatOut(() => require('./lib/keyprices').igGift(String(gift || ''), +amt)));
// (14-12-2026) las de Key4Games, de su feed por el servidor de Playnido: [{ k, a, p, u }] de tu país (lib/storeapi.js k4gGifts)
ipcMain.handle('k4gGifts', async () => { try { return await require('./lib/storeapi').k4gGifts(); } catch { return null; } });
ipcMain.handle('igGifts', (e, gift) => { try { const k = require('./lib/keyprices'); return k.igCons() ? k.giftInfo(String(gift || '')) : null; } catch { return null; } });
ipcMain.handle('trailer', async (e, q) => { try { return await require('./lib/trailers').get(q); } catch { return null; } });
ipcMain.handle('trailerInfo', async (e, q) => { try { return await require('./lib/trailers').info(q); } catch { return null; } });
ipcMain.handle('ytTrailer', async (e, t) => { try { return await require('./lib/trailers').yt(t); } catch { return null; } });
// (11-12-2026) notas de la interfaz para error.log (lo que no se puede reproducir aquí: un tráiler sin imagen en otro PC…): cada una una vez
// por sesión y como mucho 20
const noteSeen = new Set();
ipcMain.handle('logNote', (e, m) => { m = String(m || '').slice(0, 300); if (!m || noteSeen.has(m) || noteSeen.size >= 20) return; noteSeen.add(m); logErr('[interfaz] ' + m); });
// Aviso de Playnido por encima de todo (también encima de un juego), sin quitarle el foco. Se va solo.
let ntfWin = null, ntfQueue = [], ntfBusy = false;
const escH = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function notifyOverlay(n) { ntfQueue.push(n); if (!ntfBusy) ntfNext(); }
function ntfNext() {
  const n = ntfQueue.shift(); if (!n) { ntfBusy = false; return; }
  ntfBusy = true;
  const W = 380, H = 92, b = screen.getPrimaryDisplay().bounds;
  if (!ntfWin || ntfWin.isDestroyed()) {
    ntfWin = new BrowserWindow({ width: W, height: H, x: b.x + b.width - W - 24, y: b.y + 24, frame: false, transparent: true, resizable: false, movable: false, focusable: false, skipTaskbar: true, alwaysOnTop: true, show: false, hasShadow: false, webPreferences: { sandbox: true, contextIsolation: true, javascript: false } });
    ntfWin.setAlwaysOnTop(true, 'screen-saver'); ntfWin.setIgnoreMouseEvents(true); ntfWin.setVisibleOnAllWorkspaces(true);
  }
  const html = `<!DOCTYPE html><meta charset="utf-8"><style>
    *{margin:0;box-sizing:border-box}body{font-family:'Segoe UI',system-ui,sans-serif;overflow:hidden;background:transparent}
    .c{position:absolute;inset:6px;display:flex;align-items:center;gap:12px;padding:9px 14px;border-radius:14px;background:rgba(14,18,28,.96);border:1px solid rgba(255,255,255,.14);box-shadow:0 8px 24px rgba(0,0,0,.5);color:#fff;animation:in .35s ease-out,out .4s ease-in 5.6s forwards}
    img{width:48px;height:48px;border-radius:10px;object-fit:cover;flex:none;background:#222}
    .t{min-width:0}.k{font-size:10.5px;font-weight:700;color:#7fb0ff;letter-spacing:.04em;text-transform:uppercase}.n{font-size:14px;font-weight:700;margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .g{font-size:12.5px;color:rgba(255,255,255,.8);margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    @keyframes in{from{transform:translateX(40px);opacity:0}}@keyframes out{to{transform:translateX(40px);opacity:0}}</style>
    <div class="c">${n.icon ? `<img src="${escH(n.icon)}">` : ''}<div class="t"><div class="k">Playnido · ${escH(n.where || '')}</div><div class="n">${escH(n.name)}</div><div class="g">${n.text != null ? escH(n.text) : `${escH(tx('Está jugando a'))} <b>${escH(n.game)}</b>`}</div></div></div>`;
  ntfWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)).then(() => { ntfWin.showInactive(); ntfWin.moveTop(); }).catch(() => {});
  setTimeout(() => { try { ntfWin.hide(); } catch {} setTimeout(ntfNext, 300); }, 6200);
}
ipcMain.handle('notify', (e, n) => { notifyOverlay(n || {}); });
// (13-12-2026, el usuario: «que se pueda dar a subir volumen con el teclado como siempre») sin el explorador de Windows -Playnido como su
// interfaz- las teclas de volumen las hace pad.exe (NoJoy.VolKey) y aquí sale el volumen, como el de Windows: abajo en el centro, encima de
// todo y sin quitar el foco; se va solo en 1,5 s
let volWin = null, volT = null;
function volOsd(line) {
  const m = /^vol (-?\d+) (\d)/.exec(String(line || '')); if (!m || +m[1] < 0) return;
  const v = +m[1], mute = m[2] === '1';
  try {
    const W = 300, H = 64, b = screen.getPrimaryDisplay().bounds;
    if (!volWin || volWin.isDestroyed()) {
      volWin = new BrowserWindow({ width: W, height: H, x: Math.round(b.x + (b.width - W) / 2), y: b.y + b.height - H - 90, frame: false, transparent: true, resizable: false, movable: false, focusable: false, skipTaskbar: true, alwaysOnTop: true, show: false, webPreferences: { contextIsolation: true, sandbox: true, backgroundThrottling: false } });
      volWin.setAlwaysOnTop(true, 'screen-saver'); volWin.setIgnoreMouseEvents(true);
      volWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(`<!DOCTYPE html><meta charset="utf-8"><style>*{margin:0;box-sizing:border-box}body{overflow:hidden;background:transparent;font-family:'Segoe UI',system-ui,sans-serif}
        .c{position:absolute;inset:6px;display:flex;align-items:center;gap:12px;padding:0 16px;border-radius:14px;background:rgba(14,18,28,.94);border:1px solid rgba(255,255,255,.14);color:#fff}
        .i{width:22px;text-align:center;font-size:18px}.b{flex:1;height:6px;border-radius:3px;background:rgba(255,255,255,.18);overflow:hidden}.f{height:100%;background:#7fb0ff;transition:width .12s}
        .n{width:34px;text-align:right;font-weight:700;font-size:14px}</style><div class="c"><div class="i" id="i">🔊</div><div class="b"><div class="f" id="f"></div></div><div class="n" id="n"></div></div>`));
    }
    const js = `document.getElementById('f').style.width='${mute ? 0 : v}%';document.getElementById('n').textContent='${mute ? '—' : v}';document.getElementById('i').textContent='${mute || !v ? '🔇' : v < 40 ? '🔉' : '🔊'}';`;
    const show = () => { try { volWin.webContents.executeJavaScript(js).catch(() => {}); volWin.showInactive(); volWin.moveTop(); } catch {} };
    if (volWin.webContents.isLoading()) volWin.webContents.once('did-finish-load', show); else show();
    clearTimeout(volT); volT = setTimeout(() => { try { volWin.hide(); } catch {} }, 1500);
  } catch (err) { logErr(err); }
}
// Los amigos: lo último se guarda para el menú rápido y para la pestaña «Amigos» de la consola (amigos.json, que lee ConsoleEnhancer)
let friendsCache = null, friendsAt = 0, friendsBusy = null, friendsLive = false, friendsGeneration = 0;
// live: alguien los está mirando (la pestaña Amigos, el menú rápido). Los de Switch solo se piden entonces (lib/nsfriends.js)
function friendsGet(maxAge, live) {
  if (friendsCache && Date.now() - friendsAt < (maxAge || 0)) return Promise.resolve(friendsCache);
  if (friendsBusy && live && !friendsLive) return friendsBusy.then(()=>friendsGet(0,true));
  if (!friendsBusy) friendsLive = !!live;
  const generation = friendsGeneration;
  if (!friendsBusy) friendsBusy = (async () => {
    try {
      const r = await consoles.friends(sessionFetch, live);
      if (generation !== friendsGeneration) return {list:[],errors:{}};
      friendsCache = r; friendsAt = Date.now();
      try {
        const ord = { playing: 0, online: 1, offline: 2 };
        const l = r.list.slice().sort((a, b) => (ord[a.state] ?? 3) - (ord[b.state] ?? 3) || (b.last || 0) - (a.last || 0) || String(a.name).localeCompare(b.name)).slice(0, 200)
          .map(f => ({ n: f.name, p: f.plat === 'psn' ? 'PlayStation' : f.plat === 'xbox' ? 'Xbox' : f.plat === 'steam' ? 'Steam' : f.plat === 'switch' ? 'Nintendo Switch' : f.plat, s: f.state, g: f.state === 'playing' ? f.game || '' : '', d: f.device || '' }));
        disco.pon(ud('amigos.json'), JSON.stringify({ at: Date.now(), list: l }));
      } catch {}
      return r;
    } catch (err) { return friendsCache || { list: [], errors: { all: err.message } }; } finally { friendsBusy = null; }
  })();
  return friendsBusy;
}
ipcMain.handle('friends', (e, live) => friendsGet(0, live === true));
// (con la consola abierta o el menú rápido, al día cada minuto aunque Playnido esté dormido)
setInterval(async () => { if (consoles.has('psn') || consoles.has('steam') || consoles.has('xbox')) { if (qcOpen || await ceRunning()) friendsGet(25e3).catch(() => {}); } }, 30e3);
ipcMain.handle('friendDetail', async (e, plat, id) => { try { return await consoles.friendDetail(plat, id); } catch (err) { return { games: [], trophies: [], error: err.message }; } });
// (12-12-2026: guardada en disco y sin buscar dos veces lo mismo a la vez -lib/gameart.js-; antes, lib/trailers.js cada vez)
ipcMain.handle('coverArt', async (e, t) => { try { return await gameart.cover(String(t || '').slice(0, 160)); } catch { return null; } });
ipcMain.handle('bgArt', async (e, t) => { try { return await require('./lib/trailers').art(t); } catch { return []; } });
ipcMain.handle('trailerSeg', (e, u) => require('./lib/trailers').seg(u));
// Precios de PlayStation Store, Xbox y Nintendo eShop para el comparador
// (una tienda cada vez -12-12-2026: antes, las tres juntas, al ritmo de la más lenta- → { v: su oferta, o null si no lo tiene; at } o, si no ha
// contestado, { fail, v, at: lo último que se supo }: la ficha lo vuelve a pedir más tarde)
ipcMain.handle('consolePrice', async (e, title, store, year, prio) => { try { return await capped(require('./lib/consoleprices').price(String(store), String(title || '').slice(0, 160), browser.session(), year, !!prio), 25000, { fail: true, v: null, at: 0 }); } catch { return { fail: true, v: null, at: 0 }; } });
// (los nombres de las tiendas de PC del comparador: antes se pedían a CheapShark; ahora van en lib/storeapi.js)
ipcMain.handle('storeNames', () => storeapi.PC_SHOPS);
async function storeUrl(d) {
  // (las tiendas de consola: la ficha ya encontrada; las demás tiendas de PC: el enlace que da el servidor de Playnido con su precio)
  if (d.url && /^https:\/\//i.test(String(d.url))) return String(d.url);
  const t = encodeURIComponent(d.title || '');
  switch (String(d.storeID)) {
    case '1': return d.steamAppID ? `https://store.steampowered.com/app/${d.steamAppID}/?l=spanish` : `https://store.steampowered.com/search/?term=${t}&l=spanish`;
    case '7':
      try {
        const r = await fetch(`https://catalog.gog.com/v1/catalog?limit=1&query=like%3A${t}&order=desc%3Ascore&productType=in%3Agame%2Cpack&countryCode=${region.cc()}&locale=${region.loc()}&currencyCode=${region.currency()}`, { signal: AbortSignal.timeout(6000) });
        const p = (await r.json()).products?.[0];
        if (p && p.storeLink) return p.storeLink.replace('/en/', `/${region.gog()}/`);
      } catch {}
      return `https://www.gog.com/${region.gog()}/games?query=${t}`;
    case '25': return `https://store.epicgames.com/${region.epic()}/browse?q=${t}&sortBy=relevancy&sortDir=DESC&count=40`;
    case '15': return `https://www.fanatical.com/${region.lang()}/search?search=${t}`;
    case '3': return `https://www.greenmangaming.com/${region.lang() === 'en' ? '' : region.lang() + '/'}search?query=${t}`;
    case 'key4games': return k4gLang(`https://key4games.com/catalog/?q=${t}`);
    case '11': return `https://www.humblebundle.com/store/search?search=${t}`;   // (10-12-2026: Humble como enlace, sin el servicio de precios)
    // Instant Gaming: sin precio (ver lib/keyprices.js): su búsqueda de ese juego o, desde Tienda › Saldo, la de tarjetas de esa consola.
    // (12-12-2026) plat: solo ese juego en esa plataforma (pc, ps, xbox, nintendo: los botones de su tarjeta en la ficha)
    case 'ig': return require('./lib/keyprices').igUrl(d.title, d.gift, d.plat);
    default: return `https://store.steampowered.com/search/?term=${t}&l=spanish`;
  }
}
// (AllYouPlay: su verificación anti-bots no deja pasar al navegador de Playnido; va en una ventana de Chrome / Edge, como las apps)
// (12-12-2026, el usuario: «no va bien lo de abrir Key4Games») la de Key4Games, igual: se quedaba 12 s en la verificación antes de pasar a Chrome
const EXT_SHOPS = { 32: 'AllYouPlay', key4games: 'Key4Games' };
// (12-12-2026, el usuario: «la web de key4games se me abre en francés teniendo región e idioma español en el launcher») su catálogo de Awin es
// el de Francia: todas sus páginas van con /fr/. La web tiene las mismas páginas, con la misma dirección, en estos idiomas (sus mapas del
// sitio públicos -/<idioma>/wp-sitemap.xml- dan las mismas 27.671 fichas en cada uno); en inglés, sin nada delante. Otro idioma, en inglés
const K4G_LANGS = ['es', 'de', 'fr', 'it', 'pt', 'nl', 'pl', 'tr', 'ja', 'ko', 'zh'];
function k4gLang(url) {
  let u; try { u = new URL(url); } catch { return url; }
  if (!/(^|\.)key4games\.com$/i.test(u.hostname)) return url;
  const l = region.lang(), rest = u.pathname.replace(/^\/(?:[a-z]{2})(?=\/)/, '');
  if (!/^\/(product|catalog)\//.test(rest)) return url;
  u.pathname = (K4G_LANGS.includes(l) ? '/' + l : '') + rest;
  return u.href;
}
// ¿Se llega a esa web desde esta conexión? (algunas operadoras bloquean a ratos direcciones de Cloudflare: la página se quedaba en blanco sin decir
// por qué) Solo se conecta, sin pedir nada. false: no contesta y el resto de internet sí; en la duda, se abre
// (12-12-2026, el usuario: «hay veces que al darle a comprar en key4games se buguea y no se ve la página») tls: también el saludo cifrado. Con
// los bloqueos de la operadora la conexión a veces se abre y luego no pasa nada: la ventana se quedaba en blanco cargando para siempre. (Sin
// mirar el certificado: solo si contesta; un antivirus que mira las webs cifradas pone el suyo, y no es que la web no conteste)
const netReach = (host, ms, tls) => new Promise(r => {
  let end = false; const s = tls ? require('tls').connect({ host, port: 443, ...(require('net').isIP(host) ? {} : { servername: host }), autoSelectFamily: true, ALPNProtocols: ['http/1.1'], rejectUnauthorized: false }) : require('net').connect({ host, port: 443, autoSelectFamily: true }), f = ok => { if (end) return; end = true; clearTimeout(t); s.destroy(); r(ok); };
  const t = setTimeout(() => f(false), ms); s.on(tls ? 'secureConnect' : 'connect', () => f(true)); s.on('error', () => f(false));
});
// (13-12-2026, el usuario: «he abierto Remnant 2 en la tienda de Key4Games y no abre, y luego otros enlaces de Key4Games: se ha bloqueado») su
// registro: «key4games.com: no contesta desde esta conexión» cuatro veces (la operadora bloqueando direcciones de Cloudflare, como los días de
// partido). Cada intento esperaba hasta 10 s sin decir nada y los siguientes, otra vez. Ahora lo sabido de cada web se recuerda un rato (no
// contesta: 90 s; contesta: 30 s), dos intentos a la vez esperan al mismo, y la pantalla dice «Comprobando…» mientras tanto (renderer: shopDown
// deja abrirla igualmente: force)
const downMemo = new Map(), downPend = new Map();
async function siteDown(url) {
  let h = ''; try { const q = new URL(url); h = q.hostname; for (const k of ['ued', 'ulp', 'murl']) { const v = q.searchParams.get(k); if (v && /^https?:/i.test(v)) { h = new URL(v).hostname; break; } } } catch { return null; }
  if (!h) return null;
  const m = downMemo.get(h);
  if (m && Date.now() - m.at < (m.down ? 90e3 : 30e3)) return m.down;
  if (downPend.has(h)) return downPend.get(h);
  const p = (async () => {
    if (await netReach(h, 6000, true)) return null;
    return (await Promise.all(['www.awin1.com', 'store.steampowered.com', 'www.microsoft.com'].map(x => netReach(x, 4000)))).some(Boolean) ? h.replace(/^www\./, '') : null;
  })().then(down => { downMemo.set(h, { at: Date.now(), down }); return down; }, () => null).finally(() => downPend.delete(h));
  downPend.set(h, p);
  return p;
}
ipcMain.handle('openStore', async (e, d) => {
  d = d || {};
  // (revisión legal, 10-12-2026) Las ofertas que vienen de IsThereAnyDeal se abren con su enlace tal cual: sus condiciones no dejan quitar
  // ni cambiar su afiliado («you can't remove affiliate tags from the URLs»), así que a esas no se les pone el de Playnido. Las de la API
  // de Fanatical ya traen el de Playnido (Awin: no se le vuelve a poner); con los enlaces de afiliado desactivados (Ajustes), se abre su
  // página sin él (url0) o, si no la trae, su búsqueda. (11-12-2026) Lo mismo las de los feeds de afiliado (src 'feed': su enlace es el de
  // Awin o Admitad, tal cual). Las de Instant Gaming (src 'ig': su ficha) llevan el afiliado como cualquier enlace suyo (affiliate.apply)
  const src = String(d.src || '');
  let u;
  // (Key4Games: su ficha en tu idioma -k4gLang-. Su enlace de Awin -pclick.php?p=…- lleva a la ficha en francés del catálogo: en su lugar, el
  // enlace de Awin a esa ficha en tu idioma -cread.php, el de Playnido, affiliate.apply-)
  if (String(d.storeID) === 'key4games' && /^https:\/\/([a-z0-9-]+\.)*key4games\.com\//i.test(String(d.url0 || ''))) d = { ...d, url0: k4gLang(String(d.url0)), ...(src === 'feed' ? { url: affiliate.apply(k4gLang(String(d.url0))) } : {}) };
  if (src === 'itad') u = await storeUrl(d);
  else if (src === 'fan' || src === 'feed') u = affiliate.isOn() ? await storeUrl(d) : /^https:\/\//i.test(String(d.url0 || '')) ? String(d.url0) : await storeUrl({ ...d, url: null });
  else u = affiliate.apply(await storeUrl(d));
  // (la página de la tienda: la de dentro del enlace de afiliado o, si no la lleva, url0)
  const down = d.force ? null : await siteDown(/^https:\/\//i.test(String(d.url0 || '')) ? String(d.url0) : u);
  if (down) { logErr(`[web] ${down}: no contesta desde esta conexión (el resto de internet, sí)`); return { down }; }
  if (EXT_SHOPS[String(d.storeID)]) { apps.openWeb(u, EXT_SHOPS[String(d.storeID)]).catch(logErr); return true; }
  browser.open(win, u, { raw: src === 'itad' }); return true;
});
// Webs de claves (Tienda → Claves) y canjear una clave en su tienda (la clave ya puesta donde se puede)
ipcMain.handle('openSite', (e, url) => { if (!/^https:\/\/[a-z0-9.-]+\//i.test(String(url))) return false; browser.open(win, affiliate.apply(String(url))); return true; });
const REDEEM = {
  steam: k => `https://store.steampowered.com/account/registerkey?key=${encodeURIComponent(k)}`,
  gog: k => `https://www.gog.com/redeem/${encodeURIComponent(k.replace(/[^A-Za-z0-9]/g, ''))}`,
  epic: () => 'https://store.epicgames.com/redeem',
  xbox: () => `https://www.xbox.com/${region.loc()}/redeemcode`,
  ms: () => 'https://account.microsoft.com/billing/redeem',
  psn: k => `https://store.playstation.com/?voucherCode=${encodeURIComponent(k)}&cartAction=view&transactAction=redeemVoucher`,
  nintendo: () => 'https://ec.nintendo.com/redeem',
  ea: () => 'https://www.ea.com/redeem',
  ubisoft: () => `https://store.ubisoft.com/${region.lang() === 'en' ? 'ie' : region.lang()}/redeem`,
  // (12-12-2026: Tienda › Claves y Cuentas con las mismas plataformas -app.js PLATS-) Riot: sus tarjetas prepago y códigos de contenido, en
  // su web de canjear (la que da su soporte); el código se escribe en su casilla al aparecer
  riot: () => 'https://shop.riotgames.com/redeem/',
};
ipcMain.handle('redeemKey', (e, plat, key) => {
  const k = String(key || '').trim().slice(0, 64), f = REDEEM[plat];
  if (plat === 'ms' || plat === 'xbox') {
    browser.open(win, REDEEM.ms(), { extOk: true });
    return true;
  }
  if (!f || !k) return false;
  clipboard.writeText(k);   // (por si la web no la coge sola: Ctrl+V)
  // En las webs que no la reciben en el enlace, se escribe en su casilla cuando aparece
  const js = `(() => { const v = ${JSON.stringify(k)}; const ok = e => { const r = e.getBoundingClientRect(); return r.width > 40 && r.height > 10 && !e.disabled && !e.readOnly; };
    const c = [...document.querySelectorAll('input[type=text],input:not([type]),input[type=search]')].filter(ok);
    const e = c.find(x => /code|c[oó]digo|key|clave|voucher|token/i.test((x.name || '') + (x.id || '') + (x.placeholder || '') + (x.getAttribute('aria-label') || ''))) || (c.length === 1 ? c[0] : null);
    if (!e || e.value) return !!(e && e.value);
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(e, v);
    e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); e.focus(); return true; })()`;
  let done = false;
  browser.open(win, f(k), { extOk: true, watch: async wc => { if (done || !wc || /steampowered|gog\.com\/redeem\/|voucherCode/.test(wc.getURL())) return; try { if (await wc.executeJavaScript(js)) done = true; } catch {} } });
  return true;
});
// Categorías (cooperativo / multijugador online): lo que ya se sabe; lo demás se busca detrás y avisa con «catsReady»
ipcMain.handle('gameCats', (e, items) => { try { return gamecats.get(Array.isArray(items) ? items.slice(0, 3000) : []); } catch { return {}; } });
ipcMain.handle('apps', () => apps.list(() => send('appsChanged')));
ipcMain.handle('openApp', (e, id, d) => apps.open(String(id), null, { display: d == null ? null : +d }));
ipcMain.handle('appWhere', (e, id) => appWhere(String(id)));
ipcMain.handle('affiliateInfo', () => ({ on: readJ('config.json', {}).affiliate !== false, stores: affiliate.stores(), adj: affiliate.adjust() }));
ipcMain.handle('openQc', (e, card) => { if (e.sender !== (win && win.webContents)) return false; qcShow(['wifi', 'sound', 'bt'].includes(card) ? card : null).catch(logErr); return true; });
// (revisión legal, 10-12-2026: ya no se leen los precios de las webs de Instant Gaming y Eneba -las claves y las tarjetas de saldo-;
// Instant Gaming sale como enlace, sin precio: ver lib/keyprices.js y el caso 'ig' de storeUrl)
// ---------- la región (Ajustes › Región; la primera vez, en los primeros pasos): de qué país son las tiendas y las claves ----------
// (guardada en config.json; sin elegir todavía: la de Windows si está en la lista, y si no España)
function regionInit() { const c = readJ('config.json', {}); region.set(c.region || region.guess(app.getLocale())); money.load().catch(() => {}); }
ipcMain.handle('region', () => ({ cur: region.cc(), currency: region.currency(), asked: !!readJ('config.json', {}).region, list: region.list() }));
ipcMain.handle('setRegion', (e, cc) => {
  const c = readJ('config.json', {}); c.region = region.set(cc); writeJ('config.json', c);
  try { require('./lib/storeapi').clearCache(); } catch {}
  return { cur: region.cc(), currency: region.currency() };
});

// ---------- cuentas ----------
// (con tope: una web que no contesta dejaba «Actualizando…» y la lista de amigos esperándola)
const sessionFetch = url => browser.session().fetch(url, { credentials: 'include', signal: AbortSignal.timeout(20000) });
ipcMain.handle('accounts', () => consoles.status());
ipcMain.handle('accountsSync', () => consoles.syncAll(sessionFetch));
ipcMain.handle('disconnect', (e, which) => {
  friendsGeneration++; friendsCache = null; friendsAt = 0;
  if (which === 'nsf') disco.pon(ud('amigos.json'), JSON.stringify({ at:Date.now(), list:[] }));
  return consoles.disconnect(which);
});
ipcMain.handle('achList', async (e, kind, id, extra) => { try { return { list: await consoles.achList(kind, id, extra) }; } catch (err) { return { error: consoles.dice(err) }; } });
ipcMain.handle('xboxConnect', async (e, key) => { try { return { ok: true, status: await consoles.xboxConnect(key) }; } catch (err) { return { ok: false, error: consoles.dice(err) }; } });
ipcMain.handle('openXblSite', () => { browser.open(win, 'https://xbl.io/'); return true; });
// Licencias y avisos de terceros (página local, se ve también sin internet)
ipcMain.handle('openLicenses', () => { browser.open(win, require('url').pathToFileURL(path.join(__dirname, 'renderer', 'licenses.html')).href); return true; });

// Al conectar: se abre la web en el navegador interno y, cuando hay sesión, se termina solo.
async function finish(kind, fn) {
  browser.close();
  send('account', { kind, stage: 'syncing' });
  try { send('account', { kind, stage: 'ok', status: await fn() }); }
  catch (err) { logErr(`[cuenta ${kind}] ` + (err && err.stack || err)); send('account', { kind, stage: 'error', error: consoles.dice(err) }); }
}
function watchPage(url, check) {
  let done = false;
  browser.open(win, url, { watch: async wc => { if (done || !wc) return; try { const r = await check(wc); if (r && !done) { done = true; await r(); } } catch {} } });
}
ipcMain.handle('connect', async (e, kind) => {
  if (kind === 'psn') watchPage('https://www.playstation.com/es-es/', async () => {
    const j = await (await sessionFetch('https://ca.account.sony.com/api/v1/ssocookie')).json();
    return j && j.npsso ? () => finish('psn', () => consoles.psnConnect(j.npsso)) : null;
  });
  // Steam: basta con iniciar sesión en la web de Steam (no hace falta clave de desarrollador).
  else if (kind === 'steam') watchPage('https://steamcommunity.com/login/home/?goto=%2Fmy%2F', async wc => {
    if (!/steamcommunity\.com\/(id|profiles)\//.test(wc.getURL())) return null;
    return () => finish('steam', () => consoles.steamConnect());
  });
  // Epic: sin iniciar sesión desde Playnido; se lee lo que su launcher ya guarda en este PC (lib/consoles.js, epicLocal)
  else if (kind === 'epic') finish('epic', () => consoles.epicConnect());
  // GOG: directo a su página de inicio de sesión (la de la web, a pantalla completa: en la portada sale en una ventanita
  // dentro de la página, donde el mando y el teclado en pantalla no llegan). Al entrar vuelve a gog.com con la sesión hecha.
  else if (kind === 'gog') watchPage('https://login.gog.com/auth?client_id=46755278331571209&response_type=code&redirect_uri=' + encodeURIComponent('https://www.gog.com/on_login_success?returnTo=/es/'), async () => {
    const u = await (await sessionFetch('https://menu.gog.com/v1/account/basic')).json();
    return u && u.isLoggedIn ? () => finish('gog', async () => { await consoles.gogSync(sessionFetch); return consoles.status(); }) : null;
  });
  // Riot: su web de la cuenta. Al iniciar sesión vuelve a account.riotgames.com, que enseña tu Riot ID.
  else if (kind === 'riot') watchPage('https://account.riotgames.com/', async wc => {
    if (!/^https:\/\/account\.riotgames\.com\//.test(wc.getURL())) return null;
    const r = await wc.executeJavaScript(`fetch('/api/account/v1/user', { credentials: 'include' }).then(r => r.ok ? r.json() : null).catch(() => null)
      .then(u => ({ u, page: /riot id|id de riot/i.test(document.body ? document.body.innerText : '') && !/^https:\\/\\/auth\\./.test(location.href) }))`);
    if (!r || (!r.u && !r.page)) return null;
    return () => finish('riot', async () => { await consoles.riotSync(sessionFetch, consoles.riotName(r.u), await library.riotArt(app.getPath('userData')).catch(() => null)); return consoles.status(); });
  });
  // Amigos de Switch: la cuenta Nintendo de la app Nintendo Switch Online (el aviso de que pasa por nxapi-znca-api ya se ha aceptado:
  // renderer/app.js). Al volver con el código, se conecta y se comprueba con la lista
  else if (kind === 'nsf') {
    const { url, prefix, scheme } = consoles.nsf.authUrl();
    let started = false;
    const done = target => {
      if (started) return; started = true;
      finish('nsf', async () => { const r = await consoles.nsf.connect(target); friendsCache = null; return Object.assign(consoles.status(), r && r.warn ? { nsfWarn: r.warn } : {}); });
    };
    try {
      const ses = browser.session();
      if (!ses.protocol.isProtocolHandled(scheme)) ses.protocol.handle(scheme, req => { done(req.url); return new Response('<html><body style="background:#111;color:#fff;font:24px Segoe UI;padding:40px">Conectando con Playnido…</body></html>', { headers: { 'content-type': 'text/html' } }); });
    } catch {}
    browser.open(win, url, { intercept: { prefix, cb: done } });
  }
  else if (kind === 'nintendo') {
    const { url, prefix, scheme } = consoles.nintendoAuthUrl();
    let started = false;
    const done = target => { if (started) return; started = true; finish('nintendo', () => consoles.nintendoConnect(target)); };
    try {
      const ses = browser.session();
      if (!ses.protocol.isProtocolHandled(scheme)) ses.protocol.handle(scheme, req => { done(req.url); return new Response('<html><body style="background:#111;color:#fff;font:24px Segoe UI;padding:40px">Conectando con Playnido…</body></html>', { headers: { 'content-type': 'text/html' } }); });
    } catch {}
    browser.open(win, url, { intercept: { prefix, cb: done } });
  }
  return true;
});
function steamLocalId() {
  try {
    const out = require('./lib/regq').leeYa(['HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath']);
    const root = out.match(/SteamPath\s+REG_SZ\s+(.+)/)[1].trim();
    const users = gi(parse(fs.readFileSync(path.join(root, 'config', 'loginusers.vdf'), 'utf8')), 'users') || {};
    const ids = Object.keys(users);
    return ids.find(k => gi(users[k], 'MostRecent') === '1') || ids[0] || null;
  } catch { return null; }
}

// ---------- ConsoleEnhancer ----------
// (la precarga esperando, escondida, no cuenta como «la consola abierta»)
// (el 09-12, con Windows sin memoria, tasklist no se pudo ni abrir -spawn ENOMEM- y la vigilancia de la consola se caía: ahora, si no se
// puede mirar, vale lo último que se vio)
let ceLastOn = false;
// (12-12-2026, el usuario, en su otro PC -AMD-: «ya ni me deja activar mejorar imagen ni nada») la prueba que crea los ajustes de la consola
// (ceEnsureIni: ConsoleEnhancer.exe --dry-run) es el mismo programa, y desde el 12-12 sigue de fondo hasta 3 min si tarda: mientras, todo
// la tomaba por «la consola abierta»: el menú rápido enseñaba la tarjeta «Consola» en vez de «Imagen», «Activar» decía «la consola está
// abierta con otra cosa», la capturadora y Remote Play no se abrían y Playnido se quedaba quieto como con la consola delante. Y una prueba
// colgada (de antes de cerrar Playnido: sigue viva sin él) lo dejaba así para siempre. Ahora no cuentan los ConsoleEnhancer.exe que no son la
// consola: la prueba de Playnido (ceIniProc) y los que su orden dice que son ayudantes (--dry-run, el guardián de la barra -que sigue tras
// cerrarse la consola-, los pasos de administrador, pruebas…: ceAux, mirado una vez por proceso). Las pruebas colgadas, cerradas (ceAuxClean)
const CE_AUX_RX = /\s--(dry-run|asistente-auto|ce-guarda-barra|mando-pc|nvidia-profiles|ce-rtx-hdr-admin|componentes|steam-bigpicture|test-|simula|ui-preview|splash-preview|salir)\b/i;
const ceAux = new Map();   // pid → { aux, dry, at (cuándo se abrió), exe, cmd }
let ceAuxScan = null;
function ceAuxLook() {
  if (ceAuxScan) return ceAuxScan;
  const ps = "Get-CimInstance Win32_Process -Filter \"Name='ConsoleEnhancer.exe'\" | ForEach-Object { '' + $_.ProcessId + '|' + $(if ($_.CreationDate) { $_.CreationDate.ToUniversalTime().ToString('o') } else { '' }) + '|' + $_.ExecutablePath + '|' + $_.CommandLine }";
  ceAuxScan = new Promise(r => {
    try {
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 15000 }, (e, out) => {
        for (const l of String(out || '').split(/\r?\n/)) {
          const m = l.match(/^(\d+)\|([^|]*)\|([^|]*)\|(.*)$/); if (!m) continue;
          const cmd = ' ' + m[4].trim();
          // (sin orden -un proceso de otro usuario o elevado: Windows no la da-: como siempre, cuenta como la consola)
          ceAux.set(+m[1], { aux: m[4].trim() ? CE_AUX_RX.test(cmd) : false, dry: /\s--dry-run\b/i.test(cmd), at: Date.parse(m[2]) || 0, exe: m[3], cmd: m[4].trim().slice(0, 220) });
        }
        r();
      });
    } catch { r(); }
  }).finally(() => { ceAuxScan = null; });
  return ceAuxScan;
}
// (una prueba de sus ajustes de hace más de 3,5 min -Playnido corta la suya a los 3- está colgada: se cierra, con lo que tenía a la vista
// -un aviso sin contestar, p. ej.- en error.log para saber por qué)
async function ceAuxClean(pids) {
  for (const id of pids) {
    const a = ceAux.get(id);
    if (!a || !a.dry || !a.at || Date.now() - a.at < 210e3 || (ceIniProc && ceIniProc.pid === id)) continue;
    a.dry = false;
    const wins = await ceWinsOf(a.exe);
    execFile('taskkill', ['/PID', String(id), '/T', '/F'], { windowsHide: true }, () => {});
    logErr(new Error(`[consola] una prueba de sus ajustes colgada desde hace ${Math.round((Date.now() - a.at) / 60e3)} min (pid ${id}: ${a.cmd}): cerrada${wins}`));
  }
}
// (las ventanas a la vista de ese ConsoleEnhancer.exe, para error.log: un aviso que nadie puede contestar deja la prueba esperando)
async function ceWinsOf(exe) {
  try {
    const l = (await ww.list()).filter(w => w.path && exe && w.path.toLowerCase() === String(exe).toLowerCase());
    return l.length ? ' · ventanas: ' + l.slice(0, 4).map(w => `«${String(w.title || '').slice(0, 80)}» ${w.w}x${w.h}`).join(', ') : ' · sin ventanas a la vista';
  } catch { return ''; }
}
const ceRunning = () => preAdopted.then(() => new Promise(r => {
  try {
    execFile('tasklist', ['/FI', 'IMAGENAME eq ConsoleEnhancer.exe', '/NH', '/FO', 'CSV'], { windowsHide: true, timeout: 8000 }, async (e, out) => {
      try {
        if (e && !out) return r(ceLastOn);
        const pids = [...String(out || '').matchAll(/"ConsoleEnhancer\.exe","(\d+)"/gi)].map(m => +m[1]);
        for (const id of [...ceAux.keys()]) if (!pids.includes(id)) ceAux.delete(id);   // (ya cerrados: Windows reutiliza los números)
        const cand = pids.filter(id => !(pre && !pre.shown && pre.pid === id) && !(ceIniProc && ceIniProc.pid === id) && !(ceProc && ceProc.pid === id && ceMode));
        if (cand.some(id => !ceAux.has(id))) await ceAuxLook();
        ceAuxClean(cand).catch(() => {});
        // (la abierta por Playnido -ceProc, con su modo- es la consola sin mirar más)
        r(ceLastOn = pids.some(id => ceProc && ceProc.pid === id && ceMode) || cand.some(id => !(ceAux.get(id) || {}).aux));
      } catch { r(ceLastOn); }
    });
  } catch { r(ceLastOn); }
}));
// ---------- la consola al instante: precargada ----------
// En modo consola y con la capturadora, Playnido deja la consola abierta y escondida con su motor de imagen ya arrancado
// (ConsoleEnhancer.exe --precarga: ~330 MB, sin la capturadora ni nada a la vista; ver Precarga.cs en ConsoleEnhancer). Al pulsar
// Jugar, --mostrar la enseña y la consola sale en ~1,5 s en vez de ~6,5 s. Se cierra al abrir un juego del PC (toda la memoria
// para él), al ir a Remote Play o al dormirse el PC, y se vuelve a abrir al volver a Playnido.
let pre = null, preT = null;   // pre: { pid, shown, at }
const pidAlive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
const ceRun = (args, env) => new Promise(r => {
  const p = spawn(cePath, args, { cwd: path.dirname(cePath), env: { ...process.env, ...(env || {}) }, windowsHide: true, stdio: 'ignore' });
  p.on('exit', c => r(c)); p.on('error', () => r(-1));
});
// (el usuario, en su otro PC -AMD, dos pantallas-: «el Remote Play pone que está iniciando, se cierra y vuelve al launcher; con el de
// Xbox lo mismo» y «sigue dando error al poner imagen mejorada») en un PC donde la consola no se había abierto nunca no tiene sus
// ajustes (consoleenhancer.ini): Playnido no podía apuntar remoteplay=ps5 / xbox / web (se abría como capturadora, sin capturadora, y
// se cerraba) y la consola sacaba su asistente de ventanas detrás de Playnido. Ahora, antes de abrirla, si faltan, se crean con su
// detección automática (--dry-run: sin ventanas, ~2 s) para la gráfica, pantallas y capturadora de ESE PC
let ceIniBusy = null, capAuto = null;   // capAuto: Playnido Capture instalándose sola ({ busy, stage, pct } o { error })
// Los arreglos de Playnido Capture que trae Playnido (lib/capinstall.js patch). (10-12-2026, el usuario: «Solo de Playnido») si con ellos se
// ha quitado algo de Neural Rendering de la carpeta de la capturadora, se apunta para decirlo una sola vez (config.nrQuitado: 1 = por
// decir, 2 = ya dicho; renderer/app.js nrNotice)
let capFallos = 0;
async function capAutoRun() {
  const ci = require('./lib/capinstall'), otra = () => setTimeout(() => capAutoRun().catch(() => {}), [60e3, 3 * 60e3][capFallos++] || 10 * 60e3);
  if (capAuto && capAuto.busy) return;
  if (gameNow() && ci.installed()) { setTimeout(() => capAutoRun().catch(() => {}), 10 * 60e3); return; }
  // (lo que falta y trae Playnido, al momento; si se lo llevó el antivirus, lo decide el usuario: capRevisa)
  if (!ci.installed() && !(await capRevisa())) {
    if (capAuto && (capAuto.av || capAuto.busy)) return;
    capAuto = { busy: true, stage: 'download', pct: 0 };
    try {
      await ci.install(p => { Object.assign(capAuto, p); send('capInstall', p); });
      cePath = ce.find(); capAuto = null; send('capInstall', { stage: 'done' }); logErr('[capture] instalada sola (' + ci.estado(cePath) + ')');
    } catch (err) {
      if (err && err.quitado) { logErr(err); await capAviso(); return; }
      capAuto = { busy: false, error: String(err && err.message || err) };
      logErr('[capture] no se ha podido instalar sola: ' + capAuto.error + ' (se vuelve a probar)');
      send('capInstall', { stage: 'auto-error', error: capAuto.error });
      otra(); return;
    }
  }
  if (!cePath) cePath = ce.find();
  if (cePath && !(await ceComps(0)) && !(await (ceCompsP || Promise.resolve(false)))) { otra(); return; }
  capFallos = 0;
}
// (12-12-2026, el usuario, en su otro PC: «Playnido Capture no ha podido prepararse», «pone para instalar en Ajustes», «falta el programa de
// la consola») el programa estaba al abrir Playnido y ha desaparecido después (lib/capinstall.js faltan). Se mira antes de usarlo, al abrir
// Ajustes o la Consola y cada 10 min; si falta algo se repone solo -lo que trae Playnido, al momento; si no, se baja- y Ajustes › Capturadora,
// la pestaña Consola y el menú rápido dicen por qué falta y qué hacer. Si se lo ha llevado el antivirus no se vuelve a poner por las
// buenas: lo decide el usuario (restaurarlo allí, o «Reintentar»)
let capRevP = null, capRepuesta = false, capRevAt = 0;
const capPorque = () => !capAuto ? 'falta Playnido Capture: se está instalando' : capAuto.busy ? `Playnido Capture se está instalando · ${capAuto.pct || 0} %` : capAuto.error || 'falta Playnido Capture';
// (av: qué antivirus -{ n, def }, capinstall.antivirus-: renderer/app.js dice dónde permitirlo)
function capQuitado(error, av) { capAuto = { busy: false, error, av }; send('capInstall', { stage: 'auto-error', error, av }); }
async function capAviso(c) {
  const ci = require('./lib/capinstall');
  if (c === undefined) c = await ci.causa().catch(() => null);
  const a = c && c.defender ? { n: 'Microsoft Defender', def: true } : await ci.antivirus().catch(() => null);
  logErr(new Error('[capture] antivirus activo: ' + (a ? a.n : 'no se sabe')));
  capQuitado(capAvTxt(c, a), a || { n: '', def: false });
}
const capAvTxt = (c, a) => c && c.defender ? `Microsoft Defender ha quitado Playnido Capture de este PC${c.amenaza ? ' · ' + c.amenaza : ''}` : 'Los archivos de Playnido Capture desaparecen de este PC · ' + (a && !a.def ? `Antivirus activo: ${a.n}` : 'Casi siempre es el antivirus');
function capRevisa(pedido) {
  const ci = require('./lib/capinstall');
  if (ci.installed()) {
    const f = ci.exe(); if (f !== cePath) cePath = f;
    if (capAuto && !capAuto.busy && !capAuto.comps) { capAuto = null; send('capInstall', { stage: 'done' }); }
    return Promise.resolve(true);
  }
  if (capAuto && capAuto.busy && !capAuto.comps) return Promise.resolve(false);   // (ya se está instalando)
  if (!pedido && !capRevP && capAuto && Date.now() - capRevAt < 10000) return Promise.resolve(false);   // (recién mirado)
  if (!capRevP) capRevP = (async () => {
    const antes = cePath, d = path.dirname(antes || ci.BUNDLED), falta = ci.faltan(d), c = await ci.causa().catch(() => null), av = !!(c && c.defender);
    if (antes) logErr(new Error(`[capture] a Playnido Capture le falta ${falta.join(', ')} en ${d}${av ? `: Microsoft Defender lo quitó (${c.amenaza || '?'}, ${new Date(c.at).toISOString()})` : ': en el registro de Microsoft Defender no hay nada'}${c && c.sac ? ' (el Control inteligente de aplicaciones de Windows está puesto)' : ''}`));
    let rp = false;
    if (pedido || (!av && !capRepuesta)) { capRepuesta = true; rp = await ci.repone(logErr); }
    else if (!av && antes) rp = 'ido';   // (ya se repuso una vez y se ha vuelto a ir)
    cePath = ci.installed() ? ci.exe() : null;
    if (cePath) { capAuto = null; capPatch(); send('capInstall', { stage: 'done' }); return true; }
    if (av || rp === 'ido') await capAviso(rp === 'ido' ? await ci.causa().catch(() => c) : c);
    else if (antes) setTimeout(() => capAutoRun().catch(() => {}), 300);   // (falta algo que hay que bajar)
    return false;
  })().finally(() => { capRevP = null; capRevAt = Date.now(); });
  return capRevP;
}
function capPatch() {
  if (process.env.NEXO_USERDATA && process.env.NEXO_CAPPATCH !== '1') return;   // (pruebas: ver arriba, junto a require('./lib/ce'))
  const ci = require('./lib/capinstall');
  try { ci.patch(logErr); } catch (err) { logErr(err); }
  try { if (ci.nrQuitado()) nrAviso(); } catch (err) { logErr(err); }
}
function nrAviso() {
  const c = readJ('config.json', {});
  if (c.nrQuitado) return;
  c.nrQuitado = 1; writeJ('config.json', c); send('prefsChanged', { nrQuitado: 1 });
}
// (y Neural Rendering, apagado una sola vez en los ajustes de la capturadora -ce.nrOff-, en cuanto los hay; luego Playnido no lo vuelve a
// tocar: son también los del ConsoleEnhancer que el usuario tenga aparte, que sí lo lleva. Playnido no lo enciende nunca. Si alguien lo
// había encendido, también se le dice, aunque sus piezas ya no estuvieran en la carpeta de la capturadora)
function nrOffOnce() {
  try {
    const c = readJ('config.json', {});
    if ((c.hdrLook || 0) < fpsobj.HDR_LOOK.v && ce.hdrLook(fpsobj.HDR_LOOK, fpsobj.HDR_LOOK_OLD[c.hdrLook || 0])) { c.hdrLook = fpsobj.HDR_LOOK.v; writeJ('config.json', c); }   // (RTX HDR más suave, una vez por cambio; ver ce.hdrLook)
    if (c.nrOff) return;
    const antes = ce.nrOff(); if (antes === null) return;
    c.nrOff = 1; writeJ('config.json', c);
    if (antes === '1') nrAviso();
  } catch (err) { logErr(err); }
}
// (09-12-2026, el usuario, en su PC AMD: «le doy a mejorar imagen y no funciona porque pone no sé qué de ajustes; tiene que funcionar sin
// tocar nada») antes se probaba una vez con el Playnido Capture que hubiera (en ese PC, el de la descarga vieja). Ahora: primero los
// arreglos de Playnido Capture que trae Playnido (el exe que sabe crear los ajustes sin preguntar), y si aun así no salen, otra vez;
// si tampoco, lo último de su registro va a error.log para saber por qué
// (11-12-2026, el usuario: «En mi otro PC (AMD) sigue sin funcionar Remote, ni YouTube mejorado, ni nada que use la app de la
// capturadora. Arréglalo») lo de arriba no bastaba: para la consola un --dry-run es una prueba y, sin --datos=, deja sus ajustes en la
// raíz de %LOCALAPPDATA%\ConsoleEnhancer (como sus pruebas), no en settings\, donde los busca Playnido (ce.hasIni) y los lee ella al
// abrirse. En un PC donde nunca se había abierto sola (el AMD del usuario, sin capturadora) seguía «sin ajustes» después de crearlos:
// «Playnido Capture no ha podido prepararse en este PC». Probado con CE_PC_DIR: sin --datos=, <pc>\consoleenhancer.ini; con
// --datos=<pc>\settings, <pc>\settings\consoleenhancer.ini (y si ya los había dejado en la raíz, los hereda de allí)
// Y unos ajustes de otra gráfica (gpu_fabricante=nvidia -o sin él, que la consola toma por NVIDIA- en un PC sin NVIDIA: DLSS, Smooth
// Motion, VFG, streamline… que ahí no hay; abierta desde Playnido, la consola sigue con ellos sin preguntar): se rehacen una vez con su
// plan automático para la gráfica de este PC (--asistente-auto). ceGpuHay: los fabricantes de las gráficas que ve Playnido
let ceGpuHay = null, ceReplan = false;
function ceGpuMal() {
  if (ceReplan || !ceGpuHay || !ceGpuHay.size || !ce.hasIni()) return '';
  const v = ce.gpuIni() || 'nvidia';
  return ['nvidia', 'amd', 'intel'].includes(v) && !ceGpuHay.has(v) ? v : '';
}
// (12-12-2026, el usuario: otra vez «Playnido Capture no ha podido prepararse en este PC (vuelve a probar en un momento)», en un PC que no es
// este: aquí los ajustes ya estaban y en error.log no había ni rastro) dos cosas:
// - a los 45 s se cortaba la prueba y se volvía a lanzar: en un PC lento (la detección de la gráfica, las pantallas y la capturadora, o el
//   antivirus mirando el exe recién puesto) no acababa nunca y salía el aviso cada vez. Ahora quien la pide deja de esperar a los «wait» ms
//   (de serie 60 s) pero ella sigue hasta 3 min y deja los ajustes para la siguiente vez; otro intento, solo si ha terminado sin ellos
// - si aun así no salen, error.log dice exactamente por qué: qué exe se ha abierto (el de Playnido Capture de esta versión o no -capinstall
//   estado-), su código de salida explicado, cómo está la carpeta de los ajustes (ce.iniDiag) y lo último de su registro (en settings\ o, si
//   no escribió ahí, en la raíz)
const ceCodeWhy = c => ({ 3221225781: 'falta una DLL o .NET Framework (0xC0000135)', 3762504530: 'error de .NET sin controlar (0xE0434352)', 3221225477: 'se ha roto (0xC0000005)',
  3221226505: 'se ha roto (0xC0000409)', 3221225786: 'cerrada desde fuera', 3221225506: 'Windows o el antivirus no dejan abrirlo (0xC0000022)', ENOENT: 'el exe no está (¿lo ha quitado el antivirus?)', EPERM: 'Windows no deja abrirlo',
  EACCES: 'Windows no deja abrirlo', UNKNOWN: 'Windows no deja abrirlo (¿el antivirus?)', tiempo: 'no ha terminado en 3 min' })[c] || '';
let ceIniProc = null, ceIniCut = false;   // (la prueba que crea los ajustes, mientras sigue: ceIniStop)
// (12-12-2026) ceIniWhy: por qué no hay ajustes la última vez, en palabras para el menú rápido (webVfgStart: «No se ha podido poner: …»)
let ceIniWhy = '';
const CE_INI_MAL = 'Playnido Capture no ha podido prepararse en este PC (vuelve a probar en un momento)';
function ceIniStop() { const p = ceIniProc; ceIniProc = null; if (p) { ceIniCut = true; try { p.kill(); } catch {} logErr(new Error('[consola] la prueba que creaba sus ajustes, cortada: la consola se abre y los crea ella')); } }
// (12-12-2026, el usuario: «en el otro PC ya ni me deja activar mejorar imagen ni nada») sin sus componentes de terceros (XeSS en xess\,
// FSR en fsr\: no vienen en playnido-capture.zip y reinstalar la carpeta los borra; capinstall.componentes) la consola abierta desde
// Playnido se quedaba en su ventana de bajarlos, detrás de la pantalla de carga y sin mando. Se ponen antes, sin ventana. Mientras se bajan,
// o si no se ha podido (sin internet), no se abre y se dice por qué (ceCompsWhy); en modo escritorio, tras no poder, se abre como siempre
// (su ventana, con ratón, deja bajarlos a mano). wait: lo que se espera a que acaben antes de contestar (siguen de fondo)
let ceCompsP = null, ceCompsWhy = '', ceCompsMal = 0;
const ceCompsTxt = (pct, mb) => `Playnido Capture se está terminando de instalar · ${pct || 0} % de ${mb || 0} MB · Vuelve a probar en un momento`;   // (por partes, con « · »: así se traduce cada una)
function ceComps(wait = 5000) {
  if (!cePath) return Promise.resolve(true);
  let f = []; try { f = require('./lib/capinstall').componentes(cePath); } catch {}
  if (!f.length) { ceCompsWhy = ''; return Promise.resolve(true); }
  if (!ceCompsP && Date.now() - ceCompsMal < 45e3) return Promise.resolve(false);   // (no se ha podido hace nada: ceCompsWhy lo dice)
  if (!ceCompsP) {
    const que = f.map(c => `${c.titulo} ${c.version} (${c.falta ? 'falta' : 'otra versión'})`).join(', ');
    logErr(new Error(`[consola] a Playnido Capture le faltan componentes: ${que}, en ${path.dirname(cePath)}. Sin ellos se abre con su ventana para bajarlos, que el mando no maneja: se bajan ya, sin ventana`));
    ceCompsWhy = ceCompsTxt(0, Math.round(require('./lib/capinstall').compBytes(cePath) / 1048576));
    capAuto = { busy: true, comps: true, stage: 'download', pct: 0 };
    ceCompsP = require('./lib/capinstall').componentesPoner(cePath, ce.dataDir, p => { ceCompsWhy = ceCompsTxt(p.pct, p.mb); Object.assign(capAuto || {}, p); send('capInstall', { stage: 'download', comps: true, ...p }); }).then(r => {
      logErr(new Error(`[consola] componentes de Playnido Capture ${r.ok ? 'puestos' : 'NO puestos'} (código ${r.code}, ${Math.round(r.ms / 1000)} s)${r.log ? ': ' + r.log : ''}${r.ok ? '' : '; siguen faltando: ' + r.quedan.map(c => c.titulo).join(', ')}`));
      if (r.ok) ceCompsWhy = ''; else { ceCompsMal = Date.now(); ceCompsWhy = 'a Playnido Capture le falta una parte (XeSS y FSR) y no se ha podido bajar: ' + (r.porque || 'hace falta internet una vez'); }
      capAuto = r.ok ? null : { busy: false, comps: true, error: r.porque || 'sin conexión' };
      send('capInstall', r.ok ? { stage: 'done', comps: true } : { stage: 'auto-error', comps: true, error: capAuto.error });
      return r.ok;
    }, err => { logErr(err); ceCompsMal = Date.now(); capAuto = null; return false; }).finally(() => { ceCompsP = null; });
  }
  let tw = null;
  return Promise.race([ceCompsP, new Promise(r => { tw = setTimeout(() => r(false), wait); })]).finally(() => clearTimeout(tw));
}
function ceEnsureIni(wait = 60000) {
  if (!cePath) return Promise.resolve(true);
  const mal = ceGpuMal();
  if (ce.hasIni() && !mal) return Promise.resolve(true);
  if (!ceIniBusy) {
    if (mal) { ceReplan = true; logErr(new Error(`[consola] sus ajustes son de otra gráfica (${mal}; en este PC: ${[...ceGpuHay].join(', ')}): se rehacen con su plan automático`)); }
    capPatch();
    let exe = cePath; const args = ['--dry-run', '--datos=' + ce.dataDir, ...(mal ? ['--asistente-auto'] : [])];
    const once = n => new Promise(r => {
      const t0 = Date.now();
      let p; try { p = spawn(exe, args, { cwd: path.dirname(exe), env: { ...process.env, CE_SIN_MARCA: '1' }, windowsHide: true, stdio: 'ignore' }); } catch (err) { logErr(err); return r({ ok: false, code: err.code || 'error', ms: 0 }); }
      ceIniProc = p;
      let fin = false, wins = '';
      const done = c => {
        if (fin) return; fin = true; clearTimeout(t); if (ceIniProc === p) ceIniProc = null;
        const ok = ce.hasIni(), why = ok ? '' : ceCodeWhy(c);
        logErr(new Error(`[consola] ${mal ? 'ajustes de otra gráfica' : 'primera vez en este PC'} (intento ${n}): ajustes automáticos ${ok ? (mal ? 'rehechos' : 'creados') : 'NO creados'} (código ${c}${why ? ': ' + why : ''}, ${Date.now() - t0} ms; gráfica ${ce.gpuVendor() || '?'})${wins}`));
        r({ ok, code: c, ms: Date.now() - t0 });
      };
      // (12-12-2026: antes de cortarla, lo que tenía a la vista -un aviso sin contestar la deja esperando para siempre-, para error.log)
      const t = setTimeout(async () => { wins = await ceWinsOf(exe); try { p.kill(); } catch {} done('tiempo'); }, 180000);
      p.on('exit', (c, sig) => done(c != null ? c : sig || 'cortada')); p.on('error', err => done(err.code || 'error'));
    });
    const t0 = Date.now();
    ceIniCut = false;
    ceIniBusy = (async () => {
      let a = await once(1);
      // (12-12-2026: el exe ya no está: se repone -capRevisa- antes de volver a probar)
      if (a.code === 'ENOENT') { if (!(await capRevisa())) { ceIniWhy = capPorque(); return false; } exe = cePath; }
      if (!a.ok && a.code !== 'tiempo' && !ceIniCut) { await sleep(800); capPatch(); a = await once(2); }
      if (a.ok || ce.hasIni()) { ceIniWhy = ''; return true; }
      if (ceIniCut) return false;
      ceIniWhy = ['EPERM', 'EACCES', 'UNKNOWN', 3221225506].includes(a.code) ? 'Windows o el antivirus no dejan abrir Playnido Capture' : a.code === 3221225781 ? 'A este Windows le falta .NET Framework 4.8, que Playnido Capture necesita · Se pone desde Windows Update' : `${CE_INI_MAL} · código ${a.code}`;
      let est = '', dg = '', l = { lines: [], reason: null };
      try { est = require('./lib/capinstall').estado(exe); } catch {}
      try { dg = ce.iniDiag(t0); } catch {}
      try { l = ce.logSince(t0, 30); if (!l.lines.length) l = ce.logSince(t0, 30, ce.pcDir); } catch {}
      logErr(new Error(`[consola] sin ajustes automáticos (${ceCodeWhy(a.code) || 'código ' + a.code}; ${exe}: ${est}; ${dg})${l.reason ? ': ' + l.reason : ''}` +
        (l.lines.length ? '\n  ' + l.lines.slice(-25).join('\n  ') : '\n  (la consola no ha escrito nada en su registro)')));
      if (a.code === 'ENOENT') { await capRevisa(); ceIniWhy = capPorque(); }
      return false;
    })().finally(() => { ceIniBusy = null; });
  }
  const busy = ceIniBusy;
  let tw = null;
  return Promise.race([busy, new Promise(r => { tw = setTimeout(() => r('espera'), wait); })]).then(v => {
    clearTimeout(tw);
    if (v !== 'espera') return v;
    logErr(new Error(`[consola] sus ajustes automáticos tardan más de ${Math.round(wait / 1000)} s en crearse: se sigue esperando en segundo plano (hasta 3 min) y estarán la próxima vez`));
    if (!ce.hasIni()) ceIniWhy = 'Playnido Capture aún se está preparando en este PC: vuelve a probar en un par de minutos';
    return ce.hasIni();
  });
}
// (lo mismo: si se cierra nada más abrirse, se apunta en error.log lo último de su registro y se dice por qué, en vez de volver sin más)
let ceOpenAt = 0, ceOpenMode = null;
function ceOpened(mode) {
  ceOpenAt = Date.now(); ceOpenMode = mode; padSend('cemode ' + mode);
  if (mode !== 'web') qcWarm();
}   // (pad.exe: con el Remote Play de la PS5, mantener el botón central es el botón PS)
// (11-12-2026, el usuario: «En mi otro PC (AMD) sigue sin funcionar Remote, ni YouTube mejorado, ni nada que use la app de la capturadora»)
// - pasados los 90 s, también si se ha cerrado ella misma con un aviso («FATAL:» en su registro): el motor que no arrancaba con la
//   gráfica tardaba ~3 min en decirlo (ahora, abierta desde Playnido, ~20 s) y el aviso era un cuadro que el mando no cerraba
// - con lo último del registro del motor de imagen (engine.log) en error.log: sin ese PC delante, es lo que dice por qué
// - con la imagen mejorada de una app (YouTube…) no se decía nada (la app seguía sin la mejora); ahora el menú rápido con el porqué
//   y «Reintentar», como cuando no se puede poner (webVfgStart)
function ceEarlyClose() {
  const since = ceOpenAt, mode = ceOpenMode; ceOpenAt = 0;
  if (!since) return;
  const late = Date.now() - since > 90000;
  let r = { lines: [], reason: null, fatal: false }; try { r = ce.logSince(since, 30); } catch {}
  if (late && !r.fatal) return;
  const shown = r.lines.some(l => /El motor ya muestra imagen|Motor propio en marcha|HOME a la vista|Sin telon \(al motor\)|Salir pedido por el usuario/.test(l));
  if (shown && !r.reason) return;
  let eng = []; try { eng = ce.engineLog(since, 25); } catch {}
  logErr(new Error(`[consola] se ha cerrado ${late ? 'sola' : 'al abrirse'} (${mode}, ${Math.round((Date.now() - since) / 1000)} s, gráfica ${ce.gpuVendor() || '?'}, ajustes ${ce.hasIni() ? 'sí' : 'NO'})${r.reason ? ': ' + r.reason : ''}\n  ` + r.lines.slice(-25).join('\n  ') +
    (eng.length ? '\n  motor de imagen (engine.log):\n  ' + eng.join('\n  ') : '')));
  if (mode !== 'web') send('ceFail', { mode, reason: r.reason });
  else if (!shown || r.fatal) {
    vfgLastErr = r.reason || 'Playnido Capture se ha cerrado al abrirse (los detalles, en error.log)';
    setTimeout(() => qcShow('webvfg').catch(logErr), 900);
  }
}
let ceOpening = null, preStopping = null;
const preWanted = () => !!cePath && uiMode() === 'consola' && readJ('config.json', {}).capture === true && !dormant && !ceMode && !ceOpening && !preStopping;
function preLater(ms) { clearTimeout(preT); preT = setTimeout(() => preStart().catch(err => logErr(err)), ms); }
// (una precarga de antes -Playnido cerrado mal-: la suya, no «la consola abierta». CE deja su pid en precarga.pid mientras espera)
async function preAdopt() {
  try {
    const pid = parseInt(fs.readFileSync(path.join(process.env.LOCALAPPDATA || '', 'ConsoleEnhancer', 'settings', 'precarga.pid'), 'utf8'), 10);
    if (!pid || pre) return;
    const out = await new Promise(r => execFile('tasklist', ['/FI', 'PID eq ' + pid, '/FI', 'IMAGENAME eq ConsoleEnhancer.exe', '/NH', '/FO', 'CSV'], { windowsHide: true }, (e, o) => r(String(o || ''))));
    if (!pre && new RegExp('"ConsoleEnhancer\.exe","' + pid + '"', 'i').test(out)) pre = { pid, shown: false, at: Date.now() };
  } catch {}
}
const preAdopted = preAdopt();
async function preStart() {
  clearTimeout(preT);
  await preAdopted;
  if (pre && !pre.shown && !pidAlive(pre.pid)) pre = null;
  if (pre || !preWanted() || await ceRunning()) return;
  if (!(await capRevisa())) return;   // (12-12-2026: el programa ha desaparecido: se repone o se dice por qué)
  await ceEnsureIni();
  if (ceIniBusy) { preLater(30000); return; }   // (12-12-2026: sus ajustes aún se están creando en segundo plano: la precarga, después)
  if (!(await ceComps(0))) { preLater(ceCompsP ? 60000 : 5 * 60e3); return; }   // (12-12-2026: sin sus componentes, escondida esperaría su ventana)
  // La carga puede durar varios segundos. Si ya se pidió jugar, no lanzar
  // otra instancia en segundo plano ni cambiar la fuente de Remote Play.
  if (pre || !preWanted()) return;
  try { ce.setRemote('no'); } catch {}
  const p = launchDetached(cePath, ['--precarga'], path.dirname(cePath), { CE_SIN_MARCA: '1', CE_MENU_PLAYNIDO: '1' }, true);   // (CE_MENU_PLAYNIDO: sus ajustes, en el menú rápido -qcCap-; el suyo no sale)
  if (!p || !p.pid) return;
  const me = { pid: p.pid, shown: false, at: Date.now() };
  pre = me;
  p.on('exit', () => {
    if (pre !== me) return;
    pre = null;
    if (!me.shown && Date.now() - me.at > 60000) preLater(30000);   // (cerrada sola tras un rato: otra; al arrancar, no en bucle)
  });
}
function preStop() {
  if (!preStopping) preStopping = stopPreload().finally(() => { preStopping = null; });
  return preStopping;
}
async function stopPreload() {
  clearTimeout(preT);
  const p = pre;
  if (!p || p.shown) return;
  pre = null;
  await ceRun(['--salir']);
  for (let i = 0; i < 24 && pidAlive(p.pid); i++) await sleep(250);
  if (pidAlive(p.pid)) try { process.kill(p.pid); } catch {}
}
let ceWatch = null, ceMode = null;   // ceMode: con qué se abrió la consola (cap = capturadora, ps5 / xbox = Remote Play)
// (cada apertura, un número: el aviso de cierre de una consola anterior -su proceso o su vigilancia- no cierra la nueva; ceProc: su proceso)
let ceGen = 0, ceProc = null;
// ¿La consola se está cerrando? (en su registro, de los últimos 2 minutos: un «Salir pedido» o --salir después de su último arranque)
function ceClosing() {
  let l = []; try { l = ce.logSince(Date.now() - 120e3, 4000).lines; } catch { return false; }
  let start = -1; l.forEach((x, i) => { if (/===== Inicio ConsoleEnhancer/.test(x)) start = i; });
  return l.slice(start + 1).some(x => /^Salir pedido por el usuario|^--salir: la app se cierra|===== Fin ConsoleEnhancer/.test(x));
}
// Al cerrarse la consola: Remote Play vuelve a «no» (si la consola se abre sola, p. ej. al encender la PS5, es la capturadora)
let webClosedAt = 0;
function ceClosed(gen) {
  if (gen !== undefined && gen !== ceGen) return;   // (aviso de una consola anterior: la de ahora es otra)
  ceGen++; // Descarta avisos tardíos del mismo proceso, incluido su evento de salida.
  ceProc = null;
  // (se avisa dos veces -el proceso que sale y la vigilancia-: tras quitar la mejora de una app, la segunda no trae Playnido encima de la app)
  if (!ceMode && Date.now() - webClosedAt < 5000) return;
  try { ceEarlyClose(); } catch (err) { logErr(err); }
  unlockGame();
  if (ceMode && ceMode !== 'cap') { try { ce.setRemote('no'); } catch (err) { logErr(err); } }
  const wv = ceMode === 'web' && webVfg ? webVfg : null, web = wv ? wv.hwnd : null;
  if (webVfg) { clearInterval(webVfg.t); webVfg = null; padSend('webtop 0'); }
  vfgUncover();
  ceMode = null; padSend('cemode');
  qcReleaseLater();
  if (pre && pre.shown) pre = null;
  clearInterval(ceWatch); ceWatch = null; send('ceRunning', false);
  // (la mejora de una app de navegador: al quitarla, la app delante, no Playnido; si la app ya no está, Playnido)
  // (YouTube dentro de Playnido: su página vuelve de la ventana aparte a la de Playnido, que no se ha movido; el vídeo sigue)
  if (wv && wv.inside) { webClosedAt = Date.now(); browser.vfgAttach(); bringBack(); padSend('front'); preLater(8000); return; }
  if (web && vfgQuiet) { vfgQuiet = false; webClosedAt = Date.now(); preLater(8000); return; }   // (quitada por un juego: el juego sigue delante)
  if (web) {
    webClosedAt = Date.now();
    ww.list().then(l => { if (l.some(w => String(w.hwnd) === web)) { padSend('fronth ' + web); ww.front(web); } else { bringBack(); padSend('front'); } }).catch(() => { bringBack(); padSend('front'); });
    preLater(8000);
    return;
  }
  bringBack();
  // (y con el foco de verdad: si no, el mando no hacía nada al volver hasta pulsar con el ratón; Windows no deja a Playnido solo)
  padSend('front');
  // ¿Se cerró porque se apagó la consola? ConsoleEnhancer lo deja dicho (playnido-apagada.txt) con lo elegido para entonces: Playnido
  // hace su reposo (pantalla apagada; cualquier botón vuelve a Playnido), suspende o apaga el PC. Antes la consola ponía su propia
  // espera, una cubierta negra encima de Playnido: pantalla en negro, el mando sin hacer nada y un botón volvía a abrir la consola
  try {
    const f = path.join(process.env.LOCALAPPDATA || '', 'ConsoleEnhancer', 'settings', 'playnido-apagada.txt');
    if (fs.existsSync(f)) {
      const [modo, ticks] = fs.readFileSync(f, 'utf8').trim().split(/\s+/); fs.unlinkSync(f);
      const at = Number((BigInt(ticks || '0') - 621355968000000000n) / 10000n);
      if (Date.now() - at < 60e3) {
        if (modo === 'apagar') setTimeout(() => execFile(POWER.apagar[0], POWER.apagar[1], { windowsHide: true }, () => {}), 3000);
        else if (modo === 'suspender') setTimeout(() => send('ceOff', 'suspender'), 1500);
        // (el usuario: "he apagado la consola y se ha puesto en modo reposo, arréglalo": al apagar la consola se vuelve a Playnido,
        // sin el reposo; solo apagar o suspender el PC si se eligió eso a propósito)
      }
    }
  } catch (err) { logErr(err); }
  preLater(8000);   // (la siguiente, ya precargada)
}
function watchCe() {
  // Espera a que ConsoleEnhancer aparezca y, cuando se cierra, vuelve a Playnido.
  clearInterval(ceWatch);
  let seen = false, misses = 0, checking = false; const gen = ceGen;
  const t = ceWatch = setInterval(async () => {
    if (checking) return;
    checking = true;
    let on;
    try { on = await qcCeRunning(); } finally { checking = false; }
    if (ceWatch !== t || gen !== ceGen) return;
    if (!on) {
      if (++misses >= (seen ? 3 : 15)) ceClosed(gen);
      return;
    }
    misses = 0;
    if (!seen) send('ceRunning', true);
    if (on && !seen) { seen = true; if (ceMode !== 'web') dormantOn('consola'); }   // (con una app de navegador, Playnido no se duerme: vigila la app)
    // (13-12-2026) lo que abría el menú de la consola -Ctrl+O, «no se llega a los fps»…- abre el menú rápido, en su tarjeta (lib/ce.js pide)
    const request = on && ce.pide();
    if (request && ceMode !== 'web') {
      const notice = request === true ? null : request;
      if (qcOpen) { if (notice) qcSend('qc:capNotice', notice); }
      else qcShow('ce', notice).catch(logErr);
    }
  }, 1000);
}
ipcMain.handle('ceInfo', async () => (capRevisa().catch(() => {}), { path: cePath && fs.existsSync(cePath) ? cePath : null, ...ce.info(), cap: cePath ? (() => { try { return ce.capture(); } catch { return null; } })() : null, running: await ceRunning(), mode: ceMode,
  tam: require('./lib/capinstall').TAM, capAuto: capAuto && (!cePath || capAuto.comps) ? capAuto : null, gpu: ce.gpuVendor() || null, nvidia: ce.isNvidia() }));
// Remote Play: estado (¿PS5 emparejada?), buscar la PS5 en la red y emparejar (el ID de cuenta sale de tu cuenta de PlayStation)
ipcMain.handle('rpInfo', async () => { if (!cePath) return null; try { return await ce.remoteInfo(cePath); } catch (err) { logErr(err); return null; } });
ipcMain.handle('rpFind', async () => { try { return await ce.discoverPs5(); } catch { return []; } });
ipcMain.handle('rpBitrate', (e, rate) => { try { return ce.setVideoRate(rate); } catch (err) { logErr(err); return null; } });
ipcMain.handle('rpSetHost', (e, host) => { try { return ce.setHost(String(host || '').trim()); } catch (err) { logErr(err); return false; } });
ipcMain.handle('rpPair', async (e, host, pin) => {
  if (!(await capRevisa())) return { error: capPorque() };
  if (await ceRunning()) return { error: 'Cierra la consola para emparejar' };
  let id = null; if (!consoles.has('psn')) id = undefined; else { try { id = await consoles.psnAccountId(); } catch (err) { logErr(err); } if (!id) { await sleep(1500); try { id = await consoles.psnAccountId(); } catch (err) { logErr(err); } } }
  try { return await ce.remotePair(cePath, String(host || '').trim(), String(pin || '').replace(/\D/g, ''), id); } catch (err) { logErr(err); return { error: err.message }; }
});
ipcMain.handle('ceCapSet', async (e, kind, v) => {
  if (await ceRunning()) return { error: 'Cierra la consola para cambiar esto' };
  try { const r = { cap: ce.captureSet(kind, v) }; preRenew(); return r; } catch (err) { return { error: err.message }; }
});
// Programas que suelen quedarse con la capturadora (los de ConsoleEnhancer -SonidoDoble.cs- y alguno más). Una capturadora es de un
// programa a la vez: con uno de estos abiertos con ella, la consola no la abría y se quedaba ~2 min y medio cargando antes de decirlo.
// (Streaming Center no: ConsoleEnhancer lo abre él mismo para el sonido de algunas AVerMedia)
const CAP_HOLDERS = {
  'obs64.exe': 'OBS Studio', 'obs32.exe': 'OBS Studio', 'streamlabs obs.exe': 'Streamlabs', 'streamlabs desktop.exe': 'Streamlabs',
  'xsplit.core.exe': 'XSplit', 'xsplit.broadcaster.exe': 'XSplit', 'recentral.exe': 'RECentral', 'recentral4.exe': 'RECentral',
  '4kcapture.exe': '4K Capture Utility', '4kcaptureutility.exe': '4K Capture Utility', 'elgato studio.exe': 'Elgato Studio', 'elgatostudio.exe': 'Elgato Studio',
  'gamecapture.exe': 'Elgato Game Capture', 'elgato game capture hd.exe': 'Elgato Game Capture', 'gaminghub.exe': 'AVerMedia Gaming Hub',
  'windowscamera.exe': 'la Cámara de Windows', 'vmix64.exe': 'vMix', 'vmix.exe': 'vMix', 'amarectv.exe': 'AmaRecTV', 'genki arcade.exe': 'Genki Arcade',
  'meld studio.exe': 'Meld Studio', 'prismlivestudio.exe': 'PRISM Live Studio', 'twitch studio.exe': 'Twitch Studio',
};
const capHolders = () => new Promise(r => execFile('tasklist', ['/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 8000 }, (err, out) => {
  const list = [];
  for (const l of String(out || '').split(/\r?\n/)) {
    const m = l.match(/^"([^"]+)","(\d+)"/); const name = m && CAP_HOLDERS[m[1].toLowerCase()];
    if (name) list.push({ exe: m[1], name, pid: +m[2] });
  }
  r(list);
}));
ipcMain.handle('capHolders', async () => (cePath ? capHolders() : []));
// Cerrarlos como al pulsar la X (nunca a la fuerza: OBS puede estar emitiendo y pregunta); la Cámara de Windows, que no se cierra así y no
// tiene nada que guardar, a la fuerza. Se espera como mucho 5 s, mirando sus PID (al momento; tasklist tarda medio segundo cada vez).
// Si se han cerrado, la precarga fuera: pudo abrirse con la capturadora ocupada
ipcMain.handle('capHoldersClose', async () => {
  const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
  const kill = (pid, force) => new Promise(r => execFile('taskkill', force ? ['/F', '/PID', String(pid)] : ['/PID', String(pid)], { windowsHide: true, timeout: 8000 }, () => r()));
  let left = await capHolders();
  await Promise.all(left.map(h => kill(h.pid, h.exe.toLowerCase() === 'windowscamera.exe')));
  for (const t0 = Date.now(); Date.now() - t0 < 5000 && left.some(h => alive(h.pid));) await new Promise(r => setTimeout(r, 250));
  left = left.filter(h => alive(h.pid));
  if (!left.length) { try { await preStop(); } catch (err) { logErr(err); } }
  else logErr(new Error('[capturadora] no se han cerrado: ' + left.map(h => h.exe).join(', ')));
  return { left: [...new Set(left.map(h => h.name))] };
});
ipcMain.handle('ceLaunch', (e, mode, title, kicker) => {
  const source = mode === 'ps5' || mode === 'xbox' ? mode : 'cap';
  if (ceOpening) return ceOpening.source === source ? ceOpening.promise : { busy: ceOpening.source };
  const promise = openConsole(source, title, kicker).finally(() => { ceOpening = null; });
  ceOpening = { source, promise };
  return promise;
});
async function openConsole(mode, title, kicker) {
  if (!(await capRevisa())) return { error: capPorque() };
  if (preStopping) await preStopping;
  const on = await qcCeRunning();
  // (abierta con otra fuente: hay que cerrarla antes; con la misma, se vuelve a ella)
  if (on && ceMode && ceMode !== mode) return { busy: ceMode };
  // (el usuario: «al cerrar el remote me ha pasado que se ha vuelto a abrir solo») con la consola ya cerrándose -su «Cerrar la app» o
  // --salir pedidos- no se abre otra: se espera a que acabe y se queda cerrada. Antes, pedirla en ese segundo y medio («volver a ella»
  // lanza el programa otra vez para que la de antes se ponga delante) arrancaba una consola nueva en cuanto la de antes soltaba su candado,
  // con el Remote Play aún apuntado en sus ajustes: el 10-12, 0,3 s después de cerrarla
  if (on && ceClosing()) {
    logErr(new Error(`[consola] pedida otra vez mientras se cerraba (${mode}): no se vuelve a abrir`));
    for (let i = 0; i < 32 && await ceRunning(); i++) await sleep(250);
    if (!(await ceRunning())) return { closing: true };
  }
  // (lo mismo cuando la de antes YA ha salido pero su cierre aún no se ha procesado: su proceso avisa 0,3 s + tasklist después y la
  // vigilancia, hasta 1 s después. Antes se abría otra y ese aviso viejo la daba por cerrada: Remote Play a «no» -se abría con la
  // capturadora-, sin vigilancia, Playnido delante y «se ha cerrado al abrirse»; el 10-12 a las 13:31)
  if (!on && ceMode && ceProc && (ceProc.exitCode !== null || ceProc.signalCode !== null)) { ceClosed(); return { closing: true }; }
  const T = String(tx(title || 'Abriendo la consola…')).slice(0, 80), K = String(tx(kicker || '')).slice(0, 60);
  // La capturadora ya precargada: se enseña (~1,5 s hasta la imagen)
  if (!on && mode === 'cap' && pre && !pre.shown && pidAlive(pre.pid)) {
    const me = pre;
    me.shown = true;   // (desde ya cuenta como abierta: watchCe la ve)
    padSend('cemode cap');   // (12-12-2026: pad.exe le quita el foco a la precarga escondida; desde aquí ya es la consola)
    const rc = await ceRun(['--mostrar'], { CE_SIN_MARCA: '1', CE_TITULO: T, CE_KICKER: K });
    if (rc === 0 && pre === me && pidAlive(me.pid)) { ceGen++; ceProc = null; ceMode = 'cap'; ceOpened('cap'); watchCe(); return true; }
    me.shown = false; padSend('cemode');
  }
  // Sin precarga, o con Remote Play: la precarga fuera antes (si no, la que se abre la enseñaría a ella, con la capturadora)
  // (12-12-2026: si su prueba aún sigue creando los ajustes -PC lento, ceEnsureIni-, se corta: la consola abierta desde Playnido los crea ella
  // con el mismo plan automático, y las dos a la vez escribirían el mismo archivo)
  // (12-12-2026: sin sus componentes se quedaba en su ventana de bajarlos, detrás de la pantalla de carga: ceComps)
  if (!on && !(await ceComps()) && (ceCompsP || uiMode() === 'consola')) return { error: ceCompsWhy };
  if (!on) { await preStop(); capPatch(); await ceEnsureIni(); ceIniStop(); nrOffOnce(); }   // (tras crear los ajustes: también la primera vez)
  if (!on) {
    // (sin poder apuntar Remote Play en sus ajustes se abriría como capturadora y se cerraría: mejor decirlo)
    try { ce.setRemote(mode === 'cap' ? 'no' : mode); }
    catch (err) { logErr(err); if (mode !== 'cap') return { error: 'No se han podido preparar los ajustes de la consola en este PC. Vuelve a probar; si sigue, reinstala Playnido Capture en Ajustes › Capturadora.' }; }
    ceGen++; ceMode = mode; ceOpened(mode);
  }
  // Se abre sin su nombre ni logotipo (CE_SIN_MARCA): la consola es parte del launcher. Su pantalla de carga es la de Playnido
  // (CE_TITULO / CE_KICKER: lo mismo que Playnido enseña al pulsar, para que no se note el paso de uno a otro).
  // Playnido no se minimiza: se queda abierto detrás y vuelve al frente en cuanto se cierra la consola.
  const p = launchDetached(cePath, [], path.dirname(cePath), { CE_SIN_MARCA: '1', CE_MENU_PLAYNIDO: '1', CE_TITULO: T, CE_KICKER: K });
  if (!on) {
    ceProc = p;
    const gen = ceGen;
    if (!p?.pid) { ceClosed(gen); return { error: 'No se ha podido iniciar Playnido Capture.' }; }
    p.once('exit', () => setTimeout(async () => { if (gen === ceGen && !(await ceRunning())) ceClosed(gen); }, 300));
  }
  watchCe();
  return true;
}
// ---------- VFG y escalado para las apps de navegador (Netflix, YouTube, DAZN…) ----------
// (el usuario: "pero se puede aplicar vfg frame gen y upscaling a netflix y todo eso") la consola coge la imagen de la ventana de la
// app (el modo de Remote Play de ConsoleEnhancer: remoteplay=web, remoteplay_ventana=hwnd:<n>) y le pone su generación de fotogramas y
// su escalado, encima de ella; el mando y el sonido siguen yendo al navegador. (revisión legal del 10-12, lib/apps.js DRM_PROTEGIDO:
// Netflix, DAZN… -las de DRM- ya no se capturan ni se les quita el descifrado por hardware; su imagen la mejora la gráfica, si tiene
// RTX Video activado. Esto queda para YouTube, Chrome y los accesos directos a webs sin DRM.) Al cerrarse la
// app se cierra la consola; al cerrar la consola (su menú, o «Quitar la mejora» del menú rápido) la app sigue, tal cual.
let webVfg = null;   // { hwnd, t }
// (el usuario: "haz que haya que activarlo o desactivarlo") solo si se activa (Ajustes › Apps o la tarjeta «Imagen» del menú rápido)
const webVfgWanted = () => !!cePath && readJ('config.json', {}).webVfg === true;
// (12-12-2026, el usuario: «si es posible añade lo de mejorar imagen a Chrome») la imagen mejorada de cada app: YouTube, el ajuste general
// (webVfg); Chrome (vfgChrome) y los accesos directos (vfg en cada uno), el suyo. Se cambia en su ficha (pestaña Apps) o en la tarjeta
// «Imagen» del menú rápido. Qué apps pueden y por qué las de DRM no: lib/apps.js conMejora
function vfgPref(id, on) {
  const c = readJ('config.json', {});
  if (id === 'chrome') c.vfgChrome = !!on;
  else if (String(id).startsWith('sc:')) { const s = lista(c.shortcuts).find(x => 'sc:' + x.id === id); if (!s) return false; s.vfg = !!on; }
  else { c.webVfg = !!on; writeJ('config.json', c); send('prefsChanged', { webVfg: !!on }); return true; }
  writeJ('config.json', c); send('appsChanged'); return true;
}
ipcMain.handle('appVfg', (e, id, on) => {
  id = String(id || '');
  if (on && !cePath) return { error: 'Hace falta Playnido Capture: instálala en la pestaña Consola' };
  if (!apps.vfgOk(id)) return { error: 'En esta web no se puede: lleva protección de vídeo' };
  return vfgPref(id, !!on) ? { ok: true } : { error: 'No se ha podido guardar' };
});
// Chrome entero con la imagen mejorada: si se entra en una web con protección de vídeo (Netflix…), se quita y se dice. Se mira al cambiar
// el título de la ventana (la página)
async function vfgPageDrm(hwnd) { const u = (await pageUrl(hwnd).catch(() => '') || '').trim(); return !!u && !/\s/.test(u) && /\./.test(u) && apps.drmUrl(u); }
const VFG_DRM = 'esta página lleva protección de vídeo (se ve como la da su web)';
// (el usuario: "al aplicarlo se abre la ventana en pequeño y se pone a cargar, evita que se vea el proceso") mientras se abre la app y
// arranca la consola, Playnido se queda encima de todo con su pantalla de carga (la misma que la de la consola, con el nombre de la
// app); se quita cuando la imagen de la consola ya tapa la pantalla (o, si algo falla, a los 30 s)
let vfgCov = null;   // { t, until }
// hold: solo la quita vfgUncover(true) (al quitar la mejora: la consola cerrándose no la quita antes de que la app esté como estaba)
function vfgCover(name, hold, kicker) {
  if (!win || win.isDestroyed()) return;
  if (!vfgCov) {
    try { if (!win.isVisible() || win.isMinimized()) win.showInactive(); win.setAlwaysOnTop(true, 'screen-saver'); win.moveTop(); } catch (err) { logErr(err); }
    send('appCover', { name: name || '', kicker: kicker || '' });
  }
  clearTimeout(vfgCov && vfgCov.t);
  vfgCov = { t: setTimeout(() => vfgUncover(true), hold ? 12000 : 30000), hold: !!hold };
}
function vfgUncover(force) {
  if (!vfgCov || (vfgCov.hold && !force)) return;
  clearTimeout(vfgCov.t); vfgCov = null;
  // (13-12-2026, el usuario: «doy a abrir key4games pero se sigue viendo el launcher hasta que muevo el mando, es como que está abierta pero
  // es transparente») quitar el «siempre encima» -HWND_NOTOPMOST- deja la ventana encima de TODAS las normales, también de la app que ya se
  // había puesto delante mientras tanto: la app tenía el foco (el mando ya iba a ella) pero se veía Playnido hasta que algo la volvía a subir.
  // Si la de delante no es Playnido, se vuelve a subir encima (comprobado: pruebas/ventanas/zorden.ps1)
  let raise = false;
  try { if (win && !win.isDestroyed()) { win.setAlwaysOnTop(false); raise = !win.isFocused(); } } catch {}
  if (raise) ww.fg().then(w => { if (w && w.hwnd && w.hwnd !== selfHwnd() && !/\\(Playnido|electron)\.exe$/i.test(w.path || '')) return ww.front(w.hwnd); }).catch(() => {});
  send('appCover', null);
}
// ¿La consola ya tapa la pantalla? (su imagen o su pantalla de carga: una ventana suya del tamaño de la pantalla)
async function vfgWaitCe(me) {
  const sc = screen.getPrimaryDisplay().bounds;
  for (let t0 = Date.now(); Date.now() - t0 < 30000; await sleep(250)) {
    if (webVfg !== me || !vfgCov) return;
    let l = []; try { l = await ww.list(); } catch {}
    if (l.some(w => /\\ConsoleEnhancer(Engine)?\.exe$/i.test(w.path || '') && !w.min && w.w >= sc.width * 0.9 && w.h >= sc.height * 0.9)) {
      await sleep(700);   // (pad.exe ya la ha puesto encima de la app)
      break;
    }
  }
  vfgUncover();
}
// La ventana de Playnido (YouTube va dentro: con la mejora, la consola captura esta misma ventana)
const selfHwnd = () => { try { return String(win.getNativeWindowHandle().readBigUInt64LE(0)); } catch { return ''; } };
// La consola se cierra como con «Salir» de su bandeja (--salir): deja como estaban el plan de energía y los perfiles de NVIDIA. Con
// taskkill no se cerraba con una app (en ese modo no tiene ventana que cerrar) y a los 8 s se mataba a la fuerza, sin devolver nada
async function ceQuit() {
  if (!cePath) return;
  ceOpenAt = 0;   // (cerrada a propósito: no es «se ha cerrado al abrirse»)
  await ceRun(['--salir']);
  for (let i = 0; i < 32 && await ceRunning(); i++) await sleep(250);
  if (await ceRunning()) for (const im of ['ConsoleEnhancer.exe', 'ConsoleEnhancerEngine.exe']) execFile('taskkill', ['/IM', im, '/F'], { windowsHide: true }, () => {});
}
// (el usuario: «si tenemos un juego abierto y abrimos algo con la imagen mejorada, que avise de que puede empeorar el rendimiento del PC y
// si queremos desactivarlo mientras jugamos; y al revés») la respuesta vale mientras haya un juego abierto; al cerrarlo, la mejora vuelve
// a la app si sigue abierta
let vfgGamePause = false, vfgResume = null, vfgLastErr = '', vfgQuiet = false;
const gameNow = () => { const k = tracker ? [...tracker.running][0] : null; if (!k) return null; const g = (games || []).find(x => x.key === k); return (g && g.title) || 'un juego'; };
async function vfgAskGame(appName) {
  const g = gameNow(); if (!g) return 'keep';
  vfgUncover();
  const r = await qcAsk({ title: 'Imagen mejorada y juego a la vez', text: `Estás jugando a <b>${escHtml(g)}</b>. La imagen mejorada${appName ? ' de <b>' + escHtml(appName) + '</b>' : ''} usa la gráfica y puede empeorar el rendimiento del PC. ¿La desactivo mientras juegas?`,
    opts: [['pause', 'Sí, desactivarla mientras juego', 'x'], ['keep', 'No, dejarla puesta', 'sparkles']] });
  return r || 'keep';
}
async function webVfgStart(hwnd, name) {
  hwnd = String(hwnd || '');
  const fail = why => { vfgLastErr = why; logErr(new Error('[imagen mejorada] no se ha puesto (' + (name || hwnd) + '): ' + why)); vfgUncover(); return false; };
  if (!(await capRevisa())) return fail(capPorque());
  if (!hwnd) return fail('sin ventana');
  if (vfgGamePause && gameNow()) { vfgResume = { hwnd, name }; return fail('desactivada mientras juegas'); }
  if (await ceRunning()) {
    // (otra app ya con la mejora: se le quita y pasa a esta. Antes se negaba -el usuario: «he abierto Chrome y pone mejorando la imagen
    // y luego en el menú rápido pone que está desactivada»-. Con la capturadora o Remote Play abiertos, no: es la consola)
    // (YouTube dentro de Playnido: quien lo pide da la ventana de Playnido, pero la consola ya captura la ventana aparte de YouTube -webVfg.hwnd-;
    // antes no coincidían y la consola se cerraba y se volvía a abrir sin falta, con la ventana de YouTube a la vista mientras tanto)
    const same = webVfg && (webVfg.hwnd === hwnd || (webVfg.inside && hwnd === selfHwnd() && browser.vfgHwnd() === webVfg.hwnd));
    if (ceMode === 'web' && !same) { await ceQuit(); await sleep(300); if (await ceRunning()) return fail('la consola no se ha cerrado a tiempo'); }
    else if (ceMode === 'web') return true;
    else return fail('la consola está abierta con ' + (ceMode || 'otra cosa'));
  }
  if (!vfgGamePause && gameNow()) { if (await vfgAskGame(name) === 'pause') { vfgGamePause = true; vfgResume = { hwnd, name }; return fail('desactivada mientras juegas'); } }
  vfgLastErr = '';
  // (12-12-2026: sin sus componentes -fsr\, xess\- la consola se quedaba en su ventana de bajarlos, detrás de la pantalla de carga: ceComps)
  if (!(await ceComps()) && (ceCompsP || uiMode() === 'consola')) return fail(ceCompsWhy);
  // (YouTube dentro de Playnido: su página pasa a una ventana aparte de 1920x1080, la que captura la consola -lib/browser.js vfgDetach-;
  // la de Playnido se queda tapándolo todo con su pantalla de carga hasta que sale la imagen de la consola)
  const inside = hwnd === selfHwnd();
  if (inside && !browser.isTv()) return false;
  const ext = inside ? null : (await apps.browserApp().catch(() => null)), chrome = !!ext && ext.id === 'chrome' && String(ext.hwnd) === hwnd;
  if (chrome && await vfgPageDrm(hwnd)) return fail(VFG_DRM);
  vfgCover(name);
  if (inside) { hwnd = browser.vfgDetach() || ''; if (!hwnd) { vfgUncover(); return false; } browser.vfgFocus(); }
  const undo = () => { if (inside) browser.vfgAttach(); vfgUncover(); };
  await preStop();
  if (!(await ceEnsureIni())) { undo(); return fail(ceIniWhy || CE_INI_MAL); }
  try { ce.setRemote('web', hwnd); } catch (err) { logErr(err); undo(); return fail('no se han podido guardar sus ajustes'); }
  ceGen++; ceMode = 'web'; ceOpened('web');
  if (webVfg) clearInterval(webVfg.t);
  const me = webVfg = { hwnd, t: null, inside };
  const p = launchDetached(cePath, [], path.dirname(cePath), { CE_SIN_MARCA: '1', CE_TITULO: name || ' ', CE_KICKER: '', ...(chrome ? { CE_WEB_ARRIBA: '0' } : {}) });   // (Chrome entero: con sus pestañas; el usuario: "disimula más cómo se mejora la imagen": solo se ve la app abriéndose)
  if (!p) { webVfg = null; ceMode = null; try { ce.setRemote('no'); } catch {} undo(); return fail('no se ha podido abrir Playnido Capture'); }
  ceProc = p; const gen = ceGen;
  p.on('exit', () => setTimeout(async () => { if (!(await ceRunning())) ceClosed(gen); }, 300));
  watchCe();
  // (la imagen de la consola encima de la app aunque la app tenga el foco: si no, la ventana de la app -pequeña, a 1920x1080- se ponía
  // por encima y no se veía la mejora; pad.exe, WebTop)
  padSend('webtop ' + hwnd + (chrome ? ' 0' : ''));
  vfgWaitCe(me).catch(logErr);
  // (la app cerrada: la consola también)
  me.t = setInterval(async () => {
    if (webVfg !== me) { clearInterval(me.t); return; }
    // (YouTube dentro de Playnido: mientras siga abierto en su ventana aparte)
    let alive = true, w0 = null; try { if (me.inside) alive = browser.isTv() && browser.vfgHwnd() === hwnd; else { w0 = (await ww.list()).find(w => String(w.hwnd) === hwnd); alive = !!w0; } } catch {}
    if (alive && chrome && w0 && w0.title !== me.title) {
      const first = me.title === undefined; me.title = w0.title;
      if (!first && await vfgPageDrm(hwnd) && webVfg === me) {
        clearInterval(me.t); vfgLastErr = VFG_DRM; logErr('[imagen mejorada] Chrome: página con protección de vídeo: se quita');
        vfgCover(name, true, 'Volviendo a la app'); await ceQuit().catch(logErr);
        try { padSend('fronth ' + hwnd); await ww.front(hwnd).catch(() => {}); await ww.maximize(hwnd); await sleep(450); } catch (err) { logErr(err); } finally { vfgUncover(true); }
        padSend('fronth ' + hwnd); ww.front(hwnd).catch(() => {}); setTimeout(() => qcShow('webvfg').catch(logErr), 900); return;
      }
    }
    // (YouTube cerrado con la mejora puesta: Playnido delante ya -pad.exe deja la imagen de la consola detrás-, sin esperar a que se cierre)
    // (el usuario: «he cerrado YouTube dándole a la B y se ha quedado una pantalla en negro») tras «Volver a la app» del menú rápido,
    // Playnido se queda detrás en negro preparado para la animación de vuelta; al volver así no se lanzaba y se quedaba en negro: ahora sí
    if (!alive) { clearInterval(me.t); if (me.inside) { padSend('webtop 0'); bringBack(); padSend('front'); } ceQuit().catch(logErr); }
  }, me.inside ? 700 : 2000);
  logErr('[imagen mejorada] puesta en ' + (name || 'la app') + ' (ventana ' + hwnd + ', gráfica ' + (ce.gpuVendor() || '?') + ')');   // (no es un error: solo para saber qué pasó)
  return true;
}
// Un juego que se abre con la mejora puesta en una app: se pregunta si se quita mientras se juega; al cerrar todos los juegos, vuelve
async function vfgOnGames(running, started) {
  if (!running.length) {
    const res = vfgResume; vfgGamePause = false; vfgResume = null;
    const rapp = res ? await apps.browserApp().catch(() => null) : null;
    if (res && (rapp ? apps.wantsVfg(rapp.id) : webVfgWanted()) && !(await ceRunning())) {
      const alive = (await ww.list().catch(() => [])).some(w => String(w.hwnd) === String(res.hwnd));
      if (alive) { logErr(new Error('[imagen mejorada] juego cerrado: vuelve a ' + (res.name || res.hwnd))); webVfgStart(res.hwnd, res.name).catch(logErr); }
    }
    return;
  }
  if (!started || !started.length || vfgGamePause || ceMode !== 'web' || !webVfg || webVfg.inside) return;
  const cur = webVfg, app = await apps.browserApp().catch(() => null);
  if (await vfgAskGame(app ? app.n : '') !== 'pause') return;
  if (webVfg !== cur || ceMode !== 'web') return;
  vfgGamePause = true; vfgResume = { hwnd: cur.hwnd, name: app ? app.n : '' };
  vfgQuiet = true; await ceQuit();
}
// La primera vez que se entra en la pestaña Consola, los archivos del motor de la imagen se leen en segundo plano: así ya están
// en la memoria de Windows y la consola abre antes (sobre todo la primera vez tras encender el PC)
let ceWarmed = false;
ipcMain.handle('ceWarm', () => {
  if (ceWarmed || !cePath) return false; ceWarmed = true;
  const dirs = [path.join(path.dirname(cePath), 'engine'), path.dirname(cePath)];
  const files = [];
  for (const d of dirs) { try { for (const f of fs.readdirSync(d)) if (/\.(dll|exe)$/i.test(f)) files.push(path.join(d, f)); } catch {} }
  (async () => {
    const buf = Buffer.alloc(1 << 20);
    for (const f of files) {
      if (dormant) break;   // (jugando, nada)
      try { const fd = fs.openSync(f, 'r'); try { while (fs.readSync(fd, buf, 0, buf.length, null) > 0) await sleep(2); } finally { fs.closeSync(fd); } } catch {}
    }
  })();
  return true;
});
// Playnido Capture: se descarga e instala solo al decir que tienes capturadora (lib/capinstall.js); el progreso va por 'capInstall'
// ---------- rescate (renderer/app.js uiRescue) ----------
// (13-12-2026) la interfaz se ha desbloqueado: la ventana, delante y con el foco (si no hay juego abierto); desde el menú rápido, también
// lo de la propia página (uiRescue en el renderer)
let rescueAt = 0;
ipcMain.handle('uiRescue', (e, why) => {
  if (Date.now() - rescueAt < 1500) return true; rescueAt = Date.now();
  logErr('[rescate] ' + (why || '?') + ' · ' + uiMode());
  try { if (win && !win.isDestroyed() && (why === 'manual' || why === 'qc')) { if (uiMode() === 'consola' && !win.isVisible()) win.show(); bringBack(true); } } catch (err) { logErr(err); }
  if (why === 'qc') send('uiRescue');
  return true;
});
// ---------- actualizaciones (lib/updater.js) ----------
ipcMain.handle('updInfo', () => ({ version: require('./lib/updater').version(), last: require('./lib/updater').last() }));
ipcMain.handle('updCheck', async () => { try { return await require('./lib/updater').check(); } catch (err) { return { error: require('./lib/capinstall').wErrMsg(err).message }; } });
ipcMain.handle('updLater', (e, v) => { const c = readJ('config.json', {}); c.updSeen = String(v || ''); writeJ('config.json', c); return true; });
ipcMain.handle('updInstall', async () => {
  try {
    const r = await require('./lib/updater').install(p => send('updProgress', p));
    send('updProgress', { stage: 'restart', pct: 100 });
    // (r.run: el script que pone la nueva, abierto sin ventanas; se espera a que esté en marcha antes de cerrar -lib/updater.js runHidden-)
    setTimeout(async () => { try { tracker && tracker.stop(); taskbar.stop(); ww.stop(); } catch {} try { await r.run(); } catch {} app.exit(0); }, 1200);
    return { ok: true, version: r.version };
  } catch (err) { logErr('[actualizar] ' + (err && err.stack || err)); return { error: require('./lib/capinstall').wErrMsg(err).message }; }
});
ipcMain.handle('capInstall', async () => {
  // (12-12-2026: «Reintentar» tras llevárselo el antivirus: lo pide el usuario, así que se repone)
  if (!require('./lib/capinstall').installed() && capAuto && !capAuto.busy) { if (await capRevisa(true)) return { ok: true }; capAuto = null; }
  // (ya puesta, pero le faltan sus componentes: solo eso)
  if (require('./lib/capinstall').installed()) {
    if (!cePath) cePath = ce.find();
    ceCompsMal = 0;
    return (await ceComps(0)) || (await (ceCompsP || Promise.resolve(false))) ? { ok: true } : { error: (capAuto && capAuto.error) || 'sin conexión' };
  }
  try { await require('./lib/capinstall').install(p => send('capInstall', p)); cePath = ce.find(); capAuto = null; ceCompsMal = 0; ceComps(0).catch(() => {}); return { ok: true }; }
  catch (err) { logErr('[capture] ' + (err && err.stack || err)); if (err && err.quitado) { await capAviso(); return { error: capAuto.error, av: capAuto.av }; } return { error: err.message }; }
});
// Seguridad de Windows › Historial de protección: solo se abre; lo que se permite o se restaura lo decide el usuario allí
// (def: el historial de Defender; con otro antivirus, la página de Seguridad de Windows que dice cuál es y deja abrirlo)
ipcMain.handle('avOpen', (e, def) => { extAllow(120000); return shell.openExternal(def ? 'windowsdefender://history' : 'windowsdefender://threat/').then(() => true, () => false); });
ipcMain.handle('ceCycle', async (e, id) => {
  if (await ceRunning()) return { error: 'Cierra la consola para cambiar estos ajustes' };
  try { const r = { settings: ce.cycle(id) }; preRenew(); return r; } catch (err) { return { error: err.message }; }
});
// (un ajuste de la consola cambiado con la precarga esperando: se vuelve a precargar con él)
function preRenew() { if (pre && !pre.shown) preStop().then(() => preLater(3000)); }

// ---------- jugando: Playnido se aparta y deja la máxima RAM y CPU al juego (o a la consola) ----------
// En modo consola, con un juego o la consola delante: Playnido baja su prioridad, deja de pintar a toda velocidad, para sus
// ayudantes que no hacen falta y, pasados unos segundos (cuando el juego ya ha cargado), pad.exe vacía la memoria de trabajo de
// los demás programas (lo que vuelvan a necesitar vuelve solo de la RAM en espera). Al volver a Playnido, todo como estaba.
let dormant = false, dormantT = null;
const appPids = () => { try { return app.getAppMetrics().map(m => m.pid); } catch { return [process.pid]; } };
function setPrio(low) {
  const os = require('os'), P = os.constants.priority;
  for (const pid of appPids()) { try { os.setPriority(pid, low ? P.PRIORITY_BELOW_NORMAL : P.PRIORITY_NORMAL); } catch {} }
}
async function gamePids() {
  // (los procesos del juego no se tocan: los de su carpeta y el de la ventana de delante)
  const pids = new Set(appPids());
  try { const fg = await ww.fg(); if (fg && fg.pid) pids.add(fg.pid); } catch {}
  return [...pids];
}
async function dormantOn(why) {
  if (dormant || uiMode() !== 'consola' || !win || win.isDestroyed()) return;
  dormant = true;
  if (why !== 'consola') preStop().catch(() => {});   // (un juego del PC: la consola precargada fuera, toda la memoria para él)
  setPrio(true);
  try { win.webContents.setBackgroundThrottling(true); } catch {}
  send('dormant', true);
  try { require('./lib/consoleprices').close(); } catch {}   // (la ventana oculta de PlayStation Store: su memoria, para el juego)
  btStop();
  clearTimeout(dormantT);
  dormantT = setTimeout(async () => {
    if (!dormant) return;
    // Con la consola no se vacía la memoria de los demás: era lo que daba tirones los primeros minutos (con VFG x4 sobre todo),
    // porque Windows tiene que volver a cargar de golpe lo que los programas (y los controladores) necesitan a cada momento
    if (why !== 'consola') { const skip = await gamePids(); padSend('trim ' + skip.join(',')); }
    ww.stop();   // (el ayudante de ventanas, ~60 MB: vuelve solo cuando haga falta)
  }, why === 'consola' ? 8000 : 20000);
}
function dormantOff() {
  if (!dormant) return;
  dormant = false; clearTimeout(dormantT);
  setPrio(false);
  try { if (win && !win.isDestroyed()) win.webContents.setBackgroundThrottling(false); } catch {}
  send('dormant', false);
  ww.warm();
  preLater(10000);
}
async function diag() {
  try {
    const st = [];
    st.push('modo ' + uiMode() + (startup.isShell() ? ' (interfaz de Windows)' : ''));
    st.push(win ? 'ventana ' + (win.isFullScreen() ? 'a pantalla completa' : 'SIN pantalla completa') + (win.isFocused() ? ', delante' : ', detrás') : 'sin ventana');
    st.push('barra: ' + (require('./lib/nxhelper').exe() ? 'nxhelper' : 'PowerShell'));
    st.push('mando: pad.exe ' + (padProc ? 'en marcha' : 'NO está en marcha'));
    const exe = steamExe();
    if (!exe) st.push('Steam: no instalado');
    else { let t = ''; try { t = fs.readFileSync(path.join(path.dirname(exe), 'config', 'config.vdf'), 'utf8'); } catch {}
      // (11-12-2026: y la interfaz de Steam en el juego -EnableGameOverlay de cada usuario de Steam: 0 = quitada-)
      let ov = []; try { const u = path.join(path.dirname(exe), 'userdata'); ov = fs.readdirSync(u).map(d => path.join(u, d, 'config', 'localconfig.vdf')).filter(f => fs.existsSync(f)).map(f => steamOverlayOff(fs.readFileSync(f, 'utf8')) ? '1' : '0'); } catch {}
      st.push('Steam: ' + ['Controller_CheckGuideButton', 'SteamController_XBoxSupport', 'SteamController_Enable_Chord'].map(k => k + '=' + ((t.match(new RegExp('"' + k + '"\\s+"(\\d)"')) || [])[1] || 'falta')).join(' ') + ' EnableGameOverlay=' + (ov.join('/') || 'falta') + (await procRunning('steam.exe') ? ' (abierto)' : ' (cerrado)')); }
    const gb = await new Promise(r => execFile('reg', ['query', 'HKCU\\Software\\Microsoft\\GameBar', '/v', 'UseNexusForGameBarEnabled'], { windowsHide: true }, (e, out) => r(e ? 'falta' : (String(out).match(/0x(\d+)/) || [])[1])));
    st.push('Game Bar con el botón Xbox: ' + (gb === '0' ? 'quitada' : gb === 'falta' ? 'sin ajuste (se pone ahora)' : 'PUESTA'));
    logErr('[diagnóstico] Playnido ' + app.getVersion() + ' · ' + st.join(' · '));
  } catch (err) { logErr(err); }
}
// Que el botón Xbox del mando no abra la Xbox Game Bar encima del juego (el botón central es el de Playnido)
function gameBarGuideOff() {
  execFile('reg', ['query', 'HKCU\\Software\\Microsoft\\GameBar', '/v', 'UseNexusForGameBarEnabled'], { windowsHide: true }, (e, out) => {
    if (/0x0\b/.test(String(out || ''))) return;
    execFile('reg', ['add', 'HKCU\\Software\\Microsoft\\GameBar', '/v', 'UseNexusForGameBarEnabled', '/t', 'REG_DWORD', '/d', '0', '/f'], { windowsHide: true }, () => {});
  });
}

// ---------- varios ----------
ipcMain.handle('toggleFs', () => { win.setFullScreen(!win.isFullScreen()); return win.isFullScreen(); });
// Cambiar entre modo consola y modo escritorio (sin cerrar Playnido). Sin argumento, dice cuál hay.
ipcMain.handle('uiMode', (e, m, anchor) => {
  // (anchor: false = modo consola libre, true = anclado; sin decirlo, como estaba)
  if (m === 'consola' || m === 'escritorio') { const c = readJ('config.json', {}); c.uiMode = m; if (typeof anchor === 'boolean') c.anchor = anchor; writeJ('config.json', c); applyUiMode(); padSend('noshrink ' + (anchored() ? 1 : 0)); padSend('uimode ' + (uiMode() === 'consola' ? 1 : 0)); padSend('extguard ' + (anchored() ? 1 : 0)); syncTaskbar(); if (!anchored()) extCoverOff(); if (m === 'consola') steamGuideOff().catch(() => {}); if (m === 'consola') preLater(5000); else preStop(); }
  return { mode: uiMode(), forced: startup.isShell(), anchor: anchored() };
});
// Iniciar con Windows y modo consola (Playnido en lugar del escritorio)
ipcMain.handle('startup', async (e, m) => { try { return { mode: m ? await startup.setMode(m) : await startup.mode(), shell: startup.isShell() }; } catch (err) { return { error: err.message, mode: await startup.mode(), shell: startup.isShell() }; } });
ipcMain.handle('openDesktop', async () => { await startup.openDesktop(); if (win) win.minimize(); return true; });
// Al salir en modo consola se abre el escritorio, para no quedarse con la pantalla en negro
const quitToDesktop = async () => { taskbar.stop(); try { await startup.openDesktop(); } catch (err) { logErr(err); } app.quit(); };
ipcMain.handle('quit', quitToDesktop);   // («Volver a Windows»: siempre con el escritorio)
// ---------- Apagar (pestaña del modo consola): apagar, reiniciar, suspender y reposo ----------
// Reposo, como el de ConsoleEnhancer: Playnido se pone en negro y apaga la pantalla; al tocar el mando, una tecla o el ratón,
// vuelve la pantalla (Windows no la enciende solo con el mando: se le da un toque de ratón de 1 px, ida y vuelta).
const PS_USER32 = "$t=Add-Type -PassThru -Name P -Namespace Playnido -MemberDefinition '" +
  "[DllImport(\"user32.dll\")] public static extern bool PostMessage(IntPtr h,uint m,IntPtr w,IntPtr l);" +
  "[DllImport(\"user32.dll\")] public static extern void mouse_event(uint f,int x,int y,uint d,UIntPtr e);';";
const POWER = {
  apagar: ['shutdown.exe', ['/s', '/t', '0']],
  reiniciar: ['shutdown.exe', ['/r', '/t', '0']],
  suspender: ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "Add-Type -AssemblyName System.Windows.Forms;[void][System.Windows.Forms.Application]::SetSuspendState('Suspend',$false,$false)"]],
  screenOff: ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS_USER32 + '[void]$t::PostMessage([IntPtr]0xFFFF,0x0112,[IntPtr]0xF170,[IntPtr]2)']],
  screenOn: ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS_USER32 + '$t::mouse_event(1,0,1,0,[UIntPtr]::Zero);$t::mouse_event(1,0,-1,0,[UIntPtr]::Zero)']],
};
// (13-12-2026: también desde el menú rápido, su tarjeta Apagar)
const powerRun = what => new Promise(r => {
  const c = POWER[what]; if (!c) return r(false);
  if (what === 'apagar' || what === 'reiniciar') unlockGame();   // (ver query-session-end)
  execFile(c[0], c[1], { windowsHide: true }, err => { if (err) logErr(err); r(!err); });
});
ipcMain.handle('power', (e, what) => powerRun(what));
let restingNow = false;   // (el reposo de Playnido: pantalla apagada esperando un botón)
ipcMain.handle('resting', (e, on) => { restingNow = !!on; return true; });
ipcMain.handle('clipboard',() => clipboard.readText().trim().slice(0, 200));
// ---------- Bluetooth (emparejar mandos, auriculares…) ----------
// native/bt/bin/bt.exe (C#, ver native/bt/Host.cs): se abre al entrar en Ajustes → Bluetooth y se cierra al salir.
// Recibe órdenes por su entrada y devuelve el estado en JSON, una línea cada vez que cambia.
let btProc = null;
function btStart() {
  if (btProc) return btProc;
  const exe = path.join(__dirname.replace(/app.asar$/, 'app.asar.unpacked'), 'native', 'bt', 'bin', 'bt.exe');
  if (!fs.existsSync(exe)) { send('bt', { error: 'Falta el gestor Bluetooth (bt.exe).' }); return null; }
  let p; try { p = spawn(exe, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, PLAYNIDO_DATA: app.getPath('userData') } }); }
  catch (err) { logErr(err); send('bt', { error: 'No se pudo abrir el gestor Bluetooth.' }); return null; }
  try { p.stdin.on('error', () => {}); } catch {}   // (bt.exe cerrado mientras se le escribía: EPIPE, sin más)
  btProc = p;
  let buf = '';
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l) { try { const j = JSON.parse(l); send('bt', j); qcSend('qc:bt', j); } catch {} } } });
  p.stderr.on('data', () => {});
  p.on('error', e => { logErr(e); if (btProc === p) { btProc = null; send('bt', { error: 'No se pudo abrir el gestor Bluetooth.' }); } });
  p.on('exit', () => { if (btProc === p) btProc = null; });
  return p;
}
function btStop() { const p = btProc; btProc = null; if (p) { try { p.stdin.end(); } catch {} setTimeout(() => { try { p.kill(); } catch {} }, 3000); } }
ipcMain.handle('bt', (e, cmd) => {
  if (cmd === 'stop') { btStop(); return true; }
  const p = btStart(); if (!p) return false;
  if (cmd && cmd !== 'start') { try { p.stdin.write(String(cmd).replace(/[\r\n]/g, ' ') + '\n'); } catch { return false; } }
  return true;
});
app.on('before-quit', btStop);
app.on('before-quit', () => perf.stop());

// ---------- botón central de cualquier mando: con un toque vuelve a Playnido, donde lo dejaste (como en PS5); con ConsoleEnhancer delante no (es su menú) ----------
// native/pad/bin/pad.exe lee los mandos (con el lector de ConsoleEnhancer) aunque Playnido esté detrás y escribe «home» al pulsarlo.
// Desde el menú que sale se puede volver al juego o cerrarlo (y lo mismo con la consola).
let padProc = null, padQuit = false, padBad = 0;
// (12-12-2026: si Windows o el antivirus no dejan abrir pad.exe, se apunta y se vuelve a probar a los 30 s; antes el mando se quedaba sin botón
// central hasta reiniciar Playnido y, si el error salía al momento, tampoco se ponía en marcha lo que va después: esconder ventanas…)
const padRetry = err => { if (padBad++ < 3) logErr(err); if (!padQuit) setTimeout(padStart, 30000); };
function padStart() {
  const exe = path.join(__dirname.replace(/app\.asar$/, 'app.asar.unpacked'), 'native', 'pad', 'bin', 'pad.exe');
  if (padQuit || padProc || !fs.existsSync(exe)) return;
  let p; try { p = spawn(exe, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, PLAYNIDO_DATA: app.getPath('userData') } }); } catch (err) { padRetry(err); return; }
  try { p.stdin.on('error', () => {}); } catch {}   // (pad.exe cerrado mientras se le escribía: EPIPE, sin más; se vuelve a abrir solo a los 5 s)
  padProc = p;
  let buf = '';
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', d => {
    buf += d; let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      // (en reposo, el botón central -toque o mantenido- solo despierta Playnido: ni menú rápido ni nada más)
      if ((l === 'home' || l === 'tap') && restingNow) { restingNow = false; padSend('guard'); send('restWake'); if (win && !win.isDestroyed()) { win.show(); padSend('front'); } }
      else if (l === 'home') { qcClose(false, true); goHome(); }
      else if (l === 'tap') { if (qcOpen) qcClose(true); else qcShow().catch(logErr); }
      else if (l === 'audio' || l.startsWith('audio ')) { const pids = l.slice(6).split(',').map(Number).filter(Boolean); const ws = audioWait; audioWait = []; for (const f of ws) f(pids); }
      else if (l.startsWith('ap ')) apMsg(l);
      else if (l === 'ready') { clearTimeout(homeAnimT); homePending = false; send('homeAnim', 'go'); }   // (Playnido ya está delante de verdad: la animación)
      else if (l.startsWith('back ')) { const w = backWait; backWait = null; const v = l === 'back ok' ? true : l === 'back skip' ? null : false; if (w) w(v); else if (v === false) backFailed(); }
      else if (l.startsWith('trim ')) send('trimmed', +l.slice(5) || 0);
      else if (l.startsWith('chatb ')) steaminvite.padClosed(l.slice(6).trim());   // (B en el chat de Steam: cerrado, y a Playnido)
      else if (l.startsWith('webb ')) apps.webGone(l.slice(5).trim());   // (B en la ventana de una tienda -Key4Games-: cerrada, y a Playnido)
      else if (l.startsWith('place ')) { const f = placeWait.shift(); if (f) f(l.slice(6)); }
      else if (/^(bless|excl|unexcl) \d+ /.test(l)) { const m = l.match(/^(\w+ \d+) (.*)$/), f = sbWait.get(m[1]); if (f) { sbWait.delete(m[1]); f(m[2]); } }   // (lib/sinbordes.js)
      else if (l.startsWith('url')) { const u = l.slice(4).trim(); const ws = urlWait; urlWait = []; for (const f of ws) f(u); }
      else if (l.startsWith('mixer')) { const rows = l.slice(6).split('|').filter(Boolean).map(x => { const [n, title, v, m, on] = x.split('/'); return { n, title, vol: +v, mute: m === '1', on: on === '1' }; }); const ws = mixerWait; mixerWait = []; for (const f of ws) f(rows); }
      else if (l.startsWith('volkey ')) volOsd(l.slice(7));
      else if (l.startsWith('vol ')) { const [v, m] = l.slice(4).split(' ').map(Number); const st = { vol: v, mute: !!m }; const ws = volWait; volWait = []; for (const f of ws) f(st); }
      // (11-12-2026, pad.exe Consola.cs) la música del menú rápido (qué suena, en base64), las ventanas para iniciar sesión que maneja con el
      // mando (no se esconden) y Alt+F4 que habría dejado ver Windows (Playnido delante, con algo elegido)
      else if (l.startsWith('media ')) mediaMsg(l.slice(6));
      else if (l.startsWith('login ')) { const h = l.slice(7).trim(); if (l[6] === '+') loginWins.add(h); else loginWins.delete(h); }
      // (12-12-2026: con un juego abierto -una app cerrada con Alt+F4 encima de él-, al juego: gameBack; si no, Playnido)
      else if (l === 'altf4') { if (qcOpen) qcClose(false, true); if (win && !win.isDestroyed() && uiMode() === 'consola') gameBack().then(w => { if (!w) bringBack(true); }, () => bringBack(true)); }
      // (12-12-2026) una ventana de otro programa acaba de aparecer o de ponerse delante (pad.exe ExtSee, con «extguard 1»): se mira ya, no a
      // los 700 ms (Fan Control y los de su estilo se veían hasta entonces)
      else if (l.startsWith('extwin')) extKick();
    }
  });
  p.on('error', err => { if (padProc === p) { padProc = null; padRetry(err); } });
  p.on('exit', () => { if (padProc === p) padProc = null; if (!padQuit) setTimeout(padStart, 5000); });
  // su ventana, para que pad.exe la pueda poner delante (Windows no deja a Playnido hacerlo solo desde detrás)
  const tell = () => { try { if (win && !win.isDestroyed()) p.stdin.write('hwnd ' + win.getNativeWindowHandle().readBigUInt64LE(0) + '\n'); else setTimeout(tell, 1000); } catch {} };
  tell();
  // El mando como ratón y teclado en Spotify, Discord y las apps abiertas desde Playnido (y el menú rápido, si ya existe)
  try { p.stdin.write('appnames ' + apps.names() + '\nappmode ' + (readJ('config.json', {}).appPad === false ? 0 : 1) + '\nuimode ' + (uiMode() === 'consola' ? 1 : 0) + '\nnoshrink ' + (anchored() ? 1 : 0) + '\nextguard ' + (anchored() ? 1 : 0) + '\ncemode ' + (ceMode || '') + '\n' + padTexts() + '\n'); } catch {}
  try {
    if (qcTarget() && !qcTarget().isDestroyed()) p.stdin.write('qchwnd ' + qcHwnd() + '\n');
    if (qcOpen) p.stdin.write('qcopen 1\n');
  } catch {}
}
// Los textos que enseña pad.exe (la pista de los botones al entrar en una app y el teclado en pantalla), en el idioma de Playnido
const PAD_TXT = {
  'pista.pc': 'Mando como ratón  ·  A clic  ·  B atrás  ·  X pausa  ·  Y teclado  ·  Stick derecho: desplazar  ·  Botón central: menú rápido',
  'pista.tv': 'Cruceta: moverte  ·  A elegir  ·  B atrás  ·  X pausa  ·  Y teclado  ·  Botón central: menú rápido',
  'pista.nav': 'Cruceta: moverte  ·  A elegir  ·  B cerrar  ·  LT atrás  ·  X pausa  ·  Y teclado  ·  Stick derecho: desplazar  ·  Botón central: menú rápido',
  'osk.hint': 'A escribir · X borrar · Y espacio · LB / RB mover · LT mayús. · RT símbolos · Start Intro · B cerrar · Stick izq. + L3: ratón',
  'pista.dlg': 'A aceptar  ·  B cancelar  ·  Cruceta: elegir botón',
  'osk.space': 'espacio',
  'osk.hide': 'Ocultar',
};
const padTexts = () => Object.entries(PAD_TXT).map(([k, s]) => 'txt ' + k + ' ' + Buffer.from(tx(s), 'utf8').toString('base64')).join('\n');
// Vuelta como en las consolas: la ventana aparece con un fundido sobre el juego mientras su contenido se acerca y se enfoca.
let homeAnimT = null, homePending = false, backWait = null;
async function goHome() {
  if (!win || win.isDestroyed()) return;
  // (el usuario: "en YouTube al mantener el botón del centro no vuelve a Playnido") YouTube y las tiendas van dentro de la ventana de
  // Playnido (encima): Playnido ya estaba delante y no cambiaba nada. Se cierran y se vuelve al launcher
  // (YouTube o una web abiertos en otra pantalla, en su ventana: se quedan allí)
  if (browser.isOpen() && !apps.insideAway()) browser.close();
  const front = win.isFocused() && !win.isMinimized() && win.isVisible();
  if (!front) {
    clearTimeout(homeAnimT);
    // La ventana sale opaca al momento (tapa el juego y lo que abra Steam a la vez); la animación va dentro (renderer: homing → homeGo)
    // y la lanza «ready» de pad.exe, cuando Playnido ya está delante de verdad (con un juego a pantalla completa exclusiva tarda);
    // si no llegase, a los 4 s.
    if (!win.isMinimized()) send('homeAnim', 'pre');
    bringBack(true);
    homePending = true;
    homeAnimT = setTimeout(() => { homePending = false; send('homeAnim', 'go'); }, 4000);
    lockGame().catch(logErr);
  }
  send('home', { games: tracker ? [...tracker.running] : [], ce: await ceRunning(), ceMode, wait: front ? 0 : 1100, front });
}
// (10-12-2026, el usuario: «hay muchos bugs de cerrar una app tipo Netflix y que al volver al launcher no se mueve nada con el mando») «back»
// sin poder volver (la app ya se ha cerrado, o el juego no ha vuelto delante): Playnido delante y con el foco; con un juego o la consola
// abiertos, su menú (volver o cerrarlo). Antes no se hacía nada: el foco se quedaba en el menú rápido recién escondido, sin verse
function backFailed() {
  if (qcOpen || !win || win.isDestroyed()) return;
  logErr('[vuelta] lo de antes ya no está o no ha vuelto delante: Playnido delante');
  if ((tracker && tracker.running.size) || ceMode) { goHome().catch(logErr); return; }
  bringBack(true); padSend('front');
}
// (sin matarlo: al cerrarse su entrada, pad.exe reanuda y devuelve el sonido al juego si estaba en pausa, y sale solo)
// (12-12-2026, el usuario: «he cerrado el launcher y sigue apareciendo el círculo azul en el cursor») a los 1,5 s se le mataba aunque no hubiera
// acabado: se quedaba sin devolver el cursor. Ahora es lo primero que hace, sale él solo como mucho a los 6 s y, si aun así quedara puesto,
// lo devuelve el ayudante de la barra de tareas (taskbar.js, NEXO_TB_CURSOR), que acaba después
app.on('before-quit', () => { padQuit = true; unlockGame(); try { padProc && padProc.stdin.end(); } catch {} const p = padProc; setTimeout(() => { try { p && p.kill(); } catch {} }, 8000); });
// Volver al juego: pad.exe pone delante lo que había al pulsar el botón central (el juego o la consola), tal cual; Playnido se queda
// detrás preparado (sin minimizarse: así el siguiente toque vuelve al instante). Si no se puede, como antes: Playnido se minimiza y
// Windows pone delante lo que había.
// (10-12-2026, Dark Souls III) pad.exe reintenta hasta 4 s (un juego minimizado solo al salir Playnido delante tarda en volver a su pantalla
// completa). Si el juego no vuelve -sigue minimizado o ya no tiene ventana-, Playnido no se minimiza: se quedaba la pantalla sin nada delante
// y el mando sin hacer nada. Sigue Playnido con su menú (volver a probar o cerrar el juego)
ipcMain.handle('resumeGame', async () => {
  if (!win || win.isDestroyed()) return false;
  unlockGame();
  const ok = padProc ? await new Promise(r => { backWait = r; padSend('back'); setTimeout(() => { if (backWait === r) { backWait = null; r(false); } }, 5000); }) : false;
  if (ok === null) return true;   // (mientras, se ha mantenido el botón central: Playnido ya está volviendo)
  if (!ok) {
    const k = tracker && tracker.running.size && !(await ceRunning()) ? [...tracker.running][0] : null;
    const gw = k ? await gameWindow(k).catch(() => null) : null;
    if (k && (!gw || gw.min)) { logErr('[vuelta] ' + (gameNow() || 'el juego') + (gw ? ' sigue minimizado' : ' no tiene ventana') + ': Playnido se queda con su menú'); if (win.isFocused()) lockGame().catch(logErr); goHome().catch(logErr); return true; }
    win.minimize();
  } else send('homeAnim', 'pre');
  const busy = (tracker && tracker.running.size) || await ceRunning();
  if (busy) dormantOn(await ceRunning() ? 'consola' : 'juego');
  return true;
});
// Cerrar un juego: se le pide que se cierre (como la X de su ventana) y, si a los 5 s sigue, se fuerza.
// (12-12-2026, el usuario: «al darle a cerrar juego en Dark Souls III se queda parado el launcher y tengo que mantener el botón del centro» y
// «al darle a cerrar un juego pon que se está cerrando») mientras se cierra, la pantalla «Cerrando…» (renderer: closing), y al acabar Playnido
// delante y con el foco, mirándolo otra vez al rato: la consola precargada, escondida, se lo llevaba al arrancar unos segundos después
ipcMain.handle('closeGame', (e, key) => closeGameKey(key));
const closingKeys = new Map();
function closeGameKey(key) {
  if (closingKeys.has(key)) return closingKeys.get(key);   // (ya se está cerrando: pulsado dos veces)
  const g = (games || []).find(x => x.key === key), title = (g && g.title) || '';
  send('closing', { key, title });
  const p = closeGameRun(key).catch(err => { logErr(err); return false; }).then(ok => {
    closingKeys.delete(key);
    send('closing', { key, title, done: true, ok });
    logErr(`[juego] ${title || key}: ${ok ? 'cerrado desde Playnido' : 'no se ha podido cerrar'}`);
    if (ok) frontSoon();
    return ok;
  });
  closingKeys.set(key, p);
  return p;
}
function frontSoon() { const at = Date.now(); for (const ms of [0, 700, 2500]) setTimeout(() => { if (openAt <= at) frontAfterClose(); }, ms); }   // (si entre tanto se abre otra cosa, no)
function frontAfterClose() {
  if ((pre && pre.shown) || uiMode() !== 'consola' || !win || win.isDestroyed() || qcOpen || launching || ceMode || browser.isOpen() || (tracker && tracker.running.size)) return;
  if (win.isFocused() && !win.isMinimized() && win.isVisible()) return;
  bringBack(true); padSend('front');
}
async function closeGameRun(key) {
  unlockGame();   // (en pausa no se cerraría con su X)
  const t = tracker && tracker.targets.find(x => x.key === key);
  if (!t || !t.dir || t.dir.length < 8) return false;
  // (12-12-2026: la carpeta, en una variable. Con un apóstrofo curvo -Assassin’s Creed- el script se partía y no se cerraba nada; y sin depender del
  // idioma: en un Windows en turco la «I» pasa a «ı» y ninguna coincidía)
  const ps = `$d=$env:PN_DIR;$p=@(Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith($d,[StringComparison]::OrdinalIgnoreCase) });` +
    `$p | ForEach-Object { [void]$_.CloseMainWindow() };for($i=0;$i -lt 34 -and @($p | Where-Object { -not $_.HasExited }).Count;$i++){Start-Sleep -Milliseconds 150};` +
    `$p | Where-Object { -not $_.HasExited } | Stop-Process -Force -ErrorAction SilentlyContinue;` +
    `for($i=0;$i -lt 20 -and @($p | Where-Object { -not $_.HasExited }).Count;$i++){Start-Sleep -Milliseconds 100};` +
    `[Console]::Out.Write('' + $p.Count + '/' + @($p | Where-Object { -not $_.HasExited }).Count)`;
  const out = await new Promise(r => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 20000, env: { ...process.env, PN_DIR: t.dir } }, (e, o) => r(String(o || ''))));
  // (un juego abierto como administrador no se deja ver ni cerrar desde aquí: se dice, en vez de darlo por cerrado)
  const [n, left] = (out.match(/(\d+)\/(\d+)/) || [0, -1, -1]).slice(1).map(Number);
  if (left !== 0 || (n === 0 && tracker.running.has(key))) { logErr(`[juego] ${key}: Windows no deja cerrarlo (${n} procesos vistos, ${left} sin cerrar)`); return false; }
  if (hiddenFor === key) hiddenFor = null;
  if (!tracker.closed(key)) send('running', [...tracker.running]);
  return true;
}
ipcMain.handle('closeCe', async () => {
  send('closing', { key: '_ce' });
  try { return await closeCeRun(); } finally { send('closing', { key: '_ce', done: true, ok: true }); frontSoon(); }
});
async function closeCeRun() {
  unlockGame(); ceOpenAt = 0;
  const kill = f => new Promise(r => execFile('taskkill', ['/IM', 'ConsoleEnhancer.exe', ...(f ? ['/F'] : [])], { windowsHide: true }, () => r()));
  await kill(false);
  for (let i = 0; i < 20 && await ceRunning(); i++) await sleep(250);
  if (await ceRunning()) await kill(true);
  return true;
}

ipcMain.handle('prefs', (e, p) => {
  const c = readJ('config.json', {});
  if (p) {
    Object.assign(c, p); writeJ('config.json', c);
    if ('capture' in p) { if (p.capture) preLater(3000); else preStop(); }
    if ('affiliate' in p) affiliate.setEnabled(p.affiliate !== false);
    if ('appPad' in p) { padSend('appmode ' + (p.appPad === false ? 0 : 1)); browser.padHostsSend('pad:mode', { app: true, on: p.appPad === false }); }
  }
  return c;
});
// ---------- el idioma de toda la app (Ajustes › Idioma; la primera vez, en los primeros pasos) ----------
// La interfaz está escrita en español; en otro idioma, cada texto se cambia por el suyo (renderer/i18n-core.js con
// renderer/i18n/<idioma>.json). Los tráilers se buscan en ese idioma y ConsoleEnhancer (la capturadora) se abre en él.
// De serie: quien ya usaba Playnido, español; la primera vez, el de Windows (y se pregunta en los primeros pasos)
const LANGS_UI = ['es', 'en', 'fr', 'de', 'it', 'pt', 'zh', 'ja', 'ko', 'tr', 'ru'];
const i18nCore = require('./renderer/i18n-core.js');
const dictCache = {};
let mainTr = null, mainTrLang = null;
function uiLang() {
  const c = readJ('config.json', null);
  if (c && LANGS_UI.includes(c.uiLang)) return c.uiLang;
  if (c && Object.keys(c).length) return 'es';
  const w = String(app.getLocale() || '').slice(0, 2).toLowerCase();
  return LANGS_UI.includes(w) ? w : 'en';
}
function dictFor(l) {
  if (l === 'es') return null;
  if (!(l in dictCache)) { try { dictCache[l] = JSON.parse(fs.readFileSync(path.join(__dirname, 'renderer', 'i18n', l + '.json'), 'utf8')); } catch (err) { logErr(err); dictCache[l] = null; } }
  return dictCache[l];
}
// un texto del proceso principal (avisos) en el idioma elegido
function tx(s) {
  const l = uiLang();
  if (l === 'es') return s;
  if (mainTrLang !== l) { mainTr = i18nCore(dictFor(l) || {}); mainTrLang = l; }
  const r = mainTr.tKeep(s);
  return r == null ? s : r;
}
function langApply(l) {
  // (los tráilers pueden quedarse en el idioma de antes: al cambiar de idioma se pregunta si se bajan otra vez en el nuevo)
  const tl = readJ('config.json', {}).trLang;
  try { require('./lib/trailers').setLang(tl || l); } catch {}
  try { require('./lib/storeapi').setLang(l); } catch {}
  try { require('./lib/ce').setLang(l); } catch {}
  try { consoles.setLang(l); } catch {}
}
ipcMain.on('i18nDict', e => { const l = uiLang(); e.returnValue = { lang: l, dict: dictFor(l) }; });
// (browserpad.js en una ventana de Playnido con una app -Discord-: ¿se maneja la página con el mando? Con «Mando como ratón: No». En la
// tienda, null: siempre)
ipcMain.on('pad:mode', e => {
  let app = browser.isPadHost(e.sender);
  if (!app && apps.isOwnSession(e.sender.session)) { browser.padHost(e.sender); app = true; }   // (una ventana suya que se acaba de abrir)
  e.returnValue = app ? { app: true, on: readJ('config.json', {}).appPad === false } : null;
});
ipcMain.handle('setLang', (e, l, trailers) => {
  l = LANGS_UI.includes(l) ? l : 'es';
  const c = readJ('config.json', {}); const old = c.trLang || c.uiLang || 'es';
  c.uiLang = l; delete c.lang;
  // trailers: true = los tráilers también en el idioma nuevo; false = se quedan en el de antes
  if (trailers === false) c.trLang = old; else delete c.trLang;
  writeJ('config.json', c);
  langApply(l);
  padSend(padTexts());   // (la pista de los botones y el teclado en pantalla, en el idioma nuevo)
  const r = { lang: l, dict: dictFor(l) };
  qcSend('qc:lang', r);
  return r;
});

// ---------- el juego quieto y en silencio mientras Playnido o su menú rápido están delante (como en una consola) ----------
// (el usuario: "si salgo a Playnido estando en un juego quita el volumen del juego hasta que vuelva, y lo mismo con la capturadora; y
// bloquea las acciones del juego: que lo que haga con el mando no repercuta ahí"; y "mientras está abierto el menú rápido en un juego,
// que el juego no reaccione al mando"). El juego se silencia (su sesión de sonido de Windows) y se pone en pausa (sus procesos
// suspendidos: no lee el mando) hasta volver a él. Los juegos con antitrampas (EasyAntiCheat, BattlEye, Vanguard…) o que son online de
// por sí no se pausan (los echaría de la partida): solo se silencian. La consola (capturadora) se silencia; su mando va a la consola.
let gameLock = null;   // { pids, frozen }
// (12-12-2026, el usuario: «ha habido veces que abro un juego por primera vez y se abre en silencio») volver al juego mientras lockGame aún miraba si
// había consola (ceRunning tarda): unlockGame no encontraba nada que quitar y el silencio llegaba después, con el juego ya delante y sin nadie que
// lo devolviera (al empezar un juego es cuando más pasa: la pantalla tarda en salir y se vuelve a Playnido y al juego seguido). lockSeq: un
// lockGame que se queda atrás de su unlockGame ya no silencia nada
let lockSeq = 0;
const ANTICHEAT = ['EasyAntiCheat', 'EasyAntiCheat_EOS', 'BattlEye', 'BEService', 'vgc', 'nProtect', 'XignCode', 'PunkBuster'];
// (el usuario: «sigue fallando lo de abrir Dark Souls y que no se vea y se buguee») los de FromSoftware son online de por sí (invasiones,
// mensajes) y, en pausa, se desconectan o se quedan en negro al volver: solo se silencian
const NO_FREEZE_RX = /\\(darksoulsiii|darksoulsii|darksoulsremastered|darksouls|sekiro|eldenring|nightreign|armoredcore6|start_protected_game)\.exe$/i;
function hasAntiCheat(dir) {
  try {
    const top = fs.readdirSync(dir).map(x => x.toLowerCase());
    if (ANTICHEAT.some(a => top.includes(a.toLowerCase()) || top.includes(a.toLowerCase() + '.exe'))) return true;
    for (const d of top.slice(0, 40)) { try { const p = path.join(dir, d); if (fs.statSync(p).isDirectory() && fs.readdirSync(p).some(x => /easyanticheat|battleye/i.test(x))) return true; } catch {} }
  } catch {}
  return false;
}
const onlineGame = key => { try { const g = (games || []).find(x => x.key === key); if (!g) return false; const c = gamecats.get([{ key, steam: g.store === 'steam' ? g.id : null, title: g.title }])[key]; return !!(c && c.coreOnline); } catch { return false; } };
async function lockGame() {
  const seq = ++lockSeq;
  const keys = tracker ? [...tracker.running] : [];
  const ceOn = await qcCeRunning();
  if (seq !== lockSeq) return;
  if (!keys.length && !ceOn) return;
  if (readJ('config.json', {}).pauseGame === false) return;
  const me = { pids: [], frozen: false }; gameLock = me;
  if (ceOn) padSend('mute |ConsoleEnhancerEngine');
  if (!keys.length) return;
  let wins = []; try { wins = await ww.list(); } catch {}
  if (gameLock !== me) return;
  const pids = new Set(), canFreeze = [], dirs = [];
  for (const k of keys) {
    const t = tracker.targets.find(x => x.key === k); if (!t || !t.dir || t.dir.length < 8) continue;
    const d = t.dir.toLowerCase(); dirs.push(d); const mine = wins.filter(w => w.path && w.path.toLowerCase().startsWith(d)).map(w => w.pid);
    for (const p of mine) pids.add(p);
    const fromSoft = wins.some(w => w.path && w.path.toLowerCase().startsWith(d) && NO_FREEZE_RX.test(w.path));
    if (!hasAntiCheat(t.dir) && !onlineGame(k) && !fromSoft) canFreeze.push(...mine);
  }
  me.pids = [...pids];
  if (me.pids.length) padSend('mute ' + me.pids.join(','));
  // (un momento después, cuando Windows ya ha sacado al juego de delante: congelarlo antes le quitaba el cambio de pantalla)
  if (canFreeze.length) setTimeout(() => { if (gameLock === me) { me.frozen = true; padSend('freeze ' + [...new Set(canFreeze)].join(',')); } }, 450);
  // (si el juego vuelve delante por otro camino —un clic, Alt+Tab—, se reanuda: nunca un juego delante y en pausa)
  const watch = setInterval(async () => {
    if (gameLock !== me) return clearInterval(watch);
    let fg = null; try { fg = await ww.fg(); } catch {}
    // (12-12-2026: también si lo de delante es otro proceso del juego -el lanzador le pasa el relevo al juego de verdad, un segundo ejecutable-:
    // antes se quedaba en pausa y en silencio lo de antes, con el juego ya delante)
    if (gameLock === me && fg && (me.pids.includes(fg.pid) || (fg.path && dirs.some(d => fg.path.toLowerCase().startsWith(d))))) { clearInterval(watch); unlockGame(); }
  }, 1500);
}
function unlockGame() {
  lockSeq++;
  if (!gameLock) return;
  gameLock = null;
  padSend('thaw'); padSend('unmute');
}

// ---------- quién suena (pad.exe mira las sesiones de sonido de Windows): para no cerrar Spotify o Discord mientras se usan ----------
let audioWait = [];
// El volumen de Windows (pad.exe: Core Audio). cmd: '' (decirlo), 'set N', 'step ±N', 'mute 0|1|t' → { vol 0-100, mute }
let volWait = [];
function volume(cmd) {
  return new Promise(r => {
    if (!padProc) return r(null);
    volWait.push(r); padSend('vol' + (cmd ? ' ' + String(cmd).replace(/[\r\n]/g, '') : ''));
    setTimeout(() => { const i = volWait.indexOf(r); if (i >= 0) { volWait.splice(i, 1); r(null); } }, 4000);
  });
}
ipcMain.handle('volume', (e, cmd) => volume(cmd));
// (el usuario: «en los ajustes rápidos, cambiar el volumen de las apps, como el mezclador de volumen de Windows») cada programa con sonido:
// cmd '' (decirlo), 'set <programa> N', 'step <programa> ±N', 'mute <programa> t' → [{ n, title, vol, mute, on }]
let mixerWait = [], urlWait = [];
// La dirección que se ve en una ventana de Chrome / Edge (pad.exe, con UI Automation)
function pageUrl(hwnd) {
  return new Promise(r => {
    if (!padProc) return r('');
    urlWait.push(r); padSend('url ' + hwnd);
    setTimeout(() => { const i = urlWait.indexOf(r); if (i >= 0) { urlWait.splice(i, 1); r(''); } }, 5000);
  });
}
// ---------- accesos directos: una web como app (pestaña Apps, debajo de Chrome; y el menú rápido) ----------
// (el usuario: «da opción de añadir juegos y aplicaciones no oficiales») un programa cualquiera de este PC: se elige su .exe (o un
// acceso directo .lnk, .bat, .url). Los juegos van a la biblioteca (config.json customGames); las apps, a Apps › Accesos directos.
async function pickProgram() {
  const { dialog } = require('electron');
  const r = await dialog.showOpenDialog(win, { title: tx('Elige el programa'), properties: ['openFile'], filters: [{ name: tx('Programas'), extensions: ['exe', 'lnk', 'bat', 'cmd', 'url'] }] });
  if (r.canceled || !r.filePaths[0]) return { canceled: true };
  let file = r.filePaths[0], args = '', cwd = '';
  if (/\.lnk$/i.test(file)) { try { const l = shell.readShortcutLink(file); if (l.target) { args = l.args || ''; cwd = l.cwd || ''; file = l.target; } } catch {} }
  const n = path.basename(r.filePaths[0]).replace(/\.(exe|lnk|bat|cmd|url)$/i, '').replace(/[_.-]+/g, ' ').trim();
  return { file, args, cwd, n };
}
ipcMain.handle('pickProgram', () => pickProgram());
// (el usuario: «que sea como si fuera una consola, que ni se vea nada de Windows y sea full controlable con mando») el programa se elige en
// una lista de Playnido -los del menú Inicio y del escritorio-, no en la ventana de archivos de Windows, que con el mando no se puede usar
let progCache = null;
async function progList() {
  if (progCache && Date.now() - progCache.at < 60000) return progCache.list;
  const env = process.env, sys = (env.SystemRoot || 'C:\\Windows').toLowerCase() + '\\', me = process.execPath.toLowerCase();
  const roots = [[path.join(env.ProgramData || 'C:\\ProgramData', 'Microsoft', 'Windows', 'Start Menu', 'Programs'), 0], [path.join(env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs'), 0],
    [app.getPath('desktop'), 1], [path.join(env.PUBLIC || 'C:\\Users\\Public', 'Desktop'), 1]];
  // (desinstaladores, instaladores, ayudas, webs… no son programas que se quieran abrir desde Playnido)
  const JUNK = /uninst|desinst|\bunins\d*\b|\b(setup|repair|readme|help|ayuda|manual|license|licencia|website|release notes|support|soporte)\b|léeme/i;
  const out = [], seen = new Set();
  const walk = async (dir, depth, desk, sub) => {
    let ents; try { ents = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (out.length >= 400) return;
      const f = path.join(dir, e.name);
      if (e.isDirectory()) { if (depth < 3 && !desk) await walk(f, depth + 1, desk, depth === 0 ? e.name : sub); continue; }
      const ext = path.extname(e.name).toLowerCase();
      if (ext !== '.lnk' && ext !== '.exe') continue;
      const n = e.name.slice(0, -ext.length).trim();
      if (!n || JUNK.test(n)) continue;
      let file = f, args = '', cwd = '', ico = '';
      if (ext === '.lnk') { try { const l = shell.readShortcutLink(f); if (!l.target) continue; file = l.target; args = l.args || ''; cwd = l.cwd || ''; ico = l.icon || ''; } catch { continue; } }
      const lf = file.toLowerCase();
      if (!lf.endsWith('.exe') || lf.startsWith(sys) || /^%(windir|systemroot)%/.test(lf) || lf === me || /^(unins\d*|setup|install(er)?)\.exe$|uninstall/.test(path.basename(lf))) continue;
      const key = lf + '|' + args.toLowerCase();
      if (seen.has(key) || !fs.existsSync(file)) continue;
      seen.add(key); out.push({ file, args, cwd, n, where: desk ? 'desk' : sub, ico: /\.(ico|exe)$/i.test(ico) ? ico : '' });
    }
  };
  for (const [d, desk] of roots) await walk(d, 0, !!desk, '');
  out.sort((a, b) => a.n.localeCompare(b.n, undefined, { sensitivity: 'base' }));
  progCache = { at: Date.now(), list: out };
  return out;
}
ipcMain.handle('progList', () => progList().catch(() => []));
// (los iconos, de uno en uno cuando ya se ve la lista: pedirlos todos a la vez a Windows tarda muchísimo. El del acceso directo si tiene
// uno -.ico: Git, las apps de Chrome…-; si no, el del programa; y si Windows solo da el de «programa» genérico, ninguno: se ve el de Playnido)
const progIcons = new Map();
let progGeneric;
ipcMain.handle('progIcon', async (e, f) => {
  f = String(f || '');
  if (progIcons.has(f)) return progIcons.get(f);
  const p = progCache && progCache.list.find(x => x.file === f);
  if (!p) return null;
  let u = null;
  try {
    const { nativeImage } = require('electron');
    let img = p.ico && /\.ico$/i.test(p.ico) && fs.existsSync(p.ico) ? nativeImage.createFromPath(p.ico) : null;
    if (!img || img.isEmpty()) {
      img = await app.getFileIcon(p.ico && /\.exe$/i.test(p.ico) && fs.existsSync(p.ico) ? p.ico : f, { size: 'large' });
      if (progGeneric === undefined) progGeneric = await app.getFileIcon(path.join(app.getPath('temp'), 'playnido-sin-icono.exe'), { size: 'large' }).then(i => i.toBitmap().toString('base64')).catch(() => '');
      if (img && progGeneric && img.toBitmap().toString('base64') === progGeneric) img = null;
    }
    if (img && !img.isEmpty()) u = (img.getSize().width > 64 ? img.resize({ width: 64, quality: 'best' }) : img).toDataURL();
  } catch {}
  progIcons.set(f, u); return u;
});
// Noticias: de videojuegos y de actualidad (lib/news.js), y abrir una entera en el navegador de Playnido
ipcMain.handle('news', (e, kind, refresh) => require('./lib/news').list(kind, uiLang(), region.cc(), refresh===true).catch(() => []));
// Amigos de Playnido e «Ideas y problemas» (lib/pnserver.js): los errores vuelven como { error } para enseñarlos
const pns = () => require('./lib/pnserver');
const pnsWrap = f => async (e, ...a) => { try { return await f(...a); } catch (err) { return { error: err.code || err.message || 'error', status: err.status, email: err.email, ticket: err.ticket, name: err.name2 }; } };
ipcMain.handle('pnState', () => pns().state());
ipcMain.handle('pnEnable', pnsWrap(n => pns().enable(n)));
// Cuenta con usuario y contraseña (todo desde Playnido, con el mando): crear, entrar, proteger un perfil de antes, cambiar la contraseña, salir
ipcMain.handle('pnAccount', pnsWrap((u, p, em, av, news) => pns().accountCreate(String(u || '').slice(0, 40), String(p || ''), String(em || '').slice(0, 200), String(av || ''), !!news)));
ipcMain.handle('pnUser', pnsWrap(u => pns().setUser(String(u || '').slice(0, 40))));
// Tu correo (obligatorio en las cuentas nuevas; las de antes lo ponen aquí) y si quieres novedades por correo
ipcMain.handle('pnEmail', pnsWrap((em, news, old, t) => pns().setEmail(em == null ? null : String(em).slice(0, 200), typeof news === 'boolean' ? news : undefined, old ? String(old) : '', t ? String(t).slice(0, 64) : '')));
ipcMain.handle('pnLogin', pnsWrap((id, p, u) => pns().login(String(id || '').slice(0, 200), String(p || ''), String(u || '').slice(0, 40))));
ipcMain.handle('pnLoginFree', pnsWrap(l => pns().loginFree(String(l || ''))));
ipcMain.handle('pnProtect', pnsWrap((u, em, p) => pns().protect(String(u || '').slice(0, 40), String(em || '').slice(0, 200), String(p || ''))));
ipcMain.handle('pnPassword', pnsWrap((o, p) => pns().changePassword(String(o || ''), String(p || ''))));
ipcMain.handle('pnLogout', pnsWrap(() => pns().logout()));
// Entrar con Google o vincularla (con el móvil: QR de google.com/device y un código corto) y, después de entrar así, contraseña nueva
ipcMain.handle('pnGoogleStart', pnsWrap(() => pns().googleStart()));
ipcMain.handle('pnGooglePoll', pnsWrap((d, link, re) => pns().googlePoll(String(d || '').slice(0, 600), !!link, !!re)));
ipcMain.handle('pnGoogleOff', pnsWrap(() => pns().googleOff()));
// Crear la cuenta solo con Google (esa cuenta de Google aún no tenía cuenta de Playnido)
ipcMain.handle('pnGoogleCreate', pnsWrap((t, u, av, news) => pns().googleCreate(String(t || ''), String(u || '').slice(0, 40), String(av || ''), !!news)));
ipcMain.handle('pnReset', pnsWrap(p => pns().resetPassword(String(p || ''))));
// (o en este PC: la página de Google en el navegador, con el código ya copiado para pegarlo)
ipcMain.handle('pnGoogleBrowser', async (e, url, code) => {
  url = String(url || ''); code = String(code || '');
  if (!/^https:\/\/(www\.)?google\.com\/device$/.test(url) || !/^[A-Z0-9-]{4,24}$/.test(code)) return { error: 'bad' };
  try { clipboard.writeText(code); await shell.openExternal(url); return { ok: true }; } catch (err) { logErr(err); return { error: 'fail' }; }
});
ipcMain.handle('pnWebStart', async () => { const c = pns().claimStart(); await shell.openExternal(c.url); return { ok: true }; });
ipcMain.handle('pnWebCheck', pnsWrap(() => pns().claimCheck()));
ipcMain.handle('pnRename', pnsWrap(n => pns().rename(n)));
ipcMain.handle('pnAvatar', pnsWrap(u => pns().avatar(u)));
// Tus ID de PlayStation, Steam y Xbox (para saber en qué sitios tienes también agregado a un amigo de Playnido; viajan cifrados)
// Enviar (o aceptar) la solicitud de amistad en otra plataforma, siempre porque lo pulsa el usuario:
// Xbox por OpenXBL; Steam abre su ventana de «Añadir amigo» (steam://friends/add); PlayStation abre su perfil para agregarlo desde ahí
ipcMain.handle('platAdd', async (e, plat, id) => {
  id = String(id || '');
  try {
    if (plat === 'xbox') { await consoles.xboxAdd(id); return { ok: true, how: 'sent' }; }
    if (plat === 'steam' && /^\d{17}$/.test(id)) { steamShowUntil = Date.now() + 120000; extAllow(); await shell.openExternal('steam://friends/add/' + id); return { ok: true, how: 'opened' }; }
    if (plat === 'psn' && /^[A-Za-z0-9_-]{3,16}$/.test(id)) { await shell.openExternal('https://profile.playstation.com/' + encodeURIComponent(id)); return { ok: true, how: 'opened' }; }
    return { error: 'plat' };
  } catch (err) { logErr(err); return { error: 'fail', msg: err.message }; }
});
ipcMain.handle('pnPing', pnsWrap((id, plat) => pns().ping(id, plat)));
ipcMain.handle('pnPingClear', pnsWrap((from, plat) => pns().pingClear(from, plat)));
ipcMain.handle('myPlatIds', async () => { const st = consoles.status(); let psn = null; try { psn = await consoles.psnAccountId(); } catch {}
  return { psn, steam: consoles.steamId ? consoles.steamId() : null, xbox: consoles.xboxXuid ? consoles.xboxXuid() : null, names: { psn: st.psn && st.psn.user, steam: st.steam && st.steam.user, xbox: st.xbox && st.xbox.user } }; });
ipcMain.handle('pnSync', pnsWrap(s => pns().sync(s)));
// (tu biblioteca para verla en la web: «Tu biblioteca en la web: No» en tu perfil la borra del servidor)
ipcMain.handle('pnLib', pnsWrap((d, off) => pns().lib(off ? null : d, !!off)));
// (tus listas de juegos en la cuenta -Jugando, Pasados y No lo tengo-: set = lo que acabas de cambiar; off = «Tus listas en tu cuenta»; si no, subir y traer)
// Ajustes › Almacenamiento (lib/almacen.js): tus discos y lo que ocupan los juegos instalados. Contesta al momento con lo que ya sabe y lo
// nuevo lo mira detrás (la página vuelve a preguntar mientras busy)
const almacen = () => { const m = require('./lib/almacen'); m.setLog(logErr); return m; };
ipcMain.handle('storage', (e, o) => { try { return almacen().info(games || [], { force: !!(o && o.force), games: !!(o && o.games) }); } catch (err) { logErr(err); return { error: 'fail' }; } });
app.on('will-quit', () => { try { if (require.cache[require.resolve('./lib/almacen')]) require('./lib/almacen').stop(); } catch {} });
ipcMain.handle('pnMarks', pnsWrap(o => { o = o && typeof o === 'object' ? o : {}; return Array.isArray(o.set) ? pns().marksSet(o.set) : typeof o.off === 'boolean' ? pns().marksOff(o.off) : o.state ? pns().marksState() : pns().marksSync({ mk: typeof o.mk === 'number' ? o.mk : undefined, mko: o.mko === true, local: Array.isArray(o.local) ? o.local : undefined, force: !!o.force }); }));
ipcMain.handle('pnList', pnsWrap(() => pns().list()));
ipcMain.handle('pnAdd', pnsWrap(c => pns().add(c)));
ipcMain.handle('pnPlatLink', pnsWrap((p, h, n, id) => pns().platLink(String(p || ''), String(h || ''), String(n || '').slice(0, 40), String(id || ''))));
ipcMain.handle('pnPlatOff', pnsWrap(p => pns().platOff(String(p || ''))));
// Steam se vincula demostrando que es tuya: iniciando sesión en Steam en tu navegador (server/worker.js). Va la de Steam de este PC (su
// huella y su nombre) para ponerle el nombre si es la que se verifica; la app pregunta cada pocos segundos si ya está
ipcMain.handle('pnSteamStart', pnsWrap(l => { const st = consoles.status(); return pns().steamStart(consoles.steamId ? consoles.steamId() : '', st.steam && st.steam.user, String(l || '').slice(0, 5)); }));
ipcMain.handle('pnSteamPoll', pnsWrap(n => pns().steamPoll(String(n || ''))));
// (en el navegador, solo la página de nuestro servidor para eso -/steam/go/<código>-, que lleva a la de Steam)
ipcMain.handle('pnSteamBrowser', async (e, url) => {
  url = String(url || '');
  if (!url.startsWith(pns().SERVER + '/steam/go/') || !/\/steam\/go\/[a-f0-9]{32}$/.test(url)) return { error: 'bad' };
  // (11-12-2026, el usuario: «lo de vincular Steam abre en navegador normal en vez de modo para mando») en modo consola, en el navegador de
  // Playnido (el mismo de iniciar sesión en PSN, GOG o Riot: a pantalla completa, con el mando y su teclado). La seguridad es la misma:
  // Steam le confirma al servidor qué cuenta es (OpenID) y la contraseña se escribe en la página de Steam. Al acabar -la página del
  // servidor a la que vuelve Steam, /steam/cb/<código>, ya dice cómo ha ido- se cierra sola a los pocos segundos y se vuelve a Playnido,
  // que se entera con su consulta de cada 4 s. En modo escritorio, en tu navegador, como antes
  if (uiMode() === 'consola') {
    const cb = url.replace('/steam/go/', '/steam/cb/');
    let seen = 0, mine = null;
    browser.open(win, url, { watch: wc => {
      if (!wc || (mine && wc !== mine)) return;
      mine = wc;
      if (!String(wc.getURL()).startsWith(cb) || wc.isLoading()) { seen = 0; return; }
      if (!seen) { seen = Date.now(); return; }
      if (Date.now() - seen >= 2000 && browser.current() === wc) browser.close();
    } });
    return { ok: true, inApp: true };
  }
  try { await shell.openExternal(url); return { ok: true }; } catch (err) { logErr(err); return { error: 'fail' }; }
});
ipcMain.handle('pnAnswer', pnsWrap((id, a) => pns().answer(id, a)));
ipcMain.handle('pnRemove', pnsWrap(id => pns().remove(id)));
ipcMain.handle('pnDisable', pnsWrap(() => pns().disable()));
ipcMain.handle('fbSend', pnsWrap((k, b, c) => pns().feedback(k, b, c)));
ipcMain.handle('fbThreads', pnsWrap(() => pns().threads()));
ipcMain.handle('fbSeen', (e, t, n) => pns().threadSeen(t, n));
ipcMain.handle('fbReply', pnsWrap((t, b) => pns().reply(t, b)));
ipcMain.handle('openNews', (e, url) => { if (!/^https?:\/\//i.test(String(url))) return false; browser.open(win, String(url)); return true; });
ipcMain.handle('customGameAdd', (e, g) => {
  if (!g || !g.file || !fs.existsSync(g.file)) return { error: 'No encuentro ese programa' };
  const c = readJ('config.json', {}), l = lista(c.customGames);
  const id = Date.now().toString(36);
  l.push({ id, n: String(g.n || path.basename(g.file)).trim().slice(0, 80), file: g.file, args: String(g.args || ''), cwd: g.cwd || '', ...(g.noCount ? { nc: 1 } : {}) });
  c.customGames = l; writeJ('config.json', c);
  return { ok: true, key: 'custom:' + id };
});
ipcMain.handle('customGameDel', (e, key) => {
  const c = readJ('config.json', {});
  c.customGames = lista(c.customGames).filter(x => 'custom:' + x.id !== String(key));
  writeJ('config.json', c); return true;
});
const lista = v => Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : [];   // (algo que no sea una lista en config.json: como vacía)
function customGames() {
  return lista(readJ('config.json', {}).customGames).filter(g => g.file && fs.existsSync(g.file)).map(g => ({
    key: 'custom:' + g.id, store: 'custom', id: g.id, title: g.n, installed: true, custom: true, noCount: true, fpsEligible: perf.pcExecutable(g.file),
    dir: /\.(exe)$/i.test(g.file) ? path.dirname(g.file) : '',
    launch: /\.exe$/i.test(g.file) ? { exe: g.file, cwd: g.cwd || path.dirname(g.file), args: String(g.args || '').match(/"[^"]*"|\S+/g)?.map(a => a.replace(/^"|"$/g, '')) || [] } : { uri: g.file },
  }));
}
function scAdd(s) {
  if (s && s.file) {
    if (!fs.existsSync(s.file)) return { error: 'No encuentro ese programa' };
    const c = readJ('config.json', {}), l = lista(c.shortcuts), id = Date.now().toString(36);
    l.push({ id, n: String(s.n || path.basename(s.file)).trim().slice(0, 60), file: s.file, args: String(s.args || '') });
    c.shortcuts = l; writeJ('config.json', c);
    return { ok: true, id: 'sc:' + id };
  }
  let url = String(s && s.url || '').trim();
  if (!url) return { error: 'Falta la dirección' };
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  try { url = new URL(url).href; } catch { return { error: 'Esa dirección no vale' }; }
  const c = readJ('config.json', {});
  const l = lista(c.shortcuts);
  const id = Date.now().toString(36);
  const n = String(s.n || apps.hostOf(url)).replace(/\s+-\s+(Google Chrome|Microsoft Edge)$/i, '').slice(0, 60);
  l.push({ id, n, url, vfg: !!s.vfg });
  c.shortcuts = l; writeJ('config.json', c);
  return { ok: true, id: 'sc:' + id };
}
function scDel(id) {
  const c = readJ('config.json', {});
  c.shortcuts = lista(c.shortcuts).filter(x => 'sc:' + x.id !== String(id) && x.id !== String(id));
  writeJ('config.json', c);
  apps.closeApp(String(id).startsWith('sc:') ? String(id) : 'sc:' + id).catch(() => {});
  return true;
}
ipcMain.handle('scAdd', (e, s) => scAdd(s));
ipcMain.handle('scDel', (e, id) => scDel(id));
// La página de Chrome / Edge que había delante al abrir el menú rápido (para «Añadir acceso directo» → «Esta página»)
let qcPrevFg = null;
async function scCurrent() {
  const w = qcPrevFg;
  if (!w || !/\\(chrome|msedge)\.exe$/i.test(w.path || '')) return null;
  // (las ventanas de apps -Netflix, accesos directos…- no tienen barra de direcciones: solo el navegador entero)
  const ow = await apps.openWins(true).catch(() => []);
  const rec = ow.find(x => String(x.hwnd) === String(w.hwnd));
  if (rec && rec.id !== 'chrome') return null;
  let u = (await pageUrl(w.hwnd)).trim();
  if (!u || /\s/.test(u) || !/\./.test(u)) return null;
  if (!/^[a-z]+:\/\//i.test(u)) u = 'https://' + u;
  if (!/^https?:/i.test(u)) return null;
  const title = String(w.title || '').replace(/\s+-\s+(Google Chrome|Microsoft Edge)$/i, '').trim();
  return { url: u, title: title || apps.hostOf(u) };
}
function mixer(cmd) {
  return new Promise(r => {
    if (!padProc) return r(null);
    mixerWait.push(r); padSend('mixer' + (cmd ? ' ' + String(cmd).replace(/[\r\n|]/g, '') : ''));
    setTimeout(() => { const i = mixerWait.indexOf(r); if (i >= 0) { mixerWait.splice(i, 1); r(null); } }, 4000);
  });
}
function audioPids() {
  return new Promise(r => {
    if (!padProc) return r([]);
    audioWait.push(r); padSend('audio');
    setTimeout(() => { const i = audioWait.indexOf(r); if (i >= 0) { audioWait.splice(i, 1); r([]); } }, 4000);
  });
}

// ---------- el menú rápido y los FPS, encima del juego (lib/sinbordes.js): los juegos a pantalla completa exclusiva, a sin bordes ----------
const sinbordes = require('./lib/sinbordes');
const sbWait = new Map();   // («bless|excl|unexcl <hwnd>» de pad.exe → quien espera la respuesta; null si no contesta a tiempo)
const sbPad = (op, hwnd, ms) => new Promise(r => {
  if (!padProc) return r(null);
  const k = op + ' ' + hwnd, t = setTimeout(() => { if (sbWait.get(k) === f) sbWait.delete(k); r(null); }, ms), f = v => { clearTimeout(t); r(v); };
  sbWait.set(k, f); padSend(k);
});
function sbInit() {
  sinbordes.init({ readJ, writeJ, log: logErr, pad: sbPad, ok: () => !!padProc, consola: () => uiMode() === 'consola', hud: () => ['fps', 'full'].includes((readJ('config.json', {}).perf || {}).hud), busy: () => qcOpen, running: () => tracker ? [...tracker.running] : [],
    game: key => (games || []).find(g => g.key === key) || null, win: key => gameWindow(key), antiCheat: g => !!(g && g.dir && hasAntiCheat(g.dir)) });
}
// (el juego abierto al que pertenece una ventana, por su carpeta)
function gameOfPath(p) {
  const l = String(p || '').toLowerCase(); if (!l || !tracker) return null;
  const t = tracker.targets.find(x => tracker.running.has(x.key) && x.dir && x.dir.length >= 8 && l.startsWith(x.dir.toLowerCase()));
  return t ? t.key : null;
}

// ---------- menú rápido: un toque al botón central (como el centro de control de PS5) ----------
// Una ventana transparente por encima de todo (también del juego): amigos, música (Spotify), Discord, Bluetooth, wifi, volumen,
// volver al juego o cerrarlo y las apps. Otro toque la cierra y vuelve a lo de antes; mantener el botón va a Playnido.
// Se crea la primera vez que hace falta y, si no se usa en 5 minutos, se cierra (no gasta memoria mientras juegas).
let qcWin = null, qcOpen = false, qcFrom = null, qcKillT = null, qcReady = null, qcBackH = null;
let qcSeq = 0, qcPaint = null, qcView = null, qcInline = null, qcRetryAt = 0;
const qcTarget = () => qcInline ? win : qcWin;
const qcHwnd = () => qcTarget().getNativeWindowHandle().readBigUInt64LE(0);
const qcSend = (event, data) => {
  try {
    const target = qcTarget();
    if (!target || target.isDestroyed()) return;
    if (qcInline) {
      const html = event === 'qc:show' ? fs.readFileSync(path.join(__dirname, 'renderer', 'qc.html'), 'utf8') : undefined;
      target.webContents.send('qc:inline', { seq: qcInline.seq, event, data, html });
    } else target.webContents.send(event, data);
  } catch (err) { logErr(err); }
};
function qcCancelPaint() {
  if (qcPaint) qcPaint.finish(false);
}
function qcFirstFrame(view) {
  qcCancelPaint();
  return new Promise(resolve => {
    const frame = { seq: view.seq, finish(ok) {
      clearTimeout(timer);
      if (qcPaint === frame) qcPaint = null;
      resolve(ok);
    } };
    const timer = setTimeout(() => frame.finish(false), 2500);
    qcPaint = frame;
    qcSend('qc:show', { ...view.context, seq: view.seq });
  });
}
function qcBlur(me) {
  const view = qcView;
  setTimeout(() => {
    if (!view || view !== qcView || me !== qcTarget() || !qcOpen || qcPaint || me.isDestroyed() || me.isFocused()) return;
    if (Date.now() < qcKeepUntil) { qcRefocus(); return; }
    if (qcFrom === 'other') unlockGame();
    qcClose(false);
  }, 500);
}
function qcDrop(me, why) {
  if (!me || me !== qcWin) return;
  // Desvincular primero. Un «closed» tardío de la ventana rota no debe
  // cerrar la nueva ni soltar el mando durante el relevo.
  qcWin = null; qcReady = null;
  padSend('qchwnd 0');
  if (why) {
    qcRetryAt = Date.now() + 60000;
    logErr('[menú rápido] ' + why + '. Se usará la ventana de Playnido.');
  }
  if (!qcInline) qcCancelPaint();
  try { if (!me.isDestroyed()) me.destroy(); } catch {}
  if (qcOpen && !qcInline && qcView?.presented && !appQuitting) {
    qcView.presented = false;
    qcPresent(qcView).catch(logErr);
  }
}
function qcCreate() {
  const b = screen.getPrimaryDisplay().bounds;
  const me = qcWin = new BrowserWindow({ x: b.x, y: b.y, width: b.width, height: b.height, frame: false, transparent: true, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, alwaysOnTop: true, show: false, hasShadow: false, backgroundColor: '#00000000', title: 'Playnido',
    webPreferences: { preload: path.join(__dirname, 'qcpre.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false } });
  me.setAlwaysOnTop(true, 'screen-saver');
  me.webContents.on('will-navigate', e => e.preventDefault());
  me.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  pageErrLog(me.webContents, 'menú rápido');
  let done;
  qcReady = new Promise(resolve => { done = resolve; });
  const fail = why => { done(false); qcDrop(me, why); };
  me.webContents.on('render-process-gone', (_, d) => fail('Página cerrada (' + d?.reason + ', código ' + d?.exitCode + ')'));
  me.webContents.on('did-fail-load', (_, code, desc, url, main) => {
    if (main !== false && code !== -3) fail('Error de carga ' + code + ' ' + desc);
  });
  me.on('closed', () => fail(qcOpen ? 'Ventana cerrada durante la apertura' : null));
  me.on('blur', () => qcBlur(me));
  me.webContents.once('did-finish-load', () => {
    if (me !== qcWin || me.isDestroyed()) return done(false);
    padSend('qchwnd ' + qcHwnd());
    done(true);
  });
  me.loadFile(path.join(__dirname, 'renderer', 'qc.html')).catch(err => fail(String(err)));
}
function qcWarm() {
  if (appQuitting || qcInline || Date.now() < qcRetryAt || Date.now() - gpuGoneAt < 8000 || (qcWin && !qcWin.isDestroyed())) return;
  try { qcCreate(); } catch (err) {
    if (qcWin) qcDrop(qcWin, String(err));
    else { qcRetryAt = Date.now() + 60000; logErr(err); }
  }
}
function qcReleaseLater() {
  clearTimeout(qcKillT);
  qcKillT = setTimeout(() => {
    if (!qcOpen && (!ceMode || ceMode === 'web')) qcDrop(qcWin);
  }, 5 * 60e3);
}
let qcAppNow = null;   // (la de la última vez que se ha abierto el menú: «closeApp» sabe si era la de delante)
// (Twitch: la app de la página del navegador de dentro de Playnido, si es la de una -apps.js webOf-; no YouTube para teles, ni la tienda)
function insideWeb() { if (!browser.isOpen() || browser.isTv()) return null; try { return apps.webOf(browser.current().getURL()); } catch { return null; } }
async function qcAppCtx() {
  try {
    const fg = qcPrevFg, fgH = fg && fg.hwnd ? String(fg.hwnd) : '';
    const fgCe = !!fg && /\\ConsoleEnhancer(Engine)?\.exe$/i.test(fg.path || '');
    if (browser.isTv() && !apps.insideAway() && (qcFrom === 'playnido' || (webVfg && webVfg.inside && (fgCe || fgH === String(browser.vfgHwnd() || '')))))
      return { id: 'youtube', n: 'YouTube', inside: true, front: true, yt: true };
    const iw = qcFrom === 'playnido' && !apps.insideAway() ? insideWeb() : null;
    if (iw) return { id: iw.id, n: iw.n, inside: true, front: true };
    const ow = await apps.openWins(true).catch(() => []);
    let a = fgH ? ow.find(x => String(x.hwnd) === fgH) : null;
    // (con la imagen mejorada puesta en una app, delante está la consola: la app es la que captura)
    if (!a && fgCe && ceMode === 'web' && webVfg && !webVfg.inside) a = ow.find(x => String(x.hwnd) === String(webVfg.hwnd));
    // (Spotify abierto por su cuenta: por su programa)
    if (!a && fg && !fgCe && qcFrom === 'other') { const id = await apps.frontApp(fgH, fg.pid).catch(() => null), i = id && apps.info(id); if (i) a = { id, n: i.n, hwnd: fgH }; }
    if (a) return { id: a.id, n: a.n, hwnd: String(a.hwnd || ''), min: !!a.min, front: true, yt: a.id === 'youtube', vfgOk: apps.vfgOk(a.id) };
    const last = ow.filter(x => !(x.id === 'youtube' && browser.isTv())).sort((x, y) => (y.last || 0) - (x.last || 0))[0];
    return last ? { id: last.id, n: last.n, hwnd: String(last.hwnd || ''), min: !!last.min, front: false } : null;
  } catch (err) { logErr(err); return null; }
}
async function qcContext() {
  const running = tracker ? [...tracker.running] : [];
  const gl = running.map(k => { const g = (games || []).find(x => x.key === k) || {}; return { key: k, title: g.title || 'Juego', tile: g.tile || null, hero: g.hero || null }; });
  const ceOn = await qcCeRunning();
  const c = readJ('config.json', {});
  const openApps = (await apps.openWins().catch(() => [])).length;
  // (desk: modo escritorio -la tarjeta Apagar dice «Cerrar Playnido» en vez de «Volver a Windows»-; discordBg: Discord de fondo al encender)
  return { desk: uiMode() === 'escritorio', discordBg: c.discordBg === true, bg: qcFrom === 'other' ? qcBg : null, appPad: c.appPad !== false, ask: qcAskCur ? qcAskCur.q : null, card: qcCard, displays: screen.getAllDisplays().length, openApps, app: (qcAppNow = await qcAppCtx()), games: gl, ce: ceOn, ceMode, from: qcFrom, friends: friendsCache ? friendsCache.list : null, hasFriends: consoles.has('psn') || consoles.has('steam') || consoles.has('xbox') || consoles.has('nsf'), lang: c.lang || null, webApp: ceOn ? null : await apps.vfgApp().catch(() => null), vfg: cePath ? await (async () => { const a = await apps.browserApp().catch(() => null); if (vfgLastErr === VFG_DRM && !(a && a.hwnd && await Promise.race([vfgPageDrm(a.hwnd), sleep(600).then(() => true)]))) vfgLastErr = ''; return { on: a ? apps.wantsVfg(a.id) : webVfgWanted(), app: a, err: vfgLastErr, prot: vfgLastErr === VFG_DRM, paused: vfgGamePause && !!gameNow() }; })() : null };
}
let qcCard = null;   // (una tarjeta concreta: Ajustes → Wi‑Fi / Sonido)
const escHtml = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Una pregunta en el menú rápido (encima de todo, también de un juego; se contesta con el mando). { title, text (HTML), opts: [[valor, texto, icono]] }
// → el valor elegido, o null si se cierra sin contestar o en 45 s
let qcAskCur = null;
function qcAsk(q) {
  return new Promise(r => {
    if (qcAskCur) qcAskCur.done(null);
    const me = { q, done: v => { if (qcAskCur !== me) return; qcAskCur = null; clearTimeout(me.t); r(v); } };
    me.t = setTimeout(() => { me.done(null); if (qcOpen) qcClose(true); }, 45000);
    qcAskCur = me;
    qcShow().catch(err => { logErr(err); me.done(null); });
  });
}
let qcKeepUntil = 0;   // (hasta cuándo el menú no se cierra al perder el foco: lo ha quitado él mismo)
let qcBg = null;   // (un juego a pantalla completa exclusiva que no se deja pasar a sin bordes: su imagen, detrás del menú)
function qcRefocus() {
  const target = qcTarget();
  try {
    if (!qcOpen || qcPaint || !target || target.isDestroyed() || !target.isVisible()) return;
    target.moveTop(); padSend('fronth ' + qcHwnd()); target.focus();
    if (qcInline) qcSend('focus');
  } catch (err) { logErr(err); }
}
async function qcPresent(view) {
  const active = () => qcOpen && qcView === view && qcSeq === view.seq;
  if (!active()) return;
  const menu = qcWin;
  if (menu) {
    try {
      const loaded = await Promise.race([qcReady, sleep(3000).then(() => false)]);
      if (!active()) return;
      if (!loaded || menu !== qcWin || menu.isDestroyed()) throw new Error('No terminó de cargar');
      if (!await qcFirstFrame(view)) throw new Error('No llegó a dibujarse');
      if (!active()) return;
      if (menu !== qcWin || menu.isDestroyed()) throw new Error('Ventana perdida');
      menu.setOpacity(1);
    } catch (err) {
      if (!active()) return;
      qcDrop(menu, String(err));
    }
  }
  if (!active()) return;
  if (!qcWin) {
    try {
      if (!win || win.isDestroyed() || win.webContents.isCrashed()) throw new Error('Sin ventana de Playnido');
      qcInline = { seq: view.seq, top: win.isAlwaysOnTop(), minimized: win.isMinimized(), visible: win.isVisible() };
      win.webContents.setBackgroundThrottling(false);
      if (!await qcFirstFrame(view)) throw new Error('El menú integrado no llegó a dibujarse');
      if (!active()) return;
      logErr('[menú rápido] Abierto en la ventana principal');
    } catch (err) {
      if (!active()) return;
      logErr(err);
      qcClose(true, true);
      return;
    }
  }
  if (!active()) return;
  view.presented = true;
  qcKeepUntil = Date.now() + 1500;
  if (!view.locked && qcFrom === 'other') { view.locked = true; lockGame().catch(logErr); }
  qcRefocus();
  friendsGet(60e3, true).then(r => { if (active()) qcSend('qc:friends', r.list); }).catch(() => {});
}
async function qcShow(card, capNotice = null) {
  if (qcOpen) {
    if (capNotice) qcSend('qc:capNotice', capNotice);
    qcRefocus(); return;
  }
  const seq = ++qcSeq;
  clearTimeout(qcKillT);
  qcWarm();
  const front = win && !win.isDestroyed() && win.isFocused() && win.isVisible() && !win.isMinimized();
  const fg = front ? null : await Promise.race([ww.fg().catch(() => null), sleep(400).then(() => null)]);
  if (seq !== qcSeq) return;
  const consoleFront = !front && ceMode !== 'web' && (/\\ConsoleEnhancer(Engine)?\.exe$/i.test(fg?.path || '') || (!fg?.path && !!ceMode));
  if (capNotice?.target && !consoleFront) return;
  qcPrevFg = fg;
  qcCard = card || (consoleFront ? 'ce' : null);
  qcFrom = front ? 'playnido' : 'other'; qcBackH = null;
  qcBg = null;
  if (!front && !consoleFront && fg?.hwnd) {
    const k = gameOfPath(fg.path);
    if (k && await Promise.race([sinbordes.excl(k, fg.hwnd), sleep(6000).then(() => false)]).catch(() => true) === false) {
      if (seq !== qcSeq) return;
      const g = (games || []).find(x => x.key === k);
      if (g && padProc) qcBg = { title: g.title, hero: g.hero || g.tile || null };
    }
  }
  if (seq !== qcSeq) return;
  try {
    if (qcWin) {
      let d = screen.getAllDisplays().length < 2 ? screen.getPrimaryDisplay() : front ? playnidoDisplay() : null;
      if (!d && fg?.hwnd) { const i = await Promise.race([ww.mon(fg.hwnd).catch(() => -1), sleep(300).then(() => -1)]); d = sortedDisplays()[i] || null; }
      if (!d) d = playnidoDisplay();
      if (seq !== qcSeq) return;
      if (qcWin) {
        const b = d.bounds, cur = qcWin.getBounds();
        if (cur.x !== b.x || cur.y !== b.y || cur.width !== b.width || cur.height !== b.height) { qcWin.setBounds(b); qcWin.setBounds(b); }
      }
    }
  } catch (err) { logErr(err); }
  if (seq !== qcSeq) return;
  const view = qcView = { seq, presented: false, locked: false, context: null };
  qcOpen = true; qcKeepUntil = Date.now() + 1500;
  padSend('qcopen 1'); perf.qcOpen(true);
  try {
    // Si los ayudantes de Windows tampoco arrancan bajo presión de memoria,
    // la ficha de la capturadora sigue comunicándose directamente con el motor.
    const minimal = () => ({ ce: true, ceMode, card: qcCard || 'ce', from: qcFrom,
      ask: qcAskCur?.q || null, games: [], friends: friendsCache?.list || null });
    view.context = await Promise.race([
      qcContext().catch(err => { if (!consoleFront) throw err; logErr(err); return minimal(); }),
      sleep(consoleFront ? 650 : 5000).then(() => {
        if (consoleFront) return minimal();
        throw new Error('El menú rápido no terminó de cargar');
      })
    ]);
    if (seq !== qcSeq) return;
    if (capNotice) view.context.capNotice = capNotice;
    await qcPresent(view);
  } catch (err) {
    if (seq === qcSeq) { logErr(err); qcClose(true, true); }
  }
}
let qcProfileWrite = null;
// Una comprobación local evita lanzar tasklist al abrir la tarjeta, al
// bloquear el juego y por cada movimiento del mando dentro del perfil.
// Para una consola iniciada fuera de Playnido se conserva la detección normal.
function qcCeRunning() {
  const pid = ceProc?.pid || (pre?.shown && pre.pid);
  if (ceMode && pid && pidAlive(pid)) return true;
  return ceRunning();
}
let qcProfilePending = null;
let qcProfileRetry = null;
async function qcCap(a) {
  const gen = ceGen;
  while (qcProfileWrite) {
    if (gen !== ceGen) return { e: null, off: true };
    if (a.op === 'estado' && qcProfilePending?.gen === gen)
      return { e: qcProfilePending.e, globales: ce.globales() };
    await qcProfileWrite.catch(() => {});
  }
  if (gen !== ceGen) return { e: null, off: true };
  const task = qcCapRequest(a);
  qcProfileWrite = task;
  try { return await task; }
  finally { if (qcProfileWrite === task) { qcProfileWrite = null; qcProfilePending = null; } }
}
async function qcCapRequest(a) {
  const applying = a.op === 'set' && Array.isArray(a.pares) && a.pares.length > 0;
  if (applying && qcOpen) {
    qcClose(true, true);
    if (qcWin && !qcWin.isDestroyed()) qcWin.hide();
  }
  const seq = qcSeq, session = ceGen;
  if (applying) {
    // Incluso antes del primer acuse, reabrir el panel no necesita esperar
    // al relevo completo y tampoco debe escribir una segunda orden.
    qcProfilePending = { gen: session, e: { fuente: ceMode, res: 'aplicando' } };
    qcProfileRetry = null;
  }
  function failed(reason) {
    if (!applying || session !== ceGen || !ceMode || ceMode === 'web') return;
    const notice = { error: reason, retry: a.pares.slice(0, 40) };
    if (seq === qcSeq && !qcOpen) qcShow('ce', notice).catch(logErr);
    else if (qcOpen) {
      // Si el jugador volvió por su cuenta, entregar el aviso al refrescar
      // ese mismo panel. Nunca robar el foco ni llevarlo al siguiente juego.
      qcProfileRetry = { session, seq: qcSeq, juego: qcProfilePending?.e.juego, notice };
    }
  }
  try {
    if (!(await qcCeRunning()) || ceMode === 'web' || session !== ceGen) return { e: null, off: true };
    if (a.op === 'global') return { globales: ce.globalSet(String(a.id), String(a.v)) };
    // (el botón PS de la PS5 -Inicio, Centro de control-: lo manda la consola; el menú se cierra y vuelve la imagen)
    if (a.op === 'boton') {
      const e = await ce.espera(ce.orden([['boton', String(a.id)]]), 2500);
      if (e && /^ok/.test(e.res)) setTimeout(() => { if (qcOpen) qcClose(true); }, 150);
      return { e, globales: ce.globales() };
    }
    const pares = (a.op === 'set' || a.op === 'probar') && Array.isArray(a.pares) ? a.pares.slice(0, 40).map(p => [String(p[0]), String(p[1])]) : [];
    const n = ce.orden(pares, a.op === 'probar');
    const e = await ce.espera(n, applying ? 6000 : 1600, pending => {
      if (applying && session === ceGen) qcProfilePending = { gen: session, e: pending };
    }, () => session === ceGen);
    if (session !== ceGen || e?.res === 'cancelado') return { e: null, off: true };
    if (qcProfileRetry && e && !applying) {
      const prev = qcProfileRetry;
      qcProfileRetry = null;
      if (a.op === 'estado' && prev.seq === qcSeq && session === prev.session && !e.enMenu &&
          prev.juego != null && e.juego === prev.juego)
        return { e, restore: prev.notice, globales: ce.globales() };
    }
    if (applying && !/^(?:ok|sin cambios)/.test(e?.res || ''))
      failed(e?.res?.replace(/^(no|espera):\s*/, '') || 'La consola no ha confirmado los cambios. Revisa el perfil.');
    return { e, globales: ce.globales() };
  } catch (err) { logErr(err); failed(String(err?.message || err)); return { error: String(err && err.message || err) }; }
}
function qcClose(back, fast) {
  ++qcSeq;
  if (!qcOpen) return;
  qcCancelPaint();
  qcOpen = false;
  qcView = null;
  if (qcAskCur) { const c = qcAskCur; setTimeout(() => c.done(null), 0); }
  padSend('qcopen 0'); perf.qcOpen(false);
  qcSend('qc:hide');
  const host = qcInline;
  qcInline = null;
  if (host) {
    padSend('qchwnd 0');
    try {
      if (win && !win.isDestroyed()) {
        win.setAlwaysOnTop(host.top, 'screen-saver');
        win.webContents.setBackgroundThrottling(!!dormant);
        if (back && qcFrom === 'other') {
          if (!host.visible) win.hide();
          else if (host.minimized) win.minimize();
        }
      }
    } catch (err) { logErr(err); }
  } else {
    const menu = qcWin;
    setTimeout(() => { try { if (menu && menu === qcWin && !menu.isDestroyed() && !qcOpen) menu.hide(); } catch {} }, fast ? 0 : 170);
  }
  if (back) { if (qcFrom !== 'playnido') unlockGame(); padSend(qcFrom === 'playnido' ? 'front' : qcBackH ? 'backh ' + qcBackH : 'back'); }
  qcBackH = null;
  qcReleaseLater();
}
async function gameWindow(key) {
  const t = tracker && tracker.targets.find(x => x.key === key);
  if (!t || !t.dir) return null;
  const d = t.dir.toLowerCase();
  const all = (await ww.list()).filter(w => w.path && w.path.toLowerCase().startsWith(d));
  const l = all.filter(w => !w.min && w.w > 200 && w.h > 150);
  // (10-12-2026, Dark Souls III: a pantalla completa exclusiva se minimiza solo al salir el menú rápido -156x24-; su ventana también vale:
  // pad.exe la restaura al ponerla delante)
  return l.sort((a, b) => b.w * b.h - a.w * a.h)[0] || all.find(w => w.min && String(w.title || '').trim()) || null;
}
// (12-12-2026, el usuario: «Al cerrar Discord o cualquier app no reabras el juego xd, simplemente cambia el foco a la pantalla del juego otra
// vez») con un juego abierto, cerrar (o minimizar) una app vuelve a la ventana del juego tal cual, con el foco: pad.exe «backh» (la restaura si
// se había minimizado; si no vuelve, «back no» → backFailed: Playnido con su menú). Antes se quedaba Playnido delante con «Jugar» elegido y
// ese botón volvía a abrir el juego. Nunca se abre otra vez: sin ventana del juego → false (y quien llama hace lo de antes).
// key: ese juego; sin key, el primero abierto que tenga ventana
async function gameBack(key) {
  if (!tracker || !tracker.running.size) return null;
  for (const k of key ? [key] : [...tracker.running]) {
    if (!tracker.running.has(k)) continue;
    const w = await gameWindow(k).catch(() => null);
    if (!w) continue;
    unlockGame();
    padSend('backh ' + w.hwnd); if (!w.min) ww.front(w.hwnd).catch(() => {});
    if (uiMode() === 'consola') dormantOn('juego').catch(logErr);   // (como al volver con «Volver al juego»: Playnido detrás y quieto)
    return w;
  }
  return null;
}
// La ventana del juego abierto, sin ponerla delante (¿hay adónde volver?)
async function gameWinAny() {
  for (const k of tracker ? [...tracker.running] : []) { const w = await gameWindow(k).catch(() => null); if (w) return w; }
  return null;
}
// (la «X» de una app de Playnido -Discord- o su Alt+F4 con ella delante: Windows pondría delante otra ventana de Playnido)
// (12-12-2026, el usuario, con 2 pantallas: al cerrar Discord se quedaba todo «bloqueado») sin juego al que volver, Playnido delante a
// propósito: con la app en la otra pantalla, Windows no siempre se lo daba (y sin el foco, el mando no hace nada en Playnido)
function appGoneBack() {
  if (uiMode() !== 'consola' || qcOpen) return;
  gameBack().then(w => { if (!w && !qcOpen && win && !win.isDestroyed() && !win.isFocused()) { bringBack(true); padSend('front'); } }).catch(logErr);
}
ipcMain.handle('gameFront', async (e, key) => !!(await gameBack(String(key || '')).catch(() => null)));
const VK = { play: 0xB3, next: 0xB0, prev: 0xB1, volUp: 0xAF, volDown: 0xAE, mute: 0xAD };
// (11-12-2026, el usuario: «los atajos de donde pone música de pasar canción y eso no funcionan») anterior / reproducir / siguiente van a la
// sesión multimedia de Windows de la app que suena (pad.exe, Consola.cs: como el panel multimedia de Windows), y la tarjeta enseña lo que
// suena de verdad: { app, id, status: Playing|Paused|Stopped…, title, artist, how }. Sin pad.exe, la tecla multimedia de antes
let mediaWait = [];
const MEDIA_APPS = [[/spotify/i, 'Spotify'], [/msedge|microsoftedge/i, 'Edge'], [/chrome/i, 'Chrome'], [/firefox|308046B0AF4A39CB/i, 'Firefox'],
  [/brave/i, 'Brave'], [/opera/i, 'Opera'], [/vivaldi/i, 'Vivaldi'], [/zunemusic|zunevideo|mediaplayer/i, 'Reproductor multimedia'], [/discord/i, 'Discord'],
  [/playnido|electron/i, 'Playnido'], [/vlc/i, 'VLC'], [/applemusic|itunes/i, 'Apple Music'], [/deezer/i, 'Deezer'], [/tidal/i, 'TIDAL'],
  [/amazonmusic/i, 'Amazon Music'], [/youtube/i, 'YouTube'], [/twitch/i, 'Twitch'], [/foobar/i, 'foobar2000'], [/aimp/i, 'AIMP']];
function mediaName(id) {
  if (!id) return '';
  for (const [rx, n] of MEDIA_APPS) if (rx.test(id)) return n;
  // (un AUMID de la Store -Empresa.App_xxxx!App- o un programa -App.exe-: lo legible)
  const s = String(id).replace(/^.*!/, '').replace(/_[a-z0-9]{13}$/i, '').replace(/\.exe$/i, '').split(/[.\\/]/).pop();
  return s.length > 1 && s.length < 40 ? s : '';
}
function mediaMsg(b64) {
  let s = ''; try { s = Buffer.from(b64, 'base64').toString('utf8'); } catch {}
  const [id, status, title, artist, how] = s.split('\x1f');
  const f = mediaWait.shift();
  if (f) f({ app: mediaName(id), id: id || '', status: status || '', title: title || '', artist: artist || '', how: how || '' });
}
const padMedia = cmd => new Promise(res => {
  if (!padProc) return res(null);
  const done = st => { clearTimeout(t); res(st); };
  const t = setTimeout(() => { mediaWait = mediaWait.filter(f => f !== done); res(null); }, cmd ? 7000 : 5000);
  mediaWait.push(done);
  padSend('media' + (cmd ? ' ' + cmd : ''));
});
ipcMain.handle('qc', async (e, cmd, a, hostSeq) => {
  const target = qcTarget();
  if (!target || target.isDestroyed() || e.sender !== target.webContents || e.senderFrame !== target.webContents.mainFrame) return null;
  if (qcInline && (!qcOpen || hostSeq !== qcInline.seq || hostSeq !== qcSeq)) return null;
  switch (cmd) {
    case 'mounted': {
      const frame = qcPaint;
      if (!qcOpen || !frame || a !== frame.seq) return false;
      // Oculta, Chromium puede limitar requestAnimationFrame a 1 Hz. Dejar
      // que componga sin mostrar el fondo de la ventana ni quitar el foco.
      if (qcInline) {
        if (win.isMinimized()) win.restore();
        if (!win.isVisible()) win.showInactive();
        win.setAlwaysOnTop(true, 'screen-saver');
        win.moveTop();
        padSend('qchwnd ' + qcHwnd());
      } else {
        qcWin.setOpacity(0);
        qcWin.showInactive();
      }
      return true;
    }
    case 'painted':
      if (qcOpen && qcPaint && a === qcPaint.seq) qcPaint.finish(true);
      return true;
    case 'ctx': return qcContext();
    case 'close': qcClose(true); return true;
    case 'home': qcClose(false, true); padSend('home'); return true;
    // (13-12-2026, el usuario: «añade en el menú rápido una sección con los botones de apagado») lo de la pestaña Apagar, ya confirmado en el
    // menú con el mando: suspender, reiniciar, apagar y cerrar Playnido (en modo consola, con el escritorio de Windows: quitToDesktop)
    // (13-12-2026, el usuario: «se te ha olvidado añadir el modo reposo que tenemos en las opciones de apagado en el menú rápido») Reposo: Playnido
    // delante y su reposo (pantalla apagada; cualquier botón la vuelve), como el de su pestaña Apagar
    case 'rescue': qcClose(false, true); rescueAt = Date.now(); try { if (win && !win.isDestroyed()) { win.show(); bringBack(true); padSend('front'); } } catch {} send('uiRescue'); logErr('[rescate] menú rápido'); return true;
    case 'reposo': qcClose(false, true); bringBack(); padSend('front'); logErr('[menú rápido] reposo'); setTimeout(() => send('ceOff', 'reposo'), 400); return true;
    case 'power': { if (!['suspender', 'reiniciar', 'apagar'].includes(a)) return false; qcClose(true); logErr(`[menú rápido] ${a}`); return powerRun(a); }
    case 'quit': qcClose(false, true); logErr('[menú rápido] cerrar Playnido'); quitToDesktop(); return true;
    case 'resume': {
      const w = a ? await gameWindow(a) : null;
      unlockGame();
      qcClose(!w);
      // (10-12-2026, Dark Souls III) «backh»: pad.exe la restaura si se ha minimizado y avisa si no vuelve (Playnido delante: backFailed)
      if (w) { padSend('backh ' + w.hwnd); if (!w.min) ww.front(w.hwnd); }
      return true;
    }
    // (12-12-2026: Playnido delante ya, con «Cerrando…», en vez de dejar el juego a medio cerrar a la vista)
    case 'closeGame': { qcClose(false, true); const p = closeGameKey(a); bringBack(); padSend('front'); const ok = await p; if (!ok) gameBack(a).catch(logErr); return ok; }
    case 'closeCe': {
      qcClose(false, true); unlockGame();
      if (ceMode !== 'web') { send('closing', { key: '_ce' }); try { await ceQuit(); } finally { send('closing', { key: '_ce', done: true, ok: true }); } return true; }
      // («Quitar la mejora»: con la pantalla de carga de Playnido encima hasta que la app vuelve a estar a pantalla completa, como en vfgSet)
      const cur = await apps.browserApp().catch(() => null);
      vfgCover(cur ? cur.n : '', true, 'Volviendo a la app');
      try {
        await ceQuit();
        if (cur && !cur.inside && cur.hwnd) {
          padSend('fronth ' + cur.hwnd); await ww.front(cur.hwnd).catch(() => {}); await sleep(400);
          const w = (await ww.list().catch(() => [])).find(x => String(x.hwnd) === String(cur.hwnd)), sc = screen.getPrimaryDisplay().bounds;
          if (uiMode() === 'consola' && w && !(w.w >= sc.width - 2 && w.h >= sc.height - 2)) { await ww.key('f11').catch(() => {}); await sleep(450); }
        } else await sleep(300);
      } finally {
        vfgUncover(true);
        if (cur && !cur.inside && cur.hwnd) { padSend('fronth ' + cur.hwnd); ww.front(cur.hwnd).catch(() => {}); }
      }
      return true;
    }
    case 'friends': return (await friendsGet(a ? 0 : 60e3, true)).list;
    case 'key': if ((a === 'play' || a === 'next' || a === 'prev') && padProc) return (await padMedia(a)) || true; if (VK[a]) padSend('key ' + VK[a]); return true;
    case 'media': return padMedia('');   // (qué suena: la tarjeta de música)
    // (el usuario: "lo del sonido del menú rápido no va": las teclas de volumen simuladas no le llegaban a Windows; ahora el volumen
    // se pone de verdad, con su número)
    case 'vol': return volume(a);
    case 'mixer': {
      const l = await mixer(a);
      if (!l) return null;
      // (Playnido, por su nombre; lo de Windows que no es una app -el servicio de sonido-, fuera)
      const me = path.basename(process.execPath, '.exe').toLowerCase();
      // (13-12-2026) un juego abierto, con su nombre y su imagen (no el del .exe): su programa está en la carpeta del juego (tracker.paths)
      const run = tracker ? tracker.targets.filter(t => tracker.running.has(t.key)) : [], paths = (tracker && tracker.paths) || [];
      const gameOf = n => { const p = paths.find(q => q.endsWith('\\' + n.toLowerCase() + '.exe')), t = p && run.find(u => p.startsWith(u.dir)), g = t && (games || []).find(x => x.key === t.key); return g ? { game: g.title, tile: g.tile || null } : null; };
      return l.filter(x => !/^(audiodg|svchost|system)$/i.test(x.n)).map(x => x.n.toLowerCase() === me ? { ...x, title: 'Playnido' } : { ...x, ...(gameOf(x.n) || {}) })
        .sort((x, y) => (y.on - x.on) || x.title.localeCompare(y.title));
    }
    case 'apps': return apps.list();
    case 'app': {
      // («app|<id>|<pantalla>»: en esa pantalla; sin pantalla, donde está Playnido)
      const [id, d] = String(a).split('|');
      qcClose(false, true); return apps.open(id, null, { display: d === undefined || d === '' ? null : +d });
    }
    // (al abrir una app con varias pantallas, se pregunta en cuál: las pantallas y si la app ya está abierta o va dentro de Playnido)
    case 'appWhere': return appWhere(String(a));
    case 'scCurrent': return scCurrent();
    case 'scAdd': return scAdd(a);
    // (tarjeta «Ventanas»: ir a una ventana -el mando pasa a manejarla-, minimizarla o pasarla a otra pantalla)
    case 'winFront': { const h = await refHwnd(String(a)); if (!h) return { error: 'No encuentro su ventana' }; qcClose(false, true); unlockGame(); await winGo(h); return { ok: true }; }
    // (el usuario: «si le doy a minimizar en lo de ventanas no hagas que se salga de esa sección, igual quiero seguir configurando»)
    case 'winMin': { const h = await refHwnd(String(a)); if (!h) return { error: 'No encuentro su ventana' }; qcKeepUntil = Date.now() + 2500; await ww.minimize(h); await sleep(150); qcRefocus(); return screensList(); }
    case 'refocus': qcRefocus(); return true;
    case 'cap': return qcCap(a || {});   // (los ajustes de la consola abierta: renderer/qc-captura.js)
    case 'askAnswer': { const c = qcAskCur; qcClose(true); if (c) c.done(a == null ? null : String(a)); return true; }
    // (rendimiento del juego, como en la Steam Deck: límite de FPS y contador; lib/perf.js)
    case 'perf': return perf.info(String(a || ''));
    case 'perfLimit': return perf.stepLimit(String(a && a.key || ''), a && a.dir);
    case 'perfHud': return perf.setHud(a);
    case 'perfPerm': return perf.permFps();   // (el permiso de Windows para contar FPS: lib/perf.js)
    case 'fpsObj': return fpsobj.ipc(String(a && a.op || ''), a && a.a);   // (FPS objetivo en la tarjeta del juego: lo puesto y quitarlo)
    // (10-12-2026, el usuario: «al cerrar una app tipo Netflix y volver al launcher no se mueve nada con el mando») si era la de delante al abrir
    // el menú, al cerrarlo se vuelve a Playnido (antes se pedía volver a la app ya cerrada y el foco se quedaba en el menú escondido)
    case 'closeApp': {
      const id = String(a), prev = qcPrevFg && String(qcPrevFg.hwnd);
      const was = !!(qcAppNow && qcAppNow.front && qcAppNow.id === id) || (prev ? (await apps.openWins(true).catch(() => [])).some(x => x.id === id && String(x.hwnd) === prev) : false);
      await apps.closeApp(id);
      // (o si la de delante ya no está; listx: también las ventanas sin título, como la de algún juego)
      // (11-12-2026, el usuario: «le he dado a cerrar Discord y no sé por qué se ha salido del juego también al menú del launcher») con un juego
      // abierto que no es lo que se cierra, se vuelve a él aunque su ventana no salga en la lista (a pantalla completa exclusiva se minimiza al
      // salir el menú, o la cambia): solo se va a Playnido si lo cerrado era lo de delante o ya no queda ningún juego con ventana
      if (qcFrom === 'other' && prev && !was) {
        const run = tracker ? [...tracker.running] : [];
        const gw = run.length ? (await Promise.all(run.map(k => gameWindow(k).catch(() => null)))).find(Boolean) : null;
        if (gw) { if (String(gw.hwnd) !== prev) qcPrevFg = Object.assign({}, qcPrevFg, { hwnd: gw.hwnd }); return true; }
      }
      // (12-12-2026, el usuario: «Al cerrar Discord o cualquier app no reabras el juego xd, simplemente cambia el foco a la pantalla del juego
      // otra vez») lo cerrado era lo de delante y hay un juego abierto con ventana: al cerrar el menú se vuelve a esa ventana (qcBackH), no a
      // Playnido
      if (qcFrom === 'other' && prev && was) { const gw = await gameWinAny(); if (gw) { qcBackH = String(gw.hwnd); return true; } }
      if (qcFrom === 'other' && prev && (was ||!(await ww.listx().catch(() => [{ hwnd: prev }])).some(w => String(w.hwnd) === prev))) qcFrom = 'playnido';
      return true;
    }
    // (la tarjeta de la app de delante: minimizarla o cerrarla deja Playnido delante, con el mando)
    // (12-12-2026, el usuario: «Al cerrar Discord o cualquier app no reabras el juego xd, simplemente cambia el foco a la pantalla del juego
    // otra vez») con un juego abierto, delante se pone el juego (gameBack), antes de quitar la app para que no se vea nada entre medias; sin
    // juego, o si su ventana ya no está, Playnido como antes
    case 'appMin': case 'appClose': {
      const [id, hw] = String(a || '').split('|'); if (!id) return false;
      qcClose(false, true);
      const toGame = await gameBack().catch(() => null);
      if (!toGame) { bringBack(true); padSend('front'); }
      if (cmd === 'appMin') { let h = await refHwnd('app:' + id); if (!h && hw && (await ww.list().catch(() => [])).some(w => String(w.hwnd) === hw)) h = hw; if (h) await ww.minimize(h).catch(() => {}); }
      else if (id === 'youtube' && browser.isTv()) browser.close();   // (con la imagen mejorada puesta, la consola se cierra sola: webVfgStart)
      else if ((insideWeb() || {}).id === id) browser.close();   // (Twitch, dentro de Playnido)
      else await apps.closeApp(id).catch(logErr);
      if (!toGame && win && !win.isDestroyed() && !win.isFocused()) padSend('front');
      return true;
    }
    // (Mejorar la imagen de la app de navegador: la consola con su VFG y escalado encima de ella)
    case 'webVfg': { const w = await apps.vfgApp().catch(() => null); if (!w) return false; qcClose(false, true); unlockGame(); return webVfgStart(w.hwnd, w.n); }
    // (tarjeta «Imagen»: activar o quitar la mejora encima de la app abierta, sin cerrarla)
    case 'vfgSet': {
      const on = !!a, cur = await apps.browserApp().catch(() => null);
      vfgPref(cur ? cur.id : 'youtube', on);
      vfgLastErr = '';
      // (Chrome: la página en la que está, para volver a ella si hay que abrirlo con otros ajustes)
      const url = on && cur && cur.id === 'chrome' && !cur.vfg && cur.hwnd ? await scCurrent().then(x => (x && x.url) || '', () => '') : '';
      if (url && apps.drmUrl(url)) { vfgPref('chrome', false); vfgLastErr = VFG_DRM; qcClose(false, true); setTimeout(() => qcShow('webvfg').catch(logErr), 500); return false; }
      qcClose(false, true); unlockGame();
      // (el usuario: «al desactivar imagen mejorada disimúlalo poniendo una pantalla de carga: no debería verse la ventana empequeñecerse y
      // luego agrandarse») la pantalla de carga de Playnido encima mientras la consola se cierra y la app vuelve a pantalla completa
      const covered = !on && ceMode === 'web';
      if (covered) { vfgCover(cur ? cur.n : '', true, 'Volviendo a la app'); await ceQuit(); }
      // (el usuario: "si estoy viendo un vídeo y lo activo no quiero que se cierre") la app no se vuelve a abrir: solo se abre o se cierra
      // la consola encima. YouTube (dentro de Playnido) y las apps que ya se abrieron preparadas para la mejora, siempre así
      if (!on) {
        try {
          if (cur && !cur.inside && cur.hwnd) {
            // (la app sigue donde estaba; a pantalla completa otra vez, que la consola la había puesto a su tamaño de captura)
            padSend('fronth ' + cur.hwnd); await ww.front(cur.hwnd).catch(() => {}); await sleep(400);
            const w = (await ww.list().catch(() => [])).find(x => String(x.hwnd) === String(cur.hwnd)), sc = screen.getPrimaryDisplay().bounds;
            if (w && cur.id === 'chrome') { await ww.maximize(cur.hwnd).catch(() => {}); await sleep(450); }   // (Chrome entero: con sus pestañas)
            else if (w && !(w.w >= sc.width - 2 && w.h >= sc.height - 2)) { await ww.key('f11').catch(() => {}); await sleep(450); }
          } else if (cur && cur.inside) { browser.vfgAttach(); bringBack(); padSend('front'); await sleep(300); }
          else padSend('back');
        } finally {
          if (covered) { vfgUncover(true); if (cur && !cur.inside && cur.hwnd) { padSend('fronth ' + cur.hwnd); ww.front(cur.hwnd).catch(() => {}); } }
        }
        return true;
      }
      // (el usuario: «al darle a mejorar imagen en las apps ni funciona y se cierra el menú rápido») si no se puede, el menú vuelve con el porqué
      if (cur && cur.hwnd && (cur.inside || cur.vfg)) {
        if (!cur.inside) { padSend('fronth ' + cur.hwnd); await ww.front(cur.hwnd).catch(() => {}); }
        const ok = await webVfgStart(cur.hwnd, cur.n);
        if (!ok && vfgLastErr !== 'desactivada mientras juegas') setTimeout(() => qcShow('webvfg').catch(logErr), 600);
        return ok;
      }
      // (Chrome o un acceso directo abiertos sin la mejora: su navegador tiene que abrirse con otros ajustes para que la consola vea el
      // vídeo, así que esos sí se vuelven a abrir. Netflix, DAZN… -con DRM, lib/apps.js DRM_PROTEGIDO- no la llevan: reopen solo las pone delante)
      if (cur) { await apps.reopen(cur.id, url).catch(logErr); if (vfgLastErr && vfgLastErr !== 'desactivada mientras juegas') setTimeout(() => qcShow('webvfg').catch(logErr), 600); } else padSend('back');
      return true;
    }
    case 'quick': return apps.quick();
    // (Discord de fondo al encender: sí / no; al ponerlo, se abre ya de fondo si no lo está)
    case 'discordBg': { const on = !!a, c = readJ('config.json', {}); c.discordBg = on; writeJ('config.json', c); if (on) apps.openBg('discord').catch(logErr); return on; }
    // (el mando como ratón y teclado en las apps: sí / no, también desde el menú rápido)
    case 'appPad': { const on = !!a, c = readJ('config.json', {}); c.appPad = on; writeJ('config.json', c); padSend('appmode ' + (on ? 1 : 0)); browser.padHostsSend('pad:mode', { app: true, on: !on }); send('prefsChanged', { appPad: on }); return on; }
    // (el usuario: «si alguien tiene más de un monitor, que se puedan pasar las aplicaciones a las otras pantallas: tener abierto Discord y
    // YouTube, por ejemplo») lo que se puede mover y a qué pantalla va cada cosa
    case 'screens': return screensList();
    case 'move': { const r = await moveToNext(String(a || '')); return r; }
    case 'bt': {
      if (a === 'stop') { if (!(win && win.isFocused())) btStop(); return true; }
      const p = btStart(); if (!p) return false;
      if (a && a !== 'start') { try { p.stdin.write(String(a).replace(/[\r\n]/g, ' ') + '\n'); } catch { return false; } }
      return true;
    }
    case 'wifi': {
      if (a === 'status') return wifi.status();
      if (a === 'list') return wifi.networks();
      if (a === 'off') { await wifi.disconnect(); return wifi.status(); }
      if (a === 'settings') { qcClose(false, true); shell.openExternal('ms-settings:network-wifi'); return true; }
      if (a && a.ssid) return wifi.connect(a.ssid, a.pass == null ? null : String(a.pass));
      return null;
    }
  }
  return null;
});

// ---------- varias pantallas y las ventanas de las apps ----------
// Playnido (con YouTube dentro, si está puesto), las apps abiertas desde Playnido (Discord, Spotify, Netflix…) y los juegos.
// Las de fuera se mueven con user32 (MonitorFromWindow / EnumDisplayMonitors), maximizadas. Las pantallas se cuentan de izquierda a derecha.
const sortedDisplays = () => screen.getAllDisplays().slice().sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y);
const playnidoDisplay = () => { try { return screen.getDisplayMatching(win.getBounds()); } catch { return screen.getPrimaryDisplay(); } };
function displayList() {
  const here = playnidoDisplay();
  return sortedDisplays().map((d, i) => ({ i, w: Math.round(d.size.width * (d.scaleFactor || 1)), h: Math.round(d.size.height * (d.scaleFactor || 1)), primary: d.id === screen.getPrimaryDisplay().id, here: d.id === here.id }));
}
ipcMain.handle('displays', () => displayList());
// (el usuario: «al abrir Discord o así, que pregunte en qué monitor») si hay que preguntar: más de una pantalla, la app no está ya
// abierta y no va dentro de la ventana de Playnido (YouTube, Twitch)
async function appWhere(id) {
  const ds = displayList();
  // (también YouTube y las apps web, que antes iban siempre dentro de Playnido: en otra pantalla van en una ventana suya allí)
  const open = (await apps.openWins().catch(() => [])).some(x => x.id === id);
  return { ask: uiMode() === 'consola' && ds.length > 1 && !open, displays: ds };
}
async function screensList() {
  const ds = screen.getAllDisplays();
  const list = [];
  if (ds.length > 1) list.push({ ref: 'playnido', n: browser.isTv() ? 'YouTube (en Playnido)' : 'Playnido', self: true });
  const here = playnidoDisplay(), sd = sortedDisplays();
  for (const x of await apps.openWins(true).catch(() => [])) if (!(x.id === 'youtube' && browser.isTv())) list.push({ ref: 'app:' + x.id, id: x.id, n: x.n, min: !!x.min, app: true });
  if (ds.length > 1) for (const k of (tracker ? [...tracker.running] : [])) { const g = (games || []).find(y => y.key === k); list.push({ ref: 'game:' + k, n: (g && g.title) || 'Juego', game: true }); }
  return { displays: ds.length, here: Math.max(0, sd.findIndex(d => d.id === here.id)), list };
}
// La ventana de cada cosa de la lista
async function refHwnd(ref) {
  if (ref.startsWith('app:')) { const x = (await apps.openWins(true).catch(() => [])).find(y => y.id === ref.slice(4)); return x && x.hwnd; }
  if (ref.startsWith('game:')) { const w = await gameWindow(ref.slice(5)); return w && w.hwnd; }
  return null;
}
// Ir a una ventana: delante y el puntero en medio de ella (el mando hace de ratón en las apps: así se maneja también en otra pantalla)
async function winGo(h) {
  extKeep(h); await ww.front(h).catch(() => {});
  padSend('center ' + h);
}
const PS_PLACE = `Add-Type -Name M -Namespace Playnido -MemberDefinition @"
[System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential)] public struct RC { public int L, T, R, B; }
public delegate bool MP(IntPtr m, IntPtr dc, ref RC r, IntPtr d);
[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
[DllImport("user32.dll")] public static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, MP f, IntPtr d);
[DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr h, uint f);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
[DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int hh, uint f);
"@
[Playnido.M]::SetProcessDPIAware() | Out-Null
$h = [IntPtr][long]$env:PLAYNIDO_HWND
$mons = New-Object System.Collections.ArrayList
$cb = [Playnido.M+MP]{ param($m, $dc, [ref]$r, $d) [void]$mons.Add(@{ h = $m; l = $r.Value.L; t = $r.Value.T; r = $r.Value.R; b = $r.Value.B }); $true }
[Playnido.M]::EnumDisplayMonitors([IntPtr]::Zero, [IntPtr]::Zero, $cb, [IntPtr]::Zero) | Out-Null
$s = @($mons | Sort-Object { $_.l }, { $_.t })
if ($s.Count -lt 2) { 'una'; exit }
$cur = [Playnido.M]::MonitorFromWindow($h, 2)
$i = 0; for ($k = 0; $k -lt $s.Count; $k++) { if ($s[$k].h -eq $cur) { $i = $k } }
if ($env:PLAYNIDO_MON -eq 'next') { $j = ($i + 1) % $s.Count } else { $j = [int]$env:PLAYNIDO_MON }
if ($j -lt 0 -or $j -ge $s.Count) { 'no'; exit }
if ($j -eq $i) { 'same'; exit }
$n = $s[$j]
[Playnido.M]::ShowWindow($h, 9) | Out-Null
[Playnido.M]::SetWindowPos($h, [IntPtr]::Zero, $n.l + 40, $n.t + 40, [Math]::Min(1280, $n.r - $n.l - 80), [Math]::Min(800, $n.b - $n.t - 80), 0x0044) | Out-Null
[Playnido.M]::ShowWindow($h, 3) | Out-Null
'ok'`;
// Pone una ventana de fuera en una pantalla (su número, o 'next': la siguiente). 'ok' movida (y maximizada), 'same' ya estaba ahí
let placeWait = [];
function placeWin(hwnd, mon) {
  // (al momento con pad.exe; si no está o no contesta, con PowerShell, como antes)
  if (padProc) return new Promise(r => {
    const me = v => { clearTimeout(t); r(v); };
    const t = setTimeout(() => { const i = placeWait.indexOf(me); if (i >= 0) placeWait.splice(i, 1); placeWinPs(hwnd, mon).then(r); }, 2500);
    placeWait.push(me); padSend(`place ${hwnd} ${mon}`);
  });
  return placeWinPs(hwnd, mon);
}
function placeWinPs(hwnd, mon) {
  return new Promise(r => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(PS_PLACE, 'utf16le').toString('base64')],
    { windowsHide: true, env: { ...process.env, PLAYNIDO_HWND: String(hwnd), PLAYNIDO_MON: String(mon) } }, (e, so) => r(String(so || '').trim())));
}
async function moveToNext(ref) {
  const ds = screen.getAllDisplays();
  if (ds.length < 2) return { error: 'Solo hay una pantalla' };
  if (ref === 'playnido') {
    // (la de Playnido: con Electron; sigue a pantalla completa en la otra)
    const sorted = sortedDisplays();
    const cur = playnidoDisplay(), i = Math.max(0, sorted.findIndex(d => d.id === cur.id)), next = sorted[(i + 1) % sorted.length];
    qcClose(false, true);
    const fsOn = win.isFullScreen();
    if (fsOn) { win.setFullScreen(false); await sleep(250); }
    win.setBounds(next.workArea);
    if (fsOn) { await sleep(150); win.setFullScreen(true); }
    // (se recuerda: Playnido vuelve a esta pantalla si algo lo mueve, y abre en ella la próxima vez)
    { const c = readJ('config.json', {}); c.homeDisplay = { id: next.id, x: next.bounds.x, y: next.bounds.y }; writeJ('config.json', c); }
    return { ok: true };
  }
  // (las apps de Playnido -Discord- son ventanas suyas: con Electron, a pantalla completa en la otra)
  if (ref.startsWith('app:') && apps.ownMove && await apps.ownMove(ref.slice(4), 'next')) { qcClose(true); return { ok: true }; }
  const hwnd = await refHwnd(ref);
  if (!hwnd) return { error: 'No encuentro su ventana' };
  const out = await placeWin(hwnd, 'next');
  qcClose(true);
  return /ok/.test(out) ? { ok: true } : { error: 'No se ha podido mover' };
}

// ---------- modo consola: las ventanas de otros programas, escondidas ----------
// (el usuario: «las apps externas a Playnido que se abran TODAS escondidas, por ejemplo Fan Control, que no se vean») con Playnido
// delante en modo consola, cualquier ventana de otro programa que aparezca sola (lo que arranca con Windows, avisos de actualización…)
// se minimiza. No se tocan: lo que se abre desde Playnido (juegos, apps, la consola, páginas para iniciar sesión, ajustes de Windows) en
// el rato siguiente a abrirlo, las apps de Playnido, Steam (ya se aparta solo), Windows ni nada mientras se juega.
let extAllowUntil = 0, extOk = new Set(), extHid = new Map(), extT = null, extBusy = false;
// (el usuario: «sigue pasando lo de que se ven ventanitas pequeñas como la de Fan Control») en el rato de después de abrir algo desde
// Playnido se permitía CUALQUIER ventana nueva, para siempre: la ventanita de Fan Control que salía en ese rato se quedaba. Ahora en ese
// rato solo valen las ventanas grandes de verdad (no las de herramientas ni las pequeñas, que son las de los programas de fondo)
// (loose: lo ha abierto la persona a propósito -un acceso directo a un programa de este PC-: ese rato valen también los programas de fondo)
let extLooseUntil = 0, extLastFg = null;
let openAt = 0;   // (lo último que ha abierto Playnido: frontAfterClose no le quita el foco)
const extAllow = (ms = 45000, loose) => { openAt = Date.now(); extAllowUntil = Math.max(extAllowUntil, Date.now() + ms); if (loose) extLooseUntil = Date.now() + ms; extCoverOff(); };
const extKeep = h => { extOk.add(String(h)); extStub.delete(String(h)); };   // (una ventana que el usuario ha pedido ver: «Ir» en el menú rápido)
// (también los overlays y paneles de las gráficas, la Game Bar y los programas de grabar pantalla: no son ventanas que tapen)
const EXT_SKIP_RX = /\\(Playnido|electron|pad|nxhelper|bt|ConsoleEnhancer[^\\]*|CePuente[^\\]*|consent|credentialuibroker|LogonUI|UserAccountControlSettings|osk|TabTip|ctfmon|dwm|csrss|winlogon|ApplicationFrameHost|SystemSettings|WindowsTerminal|SecurityHealthSystray|SecHealthUI|ShellExperienceHost|StartMenuExperienceHost|SearchHost|TextInputHost|LockApp|GameBar|GameBarFTServer|XboxGameBarWidgets|XboxPcApp|NVIDIA Overlay|nvcontainer|nvsphelper64|AMDRSServ|AMDRSSrcExt|amdow|cncmd|igfxEM|EncoderServer|Magnify|ScreenClippingHost|SnippingTool|obs64|Playnido Capture[^\\]*)\.exe$/i;
// (12-12-2026, el usuario: «tiene que ocultarse todas las apps de ese estilo») los paneles de las gráficas -AMD Software (RadeonSoftware),
// NVIDIA app, Intel Graphics Software- y RivaTuner ya no van en la lista de arriba: su ventana grande sale sola al encender el PC o tras
// actualizar el controlador y se quedaba encima de Playnido. Ahora son programas de fondo (EXT_BG_RX). Sus overlays no cambian: van con un
// juego abierto -entonces no se esconde nada- o son capas que no reciben clics (lib/winwatch.js ListX no las da)
// (el usuario: «me ha vuelto a pasar lo de que se abría Fan Control en pequeño») los programas de fondo (ventiladores, luces RGB, sensores,
// ajustes de la gráfica, sincronizar archivos…) no se enseñan nunca solos en modo consola, aunque su ventana salga justo después de abrir
// algo desde Playnido. Si los abres tú desde Playnido (un acceso directo a un programa de este PC), sí
const EXT_BG_RX = new RegExp('\\\\(' + [
  /FanControl|MSIAfterburner|HWiNFO(32|64)?|HWMonitor(_x64|_x32)?|iCUE|ArmouryCrate|ArmourySocketServer|LightingService|AuraSync|RazerCentral|Razer Synapse[^\\]*|RazerAppEngine|lghub|lghub_agent|SignalRgb|OpenRGB|NZXT CAM|SteelSeriesGG|SteelSeriesEngine|MSI Center|MSI\.CentralServer|Dragon Center|MysticLight[^\\]*|ThrottleStop|Core Temp|AIDA64|SpeedFan|ArgusMonitor|Argus Monitor|PrecisionX[^\\]*|EVGA Precision[^\\]*|GPUTweak[^\\]*|GPU Tweak[^\\]*|RGBFusion[^\\]*|GigabyteControlCenter|AorusEngine|wallpaper32|wallpaper64|OneDrive|Dropbox|GoogleDriveFS|CCleaner(64)?|Creative Cloud|AdobeIPCBroker|ms-teams|Teams|Skype|LogiOptions[^\\]*|logioptionsplus[^\\]*|WhatsApp/.source,
  // (12-12-2026) más de los que arrancan con Windows y enseñan su ventana: los paneles de las gráficas y RivaTuner (antes en EXT_SKIP_RX);
  // ventiladores y sensores (HWiNFO ya estaba; Libre/OpenHardwareMonitor, FanCtrl, SideBar, Open/Libre «Monitor»); luces y periféricos
  // (Corsair, Lian Li L-Connect, Thermaltake, Cooler Master, HyperX NGENUITY, Glorious, Wooting, ROCCAT Swarm, Elgato, NVIDIA Broadcast);
  // los centros de los portátiles (Alienware, Lenovo Vantage / Legion Toolkit, G-Helper, OMEN, Acer NitroSense / PredatorSense, MSI
  // Dragon Center ya estaba); y utilidades de escritorio (Rainmeter, Lively, f.lux, PowerToys, TranslucentTB, gestores de contraseñas,
  // sincronizar archivos, comprimir y antivirus que abren su panel)
  /RadeonSoftware|NVIDIA app|IntelGraphicsSoftware|RTSS|LibreHardwareMonitor|OpenHardwareMonitor|FanCtrl|SideBar|Corsair[^\\]*|L-Connect[^\\]*|LConnect[^\\]*/.source,
  /TT RGB Plus|TTRGBPlus|ThermaltakeRGB[^\\]*|MasterPlus[^\\]*|CMMasterPlus|NGenuity[^\\]*|HyperX NGENUITY|GloriousCore|Wootility[^\\]*|ROCCAT_Swarm[^\\]*|Elgato[^\\]*|StreamDeck/.source,
  /NVIDIA Broadcast|AWCC[^\\]*|Alienware Command Center|LenovoVantage[^\\]*|Lenovo Legion Toolkit|LegionToolkit|GHelper|OmenCommandCenter[^\\]*|OMEN Gaming Hub|NitroSense|PredatorSense/.source,
  /Rainmeter|Lively|flux|PowerToys[^\\]*|TranslucentTB|Bitwarden|1Password|KeePassXC|Nextcloud|pCloud|MEGAsync|iCloudDrive|iCloudServices|Box|7zFM|WinRAR/.source,
  // (los antivirus no: sus ventanas pueden ser avisos de seguridad que hay que ver -van en EXT_AV_RX: no se tocan nunca-)
  /Wondershare[^\\]*|DriverBooster|IObitUninstaller|AdvancedSystemCare/.source,
].join('|') + ')\\.exe$', 'i');
// (12-12-2026) los antivirus: su ventana puede ser un aviso (una amenaza encontrada, algo bloqueado), así que no se esconde ni se tapa
// nunca, tampoco con la regla de lo que arranca con Windows
const EXT_AV_RX = /\\(avgui|AvastUI|mbam|mbamtray|MsMpEng|ccSvcHst|NortonUI|McUICnt|bdagent|egui|avpui|avp|SAVAdminService|SophosUI|wsctrlsvc|wsctrl|uiWinMgr|PSUAMain|ekrn|ZAM|HitmanPro[^\\]*)\.exe$/i;
// (el usuario: «se siguen abriendo ventanas pequeñas como la de Fan Control») Fan Control y otros van como administrador: Windows no deja
// que Playnido (sin permisos de administrador) minimice ni esconda sus ventanas, y se quedaban encima. Las que no se dejan esconder
// (siguen a la vista tras intentarlo dos veces) se tapan: Playnido se pone encima de todo mientras está delante sin nada abierto, y si
// la ventanita le ha quitado el foco (el mando dejaba de ir), se lo devuelve
let extStub = new Map(), extCover = false, steamShowUntil = 0;   // (steamShowUntil: Steam abierto a propósito desde Playnido, p. ej. añadir un amigo)
// (11-12-2026) las ventanas para iniciar sesión (navegadores y lanzadores) que pad.exe está manejando con el mando («login +<hwnd>»), y cómo
// reconocerlas antes de que llegue su aviso: un navegador o un lanzador delante, o con un título de iniciar sesión
const loginWins = new Set();
const LOGIN_EXE_RX = /\\(chrome|msedge|firefox|brave|opera|vivaldi|chromium|iexplore|msedgewebview2|RiotClient[^\\]*|Riot Client|EpicGamesLauncher|EpicWebHelper|EADesktop|EALauncher|upc|UbisoftConnect|UplayWebCore|Battle\.net|Rockstar[^\\]*|SocialClubHelper|LauncherPatcher|GalaxyClient[^\\]*|Amazon Games[^\\]*|WWAHost|Microsoft\.AAD\.BrokerPlugin|CredentialUIBroker)\.exe$/i;
const LOGIN_TITLE_RX = /iniciar sesi|inicia sesi|sign ?in|log ?in|acceder|anmelden|connexion|se connecter|accedi|entrar|accounts\.google|cuenta de google|google account|apple ?id|cuenta microsoft|microsoft account|oauth|authorize|autoriza/i;
const loginSeen = new Map();
const loginWait = h => { if (loginSeen.size > 200) loginSeen.clear(); const t = loginSeen.get(h) || Date.now(); loginSeen.set(h, t); return Date.now() - t < 3500; };
function extCoverOff() {
  if (!extCover) return;
  extCover = false;
  try { if (win && !win.isDestroyed() && !vfgCovering()) win.setAlwaysOnTop(false); } catch {}
}
const vfgCovering = () => !!vfgCov;
// (otra ventana de Playnido delante -una página para iniciar sesión, el menú rápido-: Playnido deja de estar encima, para no taparla)
app.on('browser-window-focus', (e, w) => { if (w !== win) extCoverOff(); });
// (si mirar la consola cada 700 ms lanzaba tasklist cada vez: ahora vale lo visto hace menos de 2,5 s)
let ceRunCache = { t: 0, v: false };
const ceRunningSoon = async () => { if (Date.now() - ceRunCache.t < 2500) return ceRunCache.v; const v = await ceRunning(); ceRunCache = { t: Date.now(), v }; return v; };
// (el usuario: «después de reiniciar, en Playnido, ha aparecido una ventanita de Fan Control en medio») antes solo se miraba cada ventana
// la primera vez que salía: una que arrancaba minimizada o escondida y luego se enseñaba, o una ventanita sin título o de herramientas,
// se quedaba a la vista. Ahora se mira cada vez y se esconde en cuanto se ve, también las ventanitas; las que se abren desde Playnido
// (en el rato siguiente a abrir algo) quedan permitidas.
async function extTick(why) {
  if (extBusy || !anchored() || !win || win.isDestroyed()) return extCoverOff();
  // (12-12-2026) con un juego abierto o abriéndose, o la consola: solo los programas de fondo encima del juego (extGameTick)
  const shown = win.isVisible() && !win.isMinimized();
  if (dormant || (tracker && tracker.running.size) || launching || (shown && await ceRunningSoon())) {
    extCoverOff();
    if (!extWasGaming) { extWasGaming = true; extGameAt = Date.now(); }
    return extGameTick(why);
  }
  if (extWasGaming) { extWasGaming = false; gamePadClear(); }
  if (!shown) return extCoverOff();
  // (12-12-2026, desinstalando -lib/uninst.js-: las ventanas del desinstalador, de su tienda y el aviso de Windows, a la vista; su «¿Seguro
  // que…?» es pequeña y se escondía como si fuera de un programa de fondo)
  if (uninst.busy()) return extCoverOff();
  if (steaminvite.busy()) return extCoverOff();   // (12-12-2026: el chat de Steam con una invitación, delante y con el mando: lib/steaminvite.js)
  extBusy = true;
  try {
    const all = await ww.listx().catch(() => null);
    if (!all || !all.length) return;
    const allow = Date.now() < extAllowUntil;
    const ow = await apps.openWins(true).catch(() => []);
    const mine = new Set(ow.map(x => String(x.hwnd))), mineExe = new Set(ow.map(x => String(x.exe || '').toLowerCase()).filter(Boolean));
    const seen = new Set();
    const fg0 = await ww.fg().catch(() => null), fg0H = fg0 && String(fg0.hwnd);
    for (const w of all) {
      const h = String(w.hwnd);
      // (11-12-2026, el usuario: «me ha vuelto a pasar lo de que se abra Fan Control en pequeño y luego aparece abajo a la izquierda en la
      // esquina en minimizado») minimizarla no basta: sin botón en la barra de tareas, Windows la deja abajo a la izquierda como una barrita.
      // nxhelper la lleva fuera de la pantalla (lib/taskbar.js, MinSweep); si no se deja (va como administrador), Playnido la tapa
      const bar = w.min && w.x > -10000 && w.y > -10000;
      if ((w.min && !bar) || extOk.has(h)) continue;
      const exeL = String(w.path || '').toLowerCase();
      // (11-12-2026, el usuario: «en Riot he clicado en iniciar sesión con Google y no va con mando») la página para iniciar sesión que abre
      // un programa (Riot Client, Epic, EA…) en el navegador o en una ventana suya no se esconde: pad.exe la maneja con el mando (loginWins)
      // (mientras lo es; un navegador o lanzador recién puesto delante, 3,5 s para que pad.exe lo mire. Después, como cualquier otra)
      if (!bar && (loginWins.has(h) || (LOGIN_EXE_RX.test(w.path || '') && (LOGIN_TITLE_RX.test(w.title || '') || (h === fg0H && loginWait(h)))))) continue;
      // (el usuario: «he cerrado Expedition 33 y se ha abierto la ventana de Steam, bloquea por completo lo de Steam») en modo consola la
      // ventana grande de Steam (su biblioteca, la que sale al cerrar un juego o al arrancar) no se enseña nunca sola; sus diálogos
      // (instalar, la nube) sí, que hacen falta
      if (STEAM_RX.test(w.path) && isSteamMain(w) && !installing && Date.now() > steamShowUntil) {
        await ww.minimize(w.hwnd).catch(() => {});
        if (!extHid.has(h)) { extHid.set(h, { n: 0, at: 0 }); logErr('[ventanas] Steam se había abierto solo: minimizado'); }
        continue;
      }
      const allowThis = allow && !w.tool && !w.noact && w.w >= 400 && w.h >= 260 && ((!extBgLike(w.path) && !EXT_BG_TITLE_RX.test(w.title || '')) || Date.now() < extLooseUntil);
      if (allowThis || mine.has(h) || mineExe.has(exeL) || isMine(w.path) || STEAM_RX.test(w.path) || SHELLISH_RX.test(w.path) || EXT_SKIP_RX.test(w.path) || EXT_AV_RX.test(w.path)
        || (cePath && exeL.startsWith(path.dirname(cePath).toLowerCase()))) { extOk.add(h); continue; }
      // (sin ruta: un proceso protegido del sistema; o uno que ya se ha cerrado. Si es una ventana normal, se deja; si es una ventanita, se intenta)
      if (!w.path && !w.tool && !w.noact && !EXT_BG_TITLE_RX.test(w.title || '')) { extOk.add(h); continue; }
      if (!bar && (w.w < 120 || w.h < 60)) continue;
      seen.add(h);
      // (intentos seguidos: una ventana que se esconde bien y que el programa vuelve a enseñar mucho después empieza de cero)
      const rec = extHid.get(h) || { n: 0, at: 0 };
      if (Date.now() - rec.at > 4000) rec.n = 0;
      rec.n++; rec.at = Date.now(); extHid.set(h, rec);
      const n = rec.n;
      // (12-12-2026, el usuario: «se sigue abriendo la ventana de Fan Control en mi otro PC») va como administrador (w.el, lib/winwatch.js):
      // Windows no deja esconderla, pero sí minimizarla con el mensaje de su botón (ww.minimize). Si aun así sigue a la vista, se tapa
      // (12-12-2026, el usuario: «sigue pasando que se abre la ventana de Fan Control cuando se abre el launcher») se le pedía minimizarse UNA vez:
      // mientras arranca (busca sensores) no atiende, o se vuelve a enseñar después, y ya no se le pedía más. Ahora, cada 2 s el primer minuto
      // y cada 15 s después. Solo se minimiza: el programa sigue funcionando igual
      if (!bar && extStub.has(h) && Date.now() - (rec.ask || 0) > (n < 90 ? 2000 : 15000)) { rec.ask = Date.now(); await ww.minimize(w.hwnd).catch(() => {}); }
      if (n > 2 || (w.el && n > 1)) {   // (ya se ha intentado y sigue a la vista: no se deja)
        if (!extStub.has(h)) {
          extStub.set(h, w);
          if (!extStubLog.has(h)) { if (extStubLog.size > 500) extStubLog.clear(); extStubLog.add(h); logErr(`[ventanas] no se deja esconder (${w.el ? 'va como administrador' : '¿va como administrador?'}): ${path.basename(w.path || '?')} «${String(w.title).slice(0, 60)}» ${w.w}x${w.h}${bar ? ', minimizada a la vista' : ''}${w.top ? ', siempre encima' : ''}${w.noact ? ', aviso' : ''}: Playnido se pone encima`); }
        }
        continue;
      }
      if (bar) continue;   // (ya minimizada: la lleva fuera de la pantalla nxhelper)
      // (las normales, minimizadas; las de herramientas y los avisos no se pueden minimizar: escondidas, como si se cerraran. Las de
      // administrador, siempre minimizadas: esconderlas no se puede)
      await (!w.el && (w.tool || w.noact) ? ww.hide(w.hwnd) : ww.minimize(w.hwnd)).catch(() => {});
      if (n === 1) logErr(`[ventanas] escondida: ${path.basename(w.path || '?')} «${String(w.title).slice(0, 60)}»${w.tool ? ' (ventanita)' : ''}${w.noact ? ' (aviso)' : ''}`);
    }
    for (const h of [...extStub.keys()]) if (!seen.has(h)) extStub.delete(h);
    // (lo último que estaba delante que no fuera una de esas ventanitas: si una le quita el foco a una app, vuelve a la app)
    const fg = await ww.fg().catch(() => null);
    const fgH = fg && String(fg.hwnd), stubFg = !!(fgH && extStub.has(fgH));
    // (12-12-2026) el escritorio delante (Program Manager, la barra de tareas o nada): al encender el PC, antes de que Playnido coja el foco,
    // es lo que hay. Antes contaba como «lo que había delante» y, al salir Fan Control, se le devolvía el foco AL ESCRITORIO en vez de
    // tapar la ventanita con Playnido: se quedaba a la vista. Ahora el escritorio delante cuenta como Playnido delante. (Sin saber qué hay
    // delante -el ayudante no ha contestado-, no: podría ser una app)
    const fgDesk = !!fg && /\\explorer\.exe$/i.test(fg.path || '') && (!fg.title || fg.title === 'Program Manager');
    const winH = String(win.getNativeWindowHandle().readBigUInt64LE(0));
    // Las que no se dejan: Playnido encima (solo con Playnido delante o con la ventanita quitándole el foco)
    if (extStub.size && !qcOpen && !(browser.isOpen && browser.isOpen() && !browser.isTv())) {
      const backTo = stubFg && extLastFg && extLastFg !== winH && all.some(x => String(x.hwnd) === extLastFg && !x.min) ? extLastFg : null;
      if (backTo) { extCoverOff(); padSend('fronth ' + backTo); padSend('raise ' + backTo); }
      else if (win.isFocused() || stubFg || fgDesk) {
        // (12-12-2026: bringBack -también al abrirse Playnido- quita el «siempre encima» a los 0,4 s y aquí se daba por puesto: se destapaba)
        if (!extCover || !win.isAlwaysOnTop()) { extCover = true; win.setAlwaysOnTop(true, 'pop-up-menu'); }
        win.moveTop();
        if (stubFg || (fgDesk && !win.isFocused())) padSend('front');
      } else {
        extCoverOff();
        // (con una app delante -Spotify, Netflix…-: si la ventanita que no se deja esconder ha salido encima de ella, la app vuelve a ponerse
        // encima, sin quitarle el foco a nada. La lista va de la ventana de más arriba a la de más abajo)
        const zi = h => all.findIndex(x => String(x.hwnd) === h), fz = fgH ? zi(fgH) : -1;
        if (fz > 0 && [...extStub.keys()].some(h => { const z = zi(h); return z >= 0 && z < fz; })) padSend('raise ' + fgH);
      }
    } else extCoverOff();
    if (fgH && !stubFg && !fgDesk) extLastFg = fgH;
    if (extOk.size > 3000) extOk = new Set();
    if (extHid.size > 3000) extHid = new Map();
  } finally {
    extBusy = false;
    // (un aviso de pad.exe mientras se miraba: otra vuelta enseguida, por si era una ventana nueva)
    if (extAgain) { extAgain = false; clearTimeout(extKickT); extKickT = setTimeout(() => extTick('kick').catch(() => {}), 40); }
  }
}
function extStart() { if (!extT) { extRunLoad(); extT = setInterval(() => extTick().catch(() => {}), 700); extTick().catch(() => {}); } }
// (12-12-2026, el usuario: «tiene que ocultarse todas las apps de ese estilo») además de la lista (EXT_BG_RX), cuentan como programas de
// fondo los que este PC arranca con Windows (las listas «Run» del registro, de este usuario y de todos; en otro PC, otros): su ventana
// tampoco se deja ver aunque salga justo después de abrir algo desde Playnido. No cuentan los lanzadores de juegos, Steam, los navegadores
// ni lo de Playnido, que se abren a propósito; y, como los de la lista, si los abres tú desde Playnido (un acceso directo), sí se ven
const EXT_RUN_NEVER = /^(playnido|electron|steam|steamwebhelper|epicgameslauncher|eadesktop|ealauncher|upc|ubisoftconnect|battle\.net|galaxyclient|riotclientservices|riot client|amazon games ui|playnite\.desktopapp|playnite\.fullscreenapp|chrome|msedge|firefox|brave|opera|vivaldi|discord|spotify|update|explorer|rundll32|cmd|powershell|pwsh|wscript|cscript|conhost)\.exe$/i;
let extRunExes = new Set();
// (un programa que no deja ver de qué archivo es -lo arranca Windows con otros permisos-: por el título de su ventana)
const EXT_BG_TITLE_RX = /^(fan ?control|msi afterburner|hwinfo|hwmonitor|openrgb|signalrgb|libre hardware monitor|open hardware monitor)\b/i;
const extBgLike = p => !!p && !EXT_AV_RX.test(p) && (EXT_BG_RX.test(p) || extRunExes.has(path.basename(p).toLowerCase()));
function extRunLoad() {
  const got = new Set();
  const keys = ['HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', 'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', 'HKLM\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run'];
  let left = keys.length;
  for (const k of keys) execFile('reg.exe', ['query', k], { windowsHide: true, timeout: 8000 }, (e, so) => {
    for (const line of String(so || '').split(/\r?\n/)) {
      const m = line.match(/\sREG_(?:EXPAND_)?SZ\s+(.+)$/); if (!m) continue;
      const v = m[1].trim();
      // (el programa de la orden: «"C:\…\x.exe" -m», «C:\…\x.exe /min»; y los de Squirrel -«Update.exe --processStart "Teams.exe"»-, el de dentro)
      const q = v.match(/^"([^"]+?\.exe)"/i) || v.match(/^(.+?\.exe)(?=\s|$)/i);
      if (q) got.add(path.basename(q[1]).toLowerCase());
      const ps = v.match(/--processStart\s+"?([^"\s]+?\.exe)/i);
      if (ps) got.add(path.basename(ps[1]).toLowerCase());
    }
    if (--left === 0) {
      for (const x of [...got]) if (EXT_RUN_NEVER.test(x)) got.delete(x);
      extRunExes = got; setTimeout(extRunMore, 3000);
      if (got.size) logErr(`[ventanas] programas que arrancan con Windows (sus ventanas, escondidas como las de fondo): ${[...got].sort().join(', ')}`);
    }
  });
}
// (12-12-2026) y los que arrancan con la carpeta Inicio o con una tarea programada al iniciar sesión (así van los que piden administrador,
// como Fan Control): solo se lee la lista
function extRunMore() {
  const ps = `[Console]::OutputEncoding=[Text.Encoding]::UTF8; $ErrorActionPreference='SilentlyContinue'
Get-ScheduledTask | ? { $_.State -ne 'Disabled' -and $_.TaskPath -notlike '\\Microsoft\\*' -and ($_.Triggers | ? { $_.CimClass.CimClassName -match 'Logon|Boot' }) } | % { $_.Actions | % { $_.Execute } }
$s = New-Object -ComObject WScript.Shell; foreach ($d in 'Startup','CommonStartup') { Get-ChildItem ([Environment]::GetFolderPath($d)) -Filter *.lnk | % { $s.CreateShortcut($_.FullName).TargetPath } }`;
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 40000 }, (e, so) => {
    const add = [];
    for (const l of String(so || '').split(/\r?\n/)) {
      const b = path.basename(l.trim().replace(/"/g, '')).toLowerCase();
      if (/\.exe$/.test(b) && !EXT_RUN_NEVER.test(b) && !/^(cmd|powershell|pwsh|wscript|cscript|rundll32|explorer|conhost|msedge|chrome|firefox|brave|opera)\.exe$/.test(b)) add.push(b);
    }
    for (const b of add) extRunExes.add(b);
    if (add.length) logErr(`[ventanas] arrancan con una tarea o la carpeta Inicio: ${[...new Set(add)].sort().join(', ')}`);
  });
}
// (12-12-2026) «extwin» de pad.exe: una ventana de otro programa acaba de salir o de ponerse delante. Se mira ya (si se está mirando, al acabar)
let extKickT = null, extAgain = false;
const extStubLog = new Set();   // (las que ya se han apuntado en error.log como «no se deja esconder»: una vez cada una)
function extKick() {
  if (!extT) return;   // (12-12-2026: también con un juego abierto -Playnido dormido-: extGameTick)
  if (extBusy) { extAgain = true; return; }
  clearTimeout(extKickT); extKickT = setTimeout(() => extTick('kick').catch(() => {}), 25);
}
// (12-12-2026, el usuario: «me ha pasado también que he abierto un juego y estaba Fan Control abierta ahí, pequeño») con un juego abierto o
// abriéndose (o la consola) no se miraba nada: la ventanita de un programa de fondo que salía entonces -o la que Playnido tapaba antes de abrir
// el juego, al quitarse la tapa- se quedaba encima del juego. Ahora, en ese rato, solo las de los programas de fondo (extBgLike: la lista y lo
// que arranca con Windows) que están encima del juego y en su pantalla. Nunca lo del juego (su carpeta: sus lanzadores, su antitrampas), lo
// abierto a propósito (extOk), las «siempre encima» ni las de pantalla completa (overlays) ni los paneles de las gráficas (se abren con su
// atajo en mitad del juego). Las que se dejan, minimizadas; las que van como administrador (no se dejan), el juego se sube encima y, si le
// han quitado el foco, vuelve al juego. Con poco gasto: cada 2 s mientras se abre y los primeros 90 s; después, solo con los avisos de
// pad.exe («extwin»: una ventana que sale o se pone delante), y el ayudante de ventanas se vuelve a parar (Playnido dormido: dormantOn)
let extWasGaming = false, extGameAt = 0, extGameLast = 0, extGameStopT = null;
const extFgBack = new Map();   // (las veces que se le ha devuelto el foco al juego por cada ventanita: 3 en 30 s = la quiere la persona, se deja)
const EXT_GAME_KEEP_RX = /\\(RadeonSoftware|AMDRSServ|amdow|NVIDIA app|IntelGraphicsSoftware|RTSS|MSIAfterburner)\.exe$/i;
// (¿ocupa toda su pantalla? Las medidas pueden venir en píxeles de verdad o escaladas por Windows: vale cualquiera de las dos)
function extFullish(w) {
  try {
    const d = require('electron').screen.getDisplayNearestPoint({ x: Math.round(w.x + w.w / 2), y: Math.round(w.y + w.h / 2) });
    const sf = d.scaleFactor || 1, near = (a, b) => a >= b * 0.9;
    return (near(w.w, d.size.width) && near(w.h, d.size.height)) || (near(w.w, d.size.width * sf) && near(w.h, d.size.height * sf));
  } catch { return false; }
}
const extCross = (a, b) => !!a && !!b && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
async function extGameTick(why) {
  const now = Date.now(), early = !!launching || now - extGameAt < 90e3;
  if (why !== 'kick' && !early) return;
  if (now - extGameLast < (why === 'kick' ? 500 : 1900)) {
    // (un aviso de pad.exe muy seguido del anterior: se mira un poco después, no se pierde)
    if (why === 'kick') { clearTimeout(extKickT); extKickT = setTimeout(() => extTick('kick').catch(() => {}), 600); }
    return;
  }
  if (uninst.busy() || steaminvite.busy()) return;
  extGameLast = now;
  extBusy = true;
  try {
    const all = await ww.listx().catch(() => null);
    if (!all || !all.length) return;
    // (las carpetas de los juegos abiertos y del que se está abriendo: lo suyo no se toca nunca)
    const dirs = [...(tracker ? tracker.targets.filter(t => tracker.running.has(t.key)).map(t => t.dir) : []), launching && launching.pre]
      .filter(d => d && d.length > 3).map(d => String(d).toLowerCase().replace(/[^\\]+\.exe$/, ''));
    const inGame = p => { const l = String(p || '').toLowerCase(); return dirs.some(d => l.startsWith(d)); };
    const fg = await ww.fg().catch(() => null), fgH = fg && String(fg.hwnd);
    // (el lanzador del juego delante que pad.exe no ha visto -sale tarde, o después del juego-: el mando, como en las apps)
    gamePadLook(all, fgH, inGame);
    const cand = new Map();
    for (const w of all) {
      const h = String(w.hwnd);
      if (w.min || extOk.has(h) || !w.path || w.top || w.w < 120 || w.h < 60) continue;
      if (!extBgLike(w.path) || inGame(w.path) || isMine(w.path) || EXT_GAME_KEEP_RX.test(w.path) || extFullish(w)) continue;
      cand.set(h, w);
    }
    if (!cand.size) return;
    // adónde tiene que estar delante: lo de delante (el juego, una app, Playnido abriéndolo), lo último que lo estuvo o la ventana del juego
    const byH = new Map(all.map(w => [String(w.hwnd), w]));
    const fgDesk = !!fg && /\\explorer\.exe$/i.test(fg.path || '') && (!fg.title || fg.title === 'Program Manager');
    const okT = h => !!h && !cand.has(h) && byH.has(h) && !byH.get(h).min;
    let tgt = !fgDesk && okT(fgH) ? fgH : okT(extLastFg) ? extLastFg : null;
    if (!tgt) { const gw = await gameWinAny().catch(() => null); if (gw && okT(String(gw.hwnd))) tgt = String(gw.hwnd); }
    const tw = tgt ? byH.get(tgt) : null;
    const zi = h => all.findIndex(x => String(x.hwnd) === h);
    let raise = false, back = false;
    for (const [h, w] of cand) {
      // (solo las que están encima de lo de delante, en su pantalla: lo de otra pantalla -HWiNFO al lado, mientras se juega- se deja)
      if (tw && !extCross(w, tw)) continue;
      const rec = extHid.get(h) || { n: 0, at: 0 };
      if (now - rec.at > 6000) rec.n = 0;
      rec.n++; rec.at = now; extHid.set(h, rec);
      // (12-12-2026, el usuario: «al abrir juegos sigue apareciéndome la ventana de Fan Control delante») las de administrador también: antes ni
      // se intentaba. Si tenía el foco, vuelve al juego (o a Playnido mientras se abre): al minimizarla, Windows se lo da a otra cualquiera
      if (rec.n <= (w.el ? 1 : 2)) {
        await (!w.el && (w.tool || w.noact) ? ww.hide(w.hwnd) : ww.minimize(w.hwnd)).catch(() => {});
        if (h === fgH && tgt) back = true;
        if (rec.n === 1) logErr(`[ventanas] con el juego abierto, escondida: ${path.basename(w.path)} «${String(w.title).slice(0, 60)}» ${w.w}x${w.h}`);
        continue;
      }
      if (!tgt) continue;
      if (h === fgH) {
        const c = extFgBack.get(h) || { n: 0, at: 0 };
        if (now - c.at > 30e3) c.n = 0;
        c.n++; c.at = now; extFgBack.set(h, c);
        if (c.n > 3) { extOk.add(h); logErr(`[ventanas] ${path.basename(w.path)}: se ha puesto delante 3 veces seguidas con el juego abierto; se deja (la quieres tú)`); continue; }
        back = true;
      } else if (zi(h) >= 0 && zi(h) < zi(tgt)) raise = true;
      if (!extStubLog.has(h)) { if (extStubLog.size > 500) extStubLog.clear(); extStubLog.add(h); logErr(`[ventanas] con el juego abierto, no se deja esconder (${w.el ? 'va como administrador' : '¿va como administrador?'}): ${path.basename(w.path)} «${String(w.title).slice(0, 60)}» ${w.w}x${w.h}: ${h === fgH ? 'el foco vuelve a lo de delante' : 'lo de delante se pone encima'}`); }
    }
    if (tgt && !qcOpen) {
      if (back) { padSend('fronth ' + tgt); padSend('raise ' + tgt); }
      else if (raise) padSend('raise ' + tgt);
    }
  } finally {
    const fg2 = await ww.fg().catch(() => null), f2 = fg2 && String(fg2.hwnd);
    if (f2 && !extHid.has(f2) && !/\\explorer\.exe$/i.test((fg2 && fg2.path) || '')) extLastFg = f2;
    extBusy = false;
    // (Playnido dormido -un juego del PC-: el ayudante de ventanas, otra vez parado al rato sin mirar nada: ~60 MB para el juego)
    if (dormant) { clearTimeout(extGameStopT); extGameStopT = setTimeout(() => { if (dormant && !extBusy && Date.now() - extGameLast > 25e3 && !gamePads.size) ww.stop(); }, 30e3); }
    if (extAgain) { extAgain = false; clearTimeout(extKickT); extKickT = setTimeout(() => extTick('kick').catch(() => {}), 40); }
  }
}
// (12-12-2026, el usuario: «en el launcher de Larian, por ejemplo, salta una notificación que pone "los datos no coinciden" y no puedo quitarla
// porque no puedo controlarlo con el mando») los lanzadores de los juegos que se quedan a la vista: el de Larian (Baldur's Gate 3:
// <juego>\Launcher\LariLauncher.exe) no deja ver sus botones a la accesibilidad de Windows, así que pad.exe no encontraba «Jugar» y lo
// enseñaba sin más. Ahora el mando lo maneja como las apps (pad.exe «apphwnd»: stick izquierdo = ratón, A = clic, B = Esc): lo que pad.exe
// enseña y es de un lanzador («ap pad») y, mientras se juega, el lanzador de la carpeta del juego que se ponga delante. Hasta que se cierra
// (o 10 min). Nunca la ventana del juego: por el nombre de su .exe y, en pad.exe, por su clase (las de los motores de juego)
const GAME_LAUNCHER_RX = /\\[^\\]*(launcher|patcher|bootstrap|dowser|playgtav|playrdr2)[^\\]*\.exe$|\\lari[^\\]*\.exe$|\\launcher\\[^\\]*\.exe$/i;
const gamePads = new Map();   // (hwnd → desde cuándo)
let gamePadT = null;
function gamePadWin(h, by) {
  h = String(h || ''); if (!/^\d+$/.test(h) || gamePads.has(h)) return;
  gamePads.set(h, Date.now());
  padSend('apphwnd +' + h);
  logErr(`[juego] lanzador del juego a la vista (${by}): el mando lo maneja como las apps`);
  setTimeout(async () => { try { const f = await ww.fg(); if (gamePads.has(h) && (!f || String(f.hwnd) !== h)) padSend('fronth ' + h); } catch {} }, 600);
  if (!gamePadT) gamePadT = setInterval(async () => {
    if (!gamePads.size) { clearInterval(gamePadT); gamePadT = null; return; }
    const l = await ww.list().catch(() => null); if (!l || !l.length) return;
    const alive = new Set(l.filter(w => !w.min).map(w => String(w.hwnd))), any = new Set(l.map(w => String(w.hwnd)));
    for (const [x, t0] of [...gamePads]) if (!any.has(x) || (Date.now() - t0 > 10 * 60e3 && !alive.has(x))) { padSend('apphwnd -' + x); gamePads.delete(x); }
  }, 3000);
}
function gamePadClear() { for (const h of gamePads.keys()) padSend('apphwnd -' + h); gamePads.clear(); }
// (en extGameTick: la de delante, si es de un lanzador de la carpeta del juego -o el de Rockstar, Paradox…- y no lo ha escondido pad.exe para
// pulsar «Jugar» solo; con título, sin ocupar toda la pantalla -el juego- y no muy pequeña)
function gamePadLook(all, fgH, inGame) {
  const w = fgH && all.find(x => String(x.hwnd) === fgH);
  if (!w || w.min || gamePads.has(fgH) || apWins.get(fgH) === 'hide' || !String(w.title || '').trim()) return;
  if (!(inGame(w.path) || LAUNCHER_OUT_RX.test(w.path || '')) || !GAME_LAUNCHER_RX.test(w.path || '')) return;
  if (w.w < 250 || w.h < 150 || extFullish(w)) return;
  gamePadWin(fgH, 'delante');
}

// ---------- Ajustes › Pantalla: resolución, hercios y HDR (lib/display.js) ----------
// Un cambio de resolución o hercios se deshace a los 15 s si no se confirma (por si la pantalla se queda en negro)
const display = require('./lib/display');
// (12-12-2026: lo que se deshace es lo último confirmado, aunque se cambie dos veces seguidas; y si Playnido se cierra en esos 15 s, o se apaga el
// PC porque la pantalla se ha quedado en negro, también: al salir o, si no ha dado tiempo, al volver a abrirse -pantalla-prueba.json-. Antes se
// quedaba puesto el modo sin confirmar)
const dispUndo = new Map();   // pantalla → { prev, cur, t }
const dispFile = () => ud('pantalla-prueba.json');
function dispMark() {
  if (dispUndo.size) disco.pon(dispFile(), JSON.stringify([...dispUndo].map(([dev, u]) => ({ dev, prev: u.prev, cur: u.cur }))));
  else try { fs.unlinkSync(dispFile()); } catch {}
}
async function dispBack(dev) {
  const u = dispUndo.get(dev); if (!u) return { ok: true };
  clearTimeout(u.t); dispUndo.delete(dev);
  const r = await display.setMode(dev, u.prev[0], u.prev[1], u.prev[2]).catch(err => ({ error: err.message }));
  dispMark(); return r;
}
async function dispPend() {   // (al abrir: lo que quedó a medias, si la pantalla sigue en el modo que se estaba probando)
  let l; try { l = JSON.parse(fs.readFileSync(dispFile(), 'utf8')); } catch { return; }
  const now = await display.list(), m3 = x => Array.isArray(x) && x.length === 3;
  for (const p of lista(l)) {
    const d = m3(p.prev) && m3(p.cur) && Array.isArray(now) && now.find(x => x.dev === p.dev);
    if (d && String(d.cur) === String(p.cur)) { logErr(`[pantalla] el cambio a ${p.cur.join('x')} quedó sin confirmar: vuelve a ${p.prev.join('x')}`); await display.setMode(p.dev, p.prev[0], p.prev[1], p.prev[2]).catch(logErr); }
  }
  if (Array.isArray(now) && !dispUndo.size) dispMark();
}
app.on('before-quit', e => {
  if (!dispUndo.size) return;
  e.preventDefault();   // (se sale en cuanto esté hecho, 1-2 s)
  Promise.race([Promise.all([...dispUndo.keys()].map(dispBack)), sleep(8000)]).catch(() => {}).then(() => { dispUndo.clear(); app.quit(); });
});
ipcMain.handle('displayList', async () => { const r = await display.list(); if (r && r.detail) { logErr(new Error('[pantalla] ' + r.detail)); delete r.detail; } return r; });
ipcMain.handle('displaySet', async (e, dev, w, h, hz) => {
  const l = await display.list();
  const d = Array.isArray(l) && l.find(x => x.dev === dev);
  if (!d) return { error: 'No encuentro esa pantalla' };
  const u = { prev: (dispUndo.get(dev) || { prev: d.cur }).prev, cur: [+w, +h, +hz] };
  const r = await display.setMode(dev, w, h, hz);
  if (r.ok) {
    const o = dispUndo.get(dev); if (o) clearTimeout(o.t);
    u.t = setTimeout(async () => { await dispBack(dev); send('displayReverted'); }, 15000);
    dispUndo.set(dev, u); dispMark();
  }
  return r;
});
ipcMain.handle('displayKeep', async (e, keep) => {
  let r = true;
  if (keep) { for (const u of dispUndo.values()) clearTimeout(u.t); dispUndo.clear(); dispMark(); }
  else for (const dev of [...dispUndo.keys()]) r = await dispBack(dev);
  return r;
});
ipcMain.handle('displayHdr', (e, dev, on) => display.setHdr(dev, !!on));
// (el usuario: «en ajustes de la capturadora, activar RTX HDR si se tiene NVIDIA») si la gráfica es NVIDIA y cómo está
ipcMain.handle('ceRtx', async (e, set) => {
  let nvidia = false;
  try { const g = await app.getGPUInfo('basic'); nvidia = (g.gpuDevice || []).some(d => d.vendorId === 0x10de); } catch {}
  if (!cePath) return { nvidia, on: false, ce: false };
  const cur = () => ((ce.settings().find(s => s.id === 'rtxhdr') || {}).value === '1');
  if (set != null && nvidia && cur() !== !!set) {
    if (await ceRunning()) return { nvidia, on: cur(), ce: true, error: 'Cierra la consola para cambiar estos ajustes' };
    ce.cycle('rtxhdr'); preRenew();
  }
  return { nvidia, on: cur(), ce: true };
});

// Solo pruebas (PLAYNIDO_DEBUG=1): lo de dentro, para probarlo con el inspector de Node
if (process.env.PLAYNIDO_DEBUG) global.__dbg = { webVfgStart, ceQuit, selfHwnd, apps, browser, ce, padSend, ww, get win() { return win; }, get webVfg() { return webVfg; }, get ceMode() { return ceMode; } };
