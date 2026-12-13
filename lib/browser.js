// Navegador de tiendas dentro de Playnido: se maneja con mando (browserpad.js) y con B se vuelve al launcher.
const { WebContentsView, BrowserWindow, ipcMain, session } = require('electron');
const path = require('path');

const PARTITION = 'persist:tiendas';
const TV_UA = 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.5) AppleWebKit/537.36 (KHTML, like Gecko) 85.0.4183.93/6.5 TV Safari/537.36';
const PRELOAD = path.join(__dirname, '..', 'browserpad.js');
let tvOn = false, win = null, view = null, popups = new Set(), onClose = null, watcher = null, intercept = null;

function ses() {
  const s = session.fromPartition(PARTITION);
  // Agente de navegador normal (sin "Electron"), para que las tiendas no rechacen el inicio de sesión.
  s.setUserAgent(s.getUserAgent().replace(/\s(Electron|Playnido|playnido|NexoPlay|nexoplay)\/\S+/g, ''));
  s.setPermissionRequestHandler((wc, p, cb, d) => cb(permiso(p, d)));
  s.setPermissionCheckHandler((wc, p, origin, d) => permiso(p, { securityOrigin: origin, ...d }));
  return s;
}
// Lo que puede pedir una web de aquí dentro. (12-12-2026) sin decirle nada, Electron contesta que sí a todo y no pregunta: cámara, micrófono, dónde
// estás, leer el portapapeles, avisos de Windows encima del juego y abrir cualquier programa del PC con un enlace (también un anuncio). Nada de eso
// hace falta en una tienda: no. Sí, el micrófono en el YouTube para teles (buscar con la voz) y los enlaces de las tiendas a su programa
const PERM_NO = new Set(['media', 'geolocation', 'notifications', 'midi', 'midiSysex', 'clipboard-read', 'deprecated-sync-clipboard-read', 'display-capture', 'idle-detection', 'window-management', 'local-fonts', 'fileSystem', 'hid', 'serial', 'usb']);
const ABRE_RX = /^(steam|com\.epicgames\.launcher|goggalaxy|uplay|origin2?|link2ea|battlenet|blizzard|riotclient|rockstar|itch|amazon-games|xbox|msxbox|msgamepass|ms-windows-store|discord|spotify|mailto):/i;
function permiso(p, d) {
  d = d || {};
  if (p === 'openExternal') return ABRE_RX.test(String(d.externalURL || ''));
  if (p === 'media') return tvOn && /^https:\/\/www\.youtube\.com(\/|$)/.test(String(d.securityOrigin || d.requestingUrl || '')) && [].concat(d.mediaTypes || d.mediaType || []).every(x => x === 'audio');
  return !PERM_NO.has(p);
}

function prefs() {
  return { preload: PRELOAD, partition: PARTITION, contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, autoplayPolicy: 'no-user-gesture-required', backgroundThrottling: false };
}

// (con la ventana de Playnido otra vez delante -tras el menú rápido o la imagen de la consola-, el foco a la web: si no, se lo quedaba
// la pantalla de Playnido de debajo y el mando no le llegaba)
function refocus() { setTimeout(() => { try { const h = host(); if (view && h && h.isFocused()) view.webContents.focus(); } catch {} }, 50); }
function fit() {
  const h = host();
  if (!h || !view) return;
  const [w, hh] = h.getContentSize();
  view.setBounds({ x: 0, y: 0, width: w, height: hh });
}

