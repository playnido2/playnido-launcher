// Se inyecta en las webs de las tiendas: manejo completo con mando (foco, cursor, desplazamiento y teclado en pantalla).
// Los clics y las teclas los manda el proceso principal como eventos reales, para que funcionen en cualquier web.
const { ipcRenderer, webFrame } = require('electron');
// El idioma de Playnido (Ajustes › Idioma) también en las pistas y el teclado de aquí: sus textos, de la misma tabla
let I18N = null;
try { const r = ipcRenderer.sendSync('i18nDict'); I18N = r && r.lang !== 'es' ? r.dict : null; } catch {}
const tt = s => (I18N && I18N[s]) || s;
// En una ventana de Playnido con una app dentro (Discord) solo se maneja la página con el mando con «Mando como ratón: No»; con «Sí» el
// mando hace de ratón (pad.exe) y aquí no se hace nada. Si se cambia el ajuste con la app abierta, llega al momento. En la tienda, siempre
let APP = null;
try { APP = ipcRenderer.sendSync('pad:mode'); } catch {}
ipcRenderer.on('pad:mode', (e, m) => { APP = m; });
// El preload conserva el mando en su mundo aislado. El formulario de Microsoft
// no debe procesar también la cruceta (cambia de casilla en códigos de un solo uso).
if (!APP?.app && /(^|\.)(?:login\.live\.com|account\.live\.com|account\.microsoft\.com|login\.microsoftonline\.com|login\.microsoft\.com|redeem\.microsoft\.com)$/i.test(location.hostname)) {
  try {
    require('electron').contextBridge.executeInMainWorld({ func: () => {
      Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [null,null,null,null] });
    } });
  } catch {}
}
window.addEventListener('keydown', e => {
  if (oskOn && /^Arrow(Left|Right|Up|Down)$/.test(e.key) && performance.now() - directionAt < 200) {
    e.preventDefault();
    e.stopImmediatePropagation();
  }
}, true);
const padOn = () => !APP || !APP.app || !!APP.on;

// Las "claves de acceso" (passkeys) abren una ventana de Windows que no se maneja con mando.
// Se desactivan en estas webs para que ofrezcan usuario y contraseña, que sí se escriben con el teclado en pantalla.
// (el usuario: "sigue sin dejarme hacer la verificación de humano, ni con el ratón") las verificaciones de Cloudflare miran si las funciones
// del navegador están cambiadas: con esto puesto al cargar cualquier página, la verificación no pasaba nunca. Ahora solo se pone al
// tocar un campo de usuario o contraseña, y nunca en una página de verificación
const isChallenge = () => { try { return !!(window._cf_chl_opt || document.querySelector('#challenge-form,#challenge-stage,#cf-challenge-running,input[name="cf-turnstile-response"],.cf-turnstile,iframe[src*="challenges.cloudflare.com"],iframe[src*="hcaptcha.com"],iframe[src*="recaptcha"]') || /challenges\.cloudflare\.com$/.test(location.hostname) || /^(just a moment|un momento|un instant|einen moment|attention required)/i.test(document.title)); } catch { return false; } };
// (¿es la página ENTERA una verificación? su título, o casi nada más que la casilla)
const CAP_RX = 'iframe[src*="challenges.cloudflare.com"],iframe[src*="hcaptcha.com"],iframe[src*="recaptcha/"],iframe[src*="captcha-delivery.com"],iframe[src*="arkoselabs"],#px-captcha,.cf-turnstile,.h-captcha,.g-recaptcha';
const isFullChallenge = () => { try {
  if (/^(just a moment|un momento|un instant|einen moment|attention required|ci siamo quasi|um momento|请稍候|しばらくお待ち|잠시만|подождите|lütfen bekleyin|bir dakika)/i.test(document.title) || document.querySelector('#challenge-form,#challenge-stage,#challenge-error-text,script[src*="/cdn-cgi/challenge-platform/"][src*="/orchestrate/"]')) return true;
  return !!document.querySelector(CAP_RX) && !!document.body && document.body.innerText.trim().length < 500 && !document.querySelector(LOGIN + ',form input[type=text]');
} catch { return false; } };
// ¿Se puede pasar al navegador de verdad? (no al iniciar sesión en una cuenta de Playnido: lib/browser.js)
let verCan = null, verBtn = null, verWas = false;
const verOk = () => { if (verCan == null) { try { verCan = !!ipcRenderer.sendSync('pad:verify', 'can'); } catch { verCan = false; } } return verCan; };
const capShown = () => { for (const f of document.querySelectorAll(CAP_RX)) { const r = f.getBoundingClientRect(); if (r.width > 60 && r.height > 40 && r.bottom > 0 && r.top < innerHeight && getComputedStyle(f).visibility !== 'hidden') return true; } return false; };
function verLook() {
  if (TV || (APP && APP.app) || !document.body) return;
  const full = isFullChallenge();
  if (full) { verWas = true; ipcRenderer.send('pad:verify', 'full'); } else if (verWas || verLook.n == null) { verWas = false; ipcRenderer.send('pad:verify', 'ok'); }
  verLook.n = 1;
  const show = (full || capShown()) && verOk();
  if (show && !verBtn && ui) {
    verBtn = document.createElement('div'); verBtn.className = 'ver';
    verBtn.innerHTML = `<b class="bs">R3</b>${tt('¿No te deja pasar? Abrir en tu navegador')}`;
    verBtn.addEventListener('click', e => { if (e.isTrusted) ipcRenderer.send('pad:verify', 'out'); });
    ui.appendChild(verBtn);
  } else if (!show && verBtn) { verBtn.remove(); verBtn = null; }
}
if (window === window.top) setInterval(() => { try { verLook(); } catch {} }, 1500);
let passkeysOff = false;
function noPasskeys() {
  if (passkeysOff || isChallenge()) return;
  passkeysOff = true;
  try { webFrame.executeJavaScript(`(() => { try {
    const deny = () => Promise.reject(new DOMException('Las claves de acceso no están disponibles aquí', 'NotAllowedError'));
    if (navigator.credentials) { navigator.credentials.get = deny; navigator.credentials.create = deny; }
    if (window.PublicKeyCredential) {
      PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable = () => Promise.resolve(false);
      PublicKeyCredential.isConditionalMediationAvailable = () => Promise.resolve(false);
    }
  } catch (e) {} })()`); } catch {}
}
// (en cuanto hay un formulario de inicio de sesión en la página, o al tocar un campo de texto)
const LOGIN = 'input[type=password],input[type=email],input[autocomplete~=username],input[autocomplete~=webauthn],input[name*=user i],input[name*=login i]';
addEventListener('DOMContentLoaded', () => { if (document.querySelector(LOGIN)) noPasskeys(); else setTimeout(() => { if (document.querySelector(LOGIN)) noPasskeys(); }, 1500); });
addEventListener('focusin', e => { const t = e.target; if (t && (t.tagName === 'INPUT' || t.isContentEditable)) noPasskeys(); }, true);
// (11-12-2026, el usuario: «el cursor del ratón de las apps hazlo en todas como el de Discord, que es azul y redondo») el cursor de la página,
// también con un ratón de verdad, es el círculo azul con borde blanco del mando (.cur), con el centro como punta. Solo en la raíz: lo que
// la página pone a propósito (la mano en un enlace, nada sobre el vídeo) se respeta. Hoja construida (la CSP de las webs no la bloquea);
// si la página no deja imágenes «data:», el de siempre
function blueCursor() {
  try {
    if (!document.documentElement || blueCursor.done) return;
    blueCursor.done = true;
    const svg = "<svg xmlns='http://www.w3.org/2000/svg' width='32' height='32'><circle cx='16.4' cy='17.6' r='12.5' fill='rgba(0,0,0,.28)'/><circle cx='16' cy='16' r='11' fill='rgba(122,162,255,.6)' stroke='white' stroke-width='3'/></svg>";
    const sh = new CSSStyleSheet();
    sh.replaceSync(`html{cursor:url("data:image/svg+xml,${encodeURIComponent(svg)}") 16 16,auto}html[data-pn-nocur],html[data-pn-nocur] *{cursor:none!important}`);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sh];
  } catch {}
}
addEventListener('DOMContentLoaded', blueCursor);
// (la página de lib/browser.js para una web que no contesta: Ⓐ, sin moverse, lo vuelve a intentar)
addEventListener('DOMContentLoaded', () => { if (location.protocol === 'data:' && window === window.top) cur = document.querySelector('a[href]'); });
// (12-12-2026, el usuario, con 2 pantallas: «al cerrar Discord se queda el cursor azul») con el mando, el cursor de la página no se ve: el del
// mando es el suyo (.cur, sale al mover el stick izquierdo). pad.exe aparta el de Windows a un borde de la pantalla y ahí, encima de la página,
// se veía medio círculo azul. Un ratón de verdad lo vuelve a enseñar; no cuentan los movimientos que manda Playnido con el mando (pad:hover,
// pad:click: un momento) ni los de llevarlo a un borde (un atributo y no una clase: la página -Discord- rehace las clases de <html>)
let synthUntil = 0;
function noCur(on) {
  try {
    const h = document.documentElement;
    if (!h || h.hasAttribute('data-pn-nocur') === on) return;
    if (on) h.setAttribute('data-pn-nocur', ''); else h.removeAttribute('data-pn-nocur');
  } catch {}
}
addEventListener('mousemove', e => {
  if (performance.now() < synthUntil || (!e.movementX && !e.movementY)) return;   // (sin moverse: la ventana ha salido debajo del cursor)
  if (e.clientX <= 1 || e.clientY <= 1 || e.clientX >= innerWidth - 2 || e.clientY >= innerHeight - 2) return;
  noCur(false);
}, true);

