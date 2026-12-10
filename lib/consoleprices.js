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

// PlayStation Store pinta los precios con JavaScript: se abre su búsqueda en una ventana oculta y se leen las fichas.
async function playstation(title, ses) {
  const w = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { session: ses, sandbox: true, contextIsolation: true } });
  // (10-12-2026; sin conexión) la página no carga: es un fallo -se vuelve a mirar a los 2 minutos-, sin esperar 10 s a unas fichas que no llegan
  let dead = false; w.webContents.on('did-fail-load', (e, code, d, u, main) => { if (main && code !== -3) dead = true; });
  try {
    w.loadURL(`https://store.playstation.com/${region.locLow()}/search/${encodeURIComponent(title)}`).catch(() => {});
    let items = [];
    // (cada 250 ms: el precio sale en cuanto la tienda lo pinta; si ya hay fichas y no cambian en 1 s, no hay más que esperar -antes, un juego
    // que no está en PlayStation tenía la ficha 12 s en «Buscando precios»-)
    let hung = false;
    for (let i = 0, last = '', same = 0, stuck = 0; i < 40 && same < 4; i++) {
      if (dead && !items.length) throw new Error('PlayStation Store no carga');
      await new Promise(r => setTimeout(r, 250));
      try {
        const v = await evalIn(w, `[...document.querySelectorAll('[data-qa*="search#productTile"]')].slice(0, 16).map(t => {
          const q = s => t.querySelector('[data-qa$="' + s + '"]');
          const a = t.querySelector('a[href]');
          return { name: (q('product-name') || {}).textContent || '', price: (q('price#display-price') || {}).textContent || '',
            base: (q('price#price-strikethrough') || {}).textContent || '', href: a ? a.href : '', kind: (q('product-type') || {}).textContent || '' };
        }).filter(x => x.name)`);
        if (v === STUCK) { if (++stuck >= 2) { hung = true; break; } } else { stuck = 0; items = v; }
      } catch {}
      if (items.length && items.some(x => x.price) && matches(items, title, x => x.name).some(x => x.price)) break;
      const sig = JSON.stringify(items); if (items.length && sig === last) same++; else same = 0; last = sig;
    }
    // (la página no contesta: es un fallo -se vuelve a mirar a los 2 minutos-, no «no está en PlayStation»)
    if (hung && !items.length) throw new Error('PlayStation Store no contesta');
    const eur = s => require('./money').parse(s);
    const offers = [];
    for (const it of matches(items.filter(x => !DEMO.test(raw(x.kind)) && !DEMO.test(raw(x.price))), title, x => x.name)) {
      const price = /^\s*(gratis|free|gratuito|gratuit|kostenlos|grátis)\s*$/i.test(it.price) ? 0 : eur(it.price);
      if (price == null) continue;   // ("Incluido", "No disponible"... no es un precio)
      const initial = eur(it.base) || price;
      offers.push({ store: 'ps', title: it.name, price, initial, discount: initial > price ? Math.round((1 - price / initial) * 100) : 0, url: it.href || `https://store.playstation.com/${region.locLow()}/search/${encodeURIComponent(title)}` });
    }
    return best(offers);
  } finally { try { w.destroy(); } catch {} }
}

const cache = new Map();
async function prices(title, stores, ses, year) {
  year = +year || null;
  const fns = { ps: () => playstation(title, ses), xbox: () => xbox(title, year), nintendo: () => nintendo(title, year) };
  const out = await Promise.all(stores.filter(s => fns[s]).map(async s => {
    const k = region.cc() + '|' + s + '|' + norm(title) + '|' + (year || '');
    const c = cache.get(k);
    if (c && Date.now() - c.t < 30 * 60e3) return c.v;
    let v = null, ok = true;
    try { v = await fns[s](); } catch { ok = false; }
    // (si la tienda falló -no contestó-, se vuelve a mirar a los 2 minutos; «no está en esa tienda», a la media hora)
    cache.set(k, { t: ok ? Date.now() : Date.now() - 28 * 60e3, v });
    return v;
  }));
  return out.filter(Boolean);
}

module.exports = { prices, STORES: { ps: 'PlayStation Store', xbox: 'Xbox / Microsoft Store', nintendo: 'Nintendo eShop' } };
