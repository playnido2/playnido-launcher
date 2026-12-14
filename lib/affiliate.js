// Enlaces de afiliado de Playnido: al abrir desde Playnido una tienda que tiene programa de afiliados, el enlace lleva el código de
// Playnido y, si compras, la tienda le da una pequeña comisión a Playnido. A ti no te cuesta nada más.
// Reglas (para que sea legal y honrado):
//   - Se avisa en Ajustes («Enlaces de afiliado») y junto a las ofertas de la Tienda (con un botón para quitarlos ahí mismo), y se puede
//     apagar. (revisión legal, 10-12-2026: LSSI art. 20 y Directiva Ómnibus: la publicidad tiene que verse como tal donde se ve)
//   - Solo en los enlaces que abre Playnido; nunca se cambian las páginas que visitas ni se quita el código de otro (si el enlace ya
//     trae uno, se respeta).
//   - Solo las tiendas con un programa oficial de afiliados en el que Playnido esté dado de alta: el código va vacío hasta entonces y
//     el enlace sale tal cual.
//   - Nunca en una oferta que venga de otro con su propio afiliado: las de IsThereAnyDeal se abren con su enlace tal cual (sus
//     condiciones no dejan cambiarlo; ver openStore en main.js). Por eso los precios de la Tienda ya no vienen de CheapShark, que no deja
//     usar su API a quien pone afiliados propios en las tiendas que sigue.
// Para darse de alta: cada tienda tiene su página de afiliados (ver AFFILIATES.md junto a este archivo). Al tener el código, se
// pone aquí, en «value» (un parámetro del enlace) o en «wrap» (un enlace de redirección del programa, con {url} donde va la dirección).
// «host»: la tienda pide otro dominio para sus enlaces de afiliado (GOG: af.gog.com en vez de www.gog.com).
// Enlace de redirección de Awin para una tienda (mid: su número de anunciante en Awin; vacío = aún no aceptada)
const AWIN_ID = '3180989';
function awin(mid) { return mid ? `https://www.awin1.com/cread.php?awinmid=${mid}&awinaffid=${AWIN_ID}&ued={url}` : ''; }
const STORES = {
  'instant-gaming.com':  { shop: 'ig', param: 'igr', value: 'gamer-5276ed5',                    // Instant Gaming: ?igr=<tu nombre de afiliado>
    // (11-12-2026) Su programa propio (igr) paga en saldo de afiliado. (14-12-2026, corregido) Ese saldo se puede retirar: por PayPal desde
    // 100 € y, siendo «partner», por transferencia desde 1.000 €; se llega a partner con 50 € de comisiones en 30 días. El de Admitad «Instant Gaming [CPS] UK, PL, PT» paga en
    // dinero, pero solo las compras de Reino Unido, Polonia y Portugal. Con la región de Playnido en uno de esos países y su deeplink
    // puesto aquí (https://ad.admitad.com/g/…/?ulp={url}), se usa ese; si no, el igr. (Vacío: pendiente de que Admitad lo apruebe)
    byRegion: { cc: ['GB', 'PL', 'PT'], wrap: '' } },
  // (08-12-2026: GOG por Admitad, a falta de que aprueben el espacio «Playnido»: su enlace de redirección https://ad.admitad.com/g/…/?ulp={url})
  'gog.com':             { shop: '7', wrap: '' },                                 // GOG (Admitad): enlace de redirección con {url}
  // (Eneba: quitada; es un mercado de vendedores particulares y al pagar suma comisión)
  'greenmangaming.com':  { shop: '3', wrap: '' },                                 // Green Man Gaming (Mitgo, solicitado 09-12-2026): su deeplink con {url} en ulp=
  // Awin (publisher 3180989, aceptado el 09-12-2026): cada tienda con su número de anunciante (awinmid) cuando la acepte; hasta
  // entonces el enlace sale tal cual
  'fanatical.com':       { shop: '15', wrap: awin('118821') },                   // Fanatical Global (Awin 118821)
  // Mitgo (09-12-2026, pendientes): el deeplink de cada una con {url} en ulp= cuando aprueben
  'humblebundle.com':    { shop: '11', wrap: '' },                                // Humble Bundle (Mitgo 111760)
  'store.ubisoft.com':   { shop: '13', wrap: '' },                                // Ubisoft Store (Mitgo 33830)
  'store.playstation.com': { shop: 'ps', wrap: '' },                              // PlayStation Store (Mitgo 144645)
  'loaded.com':          { shop: '', wrap: '' },                                  // Loaded (Mitgo 28062)
  'key4games.com':       { shop: '', wrap: awin('131686') },                     // Key4Games (Awin 131686)
  // (08-12-2026, el usuario: «las que sea difícil quítalas de la app») fuera: Gamesplanet e Epic (piden miles de seguidores),
  // GamersGate (ya no tiene programa), WinGameStore (cuenta + revisión de hasta 30 días), IndieGala (su página de afiliados caída),
  // y Amazon (su acuerdo no deja usar sus enlaces en programas de escritorio). (Fanatical vuelve por Awin: arriba)
};
// Para el comparador (el precio que pagas de verdad): «off» = % de descuento que da la tienda a quien llega con el código de afiliado
// (algunas lo dan: se pone al darse de alta, según su programa) y «fee» = gastos fijos de la tienda en euros al pagar (0 si no cobra).
// El descuento solo cuenta si el código de afiliado está puesto y activado.
const ADJ = {};   // shop → { off, fee, pct }   p. ej. ADJ.ig = { off: 0, fee: 0 }
// (13-12-2026, el usuario: «Añade las comisiones al comprar en Key4Games al precio que sale en la tienda») Key4Games suma al pagar una comisión
// según el medio de pago, y su catálogo de afiliados (Awin) da el precio sin ella. Su web no se deja leer sin navegador (Cloudflare) y no la publica
// aparte; lo medido por Gocdkeys (comparador que enseña el precio con la comisión del medio de pago más barato, 13-12-2026) cuadra en todos sus
// juegos con 3,9 % + 0,25 € (1,39 € → 0,30; 3,76 → 0,39; 4,13 → 0,41; 7,95 → 0,56; 14,50 → 0,81; de media, un 6,5 %). pct: % sobre el precio
ADJ.key4games = { pct: 3.9, fee: 0.25 };
function adjust() {
  const out = {};
  for (const st of Object.values(STORES)) {
    if (!st.shop) continue;
    const a = ADJ[st.shop] || {};
    const on = enabled && (st.value || st.wrap);
    const off = on ? +st.off || +a.off || 0 : 0, fee = +a.fee || 0;
    if (off || fee) out[st.shop] = { off, fee };
  }
  // (las que cobran comisión y no tienen aquí su número de tienda: Key4Games)
  for (const [s, a] of Object.entries(ADJ)) if (!out[s] && (+a.fee || +a.pct)) out[s] = { off: 0, fee: +a.fee || 0, pct: +a.pct || 0 };
  return out;
}
// (parámetros que, si ya están, quieren decir que el enlace ya lleva un afiliado: no se toca)
const FOREIGN = /^(igr|partner|pp|as|ref|caff|ars|tag|aff|affiliate|affid|aff_id|irclickid|clickid|epic_creator_id|epic_affiliate|af_id)$/i;

