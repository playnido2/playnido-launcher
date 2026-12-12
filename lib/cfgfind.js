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
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const gamecfg = require('./gamecfg');

const EXT = /\.(ini|cfg|xml|json|txt|config|conf|settings)$/i;
const MAX_SIZE = 512 * 1024;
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
const badFile = n => { const w = wordsOf(n.replace(EXT, '')), c = w.some(x => CFG_W.test(x)); return !w.length || w.some(x => (BAD_W.has(x) && !(c && x === 'save')) || /^(slot|save|savegame|profile|backup)\d+$/.test(x)) || /steam_?(api|emu)/i.test(n); };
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
    add(strong, tWords(n.replace(/([a-z])([A-Z])/g, '$1 $2')));
  }
  if (dir) add(strong, tWords(path.basename(String(dir))));
  for (const v of strong) weak.delete(v);
  return { strong, weak, acr };
}
// (cómo casa un nombre de carpeta: 2 fuerte, 1 débil, 0 no)
function matchDir(v, name, level) {
  const n = norm(name);
  if (!n) return 0;
  if (v.strong.has(n)) return 2;
  // (12-12-2026: las carpetas con el nombre junto en mayúsculas y minúsculas -«DarkSoulsIII»-: separado, con los números romanos en cifras,
  // como el del .exe -«darksouls3»-)
  const nc = norm(String(name).replace(/([a-z])([A-Z])/g, '$1 $2'));
  if (nc && nc !== n && v.strong.has(nc)) return 2;
  // (la carpeta con algo más al final -«Juego2077Steam»-, sin pasarse)
  for (const s of v.strong) if (s.length >= 6 && n.startsWith(s) && n.length <= s.length + 12) return 2;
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
// Sus claves con su valor: { syn, name, val, sec } (syn, la sintaxis de lib/gamecfg.js «auto»)
function entries(txt, ext) {
  const out = [];
  const t = txt.replace(/^(﻿|\xEF\xBB\xBF)/, '');
  const first = (t.match(/^\s*(\S)/) || [])[1] || '';
  // (un .ini también empieza por «[»: el de su primera sección, sola en su línea)
  if (/^\.json$/i.test(ext) || first === '{' || (first === '[' && !/^\s*\[[^\]\r\n]*\][ \t]*(\r?\n|$)/.test(t))) {
    for (const m of t.matchAll(/"([^"\\\r\n]{1,80})"\s*:\s*("(?:[^"\\\r\n]|\\.){0,200}"|-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?|true|false)/g)) {
      if (!/^(name|value|default_value|type|index|default_index)$/.test(m[1])) out.push({ syn: 'json', name: m[1], val: m[2][0] === '"' ? m[2].slice(1, -1) : m[2] });
    }
    for (const m of t.matchAll(/"name"\s*:\s*"([^"\\\r\n]{1,80})"/g)) out.push({ syn: 'jnv', name: m[1], val: gamecfg.auto.get(t, 'jnv|' + m[1]) });
  } else if (/^\.(xml|config)$/i.test(ext) || first === '<') {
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
    for (const line of t.split(/\r?\n|\r/)) {
      const s = line.match(/^\s*\[([^\]\r\n]{1,200})\]\s*$/); if (s) { sec = s[1]; continue; }
      let m = line.match(/^[ \t]*([A-Za-z_][\w.\-:[\]]{0,79}?)[ \t]*=[ \t]*"?([^"\r\n]*?)"?[ \t]*$/);
      if (m) { out.push({ syn: 'ini', name: m[1], val: m[2], sec }); continue; }
      m = line.match(/^[ \t]*(?:seta|sets|setu|set)[ \t]+([A-Za-z_][\w.]{0,79})[ \t]+"?([^"\r\n]*?)"?[ \t]*$/i) || line.match(/^[ \t]*([A-Za-z_][\w.]{0,79})[ \t]+"([^"\r\n]*)"[ \t]*$/);
      if (m) out.push({ syn: 'cfg', name: m[1], val: m[2], sec });
    }
  }
  return out;
}
// (claves de gráficos: para puntuar y para el registro; sobre el nombre en minúsculas y sin signos)
const GFX = /resolution|vsync|verticalsync|shadow|texture|dlss|fsr|fidelityfx|xess|upscal|upsampl|fps|framerate|framelimit|framecap|quality|antialias|msaa|fxaa|smaa|taa|ssao|hbao|ambientocclusion|bloom|motionblur|depthoffield|reflection|foliage|vegetation|grass|lod|drawdistance|viewdistance|tessellation|anisotrop|texturefilter|fullscreen|windowmode|windowed|displaymode|refreshrate|hdr|raytrac|pathtrac|reflex|framegen|graphic|render|sharpen|particle|volumetric|lighting|globalillum|postprocess|gamma|brightness|detail|preset|effects|screenspace|terrain|cloud|fog|scaling|monitor/;
// (lo que no es de la partida: los menús, el juego en segundo plano, los vídeos…)
const NOT_G = /menu|background|inactive|idle|unfocus|focus|minimi|lobby|loading|cinematic|cutscene|benchmark|battery|lowpower|replay|photo|overlay|show|counter|debug|editor|server|stream|record|capture|^ui|ui$|hud/;
const isVs = kn => /vsync|verticalsync|waitforvblank|waitforvsync|waitvsync/.test(kn) && !/adaptive|half/.test(kn) && !NOT_G.test(kn);
const isLim = kn => /fps|framerate|framelimit|framecap|maxframes/.test(kn) && (/limit|cap|max|target|lock/.test(kn) || /^(fps|framerate)$/.test(kn)) && !NOT_G.test(kn)
  && !/min|enable|onoff|toggle|use|mode|smooth|physics|tick|anim|net|update|log|limiter$|type|vsync|refresh/.test(kn);
