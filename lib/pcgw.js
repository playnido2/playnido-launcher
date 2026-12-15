// Dónde guarda cada juego sus ajustes, según PCGamingWiki (13-12-2026)
// (el usuario: «la configuración automática de gráficos tiene que funcionar en CUALQUIER videojuego… usa PCGamingWiki para crear una base local de
// rutas y formatos de archivos de ajustes para miles de juegos. Que funcione sin conexión y se actualice cuando haya red»)
// PCGamingWiki apunta en la ficha de cada juego dónde están sus ajustes («Game data/config»: la carpeta, el archivo o la clave del registro, con
// marcadores como {{p|localappdata}} o {{p|game}}) y su motor. Su API de Cargo no deja hacer consultas a quien no tiene cuenta (contesta
// «permissiondenied»), así que se lee la ficha de ese juego por su nombre con la API normal de MediaWiki (action=parse, prop=wikitext, con sus
// redirecciones): una petición por juego, de una en una y despacio (PG_GAP), solo de los juegos que tienes. Con su número de Steam, la ficha
// tiene que ser la de ese número («steam appid»). (Su atajo por número de Steam, api/appid.php, está detrás de la comprobación anti-bots de
// Cloudflare: no se usa.)
// Se guarda en este PC (pcgw.json): sin conexión vale lo guardado; con conexión se vuelve a mirar a los PG_KEEP días (lo que no está, a los
// PG_NONE). Lo que se guarda son las rutas tal cual las pone (datos, no texto suyo); se cita a PCGamingWiki en las licencias (renderer/licenses.html).
// Lo que se encuentra aquí es una pista más para lib/cfgfind.js (locate): manda lo que hay de verdad en el disco.
const fs = require('fs');
const path = require('path');
const os = require('os');

const API = process.env.PLAYNIDO_PCGW_API || 'https://www.pcgamingwiki.com/w/api.php';
const UA = { 'User-Agent': 'Playnido/1.0 (Windows game launcher; +https://playnido2.github.io/playnido/)', Accept: 'application/json' };
const PG_KEEP = 30 * 86400e3, PG_NONE = 7 * 86400e3, PG_GAP = 1200, PG_V = 1;

let file = null, disk = null, saveT = null;
const fileOf = () => { if (file) return file; try { file = path.join(require('electron').app.getPath('userData'), 'pcgw.json'); } catch { file = null; } return file; };
function load() {
  if (disk) return disk;
  disk = { v: PG_V, g: {} };
  try { const j = JSON.parse(fs.readFileSync(fileOf(), 'utf8')); if (j && j.v === PG_V && j.g && typeof j.g === 'object') disk = j; } catch {}
  return disk;
}
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(() => { const f = fileOf(); if (!f) return; try { fs.writeFileSync(f + '.nuevo', JSON.stringify(disk)); fs.renameSync(f + '.nuevo', f); } catch {} }, 1500);
}
const norm = t => String(t || '').replace(/[™®©]/g, '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const keyOf = g => g && /^\d{1,10}$/.test(String(g.app || '')) ? 's:' + g.app : g && norm(g.title) ? 't:' + norm(g.title) : null;

// ---------- leer la ficha ----------
// (los argumentos de una plantilla, separados por las | que no están dentro de otra {{…}})
function args(s) {
  const out = []; let depth = 0, cur = '';
  for (let i = 0; i < s.length; i++) {
    if (s.startsWith('{{', i)) { depth++; cur += '{{'; i++; continue; }
    if (s.startsWith('}}', i)) { depth--; cur += '}}'; i++; continue; }
    if (s[i] === '|' && depth === 0) { out.push(cur); cur = ''; continue; }
    cur += s[i];
  }
  out.push(cur);
  return out.map(x => x.trim());
}
// (las plantillas {{Game data/config|…}} enteras, con las que llevan dentro)
function templates(txt, name) {
  const out = [], low = txt.toLowerCase(), pre = '{{' + name.toLowerCase();
  for (let i = low.indexOf(pre); i >= 0; i = low.indexOf(pre, i + 1)) {
    let depth = 0, j = i;
    for (; j < txt.length; j++) {
      if (txt.startsWith('{{', j)) { depth++; j++; } else if (txt.startsWith('}}', j)) { depth--; j++; if (depth === 0) break; }
    }
    if (depth === 0) out.push(txt.slice(i + 2, j - 1));
  }
  return out;
}
// → { cfg: [rutas de Windows tal cual], engine: 'REDengine 4' | '' }
function parseWiki(txt) {
  txt = String(txt || '');
  const cfg = [];
  for (const t of templates(txt, 'Game data/config|')) {
    const a = args(t);
    if (!/^(windows|steam|microsoft store|epic games store|gog\.com|uplay|origin|ea app)$/i.test(a[1] || '')) continue;
    for (const p of a.slice(2)) { const x = p.replace(/<ref[\s\S]*?(<\/ref>|\/>)/gi, '').replace(/<!--[\s\S]*?-->/g, '').trim(); if (x && x.length < 300 && !cfg.includes(x)) cfg.push(x); }
  }
  const e = /\{\{Infobox game\/row\/engine\|([^|}]+)(?:\|[^}]*?name=([^|}]+))?/i.exec(txt);
  return { cfg: cfg.slice(0, 12), engine: e ? (e[2] || e[1]).trim().slice(0, 40) : '' };
}

