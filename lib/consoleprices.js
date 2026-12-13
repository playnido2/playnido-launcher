// Precios de las tiendas de consola (en euros, España): PlayStation Store, Microsoft Store (Xbox) y Nintendo eShop.
// Se busca el juego por su nombre y se juntan todas sus versiones con ese nombre (PS4/PS5, Switch/Switch 2, Xbox One/Series...).
// Precio = el más bajo DE PAGO entre ellas: demos, pruebas y pases de amigo no cuentan, y "Gratis" solo si ninguna versión cuesta dinero.
const { BrowserWindow } = require('electron');
// (el usuario: «hay veces que la tienda se buguea y en algunos juegos no pone precios de nada») una página colgada (un aviso que espera
// respuesta, un bucle) no contestaba nunca a executeJavaScript y la ficha se quedaba en «Buscando precios» hasta cerrar Playnido: cada
// lectura, como mucho 4 s; dos seguidas sin contestar, se deja esa tienda
const STUCK = Symbol('sin respuesta');
const evalIn = (w, code) => Promise.race([w.webContents.executeJavaScript(code), new Promise(r => setTimeout(() => r(STUCK), 4000))]);


const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36', 'Accept-Language': 'es-ES,es;q=0.9' };
const T = () => AbortSignal.timeout(12000);
// (la región: Ajustes › Región) las tiendas de consola de ese país
const region = require('./region');
const j = async (u, h) => { const r = await fetch(u, { signal: T(), headers: { ...UA, ...(h || {}) } }); if (!r.ok) throw new Error(String(r.status)); return r.json(); };

