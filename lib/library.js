// Detecta los juegos instalados de Steam, Epic, GOG, Xbox (PC), Riot, Rockstar, EA app, Ubisoft Connect y Battle.net leyendo los archivos y el registro de cada tienda.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { pathToFileURL } = require('url');
const { parse, gi } = require('./vdf');
const regq = require('./regq');

// (con un tope: un PowerShell que no contesta nunca dejaba la biblioteca sin acabar de mirarse)
const run = (cmd, args) => new Promise(r =>
  execFile(cmd, args, { windowsHide: true, maxBuffer: 64 << 20, timeout: 60000 }, (e, out) => r(e ? '' : String(out))));
const exists = p => { try { fs.accessSync(p); return true; } catch { return false; } };
const readVdf = p => { try { return parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
const fileUrl = p => pathToFileURL(p).href;
// (en UTF-8: con la página de códigos de Windows, «EA SPORTS FC™ 26» llegaba como «EA SPORTS FCT 26», «Pokémon» como «Pok?mon» y un juego en una
// carpeta con acentos no salía)
const ps = script => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
  '-EncodedCommand', Buffer.from('[Console]::OutputEncoding=[Text.Encoding]::UTF8;' + script, 'utf16le').toString('base64')]);
// (lo que contesta un script que acaba en ConvertTo-Json: sin nada, «[]». Vacío = no se ha podido mirar, que no es lo mismo que no tener juegos)
async function psList(script) {
  const t = (await ps(script)).trim(); if (!t) throw new Error('PowerShell no contesta');
  const l = JSON.parse(t); return (Array.isArray(l) ? l : [l]).filter(Boolean);
}

// ---------- Steam ----------
async function steamRoot() {
  const out = await regq.lee(['HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath']);
  const m = out.match(/SteamPath\s+REG_SZ\s+(.+)/);
  const cands = [m && m[1].trim().replace(/\//g, '\\'), 'C:\\Program Files (x86)\\Steam', 'C:\\Program Files\\Steam'];
  return cands.find(p => p && exists(p)) || null;
}

// Horas que Steam guarda en local para la cuenta usada más recientemente.
function steamPlaytime(root) {
  const ud = path.join(root, 'userdata');
  let best = null, bestT = 0;
  try {
    for (const u of fs.readdirSync(ud)) {
      const f = path.join(ud, u, 'config', 'localconfig.vdf');
      try { const t = fs.statSync(f).mtimeMs; if (t > bestT) { bestT = t; best = f; } } catch {}
    }
  } catch {}
  const res = {};
  if (!best) return res;
  const v = readVdf(best);
  const apps = gi(gi(gi(gi(gi(v, 'UserLocalConfigStore'), 'Software'), 'Valve'), 'Steam'), 'apps');
  if (apps) for (const [id, a] of Object.entries(apps)) {
    res[id] = { min: +gi(a, 'Playtime') || 0, last: +gi(a, 'LastPlayed') || 0 };
  }
  return res;
}

function steamImg(root, id, kind) {
  const lc = path.join(root, 'appcache', 'librarycache');
  const old = path.join(lc, `${id}_${kind}.jpg`);
  if (exists(old)) return fileUrl(old);
  const dir = path.join(lc, String(id));
  try {
    const direct = path.join(dir, `${kind}.jpg`);
    if (exists(direct)) return fileUrl(direct);
    for (const sub of fs.readdirSync(dir)) {
      const p = path.join(dir, sub, `${kind}.jpg`);
      if (exists(p)) return fileUrl(p);
    }
  } catch {}
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/${kind}.jpg`;
}

const STEAM_SKIP = /redistributable|steamworks|proton|steam linux runtime|steamvr|dedicated server|soundtrack|wallpaper engine/i;

async function steam() {
  const root = await steamRoot();
  if (!root) return [];
  const libs = new Set([root]);
  const lf = gi(readVdf(path.join(root, 'steamapps', 'libraryfolders.vdf')), 'libraryfolders');
  if (lf) for (const v of Object.values(lf)) {
    if (typeof v === 'string' && /[\\/]/.test(v)) libs.add(v);
    else if (v && gi(v, 'path')) libs.add(gi(v, 'path'));
  }
  const play = steamPlaytime(root);
  const games = [];
  const seen = new Set();
  for (const lib of libs) {
    const sa = path.join(lib, 'steamapps');
    let files = [];
    try { files = fs.readdirSync(sa).filter(f => /^appmanifest_\d+\.acf$/.test(f)); } catch { continue; }
    for (const f of files) {
      const a = gi(readVdf(path.join(sa, f)), 'AppState');
      const id = a && gi(a, 'appid');
      const name = a && gi(a, 'name');
      if (!id || !name || !gi(a, 'installdir') || seen.has(id) || STEAM_SKIP.test(name) || id === '228980') continue;
      seen.add(id);
      const p = play[id] || {};
      games.push({
        key: 'steam:' + id, store: 'steam', id, title: name,
        dir: path.join(sa, 'common', gi(a, 'installdir')),
        minutes: p.min || 0, last: p.last || 0,
        tile: steamImg(root, id, 'library_600x900'),
        hero: steamImg(root, id, 'library_hero'),
        launch: { uri: `steam://rungameid/${id}` },
      });
    }
  }
  return games;
}

