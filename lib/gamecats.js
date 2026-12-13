// Categorías de los juegos para los filtros «Cooperativo» y «Multijugador online» de la pestaña Juegos.
//  - Juegos de Steam (o que están en Steam con el mismo nombre): las categorías de su ficha (IStoreBrowseService/GetItems, de 50 en 50):
//      cooperativo = Co-op (9), Co-op online (38), Co-op a pantalla partida (39), Co-op LAN (48)
//      online      = JcJ online (36), Co-op online (38), MMO (20), Multijugador multiplataforma (27), o multijugador sin nada local
//  - Los que no están en Steam (exclusivos de consola):
//      Nintendo (eShop europea, el juego con ese mismo nombre): online = juego online de hasta 3 o más, o desde 2 (las de «de 1 a 2»
//      son intercambios, como Leyendas Pokémon: Arceus); cooperativo = Wikidata dice cooperativo y es de 2 jugadores o más.
//      Los demás: Wikidata, su «modo de juego» (P404), solo si el nombre es el mismo: cooperativo = modo cooperativo (Q1758804);
//      online = jugador contra jugador (Q719798). «Multijugador» (Q6895044) a secas ya no cuenta: no dice si es online o en el sofá
//      (salían como online juegos sin nada online).
// Se guarda todo en cats.json (no cambia) y se va buscando poco a poco, en segundo plano, lo que falta.
const fs = require('fs');
const path = require('path');

