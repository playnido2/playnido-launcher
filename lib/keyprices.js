// Precio en Instant Gaming (web de CLAVES) para el comparador: su página de búsqueda trae los productos en JSON dentro del HTML.
// Solo la versión de PC normal del juego (ni DLC, ni ediciones raras si está la normal), en euros y con existencias.
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36', 'Accept-Language': 'es-ES,es;q=0.9' };
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[®™©:'’.,!¡¿?\-–—]/g, ' ').replace(/\s+/g, ' ').trim();
const cache = new Map();
const region = require('./region');
// (la región: Ajustes › Región) la web de Instant Gaming en el idioma de ese país, y solo las claves que se pueden canjear allí
// (cada producto trae la lista de países donde vale)
const igBase = () => `https://www.instant-gaming.com/${region.igLang()}/`;
// (la página de búsqueda se llama distinto en cada idioma)
const IG_SEARCH = { es: 'busquedas', en: 'search', fr: 'rechercher', de: 'suche', it: 'ricerca', pt: 'pesquisar', nl: 'zoek' };
const igSearch = t => `${igBase()}${IG_SEARCH[region.igLang()] || 'search'}/?query=${encodeURIComponent(t)}`;
const okHere = p => region.igOk(p.white, p.black);

// Los productos de la búsqueda: el JSON que trae la página (window.searchResults = {"hits":[…]}); si no está, por partes, como antes
function parse(html) {
  const i = html.indexOf('window.searchResults = ');
  if (i >= 0) {
    try {
      const s = html.indexOf('{', i), e = html.indexOf('};', s);
      const hits = JSON.parse(html.slice(s, e + 1)).hits || [];
      if (hits.length) return hits.map(p => ({ name: p.name, full: p.fullname, dlc: +p.is_dlc === 1, stock: +p.has_stock === 1, platform: p.platform,
        eur: parseFloat(p.price_eur || p.price), id: String(p.prod_id), seo: p.seo_name, disc: +p.discount || 0,
        white: p.country_whitelist || null, black: p.country_blacklist || null }));
    } catch {}
  }
  const out = [];
  const re = /"fullname":"((?:[^"\\]|\\.)*)"/g;
  let m;
  while ((m = re.exec(html))) {
    const after = html.slice(m.index, m.index + 1500), before = html.slice(Math.max(0, m.index - 700), m.index);
    const g = (src, k) => { const x = src.match(new RegExp(`"${k}":"?([^",}]*)"?`)); return x ? x[1] : null; };
    const disc = [...before.matchAll(/"discount":(\d+)/g)].pop();
    // (el nombre entero, comas incluidas: «Warhammer 40,000: Darktide» se quedaba en «Warhammer 40» y no se encontraba)
    const nm = after.match(/"name":"((?:[^"\\]|\\.)*)"/);
    let name; try { name = JSON.parse('"' + (nm ? nm[1] : '') + '"'); } catch { name = nm ? nm[1] : null; }
    out.push({ name, full: m[1], dlc: g(after, 'is_dlc') === '1', stock: g(after, 'has_stock') === '1', platform: g(after, 'platform'), eur: parseFloat(g(after, 'price_eur') || g(after, 'price')),
      id: g(after, 'prod_id'), seo: g(after, 'seo_name'), disc: disc ? +disc[1] : 0 });
  }
  return out;
}

async function instantGaming(title) {
  const key = norm(title), ck = region.cc() + '|' + key;
  const c = cache.get(ck); if (c && Date.now() - c.at < 30 * 60e3) return c.v;
  let v = null;
  try {
    const r = await fetch(igSearch(title), { headers: UA, signal: AbortSignal.timeout(9000) });
    const all = parse(await r.text()).filter(p => !p.dlc && p.stock && p.eur > 0 && okHere(p) &&/^(steam|epic|ubisoft connect|ea app|gog|rockstar|battle\.net|microsoft store)/i.test(p.platform || ''));
    // el mismo nombre; si no, el que empieza por él (ediciones) y el más barato
    const same = all.filter(p => norm(p.name) === key);
    // (solo ediciones del MISMO juego: lo que sobra del nombre son palabras de edición; «Elden Ring Nightreign» es otro juego)
    const ED = /^((standard|deluxe|gold|complete|ultimate|premium|digital|definitive|goty|game of the year|edition|edicion|bundle|pc|steam)\s*)+$/;
    const pool = same.length ? same : all.filter(p => { const n = norm(p.name); return n.startsWith(key + ' ') && ED.test(n.slice(key.length + 1)); });
    pool.sort((a, b) => a.eur - b.eur);
    const p = pool[0];
    if (p) v = { store: 'ig', eur: +p.eur.toFixed(2), disc: p.disc, edition: same.length ? null : p.name, platform: p.platform, url: `${igBase()}${p.id}-${p.seo}/` };
  } catch {}
  cache.set(ck, { at: Date.now(), v });
  return v;
}

