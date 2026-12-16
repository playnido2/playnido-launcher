// Menú rápido de Playnido (un toque al botón central del mando): como el centro de control de PS5.
// Abajo, una fila de tarjetas (el juego, música, Discord, amigos, apps, Bluetooth, wifi, sonido, Playnido); encima, lo de la elegida.
// Cruceta / stick: moverse · A: elegir · B: atrás (o cerrar) · el botón central lo cierra (pad.exe) y mantenido va a Playnido.
const $ = id => document.getElementById(id);
const I = n => (window.ICONS && ICONS[n]) || '';
const BR = n => (window.BRANDS && BRANDS[n]) || '';
const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const call = (c, a) => window.qc.call(c, a);

let ctx = { games: [], ce: false, from: 'other', friends: null };
let cards = [], cur = 0, inPanel = false, open = false;
let where = null, scFlow = null, mix = null;
let pf = null, pfT = null;   // (rendimiento del juego: límite de FPS y contador)
let fo = null;   // (FPS objetivo: lo puesto en el juego abierto -lib/fpsobjetivo.js-)
let scr = null, quick = null, appsList = null, bt = null, btOn = false, wifiSt = null, wifiNets = null, wifiBusy = '', confirmClose = null, vol = null;
// (11-12-2026) la música: lo que suena según la sesión multimedia de Windows (main.js padMedia: { app, id, status, title, artist }). La
// tarjeta se llama «Spotify»; si los botones van a otra app (la que suena: Edge, Chrome…), esa
let media = null;
let pwAsk = null;   // (tarjeta Apagar: lo que se está confirmando -suspender, reiniciar, apagar, quit-)
const musicName = () => media && media.app && media.app !== 'Spotify' ? media.app : 'Spotify';
function mediaSet(r) {
  if (!r || typeof r !== 'object') return;
  media = r;
  const c = cards.find(x => x.kind === 'music'); if (c) c.label = musicName();
  redraw('music');
}

// ---------- reloj ----------
const tick = () => { $('clock').textContent = new Date().toLocaleTimeString(i18n.loc(), { hour: '2-digit', minute: '2-digit' }); };
setInterval(tick, 10000); tick();

// ---------- las tarjetas ----------
// (el icono de una app: su marca si la hay)
const appIco = id => BR(id === 'prime' ? '' : id) || I(id === 'prime' || id === 'disney' ? 'film' : String(id).startsWith('sc:') ? 'link' : 'app-window');
function buildCards() {
  cards = [];
  // (10-12-2026, el usuario: «si he abierto Netflix, lo primero que tiene que salir si quiero cerrar y eso en el menú rápido es Netflix») la
  // app de delante, la primera (como un juego: volver, minimizarla o cerrarla); sin ninguna delante, la última usada va detrás de los juegos
  // (11-12-2026, el usuario: «al abrir Spotify no abras en el menú rápido otra pestaña de Spotify, ya que ya está la de música; aun así, a la
  // de música llámala Spotify y ya») Spotify no tiene tarjeta de app aparte: es la de música (la primera, si Spotify está delante)
  const spot = !!(ctx.app && ctx.app.id === 'spotify'), spotFront = spot && !!ctx.app.front;
  const app = ctx.app && !spot ? { id: 'app', kind: 'app', a: ctx.app, label: ctx.app.n, html: appIco(ctx.app.id) } : null;
  const music = { id: 'music', kind: 'music', label: musicName(), html: BR('spotify') || I('music') };
  if (spotFront) cards.push(music);
  if (app && app.a.front) cards.push(app);
  for (const g of ctx.games || []) cards.push({ id: 'game:' + g.key, kind: 'game', g, label: g.title, html: g.tile ? '' : I('gamepad-2'), bg: g.tile || g.hero });
  if (app && !app.a.front) cards.push(app);
  // (la mejora de imagen: la tarjeta «Imagen», para activarla o quitarla; sin decir cómo se hace)
  // (10-12-2026, el usuario: «si no estoy metido en YouTube quita que aparezca si quiero mejorar la imagen») solo con YouTube delante, o con la
  // mejora ya puesta (para quitarla). Antes salía también con Netflix y las demás, y la primera
  // (12-12-2026, el usuario: «añade lo de mejorar imagen a Chrome») y con Chrome o un acceso directo a una web delante (vfgOk: lib/apps.js)
  const yt = !!(ctx.app && ctx.app.front && ctx.app.yt);
  if (ctx.ce && ctx.ceMode !== 'web') cards.push({ id: 'ce', kind: 'ce', label: 'Consola', html: I('tv') });
  else if (ctx.vfg && ((ctx.ce && ctx.ceMode === 'web') || ((yt || (ctx.app && ctx.app.front && ctx.app.vfgOk)) && ctx.vfg.app && !ctx.vfg.app.drm))) cards.push({ id: 'webvfg', kind: 'webvfg', label: 'Imagen', html: I('sparkles') });
  if (!spotFront) cards.push(music);
  cards.push({ id: 'discord', kind: 'discord', label: 'Discord', html: BR('discord') || I('chat') });
  // (con más de una pantalla: pasar Playnido, las apps o el juego a la otra)
  // (y las apps abiertas: ir a ellas, minimizarlas o cerrarlas)
  if (ctx.displays > 1 || ctx.openApps > 0) cards.push({ id: 'screens', kind: 'screens', label: 'Ventanas', html: I('monitor') });
  cards.push({ id: 'friends', kind: 'friends', label: 'Amigos', html: I('users') });
  cards.push({ id: 'apps', kind: 'apps', label: 'Apps', html: I('layout-grid') });
  cards.push({ id: 'bt', kind: 'bt', label: 'Bluetooth', html: I('bluetooth') });
  cards.push({ id: 'wifi', kind: 'wifi', label: 'Wi‑Fi', html: I('wifi') });
  cards.push({ id: 'sound', kind: 'sound', label: 'Sonido', html: I('volume-2') });
  cards.push({ id: 'power', kind: 'power', label: 'Apagar', html: I('power') });
  cards.push({ id: 'home', kind: 'home', label: 'Ir a Playnido', html: I('house') });
}
function drawDock() {
  $('dock').innerHTML = cards.map((c, i) => `<button class="card ${c.kind === 'game' ? 'game' : ''}" data-i="${i}" data-kind="${c.kind}" title="${esc(c.label)}" style="${c.bg ? `background-image:linear-gradient(to top,rgba(0,0,0,.35),transparent),url('${esc(String(c.bg).replace(/['\\\n]/g, x => '%' + x.charCodeAt(0).toString(16).padStart(2, '0')))}')` : ''}">${c.html || I('gamepad-2')}<span class="dockName">${esc(c.kind==='home' ? 'Playnido' : c.label)}</span>${badge(c) ? '<span class="bdg"></span>' : ''}</button>`).join('');
  fitDock();
  for (const b of $('dock').children) {
    b.onfocus = () => {
      const index = +b.dataset.i;
      if (cur !== index || inPanel) {
        inPanel = false; cur = index; focusDock(); showPanel();
      }
    };
    b.onclick = () => { b.focus(); enterPanel(); };
  }
}
function fitDock() {
  const max = Math.max(5, Math.floor(innerWidth * .92 / 64));
  const rows = Math.max(1, Math.ceil(cards.length / max));
  $('dock').style.setProperty('--cols', Math.max(1, Math.ceil(cards.length / rows)));
  $('wrap').style.setProperty('--rows', rows);
}
window.addEventListener('resize', fitDock);
const badge = c => (c.kind === 'music' && quick && quick.spotify.song) || (c.kind === 'discord' && quick && quick.discord.running) ||
  (c.kind === 'friends' && (ctx.friends || []).some(f => f.state === 'playing'));
function focusDock() {
  inPanel = false;
  const b = $('dock').children[cur]; if (b) b.focus();
  for (const x of $('dock').children) x.classList.toggle('sel', false);
  $('label').textContent = cards[cur] ? cards[cur].label : '';
}
function enterFirst() { const f = $('panel').querySelector('.f'); if (f) { inPanel = true; f.focus(); } }
function enterPanel() {
  const f = [...$('panel').querySelectorAll('.f')];
  if (!f.length) { const c = cards[cur]; if (c && c.kind === 'home') call('home'); return false; }
  inPanel = true;
  $('dock').children[cur].classList.add('sel');
  f[0].focus();
  return true;
}

// (el usuario: «sigue controlándose por ratón Discord y así: haz que sea opcional, que se pueda activar o desactivar en el menú rápido»)
// el mando como ratón y teclado en Discord, Spotify y las apps abiertas desde Playnido: sí / no (lo mismo que en Ajustes)
const padMouseRow = () => `<div class="row">${btn(ctx.appPad !== false ? 'Mando como ratón: Sí' : 'Mando como ratón: No', 'appPad', ctx.appPad !== false ? '' : 'p', 'mouse')}</div>`;
// ---------- Sonido: el volumen general y el de cada app ----------
// (13-12-2026, el usuario: «mejora lo de mezcla de audio ya que es difícil de manejar y poco satisfactorio») antes, cada app eran tres botones
// redondos casi iguales (−5, +5 y silencio): 20 pulsaciones de una punta a otra, cada una esperando a Windows (pad.exe) y repintando el panel
// entero, con el nombre del .exe o su descripción. Ahora cada app es UNA fila: ◀ ▶ (cruceta o stick; manteniendo, sigue) bajan o suben de 10
// en 10 y Ⓐ la silencia o le devuelve el sonido; la barra y el número cambian al momento y a Windows le llega solo lo último (mxSend). Con su
// icono y su nombre de siempre (y un juego, con su imagen y su título: main.js 'mixer')
const MIX_N = { steam: 'Steam', steamwebhelper: 'Steam', epicgameslauncher: 'Epic Games', epicwebhelper: 'Epic Games', chrome: 'Google Chrome', msedge: 'Microsoft Edge', firefox: 'Firefox', opera: 'Opera', brave: 'Brave', spotify: 'Spotify', discord: 'Discord' };
const MIX_B = { steam: 'steam', steamwebhelper: 'steam', epicgameslauncher: 'epic', epicwebhelper: 'epic', spotify: 'spotify', discord: 'discord' };
const mixName = x => x.game || MIX_N[String(x.n).toLowerCase()] || x.title || x.n;
const mixIco = x => x.tile ? `<img src="${esc(x.tile)}" alt="">` : x.title === 'Playnido' ? I('house') : BR(MIX_B[String(x.n).toLowerCase()] || '') || I(/^(chrome|msedge|firefox|opera|brave)$/i.test(x.n) ? 'globe' : x.game ? 'gamepad-2' : 'app-window');
const mxRow = (key, ico, name, v, mute, on) => `<button class="mx f ${mute ? 'mute' : ''}" data-a="mx|${esc(key)}"><span class="av">${ico}</span><span class="t"><span class="n" data-noi18n>${esc(name)}</span>` +
  `<span class="mbar"><span style="width:${mute ? 0 : v}%"></span></span></span><span class="mv">${mute ? I('volume-x') : v + ' %'}</span><span class="eq ${on && !mute ? 'on' : ''}"><i></i><i></i><i></i></span></button>`;
