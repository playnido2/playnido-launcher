// FPS objetivo (Ajustes › FPS objetivo): que los juegos de PC lleguen a los FPS que elige el usuario, sin tocar nada a mano.
// (el usuario: «haz lo de que se pueda activar una opción en el launcher que haga que los juegos de pc lleguen todos a los fps que
// seleccionemos. En mi tv pues que es 4k 120 pues que pueda poner que quiero llegar a esos fps»; «en 4k por ejemplo usar fsr 4 y dlss 4
// en rendimiento para llegar a los fps en gpus no muy potentes seria una gran opcion y 4k 120 y 120 fps en general con frame generation
// tambien es una gran opcion»; «pero en juegos competitivos por ejemplo como rocket y asi pues no conviene activar frame gen»)
// Cómo va:
//  1. Al darle a Jugar (main.js, 'launch'), con lo que tiene el PC (la gráfica y su VRAM), los FPS y la resolución elegidos y los requisitos
//     del juego en Steam, sale un plan: el escalado (DLSS en Calidad / Equilibrado / Rendimiento), la generación de fotogramas solo si hace
//     falta para llegar (DLSS FG o Smooth Motion en NVIDIA RTX 40/50; OptiScaler si el usuario lo pone en ese juego) y el límite de FPS en
//     el objetivo, para que vaya estable.
//  2. NVIDIA: todo va al perfil del driver de ESE juego (perf.exe --drs, native/perf/NvProf.cs), que el driver lee al arrancar el proceso;
//     nunca al global. AMD / Intel: el límite (el global del driver o RivaTuner, lib/perf.js) mientras el juego está abierto.
//  3. Mientras se juega se miden unos minutos los FPS y la GPU (perf.exe, ETW). Al cerrar el juego se quita todo lo puesto y, con lo
//     medido, se ajusta el plan de la próxima vez (los ajustes del driver solo valen al abrir el juego): si no llega con la GPU al máximo,
//     más escalado o generación; si sobra mucha GPU, más calidad. Se busca el objetivo con la GPU al 90-95 %.
//  4. Juegos competitivos u online (Rocket League, shooters, MOBA, lucha, con antitrampas o JcJ online): nunca generación de fotogramas
//     ni OptiScaler; solo escalado, el límite y la latencia baja del driver. El usuario puede cambiarlo en cada juego.
// Si Playnido se cierra mal con algo puesto, se quita al volver a abrirlo (el diario de fpsobj.json). Apagado de serie.
// (10-12-2026, el usuario: «en lugar de que haya que marcar los FPS que queremos en Ajustes, que haya que ponerlo ahí») cada juego lleva
// sus FPS y su resolución en su ficha (config.json › fpsObj.games[key].fps / .res); sin ellos, lo de serie de Ajustes (fpsObj.fps / .res,
// 0 = los Hz y la resolución de la pantalla). Con FPS objetivo en un juego, su objetivo es el límite: el puesto a mano en el menú rápido
// solo vale en los juegos sin FPS objetivo (isActive / limitFor, para lib/perf.js y el menú rápido). Y el RTX HDR, también en las apps de
// vídeo (abajo, «RTX HDR en las apps de vídeo»)
const { execFile } = require('child_process');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const optiscaler = require('./optiscaler');

let deps = null;   // { readJ, writeJ, log, perf, screen: () => ({ w, h, hz }), game: key => g, gameExes: async key => [rutas], running: () => [keys], send }
let st = null, saveT = null;
const STATE = 'fpsobj.json';

// Ajustes del perfil del driver de NVIDIA (NvApiDriverSettings.h de github.com/NVIDIA/nvapi; los ocultos, con «ex»)
const ID = {
  SR_ON: 0x10E41E01,       // Enable DLSS-SR override: la DLL de DLSS más nueva del driver, aunque el juego traiga una vieja
  SR_PRESET: 0x10E41DF3,   // Override DLSS-SR presets: 0x00FFFFFF = el último modelo («Latest»)
  SR_MODE: 0x10AFB768,     // Override DLSS-SR performance mode: 0 Rendimiento, 1 Equilibrado, 2 Calidad, 3 lo del juego, 4 DLAA, 5 Ultra rendimiento
  FG_ON: 0x10E41E03,       // Enable DLSS-FG override (la DLL de generación más nueva)
  MFG: 0x104D6667,         // Override DLSSG multi-frame count (1 = x2, 2 = x3, 3 = x4; RTX 50)
  // (la generación dinámica -NGX_DLSSG_MODE 4 y su objetivo, 0x10308298 / 0x10CF4125- no se usa: solo RTX 50 y aquí no se ha podido probar)
  FRL: 0x10835002,         // Frame Rate Limiter («Velocidad máxima de fotogramas»)
  SM: 0xB0D384C0,          // Smooth Motion (oculto: NvAPI_DRS_SetSettingEx, como la app de NVIDIA y Playnido Capture)
  ULL_CPL: 0x0005F543,     // Modo de baja latencia: 0 no, 1 sí, 2 ultra (oculto)
  ULL_ON: 0x10835000,      // ... activado (oculto)
};
// RTX HDR de los juegos (el del driver, como lo pone la app de NVIDIA; los mismos ids que Playnido Capture, src\Lanzador\ImagenCe.cs).
// Sin administrador el driver no deja poner «Allow» ni «Driver Flags», así que lo aplica el overlay de la app de NVIDIA: hace falta tenerla
// (con su overlay). Van con NvAPI_DRS_SetSettingEx (ex), como en la capturadora. (el usuario: «da opcion de activar rtx hdr en los juegos»)
const HDR_ID = { ON: 0x00DD48FB, PEAK: 0x00DD48FC, GRAY: 0x00DD48FD, CONTRAST: 0x00DD48FE, SAT: 0x00DD48FF, FILTERS: 0x00980896 };
const HDR_DRIVER_MIN = 55152, HDR_WIN_MIN = 22621;
const SR_MODE_V = { p: 0, b: 1, q: 2, dlaa: 4, up: 5 };
const RATIO = { native: 1, dlaa: 1, q: 2 / 3, b: 0.58, p: 0.5, up: 1 / 3 };
const OWN = 'Playnido · ';   // (el prefijo de los perfiles que crea Playnido: NvProf.OwnPrefix)

// ---------- estado y ajustes ----------
function load() {
  if (!st) {
    st = deps.readJ(STATE, {}) || {};
    // (un fpsobj.json roto o de otra versión: lo que no sea lo esperado, vacío; el diario solo si es un diario)
    if (typeof st !== 'object' || Array.isArray(st)) st = {};
    for (const k of ['games', 'journal']) if (!st[k] || typeof st[k] !== 'object' || Array.isArray(st[k])) st[k] = {};
  }
  return st;
}
function save(now) {
  clearTimeout(saveT);
  const w = () => { try { deps.writeJ(STATE, st); } catch (e) { deps.log(e); } };
  if (now) w(); else saveT = setTimeout(w, 1200);
}
// (hdrApps: el RTX HDR también en las apps de vídeo; v: la versión de estos ajustes, ver migrate)
const DEF = { on: false, fps: 0, res: 0, fg: true, os: false, hdr: false, hdrApps: false, games: {} };
function cfg() { const c = deps.readJ('config.json', {}); return Object.assign({}, DEF, c.fpsObj || {}, { games: (c.fpsObj && c.fpsObj.games) || {} }); }
// (10-12-2026) Ajustes de antes de los FPS por juego (sin «v»): los FPS y la resolución de Ajustes siguen siendo lo de serie y lo
// aprendido en cada juego vale igual (el objetivo y la resolución van en su firma, como antes). Solo se quita lo que no valga y se apunta
// la versión; lo demás (fpsobj.json: lo medido y el diario) no cambia
function migrate() {
  try {
    const c = deps.readJ('config.json', {}), o = c && c.fpsObj;
    if (!o || typeof o !== 'object' || o.v >= 2) return;
    if (!o.games || typeof o.games !== 'object' || Array.isArray(o.games)) o.games = {};
    for (const [k, gs] of Object.entries(o.games)) {
      if (!gs || typeof gs !== 'object') { delete o.games[k]; continue; }
      for (const f of ['fps', 'res']) if (f in gs && !(+gs[f] > 0)) delete gs[f];
    }
    o.fps = Math.max(0, +o.fps || 0); o.res = Math.max(0, +o.res || 0); o.v = 2;
    deps.writeJ('config.json', c);
  } catch (e) { deps.log(e); }
}
function setCfg(fn) { const c = deps.readJ('config.json', {}); c.fpsObj = Object.assign({}, DEF, c.fpsObj || {}); c.fpsObj.games = c.fpsObj.games || {}; fn(c.fpsObj); c.fpsObj.v = 2; deps.writeJ('config.json', c); return c.fpsObj; }
const gst = key => { load(); return st.games[key] || (st.games[key] = {}); };
// (el límite que el usuario ha puesto a este juego en el menú rápido -lib/perf.js, config.json › perf.limits-; 0 = ninguno)
const manualOf = key => { try { return Math.max(0, +(((deps.readJ('config.json', {}).perf || {}).limits || {})[key]) || 0); } catch { return 0; } };
const log = m => deps.log('[fps objetivo] ' + m);   // (una línea en error.log; los fallos de verdad van con su Error y su traza)

// ---------- perf.exe (native/perf: --gpus, --drs) ----------
function perfRun(args, input, ms) {
  const exe = deps.perf.exePath && deps.perf.exePath();
  if (!exe) return Promise.resolve(null);
  return deps.perf.drsLock(() => new Promise(res => {
    let file = null;
    try {
      if (input) { file = path.join(deps.dir, 'fpsobj-' + args[args.length - 1] + '.json'); fs.writeFileSync(file, JSON.stringify(input)); }
    } catch (e) { deps.log(e); return res(null); }
    execFile(exe, file ? [...args, file] : args, { windowsHide: true, timeout: ms || 15000, maxBuffer: 4 << 20 }, (err, out) => {
      if (file) try { fs.unlinkSync(file); } catch {}
      const line = String(out || '').split(/\r?\n/).find(l => l.startsWith('{'));
      let j = null; try { j = line ? JSON.parse(line) : null; } catch {}
      if (!j && err) log(args.join(' ') + ': ' + (err.message || err));
      res(j);
    });
  }));
}