const isRes = kn => /(resolution|render|res|screen|internal|3d|image)(scale|scaling|percent|percentage|factor|multiplier|quality)|renderscale|resscale|screenpercentage|renderresolution(scale|percent|pct)?$|scale3d|3dscale|renderingscale|resolutionratio|renderratio/.test(kn)
  && !/ui|hud|font|text|menu|dynamic|min|max|auto|enable|mode|target|lod|shadow|texture|reflection|volumetric|cloud|fog|ssr|ssao|particle|water|foliage|grass|terrain|preset|type|method/.test(kn);
const upTech = kn => /dlss/.test(kn) ? 'dlss' : /fsr|fidelityfx/.test(kn) ? 'fsr' : /xess/.test(kn) ? 'xess' : null;
const isUpBool = kn => !!upTech(kn) && !/dlssg|dlssd|fg|framegen|frame|sharp|preset|quality|mode|ratio|reflex|denois|raytrac|dynamic|version|dlaa|latency|boost|override|availab|support|capab|native|aa$|rr$|^has|^can/.test(kn) && !NOT_G.test(kn);
const isUpText = kn => /upscal|upsampl|superres|scalingmethod|scalingmode|scalingtech|scalingtype|antialiasing(mode|method|type|technique)?$|^aa(mode|method|type)?$|^antialias$|temporalupscal|reconstruction/.test(kn)
  && !/sharp|quality|preset|ratio|factor|scale$|percent|frame|fg|dynamic|^ui|hud/.test(kn);
// (el trazado de rayos: sus interruptores -RayTracing, bRayTracingEnabled, RTXGI, RTShadows…-; ni los de si la gráfica lo admite ni los
// de depurar)
const isRt = kn => /raytrac|pathtrac|rtxgi|rtxdi|hardwarert|hwrt|lumenhardware|^rt(on|enabled|shadows?|reflections?|gi|ao|globalillumination|ambientocclusion)$/.test(kn)
  && !/denois|support|availab|capab|^b?has|^b?can|^b?is(supported|available)|debug/.test(kn) && !NOT_G.test(kn);   // (b: el prefijo de Unreal)
// (12-12-2026, el usuario: «el launcher tiene que cambiarlos él») el modo del escalado (con valores de nombre: Quality, Balanced,
// Performance…; lib/gamecfg.js modeFam) y la generación de fotogramas del propio juego (con sí / no), cada uno con el escalado de su nombre
// (upTech / fgTech; sin él, «any»)
const isUpMode = kn => /dlss|fsr|fidelityfx|xess|upscal|upsampl|superres/.test(kn) && /mode|quality|preset|level/.test(kn)
  && !/sharp|frame|fg|ray|denois|reflex|latency|dlssg|dlssd|texture|shadow|availab|support/.test(kn) && !NOT_G.test(kn);
