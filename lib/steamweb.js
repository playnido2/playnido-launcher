// Steam sin clave de desarrollador. Steam pide gastar 5 $ para dar una clave web, así que Playnido no la usa:
// con la sesión que inicias en el navegador interno se abre, oculta, una página de tu perfil de la comunidad
// y desde ella se llama a los servicios internos que usa la propia web (/um/…, en formato protobuf).
const { BrowserWindow } = require('electron');
const pb = require('./pb');

let ses = null;
const setSession = s => { ses = s; };

// (12-12-2026: con un tope. Si la página se cae o Steam no contesta, la promesa de executeJavaScript no acaba nunca: «Actualizar» tampoco)
const tope = (p, ms) => { let t; return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error('Steam no respondió')), ms); })]).finally(() => clearTimeout(t)); };
// Abre la página oculta, ejecuta fn(call, info) y la cierra.
async function withPage(fn) {
  if (!ses) throw new Error('Steam no está listo');
  const w = new BrowserWindow({ show: false, width: 1000, height: 700, webPreferences: { session: ses, sandbox: true, contextIsolation: true, javascript: true } });
  try {
    await tope(w.loadURL('https://steamcommunity.com/my/'), 25000);
    const info = await tope(w.webContents.executeJavaScript(`(() => {
      const out = { url: location.href, steamid: null, name: null };
      try {
        const d = JSON.parse(document.getElementById('valve-ssr-data').textContent);
        out.steamid = d.UserConfig && d.UserConfig.logged_in ? d.UserConfig.steamid : null;
        const h = JSON.parse(d.loaderData[0]); out.name = h.currentUserLinkDetails.public_data.persona_name;
      } catch (e) {}
      if (!out.steamid && typeof g_steamID === 'string') out.steamid = g_steamID;
      if (!out.name) { const n = document.querySelector('.actual_persona_name'); if (n) out.name = n.textContent.trim(); }
      return out;
    })()`), 15000);
    if (!info.steamid || /\/login/.test(info.url)) throw new Error('No has iniciado sesión en Steam. Pulsa Conectar e inicia sesión.');
    const call = async (method, fields) => {
      const q = encodeURIComponent(pb.encode(fields).toString('base64'));
      const r = await tope(w.webContents.executeJavaScript(`fetch('/um/${method}/?input_protobuf_encoded=${q}', { credentials: 'include' })
        .then(async r => { const b = new Uint8Array(await r.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return { status: r.status, type: r.headers.get('content-type') || '', b64: btoa(s) }; })
        .catch(e => ({ status: 0, error: String(e) }))`), 30000);
      if (r.status !== 200 || !/octet/.test(r.type)) throw new Error(`Steam respondió ${r.status || r.error}`);
      return pb.decode(Buffer.from(r.b64, 'base64'));
    };
    return await fn(call, info);
  } finally { try { w.destroy(); } catch {} }
}

const num = v => (v == null ? 0 : Number(v));
const first = (m, f) => (m[f] ? m[f][0] : undefined);
const ICON = (appid, f) => f ? `https://cdn.fastly.steamstatic.com/steamcommunity/public/images/apps/${appid}/${f}` : null;

// Juegos con horas y, para los jugados, logros conseguidos / totales.
async function sync() {
  return withPage(async (call, info) => {
    const sid = BigInt(info.steamid);
    // CPlayer_GetOwnedGames_Request: steamid=1, include_appinfo=2, include_played_free_games=3, skip_unvetted_apps=6, language=7
    const r = await call('Player/GetOwnedGames', [[1, sid], [2, true], [3, true], [6, false], [7, 'spanish']]);
    const owned = (r[2] || []).map(b => {
      const g = pb.decode(b);
      return { id: String(num(first(g, 1))), title: pb.str(first(g, 2)), minutes: num(first(g, 4)), last: num(first(g, 11)) };
    }).filter(g => g.title);
    // Grupo familiar de Steam: juegos que comparten contigo
    let family = [], famStats = null, famMal = false, achMal = false;   // (famMal, achMal: Steam no ha contestado; lib/consoles.js deja lo de antes)
    try {
      const gr = await call('FamilyGroups/GetFamilyGroupForUser', [[1, sid]]);
      const gid = first(gr, 1);
      if (gid && !num(first(gr, 2))) {
        // CFamilyGroups_GetSharedLibraryApps_Request: family_groupid=1 (fixed64), include_own=2, include_excluded=3, language=5, steamid=8 (fixed64)
        const r2 = await call('FamilyGroups/GetSharedLibraryApps', [[1, { f64: BigInt(gid) }], [2, true], [3, false], [5, 'spanish'], [8, { f64: sid }]]);
        const mine = new Set(owned.map(g => g.id));
        famStats = { total: (r2[1] || []).length, types: {}, excl: 0 };
        for (const b of r2[1] || []) {
          const x = pb.decode(b), id = String(num(first(x, 1))), type = num(first(x, 14)), excl = num(first(x, 10));
          famStats.types[type] = (famStats.types[type] || 0) + 1; if (excl) famStats.excl++;
          if (mine.has(id) || excl) continue;
          const cap = pb.str(first(x, 8));
          family.push({ id, title: pb.str(first(x, 6)), minutes: num(first(x, 13)), last: num(first(x, 12)), family: true,
            tile: cap ? `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/${cap}` : null, type });
        }
      }
    } catch { famMal = true; }
    // CPlayer_GetTopAchievementsForGames_Request: steamid=1, language=2, max_achievements=3, appids=4 (repetido)
    // (tuyos y del grupo familiar: los logros son de tu cuenta aunque el juego sea de otro miembro)
    const all = [...owned, ...family];
    const played = all.filter(g => g.minutes > 0).map(g => +g.id);
    const ach = [];
    for (let i = 0; i < played.length; i += 25) {
      try {
        const t = await call('Player/GetTopAchievementsForGames', [[1, sid], [2, achLang()], [3, 10000], [4, played.slice(i, i + 25)]]);
        for (const b of t[1] || []) {
          const x = pb.decode(b), id = String(num(first(x, 1))), total = num(first(x, 2));
          if (!total) continue;
          const g = all.find(o => o.id === id);
          ach.push({ id, title: g ? g.title : id, cur: (x[3] || []).length, total });
        }
      } catch { achMal = true; }
    }
    return { steamid: info.steamid, user: info.name, owned, ach, family, famStats, famMal, achMal };
  });
}

