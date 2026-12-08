// Catálogo de la tienda: populares, novedades y géneros (tienda pública de Steam, precios de España),
// búsqueda, ficha con precio y comparación con otras tiendas (CheapShark, en dólares).
const UA = { 'User-Agent': 'Playnido/0.3 (Windows desktop game launcher)' };
const T = () => AbortSignal.timeout(10000);
const j = async (u, h) => { const r = await fetch(u, { signal: T(), headers: h }); if (!r.ok) throw new Error(`La tienda respondió ${r.status}`); return r.json(); };
const NOT_GAMES = /^Steam (Machine|Deck|Controller|Frame|Link)\b/i;

const GENRES = { accion: 19, aventura: 21, rpg: 122, deportes: 701, carreras: 699, estrategia: 9, indie: 492, shooter: 1774, simulacion: 599, terror: 1667 };
const cap = id => `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/library_600x900.jpg`;
const hero = id => `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/library_hero.jpg`;
const item = (id, title, price, extra) => ({ id: String(id), title, tile: cap(id), hero: hero(id), price, ...extra });
const money = require('./money');
// (céntimos de Steam → en la moneda de tu región: en algunos países Steam cobra en dólares)
const eur = (cents, cur) => (cents == null ? null : money.conv(cents / 100, cur || region.currency()));

// Idioma de los textos (nombres, descripciones, géneros): el de Playnido. Los precios siguen siendo los de España, en euros
const STEAM_L = { es: 'spanish', en: 'english', fr: 'french', de: 'german', it: 'italian', pt: 'brazilian', zh: 'schinese', ja: 'japanese', ko: 'koreana', tr: 'turkish', ru: 'russian' };
let SL = 'spanish';
function setLang(l) { const n = STEAM_L[String(l || '').slice(0, 2)] || 'spanish'; if (n !== SL) { SL = n; cache.clear(); } }
const cache = new Map();
// (la región: Ajustes › Región) los precios de Steam y GOG de ese país
const region = require('./region');
function clearCache() { cache.clear(); }
const inFlight = new Map();   // (lo mismo pedido dos veces a la vez -la ficha y la precarga de la siguiente-: una sola petición)
async function cached(key, ms, fn) {
  const c = cache.get(key);
  if (c && Date.now() - c.t < ms) return c.v;
  if (inFlight.has(key)) return inFlight.get(key);
  const pr = fn(); inFlight.set(key, pr);
  let v; try { v = await pr; } finally { inFlight.delete(key); }
  // (lo que salió a medias —una web que no respondió— se vuelve a pedir pronto, no media hora después)
  cache.set(key, { t: v && v.partial ? Date.now() - ms + 90e3 : Date.now(), v });
  return v;
}
// (pedido: «sigue apareciendo solo Instant Gaming de keys») CheapShark bloqueaba la conexión por exceso de peticiones: lo que había
// contestado se perdía al cerrar Playnido y cada arranque (la precarga de la Tienda) le volvía a pedir 16 cosas de golpe. Ahora:
// - lo contestado se guarda en disco (cheapshark.json): el id de CheapShark de cada juego para siempre, los precios 3 horas;
// - una petición cada 1,5 s como mucho (en cola), nunca a la vez;
// - tras un bloqueo se espera 10 min, luego 20, 40… hasta 2 h, también guardado en disco (cerrar y abrir no lo salta);
// - mientras, sale lo último que se tenía.
const CS_UA = { 'User-Agent': 'Playnido/1.0 (Windows game launcher; +https://playnido2.github.io/playnido/)' };
const csFile = () => { try { return require('path').join(require('electron').app.getPath('userData'), 'cheapshark.json'); } catch { return null; } };
let csDisk = null, csSaveT = null;
function csLoad() {
  if (csDisk) return csDisk;
  csDisk = { ids: {}, deals: {}, blockedUntil: 0, strikes: 0 };
  try { Object.assign(csDisk, JSON.parse(require('fs').readFileSync(csFile(), 'utf8'))); } catch {}
  return csDisk;
}
function csSave() {
  clearTimeout(csSaveT);
  csSaveT = setTimeout(() => {
    const d = csLoad(), now = Date.now();
    for (const [k, x] of Object.entries(d.deals)) if (now - x.at > 7 * 86400e3) delete d.deals[k];
    try { const f = csFile(); if (f) require('fs').writeFileSync(f, JSON.stringify(d)); } catch {}
  }, 2000);
}
let csQ = Promise.resolve(), csLast = 0;
const csGet = u => {
  const p = csQ.then(async () => {
    const d = csLoad();
    if (Date.now() < d.blockedUntil) throw new Error('bloqueado');
    const w = csLast + 1500 - Date.now(); if (w > 0) await new Promise(r => setTimeout(r, w));
    csLast = Date.now();
    const r = await fetch(u, { signal: T(), headers: CS_UA });
    if (r.status === 429 || r.status === 403 || r.status === 400) {
      d.strikes = Math.min((d.strikes || 0) + 1, 5); d.blockedUntil = Date.now() + 10 * 60e3 * 2 ** (d.strikes - 1); csSave();
      throw new Error('bloqueado ' + r.status);
    }
    if (!r.ok) throw new Error(`La tienda respondió ${r.status}`);
    if (d.strikes) { d.strikes = 0; csSave(); }
    return r.json();
  });
  csQ = p.catch(() => {});
  return p;
};
async function csDeals(appid) {
  const d = csLoad(), c = d.deals[appid];
  if (c && Date.now() - c.at < 3 * 3600e3) return c.v;
  if (Date.now() < d.blockedUntil) return c ? c.v : null;
  try {
    let v = [], id = d.ids[appid];
    if (id === undefined) {
      const g = await csGet(`https://www.cheapshark.com/api/1.0/games?steamAppID=${appid}`);
      id = d.ids[appid] = Array.isArray(g) && g[0] ? g[0].gameID : '';
    }
    if (id) {
      const deals = await csGet(`https://www.cheapshark.com/api/1.0/games?id=${id}`);
      v = (deals.deals || []).filter(x => x.storeID !== '1' && x.storeID !== '11').map(x => ({ storeID: x.storeID, usd: +x.price, dealID: x.dealID })).sort((a, b) => a.usd - b.usd);
    }
    d.deals[appid] = { at: Date.now(), v }; csSave();
    return v;
  } catch { return c ? c.v : null; }
}

