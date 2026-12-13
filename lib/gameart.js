// Carátula (tile: vertical) y fondo (hero: la imagen grande) de los juegos cuya tienda no los da: los instalados de Epic (su manifiesto no
// trae imágenes), EA, Ubisoft, Battle.net, Rockstar, los añadidos a mano, los de Xbox o GOG a los que les falte alguna…
// (12-12-2026, el usuario: «No sé por qué Fortnite no tiene icono») Fortnite instalado (de Epic) salía con un mando genérico en la tarjeta
// del juego abierto del menú rápido, sin imagen en el menú de volver al juego y sin fondo en su ficha: la biblioteca del proceso principal
// (main.js, `games`) no tenía ninguna imagen suya, y la carátula que se buscaba por su nombre (renderer, artFill) solo llegaba a la fila de
// Juegos. Ahora se buscan aquí, para cualquier juego al que le falten, y se guardan con la biblioteca (games-cache.json).
// De dónde, por orden:
//  1. Epic: el catálogo que guarda en el PC el launcher de Epic (catcache.bin: las imágenes oficiales del juego). Sin conexión.
//  2. Lo encontrado antes por su nombre (gameart.json, en los datos de Playnido). Sin conexión.
//  3. Por su nombre (lib/trailers.js): Steam, su ficha de Microsoft Store y Wikipedia. Lo que no se encuentra se vuelve a mirar a la semana;
//     sin conexión no se apunta nada (se mira cuando la haya).
const fs = require('fs');
const path = require('path');

