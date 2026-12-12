// Dónde puede guardar sus cosas un juego, preguntándoselo a lo que ya hay en este PC (lib/cfgfind.js mira después los archivos).
// (12-12-2026, el usuario: «sigue sin cambiar los settings de los juegos, investiga bien dónde están los settings de cualquier juego siempre»)
// De más a menos seguro, y cada sitio con su motivo (why) y lo seguro que es que sea de ESE juego (rel, de 0 a 100):
//  1. Su tienda. Steam apunta en appcache\appinfo.vdf, para cada juego de la cuenta, en qué carpeta guarda sus partidas (Steam Cloud: «ufs»),
//     su estudio, su editora y sus .exe; y userdata\<cuenta>\<id>\ es suya (Counter-Strike 2 guarda ahí sus ajustes). Epic, en su catálogo
//     (CloudSaveFolder). Xbox, en Packages\<su paquete>. Son archivos de este PC: sin internet y sin decir a nadie qué juegos hay.
//  2. Su motor, por los archivos de su carpeta: Unreal (el nombre de su proyecto), Unity (app.info), CryEngine, RE Engine, Frostbite…
//  3. Lo que dice su propio .exe (empresa y producto, en su ficha de versión).
// Con eso se sabe cómo se llama su carpeta aunque no se parezca al título: «Sandfall» (Expedition 33), «Pal» (Palworld), «SEGA\P5R»…
// No se usa el manifiesto de Ludusavi: su código es MIT, pero las rutas salen de PCGamingWiki, que es CC BY-NC-SA (no comercial), y Playnido
// lleva enlaces de afiliado.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');

const exists = async p => { try { await fsp.access(p); return true; } catch { return false; } };
const dirsOf = async d => { try { return (await fsp.readdir(d, { withFileTypes: true })).filter(e => e.isDirectory()).map(e => e.name); } catch { return []; } };
const regGet = (key, v) => new Promise(r => execFile('reg', ['query', key, '/v', v], { windowsHide: true, timeout: 8000 }, (e, out) => { const m = !e && String(out || '').match(/REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/m); r(m ? m[1] : null); }));