const isFgBool = kn => /framegen|frameinterp|dlssg|fidelityfxfi|fsr3fi|xefg|^b?(enable|use)?fg(enabled|on)?$/.test(kn)
  && !/support|availab|capab|^b?has|^b?can|debug|ratio$|multi|mode/.test(kn) && !NOT_G.test(kn);   // (ratio$: «framegeneRATIOn» sí)
const fgTech = kn => /dlss/.test(kn) ? 'dlssg' : /fsr|fidelityfx|amd/.test(kn) ? 'fsrfg' : /xess|xefg|intel/.test(kn) ? 'xefg' : 'any';
const kOf = kn => String(kn).toLowerCase().replace(/[^a-z0-9]/g, '');
// Lo que dice un archivo: score (más, mejor), fields (lo que FPS objetivo sabe poner: { vs, lim, res: { key, frac }, up: { dlss, fsr, xess,
// text }, rt: [claves] }, con las claves «sintaxis|nombre»), keys (las de gráficos, «nombre=valor», para el registro) y unk (las que se
// ven pero no se saben poner). only: 'up' -solo el escalado y el trazado de rayos, el de los juegos de Unreal Engine-; sec: solo las de las
// secciones que casen
function analyzeText(txt, file, opt) {
  const o = opt || {}, ents = entries(txt, path.extname(file || '') || o.ext || '');
  const idOf = e => e.syn + '|' + (e.syn === 'ini' || e.syn === 'cfg' ? e.name.toLowerCase() : e.name);
  const cnt = new Map(); for (const e of ents) cnt.set(idOf(e), (cnt.get(idOf(e)) || 0) + 1);
  const seen = new Set(), gfx = [], unk = [], f = {}, up = {};
  const one = k => { const l = gamecfg.auto.find(txt, k); return l.length === 1 && l[0].i >= 0; };
  for (const e of ents) {
    const id = idOf(e); if (seen.has(id)) continue; seen.add(id);
    if (o.sec && !o.sec.test(e.sec || '')) continue;
    const kn = kOf(e.name), k = e.syn + '|' + e.name, val = String(e.val == null ? '' : e.val).trim(), uniq = cnt.get(id) === 1 && e.val != null;
    if (GFX.test(kn)) gfx.push(e.name + '=' + (val.length > 24 ? val.slice(0, 24) + '…' : val) + (uniq ? '' : ' (repetida)'));
    if (!uniq) continue;
    // (el trazado de rayos: solo los de sí / no -con un número, no se sabe qué es cada valor: al registro-; antes que lo demás: una
    // «RayTracingResolutionScale» no es la escala de resolución del juego)
    if (isRt(kn)) { if (gamecfg.auto.isBool(val)) { if (one(k) && (f.rt || []).length < 6) (f.rt = f.rt || []).push(k); } else unk.push(e.name + '=' + val); continue; }
    if (o.only !== 'up') {
      if (isVs(kn) && gamecfg.auto.isBool(val)) { if (!f.vs && one(k)) f.vs = k; continue; }
      if (isLim(kn)) {
        if (/^\d+(\.\d+)?$/.test(val) && +val >= 20 && +val <= 1000) { if (!f.lim && one(k)) f.lim = k; } else unk.push(e.name + '=' + val);
        continue;
      }
      if (isRes(kn) && /^\d+(\.\d+)?$/.test(val)) {
        const v = +val, frac = val.includes('.') && v >= 0.25 && v <= 2, pct = v >= 25 && v <= 200;
        if ((frac || pct) && !f.res && one(k)) f.res = { key: k, frac };
        continue;
      }
    }
    // (12-12-2026: dos del mismo -dos modos de FSR, dos interruptores de su generación-: no se sabe cuál lee el juego, ninguno)
    if (isUpMode(kn) && gamecfg.auto.modeFam(val) != null) { const w = upTech(kn) || 'any', m = up.mode = up.mode || {}; m[w] = m[w] === undefined && one(k) ? k : null; continue; }
    if (isFgBool(kn) && gamecfg.auto.isBool(val)) { const w = fgTech(kn), m = f.fg = f.fg || {}; m[w] = m[w] === undefined && one(k) ? k : null; continue; }
    if (isUpBool(kn) && gamecfg.auto.isBool(val)) { const w = upTech(kn); if (up[w] === undefined) up[w] = one(k) ? k : null; else up[w] = null; continue; }
    if (isUpText(kn)) {
      if (gamecfg.auto.upFam(val) != null) { if (!up.text && one(k)) up.text = k; } else if (/^-?\d+$/.test(val) || /upscal|superres/.test(kn)) unk.push(e.name + '=' + val);
    }
  }
  for (const w of ['dlss', 'fsr', 'xess']) if (!up[w]) delete up[w];
  for (const o of [up.mode, f.fg]) if (o) for (const w of Object.keys(o)) if (!o[w]) delete o[w];
  if (up.mode && !Object.keys(up.mode).length) delete up.mode;
  if (f.fg && !Object.keys(f.fg).length) delete f.fg;
  if (Object.keys(up).length) f.up = up;
  const nf = Object.keys(f).length, base = path.basename(String(file || ''));
  const score = gfx.length + 4 * nf + (CFG_NAME.test(base) ? 2 : 0) - (/default/i.test(base) ? 3 : 0);
  return { file, score, gfx: gfx.length, fields: f, keys: gfx.slice(0, 40), unk: unk.slice(0, 12) };
}
// (un archivo del disco: fuera los grandes, UTF-16 y binarios)
async function analyze(file) {
  let buf; try { const st = await fsp.stat(file); if (!st.isFile() || st.size > MAX_SIZE || st.size < 8) return null; buf = await fsp.readFile(file); } catch { return null; }
  if ((buf[0] === 0xff && buf[1] === 0xfe) || (buf[0] === 0xfe && buf[1] === 0xff)) return null;
  const head = buf.subarray(0, 4096);
  if (head.includes(0)) return null;
  let ctl = 0; for (const b of head) if (b < 9 || (b > 13 && b < 32)) ctl++;
  if (ctl > head.length * 0.02) return null;
  const r = analyzeText(buf.toString('latin1'), file);
  try { r.mt = (await fsp.stat(file)).mtimeMs; } catch {}
  return r;
}
// (¿vale? con algo que poner, 3 claves de gráficos; sin nada que poner, 5 -para el registro: lo que tiene ese juego-. strict: por fecha, una más)
const enough = (r, strict) => !!r && r.gfx >= 3 + (strict ? 1 : 0) && (Object.keys(r.fields).length >= 1 || r.gfx >= 5 + (strict ? 1 : 0));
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
async function bestOf(files, dl, strict) {
  let best = null;
  for (const f of files.slice(0, 60)) {
    if (Date.now() > dl + 1500) break;
    const r = await analyze(f.p);
    if (enough(r, strict) && better(r, best)) best = r;
  }
  return best;
}

