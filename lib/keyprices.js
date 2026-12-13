// Instant Gaming (web de CLAVES) en el comparador de la Tienda y en Tienda › Saldo.
// (revisión legal, 10-12-2026) Antes, Playnido leía sus páginas de búsqueda (y las de Eneba) haciéndose pasar por Chrome para sacar los
// precios. Su robots.txt no deja leer esas páginas («Disallow: /es/busquedas/», «Disallow: /en/search/»…), en la UE las bases de datos
// tienen un derecho propio (Directiva 96/9, art. 7) y no hay un feed ni una API de precios para sus afiliados. Así que ya no se lee nada
// de su web: sale como enlace («Ver precio en Instant Gaming») y se abre con el código de afiliado de Playnido (lib/affiliate.js), si
// está activado. Y, desde el 11-12-2026, con su precio cuando su extensión lo da (ver igPrice, abajo).
const region = require('./region');
// (la región: Ajustes › Región) su web en el idioma de ese país si la tiene (si no, la inglesa); la página de búsqueda se llama distinto
// en cada idioma
const IG_SEARCH = { es: 'busquedas', en: 'search', fr: 'rechercher', de: 'suche', it: 'ricerca', pt: 'pesquisar', nl: 'zoek' };
// Lo que se busca para las tarjetas de saldo de cada consola (los nombres que usa Instant Gaming)
const GIFT_Q = { ps: 'PlayStation Store', nintendo: 'Nintendo eShop', xbox: 'Xbox Live' };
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
// (12-12-2026, el usuario: «En lo de Instant Gaming separa los enlaces que aparecen en su apartado por consolas, es decir, que su enlace te
// lleve directo a ver el precio de Xbox, Play, Nintendo o PC») su búsqueda, con el filtro de plataforma de su propia web: platform[]=, el
// mismo que pone su lista «Platforms» de la búsqueda (varios a la vez suman). Sus números: PC 1, Switch 4, Switch 2 5, PS4 8, PS5 9,
// Xbox One 11, Xbox Series X|S 12 (su window.filtersConfiguration, 11-12-2026). Si un día los cambia, su búsqueda puede salir vacía con
// el filtro: se cambian aquí
const IG_PLAT = { pc: [1], ps: [8, 9], xbox: [11, 12], nintendo: [4, 5] };
// La búsqueda de Instant Gaming de ese juego (o, con gift, la de las tarjetas de saldo de esa consola); plat: solo los de esa plataforma
// (pc, ps, xbox, nintendo)
function igUrl(title, gift, plat) {
  const l = region.igLang(), q = gift ? GIFT_Q[gift] || 'gift card' : cleanTitle(title);
  const p = !gift && Array.isArray(IG_PLAT[plat]) ? IG_PLAT[plat].map(n => '&platform%5B%5D=' + n).join('') : '';
  return `https://www.instant-gaming.com/${l}/${IG_SEARCH[l] || 'search'}/?query=${encodeURIComponent(q)}${p}`;
}