// ---------- Steam: appinfo.vdf ----------
// Formato binario: cabecera (versión), y por cada juego su id, su tamaño y sus datos; desde la versión 29, los nombres de las claves van aparte,
// en una tabla al final. Se salta de uno a otro por su tamaño: solo se lee el que hace falta
let steamP = null;
const steamDir = () => steamP || (steamP = (async () => { const d = await regGet('HKCU\\Software\\Valve\\Steam', 'SteamPath'); return d ? path.resolve(d) : null; })());
function kv(b, p, T, depth) {
  const o = {};
  for (;;) {
    if (p >= b.length || depth > 40) throw new Error('appinfo cortado');
    const t = b[p++];
    if (t === 8 || t === 11) return [o, p];
    let k;
    if (T) { k = T[b.readUInt32LE(p)]; p += 4; } else { const e = b.indexOf(0, p); k = b.toString('utf8', p, e); p = e + 1; }
    if (k === '__proto__') k = '_';
    if (t === 0) { const r = kv(b, p, T, (depth || 0) + 1); o[k] = r[0]; p = r[1]; }
    else if (t === 1) { const e = b.indexOf(0, p); if (e < 0) throw new Error('appinfo cortado'); o[k] = b.toString('utf8', p, e); p = e + 1; }
    else if (t === 2) { o[k] = b.readInt32LE(p); p += 4; }
    else if (t === 3 || t === 4 || t === 6) p += 4;
    else if (t === 7 || t === 10) { o[k] = String(b.readBigInt64LE(p)); p += 8; }
    else throw new Error('appinfo: tipo ' + t);
  }
}
function appinfo(b, id, each) {
  const magic = b.readUInt32LE(0), ver = magic & 0xff;
  if ((magic >>> 8) !== 0x075644 || ver < 0x27 || ver > 0x29) return null;   // (un formato nuevo: sin este dato, y ya)
  let p = 8, T = null;
  if (ver >= 0x29) {
    let q = Number(b.readBigInt64LE(8)); p = 16;
    const n = b.readUInt32LE(q); q += 4; if (n > 2e6) return null;
    T = []; for (let i = 0; i < n; i++) { const e = b.indexOf(0, q); if (e < 0) return null; T.push(b.toString('utf8', q, e)); q = e + 1; }
  }
  const want = Number(id), head = 8 + 4 + 4 + 8 + 20 + 4 + (ver >= 0x28 ? 20 : 0);
  while (p + 8 < b.length) {
    const a = b.readUInt32LE(p); if (!a) return null;
    const end = p + 8 + b.readUInt32LE(p + 4);
    if (each) { const at = p + head; each(a, () => { const r = kv(b.subarray(0, end), at, T, 0)[0]; return r.appinfo || r; }); if (end <= p) return null; p = end; continue; }
    if (a === want) { const r = kv(b.subarray(0, end), p + head, T, 0)[0]; return r.appinfo || r; }
    if (end <= p) return null;
    p = end;
  }
  return null;
}
const winSave = s => s && s.root && (!s.platforms || Object.values(s.platforms).some(x => /windows|all/i.test(x)));
// Los demás juegos de la cuenta y la carpeta de cada uno: para no tomar por suya la de otro de la misma serie («Saved Games\kingdomcome» es del
// primero, no de Kingdom Come II; «EldenRing» no es de NIGHTREIGN) → [{ id, name, dirs: [{ root, parts }] }]
let othC = null;
async function games(o) {
  const sd = (o && o.steam) || await steamDir(); if (!sd) return [];
  const f = path.join(sd, 'appcache', 'appinfo.vdf');
  let mt; try { mt = (await fsp.stat(f)).mtimeMs; } catch { return []; }
  if (othC && othC.f === f && othC.mt === mt) return othC.l;
  const l = [];
  try {
    const b = await fsp.readFile(f), todo = []; appinfo(b, 0, (id, get) => todo.push([id, get, b]));
    let n = 0;
    for (const [id, get] of todo) {
      if (++n % 60 === 0) await new Promise(r => setImmediate(r));   // (Playnido sigue respondiendo mientras)
      let a; try { a = get(); } catch { continue; }
      const c = a && a.common; if (!c || !c.name || !/^(game|demo)$/i.test(c.type || '')) continue;
      l.push({ id: String(id), name: c.name, dirs: Object.values((a.ufs || {}).savefiles || {}).filter(winSave).map(s => ({ root: ROOTS[s.root.toLowerCase()], parts: basePath(String(s.path || '')) })).filter(x => x.root && x.root !== 'game' && x.parts) });
    }
  } catch {}
  othC = { f, mt, l };
  return l;
}
const appC = new Map();
// → { name, dev, pub, dir, launch: [.exe], saves: [{ root, path }] } o null
async function steamInfo(id, o) {
  const sd = (o && o.steam) || await steamDir(); if (!sd || !/^\d+$/.test(String(id))) return null;
  const f = path.join(sd, 'appcache', 'appinfo.vdf');
  let mt; try { mt = (await fsp.stat(f)).mtimeMs; } catch { return null; }
  const ck = sd + '|' + id, c = appC.get(ck); if (c && c.mt === mt) return c.v;
  let v = null;
  try {
    const a = appinfo(await fsp.readFile(f), id);
    if (a) {
      const cfg = a.config || {}, ext = a.extended || {}, as = Object.values((a.common || {}).associations || {});
      const by = t => as.filter(x => x && x.type === t).map(x => x.name);
      v = { name: (a.common || {}).name || '', dev: [...by('developer'), ext.developer].filter(Boolean), pub: [...by('publisher'), ext.publisher].filter(Boolean), dir: cfg.installdir || '',
        launch: Object.values(cfg.launch || {}).filter(x => x && x.executable && !(x.config && x.config.oslist && !/windows/i.test(x.config.oslist)) && /\.exe$/i.test(x.executable)).map(x => String(x.executable)),
        saves: Object.values((a.ufs || {}).savefiles || {}).filter(winSave).map(s => ({ root: String(s.root), path: String(s.path || '') })) };
    }
  } catch {}
  appC.set(ck, { mt, v });
  return v;
}

