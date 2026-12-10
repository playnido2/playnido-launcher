// Tienda de consolas: juegos destacados de Nintendo eShop, PlayStation Store y Microsoft Store (Xbox), en euros (España).
// Cada juego: { id, title, tile (vertical), wideArt, hero (fondo), desc, genres, price: {final, initial, discount}, url, platform }
const { BrowserWindow } = require('electron');
// (el usuario: «hay veces que la tienda se buguea y en algunos juegos no pone precios de nada») una página colgada (un aviso que espera
// respuesta, un bucle) no contestaba nunca a executeJavaScript y la sección o los precios se quedaban cargando hasta cerrar Playnido: cada
// lectura, como mucho 4 s; dos seguidas sin contestar, se deja esa página
const STUCK = Symbol('sin respuesta');
const evalIn = (w, code) => Promise.race([w.webContents.executeJavaScript(code), new Promise(r => setTimeout(() => r(STUCK), 4000))]);

const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36', 'Accept-Language': 'es-ES,es;q=0.9' };
const T = () => AbortSignal.timeout(20000);
// (la región: Ajustes › Región) las tiendas de ese país
const region = require('./region');
const getJ = async u => { const r = await fetch(u, { headers: UA, signal: T() }); if (!r.ok) throw new Error(`La tienda respondió ${r.status}`); return r.json(); };
const getT = async u => { const r = await fetch(u, { headers: UA, signal: T() }); if (!r.ok) throw new Error(`La tienda respondió ${r.status}`); return r.text(); };
const price = (fin, ini) => (fin == null ? null : { final: fin, initial: ini || fin, discount: ini > fin ? Math.round((1 - fin / ini) * 100) : 0 });
// (10-12-2026, el usuario: «haz que haya los precios de todo») un juego sin precio lleva por qué (pst): 'soon' = aún no ha salido
// («Próximamente»), 'none' = la tienda no da precio («Sin precio aún»), 'off' = no ha contestado («Ver precio»)
const SOON = /anunciad|announced|pr[oó]ximamente|coming soon|bient[oô]t|demn[aä]chst|in arrivo|em breve|pre-?order|reserva|disponible el|available/i;

// ---- Nintendo: lo más destacado de Switch y Switch 2 (ya a la venta), con el precio de la eShop
async function nintendo(page = 0) {
  const fq = 'type:GAME AND system_type:nintendoswitch* AND nsuid_txt:* AND dates_released_dts:[* TO NOW]';
  const r = await getJ(`https://searching.nintendo-europe.com/${region.nin()}/select?q=*&wt=json&rows=40&start=${page * 40}&sort=${encodeURIComponent('popularity asc')}&fq=${encodeURIComponent(fq)}`);
  const docs = (r.response.docs || []).filter(d => d.image_url_sq_s || d.image_url_h2x1_s);
  const ids = docs.map(d => (d.nsuid_txt || [])[0]).filter(Boolean);
  const pr = {};
  try {
    const p = await getJ(`https://api.ec.nintendo.com/v1/price?country=${region.cc()}&lang=${region.lang()}&ids=${ids.join(',')}`);
    for (const x of p.prices || []) if (x.regular_price) {
      const reg = parseFloat(x.regular_price.raw_value), dis = x.discount_price ? parseFloat(x.discount_price.raw_value) : null;
      pr[String(x.title_id)] = price(dis != null && dis < reg ? dis : reg, reg);
    }
  } catch {}
  return docs.map(d => {
    const id = (d.nsuid_txt || [])[0];
    const sys = (d.system_names_txt || []).join(' / ') || 'Nintendo Switch';
    return { id: 'n:' + id, store: 'nintendo', platform: sys, year: d.dates_released_dts && d.dates_released_dts[0] ? new Date(d.dates_released_dts[0]).getFullYear() : null, title: d.title, tile: d.image_url_sq_s || null, wideArt: d.image_url_h2x1_s || d.image_url_h16x9_s || null,
      hero: d.image_url_h2x1_s || d.image_url_h16x9_s || d.image_url_sq_s, desc: d.excerpt || '', genres: d.pretty_game_categories_txt || [],
      price: pr[id] || (d.price_regular_f > 0 ? price(d.price_lowest_f > 0 ? d.price_lowest_f : d.price_regular_f, d.price_regular_f) : null),
      url: d.url ? (d.url.startsWith('http') ? d.url : 'https://www.nintendo.com' + d.url) : null };
  }).map(x => (x.price ? x : { ...x, pst: 'none' }));   // (sin precio en la eShop: «Sin precio aún», no un hueco)
}