// ---------- la gráfica ----------
// Potencia aproximada frente a una RTX 4060 (1,0), la misma tabla que Playnido Capture (src\Deteccion\Gpu.cs) con más modelos viejos,
// para leer los requisitos de Steam. Lo que manda luego es lo medido en cada juego.
const GPU_IDX = [
  ['RTX 5090', 3.8], ['RTX 5080', 2.6], ['RTX 5070 TI', 2.3], ['RTX 5070', 1.75], ['RTX 5060 TI', 1.4], ['RTX 5060', 1.2], ['RTX 5050', 0.95],
  ['RTX 4090', 3.1], ['RTX 4080 SUPER', 2.4], ['RTX 4080', 2.35], ['RTX 4070 TI SUPER', 2.05], ['RTX 4070 TI', 1.9], ['RTX 4070 SUPER', 1.75],
  ['RTX 4070', 1.5], ['RTX 4060 TI', 1.2], ['RTX 4060', 1.0], ['RTX 4050', 0.8],
  ['RTX 3090 TI', 1.9], ['RTX 3090', 1.75], ['RTX 3080 TI', 1.7], ['RTX 3080', 1.5], ['RTX 3070 TI', 1.22], ['RTX 3070', 1.15], ['RTX 3060 TI', 1.0],
  ['RTX 3060', 0.78], ['RTX 3050', 0.55], ['TITAN RTX', 1.25], ['RTX 2080 TI', 1.2], ['RTX 2080 SUPER', 1.0], ['RTX 2080', 0.95],
  ['RTX 2070 SUPER', 0.88], ['RTX 2070', 0.78], ['RTX 2060 SUPER', 0.72], ['RTX 2060', 0.62],
  ['GTX 1080 TI', 0.95], ['GTX 1080', 0.7], ['GTX 1070 TI', 0.62], ['GTX 1070', 0.55], ['GTX 1660 SUPER', 0.5], ['GTX 1660 TI', 0.5], ['GTX 1660', 0.47],
  ['GTX 1650 SUPER', 0.38], ['GTX 1650', 0.3], ['GTX 1060', 0.4], ['GTX 1050 TI', 0.27], ['GTX 1050', 0.22], ['GTX 980 TI', 0.45], ['GTX 980', 0.38],
  ['GTX 970', 0.33], ['GTX 960', 0.22], ['GTX 780', 0.22], ['GTX 770', 0.18], ['GTX 760', 0.15], ['GTX 750 TI', 0.11], ['GTX 660', 0.11],
  ['RX 9070 XT', 2.4], ['RX 9070', 2.1], ['RX 9060 XT', 1.3], ['RX 9060', 1.1],
  ['RX 7900 XTX', 2.55], ['RX 7900 XT', 2.2], ['RX 7900 GRE', 1.85], ['RX 7800 XT', 1.7], ['RX 7700 XT', 1.45], ['RX 7600 XT', 1.05], ['RX 7600', 1.0],
  ['RX 6950 XT', 1.85], ['RX 6900 XT', 1.75], ['RX 6800 XT', 1.65], ['RX 6800', 1.45], ['RX 6750 XT', 1.2], ['RX 6700 XT', 1.15], ['RX 6700', 1.12],
  ['RX 6650 XT', 1.0], ['RX 6600 XT', 0.95], ['RX 6600', 0.88], ['RX 6500', 0.4], ['RX 5700 XT', 0.9], ['RX 5700', 0.85], ['RX 5600', 0.7],
  ['RX 5500', 0.45], ['VEGA 64', 0.55], ['VEGA 56', 0.5], ['RX 590', 0.48], ['RX 580', 0.45], ['RX 570', 0.38], ['RX 480', 0.43], ['RX 470', 0.36],
  ['R9 390', 0.35], ['R9 290', 0.3], ['R9 280', 0.22], ['R9 380', 0.25], ['HD 7970', 0.22], ['HD 7870', 0.15],
  // (más viejas: los juegos de hace 10-15 años piden estas, y sin ellas sus requisitos no se podían leer)
  ['GTX 950', 0.17], ['GTX 750', 0.09], ['GTX 690', 0.2], ['GTX 680', 0.17], ['GTX 670', 0.15], ['GTX 660 TI', 0.13], ['GTX 650 TI', 0.08],
  ['GTX 650', 0.06], ['GTX 590', 0.14], ['GTX 580', 0.12], ['GTX 570', 0.1], ['GTX 560 TI', 0.085], ['GTX 560', 0.075], ['GTX 550 TI', 0.05],
  ['GTX 480', 0.1], ['GTX 470', 0.085], ['GTX 465', 0.075], ['GTX 460', 0.07], ['GTS 450', 0.04], ['GTX 295', 0.06], ['GTX 285', 0.045],
  ['GTX 280', 0.04], ['GTX 275', 0.04], ['GTX 260', 0.035], ['GTS 250', 0.025], ['9800', 0.025], ['8800', 0.02], ['GT 1030', 0.07], ['GT 730', 0.025],
  ['GTX TITAN X', 0.45], ['GTX TITAN', 0.2], ['R9 FURY', 0.42], ['R9 NANO', 0.4], ['R9 390X', 0.37], ['R9 290X', 0.32], ['R9 380X', 0.27],
  ['R9 270X', 0.15], ['R9 270', 0.14], ['R7 370', 0.13], ['R7 265', 0.12], ['R7 260X', 0.09], ['R7 260', 0.08], ['R7 250', 0.05],
  ['RX 560', 0.14], ['RX 550', 0.09], ['RX 460', 0.13], ['HD 7950', 0.19], ['HD 7850', 0.13], ['HD 7790', 0.1], ['HD 7770', 0.08],
  ['HD 7750', 0.06], ['HD 6990', 0.15], ['HD 6970', 0.11], ['HD 6950', 0.1], ['HD 6870', 0.08], ['HD 6850', 0.07], ['HD 6790', 0.06],
  ['HD 6770', 0.045], ['HD 5970', 0.13], ['HD 5870', 0.08], ['HD 5850', 0.07], ['HD 5830', 0.06], ['HD 5770', 0.045], ['HD 5750', 0.04],
  ['HD 4890', 0.045], ['HD 4870', 0.04], ['HD 4850', 0.035], ['HD 3870', 0.02], ['HD 3850', 0.018],
  ['890M', 0.4], ['880M', 0.35], ['780M', 0.3], ['760M', 0.25], ['680M', 0.25],
  ['ARC B580', 0.95], ['ARC B570', 0.85], ['ARC A770', 0.9], ['ARC A750', 0.8], ['ARC A580', 0.7], ['ARC A380', 0.3], ['ARC 140V', 0.35],
  ['IRIS XE', 0.12], ['UHD', 0.06],
].sort((a, b) => b[0].length - a[0].length);   // (los nombres largos primero: «RTX 4060 TI» antes que «RTX 4060»)
const upName = n => ' ' + String(n || '').toUpperCase().replace(/\(TM\)|\(R\)|®|™/g, '').replace(/GEFORCE|RADEON|NVIDIA|AMD|INTEL/g, ' ').replace(/[-_]/g, ' ')
  .replace(/\b(RTX|GTX|GTS|GT|RX|HD)(\d)/g, '$1 $2')   // (en los requisitos de Steam a veces va todo junto: «GeForce GTX660»)
  .replace(/\s+/g, ' ') + ' ';
// (el modelo dentro de un texto: «RTX 4060 TI» en « RTX 4060 TI 8GB », «GTX 1060/RX 580», «RTX 2070,» …)
const hasModel = (n, k) => [' ', 'GB', ',', '/', ')'].some(e => n.includes(' ' + k + e));
function idxOf(name) {
  const n = upName(name);
  for (const [k, v] of GPU_IDX) if (hasModel(n, k)) return v * (/LAPTOP|MOBILE|MAX Q/.test(n) ? 0.75 : 1);
  return 0;
}
function famOf(g) {
  const n = upName(g.name);
  if (g.vendor === 'nvidia') {
    const a = g.arch || 0;
    const rtx = / RTX /.test(n) || / TITAN RTX/.test(n);
    if (!rtx) return 'gtx';
    if (a >= 0x1A0 || / RTX 50/.test(n)) return 'rtx50';
    if (a >= 0x190 || / RTX 40/.test(n)) return 'rtx40';
    if (a >= 0x170 || / RTX 30/.test(n)) return 'rtx30';
    return 'rtx20';
  }
  if (g.vendor === 'amd') { const m = n.match(/ RX (\d{4})/); const num = m ? +m[1] : 0; return num >= 9000 ? 'rdna4' : num >= 7000 ? 'rdna3' : num >= 6000 ? 'rdna2' : num >= 5000 ? 'rdna1' : 'amd'; }
  if (g.vendor === 'intel') return / ARC /.test(n) ? 'arc' : 'intel';
  return 'other';
}
// La gráfica con la que se juega (la NVIDIA si hay, si no la de más VRAM) y lo que su driver sabe hacer. Se mira al arrancar (una vez por
// driver nuevo) y se guarda.
let capsP = null;
async function caps(force) {
  load();
  if (st.caps && !force && Date.now() - (st.caps.at || 0) < 7 * 864e5) return st.caps;
  if (capsP) return capsP;
  capsP = (async () => {
    const [d, nv] = await Promise.all([perfRun(['--gpus'], null, 10000), perfRun(['--drs', 'caps'], null, 10000)]);
    const V = { 0x10de: 'nvidia', 0x1002: 'amd', 0x1022: 'amd', 0x8086: 'intel' };
    const list = ((d && d.gpus) || []).map(x => ({ name: x.name, vendor: V[x.ven] || 'other', vram: x.vramMB || 0 }));
    let g = list.find(x => x.vendor === 'nvidia') || list.sort((a, b) => b.vram - a.vram)[0] || null;
    const c = { at: Date.now(), gpu: null, nv: null };
    if (g) {
      if (g.vendor === 'nvidia' && nv && nv.ok) {
        const ng = (nv.gpus || [])[0] || {};
        g = Object.assign({}, g, { arch: ng.arch || 0, vram: ng.vramMB || g.vram });
        c.nv = { driver: nv.driver || 0, settings: nv.settings || [], ex: !!nv.ex };
      }
      g.fam = famOf(g); g.idx = idxOf(g.name) || ({ rtx50: 1.3, rtx40: 1.0, rtx30: 0.8, rtx20: 0.65, gtx: 0.4, rdna4: 1.5, rdna3: 1.1, rdna2: 0.9, rdna1: 0.6, arc: 0.6, intel: 0.12 }[g.fam] || 0.3);
      c.gpu = g;
    }
    // (si cambia el driver, lo que se sabía de Smooth Motion se vuelve a probar)
    if (st.caps && st.caps.nv && c.nv && st.caps.nv.driver !== c.nv.driver) { delete st.smBroken; delete st.smFrlOut; delete st.smEtwOut; }
    st.caps = c; save();
    return c;
  })().finally(() => { capsP = null; });
  return capsP;
}
// Lo que se puede usar con esta gráfica y este driver
function feats(c) {
  const g = (c && c.gpu) || {}, nv = (c && c.nv) || null;
  const has = id => !!(nv && (nv.settings || []).includes(id >>> 0));
  const rtx = /^rtx/.test(g.fam || '');
  const f = {
    dlss: g.vendor === 'nvidia' && rtx && has(ID.SR_MODE) && has(ID.SR_ON),
    dlssg: g.vendor === 'nvidia' && (g.fam === 'rtx40' || g.fam === 'rtx50') && has(ID.FG_ON),
    mfg: g.vendor === 'nvidia' && g.fam === 'rtx50' && has(ID.MFG),
    // Smooth Motion: RTX 50 desde el 571.86 y RTX 40 desde los drivers de finales de 2025 (umbral aproximado, como en Playnido Capture);
    // es un ajuste oculto: si el driver no lo acepta, se apunta y no se vuelve a ofrecer con ese driver
    sm: g.vendor === 'nvidia' && !!nv && nv.ex && !st.smBroken && ((g.fam === 'rtx50' && nv.driver >= 57186) || (g.fam === 'rtx40' && nv.driver >= 59000)),
    frl: g.vendor === 'nvidia' && has(ID.FRL),
    ull: g.vendor === 'nvidia' && !!nv && nv.ex,
    capGlobal: g.vendor !== 'nvidia',   // (AMD / Intel: el límite global de perf.js mientras se juega)
    os: optiscaler.ENABLED,
  };
  return f;
}

// RTX HDR en los juegos: si este PC puede (why: por qué no). La pantalla con HDR se mira al abrir el juego (y en Ajustes, si se sabe)
function nvAppDir() {
  for (const b of [process.env.ProgramW6432, process.env.ProgramFiles, 'C:\\Program Files']) {
    if (!b) continue;
    const d = path.join(b, 'NVIDIA Corporation', 'NVIDIA app');
    try { if (fs.existsSync(path.join(d, 'CEF')) || fs.existsSync(d)) return d; } catch {}
  }
  return null;
}
function hdrCan(c) {
  const g = (c && c.gpu) || {}, nv = (c && c.nv) || null;
  if (g.vendor !== 'nvidia') return { ok: false, why: 'nonv' };
  if (!/^rtx/.test(g.fam || '')) return { ok: false, why: 'nortx' };
  if (nv && nv.driver > 0 && nv.driver < HDR_DRIVER_MIN) return { ok: false, why: 'driver' };
  const build = +String(require('os').release()).split('.')[2] || 0;
  if (build > 0 && build < HDR_WIN_MIN) return { ok: false, why: 'win' };
  if (!(nv && nv.ex)) return { ok: false, why: 'driver' };
  if (!nvAppDir()) return { ok: false, why: 'app' };
  return { ok: true };
}
// (en cada juego: 'yes' / 'no' a mano; si no, lo de Ajustes)
const hdrOf = (g, c) => { const v = ((c || cfg()).games[g.key] || {}).hdr; return v === 'yes' ? true : v === 'no' ? false : !!(c || cfg()).hdr; };