// (el usuario: "las keys: de qué consola o tienda de PC son, y filtrar por Steam, PlayStation, Xbox, Switch…") todas las plataformas que
// venda (las claves de consola incluidas): la más barata de cada una, del mismo juego
const allCache = new Map();
// (el usuario: "¿por qué siguen sin aparecer las keys de consolas?") los nombres de las tiendas de consola traen símbolos y coletillas
// («EA SPORTS FC™ 27», «… - Edición de Archivo», «… PS4 & PS5») y con ellos Instant Gaming no encuentra nada: se busca el nombre limpio
const EDW = 'edici[oó]n|edition|standard|est[aá]ndar|deluxe|ultimate|gold|oro|complete|completa|premium|definitive|definitiva|digital|archivo|cross-gen|bundle|pack|lote|multigeneraci[oó]n|vault';
function cleanTitle(t) {
  return String(t || '').replace(/[™®©]/g, '')
    .replace(new RegExp(`\\s+[-–—]\\s+(?:[^-–—]*\\b(?:${EDW}))[^]*$`, 'i'), '')
    .replace(/\s*\((?:PS4|PS5|Xbox[^)]*|Nintendo Switch[^)]*|Switch[^)]*)\)\s*$/i, '')
    .replace(/\s+(?:para\s+)?(?:PS4|PS5|Xbox Series X\|S|Xbox One|Nintendo Switch(?: 2)?)(?:\s*(?:&|y|and|\/)\s*(?:PS4|PS5|Xbox Series X\|S|Xbox One))?$/i, '')
    .replace(new RegExp(`\\s+(?:${EDW})(?:\\s+(?:${EDW}))*$`, 'i'), '')
    .replace(/\s+/g, ' ').trim() || String(t || '').trim();
}
async function instantGamingAll(title) {
  title = cleanTitle(title);
  const key = norm(title), ck = region.cc() + '|' + key;
  const c = allCache.get(ck); if (c && Date.now() - c.at < 30 * 60e3) return c.v;
  let v = [];
  try {
    const r = await fetch(igSearch(title), { headers: UA, signal: AbortSignal.timeout(9000) });
    const all = parse(await r.text()).filter(p => !p.dlc && p.stock && p.eur > 0 && okHere(p) &&p.platform && !/^other$/i.test(p.platform));
    const same = all.filter(p => norm(p.name) === key);
    const ED = /^((standard|deluxe|gold|complete|ultimate|premium|digital|definitive|goty|game of the year|edition|edicion|bundle|pc|steam|xbox|series|x|s|one|ps4|ps5|playstation|switch|nintendo|2)\s*)+$/;
    // (el mismo juego: igual, igual quitando su edición —«… - Edición de Archivo»—, o con palabras de edición detrás)
    const ok = p => { const n = norm(p.name); return n === key || norm(cleanTitle(p.name)) === key || (n.startsWith(key + ' ') && ED.test(n.slice(key.length + 1))); };
    const best = new Map();
    for (const p of all.filter(ok).sort((a, b) => a.eur - b.eur)) if (!best.has(p.platform)) best.set(p.platform, p);
    v = [...best.values()].map(p => ({ store: 'ig', eur: +p.eur.toFixed(2), disc: p.disc, edition: norm(p.name) === key ? null : p.name, platform: p.platform,
      url: `${igBase()}${p.id}-${p.seo}/` }));
    allCache.set(ck, { at: Date.now(), v });
  } catch {}   // (si falla la petición no se guarda: la próxima vez se vuelve a intentar)
  return v;
}