// ---------- las carpetas de Windows ----------
// (Documentos puede estar en OneDrive o movida -docs, de lib/gamecfg.js-; hay juegos que usan igual la de siempre: las dos)
function bases(docs, saved) {
  const home = os.homedir(), la = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  return { home, local: la, low: path.join(path.dirname(la), 'LocalLow'), roaming: process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), docs, saved, pdata: process.env.ProgramData || 'C:\\ProgramData' };
}
const ROOTS = { winmydocuments: 'docs', winappdatalocal: 'local', winappdatalocallow: 'low', winappdataroaming: 'roaming', winsavedgames: 'saved', winprogramdata: 'pdata', gameinstall: 'game', app: 'game' };
// Lo que cuelga de la carpeta del juego y no es su nombre: las partidas, la cuenta…
const TAIL = /^(saves?|saved|saved[ _-]?games?|(user|player|my)?[ _-]?(save|game)[ _-]?(games?|saves?|data|files?|slots?)|savedata|sav|profiles?|steam|epic|gog|storage|user ?data|users?|cloud\w*|remote|slots?|local|data|files?|default|\.|binaries|\d+|\{.*\})$/i;
const GENERIC = /^(my ?games|documents|games|game|godot|app_userdata|unity|unrealengine|electronic arts|ea games|steam|epic)$/i;
// «Sandfall/Saved/SaveGames/{64BitSteamID}» → Sandfall; «Dontnod/{64BitSteamID}/LIS2/Saved/SaveGames» → Dontnod\*\LIS2 (el * es una carpeta que
// se llama como un número de cuenta)
function basePath(p) {
  const l = String(p || '').split(/[\\/]+/).map(x => x.trim()).filter(x => x && x !== '.');
  if (l.includes('..')) return null;
  while (l.length && TAIL.test(l[l.length - 1])) l.pop();
  if (!l.length || GENERIC.test(l[l.length - 1])) return null;
  return l.map(x => /\{.*\}/.test(x) ? '*' : x);
}
async function expand(root, parts) {
  let l = [root];
  for (const x of parts) {
    const n = [];
    for (const d of l) { if (x !== '*') n.push(path.join(d, x)); else for (const s of await dirsOf(d)) if (/^[0-9a-f]{6,}$/i.test(s) || /^\d+$/.test(s)) n.push(path.join(d, s)); }
    l = n.slice(0, 8);
  }
  return l;
}