// ---------- HDR automático de Windows (Auto HDR): el de los PC sin RTX HDR (sin NVIDIA RTX, o sin la app de NVIDIA o el driver al día) ----------
// (10-12-2026, el usuario: una alternativa al RTX HDR en los PC con AMD o Intel, para los juegos que se abren desde Playnido) Es de
// Windows 11: pasa a HDR los juegos DirectX 11 y 12 que Windows conoce, con el HDR de Windows encendido, y vale desde que se abre el juego.
// Su interruptor es el de Configuración › Pantalla › HDR: HKCU\Software\Microsoft\DirectX\UserGpuPreferences › DirectXUserGlobalSettings
// («clave=valor;», sin administrador). Al abrir el juego, AutoHDREnable=1 -y SwapEffectUpgradeEnable=1 si no estaba, como lo pone
// Configuración- sin tocar lo demás; al cerrarlo, exactamente lo de antes (st.ahdr: lo de antes, apuntado antes de tocarlo; con varios
// juegos abiertos, lo devuelve el último; si el usuario lo ha cambiado mientras, se deja el suyo). Los valores por programa (el .exe) no se
// usan: no están documentados. La opción es la misma que la del RTX HDR (fpsObj.hdr y «hdr» de cada juego): en cada PC, el que haya
const AHDR_KEY = 'HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences', AHDR_VAL = 'DirectXUserGlobalSettings', AHDR_WIN_MIN = 22000;
const winBuild = () => +String(require('os').release()).split('.')[2] || 0;
function ahdrCan(c) {
  // (NVIDIA RTX que puede: el RTX HDR, que se ve mejor. Si le falta algo -la app de NVIDIA, el driver al día-, este, que no depende de la gráfica)
  if (hdrCan(c).ok) return { ok: false, why: 'rtx' };
  const b = winBuild(); if (b > 0 && b < AHDR_WIN_MIN) return { ok: false, why: 'win11' };
  return { ok: true };
}
const isRtx = c => { const g = (c && c.gpu) || {}; return g.vendor === 'nvidia' && /^rtx/.test(g.fam || ''); };
// (el HDR de los juegos en este PC: 'rtx' -NVIDIA RTX-, 'auto' -el de Windows- o null; hdrNo, por qué no: en NVIDIA RTX, lo del RTX HDR)
const hdrKindOf = c => hdrCan(c).ok ? 'rtx' : ahdrCan(c).ok ? 'auto' : null;
const hdrNo = c => isRtx(c) ? hdrCan(c).why : ahdrCan(c).why;
// (AutoHDREnable a 1 o 0 sin tocar lo demás -el orden y los otros «clave=valor»- y con el «;» del final)
function ahdrStr(v, on) {
  const out = []; let seen = false, swap = false;
  for (const p of String(v || '').split(';').map(s => s.trim()).filter(Boolean)) {
    const k = p.split('=')[0].trim().toLowerCase();
    if (k === 'autohdrenable') { if (!seen) out.push('AutoHDREnable=' + (on ? 1 : 0)); seen = true; continue; }
    if (k === 'swapeffectupgradeenable') swap = true;
    out.push(p);
  }
  if (!seen) out.push('AutoHDREnable=' + (on ? 1 : 0));
  if (on && !swap) out.push('SwapEffectUpgradeEnable=1');
  return out.join(';') + ';';
}
const regRun = args => new Promise(r => execFile('reg', args, { windowsHide: true, timeout: 8000, maxBuffer: 1 << 20 }, (e, out) => r({ ok: !e, out: String(out || '') })));
// (lo que hay ahora: key, si existe la clave; val, el texto -null sin el valor-; type, su tipo. null = no se ha podido leer, o es de un
// tipo que no se sabría dejar igual: entonces no se toca)
async function ahdrRead() {
  const r = await regRun(['query', AHDR_KEY, '/v', AHDR_VAL]);
  if (r.ok) {
    const line = r.out.split(/\r?\n/).find(l => l.startsWith('    ' + AHDR_VAL + '    '));
    const m = line && line.match(/^ {4}DirectXUserGlobalSettings {4}(REG_SZ|REG_EXPAND_SZ)(?: {4}(.*))?$/);
    return m ? { key: true, val: m[2] || '', type: m[1] } : null;
  }
  if ((await regRun(['query', AHDR_KEY])).ok) return { key: true, val: null };
  // (ni la clave: lo normal si nunca se ha tocado -si se puede leer la de encima-; si tampoco, algo raro: no se toca)
  return (await regRun(['query', 'HKCU\\Software\\Microsoft'])).ok ? { key: false, val: null } : null;
}
async function ahdrWrite(o) {
  const r = o.val == null ? await regRun(['delete', AHDR_KEY, '/v', AHDR_VAL, '/f']) : await regRun(['add', AHDR_KEY, '/v', AHDR_VAL, '/t', o.type || 'REG_SZ', '/d', o.val, '/f']);
  if (!r.ok && o.val != null) return false;
  // (la clave la creó Playnido y se ha quedado vacía -sin valores ni subclaves-: fuera también, como estaba)
  if (o.key === false) { const q = await regRun(['query', AHDR_KEY]); if (q.ok && !q.out.split(/\r?\n/).some(l => /^ {4}\S/.test(l) || (/^HKEY_/i.test(l) && l.trim().toLowerCase() !== 'hkey_current_user\\software\\microsoft\\directx\\usergpupreferences'))) await regRun(['delete', AHDR_KEY, '/f']); }
  const c = await ahdrRead();
  return !!c && c.val === o.val;
}
// (encenderlo para un juego: el primero guarda lo de antes; los demás solo se apuntan -j.ahdr-)
async function ahdrOn() {
  if (st.ahdr) return true;
  const o = await ahdrRead(); if (!o) return false;
  const v = ahdrStr(o.val, true);
  st.ahdr = { orig: o, set: v }; save(true);   // (antes de escribir: si Playnido se cae, se deja como estaba al volver a abrirlo)
  if (o.val === v) return true;
  if (await ahdrWrite({ key: true, val: v, type: o.type })) { log('HDR automático de Windows encendido (antes: ' + (o.val == null ? 'sin valor' : JSON.stringify(o.val)) + ')'); return true; }
  await ahdrWrite(o).catch(() => {}); delete st.ahdr; save(true);
  return false;
}
// (al quitar lo de un juego: si ningún otro lo sigue usando, lo de antes; si el usuario lo ha cambiado mientras, el suyo. false = no se ha
// podido: queda en el diario para la próxima vez)
async function ahdrOff(key) {
  if (!st.ahdr) return true;
  if (Object.keys(st.journal).some(k => k !== key && st.journal[k] && st.journal[k].ahdr)) return true;
  const a = st.ahdr, cur = await ahdrRead();
  if (!cur) return false;
  if (cur.val === a.set && cur.val !== a.orig.val) {
    if (!(await ahdrWrite(a.orig))) { log('HDR automático de Windows: no se ha podido dejar como estaba'); return false; }
    log('HDR automático de Windows: como estaba');
  } else if (cur.val !== a.set) log('HDR automático de Windows: cambiado mientras por el usuario, se deja el suyo');
  delete st.ahdr; save(true);
  return true;
}
// La pantalla donde se juega (la de Playnido): la que tiene su tamaño, si no la principal
async function gameDisplay() {
  if (!deps.display) return null;
  const l = await deps.display.list().catch(() => null);
  return Array.isArray(l) && l.length ? pickDisplay(l) : null;
}
function pickDisplay(l) {
  const s = screenNow();
  return l.find(d => d.cur && d.cur[0] === s.w && d.cur[1] === s.h && d.primary) || l.find(d => d.cur && d.cur[0] === s.w && d.cur[1] === s.h) || l.find(d => d.primary) || l[0];
}
// (para Ajustes: las pantallas de hace menos de 20 s, que cada vez es una consulta a Windows; para encender o apagar el HDR, siempre al día)
let dispC = null, dispAt = 0;
async function dispCached() {
  if (dispC && Date.now() - dispAt < 20e3) return dispC;
  const l = deps.display ? await deps.display.list().catch(() => null) : null;
  if (Array.isArray(l) && l.length) { dispC = l; dispAt = Date.now(); }
  return dispC;
}
// (¿alguien más del diario -un juego con RTX HDR, las apps de vídeo- tiene el HDR de esa pantalla encendido por Playnido? Entonces no se
// apaga al quitar lo de este, y quien llega con él ya encendido por Playnido se apunta también: lo apaga el último)
const hdrOwned = (dev, but) => Object.keys((st && st.journal) || {}).some(k => k !== but && st.journal[k] && st.journal[k].hdrWin === dev);
// (¿la pantalla tiene HDR? La que lo tiene encendido, también: 10-12-2026, la tele del usuario -Panasonic, Windows 11- con el HDR
// encendido decía «no admite color avanzado» -DISPLAYCONFIG_GET_ADVANCED_COLOR_INFO 0x2: el bit de admitido a 0 y el de activado a 1- y el
// RTX HDR no se ponía por «Tu pantalla no tiene HDR». Encenderlo -setHdr- sigue pidiendo lo de lib/display.js)
const hdrSup = d => !!(d && d.hdr && (d.hdr.sup || d.hdr.on));

// ---------- la pantalla: FPS y resoluciones que se pueden elegir ----------
const FPS_STEPS = [30, 40, 45, 50, 60, 72, 75, 90, 100, 120, 144, 165, 170, 175, 180, 200, 240, 280, 300, 360];
function screenNow() { let s = null; try { s = deps.screen(); } catch {} return s && s.h ? s : { w: 1920, h: 1080, hz: 60 }; }
function fpsOptions(s) {
  const hz = Math.round(s.hz || 60);
  const l = FPS_STEPS.filter(x => x <= hz + 0.5);
  if (!l.includes(hz)) l.push(hz);
  return l.sort((a, b) => a - b);
}
function resOptions(s) { return [2160, 1440, 1080, 720].filter(h => h <= s.h + 8).concat(s.h > 2160 + 8 || ![2160, 1440, 1080, 720].includes(s.h) ? [s.h] : []).sort((a, b) => b - a); }
// (gs: lo de ese juego -su ficha-; si no lo lleva, lo de serie de Ajustes; si tampoco, los Hz y la resolución de la pantalla)
function targetOf(c, s, gs) { const o = fpsOptions(s), v = gs && +gs.fps > 0 ? +gs.fps : +c.fps || 0; return v > 0 ? Math.min(v, o[o.length - 1]) : Math.round(s.hz || 60); }
function resOf(c, s, gs) { const v = gs && +gs.res > 0 ? +gs.res : +c.res || 0; return v > 0 ? Math.min(v, s.h) : s.h; }
// (un paso arriba o abajo en una lista de valores de menor a mayor, desde v -que puede no estar en ella-)
function stepIn(list, v, dir) {
  const l = [...new Set(list)].sort((a, b) => a - b);
  if (dir > 0) { const n = l.find(x => x > v); return n != null ? n : l[l.length - 1]; }
  const b = l.filter(x => x < v); return b.length ? b[b.length - 1] : l[0];
}

// ---------- lo que trae el juego (su carpeta) ----------
// (los .exe que no son el juego: instaladores, informes de fallos, antitrampas, lanzadores de tiendas…; el nombre sin «.exe»)
const HELPER_EXE = /^(unins.*|.*crash_?(report|handler|sender|dump|upload|pad).*|crashpad.*|.*report(er)?|.*redist.*|setup.*|.*install(er)?.*|.*updater?|.*patcher|.*helper|cefsharp.*|.*cefsubprocess|.*webhelper|qtwebengineprocess|easyanticheat.*|battleye.*|be(service|launcher|daemon).*|.*anticheat.*|dxsetup|dxwebsetup|dotnet.*|.*prereq.*|bssndrpt.*|quicksfv|.*benchmark.*|.*config(urator)?|.*settings|.*editor|.*dedicated.*|(.*[-_ .])?server|.*(game|dedicated)server|.*uploader|activation.*|touchup|cleanup|.*bootstrapper|sentry.*|bugsplat.*|steamerrorreporter.*|link2ea|eadesktop|origin(thinsetup)?|upc|uplaywebcore|ubisoftconnect|epicgameslauncher|galaxyclient.*|vulkan-?1|vkcube|physx.*|oalinst|vc_?redist.*)$/i;
const AC_RX = /easyanticheat|battleye|\bbe(service|launcher|daemon)|vanguard|\bvgc\b|mhyprot|xigncode|gameguard|nprotect|pnkbstr|punkbuster|eaanticheat|anticheatexpert|blackcipher|hackshield|equ8|denuvo.?anti|anti.?cheat|kprotect|randgrid|faceit|tenprotect|\bace.?base|start_protected_game/i;
// (carpetas sin nada que mirar: vídeos, idiomas, partidas guardadas, instaladores…)
const SKIP_DIR = /^(\..*|__.*|_commonredist|commonredist|redist|redistributables?|directx|vcredist|prereq.*|support|movies|videos?|cinematics|localization|shadercache|saved|logs?|crashreportclient|streamingassets|soundbanks?|audio|music|sound|wwise|fmod)$/i;
// Recorre la carpeta del juego por niveles (primero lo de arriba: el .exe), sin pasarse: hasta 9 niveles (los plugins de Unreal con DLSS
// van hondos: Engine\Plugins\Marketplace\DLSS\Binaries\ThirdParty\Win64) y como mucho 9000 entradas
async function scanDir(dir) {
  const out = { dlss: false, dlssg: false, dlssd: false, fsr: false, fsrfg: false, xess: false, sl: false, ac: [], ue: false, unity: false, exes: [] };
  if (!dir) return out;
  let seen = 0;
  let level = [dir];
  for (let depth = 0; depth <= 9 && level.length && seen < 9000; depth++) {
    const next = [];
    for (const d of level) {
      if (seen >= 9000) break;
      let ents; try { ents = await fsp.readdir(d, { withFileTypes: true }); } catch { continue; }
      for (const e of ents) {
        if (++seen > 9000) break;
        const n = e.name, ln = n.toLowerCase(), full = path.join(d, n);
        if (AC_RX.test(ln) && out.ac.length < 6 && !out.ac.includes(n)) out.ac.push(n);
        if (e.isDirectory()) { if (!SKIP_DIR.test(ln)) next.push(full); continue; }
        if (!e.isFile()) continue;
        scanFile(out, n, ln, full, depth);
      }
    }
    level = next;
  }
  await Promise.all(out.exes.map(async x => { try { x.size = (await fsp.stat(x.p)).size; } catch { x.size = 0; } }));
  // (los .exe más probables: el de Unreal «-Win64-Shipping», los de arriba y los grandes; 6 como mucho)
  const ship = p => /-win64-shipping\.exe$|-wingdk-shipping\.exe$/i.test(p) ? 1 : 0;
  out.exes = out.exes.filter(x => x.size >= 100 * 1024).sort((a, b) => (ship(b.p) - ship(a.p)) || (a.depth - b.depth) || (b.size - a.size)).slice(0, 6).map(x => x.p);
  return out;
}
// (lo que dice cada archivo: qué escalado y qué generación trae el juego, el motor y sus .exe)
function scanFile(out, n, ln, full, depth) {
  if (ln === 'nvngx_dlss.dll' || ln === 'sl.dlss.dll') out.dlss = true;
  else if (ln === 'nvngx_dlssg.dll' || ln === 'sl.dlss_g.dll') out.dlssg = true;
  else if (ln === 'nvngx_dlssd.dll') out.dlssd = true;
  else if (/^(ffx_fsr2_api_x64|ffx_fsr2_api_dx12_x64|ffx_fsr2_api_vk_x64|amd_fidelityfx_dx12|amd_fidelityfx_vk|amd_fidelityfx_upscaler_dx12|ffx_fsr3upscaler_x64|ffx_backend_dx12_x64)\.dll$/.test(ln)) out.fsr = true;
  else if (/^(amd_fidelityfx_framegeneration_dx12|ffx_frameinterpolation_x64|ffx_opticalflow_x64)\.dll$/.test(ln)) out.fsrfg = true;
  else if (/^libxess(_dx11)?\.dll$/.test(ln)) out.xess = true;
  else if (ln === 'sl.interposer.dll') out.sl = true;
  else if (ln === 'unityplayer.dll') out.unity = true;
  if (/-win64-shipping\.exe$|-wingdk-shipping\.exe$/.test(ln)) out.ue = true;
  if (ln.endsWith('.exe') && out.exes.length < 60 && !HELPER_EXE.test(ln.slice(0, -4).replace(/-win64-shipping$|-wingdk-shipping$/, ''))) out.exes.push({ p: full, depth });
}
async function tech(g, force) {
  const s = gst(g.key);
  const dir = gameDir(g);
  if (!dir) return s.tech || null;
  let mt = 0; try { mt = (await fsp.stat(dir)).mtimeMs; } catch { return s.tech || null; }
  if (!force && s.tech && s.tech.mt === mt && Date.now() - (s.tech.at || 0) < 3 * 864e5) return s.tech;
  const t = await scanDir(dir).catch(() => null);
  if (!t) return s.tech || null;
  t.mt = mt; t.at = Date.now();
  s.tech = t; save();
  return t;
}
function gameDir(g) {
  if (!g || !g.dir) return null;
  const d = String(g.dir);
  return /\.exe$/i.test(d) ? path.dirname(d) : d;
}