// ---------- 1. por nombre (antes de abrirlo) ----------
// o = { exes, dir: la carpeta del juego, skip: [carpetas que no], ms: tope de tiempo, roots: (pruebas) }. Devuelve el mejor o null
async function byName(g, o) {
  o = o || {};
  const dl = Date.now() + (o.ms || 3500), v = variants(g && g.title, o.exes, o.dir);
  const skip = (o.skip || []).filter(Boolean).map(x => path.resolve(x).toLowerCase());
  const skipped = p => skip.some(s => p.toLowerCase() === s || p.toLowerCase().startsWith(s + path.sep));
  const hits = [];
  for (const r of o.roots || await roots()) {
    if (Date.now() > dl) break;
    for (const d1 of await subdirs(r)) {
      const p1 = path.join(r, d1); if (skipped(p1)) continue;
      const m1 = matchDir(v, d1, 1);
      if (m1) { hits.push({ dir: p1, s: m1 }); continue; }
      if (badDir(d1) || Date.now() > dl) continue;
      for (const d2 of await subdirs(p1)) { const m2 = matchDir(v, d2, 2); if (m2 && !skipped(path.join(p1, d2))) hits.push({ dir: path.join(p1, d2), s: m2 }); }
    }
  }
  const strong = hits.filter(h => h.s === 2), use = strong.length ? strong : hits;
  const files = [];
  for (const h of use.slice(0, 6)) files.push(...await listCfg(h.dir, { depth: 4, maxDirs: 80, maxFiles: 120, dl }));
  // (la carpeta del juego: solo los archivos con nombre de ajustes)
  if (o.dir && !skipped(o.dir)) files.push(...await listCfg(o.dir, { depth: 3, maxDirs: 300, maxFiles: 40, dl, named: true }));
  const best = await bestOf(files, dl, false);
  if (!best) return null;
  const h = use.find(x => best.file.toLowerCase().startsWith(x.dir.toLowerCase() + path.sep));
  return Object.assign(best, { src: 'name', how: h ? (h.s === 2 ? 'fuerte' : 'débil') + ': ' + path.basename(h.dir) : 'carpeta del juego' });
}

