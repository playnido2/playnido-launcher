// ---------- Las notas de Metacritic de Wikidata, todas de una vez (14-12-2026) ----------
// (el usuario: «la nota en todos los juegos que tienen nota de Metacritic, y que no se tarde») Wikidata (CC0) guarda la nota de Metacritic de unos
// quinientos videojuegos (14-12-2026: 509; las demás notas de Metacritic que guarda son de películas y discos): la propiedad «review score» (P444) dada por Metacritic (P447 = Q150248), a veces con su plataforma (P400). Se bajan todas
// en unas pocas consultas (build) y van dentro de la app (assets/metacritic-wd.json, scripts/make-metacritic-wd.js): salen al momento y sin
// conexión. Una vez por semana se vuelven a bajar en segundo plano (refresh) y se guardan en este PC (metacritic-wd.json). Nada de metacritic.com.
// Emparejamiento estricto (lookupApp, lookupName): por el número de Steam (P1733); si no, por el nombre (en inglés o en español, palabra por
// palabra), el año si se sabe y la plataforma (la nota de un juego de PS5 es la de PS5); si hay más de un juego que vale, ninguno.
const fs = require('fs'), path = require('path');
const UA = { 'User-Agent': 'Playnido/1.0 (Windows desktop game launcher)' };
const ROMAN = { ii: '2', iii: '3', iv: '4', vi: '6', vii: '7', viii: '8', ix: '9', xi: '11', xii: '12', xiii: '13', xiv: '14', xv: '15', xvi: '16' };
const norm = t => String(t || '').replace(/&(?:amp|#38|#x26);/gi, '&').replace(/[™®©]/g, '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/['’`´]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').trim().split(' ').map(w => ROMAN[w] || w).join(' ');
// plataformas: bits (1 PC, 2 PlayStation, 4 Xbox, 8 Switch, 16 otra) y el sitio de su nota en cada juego
const PB = { pc: 1, ps: 2, xbox: 4, switch: 8 }, PI = { pc: 2, ps: 3, xbox: 4, switch: 5 };
const plGroup = l => /windows|personal computer|\bms-?dos\b|^dos$|^pc$/i.test(l) ? 'pc' : /^playstation/i.test(l) ? 'ps' : /^xbox/i.test(l) ? 'xbox' : /nintendo switch/i.test(l) ? 'switch' : 'o';
const WEEK = 7 * 86400e3;

async function sparql(q, ms = 90000) {
  for (let i = 0; i < 3; i++) {
    const r = await fetch('https://query.wikidata.org/sparql', { method: 'POST', signal: AbortSignal.timeout(ms),
      headers: { ...UA, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/sparql-results+json' }, body: 'query=' + encodeURIComponent(q) });
    if (r.status === 429 || r.status >= 500) { await new Promise(res => setTimeout(res, (+r.headers.get('retry-after') || 30) * 1000)); continue; }
    if (!r.ok) throw new Error('wikidata ' + r.status);
    return (((await r.json()) || {}).results || {}).bindings || [];
  }
  throw new Error('wikidata: no contesta');
}
const qid = v => String(v || '').replace(/^.*\/entity\//, '');
const score = v => { const m = /^(\d{1,3})\s*\/\s*100$/.exec(String(v || '').trim()); return m && +m[1] > 0 && +m[1] <= 100 ? +m[1] : null; };

// Todo de Wikidata -> { v, at, i: [[año, plataformas, PC, PS, Xbox, Switch, sin plataforma]], a: { appid: índice }, n: { nombre: [índices] } }
async function build(log = () => {}) {
  const t0 = Date.now();
  const rows = await sparql('SELECT ?item ?score ?plq WHERE { ?item p:P444 ?st . ?st ps:P444 ?score ; pq:P447 wd:Q150248 . OPTIONAL { ?st pq:P400 ?plq } }');
  const S = new Map();   // item -> [{ s, pl }]
  for (const b of rows) { const s = score(b.score && b.score.value); if (!s) continue; const k = qid(b.item.value); if (!S.has(k)) S.set(k, []); S.get(k).push({ s, pl: b.plq ? qid(b.plq.value) : '' }); }
  log(`notas: ${rows.length} (${S.size} obras), ${Date.now() - t0} ms`);
  const ids = [...S.keys()], M = new Map();
  for (let i = 0; i < ids.length; i += 2500) {
    const part = ids.slice(i, i + 2500);
    const r = await sparql(`SELECT ?item (SAMPLE(?en) AS ?l) (SAMPLE(?es) AS ?le) (GROUP_CONCAT(DISTINCT ?app; separator=" ") AS ?apps) (MIN(YEAR(?d)) AS ?y)
      (GROUP_CONCAT(DISTINCT STRAFTER(STR(?ip), "entity/"); separator=" ") AS ?pls) (GROUP_CONCAT(DISTINCT STRAFTER(STR(?t), "entity/"); separator=" ") AS ?ts) WHERE { VALUES ?item { ${part.map(x => 'wd:' + x).join(' ')} }
      OPTIONAL { ?item rdfs:label ?en FILTER(lang(?en) = "en") } OPTIONAL { ?item rdfs:label ?es FILTER(lang(?es) = "es") }
      OPTIONAL { ?item wdt:P1733 ?app } OPTIONAL { ?item wdt:P31 ?t } OPTIONAL { ?item wdt:P577 ?d } OPTIONAL { ?item wdt:P400 ?ip } } GROUP BY ?item`);
    for (const b of r) M.set(qid(b.item.value), { l: b.l ? b.l.value : '', le: b.le ? b.le.value : '', apps: b.apps && b.apps.value ? b.apps.value.split(' ') : [],
      vg: !!(b.ts && /\bQ7889\b/.test(b.ts.value)), y: b.y ? +b.y.value : 0, pls: b.pls && b.pls.value ? b.pls.value.split(' ') : [] });
    log(`datos: ${Math.min(ids.length, i + 2500)}/${ids.length}`);
  }
  // los nombres de las plataformas (para saber cuál es PC, PlayStation, Xbox o Switch)
  const pq = new Set();
  for (const L of S.values()) for (const x of L) if (x.pl) pq.add(x.pl);
  for (const m of M.values()) for (const p of m.pls) pq.add(p);
  const G = {};
  const pl = [...pq];
  for (let i = 0; i < pl.length; i += 400) {
    const r = await sparql(`SELECT ?p ?l WHERE { VALUES ?p { ${pl.slice(i, i + 400).map(x => 'wd:' + x).join(' ')} } ?p rdfs:label ?l FILTER(lang(?l) = "en") }`);
    for (const b of r) G[qid(b.p.value)] = plGroup(b.l.value);
  }
  const out = { v: 1, at: Date.now(), i: [], a: {}, n: {} };
  for (const [k, L] of S) {
    const m = M.get(k);
    // (solo videojuegos -son videojuegos, o tienen plataforma o número de Steam-: Metacritic también puntúa películas y discos)
    if (!m || (!m.vg && !m.pls.length && !m.apps.length)) continue;
    let mask = 0;
    for (const p of m.pls) { const g = G[p] || 'o'; mask |= PB[g] || 16; }
    const by = { pc: [], ps: [], xbox: [], switch: [], '*': [] };
    for (const x of L) { const g = x.pl ? G[x.pl] || 'o' : '*'; if (by[g]) by[g].push(x.s); }
    // (de una plataforma, la más alta -PS4 y PS5, por ejemplo-; sin plataforma, solo si todas dicen lo mismo)
    const one = (L, any) => { const u = [...new Set(L)]; return !u.length ? 0 : u.length === 1 ? u[0] : any ? 0 : Math.max(...u); };
    const row = [m.y || 0, mask, one(by.pc), one(by.ps), one(by.xbox), one(by.switch), one(by['*'], true)];
    if (!row.slice(2).some(Boolean)) continue;
    const ix = out.i.push(row) - 1;
    for (const a of m.apps) if (/^\d{1,10}$/.test(a)) out.a[a] = out.a[a] == null ? ix : -1;   // (-1: dos juegos con el mismo número; ninguno)
    for (const l of new Set([norm(m.l), norm(m.le)].filter(Boolean))) (out.n[l] = out.n[l] || []).push(ix);
  }
  // (los nombres que llevan también otros videojuegos -con nota o sin ella: «Doom» de 1993 y de 2016-: sin el año, ninguno)
  const raw = new Map();
  for (const m of M.values()) for (const l of [m.l, m.le]) if (l && out.n[norm(l)]) raw.set(l, norm(l));
  const labs = [...raw.keys()];
  out.amb = [];
  for (let i = 0; i < labs.length; i += 200) {
    const L = labs.slice(i, i + 200).map(l => JSON.stringify(l));
    const r = await sparql(`SELECT ?l (COUNT(DISTINCT ?g) AS ?n) WHERE { VALUES ?l { ${L.map(l => l + '@en').concat(L.map(l => l + '@es')).join(' ')} }
      ?g rdfs:label ?l ; wdt:P31 wd:Q7889 } GROUP BY ?l`);
    for (const b of r) if (+b.n.value > 1 || +b.n.value > new Set(out.n[norm(b.l.value)] || []).size) out.amb.push(norm(b.l.value));
  }
  out.amb = [...new Set(out.amb)];
  log(`juegos: ${out.i.length}, nombres con otros juegos: ${out.amb.length}, con número de Steam: ${Object.keys(out.a).length}, nombres: ${Object.keys(out.n).length}, ${Date.now() - t0} ms`);
  return out;
}

// ---- en la app ----
const userFile = () => { try { return path.join(require('electron').app.getPath('userData'), 'metacritic-wd.json'); } catch { return null; } };
const bundled = () => path.join(__dirname, '..', 'assets', 'metacritic-wd.json');
let D = null, busy = false;
function load() {
  if (D) return D;
  let best = null;
  for (const f of [bundled(), userFile()]) {
    try { const o = JSON.parse(fs.readFileSync(f, 'utf8')); if (o && o.v === 1 && Array.isArray(o.i) && (!best || o.at > best.at)) best = o; } catch {}
  }
  D = best || { v: 1, at: 0, i: [], a: {}, n: {} };
  return D;
}
const scoreOf = (row, p) => {
  if (!row) return null;
  const own = row[PI[p] || 2];
  if (own) return own;
  // (la nota sin plataforma: si el juego está en esa plataforma o no dice en cuáles)
  return row[6] && (!row[1] || row[1] & (PB[p] || 1)) ? row[6] : null;
};
// por el número de Steam: la nota de PC, null si Wikidata no la tiene
function lookupApp(app) { const d = load(), ix = d.a[String(app)]; return ix == null || ix < 0 ? null : scoreOf(d.i[ix], 'pc'); }
// por el nombre ya normalizado (norm), el año (o nada) y la plataforma (pc, ps, xbox, switch)
function lookupName(tk, y, p = 'pc', explicit = false) {
  const d = load();
  if (!y && (d.amb || []).includes(tk)) return null;
  const L = [...new Set(d.n[tk] || [])].map(ix => d.i[ix]).filter(r => r && (!y || +y === r[0]) && (!r[1] || r[1] & (PB[p] || 1)));
  if (L.length !== 1) return null;
  return explicit ? L[0][PI[p]] || null : scoreOf(L[0], p);
}
// una vez por semana, en segundo plano: las de ahora, guardadas en este PC
async function refresh() {
  const d = load();
  if (busy || Date.now() - d.at < WEEK) return false;
  busy = true;
  try {
    const o = await build();
    if (o.i.length < 300 || o.i.length < load().i.length * 0.8) return false;   // (una respuesta a medias no sustituye a la buena)
    const f = userFile();
    if (f) fs.writeFileSync(f, JSON.stringify(o));
    D = o;
    return true;
  } catch { return false; } finally { busy = false; }
}
module.exports = { build, load, lookupApp, lookupName, refresh, norm, _set: o => { D = o; } };
