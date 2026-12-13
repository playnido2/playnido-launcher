// Mini tráilers: los primeros ~20 s del tráiler de Steam, solo imagen (sin sonido), 720p, guardados en disco.
// Steam ya no da MP4: da DASH (trozos fMP4 de 3 s). Se descargan el inicio y los primeros trozos y se juntan en un .mp4.
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36' };
const SECONDS = 21, MAX_FILES = 80;
const T = () => AbortSignal.timeout(20000);
// (Wikipedia y Wikidata piden que los programas se identifiquen con su nombre y una web de contacto: https://meta.wikimedia.org/wiki/User-Agent_policy)
const WIKI_UA = { 'User-Agent': 'Playnido/1.0 (Windows game launcher; +https://playnido2.github.io/playnido/)' };
const uaFor = u => /^https:\/\/([a-z0-9-]+\.)*(wikipedia|wikidata|wikimedia)\.org\//i.test(u) ? WIKI_UA : UA;
const getJ = async u => { const r = await fetch(u, { headers: uaFor(u), signal: T() }); if (!r.ok) throw new Error(String(r.status)); return r.json(); };
const getT = async u => { const r = await fetch(u, { headers: UA, signal: T() }); if (!r.ok) throw new Error(String(r.status)); return r.text(); };
const getB = async u => { const r = await fetch(u, { headers: UA, signal: T() }); if (!r.ok) throw new Error(String(r.status)); return Buffer.from(await r.arrayBuffer()); };
const norm = t => String(t || '').replace(/[™®©]/g, '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const attrs = s => Object.fromEntries([...s.matchAll(/(\w+)="([^"]*)"/g)].map(m => [m[1], m[2]]));

// Idioma de los tráilers: el de Playnido (Ajustes → Idioma de los tráilers; si no se ha elegido, el de Windows).
// Steam da el vídeo en ese idioma si el estudio lo ha subido (l=…); en YouTube se busca y se prefiere el doblado o subtitulado.
const LANGS = {
  es: { steam: 'spanish', hl: 'es', gl: 'ES', q: 'tráiler oficial', good: /\b(espanol|castellano|doblado|subtitulado|trailer de|trailer oficial|de lanzamiento|presentacion|anuncio|avance|es)\b/, bad: /\b(official|launch trailer|reveal trailer|announcement|gameplay trailer|story trailer|bande annonce|offizieller)\b/ },
  en: { steam: 'english', hl: 'en', gl: 'US', q: 'official trailer', good: /\b(official|launch|reveal|announcement|english)\b/, bad: /\b(espanol|castellano|doblado|subtitulado|trailer de|bande annonce|offizieller|ufficiale)\b/ },
  fr: { steam: 'french', hl: 'fr', gl: 'FR', q: 'bande annonce officielle', good: /\b(bande annonce|officielle|francais|vf|vostfr|fr)\b/, bad: /\b(espanol|castellano|official trailer|offizieller|ufficiale)\b/ },
  de: { steam: 'german', hl: 'de', gl: 'DE', q: 'offizieller trailer', good: /\b(offizieller|deutsch|de|launch trailer deutsch)\b/, bad: /\b(espanol|castellano|bande annonce|ufficiale)\b/ },
  it: { steam: 'italian', hl: 'it', gl: 'IT', q: 'trailer ufficiale', good: /\b(ufficiale|italiano|ita|it)\b/, bad: /\b(espanol|castellano|bande annonce|offizieller)\b/ },
  pt: { steam: 'brazilian', hl: 'pt', gl: 'BR', q: 'trailer oficial', good: /\b(oficial|dublado|legendado|portugues|pt br|br)\b/, bad: /\b(espanol|castellano|bande annonce|offizieller|ufficiale)\b/ },
  zh: { steam: 'schinese', hl: 'zh-CN', gl: 'HK', q: '官方预告片', good: /\b(chinese|zh)\b/, bad: /\b(espanol|castellano|bande annonce|offizieller)\b/ },
  ja: { steam: 'japanese', hl: 'ja', gl: 'JP', q: '公式トレーラー', good: /\b(japanese|jp)\b/, bad: /\b(espanol|castellano|bande annonce|offizieller)\b/ },
  ko: { steam: 'koreana', hl: 'ko', gl: 'KR', q: '공식 트레일러', good: /\b(korean|kr)\b/, bad: /\b(espanol|castellano|bande annonce|offizieller)\b/ },
  tr: { steam: 'turkish', hl: 'tr', gl: 'TR', q: 'resmi fragman', good: /\b(resmi|fragman|turkce|tr)\b/, bad: /\b(espanol|castellano|bande annonce|offizieller)\b/ },
  ru: { steam: 'russian', hl: 'ru', gl: 'RU', q: 'официальный трейлер', good: /\b(russian|ru)\b/, bad: /\b(espanol|castellano|bande annonce|offizieller)\b/ },
};
let LANG = 'es';
function setLang(l) { l = String(l || '').toLowerCase().slice(0, 2); LANG = LANGS[l] ? l : 'es'; }
const L = () => LANGS[LANG];
// De los vídeos de Steam, el de tu idioma si lo hay (por su nombre: «… (ES)», «Spanish»…); si no, el destacado
const OTHER_TAG = /(^|[^a-z])(jp|ja|japanese|fr|french|de|german|it|italian|pt|br|brazil|ru|russian|kr|korean|cn|chinese|zh|es|esp|spanish|en|english)([^a-z]|$)/i;
const MY_TAG = { es: /(^|[^a-z])(es|esp|spanish|espa[nñ]ol|castellano)([^a-z]|$)/i, en: /(^|[^a-z])(en|english)([^a-z]|$)/i, fr: /(^|[^a-z])(fr|french|fran[cç]ais)([^a-z]|$)/i,
  de: /(^|[^a-z])(de|german|deutsch)([^a-z]|$)/i, it: /(^|[^a-z])(it|italian|italiano)([^a-z]|$)/i, pt: /(^|[^a-z])(pt|br|brazil|portugu[eê]s)([^a-z]|$)/i,
  // (12-12-2026: faltaban estos cinco y en ellos no salía ningún tráiler de Steam)
  zh: /(^|[^a-z])(cn|zh|chs|s?chinese)([^a-z]|$)|中文|简体/i, ja: /(^|[^a-z])(jp|ja|japanese)([^a-z]|$)|日本語/i, ko: /(^|[^a-z])(kr|ko|koreana?)([^a-z]|$)|한국어/i,
  tr: /(^|[^a-z])(tr|turkish)([^a-z]|$)|t[uü]rk[cç]e/i, ru: /(^|[^a-z])(ru|russian)([^a-z]|$)|русск/i };
function pickMovie(movies) {
  const ok = movies.filter(x => x.dash_h264);
  if (!ok.length) return null;
  const sc = x => (MY_TAG[LANG].test(x.name || '') ? 4 : OTHER_TAG.test(x.name || '') ? -3 : 0) + (x.highlight ? 1 : 0);
  return ok.map((x, i) => ({ x, s: sc(x) - i * 0.01 })).sort((a, b) => b.s - a.s)[0].x;
}

let dirPath = null;
function dir() {
  if (!dirPath) { dirPath = path.join(app.getPath('userData'), 'trailers'); fs.mkdirSync(dirPath, { recursive: true }); }
  return dirPath;
}

// Juego de Steam por su nombre (para los de otras tiendas o consolas)
// Sin "Gold Edition", "Switch 2 Edition", "Remastered"...: "Resident Evil 4 Gold Edition" (Switch 2) = "Resident Evil 4" de Steam
const base = t => norm(String(t || '').replace(/\([^)]*\)/g, ' ')).replace(/\b(nintendo switch( 2)?|switch 2|ps[45]|playstation [45]|xbox series x s|xbox one)\b/g, ' ')
  .replace(/\b(standard|digital|deluxe|premium|ultimate|gold|complete|definitive|enhanced|edition|edicion|version)\b/g, ' ').replace(/\s+/g, ' ').trim();