const KEYS = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', 'ñ'],
  ['z', 'x', 'c', 'v', 'b', 'n', 'm', '@', '.', '-'],
  ['⇧', '_', '!', '?', ',', '#', '+', '/', '⌫', '⏎'],
  ['SIGUIENTE', 'ESPACIO'],
];

let host, ui, ring, cursor, osk, hint, cur = null, curs = { x: 0, y: 0, on: false, t: 0 };
let directionAt = -1e9, padAt = -1e9;   // (la última vez que se tocó el mando)
let oskOn = false, oskR = 1, oskC = 0, shift = false, prev = [], held = null, next = 0;

function build() {
  if (host || !document.documentElement) return;
  host = document.createElement('div');
  host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;width:auto;height:auto;margin:0;padding:0;border:0;background:none;overflow:visible';
  ui = host.attachShadow({ mode: 'closed' });
  const css = `
  .ring{position:fixed;box-sizing:border-box;border:4px solid #7aa2ff;border-radius:10px;box-shadow:0 0 0 4px rgba(122,162,255,.3),0 0 24px rgba(122,162,255,.6);transition:all .12s;display:none}
  .cur{position:fixed;width:26px;height:26px;margin:-13px 0 0 -13px;border-radius:50%;border:3px solid #fff;background:rgba(122,162,255,.55);box-shadow:0 2px 10px rgba(0,0,0,.6);display:none}
  .hint{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);background:rgba(10,14,22,.92);color:#f3f6fb;font:600 15px "Segoe UI",sans-serif;padding:10px 18px;border-radius:999px;display:flex;gap:18px;white-space:nowrap;box-shadow:0 8px 30px rgba(0,0,0,.5);transition:opacity .4s}
  .hint b{display:inline-grid;place-items:center;min-width:24px;height:24px;border-radius:12px;margin-right:6px;color:#05070b;font-size:12px;padding:0 6px}
  .osk.top{top:16px;bottom:auto}
  .ver{position:fixed;right:18px;top:18px;pointer-events:auto;cursor:pointer;background:#f3f6fb;color:#05070b;font:700 16px "Segoe UI",sans-serif;padding:12px 20px;border-radius:999px;box-shadow:0 8px 30px rgba(0,0,0,.5)}
  .ver b{display:inline-grid;place-items:center;min-width:28px;height:24px;border-radius:12px;margin-right:8px;font-size:12px;padding:0 6px}
  .osk{position:fixed;left:50%;bottom:12px;transform:translateX(-50%);display:none;box-sizing:border-box;
    width:min(94vw,116vh,1320px);padding:clamp(10px,2.1vh,32px);border:1px solid #d5e7ff29;border-radius:clamp(14px,2.7vh,36px);
    background:radial-gradient(ellipse at 86% 0%,#263d5e,transparent 58%),linear-gradient(125deg,#142238,#0c1421);
    color:#f4f8ff;box-shadow:0 2vh 6vh #01061270;font:600 clamp(12px,min(1.7vw,2.4vh),32px)/1.2 "Segoe UI",sans-serif;
    --gap:clamp(4px,.72vh,12px);direction:ltr;letter-spacing:normal;text-align:left}
  .pv{padding:.49em .7em;border-radius:.6em;background:#070e1caa;box-shadow:inset 0 0 0 1px #acd5ff50;
    font-size:1.08em;white-space:pre;overflow:hidden;margin-bottom:1.5vh}
  .pv::after{content:'';display:inline-block;width:2px;height:1em;vertical-align:-.1em;background:#86cdff;margin-left:.11em}
  .row{display:grid;grid-template-columns:repeat(10,minmax(0,1fr));gap:var(--gap);margin-bottom:var(--gap)}
  .row.end{grid-template-columns:3fr 7fr;margin-top:1.3vh}
  .k{height:clamp(24px,5.55vh,90px);display:grid;place-items:center;border-radius:clamp(6px,1vh,14px);
    background:#d8eaff16;box-shadow:inset 0 0 0 1px #d7edff0f;transition:background .1s,box-shadow .1s;line-height:1}
  .pv+.row .k{background:#6c9cde29;color:#c0ddff}
  .k.tool{background:#070e1b70;font-size:.88em}
  .k.active{color:#9ed6ff;background:#38639a}
  .k.accept{background:#98d2ff;color:#08182c}
  .osk .row .k.on{background:#eff7ff;color:#071122;box-shadow:0 0 0 1px #101e34,0 0 0 3px #80beff}
  .oh{padding-top:.56vh;text-align:center;color:#c5d6ec;font-size:.78em;font-weight:550;line-height:1.45}
  @media(prefers-reduced-motion:reduce){.k{transition:none}}
  .bb{background:#ff5a5a}.bx{background:#5aa0ff}.by{background:#ffd23f}.bs{background:#ddd}`;
  // Hoja construida por código: la política de seguridad (CSP) de las tiendas no la bloquea, a diferencia de un <style>.
  const sheet = new CSSStyleSheet(); sheet.replaceSync(css); ui.adoptedStyleSheets = [sheet];
  ui.innerHTML = `<div class="ring"></div><div class="cur"></div><div class="osk"></div>
  <div class="hint"><span><b class="bb">B</b>${APP && APP.app ? tt('Cerrar') : tt('Volver a Playnido')}</span><span><b class="bx">X</b>${tt('Página anterior')}</span><span><b class="by">Y</b>${tt('Teclado')}</span><span><b class="bs">L</b>${tt('Cursor')}</span><span><b class="bs">R</b>${tt('Desplazar')}</span></div>`;
  ring = ui.querySelector('.ring'); cursor = ui.querySelector('.cur'); osk = ui.querySelector('.osk'); hint = ui.querySelector('.hint');
  document.documentElement.appendChild(host);
  setTimeout(() => { hint.style.opacity = '.35'; }, 6000);
  hint0 = hint.innerHTML;
  drawOsk();
}
// Un aviso en las pistas de abajo, un rato; después, las de siempre (antes el aviso se quedaba y ya no se sabía qué hacía cada botón)
let hint0 = '', hintT = 0;
function tell(txt, ms) {
  if (!hint) return;
  hint.textContent = txt; hint.style.opacity = '1';
  clearTimeout(hintT); hintT = setTimeout(() => { hint.innerHTML = hint0; hint.style.opacity = '.35'; }, ms);
}
// Un <dialog> de la web va en la capa de arriba de la página, por encima de cualquier z-index: el teclado, el marco y el cursor quedaban detrás.
// Con uno abierto, lo de Playnido se pone también en esa capa
let topOf = null;
function onTop() {
  let d = null; try { d = document.querySelector('dialog:modal'); } catch {}
  if (d === topOf || !host) return;
  topOf = d;
  try { if (host.matches(':popover-open')) host.hidePopover(); if (d) { host.popover = 'manual'; host.showPopover(); } else host.removeAttribute('popover'); } catch {}
}