async function featured(kind) {
  const f = await cached('featured:' + region.cc(), 15 * 60e3, () => j(`https://store.steampowered.com/api/featuredcategories?cc=${region.cc()}&l=${SL}`));
  const list = (f[kind] && f[kind].items) || [];
  const seen = new Set();
  return list.filter(x => x.type === 0 && !NOT_GAMES.test(x.name) && !seen.has(x.id) && seen.add(x.id))
    .map(x => item(x.id, x.name, { final: eur(x.final_price, x.currency), initial: eur(x.original_price, x.currency), discount: x.discount_percent || 0 }));
}

// Secciones: populares, ofertas, novedades o un género (etiqueta de Steam). Solo juegos (category1=998).
const SECTIONS = { populares: 'filter=topsellers', ofertas: 'specials=1&filter=topsellers', novedades: 'filter=popularnew' };
// (el usuario: "scroll infinito, como en Steam") start: desde qué puesto de la lista; cada página, 40 juegos más
async function genre(g, start = 0) {
  const q = SECTIONS[g] || (GENRES[g] ? `tags=${GENRES[g]}&filter=topsellers` : null);
  if (!q) return [];
  start = Math.max(0, Math.min(2000, +start || 0));
  const r = await cached('genre:' + g + ':' + start, 30 * 60e3, () => j(`https://store.steampowered.com/search/results/?query&start=${start}&count=40&${q}&category1=998&json=1&cc=${region.cc()}&l=${SL}`));
  const out = [];
  for (const x of r.items || []) {
    const m = String(x.logo || '').match(/\/apps\/(\d+)\//);
    if (m && !NOT_GAMES.test(x.name)) out.push(item(m[1], x.name, null));
  }
  return fixImages(out);
}

// Los juegos nuevos guardan cada imagen en una ruta propia: si la portada vertical no existe,
// se pide la imagen de cabecera correcta a la ficha del juego.
const imgCache = new Map();
async function steamAssets(appid) {
  try {
    const q = encodeURIComponent(JSON.stringify({ ids: [{ appid: +appid }], context: { language: 'spanish', country_code: region.cc() }, data_request: { include_assets: true } }));
    const r = await j(`https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${q}`);
    const it = r && r.response && r.response.store_items && r.response.store_items[0];
    return it && it.assets && it.assets.asset_url_format ? it.assets : null;
  } catch { return null; }
}
async function fixImages(list) {
  let i = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (i < list.length) {
      const it = list[i++];
      if (imgCache.has(it.id)) { Object.assign(it, imgCache.get(it.id)); continue; }
      const fix = {};
      try {
        const h = await fetch(it.tile, { method: 'HEAD', signal: T() });
        if (!h.ok) {
          // (el usuario: "juegos cuyas portadas son más grandes que la cuadrícula", p. ej. Resident Evil Requiem) la portada vertical de
          // verdad está en una ruta con un código propio, que da la API de la tienda de Steam; la imagen ancha solo si no la tiene
          const a = await steamAssets(it.id);
          const A = f => a && a[f] ? 'https://shared.akamai.steamstatic.com/store_item_assets/' + a.asset_url_format.replace('${FILENAME}', a[f]) : null;
          if (A('library_capsule_2x') || A('library_capsule')) {
            fix.tile = A('library_capsule_2x') || A('library_capsule');
            if (A('library_hero')) fix.hero = A('library_hero');
          } else {
            const d = (await j(`https://store.steampowered.com/api/appdetails?appids=${it.id}&filters=basic`))[it.id];
            if (d && d.success && d.data.header_image) { fix.tile = d.data.header_image; fix.hero = d.data.header_image; fix.wideArt = true; }
          }
        }
      } catch {}
      imgCache.set(it.id, fix);
      Object.assign(it, fix);
    }
  }));
  return list;
}