const steamYear = async id => {
  try { const d = (await getJ(`https://store.steampowered.com/api/appdetails?appids=${id}&filters=release_date&cc=es`))[id]; const m = d && d.success && String((d.data.release_date || {}).date || '').match(/(\d{4})/); return m ? +m[1] : null; } catch { return null; }
};
// (demos y nombres con añadidos: «Demo de Star Wars Outlaws», «Fortnite para Nintendo Switch», «… + A NEW POWER AWAKENS SET»): si con el
// nombre tal cual no hay tráiler, se busca con el del juego solo
const clean = t => String(t || '').replace(/[™®©]/g, '').replace(/\s+\+\s+.*$/, '').replace(/\b(demo|trial|prueba)\b(\s+(de|of))?/gi, ' ')
  .replace(/\b(para|for|pour|für|per)\s+nintendo switch( 2)?\b/gi, ' ').replace(/[:\-–]\s*$/, '').replace(/\s+/g, ' ').trim();
const idCache = new Map();
// (un fallo de la red no es un «no está»: se vuelve a mirar pasado un minuto; antes se quedaba sin tráiler ni fondo hasta cerrar Playnido)
const fallos = new Map(), falloHace = k => Date.now() < (fallos.get(k) || 0), fallo = k => { fallos.set(k, Date.now() + 60e3); };
// year: año de la versión de consola (si se sabe). Si el juego de Steam con ese nombre salió después, es un remake
// (o al revés): se busca el otro ("Resident Evil 4 (2005)") y, si no lo hay, no se pone tráiler antes que uno equivocado.
async function findId(title, year) {
  const id = await findId1(title, year);
  const c = clean(title);
  return id || (c && c !== String(title).trim() ? findId1(c, year) : id);   // (undefined: no se ha podido mirar -sin red, Steam con demasiadas peticiones-; null: no está)
}
async function findId1(title, year) {
  const n = norm(title), ck = n + '|' + (year || '');
  if (idCache.has(ck)) return idCache.get(ck);
  if (falloHace(ck)) return undefined;
  let id = null;
  try {
    const j = await getJ(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(title)}&l=spanish&cc=ES`);
    let items = j.items || [];
    if (!items.some(i => norm(i.name) === n) && base(title) !== n) items = items.concat((await getJ(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(base(title))}&l=spanish&cc=ES`)).items || []);
    const same = items.filter(i => norm(i.name) === n);
    const cands = [...same, ...items.filter(i => !same.includes(i) && base(i.name) === base(title))];
    for (const it of cands) {
      if (year) {
        const tag = (String(it.name).match(/\((\d{4})\)/) || [])[1];   // "Resident Evil 4 (2005)": el original
        const sy = tag ? +tag : await steamYear(it.id);
        if (sy && sy > year + 1) continue;   // salió en Steam después que en consola: otro juego (un remake)
      }
      id = String(it.id); break;
    }
  } catch { fallo(ck); return undefined; }
  idCache.set(ck, id);
  return id;
}

