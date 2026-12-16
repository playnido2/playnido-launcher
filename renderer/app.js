'use strict';
const $ = id => document.getElementById(id);
const api = window.nexo;
const I = n => (window.ICONS && ICONS[n]) || '';
const B = n => (window.BRANDS && BRANDS[n]) || '';
// Letra de toda la app (Ajustes → Letra; fuentes en fonts/). También en localStorage, para ponerla antes del primer pintado

const STORE = { custom: 'Añadido por ti', steam: 'Steam', epic: 'Epic Games', gog: 'GOG', xbox: 'Xbox (PC)', riot: 'Riot Games', rockstar: 'Rockstar Games', ea: 'EA app', ubisoft: 'Ubisoft Connect', battlenet: 'Battle.net' };
const PLAT = {
  pc: { n: 'PC', c: '#5b8cff' }, ps5: { n: 'PS5', c: '#2f7dff' }, ps4: { n: 'PS4', c: '#7aa8ff' },
  ps3: { n: 'PS3', c: '#9db8ff' }, vita: { n: 'PS Vita', c: '#b7c7ff' }, xbox: { n: 'Xbox', c: '#2fbf55' }, xboxpc: { n: 'Xbox (PC)', c: '#7fd99a' }, switch: { n: 'Switch', c: '#ff4b3a' },
};
// (el usuario: «la sección tienda ponla después de consola y noticias después de apps»)
const TABS = [
  ['juegos', 'Juegos', 'gamepad-2'], ['consola', 'Consola', 'tv'], ['tienda', 'Tienda', 'store'],
  ['amigos', 'Amigos', 'users'], ['horas', 'Progreso', 'trophy'], ['apps', 'Apps', 'layout-grid'],
  ['noticias', 'Noticias', 'news'], ['cuentas', 'Cuentas', 'link'], ['ajustes', 'Ajustes', 'settings'],
  ['energia', 'Apagar', 'power']
];
const SECS = [['populares', 'Populares'], ['ofertas', 'Ofertas'], ['novedades', 'Novedades'], ['nintendo', 'Nintendo'], ['playstation', 'PlayStation'], ['xbox', 'Xbox'], ['epic', 'Epic Games'], ['gog', 'GOG'], ['accion', 'Acción'], ['aventura', 'Aventura'], ['rpg', 'Rol'],
  ['shooter', 'Disparos'], ['deportes', 'Deportes'], ['carreras', 'Carreras'], ['estrategia', 'Estrategia'], ['simulacion', 'Simulación'], ['terror', 'Terror'], ['indie', 'Indie'], ['claves', 'Claves'], ['saldo', 'Saldo'], ['buscar', 'Buscar'], ['seguimiento', 'Seguimiento'], ['chollos', 'Chollos en claves']];
// (12-12-2026, el usuario: «en Cuentas faltan EA y otras que sí salen en Canjear claves») una sola lista de plataformas para Tienda › Claves
// y para Cuentas, en el mismo orden: id (el de canjear: main.js REDEEM), n, br (su icono), acc (sus cuentas de ACC_INFO, las que se conectan
// de verdad) o, las que no tienen forma oficial de conectarse, web (la de su cuenta, dentro de Playnido), store (sus juegos instalados: la
// tienda de la biblioteca), what (qué pasa con ella en Playnido) y grad
const PLATS = [
  { id: 'steam', n: 'Steam', br: 'steam', acc: ['steam'] },
  { id: 'epic', n: 'Epic Games', br: 'epic', acc: ['epic'] },
  { id: 'gog', n: 'GOG', br: 'gog', acc: ['gog'] },
  { id: 'ea', n: 'EA', br: 'ea', store: 'ea', web: 'https://myaccount.ea.com/', grad: 'linear-gradient(135deg,#2a0b10,#e0403a)',
    what: 'Los juegos que instalas con la EA app salen solos en Juegos y se abren con ella. EA no da una forma oficial de leer tu biblioteca, así que tu cuenta no se conecta aquí.' },
  { id: 'ubisoft', n: 'Ubisoft', br: 'ubisoft', store: 'ubisoft', web: 'https://account.ubisoft.com/', grad: 'linear-gradient(135deg,#0a1630,#2a6bd9)',
    what: 'Los juegos que instalas con Ubisoft Connect salen solos en Juegos y se abren con él. Ubisoft no da una forma oficial de leer tu biblioteca, así que tu cuenta no se conecta aquí.' },
  { id: 'riot', n: 'Riot Games', br: 'riot', acc: ['riot'] },
  { id: 'ms', n: 'Microsoft Store', br: null, store: 'xbox', web: 'https://account.microsoft.com/', grad: 'linear-gradient(135deg,#0f1a2a,#3a7ad9)',
    what: 'Los juegos de PC de Microsoft Store y de la app Xbox salen solos en Juegos al instalarlos. Tu cuenta Microsoft es la de Xbox: conéctala en Xbox para ver tus juegos y tus logros.' },
  { id: 'xbox', n: 'Xbox', br: 'xbox', acc: ['xbox'] },
  { id: 'psn', n: 'PlayStation', br: 'playstation', acc: ['psn'] },
  { id: 'nintendo', n: 'Nintendo', br: 'switch', acc: ['nintendo', 'nsf'] },
];
// Dónde se canjea cada clave (la clave ya escrita donde se puede; si no, copiada: Ctrl+V)
const microsoftKey = id => id === 'ms' || id === 'xbox';
async function refreshMS() {
  if (msBusy) return;
  msBusy = true;
  try {
    toast('Buscando juegos de Microsoft Store…');
    const old = new Set((games || []).map(g => g.key));
    games = await api.refreshMS();
    const added = games.filter(g => g.store === 'xbox' && !old.has(g.key));
    render();
    toast(added.length ? 'Añadidos · ' + added.map(g => g.title).join(', ') : 'Sin juegos nuevos. Puedes instalarlos desde la biblioteca de Microsoft Store.');
  } catch { toast('No se pudo actualizar Microsoft Store. Inténtalo de nuevo.'); }
  finally { msBusy = false; }
}
const REDEEM = PLATS.map(p => [p.id, p.n, p.br]);
// (Cuentas, las que no se conectan: sus juegos que Playnido ha encontrado en este PC; null mientras se buscan)
const platGames = p => games ? games.filter(g => g.store === p.store).length : null;
const platSub = p => { const n = platGames(p); return n == null ? 'Buscando juegos…' : n ? n === 1 ? '1 juego instalado' : `${n} juegos instalados` : 'Ningún juego instalado'; };
// Ajustes › Pantalla (dispInfo: las pantallas; dispSel: la elegida) y el RTX HDR de la capturadora
let dispInfo = null, dispSel = 0, dispBusy = false, rtxInfo = null, dispErrAt = 0;
const dispCur = () => Array.isArray(dispInfo) ? dispInfo[Math.min(dispSel, dispInfo.length - 1)] : null;
function dispSub() { const d = dispCur(); return d ? `${d.cur[0]}×${d.cur[1]} · ${d.cur[2]} Hz${d.hdr.on ? ' · HDR' : ''}` : 'Resolución, hercios y HDR'; }
function dispLoad(force) {
  // (si la última vez falló, se vuelve a mirar al entrar otra vez, pero no más de una vez cada 10 s)
  if (dispBusy || (dispInfo && !force && (Array.isArray(dispInfo) || Date.now() - dispErrAt < 10000))) return;
  dispBusy = true;
  // (al llegar, la ficha de Pantalla solo se vuelve a pintar si es la que se está viendo: antes saltaba a Pantalla aunque ya
  // estuvieras en otra opción de Ajustes)
  api.displayList().then(l => { dispInfo = l; dispBusy = false; if (!Array.isArray(l)) dispErrAt = Date.now(); if (tab === 'ajustes') {
    const tl = $('rail').querySelector('[data-k="display"] .lab span'); if (tl) tl.textContent = dispSub();
    if (lastKey.ajustes !== 'display' || deskLib()) return;
    const a = document.activeElement && document.activeElement.closest && document.activeElement.closest('#hero') && document.activeElement.dataset.act;
    hero('display'); const b = a && $('hero').querySelector(`[data-act="${CSS.escape(a)}"]`); if (b) b.focus({ preventScroll: true }); } }).catch(() => { dispBusy = false; });
}
function dispHtml() {
  const head = '<div class="kicker">Ajustes · Pantalla</div><h1 class="sm">Pantalla</h1>';
  if (!dispInfo) { dispLoad(); return head + '<p class="info">Mirando la pantalla…</p>'; }
  if (!Array.isArray(dispInfo)) { dispLoad(); return head + `<p class="info">${esc(dispInfo.error || 'No se ha podido leer la pantalla')}</p>`; }
  const d = dispCur(); if (!d) return head + '<p class="info">No hay pantallas</p>';
  const res = [], seen = new Set();
  const ar = d.cur[0] / d.cur[1];
  for (const [w, h] of d.modes.slice().sort((a, b) => b[0] * b[1] - a[0] * a[1] || b[0] - a[0])) { const k = w + 'x' + h; if (!seen.has(k) && Math.abs(w / h - ar) < 0.02 && w >= 1280) { seen.add(k); res.push([w, h]); } }
  if (!seen.has(d.cur[0] + 'x' + d.cur[1])) res.unshift([d.cur[0], d.cur[1]]);
  const hz = [...new Set(d.modes.filter(m => m[0] === d.cur[0] && m[1] === d.cur[1]).map(m => m[2]))].filter(v => v >= 50 || v === 24 || v === 30 || v === d.cur[2]).sort((a, b) => b - a);
  // (11-12-2026: una vez llegó la lista de modos sin los de la resolución que se está usando y la fila de hercios salió vacía; al
  // menos los de ahora)
  if (!hz.length) hz.push(d.cur[2]);
  return head + `<p class="info"><b>${d.cur[0]}×${d.cur[1]} · ${d.cur[2]} Hz${d.hdr.on ? ' · HDR' : ''}</b></p>` +
    (dispInfo.length > 1 ? `<div class="actions wrap" data-noi18n>${dispInfo.map((x, i) => btn(esc(x.name || 'Pantalla ' + (i + 1)), 'dispPick|' + i, i === dispSel, i === dispSel ? 'check' : 'monitor')).join('')}</div>` : '') +
    `<p class="info">Resolución</p><div class="actions dispRow" data-noi18n>${res.slice(0, 8).map(([w, h]) => btn(w + '×' + h, `dispRes|${w}|${h}`, w === d.cur[0] && h === d.cur[1], w === d.cur[0] && h === d.cur[1] ? 'check' : '')).join('')}</div>` +
    `<p class="info">Hercios (imágenes por segundo de la pantalla)</p><div class="actions dispRow" data-noi18n>${hz.map(v => btn(v + ' Hz', 'dispHz|' + v, v === d.cur[2], v === d.cur[2] ? 'check' : '')).join('')}</div>` +
    (d.hdr.sup ? `<p class="info">HDR (más brillo y color en juegos y vídeos que lo tienen)</p><div class="actions wrap">${btn('Activado', 'dispHdr|1', d.hdr.on, d.hdr.on ? 'check' : 'monitor-play')}${btn('Desactivado', 'dispHdr|0', !d.hdr.on, !d.hdr.on ? 'check' : '')}</div>` : '<p class="info muted">Esta pantalla no tiene HDR.</p>');
}
function rtxHtml() {
  if (!rtxInfo) { api.ceRtx().then(r => { rtxInfo = r || {}; if (tab === 'ajustes' && lastKey.ajustes === 'capture' && rtxInfo.nvidia) { const a = document.activeElement && document.activeElement.dataset && document.activeElement.dataset.act; hero('capture'); const b = a && $('hero').querySelector(`[data-act="${a}"]`); if (b) b.focus(); } }).catch(() => {}); return ''; }
  if (!rtxInfo.nvidia || !rtxInfo.ce) return '';
  return `<p class="info">RTX HDR: pasa la imagen de la consola a HDR con la gráfica NVIDIA.</p><div class="actions wrap">${btn('Activado', 'rtxSet|1', rtxInfo.on, rtxInfo.on ? 'check' : 'monitor-play')}${btn('Desactivado', 'rtxSet|0', !rtxInfo.on, !rtxInfo.on ? 'check' : '')}</div>`;
}
// ---------- Ajustes › Almacenamiento (lib/almacen.js) ----------
// (11-12-2026, el usuario: «En ajustes pon apartado donde se ve nuestro almacenamiento como esta de lleno con iconos y asi») cada disco con
// su icono (SSD, disco duro, USB, red), lo lleno que está y lo que ocupan en él los juegos instalados, los más grandes primero. Con el mando:
// ←/→ entre los discos (el elegido enseña sus juegos debajo), ↓ a sus juegos; A en un juego lo abre en Juegos. Sale al momento con lo de la
// última vez y lo nuevo llega detrás (stoInfo.busy: se vuelve a preguntar mientras se ve la página)
let stoInfo = null, stoSel = null, stoBusy = false, stoT = 0, stoAt = 0;
const STO_ICO = { nvme: 'memory-stick', ssd: 'memory-stick', hdd: 'hard-drive', usb: 'usb', sd: 'usb', net: 'network', cd: 'disc', virt: 'hard-drive', disk: 'hard-drive' };
const STO_KIND = { nvme: 'SSD NVMe', ssd: 'SSD', hdd: 'Disco duro', usb: 'USB', sd: 'Tarjeta SD', net: 'Unidad de red', cd: 'CD o DVD', virt: 'Disco virtual', disk: 'Disco' };
// (como los cuenta Windows: 1 GB = 1024 MB)
function fmtB(b) {
  if (!(b >= 0)) return '—';
  const [v, u] = b >= 2 ** 40 ? [b / 2 ** 40, 'TB'] : b >= 2 ** 30 ? [b / 2 ** 30, 'GB'] : b >= 2 ** 20 ? [b / 2 ** 20, 'MB'] : [b / 1024, 'KB'];
  return v.toLocaleString(i18n.loc(), { maximumFractionDigits: v < 10 ? 1 : 0 }) + ' ' + u;
}
const stoKind = d => d.kind === 'usb' && d.media ? (d.media === 'ssd' ? 'SSD externo (USB)' : 'Disco duro externo (USB)') : STO_KIND[d.kind] || 'Disco';
// (su nombre: el que le pusiste en Windows o, si no tiene, como lo llama Windows)
const stoName = d => d.label ? `<span data-noi18n>${esc(d.label)}</span>` : d.kind === 'net' && d.net ? `<span data-noi18n>${esc(d.net.split(/\\+/).filter(Boolean).pop() || d.net)}</span>`
  : d.kind === 'net' ? 'Unidad de red' : d.kind === 'usb' ? 'USB' : d.kind === 'sd' ? 'Tarjeta SD' : d.kind === 'cd' ? 'CD o DVD' : 'Disco local';
const stoGames = l => (stoInfo ? stoInfo.games : []).filter(g => g.l === l && !isApp(g)).sort((a, b) => (b.b || 0) - (a.b || 0) || a.title.localeCompare(b.title));
function stoSub() {
  if (!stoInfo) { stoLoad(false, false); return 'Discos y espacio libre'; }
  const D = stoInfo.drives.filter(d => d.total > 0); if (!D.length) return 'Discos y espacio libre';
  const s = D.find(d => d.sys) || D[0];
  return D.length === 1 ? `${fmtB(s.free)} libres de ${fmtB(s.total)}` : `${D.length} unidades · ${fmtB(D.reduce((a, d) => a + d.free, 0))} libres`;
}
function stoLoad(force, page) {
  if (stoBusy) return; stoBusy = true;
  api.storage({ force: !!force, games: !!page }).then(r => {
    stoBusy = false; if (!r || r.error) return;
    stoInfo = r; stoRefresh();
    clearTimeout(stoT);
    if (r.busy && tab === 'ajustes' && lastKey.ajustes === 'storage') stoT = setTimeout(() => stoLoad(false, true), 1500);
  }).catch(() => { stoBusy = false; });
}
// (vuelve a pintar la página si es la que se ve, con el foco y la lista donde estaban)
function stoRefresh() {
  if (tab !== 'ajustes') return;
  const tl = $('rail').querySelector('[data-k="storage"] .lab span'); if (tl) tl.textContent = stoSub();
  if (lastKey.ajustes !== 'storage' || deskLib()) return;
  const html = stoHtml(true), h = $('hero');
  if (h.dataset.sto === html) return;
  const a = document.activeElement && document.activeElement.closest && document.activeElement.closest('#hero') && document.activeElement.dataset.act;
  const gl = h.querySelector('.stoGames'), st = gl ? gl.scrollTop : 0;
  hero('storage');
  const g2 = h.querySelector('.stoGames'); if (g2) g2.scrollTop = st;
  const b = a && h.querySelector(`[data-act="${CSS.escape(a)}"]`); if (b) b.focus({ preventScroll: true });
}
function stoGamesHtml() {
  const d = stoInfo && stoInfo.drives.find(x => x.l === stoSel); if (!d) return '';
  const L = stoGames(d.l), gb = L.reduce((a, g) => a + (g.b > 0 ? g.b : 0), 0), used = Math.max(0, d.total - d.free), max = Math.max(1, ...L.map(g => g.b > 0 ? g.b : 0));
  return `<p class="info foSec">Juegos en ${stoName(d)} <span data-noi18n>(${d.l}:)</span></p>` +
    (d.total ? `<div class="stoLeg${d.free / d.total < 0.1 ? ' low' : ''}"><span><i class="g"></i>Juegos <b>${fmtB(gb)}</b></span><span><i class="o"></i>Otros <b>${fmtB(Math.max(0, used - gb))}</b></span><span><i class="fr"></i>Libre <b>${fmtB(d.free)}</b></span></div>` : '') +
    (L.length ? `<div class="alist stoGames">${L.map(g => `<button class="stoGame f" data-act="stoGame|${esc(g.key)}">${platIco(g.store) || `<i class="stoNo">${I('gamepad-2')}</i>`}<span class="stoGt" data-noi18n>${esc(g.title)}</span><span class="stoGb"><i style="width:${g.b > 0 ? (g.b / max * 100).toFixed(1) : 0}%"></i></span><b class="stoGs">${g.b == null ? 'Midiendo…' : g.b < 0 ? '—' : fmtB(g.b)}</b></button>`).join('')}</div>`
      : `<p class="info muted">${d.kind === 'net' && !d.total ? 'Esta unidad de red no contesta.' : 'No hay juegos instalados en esta unidad.'}</p>`);
}
function stoHtml(peek) {
  const head = '<div class="kicker">Ajustes · Almacenamiento</div><h1 class="sm">Almacenamiento</h1>';
  // (al abrirla: lo libre al momento y la lista de discos y juegos otra vez, como mucho una vez por minuto)
  if (!peek && Date.now() - stoAt > 60e3) { stoAt = Date.now(); clearTimeout(stoT); stoBusy = false; stoLoad(true, true); }
  if (!stoInfo || (stoInfo.first && !stoInfo.drives.length)) return head + '<p class="info">Mirando tus discos…</p>';
  const D = stoInfo.drives;
  if (!D.length) return head + '<p class="info">No se ha podido leer ningún disco de este PC.</p>';
  if (!stoSel || !D.some(d => d.l === stoSel)) stoSel = (D.find(d => d.sys) || D[0]).l;
  const G = new Map(); for (const g of stoInfo.games) if (g.b > 0 && !isApp(g)) G.set(g.l, (G.get(g.l) || 0) + g.b);
  const tot = D.reduce((a, d) => a + d.total, 0), free = D.reduce((a, d) => a + d.free, 0);
  const cards = D.map(d => {
    const used = Math.max(0, d.total - d.free), gb = Math.min(G.get(d.l) || 0, used), pg = d.total ? gb / d.total * 100 : 0, po = d.total ? (used - gb) / d.total * 100 : 0;
    return `<button class="stoDrive f${d.l === stoSel ? ' on' : ''}${d.total && d.free / d.total < 0.1 ? ' low' : ''}" data-act="stoPick|${d.l}"><span class="stoIco k-${d.kind}">${I(STO_ICO[d.kind] || 'hard-drive')}</span><span class="stoMain">` +
      `<span class="stoTop"><b>${stoName(d)}</b> <span data-noi18n>(${d.l}:)</span>${d.sys ? '<em>Windows</em>' : ''}</span><span class="stoKind">${stoKind(d)}</span>` +
      (d.total ? `<span class="stoBar"><i class="g" style="width:${pg.toFixed(2)}%"></i><i class="o" style="width:${po.toFixed(2)}%"></i></span><span class="stoNums"><b>${fmtB(d.free)}</b> libres de ${fmtB(d.total)}</span>`
        : '<span class="stoNums">Sin conexión</span>') + '</span></button>';
  }).join('');
  const html = head + `<p class="info">${D.length > 1 ? `${D.length} unidades · ` : ''}<b>${fmtB(free)}</b> libres de ${fmtB(tot)}${stoInfo.busy ? ` · <span class="stoBusy"><span class="spin">${I('refresh-cw')}</span>Mirando…</span>` : ''}</p>` +
    `<div class="stoDrives">${cards}</div><div id="stoG">${stoGamesHtml()}</div>`;
  if (!peek) requestAnimationFrame(() => { const h = $('hero'); if (h) h.dataset.sto = html; });
  return html;
}
// (ponerse en un disco con el mando lo elige: debajo salen sus juegos, sin volver a pintar los discos)
document.addEventListener('focusin', e => {
  const t = e.target; if (!t.classList || !t.classList.contains('stoDrive')) return;
  const l = (t.dataset.act || '').split('|')[1]; if (!l || l === stoSel) return;
  stoSel = l; for (const c of $('hero').querySelectorAll('.stoDrive')) c.classList.toggle('on', c === t);
  const g = $('stoG'); if (g) g.innerHTML = stoGamesHtml();
  const h = $('hero'); h.dataset.sto = stoHtml(true);
});
// ---------- Ajustes › FPS objetivo (lib/fpsobjetivo.js) y su ficha en cada juego ----------
// (el usuario: «haz lo de que se pueda activar una opción en el launcher que haga que los juegos de pc lleguen todos a los fps que
// seleccionemos. En mi tv pues que es 4k 120 pues que pueda poner que quiero llegar a esos fps») foInfo: lo de este PC y lo elegido;
// foG: la ficha FPS objetivo de un juego abierta encima ({ key, r, prog, osErr })
let foInfo = null, foBusy = false, foG = null;
const FO_MODE = { auto:'Modo elegido por el juego', r85: '85 %', r75: '75 %', native: 'Sin escalado', dlaa: 'DLAA', q: 'Calidad', b: 'Equilibrado', p: 'Rendimiento', up: 'Ultra rendimiento' };
const foApplyTimers = new Map();
const FO_FG = { nativefg: 'Generación de fotogramas del juego', sm: 'Smooth Motion', afmf: 'AFMF', dlssg: 'DLSS Frame Generation', fsrfg: 'FSR Frame Generation', xefg: 'XeSS Frame Generation', os: 'OptiScaler' };
// (11-12-2026, el usuario: «pone dlss pero hay gente que usará amd e intel») cada cosa con su nombre en esa gráfica: DLSS, FSR o XeSS (y
// sin saberlo, «escalado»). p.up: 'dlss' -el del driver de NVIDIA-, 'os' -OptiScaler, que pone DLSS en NVIDIA RTX, XeSS en Intel y FSR en
// las demás: lib/optiscaler.js, upscalersFor-, 'game' -el del juego, p.upName- o null
const FO_UPN = { dlss: 'DLSS', fsr: 'FSR', xess: 'XeSS' };
const foOsUp = g => g && g.vendor === 'nvidia' && /^rtx/.test(g.fam || '') ? 'DLSS' : g && g.vendor === 'intel' ? 'XeSS' : 'FSR';
const foUpTxt = (p, g) => p.up === 'dlss' ? 'DLSS' : p.up === 'os' ? `OptiScaler (${foOsUp(g)})` : p.up === 'game' ? FO_UPN[p.upName] || null : null;
// (DLAA es de DLSS; con FSR o XeSS se llama «AA nativo»)
const foModeTxt = (m, up) => m === 'dlaa' && !/DLSS/.test(up || '') ? 'AA nativo' : FO_MODE[m] || m;
const foFgTxt = (fg, p) => fg === 'os' ? `OptiScaler (${p && p.osOut === 'xefg' ? FO_FG.xefg : FO_FG.fsrfg})` : FO_FG[fg] || fg;
// (11-12-2026, el usuario: «pon aun así entre paréntesis que puede ser que no se puedan conseguir los fps objetivo») junto a cada objetivo
const FO_MAYBE = '<p class="info muted"><span>(puede que no se llegue a esos FPS en todos los juegos o equipos)</span></p>';
const FO_ACTS = new Set(['foSet', 'foAck', 'foLink', 'foOsDel', 'foGame', 'foG', 'foOs', 'foDisp', 'foMore', 'foCeRtx', 'foOnHere', 'foCfgNow', 'foCfgChoose', 'foCfgReset', 'foOsRisk']);
const foRes = h => (h >= 2160 ? '4K' : h + 'p');
function foSub() { return !foInfo ? 'Los juegos a los FPS que elijas' : foInfo.on ? `${foInfo.fps} FPS · ${foRes(foInfo.res)}` : foInfo.ask ? 'Sin activar en este PC' : 'Desactivado'; }
function foLoad(force) {
  if (foBusy || (foInfo && !force)) return;
  foBusy = true;
  // (y los modos de la pantalla, si aún no estaban: para avisar si admite más hercios de los que lleva puestos)
  Promise.all([api.fpsObj('info'), dispInfo ? null : api.displayList().catch(() => null)])
    .then(([r, l]) => { foBusy = false; if (r) foInfo = r; if (Array.isArray(l) && !dispInfo) dispInfo = l; foRefresh(); foMarks(); }).catch(() => { foBusy = false; });
}
// (vuelve a pintar Ajustes › FPS objetivo si es lo que se ve, con el foco donde estaba)
function foRefresh() {
  if (tab !== 'ajustes') return;
  const tl = $('rail').querySelector('[data-k="fpsobj"] .lab span'); if (tl) tl.textContent = foSub();
  if (lastKey.ajustes !== 'fpsobj' || deskLib()) return;
  const a = document.activeElement && document.activeElement.closest && document.activeElement.closest('#hero') && document.activeElement.dataset.act;
  hero('fpsobj'); const b = a && $('hero').querySelector(`[data-act="${CSS.escape(a)}"]`); if (b) b.focus({ preventScroll: true });
}
// (10-12-2026, el usuario: «mejora los menus de lo de fps objetivo») por secciones, con lo elegido resumido arriba y textos cortos.
// (10-12-2026, el usuario: «en lugar de que haya que marcar los FPS que queremos en Ajustes, que haya que ponerlo ahí; de todos modos haz
// que sea más fácil y entendible de usar») los FPS de cada juego se eligen en su ficha (botón FPS objetivo). Aquí: encenderlo, lo de serie
// para los juegos sin uno propio (con − y +) y RTX HDR; lo demás, en «Más opciones». Lo que se lee va antes de sus botones: con el mando
// solo se baja hasta la última fila de botones, y lo que quedaba debajo de ella no se llegaba a ver
const foSec = t => `<p class="info foSec">${t}</p>`;
const foMore = { aj: false };   // («Más opciones» abierto, en Ajustes: generación y OptiScaler. En la ficha del juego ya no hay: 11-12-2026)
// (un valor con − y + a los lados -con el mando, izquierda y derecha-: act|-1 y act|1. sub: de dónde sale -automático, de este juego…-)
const foStep = (act, val, sub) => `<div class="actions foStep">${btn('', act + '|-1', 0, 'minus')}<span class="foVal"><b data-noi18n>${val}</b>${sub ? `<small>${sub}</small>` : ''}</span>${btn('', act + '|1', 0, 'plus')}</div>`;
function foPortable(f) {
  const p=f.portable;
  if (!p || (!p.on && !p.label && !foMore.aj)) return '';
  const choices=[['auto','Automático'],['on','Activado'],['off','Desactivado']];
  let h=foSec('Modo portátil') + (p.label ? '<p class="info" data-noi18n>'+esc(p.label)+'</p>' : '') +
    '<div class="actions wrap">'+choices.map(([v,title])=>btn(title,'foSet|portable|'+v,p.mode===v,p.mode===v?'check':'')).join('')+'</div>';
  if (!p.on) return h;
  if (f.panel?.percent >= 0 && f.panel.percent <= 100) h+='<p class="info">Batería al '+Number(f.panel.percent)+' %</p>';
  if (f.panel?.brightness >= 0 && f.panel.brightness <= 100)
    h+=foStep('foSet|brightness',Number(f.panel.brightness)+' %','Brillo de la pantalla integrada');
  if (f.brightnessFailed) h+='<p class="info accWarn">Windows no ha confirmado el cambio de brillo.</p>';
  h+='<p class="info muted">Al abrir cada juego se usará el perfil de alimentación actual. Los valores elegidos en la ficha del juego tienen prioridad.</p>';
  for (const a of [p.batteryProfile,p.pluggedProfile]) {
    const bat=a.id==='battery',active=bat===p.battery;
    h+='<p class="info foLab">'+(bat?'Con batería':'Enchufada')+(active?' · En uso':'')+'</p>'+
      foStep('foSet|'+a.id+'FpsStep',a.target+' FPS',a.fps?'Objetivo elegido':'Automático según la pantalla')+
      foStep('foSet|'+a.id+'ResStep',foRes(a.height),a.res?'Resolución elegida':'Resolución automática')+
      '<div class="actions wrap">'+btn('Restablecer este perfil','foSet|'+a.id+'Reset|1',0,'rotate-ccw')+'</div>';
  }
  if (f.fpsSet || f.resSet) h+='<p class="info muted">Los perfiles heredan tus valores generales hasta que los cambies.</p><div class="actions wrap">'+btn('Quitar valores generales','foSet|clearDefaults|1',0,'rotate-ccw')+'</div>';
  return h;
}
const HDR_NO = { nonv: 'Solo con gráficas NVIDIA RTX.', nortx: 'Solo con gráficas NVIDIA RTX (serie 20 o posterior).', driver: 'Actualiza el driver de NVIDIA para usarlo.', win: 'Hace falta Windows 11 (22H2 o posterior).', app: 'Hace falta la app de NVIDIA (gratis), con su overlay activado: es la que lo aplica.', screen: 'Tu pantalla no tiene HDR.', winhdr: 'Windows no ha dejado encender el HDR.', nogpu: 'No se ha podido mirar la gráfica de este PC.', nodisp: 'No se ha podido mirar la pantalla.', win11: 'Hace falta Windows 11.', ahdr: 'Windows no ha dejado encender el HDR automático.' };
// (en las apps de vídeo: con AMD o Intel no hay nada que pase a HDR el vídeo del navegador)
const APP_NO = { nonv: 'En las apps de vídeo, solo con gráficas NVIDIA RTX: con AMD o Intel no hay forma de pasar a HDR el vídeo de las apps.', driver: 'Actualiza el driver de NVIDIA (551.23 o posterior) para usarlo.' };
function foHtml() {
  const head = '<div class="kicker">Ajustes · FPS objetivo</div><h1 class="sm">FPS objetivo</h1>';
  if (!foInfo) { foLoad(); return head + '<p class="info">Mirando la gráfica…</p>'; }
  const f = foInfo, ft = f.feats || {}, g = f.gpu, hc = f.hdrCan || {};
  // (lo que hay con esta gráfica, con sus nombres: NVIDIA, DLSS; AMD, FSR; Intel, XeSS. OptiScaler, en los juegos que no traen generación)
  const gv = g && g.vendor;
  const can = [...(gv === 'nvidia' ? [ft.dlss && 'DLSS', ft.dlssg && 'DLSS Frame Generation', ft.sm && 'Smooth Motion', ft.mfg && 'Multigeneración'] : gv === 'amd' ? ['FSR', 'FSR Frame Generation', ft.afmf && 'AFMF'] : gv === 'intel' ? ['XeSS', 'XeSS Frame Generation'] : []),
    ft.os && f.os && 'OptiScaler', (ft.frl || ft.capGlobal) && 'Límite de FPS'].filter(Boolean);
  let h = head + (f.on ? `<p class="foBig" data-noi18n>${f.fps} FPS · ${foRes(f.res)}</p>` : '') +
    (foMore.aj ? `<p class="info muted">${g ? esc(g.name) : 'GPU pendiente'} · ${can.join(' · ')}</p>` + foCpuHtml(f.cpu) : '') +
    (f.ask ? '<p class="info accWarn">Activa FPS objetivo para permitir cambios en este PC.</p>' : '') +
    `<div class="actions wrap">${btn('Activado', 'foSet|on|1', f.on, f.on ? 'check' : 'gauge')}${btn('Desactivado', 'foSet|on|0', !f.on, !f.on ? 'check' : '')}</div>`;
  if (f.on) {
    // (la pantalla admite más hercios de los que lleva puestos -una tele de 120 Hz puesta a 60-: los FPS que se pueden elegir llegan
    // hasta los hercios de ahora, así que se dice dónde subirlos)
    const d = Array.isArray(dispInfo) ? dispInfo.find(x => x.cur[0] === f.screen.w && x.cur[1] === f.screen.h) || dispCur() : null;
    const maxHz = d ? Math.max(0, ...d.modes.filter(m => m[0] === d.cur[0] && m[1] === d.cur[1]).map(m => m[2])) : 0;
    h += foPortable(f);
    h += foPriority(f.priority,'foSet');
    if (!f.portable?.on) h += foSec('Objetivo predeterminado') +
      '<p class="info foLab">FPS</p>' + foStep('foSet|fpsStep', f.fps + ' FPS', f.fpsSet ? `<span>tu pantalla va a ${f.screen.hz} Hz</span>` : 'Automático: los Hz de tu pantalla') + FO_MAYBE +
      (maxHz >= f.screen.hz + 10 ? `<p class="info muted">Tu pantalla admite ${maxHz} Hz y ahora va a ${f.screen.hz}: súbela en Ajustes › Pantalla para poder elegir más FPS.</p><div class="actions wrap">${btn('Ir a Pantalla', 'foDisp', 0, 'monitor')}</div>` : '') +
      '<p class="info foLab">Resolución</p><p class="info muted">En automático, Playnido intenta conservar la resolución de tu pantalla. Puede reducirla en el juego si hace falta.</p>' + foStep('foSet|resStep', foRes(f.res), f.resSet ? '' : 'La de tu pantalla');
    h +=
      `<div class="actions wrap">${btn(foMore.aj ? 'Menos opciones' : 'Más opciones', 'foMore|aj', 0, 'sliders-horizontal')}</div>`;
    if (foMore.aj) {
      h += foSec('Generación de fotogramas') +
        '<p class="info muted">Puede subir los FPS visibles a cambio de algo de retardo. Se desactiva en el modo Respuesta y en juegos competitivos o con antitrampas detectados.</p>' +
        `<div class="actions wrap">${btn('Por encima de 60 FPS', 'foSet|fg|1', f.fg, f.fg ? 'check' : 'monitor-play')}${btn('Nunca', 'foSet|fg|0', !f.fg, !f.fg ? 'check' : '')}</div>`;
      // (11-12-2026: FPS objetivo lo pone solo en los juegos que no traen generación de fotogramas, y lo quita cuando ya no hace falta)
      if (f.osAvail) h += foSec('OptiScaler') + '<p class="info muted"><span>Da generación de fotogramas a los juegos que no la traen: con un objetivo de más de 60 FPS, Playnido lo pone solo en ellos y lo quita cuando ya no hace falta.</span> <span>Es un programa libre de otros (GPL-3.0): se descarga una vez de su GitHub. Nunca en juegos online o con antitrampas.</span></p>' +
        `<div class="actions wrap">${btn('Permitido', 'foSet|os|1', f.os, f.os ? 'check' : 'layers')}${btn('No permitido', 'foSet|os|0', !f.os, !f.os ? 'check' : '')}${btn('Código fuente', 'foLink|source', 0, 'link')}${btn('Licencia', 'foLink|license', 0, 'scale')}</div>` +
        ((f.osGames || []).length ? `<p class="info muted">Puesto en:</p><div class="actions wrap">${f.osGames.map(x => btn(`<span>Quitar de</span> <b data-noi18n>${esc(x.title)}</b>`, 'foOsDel|' + x.key, 0, 'trash-2')).join('')}</div>` : '');
    }
  }
  if (!f.on) h += `<div class="actions wrap">${btn('Más opciones','foMore|aj',foMore.aj,'sliders-horizontal')}</div>`;
  if (foMore.aj) {
  const hk = f.hdrKind, rtx = !!(g && g.vendor === 'nvidia' && /^rtx/.test(g.fam || ''));
  const hb = hk ? `<div class="actions wrap">${btn('En todos los juegos', 'foSet|hdr|1', f.hdr, f.hdr ? 'check' : 'image')}${btn('Solo los que elija', 'foSet|hdr|0', !f.hdr, !f.hdr ? 'check' : '')}</div>`
    : `<p class="info muted">${HDR_NO[f.hdrNo] || HDR_NO[hc.why] || 'No se puede usar en este PC.'}</p>`;
  // (una NVIDIA RTX a la que le falta algo para el RTX HDR -la app de NVIDIA, el driver al día-: el de Windows, y qué falta para el RTX HDR)
  const RTX_FALTA = { app: 'Con la app de NVIDIA (gratis, con su overlay activado) sería RTX HDR, que se ve mejor.', driver: 'Con el driver de NVIDIA al día sería RTX HDR, que se ve mejor.', win: 'Con Windows 11 22H2 o posterior sería RTX HDR, que se ve mejor.' };
  if (hk === 'auto' || (!hk && !rtx)) h += foSec('HDR automático de Windows') + '<p class="info muted">Pasa a HDR los juegos que no lo tienen, con el HDR automático de Windows 11: solo en juegos DirectX 11 y 12 que Windows conoce, y vale desde que abres el juego. Playnido lo enciende mientras juegas, con el HDR de Windows, y lo deja como estaba al cerrar. En los juegos con HDR propio, mejor el suyo: quítalo en su ficha.</p>' +
    (hk === 'auto' && rtx && RTX_FALTA[hc.why] ? `<p class="info muted">${RTX_FALTA[hc.why]}</p>` : '') + hb;
  else h += foSec('RTX HDR') + '<p class="info muted">Pasa a HDR los juegos que no lo tienen, con la gráfica NVIDIA. Playnido enciende el HDR de Windows mientras juegas y lo apaga al cerrar. En los juegos con HDR propio, mejor el suyo: quítalo en su ficha.</p>' + hb;
  h += foAppsHtml(f);
  }
  return h;
}
// (10-12-2026, el usuario: «el RTX HDR haz que se pueda activar también en las apps») YouTube, Netflix, Twitch…: el HDR de Windows mientras
// haya una abierta (lib/fpsobjetivo.js, appSync) y, para los vídeos que no son HDR, RTX Video HDR, que se activa en la app de NVIDIA:
// Playnido no puede (está en el registro del sistema, con administrador, y el driver solo lo lee al reiniciarse), así que mira si está
// y dice dónde. Con la imagen mejorada de la consola, la imagen de la app la pinta la consola: ahí el HDR es su RTX HDR (foCeHtml)
function foAppsHtml(f) {
  const a = f.appHdr || {}, c = a.can || {}, v = a.vid, on = !!f.hdrApps;
  let h = '<p class="info foLab">También en las apps de vídeo (YouTube, Netflix, Twitch…)</p>';
  if (!c.ok) h += `<p class="info muted">${APP_NO[c.why] || HDR_NO[c.why] || 'No se puede usar en este PC.'}</p>`;
  else {
    h += '<p class="info muted">Con una abierta, el HDR de Windows encendido; al cerrar la última, apagado. Los vídeos en HDR se ven en HDR, y los demás también si tienes RTX Video HDR.</p>';
    h += v && v.hdr ? `<p class="info accOk">${I('check')}<span>RTX Video HDR está activado en la app de NVIDIA.</span></p>`
      : v ? `<p class="info accWarn">${I('triangle-alert')}<span>RTX Video HDR está desactivado: actívalo en la app de NVIDIA (Sistema › Vídeo › Mejoras del vídeo RTX › HDR). Playnido no puede activarlo por ti.</span></p>`
        : '<p class="info muted">Para los vídeos que no son HDR, activa RTX Video HDR en la app de NVIDIA: Sistema › Vídeo › Mejoras del vídeo RTX › HDR.</p>';
  }
  if (c.ok || on) h += `<div class="actions wrap">${btn('Sí', 'foSet|hdrApps|1', on, on ? 'check' : 'image')}${btn('No', 'foSet|hdrApps|0', !on, !on ? 'check' : '')}</div>`;
  return h + (c.ok ? foCeHtml() : '');
}
// (con la imagen mejorada -Ajustes › Apps-, el RTX HDR de la consola, el mismo de Ajustes › Capturadora: api.ceRtx)
// (12-12-2026, el usuario: «si es posible añade lo de mejorar imagen a Chrome, por si quiero añadir acceso directo de una página que retransmite
// cosas en mala calidad») en la ficha de Chrome y de los accesos directos a webs: la imagen mejorada, para cada uno (main.js appVfg)
const VFG_TXT = 'Para vídeos con mala calidad: los hace más fluidos y nítidos mientras los ves. Solo cambia cómo se ve en tu pantalla: no se graba ni se envía nada.';
function vfgBtns(a) {
  if (!a.vfgOk) return '';
  return `<p class="info foLab">Mejorar imagen</p><p class="info muted">${VFG_TXT}${a.id === 'chrome' ? ' En las webs con protección de vídeo (Netflix y demás) se quita sola.' : ''}</p>` +
    `<div class="actions wrap">${btn('Activada', `appVfg|${a.id}|1`, !!a.vfg, a.vfg ? 'check' : 'monitor-play')}${btn('Desactivada', `appVfg|${a.id}|0`, !a.vfg, !a.vfg ? 'check' : '')}</div>` + capCompsHtml();
}
function foCeHtml() {
  if (!(ceInfo && ceInfo.path) || prefs.webVfg !== true) return '';
  if (!rtxInfo) { api.ceRtx().then(r => { rtxInfo = r || {}; foRefresh(); }).catch(() => {}); return ''; }
  if (!rtxInfo.nvidia || !rtxInfo.ce) return '';
  return '<p class="info foLab">En YouTube con la imagen mejorada (Ajustes › Apps)</p><p class="info muted">La imagen la pinta la consola: el HDR es su RTX HDR, el mismo que en Ajustes › Capturadora.</p>' +
    `<div class="actions wrap">${btn('Activado', 'foCeRtx|1', rtxInfo.on, rtxInfo.on ? 'check' : 'monitor-play')}${btn('Desactivado', 'foCeRtx|0', !rtxInfo.on, !rtxInfo.on ? 'check' : '')}</div>`;
}
// La marca sigue la misma herencia que el plan del juego.
function foOnFor(key) {
  if (!foInfo || !foInfo.on) return false;
  const m = (foInfo.gm || {})[key];
  return m !== 'off';
}
const FO_TICK = () => `<span class="foTick">${I('check')}</span>`;
// (el botón de la ficha del juego: con FPS objetivo encendido -o RTX HDR- y en juegos de PC instalados. Sin saber aún si lo está -recién
// abierta Playnido-, un hueco que foMarks cambia por el botón al saberlo: antes no salía hasta volver a entrar en la ficha)
function foBtn(g) {
  if (!g || !g.installed || !STORE[g.store] || g.fpsEligible === false) return '';
  if (!foInfo) { foLoad(); return `<span data-fobtn="${esc(g.key)}" hidden></span>`; }
  if (foInfo.ask) return btn('Activar FPS objetivo', 'foGame|' + g.key, 0, 'gauge');   // (12-12-2026: sin aceptar el aviso -foAsk-, el botón no salía: ahora lo dice y lleva a activarlo)
  return foInfo.on || foInfo.hdrKind ? btn('FPS objetivo' + (foOnFor(g.key) ? FO_TICK() : ''), 'foGame|' + g.key, 0, 'gauge') : '';
}
// (los botones FPS objetivo ya pintados -la ficha del juego, en la consola o en el escritorio-, al día sin volver a pintar la ficha)
function foMarks() {
  if (!foInfo) return;
  // (lib(): los juegos como los pinta la ficha, con «installed»; los de games, tal cual llegan, no lo llevan)
  document.querySelectorAll('span[data-fobtn]').forEach(s => { const g = (lib() || []).find(x => x.key === s.dataset.fobtn); s.outerHTML = g ? foBtn(g) : ''; });
  document.querySelectorAll('[data-act^="foGame|"]').forEach(b => {
    const on = foOnFor(b.dataset.act.slice(7)), t = b.querySelector('.foTick');
    if (on && !t) b.insertAdjacentHTML('beforeend', FO_TICK()); else if (!on && t) t.remove();
  });
}
const FO_SRC = { est: 'Calculado con tu gráfica y los requisitos del juego.', est0: 'Calculado con tu gráfica, sin los requisitos del juego: se afina con lo medido al jugar.', meas: 'Corregido con lo medido en tus partidas.', learn: 'Ajustado con lo medido en tus partidas.',
  // (12-12-2026: lib/fpsobjetivo.js calibOf -lo calculado con los requisitos, corregido con lo medido en tus otros juegos-)
  calib: 'Calculado con tu gráfica, los requisitos del juego y lo medido en tus otros juegos.' };
const FO_WHY = { ac: 'antitrampas', pvp: 'JcJ online', lan: 'JcJ en red local', vac: 'Valve Anti-Cheat', mmo: 'multijugador masivo', list: 'lista de Playnido' };
const FO_HINT = {
  noUp: 'Este juego no trae escalado (DLSS, FSR ni XeSS): Playnido solo le pone el límite de FPS.',
  // (11-12-2026: con generación de fotogramas -Smooth Motion- no es verdad que solo se ponga el límite)
  noUpFg: 'Este juego no trae escalado (DLSS, FSR ni XeSS): va a su resolución de siempre.',
  // (11-12-2026, el usuario: «OptiScaler para hacer FG en juegos a 60 bloqueados, ¿por qué no lo has hecho?») por qué no OptiScaler
  noUpSm: 'Este juego no trae escalado (DLSS, FSR ni XeSS): va a su resolución de siempre. OptiScaler no puede generar fotogramas en él, porque los saca de ese escalado: los genera Smooth Motion, del driver de NVIDIA.',
  smApi: 'OptiScaler solo genera fotogramas en juegos DirectX 12 y este no lo es: los genera Smooth Motion, del driver de NVIDIA.',
  smAc: 'El juego tiene antitrampas y OptiScaler podría tomarse por trampa: los fotogramas los genera Smooth Motion, del driver de NVIDIA.',
  // (12-12-2026: solo con un driver de AMD sin ADLX -viejo-, en el que Playnido no puede encender AFMF; con ADLX la pone él: 'afmf' en did)
  afmf: 'En AMD también está AFMF, la generación de fotogramas del driver: se activa en AMD Software para todos los juegos (Playnido no la cambia).',
  // (12-12-2026, el usuario, desde su PC con AMD: «sigues sin ponerles FG a todos») por qué la generación la pone AFMF y no OptiScaler
  noUpAfmf: 'Este juego no trae escalado (DLSS, FSR ni XeSS): va a su resolución de siempre. OptiScaler no puede generar fotogramas en él, porque los saca de ese escalado: los genera AFMF, del driver de AMD.',
  afmfApi: 'OptiScaler solo genera fotogramas en juegos DirectX 12 y este no lo es: los genera AFMF, del driver de AMD.',
  afmfAc: 'El juego tiene antitrampas y OptiScaler podría tomarse por trampa: los fotogramas los genera AFMF, del driver de AMD.',
  // (12-12-2026, el usuario: «Sparking Zero va a cámara lenta, evita que pase eso en ningún juego» -lib/fpsobjetivo.js floorOf, plan-)
  fgSlow: 'Sin generación de fotogramas con este objetivo: dejaría al juego a menos FPS de los suyos y podría ir a cámara lenta.',
  slowMin: 'Este juego va a cámara lenta por debajo de 60 FPS: Playnido no lo baja de ahí.',
  compLatency: 'Competitivo: modo de baja latencia del driver activado. Si el juego tiene NVIDIA Reflex, actívalo también.',
};
// (11-12-2026, el usuario: «no me ha cambiado los ajustes y no llega a los fps») lo que Playnido puso la última vez que se abrió (did,
// lib/fpsobjetivo.js) y lo que le falta al usuario por hacer en el menú del juego (todo), en lenguaje sencillo y con el nombre de su gráfica
const foB = x => `<b data-noi18n>${x}</b>`;
const foOsUpN = u => /^dlss/.test(u || '') ? 'DLSS' : /^xess/.test(u || '') ? 'XeSS' : /^fsr/.test(u || '') ? 'FSR' : '';
// (el procesador y la RAM -lib/fpsobjetivo.js cpuOf-, en Ajustes › FPS objetivo y en la ficha de cada juego)
function foCpuHtml(c) {
  if (!c || !c.name) return '';
  const th = c.cores ? `<span>${c.cores} núcleos, ${c.threads} hilos</span>` : c.threads ? `<span>${c.threads} hilos</span>` : '';
  return `<p class="info muted"><span>Tu procesador:</span> <b data-noi18n>${esc(c.name)}</b>${th ? ' · ' + th : ''}${c.ramGB ? ` · <span>${c.ramGB} GB de RAM</span>` : ''}</p>`;
}
function foDidTxt(d) {
  const drv = ' <span>(driver de NVIDIA)</span>';
  if (d.k === 'gcfg') return d.what === 'dlss' ? '<span>DLSS, elegido en los ajustes del juego</span>' : d.what === 'up' ? '<span>Escalado, elegido en los ajustes del juego</span>' : d.what === 'fs' ? '<span>Pantalla completa en los ajustes del juego (estaba en ventana)</span>'
    // (11-12-2026, el usuario: «tienes que cambiar tú los ajustes de cualquier juego») la calidad gráfica, el VSync y el límite del propio juego
    : d.what === 'q' ? (d.n > 1 ? `<span>Calidad gráfica del juego: ${d.n} niveles por debajo de la tuya, para llegar al objetivo</span>` : '<span>Calidad gráfica del juego: un nivel por debajo de la tuya, para llegar al objetivo</span>')
    : d.what === 'vsync' ? '<span>VSync desactivado en el juego</span>'
    : d.what === 'effect' ? '<span>Efectos gráficos ajustados</span>'
    : d.what === 'dynamic' ? '<span>Resolución dinámica ajustada</span>'
    : d.what === 'size' ? '<span>Resolución del juego ajustada</span>'
    : d.what === 'upMode' ? '<span>Modo de escalado ajustado</span>'
    : d.what === 'lim' ? (d.n ? `<span>Límite de FPS del propio juego en</span> ${foB(d.n + ' FPS')}` : '<span>Límite de FPS del propio juego quitado: el límite lo pone Playnido</span>')
    // (12-12-2026: sin DLSS, FSR ni XeSS, la escala de resolución del juego -Unreal Engine-)
    : d.what === 'res' && d.n ? `<span>Escala de resolución del juego al</span> ${foB(d.n + ' %')}`
    // (lo pesado primero: el trazado de rayos fuera si no llega; las texturas en Alto si no caben en la memoria de la gráfica)
    : d.what === 'rt' ? '<span>Trazado de rayos apagado en los ajustes del juego, para llegar al objetivo</span>'
    : d.what === 'tex' ? '<span>Calidad de texturas ajustada a la memoria disponible</span>'
    // (12-12-2026: la generación del propio juego, puesta o apagada por Playnido en sus ajustes -por su nombre o aprendida de su menú-)
    : d.what === 'qPlus' ? '<span>Gráficos del juego un poco más altos: la gráfica iba sobrada</span>'
    // (14-12-2026: lo que frena es el procesador: lo que más le carga, más bajo)
    : d.what === 'qCpu' ? '<span>Menos carga gráfica para el procesador</span>'
    : d.what === 'fg' ? '<span>Generación de fotogramas del juego, activada en sus ajustes</span>'
    : d.what === 'fgOff' ? '<span>Generación de fotogramas del juego desactivada</span>' : '';
  if (d.k === 'dlss') return foB('DLSS') + (FO_MODE[d.mode] ? ` <span>${FO_MODE[d.mode]}</span>` : '') + drv;
  if (d.k === 'dlssg') return foB('DLSS Frame Generation') + drv;
  if (d.k === 'sm') return foB('Smooth Motion') + drv;
  // (12-12-2026: AFMF, la generación de fotogramas del driver de AMD, encendida por Playnido)
  if (d.k === 'afmf') return foB('AFMF') + ' <span>(driver de AMD)</span>';
  if (d.k === 'dsr') return `<span>Más resolución mientras juegas:</span> ${foB(d.w + '×' + d.h)}`;
  if (d.k === 'afmfDown') return '<span>AFMF de AMD Software, apagada en esta partida</span>';
  if (d.k === 'ull') return '<span>Baja latencia</span>' + drv;
  if (d.k === 'cap') return `<span>Límite de FPS:</span> ${foB(d.n)}`;
  if (d.k === 'hdr') return d.kind === 'auto' ? '<span>HDR automático de Windows</span>' : foB('RTX HDR');
  if (d.k === 'osAdd') return '<span>OptiScaler, puesto en el juego</span>';
  // (y su límite de FPS y la baja latencia -Reflex por fakenvapi: Anti-Lag 2 en AMD, XeLL en Intel-)
  if (d.k === 'os') return foB('OptiScaler') + (foOsUpN(d.up) ? ` ${foB(foOsUpN(d.up))}` : '') + (d.mode && FO_MODE[d.mode] ? ` <span>${foModeTxt(d.mode, foOsUpN(d.up))}</span>` : '') + (d.fg ? ` + ${foB(FO_FG[d.fg] || d.fg)}` : '')
    + (d.lim ? ` · <span>límite</span> ${foB(d.lim + ' FPS')}` : '') + (d.lat ? ` · <span>baja latencia</span> ${foB(d.lat === 'al2' ? 'Anti-Lag 2' : 'XeLL')}` : '');
  return '';
}
const FO_NOFG = { dead: 'Sin generación de fotogramas: Smooth Motion no funciona en este juego.', ac: 'Sin generación de fotogramas: el juego no la trae y tiene antitrampas (OptiScaler podría tomarse por trampa).', osOff: 'Sin generación de fotogramas: el juego no la trae y OptiScaler no está permitido en Ajustes › FPS objetivo.', noUp: 'Sin generación de fotogramas: el juego no la trae ni tiene escalado del que sacarla.', osBad: 'Sin generación de fotogramas: este juego se cerraba al abrirlo con OptiScaler, así que Playnido no lo vuelve a poner.', osFail: 'Sin generación de fotogramas: OptiScaler no se ha podido poner en este juego hace poco. Se vuelve a probar en unos días.', gpu: 'Sin generación de fotogramas: con esta gráfica no hay ninguna que se pueda poner.', api: 'Sin generación de fotogramas: el juego no la trae y no es DirectX 12 (la de OptiScaler solo va en DirectX 12).', dir: 'Sin generación de fotogramas: no se encuentra la carpeta del juego.', store: 'Sin generación de fotogramas: el juego no la trae y está en una carpeta protegida de Windows (Microsoft Store), donde no se puede poner OptiScaler.' };
// (os: el estado de OptiScaler -lib/optiscaler.js, status-: si se está descargando de fondo o no se ha podido)
// (12-12-2026, el usuario: «no entiendo por qué me sigue poniendo qué ajustes tengo que elegir, el launcher tiene que cambiarlos él») lo que
// Playnido sabe poner ya no se pide; lo demás, una sola vez (lib/fpsobjetivo.js todoLearn) y, si sabe dónde guarda el juego sus ajustes
// (x.learn), diciendo que lo aprende: lo que el usuario elija en esa partida lo pone él desde entonces
const FO_LEARN = '<span>Solo esta vez: Playnido se fija en lo que eliges y desde entonces lo pone él.</span>';
function foTodoTxt(x, p, os) {
  const lrn = x.learn ? ' ' + FO_LEARN : '';
  if (x.k === 'up') {
    if (x.name && x.mode && FO_UPN[x.name]) return `<span>En las opciones de gráficos del juego, elige</span> ${foB(FO_UPN[x.name])} <span>en modo</span> <b>${foModeTxt(x.mode, FO_UPN[x.name])}</b>.${lrn}`;
    if (x.name === 'dlss') return '<span>En las opciones de gráficos del juego, elige DLSS (el modo da igual: lo pone Playnido).</span>' + lrn;
    return '<span>En las opciones de gráficos del juego, elige un escalado (DLSS, FSR o XeSS; el modo da igual): OptiScaler lo cambia por el que va mejor con tu gráfica.</span>' + lrn;
  }
  if (x.k === 'fg') return `<span>En las opciones de gráficos del juego, activa</span> ${foB(FO_FG[x.name] || x.name)}.${lrn}`;
  // (11-12-2026: la generación la pone Playnido y el juego trae la suya: encendidas las dos, chocan)
  if (x.k === 'fgOff') return '<span>Si en las opciones de gráficos del juego está activada su generación de fotogramas, apágala: la pone Playnido.</span>' + lrn;
  if (x.k === 'osAdd' && x.up) return '<span>Al abrirlo, Playnido le pone OptiScaler para cambiar el escalado del juego por el que va mejor con tu gráfica.</span>';
  if (x.k === 'osAdd') return `<span>Al abrirlo, Playnido le pone OptiScaler para la generación de fotogramas</span> (${foB(p && p.osOut === 'xefg' ? FO_FG.xefg : FO_FG.fsrfg)})`;
  if (x.k === 'osPrep') return os && os.pre && os.pre.error ? '<span>OptiScaler hace falta para la generación de fotogramas y no se ha podido descargar (¿sin conexión?): se vuelve a probar más tarde.</span>'
    : '<span>Descargando OptiScaler de fondo para darle generación de fotogramas: estará la próxima vez que abras el juego.</span>';
  if (x.k === 'noFg') return `<span>${FO_NOFG[x.why] || FO_NOFG.gpu}</span>`;
  if (x.k === 'osErr') return `<span>No se ha podido poner OptiScaler:</span> <span>${OS_ERR[x.e] || 'No se ha podido.'}</span>`;
  return '';
}
const FO_ERR = { noexe: 'No se ha encontrado el .exe del juego: ábrelo una vez y se aprenderá.', noadmin: 'El driver de NVIDIA no ha dejado guardar el perfil del juego.', drs: 'No se ha podido poner el perfil del driver.', nothing: 'Con esta gráfica no hay nada que poner en este juego.', os: 'No se ha podido preparar OptiScaler.' };
// (12-12-2026: lo que se ha hecho con la calidad -q, qTry, cpu, cpuDip- lo dice siempre foSay, arriba en la ficha)
const FO_NOTE = { qUp: 'Sobraba gráfica: la próxima vez se le devuelve un nivel de calidad gráfica al juego.', qPlus: 'La gráfica iba sobrada casi todo el rato: la próxima vez, los gráficos del juego un poco más altos.', dsrPlus: 'La gráfica iba sobrada casi todo el rato: la próxima vez, más resolución (DLDSR o VSR, si los tienes activados en el panel de tu gráfica).', cap30: 'El juego parece tener su propio tope de 30 FPS.', cap60: 'El juego parece tener su propio tope de 60 FPS.', max: 'Ya va con lo más rápido que se puede poner.',
  over: 'En la última partida el juego pasaba del objetivo: el límite se ha corregido para que no lo pase.',
  // (12-12-2026: lib/fpsobjetivo.js learn -MIN_SAMPLES-: aún sin nada medido en este juego)
  short: 'La última partida fue demasiado corta para medirla: juega algo más de 2 minutos y se ajustará con lo medido.' };
const OS_NO = { ac: 'Este juego tiene antitrampas: OptiScaler podría tomarse por trampa (riesgo de baneo). No se ofrece.', comp: 'Juego competitivo u online: OptiScaler no se ofrece.', noup: 'Este juego no trae DLSS, FSR ni XeSS: OptiScaler no tiene de dónde sacar la imagen.', nodir: 'No se encuentra la carpeta del juego.', api: 'Este juego no es DirectX 12: OptiScaler no puede generarle fotogramas. No se ofrece.', store: 'Este juego está en una carpeta protegida de Windows (Microsoft Store): OptiScaler no se puede copiar en ella.' };
const OS_ERR = { risk: 'Este juego no está en la lista de juegos seguros para OptiScaler.', offline: 'Sin conexión: la primera vez hace falta internet para descargarlo (70 MB).', verify: 'La descarga no coincide con la oficial: no se ha usado.', download: 'No se ha podido descargar OptiScaler.', extract: 'Windows no ha podido abrir el paquete de OptiScaler. Instala 7-Zip y vuelve a probar.', perm: 'Windows no deja escribir en la carpeta del juego.', other: 'Ya hay un OptiScaler puesto a mano en este juego: quítalo con «Quitar OptiScaler» y Playnido pondrá el suyo.', noproxy: 'La carpeta del juego ya tiene demasiados mods.', noexe: 'No se ha encontrado el .exe del juego: ábrelo una vez y vuelve.', running: 'Cierra el juego primero.', busy: 'Hay archivos en uso: cierra el juego y vuelve a probar.', osoff: 'OptiScaler no está permitido en Ajustes › FPS objetivo.', already: 'OptiScaler ya está puesto en este juego.', copy: 'No se ha podido copiar OptiScaler al juego.', badpkg: 'El paquete de OptiScaler no es el esperado.' };
async function foGame(key) {
  const view = foG = { key, r: null };
  overlay(`<div data-fo class="kicker">FPS objetivo</div><h2>FPS objetivo</h2><p class="info">Mirando el juego…</p><div class="actions">${btn('Cerrar', 'close', 0, 'x')}</div>`);
  const r = await api.fpsObj('game', key).catch(() => null);
  if (foG !== view) return;
  view.r = r; foOvDraw(true);
  if (!r?.scanning) return;
  const ready = await api.fpsObj('gameReady', key).catch(() => null);
  if (foG !== view || view.r !== r || view.seq || view.prog || view.cfgBusy || !ready || ready.error) return;
  view.r = ready;
  foOvDraw(false);
}
// (vuelve a pintar la ficha FPS objetivo si sigue abierta, con el foco donde estaba o en el botón want)
// (14-12-2026, el usuario: «OptiScaler… si se activa en un juego que no está en esa lista, sale un aviso explicando el riesgo») el aviso, en la
// misma ventana de FPS objetivo; «Aceptar» se recuerda en ese juego (osAccept) y lo pone; «Cancelar» vuelve a la ficha
function foOsRiskShow(key, title) {
  if (!$('ov').classList.contains('show')) return;
  sound('error');
  $('panel').innerHTML = `<div data-fo><div class="kicker">OptiScaler</div><h2>Este juego no está en la lista de juegos seguros</h2>
    <p class="info"><b data-noi18n>${esc(title || '')}</b></p>
    <p>OptiScaler cambia archivos de la carpeta del juego. Playnido solo lo pone sin preguntar en juegos de un solo jugador sin antitrampas ni Denuvo.</p>
    <p>En otros juegos, un antitrampas puede tomarlo como una trampa y bloquear o banear tu cuenta, y el anti-tamper o la licencia del juego pueden no permitir cambiar sus archivos. Si lo pones, es bajo tu responsabilidad. Puedes quitarlo cuando quieras.</p>
    <div class="actions">${btn('Cancelar', 'foOsRisk|no|' + key, 1, 'x')}${btn('Aceptar y poner OptiScaler', 'foOsRisk|ok|' + key, 0, 'check')}</div></div>`;
  const b = $('panel').querySelector('.btn.f'); if (b) b.focus();
}
function foOvDraw(first, want) {
  if (!foG || !$('ov').classList.contains('show') || !$('panel').querySelector('[data-fo]')) return;
  const a = want || (!first && document.activeElement && document.activeElement.dataset && document.activeElement.dataset.act);
  $('panel').innerHTML = foGameHtml(foG.r);
  // (poniendo o quitando OptiScaler, su botón no está: se enseña lo que va pasando -abajo del todo- con el foco en «Cerrar»)
  const sc = $('panel').querySelector('[data-foscroll]');
  if (foG.prog && sc) sc.scrollTop = sc.scrollHeight;
  const b = (a && $('panel').querySelector(`[data-act="${CSS.escape(a)}"]`)) || (foG.prog && $('panel').querySelector('[data-act="close"]')) || $('panel').querySelector('.f');
  if (b) { b.focus({ preventScroll: true }); if (sc && sc.contains(b)) boxReveal(sc, b); }
}
// (debajo del título, todo se desplaza por dentro -con el mando, solo, hasta lo elegido-: con todo -competitivo, OptiScaler…- la ficha
// no cabía en la ventana y los últimos botones se salían por debajo. «Cerrar» va también dentro: fuera, el mando saltaba a él sin pasar
// por los botones que aún no se veían)
const FO_SCROLL = 'flex:0 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;margin:0 -22px;padding:4px 22px 10px;overscroll-behavior:contain';
// (10-12-2026, el usuario: los FPS de cada juego, aquí; «haz que sea más fácil y entendible de usar») arriba, lo que va a tener en grande y
// en una línea lo que se le pone, con lo que es cada cosa; luego usarlo o no, sus FPS y su resolución (con − y +; sin elegir, los de
// Ajustes o los de la pantalla), el HDR y, debajo, lo demás (competitivo, generación, OptiScaler, de dónde sale el cálculo). (11-12-2026,
// el usuario: «hay un botón de más opciones en fps objetivo que lo único que abre es la opción de cerrar: pon cerrar directamente y quita
// más opciones») sin «Más opciones»: todo a la vista, desplazándose con el mando, y «Cerrar» al final
const FO_WHAT = {
  up: 'Escalado: el juego se dibuja a menos resolución y la gráfica la sube a la de tu pantalla, casi sin perder nitidez.',
  dlaa: 'DLAA: a resolución completa, con el suavizado de DLSS.',
  aa: 'AA nativo: a resolución completa, con el suavizado del escalado.',
  fg: 'Generación de fotogramas: la gráfica crea imágenes extra entre las del juego (más FPS, algo más de retraso).',
  cap: 'Límite: un tope de FPS para que vaya estable, sin tirones.',
};
// (12-12-2026, el usuario: «Sigue sin cambiar los settings de los juegos») los ajustes del propio juego -lib/fpsobjetivo.js cfgView-: en qué archivo,
// qué se ha cambiado -antes → ahora, leído otra vez del archivo después de escribirlo- y, si no se ha podido, por qué y qué tocar en su menú
const FO_SET = [[/shadow/i, 'Sombras'], [/globalillum|light/i, 'Iluminación'], [/volumetric|fog|cloud/i, 'Niebla y nubes'], [/reflect|ssr/i, 'Reflejos'], [/ssao|hbao|occlusion/i, 'Oclusión ambiental'], [/effect|particle|fx/i, 'Efectos'],
  [/foliage|veget|grass/i, 'Vegetación'], [/postproc|bloom|motionblur|depthoffield|dof/i, 'Posprocesado'], [/textur/i, 'Texturas'], [/shad(e|ing)/i, 'Sombreado'], [/water/i, 'Agua'], [/viewdist|drawdist|lod|detail|object/i, 'Distancia y detalle'], [/character/i, 'Personajes'],
  [/ScreenPercentage|ResolutionQuality/i, 'Escala de resolución'], [/fps|framerate/i, 'Límite de FPS'], [/sync/i, 'VSync'], [/quality|preset/i, 'Calidad general']];
const FO_SETW = { size:'Resolución del juego', effect:'Efectos gráficos', dynamic:'Resolución dinámica', res: 'Escala de resolución', lim: 'Límite de FPS', vsync: 'VSync', fs: 'Pantalla completa', dlss: 'Escalado', up: 'Escalado', upMode: 'Modo del escalado', fg: 'Generación de fotogramas', fgOff: 'Generación de fotogramas', rt: 'Trazado de rayos', tex: 'Texturas' };
const foSetN = x => { const l = FO_SETW[x.w] || (FO_SET.find(([rx]) => rx.test(x.k)) || [])[1]; return l ? `<span>${l}</span>` : foB(esc(x.k)); };
// (la escala, en %: unos juegos la guardan como 58 y otros como 0.58)
const foSetV = (v, w) => v == null ? '–' : w === 'res' && /^\d+(\.\d+)?$/.test(v) && +v > 0 ? Math.round(+v <= 2 ? v * 100 : +v) + ' %' : esc(String(v).replace(/^(-?\d+)\.0+$/, '$1'));
// (de antes → a ahora. Un límite de 0 es «sin límite»; sin valor de antes -no estaba en su archivo-, solo el de ahora)
const foSetCh = x => (x.w === 'lim' && x.p != null && +x.p === 0 ? '<span>sin límite</span> ' : '') + `<b data-noi18n style="white-space:nowrap">${x.p == null ? '' : x.w === 'lim' && +x.p === 0 ? '→ ' : foSetV(x.p, x.w) + ' → '}${foSetV(x.n, x.w)}</b>`;
const FO_CFG = { nuevo: 'El juego todavía no ha guardado sus ajustes en este PC: ábrelo una vez y Playnido los cambia al cerrarlo.', no: 'Playnido no ha encontrado dónde guarda este juego sus ajustes.', mirar: 'Playnido busca sus ajustes al abrirlo.',
  ro: 'Se sabe dónde guarda sus ajustes, pero no se pueden cambiar desde fuera.', bin: 'Este juego guarda sus ajustes en un archivo binario o cifrado: no se pueden cambiar desde fuera.', sin: 'Se han encontrado sus ajustes, pero no tienen nada que Playnido sepa cambiar con seguridad.', nada: 'No se han aplicado más cambios a los ajustes del juego.',
  comp: 'En los juegos competitivos o con antitrampas, Playnido no cambia la calidad.', busy: 'El juego estaba abierto: sus ajustes se cambian al cerrarlo.', deaf: 'Este juego no hace caso de lo que se cambia en su archivo: solo se puede cambiar en su menú.' };
const FO_CFGE = { changed:'El archivo ha cambiado mientras se preparaban los ajustes. Se ha conservado la versión más reciente.', perm: 'Windows no deja escribir en sus ajustes: la carpeta está protegida o la bloquea el antivirus.', verify: 'Se han escrito sus ajustes, pero al leerlos otra vez no estaban: otro programa los devuelve.' };
// (12-12-2026, el usuario: «en el otro PC siguen sin cambiarse los ajustes») el botón «Cambiar ajustes ahora» y lo que ha pasado -cfgNow, lib/fpsobjetivo.js-
const FO_NOW = { done: 'Ajustes cambiados y comprobados.', ok: 'Ya estaban cambiados: no hacía falta nada más.', nada: 'No se han aplicado más cambios a los ajustes del juego.', busy: 'El juego está abierto: ciérralo y vuelve a probar.',
  off: 'FPS objetivo está apagado en este juego: actívalo primero.', dir: 'No se encuentra la carpeta del juego en este PC.' };
function foNowHtml(r) {
  const c = r.cfg, n = r.now, b = foG && foG.cfgBusy;
  let h = '';
  if (b) h += '<p class="info">Buscando y cambiando sus ajustes…</p>';
  else if (n && !(c && !c.rows.some(x => x.s === 'ok') && (c.e === n.k || c.st === n.k) && n.k !== 'busy' && n.k !== 'nada')) { const t = FO_NOW[n.k] || FO_CFGE[n.k] || FO_CFG[n.k] || 'No se han podido cambiar sus ajustes.', ok = n.k === 'done' || n.k === 'ok' || n.k === 'nada'; h += `<p class="info ${ok ? 'accOk' : 'accWarn'}">${I(ok ? 'circle-check' : 'info')}<span>${t}</span></p>`; }
  if (c && c.st !== 'comp' && !r.running && (foG?.more || ['no','deaf','sin','err','ro','nuevo'].includes(c.st))) {
    h += `<div class="actions wrap">${btn('Elegir archivo y aplicar ajustes', 'foCfgChoose|' + r.key, 0, 'folder')}${r.selectedCfg ? btn('Volver a detección automática','foCfgReset|' + r.key,0,'rotate-ccw') : ''}</div>`;
  }
  if (c && c.st !== 'comp' && !r.running) h += `<div class="actions wrap" style="margin-bottom:12px">${btn('Aplicar ahora','foCfgNow|' + r.key,0,'sliders-horizontal')}</div>`;
  return h;
}
function foCfgHtml(r) {
  const c = r.cfg; if (!c) return r.key ? foNowHtml(r) : '';
  const up = f => f.slice(0, f.lastIndexOf('\\') + 1), f2 = c.file2 && c.file && up(c.file2) === up(c.file) ? c.file2.slice(up(c.file2).length) : c.file2;
  const ok = c.rows.filter(x => x.s === 'ok'), seen = new Set(), ask = c.ask.filter(x => { const n = foSetN(x); return !seen.has(n) && seen.add(n); });
  let h = foSec('Ajustes del juego');
  if (ok.length) h += `<p class="info accOk">${I('circle-check')}<span><span>Cambiado por Playnido y comprobado en su archivo:</span> ${ok.map(x => `${foSetN(x)} ${foSetCh(x)}${x.w === 'lim' && r.plan.fg ? ' <span>(antes de la generación de fotogramas)</span>' : ''}`).join(' · ')}</span></p>`;
  else if (!ask.length || c.st !== 'ok') { const t = c.st === 'err' ? FO_CFGE[c.e] || 'No se han podido cambiar sus ajustes.' : c.st === 'nada' || (foG?.more && r.say && r.say.k === c.st) ? '' : FO_CFG[c.st]; if (t) h += `<p class="info${c.st === 'nada' || c.st === 'mirar' || c.st === 'nuevo' || c.st === 'comp' ? ' muted' : ' accWarn'}">${c.st === 'nada' || c.st === 'mirar' || c.st === 'nuevo' || c.st === 'comp' ? t : I('info') + `<span>${t}</span>`}</p>`; }
  if (c.rows.some(x => x.s === 'gone')) h += '<p class="info accWarn">No se ha podido volver a leer el archivo de ajustes.</p>';
  if (ask.length) h += `<p class="info accWarn">${I('info')}<span>Hay ajustes que ya no coinciden con lo guardado. ${ask.map(x => foSetN(x)).join(' · ')}</span></p>`;
  if (foG?.more && c.need && !r.plan.cpuLim && ['no', 'ro', 'bin', 'sin', 'comp', 'deaf', 'err'].includes(c.st)) h += '<p class="info">Para llegar al objetivo, baja en su menú las sombras, los reflejos, los efectos y la vegetación a Medio.</p>';
  if (c.out) h += '<p class="info muted">La última vez se abrió fuera de Playnido: así solo valen sus ajustes. Lo del driver y la generación de fotogramas se ponen al abrirlo desde aquí.</p>';
  if (foG?.more && c.file) h += `<p class="info muted" data-noi18n style="overflow-wrap:anywhere">${esc(c.file)}${f2 ? ' · ' + esc(f2) : ''}</p>`;
  return h + foNowHtml(r);
}
// (12-12-2026, el usuario: «sigues sin cambiar los settings del juego en mi otro PC, y eso que pone que tengo 80 FPS») siempre, arriba de la ficha, en una
// línea: qué ha cambiado Playnido en los ajustes del juego o por qué no (lib/fpsobjetivo.js, sayOf)
function foSay(r) {
  const x = r.say; if (!x) return '';
  const M = {
    low: ['accOk', x.fps > 0 ? (x.ok ? `Playnido ha bajado los ajustes del juego y ahora va a ${x.fps} FPS de ${x.T}.` : `Medidos ${x.fps} FPS de ${x.T}: Playnido ya ha bajado los ajustes del juego para la próxima partida.`) : 'Playnido ha bajado los ajustes del juego para llegar a tu objetivo.'],
    try: ['accOk', `Medidos ${x.fps} FPS de ${x.T}: Playnido ha bajado un poco los ajustes del juego para ver si suben. Si no suben, los deja como estaban.`],
    next: ['accWarn', x.fps > 0 ? `Medidos ${x.fps} FPS de ${x.T}: no llega. Playnido baja los ajustes del juego antes de la próxima partida.` : 'Según el cálculo no llega: Playnido baja los ajustes del juego antes de la próxima partida.'],
    end: ['accWarn', 'No llega a tu objetivo: Playnido baja los ajustes del juego cuando lo cierres.'],
    cpu: ['', 'Se ha probado a bajar los ajustes y los FPS no suben: lo frena el procesador o el propio juego. Se han dejado como estaban.'],
    min: ['accWarn', `Medidos ${x.fps} FPS de ${x.T}: no llega, pero los ajustes del juego que Playnido sabe cambiar ya están al mínimo.`],
    ok: ['accOk', `Medidos ${x.fps} FPS de ${x.T}: con tus ajustes ya va bien, no hace falta bajar nada.`],
    new: ['', 'Aún no se ha medido este juego: juega unos minutos y, si no llega, Playnido baja sus ajustes.'],
    noMeas: ['accWarn', 'En este PC no se pueden medir los FPS de este juego: Playnido usa solo el cálculo.'],
    cap: ['', 'El juego tiene su propio tope de FPS: bajar los ajustes no lo sube.'],
    err: ['accWarn', 'Playnido no ha podido cambiar los ajustes del juego.'],
  };
  const m = M[x.k] || (FO_CFG[x.k] ? ['accWarn', FO_CFG[x.k]] : null); if (!m) return '';
  return `<p class="info ${m[0]}" data-fosay="${x.k}">${I(m[0] === 'accOk' ? 'circle-check' : 'info')}<span>${m[1]}</span></p>`;
}
function foForecast(f) {
  if (!f || !Number.isFinite(f.low) || !Number.isFinite(f.high)) return '';
  const range = f.low === f.high ? f.low : f.low + '–' + f.high;
  return range + (f.observed ? ' FPS medidos' : ' FPS estimados') + (f.generated ? ' · ' + Number(f.base) + ' FPS de base con generación ×' + Number(f.mult) : '');
}
function foPriority(priority='balanced',scope,running) {
  return '<p class="info foLab">'+(scope==='foG'?'Prioridad para este juego':'Prioridad predeterminada')+'</p><div class="actions wrap foPriority">' +
    [['balanced','Equilibrio'],['stable','Estabilidad'],['response','Respuesta']].map(([value,name]) =>
      btn(name,scope+'|priority|'+value,priority===value,priority===value?'check':'')).join('') +
    '</div><p class="info muted">' + (priority==='stable' ? 'Reserva más margen para las escenas exigentes.' :
      priority==='response' ? 'Sin generación de fotogramas para reducir el retardo.' :
      'Busca la mayor calidad que mantenga los FPS objetivo.') + (running ? ' Se aplicará al volver a abrir el juego.' : '') + '</p>';
}
function foGameHtml(r) {
  const close = btn('Cerrar', 'close', 0, 'x');
  if (!r || r.error) return `<div data-fo class="kicker">FPS objetivo</div><h2>FPS objetivo</h2><p class="info">No se ha podido mirar este juego.</p><div class="actions">${close}</div>`;
  const p = r.plan, pk = p.pick, off = r.mode === 'off', on = r.on && !off;
  let h = '';
  // (12-12-2026, sin aceptar el aviso -foAsk- no se toca ningún juego: se dice claro y se activa aquí)
  if (r.ask) h += `<p class="info accWarn">${I('triangle-alert')}<span>Playnido no está cambiando nada en tus juegos: falta que lo aceptes en este PC.</span></p><p class="info">Al activarlo cambia los ajustes gráficos de tus juegos y los de la tarjeta gráfica para llegar a tu objetivo, y añade OptiScaler donde se puede. Guarda cómo estaba todo. No toca los competitivos ni los que tienen antitrampas que reconoce.</p>` +
    `<div class="actions wrap">${btn('Activar FPS objetivo', 'foOnHere', 1, 'gauge')}</div>` + foOsHtml(r);
  else if (!r.on) h += '<p class="info">FPS objetivo está desactivado: los juegos van como siempre. Al activarlo vale para todos los juegos de PC, y en cada uno se puede quitar.</p>' +
    `<div class="actions wrap">${btn('Activar FPS objetivo', 'foOnHere', 0, 'gauge')}</div>` + foOsHtml(r);   // (puesto de antes: para poder quitarlo)
  else {
    // (11-12-2026: si el cálculo dice que no llega -un juego con tope de 60, una gráfica justa-, lo que se espera, en vez del aviso general)
    h += on ? `<div class="foGoals">
        ${foStep('foG|fpsStep',p.T+' FPS',r.fpsSet?'Objetivo del juego':r.portable?.on?(r.portable.battery?'Con batería':'Con corriente'):r.fpsAll?'Objetivo general':'Pantalla · '+Number(r.screen?.hz || p.T)+' Hz')}
        ${foStep('foG|resStep',foRes(p.requestedH || p.H), r.resSet?'Resolución del juego':r.resAll?'Resolución general':'Resolución automática')}
      </div>` : '<p class="foBig">Desactivado para este juego</p>';
    if (on) {
      // (con el nombre de su gráfica: DLSS, FSR o XeSS; el del juego, el que hay que elegir en su menú)
      if (p.requestedH && p.requestedH !== p.H) h+='<p class="info">Resolución prevista · '+foRes(p.H)+'</p>';
      const upT = !p.pendingUp && foUpTxt(p, p.gpu);
      const parts = [p.up === 'dyn' ? `<span>Resolución dinámica a</span> ${foB(p.dynamicTarget + ' FPS')} ` : p.up === 'res' ? `<span>Escala de resolución del juego:</span> ${foB((p.resPct || 100) + ' %')}` : upT ? `${foB(upT)} <span>${foModeTxt(pk.mode, upT)}</span>` : p.up && !p.pendingUp ? '<span>El escalado que elijas en el juego</span>' : `<span>${FO_MODE.native}</span>`];
      if (pk.fg) parts.push(`${foB(foFgTxt(pk.fg, p))} x${pk.mult}`);
      if (p.qDrop) parts.push('Detalle gráfico −' + p.qDrop);
      else if (p.qUp) parts.push('Detalle gráfico +' + p.qUp);
      if (p.cpuDrop) parts.push('Carga de CPU −' + p.cpuDrop);
      h += `<p class="info foConfig">${parts.join(' · ')}</p>`;
      const f = p.forecast;
      if (f) {
        const origin = f.observed ? 'Tramo central del 80 % de las muestras' : r.scanning ? 'Buscando los ajustes del juego…' : f.projected ? 'Proyección desde otros ajustes' : f.measured ? 'Según tus partidas' : r.req ? 'Según tu equipo y los requisitos' : 'Estimación inicial para tu equipo';
        h += `<p class="info">${foB(foForecast(f))} <span class="muted">· ${origin}</span></p>`;
        if (f.short) h += `<p class="info accWarn">${I('info')}<span>${p.lock || f.gameMax ? 'El juego limita los FPS.' : p.cpuLim || (p.cpuEstimate && f.base >= p.cpuEstimate - 1) ? 'El procesador puede limitar los FPS.' : 'Con los ajustes disponibles quizá no llegue al objetivo.'}</span></p>`;
      }
      const requested = Number(r.fpsSet || r.fpsAll);
      if (requested > p.T && r.screen?.hz === p.T) h += `<p class="info muted">Pediste ${requested} FPS. La pantalla está a ${p.T} Hz y Playnido ha limitado el objetivo a esa frecuencia.</p>`;
      if (r.noMeasure) h += `<p class="info accWarn">${I('info')}<span>${r.noMeasure === 'permission' ? 'Windows no ha permitido medir los FPS. En el menú rápido, abre Rendimiento y elige «Permitir contar FPS».' : 'La última partida no aportó suficientes muestras de FPS para ajustar el cálculo.'}</span></p>`;
      if (r.last?.userCap > 0 && r.last.userCap < p.T) h += `<p class="info accWarn">El perfil de la gráfica tenía un límite manual de ${Number(r.last.userCap)} FPS.</p>`;
      else if (r.last?.limitMissing && r.last.sig === p.sig) h += '<p class="info accWarn">En el último arranque no se pudo confirmar el límite de FPS.</p>';
      if (p.sizePending) h += '<p class="info muted">No se ha podido confirmar la resolución elegida. El cálculo usa la última resolución disponible.</p>';
      if (p.pendingUp) h += '<p class="info muted">Escalado pendiente de activar en el juego. La estimación lo excluye.</p>';
      const last = r.recent || r.meas;
      if (last) {
        const height = +String(last.sig || '').split('|')[1];
        if (last.threshold && last.low > 0) {
          const pct = Math.max(0, Math.min(100, Math.round(100 * last.reached)));
          h += `<div class="foReport">
            <div><small>Última partida · ${foRes(height)}</small><b>${Number(last.out)} FPS</b><span>Mediana</span></div>
            <div><small>${Number(last.n)} muestras</small><b>${Number(last.low)} FPS</b><span title="El 90 % de las muestras alcanzó o superó esta cifra">Percentil 10</span></div>
            <div><small>Desde ${Math.ceil(last.threshold)} FPS</small><b>${pct} %</b><meter min="0" max="100" value="${pct}"></meter></div>
          </div>`;
          if (last.rough) h += '<p class="info muted">' + (last.gpuLow >= 88 ? 'Caídas con la GPU al límite. El plan da más margen a las escenas exigentes.' : last.gpuLow >= 5 ? 'Hubo caídas con margen en la GPU. Bajar la resolución puede ayudar poco.' : 'Hubo caídas de FPS. Faltan lecturas de la GPU para identificar la causa.') + '</p>';
        } else h += `<p class="info">Última medición · ${Number(last.out)} FPS${height > 0 ? ' a ' + foRes(height) : ''}${last.gpu >= 0 ? ' · GPU ' + Number(last.gpu) + ' %' : ''}</p>`;
      }
      h += foPriority(p.priority,'foG',r.running);
      if (r.suggestion?.fps) {
        const advice=r.suggestion;
        h += `<div class="foSuggest"><span>${advice.reason==='cap'?'Límite detectado en el juego o el controlador':'Objetivo más estable según la última medición'}</span>${btn('Usar '+Number(advice.fps)+' FPS','foG|fps|'+Number(advice.fps),0,'gauge')}</div>`;
      }
      if (p.pendingFg) h += `<p class="info muted">${foB(FO_FG[p.pendingFg])} detectada. El cálculo de FPS la excluye hasta comprobar su activación.</p>`;
      if (foG?.more) {
      if (r.say?.k !== 'noMeas') h += foSay(r);
      // (lo que es cada cosa, en una línea: sin palabras raras sin explicar)
      // (la generación del driver -Smooth Motion; AFMF en AMD, 12-12-2026-: el límite va a los FPS del juego y el driver los dobla)
      // (12-12-2026: con Smooth Motion el límite va a lo que sale por pantalla -medido-; los del juego, la mitad: smN)
      const sm = (pk.fg === 'sm' || pk.fg === 'afmf') && p.cap, smN = sm ? (p.cap < p.T && !p.lock ? p.cap : Math.round(Math.min(p.T, p.lock ? p.lock * 2 : p.T) / 2)) : 0;
      const what = [p.up === 'dyn' ? '' : p.up && pk.mode === 'dlaa' ? (upT && /DLSS/.test(upT) ? FO_WHAT.dlaa : FO_WHAT.aa) : p.up && pk.mode !== 'native' ? FO_WHAT.up : '', pk.fg && !sm ? FO_WHAT.fg : '', p.cap && !sm ? FO_WHAT.cap : ''].filter(Boolean);
      if (what.length) h += `<p class="info muted">${what.map(x => `<span>${x}</span>`).join(' ')}</p>`;
      if (sm) h += pk.fg === 'afmf' ? `<p class="info muted">Con AFMF, el juego va a ${smN} FPS y el driver crea una imagen entre cada dos: ${smN * 2} FPS en pantalla.</p>`
        : `<p class="info muted">Con Smooth Motion, el juego va a ${smN} FPS y el driver crea una imagen entre cada dos: ${smN * 2} FPS en pantalla.</p>`;
      // (11-12-2026, juegos con los FPS atados al motor, como Dark Souls III -lib/fpsobjetivo.js, lockOf-: de dónde sale lo que se ve)
      if (p.lock && p.T > p.lock) h += `<p class="info muted">${pk.fg && !sm ? `Este juego no pasa de ${p.lock} FPS (es su propio tope): con generación de fotogramas llega a ${Math.min(p.T, p.lock * pk.mult)} en pantalla.` : `Este juego no pasa de ${p.lock} FPS (es su propio tope).`}</p>`;
      if (r.note && FO_NOTE[r.note] && !(p.lock && /^cap/.test(r.note))) h += `<p class="info muted">${FO_NOTE[r.note]}</p>`;
      // (lo medido del procesador en este juego -lib/fpsobjetivo.js cpuLim-: de ahí no pasa, se baje lo que se baje)
      if (p.cpuLim && p.cpuLim < p.T && !(r.say && r.say.k === 'cpu')) h += `<p class="info muted">Con tu procesador, este juego no pasa de unos ${p.cpuLim} FPS: bajar la calidad no ayuda; la generación de fotogramas, sí.</p>`;
      if (p.comp.v) h += `<p class="info">${I('shield-alert')} <span>Juego competitivo u online: sin generación de fotogramas ni OptiScaler.</span> ${p.comp.why.length ? `<span class="muted">(${p.comp.why.map(w => `<span>${FO_WHY[w] || w}</span>`).join(', ')})</span>` : '<span class="muted">(lo has marcado tú)</span>'}</p>`;
      // lo que Playnido puso la última vez que se abrió y lo que le falta al usuario (lo del plan de ahora; de la última vez, si era el mismo
      // plan, lo que no se pudo poner: los ajustes del juego, OptiScaler)
      const lt = r.last && r.last.did && !(r.last.plan && r.last.plan.bare) ? r.last : null;
      const did = ((lt && lt.did) || []).map(foDidTxt).filter(Boolean);
      if (did.length) h += `<p class="info accOk">${I('circle-check')}<span><span>${r.running && r.applied ? 'Puesto en esta partida:' : 'Puesto la última vez:'}</span> ${did.join(' · ')}</span></p>`;
      const todo = [...(p.todo || [])];
      // (12-12-2026: lo pedido en el menú del juego ya no se repite de la última vez -se pide una sola vez: lib/fpsobjetivo.js todoLearn-)
      if (lt && lt.sig === p.sig) for (const x of lt.todo || []) if (x.k === 'osErr' && !todo.some(y => y.k === x.k)) todo.push(x);
      h += todo.map(x => foTodoTxt(x, p, r.os)).filter(Boolean).map(x => `<p class="info accWarn">${I('info')}<span>${x}</span></p>`).join('');
      // (11-12-2026, «el kcd2 se abre en ventana (con bordes)»: la última vez su ventana no ocupaba toda la pantalla -lib/fpsobjetivo.js, winCheck-)
      if (r.winSmall) h += `<p class="info accWarn">${I('info')}<span>La última vez el juego no ocupaba toda la pantalla: si se abre en ventana, elige «Pantalla completa» en sus opciones de pantalla.</span></p>`;
      h += (p.hints || []).map(x => x === 'noUp' && pk.fg ? (pk.fg === 'sm' ? 'noUpSm' : pk.fg === 'afmf' ? 'noUpAfmf' : 'noUpFg') : x).filter(x => FO_HINT[x]).map(x => `<p class="info muted">${FO_HINT[x]}</p>`).join('');
      if (r.last && r.last.err && FO_ERR[r.last.err]) h += `<p class="info accWarn">${I('triangle-alert')}<span>${FO_ERR[r.last.err]}</span></p>`;
      if (r.applied && r.running) h += '<p class="info muted">Está abierto: lo puesto vale para esta partida y se quita al cerrarlo.</p>';
      }
      h += foCfgHtml(r);
    }
    h += `<div class="actions wrap">${btn(off ? 'Activar en este juego' : 'Desactivar en este juego', 'foG|mode|' + (off ? 'auto' : 'off'), off ? 1 : 0, 'power')}</div>`;
    if (foG?.more || foG?.prog || !on) h += foOsHtml(r);
    if (on) {
      // (cambiado con el juego abierto: en NVIDIA, el perfil del driver ya se leyó al abrirlo)
      if (r.running && r.appliedT && r.appliedT !== p.T) h += `<p class="info muted">${r.nv ? `Ahora va a ${r.appliedT} FPS: el driver de NVIDIA solo lo lee al abrir el juego, así que el nuevo objetivo vale desde la próxima vez.` : 'El nuevo objetivo ya vale.'}</p>`;
      if (r.fpsSet || r.resSet || r.prioritySet) h += `<div class="actions wrap">${btn('Como en Ajustes', 'foG|tgtDef|1', 0, 'rotate-ccw')}</div>`;
    }
  }
  h += `<div class="actions wrap">${btn(foG?.more ? 'Menos opciones' : 'Más opciones','foMore|game',0,'sliders-horizontal')}</div>`;
  if (foG?.more) {
  h += foHdrHtml(r);
  if (on) {
    if (!p.comp.v) h += foSec('Generación de fotogramas') + '<p class="info muted">Imágenes que crea la gráfica entre las del juego: más FPS, algo más de retraso. Con un objetivo de más de 60 FPS, siempre; nunca en juegos competitivos u online.</p>' +
      `<div class="actions wrap">${btn('Automática sobre 60 FPS', 'foG|fg|auto', r.fgSet !== 'no', r.fgSet !== 'no' ? 'check' : 'monitor-play')}${btn('Generación: nunca', 'foG|fg|no', r.fgSet === 'no', r.fgSet === 'no' ? 'check' : '')}</div>`;
    h += foSec('Competitivo u online') + `<p class="info muted"><span>En ellos, nunca generación de fotogramas ni OptiScaler: solo el escalado, el límite y menos retraso.</span> <span>${FO_SRC[p.src] || ''}</span></p>` +
      (r.req && r.req.gpu ? `<p class="info muted"><span>Gráfica de referencia</span> <b data-noi18n>${esc(r.req.gpu)}</b></p>` : '') + foCpuHtml(r.cpu) +
      `<div class="actions wrap">${btn('Competitivo: automático', 'foG|comp|auto', p.comp.over === 'auto', p.comp.over === 'auto' ? 'check' : '')}${btn('Es competitivo', 'foG|comp|yes', p.comp.over === 'yes', p.comp.over === 'yes' ? 'check' : 'shield-alert')}${btn('No es competitivo', 'foG|comp|no', p.comp.over === 'no', p.comp.over === 'no' ? 'check' : '')}</div>`;
  }
  }
  h += `<div class="actions wrap" style="margin-top:2.4vh">${close}</div>`;
  return `<div data-fo class="kicker">FPS objetivo</div><h2 data-noi18n>${esc(r.title)}</h2><div data-foscroll style="${FO_SCROLL}">${h}</div>`;
}
// RTX HDR en este juego: como en Ajustes, sí o no (el usuario: «da opcion de activar rtx hdr en los juegos»). Sin NVIDIA RTX, el HDR
// automático de Windows (lib/fpsobjetivo.js, ahdrOn)
function foHdrHtml(r) {
  const k = r.hdrKind;
  if (!k && !r.hdrApplied) return '';
  const v = r.hdrSet || 'auto', auto = k === 'auto';
  let h = foSec(auto ? 'HDR automático de Windows' : 'RTX HDR') + `<p class="info muted"><span>${r.hdrOn ? (auto ? 'Encendido en este juego: Windows lo pone al abrirlo, si es DirectX 11 o 12 y lo conoce.' : 'Encendido en este juego: lo pone el driver de NVIDIA al abrirlo.') : 'Apagado en este juego.'}</span> <span>Si el juego tiene HDR propio, mejor el suyo.</span></p>`;
  h += `<div class="actions wrap">${btn(r.hdrAll ? 'Como en Ajustes (sí)' : 'Como en Ajustes (no)', 'foG|hdr|auto', v === 'auto', v === 'auto' ? 'check' : '')}${btn('Sí', 'foG|hdr|yes', v === 'yes', v === 'yes' ? 'check' : 'image')}${btn('No', 'foG|hdr|no', v === 'no', v === 'no' ? 'check' : '')}</div>`;
  const e = r.last && r.last.hdrErr;
  if (e && HDR_NO[e]) h += `<p class="info accWarn">${I('triangle-alert')}<span>${HDR_NO[e]}</span></p>`;
  if (r.running && r.hdrOn !== !!r.hdrApplied) h += '<p class="info muted">Se aplica la próxima vez que abras el juego.</p>';
  return h;
}
// OptiScaler en este juego: ponerlo, quitarlo, o por qué no se ofrece
function foOsHtml(r) {
  const o = r.os; if (!o || !o.enabled) return '';
  if (!o.installed && !r.osForeign && !r.osMan && (!r.osOn || r.mode === 'off')) return '';   // (sin permiso en Ajustes, o sin FPS objetivo en este juego, ni se ofrece)
  let h = foSec('OptiScaler');
  if (foG && foG.prog) {
    const s = foG.prog;
    return h + `<p class="info">${s.stage === 'download' ? (s.pct != null ? `Descargando OptiScaler… ${s.pct} %` : 'Descargando OptiScaler…') : s.stage === 'extract' ? 'Abriendo el paquete…' : s.stage === 'copy' ? 'Copiando al juego…' : s.stage === 'remove' ? 'Quitando…' : 'Un momento…'}</p>`;
  }
  // (11-12-2026: auto -puesto por FPS objetivo en un juego sin generación de fotogramas-; p.osAdd / p.osNeed: lo pondrá al abrirlo, o se
  // está descargando de fondo para ponerlo)
  const p = r.plan || {};
  // (12-12-2026, el usuario: «añade botón de quitar OptiScaler para borrarlo de los archivos») uno puesto a mano o con un mod: se puede quitar
  // de aquí (con él puesto, Playnido no pone el suyo)
  // (12-12-2026, «no aparece en los juegos que ya había instalado OptiScaler»: también el de Playnido que se quedó a medio quitar -el
  // juego estaba abierto-, osMan)
  if (!o.installed && (r.osForeign || r.osMan)) return h + (r.osForeign ? '<p class="info">Este juego tiene un OptiScaler puesto a mano (o con un mod). Quítalo y, si hace falta, FPS objetivo pondrá el suyo.</p>' : '<p class="info">OptiScaler se quedó a medio quitar de este juego (estaba abierto): quítalo aquí.</p>') +
    `<div class="actions wrap">${btn('Quitar OptiScaler', 'foOs|del|' + r.key, 0, 'trash-2')}</div>` + (foG && foG.osErr ? `<p class="info accWarn">${I('triangle-alert')}<span>${OS_ERR[foG.osErr] || 'No se ha podido.'}</span></p>` : '');
  // (12-12-2026: con antitrampas o competitivo, ningún botón para ponerlo -tampoco el de «lo quitaste»-: solo por qué. Si ya se dice arriba
  // -«Juego competitivo u online: sin generación de fotogramas ni OptiScaler»-, nada)
  const blk = ((o.eligible && o.eligible.why) || []).find(w => w === 'ac' || w === 'comp');
  if (!o.installed && blk) return p.comp && p.comp.v && r.mode !== 'off' && r.on ? '' : h + `<p class="info muted">${OS_NO[blk]}</p>`;
  // (quitado a mano el de Playnido: no lo vuelve a poner; «Poner OptiScaler» lo deshace)
  if (!o.installed && r.osNo) return h +'<p class="info muted">Lo quitaste de este juego: FPS objetivo no lo vuelve a poner.</p>' + `<div class="actions wrap">${btn('Poner OptiScaler', 'foOs|add|' + r.key, 0, 'download')}</div>`;
  // (12-12-2026, el usuario: «en Crimson Desert cuando pongo tu OptiScaler crashea al iniciar el juego») osBad: se cerraba al abrirlo con él y se ha
  // quitado solo (lib/fpsobjetivo.js, osCheck); osWarn: se sabe que falla en este juego (lib/gamecfg.js, noOs). FPS objetivo no lo pone; a mano, se puede
  if (!o.installed && r.osBad) return h + '<p class="info accWarn">' + I('triangle-alert') + '<span>Este juego se cerraba al abrirlo con OptiScaler: Playnido lo ha quitado, ha dejado los archivos del juego como estaban y no lo vuelve a poner.</span></p>' + `<div class="actions wrap">${btn('Probar OptiScaler otra vez', 'foOs|add|' + r.key, 0, 'refresh-cw')}</div>` + (foG && foG.osErr ? `<p class="info accWarn">${I('triangle-alert')}<span>${OS_ERR[foG.osErr] || OS_NO[foG.osErr] || 'No se ha podido.'}</span></p>` : '');
  if (!o.installed && r.osWarn) h += '<p class="info muted">En este juego OptiScaler puede hacer que se cierre al abrirlo, y no hace falta: trae su propia generación de fotogramas. Playnido no lo pone solo.</p>';
  if (o.installed) h += `<p class="info">${o.broken ? 'Falta OptiScaler en la carpeta del juego (lo habrá quitado una actualización): quítalo aquí y vuelve a ponerlo.' : o.auto ? (p.pick && p.pick.fg === 'os' ? `<span>OptiScaler ${o.version}, puesto por FPS objetivo para la generación de fotogramas: se quita solo cuando ya no hace falta.</span> <span>Si da problemas en este juego, elige «Generación: nunca».</span>` : `<span>OptiScaler ${o.version}, puesto por FPS objetivo para el escalado: se quita solo cuando ya no hace falta.</span>`) : `OptiScaler ${o.version} puesto en este juego.`}</p><div class="actions wrap">${btn('Quitar OptiScaler', 'foOs|del|' + r.key, 0, 'trash-2')}</div>`;
  else if (!o.eligible.ok) h += `<p class="info muted">${OS_NO[o.eligible.why[0]] || 'OptiScaler no se puede poner en este juego.'}</p>`;
  // (11-12-2026: también solo para el escalado -en DirectX 11 y Vulkan, o con un escalado del juego que no es el de tu gráfica-)
  else if (p.osAdd || p.osNeed) h += `<p class="info muted">${p.osAdd ? (p.pick && p.pick.fg === 'os' ? 'Este juego no trae generación de fotogramas: Playnido le pone OptiScaler al abrirlo y se lo quita cuando ya no hace falta.' : 'Playnido le pone OptiScaler al abrirlo para el escalado (el del juego no es el que va mejor con tu gráfica) y se lo quita cuando ya no hace falta.') : 'OptiScaler se está descargando de fondo para ponérselo la próxima vez que abras el juego.'}</p>`;
  else h += '<p class="info">OptiScaler puede darle generación de fotogramas y otro escalado. Es un programa de otros: puede fallar en algunos juegos, y se quita con un botón dejándolo todo como estaba.</p>' +
    (o.cached ? '' : '<p class="info muted">La primera vez se descarga de su GitHub (70 MB).</p>') + `<div class="actions wrap">${btn('Poner OptiScaler', 'foOs|add|' + r.key, 0, 'download')}</div>`;
  if (foG && foG.osErr) h += `<p class="info accWarn">${I('triangle-alert')}<span>${OS_ERR[foG.osErr] || OS_NO[foG.osErr] || 'No se ha podido.'}</span></p>`;
  return h;
}
async function foAct(k, v, w) {
  if (k === 'foSet') {
    if (v === 'on' && w === '1' && foInfo && foInfo.needAck) { foAsk(); return; }
    const o = {}, step = v === 'fpsStep' || v === 'resStep', was = foInfo ? foInfo.fps + '|' + foInfo.res : '';
    if (v === 'priority') o.priority=w;
    else if (v === 'portable') o.portable=w;
    else if (v === 'clearDefaults') { o.fps=0; o.res=0; }
    else if (step || /^(battery|plugged)(Fps|Res)Step$/.test(v)) o[v] = +w;   // (− y +: un paso en la lista de la pantalla; lib/fpsobjetivo.js)
    else if (v === 'fps') o.fps = foInfo && +w === foInfo.screen.hz ? 0 : +w;   // (los hercios de la pantalla: «0», que sigue a la pantalla si cambia)
    else if (v === 'res') o.res = foInfo && +w === foInfo.screen.h ? 0 : +w;
    else o[v] = w === '1';
    const r = v === 'brightness' ? await api.fpsObj('brightness',+w) : await api.fpsObj('set', o);
    if (r) foInfo = r;
    sound(step && r && r.fps + '|' + r.res === was ? 'error' : 'toggle');   // (ya en el tope)
    // (RTX HDR en las apps con RTX Video HDR apagado: dónde se activa, una vez al encenderlo; y también en Ajustes, en su sitio)
    if (v === 'hdrApps' && o.hdrApps && r && r.appHdr && r.appHdr.can && r.appHdr.can.ok && !(r.appHdr.vid && r.appHdr.vid.hdr)) toast('Activa también RTX Video HDR en la app de NVIDIA: Sistema › Vídeo › Mejoras del vídeo RTX › HDR');
    foRefresh(); foMarks(); return;
  }
  if (k === 'rawg') { await api.openSite('https://rawg.io/'); return; }   // (14-12-2026: la atribución de las notas que da RAWG, mcRawg)
  if (k === 'foLink') { const u = foInfo && foInfo.osLinks && foInfo.osLinks[v]; if (u) await api.openSite(u); return; }
  if (k === 'foAck') {
    if (v === '1') { const r = await api.fpsObj('set', { on: true }); if (r) foInfo = r; }
    sound('toggle'); closeOv(); foRefresh(); foMarks();
    if (foAskBack) { const b = foAskBack; foAskBack = null; foGame(b); }
    return;
  }
  if (k === 'foOsDel') { const r = await api.fpsObj('osRemove', v); toast(r && r.error ? OS_ERR[r.error] || 'No se ha podido' : 'OptiScaler quitado'); foLoad(true); return; }
  if (k === 'foGame') { foGame(v); return; }
  // (Ajustes › Pantalla, con el foco ya en los hercios)
  if (k === 'foDisp') { const t = $('rail').querySelector('[data-k="display"]'); if (!t) return; t.focus(); const b = $('hero').querySelector('[data-act^="dispHz|"]'); if (b) { b.focus(); heroReveal(b); } return; }
  // («Más opciones»: abrir o cerrar, con el foco en el mismo botón)
  if (k === 'foMore' && v === 'game' && foG) { foG.more = !foG.more; sound('toggle'); foOvDraw(false); return; }
  if (k === 'foMore') { foMore[v] = !foMore[v]; sound('toggle'); foRefresh(); return; }
  // (el RTX HDR de la consola, para la imagen mejorada de las apps: el mismo de Ajustes › Capturadora)
  if (k === 'foCeRtx') { const r = await api.ceRtx(v === '1').catch(() => null); if (r) rtxInfo = r; if (r && r.error) { sound('error'); toast(r.error); } else sound('toggle'); foRefresh(); return; }
  if (!foG) return;
  // (desde la ficha de un juego con FPS objetivo apagado: se enciende -para todos- y la ficha, al día)
  if (k === 'foOnHere') {
    if (foInfo && foInfo.needAck) { foAsk(foG.key); return; }
    const key = foG.key, r = await api.fpsObj('set', { on: true }); if (r) foInfo = r;
    sound('toggle'); foMarks();
    const g = await api.fpsObj('game', key).catch(() => null);
    if (foG && foG.key === key && g && !g.error) { foG.r = g; foOvDraw(true); }
    return;
  }
  if (k === 'foG') {
    const before = foG.r && foG.r.plan ? foG.r.plan.T + '|' + (foG.r.plan.requestedH || foG.r.plan.H) : '', step = v === 'fpsStep' || v === 'resStep';
    const key = foG.key, view = foG;
    clearTimeout(foApplyTimers.get(key));
    foApplyTimers.delete(key);
    const seq = view.seq = (view.seq || 0) + 1;
    const r = await api.fpsObj('gameSet', v === 'tgtDef' ? { key, fps: 0, res: 0, priority:'auto' } : { key, [v]: w });
    if (foG !== view || view.seq !== seq) return;
    if (r && !r.error) foG.r = r;
    if (r?.on && r.mode !== 'off' && !r.running && v !== 'hdr') {
      foApplyTimers.set(key, setTimeout(async () => {
        foApplyTimers.delete(key);
        const info = await api.fpsObj('prepare',key).catch(() => null);
        if (foG !== view || view.seq !== seq || !info || info.error) return;
        view.r = info;
        foOvDraw(false);
      },450));
    }
    // (el tick del botón FPS objetivo de su ficha, al día: lo elegido en este juego)
    if (v === 'mode' && r && !r.error && foInfo) { foInfo.gm = Object.assign({}, foInfo.gm, { [foG.key]: r.mode === 'off' ? 'off' : 'on' }); foMarks(); }
    sound(step && r && r.plan && r.plan.T + '|' + (r.plan.requestedH || r.plan.H) === before ? 'error' : 'toggle');
    foOvDraw(false, v === 'tgtDef' ? 'foG|fpsStep|1' : undefined); return;
  }
  if (['foCfgNow','foCfgChoose','foCfgReset'].includes(k)) {
    if (foG.cfgBusy) return;
    const key = foG.key;
    clearTimeout(foApplyTimers.get(key));
    foApplyTimers.delete(key);
    foG.seq = (foG.seq || 0) + 1;
    foG.cfgBusy = true; foOvDraw();
    const op = k === 'foCfgChoose' ? 'cfgChoose' : k === 'foCfgReset' ? 'cfgReset' : 'cfgNow';
    const r = await api.fpsObj(op, key).catch(() => null);
    if (!foG || foG.key !== key) return;
    foG.cfgBusy = false;
    if (r?.cancelled || r?.problem) { if (r.problem) toast(r.problem); foOvDraw(); return; }
    if (op === 'cfgReset' && r && !r.error) { foG.r = r; foOvDraw(); return; }
    if (r && !r.error) { foG.r = r; sound(r.now && (r.now.k === 'done' || r.now.k === 'ok' || r.now.k === 'nada') ? 'toggle' : 'error'); } else foG.r = Object.assign({}, foG.r, { now: { k: 'write' } });
    foOvDraw(); return;
  }
  if (k === 'foOsRisk') {
    if (v === 'ok') { const r = await api.fpsObj('osAccept', w).catch(() => null); if (r && r.ok) { foOvDraw(false); return act('foOs|add|' + w); } }
    foOvDraw(false, 'foOs|add|' + w);
    return;
  }
  if (k === 'foOs') {
    if (foG.prog) return;
    foG.osErr = null; foG.prog = { stage: v === 'add' ? 'download' : 'remove' }; foOvDraw();
    // (quitar: todo, el de Playnido y el puesto a mano -osWipe-; luego, la ficha otra vez)
    let r = await api.fpsObj(v === 'add' ? 'osInstall' : 'osWipe', w).catch(() => ({ error: 'copy' }));
    if (r && !r.error && v !== 'add') r = await api.fpsObj('game', w).catch(() => null);
    if (!foG) return;
    foG.prog = null;
    // (14-12-2026, el usuario) fuera de la lista segura: el aviso, con Aceptar y Cancelar (con el mando: el foco en Cancelar)
    if (r && r.error === 'risk') { foOsRiskShow(w, r.title); return; }
    if (r && r.error) foG.osErr = r.error; else if (r) { foG.r = r; toast(v === 'add' ? 'OptiScaler puesto' : 'OptiScaler quitado'); }
    // (el foco, en el botón de OptiScaler que haya quedado: «Quitar» si está puesto, «Poner» si no)
    const ok = !!r && !r.error, puesto = v === 'add' ? ok : !ok;
    foOvDraw(false, 'foOs|' + (puesto ? 'del' : 'add') + '|' + w); foLoad(true);   // (Ajustes: la lista de juegos con OptiScaler)
  }
}
// (12-12-2026) un juego que se cierra al abrirlo con OptiScaler: ya está quitado (lib/fpsobjetivo.js, osBadSet). left: no se ha podido aún
api.on('foNote', d => {
  if (d?.k === 'power') {
    if (foInfo) foLoad(true);
    const view=foG, seq=view?.seq, previous=view?.r;
    if (previous && !previous.running && $('panel')?.querySelector('[data-fo]'))
      api.fpsObj('game',view.key).then(r=>{
        if (foG===view && view.seq===seq && view.r===previous && !view.prog && !view.cfgBusy && r && !r.error) {
          view.r=r; foOvDraw(false);
        }
      }).catch(()=>{});
    return;
  }
  if (!d || d.k !== 'osCrash') return;
  if (foG && foG.key === d.key) api.fpsObj('game', d.key).then(r => { if (foG && foG.key === d.key && r && !r.error) { foG.r = r; foOvDraw(); } }).catch(() => {});
  sound('error');
  if (launchingNow === d.key) { launchDone(); starting = null; }
  if ($('ov').classList.contains('show')) { toast('El juego se cerraba con OptiScaler: quitado'); return; }
  overlay(`<div class="kicker">${I('triangle-alert')} <span data-noi18n>${esc(d.title || gameName(d.key))}</span></div><h2>El juego se cerraba con OptiScaler</h2>
    <p>${d.left ? 'Playnido lo quitará antes de abrirlo la próxima vez y no lo volverá a poner en este juego.' : 'Playnido ya lo ha quitado, ha dejado los archivos del juego como estaban y no lo volverá a poner en este juego.'}</p><p class="muted">Ábrelo otra vez: irá con lo demás de FPS objetivo.</p>
    <div class="actions pick">${btn('Entendido', 'close', 1, 'check')}</div>`);
});
// (lo que va pasando al poner OptiScaler: la descarga, abrir el paquete, copiar)
api.on('fpsObjOs', d => { if (foG && d && foG.key === d.key && foG.prog) { foG.prog = d.stage === 'done' ? foG.prog : d; foOvDraw(); } });
const ADD_GAME_TILE = () => tile('_addGame', 'focusHero', { title: 'Añadir un juego', sub: 'Uno de este PC', icon: I('plus'), grad: 'linear-gradient(135deg,#1b1f2a,#3a4256)' });
// Noticias: la pestañita elegida y lo que ya se ha leído de cada una
const newsList = {}, newsBusy = {}; let newsGen = 0;
function newsAgo(t) {
  if (!t) return '';
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  return m < 1 ? 'Ahora' : m < 60 ? `Hace ${m} min` : m < 24 * 60 ? `Hace ${Math.round(m / 60)} h` : fmtDate(t / 1000);
}
let appsList = null, msReturn = '', msBusy = false, affOn = false, appsView = 'main', scPending = null;
// Los idiomas de toda la app (Ajustes › Idioma): la interfaz, los tráilers y la consola (Consolenido). Los nombres, cada uno en el suyo
const LANGS = [['es', 'Español', 'Toda la app en español'], ['en', 'English', 'The whole app in English'], ['fr', 'Français', "Toute l'appli en français"], ['de', 'Deutsch', 'Die ganze App auf Deutsch'],
  ['it', 'Italiano', "Tutta l'app in italiano"], ['pt', 'Português', 'Todo o app em português'],
  ['zh', '中文', '整个应用使用中文'], ['ja', '日本語', 'アプリ全体を日本語で'], ['ko', '한국어', '앱 전체를 한국어로'], ['tr', 'Türkçe', 'Uygulamanın tamamı Türkçe'], ['ru', 'Русский', 'Всё приложение на русском']];
const langName = l => (LANGS.find(x => x[0] === l) || LANGS[0])[1];
// Cambiar de idioma: la tabla nueva y todo lo de pantalla otra vez (i18n.js)
async function setLang(l, trailers) {
  const r = await api.setLang(l, trailers);
  if (!r) return;
  i18n.set(r.lang, r.dict);
  prefs.uiLang = r.lang;
  newsReset();
  // (el usuario: "al cambiar a inglés que los juegos se pongan en inglés también") la tienda y las fichas, otra vez en el idioma nuevo
  shop = {}; shopErr = {}; details = {}; shopKnown = {}; shopNew();
  if (trailers !== false) trKill && trKill();
  render(); if (desk()) deskRender && deskRender();
}
const ACC_INFO = {
  steam: { n: 'Steam', group: 'PC', icon: () => B('steam'), grad: 'linear-gradient(135deg,#0b1b2e,#2a5d8f)', how: 'Entra con tu cuenta o con el QR de la app de Steam. Sin claves raras.', what: 'Toda tu biblioteca de Steam, instalada o no, con horas y logros.' },
  epic: { n: 'Epic Games', group: 'PC', icon: () => B('epic'), grad: 'linear-gradient(135deg,#111,#3a3a3a)', how: 'Sin iniciar sesión aquí: se leen del launcher de Epic de este PC (ábrelo una vez con tu cuenta).', what: 'Tus juegos de Epic, también los gratis que has ido reclamando. Las horas las cuenta Playnido al jugar.' },
  riot: { n: 'Riot Games', group: 'PC', icon: () => B('riot'), grad: 'linear-gradient(135deg,#2a0b0d,#d13639)', how: 'Inicia sesión en tu cuenta de Riot y listo.', what: 'Tu Riot ID y sus juegos (LoL, VALORANT…), listos para instalar o abrir. Riot no comparte horas ni logros.' },
  gog: { n: 'GOG', group: 'PC', icon: () => B('gog'), grad: 'linear-gradient(135deg,#2a0f3a,#8a45c7)', how: 'Inicia sesión en GOG y listo.', what: 'Toda tu biblioteca de GOG.' },
  psn: { n: 'PlayStation', group: 'Consola', icon: () => B('playstation'), grad: 'linear-gradient(135deg,#00205b,#0070d1)', how: 'Inicia sesión en PlayStation y listo.', what: 'Horas de PS4 y PS5, y tus trofeos. No es un servicio oficial: Sony podría cortarlo.' },
  xbox: { n: 'Xbox', group: 'Consola', icon: () => B('xbox')||I('gamepad-2'), grad: 'linear-gradient(135deg,#0b3d14,#2fa84f)', how: '1. Abre xbl.io e inicia sesión con tu cuenta Microsoft. 2. Crea una clave API en tu perfil. 3. Escríbela con el teclado en pantalla.', what: 'Juegos, logros y, cuando Xbox las da, horas. Va a través de OpenXBL, un servicio externo.' },
  // (los amigos de Switch: otra conexión, la de la app Nintendo Switch Online; lib/nsfriends.js)
  nsf: { n: 'Amigos de Switch', group: 'Consola', icon: () => B('switch')||I('users'), grad: 'linear-gradient(135deg,#3a0a12,#e4000f)', how: 'Entra con la cuenta Nintendo de tu consola.', what: 'Tus amigos de Nintendo Switch y Switch 2: quién está conectado y a qué juega, en la pestaña Amigos.', friends: true },
  nintendo: { n: 'Nintendo', group: 'Consola', icon: () => B('switch')||I('gamepad-2'), grad: 'linear-gradient(135deg,#4a0a0a,#e4000f)', how: 'Entra con la cuenta Nintendo de tu consola y elige «Seleccionar esta cuenta».', what: 'Las horas de cada juego de Switch y Switch 2, sacadas del historial de tu cuenta. No es un servicio oficial.' },
};

// Cuentas sin forma oficial de leer tu biblioteca: antes de conectarlas, un aviso (y con qué se conecta, para que se entienda)
const UNOFFICIAL = { psn: 'la web de PlayStation en el navegador', nintendo: 'la app oficial de Nintendo Switch Online en el móvil' };
let tab = (location.hash.slice(1) && TABS.some(t => t[0] === location.hash.slice(1))) ? location.hash.slice(1) : 'juegos';
let games = null, pt = {}, running = new Set(), stores = {}, ceInfo = null, prefs = { sound: true, music: true };
let accounts = {}, busy = {};
let resting = false, restAt = 0;   // (reposo de la pestaña Apagar)
let sec = 'populares', shop = {}, shopErr = {}, searchTerm = '', details = {};
// (12-12-2026, «mejora lo rápido que cargan las cosas en la tienda y se ven los precios») shopKnown: lo guardado de cada juego (shopLearn); shopGen cambia
// con el idioma y con la región: lo que estuviera llegando de antes no se usa
let shopKnown = {}, shopGen = 0;
const shopNew = () => { shopGen++; priceRank.clear(); sectionFocus.clear(); searchStatus=null; searchTerm=''; heroIt = null; for (const o of [loading, detLoading]) for (const k in o) delete o[k]; };
let gSearch = '';   // (el usuario: «en nuestros juegos añade un buscador como hay en la tienda») lo que se busca en Juegos
const lastKey = {};
const ovStack = [];

// ---------- utilidades ----------
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// (encodeURIComponent deja ' tal cual: con la carpeta de un usuario como «O'Brien» cortaba style='…' y la portada no salía)
const cssUrl = u => `url("${String(u).replace(/["'\\\n\r]/g, c => '%' + c.charCodeAt(0).toString(16).padStart(2, '0'))}")`;
const hue = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
const grad = s => `linear-gradient(160deg,hsl(${hue(s)} 45% 16%),hsl(${(hue(s) + 30) % 360} 60% 40%))`;
const nOn = n => n === 1 ? '1 conectado' : `${n} conectados`;
const decim = n => String(n).replace('.', /^(en|ja|ko|zh)$/.test(i18n.lang()) ? '.' : ',');   // (la coma o el punto de los decimales, según el idioma: en alemán, francés, italiano, portugués, ruso y turco también es coma)
const fmtH = m => m < 60 ? `${m} min` : `${decim((m / 60).toFixed(m < 600 ? 1 : 0))} h`;
// (12-12-2026, el usuario: «mejora fluidez») los formatos de fecha y de precio, hechos una vez: crear uno cuesta, y con cada noticia o cada
// precio se creaba otro (entrar en Noticias o en la Tienda daba un tirón)
const fmts = new Map();
const fmtOf = (K, loc, o) => { const k = K.name + loc + JSON.stringify(o); let f = fmts.get(k); if (!f) fmts.set(k, f = new K(loc, o)); return f; };
const fmtDate = s => s ? fmtOf(Intl.DateTimeFormat, i18n.loc(), { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(s * 1000)) : null;
// Precios en la moneda de tu región (Ajustes › Región), con su formato: «29,99 €», «$29.99», «¥7,980», «R$ 59,90»…
const moneyFmt = (v, dec, cur) => { const ri = regionInfo || {}, c = cur || ri.currency || 'EUR'; try { return fmtOf(Intl.NumberFormat, `${i18n.lang()}-${ri.cur || 'ES'}`, { style: 'currency', currency: c, ...(dec === 0 ? { minimumFractionDigits: 0, maximumFractionDigits: 0 } : {}) }).format(+v); } catch { return `${(+v).toFixed(dec === 0 ? 0 : 2)} ${c}`; } };
const eur = v => v == null ? '' : (+v === 0 ? 'Gratis' : moneyFmt(v));
// Tiendas del comparador de precios. Los números de las de PC son los de cuando sus precios venían de CheapShark (así se respetan las que
// cada uno eligió); hoy los da el servidor de Playnido (IsThereAnyDeal y Fanatical: lib/storeapi.js), ya en la moneda de tu región
// (el usuario: "el comparador separado en tiendas y tiendas de CLAVES, no cuentas"; "Instant Gaming opcional") 3.er campo 'k' = web de
// claves: te venden una clave que luego canjeas en Steam, Epic…; las demás son las tiendas oficiales (el juego va directo a tu cuenta)
const SHOPS = [['1', 'Steam'], ['25', 'Epic Games'], ['7', 'GOG'], ['13', 'Ubisoft'], ['8', 'EA'],
  ['ps', 'PlayStation Store'], ['xbox', 'Xbox / Microsoft Store'], ['nintendo', 'Nintendo eShop'],
  ['15', 'Fanatical', 'k'], ['11', 'Humble Store', 'k'], ['3', 'Green Man Gaming', 'k'], ['27', 'GamesPlanet', 'k'], ['30', 'IndieGala', 'k'],
  ['2', 'GamersGate', 'k'], ['21', 'WinGameStore', 'k'], ['23', 'GameBillet', 'k'], ['32', 'AllYouPlay', 'k'], ['35', 'DreamGame', 'k'],
  // (11-12-2026) las de los feeds de afiliado de Playnido que no estaban (lib/storeapi.js: PC_SHOPS)
  ['key4games', 'Key4Games', 'k'], ['voidu', 'Voidu', 'k'], ['2game', '2Game', 'k'], ['ig', 'Instant Gaming', 'k']]
  // (12-12-2026, el usuario: «de momento pon esas dos en lo de llaves y ya está») solo las webs de claves que han aceptado a Playnido como
  // afiliado. Al aceptar otra -Fanatical, Green Man Gaming…-, su número aquí
  .filter(s => !s[2] || ['ig', 'key4games'].includes(s[0]));
const NEW_KEY_SHOPS = ['key4games', 'voidu', '2game'];   // (se añaden a las que ya tenías elegidas: ver prefs.shopsFeeds al arrancar)
const CONSOLE_SHOPS = ['ps', 'xbox', 'nintendo'];
const shopCount = () => { const L = SHOPS; return `${L.filter(s => shopOn(s[0])).length} de ${L.length} tiendas`; };
const OPT_SHOPS = [];   // (las que hay que elegir: apagadas mientras no las enciendas. Instant Gaming ya no: 12-12-2026, se quita o se pone como las demás)
// ---------- comparador: los paneles de «Comparar tiendas» y «Claves» ----------
const SHOP_BRAND = { 11: 'humble', 1: 'steam', 25: 'epic', 7: 'gog', 13: 'ubisoft', 8: 'ea', ps: 'playstation', xbox: 'xbox', nintendo: 'switch', battlenet: 'battlenet' };
// (cur: una oferta de otra tienda de PC en otra moneda sale tal cual, en la suya -las condiciones de IsThereAnyDeal no dejan cambiar sus
// precios-; para ordenar se usa lo que vale en la tuya)
// (10-12-2026, el usuario: «haz que haya los precios de todo») sin precio, por qué (note: «Ver precio», «Próximamente», «Sin precio aún»), no un hueco
const offerPrice = o => o.eur == null ? esc(o.note || 'Sin precio aún') : o.eur === 0 ? 'Gratis' : o.cur ? moneyFmt(o.orig, null, o.cur) : `${o.approx ? '≈ ' : ''}${eur(o.eur)}${o.adj ? ' *' : ''}`;
// Las filas de una lista de precios (la más barata, marcada, si hay alguna más cara) y su tarjeta. (10-12-2026) Con descuento, también el
// precio de antes de la tienda (was), tachado: el de su ficha, no el de otra moneda (cur)
// (12-12-2026) wait: esa tienda aún no ha contestado; sin act (nada que abrir todavía), solo su sitio, sin botón (gone: no lo tiene -shopRows-)
const WAIT_TXT = () => `<span class="spin">${I('refresh-cw')}</span> Buscando precio…`;
const keyDelivery = id => id === 'key4games' ? '<small class="keyDelivery">(La clave puede tardar hasta las 9:00 CET)</small>' : '';
function offerRows(list) {
  const P = list.filter(o => o.eur != null).map(o => o.eur), min = Math.min(...P), best = P.some(v => v > min) ? min : null;
  return list.map(o => {
    const cheap = best != null && o.eur === best, who = `<span class="ob">${B(SHOP_BRAND[o.id]) || I(o.icon)}</span><span class="on">${esc(o.name)}${o.act ? keyDelivery(o.id) : ''}</span>`;
    if (!o.act) return `<div class="btn offer igwait" data-m="${esc(o.id)}">${who}<span class="op na">${o.gone ? '—' : WAIT_TXT()}</span></div>`;
    // (hi: destacada -Instant Gaming-; solo el color, no el orden)
    return `<button class="btn f offer ${cheap ? 'cheap' : ''} ${o.hi ? 'hi' : ''}" data-act="${esc(o.act)}">${who}${o.kplat ? keyBadge(o.kplat) : ''}` +
      `${cheap ? '<span class="tag">Más barato</span>' : ''}${o.disc && o.eur != null ? `<span class="od">−${o.disc} %</span>` : ''}${o.was > o.eur && o.eur > 0 && !o.cur ? `<s class="ow">${eur(o.was)}</s>` : ''}<span class="op${o.eur == null ? ' na' : ''}">${o.wait ? WAIT_TXT() : offerPrice(o)}</span></button>`;
  }).join('');
}
// (11-12-2026, el usuario: «pon Instant Gaming en grande a la derecha en lo de claves para que llame más la atención y la gente use mi enlace
// de afiliado») su tarjeta, al lado de las de las tiendas y las claves: su precio en grande (o «Ver precio»), el descuento y su botón. «La
// más barata» solo si lo es de verdad (o: su oferta, o null sin precio; best: el precio más bajo de todas las de la ficha)
// (12-12-2026, el usuario: «Lo de que colabora Instant con Playnido no lo pongas en la tienda») debajo de su nombre ya no pone «Web de claves
// que colabora con Playnido»: solo «Web de claves». (El aviso de afiliado de debajo de las tarjetas -affNote- sigue: lo pide la ley)
// (12-12-2026, el usuario: «En lo de Instant Gaming separa los enlaces que aparecen en su apartado por consolas, es decir, que su enlace te
// lleve directo a ver el precio de Xbox, Play, Nintendo o PC») un botón por plataforma (plats: igPlats): la primera, la del juego -PC si es
// de PC-, en grande y con su precio encima (el de su servicio, que es el de PC); las demás, debajo, una por fila como las de «Claves». Cada
// una abre ese juego en esa plataforma en Instant Gaming (igBuy), con el afiliado de Playnido como cualquier enlace suyo
const IG_PLATS = [['pc', 'PC', () => I('monitor')], ['ps', 'PlayStation', () => B('playstation')], ['xbox', 'Xbox', () => B('xbox')], ['nintendo', 'Nintendo', () => B('switch')]];
// En qué plataformas está el juego, por lo que sabe la ficha: de PC si es de Steam, Epic o GOG; de esa consola si viene de su tienda; las
// demás consolas, por lo que han contestado sus tiendas (consP). Lo que no se sabe (una tienda sin mirar o que no ha contestado; el PC de un
// juego de consola) sale igual, detrás de las seguras: mejor un enlace de más que quitar el de una plataforma en la que sí está
function igPlats(id, d) {
  const on = {}, c = consP[id];
  if (d && CONSOLE_SHOPS.includes(d.console)) on[d.console] = true; else on.pc = true;
  if (c) for (const s of CONSOLE_SHOPS) if (on[s] == null && c[s]) on[s] = c[s].o ? true : c[s].retry ? null : false;
  return [...IG_PLATS.filter(p => on[p[0]] === true), ...IG_PLATS.filter(p => on[p[0]] == null)].map(p => p[0]);
}
// (12-12-2026, el usuario: «hombre doy por hecho que consolas será igual») su precio también en las consolas (lib/keyprices.js igPlatPrice).
// (12-12-2026, el usuario: «No entiendo por qué das la opción de ver precio si no hay stock. ¿No puedes poner los precios que hay del juego en
// el launcher directamente?») al abrir la ficha se piden solos los de las consolas en las que está el juego (igPlats: las seguras primero y
// las que no se saben, cuando su tienda diga que sí -igSure-), UNO DETRÁS DE OTRO (igAsk: el siguiente cuando ha llegado el anterior, por la cola de
// lib/keyprices.js, con su caché, su ritmo y su pausa de 24 h) y solo de la ficha que miras (heroRefresh no hace nada si ya no la miras: no
// se piden más). Lo que Instant Gaming no tiene no sale: ni su botón ni «Ver precio». Mientras se busca, una línea que lo dice, sin nada que
// pulsar. (12-12-2026, el usuario: «Si no hay stock en una consola de la llave de Instant pon que no hay stock en vez de quitarlo») lo que
// vende pero está agotado (out) sale con «Sin stock», sin precio ni nada que pulsar; si no se ha podido saber, no se dice
// igPP[id][plat] = { o, out, at, retry }
const IGPP_NEW = 6 * 3600e3, IGPP_OLD = 24 * 3600e3;   // (como su caché -lib/keyprices.js-: con Playnido abierto días, se vuelve a mirar)
const igPP = {}, igPPBusy = {};
const igTitle = id => (details[id] || {}).title || (shopItem(id) || {}).title || '';
async function loadIgPlat(id, title, plat) {
  const k = id + '|' + plat;
  if (igPPBusy[k] || !title) return;
  igPPBusy[k] = true;
  let r = null;
  try { r = await api.igPlatPrice(title, plat); } catch {} finally { igPPBusy[k] = false; }
  const old0 = (igPP[id] || {})[plat], old = old0 && Date.now() - old0.at < IGPP_OLD ? old0 : null;
  // (ahora no se sabe -en pausa, apagado, tope por hora, sin conexión-: lo de antes si lo había -si no, no sale-, y se vuelve a mirar al
  // minuto)
  (igPP[id] = igPP[id] || {})[plat] = r && !r.later ? { o: r.o || null, out: !!r.out, off: !!r.off, at: Date.now(), retry: 0 } : { o: (r && r.o) || (old && old.o) || null, out: false, at: old ? old.at : 0, retry: Date.now() + igLater(r) };
  // (se vuelve a mirar solo, sin salir de la ficha: antes, hasta que no te movías no se pedía otra vez)
  if (igPP[id][plat].retry && lookingAt(id)) setTimeout(() => { if (lookingAt(id)) heroRefresh('s:' + id); }, igLater(r) + 100);
  cardPaint(id);
}
// (cuánto se espera para volver a mirar, según por qué no se ha podido: lib/keyprices.js igWhy)
const igLater = r => ({ busy: 4e3, net: 60e3, cap: 5 * 60e3, pause: 10 * 60e3, off: 30 * 60e3 })[r && r.why] || 60e3;
// (12-12-2026, el usuario: «hay veces que no se ve el precio de Instant Gaming») su precio de PC, aparte de lo demás de la ficha: se pide al mirarla si
// aún no ha contestado -la del juego de al lado, precargada, venía sin él y se quedaba así-, con lo último que se supo mientras llega.
// igPC[id] = { o, out, at: cuándo ha contestado, next: cuándo se puede volver a pedir, why }
const igPC = {}, igPCBusy = {};
async function loadIgPc(id, title, app) {
  const s = igPC[id];
  if (igPCBusy[id] || !title || (s && Date.now() < s.next)) return;
  igPCBusy[id] = true;
  let r = null;
  try { r = await api.igPlatPrice(title, 'pc', app || ''); } catch {} finally { igPCBusy[id] = false; }
  const ok = r && !r.later, wait = igLater(r);
  igPC[id] = ok ? { o: r.o || null, out: !!r.out, at: Date.now(), next: Date.now() + IGPP_NEW, why: '' } : { o: (r && r.o) || (s && s.o) || null, out: !!(s && s.out), at: (s && s.at) || 0, next: Date.now() + wait, why: (r && r.why) || 'net' };
  if (!ok && lookingAt(id)) setTimeout(() => { if (lookingAt(id)) heroRefresh('s:' + id); }, wait + 100);
  cardPaint(id);   // (y su tarjeta, al momento)
}
// Lo que se sabe de su precio de PC: lo que ha contestado al mirar la ficha o, si aún no, lo último que se supo (con su fecha)
function igPcOf(id, d, others) {
  const z = (others || (d && d.others) || []).find(o => o.storeID === 'ig' && o.eur != null) || null, s = igPC[id];
  return s && s.at ? { o: s.o, out: s.out } : { o: (s && s.o) || z || null, out: false };
}
const igOld = o => !!(o && o.at && Date.now() - o.at > 24 * 3600e3);   // (un precio que no es de hoy: se dice de cuándo es)
// (¿hay que preguntar por esa consola? nunca preguntada, lo que no se supo y ya toca, o lo de hace 6 horas)
const igNeed = (id, plat) => { const s = (igPP[id] || {})[plat]; return !s || (s.retry ? Date.now() > s.retry : Date.now() - s.at > IGPP_NEW); };
function igAsk(id) {
  const title = igTitle(id), P = igPlats(id, details[id] || rowD(shopItem(id) || { id })).map(k => IG_PLATS.find(p => p[0] === k));
  if (!title || P.some(p => igPPBusy[id + '|' + p[0]])) return;   // (una cada vez: la siguiente, al llegar esta)
  const p = P.find(p => p[0] !== 'pc' && igSure(id, p[0]) && igNeed(id, p[0]));
  if (p) loadIgPlat(id, title, p[0]);
}
// (12-12-2026) ¿seguro que el juego está en esa consola? (viene de su tienda o su tienda lo ha dicho) Solo entonces se pregunta a Instant
// Gaming: sus preguntas van contadas (lib/keyprices.js IG_HOUR) y se gastaban en consolas en las que el juego no está, hasta quedarse sin precios
function igSure(id, plat) {
  const d = details[id], c = consP[id];
  return !!(d && d.console === plat) || !!(c && c[plat] && c[plat].o);
}
// (cómo está cada plataforma en la tarjeta: 'ok' con precio, 'out' agotado, 'wait' buscándolo, 'none' no sale. pcWait: su precio de PC aún sin
// llegar; pcOut: en PC está agotado -igPcOf-)
function igState(id, o, plat, pcWait, pcOut) {
  if (igOfferFor(id, o, plat)) return 'ok';
  if (plat === 'pc') return pcOut ? 'out' : pcWait ? 'wait' : (igPC[id] || {}).why ? 'later' : 'none';
  if (!igTitle(id)) return 'none';
  const s = (igPP[id] || {})[plat];
  if (s && s.out) return 'out';
  if (s && s.retry && !igPPBusy[id + '|' + plat]) return 'later';
  if (s && s.off) return 'link';   // (sin permiso para pedir su precio de consola -lib/keyprices.js igCons-: el botón a su búsqueda)
  return igPPBusy[id + '|' + plat] || (!s && igSure(id, plat)) ? 'wait' : 'none';
}
// (su oferta en esa plataforma: la de PC, la que ya traía la ficha -o-; las de consola, las de igPP, con el precio que pagas como las demás)
function igOfferFor(id, o, plat) {
  if (plat === 'pc') return o && o.eur != null ? o : null;
  const s = (igPP[id] || {})[plat], x = s && s.o;
  if (!x || x.eur == null) return null;
  const v = payPrice('ig', x.eur);
  return { ...x, id: 'ig', eur: v, adj: v !== x.eur, kplat: plat === 'nintendo' ? 'switch' : plat };
}
// (12-12-2026, «¿no puedes poner los precios que hay directamente?») en grande, la primera plataforma CON PRECIO (en el orden de igPlats: la
// del juego primero); debajo, las demás en ese mismo orden: con su precio, «Sin stock» si está agotado o «Buscando precio…» si aún se busca
// (estas dos, sin botón). Sin nada que decir de ninguna, no hay tarjeta (pcWait: el precio de PC aún no ha llegado -loadIgPc-; pcOut: agotado en PC)
// (12-12-2026) la etiqueta tiene siempre su sitio, se vea o no: al pasar de una tarjeta a otra -ha llegado un precio mejor- no se mueve ningún precio
const igTag = on => `<span class="tag igtag${on ? '' : ' no'}">La más barata</span>`;
function igCard(o, id, best, plats, pcWait, pcOut) {
  if (!shopOn('ig')) return '';
  const P = (plats && plats.length ? plats : IG_PLATS.map(p => p[0])).map(k => IG_PLATS.find(p => p[0] === k)).filter(Boolean);
  const L0 = P.map(p => ({ p, s: igState(id, o, p[0], pcWait, pcOut), po: igOfferFor(id, o, p[0]) })), L = L0.filter(x => x.s !== 'none' && x.s !== 'later');
  // (sin precio de ninguna: por qué, en vez de nada)
  const late = L0.some(x => x.s === 'later'), why = (igPC[id] || {}).why, noPr = L.some(x => x.s === 'ok' || x.s === 'wait') ? ''
    : late ? (why === 'net' ? 'Sin conexión con Instant Gaming: se vuelve a mirar en un minuto' : 'Instant Gaming no da su precio ahora: se vuelve a mirar solo en unos minutos') : L.length ? '' : 'No se ha encontrado este juego: puede que esté con otro nombre';
  // (12-12-2026, el usuario: «pone que en RDR2 no hay key y luego busco en internet y pone que sí») no haberlo encontrado -o no haber podido
  // preguntar- no es que no lo venda: en vez de quedarse sin tarjeta, su búsqueda, en la que se ve. Si todo está agotado, no hace falta
  const find = igTitle(id) && !L.some(x => x.s === 'ok' || x.s === 'wait') && (!L.length || L.length < P.length);
  const findBtn = `<button class="btn f igb igbig" data-act="${esc(`igBuy|all|${id}`)}">${I('search')}<span>Buscar en Instant Gaming</span></button>`;
  if (!L.length && !find) return '';
  // (12-12-2026) bw: el precio en grande -el de la plataforma del juego- aún se está buscando: su sitio y el de su botón ya están puestos, para que al
  // llegar no se mueva nada
  const bw = L[0] && L[0].s === 'wait' ? L[0] : null, m = !bw && L.find(x => x.s === 'ok') || null, rest = L.filter(x => x !== m && x !== bw), mo = m && m.po, cheap = !!mo && best != null && mo.eur <= best;
  const pName = p => `<span data-noi18n>${p[1]}</span>`;
  const waitRow = x => `<div class="btn igp igwait" data-m="${x.p[0]}"><span class="ipn">${x.p[2]()}${pName(x.p)}</span><span class="ipv">${WAIT_TXT()}</span></div>`;
  const linkRow = x => `<button class="btn f igp" data-act="${esc(`igBuy|${x.p[0]}|${id}`)}"><span class="ipn">${x.p[2]()}${pName(x.p)}</span><span class="ipv">Ver precio</span></button>`;
  const outRow = x => `<div class="btn igp igwait igout" data-m="${x.p[0]}"><span class="ipn">${x.p[2]()}${pName(x.p)}</span><span class="ipv">Sin stock</span></div>`;
  return `<div class="bgrp igc" data-m="ig"><div class="bh"><span class="bhi">${B(SHOP_BRAND.ig) || I('key')}</span><div><b data-noi18n>Instant Gaming</b><small>Web de claves</small></div></div>` +
    `<div class="igbody">${mo || bw ? igTag(cheap) : ''}${noPr ? `<p class="info muted">${noPr}</p>` : ''}${mo ? `<div class="igprice">${offerPrice(mo)}</div>` : ''}` +
    (bw ? `<div class="igprice wait">${WAIT_TXT()}</div><div class="igmeta"></div><div class="btn igb igbig igwait"><span class="igpn">${bw.p[2]()}${pName(bw.p)}</span><span>Comprar en Instant Gaming</span></div>` : '') +
    (igOld(mo) ? `<p class="info muted">Precio del ${esc(new Date(mo.at).toLocaleDateString(i18n.loc(), { day: 'numeric', month: 'short' }))}</p>` : '') +
    (mo ? `<div class="igmeta">${mo.disc ? `<span class="od">−${mo.disc} %</span>` : ''}${mo.was > mo.eur && mo.eur > 0 && !mo.cur ? `<s class="ow">${eur(mo.was)}</s>` : ''}${mo.kplat ? keyBadge(mo.kplat) : ''}${mo.ed ? `<span data-noi18n>${esc(mo.ed)}</span>` : ''}</div>` +
      `<button class="btn f igb igbig" data-act="${esc(`igBuy|${m.p[0]}|${id}`)}"><span class="igpn">${m.p[2]()}${pName(m.p)}</span><span>Comprar en Instant Gaming</span></button>` : '') +
    (rest.length ? `<div class="igplats">${rest.map(x => x.s === 'out' ? outRow(x) : x.s === 'wait' ? waitRow(x) : x.s === 'link' ? linkRow(x) :
      `<button class="btn f igp" data-act="${esc(`igBuy|${x.p[0]}|${id}`)}"><span class="ipn">${x.p[2]()}${pName(x.p)}</span><span class="ipv has">${x.po.disc ? `<span class="od">−${x.po.disc} %</span> ` : ''}${offerPrice(x.po)}</span></button>`).join('')}</div>` : '') +
    (find ? findBtn : '') + `</div></div>`;
}
// (12-12-2026, el usuario: «en vez de poner Claves y dentro Key4Games, pon Key4Games igual que haces con Instant Gaming, que el título del
// cuadrado es ese») una tarjeta por web de claves, con su nombre de título: la más barata suya en grande y, si tiene más, debajo. Sin precio,
// su búsqueda (list: las ofertas de esa web, ya de más barata a más cara; best: el precio más bajo de toda la ficha)
function keyCard(list, best) {
  const o = list[0], has = o.eur != null, rest = list.slice(1).filter(x => x.eur != null);
  return `<div class="bgrp igc keyc" data-m="${esc(o.id)}"><div class="bh"><span class="bhi">${B(SHOP_BRAND[o.id]) || I('key')}</span><div><b data-noi18n>${esc(o.name)}</b><small>${has && o.adj ? 'Web de claves · con la comisión de pago' : 'Web de claves'}</small></div></div>` +
    `<div class="igbody">${igTag(has && best != null && o.eur <= best)}${has ? `<div class="igprice">${offerPrice(o)}</div>` +
      `<div class="igmeta">${o.disc ? `<span class="od">−${o.disc} %</span>` : ''}${o.was > o.eur && o.eur > 0 && !o.cur ? `<s class="ow">${eur(o.was)}</s>` : ''}${o.kplat ? keyBadge(o.kplat) : ''}</div>` : `<div class="igprice wait">${o.wait ? WAIT_TXT() : o.none ? 'Ahora no tiene clave de este juego' : 'Sin precio de este juego por ahora'}</div><div class="igmeta"></div>`}` +
    (o.none || !o.act ? '' : `<button class="btn f igb igbig" data-act="${esc(o.act)}">${has ? '' : I('search')}<span>${has ? 'Comprar en' : 'Buscar en'} ${esc(o.name)}${keyDelivery(o.id)}</span></button>`) +
    (rest.length ? `<div class="offers">${offerRows(rest)}</div>` : '') + `</div></div>`;
}
// (12-12-2026, «no se abre bien») su web no contesta desde esta conexión, aunque el resto de internet sí (main.js, siteDown): se dice, en vez de una página en blanco
// (13-12-2026) a: lo que se iba a abrir (api.openStore): «Abrir igualmente» lo abre sin comprobarlo (force), por si el navegador sí llega
let shopForceA = null;
function shopDown(n, a) {
  sound('error');
  shopForceA = a || null;
  overlay(`<div class="kicker" data-noi18n>${esc(n)}</div><h2>Esta web no responde desde tu conexión</h2>
    <p>El resto de internet sí funciona, así que no es tu PC. A veces las operadoras bloquean algunas webs durante un rato, por ejemplo los días de partido. Prueba más tarde.</p>
    <div class="actions">${btn('Entendido', 'close', 1, 'check')}${a ? btn('Abrir igualmente', 'shopForce', 0, 'globe') : ''}</div>`);
}
const offerCard = (list, cls, icon, title, sub) => !list.length ? '' :
  `<div class="bgrp ${cls}" data-m="${cls}"><div class="bh"><span class="bhi">${I(icon)}</span><div><b>${title}</b><small>${sub}</small></div></div><div class="offers">${offerRows(list)}</div></div>`;
// De qué es cada clave (IsThereAnyDeal y Fanatical dicen dónde se activa -Steam, Epic…-; si no lo dicen, «PC»)
const KEY_PLATS = { steam: ['Steam', 'steam'], epic: ['Epic', 'epic'], ea: ['EA App', 'ea'], ubisoft: ['Ubisoft', 'ubisoft'], gog: ['GOG', 'gog'], rockstar: ['Rockstar', 'rockstar'],
  battlenet: ['Battle.net', 'battlenet'], mspc: ['Microsoft Store', 'xbox'], pc: ['PC', null], ps: ['PlayStation', 'playstation'], xbox: ['Xbox', 'xbox'], switch: ['Switch', 'switch'] };
const keyPlat = s => { s = String(s || '').toLowerCase();
  return /steam/.test(s) ? 'steam' : /epic/.test(s) ? 'epic' : /^ea|origin/.test(s) ? 'ea' : /ubisoft|uplay/.test(s) ? 'ubisoft' : /gog/.test(s) ? 'gog' : /rockstar/.test(s) ? 'rockstar'
    : /battle/.test(s) ? 'battlenet' : /microsoft/.test(s) ? 'mspc' : /xbox/.test(s) ? 'xbox' : /playstation|psn/.test(s) ? 'ps' : /switch|nintendo/.test(s) ? 'switch' : 'pc'; };
const keyBadge = k => { const p = KEY_PLATS[k] || KEY_PLATS.pc; return `<span class="kp k-${k}">${(p[1] && B(p[1])) || I('monitor')}${p[0]}</span>`; };
const isKeyShop = id => (SHOPS.find(s => s[0] === String(id)) || [])[2] === 'k';
const shopOn = id => (prefs.shops || SHOPS.map(s => s[0]).filter(x => !OPT_SHOPS.includes(x))).includes(String(id));
// El precio que pagas: con el descuento del código de afiliado (si la tienda lo da) y los gastos de la tienda (affiliate.js)
let affAdj = {};
// (pct: la comisión de pago en %, Key4Games -affiliate.js-)
const payPrice = (id, v) => { if (v == null || !+v) return v; const a = affAdj[String(id)]; return a ? +(v * (1 - (a.off || 0) / 100) * (1 + (+a.pct || 0) / 100) + (a.fee || 0)).toFixed(2) : v; };
const shopName = id => (SHOPS.find(s => s[0] === String(id)) || [])[1] || stores[id] || 'Otra tienda';
// La región (Ajustes › Región): de qué país son las tiendas y qué claves salen (las que se pueden canjear allí)
let regionInfo = { cur: 'ES', currency: 'EUR', asked: true, list: [] };
// Tienda › Saldo: tarjetas de saldo de las consolas (PlayStation, Nintendo, Xbox)
// (el usuario: "códigos de Play, Switch y Xbox para comprar, haz una sección en la tienda") (revisión legal, 10-12-2026: sus precios se
// leían de la web de Instant Gaming haciéndose pasar por Chrome; ya no: cada consola abre la búsqueda de sus tarjetas en Instant Gaming,
// con el código de afiliado si está activado, o su página de canjear)
const GIFT = { ps: ['PlayStation', 'playstation', 'psn', 'linear-gradient(135deg,#0a1a3a,#1f5fd0)'], nintendo: ['Nintendo eShop', 'switch', 'nintendo', 'linear-gradient(135deg,#3a0a0a,#d02a2a)'],
  xbox: ['Xbox', 'xbox', 'xbox', 'linear-gradient(135deg,#0a2a10,#1f9a3a)'], steam: ['Steam', 'steam', 'steam', 'linear-gradient(135deg,#0b1a2a,#2a6fa8)'] };
// (14-12-2026, el usuario: «añade las tarjetas de saldo de Key4Games junto a las de Instant Gaming») las de Key4Games, de su feed por el servidor
// de Playnido, que solo da las que valen en tu país (api.k4gGifts: [{ k, a, p, u }]). Las de Steam solo las tiene Key4Games: su tarjeta sale si hay
// alguna. k4gG: { at, v, busy }
const k4gG = { at: 0, v: null, busy: false };
function k4gAsk() {
  if (k4gG.busy || Date.now() - k4gG.at < 10 * 60e3) return;
  k4gG.busy = true;
  api.k4gGifts().then(v => { if (v) k4gG.v = v; }).catch(() => {}).finally(() => {
    k4gG.busy = false; k4gG.at = Date.now();
    for (const g of Object.keys(GIFT)) heroRefresh('g:' + g);
    // (la de Steam aparece o se va: la fila de Saldo, de nuevo)
    if (tab === 'tienda' && (sec === 'saldo' || sec === 'claves') && !deskLib() && !!$('rail').querySelector('[data-k="g:steam"]') !== giftKinds().includes('steam')) render();
  });
}
const k4gOf = gk => !shopOn('key4games') ? [] : (k4gG.v || []).filter(g => g.k === gk);
const giftKinds = () => Object.keys(GIFT).filter(k => k !== 'steam' || k4gOf('steam').length);
const giftRail = () => (k4gAsk(), giftKinds().map(k => tile('g:' + k, 'focusHero', { wide: 1, title: GIFT[k][0], sub: 'Tarjetas de saldo', icon: B(GIFT[k][1]) || I('wallet'), grad: GIFT[k][3] })).join(''));
// (12-12-2026, el usuario: «pon los precios de las tarjetas de PS Store y eso en llaves como con los juegos») sus precios en Instant Gaming
// (lib/keyprices.js igGift), al mirar las de esa consola y una detrás de otra, como los de los juegos en las consolas (igAsk). Solo las de
// tu país; si las dos primeras no las tiene, no se pregunta por las demás (queda el botón a su búsqueda)
// igG[país|consola] = { amts, cur, v: { importe: { o, out, at, retry } }, busy }
const igG = {};
const giftKey = gk => (regionInfo.cur || 'ES') + '|' + gk;
// (13-12-2026: ya no se para a las dos primeras sin precio: su buscador da a veces la de otro importe -a «20 €» de Xbox, la de 25 €-, que se guarda
// para ese importe; las que falten se preguntan y salen al momento de lo guardado)
const giftStop = () => false;
async function giftAsk(gk) {
  const G = igG[giftKey(gk)] = igG[giftKey(gk)] || { amts: null, cur: null, v: {}, busy: false };
  if (G.busy) return;
  const need = a => { const s = G.v[a]; return !s || (s.retry ? Date.now() > s.retry : Date.now() - s.at > IGPP_NEW); };
  const a = G.amts && !giftStop(G) ? G.amts.find(need) : null;
  if (G.amts && a == null) return;
  G.busy = true;
  try {
    if (!G.amts) { const i = gk === 'steam' ? null : await api.igGifts(gk); G.amts = (i && i.amts) || []; G.cur = i && i.cur; }
    else {
      let r = null; try { r = await api.igGift(gk, a); } catch {}
      const old0 = G.v[a], old = old0 && Date.now() - old0.at < IGPP_OLD ? old0 : null;
      G.v[a] = r && !r.later ? { o: r.o || null, out: !!r.out, at: Date.now(), retry: 0 } : { o: (r && r.o) || (old && old.o) || null, out: false, at: old ? old.at : 0, retry: Date.now() + igLater(r) };
      if (G.v[a].retry) setTimeout(() => heroRefresh('g:' + gk), igLater(r) + 100);
    }
  } catch { G.amts = G.amts || []; } finally { G.busy = false; }
  heroRefresh('g:' + gk);
}
function giftCard(gk) {
  giftAsk(gk); k4gAsk();
  const G = igG[giftKey(gk)], K = k4gOf(gk), stop = G.amts && giftStop(G);
  if (!G.amts && !K.length) return '';
  // (por importe: la más barata entre Instant Gaming y Key4Games -el precio que pagas, payPrice-; las dos en euros)
  const kOf = a => K.find(g => g.a === a), amts = [...new Set([...(G.amts || []), ...K.map(g => g.a)])].sort((x, y) => x - y);
  const L = amts.map(a => {
    const s = G.v[a], k = kOf(a), ig = s && s.o && s.o.eur != null ? payPrice('ig', s.o.eur) : null, kp = k ? payPrice('key4games', k.p) : null;
    const st = ig != null || kp != null ? 'ok' : (G.amts || []).includes(a) && !s && !stop ? 'wait' : s && s.out ? 'out' : 'none';
    const shop = kp != null && (ig == null || kp < ig) ? 'key4games' : 'ig';
    return { a, s, k, st, shop, v: shop === 'ig' ? ig : kp };
  }).filter(x => x.st !== 'none');
  if (!L.length) return '';
  const cur = G.cur || 'EUR';
  const name = x => `<span class="ipn">${B(GIFT[gk][1]) || I('wallet')}<span>Tarjeta de ${esc(moneyFmt(x.a, 0, cur))}</span></span>`;
  const row = x => {
    if (x.st === 'wait') return `<div class="btn igp igwait">${name(x)}<span class="ipv"><span class="spin">${I('refresh-cw')}</span> Buscando precio…</span></div>`;
    if (x.st === 'out') return `<div class="btn igp igwait igout">${name(x)}<span class="ipv">Sin stock</span></div>`;
    const ig = x.shop === 'ig', po = ig ? { ...x.s.o, eur: x.v, adj: x.v !== x.s.o.eur } : { eur: x.v, disc: 0, adj: x.v !== x.k.p };
    return `<button class="btn f igp" data-act="${esc(`${ig ? 'giftBuy' : 'giftK4g'}|${gk}|${x.a}`)}">${name(x)}<span class="ips" data-noi18n>${I('key')}${ig ? 'Instant Gaming' : 'Key4Games'}</span>${keyDelivery(x.shop)}<span class="ipv has">${po.disc ? `<span class="od">−${po.disc} %</span> ` : ''}${offerPrice(po)}</span></button>`;
  };
  const both = (G.amts || []).length && K.length;
  return `<div class="bgrid giftg"><div class="bgrp igc"><div class="bh"><span class="bhi">${I('key')}</span><div><b data-noi18n>${both ? 'Instant Gaming · Key4Games' : K.length ? 'Key4Games' : 'Instant Gaming'}</b><small>${both ? 'Webs de claves · la más barata de cada importe' : 'Web de claves'}</small></div></div>` +
    `<div class="igbody"><div class="igplats">${L.map(row).join('')}</div></div></div></div>`;
}
// (revisión legal, 10-12-2026: LSSI art. 20 y Directiva Ómnibus) junto a las ofertas: cómo van ordenadas y, si Playnido pone su código de
// afiliado, que lo pone, con el botón para quitarlo ahí mismo (lo mismo que Ajustes › Enlaces de afiliado). one: un solo enlace (Saldo)
const affNote = one => {
  const on = prefs.affiliate !== false && affOn;
  const t = one ? (on ? 'Este enlace es de afiliado: Playnido puede cobrar una comisión, sin coste para ti.' : '')
    : on ? 'Ordenado por precio. Algunos enlaces son de afiliado: Playnido puede cobrar una comisión, sin coste para ti y sin cambiar el orden.' : 'Ordenado por precio.';
  return t ? `<div class="buyhead muted">${t}${on ? ` <a class="alink f" href="#" data-act="prefSet|affiliate|0">Desactivarlos</a>` : ''}</div>` : '';
};
// (el nombre de cada país, en el idioma de Playnido; la lista, por orden alfabético con el tuyo primero)
const regionName = cc => { try { return new Intl.DisplayNames([i18n.lang()], { type: 'region' }).of(cc) || cc; } catch { return cc; } };
const regionList = () => { const cur = regionInfo.cur, L = (regionInfo.list || []).map(r => ({ cc: r.cc, n: regionName(r.cc) })).sort((a, b) => a.n.localeCompare(b.n, i18n.lang())); return [...L.filter(r => r.cc === cur), ...L.filter(r => r.cc !== cur)]; };
const consP = {};   // precios de consola por juego (id de Steam): { ps: { o: su oferta, o null si no está en esa tienda; at: de cuándo es; retry }, xbox, nintendo }
const usd = v => (+v === 0 ? 'Gratis' : `${(+v).toFixed(2)} US$`);
const btn = (label, act, pri, icon) => `<button class="btn f ${pri ? 'pri' : ''}" data-act="${esc(act)}">${icon ? I(icon) : ''}${label}</button>`;
// (12-12-2026, el usuario: «… no reabras el juego xd, simplemente cambia el foco a la pantalla del juego otra vez») con el juego abierto, su
// botón principal dice «Volver al juego» (y vuelve a su ventana: act 'goGame'); se cambia en su sitio al abrirse o cerrarse (playLabels)
let unJob = null;   // (el juego que se está desinstalando y cómo va: «desinstalar: cómo va», más abajo)
const unEnd = j => ['done', 'cancel', 'fail', 'stopped'].includes(j.stage);
const playBtn = g => { const l = running.has(g.key) ? 'Volver al juego' : 'Jugar'; return btn(l, 'play|' + g.key, 1, 'play').replace('<button ', `<button data-pl="${l}" `); };
function playLabels() {
  for (const b of document.querySelectorAll('button[data-pl]')) {
    const t = [...b.childNodes].reverse().find(n => n.nodeType === 3), want = running.has(b.dataset.act.slice(5)) ? 'Volver al juego' : 'Jugar';
    if (t && b.dataset.pl !== want) { b.dataset.pl = want; t.nodeValue = want; }
  }
}
const steamCap = (id, k) => `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/${k || 'library_600x900'}.jpg`;
// Mismo juego en distintas versiones (Switch 2 Edition, Enhanced, Premium, Remastered...) = una sola entrada.
// (12-12-2026, «mejora la fluidez») cada nombre, calculado una vez: con 500 juegos se calculaba decenas de miles de veces cada vez que cambiaba un ajuste,
// las horas o una cuenta, y la pantalla se paraba entre 120 y 260 ms
const normC = new Map();
const norm = t => { let v = normC.get(t); if (v === undefined) { if (normC.size > 20000) normC.clear(); normC.set(t, v = normRaw(t)); } return v; };
const normRaw = t => baseTitle(t).replace(/[™®©]/g, '').replace(/\s\+\s.*$/, '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
  .replace(/\b(nintendo switch( 2)?|switch 2|playstation ?[345]|ps[345]|xbox (one|series x\|s|series x|series s)|for xbox|windows|pc)\b/g, ' ')
  .replace(/\b(standard|digital|deluxe|premium|ultimate|gold|special|complete|definitive|legendary|enhanced|remastered|remaster|anniversary|collector'?s?|director'?s cut|game of the year|goty|edition|edicion|version|bundle|pack)\b/g, ' ')
  // (letras de cualquier escritura: quedándose solo con las latinas, «Ведьмак 3» y «Мафия 3» eran los dos «3» -el mismo juego: uno desaparecía de
  // la biblioteca- y los de nombre en japonés, chino o coreano compartían logros)
  .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
// Buscar en tus juegos (la fila y el modo escritorio): sin acentos, mayúsculas, espacios ni signos -«spider man» encuentra «Spider-Man»-, y con todas
// sus palabras (norm quita «gold», «pack», «pc»…: buscarlas sacaba todos los juegos)
const srchN = s => String(s || '').replace(/[™®©]/g, '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

// Iconos de dónde tienes el juego (esquina de la carátula): tiendas de PC y consolas
const PI = { steam: ['steam', 'Steam', '#1b2838'], epic: ['epic', 'Epic Games', '#2a2a2a'], gog: ['gog', 'GOG', '#7a3fb0'], riot: ['riot', 'Riot Games', '#d13639'], rockstar: ['rockstar', 'Rockstar Games', '#e8a400'], ea: ['ea', 'EA app', '#ff4747'], ubisoft: ['ubisoft', 'Ubisoft Connect', '#0070ff'], battlenet: ['battlenet', 'Battle.net', '#148eff'], ps: ['playstation', 'PlayStation', '#0070d1'], xbox: ['xbox', 'Xbox', '#107c10'], switch: ['switch', 'Switch', '#e4000f'] };
const platIco = p => { const x = PI[p]; return x ? `<i title="${x[1]}" style="background:${x[2]}">${B(x[0])}</i>` : ''; };
// De las plataformas de un juego (steam, ps5, ps4, vita, xboxpc...) a los iconos, sin repetir (todas las PlayStation = un icono)
const platIcons = list => [...new Set(list.map(p => /^(ps\d|vita)$/.test(p) ? 'ps' : p === 'xboxpc' ? 'xbox' : p))].filter(p => PI[p]);
// El color de una ficha con icono: el último de su degradado (si es casi negro, uno neutro)
function accentOf(g) {
  const c = (String(g || '').match(/#[0-9a-f]{6}/gi) || []).pop();
  if (!c) return '#8fa6cc';
  const n = parseInt(c.slice(1), 16), l = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return l < 70 ? '#8fa6cc' : c;
}
function tile(key, act, o = {}) {
  // Fichas con icono (Ajustes, Cuentas, avisos…): superficie oscura con el icono en una pastilla de su color, arriba a la izquierda,
  // y el nombre abajo; la elegida se pone blanca, como la pestaña de arriba (style.css: .tile.ic). Las de imagen, con su imagen.
  const ic = !!(o.icon && !o.img && o.icon.includes('class="ico"'));
  // Un color suelto no vale en background-image: se convierte en degradado de un solo color.
  const g = o.grad && o.grad.startsWith('#') ? `linear-gradient(${o.grad},${o.grad})` : (o.grad || grad(o.title));
  const st = o.cls==='appTile' ? `--ac:${accentOf(o.grad)};--art:${g}` : ic ? `--ac:${accentOf(o.grad)}` : `background-image:${g}`;
  return `<button class="tile f ${o.wide ? 'wide' : ''} ${o.img ? 'img' : ''} ${ic ? 'ic' : ''} ${o.dim ? 'dim' : ''} ${o.wideArt ? 'wideart' : ''} ${o.plats && o.plats.length ? 'haspl' : ''} ${o.cls || ''}" data-k="${esc(key)}" data-act="${esc(act)}"${o.img&&o.title?` aria-label="${esc(o.title)}"`:''}${o.img ? ` data-img="${esc(o.img)}"${o.noArt ? '' : ` data-title="${esc(o.title)}"`}` : ''} style='${st}'>` +
    (o.icon ? `<div class="icon">${o.icon}</div>` : '') +
    (o.badge ? `<small>${o.bico || ''}${esc(o.badge)}</small>` : '') +   // (bico: el icono de la tienda del precio, si no es la del juego: tilePrices)
    (o.badge2 != null ? `<small class="k2${o.badge2 ? '' : ' off'}">${esc(o.badge2).replace('\n', '<br>')}</small>` : '') +   // (la web de claves más barata: ver tilePrices)
    (o.plats && o.plats.length ? `<span class="pl">${o.plats.map(platIco).join('')}</span>` : '') +
    (running.has(key) ? '<span class="run">Jugando</span>' : '') +
    (unJob && unJob.key === key && !unEnd(unJob) ? '<span class="unb">Desinstalando…</span>' : '') +   // (12-12-2026: unBadge)
    // (13-12-2026: la nota de Metacritic, mcOf; 14-12-2026: en la biblioteca y en la tienda y en una esquina libre -style.css .mcs.tc: abajo a la
    // derecha en la biblioteca, arriba a la derecha en la Tienda-, sin tapar plataformas, tienda, rebaja ni «Jugando»)
    (o.mc != null ? `<b class="mcs tc ${mcCls(o.mc)}" data-noi18n>Metacritic ${o.mc}</b>` : '') +
    `<div class="lab">${esc(o.title)}${o.sub ? `<span>${esc(o.sub)}</span>` : ''}</div></button>`;
}
// Fondo del juego: se descarga primero y entra con un fundido suave sobre el anterior (nunca a medio cargar).
// Si su imagen es pequeña o no es apaisada (portada cuadrada de consola...), se busca un fondo bueno del mismo juego
// (el arte grande de Steam o la imagen de su tráiler). Si no hay ninguno, la portada se pone nítida a la derecha.
let bgCur, bgReq = 0, bgTimer = 0;
const bgArtCache = new Map();
// (la buena se deja ya descodificada -fuera del hilo de la página- antes del fundido: al ser de pantalla completa, descodificarla en
// el momento de pintarla daba un tirón de un fotograma o dos; bgKeep la mantiene viva hasta que se pinta)
let bgKeep = null;
const bgLoad = u => new Promise(res => { const im = new Image(); im.decoding = 'async';
  im.onload = () => { const ok = im.naturalWidth >= 1100 && im.naturalWidth / im.naturalHeight >= 1.5; if (!ok || !im.decode) return res(ok); bgKeep = im; im.decode().then(() => res(true), () => res(true)); };
  im.onerror = () => res(false); im.src = u; });
function setBg(img, seed) {
  $('bg').style.background = `radial-gradient(ellipse at 75% 30%,hsl(${hue(seed)} 55% 30%) 0%,hsl(${hue(seed)} 40% 10%) 50%,#05070b 100%)`;
  img = img || null;
  const ck = (img || '') + '|' + (img ? seed : '');
  if (ck === bgCur) return;
  bgCur = ck; const id = ++bgReq;
  clearTimeout(bgTimer);
  if (!img) { bgShow(null); return; }
  // (pequeña espera: al pasar rápido por la fila no se descargan ni parpadean todos los fondos)
  bgTimer = setTimeout(async () => {
    if (await bgLoad(img)) { if (id === bgReq) bgShow(img, true); return; }
    let good = bgArtCache.get(seed);
    if (good === undefined) {
      good = null;
      for (const u of await api.bgArt(seed)) { if (id !== bgReq) return; if (await bgLoad(u)) { good = u; break; } }
      bgArtCache.set(seed, good);
    }
    if (id === bgReq) bgShow(good || img, !!good);
  }, 130);
}
function bgShow(img, sharp) {
  const b = $('bgImg');
  for (const old of b.querySelectorAll('.bgl:not(.out)')) { old.classList.add('out'); setTimeout(() => old.remove(), 1000); }
  if (!img) { b.classList.remove('on'); return; }
  const l = document.createElement('div');
  l.className = 'bgl ' + (sharp ? 'sharp' : 'soft'); l.style.backgroundImage = cssUrl(img);
  b.insertBefore(l, $('bgVid'));
  b.classList.add('on');
  requestAnimationFrame(() => requestAnimationFrame(() => l.classList.add('in')));
}
function bars(rows) {
  const mx = Math.max(1, ...rows.map(r => r.m || 0));
  return `<div class="bars">${rows.map(r => `<div class="brow ${r.off ? 'off' : ''}"><span><span class="dot" style="background:${r.c}"></span>${esc(r.n)}</span>` +
    `<div class="t"><span style="width:${r.off || r.m == null ? 0 : (r.m / mx) * 100}%;background:${r.c}"></span></div><span class="v">${r.off ? esc(r.off) : r.m == null ? 'Jugado' : fmtH(r.m)}</span></div>`).join('')}</div>`;
}
const progress = (pct, label) => `<div class="prog"><div class="pbar"><span style="width:${Math.max(0, Math.min(100, pct || 0))}%"></span></div><span>${label}</span></div>`;
const loadingTile = t => tile('_load', 'noop', { title: t, icon: `<span class="spin">${I('refresh-cw')}</span>`, grad: '#151a24' });

// ---------- sonido y música (todo generado en directo, sin archivos) ----------
// Sonidos: toques cortos, redondos y suaves (como una gota), no pitidos ni clics.
// Música: pieza ambiental tranquila: colchón suave, arpegio de piano de fieltro, bajo cálido
// y una melodía sencilla que se inventa cada vez sobre ocho acordes que se repiten.
let ac = null, sfxBus = null, musicBus = null, verb = null, noiseBuf = null;
let acQ = 0, acOff = false;   // (desde cuándo no está Playnido delante; y si por eso se ha parado el sonido: musicLevel)
function audio() {
  if (ac) { if (acQ) { acQ = performance.now(); clearTimeout(musicLevel.t); musicLevel.t = setTimeout(musicLevel, 5100); } acOff = false; if (ac.state === 'suspended') ac.resume(); return ac; }
  ac = new AudioContext();
  // Sala: eco suave generado (ruido que se apaga poco a poco)
  verb = ac.createConvolver();
  const len = ac.sampleRate * 2.6, ir = ac.createBuffer(2, len, ac.sampleRate);
  for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.6); }
  verb.buffer = ir;
  const verbOut = ac.createGain(); verbOut.gain.value = 0.5;
  verb.connect(verbOut).connect(ac.destination);
  const mk = (vol, wet, cut) => { const g = ac.createGain(); g.gain.value = vol; const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = cut; g.connect(lp); lp.connect(ac.destination); const s = ac.createGain(); s.gain.value = wet; lp.connect(s).connect(verb); return g; };
  sfxBus = mk(0.9, 0.18, 6000);
  musicBus = mk(0, 0.25, 1800);   // (filtro bajo: la música nunca suena chillona)
  noiseBuf = ac.createBuffer(1, ac.sampleRate * 0.25, ac.sampleRate);
  const nd = noiseBuf.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  return ac;
}
// Nota con timbre de campana suave: fundamental + armónicos que se apagan antes.
function bell(f, t, len, vol, bus) {
  for (const [mul, v, dec] of [[1, 1, 1], [2.01, 0.22, 0.4], [3.98, 0.05, 0.22]]) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sine'; o.frequency.value = f * mul;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol * v, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len * dec);
    o.connect(g).connect(bus || sfxBus);
    o.start(t); o.stop(t + len * dec + 0.05);
  }
}
// Gota: seno corto que cae un poco de tono, con un brillo suave encima. Redondo, sin clic.
function drop(t, f, vol, len) {
  len = len || 0.11;
  for (const [mul, v, l] of [[1, 1, 1], [2.5, 0.18, 0.45]]) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(f * mul * 1.32, t); o.frequency.exponentialRampToValueAtTime(f * mul, t + 0.03);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol * v, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len * l);
    o.connect(g).connect(sfxBus); o.start(t); o.stop(t + len * l + 0.03);
  }
}
// Toque de desplazamiento: golpecito grave y apagado (como una tecla de madera), sin barrido de tono ni brillo.
function tap(t, f, vol) {
  const o = ac.createOscillator(), g = ac.createGain(), lp = ac.createBiquadFilter();
  o.type = 'sine'; o.frequency.setValueAtTime(f * 1.06, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.02);
  lp.type = 'lowpass'; lp.frequency.value = 900;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
  o.connect(lp).connect(g).connect(sfxBus); o.start(t); o.stop(t + 0.12);
}
// Clic: un «tic» seco (ruido cortísimo filtrado) con un cuerpo tonal breve y un golpecito grave debajo. El de RB, un pelín más agudo
function click(t, r, vol) {
  const src = ac.createBufferSource(); src.buffer = noiseBuf;
  const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = r ? 4300 : 3700; bp.Q.value = 1.8;
  const g = ac.createGain(); g.gain.setValueAtTime(vol * 1.6, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.016);
  src.connect(bp).connect(g).connect(sfxBus); src.start(t); src.stop(t + 0.03);
  const o = ac.createOscillator(), og = ac.createGain(); o.type = 'sine';
  o.frequency.setValueAtTime(r ? 1960 : 1650, t); o.frequency.exponentialRampToValueAtTime(r ? 1560 : 1310, t + 0.03);
  og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(vol * 0.42, t + 0.002); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
  o.connect(og).connect(sfxBus); o.start(t); o.stop(t + 0.07);
  tap(t, r ? 196 : 175, vol * 0.55);
}
// LB/RB: un clic seco, como un botón de consola (RB un poco más agudo). Pasando secciones seguidas, más flojo
function tabSound(t, r, fast) { click(t, r, 0.1 * (fast ? 0.6 : 1)); }
let lastMove = 0, lastSwish = 0;
function sound(kind) {
  try {
    audio();
    const t = ac.currentTime + 0.005;
    switch (kind) {
      case 'move': {
        // Al mantener pulsado, más flojo para que no canse; un pelín distinto cada vez para que no suene a máquina.
        const fast = performance.now() - lastMove < 160; lastMove = performance.now();
        tap(t, 330 * (1 + (Math.random() - 0.5) * 0.02), fast ? 0.045 : 0.07);
        break;
      }
      case 'select': drop(t, 880, 0.09, 0.14); bell(1318.5, t + 0.04, 0.5, 0.035); break;
      case 'back': drop(t, 587.3, 0.09, 0.14); bell(880, t + 0.05, 0.4, 0.025); break;
      case 'tab': drop(t, 740, 0.08, 0.12); bell(1108.7, t + 0.03, 0.35, 0.02); break;
      case 'tabL': case 'tabR': {
        const fast = performance.now() - lastSwish < 220; lastSwish = performance.now();
        tabSound(t, kind === 'tabR', fast);
        break;
      }
      case 'toggle': drop(t, 987.8, 0.08, 0.12); break;
      case 'launch': [587.3, 740, 880, 1108.7, 1318.5].forEach((f, i) => bell(f, t + i * 0.07, 1.5, 0.04)); break;
      case 'start': [293.7, 440, 554.4, 659.3, 880].forEach((f, i) => bell(f, t + i * 0.11, 2.2, 0.032)); break;
      case 'wake': [440, 659.3, 880].forEach((f, i) => bell(f, t + 0.05 + i * 0.08, 1.4, 0.03)); break;   // (al volver del reposo: más corto)
      case 'error': drop(t, 392, 0.1, 0.16); drop(t + 0.12, 349.2, 0.09, 0.18); break;
    }
  } catch {}
}

// Música de fondo: ambiente cálido y lento (La menor / Do mayor), 62 pulsos por minuto.
// Todo con ondas suaves (seno), ataques lentos y registro medio-grave: nada de brillos ni agudos repentinos.
const hz = n => 440 * Math.pow(2, (n - 69) / 12);
const BEAT = 60 / 62, BAR = BEAT * 4;
const SONG = [ // [bajo, acorde] en notas MIDI
  [45, [57, 60, 64, 67]],   // La m7
  [41, [57, 60, 64, 65]],   // Fa maj7
  [48, [55, 59, 60, 64]],   // Do maj7
  [43, [55, 59, 62, 64]],   // Sol 6
  [38, [57, 60, 62, 65]],   // Re m7
  [41, [57, 60, 64, 65]],   // Fa maj7
  [40, [56, 59, 62, 64]],   // Mi 7
  [45, [57, 60, 64, 67]],   // La m7
];
const MEL = [60, 62, 64, 67, 69, 72];   // pentatónica de La menor, sin pasar de Do5
let music = { on: false, timer: null, bar: 0, next: 0, mel: 2 };
// Nota suave tipo "piano de fieltro": seno con un poquito de 2º armónico, ataque sin clic y caída lenta.
function soft(n, t, dur, vol) {
  const f = hz(n);
  for (const [mul, v] of [[1, 1], [2, 0.12]]) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sine'; o.frequency.value = f * mul;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol * v, t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur * (mul === 1 ? 1 : 0.4));
    o.connect(g).connect(musicBus); o.start(t); o.stop(t + dur + 0.05);
  }
}
function bass(n, t, dur, vel) {
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = 'sine'; o.frequency.value = hz(n);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.09 * vel, t + 0.06);
  g.gain.exponentialRampToValueAtTime(0.04 * vel, t + dur * 0.6); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(musicBus); o.start(t); o.stop(t + dur + 0.05);
}
function padChord(notes, t, dur) {
  const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.2; lp.frequency.value = 700;
  lp.connect(musicBus);
  for (const n of notes) for (const det of [-5, 5]) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sine'; o.frequency.value = hz(n); o.detune.value = det;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.006, t + 1.8);
    g.gain.setValueAtTime(0.006, t + dur); g.gain.linearRampToValueAtTime(0.0001, t + dur + 2.2);
    o.connect(g).connect(lp); o.start(t); o.stop(t + dur + 2.3);
  }
}
function musicBar(t, i) {
  const [b, v] = SONG[i % SONG.length];
  const intro = i < 2;
  padChord(v, t, BAR);
  // Arpegio lento y tranquilo con las notas del acorde (siempre el mismo dibujo, volumen parejo)
  const arp = [0, 2, 1, 3, 2, 1];
  arp.forEach((k, j) => soft(v[k], t + j * (BAR / 6) + (Math.random() - 0.5) * 0.015, BEAT * 2.4, 0.022));
  if (!intro) {
    bass(b, t, BEAT * 2.6, 1);
    bass(b + 7, t + 2 * BEAT, BEAT * 1.8, 0.6);
  }
  // Melodía: pocas notas, siempre a paso corto (sin saltos), en compases alternos
  if (i >= 4 && i % 2 === 1) {
    for (const at of [0.5, 1.5, 2.5].filter(() => Math.random() < 0.6)) {
      music.mel = Math.max(0, Math.min(MEL.length - 1, music.mel + (Math.random() < 0.5 ? -1 : 1)));
      soft(MEL[music.mel], t + at * BEAT, BEAT * 2, 0.018);
    }
  }
}
function musicTick() {
  if (acOff) { music.timer = setTimeout(musicTick, 1000); return; }   // (parado: ni una nota)
  if (music.next < ac.currentTime + 0.05) music.next = ac.currentTime + 0.15;
  musicBar(music.next, music.bar++);
  music.next += BAR;
  music.timer = setTimeout(musicTick, Math.max(50, (music.next - ac.currentTime - 0.6) * 1000));
}
let trSound = false;   // (hay un tráiler sonando con su sonido: la música se calla)
let launchingNow = null;   // (abriendo un juego: pantalla de "Abriendo…")
let starting = null;   // ({ key, until }: el juego que se está abriendo; hasta que se abre no se puede abrir otra vez)
function musicLevel() {
  if (!ac || !musicBus) return;
  // (12-12-2026, «mejora la fluidez») sin Playnido delante (jugando, otra ventana, en reposo), a los 5 s se para el sonido entero: con la música a cero
  // se seguía calculando igual, un 9 % de un núcleo. Al volver, o con cualquier sonido (audio), sigue donde estaba
  const away = !document.hasFocus() || document.hidden || resting;
  clearTimeout(musicLevel.t);
  if (!away) { acQ = 0; if (acOff) { acOff = false; ac.resume(); } } else if (acOff) return; else { const n = performance.now(); if (!acQ) acQ = n; if (n - acQ > 5000) { acOff = true; ac.suspend(); return; } musicLevel.t = setTimeout(musicLevel, 5100 - (n - acQ)); }
  const want = !away && running.size === 0 && !trSound && !launchingNow ? 0.4 : 0;
  musicBus.gain.cancelScheduledValues(ac.currentTime);
  musicBus.gain.setTargetAtTime(want, ac.currentTime, want ? 1.2 : 0.3);
}
function musicStart() {
  audio();
  if (!music.on) { music.on = true; musicTick(); }
  musicLevel();
}
window.addEventListener('focus', musicLevel);
window.addEventListener('blur', musicLevel);
document.addEventListener('visibilitychange', musicLevel);
setInterval(musicLevel, 2000);

// ---------- biblioteca: instalados + los que tienes en tus cuentas ----------
const pcLocalMin = g => Math.max(g.minutes || 0, Math.round(((pt[g.key] || {}).sec || 0) / 60));
// Los cálculos se guardan mientras no cambien los datos (juegos, horas o cuentas).
const memo = (fn) => { let k1, k2, k3, k4, v; return () => { if (k1 !== games || k2 !== pt || k3 !== accounts || k4 !== prefs) { k1 = games; k2 = pt; k3 = accounts; k4 = prefs; v = fn(); } return v; }; };
// Consolas que tienes (Ajustes > Mis consolas; sin elegir = todas) y juegos que has quitado ("No lo tengo")
// Consolas en tres grupos: PlayStation (PS5 y PS4), Xbox y Nintendo Switch. PS3 y PS Vita no salen.
const CON_GROUPS = [['ps', 'PlayStation'], ['xbox', 'Xbox'], ['switch', 'Nintendo Switch']];
const conGrp = p => /^ps[45]$/.test(p) ? 'ps' : p === 'xbox' || p === 'switch' ? p : null;
const myGroups = () => prefs.myCons2 || (prefs.myCons ? CON_GROUPS.map(g => g[0]).filter(g => prefs.myCons.some(p => conGrp(p) === g)) : CON_GROUPS.map(g => g[0]));
const conOn = p => { const g = conGrp(p); return !!g && myGroups().includes(g); };
// Marcas por juego (botón Options): 'playing' = lo estoy jugando, 'done' = ya me lo he pasado, 'hidden' = no lo tengo
const marks = () => { const m = Object.assign({}, prefs.marks || {}); for (const h of prefs.hidden || []) if (!m[h.k]) m[h.k] = { s: 'hidden', t: h.t }; return m; };
// (la de un juego sin instalar -own:steam:1- vale también instalado -steam:1- y al revés; en tu cuenta va sin «own:»: mkCanon)
const mkCanon = k => String(k).startsWith('own:') ? String(k).slice(4) : String(k);
const mkAlt = k => String(k).startsWith('own:') ? String(k).slice(4) : 'own:' + k;
// (solo para mirar: la misma mientras no cambien las listas; marks() da una copia nueva cada vez, para cambiarla)
let marksC = null, marksA, marksB;
const marksNow = () => { if (!marksC || marksA !== prefs.marks || marksB !== prefs.hidden) { marksA = prefs.marks; marksB = prefs.hidden; marksC = marks(); } return marksC; };
const markOf = k => { const m = marksNow(); return (m[k] || m[mkAlt(k)] || {}).s || null; };
const isHidden = k => markOf(k) === 'hidden';
const MARK_N = { playing: 'Jugando', done: 'Pasado', hidden: 'No lo tengo', watch: 'Seguimiento' };   // (watch: Tienda › Seguimiento)
// (sin programas que no son juegos: Lossless Scaling, Wallpaper Engine, MSI Afterburner...)
const lib = memo(() => { const l = libRaw(); return l && l.filter(g => !isApp(g)); });
function libRaw() {
  if (!games) return null;
  const out = games.map(g => ({ ...g, installed: true }));
  const has = new Set(out.map(g => g.store + ':' + g.id));
  // Steam: tus juegos y los del grupo familiar (compartidos contigo)
  const steamOwned = new Map([...((accounts.steam && accounts.steam.family) || []), ...((accounts.steam && accounts.steam.owned) || [])].map(o => [o.id, o]));
  const epicOwned = new Map(((accounts.epic && accounts.epic.owned) || []).map(o => [o.id, o]));
  // (12-12-2026, el usuario: «No sé por qué Fortnite no tiene icono») instalado, un juego de Epic tampoco traía imágenes (su manifiesto no
  // las tiene): las de tu cuenta de Epic, si lo tienes ahí
  for (const g of out) if (g.store === 'epic' && epicOwned.has(g.id)) { const o = epicOwned.get(g.id); g.minutes = Math.max(g.minutes || 0, o.minutes || 0); if (!g.tile && o.tile) g.tile = o.tile; if (!g.hero && o.hero) g.hero = o.hero; }
  for (const g of out) if (g.store === 'steam' && steamOwned.has(g.id)) { const o = steamOwned.get(g.id); g.minutes = Math.max(g.minutes || 0, o.minutes); g.last = Math.max(g.last || 0, o.last); }
  for (const o of steamOwned.values()) if (!has.has('steam:' + o.id)) out.push({ key: 'own:steam:' + o.id, store: 'steam', id: o.id, title: o.title, minutes: o.minutes, last: o.last, tile: o.tile || steamCap(o.id), hero: steamCap(o.id, 'library_hero'), installed: false, family: !!o.family });
  for (const o of (accounts.epic && accounts.epic.owned) || []) if (!has.has('epic:' + o.id)) out.push({ key: 'own:epic:' + o.id, store: 'epic', id: o.id, ns: o.ns, cat: o.cat, title: o.title, minutes: o.minutes || 0, tile: o.tile, hero: o.hero, installed: false });
  for (const o of (accounts.riot && accounts.riot.owned) || []) if (!has.has('riot:' + o.id)) out.push({ key: 'own:riot:' + o.id, store: 'riot', id: o.id, title: o.title, tile: o.tile, hero: o.hero, installed: false });
  for (const o of (accounts.gog && accounts.gog.owned) || []) if (!has.has('gog:' + o.id)) out.push({ key: 'own:gog:' + o.id, store: 'gog', id: o.id, title: o.title, tile: o.tile, hero: o.hero, url: o.url, installed: false });
  // (11-12-2026, el usuario: «Fortnite no sé por qué no tiene ni portada») los que su tienda no da con carátula (Fortnite, de Epic; los
  // instalados de Epic, EA, Ubisoft…): la que se encuentre por su nombre (artFill)
  const miss = [];
  for (const g of out) if (!g.tile && g.title && !isApp(g)) { const a = artFor(g.title); if (a) g.tile = a; else if (coverCache[g.title] === undefined) miss.push(g.title); }
  if (miss.length) setTimeout(() => artFill(miss), 0);
  return out;
}
const libMin = g => g.installed ? pcLocalMin(g) : (g.minutes || 0);
const libLast = g => Math.max(g.last || 0, (pt[g.key] || {}).last || 0);

// ---------- horas de todas las plataformas, unidas por juego ----------
// Apps de vídeo y música (no son juegos): no cuentan en las horas.
const APP_RX = /^(netflix|youtube( tv| kids)?|dazn|bein( sports)?( connect)?|spotify|prime video|amazon prime video|disney\+?|twitch|plex|apple tv\+?|apple music|crunchyroll|hbo( max)?|max(?= *$)|movistar( plus)?\+?|rakuten tv|filmin|mubi|skyshowtime|atresplayer|mitele|rtve play|pluto tv|tubi|deezer|hulu|paramount\+?|playstation video|media player|reproductor multimedia|tv & video|sharefactory|share factory studio|vlc|kodi|funimation)(?![a-z0-9])/i;
// Programas y utilidades que no son juegos (escalado, fondos, overlays, monitores, mandos, benchmarks...)
const TOOL_RX = /\b(lossless scaling|magpie|wallpaper engine|lively wallpaper|steamvr|steam vr|soundpad|voicemod|displayfusion|borderless gaming|msi afterburner|rivatuner|rtss|special k|reshade|fps monitor|fpsmonitor|hwinfo|hwmonitor|aida64|cpu-z|gpu-z|3dmark|pcmark|vrmark|furmark|heaven benchmark|superposition benchmark|ds4windows|steam controller|ps remote play|chiaki|xbox app|geforce experience|nvidia app|amd software|obs studio|streamlabs|discord|overwolf|playnite|launchbox|retroarch|virtual desktop|fpsvr|ovr toolkit|open broadcaster|groove music|aseprite|blender|krita|rpg maker|game ?maker|unity hub|unreal engine|vtube studio|veadotube|desktop mate|bongo cat|rain ?meter|crosshair ?x|crosshair v2|lossless)\b/i;
const isApp = g => !!(g && (g.app || (t => APP_RX.test(t) || TOOL_RX.test(t))(String(g.title || '').replace(/[™®©]/g, '').trim())));
const unified = memo(unifiedRaw);
function unifiedRaw() {
  const map = new Map();
  const add = (title, plat, min, last, img, pcKey) => {
    title = baseTitle(title);
    const k = norm(title) || title;
    if (!map.has(k)) map.set(k, { key: 'u:' + k, title, img: null, plats: {}, last: 0, pcKey: null });
    const e = map.get(k);
    if (pcKey) { if (!e.pcKey || title.length < e.title.length) e.title = title; e.pcKey = e.pcKey || pcKey; }
    else if (!e.pcKey && title.length < e.title.length) e.title = title;
    if (img && (!e.img || pcKey)) e.img = img;
    const cur = e.plats[plat];
    e.plats[plat] = cur == null ? min : (min == null ? cur : cur + min);
    if(!e.lastByPlatform)e.lastByPlatform={};
    e.lastByPlatform[plat]=Math.max(e.lastByPlatform[plat]||0,last||0);
    e.last = Math.max(e.last, last || 0);
  };
  for (const g of lib() || []) { const m = libMin(g); if (m > 0 && !isApp(g)) add(g.title, 'pc', m, libLast(g), g.tile, g.key); }
  for (const g of (accounts.psn && accounts.psn.games) || []) if (g.minutes > 0 && !isApp(g)) add(g.title, g.platform, g.minutes, g.last, g.img);
  for (const g of (accounts.xbox && accounts.xbox.games) || []) if (!isApp(g)) add(g.title, g.platform, g.minutes, g.last, g.img);
  for (const g of (accounts.nintendo && accounts.nintendo.games) || []) if (g.minutes > 0 && !isApp(g)) add(g.title, 'switch', g.minutes, g.last, g.img);
  const PSP = { PS5: 'ps5', PS4: 'ps4', PS3: 'ps3', PSVITA: 'vita' };
  for (const a of achievements()) if (a.cur > 0 && !map.has(norm(a.title))) add(a.title, a.kind === 'psn' ? (PSP[String(a.plat).toUpperCase()] || 'ps4') : a.kind === 'xbox' ? 'xbox' : 'pc', null, a.last, a.img);
  const list = [...map.values()];
  for (const e of list) e.total = Object.values(e.plats).reduce((a, b) => a + (b || 0), 0);
  return list.sort((a, b) => b.total - a.total || b.last - a.last);
}

// ---------- logros de todas las cuentas ----------
const achievements = memo(achievementsRaw);
function achievementsRaw() {
  const out = [];
  for (const t of (accounts.psn && accounts.psn.trophies) || []) {
    const e = t.earned || {}, d = t.defined || {};
    const cur = (e.bronze || 0) + (e.silver || 0) + (e.gold || 0) + (e.platinum || 0), total = (d.bronze || 0) + (d.silver || 0) + (d.gold || 0) + (d.platinum || 0);
    out.push({ key: 'psn:' + t.id, kind: 'psn', id: t.id, extra: t.service, title: t.title, img: t.img, plat: t.platform || 'PlayStation', pct: t.progress, cur, total, earned: e, defined: d, last: t.last });
  }
  for (const g of (accounts.xbox && accounts.xbox.games) || []) if (g.ach && g.ach.total)
    out.push({ key: 'xbox:' + g.titleId, kind: 'xbox', id: g.titleId, title: g.title, img: g.img, plat: 'Xbox', pct: g.ach.pct, cur: g.ach.cur, total: g.ach.total, gs: g.ach.gs, gsTotal: g.ach.gsTotal, last: g.last });
  for (const a of (accounts.steam && accounts.steam.ach) || [])
    out.push({ key: 'steam:' + a.id, kind: 'steam', id: a.id, title: a.title, img: steamCap(a.id), plat: 'Steam', pct: Math.round(a.cur / a.total * 100), cur: a.cur, total: a.total, last: 0 });
  // PSN a veces tiene dos listas de trofeos con el mismo nombre y consola (Fall Guys, Fortnite: la original y otra nueva).
  // Si una está vacía y la otra no, se queda la que tiene trofeos; si las dos tienen, se numeran.
  const groups = new Map();
  for (const x of out) { const k = norm(x.title) + '|' + x.plat; (groups.get(k) || groups.set(k, []).get(k)).push(x); }
  const res = [];
  for (const g of groups.values()) {
    const seen = new Set();
    let l = g.filter(x => { const k = x.cur + '|' + x.total; return !seen.has(k) && seen.add(k); });
    if (l.length > 1 && l.some(x => x.cur > 0)) l = l.filter(x => x.cur > 0);
    if (l.length > 1) { l.sort((a, b) => b.cur - a.cur); l.forEach((x, i) => { x.set = i + 1; }); }
    res.push(...l);
  }
  return res.sort((a, b) => b.last - a.last || b.pct - a.pct);
}
// Logros de un juego de Progreso: primero por nombre exacto; si no, por variantes del nombre
// ("EA SPORTS FIFA 23" = "FIFA 23", "Fall Guys: Ultimate Knockout" = "Fall Guys", "Apex Legends Trophies" = "Apex Legends"…).
// Dónde tienes ya un juego de la tienda: tiendas de PC (tuyo o del grupo familiar) y consolas en las que lo has jugado
function ownedWhere(id, title) {
  const n = norm(title), out = [];
  for (const g of lib() || []) if ((g.store === 'steam' && g.id === id) || (n && norm(g.title) === n)) {
    const s = g.family ? 'Steam (familia)' : STORE[g.store];
    if (s && !out.includes(s)) out.push(s);
  }
  const u = n && unified().find(e => norm(e.title) === n);
  if (u) for (const p of Object.keys(u.plats)) if (p !== 'pc' && PLAT[p] && !out.includes(PLAT[p].n)) out.push(PLAT[p].n);
  return out;
}
// Juegos de consola (PlayStation, Xbox, Switch): salen también en Juegos. Los que tienes en PC y en consola salen una vez
// (la ficha de PC) y al jugar se pregunta dónde.
const CONSOLE_PLATS = ['ps5', 'ps4', 'ps3', 'vita', 'xbox', 'switch'];
const mainCon = e => CONSOLE_PLATS.filter(p => p in e.plats && conOn(p)).sort((a, b) => (e.plats[b] || 0) - (e.plats[a] || 0))[0] || null;
// La biblioteca fusiona ediciones de PC y consola. En Consola sólo cuentan las partidas de las plataformas visibles.
const consoleGames=memo(()=>unified().filter(e=>mainCon(e)&&!isHidden('cg:'+e.key)).map(e=>consoleRecord(e,'all')));
const consoleOnly=memo(()=>{
  const pcNames=new Set((lib()||[]).map(g=>norm(g.title)));
  return consoleGames().filter(e=>!e.pcKey&&!pcNames.has(norm(e.title)));
});
// ¿Ese juego de PC lo tienes también en consola? (lo has jugado en alguna)
// Capturadora: quien no tiene no ve la pestaña Consola ni las opciones de jugar en la consola desde el PC
// (sus juegos de consola, horas, logros y amigos salen igual). Se pregunta al abrir Playnido por primera vez.
const capOn = () => prefs.capture === true;
// Remote Play (PS5 y Xbox Series): la consola por la red, sin capturadora. Lo mismo que con la capturadora (imagen mejorada,
// menú del botón central, perfiles…), solo que la imagen llega por la red. Cada uno es un icono de la pestaña Consola.
let rpInfo = null;   // { ps5: { available, paired, nick, host }, xbox: { available } }
// (el usuario: «si he puesto que no tengo Xbox o Play, quita la opción del Remote de esa consola») solo las de Mis consolas
const rpOwned = k => myGroups().includes(k === 'ps5' ? 'ps' : 'xbox');
const rpOn = k => !!(prefs.rp && prefs.rp[k]) && rpOwned(k);
const rpAny = () => rpOn('ps5') || rpOn('xbox');
const conOK = () => capOn() || rpAny();   // (alguna forma de jugar a la consola desde el PC)
const SRC = {
  cap: { n: 'Capturadora', kicker: 'Capturadora', icon: 'tv', sub: 'Por HDMI, casi sin retraso' },
  ps5: { n: 'Remote Play · PS5', kicker: 'Remote Play · PS5', icon: 'wifi', sub: 'Por la red de casa' },
  xbox: { n: 'Remote Play · Xbox', kicker: 'Remote Play · Xbox Series', icon: 'wifi', sub: 'Por la red de casa' },
};
// Con qué se puede jugar a un juego de esa consola: la capturadora vale para todas; Remote Play, para la suya
function srcsFor(cp) {
  const L = [];
  if (capOn() && !(ceInfo && !ceInfo.path)) L.push('cap');
  if ((cp === 'ps5' || cp === 'ps4' || !cp) && rpOn('ps5')) L.push('ps5');
  if ((cp === 'xbox' || !cp) && rpOn('xbox')) L.push('xbox');
  return L;
}
const srcList = () => srcsFor(null);
// (el usuario: "si tengo puesto que no tengo capturadora, que dé la opción de jugar con Remote Play al pulsar en los juegos") los de
// PlayStation y Xbox sin ninguna forma de jugar preparada: se ofrece Remote Play (se prepara en el momento, como en Ajustes)
const rpFor = cp => cp === 'ps5' || cp === 'ps4' ? 'ps5' : cp === 'xbox' ? 'xbox' : null;
const rpOffer = cp => !srcsFor(cp).length && !capOn() && !!rpFor(cp) && !prefs.rpHide && rpOwned(rpFor(cp)) && !(ceInfo && !ceInfo.path);
const canPlayCon = cp => srcsFor(cp).length > 0 || rpOffer(cp);
const ceLive = m => !!(ceInfo && ceInfo.running && (ceInfo.mode || 'cap') === m);
const tabList = () => TABS.filter(t => (t[0] !== 'consola' || conOK()) && (t[0] !== 'energia' || !desk()));   // (Apagar, solo en modo consola)
// Primer paso de la configuración: qué consolas tienes (se puede cambiar en Ajustes → Mis consolas)
// Los pasos que faltaban al abrir Playnido (consolas, capturadora, cuentas): para poner «Configuración 2 de 3»
let setupSteps = [];
const stepLabel = k => { const i = setupSteps.indexOf(k); return setupSteps.length > 1 && i >= 0 ? ` · Configuración ${i + 1} de ${setupSteps.length}` : ''; };
function consSetup() {
  const mine = myGroups();
  overlay(`<div class="kicker" data-setup>${I('compass')} Primeros pasos${stepLabel('cons')}</div><h2>¿Qué consolas tienes?</h2>
    <p>Así solo ves lo tuyo. Lo de otras consolas no se pierde: sus horas y logros siguen en <b>Progreso</b>.</p>
    <div class="actions pick">${CON_GROUPS.map(([g, nm]) => { const on = mine.includes(g); return btn(nm, 'setupCon|' + g, on, on ? 'check' : 'plus'); }).join('')}</div>
    <div class="actions pick">${btn(prefs.capture === undefined || !prefs.accAsked ? 'Siguiente' : 'Listo', 'setupConOk', 0, 'chevron-right')}</div>
    <p class="muted">${mine.length ? '' : 'Sin ninguna marcada, Playnido será solo de PC. '}Se cambia cuando quieras en <b>Ajustes</b>.</p>`);
}
function firstSetup() {
  if (setupSteps.includes('lang') && !prefs.langAsked) langSetup();
  else if (setupSteps.includes('region') && !prefs.regionAsked) regionSetup();
  else if (!prefs.uiAsked && !ui.forced) modeSetup(); else if (!prefs.bootAsked) bootSetup(); else if (!prefs.consAsked) consSetup(); else if (prefs.capture === undefined) capSetup(); else if (!prefs.accAsked) accSetup(); else return false;
  return true;
}
// Primeros pasos, lo primero: el idioma (en los dos, para que se entienda sea cual sea el de Windows)
function langSetup() {
  const cur = i18n.lang();
  overlay(`<div class="kicker" data-setup data-noi18n>${I('languages')} Idioma · Language${stepLabel('lang')}</div><h2 data-noi18n>Elige tu idioma · Choose your language</h2>
    <div class="modePick" data-noi18n>${LANGS.map(([v, n, sub]) => `<button class="modeCard f ${cur === v ? 'on' : ''}" data-act="setupLang|${v}">${I('globe')}<b>${n}</b><span>${sub}</span></button>`).join('')}</div>
    <p class="muted" data-noi18n>Se cambia cuando quieras en Ajustes · You can change it anytime in Settings</p>`);
  const b = document.querySelector(`#ov [data-act="setupLang|${cur}"]`) || document.querySelector('[data-act="setupLang|' + cur + '"]'); b && b.focus();
}
// ---------- actualizaciones (lib/updater.js) ----------
// (el usuario: «un actualizador automático: que si hay update te avise y en Ajustes haya un sitio para buscar actualizaciones»)
const upd = { version: '', info: null, checking: false, prog: null, err: null };
function updTxt() {
  const p = upd.prog;
  if (p) return p.stage === 'download' ? `Descargando… ${p.pct} %` : p.stage === 'restart' ? 'Listo: Playnido se reinicia…' : 'Instalando…';
  if (upd.err) return `No se ha podido: ${upd.err}`;
  if (upd.checking) return 'Buscando…';
  const i = upd.info;
  if (!i) return 'Pulsa «Buscar actualizaciones» para mirar si hay una versión nueva.';
  return i.available && i.otra ? `Hay una actualización de Playnido ${esc(i.current)} con arreglos.` : i.available ? `Hay una versión nueva: <b>Playnido ${esc(i.latest)}</b> (tienes la ${esc(i.current)}).` : `Tienes la última versión (Playnido ${esc(i.current)}).`;
}
function updHero() {
  const i = upd.info, busyU = upd.checking || !!upd.prog;
  return `<div class="kicker">Ajustes</div><h1>Buscar actualizaciones</h1><p class="info">Tienes Playnido ${esc(upd.version)}. Playnido mira solo si hay versiones nuevas y te avisa; tus cuentas, ajustes y horas se quedan como están.</p>
    <p class="info" id="updTxt">${updTxt()}</p>
    <div class="actions">${i && i.available ? btn('Actualizar ahora', busyU ? 'noop' : 'updGo', 1, 'download') : ''}${btn('Buscar actualizaciones', busyU ? 'noop' : 'updCheck', !(i && i.available), 'refresh-cw')}</div>`;
}
const updRefresh = () => { const e = $('updTxt'); if (e) e.innerHTML = updTxt(); else if (tab === 'ajustes' && lastKey.ajustes === 'update') hero('update'); };
function updOv() {
  const i = upd.info; if (!i) return;
  overlay(`<div class="kicker">${I('refresh-cw')} Actualización</div><h2>${i.otra ? `Actualización de Playnido ${esc(i.latest)}` : `Ya está aquí Playnido ${esc(i.latest)}`}</h2>
    <p>${i.otra ? 'Trae arreglos.' : `Tienes la ${esc(i.current)}.`} Se descarga, se instala y Playnido se vuelve a abrir solo, en un minuto. Tus cuentas, ajustes y horas se quedan como están.</p>
    <p class="muted" id="updOvTxt"></p>
    <div class="actions wrap pick">${btn('Actualizar ahora', 'updGo|ov', 1, 'download')}${btn('Más tarde', 'updLater', 0, 'clock')}</div>
    <p class="muted">También en <b>Ajustes › Buscar actualizaciones</b>.</p>`);
}
// Primeros pasos, después del idioma: la región (de qué país son las tiendas y qué claves salen)
function regionSetup() {
  const cur = regionInfo.cur;
  overlay(`<div class="kicker" data-setup>${I('globe')} Primeros pasos${stepLabel('region')}</div><h2>¿Desde qué país juegas?</h2>
    <p>Para ver los precios de las tiendas de tu país y solo las claves que puedes canjear allí.</p>
    <div class="actions wrap pick regionList" data-noi18n>${regionList().map(r => btn(esc(r.n), 'setupRegion|' + r.cc, cur === r.cc, cur === r.cc ? 'check' : 'globe')).join('')}</div>
    <p class="muted">Se cambia cuando quieras en <b>Ajustes › Región</b>.</p>`);
  const b = document.querySelector(`#ov [data-act="setupRegion|${cur}"]`); b && b.focus();
}
// Primeros pasos: cómo quieres usar Playnido (consola o escritorio) y qué pasa al encender el PC
// (el usuario: «si seleccionamos modo consola, que recomiende reiniciar el PC para que funcione todo bien») el modo consola cambia cómo
// arranca Windows y quién se queda el mando: con un reinicio todo queda en su sitio. En los primeros pasos, al acabarlos.
let rebootLater = false;
function rebootHint() {
  rebootLater = false;
  overlay(`<div class="kicker">${I('gamepad-2')} Modo consola</div><h2>Te recomendamos reiniciar el PC</h2>
    <p>Así el modo consola funciona bien desde el principio: Playnido se abre al encender y el mando responde en todo.</p>
    <div class="actions pick">${btn('Reiniciar ahora', 'pwGo|reiniciar', 1, 'rotate-ccw')}${btn('Más tarde', 'close', 0, 'clock')}</div>
    <p class="muted">Guarda antes lo que tengas abierto.</p>`);
  // (empieza en «Más tarde»: con una pulsación de más -la de activar el ajuste- no se reinicia el PC)
  const b = $('panel').querySelector('[data-act="close"]'); b && b.focus();
}
function modeSetup() {
  overlay(`<div class="kicker" data-setup>${I('compass')} Primeros pasos${stepLabel('modo')}</div><h2>¿Dónde vas a jugar?</h2>
    <div class="modePick">
      <button class="modeCard f ${desk() || ui.anchor === false ? '' : 'on'}" data-act="setupUi|consola">${I('gamepad-2')}<b>Modo consola</b><span>En la tele, desde el sofá y con el mando. El PC funciona como una consola.</span></button>
      <button class="modeCard f ${!desk() && ui.anchor === false ? 'on' : ''}" data-act="setupUi|libre">${I('app-window')}<b>Consola, como una app</b><span>Con el mando y a pantalla completa, pero sin tomar el PC: no se abre con Windows, no esconde la barra de tareas ni otras ventanas, y sales cuando quieras.</span></button>
      <button class="modeCard f ${desk() ? 'on' : ''}" data-act="setupUi|escritorio">${I('monitor')}<b>Modo escritorio</b><span>En el monitor, con ratón y teclado. Tu biblioteca en una ventana, con filtros y búsqueda.</span></button>
    </div>
    <p class="muted">Se cambia cuando quieras en <b>Ajustes</b>.</p>`);
}
function bootSetup() {
  const cur = startInfo.mode, shellOk = !desk();
  overlay(`<div class="kicker" data-setup>${I('power')} Primeros pasos${stepLabel('inicio')}</div><h2>¿Y al encender el PC?</h2>
    <div class="modePick">
      ${shellOk ? `<button class="modeCard f ${cur === 'consola' ? 'on' : ''}" data-act="setupBoot|consola">${I('gamepad-2')}<b>Modo consola</b><em class="rec">Recomendado</em><span>El PC arranca directamente en Playnido, como una consola: sin escritorio ni barra de tareas.</span></button>` : ''}
      <button class="modeCard f ${cur === 'sesion' ? 'on' : ''}" data-act="setupBoot|sesion">${I('monitor')}<b>Con el escritorio</b><span>Se enciende Windows normal y Playnido se abre encima (el escritorio se ve un momento).</span></button>
      <button class="modeCard f ${cur === 'no' || !cur ? 'on' : ''}" data-act="setupBoot|no">${I('power-off')}<b>Nada</b><span>Playnido no se abre solo: lo abres tú.</span></button>
    </div>
    <p class="muted">${shellOk ? 'Sin escritorio, el PC arranca directamente en Playnido. Si necesitas Windows, está en <b>Apagar › Volver a Windows</b>.' : ''}Se cambia cuando quieras en <b>Ajustes</b>.</p>`);
}
// Último paso: iniciar sesión en tus cuentas (Xbox no, porque pide una clave: se hace en Cuentas)
function accSetup() {
  const ids = Object.keys(ACC_INFO).filter(k => k !== 'xbox');
  overlay(`<div class="kicker" data-setup data-acc>${I('compass')} Primeros pasos${stepLabel('acc')}</div><h2>Trae tus juegos</h2>
    <p>Entra en las tiendas y consolas que uses y aparecerá todo: lo instalado y lo que no, tus horas, tus logros y tus amigos.</p>
    <div class="actions pick">${ids.map(k => { const a = ACC_INFO[k], s = accounts[k];
      return btn(esc(a.n) + (busy[k] ? ' <small>conectando…</small>' : s ? ` <small>${esc(s.user || 'conectada')}</small>` : ''), s || busy[k] ? 'noop' : 'connect|' + k, !!s, s ? 'check' : 'log-in'); }).join('')}</div>
    <div class="actions pick">${btn('Listo', 'accDone', 0, 'chevron-right')}</div>
    <p class="muted">No hace falta hacerlo todo ahora: lo tienes siempre en la pestaña <b>Cuentas</b>. Xbox va allí, porque pide una clave.</p>`);
}
// (el usuario: «al iniciar sesión en una cuenta al abrir por primera vez la app se salta el resto de cuentas») al conectar una se
// cerraba el paso y se seguía: ahora, al volver del inicio de sesión (o de cancelarlo), se vuelve a la lista de cuentas
let accInSetup = false;
function accSetupBack() {
  if (!accInSetup || prefs.accAsked || $('ov').classList.contains('show')) return;
  accSetup();
}
// (al conectar una cuenta con el paso abierto, se repinta sin perder el botón elegido)
function accSetupRefresh() {
  if (!$('ov').classList.contains('show') || !$('panel').querySelector('[data-acc]')) return;
  const was = document.activeElement && document.activeElement.dataset.act;
  ovStack.pop(); accSetup();
  const b = [...$('panel').querySelectorAll('.f')].find(e => e.dataset.act === was); b && b.focus();
}
// Formato de vídeo y audio de la capturadora (lo demás, como la generación de fotogramas, se ajusta en Consolenido)
const SIZE_N = { '3840x2160': '4K', '2560x1440': '1440p', '1920x1080': '1080p', '1280x720': '720p' };
function capCfgHtml() {
  const c = ceInfo && ceInfo.cap; if (!c) return '';
  const opt = (kind, v, label, on) => btn(label, `capV|${kind}|${v}`, on, on ? 'check' : 'plus');
  // (solo lo que TU capturadora da a 59,94-60 fps en esa resolución, como el asistente de Playnido Capture: lo que no, ni sale; el
  // recomendado, el que eligió el asistente. Sin leer aún -no se ha abierto nunca-: las de siempre, y si una no la da se usa la más parecida)
  const sizes = c.sizes || [], pixes = c.pixes || [], pix = c.pix || '';
  const PIX_N = { yuyv422: ['YUY2', 'más color'], nv12: ['NV12', 'menos carga'], bgr24: ['RGB24', ''], uyvy422: ['UYVY', ''], mjpeg: ['MJPEG', 'comprimido'] };
  const pixLabel = v => { const [n, d] = PIX_N[v] || [v ? esc(v) : 'Automático', '']; const t = v && v === c.rec ? 'recomendado' : d; return n + (t ? ` <small>(${t})</small>` : ''); };
  const pixOpts = [...pixes];
  if (!pixOpts.includes(pix)) pixOpts.push(pix);
  return `<div class="cfgGroup"><div class="cfgLab">${I('monitor')} Resolución de la captura</div><div class="actions cfg">${sizes.map(z => opt('size', z, `${SIZE_N[z] || z} <small>${z.replace('x', '×')}</small>`, z === c.size)).join('')}</div>${c.known ? '' : '<p class="info muted">Aún no se sabe qué da tu capturadora: si eliges una que no da, Playnido Capture usa la más parecida.</p>'}</div>
    <div class="cfgGroup"><div class="cfgLab">${I('layers')} Formato de color</div><div class="actions cfg">${pixOpts.map(v => opt('pix', v, pixLabel(v), v === pix)).join('')}</div></div>
    <div class="cfgGroup"><div class="cfgLab">${I('volume-2')} Sonido de la consola</div><div class="actions cfg">${opt('audio', 'cap', 'Por la capturadora', c.audio === 'cap')}${opt('audio', 'off', 'Sin sonido <small>(lo oyes por la tele o los cascos del mando)</small>', c.audio === 'off')}</div></div>`;
}
// (10-12-2026, el usuario: «Solo de Playnido») Neural Rendering ya no va con Playnido: ni se ofrece en Ajustes › Capturadora ni en los
// primeros pasos. A quien lo tenía se le dice una sola vez, cuando Playnido quita sus piezas de la carpeta de la capturadora o lo apaga
// (main.js capPatch / nrOffOnce: prefs.nrQuitado 1 = por decir, 2 = ya dicho); nunca jugando ni encima de otra ventana: entonces, más tarde
function nrNotice() {
  if (prefs.nrQuitado !== 1) return;
  if (document.body.classList.contains('dormant') || $('ov').classList.contains('show') || gameOpen()) { clearTimeout(nrNotice.t); nrNotice.t = setTimeout(nrNotice, 20000); return; }
  prefs.nrQuitado = 2; api.prefs({ nrQuitado: 2 }).catch(() => {});
  overlay(`<div class="kicker">${I('tv')} Capturadora</div><h2>Neural Rendering</h2>
    <p>Se ha quitado Neural Rendering: usaba una DLL de NVIDIA que no se puede usar fuera de sus juegos.</p>
    <p class="muted">Todo lo demás de la capturadora funciona igual.</p>
    <div class="actions">${btn('Entendido', 'close', 1, 'check')}</div>`);
}
let capFirst = false;
let capHoldOk = false;   // («Jugar sin cerrar»: no se vuelve a preguntar por los programas con la capturadora hasta cerrar Playnido)
function capSetup() {
  overlay(`<div class="kicker" data-setup>${I('compass')} Primeros pasos${stepLabel('cap')}</div><h2>¿Tienes capturadora?</h2>
    <p>Con una capturadora, tu <b>PlayStation</b>, <b>Switch</b> o <b>Xbox</b> se juega aquí mismo, a pantalla completa y con la imagen afinada por la gráfica del PC.</p>
    <p>¿No tienes? La <b>PS5</b> y la <b>Xbox Series</b> también llegan por la red de casa con <b>Remote Play</b>. Y si nada de esto te interesa, no pasa nada: tus juegos de consola, horas y logros se siguen viendo.</p>
    <div class="actions pick">${btn('Sí, tengo capturadora', 'capSet|1', 1, 'tv')}${btn('No, prefiero Remote Play', 'capSet|rp', 0, 'wifi')}${btn('No, solo quiero ver mis juegos', 'capSet|0', 0, 'power-off')}</div>
    ${rpOfferHtml()}
    <p class="muted">Se cambia cuando quieras en <b>Ajustes</b>.</p>`);
}
// (13-12-2026, el usuario: «donde pregunta si tengo capturadora pon también que pueda desactivar que me salga la opción de shareplay») la de
// Remote Play: al pulsar un juego de consola -«¿Con qué la abres?»- y su tarjeta en Consola. Lo mismo que Ajustes › Remote Play › Quitar
// (prefs.rpHide); se vuelve a poner aquí, en Ajustes › Capturadora o en Ajustes › Remote Play
const rpOfferHtml = () => `<div class="actions" style="margin-top:1.6vh">${btn(prefs.rpHide ? 'Ofrecer Remote Play: No' : 'Ofrecer Remote Play: Sí', 'rpOffer', 0, prefs.rpHide ? 'eye-off' : 'wifi')}</div>`;
function capStep2() {
  if (ceInfo && ceInfo.path) overlay(`<div class="kicker" data-setup>${I('circle-check')} Configuración · Capturadora</div><h2>Capturadora lista</h2>
    <p>${ceInfo.cap && ceInfo.cap.device ? `Encontrada: <b>${esc(ceInfo.cap.device)}</b>. ` : ''}Si no sabes qué tocar, déjalo así: ya viene bien puesto.</p>
    ${capCfgHtml()}
    <div class="actions pick">${btn(prefs.accAsked ? 'Listo' : 'Siguiente', 'capDone', 1, prefs.accAsked ? 'play' : 'chevron-right')}</div>
    <p class="muted">FPS, HDR y generación de fotogramas se ajustan con la consola abierta, desde su menú.</p>`);
  else capInstallRun(true);
}
// Playnido Capture (el programa de la capturadora): viene con Playnido, pero se descarga e instala solo al decir que tienes capturadora
// (lib/capinstall.js, una vez; capTamTxt: lo que se baja y lo que ocupa, que no es lo mismo). En los primeros pasos, en su ventana; en Ajustes, en la ficha de la capturadora.
let capInst = null;
// (12-12-2026, el usuario: «pone que va a instalar 600 MB y luego descarga 300») siempre las dos cifras (capinstall.TAM)
const capTamTxt = () => ceInfo && ceInfo.tam ? `Se instala solo, una vez: descarga unos ${ceInfo.tam.baja} MB y ocupa unos ${ceInfo.tam.ocupa} MB.` : 'Se instala solo, una vez.';
// (el usuario: «el fallo de la app de la capturadora era por el antivirus, cerrarlo lo ha solucionado») cómo permitir solo este programa en el
// antivirus que esté puesto (av: { n, def }, de main.js capAviso). Nunca se dice que se cierre ni se desactive
const capAvHtml = av => `<p class="info">Pasa con programas nuevos que aún no conoce. ${av.def ? 'Abre el historial de protección de Windows, busca Consolenido (ConsoleEnhancer.exe) y elige Permitir o Restaurar.'
  : `Abre ${av.n ? `<b data-noi18n>${esc(av.n)}</b>` : 'tu antivirus'}, busca Consolenido (ConsoleEnhancer.exe) en su cuarentena o en su historial, restáuralo y permite solo ese archivo.`}</p>
  <p class="info">Después, pulsa Reintentar. No hace falta cerrar ni desactivar el antivirus, y Playnido no cambia nada en él.</p>`;
const capInstTxt = () => !capInst ? '' : capInst.av ? esc(capInst.error) : capInst.error ? `No se ha podido instalar: ${esc(capInst.error)}${capInst.auto ? ' · se vuelve a probar sola' : ''}`
  : capInst.stage === 'install' ? 'Instalando…' : `${capInst.comps ? 'Terminando de instalarse (XeSS y FSR)… ' : capInst.auto ? 'Se está instalando sola (viene con Playnido)… ' : 'Descargando… '}${capInst.pct || 0} %${capInst.mb ? ` de ${capInst.mb} MB` : ''}`;
// (12-12-2026, el usuario: «me da la sensación de que no se descarga o algo») lo que le falta a Playnido Capture (XeSS y FSR), bajándose: cuánto
// lleva o por qué no va, en Ajustes › Capturadora y donde se activa «Mejorar imagen»
const capCompsHtml = () => !capInst || !capInst.comps ? '' : `<p class="info ${capInst.error ? 'accWarn' : 'accOk'}">${I(capInst.error ? 'triangle-alert' : 'download')}<span id="capInstPct">${capInstTxt()}</span></p>${capInst.error ? `<div class="actions">${btn('Reintentar', 'capInst', 0, 'refresh-cw')}</div>` : ''}`;
// (12-12-2026, el usuario, en su otro PC: «pone para instalar en Ajustes», «falta el programa de la consola») por qué no está y qué hacer: en
// Ajustes › Capturadora -también sin capturadora: Mejorar imagen y Remote Play lo usan- y en la pestaña Consola
const capFaltaHtml = () => !ceInfo || ceInfo.path ? '' : `<p class="info ${capInst && capInst.error ? 'accWarn' : ''}">${capInst ? `${I(capInst.error ? 'triangle-alert' : 'download')}<b id="capInstPct">${capInstTxt()}</b>` : 'Falta instalar <b>Playnido Capture</b>, el programa que pone tu consola en pantalla. ' + capTamTxt()}</p>${capInst && capInst.av ? capAvHtml(capInst.av) : ''}`;
const capFaltaBtns = main => !ceInfo || ceInfo.path || (capInst && !capInst.error) ? '' : btn(capInst ? 'Reintentar' : 'Instalar', 'capInst', main, capInst ? 'refresh-cw' : 'download') + (capInst && capInst.av ? btn(capInst.av.def ? 'Abrir el historial de protección' : 'Abrir Seguridad de Windows', 'capHist', 0, 'shield-alert') : '');
function capInstOv() {
  overlay(`<div class="kicker" data-setup>${I('download')} Configuración · Capturadora</div><h2>Instalando Playnido Capture</h2>
    <p>El programa que pone tu consola en pantalla. ${capTamTxt()}</p>
    <p class="info"><b id="capInstPct">${capInstTxt()}</b></p>${capInst && capInst.av ? capAvHtml(capInst.av) : ''}
    <div class="actions pick">${capInst && capInst.error ? btn('Reintentar', 'capInst|setup', 1, 'refresh-cw') : ''}${btn(capInst && capInst.error ? 'Más tarde' : 'Seguir mientras se instala', 'capDone', !(capInst && capInst.error), 'chevron-right')}</div>`);
}
async function capInstallRun(inSetup) {
  if (capInst && !capInst.error) { if (inSetup) capInstOv(); return; }
  capInst = { pct: 0, stage: 'download', comps: !!(capInst && capInst.comps) };
  if (inSetup) capInstOv(); else if (tab === 'ajustes') hero('capture'); else if (tab === 'apps') hero(lastKey.apps);
  const r = await api.capInstall();
  if (r && r.error) { capInst = capInst || {}; capInst.error = r.error; capInst.av = r.av || null; sound('error'); loadCe(); }
  else { capInst = null; await loadCe(); toast('Capturadora lista'); }
  const ovOpen = $('ov').classList.contains('show') && $('panel').querySelector('#capInstPct');
  // (la instalación tarda minutos: si mientras tanto te has ido a otra opción de Ajustes, no se te cambia la ficha)
  if (ovOpen) { ovStack.pop(); capStep2(); } else if (tab === 'ajustes') render();
}
api.on('capInstall', p => {
  if (p && p.stage === 'done') { capInst = null; loadCe().then(() => { if (tab === 'consola' && !$('ov').classList.contains('show')) render(); }); if (tab === 'ajustes') render(); else if (p.comps && tab === 'apps' && !$('ov').classList.contains('show')) hero(lastKey.apps); return; }
  const fresh = !capInst;
  if (p && p.stage === 'auto-error') { capInst = { error: p.error || 'sin conexión', auto: true, comps: !!p.comps, av: p.av || null }; if (!p.comps) loadCe().then(() => { if ($('ov').classList.contains('show')) return; if (tab === 'consola') render(); else if (tab === 'ajustes' && lastKey.ajustes === 'capture') hero('capture'); }); }
  else { if (!capInst || capInst.error) capInst = { auto: true }; Object.assign(capInst, p); }
  const e = document.getElementById('capInstPct');
  if (e) e.textContent = capInstTxt();
  else if ((fresh || (p && p.stage === 'auto-error')) && tab === 'ajustes' && lastKey.ajustes === 'capture') hero('capture');   // (antes decía «Falta instalar» hasta volver a entrar)
});
// (los de consola, por su juego de PC y por su nombre: buscarlos uno a uno para cada juego de la biblioteca era lo que más tardaba al pintarla)
const consoleIx = memo(() => { const u = new Map(), pc = new Map(), nm = new Map(); for (const x of unified()) { if (x.pcKey && !u.has(x.pcKey)) u.set(x.pcKey, x); if (!mainCon(x)) continue; if (x.pcKey && !pc.has(x.pcKey)) pc.set(x.pcKey, x); const n = norm(x.title); if (!nm.has(n)) nm.set(n, x); } return { u, pc, nm }; });
function consoleOf(g) {
  const X = consoleIx(), e = X.pc.get(g.key) || X.nm.get(norm(g.title));
  return e ? { e, cp: mainCon(e) } : null;
}
function askConsole(title, cp, img) {
  if (ceInfo && !ceInfo.path) { sound('error'); toast('La consola no está disponible en este PC'); return; }
  const L = srcsFor(cp);
  if (!L.length && rpOffer(cp)) {
    const m = rpFor(cp);
    conPick = { title, img };
    overlay(`<div class="kicker">${I('wifi')} Remote Play</div><h2>${esc(title)}</h2>
      <p>Sin capturadora, puedes jugar con Remote Play: la ${m === 'ps5' ? 'PS5' : 'Xbox'} por la red de casa, con el mismo mando. Se prepara una vez; después, el juego se elige desde la consola.</p>
      <div class="actions pick">${btn('Usar Remote Play', 'rpAdd|' + m, 1, 'wifi')}${btn('Cancelar', 'close', 0)}</div>`);
    return;
  }
  if (!L.length) { sound('error'); toast(cp === 'switch' ? 'Para jugar a la Switch en el PC hace falta una capturadora' : 'Activa la capturadora o Remote Play en Ajustes'); return; }
  conPick = { title, img };
  overlay(`<div class="kicker">${I('gamepad-2')} Jugar en la consola</div><h2>${esc(title)}</h2>
    <p>${L.length > 1 ? '¿Con qué la abres?' : L[0] === 'cap' ? 'Se abre la consola con la capturadora.' : `Se conecta con la ${L[0] === 'ps5' ? 'PS5' : 'Xbox'} por Remote Play.`} El juego se elige desde la consola.</p>
    <div class="actions pick">${L.map((m, i) => btn(L.length > 1 ? SRC[m].n : 'Jugar', 'cePlay|' + m, !i, SRC[m].icon)).join('')}${btn('Cancelar', 'close', 0)}</div>`);
}
let conPick = null;   // (el juego elegido: su imagen de fondo en la pantalla de «Abriendo la consola…»)
function askWhere(g, con) {
  conPick = { title: g.title, img: g.hero || g.tile };
  overlay(`<div class="kicker">¿Dónde quieres jugar?</div><h2>${esc(g.title)}</h2>
    <p>Lo tienes en PC y en ${PLAT[con.cp].n}.</p>
    <div class="actions pick">${btn('En el PC', 'launch|' + g.key, 1, 'monitor')}${srcsFor(con.cp).map(m => btn(`${PLAT[con.cp].n} · ${m === 'cap' ? 'capturadora' : 'Remote Play'}`, 'cePlay|' + m, 0, SRC[m].icon)).join('')}${btn('Cancelar', 'close', 0)}</div>`);
}


function playedTime(minutes){
  const n=Math.max(0,Math.round(Number(minutes)||0));
  return n<60?`${n} min`:`${Math.floor(n/60)} h${n%60?' '+n%60+' min':''}`;
}
function progressData(list) {
  const sums=new Map();
  let completed=0;
  for(const entry of list){
    if(allAchievements(entry))completed++;
    for(const [key,min] of Object.entries(entry.plats))if(+min>0)sums.set(key,(sums.get(key)||0)+Number(min));
  }
  const rows=[...sums].sort((a,b)=>b[1]-a[1]);
  return {rows, time:rows.reduce((n,[,min])=>n+min,0), played:list.length, completed,
    earned:achievements().reduce((n,a)=>n+(Number(a.cur)||0),0)};
}
const totalsByPlatform=memo(()=>progressData(unified()));
function progressHeader(){
  const {time,played,completed,earned}=totalsByPlatform();
  if(!played)return '';
  const stat=(icon,n,label)=>`<span><b>${n}</b><small>${I(icon)}<span>${label}</span></small></span>`;
  return `<div class="recordTotals">${stat('clock',playedTime(time),'Tiempo jugado')}${stat('library',played,'Juegos')}${stat('trophy',earned,'Logros')}${stat('circle-check',completed,'Completados')}</div>`;
}
function timeBreakdown(plats){
  const max=Math.max(1,...plats.map(p=>+p[1]||0));
  return plats.map(([key,min])=>`<div class="timeLine"><span>${esc(PLAT[key]?.n||key)}</span>
    <i><em style="--label:${PLAT[key]?.c||'#a3bdde'};width:${100*min/max}%"></em></i><b>${playedTime(min)}</b></div>`).join('');
}
function progressSummary(){
  const {time,rows}=totalsByPlatform(),ps=accounts.psn?.trophySummary;
  return `<div class="recordSheet"><div class="kicker">${I('clock')} Tiempo jugado</div><h2>${playedTime(time)}</h2>
    ${timeBreakdown(rows)}${ps?`<div class="psLevel">Nivel PlayStation <b>${Number(ps.level)||0}</b>${trophyRow(ps.earned||{})}</div>`:''}
    <div class="actions">${btn('Conecta tus cuentas','tab|cuentas',0,'user-round-plus')}${btn('Cerrar','close',1,'x')}</div></div>`;
}
function progressEmpty(){
  const none=!unified().length;
  return `<div class="recordEmpty">${I('trophy')}<h1>${none?'Progreso':progressView==='complete'?'Completados':'A punto'}</h1>
    <p class="info">${progressView==='complete'?'Aquí aparecerán los juegos con todos los logros de una plataforma.':progressView==='near'?
      'Aquí verás los juegos en los que te quedan de uno a cinco logros.':'Conecta tus cuentas para ver tus horas y logros.'}</p>
    <div class="actions gameActions">${none?btn('Conecta tus cuentas','tab|cuentas',1,'user-round-plus'):btn('Más jugados','homePane|time',1,'clock')}</div></div>`;
}
function progressSeries(e,view){
  const sets=achFor(e).filter(x=>x.total>0);
  if(view==='near')return sets.filter(x=>x.cur>0&&x.total-x.cur>0&&x.total-x.cur<=5)
    .sort((a,b)=>(a.total-a.cur)-(b.total-b.cur)||b.cur-a.cur)[0];
  return sets.sort((a,b)=>b.cur/b.total-a.cur/a.total)[0];
}
function earnedPercent(a){
  if(!a||!(a.total>0))return 0;
  return +a.cur>=+a.total?100:Math.max(0,Math.min(99,Math.round((+a.cur||0)*100/a.total)));
}
function artThumb(e){
  const src=e.img?` data-img="${esc(e.img)}"`:'';
  return `<span aria-hidden="true" class="recordThumb wideart"${src} style="background-image:${grad(e.title)}">${!src?I('gamepad-2'):''}</span>`;
}
function progressCard(e,index){
  const set=progressSeries(e,progressView), pct=earnedPercent(set);
  const recent=progressView==='recent',near=progressView==='near';
  const date=recent&&fmtDate(e.last);
  const platforms=Object.keys(e.plats).map(p=>PLAT[p]?.n).filter(Boolean).join(' · ');
  const action=set&&achFor(e).length===1?'ach|'+set.key:'focusHero';
  const stats=near&&set?`<b>${I('trophy')} ${set.cur} / ${set.total}</b>`:e.total?`<b>${playedTime(e.total)}</b>`:'';
  return `<button class="recordRow f${pct===100?' allGold':''}" data-k="${esc(e.key)}" data-act="${esc(action)}">
    <span class="rankNum">${String(index+1).padStart(2,'0')}</span>${artThumb(e)}
    <span class="recordName"><b data-noi18n>${esc(e.title)}</b><small>${esc(date||platforms)}</small></span>
    <span class="recordStat">${stats}${set?`<small><i><em style="width:${pct}%"></em></i>${pct===100?I('trophy'):''}${pct}%</small>`:''}</span></button>`;
}
function progressHero(k){
  if(k==='_load')return R.juegos.hero(k);
  const e=unified().find(x=>x.key===k);
  if(!e){setBg(null,'horas');return progressEmpty();}
  const game=e.pcKey&&(lib()||[]).find(x=>x.key===e.pcKey);
  const art=game?.hero||e.img, date=fmtDate(e.last);
  setBg(art,e.title);
  trailer(game?.store==='steam'?{id:game.id}:{title:e.title});
  const sets=achFor(e).filter(a=>a.total>0),selected=progressSeries(e,progressView);
  if(selected&&sets[0]!==selected)sets.unshift(...sets.splice(sets.indexOf(selected),1));
  const split=Object.entries(e.plats).filter(p=>p[1]>0).sort((a,b)=>b[1]-a[1]);
  const actions=sets.map(a=>{
    const pct=earnedPercent(a);
    return `<button class="btn f awardLine${pct===100?' allGold':''}" data-act="ach|${esc(a.key)}">
      <span>${I('trophy')} <b>${esc(achPlat(a))}</b> <span>${a.cur} / ${a.total}</span><strong>${pct}%</strong>${I('chevron-right')}</span>
      <i><em style="width:${pct}%"></em></i></button>`;
  }).join('');
  return `<div class="recordPage"><div class="recordBanner" style="background-image:${art?esc(cssUrl(art))+',':''}${grad(e.title)}">
    <div class="recordTitle"><div class="kicker">${esc(Object.keys(e.plats).map(p=>PLAT[p]?.n||p).join(' · '))}</div>
    <h1 data-noi18n>${esc(e.title)}</h1></div></div>
    <div class="recordDetail"><div class="recordTime">${e.total?`<b>${I('clock')}${playedTime(e.total)}</b>`:''}${date?`<span><span>Última partida</span> · ${esc(date)}</span>`:''}</div>
    ${split.length>1?timeBreakdown(split):''}
    ${actions?`<div class="recordAwards"><h2>Logros</h2>${actions}</div>`:`<div class="actions gameActions">${btn('Resumen','progressSheet',1,'clock')}</div>`}</div></div>`;
}
function allAchievements(e){return achFor(e).some(a=>a.total>0&&+a.cur>=+a.total);}
function platformPic(f){
  const u=String(f.avatar||'').replace(/^http:/i,'https:');
  if(/^https:\/\//i.test(u))return u;
  return pnPic(f);
}
function platformFriend(f){
  const playing=f.state==='playing';
  const sub=playing?[f.game||'Jugando',f.plat==='switch'&&f.device].filter(Boolean).join(' · '):f.state==='online'?'Conectado':'Desconectado';
  const state=playing?'play':f.state==='online'?'on':'';
  return friendRow(frKey(f),f,{cls:state,sub,avatar:platformPic(f),brand:B(FR_BR[f.plat])});
}
function achievementMeter(e) {
  if(!e) return '';
  const available=achFor(e).filter(x=>x.total>0);
  const best=available.sort((a,b)=>b.cur/b.total-a.cur/a.total)[0];
  if(!best) return '';
  const pct=Math.min(100,Math.max(0,Math.round(100*best.cur/best.total)));
  return `<span class="gameMeter" title="${esc(best.plat || 'Logros')}">${I('trophy')}${available.length>1?esc(achPlat(best)):''}<b>${Number(best.cur)||0} / ${Number(best.total)}</b><i><em style="width:${pct}%"></em></i></span>`;
}
function gameFacts(e,min,last) {
  const meter=achievementMeter(e),date=fmtDate(last);
  if(!min&&!date&&!meter)return '';
  return `<div class="gameFacts">${min?`<span>${I('clock')}<b>${fmtH(min)}</b></span>`:''}${meter}${date?`<span class="gameLast">Última partida · ${date}</span>`:''}</div>`;
}
function gameStatus(store, label, active) {
  return `<div class="kicker gameStatus">${store}<span class="${active?'ready':''}">${label}</span></div>`;
}
function gameProgress(e) {
  return e?btn('Progreso','hours|'+e.key,0,'trophy'):'';
}

let consoleView='links';
function consoleTabs() {
  const games=consoleGames();
  const options=[['links','Conexiones',I('tv')],['all','Mis juegos',I('library')]];
  const platforms=CON_GROUPS.filter(([g])=>games.some(e=>Object.keys(e.plats).some(p=>conOn(p)&&conGrp(p)===g)));
  if(platforms.length>1)for(const [g,n] of platforms) options.push([g,n,B(g==='ps'?'playstation':g)]);
  return options;
}
function consoleRecord(e,group){
  const keys=Object.keys(e.plats).filter(p=>p!=='pc'&&conOn(p)&&(group==='all'||group==='links'||conGrp(p)===group));
  const when=p=>e.lastByPlatform?.[p]??e.last??0;
  keys.sort((a,b)=>when(b)-when(a)||(e.plats[b]||0)-(e.plats[a]||0));
  const cp=keys[0];
  return {...e,cp,last:when(cp),total:keys.reduce((sum,k)=>sum+(+e.plats[k]||0),0),plats:Object.fromEntries(keys.map(k=>[k,e.plats[k]]))};
}
function activeConsoleGame(k){
  const e=consoleGames().find(x=>'cg:'+x.key===k);
  return e&&tab==='consola'&&consoleView!=='links'&&consoleView!=='all'?consoleRecord(e,consoleView):e;
}
function consoleEntries(){
  if(!consoleTabs().some(([v])=>v===consoleView))consoleView='links';
  if(consoleView==='links')return [];
  return consoleGames().filter(e=>consoleView==='all'||Object.keys(e.plats).some(p=>conOn(p)&&conGrp(p)===consoleView))
    .map(e=>consoleView==='all'?e:consoleRecord(e,consoleView))
    .sort((a,b)=>(b.last||0)-(a.last||0)||a.title.localeCompare(b.title));
}
function consoleIcon(m){
  return m==='cap'?I('tv'):B(m==='ps5'?'playstation':'xbox')||I('gamepad-2');
}
const consoleColor=m=>m==='cap'?'#65e4d8':m==='ps5'?'#77acff':'#81ec9b';
// Dibujos vectoriales de los dispositivos. Todas las piezas comparten la misma luz.
function deviceIllustration(m){
  const id='hw'+m, ink=k=>`url(#${id}${k})`;
  const metal=(k,colors,axis='x2="1" y2=".35"')=>`<linearGradient id="${id}${k}" ${axis}>${colors.map((c,i)=>`<stop offset="${i/(colors.length-1)}" stop-color="${c}"/>`).join('')}</linearGradient>`;
  const cap=`<g transform="translate(-6 11) rotate(-12 165 118)">
    <path d="M75 101Q21 93 23 38T-250 -12" stroke="#151e29" fill="none" stroke-width="9"/>
    <path d="M75 99Q21 91 23 37T-250 -14" stroke="#607280" fill="none" stroke-width="1.7"/>
    <g transform="translate(-250 -13) rotate(-17)">
      <rect x="-45" y="-9" width="48" height="18" rx="4" fill="#141e2e" stroke="#384c62"/>
      <rect x="-65" y="-6" width="21" height="12" rx="2" fill="#a9b5c5"/>
      <path d="M-59 -3h6m-6 6h6" stroke="#3b495d" stroke-width="2.4"/>
    </g>
    <path d="M48 79l25 9v22l-25-10z" fill="#162435"/>
    <path d="M63 87L169 49Q180 45 191 49L300 91L301 131Q301 141 292 144L167 195Q157 199 146 194L54 152Q47 149 47 141L47 100Z" fill="${ink('edge')}" stroke="#0f1824" stroke-width="1.5"/>
    <path d="M152 158L299 101V132Q301 141 292 144L165 195Q158 198 152 196Z" fill="${ink('face')}"/>
    <path d="M57 89L169 46Q180 42 191 46L292 86Q309 93 296 102L166 155Q156 159 145 155L53 110Q38 99 57 89Z" fill="${ink('plate')}" stroke="#8ba8b5" stroke-width="1.5"/>
    <path d="M60 92L171 50Q181 46 191 50L288 88Q301 94 290 99L165 150Q156 154 146 150L59 108Q44 100 60 92Z" fill="${ink('brushed')}"/>
    <path d="M85 95L172 61Q180 58 190 62L269 94" stroke="#adfaff" opacity=".25" fill="none"/>
    <g transform="matrix(.95 .44 -1 .4 174 95)" fill="currentColor"><path d="M-24-20L21 0-24 20V9L-3 0-24-9Z"/></g>
    <path d="M61 127l66 32" stroke="#172932" stroke-width="6" stroke-linecap="round"/>
    <path d="M61 127l66 32" stroke="currentColor" stroke-width="2.7" stroke-linecap="round"/>
    <g transform="translate(178 165) skewY(-22)" stroke="#8194a3" fill="#02070c">
      <path d="M0-8h32v10l-5 5H5L0 2Z M42-8h32v10l-5 5H47l-5-5Z"/>
      <path d="M7-1H25 M49-1H67" stroke="#bd9b58" stroke-width="2"/><rect x="83" y="-6" rx="4" width="17" height="9"/>
    </g></g>`;
  const ps=`<ellipse cx="176" cy="219" rx="89" ry="12" fill="#080d18"/>
    <path d="M169 39L238 22Q213 96 222 201L153 218Z" fill="${ink('ceramic')}"/>
    <path d="M102 32L158 50L228 28Q207 98 218 206L161 219L113 203Q119 102 102 32Z" fill="${ink('face')}"/>
    <path d="M147 52L215 31Q193 96 211 205L168 214Q187 129 147 52" fill="#060a12"/>
    <path d="M156 55L211 34Q189 98 208 205L180 213Q188 126 156 55" fill="${ink('edge')}"/>
    <path d="M132 45Q160 103 146 208" stroke="#76e2ff" stroke-width="4" fill="none"/>
    <path d="M138 45Q167 105 151 211" stroke="#1364fa" stroke-width="4" fill="none"/>
    <path d="M90 14Q107 96 96 185L145 211Q155 104 129 42Z" fill="${ink('ceramic')}" stroke="#cddaff"/>
    <path d="M169 51L250 9Q221 87 234 203L173 217Q189 131 169 51Z" fill="${ink('white')}" stroke="#fbfdff" stroke-width="1.5"/>
    <path d="M169 53L250 9Q221 87 234 203" fill="none" stroke="white" opacity=".85"/>
    <path d="M163 58Q181 125 169 208" stroke="currentColor" stroke-width="2" fill="none"/>
    <path d="M163 147v10m-1 7v11" stroke="#8794a2" stroke-width="3" stroke-linecap="round"/>
    <path d="M175 136L229 118M101 113L148 136" fill="none" stroke="#3b4959" stroke-width="2"/>`;
  const xbox=`<path d="M106 34L186 51V225L106 201Z" fill="${ink('edge')}"/>
    <path d="M186 51L252 28V203L186 225Z" fill="${ink('face')}"/>
    <path d="M106 34L173 13L252 28L186 51Z" fill="#455457" stroke="#758387" stroke-width=".8"/>
    <g transform="matrix(1 .207 -.89 .28 173 14)"><rect width="79" height="74" fill="${ink('vents')}"/></g>
    <path d="M186 53V223" stroke="#869596" opacity=".4"/>
    <path d="M124 108V184" stroke="#010406" stroke-width="3" stroke-linecap="round"/>
    <path d="M124 108V184" stroke="#8fa0a4" stroke-width=".65" opacity=".4"/>
    <circle cx="163" cy="65" r="8" fill="#f3ffff"/>
    <path d="M157 61q7-3 12 9M169 61q-7-3-12 9" stroke="#273437" stroke-width="2" fill="none"/>
    <g transform="translate(155 197) skewY(16)"><rect x="0" y="0" width="15" height="5" rx=".8" fill="#000"/><circle cx="7" cy="-9" r="2.4" fill="#0c1012"/></g>`;
  return `<svg class="deviceArt" viewBox="0 0 330 246" aria-hidden="true">
    <defs>
      ${metal('edge',['#566976','#2a3644','#10161f'])}${metal('face',['#101824','#03070e'])}
      ${metal('plate',['#819ba6','#304656','#101925'])}${metal('brushed',['#405967','#1d2b37','#0f1f28'])}
      ${metal('white',['#8296b8','#dbe7fd','#fcfeff','#9baac0'])}${metal('ceramic',['#ecf6ff','#8d9eba','#435168'])}
      <pattern id="${id}vents" width="8" height="8" patternUnits="userSpaceOnUse"><circle cx="4" cy="4" r="3.1" fill="#0a110e"/><circle cx="4" cy="3" r="1.8" fill="#82e664"/></pattern>
    </defs>${m==='cap'?cap:m==='ps5'?ps:xbox}</svg>`;
}
function sourceCard(m){
  const live=ceLive(m), cap=m==='cap',ps=m==='ps5',unpaired=ps&&rpInfo?.ps5?.paired===false;
  const name=cap?'Capturadora':ps?'PlayStation 5':'Xbox Series';
  const detail=live?'En marcha':cap?ceInfo?.cap?.device||'HDMI':ps?unpaired?'Sin conectar':rpInfo?.ps5?.nick||'Remote Play':'xbox.com/play';
  const label=live?'Volver':unpaired?'Vincular':cap?'Abrir':'Jugar';
  const tag=cap?['HDMI',ceInfo?.cap?.size&&SIZE_N[ceInfo.cap.size]].filter(Boolean).join(' · '):'Remote Play';
  return `<button class="deviceCard f${live?' live':''}" style="--source:${consoleColor(m)}" data-k="src:${m}" data-act="cePlay|${m}">
    <span class="deviceBrand">${consoleIcon(m)}<span>${esc(tag)}</span></span>${deviceIllustration(m)}
    <span class="deviceCopy"><b>${name}</b><small>${esc(detail)}</small></span>
    <span class="deviceGo">${I(unpaired&&!live?'link':'play')}<span>${label}</span></span></button>`;
}
const latestOnConsole=memo(()=>consoleGames().slice().sort((a,b)=>b.last-a.last||a.title.localeCompare(b.title)).slice(0,5));
function recentConsoles(){
  const recent=latestOnConsole();
  if(!recent.length)return `<div class="recentEmpty">${I('library')}<div><h2>Mis juegos</h2><p>Conecta tus cuentas para ver tus últimas partidas.</p></div>${btn('Conecta tus cuentas','tab|cuentas',1,'user-round-plus')}</div>`;
  const cards=recent.map(e=>{
    const action=canPlayCon(e.cp)?'conAsk|cg:'+e.key:'hours|'+e.key;
    const time=e.plats[e.cp];
    return `<button class="recentGame f" data-act="${esc(action)}">
      <span class="recentCover" style="background-image:${e.img?esc(cssUrl(e.img))+',':''}${grad(e.title)}">
      ${!e.img?I('gamepad-2'):''}<small>${esc(PLAT[e.cp]?.n||'Consola')}</small></span>
      <b data-noi18n>${esc(e.title)}</b>${time?`<span>${playedTime(time)}</span>`:''}</button>`;
  }).join('');
  return `<div class="recentTop"><h2>Últimas partidas</h2><button class="f" data-act="homePane|all">Mis juegos ${I('chevron-right')}</button></div><div class="recentDeck">${cards}</div>`;
}
function consoleGameCard(e){
  const p=Object.keys(e.plats).filter(p=>conOn(p));
  const act=canPlayCon(e.cp)?'conAsk|cg:'+e.key:'hours|'+e.key;
  return `<button class="consoleGame f" data-act="${esc(act)}" data-k="${esc('cg:'+e.key)}">${artThumb(e)}
    <span><b data-noi18n>${esc(e.title)}</b><small>${esc(p.map(k=>PLAT[k]?.n).filter(Boolean).join(' · '))}${e.total?' · '+playedTime(e.total):''}</small></span></button>`;
}
function consoleHero(e) {
  setBg(e.img, e.title); trailer({ title: e.title });

  const ps = Object.keys(e.plats).filter(p => p !== 'pc' && conOn(p) && PLAT[p]).map(p => PLAT[p].n);
  const local=srcsFor(e.cp).length>0;
  return `${gameStatus(I('tv')+' Consola',ps.join(' · '),true)}<h1>${esc(e.title)}</h1>
    <div class="gameMeta">${mcLine({e,title:e.title})}${gameFacts(e,e.total,e.last)}</div>
    <div class="actions gameActions">${canPlayCon(e.cp)?btn(local?'Jugar en la consola':'Jugar con Remote Play','conAsk|cg:'+e.key,1,local?'tv':'wifi'):''}${gameProgress(e)}</div>${optHint('cg:'+e.key)}`;
}
let trTimer = null, trWant = null;
const TR_VOLS = [0.25, 0.5, 0.75, 1];
const trVol = () => 0.15;   // volumen de los tráilers con sonido (vienen masterizados muy altos)
let startInfo = { mode: null, shell: false };
const START_N = { no: 'No', sesion: 'Con el escritorio', consola: 'Modo consola' };
const gameOpen = () => !!launchingNow || running.size > 0 || !!(ceInfo && ceInfo.running);
function trKill() {   // (para y quita cualquier tráiler: el pequeño, el completo y el de YouTube)
  trViewOff();
  clearTimeout(trTimer); trWant = null; stopFull(); ytStop();
  const v = $('bgVid'); if (v) { v.pause(); v.classList.remove('on'); v.muted = true; }
  if (trSound) { trSound = false; musicLevel(); }
}
// (11-12-2026, el usuario: «Fortnite no sé por qué no tiene ni portada y el vídeo suena pero no se ve») el vídeo va dentro del fondo
// (#bgImg), que solo se ve encendido («on»), y en un juego sin imagen de fondo (Fortnite, de Epic: su tráiler es el de la eShop de
// Nintendo) seguía apagado: sonaba sin verse. Ahora, al salir el vídeo se enciende también el fondo. Y un vídeo que llega sin imagen
// (videoWidth 0: sin pista de vídeo o una que este PC no puede descodificar) no se enseña: se para y queda la imagen del juego (y se
// apunta en error.log, para saber en qué PC pasa). live: ¿sigue siendo el que toca?
function vidOn(v, live) {
  const show = () => { if (!live()) return true; if (!(v.videoWidth > 0)) return false; v.classList.add('on'); $('bgImg').classList.add('on'); return true; };
  v.onerror = () => { if (live()) vidBad(v); };
  if (show()) return;
  // (aún sin tamaño: se espera un poco a que lo diga)
  const h = () => { if (show()) { clearTimeout(t); v.removeEventListener('resize', h); } };
  const t = setTimeout(() => { v.removeEventListener('resize', h); if (!show() && live()) vidBad(v); }, 2500);
  v.addEventListener('resize', h);
}
function vidBad(v) {
  v.onerror = null;
  const k = trWant, src = /^blob:/.test(v.currentSrc || '') ? 'tráiler de Steam' : String(v.currentSrc || '').slice(0, 160);
  try { api.logNote(`vídeo sin imagen (videoWidth ${v.videoWidth || 0}, error ${(v.error && v.error.code) || 0}): ${src}`); } catch {}
  if (fullTr) stopFull(); else { v.pause(); v.classList.remove('on'); v.muted = true; }
  if (trSound) { trSound = false; musicLevel(); }
  trViewOff();
  if (k) trEnded = { k, full: true };
}
function trailer(q) {
  trCalled = true;
  document.body.classList.toggle('noTr', !q);   // (la ayuda de abajo solo enseña «X Tráiler» si lo elegido tiene)
  if (gameOpen()) { trKill(); return; }
  if (q && fullTr && fullTr.k === String(q.id || q.title || '')) return;   // (sigue el completo)
  stopFull();
  trQ = q;
  const v = $('bgVid'); if (!v) return;
  clearTimeout(trTimer);
  const k = q ? String(q.id || q.title || '') : '';
  if (k && k === trWant && (v.classList.contains('on') || (yt && yt.k === k))) return;
  trWant = k; v.classList.remove('on'); v.pause(); ytStop();
  if (!k || tab==='horas' || (trEnded && trEnded.k === k)) return;
  trTimer = setTimeout(async () => {
    // Con sonido al pasar (Ajustes): directamente el tráiler completo con su sonido
    if (hoverSound()) { if (trWant === k && document.hasFocus()) trailerFull(true); return; }
    const u = await api.trailer(q);
    if (trWant !== k || !document.hasFocus()) return;
    if (!u) {   // (no está en Steam: el de la eShop de Nintendo, de fondo; el de YouTube no va de fondo: solo con Ⓧ, a pantalla completa -ver ytShow-)
      const id = q.title && !q.id ? await api.ytTrailer(q.title) : null;
      if (!id || !/^https:/.test(id) || trWant !== k || !document.hasFocus() || fullTr) return;
      v.muted = true; v.loop = false;   // (el vídeo de la eShop de Nintendo: un .mp4, como los de Steam)
      v.onended = () => { if (trWant === k && !fullTr) { v.classList.remove('on'); trEnded = { k, full: false }; } };
      v.src = id; v.currentTime = 0;
      v.play().then(() => { if (trWant === k) vidOn(v, () => trWant === k && !fullTr); }).catch(() => {});
      return;
    }
    // Al terminar se para y queda el fondo del juego (no vuelve a empezar hasta que te muevas)
    v.muted = true; v.loop = false;
    v.onended = () => { if (trWant === k && !fullTr) { v.classList.remove('on'); trEnded = { k, full: false }; } };
    v.src = u; v.currentTime = 0;
    v.play().then(() => { if (trWant === k) vidOn(v, () => trWant === k && !fullTr); }).catch(() => {});
  }, 1500);
}
// ---------- tráiler completo: al entrar en un juego (A), 1080p con sonido, por trozos (MediaSource) ----------
let trQ = null, fullTr = null;
let trEnded = null;   // { k, full }: el tráiler de ese juego ya terminó; no vuelve a salir hasta que te muevas
function stopFull() {
  if (!fullTr) return false;
  fullTr.dead = true; if (fullTr.yt) ytStop(); fullTr = null;
  const v = $('bgVid');
  v.pause(); v.classList.remove('on'); v.removeAttribute('src'); v.load();
  v.muted = true; v.loop = false;
  if (trSound) { trSound = false; musicLevel(); }
  return true;
}
// Ⓧ: el tráiler a pantalla completa, sin nada encima; cualquier botón vuelve (y al acabar el tráiler)
let trView = false;
function trViewOn() {
  if (trView || !trQ || gameOpen() || $('ov').classList.contains('show') || launchingNow) return false;
  const k = String(trQ.id || trQ.title || '');
  trView = true; document.body.classList.add('trview'); sound('tab');
  if (trEnded && trEnded.k === k) trEnded = null;
  if (!fullTr || fullTr.k !== k) { trWant = k; trailerFull(true); }
  return true;
}
// (12-12-2026, revisión legal) al salir de la pantalla completa, el de YouTube se para: no puede seguir sonando por detrás de la app (ver ytShow)
function trViewOff() { if (!trView) return false; trView = false; document.body.classList.remove('trview'); if (fullTr && (fullTr.yt||tab==='horas')) stopFull(); return true; }
const hoverSound = () => true;   // (tráiler con sonido ya al pararte en un juego)
async function trailerFull(hover) {
  if (gameOpen()) return;
  const here = () => hover ? trWant === k && document.hasFocus() : !!document.activeElement.closest('#hero');
  const q = trQ;
  if (!q) return;
  const k = String(q.id || q.title || '');
  if (fullTr && fullTr.k === k) return;
  if (trEnded && trEnded.k === k && trEnded.full) return;
  stopFull();
  const st = { k, dead: false };
  fullTr = st;
  // (12-12-2026) con Ⓧ y sin tráiler -no lo hay, o no hay internet- la pantalla se quedaba en negro hasta pulsar algo: se vuelve y se dice
  const nada = (decir) => { if (fullTr !== st) return; stopFull(); if (trViewOff() && decir) toast('No se ha encontrado su tráiler'); };
  const inf = await api.trailerInfo(q).catch(() => null);
  if (st.dead || !here()) return nada();
  if (!inf) {   // (no está en Steam: el de la eShop de Nintendo o el de YouTube, entero y con sonido; el de YouTube solo a pantalla completa -Ⓧ, trView-, ver ytShow)
    const id = q.title && !q.id ? (yt && yt.k === k ? yt.id : await api.ytTrailer(q.title).catch(() => null)) : null;
    if (st.dead || !id || !here() || (!/^https:/.test(id) && !trView)) return nada(!id);
    clearTimeout(trTimer); $('bgVid').classList.remove('on'); $('bgVid').pause();
    if (/^https:/.test(id)) {   // (el de la eShop de Nintendo: entero y con sonido en el mismo reproductor que los de Steam)
      const v = $('bgVid'); v.loop = false; v.muted = false; v.volume = trVol(); v.src = id;
      v.onended = () => { if (fullTr === st) { stopFull(); trWant = k; trEnded = { k, full: true }; trViewOff(); } };
      v.play().then(() => { if (!st.dead) { vidOn(v, () => !st.dead); trSound = true; musicLevel(); } })
        .catch(() => { if (st.dead) return; v.muted = true; v.play().then(() => { if (!st.dead) vidOn(v, () => !st.dead); }).catch(() => {}); });
      return;
    }
    st.yt = true; ytShow(id, k, true);
    return;
  }
  clearTimeout(trTimer);
  const v = $('bgVid'), ms = new MediaSource();
  v.classList.remove('on'); v.pause();
  // Con su sonido: mientras suena, la música de fondo se calla
  v.loop = false; v.muted = false; v.volume = trVol();
  v.src = URL.createObjectURL(ms);
  ms.addEventListener('sourceopen', async () => {
    const feed = async tr => {
      if (!tr) return;
      const sb = ms.addSourceBuffer(`${tr.mime}; codecs="${tr.codecs}"`);
      const put = b => new Promise((res, rej) => { sb.addEventListener('updateend', res, { once: true }); sb.addEventListener('error', rej, { once: true }); sb.appendBuffer(b); });
      await put(await api.trailerSeg(tr.init));
      for (const u of tr.segs) { if (st.dead) return; await put(await api.trailerSeg(u)); }
    };
    try { await Promise.all([feed(inf.video), feed(inf.audio)]); if (!st.dead && ms.readyState === 'open') ms.endOfStream(); } catch { if (!v.classList.contains('on')) nada(true); }
  }, { once: true });
  // Al acabar: se para y queda solo el fondo del juego hasta que te muevas
  v.onended = () => { if (fullTr === st) { stopFull(); trWant = k; trEnded = { k, full: true }; trViewOff(); } };
  v.play().then(() => { if (!st.dead) { vidOn(v, () => !st.dead); trSound = !!inf.audio; musicLevel(); } })
    .catch(() => { if (st.dead) return; v.muted = true; v.play().then(() => { if (!st.dead) vidOn(v, () => !st.dead); }).catch(() => {}); });
}
window.addEventListener('blur', () => { const v = $('bgVid'); v && v.pause(); ytCmd('pauseVideo'); });
window.addEventListener('focus', () => { if (gameOpen()) return; const v = $('bgVid'); v && v.classList.contains('on') && v.play().catch(() => {}); ytCmd('playVideo'); });
// ---------- tráiler de YouTube (para los que no están en Steam: juegos de consola, etc.) ----------
// Va en un marco de YouTube a pantalla completa por detrás, sin controles. Se ve solo cuando ya está reproduciendo.
// sound: el completo (al entrar en el juego), con sonido desde el principio; si no, el mini sin sonido.
let yt = null;
function ytCmd(func, args) { try { yt && yt.el.contentWindow && yt.el.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args: args || [] }), '*'); } catch {} }
// (12-12-2026, revisión legal) Las condiciones del reproductor de YouTube para webs («Required Minimum Functionality» de las YouTube API
// Services, developers.google.com/youtube/terms/required-minimum-functionality) no dejan: poner nada delante de ninguna parte del
// reproductor («overlays, frames, or other visual elements in front of any part of a YouTube embedded player»), ni empezar a reproducir
// solo hasta que se vea más de la mitad del reproductor. Por eso los de YouTube ya no van de fondo detrás de la app (ni ocultos hasta que
// cargan en HD, como antes): solo con Ⓧ, a pantalla completa, con la app escondida, sin recortar el reproductor (sin el zoom de los de
// fondo) y visibles desde el primer momento; al salir se paran (trViewOff). Empiezan en la calidad que elija YouTube y suben solas
function ytShow(id, k, sound) {
  ytStop();
  const el = document.createElement('iframe'), me = { id, k, el, sound };
  el.id = 'bgYt'; el.tabIndex = -1; el.allow = 'autoplay; encrypted-media';
  el.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&mute=1&controls=0&disablekb=1&fs=0&rel=0&playsinline=1&iv_load_policy=3&enablejsapi=1&start=0`;
  el.onload = () => { if (yt === me) el.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 1 }), '*'); };
  yt = me;
  $('bgImg').insertBefore(el, $('bgVid').nextSibling);
  $('bgImg').classList.add('on');
  el.classList.add('on'); document.body.classList.add('trYt');
  // (su sonido, al empezar a reproducir; si su reproductor no contesta nada -sin mensajes-, a los 6 s)
  me.t = setTimeout(() => { if (yt === me && !me.msg) ytReveal(me); }, 6000);
}
const ytReady = me => me.st === 1;
function ytReveal(me) {
  if (yt !== me || me.snd) return;
  me.snd = true;
  if (me.sound) {
    // (el volumen se manda antes y después de quitar el silencio: unMute puede volver al volumen guardado de YouTube)
    const vol = () => ytCmd('setVolume', [Math.round(trVol() * 100)]);
    vol(); ytCmd('unMute'); vol(); setTimeout(vol, 300); setTimeout(vol, 1500);
    trSound = true; musicLevel();
  }
}
function ytStop() {
  if (!yt) return;
  clearTimeout(yt.t); const el = yt.el; yt = null;
  el.classList.remove('on'); document.body.classList.remove('trYt'); setTimeout(() => el.remove(), 700);
}
window.addEventListener('message', e => {
  if (!yt || e.source !== yt.el.contentWindow) return;
  let d; try { d = JSON.parse(e.data); } catch { return; }
  const st = d.event === 'onStateChange' ? d.info : d.info && d.info.playerState;
  // (cómo va: su estado; al reproducir, su sonido -ytReveal-. Ver ytShow)
  const me = yt;
  me.msg = true;
  if (typeof st === 'number') me.st = st;
  if (!me.snd && ytReady(me)) ytReveal(me);
  if (st === 0) {   // (al acabar: se queda el fondo del juego hasta que te muevas, y se sale de la pantalla completa)
    const k = yt.k, full = yt.sound;
    if (full) stopFull(); else ytStop();
    trWant = k; trEnded = { k, full }; trViewOff();
  }
});
// Nombre de la plataforma para los botones: "PS4", "PS5", "PS Vita", "Steam", "Xbox" (+ número si hay dos listas)
const achPlat = a => String(a.plat || '').replace(/^PSVITA$/i, 'PS Vita').replace(/^PSPC$/i, 'PC') + (a.set ? ' (' + a.set + ')' : '');
const achVariants = (t, withHead) => {
  const base = norm(String(t || '').replace(/\bpro evolution soccer\b/i, 'PES'));
  const v = new Set([base]);
  v.add(base.replace(/^ea sports /, '').replace(/ (trophies|trofeos|trophy set)$/, ''));
  const head = String(t || '').split(/:| - | – /)[0];
  if (withHead && head.length >= 4 && head !== t) v.add(norm(head));
  v.delete('');
  return v;
};
const achIndex = memo(() => {
  const exact = new Map(), loose = new Map();
  for (const a of achievements()) {
    const k = norm(a.title); (exact.get(k) || exact.set(k, []).get(k)).push(a);
    for (const vk of achVariants(a.title)) (loose.get(vk) || loose.set(vk, []).get(vk)).push(a);
  }
  return { exact, loose };
});
function achFor(e) {
  const { exact, loose } = achIndex();
  const hit = exact.get(norm(e.title));
  if (hit) return hit;
  for (const vk of achVariants(e.title, true)) { const l = loose.get(vk); if (l) return l; }
  return [];
}
const TROPHY = { platinum: ['Platino', '#b8d4ff'], gold: ['Oro', '#f2c94c'], silver: ['Plata', '#c9d1db'], bronze: ['Bronce', '#d08a52'] };
const trophyRow = e => `<div class="tro">${Object.entries(TROPHY).map(([k, [n, c]]) => `<span><i style="background:${c}"></i>${n} <b>${e[k] || 0}</b></span>`).join('')}</div>`;

// ---------- secciones ----------
// Orden y filtro de la pestaña Juegos (se guardan en los ajustes)
const G_SORTS = [['recent', 'Recientes'], ['az', 'A-Z'], ['za', 'Z-A'], ['mc', 'Metacritic ↓']];
const G_FILTERS = [['all', 'Todos'], ['m:playing', 'Jugando'], ['m:done', 'Pasados'], ['inst', 'Instalados'], ['st:steam', 'Steam'], ['st:epic', 'Epic'], ['st:gog', 'GOG'], ['st:xbox', 'Xbox (PC)'], ['st:riot', 'Riot'], ['st:rockstar', 'Rockstar'], ['st:ea', 'EA'], ['st:ubisoft', 'Ubisoft'], ['st:battlenet', 'Battle.net'],
  ['c:ps', 'PlayStation'], ['c:xbox', 'Xbox'], ['c:switch', 'Nintendo Switch'], ['cat:coop', 'Cooperativo'], ['cat:online', 'Multijugador online'], ['demo', 'Demos']];
// Categorías de cada juego (cooperativo / multijugador online): de su ficha de Steam o, si no está en Steam, de Wikidata.
// Se guardan en Playnido (cats.json); las que faltan se buscan detrás y, al llegar, se vuelve a pintar.
let gCats = {}, gCatsSig = '';
function askCats(items) {
  const sig = items.length + ':' + (items[0] || {}).key + ':' + (items[items.length - 1] || {}).key;
  if (sig === gCatsSig) return;
  gCatsSig = sig;
  api.gameCats(items.map(x => ({ key: x.key, steam: x.g && x.g.store === 'steam' ? x.g.id : null, title: x.title }))).then(r => {
    if (!r || !Object.keys(r).length || JSON.stringify(r) === JSON.stringify(gCats)) return;
    gCats = r; prefs = Object.assign({}, prefs);   // (otra copia de prefs: así se vuelven a calcular las listas con las categorías)
    if (tab === 'juegos') { if (desk()) deskRender(); else { const a = document.activeElement; if (!a || !a.closest('#rail')) render(); } }
  }).catch(() => {});
}
// La consola se apagó (capturadora): lo elegido para entonces en Ajustes de la consola. Reposo = el de Playnido (pantalla apagada,
// cualquier botón vuelve aquí)
// (la mejora de imagen de una app: la pantalla de carga mientras se abre la app y arranca la consola, en vez de ver la ventana pequeña
// cargando; main.js la quita cuando ya se ve la imagen de la consola)
api.on('appCover', d => {
  const el = $('launch');
  if (d) {
    launchingNow = '_vfg'; trKill(); musicLevel();
    // Una sola apertura desde la pulsación hasta que la ventana esté preparada.
    if(appPending?.entered && $('appTransition').classList.contains('show')){
      const pending=appPending;
      pending.covered=true;
      clearTimeout(pending.timeout);
      pending.timeout=setTimeout(()=>appFinish(pending),31000);
      $('appTransition').querySelector('p').textContent=d.kicker||'Mejorando la imagen';
      return;
    }
    el.style.backgroundImage = '';
    // (el usuario: «al entrar a Spotify o Discord me sale mejorando imagen, para qué quiero que se mejore la imagen ahí») al abrir una
    // app sin la mejora, «Abriendo…»; «Mejorando la imagen», solo con la mejora (main.js / lib/apps.js mandan el texto)
    const k = d.kicker || 'Mejorando la imagen';
    el.innerHTML = `<div class="lbox"><div class="lring"></div><div class="kicker">${k === 'Abriendo…' ? I('play') : I('tv')} ${esc(k)}</div><h1>${esc(d.name || '')}</h1></div>`;
    showLaunch(el);
  } else if(appPending?.covered)appFinish(appPending);
  else if (launchingNow === '_vfg') launchDone();
});
api.on('ceOff', what => { if (what === 'reposo') restStart(); else if (what === 'suspender') api.power('suspender'); });
// (el usuario, en su otro PC: «el Remote Play pone que está iniciando, se cierra y vuelve al launcher») la consola se ha cerrado nada
// más abrirse: se dice, con el porqué si la consola lo apuntó (main.js ceEarlyClose; el detalle va a error.log)
api.on('ceFail', d => {
  if (!d) return;
  const m = SRC[d.mode] ? d.mode : 'cap';
  sound('error'); launchDone();
  overlay(`<div class="kicker">${I(SRC[m].icon)} ${esc(SRC[m].kicker)}</div><h2>La consola se ha cerrado al abrirse</h2>
    <p>${d.reason ? esc(d.reason) : m === 'cap' ? '¿Está la capturadora conectada y libre (sin OBS ni otro programa usándola)?' : m === 'ps5' ? '¿Está la PS5 encendida (o en reposo con conexión a Internet) y en la misma red?' : 'Hace falta una Xbox con las funciones remotas activadas y tu cuenta de Microsoft.'}</p>
    <p class="muted">Los detalles quedan en el registro de Playnido (error.log) por si hay que mirarlo.</p>
    <div class="actions pick">${btn('Probar otra vez', 'cePlay|' + m, 1, 'refresh-cw')}${m !== 'cap' ? btn('Ajustes de Remote Play', 'rpCfg', 0, 'settings') : ''}${btn('Cerrar', 'close', 0)}</div>`);
});
api.on('catsReady', () => { gCatsSig = ''; const l = gameItems(); if (l) askCats(l); });
// (12-12-2026, el usuario: «No sé por qué Fortnite no tiene icono») imágenes encontradas por detrás para juegos instalados que no las traían
// (main.js artLater, lib/gameart.js): a la biblioteca, sin pintar nada con la ficha de un juego o un aviso abiertos (se espera)
api.on('gamesArt', l => {
  if (!games || !Array.isArray(l)) return;
  const m = new Map(l.map(x => [x.key, x]));
  let n = 0;
  games = games.map(g => { const a = m.get(g.key); if (!a || ((g.tile || !a.tile) && (g.hero || !a.hero))) return g; n++; return { ...g, tile: g.tile || a.tile, hero: g.hero || a.hero }; });
  if (!n) return;
  const paint = () => { if (inDetail() || $('ov').classList.contains('show')) { setTimeout(paint, 4000); return; } render(); };
  paint();
});
// Demos y versiones de prueba: van aparte (filtro Demos), no con el resto de juegos
const isDemo = t => /(^|[^a-z0-9])(demo|trial|prueba gratuita|versi[oó]n de prueba)(?![a-z0-9])/i.test(String(t || ''));
let gFilters = G_FILTERS;
// Juegos que SON online o cooperativos (no lo traen de extra): salen primero en esos filtros. Por el nombre (sin edición ni plataforma);
// vale también «call of duty …», «battlefield …», etc. Lo demás lo dice su ficha de Steam (MMO o sin modo para un jugador).
const CORE_ONLINE = ['fortnite', 'rocket league', 'valorant', 'league of legends', 'counter strike', 'cs2', 'apex legends', 'overwatch', 'dota 2',
  'pubg', 'playerunknown s battlegrounds', 'call of duty', 'warzone', 'fall guys', 'destiny 2', 'warframe', 'rainbow six siege', 'tom clancy s rainbow six siege',
  'dead by daylight', 'marvel rivals', 'the finals', 'splitgate', 'brawlhalla', 'team fortress 2', 'rust', 'escape from tarkov', 'hunt showdown',
  'sea of thieves', 'world of warcraft', 'final fantasy xiv', 'the elder scrolls online', 'guild wars 2', 'lost ark', 'black desert', 'new world',
  'path of exile', 'multiversus', 'xdefiant', 'battlefield', 'halo infinite', 'paladins', 'smite', 'deadlock', 'among us', 'ea sports fc', 'fifa',
  'nba 2k', 'roblox', 'hearthstone', 'teamfight tactics', 'legends of runeterra', 'chivalry 2', 'war thunder', 'world of tanks', 'world of warships',
  'naraka bladepoint', 'arc raiders', 'delta force', 'rematch', 'splatoon', 'gta online', 'red dead online', 'the crew', 'forza horizon',
  'stumble guys', 'brawl stars', 'clash royale', 'genshin impact', 'honkai star rail', 'zenless zone zero', 'wuthering waves', 'albion online',
  'runescape', 'old school runescape', 'eve online', 'star wars battlefront', 'for honor', 'mortal kombat', 'tekken', 'street fighter', 'super smash bros',
  'mario kart', 'gran turismo', 'iracing', 'pokemon unite', 'knockout city', 'spectre divide', 'concord', 'mecha break', 'strinova', 'bloodhunt'];
const CORE_COOP = [
  // (Switch: los de jugar juntos en el sofá o en la fiesta)
  'mario party', 'mario kart', 'super smash bros', 'nintendo switch sports', '1 2 switch', 'super mario bros wonder', 'super mario 3d world',
  'super mario maker', 'mario tennis', 'mario golf', 'mario strikers', 'mario rabbids', 'luigi s mansion', 'pikmin', 'captain toad', 'kirby',
  'super kirby clash', 'warioware', 'clubhouse games', '51 worldwide games', 'animal crossing', 'splatoon', 'just dance', 'minecraft',
  'princess peach', 'donkey kong country', 'yoshi', 'snipperclips', 'unravel', 'sackboy', 'jackbox', 'pummel party', 'boomerang fu',
  'tricky towers', 'ultimate chicken horse', 'crash team racing', 'sonic racing', 'it takes two', 'split fiction', 'a way out', 'overcooked', 'portal 2', 'left 4 dead', 'deep rock galactic', 'lethal company',
  'phasmophobia', 'helldivers', 'borderlands', 'unravel two', 'cuphead', 'we were here', 'biped', 'chained together', 'peak', 'r e p o', 'repo',
  'valheim', 'raft', 'don t starve together', 'payday', 'sea of thieves', 'monster hunter', 'risk of rain', 'gunfire reborn', 'grounded',
  'the forest', 'sons of the forest', 'remnant', 'warhammer vermintide', 'vermintide', 'darktide', 'back 4 blood', 'world war z', 'gtfo',
  'content warning', 'moving out', 'pico park', 'keep talking and nobody explodes', 'human fall flat', 'stardew valley', 'terraria',
  'core keeper', 'enshrouded', 'palworld', 'lego', 'diablo', 'destiny 2', 'divinity original sin', 'baldur s gate 3', 'dying light',
  'the outlast trials', 'killing floor', 'satisfactory', 'astroneer', 'no man s sky', 'ready or not', 'ground branch', 'escape simulator',
  'operation tango', 'heave ho', 'gang beasts', 'super bunny man', 'brothers a tale of two sons', 'little nightmares iii', 'outward',
  'luigi s mansion 3', 'kirby', 'super mario 3d world', 'new super mario bros', 'mario party', 'snipperclips', 'castle crashers',
  'tiny tina s wonderlands', 'the division', 'ghost recon', 'far cry 5', 'far cry 6', 'dead island 2', 'elden ring nightreign'];
// (en cualquier parte del nombre, con palabras enteras: «super mario party jamboree» es «mario party»)
// (12-12-2026, «mejora la fluidez») la lista entera de una vez, como una sola expresión: nombre a nombre eran 200 búsquedas por juego, en cada pintada de la biblioteca
const isCore = (n, L) => (L.rx || (L.rx = new RegExp(' (?:' + L.join('|') + ') '))).test(' ' + n + ' ');
// Un juego, una ficha: el que tienes en Steam y en Epic (o dos veces en la misma tienda) sale una vez, con todas sus tiendas.
// Se queda el instalado (y si no, el último que jugaste); del otro se suman las etiquetas y los iconos.
function dedupe(items) {
  const by = new Map();
  for (const x of items) { const n = norm(x.title) || x.key; (by.get(n) || by.set(n, []).get(n)).push(x); }
  const out = [];
  for (const grp of by.values()) {
    if (grp.length === 1) { out.push(grp[0]); continue; }
    grp.sort((a, b) => (b.pcInst ? 1 : 0) - (a.pcInst ? 1 : 0) || (a.g ? 0 : 1) - (b.g ? 0 : 1) || b.last - a.last);
    const k = grp[0];
    for (const o of grp.slice(1)) {
      for (const t of o.tags) k.tags.add(t);
      k.icons = [...new Set([...k.icons, ...o.icons])];
      k.last = Math.max(k.last, o.last); k.min = Math.max(k.min, o.min);
      k.coreOnline = Math.max(k.coreOnline, o.coreOnline); k.coreCoop = Math.max(k.coreCoop, o.coreCoop);
      if (!k.img) k.img = o.img;
    }
    if (!k.pcInst) k.tags.delete('inst');
    out.push(k);
  }
  return out;
}
function gSort(f) {
  // En cooperativo y online la prioridad de la categoría solo se usa con los demás órdenes.
  if (prefs.gSort === 'mc') return G_BY.mc;
  const by = G_BY[prefs.gSort] || G_BY.recent;
  const c = f === 'cat:online' ? 'coreOnline' : f === 'cat:coop' ? 'coreCoop' : null;
  return c ? (a, b) => b[c] - a[c] || by(a, b) : by;
}
// Todos los juegos (PC y consola juntos) con sus etiquetas para los filtros. null mientras se buscan.
// Lo usan la fila del modo consola y la biblioteca del modo escritorio.
const gameItems = memo(gameItemsRaw);
function gameItemsRaw() {
  const L0 = lib();
  if (!L0) return null;
  const L = L0.filter(g => !isHidden(g.key));
  // (Ajustes › Mis consolas: los juegos de consola pueden no salir en Juegos; siguen en Consola y en Progreso)
  const C = prefs.conInGames === false ? [] : consoleOnly();
  const U = unified();
  const ueOf = g => consoleIx().u.get(g.key) || (consoleOf(g) || {}).e;
  const pcPlats = g => { const u = ueOf(g); return new Set(['st:' + g.store, ...(u ? Object.keys(u.plats).filter(conOn).map(p => 'c:' + conGrp(p)) : [])]); };
  let items = [
    // (la última vez que lo jugaste, en el PC o en una consola: si lo tienes en Steam y en Switch y lo jugaste ayer en la Switch, sale arriba)
    ...L.map(g => { const tags = pcPlats(g), ue = ueOf(g); return { key: g.key, g, pcInst: g.installed, inst: g.installed ? 1 : 0, last: Math.max(libLast(g), (ue && ue.last) || 0), min: libMin(g), title: baseTitle(g.title), img: g.tile, tags,
      icons: platIcons([g.store, ...[...tags].filter(t => t.startsWith('c:')).map(t => t.slice(2))]) }; }),
    ...C.map(e => ({ key: 'cg:' + e.key, e, inst: 1, last: e.last || 0, min: e.total || 0, title: e.title, img: e.img, tags: new Set(Object.keys(e.plats).filter(conOn).map(p => 'c:' + conGrp(p))),
      icons: platIcons(Object.keys(e.plats).filter(p => p !== 'pc' && conOn(p))) })),
  ];
  for (const x of items) {
    const m = markOf(x.key); if (m) x.tags.add('m:' + m); if (isDemo(x.title)) x.tags.add('demo'); if (x.pcInst) x.tags.add('inst');
    const c = gCats[x.key] || {}, n = norm(x.title);
    // (2 = está en la lista de arriba: los que más pesan; 1 = lo dice su ficha de Steam; 0 = lo trae de extra)
    x.coreOnline = isCore(n, CORE_ONLINE) ? 2 : c.coreOnline ? 1 : 0; x.coreCoop = isCore(n, CORE_COOP) ? 2 : c.coreCoop ? 1 : 0;
    if (c.coop || x.coreCoop) x.tags.add('cat:coop'); if (c.online || x.coreOnline) x.tags.add('cat:online');
  }
  setTimeout(() => askCats(items), 0);
  const haveK = new Set([...items.map(x => x.key), ...L0.map(g => g.key), ...U.map(e => 'cg:' + e.key)]);
  items = dedupe(items);
  // Filtros que tienen algún juego (Jugando, Pasados y las categorías salen siempre: si no, al abrir Playnido antes de tenerlo todo
  // se perdía el filtro elegido)
  const have = new Set(['m:playing', 'm:done', 'inst', 'cat:coop', 'cat:online']); for (const x of items) for (const t of x.tags) have.add(t);
  gFilters = G_FILTERS.filter(([k]) => k === 'all' || have.has(k));
  // (tus listas: los juegos que tienes en Jugando o en Pasados y este PC no tiene -los marcaste en otro PC con tu cuenta, o ya no están-
  // salen en esos filtros con su título y su portada; en Todos no)
  const gh = Object.entries(marks()).filter(([k, e]) => (e.s === 'playing' || e.s === 'done') && !haveK.has(k) && !haveK.has(mkAlt(k))).map(([k, e]) => mkGhostItem(k, e));
  return gh.length ? items.concat(gh) : items;
}
// Un juego de tus listas que no está en este PC (x.r: su marca)
function mkGhostItem(k, e) {
  const c = mkCanon(k), st = c.slice(0, c.indexOf(':')), sid = /^steam:(\d+)$/.exec(c);
  return { key: k, r: e, store: st, inst: 0, last: 0, min: 0, title: e.t || c, img: e.i || (sid ? steamCap(sid[1]) : null), hero: sid ? steamCap(sid[1], 'library_hero') : e.i || null,
    tags: new Set(['m:' + e.s]), icons: platIcons([st === 'cg' ? '' : st]) };
}
const mkGhost = k => (gameItems() || []).find(x => x.r && x.key === k) || null;
const mkWhere = x => STORE[x.store] || (x.store === 'cg' ? 'Consola' : '');
function mkGhostHero(x) {
  setBg(x.hero, x.title);
  const s = x.r.s, w = mkWhere(x);
  return `<div class="kicker">${I(s === 'done' ? 'trophy' : 'play')} ${s === 'done' ? 'Pasados' : 'Jugando'}</div><h1>${esc(x.title)}</h1>
    <p class="info">${w ? `<b>${esc(w)}</b> · ` : ''}No está en este PC: sale aquí porque está en tu lista${pnSt && pnSt.on ? ', guardada en tu cuenta de Playnido' : ''}.</p>
    <div class="actions">${btn(s === 'done' ? 'Quitar de Pasados' : 'Quitar de Jugando', 'dMark|' + x.key + '|none', 1, 'x')}</div>`;
}
const gFiltNow = () => gFilters.some(([k]) => k === prefs.gFilt) ? prefs.gFilt : 'all';
const byFilt = (items, f) => f === 'demo' ? items.filter(x => x.tags.has('demo')) : items.filter(x => !x.tags.has('demo') && (f === 'all' ? !x.r : x.tags.has(f)));
const gameTitles = new Intl.Collator('es', { sensitivity: 'base', numeric: true });
const G_BY = {
  recent: (a, b) => b.last - a.last || a.title.localeCompare(b.title),   // (por la última vez que lo jugaste, instalado o no)
  az: (a, b) => gameTitles.compare(a.title, b.title),
  za: (a, b) => gameTitles.compare(b.title, a.title),
  time: (a, b) => b.min - a.min || b.last - a.last,
  // La misma nota que se muestra en la tarjeta. Sin nota, al final por título.
  mc: (a, b) => (mcOf(b) ?? -1) - (mcOf(a) ?? -1) || G_BY.az(a, b),
};
// ---------- la nota de Metacritic (13-12-2026; 14-12-2026: en todos los juegos posibles) ----------
// Solo la nota de Metacritic, nunca leída de metacritic.com (lib/storeapi.js mcScores): la de la ficha de Steam, la que da RAWG o la de Wikidata,
// guardada 30 días en este PC. Se pide la de toda la biblioteca y la de las secciones de la Tienda nada más arrancar (mcWarm); llega por lotes (mcReady).
// (14-12-2026, el usuario: «la insignia tapa otros iconos») en las tarjetas va en una esquina (mcShow), en la línea del nombre
const MC = {}, MCS = {}, mcPlatforms = {}, mcAsked = new Set();
// (13-12-2026) los que no son de Steam -Epic, GOG, Xbox, consola-, por su nombre: 't:<nombre>', y los de consola con su plataforma ('@ps', '@xbox',
// '@switch': la nota de un juego de PS5 es la de PS5)
const mcPlat = x => { if (x?.store === 'xbox' && (x.launch?.shell || /^xbox:/.test(x.key || ''))) return ''; if (x && x.e && x.e.plats) { const k = Object.keys(x.e.plats); if (k.includes('pc')) return ''; if(k.length===1 && ['ps4','ps5','switch2'].includes(k[0])) return k[0]; const g = k.map(conGrp).find(Boolean); return g || ''; }
  const st = String((x && x.store) || '');
  if (st==='ps' && /^PS[45]$/i.test(x.platform || '')) return x.platform.toLowerCase();
  if (['nintendo','switch'].includes(st) && /switch\s*2/i.test(x.platform||'')) return 'switch2';
  return st === 'ps' || st === 'xbox' ? st : st === 'nintendo' || st === 'switch' ? 'switch' : ''; };
const mcId = x => { const k = String((x && x.key) || ''), m = /^(?:own:)?steam:(\d+)$/.exec(k); if (m) return m[1]; if (x && !x.key && !x.store && /^\d{1,10}$/.test(String(x.id || ''))) return String(x.id);
  const t = x && baseTitle(x.title).replace(/\s+/g, ' ').trim(), p = mcPlat(x); return t && t.length <= 120 ? 't:' + t + (p ? '@' + p : '') : null; };
const mcOf = x => { const id = mcId(x); return id && MC[id] != null ? MC[id] : null; };
const mcPut = r => {
  if (!r) return false;
  const {__f={},__platforms={},...values}=r;
  Object.assign(mcPlatforms,__platforms);
  for (const [id,score] of Object.entries(values)) {
    MC[id] = Number.isInteger(score) && score>0 && score<=100 ? score : null;
    MCS[id] = MC[id] ? __f[id] || '' : '';
  }
  return Object.keys(values).length>0;
};
// (lo que se le pasa: el id y, de los de Steam, su nombre y su año, para buscarlo en RAWG si Steam y Wikidata no la saben)
function mcAsk(list, front) {
  const L = (list || []).map(x => { const id = mcId(x); return id && !mcAsked.has(id) ? { id, t: /^\d/.test(id) ? x.title : undefined, y: x.year || undefined } : null; }).filter(Boolean);
  if (!L.length) return;
  L.forEach(o => mcAsked.add(o.id));
  api.metacritic(L, true, !!front).then(r => { if (mcPut(r)) mcRe(); }).catch(() => L.forEach(o => mcAsked.delete(o.id)));
}
// al arrancar: la nota de toda la biblioteca y de las secciones de la Tienda guardadas en este PC, sin esperar a que se abran
let mcWarmed = false;
async function mcWarm() {
  if (mcWarmed) return;
  const lib = gameItems();
  if (!lib) return;
  mcWarmed = true;
  mcAsk(lib);
  for (const [k] of SECS) {
    try { const s = shop[k] ? { items: shop[k] } : await api.storeSaved(k); if (s && s.items && s.items.length) mcAsk(s.items); } catch {}
  }
}
(function mcWarmLoop() { setTimeout(() => mcWarm().catch(() => {}).then(() => { if (!mcWarmed) mcWarmLoop(); }), 2500); })();
// (las condiciones de RAWG: donde sale una nota suya, «Datos de RAWG» con enlace a su web)
const mcRawg = () => mcShow() && Object.values(MCS).includes('rawg') ? `<button class="chip f" data-act="rawg|">Datos de RAWG</button>` : '';
const mcSuffix = id => /^ref:(?:PS4|PS5|Xbox One|Xbox Series X|Switch 2|Switch|PC|Xbox|PS)$/.test(MCS[id]) ? ' · ' + MCS[id].slice(4) : ({ rawg: ' · General', general: ' · General', original: ' · Original', 'ref:PC': ' · PC', 'ref:PS': ' · PS', 'ref:PS5': ' · PS5', 'ref:Xbox Series X': ' · Xbox Series X', 'ref:Xbox': ' · Xbox', 'ref:Switch': ' · Switch' })[MCS[id]] || ({ps:' · PS',ps4:' · PS',ps5:' · PS', xbox:' · Xbox', switch:' · Switch',switch2:' · Switch'})[String(id).split('@').pop()] || ' · PC';
const mcLabel = x => {
  const score = mcOf(x);
  if (!mcShow()) return null;
  if (!score) return '—';
  return score + mcSuffix(mcId(x));
};
const mcCls = v => v === '—' ? 'unknown' : parseInt(v,10) >= 75 ? 'hi' : parseInt(v,10) >= 50 ? 'mid' : 'lo';
function mcLineInner(id, fallback) {
  const v=MC[id] || fallback;
  if (!v) return '<span class="mcs unknown">—</span><span>Metacritic</span>';
  const main=MC[id]?mcSuffix(id):' · PC';
  const other=(mcPlatforms[id] || []).filter(([platform])=>!main.endsWith(' · '+platform));
  return `<span class="mcs ${mcCls(v)}">${Number(v)}</span><span>Metacritic${main}</span>`+
    (other.length ? '<span class="mcCompare">'+other.map(([platform,score])=>`<span>${esc(platform)} <b>${Number(score)}</b></span>`).join('')+'</span>' : '')+
    (MCS[id]==='rawg'?'<button class="chip f" data-act="rawg|">Datos de RAWG</button>':'');
}
function mcLine(x, fallback) {
  const id=mcId(x);
  if (!id) return '';
  mcAsk([x],true);
  return `<div class="info mcline" data-mcid="${esc(id)}">${mcLineInner(id, fallback)}</div>`;
}
const mcPillD = x => { const v = mcLabel(x); return v == null ? '' : `<b class="mcs ${mcCls(v)}" data-noi18n>Metacritic ${v}</b>`; };
// las tarjetas de la fila de la Tienda, en el orden por nota de ahora, sin rehacerlas (las carátulas no parpadean y el foco se queda)
// (14-12-2026) el foco está en una tarjeta de la fila (te estás moviendo por ella): el elemento, o null
const railNav = () => { const a = document.activeElement; return a && a.closest && a.closest('#rail') && !$('ov').classList.contains('show') ? a : null; };
// (lo que se ve en la Tienda, delante en la cola de las notas: antes iba detrás de toda la biblioteca y tardaba minutos)
const mcFrontAt = {};
function mcFront(list, key) {
  if (!list || !list.length || Date.now() - (mcFrontAt[key] || 0) < 20e3) return;
  mcFrontAt[key] = Date.now();
  const L = list.slice(0, 60).map(x => { const id = mcId(x); return id ? { id, t: /^\d/.test(id) ? x.title : undefined, y: x.year || undefined } : null; }).filter(Boolean);
  L.forEach(o => mcAsked.add(o.id));
  api.metacritic(L, true, true).then(r => { if (mcPut(r)) mcRe(); }).catch(() => L.forEach(o => mcAsked.delete(o.id)));
}
const mcShow = () => tab === 'juegos' || tab === 'tienda';
// La tienda conserva el orden al recorrer una sección. La biblioteca usa las notas actuales.
const mcSnap = {};
const mcSnapReset = scope => { if (scope) delete mcSnap[scope]; else for (const k of Object.keys(mcSnap)) delete mcSnap[k]; };
function mcSortOf(x, scope) {
  const M = mcSnap[scope] || (mcSnap[scope] = new Map()), id = mcId(x) || ('t:' + (x && x.title));
  if (!M.has(id)) M.set(id, mcOf(x) ?? -1);
  return M.get(id);
}
let mcSnapSec = null;
let mcReT = null, mcAutoSince = null;
// Si al abrir la biblioteca aún no hay notas, la primera ficha es provisional.
// En cuanto el usuario navega, la selección le pertenece.
function mcAutoStart(unrated) {
  mcAutoSince = prefs.gSort === 'mc' && unrated ? lastInputAt : null;
}
function mcFollowFirst(list) {
  if (mcAutoSince !== lastInputAt || prefs.gSort !== 'mc' || launchingNow) return false;
  const first = list.firstElementChild, focus = document.activeElement;
  return first && (focus === first || (deskLib() && focus === document.body && first.dataset.k === dSel));
}
function mcRe() {
  for (const line of document.querySelectorAll('[data-mcid]')) {
    if (MC[line.dataset.mcid] || tab === 'juegos') {
      const html = mcLineInner(line.dataset.mcid);
      if (line.innerHTML !== html) line.innerHTML = html;
    }
  }
  // Agrupa respuestas sin aplazar la actualización si siguen llegando más notas.
  if (mcReT) return;
  mcReT = setTimeout(() => {
    mcReT = null;
    if (tab === 'juegos') mcBadgesLib();
    else if (tab === 'tienda') cardPaint();
  }, tab === 'juegos' && prefs.gSort === 'mc' ? 200 : 600);
}
function mcBadgesLib() {
  const desktop = deskLib(), list = $(desktop ? 'dGrid' : 'rail');
  const by = new Map((gameItems() || []).map(x => [x.key, x]));
  const rows = [], changed = new Set();
  for (const t of list.children) {
    const x = by.get(t.dataset.k);
    if (!x) continue;
    rows.push(t);
    const v = mcLabel(x), m = t.querySelector('.mcs');
    if (m && m.textContent === 'Metacritic ' + v) continue;
    changed.add(t);
    const h = desktop ? mcPillD(x) : `<b class="mcs tc ${mcCls(v)}" data-noi18n>Metacritic ${v}</b>`;
    if (m) { m.outerHTML = h; continue; }
    const dt = t.querySelector('.dT'), lab = t.querySelector('.lab');
    if (desktop && dt) dt.insertAdjacentHTML('beforeend', h); else if (lab) lab.insertAdjacentHTML('beforebegin', h);
  }
  if (!changed.size) return;
  if (desktop) deskLast = null;
  else railLast.html = null;
  if (prefs.gSort !== 'mc') return;

  // El resto ya está en orden. Mover solo las tarjetas modificadas mantiene el
  // foco, las imágenes cargadas y el vínculo de cada botón con su juego.
  const item = t => by.get(t.dataset.k);
  rows.sort((a, b) => G_BY.mc(item(a), item(b)));
  const focus = document.activeElement, follow = mcFollowFirst(list);
  let next = null, moved = false;
  for (let i = rows.length - 1; i >= 0; i--) {
    const t = rows[i];
    if (changed.has(t) && t.nextElementSibling !== next) {
      if (list.moveBefore) list.moveBefore(t, next);
      else list.insertBefore(t, next);
      moved = true;
    }
    next = t;
  }
  if (!moved) return;
  if (follow || focus?.matches('[data-act="gSorts"], [data-act="gSort|mc"], [data-act="dSort|mc"]')) {
    const first = rows[0].dataset.k;
    if (desktop) {
      list.scrollTop = 0;
      if (dSel !== first) deskSelect(first);
    } else {
      if (follow) rows[0].focus({ preventScroll: true });
      if (lastKey.juegos !== first) hero(first);
      railTo(rows[0], true);
    }
  } else if (list.contains(focus)) {
    if (document.activeElement !== focus) focus.focus({ preventScroll: true });
    if (desktop) focus.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    else railTo(focus, true);
  }
}
api.on('mcReady', got => { if (mcPut(got)) mcRe(); });
const appColor = a => /^#[0-9a-f]{6}$/i.test(a.c) ? a.c : '#485d97';
const appGlyph = a => B(a.id) || (a.id==='prime' ? '<span class="appWord primeMark" data-noi18n>prime</span>' :
  a.id==='disney' ? '<span class="appWord disneyMark" data-noi18n>Disney+</span>' : '') || I(a.local?'app-window':a.sc?'link':a.id==='chrome'?'globe':'film');
let appPending=null;
function appTransition(a) {
  const box=$('appTransition'), title=a.n||'App', motion=!fxOff();
  const source=motion&&(lastKey.apps==='app:'+a.id?$('hero').querySelector('.appStamp'):$('rail').querySelector(`[data-k="app:${CSS.escape(a.id)}"]`));
  const from=source&&source.getBoundingClientRect();
  const logo=appGlyph(a), wasOpen=!!a.open;
  box.style.setProperty('--brand',appColor(a));
  box.innerHTML=`<div class="appEmblem"><div class="appStamp">${logo}</div></div>
    <h2 data-noi18n>${esc(title)}</h2><p>${wasOpen?'Volviendo a la app…':'Abriendo…'}</p><div class="appPulse"></div>`;
  box.classList.add('show');
  if(!motion)return;
  const next=box.querySelector('.appStamp'), to=next.getBoundingClientRect();
  if(!to.width||!next.animate)return;
  const dx=from?.width?from.x+from.width/2-to.x-to.width/2:0;
  const dy=from?.width?from.y+from.height/2-to.y-to.height/2:24;
  const scale=from?.width?Math.max(.5,Math.min(1.7,from.width/to.width)):.84;
  next.animate([
    {transform:`translate3d(${dx}px,${dy}px,0) scale(${scale}) rotate(${from?.width?4:0}deg)`,easing:'cubic-bezier(.15,.78,.22,1)'},
    {transform:'translate3d(0,0,0) scale(1.035)',offset:.72,easing:'ease-out'},
    {transform:'none'}
  ],{duration:wasOpen?250:395});
}
function appFinish(id) {
  if (!appPending || (id && appPending!==id)) return;
  const pending=appPending;
  appPending=null;
  clearTimeout(pending.timeout);
  $('appTransition').classList.remove('show');
  if(pending.covered&&launchingNow==='_vfg')launchDone();
}
window.addEventListener('blur',()=>{if(!appPending?.covered)appFinish();});
const R = {
  juegos: {
    rail() {
      let items = gameItems();
      if (!items) return loadingTile('Buscando tus juegos…');
      if (!items.length) return tile('_none', 'rescan', { title: 'No se encontraron juegos', sub: 'Conecta tus tiendas en Cuentas', icon: I('search'), grad: '#151a24' });   // (el usuario: «lo de añadir un juego déjalo solo en el modo escritorio»)
      // PC y consola juntos: primero los que puedes jugar ya (instalados y de consola), por la última vez que los jugaste
      const f = gFiltNow();
      items = byFilt(items, f);
      if (gSearch) { const q = srchN(gSearch); items = items.filter(x => srchN(x.title).includes(q));
        if (!items.length) return tile('_gsearch', 'gSearch', { title: `Nada con «${gSearch}»`, sub: 'Pulsa A para buscar otra cosa', icon: I('search'), grad: '#151a24' }); }
      if (!items.length) return tile('_nofilt', 'gFilt|all', { title: f === 'm:playing' ? 'No estás jugando a nada' : f === 'm:done' ? 'Aún no hay juegos pasados' : 'Ningún juego con este filtro', icon: I('search'), grad: '#151a24' });
      items.sort(gSort(f));
      // (13-12-2026) la nota de toda la biblioteca, poco a poco y en segundo plano: primero las de los que se ven (los 24 primeros), y en la tarjeta
      mcAsk(items.slice(0, 24), true); mcAsk(items.slice(24));
      return items.map(x => x.g
        ? tile(x.key, 'focusHero', { img: x.img, title: x.title, plats: x.icons, dim: !x.g.installed, mc: mcLabel(x) })
        : tile(x.key, 'focusHero', { img: x.img, title: x.title, plats: x.icons, grad: '#151a24', dim: !!x.r, mc: mcLabel(x) })).join('');
    },
    hero(k) {
      if (k === '_load') { setBg(null, 'x'); return `<div class="kicker">Playnido</div><h1>Buscando tus juegos…</h1>`; }
      const gx = mkGhost(k); if (gx) return mkGhostHero(gx);
      if (k.startsWith('cg:')) { const e = activeConsoleGame(k); return e ? consoleHero(e) : ''; }
      if (k === '_gsearch') { setBg(null, 'x'); return `<div class="kicker">${I('search')} Buscar</div><h1>Sin resultados para «${esc(gSearch)}»</h1><p class="info">Pulsa A para buscar otra cosa</p>`; }
      if (k === '_nofilt') { setBg(null, 'x'); return `<div class="kicker">Filtro</div><h1>No hay juegos aquí</h1><p class="info">${prefs.gFilt === 'm:playing' || prefs.gFilt === 'm:done' ? `Ponte en un juego (en <b>Todos</b>) y pulsa <b>Options</b> (o la tecla <b>O</b>) → <b>${prefs.gFilt === 'm:playing' ? 'Lo estoy jugando' : 'Ya me lo he pasado'}</b>.<br>` : ''}Prueba con otro filtro, o con <b>Todos</b>.</p>`; }
      if (k === '_none') { setBg(null, 'x'); return `<div class="kicker">Biblioteca</div><h1>Tu biblioteca está vacía</h1><p class="info">No hay juegos instalados de Steam, Epic, GOG ni Xbox. Conecta tus tiendas en <b>Cuentas</b> y saldrán también los que tienes sin instalar.</p>`; }
      if (k === '_addGame') { setBg(null, 'x'); return `<div class="kicker">${I('plus')} Biblioteca</div><h1>Añadir un juego</h1><p class="info">Cualquier juego de este PC que no sea de una tienda (o de una que Playnido no lee): eliges su programa (.exe o un acceso directo) y sale en tu biblioteca para abrirlo desde aquí. No cuenta horas ni sale en tu perfil: solo valen las horas de las tiendas y las consolas.</p><div class="actions">${btn('Elegir el programa', 'addGameNC', 1, 'plus')}</div><p class="info muted">Se abre la ventana de Windows para elegir el archivo: con el ratón, o con el mando moviendo el cursor.</p>`; }
      const g = lib().find(x => x.key === k); if (!g) return '';
      setBg(g.hero || g.tile, g.title); trailer(g.store === 'steam' ? { id: g.id } : { title: g.title });
      const con=consoleOf(g), e=consoleIx().u.get(g.key)||con?.e, live=running.has(g.key);
      const store=(B(g.store)||I('gamepad-2'))+esc(STORE[g.store]||'Biblioteca')+(con?' · '+PLAT[con.cp].n:'');
      const status=live?'Jugando ahora':g.installed?'Instalado':'No instalado';
      return `${gameStatus(store,status,live||g.installed)}<h1>${esc(baseTitle(g.title))}</h1>
        <div class="gameMeta">${mcLine(g)}${gameFacts(e,libMin(g),libLast(g))}</div>
        <div class="actions gameActions">${g.custom ? playBtn(g) + btn('Quitar de Playnido', 'customDel|' + g.key, 0, 'trash-2') : g.installed ? playBtn(g) : btn('Instalar', 'install|' + g.key, 1, 'download') + (con && canPlayCon(con.cp) ? btn(`Jugar en ${PLAT[con.cp].n}`, 'conAsk|pc:' + g.key, 0, 'tv') : '')}${g.installed ? foBtn(g) : ''}${gameProgress(e)}</div>${optHint(g.key)}`;
    },
  },
  amigos: {
    // Primero los amigos de Playnido; con la otra pestaña, los de PlayStation, Steam, Xbox…
    rail() {
      return frSrc === 'pn' ? pnRail() : R.amigos.platRail();
    },
    platRail() {
      if (!accounts.psn && !accounts.steam && !accounts.xbox && !accounts.nsf)
        return friendPrompt('_noacc', 'Conecta una cuenta', 'PlayStation, Steam, Xbox o Switch', 'user-round-plus', 'tab|cuentas');
      if (!friends) return friendPrompt('_load', 'Buscando a tus amigos…', '', 'refresh-cw', 'noop');
      if (!friends.length && accounts.nsf && loadFriends.nsfErr)
        return friendPrompt('_none', 'No se pudo actualizar Switch', 'Reintentar', 'refresh-cw', 'frRetry');
      if (!friends.length) return friendPrompt('_none', 'No hay amigos', 'Otras plataformas', 'users');
      if (frPlat === 'switch' && accounts.nsf && !friends.some(x=>x.plat==='switch'))
        return friendPrompt('_none', 'Nintendo Switch', loadFriends.nsfErr ? 'No se pudo actualizar la lista' : 'Sin amigos visibles', 'users');
      if (frPlat !== 'all' && !friends.some(x=>x.plat===frPlat)) frPlat = 'all';
      return frSorted().filter(f => frPlat === 'all' || f.plat === frPlat).map(platformFriend).join('');
    },
    hero(k) {
      if (k.startsWith('pn:f:') || k.startsWith('pn:in:') || k.startsWith('pn:out:')) return pnHero(k);
      if (k.startsWith('fr:')) return R.amigos.platHero(k);
      setBg(null, 'amigos');
      const body = k.startsWith('pn:') ? pnHero(k) : k === '_load' ? '<h1>Buscando a tus amigos…</h1>' :
        `<h1>¿Quién está jugando?</h1><p class="info">Tus amigos de PlayStation, Steam, Xbox y Nintendo Switch.</p>
         <div class="actions">${btn('Cuentas', 'tab|cuentas', 1, 'link')}${loadFriends.nsfErr ? btn('Reintentar Switch','frRetry',0,'refresh-cw') : ''}</div>`;
      return `<div class="friendIntro"><div class="introSymbol">${I(k === 'pn:_off' ? 'wifi-off' : 'users')}</div>${body}</div>`;
    },
    platHero(k) {
      const f = (friends || []).find(x => frKey(x) === k); if (!f) return '';
      const state = f.state === 'playing' ? 'play' : f.state === 'online' ? 'on' : '';
      const status = state === 'play' ? 'Jugando' : state ? 'Conectado' : f.last ? 'Última vez: ' + fmtDate(f.last) : f.lastText || 'Desconectado';
      setBg(null, 'amigos');
      if (state === 'play' && f.game) trailer({ title: f.game });
      const steam = f.plat === 'steam';
      if (steam && state === 'play') frJoinCheck(k, f);
      return friendProfile(f, {
        network:f.plat, label:FR_PN[f.plat] || f.plat, state, status, device:state && f.device,
        art:state === 'play' && f.gameImg, game:state === 'play' && f.game,
        actions:(f.plat === 'switch' ? '' : btn('Ver su progreso', 'frProg|' + k, 1, 'trophy')) +
          (steam ? btn('Abrir el chat de Steam', 'frChat|' + k, 0, 'message-circle') : '') + friendAlerts(k),
        extra:prefs.frNotif === false ? '<p class="info muted">Los avisos de amigos están desactivados para todos en <b>Ajustes</b>.</p>' : ''
      });
    },
  },
  horas: {
    rail() {
      if (!games) return loadingTile('Cargando horas…');
      return progressItems().map(progressCard).join('') || `<button class="recordRow recordNone f" data-k="_none" data-act="${unified().length?'homePane|time':'tab|cuentas'}">${I(unified().length?'clock':'user-round-plus')}${unified().length?'Más jugados':'Conecta tus cuentas'}</button>`;
    },
    hero: progressHero,
  },
  logros: {
    rail() {
      const list = achievements();
      if (!accounts.psn && !accounts.xbox && !accounts.steam) return tile('_noacc', 'tab|cuentas', { wide: 1, title: 'Conecta una cuenta', sub: 'PlayStation, Xbox o Steam', icon: I('trophy'), grad: 'linear-gradient(135deg,#2b220a,#b8902a)' });
      return tile('_sum', 'focusHero', { wide: 1, title: 'Resumen de logros', icon: I('trophy'), grad: 'linear-gradient(135deg,#2b220a,#b8902a)' }) +
        list.map(a => tile(a.key, 'ach|' + a.key, { img: a.img, title: a.title, badge: `${a.plat} · ${a.pct || 0} %`, grad: '#151a24' })).join('');
    },
    hero(k) {
      if (k === '_noacc') { setBg(null, 'logros'); return `<div class="kicker">Logros</div><h1>Todos tus trofeos, juntos</h1><p class="info">Conecta PlayStation, Xbox o Steam en <b>Cuentas</b>.</p>`; }
      const list = achievements();
      if (k === '_sum') {
        setBg(null, 'logros');
        const ts = accounts.psn && accounts.psn.trophySummary;
        const done = list.filter(a => a.pct >= 100).length;
        return `<div class="kicker">Logros</div><h1>${list.reduce((s, a) => s + (a.cur || 0), 0)} logros conseguidos</h1>
          <p class="info">${list.length} juegos · ${done} completados al 100 %${ts ? `<br>Nivel de trofeos de PlayStation: <b>${ts.level}</b>` : ''}</p>${ts ? trophyRow(ts.earned || {}) : ''}`;
      }
      const a = list.find(x => x.key === k); if (!a) return '';
      setBg(a.kind === 'steam' ? steamCap(a.id, 'library_hero') : null, a.title);
      return `<div class="kicker">${esc(a.plat)}</div><h1>${esc(a.title)}</h1>
        ${progress(a.pct, `${a.cur} de ${a.total} · ${a.pct || 0} %`)}
        ${a.kind === 'psn' ? trophyRow(a.earned) : ''}${a.kind === 'xbox' ? `<p class="info">Gamerscore: <b>${a.gs}</b> de ${a.gsTotal}</p>` : ''}
        <div class="actions">${btn('Ver todos', 'ach|' + a.key, 1, 'trophy')}</div>`;
    },
  },
  tienda: {
    rail() {
      if (sec !== 'chollos') cholloHold = null;   // (los chollos se quedan en su sitio solo mientras sigues en su sección)
      if (sec !== mcSnapSec) { priceRank.clear(); mcSnapReset('shop:' + sec); mcSnapSec = sec; }   // (el orden por nota, con las notas de ahora: al entrar en la sección)
      // (el usuario: "quita Instant Gaming y demás de Claves; que abra la sección de canjear clave del launcher respectivo") solo canjear:
      // una casilla por tienda, que pide la clave y abre su página de canjear (la de Steam, Epic, PlayStation…) con la clave ya puesta
      if (sec === 'saldo') return giftRail();
      if (sec === 'claves') return REDEEM.map(([id, n, br]) => tile('k:' + id, 'redeemFor|' + id, { wide: 1, title: 'Canjear en ' + n, sub: microsoftKey(id) ? 'Introduce el código en Microsoft' : 'Escribe la clave y se abre su página de canjear', icon: (br && B(br)) || I('key'), grad: 'linear-gradient(135deg,#10243f,#2f6fd9)' })).join('');
      if (sec === 'buscar') {
        const s = shop['buscar:' + searchTerm];
        return tile('_search', 'search', { wide: 1, title: searchTerm ? `Buscar otra vez` : 'Buscar un juego', sub: searchTerm ? `«${searchTerm}»` : 'Con el teclado en pantalla', icon: I('search'), grad: 'linear-gradient(135deg,#10243f,#2f6fd9)' }) +
          (s ? (mcFront(s, 'buscar:' + searchTerm), sSorted(baseTitle.group(s)).map(shopTile).join('')) : '');   // (con su precio, como las demás secciones)
      }
      // (13-12-2026, el usuario: «crea una sección en Tienda sobre juegos que tienen muchísima rebaja de precio con alguna de las llaves respecto a lo
      // más barato en tiendas») Chollos en claves: cholloList
      if (sec === 'chollos') {
        // (14-12-2026, el usuario: «al moverse a la derecha, a veces el foco salta solo a la primera tarjeta») la lista se rehacía cada 3 s con los
        // chollos que iban llegando, en otro orden: la tarjeta elegida podía salir de la lista y el foco volvía a la primera. Ahora, mientras
        // sigues en la sección, lo que ya se ve se queda donde está (también lo que ha dejado de ser chollo) y lo nuevo va al final; el orden
        // nuevo, al volver a entrar (cholloHold: los ids en el orden de la fila)
        const fresh = cholloList(), byId = new Map([...(shop.chollos || []), ...fresh].map(x => [x.id, x]));
        const keep = cholloHold ? cholloHold.map(id => byId.get(id)).filter(Boolean) : null;
        const kept = new Set((keep || []).map(x => x.id));
        const L = shop.chollos = Object.assign(keep ? [...keep, ...sSorted(fresh.filter(x => !kept.has(x.id)))] : sSorted(fresh), { when: Date.now() });
        cholloFeed();
        // (14-12-2026: mientras se prepara el catálogo, no 2 sueltos: «Buscando chollos…» hasta que haya CH_MIN o se acabe de mirar)
        if (L.length) mcFront(L, 'chollos');
        const show = L.length >= CH_MIN || (L.length && !cholloBusy);
        cholloHold = show ? L.map(x => x.id) : null;
        return show ? L.map(shopTile).join('') : tile('_chollo0', 'sec|ofertas', { wide: 1, title: cholloBusy ? 'Buscando chollos…' : 'Ahora no hay chollos', sub: `Juegos de PC con una clave al menos un ${CH_PCT} % más barata que en las tiendas oficiales`, icon: I('price-tag'), grad: 'linear-gradient(120deg,#153731,#24584e)' });
      }
      if (sec === 'seguimiento') {
        const L = shop.seguimiento = Object.assign(watchList(), { when: Date.now() });
        if (L.some(x => x.pst === 'wait')) setTimeout(() => shopFill('seguimiento'), 0); else setTimeout(() => keyFill('seguimiento'), 0);
        mcFront(L, 'seguimiento');
        return L.length ? sSorted(L).map(shopTile).join('') : tile('_watch0', 'sec|populares', { wide: 1, title: 'Aún no sigues ningún juego', sub: 'En la ficha de un juego, «Añadir a Seguimiento»', icon: I('eye'), grad: 'linear-gradient(135deg,#10243f,#2f6fd9)' });
      }
      if (shopErr[sec]) return tile('_err', 'reloadSec', { title: 'Sin conexión', sub: 'Pulsa A para reintentar', icon: I('wifi-off'), grad: '#151a24' });
      const items = shop[sec];
      if (!items) { loadSec(sec); return loadingTile('Cargando juegos…'); }
      secFresh(sec);
      mcFront(items, sec);
      // (14-12-2026: ordenada por nota, los de consola van en su sitio por su nota -sin nota, al final-, no todos delante sin ella)
      const cm = conMix(sec, true) || [];
      if (cm.length) mcFront(cm, sec + ':con');
      return sSorted(baseTitle.group([...cm, ...items])).map(shopTile).join('');
    },
    hero(k) {
      if (k === '_load') { setBg(null, 'tienda'); return `<div class="kicker">Tienda</div><h1>Cargando juegos…</h1>`; }
      if (k === '_err') { setBg(null, 'err'); return `<div class="kicker">Tienda</div><h1>No se ha podido cargar</h1><p class="info">${esc(shopErr[sec] || '')}</p>`; }
      if (k === '_search') return searchIntro();
      if (k === '_chollo0') { setBg(null,'ofertas'); return '<div class="kicker">Claves</div><h1>'+(cholloBusy?'Comparando precios…':'Sin chollos por ahora')+'</h1><p class="info">Aquí aparecen claves que cuestan al menos un '+CH_PCT+' % menos que en tiendas oficiales.</p><div class="actions">'+btn('Ver ofertas','sec|ofertas',1,'discount')+'</div>'; }
      if (k === '_watch0') { setBg(null, 'seguimiento'); return `<div class="kicker">Tienda · Seguimiento</div><h1>Tu lista de seguimiento</h1><p class="info">Los juegos que quieres tener a la vista, con sus precios de todas las tiendas. Para añadir uno, en su ficha de la Tienda pulsa «Añadir a Seguimiento».</p>`; }
      if (k.startsWith('g:')) {
        const gk = k.slice(2), G = GIFT[gk]; if (!G) return '';
        setBg(null, 'saldo');
        return `<div class="kicker">Tienda · Saldo</div><h1>Tarjetas de saldo de ${esc(G[0])}</h1>
          <p class="info">Un código que se canjea en tu cuenta de ${esc(G[0])} y le suma saldo para comprar juegos o lo que quieras en su tienda. Compra solo tarjetas de tu región (<b>Ajustes › Región</b>): una de otro país no se puede canjear en tu cuenta.</p>
          <div class="actions buy">${giftCard(gk)}${gk === 'steam' ? '' : btn('Ver tarjetas en Instant Gaming', 'gift|' + gk, 1, 'store')}${btn('Ya tengo un código: canjearlo', 'redeemFor|' + G[2], 0, 'key')}${affNote(1)}</div>`;
      }
      if (k.startsWith('k:')) {
        const x = REDEEM.find(z => 'k:' + z[0] === k); if (!x) return '';
        setBg(null, 'claves');
        if (microsoftKey(x[0])) return `<div class="kicker">Tienda · Claves</div><h1>Canjear en ${esc(x[1])}</h1><p class="info">Escribe el código en la web de Microsoft. Si es un juego de PC, instálalo desde tu biblioteca y actualiza la lista.</p><div class="actions wrap">${btn('Canjear en Microsoft','redeemFor|ms',1,'key')}${btn('Abrir biblioteca','msLibrary',0,'library')}${btn('Actualizar juegos','refreshMS',0,'refresh-cw')}</div>`;
        return `<div class="kicker">Tienda · Claves</div><h1>Canjear una clave de ${esc(x[1])}</h1><p class="info">Pulsa <b>A</b>, escribe la clave con el teclado en pantalla (con o sin guiones) y se abre la página de canjear de ${esc(x[1])} con tu cuenta, con la clave ya puesta (si no se puede, queda copiada).</p>
          <div class="actions">${btn('Canjear en ' + esc(x[1]), 'redeemFor|' + x[0], 1, 'key')}</div>`;
      }
      const id = k.slice(2);
      // (heroIt: la ficha que se ve. x: su juego, también si ya no está en la lista, que se ha puesto al día; ord: sus tiendas oficiales, por orden)
      const x = shopItem(id) || (heroIt && heroIt.id === id && heroIt.x) || { id, title: '' };
      if (!heroIt || heroIt.id !== id) heroIt = { id };
      heroIt.x = x;
      setBg(bgImg(x), x.title);
      // Juegos de las tiendas de consola: la ficha ya viene con la lista (no son de Steam)
      if (!details[id] && x.store) details[id] = { title: x.title, desc: x.desc, genres: x.genres, price: null, others: [], console: x.store, at: Date.now() };
      // (la ficha de Steam no ha contestado en 3 intentos: sale con lo que se sabe -lo de la fila y lo guardado-, las consolas y las claves, como a
      // medias; pasados 2 minutos se vuelve a pedir)
      const failed = !details[id] && detFail[id] && Date.now() - detFail[id] < 2 * 60e3;
      // (12-12-2026, el usuario: «mejora lo rápido que cargan las cosas en la tienda y se ven los precios») al momento, lo que ya se sabe: lo de su
      // fila y lo guardado de otras veces (rowD, shopLearn). Lo que falta se pide al pararte en ella (cardAsk), cada cosa por su lado, y sale en cuanto llega,
      // en su sitio. Antes no salía ningún precio hasta tener los de todas las tiendas: de 3 a 8 segundos
      const d = details[id] || (failed ? { ...rowD(x), rowOnly: false, partial: true } : rowD(x));
      // (11-12-2026) los de las secciones Epic y GOG (juegos de PC que no son de Steam): las webs de claves, el precio de Epic e Instant
      // Gaming, por su nombre (tOff)
      const pcT = d.console === '25' || d.console === '7', tO = pcT ? tOff[id] : null;
      if (pcT && tO) Object.assign(d, { others: tO.others, stale: tO.stale, pricesAt: tO.pricesAt, pnOff: tO.pnOff });
      if (!shopKnown[id]) shopLearn([x]);
      cardAsk(id);
      const owned = ownedWhere(id, d.title || x.title);
      const p = d.price || x.price;
      const buy = [];
      if (!heroSoft) trailer(x.store ? { title: x.title, year: x.year } : { id });
      if (!storeExpanded()) return storeIntro(x,d,owned);
      {
        // Todas las ofertas en la moneda de tu región, ordenadas (la más barata va primero y marcada): gameOffers, lo mismo que enseña su
        // tarjeta de la fila (12-12-2026: antes cada una lo calculaba a su manera y no coincidían)
        const offers = gameOffers(id, x, d), pn = pnWait(id, x, d);
        // (el usuario: "que se vea de primeras el precio en todas las tiendas, el más barato en verde, y las claves igual") las dos tarjetas en la
        // ficha: tiendas oficiales y claves (la más barata de cada plataforma), cada una con la más barata marcada
        {
          const off = shopRows(offers.filter(o => !isKeyShop(o.id)), shopWait(id, x, d, pn));
          const kb = new Map();
          // (pedido: «sigue apareciendo solo Instant Gaming de keys»: antes, una sola por plataforma, la más barata, y casi siempre ganaba Instant Gaming) ahora, la más barata de cada tienda en cada plataforma
          for (const o of offers.filter(o => isKeyShop(o.id) && o.eur != null)) { const k = o.id + '|' + (o.kplat || 'pc'); if (!kb.has(k) || o.eur < kb.get(k).eur) kb.set(k, o); }
          // (las webs de claves sin precio, detrás, como enlace. Instant Gaming no: va en su tarjeta, a la derecha -igCard-)
          const keys = [...[...kb.values()].sort((a, b) => a.eur - b.eur), ...offers.filter(o => isKeyShop(o.id) && o.eur == null)].filter(o => o.id !== 'ig');
          const igOffer = offers.find(o => o.id === 'ig') || null, bestAll = offers.filter(o => o.eur != null).reduce((m, o) => Math.min(m, o.eur), Infinity);
          const g = offerCard(off, 'shops', 'store', 'Tiendas oficiales', 'El juego va directo a tu cuenta') +
            [...new Set(keys.map(o => o.id))].map(s => keyCard(keys.filter(o => o.id === s), isFinite(bestAll) ? bestAll : null)).join('') +
            igCard(igOffer, id, isFinite(bestAll) ? bestAll : null, igPlats(id, d), !!igPCBusy[id] || (!igPC[id] && !d.free && (pcT || !d.console)), igPcOf(id, d).out);
          if (g) { buy.push(`<div class="bgrid">${g}</div>`, affNote()); buy.many = true; }
          // (11-12-2026; Directiva 2005/29 modificada por la Ómnibus: un comparador dice qué tiendas compara) las webs de claves que salen son
          // solo las de los programas de afiliados de Playnido, no todo el mercado: lo dice la tarjeta «Claves» (antes, una línea al final; el
          // usuario: «no me gusta lo de poner IsThereAnyDeal y lo otro al final, quiero que aparezcan en la tienda los precios»)
          // (Instant Gaming sin precio en ninguna plataforma: sin su tarjeta -igCard, 12-12-2026-)
          if (offers.some(o => o.adj)) buy.push(`<div class="buyhead muted">* Con el descuento del código de afiliado y los gastos de la tienda</div>`);
          // (revisión legal, 10-12-2026: ExchangeRate-API pide «Rates By Exchange Rate API» como enlace en las páginas que usan su cambio)
          // (y si solo se ha usado para ordenar las que vienen en otra moneda, también)
          const rates = '<a class="alink f" href="https://www.exchangerate-api.com" data-act="openDoc|rates">Rates By Exchange Rate API</a>';
          if (offers.some(o => o.approx && o.eur != null)) buy.push(`<div class="buyhead muted">≈ Precio pasado a tu moneda al cambio del día: ${rates}</div>`);
          else if (offers.some(o => o.cur && o.eur != null)) buy.push(`<div class="buyhead muted">Precios en otra moneda ordenados con el cambio del día: ${rates}</div>`);
          // (IsThereAnyDeal: «You SHOULD provide a link to IsThereAnyDeal.com or mention IsThereAnyDeal API» -recomendado, no obligatorio-)
          // (11-12-2026: de IsThereAnyDeal ya solo sale el precio de Epic Games; su mención está en Ajustes › Tienda › De dónde salen los
          // precios y en las licencias, no al final de cada ficha: el usuario no la quería ahí)
          // (sin conexión, o las tiendas sin contestar al servidor: los últimos precios que había de las demás tiendas, con su fecha)
          // (12-12-2026: y lo guardado de las tiendas de consola que no contestan; la fecha, la del más antiguo de los que se ven)
          const oldP = [d.stale && d.pricesAt, ...Object.values(consP[id] || {}).map(c => c.retry && c.o && c.at)].filter(Boolean);
          if (oldP.length) buy.push(`<div class="buyhead muted">${I('wifi-off')} Precios de otras tiendas del ${esc(new Date(Math.min(...oldP)).toLocaleString(i18n.loc(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}: ahora no se pueden actualizar</div>`);
          // (10-12-2026; sin conexión) el precio de la tienda es el último guardado (el de la fila o el de su ficha), con su fecha
          const oldAt = d.steamAt || (d.console || d.partial || d.rowOnly ? shopOld[sec] || 0 : 0);
          if (oldAt) buy.push(`<div class="buyhead muted">${I('wifi-off')} Sin conexión: precios guardados del ${esc(new Date(oldAt).toLocaleString(i18n.loc(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}</div>`);
          if (d.partial && !d.console) buy.push(`<div class="buyhead muted">${I('clock')} Las demás tiendas no responden ahora mismo: se vuelve a mirar en unos minutos</div>`);
          buy.push(btn('Elegir tiendas', 'shopPick', 0, 'sliders-horizontal'));
          // (13-12-2026) Seguimiento: no en uno que ya está en otra de tus listas (Jugando, Pasados, No lo tengo): una sola por juego
          const wm = markOf(watchKey(x));
          if (!wm || wm === 'watch') buy.push(btn(wm ? 'Quitar de Seguimiento' : 'Añadir a Seguimiento', 'watch|' + id, 0, wm ? 'eye-off' : 'eye'));
        }
      }
      // (11-12-2026: Instant Gaming, siempre a mano, también mientras se buscaban los precios: un botón «Ver precio en Instant Gaming». 12-12-2026,
      // el usuario: «¿por qué das la opción de ver precio si no hay stock?»: ya no; su precio sale en su tarjeta en cuanto llega, si lo tiene)
      return `<div class="offerTop">${btn("Volver a la tienda","storeBack",0,"chevron-left")}<span>Comparar precios</span></div><div class="kicker">${x.platform ? esc(x.platform) + (d.genres && d.genres.length ? ' · ' : '') : ''}${d.genres && d.genres.length ? esc(d.genres.slice(0, 3).join(' · ')) : x.platform ? '' : 'Tienda'}${owned.length ? ` · <span class="ok">${I('circle-check')}Ya lo tienes en ${esc(owned.join(', '))}</span>` : ''}</div><h1>${esc(baseTitle(d.title || x.title))}</h1>
        ${mcLine(x,!x.store ? d.mc : null)}
        ${buy.many ? '' : `<p class="info clamp">${p ? `<span class="big">${eur(p.final)}</span>${p.discount ? ` <span class="strike">${eur(p.initial)}</span> (−${p.discount} %)` : ''}<br>` : ''}${esc(d.desc || '')}</p>`}
        <div class="actions buy">${buy.join('')}</div>`;
    },
  },
  consola: {
    rail() {
      if (!ceInfo) return loadingTile('Preparando la consola…');

      const C=consoleEntries();
      const empty=tile('_noCon','tab|cuentas',{wide:1,title:'Conecta tus cuentas',sub:'Añade tus juegos de consola',icon:I('log-in'),grad:'#151a24'});
      if(consoleView!=='links')return C.map(consoleGameCard).join('') || empty;
      if(!ceInfo.path)return tile('ceMissing', 'focusHero', {wide:1,title:'Consola no disponible',icon:I('triangle-alert'),grad:'#151a24'});
      const addRemote=!rpAny()&&!prefs.rpHide&&['ps5','xbox'].some(rpOwned);
      return srcList().map(sourceCard).join('')+(addRemote?`<button class="deviceCard deviceAdd f" data-k="rpAdd" data-act="rpAdd">${I('plus')}<b>Remote Play</b><small>${['ps5','xbox'].filter(rpOwned).map(k=>k==='ps5'?'PS5':'Xbox').join(' · ')}</small></button>`:'');
    },
    hero(k) {
      if (k.startsWith('cg:')) { const e = activeConsoleGame(k); return e ? consoleHero(e) : ''; }
      setBg(null, 'consola-ce');
      if (k === '_load') return `<div class="kicker">Consola</div><h1>Preparando la consola…</h1>`;
      if (k === 'ceMissing') return `<div class="kicker">${I('tv')} Consola</div><h1>${capInst && !capInst.error ? 'Instalando Playnido Capture' : 'Falta el programa de la consola'}</h1><p class="info">Sin él no se puede poner la consola en pantalla, ni con capturadora ni con Remote Play.</p>${capFaltaHtml()}<div class="actions wrap">${capFaltaBtns(1)}</div>`;
      if (k === '_noCon') return `<div class="kicker">${I('tv')} Consola</div><h1>Aún no hay juegos de consola</h1><p class="info">Conecta PlayStation, Xbox o Nintendo en <b>Cuentas</b> y aparecerán aquí, del último que jugaste al primero.</p>`;
      return recentConsoles();
    },
  },
  cuentas: {
    rail() {
      const acc = k => {
        const a = ACC_INFO[k], s = accounts[k];
        const n = s ? (s.owned ? s.owned.length : (s.games || []).length) : 0;
        return tile('acc:' + k, 'focusHero', { wide: 1, cls:s?'isLinked':'', title: a.n, sub: busy[k] ? 'Conectando…' : s ? `${s.user || 'Conectada'}${a.friends ? '' : ` · ${n} ${n === 1 ? 'juego' : 'juegos'}`}` : 'Sin conectar', icon: B(FR_BR[k])||a.icon(), grad: a.grad, badge: a.group });
      };
      // (12-12-2026, el usuario: «en Cuentas faltan EA y otras que sí salen en Canjear claves») las plataformas de PLATS, en su orden (las
      // mismas que Tienda › Claves): las que se conectan, con su cuenta (ACC_INFO; Nintendo con la de sus amigos de Switch); las que no tienen
      // forma oficial de conectarse (EA, Ubisoft, Microsoft Store), con sus juegos instalados y la web de su cuenta (pl:). Una cuenta que no
      // estuviese en PLATS, al final: que no se pierda ninguna
      const inP = new Set(PLATS.flatMap(p => p.acc || []));
      const cards=PLATS.map(p => p.acc ? p.acc.filter(k => ACC_INFO[k]&&accountMatches(k)).map(acc).join('')
        : !['pc','all'].includes(accountView)?'':tile('pl:' + p.id, 'focusHero', { wide: 1, title: p.n, sub: platSub(p), icon: (p.br && B(p.br)) || I('store'), grad: p.grad, badge: 'PC' })).join('') +
        Object.keys(ACC_INFO).filter(k => !inP.has(k)&&accountMatches(k)).map(acc).join('');
      return cards||tile('_noLink','homePane|all',{title:'Ver todas',icon:I('layers'),grad:'#2f6fd9'});
    },
    hero(k) {
      if(k==='_noLink'){
        setBg(null,'cuentas');
        return `<div class="kicker">Cuentas</div><h1>Sin cuentas conectadas</h1><div class="actions">${btn('Ver todas','homePane|all',1,'layers')}</div>`;
      }
      if (k.startsWith('pl:')) {
        const p = PLATS.find(z => z.id === k.slice(3)); setBg(null, 'cuenta-' + k.slice(3));
        if (!p) return '';
        const n = platGames(p);
        // (sin inventar nada: sus juegos instalados -los que Playnido ya encuentra en este PC-, la web de su cuenta dentro de Playnido -con el
        // mando, como las tiendas- y canjear una clave suya, lo mismo que en Tienda › Claves)
        return `<div class="kicker">Tienda de PC · ${esc(p.n)}</div><h1>${esc(p.n)}</h1><p class="info">${esc(p.what)}<br><br>${platSub(p)}</p>
          <div class="actions wrap">${n ? btn('Ver sus juegos', 'accGames|' + p.store, 1, 'library') : ''}${p.id === 'ms' ? btn('Actualizar juegos','refreshMS',0,'refresh-cw') + btn('Abrir biblioteca','msLibrary',0,'library') : ''}${btn('Ver mi cuenta', 'accWeb|' + p.id, !n, 'globe')}${btn('Canjear una clave', 'redeemFor|' + p.id, 0, 'key')}</div>
          <p class="info muted">Su web se abre dentro de Playnido y se maneja con el mando.</p>`;
      }
      const id = k.slice(4), a = ACC_INFO[id], s = accounts[id];
      setBg(null, 'cuenta-' + id);
      if (!a) return '';
      if (busy[id]) return `<div class="kicker">${a.n}</div><h1>${a.friends ? 'Buscando a tus amigos…' : `Trayendo tus juegos de ${a.n}…`}</h1><p class="info">La primera vez tarda un poco.</p>`;
      if (!s) {
        const acts = id === 'xbox' ? btn('Abrir xbl.io', 'xblSite', 0, 'log-in') + btn('Escribir clave', 'xblKey', 1, 'keyboard') : btn('Conectar', 'connect|' + id, 1, 'log-in');
        return `<div class="kicker">${a.group === 'PC' ? 'Tienda de PC' : 'Consola'} · ${a.n}</div><h1>Conecta ${a.n}</h1><p class="info">${esc(a.what)}<br>${esc(a.how)}</p><div class="actions">${acts}</div>`;
      }
      if (a.friends) return `<div class="kicker">${a.n} · conectada</div><h1>${esc(s.user || 'Tu cuenta')}</h1>
        <p class="info">${s.friends != null ? `<b>${s.friends}</b> <span>amigos</span><br>` : ''}Salen en la pestaña Amigos. La lista se pide solo cuando la miras, a través de nxapi-znca-api.</p>
        <div class="actions">${btn('Ver amigos', 'tab|amigos', 1, 'users')}${btn('Qué es nxapi-znca-api', 'nsfInfo', 0, 'info')}${btn('Desconectar', 'disconnect|' + id, 0, 'log-out')}</div>`;
      const extra = id === 'nintendo' && s.source === 'control' ? '<br>Ahora las horas salen de Control Parental, que solo guarda parte de tu historial. Pulsa <b>Mejorar horas</b> para usar el historial completo de tu cuenta.' : '';
      const canBrowse=a.group==='PC'&&lib()?.some(g=>g.store===id);
      return `${accountOverview(id,s)}
        <p class="info">${s.synced ? `Actualizado · ${new Date(s.synced).toLocaleString(i18n.loc())}` : ''}${extra}</p>
        <div class="actions">${id === 'nintendo' && s.source === 'control' ? btn('Mejorar horas', 'connect|nintendo', 1, 'log-in') : ''}${btn('Actualizar', 'sync', !(id === 'nintendo' && s.source === 'control'), 'refresh-cw')}${canBrowse?btn('Ver sus juegos','accGames|'+id,0,'library'):''}${btn('Desconectar', 'disconnect|' + id, 0, 'log-out')}</div>`;
    },
  },
  noticias: { rail:newsRail, hero:newsHero },
  apps: {
    rail() {
      if (!appsList) { preloadApps(); return loadingTile('Tus apps'); }
      const t = a => tile('app:' + a.id, 'openApp|' + a.id, { wide: 1, cls:'appTile', title: a.n, badge:a.open ? 'En uso' : '', icon: appGlyph(a), grad: a.g });
      // (el usuario: «debajo de Chrome, una pestañita de accesos directos») la pestaña de accesos directos: las webs guardadas como apps
      if (appsView === 'sc') return tile('scBack', 'appsView|main', { wide: 1, title: 'Volver a las apps', icon: I('arrow-back'), grad: 'linear-gradient(135deg,#141822,#2a3142)' }) +
        appsList.filter(a => a.sc).map(t).join('') +
        tile('scNew', 'scNew', { wide: 1, title: 'Añadir acceso directo', sub: 'Una web como app', icon: I('plus'), grad: 'linear-gradient(135deg,#1b1f2a,#3a4256)' }) +
        tile('scProg', 'scProg', { wide: 1, title: 'Añadir un programa', sub: 'Una app de este PC', icon: I('app-window'), grad: 'linear-gradient(135deg,#1b1f2a,#3a4256)' });
      const main = appsList.filter(a => !a.sc), n = appsList.length - main.length, i = main.findIndex(a => a.id === 'chrome');
      const scTile = tile('scTab', 'appsView|sc', { wide: 1, title: 'Accesos directos', sub: n ? n === 1 ? '1 guardado' : `${n} guardados` : 'Webs como apps', icon: I('link'), grad: 'linear-gradient(135deg,#141822,#3a4256)' });
      // (12-12-2026, el usuario: quitar «Apps» de Ajustes) lo que allí había -cerrar las que no usas, el mando en las apps, la imagen de
      // YouTube- está ahora aquí, al final de la fila
      const cfg = tile('appsCfg', 'focusHero', { wide: 1, title: 'Ajustes de las apps', sub: prefs.appsIdle !== false ? 'Se cierran las que no usas' : 'No se cierran solas', icon: I('settings'), grad: 'linear-gradient(135deg,#0f2a1c,#1db954)' });
      return main.map((a, j) => t(a) + (j === i ? scTile : '')).join('') + (i < 0 ? scTile : '') + cfg;
    },
    hero(k) {
      setBg(null, 'apps');
      if (k === 'appsCfg') return `<div class="kicker">${I('settings')} Apps</div><h1>Ajustes de las apps</h1><p class="info">Spotify, Discord, Netflix… gastan memoria aunque no las uses. Si no están delante ni suenan en 10 minutos (Discord en una llamada sí suena), se cierran solas. Lo mismo mientras juegas: más memoria para el juego.</p>
        <div class="actions wrap">${btn('Cerrar las que no uso', 'prefSet|appsIdle|1', prefs.appsIdle !== false, prefs.appsIdle !== false ? 'check' : '')}${btn('No cerrarlas', 'prefSet|appsIdle|0', prefs.appsIdle === false, prefs.appsIdle === false ? 'check' : '')}</div>
        <p class="info">El mando en las apps (Spotify, Discord, Netflix en el navegador…): como ratón y teclado, o sin ratón: la cruceta mueve un recuadro por los botones, como en una consola.</p>
        <div class="actions wrap">${btn('Como ratón', 'prefSet|appPad|1', prefs.appPad !== false, prefs.appPad !== false ? 'check' : 'mouse')}${btn('Sin ratón', 'prefSet|appPad|0', prefs.appPad === false, prefs.appPad === false ? 'check' : 'gamepad-2')}</div>
        <p class="info">Imagen mejorada en YouTube: más fluida y nítida. Desactivada, salvo que la actives aquí o en la tarjeta «Imagen» del menú rápido (con YouTube delante).</p>
        <div class="actions wrap">${btn('Activada', 'prefSet|webVfg|1', prefs.webVfg === true, prefs.webVfg === true ? 'check' : '')}${btn('Desactivada', 'prefSet|webVfg|0', prefs.webVfg !== true, prefs.webVfg !== true ? 'check' : '')}</div>${capCompsHtml()}` +
        // (10-12-2026, el usuario: «si no estoy metido en YouTube quita que aparezca si quiero mejorar la imagen») en Chrome y los accesos
        // directos, en su ficha (vfgBtns, 12-12-2026); las demás no la llevan (lib/apps.js sinMejora): Netflix y las demás se ven como las da el servicio; la mejora de vídeo de la gráfica, si la activas en su programa
        '<p class="info muted">En Chrome y en los accesos directos a webs se activa en cada uno, en su ficha. Netflix, Prime Video, Disney+ y las demás con protección de vídeo no la llevan: en ellas mejora la imagen tu gráfica, si tiene mejora de vídeo y la activas en su programa (RTX Video, en la app de NVIDIA).</p>';
      if (k === 'scTab' || k === 'scBack') return `<div class="kicker">${I('link')} Apps</div><h1>Accesos directos</h1><p class="info">Webs guardadas como apps: se abren a pantalla completa en Chrome y se manejan con el mando.</p>`;
      if (k === 'scProg') return `<div class="kicker">${I('app-window')} Accesos directos</div><h1>Añadir un programa</h1><p class="info">Cualquier app de este PC que no esté en la lista: eliges su programa (.exe o un acceso directo) y sale aquí, y se abre y se maneja con el mando como las demás.</p><div class="actions">${btn('Elegir el programa', 'scProg', 1, 'plus')}</div>`;
      if (k === 'scNew') return `<div class="kicker">${I('link')} Accesos directos</div><h1>Añadir acceso directo</h1><p class="info">Escribe la dirección de la web (twitch.tv, por ejemplo). También se puede crear desde el menú rápido (botón central › Apps) con la página que tengas abierta en Chrome.</p><div class="actions">${btn('Añadir', 'scNew', 1, 'plus')}</div>`;
      const a = (appsList || []).find(x => 'app:' + x.id === k);
      if (!a) return `<div class="kicker">Apps</div><h1>Apps</h1>`;
      const tv = a.how==='tv';
      const source = a.local ? 'Programa de Windows' : a.sc ? 'Acceso directo' : a.how==='app' ? 'Aplicación de Windows' :
        tv ? 'Versión para TV' : a.id==='chrome' ? 'Navegador' : a.how==='web' ? 'En Playnido' : 'Web oficial';
      const guide = tv ? [['d-pad','Mover'],['A','Elegir'],['B','Atrás'],['View','Volver a Playnido']] :
        [[prefs.appPad===false?'d-pad':'L',prefs.appPad===false?'Mover':'Cursor'],['A','Elegir'],['B','Atrás'],['Y','Teclado'],['R','Desplazar']];
      const color=appColor(a);
      $('bg').style.background = `radial-gradient(ellipse at 75% 37%, ${color}66,transparent 46%),linear-gradient(124deg,#0b0f19 22%,#151c2d 66%,#080b12)`;
      return `<div class="appFeature" style="--brand:${color}">
        <div class="appHeroArt" aria-hidden="true"><div class="appOrbit"></div><div class="appStamp">${appGlyph(a)}</div></div>
        <div class="kicker">${I(a.open?'circle-check':a.sc?'link':'app-window')}${a.open?'En uso · ':''}${source}</div>
        <h1 data-noi18n>${esc(a.n)}</h1>
        <p class="appDesc">${esc(a.id==='youtube'?'Vídeos, música y directos':a.id==='chrome'?'Tus páginas y pestañas a pantalla completa':a.sub || source)}</p>
        <div class="actions">${btn(a.open?'Continuar':'Abrir '+esc(a.n),'openApp|'+a.id,1,'play')}${a.sc?btn('Quitar acceso directo','scDel|'+a.id,0,'trash-2'):''}</div>${vfgBtns(a)}
        <div class="appGuide">${guide.map(([key,label])=>`<span><b data-noi18n>${key==='d-pad'?'✚':key}</b>${label}</span>`).join('')}</div>
        ${tv?'':'<p class="appHint">Botón central para volver a Playnido o cerrar la app.</p>'}
      </div>`;
    },
  },
  ajustes: {
    rail() {
      // (12-12-2026, el usuario: quitar de Ajustes «Buscar juegos», «Cuentas», «Ir al escritorio» y «Apps») los juegos se buscan solos al
      // arrancar y al volver a Playnido (gamesRescan); las cuentas tienen su pestaña; Windows, en Apagar › Volver a Windows; lo de las apps,
      // en la pestaña Apps (su tarjeta «Ajustes de las apps»)
      const panels={
        shops:()=>tile('shops', 'focusHero', { wide: 1, title: 'Tiendas del comparador', sub: shopCount(), icon: I('store'), grad: 'linear-gradient(135deg,#0f2a1c,#2f9a5c)' }),
        cons:()=>tile('cons', 'focusHero', { wide: 1, title: 'Mis consolas', sub: CON_GROUPS.filter(g => myGroups().includes(g[0])).map(g => g[1]).join(' · ') || 'Ninguna', icon: I('gamepad-2'), grad: 'linear-gradient(135deg,#0d1f3a,#2f6fd9)' }),
        capture:()=>tile('capture', 'focusHero', { wide: 1, title: 'Capturadora', sub: !capOn() ? 'No tengo' : capInst && !capInst.error ? 'Instalándose…' : ceInfo && !ceInfo.path ? 'Falta el programa de captura' : 'Tengo capturadora', icon: I('tv'), grad: 'linear-gradient(135deg,#1a1030,#6a3fd0)' }),
        remote:()=>tile('remote', 'focusHero', { wide: 1, title: 'Remote Play', sub: rpAny() ? ['ps5', 'xbox'].filter(rpOn).map(k => k === 'ps5' ? 'PS5' : 'Xbox').join(' · ') : 'Sin añadir', icon: I('wifi'), grad: 'linear-gradient(135deg,#0b1a33,#2a5bd7)' }),
        bt:()=>tile('bt', 'focusHero', { wide: 1, title: 'Bluetooth', sub: btSub(), icon: I('bluetooth'), grad: 'linear-gradient(135deg,#0a1a3a,#1f5fd0)' }),
        wifi:()=>tile('wifi', 'qcPanel|wifi', { wide: 1, title: 'Wi‑Fi', sub: 'Redes y conexión', icon: I('wifi'), grad: 'linear-gradient(135deg,#0b1a33,#2a7ad7)' }),
        display:()=>tile('display', 'focusHero', { wide: 1, title: 'Pantalla', sub: dispSub(), icon: I('monitor'), grad: 'linear-gradient(135deg,#0d1a2e,#2f5fa8)' }),
        fpsobj:()=>tile('fpsobj', 'focusHero', { wide: 1, title: 'FPS objetivo', sub: foSub(), icon: I('gauge'), grad: 'linear-gradient(135deg,#1c1030,#7a3fd0)' }),
        sound:()=>tile('sound', 'qcPanel|sound', { wide: 1, title: 'Sonido', sub: 'Volumen y salida de audio', icon: I('volume-2'), grad: 'linear-gradient(135deg,#1a1030,#5a3fd0)' }),
        storage:()=>tile('storage', 'focusHero', { wide: 1, title: 'Almacenamiento', sub: stoSub(), icon: I('hard-drive'), grad: 'linear-gradient(135deg,#0d2030,#2a86b8)' }),
        hidden:()=>tile('hidden', 'focusHero', { wide: 1, title: 'Juegos que no tengo', sub: (n => n === 1 ? '1 juego quitado' : `${n} juegos quitados`)(Object.values(marks()).filter(m => m.s === 'hidden').length), icon: I('eye-off'), grad: 'linear-gradient(135deg,#2a1a10,#b0703a)' }),
        uimode:()=>(ui.forced ? '' : tile('uimode', 'uiToggle', { wide: 1, title: 'Modo de Playnido', sub: desk() ? 'Escritorio' : ui.anchor === false ? 'Consola, como una app' : 'Consola', icon: I(desk() ? 'monitor' : ui.anchor === false ? 'app-window' : 'gamepad-2'), grad: 'linear-gradient(135deg,#1a2238,#5a6fd9)' })),
        startup:()=>tile('startup', 'startup', { wide: 1, title: 'Iniciar con Windows', sub: START_N[startInfo.mode] || '…', icon: I('power'), grad: 'linear-gradient(135deg,#102a28,#1f9a8a)' }),
        frNotif:()=>tile('frNotif', 'frNotif', { wide: 1, title: 'Avisos de amigos', sub: prefs.frNotif !== false ? 'Activados' : 'Desactivados', icon: I('user-round-plus'), grad: 'linear-gradient(135deg,#10243f,#3a7ad9)' }),
        lang:()=>tile('lang', 'focusHero', { wide: 1, title: 'Idioma', sub: langName(i18n.lang()), icon: I('languages'), grad: 'linear-gradient(135deg,#1a1030,#8a3fd0)' }),
        region:()=>tile('region', 'focusHero', { wide: 1, title: 'Región', sub: regionName(regionInfo.cur), icon: I('globe'), grad: 'linear-gradient(135deg,#0f2433,#2a8ad0)' }),
        update:()=>tile('update', 'focusHero', { wide: 1, title: 'Buscar actualizaciones', sub: upd.info && upd.info.available ? `Nueva: Playnido ${upd.info.latest}` : `Playnido ${upd.version || ''}`, icon: I(upd.info && upd.info.available ? 'download' : 'refresh-cw'), grad: 'linear-gradient(135deg,#0f2a1c,#2ab07a)' }),
        fb:()=>tile('fb', 'focusHero', { wide: 1, title: 'Ideas y problemas', sub: (fbList || []).some(t => t.fresh) ? 'Tienes respuestas nuevas' : 'Habla con el desarrollador', icon: I('chat'), grad: 'linear-gradient(135deg,#0f2a22,#2fa37a)' }),
        affil:()=>tile('affil', 'focusHero', { wide: 1, title: 'Enlaces de afiliado', sub: prefs.affiliate !== false ? 'Activados' : 'Desactivados', icon: I('ticket'), grad: 'linear-gradient(135deg,#2a1a10,#d0903a)' }),
        about:()=>tile('about', 'focusHero', { wide: 1, title: 'Acerca de y licencias', sub: 'Términos, privacidad y licencias', icon: I('info'), grad: 'linear-gradient(135deg,#141a2a,#5a6f9a)' })
      };
      return settingTab()[3].map(key=>panels[key]()).join('');
    },
    hero(k) {
      setBg(null, 'ajustes');
      if (k === 'fb') return fbHero();
      if (k === 'about') return `<div class="kicker">Ajustes · Acerca de</div><h1>Playnido ${esc(upd.version || '')}</h1>
        <p class="info">Launcher gratuito para Windows, de un desarrollador independiente. No está afiliado, patrocinado ni respaldado por Sony, Microsoft, Nintendo, Valve, Epic Games, GOG, Riot Games, NVIDIA, AMD, Intel ni ninguna otra empresa que salga en la app.</p>
        <p class="info muted">PlayStation, Xbox, Nintendo Switch, Steam y las demás marcas y logotipos son de sus dueños: aquí solo identifican sus servicios. Las carátulas, tráilers, precios y noticias también son de sus dueños y se cargan desde su origen.</p>
        <p class="info muted">Playnido Capture usa NVIDIA® DLSS, Intel® XeSS y AMD FidelityFX™ Super Resolution, de sus fabricantes y sin cambios.</p>
        <div class="actions wrap">${btn('Licencias y avisos', 'openLic', 1, 'scale')}${btn('Términos de uso', 'openDoc|terms', 0, 'file-text')}${btn('Privacidad', 'openDoc|privacy', 0, 'shield-check')}${btn('Aviso legal', 'openDoc|legal', 0, 'info')}</div>
        <p class="info muted">Precios de las webs de claves: los catálogos que las propias tiendas dan a sus afiliados, e Instant Gaming; el de Epic Games, de IsThereAnyDeal. Cambio de moneda: Rates By Exchange Rate API y el Banco Central Europeo (Frankfurter).</p>
        <div class="actions wrap">${btn('IsThereAnyDeal', 'openDoc|itad', 0, 'link')}${btn('Rates By Exchange Rate API', 'openDoc|rates', 0, 'link')}</div>`;
      if (k === 'shops') return `<div class="kicker">Ajustes · Tienda</div><h1>Tiendas del comparador</h1><p class="info">Las que salen al comparar el precio de un juego.</p>
        <p class="info muted">Tiendas (el juego va directo a tu cuenta)</p>
        <div class="actions wrap">${SHOPS.filter(z => !z[2]).map(([id, n]) => btn(esc(n), `shopTog|${id}`, shopOn(id), shopOn(id) ? 'check' : 'plus')).join('')}</div>
        <p class="info muted">Webs de CLAVES (te dan una clave para canjear en Steam, Epic…; no una cuenta). Solo se comparan estas, las que tienen a Playnido como afiliado: hay más en el mercado.</p>
        <div class="actions wrap">${SHOPS.filter(z => z[2]).map(([id, n]) => btn(esc(n), `shopTog|${id}`, shopOn(id), shopOn(id) ? 'check' : 'plus')).join('')}</div>
        <p class="info muted">Los precios vienen de cada tienda, en la moneda de tu región (<b>Ajustes › Región</b>). El de Epic Games lo da <a class="alink f" href="https://isthereanydeal.com" data-act="openDoc|itad">IsThereAnyDeal</a>, que no es una tienda.</p>`;
      if (k === 'cons') return `<div class="kicker">Ajustes · Consolas</div><h1>Mis consolas</h1><p class="info">Solo salen los juegos de las que marques. Las horas y logros del resto siguen en <b>Progreso</b>.</p>
        <div class="actions wrap">${CON_GROUPS.map(([g, n]) => { const on = myGroups().includes(g); return btn(n, `consTog|${g}`, on, on ? 'check' : 'plus'); }).join('')}</div>
        <p class="info">Juegos de consola en la pestaña Juegos (junto a los del PC):</p>
        <div class="actions wrap">${btn('Mostrarlos', 'prefSet|conInGames|1', prefs.conInGames !== false, prefs.conInGames !== false ? 'check' : '')}${btn('Quitarlos', 'prefSet|conInGames|0', prefs.conInGames === false, prefs.conInGames === false ? 'check' : '')}</div>`;
      if (k === 'capture') {
        const cfg = capOn() && ceInfo && ceInfo.path ? capCfgHtml() : '';
        return `<div class="kicker">Ajustes · Capturadora</div><h1 class="sm">Capturadora</h1><p class="info">${capOn()
          ? 'Abre el menú rápido con el botón central y entra en Consola para ajustar los FPS, el HDR y los reflejos de Enhanced RT. Enhanced FG necesita una pantalla a 100 Hz o más.'
          : 'Sin capturadora, la consola solo se juega por Remote Play (si lo usas). Tus juegos de consola, horas y logros se siguen viendo.'}</p>${capFaltaHtml()}
          <div class="actions wrap">${btn('Tengo capturadora', 'capSet|1', capOn(), capOn() ? 'check' : 'tv')}${btn('No tengo capturadora', 'capSet|0', !capOn(), !capOn() ? 'check' : 'power-off')}${capFaltaBtns(1)}</div>${capOn() ? rpOfferHtml() : ''}${ceInfo && ceInfo.path ? capCompsHtml() : ''}
          ${cfg}${cfg ? rtxHtml() : ''}${cfg && ceInfo.running ? '<p class="info muted">Cierra la consola para cambiar esto.</p>' : ''}
          ${cfg ? '<p class="info muted">¿Se ve en negro? En la PS5, ve a Ajustes › Sistema › HDMI y quita «Activar HDCP». El cable de la consola va al HDMI IN de la capturadora y, si es USB, mejor a un puerto USB 3 del PC (los azules).</p>' : ''}`;
      }
      if (k === 'remote') return rpHtml();
      if (k === 'display') return dispHtml();
      if (k === 'storage') return stoHtml();
      if (k === 'fpsobj') return foHtml();
      if (k === 'bt') return btHtml();
      if (k === 'wifi') return '<div class="kicker">Ajustes</div><h1>Wi‑Fi</h1><p class="info">Pulsa <b>A</b>: se abren las redes en el menú de Playnido, sin ventanas de Windows. Elige una y escribe la contraseña con el teclado en pantalla.</p><div class="actions">' + btn('Ver redes', 'qcPanel|wifi', 1, 'wifi') + '</div>';
      if (k === 'sound') return '<div class="kicker">Ajustes</div><h1>Sonido</h1><p class="info">Pulsa <b>A</b>: volumen del PC, silenciar y salida de audio (auriculares Bluetooth incluidos), en el menú de Playnido.</p><div class="actions">' + btn('Abrir sonido', 'qcPanel|sound', 1, 'volume-2') + '</div>';
      if (k === 'lang') return `<div class="kicker">Ajustes · Idioma</div><h1>Idioma</h1><p class="info">Toda Playnido en este idioma: los menús, los avisos, los tráilers (doblados o subtitulados, si los hay) y la consola.</p>
        <div class="actions wrap" data-noi18n>${LANGS.map(([v, n]) => btn(n, 'langSet|' + v, i18n.lang() === v, i18n.lang() === v ? 'check' : 'languages')).join('')}</div>`;
      if (k === 'update') return updHero();
      if (k === 'region') return `<div class="kicker">Ajustes · Región</div><h1>Región</h1><p class="info">El país de las tiendas: los precios de Steam, PlayStation, Xbox, Nintendo, Epic y GOG son los de allí, y en <b>Claves</b> solo salen las que se pueden canjear allí.</p>
        <div class="actions wrap regionList" data-noi18n>${regionList().map(r => btn(esc(r.n), 'regionSet|' + r.cc, regionInfo.cur === r.cc, regionInfo.cur === r.cc ? 'check' : 'globe')).join('')}</div>
        <p class="info muted">Los precios salen en la moneda de ese país. El idioma de Playnido va aparte, en <b>Idioma</b>.</p>`;
      if (k === 'affil') return `<div class="kicker">Ajustes · Tienda</div><h1>Enlaces de afiliado</h1><p class="info">Cuando abres una tienda desde Playnido (el comparador o las webs de claves) y esa tienda tiene programa de afiliados, el enlace lleva el código de Playnido: si compras, la tienda le da una pequeña comisión a Playnido. <b>A ti no te cuesta nada más</b> y el precio es el mismo. Nunca se cambia el código de otro ni las páginas que visitas por tu cuenta: las ofertas que vienen de IsThereAnyDeal se abren con su enlace, que puede llevar su código (no el de Playnido).</p>
        <div class="actions wrap">${btn('Activados', 'prefSet|affiliate|1', prefs.affiliate !== false, prefs.affiliate !== false ? 'check' : '')}${btn('Desactivados', 'prefSet|affiliate|0', prefs.affiliate === false, prefs.affiliate === false ? 'check' : '')}</div>`;
      if (k === 'hidden') { const H = Object.entries(marks()).filter(([, m]) => m.s === 'hidden').map(([k, m]) => ({ k, t: m.t }));
        return `<div class="kicker">Ajustes · Juegos</div><h1>Juegos que no tengo</h1><p class="info">${H.length ? 'Los que quitaste con <b>No lo tengo</b>. Pulsa <b>A</b> en uno para recuperarlo.' : 'Ninguno. Para quitar uno que ya no tienes: <b>Options</b> → <b>No lo tengo</b>.'}</p>
        ${H.length ? `<div class="actions wrap">${H.map(h => btn(esc(h.t), 'unhide|' + h.k, 0, 'plus')).join('')}</div>` : ''}`; }
      const t = {
        sound: ['Sonido', 'Los sonidos al moverte por Playnido.'],
        startup: ['Iniciar con Windows', `Ahora: <b>${START_N[startInfo.mode] || '…'}</b>.<br><br>` +
          '<b>No</b>: lo abres tú.<br>' +
          '<b>Con el escritorio</b>: Windows arranca normal y Playnido se abre encima (el escritorio se ve un instante).<br>' +
          '<b>Modo consola</b> (recomendado): el PC arranca directamente en Playnido, como una consola, sin escritorio ni barra de tareas. ' +
          'Para que no pida contraseña, activa el inicio de sesión automático de Windows.'],
        uimode: ['Modo de Playnido', `Ahora: <b>${desk() ? 'Modo escritorio' : 'Modo consola'}</b>.<br><br><b>Modo consola</b>: pantalla completa y mando.<br><b>Modo escritorio</b>: una ventana para ratón y teclado, con la biblioteca en cuadrícula o lista. Doble clic para jugar y clic derecho para más.`],
        trailers: ['Tráilers', 'Al pararte en un juego, su tráiler de fondo. Dentro de la ficha suena, y la música se calla mientras.'],
        bt: ['Bluetooth', ''],
        frNotif: ['Avisos de amigos', 'Un aviso cuando un amigo de PlayStation o Steam se pone a jugar. Si estás en un juego, llega como notificación de Windows.'],
        music: ['Música de fondo', 'Música tranquila mientras navegas. Se calla al jugar y en las tiendas.'],
        fs: ['Pantalla completa', 'Pantalla completa o ventana. También con <b>F11</b>.'],
      }[k] || ['', ''];
      return `<div class="kicker">Ajustes</div><h1>${t[0]}</h1><p class="info">${t[1]}</p>`;
    },
  },
  energia: {
    rail() {
      return PW.map(([k, n, ic, g]) => tile(k, k === 'quit' ? 'quit' : k === 'reposo' ? 'reposo' : 'pwAsk|' + k, { wide: 1, title: n, icon: I(ic), grad: g })).join('');
    },
    hero(k) {
      setBg(null, 'ajustes');
      const t = PW.find(p => p[0] === k) || PW[0];
      return `<div class="powerView"><span style="--power:${accentOf(t[3])}">${I(t[2])}</span><div><div class="kicker">Apagar</div><h1>${t[1]}</h1><p class="info">${t[4]}</p></div></div>`;
    },
  },
};
// Pestaña Apagar: [clave, nombre, icono, fondo, explicación]
const PW = [
  ['reposo', 'Reposo', 'monitor', 'linear-gradient(135deg,#0d1a2a,#2a5a8f)', 'La pantalla se apaga y Playnido espera en silencio. Cualquier botón del mando lo despierta al momento.'],
  ['suspender', 'Suspender', 'moon', 'linear-gradient(135deg,#1d1238,#6a4bd9)', 'El PC casi no gasta y vuelve justo donde lo dejaste. Se despierta con el botón de encendido (o con el mando, si el PC lo permite).'],
  ['reiniciar', 'Reiniciar', 'refresh-cw', 'linear-gradient(135deg,#2a2210,#c0902a)', 'Guarda antes: los juegos abiertos se cerrarán.'],
  ['apagar', 'Apagar el PC', 'power-off', 'linear-gradient(135deg,#2a1010,#b03030)', 'Guarda antes: los juegos abiertos se cerrarán.'],
  ['quit', 'Volver a Windows', 'log-out', 'linear-gradient(135deg,#151a24,#3a4560)', 'Cierra Playnido y abre el escritorio de Windows. Tus horas quedan guardadas.'],
];
// («Apagar» a secas es el nombre de la pestaña, que en los demás idiomas es «Power», «Ein/Aus»…: en el botón quedaba raro)
const PW_DO = { apagar: ['¿Apagar el PC?', 'Apagar el PC'], reiniciar: ['¿Reiniciar el PC?', 'Reiniciar'], suspender: ['¿Suspender el PC?', 'Suspender'] };

// Reposo: todo en negro (sin cursor) y la pantalla apagada; cualquier botón, tecla o ratón la vuelve.
// (los primeros 1,5 s no cuentan, para que soltar el botón que lo ha puesto no lo quite)
function restStart() {
  if (resting) return;
  while (closeOv()) {}
  resting = true; restAt = Date.now();
  trKill(); musicLevel();
  document.body.classList.add('resting');
  setTimeout(() => { if (resting) api.power('screenOff'); }, 1500);
  api.resting(true);
}
function restEnd() {
  if (!resting || Date.now() - restAt < 1500) return resting;
  resting = false;
  document.body.classList.remove('resting');
  api.power('screenOn'); musicLevel(); sound('start'); backToRail();
  api.resting(false);
  return true;
}
// (el usuario: «para salir del modo reposo he dado al botón del centro y se ha abierto Steam») en reposo, el botón central solo despierta
api.on('restWake', () => { if (resting) { restAt = 0; restEnd(); } });
document.addEventListener('keydown', e => { if (resting) { e.preventDefault(); e.stopImmediatePropagation(); restEnd(); } }, true);
for (const ev of ['pointerdown', 'click', 'wheel']) document.addEventListener(ev, e => { if (resting) { e.preventDefault(); e.stopImmediatePropagation(); if (ev !== 'click') restEnd(); } }, { capture: true, passive: false });
let restMv = null;
document.addEventListener('mousemove', e => {
  if (!resting) { restMv = null; return; }
  if (!restMv) restMv = [e.screenX, e.screenY];
  else if (Math.abs(e.screenX - restMv[0]) + Math.abs(e.screenY - restMv[1]) > 20) { restMv = null; restEnd(); }
}, true);

// Cursor del ratón en modo consola: oculto hasta que se mueve el ratón; se vuelve a ocultar a los 3 s quieto o al usar el mando o el teclado.
// (se mira cuánto se ha movido de verdad: Chromium también lanza mousemove cuando cambia lo que hay debajo del cursor)
let curPos = null;
const curHide = () => { clearTimeout(curHide.t); document.body.classList.add('nocur'); };
document.addEventListener('mousemove', e => {
  if (curPos && Math.abs(e.screenX - curPos[0]) + Math.abs(e.screenY - curPos[1]) < 4) return;
  const first = !curPos; curPos = [e.screenX, e.screenY]; if (first) return;
  document.body.classList.remove('nocur'); clearTimeout(curHide.t); curHide.t = setTimeout(curHide, 3000);
}, true);
document.addEventListener('keydown', curHide, true);
curHide();

// ---------- datos ----------
// Encendido: la animación corta al arrancar (en cuanto la interfaz está pintada) y al volver del reposo. En modo escritorio, nada
function bootFx(snd) {
  const b = document.body;
  if (desk()) { b.classList.remove('booting', 'bootGo'); return; }
  b.classList.remove('bootGo'); b.classList.add('booting'); void b.offsetWidth;
  // (el sonido, en cuanto sale el primer fotograma: la primera vez hay que preparar el audio, unos 100 ms que antes retrasaban la animación)
  requestAnimationFrame(() => { b.classList.add('bootGo'); b.classList.remove('booting'); if (snd) setTimeout(() => sound(snd)); });
  clearTimeout(bootFx.t); bootFx.t = setTimeout(() => b.classList.remove('bootGo'), 1500);
}
let booted = false;
const bootOnce = () => { if (!booted) { booted = true; bootFx('start'); setTimeout(warmStore, 8000); } };
api.on('sleep', () => { if (!desk() && !document.body.classList.contains('dormant') && !launchingNow) { trKill(); document.body.classList.add('booting'); } });
api.on('reboot', go => { if (desk()) return; if (go) bootFx('start'); else { trKill(); document.body.classList.add('booting'); } });
api.on('wake', () => { if (document.body.classList.contains('booting') && booted) setTimeout(() => bootFx('wake'), 900); });   // (la tele tarda un poco en dar imagen)
// quick (al arrancar): primero la lista de la última vez, al instante; luego la búsqueda de verdad y, si cambió algo, se pinta otra vez
async function loadGames(quick) {
  if (quick) {
    const [c, p] = await Promise.all([api.scanQuick(), api.playtime()]); api.bootMark('cache');
    pt = p || {};
    if (c) {
      games = c; render(); bootOnce();
      api.scan().then(g => { if (g && JSON.stringify(g) !== JSON.stringify(games)) { games = g; render(); } });
      return;
    }
  }
  games = null; render(); bootOnce();
  const [g, p] = await Promise.all([api.scan(), api.playtime()]);
  games = g; pt = p || {};
  render();
}
const loading = {};
// (10-12-2026; sin conexión) shopOld: la lista de esa sección es la última guardada, de esa fecha (la ficha lo dice); se vuelve a probar
// cada 2 minutos (quiet: sin tocar nada si sigue sin conexión) y, en cuanto hay conexión, sale la de ahora
const shopOld = {};
// (12-12-2026, el usuario: «mejora lo rápido que cargan las cosas en la tienda y se ven los precios») primero, al momento, la última lista guardada de la
// sección (storeSaved) con todo lo que se sabe de sus juegos (shopLearn); la de ahora se pide por detrás y, al llegar, se pone en su sitio (secMerge).
// Con menos de media hora (SEC_NEW), la guardada es la de ahora. Cada lista lleva de cuándo es (when) y cuántos son de la primera página (n0)
const SEC_NEW = 30 * 60e3, secKey = () => sec === 'buscar' ? 'buscar:' + searchTerm : sec, inSec = k => tab === 'tienda' && sec === k;
const secFresh = k => { if (!loading[k] && !shopOld[k] && shop[k].when && Date.now() - shop[k].when > SEC_NEW) setTimeout(() => loadSec(k), 0); };
const secPut = (k, L, at) => { L.when = at; L.n0 = L.length; shop[k] = L; delete shopErr[k]; };
async function secSaved(k) {
  const gen = shopGen, s = shop[k] ? null : await api.storeSaved(k).catch(() => null);
  if (!s || !s.items.length || gen !== shopGen || shop[k]) return;
  await shopLearn(s.items);
  if (gen === shopGen && !shop[k]) secPut(k, s.items, s.at);
}
async function loadSec(k, quiet) {
  if (loading[k]) return;
  const me = loading[k] = {}, gen = shopGen;
  try {
    if (!shop[k] && !quiet) {
      await secSaved(k);
      if (gen !== shopGen) return;
      if (shop[k] && inSec(k)) render();
    }
    // (con algo que enseñar, al pasar de largo por la sección -LT / RT- no se pide nada)
    if (shop[k] && !quiet) { await new Promise(r => setTimeout(r, 200)); if (!inSec(k) || gen !== shopGen) return; shopFill(k); }
    if (shop[k] && !shopOld[k] && Date.now() - shop[k].when < SEC_NEW) return;
    if (!shop[k]) imgHost(k);
    // (si la llamada falla del todo, la sección no se queda «cargando» para siempre: sale el error, con «Pulsa A para reintentar»)
    const r = await api.storeSection(k).catch(e => ({ error: String((e && e.message) || e).replace(/^Error invoking remote method '\w+': (Error: )?/, '') }));
    if (gen !== shopGen) return;
    if (r.error || r.stale) {
      const had = !!shop[k];
      if (had) shopOld[k] = shop[k].when;
      else if (r.stale) { await shopLearn(r.items); secPut(k, r.items, r.at); shopOld[k] = r.at; }
      else if (!quiet || inSec(k)) shopErr[k] = r.error;
      if (shop[k]) { shopRetry(k); shopFill(k); }
      if (inSec(k)) { if (!had) render(); else if (lastKey.tienda) heroRefresh(lastKey.tienda); }
      return;
    }
    delete shopErr[k]; delete shopOld[k]; delete shopEnd[k];
    await shopLearn(r.items);
    if (gen !== shopGen) return;
    if (shop[k] && inSec(k) && railLast.tab === 'tienda' && $('rail').querySelector('[data-k^="s:"]')) secMerge(k, r.items);
    else { secPut(k, r.items, Date.now()); if (inSec(k)) render(); }
    shopFill(k);
  } finally { if (loading[k] === me) { loading[k] = false; moreNear(k); } else if (inSec(k) && !shop[k]) loadSec(k); }
}
// (mientras llega la lista, se va abriendo la conexión con el servidor de sus carátulas: al llegar, se bajan ya)
const IMG_HOST = { playstation: 'image.api.playstation.com', xbox: 'store-images.s-microsoft.com', nintendo: 'www.nintendo.com', epic: 'cdn1.epicgames.com', gog: 'images.gog-statics.com' };
const imgHost = k => { const l = document.createElement('link'); l.rel = 'preconnect'; l.href = 'https://' + (IMG_HOST[k] || 'shared.akamai.steamstatic.com'); document.head.append(l); setTimeout(() => l.remove(), 8000); };
const shopRetry = k => { clearTimeout(shopRetry[k]); shopRetry[k] = setTimeout(() => { if (shopOld[k]) loadSec(k, true); }, 120e3); };
// La lista de ahora, en el sitio de la que se estaba viendo: las carátulas que siguen son las mismas (no se vuelven a cargar) y el juego en el que estás
// no se mueve de su sitio: los demás se ponen alrededor en su orden de ahora. Lo que ya habías bajado de más (scroll infinito) sigue detrás
function secMerge(k, L) {
  const old = shop[k], rail = $('rail'), a = document.activeElement, inRail = !!(a && a.closest && a.closest('#rail')), cur = (lastKey.tienda || '').slice(2), i = old.findIndex(x => x.id === cur);
  const me = i >= 0 ? L.find(x => x.id === cur) || old[i] : null;   // (aunque ya no salga en la de ahora)
  let N = L.filter(x => x !== me);
  if (me) N.splice(Math.min(i, N.length), 0, me);
  const have = new Set(N.map(x => x.id));
  N.push(...old.slice(old.n0).filter(x => !have.has(x.id)));
  Object.assign(N, { when: Date.now(), n0: L.length, page: old.page, skipped: old.skipped });
  shop[k] = N;
  // Al refrescar una sección mixta conservar las consolas y la agrupación de ediciones.
  if ((prefs.sSort && prefs.sSort !== 'store') || k==='ofertas' || k==='populares' || baseTitle.group(N).length!==N.length) { render(); return; }
  const by = new Map([...rail.children].map(t => [t.dataset.k, t])), box = document.createElement('div');
  let at = rail.firstElementChild;
  for (const x of N) {
    let t = by.get('s:' + x.id); by.delete('s:' + x.id);
    if (!t) { box.innerHTML = shopTile(x); t = box.firstElementChild; }
    if (t === at) { at = at.nextElementSibling; continue; }
    if (t.isConnected && rail.moveBefore) rail.moveBefore(t, at); else rail.insertBefore(t, at);
    if (t.dataset.img) lazy.observe(t);
  }
  for (const t of by.values()) t.remove();
  shopBadges(k);
  if (inRail && document.activeElement !== a) { const el = a.isConnected ? a : rail.querySelector('.f'); el.focus({ preventScroll: true }); railTo(el, true); }
  if (lastKey.tienda) heroRefresh(lastKey.tienda);
}
// Lo guardado de esos juegos (main.js: storeKnown), sin pedir nada: con eso salen al momento su tarjeta y su ficha -el texto, Steam, GOG, las demás tiendas
// de PC y las de consola-, también sin internet. Lo de ahora lo sustituye al llegar (at: de cuándo es cada cosa). GOG y las de consola, que solo se miran al
// abrir la ficha, si son de hoy (OLD_P): un precio de hace días, en la fila, pasaría por el de ahora. El de antes sale solo si su tienda no contesta, con su fecha
const OLD_P = 24 * 3600e3;
async function shopLearn(L) {
  const need = L.filter(x => x.id && !shopKnown[x.id]), gen = shopGen;
  if (!need.length) return;
  for (const x of need) shopKnown[x.id] = {};
  let r = null; try { r = await api.storeKnown(need.map(x => ({ id: x.id, title: baseTitle(x.title), app: x.store ? '' : x.id, year: x.year }))); } catch {}
  if (!r || gen !== shopGen) return;
  for (const x of need) {
    const k = r[x.id]; if (!k) continue;
    shopKnown[x.id] = k;
    if (k.key && !keyP[x.id]) keyP[x.id] = { at: 0, v: k.key };   // (at 0: se pide igual lo de ahora -keyFill-)
    if (k.d && k.d.gog && Date.now() - k.d.at > OLD_P) { k.d.gog = null; k.d.gogOld = true; }
    for (const s in k.con || {}) { const c = consP[x.id] = consP[x.id] || {}; if (!c[s] && Date.now() - k.con[s].at < OLD_P) c[s] = { o: k.con[s].v, at: k.con[s].at, retry: 0 }; }
    cardPaint(x.id);
  }
}
// (10-12-2026, el usuario: «haz que haya los precios de todo») los precios de Steam que no llegaron con la lista (Steam tardó): se piden
// aparte (los de 40 juegos, una sola petición) y se ponen en su ficha de la fila, sin volver a pintarla entera
const fillBusy = {};
async function shopFill(k) {
  const L = shop[k];
  if (!L) return;
  keyFill(k);   // (11-12-2026: y las webs de claves de la fila)
  if (fillBusy[k]) return;
  const ids = [...new Set(L.filter(x => x.pst === 'wait').map(x => x.id))].slice(0,40);
  if (!ids.length) return;
  fillBusy[k] = true;
  let r = null;
  try { r = await api.storePrices(ids); } catch {} finally { fillBusy[k] = false; }
  const asked = new Set(ids);
  // Solo se reintentan respuestas incompletas, respetando la pausa que pida Steam.
  for (const x of L) if (x.pst === 'wait' && asked.has(x.id)) { const v = r && r[x.id]; if (v && v.price) { x.price = v.price; delete x.pst; delete x.pr; } else if (v && v.pst && v.pst !== 'wait' && v.pst !== 'off') x.pst = v.pst; else priceAgain(k, x, v && v.retry); }
  cardPaint();
  if (shop[k] && shop[k].some(x => x.pst === 'wait')) setTimeout(() => shopFill(k), 0);   // (los de una página -o la lista de ahora, secMerge- que llegó mientras tanto)
}
const againT = {};
function priceAgain(k, x, ms) {
  x.pr = (x.pr || 0) + 1;
  if (x.pr > 5) { x.pst = 'off'; return; }
  x.pst = 'retry';
  if (againT[k]) return;
  againT[k] = setTimeout(() => { againT[k] = 0; for (const y of shop[k] || []) if (y.pst === 'retry') y.pst = 'wait'; shopFill(k); }, Math.max(+ms || 0, Math.min(120e3, 1500 * 2 ** (x.pr - 1))));
}
// (12-12-2026) lo que va llegando -Steam, GOG, las consolas, las claves…- se pinta junto, como mucho una vez por fotograma: en la ficha que se ve y en la
// tarjeta de ese juego (sin id: en todas las de la fila)
const paintL = new Set(); let paintT = 0;
function cardPaint(id) { paintL.add(id || ''); if (!paintT) paintT = setTimeout(cardFlush, 16); }
function cardFlush() {
  const L = new Set(paintL), k = lastKey.tienda;
  clearTimeout(paintT); paintT = 0; paintL.clear();
  if (k && (L.has('') || L.has(k.slice(2)))) heroRefresh(k);
  shopBadges(secKey(), L.has('') ? null : L);
}
// (las pastillas de precio de la fila que se ve, en su sitio: sin reconstruir la fila, las carátulas no parpadean)
function shopBadges(k, only) {
  if (tab !== 'tienda' || secKey() !== k || !shop[k]) return;
  const rail = $('rail'), L = only ? shop[k].filter(x => only.has(x.id)) : shop[k];
  if (!L.length) return;
  for (const x of L) {
    const t = rail.querySelector(`[data-k="s:${CSS.escape(x.id)}"]`); if (!t) continue;
    // (12-12-2026: lo mismo que su ficha -tilePrices/priceSum-; antes, el precio de Steam de la fila)
    const tp = tilePrices(x), s = t.querySelector('small'); if (s) s.innerHTML = tp.ico + esc(tp.badge);
    const s2 = t.querySelector('small.k2'); if (s2) { s2.innerHTML = esc(tp.k2 || '').replace('\n', '<br>'); s2.classList.toggle('off', !tp.k2); }
    t.classList.toggle('dc', tp.dc);
    // (14-12-2026) la nota de Metacritic, en su sitio (tile: .mcs.tc), con el orden por nota
    const v = mcLabel(x), m = t.querySelector('.mcs.tc');
    if (v == null) { if (m) m.remove(); }
    else if (!m || m.textContent !== 'Metacritic ' + v) { const h = `<b class="mcs tc ${mcCls(v)}" data-noi18n>Metacritic ${v}</b>`; if (m) m.outerHTML = h; else t.querySelector('.lab').insertAdjacentHTML('beforebegin', h); }
  }
  railSync(k);
}
// (render() no vuelve a construir la fila si ya es la de ahora: solo si las tarjetas que hay son, una a una, las de la lista)
function railSync(k) {
  const rail = $('rail'), T = rail.querySelectorAll('[data-k^="s:"]'), L = shop[k];
  if (railLast.tab === 'tienda' && T.length === L.length && L.every((x, i) => T[i].dataset.k === 's:' + x.id)) { railLast.html = R.tienda.rail(); railLast.n = rail.childElementCount; }
}
// (11-12-2026) las webs de claves de los juegos de PC de la fila (tilePrices), de una vez (lib/storeapi.js: keyBatch; 3 horas). Sin
// respuesta, a la próxima
const keyP = {}, keyBusy = {};
// ---------- los juegos de tus consolas en Populares y Ofertas (13-12-2026) ----------
// (el usuario: «en la Tienda tienes que poner también los juegos de consolas si tenemos puesto que tenemos esas consolas») delante de los de PC, los
// de las tiendas de tus consolas (Ajustes › Mis consolas: myGroups): en Populares, los primeros de cada una; en Ofertas, los rebajados, de más a
// menos rebaja. Mezclados, uno de cada consola por turno. Sus listas se cargan solas la primera vez
const CON_SEC = { ps: 'playstation', xbox: 'xbox', switch: 'nintendo' };
let conMixBusy = false;
function conMix(k, list) {
  if (k !== 'populares' && k !== 'ofertas') return '';
  const ks = myGroups().map(g => CON_SEC[g]).filter(Boolean);
  const miss = ks.filter(c => !shop[c]);
  if (miss.length && !conMixBusy) {
    conMixBusy = true;
    (async () => { try { for (const c of miss) await loadSec(c, true).catch(() => {}); } finally { conMixBusy = false; if (inSec(k) && ks.some(c => shop[c])) render(); } })();
  }
  const per = ks.map(c => {
    const L = (shop[c] || []).filter(x => x && x.title);
    return k === 'ofertas' ? L.filter(x => x.price && x.price.discount > 0).sort((a, b) => b.price.discount - a.price.discount).slice(0, 8) : L.slice(0, 6);
  });
  const out = [];
  for (let i = 0; per.some(l => l[i]); i++) for (const l of per) if (l[i]) out.push(l[i]);
  if (list) return out;
  return out.map(shopTile).join('');
}
// ---------- Chollos en claves (13-12-2026) ----------
// Los juegos de PC de las filas de la Tienda ya cargadas (Populares, Ofertas, Novedades, los géneros, Seguimiento, lo buscado) cuya clave más barata
// (Instant Gaming, Key4Games: priceSum, lo mismo que la tarjeta) es al menos CH_PCT % y CH_EUR € más barata que la tienda oficial más barata. De más
// a menos rebaja. Solo claves que se sabe que son de ese juego (lib/storeapi.js k4Strict). Al abrirla se cargan Populares y Ofertas si no lo estaban
// (13-12-2026, el usuario: «solo salen 4 juegos, muy pocos») además de las filas, el catálogo de chollos (_kd: los 1.500 más vendidos de Steam con
// su precio, lib/storeapi.js dealPool, guardado en disco: sale al momento y sin conexión) y el umbral, del 40 % y 5 € al 30 % y 3 €
const CH_PCT = 30, CH_EUR = 3, CH_MIN = 20;
let cholloBusy = false, cholloT = null, cholloSig = '';
let cholloHold = null;
function cholloList() {
  const seen = new Set(), out = [];
  for (const [k, L] of Object.entries(shop)) {
    if (k === 'chollos' || !Array.isArray(L) || conSec(k)) continue;
    for (const x of L) {
      if (!x || seen.has(x.id) || !keyPC(x)) continue;
      seen.add(x.id);
      const sm = priceSum(x);
      if (!sm.key || !sm.off || !(sm.off.eur > 0) || sm.key.eur == null || sm.key.cur || sm.off.cur) continue;
      const pct = Math.round((1 - sm.key.eur / sm.off.eur) * 100);
      if (pct >= CH_PCT && sm.off.eur - sm.key.eur >= CH_EUR) out.push({ x, pct });
    }
  }
  return out.sort((a, b) => b.pct - a.pct).slice(0, 150).map(z => z.x);
}
// (lo que hace falta para tenerla: las filas y sus claves; mientras se está en ella, se rehace sola si cambia)
function cholloFeed() {
  if (!cholloBusy) {
    cholloBusy = true;
    (async () => {
      try {
        // (lo guardado del catálogo, ya; luego, si es viejo, el de ahora)
        if (!shop._kd) { const L = await api.storeDealPool('saved').catch(() => null); if (Array.isArray(L) && L.length) { shop._kd = L; keyFill('_kd'); } }
        for (const k of ['ofertas', 'populares', 'novedades']) { if (!shop[k]) await loadSec(k, true).catch(() => {}); if (shop[k]) await keyFill(k); }
        const L = await api.storeDealPool('fresh').catch(() => null);
        if (Array.isArray(L) && L.length) { shop._kd = L; await keyFill('_kd'); }
      } finally { cholloBusy = false; cholloRe(); }
    })();
  }
  clearInterval(cholloT);
  cholloT = setInterval(cholloRe, 3000);
}
function cholloRe() {
  if (!inSec('chollos')) { clearInterval(cholloT); cholloT = null; return; }
  const sig = cholloList().map(x => x.id).sort().join(',') + '|' + cholloBusy;
  if (sig !== cholloSig) { cholloSig = sig; render(); }
}
async function keyFill(k) {
  const L = shop[k];
  if (!L || keyBusy[k]) return;
  // (12-12-2026: lo que salió sin ninguna oferta se vuelve a mirar antes -20 minutos, como en lib/storeapi.js-: el catálogo de una web de claves se va llenando)
  // (y lo que no trae Key4Games, que es la que más se llena: lo guardado de lib/storeapi.js ya sabe si su catálogo está entero -full-; preguntarle no sale a la red si no hace falta)
  const want = L.filter(x => keyPC(x) && !(keyP[x.id] && Date.now() - keyP[x.id].at < (keyP[x.id].v.some(o => o.s === 'key4games') ? 3 * 3600e3 : 20 * 60e3))).slice(0, 120);
  if (!want.length) return;
  keyBusy[k] = true;
  let r = null; const gen = shopGen;
  // (13-12-2026) lo guardado en este PC, al momento -aunque sea de hace horas o no haya conexión-; lo de ahora, cuando llegue (abajo)
  try { const c = await api.storeKeySaved(want.map(x => ({ id: x.id, title: baseTitle(x.title), app: x.store ? '' : x.id, year: x.year }))); if (c && gen === shopGen) { let n = 0; for (const x of want) if (c[x.id] && !keyP[x.id]) { keyP[x.id] = { at: 0, v: c[x.id] }; n++; } if (n) cardPaint(); } } catch {}
  try { r = await api.storeKeyPrices(want.map(x => ({ id: x.id, title: baseTitle(x.title), app: x.store ? '' : x.id, year: x.year }))); } catch {} finally { keyBusy[k] = false; }
  if (gen !== shopGen) { keyFill(k); return; }   // (otra región: las de ahora)
  if (!r) return;
  // (nada de nada -sin conexión y sin nada guardado, o el servidor sin precios-: se vuelve a mirar a los 10 minutos, no a las 3 horas)
  const at = Object.keys(r).length ? Date.now() : Date.now() - 3 * 3600e3 + 10 * 60e3;
  for (const x of want) keyP[x.id] = { at, v: r[x.id] || [] };
  cardPaint();
  if (k === 'populares') igWarm(L);
  if (shop[k] && shop[k].some(x => keyPC(x) && !keyP[x.id])) setTimeout(() => keyFill(k), 0);   // (los de una página -o la lista de ahora- que llegó mientras tanto)
}
// Scroll infinito en las secciones de Steam (Populares, Ofertas, Novedades y los géneros): al acercarse al final de la fila se
// pide la página siguiente y se añade al final, sin redibujar (la ficha elegida no se mueve). Las tiendas de consola traen su lista entera
const steamSec = k => ['populares', 'ofertas', 'novedades'].includes(k) || SEC_GEN.includes(k);
const conSec = k => ['nintendo', 'playstation', 'xbox', 'epic', 'gog'].includes(k);
const shopEnd = {};
async function moreSec(k) {
  if (loading[k] || shopEnd[k] || !shop[k] || !(steamSec(k) || conSec(k))) return;
  const me = loading[k] = {}, gen = shopGen;
  // (Steam: desde qué puesto; las tiendas de consola, Epic y GOG: el número de página)
  const pg = (shop[k].page || 0) + 1;
  const r = await api.storeSection(k, conSec(k) ? pg : shop[k].length + (shop[k].skipped || 0)).catch(() => null);
  if (r && !r.error && gen === shopGen) await shopLearn(r.items || []);
  if (loading[k] === me) { loading[k] = false; setTimeout(() => moreNear(k), 0); }
  if (!r || r.error || gen !== shopGen || !shop[k]) return;
  shop[k].page = pg;
  const have = new Set(shop[k].map(x => x.id));
  const add = (r.items || []).filter(x => !have.has(x.id));
  shop[k].skipped = (shop[k].skipped || 0) + (r.items || []).length - add.length;
  if (!(r.items || []).length) { shopEnd[k] = true; return; }
  shop[k].push(...add);
  if (add.some(x => x.pst === 'wait')) setTimeout(() => shopFill(k), 0);   // (los precios que no llegaron con la página)
  else setTimeout(() => keyFill(k), 0);   // (11-12-2026: y las webs de claves de la página nueva)
  if (tab !== 'tienda' || sec !== k || inDetail() || !add.length) return;
  if (prefs.sSort && prefs.sSort !== 'store') { render(); return; }
  const rail = $('rail');
  const visible = new Set(baseTitle.group([...(conMix(k, true) || []), ...shop[k]]));
  const shown = new Set([...rail.querySelectorAll('[data-k^="s:"]')].map(t => t.dataset.k.slice(2)));
  if ([...shown].some(id => !visible.has(shopItem(id)))) { render(); return; }
  rail.insertAdjacentHTML('beforeend', add.filter(x => visible.has(x)).map(shopTile).join(''));
  for (const t of rail.querySelectorAll('[data-img]')) lazy.observe(t);
  railSync(k);
}
// (13-12-2026) pasando deprisa, el final de la fila llegaba mientras aún se cargaba la lista o la página de antes (loading) y ya no se pedía la
// siguiente hasta volver a moverse: al acabar esa, si el foco sigue en las últimas 10 tarjetas, la siguiente
function moreNear(k) {
  const a = document.activeElement, rail = $('rail');
  if (tab !== 'tienda' || secKey() !== k || !a || !a.closest || !a.closest('#rail') || !a.dataset.k || !a.dataset.k.startsWith('s:')) return;
  const all = rail.children; if ([...all].indexOf(a) >= all.length - 10) moreSec(k);
}
// ---------- Seguimiento: los juegos de la Tienda que sigues ----------
// (13-12-2026, el usuario: «Añade opción de añadir a lista de seguimiento juegos de la tienda y que se metan en la pestaña») en la ficha de un juego de
// la Tienda, «Añadir a Seguimiento» (con el mando: un botón más de la ficha); salen en Tienda › Seguimiento con sus precios, como en las demás
// secciones. Se guardan como las listas de Juegos (prefs.marks, s 'watch', una marca por juego) y, con cuenta de Playnido, van a tu cuenta como ellas
// -lib/pnserver.js; un servidor que aún no conoce 'watch' no la guarda y se queda en este PC-. De Steam, su número (steam:<id>); de las demás
// tiendas, tienda:<tienda>:<id>, y lo que hace falta para su tarjeta en prefs.watchSnap (su precio, el de su sección cuando está cargada)
const watchKey = x => x.store ? `tienda:${x.store}:${x.id}` : `steam:${x.id}`;
const watchMem = new Map();
function watchList() {
  const out = [], snap = prefs.watchSnap || {};
  for (const [k, e] of Object.entries(marksNow())) {
    if (e.s !== 'watch') continue;
    const c = mkCid(k, e), st = /^steam:(\d+)$/.exec(c), tm = /^tienda:([a-z0-9]{1,12}):(.{1,150})$/.exec(c);
    if (!st && !tm) continue;
    const id = st ? st[1] : tm[2], s = snap[c] || {};
    // (de otra tienda, el de su sección si está cargada: con su precio de ahora)
    const live = tm && Object.entries(shop).filter(([q]) => q !== 'seguimiento').map(([, l]) => (l || []).find(z => z.id === id && z.store === tm[1])).find(Boolean);
    let x = live || watchMem.get(c);
    if (!x) {
      x = st ? { id, title: e.t || s.title || id, tile: steamCap(id), hero: steamCap(id, 'library_hero'), price: null, pst: 'wait', year: s.year }
        : { id, title: e.t || s.title || id, tile: s.tile || e.i || null, hero: s.hero || null, store: tm[1], platform: s.platform, year: s.year, price: null };
      watchMem.set(c, x);
    }
    out.push(x);
  }
  return out.sort((a, b) => a.title.localeCompare(b.title));
}
async function watchToggle(id) {
  const x = shopItem(id) || (heroIt && heroIt.id === id && heroIt.x); if (!x) return;
  const key = watchKey(x), m = marks(), was = markOf(key), d = details[id] || {}, title = d.title || x.title || id;
  if (was && was !== 'watch') return;
  delete m[key]; delete m[mkAlt(key)];
  const snap = { ...(prefs.watchSnap || {}) };
  if (!was) { m[key] = { s: 'watch', t: title, ...(pnHttps(x.tile) ? { i: x.tile } : {}) }; if (x.store) snap[key] = { title, tile: x.tile || null, hero: x.hero || null, platform: x.platform || '', year: x.year || 0 }; }
  else delete snap[key];
  prefs = await api.prefs({ marks: m, hidden: [], watchSnap: snap });
  mkPush(key, key, was ? '' : 'watch', title, x.tile);
  sound('tab');
  if (sec === 'seguimiento' && tab === 'tienda') { if(was) leaveComparison(); const t = $('rail').querySelector(`[data-k="s:${CSS.escape(id)}"]`), nb = t && (t.nextElementSibling || t.previousElementSibling); if (was && nb) lastKey.tienda = nb.dataset.k; render(); }
  else heroRefresh('s:' + id);
  toast(was ? `${title}: quitado de Seguimiento` : `${title}: añadido a Seguimiento`);
}
// (el juego, como está en la sección que se ve -la misma tarjeta, el mismo precio-; si no, en cualquier otra)
const shopItem = id => { for (const l of [shop[secKey()], ...Object.values(shop)]) { const x = (l || []).find(i => i.id === id); if (x) return x; } return null; };
// (el usuario: «hay veces que la tienda se buguea y en algunos juegos no pone precios de nada»)
// - si la precarga ya estaba pidiendo la ficha que abres, la ficha no se repintaba al llegar y se quedaba en «Cargando ficha…»: ahora hay una
//   sola petición por juego, la ficha se repinta al llegar, venga de donde venga, y la que miras pasa delante en la cola (prio);
// - lo que aún estaba llegando (pending: las demás tiendas -el servidor de Playnido- o GOG) se vuelve a pedir a los 2,5 s mientras miras esa ficha (Playnido ya lo tendrá
//   guardado), 6 veces como mucho;
// - si no contesta, se vuelve a intentar a los 4 s mientras sigas en esa ficha, 3 veces
// - (12-12-2026) lo que va llegando antes que lo demás -Steam, las demás tiendas o GOG- sale ya (storePart; need: lo que aún falta)
const detLoading = {}, detFail = {}, detTries = {};
const lookingAt = id => tab === 'tienda' && lastKey.tienda === 's:' + id;
function fetchDetails(id, prio, again) {
  const x = shopItem(id), gen = shopGen;
  if (detLoading[id]) { const q = detLoading[id]; if (prio && !q.prio) { q.prio = true; api.storeDetails(id, x && x.title, true).catch(() => {}); } return q; }
  if (details[id] && !again) return Promise.resolve(details[id]);
  const p = api.storeDetails(id, x && x.title, !!prio).catch(() => null).then(d => {
    if (detLoading[id] === p) delete detLoading[id];
    if (gen !== shopGen) { cardPaint(id); return null; }
    const old = details[id];
    if (!d) {
      // (solo cuentan los fallos de la ficha que miras -también si la pidió la precarga y ya estás en ella-; al tercero, la ficha sale con
      // lo que hay -ver «failed» en la ficha-)
      if (!old && (prio || lookingAt(id))) {
        const n = detTries[id] = (detTries[id] || 0) + 1;
        if (n < 3) setTimeout(() => { if (!details[id] && lookingAt(id)) fetchDetails(id, true); }, 4000);
        else { detFail[id] = Date.now(); detTries[id] = 0; cardPaint(id); }
      }
      return old || null;
    }
    delete detFail[id]; delete detTries[id];
    d.at = Date.now();
    d.tries = d.pending ? ((old && old.pending && old.tries) || 0) + 1 : 0;
    if (d.pending && d.tries > 6) { d.pending = false; d.partial = true; }   // (sale como a medias: se vuelve a mirar en unos minutos)
    details[id] = d;
    // (12-12-2026) lo que sabe la ficha pasa a ser lo de su fila (keyP): si la ficha se olvida -al cambiar de idioma, la precarga de cada
    // 25 min-, su tarjeta sigue enseñando lo mismo que enseñaba la ficha, no lo de antes
    if (!d.pending && !d.partial && Array.isArray(d.others)) keyP[id] = { at: Date.now(), v: d.others.filter(o => o.eur != null).map(o => ({ s: o.storeID, eur: o.eur, cur: o.cur, orig: o.orig, src: o.src, disc: o.disc || 0, drm: o.drm || '', at: o.at || 0, url: o.url, url0: o.url0 || null })) };
    // (solo mientras la miras: lo de la precarga se completa al abrir esa ficha)
    if (d.pending) setTimeout(() => { if (details[id] === d && lookingAt(id)) fetchDetails(id, true, true); }, 2500);
    cardPaint(id);   // (y su tarjeta, con la web de claves más barata de su ficha)
    return d;
  });
  p.prio = !!prio; detLoading[id] = p;
  return p;
}
api.on('storePart', ({ id, d }) => {
  if (!detLoading[id]) return;   // (ya está entera)
  const o = details[id] || rowD(shopItem(id) || { id });
  details[id] = { title: o.title, desc: o.desc, genres: o.genres, date: o.date, mc: o.mc, free: o.free, soon: o.soon, price: o.price, tries: o.tries, ...d, at: Date.now() };
  cardPaint(id);
});
// (precios antes) lo que falta de una ficha se pide a los 120 ms de pararse en ella -al pasar de largo por la fila, nada- y cada cosa por su lado, sin que
// unas esperen a otras: su ficha con las demás tiendas de PC e Instant Gaming, ya; las tiendas de consola, un cuarto de segundo después. Luego, la ficha
// del juego de al lado -sin Instant Gaming: solo de la que miras- y los fondos de los dos, para que al pasar ya estén; y los de Instant Gaming en consolas
let askId = null, askTo = null, askAt = 0, askT = 0;
function cardAsk(id) {
  if (askId === id) { cardGo(id); return; }
  if (askTo === id) return;
  clearTimeout(askT); askId = null; askTo = id;
  askT = setTimeout(() => {
    askTo = null;
    if (!lookingAt(id)) return;
    askId = id; askAt = Date.now(); cardGo(id);
    askT = setTimeout(() => { cardGo(id); askT = setTimeout(() => { if (!lookingAt(id)) return; cardGo(id); prefetchNext(id); }, 650); }, 250);
  }, 120);
}
// (lo que ya se ha pedido o es de hace poco no se vuelve a pedir: se llama cada vez que se pinta la ficha)
function cardGo(id) {
  if (!lookingAt(id)) return;
  const x = shopItem(id) || (heroIt && heroIt.id === id && heroIt.x) || { id, title: '' }, d = details[id], now = Date.now(), pcT = x.store === '25' || x.store === '7';
  if (!x.store) {
    // (a medio llegar en una ficha que dejaste, otra vez; a medias o con precios guardados de cuando no había conexión, a los 3 minutos; y, entera, a la media hora)
    const again = d && (d.pending ? now - d.at > 3000 : now - d.at > (d.partial || d.stale ? 3 : 30) * 60e3);
    if (detLoading[id] || again || (!d && !(detFail[id] && now - detFail[id] < 2 * 60e3))) fetchDetails(id, true, again);
  } else if (pcT && (!tOff[id] || (tOff[id].retry && now > tOff[id].retry))) loadTOff(id, x.title);
  // (el precio de PC de Instant Gaming, si aún no ha contestado o es de hace 6 horas. En los gratis, no)
  if (shopOn('ig') && (pcT || !x.store) && !(d || rowD(x)).free) loadIgPc(id, (d && d.title) || x.title, pcT ? '' : id);
  if (now - askAt >= 240) consAsk(id, x, askAt);
  // (Instant Gaming en consolas: en un juego de consola, el de la suya es su precio de verdad, como el de PC en los de PC: ya)
  if (shopOn('ig') && (now - askAt >= 880 || CONSOLE_SHOPS.includes(x.store))) igAsk(id);
}
// Las tiendas de consola de un juego. El año -para no confundir un remake con el original del mismo nombre- lo trae la fila o la ficha: Xbox y Nintendo, si
// aún no se sabe, esperan a que llegue. prio: la ficha que miras (0: la precarga, que solo pregunta por lo que no se sabe)
const yearOf = s => (String(s || '').match(/(\d{4})/) || [])[1];
function consAsk(id, x, prio) {
  const d = details[id], f = (shopKnown[id] || {}).d || {}, year = x.year || yearOf(d && d.date) || yearOf(f.date), got = x.store || detFail[id] || (d && !(d.need || []).includes('st'));
  for (const s of CONSOLE_SHOPS) if (shopOn(s) && s !== x.store && (s === 'ps' || year || got)) loadCon(id, s, (d && d.title) || x.title || f.title, year, prio);
}
// (el servidor de Playnido vuelve a contestar -main.js: storeNet-: lo que se quedó sin sus precios, otra vez, sin esperar a que te muevas)
api.on('storeNet', up => {
  if (!up) return;
  for (const id in details) if (details[id].partial || details[id].stale) details[id].at = 0;
  for (const id in tOff) if (tOff[id].retry) tOff[id].retry = 1;
  for (const x of shop[secKey()] || []) if (keyP[x.id]) keyP[x.id].at = 0;
  if (tab !== 'tienda') return;
  if (shopOld[sec]) loadSec(sec, true); else shopFill(secKey());
  if (askId) cardGo(askId);
});
// (el usuario: "¿no se puede hacer que, cuando entremos en la tienda, ya hayan cargado?") a los 8 s de arrancar Playnido, por detrás y de uno
// en uno (sin cargar la red ni la tienda de PlayStation): la lista de Populares y los precios de sus 8 primeros juegos, en todas las
// tiendas. Al entrar en la Tienda, la ficha sale ya con sus precios. Cada 25 min se repite (los precios en Playnido valen 30)
// (12-12-2026) antes, las listas guardadas de todas las secciones -solo se leen del disco-: entrar en cualquiera es al momento. Y de los 8 juegos, solo lo que
// no se sepa de otras veces: lo guardado ya sale al abrir su ficha, que lo pone al día
const WARM_N = 8;
async function warmStore() {
  try {
    const k = 'populares';
    for (const [s] of [...SEC_MAIN, ...SEC_PLAT]) await secSaved(s);
    if (!shop[k] || Date.now() - shop[k].when > 25 * 60e3) await loadSec(k, true);
    for (const x of (shop[k] || []).slice(0, WARM_N)) {
      if (tab === 'tienda' && sec === k && lastKey.tienda === 's:' + x.id) continue;   // (el que estás mirando ya lo pide la ficha)
      if (!details[x.id] && !(shopKnown[x.id] || {}).d) await fetchDetails(x.id);
      consAsk(x.id, x, 0);
      await new Promise(r => setTimeout(r, 1500));   // (de uno en uno y sin prisa: lo que estés haciendo va antes)
    }
  } catch {}
  clearTimeout(warmStore.t); warmStore.t = setTimeout(rewarm, 25 * 60e3);
}
function rewarm() {
  if (tab === 'tienda') { clearTimeout(warmStore.t); warmStore.t = setTimeout(rewarm, 60e3); return; }   // (mirando la Tienda: no se le cambia nada)
  warmStore();
}
async function prefetchNext(id) {
  const t = $('rail').querySelector(`[data-k="s:${CSS.escape(id)}"]`), of = n => n && n.dataset.k && n.dataset.k.startsWith('s:') ? shopItem(n.dataset.k.slice(2)) : null;
  const x = of(t && t.nextElementSibling), p = of(t && t.previousElementSibling);
  for (const y of [x, p]) if (y && y.hero) { const im = new Image(); im.decoding = 'async'; im.src = bgImg(y); }
  if (!x) return;
  // (13-12-2026, «los precios de Instant Gaming tienen que cargar mucho antes») el de Instant Gaming de la de al lado, ya: al llegar a ella sale al momento
  if (shopOn('ig') && keyPC(x) && !igPC[x.id]) loadIgPc(x.id, x.title, x.store ? '' : x.id);
  if (!x.store && !details[x.id] && !(shopKnown[x.id] || {}).d) await fetchDetails(x.id);
  consAsk(x.id, x, 0);
}
// (13-12-2026) al abrir la Tienda, el de Instant Gaming de los primeros de Populares, uno detrás de otro y en segundo plano (cuentan para su tope
// por hora, lib/keyprices.js IG_HOUR: solo IG_WARM)
const IG_WARM = 8; let igWarmed = false;
async function igWarm(L) {
  if (igWarmed || !shopOn('ig') || !Array.isArray(L)) return;
  igWarmed = true;
  for (const x of L.filter(keyPC).slice(0, IG_WARM)) if (!igPC[x.id]) await loadIgPc(x.id, x.title, x.store ? '' : x.id);
}
// (los precios que llegan tarde: la ficha se repinta aunque estés dentro de ella, en el mismo botón y a la misma altura. Antes, con el
// foco dentro, no se repintaba y las claves no salían)
// (12-12-2026, «los precios … se vean cuanto antes») los precios salen según llegan, así que se repinta más: se cambia solo lo que cambia (morph). El botón
// con el foco es el mismo -no parpadea, ni se vuelve a «entrar» en él-, y lo que tiene que moverse se desliza en vez de saltar
let heroOn = null, heroSoft = false, heroIt = null;
const heroBusy = () => { const a = document.activeElement; return !!(a && a.closest && a.closest('#hero')) || (desk() && $('hero').matches(':hover')); };   // (dentro de la ficha)
function heroRefresh(k) {
  if (tab !== 'tienda' || lastKey.tienda !== k || deskLib()) return;
  const h = $('hero'), a = document.activeElement, inHero = a && a.closest && a.closest('#hero'), act = inHero ? a.dataset.act : null, card = inHero && a.closest('[data-m]'), t = document.createElement('div');
  heroSoft = true; try { t.innerHTML = R.tienda.hero(k); } finally { heroSoft = false; }
  const was = fxOff() ? [] : [...h.querySelectorAll('.btn')].map(b => [b, b.getBoundingClientRect().top]);
  morph(h, t);
  // (se mide cuando i18n.js ya lo ha traducido, antes de pintar)
  queueMicrotask(() => {
    const L = was.filter(([b]) => b.isConnected);
    for (const [b] of L) if (b._mv) { b._mv.cancel(); b._mv = null; }
    L.map(([b, y]) => [b, y - b.getBoundingClientRect().top]).forEach(([b, dy]) => { if (Math.abs(dy) > 2) b._mv = b.animate([{ translate: `0 ${dy}px` }, { translate: '0 0' }], { duration: 180, easing: 'ease-out' }); });
  });
  if (inHero && document.activeElement !== a && a.dataset.act!=='showOffers') {
    // (su tarjeta ya sin botón -Key4Games sin clave de este juego-: el botón más cercano, no el primero de la ficha)
    const near = el => { const r = el.getBoundingClientRect(), d = f => { const q = f.getBoundingClientRect(); return Math.hypot(q.left + q.width / 2 - r.left - r.width / 2, q.top + q.height / 2 - r.top - r.height / 2); }; return [...h.querySelectorAll('.f')].sort((x, y) => d(x) - d(y))[0]; };
    const b = (act && h.querySelector(`[data-act="${CSS.escape(act)}"]`)) || (card && card.isConnected && (card.querySelector('.f') || near(card))) || h.querySelector('.f');
    if (b) b.focus({ preventScroll: true }); else backToRail();
  }
}
// Deja «a» como «b» tocando solo lo distinto. Cada cosa se empareja con la suya: por su data-act o data-m o, si no, por su etiqueta y su clase, en orden
function morph(a, b) {
  const key = n => n.nodeType !== 1 ? '#' + n.nodeType : n.tagName + '|' + (n.dataset.act || n.dataset.m || n.classList[0] || ''), by = new Map();
  for (const n of a.childNodes) { const k = key(n); by.has(k) ? by.get(k).push(n) : by.set(k, [n]); }
  let at = a.firstChild;
  for (const n of [...b.childNodes]) {
    const o = (by.get(key(n)) || []).shift();
    if (!o) { a.insertBefore(n, at); continue; }
    if (o === at) at = at.nextSibling; else if (a.moveBefore) a.moveBefore(o, at); else a.insertBefore(o, at);
    if (o.isEqualNode(n)) continue;
    if (o.nodeType !== 1) { if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue; continue; }
    for (const { name, value } of [...n.attributes]) if (o.getAttribute(name) !== value) o.setAttribute(name, value);
    for (const { name } of [...o.attributes]) if (!n.hasAttribute(name)) o.removeAttribute(name);
    morph(o, n);
  }
  for (const L of by.values()) for (const o of L) o.remove();
}
// Las tiendas oficiales de la ficha: las que tienen algo (off: de más barata a más cara) y, detrás, las que aún no han contestado (wait), con su sitio ya
// puesto. (12-12-2026) Con el foco dentro de la ficha no se mueve ninguna: cada precio que llega se pone en su sitio, y la tienda que no lo tiene se queda
// con una raya (gone) hasta que sales: lo que abre A no cambia nunca debajo del mando. Al volver a la fila se ordenan (focusin)
function shopRows(off, wait) {
  let L = [...off, ...wait.filter(s => !off.some(o => o.id === s)).map(s => ({ id: s, name: shopName(s), icon: 'store', wait: true }))];
  if (heroIt.ord && heroBusy()) {
    const now = new Map(L.map(o => [o.id, o])), had = new Set(heroIt.ord.map(o => o.id));
    L = [...heroIt.ord.map(o => now.get(o.id) || (o.eur != null ? o : { id: o.id, name: o.name, icon: o.icon, gone: true })), ...L.filter(o => !had.has(o.id))];
    heroIt.kept = true;
  }
  return heroIt.ord = L;
}
// (de qué tiendas oficiales no se sabe nada todavía: las que se están preguntando y no contestaron otra vez. pn: las del servidor -pnWait-)
const pnWait = (id, x, d) => !keyP[id] && (x.store ? (x.store === '25' || x.store === '7') && !(tOff[id] && (tOff[id].done || tOff[id].others.length)) : !!d.rowOnly || (d.need || []).includes('pn'));
function shopWait(id, x, d, pn) {
  const W = [], c = consP[id] || {};
  if (pn && x.store !== '25') W.push('25');
  const f = (shopKnown[id] || {}).d;
  if (!x.store && (d.rowOnly || (d.need || []).includes('gog')) && (!f || f.gogOld)) W.push('7');
  if (d.title || x.title || !d.partial) for (const s of CONSOLE_SHOPS) if (s !== x.store && !c[s]) W.push(s);
  return W.filter(shopOn);
}
// El precio de un juego en una tienda de consola. (antes, si la consulta fallaba, se quedaba «cargando» para siempre y la ficha de ese juego no enseñaba
// ningún precio hasta cerrar Playnido) si no contesta, lo último que se supo, y se vuelve a pedir pasados 2 minutos. (12-12-2026) una tienda cada vez, sin
// esperar unas a otras, y con lo guardado mientras tanto (shopLearn). prio: cuándo te paraste en esa ficha (0: la precarga)
const CON_NEW = 30 * 60e3, conBusy = {};
async function loadCon(id, s, title, year, prio) {
  const k = id + '|' + s, e = (consP[id] || {})[s], gen = shopGen;
  if (!title || (conBusy[k] != null && (!prio || conBusy[k] === prio)) || (e && (!prio || (e.retry ? Date.now() < e.retry : Date.now() - e.at < CON_NEW)))) return;
  conBusy[k] = prio;
  let r = null;
  try { r = await api.consolePrice(baseTitle(title), s, year ? +year : null, !!prio); } catch {} finally { if (conBusy[k] === prio) delete conBusy[k]; }
  if (gen !== shopGen || (r && r.cut)) return;   // (cut: se dejó para luego, al pasar a otra ficha)
  const c = consP[id] = consP[id] || {}, old = c[s] || {};
  c[s] = r && !r.fail ? { o: r.v || null, at: r.at || Date.now(), retry: 0 } : { o: (r && r.v) || old.o || null, at: (r && r.at) || old.at || 0, retry: Date.now() + 2 * 60e3 };
  if (c[s].retry && lookingAt(id)) setTimeout(() => heroRefresh('s:' + id), 2 * 60e3 + 100);
  cardPaint(id);   // (12-12-2026: si otra consola lo vende más barato, su tarjeta también)
}
// (11-12-2026) las webs de claves, el precio de Epic e Instant Gaming de un juego de las secciones Epic y GOG, por su nombre (lib/storeapi.js:
// titleOffers). Lo que aún estaba llegando se vuelve a pedir a los 3 s (como mucho 6 veces); si no contesta, a los 2 minutos
const tOff = {}, tOffBusy = {};
async function loadTOff(id, title) {
  if (tOffBusy[id] || !title) return;
  tOffBusy[id] = true;
  let r = null; const gen = shopGen;
  try { r = await api.storeTitleOffers(baseTitle(title), lookingAt(id)); } catch {} finally { tOffBusy[id] = false; }
  if (gen !== shopGen) return;
  const old = tOff[id], n = r && r.pending ? ((old && old.n) || 0) + 1 : 0;
  tOff[id] = { others: (r && r.others) || (old && old.others) || [], stale: !!(r && r.stale), pricesAt: r && r.pricesAt, pnOff: !!(r && r.pnOff), n,
    done: !!r && (!r.pending || n > 6), retry: !r ? Date.now() + 2 * 60e3 : r.pending && n <= 6 ? Date.now() + 3000 : r.stale ? Date.now() + 3 * 60e3 : 0 };
  if (tOff[id].retry && lookingAt(id)) setTimeout(() => heroRefresh('s:' + id), tOff[id].retry - Date.now() + 50);
  cardPaint(id);
}
async function loadCe() {
  ceInfo = await api.ceInfo(); ceButton();
  // (Playnido Capture instalándose sola en segundo plano: Ajustes lo dice, en vez de «Falta instalar» con su botón)
  if (ceInfo && ceInfo.capAuto && (ceInfo.capAuto.busy || ceInfo.capAuto.error) && !capInst) capInst = { av: ceInfo.capAuto.av || null, pct: ceInfo.capAuto.pct || 0, mb: ceInfo.capAuto.mb || 0, stage: ceInfo.capAuto.stage || 'download', auto: true, comps: !!ceInfo.capAuto.comps, ...(ceInfo.capAuto.error ? { error: ceInfo.capAuto.error } : {}) };
  // (la pestaña Consola, pintada antes de tener los datos de la consola, se quedaba para siempre en «Preparando la consola…»)
  if (tab === 'consola' && (consoleView==='links'||$('rail').querySelector('[data-k="_load"]'))) render();
}

async function showAch(key) {
  const a = achievements().find(x => x.key === key); if (!a) return;
  overlay(`<h2>${esc(a.title)}</h2><p>Cargando logros…</p>`, true);
  const n = ovN, r = await api.achList(a.kind, a.id, a.extra).catch(() => ({ error: 'No se ha podido cargar' }));
  if (ovN !== n) return;   // (cerrada mientras cargaba, o ya hay otra ventana: se pintaban encima)
  if (r.error) { $('panel').innerHTML = `<h2>${esc(a.title)}</h2><p>${esc(r.error)}</p><div class="actions">${btn('Cerrar', 'close', 1)}</div>`; $('panel').querySelector('.f').focus(); return; }
  // Conseguidos primero (los más recientes arriba); luego los pendientes, de más fácil a más difícil
  const list = r.list.sort((x, y) => (y.earned - x.earned) || (x.earned ? (Date.parse(y.date) || 0) - (Date.parse(x.date) || 0) : (+y.rate || 0) - (+x.rate || 0)));
  const got = list.filter(x => x.earned).length, pct = list.length ? Math.round(got / list.length * 100) : 0;
  const isPsn = a.kind === 'psn';
  const rare = v => { v = +v; if (!v && v !== 0) return ''; const n = v < 1 ? 'Ultra raro' : v < 5 ? 'Muy raro' : v < 20 ? 'Raro' : 'Común'; return `<span class="rar ${v < 5 ? 'hi' : ''}">${n} · ${decim(v)} %</span>`; };
  const cup = t => TROPHY[t] ? `<span class="cup" style="color:${TROPHY[t][1]}">${I('trophy')}${TROPHY[t][0]}</span>` : '';
  const counts = isPsn ? Object.keys(TROPHY).filter(k => (a.defined || {})[k]).map(k => `<span class="tc" style="--c:${TROPHY[k][1]}">${I('trophy')}<b>${(a.earned || {})[k] || 0}</b>/${a.defined[k]}<small>${TROPHY[k][0]}</small></span>`).join('') : '';
  $('panel').classList.add('trophies');
  $('panel').innerHTML = `<div class="thead">${a.img ? `<img src="${esc(a.img)}" alt="">` : ''}
      <div><div class="kicker">${isPsn ? 'Trofeos' : 'Logros'} · ${esc(achPlat(a))}</div><h2>${esc(a.title)}</h2>
      <div class="tbar"><div class="pbar"><span style="width:${pct}%"></span></div><b>${pct} %</b><span>${got} de ${list.length} conseguidos</span></div>
      ${counts ? `<div class="tcounts">${counts}</div>` : ''}</div></div>
    <div class="alist">${list.map(x => `<button class="ach f ${x.earned ? 'got' : ''} ${x.type || ''}" data-act="noop">
      ${x.img ? `<img src="${esc(x.img)}" alt="" loading="lazy">` : '<span class="noimg"></span>'}
      <span class="at"><b>${esc(x.name)}</b><small>${esc(x.desc)}</small><span class="meta">${cup(x.type)}${rare(x.rate)}</span></span>
      <span class="am">${x.earned ? `${I('circle-check')}${x.date ? new Date(x.date).toLocaleDateString(i18n.loc(), { day: 'numeric', month: 'short', year: 'numeric' }) : 'Conseguido'}` : 'Pendiente'}</span></button>`).join('')}</div>
    <p class="hint"><b>B</b> para cerrar</p>`;
  const f = $('panel').querySelector('.f'); f && f.focus();
}

// ---------- teclado en pantalla del launcher ----------
// (el usuario: «hay teclados en la app donde sigue sin haber atajos con los botones del mando, y que aparezca con qué botón se hacen»)
// como en las consolas: Ⓧ borrar (mantener: sigue borrando) · Ⓨ espacio · LT mayúsculas · Vista pegar · Start / RT aceptar · Ⓑ cerrar.
// Antes solo había mayúsculas y seis minúsculas (a-f): ahora todas, con la tecla ⇧ (o LT)
let kb = { text: '', onDone: null, upper: false };
const kbCase = c => kb.upper ? c.toUpperCase() : c;
function keyboard(title, help, onDone, initial, opts) {
  kb = { text: initial || '', onDone, upper: false, secret: !!opts?.secret, reveal: false, back: opts?.back };
  overlay(PlayKeys.layout(title, help, kb));
  updateKeyboard();
}
function updateKeyboard() {
  PlayKeys.update($('kbf'), kb.text, kb.upper, kb.secret, kb.reveal);
}
async function kbKey(v) {
  if (v === 'DEL') kb.text = [...kb.text].slice(0, -1).join('');   // (un emoji pegado ocupa dos letras: se borra entero)
  else if (v === 'SP') kb.text += ' ';
  else if (v === 'SHIFT') { kb.upper = !kb.upper; sound('toggle'); }
  else if (v === 'SHOW') { kb.reveal = !kb.reveal; sound('toggle'); }
  else if (v === 'PASTE') {
    const target = kb, turn = ovN;
    const text = await api.clipboard().catch(() => '');
    if (target !== kb || turn !== ovN) return;
    kb.text += text || '';
  }
  else if (v === 'OK') { const t = kb.text, cb = kb.onDone; kb.text = ''; kb.back = null; closeOv(); cb && cb(t); return; }
  else kb.text += kbCase(v);
  updateKeyboard();
}

// ---------- Bluetooth: emparejar mandos, auriculares, teclados… (gestor nativo native/bt, ver main.js) ----------
let bt = null, btLive = false, btForget = null, btPinSeen = '';
const BT_ICO = { auriculares: 'headphones', mando: 'gamepad-2', teclado: 'keyboard', raton: 'mouse', movil: 'smartphone', ordenador: 'laptop', reloj: 'watch' };
const BT_ACT = { emparejar: ['Emparejar', 'link', 1], conectar: ['Conectar', 'bluetooth-connected', 1], desconectar: ['Desconectar', 'unlink', 0], olvidar: ['Olvidar', 'trash-2', 0] };
const btSub = () => { const c = bt && bt.devs ? bt.devs.filter(d => d.conectado) : []; return c.length ? c.map(d => d.nombre).join(' · ') : 'Mandos, auriculares…'; };
const btSignal = n => n < 0 ? '' : ` · <span class="btsig">${[1, 2, 3, 4].map(i => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</span>`;
function btHtml() {
  const s = bt;
  let h = '<div class="kicker">Ajustes · Bluetooth</div><h1 class="sm">Bluetooth</h1>';
  if (!s) return h + '<p class="info">Mirando el Bluetooth de este PC…</p>';
  if (s.error) return h + `<p class="info">${esc(s.error)}</p>`;
  if (!s.radio) return h + '<p class="info">Este PC no tiene Bluetooth, o está apagado. Actívalo en Windows (o conecta un adaptador USB) y vuelve.</p>';
  h += `<p class="info">${(s.devs || []).length ? 'Mandos, auriculares, teclados… sin salir de Playnido.' : 'Pon el mando, los cascos o lo que sea en modo de emparejamiento y pulsa <b>Buscar</b>.'}</p>`;
  if (s.msg) h += `<p class="info btmsg ${s.mal ? 'bad' : ''}">${esc(s.msg)}</p>`;
  if (s.pin && s.pin.clase === 'Enseñar') h += `<p class="info">Escribe <b class="btpin">${esc(s.pin.codigo)}</b> en <b>${esc(s.pin.disp)}</b> y pulsa Intro.</p>`;
  h += `<div class="actions">${s.buscando ? btn(`Parar de buscar · ${s.segundos} s`, 'btScan|0', 1, 'bluetooth-searching')
    : btn(s.segundos > 0 ? `Buscar (en ${s.segundos} s)` : 'Buscar dispositivos', 'btScan|1', 1, 'bluetooth-searching')}</div>`;
  const devs = s.devs || [];
  h += devs.length ? `<div class="alist btlist">${devs.map(d => `<div class="btrow ${d.conectado ? 'on' : ''}"><div class="btname">${I(BT_ICO[d.tipo] || 'bluetooth')}<span>${esc(d.nombre)}<small>${esc(d.tipoTxt)} · ${esc(d.estado)}${btSignal(d.barras)}</small></span></div>` +
      `<div class="actions sm">${d.acciones.filter(a => BT_ACT[a]).map(a => { const x = BT_ACT[a], again = a === 'olvidar' && btForget === d.id;
        return btn(again ? 'Pulsa otra vez para olvidar' : x[0], `btDo|${a}|${d.id}`, x[2], x[1]); }).join('') || '<span class="muted">Un momento…</span>'}</div></div>`).join('')}</div>`
    : `<p class="info muted">${s.buscando ? 'Buscando dispositivos cerca…' : 'No hay dispositivos emparejados con este PC.'}</p>`;
  // Salida de sonido (para que se oiga por los auriculares): las de dispositivos Bluetooth primero
  const btCont = new Set(devs.map(d => d.contenedor).filter(Boolean));
  const outs = (s.salidas || []).slice().sort((a, b) => btCont.has(b.contenedor) - btCont.has(a.contenedor));
  if (outs.length) h += `<div class="cfgGroup"><div class="cfgLab">${I('headphones')} Salida de sonido de Windows</div><div class="actions wrap">${outs.map(o =>
    btn(esc(o.nombre.replace(/\s*\(.*\)\s*$/, '') || o.nombre) + (btCont.has(o.contenedor) ? ' <small>Bluetooth</small>' : ''), 'btOut|' + o.id, o.serie, o.serie ? 'check' : btCont.has(o.contenedor) ? 'headphones' : 'volume-2')).join('')}` +
    `${s.salidaCambiada ? btn('Volver a la de antes', 'btOut|', 0, 'refresh-cw') : ''}</div></div>`;
  return h;
}
// Llega el estado nuevo: se repinta el panel sin perder el botón seleccionado, y se pide el PIN si hace falta
api.on('bt', st => {
  if (!btLive) return;
  bt = st;
  const t = $('rail').querySelector('[data-k="bt"] .lab span'); if (t) t.textContent = btSub();
  const pin = st && st.pin;
  if (pin && pin.clase !== 'Enseñar' && btPinSeen !== pin.disp + pin.clase + pin.codigo) {
    btPinSeen = pin.disp + pin.clase + pin.codigo;
    if (pin.clase === 'Escribir') keyboard('Código de emparejamiento', `Escribe el código que pide <b>${esc(pin.disp)}</b> (sale en su pantalla o en sus instrucciones; muchos usan <b>0000</b>).`, c => api.bt('pin 1 ' + c));
    else overlay(`<h2>Emparejar ${esc(pin.disp)}</h2><p>¿Sale este código en <b>${esc(pin.disp)}</b>?</p><div class="field btpin">${esc(pin.codigo)}</div>
      <div class="actions">${btn('Sí, coincide', 'btPin|1', 1, 'check')}${btn('No', 'btPin|0', 0, 'x')}</div>`);
  }
  if (!pin) btPinSeen = '';
  if (tab !== 'ajustes' || lastKey.ajustes !== 'bt' || $('ov').classList.contains('show')) return;
  const html = btHtml(), hb = $('hero');
  if (hb.dataset.bt === html) return;
  const a = document.activeElement, inHero = a && hb.contains(a), was = inHero && a.dataset.act;
  hb.innerHTML = html; hb.dataset.bt = html;
  if (inHero) { const el = [...hb.querySelectorAll('.f')].find(e => e.dataset.act === was) || hb.querySelector('.f'); el ? el.focus({ preventScroll: true }) : backToRail(); }
});

// ---------- Remote Play: activar la PS5 y la Xbox, y emparejar la PS5 (una vez) ----------
function rpHtml() {
  const p = rpInfo && rpInfo.ps5, noCe = ceInfo && !ceInfo.path;
  const ps5St = !p ? 'Comprobando…' : !p.available ? 'No disponible en esta versión del programa de la consola' : p.paired ? `Vinculada: <b>${esc(p.nick || 'PS5')}</b>${p.host ? ` (${esc(p.host)})` : ''}` : 'Sin vincular';
  // (el usuario: «da opción de quitar el Remote Play si tengo capturadora, y si he puesto que no tengo Xbox o Play, quita la opción del
  // remote de esa consola») solo las consolas de Mis consolas; cada una se quita con «Quitar», y todo Remote Play con el último botón
  const ownPs = rpOwned('ps5'), ownXb = rpOwned('xbox');
  const ps5G = !ownPs ? '' : `<div class="cfgGroup"><div class="cfgLab">${B('playstation')} PlayStation 5 · ${ps5St}</div><div class="actions cfg">${rpOn('ps5') ? btn('En Consola', 'rpTog|ps5', 1, 'check') + (p && p.available ? btn(p.paired ? 'Volver a vincular' : 'Vincular la PS5', 'rpPair', !p.paired, 'link') : '') + btn('Quitar', 'rpTog|ps5', 0, 'x') : btn('Añadir a Consola', 'rpAdd|ps5', 0, 'plus')}</div></div>`;
  const video = ownPs && p?.available && rpOn('ps5') ? `<div class="cfgGroup rpQuality">
    <div class="cfgLab">${I('monitor-play')} Vídeo de PS5 · 1080p a 60 FPS · ${Number(p.bitrate || 30000)/1000} Mb/s</div>
    <div class="actions cfg">${[[15000,'Ahorro · 15'],[30000,'Equilibrio · 30'],[45000,'Calidad · 45']].map(([rate,t])=>btn(t+' Mb/s','rpBitrate|'+rate,p.bitrate===rate,p.bitrate===rate?'check':'')).join('')}</div>
    <p class="info muted">Con una red estable, Calidad conserva más detalle en movimiento. Si hay saltos, prueba Ahorro. Se aplica al conectar.</p>
    </div>` : '';
  const xbG = !ownXb ? '' : `<div class="cfgGroup"><div class="cfgLab">${B('xbox')} Xbox Series · vía xbox.com/play</div><div class="actions cfg">${rpOn('xbox') ? btn('En Consola', 'rpTog|xbox', 1, 'check') + btn('Quitar', 'rpTog|xbox', 0, 'x') : btn('Añadir a Consola', 'rpAdd|xbox', 0, 'plus')}</div></div>`;
  const none = !ownPs && !ownXb ? `<p class="info">No tienes PlayStation ni Xbox en Mis consolas: Remote Play es para PS5 y Xbox Series.</p>` : '';
  const hideAll = rpAny() || !prefs.rpHide ? `<div class="cfgGroup"><div class="cfgLab">${I('eye-off')} No uso Remote Play</div><div class="actions cfg">${btn('Quitar Remote Play de Consola', 'rpHideAll', 0, 'x')}</div></div>`
    : `<div class="cfgGroup"><div class="cfgLab">${I('eye-off')} Remote Play quitado de Consola</div><div class="actions cfg">${btn('Volver a enseñarlo', 'rpShowAll', 0, 'eye')}</div></div>`;
  return `<div class="kicker">Ajustes · Consola</div><h1 class="sm">Remote Play</h1>
    <p class="info">${ownPs && ownXb ? 'La <b>PS5</b> o la <b>Xbox Series</b>' : ownXb ? 'La <b>Xbox Series</b>' : 'La <b>PS5</b>'} en este PC por la red de casa, sin capturadora. Sale en la pestaña <b>Consola</b>.${noCe ? '<br><b>Falta el programa de la consola en este PC.</b>' : ''}</p>
    ${none}${ps5G}${video}${xbG}${ownPs || ownXb ? hideAll : ''}
    <p class="info muted">Por la red hay algo más de retraso que con capturadora. Con cable de red en la consola y en el PC va mucho mejor.</p>`;
}
async function loadRp() { rpInfo = await api.rpInfo(); if(tab==='consola'&&consoleView==='links')render(); if (tab === 'ajustes' && lastKey.ajustes === 'remote') { const was = document.activeElement && document.activeElement.dataset.act; hero('remote'); const b = was && [...$('hero').querySelectorAll('.f')].find(e => e.dataset.act === was); b && b.focus(); } }
// Emparejar la PS5: 1) su IP (se busca en tu red; si no sale, se escribe), 2) el PIN de 8 cifras que da la PS5. El ID de cuenta sale
// solo de tu cuenta de PlayStation (Cuentas)
async function rpPairStart() {
  if (!accounts.psn) { sound('error'); overlay(`<div class="kicker">${B('playstation')} Vincular la PS5</div><h2>Primero, tu cuenta de PlayStation</h2><p>La PS5 solo se vincula con la cuenta que usas en ella. Conéctala en <b>Cuentas</b> y vuelve.</p><div class="actions">${btn('Ir a Cuentas', 'tab|cuentas', 1, 'log-in')}${btn('Cancelar', 'close', 0)}</div>`); return; }
  overlay(`<div class="kicker">${B('playstation')} Vincular la PS5</div><h2>Buscando tu PS5…</h2>
    <div class="rpChk wait"><span class="spin">${I('refresh-cw')}</span><span>En tu red de casa. Tiene que estar encendida y conectada a la misma red que este PC.</span></div>`, true);
  const n = ovN, found = await api.rpFind().catch(() => []);
  if (ovN !== n || !$('ov').classList.contains('show')) return;   // (cancelado mientras buscaba, o ya hay otra ventana)
  const known = rpInfo && rpInfo.ps5 && rpInfo.ps5.host;
  const ask = () => keyboard('IP de la PS5', 'No ha aparecido sola: tiene que estar encendida y en la misma red. Su IP está en <b>Ajustes → Red → Estado de la conexión</b> (algo como 192.168.1.50).', ip => { if (ip.trim()) rpPairPin(ip.trim()); }, known || '');
  if (!found.length && known) { rpPairPin(known); return; }
  // (sin encontrarla: antes saltaba directamente un teclado pidiendo la IP, sin decir por qué)
  if (!found.length) {
    sound('error');
    overlay(`<div class="kicker">${B('playstation')} Vincular la PS5</div><h2>No encuentro tu PS5</h2>
      <p>Para vincularla tiene que estar <b>encendida</b> (no en reposo) y en la misma red que este PC. Enciéndela con el botón PS del mando y busca otra vez.</p>
      <p class="muted">Si está encendida y sigue sin salir, escribe su IP: en la PS5, <b>Ajustes → Red → Estado de la conexión</b>.</p>
      <div class="actions pick">${btn('Buscar otra vez', 'rpPair', 1, 'refresh-cw')}${btn('Escribir la IP', 'rpIp', 0, 'keyboard')}${btn('Cancelar', 'close', 0)}</div>`);
    return;
  }
  if (found.length === 1) { rpPairPin(found[0].host, found[0].name); return; }
  overlay(`<div class="kicker">${B('playstation')} Vincular la PS5</div><h2>¿Cuál es tu PS5?</h2><div class="actions col">${found.map(f => btn(`${esc(f.name)} <small>${esc(f.host)}</small>`, 'rpHost|' + f.host, 0, 'gamepad-2')).join('')}${btn('Escribir la IP', 'rpIp', 0, 'keyboard')}</div>`);
  rpPairStart.ask = ask;
}
function rpPairPin(host, name) {
  rpPairPin.host = host;
  overlay(`<div class="kicker">${B('playstation')} Vincular la PS5</div><h2>${esc(name || 'Tu PS5')} · ${esc(host)}</h2>
    <p>En la PS5: <b>Ajustes → Sistema → Remote Play → Vincular dispositivo</b>. Aparece un código de 8 números; escríbelo aquí antes de que caduque.</p>
    <div class="actions pick">${btn('Escribir el código', 'rpPin', 1, 'keyboard')}${btn('Otra IP', 'rpIp', 0, 'wifi')}${btn('Cancelar', 'close', 0)}</div>`);
}
// ---------- Remote Play: añadir una consola, paso a paso (antes solo se marcaba, sin decir nada) ----------
const okLine = (ok, txt) => `<div class="rpChk ${ok === null ? 'wait' : ok ? 'ok' : 'no'}">${ok === null ? `<span class="spin">${I('refresh-cw')}</span>` : I(ok ? 'circle-check' : 'triangle-alert')}<span>${txt}</span></div>`;
async function rpAddPs5() {
  if (!rpInfo) rpInfo = await api.rpInfo();
  const p = rpInfo && rpInfo.ps5, acc = !!accounts.psn, paired = !!(p && p.paired);
  const draw = net => overlay(`<div class="kicker">${B('playstation')} Remote Play</div><h2>Añadir la PS5</h2>
    <p>Tu PS5 en este PC por la red de casa, sin capturadora. Esto es lo que hace falta:</p>
    ${okLine(acc, acc ? 'Tu cuenta de PlayStation está conectada' : 'Falta conectar tu cuenta de PlayStation (en <b>Cuentas</b>)')}
    ${okLine(paired, paired ? `Vinculada con este PC: <b>${esc(p.nick || 'PS5')}</b>. Ya no hay que volver a hacerlo` : 'Falta vincularla con este PC: dos pasos, solo una vez')}
    ${okLine(net === undefined ? null : !!net, net === undefined ? 'Buscándola en tu red…' : net ? (net.on ? `Encendida en tu red (${esc(net.host)})` : `En reposo en tu red (${esc(net.host)}): para jugar, enciéndela`) : 'Ahora no aparece en tu red. Para jugar tendrá que estar encendida (y conectada a la misma red que el PC)')}
    <div class="actions pick">${!acc ? btn('Ir a Cuentas', 'tab|cuentas', 1, 'log-in') : !paired ? btn('Vincular la PS5', 'rpPair', 1, 'link') : btn('Añadir a Consola', 'rpAddOk|ps5', 1, 'plus')}${btn('Cancelar', 'close', 0)}</div>`);
  draw();
  if (!acc) return;
  const found = await api.rpFind();
  if (!$('ov').classList.contains('show') || !$('ov').innerHTML.includes('Añadir la PS5')) return;   // (ya cerrado)
  const known = p && p.host, net = found.find(f => f.host === known) || (found.length === 1 ? found[0] : null);
  if (net && paired && known && net.host !== known) { await api.rpSetHost(net.host); p.host = net.host; }   // (le ha cambiado la IP)
  draw(net || null);
}
function rpAddXbox() {
  overlay(`<div class="kicker">${B('xbox')} Remote Play</div><h2>Añadir la Xbox</h2>
    <p>Tu Xbox Series en este PC por la red de casa, a través de <b>xbox.com/play</b>, que se abre dentro de la consola. Antes, una vez:</p>
    <ol class="rpSteps"><li>En la Xbox: <b>Configuración → Dispositivos y conexiones → Características remotas</b> y activa <b>Habilitar características remotas</b>.</li>
    <li>Para encenderla desde aquí, su modo de energía en <b>Suspensión</b>.</li>
    <li>La primera vez que la abras, inicia sesión con tu cuenta de Microsoft (la misma de la Xbox) y elige tu Xbox para jugar a distancia.</li></ol>
    <div class="actions pick">${btn('Añadir a Consola', 'rpAddOk|xbox', 1, 'plus')}${btn('Cancelar', 'close', 0)}</div>`);
}
// ---------- pintado y foco ----------
function ceButton() {
  const b = $('ceBtn'); if (!b) return;
  b.hidden = true;   // (la consola tiene su pestaña; Y abre tu perfil)
  b.innerHTML = `${I('tv')}Jugar a la consola${ceInfo && ceInfo.running ? '<span class="live" title="En marcha"></span>' : ''}<span class="gy">Y</span>`;
}
// Las portadas se cargan solo cuando la tarjeta está a punto de verse (con cientos de juegos, la fila va fluida).
// La carátula tiene que entrar bien: si la imagen no es vertical (las de consola son cuadradas), se busca la
// carátula vertical del mismo juego en Steam; si no la hay, la imagen llena la tarjeta (sin franjas vacías).
// (coverCache3: las que no se encontraron antes se vuelven a buscar, ahora también en Wikipedia; lo vacío caduca a la semana)
// (12-12-2026, el usuario: «No sé por qué Fortnite no tiene icono») lo apuntado como «no tiene» antes de buscar también en Microsoft Store
// (11-12) se quedaba una semana sin volver a mirarse -Fortnite entre ellos-: se olvida una vez (coverMissV)
// (12-12-2026: y las fotos libres de Wikipedia, que podían no ser su carátula -lib/trailers.js, wikiCover-: se preguntan otra vez)
const coverCache = (() => { try { localStorage.removeItem('coverCache2'); const c = JSON.parse(localStorage.coverCache3 || '{}'); const old = localStorage.coverMissV !== '4'; const wiki = localStorage.coverWikiV !== '1'; for (const k in c) if (c[k] && typeof c[k] === 'object' ? old || Date.now() - c[k].t > 7 * 864e5 : wiki && /\/wikipedia\/commons\//.test(c[k])) delete c[k]; if (old || wiki) { localStorage.coverMissV = '4'; localStorage.coverWikiV = '1'; localStorage.coverCache3 = JSON.stringify(c); } return c; } catch { return {}; } })();
const imgRatio = u => new Promise(res => { const im = new Image(); im.onload = () => res(im.naturalWidth / im.naturalHeight); im.onerror = () => res(0); im.src = u; });
const portrait = r => r > 0.58 && r < 0.76;
// (11-12-2026) la carátula encontrada por el nombre de un juego que no la tiene (ver libRaw): de una en una, por detrás; al acabar, la
// biblioteca se pinta otra vez (no con la ficha de un juego abierta: espera a que se cierre)
const artFor = t => { const c = coverCache[t]; return typeof c === 'string' && c ? c : null; };
let artBusy = false;
async function artFill(titles) {
  if (artBusy || !navigator.onLine) return;   // (sin conexión no se apunta «no tiene»: se vuelve a mirar con conexión)
  artBusy = true;
  let n = 0;
  try {
    for (const t of [...new Set(titles)].slice(0, 60)) {
      if (!navigator.onLine) break;
      if (coverCache[t] !== undefined) continue;
      let c = ''; try { c = (await api.coverArt(t)) || ''; } catch {}
      if (c && !portrait(await imgRatio(c))) c = '';
      coverCache[t] = c || { t: Date.now() };
      if (c) n++;
    }
    try { localStorage.coverCache3 = JSON.stringify(coverCache); } catch {}
  } finally { artBusy = false; }
  const paint = () => { if (!games) return; if (inDetail()) { setTimeout(paint, 5000); return; } games = games.slice(); render(); };
  if (n) paint();
}
async function tileArt(t, u) {
  const base = t.style.backgroundImage;
  const put = (x, fit) => {
    // fit: la imagen entera (sin recortar), sobre una copia suya difuminada que llena la tarjeta (iconos cuadrados, imágenes anchas…)
    if (fit) { t.style.setProperty('--art', cssUrl(x)); t.style.backgroundImage = base; }
    else t.style.backgroundImage = cssUrl(x) + ',' + base;
    t.classList.toggle('fit', !!fit);
  };
  // (ni la suya ni ninguna otra imagen carga: con su nombre, como las que no tienen; antes quedaba una tarjeta de un color sin decir qué juego es)
  const none = () => { t.classList.remove('img'); t.style.backgroundImage = base; };
  if (t.classList.contains('wide') || t.classList.contains('wideart')) { put(u); if (!(await imgRatio(u))) none(); return; }
  // (las «portrait.png» de Steam de los juegos sin carátula vertical son la imagen ancha sobre un difuminado: se busca la de verdad)
  const fake = /\/portrait\.png(\?|$)/i.test(u);
  const r = fake ? 0 : await imgRatio(u);
  if (portrait(r)) { put(u); return; }
  if(r)put(u);
  const title = t.dataset.title;
  let c = title ? coverCache[title] : '';
  if (c && typeof c === 'object') c = '';   // (no se encontró hace poco)
  else if (c === undefined) {
    try { c = (await api.coverArt(title)) || ''; } catch { c = ''; }
    if (c && !portrait(await imgRatio(c))) c = '';
    coverCache[title] = c || { t: Date.now() }; try { localStorage.coverCache3 = JSON.stringify(coverCache); } catch {}
  }
  // (sin carátula vertical: la imagen llena la tarjeta, sin el fondo difuminado de antes, que no gustó)
  if (!c && !r && !(fake && await imgRatio(u))) { none(); return; }
  put(c || u);
}
// (12-12-2026, «mejora fluidez») unas pocas imágenes por fotograma, primero las que se ven: al entrar en Noticias se ponían más de cien a la vez
// y la pantalla se paraba más de una décima
const artYa = [], artLuego = []; let artOn = false;
function artNext() {
  // En la cuadrícula se ven varias filas a la vez. Arrancar primero las descargas visibles.
  const limit=document.body.classList.contains('libraryGrid')?10:4;
  for (let n = 0; n < limit && artYa.length;) { const [t, u] = artYa.shift(); if (!t.isConnected) { t.dataset.img=u; continue; } tileArt(t, u); n++; }
  if (artYa.length) { requestAnimationFrame(artNext); return; }
  // (las que aún no se ven, de una en una: la gráfica tarda más en cargarlas que Playnido en pedirlas)
  while (artLuego.length) { const [t, u] = artLuego.shift(); if (!t.isConnected) { t.dataset.img=u; continue; } tileArt(t, u); break; }
  if (artLuego.length) setTimeout(artNext, 40); else artOn = false;
}
const lazy = new IntersectionObserver(es => {
  const ya = [], luego = [];
  for (const e of es) if (e.isIntersecting) {
    const t = e.target, u = t.dataset.img, r = e.boundingClientRect;
    if (u) { delete t.dataset.img; (r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight ? ya : luego).push([t, u]); }
    lazy.unobserve(t);
  }
  artYa.push(...ya); artLuego.push(...luego);
  if (!artOn && (artYa.length || artLuego.length)) { artOn = true; artNext(); }
// (también por arriba y por abajo -las filas de Noticias- y dentro de cada fila: las imágenes de la fila siguiente ya están cargadas y
// pintadas antes de llegar a ella; antes se cargaban todas de golpe al bajar y daba un tirón)
}, { root: document.getElementById('rail'), rootMargin: '900px 1600px', scrollMargin: '0px 900px' });
// ---------- modo escritorio (como Playnite): ventana normal, ratón y teclado ----------
// La biblioteca (pestaña Juegos) tiene su propia vista: filtros a la izquierda, cuadrícula o lista y la ficha del juego a la derecha.
// Las demás secciones (Amigos, Progreso, Tienda, Cuentas, Ajustes) son las del modo consola, dentro de la ventana.
let ui = { mode: 'consola', forced: false };
const desk = () => ui.mode === 'escritorio';
const deskLib = () => desk() && tab === 'juegos';
let dSel = null, dQuery = '', dMouse = false;
const D_NAV = { juegos: ['library', 'Biblioteca'], consola: ['tv', 'Consola'], amigos: ['users', 'Amigos'], horas: ['trophy', 'Progreso'], tienda: ['store', 'Tienda'], noticias: ['list', 'Noticias'], cuentas: ['log-in', 'Cuentas'], ajustes: ['settings', 'Ajustes'], apps: ['play', 'Apps'] };   // (apps: sin ella el menú lateral ponía «apps» en minúscula)
const D_SORTS = [['recent', 'Recientes'], ['az', 'A-Z'], ['za', 'Z-A'], ['time', 'Tiempo jugado'], ['mc', 'Metacritic ↓']];
const D_GROUPS = [['Biblioteca', k => k === 'all' || k === 'inst' || k.startsWith('m:') || k === 'demo'], ['Categorías', k => k.startsWith('cat:')], ['Tiendas', k => k.startsWith('st:')], ['Consolas', k => k.startsWith('c:')]];
const dLazy = new IntersectionObserver(es => {
  for (const e of es) if (e.isIntersecting) { const t = e.target, u = t.dataset.img; if (u) { delete t.dataset.img; tileArt(t, u); } dLazy.unobserve(t); }
}, { root: document.getElementById('dGrid'), rootMargin: '600px 0px' });
function deskNav() {
  $('dNav').innerHTML = `<div class="logo">Play<b>nido</b></div>
    <div class="dNavL">${tabList().map(([k]) => { const [ic, n] = D_NAV[k] || ['play', k]; return `<button class="dNavB f ${k === tab ? 'on' : ''}" data-act="tab|${k}">${I(ic)}<span>${n}</span></button>`; }).join('')}</div>
    <div class="dNavF"><button class="dNavB dMe f" data-act="meOpen">${meChipHtml()}</button>${ui.forced ? '' : `<button class="dNavB f" data-act="uiSet|consola" title="Pantalla completa, con mando">${I('gamepad-2')}<span>Modo consola</span></button>`}
      <button class="dNavB f" data-act="quit">${I('power')}<span>Salir</span></button></div>`;
}
// (al repintarse con datos que llegan solos, el botón elegido con el teclado o el mando sigue elegido; antes se perdía y había que empezar de nuevo.
// Si ese botón ha cambiado -«Ya me lo he pasado» ↔ «Pasado»-, el que ocupa su sitio)
function deskKeep() {
  const a = document.activeElement, z = a && a.closest && a.closest('#dNav, #dFilt, #dSorts, #dViews, #dDet');
  if (!z) return () => {};
  const i = [...z.querySelectorAll('.f')].indexOf(a), was = a.dataset.act;
  return () => { if (document.activeElement !== document.body) return; const l = [...z.querySelectorAll('.f')], b = l.find(e => e.dataset.act === was) || l[Math.min(i, l.length - 1)]; b && b.focus({ preventScroll: true }); };
}
function deskRender() {
  const sigue = deskKeep();
  deskNav();
  if (tab !== 'juegos') { sigue(); return; }
  trKill(); ceButton();
  const all = gameItems();
  const f = all ? gFiltNow() : 'all';
  const count = k => all ? byFilt(all, k).length : 0;
  // (añadir un juego de este PC: solo aquí, en el modo escritorio)
  $('dFilt').innerHTML = `<button class="dFi dAdd f" data-act="addPick"><span>${I('plus')} Añadir un juego</span></button>` + (all ? D_GROUPS.map(([n, ok]) => { const l = gFilters.filter(([k]) => ok(k)); return l.length ? `<div class="dGrp">${n}</div>` +
    l.map(([k, lab]) => `<button class="dFi f ${k === f ? 'on' : ''}" data-act="dFilt|${esc(k)}"><span>${esc(lab)}</span><small>${count(k)}</small></button>`).join('') : ''; }).join('') : '');
  const so = G_BY[prefs.gSort] ? prefs.gSort : 'recent', view = prefs.dView === 'list' ? 'list' : 'grid';
  $('dSorts').innerHTML = D_SORTS.map(([k, l]) => `<button class="chip f ${k === so ? 'on' : ''}" data-act="dSort|${k}">${l}</button>`).join('');
  $('dViews').innerHTML = `<button class="dIco f ${view === 'grid' ? 'on' : ''}" data-act="dView|grid" title="Cuadrícula">${I('layout-grid')}</button><button class="dIco f ${view === 'list' ? 'on' : ''}" data-act="dView|list" title="Lista">${I('list')}</button>`;
  deskList(); sigue();
}
function deskItems() {
  const all = gameItems(); if (!all) return null;
  const q = srchN(dQuery);
  return byFilt(all, gFiltNow()).filter(x => !q || srchN(x.title).includes(q)).sort(gSort(gFiltNow()));
}
let deskLast = null;
function deskList() {
  const grid = $('dGrid'), items = deskItems(), view = prefs.dView === 'list' ? 'list' : 'grid';
  const hadFocus = document.activeElement && document.activeElement.closest('#dGrid') ? document.activeElement.dataset.k : null;
  const st = grid.scrollTop;
  grid.className = 'dGrid ' + view; if (!items || !items.length) { deskLast = null; dSel = null; }
  if (!items) { grid.innerHTML = `<div class="dMsg"><span class="spin">${I('refresh-cw')}</span> Buscando tus juegos…</div>`; $('dCount').textContent = ''; deskDetail(); return; }
  $('dCount').textContent = `${items.length} ${items.length === 1 ? 'juego' : 'juegos'}`;
  if (prefs.gSort === 'mc') mcAsk(items);
  if (items.length && (!items.some(x => x.key === dSel) || mcFollowFirst(grid))) {
    if (!dSel) mcAutoStart(!mcOf(items[0]));
    dSel = items[0].key;
  }
  if (!items.length) grid.innerHTML = `<div class="dMsg">${dQuery ? `Ningún juego con «${esc(dQuery)}»` : gFiltNow() === 'all' ? 'No se encontraron juegos. Conecta tus tiendas en <b>Cuentas</b>.' : 'Ningún juego con este filtro'}</div>`;
  // (12-12-2026, «mejora la fluidez») si la cuadrícula sale igual que estaba, se deja (con sus carátulas puestas) y solo se mueve lo elegido: se construía entera
  // -500 carátulas, hasta 190 ms- cada vez que se volvía a Biblioteca o llegaban datos
  else { const html = items.map(x => {
    const pl = x.icons.length ? `<span class="pl">${x.icons.map(platIco).join('')}</span>` : '';
    const run = running.has(x.key) ? '<span class="run">Jugando</span>' : unJob && unJob.key === x.key && !unEnd(unJob) ? '<span class="run un">Desinstalando…</span>' : '';   // (12-12-2026: unBadge)
    const dim = (x.g && !x.g.installed) || x.r ? ' dim' : '';
    if (view === 'list') return `<button class="dRow f${dim}" data-k="${esc(x.key)}" data-act="dSel|${esc(x.key)}">
      <span class="dThumb" style='background-image:${x.img ? cssUrl(x.img) + ',' : ''}${grad(x.title)}'></span>
      <span class="dT"><b>${esc(x.title)}</b>${run}${mcPillD(x)}</span><span class="dSrc">${pl}${x.g ? esc(STORE[x.g.store] || '') : x.r ? 'No está en este PC' : 'Consola'}</span>
      <span class="dM">${x.min ? fmtH(x.min) : '—'}</span><span class="dM">${x.last ? new Date(x.last * 1000).toLocaleDateString(i18n.loc()) : '—'}</span></button>`;
    return `<button class="dCard f${dim}" data-k="${esc(x.key)}" data-act="dSel|${esc(x.key)}"${x.img ? ` data-img="${esc(x.img)}" data-title="${esc(x.title)}"` : ''} style='background-image:${grad(x.title)}'>${pl}${run}${mcPillD(x)}<span class="lab">${esc(x.title)}</span></button>`;
  }).join('');
    if (html !== deskLast || grid.childElementCount !== items.length) { grid.innerHTML = html; deskLast = html; }
    for (const el of grid.querySelectorAll('.on')) if (el.dataset.k !== dSel) el.classList.remove('on');
    const el = dSel && grid.querySelector(`[data-k="${CSS.escape(dSel)}"]`); el && el.classList.add('on'); }
  grid.scrollTop = st;
  for (const t of grid.querySelectorAll('[data-img]')) dLazy.observe(t);
  deskDetail();
  if (hadFocus) { const el = grid.querySelector(`[data-k="${CSS.escape(hadFocus)}"]`) || grid.querySelector('.on'); el && el.focus({ preventScroll: true }); }
}
const deskItem = k => (gameItems() || []).find(x => x.key === k) || null;
function deskDetail() {
  const x = dSel && deskItem(dSel), d = $('dDet');
  queueMicrotask(deskKeep());
  if (!x) { d.innerHTML = `<div class="dMsg">Elige un juego para ver su ficha</div>`; return; }
  // (de tus listas, sin estar en este PC: su título, su portada y quitarlo de la lista)
  if (x.r) { const w = mkWhere(x); d.innerHTML = `<div class="dHero" style='background-image:${x.hero || x.img ? cssUrl(x.hero || x.img) + ',' : ''}${grad(x.title)}'></div>
    <div class="dInfo"><h2>${esc(x.title)}</h2><dl class="dFacts">${w ? `<dt>Tienda</dt><dd>${esc(w)}</dd>` : ''}<dt>Estado</dt><dd>No está en este PC</dd><dt>Lista</dt><dd>${MARK_N[x.r.s]}</dd></dl>
      <div class="actions sm">${btn(x.r.s === 'done' ? 'Quitar de Pasados' : 'Quitar de Jugando', `dMark|${x.key}|none`, 0, 'x')}</div></div>`; return; }
  const g = x.g, e = x.e, bg = g ? (g.hero || g.tile) : e.img, m = markOf(x.key);
  const con = g ? consoleOf(g) : null, u = g ? consoleIx().u.get(g.key)||con?.e : e;
  const facts = [];
  if (g) facts.push(['Tienda', esc(STORE[g.store] || g.store) + (g.family ? ' (familia)' : '')], ['Estado', running.has(g.key) ? '<span class="ok">Jugando ahora</span>' : g.installed ? 'Instalado' : 'No instalado']);
  else facts.push(['Plataformas', Object.keys(e.plats).filter(p => p !== 'pc' && conOn(p) && PLAT[p]).map(p => PLAT[p].n).join(' · ')]);
  if (con) facts.push(['También en', PLAT[con.cp].n]);
  facts.push(['Tiempo jugado', x.min ? fmtH(x.min) : '—'], ['Última vez', fmtDate(x.last) || 'Nunca']);
  if (m) facts.push(['Lista', MARK_N[m]]);
  const main = g ? (g.installed ? playBtn(g) : btn('Instalar', 'install|' + g.key, 1, 'download') + (con && canPlayCon(con.cp) ? btn(`Jugar en ${PLAT[con.cp].n}`, 'conAsk|pc:' + g.key, 0, 'tv') : ''))
    : canPlayCon(e.cp) ? btn(srcsFor(e.cp).length ? 'Jugar en la consola' : 'Jugar con Remote Play', 'conAsk|' + x.key, 1, srcsFor(e.cp).length ? 'tv' : 'wifi') : '';
  const mk = (s, on, off, ic) => m === s ? btn(on, `dMark|${x.key}|none`, 0, 'check') : btn(off, `dMark|${x.key}|${s}`, 0, ic);
  d.innerHTML = `<div class="dHero" style='background-image:${bg ? cssUrl(bg) + ',' : ''}${grad(x.title)}'></div>
    <div class="dInfo"><h2>${esc(x.title)}</h2><div class="dSummary">${mcLine(x)}${achievementMeter(u)}</div>
      ${main ? `<div class="actions">${main}${g && g.custom ? btn('Quitar de Playnido', 'customDel|' + g.key, 0, 'trash-2') : ''}${g ? foBtn(g) : ''}</div>` : ''}
      ${g && g.noCount ? `<p class="ncTag">${I('eye-off')}Añadido a mano: no cuenta horas ni perfil</p>` : ''}
      <dl class="dFacts">${facts.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
      <div class="actions sm">${mk('playing', 'Jugando', 'Lo estoy jugando', 'play')}${mk('done', 'Pasado', 'Ya me lo he pasado', 'trophy')}${btn('No lo tengo', `dMark|${x.key}|hidden`, 0, 'eye-off')}${u && u.total ? btn('Horas y logros', 'hours|' + u.key, 0, 'clock') : ''}</div>
    </div>`;
}
function deskSelect(k, focusMain) {
  dSel = k;
  for (const el of $('dGrid').querySelectorAll('.on')) el.classList.remove('on');
  const el = $('dGrid').querySelector(`[data-k="${CSS.escape(k)}"]`); el && el.classList.add('on');
  deskDetail();
  if (focusMain) { const b = $('dDet').querySelector('.btn'); b && b.focus(); }
}
async function setUi(m, anchor) {
  ui = await api.uiMode(m, anchor);
  document.body.classList.toggle('desk', desk());
  if (desk()) document.body.classList.remove('homing', 'gdetail');
  render();
}
// (con el teclado o el mando, ponerse en un juego lo elige; con el ratón, al hacer clic)
document.addEventListener('pointerdown', () => { dMouse = true; lastInputAt = Date.now(); }, true);
document.addEventListener('keydown', () => { dMouse = false; }, true);
document.addEventListener('focusin', e => { const c = e.target.closest && e.target.closest('#dGrid [data-k]'); if (c && !dMouse && c.dataset.k !== dSel) deskSelect(c.dataset.k); });
document.addEventListener('dblclick', e => {
  const c = e.target.closest('#dGrid [data-k]'); if (!c) return;
  const x = deskItem(c.dataset.k); if (!x || x.r) return;
  if (x.g) act((x.g.installed ? 'play|' : 'install|') + x.key); else if (conOK() || (x.e && canPlayCon(x.e.cp))) act('conAsk|' + x.key);
});
document.addEventListener('contextmenu', e => {
  const c = e.target.closest('#dGrid [data-k]'); if (!c) return;
  e.preventDefault(); deskSelect(c.dataset.k); lastKey.juegos = c.dataset.k; options();
});
document.getElementById('dq').addEventListener('input', e => { dQuery = e.target.value; deskList(); });
document.querySelector('.dSearch span').innerHTML = I('search');




let accountView='all';
const accountTabs=[['all','Todas','layers'],['pc','PC','monitor'],['console','Consola','gamepad-2'],['linked','Conectadas','link']];
function accountMatches(id){
  if(accountView==='all')return true;
  if(accountView==='linked')return !!accounts[id];
  return ACC_INFO[id]?.group===(accountView==='pc'?'PC':'Consola');
}
function accountOverview(id,s){
  const n=s.owned?.length??s.games?.length??0;
  const min=(s.owned||s.games||[]).reduce((t,g)=>t+Math.max(0,Number(g.minutes)||0),0);
  const a=ACC_INFO[id];
  return `<div class="accountOverview"><div class="accountLogo">${a.icon()}</div>
    <div><div class="kicker">${esc(a.n)} · Conectada</div><h1>${esc(s.user||'Tu cuenta')}</h1></div></div>
    <div class="accountCount"><span>${I('library')}<b>${n}</b>${n===1?'juego':'juegos'}</span>${min?`<span>${I('clock')}<b>${fmtH(min)}</b></span>`:''}</div>`;
}
const SETTING_TABS=[
  ['game','Juegos','gamepad-2',['fpsobj','display','storage','hidden','shops']],
  ['console','Consola','tv',['cons','capture','remote']],
  ['devices','Dispositivos','bluetooth',['bt','wifi','sound']],
  ['app','Playnido','settings',['startup','uimode','frNotif','lang','region']],
  ['help','Ayuda','info',['update','fb','about','affil']]
];
const settingTab=()=>SETTING_TABS.find(([, , , keys])=>keys.includes(lastKey.ajustes))||SETTING_TABS[0];
let progressView='time', progressOrigin=null;
const progressTabs=[['time','Más jugados','clock'],['recent','Recientes','rotate-ccw'],['near','A punto','trending-up'],['complete','Completados','trophy']];
function homePanes(){
  if(tab==='consola'&&ceInfo)return consoleTabs();
  if(tab==='ajustes')return SETTING_TABS;
  if(tab==='cuentas')return accountTabs;
  if(tab==='horas'&&games)return progressTabs;
  return [];
}
function activePane(){
  if(tab==='ajustes')return settingTab()[0];
  if(tab==='cuentas')return accountView;
  return tab==='horas'?progressView:consoleView;
}
function homeBar(){
  const pages=homePanes();
  if(!pages.length)return '';
  const menu=pages.map(([k,n,icon])=>navChip(n,'homePane|'+k,tab==='consola'?icon:I(icon),activePane()===k)).join('');
  const extra=tab==='horas'&&unified().length?navChip('Resumen','progressSheet',I('layers'),false):
    tab==='consola'?navChip('Ajustes','consoleSettings',I('settings'),false):'';
  return subLt(`<span class="chipGrp homeTabs">${menu}</span>`)+(extra?`<span class="paneExtra">${extra}</span>`:'');
}
function openPane(v){
  const pages=homePanes(), oldIndex=pages.findIndex(([k])=>k===activePane());
  const pane=pages.find(([k])=>k===v);
  if(!pane)return;
  if(tab==='ajustes')lastKey.ajustes=pane[3][0];
  if(tab==='cuentas'){accountView=v;lastKey.cuentas=null;}
  if(tab==='consola'){consoleView=v;lastKey.consola=v==='links'&&ceInfo?.running?'src:'+(ceInfo.mode||'cap'):null;}
  if(tab==='horas'){progressView=v;lastKey.horas=null;}
  sound('tab');render();backToRail();
  const direction=Math.sign(pages.indexOf(pane)-oldIndex);
  if(direction&&!fxOff())moveIn($('rail'),direction*18,0,205);
}
function progressItems(){
  const list=unified();
  if(progressView==='recent')return list.slice().sort((a,b)=>b.last-a.last);
  if(progressView==='complete')return list.filter(allAchievements);
  if(progressView==='near')return list.map(e=>({e,a:progressSeries(e,'near')})).filter(x=>x.a)
    .sort((x,y)=>(x.a.total-x.a.cur)-(y.a.total-y.a.cur)||y.a.cur-x.a.cur).map(x=>x.e);
  return list;
}
let libraryGrid=false;
try { libraryGrid=localStorage.getItem('library.view')==='grid'; } catch {}
function libraryViewButton(){
  const title=libraryGrid?'Vista de carrusel':'Vista de cuadrícula';
  return `<button class="chip f ${libraryGrid?'on':''}" data-act="libView" title="${title}" aria-label="${title}" aria-pressed="${libraryGrid}">${I(libraryGrid?'layers':'layout-grid')}</button>`;
}
function railHeading(){
  const header=$('railHeader'),rail=$('rail');
  if(!header)return;
  const count=rail.childElementCount;
  const first=rail.firstElementChild?.dataset.k;
  let label='',n=0;
  if(tab==='juegos'&&first&&!first.startsWith('_')){
    const cur=gFiltNow();
    label=cur==='all'?'Mi biblioteca':gFilters.find(([k])=>k===cur)?.[1];
    if(gSearch)label='Resultados';
    n=count;
  }
  if(tab==='horas'){header.innerHTML=first==='_load'?'':progressHeader();return;}
  if(tab==='amigos'){
    const people=frSrc==='pn' ? pnData?.friends || [] : (friends || []).filter(f=>frPlat==='all'||f.plat===frPlat);
    const on=people.filter(f=>frSrc==='pn'?pnOnline(f):f.state==='playing'||f.state==='online').length;
    header.innerHTML=`<h2>Amigos</h2><b>${people.length}</b><i></i>${people.length ? `<span class="friendCount">${nOn(on)}</span>` : ''}`;
    return;
  }
  if(tab==='consola'&&count>0&&first!=='_load'){
    label=consoleView==='links'?'':'Últimas partidas';
    n=consoleView==='links'||first==='_noCon'?0:count;
  }
  header.innerHTML=label?`<h2>${esc(label)}</h2>${n?`<b>${n}</b>`:''}<i></i>`:'';
}
function verticalRail(){
  return document.body.classList.contains('libraryGrid')||tab==='ajustes'||tab==='cuentas'||tab==='horas'||tab==='amigos';
}
function sectionMove(el,dir){
  if(tab==='consola'&&consoleView==='links'&&el&&$('rail').querySelector('.deviceCard')){
    let to=null;
    if(dir==='d'&&el.closest('#sub'))to=$('rail').querySelector(`[data-k="${CSS.escape(lastKey.consola||'')}"]`)||$('rail').querySelector('.f');
    if(dir==='d'&&el.closest('#rail')){
      const mid=t=>t.getBoundingClientRect().left+t.offsetWidth/2;
      const pos=mid(el);
      let distance=Infinity;
      for(const game of $('hero').querySelectorAll('.recentGame')){
        const dx=Math.abs(mid(game)-pos);
        if(dx<distance){distance=dx;to=game;}
      }
      if(!to)to=$('hero').querySelector('.f');
    }
    if(dir==='r'&&el.closest('.recentDeck')&&!el.nextElementSibling)to=$('hero').querySelector('.recentTop .f');
    if((dir==='l'||dir==='d')&&el.closest('.recentTop'))to=$('hero').querySelector('.recentGame:last-child');
    if(dir==='u'&&el.closest('.recentDeck,.recentEmpty,.recentTop'))to=$('rail').querySelector(`[data-k="${CSS.escape(lastKey.consola||'')}"]`)||$('rail').querySelector('.f');
    if(to){sound('move');to.focus({preventScroll:true});return true;}
  }
  if(!el||inDetail()||!verticalRail())return false;
  const grid=tab==='juegos',rail=$('rail');
  const focus=b=>{
    if(!b){bump(el,dir);return true;}
    trEnded=null;sound('move');b.focus({preventScroll:true});return true;
  };
  if(!el.closest('#rail')){
    if(dir==='d'&&el.closest('#sub'))return focus(rail.querySelector('.selected')||rail.querySelector('.f'));
    if(!grid&&dir==='l'&&el.closest('#hero')){
      const r=el.getBoundingClientRect();
      const neighbor=[...$('hero').querySelectorAll('.f')].some(other=>{
        if(other===el||!other.offsetParent)return false;
        const b=other.getBoundingClientRect();
        return b.right<r.left+2 && Math.min(b.bottom,r.bottom)-Math.max(b.top,r.top)>4;
      });
      if(!neighbor)return focus(rail.querySelector('.selected'));
    }
    return false;
  }
  if(!grid){
    if(dir==='r')return focus([...$('hero').querySelectorAll('.f')].find(t=>t.offsetParent));
    if(dir==='l')return desk()?false:focus($('tabs').querySelector('.on'));
    if(dir==='u'&&!el.previousElementSibling)return focus($('sub').querySelector('.on')||$('tabs').querySelector('.on')||$('dNav').querySelector('.on'));
    return focus(dir==='u'?el.previousElementSibling:el.nextElementSibling);
  }
  if(dir==='l'||dir==='r')return focus(dir==='l'?el.previousElementSibling:el.nextElementSibling);
  const columns=getComputedStyle(rail).gridTemplateColumns.split(' ').length;
  let next=el;
  for(let i=0;i<columns;i++)next=dir==='u'?next?.previousElementSibling:next?.nextElementSibling;
  if(!next&&dir==='u')return focus($('sub').querySelector('.on')||$('sub').querySelector('.f'));
  if(!next&&el.offsetTop<rail.lastElementChild.offsetTop)next=rail.lastElementChild;
  return focus(next);
}
let railLast = { html: null, tab: null, n: -1 };
const railCache = new Map();
function render() {
  if (tab !== 'horas') progressOrigin = null;
  if (storeExpanded() && tab!=='tienda') document.body.classList.remove('shopDetail');
  if (tab === 'energia' && desk()) tab = 'ajustes';
  if (tab === 'consola' && !conOK()) tab = 'juegos';   // (antes de pintar el escritorio: si no, salía la fila del modo consola en vez de la biblioteca)
  meChip();
  document.body.classList.toggle('desk', desk());
  document.body.classList.toggle('dlib', deskLib());
  if(tab!=='juegos'||desk()) document.body.classList.remove('gdetail');
  if(tab!=='juegos'||desk())document.body.classList.remove('libraryGrid');
  if (tab !== 'juegos' || prefs.gSort !== 'mc') mcAutoSince = null;
  if (desk()) { deskRender(); if (tab === 'juegos') { document.body.dataset.tab = tab; return; } }
  ceButton();
  document.body.dataset.tab = tab;
  // (arriba, en las pestañas o en los filtros: si se pinta lo mismo con datos que llegan solos -carátulas, cuentas, precios…-, se sigue en el mismo
  // botón; antes cada dato te bajaba a la fila. Al cambiar de pestaña, de sección o de filtro, a la fila como siempre)
  const view = [tab, tab==='noticias' ? newsView : tab === 'tienda' ? secKey() : tab === 'juegos' ? prefs.gFilt + '|' + gSearch : tab === 'amigos' ? frSrc + frPlat : ''].join('|'), fa = document.activeElement;
  const topAct = view === render.view && fa && fa.closest && fa.closest('#tabs, #sub, #dNav') ? fa.dataset.act : '';
  if (tab === 'amigos' && accounts.nsf && view !== render.view && frSrc === 'plat') queueMicrotask(() => loadFriends(true));
  render.view = view;
  if (paintT && tab === 'tienda' && railLast.tab === tab) cardFlush();   // (los precios que estaban a punto de pintarse)
  // (si la fila sale igual que la última vez -datos que llegan solos y no la cambian-, no se vuelve a construir: con cientos de juegos
  // eran 50-100 ms de tirón y las carátulas parpadeaban al volver a cargarse)
  const railEl = $('rail'), prevTab = railLast.tab;
  if (prevTab !== tab) { cholloHold = null; if (tab === 'tienda') mcSnapSec = null; }
  const hasPanes=tab==='ajustes'||tab==='consola'||tab==='horas'||tab==='cuentas';
  const fa0 = prevTab === tab && !(tab === 'juegos' && !lastKey.juegos) && !(hasPanes&&railLast.pane!==activePane()) && !(tab==='tienda' && railLast.sec!==secKey()) ? railNav() : null, fIdx = fa0 ? [...railEl.children].indexOf(fa0.closest('#rail > *')) : -1;
  const followFirst = tab === 'juegos' && mcFollowFirst(railEl);
  const rh = R[tab].rail();
  if (rh !== railLast.html || tab !== railLast.tab || railEl.childElementCount !== railLast.n) {
    // (las filas grandes -cientos de juegos- se guardan al cambiar de pestaña: al volver, si no han cambiado, se ponen tal cual, con
    // sus carátulas ya cargadas; antes se construían otra vez -20 ms más- y las carátulas volvían a aparecer una a una)
    if (railLast.tab && railLast.tab !== tab && railLast.n > 60 && railEl.childElementCount === railLast.n) {
      const frag = document.createDocumentFragment();
      while (railEl.firstChild) frag.appendChild(railEl.firstChild);
      railCache.set(railLast.tab, { html: railLast.html, frag });
    }
    const c = railCache.get(tab);
    railCache.delete(tab);
    if (c && c.html === rh) railEl.replaceChildren(c.frag); else railEl.innerHTML = rh;
    railLast = { html: rh, tab, n: railEl.childElementCount };
  }
  if(tab==='tienda') railLast.sec=secKey();
  if(hasPanes)railLast.pane=activePane();
  document.body.classList.toggle('libraryGrid',libraryGrid&&tab==='juegos'&&!railEl.firstElementChild?.dataset.k.startsWith('_'));
  railHeading();
  $('sub').innerHTML = tab === 'tienda' ? storeBar()
    // (el orden y los filtros, cada uno en su grupo: si los filtros no caben, bajan a otra línea debajo de los filtros, no de Recientes)
    : tab==='noticias' ? newsBar()
    : tab === 'juegos' && lib() ? gamesBar() : tab === 'amigos' ? friendsBar() : homeBar();
  if (!desk()) renderTabs();
  subFit();
  if (prevTab && prevTab !== tab) tabEnter(prevTab, tab);
  for (const t of $('rail').querySelectorAll('[data-img]')) lazy.observe(t);
  if ($('ov').classList.contains('show')) return;
  // (14-12-2026: la tarjeta que tenía el foco antes de repintar -lastKey se pone un momento después al moverse deprisa y volvía unas atrás-)
  const fk = fa0 && fa0.closest('#rail > *'), want = (fk && fk.dataset.k && $('rail').querySelector(`[data-k="${CSS.escape(fk.dataset.k)}"]`) ? fk.dataset.k : null) || lastKey[tab];
  // (14-12-2026: si la tarjeta elegida ya no está en la fila repintada, la que ha quedado en su sitio; antes, la primera)
  const el = followFirst ? railEl.firstElementChild : (want && $('rail').querySelector(`[data-k="${CSS.escape(want)}"]`)) || (fIdx >= 0 && $('rail').children.length ? [...$('rail').children].slice(0, fIdx + 1).reverse().find(t => t.classList.contains('f')) : null) || $('rail').querySelector('.f');
  // (si estabas en los botones de la ficha, un repintado por datos que llegan solos -amigos, cuentas, apps…- ya no te devuelve a la
  // fila: la ficha se pinta con lo nuevo y sigues en el mismo botón)
  if (tab === 'juegos' && (!want || want.startsWith('_'))) mcAutoStart(el?.querySelector('.mcs.unknown'));
  const a = document.activeElement, act = a && a.closest && a.closest('#hero') && a.dataset.act;
  if (act && el && el.dataset.k === want) {
    const h = $('hero'), st = h.scrollTop;
    hero(want); h.scrollTop = st;
    if (h.contains(document.activeElement)) { railTo(el, true); return; }   // (hero() deja elegido el mismo botón)
  }
  const top = topAct && [...document.querySelectorAll('#tabs .f, #sub .f, #dNav .f')].find(e => e.offsetParent && e.dataset.act === topAct);
  // (al darle el foco, la primera vez que se ve una pestaña, la ficha ya se pinta -focusin-: no otra vez)
  if (el) { const n = heroN; (top || el).focus({ preventScroll: true }); if (heroN === n) hero(el.dataset.k); railTo(el, true); } else if (top) top.focus({ preventScroll: true });
}
// Desplazamiento de la fila: una sola animación continua que persigue al seleccionado
// (al mantener pulsado no se queda atrás ni se reinicia en cada paso).
// Es un muelle amortiguado: arranca suave, va ganando velocidad y frena sin pasarse, igual en cualquier pantalla (va por tiempo, no por fotogramas).
let railGoal = 0, railAnim = 0, railPos = 0, railVel = 0, railT = 0;
function railTo(el, instant) {
  if (el.closest('.nRow')) return newsRailTo(el, instant);
  if(verticalRail()){
    const rail=$('rail');
    cancelAnimationFrame(railAnim);railAnim=0;
    if(instant||fxOff()){
      const g=glides.get(rail); if(g?.raf){cancelAnimationFrame(g.raf);g.raf=0;}
      rail.scrollTop=el.offsetTop-(rail.clientHeight-el.offsetHeight)*.36;
    }else listGlide(rail,el);
    return;
  }
  const r = $('rail');
  railGoal = Math.max(0, Math.min(el.offsetLeft + el.offsetWidth / 2 - r.clientWidth / 2, r.scrollWidth - r.clientWidth));
  if (instant || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { cancelAnimationFrame(railAnim); railAnim = 0; railVel = 0; r.scrollLeft = railPos = railGoal; return; }
  if (!railAnim) { railPos = r.scrollLeft; railVel = 0; railT = performance.now(); railAnim = requestAnimationFrame(railStep); }
}
function railStep(now) {
  const r = $('rail'), dt = Math.min(.08, Math.max(0, (now - railT) / 1000));
  railT = now;
  railGoal = Math.max(0,Math.min(railGoal, r.scrollWidth - r.clientWidth));
  // Solución exacta del muelle crítico, independiente de los Hz del monitor.
  const x = railPos - railGoal, w = 17, damping = Math.exp(-w*dt);
  if (railVel*x > 0) railVel = 0;
  const v = railVel + w*x;
  railPos = railGoal + (x + v*dt)*damping;
  railVel = (railVel - w*v*dt)*damping;
  if (Math.abs(railGoal - railPos) < 0.5 && Math.abs(railVel) < 8) { r.scrollLeft = railPos = railGoal; railVel = 0; railAnim = 0; return; }
  r.scrollLeft = railPos;
  railAnim = requestAnimationFrame(railStep);
}
function refreshHero() { if (lastKey[tab]) hero(lastKey[tab]); }
let trCalled = false, heroN = 0;
function hero(k) {
  if (deskLib()) return;   // (en la biblioteca del modo escritorio, la ficha va en su panel)
  heroN++;
  // (la misma ficha de la Tienda: solo lo que ha cambiado; y el tráiler, si se había parado -un juego que se cierra…-)
  if (tab === 'tienda' && heroOn === k && lastKey.tienda === k) { heroRefresh(k); if (trWant === null && trQ) trailer(trQ); return; }
  heroOn = tab === 'tienda' ? k : null;
  const changed = lastKey[tab] !== k && !!$('hero').innerHTML;
  if (lastKey[tab] !== k) $('hero').scrollTop = 0;
  lastKey[tab] = k; trCalled = false;
  if(verticalRail()){
    const rail=$('rail');
    rail.querySelector('.selected')?.classList.remove('selected');
    rail.querySelector(`[data-k="${CSS.escape(k)}"]`)?.classList.add('selected');
  }
  // (la misma ficha otra vez, con datos nuevos y uno de sus botones elegido: se sigue en él o, si ya no está, en el que ocupa su sitio. Antes se
  // perdía y el mando bajaba a la fila: tras «Buscar actualizaciones», un precio que llega, un ajuste cambiado desde el menú rápido…)
  const h = $('hero'), a = document.activeElement, at = tab + '|' + k, was = hero.at === at && a && a !== h && h.contains(a) ? { act: a.dataset.act, i: [...h.querySelectorAll('.f')].indexOf(a) } : null;
  hero.at = at;
  const wantBt = tab === 'ajustes' && k === 'bt';
  if (wantBt && !btLive) { btLive = true; api.bt('start'); } else if (!wantBt && btLive) { btLive = false; bt = null; btForget = null; api.bt('stop'); }
  $('hero').innerHTML = R[tab].hero(k); if (!trCalled) trailer(null);
  if (was) { const L = [...h.querySelectorAll('.f')], b = L.find(e => e.dataset.act === was.act) || L[Math.min(was.i, L.length - 1)]; if (b) { b.focus({ preventScroll: true }); padReveal(b); } }
  heroFit();
  if (changed) heroIn();
}
// (11-12-2026, pasada de interfaz) Al pasar de una cosa a otra en la fila, lo de arriba entra con un fundido corto y sube un poco,
// en vez de cambiar de golpe (como en las consolas). No se repite si lo de arriba solo se vuelve a pintar con datos nuevos
// Movimiento corto de entrada. Una segunda pulsación reemplaza la animación en curso.
function moveIn(el,x,y,ms=230){
  if(!el?.animate||fxOff())return;
  el._arrival?.cancel();
  el._arrival=el.animate([{opacity:.42,translate:x+'px '+y+'px'},{opacity:1,translate:'0px 0px'}],
    {duration:ms,easing:'cubic-bezier(.17,.8,.25,1)'});
}
function heroIn() {
  const h = $('hero'); if (fxOff() || !h.animate || (h._in && h._in.tab && h._in.playState === 'running')) return;
  if (h._in) h._in.cancel();
  h._in = h.animate([{ opacity: 0.35, transform: 'translateY(0.7vh)' }, { opacity: 1, transform: 'none' }], { duration: 230, easing: 'cubic-bezier(.2,.8,.2,1)' });
}
// Al cambiar de sección (LB / RB), la fila entra desde el lado hacia el que vas y lo de arriba con ella, un poco detrás
function tabEnter(a, b) {
  const h = $('hero'); if (fxOff() || !h.animate) return;
  const L = tabList().map(x => x[0]), d = L.indexOf(b) < L.indexOf(a) ? -1 : 1, E = 'cubic-bezier(.2,.85,.25,1)';
  if (h._in) h._in.cancel();
  moveIn($('rail'),d*Math.min(42,innerWidth*.033),0,265);
  h._in = h.animate([{ opacity: 0, transform: `translateX(${d * 1.6}vw)` }, { opacity: 1, transform: 'none' }], { duration: 265, delay: 20, easing: E, fill: 'backwards' }); h._in.tab = true;
  const s = $('sub'); if(s?.innerHTML)moveIn(s,d*12,0,200);
}
// Si lo de arriba no cabe (Ajustes con muchas opciones, la lista de países…), antes se cortaba a media línea detrás de la fila; ahora
// se difumina por el borde por el que sigue y se puede bajar (con el stick derecho o al ir con la cruceta a lo de abajo)
function heroFit() {
  const h = $('hero'); if (!h) return;
  const f = b => { const o = b.scrollHeight > b.clientHeight + 4; b.classList.toggle('ovT', o && b.scrollTop > 4); b.classList.toggle('ovB', o && b.scrollTop + b.clientHeight < b.scrollHeight - 4); };
  f(h); for (const b of h.querySelectorAll('.regionList')) f(b);
}
(() => { const h = $('hero'); if (!h) return; let raf = 0; const q = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; heroFit(); }); };
  h.addEventListener('scroll', q, { capture: true, passive: true });
  new MutationObserver(q).observe(h, { childList: true, subtree: true, characterData: true });
  if (window.ResizeObserver) new ResizeObserver(q).observe(h); })();
function backToRail() {
  leaveComparison();
  if(document.body.classList.contains('gdetail')){
    document.body.classList.remove('gdetail');
    moveIn($('rail'),0,16,210);
  }
  if (deskLib()) { const c = $('dGrid').querySelector(`[data-k="${CSS.escape(dSel || '')}"]`) || $('dGrid').querySelector('.f'); c && c.focus({ preventScroll: false }); return; }
  const el = $('rail').querySelector(`[data-k="${CSS.escape(lastKey[tab] || '')}"]`) || $('rail').querySelector('.f');
  el && el.focus({ preventScroll: true });
}
document.addEventListener('focusin', e => {
  const t = e.target;
  if (t.closest('#hero') && trQ && ['juegos', 'consola', 'amigos', 'tienda'].includes(tab)) trailerFull();
  if (t.closest('#rail, #tabs, #sub, #dNav')) { document.body.classList.remove('gdetail'); leaveComparison(); }
  if (t.closest('#rail')) {
    if (!hoverSound() && stopFull()) { trWant = null; trailer(trQ); }
    if(tab==='consola'&&consoleView==='links'&&t.matches('.deviceCard')&&$('hero').querySelector('.recentDeck,.recentEmpty'))lastKey.consola=t.dataset.k;
    else if (lastKey[tab] !== t.dataset.k || !$('hero').innerHTML) hero(t.dataset.k);
    else if (tab === 'tienda' && heroIt && heroIt.kept) { heroIt.kept = false; heroRefresh(t.dataset.k); }   // (al salir de la ficha: sus tiendas, por orden -shopRows-)
    railTo(t);
    if (tab === 'tienda' && t.dataset.k && t.dataset.k.startsWith('s:')) { const all = $('rail').children; if ([...all].indexOf(t) >= all.length - 10) moreSec(sec); }
  } else if (t.closest('.alist')) listGlide(t.closest('.alist'), t);
});
// (el usuario: «mejora el desplazamiento en los logros, que sea más satisfactorio y suave») la lista se desliza con un muelle amortiguado
// (como la fila de juegos): el elegido se queda a un tercio de la lista, sin saltos; al mantener pulsado, persigue sin reiniciarse
const glides = new WeakMap();
function listGlide(box, el) {
  if (box.scrollHeight <= box.clientHeight + 2) return;
  const a = box.getBoundingClientRect(), b = el.getBoundingClientRect();
  const max = box.scrollHeight - box.clientHeight;
  let goal = box.scrollTop + (b.top - a.top) - (box.clientHeight - b.height) * 0.36;
  goal = Math.max(0, Math.min(max, goal));
  let g = glides.get(box);
  if (!g) { g = { pos: box.scrollTop, vel: 0, goal, raf: 0, t: 0 }; glides.set(box, g); }
  if (!g.raf) { g.pos = box.scrollTop; g.vel = 0; }
  g.goal = goal;
  if (g.raf) return;
  g.t = performance.now();
  const step = now => {
    const dt = Math.min(0.05, (now - g.t) / 1000); g.t = now;
    // muelle crítico (sin pasarse): rigidez 170, amortiguación 2·√170
    const k = 170, c = 2 * Math.sqrt(k);
    g.vel += (k * (g.goal - g.pos) - c * g.vel) * dt; g.pos += g.vel * dt;
    if (Math.abs(g.goal - g.pos) < 0.5 && Math.abs(g.vel) < 5) { box.scrollTop = g.goal; g.raf = 0; return; }
    box.scrollTop = g.pos;
    g.raf = requestAnimationFrame(step);
  };
  g.raf = requestAnimationFrame(step);
  // (la rueda del ratón o la barra: manda el usuario)
  if (!box.__glideWheel) { box.__glideWheel = true; box.addEventListener('wheel', () => { const x = glides.get(box); if (x && x.raf) { cancelAnimationFrame(x.raf); x.raf = 0; } }, { passive: true }); }
}

function toast(t) { const e = $('toast'); e.textContent = t; e.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('show'), 2800); }
let ovN = 0;   // (cada ventana que se abre o se cierra: lo que llega tarde solo se pinta si la suya sigue puesta)
function overlay(html, noFocus) {
  const a = document.activeElement; ovN++;
  ovStack.push({ e: a, act: a && a.closest && a.closest('#hero') ? a.dataset.act : '' });
  const pane=$('panel'), nested=$('ov').classList.contains('show');
  if(!nested&&!fxOff()){
    const origin=a?.closest('.f')?.getBoundingClientRect();
    const x=origin?(origin.x+origin.width/2-innerWidth/2)*.055:0;
    const y=origin?(origin.y+origin.height/2-innerHeight/2)*.06:14;
    pane.style.setProperty('--from-x',Math.round(x)+'px');
    pane.style.setProperty('--from-y',Math.round(y)+'px');
  }
  pane.className='panel';pane.innerHTML=html;pane.scrollTop=0;$('ov').classList.add('show');
  if(nested&&!noFocus)moveIn(pane,0,9,180);
  if (!noFocus) { const f = $('panel').querySelector('.f'); f && f.focus(); }
  else if (a && a !== document.body && !$('panel').contains(a)) a.blur();   // («Cargando…»: el botón de detrás no se queda elegido -otra Ⓐ lo pulsaba-)
}
function closeOv() {
  if (!$('ov').classList.contains('show')) return false;
  if ($('panel').querySelector('#kbf')) {
    kb.text = ''; kb.reveal = false; kb.onDone = kb.back = null;
    $('panel').replaceChildren();
  } else ovGhost();
  ovN++;
  $('ov').classList.remove('show');
  // (una ventana abierta desde otra deja apuntado un botón que ya no existe: se vuelve al último que siga ahí o, si la ficha se ha pintado otra
  // vez mientras tanto, a ese mismo botón. Antes bajaba a la fila y la ficha del juego se cerraba)
  let p = null;
  for (const x of ovStack.splice(0).reverse()) { p = x.e && x.e !== document.body && x.e.isConnected && !$('panel').contains(x.e) ? x.e : x.act ? $('hero').querySelector(`[data-act="${CSS.escape(x.act)}"]`) : null; if (p) break; }
  p ? p.focus({ preventScroll: true }) : backToRail();
  return true;
}
// (la ventana que se cierra se desvanece: una copia quieta e inerte que se funde en 0,16 s; la de verdad ya está cerrada y el foco ya ha
// vuelto, así que no cambia nada de cómo funciona)
function ovGhost() {
  const o = $('ov'); if (fxOff() || !o.animate) return;
  const g = o.cloneNode(true); g.classList.add('ghost'); g.inert = true; g.setAttribute('aria-hidden', 'true');
  for (const e of g.querySelectorAll('iframe,video,audio,webview')) e.remove();
  o.after(g);
  const end = () => g.remove();
  const panel=g.querySelector('.panel');
  if(panel){
    panel.scrollTop=$('panel').scrollTop;
    panel.animate([{transform:'none'},{transform:'translateY(8px) scale(.978)'}],{duration:148,easing:'ease-in',fill:'forwards'});
  }
  g.animate([{opacity:1},{opacity:0}],{duration:150,easing:'ease-out'}).onfinish=end;setTimeout(end,420);
}

// ---------- elegir un programa de este PC (Añadir un juego / Añadir un programa) ----------
// (el usuario: «que sea como si fuera una consola, que ni se vea nada de Windows y sea full controlable con mando») una lista de Playnido
// con los programas del menú Inicio y del escritorio, con buscador; la ventana de archivos de Windows, solo en modo escritorio (es de ratón)
let progPick = null;
const progHead = k => `<div class="kicker">${I('app-window')} ${k === 'scProg' ? 'Añadir un programa' : 'Añadir un juego'}</div><h2>Elige el programa</h2>`;
async function progPicker(k) {
  const P = progPick = { k, list: null, q: '' };
  overlay(`${progHead(k)}<p class="info muted">Cargando…</p><div class="actions">${btn('Cancelar', 'close', 1, 'x')}</div>`);
  $('panel').classList.add('progPanel');
  const list = await api.progList().catch(() => []);
  if (progPick !== P || !$('ov').classList.contains('show') || !$('panel').classList.contains('progPanel')) return;   // (ya se cerró)
  P.list = list || [];
  progShow();
}
function progReopen() { if (!progPick || !progPick.list) return; overlay('', true); $('panel').classList.add('progPanel'); progShow(); }
function progShow(focusIdx) {
  const P = progPick; if (!P || !P.list) return;
  const q = P.q.trim().toLowerCase();
  const idx = P.list.map((p, i) => i).filter(i => !q || P.list[i].n.toLowerCase().includes(q));
  const where = p => p.where === 'desk' ? 'Escritorio' : p.where ? `<span data-noi18n>${esc(p.where)}</span>` : 'Menú Inicio';
  const rows = idx.map(i => { const p = P.list[i]; return `<button class="ach got f" data-act="progPick|${i}">${p.icon ? `<img src="${esc(p.icon)}" alt="">` : `<span class="noimg pi" data-pi="${i}">${I('app-window')}</span>`}
    <span class="at"><b data-noi18n>${esc(p.n)}</b><small>${where(p)}</small></span><span class="am">${I('chevron-right')}</span></button>`; }).join('');
  $('panel').innerHTML = `${progHead(P.k)}
    <p class="info muted">${P.list.length ? 'Los programas del menú Inicio y del escritorio de este PC.' : 'No hay programas en el menú Inicio ni en el escritorio de este PC.'}</p>
    ${q ? `<p class="info progQ">${I('search')}<b data-noi18n>${esc(P.q.trim())}</b>${idx.length ? '' : '<span>No hay ningún programa que se llame así.</span>'}</p>` : ''}
    ${rows ? `<div class="alist progList">${rows}</div>` : ''}
    <div class="actions wrap">${P.list.length ? btn(q ? 'Cambiar la búsqueda' : 'Buscar', 'progFind', !rows, 'search') : ''}${q ? btn('Ver todos', 'progAll', 0, 'list') : ''}${desk() ? btn('Buscar en el PC', 'progPickPC', 0, 'folder-open') : ''}${btn('Cancelar', 'close', 0, 'x')}</div>`;
  const f = (focusIdx != null && $('panel').querySelector(`[data-act="progPick|${focusIdx}"]`)) || $('panel').querySelector('.f'); f && f.focus();
  progIconsLoad(P);
}
async function progIconsLoad(P) {
  for (const el of [...$('panel').querySelectorAll('.pi[data-pi]')]) {
    if (progPick !== P || !document.body.contains(el)) return;
    const p = P.list[+el.dataset.pi]; if (!p) continue;
    if (p.icon === undefined) p.icon = await api.progIcon(p.file).catch(() => null);
    if (p.icon && document.body.contains(el)) { const img = document.createElement('img'); img.src = p.icon; img.alt = ''; el.replaceWith(img); }
  }
}
function progAdd(k, p) {
  keyboard(k !== 'scProg' ? 'Nombre del juego' : 'Nombre de la app', 'Cómo quieres que se llame en Playnido.', async n => {
    n = String(n || '').trim() || p.n;
    if (k !== 'scProg') {
      const r = await api.customGameAdd({ file: p.file, args: p.args, cwd: p.cwd, n, noCount: k === 'addGameNC' });
      if (r && r.error) { sound('error'); toast(r.error); return; }
      sound('toggle'); toast(`Añadido a tu biblioteca: ${n}`);
      games = await api.scan(); render();
    } else {
      const r = await api.scAdd({ file: p.file, args: p.args, n });
      if (r && r.error) { sound('error'); toast(r.error); return; }
      sound('toggle'); toast(`Acceso directo añadido: ${n}`);
      appsList = await api.apps(); appsView = 'sc'; render();
    }
  }, p.n);
}

// ---------- acciones ----------
async function act(a) {
  const [k, v, w] = a.split('|');
  if (k === 'noop' || appPending) return;
  if (!['tab', 'key', 'sec', 'gSort', 'gFilt', 'dSel', 'dFilt', 'dSort', 'dView'].includes(k)) sound('select');
  if (FO_ACTS.has(k)) return foAct(k, v, w);   // (FPS objetivo: Ajustes y la ficha del juego)
  // modo escritorio
  if(k==='sourceSetup'){
    closeOv();tab='ajustes';lastKey.ajustes=v==='cap'?'capture':v==='groups'?'cons':'remote';render();
    if(lastKey.ajustes==='remote')loadRp();
    return;
  }
  if(k==='progressSheet'){overlay(progressSummary());return;}
  if(k==='consoleSettings'){
    overlay(`<div class="kicker">${I('tv')} Consola</div><h2>Ajustes</h2><div class="actions pick">
      ${btn('Mis consolas','sourceSetup|groups',1,'gamepad-2')}${btn('Capturadora','sourceSetup|cap',0,'tv')}${btn('Remote Play','sourceSetup|remote',0,'wifi')}</div>`);return;
  }
  if(k==='homePane'){openPane(v);return;}
  if(k==='libView'){
    libraryGrid=!libraryGrid;
    try{localStorage.setItem('library.view',libraryGrid?'grid':'rail');}catch{}
    sound('toggle');render();backToRail();return;
  }
  if (k === 'dSel') { const again = v === dSel; deskSelect(v, again && !dMouse); if (again && !dMouse) return; sound('move'); return; }
  if (k === 'dFilt' || k === 'dSort' || k === 'dView') {
    if (k === 'dFilt') try { localStorage.setItem('gFilt', v); } catch {}
    prefs = await api.prefs({ [{ dFilt: 'gFilt', dSort: 'gSort', dView: 'dView' }[k]]: v }); sound('toggle'); lastKey.juegos = null;
    if (k === 'dSort' && v === 'mc') { dSel = null; $('dGrid').scrollTop = 0; }
    deskRender(); const c = document.querySelector(`#desk [data-act="${k}|${CSS.escape(v)}"]`); c && c.focus({ preventScroll: true }); return;
  }
  if (k === 'dMark') { optKey = v; await act('mark|' + w); return; }
  if (k === 'uiSet') { await setUi(v); sound('toggle'); toast(v === 'escritorio' ? 'Modo escritorio' : 'Modo consola'); if (v === 'consola') rebootHint(); return; }
  if (k === 'setupLang') {
    await setLang(v); sound('toggle');
    prefs = await api.prefs({ langAsked: true });
    closeOv(); render(); firstSetup(); return;
  }
  if (k === 'setupUi') {
    // (consola libre: la pantalla de consola, sin anclarse al PC ni abrirse con Windows: el paso de «al encender el PC» no hace falta)
    if (v === 'libre') { await setUi('consola', false); const r = await api.startup('no'); if (r && !r.error) startInfo = r; prefs = await api.prefs({ uiAsked: true, bootAsked: true }); }
    else { await setUi(v, v === 'consola' ? true : undefined); prefs = await api.prefs({ uiAsked: true }); }
    sound('toggle');
    closeOv(); render();
    if (v === 'consola') rebootLater = true;
    if (!firstSetup() && rebootLater) rebootHint();
    return;
  }
  if (k === 'setupBoot') {
    const r = await api.startup(v); startInfo = r;
    if (r.error) { sound('error'); toast(r.error); return; }
    prefs = await api.prefs({ bootAsked: true }); sound('toggle');
    closeOv(); render();
    if (r.mode === 'consola') rebootLater = true;
    if (!firstSetup()) { if (rebootLater) rebootHint(); else toast(`Iniciar con Windows: ${START_N[r.mode]}`); }
    return;
  }
  if (k === 'tab') { closeOv(); progressOrigin = null; tab = v; sound('tab'); render.view = null; render(); if (v === 'juegos' || v === 'consola') loadCe(); if (v === 'consola') { api.ceWarm(); if (rpAny()) loadRp(); } if (v === 'ajustes') loadRp(); }
  else if (k === 'showOffers') openComparison();
  else if (k === 'storeBack') backToRail();
  else if (k === 'storeBrowse') browseSheet(v);
  else if (k === 'secPick' || k === 'sec') enterSection(v);
  else if (k === 'gStores') gPickOv('Juegos', 'Tiendas', [['all', 'Todas'], ...gFilters.filter(f => f[0].startsWith('st:'))], 'gFiltOv', gFiltNow(), x => x === 'all' ? I('layout-grid') : gStoreIco(x));
  else if (k === 'gCats') gPickOv('Juegos', 'Categorías', [['all', 'Todas'], ...gFilters.filter(f => ['cat:coop', 'cat:online', 'demo'].includes(f[0]))], 'gFiltOv', gFiltNow(), x => G_ICO[x]);
  else if (k === 'gSorts') gPickOv('Juegos', 'Ordenar', G_SORTS, 'gSortOv', prefs.gSort || 'recent', x => G_SORT_ICO[x]);
  else if (k === 'gFiltOv' || k === 'gSortOv') {
    closeOv(); const kk = k === 'gFiltOv' ? 'gFilt' : 'gSort';
    if (kk === 'gFilt') try { localStorage.setItem('gFilt', v); } catch {}
    prefs = await api.prefs({ [kk]: v }); sound('toggle'); lastKey.juegos = null; render();
    const c = $('sub').querySelector(kk === 'gSort' ? '[data-act="gSorts"]' : v.startsWith('st:') ? '[data-act="gStores"]' : `[data-act="gFilt|${CSS.escape(v)}"]`) || $('sub').querySelector('[data-act="gCats"]'); c && c.focus();
  }
  else if (k === 'gSort' || k === 'gFilt') {
    if (k === 'gFilt') try { localStorage.setItem('gFilt', v); } catch {}
    prefs = await api.prefs({ [k]: v }); sound('toggle'); lastKey.juegos = null; render();
    const c = $('sub').querySelector(`[data-act="${k}|${CSS.escape(v)}"]`); c && c.focus();
  }
  else if (k === 'osWipe') {   // (menú de Options: quitar OptiScaler de los archivos del juego, preguntando antes)
    const g = gameByKey(optKey); if (!g) return;
    if (v === 'ask') {
      overlay(`<div class="kicker">OptiScaler</div><h2>${esc(g.title)}</h2><p class="info">Se quita OptiScaler de la carpeta del juego (lo haya puesto Playnido, tú o un mod) y el juego vuelve a ir sin él. Las DLL de FSR y XeSS se dejan: pueden ser del juego.</p>` +
        '<p class="info muted">Se guarda una copia en los datos de Playnido, por si hiciera falta.</p>' +
        `<div class="actions pick">${btn('Quitar OptiScaler', 'osWipe|go', 1, 'trash-2')}${btn('Cancelar', 'close', 0)}</div>`);
      return;
    }
    closeOv();
    const r = await api.fpsObj('osWipe', g.key).catch(() => ({ error: 'copy' }));
    if (!r || r.error) { sound('error'); toast(r && OS_ERR[r.error] || 'No se ha podido quitar OptiScaler'); }
    else toast(r.managed ? 'OptiScaler quitado: Playnido no lo volverá a poner en este juego' : 'OptiScaler quitado del juego');
    return;
  }
  else if (k === 'uninst') {   // (menú de Options: desinstalar, preguntando antes; después, cómo va: unShow)
    // (ya hay uno en marcha: cómo va, sea de este juego o de otro)
    if (unJob && !unEnd(unJob)) { closeOv(); unShow(true); return; }
    const g = gameByKey(v === 'retry' && unJob ? unJob.key : optKey); if (!g) return;
    if (v === 'ask') {
      if (running.has(g.key)) {
        sound('error');
        overlay(`<div class="kicker">Desinstalar</div><h2>${esc(g.title)}</h2><p>El juego está abierto: ciérralo antes de desinstalarlo.</p>
          <div class="actions pick">${btn('Cerrar el juego', 'closeG|' + g.key, 1, 'x')}${btn('Cancelar', 'close', 0)}</div>`);
        return;
      }
      const who = UNINST_HOW[g.store] || 'su desinstalador';
      // (Xbox / Microsoft Store: lo quita Windows al confirmarlo aquí; Epic: su biblioteca, que no tiene desinstalador aparte)
      const how = g.store === 'xbox' ? '<p class="info">Lo desinstala Windows, como el botón «Desinstalar» de Configuración, en cuanto lo confirmes aquí.</p>'
        : g.store === 'epic' ? '<p class="info">Epic Games no tiene desinstalador aparte: se abre tu biblioteca de Epic Games y allí lo desinstalas (los tres puntos del juego › Desinstalar).</p>'
        : `<p class="info"><span>Se abre</span> <b>${esc(who)}</b> <span>para desinstalarlo: te pide confirmarlo antes de borrar nada.</span></p>`;
      overlay(`<div class="kicker">Desinstalar</div><h2>${esc(g.title)}</h2>${how}` +
        (g.store === 'steam' ? '<p class="info muted">En la ventana de Steam: A acepta, B cancela.</p>' : '') +
        '<p class="info muted">Playnido te dice cómo va y comprueba que se ha quitado.</p>' +
        `<div class="actions pick">${btn('Desinstalar', 'uninst|go', 1, 'trash-2')}${btn('Cancelar', 'close', 0)}</div>`);
      return;
    }
    closeOv();
    unJob = { key: g.key, title: g.title, store: g.store, how: null, stage: 'start' };
    unShow(true); unBadge();
    const r = await api.uninstall(g.key).catch(() => null);
    if (!r || !r.ok) { unUpdate({ key: g.key, title: g.title, store: g.store, stage: 'fail', why: (r && r.why) || 'error' }); return; }
    if (unJob && unJob.key === g.key && unJob.stage === 'start') { unJob.how = r.how; unJob.stage = 'open'; unShow(); }
    return;
  }
  else if (k === 'unStop') { api.uninstStop().catch(() => {}); return; }   // («Dejar de esperar»: Playnido deja de mirarlo)
  else if (k === 'watch') { watchToggle(v); return; }
  else if (k === 'mark') {   // (menú de Options) v = playing | done | hidden | none
    const key = optKey; if (!key) return;
    closeOv();
    const g = gameByKey(key), m = marks(), was = markOf(key), old = m[key] || m[mkAlt(key)], cid = mkCid(key, old), tt = g ? g.title : (old && old.t) || key;
    // (instalado o no -con o sin «own:»-, una sola marca por juego; c: el juego de tu cuenta con el que se juntó, si no es este mismo)
    delete m[key]; delete m[mkAlt(key)];
    if (v !== 'none') m[key] = { s: v, t: tt, ...(cid !== mkCanon(key) ? { c: cid } : {}), ...(old && old.i ? { i: old.i } : {}) };
    const t = $('rail').querySelector(`[data-k="${CSS.escape(key)}"]`), nb = t && (t.nextElementSibling || t.previousElementSibling);
    prefs = await api.prefs({ marks: m, hidden: [] });
    mkPush(key, cid, v === 'none' ? '' : v, tt);
    // (si el juego deja de estar en esta fila, el foco pasa al de al lado)
    const gone = v === 'hidden' || (tab === 'juegos' && prefs.gFilt && prefs.gFilt.startsWith('m:') && 'm:' + v !== prefs.gFilt);
    if (gone) lastKey[tab] = nb ? nb.dataset.k : null;
    render();
    const n = g ? g.title : 'Juego';
    toast(v === 'hidden' ? `${n} quitado (se recupera en Ajustes)` : v === 'playing' ? `${n}: añadido a Jugando` : v === 'done' ? `${n}: añadido a Pasados` : `${n}: quitado de ${MARK_N[was] || 'la lista'}`);
  }
  else if (k === 'unhide') {
    const key = a.slice(7), m = marks(), old = m[key] || m[mkAlt(key)]; delete m[key]; delete m[mkAlt(key)];
    prefs = await api.prefs({ marks: m, hidden: [] });
    mkPush(key, mkCid(key, old), '', old && old.t);
    toast('De vuelta en tu biblioteca'); render(); hero('hidden');
    const b = $('hero').querySelector('.btn') ; b ? b.focus() : backToRail();
  }
  else if (k === 'consTog') {
    const cur = new Set(myGroups());
    cur.has(v) ? cur.delete(v) : cur.add(v);
    prefs = await api.prefs({ myCons2: CON_GROUPS.map(g => g[0]).filter(g => cur.has(g)) });
    sound('toggle');
    const t = $('rail').querySelector('[data-k="cons"] .lab span'); if (t) t.textContent = CON_GROUPS.filter(g => myGroups().includes(g[0])).map(g => g[1]).join(' · ') || 'Ninguna';
    hero('cons'); const b = $('hero').querySelector(`[data-act="consTog|${v}"]`); b && b.focus();
  }
  else if (k === 'btScan') api.bt('busca ' + v);
  else if (k === 'btDo') {
    const id = a.slice(k.length + v.length + 2);
    if (v === 'olvidar' && btForget !== id) { btForget = id; clearTimeout(act.btT); act.btT = setTimeout(() => { btForget = null; }, 5000); bt = { ...bt }; api.bt('lee'); const hb = $('hero'); delete hb.dataset.bt; hb.innerHTML = btHtml(); const el = [...hb.querySelectorAll('.f')].find(e => e.dataset.act === a); el && el.focus(); return; }
    btForget = null;
    api.bt(v === 'emparejar' ? 'empareja ' + id : v === 'conectar' ? `conecta ${id} 1` : v === 'desconectar' ? `conecta ${id} 0` : 'olvida ' + id);
  }
  else if (k === 'btOut') api.bt(v ? 'salida ' + a.slice(6) : 'salida');
  else if (k === 'btPin') { closeOv(); api.bt('pin ' + v); }
  else if (k === 'frProg') friendProgress(a.slice(7));
  // (12-12-2026: Steam, unirse a la partida de un amigo o su chat -con su invitación-; sInv: la invitación que enseña Playnido)
  else if (k === 'frJoin' || k === 'frChat') { const f = (friends || []).find(x => frKey(x) === a.slice(7)); if (f) k === 'frJoin' ? steamJoin(f.id, f.name) : steamChat(f.id, f.name); }
  else if (k === 'sInv') { const d = sInvCur; if (!d) return closeOv(); if (v === 'join') steamJoin(d.id, d.name); else steamChat(/^\d{17}$/.test(String(d.id || '')) ? d.id : '', d.name); }
  else if (k === 'frMute') {
    const key = a.slice(7), m = new Set(prefs.frMute || []);
    m.has(key) ? m.delete(key) : m.add(key);
    prefs = await api.prefs({ frMute: [...m] }); sound('toggle');
    const f = (friends || []).find(x => frKey(x) === key) || (key.startsWith('pn:') && pnFind(key.slice(3)));
    toast(`${f ? f.name : 'Amigo'}: avisos ${m.has(key) ? 'desactivados' : 'activados'}`);
    const selected = key.startsWith('pn:') ? 'pn:f:' + key.slice(3) : key;
    if (tab !== 'amigos' || lastKey.amigos !== selected) return;
    hero(selected); const b = $('hero').querySelector(`[data-act="frMute|${CSS.escape(key)}"]`); b && b.focus();
  }
  else if (k === 'setupCon') {
    const cur = new Set(myGroups()); cur.has(v) ? cur.delete(v) : cur.add(v);
    prefs = await api.prefs({ myCons2: CON_GROUPS.map(g => g[0]).filter(g => cur.has(g)) }); sound('toggle');
    render(); ovStack.pop(); consSetup(); const b = $('panel').querySelector(`[data-act="setupCon|${v}"]`); b && b.focus();
  }
  else if (k === 'setupConOk') {
    prefs = await api.prefs({ consAsked: true, myCons2: myGroups() });
    closeOv(); render();
    if (prefs.capture === undefined) capSetup(); else if (!prefs.accAsked) accSetup(); else toast('Hecho');
  }
  else if (k === 'capSet') {
    const on = v === '1', setup = !!$('panel').querySelector('[data-setup]') && $('ov').classList.contains('show');
    // (sin capturadora pero con Remote Play: se activa el de las consolas que tienes)
    if (v === 'rp') { const g = myGroups(); prefs = await api.prefs({ capture: false, rp: { ps5: g.includes('ps') || !g.includes('xbox'), xbox: g.includes('xbox') } }); loadRp(); }
    else prefs = await api.prefs({ capture: on });
    sound('toggle');
    if (on) await loadCe();
    if (setup) { closeOv(); render(); if (on) capStep2(); else if (!prefs.accAsked) accSetup(); else toast('Hecho'); return; }
    render(); if (tab === 'ajustes') { hero('capture'); const b = $('hero').querySelector(`[data-act="capSet|${v}"]`); b && b.focus(); }
  }
  else if (k === 'capV') {
    const r = await api.ceCapSet(v, w);
    if (r.error) { sound('error'); toast(r.error); return; }
    ceInfo.cap = r.cap; sound('toggle');
    const inOv = $('ov').classList.contains('show') && $('panel').querySelector('[data-setup]');
    if (inOv) { ovStack.pop(); capStep2(); } else { render(); if (tab === 'ajustes') hero('capture'); }
    const b = (inOv ? $('panel') : $('hero')).querySelector(`[data-act="capV|${v}|${w}"]`); b && b.focus();
  }
  else if (k === 'rpOffer') {
    const hide = !prefs.rpHide, inOv = $('ov').classList.contains('show') && !!$('panel').querySelector('[data-setup]');
    prefs = await api.prefs(hide ? { rp: { ps5: false, xbox: false }, rpHide: true } : { rpHide: false }); sound('toggle');
    if (inOv) { ovStack.pop(); capSetup(); } else { render(); if (tab === 'ajustes') hero(lastKey.ajustes); }
    const b = (inOv ? $('panel') : $('hero')).querySelector('[data-act="rpOffer"]'); b && b.focus();
  }
  else if (k === 'capInst') capInstallRun(v === 'setup');
  else if (k === 'capHist') api.avOpen(!!(capInst && capInst.av && capInst.av.def));   // (no «avOpen»: ese es el del avatar)
  else if (k === 'capDone') { closeOv(); if (!prefs.accAsked) accSetup(); }
  else if (k === 'accDone') { accInSetup = false; prefs = await api.prefs({ accAsked: true }); closeOv(); render(); toast('Todo listo. ¡A jugar!'); if (rebootLater) rebootHint(); }
  else if (k === 'capFind') {
    toast('Buscando el programa de captura…'); await loadCe();
    toast(ceInfo && ceInfo.path ? 'Capturadora lista' : 'Falta instalar Playnido Capture');
    if ($('panel').querySelector('[data-setup]') && $('ov').classList.contains('show')) { closeOv(); render(); capStep2(); return; }
    render(); if (tab === 'ajustes') { hero('capture'); const b = $('hero').querySelector('.btn'); b && b.focus(); }
  }
  else if (k === 'capCfg') { closeOv(); tab = 'ajustes'; render(); const t = $('rail').querySelector('[data-k="capture"]'); if (t) { t.focus(); hero('capture'); const b = $('hero').querySelector('[data-act^="ceCycle"]') || $('hero').querySelector('.btn'); b && b.focus(); } }
  else if (k === 'prefSet') {
    prefs = await api.prefs({ [v]: w === '1' }); sound('toggle');
    render();
  }
  else if (k === 'giftBuy') {
    // giftBuy|<consola>|<importe>: la ficha de esa tarjeta (con el código de afiliado, si está activado); si ya no se sabe, su búsqueda
    const s = ((igG[giftKey(v)] || {}).v || {})[w], o = s && s.o;
    if (GIFT[v]) { closeOv(); toast(`Abriendo ${shopName('ig')}…`); await api.openStore(o && o.url ? { storeID: 'ig', title: '', url: o.url, src: 'ig', gift: v } : { storeID: 'ig', gift: v }); }
  }
  else if (k === 'giftK4g') {
    // giftK4g|<consola>|<importe>: su ficha en Key4Games (el enlace de afiliado lo pone main.js openStore, como con sus juegos; o no, si están desactivados)
    const g = k4gOf(v).find(x => x.a === +w);
    if (g) {
      closeOv(); toast(`Abriendo ${shopName('key4games')}…`);
      const own = /^https:\/\/([a-z0-9-]+\.)*key4games\.com\//i.test(g.u);
      const r = await api.openStore({ storeID: 'key4games', title: '', src: 'feed', url: own ? null : g.u, url0: own ? g.u : null });
      if (r && r.down) shopDown(shopName('key4games'), { storeID: 'key4games', title: '', src: 'feed', url: own ? null : g.u, url0: own ? g.u : null });
    }
  }
  else if (k === 'gift') {
    // gift|<consola>: las tarjetas de saldo de esa consola en Instant Gaming (con el código de afiliado, si está activado)
    if (GIFT[v]) { closeOv(); toast(`Abriendo ${shopName('ig')}…`); await api.openStore({ storeID: 'ig', gift: v }); }
  }
  else if (k === 'updCheck') {
    upd.checking = true; upd.err = null; updRefresh();
    const r = await api.updCheck().catch(() => ({ error: 'sin conexión' })); upd.checking = false;
    if (r && r.error) upd.err = r.error; else upd.info = r;
    if (tab === 'ajustes') render();   // (si mientras buscaba te has ido a otra cosa, no te mueve de ahí)
    if (upd.info && !upd.info.available) toast('Tienes la última versión');
  }
  else if (k === 'updGo') {
    upd.err = null; upd.prog = { stage: 'download', pct: 0 }; updRefresh();
    const r = await api.updInstall();
    if (r && r.error) { upd.prog = null; upd.err = r.error; sound('error'); toast(`No se ha podido actualizar: ${r.error}`); }
    updRefresh(); const o = $('updOvTxt'); if (o) o.textContent = updTxt();
  }
  else if (k === 'updLater') { if (upd.info) api.updLater(upd.info.id || upd.info.latest); closeOv(); }
  else if (k === 'regionSet' || k === 'setupRegion') {
    // (otra región: los precios y claves ya buscados eran de la de antes; se vuelven a pedir)
    if (v !== regionInfo.cur) {
      const r = await api.setRegion(v); regionInfo.cur = (r && r.cur) || v; regionInfo.currency = (r && r.currency) || regionInfo.currency;
      // (las noticias, otra vez de internet y de los periódicos de la nueva región; lo que estuviera llegando de la de antes no se pone)
      newsReset();
      for (const o of [consP, details, shopKnown, keyP, tOff, igPC, igPP, shop, shopErr, shopOld, shopEnd]) for (const id in o) delete o[id];
      shopNew();
    }
    sound('toggle');
    if (k === 'setupRegion') { prefs = await api.prefs({ regionAsked: true }); closeOv(); render(); firstSetup(); return; }
    toast(regionName(regionInfo.cur)); render();
  }
  else if (k === 'langSet') {
    if (v === i18n.lang()) return;
    // (el usuario: "pregunta si quiero volver a descargar los tráilers en inglés") los tráilers que ya están bajados se quedan; se pregunta
    // si los siguientes (y los que se vean otra vez) se bajan en el idioma nuevo
    const nm = (LANGS.find(z => z[0] === v) || [])[1] || v;
    overlay(`<div class="kicker" data-noi18n>${I('languages')} ${esc(nm)}</div><h2>¿Tráilers en ${esc(nm)}?</h2><p>Los tráilers se bajan otra vez en el idioma nuevo (doblados o subtitulados, si los hay) al ir viéndolos. Si no, se quedan en el idioma de ahora.</p>
      <div class="actions wrap pick">${btn('Sí, en ' + esc(nm), 'langSet2|' + v + '|1', 1, 'download')}${btn('No, dejarlos como están', 'langSet2|' + v + '|0', 0, 'x')}</div>`);
    return;
  }
  else if (k === 'langSet2') {
    closeOv();
    await setLang(v, w === '1'); sound('toggle');
    if (tab === 'ajustes') { hero('lang'); const b = $('hero').querySelector(`[data-act="langSet|${v}"]`); b && b.focus(); }
    toast(langName(v));
  }
  // Ajustes › Pantalla
  else if (k === 'dispPick') { dispSel = +v; hero('display'); const b = $('hero').querySelector(`[data-act="dispPick|${v}"]`); b && b.focus(); }
  // (Ajustes › Almacenamiento: A en un disco baja a sus juegos; A en un juego lo abre en Juegos, con el filtro en Todos si no salía)
  else if (k === 'stoPick') { stoSel = v; const b = $('hero').querySelector('.stoGame'); if (b) { b.focus({ preventScroll: true }); heroReveal(b); } else bump(document.activeElement, 'd'); }
  else if (k === 'stoGame') {
    const key = a.slice(8); gSearch = ''; dQuery = ''; if ($('dq')) $('dq').value = '';
    if (!byFilt(gameItems() || [], gFiltNow()).some(x => x.key === key)) { try { localStorage.setItem('gFilt', 'all'); } catch {} prefs = await api.prefs({ gFilt: 'all' }); }
    tab = 'juegos'; lastKey.juegos = key; dSel = key; sound('tab'); render();
  }
  else if (k === 'dispRes' || k === 'dispHz' || k === 'dispHdr') {
    const d = dispCur(); if (!d) return;
    let r;
    if (k === 'dispHdr') r = await api.displayHdr(d.dev, v === '1');
    else {
      const w0 = k === 'dispRes' ? +v : d.cur[0], h0 = k === 'dispRes' ? +w : d.cur[1];
      const hzs = d.modes.filter(m => m[0] === w0 && m[1] === h0).map(m => m[2]);
      const hz = k === 'dispHz' ? +v : hzs.includes(d.cur[2]) ? d.cur[2] : Math.max(...hzs);
      if (w0 === d.cur[0] && h0 === d.cur[1] && hz === d.cur[2]) return;
      r = await api.displaySet(d.dev, w0, h0, hz);
      if (r && r.ok) overlay(`<div class="kicker">${I('monitor')} Pantalla</div><h2>¿Se ve bien?</h2><p>Si no eliges nada (o la pantalla se ha quedado en negro), en 15 segundos vuelve a lo de antes.</p>
        <div class="actions wrap pick">${btn('Sí, mantener', 'dispKeep|1', 1, 'check')}${btn('Volver a lo de antes', 'dispKeep|0', 0, 'rotate-ccw')}</div>`);
    }
    if (r && r.error) { sound('error'); toast(r.error); } else sound('toggle');
    dispLoad(true);
  }
  else if (k === 'dispKeep') { closeOv(); await api.displayKeep(v === '1'); dispLoad(true); }
  else if (k === 'rtxSet') { const r = await api.ceRtx(v === '1'); if (r) rtxInfo = r; if (r && r.error) { sound('error'); toast(r.error); } else sound('toggle'); if (tab === 'ajustes' && lastKey.ajustes === 'capture') { hero('capture'); const b = $('hero').querySelector(`[data-act="rtxSet|${v}"]`); b && b.focus(); } }
  else if (k === 'newsReload') newsReload(v);
  else if (k === 'newsView') newsSwitch(v);
  else if (k === 'newsMore') newsMore(v);
  else if (k === 'newsSave') newsSave(v);
  else if (k === 'newsTopics') newsTopics();
  else if (k === 'newsJump') newsJump(v);
  else if (k === 'newsOpen') {
    const n=newsCards.get(v);
    if (n) { sound('launch'); api.openNews(n.link); }
  }
  else if (k === 'frRetry') { loadFriends(true); toast('Actualizando amigos…'); }
  else if (k === 'frSrc' || k === 'frTab') { frSrc = k === 'frTab' ? 'plat' : 'pn'; if (k === 'frTab') frPlat = v; sound('tab'); render(); const b = $('sub').querySelector(`[data-act="${k}|${v}"]`); b && b.focus(); }
  else if (/^pn[A-Z]/.test(k)) pnAct(k, v, w);
  else if (k === 'meOpen') meOpen();
  else if (k === 'meWeb') meWeb();
  else if (k === 'meAcc' || k === 'meField' || k === 'meGo' || k === 'meFormX' || k === 'meLogout' || k === 'meLogout2' || k === 'meNews' || k === 'meEmail' || k === 'meEmLater' || k === 'meNewsT' || k === 'meWebLib' || k === 'meMarks' || k === 'mePlats' || k === 'mePlatOn' || k === 'mePlatOff' || k === 'mePlatOff2' || k === 'meBack') meAct(k, v);
  else if (/^goo[A-Z]/.test(k)) gooAct(k, v);
  else if (/^stm[A-Z]/.test(k)) stmAct(k, v);
  else if (k === 'meCancel') { clearInterval(meWait); closeOv(); }
  else if (k === 'meFriends') { closeOv(); frSrc = 'pn'; tab = 'amigos'; render(); }
  else if (/^av[A-Z]/.test(k)) avAct(k, v, w);
  else if (/^fb[A-Z]/.test(k)) fbAct(k, v);
  else if (k === 'frPlat') { frPlat = v; render(); const b = $('rail').querySelector(`[data-k="frp:${v}"]`); b && b.focus(); }
  else if (k === 'appsView') { appsView = v === 'sc' ? 'sc' : 'main'; render(); const f = $('rail').querySelector('.tile'); f && f.focus(); }
  // (accesos directos: la dirección con el teclado en pantalla)
  else if (k === 'scNew') keyboard('Añadir acceso directo', 'Escribe la dirección de la web (twitch.tv, por ejemplo).', q => {
    q = String(q || '').trim(); if (!q) return;
    const url = /^https?:\/\//i.test(q) ? q : 'https://' + q;
    let n = q; try { n = new URL(url).hostname.replace(/^www\./, ''); } catch { sound('error'); toast('Esa dirección no vale'); return; }
    // (10-12-2026, el usuario: «si no estoy metido en YouTube quita que aparezca si quiero mejorar la imagen») sin preguntar por el modo
    // mejorado (la imagen mejorada es solo de YouTube): se guarda normal
    scPending = { url, n }; act('scSave|0');
  });
  else if (k === 'scSave') {
    closeOv(); const s = scPending; scPending = null; if (!s) return;
    const r = await api.scAdd({ url: s.url, n: s.n, vfg: false });
    if (r && r.error) { sound('error'); toast(r.error); return; }
    sound('toggle'); toast(`Acceso directo añadido: ${s.n}`);
    appsList = await api.apps(); appsView = 'sc'; render();
    // (una web sin protección de vídeo, con Playnido Capture instalado: ¿con la imagen mejorada?)
    const a = r && r.id && appsList.find(x => x.id === r.id);
    if (a && a.vfgOk && ceInfo && ceInfo.path) overlay(`<div class="kicker">${I('monitor-play')} ${esc(s.n)}</div><h2>¿Mejorar la imagen de esta web?</h2><p>${VFG_TXT} Lo puedes cambiar en su ficha.</p>
      <div class="actions pick">${btn('Abrirla normal', 'close', 1, 'play')}${btn('Mejorar imagen', `appVfg|${a.id}|1`, 0, 'monitor-play')}</div>`);
  }
  else if (k === 'appVfg') {
    closeOv();
    const r = await api.appVfg(v, w === '1');
    if (r && r.error) { sound('error'); toast(r.error); return; }
    sound('toggle'); toast(w === '1' ? 'Imagen mejorada activada: se pone al abrirla' : 'Imagen mejorada desactivada');
    appsList = await api.apps(); if (tab === 'apps') { lastKey.apps = 'app:' + v; render(); hero('app:' + v); const b = $('hero').querySelector(`[data-act="appVfg|${v}|${w}"]`); if (b) { b.focus({ preventScroll: true }); heroReveal(b); } }
  }
  // (el usuario: «añadir juegos y aplicaciones no oficiales») un programa de este PC, como juego de la biblioteca o como app
  else if (k === 'addPick') overlay(`<h2>Añadir un juego</h2><p class="info muted">Un programa de este PC (.exe o acceso directo) que no sea de ninguna tienda.</p>
    <div class="addPick">
      <button class="modeCard f" data-act="addGame">${I('gamepad-2')}<b>Juego normal</b><span>Cuenta horas y sale en tu progreso y a tus amigos, como los demás.</span></button>
      <button class="modeCard f" data-act="addGameNC">${I('eye-off')}<b>Sin que cuente</b><span>Lo abres desde Playnido, pero no suma horas ni sale en tu perfil ni a tus amigos.</span></button>
    </div><div class="actions">${btn('Cancelar', 'close', 0, 'x')}</div>`);
  else if (k === 'addGameNC' && !prefs.ncWarnOff && !v) { closeOv(); overlay(`<div class="kicker">${I('eye-off')} Sin que cuente</div><h2>Los juegos añadidos no cuentan</h2>
    <ul class="ncList"><li>No suma horas en Progreso ni en ningún contador.</li><li>No sale en tu perfil ni a tus amigos de Playnido como que estás jugando.</li><li>No aparece en tus últimos juegos.</li></ul>
    <p class="info muted">Se abre desde Playnido como cualquier otro. Solo valen las horas de las tiendas y las consolas.</p>
    <div class="actions">${btn('Entendido', 'addGameNC|ok', 1, 'check')}${btn('No volver a mostrar', 'addGameNC|off', 0, 'eye-off')}${btn('Cancelar', 'close', 0, 'x')}</div>`); }
  else if (k === 'addGame' || k === 'scProg' || k === 'addGameNC') {
    if (k === 'addGameNC' && v === 'off') prefs = await api.prefs({ ncWarnOff: true });
    if ($('ov').classList.contains('show')) closeOv();
    progPicker(k);
  }
  else if (k === 'progPick') { const P = progPick, p = P && P.list && P.list[+v]; if (!p) return; closeOv(); progPick = null; progAdd(P.k, p); }
  else if (k === 'progFind') { const P = progPick; if (!P) return; keyboard('Buscar un programa', 'Escribe parte de su nombre.', q => { P.q = String(q || ''); progReopen(); }, P.q, { back: progReopen }); }
  else if (k === 'progAll') { if (progPick) { progPick.q = ''; progShow(); } }
  else if (k === 'progPickPC') {
    const P = progPick; if (!P) return; closeOv(); progPick = null;
    const p = await api.pickProgram(); if (!p || p.canceled) return;
    if (p.error) { sound('error'); toast(p.error); return; }
    progAdd(P.k, p);
  }
  else if (k === 'customDel') { await api.customGameDel(v); sound('toggle'); toast('Quitado de Playnido'); games = await api.scan(); render(); }
  else if (k === 'scDel') { await api.scDel(v); appsList = await api.apps(); sound('toggle'); toast('Acceso directo quitado'); render(); }
  else if (k === 'openApp') {
    const a = (appsList || []).find(x => x.id === v);
    if (!a) return toast('Esta app ya no está disponible');
    const pending = appPending = {v};
    const origin=document.activeElement;
    if(!fxOff()&&origin?.matches('.btn,.appTile'))origin.animate([{scale:'1'},{scale:'.965'},{scale:'1'}],{duration:175,easing:'ease-out'});
    pending.timeout=setTimeout(()=>appFinish(pending),12000);
    // (el usuario: «al abrir Discord o así, que pregunte en qué monitor») con más de una pantalla, se elige dónde (Playnido se queda en la suya)
    const wh = w == null ? await api.appWhere(v).catch(() => null) : null;
    if (pending!==appPending) return;
    if (wh && wh.ask) {
      appFinish(pending);
      overlay(`<div class="kicker">${I('monitor')} ${esc(a ? a.n : 'App')}</div><h2>¿En qué pantalla?</h2><p>Playnido se queda en la suya. Luego se puede pasar de una a otra desde el menú rápido (Ventanas).</p>
        <div class="actions wrap pick">${wh.displays.map(d => btn(`Pantalla ${d.i + 1} · ${d.w}×${d.h}${d.here ? ' (la de Playnido)' : ''}`, 'openApp|' + v + '|' + d.i, !d.here, 'monitor')).join('')}${btn('Cancelar', 'close', 0, 'x')}</div>`);
      return;
    }
    if (w != null) closeOv();
    pending.entered=true;
    appTransition(a);
    const r = await api.openApp(v, w == null ? null : +w).catch(()=>({error:'No se pudo abrir '+a.n}));
    if (r?.error) { appFinish(pending); sound('error'); toast(r.error); }
    else if (pending===appPending&&!pending.covered) {
      clearTimeout(pending.timeout);
      pending.timeout=setTimeout(()=>appFinish(pending), r?.waitForFocus ? 8000 : r?.inside || fxOff() ? 100 : 350);
    }
  }
  // (12-12-2026) Cuentas › EA, Ubisoft, Microsoft Store: la web de su cuenta, dentro de Playnido (con el mando, como las tiendas), y sus juegos
  // instalados (Juegos con el filtro de esa tienda)
  else if (k === 'accWeb') { const p = PLATS.find(z => z.id === v); if (p && p.web) { toast(`Abriendo ${p.n}…`); await api.openSite(p.web); } }
  else if (k === 'accGames') {
    const f = 'st:' + v; gSearch=''; dQuery=''; $('dq').value='';
    try { localStorage.setItem('gFilt', f); } catch {}
    prefs = await api.prefs({ gFilt: f }); lastKey.juegos = null; tab = 'juegos'; sound('tab'); render(); loadCe();
  }
  else if (k === 'refreshMS') await refreshMS();
  else if (k === 'msLibrary') {
    msReturn = 'library';
    try { await api.msLibrary(); } catch { msReturn = ''; toast('No se pudo abrir Microsoft Store.'); }
  }
  else if (k === 'redeemFor' && microsoftKey(v)) {
    msReturn = 'redeem';
    try { await api.redeemKey(v); } catch { msReturn = ''; toast('No se pudo abrir Microsoft.'); }
  }
  else if (k === 'redeemFor') { const x = REDEEM.find(z => z[0] === v); if (x) keyboard('Canjear en ' + x[1], 'Escribe la clave tal cual (con o sin guiones).', async q => { q = q.trim().toUpperCase(); if (!q) return; toast(`Abriendo la página para canjear de ${x[1]}… (la clave también está copiada)`); await api.redeemKey(v, q); }); }

  else if (k === 'frNotif') { prefs = await api.prefs({ frNotif: prefs.frNotif === false }); sound('toggle'); render(); }
  else if (k === 'focusHero') {
    // Juegos: al pulsar A en un juego se abre su ficha (el tráiler casi a pantalla completa y el botón de jugar)
    const det = tab === 'juegos' && document.activeElement && document.activeElement.closest('#rail');
    if (det) {
      document.body.classList.add('gdetail');
      moveIn($('hero'),0,18,240);
    }
    const b = $('hero').querySelector('.btn.f');
    if (b) b.focus(); else document.body.classList.remove('gdetail');
  }
  else if (k === 'play') {
    // Si también lo tienes en consola, se pregunta dónde jugar
    const g = lib().find(z => z.key === v); if (!g) return;
    const con = consoleOf(g);   // (sin capturadora ni Remote Play para esa consola, directo al PC)
    if (running.has(v)) act('goGame|' + v);   // (ya abierto: «Volver al juego», abajo)
    else if (con && srcsFor(con.cp).length) askWhere(g, con); else act('launch|' + v);
  }
  // (12-12-2026, el usuario: «Al cerrar Discord o cualquier app no reabras el juego xd, simplemente cambia el foco a la pantalla del juego
  // otra vez») un juego que ya está abierto: su botón es «Volver al juego» y pone delante su ventana (main.js, gameBack), sin abrirlo otra
  // vez. Si ya no tiene ventana, se pregunta: esperar, cerrarlo o abrirlo otra vez (solo así se vuelve a abrir)
  else if (k === 'goGame') {
    closeOv();
    if (await api.gameFront(v).catch(() => false)) { sound('start'); return; }
    sound('error');
    overlay(`<div class="kicker">${I('triangle-alert')} ${esc(gameName(v))}</div><h2>No encuentro su ventana</h2><p>El juego sigue en marcha, pero no tiene ninguna ventana a la que volver (se ha quedado colgado o aún está cargando).</p>
      <div class="actions wrap pick">${btn('Seguir esperando', 'close', 1, 'clock')}${btn('Cerrarlo', 'closeG|' + v, 0, 'x')}${btn('Abrirlo otra vez', 'launch|' + v + '|otra', 0, 'play')}</div>`);
  }
  else if (k === 'launch') {
    closeOv();
    const g = games.find(z => z.key === v); if (!g) return;
    if (running.has(v) && w !== 'otra') { act('goGame|' + v); return; }
    // Ya hay otro juego (o la consola) abierto: se avisa de que se cerrará; si dices que sí, se cierra y se abre este
    // (el usuario: "mientras se está abriendo un juego bloquea que se pueda volver a dar a abrir hasta que se abra")
    if (starting && Date.now() < starting.until) { sound('error'); toast(`Ya se está abriendo ${gameName(starting.key) || 'un juego'}: espera a que se abra`); return; }
    if (w !== 'ya' && askSwap(g.title, 'launch|' + v + '|ya', v)) return;
    sound('launch'); launchScreen(g); starting = { key: v, until: Date.now() + 90000 };
    const lr = await api.launch(v);
    if (lr === 'front') { starting = null; launchDone(); }   // (ya estaba abierto: se ha vuelto a él -main.js-)
    else if (!lr) { starting = null; launchDone(); sound('error'); toast('No se ha podido abrir'); }
  }
  else if (k === 'conAsk') {
    if (v.startsWith('cg:')) { const e = activeConsoleGame(v); if (e) askConsole(e.title, e.cp, e.img); }
    else if (v.startsWith('pc:')) { const g = lib().find(z => z.key === v.slice(3)), con = g && consoleOf(g); if (g) askConsole(g.title, con && con.cp, g.hero || g.tile); }
  }
  else if (k === 'install') { const g = (lib() || []).find(z => z.key === v); if (!g) return; if (g.store !== 'steam') toast(`Abriendo ${STORE[g.store]} para instalar ${g.title}…`); await api.install({ store: g.store, id: g.id, ns: g.ns, cat: g.cat, url: g.url }); }
  else if (k === 'hours') openGameProgress(v);
  else if (k === 'ach') showAch(v);
  else if (k === 'gSearch') keyboard('Buscar en tus juegos', 'Escribe el nombre (o parte). Déjalo vacío para verlos todos.', q => {
    gSearch = String(q || '').trim(); lastKey.juegos = null; sound('tab'); render.view = null; render();
  }, gSearch);
  else if (k === 'gSearchOff') { gSearch = ''; lastKey.juegos = null; render(); }
  else if (k === 'search') keyboard('Buscar juego', 'Escribe el nombre del juego.', async q => {
    q = q.trim(); if (!q) return;
    runSearch(q);
  }, searchTerm);
  else if (k === 'reloadSec') { delete shopErr[sec]; delete shop[sec]; render(); }
  else if (k === 'buy') {
    closeOv();
    const x = shopItem(w) || (heroIt && heroIt.id === w && heroIt.x) || {}, d = details[w] || rowD(x);
    if (v === 'own') { toast(`Abriendo ${shopName(x.store)}…`); await api.openStore({ storeID: x.store, title: x.title, url: x.url }); return; }
    toast(`Abriendo ${shopName(v)}…`);
    // (Instant Gaming: su ficha, si su servicio la ha dado con su precio; si no, su búsqueda de ese juego, en la web de tu región: storeUrl en
    // main.js. Las dos con el afiliado de Playnido, si está activado)
    if (v === 'ig') { const g = igPcOf(w, d).o; await api.openStore({ storeID: 'ig', title: d.title || x.title || '', url: g ? g.url : null, src: g ? g.src : null }); return; }
    // (12-12-2026) la misma oferta que se ve (gameOffers), con su enlace, venga de la ficha, de su fila o de lo guardado
    const o = gameOffers(w, x, d).find(z => z.id === v && z.eur != null) || ((heroIt && heroIt.id === w && heroIt.ord) || []).find(z => z.id === v);
    // (src: de dónde viene la oferta -las de IsThereAnyDeal se abren con su enlace tal cual-; url0: la de Fanatical sin código de afiliado)
    if (v === 'key4games' && !(o && o.url)) { toast('Ahora no tiene clave de este juego'); return; }   // (14-12-2026: nunca su búsqueda: ver gameOffers)
    const oa = { storeID: v, title: d.title || x.title, steamAppID: w, url: o && o.url ? o.url : null, src: (o && o.src) || null, url0: (o && o.url0) || null };
    const r = await api.openStore(oa);
    if (r && r.down) shopDown(shopName(v), oa);
  }
  // (12-12-2026) Instant Gaming en una plataforma (los botones de su tarjeta -igCard-; v: pc | ps | xbox | nintendo, w: el juego): su
  // búsqueda de ese juego solo en esa plataforma (storeUrl en main.js → igUrl). En PC, su ficha si su servicio la ha dado con el precio (ese
  // precio es el de PC). Con el afiliado de Playnido, si está activado, como cualquier enlace suyo
  else if (k === 'igBuy') {
    closeOv();
    const x = shopItem(w) || (heroIt && heroIt.id === w && heroIt.x) || {}, d = details[w] || rowD(x);
    toast(`Abriendo ${shopName('ig')}…`);
    // (12-12-2026: en una consola, su ficha de esa consola si su servicio la ha dado con el precio -igPP-)
    const g = v === 'pc' ? igPcOf(w, d).o : (((igPP[w] || {})[v] || {}).o || null);
    const oa = { storeID: 'ig', title: d.title || x.title || '', url: g && g.url ? g.url : null, src: g ? g.src : null, plat: v };
    const r = await api.openStore(oa);
    if (r && r.down) shopDown(shopName('ig'), oa);
  }
  else if (k === 'sSort') browseSheet('sort');
  else if (k === 'sortStore' && SHOP_SORTS.some(([id])=>id===v)) {
    closeOv();
    prefs = await api.prefs({sSort:v});
    mcSnapReset(); priceRank.clear(); cholloHold=null;
    if (tab==='tienda') {
      sound('toggle'); render.view=null; railLast.sec=null;
      lastKey.tienda=null;
      render();
      if(sec==='buscar') $('rail').querySelector('[data-k^="s:"]')?.focus({preventScroll:true});
    }
  }
  else if (k === 'shopForce') { closeOv(); const a = shopForceA; shopForceA = null; if (a) { toast(`Abriendo ${shopName(a.storeID)}…`); await api.openStore({ ...a, force: true }); } }
  else if (k === 'cePlay') {
    // v = cap | ps5 | xbox (sin nada: la primera que tengas)
    const m = SRC[v] ? v : srcList()[0];
    if (!swapOk && !ceLive(m) && askSwap(conPick && conPick.title ? conPick.title : 'la consola', a, null, true)) return;
    swapOk = false;
    if (!m) { sound('error'); toast('Activa la capturadora o Remote Play en Ajustes'); return; }
    if (m === 'ps5' && !ceLive('ps5')) { if (!rpInfo) rpInfo = await api.rpInfo(); if (rpInfo && rpInfo.ps5 && !rpInfo.ps5.paired) { closeOv(); rpPairStart(); return; } }
    // (el usuario: «en Xbox ni siquiera tengo la consola ni he vinculado ninguna, y al clicar en el remote de Xbox pasa lo mismo») la
    // Xbox no se vincula desde Playnido (lo hace xbox.com/play con tu cuenta): la primera vez se dice qué hace falta antes de abrirla
    if (m === 'xbox' && !ceLive('xbox') && !prefs.xboxRpOk) {
      if (w !== 'ya') {
        overlay(`<div class="kicker">${B('xbox')} Remote Play</div><h2>¿Tienes tu Xbox preparada?</h2>
          <p>Se juega a través de xbox.com/play: hace falta una Xbox Series o One con las características remotas activadas (Configuración → Dispositivos y conexiones → Características remotas), encendida o en suspensión, y tu cuenta de Microsoft. Sin Xbox, esto no sirve.</p>
          <div class="actions pick">${btn('Sí, abrirla', 'cePlay|xbox|ya', 1, 'play')}${btn('No tengo Xbox: quitarla', 'rpTog|xbox', 0, 'x')}${btn('Cancelar', 'close', 0)}</div>`);
        return;
      }
      prefs = await api.prefs({ xboxRpOk: true });
    }
    // La PS5, antes de abrir: ¿está en la red? (si no, la consola se quedaba cargando sin decir nada). w = 'ya': abrir igualmente
    if (m === 'ps5' && !ceLive('ps5') && w !== 'ya') {
      closeOv(); toast('Buscando tu PS5…');
      const found = await api.rpFind(), p = rpInfo && rpInfo.ps5, known = p && p.host;
      const net = found.find(f => f.host === known) || (found.length === 1 ? found[0] : null);
      if (!net) {
        sound('error');
        overlay(`<div class="kicker">${B('playstation')} Remote Play</div><h2>No encuentro tu PS5</h2>
          <p>Tiene que estar <b>encendida</b> y en la misma red que el PC. Si está apagada o en reposo, enciéndela (con el botón PS de su mando o el de la consola) y vuelve a probar.</p>
          <p class="muted">Para que aparezca también en reposo: en la PS5, <b>Ajustes → Sistema → Ahorro de energía → Funciones disponibles en el modo de reposo</b> y activa <b>Permanecer conectado a Internet</b>.</p>
          <div class="actions pick">${btn('Buscar otra vez', 'cePlay|ps5', 1, 'refresh-cw')}${btn('Abrir igualmente', 'cePlay|ps5|ya', 0, 'play')}${btn('Cancelar', 'close', 0)}</div>`);
        return;
      }
      if (known && net.host !== known) { await api.rpSetHost(net.host); p.host = net.host; }   // (le ha cambiado la IP: la de ahora)
      if (!net.on) toast('Tu PS5 está en reposo: enciéndela y entra sola');
    }
    // La capturadora, antes de abrir: ¿la tiene otro programa? Una capturadora es de un programa a la vez: con OBS, RECentral… abiertos
    // con ella, la consola se quedaba cargando ~2 min y medio antes de decirlo. w = 'ya': abrir igualmente
    if (m === 'cap' && !ceLive('cap') && w !== 'ya' && !capHoldOk) {
      const hold = await api.capHolders().catch(() => []);
      if (hold && hold.length) {
        sound('error');
        const names = [...new Set(hold.map(h => h.name))], one = names.length === 1;
        overlay(`<div class="kicker">${I('tv')} Capturadora</div><h2>${esc(names.join(', '))} ${one ? 'puede estar usando' : 'pueden estar usando'} la capturadora</h2>
          <p>Una capturadora solo la puede usar un programa a la vez: con ${one ? 'ese programa abierto' : 'esos programas abiertos'}, la consola se puede quedar sin imagen.</p>
          <div class="actions pick">${btn(one ? 'Cerrarlo y jugar' : 'Cerrarlos y jugar', 'capHoldClose', 1, 'x')}${btn('Jugar sin cerrar', 'capHoldKeep', 0, 'play')}${btn('Cancelar', 'close', 0)}</div>
          <p class="muted">Si lo usas para emitir la ventana de Playnido (no la capturadora), elige «Jugar sin cerrar»: no se vuelve a preguntar hasta que cierres Playnido.</p>`);
        return;
      }
    }
    closeOv(); trKill();
    const pick = conPick; conPick = null;
    // (con un juego de consola también «Abriendo la consola…»: lo que se abre es la consola, el juego se elige en ella)
    const title = ceLive(m) ? 'Volviendo a la consola…' : 'Abriendo la consola…';
    const r = await api.ceLaunch(m, title, SRC[m].kicker);
    if (r && r.closing) { loadCe(); return; }   // (la consola se estaba cerrando: se queda cerrada; main.js)
    if (r && r.error) {
      sound('error');
      overlay(`<div class="kicker">${I(SRC[m].icon)} ${esc(SRC[m].kicker)}</div><h2>No se ha podido abrir</h2><p>${esc(r.error)}</p>
        <div class="actions pick">${btn('Probar otra vez', 'cePlay|' + m, 1, 'refresh-cw')}${btn('Cerrar', 'close', 0)}</div>`);
      return;
    }
    if (r && r.busy) {
      sound('error');
      // (con 'web' -la imagen mejorada de una app de navegador o de YouTube- no hay fuente en SRC ni «Volver a»: antes, error y nada en pantalla)
      const bs = SRC[r.busy], bn = bs ? bs.n : 'la imagen mejorada de una app';
      overlay(`<div class="kicker">${I('gamepad-2')} Consola</div><h2>La consola ya está abierta</h2><p>Está abierta con <b>${esc(bn)}</b>. ¿La cierro y la abro con <b>${esc(SRC[m].n)}</b>?</p>
        <div class="actions pick">${btn('Cerrar y abrir', 'ceSwap|' + m, 1, 'refresh-cw')}${bs ? btn(`Volver a ${bs.n}`, 'cePlay|' + r.busy, 0, 'play') : ''}${btn('Cancelar', 'close', 0)}</div>`);
      return;
    }
    if (r) { if (ceInfo) { ceInfo.running = true; ceInfo.mode = m; } sound('launch'); conLaunchScreen(SRC[m].kicker, title, pick && pick.img, m); }
    else { sound('error'); toast('La consola no está disponible en este PC'); }
  }
  else if (k === 'capHoldKeep') { capHoldOk = true; swapOk = true; act('cePlay|cap|ya'); }
  else if (k === 'capHoldClose') {
    closeOv(); toast('Cerrando…');
    const r = await api.capHoldersClose().catch(() => null);
    if (r && r.left && r.left.length) {
      sound('error');
      overlay(`<div class="kicker">${I('tv')} Capturadora</div><h2>No se ha cerrado ${esc(r.left.join(', '))}</h2>
        <p>Puede que esté emitiendo o grabando, o que pregunte algo antes de cerrarse. Ciérralo tú y vuelve a probar.</p>
        <div class="actions pick">${btn('Probar otra vez', 'cePlay|cap', 1, 'refresh-cw')}${btn('Jugar sin cerrar', 'capHoldKeep', 0, 'play')}${btn('Cancelar', 'close', 0)}</div>`);
      return;
    }
    swapOk = true; act('cePlay|cap|ya');
  }
  else if (k === 'ceSwap') { closeOv(); toast('Cerrando la consola…'); await api.closeCe(); await loadCe(); act('cePlay|' + v); }
  else if (k === 'rpCfg') { closeOv(); tab = 'ajustes'; lastKey.ajustes = 'remote'; sound('tab'); render(); loadRp(); const b = $('hero').querySelector('.btn'); b && b.focus(); }
  else if (k === 'rpHideAll' || k === 'rpShowAll') {
    const hide = k === 'rpHideAll';
    prefs = await api.prefs(hide ? { rp: { ps5: false, xbox: false }, rpHide: true } : { rpHide: false }); sound('toggle'); render();
    if (tab === 'ajustes') { hero('remote'); const b = $('hero').querySelector(`[data-act="${hide ? 'rpShowAll' : 'rpHideAll'}"]`); b && b.focus(); }
    toast(hide ? 'Remote Play quitado de Consola' : 'Remote Play vuelve a salir en Consola');
  }
  else if (k === 'rpBitrate') {
    const ps=rpInfo?.ps5;
    if (!ps || ps.rateBusy) return;
    ps.rateBusy=true;
    const rate=await api.rpBitrate(+v).catch(()=>null);
    ps.rateBusy=false;
    if (!rate) { sound('error'); return toast('No se pudo guardar la calidad de vídeo'); }
    if (rpInfo?.ps5) rpInfo.ps5.bitrate=rate;
    if (tab==='ajustes' && lastKey.ajustes==='remote') {
      hero('remote');
      $('hero').querySelector('[data-act="rpBitrate|'+rate+'"]')?.focus();
      sound('toggle');
    }
  }
  else if (k === 'rpTog') {
    if ($('ov').classList.contains('show')) closeOv();   // (también desde el aviso de la Xbox: «No tengo Xbox: quitarla»)
    const rp = Object.assign({}, prefs.rp || {}); rp[v] = !rp[v];
    prefs = await api.prefs({ rp }); sound('toggle'); render();
    if (tab === 'ajustes') { hero('remote'); const b = $('hero').querySelector(`[data-act="rpTog|${v}"]`); b && b.focus(); }
    if (v === 'ps5' && rp.ps5 && rpInfo && rpInfo.ps5 && rpInfo.ps5.available && !rpInfo.ps5.paired) rpPairStart();
    else toast(rp[v] ? `${v === 'ps5' ? 'PS5' : 'Xbox'} añadida a Consola` : `${v === 'ps5' ? 'PS5' : 'Xbox'} quitada de Consola`);
  }
  // Añadir una consola por Remote Play (desde la pestaña Consola o Ajustes): se elige cuál y, la PS5, se vincula en el momento
  else if (k === 'rpAdd') {
    // (siempre se pregunta cuál: antes, con una ya añadida, se añadía la otra sin preguntar)
    // (solo las consolas que tienes, Ajustes › Mis consolas; con una sola, esa directamente)
    const own = ['ps5', 'xbox'].filter(rpOwned);
    const m = v || (own.length === 1 ? own[0] : null);
    if (!m && !own.length) { sound('error'); toast('Remote Play es para PS5 y Xbox: añádelas en Ajustes › Mis consolas'); return; }
    if (!m) {
      overlay(`<div class="kicker">${I('wifi')} Remote Play</div><h2>¿Qué consola añades?</h2><p>Se juega por la red de casa, sin capturadora. Lo mejor: la consola con cable de red.</p>
        <div class="actions pick">${btn('PlayStation 5', 'rpAdd|ps5', 1, 'gamepad-2')}${btn('Xbox Series', 'rpAdd|xbox', 0, 'gamepad-2')}${btn('Cancelar', 'close', 0)}</div>`);
      return;
    }
    if (m === 'ps5') rpAddPs5(); else rpAddXbox();
  }
  else if (k === 'rpAddOk') {
    closeOv();
    prefs = await api.prefs({ rp: Object.assign({}, prefs.rp || {}, { [v]: true }), rpHide: false, ...(v === 'xbox' ? { xboxRpOk: true } : {}) }); sound('toggle'); render();
    if (tab === 'ajustes') hero('remote');
    toast(`${v === 'ps5' ? 'PS5' : 'Xbox'} añadida: está en la pestaña Consola`);
  }
  else if (k === 'rpPair') { closeOv(); rpPairStart(); }
  else if (k === 'rpHost') { closeOv(); rpPairPin(v); }
  else if (k === 'rpIp') { closeOv(); keyboard('IP de la PS5', 'En la PS5: <b>Ajustes → Red → Estado de la conexión</b> (algo como 192.168.1.50).', ip => { if (ip.trim()) rpPairPin(ip.trim()); }, rpPairPin.host || (rpInfo && rpInfo.ps5 && rpInfo.ps5.host) || ''); }
  else if (k === 'rpPin') {
    const host = rpPairPin.host;
    keyboard('Código de la PS5', 'Los 8 números de <b>Vincular dispositivo</b>.', async pin => {
      pin = pin.replace(/\D/g, ''); if (!pin) return;
      overlay(`<div class="kicker">${B('playstation')} Vincular la PS5</div><h2>Vinculando…</h2><p><span class="spin">${I('refresh-cw')}</span> Conectando con la PS5 (${esc(host)}).</p>`, true);
      const nv = ovN, r = await api.rpPair(host, pin).catch(() => ({ error: 'No se ha podido' }));
      if (ovN === nv) closeOv();   // (si la has cerrado y has abierto otra, esa no se toca)
      if (r.ok) { rpInfo = r.info || rpInfo; sound('launch'); if (!rpOn('ps5')) prefs = await api.prefs({ rp: Object.assign({}, prefs.rp || {}, { ps5: true }) }); toast(`${rpInfo && rpInfo.ps5 && rpInfo.ps5.nick ? rpInfo.ps5.nick : 'PS5'} vinculada. Ya está en Consola`); render(); if (tab === 'ajustes') hero('remote'); }
      else { sound('error'); overlay(`<div class="kicker">${B('playstation')} Vincular la PS5</div><h2>No se ha podido vincular</h2><p>${esc(r.error || 'Error desconocido')}</p><div class="actions pick">${r.needPsn ? btn('Ir a Cuentas', 'tab|cuentas', 1, 'log-in') : ''}${btn('Probar otra vez', 'rpHost|' + host, !r.needPsn, 'refresh-cw')}${btn('Otra IP', 'rpIp', 0, 'wifi')}${btn('Cancelar', 'close', 0)}</div>`); }
    });
  }
  else if (k === 'ceCycle') {
    const r = await api.ceCycle(v);
    if (r.error) { sound('error'); toast(r.error); return; }
    ceInfo.settings = r.settings; sound('toggle');
    if (tab === 'ajustes') { hero('capture'); const again = $('hero').querySelector(`[data-act="ceCycle|${v}"]`); again && again.focus(); } else render();
  }
  else if (k === 'connect') {
    if ($('panel').querySelector('[data-acc]')) accInSetup = true;   // (desde los primeros pasos: al acabar se vuelve a ellos, para seguir con otras cuentas)
    // (el usuario: «hazlo lo más legal posible») PlayStation y Nintendo no tienen una forma oficial de que otra app vea tu biblioteca:
    // antes de conectar se avisa de qué es, y solo se conecta si lo confirmas
    // (amigos de Switch: lo que piden las condiciones de nxapi-znca-api y la política de privacidad: antes de entrar con Nintendo, decir
    // que el id_token, el token de Coral y lo que responde Coral pasan por ese servicio externo, con su enlace, y que se acepte)
    if (v === 'nsf' && w !== 'ok') {
      overlay(`<div class="kicker">${I('triangle-alert')} Amigos de Switch</div><h2>Antes de entrar con Nintendo</h2>
        <p>Nintendo no tiene una forma oficial de que otras apps vean tu lista de amigos. Playnido la pide como la app Nintendo Switch Online del móvil, y para eso necesita un servicio externo, nxapi-znca-api (de un desarrollador independiente, no de Nintendo ni de Playnido).</p>
        <p>Por ese servicio pasan tu id_token de la cuenta Nintendo, el token de Nintendo Switch Online y lo que responde Nintendo (tu lista de amigos). Tu contraseña no: la escribes en la web de Nintendo.</p>
        <p>Tu sesión se guarda cifrada en este PC; la lista solo se pide cuando miras tus amigos, y al desconectar se borra todo. Puede dejar de funcionar si Nintendo lo cambia. Más en la política de privacidad de Playnido.</p>
        <div class="actions wrap pick">${btn('Acepto, conectar', 'connect|nsf|ok', 1, 'log-in')}${btn('Ver nxapi-znca-api', 'nsfInfo', 0, 'external-link')}${btn('Cancelar', 'ovCancel', 0, 'x')}</div>`);
      return;
    }
    if (UNOFFICIAL[v] && w !== 'ok') {
      const n = ACC_INFO[v].n;
      overlay(`<div class="kicker">${I('triangle-alert')} ${esc(n)}</div><h2>Conexión no oficial</h2>
        <p>${esc(n)} no ofrece una forma oficial de que otras apps vean tus juegos, horas y trofeos. Playnido se conecta como lo hace ${UNOFFICIAL[v]}, con tu propia cuenta y solo para leer tus datos.</p>
        <p>Puede dejar de funcionar si ${esc(n)} lo cambia, y su uso queda bajo las condiciones de tu cuenta de ${esc(n)}. Tus datos se quedan en este PC y puedes desconectarla cuando quieras.</p>
        <div class="actions wrap pick">${btn('Entendido, conectar', 'connect|' + v + '|ok', 1, 'log-in')}${btn('Cancelar', 'ovCancel', 0, 'x')}</div>`);
      return;
    }
    closeOv(); await api.connect(v);
    accSetupBack();
  }
  else if (k === 'ovCancel') { closeOv(); accSetupBack(); }
  else if (k === 'nsfInfo') { await api.openSite('https://github.com/samuelthomas2774/nxapi-znca-api'); }
  else if (k === 'xblSite') { await api.openXblSite(); }
  else if (k === 'openLic') { await api.openLicenses(); }
  else if (k === 'openDoc') { const u = { terms: 'https://playnido2.github.io/playnido/terms.html', privacy: 'https://playnido2.github.io/playnido/privacy.html', legal: 'https://playnido2.github.io/playnido/legal.html', rates: 'https://www.exchangerate-api.com/', itad: 'https://isthereanydeal.com/' }[v]; if (u) await api.openSite(u); }
  else if (k === 'xblKey') keyboard('Clave de OpenXBL', 'Escribe la clave que te da xbl.io en tu perfil (o pégala).', async key => {
    if (!key) return;
    busy.xbox = true; render(); toast('Conectando con Xbox…');
    const r = await api.xboxConnect(key).catch(() => ({ error: 'No se ha podido' }));
    busy.xbox = false;
    if (r.ok) { accounts = r.status; sound('launch'); toast('Xbox conectada'); } else { sound('error'); toast(r.error); }
    render();
  });
  else if (k === 'sync') { toast('Actualizando…'); const r = await api.accountsSync(); accounts = r; const e = Object.values(r.errors || {})[0]; e ? (sound('error'), toast(e)) : toast('Actualizado'); render(); }
  else if (k === 'disconnect') { accounts = await api.disconnect(v);
    if (v === 'nsf') { loadFriends.nsfErr = null; friends = friends?.filter(f=>f.plat!=='switch') || []; loadFriends(); }
    toast('Cuenta desconectada'); render(); }
  else if (k === 'key') kbKey(v);
  else if (k === 'rescan') { toast('Buscando juegos…'); await loadGames(); toast(games.length === 1 ? '1 juego instalado' : `${games.length} juegos instalados`); }
  else if (k === 'qcPanel') { sound('select'); await api.openQc(v); }
  else if (k === 'shopPick') { closeOv(); tab = 'ajustes'; lastKey.ajustes = 'shops'; sound('tab'); render(); }
  else if (k === 'shopTog') {
    const cur = new Set(prefs.shops || SHOPS.map(s => s[0]).filter(x => !OPT_SHOPS.includes(x)));
    if (cur.has(v)) { if (cur.size === 1) { sound('error'); toast('Deja al menos una tienda'); return; } cur.delete(v); } else cur.add(v);
    prefs = await api.prefs({ shops: SHOPS.map(s => s[0]).filter(s => cur.has(s)), shopsHumble: true, shopsFeeds: true, shopsIg: true });   // (lo quitado a mano no vuelve al arrancar)
    sound('toggle');
    const t = $('rail').querySelector('[data-k="shops"] .lab span'); if (t) t.textContent = shopCount();
    hero('shops'); const b = $('hero').querySelector(`[data-act="shopTog|${v}"]`); if (b) { b.focus({ preventScroll: true }); heroReveal(b); }
  }
  // (el usuario: «hazla cómoda también para quien la quiera en modo escritorio o en modo consola sin que se inicie con Windows ni se quede
  // anclado a la app») tres formas de usarla, elegidas aquí: consola (el PC como una consola), consola como una app, o escritorio
  else if (k === 'uiToggle') {
    const cur = desk() ? 'escritorio' : ui.anchor === false ? 'libre' : 'consola';
    overlay(`<div class="kicker">${I('settings')} Ajustes</div><h2>Modo de Playnido</h2>
      <div class="modePick">
        <button class="modeCard f ${cur === 'consola' ? 'on' : ''}" data-act="uiPick|consola">${I('gamepad-2')}<b>Modo consola</b><span>El PC funciona como una consola: Playnido se queda delante, esconde la barra de tareas y lo que se abra solo.</span></button>
        <button class="modeCard f ${cur === 'libre' ? 'on' : ''}" data-act="uiPick|libre">${I('app-window')}<b>Consola, como una app</b><span>Con el mando y a pantalla completa, pero sin tomar el PC: no se abre con Windows, no esconde nada y sales cuando quieras (Alt+Tab, o Apagar › Volver a Windows).</span></button>
        <button class="modeCard f ${cur === 'escritorio' ? 'on' : ''}" data-act="uiPick|escritorio">${I('monitor')}<b>Modo escritorio</b><span>En una ventana, con ratón y teclado.</span></button>
      </div>`);
    const b = $('panel').querySelector(`[data-act="uiPick|${cur}"]`); b && b.focus();
  }
  else if (k === 'uiPick') {
    closeOv();
    if (v === 'libre') { await setUi('consola', false); if (startInfo.mode !== 'no') { const r = await api.startup('no'); if (r && !r.error) startInfo = r; } sound('toggle'); toast('Consola, como una app: ya no se abre con Windows'); render(); return; }
    await setUi(v, v === 'consola' ? true : undefined); sound('toggle'); toast(v === 'escritorio' ? 'Modo escritorio' : 'Modo consola'); if (v === 'consola') rebootHint();
  }
  else if (k === 'startup') {
    const next = { no: 'sesion', sesion: 'consola', consola: 'no' }[startInfo.mode] || 'sesion';
    const r = await api.startup(next);
    startInfo = r;
    if (r.error) { sound('error'); toast(r.error); } else { sound('toggle'); toast(`Iniciar con Windows: ${START_N[r.mode]}`); }
    render();
    // (12-12-2026, el usuario: «al activar el modo consola al iniciar con Windows pon notificación de que recomiendas reiniciar el PC»)
    if (!r.error && r.mode === 'consola') rebootHint();
  }
  else if (k === 'quit') api.quit();
  else if (k === 'reposo') restStart();
  else if (k === 'pwAsk') {
    const [q, b] = PW_DO[v], p = PW.find(x => x[0] === v), n = running.size + (ceInfo && ceInfo.running ? 1 : 0);
    overlay(`<div class="kicker">${I('power')} Apagar</div><h2>${q}</h2><p>${n && v !== 'suspender' ? 'Tienes algo abierto: guarda antes tu partida.' : p[4]}</p>
      <div class="actions pick">${btn(b, 'pwGo|' + v, 1, p[2])}${btn('Cancelar', 'close', 0)}</div>`);
  }
  else if (k === 'pwGo') { closeOv(); toast(v === 'apagar' ? 'Apagando…' : v === 'reiniciar' ? 'Reiniciando…' : 'Suspendiendo…'); if (!(await api.power(v))) { sound('error'); toast('Windows no lo ha permitido'); } }
  else if (k === 'close') closeOv();
  else if (k === 'swapGo') {
    // Cerrar lo que estaba abierto y abrir lo nuevo (lo que venía en «swap»)
    const todo = swap; swap = null; if (!todo) return;
    $('panel').querySelectorAll('.btn').forEach(b => b.disabled = true);
    for (const key of todo.games) if ((await api.closeGame(key)) === false && running.has(key)) return;   // (no se ha dejado cerrar: ya se ha dicho)
    if (todo.ce) await api.closeCe();
    closeOv(); loadCe();
    if (todo.ceNext) swapOk = true;
    act(todo.next);
  }
  // (recién salido el menú de vuelta, un «aceptar» que ya venía de antes -una pulsación del mando o de otro programa que lo convierte en
  // teclas, como Joyxoff- no vuelve a meter en la consola o el juego)
  else if (k === 'resume') { if (Date.now() - homeShownAt < 500) return; closeOv(); sound('start'); api.resumeGame(); }
  else if (k === 'closeG' || k === 'closeCe') {
    // (la pantalla «Cerrando…» y el aviso del final los pone main.js: api.on('closing'), también desde el menú rápido)
    closeOv();
    if (k === 'closeCe') await api.closeCe(); else await api.closeGame(v);
    loadCe(); refreshHero(); setTimeout(focusSure, 60);
  }
}
// (los enlaces de la app -<a data-act>: el de Rates By Exchange Rate API, IsThereAnyDeal…- hacen lo suyo, sin navegar)
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) { if (b.tagName === 'A') e.preventDefault(); act(b.dataset.act); } });

// ---------- pantalla de "Abriendo…" (mientras se abre un juego, en vez de ver Steam) ----------
function showLaunch(el){
  el.classList.remove('leaving');
  el.classList.add('show');
}
function launchScreen(g) {
  launchingNow = g.key; trKill(); musicLevel();
  const el = $('launch'), img = g.hero || g.tile;
  el.style.backgroundImage = img ? cssUrl(img) : '';
  // (lnote: lo que está haciendo Steam -o el lanzador del juego- para abrirlo; ver api.on('launchNote'))
  el.innerHTML = `<div class="lbox"><div class="lring"></div><div class="kicker">${I("play")} Iniciando${STORE[g.store] ? " · " + esc(STORE[g.store]) : ""}</div><h1>${esc(baseTitle(g.title))}</h1><p class="info lnote" hidden></p><p class="info lcancel"><b>B</b> para cancelar</p></div>`;
  showLaunch(el);
  // (11-12-2026: en cada intento se vuelve a avisar si Steam lo está actualizando, aunque ya se avisara antes)
  delete steamUpdPct[g.key]; padFwd = false;
}
// La misma pantalla al abrir la consola: sale al instante y la de la consola (igual, con el mismo texto) la tapa sin que se note
function conLaunchScreen(kicker, title, img, m) {
  launchingNow = '_ce'; trKill(); musicLevel();
  const el = $('launch');
  el.style.backgroundImage = img ? cssUrl(img) : '';
  el.innerHTML = `<div class="lbox"><div class="lring"></div><div class="kicker">${m === 'ps5' ? B('playstation') : m === 'xbox' ? B('xbox') : I('tv')} ${esc(kicker)}</div><h1>${esc(title)}</h1><p class="info"><b>B</b> para volver</p></div>`;
  showLaunch(el);
  clearTimeout(conLaunchScreen.t);
  conLaunchScreen.t = setTimeout(() => { if (launchingNow === '_ce') launchDone(); }, 20000);
}
window.addEventListener('blur', () => { if (launchingNow === '_ce') setTimeout(() => { if (launchingNow === '_ce' && !document.hasFocus()) launchDone(); }, 600); });
// (12-12-2026, el usuario: «al darle a cerrar un juego pon que se está cerrando») la misma pantalla mientras se cierra un juego o la consola,
// se pida desde donde se pida (main.js: closing). Al acabar, el aviso; si Windows no deja cerrarlo, se dice
let closingT = null;
api.on('closing', d => {
  if (!d) return;
  const ce = d.key === '_ce', name = ce ? 'la consola' : (d.title || gameName(d.key));
  clearTimeout(closingT);
  if (d.done) {
    if (launchingNow === '_cl') launchDone();
    if (d.ok) { sound('back'); toast(`Se ha cerrado ${name}`); }
    else { sound('error'); toast(`Windows no ha dejado cerrar ${name}: ciérralo desde el propio juego`); }
    refreshHero(); setTimeout(focusSure, 60);
    return;
  }
  const g = ce ? null : (lib() || []).find(x => x.key === d.key), img = g && (g.hero || g.tile), el = $('launch');
  while (closeOv()) {}
  launchingNow = '_cl'; starting = null; trKill(); musicLevel();
  el.style.backgroundImage = img ? cssUrl(img) : '';
  el.innerHTML = `<div class="lbox closing"><div class="lring"></div><div class="kicker">${ce ? I('tv') : I('gamepad-2')} ${ce ? 'Consola' : 'Juego'}</div><h1>${esc(`Cerrando ${name}…`)}</h1></div>`;
  showLaunch(el);
  closingT = setTimeout(() => { if (launchingNow === '_cl') launchDone(); }, 25000);
});
function launchDone() {
  if (!launchingNow) return;
  const el=$('launch');
  if(launchingNow==='_ce')clearTimeout(conLaunchScreen.t);
  launchingNow=null;
  if(el.classList.contains('show')&&!fxOff()&&document.hasFocus()){
    el.classList.add('leaving');
    clearTimeout(launchDone.exit);
    launchDone.exit=setTimeout(()=>el.classList.remove('leaving'),180);
  }
  el.classList.remove('show');musicLevel();
}

function openGameProgress(id) {
  // La clave unificada de Progreso puede diferir de la de la tarjeta de la biblioteca.
  const desktop = deskLib(), grid = $(desktop ? 'dGrid' : 'rail');
  const panel = $(desktop ? 'dDet' : 'hero');
  progressOrigin = tab === 'juegos' ? {
    desktop, key: desktop ? dSel : lastKey.juegos,
    detail: document.body.classList.contains('gdetail'),
    action: panel.contains(document.activeElement) ? document.activeElement.dataset.act : null,
    left: grid.scrollLeft, top: grid.scrollTop, panelTop: panel.scrollTop
  } : null;
  progressView = 'time';
  lastKey.horas = id;
  tab = 'horas';
  render();
}

function returnToLibrary() {
  const from = progressOrigin;
  tab = 'juegos';
  if (desk()) dSel = from.key;
  else lastKey.juegos = from.key;
  render();
  const desktop = deskLib(), grid = $(desktop ? 'dGrid' : 'rail');
  const card = grid.querySelector(`[data-k="${CSS.escape(from.key || '')}"]`);
  if (!card || desktop !== from.desktop) { backToRail(); return; }
  const panel = $(desktop ? 'dDet' : 'hero');
  const button = from.action && panel.querySelector(`[data-act="${CSS.escape(from.action)}"]`);
  if (!from.detail) {
    grid.scrollLeft = from.left;
    grid.scrollTop = from.top;
    // Si cambió el orden mientras mirábamos los logros, seguimos al juego.
    const r = card.getBoundingClientRect(), box = grid.getBoundingClientRect();
    if (r.bottom <= box.top || r.top >= box.bottom || r.left >= box.right || r.right <= box.left) {
      if (desktop) card.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      else railTo(card, true);
    }
  }
  if (from.detail && button) document.body.classList.add('gdetail');
  (button || card).focus({ preventScroll: true });
  panel.scrollTop = from.panelTop;
  if (button) padReveal(button);
}
function back() {
  if (appPending) { appFinish(); return; }
  if (launchingNow === '_cl') { launchDone(); sound('back'); return; }   // (cerrándose: sigue, sin tapar Playnido)
  if (launchingNow) { if (launchingNow !== '_ce') { api.cancelLaunch(); starting = null; } launchDone(); sound('back'); return; }
  // (en el creador de avatar, B primero vuelve a la columna de partes; desde ahí, sale)
  if (avOn() && document.activeElement.closest('.avRight, .avBtns, .avBadge')) { const c = $('panel').querySelector('.avCat.on'); if (c) { c.focus(); sound('back'); return; } }
  if (kb.back && $('ov').classList.contains('show') && $('kbf')) { const f = kb.back; kb.back = null; kb.text = ''; closeOv(); sound('back'); f(); return; }
  if (meForm && $('panel').querySelector('.accForm')) meForm = null;
  if (closeOv()) { sound('back'); return; }
  if (tab === 'horas' && progressOrigin) { sound('back'); returnToLibrary(); return; }
  if (storeExpanded()) { sound('back'); backToRail(); return; }
  if (!document.activeElement.closest('#rail')) { sound('back'); backToRail(); }
}
function move(dir) {
  if (launchingNow || appPending) return;
  const sc = $('ov').classList.contains('show') ? $('panel') : document;
  if(sc===document && sectionMove(document.activeElement,dir))return;
  if (tab==='noticias' && sc===document && newsMove(document.activeElement,dir)) return;
  const els = [...sc.querySelectorAll('.f')].filter(e => e.offsetParent && !(inDetail() && !e.closest('#hero')) &&
    !(sc===document && verticalRail() && e.closest('#rail') && !e.classList.contains('selected')));
  const cur = document.activeElement;
  // (14-12-2026: sin nada elegido -la tarjeta se ha repintado-, la última elegida de la fila; antes, la primera)
  if (!els.includes(cur)) { (els.find(e => e.closest('#rail') && e.dataset.k && e.dataset.k === lastKey[tab]) || els.find(e => e.closest('#rail')) || els[0])?.focus(); return; }
  const r = cur.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let best = null, bd = Infinity;
  // (el usuario: «estaba en el selector de región y no me dejaba salirme e ir hacia la izquierda») en una lista que se desplaza, los botones
  // que han quedado fuera de la vista no cuentan, salvo para subir o bajar dentro de la misma lista (entonces se desplaza a ellos)
  // (el usuario: «en lo del avatar hay algún desplazamiento que es de ratón en vez de con mando») lo mismo en cualquier lista que se
  // desplaza dentro de una ventana (las opciones del avatar, tu perfil, las ofertas…), no solo en la de regiones
  const boxOf = e => { if (sc === document) return e.closest('.regionList'); for (let b = e.parentElement; b && b !== sc.parentElement; b = b.parentElement) if (b.scrollHeight > b.clientHeight + 2 && /(auto|scroll)/.test(getComputedStyle(b).overflowY)) return b; return null; };
  const curBox = boxOf(cur);
  // (Noticias: la elegida se levanta un poco y la de al lado parecía «más abajo») arriba / abajo cambian de fila; los lados, dentro de la fila
  const curRow = cur.closest('.nRow'), vert = dir === 'u' || dir === 'd';
  const boxes = new Map(), hidden = e => { if (!boxes.has(e)) boxes.set(e, boxOf(e)); const b = boxes.get(e); if (!b) return false; const a = b.getBoundingClientRect(), q = e.getBoundingClientRect(); return q.bottom < a.top + 2 || q.top > a.bottom - 2; };
  // (como en una consola: a los lados no se sale de la fila, de las pestañas, de los filtros ni de la ficha; al final no pasa nada, solo un rebote.
  // Antes, en una fila corta -Amigos con una tarjeta-, → saltaba a los filtros de arriba y de ahí iba recorriendo las pestañas)
  // (solo en el modo consola: en el escritorio la cuadrícula y el menú de la izquierda están uno al lado del otro)
  const lane = !vert && sc === document && !desk() && (cur.closest('#rail') || cur.closest('#tabs') || cur.closest('#sub') || cur.closest('#hero') || cur.closest('.top'));
  // (en la fila, con tarjetas a ese lado: solo ellas -también en el modo escritorio, donde a la derecha está la ficha-)
  const curT = cur.closest('#rail > *'), railSide = curT && (dir === 'r' ? curT.nextElementSibling : dir === 'l' ? curT.previousElementSibling : null) ? $('rail') : null;
  for (const e of els) {
    if (e === cur) continue;
    if (lane && !lane.contains(e)) continue;
    // (14-12-2026, el usuario: «en Chollazos de claves, al moverse a la derecha, a veces el foco salta a la primera tarjeta») en la fila, → solo
    // a las tarjetas que van después y ← a las de antes (por su orden, no por dónde se pintan: mientras llegan precios y notas y la fila se
    // mueve, una de la izquierda podía quedar un momento «a la derecha»)
    if (railSide && !(railSide.contains(e) && (cur.compareDocumentPosition(e) & (dir === 'r' ? 4 : 2)))) continue;
    if (hidden(e) && !(curBox && curBox === boxes.get(e) && (dir === 'u' || dir === 'd'))) continue;
    if (curRow && (vert ? e.closest('.nRow') === curRow : e.closest('.nRow') !== curRow)) continue;
    const q = e.getBoundingClientRect(), dx = q.left + q.width / 2 - cx, dy = q.top + q.height / 2 - cy;
    if (!{ l: dx < -4, r: dx > 4, u: dy < -4, d: dy > 4 }[dir]) continue;
    // (en la misma línea no hay «arriba» ni «abajo»: la tarjeta elegida se agranda y su centro sube, y ↓ llevaba a la de al lado)
    if (vert && Math.min(q.bottom, r.bottom) - Math.max(q.top, r.top) > Math.min(q.height, r.height) / 2) continue;
    const h = dir === 'l' || dir === 'r';
    const d = (h ? Math.abs(dx) : Math.abs(dy)) + (h ? Math.abs(dy) * 4 : Math.abs(dx) * 0.6);
    if (d < bd) { bd = d; best = e; }
  }
  // (el usuario: «el chip de crear perfil, arriba a la derecha, no se puede seleccionar con el mando») arriba del todo, hacia arriba o a la
  // derecha, se llega a él; y desde él, abajo vuelve a la fila de juegos
  const me = $('meChip');
  if (sc === document && me && !me.hidden && me.offsetParent && cur !== me && !best && (dir === 'u' || dir === 'r') && cur.closest('#tabs')) best = me;
  if (cur === me && dir === 'd') { sound('move'); backToRail(); return; }
  if (!best) { bump(cur, dir); return; }
  trEnded = null;   // (al moverte, los tráilers vuelven a salir)
  sound('move');
  if (best.closest('#rail') && !cur.closest('#rail')) { backToRail(); return; }
  best.focus({ preventScroll: !best.closest('#rail') });
  // (el usuario: «lo de región has hecho el desplazamiento para ratón en vez de mando») la lista de países se desplaza sola al bajar
  const rl = best.closest('.regionList');
  if (rl) boxReveal(rl, best);
  if (best.closest('#dGrid') || best.closest('#dFilt')) best.scrollIntoView({ block: 'nearest' });
  else { padReveal(best); if (best.closest('#hero')) heroReveal(best); }
}
// Las listas que se desplazan por dentro (en una ventana o en la ficha) siguen a lo elegido con el mando: se desplazan ellas solas
function padReveal(el) {
  for (let b = el.parentElement; b && b !== document.body && b.id !== 'hero' && b.id !== 'rail'; b = b.parentElement) {
    if (b.scrollHeight > b.clientHeight + 2 && /(auto|scroll)/.test(getComputedStyle(b).overflowY)) boxReveal(b, el);
    if (b.scrollWidth > b.clientWidth + 2 && /(auto|scroll)/.test(getComputedStyle(b).overflowX)) {
      const a = b.getBoundingClientRect(), q = el.getBoundingClientRect(), m = 12;
      if (q.right > a.right - m) b.scrollLeft += q.right - a.right + m; else if (q.left < a.left + m) b.scrollLeft -= a.left + m - q.left;
    }
  }
}
// (el usuario: «que sea full controlable con mando») el stick derecho desplaza lo que se está leyendo: la lista o el texto en el que está
// lo elegido, la ventana abierta o la ficha. Si lo elegido se queda fuera de la vista, pasa a lo primero que se ve
function padScroll(dy) {
  const ovOn = $('ov').classList.contains('show'), a = document.activeElement;
  const ok = b => b && b.scrollHeight > b.clientHeight + 2 && /(auto|scroll)/.test(getComputedStyle(b).overflowY);
  let box = null;
  for (let b = a && a !== document.body ? a.parentElement : null; b && b !== document.body; b = b.parentElement) { if (ok(b)) { box = b; break; } if (b.id === 'panel') break; }
  if (!box && ovOn) box = [$('panel'), ...$('panel').querySelectorAll('*')].find(ok) || null;
  if (!box && !ovOn && ok($('hero')) && !desk()) box = $('hero');
  if (!box) return;
  box.scrollTop += dy;
  if (a && box.contains(a)) {
    const r = box.getBoundingClientRect(), q = a.getBoundingClientRect();
    if (q.bottom < r.top || q.top > r.bottom) { const v = [...box.querySelectorAll('.f')].find(e => { const z = e.getBoundingClientRect(); return e.offsetParent && z.top >= r.top && z.bottom <= r.bottom; }); if (v) v.focus({ preventScroll: true }); }
  }
}
// Al final de una fila (o sin nada hacia ese lado) lo elegido da un pequeño rebote hacia allí, en vez de no hacer nada. Con el botón
// mantenido no se reinicia a medias (temblaría): un rebote detrás de otro
const BUMP = { l: '-7px 0', r: '7px 0', u: '0 -6px', d: '0 6px' };
function bump(el, dir) {
  if (!el || !el.animate || el._bump || !BUMP[dir] || document.body.classList.contains('lowfx') || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const an = el._bump = el.animate([{ offset: 0.3, translate: BUMP[dir] }], { duration: 300, easing: 'cubic-bezier(.3,.7,.4,1)' });
  an.onfinish = an.oncancel = () => { if (el._bump === an) el._bump = null; };
}
// (el usuario: "en lo de comparar precios no arrastra al bajar en el filtro de tiendas") el panel de la derecha no tiene barra: si lo
// que se elige queda fuera, se desplaza él solo (solo el panel, no la página)
function boxReveal(box, el) {
  const a = box.getBoundingClientRect(), b = el.getBoundingClientRect(), m = 12;
  if (b.bottom > a.bottom - m) box.scrollTop += b.bottom - a.bottom + m;
  else if (b.top < a.top + m) box.scrollTop -= a.top + m - b.top;
}
function heroReveal(el) {
  const h = $('hero'), a = h.getBoundingClientRect(), b = el.getBoundingClientRect(), m = 28;
  if (b.bottom > a.bottom - m) h.scrollTop += b.bottom - a.bottom + m;
  else if (b.top < a.top + m) h.scrollTop -= a.top + m - b.top;
}
// ---------- amigos (PlayStation y Steam): a qué juegan, avisos y su progreso ----------
let friends = null, frPrev = null, frTimer = 0;
const frNotified = (() => { try { return JSON.parse(localStorage.getItem('frNotified') || '{}') || {}; } catch { return {}; } })();   // (amigo|juego → cuándo se avisó)
const frKey = f => 'fr:' + f.plat + ':' + f.id;
const frMuted = k => (prefs.frMute || []).includes(k);   // (amigos de los que no quieres avisos)
const FR_ORDER = { playing: 0, online: 1, offline: 2 };
// Amigos por plataforma (la pestaña elegida: 'all' o una de FR_PLATS)
let frPlat = 'all', friendRequest = 0;
const FR_PLATS = ['psn', 'steam', 'xbox', 'switch', 'nintendo', 'epic'];
const FR_PN = { psn: 'PlayStation', steam: 'Steam', xbox: 'Xbox', switch: 'Switch / Switch 2', nintendo: 'Nintendo', epic: 'Epic Games' };
const FR_BR = { psn: 'playstation', steam: 'steam', xbox: 'xbox', switch: 'switch', nintendo: 'switch', epic: 'epic' };
const frSorted = () => (friends || []).slice().sort((a, b) => FR_ORDER[a.state] - FR_ORDER[b.state] || (b.last || 0) - (a.last || 0) || a.name.localeCompare(b.name));
async function loadFriends(interaction = false) {
  clearTimeout(frTimer);
  const request = ++friendRequest;
  if (accounts.psn || accounts.steam || accounts.xbox || accounts.nsf) {
    try {
      const visible = tab === 'amigos' && frSrc === 'plat' && !document.hidden && !document.body.classList.contains('dormant');
      const r = await api.friends(visible && !!accounts.nsf && (interaction || !loadFriends.nsfErr));
      if (request !== friendRequest) return;
      if (!accounts.nsf) r.list = r.list.filter(f=>f.plat !== 'switch');
      // (los de Switch fallaban sin decir nada: se avisa una vez, mirando Amigos)
      if (r.errors && r.errors.nsf && tab === 'amigos' && loadFriends.nsfErr !== r.errors.nsf) { loadFriends.nsfErr = r.errors.nsf; toast('Amigos de Switch: ' + r.errors.nsf); }
      if (visible && !r.errors?.nsf && (interaction || !loadFriends.nsfErr)) loadFriends.nsfErr = null;
      const https = u => u ? String(u).replace(/^http:/, 'https:') : u;
      for (const f of r.list) { f.avatar = https(f.avatar); f.gameImg = https(f.gameImg); }
      const now = new Map(r.list.filter(f => f.state === 'playing').map(f => [frKey(f), f]));
      // Aviso: solo cuando un amigo se mete en un juego. No se repite por el mismo juego en 4 horas aunque su estado vaya y venga
      // (PlayStation y Xbox a veces lo quitan y lo vuelven a poner cada pocos minutos: antes salía el aviso una y otra vez).
      // La primera vez (al abrir Playnido) no avisa de los que ya estaban jugando.
      if (frPrev && prefs.frNotif !== false) for (const [k, f] of now) {
        if (frPrev.get(k) === f.game || frMuted(k) || !f.game) continue;
        const id = (pnLinkMap.has(k) ? 'pn:' + pnLinkMap.get(k) : k) + '|' + norm(f.game);   // (si es también amigo de Playnido, un solo aviso)
        if (Date.now() - (frNotified[id] || 0) < 4 * 3600e3) continue;
        frNotified[id] = Date.now(); frNotify(f);
      }
      if (!frPrev) for (const [k, f] of now) if (f.game) frNotified[k + '|' + norm(f.game)] = frNotified[k + '|' + norm(f.game)] || Date.now();
      for (const [id, t] of Object.entries(frNotified)) if (Date.now() - t > 8 * 3600e3) delete frNotified[id];
      try { localStorage.setItem('frNotified', JSON.stringify(frNotified)); } catch {}
      frPrev = new Map([...now].map(([k, f]) => [k, f.game]));
      friends = r.list; pnLinkUpdate();
      if (tab === 'amigos' && !$('ov').classList.contains('show')) render();
    } catch {}
  }
  // (13-12-2026, «tarda mucho en detectar a qué está jugando alguien») cada 30 s; mirando Amigos, cada 20 s (PlayStation: de una vez, lib/consoles.js)
  if (request === friendRequest) frTimer = setTimeout(loadFriends, tab === 'amigos' && !document.body.classList.contains('dormant') ? 20000 : 30000);
}
function frNotify(f) {
  const where = f.plat === 'psn' ? (f.device || 'PlayStation') : f.plat === 'xbox' ? (f.device || 'Xbox') : f.plat === 'switch' ? (f.device || 'Switch') : 'Steam';
  // (aviso propio por encima de todo: sale también mientras juegas, aunque Windows silencie sus notificaciones)
  api.notify({ name: f.name, game: f.game, where, icon: f.avatar });
  sound('select');
}
async function friendProgress(k) {
  const f = (friends || []).find(x => frKey(x) === k); if (!f) return;
  overlay(`<h2>${esc(f.name)}</h2><p>Cargando su progreso…</p>`, true);
  const ov = ovN, d = await api.friendDetail(f.plat, f.id).catch(() => ({ error: 1 }));
  if (ovN !== ov) return;   // (cerrada mientras cargaba, o ya hay otra ventana)
  const where = FR_PN[f.plat] || f.plat;
  // Juegos con sus horas y sus trofeos/logros (por nombre), los más recientes arriba
  const rows = new Map();
  for (const g of d.games || []) { if (g.app) continue; const n = norm(g.title); const r = rows.get(n) || { title: g.title, img: g.img, min: 0, last: 0, plats: new Set() }; r.min += g.minutes || 0; r.last = Math.max(r.last, g.last || 0); if (g.platform) r.plats.add(PLAT[g.platform] ? PLAT[g.platform].n : g.platform); if (g.ach) r.ach = { cur: g.ach.cur, total: g.ach.total, pct: Math.round(g.ach.cur / g.ach.total * 100) }; rows.set(n, r); }
  for (const t of d.trophies || []) { const n = norm(t.title); const r = rows.get(n) || { title: t.title, img: t.img, min: 0, last: 0, plats: new Set() }; const e = t.earned || {}, df = t.defined || {}; const cur = (e.bronze || 0) + (e.silver || 0) + (e.gold || 0) + (e.platinum || 0), tot = (df.bronze || 0) + (df.silver || 0) + (df.gold || 0) + (df.platinum || 0); r.ach = { cur, total: tot, pct: t.progress, plat: e.platinum }; r.last = Math.max(r.last, t.last || 0); for (const p of String(t.platform || '').split(',')) if (p) r.plats.add(p.replace('PSVITA', 'PS Vita')); if (!r.img) r.img = t.img; rows.set(n, r); }
  const list = [...rows.values()].filter(r => r.min > 0 || (r.ach && r.ach.cur > 0)).sort((a, b) => b.last - a.last || b.min - a.min);
  const total = list.reduce((s, r) => s + r.min, 0);
  $('panel').classList.add('trophies');
  $('panel').innerHTML = `<div class="thead">${f.avatar ? `<img src="${esc(f.avatar)}" alt="">` : ''}
      <div><div class="kicker">${esc(where)} · Progreso</div><h2>${esc(f.name)}</h2>
      <p class="info">${list.length ? `<b>${list.length}</b> ${list.length === 1 ? 'juego' : 'juegos'}${total ? ` · <b>${fmtH(total)}</b> jugadas` : ''}${d.level ? ` · Nivel de trofeos <b>${d.level}</b>` : ''}` : ''}</p>
      ${d.earned ? trophyRow(d.earned) : ''}</div></div>
    ${list.length ? `<div class="alist">${list.map(r => `<button class="ach f got" data-act="noop">
      ${r.img ? `<img src="${esc(r.img)}" alt="" loading="lazy">` : '<span class="noimg"></span>'}
      <span class="at"><b>${esc(r.title)}</b><small>${[...[...r.plats].map(esc), ...(r.last ? ['Última vez: ' + fmtDate(r.last)] : [])].join(' · ')}</small>
      ${r.ach && r.ach.total ? progress(r.ach.pct, `${f.plat === 'psn' ? 'Trofeos' : 'Logros'}: ${r.ach.cur} de ${r.ach.total}${r.ach.plat ? ' · Platino' : ''}`) : ''}</span>
      <span class="am">${r.min ? fmtH(r.min) : ''}</span></button>`).join('')}</div>`
    : `<p class="info">${d.private ? `${esc(f.name)} tiene su progreso oculto en su configuración de privacidad de ${esc(FR_PN[f.plat] || f.plat)}.` : d.error ? 'No se ha podido cargar' : 'No hay nada que mostrar.'}</p><div class="actions">${btn('Cerrar', 'close', 1)}</div>`}
    <p class="hint"><b>B</b> para cerrar</p>`;
  const el = $('panel').querySelector('.f'); el && el.focus();
}
// ---------- invitaciones de Steam (lib/steaminvite.js) ----------
// (12-12-2026, el usuario: «Si alguien me invita a jugar algo en Steam o así, haz que se pueda aceptar desde el launcher») un amigo de Steam
// en una partida a la que se puede entrar -su perfil-: «Unirse a su partida» en su ficha (sale en cuanto se sabe: mirar su perfil tarda).
// Devuelve '' (va dentro de la ficha)
function frJoinCheck(k, f) {
  api.steamJoinInfo(f.id).then(r => {
    if (!r || !r.join) return;
    const m = $('hero').querySelector(`[data-act="frMute|${CSS.escape(k)}"]`), acts = m && m.parentElement;
    if (!acts || acts.querySelector('[data-act^="frJoin|"]')) return;
    acts.insertAdjacentHTML('afterbegin', btn('Unirse a su partida', 'frJoin|' + k, 0, 'log-in'));
  }).catch(() => {});
  return '';
}
const SJ_ERR = { nojoin: 'Su partida ya no admite que entres: ábrela desde su invitación, en el chat de Steam.', nogame: 'Ya no está jugando.', private: 'Su perfil de Steam es privado: acepta su invitación en el chat de Steam.', offline: 'No se ha podido mirar su partida (¿sin conexión?).' };
async function steamJoin(id, name) {
  toast('Uniéndote a la partida…');
  const r = await api.steamJoin(id).catch(() => ({ error: 'offline' }));
  if (r && r.ok) { closeOv(); toast(r.game ? `Steam está abriendo ${r.game}` : 'Steam está abriendo el juego'); return; }
  sound('error'); toast(SJ_ERR[r && r.error] || 'No se ha podido unir a la partida');
  // (sin poder entrar por su perfil: su invitación sigue en el chat de Steam)
  if (r && (r.error === 'nojoin' || r.error === 'private')) steamChat(id, name);
}
async function steamChat(id, name) {
  closeOv();
  const r = await api.steamChat(id, name).catch(() => null);
  if (!r || r.error) { sound('error'); toast('No se ha podido abrir el chat de Steam'); }
}
api.on('steamChat', d => {
  if (!d) return;
  if (d.stage === 'open') toast('Abriendo el chat de Steam…');
  else if (d.stage === 'pad') toast('Chat de Steam: muévete con el mando y pulsa A en «Aceptar» · B para cerrarlo');
  else if (d.stage === 'nowin') { sound('error'); toast('Steam no ha abierto el chat: ¿has iniciado sesión en Steam?'); }
});
// Una invitación (o un amigo que acaba de entrar en una partida abierta, con un aviso de Steam que no se ha podido leer: maybe), en modo
// consola: se enseña con Playnido delante y sin nada abierto encima; si no, cuando vuelvas (hasta 3 minutos)
let sInv = null, sInvT = 0, sInvCur = null;
api.on('steamInvite', d => { if (!d) return; sInv = Object.assign({ at: Date.now() }, d); clearInterval(sInvT); sInvT = setInterval(sInvShow, 2500); sInvShow(); });
function sInvShow() {
  if (!sInv || Date.now() - sInv.at > 3 * 60e3) { sInv = null; clearInterval(sInvT); return; }
  if (!document.hasFocus() || $('ov').classList.contains('show') || launchingNow) return;
  const d = sInv; sInv = null; clearInterval(sInvT);
  const id = /^\d{17}$/.test(String(d.id || '')) ? d.id : '';
  sInvCur = d; sound('select');
  overlay(`<div class="kicker">${d.maybe ? 'Aviso de Steam' : 'Invitación de Steam'}</div><h2 data-noi18n>${esc(d.name || 'Steam')}</h2>` +
    `<p class="info">${d.maybe ? (d.game ? `Está jugando a ${esc(d.game)} y te puedes unir: puede que te haya invitado.` : 'Está en una partida a la que te puedes unir: puede que te haya invitado.') : d.game ? `Te invita a jugar a ${esc(d.game)}` : 'Te invita a jugar'}</p>` +
    (d.join && id ? '' : '<p class="info muted">Se abre su chat de Steam: elige «Aceptar» con el mando.</p>') +
    `<div class="actions pick">${d.join && id ? btn('Unirse', 'sInv|join', 1, 'log-in') + btn('Abrir el chat de Steam', 'sInv|chat', 0, 'message-circle') : btn('Aceptar en Steam', 'sInv|chat', 1, 'message-circle')}${btn('Ahora no', 'close', 0)}</div>`);
}

// ---------- Amigos de Playnido (lib/pnserver.js): con un código de amigo, sin cuentas ----------
// (el usuario: «un sistema de amigos de la propia aplicación donde pueda ver el progreso de la otra persona: horas, logros, a qué juega
// y últimos juegos; que salgan primero los de la app y poder cambiar para ver los de Play y eso»)
let frSrc = 'pn', pnSt = null, pnData = null, pnTimer = 0, pnPrevPlay = null, pnOffline = false;
const pnCacheSave = r => { try { localStorage.setItem('pnCache', JSON.stringify({ t: Date.now(), r })); } catch {} };
const pnCacheLoad = () => { try { const c = JSON.parse(localStorage.getItem('pnCache') || 'null'); return c && c.r && c.r.friends ? c : null; } catch { return null; } };
// (el usuario: «que al ponerte sobre su nombre te diga en qué sitios lo tengo agregado, de los que tenemos en común, y en cuál no; y si nos
// agregamos, que desaparezca») Cada Playnido comparte la huella (SHA-256) de sus ID de PlayStation, Steam y Xbox y sus nombres en ellas.
// Con tus amigos de esas plataformas se ve si es la misma persona: así se sabe dónde te falta agregarlo y no salen avisos dobles.
let pnMine = { links: null, names: null };
const pnHashC = new Map();
async function pnHash(plat, id) {
  const k = plat + ':' + id; if (pnHashC.has(k)) return pnHashC.get(k);
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('playnido-link:' + k));
  const h = [...new Uint8Array(b)].slice(0, 16).map(x => x.toString(16).padStart(2, '0')).join(''); pnHashC.set(k, h); return h;
}
async function pnMineLoad() {
  try { const r = await api.myPlatIds(), links = {}, names = {};
    for (const p of ['psn', 'steam', 'xbox']) if (r[p]) { links[p] = await pnHash(p, r[p]); if (r.names && r.names[p]) names[p] = String(r.names[p]).slice(0, 40); }
    const ids = {}; if (/^\d{17}$/.test(String(r.steam || ''))) ids.steam = String(r.steam); if (/^\d{10,20}$/.test(String(r.xbox || ''))) ids.xbox = String(r.xbox);
    pnMine = { links: Object.keys(links).length ? links : null, names: Object.keys(names).length ? names : null, ids: Object.keys(ids).length ? ids : null, t: Date.now() };
  } catch {}
}
// ---------- cuentas de PlayStation, Steam y Xbox vinculadas a tu cuenta de Playnido ----------
// (el usuario: «la cuenta de Playnido tiene que vincularse a las cuentas y que no se puedan vincular a otra cuenta de Playnido») al
// conectarlas en un PC se vinculan solas a tu cuenta (solo la huella del ID y tu nombre; la sesión se queda en el PC). Cada una, a una sola
// cuenta de Playnido. Así tus amigos las ven aunque uses un PC en el que no estén, y en un PC nuevo se avisa de conectarlas.
// (revisión de seguridad, 10-12-2026: el usuario, «Arreglar y subir») como los ID son públicos, cualquiera podía vincular la de otro y el
// de verdad ya no podía. Ahora la de Steam se vincula demostrando que es tuya (iniciando sesión en Steam en el navegador: «vincular
// Steam», más abajo) y entonces solo está en tu cuenta. PlayStation y Xbox, que aún no se pueden verificar, se siguen vinculando solas,
// pero sin quitársela a nadie: si otra cuenta de Playnido pone la misma, las dos la tienen (ver server/worker.js)
const PLAT3 = ['psn', 'steam', 'xbox'];
let pnPlats = null, pnPlatNote = null;
const pnPlatTaken = new Set();   // (plataforma:huella que otra cuenta de Playnido ha demostrado que son suyas)
const lsGet = k => { try { return localStorage.getItem(k); } catch { return null; } }, lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
async function pnPlatSync() {
  if (!pnPlats) return;
  const L = pnMine.links || {}, N = pnMine.names || {}, D = pnMine.ids || {};
  // (el aviso de Steam, siempre según cómo está ahora: si ya la has verificado desde tus cuentas vinculadas, no se pide otra vez)
  if (pnPlatNote && pnPlatNote.p === 'steam') pnPlatNote = null;
  for (const p of PLAT3) {
    const h = L[p], sv = pnPlats[p];
    if (!h) continue;
    // (la de Steam de este PC, sin vincular o vinculada sin verificar -las de antes-: se propone verificarla; nunca se vincula sola)
    if (p === 'steam' && (!sv || (sv.h === h && !sv.v))) { if (!lsGet('pnPlatNo:' + p + ':' + h)) pnPlatNote = pnPlatNote || { p, kind: sv ? 'verify' : 'steam', mine: N[p] || '' }; continue; }
    if (sv && sv.h === h) continue;
    if (sv) { pnPlatNote = pnPlatNote || { p, kind: 'other', name: sv.name || '', mine: N[p] || '' }; continue; }
    if (lsGet('pnPlatNo:' + p + ':' + h) || pnPlatTaken.has(p + ':' + h)) continue;   // (la desvinculaste a propósito en este PC, o ya se vio que es de otra cuenta)
    const r = await api.pnPlatLink(p, h, N[p] || '', D[p] || '');
    if (r && r.ok) { pnPlats = r.plats || pnPlats; continue; }
    if (r && r.error === 'plattaken') { pnPlatTaken.add(p + ':' + h); pnPlatNote = pnPlatNote || { p, kind: 'taken', mine: N[p] || '' }; }
  }
}
const platLine = (l, n) => n ? `<p class="info accOk">${I('link')}<span>${l}</span><b data-noi18n>${esc(n)}</b></p>` : '';
const platConnect = p => p === 'xbox' ? btn('Abrir xbl.io', 'xblSite', 1, 'log-in') + btn('Escribir clave', 'xblKey', 0, 'keyboard') : btn('Conectar', 'connect|' + p, 1, 'log-in');
// (un aviso como mucho cada vez que se abre Playnido, sin interrumpir: una cuenta que es de otra cuenta de Playnido, o una de tu cuenta
// que no está conectada en este PC -«Ahora no»: 30 días-. La de Steam de este PC sin verificar: vincularla o verificarla, también 30 días)
// (12-12-2026, revisión legal) FPS objetivo: antes de tocar ningún juego, una vez en este PC, qué hace y si lo quieres (lib/fpsobjetivo.js, ack).
// (12-12-2026, el usuario: «¿lo de ajustar no debería salir si le damos a activar por primera vez lo de FPS objetivo?») sale al activarlo -en
// Ajustes o en la ficha de un juego-, ya no solo al abrir Playnido. Con «No, gracias» no cambia nada: la próxima vez que lo actives, vuelve a salir.
// back: la ficha del juego desde la que se activa, para volver a ella
let foAskBack = null;
function foAsk(back) {
  foAskBack = back || null;
  overlay(`<div class="kicker">FPS objetivo</div><h2>¿Ajusta Playnido tus juegos por ti?</h2>
    <p>Para que cada juego de PC llegue a los FPS de tu pantalla, Playnido puede cambiar sus ajustes gráficos y los de la tarjeta gráfica, y añadir OptiScaler en los juegos que lo admiten.</p>
    <p>Guarda cómo estaba todo y lo deja igual al quitarlo, en Ajustes › FPS objetivo o en la ficha de cada juego.</p>
    <p>No lo hace en los juegos competitivos ni en los que tienen antitrampas que reconoce. Aun así, algún juego puede no permitir estos cambios: si juegas en línea, míralo antes.</p>
    <div class="actions">${btn('Sí, ajústalos', 'foAck|1', 1, 'check')}${btn('No, gracias', 'foAck|0', 0, 'x')}</div>`);
}
function platAsk() {
  if (platAsk.done || !pnPlats || !pnSt || !pnSt.on || running.size || $('ov').classList.contains('show')) return false;
  const n = pnPlatNote;
  if (n) {
    const k = 'pnPlatSeen:' + n.kind + ':' + n.p + ':' + ((pnMine.links || {})[n.p] || ''), later = n.kind === 'steam' || n.kind === 'verify';
    if (later ? Date.now() >= (+lsGet(k) || 0) : !lsGet(k)) {
      platAsk.done = true; lsSet(k, later ? String(Date.now() + 30 * 864e5) : '1');
      if (later) overlay(`<div class="kicker">${platIco(PN_PI.steam)} Steam</div>${n.kind === 'verify' ? `<h2>Verifica tu cuenta de Steam</h2>
        <p>Tu cuenta de Steam está vinculada a tu cuenta de Playnido, pero sin verificar. Inicia sesión en Steam en tu navegador para demostrar que es tuya: así nadie más puede ponerla en su cuenta de Playnido.</p>${platLine('Vinculada', n.mine)}`
        : `<h2>Vincula tu cuenta de Steam</h2>
        <p>Para que salga en tu perfil de Playnido, demuestra que es tuya: inicia sesión en Steam en tu navegador. Así nadie más puede ponerla en su cuenta de Playnido.</p>${platLine('En este PC', n.mine)}`}
        <div class="actions">${btn(n.kind === 'verify' ? 'Verificar con Steam' : 'Vincular con Steam', 'stmGo', 1, 'shield-check')}${btn('Ahora no', 'close', 0, 'x')}</div>`);
      else overlay(n.kind === 'taken' ? `<div class="kicker">${platIco(PN_PI[n.p])} ${PN_PN[n.p]}</div><h2>Esta cuenta es de otra cuenta de Playnido</h2>
        <p>La cuenta de ${PN_PN[n.p]} de este PC está vinculada a otra cuenta de Playnido, que ha demostrado que es suya. Aquí la puedes seguir usando para tus juegos, pero no saldrá en tu perfil de Playnido.</p>${platLine('En este PC', n.mine)}
        <div class="actions">${btn('Entendido', 'close', 1, 'check')}${btn('Ver mis cuentas', 'mePlats', 0, 'link')}</div>`
        : `<div class="kicker">${platIco(PN_PI[n.p])} ${PN_PN[n.p]}</div><h2>Tu cuenta ya tiene otra cuenta de ${PN_PN[n.p]}</h2>
        <p>Tu cuenta de Playnido ya tiene vinculada otra cuenta de ${PN_PN[n.p]}, así que la de este PC no se vincula. Si quieres cambiarla, desvincula la otra en tu perfil.</p>${platLine('Vinculada', n.name)}${platLine('En este PC', n.mine)}
        <div class="actions">${btn('Entendido', 'close', 1, 'check')}${btn('Ver mis cuentas', 'mePlats', 0, 'link')}</div>`);
      return true;
    }
  }
  for (const p of PLAT3) {
    const sv = pnPlats[p]; if (!sv || (pnMine.links || {})[p] || accounts[p]) continue;
    const k = 'pnPlatHere:' + p + ':' + sv.h; if (Date.now() < (+lsGet(k) || 0)) continue;
    platAsk.done = true; lsSet(k, String(Date.now() + 30 * 864e5));
    overlay(`<div class="kicker">${platIco(PN_PI[p])} Tu cuenta de Playnido</div><h2>Conecta ${PN_PN[p]} en este PC</h2>
      <p>Tu cuenta de Playnido tiene vinculada tu cuenta de ${PN_PN[p]}. Conéctala también en este PC para ver aquí tus juegos, tus horas y tus amigos.</p>${platLine('Vinculada', sv.name)}
      <div class="actions">${platConnect(p)}${btn('Ahora no', 'close', 0, 'x')}</div>`);
    return true;
  }
  return false;
}
// Tus cuentas vinculadas (desde tu perfil). «verificada»: se ha demostrado que es tuya y solo está en tu cuenta (Steam); «sin verificar»:
// PlayStation y Xbox, y las de Steam de antes (esas, con «Verificar»). La de Steam se vincula siempre verificándola, esté o no en este PC
function mePlats(focus) {
  const L = pnMine.links || {}, N = pnMine.names || {};
  const rows = PLAT3.map(p => {
    const sv = (pnPlats || {})[p], lab = `<span class="al">${platIco(PN_PI[p])}${PN_PN[p]}</span>`;
    if (sv) {
      const who = `<span data-noi18n>${esc(sv.name || sv.pid || '—')}</span>${sv.v ? '<small>verificada</small>' : '<small class="dim">sin verificar</small>'}`;
      return p === 'steam' && !sv.v ? `<button class="accField meRow f" data-act="stmAsk">${lab}<span class="av">${who}</span><span class="mr">Verificar${I('chevron-right')}</span></button>`
        : `<button class="accField meRow f" data-act="mePlatOff|${p}">${lab}<span class="av">${who}</span><span class="mr">Desvincular${I('chevron-right')}</span></button>`;
    }
    if (p === 'steam') return `<button class="accField meRow f" data-act="stmGo|me">${lab}<span class="av">${N[p] ? `<span data-noi18n>${esc(N[p])}</span><small class="dim">en este PC</small>` : '<span>Sin vincular</span>'}</span><span class="mr">Vincular${I('chevron-right')}</span></button>`;
    if (L[p] && pnPlatTaken.has(p + ':' + L[p])) return `<div class="accField meRow static">${lab}<span class="av"><span data-noi18n>${esc(N[p] || '')}</span><small class="warn">es de otra cuenta de Playnido</small></span><span class="mr"></span></div>`;
    if (L[p]) return `<button class="accField meRow f" data-act="mePlatOn|${p}">${lab}<span class="av"><span data-noi18n>${esc(N[p] || '')}</span><small class="dim">en este PC</small></span><span class="mr">Vincular${I('chevron-right')}</span></button>`;
    return `<div class="accField meRow static">${lab}<span class="av"><span>Sin vincular</span></span><span class="mr"></span></div>`;
  }).join('');
  overlay(`<div class="kicker">${I('link')} Tu perfil de Playnido</div><h2>Tus cuentas vinculadas</h2>
    <p>Tus cuentas de PlayStation, Steam y Xbox salen en tu perfil de Playnido, y tus amigos las ven aunque uses otro PC. Tus sesiones se quedan en cada PC.</p>
    <div class="accForm meList">${rows}</div>
    <p class="info muted">La de Steam se vincula iniciando sesión en Steam en tu navegador: así se demuestra que es tuya y solo puede estar en tu cuenta. PlayStation y Xbox se vinculan solas al conectarlas, pero aún no se pueden verificar: otra cuenta de Playnido también podría ponerlas.</p>
    <div class="actions">${btn('Volver', 'meBack', 1, 'chevron-left')}</div>`);
  $('panel').classList.add('mePanel');
  const f = focus && $('panel').querySelector(`[data-act="${CSS.escape(focus)}"]`); f && f.focus();
}
// Amigos de plataforma que son también amigos de Playnido: frKey → id de Playnido
let pnLinkMap = new Map();
async function pnLinkUpdate() {
  const m = new Map();
  if (pnData && friends) for (const pf of pnData.friends) { const l = pf.status && pf.status.links; if (!l) continue;
    for (const f of friends) if (l[f.plat] && l[f.plat] === await pnHash(f.plat, f.id)) m.set(frKey(f), pf.id); }
  pnLinkMap = m;
}
// Dónde te falta agregarlo: las plataformas que tiene él y tienes tú conectadas, en las que no sale entre tus amigos
const PN_PN = { psn: 'PlayStation', steam: 'Steam', xbox: 'Xbox' }, PN_PI = { psn: 'ps', steam: 'steam', xbox: 'xbox' };
const pnTarget = (pf, p) => { const s = pf.status || {}; return p === 'psn' ? (s.names || {}).psn : (s.ids || {})[p]; };
function pnMissing(pf) {
  const l = (pf.status && pf.status.links) || {}, have = new Set([...pnLinkMap].filter(([, id]) => id === pf.id).map(([k]) => k.split(':')[1]));
  return ['psn', 'steam', 'xbox'].filter(p => l[p] && accounts[p] && friends && !have.has(p));
}
const PN_ON = 12 * 60e3;   // (conectado: ha dado señales en los últimos 12 minutos)
const pnHttps = u => typeof u === 'string' && /^https:\/\//.test(u) ? u : null;
const pnOnline = f => Date.now() - (f.seen || 0) < PN_ON;
const pnPlaying = f => pnOnline(f) && f.status && f.status.playing && f.status.playing.title ? f.status.playing : null;
const pnSorted = () => ((pnData && pnData.friends) || []).slice().sort((a, b) => (pnPlaying(b) ? 2 : pnOnline(b) ? 1 : 0) - (pnPlaying(a) ? 2 : pnOnline(a) ? 1 : 0) || (b.seen || 0) - (a.seen || 0) || a.name.localeCompare(b.name));
const pnFind = id => ((pnData && pnData.friends) || []).find(f => f.id === id);
const PN_ERR = { offline: 'No hay conexión con el servidor de Playnido. Inténtalo en un rato.', notfound: 'No hay nadie con ese código o usuario.', self: 'Ese eres tú.', code: 'Escribe su código (PN-1234-5678) o su usuario.', full: 'Ya tienes el máximo de amigos.', pending: 'Tienes demasiadas solicitudes sin contestar.', rate: 'Demasiados intentos seguidos. Espera un poco.', name: 'Escribe un nombre.',
  login: 'El usuario: de 3 a 16 letras o números, sin espacios (también valen . _ -).', pwshort: 'La contraseña tiene que tener al menos 8 caracteres.',
  taken: 'Ese usuario ya existe. Elige otro.', wrong: 'Correo o contraseña incorrectos.', key: 'No se ha podido cifrar la contraseña. Vuelve a probar.',
  nologin: 'Ponle antes usuario y contraseña a tu perfil: si no, no podrías volver a entrar.',
  email: 'Ese correo no vale. Escríbelo entero, por ejemplo: nombre@gmail.com.', gother: 'Esa no es la cuenta de Google de tu perfil.', reauth: 'Ha pasado demasiado tiempo. Vuelve a entrar con Google para cambiar el correo.', ticket: 'Ha pasado demasiado tiempo. Vuelve a probar con Google.', auth: 'Tu sesión ha caducado. Vuelve a entrar con tu correo y tu contraseña.',
  // (entrar con Google)
  denied: 'Has cancelado en el móvil. Si quieres, prueba otra vez.', expired: 'El código ha caducado. Pide otro.', glinked: 'Esa cuenta de Google ya está vinculada a otra cuenta de Playnido.',
  nogoogle: 'Esa cuenta de Google no está vinculada a ninguna cuenta de Playnido. Entra con tu correo y tu contraseña, y vincúlala desde tu perfil.',
  google_off: 'Entrar con Google aún no está disponible. Inténtalo más adelante.', google: 'Google no ha respondido bien. Prueba otra vez.', browser: 'No se ha podido abrir el navegador.',
  emailtaken: 'Ya hay una cuenta de Playnido con ese correo. Si es tuya, entra con él.',
  gemailtaken: 'Ya hay una cuenta de Playnido con el correo de esa cuenta de Google. Entra con tu correo y tu contraseña, y vincula Google desde tu perfil.',
  fixed: 'Tu usuario ya está elegido y no se puede cambiar.',
  plattaken: 'Esa cuenta ya está vinculada a otra cuenta de Playnido, que ha demostrado que es suya.', platother: 'Tu cuenta de Playnido ya tiene otra cuenta de esa plataforma. Desvincúlala antes.', plat: 'No se ha podido vincular.',
  verify: 'La cuenta de Steam se vincula iniciando sesión en Steam: pulsa «Vincular» en tus cuentas vinculadas.',
  oldneeded: 'Ha pasado demasiado tiempo desde que entraste con Google. Vuelve a entrar con Google para cambiarla.' };
const pnErr = r => { sound('error'); toast(PN_ERR[r.error] || 'No se ha podido. Inténtalo otra vez.'); };
// Lo que compartes: horas por plataforma, logros, a qué juegas y tus últimos juegos (solo imágenes de internet, nada de tu PC)
function pnStatus() {
  const list = unified(), hours = {};
  for (const e of list) for (const [p, v] of Object.entries(e.plats)) if (v > 0) hours[p] = (hours[p] || 0) + v;
  const al = achievements(), ts = accounts.psn && accounts.psn.trophySummary;
  const g = [...running].map(k => (lib() || []).find(x => x.key === k)).find(x => x && !x.noCount);
  // (jugando en PC: con su tienda; con la consola abierta en Playnido: la consola y su último juego)
  const cc = ceInfo && ceInfo.running ? String(ceInfo.console || ceInfo.consoleName || '') : '';
  const cp = /ps5/i.test(cc) ? 'ps5' : /ps4/i.test(cc) ? 'ps4' : /switch/i.test(cc) ? 'switch' : /xbox/i.test(cc) ? 'xbox' : null;
  const playing = g ? { title: g.title, img: pnHttps(g.hero) || pnHttps(g.tile), plat: 'pc', store: g.store }
    : cp && ceInfo.lastGame ? { title: ceInfo.lastGame, img: null, plat: cp } : null;
  const recent = list.filter(e => e.last).sort((a, b) => b.last - a.last).slice(0, 12).map(e => {
    const a = achFor(e)[0];
    const pg = e.pcKey && (lib() || []).find(x => x.key === e.pcKey);
    return { title: e.title, img: pnHttps(e.img), min: e.total || 0, last: e.last, plats: Object.keys(e.plats), store: pg ? pg.store : null, ach: a && a.total ? { cur: a.cur || 0, total: a.total, pct: a.pct || 0 } : null };
  });
  return { v: 1, links: pnMine.links, names: pnMine.names, ids: pnMine.ids, hours, ach: { cur: al.reduce((s, a) => s + (a.cur || 0), 0), games: al.length }, psn: ts ? { level: ts.level, earned: ts.earned || {} } : null, playing, recent };
}
// (el usuario: «que en la web se pueda ver nuestro progreso, trofeos y todos los juegos que tenemos») tu biblioteca resumida -cada juego: nombre,
// portada de internet, plataformas, horas, última vez, logros y trofeos-, para verla en la web con tu cuenta. Solo se sube si has entrado en
// la web (el servidor lo dice: me.web) y no lo has quitado en tu perfil; sin los juegos ocultos ni los «Sin que cuente». Nada de tu PC
function pnLibData() {
  const out = [], seen = new Set(), L = lib() || [];
  for (const e of unified()) {
    const pg = e.pcKey && L.find(x => x.key === e.pcKey);
    if (pg ? (pg.noCount || isHidden(pg.key)) : isHidden('cg:' + e.key)) continue;
    seen.add(norm(e.title));
    const a = achFor(e)[0], g = { n: e.title, p: Object.keys(e.plats), m: e.total || 0 };
    const img = pnHttps(e.img); if (img) g.i = img;
    if (e.last) g.l = e.last;
    if (a && a.total) g.a = [a.cur || 0, a.total];
    if (a && a.kind === 'psn' && a.earned) g.t = a.earned;
    if (pg && pg.store) g.s = pg.store;
    out.push(g);
  }
  // (los de PC aún sin horas -instalados o no-: también son tuyos)
  for (const x of L) {
    if (isApp(x) || x.noCount || isHidden(x.key) || seen.has(norm(x.title))) continue;
    seen.add(norm(x.title));
    const a = achFor({ title: x.title })[0], g = { n: x.title, p: ['pc'], m: 0 };
    const img = pnHttps(x.tile) || pnHttps(x.hero); if (img) g.i = img;
    if (a && a.total) g.a = [a.cur || 0, a.total];
    if (x.store) g.s = x.store;
    out.push(g);
  }
  // (el servidor acepta hasta 512 KB: si no cabe, sin las portadas de los que no tienen horas y, si aun así no, los primeros)
  let d = { v: 1, games: out };
  if (JSON.stringify(d).length > 480000) { for (const g of out) if (!g.m) delete g.i; while (out.length > 50 && JSON.stringify(d).length > 480000) out.splice(-Math.ceil(out.length / 10)); }
  return d;
}
function pnLibSend(now) {
  if (!(pnSt && pnSt.on && games && pnData && pnData.me && pnData.me.web) || prefs.webLib === false) return;
  if (!now && Date.now() - (pnLibSend.at || 0) < 5 * 60e3) return;
  pnLibSend.at = Date.now();
  api.pnLib(pnLibData()).catch(() => {});
}
// ---------- tus listas de juegos en tu cuenta (lib/pnserver.js: marksSync) ----------
// (11-12-2026, el usuario: «La cuenta que guarde también qué juegos tenemos puestos en pasados y todo eso y juegos que no tengo») las marcas
// Jugando, Pasados y No lo tengo van a tu cuenta de Playnido y salen igual en tus otros PC, también las de juegos que ese PC no tiene (con
// su título y su portada). En la cuenta, cada juego es tienda:id (sin «own:») o cg:u:<nombre> (consola); si aquí se juntó con otro del mismo
// nombre (el mismo juego en otra tienda), su marca lleva c: el de la cuenta. Por juego gana la más reciente; sin conexión, se sube al volver.
// mkA: las de tu cuenta como las tiene este PC; mkOffNow: «Tus listas en tu cuenta: No»
let mkA = null, mkLast = '', mkOffNow = false, mkSeq = 0;
const mkCid = (k, e) => (e && typeof e.c === 'string' && e.c) || mkCanon(k);
// (la portada, solo si es de internet -https- y no sale del id: las de Steam sí)
const mkImg = (cid, g) => /^steam:\d+$/.test(cid) ? undefined : pnHttps(g && (g.tile || g.img || g.hero)) || undefined;
// Dónde va en este PC una marca de tu cuenta: el mismo juego (instalado o no) o, si no está, uno con el mismo nombre (Jugando y Pasados son
// del juego, no de la tienda; No lo tengo es de esa copia); si tampoco, se queda con su id y sale en tus listas aunque no esté en este PC
function mkIndex() {
  const L = lib() || [], U = unified(), byT = new Map();
  for (const x of L) { const n = norm(x.title); if (n && (!byT.has(n) || (x.installed && !byT.get(n).inst))) byT.set(n, { k: x.key, inst: x.installed }); }
  for (const e of U) if (!e.pcKey) { const n = norm(e.title); if (n && !byT.has(n)) byT.set(n, { k: 'cg:' + e.key }); }
  return { keys: new Set(L.map(x => x.key)), cg: new Set(U.map(e => 'cg:' + e.key)), byT };
}
const mkDirect = (ix, cid) => cid.startsWith('cg:') ? (ix.cg.has(cid) ? cid : null) : ix.keys.has(cid) ? cid : ix.keys.has('own:' + cid) ? 'own:' + cid : null;
const mkByTitle = (ix, a) => { const n = a.s !== 'hidden' && norm(a.t), x = n && ix.byT.get(n); return x ? x.k : null; };
// Al poner o quitar una marca aquí: a tu cuenta (y a los demás juegos de la cuenta que aquí se juntaron con este, para que no vuelva la de antes)
function mkPush(key, cid, s, title, img) {
  if (!pnSt || !pnSt.on || mkOffNow) return;
  const set = [{ k: cid, s, t: title || '', i: s ? pnHttps(img) || mkImg(cid, gameByKey(key)) : undefined }];
  if (mkA && s !== 'hidden') { const ix = mkIndex(); for (const [c, a] of Object.entries(mkA)) if (c !== cid && a.s && a.s !== 'hidden' && !mkDirect(ix, c) && mkByTitle(ix, a) === key) set.push({ k: c, s, t: a.t || title || '', i: s ? a.i : undefined }); }
  mkSeq++;
  api.pnMarks({ set }).then(r => { if (r && r.marks) { mkA = r.marks; mkLast = JSON.stringify(r.marks); } }).catch(() => {});
}
// Subir lo pendiente, traer lo nuevo y ponerlo aquí (me: lo que dice /v1/friends de ti: mk, cuándo cambió la última; mko, quitadas)
async function mkSync(me, force) {
  if (!pnSt || !pnSt.on) return;
  if (!lib()) { clearTimeout(mkSync.t); mkSync.t = setTimeout(() => mkSync(me, force), 10e3); return; }   // (aún buscando tus juegos)
  const seq = mkSeq;
  const local = Object.entries(marks()).filter(([, e]) => e.s).map(([k, e]) => { const c = mkCid(k, e); return { k: c, s: e.s, t: e.t || '', i: e.i || mkImg(c, gameByKey(k)) }; });
  const r = await api.pnMarks({ mk: me && typeof me.mk === 'number' ? me.mk : undefined, mko: !!(me && me.mko), local, force: !!force });
  if (!r || r.on === false) { mkA = null; mkLast = ''; return; }
  if (r.off) { mkOffNow = true; mkA = null; mkLast = ''; return; }
  mkOffNow = false;
  if (!r.marks || seq !== mkSeq) return;   // (si has cambiado una mientras tanto, se pone en la próxima)
  const j = JSON.stringify(r.marks); if (j === mkLast) return;
  mkLast = j; mkA = r.marks;
  await mkApply();
}
async function mkApply() {
  if (!mkA || !lib()) return;
  const ix = mkIndex(), cur = marks(), next = {}, direct = new Set(), byU = new Map(), rest = [];
  for (const [k, e] of Object.entries(cur)) if (!mkA[mkCid(k, e)]) next[k] = e;   // (las de aquí que tu cuenta aún no tiene: se subirán)
  const put = (lk, cid, a) => { next[lk] = { s: a.s, t: a.t || (cur[lk] && cur[lk].t) || cid, ...(mkCanon(lk) !== cid ? { c: cid } : {}), ...(a.i ? { i: a.i } : {}) }; };
  for (const [cid, a] of Object.entries(mkA)) { if (!a.s) continue; const lk = mkDirect(ix, cid); if (lk) { put(lk, cid, a); direct.add(lk); } else rest.push([cid, a]); }
  for (const [cid, a] of rest) {
    const lk = mkByTitle(ix, a);
    if (lk && (direct.has(lk) || (byU.has(lk) && byU.get(lk) >= a.u))) continue;   // (ese juego ya tiene su propia marca, o una más reciente)
    if (lk) byU.set(lk, a.u);
    put(lk || cid, cid, a);
  }
  const was = prefs.marks || {}, same = (prefs.hidden || []).length === 0 && Object.keys(was).length === Object.keys(next).length &&
    Object.entries(next).every(([k, e]) => was[k] && ['s', 't', 'c', 'i'].every(f => (was[k][f] || '') === (e[f] || '')));
  if (same) return;
  prefs = await api.prefs({ marks: next, hidden: [] });
  if (['juegos', 'consola', 'ajustes'].includes(tab)) render();
}
// (la política de privacidad promete avisar en la app de los cambios importantes) una sola vez, a quien tiene cuenta de Playnido. Si cambia
// otra vez, se sube POLICY_V con la fecha nueva y el texto
const POLICY_V = '2026-12-11';   // (b: entrar con el correo y el usuario fijo, Playnido 1.0.2; c: cuentas vinculadas y tu cuenta en la web, 1.0.3; 2026-12-11: tus listas de juegos en la cuenta)
function policyNotice() {
  if (!pnSt || !pnSt.on || running.size || $('ov').classList.contains('show')) return false;
  let seen = ''; try { seen = localStorage.getItem('pnPolicy') || ''; } catch {}
  if (seen >= POLICY_V) return false;
  try { localStorage.setItem('pnPolicy', POLICY_V); } catch {}
  const old = seen < '2026-12-10b', oldC = seen < '2026-12-10c';   // (lo de la 1.0.2 y lo de la 1.0.3, solo a quien no lo vio)
  overlay(`<div class="kicker">${I('shield-check')} Privacidad</div><h2>Cambios en tu cuenta</h2>
    ${old ? `<p>Ahora entras con tu correo electrónico y tu contraseña, o con Google. Tu usuario es lo que ven tus amigos y ya no se cambia.</p>
    <p>Tu correo solo se usa para escribirte sobre tu cuenta y, si lo pides, para las novedades de Playnido. Tus amigos no lo ven.</p>` : ''}
    ${oldC ? `<p>Tus cuentas de PlayStation, Steam y Xbox conectadas en Playnido se vinculan a tu cuenta de Playnido, y cada una solo puede estar en una cuenta.</p>
    <p>También puedes ver tu cuenta en la web de Playnido. Si entras allí, tu app sube un resumen de tu biblioteca para que lo veas (solo tú). Se puede quitar en tu perfil.</p>` : ''}
    <p>Tus listas de juegos (Jugando, Pasados y No lo tengo) se guardan en tu cuenta para que salgan igual en todos tus PC. Solo las ves tú y se puede quitar en tu perfil.</p>
    <div class="actions">${btn('Entendido', 'close', 1, 'check')}${btn('Ver la privacidad', 'openDoc|privacy', 0, 'file-text')}</div>`);
  return true;
}
// (el usuario: «no podría mandar correos a la gente si no ponen uno») las cuentas de antes del correo: se les pide una vez cada vez que se abre
// Playnido, sin interrumpir (solo si no hay nada abierto ni un juego en marcha); «Ahora no» lo deja 7 días
function emAsk() {
  if (emAsk.done || !pnSt || !pnSt.on || pnSt.email !== '' || running.size || $('ov').classList.contains('show')) return false;
  let later = 0; try { later = +localStorage.getItem('pnEmLater') || 0; } catch {}
  if (Date.now() < later) return false;
  emAsk.done = true;
  overlay(`<div class="kicker">${I('mail')} Tu cuenta de Playnido</div><h2>Añade tu correo electrónico</h2>
    <p>Así podremos avisarte de lo importante de tu cuenta. Tus amigos no lo ven, y las novedades solo te llegan si las pides.</p>
    <div class="actions">${btn('Poner mi correo', 'meEmail|ask', 1, 'mail')}${btn('Ahora no', 'meEmLater', 0, 'x')}</div>`);
  return true;
}
// (el usuario: «en Play y así el usuario es lo que se ve y no se puede cambiar») las cuentas que aún no tienen usuario (las de Google de antes)
function userAsk() {
  if (userAsk.done || !pnSt || !pnSt.on || pnSt.login || running.size || $('ov').classList.contains('show')) return false;
  userAsk.done = true;
  overlay(`<div class="kicker">${I('user-round-plus')} Tu cuenta de Playnido</div><h2>Elige tu usuario</h2>
    <p>Es lo que verán tus amigos en Playnido, como en las consolas. Elígelo bien: después no se puede cambiar.</p>
    <div class="actions">${btn('Elegir mi usuario', 'meAcc|user', 1, 'keyboard')}${btn('Ahora no', 'close', 0, 'x')}</div>`);
  return true;
}
async function pnLoad() {
  clearTimeout(pnTimer);
  try {
    if (!pnSt) pnSt = await api.pnState();
    if (pnSt.on) {
      if (!pnMine.t || Date.now() - pnMine.t > 60e3) await pnMineLoad();   // (cada minuto como mucho: por si conectas una cuenta)
      if (games) api.pnSync(pnStatus());
      pnLibSend();
      const r = await api.pnList();
      if (r && r.error === 'offline') { pnOffline = true; if (!pnData) { const c = pnCacheLoad(); if (c) { pnData = c.r; pnData.cachedAt = c.t; await pnLinkUpdate(); } } }
      if (r && !r.error) {
        pnOffline = false; pnCacheSave(r);
        mkSync(r.me).catch(() => {});   // (tus listas de juegos en la cuenta: solo se piden si hay algo nuevo -r.me.mk-)
        if (typeof r.gon === 'boolean') pnSt.gon = r.gon;
        if (r.me && typeof r.me.google === 'boolean' && pnSt.google !== r.me.google) { pnSt.google = r.me.google; if (!r.me.google) pnSt.gmail = ''; }
        // (tu usuario y si tienes contraseña, como los dice el servidor: tras elegirlo en otro PC, o las cuentas de antes de la 1.0.2)
        if (r.me && typeof r.me.haspw === 'boolean') {
          const ch = pnSt.name !== r.me.name || pnSt.login !== (r.me.login || '');
          pnSt.haspw = r.me.haspw; pnSt.login = r.me.login || ''; if (r.me.name) pnSt.name = r.me.name;
          if (ch) meChip();
        }
        if (r.me && r.me.plats && typeof r.me.plats === 'object') { pnPlats = r.me.plats; await pnPlatSync(); }
        if (r.me && typeof r.me.email === 'string') { pnSt.email = r.me.email; pnSt.eok = !!r.me.eok; pnSt.news = !!r.me.news; if (!policyNotice() && !userAsk() && !emAsk()) platAsk(); }
        // (aviso cuando un amigo de Playnido se pone a jugar, como con los de PlayStation y Steam)
        const now = new Map(r.friends.filter(pnPlaying).map(f => [f.id, pnPlaying(f).title]));
        const antes = pnData; pnData = r; await pnLinkUpdate();
        if (pnPrevPlay && prefs.frNotif !== false) for (const [id, t] of now) if (pnPrevPlay.get(id) !== t && !frMuted('pn:' + id)) {
          const nk = 'pn:' + id + '|' + norm(t); if (Date.now() - (frNotified[nk] || 0) < 4 * 3600e3) continue; frNotified[nk] = Date.now();
          const f = r.friends.find(x => x.id === id); api.notify({ name: f.name, game: t, where: pnWhere(pnPlaying(f)) || 'Playnido', icon: pnPic(f) }); sound('select');
        }
        const newIn = antes && r.incoming.find(x => !(antes.incoming || []).some(y => y.id === x.id));   // (antes: lo de la vez anterior; con lo nuevo ya puesto no salía nunca)
        const newPg = pnPrevPlay && (r.pings || []).find(x => !(pnLoad.seenPg || []).includes(x.from + x.plat)); pnLoad.seenPg = (r.pings || []).map(x => x.from + x.plat);
        if (newPg) { const f = r.friends.find(x => x.id === newPg.from); if (f) { sound('select'); toast(`${f.name} te ha enviado solicitud en ${PN_PN[newPg.plat]}`); } }
        pnPrevPlay = now;
        if (newIn) { sound('select'); toast(`${newIn.name} quiere ser tu amigo en Playnido`); }
      } else if (r && r.status === 401) { pnSt = await api.pnState(); pnData = null; meChip(); }   // (sesión cerrada desde otro PC o contraseña cambiada)
      if (tab === 'amigos' && frSrc === 'pn' && !$('ov').classList.contains('show')) render();
    }
  } catch {}
  // (cada 2 minutos con Playnido a la vista; si no, cada 10: para que el servidor gratuito dé para mucha gente)
  pnTimer = setTimeout(pnLoad, document.visibilityState === 'visible' ? 120e3 : 600e3);
}
setTimeout(pnLoad, 5000);
const pnSyncSoon = () => { clearTimeout(pnSyncSoon.t); pnSyncSoon.t = setTimeout(() => { if (pnSt && pnSt.on && games) api.pnSync(pnStatus()); }, 3000); };
const swTile = (k, act, on, o) => tile(k, act, { wide: 1, grad: on ? 'linear-gradient(135deg,#1d3f7a,#4a7ce0)' : 'linear-gradient(135deg,#141822,#2a3142)', cls: on ? 'on' : '', ...o });
// Avatar de un amigo de Playnido: su inicial sobre un degradado de un color propio (sale de su id: siempre el mismo)
const pnPic = f => PNAV.url(PNAV.profile(f?.avatar,f?.name));
// Dónde juega: la tienda de PC (Steam, Epic…) o la consola; con su icono
const pnWhere = p => p.plat === 'pc' ? (PI[p.store] ? PI[p.store][1] : 'PC') : PLAT[p.plat] ? PLAT[p.plat].n : '';
const pnRecIcons = r => platIcons([...(r.store ? [r.store] : []), ...(r.plats || []).filter(x => x !== 'pc')]).map(platIco).join('');
// Ficha de un amigo de Playnido: el avatar redondo en el centro, el nombre y el estado debajo; jugando, el arte del juego de fondo
function friendRow(k, f, o = {}) {
  const avatar = o.icon ? I(o.icon) : `<img src="${esc(o.avatar || pnPic(f))}" alt="" loading="lazy">`;
  return `<button class="friendRow f ${o.cls || ''}" data-k="${esc(k)}" data-act="${esc(o.act || 'focusHero')}">
    <span class="pav">${avatar}${o.icon ? '' : '<i></i>'}</span>
    <span class="friendLabel"><b ${o.icon ? '' : 'data-noi18n'}>${esc(f.name)}</b>
    <small>${o.cls === 'play' ? I('play') : ''}<span>${esc(o.sub || '')}</span></small></span>
    <span class="friendNetwork">${o.brand || I(o.cls === 'req' ? 'user-round-plus' : 'chevron-right')}</span></button>`;
}
function friendPrompt(k, name, sub, icon, act = 'focusHero') {
  return friendRow(k, { name }, { cls: 'prompt', sub, icon, act });
}
function friendProfile(f, { network, label, art, state, status, game, device, actions, extra = '' }) {
  const brand = network ? B(FR_BR[network]) : I('users');
  return `<div class="friendPage" data-network="${esc(network || 'pn')}">
    <div class="friendBanner" ${art ? `style="background-image:${esc(cssUrl(art))}"` : ''}>
      ${art ? '' : `<div class="friendStamp">${brand}</div>`}
      <div class="frHead networkHead">
        <img class="frAv" src="${esc(network ? platformPic(f) : pnPic(f))}" alt="">
        <div><div class="kicker">${brand}${esc(label)}</div><h1 data-noi18n>${esc(f.name)}</h1></div>
      </div>
    </div>
    <div class="friendBody">
      <div class="frSt ${state}"><i></i><span>${esc(status)}</span>${device ? `<span class="friendDevice">${esc(device)}</span>` : ''}</div>
      ${game ? `<h2 data-noi18n>${esc(game)}</h2>` : ''}
      <div class="actions friendActions">${actions}</div>${extra}
    </div></div>`;
}
function friendAlerts(k) {
  const muted = frMuted(k);
  return btn(muted ? 'Avisos: desactivados' : 'Avisos: activados', 'frMute|' + k, 0, muted ? 'volume-x' : 'volume-2');
}
function friendsBar() {
  const chip = (act, label, on, ico, extra = '') =>
    `<button class="chip f ${on ? 'on' : ''}" data-act="${act}" title="${esc(label)}" aria-label="${esc(label)}"${act.includes('|') ? ` aria-pressed="${on}"` : ''}>${ico}<span class="cl">${esc(label)}</span>${extra}</button>`;
  const count = n => `<span class="cnt">${n}</span>`;
  const n = pnData?.friends.length || 0, inc = pnData?.incoming.length || 0;
  const pn = chip('frSrc|pn', 'Playnido', frSrc === 'pn', I('users'), (n ? count(n) : '') + (inc ? `<span class="inviteCount">+${inc}</span>` : ''));
  const ps = FR_PLATS.filter(p => friends?.some(x => x.plat === p) || (p === 'switch' && accounts.nsf));
  const plat = ps.length === 1 ? [] : [chip('frTab|all', ps.length ? 'Todos' : 'Otras plataformas', frSrc === 'plat' && (!ps.length || frPlat === 'all'), I('layout-grid'))];
  for (const p of ps) {
    plat.push(chip('frTab|' + p, FR_PN[p], frSrc === 'plat' && (frPlat === p || ps.length === 1),
      B(FR_BR[p]) || I('gamepad-2'), count((friends || []).filter(x => x.plat === p).length)));
  }
  let end = '';
  if (frSrc === 'pn') {
    if (pnOffline) end += `<span class="offTag">${I('wifi-off')}Sin conexión</span>`;
    if (pnSt?.on) end += chip('pnAdd', 'Añadir amigo', false, I('user-round-plus')) + chip('pnMe', 'Tu código', false, I('key'), pnSt.code ? `<span class="cnt code" data-noi18n>${esc(pnSt.code)}</span>` : '');
  } else if (accounts.nsf && loadFriends.nsfErr) {
    end = chip('frRetry','Reintentar Switch',false,I('refresh-cw'));
  }
  return subLt(`<span class="chipGrp">${pn}</span><span class="chipSep"></span><span class="chipGrp">${plat.join('')}</span>`) +
    (end ? `<span class="chipGrp end">${end}</span>` : '');
}
function pnRail() {
  if (!pnSt) return friendPrompt('_load', 'Cargando…', '', 'refresh-cw', 'noop');
  if (!pnSt.ready) return friendPrompt('pn:_soon', 'Amigos de Playnido', 'Muy pronto', 'users');
  if (!pnSt.on) return friendPrompt('pn:_on', 'Crear mi perfil', 'Amigos de Playnido', 'user-round-plus');
  if (!pnData) return pnOffline ? friendPrompt('pn:_off', 'Sin conexión', 'Amigos de Playnido', 'wifi-off') :
    friendPrompt('_load', 'Buscando a tus amigos…', '', 'refresh-cw', 'noop');
  const pg = pnPingsList();
  let h = pg.length ? friendPrompt('pn:_pings','Avisos',pg.length === 1 ? `${pg[0].f.name} · ${PN_PN[pg[0].plat]}` : `${pg.length} solicitudes`, 'bell','pnPings') : '';
  h += pnData.incoming.map(r => friendRow('pn:in:' + r.id, r, { cls: 'req', sub: 'Quiere ser tu amigo' })).join('');
  h += pnSorted().map(f => {
    const p = pnPlaying(f);
    return friendRow('pn:f:' + f.id, f, { cls:p ? 'play' : pnOnline(f) ? 'on' : '', sub:p ? p.title : pnOnline(f) ? 'Conectado' : 'Desconectado' });
  }).join('');
  h += pnData.outgoing.map(r => friendRow('pn:out:' + r.id, r, { sub: 'Solicitud enviada' })).join('');
  if (!pnData.friends.length && !pnData.incoming.length) h = friendPrompt('pn:_first', 'Añade a tu primer amigo', 'Con su usuario o su código de Playnido', 'user-round-plus', 'pnAdd') + h;
  return h;
}
// Los avisos que valen: de un amigo de Playnido, y en una plataforma en la que aún no lo tienes (si ya sí, se borra solo)
function pnPingsList() {
  if (!pnData || !pnData.pings) return [];
  const out = [];
  for (const p of pnData.pings) { const f = pnData.friends.find(x => x.id === p.from); if (!f) continue;
    if (friends && accounts[p.plat] && !pnMissing(f).includes(p.plat) && (f.status && f.status.links || {})[p.plat]) { api.pnPingClear(p.from, p.plat); continue; }
    out.push({ ...p, f }); }
  return out;
}
function pnPings() {
  const pg = pnPingsList(); if (!pg.length) return;
  overlay(`<h2>Avisos</h2><div class="pgList">${pg.map(p => `<div class="pgRow"><img src="${esc(pnPic(p.f))}" alt=""><div>${platIco(PN_PI[p.plat])}<span>${esc(p.f.name)} te ha enviado solicitud en ${PN_PN[p.plat]}</span></div>
    ${btn('Aceptar', 'pnAcc|' + p.f.id + '|' + p.plat, 1, 'check')}${btn('Descartar', 'pnPingNo|' + p.f.id + '|' + p.plat, 0, 'x')}</div>`).join('')}</div>
    <p class="hint">Al aceptar, Playnido te lleva a la plataforma para que lo confirmes tú.</p>`);
}
// ---------- Creador de avatares (las piezas y el dibujo, en avatar.js) ----------
// (el usuario: «mejora lo de personalización del avatar, que parece de IA») Como el editor de una consola: el avatar en grande en su
// escenario, las partes en una columna, cada parte con sus pestañas (forma / color), cada opción con su nombre, paletas pensadas para
// cada cosa (pieles reales, pelo natural y de fantasía…) y una barra de luz para afinar el color. Al pasar por una opción ya se ve puesta.
const AV_N = {
  head: ['Redonda', 'Ovalada', 'Cuadrada', 'Ancha', 'Corazón', 'Diamante', 'Afinada'],
  mark: ['Nada', 'Colorete', 'Pecas', 'Cicatriz', 'Lunar', 'Pintura', 'Estrellas', 'Tirita', 'Pecas en la nariz'],
  lip: ['Natural','Cereza','Ciruela','Melocotón','Canela','Mora','Rosa','Carmín'],
  eyes: ['Almendrados', 'Grandes', 'Felices', 'Dormilones', 'Guiño', 'Anime', 'Enfadados', 'Estrellas', 'Corazones', 'Cerrados', 'Píxel', 'Pestañas', 'Decididos', 'Cansados'],
  eyeS: ['Pequeños', 'Normales', 'Grandes'], eyeD: ['Juntos', 'Normal', 'Separados'],
  eyeY: ['Muy arriba', 'Arriba', 'En su sitio', 'Abajo', 'Muy abajo'], mouthY: ['Muy arriba', 'Arriba', 'En su sitio', 'Abajo', 'Muy abajo'],
  brows: ['Sin cejas', 'Rectas', 'Arqueadas', 'Enfadadas', 'Preocupadas', 'Gruesas', 'Una arriba', 'Con corte', 'Finas'],
  nose: ['Sin nariz', 'Botón', 'Perfil', 'Redonda', 'Pequeña', 'Recta', 'Ancha'],
  mouth: ['Sonrisa', 'Dientes', 'Sorpresa', 'Seria', 'Pícara', 'Lengua', 'Triste', 'Gatuna', 'Carcajada', 'Apretada', 'Colmillos', 'Nerviosa', 'Silbando', 'Contenta'],
  hair: ['Calvo', 'Corto', 'Rapado', 'De punta', 'Raya al lado', 'Rizos', 'Afro', 'Moño', 'Melena', 'Coleta', 'Cresta', 'Media melena', 'Flequillo', 'Coletas', 'Despeinado', 'Muy largo', 'Tupé', 'Mullet', 'Bob', 'Trenzas', 'Moños', 'Rapado a los lados', 'Corte degradado', 'Cortinilla', 'Corte lobo', 'Rastas', 'Moño alto', 'Coleta alta', 'Pixie', 'Ondas largas', 'Twists', 'Bob con flequillo', 'Flequillo al viento', 'Ondas abiertas', 'Rizo corto', 'Raya al medio', 'Tupé alto', 'Bob recto', 'Trenzas largas', 'Asimétrico', 'Ondas cortas', 'Dos rodetes', 'Rizos con volumen', 'Melena ondulada', 'Moño deportivo', 'Pixie largo'],
  hairM: ['Sin mechas', 'Una mecha', 'Mechas delante'],
  beard: ['Sin barba', 'Sombra', 'Bigote', 'Perilla', 'Barba', 'Patillas', 'Bigotón', 'Barba larga'],
  hat: ['Nada', 'Gorra', 'Gorro', 'Cascos', 'Corona', 'Cinta', 'Orejas de gato', 'Cuernos', 'Aureola', 'Mago', 'Pañuelo', 'Sombrero', 'Gorra al revés', 'Flor', 'Diadema', 'Gorro de pescador', 'Gorro beanie', 'Pinzas'],
  glass: ['Sin gafas', 'Redondas', 'Cuadradas', 'De sol', 'Visera', 'Corazón', 'Parche', 'Monóculo', 'De pasta', 'Mariposa', 'Hexagonales', 'Aviador'],
  top: ['Camiseta', 'Sudadera', 'Camisa', 'Cuello de pico', 'Jersey', 'Chaqueta', 'Con dibujo', 'Peto', 'De equipo', 'Cuello alto', 'Tirantes', 'Universitaria', 'Bicolor', 'Bomber', 'Deportiva', 'Cazadora', 'Cortavientos', 'Punto', 'Chándal'],
  build: ['Delgado', 'Normal', 'Ancho'],
  acc: ['Nada', 'Bufanda', 'Pajarita', 'Collar', 'Cascos al cuello', 'Pañuelo', 'Mochila'],
  ear: ['Sin pendientes', 'Botón', 'Aros', 'Colgantes'], earS: ['Normales', 'Pequeñas', 'De elfo', 'Grandes'],
  blush: ['Sin colorete', 'Con colorete'],
  bgP: ['Liso', 'Círculo', 'Lunares', 'Rayas', 'Ondas', 'Horizonte', 'Cuadros', 'Confeti', 'Trama', 'Órbita', 'Diagonal', 'Ola', 'Arco', 'Cumbres', 'Ciudad', 'Neón', 'Planetas'],
  pose: ['De frente','Hacia la izquierda','Hacia la derecha','Mira a la izquierda','Mira a la derecha'],
  tilt: ['Muy ladeada', 'Ladeada', 'Recta', 'Ladeada', 'Muy ladeada'],
};
// Paletas: cada cosa con sus colores
const AV_PALS = {
  skin: ['ffe7d6', 'fcd5b8', 'f2c7a5', 'e8b088', 'd39a6e', 'c08456', 'a86d42', '8d5532', '6e4126', '4f2e1a', '9be3a6', '9cc7ff', 'c9a6ff', 'ff9db0', 'b0b8c4', 'ffe066'],
  hair: ['1a1614', '2e221b', '4a3324', '6b4426', '8e5a2e', 'b07a3c', 'd9b26a', 'f0dca6', 'c9c4bc', 'f4f1ea', 'e04848', 'ff7ac0', '9b5de5', '4a7ce0', '20b2c8', '2fbf8f'],
  eye: ['5a3a22', '8a6234', '3f7d4a', '3b7bd9', '6f8aa0', '7c4fd0', 'd23a3a', 'e0a020'],
  // (colores de lápiz y de cartel, menos chillones: los de antes eran los típicos de una IA)
  any: ['f4efe6', 'd9cfbf', '8f8a82', '45434a', '24232a', 'c8453c', 'e3784d', 'eba13a', 'e9cf6b', '9cb86a', '4f9573', '4f9fa3', '4d79a8', '33507a', '6d5a9c', 'a95f8c', 'e7a5a0', 'a8754a'],
};
// Cada combinación modifica solo su grupo, sin añadir campos al perfil guardado.
const AV_SETS = {
  outfits: [
    ['Viaje',15,'665044','ffda9d',0,'38527e',0,'e7b378'],['Montaña',16,'295272','fff3d4',0,'245549',0,'e49764'],
    ['Punto',17,'6c394b','e9c485',0,'907352',0,'751439'],['Entreno',18,'144758','f28877',0,'777777',0,'fff3d4'],
    ['Baloncesto',11,'273653','f4e4cc',0,'283453',0,'f0ce84'],['Circuito',14,'145450','5dd6bf',0,'35214e',0,'f2d074'],['Atardecer',12,'753744','ee946b',0,'224955',0,'e39278'],
    ['Campus', 5,'223759','f3dfb2',0,'223759',0,'223759'],
    ['Pista', 8,'a93132','fff2da',1,'a93132',0,'a93132'],
    ['Estudio', 9,'252931','d8cfbf',0,'252931',4,'df893d'],
    ['Puerto', 4,'edede2','234565',16,'c43e29',0,'234565'],
    ['Bosque', 1,'245449','c9d6a5',15,'c5ae79',0,'245449'],
    ['Taller', 7,'e5cc96','344e77',5,'953f35',0,'344e77'],
    ['Terraza', 2,'f8ece0','593e30',0,'593e30',3,'d3a647'],
    ['Invierno', 5,'4b5e71','dde2df',2,'253c5a',1,'c45d34'],
    ['Directo', 1,'665592','e3cad7',3,'302b3a',0,'665592']
  ].map(([label,top,topC,top2,hat,hatC,acc,accC]) => [label,{top,topC,top2,hat,hatC,acc,accC}]),
  faces: [
    ['Tranquilo',1,2,0,0],['De buen humor',2,2,8,1],['Guiño',4,6,4,0],
    ['Concentrado',12,3,3,0],['Sorpresa',1,4,2,0],['Soñoliento',3,1,3,0],
    ['Pícaro',12,6,4,0],['Sonrisa',11,2,1,1],['Sereno',9,2,0,0]
  ].map(([label,eyes,brows,mouth,blush]) => [label,{eyes,brows,mouth,blush}]),
  papers: [
    ['Cumbres',13,'174466','ffb375'],['Ciudad',14,'423a74','ed93a3'],['Neón',15,'18585a','ffca75'],['Planetas',16,'312450','f89675'],
    ['Marina',9,'075862','99dec1'],['Cobre',10,'e2754c','ffdb7b'],['Lavanda',12,'615098','e3bcd2'],['Arcilla',1,'b54734','efad75'],['Tinta',4,'182e43','3a6380'],['Oliva',3,'586342','8d995d'],
    ['Piscina',6,'387e83','76bfba'],['Arena',2,'e6c594','987453'],['Ciruela',8,'4a2a46','996686'],
    ['Sol',5,'f4b044','cd542f'],['Hielo',1,'8ea8ca','d7e5ef'],['Carbón',0,'303136','55555d']
  ].map(([label,bgP,bg,bg2]) => [label,{bgP,bg,bg2}])
};
const AV_CATS = [
  ['looks', 'Galería', 'palette', [['outfits','Conjuntos'],['faces','Expresiones'],['papers','Fondos']]],
  ['saved', 'Mis diseños', 'star', [['collection','En este equipo']]],
  ['cara', 'Cara', 'smile', [['head', 'Forma'], ['pose','Pose'], ['skin', 'Piel', 'skin'], ['earS', 'Orejas'], ['blush', 'Colorete'], ['mark', 'Marcas'], ['markC', 'Color de las marcas', 'any'], ['ear', 'Pendientes'], ['earC', 'Color de los pendientes', 'any']]],
  ['ojos', 'Ojos', 'eye', [['eyes', 'Ojos'], ['eyeC', 'Color', 'eye'], ['eyeS', 'Tamaño'], ['eyeD', 'Separación'], ['eyeY', 'Altura'], ['brows', 'Cejas']]],
  ['boca', 'Boca', 'message-circle', [['mouth', 'Boca'], ['mouthY', 'Altura'], ['nose', 'Nariz'], ['lip', 'Labios']]],
  ['pelo', 'Pelo', 'scissors', [['hair', 'Peinado'], ['hairC', 'Color', 'hair'], ['hairM', 'Mechas'], ['hairMC', 'Color de las mechas', 'hair'], ['beard', 'Barba'], ['beardC', 'Color de la barba', 'hair']]],
  ['ropa', 'Ropa', 'shirt', [['top', 'Prenda'], ['topC', 'Color', 'any'], ['top2', 'Detalles', 'any'], ['build', 'Cuerpo'], ['tilt', 'Postura'], ['acc', 'Cuello'], ['accC', 'Color del cuello', 'any']]],
  ['extras', 'Complementos', 'crown', [['hat', 'Cabeza'], ['hatC', 'Color', 'any'], ['glass', 'Gafas'], ['glassC', 'Color de las gafas', 'any']]],
  ['fondo', 'Fondo', 'image', [['bgP', 'Motivo'], ['bg', 'Color', 'any'], ['bg2', 'Segundo color', 'any']]],
];
let avEd = null;
// (las miniaturas, de cerca: la parte que se está cambiando)
const AV_VB = { pose:'12 10 176 176', lip:'64 103 72 45', hairM: '0 -7 200 125', eyes: '38 58 124 78', eyeS: '38 58 124 78', eyeD: '38 58 124 78', brows: '52 56 96 60', glass: '32 55 136 85', mouth: '64 96 72 45', nose: '68 84 64 40', beard: '30 72 140 88', hair: '0 -7 200 125', hat: '0 -34 200 125', head: '0 22 200 125', mark: '44 72 112 70', ear: '18 64 164 102', top: '0 80 200 125',
  eyeY: '36 44 128 80', mouthY: '40 60 120 75', earS: '10 40 180 112', blush: '44 72 112 70', build: '0 80 200 125', acc: '20 112 160 100', tilt: '0 10 200 125' };
function avOpen() {
  const cur = PNAV.profile(pnSt?.avatar,pnSt?.name);
  const shelf=localProfileKey('avatar.shelf');
  let saved=[];
  try {
    const data=JSON.parse(localStorage.getItem(shelf));
    if (Array.isArray(data)) saved=Array.from(new Set(data.filter(PNAV.valid).map(id=>PNAV.encode({...PNAV.decode(id),style:3})))).slice(0,24);
  } catch {}
  avEd = { o: { ...cur, style:3 }, cat: 'looks', sub: 0, undo: [], redo: [], shelf,saved };
  overlay('<div></div>', true); avRender();
}
const avIsCol = k => (PNAV.F.find(x => x[0] === k) || [])[1] === 'c';
// (09-12-2026, el usuario: «los avatares están bugueados y son invisibles») con gorra o gorro puesto, los peinados no se veían (todas las
// miniaturas iguales, el pelo tapado) y con gafas, los ojos tampoco. Mientras se cambia el pelo, sin lo de la cabeza; mientras se cambian
// los ojos, sin gafas (como en los editores de las consolas). Lo guardado sigue llevándolo
const avView = o => avEd && avEd.cat === 'pelo' && (AV_CATS.find(x => x[0] === 'pelo')[3][avEd.sub] || [])[0] !== 'beard' && (AV_CATS.find(x => x[0] === 'pelo')[3][avEd.sub] || [])[0] !== 'beardC' ? { ...o, hat: 0 }
  : avEd && avEd.cat === 'ojos' ? { ...o, glass: 0 } : o;
function avPanel() {
  const { o, cat } = avEd, c = AV_CATS.find(x => x[0] === cat), [k, , pal] = c[3][avEd.sub] || c[3][0];
  if (k==='collection') {
    const id=PNAV.encode(o), exists=avEd.saved.includes(id);
    return `<div class="avCollection"><div class="avShelf">${btn(exists?'Quitar de mis diseños':'Añadir este diseño','avPinHere',!exists,exists?'x':'plus')}<span>${avEd.saved.length} / 24</span></div>
      <p>Prueba un diseño con A. Pulsa «Guardar» cuando quieras usarlo en tu perfil.</p>
      <div class="avGridOpts">${avEd.saved.map((value,i)=>`<button class="avOpt f ${id===value?'on':''}" data-act="avRestore|${i}" aria-pressed="${id===value}">
        <span class="avTh"><img src="${PNAV.url(value)}" alt="" loading="lazy"></span><span class="avNm">Diseño ${i+1}</span></button>`).join('')}</div>
    </div>`;
  }
  if (AV_SETS[k]) {
    return '<div class="avGridOpts avLooks" style="--rows:'+Math.ceil(AV_SETS[k].length/4)+'">' + AV_SETS[k].map(([label, patch], i) => {
      const active = Object.entries(patch).every(([key,v]) => o[key] === v);
      return `<button class="avOpt f ${active ? 'on' : ''}" data-act="avLook|${k}|${i}" aria-pressed="${active}"><span class="avTh"><img src="${PNAV.url({...o,...patch})}" alt=""></span><span class="avNm">${label}</span></button>`;
    }).join('') + '</div>';
  }
  if (avIsCol(k)) {
    const sw = AV_PALS[pal].map(h => `<button class="avSw f ${o[k] === h ? 'on' : ''}" style="--c:#${h}" data-act="avSet|${k}|${h}"></button>`).join('');
    // la barra de luz: el color de ahora, de más oscuro a más claro
    const steps = [-.45, -.34, -.23, -.12, 0, .14, .28, .42, .56].map(a => a ? PNAV.shade(o[k], a).slice(1) : o[k]);
    const bar = steps.map((h, i) => `<button class="avLt f ${i === 4 ? 'on' : ''}" style="--c:#${h}" data-act="avSet|${k}|${h}"></button>`).join('');
    const mix = ['Rojo','Verde','Azul'].map((name,i) => {
      const n = parseInt(o[k].slice(i*2,i*2+2),16);
      const step = (d,icon) => `<button class="avStep f" data-act="avMix|${k}|${i}:${d}" aria-label="${name} ${d}">${I(icon)}</button>`;
      return `<div class="avChannel"><span>${name}</span>${step(-5,'minus')}<b>${n}</b>${step(5,'plus')}</div>`;
    }).join('');
    return `<div class="avSws">${sw}</div><div class="avMix">${mix}</div><div class="avHex"><i style="background:#${o[k]}"></i>#${o[k].toUpperCase()}</div><div class="avLtLab"><span>Más oscuro</span><span>Más claro</span></div><div class="avLts">${bar}</div>`;
  }
  const names = AV_N[k] || [];
  return `<div class="avGridOpts">${names.map((n, i) => `<button class="avOpt f ${o[k] === i ? 'on' : ''}" data-act="avSet|${k}|${i}">
    <span class="avTh"><img src="${PNAV.url(avView({ ...o, ...(k === 'hairM' && (!o.hair || o.hair === 2) ? { hair: 1 } : {}), [k]: i }), AV_VB[k])}" alt="" loading="lazy"></span><span class="avNm">${n}</span></button>`).join('')}</div>`;
}
function avRender(focus) {
  const { o, cat } = avEd, c = AV_CATS.find(x => x[0] === cat);
  const p = $('panel'); p.className = 'panel avPanel';
  p.innerHTML = `<div class="avEd">
    <div class="avStage"><div class="avHeading"></div><img class="avBig" src="${PNAV.url(avView(o))}" alt="Vista previa del avatar"><div class="avBadge"><img src="${PNAV.url(o)}" alt=""><span>${esc(pnSt?.name || 'Perfil')}</span><button class="avPin f" data-act="avPin" aria-pressed="${avEd.saved.includes(PNAV.encode(o))}" title="Mis diseños" aria-label="Mis diseños">${I('star')}</button></div>
      <div class="avBtns">${btn('Al azar', 'avRnd', 0, 'shuffle')}${[['avUndo','Deshacer','undo-2',avEd.undo],['avRedo','Rehacer','redo',avEd.redo]].map(([action,label,icon,list]) => `<button class="btn f avHist" data-act="${action}" title="${label}" aria-label="${label}" aria-disabled="${!list.length}">${I(icon)}</button>`).join('')}${btn('Guardar', 'avSave', 1, 'check')}</div></div>
    <div class="avCats">${AV_CATS.map(([k2, t, ic]) => `<button class="avCat f ${k2 === cat ? 'on' : ''}" data-act="avCat|${k2}">${I(ic)}<span>${t}</span></button>`).join('')}</div>
    <div class="avRight"><div class="avSubs">${c[3].map(([, t], i) => `<button class="avSub f ${i === avEd.sub ? 'on' : ''}" data-act="avSub|${i}">${t}</button>`).join('')}</div>
      <div class="avBody">${avPanel()}</div>
      <div class="avPadHints"><span><span class="lb">LB</span><span class="lb">RB</span> Parte</span><span><span class="lb">LT</span><span class="lb">RT</span> Pestaña</span><span><span class="g gx">X</span>Al azar</span><span><span class="g gy">Y</span>Deshacer</span><span><span class="lb">☰</span> Guardar</span><span><span class="g gb">B</span>Atrás</span></div></div></div>`;
  const f = focus && p.querySelector(`[data-act="${focus}"]`) || p.querySelector('.avBody .on') || p.querySelector(`[data-act="avCat|${cat}"]`);
  f && f.focus({ preventScroll: true }); f && f.scrollIntoView && f.closest('.avBody') && f.scrollIntoView({ block: 'nearest' });
  // al pasar por una opción, se ve puesta en el avatar grande (con A se queda). (addEventListener: «onfocusin» no existe y no hacía nada)
  p.firstElementChild.addEventListener('focusin', e => { const b = e.target.closest('[data-act^="avSet|"],[data-act^="avLook|"],[data-act^="avRestore|"]'), big = p.querySelector('.avBig'); if (!big) return;
    p.querySelector('.avHeading').textContent = b && !b.classList.contains('on') ? 'Vista previa' : '';
    if (!b) { big.src = PNAV.url(avView(avEd.o)); return; }
    const [action, k2, v2] = b.dataset.act.split('|');
    const change = action === 'avRestore'?PNAV.decode(avEd.saved[+k2]):action === 'avLook' ? AV_SETS[k2][v2][1] : { [k2]: avIsCol(k2) ? v2 : +v2 };
    big.src = PNAV.url(avView({ ...avEd.o, ...change })); });
}
function avAct(k, v, w) {
  if (k === 'avOpen') return closeOv(), avOpen();
  if (!avEd) return;
  const push = () => { avEd.redo.length = 0; avEd.undo.push({ ...avEd.o }); if (avEd.undo.length > 60) avEd.undo.shift(); };
  const a = [k, v, w].filter(x => x != null).join('|');
  if (k === 'avCat') { avEd.cat = v; avEd.sub = 0; return avRender('avCat|' + v); }
  if (k === 'avSub') { avEd.sub = +v; return avRender('avSub|' + v); }
  if(k==='avPin' || k==='avPinHere'){
    const id=PNAV.encode(avEd.o), removing=avEd.saved.includes(id);
    if (!removing && avEd.saved.length>=24) return toast('Quita un diseño antes de añadir otro.');
    const saved=removing?avEd.saved.filter(value=>value!==id):[id,...avEd.saved];
    try { localStorage.setItem(avEd.shelf,JSON.stringify(saved)); }
    catch {return toast('No se pudo guardar el diseño en este equipo.');}
    avEd.saved=saved;
    sound('toggle');toast(removing?'Diseño quitado de la colección':'Añadido a Mis diseños');
    return avRender(k);
  }
  if(k==='avRestore' && avEd.saved[+v]){
    if(PNAV.encode(avEd.o)!==avEd.saved[+v]) {push();avEd.o=PNAV.decode(avEd.saved[+v]);sound('toggle');}
    return avRender(a);
  }
  if (k === 'avMix' && avIsCol(v)) {
    const [i,step] = w.split(':').map(Number), hex = avEd.o[v];
    const value = Math.min(255, Math.max(0,parseInt(hex.slice(i*2,i*2+2),16) + step));
    const next = hex.slice(0,i*2) + value.toString(16).padStart(2,'0') + hex.slice(i*2+2);
    if (next !== hex) { push(); avEd.o[v] = next; }
    return avRender(a);
  }
  if (k === 'avLook' && AV_SETS[v]?.[w]) {
    const patch = AV_SETS[v][w][1];
    if (Object.entries(patch).some(([key,val]) => avEd.o[key] !== val)) { push(); Object.assign(avEd.o, patch); sound('toggle'); }
    return avRender(a);
  }
  if (k === 'avSet') {
    const value=avIsCol(v) && /^[0-9a-f]{6}$/.test(w) ? w : +w;
    if(avEd.o[v]!==value) { push(); avEd.o[v]=value; sound('toggle'); }
    return avRender(a);
  }
  if (k === 'avRnd') { push(); avEd.o = PNAV.random(); sound('toggle'); return avRender(document.activeElement && document.activeElement.closest('.avBody') ? null : 'avRnd'); }
  if (k === 'avUndo') { if (avEd.undo.length) { avEd.redo.push(avEd.o); avEd.o = avEd.undo.pop(); } return avRender('avUndo'); }
  if (k === 'avRedo') { if (avEd.redo.length) { avEd.undo.push(avEd.o); avEd.o = avEd.redo.pop(); } return avRender('avRedo'); }
  if (k === 'avSave') return (async () => { const ed = avEd; if (ed.busy) return; ed.busy = 1; const r = await api.pnAvatar(PNAV.encode(ed.o)).catch(() => ({ error: 'no' })); ed.busy = 0; if (r.error) return pnErr(r); if (avEd !== ed) return;
    avEd = null; closeOv(); sound('toggle'); toast('Avatar guardado'); pnSt = await api.pnState(); await pnLoad(); render(); })();
}
// ¿Está abierto el creador de avatar? Y sus botones del mando (LB/RB parte, LT/RT pestaña, X al azar, Y deshacer, Menú guardar)
const avOn = () => !!(avEd && $('ov').classList.contains('show') && $('panel').querySelector('.avEd'));
function avPad(ed) {
  if (ed(2)) return avAct('avRnd');
  if (ed(3)) { sound('back'); return avAct('avUndo'); }
  if (ed(9)) return avAct('avSave');
  if (ed(4) || ed(5)) { const n = AV_CATS.length, i = AV_CATS.findIndex(x => x[0] === avEd.cat); sound(ed(5) ? 'tabR' : 'tabL');
    avEd.cat = AV_CATS[(i + (ed(5) ? 1 : -1) + n) % n][0]; avEd.sub = 0; return avRender(); }
  if (ed(6) || ed(7)) { const c = AV_CATS.find(x => x[0] === avEd.cat), n = c[3].length; sound(ed(7) ? 'tabR' : 'tabL');
    avEd.sub = (avEd.sub + (ed(7) ? 1 : -1) + n) % n; return avRender(); }
}
function pnHero(k) {
  setBg(null, 'amigos');
  const steps = (a, b, c) => `<div class="steps"><div><b>1</b><span>${a}</span></div><div><b>2</b><span>${b}</span></div><div><b>3</b><span>${c}</span></div></div>`;
  if (k === 'pn:_soon') return `<div class="kicker">Amigos</div><h1>Amigos de Playnido</h1><p class="info">Agrega a tus amigos con un código y mira a qué juegan, sus horas y sus logros, de todas sus plataformas. Llega muy pronto.</p>`;
  if (k === 'pn:_pings') { const pg = pnPingsList(); return `<div class="kicker">Amigos de Playnido</div><h1>Avisos</h1><p class="info">${pg.map(p => `${esc(p.f.name)}: solicitud en ${PN_PN[p.plat]}`).join('<br>')}</p><div class="actions">${btn('Ver', 'pnPings', 1, 'bell')}</div>`; }
  if (k === 'pn:_off') return `<div class="kicker">Amigos de Playnido</div><h1>Sin conexión</h1><p class="info">Los amigos de Playnido necesitan internet. Todo lo demás de Playnido funciona igual: tus juegos, la consola, el progreso guardado y las apps instaladas.</p>`;
  if (k === 'pn:_on') return `<div class="kicker">Amigos de Playnido</div><h1>Tus amigos, en Playnido</h1>
    ${steps('Crea tu perfil en la web de Playnido', 'Comparte tu código', 'Mira a qué juegan, sus horas y sus logros')}
    <p class="info muted">Tus amigos verán tus horas, tus logros, a qué juegas y tus últimos juegos. No hace falta cuenta ni correo. Se guarda en el servidor de Playnido solo mientras lo tengas activado, y lo puedes borrar cuando quieras.</p>
    <div class="actions">${btn('Crear mi perfil', 'meOpen', 1, 'user-round-plus')}</div>`;
  if (k === 'pn:_first') return `<div class="kicker">Amigos de Playnido</div><h1>Añade a tu primer amigo</h1>
    ${steps('Pídele su usuario o su código (lo tiene arriba, en Tu código)', 'Escríbelo aquí', 'Cuando acepte, saldrá en esta fila')}
    <p class="info">Tu usuario es <b data-noi18n>${esc(pnSt.name)}</b> y tu código ${esc(pnSt.code)}: pásaselo para que te agregue él.</p><div class="actions">${btn('Escribir su usuario o código', 'pnAdd', 1, 'keyboard')}</div>`;
  const id = k.split(':')[2];
  if (k.startsWith('pn:in:')) { const r = pnData.incoming.find(x => x.id === id); if (!r) return '';
    return friendProfile(r, { label:'Solicitud de amistad', state:'req', status:'Quiere ser tu amigo en Playnido',
      extra:'<p class="info">Si aceptas, los dos veréis a qué jugáis, vuestras horas y vuestros logros.</p>',
      actions:btn('Aceptar', 'pnYes|' + id, 1, 'check') + btn('Rechazar', 'pnNo|' + id, 0, 'x') }); }
  if (k.startsWith('pn:out:')) { const r = pnData.outgoing.find(x => x.id === id); if (!r) return '';
    return friendProfile(r, { label:'Solicitud enviada', state:'', status:'Esperando a que acepte',
      actions:btn('Cancelar la solicitud', 'pnDel2|' + id, 0, 'x') }); }
  const f = pnFind(id); if (!f) return '';
  const s = f.status || {}, p = pnPlaying(f), on = pnOnline(f);
  if (p) trailer({ title:p.title });
  const status = p ? 'Jugando' : on ? 'Conectado' : f.seen ? 'Visto por última vez: ' + fmtDate(f.seen / 1000) : 'Desconectado';
  // Horas por plataforma en una sola barra de colores, con la leyenda debajo
  const rows = Object.entries(s.hours || {}).filter(([pl, v]) => PLAT[pl] && v > 0).sort((a, b) => b[1] - a[1]);
  const tot = rows.reduce((a, r) => a + r[1], 0);
  const stack = tot ? `<div class="stack">${rows.map(([pl, v]) => `<i style="flex:${v};background:${PLAT[pl].c}"></i>`).join('')}</div><div class="legend">${rows.slice(0, 5).map(([pl, v]) => `<span><i style="background:${PLAT[pl].c}"></i>${esc(PLAT[pl].n)} <b>${fmtH(v)}</b></span>`).join('')}</div>` : '';
  const ts = s.psn || {}, earned = ts.earned || {};
  const box = (v, l) => v ? `<div class="sbox"><b>${v}</b><span>${l}</span></div>` : '';
  const stats = `<div class="sboxes">${box(tot ? fmtH(tot) : '', 'jugadas en total')}${box(s.ach && s.ach.cur, 'logros')}${box(ts.level, 'nivel PlayStation')}${box(earned.platinum, 'platinos')}</div>`;
  const rec = (s.recent || []).filter(r => pnHttps(r.img)).slice(0, 5);
  const recent = rec.length ? `<div class="frRecent">${rec.map(r => `<div class="rc"><img src="${esc(r.img)}" alt="" loading="lazy"><span class="rpl">${pnRecIcons(r)}</span>${r.ach && r.ach.total ? `<i class="rp"><i style="width:${Math.min(100, r.ach.pct || 0)}%"></i></i>` : ''}<span>${r.min ? fmtH(r.min) : ''}</span></div>`).join('')}</div>` : '';
  const miss = pnMissing(f), nm = s.names || {};
  const missH = miss.length ? `<div class="frMiss"><span>No lo tienes agregado en</span>${miss.map(p => `<button class="mp f" data-act="pnSend|${esc(f.id)}|${p}">${platIco(PN_PI[p])}<b>${PN_PN[p]}</b>${nm[p] ? `<span>${esc(nm[p])}</span>` : ''}<em>${I('user-round-plus')}Enviar solicitud</em></button>`).join('')}</div>` : '';
  return friendProfile(f, {
    label:'Amigo de Playnido', art:p && pnHttps(p.img), state:p ? 'play' : on ? 'on' : '', status,
    game:p?.title, device:p && pnWhere(p),
    actions:btn('Ver sus últimos juegos', 'pnProg|' + id, 1, 'trophy') + friendAlerts('pn:' + id) + btn('Quitar amigo', 'pnDel|' + id, 0, 'trash-2'),
    extra:missH + (tot || s.ach?.cur || ts.level || earned.platinum || recent ? `<div class="frCols"><div>${stats}${stack}</div>${recent}</div>` : '')
  });
}
// Tu código (desde la barra de arriba): el código en grande, tu nombre y lo de desactivar
// (el usuario: «debería aparecer mi avatar y mi perfil para configurarlo en la esquina de arriba») tu perfil, siempre a mano
function meChipHtml() {
  const y = desk() ? '' : '<span class="g gy meY">Y</span>';
  if (!pnSt || !pnSt.on) return `<span class="meAv none">${I('user-round-plus')}</span><span class="meN">Crear perfil</span>${y}`;
  return `<img class="meAv" src="${esc(pnPic({ id: 'me', name: pnSt.name, avatar: pnSt.avatar }))}" alt=""><span class="meN">${esc(pnSt.name)}</span>${y}`;
}
function meChip() { const c = $('meChip'); if (!c) return; if (!pnSt && !meChip.asked) { meChip.asked = 1; api.pnState().then(s => { if (!pnSt) pnSt = s; meChip(); if (desk()) deskNav(); }).catch(() => {}); } const h = meChipHtml(); if (h !== meChip.h) { c.innerHTML = meChip.h = h; c.title = pnSt?.on ? pnSt.name : 'Crear perfil'; } c.hidden = desk(); }
let meWait = 0;
function meOpen() {
  if (pnSt && pnSt.on) return pnMe();
  // (el usuario: «que se abra en la app, formato como las apps, y que sea 100 % controlable con el mando», y «que cada uno tenga que crear una
  // cuenta con su contraseña, vinculada a su perfil, para que lo tenga bien protegido») todo aquí, sin la web
  overlay(`<div class="kicker">${I('user-round-plus')} Tu perfil de Playnido</div><h2>Tu cuenta de Playnido</h2>
    <p>Con tu cuenta tienes tu perfil: tu usuario, tu avatar y los amigos de Playnido (ves a qué juegan, sus horas y sus logros). Entras en ella con tu correo y tu contraseña desde cualquier PC.</p>
    ${steps3('Eliges tu usuario, tu correo y tu contraseña (o usas tu cuenta de Google)', 'Eliges tu avatar', 'Listo: ya puedes agregar amigos')}
    <div class="actions">${btn('Crear cuenta', 'meAcc|new', 1, 'user-round-plus')}${btn('Ya tengo cuenta', 'meAcc|login', 0, 'log-in')}${btn('Continuar con Google', 'gooLogin', 0, 'smartphone')}${btn('Ahora no', 'close', 0, 'x')}</div>
    <p class="info muted">Necesita internet solo para crearla o entrar. Sin conexión, Playnido funciona igual.</p>`);
}
// ---------- la cuenta: usuario y contraseña, todo con el mando ----------
// Cada dato es una fila: con A se escribe en el teclado en pantalla (la contraseña, con puntos) y con B se vuelve al formulario sin perder
// lo escrito. La contraseña no sale de este PC: Playnido la cifra (main) y al servidor solo llega eso.
let meForm = null;
// (user: tu usuario, lo que ven tus amigos, fijo. Se entra con el correo; las cuentas de antes del correo, con su usuario -login2: las que ya
// tienen correo pero la contraseña aún va con el usuario, una sola vez-)
const ME_FIELDS = {
  new: [['user', 'Usuario'], ['email', 'Correo electrónico'], ['pw', 'Contraseña'], ['pw2', 'Repite la contraseña']],
  login: [['email', 'Correo electrónico'], ['pw', 'Contraseña']],
  login2: [['email', 'Correo electrónico'], ['user', 'Usuario'], ['pw', 'Contraseña']],
  protect: [['user', 'Usuario'], ['email', 'Correo electrónico'], ['pw', 'Contraseña'], ['pw2', 'Repite la contraseña']],
  user: [['user', 'Usuario']],
  pass: [['old', 'Contraseña actual'], ['pw', 'Contraseña nueva'], ['pw2', 'Repite la nueva']],
  reset: [['pw', 'Contraseña nueva'], ['pw2', 'Repite la nueva']],
  email: [['email', 'Correo electrónico']],
  email2: [['email', 'Correo electrónico'], ['old', 'Contraseña actual']],
  gnew: [['user', 'Usuario']],
};
// (proteger un perfil que ya tiene correo: sin pedirlo otra vez)
const meFields = m => ME_FIELDS[m.mode].filter(([f]) => !(m.mode === 'protect' && f === 'email' && pnSt && pnSt.email));
const ME_PH = { user: 'Lo verán tus amigos', login: 'De 3 a 20 letras o números', email: 'Por ejemplo, nombre@gmail.com', pw: 'Mínimo 8 caracteres', pw2: 'La misma otra vez', name: 'Así te verán tus amigos', old: 'La que tienes ahora' };
const ME_KB = {
  user: ['Tu usuario', 'Es lo que verán tus amigos y no se puede cambiar. De 3 a 16 letras o números, sin espacios (también valen . _ -).'],
  login: ['Tu usuario', 'De 3 a 20 letras o números, sin espacios (también valen . _ -). Con él entras en tu perfil desde cualquier PC.'],
  pw: ['Contraseña', 'Mínimo 8 caracteres. Mejor si mezclas letras, números y algún signo.'],
  pw2: ['Repite la contraseña', 'La misma, para estar seguros de que está bien escrita.'],
  name: ['Tu nombre en Playnido', 'Así te verán tus amigos. Lo puedes cambiar cuando quieras.'],
  old: ['Contraseña actual', 'La que usas ahora para entrar.'],
  email: ['Tu correo electrónico', 'Para avisarte de lo importante de tu cuenta. Tus amigos no lo ven.'],
};
const ME_T = {
  new: ['Cuenta nueva', 'Crea tu cuenta', 'Tu usuario es lo que verán tus amigos y no se puede cambiar. Entras con tu correo y tu contraseña desde cualquier PC con Playnido.', 'Crear cuenta', 'user-round-plus'],
  login: ['Entrar', 'Entra en tu cuenta', 'Con tu correo y tu contraseña de Playnido: tu perfil, tu avatar y tus amigos, también en este PC.', 'Entrar', 'log-in'],
  login2: ['Entrar', 'Entra en tu cuenta', 'Tu cuenta es de antes: escribe también tu usuario. Solo hace falta esta vez; después entrarás solo con tu correo.', 'Entrar', 'log-in'],
  protect: ['Proteger tu perfil', 'Elige tu usuario y tu contraseña', 'Tu usuario será lo que vean tus amigos y no se puede cambiar. Entrarás con tu correo y tu contraseña. Tu código y tus amigos siguen igual.', 'Guardar', 'shield-check'],
  user: ['Tu cuenta', 'Elige tu usuario', 'Es lo que verán tus amigos en Playnido, como en las consolas. Elígelo bien: después no se puede cambiar.', 'Guardar', 'user-round-plus'],
  pass: ['Tu cuenta', 'Cambiar la contraseña', 'Al cambiarla, los demás PC en los que hayas entrado tendrán que volver a entrar.', 'Cambiar', 'key-round'],
  reset: ['Tu cuenta', 'Pon una contraseña nueva', 'Has entrado con Google: elige una contraseña nueva para tu cuenta.', 'Guardar', 'key-round'],
  email: ['Tu cuenta', 'Tu correo electrónico', 'Para avisarte de lo importante de tu cuenta y, solo si lo marcas, de las novedades de Playnido. Tus amigos no lo ven.', 'Guardar', 'mail'],
  email2: ['Tu cuenta', 'Tu correo electrónico', 'Para avisarte de lo importante de tu cuenta y, solo si lo marcas, de las novedades de Playnido.', 'Guardar', 'mail'],
  gnew: ['Cuenta nueva', 'Crea tu cuenta con Google', 'Elige tu usuario: es lo que verán tus amigos y no se puede cambiar. Entrarás con tu cuenta de Google, sin contraseña.', 'Crear cuenta', 'user-round-plus'],
};
const meSecret = f => f === 'pw' || f === 'pw2' || f === 'old';
const LOGIN_OK = l => /^[a-z0-9][a-z0-9._-]{2,19}$/.test(l || '');
const USER_OK = u => /^[A-Za-z0-9][A-Za-z0-9._-]{2,15}$/.test(u || '');
const ME_USER = ['new', 'protect', 'user', 'gnew'];   // (los formularios en los que se elige el usuario: «Libre» / «Ya existe»)
// (el usuario: «no podría mandar correos a la gente si no ponen uno») el correo, obligatorio al crear la cuenta; las novedades, aparte y sin marcar
const EMAIL_OK = e => !!e && e.length <= 120 && /^[^\s@<>"'(),;:\\[\]]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,24}$/.test(e);
const ME_NEWS = ['new', 'email', 'email2', 'gnew'];
const isEm = m => m.mode === 'email' || m.mode === 'email2';   // (los formularios con la casilla de las novedades)
function meFormOpen(mode, extra) { meForm = { mode, user: '', login: '', email: '', news: false, pw: '', pw2: '', old: '', name: '', err: '', free: null, busy: false, ...(extra || {}) }; meFormShow(); }
function meFormShow(focus) {
  const m = meForm; if (!m) return;
  const T = ME_T[m.mode], F = meFields(m);
  const val = f => { const v = m[f] || ''; return !v ? `<span class="av ph">${f === 'user' && m.mode === 'login2' ? 'El de tu cuenta' : ME_PH[f]}</span>` : `<span class="av">${meSecret(f) ? '•'.repeat(Math.min(v.length, 24)) : esc(v)}</span>`; };
  const mark = f => {
    if (f === 'user' && ME_USER.includes(m.mode) && m.user) return !USER_OK(m.user) ? `<span class="bad">${I('x')} No vale</span>` : m.free === true ? `<span class="ok">${I('check')} Libre</span>` : m.free === false ? `<span class="bad">${I('x')} Ya existe</span>` : '';
    if (f === 'pw' && m.pw && m.mode !== 'login' && m.mode !== 'login2') return m.pw.length >= 8 ? `<span class="ok">${I('check')}</span>` : `<span class="bad">${m.pw.length}/8</span>`;
    if (f === 'pw2' && m.pw2) return m.pw2 === m.pw ? `<span class="ok">${I('check')}</span>` : `<span class="bad">${I('x')} No coincide</span>`;
    if (f === 'email' && m.email && m.mode !== 'login' && m.mode !== 'login2') return EMAIL_OK(m.email) ? `<span class="ok">${I('check')}</span>` : `<span class="bad">${I('x')} No vale</span>`;
    return '';
  };
  const h = `<div class="kicker">${I(T[4])} Tu perfil de Playnido · ${T[0]}</div><h2>${T[1]}</h2><p>${T[2]}</p>
    ${m.mode === 'gnew' && m.gmail ? `<p class="info muted gooWho"><span>Cuenta de Google:</span><b data-noi18n>${esc(m.gmail)}</b></p>` : ''}
    <div class="accForm">${F.map(([f, l]) => `<button class="accField f" data-act="meField|${f}"><span class="al">${l}</span>${val(f)}${mark(f)}</button>`).join('')}${ME_NEWS.includes(m.mode) ? `
      <button class="accField accChk f${m.news ? ' on' : ''}" data-act="meNews"><span class="al">${I(m.news ? 'square-check' : 'square')}</span><span class="av">Quiero recibir novedades de Playnido por correo</span></button>` : ''}</div>
    <p class="accErr">${m.busy ? `<span class="spin">${I('refresh-cw')}</span> Un momento…` : esc(m.err || '')}</p>
    <div class="actions">${btn(T[3], m.busy ? 'noop' : 'meGo', 1, T[4])}${btn('Cancelar', 'meFormX', 0, 'x')}${['new', 'protect', 'gnew', 'email', 'email2', 'user'].includes(m.mode) ? btn('Términos y privacidad', 'openDoc|privacy', 0, 'file-text') : ''}${m.mode === 'login' || m.mode === 'login2' ? btn('¿Olvidaste la contraseña?', 'gooForgot', 0, 'key-round') + btn('Entrar con Google', 'gooLogin', 0, 'smartphone') : ''}</div>
    <p class="info muted">${m.mode === 'login' || m.mode === 'login2' ? '¿Aún no tienes cuenta? Cancela y elige <b>Crear cuenta</b>.' : m.mode === 'gnew' ? 'Tus amigos no ven tu correo.' : m.mode === 'user' ? 'Tu código de amigo y tus amigos siguen igual.' : m.mode === 'email2' ? 'Para cambiar el correo, pon también tu contraseña actual. Tus amigos no lo ven.' : m.mode === 'email' ? 'Tus amigos no lo ven. Las novedades las puedes quitar cuando quieras desde tu perfil.' : 'La contraseña no sale de este PC: al servidor solo llega cifrada.'}</p>${m.mode === 'new' || m.mode === 'protect' || m.mode === 'gnew' ? `
    <p class="info muted">Al crear la cuenta aceptas los términos de uso y la política de privacidad de Playnido. Si tienes menos de 14 años, créala con tu padre, tu madre o tu tutor.</p>` : ''}`;
  if ($('ov').classList.contains('show')) { $('panel').className = 'panel'; $('panel').innerHTML = h; } else overlay(h, true);
  const b = $('panel').querySelector(`[data-act="${focus || 'meField|' + F[0][0]}"]`) || $('panel').querySelector('.f'); b && b.focus();
}
// (repintar sin perder el botón elegido, si el formulario sigue delante -no el teclado-)
function meFormRefresh() { if (!meForm || !$('panel').querySelector('.accForm')) return; const a = document.activeElement && document.activeElement.dataset && document.activeElement.dataset.act; meFormShow(a); }
async function meFree() {
  const m = meForm; if (!m || !ME_USER.includes(m.mode) || !USER_OK(m.user)) return;
  const l = m.user, r = await api.pnLoginFree(l);
  if (meForm !== m || m.user !== l || typeof r !== 'boolean') return;
  m.free = r; meFormRefresh();
}
async function meAct(k, v) {
  const m = meForm;
  if (k === 'meAcc') { closeOv(); meFormOpen(v); return; }
  if (k === 'meFormX') { meForm = null; closeOv(); sound('back'); return; }
  if (k === 'meNews') { if (!m) return; m.news = !m.news; sound('toggle'); meFormShow('meNews'); return; }
  // (ask: desde el aviso de las cuentas sin correo; al guardar, no se abre el perfil. Cambiar uno que ya había: con la contraseña actual o,
  // en las cuentas de Google sin contraseña, volviendo a entrar con Google)
  if (k === 'meEmail') {
    closeOv();
    const has = !!(pnSt && pnSt.email);
    if (has && !pnSt.haspw && pnSt.google) return gooOpen('reauth');
    meFormOpen(pnSt && pnSt.haspw ? 'email2' : 'email', { email: (pnSt && pnSt.email) || '', news: !!(pnSt && pnSt.news), back: v !== 'ask' }); return;
  }
  if (k === 'mePlats') { closeOv(); return mePlats(v); }
  if (k === 'meBack') { closeOv(); return pnMe('mePlats'); }
  if (k === 'mePlatOff') {
    const sv = (pnPlats || {})[v]; if (!sv) return;
    closeOv();
    return overlay(`<h2>¿Desvincular tu cuenta de ${PN_PN[v]}?</h2><p>Dejará de estar en tu cuenta de Playnido y tus amigos ya no la verán en tu perfil. Si está conectada en este PC, aquí no se volverá a vincular sola.</p>${platLine('Vinculada', sv.name || sv.pid)}
      <div class="actions">${btn('Desvincular', 'mePlatOff2|' + v, 1, 'unlink')}${btn('Cancelar', 'mePlats', 0, 'x')}</div>`);
  }
  if (k === 'mePlatOff2' || k === 'mePlatOn') {
    const p = String(v).split('|')[0], h = (pnMine.links || {})[p], was = ((pnPlats || {})[p] || {}).h;
    closeOv();
    let r;
    // (si la que desvinculas es la de este PC, aquí no se vuelve a vincular sola; si es otra, la de este PC se queda para «Vincular»)
    if (k === 'mePlatOff2') { r = await api.pnPlatOff(p); if (r && r.ok && h && h === was) lsSet('pnPlatNo:' + p + ':' + h, '1'); }
    else { if (h) try { localStorage.removeItem('pnPlatNo:' + p + ':' + h); } catch {} r = h ? await api.pnPlatLink(p, h, (pnMine.names || {})[p] || '', (pnMine.ids || {})[p] || '') : { error: 'plat' }; }
    if (!r || !r.ok) { if (r && r.error === 'plattaken' && h) pnPlatTaken.add(p + ':' + h); pnErr(r || {}); return mePlats(); }
    pnPlats = r.plats || pnPlats; sound('toggle'); toast(k === 'mePlatOn' ? `Cuenta de ${PN_PN[p]} vinculada` : `Cuenta de ${PN_PN[p]} desvinculada`);
    return mePlats(k === 'mePlatOn' ? 'mePlatOff|' + p : p === 'steam' ? 'stmGo|me' : 'mePlatOn|' + p);   // (la de Steam se vuelve a vincular verificándola)
  }
  if (k === 'meEmLater') { try { localStorage.setItem('pnEmLater', String(Date.now() + 7 * 864e5)); } catch {} closeOv(); sound('back'); return; }
  // (tu biblioteca en la web: con «No», el servidor la borra y la app deja de subirla)
  if (k === 'meWebLib') {
    const on = prefs.webLib === false;
    if (!on) { const r = await api.pnLib(null, true); if (r && r.error) return pnErr(r); }
    prefs = await api.prefs({ webLib: on }); sound('toggle');
    toast(on ? 'Verás tu biblioteca en la web al entrar con tu cuenta' : 'Tu biblioteca ya no está en la web');
    if (on) pnLibSend(true);
    closeOv(); return pnMe('meWebLib');
  }
  // (tus listas en tu cuenta: con «No», el servidor las borra y ningún PC las guarda; las de cada PC siguen en ese PC)
  if (k === 'meMarks') {
    const r = await api.pnMarks({ off: !mkOffNow }); if (!r || r.error) return pnErr(r || {});
    mkOffNow = !!r.off; mkA = null; mkLast = ''; sound('toggle');
    toast(mkOffNow ? 'Tus listas ya no se guardan en tu cuenta' : 'Tus listas se guardan en tu cuenta');
    if (!mkOffNow) mkSync(null, true).catch(() => {});
    closeOv(); return pnMe('meMarks');
  }
  if (k === 'meNewsT') {
    const r = await api.pnEmail(null, !(pnSt && pnSt.news)); if (!r || r.error) return pnErr(r || {});
    pnSt = r; sound('toggle'); toast(r.news ? 'Te escribiremos con las novedades de Playnido' : 'Ya no te llegarán novedades por correo'); closeOv(); return pnMe('meNewsT');
  }
  if (k === 'meField') {
    if (!m) return;
    const f = v, F = meFields(m), i = F.findIndex(x => x[0] === f), next = i >= 0 && i < F.length - 1 ? 'meField|' + F[i + 1][0] : 'meGo';
    closeOv();
    const [t, h] = ME_KB[f];
    keyboard(t, h, x => {
      x = String(x || ''); if (f === 'login' || f === 'email') x = x.trim().toLowerCase(); if (f === 'name') x = x.trim().slice(0, 24); if (f === 'user') x = x.trim();
      m[f] = x; m.err = ''; if (f === 'user') { m.free = null; meFree(); }
      meFormShow(next);
    }, m[f], { secret: meSecret(f), back: () => meFormShow('meField|' + f) });
    return;
  }
  if (k === 'meGo') {
    if (!m || m.busy) return;
    const bad = (e, f) => { m.err = e; sound('error'); meFormShow(f || 'meGo'); };
    const lg = m.mode === 'login' || m.mode === 'login2', noPw = isEm(m) || m.mode === 'gnew' || m.mode === 'user', emChanged = isEm(m) && m.email !== ((pnSt && pnSt.email) || '');
    const needEm = m.mode === 'new' || isEm(m) || (m.mode === 'protect' && !(pnSt && pnSt.email));
    if (ME_USER.includes(m.mode) && !USER_OK(m.user)) return bad(m.user ? PN_ERR.login : 'Elige tu usuario.', 'meField|user');
    if (needEm && !EMAIL_OK(m.email)) return bad(m.email ? PN_ERR.email : 'Escribe tu correo electrónico.', 'meField|email');
    // (para entrar: el correo; las cuentas de antes del correo, su usuario, sin decirlo: así no se lían las nuevas)
    if (lg && !(m.email.includes('@') ? EMAIL_OK(m.email) : LOGIN_OK(m.email))) return bad(m.email ? PN_ERR.email : 'Escribe tu correo electrónico.', 'meField|email');
    if (m.mode === 'login2' && !LOGIN_OK(m.user.toLowerCase())) return bad('Escribe tu usuario.', 'meField|user');
    if (m.mode === 'email2' && emChanged && !m.old) return bad('Escribe tu contraseña actual.', 'meField|old');
    if (m.mode === 'pass' && !m.old) return bad('Escribe tu contraseña actual.', 'meField|old');
    if (lg && !m.pw) return bad('Escribe tu contraseña.', 'meField|pw');
    if (lg && m.pw.length < 8) return bad(PN_ERR.wrong, 'meField|pw');
    if (!noPw && m.pw.length < 8) return bad(PN_ERR.pwshort, 'meField|pw');
    if (!noPw && !lg && m.pw2 !== m.pw) return bad('Las dos contraseñas no coinciden.', 'meField|pw2');
    if (m.free === false && ME_USER.includes(m.mode)) return bad(PN_ERR.taken, 'meField|user');
    m.busy = true; m.err = ''; meFormShow('meGo');
    const r = m.mode === 'new' ? await api.pnAccount(m.user, m.pw, m.email, PNAV.encode(PNAV.random()), m.news)
      : isEm(m) ? await api.pnEmail(m.email, m.news, m.mode === 'email2' && emChanged ? m.old : '', m.ticket || '')
      : m.mode === 'gnew' ? await api.pnGoogleCreate(m.ticket, m.user, PNAV.encode(PNAV.random()), m.news)
      : m.mode === 'user' ? await api.pnUser(m.user)
      : lg ? await api.pnLogin(m.email, m.pw, m.mode === 'login2' ? m.user : '')
      : m.mode === 'protect' ? await api.pnProtect(m.user, m.email, m.pw)
      : m.mode === 'reset' ? await api.pnReset(m.pw)
      : await api.pnPassword(m.old, m.pw);
    if (meForm !== m) return;
    m.busy = false;
    if (!r || r.error) {
      const e = r ? r.error : 'error';
      if (e === 'taken') m.free = false;
      // (una cuenta de antes que ya tiene correo: la contraseña va con el usuario; se pide también, una sola vez)
      if (e === 'legacy' && m.mode === 'login') { m.mode = 'login2'; m.err = ''; sound('error'); meFormShow('meField|user'); return; }
      if (e === 'wrong' && (m.mode === 'pass' || m.mode === 'email2')) return bad('La contraseña actual no es esa.', 'meField|old');
      if (e === 'emailtaken' && m.mode === 'gnew') return bad(PN_ERR.gemailtaken, 'meFormX');
      if (e === 'fixed') return bad(PN_ERR.fixed, 'meFormX');
      if (e === 'reauth') return bad(PN_ERR.reauth, 'meFormX');
      if (e === 'oldneeded') return bad(PN_ERR.oldneeded, 'meFormX');
      if (e === 'ticket' || e === 'glinked') return bad(PN_ERR[e], 'meFormX');
      return bad(PN_ERR[e] || 'No se ha podido. Inténtalo otra vez.', e === 'taken' || e === 'login' ? 'meField|user' : e === 'pwshort' ? 'meField|pw' : e === 'email' || e === 'emailtaken' ? 'meField|email' : 'meGo');
    }
    meForm = null; closeOv(); sound('toggle');
    if (m.mode === 'pass' || m.mode === 'reset') { toast('Contraseña cambiada'); pnMe(); return; }
    pnSt = r; meChip();
    if (isEm(m)) { toast('Correo guardado'); if (m.back) pnMe(); return; }
    if (m.mode === 'protect') { toast('Tu perfil ya está protegido con tu contraseña'); pnMe(); return; }
    if (m.mode === 'user') { toast(`Listo: tu usuario es ${r.name}`); pnData = null; pnLoad(); return; }
    // (una cuenta nueva acaba de aceptar la política de ahora: no se le avisa de «cambios»)
    if (m.mode === 'new' || m.mode === 'gnew') try { localStorage.setItem('pnPolicy', POLICY_V); } catch {}
    toast(m.mode === 'new' || m.mode === 'gnew' ? `¡Hola, ${r.name}! Tu cuenta está lista` : `¡Hola de nuevo, ${r.name}!`);
    pnSyncSoon(); await pnLoad(); render(); meChip();
    if (m.mode === 'new') { if (gooCan()) gooAsk(); else avOpen(); }   // (¿vinculas tu cuenta de Google? y luego, su avatar)
    if (m.mode === 'gnew') avOpen();
    return;
  }
  if (k === 'meLogout') overlay(`<h2>¿Cerrar sesión en este PC?</h2><p>${pnSt && pnSt.haspw ? (pnSt.email ? `Tu perfil, tu código y tus amigos siguen en tu cuenta: vuelves a entrar cuando quieras con tu correo (<b data-noi18n>${esc(pnSt.email)}</b>) y tu contraseña.` : `Tu perfil, tu código y tus amigos siguen en tu cuenta: vuelves a entrar cuando quieras con tu usuario (<b data-noi18n>${esc(pnSt.login)}</b>) y tu contraseña.`) : 'Tu perfil, tu código y tus amigos siguen en tu cuenta: vuelves a entrar cuando quieras con <b>Continuar con Google</b>.'}</p><div class="actions">${btn('Cerrar sesión', 'meLogout2', 1, 'log-out')}${btn('Cancelar', 'close', 0)}</div>`);
  if (k === 'meLogout2') { closeOv(); const r = await api.pnLogout(); if (r.error) return pnErr(r); pnSt = r; pnData = null; sound('toggle'); toast('Sesión cerrada en este PC'); render(); meChip(); }
}
const steps3 = (a, b, c) => `<div class="steps"><div><b>1</b><span>${a}</span></div><div><b>2</b><span>${b}</span></div><div><b>3</b><span>${c}</span></div></div>`;
async function meWeb() {
  const r = await api.pnWebStart(); if (!r || !r.ok) return pnErr({ error: 'offline' });
  overlay(`<div class="kicker">${I('user-round-plus')} Tu perfil de Playnido</div><h2>Termina en la web</h2>
    <p>Se ha abierto la web de Playnido en tu navegador. Cuando acabes, vuelve aquí: tu perfil aparecerá solo.</p>
    <p class="info muted meWaitTxt"><span class="spin">${I('refresh-cw')}</span> Esperando a la web…</p>
    <div class="actions">${btn('Abrir la web otra vez', 'meWeb', 0, 'globe')}${btn('Cancelar', 'meCancel', 0, 'x')}</div>`);
  clearInterval(meWait); const t0 = Date.now();
  meWait = setInterval(async () => {
    if (Date.now() - t0 > 30 * 60e3) { clearInterval(meWait); return; }
    const s = await api.pnWebCheck();
    if (s && s.on) {
      clearInterval(meWait); pnSt = s; closeOv(); sound('toggle'); toast(`¡Hola, ${s.name}! Tu perfil ya está listo`);
      pnSyncSoon(); await pnLoad(); render(); meChip();
    } else if (s && s.error === 'offline') { const w = document.querySelector('.meWaitTxt'); if (w) w.textContent = 'Sin conexión. Seguirá esperando cuando vuelva internet.'; }
  }, 4000);
}
// Tu perfil: arriba quién eres (avatar, nombre y código) y debajo una lista, como en Ajustes: cada dato en su fila con lo que se puede
// hacer con él (con el mando, arriba y abajo). Abajo, solo lo de salir. (el usuario: «no me gusta como está el menú del perfil, mejóralo,
// que es muy engorroso»: antes eran tres avisos y nueve botones sueltos)
function pnMe(focus) {
  const s = pnSt;
  const row = (act, ico, label, val, side) => act
    ? `<button class="accField meRow f" data-act="${esc(act)}"><span class="al">${I(ico)}${label}</span><span class="av">${val}</span><span class="mr">${side}${I('chevron-right')}</span></button>`
    : `<div class="accField meRow static"><span class="al">${I(ico)}${label}</span><span class="av">${val}</span><span class="mr"></span></div>`;
  const pic = esc(pnPic({ id: pnData && pnData.me ? pnData.me.id : 'me', name: s.name, avatar: s.avatar }));
  // (tu usuario es el título y no se cambia; las cuentas que aún no tienen, lo eligen aquí)
  const rows = [
    ...(s.login ? [] : [row('meAcc|user', 'user-round-plus', 'Usuario', '<span class="warn">Sin elegir</span>', 'Elegir')]),
    row('avOpen', 'smile', 'Avatar', `<img class="meMini" src="${pic}" alt="">`, 'Editar'),
    s.haspw ? row('meAcc|pass', 'shield-check', 'Cuenta', '<span>Con contraseña</span>', 'Cambiar la contraseña')
      : s.google ? row('', 'shield-check', 'Cuenta', `<span>Con Google</span>${s.gmail ? `<small class="dim" data-noi18n>${esc(s.gmail)}</small>` : ''}`)
      : row('meAcc|protect', 'shield-alert', 'Cuenta', '<span class="warn">Sin contraseña</span>', 'Proteger'),
  ];
  if (s.email !== null && s.email !== undefined) {
    rows.push(s.email ? row('meEmail', 'mail', 'Correo', `<span data-noi18n>${esc(s.email)}</span>${s.eok ? '<small>confirmado</small>' : ''}`, 'Cambiar')
      : row('meEmail', 'mail', 'Correo', '<span class="warn">Sin poner</span>', 'Poner'));
    if (s.email) rows.push(`<button class="accField meRow f" data-act="meNewsT"><span class="al">${I('bell')}Novedades por correo</span><span class="av"></span><span class="mr chk${s.news ? ' on' : ''}">${I(s.news ? 'square-check' : 'square')}</span></button>`);
  }
  // (Google: en las cuentas con contraseña, vincular o desvincular; en las creadas con Google, ya sale en «Cuenta» y no se puede quitar)
  if (pnPlats) { const ls = PLAT3.filter(p => pnPlats[p]).map(p => PN_PN[p]); rows.push(row('mePlats', 'link', 'Cuentas vinculadas', ls.length ? `<span data-noi18n>${ls.join(' · ')}</span>` : '<span>Ninguna</span>', 'Ver')); }
  // (el usuario: «que en la web se pueda ver nuestro progreso, trofeos y todos los juegos que tenemos»)
  rows.push(`<button class="accField meRow f" data-act="meWebLib"><span class="al">${I('globe')}Tu biblioteca en la web</span><span class="av"><small class="dim">Solo la ves tú, al entrar con tu cuenta</small></span><span class="mr chk${prefs.webLib !== false ? ' on' : ''}">${I(prefs.webLib !== false ? 'square-check' : 'square')}</span></button>`);
  // (11-12-2026, el usuario: «La cuenta que guarde también qué juegos tenemos puestos en pasados…») tus listas, en tu cuenta
  rows.push(`<button class="accField meRow f" data-act="meMarks"><span class="al">${I('list')}Tus listas en tu cuenta</span><span class="av"><small class="dim">Jugando, Pasados y No lo tengo, iguales en todos tus PC</small></span><span class="mr chk${!mkOffNow ? ' on' : ''}">${I(!mkOffNow ? 'square-check' : 'square')}</span></button>`);
  if (s.haspw && (s.google || gooCan())) rows.push(s.google ? row('gooOff', 'smartphone', 'Google', s.gmail ? `<span data-noi18n>${esc(s.gmail)}</span>` : '<span>Vinculada</span>', 'Desvincular')
    : row('gooLink', 'smartphone', 'Google', '<span>Sin vincular</span>', 'Vincular'));
  overlay(`<div class="meHead"><img class="frAv" src="${pic}" alt=""><div><div class="kicker">Tu perfil de Playnido</div><h2 data-noi18n>${esc(s.name)}</h2>
      <p class="info">Tu código de amigo: <b class="meCode" data-noi18n>${esc(s.code)}</b></p></div></div>
    <p class="info muted meWhy">Dáselo a quien quieras para que te agregue. Tus amigos ven tus horas, tus logros, a qué juegas y tus últimos juegos.</p>
    <div class="accForm meList">${rows.join('')}</div>
    <div class="actions">${btn('Mis amigos', 'meFriends', 1, 'users')}${btn('Cerrar', 'close', 0, 'x')}<span class="meOut">${s.haspw || s.google ? btn('Cerrar sesión', 'meLogout', 0, 'log-out') : ''}<button class="btn f danger" data-act="pnOff">${I('trash-2')}Borrar mi cuenta</button></span></div>`);
  $('panel').classList.add('mePanel');
  const f = focus && $('panel').querySelector(`[data-act="${CSS.escape(focus)}"]`); f && f.focus();
}
// ---------- entrar con Google: con el móvil, como en las teles ----------
// (el usuario: «al crear la cuenta pide que se vincule un correo electrónico y que haya que confirmar», gratis) Google ya ha confirmado el
// correo de su cuenta, así que no hace falta enviar correos. En la pantalla salen el código QR de google.com/device y un código corto: se
// escribe en el móvil, se elige la cuenta de Google y Playnido se entera solo (pregunta cada pocos segundos). mode: 'link' (vincularla a tu
// cuenta), 'login' (entrar en otro PC) o 'reset' (¿olvidaste la contraseña?: entrar así y poner una nueva). El servidor no guarda el correo.
// El QR es siempre el mismo (la página de Google para estos códigos): lo hizo una vez segno (comprobado con zxing); aquí solo se dibuja
const QR_GDEV = '1fc1177f.10539441.175ca65d.1747ef5d.17487a5d.104d9b41.1fd5557f.6de00.ec2de06.199c9fd9.1354154e.1892139.184249a7.162f4a6d.2e0b7bb.118d335a.e7a18bb.1bad124.125c7964.7114cde.ee1dffe.16171b.1fc01b56.1055a112.1747c5fc.17559216.1752bd25.1058111a.1fc06722';
function qrSvg(hex, n) {
  let d = '';
  hex.split('.').forEach((h, y) => {
    const v = parseInt(h, 16);
    for (let x = 0; x < n;) {
      if (!((v >>> (n - 1 - x)) & 1)) { x++; continue; }
      let w = 1; while (x + w < n && ((v >>> (n - 1 - x - w)) & 1)) w++;
      d += `M${x} ${y}h${w}v1h-${w}z`; x += w;
    }
  });
  return `<svg viewBox="-4 -4 ${n + 8} ${n + 8}" shape-rendering="crispEdges" aria-hidden="true"><rect x="-4" y="-4" width="${n + 8}" height="${n + 8}" fill="#fff"/><path d="${d}" fill="#0b0f18"/></svg>`;
}
const GOO_T = {
  link: ['Vincula tu cuenta de Google', 'Así entras en otro PC sin escribir la contraseña y, si la olvidas, la recuperas. Si tu cuenta de Playnido usa el mismo correo, queda confirmado.'],
  login: ['Continuar con Google', 'Entras con la cuenta de Google de tu perfil de Playnido o, si aún no tienes cuenta, la creas con ella.'],
  reauth: ['Confirma que eres tú', 'Para cambiar el correo, entra con la cuenta de Google de tu perfil.'],
  reset: ['¿Olvidaste la contraseña?', 'Entra con la cuenta de Google que vinculaste a tu perfil y pon una contraseña nueva.'],
};
const GOO_URL = /^https:\/\/(www\.)?google\.com\/device$/;
// (gooNo: el servidor ha dicho que «Entrar con Google» no está; mientras siga abierta la app, no se propone al crear una cuenta)
let gooF = null, gooThen = null, gooNo = false;
// ¿se propone vincular Google? Solo si el servidor ha dicho que lo tiene (sin cuenta, «Entrar con Google» sale siempre: si no está, lo dice)
const gooCan = () => !gooNo && !!pnSt && pnSt.gon === true;
function gooOpen(mode, then) {
  gooStop(); gooThen = then || null;
  const f = gooF = { mode, busy: true, every: 5000 };
  gooShow(f);
  api.pnGoogleStart().then(r => {
    if (gooF !== f) return;
    if (!r || r.error) return gooFail(f, r ? r.error : 'error');
    Object.assign(f, { busy: false, device: r.device, code: String(r.code || ''), url: String(r.url || ''), until: Date.now() + (r.expires || 1800) * 1000, every: Math.max(5, r.interval || 5) * 1000 });
    gooShow(f, null, 'gooBrowser'); gooPoll(f);
  });
}
function gooStop() { if (gooF) clearTimeout(gooF.t); gooF = null; }
// (pregunta mientras la ventana siga delante; si se cierra con B, lo deja)
const gooHere = f => gooF === f && $('ov').classList.contains('show') && !!$('panel').querySelector('.gooFlow');
function gooPoll(f) {
  clearTimeout(f.t);
  f.t = setTimeout(async () => {
    if (!gooHere(f)) { if (gooF === f) gooF = null; return; }
    if (Date.now() > f.until) return gooFail(f, 'expired');
    const r = await api.pnGooglePoll(f.device, f.mode === 'link' || f.mode === 'reauth', f.mode === 'reauth');
    if (!gooHere(f)) { if (gooF === f) gooF = null; return; }
    const off = !!(r && r.error === 'offline');   // (sin conexión: sigue esperando)
    if (off !== !!f.off) { f.off = off; gooShow(f); }
    if (off || (r && r.pending)) { if (r && r.slow) f.every += 5000; return gooPoll(f); }
    if (!r || r.error) return gooFail(f, r ? r.error : 'error', r && r.email, r && r.ticket);
    gooDone(f, r);
  }, f.every);
}
// (want: el botón que se elige al pintar; si no, el que estaba elegido. Al salir el código, «Abrir en este PC», no «Cancelar»: por
// costumbre se pulsa A y se cancelaría sin querer)
function gooShow(f, err, want) {
  const [h, p] = GOO_T[f.mode], a = document.activeElement, keep = a && a.closest && a.closest('#panel') && a.dataset.act;
  const top = `<div class="kicker">${I('smartphone')} Tu perfil de Playnido · Google</div><h2>${h}</h2>`, no = btn(gooThen ? 'Ahora no' : 'Cancelar', 'gooCancel', 0, 'x');
  let html;
  if (err) html = `<div class="gooFlow">${top}<p class="info accWarn">${I('shield-alert')}<span>${esc(err.msg)}</span></p>${err.email ? `<p class="info muted gooWho"><span>Cuenta de Google:</span><b data-noi18n>${esc(err.email)}</b></p>` : ''}
    <div class="actions">${btn('Probar otra vez', 'gooAgain|' + f.mode, 1, 'refresh-cw')}${no}</div></div>`;
  else if (f.busy) html = `<div class="gooFlow">${top}<p>${p}</p><p class="info gooWait"><span class="spin">${I('refresh-cw')}</span><span>Pidiendo el código a Google…</span></p><div class="actions">${no}</div></div>`;
  else {
    const std = GOO_URL.test(f.url);   // (si Google cambiara la página, sin QR: su dirección tal cual)
    html = `<div class="gooFlow">${top}<p>${p}</p>
    <div class="gooBox">${std ? `<div class="gooQr">${qrSvg(QR_GDEV, 29)}</div>` : ''}<ol class="gooSteps">
      <li><span>${std ? 'Escanea el código QR con el móvil o entra en esta página:' : 'Entra en esta página con el móvil:'}</span><b class="gooUrl" data-noi18n>${esc(f.url.replace(/^https:\/\/(www\.)?/, ''))}</b></li>
      <li><span>Escribe este código:</span><b class="gooCode" data-noi18n>${esc(f.code)}</b></li>
      <li><span>Elige tu cuenta de Google y acepta.</span></li></ol></div>
    <p class="info muted gooWait"><span class="spin">${I('refresh-cw')}</span><span>${f.off ? 'Sin conexión. Sigue esperando…' : 'Esperando a que aceptes en el móvil…'}</span></p>
    <div class="actions">${std ? btn('Abrir en este PC', 'gooBrowser', 1, 'globe') : ''}${no}</div></div>`;
  }
  if ($('ov').classList.contains('show')) { $('panel').className = 'panel'; $('panel').innerHTML = html; } else overlay(html, true);
  $('panel').classList.add('goo');
  const q = k => k && $('panel').querySelector(`[data-act="${CSS.escape(k)}"]`), b = q(want) || q(keep) || $('panel').querySelector('.f'); b && b.focus();
}
function gooFail(f, e, email, ticket) {
  if (gooF !== f) return;
  if (e === 'not found') e = 'google_off';   // (un servidor de antes, sin «Entrar con Google»)
  if (e === 'google_off') gooNo = true;
  clearTimeout(f.t); gooF = null;
  // (esa cuenta de Google aún no tiene cuenta de Playnido: se ofrece crearla con ella)
  if (e === 'nogoogle' && ticket && f.mode === 'login') return gooNew(email, ticket);
  sound('error');
  gooShow(f, { msg: PN_ERR[e] || 'No se ha podido. Inténtalo otra vez.', email: e === 'nogoogle' ? email : '' }, 'gooAgain|' + f.mode);
}
async function gooDone(f, r) {
  gooF = null; const then = gooThen; gooThen = null;
  closeOv(); sound('toggle'); pnSt = r; meChip();
  if (f.mode === 'link') { toast('Cuenta de Google vinculada'); if (then) then(); else pnMe(); return; }
  if (f.mode === 'reauth') return meFormOpen('email', { email: pnSt.email || '', news: !!pnSt.news, ticket: r.reauth, back: true });
  toast(`¡Hola de nuevo, ${r.name}!`);
  pnSyncSoon(); await pnLoad(); render(); meChip();
  if (f.mode === 'reset' && pnSt.haspw) { closeOv(); meFormOpen('reset'); }   // (las cuentas de Google no tienen contraseña que cambiar)
}
// Continuar con Google con una cuenta de Google que aún no tiene cuenta de Playnido: crearla con ella (el servidor ha dado un vale de 30 min)
let gooTicket = null;
function gooNew(email, ticket) {
  gooTicket = { email: String(email || ''), ticket };
  const h = `<div class="kicker">${I('smartphone')} Tu perfil de Playnido · Google</div><h2>Aún no tienes cuenta de Playnido con esta cuenta de Google</h2>
    ${email ? `<p class="info muted gooWho"><span>Cuenta de Google:</span><b data-noi18n>${esc(email)}</b></p>` : ''}
    <p>Puedes crearla ahora con ella: entrarás con Google, sin contraseña. Si ya tienes cuenta de Playnido, entra con tu usuario y tu contraseña, y vincula Google desde tu perfil.</p>
    <div class="actions">${btn('Crear cuenta con Google', 'gooNewGo', 1, 'user-round-plus')}${btn('Ya tengo cuenta', 'meAcc|login', 0, 'log-in')}${btn('Cancelar', 'gooCancel', 0, 'x')}</div>`;
  if ($('ov').classList.contains('show')) { $('panel').className = 'panel'; $('panel').innerHTML = h; } else overlay(h, true);
  const b = $('panel').querySelector('[data-act="gooNewGo"]'); b && b.focus();
}
// Recién creada la cuenta: ¿vinculas Google? (y después, el avatar)
function gooAsk() {
  overlay(`<div class="kicker">${I('shield-check')} Tu cuenta de Playnido</div><h2>¿Vinculas tu cuenta de Google?</h2>
    <p>Así, si olvidas la contraseña, la recuperas, y entras en otro PC sin escribirla. Se hace con el móvil en un momento.</p>
    <div class="actions">${btn('Vincular con Google', 'gooLinkNew', 1, 'smartphone')}${btn('Ahora no', 'gooSkip', 0, 'x')}</div>
    <p class="info muted">Lo puedes hacer cuando quieras desde tu perfil.</p>`);
}
async function gooAct(k, v) {
  if (k === 'gooLogin' || k === 'gooForgot') { meForm = null; closeOv(); return gooOpen(k === 'gooLogin' ? 'login' : 'reset'); }
  if (k === 'gooLink') { closeOv(); return gooOpen('link'); }
  if (k === 'gooNewGo') { const t = gooTicket; gooTicket = null; closeOv(); if (!t) return; return meFormOpen('gnew', { ticket: t.ticket, gmail: t.email }); }
  if (k === 'gooLinkNew') { closeOv(); return gooOpen('link', avOpen); }
  if (k === 'gooSkip') { closeOv(); return avOpen(); }
  if (k === 'gooAgain') return gooOpen(GOO_T[v] ? v : 'login', gooThen);
  if (k === 'gooCancel') { gooStop(); closeOv(); sound('back'); const t = gooThen; gooThen = null; if (t) t(); return; }
  if (k === 'gooBrowser') {
    if (!gooF || !gooF.code) return;
    const r = await api.pnGoogleBrowser(gooF.url, gooF.code);
    if (r && r.ok) toast('Código copiado: pégalo en la página de Google'); else pnErr({ error: 'browser' });
    return;
  }
  if (k === 'gooOff') return overlay(`<h2>¿Desvincular tu cuenta de Google?</h2><p>Seguirás entrando con tu usuario y tu contraseña. La puedes volver a vincular cuando quieras.</p><div class="actions">${btn('Desvincular', 'gooOff2', 1, 'unlink')}${btn('Cancelar', 'close', 0)}</div>`);
  if (k === 'gooOff2') { closeOv(); const r = await api.pnGoogleOff(); if (!r || r.error) return pnErr(r || {}); pnSt = r; sound('toggle'); toast('Cuenta de Google desvinculada'); return pnMe(); }
}
// ---------- vincular Steam demostrando que es tuya (server/worker.js: OpenID de Steam) ----------
// (revisión de seguridad, 10-12-2026: el usuario, «Arreglar y subir») el ID de Steam es público: cualquiera podía vincular a su cuenta de
// Playnido la de otro. Ahora se inicia sesión en Steam en tu navegador (no dentro de Playnido: allí se ve que es la página de Steam, y se
// puede entrar con el QR de la app de Steam del móvil, sin teclado) y Steam le confirma al servidor qué cuenta es. Playnido pregunta cada
// pocos segundos si ya está, como al entrar con Google; sin conexión sigue esperando. stmMe: se abrió desde tus cuentas vinculadas (al
// acabar o cancelar, se vuelve a ellas)
let stmF = null, stmMe = false;
const ST_ERR = { denied: 'Has cancelado el inicio de sesión en Steam. Si quieres, prueba otra vez.', expired: 'Ha pasado demasiado tiempo. Prueba otra vez.',
  steam: 'Steam no ha podido confirmar el inicio de sesión. Prueba otra vez dentro de unos minutos.', 'not found': 'Vincular Steam aún no está disponible. Inténtalo más adelante.' };
const stmHere = f => stmF === f && $('ov').classList.contains('show') && !!$('panel').querySelector('.stmFlow');
function stmStop() { if (stmF) clearTimeout(stmF.t); stmF = null; }
function stmOpen(me) {
  stmStop(); stmMe = !!me;
  const f = stmF = { busy: true };
  stmShow(f);
  api.pnSteamStart(i18n.lang()).then(r => {
    if (stmF !== f) return;
    if (!r || r.error) return stmFail(f, r ? r.error : 'error');
    Object.assign(f, { busy: false, n: String(r.n || ''), url: String(r.url || ''), until: Date.now() + Math.min(+r.expires || 900, 900) * 1000 });
    stmShow(f, null, 'stmOpenB'); stmBrowser(f); stmPoll(f);
  });
}
// (la página de este servidor que lleva a Steam, en el navegador predeterminado; las pruebas cambian esta función)
async function stmBrowser(f) { const r = await api.pnSteamBrowser(f.url); if (!r || !r.ok) pnErr({ error: 'browser' }); }
function stmPoll(f) {
  clearTimeout(f.t);
  f.t = setTimeout(async () => {
    if (!stmHere(f)) { if (stmF === f) stmF = null; return; }
    if (Date.now() > f.until) return stmFail(f, 'expired');
    const r = await api.pnSteamPoll(f.n);
    if (!stmHere(f)) { if (stmF === f) stmF = null; return; }
    const off = !!(r && r.error === 'offline');
    if (off !== !!f.off) { f.off = off; stmShow(f); }
    if (off || (r && r.pending)) return stmPoll(f);
    if (!r || r.error) return stmFail(f, r ? r.error : 'error');
    stmDone(f, r);
  }, 4000);
}
// (al salir el enlace, el botón elegido es «Abrir otra vez», no «Cancelar»: por costumbre se pulsa A y se cancelaría sin querer)
function stmShow(f, err, want) {
  const a = document.activeElement, keep = a && a.closest && a.closest('#panel') && a.dataset.act;
  const top = `<div class="kicker">${platIco(PN_PI.steam)} Tu perfil de Playnido · Steam</div><h2>Vincula tu cuenta de Steam</h2>`, no = btn('Cancelar', 'stmCancel', 0, 'x');
  let html;
  if (err) html = `<div class="stmFlow">${top}<p class="info accWarn">${I('shield-alert')}<span>${esc(err)}</span></p><div class="actions">${btn('Probar otra vez', 'stmAgain', 1, 'refresh-cw')}${no}</div></div>`;
  // (11-12-2026, el usuario: «lo de vincular Steam abre en navegador normal en vez de modo para mando») en modo consola la página de Steam se
  // abre dentro de Playnido, con el mando (main.js, pnSteamBrowser), y al acabar se vuelve sola; en modo escritorio, en tu navegador
  else if (f.busy) html = `<div class="stmFlow">${top}<p>${desk() ? 'Para demostrar que la cuenta de Steam es tuya, se abrirá Steam en tu navegador.' : 'Para demostrar que la cuenta de Steam es tuya, se abrirá la página de Steam aquí, en Playnido.'}</p><p class="info gooWait"><span class="spin">${I('refresh-cw')}</span><span>Preparando…</span></p><div class="actions">${no}</div></div>`;
  else if (!desk()) html = `<div class="stmFlow">${top}<p>La página de Steam se abre aquí, en Playnido. Inicia sesión con la cuenta que quieres vincular: así demuestras que es tuya.</p>
    <ol class="gooSteps"><li><span>En la página de Playnido, pulsa «Continuar en Steam».</span></li><li><span>Inicia sesión en Steam con el teclado de Playnido (o escanea su código QR con la app de Steam del móvil).</span></li><li><span>Al terminar, Playnido vuelve solo y se vincula.</span></li></ol>`
    + `<p class="info muted">Tu contraseña va solo a la página de Steam, nunca a Playnido: Steam solo le dice a Playnido el número de tu cuenta.</p>
    <p class="info muted gooWait"><span class="spin">${I('refresh-cw')}</span><span>${f.off ? 'Sin conexión. Sigue esperando…' : 'Esperando a Steam…'}</span></p>
    <div class="actions">${btn('Abrir otra vez', 'stmOpenB', 1, 'globe')}${no}</div></div>`;
  else html = `<div class="stmFlow">${top}<p>Se ha abierto Steam en tu navegador. Inicia sesión allí con la cuenta que quieres vincular: así demuestras que es tuya.</p>
    <ol class="gooSteps"><li><span>En la página de Playnido, pulsa «Continuar en Steam».</span></li><li><span>Inicia sesión en Steam (o escanea su código QR con la app de Steam del móvil).</span></li><li><span>Vuelve a Playnido: se vincula solo.</span></li></ol>
    <p class="info muted">Tu contraseña la escribes en Steam, nunca en Playnido: Steam solo le dice a Playnido el número de tu cuenta.</p>
    <p class="info muted gooWait"><span class="spin">${I('refresh-cw')}</span><span>${f.off ? 'Sin conexión. Sigue esperando…' : 'Esperando a Steam…'}</span></p>
    <div class="actions">${btn('Abrir otra vez', 'stmOpenB', 1, 'globe')}${no}</div></div>`;
  if ($('ov').classList.contains('show')) { $('panel').className = 'panel'; $('panel').innerHTML = html; } else overlay(html, true);
  $('panel').classList.add('goo');
  const q = k => k && $('panel').querySelector(`[data-act="${CSS.escape(k)}"]`), b = q(want) || q(keep) || $('panel').querySelector('.f'); b && b.focus();
}
function stmFail(f, e) {
  if (stmF !== f) return;
  clearTimeout(f.t); stmF = null; sound('error');
  stmShow(f, ST_ERR[e] || PN_ERR[e] || 'No se ha podido. Inténtalo otra vez.', 'stmAgain');
}
let stmDoneAt = 0;
function stmDone(f, r) {
  stmF = null; stmDoneAt = Date.now();
  if (r.plats && typeof r.plats === 'object') pnPlats = r.plats;
  // (si la desvinculaste en este PC y ahora la vuelves a vincular, ya no se queda apartada)
  const h = (pnMine.links || {}).steam; if (h) try { localStorage.removeItem('pnPlatNo:steam:' + h); } catch {}
  closeOv(); sound('toggle'); toast('Cuenta de Steam vinculada');
  if (stmMe) mePlats('mePlatOff|steam');
}
async function stmAct(k, v) {
  if (k === 'stmGo') { closeOv(); return stmOpen(v === 'me'); }
  if (k === 'stmAgain') return stmOpen(stmMe);
  if (k === 'stmOpenB') { if (stmF && stmF.url) stmBrowser(stmF); return; }
  if (k === 'stmCancel') { stmStop(); closeOv(); sound('back'); if (stmMe) mePlats('stmGo|me'); return; }
  // (la de Steam vinculada sin verificar -de antes-: verificarla o desvincularla)
  if (k === 'stmAsk') {
    const sv = (pnPlats || {}).steam; if (!sv) return;
    closeOv();
    overlay(`<div class="kicker">${platIco(PN_PI.steam)} Steam</div><h2>Verifica tu cuenta de Steam</h2>
      <p>Tu cuenta de Steam está vinculada a tu cuenta de Playnido, pero sin verificar. Inicia sesión en Steam en tu navegador para demostrar que es tuya: así nadie más puede ponerla en su cuenta de Playnido.</p>${platLine('Vinculada', sv.name || sv.pid)}
      <div class="actions">${btn('Verificar con Steam', 'stmGo|me', 1, 'shield-check')}${btn('Desvincular', 'mePlatOff|steam', 0, 'unlink')}${btn('Volver', 'mePlats|stmAsk', 0, 'chevron-left')}</div>`);
  }
}
function pnProgress(id) {
  const f = pnFind(id); if (!f) return;
  const s = f.status || {}, list = s.recent || [];
  overlay(`<div class="thead"><div><div class="kicker">Amigo de Playnido · Últimos juegos</div><h2>${esc(f.name)}</h2>
      <p class="info">${s.ach && s.ach.cur ? `<b>${s.ach.cur}</b> logros en ${s.ach.games === 1 ? '1 juego' : s.ach.games + ' juegos'}` : ''}${s.psn && s.psn.level ? ` · Nivel PlayStation <b>${s.psn.level}</b>` : ''}</p>${s.psn && s.psn.earned ? trophyRow(s.psn.earned) : ''}</div></div>
    ${list.length ? `<div class="alist">${list.map(r => `<button class="ach f got" data-act="noop">
      ${pnHttps(r.img) ? `<img src="${esc(r.img)}" alt="" loading="lazy">` : '<span class="noimg"></span>'}
      <span class="at"><b>${esc(r.title)}</b><small>${(r.plats || []).map(pl => PLAT[pl] ? PLAT[pl].n : '').filter(Boolean).join(' · ')}${r.last ? ' · Última vez: ' + fmtDate(r.last) : ''}</small>
      ${r.ach && r.ach.total ? progress(r.ach.pct, `Logros: ${r.ach.cur} de ${r.ach.total}`) : ''}</span>
      <span class="am">${r.min ? fmtH(r.min) : ''}</span></button>`).join('')}</div>` : `<p class="info">Aún no ha jugado a nada con Playnido.</p><div class="actions">${btn('Cerrar', 'close', 1)}</div>`}
    <p class="hint"><b>B</b> para cerrar</p>`);
  $('panel').classList.add('trophies');
}
async function pnAct(k, v, w) {
  const after = async (msg, focus) => { if (msg) { sound('toggle'); toast(msg); } pnSt = await api.pnState(); await pnLoad(); render.view = null; render(); const b = focus && $('rail').querySelector(`[data-k="${focus}"]`); b && b.focus(); };
  if (k === 'pnOn') return meOpen();   // (los perfiles nuevos, siempre con cuenta y contraseña)
  if (k === 'pnOnOld') keyboard('Tu nombre en Playnido', 'Así te verán tus amigos. Lo puedes cambiar cuando quieras.', async n => {
    n = String(n || '').trim(); if (!n) return pnErr({ error: 'name' });
    const r = await api.pnEnable(n); if (r.error) return pnErr(r);
    pnSt = r; pnSyncSoon(); after('Amigos de Playnido activado', 'pn:_me');
  }, '');
  else if (k === 'pnAdd') keyboard('Código o usuario de tu amigo', 'Su código (PN-1234-5678) o su usuario de Playnido.', async c => {
    const r = await api.pnAdd(c); if (r.error) return pnErr(r);
    after(r.state === 'friends' ? `Ahora eres amigo de ${r.name}` : `Solicitud enviada a ${r.name}`, 'pn:_add');
  });
  else if (k === 'pnYes' || k === 'pnNo') { const r = await api.pnAnswer(v, k === 'pnYes'); if (r.error) return pnErr(r); after(k === 'pnYes' ? 'Solicitud aceptada' : 'Solicitud rechazada', 'pn:_add'); }
  else if (k === 'pnDel') { const f = pnFind(v); overlay(`<h2>¿Quitar a ${esc(f ? f.name : '')}?</h2><p>Dejaréis de ver vuestro progreso. Podéis volver a agregaros con el código.</p><div class="actions">${btn('Quitar', 'pnDel2|' + v, 1, 'trash-2')}${btn('Cancelar', 'close', 0)}</div>`); }
  else if (k === 'pnDel2') { closeOv(); const r = await api.pnRemove(v); if (r.error) return pnErr(r); after('Hecho', 'pn:_add'); }
  else if (k === 'pnName') closeOv(), keyboard('Tu nombre en Playnido', 'Así te verán tus amigos.', async n => { n = String(n || '').trim(); if (!n) return; const r = await api.pnRename(n); if (r.error) return pnErr(r); after('Nombre cambiado', 'pn:_me'); }, pnSt.name);
  else if (k === 'pnOff') overlay(`<h2>¿Desactivar los amigos de Playnido?</h2><p>Se borra del servidor todo lo tuyo: tu nombre, tu código, lo que compartes y tu lista de amigos. No se puede deshacer, aunque lo puedes volver a activar con un código nuevo.</p><div class="actions">${btn('Desactivar y borrar', 'pnOff2', 1, 'trash-2')}${btn('Cancelar', 'close', 0)}</div>`);
  else if (k === 'pnOff2') { closeOv(); const r = await api.pnDisable(); if (r.error) return pnErr(r); pnData = null; after('Borrado. Los amigos de Playnido están desactivados', 'pn:_on'); }
  else if (k === 'pnProg') pnProgress(v);
  else if (k === 'pnMe') pnMe();
  // Enviar la solicitud en PlayStation/Steam/Xbox y avisarle en Playnido
  else if (k === 'pnSend' || k === 'pnAcc') {
    const isAcc = k === 'pnAcc', f = (pnData.friends || []).find(x => x.id === v); if (!f) return;
    const id = pnTarget(f, w);
    if (!id) return toast(`${f.name} tiene que abrir Playnido para que se pueda agregar en ${PN_PN[w]}`);
    const r = await api.platAdd(w, id);
    if (r.error) return toast(r.error === 'fail' && w === 'xbox' ? 'Xbox no ha dejado agregarlo. Prueba más tarde' : 'No se ha podido');
    if (isAcc) { await api.pnPingClear(f.id, w); closeOv(); }
    else await api.pnPing(f.id, w);
    sound('toggle');
    const X = PN_PN[w];
    toast(r.how === 'sent' ? (isAcc ? `Agregado en ${X}` : `Solicitud enviada en ${X}. Le avisamos en Playnido`)
      : w === 'steam' ? (isAcc ? 'Se ha abierto Steam: pulsa «Aceptar»' : 'Se ha abierto Steam: pulsa «Enviar invitación». Le avisamos en Playnido')
      : (isAcc ? 'Se ha abierto su perfil de PlayStation: pulsa «Aceptar»' : 'Se ha abierto su perfil de PlayStation: pulsa «Añadir amigo». Le avisamos en Playnido'));
    if (isAcc) { await pnLoad(); render(); }
  }
  else if (k === 'pnPingNo') { await api.pnPingClear(v, w); closeOv(); await pnLoad(); render(); }
  else if (k === 'pnPings') pnPings();
  // (avatares ilustrados de DiceBear, estilos con licencia CC0: no son fotos de nadie)
  else if (k === 'pnAvPick') { closeOv(); avOpen(); }
}

// ---------- Ideas y problemas: hablar con el desarrollador (lib/pnserver.js) ----------
let fbList = null;
async function fbCheck() {
  try {
    const r = await api.fbThreads();
    if (Array.isArray(r)) {
      const fresh = r.reduce((s, t) => s + t.fresh, 0), was = fbList ? fbList.reduce((s, t) => s + t.fresh, 0) : 0;
      fbList = r;
      if (fresh > was) { sound('select'); toast('Te han respondido en Ideas y problemas (Ajustes)'); }
    }
  } catch {}
  setTimeout(fbCheck, 30 * 60e3);
}
setTimeout(fbCheck, 15000);
function fbHero() {
  const fresh = (fbList || []).reduce((s, t) => s + t.fresh, 0);
  return `<div class="kicker">Ajustes · Ayuda</div><h1>Ideas y problemas</h1><p class="info">¿Echas algo de menos o algo no va bien? Cuéntaselo al desarrollador de Playnido. Te contestará aquí mismo.</p>${fresh ? `<p class="info ok">Respuestas nuevas: ${fresh}</p>` : ''}
    <div class="actions">${btn('Contar una idea', 'fbNew|idea', 1, 'idea')}${btn('Contar un problema', 'fbNew|bug', 0, 'triangle-alert')}${(fbList || []).length ? btn(`Mis mensajes (${fbList.length})`, 'fbMine', 0, 'chat') : ''}</div>
    <p class="info muted">También desde la web: playnido2.github.io/playnido. No pongas contraseñas ni datos personales.</p>`;
}
async function fbAct(k, v) {
  if (k === 'fbNew') keyboard(v === 'bug' ? 'Cuenta el problema' : 'Cuenta tu idea', v === 'bug' ? 'Qué pasa y qué estabas haciendo. Cuanto más claro, mejor.' : 'Qué te gustaría que hiciera Playnido.', async t => {
    t = String(t || '').trim(); if (t.length < 5) { sound('error'); toast('Escribe un poco más'); return; }
    const r = await api.fbSend(v, t, ''); if (r.error) return pnErr(r);
    if (r.queued) { sound('toggle'); toast('Sin conexión: se enviará solo cuando vuelva internet'); return; }
    sound('toggle'); toast('Enviado. Te avisaremos cuando te respondan'); fbList = null; await fbCheck(); render();
  });
  else if (k === 'fbMine') {
    if (!fbList) await fbCheck();
    overlay(`<h2>Mis mensajes</h2>${(fbList || []).map(t => `<div class="fbt"><div class="kicker"><span>${t.kind === 'bug' ? 'Problema' : t.kind === 'idea' ? 'Idea' : 'Otro'}</span> · <span>${t.state === 'answered' ? 'Respondido' : t.state === 'closed' ? 'Cerrado' : 'Esperando respuesta'}</span></div>
      ${t.messages.map(m => `<div class="fbm ${m.dev ? 'dev' : ''}"><small><span>${m.dev ? 'Playnido' : 'Tú'}</span> · <span>${fmtDate(m.t / 1000)}</span></small>${esc(m.body)}</div>`).join('')}
      ${t.state !== 'closed' ? `<div class="actions">${btn('Responder', 'fbRe|' + t.token, 0, 'chat')}</div>` : ''}</div>`).join('') || '<p>Aún no has enviado nada.</p>'}
      <div class="actions">${btn('Cerrar', 'close', 1)}</div>`);
    for (const t of fbList || []) if (t.fresh) { api.fbSeen(t.token, t.messages.filter(m => m.dev).length); t.fresh = 0; }
  }
  else if (k === 'fbRe') { closeOv(); keyboard('Tu respuesta', '', async t => { t = String(t || '').trim(); if (!t) return; const r = await api.fbReply(v, t); if (r.error) return pnErr(r); sound('toggle'); toast('Enviado'); fbList = null; fbCheck(); }); }
}
// ---------- menú de Options (en un juego): jugando, pasado, no lo tengo ----------
let optKey = null;
const gameByKey = k => (k.startsWith('cg:') ? (consoleGames().find(x => 'cg:' + x.key === k) || unified().find(x => 'cg:' + x.key === k)) : (lib() || []).find(x => x.key === k)) || mkGhost(k);   // (mkGhost: de tus listas, sin estar en este PC)
const optHint = () => '';   // (sin la línea «Jugando · Pulsa Options…»: Options sigue funcionando)
function options() {
  if (launchingNow || $('ov').classList.contains('show') || !['juegos', 'consola'].includes(tab)) return;
  const a = document.activeElement;
  const k = a && a.closest('#rail') ? a.dataset.k : lastKey[tab];
  if (!k || k.startsWith('_')) return;
  const g = gameByKey(k); if (!g) return;
  optKey = k; const m = markOf(k);
  sound('select');
  overlay(`<div class="kicker">Opciones</div><h2>${esc(g.title)}</h2>
    <div class="actions pick">${m === 'playing' ? btn('Quitar de Jugando', 'mark|none', 1, 'play') : btn('Lo estoy jugando', 'mark|playing', 1, 'play')}${m === 'done' ? btn('Quitar de Pasados', 'mark|none', 0, 'trophy') : btn('Ya me lo he pasado', 'mark|done', 0, 'trophy')}${btn('No lo tengo', 'mark|hidden', 0, 'eye-off')}${canUninst(g) ? btn('Desinstalar', 'uninst|ask', 0, 'trash-2') : ''}${btn('Cancelar', 'close', 0)}</div>`);
  // (12-12-2026, el usuario: «añade botón de quitar OptiScaler para borrarlo de los archivos») si el juego lo tiene -puesto por Playnido, a mano
  // o con un mod-: sale en cuanto se sabe (mirar la carpeta tarda un poco)
  if (g.installed && !k.startsWith('cg:')) api.fpsObj('osFind', k).then(r => {
    if (!r || !(r.managed || r.foreign) || optKey !== k || !$('ov').classList.contains('show')) return;
    const box = $('panel').querySelector('.actions.pick'), c = box && box.querySelector('[data-act="close"]');
    if (c && !box.querySelector('[data-act^="osWipe|"]')) c.insertAdjacentHTML('beforebegin', btn('Quitar OptiScaler', 'osWipe|ask', 0, 'trash-2'));
  }).catch(() => {});
}
// (11-12-2026, el usuario: «dándole a Opciones sobre un juego de nuestro ordenador, da opción de desinstalar») los juegos instalados de una
// tienda (no los añadidos a mano ni los de las consolas): lo hace su tienda o su desinstalador, que preguntan antes (main.js, 'uninstall')
const canUninst = g => !!g && g.installed && !String(g.key).startsWith('own:') && g.store !== 'custom' && !!STORE[g.store];
const UNINST_HOW = { steam: 'Steam', xbox: 'Configuración de Windows', riot: 'Riot Client', epic: 'Epic Games' };
// ---------- desinstalar: cómo va ----------
// (12-12-2026, el usuario: «Lo de desinstalar no está muy fino: no se sabe bien si se ha borrado o se está borrando o qué, y creo que no
// funciona») el aviso de Desinstalar se queda y dice en cada momento qué pasa (main.js → lib/uninst.js, «uninst»): qué se ha abierto, qué
// hay que hacer en esa ventana, si se está borrando y, al final, «Desinstalado» (comprobado: ya no está) o por qué no y qué hacer. Se puede
// seguir en Playnido mientras (la tarjeta del juego dice «Desinstalando…» y, al cerrar el aviso, cada paso sale abajo); al acabar, la
// biblioteca se pone al día sola. Todo con el mando: el aviso es como los demás
// (unJob y unEnd, arriba junto a btn: la tarjeta -tile- los usa)
const UN_OPEN = { steam: 'Abriendo Steam…', epic: 'Abriendo tu biblioteca de Epic Games…', xbox: 'Windows lo está desinstalando…', settings: 'Abriendo Configuración de Windows…', riot: 'Abriendo el Riot Client…', uninst: 'Abriendo su desinstalador…' };
const UN_WHY = {
  none: 'No se ha encontrado su desinstalador: desinstálalo desde su tienda o desde Configuración de Windows › Aplicaciones.',
  nodialog: 'Steam no ha abierto su ventana de desinstalar. Comprueba que Steam funciona y vuelve a intentarlo.',
  noepic: 'Epic Games no se ha abierto. Ábrelo, inicia sesión y vuelve a intentarlo.',
  noopen: 'Su desinstalador no se ha abierto. Vuelve a intentarlo o desinstálalo desde su tienda.',
  noperm: 'Windows pedía permiso de administrador y no se ha dado. Vuelve a intentarlo y acéptalo.',
  xbox: 'Windows no ha podido quitarlo. Desinstálalo desde Configuración de Windows › Aplicaciones o desde la app Xbox.',
  stuck: 'Se ha empezado a borrar, pero se ha parado y sigue ahí. Vuelve a intentarlo o desinstálalo desde su tienda.',
  timeout: 'Ha pasado mucho rato y sigue ahí. Mira la ventana de su desinstalador o de su tienda.',
  running: 'El juego está abierto: ciérralo antes de desinstalarlo.',
  busy: 'Ya se está desinstalando otro juego: espera a que acabe.',
  already: 'Ya se está desinstalando.',
  nogame: 'Este juego ya no está en la biblioteca.',
  error: 'Algo ha fallado. Vuelve a intentarlo.',
};
const UN_PAD = 'El mando la maneja como las apps (Ⓐ pulsa · Ⓑ atrás).';
// → { st: lo que pasa, hint: qué hacer, ic, cls }
function unText(j) {
  const how = j.how || (j.store === 'steam' ? 'steam' : j.store === 'epic' ? 'epic' : j.store === 'xbox' ? 'xbox' : 'uninst');
  const busy = { ic: 'refresh-cw', cls: 'busy' };
  switch (j.stage) {
    case 'start': return { ...busy, st: 'Preparando…', hint: '' };
    case 'open': return { ...busy, st: UN_OPEN[how] || UN_OPEN.uninst,
      hint: how === 'epic' ? 'Si Epic Games estaba cerrado, tarda un poco: se pone al día e inicia sesión.' : how === 'settings' ? 'Windows no ha podido quitarlo solo: hazlo en Configuración.' : how === 'xbox' ? 'Lo hace Windows, como el botón «Desinstalar» de Configuración.' : how === 'steam' ? '' : 'Si Windows pide permiso de administrador, acéptalo.' };
    case 'dialog':
      // (12-12-2026: sin «cruceta para moverte»: Steam no marca qué botón está elegido; Ⓐ es siempre «Desinstalar» -pad.exe, «appdlg»-)
      if (how === 'steam') return { ...busy, st: 'Steam pregunta si lo desinstalas', hint: 'En su ventana: Ⓐ desinstala · Ⓑ cancela.' };
      if (how === 'epic') return { ...busy, st: 'Tu biblioteca de Epic Games está abierta', hint: 'Busca el juego, pulsa sus tres puntos › Desinstalar y confírmalo. ' + UN_PAD };
      if (how === 'settings') return { ...busy, st: 'Configuración de Windows está abierta', hint: 'Pulsa «Desinstalar» y confírmalo. ' + UN_PAD };
      return { ...busy, st: 'Su desinstalador está abierto', hint: j.admin ? 'Confírmalo en su ventana con el ratón o el teclado: va como administrador y Windows no deja usar el mando en ella.' : 'Confírmalo en su ventana. ' + UN_PAD };
    case 'admin': return { ic: 'shield-alert', cls: 'busy', st: 'Windows pide permiso de administrador', hint: 'Acéptalo con el ratón o el teclado: esa ventana de Windows no deja usar el mando (tampoco el desinstalador, si va como administrador).' };
    case 'removing': return { ...busy, st: how === 'xbox' ? 'Windows lo está desinstalando…' : 'Borrando los archivos…', hint: 'Puedes seguir en Playnido: se avisa al acabar.' };
    case 'waiting': return { ...busy, st: 'Comprobando si Steam lo desinstala…', hint: 'Si lo has cancelado en Steam, no se quita nada.' };
    case 'done': return { ic: 'circle-check', cls: 'done', st: 'Desinstalado', hint: `${j.title} ya no está en este PC.` };
    case 'cancel': return { ic: 'triangle-alert', cls: 'bad', st: 'No se ha desinstalado', hint: 'Sigue instalado: se ha cerrado sin quitarlo (¿lo has cancelado?). Puedes volver a intentarlo.' };
    case 'stopped': return { ic: 'x-circle', cls: 'bad', st: 'Ya no se espera', hint: 'Lo que esté abierto sigue a lo suyo. Si al final se desinstala, sale así en la biblioteca la próxima vez que se mire.' };
    default: return { ic: 'triangle-alert', cls: 'bad', st: 'No se ha podido desinstalar', hint: UN_WHY[j.why] || UN_WHY.error, code: j.detail || '' };
  }
}
function unActs(j) {
  if (!unEnd(j)) return ['busy', btn('Seguir en Playnido', 'close', 1, 'arrow-back') + btn('Dejar de esperar', 'unStop', 0, 'x')];
  if (j.stage === 'done' || j.stage === 'stopped') return ['ok', btn('Aceptar', 'close', 1, 'check')];
  const again = j.stage === 'cancel' || !['running', 'busy', 'already', 'nogame', 'none'].includes(j.why);
  return [again ? 'again' : 'end', (again ? btn('Volver a intentarlo', 'uninst|retry', 1, 'rotate-ccw') : '') + btn('Cerrar', 'close', !again, 'x')];
}
const unLine = x => `${x.cls === 'busy' ? `<span class="spin">${I(x.ic)}</span>` : I(x.ic)}<span>${esc(x.st)}</span>`;
const unHintH = x => esc(x.hint) + (x.code ? ` <span class="muted">(${esc(x.code)})</span>` : '');   // (el código de Windows, aparte: el texto se traduce entero)
// El aviso: se abre (fresh) o, si ya está, se cambia en su sitio sin perder el botón elegido
function unShow(fresh) {
  const j = unJob; if (!j) return false;
  const x = unText(j), [sig, acts] = unActs(j), p = $('panel');
  const cur = $('ov').classList.contains('show') && p.querySelector('[data-unk]');
  if (cur && cur.dataset.unk === j.key) {
    const s = p.querySelector('.unSt'); s.className = 'unSt ' + x.cls; s.innerHTML = unLine(x);
    p.querySelector('.unHint').innerHTML = unHintH(x);
    const a = p.querySelector('.unActs');
    if (a.dataset.sig !== sig) { const had = a.contains(document.activeElement) || !p.contains(document.activeElement); a.innerHTML = acts; a.dataset.sig = sig; if (had) { const f = a.querySelector('.f'); f && f.focus(); } }
    return true;
  }
  if (!fresh) return false;
  if (cur) closeOv();
  overlay(`<div class="kicker" data-unk="${esc(j.key)}">${I('trash-2')} Desinstalar</div><h2>${esc(j.title)}</h2>
    <p class="unSt ${x.cls}">${unLine(x)}</p><p class="info muted unHint">${unHintH(x)}</p>
    <div class="actions pick unActs" data-sig="${sig}">${acts}</div>`);
  return true;
}
// En la tarjeta del juego, mientras dura
function unBadge() {
  const k = unJob && !unEnd(unJob) ? unJob.key : null;
  for (const el of document.querySelectorAll('#rail .tile .unb')) if (el.parentElement.dataset.k !== k) el.remove();
  const t = k && $('rail') && $('rail').querySelector(`.tile[data-k="${CSS.escape(k)}"]`);
  if (t && !t.querySelector('.unb')) t.insertAdjacentHTML('beforeend', '<span class="unb">Desinstalando…</span>');
  // (modo escritorio: su lista, como al abrirse o cerrarse un juego)
  if (deskLib() && (k || document.querySelector('#dGrid .run.un, .dCard .run.un, .dRow .run.un'))) deskList();
}
let unPadFwd = false;
function unUpdate(d) {
  if (!d || !d.key) return;
  const was = unJob && unJob.key === d.key ? unJob : null;
  if (was && was.stage === d.stage && unEnd(was)) return;
  unJob = { ...(was || {}), ...d };
  // (Steam: su ventana con el mando desde aquí, como al instalar -poll, padFwd-)
  if (d.stage === 'dialog' && d.fwd) { padFwd = true; unPadFwd = true; }
  else if (unPadFwd) { padFwd = false; unPadFwd = false; }
  unBadge();
  const shown = unShow(false);
  const x = unText(unJob);
  if (unEnd(unJob)) {
    sound(d.stage === 'done' ? 'start' : 'error');
    if (d.stage === 'done') unRefresh(d.key);
    if (!shown) {
      // (con otro aviso abierto, no se tapa: abajo; si no hay nada encima, el resultado en grande)
      const END = { done: '{0}: desinstalado', cancel: '{0}: no se ha desinstalado', fail: '{0}: no se ha podido desinstalar' };
      if ($('ov').classList.contains('show') || inDetail()) { if (END[d.stage]) toast(END[d.stage].replace('{0}', unJob.title)); }
      else unShow(true);
    }
  } else if (!shown && ['dialog', 'admin', 'removing'].includes(d.stage)) toast(x.st);
}
// La biblioteca al día sin él: al momento (main.js ya lo ha quitado de la suya) y luego mirando las tiendas otra vez, por si cambió algo más.
// (render no pinta con un aviso encima ni conviene con la ficha de un juego abierta: se espera a que se cierren)
function unRefresh(key) {
  if (games) games = games.filter(g => g.key !== key);
  const paint = () => { if (inDetail() || $('ov').classList.contains('show')) { setTimeout(paint, 1500); return; } render(); };
  paint();
  api.scan().then(g => { if (Array.isArray(g) && JSON.stringify(g) !== JSON.stringify(games)) { games = g; paint(); } }).catch(() => {});
}
api.on('uninst', unUpdate);
// (la ventana recargada a medias de uno: cómo va)
api.uninstState().then(s => { if (s && !unJob) { unJob = { ...s }; unBadge(); } }).catch(() => {});
const storeExpanded = () => document.body.classList.contains('shopDetail');
const inDetail = () => (storeExpanded() || document.body.classList.contains('gdetail')) && !$('ov').classList.contains('show');   // (ficha del juego abierta: LB/RB y las pestañas quietos)
// (con los primeros pasos delante no: los cerraban y la configuración se quedaba a medias hasta la próxima vez que se abriera Playnido)
function cycle(n) { if (launchingNow || inDetail() || ($('ov').classList.contains('show') && $('panel').querySelector('[data-setup]'))) return; closeOv(); const T = tabList(), i = T.findIndex(t => t[0] === tab); tab = T[(i + n + T.length) % T.length][0]; sound(n > 0 ? 'tabR' : 'tabL'); render(); if (tab === 'juegos') loadCe(); if (tab === 'consola') { loadCe(); api.ceWarm(); if (rpAny()) loadRp(); } if (tab === 'ajustes') loadRp(); }
// (el usuario: "la barra de arriba de los filtros es horrible") la barra de la Tienda en una línea, por grupos: lo de descubrir, las tiendas
// (con su logo), los géneros en un solo botón que abre la lista, y Buscar a la derecha. LB / RB siguen pasando por todas
const SEC_MAIN = [['populares', 'star'], ['ofertas', 'discount'], ['novedades', 'news'], ['seguimiento', 'eye']];
const SEC_EXTRA = [['chollos','price-tag'],['claves','key'],['saldo','wallet']];
const SEC_PLAT = [['nintendo', 'switch'], ['playstation', 'playstation'], ['xbox', 'xbox'], ['epic', 'epic'], ['gog', 'gog']];
const SEC_GEN = ['accion', 'aventura', 'rpg', 'shooter', 'deportes', 'carreras', 'estrategia', 'simulacion', 'terror', 'indie'];
const secName = k => (SECS.find(x => x[0] === k) || [])[1] || k;
// (12-12-2026, el usuario: «en la Tienda/biblioteca la tarjeta de Cyberpunk enseña 59,99 € y al entrar en la ficha 17,99 €») las ofertas de
// un juego, las mismas para su ficha y para su tarjeta de la fila (priceSum). Antes la tarjeta enseñaba el precio de Steam de la fila (59,99 €)
// y la web de claves más barata (sin el precio que pagas), y la ficha además las demás tiendas oficiales: Epic, a 17,99 € (de IsThereAnyDeal),
// era la más barata. d: su ficha (details) o, sin ella, lo de la fila (rowD). Lo de la fila (keyP: lib/storeapi.js keyBatch, que ya trae
// también Epic, GOG, EA y Ubisoft; guardado en disco: sin conexión, lo último) completa lo que a la ficha aún le falta (pending, partial).
// Todas en la moneda de tu región (lo que una tienda da en otra se pasa con el cambio del día: approx, «≈»), de más barata a más cara
const offerIndexes = new WeakMap();
function directOffer(store, key) {
  const list = shop[CON_SEC[store] || store];
  if (!list) return null;
  let index = offerIndexes.get(list);
  if (!index || index.size !== list.length) {
    const rows = new Map();
    for (const r of list) {
      if (!r || r.store !== store) continue;
      const name = baseTitle.key(r.title);
      rows.set(name, rows.has(name) ? null : r);
    }
    index = {size: list.length, rows};
    offerIndexes.set(list, index);
  }
  return index.rows.get(key);
}
function gameOffers(id, x, d) {
  const offers = [], p = (d && d.price) || x.price, pcT = d.console === '25' || d.console === '7', tO = tOff[id];
  // (10-12-2026, el usuario: «haz que haya los precios de todo») sin precio, por qué: aún no ha salido, la tienda no lo vende ahora o
  // no se ha podido saber (sin conexión): note
  // (12-12-2026: sin «Ver precio»: la de su propia tienda sin contestar sale como «Sin precio aún», y su botón abre su ficha igual)
  const why = soon => soon ? 'Próximamente' : 'Sin precio aún';
  if (d.console) offers.push({ id: d.console, name: shopName(d.console), eur: x.price ? x.price.final : null, disc: x.price && x.price.discount, was: x.price && x.price.initial, note: why(x.pst === 'soon', x.pst !== 'off'), act: `buy|own|${id}`, icon: 'gamepad-2' });
  else if (shopOn('1')) offers.push({ id: '1', name: d.free ? 'Gratis en Steam' : 'Steam', eur: d.free ? 0 : p ? p.final : null, approx: !d.free && !!(p && p.approx), disc: p && p.discount, was: p && p.initial,
    note: why(d.soon || x.pst === 'soon', (!!d.title && !d.partial) || x.pst === 'none'), act: `buy|1|${id}`, icon: 'shopping-cart',
    wait: !p && !d.free && (x.pst === 'wait' || x.pst === 'retry' || (!x.pst && (!!d.rowOnly || (d.need || []).includes('st')))) });
  const others = (d.others || []).slice(), K = (keyP[id] || {}).v || [];
  // (12-12-2026) mientras GOG no contesta, el precio suyo de la última vez (shopLearn), con el enlace de su feed si lo hay, como en la ficha
  const gg = !x.store && (d.rowOnly || (d.need || []).includes('gog')) ? ((shopKnown[id] || {}).d || {}).gog : null, fd = gg && K.find(o => o.s === '7' && o.src === 'feed');
  if (gg && !others.some(z => z.storeID === '7' && z.eur != null)) others.push({ storeID: '7', eur: gg.eur, disc: gg.disc, url: fd ? fd.url : gg.url, url0: fd ? gg.url : null, src: fd ? 'feed' : null });
  if (d.rowOnly || d.pending || d.partial || (pcT && !(tO && tO.done)))
    for (const o of K) if (!others.some(z => z.storeID === o.s && z.eur != null)) others.push({ storeID: o.s, eur: o.eur, cur: o.cur || null, orig: o.orig, disc: o.disc || 0, src: o.src, drm: o.drm || '', at: o.at || 0, url: o.url, url0: o.url0 || null });
  // (GOG, de su tienda; las demás de PC, del servidor de Playnido -src: de dónde viene cada oferta, para abrirla con su enlace-; Epic sin
  // precio si IsThereAnyDeal no lo tiene: se abre su ficha, «Ver precio». La clave, de dónde es -drm: Steam, Epic…- si la tienda lo dice)
  // (12-12-2026, el usuario: «¿por qué das la opción de ver precio si no hay stock? ¿No puedes poner los precios que hay directamente?») las
  // demás tiendas, solo con precio: sin él -Epic, que sale siempre aunque no lo venda; una tienda que no lo tiene-, no salen
  // (12-12-2026, el usuario) Key4Games, aunque aún no se sepa su precio: su búsqueda de ese juego. No en los gratis ni en los de consola
  if (!d.console && !d.free && !d.soon && shopOn('key4games') && !others.some(o => o.storeID === 'key4games' && o.eur != null))
    // (12-12-2026, el usuario: «¿No puedes filtrar por llaves canjeables…?») con su catálogo leído entero (el servidor lo dice: full -lib/storeapi.js-, none)
    // y sin oferta suya, su búsqueda no lleva a una clave -salen cuentas y otras cosas-: se dice que ahora no tiene clave de este juego
    // (14-12-2026, el usuario: «en la ficha de Resident Evil 4 (2023) sigue apareciendo la clave de Key4Games del RE4 antiguo») sin una clave suya que se
    // sepa que es de este juego, su búsqueda tampoco: «Resident Evil 4» en su buscador da primero la de 2005. Mientras llega, «Buscando precio…»; si no
    // llega ninguna fiable, que ahora no tiene clave de este juego. Nunca un botón a su búsqueda
    { const w = pnWait(id, x, d); offers.push({ id: 'key4games', name: 'Key4Games', eur: null, note: w ? '' : 'Ahora no tiene clave de este juego', act: '', none: !w, icon: 'key', wait: w }); }
  for (const o of others.filter(o => o.eur != null && shopOn(o.storeID) && SHOPS.some(s => s[0] === o.storeID) && o.storeID !== d.console && o.storeID !== 'ig'))
    offers.push({ id: o.storeID, name: shopName(o.storeID), eur: o.eur != null ? o.eur : null, approx: !!o.approx, cur: o.cur || null, orig: o.orig, disc: o.disc, src: o.src, url: o.url || null, url0: o.url0 || null,
      act: `buy|${o.storeID}|${id}`, icon: 'store', kplat: isKeyShop(o.storeID) ? keyPlat(o.drm) : null });
  // (10-12-2026: sin el servicio de precios de las webs de claves -pnOff, o sin contestar-, las elegidas salían como enlace a su búsqueda,
  // «Ver precio». 12-12-2026, el usuario: «¿por qué das la opción de ver precio…?»: ya no; la ficha dice que no responden y se vuelve a mirar)
  // (las tiendas de las demás consolas: consP, lo que la ficha les ha preguntado; también solo con precio)
  for (const { o } of Object.values(consP[id] || {})) if (o && o.price != null && shopOn(o.store) && o.store !== d.console) offers.push({ id: o.store, name: shopName(o.store), eur: o.price, disc: o.discount, was: o.initial, url: o.url || null, act: `buy|${o.store}|${id}`, icon: 'gamepad-2' });
  // Instant Gaming: siempre, destacada (11-12-2026, el usuario: «instant es la más importante»). Con su precio si su servicio lo da
  // (lib/keyprices.js: solo juegos de PC, al abrir su ficha; se abre su ficha con el afiliado); si no, un enlace a su búsqueda de ese juego
  const igo = shopOn('ig') && (!d.console || pcT) ? igPcOf(id, d, others).o : null;
  // (sin precio, no va en la tarjeta de claves: sale debajo su botón «Ver precio en Instant Gaming»; las dos cosas a la vez era repetir)
  if (igo) offers.push({ id: 'ig', name: shopName('ig'), eur: igo.eur, cur: igo.cur || null, orig: igo.orig, disc: igo.disc, ed: igo.ed || '', src: 'ig', act: `buy|ig|${id}`, icon: 'store', kplat: keyPlat(igo.drm), hi: 1, at: igo.at || 0 });
  // el precio que pagas (descuento del código de afiliado y gastos). Nunca en las de IsThereAnyDeal: sus condiciones no dejan cambiar
  // sus precios, y su enlace no lleva el código de Playnido
  // (13-12-2026: una oferta en euros vista desde otra moneda -Key4Games en Estados Unidos-: su precio en euros con los gastos, y el pasado a tu moneda igual)
  for (const o of offers) {
    if (o.src === 'itad' || o.eur == null) continue;
    if (o.cur === 'EUR' && o.orig > 0) { const v = payPrice(o.id, o.orig); if (v !== o.orig) { o.eur = +(o.eur * v / o.orig).toFixed(2); o.orig = v; o.adj = true; } continue; }
    const v = payPrice(o.id, o.eur); if (v !== o.eur) { o.eur = v; o.adj = true; }
  }
  // Conservar los enlaces directos de las otras tiendas de la ficha agrupada.
  if (tab === 'tienda' && x.title) {
    const key = baseTitle.key(x.title);
    for (const store of CONSOLE_SHOPS) {
      if (store === x.store || !shopOn(store)) continue;
      const row = directOffer(store, key);
      if (!row?.url) continue;
      const i = offers.findIndex(o => o.id === store);
      if (i >= 0 && offers[i].eur != null) continue;
      const offer = { id: store, name: shopName(store), eur: row.price?.final ?? null, disc: row.price?.discount, was: row.price?.initial, note: why(row.pst === 'soon'), act: 'buy|own|' + row.id, icon: 'gamepad-2' };
      if (i < 0) offers.push(offer); else offers[i] = offer;
    }
  }
  offers.sort((a, b) => (a.eur == null) - (b.eur == null) || a.eur - b.eur);
  return offers;
}
// (lo de la fila de un juego cuya ficha aún no se ha abierto: su precio -x.price-, las demás tiendas y las webs de claves -keyP- y, los de las
// secciones Epic y GOG, lo que ya se haya pedido por su nombre -tOff-). (12-12-2026) Y lo guardado de otra vez que se miró (shopKnown): el texto de su ficha
// y, si no viene de una fila, su precio de Steam
const rowD = x => {
  const k = shopKnown[x.id] || {}, f = k.d || {}, st = !x.price && !x.pst && k.st && k.st.price;
  return { rowOnly: true, title: f.title || '', desc: x.desc || f.desc || '', genres: x.genres && x.genres.length ? x.genres : f.genres || [], date: f.date || '', free: !x.store && !!(x.price ? x.price.final === 0 : f.free),
    soon: !x.store && (x.pst === 'soon' || (!x.pst && !x.price && !!f.soon)), price: st || null, console: x.store || null, others: (x.store && tOff[x.id] && tOff[x.id].others) || [] };
};
// Lo que enseña la tarjeta: la tienda oficial más barata (lo que en su ficha sale como «Más barato» en «Tiendas oficiales») y la web de
// claves más barata (la de «Claves» o Instant Gaming), las dos de gameOffers con su ficha si ya se ha abierto: siempre lo mismo que la ficha
function priceSum(x) {
  const L = gameOffers(x.id, x, details[x.id] || rowD(x)).filter(o => o.eur != null);
  // (en las secciones de consola, también la clave de Instant Gaming de esa consola, si ya se ha mirado su ficha)
  const po = CONSOLE_SHOPS.includes(x.store) && shopOn('ig') ? igOfferFor(x.id, null, x.store) : null;
  return { off: L.find(o => !isKeyShop(o.id)) || null, key: L.find(o => isKeyShop(o.id)) || (po && { ...po, name: shopName('ig') }) || null };
}
const sumPrice = o => o.eur === 0 ? 'Gratis' : o.cur ? moneyFmt(o.orig, null, o.cur) : `${o.approx || igOld(o) ? '≈ ' : ''}${eur(o.eur)}`;
// (10-12-2026, el usuario: «No entiendo porque no ponen los precios en la tienda, haz que haya los precios de todo») la pastilla de cada
// juego de la Tienda: su precio (con el descuento), «Gratis», «Próximamente» o «Sin precio aún»; nunca vacía. Y se ve en todos, no solo en
// el elegido (style.css: .tile.pr); con descuento, en verde (.dc). (12-12-2026) El de la tienda oficial más barata (priceSum), con el
// icono de esa tienda delante si no es la del juego (Epic en un juego de Steam: ico)
// (11-12-2026, el usuario: «Siguen sin aparecer los precios de las tiendas de claves y es lo que más necesito porque es lo que me da dinero
// con mis enlaces de afiliado») encima, la web de claves más barata de las que tienes elegidas (e Instant Gaming): «desde 12,99 €»
// y la tienda (k2). Solo juegos de PC (Steam, Epic, GOG): null = sin pastilla
const keyPC = x => !x.store || x.store === '25' || x.store === '7';
function tilePrices(x) {
  // (12-12-2026, el usuario: «que salga la que sea más barata en el icono del juego») un solo precio, el más barato de verdad: el de la tienda oficial o
  // el de la web de claves, con el icono de su tienda (las de claves no tienen logo que se pueda usar: una llave y, encima, su nombre)
  const s = priceSum(x), k = s.key && (!s.off || s.key.eur < s.off.eur) ? s.key : null, o = k || s.off;
  return {
    badge: o ? `${o.disc > 0 ? `−${o.disc} % · ` : ''}${sumPrice(o)}` : x.pst === 'soon' ? 'Próximamente' : x.pst === 'wait' || x.pst === 'retry' ? 'Buscando precio…' : 'Sin precio aún',
    // (13-12-2026, el usuario: «el juego cuyo mejor precio está en Steam, GOG… debe llevar el icono de esa tienda, igual que el de Epic») siempre el
    // de la tienda del mejor precio, también si es la del juego: su logo tal cual (Simple Icons, CC0, en renderer/icons.js: sin conexión) si lo hay
    // y, si no -Instant Gaming, Key4Games, Microsoft Store…-, un icono genérico (llave o tienda) con su nombre debajo
    ico: o ? (B(SHOP_BRAND[o.id]) || I(k ? 'key' : 'store')) + '&nbsp;' : '',
    k2: k ? shopName(k.id) : o && !B(SHOP_BRAND[o.id]) ? shopName(o.id) : '',
    dc: !!(o && o.disc > 0),
  };
}
// (12-12-2026) las imágenes, del tamaño al que se ven: las carátulas de la tienda de Xbox vienen a 1440 × 2160 -20 MB la fila- y sus fondos en 4K; se le pide
// el suyo. Las de Steam, las dobles solo en las pantallas que las aprovechan (una carátula: style.css, .tile)
const artW = (u, w) => u && /^https:\/\/store-images\.s-microsoft\.com\/[^?]+$/.test(u) ? `${u}?q=90&w=${w}` : u;
const tileImg = x => Math.min(210, Math.max(120, innerWidth / 10)) * devicePixelRatio > 330 ? x.tile2 || artW(x.tile, 640) : artW(x.tile, 400);
const bgImg = x => innerWidth * devicePixelRatio > 2000 ? x.hero : artW(x.hero, 1920);
const shopTile = x => { const t = tilePrices(x); mcAsk([x]); return tile('s:' + x.id, 'showOffers', { img: tileImg(x), wideArt: x.wideArt, title: baseTitle(x.title), badge: t.badge, bico: t.ico, badge2: t.k2, mc: mcLabel(x), cls: 'pr' + (t.dc ? ' dc' : '') }); };
// (13-12-2026) la Tienda ordenada por la nota de Metacritic (prefs.sSort = 'mc'), en las secciones de juegos de Steam

const SHOP_SORTS = [['store','Orden de la tienda','store'], ['low','Precio más bajo','price-tag'], ['sale','Mayor descuento','discount'], ['mc','Nota de Metacritic','star'], ['az','Título de la A a la Z','list']];
const priceRank = new Map(), sectionFocus = new Map();
let searchStatus = null;
function sSorted(list) {
  const order=prefs.sSort;
  if (!order || order === 'store') return list;
  const scope='shop:'+sec;
  if (order==='mc') return list.slice().sort((a,b)=>mcSortOf(b,scope)-mcSortOf(a,scope));
  if (order==='az') return list.slice().sort((a,b)=>a.title.localeCompare(b.title,i18n.loc(),{sensitivity:'base',numeric:true}));
  // Congelar las posiciones mientras llegan precios. Volver a ordenar actualiza el orden.
  if (!['low','sale'].includes(order)) return list;
  const rank = x => {
    const key = order+'|'+x.id;
    if (!priceRank.has(key)) {
      const {off,key:deal}=priceSum(x);
      const offer=deal && (!off || deal.eur<off.eur) ? deal : off;
      priceRank.set(key,offer && Number.isFinite(offer.eur) ? (order==='sale' ? -(+offer.disc || 0) : offer.eur) : Infinity);
    }
    return priceRank.get(key);
  };
  return list.slice().sort((a,b)=>rank(a)-rank(b));
}
function enterSection(next) {
  if (!SECS.some(([key])=>key===next)) return;
  closeOv();
  leaveComparison();
  if (lastKey.tienda && !lastKey.tienda.startsWith('_')) sectionFocus.set(secKey(),lastKey.tienda);
  sec=next;
  lastKey.tienda=sectionFocus.get(secKey()) || null;
  render.view=null; sound('tab'); render();
  if (next==='buscar') act('search');
}
async function runSearch(query) {
  const request = searchStatus = {query,busy:true,gen:shopGen};
  const key='buscar:'+query;
  searchTerm=query;
  priceRank.clear();
  lastKey.tienda='_search';
  sec='buscar'; render.view=null; render();
  const response=await api.storeSearch(query).catch(()=>null);
  if (request!==searchStatus || request.gen!==shopGen) return;
  request.busy=false;
  request.failed=!!response?.error || !Array.isArray(response?.items);
  const items=shop[key]=request.failed ? [] : response.items;
  if (items.length) {
    shopLearn(items).then(()=>{if(request.gen===shopGen && shop[key]===items) shopFill(key);}).catch(()=>{});
  }
  if (tab!=='tienda' || secKey()!==key) return;
  lastKey.tienda=items.length?'s:'+items[0].id:'_search';
  render.view=null;render();
}
function searchIntro(){
  setBg(null,'buscar');
  const results=shop[secKey()] || [];
  const title=!searchTerm?'Busca un juego':searchStatus?.busy?'Buscando…':searchStatus?.failed?'No se pudo completar la búsqueda':!results.length?'Sin resultados':'Resultados de búsqueda';
  return `<div class="kicker">Tienda · Buscar</div><h1>${title}</h1>
    <p class="info">${searchTerm?'«'+esc(searchTerm)+'»':'Escribe el nombre o parte del título.'}</p>
    <div class="actions">${btn(searchTerm?'Cambiar búsqueda':'Buscar','search',1,'search')}</div>`;
}

// (el usuario: "mejora también la barra de filtros de los juegos, como en la tienda") una línea por grupos: lo tuyo (Todos, Jugando, Pasados,
// Instalados) y las consolas a la vista, con icono; las tiendas y las categorías en un botón cada una que abre su lista; el orden a la derecha
const G_ICO = { all: I('layout-grid'), 'm:playing': I('play'), 'm:done': I('circle-check'), inst: I('hard-drive'), 'c:ps': B('playstation'), 'c:xbox': B('xbox'), 'c:switch': B('switch'),
  'cat:coop': I('users'), 'cat:online': I('globe'), demo: I('ticket') };
const G_SORT_ICO = { recent: I('clock'), az: I('list'), za: I('list'), mc: I('star') };
const gStoreIco = k => B(k.slice(3)) || I('store');
function gamesBar() {
  const cur = gFiltNow(), have = new Set(gFilters.map(f => f[0]));
  const name = k => (G_FILTERS.find(f => f[0] === k) || [])[1] || k;
  const chip = k => `<button class="chip f ${k === cur ? 'on' : ''}" data-act="gFilt|${k}" aria-pressed="${k === cur}" title="${esc(name(k))}">${G_ICO[k] || ''}<span class="cl">${name(k)}</span></button>`;
  const grp = l => l.length ? `<span class="chipGrp">${l.join('')}</span>` : '';
  const pick = (act, ico, label, list) => { if (!list.length) return ''; const on = list.includes(cur);
    return `<button class="chip f ${on ? 'on' : ''}" data-act="${act}" aria-haspopup="dialog" title="${esc(on ? name(cur) : label)}">${on ? (act === 'gStores' ? gStoreIco(cur) : G_ICO[cur] || ico) : ico}<span class="cl">${on ? name(cur) : label}</span><span class="caret">▾</span></button>`; };
  const mine = ['all', 'm:playing', 'm:done', 'inst'].filter(k => have.has(k)).map(chip);
  const cons = ['c:ps', 'c:xbox', 'c:switch'].filter(k => have.has(k)).map(chip);
  const stores = gFilters.filter(f => f[0].startsWith('st:')).map(f => f[0]);
  const cats = ['cat:coop', 'cat:online', 'demo'].filter(k => have.has(k));
  const so = prefs.gSort || 'recent';
  const groups = [grp(mine), cons.length ? `<span class="chipGrp pl">${cons.join('')}</span>` : '', grp([pick('gStores', I('store'), 'Tiendas', stores), pick('gCats', I('layers'), 'Categorías', cats)].filter(Boolean))].filter(Boolean);
  const srch = gSearch ? `<button class="chip f on" data-act="gSearch" title="${esc(gSearch)}">${I('search')}<span class="cl">«${esc(gSearch)}»</span></button><button class="chip f" data-act="gSearchOff" title="Quitar la búsqueda">${I('x')}</button>`
    : `<button class="chip f" data-act="gSearch" title="Buscar">${I('search')}<span class="cl">Buscar</span></button>`;
  return subLt(groups.join('<span class="chipSep"></span>')) +
    `<span class="chipGrp end">${mcRawg()}${srch}<button class="chip f" data-act="gSorts">${G_SORT_ICO[so] || ''}${(G_SORTS.find(x => x[0] === so) || G_SORTS[0])[1]}<span class="caret">▾</span></button>${libraryViewButton()}</span>`;
}
function gPickOv(kicker, title, list, act, curV, ico) {
  overlay(`<div class="kicker">${I('library')} ${kicker}</div><h2>${title}</h2>
    <div class="actions wrap pick">${list.map(([k, l]) => `<button class="btn f ${k === curV ? 'p' : ''}" data-act="${act}|${k}">${ico(k) || ''}${esc(l)}${k === curV ? I('check') : ''}</button>`).join('')}</div>
    <div class="actions pick">${btn('Cerrar', 'close', 0)}</div>`);
}

function navChip(label, action, icon, active, expand=false) {
  return `<button class="chip f ${active?'on':''}" data-act="${esc(action)}" title="${esc(label)}" aria-label="${esc(label)}"${expand?' aria-haspopup="dialog"':''}>${icon || ''}<span class="cl">${esc(label)}</span>${expand?'<span class="caret">▾</span>':''}</button>`;
}
function storeBar() {
  const section=SEC_PLAT.some(([k])=>k===sec) || SEC_GEN.includes(sec);
  const extra=SEC_EXTRA.some(([k])=>k===sec);
  const order=SHOP_SORTS.find(([id])=>id===prefs.sSort) || SHOP_SORTS[0];
  const tabs=SEC_MAIN.map(([k,icon])=>navChip(secName(k),'sec|'+k,I(icon),sec===k)).join('');
  return `${subLt('<span class="chipGrp shopTabs">'+tabs+'</span>')}
    <span class="chipSep"></span><span class="chipGrp">${navChip(section?secName(sec):'Explorar','storeBrowse|catalog',I('layers'),section,true)}
    ${navChip(extra?secName(sec):'Claves y saldo','storeBrowse|keys',I('key'),extra,true)}</span>
    <span class="chipGrp end">${mcRawg()}${['saldo','claves'].includes(sec)?'':navChip(order[0]==='store'?'Ordenar':order[1],'sSort',I('sliders-horizontal'),order[0]!=='store',true)}
    ${navChip('Buscar','sec|buscar',I('search'),sec==='buscar')}</span>`;
}
function browseSheet(group){
  const grid=(title,rows)=>`<h3>${title}</h3><div class="catalogGrid">${rows.map(([key,icon])=>`<button class="btn f ${key===sec?'pri':''}" data-act="secPick|${key}">${icon || ''}${secName(key)}</button>`).join('')}</div>`;
  const pane = group==='catalog' ? `<h2>Explorar</h2>${grid('Plataformas y tiendas',SEC_PLAT.map(([key,brand])=>[key,B(brand)]))}${grid('Géneros',SEC_GEN.map(k=>[k]))}` :
    group==='keys'?`<h2>Claves y saldo</h2><div class="shopChoices">${[
      ['claves','key','Canjear un código','Activa un juego o una tarjeta en tu cuenta.'],
      ['saldo','wallet','Tarjetas de saldo','Consulta importes y precios para tu región.'],
      ['chollos','price-tag','Chollos en claves','Encuentra juegos de PC por debajo del precio oficial.']
    ].map(([k,ico,title,sub])=>`<button class="btn f ${sec===k?'pri':''}" data-act="secPick|${k}">${I(ico)}<span>${title}<small>${sub}</small></span>${I('chevron-right')}</button>`).join('')}</div>`:
    `<h2>Ordenar juegos</h2><div class="shopChoices">${SHOP_SORTS.map(([id,label,ico])=>btn(label,'sortStore|'+id,(prefs.sSort||'store')===id,ico)).join('')}</div>
    <p class="info muted">Se usan los precios disponibles. Vuelve a elegir el orden para incluir las ofertas que hayan llegado después.</p>`;
  overlay(`<div class="kicker">${I('store')} Tienda</div><div class="shopSheet">${pane}</div><div class="actions pick">${btn('Cerrar','close',0,'x')}</div>`);
}
function storeIntro(x,d,owned){
  const {off,key}=priceSum(x), wm=markOf(watchKey(x));
  const genre=[x.platform, ...(d.genres||x.genres||[]).slice(0,3)].filter(Boolean);
  const title=baseTitle(d.title || x.title);
  const price=(offer,kind,icon)=>`<div class="shopRate ${icon}Rate"><div>${I(icon)}<span>${kind}</span></div>
    <strong>${esc(sumPrice(offer))}</strong>${offer.disc>0?`<b>−${Number(offer.disc)} %</b>`:''}
    <span>${esc(offer.name || shopName(offer.id))}${offer.kplat?' · '+esc((IG_PLATS.find(p=>p[0]===offer.kplat)||[])[1] || offer.kplat):''}${offer.adj?' *':''}</span></div>`;
  const old=d.steamAt || (d.stale && d.pricesAt) || shopOld[sec] || Object.values(consP[x.id] || {}).find(c=>c.retry&&c.o)?.at;
  return `<div class="shopFeature">
    <div class="kicker">${esc(genre.length?genre.join(' · '):secName(sec))}${owned.length?`<span class="ok">${I('circle-check')} Ya lo tienes en ${esc(owned.join(', '))}</span>`:''}</div>
    <h1 class="${title.length>28?'long':''}" title="${esc(title)}" data-noi18n>${esc(title)}</h1>
    ${mcLine(x,!x.store ? d.mc : null)}
    ${d.desc || x.desc?`<p class="shopBlurb" data-noi18n>${esc(d.desc || x.desc)}</p>`:''}
    <div class="shopRates">${off?price(off,'Tienda oficial','store'):''}${key?price(key,'Clave','key'):''}
      ${!off&&!key?`<div class="shopPending">${d.soon||x.pst==='soon'?'Próximamente':x.pst==='wait'||d.rowOnly||d.need?.length?WAIT_TXT():'Sin precio confirmado'}</div>`:''}</div>
    ${old?`<small class="shopOld">${I('clock')} Precios guardados · ${esc(new Date(old).toLocaleDateString(i18n.loc()))}</small>`:''}
    ${off?.adj||key?.adj?'<small class="shopOld">* Incluye el descuento de afiliado y los gastos de la tienda.</small>':''}
    <div class="actions">${btn('Comparar precios','showOffers',1,'store')}
      ${!wm||wm==='watch'?btn(wm?'Quitar de Seguimiento':'Seguir juego','watch|'+x.id,0,wm?'eye-off':'eye'):''}
    </div></div>`;
}
function openComparison(){
  const k=lastKey.tienda;
  if (tab!=='tienda' || !k?.startsWith('s:') || storeExpanded()) return;
  document.body.classList.add('shopDetail');
  const h=$('hero');
  h.scrollTop=0; heroRefresh(k);
  const target=h.querySelector('.bgrid .f') || h.querySelector('.actions .f') || h.querySelector('.offerTop .f');
  target?.focus({preventScroll:true});
  if (target) heroReveal(target);
  heroIn();
}
function leaveComparison(){
  if(!storeExpanded()) return;
  document.body.classList.remove('shopDetail');
  $('hero').scrollTop=0;
  if(tab==='tienda' && lastKey.tienda?.startsWith('s:')) heroRefresh(lastKey.tienda);
}

// (el usuario: «en las pestañas de Tienda y Juegos -Populares, Ofertas; Todos, Jugando…- pon como arriba lo de RB, pero con LT y RT»)
// LT / RT pasan por las secciones de la Tienda y por los filtros de Juegos, y se dice a los lados de su barra
const subLt = h => h && !desk() ? `<span class="lb lt">LT</span>${h}<span class="lb lt">RT</span>` : h;
function cycleSec(n) {
  if (inDetail() || $('ov').classList.contains('show')) return;
  if (tab==='noticias') return newsCycle(n);
  if (tab === 'amigos') {
    const buttons = [...$('sub').querySelectorAll('[data-act^="frSrc|"], [data-act^="frTab|"]')];
    if (!buttons.length) return;
    const i = buttons.findIndex(b => b.classList.contains('on'));
    return act(buttons[(Math.max(0,i) + n + buttons.length) % buttons.length].dataset.act);
  }
  const panes=homePanes();
  if(panes.length){
    const i=panes.findIndex(([k])=>k===activePane());
    return openPane(panes[(Math.max(i,0)+n+panes.length)%panes.length][0]);
  }
  // (el usuario: «en género al darle a RT o LT cambia de géneros; hay que darle a la A para elegir géneros, no con LT y RT, y en lo de
  // tiendas pasa lo mismo») LT / RT solo pasan por los botones que se ven en la barra; los géneros, las tiendas y las categorías se
  // eligen abriendo su lista con A. Desde un género (o una tienda), LT / RT siguen desde donde está su botón
  if (tab === 'tienda') {
    const l = SEC_MAIN.map(x=>x[0]);
    let i = l.indexOf(sec); if (i < 0) i = n > 0 ? l.length - 1 : l.length;
    enterSection(l[(i + n + l.length) % l.length]); return;
  }
  if (tab === 'juegos' && lib() && gFilters.length > 1) {
    const l = gFilters.map(f => f[0]).filter(k => !k.startsWith('st:') && !k.startsWith('cat:') && k !== 'demo');
    let i = l.indexOf(gFiltNow()); if (i < 0) i = n > 0 ? l.length - 1 : l.length;
    if (!l.length) return;
    const v = l[(i + n + l.length) % l.length];
    try { localStorage.setItem('gFilt', v); } catch {}
    sound('tab');
    api.prefs({ gFilt: v }).then(p => { prefs = p; lastKey.juegos = null; render(); });
  }
}

document.addEventListener('keydown', e => {
  // (escribiendo en el buscador del modo escritorio, las teclas son para escribir; Esc lo vacía y sale)
  if(appPending){
    if(['Escape','Backspace'].includes(e.key))back();
    if(!e.altKey&&!e.ctrlKey&&!e.metaKey)e.preventDefault();
    return;
  }
  if (e.target && e.target.id === 'dq') {
    if (e.key === 'Escape') { e.preventDefault(); if (e.target.value) { e.target.value = ''; dQuery = ''; deskList(); } else backToRail(); }
    else if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); backToRail(); }
    return;
  }
  if (trView) { e.preventDefault(); trViewOff(); return; }
  if (deskLib() && e.ctrlKey && e.key.toLowerCase() === 'f') { e.preventDefault(); $('dq').focus(); $('dq').select(); return; }
  if (deskLib() && e.key === 'Enter') return;   // (Intro pulsa el botón como un clic)
  const d = { ArrowLeft: 'l', ArrowRight: 'r', ArrowUp: 'u', ArrowDown: 'd' }[e.key];
  const kbOpen = $('ov').classList.contains('show') && $('kbf');
  if (kbOpen && e.ctrlKey && e.key.toLowerCase() === 'v') { e.preventDefault(); kbKey('PASTE'); return; }
  if (kbOpen && e.key === 'Enter') { e.preventDefault(); kbKey('OK'); return; }
  if (kbOpen && e.key.length === 1 && !e.ctrlKey) { e.preventDefault(); kb.text += e.key; updateKeyboard(); return; }
  if (kbOpen && e.key === 'Backspace') { e.preventDefault(); kbKey('DEL'); return; }
  if (d) { e.preventDefault(); move(d); }
  else if (e.key === 'Escape' || e.key === 'Backspace') { e.preventDefault(); back(); }
  else if (e.key === 'o' || e.key === 'O' || e.key === 'ContextMenu') { e.preventDefault(); options(); }
  else if (avOn() && /^[qe]$/i.test(e.key)) avPad(i => i === (/q/i.test(e.key) ? 4 : 5));   // (en el creador de avatar: cambia de parte)
  else if (e.key === 'q' || e.key === 'Q') cycle(-1);
  else if (e.key === 'e' || e.key === 'E') cycle(1);
  else if (e.key === 'F11') { e.preventDefault(); if (desk()) api.toggleFs(); }
});

// ---------- gráficas modestas: Intel y AMD integradas, o cualquiera que no llegue ----------
// (el usuario: «sigue optimizando para AMD e Intel») los difuminados de fondo (backdrop-filter) y los desenfoques grandes son lo que más
// cuesta en una gráfica integrada a 1440p / 4K. Con una integrada, o si la interfaz va a menos de 40 fps, se quitan (body.lowfx): la misma
// interfaz, con fondos lisos. Se puede forzar con localStorage.fx = 'low' | 'high'
// (12-12-2026, «mejora la fluidez») preguntarle el nombre (WebGL) dejaba la página parada hasta que la gráfica acababa de arrancar, antes de pintar nada: 190 ms aquí
// y mucho más recién encendido el PC. Al abrir vale el de la última vez (localStorage.gpuN); se pregunta otra vez con Playnido ya a la vista
const gpuAsk = () => { try { const c = document.createElement('canvas').getContext('webgl'), x = c && c.getExtension('WEBGL_debug_renderer_info'); const n = x ? c.getParameter(x.UNMASKED_RENDERER_WEBGL) : ''; const l = c && c.getExtension('WEBGL_lose_context'); l && l.loseContext(); return String(n || ''); } catch { return ''; } };
let gpuName = localStorage.gpuN || '';
const isIgpu = n => /intel/i.test(n) ? !/arc(\(tm\))?\s*[ab]\d{3}/i.test(n) : /amd|radeon|ati\b/i.test(n) && /radeon(\(tm\))?\s*(graphics|\d{3}m\b)|vega\s*\d+\s*graphics/i.test(n);
function fxLow(on, why) { if (document.body.classList.contains('lowfx') === on) return; document.body.classList.toggle('lowfx', on); console.log('[efectos]', on ? 'ligeros' : 'completos', '·', why); }
const fxM = { last: 0, n: 0, sum: 0, secs: [], done: false, igpu: false };
// (igpu: ligeros por ser una integrada; si luego resulta ser otra gráfica -se ha cambiado-, completos y a medir)
const fxAuto = () => { const f = localStorage.fx; if (f === 'low' || f === 'high') { fxM.done = true; fxLow(f === 'low', 'a mano'); } else if (isIgpu(gpuName)) { fxM.done = fxM.igpu = true; fxLow(true, 'gráfica integrada: ' + gpuName); } else if (fxM.igpu) { fxM.done = fxM.igpu = false; fxLow(false, 'otra gráfica: ' + gpuName); } };
fxAuto();
// (la primera vez, en cuanto acaba la animación de encendido; las demás, más tarde y sin nada que hacer)
setTimeout(() => requestIdleCallback(() => { const n = gpuAsk(); if (n && n !== gpuName) { gpuName = localStorage.gpuN = n; fxAuto(); } }, { timeout: 4000 }), gpuName ? 8000 : 2000);
// (midiendo: un minuto de fotogramas con Playnido delante, a partir de los 20 s -la biblioteca cargando no cuenta-; la mediana)
function fxMeter(t) {
  if (fxM.done || performance.now() < 20000) return;
  if (document.visibilityState !== 'visible' || !document.hasFocus() || resting) { fxM.last = 0; return; }
  if (fxM.last) { const d = t - fxM.last; if (d > 0 && d < 250) { fxM.sum += d; fxM.n++; } }
  fxM.last = t;
  if (fxM.sum < 1000) return;
  fxM.secs.push(fxM.n * 1000 / fxM.sum); fxM.sum = 0; fxM.n = 0;
  if (fxM.secs.length < 60) return;
  const s = fxM.secs.slice().sort((a, b) => a - b), med = s[s.length >> 1];
  fxM.done = true;
  if (med < 40) fxLow(true, `la interfaz iba a ${Math.round(med)} fps (${gpuName || 'gráfica ?'})`);
}

// ---------- mando ----------
let prev = [], held = null, next = 0;
let padFwd = false;   // (diálogo de instalar de Steam delante: el mando lo maneja desde aquí; solo sin pad.exe -main.js, padDlg-)
function poll(t) {
  fxMeter(t);
  const gp = [...(navigator.getGamepads ? navigator.getGamepads() : [])].find(Boolean);
  // (12-12-2026, el usuario: «Al cerrar Discord o cualquier app no reabras el juego xd…») al recuperar el foco, o tras un rato sin mirar el
  // mando (escondida o tapada, la ventana no pinta), lo que ya está pulsado no cuenta como pulsación nueva: el Ⓐ de «Cerrar la app» del menú
  // rápido llegaba a Playnido, con «Jugar» elegido, y volvía a abrir el juego
  if (!!gp !== poll.con) padStatus(!!gp);
  const foc = document.hasFocus();
  if (gp && ((foc && !poll.foc) || t - (poll.lt || 0) > 1000)) prev = gp.buttons.map(b => b.pressed);
  poll.foc = foc; poll.lt = t;
  if (gp && foc && (gp.buttons.some(b => b.pressed) || gp.axes.some(a => Math.abs(a) > 0.2))) poll.act = t;
  if (resting) {   // (en reposo: cualquier botón o palanca lo quita, y no hace nada más)
    if (gp) { const any = gp.buttons.some((b, i) => b.pressed && !prev[i]) || gp.axes.some(a => Math.abs(a) > 0.6); if (any) restEnd(); prev = gp.buttons.map(b => b.pressed); }
    pollNext(t); return;
  }
  if (gp && padFwd && !document.hasFocus()) {
    // A = aceptar (Intro), B = cancelar (Esc), izquierda/derecha = cambiar de botón (Tab), arriba/abajo = flechas
    const p = i => gp.buttons[i] && gp.buttons[i].pressed, ed = i => p(i) && !prev[i];
    if (ed(0)) api.padKey('enter');
    if (ed(1)) api.padKey('esc');
    const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
    const d = p(14) || ax < -0.5 ? 'shifttab' : p(15) || ax > 0.5 ? 'tab' : p(12) || ay < -0.5 ? 'up' : p(13) || ay > 0.5 ? 'down' : null;
    if (d) { if (held !== d || t > next) { api.padKey(d); next = t + (held === d ? 140 : 380); held = d; } } else held = null;
    prev = gp.buttons.map(b => b.pressed);
  } else if (gp && document.hasFocus()) {
    // (12-12-2026, «mejora la fluidez») solo la primera vez: se volvía a escribir en cada fotograma, y con el mando puesto la pantalla no paraba de pintarse
    const p = i => gp.buttons[i] && gp.buttons[i].pressed, ed = i => p(i) && !prev[i];
    if (gp.buttons.some((b, i) => b.pressed && !prev[i]) || gp.axes.some(a => Math.abs(a) > 0.5)) { curHide(); lastInputAt = Date.now(); }   // (con el mando, sin cursor)
    // (rescate: Vista + Menú a la vez, o Ⓑ mantenido 3 s -ver uiRescue-)
    if ((p(8) && p(9) && (ed(8) || ed(9)))) { uiRescue('manual'); prev = gp.buttons.map(b => b.pressed); requestAnimationFrame(poll); return; }
    if (p(1)) { poll.bAt = poll.bAt || t; if (t - poll.bAt > 3000 && !poll.bDone) { poll.bDone = true; uiRescue('manual'); } } else { poll.bAt = 0; poll.bDone = false; }
    // (el tráiler a pantalla completa: cualquier botón o palanca lo quita, y no hace nada más)
    if (trView) { if (gp.buttons.some((b, i) => b.pressed && !prev[i] && i !== 16) || gp.axes.some(a => Math.abs(a) > 0.6)) { trViewOff(); sound('back'); } prev = gp.buttons.map(b => b.pressed); requestAnimationFrame(poll); return; }
    // Teclado en pantalla abierto: sus atajos (y nada más de los botones X, Y, LT, RT, Vista y Start)
    if ($('ov').classList.contains('show') && $('kbf')) {
      if (ed(2)) { kbKey('DEL'); poll.bs = t + 420; sound('move'); } else if (p(2) && t > (poll.bs || 0)) { kbKey('DEL'); poll.bs = t + 70; }
      if (ed(3)) { kbKey('SP'); sound('move'); }
      if (ed(6)) kbKey('SHIFT');
      if (ed(8)) kbKey(kb.secret ? 'SHOW' : 'PASTE');
      if (ed(9) || ed(7)) { sound('select'); kbKey('OK'); prev = gp.buttons.map(b => b.pressed); requestAnimationFrame(poll); return; }
      if (ed(0) && document.activeElement.dataset.act) act(document.activeElement.dataset.act);
      if (ed(1)) back();
      const kx = gp.axes[0] || 0, ky = gp.axes[1] || 0;
      const kd = p(14) || kx < -0.5 ? 'l' : p(15) || kx > 0.5 ? 'r' : p(12) || ky < -0.5 ? 'u' : p(13) || ky > 0.5 ? 'd' : null;
      if (kd) { if (held !== kd || t > next) { move(kd); next = t + (held === kd ? 110 : 320); held = kd; } } else held = null;
      prev = gp.buttons.map(b => b.pressed); requestAnimationFrame(poll); return;
    }
    // (en el creador de avatar los botones son suyos: LB/RB parte, LT/RT pestaña, X al azar, Y deshacer, Menú guardar)
    if(appPending){if(ed(1))back();held=null;prev=gp.buttons.map(b=>b.pressed);pollNext(t);return;}
    if (avOn() && [2, 3, 4, 5, 6, 7, 9].some(ed)) { avPad(ed); prev = gp.buttons.map(b => b.pressed); requestAnimationFrame(poll); return; }
    if (ed(2) && !launchingNow && tab==='noticias' && !$('ov').classList.contains('show') && lastKey.noticias?.startsWith('n:')) newsSave(lastKey.noticias.slice(2));
    if (ed(2) && !launchingNow && ['juegos', 'consola', 'amigos', 'horas', 'tienda'].includes(tab)) trViewOn();
    if (ed(0) && !launchingNow && document.activeElement.dataset.act) act(document.activeElement.dataset.act);
    if (ed(1)) back();
    if (ed(4)) cycle(-1);
    if (ed(5)) cycle(1);
    if (ed(6)) cycleSec(-1);
    if (ed(7)) cycleSec(1);
    if (ed(9)) options();   // (Options / Menú / Start)
    // (el usuario: «que el chip de crear perfil se pueda elegir con el mando: dándole a un botón se abre, y al lado, el icono de ese botón»)
    // Y abre tu perfil (crearlo, entrar o verlo) desde cualquier sitio; la consola tiene su pestaña y la búsqueda de la tienda, su botón
    if (ed(3) && !launchingNow && !$('ov').classList.contains('show') && !desk()) { sound('select'); meOpen(); }
    const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
    const d = p(14) || ax < -0.5 ? 'l' : p(15) || ax > 0.5 ? 'r' : p(12) || ay < -0.5 ? 'u' : p(13) || ay > 0.5 ? 'd' : null;
    if (d) { if (held !== d || t > next) { move(d); next = t + (held === d ? 110 : 320); held = d; } } else held = null;
    const ry = gp.axes[3] || 0;
    const scrollDt = Math.max(0, Math.min(42, t - (poll.scrollAt ?? (t - 16.67))));
    poll.scrollAt = t;
    if (Math.abs(ry) > .22 && !launchingNow) padScroll(Math.sign(ry) * Math.pow((Math.abs(ry)-.22)/.78,1.45) * 1.55 * scrollDt);
    prev = gp.buttons.map(b => b.pressed);
  } else if (gp) prev = gp.buttons.map(b => b.pressed);
  pollNext(t);
}
// (12-12-2026, «mejora la fluidez») el mando se miraba en cada fotograma siempre, y eso tenía despiertas a la página y a la gráfica (hasta un 17 % de un núcleo jugando):
// sin el foco no hay nada que hacer con él (salvo llevar un diálogo: padFwd), así que cuatro veces por segundo; y con Playnido delante y el mando quieto 5 s, 60 veces por segundo
// y sin pedir fotograma. Al volver el foco o al tocar algo, como siempre
function pollNext(t) {
  const tm = f => ms => { poll.w = setTimeout(() => { poll.w = 0; f(); }, ms); };
  if (!document.hasFocus() && !padFwd && !resting) tm(() => requestAnimationFrame(poll))(250);
  else if (fxM.done && t - (poll.act || 0) > 5000) tm(() => poll(performance.now()))(16);
  else requestAnimationFrame(poll);
}
window.addEventListener('focus', () => { if (poll.w) { clearTimeout(poll.w); poll.w = 0; requestAnimationFrame(poll); } });
requestAnimationFrame(poll);

// ---------- eventos del proceso principal ----------
api.on('running', list => {
  for (const k of list) if (!runStart[k]) runStart[k] = Date.now();
  for (const k of Object.keys(runStart)) if (!list.includes(k)) delete runStart[k];
  running = new Set(list); pnSyncSoon();
  // (ya en marcha: unos segundos más de bloqueo, lo que tarda en salir su ventana)
  if (starting && list.includes(starting.key)) starting.until = Math.min(starting.until, Date.now() + 10000);
  if (running.size) trKill();
  musicLevel();
  if (deskLib()) deskList();
  for (const t of $('rail').querySelectorAll('.tile')) {
    const has = running.has(t.dataset.k), el = t.querySelector('.run');
    if (has && !el) t.insertAdjacentHTML('beforeend', '<span class="run">Jugando</span>');
    if (!has && el) el.remove();
  }
  playLabels();
});
let appsLoading = null;
function preloadApps() {
  if (appsList || appsLoading) return;
  appsLoading = api.apps().then(l => {
    appsList ||= l;
    if (tab === 'apps') render();
  }).catch(() => {}).finally(() => { appsLoading = null; });
}
setTimeout(preloadApps, 350);
api.on('appsChanged', async () => { if (appsList) { appsList = await api.apps(); if (tab === 'apps' && !$('ov').classList.contains('show')) hero(lastKey.apps); } });   // (cambiado desde el menú rápido)
api.on('ceRunning', on => { if (ceInfo && ceInfo.running !== on) { ceInfo.running = on; if (!on) ceInfo.mode = null; ceButton(); if (tab === 'consola') render(); } });
api.on('displayReverted', () => { closeOv(); toast('La pantalla ha vuelto a lo de antes'); dispLoad(true); });
// El juego se dio por abierto pero no ha salido su ventana: cerrarlo (estaba colgado) o seguir esperando
api.on('launchStuck', d => {
  if (!d || !d.key) return;
  launchDone(); starting = null;
  const n = gameName(d.key);
  if (d.gone) { running.delete(d.key); sound('error'); toast(`${n} no se ha llegado a abrir`); refreshHero(); return; }
  sound('error');
  overlay(`<div class="kicker">${I('triangle-alert')} ${esc(n)}</div><h2>No se ha abierto</h2><p>El juego está en marcha, pero no sale su ventana (se ha quedado colgado o sigue cargando).</p>
    <div class="actions wrap pick">${btn('Cerrarlo', 'closeG|' + d.key, 1, 'x')}${btn('Seguir esperando', 'ovCancel', 0, 'clock')}</div>`);
});
// Steam está actualizando el juego antes de abrirlo: cuánto va, en la pantalla de «Abriendo…»; al acabar, sonido y aviso
const steamUpdPct = {};
api.on('steamUpd', d => {
  if (!d || !d.key) return;
  const n = gameName(d.key), box = launchingNow === d.key && $('launch').querySelector('.lbox');
  if (d.done) {
    delete steamUpdPct[d.key]; sound('start'); toast(`${n}: actualización terminada`);
    if (box) { const p = box.querySelector('.upd'); if (p) p.remove(); const h = box.querySelector('h1'); if (h) h.textContent = `Abriendo ${n}…`; }
    return;
  }
  if (steamUpdPct[d.key] == null) toast(`Steam está actualizando ${n}`);
  steamUpdPct[d.key] = d.pct;
  if (box) {
    const h = box.querySelector('h1'); if (h) h.textContent = `Actualizando ${n}…`;
    let p = box.querySelector('.upd');
    if (!p) { p = document.createElement('div'); p.className = 'upd'; p.innerHTML = '<div class="vbar"><span></span></div><p class="info"></p>'; box.querySelector('h1').after(p); }
    p.querySelector('span').style.width = d.pct + '%';
    // (11-12-2026: y cuánto falta, con lo que ha bajado en los últimos minutos)
    const m = Math.round((+d.eta || 0) / 60), eta = !d.eta ? '' : d.eta < 60 ? ' · queda menos de 1 min' : m < 60 ? ` · quedan unos ${m} min` : ` · quedan ${Math.floor(m / 60)} h ${m % 60} min`;
    p.querySelector('.info').textContent = `${d.pct} %${d.size ? ' · ' + (d.size / 1073741824 >= 1 ? decim((d.size / 1073741824).toFixed(1)) + ' GB' : Math.max(1, Math.round(d.size / 1048576)) + ' MB') : ''}${eta} · se abrirá al terminar`;
  }
});
// (11-12-2026) Lo que está haciendo Steam para abrir el juego (main.js, steamLaunchWatch: su registro), o el lanzador del juego (pad.exe)
const LNOTE = { script: 'Steam está instalando lo que necesita el juego (Visual C++, DirectX…). La primera vez puede tardar unos minutos.', cloud: 'Steam está sincronizando tus partidas con la nube…',
  shaders: 'Steam está preparando los sombreadores del juego…', prev: 'Steam está esperando a que se cierre el juego de la vez anterior…', steam: 'Steam está preparando el juego…',
  steamwait: 'Esperando a Steam…', login: 'El lanzador del juego pide iniciar sesión: escribe con el teclado de Playnido.', click: 'Abriendo el juego desde su lanzador…',
  // (12-12-2026: FPS objetivo prepara el juego antes de abrirlo -lib/fpsobjetivo.js, beforeLaunchRun-)
  fo: 'FPS objetivo: preparando los ajustes del juego, el escalado y el límite…', foOsCopy: 'FPS objetivo: poniendo OptiScaler en la carpeta del juego…' };
api.on('launchNote', d => {
  if (typeof d === 'string') d = { key: launchingNow, note: d };   // (las de pad.exe: «login» y «click»)
  if (!d || !launchingNow || d.key !== launchingNow) return;
  const box = $('launch').querySelector('.lbox'), p = box && box.querySelector('.lnote'); if (!p) return;
  if (d.ask === true) {
    // Steam pregunta algo: su ventana está delante; el mando la maneja pad.exe (d.pad) o, sin él, desde aquí (como al instalar)
    padFwd = !d.pad; sound('error');
    p.textContent = d.found ? 'Steam pregunta algo para abrir el juego: A acepta · B cancela · cruceta para moverte' : 'Steam pregunta algo para abrir el juego. Contesta en su ventana.';
    p.hidden = false; toast('Steam: A acepta · B cancela · cruceta para moverte');
    return;
  }
  if (d.ask === false) padFwd = false;
  if (d.note === 'failed') { p.textContent = `Steam no ha podido abrir el juego${d.code ? ' (' + d.code + ')' : ''}`; p.hidden = false; return; }
  // (12-12-2026, el usuario: «no activas por tu cuenta el reescalado ni cambias ajustes ni activas FG ni nada») lo que FPS objetivo ha puesto,
  // a la vista antes de que se abra el juego, y lo que falta en su menú si algo no se puede poner desde fuera
  if (d.note === 'foOs') { p.textContent = d.pct != null ? `FPS objetivo: descargando OptiScaler para este juego… ${d.pct} %` : 'FPS objetivo: descargando OptiScaler para este juego…'; p.hidden = false; return; }
  if (d.note === 'foOsCopy' && d.pct != null) { p.textContent = `FPS objetivo: poniendo OptiScaler en la carpeta del juego… ${d.pct} %`; p.hidden = false; return; }
  if (d.note === 'foSkipped') {
    p.textContent = 'No se ha podido completar la preparación de FPS objetivo.';
    p.hidden = false; return;
  }
  if (d.note === 'foPlan') {
    p.textContent = ['Preparando ajustes para ' + Number(d.T) + ' FPS', foForecast(d.forecast)].filter(Boolean).join(' · ');
    p.hidden = false; return;
  }
  if (d.note === 'foDone') {
    const did = (d.did || []).map(foDidTxt).filter(Boolean);
    const td = (d.todo || []).filter(x => ['up', 'fg', 'fgOff'].includes(x.k)).map(x => foTodoTxt(x, {}, null)).filter(Boolean)[0];
    const status = FO_CFGE[d.status] || FO_NOW[d.status] || FO_CFG[d.status] || (d.status === 'write' ? 'No se han podido guardar los ajustes.' : '');
    const lines = [foForecast(d.forecast), d.forecast?.gameMax > 0 && 'El juego limita la salida a ' + Number(d.forecast.gameMax) + ' FPS',
      d.userCap > 0 ? 'Límite manual del controlador de ' + Number(d.userCap) + ' FPS' : d.limitMissing && 'Límite de FPS sin confirmar',
      did.slice(0,4).join(' · '), (!did.length || !['ok','done','nada'].includes(d.status)) && status, td].filter(Boolean);
    p.innerHTML = lines.join('<br>');
    p.hidden = !lines.length; return;
  }
  const t = LNOTE[d.note] || '';
  p.textContent = t; p.hidden = !t;
});
api.on('launched', d => {
  if (!launchingNow || (d && d.key !== launchingNow)) return;
  launchDone(); padFwd = false;
  if (d && d.why === 'timeout') { starting = null; sound('error'); toast('El juego está tardando en abrirse'); }
  // (Steam ha dicho que no puede abrirlo: su código, para buscarlo)
  if (d && /^steamfail/.test(d.why || '')) { starting = null; sound('error'); toast(`Steam no ha podido abrir ${gameName(d.key)}${d.why.split(':')[1] ? ' (' + d.why.split(':')[1] + ')' : ''}`); }
});
api.on('install', d => {
  if (d.stage === 'waiting') toast(d.un ? 'Abriendo Steam para desinstalar…' : 'Abriendo Steam para instalar…');
  else if (d.stage === 'pad') { padFwd = !d.pad; toast('Steam: A acepta · B cancela · cruceta para moverte'); }   // (d.pad: lo lleva pad.exe)
  else if (d.stage === 'ok') { padFwd = false; if (d.un) { toast('Si lo has aceptado, Steam lo está desinstalando'); setTimeout(() => loadGames().catch(() => {}), 8000); } else toast('Si lo has aceptado, Steam ya lo está descargando'); }
  else if (d.stage === 'nodialog') { padFwd = false; sound('error'); toast(d.un ? 'Steam no ha abierto la ventana de desinstalar' : 'Steam no ha abierto la ventana de instalar'); }
});
// Botón central (un toque): Playnido vuelve delante tal como estaba (misma pestaña y mismo juego). Si hay un juego o la consola
// abiertos, sale encima un menú pequeño para volver a él o cerrarlo.
// ¿Hay otro juego o la consola abiertos? Entonces se pregunta (y se devuelve true): «Se cerrará X. ¿Abrir Y?»
let swap = null, swapOk = false;
function askSwap(title, next, key, toCe) {
  const others = [...running].filter(x => x !== key);
  const ce = !toCe && !!(ceInfo && ceInfo.running);
  if (!others.length && !ce) return false;
  const names = [...others.map(gameName), ...(ce ? [i18n.t('la consola')] : [])];
  const list = new Intl.ListFormat(i18n.loc(), { type: 'conjunction' }).format(names);   // («Uno, Dos y la consola», en tu idioma: antes la «y» salía siempre en español)
  swap = { games: others, ce, next, names: list, ceNext: !!toCe };
  sound('error');
  overlay(`<div class="kicker">${I('triangle-alert')} Ya hay algo abierto</div><h2>¿Cerrar ${esc(list)}?</h2>
    <p>Para abrir <b>${esc(title)}</b> se cerrará <b>${esc(list)}</b>. Si no has guardado la partida, guárdala antes.</p>
    <div class="actions pick">${btn('Sí, cerrar y abrir', 'swapGo', 1, 'x')}${btn('Cancelar', 'close', 0)}</div>`);
  return true;
}
const gameName = key => { const g = (lib() || []).find(x => x.key === key) || (games || []).find(x => x.key === key); return g ? g.title : 'el juego'; };
// La animación de vuelta: pre = en negro (al minimizarse o justo antes de volver), go = entra (ver style.css, homing / homeGo)
// (por si acaso: con el foco de vuelta y aún en negro, entra igualmente)
window.addEventListener('focus', () => { if (document.body.classList.contains('homing')) setTimeout(() => homeAnimGo(), 4500); });   // (si nadie la lanza)
api.on('homeAnim', homeAnimMsg);
function homeAnimMsg(st) {
  if (desk()) return;   // (en modo escritorio la ventana se minimiza y vuelve sin animación)
  if (st === 'pre') {
    // (solo las carátulas que se ven entran una a una: con toda la biblioteca, recalcularlas todas daba tirones)
    document.querySelectorAll('#rail .tile.hin').forEach(t => t.classList.remove('hin'));
    [...document.querySelectorAll('#rail .tile')].slice(0, 12).forEach((t, i) => { t.classList.add('hin'); t.style.transitionDelay = (0.5 + i * 0.045).toFixed(3) + 's'; });
    document.body.classList.remove('homeGo'); document.body.classList.add('homing'); return;
  }
  homeAnimGo();
};
// Con un juego a pantalla completa exclusiva (Dark Souls III, por ejemplo), Windows tarda un rato en sacarlo de ese modo y mientras
// no se pinta nada: la animación espera a que los fotogramas lleguen seguidos (6 seguidos a menos de 34 ms; como mucho 2,5 s)
let homeWaiting = false, homeStartAt = 0;
const homeSettled = () => new Promise(r => {
  const t0 = Date.now();
  const iv = setInterval(() => {
    const b = document.body;
    if ((!b.classList.contains('homing') && !homeWaiting && Date.now() - homeStartAt > 1000) || Date.now() - t0 > 5000) { clearInterval(iv); r(); }
  }, 50);
});
function homeAnimGo() {
  const b = document.body;
  if (!b.classList.contains('homing') || homeWaiting) return;   // (ya estaba a la vista, o ya esperando)
  homeWaiting = true;
  const t0 = performance.now(); let last = t0, good = 0;
  const tick = now => {
    if (!homeWaiting) return;   // (ya entró por el plan de los 3 s)
    good = now - last < 34 ? good + 1 : 0; last = now;
    if (good >= 6 || now - t0 > 2500) { homeWaiting = false; homeStartAt = Date.now(); go(); } else requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  // (13-12-2026, el usuario: «cerré Crimson y al pulsar FPS objetivo se oían los ajustes pero no se veía nada») si la ventana aún no
  // pinta fotogramas (tapada o volviendo de un juego exclusivo, sobre todo con AMD), requestAnimationFrame no llega nunca y se quedaba
  // en negro para siempre: a los 3 s entra igualmente
  setTimeout(() => { if (homeWaiting && b.classList.contains('homing')) { homeWaiting = false; homeStartAt = Date.now(); go(); } }, 3000);
  // (se fuerza que el navegador fije el estado de partida y se cambia al de llegada)
  const go = () => { void b.offsetWidth; (f => f())(() => {
    b.classList.add('homeGo'); b.classList.remove('homing');
    clearTimeout(homeMenu.t);
    homeMenu.t = setTimeout(() => { b.classList.remove('homeGo'); document.querySelectorAll('#rail .tile.hin').forEach(t => { t.classList.remove('hin'); t.style.transitionDelay = ''; }); }, 2000);
  }); };
}
// ---------- rescate: Playnido nunca se queda en gris ni en negro sin dejar hacer nada ----------
// (13-12-2026, el usuario: «he actualizado desde la app y se ha quedado todo en gris y no podía hacer nada… evita que se pueda quedar en
// gris el fondo, añade un botón de rescate») las capas que tapan la interfaz (encendido, vuelta de un juego, tráiler a pantalla completa,
// «Abriendo…», una ventana vacía, la copia que se desvanece) tienen un tiempo máximo. Si se pasan, o si se pulsa algo mientras la interfaz
// no se ve, se quitan solas. Y a mano, siempre: mantener Ⓑ 3 s, Vista + Menú a la vez, o Ctrl + Alt + R (también en el menú rápido)
const stuckSince = {};
let lastInputAt = 0;
function uiHidden() {
  const b = document.body;
  return b.classList.contains('booting') || b.classList.contains('homing') || (b.classList.contains('trview') && !trView);
}
function uiRescue(why, quiet) {
  const b = document.body;
  try { homeWaiting = false; b.classList.remove('booting', 'bootGo', 'homing', 'homeGo'); } catch {}
  try { trViewOff(); b.classList.remove('trview'); } catch {}
  document.querySelectorAll('#ov.ghost, .ghost').forEach(g => g.remove());
  if (launchingNow && why === 'manual') try { if (launchingNow !== '_ce' && launchingNow !== '_cl') api.cancelLaunch(); launchDone(); } catch {}
  const ov = $('ov');
  if (ov.classList.contains('show') && (why === 'manual' || !$('panel').textContent.trim())) { try { closeOv(); } catch { ov.classList.remove('show'); } }
  if (upd.prog && upd.prog.stage === 'restart' && why === 'manual') upd.prog = null;
  for (const k in stuckSince) delete stuckSince[k];
  try { api.uiRescue && api.uiRescue(why); } catch {}
  try { render(); } catch {}
  try { if (!document.activeElement || document.activeElement === document.body || !document.activeElement.offsetParent) backToRail(); } catch {}
  if (!quiet) { sound('back'); toast('Playnido desbloqueado'); }
}
// (el vigilante: cada segundo)
setInterval(() => {
  const b = document.body, now = Date.now();
  if (b.classList.contains('dormant') || document.visibilityState !== 'visible') { for (const k in stuckSince) delete stuckSince[k]; return; }
  const chk = (k, on, max) => { if (!on) { delete stuckSince[k]; return false; } stuckSince[k] = stuckSince[k] || now; return now - stuckSince[k] > max; };
  // (la interfaz tapada más de 10 s con Playnido delante, o 2,5 s si se está pulsando algo: el caso de «se oía pero no se veía»)
  const hid = uiHidden();
  if (chk('hid', hid, 10000) || (hid && stuckSince.hid && now - stuckSince.hid > 2500 && now - lastInputAt < 1500)) return uiRescue('auto', true);
  // (una ventana sin nada dentro: solo el fondo gris)
  const ov = $('ov');
  if (chk('ovEmpty', ov.classList.contains('show') && !$('panel').textContent.trim() && !$('panel').querySelector('img,canvas,video,iframe,webview'), 2500)) return uiRescue('auto', true);
  // (las copias que se desvanecen duran 0,16 s)
  if (chk('ghost', !!document.querySelector('#ov.ghost'), 1500)) document.querySelectorAll('#ov.ghost').forEach(g => g.remove());
  // («Listo: Playnido se reinicia…» y Playnido sigue aquí: algo falló al reiniciar; se puede seguir usando)
  if (chk('updRestart', !!(upd.prog && upd.prog.stage === 'restart'), 45000)) { upd.prog = null; upd.err = 'Playnido no se ha podido reiniciar solo. Ciérralo y vuelve a abrirlo'; updRefresh(); closeOv(); toast(upd.err); }
  // («Abriendo…» sin juego más de 4 min: lo quita main con launchStuck; esto es solo por si no llega)
  if (chk('launch', !!launchingNow && launchingNow !== '_ce', 240000)) { try { launchDone(); } catch {} }
}, 1000);
// (los atajos de rescate: teclado)
document.addEventListener('keydown', e => {
  lastInputAt = Date.now();
  if (e.ctrlKey && e.altKey && (e.key === 'r' || e.key === 'R')) { e.preventDefault(); e.stopImmediatePropagation(); uiRescue('manual'); return; }
  if (e.key === 'Escape') { if (!e.repeat) uiRescue.escAt = Date.now(); else if (uiRescue.escAt && Date.now() - uiRescue.escAt > 3000) { uiRescue.escAt = 0; uiRescue('manual'); } }
}, true);
api.on('uiRescue', () => uiRescue('manual'));
// El menú rápido del botón central (como el centro de control de una consola): lo que sigue abierto, con su imagen y el tiempo de
// esta sesión, y volver o cerrarlo. Otro toque del botón central con el menú delante vuelve al juego (como en PS5).
const runStart = {};   // (cuándo empezó cada juego abierto: el tiempo de esta sesión)
let homeShownAt = 0;
const homeOpen = () => $('ov').classList.contains('show') && !!$('panel').querySelector('[data-home]');
const sessTime = t => { const m = Math.max(1, Math.round((Date.now() - t) / 60000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60 ? (m % 60) + ' min' : ''}`.trim(); };
function homeMenu(d) {
  if (resting) { restAt = 0; restEnd(); }
  if (d && d.front && homeOpen()) { act('resume'); return; }   // (segundo toque: de vuelta al juego)
  if (d && d.wait) { d.wait = 0; homeSettled().then(() => homeMenu(d)); return; }   // (el menú, al acabar la animación)
  // (la imagen mejorada de una app -ceMode «web»- no es «la consola abierta»: al volver de Netflix y demás no se pregunta nada; la app
  // sigue como estaba. Antes, SRC.web no existía y el menú fallaba)
  const open = [...(d.games || []).map(k => ({ k, n: gameName(k), g: (lib() || []).find(x => x.key === k) })), ...(d.ce && d.ceMode !== 'web' ? [{ ce: 1, n: d.ceMode && d.ceMode !== 'cap' && SRC[d.ceMode] ? SRC[d.ceMode].n : 'La consola' }] : [])];
  if (!open.length) return;
  while (closeOv()) {}
  sound('tab'); homeShownAt = Date.now();
  const o0 = open[0], img = o0.g ? (o0.g.hero || o0.g.tile) : null;
  overlay(`<div class="homeCC" data-home>
    <div class="ccArt ${img ? '' : 'noimg src-' + (o0.ce ? d.ceMode || 'cap' : 'pc')}" ${img ? `style='background-image:${cssUrl(img)}'` : ''}>${img ? '' : `<span class="ccBig">${o0.ce ? (d.ceMode === 'ps5' ? B('playstation') : d.ceMode === 'xbox' ? B('xbox') : I('tv')) : I('gamepad-2')}</span>`}<span class="ccBadge">${o0.ce ? I(d.ceMode && d.ceMode !== 'cap' ? 'wifi' : 'tv') : I('gamepad-2')}</span></div>
    <div class="ccBody">
      <div class="kicker">${I('play')} ${open.length === 1 ? (o0.ce ? 'Consola abierta' : 'Jugando ahora') : 'Abierto ahora'}</div>
      ${open.map((o, i) => `<div class="ccRow"><h2>${esc(o.n)}</h2>${!o.ce && runStart[o.k] ? `<span class="ccTime">${I('timer')} ${sessTime(runStart[o.k])} esta sesión</span>` : ''}
        <div class="actions pick">${btn(o.ce ? 'Volver a la consola' : 'Volver al juego', 'resume', !i, 'play')}${btn(o.ce ? 'Cerrar la consola' : 'Cerrar el juego', o.ce ? 'closeCe' : 'closeG|' + o.k, 0, 'x')}</div></div>`).join('')}
      <div class="actions">${btn('Quedarme en Playnido', 'close', 0, 'house')}</div>
      <p class="hint muted">Pulsa otra vez el botón central para volver ${o0.ce ? 'a la consola' : 'al juego'}</p>
    </div></div>`);
  $('panel').classList.add('ccPanel');
}
api.on('home', homeMenu);
// Jugando (modo consola): Playnido se queda quieto detrás y suelta memoria (tráilers fuera, animaciones paradas)
api.on('dormant', on => {
  document.body.classList.toggle('dormant', !!on);
  if (on) { trKill(); stopFull && stopFull(); ytStop && ytStop(); musicLevel(); if (window.gc) try { window.gc(); } catch {} }
});
api.on('returned', async () => {
  sound('start');
  if (document.body.classList.contains('homing') || document.body.classList.contains('homeGo')) { await homeSettled(); await new Promise(r => setTimeout(r, 300)); }   // (lo pesado, después de la animación de vuelta)
  if (launchingNow !== '_cl') launchDone(); pt = (await api.playtime()) || pt; loadCe(); refreshHero(); });   // (_cl: cerrándose un juego, acaba ella sola)
// (si Playnido estaba en negro esperando la animación de vuelta -tras «Volver a la app»-, al cerrar la web entra ya: nunca en negro)
api.on('browser-closed', () => {
  sound('back');
  if (msReturn === 'redeem') { msReturn = ''; refreshMS(); }
  // (11-12-2026: al volver de la página de Steam para vincularla -modo consola-, el mando sigue en su ventana de Playnido, no en la lista de juegos)
  const sf = stmF && $('ov').classList.contains('show') && $('panel').querySelector('.stmFlow');
  if (sf) { const b = sf.querySelector('[data-act="stmOpenB"]') || sf.querySelector('.f'); b && b.focus(); if (stmF && !stmF.busy) stmPoll(stmF); }
  else if (Date.now() - stmDoneAt < 15000 && $('ov').classList.contains('show')) { const b = $('panel').querySelector('.f'); b && b.focus(); }   // (ya vinculada: el panel de tu perfil)
  else backToRail();
  if (document.body.classList.contains('homing')) { homeWaiting = false; homeAnimGo(); }
});
// (un ajuste cambiado desde el menú rápido: la mejora de imagen de las apps)
api.on('prefsChanged', p => { Object.assign(prefs, p || {}); if (tab === 'ajustes') hero(lastKey.ajustes); if (p && p.nrQuitado === 1) nrNotice(); });
api.on('account', d => {
  if (d.stage === 'syncing') { busy[d.kind] = true; toast(`Dentro de ${ACC_INFO[d.kind].n}. ${ACC_INFO[d.kind].friends ? 'Buscando a tus amigos…' : 'Trayendo tus juegos…'}`); }
  if (d.stage === 'ok') {
    busy[d.kind] = false; accounts = d.status; sound('launch');
    if (d.status && d.status.nsfWarn) toast(`${ACC_INFO[d.kind].n} conectada, pero la lista no ha llegado: ${d.status.nsfWarn}`); else toast(`${ACC_INFO[d.kind].n} conectada`);
    if (ACC_INFO[d.kind].friends) { friends = null; loadFriends.nsfErr = null; loadFriends(); }
  }
  if (d.stage === 'error') { busy[d.kind] = false; sound('error'); toast(`${ACC_INFO[d.kind].n}: ${d.error}`); }
  render(); accSetupRefresh(); if (d.stage !== 'syncing') accSetupBack();
});
window.addEventListener('focus', async () => { pt = (await api.playtime()) || pt; });
// (12-12-2026, el usuario: quitar «Buscar juegos» de Ajustes) los juegos instalados se vuelven a buscar solos al volver a Playnido (de una
// tienda, de instalar algo, del escritorio…): como mucho una vez cada 90 s, nunca con un juego abierto, y sin pintar nada si no ha cambiado
// ninguno (en una ficha o una ventana, se ve al salir de ella)
let rescanAt = 0;
async function gamesRescan() {
  if (!games || Date.now() - rescanAt < 90e3 || gameOpen()) return;
  rescanAt = Date.now();
  const g = await api.scan().catch(() => null);
  if (!Array.isArray(g) || JSON.stringify(g) === JSON.stringify(games)) return;
  games = g;
  if (['juegos', 'consola'].includes(tab) && !inDetail() && !$('ov').classList.contains('show')) render();
}
window.addEventListener('focus', () => { if (msReturn === 'library') { msReturn = ''; refreshMS(); } else if (!msReturn) gamesRescan(); });
// (11-12-2026, el usuario: «al salir de cualquier sitio hay que darle hacia abajo con el joystick para seleccionar algo en la pantalla del
// launcher; que se ponga algo de encima siempre») al volver a Playnido (de una app, un juego, el menú rápido, una web, una ventana de
// Playnido…) siempre hay algo elegido: lo de antes si sigue a la vista; si no, en una ventana abierta lo primero de ella y, sin ventana, la
// fila de arriba (backToRail). Se mira al recuperar el foco, al volver y cada medio segundo (lo elegido se borra al pintarse otra vez la
// fila). Solo en el modo consola: en el escritorio manda el ratón
let focusLast = null;
document.addEventListener('focusin', e => { const t = e.target; if (t && t.classList && t.classList.contains('f')) focusLast = t; });
function focusSure() {
  if (desk() || !document.hasFocus() || launchingNow || resting || document.body.classList.contains('dormant')) return;
  const okF = e => !!e && e !== document.body && e.isConnected && !!e.classList && e.classList.contains('f') && !e.disabled && e.getClientRects().length > 0;
  const a = document.activeElement;
  if (okF(a)) return;
  if ($('ov').classList.contains('show')) {
    const p = $('panel');
    if (okF(focusLast) && p.contains(focusLast)) focusLast.focus({ preventScroll: true }); else { const f = p.querySelector('.f'); f && f.focus(); }
    return;
  }
  if (okF(focusLast) && !focusLast.closest('#panel') && !(inDetail() && !focusLast.closest('#hero'))) { focusLast.focus({ preventScroll: true }); return; }
  if (inDetail()) { const f = [...$('hero').querySelectorAll('.f')].find(okF); if (f) { f.focus({ preventScroll: true }); return; } }   // (en la ficha del juego: lo primero de ella)
  backToRail();
}
window.addEventListener('focus', () => setTimeout(focusSure, 80));
api.on('returned', () => setTimeout(focusSure, 120));
setInterval(focusSure, 500);
// (hay versión nueva: se avisa, salvo jugando o con otra ventana abierta encima; entonces, al volver)
api.on('updateAvailable', i => {
  upd.info = i; render();
  const show = () => { if (document.body.classList.contains('dormant') || $('ov').classList.contains('show')) return setTimeout(show, 20000); updOv(); };
  show();
});
api.on('updDone', () => { uiRescue('auto', true); toast('Playnido se ha actualizado'); });
api.on('updProgress', p => { upd.prog = p; updRefresh(); const o = $('updOvTxt'); if (o) o.textContent = updTxt(); });

function clock() { $('time').textContent = new Date().toLocaleTimeString(i18n.loc(), { hour: '2-digit', minute: '2-digit' }); }
clock(); setInterval(clock, 15000);
function padStatus(connected) {
  poll.con = connected;
  const pad = $('pad');
  pad.title = connected ? 'Conectado' : 'Sin mando';
  pad.classList.toggle('connected', connected);
  pad.innerHTML = I('gamepad-2') + '<span>' + pad.title + '</span>';
}
padStatus(false);

(async () => {
  prefs = Object.assign({ sound: true, music: true }, await api.prefs());
  // (09-12-2026) Humble Store vuelve al comparador: encendida también para quien ya había elegido sus tiendas
  if (Array.isArray(prefs.shops) && !prefs.shopsHumble) { try { prefs = await api.prefs({ shops: [...new Set([...prefs.shops, '11'])], shopsHumble: true }); } catch {} }
  // (11-12-2026) las webs de claves nuevas de los feeds de afiliado, también para quien ya había elegido sus tiendas (se pueden quitar)
  // (12-12-2026, el usuario: «en las tiendas del comparador falta Instant Gaming») ahora se elige como las demás: a quien ya tenía su lista, encendida
  if (Array.isArray(prefs.shops) && !prefs.shopsIg) { try { prefs = await api.prefs({ shops: [...new Set([...prefs.shops, 'ig'])], shopsIg: true }); } catch {} }
  if (Array.isArray(prefs.shops) && !prefs.shopsFeeds) { try { prefs = await api.prefs({ shops: [...new Set([...prefs.shops, ...NEW_KEY_SHOPS])], shopsFeeds: true }); } catch {} }
  ui = (await api.uiMode()) || ui; document.body.classList.toggle('desk', desk());
  accounts = await api.accounts();
  if (desk()) document.body.classList.remove('booting');
  loadCe();
  // (con capturadora o Remote Play: el estado de la PS5 a mano y los archivos de la consola ya leídos, para que abra antes)
  if (rpAny()) loadRp();
  if (conOK()) setTimeout(() => api.ceWarm(), 15000);
  api.storeNames().then(s => { stores = s || {}; });
  // (affOn: hay tiendas con el código de Playnido; si está activado o no, en prefs.affiliate: se puede cambiar sin reiniciar)
  api.affiliateInfo().then(r => { affOn = !!(r && r.stores && r.stores.length); affAdj = (r && r.adj) || {}; }).catch(() => {});
  // (el filtro de juegos también guardado aquí: si los ajustes se perdiesen al reiniciar el PC, se recupera)
  try { const gf = localStorage.getItem('gFilt'); if (!prefs.gFilt && gf) prefs = await api.prefs({ gFilt: gf }); } catch {}
  try { regionInfo = (await api.region()) || regionInfo; } catch {}
  api.updInfo().then(r => { if (r) { upd.version = r.version; if (r.last) upd.info = r.last; } }).catch(() => {});
  const st0 = api.startup().then(r => { startInfo = r || startInfo; if (tab === 'ajustes') render(); });
  api.bootMark('script');
  await loadGames(true);
  api.bootMark('listo');
  // (12-12-2026, «mejora la fluidez») la música, con la biblioteca ya pintada: preparar el sonido para la página ~120 ms. En modo consola, con la
  // animación de encendido ya en marcha (no la para: va en la gráfica); en escritorio, en el primer rato libre
  if (desk()) requestIdleCallback(musicStart, { timeout: 1500 }); else requestAnimationFrame(() => setTimeout(musicStart));
  await st0;
  setupSteps = [!prefs.uiAsked && !ui.forced && 'modo', !prefs.bootAsked && 'inicio', !prefs.consAsked && 'cons', prefs.capture === undefined && 'cap', !prefs.accAsked && 'acc'].filter(Boolean);
  // (el idioma, lo primero, en una configuración nueva: quien ya usaba Playnido lo tiene en Ajustes › Idioma)
  if (setupSteps.length && !prefs.langAsked && !prefs.uiAsked && !prefs.consAsked) setupSteps.unshift('lang');
  // (la región, justo después del idioma, también solo en una configuración nueva: quien ya usaba Playnido la tiene en Ajustes › Región)
  if (setupSteps.includes('lang') && !prefs.regionAsked && !regionInfo.asked) setupSteps.splice(1, 0, 'region');
  if (setupSteps.length) { await loadCe(); firstSetup(); }
  nrNotice();   // (Neural Rendering quitado: se dice una vez; con los primeros pasos delante, al acabar)
  loadFriends();
  if (Object.values(accounts).some(Boolean)) api.accountsSync().then(r => { accounts = r; if (['horas', 'cuentas', 'logros', 'juegos'].includes(tab)) render(); });
})();
// (sin conexión, las portadas de internet de los amigos no cargan: que no salga el icono de imagen rota)
document.addEventListener('error', e => { const t = e.target; if (t && t.tagName === 'IMG' && t.closest && t.closest('.frRecent, .pgRow')) t.classList.add('broken'); }, true);

function fxOff() { return document.body.classList.contains('lowfx') || matchMedia('(prefers-reduced-motion: reduce)').matches; }

function renderTabs() {
  const nav = $('tabs'), sections = tabList();
  const keys = sections.map(([k]) => k).join('|');
  if (nav.dataset.sections !== keys) {
    nav.dataset.sections = keys;
    nav.innerHTML = sections.map(([k, label, icon]) =>
      `<button class="tab f" data-act="tab|${k}">${I(icon)}<span>${label}</span><i aria-hidden="true"></i></button>`
    ).join('');
  }
  const prev = nav.querySelector('.on'), next = nav.querySelector(`[data-act="tab|${tab}"]`);
  if (!next || prev === next) return;
  prev?.classList.remove('on');
  prev?.removeAttribute('aria-current');
  next.classList.add('on');
  next.setAttribute('aria-current', 'page');
  if (prev && !fxOff()) {
    const dx = prev.offsetLeft + prev.offsetWidth / 2 - next.offsetLeft - next.offsetWidth / 2;
    const dy = prev.offsetTop - next.offsetTop;
    next.querySelector('i').animate([
      { transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }
    ], { duration: 245, easing: 'cubic-bezier(.22,.85,.25,1)' });
  }
}
function subFit() {
  const s = $('sub'); if (!s) return;
  i18n.now();
  s.classList.remove('t1', 't2', 'wrapFilters');
  // (no cabe = se sale por la derecha o algo baja a otra línea)
  // (o se mete en el margen derecho de la pantalla)
  const over = () => { if (s.scrollWidth > s.clientWidth + 2) return true; const k = [...s.children].filter(e => e.offsetParent); if (!k.length) return false;
    const end = s.getBoundingClientRect().right - parseFloat(getComputedStyle(s).paddingRight || 0) + 2;
    return k[k.length - 1].getBoundingClientRect().right > end || (k.length > 1 && k[k.length - 1].offsetTop > k[0].offsetTop + 4); };
  if ((desk() && !['tienda','noticias','amigos'].includes(tab)) || !over()) return;
  s.classList.add('t1');
  if (over()) s.classList.add('t2');
  if (['juegos','amigos'].includes(tab) && s.classList.contains('t2') && over()) s.classList.add('wrapFilters');
}
addEventListener('resize', () => { try { subFit(); } catch {} });

// ---------- Noticias por temas (una fila cada uno) ----------
const NEWS_CATS = [
  ['games', 'Videojuegos', 'Lanzamientos, análisis y rumores', 'gamepad-2', '#1d3f7a,#4a7ce0'],
  ['world', 'Actualidad', 'Lo que pasa en el mundo', 'globe', '#16454a,#2f9aa3'],
  ['sport', 'Deportes', 'Fútbol, baloncesto, motor y más', 'trophy', '#1f4a24,#3fa34d'],
  ['politics', 'Política', 'Gobierno, elecciones y leyes', 'landmark', '#4a1f2a,#b0445c'],
  ['economy', 'Economía', 'Empresas, mercados y tu bolsillo', 'trending-up', '#4a3a16,#c4932f'],
  ['tech', 'Tecnología', 'Móviles, ordenadores e internet', 'cpu', '#2a1f4a,#6d4ad0'],
  ['science', 'Ciencia', 'Descubrimientos, espacio y salud', 'flask-conical', '#123a4a,#2f86b0'],
  ['culture', 'Cultura', 'Cine, series, música y libros', 'clapperboard', '#4a1f45,#a8459c'],
];

const newsCards=new Map(), articleKeys=new Map();
const newsTimes={}, newsSize={}, newsAtView={};
let newsView='home', savedNews=[], savedKey='', newsSequence=0, newsPaint=0;
function newsReset(){
  newsGen++; clearTimeout(newsPaint); newsPaint=0;
  for(const obj of [newsList,newsBusy,newsTimes,newsAtView,newsSize]) for(const key of Object.keys(obj)) delete obj[key];
  newsCards.clear();articleKeys.clear();lastKey.noticias=null;
}
function newsKey(n){
  const key=n.category+'|'+n.url;
  if (!articleKeys.has(key)) articleKeys.set(key,String(++newsSequence));
  return articleKeys.get(key);
}
const localProfileKey=name=>name+'.'+(pnSt?.code || 'local');
function newsLibrary(){
  const key=localProfileKey('news.shelf');
  if (key===savedKey) return;
  if (savedKey) delete newsAtView.saved;
  savedKey=key; savedNews=[];
  try {savedNews=PNBulletin.read(localStorage.getItem(key),NEWS_CATS.map(c=>c[0]));} catch {}
}
function newsSave(id){
  const n=newsCards.get(id);
  if (!n) return;
  newsLibrary();
  const found=savedNews.some(x=>x.url===n.url);
  const items=found?savedNews.filter(x=>x.url!==n.url):[n,...savedNews];
  if (items.length>100) return toast('Tienes 100 noticias guardadas. Quita una para añadir otra.');
  try {localStorage.setItem(savedKey,JSON.stringify(items));}
  catch { return toast('No se pudo guardar la lista en este equipo.'); }
  savedNews=items;
  if (found && newsView==='saved') {
    const cards=[...$('rail').querySelectorAll('.story')], at=cards.findIndex(c=>c.dataset.k===lastKey.noticias);
    lastKey.noticias=(cards[at+1]||cards[at-1])?.dataset.k || null;
  }
  sound('toggle'); render(); toast(found?'Noticia eliminada de Guardadas':'Guardada en este equipo');
}
function newsSwitch(mode){
  if (!['home','latest','saved'].includes(mode)) return;
  closeOv();
  newsAtView[newsView]=lastKey.noticias;
  lastKey.noticias=mode===newsView?null:newsAtView[mode]||null;
  newsView=mode;render.view=null; sound('tab');render();
}
function newsBar(){
  const bar= [['home','Portada','news'],['latest','Últimas','clock'],['saved','Guardadas','star']].map(([mode,label,icon])=>navChip(label,'newsView|'+mode,I(icon),newsView===mode)).join('');
  return `${subLt('<span class="chipGrp">'+bar+'</span>')}${newsView==='saved'?'':`<span class="chipSep"></span>${navChip('Temas','newsTopics',I('layers'),false,true)}
    <span class="chipGrp end">${navChip('Actualizar','newsReload|all',I('refresh-cw'),false)}</span>`}`;
}
function newsTopics(){
  const topics=NEWS_CATS.filter(([v])=>newsList[v]!==null);
  overlay(`<div class="kicker">${I('news')} Noticias</div><h2>Temas</h2>
    <div class="catalogGrid topicsGrid">${topics.map(([v,label,,icon])=>`<button class="btn f" data-act="newsJump|${v}">${I(icon)}<span>${label}</span></button>`).join('')}</div>
    <div class="actions pick">${btn('Cerrar','close',0,'x')}</div>`);
}
function newsJump(v){
  closeOv();
  if (newsView!=='home') newsSwitch('home');
  const next=$('rail').querySelector(`.nRow[data-v="${CSS.escape(v)}"] .f`);
  if (next) { sound('move'); next.focus({preventScroll:true}); }
}
function newsCycle(n){
  const modes=['home','latest','saved'];
  newsSwitch(modes[(modes.indexOf(newsView)+n+modes.length)%modes.length]);
}
function newsFill(v,force=false){
  if(newsBusy[v] || newsList[v]===null || (!force && newsList[v]!==undefined && (!newsTimes[v] || Date.now()-newsTimes[v]<900000))) return;
  const gen=newsGen;
  newsBusy[v]=true;
  api.news(v,force).catch(()=>[]).then(data=>{
    if(gen!==newsGen) return;
    const stories=Array.isArray(data)?PNBulletin.unique(data.map(n=>PNBulletin.article(n,v))):[];
    if (data===null) newsList[v]=null;
    else if (stories.length || !newsList[v]?.length) newsList[v]=stories;
    const selected=newsCards.get(lastKey.noticias?.slice(2));
    if (newsView==='home' && newsList[v]?.length && (lastKey.noticias==='empty:'+v ||
        (selected?.category===v && !newsList[v].some(story=>story.url===selected.url)))) {
      lastKey.noticias='n:'+newsKey(newsList[v][0]);
    }
    newsBusy[v]=false; newsTimes[v]=Date.now();
    // Agrupar las respuestas que llegan juntas. Mantener el artículo mientras se esté leyendo.
    if (tab==='noticias' && newsView!=='saved' && !newsPaint) newsPaint=setTimeout(()=>{
      newsPaint=0;
      if(tab==='noticias' && newsView!=='saved') render();
    },75);
  });
}
function newsReload(v){
  for(const [id] of NEWS_CATS) if (v===id || v==='all') newsFill(id,true);
  toast('Actualizando noticias…');
}
function storyTile(n){
  const id=newsKey(n), c=newsCat(n.category), saved=savedNews.some(s=>s.url===n.url);
  newsCards.set(id,n);
  return `<button class="story f" data-k="n:${id}" data-act="newsOpen|${id}" style="--topic:${c[4].split(',')[1]}">
    <span class="nThumb wide${n.img?' img':''}" ${n.img?`data-img="${esc(n.img)}"`:''} style="background-image:linear-gradient(145deg,${c[4]})">${I(c[3])}</span>
    <span class="nText"><span class="nMeta"><b data-noi18n>${esc(n.src)}</b><span>${newsAgo(n.when)}</span></span>
    <span class="nTitle" data-noi18n>${esc(n.title)}</span></span>${saved?`<i class="nSaved">${I('star')}</i>`:''}</button>`;
}
function newsCat(v){return NEWS_CATS.find(c=>c[0]===v)||NEWS_CATS[0];}
function newsRow(v,list){
  const c=newsCat(v),size=newsSize[v]||12;
  const inside=list?.length ? list.slice(0,size).map(storyTile).join('')+
    (list.length>size?`<button class="f moreNews" data-k="more:${v}" data-act="newsMore|${v}">Ver más ${I('chevron-right')}</button>`:'') :
    `<button class="f moreNews" data-k="empty:${v}" data-act="newsReload|${v}">${I('refresh-cw')}${newsBusy[v]?'Buscando noticias…':'Volver a intentar'}</button>`;
  return `<div class="nRow" data-v="${v}" style="--topic:${c[4].split(',')[1]}">
    <div class="nTopic">${I(c[3])}<span>${c[1]}</span></div><div class="nList">${inside}</div></div>`;
}
function newsMore(v){
  const size=newsSize[v]||(v==='latest'?24:12);
  newsSize[v]=size+12;
  const item=v==='latest'?PNBulletin.latest(Object.values(newsList))[size]:newsList[v]?.[size];
  if (item) lastKey.noticias='n:'+newsKey(item);
  render();
}
function newsRail(){
  newsLibrary();
  newsCards.clear();
  if(newsView!=='saved') for(const [v] of NEWS_CATS) newsFill(v);
  if(newsView==='home'){
    const rows=NEWS_CATS.filter(([v])=>newsList[v]!==null);
    if(rows.length) return rows.map(([v])=>newsRow(v,newsList[v])).join('');
  } else {
    const items=newsView==='saved'?savedNews:PNBulletin.latest(Object.values(newsList));
    const max=newsView==='saved'?100:newsSize.latest||24;
    if(items.length) {
      let html='';
      for(let i=0;i<Math.min(max,items.length);i+=4) html+=`<div class="nRow timeline"><div class="nList">${items.slice(i,i+4).map(storyTile).join('')}</div></div>`;
      if (items.length>max) html+='<div class="nRow timeline"><div class="nList"><button class="f moreNews" data-k="more:latest" data-act="newsMore|latest">Ver más noticias</button></div></div>';
      return html;
    }
  }
  const saved=newsView==='saved';
  return `<div class="nRow timeline"><div class="nList"><button class="moreNews f" data-k="empty:${newsView}" data-act="${saved?'newsView|home':'newsReload|all'}">${I(saved?'news':'refresh-cw')}${saved?'Ir a Portada':'Actualizar noticias'}</button></div></div>`;
}
function newsHero(k){
  const [kind,id]=String(k||'').split(':'),n=kind==='n' && newsCards.get(id);
  const c=newsCat(n?.category || id), theme=c[4].split(',')[1];
  setBg(null,'noticias');
  if(!n) {
    const saved=newsView==='saved', more=kind==='more', loading=!!newsBusy[id] || (id==='latest' && Object.values(newsBusy).some(Boolean));
    const title=saved?'Tu lista de lectura':more?'Más titulares':loading?'Buscando noticias…':'No hay noticias ahora';
    return `<div class="nFeature empty"><div><div class="kicker">${I('news')} ${saved?'Guardadas':id==='latest'?'Últimas':c[1]}</div><h1>${title}</h1>
      <p class="nIntro">${saved?'Abre una noticia y pulsa «Guardar» para leerla más tarde en este equipo.':more?'Continúa explorando las noticias de esta sección.':loading?'Consultando los medios de tu región.':'Puedes volver a intentarlo o elegir otro tema.'}</p></div></div>`;
  }
  const saved=savedNews.some(s=>s.url===n.url), text=n.sum && n.sum!==n.title ? n.sum:'';
  const date=newsAgo(n.when);
  return `<article class="nFeature" style="--topic:${theme}">
    <div class="nCover" style="background-image:linear-gradient(140deg,${c[4]})">${I(c[3])}${n.img?`<img alt="" decoding="async" referrerpolicy="no-referrer" src="${esc(n.img)}">`:''}</div>
    <div class="nCopy"><div class="nBy"><span>${I(c[3])}${c[1]}</span><b data-noi18n>${esc(n.src)}</b>${date?`<time>${date}</time>`:''}</div>
    <h1 class="${n.title.length>95?'long':''}" title="${esc(n.title)}" data-noi18n>${esc(n.title)}</h1>
    ${text?`<p class="nIntro" data-noi18n>${esc(text)}</p>`:''}
    <div class="actions">${btn('Leer noticia','newsOpen|'+id,1,'globe')}${btn(saved?'Quitar de guardadas':'Guardar','newsSave|'+id,0,saved?'check':'star')}</div></div></article>`;
}
$('hero').addEventListener('error',e=>{if(e.target.matches?.('.nCover img')) e.target.remove();},true);
function newsMove(el,dir){
  const row=el.closest('.nRow');
  if(!row) return false;
  const vertical=dir==='u'||dir==='d';
  let target=dir==='r'?el.nextElementSibling:el.previousElementSibling;
  if (vertical){
    const neighbour=dir==='u'?row.previousElementSibling:row.nextElementSibling;
    if (!neighbour && dir==='u') { target=$('hero').querySelector('.actions .f') || $('sub').querySelector('.chip.on'); }
    else if (!neighbour) target=null;
    else {
      const x=el.getBoundingClientRect().left;
      const options=[...neighbour.querySelectorAll('.f')];
      target=options.reduce((a,b)=>Math.abs(a.getBoundingClientRect().left-x)<=Math.abs(b.getBoundingClientRect().left-x)?a:b);
    }
  }
  if(target) {sound('move'); target.focus({preventScroll:true});} else bump(el,dir);
  return true;
}
function newsRailTo(el,instant){
  const rail=$('rail'),row=el.closest('.nRow'),list=el.closest('.nList');
  const behavior=instant || fxOff()?'instant':'smooth';
  if(list){
    const edge=list.getBoundingClientRect(),box=el.getBoundingClientRect();
    const x=box.left<edge.left+8?box.left-edge.left-10:box.right>edge.right-8?box.right-edge.right+10:0;
    if (x) list.scrollTo({left:list.scrollLeft+x,behavior});
  }
  if(row){
    const r=rail.getBoundingClientRect(), box=row.getBoundingClientRect();
    const y=box.top<r.top?box.top-r.top:box.bottom>r.bottom?box.bottom-r.bottom:0;
    if (y || instant) rail.scrollTo({top:rail.scrollTop+y,behavior});
  }
}