// ---------- la mejora de imagen con YouTube dentro de Playnido ----------
// (el usuario: "tarda mucho en cargar y se buguea al ponerlo el modo mejorado") la consola capturaba la ventana de Playnido entera: a
// pantalla completa no la podía poner a su tamaño de captura (1920x1080), le cortaba 32 px de arriba y al quitarla había que devolverle
// el tamaño. Ahora, con la mejora, la página de YouTube se pasa a una ventana suya sin marco de 1920x1080 píxeles, sin recargarse (el
// vídeo sigue donde iba), y la consola captura esa; al quitarla vuelve a la de Playnido, que no se ha movido
let vfgWin = null;
const host = () => (vfgWin && !vfgWin.isDestroyed() ? vfgWin : win);
const hwndOf = w => { try { return String(w.getNativeWindowHandle().readBigUInt64LE(0)); } catch { return ''; } };
function vfgDetach() {
  if (!view || !win || win.isDestroyed()) return null;
  if (vfgWin && !vfgWin.isDestroyed()) return hwndOf(vfgWin);
  const { BaseWindow, screen } = require('electron');
  const d = screen.getDisplayMatching(win.getBounds()), sf = d.scaleFactor || 1;
  // (BaseWindow: sin página propia, no gasta otro proceso)
  const w = vfgWin = new BaseWindow({ x: d.bounds.x, y: d.bounds.y, width: Math.round(1920 / sf), height: Math.round(1080 / sf), useContentSize: true, frame: false, show: false,
    skipTaskbar: true, hasShadow: false, fullscreenable: false, maximizable: false, minimizable: false, backgroundColor: '#000000', title: 'YouTube' });
  try { win.contentView.removeChildView(view); } catch {}
  w.contentView.addChildView(view);
  fit();
  w.on('resize', fit);
  w.on('focus', refocus);
  w.on('closed', () => { if (vfgWin === w) vfgAttach(); });
  return hwndOf(w);
}
// Delante y con el foco (el mando le llega a la página de YouTube solo con su ventana delante)
function vfgFocus() {
  const w = vfgWin;
  if (!w || w.isDestroyed()) return false;
  try { if (!w.isVisible()) w.show(); w.focus(); if (view) view.webContents.focus(); } catch {}
  return true;
}
function vfgAttach() {
  const w = vfgWin; vfgWin = null;
  if (w && !w.isDestroyed()) {
    try { if (view) w.contentView.removeChildView(view); } catch {}
    w.removeAllListeners('closed');
  }
  if (view && win && !win.isDestroyed()) { try { win.contentView.addChildView(view); } catch {} fit(); }
  if (w && !w.isDestroyed()) { try { w.destroy(); } catch {} }
}
const vfgHwnd = () => (vfgWin && !vfgWin.isDestroyed() ? hwndOf(vfgWin) : null);

// Enlaces especiales (como el de Nintendo al terminar el inicio de sesión): se capturan en vez de abrirse fuera.
function catchUrl(url) {
  if (intercept && url.startsWith(intercept.prefix)) { const cb = intercept.cb; intercept = null; setImmediate(() => cb(url)); return true; }
  return false;
}