const norm = t => String(t || '').replace(/[™®©]/g, '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/\b(nintendo switch( 2)?|switch 2|playstation ?[45]|ps[45]|xbox (one|series x\|s|series x|series s)|for xbox|pc)\b/g, ' ')
  .replace(/\b(standard|digital|edition|edicion|version)\b/g, ' ')
  .replace(/[^a-z0-9]+/g, ' ').trim();
const raw = t => String(t || '').replace(/[™®©]/g, '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const DEMO = /\b(demo|trial|prueba|beta|pase de amigo|friend ?s pass|friends pass)\b/i;

// ¿Es otro juego con el mismo nombre? Un remake sale en PC años después que el original en consola
// (Resident Evil 4 de 2023 frente al Resident Evil 4 de Switch de 2019): si la versión de consola es más de 2 años
// anterior al juego de PC, no es la misma. year = año del juego de PC; date = fecha de la versión de consola.
const tooOld = (date, year) => { const y = date ? new Date(date).getFullYear() : NaN; return !!year && y > 1980 && y < year - 2; };
// Candidatos: los de mismo nombre; si no hay, una edición del mismo juego ("Hollow Knight: Voidheart Edition",
// "Resident Evil 4 Gold Edition").
function matches(list, title, nameOf, dateOf, year) {
  const n = norm(title);
  const ok = list.filter(x => !DEMO.test(raw(nameOf(x))) && !(dateOf && tooOld(dateOf(x), year)));
  const exact = ok.filter(x => norm(nameOf(x)) === n);
  if (exact.length) return exact;
  return ok.filter(x => { const r = raw(nameOf(x)); return r.startsWith(n + ' ') && /^([a-z0-9]+ )?(edition|edicion)\b/.test(r.slice(n.length + 1).replace(/\b(ps4|ps5|and|nintendo switch|xbox one|xbox series x s)\b/g, ' ').replace(/\s+/g, ' ').trim()); })
    .sort((a, b) => nameOf(a).length - nameOf(b).length).slice(0, 1);
}
// De todas las ofertas: la de pago más barata; gratis solo si ninguna cuesta dinero
function best(offers) {
  const paid = offers.filter(o => o.price > 0).sort((a, b) => a.price - b.price);
  if (paid.length) return paid[0];
  return offers.find(o => o.price === 0) || null;
}
const num = v => (v == null || v === '' ? null : parseFloat(String(v).replace(',', '.')));

async function nintendo(title, year) {
  const r = await j(`https://searching.nintendo-europe.com/${region.nin()}/select?q=${encodeURIComponent(title)}&fq=${encodeURIComponent('type:GAME AND system_type:nintendoswitch*')}&rows=15&wt=json`);
  const docs = matches(r.response.docs || [], title, x => x.title, x => (x.dates_released_dts || [])[0], year);
  if (!docs.length) return null;
  // El buscador a veces da 0 € (Switch 2): el precio de verdad, de la eShop, por cada versión (nsuid)
  const ids = [], urlOf = {};
  for (const d of docs) for (const id of d.nsuid_txt || []) { ids.push(id); urlOf[id] = d.url ? (d.url.startsWith('http') ? d.url : 'https://www.nintendo.com' + d.url) : null; }
  if (!ids.length) return null;
  const p = await j(`https://api.ec.nintendo.com/v1/price?country=${region.cc()}&lang=${region.lang()}&ids=${ids.slice(0, 50).join(',')}`);
  const offers = [];
  for (const x of p.prices || []) {
    if (x.sales_status !== 'onsale' || !x.regular_price) continue;
    const reg = num(x.regular_price.raw_value), dis = x.discount_price ? num(x.discount_price.raw_value) : null;
    if (reg == null) continue;
    const now = dis != null && dis < reg ? dis : reg;
    offers.push({ store: 'nintendo', title: docs[0].title, price: now, initial: reg, discount: reg > now ? Math.round((1 - now / reg) * 100) : 0,
      url: urlOf[String(x.title_id)] || (region.cc() === 'ES' ? `https://www.nintendo.com/es-es/Buscar/Buscar-299117.html?q=${encodeURIComponent(title)}` : `https://www.nintendo.com/${region.locLow()}/`) });
  }
  return best(offers);
}

async function xbox(title, year) {
  const s = await j(`https://www.microsoft.com/msstoreapiprod/api/autosuggest?market=${region.locLow()}&clientId=7F27B536-CF6B-4C65-8638-A0F8CBDFCA65&sources=xSearch-Products&filter=+ClientType:StoreWeb&counts=12&query=` + encodeURIComponent(title));
  const sug = ((s.ResultSets || [])[0] || {}).Suggests || [];
  const games = matches(sug.filter(x => x.Source === 'Game' || (x.Metas || []).some(m => m.Key === 'ProductType' && m.Value === 'Game')), title, x => x.Title);
  const ids = games.map(g => ((g.Metas || []).find(m => m.Key === 'BigCatalogId') || {}).Value).filter(Boolean);
  if (!ids.length) return null;
  const c = await j(`https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=${ids.join(',')}&market=${region.cc()}&languages=${region.locLow()}`);
  const offers = [];
  for (const p of c.Products || []) {
    const name = ((p.LocalizedProperties || [])[0] || {}).ProductTitle || title;
    if (DEMO.test(raw(name))) continue;
    if (tooOld(((p.MarketProperties || [])[0] || {}).OriginalReleaseDate, year)) continue;   // (el original de un remake)
    for (const sk of p.DisplaySkuAvailabilities || []) {
      if (sk.Sku && sk.Sku.Properties && sk.Sku.Properties.IsTrial) continue;
      for (const a of sk.Availabilities || []) {
        const pr = a.OrderManagementData && a.OrderManagementData.Price;
        // (las de Game Pass salen a 0 € con "Remediations": no son el precio de compra)
        if (!pr || pr.CurrencyCode !== region.currency() || !(a.Actions || []).includes('Purchase') || (a.Remediations || []).length) continue;
        offers.push({ store: 'xbox', title: name, price: pr.ListPrice, initial: pr.MSRP || pr.ListPrice, discount: pr.MSRP > pr.ListPrice ? Math.round((1 - pr.ListPrice / pr.MSRP) * 100) : 0,
          url: `https://www.xbox.com/${region.loc()}/games/store/x/${p.ProductId}` });
      }
    }
  }
  return best(offers);
}

// ---------- la web de PlayStation Store, en una ventana oculta ----------
// PlayStation Store pinta los precios con JavaScript: se abre su página en una ventana oculta y se leen las fichas.
// (12-12-2026, el usuario: «mejora lo rápido que cargan las cosas en la tienda y se ven los precios») antes, una ventana nueva -y la web entera otra
// vez- por cada juego: de 2,2 a 4,9 s. Ahora, una sola para todo (las búsquedas y la sección PlayStation), que se queda abierta un rato entre un
// juego y otro (PS_KEEP) y pasa de página como lo hace la propia web al pulsar un enlace (medio segundo); si no puede, la carga entera. Sin sus
// imágenes -solo se lee el texto- y sin que se frene por estar oculta. Una cosa cada vez: la del juego que miras pasa delante (prio) y la que
// estuviera a medias se deja para luego; de las que esperan, como mucho PS_Q (las de los juegos por los que has pasado de largo se sueltan: CUT;
// las de la sección -keep-, no)
const PS_KEEP = 45e3, PS_Q = 3, PS_TOPE = 10e3, CUT = new Error('dejado para luego');
const nap = ms => new Promise(r => setTimeout(r, ms));
let psW = null, psNow = null, psShut = null; const psL = [];
function psClose() { clearTimeout(psShut); const w = psW; psW = null; try { w && !w.isDestroyed() && w.destroy(); } catch {} }
// path: «search/Hades», «pages/browse/1»; read: lo que se ejecuta en la página y devuelve sus fichas; ok(fichas, ms que llevan igual): ¿ya está?
// → la petición (p: la promesa de sus fichas), que se puede pasar delante con psFirst
function psPage(ses, path, read, ok, prio, keep) {
  const job = { ses, path, read, ok, keep, prio: false, cut: false };
  job.p = new Promise((res, rej) => { job.res = res; job.rej = rej; });
  psL.push(job);
  if (prio) psFirst(job);
  while (psL.length > PS_Q) { const i = psL.findIndex(x => !x.prio && !x.keep); if (i < 0) break; psL.splice(i, 1)[0].rej(CUT); }
  psRun();
  return job;
}
function psFirst(job) {
  for (const x of psL) x.prio = false;
  if (psNow && psNow !== job) { psNow.prio = false; psNow.cut = true; }
  job.prio = true; job.cut = false;
}
async function psRun() {
  if (psNow) return;
  while (psL.length) {
    clearTimeout(psShut);
    const i = psL.findIndex(x => x.prio), job = psNow = psL.splice(i < 0 ? psL.length - 1 : i, 1)[0];   // (la que miras; si no, la última que se pidió)
    job.cut = false;
    try { job.res(await psRead(job)); } catch (e) { if (e === CUT && (job.keep || psL.length < PS_Q)) psL.unshift(job); else job.rej(e); }
    psNow = null;
  }
  try { if (psW) psW.webContents.setBackgroundThrottling(true); } catch {}   // (mientras no se usa, que no gaste)
  clearTimeout(psShut); psShut = setTimeout(psClose, PS_KEEP);
}
async function psRead(job) {
  const loc = region.locLow(), where = `/${loc}/${job.path}`, t0 = Date.now(), TILES = '[data-qa*="productTile"],[data-qa="search-no-results"]';
  let w = psW && !psW.isDestroyed() && !psW.psDead && psW.psSes === job.ses ? psW : null, went = false;
  if (w) {
    w.webContents.setBackgroundThrottling(false);
    // (viejo: lo que había en la página, para no leerlo como si fuera lo nuevo)
    if (w.psLoc === loc) try { went = await evalIn(w, `(() => { try { if (!window.next || !next.router) return false; for (const t of document.querySelectorAll('${TILES}')) t.dataset.viejo = 1; next.router.push(${JSON.stringify(where)}); return true; } catch { return false; } })()`) === true; } catch {}
  }
  if (!went) {
    if (!w) {
      psClose();
      w = psW = new BrowserWindow({ show: false, width: 1600, height: 4000, webPreferences: { session: job.ses, sandbox: true, contextIsolation: true, images: false, backgroundThrottling: false } });
      w.psSes = job.ses;
      w.webContents.setAudioMuted(true); w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      w.webContents.on('did-fail-load', (e, code, d, u, main) => { if (main && code !== -3) w.psDead = true; });
      w.webContents.on('render-process-gone', () => { w.psDead = true; });
    }
    w.psLoc = loc;
    w.loadURL('https://store.playstation.com' + where).catch(() => {});
  }
  // (cada 80 ms: el precio sale en cuanto la tienda lo pinta. none: su «no hay resultados», que antes era una espera de 10 s)
  let items = [], last = '', since = Date.now(), stuck = 0;
  while (Date.now() - t0 < PS_TOPE) {
    await nap(80);
    if (job.cut) throw CUT;
    // (10-12-2026; sin conexión) la página no carga: es un fallo -se vuelve a mirar a los 2 minutos-, sin esperar 10 s a unas fichas que no llegan
    if (w.isDestroyed() || w.psDead) { if (w === psW) psClose(); throw new Error('PlayStation Store no carga'); }
    let v; try { v = await evalIn(w, `({ at: location.pathname, old: document.querySelectorAll('[data-viejo]').length, none: !!document.querySelector('[data-qa="search-no-results"]'), list: ${job.read} })`); } catch { continue; }
    // (la página no contesta: es un fallo -se vuelve a mirar a los 2 minutos-, no «no está en PlayStation»)
    if (v === STUCK) { if (++stuck >= 2) { if (w === psW) psClose(); throw new Error('PlayStation Store no contesta'); } continue; }
    stuck = 0;
    if (!v || !Array.isArray(v.list)) continue;
    let at = ''; try { at = decodeURIComponent(v.at); } catch {}
    if (at.toLowerCase() !== decodeURIComponent(where).toLowerCase() || (v.old && Date.now() - t0 < 1500)) continue;   // (aún la de antes)
    if (v.none) return [];
    items = v.list;
    const sig = JSON.stringify(items); if (sig !== last) { last = sig; since = Date.now(); }
    if (items.length && job.ok(items, Date.now() - since)) return items;
  }
  // (ni fichas ni «no hay resultados» en 10 s: no ha cargado bien)
  if (!items.length) { if (w === psW) psClose(); throw new Error('PlayStation Store no contesta'); }
  return items;
}

const PS_FIND = `[...document.querySelectorAll('[data-qa*="search#productTile"]')].slice(0, 16).map(t => {
  const q = s => t.querySelector('[data-qa$="' + s + '"]');
  const a = t.querySelector('a[href]');
  return { name: (q('product-name') || {}).textContent || '', price: (q('price#display-price') || {}).textContent || '',
    base: (q('price#price-strikethrough') || {}).textContent || '', href: a ? a.href : '', kind: (q('product-type') || {}).textContent || '' };
}).filter(x => x.name)`;
const psJobs = new Map();   // (clave del juego → su búsqueda en marcha, para pasarla delante si abres su ficha)
async function playstation(title, ses, prio, key) {
  // (si ya hay fichas y no cambian en medio segundo, no hay más que esperar: el juego no está en PlayStation)
  const job = psPage(ses, 'search/' + encodeURIComponent(title), PS_FIND, (L, ms) => matches(L, title, x => x.name).some(x => x.price) || ms > 500, prio);
  psJobs.set(key, job);
  let items; try { items = await job.p; } finally { psJobs.delete(key); }
  const eur = s => require('./money').parse(s);
  const offers = [];
  for (const it of matches(items.filter(x => !DEMO.test(raw(x.kind)) && !DEMO.test(raw(x.price))), title, x => x.name)) {
    const price = /^\s*(gratis|free|gratuito|gratuit|kostenlos|grátis)\s*$/i.test(it.price) ? 0 : eur(it.price);
    if (price == null) continue;   // ("Incluido", "No disponible"... no es un precio)
    const initial = eur(it.base) || price;
    offers.push({ store: 'ps', title: it.name, price, initial, discount: initial > price ? Math.round((1 - price / initial) * 100) : 0, url: it.href || `https://store.playstation.com/${region.locLow()}/search/${encodeURIComponent(title)}` });
  }
  return best(offers);
}

// (12-12-2026, el usuario: «mejora lo rápido que cargan las cosas en la tienda y se ven los precios») lo que contesta cada tienda de consola se
// guarda (preciosconsola.json; antes, solo en memoria): al volver a un juego, también otro día o sin internet, sale al momento (known) y, si tiene
// más de media hora, se vuelve a mirar por detrás. 14 días y hasta MAX respuestas (también «no está en esa tienda»: v null)
const FRESH = 30 * 60e3, KEEP = 14 * 86400e3, MAX = 1500;
const file = () => { try { return require('path').join(require('electron').app.getPath('userData'), 'preciosconsola.json'); } catch { return null; } };
let disk = null, saveT = null;
function load() {
  if (disk) return disk;
  disk = {};
  try { const j = JSON.parse(require('fs').readFileSync(file(), 'utf8')); if (j && typeof j === 'object' && !Array.isArray(j)) disk = j; } catch {}
  for (const [k, e] of Object.entries(disk)) if (!e || !(Date.now() - e.at < KEEP)) delete disk[k];
  return disk;
}
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    const d = load(), ks = Object.keys(d);
    if (ks.length > MAX) ks.sort((a, b) => d[a].at - d[b].at).slice(0, ks.length - MAX).forEach(k => delete d[k]);
    require('./storeapi').guarda(file(), d);
  }, 3000);
}
// (el año solo cuenta en Xbox y Nintendo: PlayStation se busca igual con él que sin él)
const keyOf = (s, title, year) => region.cc() + '|' + s + '|' + norm(title) + '|' + (s === 'ps' ? '' : +year || '');
// Lo guardado de ese juego en esas tiendas, sin pedir nada: { ps: { v, at }, … } (v null: no está en esa tienda; sin su clave, no se sabe)
function known(title, stores, year) {
  const out = {};
  if (norm(title)) for (const s of stores) { const e = load()[keyOf(s, title, year)]; if (e) out[s] = { v: e.v, at: e.at }; }
  return out;
}
// El precio en una tienda: { v, at } o, si no ha contestado, { fail: true } y lo último que se supo. Cada tienda por su lado: la que contesta
// enseguida no espera a las otras (antes salían juntas, con la más lenta). Lo mismo pedido dos veces a la vez, una sola vez. prio: la ficha que
// miras (la precarga de la de al lado, no). { cut }: se ha dejado para luego (has pasado de largo): no se sabe nada, ni que falle
const asking = new Map();
function price(s, title, ses, year, prio) {
  year = +year || null;
  const k = keyOf(s, title, year), c = load()[k], fn = { ps: () => playstation(title, ses, prio, k), xbox: () => xbox(title, year), nintendo: () => nintendo(title, year) }[s];
  if (!fn || !norm(title)) return Promise.resolve({ v: null, at: 0 });
  if (c && Date.now() - c.at < FRESH) return Promise.resolve({ v: c.v, at: c.at });
  if (!asking.has(k)) asking.set(k, fn().then(v => { const e = load()[k] = { at: Date.now(), v: v || null }; save(); return { v: e.v, at: e.at }; },
    e => e === CUT ? { cut: true } : { v: (c && c.v) || null, at: c ? c.at : 0, fail: true }).finally(() => asking.delete(k)));
  else if (prio && psJobs.has(k)) psFirst(psJobs.get(k));
  return asking.get(k);
}
// (varias tiendas a la vez, solo las que lo tienen)
const prices = async (title, stores, ses, year) => (await Promise.all(stores.map(s => price(s, title, ses, year)))).map(r => r.v).filter(Boolean);

module.exports = { price, prices, known, psPage, close: psClose, STORES: { ps: 'PlayStation Store', xbox: 'Xbox / Microsoft Store', nintendo: 'Nintendo eShop' } };