// Verificaciones «¿eres humano?» (Cloudflare Turnstile, reCAPTCHA, hCaptcha, «mantén pulsado»): están dentro de marcos o de partes
// cerradas de la página, así que no se ven como botones. Se buscan aparte y se puede ir a ellas con la cruceta (salen las primeras);
// A pulsa en su casilla y, si es de «mantener pulsado», mientras se mantiene A se mantiene el clic.
const capPt = new WeakMap();
function captchas() {
  const out = [], add = (el, pt) => { if (!el || out.includes(el)) return; const r = el.getBoundingClientRect(); if (r.width < 40 || r.height < 30) return; capPt.set(el, pt); out.push(el); };
  const box = (dx, dy) => r => ({ x: r.left + Math.min(dx, r.width / 2), y: r.top + (dy == null ? r.height / 2 : dy) });
  try {
    // Turnstile: su campo oculto está junto a la caja (que va en una parte cerrada): la caja es el antepasado con su tamaño
    for (const inp of document.querySelectorAll('input[name="cf-turnstile-response"],input[name="cf-chl-widget"],input[id^="cf-chl-widget"]')) {
      let e = inp.parentElement;
      while (e && e !== document.body) { const r = e.getBoundingClientRect(); if (r.width >= 240 && r.height >= 50) break; e = e.parentElement; }
      if (e && e !== document.body) add(e, box(32));
    }
    for (const e of document.querySelectorAll('.cf-turnstile,iframe[src*="challenges.cloudflare.com"]')) add(e, box(32));
    for (const e of document.querySelectorAll('iframe[title="reCAPTCHA"],iframe[src*="recaptcha/api2/anchor"],iframe[src*="recaptcha/enterprise/anchor"]')) add(e, box(28, 39));
    for (const e of document.querySelectorAll('iframe[src*="hcaptcha.com"][src*="checkbox"],iframe[title*="hCaptcha"][title*="casilla"],iframe[title*="checkbox"][src*="hcaptcha"]')) add(e, box(32, 39));
    for (const e of document.querySelectorAll('#px-captcha,[id^="px-captcha"]')) add(e, r => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 }));
    // las ventanas de imágenes (reCAPTCHA / hCaptcha): con el cursor libre (stick izquierdo) y A
  } catch {}
  return out;
}
// Lo que hay en un punto y lo que tiene el foco, también dentro de las partes aparte de la página (shadow DOM)
const at = (x, y) => { let e = document.elementFromPoint(x, y); for (let d; e && e.shadowRoot && (d = e.shadowRoot.elementFromPoint(x, y)) && d !== e;) e = d; return e; };
const active = () => { let a = document.activeElement; while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement; return a; };
// (¿en ese punto está él? Vale lo que lleva dentro, también en una parte aparte, y la etiqueta de su casilla o de su campo puesta encima)
const inside = (e, t) => { for (let n = t; n; n = n.assignedSlot || n.parentNode || n.host) if (n === e) return true; return false; };
const hits = (e, p) => { const t = at(p.x, p.y), l = t && t.closest && t.closest('label'); return !!t && (inside(e, t) || (!!l && l.control === e)); };
// Dónde pulsar: en su centro, si ahí está él. En un enlace partido en dos líneas el centro cae fuera, y una tarjeta puede llevar un adorno encima (el
// descuento, un icono): entonces, en otro punto suyo. null: tapado del todo (por una ventana de la web, p. ej.)
function spot(e) {
  const r = e.getBoundingClientRect(), q = [...e.getClientRects()].filter(b => b.width > 4 && b.height > 4), pt = (b, x, y) => ({ x: Math.round(b.left + b.width * x), y: Math.round(b.top + b.height * y) });
  const L = (q.length > 1 ? q : [r]).map(b => pt(b, 0.5, 0.5)).concat([[0.12, 0.5], [0.88, 0.5], [0.5, 0.15], [0.5, 0.85]].map(([x, y]) => pt(r, x, y)));
  if (hits(e, L[0])) return L[0];
  // (lo tapa algo más grande que él, una ventana o su fondo: no hace falta mirar en más sitios)
  const t = at(L[0].x, L[0].y), b = q.length < 2 && t && !t.contains(e) && t.getBoundingClientRect();
  if (b && b.left <= r.left && b.top <= r.top && b.right >= r.right && b.bottom >= r.bottom) return null;
  return L.slice(1).find(p => hits(e, p)) || null;
}
const pointOf = e => { const r = e.getBoundingClientRect(), f = capPt.get(e); return f ? f(r) : spot(e) || { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
let capSeen = null;

const SEL = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=option],[role=checkbox],[role=radio],[role=switch],[tabindex]:not([tabindex="-1"])';
// (las partes aparte de la página, shadow DOM: se buscan como mucho cada 2 s, que hay que mirar todos los elementos)
let roots = [], rootsAt = -1e9;
function shadows() {
  if (performance.now() - rootsAt > 2000) {
    rootsAt = performance.now(); roots = [];
    const look = r => { for (const e of r.querySelectorAll('*')) if (e.shadowRoot) { roots.push(e.shadowRoot); look(e.shadowRoot); } };
    look(document);
  }
  return roots;
}
// (fuera de lo que se ve de una lista que se desplaza: se llega a ella y la lista baja sola)
function clipped(e) {
  const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
  for (let b = e.parentElement; b && b !== document.body; b = b.parentElement) {
    const s = getComputedStyle(b), q = /(auto|scroll)/.test(s.overflowY + s.overflowX) && b.getBoundingClientRect();
    if (q && (y < q.top || y > q.bottom || x < q.left || x > q.right)) return true;
  }
  return false;
}
// (una ventana de la propia web abierta: lo de detrás no cuenta)
const modal = () => { try { return [...document.querySelectorAll('dialog:modal,[aria-modal="true"]')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 40 && r.height > 40 && getComputedStyle(e).visibility !== 'hidden'; }).pop(); } catch { return null; } };
function candidates() {
  const H = innerHeight, W = innerWidth, out = [];
  let m = modal();
  for (const e of [document, ...shadows()].flatMap(r => [...r.querySelectorAll(SEL)])) {
    if (e.disabled) continue;
    const r = e.getBoundingClientRect();
    if (r.width < 6 || r.height < 6 || r.bottom < -H || r.top > H * 2 || r.right < 0 || r.left > W) continue;
    const s = getComputedStyle(e);
    // (las casillas hechas a medida son una transparente encima del dibujo)
    if (s.visibility === 'hidden' || (s.opacity === '0' && !/^(checkbox|radio)$/.test(e.type)) || s.pointerEvents === 'none') continue;
    out.push(e);
  }
  // (una que no tapa la página -el aviso de cookies de abajo- no encierra la cruceta: se mira en unos cuantos de fuera si se pueden pulsar)
  if (m) {
    const l = out.filter(e => onView(e) && !inside(m, e)), q = l.filter((e, i) => i % Math.ceil(l.length / 8) === 0);
    if (q.filter(spot).length * 2 > q.length) m = null;
  }
  return captchas().concat(m ? out.filter(e => inside(m, e)) : out);
}
const onView = e => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth; };
// Por orden, el primero que se puede pulsar: uno a la vista pero tapado por otra cosa no vale (Ⓐ pulsaría lo de encima). Se mira solo en los más
// cercanos: preguntarlo de todos en cada pulsación daba tirones en las webs con muchas cosas
const firstOk = l => l.slice(0, 60).find(e => !onView(e) || capPt.has(e) || spot(e) || clipped(e));
const center = r => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });

function select(e) {
  cur = e; selAt = performance.now();
  curs.on = false;
  const r = e.getBoundingClientRect();
  rolls = r.top < 60 || r.bottom > innerHeight - 80 ? 'center' : clipped(e) ? 'nearest' : '';
  if (rolls) e.scrollIntoView({ block: rolls, inline: 'nearest', behavior: 'smooth' });
  sound('move');
}
let rolls = '';   // (al elegirlo, la página se está moviendo hasta él)

// (el elegido, si sigue en la página y se ve: un menú que se cierra al pulsar deja su opción sin tamaño, y Ⓐ pulsaba en la esquina de la web)
const alive = e => !!e && e.isConnected && e.getClientRects().length > 0;
let lastAt = null, selAt = -1e9;   // (dónde estaba el último elegido y cuándo se eligió: si desaparece, se sigue desde el que quede más cerca)
function move(dir) {
  // (has bajado la página con el stick derecho y el elegido ya no se ve, o lo tapa una ventana de la web: se sigue desde lo que hay a la vista.
  // Antes volvía arriba, a su lado)
  const q = alive(cur) && performance.now() - selAt > 900 ? cur.getBoundingClientRect() : null, up = !!q && q.bottom < 0, down = !!q && q.top > innerHeight;
  const gone = up || down || (!!q && !capPt.has(cur) && !spot(cur) && !clipped(cur));
  if (gone) lastAt = { x: q.left + q.width / 2, y: up ? 0 : down ? innerHeight : q.top + q.height / 2 };
  if (gone || !alive(cur)) {
    const c = candidates().filter(e => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight; });
    const far = e => { const q = center(e.getBoundingClientRect()); return Math.hypot(q.x - lastAt.x, q.y - lastAt.y); };
    const e = firstOk(lastAt && !capPt.has(c[0]) ? c.map(e => [far(e), e]).sort((a, b) => a[0] - b[0]).map(x => x[1]) : c);
    if (e) select(e);
    return;
  }
  const r0 = cur.getBoundingClientRect(), a = center(r0);
  const l = [];
  for (const e of candidates()) {
    if (e === cur || e.contains(cur) || cur.contains(e)) continue;
    const b = center(e.getBoundingClientRect()), dx = b.x - a.x, dy = b.y - a.y;
    if (!{ l: dx < -8, r: dx > 8, u: dy < -8, d: dy > 8 }[dir]) continue;
    const h = dir === 'l' || dir === 'r';
    const d = (h ? Math.abs(dx) : Math.abs(dy)) + (h ? Math.abs(dy) * 3 : Math.abs(dx) * 0.5);
    l.push([d, e]);
  }
  const best = firstOk(l.sort((a, b) => a[0] - b[0]).map(x => x[1]));
  if (best) select(best);
  else if (dir === 'u' || dir === 'd') scrollAt(a.x, a.y, dir === 'd' ? innerHeight * 0.85 : -innerHeight * 0.85);
}