// (el usuario: «al iniciar sesión en Riot Games me pone que el navegador puede no ser seguro») Google -y Riot con su botón de Google-
// mira, además del agente, las «pistas de cliente» (navigator.userAgentData y las cabeceras Sec-CH-UA): las de Electron no dicen «Google
// Chrome» y lo toma por una app incrustada. Se le dan las de un Chrome normal de la misma versión, con el protocolo de depuración de la
// propia página (no se ve nada; si falla, como antes)
// (12-12-2026, el usuario: «no puedo hacer verificaciones de seguridad de Key4Games con el mando, y con ratón al clicar tampoco») solo en esas
// webs. Con la depuración puesta en todas, la página decía una cosa y los marcos de la verificación -otro proceso, sin ella- otra, y además
// las verificaciones no dejan pasar con la depuración puesta: la rompía Playnido. Fuera de ahí, la página se ve tal cual es
const HINTS_RX = /(^|\.)(accounts\.google\.[a-z.]+|google\.com|youtube\.com|riotgames\.com|leagueoflegends\.com|playvalorant\.com)$/i;
const hintsFor = url => { try { return HINTS_RX.test(new URL(url).hostname); } catch { return false; } };
function chromeHints(wc) {
  try {
    if (tvOn || wc.debugger.isAttached()) return;
    const full = process.versions.chrome || '120.0.0.0', major = full.split('.')[0];
    const ua = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
    const brands = [{ brand: 'Google Chrome', version: major }, { brand: 'Chromium', version: major }, { brand: 'Not_A Brand', version: '24' }];
    const fullList = [{ brand: 'Google Chrome', version: full }, { brand: 'Chromium', version: full }, { brand: 'Not_A Brand', version: '24.0.0.0' }];
    const apply = () => wc.debugger.sendCommand('Emulation.setUserAgentOverride', { userAgent: ua, acceptLanguage: 'es-ES,es;q=0.9,en;q=0.8',
      userAgentMetadata: { brands, fullVersionList: fullList, fullVersion: full, platform: 'Windows', platformVersion: '15.0.0', architecture: 'x86', model: '', mobile: false, bitness: '64', wow64: false } }).catch(() => {});
    wc.debugger.attach('1.3');
    apply();
    wc.debugger.on('detach', () => {});
  } catch {}
}
// (12-12-2026) sin internet, o si una web no contesta, Electron deja una página vacía -en blanco- donde ni se carga el manejo con el mando: Ⓑ no hacía
// nada. Una de aquí: qué pasa y volver a intentarlo (Ⓑ vuelve a Playnido, como en las demás). Al volver internet, sola
function failPage(wc, url, code) {
  const t = (ext && ext.tx) || (s => s), h = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  let red = code !== -106; try { red = red && require('electron').net.isOnline(); } catch {}
  let n = ''; try { n = new URL(url).hostname.replace(/^www\./, ''); } catch {}
  const html = `<!doctype html><meta charset="utf-8"><title>Playnido</title><style>html{background:#0e121c;color:#f3f6fb;font:600 2.6vh "Segoe UI",sans-serif}body{margin:0;height:100vh;display:grid;place-content:center;justify-items:center;gap:3vh;text-align:center}h1{font-size:4.2vh;margin:0 8vw}p{margin:0;color:#aab4c8}a{background:#f3f6fb;color:#05070b;text-decoration:none;border-radius:99px;padding:1.8vh 4vh}</style>` +
    `<h1>${h(t(red ? 'Esta web no responde desde tu conexión' : 'Sin conexión a internet: conéctate y vuelve a intentarlo'))}</h1><p>${h(n)}</p><a href="${h(url)}" onclick="location.replace(this.href);return false">${h(t('Volver a intentarlo'))}</a><script>addEventListener('online',()=>location.replace(document.querySelector('a').href))</script>`;
  wc.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)).catch(() => {});
}
const onFail = wc => wc.on('did-fail-load', (e, code, desc, u, main) => { if (main && code !== -3 && /^https?:/i.test(u)) setImmediate(() => { if (!wc.isDestroyed()) failPage(wc, u, code); }); });
function wire(wc, url) {
  if (hintsFor(url)) chromeHints(wc);
  onFail(wc);
  wc.on('did-start-navigation', (e, u, inPlace, main) => {
    const d = e && e.url ? e : { url: u, isSameDocument: inPlace, isMainFrame: main };
    if (!d.isMainFrame || d.isSameDocument) return;
    if (hintsFor(d.url)) chromeHints(wc); else try { if (wc.debugger.isAttached()) wc.debugger.detach(); } catch {}
  });
  const stop = (e, url) => { if (catchUrl(url)) e.preventDefault(); };
  wc.on('will-navigate', stop);
  wc.on('will-redirect', stop);
  wc.on('will-frame-navigate', e => { if (catchUrl(e.url)) e.preventDefault(); });
  wc.setWindowOpenHandler(({ url }) => {
    if (catchUrl(url)) return { action: 'deny' };
    if (!/^https?:/.test(url)) return { action: 'deny' };
    return {
      action: 'allow',
      overrideBrowserWindowOptions: { parent: win, modal: false, autoHideMenuBar: false, width: 1100, height: 800, backgroundColor: '#ffffff', webPreferences: prefs() },
    };
  });
  // (el usuario: «en la web de Riot he dado a iniciar sesión con Google y no se puede hacer con el mando») la ventanita de Google se
  // abría pequeña y sin el foco: el mando (browserpad.js solo atiende a la ventana con foco) seguía en la página de detrás. Ahora ocupa la
  // pantalla de Playnido, encima, y se le da el foco; al cerrarse vuelve a la página
  wc.on('did-create-window', (child, det) => {
    popups.add(child);
    child.setMenuBarVisibility(false);
    try { if (win && !win.isDestroyed()) child.setBounds(win.getBounds()); } catch {}
    const front = () => { try { if (child.isDestroyed()) return; child.show(); child.setAlwaysOnTop(true, 'screen-saver'); child.moveTop(); child.focus(); child.webContents.focus(); } catch {} };
    front(); child.once('ready-to-show', front); child.webContents.once('did-finish-load', front);
    child.on('closed', () => { popups.delete(child); try { if (view) view.webContents.focus(); } catch {} });
    // (si se cae: fuera. Se quedaba en blanco encima de todo y sin el mando, que lo lleva su página)
    child.webContents.on('render-process-gone', () => { try { if (!child.isDestroyed()) child.destroy(); } catch {} });
    wire(child.webContents, det && det.url);
  });
}