const MISS_TTL = 7 * 864e5;
const norm = t => String(t || '').replace(/[™®©]/g, '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
let file = null, cache = null, saveT = null;
let lookup = null;   // (las pruebas ponen la suya; si no, lib/trailers.js)
function init(userData, opt) { file = path.join(userData, 'gameart.json'); cache = null; if (opt && opt.lookup) lookup = opt.lookup; if (opt && opt.epicFiles) EPIC_CACHE = opt.epicFiles; if (opt && 'online' in opt) onlineFn = opt.online; }
function load() {
  if (cache) return cache;
  try { cache = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { cache = null; }
  if (!cache || typeof cache !== 'object' || Array.isArray(cache)) cache = {};
  // (12-12-2026: fotos de Wikipedia que no eran su carátula -lib/trailers.js, wikiCover-: las guardadas de antes se vuelven a buscar)
  for (const [k, e] of Object.entries(cache)) if (e && /\/wikipedia\/commons\//.test(e.tile || '') && !(e.t > Date.UTC(2026, 11, 12, 21))) delete cache[k];
  return cache;
}
function saveNow() {
  clearTimeout(saveT); saveT = null;
  if (!file || !cache) return;
  try { const tmp = file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(cache)); fs.renameSync(tmp, file); } catch {}
}
function save() { clearTimeout(saveT); saveT = setTimeout(saveNow, 1500); if (saveT.unref) saveT.unref(); }
let onlineFn = null;
const online = () => { try { return onlineFn ? !!onlineFn() : require('electron').net.isOnline(); } catch { return true; } };

// ---------- Epic: su catálogo en el PC ----------
let EPIC_CACHE = [
  path.join(process.env.PROGRAMDATA || 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Catalog', 'catcache.bin'),
  path.join(process.env.LOCALAPPDATA || '', 'EpicGamesLauncher', 'Saved', 'Data', 'Catalog', 'catcache.bin'),
];
let epicMap = null, epicFile = null, epicMt = 0;
function epicImages() {
  const f = EPIC_CACHE.find(p => { try { return fs.statSync(p).size > 0; } catch { return false; } });
  if (!f) return new Map();
  let mt = 0; try { mt = fs.statSync(f).mtimeMs; } catch {}
  if (epicMap && epicFile === f && epicMt === mt) return epicMap;
  let list = null;
  try {
    const raw = fs.readFileSync(f, 'utf8').trim();
    try { list = JSON.parse(Buffer.from(raw, 'base64').toString('utf8')); } catch { list = JSON.parse(raw); }
  } catch { list = null; }
  // (en algunos PC la lista va dentro de un objeto: como en lib/consoles.js, epicCatalog)
  if (list && !Array.isArray(list)) list = list.elements || list.items || list.data || Object.values(list).find(Array.isArray) || [];
  const m = new Map();
  for (const it of Array.isArray(list) ? list : []) {
    if (!it || !Array.isArray(it.keyImages)) continue;
    const img = (...ks) => { for (const k of ks) { const x = it.keyImages.find(i => i && i.type === k && typeof i.url === 'string' && /^https?:/i.test(i.url)); if (x) return x.url; } return null; };
    const v = { tile: img('DieselGameBoxTall', 'OfferImageTall', 'DieselStoreFrontTall'), hero: img('DieselGameBox', 'OfferImageWide', 'DieselStoreFrontWide', 'Featured') };
    if (!v.tile && !v.hero) continue;
    for (const r of it.releaseInfo || []) if (r && r.appId && !m.has('app:' + r.appId)) m.set('app:' + r.appId, v);
    if (it.id) m.set('cat:' + it.id, v);
  }
  epicMap = m; epicFile = f; epicMt = mt;
  return m;
}

// Lo que ya se sabe, al momento y sin conexión: rellena lo que le falta a cada juego (en el mismo objeto). → cuántas imágenes ha puesto
function apply(games) {
  const c = load();
  let ep = null, n = 0;
  for (const g of games || []) {
    if (!g || (g.tile && g.hero)) continue;
    const put = v => { if (!v) return; if (!g.tile && v.tile) { g.tile = v.tile; n++; } if (!g.hero && v.hero) { g.hero = v.hero; n++; } };
    if (g.store === 'epic') { ep = ep || epicImages(); put(ep.get('app:' + g.id) || (g.cat ? ep.get('cat:' + g.cat) : null)); }
    const e = c[norm(g.title)];
    if (e) put({ tile: e.tile || null, hero: e.hero || null });
  }
  return n;
}

// Por su nombre: lo guardado o, si no está (o lo que no se encontró ya tiene una semana), se busca. → { tile, hero } (null lo que no hay)
const busy = new Map();
async function look(title) {
  const k = norm(title);
  if (!k) return { tile: null, hero: null };
  const c = load(), e = c[k];
  const have = () => ({ tile: (e && e.tile) || null, hero: (e && e.hero) || null });
  if (e && ((e.tile && e.hero) || Date.now() - (e.t || 0) < MISS_TTL)) return have();
  if (!online()) return have();
  if (busy.has(k)) return busy.get(k);
  const p = (async () => {
    const L = lookup || require('./trailers');
    // (una detrás de otra: la carátula busca el juego en Steam y el fondo reutiliza lo encontrado)
    const tile = (e && e.tile) || await Promise.resolve(L.cover(title)).catch(() => null) || null;
    const hero = (e && e.hero) || ((await Promise.resolve(L.art(title)).catch(() => null)) || []).find(u => typeof u === 'string' && /^https?:/i.test(u)) || null;
    // (se ha ido la conexión a medias: no se apunta que no hay)
    if (!online() && !tile && !hero) return { tile: null, hero: null };
    c[k] = { tile: tile || '', hero: hero || '', t: Date.now() };
    save();
    return { tile, hero };
  })().finally(() => busy.delete(k));
  busy.set(k, p);
  return p;
}
// La carátula sola (main.js, 'coverArt': la fila de Juegos la pide para los que no tienen una vertical)
const cover = async title => (await look(title)).tile;

// Busca, de uno en uno y por detrás, lo que les falta a los juegos (como mucho `max` cada vez). → cuántas imágenes ha puesto
async function fill(games, max) {
  const want = (games || []).filter(g => g && g.title && (!g.tile || !g.hero));
  let n = 0;
  for (const g of want.slice(0, max || 40)) {
    if (!online()) break;
    const v = await look(g.title).catch(() => null);
    if (!v) continue;
    if (!g.tile && v.tile) { g.tile = v.tile; n++; }
    if (!g.hero && v.hero) { g.hero = v.hero; n++; }
  }
  return n;
}

module.exports = { init, apply, look, cover, fill, norm, _saveNow: saveNow };
