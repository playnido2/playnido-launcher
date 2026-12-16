// ---------- La nota de Metacritic que cita la Wikipedia en inglés (14-12-2026) ----------
// (el usuario: «sigue habiendo bastantes juegos sin nota de Metacritic») Steam solo la da en parte de sus fichas y Wikidata (lib/wdmc.js) la tiene en
// unos quinientos juegos. Los artículos de videojuegos de la Wikipedia en inglés llevan casi todos la tabla «Reception» ({{Video game reviews}}) con la
// nota de Metacritic de cada plataforma, con su cita. Solo para lo que ni Steam ni Wikidata saben, por lotes y despacio, y guardado en este PC
// (lib/storeapi.js, metacritic.json). Nada de metacritic.com.
// Estricto, como lo demás: el artículo del mismo juego (por su número de Steam en Wikidata -P1733- o por su nombre, en inglés o en español, con un solo
// videojuego que se llame así) y la nota de su plataforma (la de PC en los de PC; en consola, la de esa consola y de su generación más nueva). Si el
// artículo da más de una nota para la misma plataforma (otra edición, el original y el remake), ninguna.
const UA = { 'User-Agent': 'Playnido/1.0 (Windows game launcher; +https://playnido2.github.io/playnido/)' };
const wdmc = require('./wdmc');
const norm = wdmc.norm;
const wait = ms => new Promise(r => setTimeout(r, ms));