// Lista completa de logros de un juego: definiciones + los que tienes.
async function achList(appid) {
  return withPage(async (call, info) => {
    const sid = BigInt(info.steamid);
    const [defs, top] = await Promise.all([
      call('Player/GetGameAchievements', [[1, +appid], [2, achLang()]]),
      call('Player/GetTopAchievementsForGames', [[1, sid], [2, achLang()], [3, 10000], [4, [+appid]]]),
    ]);
    const got = new Set();
    for (const b of top[1] || []) for (const a of pb.decode(b)[3] || []) got.add(pb.str(first(pb.decode(a), 3)));
    return (defs[1] || []).map(b => {
      const d = pb.decode(b), name = pb.str(first(d, 2)), earned = got.has(name);
      return { name, desc: pb.str(first(d, 3)), img: ICON(appid, pb.str(first(d, earned ? 4 : 5))), type: 'steam', earned, date: null };
    });
  });
}

// Diagnóstico: grupo familiar
const dump = (m, d = 0) => Object.fromEntries(Object.entries(m).map(([k, a]) => [k, a.slice(0, 3).map(x => Buffer.isBuffer(x) ? (/^[ -~]+$/.test(pb.str(x)) ? pb.str(x).slice(0, 60) : (d < 2 ? (() => { try { return dump(pb.decode(x), d + 1); } catch { return 'bin' + x.length; } })() : 'bin' + x.length)) : String(x)).concat(a.length > 3 ? ['…x' + a.length] : [])]));
async function famProbe() {
  return withPage(async (call, info) => {
    const sid = BigInt(info.steamid), out = {};
    for (const [n, f] of [['var', [[1, sid]]], ['f64', [[1, { f64: sid }]]]]) {
      try { out['group_' + n] = dump(await call('FamilyGroups/GetFamilyGroupForUser', f)); } catch (e) { out['group_' + n] = 'ERR ' + e.message; }
    }
    return out;
  });
}
async function famApps(gid) {
  return withPage(async (call, info) => {
    const sid = BigInt(info.steamid), out = {};
    for (const [n, f] of [['a', [[1, { f64: BigInt(gid) }], [2, true], [3, false], [5, 'spanish'], [8, { f64: sid }]]], ['b', [[1, BigInt(gid)], [2, true], [5, 'spanish'], [8, sid]]]]) {
      try { const r = await call('FamilyGroups/GetSharedLibraryApps', f); out[n] = { n: (r[1] || []).length, dump: dump(r) }; } catch (e) { out[n] = 'ERR ' + e.message; }
    }
    return out;
  });
}
// Juegos, horas y logros de un amigo (si su perfil lo deja ver)
async function friendGames(steamid) {
  return withPage(async call => {
    const sid = BigInt(steamid);
    const r = await call('Player/GetOwnedGames', [[1, sid], [2, true], [3, true], [6, false], [7, 'spanish']]);
    const games = (r[2] || []).map(b => { const g = pb.decode(b); return { id: String(num(first(g, 1))), title: pb.str(first(g, 2)), minutes: num(first(g, 4)), last: num(first(g, 11)) }; }).filter(g => g.title);
    const played = games.filter(g => g.minutes > 0).sort((a, b) => b.last - a.last || b.minutes - a.minutes).slice(0, 100);
    const ach = new Map();
    for (let i = 0; i < played.length; i += 25) {
      try {
        const t = await call('Player/GetTopAchievementsForGames', [[1, sid], [2, achLang()], [3, 10000], [4, played.slice(i, i + 25).map(g => +g.id)]]);
        for (const b of t[1] || []) { const x = pb.decode(b), total = num(first(x, 2)); if (total) ach.set(String(num(first(x, 1))), { cur: (x[3] || []).length, total }); }
      } catch {}
    }
    return games.map(g => ({ ...g, img: `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${g.id}/library_600x900.jpg`, ach: ach.get(g.id) || null }));
  });
}
// (los nombres de los logros, en el idioma de Playnido: lib/consoles.js setLang)
const STEAM_LANG = { es: 'spanish', en: 'english', fr: 'french', de: 'german', it: 'italian', pt: 'brazilian', zh: 'schinese', ja: 'japanese', ko: 'koreana', tr: 'turkish', ru: 'russian' };
let achL = 'spanish';
const achLang = () => achL;
function setLang(l) { achL = STEAM_LANG[l] || 'spanish'; }
module.exports = { setLang, setSession, sync, achList, famProbe, famApps, friendGames };