function scrollAt(x, y, dy, instant) {
  const behavior = instant ? 'auto' : 'smooth';
  let el = document.elementFromPoint(x, y);
  while (el && el !== document.body && el !== document.documentElement) {
    const s = getComputedStyle(el);
    if (/(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 4) { el.scrollBy({ top: dy, behavior }); return; }
    el = el.parentElement;
  }
  scrollBy({ top: dy, behavior });
}

// A hace de botón del ratón: al pulsar, se baja (llegando con el ratón como una persona) y al soltar, se sube
let pressing = false;
// (el punto cae en un marco de otra web o en una verificación, que puede ir en una parte cerrada: el clic, con el ratón de Windows)
function inFrame(p) {
  try {
    const e = document.elementFromPoint(p.x, p.y);
    if (e && /^(IFRAME|FRAME|OBJECT|EMBED)$/.test(e.tagName)) return true;
    return isFullChallenge() || captchas().some(c => { const r = c.getBoundingClientRect(); return p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom; });
  } catch { return false; }
}
function press() {
  let p;
  if (curs.on) { p = { x: curs.x, y: curs.y }; curs.t = performance.now(); }
  else if (alive(cur)) {
    // (Ⓐ con la página aún moviéndose hasta él: se llega ya. El clic sale un momento después y caía en lo que hubiera pasado por ahí)
    if (rolls && performance.now() - selAt < 1000) cur.scrollIntoView({ block: rolls, inline: 'nearest', behavior: 'instant' });
    p = pointOf(cur);
  }
  if (!p) return;
  sound('select');
  pressing = true;
  synthUntil = performance.now() + 800;   // (el ratón que llega al sitio en unos pasos: no es uno de verdad)
  ipcRenderer.send('pad:click', { x: Math.round(p.x), y: Math.round(p.y), phase: 'down', real: inFrame(p) });
}
function release() {
  if (!pressing) return;
  pressing = false;
  ipcRenderer.send('pad:click', { phase: 'up' });
  setTimeout(() => { if (isText(active())) openOsk(true); }, 250);
}
// Las listas desplegables (el país, la fecha de nacimiento…) abren la suya, que no está en la página: mientras está abierta, la cruceta va por sus
// opciones, Ⓐ elige y Ⓑ la cierra. Antes la cruceta se iba a otro botón y no se podía elegir nada. (Elige el tabulador y no Intro, que además
// enviaría el formulario)
let sel = null, selI = 0;
const isOpen = e => { try { return e.matches(':open'); } catch { return false; } };
function selPad(p, ed, ly, t) {
  const key = code => ipcRenderer.send('pad:key', { code });
  const v = p(12) || ly < -0.6 ? 'Up' : p(13) || ly > 0.6 ? 'Down' : null;
  if (v) { if (held !== v || t > next) { key(v); sound('move'); next = t + (held === v ? 90 : 330); held = v; } } else held = null;
  if (ed(0) || ed(9)) { key('Tab'); sound('select'); sel = null; } else if (ed(1)) {
    // (Chromium, en Windows, al cerrarla con Escape deja puesta la marcada: Ⓑ es «no cambiar nada»)
    const e = sel, i = selI; key('Escape'); sound('back'); sel = null;
    setTimeout(() => { if (e.selectedIndex !== i) { e.selectedIndex = i; for (const t of ['input', 'change']) e.dispatchEvent(new Event(t, { bubbles: true })); } }, 120);
  }
}
const isText = e => e && (e.tagName === 'TEXTAREA' || e.isContentEditable ||
  (e.tagName === 'INPUT' && !/^(button|submit|checkbox|radio|range|color|file|image|reset)$/i.test(e.type)));

function preview() {
  const e = active();
  if (!isText(e)) return '';
  const v = e.isContentEditable ? e.innerText : e.value || '';
  return e.type === 'password' ? '•'.repeat(v.length) : v;
}
function drawOsk() {
  if (!oskOn) { osk.replaceChildren(); return; }
  // Al navegar solo se mueve el foco. La escritura no vuelve a construir las filas.
  if (!osk.firstElementChild || osk.dataset.upper !== String(shift)) {
    osk.dataset.upper = String(shift);
    osk.innerHTML = '<div class="pv"></div>' + KEYS.map((row, r) =>
      '<div class="row' + (r === KEYS.length - 1 ? ' end' : '') + '">' + row.map(k => {
        const name = k === 'ESPACIO' ? tt('Espacio') : k === 'SIGUIENTE' ? tt('Siguiente ⇥') : shift && k.length === 1 ? k.toUpperCase() : k;
        const cls = k === '⏎' ? 'accept' : k === '⇧' && shift ? 'active' : k.length > 1 || k === '⌫' || k === '⇧' ? 'tool' : '';
        return '<div class="k ' + cls + '">' + name + '</div>';
      }).join('') + '</div>').join('') + '<div class="oh"></div>';
    osk.querySelector('.oh').textContent = tt('Ⓐ escribir · Ⓧ borrar · Ⓨ espacio · LB / RB mover · LT mayúsculas · Start intro · Ⓑ cerrar');
  }
  const field = osk.firstElementChild, text = preview();
  if (field.textContent !== text) { field.textContent = text; field.scrollLeft = field.scrollWidth; }
  osk.querySelector('.k.on')?.classList.remove('on');
  osk.children[oskR + 1].children[oskC].classList.add('on');
}
let lift = 0;
function setLift(px) {
  px = Math.max(0, Math.round(px));
  if (px === lift || !document.body) return;
  lift = px;
  const b = document.body.style;
  b.transition = 'transform .18s ease-out';
  b.transform = px ? `translateY(-${px}px)` : '';
}
function fitField() {
  if (!oskOn) { setLift(0); return; }
  const e = active();
  if (!isText(e)) return;
  const h = osk.getBoundingClientRect().height, gap = 24;
  const r0 = e.getBoundingClientRect(), r = { top: r0.top + lift, bottom: r0.bottom + lift };   // (posición sin el desplazamiento actual)
  if (r.bottom + gap <= innerHeight - h - 12) { osk.classList.remove('top'); setLift(0); return; }   // cabe con el teclado abajo
  if (r.top - gap >= h + 16) { osk.classList.add('top'); setLift(0); return; }                        // cabe con el teclado arriba
  osk.classList.remove('top');
  setLift(r.bottom + gap - (innerHeight - h - 12));
}
function openOsk(on) {
  oskOn = on;
  held = null; next = 0;
  osk.style.display = on ? 'block' : 'none';
  drawOsk();
  fitField();
}
function oskMove(dir) {
  const last = KEYS.length - 1, r = oskR, c = oskC;
  if (dir === 'u') oskR = Math.max(0, r - 1);
  if (dir === 'd') oskR = Math.min(last, r + 1);
  if (dir === 'l') oskC = Math.max(0, c - 1);
  if (dir === 'r') oskC = Math.min(KEYS[r].length - 1, c + 1);
  if (r !== last && oskR === last) { oskMove.column = c; oskC = c < 3 ? 0 : 1; }
  if (r === last && oskR !== last) oskC = (oskMove.column < 3) === (c === 0) ? oskMove.column : c ? 6 : 1;
  if (r !== oskR || c !== oskC) { sound('move'); drawOsk(); }
}
function oskPress() {
  const k = KEYS[oskR][oskC];
  sound('select');
  if (k === '⇧') { shift = !shift; drawOsk(); return; }
  setTimeout(drawOsk, 80);
  if (k === '⌫') return ipcRenderer.send('pad:key', { code: 'Backspace' });
  if (k === '⏎') { openOsk(false); return ipcRenderer.send('pad:key', { code: 'Enter' }); }
  // Siguiente: pasa al campo de después (del correo a la contraseña) con el teclado abierto
  if (k === 'SIGUIENTE') { ipcRenderer.send('pad:key', { code: 'Tab' }); setTimeout(() => { const a = active(); if (isText(a)) { cur = a; openOsk(true); } else openOsk(false); }, 150); return; }
  ipcRenderer.send('pad:key', { text: k === 'ESPACIO' ? ' ' : shift ? k.toUpperCase() : k });
}

// Sonidos suaves, iguales que en el launcher (clic corto + campanita).
let ac;
function sound(kind) {
  try {
    ac = ac || new AudioContext();
    const t = ac.currentTime + 0.005;
    const click = (freq, vol) => {
      const buf = ac.createBuffer(1, ac.sampleRate * 0.02, ac.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 6);
      const s = ac.createBufferSource(), bp = ac.createBiquadFilter(), g = ac.createGain();
      s.buffer = buf; bp.type = 'bandpass'; bp.frequency.value = freq; bp.Q.value = 1.2; g.gain.value = vol;
      s.connect(bp).connect(g).connect(ac.destination); s.start(t);
    };
    const bell = (f, at, len, vol) => {
      for (const [mul, v, dec] of [[1, 1, 1], [2.01, 0.28, 0.45]]) {
        const o = ac.createOscillator(), g = ac.createGain();
        o.frequency.value = f * mul;
        g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(vol * v, at + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, at + len * dec);
        o.connect(g).connect(ac.destination); o.start(at); o.stop(at + len * dec + 0.05);
      }
    };
    if (kind === 'move') { click(3200, 0.1); bell(1760, t, 0.07, 0.007); }
    else if (kind === 'select') { click(2400, 0.3); bell(1318.5, t, 0.4, 0.05); bell(1975.5, t + 0.045, 0.45, 0.03); }
    else if (kind === 'back') { click(1800, 0.3); bell(1174.7, t, 0.3, 0.04); bell(880, t + 0.05, 0.35, 0.03); }
    else { click(2400, 0.25); }
  } catch {}
}

// YouTube para teles (youtube.com/tv): se maneja como en una tele, con teclas (su propia interfaz ya está hecha para eso).
// Cruceta o stick: flechas · A: aceptar · B: atrás · Start: aceptar · View (Select): volver a Playnido. Su mando propio se apaga
// (se le esconde el mando a la página) para que no vaya todo dos veces.
const TV = location.hostname === 'www.youtube.com' && location.pathname.startsWith('/tv');
// Lo de dentro de la página de YouTube para teles (va en el mundo de la página, antes que sus scripts)
function mainTv() {
  // (su mando propio, apagado: va el de Playnido, sin que cada botón vaya dos veces)
  try { Navigator.prototype.getGamepads = function () { return []; }; } catch (e) {}
  // Sin micrófono ni cámaras a la vista (su búsqueda por voz): mirarlos arrancaba el servicio de captura de vídeo de Chromium (~75 MB
  // de RAM mientras YouTube está abierto) y la capturadora de la consola se quedaba en la lista
  try {
    const md = navigator.mediaDevices;
    if (md) {
      md.enumerateDevices = function () { return Promise.resolve([]); };
      md.getUserMedia = function () { return Promise.reject(new DOMException('Permission denied', 'NotAllowedError')); };
    }
  } catch (e) {}
  // El tamaño de pantalla, el de la página en píxeles de verdad (con la escala de Windows salía 1280x720 en una tele 4K)
  try {
    const px = (v, d) => Math.round(v * (window.devicePixelRatio || 1)) || d;
    const def = (k, f) => Object.defineProperty(Screen.prototype, k, { configurable: true, get: f });
    def('width', () => px(window.innerWidth, 1920)); def('height', () => px(window.innerHeight, 1080));
    def('availWidth', () => px(window.innerWidth, 1920)); def('availHeight', () => px(window.innerHeight, 1080));
  } catch (e) {}
  // (el usuario: "sigue funcionando a 720p"; probado el 08-12 con un vídeo 4K: solo ofrecía hasta 720p) YouTube pregunta si se puede
  // reproducir vídeo de 99999 px o a 9999 fps: si el navegador dice que sí (Chromium no mira esos datos), no se fía de lo que dice y no
  // pasa de 720p. Con esto contesta como una tele: hasta 4K y 120 fps. Así ofrece 2160p, 1440p y 1080p
  try {
    const sane = t => {
      const g = k => { for (const part of String(t).split(';').slice(1)) { const [n, v] = part.split('='); if (n && n.trim().toLowerCase() === k) return parseFloat(String(v || '').replace(/"/g, '')) || 0; } return 0; };
      return g('width') <= 3840 && g('height') <= 2160 && g('framerate') <= 120;
    };
    for (const M of [window.MediaSource, window.ManagedMediaSource]) {
      if (!M || !M.isTypeSupported) continue;
      const orig = M.isTypeSupported.bind(M);
      M.isTypeSupported = function (t) { return sane(t) && orig(t); };
    }
  } catch (e) {}
  // Y su calidad automática no pasaba de 720p aunque ofreciese 4K (con conexión de sobra y 0 fotogramas perdidos a 2160p60): se pide la
  // mejor que cabe en la pantalla (4K en la tele; 1080p con la mejora de imagen, que la captura a ese tamaño). Si se queda cargando más de
  // 4 s, un escalón menos para ese vídeo. Si eliges otra en el menú de YouTube, esa
  try {
    const H = { hd2160: 2160, hd1440: 1440, hd1080: 1080, hd720: 720, large: 480, medium: 360, small: 240, tiny: 144 };
    // (YouTube guarda la calidad que se le pone como si la hubieses elegido tú: la que pone Playnido se apunta aparte -playnido-yt-q-, para
    // que tras reiniciar no se tome por tuya y se quede fija: 1080p de la mejora de imagen al volver a la tele 4K, p. ej.)
    const mine = new Set(); let ours = null, vid = null, cap = 1e4, bufAt = 0;
    try { const q = localStorage.getItem('playnido-yt-q'); if (q) mine.add(q); } catch (e) {}
    setInterval(() => {
      try {
        const p = document.getElementById('movie_player') || document.querySelector('.html5-video-player');
        if (!p || !p.getAvailableQualityLevels || !p.setPlaybackQualityRange) return;
        const id = (p.getVideoData && p.getVideoData().video_id) || '';
        if (id !== vid) { vid = id; ours = null; cap = 1e4; bufAt = 0; }
        const st = p.getPlayerState ? p.getPlayerState() : -1;
        if (st === 3) { if (!bufAt) bufAt = Date.now(); else if (ours && Date.now() - bufAt > 4000) { cap = H[ours] - 1; ours = null; bufAt = 0; } }
        else bufAt = 0;
        if (st !== 1 && st !== 3) return;
        const user = p.getUserPlaybackQualityPreference ? p.getUserPlaybackQualityPreference() : 'auto';
        if (user && user !== 'auto' && !mine.has(user)) return;   // (elegida a mano en YouTube)
        const v = document.querySelector('video'), r = v && v.getBoundingClientRect();
        const ph = Math.max(r ? r.height * (window.devicePixelRatio || 1) : 0, 1080);
        const best = p.getAvailableQualityLevels().filter(q => H[q] && H[q] <= ph + 8 && H[q] <= cap).sort((a, b) => H[b] - H[a])[0];
        if (!best) return;
        if (best !== ours || p.getPlaybackQuality() !== best) { p.setPlaybackQualityRange(best, best); mine.add(best); ours = best; try { localStorage.setItem('playnido-yt-q', best); } catch (e) {} }
      } catch (e) {}
    }, 2000);
  } catch (e) {}
}
// (contextBridge.executeInMainWorld va al momento, antes que los scripts de la página; si no lo hay, como antes)
if (TV) {
  let done = false;
  try { const { contextBridge } = require('electron'); if (contextBridge.executeInMainWorld) { contextBridge.executeInMainWorld({ func: mainTv }); done = true; } } catch {}
  if (!done) try { webFrame.executeJavaScript(`(${mainTv.toString()})()`); } catch {}
}
let tvHint = false;
function tvPad(gp, t) {
  if (!tvHint && document.body) {
    tvHint = true;
    const h = document.createElement('div');
    h.textContent = tt('Ⓐ aceptar · Ⓑ atrás · View: volver a Playnido');
    h.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:2147483647;padding:10px 20px;border-radius:999px;background:rgba(0,0,0,.72);color:#fff;font:600 18px system-ui;pointer-events:none;transition:opacity .6s';
    document.documentElement.appendChild(h);
    setTimeout(() => { h.style.opacity = '0'; }, 6000);
  }
  if (!gp || !document.hasFocus()) { if (gp) prev = gp.buttons.map(b => b.pressed); return; }
  const p = i => gp.buttons[i] && gp.buttons[i].pressed, ed = i => p(i) && !prev[i];
  const key = code => ipcRenderer.send('pad:key', { code });
  if (ed(0) || ed(9)) key('Enter');
  if (ed(1)) key('Escape');
  if (ed(8)) { sound('back'); ipcRenderer.send('pad:back'); }
  const lx = gp.axes[0] || 0, ly = gp.axes[1] || 0;
  const d = p(14) || lx < -0.6 ? 'Left' : p(15) || lx > 0.6 ? 'Right' : p(12) || ly < -0.6 ? 'Up' : p(13) || ly > 0.6 ? 'Down' : null;
  if (d) { if (held !== d || t > next) { key(d); next = t + (held === d ? 110 : 350); held = d; } } else held = null;
  prev = gp.buttons.map(b => b.pressed);
}

function loop(t) {
  if (TV) { tvPad([...(navigator.getGamepads ? navigator.getGamepads() : [])].find(Boolean), t); requestAnimationFrame(loop); return; }
  // (app de Playnido con el mando como ratón: nada a la vista y el mando no se lee aquí -lo lleva pad.exe-; se mira cada cuarto de segundo)
  if (!padOn()) {
    noCur(false);   // (como ratón: el cursor de Windows lo mueve pad.exe y se tiene que ver)
    if (host && host.style.display !== 'none') { if (oskOn) openOsk(false); if (pressing) release(); host.style.display = 'none'; }
    const g = [...(navigator.getGamepads ? navigator.getGamepads() : [])].find(Boolean);
    prev = g ? g.buttons.map(b => b.pressed) : [];
    setTimeout(() => requestAnimationFrame(loop), 250);
    return;
  }
  build();
  if (APP && APP.app && !loop.nc) { loop.nc = true; noCur(true); }   // (una app de Playnido -Discord- con el mando: desde el principio, sin él)
  if (host.style.display === 'none') { host.style.display = ''; hint.style.opacity = '1'; setTimeout(() => { hint.style.opacity = '.35'; }, 6000); }
  const gp = [...(navigator.getGamepads ? navigator.getGamepads() : [])].find(Boolean);
  const frameScale = Math.min(2.5, Math.max(0, (t - (loop.at ?? t - 1000/60)) * .06));
  loop.at = t;
  if (gp && (gp.buttons.some(b => b.pressed) || Math.hypot(gp.axes[0] || 0, gp.axes[1] || 0) > .5)) padAt = t;
  if (gp && document.hasFocus()) {
    const p = i => gp.buttons[i] && gp.buttons[i].pressed, ed = i => p(i) && !prev[i];
    // (se usa el mando: sin el cursor de la página. Los ejes, solo los sticks de un mando con la distribución estándar: en otros, alguno
    // reposa lejos del centro y no dejaría ver nunca el del ratón)
    if (gp.buttons.some(b => b.pressed) || (gp.mapping === 'standard' && [0, 1, 2, 3].some(i => Math.abs(gp.axes[i] || 0) > 0.3))) noCur(true);
    { const a = active(), o = a && a.tagName === 'SELECT' && isOpen(a) ? a : null; if (o && o !== sel) selI = o.selectedIndex; sel = o; }
    if (sel && !oskOn) { if (!p(0) && pressing) release(); selPad(p, ed, gp.axes[1] || 0, t); prev = gp.buttons.map(b => b.pressed); requestAnimationFrame(loop); return; }
    if (ed(0)) oskOn ? oskPress() : press();
    if (!p(0) && pressing) release();
    if (ed(1)) { if (oskOn) { openOsk(false); sound('back'); } else { sound('back'); ipcRenderer.send('pad:back'); } }
    if (oskOn) {
      // Con el teclado abierto, como en las consolas: Ⓧ borrar (mantener: sigue borrando) · Ⓨ espacio · LB / RB mover el cursor del
      // texto · LT mayúsculas · Start intro (y se cierra) · Ⓑ cerrar
      const key = code => ipcRenderer.send('pad:key', { code });
      if (ed(2)) { key('Backspace'); loop.bs = t + 420; sound('move'); } else if (p(2) && t > (loop.bs || 0)) { key('Backspace'); loop.bs = t + 70; }
      if (ed(3)) { ipcRenderer.send('pad:key', { text: ' ' }); sound('move'); }
      if (ed(4)) key('Left');
      if (ed(5)) key('Right');
      if (ed(6)) { shift = !shift; sound('move'); drawOsk(); }
      if (ed(9)) { openOsk(false); key('Enter'); }
      if (ed(4) || ed(5) || ed(3) || ed(2)) setTimeout(drawOsk, 80);
    } else {
      if (ed(2)) { sound('back'); ipcRenderer.send('pad:history', -1); }
      if (ed(3)) { openOsk(true); sound('select'); }
      if (ed(9)) ipcRenderer.send('pad:key', { code: 'Enter' });
      if (ed(11) && verBtn) { sound('select'); ipcRenderer.send('pad:verify', 'out'); }
      if (ed(4)) ipcRenderer.send('pad:history', -1);
      if (ed(5)) ipcRenderer.send('pad:history', 1);
    }
    const lx = gp.axes[0] || 0, ly = gp.axes[1] || 0;
    const stick = oskOn && Math.hypot(lx,ly) > .6 ? (Math.abs(lx)>Math.abs(ly) ? (lx>0?'r':'l') : (ly>0?'d':'u')) : null;
    const d = p(14) ? 'l' : p(15) ? 'r' : p(12) ? 'u' : p(13) ? 'd' : stick;
    if (oskOn && d) directionAt = t;
    if (d) { if (held !== d || t > next) { oskOn ? oskMove(d) : move(d); next = t + (held === d ? 120 : 330); held = d; } } else held = null;
    // stick izquierdo: cursor libre
    if (!oskOn && Math.hypot(lx, ly) > 0.2) {
      if (!curs.on) { const c = alive(cur) ? center(cur.getBoundingClientRect()) : { x: innerWidth / 2, y: innerHeight / 2 }; curs.x = c.x; curs.y = c.y; curs.on = true; }
      const sp = 14 * frameScale * Math.pow(Math.hypot(lx, ly), 2) / Math.hypot(lx, ly);
      curs.x = Math.max(0, Math.min(innerWidth, curs.x + lx * sp * 1.4));
      curs.y = Math.max(0, Math.min(innerHeight, curs.y + ly * sp * 1.4));
      curs.t = t;
      synthUntil = performance.now() + 300;
      ipcRenderer.send('pad:hover', { x: Math.round(curs.x), y: Math.round(curs.y) });
    }
    // stick derecho: desplazar
    const ry = gp.axes[3] || 0;
    if (!oskOn && Math.abs(ry) > 0.2) { const pt = curs.on ? curs : alive(cur) ? center(cur.getBoundingClientRect()) : { x: innerWidth / 2, y: innerHeight / 2 }; scrollAt(pt.x, pt.y, Math.sign(ry) * Math.pow(Math.abs(ry), 1.6) * 95 * frameScale, true); }
    prev = gp.buttons.map(b => b.pressed);
  } else if (gp) { prev = gp.buttons.map(b => b.pressed); if (pressing && !gp.buttons[0].pressed) release(); }
  // Si sale una verificación «¿eres humano?», se va a ella sola (una vez) y se avisa
  if (host && t > (loop.cap || 0)) {
    loop.cap = t + 1500;
    const c = captchas()[0];
    // (la página de Cloudflare «verifica que eres humano»: su casilla va dentro de una parte cerrada que no se ve desde aquí) el cursor
    // libre sale solo, ya puesto en la zona de la casilla: el stick izquierdo lo afina y Ⓐ pulsa, como con el ratón
    if (!c && !curs.on && !oskOn && !loop.chal && isChallenge()) {
      loop.chal = true;
      const box = document.querySelector('#challenge-stage,#turnstile-wrapper,.main-content,main');
      const r = box && box.getBoundingClientRect();
      curs.x = r && r.width > 0 ? r.left + Math.min(32, r.width / 2) : innerWidth / 2; curs.y = r && r.height > 0 ? r.top + Math.min(r.height / 2, 40) : innerHeight / 2; curs.on = true; curs.t = t + 10000;
      synthUntil = performance.now() + 300;
      ipcRenderer.send('pad:hover', { x: Math.round(curs.x), y: Math.round(curs.y) });
      tell(tt('Verificación: mueve el cursor a la casilla con el stick izquierdo y pulsa Ⓐ'), 9000);
    }
    if (c && c !== capSeen && !oskOn) {
      capSeen = c;
      if (!curs.on) select(c);
      tell(tt('Verificación: pulsa Ⓐ en la casilla (si pide imágenes, mueve el cursor con el stick izquierdo)'), 8000);
    }
  }
  if (t > (loop.top || 0)) { onTop(); loop.top = t + 250; }
  if (oskOn && t > (loop.fit || 0)) { fitField(); loop.fit = t + 250; }
  if (ring) {
    if (cur && !alive(cur)) cur = null;
    if (!curs.on && cur) {
      const r = cur.getBoundingClientRect(); lastAt = center(r);
      Object.assign(ring.style, { display: 'block', left: r.left - 6 + 'px', top: r.top - 6 + 'px', width: r.width + 12 + 'px', height: r.height + 12 + 'px' });
    } else ring.style.display = 'none';
    // (el usuario: "si no se está utilizando el ratón quita el cursor") a los 3 s sin mover el stick, el cursor se esconde; sigue en su
    // sitio y vuelve a salir al moverlo (Ⓐ pulsa donde está, aunque no se vea)
    cursor.style.display = curs.on && t - curs.t < 3000 ? 'block' : 'none';
    cursor.style.left = curs.x + 'px'; cursor.style.top = curs.y + 'px';
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// Sin el teclado táctil de Windows: los campos de texto usan solo el teclado en pantalla del launcher
// (inputmode="none" le dice al sistema que no lo saque; se pone antes de que el campo reciba el foco y también al recibirlo).
(() => {
  const noOsk = e => { if (isText(e) && e.inputMode !== 'none') e.inputMode = 'none'; };
  const all = root => { try { root.querySelectorAll('input,textarea,[contenteditable=""],[contenteditable="true"]').forEach(noOsk); } catch {} };
  // Al llegar a un campo de texto usando el mando (al pulsar en él, o porque la web lo enfoca), se abre el teclado
  document.addEventListener('focusin', e => { noOsk(e.target); if (isText(e.target) && !oskOn && host && padOn() && performance.now() - padAt < 1500) setTimeout(() => { if (document.activeElement === e.target && !oskOn) openOsk(true); }, 120); }, true);
  document.addEventListener('pointerdown', e => noOsk(e.target), true);
  const start = () => {
    all(document);
    new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) { noOsk(n); all(n); } })
      .observe(document.documentElement, { childList: true, subtree: true });
    noOsk(document.activeElement);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();

// Gancho de pruebas (solo en el mundo aislado de este script; la web no lo ve)
globalThis.__pad = { open: e => { if (e) { e.focus(); cur = e; } openOsk(true); }, key: (r, c) => { oskR = r; oskC = c; oskPress(); }, state: () => ({ oskOn, top: osk && osk.classList.contains('top'), lift, act: document.activeElement && (document.activeElement.type || document.activeElement.tagName), mode: APP, on: padOn(), shown: !!host && host.style.display !== 'none', cur: cur ? (cur.getAttribute('aria-label') || cur.textContent || cur.tagName).trim().slice(0, 40) : null }), move: d => move(d) };