// ---------- verificaciones «¿eres humano?» ----------
// (12-12-2026, el usuario: «haz que se puedan hacer siempre y en cualquier app o web») las hace siempre la persona: Playnido ni las resuelve ni
// las salta. Muchas webs no aceptan ningún navegador incrustado, por bien que se pulse la casilla: si la página entera es una verificación y no
// se pasa en unos segundos, se abre sola en el navegador de verdad (Chrome / Edge, con el mando como ratón: lib/apps.js openWeb) y esa web se
// recuerda 30 días para ir directa. Si la casilla va dentro de una página normal (un formulario), se ofrece el paso con un botón (R3 o el
// ratón). Nunca en lo que Playnido necesita ver terminar aquí (iniciar sesión en una cuenta: intercept, watch).
// ext: lo pone main.js { go(url, raw), read(), write(o) }
let ext = null, canExt = false, rawUrl = false, verAt = 0, verN = 0, verHost = '', verT = null;
const VER_WAIT = 12000, VER_DAYS = 30;
const setExternal = o => { ext = o; };
// (la web a la que va un enlace: la de dentro en los de afiliado)
function siteOf(url) {
  try { const u = new URL(url); for (const k of ['ued', 'ulp', 'murl']) { const v = u.searchParams.get(k); if (v && /^https?:/i.test(v)) return new URL(v).hostname.replace(/^www\./, '').toLowerCase(); } return u.hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; }
}
const verKnown = url => { try { const h = siteOf(url), t = h && (ext.read() || {})[h]; return !!t && Date.now() - t < VER_DAYS * 864e5; } catch { return false; } };
function verReset() { clearTimeout(verT); verT = null; verAt = 0; verN = 0; verHost = ''; }
function verOut(auto) {
  if (!view || !canExt || !ext) return false;
  const url = view.webContents.getURL(), raw = rawUrl; if (!/^https?:/i.test(url)) return false;
  verReset();
  if (auto) try { const o = ext.read() || {}, now = Date.now(); for (const k of Object.keys(o)) if (now - o[k] > VER_DAYS * 864e5) delete o[k]; o[siteOf(url)] = now; ext.write(o); } catch {}
  const go = ext.go; close(); go(url, raw, auto);
  return true;
}
// (full: la página entera es la verificación. Cada intento fallido la vuelve a cargar: el tiempo cuenta desde la primera)
function verFull(wc) {
  if (!view || wc !== view.webContents || !canExt) return;
  const h = siteOf(wc.getURL());
  if (h !== verHost) { verReset(); verHost = h; }
  if (!verAt) verAt = Date.now();
  clearTimeout(verT);
  verT = setTimeout(() => { if (view && view.webContents === wc && verAt) verOut(true); }, Math.max(0, VER_WAIT - (Date.now() - verAt)));
}
ipcMain.on('pad:verify', (e, d) => {
  const mine = !!view && e.sender === view.webContents;
  if (d === 'can') { e.returnValue = mine && canExt && !!ext; return; }
  if (!mine) return;
  if (d === 'full') verFull(e.sender); else if (d === 'ok') verReset(); else if (d === 'out') verOut(false);
});

