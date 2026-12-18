// Dónde guarda sus ajustes cualquier juego, para FPS objetivo (lib/fpsobjetivo.js). Lo que se cambia y cómo -con copia del archivo y
// escritura atómica- es de lib/gamecfg.js («auto»): aquí solo se busca y se lee.
// (12-12-2026, el usuario: «¿pero no puedes saber dónde están los ajustes en todos los juegos?»; «sigues sin cambiar los ajustes de los
// juegos ni ponerles FG a todos… y además siguen sin caparse los FPS a los puestos como objetivo, al menos en mi otro PC»)
// No hay un sitio único: cada juego los guarda donde quiere y con sus nombres. Se buscan así:
//  1. Por nombre, antes de abrirlo y rápido (unos 3 s como mucho): carpetas que se llaman como el juego (su título, sin subtítulo, con los
//     números romanos en cifras, las primeras palabras; el nombre de su .exe; el de su carpeta) en el primer o segundo nivel de Documentos
//     (el de verdad, del registro: puede estar en OneDrive u otro disco), Partidas guardadas, AppData\Local, LocalLow y AppData\Roaming. Y en
//     la carpeta del juego, solo los archivos con nombre de ajustes.
//  2. Por fecha, al cerrarlo, si no se encontró por nombre: los archivos de texto que se han escrito durante la partida en esas mismas
//     carpetas (hasta 5 niveles; sin las de Windows, navegadores, programas, cachés ni la de Playnido). Así salen los de nombre raro
//     («Pearl Abyss\CD\…» de Crimson Desert).
//  3. Qué archivos valen: .ini .cfg .xml .json .txt .config (y .conf / .settings); hasta 512 KB; ni partidas guardadas, ni registros, ni
//     cachés, ni controles, ni UTF-16 o binarios. Se puntúan por cuántas claves de gráficos tienen y por si hay algo que FPS objetivo sepa
//     poner (VSync, el límite de FPS, la escala de resolución, el escalado): gana el mejor, con un mínimo.
// Funciona sin conexión y en cualquier PC: todo sale de las carpetas de este usuario; lo que no se puede leer se salta.
// (12-12-2026, el usuario: «sigue sin cambiar los settings de los juegos, investiga bien dónde están los settings de cualquier juego siempre»)
// Medido con los 275 juegos de una cuenta de Steam con carpeta conocida: por el nombre se acertaba la carpeta del 90 %; lo que fallaba era
// dentro de ella -UTF-16 (DARK SOULS III, ELDEN RING), archivos sin extensión o con otra (Battlefield, DOOM, Baldur's Gate 3, Forza), los
// del registro (Horizon, Spider-Man, Ghost of Tsushima), los de Unity, que ni se miraban-. Desde entonces, locate:
//  - lib/cfgsitios.js dice quién es el juego (su tienda, su motor, su .exe): carpetas seguras y cómo puede llamarse la suya;
//  - dentro de una carpeta que seguro que es suya se mira cualquier archivo con pinta de ajustes, se llame como se llame su extensión;
//  - y su clave del registro. Cada resultado dice por qué es de ese juego (why, rel) y si se puede escribir (write) o por qué no (note).
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const gamecfg = require('./gamecfg');
const sitios = require('./cfgsitios');
// (la versión de la búsqueda: lo que no se encontró con una anterior se vuelve a buscar)
const VER = 15;

