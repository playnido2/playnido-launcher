// Baja de la Wikipedia en inglés las notas de Metacritic de todos los artículos de videojuegos con la tabla {{Video game reviews}} y las deja en
// assets/metacritic-wp.json (lib/wpmc.js local): salen desde el primer arranque y sin conexión. (14-12-2026, el usuario: «haz que haya todas las
// notas de metacritic») Unas 17.000 páginas, de 50 en 50, una petición cada vez; con su elemento de Wikidata (número de Steam P1733, nombres en
// inglés y español, año). Nada de metacritic.com. Uso: node scripts/make-metacritic-wp.js
const fs = require('fs'), path = require('path');
const W = require('../lib/wpmc');
const UA = { 'User-Agent': 'Playnido/1.0 (Windows game launcher; +https://playnido2.github.io/playnido/) build script' };
const wait = ms => new Promise(r => setTimeout(r, ms));
async function getJ(url, opt = {}) {
  for (let i = 0; i < 6; i++) {
    try {
      const r = await fetch(url, { ...opt, headers: { ...UA, ...(opt.headers || {}) }, signal: AbortSignal.timeout(120000) });
      if (r.status === 429 || r.status >= 500) { await wait((+r.headers.get('retry-after') || 20) * 1000); continue; }
      const t = await r.text();
      if (!/^\s*\{/.test(t)) throw new Error('no json ' + r.status);
      const j = JSON.parse(t);
      if (j.error && j.error.code === 'maxlag') { await wait(5000); continue; }
      return j;
    } catch (e) { if (i === 5) throw e; await wait(5000); }
  }
  throw new Error('sin respuesta: ' + url.slice(0, 80));
}
const API = 'https://en.wikipedia.org/w/api.php?format=json&formatversion=2&maxlag=5&';
const P = { pc: 'c', ps: 'p', xbox: 'x', switch: 's', o: 'o', pcx: 'm', '': 'u' };

(async () => {
  const t0 = Date.now();
  // 1) los artículos con la tabla
  const pages = [];
  let c = '';
  for (;;) {
    const j = await getJ(API + 'action=query&list=embeddedin&eititle=Template:Video_game_reviews&einamespace=0&eilimit=500' + c);
    pages.push(...j.query.embeddedin.map(x => x.pageid));
    if (!j.continue) break;
    c = '&eicontinue=' + encodeURIComponent(j.continue.eicontinue);
  }
  console.log('artículos', pages.length);
  // 2) su texto: la tabla, sus plataformas y su elemento de Wikidata
  const G = [];   // { t, q, l, pls, wd }
  for (let i = 0; i < pages.length; i += 50) {
    const j = await getJ(API + 'action=query&prop=revisions|pageprops&ppprop=wikibase_item&rvprop=content&rvslots=main&pageids=' + pages.slice(i, i + 50).join('|'));
    for (const p of (j.query || {}).pages || []) {
      const txt = p.revisions && p.revisions[0] && p.revisions[0].slots ? p.revisions[0].slots.main.content : '';
      const info = W.parse(txt);
      if (!info || (!info.l.length && !info.wd)) continue;
      G.push({ t: p.title, q: (p.pageprops || {}).wikibase_item || '', l: info.l, pls: info.pls || [], wd: info.wd });
    }
    if (i % 2000 === 0) console.log(`  ${i}/${pages.length} · con nota ${G.length} · ${Math.round((Date.now() - t0) / 1000)} s`);
    await wait(300);
  }
  // 3) las que la tabla saca de Wikidata
  const wq = G.filter(g => g.wd && !g.l.length && g.q).map(g => g.q);
  const ws = {};
  for (let i = 0; i < wq.length; i += 50) { Object.assign(ws, await W.wdScores(wq.slice(i, i + 50))); await wait(300); }
  for (const g of G) if (g.wd && !g.l.length && ws[g.q]) g.l = ws[g.q];
  const K = G.filter(g => g.l.length);
  console.log('con nota', K.length, '(de Wikidata', wq.length + ')');
  // 4) Wikidata: número de Steam, nombres (inglés, español) y año
  const byQ = new Map(K.filter(g => /^Q\d+$/.test(g.q)).map(g => [g.q, g]));
  const qs = [...byQ.keys()];
  for (let i = 0; !process.env.PN_NAMES_ONLY && i < qs.length; i += 120) {
    const part = qs.slice(i, i + 120);
    const q = `SELECT ?item ?app ?l ?y WHERE { VALUES ?item { ${part.map(x => 'wd:' + x).join(' ')} }
      { ?item wdt:P1733 ?app } UNION { ?item rdfs:label|skos:altLabel ?l FILTER(LANG(?l) IN ("en", "es", "mul")) } UNION { ?item wdt:P577 ?d BIND(YEAR(?d) AS ?y) } }`;
    // (14-12-2026: una consulta que falla no tira todo lo bajado: esos juegos quedan sin número de Steam ni nombres de Wikidata)
    const j = await getJ('https://query.wikidata.org/sparql', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/sparql-results+json' }, body: 'query=' + encodeURIComponent(q) }).catch(e => { console.log('  wikidata falla:', e.message); return null; });
    for (const b of (j && j.results ? j.results.bindings : [])) {
      const g = byQ.get(b.item.value.replace(/^.*\//, ''));
      if (!g) continue;
      if (b.app) (g.apps = g.apps || new Set()).add(b.app.value);
      if (b.l) (g.names = g.names || new Set()).add(W.norm(b.l.value));
      if (b.y) g.y = Math.min(g.y || 9999, +b.y.value);
    }
    await wait(500);
  }
  // 5) el archivo: g = [título, año, plataformas, notas, nombres]; a = { número de Steam: índice }
  const out = { v: 1, at: Date.now(), g: [], a: {} };
  const seenApp = {};
  for (const g of K) {
    const names = new Set(g.names || []);
    names.add(W.norm(g.t.replace(/\s*\([^)]*\)\s*$/, '')));
    const idx = out.g.length;
    out.g.push([g.t, g.y && g.y < 9999 ? g.y : 0, g.pls.map(p => P[p] || 'o').join(''), g.l.map(x => (P[x.p] || 'o') + x.gen + ':' + x.s).join(' '), [...names].filter(Boolean)]);
    for (const a of g.apps || []) { seenApp[a] = (seenApp[a] || 0) + 1; out.a[a] = idx; }
  }
  for (const a in seenApp) if (seenApp[a] > 1) delete out.a[a];   // (un número en dos juegos: ninguno)
  const f = path.join(__dirname, '..', 'assets', 'metacritic-wp.json');
  fs.writeFileSync(f, JSON.stringify(out));
  console.log(`listo: ${out.g.length} juegos, ${Object.keys(out.a).length} números de Steam, ${Math.round(fs.statSync(f).size / 1024)} KB, ${Math.round((Date.now() - t0) / 1000)} s`);
})().catch(e => { console.error(e); process.exit(1); });