// ---------- de sus marcadores a rutas de este PC ----------
// ctx: { game: la carpeta del juego, steam: la de Steam, docs, saved, local, low, roaming, home, pdata }
// → [{ kind: 'path', p, file: parece un archivo } | { kind: 'reg', key }] (una ruta con {{p|uid}} u otra cosa variable lleva «*» en ese trozo)
function expand(raw, ctx) {
  ctx = ctx || {};
  const home = ctx.home || os.homedir(), local = ctx.local || process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const M = {
    game: ctx.game, steam: ctx.steam, uid: '*', username: path.basename(home), userprofile: home, 'userprofile\\documents': ctx.docs || path.join(home, 'Documents'),
    'userprofile\\appdata\\locallow': ctx.low || path.join(path.dirname(local), 'LocalLow'), localappdata: local, appdata: ctx.roaming || process.env.APPDATA || path.join(home, 'AppData', 'Roaming'),
    programdata: ctx.pdata || process.env.PROGRAMDATA || 'C:\\ProgramData', public: process.env.PUBLIC || 'C:\\Users\\Public', windir: process.env.WINDIR || 'C:\\Windows',
    'userprofile\\saved games': ctx.saved || path.join(home, 'Saved Games'), hkcu: 'HKCU', hklm: 'HKLM', wow64: 'WOW6432Node', ubisoftconnect: ctx.ubisoft, uplay: ctx.ubisoft
  };
  let bad = false;
  let s = String(raw || '').replace(/\{\{p\|([^}|]+)\}\}/gi, (m, k) => { const v = M[k.trim().toLowerCase()]; if (v == null) bad = true; return v == null ? '' : v; });
  s = s.replace(/\{\{[^}]*\}\}/g, '*').replace(/<[^>]+>/g, '').replace(/\//g, '\\').replace(/\\+$/, '').trim();
  if (bad || !s || /\.\.|[<>"|?]/.test(s)) return null;
  if (/^HK(CU|LM)\\/i.test(s)) return /^HKCU\\/i.test(s) ? { kind: 'reg', key: s.replace(/\\\*$/, '') } : null;
  if (!/^[a-z]:\\/i.test(s)) return null;
  return { kind: 'path', p: s, file: /\.[a-z0-9]{1,8}$/i.test(path.basename(s)) && !/\*/.test(path.basename(s)) };
}
// (una ruta con «*»: las carpetas que hay en ese trozo -la de tu cuenta de Steam, tu número de usuario-; como mucho 8)
async function glob(p) {
  const parts = p.split('\\');
  let cur = [parts[0] + '\\'];
  for (const part of parts.slice(1)) {
    const next = [];
    for (const c of cur) {
      if (part.includes('*')) {
        const rx = new RegExp('^' + part.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$', 'i');
        try { for (const e of await fs.promises.readdir(c, { withFileTypes: true })) if (rx.test(e.name)) next.push(path.join(c, e.name)); } catch {}
      } else next.push(path.join(c, part));
      if (next.length > 8) break;
    }
    cur = next.slice(0, 8);
    if (!cur.length) break;
  }
  return cur;
}

// ---------- preguntar ----------
let chain = Promise.resolve(), lastAt = 0, pausedTo = 0;
const T = () => AbortSignal.timeout(12000);
async function ask(g) {
  if (Date.now() < pausedTo) return undefined;
  const page = String(g.title || '').replace(/[™®©]/g, '').replace(/\s+/g, ' ').trim().replace(/ /g, '_');
  if (!page) return null;
  const w = lastAt + PG_GAP - Date.now(); if (w > 0) await new Promise(r => setTimeout(r, w));
  lastAt = Date.now();
  const r = await fetch(`${API}?action=parse&page=${encodeURIComponent(page)}&prop=wikitext&format=json&redirects=1`, { headers: UA, signal: T() });
  if (r.status === 429 || r.status >= 500) { pausedTo = Date.now() + 15 * 60e3; return undefined; }
  if (!r.ok) return null;
  const j = await r.json().catch(() => null);
  const t = j && j.parse && j.parse.wikitext && j.parse.wikitext['*'];
  if (!t) return null;
  // (con su número de Steam: solo si la ficha es la de ese número -«|steam appid = …»-; otro juego con el mismo nombre no vale)
  const ids = [...t.matchAll(/\|\s*steam appid(?:\s+side)?\s*=\s*([\d,\s]+)/gi)].flatMap(m => m[1].split(/[,\s]+/)).filter(Boolean);
  if (g.app && ids.length && !ids.includes(String(g.app))) return null;
  const x = parseWiki(t);
  const app = primaryApp(t);
  return {page:(j.parse.title || page).slice(0,120),app,...x};
}
// Lo de ese juego -g: { app: número de Steam, title }-: lo guardado al momento (null si no se sabe aún); wait: con conexión, preguntando si hace falta
// Relacionar versiones de otras tiendas solo con el ID principal inequívoco.
// No confundir la aplicación del juego con un DLC, una demo o una edición secundaria.
function primaryApp(text) {
  const values = [...String(text).matchAll(/\|\s*steam appid\s*=\s*([^\r\n|}]+)/gi)]
    .map(m => m[1].trim()).filter(Boolean);
  return values.length === 1 && /^\d{1,10}$/.test(values[0]) ? values[0] : null;
}
function cachedApp(title) {
  const item = load().g[keyOf({title})];
  return item && !item.none && norm(item.page) === norm(title) && /^\d{1,10}$/.test(item.app) ? item.app : null;
}
function get(g, wait) {
  const k = keyOf(g); if (!k) return wait ? Promise.resolve(null) : null;
  const d = load(), c = d.g[k], fresh = c && Date.now() - c.at < (c.none ? PG_NONE : PG_KEEP);
  if (!wait) { if (!fresh) want(g); return c && !c.none ? c : null; }
  if (fresh) return Promise.resolve(c.none ? null : c);
  return want(g).then(() => { const x = load().g[k]; return x && !x.none ? x : null; });
}
const pend = new Map();
function want(g) {
  const k = keyOf(g); if (!k || !fileOf()) return Promise.resolve();   // (sin Electron -pruebas-: nunca a la red)
  if (pend.has(k)) return pend.get(k);
  const p = chain.then(async () => {
    try {
      const x = await ask({ app: /^\d{1,10}$/.test(String(g.app || '')) ? String(g.app) : '', title: g.title });
      if (x === undefined) return;
      load().g[k] = x && (x.cfg.length || x.engine || x.app) ? { at: Date.now(), ...x } : { at: Date.now(), none: true };
      save();
    } catch {}   // (sin conexión: lo guardado)
  });
  chain = p.catch(() => {});
  pend.set(k, p); p.finally(() => pend.delete(k));
  return p;
}
// Los de la biblioteca, poco a poco y en segundo plano (al arrancar): solo los que no se saben o son viejos
function warm(list) {
  const d = load();
  for (const g of (list || []).slice(0, 2000)) { const k = keyOf(g), c = k && d.g[k]; if (k && !(c && Date.now() - c.at < (c.none ? PG_NONE : PG_KEEP))) want(g); }
}
// Los sitios de ese juego en este PC (lo guardado; no espera a la red): [{ kind: 'path', p, file } | { kind: 'reg', key }] y su motor
async function places(g, ctx) {
  const c = get(g, false);
  if (!c) return { list: [], engine: '' };
  const list = [];
  for (const raw of c.cfg || []) {
    const x = expand(raw, ctx); if (!x) continue;
    if (x.kind === 'reg') { list.push(x); continue; }
    for (const p of x.p.includes('*') ? await glob(x.p) : [x.p]) list.push({ kind: 'path', p, file: x.file });
  }
  return { list: list.slice(0, 16), engine: c.engine || '', page: c.page };
}

module.exports = { get, warm, places, cachedApp, _t: { primaryApp, parseWiki, expand, args, templates, glob, setDisk: x => { disk = x; }, setFile: f => { file = f; } } };
