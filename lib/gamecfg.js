// Los ajustes DEL JUEGO para FPS objetivo (lib/fpsobjetivo.js). En los juegos de la tabla GAMES, Playnido pone él mismo en el archivo de
// configuración del juego lo que hace falta para que el escalado y la generación de fotogramas funcionen de verdad: los ajustes del driver
// de NVIDIA (el modo de DLSS, DLSS FG) y OptiScaler solo actúan si el juego ya tiene el escalado puesto en su menú. Y, si el juego está en
// ventana, lo pasa a pantalla completa. (11-12-2026, el usuario: «no me ha cambiado los ajustes y no llega a los fps»; «el kcd2 no sé por
// qué en el otro pc se abre en ventana (con bordes)»)
// Cómo va:
//  - Solo antes de abrir el juego (con él abierto no: al salir guardaría lo suyo encima) y solo con valores comprobados de cada juego.
//  - Lo de antes se apunta (lib/fpsobjetivo.js lo guarda en fpsobj.json › gcfg) y, la primera vez, una copia del archivo entero tal como
//    estaba (userData\gamecfg\<juego>\). Al quitar FPS objetivo de ese juego (o de todos) vuelve lo de antes, salvo lo que el usuario haya
//    cambiado después en el menú del juego, que es suyo.
//  - Se cambia valor a valor: lo demás del archivo (orden, sangría, saltos de línea, codificación) se queda igual.
// Para añadir un juego: una entrada en GAMES con cómo se reconoce (su id de Steam, su .exe), dónde está su archivo, su formato y qué claves
// y valores usa. Solo valores comprobados (en el propio archivo del juego, sus notas o fuentes fiables): uno mal puesto rompe el juego.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');

// ---------- dónde está «Partidas guardadas» (Saved Games): se puede mover a otro disco, así que se mira en el registro ----------
let savedP = null;
function savedGames() {
  if (savedP) return savedP;
  savedP = new Promise(res => {
    const def = path.join(os.homedir(), 'Saved Games');
    execFile('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders', '/v', '{4C5C32FF-BB9D-43b0-B5B4-2D72E54EAAA4}'],
      { windowsHide: true, timeout: 8000 }, (e, out) => {
        const m = !e && String(out || '').match(/REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/m);
        const v = m ? m[1].replace(/%([^%]+)%/g, (x, n) => process.env[n] != null ? process.env[n] : x) : '';
        res(v && !/%/.test(v) && path.isAbsolute(v) ? v : def);
      });
  });
  return savedP;
}