// ---------- el precio de Instant Gaming, con el servicio de su extensión oficial ----------
// (11-12-2026, el usuario: «Siguen sin aparecer los precios de las tiendas de claves y es lo que más necesito porque es lo que me da dinero
// con mis enlaces de afiliado»; «instant es la más importante y ya tengo enlace de afiliado». Instant Gaming no da un feed ni una API de
// precios a sus afiliados -su panel no tiene; se le ha pedido por correo-; se le explicó que esto usa un servicio sin documentar y sin
// permiso escrito de Instant Gaming, y eligió «Encenderlo ya») La extensión oficial de Instant Gaming para el navegador (y el plugin libre
// instant-gaming-price-millennium) pregunta a https://www.instant-gaming.com/ext_api/ (process=find_game) por el número de Steam de un
// juego, y contesta con su precio, su descuento, si hay existencias y su ficha. Su robots.txt no lo prohíbe y sus condiciones no prohíben
// el uso automático. Playnido hace lo mismo, con cuidado:
//  - desde este PC (nunca desde el servidor de Playnido ni en masa) y solo al abrir la ficha de un juego; las tarjetas de la Tienda solo
//    enseñan lo ya guardado (igCached);
//  - una petición cada vez, con IG_GAP entre ellas y como mucho IG_HOUR por hora; lo encontrado vale 6 horas y lo no encontrado, 24 (en las consolas, 3 días); si
//    dice que no (403), se le deja en paz 24 horas; si dice que son muchas (429), lo que pida o 1 hora, y el doble cada vez que se repita,
//    hasta 24; si le falla a él (5xx), 15 minutos y el doble cada vez;
//  - (12-12-2026, el usuario: «me han cargado 2 precios de claves de Instant Gaming y de repente han dejado de aparecer») antes, UNA respuesta
//    que no se entendía -la de un solo juego- apagaba los precios de todos durante 24 horas. Ahora es cosa de ese juego (no se vuelve a
//    preguntar por él en 24 horas) y solo si pasa con 4 juegos seguidos -su servicio ha cambiado- se deja todo 24 horas. Y mientras no se
//    puede preguntar (en pausa, tope por hora, sin conexión), lo último que se supo, si es de hoy (IG_STALE), sigue saliendo;
//  - dice quién pregunta: medium=playnido;
//  - su precio y su descuento tal cual, con su nombre («Instant Gaming»), y solo si tiene existencias (si lo vende pero está agotado, «Sin
//    stock»: { out: true }); su ficha, solo si es de
//    https://www.instant-gaming.com. Al abrirla se le pone el código de afiliado de Playnido como a cualquier enlace suyo (affiliate.js);
//  - se apaga desde el servidor de Playnido al momento, sin publicar nada (/v1/flags → ig; ver server/worker.js), por si Instant Gaming no
//    lo quiere. Sin conexión vale lo último que se supo; si nunca se supo, encendido.
// Por el nombre solo se pregunta si el juego no es de Steam, y solo vale si contesta con ese mismo nombre: buscando por el nombre, su
// servicio da a veces otra cosa (con «Kingdom Come: Deliverance II» daba un DLC suyo).
// (PLAYNIDO_IG_API: solo para probar con un servicio de mentira)
const IG_API = process.env.PLAYNIDO_IG_API || 'https://www.instant-gaming.com/ext_api/';
const IG_M = 4;   // (cómo se ha buscado: 2 = por el número de Steam y, si no, por el nombre; 3 = y lo agotado se apunta como agotado; 4 = sin pedir solo claves de Steam)
const IG_OK = 6 * 3600e3, IG_NONE = 24 * 3600e3, IG_PAUSE = 24 * 3600e3, IG_STALE = 7 * 86400e3, IG_NET = 2 * 60e3, IG_GAP = 1000, IG_HOUR = 150, IG_GONE = 72 * 3600e3, IG_FLAGS = 6 * 3600e3;
const UA = { 'User-Agent': 'Playnido/1.0 (Windows game launcher; +https://playnido2.github.io/playnido/)', Accept: 'application/json' };
// (al registro de Playnido, error.log: main.js pone log; antes solo iba a la consola y no se podía saber por qué se había parado)
let logTo = null;
const logErr = m => { try { if (logTo) logTo('[instant gaming] ' + m); else if (require('electron').app) console.error('[ig] ' + m); } catch {} };
const setLog = f => { logTo = f; };
const igFile = () => { try { return require('path').join(require('electron').app.getPath('userData'), 'instantgaming.json'); } catch { return null; } };
let igDisk = null, igSaveT = null;
function igLoad() {
  if (igDisk) return igDisk;
  igDisk = { v: {}, pause: 0, flag: null };
  try { const j = JSON.parse(require('fs').readFileSync(igFile(), 'utf8')); if (j && j.v && typeof j.v === 'object' && !Array.isArray(j.v)) Object.assign(igDisk, j); } catch {}
  if (!igDisk.v || typeof igDisk.v !== 'object') igDisk.v = {};
  // (12-12-2026: una pausa de 24 h de las de antes -sin motivo apuntado, quizá por un solo juego-: como mucho 1 hora desde que empezó)
  if (igDisk.pause && !igDisk.why) igDisk.pause = Math.min(igDisk.pause, igDisk.pause - IG_PAUSE + 3600e3);
  return igDisk;
}
function igSave() {
  clearTimeout(igSaveT);
  igSaveT = setTimeout(() => {
    const d = igLoad(), now = Date.now();
    for (const [k, e] of Object.entries(d.v)) if (!e || !(now - e.at < 8 * 86400e3)) delete d.v[k];
    const ks = Object.keys(d.v);
    if (ks.length > 3000) ks.sort((a, b) => d.v[a].at - d.v[b].at).slice(0, ks.length - 3000).forEach(k => delete d.v[k]);
    try { const f = igFile(); if (f) require('fs').writeFile(f, JSON.stringify(d), () => {}); } catch {}
  }, 1500);
}
// ¿Encendido? (el interruptor del servidor de Playnido: lo último que se supo; se vuelve a mirar cada 6 horas, sin esperar)
let flagAsk = 0;
function igOn() {
  const d = igLoad();
  if (Date.now() - flagAsk > 10 * 60e3 && !(d.flag && Date.now() - d.flag.at < IG_FLAGS)) {
    flagAsk = Date.now();
    (async () => {
      const r = await require('./srv').fetch('/v1/flags', { headers: UA }, 8000);
      if (!r.ok) return;
      const j = await r.json();
      if (j && typeof j.ig === 'boolean') { const was = d.flag && d.flag.ig; d.flag = { ig: j.ig, igc: j.igc === true, at: Date.now() }; igSave(); if (was !== j.ig) logErr('interruptor del servidor: ' + (j.ig ? 'encendido' : 'APAGADO')); }
    })().catch(() => {});
  }
  return !d.flag || d.flag.ig !== false;
}
// (12-12-2026, revisión legal antes de compartirlo; el usuario: «quiero que sea lo más legal que se pueda») el permiso por escrito de Instant
// Gaming (ticket 13897126, 11-12-2026) es para los precios de PC, «responsable y limitado». Los de las consolas y las tarjetas de saldo no se
// piden -sale el botón a su búsqueda- mientras no digan que sí: entonces, secreto IG_CONSOLAS = 1 en el servidor (/v1/flags → igc), sin publicar nada
const igCons = () => { const on = igOn(), f = igLoad().flag; return on && !!(f && f.igc === true); };
const ROMAN = { ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10 };
const normT = t => cleanTitle(t).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/['’`´]/g, '').replace(/[^a-z0-9]+/g, ' ')
  .replace(/\b(ii|iii|iv|v|vi|vii|viii|ix|x)\b/g, m => ROMAN[m]).trim();
// (12-12-2026, el usuario: «pone que en RDR2 no hay key y luego busco en internet y pone que sí», y con casi todos) el mismo juego, palabra por
// palabra: sin artículos, marcas delante («Tom Clancy's», «Marvel's»), plataforma ni tienda; lo único que puede sobrar es su edición
// («Special Edition», «Ragnarök Edition») y nunca lo de un DLC, puntos, pase, demo… ni otra versión del juego (Remastered, Anniversary…)
const IG_FREE = /^(?:the|a|an|el|la|los|las|le|les|der|die|das|il|and|y|e|et|und|of|de|del|du|di|da|for|para|on|en|in|tom|clancys|marvels|sid|meiers|disney|pc|mac|steam|key|clave|europe|europa|eu|global|ww|row|playstation|ps4|ps5|xbox|series|x|s|one|nintendo|switch|rockstar|ubisoft|connect|uplay|ea|app|origin|epic|games|gog|com|microsoft|store|windows|battle|net|eshop|digital|download|game|juego)$/;
const IG_DLC = /\b(?:dlc|pass|pase|season|temporada|expansion|expansions|upgrade|soundtrack|ost|artbook|points|puntos|coins|monedas|credits|creditos|gems|currency|skin|skins|costume|starter|booster|demo|beta|trial|prologue|account|cuenta|subscription|suscripcion|bucks|addon|add on|content|contenido|cosmetic|supporter|tokens|shark|crew)\b/;
const IG_OTHER = /\b(?:remaster|remastered|remake|anniversary|aniversario|enhanced|legacy|classic|redux|online|vr|mobile|collection|coleccion|trilogy|trilogia|demake|hd|directors|reforged)\b/;
const IG_EDN = new Set('standard estandar deluxe ultimate gold complete premium definitive special edition edicion goty year royal digital super legendary champion champions collectors limited'.split(' '));
const igWords = t => normT(String(t || '').replace(/\((?:19|20)\d\d\)/g, ' ')).split(' ').filter(Boolean);
// ¿es el mismo juego? → { ed: lo que sobra («special edition») } | { why }
function igSame(name, title) {
  const A = igWords(name), B = igWords(title), core = L => L.filter(w => !IG_FREE.test(w) && !IG_EDN.has(w)), all = L => L.join(' ');
  if (!B.length) return { ed: '' };
  const a0 = all(igRaw(name)), b0 = all(igRaw(title));
  if (a0 === b0 || a0.replace(/ /g, '') === b0.replace(/ /g, '')) return { ed: '' };
  for (const [re, w] of [[IG_DLC, 'DLC o extra'], [IG_OTHER, 'otra versión']]) { const x = (a0.match(new RegExp(re.source, 'g')) || []).filter(m => !b0.includes(m)); if (x.length) return { why: w + ': ' + x[0] }; }
  if (IG_OTHER.test(b0)) { const x = b0.match(new RegExp(IG_OTHER.source, 'g')).find(m => !a0.includes(m)); if (x) return { why: 'otra versión: falta ' + x }; }
  const ca = core(A), cb = core(B), ja = ca.join(''), jb = cb.join('');
  if (!cb.length || !ca.length) return all(A) === all(B) ? { ed: '' } : { why: 'otro nombre' };
  const ed = edOf(name, title);
  if (ja === jb) return { ed };
  // (sobra algo, y es su edición: «… Ragnarök Edition»; con los números de antes, iguales)
  if (ja.startsWith(jb) && ca.length - cb.length <= 2 && /\b(?:edition|edicion)\b/.test(a0) && !/\d/.test(ja.slice(jb.length))) return { ed };
  return { why: 'otro nombre' };
}
// (todas sus palabras, también las de la edición, que cleanTitle quita)
const igRaw = t => String(t || '').replace(/[™®©]/g, '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/['’`´]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').map(w => ROMAN[w] ? String(ROMAN[w]) : w);
// (la edición que es, si no es la normal ni la que se buscaba: se dice en su tarjeta)
function edOf(name, title) {
  const b = new Set(igRaw(title)), x = igRaw(name).filter(w => !b.has(w) && !/^(?:standard|estandar|digital)$/.test(w) && !IG_FREE.test(w));
  return x.length > 1 && x.some(w => /^edi(?:tion|cion)$/.test(w)) || x.includes('goty') ? x.map(w => w === 'goty' ? 'GOTY' : w[0].toUpperCase() + w.slice(1)).join(' ') : '';
}
// ---------- su precio en las consolas ----------
// (12-12-2026, el usuario, tras el permiso de Instant Gaming para el precio de PC -ticket #13897126-: «hombre doy por hecho que consolas
// será igual») el mismo servicio, con las mismas reglas (al abrir la ficha, desde este PC, en su cola, con su caché y su interruptor). Su
// parámetro platform no filtra (con platform=ps5 da la clave de PC: probado el 11-12-2026), pero buscando por el nombre con la consola
// detrás («Cyberpunk 2077 PS5», «Hogwarts Legacy Xbox Series X|S») contesta con la de esa consola si la vende. Vale solo si su ficha es
// de esa consola (IG_PURL: su enlace lo dice, «…-playstation-5-playstation-4-juego-playstation-store») y del mismo juego (igParse). Una
// pregunta por consola, y solo de las consolas en las que puede estar el juego (renderer, igAsk: una detrás de otra y solo de la ficha que
// miras). (12-12-2026, el usuario: «¿por qué das la opción de ver precio si no hay stock?») lo que no tiene o no tiene en existencias ya no
// sale como «Ver precio» en la tarjeta. Y después: «si no hay stock en una consola de la llave de Instant pon que no hay stock en vez de
// quitarlo»: lo que vende pero está agotado ({ out: true }) sale como «Sin stock», sin precio ni botón; lo que no vende (null), no sale
const IG_SUF = { ps: 'PS5', xbox: 'Xbox Series X|S', nintendo: 'Switch' };
const IG_PURL = { ps: /playstation/i, xbox: /xbox/i, nintendo: /switch|nintendo/i };
const IG_PDRM = { ps: 'PlayStation', xbox: 'Xbox', nintendo: 'Nintendo' };
const igKey = q => `${region.igLang()}:${region.cc()}:${q.gift ? `g:${q.gift}:${q.amt}${q.gift === 'ps' ? '' : ':3'}` : q.appid ? q.appid : 't:' + normT(q.title)}${q.plat ? '|' + q.plat : ''}`;
const ENT = { nbsp: ' ', euro: '€', pound: '£', dollar: '$', amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', yen: '¥' };
const unent = s => String(s || '').replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]+);/gi, (m, e) => {
  if (e[0] !== '#') return ENT[e.toLowerCase()] != null ? ENT[e.toLowerCase()] : m;
  const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1);
  return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
}).replace(/ /g, ' ').trim();
// (la moneda, por el símbolo de su precio; si no se sabe, la de tu región: Instant Gaming cobra en la de tu país)
function curOf(txt) {
  const t = String(txt || ''), mine = region.currency();
  if (/€|\bEUR\b/.test(t)) return 'EUR';
  if (/£|\bGBP\b/.test(t)) return 'GBP';
  if (/zł|\bPLN\b/i.test(t)) return 'PLN';
  if (/\bCHF\b/.test(t)) return 'CHF';
  if (/\$/.test(t)) return /^(USD|CAD|AUD|NZD|MXN|ARS|CLP|COP|BRL|SGD|HKD)$/.test(mine) ? mine : 'USD';
  if (/\bkr\b/i.test(t)) return /^(SEK|NOK|DKK)$/.test(mine) ? mine : 'SEK';
  return mine;
}
// (dónde se activa la clave: lo dice su ficha -«…-pc-steam», «…-pc-juego-gog-com»-)
function drmOf(u) {
  const s = String(u || '').toLowerCase();
  return /steam/.test(s) ? 'Steam' : /gog-com|-gog\b/.test(s) ? 'GOG' : /epic/.test(s) ? 'Epic' : /ubisoft|uplay/.test(s) ? 'Ubisoft' : /ea-app|origin/.test(s) ? 'EA App'
    : /rockstar/.test(s) ? 'Rockstar' : /battle-net|battlenet/.test(s) ? 'Battle.net' : /microsoft-store|windows-store/.test(s) ? 'Microsoft Store' : /xbox/.test(s) ? 'Xbox' : 'PC';
}
// (su ficha trae ?utm_source=extension: se quita, porque quien la abre no viene de su extensión sino de Playnido)
const okUrl = u => {
  try {
    const x = new URL(String(u));
    if (x.protocol !== 'https:' || x.hostname !== 'www.instant-gaming.com') return null;
    for (const k of [...x.searchParams.keys()]) if (/^utm_/i.test(k)) x.searchParams.delete(k);
    return x.href;
  } catch { return null; }
};
// Lo que contesta → { price, cur, text, disc, url, name, drm } | { out: true, url, name, drm } (lo vende, pero está agotado) | null (no lo
// tiene) | throws (no se entiende)
function igParse(j, q) {
  if (q.gift) return giftParse(j, q);   // (una tarjeta de saldo: abajo)
  const no = why => { if (q.note) q.note(why, j); return null; };
  if (j && j.error && !j.success) return no('no lo encuentra');
  if (!j || j.success !== true || typeof j.name !== 'string' || typeof j.url !== 'string' || typeof j.cur_price !== 'string') throw new Error('respuesta rara');
  // (sin existencias, antes de mirar el precio: sus claves de consola agotadas vienen con precio 0 -«0.00», «0 €»-, y eso no es un error
  // que deba dejarlo en pausa un día)
  const out = j.in_stock !== true, price = Number(j.price), disc = Number(j.discount), url = okUrl(j.url);
  // (si no dice que no hay -solo no dice nada-, no se sabe: no se afirma que esté agotado)
  if (out && (!url || !(j.in_stock === false || j.in_stock === 0))) return no('no dice si hay');
  // (en PC: que su ficha sea de PC y no la de una consola; las de Xbox que valen también en PC -«…-xbox-series-x-s-pc-microsoft-store»-, sí)
  if (url && !q.plat && (IG_PURL.ps.test(url) || IG_PURL.nintendo.test(url) || (IG_PURL.xbox.test(url) && !/-pc\b/i.test(url)))) return no('es de consola');
  // (en venta a 0 €: lo que da cuando no tiene precio -«Path of Exile», gratis-. No lo vende; no es que su servicio haya cambiado)
  if (!out && price === 0) return no('sin precio');
  if (!out) if (!url || !Number.isFinite(price) || price <= 0 || !Number.isFinite(disc) || disc < 0 || disc >= 100) throw new Error('respuesta rara');
  // (en una consola: su ficha tiene que ser de esa consola; si contesta con la de PC u otra, no lo vende ahí)
  if (q.plat && !(IG_PURL[q.plat] && IG_PURL[q.plat].test(url))) return no('no es de esa consola');
  // (el mismo juego, con el mismo nombre: como mucho con una coletilla de edición -«… Standard Edition», «… (PC)»-; un DLC o los
  // V-Bucks de Fortnite, no)
  const same = igSame(unent(j.name), q.title);
  if (same.why) return no(same.why);
  if (out) return { out: true, url, name: unent(j.name).slice(0, 120), drm: q.plat ? IG_PDRM[q.plat] : drmOf(url) };
  return { price, cur: curOf(unent(j.cur_price)), text: unent(j.cur_price), disc: Math.round(disc), url, name: unent(j.name).slice(0, 120), ed: same.ed || '', drm: q.plat ? IG_PDRM[q.plat] : drmOf(url) };
}
// Lo que no vale, a error.log: qué se preguntó y qué contestó, una vez por juego y pregunta (sin nada tuyo)
const igNoted = new Set();
function igNote(q, t, why, j) {
  const k = igKey(q) + '|' + t.name + '|' + t.type + t.plat + '|' + why;
  if (igNoted.has(k) || igNoted.size > 600) return; igNoted.add(k);
  let p = ''; try { p = j && j.url ? new URL(j.url).pathname.slice(0, 110) : ''; } catch {}
  logErr(`«${q.title}»${q.plat ? ' (' + q.plat + ')' : ''}: ${why} · pregunta: ${t.app ? 'Steam ' + t.app + ', ' : ''}«${t.name}»${t.plat ? ', ' + t.plat : ''}${t.type ? ', ' + t.type : ''}${j && j.name ? ` · contesta «${String(j.name).slice(0, 80)}» ${p}${j.in_stock === false ? ' (agotado)' : ''}` : j && j.error ? ' · ' + String(j.error).slice(0, 60) : ''}`);
}
// Las preguntas por un juego, por orden (se para en la primera que vale):
//  - PC: 1) por su número de Steam, como su extensión; 2) por su nombre, de cualquier tienda -sin type: con type=steam solo mira claves de Steam, y
//    Red Dead Redemption 2 (Rockstar), Assassin's Creed Valhalla (Ubisoft) o EA Sports FC (EA App) salían como que no las vende-; 3) por el nombre
//    sin signos ni edición, si no es igual;
//  - una consola: 1) el nombre con la consola detrás; 2) el nombre solo, pidiendo esa consola
const IG_PP = { ps: 'playstation', xbox: 'xbox', nintendo: 'nintendo' };
function igTries(q) {
  const full = String(q.title || '').replace(/[™®©]/g, '').replace(/\s+/g, ' ').trim(), cl = cleanTitle(q.title), bare = cl.replace(/['’`´]/g, "'").replace(/[^\p{L}\p{N}'&.+-]+/gu, ' ').trim(), L = [];
  if (q.plat) L.push({ name: cl + ' ' + IG_SUF[q.plat], plat: '', type: '' }, { name: cl, plat: IG_PP[q.plat], type: '' });
  else {
    if (q.appid) L.push({ app: q.appid, name: q.title, plat: 'pc', type: 'steam' });
    for (const n of new Set([full, bare])) if (n) L.push({ name: n, plat: 'pc', type: '' });
  }
  return L.map(t => ({ app: '', fb: t.app ? '' : '1', ...t }));
}
// No se le pregunta en ms (por qué, al registro). Cada vez que se repite lo mismo sin una respuesta buena en medio, el doble (hasta 24 h)
function igPause(why, ms, grow) {
  const d = igLoad();
  d.n = grow && d.why === why ? Math.min((d.n || 0) + 1, 6) : 0;
  const w = Math.min(IG_PAUSE, ms * (grow ? 2 ** d.n : 1));
  d.pause = Math.max(d.pause || 0, Date.now() + w); d.why = why; igSave();
  if (why !== 'net') logErr(`${why}: no se le pregunta en ${w >= 3600e3 ? Math.round(w / 3600e3) + ' h' : Math.round(w / 60e3) + ' min'}`);
}
// (lo que ha contestado, en corto y sin nada tuyo: para saber qué ha cambiado)
const igShort = j => { try { return JSON.stringify(j && typeof j === 'object' ? { success: j.success, error: j.error, name: j.name, price: j.price, cur_price: j.cur_price, discount: j.discount, in_stock: j.in_stock, url: !!j.url } : typeof j).slice(0, 260); } catch { return '?'; } };
let igOdd = 0;   // (respuestas seguidas que no se entienden, de juegos distintos)
const igQ = [], igSent = [];
let igBusy = false, igLast = 0;
// (las tarjetas de saldo no gastan todas las preguntas de la hora: las últimas 10, para los juegos)
// (12-12-2026, el usuario: «me carga al principio las primeras veces lo de Instant Gaming y luego deja de cargar los precios») eran 30 por hora,
// y con las consolas y las tarjetas se gastaban en dos minutos mirando seis juegos: ahora 150, y sigue parando si su servicio se queja (429, 403)
// (13-12-2026, el usuario: «No carga casi ningún precio de Instant Gaming») en su error.log, de cada 10 preguntas casi 5 eran de las consolas
// (PlayStation, Xbox, Switch: hasta 6 por ficha, y casi siempre «Product not found»), y con el tope de la hora gastado el de PC -el que sale en la
// tienda- se quedaba sin preguntar. Las de consola, como mucho IG_HOUR - 50: las últimas 50 de la hora quedan para los juegos de PC. El tope de la
// hora, la pausa entre preguntas y el «solo al abrir una ficha» no cambian
const igMax = q => q.gift ? IG_HOUR - 40 : q.plat ? IG_HOUR - 50 : IG_HOUR;
async function igPump() {
  if (igBusy) return;
  igBusy = true;
  try {
    while (igQ.length) {
      const job = igQ.shift(), d = igLoad(), now = Date.now();
      while (igSent.length && now - igSent[0] > 3600e3) igSent.shift();
      if (d.pause > now || igSent.length >= igMax(job.q) || !igOn()) { job.done(undefined); continue; }
      const q = job.q, k = igKey(q);
      // (11-12-2026, el usuario: «quiero que aparezcan en la tienda los precios») por el número de Steam su servicio solo encuentra los juegos
      // que Instant Gaming tiene enlazados a Steam (Cyberpunk 2077 sí; Kingdom Come: Deliverance II o Dead by Daylight, «Product not found»).
      // Si no lo encuentra así, una segunda pregunta por el nombre (limpio, como en su búsqueda), y vale solo si contesta con ese mismo
      // juego (igParse: por el nombre a veces da un DLC suyo, y eso no se enseña). Las dos cuentan para la pausa y el tope por hora
      // (12-12-2026: las preguntas y su orden, en igTries; lo que no vale, apuntado en error.log)
      const tries = q.gift ? giftTries(q) : igTries(q);
      let o = null, agot = null, out = 'ok';
      for (let i = 0; i < tries.length && out === 'ok'; i++) {
        const t = tries[i];
        if (!t.name && !t.app) continue;
        // (sin poder preguntar la segunda vez -tope por hora, apagado-: no se sabe aún, no se guarda como «no lo tiene»)
        if (i > 0) { while (igSent.length && Date.now() - igSent[0] > 3600e3) igSent.shift(); if (igSent.length >= igMax(q) || !igOn()) { out = 'cap'; break; } }
        const w = igLast + IG_GAP - Date.now(); if (w > 0) await new Promise(r => setTimeout(r, w));
        igLast = Date.now(); igSent.push(igLast);
        try {
          const u = IG_API + '?' + new URLSearchParams({ process: 'find_game', steamappid: t.app, name: t.name || '', region: t.region || '', platform: t.plat || '', type: t.type || '',
            find_steam_appid: '', find_by_name: t.fb, isolang: region.igLang(), medium: 'playnido', campaign: 'playnido-app' });
          let r;
          try { r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(12000) }); }
          catch { igPause('net', IG_NET); out = 'net'; break; }   // (sin conexión: un rato, no un día)
          if (r.status === 429) { const ra = +r.headers.get('retry-after'); igPause('contesta 429', Math.max(3600e3, ra > 0 ? ra * 1000 : 0), true); out = 'err'; break; }
          if (r.status >= 500) { igPause('contesta ' + r.status, 15 * 60e3, true); out = 'err'; break; }
          if (r.status === 401 || r.status === 403) { igPause('contesta ' + r.status, IG_PAUSE); out = 'err'; break; }
          let j = null;
          try { if (!r.ok) throw new Error('contesta ' + r.status); j = await r.json(); o = igParse(j, { ...q, note: (w, r) => igNote(q, t, w, r) });
            // (una tarjeta de otro importe -su buscador da la más parecida que tiene: a «20 €» de Xbox, la de 25 €-: se guarda como la de ese importe)
            if (o && q.gift && o.amt && o.amt !== q.amt) { const k2 = igKey({ ...q, amt: o.amt }); if (!(d.v[k2] && d.v[k2].o)) { d.v[k2] = { at: Date.now(), o: o.out ? { out: true } : o, m: GIFT_M }; igSave(); } o = null; }
            if (o && o.out) { agot = agot || o; o = null; } igOdd = 0; if (d.why) { d.why = ''; d.n = 0; } }
          catch (e) {
            // (solo este juego: lo que no se entiende es su ficha -un precio raro, un producto sin precio-)
            logErr(`«${q.title}»${q.plat ? ' (' + q.plat + ')' : ''}: no se entiende lo que contesta (${e.message}) ${igShort(j)}`);
            if (++igOdd >= 4) { igOdd = 0; igPause('4 juegos seguidos sin entenderse', IG_PAUSE); }
            out = 'odd'; break;
          }
          if (o || (agot && !t.app)) break;   // (agotado: solo si era la de Steam se mira también en las demás tiendas)
        } catch (e) { logErr(String(e && e.message || e)); out = 'err'; break; }
      }
      // (agotado por su número de Steam: se mira también por el nombre, por si vende otra suya con existencias; si no, agotado)
      if (!o && agot && (out === 'ok' || out === 'cap')) { o = agot; out = 'ok'; }
      // (no se entiende: como si no lo tuviera hasta mañana -odd-, salvo que se supiera de antes)
      if (out === 'odd') { d.v[k] = d.v[k] && d.v[k].o ? { ...d.v[k], odd: Date.now() } : { at: Date.now(), o: null, m: IG_M, odd: Date.now() }; igSave(); }
      if (out !== 'ok') { job.done(undefined); continue; }
      d.v[k] = { at: Date.now(), o, m: q.gift ? GIFT_M : IG_M }; igSave();
      job.done(o);
    }
  } finally { igBusy = false; }
}
const igPend = new Map();
// Su precio de ese juego (q: { appid, title }): lo guardado si vale; si no, se pregunta (en su cola). undefined: no se sabe ahora (en
// pausa, apagado, sin conexión, tope por hora); null: no lo tiene; { out: true }: agotado; si no, la oferta
function igPrice(q) {
  const plat = q && IG_SUF[q.plat] ? q.plat : '';
  q = q && q.gift ? { gift: q.gift, amt: q.amt, cur: region.currency(), title: `Tarjeta ${IG_PDRM[q.gift]} ${q.amt} ${region.currency()}` } : { appid: !plat && /^\d{1,10}$/.test(String((q && q.appid) || '')) ? String(q.appid) : '', title: String((q && q.title) || '').slice(0, 120), plat };
  if (!q.appid && !normT(q.title)) return Promise.resolve(null);
  const d = igLoad(), k = igKey(q), c = d.v[k];
  // (un «no lo tiene» de antes de preguntar también por el nombre -sin m-, se vuelve a mirar)
  if (c && Date.now() - c.at < (c.o ? IG_OK : q.plat && !c.odd ? IG_GONE : IG_NONE) && (c.o || c.m === (q.gift ? GIFT_M : IG_M))) return Promise.resolve(c.o);
  if (!igOn()) return Promise.resolve(undefined);
  // (sin poder preguntar ahora: lo último que se supo, hasta una semana y con su fecha -at, que la ficha enseña-; un «agotado» de antes, no:
  // puede que ya haya)
  const last = () => { const x = igLoad().v[k]; return x && x.o && !x.o.out && Date.now() - x.at < IG_STALE ? { ...x.o, at: x.at } : undefined; };
  if (c && c.o && c.odd && Date.now() - c.odd < IG_NONE) return Promise.resolve(last() || null);   // (hoy ya ha contestado algo que no se entiende)
  if (igPend.has(k)) return igPend.get(k);
  const p = new Promise(done => {
    // (13-12-2026) el de PC va delante de los de consola (es el que sale en la tienda y en su tarjeta): antes, al abrir una ficha, sus consolas
    // pasaban por delante y, si te movías a otra, su PC era el primero en quitarse de la cola
    const pc = !q.plat && !q.gift, at = pc ? 0 : igQ.findIndex(j => j.q.plat || j.q.gift);
    igQ.splice(at < 0 ? igQ.length : at, 0, { q, done });
    // (si pasas rápido por muchos juegos, solo los últimos: los de antes ya no se miran; primero se quitan los de consola)
    while (igQ.length > 3) { let i = -1; for (let n = igQ.length - 1; n >= 0 && i < 0; n--) if (igQ[n].q.plat) i = n; igQ.splice(i < 0 ? igQ.length - 1 : i, 1)[0].done(undefined); }
    igPump();
  }).then(v => v === undefined ? last() : v).finally(() => igPend.delete(k));
  igPend.set(k, p);
  return p;
}
// Lo guardado, sin preguntar (las tarjetas de la Tienda y la ficha mientras se pregunta): la oferta si es de esta semana y está encendido, con
// su fecha (at: si no es de hoy, se dice) (12-12-2026: antes, de las últimas 6 horas:
// a media tarde los precios de claves de las fichas que habías mirado por la mañana se iban de sus tarjetas)
function igCached(q) {
  if (!igOn()) return null;
  const c = igLoad().v[igKey({ appid: q && q.appid ? String(q.appid) : '', title: (q && q.title) || '' })];
  return c && c.o && !c.o.out && Date.now() - c.at < IG_STALE ? { ...c.o, at: c.at } : null;
}
// Por qué no se sabe ahora un precio, para decirlo en la ficha: off (apagado), net (sin conexión), pause (su servicio se queja), cap (tope por
// hora), busy (muchas fichas seguidas: se vuelve a mirar enseguida)
function igWhy() {
  const d = igLoad(), now = Date.now();
  if (!igOn()) return 'off';
  if (d.pause > now) return d.why === 'net' ? 'net' : 'pause';
  return igSent.filter(t => now - t < 3600e3).length >= IG_HOUR ? 'cap' : 'busy';
}

