// Tráilers de las tiendas, pistas adaptativas y copias locales de los primeros segundos.
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36' };
const SECONDS = 21, MAX_FILES = 80;
const { mediaUrl, parseDash } = require('./trailer-media');
const region = require('./region');
const WIKI_UA = { 'User-Agent': 'Playnido/1.0 (Windows game launcher; +https://playnido2.github.io/playnido/)' };
const uaFor = u => /^https:\/\/([a-z0-9-]+\.)*(wikipedia|wikidata|wikimedia)\.org\//i.test(u) ? WIKI_UA : UA;
const T = () => AbortSignal.timeout(7000);
const norm = t => String(t || '').replace(/[™®©]/g, '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// Una visita a la ficha y otra al tráiler completo comparten consulta. Se
// guardan los resultados con caducidad, nunca los errores de red.
const recent = new Map(), active = new Map();
async function memo(key, read, ttl = 15 * 60e3) {
  const item = recent.get(key);
  if (item?.expires > Date.now()) return item.value;
  if (!active.has(key)) {
    const job = Promise.resolve().then(read).then(value => {
      if (value != null) {
        recent.delete(key);
        if (recent.size >= 180) recent.delete(recent.keys().next().value);
        recent.set(key, { value, expires: Date.now() + ttl });
      }
      return value;
    }).finally(() => active.delete(key));
    active.set(key, job);
  }
  return active.get(key);
}
async function request(url, timeout = 5000) {
  const r = await fetch(url, { headers: uaFor(url), signal: AbortSignal.timeout(timeout) });
  if (!r.ok) throw new Error(String(r.status));
  return r;
}
const getJ = u => memo(u, async () => (await request(u)).json());
async function mediaBytes(url, max = 24 * 1024 * 1024) {
  const u = mediaUrl(url);
  if (!u) throw new Error('Dirección de vídeo no permitida');
  const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(7500), redirect: 'error' });
  if (!r.ok || Number(r.headers?.get('content-length')) > max) {
    await r.body?.cancel();
    throw new Error('Vídeo no disponible');
  }
  const bytes = [];
  let size = 0;
  for await (const chunk of r.body) {
    size += chunk.length;
    if (size > max) throw new Error('El fragmento del vídeo es demasiado grande');
    bytes.push(chunk);
  }
  if (!size) throw new Error('Fragmento de vídeo vacío');
  return Buffer.concat(bytes, size);
}

// El idioma de los tráilers es independiente del de la interfaz.
const LANGS = { es:'spanish', en:'english', fr:'french', de:'german', it:'italian', pt:'brazilian',
  zh:'schinese', ja:'japanese', ko:'koreana', tr:'turkish', ru:'russian' };
let LANG = 'es';
function setLang(l) { l = String(l || '').toLowerCase().slice(0, 2); LANG = LANGS[l] ? l : 'es'; }
// De los vídeos de Steam, el de tu idioma si lo hay (por su nombre: «… (ES)», «Spanish»…); si no, el destacado
const OTHER_TAG = /(^|[^a-z])(jp|ja|japanese|fr|french|de|german|it|italian|pt|br|brazil|ru|russian|kr|korean|cn|chinese|zh|es|esp|spanish|en|english)([^a-z]|$)/i;
const MY_TAG = { es: /(^|[^a-z])(es|esp|spanish|espa[nñ]ol|castellano)([^a-z]|$)/i, en: /(^|[^a-z])(en|english)([^a-z]|$)/i, fr: /(^|[^a-z])(fr|french|fran[cç]ais)([^a-z]|$)/i,
  de: /(^|[^a-z])(de|german|deutsch)([^a-z]|$)/i, it: /(^|[^a-z])(it|italian|italiano)([^a-z]|$)/i, pt: /(^|[^a-z])(pt|br|brazil|portugu[eê]s)([^a-z]|$)/i,
  // (12-12-2026: faltaban estos cinco y en ellos no salía ningún tráiler de Steam)
  zh: /(^|[^a-z])(cn|zh|chs|s?chinese)([^a-z]|$)|中文|简体/i, ja: /(^|[^a-z])(jp|ja|japanese)([^a-z]|$)|日本語/i, ko: /(^|[^a-z])(kr|ko|koreana?)([^a-z]|$)|한국어/i,
  tr: /(^|[^a-z])(tr|turkish)([^a-z]|$)|t[uü]rk[cç]e/i, ru: /(^|[^a-z])(ru|russian)([^a-z]|$)|русск/i };