// ---------- los requisitos y las categorías de Steam (una vez por juego; sin conexión, lo guardado) ----------
const steamId = g => g && g.store === 'steam' && /^\d+$/.test(String(g.id)) ? String(g.id) : null;
function reqParse(html) {
  const txt = String(html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/li>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
  const m = txt.match(/(Graphics|Video Card|Video|GPU|Gráficos|Tarjeta gráfica)\s*:\s*([^\n]+)/i);
  const line = m ? m[2] : '';
  const n = upName(line);
  let best = 0, nvidia = 0;
  for (const [k, v] of GPU_IDX) if (hasModel(n, k)) { best = Math.max(best, v); if (/^(RTX|GTX|GTS|GT |TITAN|9800|8800)/.test(k)) nvidia = Math.max(nvidia, v); }
  // (una de otra generación vieja que no está en la tabla -«GeForce 7900», «Radeon X1950», «HD Graphics 3000»…-: muy poca potencia)
  if (!best && /\b(GTX|GTS|GT)\s?\d{3}\b|\b[5-9]\d00\s?(GT|GS|GTS|GTX|ULTRA)?\b|\bHD\s?[2-7]\d{3}\b|\bX[1-9]\d{2,3}\b|\bHD GRAPHICS\b|\b(PIXEL )?SHADER (MODEL )?[1-4]/.test(n)) best = 0.03;
  const idx = nvidia || best;
  const res = /\b(4k|2160p?)\b/i.test(txt) ? 2160 : /\b(1440p?|2k|qhd)\b/i.test(txt) ? 1440 : 1080;
  const fm = txt.match(/(\d{2,3})\s*fps/i);
  return { idx, res, fps: fm && +fm[1] >= 30 && +fm[1] <= 144 ? +fm[1] : 60, gpu: line.trim().slice(0, 160) };
}
const reqWait = new Map();
async function steamInfo(g) {
  const id = steamId(g); if (!id) return null;
  const s = gst(g.key);
  if (s.steam && Date.now() - (s.steam.at || 0) < 30 * 864e5) return s.steam;
  if (reqWait.has(id)) return reqWait.get(id);
  const p = (async () => {
    try {
      const r = await fetch(`https://store.steampowered.com/api/appdetails?appids=${id}&filters=basic,categories,genres&l=english`, { headers: { 'User-Agent': 'Playnido/1.0 (Windows game launcher)' }, signal: AbortSignal.timeout(12000) });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json())[id];
      if (!j || !j.success) { s.steam = { at: Date.now(), none: true }; save(); return s.steam; }
      const d = j.data || {}, pr = d.pc_requirements || {};
      const rec = reqParse(pr.recommended || ''), min = reqParse(pr.minimum || '');
      s.steam = { at: Date.now(), req: rec.idx ? rec : min.idx ? Object.assign(min, { min: true }) : null, cats: (d.categories || []).map(x => x.id), genres: (d.genres || []).map(x => String(x.description || '')) };
      save();
      return s.steam;
    } catch { return s.steam || null; }   // (sin conexión: lo que hubiera, o nada)
    finally { reqWait.delete(id); }
  })();
  reqWait.set(id, p);
  return p;
}

// ---------- competitivo u online ----------
const COMP_TITLES = ['rocket league', 'counter strike', 'dota 2', 'valorant', 'league of legends', 'apex legends', 'pubg', 'playerunknown', 'rainbow six', 'overwatch',
  'fortnite', 'call of duty', 'warzone', 'marvel rivals', 'the finals', 'deadlock', 'street fighter', 'tekken', 'mortal kombat', 'team fortress', 'destiny 2',
  'battlefield', 'halo infinite', 'hunt showdown', 'escape from tarkov', 'naraka', 'war thunder', 'world of tanks', 'world of warships', 'splitgate', 'xdefiant',
  'smite', 'paladins', 'dead by daylight', 'ea sports fc', 'fifa', 'nba 2k', 'brawlhalla', 'fall guys', 'guilty gear', 'dragon ball fighterz', 'king of fighters',
  'delta force', 'arena breakout', 'marathon', 'strinova', 'fragpunk', 'mecha break', 'supervive', 'spectre divide', 'rivals of aether', 'granblue fantasy versus',
  'multiversus', '2xko', 'teamfight tactics', 'heroes of the storm', 'starcraft', 'age of empires iv', 'chivalry 2', 'for honor', 'gran turismo', 'iracing', 'trackmania',
  'rematch', 'the bazaar', 'bloodhunt', 'crossfire', 'warframe', 'lost ark', 'black desert', 'new world', 'throne and liberty', 'path of exile'];