// Su precio de ese juego en una consola (plat: ps | xbox | nintendo; ver IG_SUF): como igPrice
const igPlatPrice = (title, plat) => !igCons() ? Promise.resolve({ off: true }) : IG_SUF[plat] ? igPrice({ title, plat }) : Promise.resolve(null);

// ---------- las tarjetas de saldo (Tienda › Claves y Tienda › Saldo) ----------
// (12-12-2026, el usuario: «pon los precios de las tarjetas de PS Store y eso en llaves como con los juegos») el mismo servicio y las mismas
// reglas que los juegos (al mirar las de esa consola, desde este PC, en su cola, con su caché, su tope y su interruptor), preguntando por el
// nombre que tiene cada tarjeta en su web («Tarjeta regalo de PlayStation Store 20€ - España», «Tarjeta Nintendo eShop 25€ - Europe»,
// «Tarjeta regalo XBOX Live 20€ (Microsoft Store) - Europe»: sus fichas, 12-12-2026). Una tarjeta de otro país no se puede canjear, así que
// solo vale si lo que contesta es ESA tarjeta: esa tienda, ese importe en esa moneda y tu país (o Europa, en las de Nintendo y Xbox en
// euros); ante la duda, no sale (giftParse). Solo donde se sabe que las hay (giftInfo); en los demás países, el botón a su búsqueda
const GIFT_N = {
  ps: { en: 'PlayStation Store gift card', es: 'Tarjeta regalo de PlayStation Store', fr: 'Carte cadeau PlayStation Store', de: 'PlayStation Store Guthaben', it: 'Gift Card PlayStation Store', pt: 'Vale-presente da PlayStation Store' },
  nintendo: { en: 'Nintendo eShop Card', es: 'Tarjeta Nintendo eShop', fr: 'Carte Nintendo eShop', de: 'Nintendo eShop Karte' },
  xbox: { en: 'XBOX Gift Card', es: 'Tarjeta regalo XBOX Live', fr: 'Carte cadeau XBOX Live', de: 'Geschenkkarte XBOX Live' }
};
const GIFT_AMT = { EUR: { ps: [10, 20, 25, 50, 100], nintendo: [15, 25, 50, 75, 100], xbox: [10, 20, 25, 50, 100] },
  GBP: { ps: [10, 20, 25, 50, 100], nintendo: [15, 25, 50, 75, 100], xbox: [10, 20, 25, 50, 100] }, USD: { ps: [10, 20, 25, 50, 100], xbox: [10, 20, 25, 50, 100] } };