function open(mainWin, url, opts = {}) {
  const may = !opts.tv && !opts.intercept && (!opts.watch || !!opts.extOk) && /^https?:/i.test(String(url));
  if (may && ext && verKnown(url)) { close(true); ext.go(url, true, false); return; }
  close(true);
  verReset(); canExt = may; rawUrl = !!opts.raw;
  win = mainWin;
  onClose = opts.onClose || null;
  tvOn = !!opts.tv;
  intercept = opts.intercept || null;
  ses();
  view = new WebContentsView({ webPreferences: prefs() });
  view.setBackgroundColor(opts.tv ? '#000000' : '#ffffff');
  // YouTube para teles (youtube.com/tv): se maneja con la cruceta como en una tele (browserpad.js lo ve y pasa a modo tele)
  if (opts.tv) view.webContents.setUserAgent(TV_UA);
  // (el usuario: "a qué viene que sea 720p el YouTube") con la escala de Windows (300 % en una tele 4K) la página medía 3840/3 x 2160/3 =
  // 1280x720 y YouTube para teles no daba más calidad que esa. Con el zoom a la inversa de la escala, la página mide lo que la pantalla
  // de verdad (4K) y deja elegir hasta 2160p; su interfaz se adapta al tamaño y se ve igual de grande
  if (opts.tv) {
    const wc = view.webContents;
    const z = () => { try { const f = 1 / (require('electron').screen.getDisplayMatching(win.getBounds()).scaleFactor || 1); if (Math.abs(wc.getZoomFactor() - f) > 0.01) wc.setZoomFactor(f); } catch {} };
    wc.on('dom-ready', z); wc.on('did-navigate-in-page', z);
  }
  win.contentView.addChildView(view);
  fit();
  win.on('resize', fit);
  win.on('focus', refocus);
  wire(view.webContents, url);
  // Teclado: Mayús+Esc también vuelve a Playnido.
  view.webContents.on('before-input-event', (e, i) => { if (i.type === 'keyDown' && i.key === 'Escape' && i.shift) { e.preventDefault(); close(); } });
  // (como una consola: si la página se cae -falta de memoria, un fallo de la web- se vuelve a cargar una vez; si se vuelve a caer en
  // menos de un minuto, se cierra y se vuelve a Playnido, en vez de dejar un recuadro en blanco que no responde al mando)
  { const me = view; let fellAt = 0;
    me.webContents.on('render-process-gone', (e, d) => {
      if (view !== me || (d && d.reason === 'clean-exit')) return;
      if (Date.now() - fellAt < 60000) { setTimeout(() => { if (view === me) close(); }, 300); return; }
      fellAt = Date.now();
      setTimeout(() => { try { if (view === me) me.webContents.reload(); } catch { if (view === me) close(); } }, 500);
    }); }
  view.webContents.loadURL(url).catch(() => {});   // (si falla: onFail)
  view.webContents.focus();
  if (opts.watch) watcher = setInterval(() => opts.watch(view && view.webContents), 2500);
}

function close(silent) {
  if (watcher) { clearInterval(watcher); watcher = null; }
  if (tvOn && view) { try { view.webContents.setZoomFactor(1); } catch {} }   // (el zoom de YouTube para teles se guarda por web: que no se quede para youtube.com normal)
  tvOn = false; verReset(); canExt = false;
  for (const p of popups) { try { p.close(); } catch {} }
  popups.clear();
  if (view && win) {
    // (con la mejora puesta, la página está en su ventana aparte: esa se cierra con ella)
    const w = vfgWin; vfgWin = null;
    try { (w && !w.isDestroyed() ? w : win).contentView.removeChildView(view); } catch {}
    if (w && !w.isDestroyed()) { w.removeAllListeners('closed'); try { w.destroy(); } catch {} }
    try { view.webContents.close(); } catch {}
    win.removeListener('resize', fit);
    win.removeListener('focus', refocus);
    view = null;
    win.webContents.focus();
    const cb = onClose; onClose = null;
    if (!silent) { win.webContents.send('browser-closed'); cb && cb(); }
  }
}

const isOpen = () => !!view;
const current = () => view && view.webContents;

// Las ventanas de Playnido con una app dentro (Discord): con «Mando como ratón: No», su página se maneja con el mando como la tienda
// (browserpad.js), con los mismos clics y teclas de aquí. Ⓑ en ellas es Esc (cierra menús y diálogos), no cerrar la ventana
const hosts = new Set();
function padHost(wc) {
  if (!wc || hosts.has(wc)) return;
  hosts.add(wc);
  wc.once('destroyed', () => hosts.delete(wc));
}
const isPadHost = wc => hosts.has(wc);
const padHostsSend = (ch, v) => { for (const wc of hosts) { try { if (!wc.isDestroyed()) wc.send(ch, v); } catch {} } };
function senderOk(e) {
  return (view && e.sender === view.webContents) || [...popups].some(p => p.webContents === e.sender) || hosts.has(e.sender);
}