// ---- Xbox: la página de juegos de xbox.com lleva su catálogo dentro (portada, fondo, precio y descripción)
// (scroll infinito) las páginas siguientes se piden a la API de xbox.com con el «encodedCT» que trae la anterior
const xbCT = [];
async function xbox(page = 0) {
  let sum = {}, order = [];
  if (!page) {
    const t = await getT(`https://www.xbox.com/${region.loc()}/games/browse`);
    const m = t.match(/window\.__PRELOADED_STATE__\s*=\s*(\{[\s\S]*?\})\s*;\s*\n/);
    if (!m) throw new Error('No se ha podido leer la tienda de Xbox');
    const st = JSON.parse(m[1]);
    sum = (st.core2 && st.core2.products && st.core2.products.productSummaries) || {};
    const chan = Object.values((st.core2 && st.core2.channels && st.core2.channels.channelData) || {})[0];
    order = chan && chan.data && chan.data.products ? chan.data.products.map(p => p.productId) : Object.keys(sum);
    xbCT[1] = (chan && chan.data && chan.data.encodedCT) || (t.match(/"encodedCT":"([^"]+)"/) || [])[1] || null;
  } else {
    if (!xbCT[page]) { if (page > 1 && !xbCT[page - 1]) return []; await xbox(page - 1); }
    const ct = xbCT[page]; if (!ct) return [];
    const r = await fetch(`https://emerald.xboxservices.com/xboxcomfd/browse?locale=${region.loc()}`, { method: 'POST', signal: T(),
      headers: { ...UA, 'Content-Type': 'application/json', 'x-ms-api-version': '1.1', 'MS-CV': Math.random().toString(36).slice(2, 18).padEnd(16, '0') + '.1' },
      body: JSON.stringify({ Filters: 'e30=', ReturnFilters: false, ChannelKeyToBeUsedInResponse: 'BROWSE_CHANNELID=_FILTERS=e30=', EncodedCT: ct, ChannelId: '' }) });
    if (!r.ok) throw new Error(`La tienda respondió ${r.status}`);
    const d = await r.json();
    for (const p of d.productSummaries || []) sum[p.productId] = p;
    const ch = Object.values(d.channels || {})[0] || {};
    order = (ch.products || []).map(p => p.productId); if (!order.length) order = Object.keys(sum);
    xbCT[page + 1] = ch.encodedCT || null;
  }
  const img = i => (i && i.url ? (i.url.startsWith('//') ? 'https:' + i.url : i.url) : null);
  return order.map(id => sum[id]).filter(Boolean).map(p => {
    const sp = ((p.specificPrices || {}).purchaseable || []).filter(x => x.currency === region.currency()).sort((a, b) => a.listPrice - b.listPrice)[0];
    const im = p.images || {};
    return { id: 'x:' + p.productId, store: 'xbox', platform: (p.availableOn || []).some(x => /XboxSeries/.test(x)) ? 'Xbox Series X|S' : 'Xbox',
      title: p.title, tile: img(im.poster) || img(im.boxArt), wideArt: img(im.superHeroArt), hero: img(im.superHeroArt) || img(im.poster),
      desc: p.shortDescription || p.description || '', genres: p.categories || [], price: sp ? price(sp.listPrice, sp.msrp) : null,
      url: `https://www.xbox.com/${region.loc()}/games/store/x/${p.productId}` };
  });
}
// (10-12-2026, el usuario: «haz que haya los precios de todo») los de la lista de xbox.com que no traen precio (los de Game Pass, los que se
// venden en otra edición…): su precio de compra, de la API del catálogo de Microsoft (displaycatalog, la de la ficha: lib/consoleprices.js),
// 20 de una vez. Sin precio de compra: «Próximamente» si aún no ha salido; si no, «Sin precio aún»
async function xboxFill(list) {
  const miss = list.filter(x => x.store === 'xbox' && !x.price && /^x:[A-Z0-9]{8,16}$/i.test(x.id));
  for (let i = 0; i < miss.length; i += 20) {
    const part = miss.slice(i, i + 20);
    try {
      const c = await getJ(`https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=${part.map(x => x.id.slice(2)).join(',')}&market=${region.cc()}&languages=${region.locLow()}`);
      for (const p of c.Products || []) {
        const it = part.find(x => x.id === 'x:' + p.ProductId); if (!it) continue;
        let best = null;
        for (const sk of p.DisplaySkuAvailabilities || []) {
          if (sk.Sku && sk.Sku.Properties && sk.Sku.Properties.IsTrial) continue;
          for (const a of sk.Availabilities || []) {
            const pr = a.OrderManagementData && a.OrderManagementData.Price;
            // (las de Game Pass salen a 0 € con «Remediations»: no son el precio de compra)
            if (!pr || pr.CurrencyCode !== region.currency() || !(a.Actions || []).includes('Purchase') || (a.Remediations || []).length || !(pr.ListPrice >= 0)) continue;
            if (!best || pr.ListPrice < best.ListPrice) best = pr;
          }
        }
        if (best) { it.price = price(best.ListPrice, best.MSRP > best.ListPrice ? best.MSRP : best.ListPrice); delete it.pst; }
        else it.pst = Date.parse(((p.MarketProperties || [])[0] || {}).OriginalReleaseDate) > Date.now() ? 'soon' : 'none';
      }
      for (const x of part) if (!x.price && !x.pst) x.pst = 'none';
    } catch { for (const x of part) if (!x.price) x.pst = 'off'; }   // (no ha contestado: «Ver precio»)
  }
  return list;
}