const UA = { 'User-Agent': 'Playnido/1.0 (Windows game launcher; +https://playnido2.github.io/playnido/)' };
const T = () => AbortSignal.timeout(15000);
const getJ = async (u, h) => { const r = await fetch(u, { headers: h || UA, signal: T() }); if (!r.ok) throw new Error(String(r.status)); return r.json(); };
const norm = t => String(t || '').replace(/[™®©]/g, '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const sleep = ms => new Promise(r => setTimeout(r, ms));

const VER = 4;   // (2: Nintendo y Wikidata con el nombre exacto; lo buscado con la 1 se vuelve a buscar. 4: los apuntados como «no está en Steam» con Steam sin contestar, otra vez)
let file = null, db = { steam: {}, title: {} }, dirty = false, findId = null, onNew = null;
function init(dataDir, opts) {
  file = path.join(dataDir, 'cats.json');
  try { db = Object.assign({ steam: {}, title: {} }, JSON.parse(fs.readFileSync(file, 'utf8'))); } catch {}
  for (const k of ['steam', 'title']) if (!db[k] || typeof db[k] !== 'object' || Array.isArray(db[k])) db[k] = {};   // (un archivo dañado no deja Playnido sin arrancar)
  if (db.v !== VER) { for (const k in db.title) if (!db.title[k] || !db.title[k].s) delete db.title[k]; db.v = VER; dirty = true; }
  findId = opts.findId; onNew = opts.onNew;
}
const save = () => { if (!dirty || !file) return; dirty = false; try { fs.writeFileSync(file, JSON.stringify(db)); } catch {} };

const fromSteam = ids => {
  const h = n => ids.includes(n);
  const local = [24, 37, 39, 47, 48].some(h);
  const coop = [9, 38, 39, 48].some(h), online = [36, 38, 20, 27].some(h) || (h(1) && !local);
  // (coreOnline / coreCoop: el juego ES eso, no lo trae de extra: MMO, o sin modo para un jugador (2))
  return { coop, online, coreOnline: online && (h(20) || !h(2)), coreCoop: coop && !h(2) };
};
const fromWd = (m, nx) => nx
  ? { coop: m.includes('Q1758804') && nx.to >= 2, online: (nx.onTo || 0) >= 3 || nx.on >= 2 }
  : { coop: m.includes('Q1758804'), online: m.includes('Q719798') };

// items: [{ key, steam (id o null), title }] → { key: { coop, online } } de lo que ya se sabe; lo demás se busca detrás
function get(items) {
  const out = {}, want = [];
  for (const it of items || []) {
    const sid = it.steam && /^\d+$/.test(String(it.steam)) ? String(it.steam) : null;
    let r = null;
    if (sid) { const c = db.steam[sid]; if (c) r = fromSteam(c); else want.push(it); }
    else {
      const n = norm(it.title), t = db.title[n];
      if (t) { if (t.s && db.steam[t.s]) r = fromSteam(db.steam[t.s]); else if (t.s) want.push({ key: it.key, steam: t.s, title: it.title }); else if (t.w || t.nx) r = fromWd(t.w || [], t.nx); }
      else if (n) want.push(it);
    }
    if (r) out[it.key] = r;
  }
  if (want.length) queue(want);
  return out;
}

const pending = new Map(); let running = false;
function queue(items) { for (const it of items) if (!pending.has(it.key)) pending.set(it.key, it); if (!running) run().catch(() => {}).finally(() => { running = false; save(); }); }
async function run() {
  running = true;
  let found = 0;
  while (pending.size) {
    const batch = [...pending.values()].slice(0, 50);
    for (const it of batch) pending.delete(it.key);
    // 1) los que no tienen id de Steam: se busca por el nombre (Steam y, si no está, Wikidata)
    const steamIds = new Set();
    for (const it of batch) {
      if (it.steam && /^\d+$/.test(String(it.steam))) { steamIds.add(String(it.steam)); continue; }
      const n = norm(it.title); if (!n || db.title[n]) continue;
      let sid = null; try { sid = findId ? await findId(it.title) : null; } catch { sid = undefined; }
      if (sid === undefined) { await sleep(400); continue; }   // (Steam no ha contestado: no es que no esté; la próxima vez)
      if (sid) { db.title[n] = { s: sid }; steamIds.add(sid); }
      else {
        // (un fallo de la red no se guarda: se vuelve a intentar otro día)
        try {
          const nx = await nintendo(it.title).catch(() => undefined);
          if (nx === undefined) throw new Error('red');
          const w = await wikidata(it.title);
          db.title[n] = { s: null, w: w || [], nx: nx || undefined }; if ((w && w.length) || nx) found++;
        } catch {}
        await sleep(800);
      }
      dirty = true;
      await sleep(400);
    }
    // 2) las categorías de Steam, de una vez
    const ask = [...steamIds].filter(id => !db.steam[id]);
    for (let i = 0; i < ask.length; i += 50) {
      const part = ask.slice(i, i + 50);
      try {
        const q = encodeURIComponent(JSON.stringify({ ids: part.map(appid => ({ appid: +appid })), context: { language: 'spanish', country_code: 'ES' }, data_request: { include_basic_info: true } }));
        const j = await getJ(`https://api.steampowered.com/IStoreBrowseService/GetItems/v1?input_json=${q}`);
        for (const x of (j.response && j.response.store_items) || []) { db.steam[String(x.appid)] = ((x.categories || {}).supported_player_categoryids) || []; found++; }
        for (const id of part) if (!db.steam[id]) db.steam[id] = [];
        dirty = true;
      } catch {}
      await sleep(500);
    }
    save();
    if (found && onNew) { found = 0; try { onNew(); } catch {} }
  }
}
const limpio = title => String(title).replace(/[™®©]/g, '').replace(/\s*[-–:]?\s*(Nintendo Switch 2 Edition|para Nintendo Switch|for Nintendo Switch)$/i, '').trim();
// El juego de Switch con ese mismo nombre en la eShop europea: { on: desde cuántos online, to: hasta cuántos } o null si no está
async function nintendo(title) {
  const t = limpio(title);
  const j = await getJ(`https://searching.nintendo-europe.com/es/select?q=${encodeURIComponent(t)}&fq=type:GAME&rows=8&wt=json`, {});
  const d = ((j.response || {}).docs || []).find(x => norm(x.title) === norm(t) && (x.playable_on_txt || []).some(p => p === 'HAC' || p === 'BEE'));
  return d ? { on: +d.players_from_online_i || 0, onTo: +d.players_to_online_i || 0, to: +d.players_to || 1 } : null;
}
// El «modo de juego» (P404) del videojuego con ese nombre en Wikidata (el mismo nombre, no el primero que salga)
async function wikidata(title) {
  const t = limpio(title);
  const s = await getJ(`https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(t)}&language=es&uselang=es&type=item&limit=7&format=json`);
  const ids = (s.search || []).filter(x => norm((x.match || {}).text || x.label) === norm(t) || norm(x.label) === norm(t)).map(x => x.id);
  if (!ids.length) return null;
  const e = await getJ(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${ids.join('|')}&props=claims&format=json`);
  const isGame = x => x && x.claims && (x.claims.P31 || []).some(c => ((c.mainsnak.datavalue || {}).value || {}).id === 'Q7889');
  const hit = ids.map(id => e.entities[id]).find(isGame);
  return hit ? (hit.claims.P404 || []).map(c => ((c.mainsnak.datavalue || {}).value || {}).id).filter(Boolean) : null;
}
module.exports = { init, get };