ipcMain.on('pad:back', e => {
  if (hosts.has(e.sender)) { const wc = e.sender; wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); return; }
  const popup = [...popups].find(p => p.webContents === e.sender);
  if (popup) popup.close(); else if (view && e.sender === view.webContents) close();
});
// Clic con el mando. Como el de una persona (las verificaciones «¿eres humano?» miran cómo se mueve y pulsa el ratón):
// el ratón llega a su sitio en unos pasos con una curva, se baja, y se sube al soltar A (o, como pronto, a los ~90 ms).
const mouse = new WeakMap();   // webContents → { x, y, chain, downAt }
const wait = ms => new Promise(r => setTimeout(r, ms));
ipcMain.on('pad:click', (e, d) => {
  if (!senderOk(e)) return;
  const wc = e.sender;
  const m = mouse.get(wc) || { x: null, y: null, chain: Promise.resolve(), downAt: 0 };
  mouse.set(wc, m);
  const ok = () => !wc.isDestroyed();
  // (12-12-2026, el usuario: «no puedo hacer verificaciones de seguridad con el mando») los clics que manda Electron no llegan a los marcos de
  // otras webs, y ahí van esas casillas (y los pagos con tarjeta): ese clic va con el ratón de Windows (pad.exe), solo con la ventana delante
  if (d.phase === 'up' && m.real) { m.real = false; m.chain = m.chain.then(() => ext.mouse('up')).catch(() => {}); return; }
  if (d.phase === 'down' && d.real && ext && ext.mouse) {
    const w = view && wc === view.webContents ? BrowserWindow.getAllWindows().find(x => { try { return x.contentView.children.includes(view); } catch { return false; } }) : BrowserWindow.fromWebContents(wc);
    if (w && !w.isDestroyed() && w.isFocused()) {
      const b = w.getContentBounds(), z = wc.getZoomFactor() || 1;
      let p = { x: b.x + d.x * z, y: b.y + d.y * z }; try { p = require('electron').screen.dipToScreenPoint(p); } catch {}
      if (ext.mouse(`${Math.round(p.x)} ${Math.round(p.y)} down`)) { m.real = true; m.x = Math.round(d.x); m.y = Math.round(d.y); return; }
    }
  }
  if (d.phase === 'up') {
    m.chain = m.chain.then(async () => {
      const left = 70 + Math.random() * 50 - (Date.now() - m.downAt);
      if (left > 0) await wait(left);
      if (ok()) wc.sendInputEvent({ type: 'mouseUp', x: m.x, y: m.y, button: 'left', clickCount: 1 });
    }).catch(() => {});
    return;
  }
  const x = Math.round(d.x), y = Math.round(d.y);
  m.chain = m.chain.then(async () => {
    const x0 = m.x == null ? x + 60 + Math.random() * 80 : m.x, y0 = m.y == null ? y + 40 + Math.random() * 60 : m.y;
    const n = Math.hypot(x - x0, y - y0) < 4 ? 1 : 7 + Math.floor(Math.random() * 4);
    const bx = (x0 + x) / 2 + (Math.random() - 0.5) * 40, by = (y0 + y) / 2 + (Math.random() - 0.5) * 40;
    for (let i = 1; i <= n && ok(); i++) {
      const t = i / n, k = 1 - t;
      const px = i === n ? x : Math.round(k * k * x0 + 2 * k * t * bx + t * t * x), py = i === n ? y : Math.round(k * k * y0 + 2 * k * t * by + t * t * y);
      wc.sendInputEvent({ type: 'mouseMove', x: px, y: py });
      await wait(12 + Math.random() * 14);
    }
    await wait(30 + Math.random() * 40);
    m.x = x; m.y = y; m.downAt = Date.now();
    if (ok()) wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
    // (sin «up»: el clic de siempre)
    if (d.phase !== 'down') { await wait(70 + Math.random() * 50); if (ok()) wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 }); }
  }).catch(() => {});
});
ipcMain.on('pad:hover', (e, { x, y }) => {
  if (!senderOk(e)) return;
  const m = mouse.get(e.sender); if (m) { m.x = x; m.y = y; }
  e.sender.sendInputEvent({ type: 'mouseMove', x, y });
});
ipcMain.on('pad:key', (e, k) => {
  if (!senderOk(e)) return;
  const wc = e.sender;
  if (k.text) for (const ch of k.text) wc.sendInputEvent({ type: 'char', keyCode: ch });
  else if (k.code) { wc.sendInputEvent({ type: 'keyDown', keyCode: k.code }); if (k.code === 'Enter') wc.sendInputEvent({ type: 'char', keyCode: '\r' }); wc.sendInputEvent({ type: 'keyUp', keyCode: k.code }); }
});
ipcMain.on('pad:history', (e, dir) => {
  if (!senderOk(e)) return;
  const h = e.sender.navigationHistory;
  if (dir < 0 && h.canGoBack()) h.goBack();
  if (dir > 0 && h.canGoForward()) h.goForward();
});

module.exports = { onFail, setExternal, isTv: () => !!view && tvOn, open, close, isOpen, current, session: ses, vfgDetach, vfgAttach, vfgFocus, vfgHwnd, padHost, isPadHost, padHostsSend, PRELOAD };