// ---- PlayStation: su tienda pinta los juegos con JavaScript: se abre "Lo más vendido" en una ventana oculta y se leen las fichas
async function playstation(ses, page = 0) {
  const PS_PAGES = [`https://store.playstation.com/${region.locLow()}/pages/browse/${page + 1}`];
  const w = new BrowserWindow({ show: false, width: 1600, height: 4000, webPreferences: { session: ses, sandbox: true, contextIsolation: true } });
  // (10-12-2026; sin conexión) la página no carga: se deja enseguida -sale la lista guardada-, no tras 20 s de esperar fichas
  let dead = false; w.webContents.on('did-fail-load', (e, code, d, u, main) => { if (main && code !== -3) dead = true; });
  try {
    let items = [];
    for (const page of PS_PAGES) {
      w.loadURL(page).catch(() => {});
      for (let i = 0, last = -1, same = 0, stuck = 0; i < 40 && same < 3 && !(dead && !items.length); i++) {
        await new Promise(r => setTimeout(r, 500));
        try {
          const v = await evalIn(w, `(() => {
            window.scrollBy(0, 1200);
            return [...document.querySelectorAll('[data-qa*="productTile"]')].map(t => {
              const q = s => t.querySelector('[data-qa$="' + s + '"]');
              const a = t.closest('a[href]') || t.querySelector('a[href]');
              const im = t.querySelector('img[src*="image.api.playstation.com"], img');
              return { name: (q('product-name') || {}).textContent || '', price: (q('price#display-price') || {}).textContent || '',
                base: (q('price#price-strikethrough') || {}).textContent || '', href: a ? a.href : '', img: im ? (im.currentSrc || im.src || '') : '' };
            }).filter(x => x.name && x.href);
          })()`);
          if (v === STUCK) { if (++stuck >= 2) break; } else { stuck = 0; items = v; }
        } catch {}
        if (items.length && items.length === last) same++; else same = 0; last = items.length;
      }
      if (items.length) break;
    }
    const eur = s => require('./money').parse(s);
    const seen = new Set();
    return items.filter(x => !seen.has(x.href) && seen.add(x.href)).map(x => {
      const fin = /^\s*(gratis|free|gratuit|kostenlos|gratuito|grátis)\s*$/i.test(x.price) ? 0 : eur(x.price);
      const big = x.img ? x.img.replace(/\?.*$/, '') + '?w=600&thumb=false' : null;
      // (sin precio -«Anunciado», «Incluido», «No disponible»…-: por qué, para que la Tienda no lo deje en blanco)
      return { id: 'p:' + (x.href.match(/\/(product|concept)\/([^/?#]+)/) || [])[2], store: 'ps', platform: 'PlayStation', title: x.name.trim(),
        tile: big, wideArt: null, hero: x.img ? x.img.replace(/\?.*$/, '') + '?w=1920&thumb=false' : null, desc: '', genres: [],
        price: fin == null ? null : price(fin, eur(x.base) || fin), url: x.href, ...(fin == null ? { pst: SOON.test(x.price) ? 'soon' : 'none' } : {}) };
    }).filter(x => x.id !== 'p:undefined');
  } finally { try { w.destroy(); } catch {} }
}

// ---- Epic Games Store: los juegos gratis de la semana (y los próximos) y los que tienen promoción
// (scroll infinito) después de los gratis, las colecciones de la tienda de Epic, una por página: se abre cada una en una ventana oculta y se
// leen sus fichas (la portada viene en data-image)
const EPIC_COLS = ['top-sellers', 'most-played', 'top-wishlisted', 'top-player-reviewed', 'new-releases', 'most-popular', 'top-upcoming-wishlisted'];
async function epicCol(ses, slug) {
  const w = new BrowserWindow({ show: false, width: 1600, height: 1200, webPreferences: { session: ses, sandbox: true, contextIsolation: true } });
  let dead = false; w.webContents.on('did-fail-load', (e, code, d, u, main) => { if (main && code !== -3) dead = true; });   // (sin conexión: ver playstation)
  try {
    w.loadURL(`https://store.epicgames.com/${region.epic()}/collection/${slug}`).catch(() => {});
    let r = [];
    for (let i = 0, last = -1, same = 0, stuck = 0; i < 45 && same < 4 && !(dead && !r.length); i++) {
      await new Promise(z => setTimeout(z, 600));
      try {
        const v = await evalIn(w, `(window.scrollBy(0, 900), [...document.querySelectorAll('[data-component="DiscoverOfferCard"] a[href*="/p/"]')].map(a => {
          const im = a.querySelector('img[data-image]');
          return { h: a.getAttribute('href'), t: im ? im.alt : '', img: im ? im.getAttribute('data-image') : '', txt: a.innerText.split(String.fromCharCode(10)) };
        }))`);
        if (v === STUCK) { if (++stuck >= 2) break; } else { stuck = 0; r = v; }
      } catch {}
      if (r.length && r.length === last) same++; else same = 0; last = r.length;
    }
    // (con la región: «29,99 €», «€29.99» o «€ 29,99», según el país)
    const num = s => (require('./money').isPrice(s) ? require('./money').parse(s) : null);
    return r.filter(x => x.t && x.h).map(x => {
      const ps = x.txt.map(num).filter(v => v != null);
      const free = x.txt.some(l => /^(gratis|free|gratuit|kostenlos|gratuito|grátis)$/i.test(l.trim()));
      const fin = free ? 0 : ps.length ? ps[ps.length - 1] : null, ini = ps.length > 1 ? ps[ps.length - 2] : fin;
      const img = x.img ? x.img.replace(/w=\d+&h=\d+/, 'w=600&h=800') : null;
      return { id: 'e:' + x.h.replace(/^.*\/p\//, ''), store: '25', platform: 'Epic Games', title: x.t, tile: img, wideArt: null, hero: img, desc: '', genres: [],
        price: fin == null ? null : price(fin, ini), url: `https://store.epicgames.com/${region.epic()}${x.h.startsWith('/') ? '' : '/'}${x.h.replace(/^\/(?:[a-z]{2}(?:-[A-Z]{2})?)(?=\/)/, '')}`,
        ...(fin == null ? { pst: x.txt.some(l => SOON.test(l)) ? 'soon' : 'none' } : {}) };
    });
  } finally { try { w.destroy(); } catch {} }
}
async function epicPage(ses, page) {
  if (!page) return epic();
  const slug = EPIC_COLS[page - 1];
  return slug ? epicCol(ses, slug) : [];
}
async function epic() {
  const r = await getJ(`https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions?locale=${region.epic()}&country=${region.cc()}&allowCountries=${region.cc()}`);
  const els = (((r.data || {}).Catalog || {}).searchStore || {}).elements || [];
  const now = Date.now();
  const promo = (x, kind) => (((x.promotions || {})[kind] || [])[0] || {}).promotionalOffers || [];
  const live = o => o.some(p => Date.parse(p.startDate) <= now && now < Date.parse(p.endDate));
  return els.filter(x => ['BASE_GAME', 'BUNDLE'].includes(x.offerType) && !/mystery game/i.test(x.title)).map(x => {
    const im = t => (x.keyImages || []).find(k => k.type === t);
    const slug = ((x.catalogNs || {}).mappings || [])[0]?.pageSlug || ((x.offerMappings || [])[0] || {}).pageSlug || (x.productSlug || '').replace(/\/home$/, '');
    const tp = (x.price || {}).totalPrice || {};
    const fin = tp.discountPrice != null ? tp.discountPrice / 100 : null, ini = tp.originalPrice != null ? tp.originalPrice / 100 : fin;
    const freeNow = live(promo(x, 'promotionalOffers')) && fin === 0;
    const soon = promo(x, 'upcomingPromotionalOffers')[0];
    return { id: 'e:' + x.id, store: '25', platform: freeNow ? 'Epic Games · Gratis esta semana' : soon && soon.discountSetting && soon.discountSetting.discountPercentage === 0 ? 'Epic Games · Gratis pronto' : 'Epic Games',
      title: x.title, tile: (im('OfferImageTall') || im('Thumbnail') || {}).url || null, wideArt: (im('OfferImageWide') || im('DieselStoreFrontWide') || {}).url || null,
      hero: (im('OfferImageWide') || im('DieselStoreFrontWide') || im('OfferImageTall') || {}).url || null, desc: x.description || '', genres: [],
      price: fin == null ? null : price(fin, ini), url: slug ? `https://store.epicgames.com/${region.epic()}/p/${slug}` : `https://store.epicgames.com/${region.epic()}/browse?q=${encodeURIComponent(x.title)}`, freeNow,
      ...(fin == null ? { pst: Date.parse(x.effectiveDate) > now ? 'soon' : 'none' } : {}) };
  }).sort((a, b) => b.freeNow - a.freeNow);
}

// ---- GOG: lo más vendido, con su precio en euros
async function gog(page = 0) {
  const r = await getJ(`https://catalog.gog.com/v1/catalog?limit=40&page=${page + 1}&order=desc%3Abestselling&productType=in%3Agame%2Cpack&countryCode=${region.cc()}&locale=${region.loc()}&currencyCode=${region.currency()}`);
  const money = m => (m && m.amount != null ? parseFloat(m.amount) : null);
  return (r.products || []).map(p => {
    const pr = p.price || {}, fin = money(pr.finalMoney), ini = money(pr.baseMoney);
    return { id: 'g:' + p.id, store: '7', platform: 'GOG', title: p.title, tile: p.coverVertical || null, wideArt: p.coverHorizontal || null,
      hero: p.galaxyBackgroundImage || p.coverHorizontal || p.coverVertical || null, desc: '', genres: (p.genres || []).map(g => g.name).slice(0, 3),
      year: p.releaseDate ? +String(p.releaseDate).slice(0, 4) || null : null,
      price: fin == null ? null : price(fin, ini), url: p.storeLink ? p.storeLink.replace('/en/', `/${region.gog()}/`) : `https://www.gog.com/${region.gog()}/games?query=${encodeURIComponent(p.title)}`,
      ...(fin == null ? { pst: /coming|soon|upcoming|pre-?order/i.test(String(p.productState || '')) || Date.parse(String(p.releaseDate || '').replace(/\./g, '-')) > Date.now() ? 'soon' : 'none' } : {}) };
  });
}

const cache = {};
// page: la página de la lista (scroll infinito); una página vacía = se acabó
async function section(k, ses, page = 0) {
  page = Math.max(0, Math.min(60, +page || 0));
  const f0 = { nintendo, xbox, playstation: p => playstation(ses, p), epic: p => epicPage(ses, p), gog }[k];
  if (!f0) throw new Error('Sección desconocida');
  const fn = () => f0(page);
  const ck = region.cc() + ':' + k + ':' + page;
  const c = cache[ck];
  if (c && Date.now() - c.t < 30 * 60e3) return c.v;
  // Ediciones del mismo juego (GTA VI y GTA VI Ultimate Edition...): una sola ficha, la más barata con precio.
  // Solo en la misma consola: Resident Evil 4 de Switch (el original) y Resident Evil 4 Gold Edition de Switch 2 (el remake)
  // son juegos distintos y no se juntan.
  const key = g => String(g.platform || '') + '|' + String(g.title || '').toLowerCase().replace(/[™®©]/g, '').replace(/\([^)]*\)/g, ' ')
    .replace(/\b(standard|deluxe|ultimate|premium|gold|complete|definitive|digital|cross-gen|edition|edici[oó]n|bundle|pack|ps4|ps5|ps4 & ps5|nintendo switch( 2)?|xbox (one|series x\|s))\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ').trim();
  const by = new Map();
  let v;
  try {
    for (const g of await fn()) {
      const k2 = key(g), c2 = by.get(k2);
      if (!c2 || (!c2.price && g.price) || (g.price && c2.price && g.price.final < c2.price.final)) by.set(k2, c2 ? Object.assign(g, { title: c2.title.length < g.title.length ? c2.title : g.title }) : g);
    }
    v = [...by.values()];
    if (!v.length && !page) throw new Error('La tienda no ha devuelto juegos');
  } catch (e) {
    // (10-12-2026; sin conexión) la última lista guardada de esa tienda, con sus precios y su fecha (lib/storeapi.js: offGet)
    const o = page ? null : require('./storeapi').offGet('c:' + k);
    if (o) return o;
    throw e;
  }
  if (k === 'xbox') await Promise.race([xboxFill(v), new Promise(r => setTimeout(r, 4000))]);   // (como mucho 4 s más)
  cache[ck] = { t: Date.now(), v };
  if (!page) require('./storeapi').offPut('c:' + k, v);
  return v;
}
module.exports = { section, KEYS: ['nintendo', 'playstation', 'xbox', 'epic', 'gog'] };