// ---------- 2. por fecha (al cerrarlo) ----------
// o = { title, exes: del juego; t0, t1: la partida, dir: la carpeta del juego, skip, skipFiles: [archivos que no -los de otros juegos y los que
// escribe Playnido-], ms, maxDirs, roots: (pruebas) }. Solo vale uno que tenga algo que ver con el juego (related); si no hay ninguno pero sí
// otros con claves de gráficos, { none: true, other: [archivos] }, para el registro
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
  files.sort((a, b) => b.mt - a.mt);
  const v = variants(o.title, o.exes, o.dir), mine = files.filter(f => related(v, f.p, rs, o.dir));
  const best = await bestOf(mine, dl, true);
  if (best) return Object.assign(best, { src: 'time', how: mine.length + ' suyos de ' + files.length + ' escritos en la partida' });
  const oth = await bestOf(files.filter(f => !mine.includes(f)), dl, true);
  return oth ? { none: true, other: [oth.file] } : null;
}

// ---------- los de Unreal Engine: las claves de escalado de su sección propia de GameUserSettings.ini ----------
// (la de su clase -[/Script/<Juego>.<Clase>]-, no las de Unreal Engine: ahí no hay escalado). Mismas reglas: solo interruptores de
// DLSS / FSR / XeSS o una clave de texto con su nombre, y solo si salen una vez
async function ueExtra(file) {
  let txt; try { const st = await fsp.stat(file); if (st.size > MAX_SIZE) return null; txt = await fsp.readFile(file, 'latin1'); } catch { return null; }
  if (txt.includes('\0')) return null;
  const r = analyzeText(txt, file, { only: 'up', sec: /^\/script\/(?!engine\.)/i });
  const fields = {};
  if (r.fields.up) fields.up = r.fields.up;
  if (r.fields.rt) fields.rt = r.fields.rt;   // (y el trazado de rayos de esa sección, si lo trae)
  if (r.fields.fg) fields.fg = r.fields.fg;   // (12-12-2026: y el interruptor de su generación de fotogramas)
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
const bare = k => String(k || '').replace(/^[a-z]+\|/, '');
function fieldsTxt(f) {
  const l = [];
  if (!f) return '';
  if (f.vs) l.push('VSync ' + bare(f.vs));
  if (f.lim) l.push('límite ' + bare(f.lim));
  if (f.res) l.push('escala ' + bare(f.res.key) + (f.res.frac ? ' (fracción)' : ' (%)'));
  if (f.up) l.push('escalado ' + ['text', 'dlss', 'fsr', 'xess'].filter(x => f.up[x]).map(x => bare(f.up[x])).join(' '));
  if (f.rt && f.rt.length) l.push('trazado de rayos ' + f.rt.map(bare).join(' '));
  if (f.up && f.up.mode) l.push('modo del escalado ' + Object.values(f.up.mode).map(bare).join(' '));
  if (f.fg) l.push('generación de fotogramas ' + Object.values(f.fg).map(bare).join(' '));
  return l.join(', ');
}

module.exports = { byName, byTime, related, ueExtra, analyze, analyzeText, variants, fieldsTxt, bare, roots, upDiff,
  _t: { entries, matchDir, badFile, badDir, norm, isRt, isUpMode, isFgBool, upRole, setRoots: l => { rootsOver = l; } } };