const mxPend = {}, mxBusy = {};
const mxGet = key => key === '_vol' ? (vol && vol.vol >= 0 ? vol : null) : (mix || []).find(x => x.n === key) || null;
const mxEl = key => [...$('panel').querySelectorAll('.mx')].find(e => e.dataset.a === 'mx|' + key);
function mxPaint(key) {
  const x = mxGet(key), el = mxEl(key); if (!x || !el) return;
  el.classList.toggle('mute', !!x.mute);
  el.querySelector('.mbar span').style.width = (x.mute ? 0 : x.vol) + '%';
  el.querySelector('.mv').innerHTML = x.mute ? I('volume-x') : x.vol + ' %';
  if (x.mute) el.querySelector('.eq').classList.remove('on');
}
// (a Windows, de una en una por app y solo la última: con el botón mantenido no se encolan diez órdenes)
async function mxSend(key) {
  if (mxBusy[key] || !mxPend[key]) return;
  const want = mxPend[key]; delete mxPend[key]; mxBusy[key] = true;
  try {
    if (key === '_vol') { const r = await call('vol', want); if (r && !mxPend[key]) { vol = r; mxPaint(key); } }
    else {
      const r = await call('mixer', want + ' ' + key);
      if (Array.isArray(r) && open) {
        // (lo que dice Windows, sin mover las filas de sitio ni pisar lo que aún se está mandando)
        const old = mix || [], keep = new Set(Object.keys(mxPend).concat(Object.keys(mxBusy).filter(k => mxBusy[k] && k !== key)));
        const nm = old.map(x => keep.has(x.n) ? x : (r.find(y => y.n === x.n) || null)).filter(Boolean).concat(r.filter(y => !old.some(x => x.n === y.n)));
        const same = nm.length === old.length && nm.every((x, i) => old[i] && old[i].n === x.n);
        mix = nm.map(x => Object.assign({}, old.find(o => o.n === x.n) || {}, x));
        if (same) mix.forEach(x => mxPaint(x.n)); else redraw('sound');
      }
    }
  } finally { mxBusy[key] = false; if (mxPend[key]) mxSend(key); }
}
// ◀ ▶: de 10 en 10, a la decena (37 → 40 / 30); subir le quita el silencio
function mxStep(key, d) {
  const x = mxGet(key); if (!x) return false;
  const nv = Math.max(0, Math.min(100, d > 0 ? Math.floor(x.vol / 10) * 10 + 10 : Math.ceil(x.vol / 10) * 10 - 10));
  if (nv === x.vol && !(d > 0 && x.mute)) { haptic(0.15, 0.1, 40); return false; }   // (ya en la punta)
  x.vol = nv; if (d > 0) x.mute = false;
  mxPaint(key); mxPend[key] = 'set ' + nv; mxSend(key);
  haptic(0.12, 0.2, 35);
  return true;
}
function mxSet(key, nv) { const x = mxGet(key); if (!x) return; x.vol = Math.max(0, Math.min(100, Math.round(nv))); if (x.vol > 0) x.mute = false; mxPaint(key); mxPend[key] = 'set ' + x.vol; mxSend(key); }
function mxMute(key) { const x = mxGet(key); if (!x) return; x.mute = !x.mute; mxPaint(key); mxPend[key] = 'mute ' + (x.mute ? 1 : 0); mxSend(key); }
// (con ratón: la rueda sube o baja, un clic en la barra la pone ahí, un clic en la fila la silencia)
function mxMouse() {
  for (const el of $('panel').querySelectorAll('.mx')) {
    const key = el.dataset.a.slice(3);
    el.onwheel = e => { e.preventDefault(); if (mxStep(key, e.deltaY < 0 ? 10 : -10)) sfx('move'); };
    const bar = el.querySelector('.mbar');
    bar.onclick = e => { e.stopPropagation(); const r = bar.getBoundingClientRect(); mxSet(key, (e.clientX - r.left) / r.width * 100); sfx('move'); };
  }
}
// ---------- lo de cada tarjeta ----------
const btn = (txt, act, cls, ico) => `<button class="b f ${cls || ''}" data-a="${esc(act)}">${ico ? I(ico) : ''}${txt}</button>`;
function showPanel(keepFocus) {
  const c = cards[cur]; if (!c) return;
  if (c.kind !== 'power') pwAsk = null;
  $('label').textContent = c.label;
  let h = '';
  const prevA = keepFocus && document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.a : null;
  if (c.kind === 'game') {
    h = `<h2>${esc(c.g.title)}</h2><div class="sub">Jugando ahora</div><div class="row">${btn('Volver al juego', 'resume|' + c.g.key, 'p', 'play')}` +
      (confirmClose === c.g.key ? btn('Pulsa otra vez para cerrarlo', 'closeGame|' + c.g.key, 'bad', 'x') : btn('Cerrar el juego', 'askClose|' + c.g.key, '', 'x')) + '</div>' + perfBody(c.g.key) + foBody(c.g.key);
  } else if (c.kind === 'ce' && ctx.ceMode === 'web') {
    h = `<h2>Imagen mejorada</h2><div class="sub">La consola le pone a la app su generación de fotogramas y su escalado (los que tu gráfica puede usar)</div><div class="row">${btn('Volver a la app', 'close', 'p', 'play')}${btn('Quitar la mejora', 'closeCe', '', 'x')}</div>` +
      `<p class="muted">Los modos de VFG y el escalado se cambian en el menú de la consola (toque corto del botón central).</p>`;
  } else if (c.kind === 'app') {
    // (la app de delante -o la última usada-: volver a ella, minimizarla o cerrarla; minimizarla o cerrarla deja Playnido delante, con el mando)
    // (la tarjeta «Imagen» de Netflix y las demás con protección de vídeo ya no sale: la imagen mejorada es solo de YouTube)
    const a = c.a, ref = a.id + '|' + (a.hwnd || '');
    h = `<h2>${appIco(a.id)} ${esc(a.n)}</h2><div class="sub">${a.front ? 'Abierta ahora' : a.min ? 'Minimizada' : 'Abierta'}</div><div class="row">` +
      (a.front ? btn('Volver a la app', 'close', 'p', 'play') : btn('Ir a la app', 'winFront|app:' + a.id, 'p', 'play')) +
      (a.inside || a.min ? '' : btn('Minimizar', 'appMin|' + ref, '', 'eye-off')) +
      btn('Cerrar la app', 'appClose|' + ref, '', 'x') + '</div>' +
      // (13-12-2026, el usuario: «modo ratón en todas las apps como en Discord y Spotify, incluido Chrome») también aquí, en cualquier app
      padMouseRow() + (ctx.appPad !== false ? `<p class="muted">Con el mando: stick izquierdo = ratón · Ⓐ clic · Ⓨ teclado · Ⓑ atrás · stick derecho = desplazar.</p>` : '');
  } else if (c.kind === 'webvfg') {
    const on = !!ctx.ce && ctx.ceMode === 'web', app = ctx.vfg && ctx.vfg.app, v = ctx.vfg || {};
    // (encendida en Ajustes pero sin poner en esta app: el porqué, no un «Desactivada» a secas)
    const st = on ? 'Activada' : v.paused ? 'Quitada mientras juegas (vuelve al cerrar el juego)' : v.prot ? 'Quitada: ' + esc(v.err) : v.err && v.on ? 'No se ha podido poner: ' + esc(v.err) : 'Desactivada';
    h = `<h2>Imagen mejorada</h2><div class="sub">${app ? esc(app.n) + ' · ' : ''}${st}</div><div class="row">` +
      (on ? btn('Volver a la app', 'close', 'p', 'play') + btn('Desactivar', 'vfgOff', '', 'x') : v.prot ? btn('Volver a la app', 'close', 'p', 'play') : btn(v.on && v.err ? 'Reintentar' : 'Activar', 'vfgOn', 'p', 'sparkles') + btn('Volver a la app', 'close', '', 'play')) + '</div>' +
      (v.prot ? '' : `<p class="muted">${app && !app.inside && !app.vfg && !on ? 'Vídeo más fluido y nítido, para páginas con mala calidad. La página se vuelve a abrir. Solo cambia cómo se ve en tu pantalla: no se graba ni se envía nada.' : 'Vídeo más fluido y nítido: la generación de fotogramas y el escalado de la consola. El vídeo sigue donde iba.'}</p>`);
  } else if (c.kind === 'ce') {
    h = `<h2>Consola</h2><div class="row">${btn('Volver a la consola', 'close', 'p', 'play')}` +
      (confirmClose === 'ce' ? btn('Pulsa otra vez para cerrarla', 'closeCe', 'bad', 'x') : btn('Cerrar la consola', 'askClose|ce', '', 'x')) + '</div>' + (window.QCAP ? QCAP.body() : '');   // (sus ajustes: renderer/qc-captura.js)
  } else if (c.kind === 'music') {
    // (11-12-2026) lo que suena de verdad (la sesión multimedia de Windows: título, artista, en pausa o no) y el botón de reproducir / pausa
    // con el icono de lo que va a hacer; sin sesión, lo de antes (el título de la ventana de Spotify)
    const sp = quick && quick.spotify, name = musicName(), m = media && media.title ? media : null, playing = !!(media && media.status === 'Playing');
    const sub = m ? `${playing ? 'Suena' : 'En pausa'}: <b>${esc(m.title)}</b>${m.artist ? ' · ' + esc(m.artist) : ''}` : !quick ? 'Mirando…' : sp.song ? `Suena: <b>${esc(sp.song)}</b>` : sp.running ? 'Spotify está abierto' : 'Spotify no está abierto';
    h = `<h2>${name === 'Spotify' ? BR('spotify') : I('music')} ${esc(name)}</h2><div class="sub">${sub}</div>` +
      `<div class="row">${btn('', 'key|prev', 'round', 'skip-back')}${btn('', 'key|play', 'round p', media && media.id ? (playing ? 'pause' : 'play') : 'play-pause')}${btn('', 'key|next', 'round', 'skip-forward')}` +
      `${btn(sp && sp.running ? 'Ir a Spotify' : 'Abrir Spotify', 'app|spotify', '', 'music')}${sp && sp.running ? btn('Cerrar Spotify', 'closeApp|spotify', '', 'x') : ''}</div>` +
      padMouseRow() +
      `<p class="muted">Los botones de música también van con YouTube, el navegador y otras apps que estén sonando.</p>`;
  } else if (c.kind === 'discord') {
    const on = quick && quick.discord.running;
    // (13-12-2026, el usuario: «un botón para activar que se abra de fondo Discord al inicio, así si me llaman o me mandan algo me llega
    // noti») «Abrir al encender»: con Playnido, escondido (lib/apps.js openBg)
    h = `<h2>${BR('discord')} Discord</h2><div class="sub">${!quick ? 'Mirando…' : on && quick.discord.bg ? 'Abierto de fondo' : on ? 'Abierto' : 'Cerrado (se abre en un momento)'}</div><div class="row">` +
      `${btn(on ? 'Ir a Discord' : 'Abrir Discord', 'app|discord', 'p', 'chat')}${on ? btn('Cerrar Discord', 'closeApp|discord', '', 'x') : ''}</div>` +
      `<div class="row" style="margin-top:1.2vh">${btn(ctx.discordBg ? 'Abrir al encender: Sí' : 'Abrir al encender: No', 'dcBg', ctx.discordBg ? 'p' : '', 'power')}</div>` +
      `<p class="muted">${ctx.discordBg ? 'Se abre de fondo, sin verse, al encender Playnido: te llegan los mensajes y las llamadas.' : 'Ábrelo de fondo al encender Playnido para que te lleguen los mensajes y las llamadas.'}</p>` +
      padMouseRow() +
      (ctx.appPad !== false ? `<p class="muted">Con el mando, en Discord: stick izquierdo = ratón · Ⓐ clic · Ⓨ teclado · Ⓑ atrás. Botón central: vuelve aquí.</p>`
        : `<p class="muted">El mando no mueve el ratón en las apps: úsalas con ratón y teclado, o con los controles que traiga cada una.</p>`);
  } else if (c.kind === 'friends') {
    // (el usuario: "que salgan todos, a qué están jugando y dónde, primero los que están en línea") todos: jugando, conectados y desconectados
    const rank = f => f.state === 'playing' ? 0 : f.state === 'offline' ? 2 : 1;
    const l = (ctx.friends || []).slice().sort((a, b) => rank(a) - rank(b) || String(a.name).localeCompare(String(b.name)));
    const on = l.filter(f => f.state !== 'offline');
    const PLN = { psn: 'PlayStation', xbox: 'Xbox', steam: 'Steam', nintendo: 'Nintendo', switch: 'Nintendo' };
    h = `<h2>Amigos</h2><div class="sub">${ctx.friends == null ? (ctx.hasFriends ? 'Cargando…' : 'Conecta PlayStation, Xbox, Steam o Amigos de Switch en Playnido (Cuentas) para ver a tus amigos.') : l.length ? `${on.filter(f => f.state === 'playing').length} jugando · ${on.length === 1 ? '1 conectado' : on.length + ' conectados'} · ${l.length} en total` : 'Aún no tienes amigos en tus cuentas'}</div>` +
      `<div class="body"><div class="scroll"><div class="list">${l.slice(0, 120).map(f => `<button class="it f ${f.state === 'playing' ? 'on' : f.state === 'offline' ? 'off' : ''}" data-a="none">` +
        `${f.avatar ? `<img src="${esc(f.avatar)}" alt="">` : `<span class="av">${esc((f.name || '?')[0].toUpperCase())}</span>`}<span class="t"><span class="n">${esc(f.name)}</span>` +
        `<span class="s">${f.state === 'playing' ? 'Jugando a ' + esc(f.game || 'un juego') : f.state === 'offline' ? 'Desconectado' : 'Conectado'}</span></span><span class="r">${esc(PLN[f.plat] || f.plat || '')}${f.state === 'playing' && f.device ? ' · ' + esc(f.device) : ''}</span></button>`).join('')}</div></div></div>`;
  } else if (c.kind === 'screens') {
    const l = (scr && scr.list) || [], many = scr && scr.displays > 1;
    // (el usuario: «desde los ajustes rápidos se pueda minimizar y así») cada ventana: ir a ella (el mando pasa a manejarla, también en
    // otra pantalla), minimizarla, pasarla a la otra pantalla o cerrarla
    const row = x => `<div class="wrow"><span class="av">${I(x.game ? 'gamepad-2' : x.self ? 'house' : 'app-window')}</span><span class="t"><span class="n">${esc(x.n)}</span>` +
      `<span class="s">${x.min ? 'Minimizada' : x.self ? 'Aquí' : 'Abierta'}</span></span><span class="wb">` +
      (x.self ? '' : btn('Ir', 'winFront|' + x.ref, 'p', 'play')) +
      (x.app && !x.min ? btn('Minimizar', 'winMin|' + x.ref, '', 'eye-off') : '') +
      (many ? btn('Otra pantalla', 'move|' + x.ref, '', 'monitor') : '') +
      (x.app ? btn('Cerrar', 'closeWin|' + x.id, '', 'x') : '') + '</span></div>';
    h = `<h2>Ventanas</h2><div class="sub">${!scr ? 'Mirando…' : scr.err ? esc(scr.err) : many ? `${scr.displays} pantallas. Pasa cada cosa a otra: Discord en una y YouTube en otra, por ejemplo.` : 'Las apps abiertas. «Ir» les pasa el mando.'}</div>` +
      `<div class="body"><div class="scroll"><div class="list">${l.map(row).join('') || (scr ? '<span class="muted">Abre una app (Discord, YouTube…) y aquí podrás pasarla a otra pantalla.</span>' : '')}</div></div></div>`;
  }
  // (una pregunta de Playnido -p. ej. la imagen mejorada con un juego abierto-: encima de todo, hasta que se conteste)
  if (ctx.ask) {
    const q = ctx.ask;
    h = `<h2>${I('triangle-alert')} ${esc(q.title)}</h2><div class="sub">${q.text}</div><div class="row">` + (q.opts || []).map((o, i) => btn(esc(o[1]), 'ask|' + o[0], i ? '' : 'p', o[2])).join('') + '</div>';
  } else if (where) {
    h = `<h2>¿En qué pantalla?</h2><div class="sub">${esc(where.n)} · Playnido se queda en la suya</div><div class="row">` +
      where.displays.map(d => btn(`Pantalla ${d.i + 1} · ${d.w}×${d.h}${d.here ? ' (la de Playnido)' : ''}`, 'appOn|' + where.id + '|' + d.i, d.here ? '' : 'p', 'monitor')).join('') + '</div>';
  } else if (scFlow) {
    // (el usuario: «que el acceso directo salga para crearlo en el menú rápido») añadir un acceso directo: la página de Chrome que hay
    // delante (o la que se escriba)
    // (10-12-2026, el usuario: «si no estoy metido en YouTube quita que aparezca si quiero mejorar la imagen») sin preguntar si se abre en
    // modo mejorado: la imagen mejorada es solo de YouTube; se guarda normal
    const s = scFlow;
    h = `<h2>${I('link')} Añadir acceso directo</h2>` +
      `<div class="sub">${s.cur ? `Página de delante: <b>${esc(s.cur.title || s.cur.url)}</b>` : 'Escribe la dirección de la web (twitch.tv, por ejemplo).'}</div><div class="row">` +
      (s.cur ? btn('Esta página', 'scPage', 'p', 'check') : '') + btn('Escribir la dirección', 'scType', s.cur ? '' : 'p', 'keyboard') + btn('Cancelar', 'scCancel', '', 'x') + '</div>';
  } else if (c.kind === 'apps') {
    const tile = a => `<button class="app f" data-a="app|${esc(a.id)}" style="background:${esc(a.g)}">${BR(a.id === 'prime' ? '' : a.id) || I(a.id === 'prime' || a.id === 'disney' ? 'film' : a.sc ? 'link' : 'app-window')}${esc(a.n)}<small>${esc(a.sub)}</small></button>`;
    const l = appsList || [], main = l.filter(a => !a.sc), scs = l.filter(a => a.sc);
    h = `<h2>Apps</h2><div class="sub">Se abren a pantalla completa y se manejan con el mando. Las que no uses se cierran solas.</div><div class="body"><div class="scroll"><div class="apps">` +
      main.map(tile).join('') + `</div><div class="sub" style="margin-top:1.6vh">Accesos directos</div><div class="apps">` + scs.map(tile).join('') +
      `<button class="app f" data-a="scNew" style="background:linear-gradient(135deg,#1b1f2a,#3a4256)">${I('plus')}Añadir acceso directo<small>Una web como app</small></button></div></div></div>`;
  } else if (c.kind === 'bt') {
    h = `<h2>Bluetooth</h2>` + btBody();
  } else if (c.kind === 'wifi') {
    h = `<h2>Wi‑Fi</h2>` + wifiBody();
  } else if (c.kind === 'sound') {
    const outs = bt && bt.salidas || [];
    const v = vol && vol.vol >= 0 ? vol : null;
    // (el usuario: «el volumen de las apps, estilo el mezclador de volumen de Windows») cada programa con sonido, con su volumen
    // (13-12-2026: una fila por cada uno -el general el primero-: ◀ ▶ lo cambian, Ⓐ lo silencia; ver mxStep)
    const mx = (mix || []).map(x => mxRow(x.n, mixIco(x), mixName(x), x.vol, x.mute, x.on)).join('');
    h = `<h2>Sonido</h2><div class="sub"><b>◀ ▶</b> <span>bajar o subir</span> · <b>Ⓐ</b> <span>silenciar</span></div><div class="body"><div class="scroll"><div class="mxl">` +
      (v ? mxRow('_vol', I('volume-2'), 'Volumen general', v.vol, v.mute, false) : '<span class="muted">Mirando…</span>') +
      (outs.length ? `<div class="sub" style="margin-top:1.2vh">Salida de sonido</div><div class="row">${outs.map(o => btn(esc(o.nombre.replace(/\s*\(.*\)\s*$/, '') || o.nombre), 'btOut|' + o.id, o.serie ? 'p' : '', o.serie ? 'check' : 'headphones')).join('')}</div>` : '') +
      `<div class="sub" style="margin-top:1.4vh">Volumen de cada app</div>${mx || `<span class="muted">${mix ? 'Ninguna app tiene el sonido abierto ahora' : 'Mirando…'}</span>`}</div></div></div>`;
  } else if (c.kind === 'power') {
    // (13-12-2026, el usuario: «añade en el menú rápido una sección con los botones de apagado») lo de la pestaña Apagar de Playnido; cada uno
    // se confirma antes (Ⓐ otra vez; Ⓑ no)
    const PQ = { reposo: ['¿Poner el reposo?', 'Reposo', 'monitor'], suspender: ['¿Suspender el PC?', 'Suspender', 'moon'], reiniciar: ['¿Reiniciar el PC?', 'Reiniciar', 'refresh-cw'], apagar: ['¿Apagar el PC?', 'Apagar el PC', 'power-off'],
      quit: ctx.desk ? ['¿Cerrar Playnido?', 'Cerrar Playnido', 'log-out'] : ['¿Volver a Windows?', 'Volver a Windows', 'log-out'] };
    const busy = (ctx.games || []).length > 0 || !!ctx.ce;
    if (pwAsk && PQ[pwAsk]) h = `<h2>${I(PQ[pwAsk][2])} ${PQ[pwAsk][0]}</h2><div class="sub">${busy && pwAsk !== 'suspender' && pwAsk !== 'reposo' ? 'Tienes algo abierto: guarda antes tu partida.' : pwAsk === 'quit' ? 'Tus horas quedan guardadas.' : pwAsk === 'reposo' ? 'La pantalla se apaga; cualquier botón la vuelve a encender.' : 'Pulsa Ⓐ otra vez para confirmarlo.'}</div>` +
      `<div class="row">${btn(PQ[pwAsk][1], 'pwGo|' + pwAsk, 'bad', PQ[pwAsk][2])}${btn('Cancelar', 'pwNo', '', 'x')}</div>`;
    else h = `<h2>${I('power')} Apagar</h2><div class="sub">${busy ? 'Guarda antes: los juegos abiertos se cerrarán.' : 'Reposo, suspender, reiniciar o apagar el PC.'}</div><div class="row">` +
      ['reposo', 'suspender', 'reiniciar', 'apagar', 'quit'].map(k => btn(PQ[k][1], 'pwAsk|' + k, '', PQ[k][2])).join('') + '</div>' +
      // (13-12-2026, el usuario: «evita que se pueda quedar en gris el fondo, añade un botón de rescate») Playnido delante y sin capas encima
      '<div class="row">' + btn('Desbloquear Playnido', 'rescue', '', 'rotate-ccw') + '</div>';
  } else if (c.kind === 'home') {
    h = `<h2>Playnido</h2><div class="sub">Tu biblioteca, la tienda, los ajustes… (también manteniendo pulsado el botón central)</div><div class="row">${btn('Ir a Playnido', 'home', 'p', 'house')}</div>`;
  }
  // (13-12-2026, «mejora cómo se mueve el menú rápido») al redibujar la tarjeta -un valor cambiado, lo que llega solo-, la lista se queda donde
  // estaba: antes volvía arriba de golpe y el foco la hacía saltar
  const sc0 = keepFocus ? $('panel').querySelector('.scroll') : null, top0 = sc0 ? sc0.scrollTop : 0;
  const pane = $('panel');
  pane.dataset.kind = c.kind;
  keepSelection.disconnect();
  pane.innerHTML = h;
  for (const list of pane.querySelectorAll('.scroll, .scroll > .list')) keepSelection.observe(list);
  const title = pane.querySelector('h2');
  if (title && !title.querySelector('svg')) title.insertAdjacentHTML('afterbegin', c.html || I('gamepad-2'));
  for (const b of $('dock').children) {
    if (+b.dataset.i === cur) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  if (!keepFocus) pane.scrollTop = 0;
  if (sc0) { const s1 = $('panel').querySelector('.scroll'); if (s1) s1.scrollTop = top0; }
  if (!keepFocus) { const pn = $('panel'); pn.classList.remove('swap'); void pn.offsetWidth; pn.classList.add('swap'); }
  for (const b of $('panel').querySelectorAll('.f')) b.onclick = ev => fClick(b, ev);
  if (c.kind === 'sound') mxMouse();
  if (inPanel && !osk) {
    const f = [...$('panel').querySelectorAll('.f')];
    const again = prevA && f.find(x => x.dataset.a === prevA);
    if (again) { again.focus({ preventScroll: true }); reveal(again, true); } else if (f.length) { f[0].focus({ preventScroll: true }); reveal(f[0], true); } else focusDock();
  }
  needFor(c);
}
// ---------- rendimiento (como en la Steam Deck): límite de FPS por juego y contador encima del juego ----------
const HUD_N = { off: 'Apagado', fps: 'Solo FPS', full: 'Avanzado' };
function perfBody(key) {
  const p = pf;
  if (!p || (p.key && p.key !== key)) return '<div class="sub" style="margin-top:2vh">Rendimiento · mirando…</div>';
  // (10-12-2026, el usuario: «tiene que funcionar únicamente en juegos») pc: false = un añadido a mano que no es un juego de PC (un
  // navegador, la capturadora, un Remote Play…): sin rendimiento
  if (!p.ok || p.pc === false) return '';
  // (09-12-2026, el usuario: «quita lo de fps y temps en el menú rápido que aparece por defecto, que solo aparezcan en el juego si lo
  // hemos activado») aquí ya no salen las cifras: solo el límite y el contador (que las enseña encima del juego si se enciende)
  const s = p.s, lim = p.limit;
  // (el límite sale solo si este PC tiene con qué ponerlo: driver de NVIDIA o de AMD, o RivaTuner; si no, no aparece)
  const noLim = !p.lim;
  // (los FPS los cuenta Windows con un permiso que la Game Bar también pide: si falta y no hay RivaTuner, se ofrece pedirlo una vez)
  const noPerm = p.etw === 'denied' && !p.rtss && (!s || s.fps == null);
  // (09-12-2026, el usuario: «el limitador en lugar de capar los FPS ralentiza el gameplay: si el juego va a 60 y lo capo a 30 va a cámara
  // lenta») eso pasa en los juegos que mueven el mundo un paso por imagen (muchos de consola y antiguos, con el tope de 60 puesto por el
  // propio juego): con menos imágenes por segundo, va más lento. Ningún limitador (ni el de NVIDIA, ni el de AMD, ni RivaTuner) lo
  // evita: se avisa, y en esos juegos el límite, a 60 o sin límite
  // (10-12-2026, el usuario: «si se activa lo de FPS objetivo no dejes modificar lo del FPS lock») con FPS objetivo en este juego, el
  // límite es el suyo (lib/perf.js, fo): se enseña sin − ni +, con dónde se cambia (el objetivo, en «FPS objetivo» aquí debajo)
  const foL = p.fo;
  const foTxt = !noLim && foL ? 'Se cambia abajo, en FPS objetivo.' : '';
  const slowTxt = !noLim && !foL && lim && lim < 60 ? 'Si el juego va a cámara lenta con el límite, es que va atado a sus FPS (pasa en muchos juegos de consola o antiguos): ponlo en 60 o sin límite. ' : '';
  // (NVIDIA: el driver solo lee el límite al abrir el juego; el que se elija ahora vale desde la próxima vez)
  const nextTxt = !noLim && !foL && p.inProfile && (p.limitNow || 0) !== (lim || 0) ? (p.limitNow ? `Ahora va a ${p.limitNow} FPS. ` : 'Ahora va sin límite. ') + 'El driver de NVIDIA solo lee el límite al abrir el juego: el nuevo se pone la próxima vez que lo abras. ' : '';
  const permTxt = noPerm ? (p.permAt ? 'Los FPS se verán después de reiniciar el PC (Windows aplica el permiso al volver a iniciar sesión). ' : 'Para contar los FPS, Windows necesita un permiso (el mismo que pide su Game Bar): se pide una vez. ') : '';
  return `<div class="sub" style="margin-top:2.2vh">Rendimiento</div><div class="row">` +
    (noLim ? '' : foL ? `<span class="pfv">Límite de FPS: <b>${foL.cap ? foL.cap : 'sin límite'}</b> · <span>lo pone FPS objetivo</span></span>` :
      btn('', 'perfLim|' + key + '|-1', 'round', 'minus') + `<span class="pfv">Límite de FPS: <b>${lim ? lim : 'sin límite'}</b></span>` + btn('', 'perfLim|' + key + '|1', 'round', 'plus')) +
    btn('Contador: ' + HUD_N[p.hud], 'perfHud', p.hud !== 'off' ? 'p' : '', 'gauge') +
    (noPerm && !p.permAt ? btn('Permitir contar FPS', 'perfPerm', '', 'key') : '') + '</div>' +
    // (cada aviso en su trozo: la traducción busca la frase entera)
    `<p class="muted">${[foTxt, nextTxt, slowTxt, permTxt, p.err ? esc(p.err) : ''].filter(Boolean).map(x => `<span>${x.trim()}</span>`).join(' ')}</p>`;
}
// ---------- FPS objetivo (Ajustes › FPS objetivo): lo puesto en este juego y dejar de usarlo ----------
const FO_MODE = { dlaa: 'DLAA', q: 'Calidad', b: 'Equilibrado', p: 'Rendimiento', up: 'Ultra rendimiento' };
const FO_FG = { nativefg: 'Generación del juego', afmf: 'AFMF', sm: 'Smooth Motion', dlssg: 'DLSS Frame Generation', fsrfg: 'FSR Frame Generation', xefg: 'XeSS Frame Generation', os: 'OptiScaler' };
// (11-12-2026, el usuario: «pone dlss pero hay gente que usará amd e intel») el escalado con el nombre de su gráfica (como en la ficha,
// renderer/app.js foUpTxt): el del driver de NVIDIA (DLSS), el de OptiScaler (DLSS en NVIDIA RTX, XeSS en Intel, FSR en las demás) o
// el del juego (upName)
const FO_UPN = { dlss: 'DLSS', fsr: 'FSR', xess: 'XeSS' };
function foUpQ(a, f) { return a.up === 'dlss' ? 'DLSS' : a.up === 'os' ? `OptiScaler (${f.vendor === 'nvidia' && f.rtx ? 'DLSS' : f.vendor === 'intel' ? 'XeSS' : 'FSR'})` : a.up === 'game' ? FO_UPN[a.upName] || '' : ''; }
// (lo que le falta al usuario por hacer en el menú del juego -todo, lib/fpsobjetivo.js-, en corto: el detalle, en la ficha)
function foTodoQ(x) {
  if (x.k === 'up') return x.name && x.mode && FO_UPN[x.name] ? `<span>Falta, en las opciones del juego:</span> <b data-noi18n>${FO_UPN[x.name]}</b> <span>${FO_MODE[x.mode] || ''}</span>`
    : x.name === 'dlss' ? '<span>Falta: elige DLSS en las opciones del juego.</span>' : '<span>Falta: elige un escalado (DLSS, FSR o XeSS) en las opciones del juego.</span>';
  if (x.k === 'fg') return `<span>Falta, en las opciones del juego:</span> <b data-noi18n>${FO_FG[x.name] || x.name}</b>`;
  if (x.k === 'osPrep') return '<span>OptiScaler se está descargando: la generación de fotogramas, la próxima vez que lo abras.</span>';
  if (x.k === 'noFg') return '<span>Este juego se queda sin generación de fotogramas (el porqué, en su ficha: botón FPS objetivo).</span>';
  if (x.k === 'osErr') return '<span>No se ha podido poner OptiScaler (el porqué, en su ficha: botón FPS objetivo).</span>';
  return '';
}
const FO_DIDQ = { dlss: 'Escalado elegido en los ajustes del juego.', up: 'Escalado elegido en los ajustes del juego.', fs: 'Pantalla completa puesta en los ajustes del juego.' };
// (10-12-2026, el usuario: los FPS de cada juego, en su menú de FPS objetivo) también aquí, con − y + (lo mismo que en su ficha). En
// NVIDIA el perfil del driver se lee al abrir el juego: el nuevo objetivo vale desde la próxima vez, y se dice; en AMD / Intel, ya
function foBody(key) {
  const f = fo;
  if (!f || f.key !== key || !f.on) return '';
  if (f.mode === 'off') return f.was ? '<div class="sub" style="margin-top:2.2vh">FPS objetivo</div><p class="muted">No se usa en este juego (lo puesto se quita al cerrarlo).</p>' : '';
  if (!(f.T > 0)) return '';
  const a = f.applied, parts = [];
  if (a) {
    const p = a.pick || {};
    const up = foUpQ(a, f);
    if (up && p.mode && FO_MODE[p.mode]) parts.push(`<b data-noi18n>${up}</b> <span>${p.mode === 'dlaa' && !/DLSS/.test(up) ? 'AA nativo' : FO_MODE[p.mode]}</span>`);
    if (p.fg) parts.push(`<span>${p.fg === 'os' ? `OptiScaler (${a.osOut === 'xefg' ? FO_FG.xefg : FO_FG.fsrfg})` : FO_FG[p.fg] || p.fg}</span> x${p.mult}`);
    if (a.cap) parts.push(`<span>límite</span> ${a.cap} FPS`);
  }
  // (11-12-2026: lo puesto en los ajustes del propio juego y lo que le falta al usuario -did / todo, lib/fpsobjetivo.js qcInfo-; y que el
  // objetivo puede no alcanzarse: el usuario, «pon aun así entre paréntesis que puede ser que no se puedan conseguir los fps objetivo»)
  const gdid = [...new Set((f.did || []).filter(x => x.k === 'gcfg' && FO_DIDQ[x.what]).map(x => FO_DIDQ[x.what]))].concat((f.did || []).some(x => x.k === 'osAdd') ? ['OptiScaler puesto en el juego.'] : []);
  const notes = [a ? `<span>Puesto ahora:</span> ${a.T} FPS${parts.length ? ' · ' + parts.join(' · ') : ''}` : '<span>Se pone al abrir el juego desde Playnido.</span>',
    ...gdid.map(x => `<span>${x}</span>`), ...(f.todo || []).slice(0, 2).map(foTodoQ).filter(Boolean),
    a && f.nv && f.T !== a.T ? '<span>El driver de NVIDIA solo lo lee al abrir el juego: el nuevo objetivo vale desde la próxima vez.</span>' : '',
    f.lock && f.T > f.lock*(a?.pick?.mult||1) ? `<span>El motor del juego tiene un límite de ${f.lock} FPS.</span>` : ''];
  return `<div class="sub" style="margin-top:2.2vh">FPS objetivo</div><div class="row">` +
    btn('', 'foFps|' + key + '|-1', 'round', 'minus') + `<span class="pfv"><span>Objetivo:</span> <b>${f.T} FPS</b>${f.auto ? ' · <span>automático</span>' : ''}</span>` + btn('', 'foFps|' + key + '|1', 'round', 'plus') +
    btn('No usarlo en este juego', 'foOff|' + key, '', 'x') + '</div>' +
    `<p class="muted">${notes.filter(Boolean).join(' ')}</p>`;
}
async function foLoad(key) { const r = await call('fpsObj', { op: 'qc', a: key }); fo = Object.assign({ key }, r || {}); redraw('game'); }
async function perfLoad(key) {
  const r = await call('perf', key); if (r) { pf = Object.assign({}, r, { err: pf && pf.err }); redraw('game'); }
}
// Lo que hace falta pedir para cada tarjeta (una vez por apertura, o al día)
const asked = new Set();
function needFor(c) {
  const once = (k, fn) => { if (asked.has(k)) return; asked.add(k); fn(); };
  clearInterval(pfT); pfT = null;
  if (c.kind === 'game') { const key = c.g.key; once('perf:' + key, () => perfLoad(key)); once('fo:' + key, () => foLoad(key)); pfT = setInterval(() => { if (open && cards[cur] === c && !osk) perfLoad(key); }, 1500); }
  if (c.kind === 'music' || c.kind === 'discord') once('quick', async () => { quick = await call('quick'); redraw(); });
  // (lo que suena, al abrirla y cada 3 s mientras se ve: la canción que cambia sola)
  if (c.kind === 'music') { once('media', () => call('media').then(mediaSet)); pfT = setInterval(() => { if (open && cards[cur] === c && !osk) call('media').then(mediaSet); }, 3000); }
  if (c.kind === 'screens') once('screens', async () => { scr = await call('screens'); redraw('screens'); });
  if (c.kind === 'apps') once('apps', async () => { appsList = await call('apps'); redraw('apps'); });
  if (c.kind === 'friends') once('friends', async () => { const l = await call('friends'); if (l) { ctx.friends = l; redraw('friends'); } });
  if ((c.kind === 'bt' || c.kind === 'sound') && !btOn) { btOn = true; call('bt', 'start').then(() => call('bt', 'lee')); }
  // (Bluetooth: al abrirlo ya busca, como el wifi carga sus redes)
  if (c.kind === 'bt') once('btScan', () => setTimeout(() => { if (open && bt && bt.radio && !bt.buscando) call('bt', 'busca 1'); }, 900));
  if (c.kind === 'sound') once('vol', async () => { const r = await call('vol'); if (r) { vol = r; redraw('sound'); } });
  if (c.kind === 'sound') once('mix', async () => { mix = await call('mixer') || []; redraw('sound'); });
  if (c.kind === 'wifi') once('wifi', loadWifi);
  if (c.kind === 'ce' && ctx.ceMode !== 'web' && window.QCAP) once('cap', async () => {
    const current = ctx;
    await QCAP.load(current.capNotice);
    if (open && current === ctx && current.capNotice && cards[cur]?.kind === 'ce' && !inPanel) {
      const row = $('panel').querySelector('[data-stp="capF|rtq"]') || $('panel').querySelector('[data-stp="capF|efgmul"]');
      if (row) { inPanel = true; row.focus(); } else enterFirst();
    }
  });
  // (13-12-2026: lo que hay en la consola -juego o su menú de inicio-, al momento mientras se mira la tarjeta: QCAP.vivo)
  if (c.kind === 'ce' && ctx.ceMode !== 'web' && window.QCAP && QCAP.vivo) pfT = setInterval(() => { if (open && cards[cur] === c && !osk) QCAP.vivo(); }, 2000);   // (los ajustes de la consola: renderer/qc-captura.js)
}
function redraw(kind) {
  if (!open) return;
  const c = cards[cur];
  drawBadges();
  if (!kind || (c && c.kind === kind) || (kind === 'bt' && c && c.kind === 'sound')) showPanel(true);
}
function drawBadges() { [...$('dock').children].forEach((b, i) => { const has = badge(cards[i]), el = b.querySelector('.bdg'); if (has && !el) b.insertAdjacentHTML('beforeend', '<span class="bdg"></span>'); else if (!has && el) el.remove(); }); }

// ---------- Bluetooth (el mismo gestor que Ajustes → Bluetooth) ----------
const BT_ICO = { auriculares: 'headphones', mando: 'gamepad-2', teclado: 'keyboard', raton: 'mouse', movil: 'smartphone', ordenador: 'laptop', reloj: 'watch' };
const BT_ACT = { emparejar: ['Emparejar', 'link'], conectar: ['Conectar', 'bluetooth-connected'], desconectar: ['Desconectar', 'unlink'] };
function btBody() {
  const s = bt;
  if (!s) return '<div class="sub">Mirando el Bluetooth…</div>';
  if (s.error) return `<div class="sub">${esc(s.error)}</div>`;
  if (!s.radio) return '<div class="sub">Este PC no tiene Bluetooth, o está apagado.</div>';
  let h = `<div class="sub">${s.msg ? esc(s.msg) : 'Mandos, auriculares, teclados…'}${s.pin && s.pin.clase === 'Enseñar' ? ` · Escribe <b>${esc(s.pin.codigo)}</b> en ${esc(s.pin.disp)}` : ''}</div>`;
  h += `<div class="row" style="margin-bottom:1.4vh">${s.buscando ? btn(`Parar de buscar · ${s.segundos} s`, 'bt|busca 0', '', 'bluetooth-searching') : btn('Buscar dispositivos', 'bt|busca 1', 'p', 'bluetooth-searching')}</div>`;
  const devs = s.devs || [];
  h += `<div class="body"><div class="scroll"><div class="list">${devs.map(d => {
    const a = (d.acciones || []).find(x => BT_ACT[x]);
    return `<button class="it f ${d.conectado ? 'on' : ''}" data-a="${a ? `btDo|${a}|${esc(d.id)}` : 'none'}"><span class="av">${I(BT_ICO[d.tipo] || 'bluetooth')}</span><span class="t"><span class="n">${esc(d.nombre)}</span><span class="s">${esc(d.estado)}</span></span>` +
      `<span class="r">${a ? esc(BT_ACT[a][0]) : ''}</span></button>`;
  }).join('') || `<span class="muted">${s.buscando ? 'Buscando…' : 'Nada emparejado'}</span>`}</div></div></div>`;
  return h;
}
let btPinSeen = '';
window.qc.on('qc:bt', st => {
  bt = st;
  const pin = st && st.pin;
  if (pin && pin.clase !== 'Enseñar' && btPinSeen !== pin.disp + pin.clase + pin.codigo) {
    btPinSeen = pin.disp + pin.clase + pin.codigo;
    if (pin.clase === 'Escribir') keyboard(`Código para ${pin.disp} (muchos usan 0000)`, false, c => call('bt', 'pin 1 ' + c));
    else if (pin.clase === 'Confirmar') confirmPin(pin);
  }
  redraw('bt');
});
function confirmPin(pin) {
  $('panel').innerHTML = `<h2>Bluetooth</h2><div class="sub">¿Sale <b>${esc(pin.codigo)}</b> en ${esc(pin.disp)}?</div><div class="row">${btn('Sí, emparejar', 'bt|pin 1', 'p', 'check')}${btn('No', 'bt|pin 0', '', 'x')}</div>`;
  for (const b of $('panel').querySelectorAll('.f')) b.onclick = ev => fClick(b, ev);
  inPanel = true; $('panel').querySelector('.f').focus();
}

// ---------- Wi‑Fi ----------
async function loadWifi() {
  wifiSt = await call('wifi', 'status'); redraw('wifi');
  if (wifiSt && wifiSt.on) { const r = await call('wifi', 'list'); wifiNets = r; redraw('wifi'); }
}
function wifiBody() {
  const s = wifiSt;
  if (!s) return '<div class="sub">Mirando el wifi…</div>';
  // (el usuario: "que al abrirlo carguen ahí las redes y que no abra nada de Windows": todo desde aquí)
  if (s.none) return `<div class="sub">${s.wired && s.wired.connected ? `Conectado por cable · <b>${esc(s.wired.name)}</b>` : 'Este PC no tiene wifi ni cable conectado'}</div>` +
    `<div class="body"><div class="list"><button class="it f ${s.wired && s.wired.connected ? 'on' : ''}" data-a="wifiScan"><span class="av">${I('network')}</span><span class="t"><span class="n">${esc(s.wired && s.wired.name || 'Cable')}</span><span class="s">${s.wired && s.wired.connected ? 'Conectado' : 'Sin conectar'}</span></span><span class="r">${I('refresh-cw')}</span></button></div></div>`;
  if (s.perm) return `<div class="sub">Windows no deja ver las redes wifi sin el permiso de ubicación (Windows › Privacidad › Ubicación). Con él dado, salen aquí.</div><div class="row">${btn('Mirar otra vez', 'wifiScan', 'p', 'refresh-cw')}</div>`;
  let h = `<div class="sub">${wifiBusy ? esc(wifiBusy) : s.connected ? `Conectado a <b>${esc(s.ssid)}</b> · ${s.signal}%` : 'Sin conectar'}</div>`;
  h += `<div class="row" style="margin-bottom:1.4vh">${btn('Buscar otra vez', 'wifiScan', '', 'refresh-cw')}${s.connected ? btn('Desconectar', 'wifi|off', '', 'wifi-off') : ''}</div>`;
  const nets = wifiNets && wifiNets.list || [];
  if (wifiNets && wifiNets.perm) return h + '<div class="sub">Windows no deja ver las redes sin el permiso de ubicación (Windows › Privacidad › Ubicación).</div>';
  h += `<div class="body"><div class="scroll"><div class="list">${nets.map(n => `<button class="it f ${s.connected && s.ssid === n.ssid ? 'on' : ''}" data-a="wifiNet|${esc(n.ssid)}">` +
    `<span class="av">${I(n.open ? 'wifi' : 'lock')}</span><span class="t"><span class="n">${esc(n.ssid)}</span><span class="s">${s.connected && s.ssid === n.ssid ? 'Conectado' : n.saved ? 'Guardada' : n.open ? 'Abierta' : 'Con contraseña'}</span></span><span class="r">${n.signal}%</span></button>`).join('') ||
    `<span class="muted">${wifiNets ? 'No se ven redes' : 'Buscando redes…'}</span>`}</div></div></div>`;
  return h;
}
async function wifiConnect(ssid) {
  const n = (wifiNets && wifiNets.list || []).find(x => x.ssid === ssid) || {};
  const go = async pass => {
    wifiBusy = 'Conectando a ' + ssid + '…'; redraw('wifi');
    const r = await call('wifi', { ssid, pass });
    wifiBusy = r && r.ok ? '' : (r && r.error) || 'No se ha podido conectar';
    wifiSt = await call('wifi', 'status'); redraw('wifi');
    setTimeout(() => { wifiBusy = ''; redraw('wifi'); }, 6000);
  };
  if (n.saved || n.open) go(n.open && !n.saved ? '' : null);
  else keyboard('Contraseña de «' + ssid + '»', true, go);
}

// ---------- acciones ----------
async function scSave(url, n) { scFlow = null; await call('scAdd', { n, url, vfg: false }); appsList = await call('apps'); showPanel(); enterFirst(); }
async function act(a, el) {
  if (!a || a === 'none') return;
  const [k, v, w] = a.split('|');
  pressFx(el || document.activeElement); sfx(ACT_SFX[k] || 'select');
  if (k === 'closeGame' || k === 'appClose' || k === 'pwGo') haptic(0.55, 0.7, 90); else if (k !== 'vol') haptic();
  if (k === 'resume') call('resume', v);
  else if (k === 'close') call('close');
  else if (k === 'home') call('home');
  else if (k === 'askClose') { confirmClose = v; showPanel(true); const b = $('panel').querySelector('.b.bad'); if (b) b.focus(); setTimeout(() => { if (confirmClose === v) { confirmClose = null; if (open) showPanel(true); } }, 5000); }
  else if (k === 'closeGame') { confirmClose = null; call('closeGame', v); }
  else if (k === 'closeCe') { confirmClose = null; call('closeCe'); }
  else if (window.QCAP && QCAP.act(k, v, w)) {}   // (cap…: los ajustes de la consola, renderer/qc-captura.js)
  else if (k === 'vfgOn') call('vfgSet', 1);
  else if (k === 'vfgOff') call('vfgSet', 0);
  else if (k === 'webVfg') call('webVfg');
  else if (k === 'ask') { ctx.ask = null; call('askAnswer', v); }
  else if (k === 'key') call('key', v).then(mediaSet);   // (anterior / reproducir / siguiente: la tarjeta, con lo que suena ahora)
  else if (k === 'perfLim') { const r = await call('perfLimit', { key: v, dir: +w }); if (r && r.r && r.r !== 'ok' && r.r !== 'next') sfx('error'); if (pf) pf.err = r && r.r && r.r !== 'ok' && r.r !== 'next' && r.r !== 'fo' ? (r.r === 'none' || r.r === 'nonvidia' ? 'La gráfica de este PC no deja poner un límite de FPS desde Playnido.' : r.r === 'noadmin' ? 'Windows no ha dejado guardar el límite (hace falta abrir Playnido como administrador).' : 'No se ha podido poner el límite.') : ''; await perfLoad(v); if (fo && fo.key === v) await foLoad(v); }   // (FPS objetivo: su línea, al día con el límite nuevo)
  else if (k === 'perfPerm') { if (pf) { pf.err = 'Windows te pedirá permiso…'; redraw('game'); } const r = await call('perfPerm'); if (pf) pf.err = r && (r.r === 'ok' || r.r === 'already') ? 'Hecho. Los FPS se verán después de reiniciar el PC.' : r && r.r === 'cancel' ? 'Has dicho que no: los FPS no se pueden contar sin ese permiso.' : 'No se ha podido dar el permiso.'; await perfLoad(cards[cur] && cards[cur].g ? cards[cur].g.key : ''); }
  else if (k === 'foOff') { const r = await call('fpsObj', { op: 'gameSet', a: { key: v, mode: 'off', quick: true } }); fo = Object.assign({ key: v, was: true }, r || {}); redraw('game'); perfLoad(v); }   // (sin FPS objetivo: vuelve el límite a mano, con − y +)
  // (el objetivo de este juego, un paso arriba o abajo: lib/fpsobjetivo.js; el límite de «Rendimiento», al día -en AMD / Intel cambia ya-)
  else if (k === 'foFps') { const was = fo && fo.T, r = await call('fpsObj', { op: 'gameSet', a: { key: v, fpsStep: +w, quick: true } }); if (!r || r.T === was) sfx('error'); fo = Object.assign({ key: v }, r || {}); redraw('game'); perfLoad(v); }
  else if (k === 'perfHud') { await call('perfHud'); await perfLoad(cards[cur] && cards[cur].g ? cards[cur].g.key : ''); }
  else if (k === 'vol') { const r = await call('vol', v); if (r) { vol = r; redraw('sound'); } }
  else if (k === 'app') {
    // (con varias pantallas, primero en cuál)
    const wh = await call('appWhere', v);
    if (wh && wh.ask) { const a = (appsList || []).find(x => x.id === v); where = { id: v, n: a ? a.n : v, displays: wh.displays }; showPanel(); enterFirst(); return; }
    call('app', v);
  }
  else if (k === 'appOn') { where = null; call('app', v + '|' + w); }
  else if (k === 'move') { const r = await call('move', v); if (r && r.error) { scr = Object.assign({}, scr, { err: r.error }); redraw('screens'); } }
  else if (k === 'winFront') { const r = await call('winFront', v); if (r && r.error) { scr = Object.assign({}, scr, { err: r.error }); redraw('screens'); } }
  else if (k === 'winMin') { const r = await call('winMin', v); if (r) { scr = r; redraw('screens'); } }
  else if (k === 'closeWin') { await call('closeApp', v); scr = await call('screens'); redraw('screens'); }
  else if (k === 'mx') mxMute(a.slice(3));   // (Ⓐ en una fila del sonido: silenciarla o devolverle el sonido)
  else if (k === 'pwAsk') { pwAsk = v; showPanel(true); const b = $('panel').querySelector('.b.bad'); if (b) b.focus(); }
  else if (k === 'pwNo') { pwAsk = null; showPanel(true); }
  else if (k === 'rescue') { call('rescue'); }
  else if (k === 'pwGo') { pwAsk = null; if (v === 'quit') call('quit'); else if (v === 'reposo') call('reposo'); else if (!(await call('power', v))) sfx('error'); }
  else if (k === 'dcBg') { const r = await call('discordBg', !ctx.discordBg); if (r != null) ctx.discordBg = r; quick = await call('quick'); redraw(); }
  // accesos directos (tarjeta Apps)
  else if (k === 'scNew') { scFlow = { step: 'pick', cur: await call('scCurrent') }; showPanel(); enterFirst(); }
  else if (k === 'scCancel') { scFlow = null; showPanel(); enterFirst(); }
  // (se guarda ya, normal: sin la pregunta del modo mejorado -solo YouTube lleva la imagen mejorada-)
  else if (k === 'scPage') { const c = scFlow && scFlow.cur; if (!c) return; await scSave(c.url, c.title || c.url); }
  else if (k === 'scType') keyboard('Dirección de la web (twitch.tv, por ejemplo)', false, q => {
    q = String(q || '').trim(); if (!q) return;
    const url = /^https?:\/\//i.test(q) ? q : 'https://' + q;
    let n = q; try { n = new URL(url).hostname.replace(/^www\./, ''); } catch {}
    scSave(url, n);
  });
  // (la tarjeta de la app: minimizarla o cerrarla -Playnido se pone delante-)
  else if (k === 'appMin' || k === 'appClose') call(k, v + '|' + (w || ''));
  // (el usuario: «doy a cerrar Spotify y se cierra, pero el menú rápido tarda demasiado en saberlo») se marca cerrada al momento; lo de
  // verdad llega después
  else if (k === 'closeApp') {
    if (quick) { if (v === 'spotify' && quick.spotify) quick.spotify = { running: false, song: null }; if (v === 'discord' && quick.discord) quick.discord = { running: false }; redraw(); }
    await call('closeApp', v); quick = await call('quick'); redraw();
  }
  else if (k === 'appPad') { const r = await call('appPad', ctx.appPad === false); if (r != null) ctx.appPad = r; redraw(); }
  else if (k === 'bt') call('bt', v);
  else if (k === 'btDo') call('bt', v === 'emparejar' ? 'empareja ' + w : v === 'conectar' ? `conecta ${w} 1` : `conecta ${w} 0`);
  else if (k === 'btOut') call('bt', 'salida ' + a.slice(6));
  else if (k === 'wifi') { const r = await call('wifi', v); if (v === 'off' && r) { wifiSt = r; redraw('wifi'); } }
  else if (k === 'wifiScan') { wifiNets = null; redraw('wifi'); loadWifi(); }
  else if (k === 'wifiNet') wifiConnect(a.slice(8));
}

// ---------- teclado en pantalla (contraseña del wifi, PIN de Bluetooth) ----------
let osk = null;
function keyboard(q, secret, cb) {
  osk = { val:'', secret, cb, upper:false, show:false, origin:document.activeElement };
  $('osk').innerHTML = PlayKeys.layout(q, '', { quick:true, secret });
  $('osk').classList.add('on');
  for (const b of $('oskK').children) b.onclick = () => oskKey(b.dataset.c);
  drawOsk();
  $('oskK').querySelector('.k').focus();
}
function drawOsk() {
  PlayKeys.update($('oskV'), osk.val, osk.upper, osk.secret, osk.show);
}
function oskKey(c) {
  const o = osk; if (!o) return;
  if (c === '⏎') { const cb = o.cb, v = o.val; oskClose(); cb(v); return; }
  if (c === '⌫') o.val = [...o.val].slice(0, -1).join('');
  else if (c === '⇧') o.upper = !o.upper;
  else if (c === '👁') o.show = !o.show;
  else if (c) o.val = (o.val + (o.upper ? c.toUpperCase() : c)).slice(0, 63);
  drawOsk();
}
function oskClose() {
  const old = osk?.origin;
  const origin = old?.isConnected ? old : [...$('panel').querySelectorAll('.f')].find(b => b.dataset.a === old?.dataset.a);
  osk = null;
  $('osk').classList.remove('on');
  $('osk').replaceChildren();
  if (origin?.isConnected && origin.offsetParent) origin.focus({ preventScroll:true });
  else if (inPanel && $('panel').querySelector('.f')) $('panel').querySelector('.f').focus();
  else focusDock();
}

// ---------- moverse ----------
function spatial(list, from, dir) {
  const r0 = from.getBoundingClientRect(), a = { x: r0.left + r0.width / 2, y: r0.top + r0.height / 2 };
  let best = null, bd = Infinity;
  for (const e of list) {
    if (e === from) continue;
    const r = e.getBoundingClientRect(), b = { x: r.left + r.width / 2, y: r.top + r.height / 2 }, dx = b.x - a.x, dy = b.y - a.y;
    if (!{ l: dx < -6, r: dx > 6, u: dy < -6, d: dy > 6 }[dir]) continue;
    const h = dir === 'l' || dir === 'r';
    const d = (h ? Math.abs(dx) : Math.abs(dy)) + (h ? Math.abs(dy) * 3 : Math.abs(dx) * 0.6);
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}
// (13-12-2026, el usuario: «es poco satisfactorio que se vayan viendo de dos en dos los ajustes… mejora cómo se mueve el menú rápido») la lista
// se desliza sola, suave, hasta dejar lo elegido en el centro (antes: scrollIntoView «nearest», que lo dejaba pegado al borde y con la lista
// corta se veían dos filas cada vez). instant: al redibujar, solo si se ha quedado fuera de la vista
let revA = null;
// Recalcular el área visible si cambia la pantalla, la escala o la altura de una fila.
const keepSelection = new ResizeObserver(() => {
  const b = document.activeElement;
  if (!open || !inPanel || osk || !b?.closest('#panel .scroll')) return;
  const r = b.getBoundingClientRect(), box = b.closest('.scroll').getBoundingClientRect();
  if (r.top < box.top + 4 || r.bottom > box.bottom - 4) reveal(b, true);
});
function reveal(el, instant) {
  // (14-12-2026) lo que de verdad se desplaza: la lista (.scroll) o, en las tarjetas sin ella, su caja (.body); si ninguna, como antes
  const can = x => x && x.scrollHeight - x.clientHeight > 1;
  let sc = el && el.closest && el.closest('.scroll'); if (!can(sc)) sc = el && el.closest && el.closest('.body');
  if (!can(sc)) { if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' }); return; }
  const r = el.getBoundingClientRect(), sr = sc.getBoundingClientRect();
  const max = sc.scrollHeight - sc.clientHeight;
  revA = null;
  if (instant || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    if (r.top < sr.top + 8) sc.scrollTop += r.top - sr.top - 8;
    else if (r.bottom > sr.bottom - 8) sc.scrollTop += r.bottom - sr.bottom + 8;
    return;
  }
  const to = Math.max(0, Math.min(max, sc.scrollTop + (r.top + r.height / 2) - (sr.top + sr.height / 2)));
  if (Math.abs(to - sc.scrollTop) < 2) return;
  const from = sc.scrollTop, t0 = performance.now(), dur = 190, me = revA = {};
  const step = t => { if (revA !== me) return; const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); sc.scrollTop = from + (to - from) * e; if (k < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
// (las filas con ◀ ▶ -data-stp-: con el ratón, la flecha pulsada)
function fClick(b, ev) { const d = b.dataset.stp && ev && ev.target && ev.target.closest && ev.target.closest('[data-d]'); act(d ? b.dataset.stp + '|' + d.dataset.d : b.dataset.a, b); }
function move(dir) {
  if (osk) { const n = spatial([...$('oskK').children], document.activeElement, dir); if (n) { n.focus(); sfx('move'); } return; }
  if (!inPanel) {
    const cols = +$('dock').style.getPropertyValue('--cols') || cards.length;
    let next = cur;
    if (dir === 'l' && cur > 0) next--;
    else if (dir === 'r' && cur < cards.length - 1) next++;
    else if (dir === 'u' && cur >= cols) next -= cols;
    else if (dir === 'd' && (Math.floor(cur / cols) + 1) * cols < cards.length) next = Math.min(cards.length - 1, cur + cols);
    else if (dir === 'u') { if (enterPanel()) sfx('move'); }
    if (next !== cur) { cur = next; focusDock(); showPanel(); sfx('move'); }
    return;
  }
  const f = [...$('panel').querySelectorAll('.f')], a = document.activeElement;
  // (en una fila del sonido, ◀ ▶ cambian su volumen; ▲ ▼, a la de arriba o la de abajo)
  if (a && a.classList.contains('mx') && (dir === 'l' || dir === 'r')) { if (mxStep(a.dataset.a.slice(3), dir === 'r' ? 10 : -10)) sfx('move'); return; }
  // (13-12-2026: en las filas de un ajuste -los de la consola-, ◀ ▶ cambian su valor; ▲ ▼, de fila en fila)
  if (a && a.dataset && a.dataset.stp && (dir === 'l' || dir === 'r')) { act(a.dataset.stp + '|' + (dir === 'r' ? 1 : -1), a); return; }
  const n = spatial(f, a, dir);
  if (n) { n.focus({ preventScroll: true }); reveal(n); sfx('move'); }
  else if (dir === 'd') { focusDock(); sfx('move'); }
}
function back() {
  sfx('back');
  if (osk) { oskClose(); return; }
  if (ctx.ask) { ctx.ask = null; call('askAnswer', null); return; }
  if (confirmClose) { confirmClose = null; showPanel(true); return; }
  if (pwAsk) { pwAsk = null; showPanel(true); return; }
  if (where || scFlow) { where = null; scFlow = null; showPanel(); enterFirst(); return; }
  if (inPanel) { focusDock(); return; }
  call('close');
}
function press() {
  const a = document.activeElement;
  if (osk) { if (a && a.dataset.c != null) { pressFx(a); sfx('move'); oskKey(a.dataset.c); } return; }
  if (!inPanel) { pressFx(a); sfx('select'); haptic(); enterPanel(); return; }
  if (a && a.dataset.a) act(a.dataset.a, a);
}
// (09-12-2026, el usuario: «las acciones del menú rápido hazlas con mejores animaciones y con sonido al clicar y que se sienta al hacer una
// acción») cada acción: el botón se hunde y rebota con un destello, suena (los toques de Playnido, renderer/sfx.js) y el mando vibra un instante
const sfx = k => { try { window.SFX && SFX(k); } catch {} };
const haptic = (s, w, ms) => { try { window.HAPTIC && HAPTIC(s, w, ms); } catch {} };
function pressFx(el) {
  if (!el || !el.classList) return;
  el.classList.remove('pressed'); void el.offsetWidth; el.classList.add('pressed');
  clearTimeout(el._pt); el._pt = setTimeout(() => el.classList.remove('pressed'), 450);
}
// el sonido de cada acción: volver, ajustes que se encienden o apagan, o elegir
const ACT_SFX = { resume: 'ok', home: 'ok', close: 'back', closeCe: 'back', closeGame: 'toggle', appClose: 'toggle', appMin: 'back', askClose: 'select', perfHud: 'toggle', perfLim: 'toggle', appPad: 'toggle', vfgOn: 'toggle', vfgOff: 'toggle', vol: 'move', mute: 'toggle', mx: 'toggle', dcBg: 'toggle', pwGo: 'ok', pwNo: 'back' };

// Mando (la ventana tiene el foco: pad.exe la pone delante)
let prev = [], held = null, next = 0, loopFrame = 0;
function qcGamepad() {
  try {
    const pads = window.qc.pads ? window.qc.pads() : navigator.getGamepads?.();
    return pads && Array.from(pads).find(Boolean);
  } catch { return null; }
}
function loop(t) {
  if (!open) return;
  const gp = qcGamepad();
  // (también sin el foco: pad.exe deja el mando para el menú mientras está abierto, y el menú vuelve a pedir el foco)
  if (gp) {
    const p = i => gp.buttons[i] && gp.buttons[i].pressed, ed = i => p(i) && !prev[i];
    if (ed(0)) press();
    if (ed(1)) back();
    // Teclado, como en las consolas: Ⓧ borrar (mantener: sigue borrando) · Ⓨ espacio · LT mayúsculas · Start aceptar · Ⓑ cancelar
    if (osk) {
      if (ed(2)) { oskKey('⌫'); loop.bs = t + 420; } else if (p(2) && t > (loop.bs || 0)) { oskKey('⌫'); loop.bs = t + 70; }
      if (ed(3)) oskKey(' '); if (ed(6)) oskKey('⇧'); if (ed(9)) oskKey('⏎');
    }
    if (!osk && ed(4) && !inPanel && cur > 0) { cur = 0; focusDock(); showPanel(); }
    if (!osk && ed(5) && !inPanel) { cur = cards.length - 1; focusDock(); showPanel(); }
    const lx = gp.axes[0] || 0, ly = gp.axes[1] || 0;
    const d = p(14) || lx < -0.55 ? 'l' : p(15) || lx > 0.55 ? 'r' : p(12) || ly < -0.55 ? 'u' : p(13) || ly > 0.55 ? 'd' : null;
    if (d) { if (held !== d || t > next) { move(d); next = t + (held === d ? 120 : 360); held = d; } } else held = null;
    // stick derecho: desplazar la lista
    const ry = gp.axes[3] || 0;
    if (!osk && Math.abs(ry) > 0.25) { const s = $('panel').querySelector('.scroll') || $('panel'); if (s) { revA = null; s.scrollTop += Math.sign(ry) * ry * ry * 30; } }
    prev = gp.buttons.map(b => b.pressed);
  } else { prev = []; held = null; }
  loopFrame = requestAnimationFrame(loop);
}
// Teclado y ratón también
addEventListener('keydown', e => {
  // (con el teclado en pantalla abierto, el de verdad escribe en él, como en el de Playnido: antes las letras no hacían nada y Retroceso lo cerraba)
  if (osk && !e.ctrlKey && !e.altKey && !e.metaKey) {
    if (e.key === 'Enter') { e.preventDefault(); oskKey('⏎'); return; }
    if (e.key === 'Backspace') { e.preventDefault(); oskKey('⌫'); return; }
    if (e.key.length === 1) { e.preventDefault(); osk.val = (osk.val + e.key).slice(0, 63); oskKey(''); return; }
  }
  const k = { ArrowLeft: 'l', ArrowRight: 'r', ArrowUp: 'u', ArrowDown: 'd' }[e.key];
  if (k) { e.preventDefault(); move(k); }
  else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); press(); }
  else if (e.key === 'Escape' || e.key === 'Backspace') { e.preventDefault(); back(); }
});
addEventListener('mousedown', e => { if (!e.target.closest('#wrap') && !e.target.closest('#osk')) call('close'); });

// ---------- abrir y cerrar ----------
window.qc.on('qc:show', c => {
  ctx = c || ctx;
  open = true; pf = null; fo = null; inPanel = false; confirmClose = null; pwAsk = null; where = null; scFlow = null; mix = null; scr = null; asked.clear(); quick = null; media = null; wifiBusy = ''; vol = null; osk = null; $('osk').classList.remove('on');
  $('hb').textContent = ctx.from === 'playnido' ? 'Volver a Playnido' : 'Volver';
  buildCards();
  // (empieza en el juego si lo hay; si no, en la música)
  cur = 0;
  if (ctx.card) { const i = cards.findIndex(c => c.id === ctx.card); if (i >= 0) cur = i; }
  $('osk').replaceChildren();
  drawDock(); focusDock(); showPanel();
  if (ctx.ask) enterFirst();
  document.body.classList.toggle('bg', !!ctx.bg);
  $('bg').style.backgroundImage = ctx.bg && ctx.bg.hero ? `url("${String(ctx.bg.hero).replace(/["\\\n]/g, c => encodeURIComponent(c))}")` : '';
  document.body.classList.add('show');
  // El documento cargado aún no contiene la tarjeta de la capturadora.
  // La ventana empieza a componer con opacidad cero y sin foco.
  if ($('dock').childElementCount && $('panel').childElementCount) {
    call('mounted', c.seq).then(ok => {
      if (!ok) return;
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (open && ctx === c) call('painted', c.seq);
      }));
    });
  }
  sfx('open');
  prev = qcGamepad()?.buttons.map(b => b.pressed) || [];
  held = null;
  cancelAnimationFrame(loopFrame);
  loopFrame = requestAnimationFrame(loop);
  tick();
  setTimeout(() => { if (open && !document.hasFocus()) call('refocus'); }, 450);
});
window.qc.on('qc:lang', r => { if (r) i18n.set(r.lang, r.dict); });
qc.on('qc:hide', () => {
  cancelAnimationFrame(loopFrame);
  if (open) sfx('close');
  osk = null; $('osk').classList.remove('on'); $('osk').replaceChildren();
  open = false; clearInterval(pfT); pfT = null;
  document.body.classList.remove('show');
  if (btOn) { btOn = false; call('bt', 'stop'); }
});
window.qc.on('qc:capNotice', data => {
  if (!open || !ctx.ce || !data?.target) return;
  ctx.capNotice = data;
  if (asked.has('cap')) window.QCAP?.notice(data);
});
window.qc.on('qc:friends', l => { if (l) { ctx.friends = l; redraw('friends'); } });