async function getJ(url, opt = {}) {
  for (let i = 0; i < 3; i++) {
    const r = await fetch(url, { ...opt, headers: { ...UA, ...(opt.headers || {}) }, signal: AbortSignal.timeout(30000) });
    if (r.status === 429 || r.status >= 500) { if (i === 2) break; await wait(Math.min(60, +r.headers.get('retry-after') || 10) * 1000); continue; }
    const tx = await r.text();
    if (!r.ok || !/^\s*\{/.test(tx)) throw new Error('wikipedia ' + r.status);
    const j = JSON.parse(tx);
    if (j.error && j.error.code === 'maxlag') { await wait(5000); continue; }
    return j;
  }
  throw new Error('wikipedia: no contesta');
}

// ---- la tabla de la Wikipedia ----
// plataformas: el grupo (pc, ps, xbox, switch, o) y la generación (PS5 → 5)
const PL = [[/^(pc|windows|win|microsoft windows|ms windows|steam)$/i, 'pc'],
  [/^(ps ?[1-5]?|psx|ps ?vita|psv|psp|playstation( ?[1-5]| vita| portable)?)$/i, 'ps'],
  [/^(xbox( one| 360| series x\/?s| series x| series s| x\/s)?|xone|xsxs|xsx|xbsx|xs|x360|xb1|xbo|xb360)$/i, 'xbox'],
  [/^(ns ?2?|switch( ?2)?|nintendo switch( ?2)?|nsw)$/i, 'switch']];
function plOf(l) {
  const x = String(l || '').replace(/['\[\]()]/g, '').replace(/\s+/g, ' ').trim();
  if (!x) return null;
  for (const [r, p] of PL) if (r.test(x)) return { p, gen: genOf(p, x) };
  if (/^xbox\b/i.test(x)) return { p: 'xbox', gen: genOf('xbox', x) };
  if (/^playstation\b/i.test(x)) return { p: 'ps', gen: genOf('ps', x) };
  if (/^nintendo switch\b/i.test(x)) return { p: 'switch', gen: genOf('switch', x) };
  return { p: 'o', gen: 0 };
}
function genOf(p, x) {
  if (p === 'ps') { const m = /([1-5])/.exec(x); return m ? +m[1] : /vita|psv|psp|portable/i.test(x) ? 3 : 1; }
  if (p === 'xbox') return /series|xs|xbsx/i.test(x) ? 4 : /one|xone|xb1|xbo/i.test(x) ? 3 : /360/i.test(x) ? 2 : 1;
  if (p === 'switch') return /2/.test(x) ? 2 : 1;
  return 1;
}
const plUrl = u => /platform=pc\b|\/pc\/|\/game\/pc\//i.test(u) ? plOf('pc')
  : /playstation-?([1-5])|\/ps([1-5])\//i.test(u) ? plOf('ps' + (RegExp.$1 || RegExp.$2)) : /xbox-?series|xbox-?one|xbox-?360|xbox360|\/xbox\//i.test(u) ? plOf(/series/i.test(u) ? 'xsx' : /one/i.test(u) ? 'xone' : /360/.test(u) ? 'x360' : 'xbox')
  : /switch-?2/i.test(u) ? plOf('ns2') : /switch/i.test(u) ? plOf('switch') : null;
// la plantilla que empieza en rx, entera (con las de dentro)
function block(txt, rx) {
  const i = txt.search(rx);
  if (i < 0) return null;
  let d = 0, j = i;
  for (; j < txt.length; j++) { if (txt.startsWith('{{', j)) { d++; j++; } else if (txt.startsWith('}}', j)) { d--; j++; if (!d) break; } }
  return txt.slice(i, j + 1);
}
function params(t) {
  const out = [], body = t.slice(2, -2);
  let d = 0, br = 0, cur = '';
  for (let i = 0; i < body.length; i++) {
    const n = body.slice(i, i + 2);
    if (n === '{{' || n === '[[') { n === '{{' ? d++ : br++; cur += n; i++; continue; }
    if (n === '}}' || n === ']]') { n === '}}' ? d-- : br--; cur += n; i++; continue; }
    if (body[i] === '|' && !d && !br) { out.push(cur); cur = ''; continue; }
    cur += body[i];
  }
  out.push(cur);
  return out.map(p => { const k = p.indexOf('='); return k < 0 ? null : [p.slice(0, k).trim(), p.slice(k + 1)]; }).filter(Boolean);
}
// las notas de un valor de la tabla («PC: 85/100<br>PS4: 84/100», «(PS4) 78/100», «85/100» con su cita)
function scores(v, kp) {
  v = v.replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\{\{\s*abbr\s*\|\s*([^|{}]+?)\s*\|\s*([^|{}]+?)(?:\|[^{}]*)?\}\}/gi, (_, short, full) =>
      plOf(short)?.p !== 'o' ? short : full);
  const out = [], rx = /(\d{1,3})\s*\/\s*100\b/g;
  let m;
  while ((m = rx.exec(v))) {
    const s = +m[1];
    if (!(s > 0 && s <= 100)) continue;
    const before = v.slice(0, m.index).replace(/<ref[^>]*\/>/gi, ' ').replace(/<ref[\s\S]*?<\/ref>/gi, ' ').split(/<br\s*\/?>|\n|;|\{\{\s*(?:plainlist|ubl|unbulleted list)|\*/i).pop();
    const lab = (/([A-Za-z][A-Za-z0-9 \/.]{0,24}?)\s*['\])]*\s*[:\-–]?\s*'*\s*$/.exec(before.replace(/[\[\]']/g, ' ')) || [])[1];
    let pl = lab ? plOf(lab) : null;
    if (pl && pl.p === 'o' && !/^(wii( u)?|3ds|ds|ios|android|mac|macos|os x|stadia|linux|gba|gc|gamecube|n64|dc|dreamcast|ngc|nds|mobile|arcade|amiga|vr|quest|xbox)$/i.test(lab.trim())) pl = null;   // («based on 25 reviews»…)
    if (!pl) { const after = v.slice(m.index, m.index + 900), r = /<ref[^>]*>([\s\S]*?)<\/ref>/i.exec(after); const u = r ? (/url\s*=\s*([^\s|}]+)/i.exec(r[1]) || [])[1] : null; pl = (u && plUrl(u)) || kp || null; }
    out.push({ s, p: pl ? pl.p : '', gen: pl ? pl.gen : 0 });
  }
  return out;
}
// el artículo → { l: [{ s, p, gen }], pls: [grupos de sus plataformas] } o null si no tiene la tabla
function parse(txt) {
  const t = block(String(txt || ''), /\{\{\s*video game reviews/i);
  if (!t) return null;
  const l = [];
  let wd = false;
  for (const [k, v] of params(t)) if (/^MC(?:[ _-]?[A-Za-z0-9]+)?$/.test(k)) { if (/^\s*wikidata\b/i.test(v)) wd = true; else l.push(...scores(v, k.length > 2 ? plOf(k.slice(2).replace(/^[ _-]/, '')) : null)); }
  let pls = null;
  const ib = block(String(txt), /\{\{\s*infobox video game/i), pv = ib && params(ib).find(([k]) => /^platforms?$/i.test(k));
  if (pv) pls = [...new Set([...pv[1].replace(/<ref[\s\S]*?(<\/ref>|\/>)/gi, '').replace(/<!--[\s\S]*?-->/g, '').matchAll(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g)].map(m => /^(mac ?os( x)?|os x|macintosh|linux|steamos|classic mac os)$/i.test(m[1].trim()) ? 'pcx' : (plOf(m[1]) || {}).p).filter(Boolean))];
  return { l, pls, wd };
}
// («MC = wikidata»: la tabla saca la nota de Wikidata -P444 de Metacritic, con su plataforma P400-) las de ese elemento, como las de la tabla
async function wdScores(qids) {
  const out = {};
  if (!qids.length) return out;
  const e = await getJ(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${qids.slice(0, 50).join('|')}&props=claims&format=json&maxlag=5`);
  const plq = new Set(), raw = {};
  for (const [q, x] of Object.entries(e.entities || {})) {
    raw[q] = ((x.claims || {}).P444 || []).filter(c => ((c.qualifiers || {}).P447 || []).some(z => ((z.datavalue || {}).value || {}).id === 'Q150248')).map(c => {
      const m = /^(\d{1,3})\s*\/\s*100$/.exec(String(((c.mainsnak || {}).datavalue || {}).value || '').trim());
      const pl = ((c.qualifiers || {}).P400 || []).map(z => ((z.datavalue || {}).value || {}).id).filter(Boolean);
      pl.forEach(z => plq.add(z));
      return m ? { s: +m[1], pl } : null;
    }).filter(x => x && x.s > 0 && x.s <= 100);
  }
  // (las de siempre, sin preguntar: algunas solo tienen su nombre en «mul»)
  const lab = { Q16338: 'pc', Q1406: 'pc', Q5014725: 'PS4', Q63184502: 'PS5', Q10683: 'PS3', Q10680: 'PS2', Q13361286: 'Xbox One', Q98973368: 'Xbox Series X', Q48263: 'Xbox 360', Q19610114: 'Nintendo Switch' };
  for (const k of Object.keys(lab)) plq.delete(k);
  if (plq.size) {
    const L = await getJ(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${[...plq].slice(0, 50).join('|')}&props=labels&languages=en|mul&format=json&maxlag=5`);
    for (const [q, x] of Object.entries(L.entities || {})) lab[q] = (((x.labels || {}).en) || ((x.labels || {}).mul) || {}).value || '';
  }
  for (const [q, l] of Object.entries(raw)) out[q] = l.flatMap(x => x.pl.length ? x.pl.map(z => { const L = String(lab[z] || ''), g = /windows|personal computer|^pc$/i.test(L) ? { p: 'pc', gen: 1 } : plOf(L.replace(/^(sony|microsoft|nintendo) /i, '').replace(/^playstation (\d)$/i, 'PS$1')) || { p: 'o', gen: 0 }; return { s: x.s, p: g.p, gen: g.gen }; }) : [{ s: x.s, p: '', gen: 0 }]);
  return out;
}
// el artículo y su elemento de Wikidata → la nota de esa plataforma
async function scoreOf(txt, q, want) {
  const info = parse(txt);
  if (!info) return null;
  if (info.wd && !info.l.length && q) { const w = await wdScores([q]); info.l = w[q] || []; }
  return pick(info, want);
}
// la nota de esa plataforma (pc | ps | xbox | switch), o null
function pick(info, want) {
  if (!info || !info.l.length) return null;
  const mine = info.l.filter(x => x.p === want);
  if (mine.length) {
    const top = Math.max(...mine.map(x => x.gen)), best = mine.filter(x => x.gen === top);
    return new Set(best.map(x => x.s)).size === 1 ? best[0].s : null;   // (dos notas distintas para lo mismo: otra edición; ninguna)
  }
  // sin plataforma: solo si es la única nota y el juego solo sale en esa (o en PC con Mac / Linux)
  if (info.l.length === 1 && !info.l[0].p && info.pls && info.pls.includes(want) && info.pls.every(p => p === want || (want === 'pc' && p === 'pcx'))) return info.l[0].s;
  return null;
}
// ---- las de assets/metacritic-wp.json (scripts/make-metacritic-wp.js): al momento y sin conexión ----
const R = { c: 'pc', p: 'ps', x: 'xbox', s: 'switch', o: 'o', m: 'pcx', u: '' };
let LD = null;
function local() {
  if (LD) return LD;
  LD = { g: [], a: {}, n: new Map() };
  try {
    const j = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'assets', 'metacritic-wp.json'), 'utf8'));
    LD = { g: j.g || [], a: j.a || {}, n: new Map() };
    // Cambios de nombre confirmados por AppID. No eliminar «Enhanced» de otros juegos.
    for (const [app, title, alias] of [
      ['2050650', 'Resident Evil 4 (2023 video game)', 'Resident Evil 4'],
      ['2215430', 'Ghost of Tsushima', "Ghost of Tsushima DIRECTOR'S CUT"],
      ['1659040', 'Hitman 3', 'HITMAN World of Assassination'],
      ['1426210', 'It Takes Two (video game)', 'It Takes Two'],
      ['379430', 'Kingdom Come: Deliverance', 'Kingdom Come: Deliverance Royal Edition'],
      ['1771300', 'Kingdom Come: Deliverance II', 'Kingdom Come: Deliverance II Gold Edition'],
      ['3321460', 'Crimson Desert', 'Crimson Desert Enhanced'],
      ['851850', 'Dragon Ball Z: Kakarot', 'DBZ Kakarot'],
      ['742120', 'Dragon Quest XI', 'Dragon Quest XI: Echoes of an Elusive Age - Digital Edition of Light']
    ]) {
      const i = LD.g.findIndex(g => g[0] === title);
      if (i < 0 || (LD.a[app] != null && LD.a[app] !== i)) continue;
      LD.a[app] = i;
      const names = LD.g[i][4] ||= [];
      if (!names.includes(norm(alias))) names.push(norm(alias));
    }
    LD.g.forEach((g, i) => { for (const nm of g[4] || []) { const l = LD.n.get(nm); if (l) { if (!l.includes(i)) l.push(i); } else LD.n.set(nm, [i]); } });
  } catch {}
  return LD;
}
const infoOf = g => ({ l: String(g[3] || '').split(' ').map(x => /^([cpxsoum])(\d+):(\d+)$/.exec(x)).filter(Boolean).map(m => ({ p: R[m[1]], gen: +m[2], s: +m[3] })), pls: [...String(g[2] || '')].map(c => R[c] || 'o') });
// por el número de Steam: la nota de PC (null: el artículo es de otro juego o no la da; undefined: no está)
// Las fichas de PCGamingWiki enlazan la edición concreta con su AppID.
// El artículo general de Wikipedia reúne varias versiones en la misma tabla.
function pcEdition(app, name) {
  const id = String(app || '');
  if (id === '1643320') return 73;
  if (id === '275850') return 61;
  if (id === '214490') return 81;
  if (id === '2215430') return 88;
  if (id === '1850570') return 85;
  if (id) return null;
  const title = norm(name);
  if (/^(?:s t a l k e r|stalker) 2(?: heart of chor?nobyl| heart of chernobyl)?$/.test(title)) return 73;
  if (/^no man ?s sky$/.test(title)) return 61;
  if (title === 'alien isolation') return 81;
  if (stripEd(name) === 'ghost of tsushima') return 88;
  if (stripEd(name) === 'death stranding' && /director/.test(title)) return 85;
  return null;
}
function localApp(app, name) {
  const edition = pcEdition(app,name);
  if (edition) return edition;
  // Las dos ediciones comparten artículo pero tienen filas de PC distintas.
  if (String(app) === '489830') return 74;
  if (String(app) === '72850') return 94;
  if (String(app) === '236870') return 83; // PCGamingWiki, HITMAN (2016).
  const L = local(), i = L.a[String(app)];
  if (i == null) return undefined;
  const g = L.g[i];
  if (name && !sameName(g[0], name) && !(g[4] || []).includes(norm(name)) && !(g[4] || []).includes(stripEd(name))) return null;
  return pick(infoOf(g), 'pc');
}
// por el nombre (en inglés o en español, con o sin la edición), la plataforma y el año si se sabe; si hay más de un juego con nota distinta, ninguno
function localName(name, p = 'pc', y) {
  const L = local();
  const key = norm(name);
  const edition = p === 'pc' && pcEdition(null,name);
  if (edition) return edition;
  // https://en.wikipedia.org/wiki/The_Elder_Scrolls_V:_Skyrim#Reception
  if (p === 'pc' && /^(?:the elder scrolls v )?skyrim (?:special edition|edicion especial)$/.test(key)) return 74;
  if (p === 'pc' && key === 'the elder scrolls v skyrim') return 94;
  // https://en.wikipedia.org/wiki/The_Last_of_Us (tabla de la serie, PS4)
  if (p === 'ps' && /^the last of us (?:remastered|remasterizado)$/.test(key)) return 95;
  if (p === 'pc' && /^(?:hitman|hitman 2016)$/.test(key) && (!y || +y === 2016)) return 83;
  if (p === 'switch' && /^(dragon ball z|dbz) kakarot a new power awakens set$/.test(key))
    return localName('Dragon Ball Z: Kakarot', p);
  if (isQuestS(key)) {
    // La tabla distingue PS4 (S) de PS4. Switch y Xbox solo tienen la edición S.
    if (p === 'ps') return 91;
    return p === 'pc' ? undefined : localName('Dragon Quest XI', p);
  }
  if (/^(dragon quest 11|dq ?11)( echoes of an elusive age| ecos de un pasado perdido)?$/.test(key) && key !== 'dragon quest 11')
    return localName('Dragon Quest XI', p);
  const dated = /^(.*) ((?:19|20)\d\d)$/.exec(key);
  let ix = L.n.get(key) || [];
  if (!ix.length && dated && L.n.get(dated[1])?.length > 1) {
    ix = L.n.get(dated[1]);
    y = +dated[2];
  }
  if (!ix.length) {
    const base = stripEd(name);
    if (key !== base && (L.n.get(base)?.length || 0) > 1) return undefined;
    ix = L.n.get(base) || [];
  }
  // Ediciones que comparten artículo, pero tienen una nota propia para Switch.
  if (!ix.length && p === 'switch') {
    const alias = {
      'mario kart 8 deluxe': 'Mario Kart 8',
      'pokken tournament dx': 'Pokkén Tournament',
      'pokemon espada': 'Pokémon Sword and Shield',
      'pokemon escudo': 'Pokémon Sword and Shield',
      'pokemon perla reluciente': 'Pokémon Brilliant Diamond and Shining Pearl',
      'pokemon diamante brillante': 'Pokémon Brilliant Diamond and Shining Pearl',
      'leyendas pokemon arceus': 'Pokémon Legends: Arceus',
      'leyendas pokemon z a': 'Pokémon Legends: Z-A'
    }[stripEd(name)];
    if (alias) ix = L.n.get(norm(alias)) || [];
  }
  if (!ix.length) {
    const aliases = {
      'fortnite': 'Fortnite Battle Royale',
      'ea sports fifa 23': 'FIFA 23',
      'final fantasy 7 remake intergrade': 'Final Fantasy VII Remake',
      'fall guys ultimate knockout': 'Fall Guys',
      'apex legends trophies': 'Apex Legends',
      'my friend pedro blood bullets bananas': 'My Friend Pedro',
      'tomb raider i 3 remastered starring lara croft': 'Tomb Raider I–III Remastered',
      'tomodachi life una vida de ensueno': 'Tomodachi Life: Living the Dream',
      'super mario bros wonder nintendo switch 2 edition encuentro en el parque belabel': 'Super Mario Bros. Wonder',
      'dying light 2 stay human reloaded edition': 'Dying Light 2',
      'dying light 2 stay human': 'Dying Light 2',
      'where winds meet f2p': 'Where Winds Meet',
      'leyendas pokemon z a': 'Pokémon Legends: Z-A'
    };
    const alt = aliases[stripEd(name)];
    if (alt) ix = L.n.get(norm(alt)) || [];
  }
  if (!ix.length) return undefined;
  if (ix.length > 1) {
    // Las filas antiguas guardan el año en el título del artículo.
    if (!y) return null;
    ix = ix.filter(i => +(L.g[i][1] || /\((\d{4}) video game\)/.exec(L.g[i][0])?.[1]) === +y);
    if (ix.length !== 1) return null;
  }
  const sc = [...new Set(ix.map(i => pick(infoOf(L.g[i]), p)).filter(s => s != null))];
  return sc.length === 1 ? sc[0] : null;
}
function isQuestS(key) {
  return /^(dragon quest 11|dq ?11) ?s( echoes of an elusive age| ecos de un pasado perdido)?( definitive edition| edicion definitiva)?$/.test(key);
}
// Referencia del original, nunca una nota propia de la edición ni una respuesta negativa guardada.
function originalScore(app, name, platform) {
  const key = norm(name);
  if (String(app) === '1295510' || isQuestS(key)) return localName('Dragon Quest XI', platform);
  if (extraContent(key) || String(name).includes('+')) return null;
  const base = stripEd(name).replace(/ (?:enhanced(?: edition)?|definitive edition|edicion definitiva|edicion mejorada|remastered|remasterizado|remasterizada)$/, '');
  if (!base || base === stripEd(name) || /\b(dlc|expansion|season pass|bundle|pack|collection|remake)\b/.test(base)) return null;
  const ix = local().n.get(base);
  if (ix?.length !== 1) return null;
  return pick(infoOf(local().g[ix[0]]), platform);
}


// ---- de dónde sale el artículo ----
const SPARQL = 'https://query.wikidata.org/sparql';
const QOF = {};   // (título del artículo -> su elemento de Wikidata)
// números de Steam → el título de su artículo en la Wikipedia en inglés
async function appTitles(appids) {
  const out = {};
  for (let i = 0; i < appids.length; i += 150) {
    const part = appids.slice(i, i + 150).filter(x => /^\d{1,10}$/.test(x));
    if (!part.length) continue;
    const q = `SELECT ?app ?art ?item WHERE { VALUES ?app { ${part.map(x => '"' + x + '"').join(' ')} } ?item wdt:P1733 ?app . ?art schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> }`;
    const j = await getJ(SPARQL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/sparql-results+json' }, body: 'query=' + encodeURIComponent(q) });
    const seen = {};
    for (const b of (j.results || {}).bindings || []) { const a = b.app.value; seen[a] = (seen[a] || 0) + 1; out[a] = decodeURIComponent(b.art.value.replace(/^https:\/\/en\.wikipedia\.org\/wiki\//, '')).replace(/_/g, ' '); QOF[out[a]] = String(b.item.value).replace(/^.*\//, ''); }
    for (const a in seen) if (seen[a] > 1) delete out[a];   // (más de un juego con ese número: ninguno)
    if (i + 150 < appids.length) await wait(1500);
  }
  return out;
}
// títulos de artículos → { título: { txt, to } } (to: a dónde lleva si es una redirección)
async function pages(titles) {
  const out = {};
  for (let i = 0; i < titles.length; i += 40) {
    const part = titles.slice(i, i + 40);
    const j = await getJ('https://en.wikipedia.org/w/api.php?action=query&prop=revisions&rvprop=content&rvslots=main&format=json&formatversion=2&redirects=1&maxlag=5&titles=' + encodeURIComponent(part.join('|')));
    const q = j.query || {}, nm = {}, rd = new Set();
    for (const n of q.normalized || []) nm[n.from] = n.to;
    for (const n of q.redirects || []) { nm[n.from] = n.to; rd.add(n.from); }
    const pg = {};
    for (const p of q.pages || []) pg[p.title] = p.revisions && p.revisions[0] && p.revisions[0].slots ? p.revisions[0].slots.main.content : '';
    for (const t of part) {
      let tt = t, red = false;
      for (let k = 0; k < 4 && nm[tt]; k++) { if (rd.has(tt)) red = true; tt = nm[tt]; }
      out[t] = { txt: pg[tt] || '', to: red ? tt : null };
    }
    if (i + 40 < titles.length) await wait(1200);
  }
  return out;
}
// lo que no cambia la nota: el nombre de la edición de una tienda
// Solo sufijos completos. Mantener el número de la entrega y los subtítulos.
const EDS = / (?:royal edition|complete|(?:digital )?(?:deluxe|gold|platinum|ultimate|premium|standard)(?: digital)?|(?:deluxe|ultimate|gold|premium) digital edition|(?:edicion|version) (?:de |del )?(?:juego del ano|oro|lujo|coleccionista|especial|premium|ultimate|deluxe)(?: digital)?|(?:digital )?(?:platinum|complete|gold|deluxe|ultimate|standard|collectors?|premium|special|launch|limited|legendary|anniversary|day one|game of the year|goty|imperial|prestige|expanded|exclusive|champions?|legacy|signature|extended|digital) edition|digital (?:deluxe|ultimate)|(?:the )?director(?:s| s)? cut(?: edition)?|(?:edicion|version|montaje|corte) del director|edicion (?:digital )?(?:real|royal|completa|deluxe|de lujo|estandar|oro|especial|limitada|premium|legendaria|aniversario|de coleccionista|juego del ano|del ano|ultimate)|playstation [45]|nintendo switch 2 edition|switch 2 edition|ps5 version|ps4 and ps5|ps[45]|xbox series x s|game of the year|goty|version de bienvenida|version estandar)$/;
const extraContent = t => /\+|\b(?:dlc|expansion|season pass|upgrade|pack|bundle|collection|demo|soundtrack|artbook|remake|pase de temporada|paquete|mejora)\b/i.test(t);
function stripEd(t) {
  let x = norm(t);
  if (extraContent(x) || String(t).includes('+')) return x;
  while (x) {
    if (x === 'mario kart 8 deluxe' || x === 'pokemon gold') break;
    const next = x.replace(EDS,'').trim();
    if (!next || next === x) break;
    x = next;
  }
  return x;
}
// Conservar la ortografía para las consultas que distinguen mayúsculas y signos.
function editionTitle(t) {
  const title = String(t || '').replace(/[™®©]/g,'').trim();
  const base = stripEd(title);
  if (!base || base === norm(title)) return title;
  for (const sep of title.matchAll(/[\s(:\[–—-]+/g)) {
    const head = title.slice(0,sep.index).trim();
    if (norm(head) === base) return head;
  }
  return title;
}
// el artículo es del mismo juego: su título (sin «(video game)») es el nombre, o el nombre sin la edición
const sameName = (art, name) => { const a = norm(String(art).replace(/\s*\([^)]*\)\s*$/, '')); return !!a && (a === norm(name) || a === stripEd(name)); };

// el videojuego que se llama exactamente así en Wikidata (en español o en inglés), con artículo en inglés; si hay más de uno, ninguno
const VG = new Set(['Q7889', 'Q65963104', 'Q21125433', 'Q1066707', 'Q4393107', 'Q16070115', 'Q64170203']);
async function titleArticle(name) {
  const want = [norm(name), stripEd(name)].filter((x, i, a) => x && a.indexOf(x) === i);
  const ids = new Set();
  for (const lang of ['en', 'es']) {
    for (const w of want) {
      const s = await getJ(`https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(w)}&language=${lang}&uselang=${lang}&type=item&limit=10&format=json&maxlag=5`);
      for (const x of s.search || []) if ([x.label, (x.match || {}).text, ...(x.aliases || [])].some(v => v && want.includes(norm(v)))) ids.add(x.id);
      await wait(250);
      if (ids.size) break;
    }
    if (ids.size) break;
  }
  if (!ids.size) return null;
  const e = await getJ(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${[...ids].slice(0, 20).join('|')}&props=claims|sitelinks&sitefilter=enwiki&format=json&maxlag=5`);
  const hits = Object.values(e.entities || {}).filter(x => x && x.claims && (x.claims.P31 || []).some(c => VG.has(((c.mainsnak.datavalue || {}).value || {}).id)) && x.sitelinks && x.sitelinks.enwiki);
  if (hits.length !== 1) return null;
  QOF[hits[0].sitelinks.enwiki.title] = hits[0].id;
  return hits[0].sitelinks.enwiki.title;
}

// ---- lo que usa lib/storeapi.js ----
// [{ id: número de Steam, t: su nombre }] → { id: nota | null }
async function byApps(list) {
  const out = {}, ids = list.map(x => String(x.id));
  ids.forEach(id => { out[id] = null; });
  const arts = await appTitles(ids);
  const titles = [...new Set(Object.values(arts))];
  if (!titles.length) return out;
  await wait(1000);
  const P = await pages(titles);
  for (const x of list) {
    const a = arts[x.id], p = a && P[a];
    if (!p || p.to) continue;   // (sin artículo propio: lleva al de otro juego -su edición original-)
    if (x.t && !sameName(a, x.t)) continue;   // (el artículo es de otro juego: el original de un remaster)
    out[x.id] = await scoreOf(p.txt, QOF[a], 'pc').catch(() => null);
  }
  return out;
}
// [{ k, t: nombre, p: pc | ps | xbox | switch }] → { k: nota | null }
async function byTitles(list) {
  const out = {}, arts = {};
  // (de tres en tres a la vez: Wikidata pide no más de unas pocas a la vez)
  let ok = 0, err = null;
  for (let i = 0; i < list.length; i += 3) {
    await Promise.all(list.slice(i, i + 3).map(async x => {
      try { const a = await titleArticle(x.t); ok++; out[x.k] = null; if (a) arts[x.k] = a; } catch (e) { err = e; }   // (sin contestar: sin guardar, otro día)
    }));
  }
  if (!ok && err) throw err;   // (sin conexión: ninguno ha contestado)
  const titles = [...new Set(Object.values(arts))];
  if (!titles.length) return out;
  const P = await pages(titles);
  for (const x of list) { const a = arts[x.k], p = a && P[a]; if (p && p.txt) out[x.k] = await scoreOf(p.txt, QOF[a], x.p || 'pc').catch(() => null); }
  return out;
}
module.exports = { pcEdition, editionTitle, extraContent, originalScore, norm, local, localApp, localName, infoOf, byApps, byTitles, parse, pick, scoreOf, wdScores, stripEd, sameName, titleArticle };