async function search(term) {
  const r = await j(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(term)}&l=${SL}&cc=${region.cc()}`);
  return fixImages((r.items || []).filter(x => x.type === 'app').map(x => item(x.id, x.name, x.price ? { final: eur(x.price.final, x.price.currency), initial: eur(x.price.initial, x.price.currency), discount: 0 } : null)));
}

// Ficha: descripción, géneros y precio en euros de Steam + precios de otras tiendas.
// (el usuario: "¿se puede hacer que carguen antes los precios?") Steam, CheapShark y GOG a la vez (antes, uno detrás de otro); GOG, con el
// nombre que ya trae la fila (hint), sin esperar a la ficha de Steam
async function details(appid, hint) {
  return cached('d:' + appid, 30 * 60e3, async () => {
    const out = { id: String(appid) };
    const csP = csDeals(String(appid));
    const gogP = hint ? gogPrice(hint).catch(() => null) : null;
    try {
      const d = (await j(`https://store.steampowered.com/api/appdetails?appids=${appid}&cc=${region.cc().toLowerCase()}&l=${SL}&filters=basic,price_overview,genres,release_date`))[appid];
      if (d && d.success) {
        const x = d.data;
        out.title = x.name;
        out.desc = x.short_description ? x.short_description.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&amp;/g, '&') : '';
        out.genres = (x.genres || []).map(g => g.description);
        out.date = x.release_date && x.release_date.date;
        out.free = !!x.is_free;
        if (x.price_overview) out.price = { final: eur(x.price_overview.final, x.price_overview.currency), initial: eur(x.price_overview.initial, x.price_overview.currency), discount: x.price_overview.discount_percent };
      }
    } catch {}
    const cs = await csP;
    out.others = cs ? cs.slice() : [];
    if (!cs) out.partial = true;
    // GOG: su precio de verdad en euros (CheapShark no siempre lo tiene)
    if (out.title || hint) try {
      let gp = gogP ? await gogP : null;
      if (!gp && out.title && (!hint || normT(hint) !== normT(out.title))) gp = await gogPrice(out.title);
      if (gp) out.others = [...out.others.filter(o => o.storeID !== '7'), { storeID: '7', eur: gp.eur, disc: gp.disc, url: gp.url }];
    } catch {}
    // Epic Games no deja consultar sus precios: si CheapShark no lo trae, sale igual para abrir su ficha en la tienda
    if (!out.others.some(o => o.storeID === '25')) out.others.push({ storeID: '25', eur: null, noPrice: true });
    return out;
  });
}

const normT = t => String(t || '').replace(/[™®©]/g, '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
async function gogPrice(title) {
  const r = await j(`https://catalog.gog.com/v1/catalog?limit=10&query=like%3A${encodeURIComponent(title)}&order=desc%3Ascore&productType=in%3Agame%2Cpack&countryCode=${region.cc()}&locale=${region.loc()}&currencyCode=${region.currency()}`);
  const p = (r.products || []).find(x => normT(x.title) === normT(title) && x.price && x.price.finalMoney);
  if (!p) return null;
  const fin = parseFloat(p.price.finalMoney.amount), base = parseFloat((p.price.baseMoney || {}).amount) || fin;
  return { eur: fin, disc: base > fin ? Math.round((1 - fin / base) * 100) : 0, url: p.storeLink ? p.storeLink.replace('/en/', `/${region.gog()}/`) : null };
}

module.exports = { setLang, clearCache, featured, genre, search, details, GENRES };