// ---------- Eneba (otra web de claves) ----------
// (el usuario: "añade eneba que he solicitado también") su búsqueda trae las tarjetas de producto ya pintadas en el HTML: el nombre
// (con la plataforma y la región: «ELDEN RING NIGHTREIGN Código de Steam (PC) EUROPE»), la dirección (que acaba en la región:
// …-europe, …-global, …-spain) y el precio («Desde 39,99 € -29% 28,29 €»: el último es el que pagas).
// Solo claves de juego (ni DLC, ni cuentas, ni «gifts»), que se puedan canjear en tu región, la más barata de cada plataforma.
const enebaCache = new Map();
let enebaPause = 0;
const enebaSearch = t => `https://www.eneba.com/${region.lang() === 'en' ? '' : region.lang() + '/'}store/all?text=${encodeURIComponent(t)}`;
const unHtml = s => String(s || '').replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
// De qué es la clave, por su nombre (con los nombres que entiende el comparador: los mismos que da Instant Gaming)
function enebaPlat(t) {
  return /\bsteam\b/i.test(t) ? 'Steam' : /\bepic\b/i.test(t) ? 'Epic Games' : /\bEA App\b|\borigin\b/i.test(t) ? 'EA App' : /ubisoft|uplay/i.test(t) ? 'Ubisoft Connect'
    : /\bGOG\b/i.test(t) ? 'GOG' : /rockstar/i.test(t) ? 'Rockstar' : /battle\.?net/i.test(t) ? 'Battle.net'
    : /\bxbox\b/i.test(t) ? 'Xbox' : /\bPSN\b|playstation|\bPS[45]\b/i.test(t) ? 'PlayStation' : /eshop|nintendo|switch/i.test(t) ? 'Nintendo Switch'
    : /microsoft store|windows 1[01]/i.test(t) ? 'Microsoft Store' : null;
}
// El nombre del juego, sin la plataforma, la región ni el tipo de clave
const PLAT_W = /\s+(?:\(|[-–]\s|código|clave|key\b|cd key|steam\b|xbox|psn\b|playstation|eshop|nintendo|ea app|origin\b|epic\b|ubisoft|uplay|gog\b|rockstar|battle\.?net|microsoft|windows|global\b|europe\b|eu\b)/i;
function parseEneba(html) {
  const out = [];
  const re = /<a\b[^>]*\btitle="([^"]+)"[^>]*\bhref="(\/[^"]+)"[^>]*><\/a>/g;
  const ms = [...html.matchAll(re)];
  ms.forEach((m, k) => {
    const title = unHtml(m[1]), href = m[2];
    const chunk = html.slice(m.index, k + 1 < ms.length ? ms[k + 1].index : m.index + 4000).slice(0, 4000);
    const prices = [...chunk.matchAll(/(?:€\s*(\d+(?:[.\s]\d{3})*[.,]\d{2}))|(?:(\d+(?:[.\s]\d{3})*[.,]\d{2})\s*€)/g)]
      .map(x => parseFloat((x[1] || x[2]).replace(/[.\s](?=\d{3}\b)/g, '').replace(',', '.')));
    if (!prices.length) return;
    const disc = chunk.match(/-(\d{1,2})\s*%/);
    out.push({ title, href, eur: prices[prices.length - 1], disc: disc ? +disc[1] : 0 });
  });
  return out;
}
async function enebaAll(title) {
  title = cleanTitle(title);
  const key = norm(title), ck = region.cc() + '|' + key;
  const c = enebaCache.get(ck); if (c && Date.now() - c.at < 30 * 60e3) return c.v;
  let v = [];
  if (Date.now() < enebaPause) return v;
  try {
    const r = await fetch(enebaSearch(title), { headers: UA, signal: AbortSignal.timeout(9000) });
    // (muchas búsquedas seguidas: Eneba contesta 429 y deja de dar resultados un rato; 10 minutos sin preguntarle)
    if (r.status === 429 || r.status === 403) enebaPause = Date.now() + 10 * 60e3;
    if (!r.ok) throw new Error('Eneba ' + r.status);
    const ED = /^((standard|deluxe|gold|complete|ultimate|premium|digital|definitive|goty|game of the year|edition|edicion|bundle)\s*)+$/;
    const best = new Map();
    for (const p of parseEneba(await r.text()).sort((a, b) => a.eur - b.eur)) {
      // (fuera lo que no es el juego: «EA Sports FC 26 - 1050 FC Points», monedas, pases, suscripciones, cuentas, regalos)
      if (!(p.eur > 0) || /\bDLC\b|\bpoints?\b|\bpuntos\b|coins?\b|monedas|credits?\b|v-?bucks|currency|season pass|battle ?pass|pase de|membership|subscription|suscripci|game pass|account|cuenta|compte|konto|gift|regalo|cadeau|geschenk|top.?up|tarjeta|card\b/i.test(p.title)) continue;
      if (!region.enebaOk(p.href)) continue;
      const plat = enebaPlat(p.title); if (!plat) continue;
      const name = norm(p.title.split(PLAT_W)[0]);
      const same = name === key, ed = !same && name.startsWith(key + ' ') && ED.test(name.slice(key.length + 1));
      if (!same && !ed) continue;
      if (!best.has(plat)) best.set(plat, { store: 'eneba', eur: +p.eur.toFixed(2), disc: p.disc, edition: same ? null : p.title.split(PLAT_W)[0].trim(), platform: plat, url: 'https://www.eneba.com' + p.href });
    }
    v = [...best.values()];
    enebaCache.set(ck, { at: Date.now(), v });
  } catch {}   // (si falla, no se guarda: la próxima vez se vuelve a intentar)
  return v;
}
// Las claves de los juegos: solo Instant Gaming (vende sus propias claves). Eneba, quitada: es un mercado de particulares y al pagar suma comisión
async function keysAll(title) {
  return instantGamingAll(title).catch(() => []);
}

module.exports = { instantGaming, instantGamingAll, enebaAll, keysAll, cleanTitle, parse, parseEneba };