const normT = t => String(t || '').replace(/[™®©]/g, '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// Steam: 36 JcJ online, 47 JcJ en LAN, 8 Valve Anti-Cheat, 20 MMO. Y los archivos de antitrampas en la carpeta del juego.
function compOf(g) {
  const s = gst(g.key), t = s.tech || {}, sd = s.steam || {}, cats = sd.cats || [];
  const why = [];
  if ((t.ac || []).length) why.push('ac');
  if (cats.includes(36)) why.push('pvp');
  if (cats.includes(47)) why.push('lan');
  if (cats.includes(8)) why.push('vac');
  if (cats.includes(20)) why.push('mmo');
  const nt = normT(g.title);
  if (COMP_TITLES.some(x => (' ' + nt + ' ').includes(' ' + x + ' '))) why.push('list');
  if (g.store === 'riot') why.push('list');
  const auto = why.length > 0;
  const o = (cfg().games[g.key] || {}).comp;
  return { v: o === 'yes' ? true : o === 'no' ? false : auto, auto, why, over: o === 'yes' || o === 'no' ? o : 'auto', ac: (t.ac || []).length > 0 || cats.includes(8) };
}

// ---------- el plan ----------
const K = 0.8;   // (los FPS no crecen del todo en proporción a los píxeles: parte del trabajo no depende de la resolución)
const pix = h => h * h;
// FPS sin escalar a la resolución de salida, por los requisitos de Steam (los «recomendados» suelen ser 1080p a 60 en alto)
function nativeEst(g, gpu, H) {
  const s = gst(g.key), req = s.steam && s.steam.req;
  let recIdx = req && req.idx > 0 ? req.idx : 0.8, recRes = (req && req.res) || 1080, recFps = (req && req.fps) || 60;
  if (req && req.min) { recIdx *= 1.6; }   // (solo los mínimos: 1080p a 30-60 en bajo; lo recomendado sería bastante más)
  const fpsRec = recFps * (gpu.idx || 0.5) / recIdx;
  return fpsRec * Math.pow(pix(recRes) / pix(H), K);
}
const modeBase = (native, H, mode) => {
  const r = RATIO[mode] || 1;
  return native * Math.pow(1 / (r * r), K) * (mode === 'native' || mode === 'dlaa' ? 1 : 0.9);   // (DLSS cuesta ~10 % a la resolución de salida)
};
const FG_COST = { sm: 0.9, dlssg: 0.88, os: 0.85 };
const cKey = c => c.mode + (c.fg ? '+' + c.fg + (c.mult > 2 ? 'x' + c.mult : '') : '');

function plan(g) {
  const c = cfg(), s = gst(g.key), cp = st.caps || {}, gpu = cp.gpu || { vendor: 'other', idx: 0.5, fam: 'other' }, f = feats(cp);
  const gs = c.games[g.key] || {}, scr = screenNow(), T = targetOf(c, scr, gs), H = resOf(c, scr, gs);
  const t = s.tech || {}, comp = compOf(g);
  // (OptiScaler puesto en este juego: está en su carpeta y el juego lo carga, aunque luego se apague el permiso en Ajustes)
  const osInst = optiscaler.ENABLED && optiscaler.installed(g.key);
  const fgOk = c.fg !== false && gs.fg !== 'no' && !comp.v;
  const hints = [];
  // el escalado: DLSS del driver (si el juego trae DLSS); OptiScaler si está puesto en este juego (sin DLSS del driver); si no, el del juego
  const up = f.dlss && (t.dlss || t.sl) ? 'dlss' : osInst ? 'os' : null;
  if (gpu.vendor === 'nvidia' && /^rtx/.test(gpu.fam) && !(t.dlss || t.sl) && !osInst) hints.push('noDlss');
  if (up === 'dlss') hints.push('dlssInGame');
  if (osInst) hints.push('osInGame');
  // la generación: con OptiScaler puesto, la suya; si no, DLSS FG (si el juego la trae; RTX 40/50), si no Smooth Motion (RTX 40/50); si
  // no hay ninguna, nada
  let fg = null, mult = 2;
  if (fgOk) {
    if (osInst && optiscaler.canFg(g.key)) fg = 'os';
    else if (f.dlssg && t.dlssg) { fg = 'dlssg'; if (f.mfg) mult = Math.max(2, Math.min(4, Math.floor(T / 58))); }
    else if (f.sm) fg = 'sm';
    else if (gpu.vendor === 'amd') hints.push('amdFg');
    else if (gpu.vendor === 'nvidia' || gpu.vendor === 'intel') hints.push('noFg');
  }
  if (fg === 'dlssg') hints.push('fgInGame');
  if (comp.v && gpu.vendor === 'nvidia') hints.push('compLatency');
  // los pasos, de más calidad a más rendimiento (el usuario: DLSS 4 en Rendimiento a 4K está muy bien; antes eso que generar)
  const modes = !up ? ['native'] : H >= 1800 ? ['dlaa', 'q', 'b', 'p'] : H >= 1300 ? ['dlaa', 'q', 'b', 'p'] : ['dlaa', 'q', 'b'];
  if (up && comp.v && !modes.includes('p')) modes.push('p');
  if (up && (gpu.vram || 0) > 0 && gpu.vram <= 8300 && H >= 1800) modes.splice(modes.indexOf('dlaa'), 1);   // (8 GB a 4K: sin DLAA)
  const fgModes = !up ? ['native'] : H >= 1800 ? ['q', 'b', 'p', 'up'] : H >= 1300 ? ['q', 'b', 'p'] : ['q', 'b', 'p'];
  const cands = modes.map(m => ({ mode: m, fg: null, mult: 1 }));
  // (generar solo con 50-60 FPS de base o más: con menos se nota el retraso y salen fallos)
  if (fg && T >= 100) for (const m of fgModes) cands.push({ mode: m, fg, mult: fg === 'dlssg' ? mult : 2 });
  // lo que da cada paso: lo medido en este juego si lo hay (corrige la estimación), si no la estimación
  // (est0: sin requisitos que leer -no es de Steam, o pide una gráfica que no está en la tabla-: la estimación va a ojo hasta medirlo)
  let native = nativeEst(g, gpu, H), src = s.steam && s.steam.req ? 'est' : 'est0';
  const meas = s.meas || {};
  const sig = [T, H, gpu.name, up, fg].join('|');
  for (const k of Object.keys(meas)) {
    const m = meas[k]; if (!m || m.sig !== sig || !(m.base > 0)) continue;
    const mode = k.split('+')[0], n2 = m.base / (modeBase(1, H, mode) * (m.fg ? FG_COST[m.fg] || 0.9 : 1));
    // (con la GPU al máximo, lo medido es lo que da de verdad; si no llegaba al máximo, como poco eso)
    if (m.gpu >= 85) { native = n2; src = 'meas'; } else if (n2 > native) { native = n2; src = 'meas'; }
  }
  const outOf = x => { const b = modeBase(native, H, x.mode) * (x.fg ? FG_COST[x.fg] || 0.9 : 1); return { base: b, out: x.fg ? b * x.mult : b }; };
  for (const x of cands) Object.assign(x, outOf(x), { key: cKey(x) });
  const minBase = x => !x.fg || x.base >= Math.max(50, T / x.mult * 0.95);
  let pick = cands.find(x => x.out >= T * 1.03 && minBase(x)) || cands.filter(minBase).sort((a, b) => b.out - a.out)[0] || cands[cands.length - 1];
  // lo aprendido en este juego (si nada ha cambiado desde entonces) manda sobre la estimación
  if (s.step && s.stepSig === sig) { const l = cands.find(x => x.key === s.step); if (l) { pick = l; src = 'learn'; } }
  // el límite: en el objetivo. Con Smooth Motion, la mitad: el límite del driver va a los FPS del juego y Smooth Motion los dobla (lo que
  // dicen las guías; NVIDIA no lo documenta). Si lo medido dice lo contrario -el juego a la cuarta parte-, desde entonces el objetivo entero
  // (smFrlOut, en learn)
  // (el límite va al perfil del juego en NVIDIA, antes de abrirlo: el driver solo lo lee al arrancar el juego -medido el 10-12-2026:
  // cambiado con el juego abierto no hace nada-. En AMD / Intel lo pone lib/perf.js mientras se juega)
  // (10-12-2026: con FPS objetivo en este juego, su objetivo -elegido en su ficha o en el menú rápido- es el límite y el puesto a mano en
  // el menú rápido no cuenta (allí se bloquea, lib/perf.js con isActive). Sin FPS objetivo en el juego -plan sin escalado, barePlan-, sí)
  const manual = foWants(g, c) ? 0 : manualOf(g.key);
  const capFps = manual ? (f.frl ? manual : 0) : pick.fg === 'sm' && !st.smFrlOut ? Math.round(T / 2) : T;
  return { T, H, gpu: { name: gpu.name, vendor: gpu.vendor, fam: gpu.fam, vram: gpu.vram, idx: gpu.idx }, up, fg, comp, cands: cands.map(x => ({ key: x.key, mode: x.mode, fg: x.fg, mult: x.mult, base: Math.round(x.base), out: Math.round(x.out) })),
    pick: { key: pick.key, mode: pick.mode, fg: pick.fg, mult: pick.mult, base: Math.round(pick.base), out: Math.round(Math.min(pick.out, T)) }, cap: capFps, capBy: !capFps ? (manual ? 'manual' : null) : f.frl ? 'nv' : 'perf',
    src, sig, hints, ull: comp.v && f.ull, osInst, manual };
}
// Lo que va al perfil del driver (NVIDIA)
function drsSet(p) {
  const set = [];
  const add = (id, v, ex) => set.push({ id: id >>> 0, v: v >>> 0, ex: !!ex });
  if (p.up === 'dlss' && p.pick.mode !== 'native') {
    add(ID.SR_ON, 1); add(ID.SR_PRESET, 0x00FFFFFF);
    // (RTX 20/30: el modelo más nuevo cuesta bastante más -sin FP8-; aun así es el que mejor se ve en Rendimiento)
    add(ID.SR_MODE, SR_MODE_V[p.pick.mode] != null ? SR_MODE_V[p.pick.mode] : 3);
  }
  if (p.pick.fg === 'dlssg') {
    add(ID.FG_ON, 1);
    // (RTX 50: x3 o x4 si hace falta para el objetivo; la generación tiene que estar activada en el juego)
    if (p.gpu.fam === 'rtx50' && feats(st.caps).mfg && p.pick.mult > 2) add(ID.MFG, p.pick.mult - 1);
  }
  if (p.pick.fg === 'sm') add(ID.SM, 1, true);
  if (p.capBy === 'nv' && p.cap > 0) add(ID.FRL, p.cap);
  if (p.ull) { add(ID.ULL_CPL, 1, true); add(ID.ULL_ON, 1, true); }
  if (p.hdr) {
    add(HDR_ID.ON, 1, true); add(HDR_ID.PEAK, p.hdr.peak, true); add(HDR_ID.GRAY, p.hdr.gray, true);
    add(HDR_ID.CONTRAST, 100, true); add(HDR_ID.SAT, 100, true); add(HDR_ID.FILTERS, 1, true);
  }
  return set;
}

// ---------- antes de abrir el juego ----------
async function exesFor(g, t) {
  const s = gst(g.key), dir = (gameDir(g) || '').toLowerCase();
  const l = [];
  for (const p of [...(s.exes || []), ...((t && t.exes) || [])]) if (p && /\.exe$/i.test(p) && (!dir || p.toLowerCase().startsWith(dir)) && !l.some(x => x.toLowerCase() === p.toLowerCase())) l.push(p);
  if (g.launch && g.launch.exe && /\.exe$/i.test(g.launch.exe) && !l.some(x => x.toLowerCase() === g.launch.exe.toLowerCase()) && (!dir || g.launch.exe.toLowerCase().startsWith(dir))) l.unshift(g.launch.exe);
  return l.slice(0, 8);
}
let busy = Promise.resolve();
const one = fn => { const p = busy.then(fn, fn); busy = p.catch(() => {}); return p; };
// main.js la llama al darle a Jugar (con un tope de tiempo: el juego se abre igual)
function beforeLaunch(g) { return one(() => beforeLaunchRun(g)).catch(e => { deps.log(e); return null; }); }
// (en cada juego: 'auto' -lo de Ajustes-, 'off' o 'on'; los añadidos a mano -emuladores, programas…- solo si se encienden en su ficha)
const modeOf = (g, c) => { const m = ((c || cfg()).games[g.key] || {}).mode; return m === 'off' || m === 'on' ? m : g.store === 'custom' ? 'off' : 'auto'; };
// (también sin FPS objetivo: el límite de FPS puesto a mano -en NVIDIA va al perfil del juego- y el RTX HDR)
const foWants = (g, c) => !!(c.on && g && modeOf(g, c) !== 'off');
function wants(g) { try { const c = cfg(); return !!g && (foWants(g, c) || manualOf(g.key) > 0 || hdrOf(g, c)); } catch { return false; } }
// (sin FPS objetivo en este juego: un plan sin escalado ni generación, solo con el límite puesto a mano)
function barePlan(g) {
  const f = feats(st.caps || {}), manual = manualOf(g.key);
  return { T: 0, H: 0, gpu: {}, up: null, fg: null, comp: { v: false, why: [] }, cands: [], pick: { key: 'none', mode: 'native', fg: null, mult: 1, base: 0, out: 0 },
    cap: manual && f.frl ? manual : 0, capBy: manual ? (f.frl ? 'nv' : 'manual') : null, src: 'none', sig: '', hints: [], ull: false, osInst: false, manual, bare: true };
}
async function beforeLaunchRun(g) {
  const c = cfg();
  if (!g || !gameDir(g) || !fs.existsSync(gameDir(g))) return null;
  const foOn = foWants(g, c), hdrWant = hdrOf(g, c);
  if (!foOn && !manualOf(g.key) && !hdrWant) return null;
  load();
  // (si quedaba algo puesto de antes en este juego, fuera primero)
  if (st.journal[g.key]) await restore(g.key, 'relaunch');
  const cp = await caps();
  const t = await tech(g);
  if (foOn) await Promise.race([steamInfo(g), new Promise(r => setTimeout(r, 2500))]).catch(() => {});
  const p = foOn ? plan(g) : barePlan(g);
  const s = gst(g.key);
  const j = { at: Date.now(), title: g.title, plan: { T: p.T, H: p.H, pick: p.pick, cap: p.cap, capBy: p.capBy, up: p.up, sig: p.sig, src: p.src, ull: p.ull, manual: p.manual, bare: !!p.bare } };
  let res = null, err = null, hdrErr = null;
  // RTX HDR: el del driver, en el perfil del juego, con el HDR de Windows encendido mientras se juega (si estaba apagado, se apaga al cerrar).
  // Sin NVIDIA RTX, el HDR automático de Windows (ahdrOn), con el HDR de Windows igual
  if (hdrWant) {
    const kind = hdrKindOf(cp);
    const d = kind ? await gameDisplay() : null;
    if (!kind) hdrErr = hdrNo(cp);
    else if (!hdrSup(d)) hdrErr = 'screen';
    else if (kind === 'auto') {
      j.ahdr = true; st.journal[g.key] = j; save(true);   // (apuntado antes de tocarlo)
      if (!(await ahdrOn().catch(e => { deps.log(e); return false; }))) { delete j.ahdr; hdrErr = 'ahdr'; }
      else if (!d.hdr.on) {
        j.hdrWin = d.dev; save(true);
        const r = await deps.display.setHdr(d.dev, true).catch(() => null);
        if (!(r && r.ok)) { delete j.hdrWin; hdrErr = 'winhdr'; }
      } else if (hdrOwned(d.dev, g.key)) j.hdrWin = d.dev;
      if (!hdrErr) j.plan.hdr = 'auto';
    } else {
      if (!d.hdr.on) {
        // (apuntado en el diario antes de encenderlo: si Playnido se cae, se apaga al volver a abrirlo)
        j.hdrWin = d.dev; st.journal[g.key] = j; save(true);
        const r = await deps.display.setHdr(d.dev, true).catch(() => null);
        if (!(r && r.ok)) { delete j.hdrWin; hdrErr = 'winhdr'; }
      } else if (hdrOwned(d.dev, g.key)) j.hdrWin = d.dev;   // (encendido por Playnido para otra cosa -una app de vídeo, otro juego-: también es de este, que no se apague mientras se juega)
      if (hdrErr !== 'winhdr') { p.hdr = { peak: 1000, gray: 50 }; j.plan.hdr = true; }
    }
    if (hdrErr) log(g.title + ': ' + (hdrKindOf(cp) === 'auto' ? 'HDR automático' : 'RTX HDR') + ' no (' + hdrErr + ')');
  }
  // OptiScaler puesto en este juego: su escalado y su generación, en su OptiScaler.ini (el juego lo lee al arrancar)
  if (p.osInst) {
    const r = await optiscaler.configure(g.key, { mode: p.pick.mode, fg: p.pick.fg === 'os' }).catch(e => ({ error: e.message }));
    if (r && r.error) { err = 'os'; log(g.title + ': OptiScaler.ini: ' + r.error); } else j.os = true;
  }
  const set = cp && cp.gpu && cp.gpu.vendor === 'nvidia' ? drsSet(p) : [];
  if (set.length) {
    const exes = await exesFor(g, t);
    if (!exes.length) err = 'noexe';
    else {
      const input = { profile: OWN + String(g.title || g.key).replace(/[\\/:*?"<>|]/g, ' ').trim().slice(0, 80), title: String(g.title || ''), exes, set };
      j.pend = input; st.journal[g.key] = j; save(true);   // (apuntado ANTES de tocar el driver: si Playnido se cae, se deshace luego)
      res = await perfRun(['--drs', 'apply'], input, 15000);
      if (!res || !res.ok) {
        err = res && res.noadmin ? 'noadmin' : 'drs'; log(g.title + ': no se ha podido poner el perfil (' + (res && res.err || 'sin respuesta') + ')');
        // (Smooth Motion rechazado por el driver: no se vuelve a ofrecer con este driver)
      } else {
        const failed = (res.errors || []).filter(e => /0xB0D384C0/i.test(e));
        if (failed.length && p.pick.fg === 'sm') { st.smBroken = true; log('el driver no acepta Smooth Motion: ' + failed.join(', ')); }
        if ((res.errors || []).some(e => /nombre compartido/.test(e))) j.shared = true;
        j.res = { profiles: res.profiles || [] }; delete j.pend;
      }
    }
  }
  if (p.capBy === 'perf' && p.cap > 0) j.capPerf = p.cap;   // (AMD / Intel: el límite lo pone lib/perf.js al ver el juego abierto)
  if (!set.length && !j.capPerf && !j.os && !j.hdrWin && !j.ahdr) { if (st.journal[g.key] === j) delete st.journal[g.key]; s.last = { at: Date.now(), plan: j.plan, err: err || (p.bare ? null : 'nothing'), hdrErr }; save(true); return null; }
  if (err) j.err = err;
  st.journal[g.key] = j;
  s.last = { at: Date.now(), plan: j.plan, err: err || null, hdrErr, kept: res && res.ok ? (res.profiles || []).reduce((n, x) => n + (x.keep || []).length, 0) : 0, profiles: res && res.ok ? (res.profiles || []).map(x => ({ name: x.name, own: x.own, n: (x.set || []).length })) : [] };
  save(true);
  log(`${g.title}: ${p.pick.key} (${p.src}), objetivo ${p.T} a ${p.H}p, límite ${p.cap || '-'} (${p.capBy || '-'})${err ? ', error ' + err : ''}`);
  return j;
}

// ---------- quitar lo puesto ----------
async function restore(key, why) {
  load();
  const j = st.journal[key]; if (!j) return { ok: true, none: true };
  let ok = true;
  if (j.res && (j.res.profiles || []).length) {
    const r = await perfRun(['--drs', 'restore'], { profiles: j.res.profiles }, 15000);
    ok = !!(r && r.ok);
    if (!ok) log(`${j.title}: no se ha podido quitar (${why}): ${r && r.err || 'sin respuesta'}`);
    else if (r.left) log(`${j.title}: ${r.left} ajuste(s) cambiados después por el usuario: se dejan`);
  } else if (j.pend) {
    // (Playnido se cayó a mitad de ponerlo: el perfil propio fuera entero; en los demás, solo lo que sigue como lo pondría Playnido)
    const rd = await perfRun(['--drs', 'read'], { exes: j.pend.exes, ids: j.pend.set.map(x => ({ id: x.id, ex: x.ex })) }, 15000);
    const profiles = [{ name: j.pend.profile, own: true, set: [] }];
    for (const e of (rd && rd.exes) || []) {
      if (!e.profile || e.profile.startsWith(OWN) || profiles.some(x => x.name === e.profile)) continue;
      profiles.push({ name: e.profile, own: false, set: (e.vals || []).filter(v => v.rc === 0 && v.loc === 0 && j.pend.set.some(w => w.id === v.id && w.v === v.v)).map(v => ({ id: v.id, v: v.v, ex: (j.pend.set.find(w => w.id === v.id) || {}).ex })) });
    }
    const r = await perfRun(['--drs', 'restore'], { profiles }, 15000);
    ok = !!(r && r.ok);
  }
  // (el HDR automático de Windows: como estaba, si ningún otro juego lo sigue usando. Si no se puede, queda en el diario para luego)
  const ahOk = j.ahdr ? await ahdrOff(key).catch(e => { deps.log(e); return false; }) : true;
  // (el HDR de Windows que encendió Playnido para el RTX HDR: apagado otra vez, si ningún otro juego con RTX HDR -ni las apps de vídeo,
  // APP_KEY- lo sigue necesitando)
  if (ok && j.hdrWin && deps.display && !hdrOwned(j.hdrWin, key)) {
    const r = await deps.display.setHdr(j.hdrWin, false).catch(() => null);
    if (!r || !r.ok) log(`${j.title}: no se ha podido apagar el HDR de Windows`);
  }
  const hadCap = !!j.capPerf;
  if (ok && ahOk) { delete st.journal[key]; save(true); }
  else if (ok) { for (const f of ['hdrWin', 'res', 'pend', 'capPerf']) delete j[f]; save(true); }   // (solo queda el HDR automático por devolver)
  if (hadCap) { try { await deps.perf.reapply(); } catch {} }
  return { ok: ok && ahOk };
}
async function restoreAll(why, all) {
  load();
  const run = new Set(deps.running());
  for (const k of Object.keys(st.journal)) {
    // (el HDR de las apps de vídeo no es de FPS objetivo -apagarlo no lo quita-: se apaga al cerrarse la última app (appSync), al
    // arrancar si quedó puesto y no hay juego abierto, o con «Quitarlo todo ya»)
    if (k === APP_KEY && !all && (why !== 'boot' || run.size)) continue;
    if (all || !run.has(k)) await one(() => restore(k, why));
  }
  // (el HDR automático guardado sin ningún juego que lo use -Playnido se cayó justo al ponerlo-: lo de antes)
  if (st.ahdr && !Object.values(st.journal).some(x => x && x.ahdr)) await one(() => ahdrOff(null)).catch(e => deps.log(e));
  appWatch();
}
// (lib/perf.js: el límite de los que no lo llevan en el perfil del driver)
function autoCap(key) { const j = st && st.journal[key]; return j && j.capPerf > 0 ? j.capPerf : 0; }
// (el usuario cambia el límite en el menú rápido con el juego abierto. El suyo manda, y perf.js lo pone en el perfil global del driver;
// pero en NVIDIA el de FPS objetivo va en el perfil del juego, que pasa por encima del global, y el suyo no se notaría. Así que el de FPS
// objetivo sale del perfil del juego y sigue en el limitador de perf.js, por detrás del suyo, como en AMD e Intel)
function onManual(key, n) {
  load();
  const j0 = st.journal[key], r = runs.get(key);
  // (con un límite por debajo del objetivo, lo medido desde ahora ya no dice lo que da la gráfica: esta partida no sirve para aprender)
  if (r && !r.done && j0 && j0.plan && j0.plan.T && n > 0 && n < j0.plan.T * 0.95) { r.manual = n; r.done = true; setTimeout(measureSync, 0); }
  // (NVIDIA: el driver solo lee el límite al abrir el juego, así que el nuevo va al perfil del juego la próxima vez -beforeLaunch-;
  // antes se ponía en el global con el juego abierto y no hacía nada)
}
// (lib/perf.js: en NVIDIA el límite puesto a mano va al perfil del juego al abrirlo, no al global)
function limitInProfile() { load(); return !!feats(st.caps || {}).frl; }
// (el límite que el driver tiene puesto ahora en ese juego: el de su perfil al abrirlo; null = ninguno o no se sabe)
function limitNow(key) { load(); const j = st.journal[key]; return j && j.plan && j.plan.capBy === 'nv' && j.plan.cap > 0 && j.res ? j.plan.cap : null; }
// ---------- para lib/perf.js y el menú rápido (no cambiar sus nombres: el límite de FPS del menú rápido los usa) ----------
// isActive(key): ¿FPS objetivo manda en ese juego? (encendido en Ajustes y no «No usar en este juego»). Entonces su objetivo es el límite
function isActive(key) { try { const g = deps && deps.game(String(key || '')); return !!g && foWants(g, cfg()); } catch { return false; } }
// targetFor(key): los FPS objetivo de ese juego (los de su ficha, los de serie de Ajustes o los Hz de la pantalla); 0 = no lo lleva
function targetFor(key) { try { const g = deps.game(String(key || '')), c = cfg(); return g && foWants(g, c) ? targetOf(c, screenNow(), c.games[g.key] || {}) : 0; } catch { return 0; } }
// limitFor(key): el límite de FPS que pone FPS objetivo en ese juego (con Smooth Motion, la mitad: lo que va al driver): el de ahora si
// está abierto con lo suyo puesto, si no el de la próxima vez que se abra. 0 = ninguno
function limitFor(key) {
  try {
    load(); const j = st.journal[key];
    if (j && j.plan && !j.plan.bare) return j.capPerf > 0 ? j.capPerf : j.plan.cap || 0;
    const g = deps.game(String(key || '')); if (!g || !foWants(g, cfg())) return 0;
    return plan(g).cap || 0;
  } catch { return 0; }
}
// (el objetivo de un juego cambiado con él abierto -menú rápido o su ficha-: en NVIDIA el perfil ya lo leyó al abrirse y vale desde la
// próxima vez; en AMD / Intel el límite lo pone lib/perf.js mientras se juega, así que el nuevo ya -capPerf; liveT, para enseñarlo-. El
// plan apuntado no se toca: lo medido hasta ahora es suyo -learn-, y desde ahora esta partida deja de medirse)
async function liveTarget(key) {
  load();
  const j = st.journal[key], r = runs.get(key), g = deps.game(key);
  if (r && !r.done) { r.done = true; setTimeout(measureSync, 0); }
  if (!j || !j.capPerf || !g || !j.plan) return;
  const p = plan(g);
  if (p.capBy === 'perf' && p.cap > 0 && p.cap !== j.capPerf) { j.capPerf = p.cap; j.liveT = p.T; save(true); try { await deps.perf.reapply(); } catch {} }
}

// ---------- RTX HDR en las apps de vídeo ----------
// (10-12-2026, el usuario: «El RTX HDR haz que se pueda activar también en las apps») YouTube, Netflix, Twitch, Prime Video… (lib/apps.js),
// en Chrome / Edge, en su app o dentro de Playnido. Al vídeo del navegador no le llega el RTX HDR de los juegos (va por programa, en el
// perfil del driver, y lo pinta el overlay de la app de NVIDIA): lo suyo es «RTX Video HDR», que el driver pone solo en cada vídeo que
// Chrome o Edge le pasan, si está activado en la app de NVIDIA y con el HDR de Windows encendido. Lo que hace Playnido:
//  - el HDR de Windows encendido mientras haya una app de vídeo abierta y apagado al cerrarse la última (en el diario, como en los juegos:
//    si Playnido se cae, se apaga al volver a abrirlo). Así se ven en HDR también los vídeos que ya lo son.
//  - RTX Video HDR no se puede activar desde otro programa sin administrador (su valor está en HKLM, el driver solo lo lee al reiniciarse
//    y NVIDIA no da una API): se lee si está activado y, si no, Ajustes dice dónde activarlo en la app de NVIDIA.
//  - con la imagen mejorada de la consola (main.js webVfgStart), la imagen de la app la pinta la consola: ahí el HDR es el RTX HDR de la
//    consola (Ajustes › Capturadora; se ofrece también en Ajustes › FPS objetivo).
//  - con un juego abierto no se cambia el HDR de Windows (el juego podría salirse de pantalla completa): se deja para cuando se cierre.
// Solo con NVIDIA RTX (driver 551.23 o posterior) y una pantalla con HDR. lib/apps.js avisa al abrir cada app (appOpened); lo demás, aquí
const APP_KEY = 'app:video', APP_TITLE = 'Apps de vídeo (HDR)', VID_DRIVER_MIN = 55123;
// (las de vídeo de Playnido: ni Spotify, Discord o Chrome -el navegador, para todo-, ni las webs y accesos directos que añade cada uno, que
// no se sabe qué son: abrir una no debe cambiar el HDR de la pantalla)
const isVideoApp = a => !!a && !a.noVfg && !a.file && !/^(web|sc):/.test(String(a.id || '')) && !['spotify', 'discord', 'chrome'].includes(String(a.id || ''));
function appHdrCan(c) {
  const g = (c && c.gpu) || {}, nv = (c && c.nv) || null;
  if (!g.vendor) return { ok: false, why: 'nogpu' };
  if (g.vendor !== 'nvidia') return { ok: false, why: 'nonv' };
  if (!/^rtx/.test(g.fam || '')) return { ok: false, why: 'nortx' };
  if (nv && nv.driver > 0 && nv.driver < VID_DRIVER_MIN) return { ok: false, why: 'driver' };
  return { ok: true };
}
// RTX Video del driver (Sistema › Vídeo › Mejoras del vídeo RTX, en la app de NVIDIA): HDR (_User_Global_VAL_TrueHDR: 0 no, 5 sí) y Super
// Resolution (_User_Global_VAL_SuperResolution: 0 no, 1-4 calidad, 5 auto), en la clave de la gráfica (HKLM: se lee sin administrador;
// sin el valor = apagado). Como gpuVideo de lib/apps.js, que solo mira Super Resolution. null = no se ha podido leer
const GPU_CLASS = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}';
const regVal = (key, v) => new Promise(r => execFile('reg', ['query', key, '/v', v], { windowsHide: true, timeout: 8000, maxBuffer: 1 << 20 }, (e, out) => {
  const m = !e && String(out || '').match(/REG_\w+\s+(.*?)\s*$/m); r(m ? m[1] : null);
}));
const regKeys = key => new Promise(r => execFile('reg', ['query', key], { windowsHide: true, timeout: 8000, maxBuffer: 1 << 20 }, (e, out) =>
  r(e ? [] : String(out || '').split(/\r?\n/).map(l => l.trim()).filter(l => /\\\d{4}$/.test(l)))));
let vid = null, vidAt = 0, vidRun = null;
function rtxVideo(force) {
  if (vidRun) return vidRun;
  if (vidAt && !force && Date.now() - vidAt < 60e3) return Promise.resolve(vid);
  vidRun = (async () => {
    // (la NVIDIA de ahora, por su número de dispositivo -Electron- o su nombre: las gráficas que hubo antes en el PC dejan su entrada)
    let dev = '';
    try { const i = await require('electron').app.getGPUInfo('basic'); const d = ((i && i.gpuDevice) || []).find(x => x.vendorId === 0x10de); if (d) dev = ('000' + Number(d.deviceId || 0).toString(16)).slice(-4); } catch {}
    const name = (((st && st.caps) || {}).gpu || {}).name || '';
    let best = null;
    await Promise.all((await regKeys(GPU_CLASS)).map(async k => {
      const [mid, desc, hdr, vsr] = await Promise.all(['MatchingDeviceId', 'DriverDesc', '_User_Global_VAL_TrueHDR', '_User_Global_VAL_SuperResolution'].map(v => regVal(k, v)));
      if (!/^pci\\ven_10de/i.test(mid || '')) return;
      const it = { same: dev ? String(mid).toLowerCase().includes('dev_' + dev) : !!name && desc === name, hdr: Number(hdr) || 0, vsr: Number(vsr) || 0 };
      if (!best || (it.same && !best.same) || (it.same === best.same && it.hdr > best.hdr)) best = it;
    }));
    vid = best ? { hdr: best.hdr, vsr: best.vsr } : null; vidAt = Date.now();
    return vid;
  })().catch(() => null).finally(() => { vidRun = null; });
  return vidRun;
}
// (la pantalla de la app: la elegida al abrirla -su número, de izquierda a derecha, como en lib/apps.js-; si no, la de Playnido)
async function appDisplay(idx) {
  const l = deps.display ? await deps.display.list().catch(() => null) : null;
  if (!Array.isArray(l) || !l.length) return null;
  if (idx != null && idx >= 0 && l.length > 1) { const s = l.slice().sort((a, b) => (a.x - b.x) || (a.y - b.y)); if (s[idx]) return s[idx]; }
  return pickDisplay(l);
}
// Las apps de vídeo abiertas ahora: YouTube (o Twitch) dentro de Playnido y las de lib/apps.js con su ventana (también minimizadas)
async function videoApps() {
  const l = [];
  try {
    const b = deps.browser;
    if (b && b.isTv()) l.push('youtube');
    else if (b && b.isOpen()) { const wc = b.current(), u = wc && !wc.isDestroyed() ? wc.getURL() : ''; if (/^https:\/\/([a-z0-9-]+\.)*twitch\.tv\//i.test(u)) l.push('twitch'); }
  } catch {}
  try {
    for (const w of (deps.apps ? await deps.apps.openWins(true) : [])) { const id = String(w.id || ''); if (isVideoApp(deps.apps.info(id) || { id })) l.push(id); }
  } catch {}
  return l;
}
let appGrace = 0, appMiss = 0, appT = null, appIdx = null, appSaid = false;
// lib/apps.js, al abrir una app (también si ya estaba abierta y solo se pone delante): si es de vídeo y está pedido, el HDR de Windows
function appOpened(a, opt) {
  try {
    if (!deps || !isVideoApp(a) || !cfg().hdrApps) return;
    appGrace = Date.now() + 30e3; appMiss = 0;   // (lo que tarda en salir su ventana: mientras, no se da por cerrada)
    appIdx = opt && opt.display != null && +opt.display >= 0 ? +opt.display : null;
    appSync('open').catch(e => deps.log(e));
  } catch (e) { if (deps) deps.log(e); }
}
// Lo que toca ahora: encender el HDR (una app de vídeo abriéndose o abierta), apagarlo (no queda ninguna, o se ha quitado la opción) o
// esperar (con un juego abierto). why: open (se abre una app), set (Ajustes), games (se ha cerrado el último juego), tick (cada 4 s)
function appSync(why) {
  return one(async () => {
    load();
    const c = cfg(), j = st.journal[APP_KEY], playing = deps.running().length > 0;
    if (j) {
      if (c.hdrApps && (Date.now() < appGrace || (await videoApps()).length)) appMiss = 0; else appMiss++;
      // (dos veces seguidas sin ninguna -8 s-: no es una app que se cierra y se vuelve a abrir, como al poner o quitar la imagen mejorada)
      if ((!c.hdrApps || appMiss >= 2) && !playing) { appMiss = 0; await restore(APP_KEY, c.hdrApps ? 'apps' : 'off'); }
      return;
    }
    if (!c.hdrApps || why === 'tick') return;
    if (playing) { log('RTX HDR en las apps: con un juego abierto no se cambia el HDR de Windows (se hará al cerrarlo)'); return; }
    if (why !== 'open' && !(await videoApps()).length) return;
    const can = appHdrCan(await caps().catch(() => null));
    if (!can.ok) { if (!appSaid) log('RTX HDR en las apps: no en este PC (' + can.why + ')'); appSaid = true; return; }
    const d = await appDisplay(appIdx);
    if (!hdrSup(d)) { if (!appSaid) log('RTX HDR en las apps: la pantalla no tiene HDR'); appSaid = true; return; }
    if (d.hdr.on) {
      // (ya encendido: si lo encendió Playnido -un juego con RTX HDR-, también es de las apps, que no se apague al cerrar el juego; si lo
      // tenía puesto el usuario, no se toca ni se apaga luego)
      if (hdrOwned(d.dev)) { st.journal[APP_KEY] = { at: Date.now(), title: APP_TITLE, app: true, hdrWin: d.dev }; save(true); }
    } else {
      st.journal[APP_KEY] = { at: Date.now(), title: APP_TITLE, app: true, hdrWin: d.dev }; save(true);   // (antes de encenderlo: si Playnido se cae, se apaga al volver)
      const r = await deps.display.setHdr(d.dev, true).catch(() => null);
      if (!(r && r.ok)) { delete st.journal[APP_KEY]; save(true); log('RTX HDR en las apps: Windows no ha dejado encender el HDR'); }
      else log('RTX HDR en las apps: HDR de Windows encendido en ' + (d.name || d.dev));
    }
    const v = await rtxVideo();
    if (v && !v.hdr && !appSaid) { appSaid = true; log('RTX HDR en las apps: RTX Video HDR está apagado en la app de NVIDIA (Ajustes › FPS objetivo dice dónde activarlo)'); }
  }).finally(appWatch);
}
// (mientras el HDR de las apps está puesto, cada 4 s se mira si queda alguna abierta)
function appWatch() {
  const on = !!(st && st.journal[APP_KEY]);
  if (on && !appT) { appT = setInterval(() => appSync('tick').catch(e => deps.log(e)), 4000); if (appT.unref) appT.unref(); }
  else if (!on && appT) { clearInterval(appT); appT = null; }
}
// (Ajustes: si se puede en este PC -why: por qué no- y cómo está RTX Video en la app de NVIDIA)
async function appHdrInfo(cp) {
  let can = appHdrCan(cp || {});
  if (can.ok) {
    const l = await dispCached();
    if (!l) can = { ok: false, why: 'nodisp' };
    else if (!l.some(hdrSup)) can = { ok: false, why: 'screen' };
  }
  return { can, vid: can.ok ? await rtxVideo() : null, on: !!(st && st.journal[APP_KEY]) };
}

// ---------- mientras se juega: medir y aprender ----------
const runs = new Map();   // key → { t0, samples: [{ fps, gpu }], apps: Set, off }
let unStats = null;
function measureSync() {
  const want = [...runs.values()].some(r => !r.done);
  deps.perf.want('fpsobj', want ? 'full' : 0);
  if (want && !unStats) unStats = deps.perf.onStats(onStats);
  if (!want && unStats) { unStats(); unStats = null; }
}
const MEASURE_FROM = 60e3, MEASURE_FOR = 8 * 60e3, MIN_SAMPLES = 90;
function onStats(s) {
  if (!s || !(s.fps > 0)) return;
  const app = path.basename(String(s.app || '')).toLowerCase().replace(/\.exe$/, '');   // (ETW: el nombre del proceso; RivaTuner: a veces la ruta)
  for (const [key, r] of runs) {
    if (r.done) continue;
    const dt = Date.now() - r.t0;
    if (dt < MEASURE_FROM) continue;
    if (dt > MEASURE_FROM + MEASURE_FOR || r.samples.length >= 480) { r.done = true; setTimeout(measureSync, 0); continue; }
    // (solo con el juego delante: sus .exe, si ya se saben; si no, lo que no es Playnido ni Windows y solo hay un juego abierto)
    const names = (gst(key).exes || []).map(p => path.basename(p).toLowerCase().replace(/\.exe$/, ''));
    if (names.length ? !names.includes(app) : (!app || runs.size > 1)) continue;
    if (app) r.apps.add(app);
    r.samples.push({ fps: s.fps, gpu: s.gpu == null ? -1 : s.gpu });
  }
}
async function learnExes(key) {
  try {
    const l = await deps.gameExes(key);
    if (!l || !l.length) return;
    const s = gst(key); s.exes = s.exes || [];
    for (const p of l) if (/\.exe$/i.test(p) && !s.exes.some(x => x.toLowerCase() === p.toLowerCase())) s.exes.unshift(p);
    s.exes = s.exes.slice(0, 6); save();
  } catch {}
}
const median = a => { if (!a.length) return 0; const b = [...a].sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; };
function learn(key) {
  const r = runs.get(key), j = st.journal[key], s = gst(key);
  if (!r || !j || !j.plan || r.samples.length < MIN_SAMPLES) return null;
  const p = j.plan, T = p.T, x = p.pick;
  // (con un límite puesto a mano por debajo del objetivo -desde antes de abrirlo o cambiado mientras se jugaba-, lo medido es ese límite)
  if (r.manual || (p.manual > 0 && p.manual < T * 0.95)) { log(`${j.title}: con un límite de ${r.manual || p.manual} FPS puesto a mano, esta partida no se usa para aprender`); return null; }
  // lo que se ve: con Smooth Motion el driver dobla lo que presenta el juego (ETW cuenta lo del juego, como con AFMF de AMD); con DLSS FG
  // y OptiScaler ya va contado (los presenta el propio juego). Lo de Smooth Motion no está documentado: se comprueba con lo medido
  if (x.fg === 'sm' && p.cap > 0) {
    const raw = median(r.samples.map(z => z.fps)), gpuM = median(r.samples.filter(z => z.gpu >= 0).map(z => z.gpu));
    // (ETW ve más que el límite puesto a los FPS del juego: cuenta también los generados)
    if (raw > p.cap * 1.3) { if (!st.smEtwOut) log('Smooth Motion: ETW cuenta también los fotogramas generados'); st.smEtwOut = true; }
    // (el juego a la mitad del límite sin la GPU al máximo: el límite del driver va después de Smooth Motion; desde ahora, el objetivo entero)
    else if (!st.smFrlOut && raw > p.cap * 0.4 && raw < p.cap * 0.6 && gpuM >= 0 && gpuM < 80) { st.smFrlOut = true; log('Smooth Motion: el límite del driver cuenta los fotogramas generados; desde ahora, el límite en el objetivo'); }
  }
  const out = v => x.fg === 'sm' && !st.smEtwOut ? v * 2 : v;
  const outs = r.samples.map(z => out(z.fps));
  const reached = outs.filter(v => v >= T * 0.95).length / outs.length;
  const gpuAll = r.samples.filter(z => z.gpu >= 0).map(z => z.gpu);
  const below = r.samples.filter(z => out(z.fps) < T * 0.95);
  const gBelow = median(below.filter(z => z.gpu >= 0).map(z => z.gpu)), gAll = median(gpuAll);
  const O = median(outs), rawM = median(r.samples.map(z => z.fps));
  const base = x.fg === 'sm' ? (st.smEtwOut ? rawM / 2 : rawM) : x.fg ? rawM / x.mult : O;
  s.meas = s.meas || {};
  s.meas[x.key] = { at: Date.now(), out: Math.round(O), base: Math.round(base), gpu: Math.round(gpuAll.length ? gAll : -1), reached: Math.round(reached * 100) / 100, n: r.samples.length, sig: p.sig, fg: x.fg || null };
  // el siguiente paso (de la lista de candidatos de este plan)
  const g = deps.game(key); if (!g) { save(); return null; }
  const pl = plan(g); const cands = pl.cands, i = cands.findIndex(z => z.key === x.key);
  let next = x.key, note = null;
  if (reached >= 0.8) {
    // (sobra GPU: un paso de más calidad, si no se sabe ya que con él no llegaba)
    if (gpuAll.length && gAll < 72 && i > 0) { const prev = cands[i - 1], m = s.meas[prev.key]; if (!m || m.sig !== p.sig || m.reached >= 0.8) next = prev.key; }
  } else if (reached < 0.6) {
    if (below.length && gBelow >= 88) { if (i >= 0 && i < cands.length - 1) next = cands[i + 1].key; else note = 'max'; }
    else {
      // (la GPU no va al máximo y no llega: la CPU o un límite del propio juego. Más escalado no ayuda; la generación sí)
      const capped = [30, 60].find(v => Math.abs(O - v) <= v * 0.03);
      note = capped ? 'cap' + capped : 'cpu';
      if (!x.fg) { const fgc = cands.find(z => z.fg && z.mode === x.mode) || cands.find(z => z.fg); if (fgc) next = fgc.key; }
    }
  }
  s.step = next; s.stepSig = p.sig; s.note = note;
  s.hist = (s.hist || []).concat([{ at: Date.now(), key: x.key, out: Math.round(O), gpu: Math.round(gAll || -1), reached: Math.round(reached * 100) }]).slice(-12);
  save();
  log(`${j.title}: medido ${Math.round(O)} FPS (${Math.round(reached * 100)} % en el objetivo ${T}), GPU ${Math.round(gAll)} %: ${x.key} → ${next}${note ? ' (' + note + ')' : ''}`);
  return { next, note };
}
async function onRunning(running, ended, started) {
  load();
  for (const k of started || []) {
    if (!st.journal[k] || (st.journal[k].plan && st.journal[k].plan.bare)) continue;
    runs.set(k, { t0: Date.now(), samples: [], apps: new Set(), done: false });
    setTimeout(() => learnExes(k), 20e3); setTimeout(() => learnExes(k), 90e3);
  }
  for (const k of ended || []) {
    if (runs.has(k)) { try { learn(k); } catch (e) { deps.log(e); } runs.delete(k); }
    if (st.journal[k]) await one(() => restore(k, 'ended'));
  }
  measureSync();
  // (RTX HDR en las apps de vídeo: lo que se dejó para cuando no hubiera juego -encenderlo o apagarlo-, ya)
  if ((ended || []).length && !deps.running().length && (cfg().hdrApps || st.journal[APP_KEY])) appSync('games').catch(e => deps.log(e));
}

// ---------- para la interfaz (Ajustes › FPS objetivo, la ficha del juego y el menú rápido) ----------
async function info() {
  const c = cfg(), cp = await caps().catch(() => null), f = feats(cp || {}), scr = screenNow();
  load();
  // (gm: lo elegido en cada juego -'on' / 'off'-, para el tick del botón FPS objetivo de su ficha; sin nada, lo de siempre: sí en los de
  // tienda y no en los añadidos a mano)
  const gm = {}; for (const [k, gs] of Object.entries(c.games || {})) if (gs && (gs.mode === 'on' || gs.mode === 'off')) gm[k] = gs.mode;
  return { on: !!c.on, fps: targetOf(c, scr), fpsSet: c.fps || 0, res: resOf(c, scr), resSet: c.res || 0, fg: c.fg !== false, os: !!c.os, osAvail: optiscaler.ENABLED,
    screen: scr, fpsOpts: fpsOptions(scr), resOpts: resOptions(scr), gpu: cp && cp.gpu ? { name: cp.gpu.name, vendor: cp.gpu.vendor, fam: cp.gpu.fam, vram: cp.gpu.vram } : null,
    driver: cp && cp.nv ? cp.nv.driver : 0, feats: f, active: Object.keys(st.journal).map(k => ({ key: k, title: st.journal[k].title, app: !!st.journal[k].app })), gm,
    osGames: optiscaler.ENABLED ? optiscaler.list() : [], osLinks: optiscaler.LINKS, osVer: optiscaler.VERSION, hdr: !!c.hdr, hdrCan: hdrCan(cp || {}),
    // (hdrKind: el HDR de los juegos en este PC -'rtx', 'auto' (el de Windows) o null-; hdrNo: por qué no)
    hdrKind: hdrKindOf(cp || {}), hdrNo: hdrNo(cp || {}), hdrApps: !!c.hdrApps, appHdr: await appHdrInfo(cp).catch(() => ({ can: { ok: false, why: 'nogpu' } })) };
}
async function gameInfo(key) {
  const g = deps.game(key); if (!g) return { error: 'nogame' };
  await caps().catch(() => null);
  await tech(g).catch(() => null);
  await Promise.race([steamInfo(g), new Promise(r => setTimeout(r, 3000))]).catch(() => {});
  const c = cfg(), s = gst(key), gs = c.games[key] || {}, p = plan(g), scr = screenNow();
  const osi = optiscaler.ENABLED ? await optiscaler.status(g, osCtx(g, p)).catch(() => null) : null;
  // (el objetivo de este juego: fpsSet / resSet = lo elegido en su ficha -0, nada-; fpsDef / resDef = lo de serie -Ajustes o la pantalla-)
  return { key, title: g.title, on: !!c.on, mode: modeOf(g, c), custom: g.store === 'custom', fgSet: gs.fg === 'no' ? 'no' : 'auto', comp: p.comp, plan: p,
    fpsSet: +gs.fps > 0 ? +gs.fps : 0, resSet: +gs.res > 0 ? +gs.res : 0, fpsDef: targetOf(c, scr), resDef: resOf(c, scr), fpsAll: +c.fps || 0, resAll: +c.res || 0,
    fpsOpts: fpsOptions(scr), resOpts: resOptions(scr), screen: scr, nv: limitInProfile(),
    tech: s.tech ? { dlss: !!(s.tech.dlss || s.tech.sl), dlssg: !!s.tech.dlssg, fsr: !!s.tech.fsr, xess: !!s.tech.xess, ac: s.tech.ac || [] } : null,
    req: s.steam && s.steam.req ? { gpu: s.steam.req.gpu, idx: s.steam.req.idx, min: !!s.steam.req.min } : null,
    last: s.last || null, meas: s.meas ? s.meas[p.pick.key] || null : null, note: s.note || null, hist: (s.hist || []).slice(-3),
    applied: !!st.journal[key], running: deps.running().includes(key), os: osi, osOn: !!c.os,
    // (appliedT: el objetivo con el que va ahora, si está abierto con lo suyo puesto: si se cambia, en NVIDIA vale desde la próxima vez)
    appliedT: st.journal[key] && st.journal[key].plan && !st.journal[key].plan.bare ? st.journal[key].liveT || st.journal[key].plan.T : 0,
    hdrSet: gs.hdr === 'yes' || gs.hdr === 'no' ? gs.hdr : 'auto', hdrOn: hdrOf(g, c), hdrAll: !!c.hdr, hdrCan: hdrCan(st.caps || {}), hdrKind: hdrKindOf(st.caps || {}), hdrNo: hdrNo(st.caps || {}), hdrApplied: !!(st.journal[key] && st.journal[key].plan && st.journal[key].plan.hdr) };
}
// (lo que OptiScaler necesita saber del juego para decir si se puede y dónde va)
function osCtx(g, p) { const s = gst(g.key); return { comp: p.comp, tech: s.tech || {}, gpu: p.gpu, dir: gameDir(g), exes: null, title: g.title }; }
// El menú rápido (la tarjeta del juego abierto): lo puesto ahora, en corto
function qcInfo(key) {
  load();
  const c = cfg(), j = st.journal[key], g = deps.game(key);
  if (!c.on || !g) return { on: false };
  const s = gst(key), scr = screenNow(), gs = c.games[key] || {}, o = fpsOptions(scr);
  // (10-12-2026: el objetivo de este juego se cambia también aquí -T, con − y +-; nv: en NVIDIA vale desde la próxima vez que se abra.
  // Con FPS objetivo, su objetivo es el límite: el puesto a mano no cuenta -plan-)
  return { on: true, mode: modeOf(g, c), T: targetOf(c, scr, gs), auto: !(+gs.fps > 0), hz: Math.round(scr.hz || 60), min: o[0], max: o[o.length - 1], nv: limitInProfile(),
    applied: j && j.plan && !j.plan.bare ? { pick: j.plan.pick, T: j.liveT || j.plan.T, H: j.plan.H, cap: j.capPerf > 0 ? j.capPerf : j.plan.cap, src: j.plan.src, up: j.plan.up, err: j.err || null, os: !!j.os } : null,
    last: s.last ? { err: s.last.err || null } : null };
}
async function ipc(op, a) {
  load();
  if (op === 'info') return info();
  if (op === 'set') {
    const o = a || {}, scr = screenNow();
    setCfg(x => {
      if ('on' in o) x.on = !!o.on;
      if ('fps' in o) x.fps = Math.max(0, Math.min(500, +o.fps || 0));
      if ('res' in o) x.res = Math.max(0, Math.min(4320, +o.res || 0));
      // (lo de serie con − y +: un paso en la lista de la pantalla; los Hz o la resolución de la pantalla son «0», que la sigue si cambia)
      if (+o.fpsStep) { const v = stepIn(fpsOptions(scr), targetOf(x, scr), +o.fpsStep); x.fps = v === Math.round(scr.hz || 60) ? 0 : v; }
      if (+o.resStep) { const v = stepIn(resOptions(scr), resOf(x, scr), +o.resStep); x.res = v === scr.h ? 0 : v; }
      if ('fg' in o) x.fg = !!o.fg;
      if ('os' in o) x.os = !!o.os && optiscaler.ENABLED;
      if ('hdr' in o) x.hdr = !!o.hdr;
      if ('hdrApps' in o) x.hdrApps = !!o.hdrApps;
    });
    if (o.on === false) await restoreAll('off');
    // (RTX HDR en las apps: con alguna abierta, ya; quitado, el HDR que encendió fuera. Sin esperar: encender el HDR tarda)
    if ('hdrApps' in o) { appGrace = 0; appMiss = 0; appSync('set').catch(e => deps.log(e)); }
    return info();
  }
  if (op === 'game') return gameInfo(String(a || ''));
  if (op === 'qc') return qcInfo(String(a || ''));
  if (op === 'gameSet') {
    const key = String(a && a.key || ''), g = deps.game(key); if (!g) return { error: 'nogame' };
    const scr = screenNow(), tgt = 'fps' in a || +a.fpsStep || 'res' in a || +a.resStep;
    setCfg(x => {
      const gs = x.games[key] = Object.assign({}, x.games[key] || {});
      if (a.mode) gs.mode = ['off', 'on'].includes(a.mode) ? a.mode : 'auto';
      if (a.comp) gs.comp = ['yes', 'no'].includes(a.comp) ? a.comp : 'auto';
      if (a.fg) gs.fg = a.fg === 'no' ? 'no' : 'auto';
      if (a.hdr) gs.hdr = ['yes', 'no'].includes(a.hdr) ? a.hdr : 'auto';
      // (10-12-2026) los FPS y la resolución de este juego: un valor, un paso (fpsStep / resStep: ±1 en la lista de la pantalla) o 0 = lo de
      // serie. Lo que coincide con lo de serie no se guarda: así sigue a Ajustes y a la pantalla si cambian
      if ('fps' in a || +a.fpsStep) {
        let v = +a.fpsStep ? stepIn(fpsOptions(scr), targetOf(x, scr, gs), +a.fpsStep) : Math.max(0, Math.min(500, Math.round(+a.fps || 0)));
        if (v > 0 && v < 20) v = 20;
        if (!v || v === targetOf(x, scr)) delete gs.fps; else gs.fps = v;
      }
      if ('res' in a || +a.resStep) {
        let v = +a.resStep ? stepIn(resOptions(scr), resOf(x, scr, gs), +a.resStep) : Math.max(0, Math.min(4320, Math.round(+a.res || 0)));
        if (v > 0 && v < 480) v = 480;
        if (!v || v === resOf(x, scr)) delete gs.res; else gs.res = v;
      }
      // (lo que coincide con lo de siempre no se guarda: 'on' en un juego de tienda es lo mismo que 'auto', y 'off' en uno añadido a mano)
      if (!gs.mode || gs.mode === 'auto' || (gs.mode === 'on' && g.store !== 'custom') || (gs.mode === 'off' && g.store === 'custom')) delete gs.mode;
      if (gs.comp !== 'yes' && gs.comp !== 'no') delete gs.comp;
      if (gs.fg !== 'no') delete gs.fg;
      if (gs.hdr !== 'yes' && gs.hdr !== 'no') delete gs.hdr;
      if (!Object.keys(gs).length) delete x.games[key];
    });
    // (apagado en este juego: lo puesto, fuera ya; si está abierto, al cerrarlo)
    if (a.mode === 'off' && !deps.running().includes(key)) await one(() => restore(key, 'off'));
    if (tgt && deps.running().includes(key)) await liveTarget(key).catch(e => deps.log(e));
    return a.quick ? qcInfo(key) : gameInfo(key);
  }
  if (op === 'reset') { const key = String(a || ''); const s = gst(key); for (const k of ['step', 'stepSig', 'meas', 'note', 'hist', 'tech', 'steam', 'exes', 'last']) delete s[k]; save(true); return gameInfo(key); }
  // (deshacer ya: lo puesto en el driver para este juego fuera. Si el juego está abierto, ya lo ha leído: vale para la próxima vez)
  if (op === 'undo') { const key = String(a || ''); await one(() => restore(key, 'user')); return gameInfo(key); }
  if (op === 'undoAll') { await restoreAll('user', true); return info(); }
  if (op === 'osInstall' || op === 'osRemove') {
    const key = String(a || ''), g = deps.game(key);
    if (op === 'osRemove' && !g) { const r = await optiscaler.remove({ key }); return r && r.error ? r : info(); }   // (un juego que ya no está en la biblioteca)
    if (!g) return { error: 'nogame' };
    if (op === 'osInstall' && (!cfg().os || !optiscaler.ENABLED)) return { error: 'osoff' };
    if (deps.running().includes(key)) return { error: 'running' };
    const p = plan(g), ctx = osCtx(g, p);
    ctx.exes = await exesFor(g, gst(key).tech);
    ctx.onProgress = x => deps.send && deps.send('fpsObjOs', Object.assign({ key }, x));
    const r = op === 'osInstall' ? await optiscaler.install(g, ctx) : await optiscaler.remove(g);
    if (r && r.error) return r;
    return gameInfo(key);
  }
  return null;
}

// ---------- arranque ----------
function init(d) {
  deps = d;
  load();
  migrate();
  deps.perf.setAuto(autoCap, onManual, limitInProfile, limitNow);
  // (Playnido cerrado mal con algo puesto: fuera, si ese juego no está abierto; un poco después, cuando ya se sabe qué hay abierto)
  if (Object.keys(st.journal).length || st.ahdr) setTimeout(() => restoreAll('boot').catch(deps.log), 20e3);
  if (cfg().on || cfg().hdrApps) setTimeout(() => caps().catch(() => {}), 30e3);
  optiscaler.init({ dir: deps.dir, log: deps.log, readJ: deps.readJ, writeJ: deps.writeJ });
}
// (isActive / targetFor / limitFor: lib/perf.js y el menú rápido; appOpened: lib/apps.js al abrir una app)
module.exports = { init, wants, beforeLaunch, onRunning, ipc, qcInfo, autoCap, restoreAll, limitInProfile, limitNow, isActive, targetFor, limitFor, appOpened,
  _t: { plan, barePlan, hdrCan, appHdrCan, reqParse, idxOf, famOf, scanDir, drsSet, feats, learn, runs, st: () => st, stepIn, targetOf, resOf, isVideoApp, appSync, videoApps, rtxVideo, migrate,
    ahdrCan, hdrKindOf, ahdrStr, ahdrRead, ahdrWrite, ahdrOn, ahdrOff, restore } };