// ---------- Epic y Xbox ----------
const EPIC = { '{appdata}': 'local', '{userdir}': 'docs', '{usersavedgames}': 'saved', '{userprofile}': 'home', '{installdir}': 'game' };
let epicC = null;
async function epicSave(id) {
  const f = path.join(process.env.ProgramData || 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Catalog', 'catcache.bin');
  try {
    const st = await fsp.stat(f); if (st.size > 64e6) return null;
    if (!epicC || epicC.mt !== st.mtimeMs) epicC = { mt: st.mtimeMs, l: JSON.parse(Buffer.from(await fsp.readFile(f, 'latin1'), 'base64').toString('utf8')) };
    const e = epicC.l.find(x => (x.releaseInfo || []).some(r => r.appId === id)); if (!e) return null;
    const c = (e.customAttributes || {}).CloudSaveFolder;
    return { path: c && c.value ? String(c.value) : '', dev: e.developer ? [e.developer] : [] };
  } catch { return null; }
}

// ---------- lo que dice su .exe: empresa y producto ----------
const verC = new Map();
async function exeInfo(file) {
  let st; try { st = await fsp.stat(file); } catch { return null; }
  const ck = file.toLowerCase(), c = verC.get(ck); if (c && c.mt === st.mtimeMs) return c.v;
  let v = null, h = null;
  try {
    h = await fsp.open(file, 'r');
    const b = Buffer.alloc(4096); await h.read(b, 0, 4096, 0);
    const pe = b.readUInt32LE(0x3c);
    if (pe < 3900 && b.toString('latin1', pe, pe + 2) === 'PE') {
      const n = b.readUInt16LE(pe + 6), at = pe + 24 + b.readUInt16LE(pe + 20);
      for (let i = 0; i < n && at + i * 40 + 40 <= 4096; i++) {
        const s = at + i * 40; if (!/^\.rsrc/.test(b.toString('latin1', s, s + 8))) continue;
        const size = Math.min(b.readUInt32LE(s + 16), 24e6), r = Buffer.alloc(size); await h.read(r, 0, size, b.readUInt32LE(s + 20));
        const p = r.indexOf(Buffer.from('VS_VERSION_INFO', 'utf16le')); if (p < 0) break;
        const t = r.subarray(p, p + 8192), get = k => {
          const q = t.indexOf(Buffer.from(k + '\0', 'utf16le')); if (q < 0) return '';
          let a = q + (k.length + 1) * 2; while (a + 1 < t.length && t.readUInt16LE(a) === 0 && a < q + (k.length + 1) * 2 + 4) a += 2;
          let e = a; while (e + 1 < t.length && t.readUInt16LE(e) !== 0) e += 2;
          return t.toString('utf16le', a, e).trim().slice(0, 120);
        };
        v = { company: get('CompanyName'), product: get('ProductName'), internal: get('InternalName'), desc: get('FileDescription') };
        break;
      }
    }
  } catch {} finally { if (h) await h.close().catch(() => {}); }
  verC.set(ck, { mt: st.mtimeMs, v });
  return v;
}

// ---------- su motor, por los archivos de su carpeta ----------
const HELPER = /crash|report|redist|setup|install|update|patcher|helper|cef|webhelper|anticheat|easyanti|battleye|beservice|launcher|prereq|dxsetup|vc_?redist|benchmark|editor|server|uninst|unins\d/i;
// → { id, projects: [Unreal], unity: [{ company, product }], exes: [.exe que encuentra] }
async function engine(dir, exes) {
  const r = { id: null, projects: [], unity: [], exes: [] }; if (!dir) return r;
  const read = async d => { try { return await fsp.readdir(d, { withFileTypes: true }); } catch { return []; } };
  // (algunos llevan todo dentro de una sola carpeta -«Game», «Content»-: se mira también ahí)
  const tops = [dir]; const l0 = await read(dir);
  for (const e of l0) if (e.isDirectory() && tops.length < 14 && !/^(_?commonredist|redist|directx|dotnet|extras|soundtrack|movies|\..*)$/i.test(e.name)) tops.push(path.join(dir, e.name));
  const addExe = p => { if (!HELPER.test(path.basename(p)) && r.exes.length < 12 && !r.exes.some(x => x.toLowerCase() === p.toLowerCase())) r.exes.push(p); };
  for (const top of tops) {
    const l = top === dir ? l0 : await read(top), has = n => l.some(e => e.name.toLowerCase() === n), any = rx => l.some(e => rx.test(e.name)), set = id => { if (!r.id) r.id = id; };
    for (const e of l) if (e.isFile() && /\.exe$/i.test(e.name)) addExe(path.join(top, e.name));
    // Unreal: <proyecto>\Binaries\Win64 y <proyecto>\Content (la carpeta «Engine» al lado)
    for (const e of l) {
      if (!e.isDirectory() || /^(engine|binaries|content)$/i.test(e.name)) continue;
      const bin = path.join(top, e.name, 'Binaries'), bd = (await dirsOf(bin)).filter(x => /^win/i.test(x));
      if (!bd.length) continue;
      if (has('engine') || await exists(path.join(top, e.name, 'Content', 'Paks')) || await exists(path.join(top, e.name, 'Content'))) {
        set('unreal'); if (!r.projects.includes(e.name)) r.projects.push(e.name);
        for (const x of bd) for (const f of await read(path.join(bin, x))) if (f.isFile() && /\.exe$/i.test(f.name)) addExe(path.join(bin, x, f.name));
      }
    }
    // (Unreal 3: <X>Game\Config y CookedPC)
    if (has('engine') && has('binaries')) for (const e of l) if (e.isDirectory() && /game$/i.test(e.name) && await exists(path.join(top, e.name, 'Config'))) { set('unreal3'); if (!r.projects.includes(e.name)) r.projects.push(e.name); }
    for (const e of l) if (e.isDirectory() && /_data$/i.test(e.name)) {
      try { const [co, pr] = (await fsp.readFile(path.join(top, e.name, 'app.info'), 'utf8')).split(/\r?\n/).map(x => x.trim()); if (co && pr) { set('unity'); r.unity.push({ company: co, product: pr }); } } catch {}
    }
    if (has('unityplayer.dll')) set('unity');
    if (any(/^re_chunk_000\.pak$/i)) set('reengine');
    if (any(/^(system\.cfg|engine\.pak)$/i) && any(/^(bin|engine|data)$/i)) set('cryengine');
    if (any(/^(data0\.bdt|regulation\.bin|data1\.bhd)$/i)) set('fromsoftware');
    if (any(/^layout\.toc$/i) || (any(/^(data|patch)$/i) && await exists(path.join(top, 'Data', 'layout.toc')))) set('frostbite');
    if (any(/^(common\.rpf|x64a\.rpf|update\.rpf)$/i)) set('rage');
    if (any(/^(packagemapspec\.json|meta\.resources|gameresources\.resources)$/i)) set('idtech');
    if (any(/^gameinfo\.(txt|gi)$/i)) set('source');
    if (any(/^packed_dx12$|^localcachedx12$/i)) set('decima');
    if (any(/\.forge$/i)) set('anvil');
    if (has('archive') && has('r6')) set('redengine');
    if (any(/^content0$/i)) set('redengine');
    if (top === dir && any(/\.pck$/i)) set('godot');
    if (/^data$/i.test(path.basename(top)) && any(/\.(esm|ba2|bsa)$/i)) set('creation');
  }
  for (const p of exes || []) if (p) addExe(String(p));
  return r;
}

// ---------- todo junto ----------
const NOPROD = /^(unreal ?engine|unity.*|bootstrappackagedgame|microsoft.*|game|launcher|application|steam|windows.*|crash.*|electron|chromium|.*redistributable.*)$/i;
// Quién es este juego: { names: [cómo puede llamarse su carpeta], companies: [su estudio y su editora], places: [{ dir, why, rel }], engine, exes }
async function about(g, o) {
  o = o || {};
  const b = o.bases || bases(o.docs, o.saved), id = String((g && g.id) || ''), dir = o.dir || null;
  const names = new Set(), companies = new Set(), places = [];
  const place = (d, why, rel, extra) => { if (!d) return; const i = places.findIndex(x => x.dir.toLowerCase() === d.toLowerCase()); if (i < 0) places.push(Object.assign({ dir: d, why, rel }, extra)); else if (places[i].rel < rel) Object.assign(places[i], { why, rel }, extra); };
  const en = await engine(dir, o.exes).catch(() => ({ id: null, projects: [], unity: [], exes: o.exes || [] }));
  const save = async (root, p, why) => {
    const base = basePath(p); if (!base || !b[root]) return;
    if (base.filter(x => x !== '*').length) for (const d of await expand(b[root], base)) if (await exists(d)) place(d, why, 95);
    const last = base.filter(x => x !== '*').pop(); if (last) names.add(last);
  };
  if (g && g.store === 'steam') {
    const i = await steamInfo(id, o);
    if (i) {
      if (i.name) names.add(i.name);
      if (i.dir) names.add(i.dir);
      for (const c of [...i.dev, ...i.pub]) companies.add(c);
      for (const s of i.saves) { const r = ROOTS[s.root.toLowerCase()]; if (r && r !== 'game') await save(r, s.path, 'Steam dice que guarda ahí sus partidas'); }
    }
    const sd = o.steam || await steamDir();
    if (sd) for (const u of await dirsOf(path.join(sd, 'userdata'))) if (/^\d+$/.test(u) && u !== '0') {
      // (local: solo de este PC; remote: la copia que Steam sube a la nube, detrás de la que el juego tenga en otro sitio)
      const d = path.join(sd, 'userdata', u, id);
      for (const [x, rel] of [['local', 100], ['remote', 76]]) if (await exists(path.join(d, x))) place(path.join(d, x), 'su carpeta en los datos de Steam', rel, { named: true });
    }
  } else if (g && g.store === 'epic') {
    const e = await epicSave(id);
    if (e) { for (const c of e.dev) companies.add(c); const m = e.path.match(/^(\{\w+\})[\\/]*(.*)$/); const r = m && EPIC[m[1].toLowerCase()]; if (r && r !== 'game') await save(r, m[2], 'Epic dice que guarda ahí sus partidas'); }
  } else if (g && g.store === 'xbox' && /^[\w.-]+_[a-z0-9]{13}$/i.test(id)) {
    const d = path.join(b.local, 'Packages', id); if (await exists(d)) for (const s of ['LocalState', 'LocalCache', 'RoamingState', 'SystemAppData']) if (await exists(path.join(d, s))) place(path.join(d, s), 'la carpeta de su paquete de Xbox', 100);
  }
  for (const p of en.projects) {
    names.add(p);
    // (Unreal: donde escribe su GameUserSettings.ini; algunos, en Documentos o en la propia carpeta del juego)
    for (const d of [path.join(b.local, p, 'Saved', 'Config'), b.docs && path.join(b.docs, 'My Games', p, 'Saved', 'Config'), b.docs && path.join(b.docs, p, 'Saved', 'Config'), b.saved && path.join(b.saved, p, 'Saved', 'Config')]) if (d && await exists(d)) place(d, 'su proyecto de Unreal Engine («' + p + '»)', 98, { ue: p });
    if (en.id === 'unreal3' && b.docs) for (const n of await dirsOf(path.join(b.docs, 'My Games'))) { const d = path.join(b.docs, 'My Games', n, p, 'Config'); if (await exists(d)) place(d, 'su proyecto de Unreal Engine 3 («' + p + '»)', 90); }
  }
  for (const u of en.unity) { names.add(u.product); companies.add(u.company); const d = path.join(b.low, u.company, u.product); if (await exists(d)) place(d, 'su carpeta de Unity (' + u.company + ' · ' + u.product + ')', 98); }
  // (VirtualStore: donde Windows guarda lo que un juego antiguo intenta escribir en Archivos de programa)
  if (dir) { const d = path.join(b.local, 'VirtualStore', path.resolve(dir).slice(3)); if (await exists(d)) place(d, 'lo que escribe en su carpeta, desviado por Windows', 100); }
  for (const x of en.exes.slice(0, 6)) {
    const v = await exeInfo(x); if (!v) continue;
    if (v.company && !/^(epic games.*|unity.*|microsoft.*|valve.*)$/i.test(v.company)) companies.add(v.company);
    for (const n of [v.product, v.internal]) if (n && n.length >= 4 && !NOPROD.test(n)) names.add(n.replace(/\.exe$/i, ''));
  }
  return { names: [...names], companies: [...companies], places, engine: en.id, exes: en.exes, unity: en.unity, projects: en.projects, bases: b };
}

module.exports = { about, games, steamInfo, steamDir, engine, exeInfo, bases, HELPER, _t: { appinfo, basePath, expand } };
