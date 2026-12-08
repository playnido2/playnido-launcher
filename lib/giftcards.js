// Tienda › Saldo: tarjetas de saldo de PlayStation, Nintendo eShop y Xbox (un código que se canjea en la consola y suma ese dinero
// a tu cuenta), de Instant Gaming, más baratas que su valor (Eneba no: mercado de particulares y con comisión al pagar).
// (el usuario: "lo que también puedes meter en la app es códigos de Play, Switch y Xbox para comprar, haz una sección en la tienda")
// Solo las de tu región (Ajustes › Región) y en euros: una tarjeta de PlayStation de otro país no se puede canjear en tu cuenta.
// Para cada consola y cada valor (10 €, 20 €, 50 €…): las ofertas de las dos webs, de más barata a más cara.
const region = require('./region');
const money = require('./money');
const { parse: parseIg, parseEneba } = require('./keyprices');

const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36', 'Accept-Language': 'es-ES,es;q=0.9' };
const IG_SEARCH = { es: 'busquedas', en: 'search', fr: 'rechercher', de: 'suche', it: 'ricerca', pt: 'pesquisar', nl: 'zoek' };
// q: lo que se busca en cada web; is: ¿es una tarjeta de esa consola?
const PLATS = {
  ps: { n: 'PlayStation', ig: 'PlayStation Store', eneba: 'PlayStation Network gift card', is: /playstation|\bpsn\b/i },
  nintendo: { n: 'Nintendo eShop', ig: 'Nintendo eShop', eneba: 'Nintendo eShop gift card', is: /nintendo|eshop/i },
  xbox: { n: 'Xbox', ig: 'Xbox Live', eneba: 'Xbox gift card', is: /xbox/i },
};
// Lo que no es una tarjeta de saldo: suscripciones (PS Plus, Game Pass, Nintendo Switch Online), monedas de un juego…
const NOT_CARD = /plus|game ?pass|ultimate|online|membres|membership|suscrip|subscri|abonnement|mitglied|abbonamento|assinatura|points|coins|v-?bucks|\bfc\b|robux|minecoins/i;
// El valor de la tarjeta, en la moneda de tu región: «… 20€», «… 20 EUR …», «… $50 USD», «£25»… (las de otra moneda, fuera)
const SYM = { EUR: '€', USD: '\\$', GBP: '£', JPY: '¥|￥', BRL: 'R\\$', PLN: 'zł', CHF: 'CHF', TRY: '₺|TL' };
const valueOf = t => { const c = region.currency(), s = SYM[c] ? SYM[c] + '|' + c : c;
  const m = String(t).match(new RegExp('(?:(?:' + s + ')\\s*(\\d{1,4})|(\\d{1,4})\\s*(?:' + s + '))(?!\\d)', 'i')); return m ? +(m[1] || m[2]) : null; };

const sleep = ms => new Promise(r => setTimeout(r, ms));
const get = async u => { const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(12000) }); if (!r.ok) throw new Error(String(r.status)); return r.text(); };

async function fromIg(k) {
  const p = PLATS[k];
  const base = `https://www.instant-gaming.com/${region.igLang()}/`;
  const html = await get(`${base}${IG_SEARCH[region.igLang()] || 'search'}/?query=${encodeURIComponent(p.ig)}`);
  return parseIg(html).filter(x => x.stock && x.eur > 0 && p.is.test(x.full || x.name) && !NOT_CARD.test(x.full || x.name) && region.igOk(x.white, x.black))
    .map(x => ({ store: 'ig', value: valueOf(x.full || x.name), eur: money.conv(+x.eur, 'EUR'), title: x.full || x.name, url: `${base}${x.id}-${x.seo}/` }));
}
async function fromEneba(k) {
  const p = PLATS[k];
  const html = await get(`https://www.eneba.com/${region.lang() === 'en' ? '' : region.lang() + '/'}store/all?text=${encodeURIComponent(p.eneba)}`);
  return parseEneba(html).filter(x => x.eur > 0 && p.is.test(x.title) && !NOT_CARD.test(x.title) && region.enebaOk(x.href))
    .map(x => ({ store: 'eneba', value: valueOf(x.title), eur: +x.eur.toFixed(2), title: x.title, url: 'https://www.eneba.com' + x.href }));
}

let cache = null;   // { cc, at, v }
let busy = null;
// { ps: [{ value: 20, offers: [{ store, eur, title, url }, …] }, …], nintendo: […], xbox: […] }
async function all() {
  if (cache && cache.cc === region.cc() && Date.now() - cache.at < 30 * 60e3) return cache.v;
  if (busy) return busy;
  busy = (async () => {
    await money.load();
    const v = {};
    let any = false;
    for (const k of Object.keys(PLATS)) {
      const L = [];
      // (Eneba, de una en una y con pausa: muchas búsquedas seguidas y deja de contestar un rato)
      for (const f of [fromIg]) { try { L.push(...await f(k)); any = true; } catch {} if (f === fromEneba) await sleep(1200); }
      const by = new Map();
      for (const o of L.filter(o => o.value && o.value >= 5)) {
        // (la más barata de cada web para ese valor; las dos webs juntas, de más barata a más cara)
        const g = by.get(o.value) || new Map();
        if (!g.has(o.store) || o.eur < g.get(o.store).eur) g.set(o.store, o);
        by.set(o.value, g);
      }
      // (solo las que salen más baratas que el saldo que dan: una de 95 € a 111 € no tiene sentido)
      v[k] = [...by.entries()].sort((a, b) => a[0] - b[0]).map(([value, g]) => ({ value, offers: [...g.values()].filter(o => o.eur < value).sort((a, b) => a.eur - b.eur) }))
        .filter(g => g.offers.length);
    }
    if (any) cache = { cc: region.cc(), at: Date.now(), v };
    return v;
  })();
  try { return await busy; } finally { busy = null; }
}

module.exports = { all, PLATS: Object.fromEntries(Object.entries(PLATS).map(([k, p]) => [k, p.n])) };