function rankMovies(movies, lang) {
  const score = x => (MY_TAG[lang].test(x.name || '') ? 4 : OTHER_TAG.test(x.name || '') ? -3 : 0) +
    (x.highlight ? 1 : 0) + (/\b(tr[aá]iler|launch|lanzamiento)\b/i.test(x.name || '') ? 1 : 0);
  return movies.filter(Boolean).sort((a,b) => score(b) - score(a));
}
let dirPath = null;
function dir() {
  if (!dirPath) { dirPath = path.join(app.getPath('userData'), 'trailers'); fs.mkdirSync(dirPath, { recursive: true }); }
  return dirPath;
}

// Unificar signos, ediciones comerciales y nombres de plataformas, manteniendo
// los números y las palabras que identifican secuelas, expansiones y remakes.
const clean = t => String(t || '').replace(/[™®©]/g, '').replace(/\b(demo|trial|prueba)\b(\s+(de|of))?/gi, ' ')
  .replace(/[\s(:-]*(?:(?:para|for|pour|für|per)\s+)?(?:nintendo\s+switch(?: 2)?|switch 2|playstation\s*[45]|ps[45]|xbox (?:one|series x[|/]s))(?:\s*(?:&|y|and|\/)\s*ps[45])?(?:\s+edition)?\)?\s*$/i, '')
  .replace(/[:\-–]\s*$/, '').replace(/\s+/g, ' ').trim();