let enabled = true;
const setEnabled = on => { enabled = on !== false; };
const isOn = () => enabled;
function storeFor(host) {
  host = String(host || '').toLowerCase();
  for (const k of Object.keys(STORES)) if (host === k || host.endsWith('.' + k)) return STORES[k];
  return null;
}
// La dirección con el código de Playnido (o la misma, si no hay programa, no está activo o ya lleva otro)
function apply(url) {
  if (!enabled) return url;
  let u; try { u = new URL(url); } catch { return url; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return url;
  const s = storeFor(u.hostname);
  if (!s) return url;
  for (const k of u.searchParams.keys()) if (FOREIGN.test(k)) return url;
  const br = s.byRegion;
  if (br && br.wrap) { let cc = ''; try { cc = require('./region').cc(); } catch {} if (br.cc.includes(cc)) return br.wrap.replace('{url}', encodeURIComponent(u.href)); }
  if (s.wrap) return s.wrap.replace('{url}', encodeURIComponent(u.href));
  if (s.param && s.value) { if (s.host) u.hostname = s.host; u.searchParams.set(s.param, s.value); return u.href; }
  return url;
}
// ¿Hay alguna tienda con código puesto? (para enseñar el aviso solo si hace falta)
const active = () => Object.values(STORES).some(s => s.value || s.wrap);
module.exports = { apply, setEnabled, isOn, active, adjust, stores: () => Object.keys(STORES).filter(k => STORES[k].value || STORES[k].wrap) };