async function download(id, file) {
  const d = (await getJ(`https://store.steampowered.com/api/appdetails?appids=${id}&filters=movies&cc=es&l=${L().steam}`))[id];
  const movies = (d && d.success && d.data && d.data.movies) || [];
  const m = pickMovie(movies);
  if (!m) return false;
  const mpd = await getT(m.dash_h264);
  const base = m.dash_h264.split('?')[0].replace(/[^/]+$/, '');
  const vset = (mpd.match(/<AdaptationSet[^>]*contentType="video"[\s\S]*?<\/AdaptationSet>/) || [])[0];
  if (!vset) return false;
  const reps = [...vset.matchAll(/<Representation([^>]*)>\s*<SegmentTemplate([^>]*)>/g)].map(x => ({ r: attrs(x[1]), s: attrs(x[2]) }));
  if (!reps.length) return false;
  // 720p (o la más cercana por debajo)
  reps.sort((a, b) => (+b.r.height || 0) - (+a.r.height || 0));
  const rep = reps.find(x => +x.r.height <= 720) || reps[reps.length - 1];
  const dm = (mpd.match(/mediaPresentationDuration="PT(?:(\d+)H)?(?:(\d+)M)?([\d.]+)S"/) || []);
  const total = (+dm[1] || 0) * 3600 + (+dm[2] || 0) * 60 + (+dm[3] || 0);
  const seg = (+rep.s.duration || 3000000) / (+rep.s.timescale || 1000000);
  const n = Math.max(1, Math.min(Math.ceil(SECONDS / seg), total ? Math.floor(total / seg) : 99));
  const sub = (t, num) => t.replace('$RepresentationID$', rep.r.id).replace(/\$Number%0(\d+)d\$/, (_, w) => String(num).padStart(+w, '0')).replace('$Number$', String(num));
  const start = +rep.s.startNumber || 1;
  const parts = [await getB(base + sub(rep.s.initialization, start))];
  for (let i = start; i < start + n; i++) parts.push(await getB(base + sub(rep.s.media, i)));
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
// q: { id } (Steam) o { title }. Devuelve la dirección file:// del vídeo o null.
async function get(q) {
  const id = (q && q.id && /^\d+$/.test(String(q.id))) ? String(q.id) : q && q.title ? await findId(q.title, +q.year || null) : null;
  if (!id) return null;
  const file = path.join(dir(), id + '.' + LANG + '.mp4'), none = path.join(dir(), id + '.' + LANG + '.none');
  if (fs.existsSync(file)) { try { const now = new Date(); fs.utimesSync(file, now, now); } catch {} return pathToFileURL(file).href; }
  if (fs.existsSync(none) && Date.now() - fs.statSync(none).mtimeMs < 7 * 864e5) return null;
  const pk = id + '.' + LANG;
  if (!pending.has(pk)) pending.set(pk, (async () => {
    try {
      const ok = await download(id, file);
      if (!ok) { fs.writeFileSync(none, ''); return null; }
      cleanup();
      return pathToFileURL(file).href;
    } catch { return null; } finally { pending.delete(pk); }
  })());
  return pending.get(pk);
}

// Tráiler completo (al entrar en un juego): 1080p con sonido, por trozos que el launcher va reproduciendo según llegan.
// Devuelve las direcciones de los trozos de imagen (la mejor calidad hasta 1080p) y de sonido, hasta 2 minutos.
const MAX_FULL = 120;
async function info(q) {
  const id = (q && q.id && /^\d+$/.test(String(q.id))) ? String(q.id) : q && q.title ? await findId(q.title, +q.year || null) : null;
  if (!id) return null;
  const d = (await getJ(`https://store.steampowered.com/api/appdetails?appids=${id}&filters=movies&cc=es&l=${L().steam}`))[id];
  const movies = (d && d.success && d.data && d.data.movies) || [];
  const m = pickMovie(movies);
  if (!m) return null;
  const mpd = await getT(m.dash_h264);
  const base = m.dash_h264.split('?')[0].replace(/[^/]+$/, '');
  const dm = (mpd.match(/mediaPresentationDuration="PT(?:(\d+)H)?(?:(\d+)M)?([\d.]+)S"/) || []);
  const total = (+dm[1] || 0) * 3600 + (+dm[2] || 0) * 60 + (+dm[3] || 0);
  const track = (type, maxH) => {
    const set = (mpd.match(new RegExp(`<AdaptationSet[^>]*contentType="${type}"[\\s\\S]*?</AdaptationSet>`)) || [])[0];
    if (!set) return null;
    const reps = [...set.matchAll(/<Representation([^>]*)>([\s\S]*?)<\/Representation>/g)].map(x => ({ r: attrs(x[1]), s: attrs((x[2].match(/<SegmentTemplate([^>]*)>/) || ['', ''])[1]) }))
      .filter(x => x.s.media);
    if (!reps.length) return null;
    reps.sort((a, b) => (+b.r.height || +b.r.bandwidth || 0) - (+a.r.height || +a.r.bandwidth || 0));
    const rep = maxH ? (reps.find(x => +x.r.height <= maxH) || reps[reps.length - 1]) : reps[0];
    const seg = (+rep.s.duration || 3000000) / (+rep.s.timescale || 1000000);
    const n = Math.max(1, Math.ceil(Math.min(total || MAX_FULL, MAX_FULL) / seg));
    const start = +rep.s.startNumber || 1;
    const sub = (t, num) => base + t.replace('$RepresentationID$', rep.r.id).replace(/\$Number%0(\d+)d\$/, (_, w) => String(num).padStart(+w, '0')).replace('$Number$', String(num));
    return { mime: rep.r.mimeType || (type + '/mp4'), codecs: rep.r.codecs, height: +rep.r.height || null, init: sub(rep.s.initialization, start),
      segs: Array.from({ length: n }, (_, i) => sub(rep.s.media, start + i)) };
  };
  const video = track('video', 1080), audio = track('audio');
  return video ? { id, video, audio } : null;
}
// Un trozo del tráiler (solo de los servidores de vídeo de Steam)
async function seg(url) {
  const u = new URL(url);
  if (u.protocol !== 'https:' || !/(^|\.)steamstatic\.com$/.test(u.hostname)) throw new Error('dirección no permitida');
  return new Uint8Array(await getB(url));
}

// (el usuario: «hazlo lo más legal posible») No se buscan tráilers en la web de YouTube: leer sus páginas de resultados va contra sus
// condiciones. (el usuario: «no hay tráilers de Nintendo, arréglalo») Para los juegos que no están en Steam, el vídeo oficial que el
// propio editor enseña en su ficha: el que Nintendo pone en la página del juego (nintendo.com, la misma búsqueda que los precios) y,
// si no, el tráiler que tiene apuntado Wikidata (P1651). Se ve con el reproductor de YouTube para webs (youtube-nocookie).
const ytCache = new Map();
async function ninVideo(title, lang) {
  lang = lang || (['es', 'en', 'fr', 'de', 'it', 'nl', 'pt', 'ru'].includes(LANG) ? LANG : 'en');
  const j = await getJ(`https://searching.nintendo-europe.com/${lang}/select?q=${encodeURIComponent(title)}&fq=type:GAME&rows=8&wt=json&fl=title,url,system_names_txt,title_master_s`);
  const n = norm(title), docs = ((j.response && j.response.docs) || []).filter(x => x.url);
  // (el usuario: «el tráiler de Ocarina of Time de Switch no va») un mismo nombre tiene varias fichas (Nintendo 64, Switch 2, 3DS…): primero
  // las de Switch, y si una no trae vídeo, la siguiente
  let c = docs.filter(x => norm(x.title) === n); if (!c.length) c = docs.filter(x => base(x.title) === base(title)); if (!c.length) c = docs.filter(x => norm(x.title).includes(n) || n.includes(norm(x.title)));
  const rank = x => { const sy = (x.system_names_txt || []).join(' '); return /switch 2/i.test(sy) ? 0 : /switch/i.test(sy) ? 1 : 2; };
  c = c.sort((a, b) => rank(a) - rank(b)).slice(0, 3);
  // (12-12-2026, revisión legal) el de YouTube de la ficha europea. Ya no el .mp4 de la eShop de Nintendo América (más calidad desde el
  // primer fotograma, pero su servidor solo lo daba a un navegador que se hiciera pasar por Chrome, y sus condiciones de uso prohíben
  // saltarse sus medidas -«bypass or circumvent»-). noaVideo se queda sin usar por si Nintendo da un día una forma permitida
  for (const d of c) {
    const h = await getT('https://www.nintendo.com' + d.url).catch(() => '');
    const m = h.match(/youtube(?:-nocookie)?\.com\/embed\/([A-Za-z0-9_-]{11})/) || h.match(/video_id'?\s*:\s*'([A-Za-z0-9_-]{11})'/);
    if (m) return m[1];
  }
  return null;
}
// eslint-disable-next-line no-unused-vars
async function noaVideo(enTitle, systems) {
  const slug = norm(String(enTitle).replace(/[–—]\s*nintendo switch 2 edition/i, '')).replace(/ /g, '-'); if (!slug) return null;
  const sufs = /switch 2/i.test(systems || '') ? ['-switch-2', '-switch', ''] : ['-switch', '-switch-2', ''];
  for (const s of sufs) {
    const h = await getT(`https://www.nintendo.com/us/store/products/${slug}${s}/`).catch(() => '');
    // (12-12-2026) la ficha ya no lo trae como «//store/software/…/Video/…» (eso ya no encontraba ninguno) sino en las galerías de la
    // página (publicId con resourceType «video»), donde también están las de los juegos que recomienda: solo vale el de este juego, el de
    // su nsuid (el de «analytics»). Una ficha que existe pero no tiene vídeo: no se miran las demás
    const ns = (h.match(/"analytics":\{[^{}]*"product":\{[^{}]*"nsuid":"(\d{10,20})"/) || [])[1];
    const m = ns && h.match(new RegExp(`"publicId":"\\/?(store\\/software\\/[a-z0-9]+\\/${ns}\\/Video\\/[a-f0-9]{32,})","resourceType":"video"`));
    if (m) return 'https://assets.nintendo.com/video/upload/' + m[1];
    if (ns) return null;
    const old = h.match(/\/\/(store\/software\/[a-z0-9]+\/\d+\/Video\/[a-f0-9]{32,})/);   // (las fichas de antes, sin «analytics»)
    if (old) return 'https://assets.nintendo.com/video/upload/' + old[1];
  }
  return null;
}
async function wdVideo(title) {
  const q = `SELECT ?y WHERE { ?g rdfs:label ${JSON.stringify(String(title))}@en ; wdt:P31 wd:Q7889 ; wdt:P1651 ?y } LIMIT 1`;
  const j = await getJ('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(q));
  const b = ((j.results || {}).bindings || [])[0];
  return b && /^[A-Za-z0-9_-]{11}$/.test(b.y.value) ? b.y.value : null;
}
async function yt(title) {
  const t = String(title || '').trim(); if (!t) return null;
  const k = LANG + '|' + norm(t);
  // (si no se encontró, se vuelve a mirar pasado un rato; si falló por la red, a la siguiente: antes un corte dejaba el juego sin tráiler
  // hasta cerrar Playnido)
  const c = ytCache.get(k); if (c && (c.id || Date.now() - c.t < 30 * 60e3)) return c.id;
  let id = null, err = false;
  try { id = await ninVideo(t); } catch { err = true; }
  if (!id && LANG !== 'en') try { id = await ninVideo(t, 'en'); } catch { err = true; }   // (el nombre en inglés: «Kirby and the Forgotten Land»)
  if (!id) try { id = await wdVideo(t); } catch {}
  if (!id) { const c2 = clean(t); if (c2 && c2 !== t) id = await yt(c2); }
  if (id || !err) ytCache.set(k, { id, t: Date.now() });
  return id;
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