const keyTitle = t => norm(String(t || '').replace(/&(?:amp;)?/g, ' and ').replace(/['’`´]/g,'').replace(/([a-z])\.(?=[a-z]\.)/gi,'$1'))
  .replace(/\b(ii|iii|iv|vi|vii|viii|ix)\b/g, n => ({ii:2,iii:3,iv:4,vi:6,vii:7,viii:8,ix:9})[n]);
const base = t => keyTitle(clean(t)).replace(/\s+(?:edition|edicion)\s+(?:normal|estandar|digital|deluxe|premium|ultimate|de lujo|completa|definitiva)$/,'')
  .replace(/\s+(?:(?:digital |standard |deluxe |premium |ultimate |gold |complete |definitive |enhanced |game of the year |goty )+edition|goty|director s cut|directors cut)$/,'').trim();
const matchTitle = (a,b) => !!base(a) && base(a) === base(b);
const yearOf = t => +(String(t).match(/\(((?:19|20)\d{2})\)/) || [])[1] || null;
const steamId = n => /^[1-9]\d{0,9}$/.test(String(n || '')) ? String(n) : null;
// AppID conservado tras un cambio de nombre (Enhanced, Remastered…) o
// títulos abreviados. No descartar esos términos en otros juegos.
const aliases = new Map();
for (const [id,year,...names] of [
  ['292030',2015,'The Witcher 3: Wild Hunt','The Witcher 3'],
  ['3321460',2026,'Crimson Desert'],
  ['1903340',2025,'Expedition 33'],
  ['1643320',2024,'S.T.A.L.K.E.R. 2','STALKER 2','STALKER 2: Heart of Chernobyl'],
  ['1771300',2025,'Kingdom Come 2'],
  ['1659040',2021,'Hitman 3']
]) for (const name of names) aliases.set(base(name),{id,year});
const steamYear = async id => {
  const d = (await getJ(`https://store.steampowered.com/api/appdetails?appids=${id}&filters=release_date&cc=es`))[id];
  return +String(d?.data?.release_date?.date || '').match(/\d{4}/)?.[0] || null;
};
// Usado también por la búsqueda de carátulas.
const fallos = new Map(), falloHace = k => Date.now() < (fallos.get(k) || 0), fallo = k => { fallos.set(k, Date.now() + 60e3); };
async function findId(title, year) {
  const term = clean(title).slice(0,200), y = +year || yearOf(title);
  if (!base(term)) return null;
  const known = aliases.get(base(term));
  if (known && (!y || y >= known.year - 1)) return known.id;
  try {
    return await memo('id|' + LANG + '|' + keyTitle(term) + '|' + (y || ''), async () => {
      const strip = t => String(t).replace(/\((?:19|20)\d{2}\)/, '');
      const short = base(strip(term));
      const variants = [...new Set([term, short].filter(Boolean))];
      const checked = new Set();
      for (const q of variants) {
        const j = await getJ(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(q)}&l=${LANGS[LANG]}&cc=ES`);
        const rank = item => keyTitle(item.name) === keyTitle(term) ? 0 : (yearOf(item.name) === y ? 1 : 2);
        const candidates = (j.items || []).filter(i => steamId(i.id) && !checked.has(i.id) &&
          (!i.type || i.type === 'app') && (matchTitle(i.name, term) || !!y && base(strip(i.name)) === short)).sort((a,b) => rank(a) - rank(b));
        for (const it of candidates) {
          checked.add(it.id);
          // La versión de Steam posterior al juego de consola puede ser el remake.
          if (y) {
            const tag = yearOf(it.name), sy = tag || await steamYear(it.id);
            if (sy && sy > y + 1) continue;
          }
          return String(it.id);
        }
      }
      return null;
    });
  } catch { return undefined; }
}
function directMovie(value) {
  const u = mediaUrl(value);
  return u && /\.(mp4|webm)$/i.test(new URL(u).pathname) ? u : null;
}
async function fromMovies(movies, lang, skip, extra) {
  // Primero H.264 (también lo reproducen los equipos sin AV1). Un tráiler con
  // el manifiesto roto no invalida el resto de vídeos de la ficha.
  const ordered = rankMovies(movies, lang);
  const links = m => [m?.max, m?.['480']];
  const urls = [...ordered.flatMap(m => [m.dash_h264, ...links(m.mp4), ...links(m.webm)]), ...ordered.map(m => m.dash_av1)];
  let attempts = 0;
  for (const raw of new Set(urls)) {
    const url = mediaUrl(raw);
    if (!url || skip.has(url)) continue;
    if (directMovie(url)) return { ...extra, src: url };
    if (!/\.mpd$/i.test(new URL(url).pathname) || attempts++ >= 4) continue;
    try {
      const dash = await memo(`mpd:${lang}:${url}`, async () => parseDash((await mediaBytes(url, 1024 * 1024)).toString('utf8'), url, { lang }));
      if (dash) return { ...extra, manifest: url, ...dash };
    } catch {}
  }
  return null;
}
async function steamInfo(id, lang, skip) {
  const d = await getJ(`https://store.steampowered.com/api/appdetails?appids=${id}&filters=basic,movies&cc=es&l=${LANGS[lang]}`)
    .then(j => j[id]?.data).catch(() => null);
  const first = await fromMovies(d?.movies || [], lang, skip, { id });
  if (first) return first;

  // Servicio de catálogo independiente de appdetails. Incluye los nombres
  // localizados y la ruta real de cada una de las pistas adaptativas.
  const q = encodeURIComponent(JSON.stringify({ ids:[{ appid:+id }], context:{language:LANGS[lang],country_code:'ES'}, data_request:{include_trailers:true} }));
  const items = await getJ(`https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${q}`)
    .then(j => j.response?.store_items || []).catch(() => []);
  const t = items.find(it => String(it.appid) === id)?.trailers;
  const movies = [...(t?.highlights || []), ...(t?.other_trailers || [])].map(m => {
    const movie = {name:m.trailer_name, highlight:(t?.highlights || []).includes(m)};
    for (const a of m.adaptive_trailers || []) {
      if (!['dash_h264','dash_av1'].includes(a.encoding) || !String(a.cdn_path).startsWith(id+'/')) continue;
      movie[a.encoding] = 'https://video.akamai.steamstatic.com/store_trailers/' + a.cdn_path;
    }
    return movie;
  });
  const alternate = await fromMovies(movies, lang, skip, { id });
  if (alternate || lang === 'en') return alternate;
  const en = await getJ(`https://store.steampowered.com/api/appdetails?appids=${id}&filters=movies&cc=es&l=english`)
    .then(j => j[id]?.data?.movies || []).catch(() => []);
  return fromMovies(en, lang, skip, { id });
}

function storePage(value, host, pathRx) {
  try {
    const u = new URL(value);
    return u.origin === 'https://' + host && !u.username && !u.password && pathRx.test(u.pathname) ? u.origin + u.pathname : null;
  } catch { return null; }
}
const psPath = /^\/[a-z]{2}-[a-z]{2}\/(?:product|concept)\/[a-z0-9_-]+\/?$/i;
async function psInfo(page, skip) {
  const link = storePage(page, 'store.playstation.com', psPath);
  if (!link) return null;
  const id = link.split('/').filter(Boolean).at(-1);
  const urls = await memo('ps:'+link, async () => {
    const html = await (await request(link, 4500)).text(), out = new Set();
    for (const m of html.matchAll(/<script[^>]+type="application\/json"[^>]*>([\s\S]+?)<\/script>/gi)) {
      if (!m[1].includes('"VIDEO"')) continue;
      let cache;
      try { cache = JSON.parse(m[1]).cache; } catch { continue; }
      // La tienda incluye también los vídeos de productos recomendados.
      const item = cache?.[link.includes('/product/') ? 'Product:'+id : 'Concept:'+id];
      for (const v of [...(item?.media || []), ...(item?.personalizedMeta?.media || []), ...(item?.concept?.media || [])]) {
        const url = directMovie(v.url);
        if (v.type === 'VIDEO' && /^(PREVIEW|TRAILER)$/.test(v.role) && url) out.add(url);
      }
    }
    return [...out];
  });
  const src = urls.find(u => !skip.has(u));
  return src ? { src } : null;
}
async function xboxInfo(title, productId, year, lang, skip) {
  const hits = await memo(`xb:${region.cc()}:${productId || keyTitle(title)}:${year || ''}`, async () => {
    const market = `market=${region.cc()}&languages=${region.locLow()}`;
    let ids = [productId];
    if (!productId) {
      const q = encodeURIComponent(clean(title));
      const data = await getJ(`https://displaycatalog.mp.microsoft.com/v7.0/productFamilies/autosuggest?${market}&query=${q}&productFamilyNames=Games&mediaType=games`);
      ids = (data?.Results || []).flatMap(x => x.Products || []).filter(p => matchTitle(p.Title,title) &&
        /^[A-Z0-9]{12}$/.test(p.ProductId)).map(p=>p.ProductId).slice(0,3);
    }
    if (!ids.length) return [];
    const r = await request(`https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=${ids.join(',')}&${market}`);
    const found = [];
    for (const p of (await r.json()).Products || []) {
      if (!ids.includes(p.ProductId)) continue;
      const released = new Date(p.MarketProperties?.[0]?.OriginalReleaseDate).getFullYear();
      if (!productId && year && released && Math.abs(released-year) > 2) continue;
      for (const loc of p.LocalizedProperties || []) {
        if (!productId && !matchTitle(loc.ProductTitle,title)) continue;
        for (const clip of loc.CMSVideos || []) {
          if (!/^(hero)?trailer$/i.test(clip.VideoPurpose || '') || !mediaUrl(clip.DASH)) continue;
          found.push({name:clip.Caption, highlight:/hero/i.test(clip.VideoPurpose), dash_h264:clip.DASH});
        }
      }
    }
    return found;
  });
  return fromMovies(hits, lang, skip, {});
}

// q incluye siempre el título si está disponible, incluso en juegos de Steam.
// Las claves de tienda impiden confundir dos ediciones con el mismo título.
async function info(q) {
  if (!q) return null;
  const lang = LANG, title = String(q.title || '').trim().slice(0,200), year = +q.year || yearOf(title);
  const skip = new Set(Array.isArray(q.skip) ? q.skip.slice(0,12) : []);
  const xboxId = String(q.sku || '').match(/^x:([A-Z0-9]{12})$/)?.[1];
  const ps = q.store === 'ps' && storePage(q.url,'store.playstation.com',psPath);
  if (ps || xboxId || q.store === 'nintendo') {
    const native = await (ps ? psInfo(ps, skip) : xboxId ? xboxInfo(title,xboxId,year,lang,skip)
      : nintendoInfo(title,lang,year,skip,q.url)).catch(() => null);
    if (native) return native;
  }
  const id = steamId(q.id) || (title ? await findId(title,year) : null);
  if (id) {
    const s = await steamInfo(id, lang, skip).catch(() => null);
    if (s) return s;
  }
  if (!title || !base(title)) return null;
  const options = [];
  if (!xboxId && q.store !== 'nintendo') options.push(xboxInfo(title,null,year,lang,skip));
  if (!ps && q.store !== 'nintendo') {
    // Si la búsqueda de precios ya tiene la ficha exacta no hace falta volver a buscarla.
    const known = require('./consoleprices').known(title,['ps'],year)?.ps?.v;
    if (known && !year && matchTitle(known.title,title)) options.push(psInfo(known.url,skip));
  }
  const found = await Promise.any(options.map(async p => {
    const hit = await p;
    if (!hit) throw new Error('Sin tráiler');
    return hit;
  })).catch(() => null);
  if (found || id || q.store === 'nintendo') return found;
  return nintendoInfo(title,lang,year,skip).catch(() => null);
}

async function download(id, file, lang) {
  const inf = await steamInfo(id, lang, new Set());
  if (!inf?.video) return false;
  const tr = inf.backup || inf.video;
  const parts = [await mediaBytes(tr.init)];
  for (const u of tr.segs.slice(0,Math.ceil(SECONDS/3))) parts.push(await mediaBytes(u));
  fs.writeFileSync(file + '.tmp', Buffer.concat(parts));
  fs.renameSync(file + '.tmp', file);
  return true;
}
function cleanup() {
  try {
    const fl = fs.readdirSync(dir()).filter(f => f.endsWith('.mp4')).map(f => ({ f, t: fs.statSync(path.join(dir(), f)).mtimeMs })).sort((a, b) => b.t - a.t);
    for (const x of fl.slice(MAX_FILES)) fs.unlinkSync(path.join(dir(), x.f));
  } catch {}
}

const pending = new Map();
async function get(q) {
  const lang = LANG, id = steamId(q?.id) || (q?.title ? await findId(q.title,+q.year || null) : null);
  if (!id) return null;
  const file = path.join(dir(), id + '.' + lang + '.mp4');
  if (fs.existsSync(file)) {
    try {
      if (fs.statSync(file).size > 1024) {
        const now = new Date();
        fs.utimesSync(file, now, now);
        return pathToFileURL(file).href;
      }
    } catch {}
  }
  if (q.cachedOnly) return null;
  if (!pending.has(file)) pending.set(file, (async () => {
    try {
      if (!await download(id,file,lang)) return null;
      cleanup();
      return pathToFileURL(file).href;
    } catch { return null; } finally { pending.delete(file); }
  })());
  return pending.get(file);
}

async function seg(url) {
  if (typeof url !== 'string' || url.length > 4096) throw new Error('Dirección de vídeo no permitida');
  return new Uint8Array(await mediaBytes(url));
}

// Para el reproductor oficial de YouTube a pantalla completa. Sólo se usan los
// enlaces publicados en la ficha del juego por el editor o por Wikidata.
const ytId = /^[A-Za-z0-9_-]{11}$/;
async function pageVideos(url) {
  return memo('yt:'+url, async () => {
    const html = (await (await request(url)).text()).replace(/\\\//g,'/');
    const ids = new Map();
    const re = /(?:youtube(?:-nocookie)?\.com\/embed\/|["']?video_id["']?\s*:\s*["'])([\w-]{11})(?![\w-])/gi;
    for (const match of html.matchAll(re)) {
      // Algunas fichas colocan la última charla de los desarrolladores
      // delante del tráiler de lanzamiento. Leer sólo el texto de su enlace.
      const link = html.slice(match.index,match.index+460).split(/<\/a>|<\/iframe>/i)[0];
      const label = link.match(/(?:alt|title)=["']([^"']+)/i)?.[1] || '';
      const rank = /\b(tr[aá]iler|launch|lanzamiento)\b/i.test(label) ? 2 :
        /\b(connect|direct|entrevista|interview|showcase)\b/i.test(label) ? -1 : 0;
      ids.set(match[1], Math.max(rank, ids.get(match[1]) ?? -1));
    }
    return [...ids].sort((a,b) => b[1]-a[1]).slice(0,4).map(([id]) => id);
  });
}
const ninLang = lang => ['es','fr','de','it','pt','ru'].includes(lang) ? lang : 'en';
async function ninDocs(title, lang, year) {
  const j = await getJ(`https://searching.nintendo-europe.com/${lang}/select?q=${encodeURIComponent(title)}&fq=type:GAME&rows=10&wt=json&fl=title,url,system_names_txt,title_master_s,dates_released_dts`);
  const rank = x => /switch 2/i.test(x.system_names_txt) ? 0 : /switch/i.test(x.system_names_txt) ? 1 : 2;
  return (j.response?.docs || []).filter(x => {
    const y = new Date(x.dates_released_dts?.[0]).getFullYear();
    return x.url && (matchTitle(x.title,title) || matchTitle(x.title_master_s,title)) && (!year || !y || y <= year + 2);
  }).sort((a,b) => rank(a) - rank(b));
}
// En la eShop europea hay fichas con reproductor de YouTube y otras sin
// vídeo. La americana publica MP4. El HTML incluye también recomendaciones,
// así que sólo sirve la galería del producto, con su NSUID en la ruta.
async function nintendoInfo(title,lang,year,skip,page) {
  if (!title) return null;
  const list = await ninDocs(title,ninLang(lang),year);
  const link = ninPage(page);
  const doc = (link && list.find(d => ninPage(d.url) === link)) || list[0];
  if (!doc?.title_master_s || !/switch/i.test(doc.system_names_txt)) return null;
  const name = clean(doc.title_master_s);
  const slug = norm(name).replace(/ /g,'-') + (/switch 2/i.test(doc.system_names_txt) ? '-switch-2' : '-switch');
  if (!/^[a-z0-9][a-z0-9-]{1,200}$/.test(slug)) return null;
  const urls = await memo('noa:'+slug,async () => {
    const html = await (await request(`https://www.nintendo.com/us/store/products/${slug}/`,4000)).text();
    const tag = html.match(/<script[^>]+id="__NEXT_DATA__"[^>]*>([\s\S]+?)<\/script>/i);
    if (!tag) return null;
    const products = JSON.parse(tag[1]).props?.pageProps?.initialApolloState || {};
    const p = Object.values(products).find(v => v?.urlKey === slug && matchTitle(v.name,name));
    if (!p?.nsuid) return [];
    const out = [];
    for (const item of p.productGallery || []) {
      if (item?.resourceType !== 'video') continue;
      const m = String(item.publicId).match(/^\/store\/software\/switch2?\/(\d+)\/Video\/[a-f0-9]{32,}$/i);
      if (m && m[1] === String(p.nsuid)) out.push('https://assets.nintendo.com/video/upload' + m[0] + '.mp4');
    }
    return out;
  });
  const src = urls?.find(u => !skip.has(u));
  return src ? {src} : null;
}
async function ninVideos(title, lang, skip, year) {
  const docs = await ninDocs(title,lang,year);
  for (const d of docs.slice(0,3)) {
    const url = ninPage(d.url);
    if (!url) continue;
    const ids = await pageVideos(url).catch(() => []);
    const hit = ids.find(id => !skip.has(id));
    if (hit) return hit;
  }
  return null;
}
function ninPage(url) {
  return storePage(String(url).startsWith('/') ? 'https://www.nintendo.com' + url : url, 'www.nintendo.com', /^\/[a-z]{2}-[a-z]{2}\/[^?#]+\.html$/i);
}
async function wdVideo(title, lang, year, skip) {
  if (!/^[a-z]{2}$/.test(lang)) return null;
  const v = JSON.stringify(title);
  const q = `SELECT DISTINCT ?g ?y ?date WHERE { VALUES ?label { ${v}@en ${v}@${lang} } ?g rdfs:label ?label ; wdt:P31 wd:Q7889 ; wdt:P1651 ?y . OPTIONAL { ?g wdt:P577 ?date } } LIMIT 10`;
  const j = await getJ('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(q));
  const rows = (j.results?.bindings || []).filter(r => ytId.test(r.y?.value) && (!year || !r.date?.value || Math.abs(parseInt(r.date.value,10)-year)<=2));
  if (new Set(rows.map(r => r.g?.value)).size !== 1) return null;
  return rows.find(r => !skip.has(r.y.value))?.y.value || null;
}
async function yt(q) {
  const title = clean(typeof q === 'string' ? q : q?.title).slice(0,200);
  const lang = LANG, year = +q?.year || yearOf(title);
  const skip = new Set(Array.isArray(q?.skip) ? q.skip.slice(0,12) : []);
  if (!title) return null;
  // Algunas fichas sin vídeos en Steam sí los tienen en la web del editor.
  let page = q?.store === 'nintendo' && ninPage(q.url);
  if (String(q?.id) === '1665460' || keyTitle(title) === 'efootball') {
    page = `https://www.konami.com/efootball/${lang === 'es' ? 'es' : 'en'}/`;
  }
  if (page) {
    const videos = await pageVideos(page).catch(() => []);
    const hit = videos.find(id => !skip.has(id));
    if (hit) return hit;
  }
  for (const l of new Set([ninLang(lang),'en'])) {
    const id = await ninVideos(title,l,skip,year).catch(() => null);
    if (id) return id;
  }
  return wdVideo(title,lang,year,skip).catch(() => null);
}
// Fondos buenos para un juego (cuando su imagen es pequeña o cuadrada): el arte grande de Steam
async function art(title) {
  const out = [];
  try {
    const id = await findId(title);
    if (id) { const x = await steamAssets(id); out.push(...[x.hero, `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/library_hero.jpg`, x.bg].filter(Boolean)); }
  } catch {}
  // (11-12-2026) si no está en Steam (Fortnite), la imagen grande de su ficha en Microsoft Store
  if (!out.length) { const m = await msArt(title); if (m.hero) out.push(m.hero); }
  return out;
}
// (11-12-2026, el usuario: «Fortnite no sé por qué no tiene ni portada») los juegos que no están en Steam y cuya tienda no da carátula
// (Fortnite, de Epic): la de su ficha en Microsoft Store (su catálogo público, el mismo que ya se usa para las de Riot y los precios de
// Xbox), solo si se llama igual. → { cover: el póster vertical, hero: la imagen grande } (vacío si no está; sin conexión, a la próxima)
const msCache = new Map();
async function msArt(title) {
  const k = norm(title);
  if (!k) return {};
  if (msCache.has(k)) return msCache.get(k);
  let out = {};
  try {
    const s = await getJ(`https://displaycatalog.mp.microsoft.com/v7.0/productFamilies/autosuggest?market=US&languages=en-us&query=${encodeURIComponent(title)}&productFamilyNames=Games&mediaType=games`);
    const hit = (((s && s.Results) || [])[0] || {}).Products || [], p = hit.find(x => norm(x.Title) === k) || hit.find(x => base(x.Title) === base(title));
    if (p && /^[A-Z0-9]{12}$/.test(String(p.ProductId))) {
      const d = await getJ(`https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=${p.ProductId}&market=US&languages=en-us`);
      const im = ((((d && d.Products) || [])[0] || {}).LocalizedProperties || [])[0] || {};
      const pick = n => { const i = (im.Images || []).find(x => x && x.ImagePurpose === n && typeof x.Uri === 'string'); return i ? 'https:' + i.Uri.replace(/^https?:/, '') : null; };
      out = { cover: pick('Poster'), hero: pick('SuperHeroArt') || pick('TitledHeroArt') };
    }
  } catch { return {}; }
  msCache.set(k, out);
  return out;
}
// Imágenes de un juego de Steam con su dirección real (los juegos nuevos las tienen en carpetas con código)
const assetCache = new Map();
async function steamAssets(id) {
  if (assetCache.has(id)) return assetCache.get(id);
  if (falloHace('a' + id)) return {};
  let out = {};
  try {
    const q = encodeURIComponent(JSON.stringify({ ids: [{ appid: +id }], context: { language: 'spanish', country_code: 'ES' }, data_request: { include_assets: true } }));
    const it = ((await getJ(`https://api.steampowered.com/IStoreBrowseService/GetItems/v1?input_json=${q}`)).response.store_items || [])[0];
    const a = it && it.assets;
    if (a && a.asset_url_format) {
      const u = f => f ? 'https://shared.akamai.steamstatic.com/store_item_assets/' + a.asset_url_format.replace('${FILENAME}', f) : null;
      out = { cover: u(a.library_capsule_2x || a.library_capsule), hero: u(a.library_hero_2x || a.library_hero), bg: u(a.page_background) };
    }
  } catch { fallo('a' + id); return {}; }
  assetCache.set(id, out);
  return out;
}
// Carátula vertical para un juego, buscándolo por su nombre: la de Steam y, si no tiene (juegos que ya no se venden, como DiRT 3, o
// de consola, como FIFA 23 o The Last of Us, que traen un icono cuadrado), la carátula de su artículo de Wikipedia (la caja del juego)
async function cover(title) {
  try {
    const id = await findId(title);
    if (id) {
      const c = (await steamAssets(id)).cover; if (c) return c;
      const u = `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/library_600x900.jpg`;
      if ((await fetch(u, { method: 'HEAD', headers: UA, signal: T() })).ok) return u;
    }
  } catch {}
  // (11-12-2026) no está en Steam (Fortnite): el póster de su ficha en Microsoft Store; si no, Wikipedia
  const m = await msArt(title);
  if (m.cover) return m.cover;
  try { return await wikiCover(title); } catch { return null; }
}
const EDITION_RX = /\s*[-–:]?\s*(nintendo switch 2 edition|complete edition|game of the year edition|goty edition|goty|remastered|definitive edition|deluxe edition|standard edition|ultimate edition|edici[oó]n [a-z ]+|remasterizado)$/i;
const CORE_SKIP = new Set(['ea', 'sports', 'the', 'of', 'a', 'an', 'and', 'de', 'la', 'el', 'los', 'las', 'del', 'y', 'tom', 'clancys', 'sid', 'meiers', 'video', 'game']);
async function wikiCover(title) {
  const t = String(title).replace(/[™®©]/g, '').replace(EDITION_RX, '').replace(EDITION_RX, '').trim();
  const core = norm(t).split(' ').filter(w => w && !CORE_SKIP.has(w));
  if (!core.length) return null;
  const j = await getJ(`https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(t + ' video game')}&gsrlimit=6&prop=pageimages&piprop=original&pilicense=any&format=json`);
  const pages = Object.values((j.query || {}).pages || {}).sort((a, b) => a.index - b.index);
  let best = null;
  for (const p of pages) {
    const o = p.original; if (!o || !o.width || !o.height) continue;
    const r = o.width / o.height;
    if (r < 0.55 || r > 0.9) continue;   // (una caja: vertical)
    if (/\b(film|movie|franchise|series|soundtrack|character|album|novel|comics?)\b/i.test(p.title)) continue;
    const pw = norm(p.title.replace(/\(.*?\)/g, '')).split(' ').filter(w => w && !CORE_SKIP.has(w));
    if (!core.every(w => pw.includes(w))) continue;
    if (pw.some(w => /^\d+$/.test(w) && !core.includes(w))) continue;   // (otro de la saga)
    const extra = pw.length - core.length;
    // (12-12-2026) la caja de un juego no es una imagen libre (va en /wikipedia/en/): una de Commons, en un artículo que no es el del juego, es la foto de
    // otra cosa (en la sección PlayStation, la carátula de Roblox era la de una persona)
    if (extra && /\/wikipedia\/commons\//.test(o.source)) continue;
    if (!best || extra < best.extra) best = { extra, url: o.source.replace(/\?utm_.*$/, '') };
  }
  return best ? best.url : null;
}
module.exports = { get, info, seg, yt, art, cover, setLang, findId, lang: () => LANG };
