// Catálogo de la tienda: populares, novedades y géneros (tienda pública de Steam, precios de tu región),
// búsqueda, ficha con precio y comparación con otras tiendas (GOG directo; las demás, por el servidor de Playnido: ver más abajo).
const UA = { 'User-Agent': 'Playnido/0.3 (Windows desktop game launcher)' };
const T = () => AbortSignal.timeout(10000);
const srv = require('./srv');   // (el servidor de Playnido, con su corte rápido si no contesta)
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
function setLang(l) { const n = STEAM_L[String(l || '').slice(0, 2)] || 'spanish'; if (n !== SL) { SL = n; clearCache(); } }
const cache = new Map();
// (la región: Ajustes › Región) los precios de Steam y GOG de ese país
const region = require('./region');
// (12-12-2026) y lo que estuviera llegando de la región de antes ya no se guarda ni se enseña (cacheN)
let cacheN = 0;
function clearCache() { cacheN++; cache.clear(); inFlight.clear(); }
// (el servidor de Playnido vuelve a contestar -lib/srv.js-) lo que salió a medias o con precios guardados se puede volver a pedir ya
function netBack() { for (const c of cache.values()) if (c.v && (c.v.partial || c.v.stale)) c.t = 0; }
// (12-12-2026, «mejora lo rápido que cargan las cosas en la tienda») guardar en disco sin parar Playnido mientras se escribe, y sin dejar nunca un
// archivo a medias: la copia nueva va aparte y, entera, se pone en el sitio de la de antes
const guarda = (f, d) => { if (!f) return; const fs = require('fs'); try { fs.writeFile(f + '.nuevo', JSON.stringify(d), e => { if (!e) fs.rename(f + '.nuevo', f, () => {}); }); } catch {} };
const inFlight = new Map();   // (lo mismo pedido dos veces a la vez -la ficha y la precarga de la siguiente-: una sola petición)
async function cached(key, ms, fn) {
  const c = cache.get(key);
  if (c && Date.now() - c.t < ms) return c.v;
  if (inFlight.has(key)) return inFlight.get(key);
  const pr = fn(), n = cacheN; inFlight.set(key, pr);
  let v; try { v = await pr; } finally { if (inFlight.get(key) === pr) inFlight.delete(key); }
  if (n !== cacheN) return v;
  // (lo que salió a medias —una web que no respondió— o con los precios guardados de cuando no había conexión -stale- se vuelve a pedir
  // pronto, no media hora después; lo que aún estaba llegando -pending-, a la siguiente vez que se pida: para entonces ya estará guardado)
  cache.set(key, { t: v && v.pending ? 0 : v && (v.partial || v.stale) ? Date.now() - ms + 90e3 : Date.now(), v });
  return v;
}
// ---------- precios de las demás tiendas de PC: el servidor de Playnido ----------
// (revisión legal, 10-12-2026: la API de CheapShark tiene una sola condición, «you may not make use of our API if you use your own
// affiliate links for ANY of the stores we track», y Playnido pone sus afiliados en Fanatical, GOG, Green Man Gaming…; el usuario:
// «Cambiar de fuente de precios») Fanatical, Humble, Green Man Gaming, Epic, Ubisoft, GamesPlanet… los da ahora el servidor de Playnido
// (server/worker.js, /v1/prices), que los pide a IsThereAnyDeal y a la API de afiliados de Fanatical con sus claves (no pueden ir en la
// app) y los guarda unas horas para todos. Vienen en la moneda de tu país (o en la de la tienda); cada oferta trae su enlace (las de IsThereAnyDeal se abren
// tal cual: ver openStore en main.js). Aquí, como con CheapShark:
// - lo contestado se guarda en disco (precios.json): sin internet salen los últimos precios que había (hasta 14 días), con su fecha;
// - la del juego cuya ficha miras sale al momento; las de la precarga, de una en una y como mucho PN_BG cada 5 minutos;
// - si el servidor aún no tiene este servicio (o no tiene las claves puestas), se deja de preguntar media hora y salen solo los enlaces.
// (11-12-2026, el usuario: «Siguen sin aparecer los precios de las tiendas de claves y es lo que más necesito porque es lo que me da dinero
// con mis enlaces de afiliado») el servidor da ahora, primero, los de los feeds de afiliado de Playnido (src 'feed': su enlace ya lleva el
// afiliado), la API de Fanatical (src 'fan') y, de IsThereAnyDeal, solo el precio de Epic (src 'itad'). Se le manda también el nombre
// del juego (para los feeds que no traen el número de Steam) y, de los juegos que no son de Steam (las secciones Epic y GOG), solo el
// nombre. Instant Gaming, aparte: su precio con el servicio de su extensión, solo al abrir la ficha (lib/keyprices.js)
const PN_UA = { 'User-Agent': 'Playnido/1.0 (Windows game launcher; +https://playnido2.github.io/playnido/)' };
const PN_FRESH = 3 * 3600e3, PN_KEEP = 14 * 86400e3, PN_MAX = 800;
// (12-12-2026) «ninguna tienda lo tiene» vale mucho menos que unos precios: el catálogo de una web de claves se va llenando, y un juego mirado antes
// de que llegara el suyo se quedaba sin precio 3 horas (en las filas -KB_FRESH-, igual)
// (12-12-2026, el coordinador: el catálogo de Key4Games se está llenando) lo mismo si no trae Key4Games y el servidor no dice que su catálogo está
// leído entero (full: las tiendas cuyo catálogo de claves tiene entero; ahí, «sin oferta suya» es que ahora no tiene clave de ese juego)
const pnFull = (...a) => { const f = a.find(Array.isArray); return f ? f.filter(s => typeof s === 'string' && s.length < 30).slice(0, 20) : []; };
const PN_NONE = 20 * 60e3, pnFresh = (x, ms) => !!x && !k4Old(x) && Date.now() - x.at < (x.v.offers.length && (x.v.offers.some(o => o && o.s === 'key4games') || (x.full || []).includes('key4games')) ? ms : Math.min(ms, PN_NONE));
const keyprices = require('./keyprices');
// Las tiendas que puede traer el servidor (con el número que usa la Tienda de la app: los de cuando los precios eran de CheapShark, para
// respetar las que cada uno eligió en Ajustes; las nuevas de los feeds de afiliado, con nombre)
const PC_SHOPS = { 25: 'Epic Games', 13: 'Ubisoft', 8: 'EA', 15: 'Fanatical', 11: 'Humble Store', 3: 'Green Man Gaming', 27: 'GamesPlanet', 30: 'IndieGala',
  2: 'GamersGate', 21: 'WinGameStore', 23: 'GameBillet', 32: 'AllYouPlay', 35: 'DreamGame', 7: 'GOG', key4games: 'Key4Games', voidu: 'Voidu', '2game': '2Game',
  ig: 'Instant Gaming' };