const GIFT_SYM = { EUR: '€', GBP: '£', USD: '$' };
const EURO = new Set('AT BE CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK'.split(' '));
const GIFT_PS = new Set('AT BE DE ES FI FR GR HR IE IT NL PT SK GB US'.split(' '));   // (sus países, en su ficha de PlayStation)
// (el número de su ficha -el mismo en todos los idiomas- de las que se sabe de dónde son, porque algunas no lo dicen en el enlace)
const GIFT_ID = { 'ps:ES': { 10: 3567, 20: 619, 25: 3569, 50: 621, 100: 9393 }, 'nintendo:EUR': { 15: 2356, 25: 2355, 50: 4931, 75: 14096 }, 'xbox:EUR': { 10: 273, 20: 296, 25: 274, 100: 23075 } };
const slug = s => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const ccName = (cc, l) => { try { return new Intl.DisplayNames([l], { type: 'region' }).of(cc) || ''; } catch { return ''; } };
// (los países de los que vende tarjetas, con el nombre que les da en cada idioma)
const GIFT_CC = 'AE AR AT AU BE BG BR CA CH CL CO CY CZ DE DK ES FI FR GB GR HK HR HU ID IE IN IT JP KR KW LU MT MX MY NL NO NZ PE PL PT QA RO RU SA SE SG SI SK TH TR TW UA US ZA'.split(' ');
const CC_ALT = { US: ['usa', 'estados-unidos', 'etats-unis', 'eeuu'], GB: ['uk', 'royaume-uni', 'great-britain', 'grossbritannien'], CZ: ['czech-republic', 'republica-checa', 'republique-tcheque', 'tschechische-republik', 'repubblica-ceca'], TR: ['turkey', 'turkiye'], NL: ['holland', 'holanda'] };
let ccSl = null;
function ccIn(hay) {
  if (!ccSl) ccSl = GIFT_CC.map(cc => [cc, [...new Set(['en', 'es', 'fr', 'de', 'it', 'pt', 'nl'].map(l => slug(ccName(cc, l))).concat(CC_ALT[cc] || []))].filter(Boolean)]);
  return ccSl.filter(([, L]) => L.some(x => hay.includes('-' + x + '-'))).map(x => x[0]);
}
// Las tarjetas de esa consola que se pueden mirar en tu país → { cur, amts } (amts vacío: no se sabe que las haya)
function giftInfo(gift) {
  const cc = region.cc(), cur = region.currency(), L = (GIFT_AMT[cur] || {})[gift] || [];
  const ok = gift === 'ps' ? GIFT_PS.has(cc) : cur === 'EUR' ? EURO.has(cc) : cur === 'GBP' ? cc === 'GB' : cc === 'US';
  return { cur, amts: ok ? L.slice() : [] };
}
// (13-12-2026, el usuario: «no cargan las tarjetas de saldo de la eShop ni las demás, solo cargan las de Play») las de Nintendo y Xbox, por su
// nombre a secas, contestaban «Product not found» (error.log) y se quedaban sin precio 3 días. Ahora se prueban también los nombres enteros que
// tienen en su web -con « - Europe» y, las de Xbox, «(Microsoft Store)»- y los cortos («Nintendo eShop 25€», «Xbox 20€»); lo que conteste se
// comprueba igual (giftParse: esa tienda, ese importe, tu país o Europa). GIFT_M: lo apuntado como «no la tiene» antes de esto se vuelve a mirar
const GIFT_M = 2;
const GIFT_MORE = {
  nintendo: { es: ['Tarjeta Nintendo eShop {a} - Europe', 'Nintendo eShop {a}'], en: ['Nintendo eShop Card {a} - Europe', 'Nintendo eShop {a}'] },
  xbox: { es: ['Tarjeta regalo XBOX Live {a} (Microsoft Store) - Europe', 'Tarjeta regalo Xbox {a}'], en: ['XBOX Live Gift Card {a} (Microsoft Store) - Europe', 'Xbox Gift Card {a}'] }
};
function giftTries(q) {
  const l = region.igLang(), cc = region.cc(), N = GIFT_N[q.gift], amt = q.amt + GIFT_SYM[q.cur];
  const one = L => (N[L] || N.en) + ' ' + amt + (q.gift === 'ps' ? ' ' + ccName(cc, N[L] ? L : 'en') : '');   // (las de PlayStation, con el país, las encuentra)
  const more = GIFT_MORE[q.gift] && q.cur === 'EUR' ? [...(GIFT_MORE[q.gift][l] || []), ...GIFT_MORE[q.gift].en].map(x => x.replace('{a}', amt)) : [];
  // (13-12-2026, el usuario: «las tarjetas de Xbox, Nintendo eShop… siguen sin aparecer») su servicio solo busca entre las de tu país si no se le
  // dice la región: las de Nintendo y Xbox en euros son de «Europe» y contestaba «Product not found» a su nombre exacto (comprobado con su servicio:
  // con region=europe sí las da). Así que esas, primero con region=europe
  const eu = q.gift !== 'ps' && q.cur === 'EUR';
  const L = [...new Set([one(l), ...more, one('en')])];
  return [...(eu ? L.slice(0, 2).map(name => ({ app: '', name, fb: '1', plat: '', type: '', region: 'europe' })) : []),
    ...L.slice(0, eu ? 1 : 5).map(name => ({ app: '', name, fb: '1', plat: '', type: '' }))];
}
function giftParse(j, q) {
  if (j && j.error && !j.success) { if (q.note) q.note('no la encuentra', j); return null; }
  if (!j || j.success !== true || typeof j.name !== 'string' || typeof j.url !== 'string' || typeof j.cur_price !== 'string') throw new Error('respuesta rara');
  const url = okUrl(j.url), name = unent(j.name), no = why => { logErr(`«${q.title}»: contesta otra cosa (${why}): ${name.slice(0, 80)} · ${String(j.url).slice(0, 180)}`); return null; };
  if (!url) return no('enlace');
  const p = new URL(url).pathname, hay = '-' + slug(name + ' ' + decodeURI(p)) + '-', id = +(/\/(\d+)-/.exec(p) || [])[1] || 0, cc = region.cc();
  const known = !!id && Object.values(GIFT_ID[q.gift + ':' + (q.gift === 'ps' ? cc : q.cur)] || {}).includes(id);
  // (la tarjeta de esa tienda: no PS Plus, Game Pass ni Nintendo Switch Online)
  const T = { ps: /-playstation-(store|network)-/, nintendo: /-eshop-/, xbox: /-xbox-/ }[q.gift];
  if (!T.test(hay) || /-(playstation-plus|ps-plus|game-pass|gold|online|core|essential|premium|ultimate)-/.test(hay)) return no('no es esa tarjeta');
  if (q.gift === 'xbox' && !/-(card|karte|carte|tarjeta|geschenkkarte|cartao|vale|guthaben|buono|cadeaukaart)-/.test(hay)) return no('no es una tarjeta');
  // (ese importe y esa moneda, y ningún otro: en su nombre -«20€», «€20»- o, si no, en su enlace -«20eur»-)
  const S = { '€': 'EUR', '£': 'GBP', '$': 'USD' }, A = new Set();
  for (const m of name.matchAll(/(\d+(?:[.,]\d+)?)\s*([€£$])|([€£$])\s*(\d+(?:[.,]\d+)?)/g)) A.add(String(m[1] || m[4]).replace(/[.,]00?$/, '') + S[m[2] || m[3]]);
  if (!A.size) for (const m of hay.matchAll(/-(\d+)(eur|gbp|usd|e)(?=-)/g)) A.add(m[1] + (m[2] === 'e' ? 'EUR' : m[2].toUpperCase()));
  // (otro importe de la misma moneda que también se vende en tu país -amts-: vale, como la de ese importe; ver igPrice)
  let amt = q.amt;
  if (A.size === 1 && !A.has(q.amt + q.cur)) { const a2 = +[...A][0].slice(0, -3); if ([...A][0].endsWith(q.cur) && giftInfo(q.gift).amts.includes(a2)) amt = a2; }
  if (A.size !== 1 || !A.has(amt + q.cur)) return no('importe');
  // (tu país, y ningún otro)
  const C = ccIn(hay), eu = /-(europe|europa|eu|euro-area|euro-zone|eurozone|zone-euro|zona-euro|eurozona|euroraum)-/.test(hay);
  if (C.some(c => c !== cc)) return no('otro país');
  if (!known && !C.includes(cc) && !(q.gift !== 'ps' && q.cur === 'EUR' && (eu || q.gift === 'nintendo'))) return no('no dice de qué país es');
  const base = { url, name: name.slice(0, 120), drm: IG_PDRM[q.gift] }, price = Number(j.price), disc = Number(j.discount), cur = curOf(unent(j.cur_price));
  if (j.in_stock !== true) return j.in_stock === false || j.in_stock === 0 ? { out: true, amt, ...base } : null;
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(disc) || disc >= 100 || (cur === q.cur && (price < amt * .4 || price > amt * 2))) return no('precio raro: ' + j.cur_price);
  return { price, cur, text: unent(j.cur_price), disc: Math.max(0, Math.round(disc)), amt, ...base };
}
// Su precio de una tarjeta de saldo (gift: ps | xbox | nintendo; amt: su importe, uno de giftInfo): como igPrice
const igGift = (gift, amt) => !igCons() ? Promise.resolve({ off: true }) : giftInfo(gift).amts.includes(+amt) ? igPrice({ gift, amt: +amt }) : Promise.resolve(null);

module.exports = { igUrl, cleanTitle, GIFTS: Object.keys(GIFT_Q), igPrice, igPlatPrice, igCached, igWhy, IG_OK, igOn, igCons, setLog, giftInfo, igGift, igBusyNow: () => igOn() && !(igLoad().pause > Date.now()) };