// ---------- los formatos ----------
// «attr»: XML de CryEngine (Kingdom Come), una línea por ajuste: <Attr name="clave" value="valor" />
const attrRx = k => new RegExp('(<Attr\\s+name="' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"\\s+value=")([^"]*)(")', 'i');
const FMT = {
  attr: {
    get: (txt, k) => { const m = txt.match(attrRx(k)); return m ? m[2] : null; },
    set: (txt, k, v) => {
      if (attrRx(k).test(txt)) return txt.replace(attrRx(k), (x, a, b, c) => a + v + c);
      // (no estaba: una línea nueva antes del cierre, con la sangría y el salto de línea del archivo)
      const eol = /\r\n/.test(txt) ? '\r\n' : '\n', ind = (txt.match(/\n([ \t]*)<Attr\s/i) || [])[1] || '\t';
      const i = txt.search(/<\/Attributes>/i); if (i < 0) return null;
      return txt.slice(0, i) + ind.replace(/^\n/, '') + '<Attr name="' + k + '" value="' + v + '" />' + eol + txt.slice(i);
    },
    del: (txt, k) => txt.replace(new RegExp('[ \\t]*<Attr\\s+name="' + k + '"\\s+value="[^"]*"\\s*/>\\r?\\n?', 'i'), ''),
  },
  // «ini»: los .ini de Unreal Engine (GameUserSettings.ini), «Clave=valor» en una línea. Solo se cambia una clave que ya está (no se añaden:
  // en estos el nombre y el formato de la clave salen del propio archivo del juego). Un .ini en UTF-16 no casa y no se toca
  ini: {
    get: (txt, k) => { const m = txt.match(iniRx(k)); return m ? m[2].trim() : null; },
    set: (txt, k, v) => iniRx(k).test(txt) ? txt.replace(iniRx(k), (x, a) => a + v) : null,
    del: txt => txt,
  },
};
// «reg»: valores REG_DWORD de una clave del registro (Unity guarda ahí sus ajustes: HKCU\Software\<empresa>\<juego>). El «archivo» es la
// clave; su texto, «nombre=valor» por línea (lo que se lee con reg query). Solo se cambian valores que ya están
const regRx = k => new RegExp('^' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '=(.*)$', 'mi');
FMT.reg = {
  get: (txt, k) => { const m = txt.match(regRx(k)); return m ? m[1].trim() : null; },
  set: (txt, k, v) => regRx(k).test(txt) ? txt.replace(regRx(k), k + '=' + v) : null,
  del: txt => txt,
};
const regQuery = key => new Promise(res => execFile('reg', ['query', key], { windowsHide: true, timeout: 10000 }, (e, out) => {
  if (e) return res(null);
  const l = [];
  for (const m of String(out || '').matchAll(/^\s{2,}(.+?)\s{2,}REG_DWORD\s{2,}0x([0-9a-f]+)\s*$/gmi)) l.push(m[1] + '=' + parseInt(m[2], 16));
  res(l.join('\n'));
}));
const regSet = (key, k, v) => new Promise(res => execFile('reg', ['add', key, '/v', k, '/t', 'REG_DWORD', '/d', String(v >>> 0), '/f'], { windowsHide: true, timeout: 10000 }, e => res(!e)));
function iniRx(k) { return new RegExp('^([ \\t]*' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[ \\t]*=[ \\t]*)([^\\r\\n]*)$', 'mi'); }
// (de Unreal Engine: los ajustes de %LOCALAPPDATA%\<proyecto>\Saved\Config\<Windows | WinGDK -Xbox / Game Pass->\<archivo>; si están los dos,
// el último que se ha guardado)
// (algunos juegos los guardan en Documentos\My Games\<proyecto>\Saved\Config\…)
async function ueCfg(project, file) {
  const base = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const roots = [path.join(base, project)];
  try { roots.push(path.join(await docsDir(), 'My Games', project)); } catch {}
  const l = [];
  for (const r of roots) for (const plat of ['Windows', 'WinGDK', 'WindowsNoEditor']) { const f = path.join(r, 'Saved', 'Config', plat, file); try { l.push({ f, t: (await fsp.stat(f)).mtimeMs }); } catch {} }
  l.sort((a, b) => b.t - a.t);
  return l.length ? l[0].f : path.join(base, project, 'Saved', 'Config', 'Windows', file);
}
// (Documentos: se puede mover a otro disco u OneDrive; como «Partidas guardadas», del registro)
let docsP = null;
function docsDir() {
  if (docsP) return docsP;
  docsP = new Promise(res => {
    const def = path.join(os.homedir(), 'Documents');
    execFile('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders', '/v', 'Personal'], { windowsHide: true, timeout: 8000 }, (e, out) => {
      const m = !e && String(out || '').match(/REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/m);
      const v = m ? m[1].replace(/%([^%]+)%/g, (x, n) => process.env[n] != null ? process.env[n] : x) : '';
      res(v && !/%/.test(v) && path.isAbsolute(v) ? v : def);
    });
  });
  return docsP;
}

// ---------- lo de cada motor (Unreal Engine, Unity): vale para cualquier juego hecho con él ----------
// (11-12-2026, el usuario: «tienes que cambiar tú los ajustes de cualquier juego si activo FPS objetivo»; «en Kingdom Come 2 me iba a 40 FPS»)
//  q: la calidad gráfica, por grupos (keys), que FPS objetivo baja por niveles desde la del usuario (qDrop) cuando la gráfica va al máximo y
//     no llega, y devuelve cuando sobra; min: el nivel más bajo. Las texturas no (no dan FPS: solo memoria) ni el suavizado (va con el escalado)
//  vs: el VSync del juego: en NVIDIA se apaga y lo pone el driver (vsOff), como recomienda NVIDIA con la generación de fotogramas (y con el
//      VSync del juego a 120 Hz, si no llega a 60 baja de golpe a 40)
//  lim: el límite de FPS del propio juego: fuera si está por debajo del objetivo (el límite lo pone Playnido)
//  fs: la pantalla (also: otras claves que van con ella)
//  res: la escala de resolución del juego (en %): el escalado cuando el juego no trae DLSS, FSR ni XeSS que valgan en esa gráfica (en Unreal
//       Engine 5, con TSR; en el 4, con su TAA). Solo se baja, nunca por encima de la del usuario, y vuelve a la suya cuando no hace falta
// Unreal Engine: GameUserSettings.ini (UGameUserSettings, de serie en todos): sg.* de 0 (bajo) a 3 (épico) o 4 (cinemático)
const UE_SG = ['sg.ShadowQuality', 'sg.GlobalIlluminationQuality', 'sg.ReflectionQuality', 'sg.EffectsQuality', 'sg.PostProcessQuality', 'sg.FoliageQuality', 'sg.ShadingQuality', 'sg.ViewDistanceQuality'];
const UE_FIELDS = {
  fmt: 'ini', engine: 'ue',
  q: { keys: UE_SG, min: 0, max: 4 },
  vs: { key: 'bUseVSync', off: 'False', on: ['true', '1'] },
  lim: { key: 'FrameRateLimit', off: '0.000000' },
  fs: { key: 'FullscreenMode', windowed: ['2'], set: '1', also: ['LastConfirmedFullscreenMode', 'PreferredFullscreenMode'] },
  // (sg.ResolutionQuality: el porcentaje de resolución de UGameUserSettings, de 10 a 100)
  res: { key: 'sg.ResolutionQuality', min: 10, max: 100 },
};
const ueOf = project => Object.assign({ id: 'ue:' + project, title: project, file: () => ueCfg(project, 'GameUserSettings.ini') }, UE_FIELDS);
// Unity: HKCU\Software\<empresa>\<juego> (los dos, en <juego>_Data\app.info), UnityGraphicsQuality_h1669003810: el nivel de calidad de Unity
// (0 el más bajo; cuántos hay lo decide cada juego). Muchos juegos tienen además su menú propio: esto solo baja el nivel de Unity
const unityOf = (company, product) => ({ id: 'unity:' + company + '|' + product, title: product, fmt: 'reg', engine: 'unity',
  file: async () => 'HKCU\\Software\\' + company + '\\' + product, q: { keys: ['UnityGraphicsQuality_h1669003810'], min: 0, max: 9 } });
const SAFE = x => /^[^\\/:*?"<>|\r\n]{1,80}$/.test(x) && !/^\.+$/.test(x.trim());

// ---------- la tabla de juegos ----------
// up: la clave del escalado del juego y sus valores (nvidia: el que va en NVIDIA RTX -DLSS-; other: el de las demás si estaba apagado;
//     off: los valores de «sin escalado»). fs: la clave de la pantalla y qué valores son «en ventana» (windowed) y cuál se pone (set).
//     fg: la clave de la generación de fotogramas del juego (si la tiene). mode: la del modo del escalado (si se sabe).
const GAMES = [
  {
    // Kingdom Come: Deliverance II (CryEngine, Direct3D 12). Trae DLSS 4 (con DLAA), FSR 4 / 3.1 y XeSS 2, y ninguna generación de
    // fotogramas (PCGamingWiki; el registro del propio juego en este PC carga nvngx_dlss.dll, amd_fidelityfx_upscaler_dx12.dll y libxess.dll,
    // y ninguna de generación). Sus ajustes: %USERPROFILE%\Saved Games\kingdomcome2\profiles\<perfil activo>\attributes.xml (PCGamingWiki),
    // el perfil activo en profiles\settings.xml.
    //  - upscalingTechnology: 2 = DLSS (comprobado: lo que el juego propone solo con una RTX -«super resolution type:2» en su kcd.log- y un
    //    informe de un mod en GitHub), 0 = sin escalado, 1 = FSR (según la comunidad; en AMD / Intel solo se pone si estaba sin escalado, y la
    //    ficha dice «el escalado del juego», no «FSR»).
    //  - upscalingMode (el modo) no se toca: sus valores no están documentados. En NVIDIA lo fuerza el driver y con OptiScaler, OptiScaler.
    //  - res_fs: 0 = en ventana, 1 = pantalla completa, 2 = pantalla completa sin bordes (según la comunidad, en el primer Kingdom Come; el
    //    PC del usuario lo tiene en 2 y se abre a pantalla completa). En ventana -0- se pone 2.
    id: 'kcd2', title: 'Kingdom Come: Deliverance II', steam: ['1771300'], exe: /\\bin\\win64[^\\]*\\kingdomcome\.exe$/i, fmt: 'attr',
    file: async () => {
      const root = path.join(await savedGames(), 'kingdomcome2', 'profiles');
      let prof = 'default';
      try { const m = (await fsp.readFile(path.join(root, 'settings.xml'), 'latin1')).match(/<attr\s+name="ActiveProfile"\s+value="([^"]+)"/i); if (m && /^[\w .-]{1,64}$/.test(m[1]) && !/^\.+$/.test(m[1])) prof = m[1]; } catch {}
      return path.join(root, prof, 'attributes.xml');
    },
    up: { key: 'upscalingTechnology', nvidia: '2', other: '1', off: ['0'] },
    fs: { key: 'res_fs', windowed: ['0'], set: '2' },
    //  - sys_spec_*: la calidad de cada grupo, 1 bajo, 2 medio, 3 alto, 4 ultra, 5 experimental (sys_spec_full 1-5: un autoexec.cfg de Nexus
    //    para KCD2; el PC del usuario las tiene en 3). Las texturas no se tocan. vsync: 1 / 0 (el PC del usuario: 1)
    q: { keys: ['sys_spec_Shadows', 'sys_spec_GlobalIllumination', 'sys_spec_Light', 'sys_spec_VolumetricEffects', 'sys_spec_Vegetation', 'sys_spec_ObjectDetail', 'sys_spec_Particles', 'sys_spec_PostProcessing', 'sys_spec_Shading', 'sys_spec_Characters'], min: 1, max: 5 },
    vs: { key: 'vsync', off: '0', on: ['1'] },
  },
  {
    // Clair Obscur: Expedition 33 (Unreal Engine 5, Direct3D 12). Trae DLSS y XeSS (no FSR) y, desde su parche 1.4.0, DLSS FG y XeSS FG,
    // que solo se encienden en su menú: Playnido le pone la de OptiScaler -OptiFG-, que sale del escalado del juego, y para eso el juego
    // tiene que tener puesto DLSS o XeSS. (11-12-2026, el usuario: «en Expedition 33 habías puesto uno que no es OptiFG, entonces no
    // funcionaba»; «los ajustes del juego y activar FG y todo eso lo tienes que hacer tú»)
    //  - %LOCALAPPDATA%\Sandfall\Saved\Config\Windows (Steam) o WinGDK (Game Pass)\GameUserSettings.ini, sección
    //    [/Script/SandFall.ConfigurableGameUserSettings], CurrentSelectedUpscaler = DLSS | XeSS | … (una guía de mods de Nexus; no comprobado
    //    en un PC con el juego). Por eso solo se cambia si la clave ya está y con uno de esos nombres (lo dice el archivo: el formato es ese)
    //  - Con NVIDIA RTX, DLSS; con las demás, XeSS (va en todas) si no tenía escalado (TSR, ninguno)
    ...UE_FIELDS, id: 'e33', title: 'Clair Obscur: Expedition 33', steam: ['1903340'], exe: /\\sandfall-win(64|gdk)-shipping\.exe$/i,
    file: () => ueCfg('Sandfall', 'GameUserSettings.ini'),
    up: { key: 'CurrentSelectedUpscaler', nvidia: 'DLSS', other: 'XeSS', off: ['TSR', 'None', 'Off', 'TAA', 'FXAA', ''], known: ['DLSS', 'XeSS', 'TSR', 'FSR', 'None', 'Off', 'TAA', 'FXAA', 'DLAA'] },
  },
];

// El juego de la tabla que es este (por su id de Steam o por su .exe dentro de su carpeta); null si no está
const appInfo = new Map();   // (app.info ya leídos: el plan se calcula a menudo)
function find(g, exes) {
  if (!g) return null;
  for (const d of GAMES) {
    if (g.store === 'steam' && d.steam && d.steam.includes(String(g.id))) return d;
    if (d.exe && (exes || []).some(p => d.exe.test(String(p || '')))) return d;
  }
  // (los demás, por su motor: Unreal Engine por su <proyecto>-Win64-Shipping.exe -su carpeta de ajustes se llama como el proyecto-; Unity
  // por <juego>_Data\app.info junto a su .exe)
  for (const p of exes || []) {
    const m = String(p || '').match(/\\([^\\]+)-(?:win64|wingdk)-shipping\.exe$/i);
    if (m && SAFE(m[1])) return ueOf(m[1]);
  }
  for (const p of exes || []) {
    const ai = String(p || '').replace(/\.exe$/i, '_Data\\app.info');
    if (ai === p) continue;
    if (!appInfo.has(ai)) { let v = null; try { const [co, pr] = fs.readFileSync(ai, 'utf8').split(/\r?\n/).map(x => x.trim()); if (co && pr && SAFE(co) && SAFE(pr)) v = [co, pr]; } catch {} appInfo.set(ai, v); }
    const v = appInfo.get(ai); if (v) return unityOf(v[0], v[1]);
  }
  return null;
}
const keysOf = d => [d.up && d.up.key, d.fs && d.fs.key, ...((d.fs && d.fs.also) || []), d.fg && d.fg.key, d.mode && d.mode.key, ...((d.q && d.q.keys) || []), d.vs && d.vs.key, d.lim && d.lim.key, d.res && d.res.key].filter(Boolean);
// (el texto del «archivo»: el archivo, o los valores de la clave del registro)
async function load(d, file) {
  if (d.fmt === 'reg') { const t = await regQuery(file); if (t == null) throw new Error('noreg'); return t; }
  return fsp.readFile(file, 'latin1');
}
async function read(d) {
  const file = await d.file();
  let txt; try { txt = await load(d, file); } catch { return { file, none: true }; }
  const f = FMT[d.fmt], vals = {};
  for (const k of keysOf(d)) vals[k] = f.get(txt, k);
  return { file, vals };
}
// Lo que hay que poner (want: { clave: valor }) con lo que tiene ahora: o = { vendor, rtx, up: quiere escalado, fg: quiere generación del
// juego, fs: quitar la ventana }. why: por qué cada cambio (para el registro y la ficha)
function wantOf(d, vals, o) {
  const want = {}, why = {};
  // (known: los valores que se sabe que usa; si el de ahora no es uno de ellos -o no está-, no se toca)
  const okFmt = (u, cur) => !u.known || (cur != null && u.known.some(x => x.toLowerCase() === String(cur).toLowerCase()));
  if (d.up && o.up && okFmt(d.up, vals[d.up.key])) {
    const cur = vals[d.up.key];
    if (o.vendor === 'nvidia' && o.rtx && d.up.nvidia) { if (cur !== d.up.nvidia) { want[d.up.key] = d.up.nvidia; why[d.up.key] = 'dlss'; } }
    else if (d.up.other && (cur == null || d.up.off.includes(cur))) { want[d.up.key] = d.up.other; why[d.up.key] = 'up'; }
  }
  if (d.fg && o.fg && vals[d.fg.key] !== d.fg.on) { want[d.fg.key] = d.fg.on; why[d.fg.key] = 'fg'; }
  if (d.fs && o.fs && vals[d.fs.key] != null && d.fs.windowed.includes(vals[d.fs.key])) {
    want[d.fs.key] = d.fs.set; why[d.fs.key] = 'fs';
    for (const k of d.fs.also || []) if (vals[k] != null && vals[k] !== d.fs.set) want[k] = d.fs.set;
  }
  // (base: lo del usuario -lo de antes de Playnido, si sigue como lo dejó Playnido; si lo ha cambiado después en el juego, lo nuevo-)
  const rs = (o.prev && o.prev.sets) || [];
  const base = k => { const e = rs.find(x => x.k === k); return e && vals[k] === e.v && e.prev != null ? e.prev : vals[k]; };
  if (d.q) {
    const n = Math.max(0, Math.round(o.qDrop || 0));
    for (const k of d.q.keys) {
      const cur = vals[k], b = base(k);
      if (cur == null || b == null || !/^-?\d+$/.test(String(b).trim()) || !/^-?\d+$/.test(String(cur).trim())) continue;
      const bi = +b, t = n > 0 ? Math.max(Math.min(d.q.min, bi), bi - n) : bi;
      if (bi > d.q.max) continue;   // (un valor que no se conoce: no se toca)
      if (String(t) !== String(cur).trim()) { want[k] = String(t); if (t < bi) why[k] = 'q'; }
    }
  }
  // (la escala de resolución: o.resPct, la del paso elegido -lib/fpsobjetivo.js, up 'res'-; sin él, la del usuario)
  if (d.res && vals[d.res.key] != null) {
    const cur = String(vals[d.res.key]).trim(), b = parseFloat(base(d.res.key)), c = parseFloat(cur);
    if (isFinite(b) && isFinite(c) && b >= d.res.min && b <= d.res.max) {
      const t = o.resPct > 0 ? Math.max(d.res.min, Math.min(b, o.resPct)) : b;
      if (Math.abs(t - c) > 0.01) { want[d.res.key] = cur.includes('.') ? t.toFixed(6) : String(Math.round(t)); if (t < b) why[d.res.key] = 'res'; }
    }
  }
  if (d.vs && o.vsOff && vals[d.vs.key] != null && d.vs.on.includes(String(vals[d.vs.key]).toLowerCase())) { want[d.vs.key] = d.vs.off; why[d.vs.key] = 'vsync'; }
  if (d.lim && o.T > 0 && vals[d.lim.key] != null) {
    const v = parseFloat(vals[d.lim.key]);
    if (v > 0 && v < o.T - 0.5) { want[d.lim.key] = d.lim.off; why[d.lim.key] = 'lim'; }
  }
  return { want, why };
}
// Cuántos niveles se puede bajar la calidad (lo que hay en el grupo que más tiene por encima del mínimo; desde lo del usuario)
function qRoom(d, vals, prev) {
  if (!d || !d.q) return 0;
  const rs = (prev && prev.sets) || [];
  let r = 0;
  for (const k of d.q.keys) {
    const e = rs.find(x => x.k === k), b = e && vals[k] === e.v && e.prev != null ? e.prev : vals[k];
    if (b != null && /^-?\d+$/.test(String(b).trim()) && +b <= d.q.max) r = Math.max(r, +b - d.q.min);
  }
  return r;
}
// Escribe want en el archivo. prevRec: lo apuntado de antes (si ya se había cambiado: lo «de antes» sigue siendo lo del usuario). bakDir:
// dónde guardar la copia del archivo la primera vez. Devuelve el apunte nuevo { file, sets: [{ k, prev, v }] } o { error }
async function apply(d, want, prevRec, bakDir) {
  const file = await d.file();
  let txt; try { txt = await load(d, file); } catch (e) { return { error: 'nofile', file }; }
  const f = FMT[d.fmt];
  const sets = (prevRec && prevRec.file === file ? prevRec.sets || [] : []).map(x => Object.assign({}, x));
  let out = txt;
  for (const [k, v] of Object.entries(want)) {
    const cur = f.get(out, k);
    if (cur === v) continue;
    const n = f.set(out, k, v); if (n == null) return { error: 'format', file };
    out = n;
    const e = sets.find(x => x.k === k);
    // (cambiado por el usuario en el juego después de Playnido: lo suyo pasa a ser lo «de antes»)
    if (e) { if (cur !== e.v) e.prev = cur; e.v = v; } else sets.push({ k, prev: cur, v });
  }
  if (d.fmt === 'reg') {
    for (const [k, v] of Object.entries(want)) if (FMT.reg.get(txt, k) !== v && !(await regSet(file, k, +v))) return { error: 'write', file };
    return { file, sets, changed: out !== txt, fmt: d.fmt };
  }
  if (out !== txt) {
    if (bakDir) { try { await fsp.mkdir(bakDir, { recursive: true }); const b = path.join(bakDir, path.basename(file)); if (!fs.existsSync(b)) await fsp.writeFile(b, txt, 'latin1'); } catch {} }
    // (escrito aparte y cambiado de nombre: si algo falla a medias, el archivo del juego no se queda roto)
    const tmp = file + '.playnido-tmp';
    try { await fsp.writeFile(tmp, out, 'latin1'); await fsp.rename(tmp, file); } catch (e) { await fsp.unlink(tmp).catch(() => {}); return { error: e.code === 'EPERM' || e.code === 'EACCES' ? 'perm' : 'write', file }; }
  }
  return { file, sets, changed: out !== txt };
}
// Deja lo apuntado como estaba: solo lo que sigue como lo dejó Playnido (lo que el usuario haya cambiado después, se queda). left: claves
// que se dejan por eso
async function restore(d, rec) {
  if (!rec || !rec.file) return { ok: true };
  const fmt = (d && d.fmt) || rec.fmt || 'attr';
  let txt; try { txt = await load({ fmt }, rec.file); } catch { return { ok: true, gone: true }; }
  const f = FMT[fmt];
  if (fmt === 'reg') {
    const left = [];
    for (const s of rec.sets || []) {
      const cur = f.get(txt, s.k);
      if (cur !== s.v) { left.push(s.k); continue; }
      if (s.prev != null && s.prev !== s.v && !(await regSet(rec.file, s.k, +s.prev))) return { ok: false, err: 'reg' };
    }
    return { ok: true, left };
  }
  let out = txt; const left = [];
  for (const s of rec.sets || []) {
    const cur = f.get(out, s.k);
    if (cur !== s.v) { left.push(s.k); continue; }
    out = s.prev == null ? f.del(out, s.k) : f.set(out, s.k, s.prev);
  }
  if (out !== txt) {
    const tmp = rec.file + '.playnido-tmp';
    try { await fsp.writeFile(tmp, out, 'latin1'); await fsp.rename(tmp, rec.file); } catch (e) { await fsp.unlink(tmp).catch(() => {}); return { ok: false, err: e.message }; }
  }
  return { ok: true, left };
}
// ¿El escalado del juego queda bien puesto (lo que hay o lo que se va a poner)? false: la clave no está o tiene un valor que no se conoce
// -no se ha tocado- y el usuario tiene que elegirlo en el menú del juego
function upOk(d, vals, o, want) {
  if (!d || !d.up) return true;
  if (want && d.up.key in want) return true;
  const cur = vals[d.up.key], lc = x => String(x == null ? '' : x).toLowerCase();
  if (cur == null || (d.up.known && !d.up.known.some(x => lc(x) === lc(cur)))) return false;
  if (o.vendor === 'nvidia' && o.rtx && d.up.nvidia) return lc(cur) === lc(d.up.nvidia);
  return !d.up.off.some(x => lc(x) === lc(cur));
}
function byId(id) {
  const s = String(id || '');
  if (s.startsWith('ue:')) return SAFE(s.slice(3)) ? ueOf(s.slice(3)) : null;
  if (s.startsWith('unity:')) { const [co, pr] = s.slice(6).split('|'); return co && pr && SAFE(co) && SAFE(pr) ? unityOf(co, pr) : null; }
  return GAMES.find(x => x.id === s) || null;
}
// (_t.setSaved: las pruebas, con una carpeta «Partidas guardadas» de mentira)
module.exports = { find, read, wantOf, upOk, qRoom, apply, restore, byId, GAMES, _t: { FMT, savedGames, setSaved: d => { savedP = Promise.resolve(d); } } };