const pnFile = () => { try { return require('path').join(require('electron').app.getPath('userData'), 'precios.json'); } catch { return null; } };
let pnDisk = null, pnSaveT = null, pnOffUntil = 0;
function pnLoad() {
  if (pnDisk) return pnDisk;
  pnDisk = { deals: {} };
  const f = pnFile();
  try { Object.assign(pnDisk, JSON.parse(require('fs').readFileSync(f, 'utf8'))); } catch {}
  // (un archivo a medio escribir o de otra versión: se empieza de cero, sin fallar)
  if (!pnDisk.deals || typeof pnDisk.deals !== 'object' || Array.isArray(pnDisk.deals)) pnDisk.deals = {};
  for (const [k, x] of Object.entries(pnDisk.deals)) if (!x || !(x.at > 0) || !x.v || !Array.isArray(x.v.offers)) delete pnDisk.deals[k];
  // (batch: lo de las filas de la Tienda, aparte -no trae Fanatical recién preguntado-: ver keyBatch)
  if (!pnDisk.batch || typeof pnDisk.batch !== 'object' || Array.isArray(pnDisk.batch)) pnDisk.batch = {};
  for (const [k, x] of Object.entries(pnDisk.batch)) if (!x || !(x.at > 0) || !x.v || !Array.isArray(x.v.offers)) delete pnDisk.batch[k];
  // (lo que se guardaba de CheapShark ya no sirve)
  try { if (f) require('fs').unlink(require('path').join(require('path').dirname(f), 'cheapshark.json'), () => {}); } catch {}
  return pnDisk;
}
function pnSave() {
  clearTimeout(pnSaveT);
  pnSaveT = setTimeout(() => {
    const d = pnLoad(), now = Date.now();
    for (const o of [d.deals, d.batch]) {
      for (const [k, x] of Object.entries(o)) if (now - x.at > PN_KEEP) delete o[k];
      const ks = Object.keys(o), max = o === d.batch ? 4 * PN_MAX : PN_MAX;
      if (ks.length > max) ks.sort((a, b) => o[a].at - o[b].at).slice(0, ks.length - max).forEach(k => delete o[k]);
    }
    guarda(pnFile(), d);
  }, 2000);
}
// (el usuario: «hay veces que la tienda se buguea y en algunos juegos no pone precios de nada») lo del juego cuya ficha miras no espera a la
// cola, y lo mismo pedido dos veces va una sola vez; lo de los juegos que no miras (la precarga) usa como mucho PN_BG peticiones cada
// 5 minutos (el servidor es gratuito y cada consulta nueva le cuesta una a IsThereAnyDeal). Lo aplazado sale como «aún llegando» y se pide
// de verdad al abrir esa ficha
const pnQ = []; let pnBusy = false, pnLast = 0, pnHot = '';
const PN_WIN = 5 * 60e3, PN_BG = 40, pnSent = [];
const DEFER = new Error('aplazado');
// (title: su nombre, para los feeds que no traen el número de Steam; sin appid -los juegos que no son de Steam-, solo por el nombre)
const pnKey = (appid, title) => appid || 't:' + normT(title);
function pnGet(appid, cc, title, y) {
  return new Promise((resolve, reject) => {
    const key = pnKey(appid, title);
    // (sin ™ ni ®: el servidor subido los convierte en «TM» y «Lords Of The Fallen™ 2014» no se emparejaba con nada)
    const job = { appid, cc, title: String(title || '').replace(/[™®©]/g, '').replace(/\s+/g, ' ').trim().slice(0, 120), y: y || 0, key, resolve, reject };
    // (12-12-2026) la ficha que miras no espera a nadie: con el servidor lento se quedaba detrás de la del juego de al lado, que se precarga
    if (key === pnHot) pnSend(job); else { pnQ.push(job); pnPump(); }
  });
}
// (la ficha que se mira ahora: lo suyo que ya estaba en la cola, ya)
function pnFocus(key) {
  pnHot = key;
  for (const x of pnQ.filter(x => x.key === key)) { pnQ.splice(pnQ.indexOf(x), 1); pnSend(x); }
}
async function pnSend(job) {
  try {
    pnSent.push(Date.now());
    const q = job.appid ? `app=${job.appid}${job.title ? '&t=' + encodeURIComponent(job.title) : ''}${job.y ? '&y=' + job.y : ''}` : 't=' + encodeURIComponent(job.title);
    const r = await srv.fetch(`/v1/prices?${q}&cc=${job.cc}`, { headers: PN_UA }, 10000);
    // (un servidor de antes de los precios -404- o sin su tabla -503-: no es un fallo de la red)
    if (r.status === 404 || r.status === 501 || r.status === 503) { const e = new Error('sin servicio'); e.off = true; throw e; }
    if (!r.ok) throw new Error(`El servidor respondió ${r.status}`);
    const j = await r.json();
    if (j && j.off) { const e = new Error('sin claves'); e.off = true; throw e; }
    job.resolve(j);
  } catch (e) { job.reject(e); }
}
async function pnPump() {
  if (pnBusy) return;
  pnBusy = true;
  try {
    while (pnQ.length) {
      const now = Date.now(), w = pnLast + 250 - now;
      if (w > 0) { await new Promise(r => setTimeout(r, w)); continue; }   // (mientras, la que se abre sale de la cola: pnFocus)
      const job = pnQ.shift();
      while (pnSent.length && now - pnSent[0] > PN_WIN) pnSent.shift();
      if (pnSent.length >= PN_BG) { job.reject(DEFER); continue; }
      pnLast = now;
      await pnSend(job);
    }
  } finally { pnBusy = false; }
}
// Las ofertas de un juego (en la moneda de tu región o, si la tienda no la usa, en la suya), la más barata de cada tienda (GamesPlanet
// viene de cuatro países), de más barata a más cara. old: precios que no se han podido poner al día (sin
// conexión, o las tiendas sin contestar al servidor): la ficha lo dice, con su fecha (d: de cuándo son; at: cuándo se volverán a pedir)
function pnView(c, old) {
  const cur = region.currency(), best = new Map();
  for (const o of (c.v && c.v.offers) || []) {
    const id = String(o && o.s);
    if (id === 'key4games' && k4Old(c)) continue;   // (guardado antes de la comprobación estricta -k4Strict-: sin su precio hasta volver a mirarlo)
    if (!PC_SHOPS[id] || typeof o.p !== 'number' || !/^https:\/\//i.test(o.u || '')) continue;
    const v = money.conv(o.p, o.c);
    if (v == null || !isFinite(v)) continue;
    // (una oferta en otra moneda -GamesPlanet UK en libras, los precios de Estados Unidos en dólares-: su precio tal cual, en su moneda
    // -cur, orig-; eur, solo para ordenar. Las condiciones de IsThereAnyDeal no dejan cambiar sus precios: «You MUST NOT change provided
    // data in any way»; las de Fanatical, igual, para que todas se vean del mismo modo)
    const fx = !!o.c && o.c !== cur;
    // (src: de dónde viene, para abrirla con su enlace -ver openStore en main.js-; una que no se conoce, como las de IsThereAnyDeal: tal cual)
    const x = { storeID: id, eur: v, approx: false, cur: fx ? o.c : null, orig: fx ? o.p : null, disc: +o.cut || 0, url: o.u, url0: o.u0 || null,
      src: ['fan', 'feed', 'ig'].includes(o.src) ? o.src : 'itad', drm: (o.drm || [])[0] || '' };
    const b = best.get(id);
    if (!b || x.eur < b.eur) best.set(id, x);
  }
  return { list: [...best.values()].sort((a, b) => a.eur - b.eur), at: c.d || c.at, stale: !!(old || c.old), full: c.full || [] };
}
const pnPend = new Map();
// undefined: aún no ha llegado (aplazado); null: el servidor no contesta y no hay nada guardado; { list, at, stale }: las ofertas
// (title: su nombre; sin un número de Steam, se pregunta solo por el nombre -los juegos de las secciones Epic y GOG-)
function pnPrices(appid, title) {
  if (!/^\d{1,10}$/.test(appid || '')) appid = '';
  if (!appid && !normT(title)) return Promise.resolve({ list: [], at: 0 });
  const d = pnLoad(), cc = region.cc(), k = cc + ':' + pnKey(appid, title), c = d.deals[k];
  if (pnFresh(c, PN_FRESH)) return money.load().then(() => pnView(c));
  // (el servidor aún no da precios: lo último que había, si había algo; si no, ninguna oferta -no «a medias»: no es un fallo-)
  // (10-12-2026) off: el servicio está apagado (sin claves de IsThereAnyDeal ni de Fanatical): la ficha enseña las webs de claves como enlace
  if (Date.now() < pnOffUntil) return money.load().then(() => Object.assign(c ? pnView(c, true) : { list: [], at: 0 }, { off: true }));
  if (pnPend.has(k)) return pnPend.get(k);
  const p = (async () => {
    try {
      const j = await pnGet(appid, cc, title, yearHint(appid));
      const now = Date.now(), dat = Math.min(+j.at || now, now);
      let offers = Array.isArray(j.offers) ? j.offers.slice(0, 40) : [];
      // (el servidor no ha podido preguntar a ninguna tienda y no tenía nada guardado: como sin conexión)
      if (j.stale && !offers.length && !(Array.isArray(j.src) && j.src.length)) throw new Error('sin fuentes');
      // (13-12-2026) Key4Games: ¿es esta versión del juego? -ver k4Probe-; si no se ha podido saber, sin su precio y se vuelve a mirar a los 10 minutos
      let unsure = false;
      if (k4Need(j, appid, title, offers)) { const y = await steamYear(appid, true), f = await k4Probe([{ app: appid, title, y }], cc); if (f) offers = k4Fold(offers, f.get(appid), y); else { offers = offers.filter(o => !(o && o.s === 'key4games')); unsure = true; } }
      // (13-12-2026) y cada clave de Key4Games, comprobada contra el juego: k4Strict
      if ((!(+j.ver >= 4) || !appid) && offers.some(o => o && o.s === 'key4games')) { const r = await k4Strict(offers, appid, title, await steamYear(appid, true)); offers = r.offers; if (r.unsure) unsure = true; }
      // (lo que el servidor da como viejo -sus fuentes no han contestado- sale con su fecha y se vuelve a pedir a los 10 minutos)
      const x = d.deals[k] = { at: j.stale || unsure ? Math.max(dat, now - PN_FRESH + 10 * 60e3) : dat, d: dat, old: !!j.stale, v: { offers }, full: pnFull(j.full), k4: K4_V };
      pnSave();
      await money.load();
      return pnView(x);
    } catch (e) {
      await money.load();
      // (aplazado por el tope de la precarga: undefined = «aún llegando»; se pide de verdad, el primero, al abrir esa ficha)
      if (e === DEFER) return undefined;
      if (e && e.off) { pnOffUntil = Date.now() + 30 * 60e3; return Object.assign(c ? pnView(c, true) : { list: [], at: 0 }, { off: true }); }
      // (sin conexión: lo último que había, con su fecha; sin nada guardado, null = las demás tiendas no responden)
      return c ? pnView(c, true) : null;
    }
  })().finally(() => pnPend.delete(k));
  pnPend.set(k, p);
  return p;
}
// ---------- Key4Games: el remake o el juego de antes, con el servidor de antes ----------
// (13-12-2026, el usuario: «Sigue apareciendo la llave de key4games de Resident Evil 4 antiguo con los precios del nuevo, arregla ese tipo de fallos
// y con Lords of the Fallen lo mismo, tienes que mirar la fecha de lanzamiento que pone en key4games») el servidor que hay subido empareja por el
// nombre entero: a «Resident Evil 4» de Steam (el de 2023) le daba «Resident Evil 4 (PC)» de Key4Games, que es el de 2005, y a «Lords of the
// Fallen» (2023), «Lords of the Fallen (Steam)», el de 2014. Key4Games no da la fecha de salida en su catálogo de afiliados (y su ficha no se puede
// leer: Cloudflare); lo que hace es ponerle al otro el año o «Remake» en el nombre («Resident Evil 4 (2023)», «… Remake», «Lords of the Fallen
// (2023)»). Así que, si al nombre tal cual le ha salido una clave de Key4Games, se le pregunta también por «<nombre> (<año en que salió en Steam>)»
// y «<nombre> Remake» (en lote: dos peticiones por cada 40 juegos; se guarda 3 horas con lo demás). Si Key4Games tiene el del año de Steam, esa es
// la clave de este juego y la del nombre a secas es de otro; «Remake», solo si el de Steam es de 2016 en adelante (uno de antes, como Final
// Fantasy VII de 2013, es el original, y su «Remake» es otro juego). Sin saber el año y con un «Remake» en la tienda, o si no se ha podido
// preguntar, no sale el precio de Key4Games (mejor sin precio que el de otro juego). Un servidor que ya lo hace él (ver ≥ 2: server/worker.js,
// verPick, con el año que se le manda -y, ys-) no necesita nada de esto
const YEAR_END = /(?:^|\s)(?:19[7-9]|20[0-4])\d$/, K4_NEW = 2016;
const yOf = s => { const m = String(s || '').match(/\b(19[7-9]\d|20[0-4]\d)\b/); return m ? +m[1] : 0; };
// (el año en que salió en Steam, de lo que ya se sabe: la fila -itemInfo- o la ficha guardada; ask: si no, su ficha de Steam, que la ficha ya está pidiendo)
const yearHint = (app, y) => { const a = imgCache.get(SL + ':' + app), f = fiGet(app); return (a && a.year) || (f && yOf(f.f)) || (+y >= 1970 && +y < 2050 ? +y : 0); };
async function steamYear(app, ask) {
  const y = yearHint(app);
  if (y || !ask) return y;
  try { const x = await steamInfo(app); return (x && x.release_date && yOf(x.release_date.date)) || 0; } catch { return 0; }
}
const k4Need = (j, app, title, offers) => !(j && +j.ver >= 2) && !!app && !!normT(title) && !YEAR_END.test(normT(title)) && !/\bremake\b/.test(normT(title)) &&
  Array.isArray(offers) && offers.some(o => o && o.s === 'key4games' && o.src === 'feed');
// list: [{ app, title, y }] → Map app → { yr: las claves de Key4Games de «<nombre> (<año>)», rk: las de «<nombre> Remake» } | null (no ha contestado)
async function k4Probe(list, cc) {
  const out = new Map(list.map(x => [x.app, { yr: [], rk: [] }]));
  // (primero el del año; «Remake», solo si con el año no ha salido nada y puede servir -sin año, o de 2016 en adelante-: menos peticiones)
  for (const [f, w] of [[x => x.y ? `${x.title} (${x.y})` : '', 'yr'], [x => !out.get(x.app).yr.length && (!x.y || x.y >= K4_NEW) ? x.title + ' Remake' : '', 'rk']]) {
    const L = list.map(x => [x, f(x)]).filter(z => z[1]);
    for (let i = 0; i < L.length; i += 40) {
      const part = L.slice(i, i + 40), qs = new URLSearchParams({ cc, apps: part.map(z => z[0].app).join(','), t: part.map(z => z[1].slice(0, 120)).join('\n') });
      try {
        const r = await srv.fetch(`/v1/prices?${qs}`, { headers: PN_UA }, 10000);
        if (!r.ok) return null;
        const it = ((await r.json()) || {}).items || {};
        for (const [x] of part) out.get(x.app)[w].push(...((it[x.app] || {}).offers || []).filter(o => o && o.s === 'key4games' && o.src === 'feed'));
      } catch { return null; }
    }
  }
  return out;
}
// Las ofertas con las claves de Key4Games de esta versión (f: lo de k4Probe; y: el año en que salió en Steam)
function k4Fold(offers, f, y) {
  if (!f) return offers;
  const ok = [...f.yr, ...(y >= K4_NEW ? f.rk : [])], rest = offers.filter(o => !(o && o.s === 'key4games'));
  if (ok.length) return rest.concat(ok);
  return f.rk.length && !y ? rest : offers;
}
// ---------- Key4Games: solo si es seguro que es este juego ----------
// (13-12-2026, el usuario: «sigue llevando la web de Key4Games a Resident Evil 2004 y Lords of the Fallen lo mismo, y el Hitman sigue saliendo el
// de 3 euros y es solo la parte 1») lo del servidor no bastaba: Key4Games vende el Resident Evil 4 de 2005 como «Resident Evil 4 (PC)» y el Lords of
// the Fallen de 2014 como «Lords of the Fallen», sin año, y si no tiene el nuevo con el año en el nombre, el servidor daba por bueno el viejo (con el
// precio del viejo: 4 € por el remake). Ahora cada clave de Key4Games se mira aquí con su ficha (la dirección: /product/<nombre>-p<número>/):
//  - el nombre de la ficha, sin la plataforma ni la región («steam», «europe», «global», «pc»…), tiene que ser el del juego, palabra por palabra:
//    una edición, una parte, un episodio, un pase o un DLC de más -«part one», «deluxe»…- es otro producto;
//  - con un año en la ficha, el del juego en Steam (uno arriba o abajo); con «remake», solo un juego de Steam de 2016 en adelante;
//  - sin año en la ficha: si Steam tiene otro juego que se llama igual con un año -«Resident Evil 4 (2005)», «Lords of the Fallen (2014)»: así
//    llama Steam al de antes cuando sale uno nuevo con el mismo nombre-, no se sabe cuál de los dos es: sin su precio ni su enlace.
// En la duda, sin Key4Games (mejor nada que el de otro juego). Lo de Steam (su buscador de la tienda, una pregunta por nombre) se guarda 30 días
// (14-12-2026: 5 -sin número de Steam también se miran los de Steam con el mismo nombre: el servidor no lo hacía-)
const K4_V = 6,   // (6, 14-12-2026: sin las fichas que juntan versiones -k4Match-; lo guardado antes, otra vez)
  k4Old = c => !!c && (c.k4 || 0) < K4_V && !!(c.v && Array.isArray(c.v.offers) && c.v.offers.some(o => o && o.s === 'key4games'));
const K4_NOISE = new Set(['steam', 'europe', 'eu', 'global', 'worldwide', 'ww', 'row', 'emea', 'latam', 'uk', 'us', 'na', 'pc', 'mac', 'windows', 'key', 'cd', 'cle', 'k4g',
  'gog', 'epic', 'store', 'ubisoft', 'connect', 'uplay', 'origin', 'ea', 'rockstar', 'launcher', 'microsoft', 'digital', 'download', 'region', 'free', 'and', 'standard', 'edition', 'version', 'game', 'jeu']);
const K4_ROMAN = { ii: '2', iii: '3', iv: '4', vi: '6', vii: '7', viii: '8', ix: '9', xi: '11', xii: '12', xiii: '13', xiv: '14', xv: '15', xvi: '16' };
const k4Words = s => normT(s).split(' ').filter(Boolean).map(w => K4_ROMAN[w] || w);
// (el nombre de la ficha de Key4Games a partir de su dirección; null si no es una ficha suya)
function k4Slug(u) {
  let p; try { p = new URL(String(u || '')).pathname; } catch { return null; }
  const m = /\/product\/([a-z0-9-]+?)(?:-(?:p|k4g-)\d+)?\/?$/i.exec(p);
  return m ? m[1].toLowerCase() : null;
}
// → { ok, y: año de la ficha, rk: dice remake, why }
function k4Match(u0, title, sy) {
  const sl = k4Slug(u0); if (!sl) return { ok: false, why: 'sin ficha' };
  let y = 0, rk = false;
  const w = sl.split('-').filter(Boolean).map(x => K4_ROMAN[x] || x).filter(x => {
    if (/^(19[7-9]\d|20[0-4]\d)$/.test(x)) { y = +x; return false; }
    if (x === 'remake') { rk = true; return false; }
    return !K4_NOISE.has(x);
  });
  const t = k4Words(String(title || '')).filter(x => !K4_NOISE.has(x));
  const tY = t.find(x => /^(19[7-9]\d|20[0-4]\d)$/.test(x)), tRk = t.includes('remake');
  const tw = t.filter(x => x !== tY && x !== 'remake');
  if (w.join(' ') !== tw.join(' ')) return { ok: false, why: 'otro nombre: ' + sl };
  if (tY) return { ok: y === +tY, y, rk, why: y ? (y === +tY ? '' : 'otro año') : 'sin año' };
  if (tRk) return { ok: rk || !!y, y, rk };
  // (14-12-2026, el usuario: «sigue saliendo la clave de Key4Games del Resident Evil 4 antiguo») una ficha con año o «Remake» para un juego que en
  // Steam no lo lleva: Key4Games junta las versiones de un nombre en la misma ficha («Resident Evil 4 (2023)» se abre como «Resident Evil 4 (PC)»,
  // el de 2005, con la edición de 2023 como opción): no se sabe cuál se compra. Ninguna
  if (y || rk) return { ok: false, y, rk, why: 'versiones juntas en su ficha' };
  return { ok: true, y: 0, rk: false, plain: true };
}
// Los juegos de Steam que se llaman como este con un año -los de antes con el mismo nombre-: [años] | null (no ha contestado)
const twinMem = new Map(); let twinChain = Promise.resolve(), twinPause = 0;
function twinsOf(title, app) {
  const k = normT(title), d = pnLoad();
  d.twins = d.twins && typeof d.twins === 'object' && !Array.isArray(d.twins) ? d.twins : {};
  const c = d.twins[k];
  if (c && Date.now() - c.at < 30 * 86400e3) return Promise.resolve(c.ys);
  if (twinMem.has(k)) return twinMem.get(k);
  const p = twinChain.then(async () => {
    if (Date.now() < twinPause) return null;
    try {
      const r = await fetch(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(String(title).replace(/[™®©]/g, '').slice(0, 100))}&l=english&cc=${region.cc().toLowerCase()}`, { signal: T(), headers: UA });
      if (r.status === 429 || r.status === 403) { twinPause = Date.now() + 10 * 60e3; return null; }
      if (!r.ok) return null;
      const items = ((await r.json()) || {}).items || [], ys = [];
      for (const it of items) {
        if (!it || String(it.id) === String(app)) continue;
        // («Resident Evil 4 (2005)», «Lords Of The Fallen™ 2014», «… 2014 Edition», «… Classic»)
        const n = normT(it.name);
        if (!n.startsWith(k + ' ')) continue;
        const v = /^(19[7-9]\d|20[0-4]\d)(?: edition)?$/.exec(n.slice(k.length + 1));
        if (v) ys.push(+v[1]); else if (/^(classic|original)$/.test(n.slice(k.length + 1))) ys.push(0);
      }
      d.twins[k] = { at: Date.now(), ys }; pnSave();
      return ys;
    } catch { return null; } finally { await new Promise(r => setTimeout(r, 350)); }
  });
  twinChain = p.catch(() => {});
  twinMem.set(k, p); p.finally(() => twinMem.delete(k));
  return p;
}
// Las ofertas, con las de Key4Games que son seguro de este juego. many: de una fila (sin esperar a Steam por muchos: lo que no se sepa aún, sin ella
// y se vuelve a mirar en 10 minutos) → { offers, unsure }
async function k4Strict(offers, app, title, sy, many) {
  const k4 = offers.filter(o => o && o.s === 'key4games');
  if (!k4.length) return { offers, unsure: false };
  const rest = offers.filter(o => !(o && o.s === 'key4games')), ok = [];
  let unsure = false, twins;
  for (const o of k4) {
    const m = k4Match(o.u0, title, sy);
    if (!m.ok) continue;
    if (m.plain) {
      if (twins === undefined) twins = many && !twinCached(title) && k4Asks++ > 25 ? null : await twinsOf(title, app);
      if (twins === null) { unsure = true; continue; }
      // (Steam tiene otro con el mismo nombre y un año -el de antes-: la ficha sin año de Key4Games puede ser cualquiera de los dos)
      if (twins.length) continue;
    }
    ok.push(o);
  }
  return { offers: rest.concat(ok), unsure };
}
let k4Asks = 0; setInterval(() => { k4Asks = 0; }, 60e3).unref?.();
const twinCached = title => { const d = pnLoad(), c = d.twins && d.twins[normT(title)]; return !!(c && Date.now() - c.at < 30 * 86400e3); };
// La oferta de Instant Gaming (lib/keyprices.js) como las demás: su precio tal cual, en su moneda si no es la tuya
function igOffer(o) {
  const v = o && money.conv(o.price, o.cur);
  if (v == null || !isFinite(v)) return null;
  const fx = o.cur !== region.currency();
  return { storeID: 'ig', eur: v, approx: false, cur: fx ? o.cur : null, orig: fx ? o.price : null, disc: o.disc || 0, url: o.url, url0: null, src: 'ig', drm: o.drm || '', ed: o.ed || '', at: o.at || 0 };
}
// Instant Gaming en la ficha: lo último que se supo de su precio (igCached: con su fecha), en lugar de la de un feed. (12-12-2026, el usuario: «mejora lo
// rápido que … se ven los precios») a su servicio se le pregunta aparte (app.js: loadIgPc → igPlatPrice), al pararse en la ficha: antes, la ficha
// entera -el título, Steam, las demás tiendas- esperaba a que le tocara el turno en su cola, 4 s viniendo de otra ficha
function igInto(L, q) {
  const c = igOffer(keyprices.igCached(q));
  return c ? [...L.filter(x => x.storeID !== 'ig'), c] : L;
}

// ---------- «desde 12,99 € en Fanatical»: las webs de claves en las tarjetas de la Tienda ----------
// (11-12-2026, el usuario: «Siguen sin aparecer los precios de las tiendas de claves…») las ofertas de las webs de claves de los juegos de
// una fila, de una vez: el servidor de Playnido (?apps=…&t=… y titles=…; como mucho 40 juegos por petición) da lo que tiene de los feeds
// de afiliado, lo guardado de Fanatical y el precio de Epic. Instant Gaming, solo lo ya guardado (a su servicio solo se le pregunta al
// abrir una ficha: keyprices.igCached). Se guarda en disco con lo demás (precios.json, aparte: «batch»): sin conexión, lo último (14 días).
// items: [{ id, title, app }] (app: el número de Steam; sin él, por el nombre) → { id: [{ s, eur, cur, orig, src, disc, drm, url, url0 }] } de
// más barata a más cara (las webs de claves y, desde el 12-12-2026, también las tiendas oficiales de PC: Epic, GOG, EA, Ubisoft; url: la ficha
// enseña estos precios nada más abrirse, y al pulsar en uno tiene que abrirse su enlace, que es el de afiliado, no la búsqueda de la tienda)
const KB_FRESH = 3 * 3600e3;
let kbChain = Promise.resolve();
function keyBatch(items) {
  const run = kbChain.then(() => keyBatch1(items));
  kbChain = run.catch(() => {});
  return run;
}
const kbItems = items => (Array.isArray(items) ? items : []).slice(0, 200).map(x => ({ id: String((x && x.id) || ''), title: String((x && x.title) || '').replace(/[™®©]/g, '').replace(/\s+/g, ' ').trim().slice(0, 120),
  app: /^\d{1,10}$/.test(String((x && x.app) || '')) ? String(x.app) : '', y: +(x && x.year) || 0 })).filter(x => x.id && (x.app || normT(x.title)));
async function keyBatch1(items) {
  const cc = region.cc(), d = pnLoad(), kOf = x => cc + ':' + pnKey(x.app, x.title);
  items = kbItems(items);
  const need = items.filter(x => !pnFresh(d.deals[kOf(x)], PN_FRESH) && !pnFresh(d.batch[kOf(x)], KB_FRESH)).filter((x, i, a) => a.findIndex(y => kOf(y) === kOf(x)) === i);
  // (13-12-2026, el usuario: «los precios de Instant Gaming y Key4Games tienen que cargar mucho antes») de 40 en 40 como antes, pero KB_PAR a la vez
  // (antes, una detrás de otra); si una falla -sin conexión, servidor apagado-, las demás paran (stop)
  const parts = []; for (let i = 0; i < need.length; i += 40) parts.push(need.slice(i, i + 40));
  let stop = false;
  const one = async part => {
    if (stop || Date.now() < pnOffUntil) return;
    const apps = part.filter(x => x.app), tit = part.filter(x => !x.app);
    const qs = new URLSearchParams({ cc });
    if (apps.length) { qs.set('apps', apps.map(x => x.app).join(',')); qs.set('t', apps.map(x => x.title).join('\n')); qs.set('ys', apps.map(x => yearHint(x.app, x.y) || '').join(',')); }
    if (tit.length) qs.set('titles', tit.map(x => x.title).join('\n'));
    try {
      const r = await srv.fetch(`/v1/prices?${qs}`, { headers: PN_UA }, 10000);
      // (un servidor de antes de los precios o sin su tabla, o sin fuentes puestas: como en la ficha, media hora sin preguntar)
      if (r.status === 404 || r.status === 501 || r.status === 503) { pnOffUntil = Date.now() + 30 * 60e3; stop = true; return; }
      if (!r.ok) { stop = true; return; }
      const j = await r.json(), it = (j && j.items) || {}, at = Date.now();
      if (j && j.off) { pnOffUntil = Date.now() + 30 * 60e3; stop = true; return; }
      // (full: el de cada juego o, si no lo trae, el de toda la respuesta)
      // (13-12-2026) Key4Games, comprobado como en la ficha (k4Probe): los que hace falta, de una vez
      const chk = apps.filter(x => it[x.app] && k4Need(j, x.app, x.title, it[x.app].offers)).map(x => ({ app: x.app, title: x.title, y: yearHint(x.app, x.y) }));
      const fnd = chk.length ? await k4Probe(chk, cc) : null;
      for (const c of chk) { const v = it[c.app]; if (fnd) v.offers = k4Fold(v.offers, fnd.get(c.app), c.y); else { v.offers = v.offers.filter(o => !(o && o.s === 'key4games')); v.stale = true; } }
      // (13-12-2026: cada clave de Key4Games, comprobada contra el juego -k4Strict-; los de por nombre, sin número de Steam, sin ella)
      // (13-12-2026: un servidor ver ≥ 3 ya lo hace él -server/worker.js k4Match/k4Twins-: sin preguntar aquí a Steam por cada juego, que era lo que
      // hacía tardar las filas -unos 6 s por cada 40 juegos-)
      if (!(+j.ver >= 4)) for (const x of apps) { const v = it[x.app]; if (v && Array.isArray(v.offers) && v.offers.some(o => o && o.s === 'key4games')) { const r = await k4Strict(v.offers, x.app, x.title, yearHint(x.app, x.y), true); v.offers = r.offers; if (r.unsure) v.stale = true; } }
      tit.forEach((x, n) => { const tk = Array.isArray(j.tkeys) ? j.tkeys[n] : null, v = tk && it[tk]; if (v && Array.isArray(v.offers)) v.offers = v.offers.filter(o => !(o && o.s === 'key4games')); });
      const put = (x, v) => { if (v && Array.isArray(v.offers) && !(v.stale && !v.offers.length)) d.batch[kOf(x)] = { at: v.stale ? at - KB_FRESH + 10 * 60e3 : at, v: { offers: v.offers.slice(0, 40) }, full: pnFull(v.full, j.full), k4: K4_V }; };
      for (const x of apps) put(x, it[x.app]);
      // (tkeys: la clave que el servidor ha dado a cada nombre de titles, en su orden)
      (Array.isArray(j.tkeys) ? j.tkeys : []).forEach((tk, n) => { if (tit[n] && tk) put(tit[n], it[tk]); });
      pnSave();
    } catch { stop = true; }   // (sin conexión: lo guardado)
  };
  const KB_PAR = 3;
  await Promise.all(Array.from({ length: Math.min(KB_PAR, parts.length) }, async () => { while (parts.length && !stop) await one(parts.shift()); }));
  await money.load().catch(() => {});
  return keySaved(items);
}
// (lo guardado de esos juegos, sin pedir nada)
function keySaved(items) {
  const cc = region.cc(), d = pnLoad(), kOf = x => cc + ':' + pnKey(x.app, x.title), out = {};
  for (const x of kbItems(items)) {
    const f = d.deals[kOf(x)], b = d.batch[kOf(x)], c = f && (!b || f.at >= b.at) ? f : b;   // (lo más nuevo: lo de la ficha o lo de la fila)
    // (12-12-2026, el usuario: «la tarjeta de Cyberpunk enseña 59,99 € y al entrar en la ficha 17,99 €») también las tiendas oficiales de PC
    // (Epic, GOG, EA, Ubisoft), no solo las webs de claves: la tarjeta enseña lo mismo que la ficha (app.js: gameOffers / priceSum). La más
    // barata de cada tienda (pnView), de más barata a más cara; disc y drm, como en la ficha
    const L = c ? pnView(c).list.filter(o => PC_SHOPS[o.storeID]) : [];
    const ig = igOffer(keyprices.igCached({ appid: x.app, title: x.title }));
    if (ig) { const i = L.findIndex(o => o.storeID === 'ig'); if (i >= 0) L.splice(i, 1); L.push(ig); }
    L.sort((a, z) => a.eur - z.eur);
    if (L.length) out[x.id] = L.slice(0, 16).map(o => ({ s: o.storeID, eur: o.eur, cur: o.cur, orig: o.orig, src: o.src, disc: o.disc || 0, drm: o.drm || '', at: o.at || 0, url: o.url, url0: o.url0 || null }));
  }
  return out;
}

// ---------- los precios de Steam de las filas (Populares, Ofertas, Novedades, los géneros y Buscar) ----------
// (10-12-2026, el usuario: «No entiendo porque no ponen los precios en la tienda, haz que haya los precios de todo») la lista de Steam (su
// búsqueda) no trae precios y los juegos de la fila salían sin ninguno: solo la ficha de arriba, al pararse en cada uno. Ahora se piden a
// la API de la tienda de Steam, 40 juegos de una vez: appdetails con price_overview (precio, el de antes y el descuento, en la moneda en
// que Steam cobra en tu país) y, los que no traen precio, IStoreBrowseService (gratis, próximamente o sin precio aún). Se guardan en disco
// (preciosteam.json): durante 3 horas valen tal cual y, sin conexión, salen los últimos que había (hasta 14 días). Va una petición detrás
// de otra (al bajar por la fila, una por cada 40 juegos nuevos) y, si Steam contesta «demasiadas peticiones» (429), no se le pide nada
// durante lo que diga (Retry-After; si no lo dice, 2 minutos): mientras, salen los guardados
const SP_FRESH = 3 * 3600e3, SP_KEEP = 14 * 86400e3, SP_MAX = 5000, SP_N = 40;
const spFile = () => { try { return require('path').join(require('electron').app.getPath('userData'), 'preciosteam.json'); } catch { return null; } };
let spDisk = null, spSaveT = null, spPause = 0, spTail = Promise.resolve();
const spIn = new Map();   // (lo que ya se está pidiendo: país:juego → su petición; lo mismo pedido dos veces va una sola vez)
function spLoad() {
  if (spDisk) return spDisk;
  spDisk = { v: {}, cur: {} };
  try {
    const j = JSON.parse(require('fs').readFileSync(spFile(), 'utf8'));
    if (j && j.v && typeof j.v === 'object' && !Array.isArray(j.v)) spDisk.v = j.v;
    if (j && j.cur && typeof j.cur === 'object' && !Array.isArray(j.cur)) spDisk.cur = j.cur;
    if (j && j.opt && typeof j.opt === 'object' && !Array.isArray(j.opt)) spDisk.opt = j.opt;   // (el juego entero: ver spGet)
  } catch {}
  // (un archivo a medio escribir o de otra versión: lo que no se entiende, fuera)
  for (const [k, e] of Object.entries(spDisk.v)) if (!e || !(e.at > 0) || !(['free', 'soon', 'none'].includes(e.s) || (e.p && validCents(e.p.f)))) delete spDisk.v[k];
  return spDisk;
}
function spSave() {
  clearTimeout(spSaveT);
  spSaveT = setTimeout(() => {
    const d = spLoad(), now = Date.now();
    for (const [k, e] of Object.entries(d.v)) if (now - e.at > SP_KEEP) delete d.v[k];
    for (const [k, e] of Object.entries(d.opt || {})) if (!e || !(now - e.at < SP_KEEP)) delete d.opt[k];
    const ks = Object.keys(d.v);
    if (ks.length > SP_MAX) ks.sort((a, b) => d.v[a].at - d.v[b].at).slice(0, ks.length - SP_MAX).forEach(k => delete d.v[k]);
    guarda(spFile(), d);
  }, 1500);
}
// (Steam: «demasiadas peticiones» -429, o 403 cuando se pasa mucho-: se le deja en paz lo que diga, entre 30 s y una hora)
function spOk(r) {
  if (r.status === 429 || r.status === 403) {
    const s = +r.headers.get('retry-after');
    spPause = Date.now() + Math.min(3600, Math.max(30, s > 0 ? s : 120)) * 1000;
    throw new Error('Steam: demasiadas peticiones');
  }
  if (!r.ok) throw new Error(`La tienda respondió ${r.status}`);
}
// Una entrada guardada: p = precio en céntimos (f final, i el de antes, d descuento, c moneda) o s = 'free' (gratis), 'soon' (próximamente)
// o 'none' (Steam no lo vende ahora en tu país)
const validCents = v => /^\d{1,10}$/.test(String(v)) && +v > 0;
function spEntry(po, free, soon, cc) {
  if (po && validCents(po.final)) return { p: { f: +po.final, i: +po.initial || +po.final, d: +po.discount_percent || 0, c: po.currency || spLoad().cur[cc] || null } };
  return { s: free ? 'free' : soon ? 'soon' : 'none' };
}
async function spBatch(ids, cc) {
  if (Date.now() < spPause) throw new Error('Steam: en pausa');
  const d = spLoad();
  try {
    // Dos fuentes independientes. Una caída de appdetails no bloquea GetItems.
    const q = encodeURIComponent(JSON.stringify({ ids: ids.map(a => ({ appid: +a })), context: { language: SL, country_code: cc }, data_request: { include_release: true, include_all_purchase_options: true } }));
    const get = async url => {
      const r = await fetch(url, { signal: AbortSignal.timeout(5500), headers: UA });
      spOk(r);
      return r.json();
    };
    const requests = [
      get(`https://store.steampowered.com/api/appdetails?appids=${ids.join(',')}&filters=price_overview&cc=${cc.toLowerCase()}&l=${SL}`),
      get(`https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${q}`)
    ];
    // GetItems trae también las ediciones. Si da el lote completo y sabemos su
    // moneda podemos pintar sin esperar a una segunda respuesta lenta.
    const all = Promise.allSettled(requests);
    const quick = requests[1].then(data=>{
      const items = data?.response?.store_items;
      if (!Array.isArray(items) || !d.cur[cc]) return all;
      const complete = ids.every(id=>items.some(item=>String(item?.appid || item?.id)===id &&
        (item.success == null || +item.success === 1) && (item.is_free || +item.best_purchase_option?.final_price_in_cents > 0)));
      return complete ? [{},{value:data}] : all;
    },()=>all);
    const [details, browse] = await Promise.race([all,quick]);
    const j = details.value, now = Date.now(), rest = [];
    const items = browse.value?.response?.store_items;
    const L = Array.isArray(items) ? items : [];
    for (const id of ids) {
      const x = j && j[id], po = x && x.success && x.data && x.data.price_overview;
      if (po && validCents(po.final)) { if (po.currency) d.cur[cc] = po.currency; d.v[cc + ':' + id] = { at: now, ...spEntry(po, false, false, cc) }; }
      else rest.push(id);
    }
    // (los que no tienen precio: ¿gratis, próximamente o sin precio? Lo dice la ficha de la tienda; si alguno trae precio aquí y no allí, en
    // la moneda de Steam en tu país -la de los demás-)
    // (13-12-2026, el usuario: «el Hitman sigue saliendo el de 3 euros y es solo la parte 1») price_overview es el de la opción de compra más barata
    // -«HITMAN World of Assassination Part One»-: también los que ya traen precio pasan por GetItems con todas sus opciones (spOptFrom: el del juego
    // entero, el que se llama como él). Una petición más por lote; si no contesta, lo de price_overview, como antes
    let incomplete = false;
    for (const it of L) { try { spOptFrom(it, cc); } catch {} }
    if (!rest.length) return;
    const at = Date.now();
    for (const id of rest) {
      const it = L.find(z => z && String(z.appid || z.id) === String(id)) || null, b = it && it.best_purchase_option;
      const f = validCents(b?.final_price_in_cents) ? +b.final_price_in_cents : NaN, rel = (it && it.release) || {};
      if (!it || (it.success != null && +it.success !== 1) || (!it.is_free && !(f > 0) && !it.is_coming_soon && !rel.is_coming_soon && !j?.[id]?.success)) {
        incomplete = true;
        continue;
      }
      d.v[cc + ':' + id] = { at, ...(it && !it.is_free && f > 0
        ? spEntry({ final: f, initial: +b.original_price_in_cents || f, discount_percent: +b.discount_pct || 0 }, false, false, cc)
        : spEntry(null, !!(it && it.is_free), !!(it && (it.is_coming_soon || rel.is_coming_soon)), cc)) };
    }
    if (incomplete) throw new Error('Precios incompletos');
  } finally { spSave(); }
}
// (de 40 en 40, una petición detrás de otra; lo que ya está pedido se espera, no se vuelve a pedir)
function spWant(ids, cc) {
  const ps = new Set(), mine = [];
  for (const id of ids) { const p = spIn.get(cc + ':' + id); if (p) ps.add(p); else mine.push(id); }
  for (let i = 0; i < mine.length; i += SP_N) {
    const c = mine.slice(i, i + SP_N);
    const p = spTail.then(() => spBatch(c, cc));
    spTail = p.catch(() => {});
    const done = () => { for (const id of c) if (spIn.get(cc + ':' + id) === p) spIn.delete(cc + ':' + id); };
    p.then(done, done);
    for (const id of c) spIn.set(cc + ':' + id, p);
    ps.add(p);
  }
  return Promise.all([...ps]);
}
// Lo guardado → { price: {final, initial, discount, approx} | null, pst } (pst, por qué no hay precio: 'soon' próximamente, 'none' sin
// precio aún, 'off' no se ha podido saber -sin conexión y sin nada guardado-, 'wait' aún llegando). old: de antes, sin poder ponerlo al día
function spView(e, old) {
  const o = old ? { old: true, at: e.at } : {};
  if (e.s === 'free') return { price: { final: 0, initial: 0, discount: 0, approx: false }, pst: null, ...o };
  if (e.s) return { price: null, pst: e.s, ...o };
  const cur = region.currency(), c = e.p.c || cur, f = eur(e.p.f, c);
  if (f == null) return { price: null, pst: 'off', ...o };
  return { price: { final: f, initial: eur(e.p.i, c), discount: e.p.d || 0, approx: c !== cur }, pst: null, ...o };
}
// (lo guardado, sin pedir nada)
function spSaved(ids) {
  const cc = region.cc(), d = spLoad(), out = {};
  for (const id of ids) { const e = spGet(cc, id); if (e) out[id] = spView(e, Date.now() - e.at > SP_FRESH); }
  return out;
}
// ---- el juego entero, no la parte más barata ----
// (13-12-2026, el usuario: «Hitman World of Assassination por ejemplo tiene en Steam por 3 euros la parte 1 pero pone que todo el juego son 3 euros en
// la tienda y está mal») el precio de un juego de Steam (price_overview de appdetails y best_purchase_option de IStoreBrowseService) es el de su
// opción de compra más barata, y en los juegos que venden por partes, ediciones o lotes esa puede ser otra cosa: «HITMAN World of Assassination
// Part One» a 2,99 € cuando «HITMAN World of Assassination» cuesta 69,99 €. Si entre sus opciones de compra (sin contar lotes ni DLC) hay una que se
// llama igual que el juego y no es la más barata, el precio es el suyo. Se apunta qué precio es el de la más barata (b) y cuál el del juego, y se
// cambia al leerlo (spGet): así vale para lo que llegue por appdetails, que no trae las opciones (opt, en preciosteam.json con lo demás)
const optName = s => normT(String(s || '').replace(/<[^>]*>/g, ' ').replace(/\s+-\s+[^-]*$/, ''));
function spOptPut(cc, appid, best, own) {
  const d = spLoad(), k = cc + ':' + appid;
  d.opt = d.opt && typeof d.opt === 'object' && !Array.isArray(d.opt) ? d.opt : {};
  if (own && isFinite(best) && isFinite(own.f) && own.f !== best) d.opt[k] = { at: Date.now(), b: +best, f: +own.f, i: +own.i || +own.f, d: +own.d || 0 };
  else delete d.opt[k];
}
// (de IStoreBrowseService/GetItems con include_all_purchase_options: lo de las filas -itemInfo-)
function spOptFrom(it, cc) {
  const b = it && it.best_purchase_option, id = it && (it.appid || it.id);
  if (!id || !b || !Array.isArray(it.purchase_options) || it.is_free) return;
  const own = it.purchase_options.find(o => o && o.packageid && !o.bundleid && optName(o.purchase_option_name) === normT(it.name) && +o.final_price_in_cents > 0);
  spOptPut(cc, id, +b.final_price_in_cents, own && { f: +own.final_price_in_cents, i: +own.original_price_in_cents || +own.final_price_in_cents, d: +own.discount_pct || 0 });
}
// (de appdetails con package_groups: la ficha) → el price_overview del juego entero
function spOptPo(x, po) {
  if (!x || !po || !isFinite(po.final)) return po;
  const subs = ((x.package_groups || []).find(g => g && g.name === 'default') || {}).subs || [];
  const own = subs.find(s => s && optName(s.option_text) === normT(x.name) && +s.price_in_cents_with_discount > 0 && !s.is_free_license);
  if (!own || +own.price_in_cents_with_discount === +po.final) { spOptPut(region.cc(), x.steam_appid, NaN, null); return po; }
  const f = +own.price_in_cents_with_discount, pct = +((String(own.percent_savings_text || '').match(/(\d{1,2})\s*%/) || [])[1] || own.percent_savings || 0);
  const i = pct > 0 && pct < 100 ? Math.round(f / (1 - pct / 100)) : f;
  spOptPut(region.cc(), x.steam_appid, +po.final, { f, i, d: pct });
  return { ...po, final: f, initial: i, discount_percent: pct };
}
// Lo guardado de un juego, con el precio del juego entero si su opción más barata es otra cosa
function spGet(cc, id) {
  const d = spLoad(), e = d.v[cc + ':' + id], o = d.opt && d.opt[cc + ':' + id];
  return e && e.p && o && e.p.f === o.b ? { ...e, p: { ...e.p, f: o.f, i: o.i, d: o.d } } : e;
}
// Los precios de Steam de esos juegos: { id: { price, pst, old } }. wait: como mucho esos ms (lo que no ha llegado sale como 'wait' y la
// app lo vuelve a pedir: ver storePrices en main.js)
async function prices(ids, wait) {
  const cc = region.cc(), d = spLoad(), now = Date.now();
  ids = [...new Set((ids || []).map(String).filter(x => /^\d{1,10}$/.test(x)))].slice(0, 200);
  const need = ids.filter(id => { const e = d.v[cc + ':' + id]; return !e || now - e.at > SP_FRESH; });
  let failed = false;
  if (need.length) {
    const p = spWant(need, cc).catch(() => { failed = true; });
    await (wait > 0 ? within(p, wait) : p);
  }
  // (el cambio de moneda solo hace falta si Steam cobra en otra en tu país)
  if (ids.some(id => { const e = d.v[cc + ':' + id]; return e && e.p && e.p.c && e.p.c !== region.currency(); })) await money.load().catch(() => {});
  const out = {};
  // (retry: no ha contestado -o está en pausa por un 429-: cuándo se puede volver a pedir; la app lo vuelve a pedir sola: priceAgain en app.js)
  for (const id of ids) { const e = spGet(cc, id); out[id] = e ? spView(e, Date.now() - e.at > SP_FRESH) : { price: null, pst: failed ? 'off' : 'wait', ...(failed ? { retry: Math.max(0, spPause - Date.now()) } : {}) }; }
  return out;
}
// (la ficha de un juego trae su precio de Steam: se guarda también, para que la fila y la ficha digan lo mismo)
function spKeep(appid, po, free, soon) {
  const d = spLoad(), cc = region.cc();
  if (po && po.currency) d.cur[cc] = po.currency;
  d.v[cc + ':' + appid] = { at: Date.now(), ...spEntry(po, free, soon, cc) };
  spSave();
}
// Pone a cada juego de la lista su precio; a los que no tienen, por qué (pst)
function withPrices(list, pr) {
  for (const it of list) {
    const v = pr && pr[it.id];
    if (!v) continue;
    if (v.price) { it.price = v.price; delete it.pst; } else if (!it.price) it.pst = v.pst;
  }
  return list;
}

// ---------- sin conexión: la última lista de cada sección de la Tienda ----------
// (10-12-2026; la app tiene que poder usarse sin internet) la primera página de cada sección (la de Steam y las de las tiendas de consola,
// Epic y GOG) se guarda en disco (tienda.json) con sus precios: sin conexión sale esa, con su fecha, en vez de «Sin conexión». Hasta 14 días
const OFF_KEEP = 14 * 86400e3;
const offFile = () => { try { return require('path').join(require('electron').app.getPath('userData'), 'tienda.json'); } catch { return null; } };
let offDisk = null, offSaveT = null;
function offLoad() {
  if (offDisk) return offDisk;
  offDisk = {};
  try { const j = JSON.parse(require('fs').readFileSync(offFile(), 'utf8')); if (j && typeof j === 'object' && !Array.isArray(j)) offDisk = j; } catch {}
  for (const [k, e] of Object.entries(offDisk)) if (!e || !(e.at > 0) || !Array.isArray(e.items) || Date.now() - e.at > OFF_KEEP) delete offDisk[k];
  return offDisk;
}
function offPut(k, items) {
  const d = offLoad();
  d[region.cc() + ':' + k] = { at: Date.now(), l: SL, items: items.slice(0, 40) };
  clearTimeout(offSaveT);
  offSaveT = setTimeout(() => guarda(offFile(), offLoad()), 1500);
}
// (la lista guardada, como nueva: stale y when -de cuándo es; «at» no, que en una lista es Array.prototype.at- para que la Tienda lo diga)
function offGet(k) {
  const e = offLoad()[region.cc() + ':' + k];
  if (!e || Date.now() - e.at > OFF_KEEP) return null;
  const v = e.items.map(x => ({ ...x }));
  v.stale = true; v.when = e.at;
  return v;
}
// (12-12-2026, el usuario: «mejora lo rápido que cargan las cosas en la tienda y se ven los precios») la lista guardada de una sección, sin pedir
// nada: la Tienda la enseña al momento, también con conexión, mientras llega la de ahora → { items, at } o null. k: populares, ofertas… (Steam) o
// la de una consola, Epic y GOG. En otro idioma que el de ahora, no (los nombres saldrían en el de antes)
function savedSec(k) {
  const st = !!(SECTIONS[k] || GENRES[k]), key = (st ? 's:' : 'c:') + k, o = offGet(key);
  if (!o || !o.length || (offLoad()[region.cc() + ':' + key].l || SL) !== SL) return null;
  return { items: st ? withPrices(o, spSaved(o.map(x => x.id))) : o, at: o.when };
}

async function featured(kind) {
  const f = await cached('featured:' + region.cc(), 15 * 60e3, () => j(`https://store.steampowered.com/api/featuredcategories?cc=${region.cc()}&l=${SL}`));
  const list = (f[kind] && f[kind].items) || [];
  const seen = new Set();
  return list.filter(x => x.type === 0 && !NOT_GAMES.test(x.name) && !seen.has(x.id) && seen.add(x.id))
    .map(x => item(x.id, x.name, { final: eur(x.final_price, x.currency), initial: eur(x.original_price, x.currency), discount: x.discount_percent || 0, approx: !!x.currency && x.currency !== region.currency() }));
}

// Secciones: populares, ofertas, novedades o un género (etiqueta de Steam). Solo juegos (category1=998).
const SECTIONS = { populares: 'filter=topsellers', ofertas: 'specials=1&filter=topsellers', novedades: 'filter=popularnew' };
// (el usuario: "scroll infinito, como en Steam") start: desde qué puesto de la lista; cada página, 40 juegos más
async function genre(g, start = 0) {
  const q = SECTIONS[g] || (GENRES[g] ? `tags=${GENRES[g]}&filter=topsellers` : null);
  if (!q) return [];
  start = Math.max(0, Math.min(2000, +start || 0));
  let r;
  try { r = await cached('genre:' + g + ':' + start, 30 * 60e3, () => j(`https://store.steampowered.com/search/results/?query&start=${start}&count=40&${q}&category1=998&json=1&cc=${region.cc()}&l=${SL}`)); }
  catch (e) {
    // (sin conexión: la última lista guardada de esa sección, con los últimos precios que había)
    const o = start ? null : offGet('s:' + g);
    if (o) return withPrices(o, await prices(o.map(x => x.id), 1500));
    throw e;
  }
  const out = [];
  for (const x of r.items || []) {
    const m = String(x.logo || '').match(/\/apps\/(\d+)\//);
    if (m && !NOT_GAMES.test(x.name)) out.push(item(m[1], x.name, null));
  }
  // (10-12-2026) los precios (la búsqueda de Steam no los trae), a la vez que las portadas; lo que no llegue sale como «buscando precio» y la app
  // lo pide otra vez. (12-12-2026) como mucho 0,7 s -eran 4-: la fila sale ya y los precios se ponen al llegar
  const pr = prices(out.map(x => x.id), 700);
  await itemInfo(out, 1500);
  withPrices(out, await pr);
  if (!start && out.length) offPut('s:' + g, out);
  return out;
}

// ---------- Chollazos de claves: el catálogo con el que se comparan (13-12-2026) ----------
// (el usuario: «en Chollazos de claves solo salen 4 juegos… compara todo el catálogo de claves que tenemos, no solo los juegos ya cargados») antes
// solo se miraban los juegos de las filas ya abiertas (unos 120). Ahora, los DP_N más vendidos de Steam (su búsqueda, de 100 en 100: DP_N / 100
// peticiones, una detrás de otra), con su precio de Steam (prices, de 200 en 200) y lo que tienen en las webs de claves (keyBatch, el servidor de
// 40 en 40, con la comprobación estricta de Key4Games). La lista se guarda en disco (tienda.json, 'kd:pool'): sale al instante, también sin
// conexión, y se rehace cada DP_FRESH. → [item] con price
const DP_N = 1500, DP_FRESH = 12 * 3600e3, DP_KEEP = 14 * 86400e3;
const dpFile = () => { try { return require('path').join(require('electron').app.getPath('userData'), 'chollos.json'); } catch { return null; } };
let dpRun = null, dpDisk = null;
const dpLoad = () => { if (!dpDisk) { try { dpDisk = JSON.parse(require('fs').readFileSync(dpFile(), 'utf8')); } catch {} if (!dpDisk || typeof dpDisk !== 'object' || Array.isArray(dpDisk)) dpDisk = {}; } return dpDisk; };
// (lo guardado de tu país -los juegos con sus precios de Steam de entonces-; at: de cuándo es)
function dpSaved(cc) {
  const e = dpLoad()[cc];
  if (!e || !Array.isArray(e.items) || Date.now() - e.at > DP_KEEP) return null;
  const v = e.items.map(x => item(x.id, x.title, x.price || null, x.year ? { year: x.year } : {}));
  v.when = e.at;
  return v;
}
function dealPool(force) {
  const cc = region.cc(), saved = dpSaved(cc);
  if (!force && saved && Date.now() - saved.when < DP_FRESH) return Promise.resolve(saved);
  if (dpRun) return dpRun;
  dpRun = (async () => {
    const out = [], seen = new Set();
    // (14-12-2026, el usuario: «en Chollazos solo salen 2 juegos») la primera vez tardaba un minuto en tener algo: 15 páginas de la búsqueda y luego el
    // precio de Steam de 1.500 juegos, de 40 en 40 y uno detrás de otro. Ahora cada página trae ya su precio (la misma búsqueda con infinite=1: el
    // trozo de la lista de la tienda, con data-price-final y el descuento) y van de 3 en 3; solo los que no lo traen se piden aparte
    const page = start => cached('dp2:' + cc + ':' + start, DP_FRESH, () => j(`https://store.steampowered.com/search/results/?query&start=${start}&count=100&filter=topsellers&category1=998&infinite=1&cc=${cc}&l=${SL}`)).catch(() => null);
    const starts = []; for (let st = 0; st < DP_N; st += 100) starts.push(st);
    const pages = [];
    for (let i = 0; i < starts.length; i += 3) { const got = await Promise.all(starts.slice(i, i + 3).map(page)); pages.push(...got); if (got.some(r => !r || !r.results_html)) break; }
    // (el precio de la lista, en la moneda en que Steam cobra en tu país: solo si es la tuya -lo sabido de antes, preciosteam.json-; si no, aparte)
    const sameCur = (spLoad().cur[cc] || region.currency()) === region.currency();
    for (const r of pages) {
      if (!r || typeof r.results_html !== 'string') continue;
      for (const row of r.results_html.split('<a href=').slice(1)) {
        const id = (row.match(/data-ds-appid="(\d{1,10})"/) || [])[1], name = plain((row.match(/<span class="title">([^<]{1,200})<\/span>/) || [])[1] || '');
        if (!id || !name || seen.has(id) || NOT_GAMES.test(name)) continue;
        seen.add(id);
        const ft = (row.match(/discount_final_price[^>]*>([^<]*)</) || [])[1] || '', cents = +((row.match(/data-price-final="(\d+)"/) || [])[1]), dc = +((row.match(/data-discount="(\d+)"/) || [])[1]) || 0;
        const pr = sameCur && /\d/.test(ft) && cents > 0 ? { final: eur(cents), initial: eur(dc > 0 && dc < 100 ? Math.round(cents / (1 - dc / 100)) : cents), discount: dc, approx: false } : null;
        out.push(item(id, name, pr));
      }
    }
    if (!out.length) return saved || [];
    const miss = out.filter(x => !x.price);
    for (let i = 0; i < miss.length; i += 200) withPrices(miss.slice(i, i + 200), await prices(miss.slice(i, i + 200).map(x => x.id)).catch(() => null));
    for (const x of out) { const f = imgCache.get(SL + ':' + x.id); if (f && f.year) x.year = f.year; }
    dpLoad()[cc] = { at: Date.now(), items: out.map(x => ({ id: x.id, title: x.title, price: x.price || null, year: x.year || 0 })) };
    guarda(dpFile(), dpDisk);
    out.when = Date.now();
    return out;
  })().finally(() => { dpRun = null; });
  return dpRun;
}
dealPool.saved = () => dpSaved(region.cc()) || [];

// La portada, el fondo, la descripción y el año de los juegos de una fila, de una vez: una petición a la API de la tienda de Steam por cada 40
// (12-12-2026, el usuario: «mejora lo rápido que cargan las cosas en la tienda») antes, una comprobación por portada -40 por fila, y otra petición por
// cada una que no estaba en su sitio- antes de enseñar la lista: más de un segundo. Los juegos nuevos guardan cada imagen en una ruta con un código
// propio, que es la que da esta API (el usuario: "juegos cuyas portadas son más grandes que la cuadrícula", p. ej. Resident Evil Requiem); la
// imagen ancha, solo si no tiene la vertical. wait: como mucho esos ms (si no llega, la portada de siempre; la que falle, la Tienda la busca)
const imgCache = new Map();
const plain = t => String(t || '').replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
async function itemInfo(list, wait) {
  const K = id => SL + ':' + id, need = list.filter(x => !imgCache.has(K(x.id))).map(x => x.id), ps = [];
  for (let i = 0; i < need.length; i += 40) ps.push((async ids => {
    const q = encodeURIComponent(JSON.stringify({ ids: ids.map(a => ({ appid: +a })), context: { language: SL, country_code: region.cc() }, data_request: { include_assets: true, include_basic_info: true, include_release: true, include_all_purchase_options: true } }));
    const r = await j(`https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${q}`);
    for (const it of (r && r.response && r.response.store_items) || []) {
      const a = (it && it.assets) || {}, fix = {}, A = f => a.asset_url_format && a[f] ? 'https://shared.akamai.steamstatic.com/store_item_assets/' + a.asset_url_format.replace('${FILENAME}', a[f]) : null;
      if (A('library_capsule')) { fix.tile = A('library_capsule'); fix.tile2 = A('library_capsule_2x') || undefined; if (A('library_hero')) fix.hero = A('library_hero'); }   // (tile2: al doble, para las pantallas que la aprovechan)
      else if (A('header')) { fix.tile = A('header'); fix.hero = A('library_hero') || A('header'); fix.wideArt = true; }
      const de = plain(it && it.basic_info && it.basic_info.short_description), y = it && it.release && it.release.steam_release_date;
      if (de) fix.desc = de;
      if (y > 0) fix.year = new Date(y * 1000).getFullYear();
      spOptFrom(it, region.cc());
      imgCache.set(K(it.appid || it.id), fix);
    }
  })(need.slice(i, i + 40)).catch(() => {}));
  if (ps.length) await within(Promise.all(ps), wait);
  for (const it of list) Object.assign(it, imgCache.get(K(it.id)));
  return list;
}

async function search(term) {
  const r = await j(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(term)}&l=${SL}&cc=${region.cc()}`);
  // (10-12-2026) con su descuento (antes salía siempre 0 aunque estuviera rebajado); los que la búsqueda trae sin precio (gratis,
  // próximamente…), de la API de la tienda, como las filas
  const out = (r.items || []).filter(x => x.type === 'app').map(x => {
    const p = x.price && isFinite(x.price.final) ? x.price : null, ini = p ? +p.initial || +p.final : 0;
    return item(x.id, x.name, p ? { final: eur(p.final, p.currency), initial: eur(ini, p.currency), discount: ini > p.final ? Math.round((1 - p.final / ini) * 100) : 0, approx: !!p.currency && p.currency !== region.currency() } : null);
  });
  const miss = out.filter(x => !x.price).map(x => x.id);
  const pr = miss.length ? prices(miss, 1500) : null;
  await itemInfo(out, 1500);
  if (pr) withPrices(out, await pr);
  return out;
}

// Ficha: descripción, géneros y precio en euros de Steam + precios de otras tiendas.
// (el usuario: "¿se puede hacer que carguen antes los precios?") Steam, las demás tiendas (el servidor de Playnido) y GOG a la vez (antes,
// uno detrás de otro); GOG, con el nombre que ya trae la fila (hint), sin esperar a la ficha de Steam
// (el usuario: «hay veces que la tienda se buguea y en algunos juegos no pone precios de nada») la ficha esperaba sin límite a las demás
// tiendas (en su cola) y a GOG: ahora, como mucho WAIT desde que se pide. Lo que no ha llegado a tiempo sale marcado (pending) y Playnido lo vuelve a
// pedir enseguida (para entonces ya estará guardado). Si Steam no contesta, sale a medias (partial) y se vuelve a pedir pronto
const WAIT = 5000;
const within = (p, ms) => Promise.race([p, new Promise(r => setTimeout(r, Math.max(0, ms)))]);   // (undefined: aún no ha llegado)
// La ficha de Steam (nombre, descripción, géneros, fecha y precio), media hora; si no contesta, no se guarda
const steamInfo = appid => cached('st:' + appid, 30 * 60e3, async () => {
  const d = (await j(`https://store.steampowered.com/api/appdetails?appids=${appid}&cc=${region.cc().toLowerCase()}&l=${SL}&filters=basic,price_overview,genres,release_date,package_groups,metacritic`))[appid];
  if (d && d.success && d.data) mcPut(appid, d.data.metacritic);
  return d && d.success ? d.data : null;
});
// ---------- la nota de Metacritic (13-12-2026; 14-12-2026: en todos los juegos posibles) ----------
// (el usuario: «añade en la biblioteca, en filtros, ordenar por nota de Metacritic, y en la tienda también»; 14-12-2026: «muy pocos juegos llevan la
// nota de Metacritic, deberían llevarla todos») Solo la nota de Metacritic y nunca leída de metacritic.com. De dónde sale, en este orden:
//  1) la ficha de Steam (appdetails: metacritic.score, que Steam publica con el permiso de Metacritic). Una ficha cada 1,5 s: Steam deja unas 200
//     cada 5 minutos y no deja pedir varias a la vez con ese dato;
//  2) RAWG (api.rawg.io, su campo metacritic), a través del servidor de Playnido (/v1/mc: la clave está allí y lo que contesta queda guardado para
//     todos). Para no gastar su cupo gratuito (20.000 al mes) solo se le pregunta por los que ni Steam ni Wikidata saben. Con su atribución («Datos
//     de RAWG», con enlace) donde sale una nota suya;
//  3) Wikidata (CC0): la propiedad «review score» (P444) dada por Metacritic (P447 = Q150248). Todas de una vez, dentro de la app (lib/wdmc.js:
//     al momento y sin conexión; se ponen al día solas una vez por semana). A Steam solo se le pregunta por los que Wikidata no tiene;
//  4) (14-12-2026, «sigue habiendo bastantes juegos sin nota») la que cita el artículo del juego en la Wikipedia en inglés (lib/wpmc.js), para lo que
//     ninguno de los otros sabe: los de Steam sin nota en su ficha, y los de Epic, GOG y consola por su nombre. Por lotes y despacio.
// Estricto: el mismo juego (su número de Steam o, sin él, el mismo nombre palabra por palabra, el mismo año si se sabe y la misma plataforma: la nota
// de un juego de PS5 es la de PS5; si hay más de uno que vale, ninguno). Todo guardado 30 días en este PC (metacritic.json: sin conexión también;
// lo que ninguno sabe, 7 días). Lo de toda la biblioteca y lo de la Tienda se pide nada más arrancar (main.js), primero lo que se ve (front)
const MC_KEEP = 30 * 86400e3, MC_NONE = 7 * 86400e3, MC_OFF = 86400e3;
const mcFile = () => { try { return require('path').join(require('electron').app.getPath('userData'), 'metacritic.json'); } catch { return null; } };
let mcDisk = null, mcSaveT = null, mcQ = [], mcRun = false, mcCb = null;
const rgQ = [], mcIt = new Map();   // (la cola de RAWG; mcIt: id -> { t, y } de lo pedido)
const wdmc = require('./wdmc');
let rgRun = false, wdRef = false, wpRun = false;
let rawRetry = 0, appRetry = 0, wpPending = false;
const wpmc = require('./wpmc'), wpQ = [];
const pcmc = require('./pcmc'), pcQueue = new Map();
let pcRunning = false, pcRetry = 0;
const pcKey = id => 'pcgw:' + (mcParse(id)?.tk || id);
const mcAskedT = new Set();   // (los 't:' pedidos: su nombre ya va en el id)
function mcLoad() {
  if (mcDisk) return mcDisk;
  mcDisk = {};
  try { const o = JSON.parse(require('fs').readFileSync(mcFile(), 'utf8')); if (o && typeof o === 'object' && !Array.isArray(o)) mcDisk = o; } catch {}
  return mcDisk;
}
const mcOk = v => Number.isInteger(+v) && +v > 0 && +v <= 100 && v !== null && v !== '';
// (14-12-2026: como mucho cada 2 s, no «2 s después de la última»: con la cola de Steam -una cada 1,5 s- no se guardaba hasta acabar)
const mcPut0 = () => { if (!mcSaveT) mcSaveT = setTimeout(() => { mcSaveT = null; guarda(mcFile(), mcLoad()); }, 2000); };
function mcPut(appid, m) { mcLoad()[String(appid)] = { s: m && mcOk(m.score) ? +m.score : null, at: Date.now() }; mcPut0(); }
const mcSet = (k, s) => { mcLoad()[k] = { s: mcOk(s) ? +s : null, at: Date.now() }; mcPut0(); };
const mcFresh = e => !!e && Date.now() - e.at < (e.s ? MC_KEEP : MC_NONE);
const baseTitle = require('../renderer/game-title');
const mcLinks = new Map();
// Notas verificadas por plataforma que no figuran en las tablas de Wikipedia.
// Nunca guardar una referencia de consola como si fuese una respuesta de Steam.
const platformRows = require('../assets/metacritic-platforms.json');
const bySteam = new Map(platformRows.filter(row => row.steam).map(row => [row.steam,row]));
const byTitle = new Map(platformRows.flatMap(row =>
  [row.title,...(row.aliases || [])].map(title=>[wdmc.norm(title),row])));
function platformRow(id, x) {
  const row = x ? byTitle.get(x.tk === 'resident evil 4 ultimate hd edition' ? 'resident evil 4 2005' : x.tk) : bySteam.get(String(id)) || byTitle.get(mcN(mcIt.get(id)?.t));
  if (!x && row?.steam && String(row.steam) !== String(id)) return null;
  return row;
}
function platformScore(id, x, fallback) {
  const row=platformRow(id,x);
  if (!row) return null;
  const p = x?.gen && row.scores[x.gen] ? x.gen : x?.p || 'pc';
  const hit = fallback ? Object.entries(row.scores).find(([key]) => key !== p)?.[1] : row.scores[p];
  return hit && mcOk(hit.score) ? {s:hit.score, f:'ref:' + hit.platform} : null;
}
const mcN = wdmc.norm;   // (el mismo nombre normalizado que las de Wikidata)
// los ids: el número de Steam, o 't:<nombre>' (juegos de Epic, GOG, Xbox PC…) y 't:<nombre>@ps|xbox|switch' (de consola)
const mcParse = id => {
  const m = /^t:(.{1,120}?)(?:@(ps|ps4|ps5|xbox|switch|switch2))?$/.exec(String(id));
  if(!m) return null;
  const t=baseTitle(m[1]), gen=m[2];
  return {tk:mcN(t),t,gen,p:({ps4:'ps',ps5:'ps',switch2:'switch'})[gen] || gen || 'pc'};
};
const mcTk = id => { const x = mcParse(id); return x ? x.tk : null; };
// Lo que se sabe de un id: { s, f (steam | rawg | wikidata) } con nota, { s: null } si ninguno la tiene, o null si aún falta alguno por contestar
function mcVal(id) {
  const d = mcLoad(), x = mcParse(id), it = mcIt.get(id) || {};
  let app = x ? null : id, steamDone = true, st = null;
  if (x?.p && x.p !== 'pc') {
    const exact=platformScore(id,x,false);
    if (exact) return exact;
  }
  if (x && wpmc.local().n.get(x.tk)?.length > 1) {
    // Una coincidencia de Steam guardada solo por nombre puede ser de otro año.
    const s = wpmc.localName(x.t, x.p, it.y);
    return {s, f:'wikipedia'};
  }
  if (x && x.p === 'pc') {   // (el de Steam que se llama exactamente igual: mcTwin)
    const m = d['t:' + x.tk];
    if (!m || Date.now() - m.at >= (m.app ? MC_KEEP : MC_NONE)) steamDone = false; else app = m.app || null;
  }
  if (app) { const e = d[app]; if (!mcFresh(e)) steamDone = false; else st = e.s; }
  // La edición comprobada prevalece sobre una vinculación antigua por nombre.
  const exactPC = (!x || x.p === 'pc') && wpmc.pcEdition(x ? null : id, x?.t || it.t);
  if (exactPC) return {s:exactPC,f:'pcgamingwiki'};
  if (st) return { s: st, f: 'steam' };
  const verified = platformScore(id,x,false);
  if (verified) return verified;
  const edition = (!x || x.p === 'pc') && wpmc.pcEdition(app,x?.t || it.t);
  if (edition) return {s:edition,f:'pcgamingwiki'};
  const wl = mcWpL(id);
  if (wl) {
    const title = x?.t || it.t;
    const base = title && wpmc.stripEd(title);
    const inherited = base && base !== mcN(title) && !wpmc.local().n.has(mcN(title)) &&
      wl === wpmc.localName(base, x?.p || 'pc', it.y);
    return { s: wl, f: inherited ? 'original' : 'wikipedia' };
  }
  const ws = mcWd(id);
  const t = x ? x.t : it.t, p = x ? x.p : 'pc', rk = t ? 'r:' + mcN(t) + '|' + (it.y || '') + '|' + p : null, r = rk ? d[rk] : null;
  if (ws) return { s: ws, f: 'wikidata' };
  const w = d[wpKey(id)];
  if (w && w.s && Date.now() - w.at < MC_KEEP) return { s: w.s, f: 'wikipedia' };
  const pc = p === 'pc' && d[pcKey(id)];
  if (pc && mcOk(pc.s) && Date.now() - pc.at < MC_KEEP) return { s: pc.s, f: 'pcgamingwiki' };
  // RAWG devuelve una nota global, aunque la consulta filtre por plataforma.
  if (r && mcOk(r.s) && Date.now() - r.at < MC_KEEP && !(wpmc.local().n.get(mcN(t))?.length > 1)) return {s:r.s, f:'rawg'};
  const rOff = d['r:off'] && Date.now() - d['r:off'].at < MC_OFF;
  const rDone = !rk || rOff || (r && Date.now() - r.at < MC_NONE);
  const wDone = wpDone(id);
  return (steamDone || mcSkip(id)) && rDone && wDone ? { s: null } : null;
}
// la de la Wikipedia (lib/wpmc.js): por el número de Steam, o por el nombre y la plataforma
const wpKey = id => { const x = mcParse(id); return x ? 'wp:' + x.tk + '@' + x.p : 'wp:' + id; };
// (lo que el archivo de la app ya sabe -el artículo está y no da nota para eso-: no se pregunta otra vez)
const wpKnown = id => { const x = mcParse(id), it = mcIt.get(id) || {}; return x ? wpmc.localName(x.t, x.p) !== undefined : wpmc.localApp(id, it.t) !== undefined || (!!it.t && wpmc.localName(it.t, 'pc', +it.y || 0) !== undefined); };
const wpDone = id => { const d = mcLoad(), w = d[wpKey(id)]; return wpKnown(id) || (!!w && Date.now() - w.at < (w.s ? MC_KEEP : MC_NONE)) || (!!d['wp:off'] && Date.now() - d['wp:off'].at < 3600e3); };
// la de la Wikipedia que va dentro de la app (assets/metacritic-wp.json): por el número de Steam (el suyo o el del que se llama igual) o por el nombre
function mcWpL(id) {
  const x = mcParse(id), it = mcIt.get(id) || {};
  if (!x) { const a = wpmc.localApp(id, it.t); return a !== undefined ? a : it.t ? wpmc.localName(it.t, 'pc', +it.y || 0) || null : null; }
  const m = x.p === 'pc' ? mcLoad()['t:' + x.tk] : null;
  if (m && m.app) { const a = wpmc.localApp(m.app, x.t); if (a) return a; }
  return wpmc.localName(x.t, x.p) || null;
}
// la de Wikidata (lib/wdmc.js): por el número de Steam (el suyo o el del que se llama igual) o por el nombre, el año y la plataforma
function mcWd(id) {
  const x = mcParse(id), it = mcIt.get(id) || {};
  if (!x) return wdmc.lookupApp(id) || (it.t ? wdmc.lookupName(mcN(it.t), it.y, 'pc') : null);
  const m = x.p === 'pc' ? mcLoad()['t:' + x.tk] : null;
  // (14-12-2026: y sin el nombre de la edición de la tienda -«… Game of the Year Edition», «… Nintendo Switch 2 Edition»-)
  const se = wpmc.stripEd(x.t);
  return (m && m.app ? wdmc.lookupApp(m.app) : null) || wdmc.lookupName(x.tk, '', x.p) || (se && se !== x.tk ? wdmc.lookupName(se, '', x.p) : null);
}
// (a Steam no se le pregunta por lo que ya da Wikidata, ni por los de consola: la nota de un juego de PS5 no es la de su ficha de PC)
const mcSkip = id => { const x = mcParse(id); return (!!x && x.p !== 'pc') || !!mcWd(id) || (!!x && !!mcWpL(id)); };
// ids (o { id, t: nombre, y: año, p }) -> { id: nota | null } de lo que se sabe y, en __f, de dónde es cada nota; ask: lo que falta, a las colas
function mcDisplay(id, score) {
  if (score?.s) return score;
  const x = mcParse(id);
  if (id === '1295510' || (x?.p === 'pc' && /^(dragon quest 11|dq ?11) ?s\b/.test(wpmc.norm(x.t)))) {
    const s = wpmc.localName(x?.t || 'Dragon Quest XI S','switch');
    if (s) return {s, f:'ref:Switch'};
  }
  if (x && wpmc.local().n.get(x.tk)?.length > 1) return score;
  const alternate = platformScore(id,x,true);
  if (alternate) return alternate;
  // Enhanced no tiene una fila de PC independiente en la tabla de GTA V.
  if (id === '3240220' || (x?.p === 'pc' && /^(?:grand theft auto v|gta 5|gta v) enhanced$/.test(x.tk))) {
    const base = mcVal('271590');
    if (base?.s) return {s:base.s, f:'original'};
  }
  const original = wpmc.originalScore(x ? null : id, x ? x.t : mcIt.get(id)?.t, x ? x.p : 'pc');
  if (original) return { s: original, f: 'original' };
  const title = x?.t || mcIt.get(id)?.t;
  if (!title || /\+|\b(dlc|season pass|upgrade pack|expansion pass)\b/i.test(title)) return score;
  const tk = mcN(title), p = x?.p || 'pc';
  const base = wpmc.editionTitle(title);
  const db = wpmc.local(), exact = db.n.get(wpmc.norm(title));
  const related = !exact && mcN(base) !== tk && !(db.n.get(wpmc.norm(base))?.length > 1);
  if (related) {
    const native = mcVal('t:' + base + (p === 'pc' ? '' : '@' + p));
    if (native?.s) return {s:native.s, f:'original'};
    if (p !== 'pc') {
      const pcBase = mcVal('t:' + base);
      if (pcBase?.s) return {s:pcBase.s, f:'ref:PC'};
    }
  }
  const pc = p === 'pc' ? null : mcVal('t:' + title);
  if (pc?.s) return { s: pc.s, f: 'ref:PC' };
  const linked = mcLinks.get(tk);
  if (linked && p !== 'pc') {
    const apps = [...linked].filter(k => /^\d+$/.test(k));
    if (apps.length === 1) {
      const steam = mcVal(apps[0]);
      if (steam?.s) return { s: steam.s, f: 'ref:PC' };
    }
  }
  // Copia para uso sin conexión de https://www.pcgamingwiki.com/wiki/Red_Dead_Redemption
  if (tk === 'red dead redemption' && (x || id === '2668510'))
    return { s: 83, f: p === 'pc' ? 'pcgamingwiki' : 'ref:PC' };
  const matches = exact || (related && db.n.get(wpmc.norm(base)));
  if (matches?.length > 1 || wpmc.extraContent(title)) return score;
  const info = matches?.length === 1 ? wpmc.infoOf(db.g[matches[0]]) : null;
  for (const [platform, label] of [['pc','PC'], ['ps','PS'], ['xbox','Xbox'], ['switch','Switch']]) {
    if (platform === p) continue;
    const s = wpmc.pick(info, platform);
    if (s) return { s, f: 'ref:' + label };
    // Buscar también fuera del índice local, sin reutilizar otra referencia.
    if (platform !== 'pc') {
      const cached = mcLoad()['wp:' + tk + '@' + platform];
      const other = wdmc.lookupName(tk,'',platform,true) ||
        (mcOk(cached?.s) && Date.now()-cached.at < MC_KEEP ? cached.s : null);
      if (other) return {s:other, f:'ref:' + label};
    }
  }
  if (info?.l.length === 1 && !info.l[0].p) return {s:info.l[0].s, f:'general'};
  return score;
}
function mcScores(list, ask, front) {
  const out = {}, f = {}, platforms = {}, addS = [], seen = new Set();
  if (ask && !wdRef) { wdRef = true; setTimeout(() => wdmc.refresh().then(ok => { if (ok) mcTell([...mcIt.keys(), ...mcAskedT]); }).catch(() => {}), 90e3); }
  const todo = (list || []).slice(0, 5000);
  for (const raw of todo) {
    const o = raw && typeof raw === 'object' ? raw : { id: raw }, id = String(o.id || '');
    if (!(/^\d{1,10}$/.test(id) || mcParse(id)) || seen.has(id)) continue;
    seen.add(id);
    if (mcParse(id) && /^(19[7-9]\d|20[0-4]\d)$/.test(String(o.y))) mcIt.set(id, {y:String(o.y)});
    if (o.t && !mcParse(id)) mcIt.set(id, { t: baseTitle(o.t).slice(0, 120), y: /^(19[7-9]\d|20[0-4]\d)$/.test(String(o.y)) ? String(o.y) : '' });
    const x = mcParse(id), title = x?.t || mcIt.get(id)?.t;
    if (ask && title) {
      const tk = mcN(title);
      if (!mcLinks.has(tk)) mcLinks.set(tk, new Set());
      mcLinks.get(tk).add(id);
    }
    const v = mcVal(id), display = mcDisplay(id, v);
    const row = platformRow(id,x);
    if (row && Object.keys(row.scores).length > 1)
      platforms[id] = Object.values(row.scores).filter(h=>mcOk(h.score)).map(h=>[h.platform,+h.score]);
    if (ask && title && !v?.s && !display?.s && !wpmc.extraContent(title)) {
      const base = wpmc.editionTitle(title), tk = mcN(base);
      if (tk && tk !== mcN(title) && !wpmc.local().n.has(wpmc.norm(title))) {
        if (!mcLinks.has(tk)) mcLinks.set(tk,new Set());
        mcLinks.get(tk).add(id);
        todo.push('t:' + base + (x && x.p !== 'pc' ? '@' + x.p : ''));
      }
    }
    if (ask && x && x.p !== 'pc' && !v?.s && !title.includes('+')) todo.push('t:' + title);
    if (display) { out[id] = display.s; if (display.s) f[id] = display.f; }
    if (ask && !v?.s && o.t && /^\d+$/.test(id)) pcEnqueue(id, title, id);
    if (ask && !v?.s && x?.p === 'pc' && !(wpmc.local().n.get(x.tk)?.length > 1)) pcEnqueue(id, mcParse(id).t);
    if (!ask || v) continue;
    if (mcParse(id)) mcAskedT.add(id);
    if (!mcSkip(id)) { const qi = mcQ.indexOf(id); if (qi < 0) addS.push(id); else if (front) { mcQ.splice(qi, 1); addS.push(id); } }   // (lo que se ve, delante)
  }
  if (front) mcQ.unshift(...addS); else mcQ.push(...addS);
  if (ask) { if (mcQ.length && !mcRun) mcPump(); mcRaw(); }
  if (Object.keys(platforms).length) out.__platforms = platforms;
  out.__f = f;
  return out;
}
// Lotes pequeños. Un fallo de otra fuente o su caché negativa no bloquean esta consulta.
function pcEnqueue(id, t, app) {
  const cached = mcLoad()[pcKey(id)];
  const staleEdition = cached && !cached.s && cached.editionVersion !== 2 && wpmc.stripEd(t) !== wpmc.norm(t);
  if (Date.now() < pcRetry || (cached && !staleEdition && Date.now()-cached.at < (cached.s ? MC_KEEP : MC_NONE))) return;
  pcQueue.set(id, {id, t:String(t).slice(0,120), app, p:'pc'});
  if (!pcRunning) { pcRunning = true; setTimeout(pcPump, 600); }
}
async function pcPump() {
  try {
    while (pcQueue.size) {
      const batch = [...pcQueue.values()].slice(0,12);
      const needed = batch.filter(x => !mcVal(x.id)?.s);
      const result = await pcmc.lookup(needed);
      for (const x of batch) pcQueue.delete(x.id);
      for (const [id,s] of Object.entries(result)) { mcSet(pcKey(id),s); mcLoad()[pcKey(id)].editionVersion = 2; }
      mcTell(Object.keys(result), true);
      if (pcQueue.size) await new Promise(resolve => setTimeout(resolve,1500));
    }
  } catch {
    pcRetry = Date.now() + 15 * 60e3;
    pcQueue.clear();
  } finally { pcRunning = false; }
}
// lo que ha cambiado, a la app (mcReady), con lo de RAWG pedido para lo que nadie más sabe
function mcTell(ids, fromWiki = false) {
  if (!mcCb || !ids.length) return;
  const got = { __f: {} };
  const affected = new Set(ids);
  for (const id of ids) {
    const tk = mcTk(id) || mcN(mcIt.get(id)?.t || '');
    for (const other of mcLinks.get(tk) || []) affected.add(other);
  }
  for (const id of affected) { const v = mcDisplay(id, mcVal(id)); if (v) { got[id] = v.s; if (v.s) got.__f[id] = v.f; } }
  mcCb(got);
  if (!fromWiki) mcRaw();
}
// El juego de Steam que se llama exactamente como ese (su buscador de la tienda): su número, o null (ninguno o más de uno)
async function mcTwin(tk) {
  const r = await fetch(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(tk.slice(0, 100))}&l=english&cc=${region.cc().toLowerCase()}`, { signal: T(), headers: UA });
  if (r.status === 429 || r.status === 403) { spOk(r); throw new Error('429'); }
  if (!r.ok) throw new Error('steam ' + r.status);
  const L = (((await r.json()) || {}).items || []).filter(x => x && x.type === 'app' && mcN(x.name) === tk);
  return L.length === 1 ? String(L[0].id) : null;
}
async function mcPump() {
  mcRun = true;
  let got = [];
  try {
    while (mcQ.length) {
      if (Date.now() < spPause) { await new Promise(r => setTimeout(r, Math.min(60e3, spPause - Date.now()))); continue; }
      const id0 = mcQ.shift(), tk = mcTk(id0);
      let id = id0, slow = false;
      try {
        if (tk) {
          const d = mcLoad(), m = d['t:' + tk];
          if (m && Date.now() - m.at < (m.app ? MC_KEEP : MC_NONE)) id = m.app || null;
          else {
            const app = await mcTwin(tk);
            slow = true;
            d['t:' + tk] = { app, s: null, at: Date.now() };
            mcPut0();
            id = app;
            if (app && !mcFresh(d[app])) await new Promise(r => setTimeout(r, 800));
          }
          if (id && (mcFresh(d[id]) || wdmc.lookupApp(id))) id = null;
        }
        if (id) {
          const r = await fetch(`https://store.steampowered.com/api/appdetails?appids=${id}&filters=metacritic&cc=${region.cc().toLowerCase()}`, { signal: T(), headers: UA });
          if (r.status === 429 || r.status === 403) { spOk(r); mcQ.unshift(id0); continue; }
          if (r.ok) { const x = ((await r.json()) || {})[id]; mcPut(id, x && x.success && x.data ? x.data.metacritic : null); }
        }
      } catch {}
      got.push(id0);
      if (got.length >= 6) { mcTell(got); got = []; }
      if (id || slow) await new Promise(r => setTimeout(r, 1500));   // (despacio: los precios de Steam van primero; appdetails deja unas 200 cada 5 minutos)
    }
  } finally { mcRun = false; mcTell(got); }
}
// ---- RAWG, a través del servidor de Playnido (/v1/mc) ----
// Solo los que ni Steam ni Wikidata saben (mcVal: falta solo RAWG), de 25 en 25
function mcRaw() {
  const d = mcLoad();
  if (rgRun || Date.now() < rawRetry || (d['r:off'] && Date.now() - d['r:off'].at < MC_OFF)) { mcWp(); return; }
  for (const id of new Set([...mcIt.keys(), ...[...mcAskedT]])) {
    if (rgQ.includes(id) || mcVal(id)) continue;
    const x = mcParse(id), it = mcIt.get(id) || {}, t = x ? x.t : it.t;
    if (!t) continue;
    const app = x ? (x.p === 'pc' ? (d['t:' + x.tk] || {}).app : null) : id, steamDone = x ? (x.p !== 'pc' || !!d['t:' + x.tk]) && (!app || mcFresh(d[app])) : mcFresh(d[id]);
    if (steamDone) rgQ.push(id);
  }
  if (rgQ.length) rgPump();
  mcWp();
}
// ---- la Wikipedia: lo que ni Steam ni Wikidata saben (y RAWG ya contestó o no está) ----
function mcWp() {
  const d = mcLoad();
  if (wpRun) { wpPending = true; return; }
  if (d['wp:off'] && Date.now() - d['wp:off'].at < 3600e3) return;
  const rOff = Date.now() < rawRetry || (d['r:off'] && Date.now() - d['r:off'].at < MC_OFF);
  for (const id of new Set([...mcIt.keys(), ...[...mcAskedT]])) {
    if (wpQ.includes(id) || mcVal(id) || wpDone(id) || mcWd(id)) continue;
    const x = mcParse(id), it = mcIt.get(id) || {}, t = x ? x.t : it.t;
    const app = x ? (x.p === 'pc' ? (d['t:' + x.tk] || {}).app : null) : id;
    const steamDone = x ? (x.p !== 'pc' || !!d['t:' + x.tk]) && (!app || mcFresh(d[app])) : mcFresh(d[id]);
    if (!steamDone || (x && app && d[app] && d[app].s)) continue;
    const rk = t ? 'r:' + mcN(t) + '|' + (it.y || '') + '|' + (x ? x.p : 'pc') : null, r = rk ? d[rk] : null;
    if (!rOff && !(r && Date.now() - r.at < MC_NONE)) continue;   // (RAWG primero, si está)
    wpQ.push(id);
  }
  if (wpQ.length) wpPump();
}
async function wpPump() {
  wpRun = true;
  try {
    while (wpQ.length) {
      const d = mcLoad();
      // de Steam (por su número), de 150 en 150; los demás por su nombre, de 10 en 10
      const apps = wpQ.filter(id => !id.startsWith('n|') && (!mcParse(id) || (mcParse(id).p === 'pc' && (d['t:' + mcTk(id)] || {}).app))).slice(0, 150);
      const ids = apps.length ? apps : wpQ.slice(0, 12);
      for (const id of ids) wpQ.splice(wpQ.indexOf(id), 1);
      let res = null;
      try {
        if (apps.length) {
          const L = ids.map(id => { const x = mcParse(id); return { id: x ? d['t:' + x.tk].app : id, t: x ? x.t : (mcIt.get(id) || {}).t, k: id }; });
          // Si falla SPARQL, todavía se puede consultar el título por la API de Wikimedia.
          let r = {};
          if (Date.now() >= appRetry) {
            try { r = await wpmc.byApps(L); }
            catch { appRetry = Date.now() + 15 * 60e3; }
          }
          res = {}; L.forEach(x => { res[x.k] = r[x.id]; });
          // (los que no están en Wikidata por su número de Steam: por su nombre)
          for (const x of L) if (res[x.k] == null && x.t) { res[x.k] = undefined; wpQ.push('n|' + x.k); }
        } else {
          const L = ids.map(id => { const k = id.replace(/^n\|/, ''), x = mcParse(k); return { k: id, t: x ? x.t : (mcIt.get(k) || {}).t, p: x ? x.p : 'pc' }; }).filter(x => x.t);
          res = await wpmc.byTitles(L);
        }
      } catch { mcSet('wp:off', null); wpQ.length = 0; break; }   // (sin conexión o sin contestar: dentro de una hora)
      for (const [id, s] of Object.entries(res)) if (s !== undefined) { const k = id.replace(/^n\|/, ''); mcLoad()[wpKey(k)] = { s: mcOk(s) ? +s : null, at: Date.now() }; }
      mcPut0();
      mcTell(ids.map(id => id.replace(/^n\|/, '')), true);
      await new Promise(r => setTimeout(r, 1500));
    }
  } finally {
    wpRun = false;
    if (wpPending) { wpPending = false; mcWp(); }
  }
}
async function rgPump() {
  rgRun = true;
  try {
    while (rgQ.length) {
      const ids = rgQ.splice(0, 25), q = ids.map(id => { const x = mcParse(id), it = mcIt.get(id) || {}; return { t: x ? x.t : it.t, y: it.y || '', p: x ? x.p : 'pc' }; });
      let j = null;
      try {
        const r = await srv.fetch('/v1/mc', { method: 'POST', headers: { ...UA, 'content-type': 'application/json' }, body: JSON.stringify({ q }) }, 20000);
        if (r.ok) j = await r.json(); else if (r.status === 404) j = { on: false };   // (un servidor sin /v1/mc: como sin clave)
      } catch {}
      if (!j) { rawRetry = Date.now() + 15 * 60e3; rgQ.length = 0; break; }
      if (!j.on) { mcSet('r:off', null); rgQ.length = 0; break; }
      const res = j.r || {};
      q.forEach(x => { const v = res[x.t + '|' + x.y + '|' + x.p]; if (v) mcSet('r:' + mcN(x.t) + '|' + x.y + '|' + x.p, v.s); });
      mcTell(ids);
      await new Promise(r => setTimeout(r, 1000));
    }
  } finally { rgRun = false; mcWp(); }
}
const mcOnNew = f => { mcCb = f; };
const gogCached = title => cached('g:' + normT(title), 30 * 60e3, () => gogPrice(title));
// ---------- las fichas ya vistas, guardadas (fichas.json) ----------
// (12-12-2026, el usuario: «mejora lo rápido que cargan las cosas en la tienda y se ven los precios») el texto de la ficha de Steam y el precio de GOG
// -lo demás ya se guardaba: precios.json, preciosteam.json, instantgaming.json-: al volver a un juego otro día, sin internet o con las tiendas
// lentas, su ficha sale entera al momento (known) y lo de ahora la pone al día al llegar. 14 días y hasta FI_MAX juegos
const FI_KEEP = 14 * 86400e3, FI_MAX = 600;
const fiFile = () => { try { return require('path').join(require('electron').app.getPath('userData'), 'fichas.json'); } catch { return null; } };
let fiDisk = null, fiSaveT = null;
function fiLoad() {
  if (fiDisk) return fiDisk;
  fiDisk = {};
  try { const j = JSON.parse(require('fs').readFileSync(fiFile(), 'utf8')); if (j && typeof j === 'object' && !Array.isArray(j)) fiDisk = j; } catch {}
  for (const [k, e] of Object.entries(fiDisk)) if (!e || !(Date.now() - e.at < FI_KEEP) || !e.t) delete fiDisk[k];
  return fiDisk;
}
const fiGet = appid => fiLoad()[`${region.cc()}:${SL}:${appid}`] || null;
function fiPut(appid, d, gog) {
  const L = fiLoad();
  L[`${region.cc()}:${SL}:${appid}`] = { at: Date.now(), t: d.title, d: d.desc, g: (d.genres || []).slice(0, 4), f: d.date || '', r: d.free ? 1 : 0, s: d.soon ? 1 : 0, gog: gog || null };
  clearTimeout(fiSaveT);
  fiSaveT = setTimeout(() => {
    const ks = Object.keys(L); if (ks.length > FI_MAX) ks.sort((a, b) => L[a].at - L[b].at).slice(0, ks.length - FI_MAX).forEach(k => delete L[k]);
    guarda(fiFile(), L);
  }, 2500);
}
// Lo que ya se sabe de esos juegos, sin pedir nada: lo que su ficha enseña nada más abrirse. items: [{ id, title, app }] → { id: { d: el texto de
// su ficha y el precio de GOG, st: el de Steam (spView), key: las demás tiendas de PC (keyBatch) } }
function known(items) {
  const out = {}, K = keySaved(items), S = spSaved(kbItems(items).map(x => x.app).filter(Boolean));
  for (const x of kbItems(items)) {
    const f = x.app && fiGet(x.app), r = {};
    if (f) r.d = { title: f.t, desc: f.d, genres: f.g, date: f.f, free: !!f.r, soon: !!f.s, gog: f.gog, at: f.at };
    if (x.app && S[x.app]) r.st = S[x.app];
    if (K[x.id]) r.key = K[x.id];
    if (r.d || r.st || r.key) out[x.id] = r;
  }
  return out;
}
// (12-12-2026, el usuario: «mejora … lo rápido que … se ven los precios») cada cosa de la ficha sale en cuanto llega -Steam, las demás tiendas del
// servidor, GOG-, sin esperar a las otras ni a Instant Gaming: se avisa con lo que hay (setPart; need: lo que aún falta, 'st' | 'pn' | 'gog')
let partTo = null;
const setPart = f => { partTo = f; };
async function details(appid, hint, prio) {
  appid = String(appid);
  if (prio) pnFocus(appid);
  const ig = L => igInto(L, { appid, title: hint || '' });
  const base = await cached('d:' + appid, 30 * 60e3, async () => {
    const out = { id: appid }, t0 = Date.now(), left = () => WAIT - (Date.now() - t0), need = new Set(['st', 'pn', 'gog']), sf = fiGet(appid);
    let pp = null, gp = null; const n = cacheN;
    const others = () => {
      const L = pp ? pp.list.slice() : [];
      // GOG: su precio de verdad en tu moneda, de su tienda (al servidor no se le pide)
      // (11-12-2026) si el feed de afiliado de GOG lo trae, su precio sigue siendo el de su tienda (al día y en tu moneda), pero se abre con
      // el enlace del feed, que lleva el afiliado de Playnido (y, con los afiliados desactivados, la página de su tienda: url0)
      const fd = L.find(o => o.storeID === '7' && o.src === 'feed');
      const R = gp ? [...L.filter(o => o.storeID !== '7'), fd ? { storeID: '7', eur: gp.eur, disc: gp.disc, url: fd.url, url0: gp.url || fd.url0, src: 'feed', drm: 'GOG' }
        : { storeID: '7', eur: gp.eur, disc: gp.disc, url: gp.url }] : L;
      // Epic Games no deja consultar sus precios: si IsThereAnyDeal no lo trae, sale igual para abrir su ficha en la tienda
      if (!R.some(o => o.storeID === '25')) R.push({ storeID: '25', eur: null, noPrice: true });
      // (12-12-2026, el usuario: «me han aceptado en K4G, integra la tienda») Key4Games (Awin 131686): su precio, cuando lo traiga su catálogo de
      // afiliados (servidor, FEED_AWIN*; solo claves, ni cuentas ni regalos); mientras, su búsqueda
      // (none: su catálogo está leído entero -full- y no tiene este juego: la ficha dice que ahora no tiene clave, sin llevar a su buscador)
      if (!R.some(o => o.storeID === 'key4games')) R.push({ storeID: 'key4games', eur: null, noPrice: true, none: !!(pp && (pp.full || []).includes('key4games')) });
      return R;
    };
    const got = k => { need.delete(k); if (partTo && need.size && n === cacheN) partTo(appid, { ...out, others: ig(others()), need: [...need], pending: true }); };
    const old = at => { out.stale = true; out.pricesAt = Math.min(out.pricesAt || Infinity, at); };
    const st = (async () => {
      try {
        const x = await steamInfo(appid);
        if (x) {
          out.title = x.name;
          out.desc = plain(x.short_description);
          out.genres = (x.genres || []).map(g => g.description);
          out.date = x.release_date && x.release_date.date;
          out.free = !!x.is_free;
          out.mc = x.metacritic && +x.metacritic.score > 0 ? +x.metacritic.score : null;   // (la nota de Metacritic que da Steam: mcPut)
          // (10-12-2026) sin precio porque aún no ha salido: la ficha dice «Próximamente», no un hueco
          out.soon = !!(x.release_date && x.release_date.coming_soon);
          // (approx: en algunos países Steam cobra en dólares y aquí sale pasado a tu moneda al cambio del día)
          const po = spOptPo(x, x.price_overview);
          if (po) out.price = { final: eur(po.final, po.currency), initial: eur(po.initial, po.currency), discount: po.discount_percent, approx: !!po.currency && po.currency !== region.currency() };
          spKeep(appid, po, out.free, out.soon);
        }
      } catch { out.partial = true; }
      // (sin conexión: lo último que se supo de esta ficha y el último precio de Steam que había -el de la fila-, con su fecha: steamAt)
      if (!out.title && !out.price) {
        if (sf) Object.assign(out, { title: sf.t, desc: sf.d, genres: sf.g, date: sf.f, free: !!sf.r, soon: !!sf.s, saved: sf.at });
        const e = spGet(region.cc(), appid);
        if (e) { const v = spView(e, true); out.price = v.price; out.free = !!(v.price && v.price.final === 0); out.soon = v.pst === 'soon'; out.steamAt = e.at; }
      }
      got('st');
    })();
    await Promise.all([st, (async () => {
      // (sin el nombre de la fila -una ficha que no se abre desde una-: el que dio Steam la otra vez, tal cual: con él el servidor distingue un remake del original)
      pp = await within(pnPrices(appid, hint || (sf && sf.t) || ''), WAIT);
      if (pp === undefined) { out.pending = true; return; }
      if (!pp) out.partial = true;
      // (sin conexión: los últimos precios que había, con su fecha -pricesAt-; la ficha lo dice)
      // (pnOff: el servidor no da precios de las webs de claves -sin claves de IsThereAnyDeal-: salen como enlace)
      else { if (pp.stale) old(pp.at); if (pp.off) out.pnOff = true; }
      got('pn');
    })(), (async () => {
      // (null: no lo tiene; NO: no ha contestado -entonces, el precio suyo que hubiera guardado, con su fecha-)
      const NO = {}, ask = (t, ms) => within(gogCached(t).catch(() => NO), ms);
      let g = hint ? await ask(hint, WAIT) : null;
      if (!g || g === NO) { await st; if (out.title && (!hint || normT(hint) !== normT(out.title))) { const g2 = await ask(out.title, left()); g = g2 && g2 !== NO ? g2 : g === NO || g2 === NO ? NO : g === undefined ? g : g2; } }
      if (g === undefined) { out.pending = true; return; }
      if (g === NO && sf && sf.gog) { gp = sf.gog; old(sf.at); } else gp = g === NO ? null : g;
      got('gog');
    })()]);
    if (need.size) out.need = [...need];
    out.others = others();
    if (out.title && !out.partial && !out.saved && n === cacheN) fiPut(appid, out, gp);
    return out;
  });
  return base && { ...base, others: ig((base.others || []).slice()) };
}
// (11-12-2026) Las webs de claves y el precio de Epic de un juego que no es de Steam (las secciones Epic y GOG de la Tienda), por su
// nombre: lo que el servidor tenga de los feeds de afiliado e IsThereAnyDeal y lo último de Instant Gaming (prio: la ficha que miras) → { others,
// pending, partial, stale, pricesAt, pnOff } como en details
async function titleOffers(title, prio) {
  title = String(title || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  const out = { others: [] };
  if (!normT(title)) return out;
  if (prio) pnFocus(pnKey('', title));
  const pp = await within(pnPrices('', title), WAIT);
  if (pp === undefined) out.pending = true;
  else if (!pp) out.partial = true;
  else { out.others = pp.list.slice(); if (pp.stale) { out.stale = true; out.pricesAt = pp.at; } if (pp.off) out.pnOff = true; if (pp.full && pp.full.includes('key4games') && !out.others.some(o => o.storeID === 'key4games')) out.others.push({ storeID: 'key4games', eur: null, noPrice: true, none: true }); }
  out.others = igInto(out.others, { appid: '', title });
  return out;
}

const normT = t => String(t || '').replace(/[™®©]/g, '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
async function gogPrice(title) {
  const r = await j(`https://catalog.gog.com/v1/catalog?limit=10&query=like%3A${encodeURIComponent(title)}&order=desc%3Ascore&productType=in%3Agame%2Cpack&countryCode=${region.cc()}&locale=${region.loc()}&currencyCode=${region.currency()}`);
  const p = (r.products || []).find(x => normT(x.title) === normT(title) && x.price && x.price.finalMoney);
  if (!p) return null;
  const fin = parseFloat(p.price.finalMoney.amount), base = parseFloat((p.price.baseMoney || {}).amount) || fin;
  return { eur: fin, disc: base > fin ? Math.round((1 - fin / base) * 100) : 0, url: p.storeLink ? p.storeLink.replace('/en/', `/${region.gog()}/`) : null };
}

// ---- Tienda › Saldo: las tarjetas de saldo de Key4Games (14-12-2026) ----
// (el usuario: «añade las tarjetas de saldo de Key4Games junto a las de Instant Gaming») el servidor las saca del feed de Key4Games y solo da las
// que valen en tu país (/v1/gifts: PlayStation de tu país; Xbox y Nintendo de Europa o de tu país; Steam de Europa; siempre en euros; ver worker.js
// giftOk). Aquí se vuelve a mirar lo mismo por si acaso (giftSafe) y se guarda (offline: lo último que contestó, hasta 3 días)
const GF_KEEP = 6 * 3600e3, GF_OLD = 3 * 86400e3, GF_EURO = new Set('AT BE CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK'.split(' '));
const gfFile = () => { try { return require('path').join(require('electron').app.getPath('userData'), 'saldo-k4g.json'); } catch { return null; } };
let gfMem = null, gfBusy = null;
const giftSafe = g => g && ['ps', 'xbox', 'nintendo', 'steam'].includes(g.k) && Number.isInteger(g.a) && g.a > 0 && g.a <= 500 && +g.p > 0 && +g.p >= g.a * 0.5 && +g.p <= g.a * 1.15
  && typeof g.u === 'string' && /^https:\/\/([a-z0-9-]+\.)*(key4games\.com|awin1\.com)\//i.test(g.u);
// cc -> [{ k, a, p, u }] (o [] si no hay, o null si no se sabe)
async function k4gGifts() {
  const cc = String(region.cc() || 'ES').toUpperCase();
  if (!GF_EURO.has(cc)) return [];   // (solo en euros: fuera del euro, ninguna)
  const f = gfFile();
  if (!gfMem) { try { gfMem = JSON.parse(require('fs').readFileSync(f, 'utf8')); } catch { gfMem = {}; } }
  const c = gfMem[cc], fresh = c && Date.now() - c.at < GF_KEEP;
  if (!fresh && !gfBusy) gfBusy = (async () => {
    try {
      const r = await srv.fetch(`/v1/gifts?cc=${encodeURIComponent(cc)}`, { headers: PN_UA }, 10000);
      if (!r || !r.ok) return;
      const j = await r.json();
      if (!j || !Array.isArray(j.gifts)) return;
      gfMem[cc] = { at: Date.now(), v: j.gifts.filter(giftSafe).map(g => ({ k: g.k, a: g.a, p: +g.p, u: g.u })) };
      try { if (f) require('fs').writeFileSync(f, JSON.stringify(gfMem)); } catch {}
    } catch {} finally { gfBusy = null; }
  })();
  if (!fresh && gfBusy && !c) await gfBusy;
  const v = gfMem[cc];
  return v && Date.now() - v.at < GF_OLD ? v.v : null;
}

module.exports = { setLang, clearCache, featured, genre, search, details, titleOffers, keyBatch, keySaved, prices, dealPool, offGet, offPut, savedSec, known, setPart, netBack, guarda, GENRES, PC_SHOPS, mcScores, mcOnNew, k4gGifts, _t: { k4Match, k4Strict, k4Slug, mcPut, giftSafe } };