const EXT = /\.(ini|cfg|vcfg|xml|json|jsonc|json5|prefs|options|txt|config|conf|settings|lua|yml|yaml|toml|properties)$/i;
const MAX_SIZE = 512 * 1024;
const fileLimit = file => CFG_NAME.test(path.basename(file)) && /\.(?:json[5c]?|ini|cfg|xml|settings|config)$/i.test(file) ? 2 * 1024 * 1024 : MAX_SIZE;
const tick = () => new Promise(r => setImmediate(r));
// (las palabras de un nombre: «GameUserSettings» → game, user, settings; «steam_api» → steam, api)
const wordsOf = s => String(s || '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
// Archivos que no son ajustes (por las palabras de su nombre, sin la extensión): partidas, registros, cachés, controles, licencias, mods,
// lo de las tiendas y lanzadores, y lo que ponen otros programas (OptiScaler, ReShade, DXVK…)
const BAD_W = new Set(['save', 'saves', 'savegame', 'savegames', 'savedata', 'slot', 'progress', 'achievement', 'achievements', 'trophy', 'trophies', 'stats',
  'statistics', 'leaderboard', 'log', 'logs', 'crash', 'crashes', 'crashreport', 'dump', 'minidump', 'cache', 'caches', 'shader', 'shaders', 'pipeline', 'pipelines',
  'input', 'inputs', 'control', 'controls', 'controller', 'controllers', 'keybind', 'keybinds', 'keybinding', 'keybindings', 'binding', 'bindings', 'keymap',
  'keymaps', 'keyboard', 'mouse', 'gamepad', 'joystick', 'actionmap', 'actionmaps', 'manifest', 'license', 'licence', 'eula', 'readme', 'credits', 'changelog',
  'version', 'versions', 'localization', 'localisation', 'language', 'languages', 'strings', 'telemetry', 'analytics', 'cookie', 'cookies', 'session',
  'sessions', 'history', 'friends', 'chat', 'mod', 'mods', 'modlist', 'plugin', 'plugins', 'loadorder', 'uninstall', 'install', 'installer', 'installscript',
  'redist', 'optiscaler', 'reshade', 'dxvk', 'specialk', 'rtss', 'fakenvapi', 'nvngx', 'deps', 'runtimeconfig', 'package', 'tsconfig', 'account', 'accounts',
  'login', 'auth', 'token', 'tokens', 'news', 'dlc', 'patch', 'update', 'updater', 'launcher', 'cloud', 'backup', 'bak', 'tmp', 'temp', 'debug', 'benchmark',
  'report', 'appid', 'playnido']);
// («user_engine_option_save.xml», los ajustes de Crimson Desert: «save» no es una partida si el nombre también dice opciones o ajustes)
const CFG_W = /^(option|options|setting|settings|config|configuration|graphics|preferences|prefs)$/;
// (18-12-2026: de Baldur's Gate 3 se cogió «r1-6uQNOyl_loadOrder.json» de Vortex: troceado sale «load» «order» y no «loadorder». También
// con el nombre junto)
const BAD_JOIN = /loadorder|modlist|modsettings|modorder/;
const badFile = n => { const w = wordsOf(n.replace(EXT, '')), c = w.some(x => CFG_W.test(x)); return !w.length || w.some(x => (BAD_W.has(x) && !(c && x === 'save')) || /^(slot|save|savegame|profile|backup)\d+$/.test(x)) || /steam_?(api|emu)/i.test(n) || BAD_JOIN.test(w.join('')); };
// Carpetas sin ajustes que mirar: de Windows y de otros programas (navegadores, lanzadores, chat, desarrollo…), cachés, registros, capturas,
// partidas… (en minúsculas)
const BAD_DIR = new Set(['packages', 'microsoft', 'google', 'mozilla', 'temp', 'tmp', 'nvidia', 'nvidia corporation', 'amd', 'ati', 'intel', 'crashdumps',
  'd3dscache', 'programs', 'comms', 'connecteddevicesplatform', 'publishers', 'placeholdertilelogofolder', 'squirrel', 'squirreltemp', 'discord', 'spotify',
  'slack', 'teams', 'zoom', 'whatsapp', 'telegram desktop', 'onedrive', 'dropbox', 'steam', 'epicgameslauncher', 'unrealengine', 'unrealenginelauncher',
  'battle.net', 'origin', 'ea desktop', 'gog.com', 'galaxyclient', 'riot client', 'rockstar games launcher', 'ubisoft game launcher', 'code', 'vscode', 'jetbrains',
  'npm', 'npm-cache', 'node', 'pip', 'yarn', 'pnpm', 'python', 'conda', 'docker', 'virtualbox', 'vmware', 'adobe', 'apple', 'apple computer', 'realtek',
  'logitech', 'razer', 'corsair', 'steelseries', 'asus', 'msi', 'lenovo', 'hp', 'dell', 'qualcomm', 'claude', 'anthropic', 'claude-cli-nodejs', 'cursor',
  'github desktop', 'githubdesktop', 'obs-studio', 'vlc', '7-zip', 'winrar', 'notepad++', 'sublime text', 'bravesoftware', 'opera software', 'vivaldi',
  'microsoftedge', 'thunderbird', 'avast software', 'avg', 'kaspersky lab', 'norton', 'mcafee', 'malwarebytes', 'windowsapps', 'history', 'inetcache',
  'webcache', 'elevateddiagnostics', 'diagnostics', 'fontcache', 'iconcache', 'cef', 'crashpad', 'electron', 'node_modules', 'service worker', 'indexeddb',
  'local storage', 'session storage', 'blob_storage', 'shared_proto_db', 'webstorage', 'videodecodestats', 'network', 'partitions', 'extensions',
  'extension state', 'platformnotifications', 'crashreports', 'crashreportclient', 'logs', 'log', 'crashes', 'dumps', 'minidumps', 'screenshots', 'screenshot',
  'videos', 'video', 'movies', 'music', 'pictures', 'downloads', 'desktop', 'favorites', 'links', 'contacts', 'searches', '3d objects', 'saves', 'savegames',
  'savegame', 'savedata', 'mods', 'backup', 'backups', 'replays', 'demos', 'photos', 'photomode', 'recordings', 'captures', 'shaders', 'psocache', 'pso',
  'localization', 'paks', 'binaries', 'redist', '_commonredist', 'commonredist', 'directx', 'vcredist', 'playnido', 'nexoplay', 'playnido-launcher',
  'nvidia gpu computing toolkit', 'microsoft sdks', 'windows kits', 'virtual machines', 'wsl',
  // (12-12-2026: de DARK SOULS III se cogió ConsoleEnhancer\settings\consoleenhancer.ini, la capturadora, que escribe mientras se juega) otros
  // que guardan sus ajustes con el juego abierto: capturadoras, superposiciones, límites de FPS, escalado, mandos, sonido, ventiladores, RGB…
  'consoleenhancer', 'playnidocapture', 'playnido capture', 'elgato', 'avermedia', 'losslessscaling', 'lossless scaling', 'rivatuner statistics server', 'msi afterburner',
  'capframex', 'hwinfo', 'hwinfo64', 'fancontrol', 'fan control', 'openrgb', 'signalrgb', 'ds4windows', 'dualsensex', 'rewasd', 'joytokey', 'xpadder', 'antimicrox',
  'playnite', 'heroic', 'geforce experience', 'geforcenow', 'nvidia app', 'sunshine', 'moonlight game streaming project', 'parsec', 'virtual desktop', 'steamvr', 'overwolf',
  'medal', 'outplayed', 'streamlabs', 'obs', 'xsplit', 'voicemeeter', 'equalizerapo', 'steelseries gg', 'lghub', 'icue', 'nzxt cam', 'wallpaper engine', 'rainmeter',
  'powertoys', 'twinkle tray', 'autohotkey', 'specialk', 'special k', 'reshade', 'rpcs3', 'yuzu', 'ryujinx', 'dolphin emulator', 'pcsx2', 'retroarch', 'duckstation',
  // (18-12-2026: los gestores de mods guardan una carpeta por juego -Vortex\baldursgate3- con listas de mods que no son sus ajustes)
  'vortex', 'modorganizer', 'modorganizer2', 'mod organizer', 'mod organizer 2', 'bg3modmanager', 'bg3 mod manager', 'r2modmanplus-local', 'r2modman',
  'thunderstore mod manager', 'nexusmods.app', 'nexus mods app', 'curseforge', 'modrinth', 'fluffy mod manager', 'reloaded-ii', 'lumberjack',
  'teamspeak', 'ts3client', 'skype', 'signal', 'element', 'whatsapp desktop', 'brave-browser', 'chromium', 'tidal', 'deezer', 'plex', 'kodi', 'stremio', 'jellyfin']);
const badDir = n => { const l = n.toLowerCase(); return BAD_DIR.has(l) || l[0] === '.' || /cache/.test(l) || /^(steamapps|common)$/.test(l); };
// (en la carpeta del juego, solo los archivos con nombre de ajustes)
const CFG_NAME = /setting|config|option|pref|graphic|video|display|gfx|render|engine|user|system/i;

// ---------- las carpetas donde se busca ----------
let rootsOver = null;
async function roots() {
  if (rootsOver) return rootsOver;
  const home = os.homedir(), la = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const l = [];
  try { l.push(await gamecfg.docsDir()); } catch {}
  try { l.push(await gamecfg.savedGames()); } catch {}
  l.push(la, path.join(path.dirname(la), 'LocalLow'), process.env.APPDATA || path.join(home, 'AppData', 'Roaming'));
  try { if (gamecfg.moreDocs) l.push(...gamecfg.moreDocs()); } catch {}
  const out = [];
  for (const d of l) if (d && !out.some(x => x.toLowerCase() === String(d).toLowerCase())) out.push(d);
  return out;
}
async function subdirs(d) {
  try { return (await fsp.readdir(d, { withFileTypes: true })).filter(e => e.isDirectory()).map(e => e.name); } catch { return []; }
}

// ---------- el nombre del juego ----------
// (palabras que no valen como nombre: van en muchos juegos o son de las tiendas)
const STOP = new Set(['game', 'games', 'launcher', 'win64', 'win32', 'x64', 'x86', 'bin', 'binaries', 'steam', 'steamapps', 'common', 'data', 'the', 'of', 'and',
  'a', 'an', 'app', 'apps', 'client', 'release', 'retail', 'shipping', 'engine', 'content', 'config', 'settings', 'saved', 'user', 'users', 'windows', 'program',
  'programs', 'files', 'local', 'roaming', 'documents', 'my', 'mygames', 'default', 'profile', 'profiles', 'epic', 'gog', 'xbox', 'microsoft', 'setup', 'play',
  'start', 'main', 'online', 'beta', 'demo', 'test', 'playtest', 'edition', 'pc', 'dx11', 'dx12', 'vulkan']);
// (lo que se quita del final del título: las ediciones)
const EDITION = new Set(['edition', 'remastered', 'remaster', 'definitive', 'goty', 'complete', 'deluxe', 'ultimate', 'enhanced', 'directors', 'cut', 'collection',
  'gold', 'premium', 'standard', 'anniversary', 'year', 'of', 'the', 'game', 'hd']);
const ROMAN = { ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9', x: '10', xi: '11', xii: '12' };
const tWords = s => String(s || '').replace(/[™®©]/g, '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/['’`]/g, '')
  .split(/[^a-z0-9]+/).filter(Boolean).map(w => ROMAN[w] || w);
const norm = s => tWords(s).join('');
// Los nombres con los que puede ir la carpeta del juego. strong: el título entero (con y sin palabras vacías y ediciones), su .exe, su
// carpeta; weak: sin el subtítulo, las primeras palabras (solo si no sale ninguno de los fuertes: con el nombre de una serie se podría colar
// la carpeta de otro juego de esa serie); acr: las iniciales («Crimson Desert» → cd), solo en el segundo nivel («Pearl Abyss\CD»)
function variants(title, exes, dir) {
  const strong = new Set(), weak = new Set();
  const add = (set, w) => { const v = w.join(''); if (v.length >= 4 && !STOP.has(v) && !w.every(x => STOP.has(x))) set.add(v); };
  const all = tWords(title);
  let acr = null;
  // (seq: los números de la serie que lleva el título -II, 3…-; no los de «2077» ni «40,000»)
  const seq = all.filter((w, i) => /^\d{1,2}$/.test(w) && +w >= 2 && +w <= 20 && !/^\d+$/.test(all[i + 1] || ''));
  if (all.length) {
    add(strong, all);
    add(strong, all.filter(w => !STOP.has(w)));
    const noEd = [...all]; while (noEd.length > 1 && EDITION.has(noEd[noEd.length - 1])) noEd.pop();
    add(strong, noEd);
    const main = tWords(String(title).split(/\s*[:–—|]\s*|\s+-\s+/)[0]);
    const num = all.filter(w => /^\d{1,4}$/.test(w)).pop();
    if (main.length && main.length < all.length) {
      if (num && !main.includes(num)) add(weak, [...main, num]);
      if (main.length >= 2) add(weak, main);
    }
    if (noEd.length >= 4) add(weak, noEd.slice(0, 3));
    if (noEd.length >= 3) add(weak, noEd.slice(0, 2).concat(num && !noEd.slice(0, 2).includes(num) ? [num] : []));
    const letters = noEd.filter(w => /^[a-z]/.test(w) && !STOP.has(w));
    if (letters.length >= 2 && letters.length <= 5) acr = letters.map(w => w[0]).join('');
  }
  for (const p of exes || []) {
    let n = path.basename(String(p || '')).replace(/\.exe$/i, '');
    for (let i = 0; i < 4; i++) n = n.replace(/[-_. ]?(win64|win32|wingdk|x64|x86|dx11|dx12|vk|vulkan|shipping|release|retail|final|steam|epic|egs|gog|ms|client|launcher|64|32)$/i, '');
    // (el .exe sin el número del título -«KingdomCome.exe» de Kingdom Come II-: con él; sin él podría ser el primero de la serie)
    const w = tWords(n.replace(/([a-z])([A-Z])/g, '$1 $2')), j = w.join('');
    if (seq.length && j.length >= 6 && !seq.some(x => j.includes(x)) && !strong.has(j)) { add(strong, [...w, seq[seq.length - 1]]); add(weak, w); } else add(strong, w);
  }
  if (dir) add(strong, tWords(path.basename(String(dir))));
  for (const v of strong) weak.delete(v);
  return { strong, weak, acr, seq, nums: new Set([...all, ...(dir ? tWords(path.basename(String(dir))) : [])].filter(w => /^\d+$/.test(w))) };
}
const MORE_W = '(?:steam|epicgames|epic|egs|gog|galaxy|xbox|msstore|wingdk|windows|win64|pc|game|games|data|saves?|saved|savedata|savegames?|settings|config|profiles?|user|users|retail|release|client|full|final|prod|live|edition|standard|deluxe|ultimate|definitive|complete|goty)';
const MORE = new RegExp('^' + MORE_W + '{1,3}$'), MORE_END = new RegExp(MORE_W + '{1,3}$');
// (cómo casa un nombre de carpeta: 2 fuerte, 1 débil, 0 no)
function matchDir(v, name, level) {
  const n = norm(name);
  if (!n) return 0;
  if (v.strong.has(n)) return 2;
  // (12-12-2026: las carpetas con el nombre junto en mayúsculas y minúsculas -«DarkSoulsIII»-: separado, con los números romanos en cifras,
  // como el del .exe -«darksouls3»-)
  const nc = norm(String(name).replace(/([a-z])([A-Z])/g, '$1 $2'));
  if (nc && nc !== n && v.strong.has(nc)) return 2;
  // (la carpeta con algo más al final -«Juego2077Steam»-: solo la tienda, «saves»… o un número que esté en el título -Kingdom Come II:
  // KingdomCome.exe y «kingdomcome2»-. Con otra cosa es otro juego de la serie: «DarkSoulsIII» no es de DARK SOULS REMASTERED, ni «Hollow
  // Knight Silksong» de Hollow Knight, ni «AlanWake2» de Alan Wake)
  for (const s of v.strong) if (s.length >= 6 && (nc || n).startsWith(s)) { const x = (nc || n).slice(s.length); if (MORE.test(x) || (v.nums && v.nums.has(x.replace(MORE_END, '')))) return 2; }
  // (las dudosas, con el mismo número de la serie que el título: «Life is Strange» no es de Life is Strange 2)
  if ((v.seq || []).some(x => !n.includes(x))) return 0;
  if (v.weak.has(n)) return 1;
  if (level === 2 && v.acr && n === v.acr) return 1;
  return 0;
}

// ¿El archivo tiene algo que ver con el juego? Está en su carpeta, o alguna de las carpetas por las que se llega a él (o él mismo) se llama como
// el juego. (12-12-2026: por fecha no basta con que se haya escrito durante la partida: cualquier programa abierto guarda lo suyo mientras tanto)
function related(v, file, rootList, dir) {
  const low = path.resolve(String(file)).toLowerCase();
  if (dir && low.startsWith(path.resolve(String(dir)).toLowerCase() + path.sep)) return true;
  const root = (rootList || []).map(r => path.resolve(String(r))).filter(r => low.startsWith(r.toLowerCase() + path.sep)).sort((a, b) => b.length - a.length)[0];
  if (!root) return false;
  const parts = path.resolve(String(file)).slice(root.length + 1).split(path.sep), base = parts.pop();
  if (parts.some((n, i) => badDir(n) && !matchDir(v, n, i + 1))) return false;
  return parts.some((n, i) => matchDir(v, n, i + 1) > 0) || v.strong.has(norm(base.replace(EXT, '')));
}

// ---------- lo que hay en un archivo ----------
// Su texto y cómo está escrito: enc 'bytes' (ASCII, UTF-8 o ANSI: en latin1, que va y vuelve byte a byte), 'utf16le' o 'utf16be' (DARK SOULS III,
// ELDEN RING…; con su marca del principio). null: no es texto. encTxt: al revés, para escribirlo igual
function readTxt(buf) {
  if (!buf || buf.length < 2) return null;
  let enc = buf[0] === 0xff && buf[1] === 0xfe ? 'utf16le' : buf[0] === 0xfe && buf[1] === 0xff ? 'utf16be' : null;
  const head = buf.subarray(0, 4096);
  if (!enc) {
    // (UTF-16 sin marca: un cero de cada dos bytes, siempre en el mismo lado)
    let a = 0, b = 0; for (let i = 0; i + 1 < head.length; i += 2) { if (!head[i]) a++; if (!head[i + 1]) b++; }
    const h = head.length >> 1;
    if (b > h * 0.9 && a < h * 0.05) enc = 'utf16le'; else if (a > h * 0.9 && b < h * 0.05) enc = 'utf16be';
    else if (a || b) return null;
  }
  if (enc) {
    if (buf.length % 2) return null;
    const txt = enc === 'utf16le' ? buf.toString('utf16le') : Buffer.from(buf).swap16().toString('utf16le');
    return { txt, enc };
  }
  let ctl = 0; for (const b of head) if (b < 9 || (b > 13 && b < 32)) ctl++;
  return ctl > head.length * 0.02 ? null : { txt: buf.toString('latin1'), enc: 'bytes' };
}
const encTxt = (txt, enc) => enc === 'utf16le' ? Buffer.from(txt, 'utf16le') : enc === 'utf16be' ? Buffer.from(txt, 'utf16le').swap16() : Buffer.from(txt, 'latin1');
// Sus claves con su valor: { syn, name, val, sec } (syn, la sintaxis de lib/gamecfg.js «auto»)
function entries(txt, ext) {
  const out = [];
  let t = txt.replace(/^(\uFEFF|\xEF\xBB\xBF)/, '');
  const first = (t.match(/^\s*(\S)/) || [])[1] || '';
  // (un .ini también empieza por «[»: el de su primera sección, sola en su línea)
  if (/^\.json[5c]?$/i.test(ext) || first === '{' || (first === '[' && !/^\s*\[[^\]\r\n]*\][ \t]*(\r?\n|$)/.test(t))) {
    const json = gamecfg.auto.jsonGraphics(t);
    for (const [name,values] of json.fields) {
      if (/^(name|value|default_value|type|index|default_index)$/.test(name)) continue;
      for (const {v} of values) out.push({syn:'json',name,val:v});
    }
    t = json.text;
    for (const m of t.matchAll(/"([\w.-]{2,80})"\s*:\s*\{([^{}]{1,2048})\}/g)) {
      if (!/"(?:value|currentValue|currentIndex)"\s*:/i.test(m[2]) || /"(?:name|key|id)"\s*:/i.test(m[2])) continue;
      out.push({syn:'jobj',name:m[1],val:gamecfg.auto.get(t,'jobj|' + m[1])});
    }
    for (const m of t.matchAll(/"(?:name|key|id)"\s*:\s*"([^"\\\r\n]{1,80})"/gi)) out.push({ syn: 'jnv', name: m[1], val: gamecfg.auto.get(t, 'jnv|' + m[1]) });
  } else if (first === '<') {
    t = gamecfg.auto.xmlGraphics(t);
    for (const m of t.matchAll(/<(entry|option|setting|property)\s[^<>]*?\b(?:name|key|id)\s*=\s*"([\w.-]{1,80})"[^<>]*>([^<>]{1,80})<\/\1>/gi))
      out.push({syn:'xtext',name:m[2],val:m[3].trim()});
    for (const m of t.matchAll(/<setting\s[^<>]*?\bname\s*=\s*"([\w.-]{1,80})"[^<>]*>\s*<value>([^<>]{1,80})<\/value>\s*<\/setting>/gi))
      out.push({syn:'xsetting',name:m[1],val:m[2].trim()});
    for (const m of t.matchAll(/<([\w:.-]+)\s([^<>]*?)\/?>/g)) {
      const at = [...m[2].matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)].map(a => [a[1], a[2]]);
      const nm = at.find(a => /^(name|key|id)$/i.test(a[0])), vl = at.find(a => /^_?(value|val|select)$/i.test(a[0]));   // (_value / _select: Pearl Abyss)
      if (nm && vl) out.push({ syn: 'xnv', name: nm[1], val: vl[1] });
      else {
        // (<Clave value="valor" />: el nombre es el del elemento)
        if (vl && !nm) out.push({ syn: 'xev', name: m[1], val: vl[1] });
        for (const [k, v] of at) if (!/^(name|key|id|value|val|version|encoding|standalone|type|xmlns(:.*)?|xsi:.*)$/i.test(k)) out.push({ syn: 'xat', name: k, val: v });
      }
    }
    for (const m of t.matchAll(/<([\w.-]{1,80})(?:\s[^<>]*)?>([^<>\r\n]{0,120})<\/\1\s*>/g)) out.push({ syn: 'xel', name: m[1], val: m[2] });
  } else {
    let sec = '';
    const lua = /^\.lua$/i.test(ext) || /^\s*(local\s+\w+\s*=\s*)?\{|^\s*\w+\s*=\s*\{\s*$/m.test(t) && /,\s*$/m.test(t);
    // (Frostbite: «GstRender.FullscreenMode 1», sin comillas ni igual. Solo si el archivo es así: si no, cualquier frase valdría)
    const ls = t.split(/\r?\n|\r/).filter(x => x.trim()), PLAIN = /^[ \t]*([A-Za-z_][\w.]{2,79})[ \t]+([-\w.:]{1,60})[ \t]*$/, plain = ls.length >= 5 && ls.filter(x => PLAIN.test(x)).length > ls.length * 0.8;
    for (const line of gamecfg.auto.iniGraphics(t).split(/\r?\n|\r/)) {
      const s = line.match(/^\s*\[([^\]\r\n]{1,200})\]\s*$/); if (s) { sec = s[1]; continue; }
      // (12-12-2026: con su comentario detrás -«ShadowQuality=Original  ; Values: Low, Original, High, Ultra», God of War-: el valor es lo de antes)
      // (13-12-2026: Lua -«ShadowQuality = 3,», «["Quality"] = "High",»-, aparte: su coma y su comentario no son del valor)
      if (lua) { const l = line.match(/^[ \t]*(?:\[[ \t]*"?)?([A-Za-z_]\w{0,79})(?:"?[ \t]*\])?[ \t]*=[ \t]*"?([^",{}\r\n]*?)"?[ \t]*,?[ \t]*(?:--[^\r\n]*)?$/); if (l) { out.push({ syn: 'lua', name: l[1], val: l[2], sec }); continue; } }
      const token=gamecfg.auto.assignment(line,plain);
      if (token) { out.push({syn:token.syn,name:token.name,val:token.v,sec}); continue; }
      let m = line.match(/^[ \t]*["']?([A-Za-z_][\w.-]{1,79})["']?[ \t]*:[ \t]*["']?([-\w.%]{1,60})["']?,?[ \t]*$/);
      if (m) out.push({ syn: 'yml', name: m[1], val: m[2], sec });
    }
  }
  return out;
}
// (claves de gráficos: para puntuar y para el registro; sobre el nombre en minúsculas y sin signos)
const GFX = /resolution|vsync|verticalsync|shadow|texture|dlss|fsr|fidelityfx|xess|upscal|upsampl|fps|framerate|framelimit|framecap|quality|antialias|msaa|fxaa|smaa|taa|ssao|hbao|ambientocclusion|bloom|motionblur|depthoffield|reflection|foliage|vegetation|grass|lod|drawdistance|viewdistance|tessellation|anisotrop|texturefilter|fullscreen|windowmode|windowed|displaymode|refreshrate|hdr|raytrac|pathtrac|reflex|framegen|frameinterp|xefg|graphic|render|sharpen|particle|volumetric|lighting|globalillum|postprocess|gamma|brightness|detail|preset|effects|screenspace|terrain|cloud|fog|scaling|monitor/;
// (lo que no es de la partida: los menús, el juego en segundo plano, los vídeos…)
const NOT_G = /menu|background|inactive|idle|unfocus|focus|minimi|lobby|loading|cinematic|cutscene|benchmark|battery|lowpower|replay|photo|overlay|show|counter|debug|editor|server|stream|record|capture|^ui|ui$|hud/;
const isVs = kn => /vsync|verticalsync|waitforvblank|waitforvsync|waitvsync/.test(kn) && !/adaptive|half/.test(kn) && !NOT_G.test(kn);
const explicitLimit = kn => /^(?:max(?:imum)?fps|fpslimit|limitfps|fpscap|frameratecap|frameratelimit|maxframerate|tmaxfps)(?:value)?$/.test(kn);
const isLim = kn => /fps|framerate|framelimit|framecap|maxframes/.test(kn) && (/limit|cap|max|target|lock/.test(kn) || /^(fps|framerate)$/.test(kn)) && !NOT_G.test(kn)
  && !/min|enable|onoff|toggle|use|mode|smooth|physics|tick|anim|net|update|log|limiter$|type|vsync|refresh|drs|dynamic|dynres|resolution|adaptive|upscal|framegen|frameinterp/.test(kn);
// (12-12-2026: el interruptor de ese límite, cuando va aparte -«MaximumFPS_OnOff» y «MaximumFPS_Value»-: sin él encendido, el número no hace nada)
const BOOLW = /^(true|false|on|off|yes|no|enabled|disabled)$/i;
const isLimOn = (kn, v) => gamecfg.auto.isBool(v) && /fps|framerate|framelimit|framecap|maxframes/.test(kn) && /limit|cap|max|lock/.test(kn) && !NOT_G.test(kn) && (/enable|onoff|toggle|use|limited$|limiter$|limit(er)?on$|active/.test(kn) || BOOLW.test(v))
  && !/unlock|uncap|unlimit|uncapped|disable|^b?no|min|smooth|physics|tick|net|log|type|vsync|refresh|drs|dynamic|dynres|resolution|adaptive|value/.test(kn);
const isRes = kn => /(resolution|render|res|screen|internal|3d|image)(scale|scaling|percent|percentage|factor|multiplier|quality)|renderscale|resscale|screenpercentage|renderresolution(scale|percent|pct)?$|scale3d|3dscale|renderingscale|resolutionratio|renderratio/.test(kn)
  && !/ui|hud|font|text|menu|dynamic|min|max|auto|enable|mode|target|lod|shadow|texture|reflection|volumetric|cloud|fog|ssr|ssao|particle|water|foliage|grass|terrain|preset|type|method/.test(kn);
const upTech = kn => /dlss/.test(kn) ? 'dlss' : /fsr|fidelityfx/.test(kn) ? 'fsr' : /xess/.test(kn) ? 'xess' : null;
const isUpBool = kn => !!upTech(kn) && !/dlssg|dlssd|fg|fi(?:enabled|on)?$|frame|sharp|preset|quality|mode|ratio|reflex|denois|raytrac|dynamic|version|dlaa|latency|boost|override|availab|support|capab|native|aa$|rr$|^b?(has|can|disable|previous|last)/.test(kn) && !NOT_G.test(kn);
const upGate = kn => /^b?(?:(?:enable|use|allow)(?:upscal(?:e|er|ing)|upsampling|superresolution)|(?:upscal(?:e|er|ing)|upsampling|superresolution)enabled)$/.test(kn);
const isUpText = kn => /upscal|upsampl|superres|scalingmethod|scalingmode|scalingtech|scalingtype|antialiasing(mode|method|type|technique)?$|^aa(mode|method|type)?$|^antialias$|temporalupscal|reconstruction/.test(kn)
  && !/sharp|quality|preset|ratio|factor|scale$|percent|frame|fg|dynamic|^ui|hud|available|supported|detected|^last|^previous/.test(kn) && !NOT_G.test(kn);
// (el trazado de rayos: sus interruptores -RayTracing, bRayTracingEnabled, RTXGI, RTShadows…-; ni los de si la gráfica lo admite ni los
// de depurar)
// (los ajustes de calidad: de un grupo -sombras, efectos…- o el general; QW: sus valores con palabras; HEAVY: los que más pesan)
const QW = /^(very[ _-]?low|lowest|low|medium|mid|normal|high|very[ _-]?high|highest|ultra|epic|extreme|max(imum)?)$/i;
const HEAVY = /shadow|light|globalillum|reflect|volumetric|fog|cloud|effect|foliage|vegetation|grass|water|ambientocclusion|ssao|hbao/;
const isQual = kn => /quality|shadow|effect|light|reflect|volumetric|fog|cloud|foliage|vegetation|grass|water|shad(er|ing)|ambientocclusion|ssao|hbao|detail|terrain|particle|postprocess|globalillum|lod|preset|depthoffield|motionblur/.test(kn)
  && !/texture|upscal|dlss|fsr|xess|audio|sound|voice|video|stream|network|aniso/.test(kn) && !NOT_G.test(kn);
const isRt = kn => /raytrac|pathtrac|rtxgi|rtxdi|hardwarert|hwrt|lumenhardware|^rt(on|enabled|shadows?|reflections?|gi|ao|globalillumination|ambientocclusion)$/.test(kn)
  && !/denois|support|availab|capab|^b?has|^b?can|^b?is(supported|available)|debug/.test(kn) && !NOT_G.test(kn);   // (b: el prefijo de Unreal)
// (12-12-2026, el usuario: «el launcher tiene que cambiarlos él») el modo del escalado (con valores de nombre: Quality, Balanced,
// Performance…; lib/gamecfg.js modeFam) y la generación de fotogramas del propio juego (con sí / no), cada uno con el escalado de su nombre
// (upTech / fgTech; sin él, «any»)
// Solo controles de imagen existentes. No confundir "supportsRayTracing",
 // opciones del editor, menús, accesibilidad o telemetría con interruptores.
const effectTier = kn => {
  const name = kn.replace(/^b?(?:enable|use|allow)/, '').replace(/^b(?!loom)/,'');
  if (/^(?:screen(?:space)?reflections?|ssr|volumetric(?:fog|clouds?|lighting)|contactshadows?|hairworks|tessellation)(?:enabled|on)?$/.test(name)) return 1;
  if (/^(?:ssao|hbao|hbaoplus|ambientocclusion|dynamicshadows|softshadows|depthoffield|motionblur|bloom|lensflare|godrays|lightshafts)(?:enabled|on)?$/.test(name)) return 2;
  return 0;
};
const axis = /^(?:resolution(?:size)?|screenresolution|displayresolution|screen|display|video|res)(?:x|y|width|height)$/;
function dimensions(options) {
  for (const [k,v] of options) {
    const suffix = k.endsWith('width') ? 'width' : k.endsWith('x') ? 'x' : '';
    if (!suffix || !v) continue;
    const h = options.get(k.slice(0,-suffix.length) + (suffix === 'x' ? 'y' : 'height'));
    if (h && v.val >= 640 && h.val >= 360 && v.val / h.val >= 1 && v.val / h.val <= 4) return {w:v.key,h:h.key};
  }
}
const isUpMode = kn => /dlss|fsr|fidelityfx|xess|upscal|upsampl|superres/.test(kn) && /mode|quality|preset|level/.test(kn)
  && !/sharp|frame|fg|ray|denois|reflex|latency|dlssg|dlssd|texture|shadow|availab|support/.test(kn) && !NOT_G.test(kn);
const isFgBool = (kn,val) => /framegen|frameinterp|dlssf?g|fidelityfxfi|fsr(?:3[01]?|4)?f[ig]|xess[23]?fg|xefg|^b?(enable|use)?fg(enabled|on)?$/.test(kn)
  && !/support|availab|capab|^b?(has|can|disable|previous|last)|debug|ratio$|multi|version|count|quality|level|factor|latency|provider|type|method|override|allowtearing|fps|numframes|indicator|show|hud|warning|async|vsync|pacing|interpolatedonly/.test(kn) && !NOT_G.test(kn)
  && (!kn.includes('mode') || /^(true|false|enabled|disabled|on|off)$/i.test(String(val)));   // (ratio$: «framegeneRATIOn» sí)
const fgTech = kn => /dlss/.test(kn) ? 'dlssg' : /fsr|fidelityfx|amd/.test(kn) ? 'fsrfg' : /xess|xefg|intel/.test(kn) ? 'xefg' : 'any';
function fgChoice(value) {
  const name = kOf(String(value).split('::').pop()).replace(/framegeneration|frameinterpolation|framegen/g,'');
  if (/^(none|disabled|off)$/.test(name)) return 'off';
  if (/^(nvidia)?dlss(?:[34]\d?)?(?:g|fg)?$/.test(name)) return 'dlssg';
  if (/^(amd)?(?:fsr|fidelityfxsuperresolution)(?:[34]\d?)?(?:fg)?$/.test(name)) return 'fsrfg';
  if (/^(intel)?(?:xess[23]?(?:fg)?|xefg)$/.test(name)) return 'xefg';
  return null;
}
function choices(list, family) {
  const out = {};
  for (const value of list) {
    const key = family(value);
    if (key && !out[key]) out[key] = value;
  }
  return out;
}
const kOf = kn => String(kn).toLowerCase().replace(/[^a-z0-9]/g, '');
// Lo que dice un archivo: score (más, mejor), fields (lo que FPS objetivo sabe poner: { vs, lim, res: { key, frac }, up: { dlss, fsr, xess,
// text }, rt: [claves] }, con las claves «sintaxis|nombre»), keys (las de gráficos, «nombre=valor», para el registro) y unk (las que se
// ven pero no se saben poner). only: 'up' -solo el escalado y el trazado de rayos, el de los juegos de Unreal Engine-; sec: solo las de las
// secciones que casen
function analyzeText(txt, file, opt) {
  const o = opt || {}, ents = entries(txt, path.extname(file || '') || o.ext || '');
  const idOf = e => e.syn + '|' + (e.syn === 'ini' || e.syn === 'cfg' ? e.name.toLowerCase() : e.name);
  const qual = [];
  const cnt = new Map(); for (const e of ents) cnt.set(idOf(e), (cnt.get(idOf(e)) || 0) + 1);
  const seen = new Set(), gfx = [], unk = [], f = {}, up = {}, axes = new Map(); let limOn, dynamic, dynTarget;
  const one = k => { const l = gamecfg.auto.find(txt, k); return l.length === 1 && l[0].i >= 0; };
  for (const e of ents) {
    const id = idOf(e); if (seen.has(id)) continue; seen.add(id);
    if (o.sec && !o.sec.test(e.sec || '')) continue;
    const kn = kOf(e.name), k = e.syn + '|' + e.name, val = String(e.val == null ? '' : e.val).trim(), uniq = cnt.get(id) === 1 && e.val != null;
    if (GFX.test(kn)) gfx.push(e.name + '=' + (val.length > 24 ? val.slice(0, 24) + '…' : val) + (uniq ? '' : ' (repetida)'));
    if (!uniq) continue;

    // (la calidad gráfica con palabras: Low, Medium, High… qual, para quien sepa bajarla: lib/gamecfg.js)
    if (!gamecfg.auto.graphicsSection(e.sec)) continue;
    if (!NOT_G.test(kn)) {
      if (axis.test(kn) && /^\d{3,5}$/.test(val) && +val <= 16384 && one(k)) {
        axes.set(kn, axes.has(kn) ? null : {key:k,val:+val}); continue;
      }
      const tier = effectTier(kn);
      if (tier && gamecfg.auto.isBool(val) && one(k)) {
        (f.effects ||= []).push({key:k,tier}); continue;
      }
      if (/^(?:sg|gfx|graphics|render|video)?textures?quality(?:level)?$/.test(kn) &&
          (gamecfg.qRank(val) != null || /^[0-6]$/.test(val)) && one(k)) {
        if (!f.tex) f.tex = k;
        continue;
      }
      if (/^b?(?:enable|use)?(?:dynamicresolution(?:scaling)?|dynres|drs)(?:enabled)?$/.test(kn) && gamecfg.auto.isBool(val) && one(k)) {
        dynamic = dynamic === undefined ? k : null;
        continue;
      }
      if (/^(?:dynamicresolution(?:scaling)?|dynres|drs)(?:target(?:fps|framerate)|(?:fps|framerate)target)$/.test(kn) &&
          /^\d{2,3}(?:\.0+)?$/.test(val) && +val >= 20 && +val <= 500 && one(k)) {
        dynTarget = dynTarget === undefined ? k : null;
        continue;
      }
    }
    if (isQual(kn) && QW.test(val) && qual.length < 24 && one(k)) qual.push({ key: k, val, heavy: HEAVY.test(kn) });
    // (el trazado de rayos: solo los de sí / no -con un número, no se sabe qué es cada valor: al registro-; antes que lo demás: una
    // «RayTracingResolutionScale» no es la escala de resolución del juego)
    if (isRt(kn)) { if (gamecfg.auto.isBool(val)) { if (one(k) && (f.rt || []).length < 6) (f.rt = f.rt || []).push(k); } else unk.push(e.name + '=' + val); continue; }
    if (o.only !== 'up') {
      if (isVs(kn) && gamecfg.auto.isBool(val)) { if (!f.vs && one(k)) f.vs = k; continue; }
      if (isLimOn(kn, val)) { limOn = limOn === undefined && one(k) ? k : null; continue; }
      if (isLim(kn)) {
        if (/^\d+(\.\d+)?$/.test(val) && (+val >= 20 || (+val === 0 && explicitLimit(kn))) && +val <= 1000) { if (!f.lim && one(k)) { f.lim = k; if (explicitLimit(kn)) f.zeroLimit = true; } } else unk.push(e.name + '=' + val);
        continue;
      }
      if (isRes(kn) && /^\d+(\.\d+)?%?$/.test(val)) {
        const v = parseFloat(val), frac = !val.endsWith('%') && (val.includes('.') || v === 1 && /^(render|resolution|internalresolution)scale$/.test(kn)) && v >= 0.25 && v <= 2, pct = v >= 25 && v <= 200;
        if ((frac || pct) && !f.res && one(k)) f.res = { key: k, frac };
        continue;
      }
    }
    // (12-12-2026: dos del mismo -dos modos de FSR, dos interruptores de su generación-: no se sabe cuál lee el juego, ninguno)
    if (upGate(kn) && gamecfg.auto.isBool(val)) {
      up.enable = up.enable === undefined && one(k) ? k : null;
      continue;
    }
    const candidate = isUpText(kn) || isUpMode(kn) || /framegen|frameinterp/.test(kn);
    const opts = candidate && one(k) ? gamecfg.auto.find(txt,k)[0].opts : null;
    if (opts && !NOT_G.test(kn) && /^(?:b?use|currentselected|selected|graphics|video)?(?:framegen(?:eration)?|frameinterpolation)(?:technology|mode|method|type|provider|select)?$/.test(kn)) {
      const byName = choices(opts,fgChoice);
      if (Object.keys(byName).some(k=>k !== 'off')) {
        f.fgSelect = {key:k,choices:byName};
        continue;
      }
    }
    // Un selector de tecnología puede ofrecer Off, DLSS y FSR. En cambio
    // DLSSMode=Off es también el interruptor de ese reescalador.
    const named = upTech(kn);
    const namedMode = named ? /(?:mode|quality|preset|qualitylevel)$/.test(kn)
      : /(?:upscal(?:e|ing|er)|upsampling|superresolution)(?:quality(?:mode|level)?|preset)$/.test(kn);
    const optModes = opts?.some(gamecfg.auto.modeFam);
    const disabled = gamecfg.auto.upOff(val), initial = disabled || gamecfg.auto.upDefault(val);
    if (isUpMode(kn) && (opts ? optModes : gamecfg.auto.modeFam(val) || initial && namedMode)) {
      const w = named || 'any', m = up.mode ||= {};
      m[w] = m[w] === undefined && one(k) ? k : null;
      if (opts) (up.modeOptions ||= {})[k] = opts;
      if (named && (opts ? opts.some(gamecfg.auto.upOff) : /mode$/.test(kn) || disabled)) {
        (up.switches ||= {})[w] = opts?.find(gamecfg.auto.upOff) || (disabled ? val : 'Off');
      }
      continue;
    }
    if (isFgBool(kn,val) && gamecfg.auto.isBool(val)) { const w = fgTech(kn), m = f.fg = f.fg || {}; m[w] = m[w] === undefined && one(k) ? k : null; continue; }
    if (isUpBool(kn) && gamecfg.auto.isBool(val)) { const w = upTech(kn); if (up[w] === undefined) up[w] = one(k) ? k : null; else up[w] = null; continue; }
    if (isUpText(kn)) {
      if (gamecfg.auto.upFam(val) != null) {
        const rank = /upscal|upsampl|superres/.test(kn) ? 2 : 1;
        if (rank > (up.rank || 0) && one(k)) {
          up.rank = rank;
          up.text = k;
          delete up.choices;
          if (opts) up.choices = choices(opts,gamecfg.auto.upFam);
        } else if (up.rank === rank) up.text = null;
      } else if (/^-?\d+$/.test(val) || /upscal|superres/.test(kn)) unk.push(e.name + '=' + val);
    }
  }
  if (dynamic) f.dynamic = dynamic;
  if (dynamic && dynTarget) f.dynTarget = dynTarget;
  const size = dimensions(axes);
  if (size) f.size = size;
  for (const w of ['dlss', 'fsr', 'xess']) if (!up[w]) delete up[w];
  for (const o of [up.mode, f.fg]) if (o) for (const w of Object.keys(o)) if (!o[w]) delete o[w];
  if (up.mode && !Object.keys(up.mode).length) delete up.mode;
  delete up.rank;
  if (!up.text) { delete up.text; delete up.choices; }
  if (!up.enable || !(up.text || up.mode || up.dlss || up.xess || up.fsr)) delete up.enable;
  if (up.switches) {
    for (const w of Object.keys(up.switches)) if (!up.mode?.[w]) delete up.switches[w];
    if (!Object.keys(up.switches).length) delete up.switches;
  }
  if (f.fg && !Object.keys(f.fg).length) delete f.fg;
  // Sin la opción de apagado, un selector de proveedor sólo sirve si hay interruptor.
  if (f.fgSelect && !f.fgSelect.choices.off && !f.fg?.any) delete f.fgSelect;
  if (Object.keys(up).length) f.up = up;
  if (f.lim && limOn) f.limOn = limOn;
  // La calidad también es editable. Contarla antes de elegir entre varios archivos.
  for (const k of [f.lim,f.dynTarget,f.res?.key,f.size?.w,f.size?.h]) if (k) {
    const opts = gamecfg.auto.find(txt,k)[0]?.opts;
    if (opts) (f.options ||= {})[k] = opts;
  }
  const ql = gamecfg.qFind(txt, ents, o);
  if (ql) f.ql = ql;
  const nf = Object.keys(f).length, base = path.basename(String(file || ''));
  const score = gfx.length + 4 * nf + (ql ? Math.min(12, ql.keys.length * 2) : 0) + (CFG_NAME.test(base) ? 2 : 0) - (/default/i.test(base) ? 3 : 0);
  return { file, score, gfx: gfx.length, fields: f, keys: gfx.slice(0, 40), unk: unk.slice(0, 12), qual };
}
// (un archivo del disco: fuera los grandes y los binarios; opt.bin: de un binario, { file, bin: true })
async function analyze(file, opt) {
  let buf; try { const st = await fsp.stat(file); if (!st.isFile() || st.size > fileLimit(file) || st.size < 8) return null; buf = await fsp.readFile(file); } catch { return null; }
  const t = readTxt(buf);
  if (!t) return opt && opt.bin ? { file, bin: true, kind: 'file', fmt: 'bin', enc: null, score: 0, gfx: 0, fields: {}, keys: [], unk: [], qual: [] } : null;
  const r = Object.assign(analyzeText(t.txt, file, opt), { kind: 'file', enc: t.enc });
  r.fmt = { xnv: 'xml', xat: 'xml', xev: 'xml', xel: 'xml', json: 'json', jnv: 'json', jobj: 'json', xsetting: 'xml', xtext: 'xml', cfg: 'cfg', yml: 'yml', lua: 'lua' }[(entries(t.txt, path.extname(file))[0] || {}).syn] || 'ini';
  try { r.mt = (await fsp.stat(file)).mtimeMs; } catch {}
  return r;
}
// (¿vale? con algo que poner, 3 claves de gráficos; sin nada que poner, 5 -para el registro: lo que tiene ese juego-. strict: por fecha, una más)
// Un selector numérico o duplicado puede indicar FG, sin saber cómo activarlo.
function fgHints(keys) {
  const hints = new Set();
  for (const pair of keys || []) {
    const [key,value] = String(pair).split('='), kn = kOf(key);
    if (!isFgBool(kn,'on')) continue;
    const tech = fgTech(kn);
    hints.add(tech === 'any' ? fgTech(kOf(value || '')) : tech);
  }
  return [...hints];
}
function enough(r, strict) {
  if (!r) return false;
  if (!strict && (r.fields.fg || r.fields.lim || r.fields.res) && CFG_NAME.test(path.basename(r.file)) && (r.gfx >= 2 || /^(?:graphics?|video|render|gfx|display)(?:settings|options)?\./i.test(path.basename(r.file)))) return true;
  if (!strict && r.fields.ql && CFG_NAME.test(path.basename(r.file)) &&
      (r.fields.ql.keys.length >= 2 || r.gfx >= 2 ||
       /^(graphics?|video|render|gfx)(settings|options)?\./i.test(path.basename(r.file)))) return true;
  return r.gfx >= (strict ? 4 : 3) && (Object.keys(r.fields).length >= 1 || r.gfx >= (strict ? 6 : 5));
}
const better = (a, b) => !b || a.score > b.score || (a.score === b.score && (a.mt || 0) > (b.mt || 0));

// Los archivos de ajustes de una carpeta (por niveles, sin pasarse): [{ p, mt }]
async function listCfg(dir, o) {
  const out = []; let nd = 0, level = [dir];
  for (let depth = 0; depth <= o.depth && level.length; depth++) {
    const next = [];
    for (const d of level) {
      if (++nd > o.maxDirs || out.length >= o.maxFiles || Date.now() > o.dl) return out;
      let ents; try { ents = await fsp.readdir(d, { withFileTypes: true }); } catch { continue; }
      for (const e of ents) {
        if (e.isDirectory()) { if (!badDir(e.name)) next.push(path.join(d, e.name)); continue; }
        if (!e.isFile() || !EXT.test(e.name) || badFile(e.name) || (o.named && !CFG_NAME.test(e.name))) continue;
        out.push({ p: path.join(d, e.name) });
        if (out.length >= o.maxFiles) return out;
      }
    }
    level = next;
  }
  return out;
}
async function bestOf(files, dl, strict, enc) {
  let best = null;
  for (const f of files.slice(0, 60)) {
    if (Date.now() > dl + 1500) break;
    const r = await analyze(f.p);
    if (r && r.enc !== 'bytes' && !enc) continue;
    if (enough(r, strict) && better(r, best)) best = r;
  }
  return best;
}

// ---------- quién es el juego ----------
// (el nombre de una empresa, con y sin lo de sociedad: «FromSoftware, Inc.» → fromsoftware; «Bandai Namco Entertainment» → bandainamco)
const CO_TAIL = /^(inc|ltd|llc|co|corp|corporation|company|gmbh|sa|srl|sro|ab|oy|as|bv|plc|limited|entertainment|interactive|studios?|games?|software|digital|publishing|productions?|group|the)$/;
function coNames(list) {
  const out = new Set();
  for (const c of list || []) {
    const w = tWords(String(c).replace(/\(.*?\)/g, '')); if (!w.length) continue;
    out.add(w.join('')); while (w.length > 1 && CO_TAIL.test(w[w.length - 1])) { w.pop(); out.add(w.join('')); }
  }
  // (las de las tiendas, los motores y las gráficas no: en su carpeta hay de todo)
  return new Set([...out].filter(x => x.length >= 2 && !STOP.has(x) && !CO_TAIL.test(x) && !/^(microsoft|valve|epic|unity|unreal|steam|google|nvidia|amd|intel|apple|discord|windows|xbox|local|data|user)/.test(x)));
}
// (las iniciales con sus números: «Persona 3 Reload» → p3r, «Life is Strange 2» → lis2; solo valen dentro de la carpeta de su estudio o editora)
function acrs(title) {
  const out = new Set();
  for (const t of [title, String(title || '').split(/\s*[:–—|]\s*|\s+-\s+/)[0]]) {
    const w = tWords(t); while (w.length > 1 && EDITION.has(w[w.length - 1])) w.pop();
    for (const l of [w, w.filter(x => !STOP.has(x))]) { const a = l.map(x => /^\d+$/.test(x) ? x : x[0]).join(''); if (l.length >= 2 && a.length >= 2 && a.length <= 8) out.add(a); }
  }
  return out;
}
// ¿La carpeta es de otro juego? Lo dice Steam de los de la cuenta (cfgsitios.games): otro guarda ahí y este no; o, en las dudosas, hay otro
// que se llama exactamente así. El mismo juego comprado en otra tienda no es otro
const baseT = t => { const w = tWords(t); while (w.length > 1 && EDITION.has(w[w.length - 1])) w.pop(); return w.join(''); };
async function claimer(g, w, o) {
  const l = await sitios.games(o).catch(() => []); if (!l.length) return () => null;
  const id = g && g.store === 'steam' ? String(g.id) : null, has = !!id && l.some(x => x.id === id && x.dirs.length), me = baseT(g && g.title), mine = [], oth = [], names = new Map();
  for (const x of l) {
    const own = x.id === id || (!has && baseT(x.name) === me), nm = norm(x.name);
    if (!own && !names.has(nm)) names.set(nm, x.name);
    // (hasta la carpeta de la cuenta; si solo queda la raíz -o la del estudio, con todos sus juegos dentro-, no dice nada)
    for (const d of x.dirs) { const st = d.parts.indexOf('*'), l2 = st < 0 ? d.parts : d.parts.slice(0, st); if (w.bases[d.root] && l2.length && !(st >= 0 && st < d.parts.length - 1)) (own ? mine : oth).push({ p: path.join(w.bases[d.root], ...l2).toLowerCase(), n: x.name }); }
  }
  const rel = (a, b) => a === b || a.startsWith(b + path.sep) || b.startsWith(a + path.sep);
  return (dir, weak) => {
    const p = dir.toLowerCase(); if (mine.some(x => rel(x.p, p))) return null;
    const c = oth.find(x => rel(x.p, p)); if (c) return c.n;
    return weak ? names.get(norm(path.basename(dir))) || null : null;
  };
}
const whoC = new Map();
async function who(g, o) {
  const ck = [g && g.store, g && g.id, g && g.title, o.dir, (o.exes || []).join('|'), (o.roots || []).join('|'), o.steam, (o.companies || []).join('|')].join('\n'), c = whoC.get(ck);
  if (c && Date.now() - c.at < 60e3) return c.p;
  const p = (async () => {
    const rs = o.roots || await roots(), find = rx => rs.find(x => rx.test(x));
    // (en las pruebas, las carpetas de Windows son las que se dan: Documentos, Saved Games, Local, LocalLow, Roaming)
    const home = rs[0] ? path.dirname(rs[0]) : os.homedir();
    const b = o.roots ? {
      home, docs:rs[0], saved:rs[1] || path.join(home,'Saved Games'),
      local:find(/\\local$/i) || rs[2] || path.join(home,'Local'),
      low:find(/\\locallow$/i) || rs[3] || path.join(home,'LocalLow'),
      roaming:find(/\\roaming$/i) || rs[4] || path.join(home,'Roaming'),
      pdata:path.join(home,'ProgramData')
    } : sitios.bases(rs[0],rs[1]);
    const a = await sitios.about(g, { exes: o.exes, dir: o.dir, steam: o.steam, bases: b });
    const exes = [...(o.exes || []), ...a.exes], v = variants(g && g.title, exes, o.dir);
    for (const n of a.names) for (const x of variants(n, [], null).strong) v.strong.add(x);
    for (const x of v.strong) v.weak.delete(x);
    return Object.assign(a, { g, v, exes, cos: coNames([...a.companies, ...(o.companies || [])]), acr: acrs((g && g.title) || ''), rs });
  })();
  whoC.set(ck, { at: Date.now(), p }); if (whoC.size > 40) whoC.delete(whoC.keys().next().value);
  return p;
}

// ---------- las carpetas que son suyas ----------
const BOX = /^(my ?games|games|app_userdata|steam|\d{6,})$/i;   // (cajones: dentro van carpetas de juegos)
// → [{ dir, why, rel }], de más a menos segura. Las de su tienda y su motor ya vienen en w.places; aquí, las que se llaman como él
// Un único índice de carpetas por cambio global. Solo sirve como filtro
// de trabajo. La asociación con el juego se valida de nuevo con locate().
function installedProbe() {
  let index;
  async function folders() {
    const rs=await roots();
    const groups=await Promise.all(rs.filter(Boolean).flatMap(d=>[d,path.join(d,'My Games')]).map(subdirs));
    const out=new Set();
    for(const dir of groups.flat()) if (!badDir(dir)) out.add(norm(dir));
    return out;
  }
  return async (g,dir)=>{
    const dirs=await (index ||= folders());
    const names=variants(g.title,[g.launch?.exe].filter(Boolean),dir);
    for(const v of names.strong) if(dirs.has(v)) return true;
    if(!dir) return false;
    const entries=await fsp.readdir(dir,{withFileTypes:true}).catch(()=>[]);
    return entries.some(e=>e.isFile() && EXT.test(e.name) && !badFile(e.name) &&
      /^(?:gameusersettings|(?:graphics?|video|render|display|gfx)(?:[_-]?(?:settings|config|options))?|settings|user)\./i.test(e.name) ||
      e.isDirectory() && /^(?:settings|config|saved)$/i.test(e.name));
  };
}
async function placesOf(w, o, dl) {
  const out = [...w.places], skip = (o.skip || []).filter(Boolean).map(x => path.resolve(x).toLowerCase());
  const skipped = p => skip.some(s => p.toLowerCase() === s || p.toLowerCase().startsWith(s + path.sep));
  const add = (dir, why, rel, how) => { const i = out.findIndex(x => x.dir.toLowerCase() === dir.toLowerCase()); if (skipped(dir)) return; if (i < 0) out.push({ dir, why, rel, how }); else if (!out[i].how) out[i].how = how; };
  const isCo = n => w.cos.has(norm(n)) || [...coNames([n])].some(x => x.length >= 4 && w.cos.has(x));
  // Primero todas las coincidencias directas. Un AppData con cientos de
  // carpetas no debe agotar el tiempo antes de llegar al último disco.
  const tops = await Promise.all(w.rs.map(async r=>({r,dirs:await subdirs(r)})));
  for (const {r,dirs} of tops) for (const d of dirs) {
    if(matchDir(w.v,d,1)===2) add(path.join(r,d),'se llama como el juego',90,'fuerte: '+d);
  }
  for (const {r,dirs} of tops) {
    for (const d1 of dirs) {
      if (o.localOnly && !BOX.test(d1) && !isCo(d1)) continue;
      if (Date.now() > dl) break;
      const p1 = path.join(r, d1), m1 = matchDir(w.v, d1, 1);
      if (m1 === 2) continue;
      if (m1 === 1) { add(p1, 'se llama como el juego, sin el subtítulo', 45, 'débil: ' + d1); continue; }
      const co = isCo(d1), box = BOX.test(d1);
      if (badDir(d1) && !co && !box) continue;
      for (const d2 of await subdirs(p1)) {
        const p2 = path.join(p1, d2), m2 = matchDir(w.v, d2, 2);
        if (m2 === 2) { add(p2, 'se llama como el juego', 90, 'fuerte: ' + d2); continue; }
        if (co && w.acr.has(d2.toLowerCase())) { add(p2, 'las iniciales del juego, en la carpeta de «' + d1 + '»', 80, 'iniciales: ' + d1 + '\\' + d2); continue; }
        if (m2 === 1) { add(p2, 'se llama como el juego, sin el subtítulo o con sus iniciales', 45, 'débil: ' + d2); continue; }
        // (un nivel más, solo en los cajones y en las carpetas de su estudio: «my games\runic games\torchlight 2», «SEGA\Steam\P5S»)
        const co2 = co || isCo(d2); if (!(co2 || (box && BOX.test(d2)))) continue;
        for (const d3 of await subdirs(p2)) {
          const m3 = matchDir(w.v, d3, 3), p3 = path.join(p2, d3);
          if (m3 === 2) add(p3, 'se llama como el juego', 90, 'fuerte: ' + d3);
          else if (co2 && w.acr.has(d3.toLowerCase())) add(p3, 'las iniciales del juego, en la carpeta de su estudio', 80, 'iniciales: ' + d2 + '\\' + d3);
        }
      }
    }
  }
  // (fuera de las de siempre -la del usuario, Documentos públicos, ProgramData-: solo con su nombre entero)
  if (!o.roots && !o.localOnly) for (const r of [w.bases.home, path.join(process.env.PUBLIC || 'C:\\Users\\Public', 'Documents'), w.bases.pdata]) {
    for (const d1 of await subdirs(r)) if (Date.now() < dl && !badDir(d1) && matchDir(w.v, d1, 1) === 2) add(path.join(r, d1), 'se llama como el juego', 80, 'fuerte: ' + d1);
  }
  const of = out.some(x => x.how) ? await claimer(w.g, w, o) : null;
  return out.filter(x => !(x.how && x.rel <= 90 && of(x.dir, x.rel < 75))).sort((a, b) => b.rel - a.rel);
}

// ---------- sus archivos ----------
// Nombres que casi siempre son los ajustes (5), con pinta de ajustes (3) o de otra cosa (1). En una carpeta suya vale cualquier extensión menos
// las de imagen, sonido, vídeo y programas; con una rara o sin ninguna, solo si el nombre lo dice
const TOP = /^(game_?user_?settings\.ini|graphics_?configs?\.(xml|ini)|user_?settings\.(json|config|ini|xml)|(dx12)?user\.settings|attributes\.xml|settings\.(xml|json|ini|txt|cfg)|system\.xml|(local_)?config\.(ini|json|xml)|profsave(_profile)?|userconfigselections|graphics?_?(settings|options)?\.\w{2,6}|renderer\.ini|\w*prefs\.(ini|txt)|cs2_video\.txt|video_?(config|settings)?\.(txt|cfg|ini|xml)|\w*config\.(local|cfg)|options\.(txt|ini|json|xml)|gamerprofile\.xml|engine_?settings\.ini|\w+_config\.ini|\w*(config|settings|options|prefs)\.lua)$/i;
const NAME3 = /setting|config|cfg|option|pref|graphic|video|display|gfx|render|quality|engine|profsave|gamerprofile|usersel/i;
const BADX = /\.(png|jpe?g|bmp|dds|tga|webp|gif|ico|mp4|bik|bk2|webm|usm|wem|bnk|pck|ogg|wav|mp3|fsb|bank|dll|exe|pdb|pak|ucas|utoc|rpf|forge|zip|7z|rar|gz|log|dmp|mdmp|ttf|otf|db|sqlite|ldb|lock|py|js|html?|css|cst_bak|bak\w*|old|orig|tmp|nuevo|vdf|acf|sig|cat|sys|bat|cmd|lnk|url|pdf|rtf|md)$/i;
const nameRank = n => TOP.test(n) ? 5 : NAME3.test(n) ? 3 : 1;
const SAVEDIR = /^(saves?|save[ _-]?(games?|data)|saved ?games?|replays?|slots?)$/i;
// (en su carpeta no hace falta huir de «steam», «user» o «saves»: son suyas. Las de guardado, al final)
const badIn = n => /cache|shader|crash|dump|^logs?$|screenshot|replay|photo|movie|video$|sound|audio|music|locali[sz]ation|textures?|models?|meshes|maps|levels|scripts?|behaviou?r|paks?$|^content$|redist|directx|dotnet|plugins?|mods?$|backup|webview|ebwebview|thumbnails?|telemetry|analytics|node_modules|^engine$/i.test(n) || n[0] === '.';
async function ownFiles(dir, o) {
  const out = []; let nd = 0, level = [dir];
  for (let depth = 0; depth <= o.depth && level.length; depth++) {
    const next = [], last = [];
    for (const d of level) {
      if (++nd > o.maxDirs || out.length >= 400 || Date.now() > o.dl) break;
      let ents; try { ents = await fsp.readdir(d, { withFileTypes: true }); } catch { continue; }
      const few = ents.length <= 400;
      for (const e of ents) {
        if (e.isDirectory()) { if (!badIn(e.name)) (SAVEDIR.test(e.name) ? last : next).push(path.join(d, e.name)); continue; }
        if (!e.isFile() || BADX.test(e.name) || badFile(e.name)) continue;
        const rk = nameRank(e.name), ext = EXT.test(e.name);
        if ((o.named || !few ? !CFG_NAME.test(e.name) && rk < 3 : false) || (!ext && rk < 3)) continue;
        out.push({ p: path.join(d, e.name), rk: rk - (/default|template|preset|benchmark/i.test(e.name) ? 2 : 0), depth });
      }
    }
    level = next.concat(last);
  }
  return out.sort((a, b) => b.rk - a.rk || a.depth - b.depth);
}

// ---------- el registro ----------
// HKCU\Software\<empresa>\<juego>: ahí tienen sus ajustes gráficos los juegos de Unity (PlayerPrefs) y muchas versiones de PC de juegos de
// PlayStation. Solo lectura: lo que se ponga lo escribe lib/gamecfg.js
let regOver = null;   // (pruebas: async (args) → texto)
const regQ = args => regOver ? regOver(args) : new Promise(r => execFile('reg', ['query', ...args], { windowsHide: true, timeout: 8000, maxBuffer: 4 << 20, encoding: 'buffer' }, (e, out) => r(e ? '' : Buffer.from(out || '').toString('latin1'))));
const REG_BAD = /^(microsoft|classes|policies|wow6432node|registeredapplications|appdatalow|google|nvidia corporation|amd|ati|intel|realtek|mozilla|python|node\.js|adobe|discord|unwinder|qtproject|bravesoftware|opera software|vivaldi|chromium|odbc|netscape|7-zip|winrar|winrar sfx)$/i;
const subkeys = (out, key) => String(out).split(/\r?\n/).map(l => l.trim()).filter(l => l.toLowerCase().startsWith('hkey_') && l.split('\\').length > key.split('\\').length).map(l => l.split('\\').pop());
// (los valores de una clave y las que cuelgan de ella: Map clave → { nombre: { type, val } })
function regVals(out) {
  const m = new Map(); let cur = null;
  for (const l of String(out).split(/\r?\n/)) {
    if (/^HKEY_/i.test(l)) { cur = l.trim().replace(/^HKEY_CURRENT_USER/i, 'HKCU'); continue; }
    const x = l.match(/^ {4}(.+?) {4}(REG_\w+)(?: {4}(.*))?$/); if (!cur || !x) continue;
    if (!m.has(cur)) m.set(cur, Object.create(null));
    m.get(cur)[x[1]] = { type: x[2], val: x[2] === 'REG_DWORD' ? String(parseInt(x[3] || '0', 16)) : x[3] || '' };
  }
  return m;
}
function analyzeReg(key, vals) {
  const f = {}, up = {}, gfx = [], unk = [], qual = []; let uq = false, limOn;
  for (const [n, { type, val }] of Object.entries(vals)) {
    // (Unity: «UnityGraphicsQuality_h1669003810», con su huella detrás)
    const nm = n.replace(/_h\d{6,}$/, ''), kn = kOf(nm), k = 'reg|' + n, bin = type === 'REG_BINARY' && /^([0-9A-F]{2})+$/i.test(val) ? Buffer.from(val, 'hex').toString('latin1').replace(/\0+$/, '') : null;
    if (nm === 'UnityGraphicsQuality') uq = true;
    if (!GFX.test(kn)) { if (bin && /^\s*\{/.test(bin)) { const c = entries(bin, '.json').filter(e => GFX.test(kOf(e.name))); if (c.length >= 3) { gfx.push(...c.slice(0, 20).map(e => nm + '.' + e.name + '=' + e.val)); unk.push(nm + ' (JSON)'); } } continue; }
    const v = bin != null ? bin : val; gfx.push(nm + '=' + String(v).slice(0, 24));
    if (type !== 'REG_DWORD') { if (!/REG_BINARY/.test(type) || bin) unk.push(nm + '=' + String(v).slice(0, 24)); continue; }
    const b01 = v === '0' || v === '1';
    if (isVs(kn) && b01) { if (!f.vs) f.vs = k; }
    else if (isLimOn(kn, v)) limOn = limOn === undefined ? k : null;
    else if (isLim(kn) && (+v >= 20 || (+v === 0 && explicitLimit(kn))) && +v <= 1000) { if (!f.lim) { f.lim = k; if (explicitLimit(kn)) f.zeroLimit = true; } }
    else if (isRes(kn) && +v >= 25 && +v <= 200) { if (!f.res) f.res = { key: k, frac: false }; }
    else if (isRt(kn) && b01) (f.rt = f.rt || []).push(k);
    else if (isFgBool(kn) && b01) { const w = fgTech(kn); (f.fg = f.fg || {})[w] = k; }
    else if (isUpBool(kn) && b01) up[upTech(kn)] = k;
    else { unk.push(nm + '=' + v); if (isQual(kn)) qual.push({ key: k, val: v, heavy: HEAVY.test(kn) }); }
  }
  if (Object.keys(up).length) f.up = up;
  if (f.lim && limOn) f.limOn = limOn;
  const nf = Object.keys(f).length;
  return { kind: 'reg', file: key, fmt: 'reg', enc: null, fields: f, vals, keys: gfx.slice(0, 40), unk: unk.slice(0, 20), qual, gfx: gfx.length, score: gfx.length + 4 * nf + (/graphic|video|display|setting/i.test(key.split('\\').pop()) ? 2 : 0), uq };
}
async function regFind(w, dl) {
  const R = 'HKCU\\Software', out = [], keys = [];
  const isCo = k => [...coNames([k])].some(x => w.cos.has(x)), l1 = subkeys(await regQ([R]), 'HKEY_CURRENT_USER\\Software').filter(k => !REG_BAD.test(k)), rest = [];
  for (const k1 of l1) if (matchDir(w.v, k1, 1) === 2) keys.push({ k: R + '\\' + k1, rel: 90, why: 'se llama como el juego' }); else rest.push(k1);
  // (la de su estudio, la primera; las demás, de seis en seis: cada una es un reg.exe)
  rest.sort((a, b) => isCo(b) - isCo(a));
  for (let i = 0; i < rest.length && Date.now() < dl; i += 6) await Promise.all(rest.slice(i, i + 6).map(async k1 => {
    const co = isCo(k1);
    for (const k2 of subkeys(await regQ([R + '\\' + k1]), 'HKEY_CURRENT_USER\\Software\\' + k1)) {
      const m2 = matchDir(w.v, k2, 2);
      if (m2 === 2 || (co && m2 === 1)) keys.push({ k: R + '\\' + k1 + '\\' + k2, rel: m2 === 2 ? 92 : 75, why: co ? 'la clave del juego, en la de su estudio («' + k1 + '»)' : 'se llama como el juego' });
      else if (co && w.acr.has(k2.toLowerCase())) keys.push({ k: R + '\\' + k1 + '\\' + k2, rel: 78, why: 'las iniciales del juego, en la clave de su estudio' });
    }
  }));
  for (const u of w.unity || []) { const k = R + '\\' + u.company + '\\' + u.product; if (!keys.some(x => x.k.toLowerCase() === k.toLowerCase())) keys.push({ k, rel: 98, why: 'los ajustes de Unity de ese juego' }); }
  for (const k of w.pgReg || []) if (!keys.some(x => x.k.toLowerCase() === k.toLowerCase())) keys.push({ k, rel: 97, why: 'PCGamingWiki dice que guarda ahí sus ajustes' });
  keys.sort((a, b) => b.rel - a.rel);
  for (const x of keys.slice(0, 5)) for (const [k, vals] of regVals(await regQ([x.k, '/s']))) { const r = analyzeReg(k, vals); if (r.gfx >= 3) out.push(Object.assign(r, { rel: x.rel, why: x.why })); }
  return out;
}

// ---------- 1. antes de abrirlo ----------
// Todo lo que se encuentra de ese juego, de mejor a peor: { best, all, none, engine, places } (ver más arriba y lib/gamecfg.js)
// g: { title, store, id }; o = { exes, dir: la carpeta del juego, skip: [carpetas que no], ms: tope de tiempo, roots, steam: (pruebas) }
// Hay motores que guardan los efectos en graphics.ini y la pantalla en display.ini.
// Emparejar solo dos archivos inequívocos del mismo perfil, nunca copias de otra tienda.
const pairKind = file => {
  const m = path.basename(file).match(/^(graphics?|gfx|render|video|display)(?:[ _-]?(?:settings|options))?\.(?:ini|xml|json|cfg|toml)$/i);
  return m ? /^(video|display)$/i.test(m[1]) ? 'display' : 'graphics' : null;
};
function companion(main, other) {
  if (!main?.fields || !other?.fields || !pairKind(main.file) || !pairKind(other.file) ||
      pairKind(main.file) === pairKind(other.file) ||
      path.dirname(main.file).toLowerCase() !== path.dirname(other.file).toLowerCase()) return null;
  const fields = {};
  for (const k of ['lim','vs','size','res','dynamic','rt','ql','effects','tex']) {
    if (!main.fields[k] && other.fields[k]) fields[k] = other.fields[k];
  }
  if (fields.dynamic && other.fields.dynTarget) fields.dynTarget = other.fields.dynTarget;
  if (fields.lim) for (const k of ['zeroLimit','limOn']) if (other.fields[k]) fields[k] = other.fields[k];
  if (Object.keys(fields).length && other.fields.options) fields.options = other.fields.options;
  return Object.keys(fields).length ? {file:other.file,fields} : null;
}
async function pairFiles(best, all, dir) {
  const ok = x => x.write && x.kind === 'file' && !x.ue && pairKind(x.file) &&
    ((!x.cloud && x.rel >= 75) || (dir && path.resolve(dir).toLowerCase() === path.dirname(x.file).toLowerCase()));
  if (!best || !ok(best)) return best;
  const group = all.filter(x => ok(x) && path.dirname(x.file).toLowerCase() === path.dirname(best.file).toLowerCase());
  if (group.length !== 2 || pairKind(group[0].file) === pairKind(group[1].file)) return best;
  for (const r of group) if (!(await fsp.lstat(r.file).catch(()=>null))?.isFile()) return best;
  // El selector de generación y el escalado se verifican en el archivo principal.
  const tech = f => !!(f.up || f.fg || f.fgSelect);
  if (group.every(r=>tech(r.fields))) return best;
  const main = group.find(r=>tech(r.fields)) || group.find(r=>pairKind(r.file) === 'graphics');
  const second = companion(main,group.find(x=>x !== main));
  if (!second) return best;
  main.second = second;
  return main;
}
const NOTE_BIN = 'sus ajustes están en un archivo binario o cifrado: no se pueden cambiar desde fuera';
async function locate(g, o) {
  o = o || {};
  const dl = Date.now() + (o.ms || 3500), w = await who(g || {}, o);
  const places = (await placesOf(w, o, dl)).slice(0, 14), seen = new Set(), all = [], bins = [];
  const look = async (dir, p, opt) => {
    for (const f of (await ownFiles(dir, Object.assign({ depth: 5, maxDirs: 160, dl }, opt))).slice(0, 60)) {
      const low = f.p.toLowerCase(); if (seen.has(low)) continue; seen.add(low);
      if (Date.now() > dl + 1500) break;
      const r = await analyze(f.p, { bin: f.rk >= 3 }); if (!r) continue;
      if (r.bin) { if (f.rk >= 5 || p.rel >= 75 && /graphic|video|setting|option/i.test(path.basename(f.p))) bins.push(Object.assign(r, { rel: p.rel, why: p.why, write: false, note: NOTE_BIN })); continue; }
      Object.assign(r, { rel: p.rel, why: p.why, how: p.how || p.why, place: dir, rk: f.rk, cloud: !!p.named && p.rel < 100 });
      const m = r.file.match(/\\([^\\]+)\\Saved\\Config\\[^\\]+\\GameUserSettings\.ini$/i); if (m) { r.ue = m[1]; r.ueFile = r.file; }
      const small = (p.rel >= 75 || (o.dir && path.resolve(o.dir).toLowerCase() === path.dirname(f.p).toLowerCase())) &&
        (pairKind(f.p) || /^(?:graphics?|video|render|gfx|display)(?:settings|options)?\./i.test(path.basename(f.p))) &&
        (r.fields.res || r.fields.lim || r.fields.up || r.fields.ql || r.fields.fg || r.fields.vs || r.fields.effects || r.fields.dynTarget || r.fields.size || r.fields.tex || r.fields.rt || r.fields.fgSelect);
      if (small || enough(r) || (f.rk >= 5 && r.gfx >= 3)) all.push(r);
    }
  };
  const skip = (o.skip || []).filter(Boolean).map(x => path.resolve(x).toLowerCase()), no = d => skip.some(s => d.toLowerCase() === s || d.toLowerCase().startsWith(s + path.sep));
  // (13-12-2026) lo que dice PCGamingWiki de ese juego (lib/pcgw.js, lo guardado: sin esperar a la red): su archivo o su carpeta, lo primero
  if (o.pendingPaths && !places.some(p=>p.rel>=90 && !p.named) && Date.now()<dl) {
    let timer;
    try { await Promise.race([o.pendingPaths,new Promise(resolve=>{timer=setTimeout(resolve,Math.min(1800,Math.max(0,dl-Date.now()-600)));})]); }
    finally { clearTimeout(timer); }
  }
  const pg = o.pcgw === false ? { list: [] } : await pcgwOf(g, o, w).catch(() => ({ list: [] }));
  const PGW = 'PCGamingWiki dice que guarda ahí sus ajustes';
  for (const x of pg.list) {
    if (x.kind !== 'path' || no(x.p)) continue;
    if (x.file) {
      const low = x.p.toLowerCase(); if (seen.has(low)) continue; seen.add(low);
      const r = await analyze(x.p, { bin: true }); if (!r) continue;
      if (r.bin) { bins.push(Object.assign(r, { rel: 99, why: PGW, write: false, note: NOTE_BIN })); continue; }
      Object.assign(r, { rel: 99, why: PGW, how: 'PCGamingWiki: ' + path.basename(x.p), place: path.dirname(x.p), rk: 5, pcgw: true });
      if (r.gfx >= 2 || Object.keys(r.fields).length) all.push(r);
    } else if (!places.some(p => p.dir.toLowerCase() === x.p.toLowerCase())) places.unshift({ dir: x.p, why: PGW, rel: 99, how: 'PCGamingWiki' });
  }
  // (con alguna segura, las dudosas -sin subtítulo, iniciales sueltas- no se miran: podrían ser de otro juego de la serie)
  const sure = places.some(p => p.rel >= 75 && !p.named);
  for (const p of places) if (p.rel >= 75 || !sure) await look(p.dir, p, p.named ? { named: true } : null);
  if (o.dir && !no(o.dir)) await look(o.dir, { rel: 70, why: 'está en la carpeta del juego', how: 'carpeta del juego' }, { depth: 4, maxDirs: 300, named: true });
  if (o.reg !== false) for (const r of await regFind(Object.assign({}, w, { pgReg: pg.list.filter(x => x.kind === 'reg').map(x => x.key) }), dl + 1000).catch(() => [])) all.push(Object.assign(r, { how: 'registro: ' + r.file.split('\\').slice(2).join('\\') }));
  for (const r of all) {
    const n = Object.keys(r.fields).length;
    r.write = !!(n || r.qual && r.qual.length || r.ue || r.uq);
    if (!r.write) r.note = 'se sabe dónde están sus ajustes, pero no tienen nada que FPS objetivo sepa poner sin conocer el juego';
    if (r.kind === 'file') try { await fsp.access(r.file, fs.constants.W_OK); } catch { r.write = false; r.note = 'sus ajustes son de solo lectura'; }
    // (lo seguro que es que es suyo pesa; en la carpeta del juego, uno que no ha cambiado desde que se instaló puede ser el de serie)
    r.rank = (n ? 100 : (r.qual || []).length ? 60 : 0) + r.score + r.rel / 4 + (r.rk || 0) * 3 - (r.cloud ? 60 : 0);   // (la copia de la nube, detrás del que usa el juego)
  }
  all.sort((a, b) => Number(b.write) - Number(a.write) || b.rank - a.rank || (b.mt || 0) - (a.mt || 0));
  // (el mismo archivo en dos sitios -el perfil «default» y el suyo, Windows y WinGDK-: el último que se ha guardado)
  let best = all[0] || null;
  if (best && best.kind === 'file') { const bn = path.basename(best.file).toLowerCase(); for (const r of all) if (r.kind === 'file' && r.write === best.write && path.basename(r.file).toLowerCase() === bn && r.rel >= best.rel - 10 && r.rank > best.rank * 0.6 && (r.mt || 0) > (best.mt || 0)) best = r; }
  best = await pairFiles(best,all,o.dir);
  if (best && all[0] !== best) { all.splice(all.indexOf(best), 1); all.unshift(best); }
  let none; if (!best) none = bins.length ? NOTE_BIN + ' (' + path.basename(bins[0].file) + ')' : sure ? 'su carpeta está, pero aún no ha guardado ajustes gráficos que se puedan leer' : 'todavía no ha creado su carpeta de ajustes en este PC (hay que abrirlo una vez)';
  // (late: el tiempo se acabó antes de mirarlo todo -un PC con disco lento-: no es que no estén)
  return { best, all: all.concat(bins), none, engine: w.engine, places, late: Date.now() > dl };
}
// (lo de PCGamingWiki, con las carpetas de este PC)
async function pcgwOf(g, o, w) {
  if (o.roots && !o.pcgwTest) return { list: [] };   // (las pruebas, con sus carpetas: sin PCGamingWiki salvo que lo pidan)
  const b = w.bases || {}, app = g && g.store === 'steam' && /^\d+$/.test(String(g.id || '')) ? String(g.id) : '';
  let steam = o.steam; if (!steam) try { steam = await sitios.steamDir(); } catch {}
  return require('./pcgw').places({ app, title: g && g.title }, { game: o.dir, steam, docs: b.docs, saved: b.saved, local: b.local, low: b.low, roaming: b.roaming, home: b.home, pdata: b.pdata });
}
// Lo mismo, como siempre: el mejor archivo o null. Los que están en UTF-16 (o.enc) o en el registro (o.reg), solo si se piden
async function byName(g, o) {
  o = o || {};
  const l = await locate(g, Object.assign({}, o, { reg: !!o.reg }));
  const r = l.all.find(x => !x.bin && (x.kind === 'file' ? x.enc === 'bytes' || o.enc : o.reg) && (x.fmt !== 'yml' || o.enc) && (enough(x) || x.kind === 'reg'));
  return r ? Object.assign(r, { src: 'name' }) : null;
}
// ¿Este archivo es de este juego? → { rel, why } o null (como related, pero con lo que dicen su tienda y su motor)
async function belongs(g, o, file) {
  o = o || {}; const w = await who(g || {}, o), low = path.resolve(String(file)).toLowerCase(), under = d => d && low.startsWith(path.resolve(String(d)).toLowerCase() + path.sep);
  if (under(o.dir)) return { rel: 100, why: 'está en la carpeta del juego' };
  for (const p of w.places) if (under(p.dir)) return { rel: p.rel, why: p.why };
  if (related(w.v, file, w.rs, o.dir)) return { rel: 85, why: 'se llama como el juego' };
  // (escrito durante su partida en la carpeta de su estudio o de su editora: suyo, salvo que ahí mismo se llame como otro)
  const root = w.rs.find(under); if (!root) return null;
  const parts = path.resolve(String(file)).slice(path.resolve(root).length + 1).split(path.sep).slice(0, -1);
  const i = parts.findIndex(n => [...coNames([n])].some(x => x.length >= 4 && w.cos.has(x)));
  return i >= 0 && i < 2 && !parts.some(n => /launcher|desktop|connect|overlay|social club|anti-?cheat|crash|update/i.test(n)) ? { rel: 70, why: 'escrito mientras se jugaba, en la carpeta de «' + parts[i] + '»', co: true } : null;
}

// ---------- 2. por fecha (al cerrarlo) ----------
// o = { title, exes: del juego; t0, t1: la partida, dir: la carpeta del juego, skip, skipFiles: [archivos que no -los de otros juegos y los que
// escribe Playnido-], ms, maxDirs, roots: (pruebas), store, id: el juego en su tienda }. Solo vale uno que tenga algo que ver con el juego
// (belongs: se llama como él, o su tienda, su motor o su estudio dicen que es suyo); si no hay ninguno pero sí otros con claves de gráficos,
// { none: true, other: [archivos] }, para el registro. Los de UTF-16, solo con o.enc (como byName)
async function byTime(o) {
  const dl = Date.now() + (o.ms || 8000), maxDirs = o.maxDirs || 4000, t0 = o.t0 || 0, t1 = o.t1 || Date.now();
  const skip = new Set((o.skip || []).filter(Boolean).map(x => path.resolve(x).toLowerCase()));
  const skipF = new Set((o.skipFiles || []).filter(Boolean).map(x => path.resolve(String(x)).toLowerCase()));
  const rs = o.roots || await roots();
  let level = rs.map(d => ({ d, depth: 0 }));
  if (o.dir) level.push({ d: o.dir, depth: 1 });
  const files = []; let nd = 0;
  while (level.length && nd < maxDirs && Date.now() < dl) {
    const next = [];
    for (const { d, depth } of level) {
      if (++nd > maxDirs || Date.now() > dl) break;
      if (nd % 40 === 0) await tick();   // (cede el hilo: Playnido sigue respondiendo mientras)
      let ents; try { ents = await fsp.readdir(d, { withFileTypes: true }); } catch { continue; }
      for (const e of ents) {
        const full = path.join(d, e.name);
        if (e.isDirectory()) { if (depth < 5 && !badDir(e.name) && !skip.has(full.toLowerCase())) next.push({ d: full, depth: depth + 1 }); continue; }
        if (!e.isFile() || !EXT.test(e.name) || badFile(e.name) || skipF.has(full.toLowerCase())) continue;
        try { const st = await fsp.stat(full); if (st.mtimeMs >= t0 && st.mtimeMs <= t1 && st.size >= 8 && st.size <= MAX_SIZE) files.push({ p: full, mt: st.mtimeMs }); } catch {}
      }
    }
    level = next;
  }
  // (y en las carpetas que seguro que son suyas, cualquier archivo con pinta de ajustes, aunque no acabe en .ini: ver ownFiles)
  const g = { title: o.title, store: o.store, id: o.id }, wo = { exes: o.exes, dir: o.dir, roots: o.roots, steam: o.steam }, w = await who(g, wo);
  for (const p of await placesOf(w, o, dl)) for (const f of await ownFiles(p.dir, { depth: 5, maxDirs: 160, dl, named: p.named })) {
    if (skipF.has(f.p.toLowerCase()) || files.some(x => x.p.toLowerCase() === f.p.toLowerCase())) continue;
    try { const st = await fsp.stat(f.p); if (st.mtimeMs >= t0 && st.mtimeMs <= t1 && st.size >= 8 && st.size <= MAX_SIZE) files.push({ p: f.p, mt: st.mtimeMs }); } catch {}
  }
  files.sort((a, b) => b.mt - a.mt);
  const mine = [], firm = [];
  for (const f of files) { const b = await belongs(g, wo, f.p); if (b) { mine.push(f); if (!b.co) firm.push(f); } }
  // (primero los que son suyos seguro; los de la carpeta de su estudio, solo si no hay otros)
  const best = await bestOf(firm, dl, true, o.enc) || await bestOf(mine, dl, true, o.enc);
  if (best) return Object.assign(best, { src: 'time', how: mine.length + ' suyos de ' + files.length + ' escritos en la partida' });
  const oth = await bestOf(files.filter(f => !mine.includes(f)), dl, true);
  return oth ? { none: true, other: [oth.file] } : null;
}

// ---------- los de Unreal Engine: las claves de escalado de su sección propia de GameUserSettings.ini ----------
// (la de su clase -[/Script/<Juego>.<Clase>]-, no las de Unreal Engine: ahí no hay escalado). Mismas reglas: solo interruptores de
// DLSS / FSR / XeSS o una clave de texto con su nombre, y solo si salen una vez
async function ueExtra(file) {
  // (Unreal lo guarda en UTF-16 en cuanto hay un nombre con tildes o en otro alfabeto: también)
  let txt; try { const st = await fsp.stat(file); if (st.size > MAX_SIZE) return null; const t = readTxt(await fsp.readFile(file)); if (!t) return null; txt = t.txt; } catch { return null; }
  const r = analyzeText(txt, file, { only: 'up', sec: /^(?:\/script\/(?!engine\.)|\/script\/engine\.gameusersettings$|(?:user|video|system|gameuser)settings$|graphics$)/i });
  const fields = {};
  if (r.fields.up) fields.up = r.fields.up;
  if (r.fields.rt) fields.rt = r.fields.rt;   // (y el trazado de rayos de esa sección, si lo trae)
  if (r.fields.fg) fields.fg = r.fields.fg;
  if (r.fields.fgSelect) fields.fgSelect = r.fields.fgSelect;
  if (r.fields.effects) fields.effects = r.fields.effects;
  if (r.fields.dynamic) fields.dynamic = r.fields.dynamic;
  if (r.fields.dynTarget) fields.dynTarget = r.fields.dynTarget;   // (12-12-2026: y el interruptor de su generación de fotogramas)
  return { file, fields, keys: r.keys, unk: r.unk };
}
// (12-12-2026, el usuario: «no entiendo por qué me sigue poniendo qué ajustes tengo que elegir, el launcher tiene que cambiarlos él») lo que
// el usuario ha cambiado del escalado en el menú del juego durante una partida (a: el archivo al abrirlo, b: al cerrarlo): las claves de
// escalado, de su modo y de la generación de fotogramas que están una vez en los dos y han cambiado de valor. role: tech (cuál), mode (el
// modo) o fg (la generación). up: el escalado que se le pidió elegir -las de otro (el preajuste de DLSS al elegir FSR) no cuentan-
const UPK = kn => /dlss|fsr|fidelityfx|xess|upscal|upsampl|superres|scalingmethod|scalingmode|scalingtech|scalingtype|reconstruction|framegen|frameinterp|xefg|^b?fg|fg$|antialiasing(mode|method|type|technique)?$|^aa(mode|method|type)$/.test(kn)
  && !/sharp|availab|support|capab|^b?has|^b?can|debug|version|denois|raytrac|reflex|latency|boost/.test(kn) && !NOT_G.test(kn);
const upRole = kn => /framegen|frameinterp|dlssg|xefg|fidelityfxfi|^b?fg|fg$/.test(kn) ? 'fg' : /tech|method|type|upscaler$|^upscal(er|ing)?$/.test(kn) ? 'tech' : /mode|quality|preset|ratio|level|perf/.test(kn) ? 'mode' : 'tech';
function upDiff(a, b, file, up) {
  const ext = path.extname(file || ''), out = [], seen = new Set();
  const one = (txt, k) => { const l = gamecfg.auto.find(txt, k); return l.length === 1 && l[0].i >= 0 ? l[0].v : null; };
  for (const e of entries(String(b || ''), ext)) {
    const k = e.syn + '|' + e.name; if (seen.has(k)) continue; seen.add(k);
    const kn = kOf(e.name); if (!UPK(kn)) continue;
    const role = upRole(kn), tk = upTech(kn);
    if (up && role !== 'fg' && tk && tk !== up) continue;
    const va = one(String(a || ''), k), vb = one(String(b || ''), k);
    if (va == null || vb == null || va === vb) continue;
    // (un texto de otro escalado -elegido DLSS cuando se pedía FSR-: no es lo pedido)
    const fam = gamecfg.auto.upFam(vb);
    if (up && role === 'tech' && fam && fam !== 'off' && fam !== up) continue;
    out.push({ k, v: vb, prev: va, role });
  }
  return out.slice(0, 8);
}

// (para el registro: las claves sin su sintaxis)
const bare = k => String(k || '').replace(/^[a-z]+\|/, '').replace(/"/g, '');
function fieldsTxt(f) {
  const l = [];
  if (!f) return '';
  if (f.vs) l.push('VSync ' + bare(f.vs));
  if (f.lim) l.push('límite ' + bare(f.lim));
  if (f.res) l.push('escala ' + bare(f.res.key) + (f.res.frac ? ' (fracción)' : ' (%)'));
  if (f.up) l.push('escalado ' + ['text', 'dlss', 'fsr', 'xess'].filter(x => f.up[x]).map(x => bare(f.up[x])).join(' '));
  if (f.dynTarget) l.push('resolución dinámica ' + bare(f.dynTarget));
  if (f.size) l.push('resolución ' + bare(f.size.w) + ' × ' + bare(f.size.h));
  if (f.effects) l.push('efectos ' + f.effects.map(e => bare(e.key)).join(' '));
  if (f.tex) l.push('texturas ' + bare(f.tex));
  if (f.rt && f.rt.length) l.push('trazado de rayos ' + f.rt.map(bare).join(' '));
  if (f.up && f.up.mode) l.push('modo del escalado ' + Object.values(f.up.mode).map(bare).join(' '));
  if (f.fgSelect) l.push('selector de generación ' + bare(f.fgSelect.key));
  if (f.fg) l.push('generación de fotogramas ' + Object.values(f.fg).map(bare).join(' '));
  return l.join(', ');
}

async function selected(file) {
  if (!file || !EXT.test(file) || badFile(path.basename(file))) return null;
  const stat = await fsp.lstat(file).catch(() => null);
  if (!stat?.isFile() || stat.size > fileLimit(file)) return null;
  const r = await analyze(file);
  if (!r || !Object.keys(r.fields).length) return null;
  await fsp.access(file,fs.constants.W_OK);
  return r;
}
module.exports = { installedProbe, companion, fgHints, selected, VER, locate, belongs, readTxt, encTxt, byName, byTime, related, ueExtra, analyze, analyzeText, variants, fieldsTxt, bare, roots, upDiff,
  _t: { entries, matchDir, badFile, badDir, norm, isRt, isUpMode, isFgBool, upRole, coNames, acrs, analyzeReg, regVals, ownFiles, setRoots: l => { rootsOver = l; }, setReg: f => { regOver = f; } } };
