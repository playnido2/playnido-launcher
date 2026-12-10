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
  return s;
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
function wire(wc) {
  chromeHints(wc);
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
  wc.on('did-create-window', child => {
    popups.add(child);
    child.setMenuBarVisibility(false);
    try { if (win && !win.isDestroyed()) child.setBounds(win.getBounds()); } catch {}
    const front = () => { try { if (child.isDestroyed()) return; child.show(); child.setAlwaysOnTop(true, 'screen-saver'); child.moveTop(); child.focus(); child.webContents.focus(); } catch {} };
    front(); child.once('ready-to-show', front); child.webContents.once('did-finish-load', front);
    child.on('closed', () => { popups.delete(child); try { if (view) view.webContents.focus(); } catch {} });
    wire(child.webContents);
  });
}

function open(mainWin, url, opts = {}) {
  close(true);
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
  wire(view.webContents);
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
  view.webContents.loadURL(url);
  view.webContents.focus();
  if (opts.watch) watcher = setInterval(() => opts.watch(view && view.webContents), 2500);
}

function close(silent) {
  if (watcher) { clearInterval(watcher); watcher = null; }
  if (tvOn && view) { try { view.webContents.setZoomFactor(1); } catch {} }   // (el zoom de YouTube para teles se guarda por web: que no se quede para youtube.com normal)
  tvOn = false;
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

module.exports = { isTv: () => !!view && tvOn, open, close, isOpen, current, session: ses, vfgDetach, vfgAttach, vfgFocus, vfgHwnd, padHost, isPadHost, padHostsSend, PRELOAD };