// ---------- Epic ----------
function epic() {
  const dir = path.join(process.env.ProgramData || 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
  let files = [];
  try { files = fs.readdirSync(dir).filter(f => f.endsWith('.item')); } catch { return []; }
  const out = [];
  for (const f of files) {
    try {
      const m = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      if (m.bIsIncompleteInstall) continue;
      if (m.MainGameAppName && m.MainGameAppName !== m.AppName) continue; // DLC
      if (Array.isArray(m.AppCategories) && !m.AppCategories.includes('games')) continue;
      if (!m.InstallLocation || !exists(m.InstallLocation)) continue;
      const id = [m.CatalogNamespace, m.CatalogItemId, m.AppName].map(encodeURIComponent).join('%3A');
      out.push({
        key: 'epic:' + m.AppName, store: 'epic', id: m.AppName, title: m.DisplayName,
        ns: m.CatalogNamespace, cat: m.CatalogItemId,   // (12-12-2026: para sus imágenes del catálogo de Epic, lib/gameart.js)
        dir: m.InstallLocation,
        launch: { uri: `com.epicgames.launcher://apps/${id}?action=launch&silent=true` },
      });
    } catch {}
  }
  return out;
}

// ---------- GOG ----------
async function gog(userData, noImg) {
  const out = await regq.lee(['HKLM\\SOFTWARE\\WOW6432Node\\GOG.com\\Games', '/s']);
  const rows = [];
  let cur = null;
  for (const line of out.split(/\r?\n/)) {
    if (/^HKEY_/.test(line)) { cur = {}; rows.push(cur); continue; }
    const m = line.match(/^\s+(\S+)\s+REG_\w+\s+(.*)$/);
    if (m && cur) cur[m[1]] = m[2].trim();
  }
  const games = rows.filter(g => g.gameID && g.exe && !g.dependsOn && exists(g.exe)).map(g => ({
    key: 'gog:' + g.gameID, store: 'gog', id: g.gameID, title: g.gameName || g.GAMENAME || g.gameID,
    dir: g.path,
    launch: { exe: g.exe, cwd: g.workingDir || g.path, args: g.launchParam ? g.launchParam.split(' ').filter(Boolean) : [] },
  }));
  // (las imágenes nuevas, como mucho 4 s: con la red a medias retrasaban toda la biblioteca. Las que lleguen después quedan para la próxima vez)
  if (!noImg) await Promise.race([gogImages(games, path.join(userData, 'gog-images.json')), espera(4000)]);   // (noImg: solo saber cuáles hay, scanStore)
  return games;
}

const espera = ms => new Promise(r => setTimeout(r, ms));
const readObj = f => { try { const o = JSON.parse(fs.readFileSync(f, 'utf8')); return o && typeof o === 'object' ? o : {}; } catch { return {}; } };
async function gogImages(games, cacheFile) {
  const c = readObj(cacheFile);
  const fix = u => (u ? (u.startsWith('//') ? 'https:' + u : u) : null);
  await Promise.all(games.map(async g => {
    if (!c[g.id]) {
      try {
        const r = await fetch(`https://api.gog.com/products/${g.id}?expand=images`, { signal: AbortSignal.timeout(6000) });
        if (!r.ok && r.status !== 404) throw new Error(r.status);   // (GOG caído o pidiendo esperar: no es que no tenga imagen)
        const j = await r.json();
        c[g.id] = { hero: fix(j.images && j.images.background) };
      } catch {}
    }
    if (c[g.id]) { g.hero = c[g.id].hero; g.tile = c[g.id].hero; }
  }));
  try { fs.writeFileSync(cacheFile, JSON.stringify(c)); } catch {}
}

// ---------- Xbox (app de Xbox en PC) ----------
async function xbox() {
  const script = `
$ErrorActionPreference='SilentlyContinue'
$r=@()
$start=@{}
Get-StartApps | ForEach-Object { if($_.AppID){$start[$_.AppID]=$_.Name} }
$packages=@(Get-AppxPackage -PackageTypeFilter Main -ErrorAction Stop)
if(-not $packages.Count){throw 'No se pudo enumerar la biblioteca'}
foreach($p in $packages){
  if($p.IsFramework -or $p.SignatureKind -ne 'Store' -or -not $p.InstallLocation){continue}
  $cfg=Join-Path $p.InstallLocation 'MicrosoftGame.config'
  $hasCfg=Test-Path -LiteralPath $cfg
  $sv=$null
  if($hasCfg){ try { [xml]$x=Get-Content -LiteralPath $cfg -Raw -ErrorAction Stop; $sv=$x.Game.ShellVisuals } catch {} }
  $m=Get-AppxPackageManifest $p
  if(-not $m){continue}
  $apps=@($m.Package.Applications.Application)
  $app=$apps[0].Id
  foreach($a in $apps){ if($start.ContainsKey($p.PackageFamilyName+'!'+$a.Id)){ $app=$a.Id; break } }
  if(-not $hasCfg -and $m.OuterXml -notmatch 'windows\\.gameExplorer|xboxlive\\.config|Microsoft\\.Xbox\\.Services|windows\\.gameList|xboxlive:|xbox\\.live'){
    if(-not (Test-Path -LiteralPath (Join-Path $p.InstallLocation 'xboxservices.config'))){continue}
  }
  $display=$start[$p.PackageFamilyName+'!'+$app]
  $r+=[pscustomobject]@{name=[string]$sv.DefaultDisplayName;resolved=$display;alt=[string]$m.Package.Properties.DisplayName;pkg=$p.Name;pfn=$p.PackageFamilyName;app=$app;dir=$p.InstallLocation;logo=[string]$sv.Square480x480Logo;logo2=[string]$sv.Square150x150Logo;splash=[string]$sv.SplashScreenImage}
}
ConvertTo-Json -InputObject $r -Compress -Depth 3`;
  const list = await psList(script);
  const img = (dir, rel) => (rel && exists(path.join(dir, rel)) ? fileUrl(path.join(dir, rel)) : null);
  return list.filter(x => x && x.pfn && x.app).map(x => {
    const title = [x.resolved,x.name,x.alt].find(n => n && !/^ms-resource:/i.test(n)) || x.pkg;
    return {
      key: 'xbox:' + x.pfn, store: 'xbox', id: x.pfn, title, dir: x.dir,
      tile: img(x.dir, x.logo) || img(x.dir, x.logo2),
      hero: img(x.dir, x.splash) || img(x.dir, x.logo),
      launch: { shell: `shell:AppsFolder\\${x.pfn}!${x.app}` },
    };
  });
}

// ---------- Riot (Riot Client: League of Legends, VALORANT, Legends of Runeterra, 2XKO) ----------
// C:\ProgramData\Riot Games: RiotClientInstalls.json dice dónde está el Riot Client, y Metadata\<juego>.<rama>\*.product_settings.yaml
// dónde está instalado cada juego. Se abren con el Riot Client (--launch-product), que se encarga de actualizarlos e iniciar sesión.
const RIOT_N = { league_of_legends: 'League of Legends', valorant: 'VALORANT', bacon: 'Legends of Runeterra', lion: '2XKO' };
const riotBase = () => path.join(process.env.ProgramData || 'C:\\ProgramData', 'Riot Games');
function riotClient() {
  try { const j = JSON.parse(fs.readFileSync(path.join(riotBase(), 'RiotClientInstalls.json'), 'utf8')); return [j.rc_default, j.rc_live, j.rc_beta].find(p => p && exists(p)) || null; } catch { return null; }
}
// Carátulas y fondos de los juegos de Riot (no están en Steam): los oficiales de su página en la tienda de Epic (1200x1600 y 2560x1440)
// y, si no está ahí (2XKO), el póster y el fondo de Microsoft Store. Se guardan en riot-art.json y se vuelven a mirar cada semana.
const RIOT_EPIC = { league_of_legends: 'league-of-legends', valorant: 'valorant', bacon: 'legends-of-runeterra', lion: '2xko' };
async function riotArtOne(id) {
  const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' };
  const get = async u => { const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(8000) }); if (!r.ok) throw new Error(r.status); return r.text(); };
  let tile = null, hero = null;
  try {
    const urls = (await get(`https://store-content-ipv4.ak.epicgames.com/api/es-ES/content/products/${RIOT_EPIC[id] || id}`)).match(/https:\/\/cdn\d*\.unrealengine\.com\/[^"\\\s]+\.(?:jpg|jpeg|png)/gi) || [];
    tile = urls.find(u => /1200x1600/.test(u)) || null;
    hero = urls.find(u => /2560x1440/.test(u)) || urls.find(u => /1920x1080/.test(u)) || null;
  } catch {}
  if (!tile || !hero) try {
    const q = encodeURIComponent(RIOT_N[id] || id);
    const s = JSON.parse(await get(`https://displaycatalog.mp.microsoft.com/v7.0/productFamilies/autosuggest?market=ES&languages=es-es&query=${q}&productFamilyNames=Games&mediaType=games`));
    const p = ((s.Results || [])[0] || {}).Products || [], hit = p.find(x => (x.Title || '').toLowerCase() === (RIOT_N[id] || '').toLowerCase()) || p[0];
    if (hit) {
      const d = JSON.parse(await get(`https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=${hit.ProductId}&market=ES&languages=es-es`));
      const im = (((d.Products || [])[0] || {}).LocalizedProperties || [])[0];
      const pick = k => { const i = ((im && im.Images) || []).find(x => x.ImagePurpose === k); return i ? 'https:' + i.Uri : null; };
      tile = tile || pick('Poster') || pick('BoxArt');
      hero = hero || pick('SuperHeroArt') || pick('TitledHeroArt');
    }
  } catch {}
  return { tile, hero };
}
async function riotArt(userData) {
  const f = path.join(userData, 'riot-art.json'), c = readObj(f);
  let changed = false;
  await Promise.all(Object.keys(RIOT_N).map(async id => {
    const old = c[id];
    if (old && old.tile && old.hero && Date.now() - (old.t || 0) < 7 * 864e5) return;
    const n = await riotArtOne(id);
    if (n.tile || n.hero) { c[id] = { tile: n.tile || (old && old.tile) || null, hero: n.hero || (old && old.hero) || null, t: Date.now() }; changed = true; }
  }));
  if (changed) try { fs.writeFileSync(f, JSON.stringify(c)); } catch {}
  return c;
}
async function riot(userData) {
  const rc = riotClient();
  if (!rc) return [];
  const art = await Promise.race([riotArt(userData).catch(() => null), espera(4000)]) || readObj(path.join(userData, 'riot-art.json'));   // (como las de GOG: sin esperar más de 4 s)
  let dirs = [];
  try { dirs = fs.readdirSync(path.join(riotBase(), 'Metadata')); } catch { return []; }
  const out = [];
  for (const d of dirs) {
    const m = d.match(/^([a-z0-9_]+)\.([a-z0-9_]+)$/i);
    if (!m || m[1] === 'riot_client') continue;
    let y = '';
    try { y = fs.readFileSync(path.join(riotBase(), 'Metadata', d, d + '.product_settings.yaml'), 'utf8'); } catch { continue; }
    const dir = ((y.match(/product_install_full_path:\s*"?([^"\r\n]+)"?/) || [])[1] || '').trim();
    if (!dir || !exists(dir)) continue;
    const live = m[2] === 'live';
    out.push({
      key: 'riot:' + m[1] + (live ? '' : '.' + m[2]), store: 'riot', id: m[1], title: (RIOT_N[m[1]] || m[1]) + (live ? '' : ` (${m[2].toUpperCase()})`),
      tile: (art[m[1]] || {}).tile || null, hero: (art[m[1]] || {}).hero || null,
      dir, launch: { exe: rc, cwd: path.dirname(rc), args: [`--launch-product=${m[1]}`, `--launch-patchline=${m[2]}`] },
    });
  }
  return out;
}

// Programas instalados de Windows (las tres listas de «Aplicaciones instaladas») cuyo editor encaja: nombre, carpeta y desinstalador
async function uninstallList(pubRx) {
  const script = `
$ErrorActionPreference='SilentlyContinue'
$r=@()
foreach($k in 'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'){
  foreach($e in Get-ItemProperty $k){ if([string]$e.Publisher -match '${pubRx}'){ $r+=[pscustomobject]@{k=$e.PSChildName;n=[string]$e.DisplayName;p=[string]$e.Publisher;d=[string]$e.InstallLocation;u=[string]$e.UninstallString} } }
}
ConvertTo-Json -InputObject $r -Compress`;
  return (await psList(script)).map(x => ({ ...x, d: String(x.d || '').trim().replace(/^"|"$/g, '').replace(/[\\/]+$/, '') }));
}
const cleanTitle = n => String(n || '').replace(/[™®©]/g, '').replace(/\s+/g, ' ').trim();

// ---------- EA app (EA SPORTS FC, Battlefield, Los Sims, Need for Speed, Apex…) ----------
// Sus juegos se registran como programas de Electronic Arts con el desinstalador de EA (EAInstaller); en la carpeta del juego,
// __Installer\installerdata.xml dice cuál es su .exe. Al abrirlo, el juego abre la EA app solo (para la cuenta y las actualizaciones).
function eaExe(dir) {
  let x = '';
  try { x = fs.readFileSync(path.join(dir, '__Installer', 'installerdata.xml'), 'utf8'); } catch { return null; }
  for (const m of x.matchAll(/<filePath>([^<]+)<\/filePath>/gi)) {
    const rel = m[1].replace(/^\[[^\]]*\]/, '').replace(/^[\\/]+/, '');
    if (/\.exe$/i.test(rel) && exists(path.join(dir, rel))) return path.join(dir, rel);
  }
  return null;
}
async function ea() {
  const out = [], seen = new Set();
  for (const x of await uninstallList('Electronic Arts')) {
    if (!x.n || !x.d || !exists(x.d) || !/EAInstaller|Touchup|Cleanup\.exe/i.test(x.u) || /^EA app$|^Origin$/i.test(x.n)) continue;
    const exe = eaExe(x.d);
    if (!exe) continue;
    const key = 'ea:' + x.n.replace(/™/g, 'T').toLowerCase().replace(/[^a-z0-9]+/g, '');   // (la ™ llegaba como una T: la clave se queda como estaba, que con ella van las horas)
    if (seen.has(key)) continue; seen.add(key);
    out.push({ key, store: 'ea', id: x.k, title: cleanTitle(x.n), dir: x.d, launch: { exe, cwd: path.dirname(exe), args: [] } });
  }
  return out;
}

// ---------- Ubisoft Connect (Assassin's Creed, Far Cry, Rainbow Six…) ----------
// HKLM\SOFTWARE\WOW6432Node\Ubisoft\Launcher\Installs\<id>\InstallDir dice dónde está cada juego; el nombre, su entrada de
// programas instalados («Uplay Install <id>»). Se abren con uplay://launch/<id>/0 (Ubisoft Connect inicia sesión y actualiza).
async function ubisoft() {
  const reg = await regq.lee(['HKLM\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs', '/s', '/v', 'InstallDir']);
  const dirs = new Map();
  let id = null;
  for (const l of reg.split(/\r?\n/)) {
    const k = l.match(/\\Installs\\(\d+)\s*$/); if (k) { id = k[1]; continue; }
    const v = l.match(/InstallDir\s+REG_SZ\s+(.+)/); if (v && id) dirs.set(id, v[1].trim().replace(/\//g, '\\').replace(/\\+$/, ''));
  }
  if (!dirs.size) return [];
  const names = new Map((await uninstallList('Ubisoft')).map(x => [(x.k.match(/Uplay Install (\d+)/i) || [])[1], x.n]).filter(e => e[0]));
  const out = [];
  for (const [i, dir] of dirs) {
    if (!exists(dir)) continue;
    out.push({ key: 'ubisoft:' + i, store: 'ubisoft', id: i, title: cleanTitle(names.get(i) || path.basename(dir)), dir, launch: { uri: `uplay://launch/${i}/0` } });
  }
  return out;
}

// ---------- Battle.net (Diablo, Overwatch, World of Warcraft, Call of Duty…) ----------
// Sus juegos se registran como programas de Blizzard con el desinstalador de Battle.net («--uid=<juego>»). Se abren con
// Battle.net.exe --exec="launch <código>" (Battle.net inicia sesión y actualiza); si no se conoce el código, se abre Battle.net.
const BNET = { wow: 'WoW', wow_classic: 'WoWC', wow_classic_era: 'WoWC', prometheus: 'Pro', pro: 'Pro', fenris: 'Fen', diablo3: 'D3', d3: 'D3',
  hs_beta: 'WTCG', s2: 'S2', s1: 'S1', heroes: 'Hero', osi: 'OSI', w3: 'W3', anbs: 'ANBS', viper: 'VIPR', odin: 'ODIN', lazarus: 'LAZR', fore: 'FORE', auks: 'AUKS', zeus: 'ZEUS', wlby: 'WLBY', rtro: 'RTRO', gryphon: 'GRY' };
async function battlenet() {
  const bn = ['C:\\Program Files (x86)\\Battle.net\\Battle.net.exe', 'C:\\Program Files\\Battle.net\\Battle.net.exe'].find(exists);
  if (!bn) return [];
  const out = [], seen = new Set();
  for (const x of await uninstallList('Blizzard')) {
    const uid = ((String(x.u).match(/--uid=([\w-]+)/i) || [])[1] || '').toLowerCase();
    if (!x.n || !x.d || !exists(x.d) || !uid || uid === 'battle.net' || /^battle\.net$/i.test(x.n)) continue;
    const key = 'battlenet:' + uid;
    if (seen.has(key)) continue; seen.add(key);
    const code = BNET[uid] || BNET[uid.replace(/_.*$/, '')];
    out.push({ key, store: 'battlenet', id: uid, title: cleanTitle(x.n), dir: x.d, launch: { exe: bn, cwd: path.dirname(bn), args: code ? [`--exec=launch ${code}`] : [] } });
  }
  return out;
}

// ---------- Rockstar Games Launcher (GTA V, Red Dead Redemption 2, L.A. Noire, Max Payne 3…) ----------
// Sus juegos se registran en Windows como programas instalados (editor Rockstar Games, desinstalar con «Launcher.exe -uninstall=<id>»):
// de ahí el nombre y la carpeta. Se abren con el propio launcher (-launchTitleInFolder), que actualiza e inicia sesión. Las copias de
// Steam o Epic de esos juegos no cuentan aquí (se desinstalan con su tienda).
// (12-12-2026, revisando desinstalar) las rutas de aquí habían perdido sus «\» («'HKLM\SOFTWARE…'» en JS es «HKLMSOFTWARE…»): el launcher
// de Rockstar no se encontraba nunca y sus juegos no salían en la biblioteca
async function rockstarLauncher() {
  const out = await regq.lee(['HKLM\\SOFTWARE\\WOW6432Node\\Rockstar Games\\Launcher', '/v', 'InstallFolder']);
  const m = out.match(/InstallFolder\s+REG_SZ\s+(.+)/);
  const cands = [m && path.join(m[1].trim(), 'Launcher.exe'), 'C:\\Program Files\\Rockstar Games\\Launcher\\Launcher.exe', 'C:\\Program Files (x86)\\Rockstar Games\\Launcher\\Launcher.exe'];
  return cands.find(p => p && exists(p)) || null;
}
async function rockstar() {
  const launcher = await rockstarLauncher();
  if (!launcher) return [];
  const script = `
$ErrorActionPreference='SilentlyContinue'
$r=@()
foreach($k in 'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'){
  foreach($e in Get-ItemProperty $k){ if([string]$e.Publisher -match 'Rockstar' -and [string]$e.UninstallString -match 'Launcher\\.exe'){ $r+=[pscustomobject]@{n=[string]$e.DisplayName;d=[string]$e.InstallLocation;u=[string]$e.UninstallString} } }
}
ConvertTo-Json -InputObject $r -Compress`;
  const list = await psList(script), seen = new Set(), out = [];
  for (const x of list) {
    const dir = String(x.d || '').trim().replace(/^"|"$/g, '').replace(/[\\/]+$/, '');
    const id = ((String(x.u).match(/-uninstall=([\w.-]+)/i) || [])[1] || '').toLowerCase();
    if (!x.n || !dir || !exists(dir) || /launcher|social club/i.test(x.n) || /^(launcher|socialclub|rgl)$/.test(id)) continue;
    const key = 'rockstar:' + (id || x.n.toLowerCase().replace(/[^a-z0-9]+/g, ''));
    if (seen.has(key)) continue; seen.add(key);
    out.push({ key, store: 'rockstar', id: id || x.n, title: x.n.replace(/[™®]/g, '').trim(), dir,
      launch: { exe: launcher, cwd: path.dirname(launcher), args: ['-launchTitleInFolder', dir] } });
  }
  return out;
}

// antes: los de la última vez. Si una tienda no se ha podido mirar (PowerShell que falla o no contesta), los suyos se quedan si su carpeta sigue
// ahí: desaparecían de la biblioteca hasta la siguiente vez
async function scan(userData, antes) {
  const de = (store, f) => Promise.resolve().then(f).catch(() => (antes || []).filter(g => g && g.store === store && g.dir && exists(g.dir)));
  const parts = await Promise.all([
    de('steam', steam), de('epic', epic), de('gog', () => gog(userData)), de('xbox', xbox), de('riot', () => riot(userData)), de('rockstar', rockstar),
    de('ea', ea), de('ubisoft', ubisoft), de('battlenet', battlenet),
  ]);
  return parts.flat().filter(g => g.title);
}
// (12-12-2026) los de una sola tienda, tal cual los ve la biblioteca (sin bajar imágenes): para comprobar que un juego desinstalado ya no
// está (lib/uninst.js)
function scanStore(store, userData) {
  const f = { steam, epic: async () => epic(), gog: () => gog(userData, true), xbox, riot: () => riot(userData), rockstar, ea, ubisoft, battlenet }[store];
  return f ? f() : Promise.resolve([]);
}

module.exports = { scan, scanStore, riotClient, riotArt };
