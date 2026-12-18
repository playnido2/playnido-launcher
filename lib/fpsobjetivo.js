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
// (11-12-2026, el usuario: «no funciona yo creo ya que no me ha cambiado los ajustes y no llega a los fps, para llegar a más de 60 fps usa
// siempre frame gen (en nvidia dlss frame gen, amd fsr frame gen e intel xefg, si no tienen de por sí actívalo con optiscaler)»; «he puesto
// fps objetivo 120 en kcd2 en mi otro pc y va a 50») Desde entonces:
//  - Con un objetivo de más de 60 FPS, siempre generación de fotogramas (salvo en competitivos u online, o si el usuario la quita). Cuál:
//    NVIDIA, la DLSS FG del juego (RTX 40/50, con la DLL más nueva del driver); si no la trae, Smooth Motion del driver (RTX 40/50); AMD,
//    la FSR FG del juego (AFMF del driver no se puede poner por juego: solo para todos, en AMD Software); Intel, XeFG. Si el juego no trae
//    ninguna que valga en esa gráfica, OptiScaler (lib/optiscaler.js) la pone sin preguntar -FSR FG, o XeFG en Intel-, salvo con
//    antitrampas o en competitivos, y la quita cuando ya no hace falta.
//  - En los juegos que se sabe cómo (lib/gamecfg.js: Kingdom Come: Deliverance II), Playnido pone también en los ajustes del propio juego el
//    escalado (y quita la ventana con bordes); el driver y OptiScaler solo actúan si el juego tiene el escalado puesto. En los demás, la
//    ficha y el menú rápido dicen qué falta elegir en el menú del juego.
//  - Cada vez que se abre un juego con FPS objetivo, una línea en error.log con todo (la gráfica, el plan, lo puesto, lo que ha fallado) y,
//    al minuto, otra con los FPS medidos y si su ventana ocupa la pantalla. (para entender lo que pasa en otros PC)
const { execFile } = require('child_process');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const optiscaler = require('./optiscaler');
const gamecfg = require('./gamecfg');
const cfgfind = require('./cfgfind');
const model = require('./fpsmodel');
const windowFx = require('./fpsventana');
const { OK_FRAC, OK_FLOOR, GPU_GOAL } = model;
const GPU_TARGET = (GPU_GOAL.min + GPU_GOAL.max) / 2;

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
  // (las API en las que vale Smooth Motion: 1 DX12, 2 DX11, 4 Vulkan; sin el ajuste, todas; a 0, ninguna. No está en NvApiDriverSettings.h:
  // es el «Smooth Motion - Enabled APIs» de NVIDIA Profile Inspector -CustomSettingNames.xml-. Solo se lee, para saber si está bloqueado)
  SM_API: 0xB0CC0875,
  ULL_CPL: 0x0005F543,     // Modo de baja latencia: 0 no, 1 sí, 2 ultra (oculto)
  ULL_ON: 0x10835000,      // ... activado (oculto)
  VSYNC: 0x00A879CF,       // Vertical Sync (VSYNCMODE de NvApiDriverSettings.h): VSYNC_ON = forzado
};
const VSYNC_ON = 0x47814940;
// RTX HDR de los juegos (el del driver, como lo pone la app de NVIDIA; los mismos ids que Playnido Capture, src\Lanzador\ImagenCe.cs).
// Sin administrador el driver no deja poner «Allow» ni «Driver Flags», así que lo aplica el overlay de la app de NVIDIA: hace falta tenerla
// (con su overlay). Van con NvAPI_DRS_SetSettingEx (ex), como en la capturadora. (el usuario: «da opcion de activar rtx hdr en los juegos»)
const HDR_ID = { ON: 0x00DD48FB, PEAK: 0x00DD48FC, GRAY: 0x00DD48FD, CONTRAST: 0x00DD48FE, SAT: 0x00DD48FF, FILTERS: 0x00980896 };
// EL ASPECTO DEL RTX HDR, EL ÚNICO SITIO: lo usan los juegos (drsSet), las apps de vídeo mejoradas y la capturadora (lib/ce.js hdrLook, en sus
// ajustes: rtx_hdr_contraste, rtx_hdr_saturacion y rtx_hdr_gris). Lo que el usuario haya puesto a mano (app de NVIDIA o ajustes) no se toca.
//  - contrast y sat: 100 es el «0» de la app de NVIDIA (va de 0 a 200, de -100 a +100). 12-12-2026, el usuario: «baja un poquito el contraste y
//    saturación del RTX HDR»: -10 y -15
//  - gray, el gris medio en nits (la app de NVIDIA: de 10 a 100, 50 de serie). 12-12-2026, el usuario: «baja el gris medio un poco»: 44, el que
//    toca con el blanco de referencia de 203 nits (203 × 0,5^2,2)
// Al cambiarlos: subir «v» y apuntar los de antes en HDR_LOOK_OLD (por su «v»), para que quien los tenga pase a los nuevos
// 13-12-2026, el usuario: «reduce un poco la saturación del RTX HDR»: de -15 a -25 (v 3)
const HDR_LOOK = { v: 3, contrast: 90, sat: 75, gray: 44 };
const HDR_LOOK_OLD = [{ contrast: 100, sat: 100, gray: 50 }, { contrast: 90, sat: 85, gray: 50 }, { contrast: 90, sat: 85, gray: 44 }];
const HDR_DRIVER_MIN = 55152, HDR_WIN_MIN = 22621;
const SR_MODE_V = { p: 0, b: 1, q: 2, dlaa: 4, up: 5 };
const RATIO = { auto:.8, r85: .85, r75: .75, native: 1, dlaa: 1, q: 2 / 3, b: 0.58, p: 0.5, up: 1 / 3 };
const OWN = 'Playnido · ';   // (el prefijo de los perfiles que crea Playnido: NvProf.OwnPrefix)

// ---------- estado y ajustes ----------
function load() {
  if (!st) {
    st = deps.readJ(STATE, {}) || {};
    // (un fpsobj.json roto o de otra versión: lo que no sea lo esperado, vacío; el diario solo si es un diario)
    if (typeof st !== 'object' || Array.isArray(st)) st = {};
    // (gcfg: lo puesto en los ajustes de cada juego -lib/gamecfg.js-, con lo de antes: se queda entre partidas y vuelve al quitar FPS objetivo)
    for (const k of ['games', 'journal', 'gcfg']) if (!st[k] || typeof st[k] !== 'object' || Array.isArray(st[k])) st[k] = {};
    const v0 = +st.v || 0;   // (la versión con la que estaba escrito: lo que hace una migración no lo deshace la siguiente)
    // (12-12-2026, v2) lo medido con Smooth Motion hasta hoy está mal leído -los FPS de la pantalla como si fueran los del juego, y con el
    // límite en la mitad: DRV_FG-: fuera, con lo aprendido de ello, y se vuelve a medir
    if (!(st.v >= 2)) {
      for (const s of Object.values(st.games)) {
        if (!s || typeof s !== 'object') continue;
        let sm = false;
        for (const [k, m] of Object.entries(s.meas || {})) if (m && (m.fg === 'sm' || /\+sm/.test(k))) { delete s.meas[k]; sm = true; }
        if (sm || /\+sm/.test(String(s.step || ''))) { delete s.step; delete s.stepSig; delete s.q; delete s.note; delete s.cpuLim; delete s.capK; if (st.calib) st.calib = {}; }
      }
      delete st.smFrlOut; delete st.smEtwOut; st.v = 2;
    }
    // (12-12-2026, v3) las dos semanas sin tocar los ajustes de un juego -cfgLost- eran de todo a la vez: ahora va clave a clave (cfgDead)
    if (!(st.v >= 3)) { for (const s of Object.values(st.games)) if (s && typeof s === 'object') delete s.cfgLost; st.v = 3; }
    // (12-12-2026, v4, el usuario: «en el otro PC siguen sin cambiarse los ajustes») lo que dejaron apuntado las versiones de antes y frenaba el
    // cálculo: «no hace falta bajar nada» (q a 0) tomado para siempre, el paso aprendido con ello, los niveles que quedaban, las claves dadas por
    // perdidas y «no se encuentran sus ajustes». Lo medido se queda. Se vuelve a calcular y, si algo no vale, se aprende otra vez
    if (!(st.v >= 4)) {
      for (const s of Object.values(st.games)) {
        if (!s || typeof s !== 'object') continue;
        if (s.q && !(s.q.drop > 0)) delete s.q;
        for (const k of ['step', 'stepSig', 'qRoom', 'qBad', 'cfgLost', 'cfgDead', 'cfgErr', 'probe']) delete s[k];
        if (s.cfgAuto && s.cfgAuto.none) delete s.cfgAuto;
      }
      st.v = 4;
    }
    // (12-12-2026, v5, el usuario: «sigues sin cambiar los settings del juego en mi otro PC (AMD), y eso que pone que tengo 80 FPS») lo medido con AFMF sin
    // verla generar se contaba por dos -80 eran «160»- y «lo frena el procesador» se apuntaba sin haber probado a bajar nada. Con lo medido, corregido:
    // donde no llegaba, la calidad baja ya la próxima vez -y se comprueba si sirve: probe-. prep: se deja escrito con el juego cerrado (prepLater)
    // (afmfEtwOut: se daba por visto solo por pasar del límite; ahora, solo por sus parejas)
    if (!(st.v >= 5)) {
      delete st.afmfEtwOut;
      for (const s of Object.values(st.games)) {
        if (!s || typeof s !== 'object') continue;
        if (s.q && !(s.q.drop > 0)) delete s.q;
        for (const k of ['step', 'stepSig', 'qBad', 'probe', 'cpuLim', 'qRoom', 'part']) delete s[k];
        let last = null;
        for (const [k, m] of Object.entries(s.meas || {})) {
          if (!m || !(m.base > 0)) continue;
          const T = +String(m.sig || '').split('|')[0] || 0;
          if (m.fg === 'afmf' && st.afmfEtwOut !== true && !(m.lim > 0) && T > 0) { m.out = m.base; m.reached = m.base >= T * OK_FRAC ? 1 : 0; }
          if (!last || (m.at || 0) > (last.m.at || 0)) last = { k, m };
        }
        if (!last || s.q || !(last.m.reached < 0.75) || last.m.lim > 0 || /^cap/.test(s.note || '')) continue;
        const m = last.m, sp = String(m.sig || '').split('|'); if (!(+sp[0] > 0)) continue;
        const full = m.gpu >= 88, need = Math.max(1, Math.ceil(Math.log(+sp[0] * OK_FRAC * 1.06 / Math.max(1, m.out)) / Math.log(1.22) - 1e-9));
        s.q = { drop: Math.min(3, (m.q || 0) + Math.min(need, full ? 3 : m.gpu >= 5 ? 1 : 2)), sig: sp.slice(0, 3).join('|'), at: Date.now() };
        s.probe = { sig: m.sig, key: last.k, q: m.q || 0, base: m.base, reached: m.reached, gpu: m.gpu, at: Date.now(), try: full ? undefined : true };
        s.note = full ? 'q' : 'qTry'; s.prep = true;
      }
      st.v = 5;
    }
    // (12-12-2026, v6, tercera queja del usuario con Kingdom Come II en su otro PC: «va igual») con su calidad general en un preajuste, el juego no
    // leía los grupos bajados (lib/gamecfg.js preset): lo medido «con un nivel menos» era sin bajar nada, y de ahí salían «lo frena el procesador»,
    // «no hace caso de sys_spec_*» y «bajar no ha dado más FPS». Fuera en esos juegos, con lo medido así; lo de antes de bajar nada se queda
    if (!(st.v >= 6)) {
      const ids = new Set(gamecfg.GAMES.filter(d => d.preset).flatMap(d => d.steam || []));
      for (const [key, s] of Object.entries(st.games)) {
        const id = String(key).split(':')[1];
        if (!s || typeof s !== 'object' || !ids.has(id)) continue;
        for (const k of ['cpuLim', 'qBad', 'cfgLost', 'step', 'stepSig', 'qRoom', 'part']) delete s[k];
        if (v0 >= 5) delete s.probe;   // (la de v5, recién puesta con lo medido sin bajar nada, vale)
        if (s.q && !(s.q.drop > 0)) delete s.q;
        if (s.cfgDead) for (const k of Object.keys(s.cfgDead)) if (/^sys_spec_|^res_quality$/i.test(k)) delete s.cfgDead[k];
        for (const [k, m] of Object.entries(s.meas || {})) if (m && m.q > 0) delete s.meas[k];
        if (/^(?:cpu|min|q|qTry)$/.test(s.note || '')) delete s.note;
      }
      st.v = 6;
    }
    if (!(st.v >= 7)) {
      for (const [key,s] of Object.entries(st.games)) {
        if (!s || typeof s!=='object') continue;
        // Las versiones anteriores podían aprender el límite al ver el menú
        // de inicio a 60 FPS. Volver a medir con el límite de base.
        if (s.gLimFull && !s.gLimFull.verified) {
          delete s.gLimFull;
          delete s.part;
          if (st.gcfg[key]) s.prep = true;
        }
        const rec=st.gcfg[key];
        if (rec?.id!=='witcher3' || !Array.isArray(rec.sets)) continue;
        // Un perfil automático anterior al de DX12 pudo guardar la misma
        // línea dos veces. Conservar el valor original para la restauración.
        for (const field of ['LimitFPS','FSRFramegen','VSync']) {
          const legacy='ini|'+field, old=rec.sets.find(e=>e.k===legacy);
          if (!old) continue;
          const current=rec.sets.find(e=>e.k===field);
          if (current && !gamecfg.same(old.v,current.prev) &&
              !(gamecfg.same(old.prev,current.prev) && gamecfg.same(old.v,current.v))) continue;
          if (current) {
            current.prev=old.prev;
            rec.sets=rec.sets.filter(e=>e!==old);
          } else old.k=field;
          if (rec.why) { rec.why[field] ||= rec.why[legacy]; delete rec.why[legacy]; }
        }
      }
      st.v=7;
      save();
    }
  }
  return st;
}
function save(now) {
  clearTimeout(saveT);
  const w = () => { try { deps.writeJ(STATE, st); } catch (e) { deps.log(e); } };
  if (now) w(); else saveT = setTimeout(w, 1200);
}
// (lo que se va a cambiar en un archivo del juego: apuntado y en el disco de verdad ANTES de tocarlo. Con un corte de luz o Playnido cerrado justo
// entonces, al volver se sabe lo que tenía el usuario)
async function saveDisk() {
  save(true);
  try { const h = await fsp.open(path.join(deps.dir, STATE), 'r+'); try { await h.sync(); } finally { await h.close(); } } catch {}
}
// (hdrApps: el RTX HDR también en las apps de vídeo; v: la versión de estos ajustes, ver migrate)
// (os: OptiScaler permitido -de serie sí desde el 11-12-2026: el usuario lo quiere sin preguntar en los juegos sin generación de fotogramas-)
// (on: de serie sí desde el 12-12-2026, el usuario: «no activas por tu cuenta el reescalado ni cambias ajustes ni activas FG ni nada, que lo
// hagas tú con todos los juegos». Se quita en Ajustes › FPS objetivo o en cada juego)
const DEF = { on: true, fps: 0, res: 0, fg: true, os: true, hdr: false, hdrApps: false, games: {} };
const CFG_V = 5;
// (ack, 12-12-2026, revisión legal antes de compartirlo) cambia archivos de los juegos y el driver: aunque venga encendido, no toca nada hasta que
// en este PC se haya dicho que sí una vez (renderer, foAsk: qué cambia, cómo se quita y el riesgo con los antitrampas). ask: lo pide main.js
const needAck = c => !!deps.ask && c.ack !== true;
function cfg() { const c = deps.readJ('config.json', {}), o = Object.assign({}, DEF, c.fpsObj || {}, { games: (c.fpsObj && c.fpsObj.games) || {} }); if (needAck(o)) o.on = false; return o; }
// (10-12-2026) Ajustes de antes de los FPS por juego (sin «v»): los FPS y la resolución de Ajustes siguen siendo lo de serie y lo
// aprendido en cada juego vale igual (el objetivo y la resolución van en su firma, como antes). Solo se quita lo que no valga y se apunta
// la versión; lo demás (fpsobj.json: lo medido y el diario) no cambia
// (11-12-2026, v3) OptiScaler permitido: el «no» guardado hasta ahora era el de serie (setCfg guarda todo), no algo elegido; el usuario lo
// quiere sin preguntar. Quien no lo quiera, lo quita en Ajustes › FPS objetivo › Más opciones
function migrate() {
  try {
    const c = deps.readJ('config.json', {}), o = c && c.fpsObj;
    if (!o || typeof o !== 'object' || o.v >= CFG_V) return;
    if (!(o.v >= 2)) {
      if (!o.games || typeof o.games !== 'object' || Array.isArray(o.games)) o.games = {};
      for (const [k, gs] of Object.entries(o.games)) {
        if (!gs || typeof gs !== 'object') { delete o.games[k]; continue; }
        for (const f of ['fps', 'res']) if (f in gs && !(+gs[f] > 0)) delete gs[f];
      }
      o.fps = Math.max(0, +o.fps || 0); o.res = Math.max(0, +o.res || 0);
    }
    if (!(o.v >= 3)) o.os = true;
    // (12-12-2026, v4) FPS objetivo encendido: el «no» guardado era casi siempre el de serie (setCfg guarda todo, también al elegir los FPS de
    // un juego), no algo elegido; el usuario lo quiere en todos los juegos sin tener que buscarlo
    if (!(o.v >= 4)) o.on = true;
    delete o.priority;
    for (const gs of Object.values(o.games || {})) if (gs && typeof gs === 'object') delete gs.priority;
    o.v = CFG_V;
    deps.writeJ('config.json', c);
  } catch (e) { deps.log(e); }
}
function setCfg(fn) { const c = deps.readJ('config.json', {}); c.fpsObj = Object.assign({}, DEF, c.fpsObj || {}); c.fpsObj.games = c.fpsObj.games || {}; fn(c.fpsObj); c.fpsObj.v = CFG_V; deps.writeJ('config.json', c); return c.fpsObj; }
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
const hasModel = (n, k) => [' ', 'GB', ',', '/', ')', ';', ':', '(', '.'].some(e => n.includes(' ' + k + e));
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
let capsP = null, probeAtBoot = false;
// (12-12-2026) sin respuesta de perf.exe -bloqueado por el antivirus, sin .NET-, la gráfica sale del registro de Windows: antes se quedaba sin saber y el
// plan contaba con media RTX 4060 y ninguna generación
// (las de DEVICEMAP\VIDEO, que son las puestas ahora: en la clave de los controladores siguen las que se quitaron)
async function regGpus(quiet) {
  const q = k => new Promise(res => execFile('reg', ['query', k], { windowsHide: true, timeout: 8000 }, (e, out) => res(e ? '' : String(out || ''))));
  const l = [], ks = [...new Set([...(await q('HKLM\\HARDWARE\\DEVICEMAP\\VIDEO')).matchAll(/\\Registry\\Machine\\(System\\CurrentControlSet\\Control\\Video\\\{[^}\r\n]+\})\\\d{4}/gi)].map(m => m[1]))];
  for (const k of ks.slice(0, 6)) {
    const b = await q('HKLM\\' + k + '\\0000');
    const name = (b.match(/^\s+DriverDesc\s+REG_SZ\s+(.+?)\s*$/m) || [])[1], ven = (b.match(/^\s+MatchingDeviceId\s+REG_SZ\s+pci\\ven_([0-9a-f]{4})/im) || [])[1], mem = (b.match(/^\s+HardwareInformation\.qwMemorySize\s+REG_QWORD\s+(0x[0-9a-f]+)/m) || [])[1];
    // (14-12-2026: sin qwMemorySize -drivers de antes, algunos de AMD-, la de 32 bits: MemorySize, REG_DWORD o REG_BINARY al revés)
    let mb = mem ? Math.round(Number(mem) / 1048576) : 0;
    if (!mb) { const m2 = b.match(/^\s+HardwareInformation\.MemorySize\s+REG_(DWORD|BINARY)\s+(?:0x)?([0-9a-f]+)/im); if (m2) { const h = m2[1].toUpperCase() === 'DWORD' ? m2[2] : (m2[2].match(/../g) || []).reverse().join(''); mb = Math.round(parseInt(h, 16) / 1048576) || 0; } }
    if (name && ven && !l.some(x => x.name === name)) l.push({ name, ven: parseInt(ven, 16), vramMB: mb });
  }
  if (l.length && !quiet) log('perf.exe no contesta: la gráfica, del registro de Windows: ' + l.map(x => x.name).join(', '));
  return l;
}
async function caps(force) {
  load();
  if (capsP) return capsP;
  if (probeAtBoot) { force = true; probeAtBoot = false; }
  // (12-12-2026) lo que no se pudo saber -perf.exe sin respuesta, NVAPI que no arranca: un portátil con dos gráficas, un driver a medias-
  // no se guarda una semana: se vuelve a mirar a los 10 minutos (sin NVAPI no hay límite en el perfil del juego: ver plan, capBy)
  // (AMD sin lo de ADLX -guardado antes del 12-12-2026-: eso se mira ya, sin esperar la semana y sin volver a mirar la gráfica)
  const amdOld = !!(st.caps && st.caps.gpu && st.caps.gpu.vendor === 'amd' && !st.caps.amd);
  // (14-12-2026: lo guardado antes de elegir bien entre la integrada y la dedicada -sin gpuSrc-: se vuelve a mirar ya)
  const fresh = !!st.caps && !force && !!st.caps.gpuSrc && Date.now() - (st.caps.at || 0) < (st.caps.part ? 10 * 60e3 : 7 * 864e5);
  // (lo guardado de antes de mirar el procesador: eso se mira ya, sin volver a mirar la gráfica)
  if (fresh && !amdOld && st.caps.cpu) return st.caps;
  if (fresh) {
    capsP = (async () => { const c = Object.assign({}, st.caps); if (amdOld) await amdLook(c); if (!c.cpu) c.cpu = cpuOf(await perfRun(['--gpus'], null, 10000)); st.caps = c; save(); return c; })().finally(() => { capsP = null; });
    return capsP;
  }
  capsP = (async () => {
    const [d, nv] = await Promise.all([perfRun(['--gpus'], null, 10000), perfRun(['--drs', 'caps'], null, 10000)]);
    const V = { 0x10de: 'nvidia', 0x1002: 'amd', 0x1022: 'amd', 0x8086: 'intel' };
    const fromPerf = ((d && d.gpus) || []).length > 0;
    const list = (fromPerf ? d.gpus : await regGpus()).map(x => ({ name: x.name, vendor: V[x.ven] || 'other', vram: x.vramMB || 0 }));
    // (14-12-2026, el otro PC con AMD: «solo cambia los ajustes en Kingdom Come 2») perf.exe da la VRAM de DXGI y, en algunas AMD, sale 0 o la
    // de la integrada del procesador -«AMD Radeon(TM) Graphics»-: la de la gráfica de verdad, del registro. Y la dedicada (RX, RTX,
    // GTX, Arc) siempre antes que la integrada, y entre ellas la de más VRAM; la «Microsoft Basic Render Driver» nunca
    if (fromPerf && list.some(x => !(x.vram > 1024))) { const rg = await regGpus(true).catch(() => []); for (const x of list) { const r = rg.find(y => y.name === x.name); if (r && r.vramMB > x.vram) x.vram = r.vramMB; } }
    let g = model.chooseAdapter(list, idxOf);
    const cpu = cpuOf(d);
    const handheld = model.handheld(d?.device,cpu.name);
    if (!g && st.caps?.gpu && st.caps.cpu?.name === cpu.name) {
      // Un fallo de lectura permite una estimación con la tarjeta de la sesión
      // anterior, pero no confirma que sus funciones de driver estén disponibles.
      st.caps = {...st.caps,cpu,at:Date.now(),part:true,gpuSrc:'caché',nv:null,amd:null};
      save();
      return st.caps;
    }
    const c = { at: Date.now(), gpu: null, nv: null, cpu, handheld, gpuSrc: fromPerf ? 'perf.exe' : list.length ? 'registro de Windows' : 'ninguna' };
    if (g) {
      if (g.vendor === 'nvidia' && nv && nv.ok) {
        const ng = (nv.gpus || []).find(x => upName(x.name).trim() === upName(g.name).trim()) ||
          (nv.gpus?.length === 1 ? nv.gpus[0] : {});
        g = Object.assign({}, g, { arch: ng.arch || 0, vram: ng.vramMB || g.vram });
        c.nv = { driver: nv.driver || 0, settings: nv.settings || [], ex: !!nv.ex };
      }
      g.fam = famOf(g); g.idx = idxOf(g.name) || ({ rtx50: 1.3, rtx40: 1.0, rtx30: 0.8, rtx20: 0.65, gtx: 0.4, rdna4: 1.5, rdna3: 1.1, rdna2: 0.9, rdna1: 0.6, arc: 0.6, intel: 0.12 }[g.fam] || 0.3);
      const apu = model.apuIndex(handheld,cpu.name,g);
      if (apu) { g.integrated = true; g.idx = idxOf(g.name) || apu; }
      c.gpu = g;
    }
    // (part: algo no se ha podido saber; nvErr: por qué NVAPI no -para el registro de cada arranque-)
    if (!d || !g) c.part = true;
    if (st.caps?.gpu && g && (st.caps.gpu.name !== g.name || st.caps.cpu?.name !== c.cpu.name)) {
      // Un perfil copiado de otra máquina no mide las capacidades de ésta.
      for (const k of ['smBroken','smFrlOut','smEtwOut','afmfBroken','afmfEtwOut','calib']) delete st[k];
      for (const state of Object.values(st.games)) if (state && typeof state === 'object')
        for (const k of ['step','stepSig','cpuLim','fgDead','fgSlow','smOff','gLimFull','capK','q','qUp','cpuQ','qRoom','meas','otherPower','part','probe','gpuTrial','gpuBackoff','qBad','cfgLost','cfgDead','pendingFg',
          'noMeas','note','last','hist','controls','winSmall','dsrUp','bajo','bajoC']) delete state[k];
    }
    if (g && g.vendor === 'nvidia' && !(nv && nv.ok)) {
      c.part = true; c.nvErr = !nv ? 'perf.exe sin respuesta' : nv.nv === false ? 'NVAPI no arranca' : (nv.err || 'error');
      if (!(st.caps && st.caps.nvErr === c.nvErr)) log('NVIDIA: no se puede leer el driver (' + c.nvErr + '): sin perfil del juego, el límite de FPS va por el limitador global o por los ajustes del juego');
    }
    if (g && g.vendor === 'amd') await amdLook(c);
    // (si cambia el driver, lo que se sabía de Smooth Motion se vuelve a probar)
    if (st.caps && st.caps.nv && c.nv && st.caps.nv.driver !== c.nv.driver) { delete st.smBroken; delete st.smFrlOut; delete st.smEtwOut; }
    st.caps = c; save();
    return c;
  })().finally(() => { capsP = null; });
  return capsP;
}
// El procesador y la RAM (el usuario: «detección de hardware: … CPU, RAM»): de perf.exe --gpus (nombre, núcleos de verdad e hilos; la RAM
// total) y, con un perf.exe de antes, de Node (el nombre y los hilos). Van al registro de cada arranque, a Ajustes y a la ficha; y al plan:
// con 8 GB de RAM o menos, texturas en Alto, y lo medido de lo que da el procesador en cada juego (cpuLim, learn)
function cpuOf(d) {
  const os = require('os'), x = (d && d.cpu) || {};
  let l = []; try { l = os.cpus() || []; } catch {}
  let ram = +(d && d.ramMB) || 0; if (!(ram > 0)) try { ram = Math.round(os.totalmem() / 1048576); } catch {}
  const name = String(x.name || (l[0] && l[0].model) || '').replace(/\((R|TM)\)|®|™/gi, '').replace(/\s+/g, ' ').trim().slice(0, 80) || null;
  return { name, cores: +x.cores > 0 ? +x.cores : 0, threads: +x.threads > 0 ? +x.threads : l.length, ramMB: ram > 0 ? ram : 0 };
}
// (para Ajustes y la ficha: el procesador y la RAM en GB)
const cpuInfo = cp => cp && cp.cpu && cp.cpu.name ? { name: cp.cpu.name, cores: cp.cpu.cores || 0, threads: cp.cpu.threads || 0, ramGB: cp.cpu.ramMB ? Math.round(cp.cpu.ramMB / 1024) : 0 } : null;
const cpuTxt = c => c && c.name ? `procesador ${c.name} (${c.cores ? c.cores + ' núcleos, ' : ''}${c.threads || '?'} hilos)${c.ramMB ? ', ' + Math.round(c.ramMB / 1024) + ' GB de RAM' : ''}` : '';
// (12-12-2026, el usuario, desde su PC con AMD: «siguen sin caparse los FPS a los puestos como objetivo», «sigues sin ponerles FG a
// todos») AMD: lo que tiene su driver por ADLX (perf.exe --amd caps2, native/perf/AmdX.cs): AFMF -su generación de fotogramas-, Radeon
// Chill y FRTC -el límite-, Anti-Lag y Boost. En error.log cuando cambia, para saber qué pasa en ese PC
async function amdLook(c) {
  const a = await perfRun(['--amd', 'caps2'], null, 15000);
  c.amd = amdCaps(a);
  if (!a) c.part = true;
  const txt = amdTxt(c.amd);
  if (!(st.caps && st.caps.amd && amdTxt(st.caps.amd) === txt)) log('AMD: ' + txt);
  // (otro driver: lo que se sabía de AFMF se vuelve a probar)
  if (st.caps && st.caps.amd && st.caps.amd.ver !== c.amd.ver) { delete st.afmfBroken; delete st.afmfFrlOut; delete st.afmfEtwOut; }
}
// (AMD: lo que se guarda de perf.exe --amd caps2 -ok: hay ADLX; afmf / chill / frtc / al -Anti-Lag- / boost: { sup, on }; lim: con qué
// va el límite; adl: el FRTC de ADL de antes; err: por qué no hay ADLX- y cómo se dice en el registro)
function amdCaps(a) {
  if (!a) return { ok: false, err: 'perf.exe sin respuesta' };
  const b = x => ({ sup: !!(x && x.sup), on: !!(x && x.on === true) });
  // (ok solo con la respuesta entera: un perf.exe de antes no sabe «--amd»)
  const ok = !!a.ok && !!a.afmf;
  return { ok, err: ok ? null : String(a.err || 'respuesta incompleta'), ver: a.ver || null, gpu: (a.gpu && a.gpu.name) || null, afmf: b(a.afmf),
    chill: Object.assign(b(a.chill), a.chill && a.chill.sup ? { min: a.chill.min, max: a.chill.max } : {}), frtc: Object.assign(b(a.frtc), a.frtc && a.frtc.sup ? { fps: a.frtc.fps } : {}),
    al: b(a.al), boost: b(a.boost), lim: a.lim || null, adl: a.adl && a.adl.dll ? !!a.adl.sup : null };
}
function amdTxt(m) {
  if (!m) return '?';
  const yn = x => x && x.sup ? 'sí' + (x.on ? ' (encendido)' : '') : 'no';
  const adl = m.adl == null ? '' : ', FRTC de ADL ' + (m.adl ? 'sí' : 'no');
  if (!m.ok) return `sin ADLX (${m.err === 'nodll' ? 'no está amdadlx64.dll: ¿driver viejo?' : m.err})${adl}: sin AFMF ni Radeon Chill desde Playnido`;
  return `ADLX ${m.ver || '?'}${m.gpu ? ' (' + m.gpu + ')' : ''}: AFMF ${yn(m.afmf)}, Radeon Chill ${yn(m.chill)}${m.chill && m.chill.sup ? ' ' + m.chill.min + '-' + m.chill.max + ' FPS' : ''}, FRTC ${yn(m.frtc)}${m.frtc && m.frtc.sup && m.frtc.on ? ' ' + m.frtc.fps + ' FPS' : ''}, Anti-Lag ${yn(m.al)}, Boost ${yn(m.boost)}${adl}; el límite de FPS, con ${m.lim === 'chill' ? 'Radeon Chill' : m.lim === 'frtc' ? 'FRTC' : m.adl ? 'el FRTC de ADL' : 'nada del driver (RivaTuner, si está abierto)'}`;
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
    // AFMF (AMD Fluid Motion Frames, la del driver de AMD: RX 6000 / 7000 / 9000 y Radeon 700M / 800M): si ADLX dice que la gráfica la
    // tiene (caps.amd). Si el driver no deja encenderla, no se vuelve a ofrecer en unos días con ese driver (afmfBroken, beforeLaunchRun)
    afmf: g.vendor === 'amd' && !!(c && c.amd && c.amd.afmf && c.amd.afmf.sup) && !(st.afmfBroken && Date.now() - (st.afmfBroken.at || 0) < 7 * 864e5),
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
  st.ahdr = { orig: o, set: v }; await saveDisk();   // (antes de escribir: si Playnido se cae, se deja como estaba al volver a abrirlo)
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
const FPS_STEPS = [30, 36, 40, 45, 48, 50, 60, 72, 75, 90, 100, 120, 144, 165, 170, 175, 180, 200, 240, 280, 300, 360];
function screenNow() {
  let s; try { s = deps.screen(); } catch {}
  const sensible = (v, min, max, fallback) => Number.isFinite(+v) && +v >= min && +v <= max ? Math.round(+v) : fallback;
  const h = sensible(s?.h, 240, 16384, 1080);
  return { h, w: sensible(s?.w, 320, 32768, Math.round(h*16/9)), hz: sensible(s?.hz, 20, 1000, 60) };
}
// La resolución por altura no distingue un monitor 16:9 de un ultrapanorámico.
function pixelFactor(scr) {
  const ratio = scr.w / scr.h * 9 / 16;
  return Math.abs(ratio - 1) < .01 ? 1 : Math.min(3, Math.max(.5, ratio));
}
function scaleModes(H) {
  return ['native','r85','r75','q','b','p'].filter(m => m === 'native' ||
    (H * RATIO[m] >= 540 && (m !== 'p' || H >= 1300)));
}
// Mantener las claves del historial para las escalas antiguas. Los controles
// numéricos admiten pasos del 1 % entre ellas, los menús cerrados no.
function continuousModes(H) {
  const steps = scaleModes(H), min = RES_PCT[steps.at(-1)];
  const names = new Map(steps.map(m=>[RES_PCT[m],m]));
  return Array.from({length:101-min},(_,i)=>names.get(100-i) || 'r'+(100-i));
}
function fpsOptions(s) {
  const hz = Math.round(s.hz || 60);
  const l = FPS_STEPS.filter(x => x <= hz + 0.5);
  if (!l.includes(hz)) l.push(hz);
  return l.sort((a, b) => a - b);
}
function resOptions(s) {
  const ratio = s.w/s.h;
  const heights = Math.abs(ratio-1.6)<.01 ? [1600,1200,1000,800] :
    Math.abs(ratio-16/9)<.01 ? [2160,1440,1080,900,720] : [];
  const modes = dispC?.length ? pickDisplay(dispC)?.modes : null;
  const supported = (modes || []).filter(m=>m[1]>=720 && m[1]<s.h && Math.abs(m[0]/m[1]-ratio)<.02 && m[2]>=s.hz-1).map(m=>m[1]);
  return [...new Set([s.h,...heights.filter(h=>h<s.h),...supported])].sort((a,b)=>b-a);
}
function handheldOn(c) {
  return c.portable === 'on' || (c.portable !== 'off' && !!st?.caps?.handheld);
}
function powerProfile(c,s,battery=onBattery()) {
  const id = battery ? 'battery' : 'plugged';
  const fps = +c[id+'Fps'] || +c.fps || 0;
  const res = +c[id+'Res'] || +c.res || 0;
  return {id,fps,res,target:fps ? Math.min(fps,s.hz) : model.portableTarget(s.hz,battery),height:res ? Math.min(res,s.h) : s.h};
}
function portableInfo(c,s) {
  const battery=onBattery();
  return {mode:c.portable || 'auto',on:handheldOn(c),label:st?.caps?.handheld || null,battery,
    batteryProfile:powerProfile(c,s,true),pluggedProfile:powerProfile(c,s,false)};
}
function targetOf(c,s,gs) {
  const hz = Number.isFinite(+s?.hz) && +s.hz > 0 ? Math.round(+s.hz) : 60;
  if (+gs?.fps>0) return Math.min(Math.round(+gs.fps),hz);
  if (handheldOn(c)) return powerProfile(c,s).target;
  return +c.fps>0 ? Math.min(Math.round(+c.fps),hz) : hz;
}
function resSetting(c,s,gs) { return +gs?.res || (handheldOn(c) ? powerProfile(c,s).res : +c.res || 0); }
function resOf(c,s,gs) { return Math.min(resSetting(c,s,gs)||s.h,s.h); }

function stepIn(list, v, dir) {
  const l = [...new Set(list)].sort((a, b) => a - b);
  if (dir > 0) { const n = l.find(x => x > v); return n != null ? n : l[l.length - 1]; }
  const b = l.filter(x => x < v); return b.length ? b[b.length - 1] : l[0];
}

// ---------- lo que trae el juego (su carpeta) ----------
// (los .exe que no son el juego: instaladores, informes de fallos, antitrampas, lanzadores de tiendas…; el nombre sin «.exe»)
const HELPER_EXE = /^(unins.*|.*crash_?(report|handler|sender|dump|upload|pad).*|crashpad.*|.*report(er)?|.*redist.*|setup.*|.*install(er)?.*|.*updater?|.*patcher|.*helper|cefsharp.*|.*cefsubprocess|.*webhelper|qtwebengineprocess|easyanticheat.*|battleye.*|be(service|launcher|daemon).*|.*anticheat.*|dxsetup|dxwebsetup|dotnet.*|.*prereq.*|bssndrpt.*|quicksfv|.*benchmark.*|.*config(urator)?|.*settings|.*editor|.*dedicated.*|(.*[-_ .])?server|.*(game|dedicated)server|.*uploader|activation.*|touchup|cleanup|.*bootstrapper|sentry.*|bugsplat.*|steamerrorreporter.*|link2ea|eadesktop|origin(thinsetup)?|upc|uplaywebcore|ubisoftconnect|epicgameslauncher|galaxyclient.*|vulkan-?1|vkcube|physx.*|oalinst|vc_?redist.*)$/i;
const AC_RX = /easyanticheat|battleye|\bbe(service|launcher|daemon)|riot.?vanguard|mhyprot|xigncode|gameguard|pnkbstr|punkbuster|eaanticheat|anticheatexpert|blackcipher|hackshield|denuvo.?anti|anti.?cheat|randgrid|tenprotect|start_protected_game/i;
// (12-12-2026: estas también salen dentro de nombres corrientes -«InterfaceItems» lleva faceit, «unprotected» lleva nprotect, Vanguard es un personaje en
// muchos juegos- y un juego sin antitrampas se quedaba sin generación, sin OptiScaler y sin ajustes: enteras, y solo en programas o en su propia carpeta)
const AC_WORD = /(^|[^a-z])(vanguard|vgc|vgk|nprotect|npggnt|equ8|kprotect|faceit|ace.?base(64|32)?)([^a-z]|$)/i, AC_DIR = /^(vgc|nprotect|equ8|kprotect|faceit|ace.?base)$/i;
const acName = (n, dir) => AC_RX.test(n) || (dir ? AC_DIR.test(n) : /\.(exe|dll|sys|des|xem)$/i.test(n) && AC_WORD.test(n));
// (carpetas sin nada que mirar: vídeos, idiomas, partidas guardadas, instaladores…)
const SKIP_DIR = /^(\..*|__.*|_commonredist|commonredist|redist|redistributables?|directx|vcredist|prereq.*|support|movies|videos?|cinematics|localization|shadercache|saved|logs?|crashreportclient|streamingassets|soundbanks?|audio|music|sound|wwise|fmod)$/i;
// Recorre la carpeta del juego por niveles (primero lo de arriba: el .exe), sin pasarse: hasta 9 niveles (los plugins de Unreal con DLSS
// van hondos: Engine\Plugins\Marketplace\DLSS\Binaries\ThirdParty\Win64) y como mucho 9000 entradas
// (skip: rutas -en minúsculas- que no son del juego: lo que ha puesto OptiScaler, que trae DLL de FSR FG y XeFG y no por eso las tiene el juego)
async function scanDir(dir, skip) {
  const out = { dlss: false, dlssg: false, dlssd: false, fsr: false, fsrfg: false, xess: false, xefg: false, sl: false, ac: [], ue: false, unity: false, exes: [] };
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
        if (acName(ln, e.isDirectory()) && out.ac.length < 6 && !out.ac.includes(n)) out.ac.push(n);
        if (e.isDirectory()) { if (!SKIP_DIR.test(ln)) next.push(full); continue; }
        if (!e.isFile()) continue;
        if (skip && skip.has(full.toLowerCase())) continue;
        scanFile(out, n, ln, full, depth);
      }
    }
    level = next;
  }
  await Promise.all(out.exes.map(async x => { try { x.size = (await fsp.stat(x.p)).size; } catch { x.size = 0; } }));
  // (los .exe más probables: el de Unreal «-Win64-Shipping», los de arriba y los grandes; 6 como mucho)
  const ship = p => /-win64-shipping\.exe$|-wingdk-shipping\.exe$/i.test(p) ? 1 : 0;
  out.exes = out.exes.filter(x => x.size >= 100 * 1024).sort((a, b) => (ship(b.p) - ship(a.p)) || (a.depth - b.depth) || (b.size - a.size)).slice(0, 6).map(x => x.p);
  out.api = out.exes.length ? await peApis(out.exes[0]).catch(() => null) : null;
  return out;
}
// Con qué API dibuja el juego, por lo que importa su .exe (d3d12.dll, d3d11.dll, vulkan-1.dll; también lo que carga «en diferido»).
// (11-12-2026) La generación de fotogramas de OptiScaler -OptiFG, FSR FG, XeFG- solo va en DirectX 12: en NVIDIA, OptiScaler va antes que
// Smooth Motion solo si el juego es DirectX 12 seguro (plan). Solo se leen las cabeceras y las tablas de importación: unos pocos KB.
async function peApis(file) {
  const fh = await fsp.open(file, 'r');
  try {
    const rd = async (pos, len) => { const b = Buffer.alloc(len); const { bytesRead } = await fh.read(b, 0, len, pos); return b.subarray(0, bytesRead); };
    const h = await rd(0, 4096);
    if (h.length < 64 || h.readUInt16LE(0) !== 0x5a4d) return null;
    const pe = h.readUInt32LE(0x3c);
    const nt = await rd(pe, 4096);
    if (nt.length < 264 || nt.readUInt32LE(0) !== 0x4550) return null;
    const nSec = nt.readUInt16LE(6), optSz = nt.readUInt16LE(20), opt = 24, magic = nt.readUInt16LE(opt);
    const p64 = magic === 0x20b; if (!p64 && magic !== 0x10b) return null;
    const dd = opt + (p64 ? 112 : 96), base = p64 ? Number(nt.readBigUInt64LE(opt + 24)) : nt.readUInt32LE(opt + 28);
    const imp = nt.readUInt32LE(dd + 8), dly = nt.readUInt32LE(dd + 13 * 8);
    const secs = []; for (let i = 0, o = opt + optSz; i < nSec && o + 40 <= nt.length; i++, o += 40) secs.push({ va: nt.readUInt32LE(o + 12), vs: Math.max(nt.readUInt32LE(o + 8), nt.readUInt32LE(o + 16)), raw: nt.readUInt32LE(o + 20) });
    const off = rva => { const s = secs.find(x => rva >= x.va && rva < x.va + x.vs); return s ? rva - s.va + s.raw : -1; };
    const names = new Set();
    const nameAt = async rva => { const o = off(rva); if (o < 0) return; const b = await rd(o, 64); const z = b.indexOf(0); names.add(b.subarray(0, z < 0 ? b.length : z).toString('latin1').toLowerCase()); };
    // (las importaciones normales: 20 bytes cada una, el nombre en +12; las «en diferido»: 32 bytes, el nombre en +4 -RVA, o dirección si es de las antiguas-)
    for (const [rva, size, nOff, isDly] of [[imp, 20, 12, false], [dly, 32, 4, true]]) {
      const o = rva ? off(rva) : -1; if (o < 0) continue;
      const b = await rd(o, size * 400);
      for (let i = 0; i + size <= b.length && names.size < 400; i += size) {
        if (b.subarray(i, i + size).every(x => x === 0)) break;
        let n = b.readUInt32LE(i + nOff); if (isDly && !(b.readUInt32LE(i) & 1) && n > base) n -= base;
        if (n) await nameAt(n);
      }
    }
    return { d3d12: names.has('d3d12.dll'), d3d11: names.has('d3d11.dll'), vk: names.has('vulkan-1.dll'), n: names.size };
  } finally { await fh.close().catch(() => {}); }
}
// (lo que dice cada archivo: qué escalado y qué generación trae el juego, el motor y sus .exe)
function scanFile(out, n, ln, full, depth) {
  if (ln === 'nvngx_dlss.dll' || ln === 'sl.dlss.dll') out.dlss = true;
  else if (ln === 'nvngx_dlssg.dll' || ln === 'sl.dlss_g.dll') out.dlssg = true;
  else if (ln === 'nvngx_dlssd.dll') out.dlssd = true;
  else if (/^(ffx_fsr2_api_x64|ffx_fsr2_api_dx12_x64|ffx_fsr2_api_vk_x64|amd_fidelityfx_dx12|amd_fidelityfx_vk|amd_fidelityfx_loader_dx12|amd_fidelityfx_upscaler_dx12|amd_fidelityfx_upscaler_vk|ffx_fsr3upscaler_x64|ffx_backend_dx12_x64)\.dll$/.test(ln)) out.fsr = true;
  else if (/^(amd_fidelityfx_framegeneration_dx12|amd_fidelityfx_framegeneration_vk|ffx_frameinterpolation_x64|ffx_opticalflow_x64)\.dll$/.test(ln)) out.fsrfg = true;
  else if (/^libxess(_dx11)?\.dll$/.test(ln)) out.xess = true;
  else if (ln === 'libxess_fg.dll') out.xefg = true;   // (XeSS Frame Generation: la de Intel)
  else if (ln === 'sl.interposer.dll') out.sl = true;
  else if (ln === 'unityplayer.dll') out.unity = true;
  if (/-win64-shipping\.exe$|-wingdk-shipping\.exe$/.test(ln)) out.ue = true;
  if (ln.endsWith('.exe') && out.exes.length < 60 && !HELPER_EXE.test(ln.slice(0, -4).replace(/-win64-shipping$|-wingdk-shipping$/, ''))) out.exes.push({ p: full, depth });
}
const hasInto = (g, t) => { const kn = gamecfg.known(g, (t.exes || []).map(x => (x && x.p) || x)); for (const k of (kn && kn.has) || []) t[k] = true; };
async function tech(g, force) {
  const s = gst(g.key);
  const dir = gameDir(g);
  if (!dir) return s.tech || null;
  let mt = 0; try { mt = (await fsp.stat(dir)).mtimeMs; } catch { return s.tech || null; }
  // (sin «api» -lo guardado antes del 11-12-2026-: se vuelve a mirar, para saber si es DirectX 12)
  if (!force && s.tech && s.tech.dir === dir && s.tech.mt === mt && Date.now() - (s.tech.at || 0) < 3 * 864e5 && 'api' in s.tech) {
    if (s.tech.exeFsrPart || !('exeFsrPart' in s.tech)) { await exeFsrInto(s, s.tech); save(); }
    hasInto(g, s.tech);
    return s.tech;
  }
  const t = await scanDir(dir, optiscaler.ownFiles(g.key)).catch(() => null);
  if (!t) return s.tech || null;
  t.dir = dir; t.mt = mt; t.at = Date.now();
  await exeFsrInto(s, t);
  // (12-12-2026: lo que trae un juego de la tabla -lib/gamecfg.js, has- aunque sus DLL tengan otro nombre o vayan dentro del .exe)
  hasInto(g, t);
  s.tech = t; save();
  return t;
}
// (12-12-2026, el usuario: «¿por qué me pone que va a usar XeSS Rendimiento en Arc Raiders si tengo una RX 9070 y tiene FSR 4?») hay juegos
// -los de Unreal Engine con el plugin de AMD, como Arc Raiders- que llevan FSR dentro del propio .exe, sin ninguna DLL de FidelityFX: solo se
// veía su XeSS (libxess.dll). Si las DLL no dicen FSR, se busca en el .exe del juego lo que deja el plugin -sus variables, r.FidelityFX.FSR /
// FSR3 / FSR4, r.FidelityFX.FI (su generación), los nombres de su código-, en texto normal y en UTF-16. Por trozos de 8 MB y como mucho ~6 s
// cada vez (un .exe de 800 MB en un disco duro): lo que falte, la siguiente. Guardado con el tamaño y la fecha del .exe (s.exeScan)
const FSR_TXT = [['FidelityFX', null], ['ffxFsr', 'fsr'], ['Fsr3Upscaler', 'fsr'], ['ffxFrameInterpolation', 'fsrfg']];
// (lo que va detrás de «FidelityFX»: «.FSR…» o « Super Resolution», el escalado; «.FI», su generación; lo demás -CAS, el enfoque- nada)
function fxKind(b, j, enc) {
  const t = enc === 'utf16le' ? b.toString('utf16le', j, Math.min(b.length, j + 64)) : b.toString('latin1', j, Math.min(b.length, j + 32));
  if (/^(\.FSR|_?FSR\d| Super Resolution)/i.test(t)) return 'fsr';
  if (/^(\.FI(?![A-Za-z])| Frame (Interpolation|Generation))/.test(t)) return 'fsrfg';
  return null;
}
async function exeFsr(file, prev, ms) {
  const sz = await fsp.stat(file);
  const same = !!(prev && prev.p === file && prev.size === sz.size && prev.mt === sz.mtimeMs);
  if (same && prev.done) return prev;
  const r = same ? Object.assign({}, prev) : { p: file, size: sz.size, mt: sz.mtimeMs, pos: 0, fsr: false, fsrfg: false, done: false };
  const ndl = [];
  for (const [w, k] of FSR_TXT) for (const enc of ['latin1', 'utf16le']) ndl.push({ b: Buffer.from(w, enc), enc, k });
  const CH = 8 << 20, OV = 160, t0 = Date.now(), lim = ms > 0 ? ms : 6000;
  const fh = await fsp.open(file, 'r');
  try {
    const buf = Buffer.alloc(CH + OV);
    // (al menos un trozo cada vez: con el disco lento, que avance)
    let n = 0;
    while (r.pos < r.size && !(r.fsr && r.fsrfg) && (n++ === 0 || Date.now() - t0 < lim)) {
      const start = Math.max(0, r.pos - OV);
      const { bytesRead } = await fh.read(buf, 0, CH + OV, start);
      if (!bytesRead) { r.pos = r.size; break; }
      const b = buf.subarray(0, bytesRead);
      for (const n of ndl) {
        if (n.k && r[n.k]) continue;
        for (let i = b.indexOf(n.b); i >= 0 && !(r.fsr && r.fsrfg); i = b.indexOf(n.b, i + 1)) {
          const k = n.k || fxKind(b, i + n.b.length, n.enc);
          if (k) { r[k] = true; if (n.k) break; }
        }
      }
      r.pos = start + bytesRead;
    }
    r.done = r.pos >= r.size || (r.fsr && r.fsrfg);
  } finally { await fh.close().catch(() => {}); }
  r.at = Date.now();
  return r;
}
async function exeFsrInto(s, t) {
  if (!t) return;
  if ((t.fsr && t.fsrfg) || !(t.exes || [])[0]) { t.exeFsrPart = false; return; }
  const was = s.exeScan, r = await exeFsr(t.exes[0], was).catch(() => null);
  if (!r) { t.exeFsrPart = false; return; }
  s.exeScan = r;
  if (r.fsr && !t.fsr) { t.fsr = true; t.fsrExe = true; }
  if (r.fsrfg && !t.fsrfg) { t.fsrfg = true; t.fsrfgExe = true; }
  t.exeFsrPart = !r.done;
  if (r !== was && r.done && (r.fsr || r.fsrfg)) log(`${path.basename(r.p)}: FSR dentro del .exe (sin DLL de FidelityFX)${r.fsr ? ': escalado' : ''}${r.fsrfg ? (r.fsr ? ' y' : ':') + ' generación de fotogramas' : ''}`);
}
function gameDir(g) {
  if (!g) return null;
  const exe = g.launch?.exe, d = g.dir || (typeof exe === 'string' && /\.exe$/i.test(exe) ? exe : null);
  return model.installFolder(d && /\.exe$/i.test(d) ? path.dirname(d) : d);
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
  const cpu = (txt.match(/(?:processor|procesador|cpu)\s*:\s*([^\n]+)/i)?.[1] || '').trim().slice(0,160);
  const ram = +(txt.match(/(?:memory|memoria)\s*:\s*(\d+)\s*GB/i)?.[1] || 0);
  const vram = +(txt.match(/VRAM\s*:?\s*(\d+)\s*GB/i)?.[1] || 0);
  return { idx, cpu, res, ram, vram, fps: fm && +fm[1] >= 30 && +fm[1] <= 144 ? +fm[1] : 60, gpu: line.trim().slice(0, 160) };
}
const reqWait = new Map();
function requirementId(g) {
  const direct = steamId(g) || gamecfg.find(g, [])?.steam?.[0];
  if (direct) return direct;
  return require('./pcgw').cachedApp(g.title);
}
async function steamInfo(g) {
  const id = requirementId(g); if (!id) return null;
  const s = gst(g.key);
  if (s.steam?.version === 2 && (!s.steam.id || s.steam.id === id) && Date.now() - (s.steam.at || 0) < (s.steam.req ? 30 : 1) * 864e5) return s.steam;
  if (reqWait.has(id)) {
    const shared = await reqWait.get(id);
    if (shared) { s.steam = shared; save(); }
    return shared;
  }
  const p = (async () => {
    try {
      const r = await fetch(`https://store.steampowered.com/api/appdetails?appids=${id}&filters=basic,categories,genres&l=english`, { headers: { 'User-Agent': 'Playnido/1.0 (Windows game launcher)' }, signal: AbortSignal.timeout(12000) });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json())[id];
      if (!j || !j.success) { s.steam = { version:2, id, at: Date.now(), none: true }; save(); return s.steam; }
      const d = j.data || {}, pr = d.pc_requirements || {};
      const rec = reqParse(pr.recommended || ''), min = reqParse(pr.minimum || '');
      s.steam = { version:2, id, at: Date.now(), req: rec.idx ? rec : min.idx ? Object.assign(min, { min: true }) : null, cats: (d.categories || []).map(x => x.id), genres: (d.genres || []).map(x => String(x.description || '')) };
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
  // (12-12-2026, el usuario: «¿en Sparking Zero por qué no activas Smooth Motion / AFMF?») «JcJ online» de Steam solo dice que el juego
  // tiene algún modo contra otros por internet: lo llevan muchos juegos que se juegan sobre todo solos (Dragon Ball: Sparking! ZERO, con
  // su tope de 60 FPS, se quedaba en 60 en una tele de 120). Eso solo ya no lo hace competitivo; sí la lista de Playnido, un antitrampas,
  // VAC, JcJ en red local o ser multijugador masivo. En su ficha se puede marcar «Es competitivo»
  const auto = why.some(w => w !== 'pvp');
  const o = (cfg().games[g.key] || {}).comp;
  return { v: o === 'yes' ? true : o === 'no' ? false : auto, auto, why, over: o === 'yes' || o === 'no' ? o : 'auto', ac: (t.ac || []).length > 0 || cats.includes(8) };
}

// ---------- juegos con los FPS atados al motor ----------
// (11-12-2026, Dark Souls III y Dragon Ball: Sparking! ZERO en el PC del usuario: no pasan de 60 FPS aunque la gráfica pueda -su física y su lógica van a 60-.
// Sin saberlo, el cálculo creía que con más escalado llegaría a más y elegía peor imagen sin ganar nada.) Con un tope, los FPS del juego
// no se estiman por encima de él: se elige el escalado de más calidad que llega al tope, el límite no pasa de él y por encima solo llega la
// generación de fotogramas (Smooth Motion: hasta el doble). Solo juegos con el tope comprobado (su id de Steam y, si se sabe seguro, su
// .exe); los demás, si en una partida se ve que no pasan de 30 o 60 con la gráfica sin ir al máximo, se aprende (learn: s.lock).
const FPS_LOCK = { 374320: 60, 570940: 60, 335300: 60, 814380: 60, 1245620: 60, 2622380: 60, 524220: 60, 1113560: 60, 1778820: 60, 1364780: 60, 1971870: 60, 1790600: 60 };
const LOCK_DAYS = 21;
const FPS_LOCK_EXE = { darksoulsiii: 60, darksoulsremastered: 60, darksoulsii: 60, sekiro: 60, eldenring: 60, nightreign: 60, nierautomata: 60 };
function lockOf(g, s) {
  const m = /^steam:(\d+)$/.exec(g.key || '');
  if (m && FPS_LOCK[m[1]]) return { fps: FPS_LOCK[m[1]], src: 'list' };
  for (const p of [...(s.exes || []), ...((s.tech || {}).exes || [])]) {
    const n = path.basename(String(p)).toLowerCase().replace(/\.exe$/, '');
    if (FPS_LOCK_EXE[n]) return { fps: FPS_LOCK_EXE[n], src: 'list' };
  }
  // (aprendido: vale LOCK_DAYS y se vuelve a comprobar. Con él, el límite va en ese número y el juego ya no puede enseñar que pasa de ahí: uno mal
  // aprendido -un rato en un menú a 30- se quedaba para siempre)
  if (s.lock && s.lock.fps > 0 && Date.now() - (s.lock.at || 0) < LOCK_DAYS * 864e5) return { fps: s.lock.fps, src: 'meas' };
  return null;
}

// (12-12-2026, el usuario: «Sparking Zero va a cámara lenta teniendo 120 de objetivo, evita que pase eso en ningún juego») los que llevan la
// velocidad atada a los FPS -los de lucha, que van a 60 fijos: a 30 FPS van a la mitad de velocidad-. floorOf: los FPS de los que Playnido no
// deja bajar al juego por lo que pone él -el límite, la generación-. En los que tienen el tope en su motor (lockOf), ese tope: no hace falta
// saber si van a cámara lenta, por debajo de él nunca se gana nada. slow: seguro que van a cámara lenta (manda hasta sobre el objetivo elegido)
const SLOW_RX = /\b(sparking zero|street fighter|tekken|mortal kombat|injustice|guilty gear|dragon ball fighterz|dragon ball xenoverse|king of fighters|granblue fantasy versus|blazblue|under night|melty blood|soulcalibur|dead or alive|skullgirls|virtua fighter|samurai shodown|fatal fury|garou|marvel vs capcom|ultimate marvel|naruto|jump force|my hero ones justice|demon slayer|jujutsu kaisen|kill la kill|persona 4 arena|2xko|them s fightin herds|power rangers battle)\b/;
function floorOf(g, s) {
  const lk = lockOf(g, s), slow = SLOW_RX.test(normT(g.title));
  return { fps: Math.max(lk ? lk.fps : 0, slow ? 60 : 0), slow };
}

// ---------- el plan ----------
const K = 0.8;   // (los FPS no crecen del todo en proporción a los píxeles: parte del trabajo no depende de la resolución)
const pix = h => h * h;
// FPS sin escalar a la resolución de salida, por los requisitos de Steam (los «recomendados» suelen ser 1080p a 60 en alto)
// Requisitos recomendados publicados en Steam, disponibles también sin red.
// 1080p a 60 es una hipótesis inicial del modelo, no una medición.
function knownRequirements(g) {
  const id = requirementId(g);
  // Perfil alto a 1440p de KCD II, tabla de Warhorse reproducida en
  // https://www.windowscentral.com/gaming/kingdom-come-deliverance-2-pc-system-requirements-specs
  return ({1771300:{idx:1.5, gpu:'RTX 4070', cpu:'Intel Core i7-13700K', ram:32, res:1440, fps:60},292030:{idx:.72, gpu:'RTX 2060 Super', ram:16, vram:8},3321460:{idx:.95, gpu:'RTX 2080', ram:16}})[id];
}
function requirements(g) {
  const known = knownRequirements(g), steam = gst(g.key).steam?.req;
  if (!steam?.idx) return known;
  if (!known || (!steam.min && !known.res)) return steam;
  return {...steam, ...known, min:false};
}
function nativeEst(g, gpu, H, profile) {
  const s = gst(g.key), req = requirements(g) || model.fallbackRequirement(s.tech,profile);
  let recIdx = req && req.idx > 0 ? req.idx : 0.8, recRes = (req && req.res) || 1080, recFps = (req && req.fps) || 60;
  if (req && req.min) { recIdx *= 1.6; }   // (solo los mínimos: 1080p a 30-60 en bajo; lo recomendado sería bastante más)
  const ram = st.caps?.cpu?.ramMB || 0;
  const memory = (ram && req?.ram && ram < req.ram*960 ? .85 : 1) *
    (gpu.vram && req?.vram && gpu.vram < req.vram*960 ? .85 : 1);
  const fpsRec = recFps * (gpu.idx || 0.5) / recIdx * memory;
  return fpsRec * Math.pow(pix(recRes) / pix(H), K);
}
const ratioOf = m => RATIO[m] || (/^r\d{2}(?:\.\d+)?$/.test(m) ? +m.slice(1) / 100 : 1);
const scalePercent = mode => RES_PCT[mode] || 100*ratioOf(mode);
const modeBase = (native, H, mode, up) => {
  // La escala interna no cambia de técnica al pasar del 99 al 100 %.
  if (up === 'res') return native * Math.pow(100 / scalePercent(mode), 2*K);
  const r = ratioOf(mode);
  return native * Math.pow(1 / (r * r), K) * (mode === 'native' || mode === 'dlaa' ? 1 : 0.9);   // (DLSS cuesta ~10 % a la resolución de salida)
};
const FG_COST = { sm: 0.9, afmf: 0.9, dlssg: 0.88, os: 0.85, fsrfg: 0.88, xefg: 0.88 };
// (la generación del driver -Smooth Motion en NVIDIA, AFMF en AMD-. frl: ¿el límite del driver cuenta también los fotogramas generados?;
// etw: ¿los ve el contador -ETW-? Lo de serie de cada una -frlDef, etwDef- y, si lo medido dice otra cosa, lo aprendido -st-)
// (12-12-2026, el usuario: «en Sparking Zero va a cámara lenta con 120 de objetivo» y «con el límite en 120 pone 122 FPS todo el rato»)
// medido en este PC -driver 610.88, una ventana de prueba en DirectX 11 y 12-: con Smooth Motion el límite del driver va a lo que SALE: en 60
// dejaba el juego a 30 (y los que llevan la lógica atada a los FPS, a media velocidad); en 120, a 60 ×2. Y ETW cuenta los dos: los 61 que se
// leían como «del juego» y se doblaban eran los de la pantalla. Antes se creía lo contrario (la mitad del objetivo y el contador por dos)
const DRV_FG = { sm: { frl: 'smFrlOut', etw: 'smEtwOut', frlDef: true, etwDef: true, name: 'Smooth Motion' }, afmf: { frl: 'afmfFrlOut', etw: 'afmfEtwOut', frlDef: false, etwDef: false, name: 'AFMF' } };
const drvFlag = (fg, k) => { const d = DRV_FG[fg]; return !!d && (typeof st[d[k]] === 'boolean' ? st[d[k]] : d[k + 'Def']); };
const drvHalf = fg => !!DRV_FG[fg] && !drvFlag(fg, 'frl');
const drvEtwOut = fg => drvFlag(fg, 'etw');
// (lo del juego -base- y lo que se ve -out- de una muestra de perf.exe con esa generación. pair: 2, van por parejas -el del juego y el
// generado pegados: native/perf/Perf.cs, Rate-, así que los del juego son la mitad; 1, no; sin pair, no se sabe: lo de serie)
function realOf(fg, mult, z) {
  if (!DRV_FG[fg]) return { base: fg ? z.fps / (mult || 2) : z.fps, out: z.fps };
  if (z.pair === 2) return { base: z.fps / 2, out: z.fps };
  if (!drvEtwOut(fg)) return { base: z.fps, out: z.fps * 2 };
  // (ETW las ve y no hay parejas: no está generando -un vídeo, el driver no lo aplica a este juego-)
  return z.pair === 1 ? { base: z.fps, out: z.fps } : { base: z.fps / 2, out: z.fps };
}
// (12-12-2026, «pone que ha detectado que tengo 80 FPS») ¿se ha visto de verdad que la generación del driver genera? La de NVIDIA, medida (DRV_FG); AFMF,
// solo si el contador ha visto sus parejas. Sin eso, lo que se ha medido es lo que hay: 80 son 80, no 160
const fgSeen = fg => !DRV_FG[fg] || fg === 'sm' || st[DRV_FG[fg].etw] === true;
const cKey = c => c.mode + (c.fg ? '+' + c.fg + (c.mult > 2 ? 'x' + c.mult : '') : '');
// (el escalado que tiene que quedar puesto en el juego: DLSS con el del driver; el del juego que va con esta gráfica; con OptiScaler, uno del
// que pueda sacar la imagen -gameCfgApply, todoLearn, upLearn-)
const upWantOf = (p, t) => p.up === 'dlss' ? 'dlss' : p.up === 'game' ? p.upName || null : p.up === 'os' ? p.upName || (t.dlss || t.sl ? 'dlss' : t.fsr ? 'fsr' : t.xess ? 'xess' : null) : null;
// (el modo que se pide en el menú del juego: con su escalado -up 'game'-, el del paso; en el driver -DLSS- y en OptiScaler lo ponen ellos)
const upModeOf = p => ['game','dlss','os'].includes(p.up) ? (p.pick.mode === 'native' ? 'q' : p.pick.mode) : null;
// (la generación del propio juego: true, encendida -es la elegida-; false, apagada -la pone Playnido y chocarían-; null, como esté)
const fgOnOf = p => nativeFg(p.pick.fg) ? true : p.disableFg || ['os', 'sm', 'afmf'].includes(p.pick.fg) ? false : null;
// (12-12-2026, el usuario: «no entiendo por qué me sigue poniendo qué ajustes tengo que elegir, el launcher tiene que cambiarlos él») lo
// que se le pedía elegir en el menú del juego -escalado y modo (up), su generación (fg) o apagarla (fgOff)- fuera si Playnido ya sabe
// ponerlo: lo que pone de serie (gcUp; el modo y la generación por su nombre: lib/gamecfg.js upMode / fgAuto) o lo aprendido de lo que
// eligió el usuario (upLearn). Si no, se pide UNA vez (sig; upAsk: los ya dichos al abrir el juego) y, si se sabe dónde guarda sus ajustes,
// se aprende de lo que cambie en esa partida (learn: el aviso lo dice; upLearnStart / upLearnEnd)
function todoLearn(s, todo, o) {
  const ul = s.upLearn || null, ask = s.upAsk || {}, gc = o.gc || null, w = o.upW || null;
  const sameUp = !!(gc && ul && w && ul.up === w);
  return todo.filter(x => {
    if (!['up', 'fg', 'fgOff'].includes(x.k)) return true;
    let ok = false;
    if (x.k === 'up') {
      // (gc.mode: el modo por sus valores, en los de la tabla -Kingdom Come 2, Crimson Desert-)
      const byName = !!(gc && ((gc.upMode && (gc.upMode[w] || gc.upMode.any)) || (gc.mode && gc.mode.vals[x.mode] != null)) && ['q', 'b', 'p'].includes(x.mode));
      const techOk = !!o.gcUp || (sameUp && (ul.tech || []).length > 0);
      const modeOk = !x.mode || byName || (sameUp && ((ul.modes || {})[x.mode] || []).length > 0);
      ok = techOk && modeOk;
      if (!ok && techOk) x.techOk = true;   // (el escalado ya lo pone Playnido: solo el modo)
      x.sig = 'up|' + (w || '') + '|' + (x.mode || '');
    } else if (x.k === 'fg') {
      ok = !!(gc && (gc.fg || gc.fgSelect?.choices[x.name] || (gc.fgAuto && (gc.fgAuto[x.name] || gc.fgAuto.any)) || (ul && ul.fg && (ul.fg.on || []).length && (!ul.fg.name || ul.fg.name === x.name))));
      x.sig = 'fg|' + x.name;
    } else {
      ok = !!(gc && (gc.fgSelect?.choices.off || (gc.fg && gc.fg.off) || (gc.fgAuto && Object.keys(gc.fgAuto).length) || (ul && ul.fg && (ul.fg.off || []).length)));
      x.sig = 'fgOff';
    }
    if (ok) return false;
    x.learn = !!(gc && gc.fmt !== 'reg');
    return !ask[x.sig];
  });
}
// (lo aprendido que toca poner con este plan: [{ k, v, why, role }] -lib/gamecfg.js wantOf, o.learn-)
function learnSets(s, p, t, w) {
  const ul = s.upLearn, out = [];
  if (!ul) return out;
  if (p.up && ul.up && ul.up === w) {
    for (const e of ul.tech || []) out.push({ k: e.k, v: e.v, why: 'up', role: 'tech' });
    const m = upModeOf(p);
    if (m) for (const e of (ul.modes || {})[m] || []) out.push({ k: e.k, v: e.v, why: 'up', role: 'mode' });
  }
  const fo = fgOnOf(p, t);
  if (ul.fg && fo === true && (!ul.fg.name || ul.fg.name === p.pick.fg)) for (const e of ul.fg.on || []) out.push({ k: e.k, v: e.v, why: 'fg', role: 'fg' });
  if (ul.fg && fo === false) for (const e of ul.fg.off || []) out.push({ k: e.k, v: e.v, why: 'fgOff', role: 'fg' });
  return out;
}
// (el archivo de ajustes del juego al abrirlo con algo pedido -después de lo puesto por Playnido-, para ver al cerrarlo qué ha cambiado el
// usuario. Solo en memoria: si Playnido se cierra con el juego abierto, esa vez no se aprende)
const upSnap = new Map();
async function upLearnStart(key, file, o) {
  let txt; try { const sz = await fsp.stat(file); if (!sz.isFile() || sz.size > 2 * 1024 * 1024) return false; txt = gamecfg.readTxt(await fsp.readFile(file)).txt; } catch { return false; }
  if (txt.includes('\0')) return false;   // (binario)
  upSnap.set(key, Object.assign({ file, txt, at: Date.now() }, o));
  return true;
}
async function upLearnEnd(key) {
  const sn = upSnap.get(key); if (!sn) return null;
  upSnap.delete(key);
  let txt; try { txt = gamecfg.readTxt(await fsp.readFile(sn.file)).txt; } catch { return null; }
  const d = cfgfind.upDiff(sn.txt, txt, sn.file, sn.up), kinds = new Set(sn.kinds || []), s = gst(key), title = (deps.game(key) || {}).title || key;
  const tech = kinds.has('up') ? d.filter(x => x.role === 'tech') : [], mode = kinds.has('up') && sn.mode ? d.filter(x => x.role === 'mode') : [];
  const fg = kinds.has('fg') || kinds.has('fgOff') ? d.filter(x => x.role === 'fg') : [];
  if (!tech.length && !mode.length && !fg.length) { log(`${title}: en esta partida no ha cambiado en sus ajustes lo que se le pedía elegir en su menú (${[...kinds].join(', ')}): nada que aprender`); return null; }
  const same = !!(s.upLearn && String(s.upLearn.file).toLowerCase() === String(sn.file).toLowerCase());
  const ul = same && s.upLearn.up === sn.up ? s.upLearn : { file: sn.file, up: sn.up, tech: [], modes: {}, fg: same ? s.upLearn.fg || null : null };
  const put = (l, e) => { const i = l.findIndex(x => x.k === e.k), v = { k: e.k, v: e.v }; if (i >= 0) l[i] = v; else l.push(v); };
  ul.tech = ul.tech || []; ul.modes = ul.modes || {};
  for (const e of tech) put(ul.tech, e);
  if (mode.length) { const l = ul.modes[sn.mode] = ul.modes[sn.mode] || []; for (const e of mode) put(l, e); }
  if (fg.length) {
    const on = kinds.has('fg');
    ul.fg = { name: on ? sn.fgName || null : (ul.fg && ul.fg.name) || null, on: fg.map(e => ({ k: e.k, v: on ? e.v : e.prev })), off: fg.map(e => ({ k: e.k, v: on ? e.prev : e.v })) };
  }
  ul.at = Date.now(); s.upLearn = ul; save();
  log(`${title}: aprendido de lo que elegiste en su menú (${homeOut(sn.file)}): ${[...tech, ...mode, ...fg].map(e => cfgfind.bare(e.k) + ' ' + e.prev + ' → ' + e.v).join(', ')}; desde ahora lo pone Playnido`);
  return ul;
}
// (el escalado del juego que mejor va en esta gráfica: el que hay que elegir en su menú. null: el juego no trae ninguno)
function upOf(gpu, t) {
  const rtx = gpu.vendor === 'nvidia' && /^rtx/.test(gpu.fam || '');
  const l = rtx ? ['dlss', 'xess', 'fsr'] : gpu.vendor === 'intel' ? ['xess', 'fsr'] : ['fsr', 'xess'];
  return l.find(x => x === 'dlss' ? t.dlss || t.sl : t[x]) || null;
}
// (los días que no se vuelve a probar OptiScaler en un juego en el que no se ha podido poner: la carpeta protegida, otro mod…)
const OS_FAIL_DAYS = 3;
// (lo que da un nivel menos de calidad gráfica del juego, más o menos: de épico a alto en Unreal Engine 5, de alto a medio…; lo medido lo
// corrige. Q_MAX: lo más que se baja)
const Q_GAIN = 1.22, Q_MAX = 3, FGQ = 1.5;
// Fracción de muestras que deben alcanzar el umbral en un plan nuevo o ya validado.
const OK_MOST = .8, OK_HOLD = .75;
// ---------- lo medido, como «FPS sin escalar» a una resolución ----------
// (12-12-2026, el usuario: «sigue mejorando lo de fps objetivo») lo que da la gráfica en un juego no depende del objetivo, de la generación
// ni del escalado elegidos: lo medido con cualquiera de ellos se pasa a «sin escalar» (modeBase, FG_COST, el nivel de calidad) y a la
// resolución que se pide (por los píxeles, como nativeEst). Antes solo valía lo medido con el mismo plan exacto (sig): al cambiar el
// objetivo o la generación -Sparking! ZERO al dejar de ser competitivo-, se tiraba y se volvía a la estimación. Con la misma gráfica.
// head: con el juego en un tope -lim: el de su motor o un límite puesto- y la GPU lejos del máximo, la gráfica daría más: lo medido entre lo
// que se usaba de GPU, hasta el centro de la franja. Con poca carga los relojes varían, así que se limita la extrapolación.
function measNative(k, m, H, gpuName, room = Q_MAX) {
  if (!m || !(m.base > 0)) return null;
  const sp = String(m.sig || '').split('|'), mH = +sp[1] || 0;
  if (!mH || (gpuName && sp[2] !== gpuName)) return null;
  const mode = String(k).split('+')[0];
  // Las versiones antiguas registraban el número de pasos solicitado,
  // aunque la calidad ya estuviera en su mínimo. El dato de FPS sí vale.
  const effectiveDrop = Math.min(m.q || 0, m.qRoom ?? room);
  // Con GPU saturada los tramos difíciles sí predicen la resolución útil.
  const sustained = m.rough && m.gpuLow >= 88 && m.lowBase > 0
    ? Math.max(m.base * .75, .45 * m.base + .55 * Math.min(m.lowBase,m.stressBase || Infinity)) : m.base;
  const n = sustained / (modeBase(1, mH, mode, sp[3]) * (m.fg ? FG_COST[m.fg] || 0.9 : 1)) / Math.pow(Q_GAIN, effectiveDrop - (m.plus || 0)) * Math.pow(pix(mH) / pix(H), K);
  // (sin lectura de la gráfica -en algunos PC Windows no la da- y sin estar en ningún límite: lo medido es lo que da)
  const load = m.gpuLoad === undefined ? m.gpu : m.gpuLoad;
  const full = load >= GPU_GOAL.min || (!(load >= 5) && !(m.lim > 0));
  const headK = !full && m.lim > 0 && load >= 15 && !m.rough ? Math.min(2.5, GPU_TARGET / load) : 1;
  return { n, nh: n * headK, full, head: headK > 1, at: m.at || 0, blind: !(load >= 5), lim: m.lim > 0, gpu: load };
}
// ---------- lo calculado con los requisitos de Steam, corregido con lo medido en los demás juegos ----------
// (12-12-2026) los «recomendados» de Steam son una referencia floja: en este PC, Sparking! ZERO daba ~1,6 veces lo calculado (su primer plan
// bajó la resolución al 58 % con la GPU al 39 %). Por cada juego medido -con la GPU al máximo, o en un tope con GPU de sobra-, lo medido
// entre lo calculado (r), por gráfica. Los juegos aún sin medir usan la mediana de los demás (con 2 o más; entre ×0,6 y ×1,8): src 'calib'.
// Lo medido del propio juego, cuando lo hay, manda como siempre
const CALIB_MIN = 2, CALIB_MAX = 12;
function calibAdd(key, g, m, k, H) {
  const gpu = (st.caps || {}).gpu, s = gst(key);
  if (!g || !gpu || !gpu.name || !(s.steam && s.steam.req) || !m) return;
  if (String(m.sig || '').split('|').length > 5) return;
  const v = measNative(k, m, H, gpu.name); if (!v || v.blind || !(v.full || v.head)) return;
  const e = nativeEst(g, gpu, H); if (!(e > 0)) return;
  const r = Math.max(0.3, Math.min(3, (v.full ? v.n : v.nh) / e));
  if (!st.calib || typeof st.calib !== 'object' || Array.isArray(st.calib)) st.calib = {};
  const l = (Array.isArray(st.calib[gpu.name]) ? st.calib[gpu.name] : []).filter(x => x && x.k !== key);
  l.push({ k: key, r: Math.round(r * 1000) / 1000, full: v.full, at: Date.now() });
  st.calib[gpu.name] = l.slice(-CALIB_MAX);
}
function calibOf(key, gpuName) {
  const l0 = (st.calib || {})[gpuName], l = (Array.isArray(l0) ? l0 : []).filter(x => x && x.k !== key && x.r > 0);
  if (l.length < CALIB_MIN) return null;
  return { k: Math.max(0.6, Math.min(1.8, median(l.map(x => x.r)))), n: l.length };
}

// (12-12-2026) el plan y, si la generación de fotogramas obligaría al juego a ir por debajo de su velocidad, el mismo sin ella: con el ×2 el
// juego va a la mitad del objetivo -con 120, a 60; con 90, a 45-. En los que tienen un mínimo (floorOf), si esa mitad no llega a él. En los
// demás no se sabe si van a cámara lenta por debajo de 60: si la gráfica puede con 60 o más sin generación y nunca se les ha visto pasar de
// 60 (seenHi: entonces no van atados a 60), tampoco
const onBattery = () => { try { const pm = require('electron').powerMonitor; return !!(pm && pm.isOnBatteryPower && pm.isOnBatteryPower()); } catch { return false; } };
function measurements(s,battery) {
  const local = {...s.meas};
  for (const [k,v] of Object.entries(s.otherPower || {}))
    if (v?.sig?.split('|').includes('bat') === battery && local[k]?.sig?.split('|').includes('bat') !== battery) local[k]=v;
  return local;
}
const nativeFg = fg => ['dlssg','fsrfg','xefg','nativefg'].includes(fg);
// LimitFPS de The Witcher 3 se aplica antes de generar los fotogramas.
// En los demás juegos solo se acepta la excepción comprobada en una partida.
function countsOutput(s,T,fg,mult,profile) {
  const rule=s.gLimFull;
  return profile!=='witcher3' && !!fg && rule?.verified===true && rule.T===T &&
    rule.fg===fg && rule.mult===mult && rule.profile===profile;
}
function nativeGeneration(gpu,t,gc,learned) {
  // La compatibilidad del juego no depende de poder escribir el perfil del driver.
  const keys = {...gc?.fgAuto, ...gc?.fgSelect?.choices};
  const supported = name => !!(t[name] || keys[name] || (learned?.name === name && learned.on?.length));
  const order = [];
  if (gpu.vendor === 'nvidia' && /^rtx(40|50)$/.test(gpu.fam)) order.push('dlssg');
  if (gpu.vendor === 'intel' && gpu.fam === 'arc') order.push('xefg');
  // En las integradas el nombre no siempre identifica la arquitectura. Para
  // esas GPU exigir el interruptor de FSR del juego, además del fabricante.
  if (/^(rtx|rdna|arc)/.test(gpu.fam || '') ||
      (keys.fsrfg && /^(amd|nvidia|intel)$/.test(gpu.vendor))) order.push('fsrfg');
  const choices = order.filter(supported);
  // Una opción concreta en el archivo es mejor evidencia que una biblioteca instalada.
  return choices.find(name => keys[name] || (learned?.name === name && learned.on?.length)) ||
    (keys.any && !gc?.fgSelect && !Object.keys(keys).some(k=>k !== 'any') ? 'nativefg' : null) ||
    (learned?.on?.length && (!learned.name || learned.name === 'nativefg') ? 'nativefg' : choices[0] || null);
}
function launchOptions(g) {
  const dir = gameDir(g);
  return dir && fs.existsSync(dir) ? {} : {noExternal:true,noDriver:true};
}
function plan(g, options = {}) {
  const s = gst(g.key), c = cfg(), gs=c.games[g.key] || {};
  if (gs.windowFx === 'yes' && foWants(g,c) && deps.windowHost && !notGame(g) &&
      !compOf(g).v && !compOf(g).ac && !optiscaler.installed(g.key) && windowFx.engine()) {
    const T=targetOf(c,screenNow(),gs);
    const fx=windowFx.profile(deps.windowHost.screen(),T,
      c.fg!==false && gs.fg!=='no' && !s.controls?.fgActive && (T>60 || gs.fg==='yes'));
    if (fx) {
      // La imagen externa no forma parte del contador del juego. No aplicar
      // perfiles de interpolación ni contar imágenes todavía no generadas.
      const base=planRun(g,{...options,noExternal:true,noConfig:true,noFg:true,noUp:true});
      return {...base,windowFx:fx,up:null,upName:null,fg:null,pendingUp:false,pendingFg:null,todo:[],hints:[],disableFg:false};
    }
  }
  let p = planRun(g, options);
  // Solo bajar la resolución de salida si el usuario la dejó en automático,
  // no hay escala interna útil y el controlador anuncia un modo compatible.
  const m0 = measurements(s,onBattery())[p.pick.key];
  const stress = m0?.sig === p.sig && m0.rough && m0.gpuLow>=GPU_GOAL.min && m0.stressBase>0 && s.gpuTrial?.sig!==p.sig;
  const gpuBound = stress || (m0?.sig === p.sig && m0.gpu >= 90 && m0.out < p.T*OK_FRAC);
  const cpuBound = p.cpuLim || (p.cpuEstimate && p.pick.base >= p.cpuEstimate - 1);
  // Solo reducir la salida si el escalado ya se ha agotado. Respetar
  // la resolución fijada por el usuario y el techo de CPU o del motor.
  // (18-12-2026: probando un modo de escalado de más calidad -gpuTrial- no se baja la resolución de salida: aún no hay nada medido con él y la
  // estimación sola la bajaba a 1440p -Expedition 33-, justo lo contrario de subir la calidad. Lo dice la partida)
  const upTrial = s.gpuTrial?.sig===p.sig && s.gpuTrial.key===p.pick.key && Date.now()-s.gpuTrial.at<14*864e5;
  if (!options.noConfig && !upTrial && s.controls?.size && !resSetting(c,screenNow(),c.games[g.key]) &&
      (!p.up || p.pendingUp || gpuBound || (p.H >= 1440 && p.pick.out < p.T*.75)) &&
      !cpuBound && !p.lock && !(m0?.sig === p.sig && m0.gpu >= 0 && m0.gpu < 90) &&
      p.pick.out < Math.min(p.T,p.gameMax || Infinity)*OK_FRAC && !p.comp.v && !p.comp.ac) {
    for (const height of resOptions(screenNow())) {
      if (height >= p.H) continue;
      const next = planRun(g,{...options,height});
      if (next.size && next.pick.out > p.pick.out * 1.05 && next.H * ratioOf(next.pick.mode) >= 540) p = next;
      if (p.pick.out >= Math.min(p.T,p.gameMax || Infinity)*OK_FRAC) break;
    }
  }
  try {
    const m = p.pick.mult || 1, b = p.pick.fg ? Math.min(p.T, p.lock ? p.lock * m : Infinity) / m : 0;
    if (!p.pick.fg) return p;
    // (y en los que van a cámara lenta, si lo medido dice que con la generación -que le quita un ~10 % a la gráfica- no llega a su velocidad)
    const noGeneration = () => planRun(g,{...options,height:p.size?.[1],noFg:true});
    if (p.slow && ['meas','learn'].includes(p.src) && p.pick.base < p.floor * OK_FLOOR) return noGeneration();
    // Si el motor no puede alimentar la interpolación, comprobar primero qué
    // consigue sin ella. Evita sacrificar respuesta por un contador alto.
    // Una medición de otro método (p. ej. OptiScaler sin reescalado)
    // no prueba que falten FPS de base con los ajustes recién encontrados.
    if (c.games[g.key]?.fg === 'yes' && (!p.sameMeasurement || p.pick.base >= 30) && b >= 30 && !p.slow) return p;
    if (!p.lock && p.sameMeasurement && p.pick.base < 38 && ['learn','meas'].includes(p.src)) {
      const q = noGeneration();
      if (q.pick.base >= p.pick.base && !q.pendingUp) return q;
    }
    if (b >= 58) return p;
    if (p.floor > 0 && b < p.floor * OK_FLOOR) return noGeneration();
    if (p.floor > 0 || (gst(g.key).seenHi || 0) >= 66) return p;
    const q = noGeneration(), l = q.cands[q.cands.length - 1];
    if (p.T >= 80 && b >= 40) return l && l.out >= p.T * OK_FRAC ? q : p;
    return l && l.out >= 60 ? q : p;
  } catch (e) { deps.log(e); return p; }
}
// (13-12-2026, el usuario: «¿por qué subir gráficos solo en 3 juegos? En todos los posibles») se puede subir la calidad de los juegos cuyos ajustes
// Playnido ya sabe bajar: los de la tabla, cualquier juego de Unreal Engine 4 / 5 (sus sg.*, de 0 a 3 -Épico-; Cinemático nunca) y los encontrados
// por su nombre cuyo archivo trae la lista de valores de cada ajuste (sin ella no se sabe cuál es el siguiente: no se sube). Sin receta, nada
function qPlusOk(gc) { return !!(gc && gc.q && (!gc.q.gen || Object.values(gc.q.opts || {}).some(l => Array.isArray(l) && l.length > 1) || (gc.q.keys || []).some(k => gamecfg.qRangeMax && gamecfg.qRangeMax(k) != null) || (gc.q.keys || []).length >= 3)); }   // (13-12-2026: con 3 o más, el rango que dicen sus propios valores: lib/gamecfg.js wantOf)
function planRun(g, opt) {
  const c = cfg(), s = gst(g.key), cp = st.caps || {}, gpu = cp.gpu || { vendor: 'other', idx: 0.5, fam: 'other' }, f = feats(cp);
  const gs = c.games[g.key] || {}, scr = screenNow(), T = targetOf(c, scr, gs), requestedH = resOf(c,scr,gs);
  const t = {...s.tech}, comp = compOf(g), v = gpu.vendor;
  hasInto(g,t);
  // OptiScaler: el puesto a mano desde la ficha (osUser) se queda y manda; el de FPS objetivo (osAuto) solo mientras este plan lo use.
  // osEl: se puede poner sin preguntar (sin antitrampas, no competitivo, con un escalado en el juego del que sacar la generación)
  // (osBad: este juego se cerraba al abrirlo con OptiScaler -osCheck-: nunca más, salvo que el usuario lo ponga a mano otra vez. noOs: lo mismo, ya
  // sabido de antes -lib/gamecfg.js: Crimson Desert-; el puesto a mano sí se respeta)
  const osBad = !!s.osBad, kn = gamecfg.known(g, s.exes || t.exes);
  const osInst = optiscaler.ENABLED && optiscaler.installed(g.key), osAuto = osInst && optiscaler.isAuto(g.key), osUser = osInst && !osAuto && !osBad;
  const ac = !!comp.ac || (t.ac || []).length > 0;
  const osIn = optiscaler.ENABLED ? optiscaler.fgInput({ tech: t, gpu: { vendor: v } }) : null;
  const osFail = s.osFail && Date.now() - (s.osFail.at || 0) < OS_FAIL_DAYS * 864e5 ? s.osFail.e : null;
  // (api: con qué dibuja el juego, por su .exe -peApis-. La generación de OptiScaler solo va en DirectX 12: en un juego que seguro que no lo
  // es -DirectX 11 o Vulkan sin DirectX 12-, no se pone para eso. dx12: su .exe trae DirectX 12. Antes solo contaba si no traía también
  // DirectX 11 ni Vulkan, y los de Unreal Engine 5 -Expedition 33- traen los tres aunque vayan en DirectX 12: se quedaban sin OptiFG.
  // run11: en una partida con OptiScaler no cargó d3d12.dll -iba en DirectX 11-: apiCheck)
  const run11 = !!(s.run12 && s.run12.v === false && Date.now() - (s.run12.at || 0) < 30 * 864e5);
  const api = t.api || null, dx12 = !!(api && api.d3d12) && !run11, noDx12 = !!(api && api.n > 0 && !api.d3d12) || run11;
  // (11-12-2026, el usuario: «no entiendo por qué no usas OptiScaler en los juegos que no son DirectX 12, sí que se puede; lo de no darlo era
  // para los competitivos») OptiScaler vale en DirectX 11, 12 y Vulkan para el escalado; su generación de fotogramas, solo en DirectX 12
  // (osCan, abajo). Solo no va en los competitivos, con antitrampas, sin escalado en el juego o en una carpeta de la Microsoft Store
  // (gs.os 'no': lo quitó el usuario en este juego con «Quitar OptiScaler»: FPS objetivo no lo vuelve a poner)
  // (14-12-2026) fuera de la lista segura (optiscaler.safe), solo si el usuario ha aceptado el aviso en este juego (osRisk)
  const osEl = !opt.noExternal && (optiscaler.safe(g) || !!s.osRisk) && optiscaler.ENABLED && c.os !== false && gs.os !== 'no' && !osBad && !(kn && kn.noOs) && !comp.v && !ac && !!osIn && !!gameDir(g) && !osFail && !/\\windowsapps\\/i.test(gameDir(g) + '\\');
  const fgOk = c.fg !== false && gs.fg !== 'no' && !comp.v && !ac && !opt.noFg;
  // (11-12-2026, el usuario: «para llegar a más de 60 fps usa siempre frame gen») por encima de 60 FPS, siempre generación de fotogramas
  const fgWant = fgOk && (T > 60 || (gs.fg === 'yes' && T >= 60));
  const hints = [], todo = [];
  // la generación (ver arriba del todo): la del juego que vale en esta gráfica, la del driver de NVIDIA o la de OptiScaler
  let fg = null, mult = 2, osNeed = false, fgDead = false;
  const gc = opt.noConfig || s.controls?.missing ? null : gcOf(g, s.exes || t.exes, s);
  if (gc?.up?.nvidia) t.dlss = true;
  if ((gc?.id === 'kcd2' || gc?.up?.family === 'fsr') && gc.up) t.fsr = true;
  if (gc?.up?.family === 'xess') t.xess = true;
  if (gc?.id === 'e33' && gc.up) t.xess = true;
  // Las claves descartadas para escritura siguen identificando la generación del juego.
  const detected = gc?.fgAuto;
  const hintsFg = cfgfind.fgHints(cfgAutoOf(s)?.keys || s.profileKeys);
  for (const name of hintsFg) if (name !== 'any') t[name] = true;
  const own = nativeGeneration(gpu,t,gc,s.upLearn?.fg)
    || (hintsFg.includes('any') ? 'nativefg' : null);
  // Una DLL indica compatibilidad, pero no garantiza que el juego la haya activado.
  const ownSet = own && !opt.noNativeFg && ((gc?.fg && s.controls?.fg !== false) || gc?.fgSelect?.choices[own] || detected?.[own] || (own === 'nativefg' && detected?.any && !gc?.fgSelect) ||
    (gc && s.upLearn?.fg?.on?.length && (!s.upLearn.fg.name || s.upLearn.fg.name === own)));
  let pendingFg = null;
  if (fgWant) {
    // (fgSlow: en una partida la generación del driver dejó al juego por debajo de su velocidad: liveCheck, learn)
    const slowD = !!(s.fgSlow && Date.now() - (s.fgSlow.at || 0) < 30 * 864e5);
    // (fgDead: en una partida el driver no la ha aplicado a este juego -el contador ve todos los fotogramas y ninguno es suyo-: learn)
    fgDead = !!(s.fgDead && Date.now() - (s.fgDead.at || 0) < 30 * 864e5);
    const smOk = !opt.noDriver && v === 'nvidia' && f.sm && !slowD && !fgDead && !(s.smOff && Date.now() - s.smOff < 7 * 864e5);   // (smOff: bloqueado en el perfil de este juego, beforeLaunchRun)
    // ADLX confirma la disponibilidad de AFMF antes de ofrecerla como alternativa.
    const afmfOk = !opt.noDriver && v === 'amd' && f.afmf && !slowD && !fgDead;
    // (sin saber si el juego es DirectX 12, con la generación del driver -Smooth Motion o AFMF, que van en todos-, esa; sin ella -RTX 30, una
    // Radeon sin AFMF-, OptiScaler igualmente)
    // (13-12-2026, el usuario: «en KCD2 al activar el HDR del juego se crashea»: su kcd.log, «D3D12 Device Removed» con la generación de
    // OptiScaler. Con el HDR del juego encendido -hdrGame-, sin OptiFG: la del driver o la del juego. Su escalado sí)
    const osCan = osEl && !noDx12 && !s.hdrGame && (dx12 || !(smOk || afmfOk)), osOk = osCan && (osInst || optiscaler.ready());
    if (!opt.noExternal && osUser && optiscaler.canFg(g.key)) fg = 'os';
    else if (ownSet) fg = own;
    else {
      // Una biblioteca sin interruptor no debe bloquear la vía del driver.
      // No superponer dos interpoladores si el perfil ya tiene uno activo.
      // Un selector ambiguo (p. ej. FrameGenerationMode=2) puede estar activo.
      // Si no podemos apagarlo, no sumar la generación del controlador.
      const noSwitch = !gc?.fg && !gc?.fgAuto && !gc?.fgSelect;
      const conflict = (noSwitch && hintsFg.length > 0) ||
        (s.controls?.fgActive && (opt.noConfig || opt.noNativeFg || noSwitch));
      if (!conflict && !opt.fgUnknown) fg = smOk ? 'sm' : afmfOk ? 'afmf' : !own && osOk ? 'os' : null;
      if (!fg && own) pendingFg = own;
      if (!fg && !own && osCan && !osOk) osNeed = true;
    }
    if (!opt.noDriver && !opt.noMfg && fg === 'dlssg' && f.dlssg && f.mfg) mult = Math.max(2, Math.min(4, Math.floor(T / 58)));
  }
  // el escalado: con OptiScaler en el juego, el suyo (lo fuerza él); si no, DLSS del driver (NVIDIA RTX, si el juego trae DLSS); si no, el
  // del juego, eligiéndolo en su menú (upName: cuál)
  // (OptiScaler también solo para el escalado, en cualquier API, cuando el del juego no es el que va con esta gráfica: en una RTX, DLSS en un
  // juego que solo trae FSR o XeSS; en AMD / Intel, FSR / XeSS en uno que solo trae DLSS)
  for (const kind of ['dlss','xess','fsr']) {
    if (gc?.up?.bools?.[kind] || gc?.upMode?.[kind] || gc?.up?.choices?.[kind] || s.controls?.tech === kind) t[kind] = true;
  }
  const rtx = v === 'nvidia' && /^rtx/.test(gpu.fam || '');
  const controllable = {};
  for (const kind of ['dlss','xess','fsr']) {
    controllable[kind] = !!(gc?.up?.bools?.[kind] || gc?.up?.choices?.[kind] ||
      (!gc?.up?.choices && gc?.upMode?.[kind]));
  }
  if (gc?.up?.nvidia) controllable.dlss = true;
  if ((gc?.id === 'kcd2' || gc?.up?.family === 'fsr') && gc.up) controllable.fsr = true;
  if (gc?.id === 'e33' && gc.up) controllable.xess = true;
  if (gc?.up?.family === 'xess') controllable.xess = true;
  let upName = upOf(gpu,controllable) || upOf(gpu,t);
  const osUpGain = (rtx && upName !== 'dlss' && !!(t.fsr || t.xess)) || (!upName && !!(t.dlss || t.sl || t.fsr || t.xess));
  const osUpOk = !own && osEl && osUpGain && (osInst || optiscaler.ready());
  if (!own && osEl && osUpGain && !osUpOk) osNeed = true;
  const osUse = !opt.noExternal && (osUser || fg === 'os' || osUpOk);
  if (osUse && (gc?.id === 'e33' || kn?.id === 'e33')) upName = 'dlss';
  // (12-12-2026, el usuario: «no activas por tu cuenta el reescalado») sin DLSS, FSR ni XeSS que valgan ni OptiScaler: en los juegos con escala
  // de resolución en sus ajustes (Unreal Engine: TSR en el 5), esa escala ('res': Playnido la baja él mismo, por pasos como los del escalado)
  // Si el juego solo expone una escala, usarla aunque incluya bibliotecas de reescalado.
  const resProfile = gc?.res ? gc : gc?.second;
  const scales = model.scaleChoices(resProfile);
  const hasScale = !!resProfile?.res && s.controls?.res !== false && (!scales || scales.some(n=>n < 100));
  const dynProfile = gc?.dynTarget ? gc : gc?.second;
  const dynValues = dynProfile?.options?.[dynProfile.dynTarget]?.map(Number).filter(n=>n>=20 && n<=500).sort((a,b)=>a-b);
  const dynamic = !!dynProfile?.dynTarget && !comp.v && !comp.ac && (!dynValues || dynValues.some(n=>n>=Math.round(T / (fg ? mult : 1))));
  const canChoose = !!(gc && upName && !opt.noUp && (
    (gc.up && s.controls?.up !== false && (!gc.up.choices || gc.up.choices[upName]) &&
      (!gc.up.auto || gc.up.text || gc.up.bools?.[upName])) ||
    gc.upMode?.[upName] || (s.upLearn?.up === upName && s.upLearn.tech?.length)
  ));
  const scale = dynamic && (requestedH === scr.h || !hasScale) ? 'dyn' : hasScale ? 'res' : null;
  const up = osUse ? 'os' : !canChoose && scale ? scale : !opt.noDriver && !opt.noDriverScale && f.dlss && upName === 'dlss' ? 'dlss' : upName ? 'game' : scale;
  const localScale = up === 'res' || up === 'dyn';
  const gcUp = !!(up && !localScale && canChoose);
  const pendingUp = !!(up && !localScale && (!gcUp || (gc?.up?.check && s.controls && s.controls.tech !== upName)));
  if (up === 'dlss' && pendingUp) todo.push({ k: 'up', name: 'dlss' });
  else if (up === 'os' && pendingUp) todo.push({ k: 'up', name: null });
  else if (up === 'game' && pendingUp) todo.push({ k:'up', name:upName, mode:'p' });
  else if (!up) hints.push('noUp');
  if (pendingFg || nativeFg(fg)) todo.push({ k: 'fg', name: pendingFg || fg });
  // (la generación la pone Playnido -OptiScaler, Smooth Motion o AFMF- y el juego trae la suya: encendidas las dos, chocan)
  else if ((fg === 'os' || fg === 'sm' || fg === 'afmf') && (t.dlssg || t.fsrfg || t.xefg)) todo.push({ k: 'fgOff' });
  if (fgWant && !fg && !pendingFg) {
    if (osNeed) todo.push({ k: 'osPrep' });
    else todo.push({ k: 'noFg', why: fgDead ? 'dead' : ac ? 'ac' : c.os === false ? 'osOff' : !osIn ? 'noUp' : osBad ? 'osBad' : osFail ? 'osFail' : !optiscaler.ENABLED ? 'gpu' : noDx12 ? 'api' : gameDir(g) && /\\windowsapps\\/i.test(gameDir(g) + '\\') ? 'store' : 'dir' });
    // (el aviso de que AFMF se enciende a mano en AMD Software: solo si Playnido no puede -driver sin ADLX-; con ADLX y sin AFMF, la gráfica
    // no la tiene)
    if (v === 'amd' && !osNeed && !(cp.amd && cp.amd.ok)) hints.push('afmf');
  } else if (fg === 'os' && !osInst) todo.push({ k: 'osAdd' });
  if (osUse && fg !== 'os' && !osInst) todo.push({ k: 'osAdd', up: true });
  if (comp.v && v === 'nvidia') hints.push('compLatency');
  // (11-12-2026, el usuario: «OptiScaler para hacer FG en juegos a 60 bloqueados, ¿por qué no lo has hecho?») por qué la generación la pone
  // Smooth Motion y no OptiScaler: su generación sale del escalado del juego (sin escalado -Dark Souls III-, no puede: lo dice noUp en la
  // ficha) y solo en DirectX 12; con antitrampas no se pone
  if (fg === 'sm' && osIn) { if (ac) hints.push('smAc'); else if (noDx12) hints.push('smApi'); }
  else if (fg === 'afmf' && osIn) { if (ac) hints.push('afmfAc'); else if (noDx12) hints.push('afmfApi'); }
  // los pasos, de más calidad a más rendimiento (el usuario: DLSS 4 en Rendimiento a 4K está muy bien). Con el escalado del juego, el modo
  // lo elige el usuario en su menú (Playnido le dice cuál)
  const canSize = !!(gc?.size || gc?.second?.size) && (!s.controls || !!s.controls.size) && !comp.v && !comp.ac;
  const modesOnScreen = dispC?.length ? pickDisplay(dispC)?.modes : null;
  const fixedRes = resSetting(c,scr,gs);
  const outputSize = canSize && (fixedRes || opt.height)
    ? model.supportedSize(gc.size ? gc : gc.second,model.dimensions(scr,opt.height || requestedH,modesOnScreen)) : null;
  // La ventana del juego puede estar a 1080p en un escritorio 4K. No usar 4K
  // como coste de partida, ni subir su resolución para acelerar el juego.
  const stored = s.controls?.size;
  const render = outputSize ? {w:outputSize[0],h:outputSize[1]}
    : stored?.h && stored.w ? stored : scr;
  const scaleTarget = !scales && !outputSize && !!fixedRes && up === 'res' && requestedH < render.h
    ? Math.round(100*requestedH/render.h) : 0;
  const H = scaleTarget ? requestedH : render.h;
  // (18-12-2026, revisando Baldur's Gate 3: con OptiScaler y el escalado del juego sin poder confirmarlo -pendingUp: se le pide al usuario
  // una vez que lo encienda en su menú-, el plan se quedaba en un solo paso, «native», y OptiScaler sin proporción forzada: iba con el modo
  // que tuviera el juego. OptiScaler fuerza la proporción él mismo -UpscaleRatio, sea cual sea el modo del menú-: con él, los pasos de siempre)
  const ctl = !!up && (!pendingUp || up === 'os'), noAA = up === 'game' || !!gc?.mode;
  // (la escala de resolución: primero al 100 %, sin suavizado aparte -DLAA-)
  const localModes = () => {
    if (up === 'dyn') return scaleModes(H).filter(m => RATIO[m] >= 2/3);
    if (!scales) return continuousModes(H);
    const target = !outputSize && fixedRes ? requestedH : H;
    const valid = scales.filter(n=>H*n/100 >= Math.min(540,H) && H*n/100 <= target+8);
    return valid.length ? valid.map(n=>n===100 ? 'native' : 'r'+n) : ['native'];
  };
  const modes = localScale ? localModes() : !ctl ? ['native'] : H >= 1080 ? ['dlaa', 'q', 'b', 'p'] : ['dlaa', 'q', 'b'];
  if (ctl && !localScale && comp.v && !modes.includes('p')) modes.push('p');
  if (ctl && !localScale && (noAA || ((gpu.vram || 0) > 0 && gpu.vram <= 8300 && H >= 1800))) modes.splice(modes.indexOf('dlaa'), 1);   // (8 GB a 4K: sin DLAA)
  // (con generación: a 4K desde Equilibrado -el usuario: «en 4k usar dlss 4 / fsr 4 en rendimiento»-)
  // (12-12-2026, el usuario: «prioriza no bajar de DLSS, FSR y XeSS en modo rendimiento; si no dan los fps con modo rendimiento, pues baja
  // algún setting») nunca Ultra rendimiento ('up'): el último paso es Rendimiento y, si con él no llega, baja la calidad del juego (qDrop)
  // (12-12-2026: con la escala de resolución, también el 67 %: del 100 al 58 % había un salto y muchos se quedaban abajo sobrando gráfica)
  const fgModes = localScale ? localModes() : !ctl ? ['native'] : ['q', 'b', 'p'];
  // la calidad gráfica del juego (lib/gamecfg.js, q): niveles por debajo de la del usuario. La aprendida (learn) o, sin medir, uno si el
  // cálculo dice que no llega ni con el paso más rápido. Cada nivel, ~Q_GAIN más FPS (lo medido lo corrige)
  // (gcQ: con calidad que bajar o trazado de rayos que apagar -lib/gamecfg.js q / rt-)
  // (13-12-2026, portátiles: con la batería, la gráfica rinde menos -Windows y el fabricante la frenan-: lo calculado, un 25 % menos, y lo aprendido de
  // la calidad, aparte -qSig con «bat»-; enchufado, como siempre)
  // En RDNA 4, Rendimiento es el mínimo incluso a 4K y con generación.
  const keyMode = gc?.upMode?.[upName] || gc?.upMode?.any;
  const allowed = keyMode && gc.modeOptions?.[keyMode]?.map(gamecfg.auto.modeFam);
  const learnedModes = s.upLearn?.up === upName ? Object.keys(s.upLearn?.modes || {}) : [];
  const writesMode = !!(gc?.mode && s.controls?.mode !== false) || !!keyMode || learnedModes.length > 0;
  // Algunos juegos separan el selector de la escala interna y no tienen
  // un preajuste de calidad propio. En ese caso escribir ambos controles.
  const scaleWithUp = up === 'game' && ctl && !writesMode && hasScale && !scales && !!gc?.res && !gc.res.cv;
  const modeAuto = up === 'game' && ctl && !writesMode && !scaleWithUp;
  for (const list of [modes,fgModes]) {
    if (gs.fg === 'yes' && fgWant && list.length > 1 && ['native','dlaa'].includes(list[0])) list.shift();
    if (modeAuto) { list.splice(0,list.length,'auto'); continue; }
    if (gpu.fam !== 'rdna4' && ctl && H >= 2100 && (gc?.mode?.vals?.up || allowed?.includes('up'))) list.push('up');
    if (ctl && !localScale) {
      const safe = list.filter(k => H * (RATIO[k] || 1) >= 540);
      if (safe.length) list.splice(0,list.length,...safe);
    }
    const choices = allowed || (up === 'game' && !gc?.mode && !keyMode && learnedModes.length ? learnedModes : null);
    if (ctl && !localScale && choices?.length) {
      const valid = list.filter(k => choices.includes(k));
      if (valid.length) list.splice(0,list.length,...valid);
      else {
        const first = ['q','b','p','dlaa'].find(k => choices.includes(k));
        list.splice(0,list.length,first || 'auto');
      }
    }
  }
  const bat = onBattery(), aspect = pixelFactor(render);
  const context = (bat ? '|bat' : '') + (aspect === 1 ? '' : '|ar' + aspect.toFixed(3));
  const qSig = [T, H, gpu.name].join('|') + context, qNo = !!(gc && gc.q && gc.q.gen && s.qBad && Date.now() - (s.qBad.at || 0) < DEAD_DAYS * 864e5),
    gcQ = !!(gc && ((gc.q && !qNo) || gc.q2 || gc.rt || gc.effects || gc.second?.q || gc.second?.effects || gc.second?.rt));
  // (qNo: la calidad encontrada sin conocer el juego, que bajada no daba más FPS -learn, qBad-: como la tenga el usuario)
  const qualityRoom = gcQ && Number.isFinite(s.qRoom) ? Math.min(Q_MAX,Math.max(0,s.qRoom)) : Q_MAX;
  let qDrop = gcQ && s.q && s.q.sig === qSig ? Math.min(qualityRoom,Math.max(0,s.q.drop || 0)) : 0;
  const cands = fg ? fgModes.map(m => ({ mode: m, fg, mult: fg === 'dlssg' ? mult : 2 })) : modes.map(m => ({ mode: m, fg: null, mult: 1 }));
  // lo que da cada paso: lo medido en este juego si lo hay (corrige la estimación), si no la estimación
  // (est0: sin requisitos que leer -no es de Steam, o pide una gráfica que no está en la tabla-: la estimación va a ojo hasta medirlo)
  const req = requirements(g);
  let native = nativeEst(g, gpu, H, gc), src = req ? 'est' : 'est0';
  // (12-12-2026: con los requisitos de Steam, corregido con lo medido en tus otros juegos -calibOf-)
  const cb = src === 'est' ? calibOf(g.key, gpu.name) : null;
  if (cb) { native *= cb.k; src = 'calib'; }
  native *= (bat ? 0.75 : 1) / Math.pow(aspect, K);
  const meas = measurements(s,bat);
  const sig = [T, H, gpu.name, up, fg].join('|') + context;
  // (lo medido -measNative-: lo del mismo plan si lo hay; si no, lo medido con otro objetivo, generación o escalado. Con la GPU al máximo, lo
  // que da de verdad -lo más reciente-; si no llegaba al máximo, como poco eso, y si estaba en un tope, lo que sobraba de GPU: headUsed)
  const mv = Object.keys(meas).map(k => {
    const m = meas[k];
    if (!m || (m.at && Date.now() - m.at > 60 * 864e5) || String(m.sig || '').split('|').slice(5).join('|') !== context.slice(1)) return null;
    const v = measNative(k, m, H, gpu.name, qualityRoom);
    return v && Object.assign(v, { same: m.sig === sig });
  }).filter(Boolean);
  const mUse = mv.some(v => v.same) ? mv.filter(v => v.same) : mv;
  let headUsed = false;
  const mFull = mUse.filter(v => v.full).sort((a, b) => b.at - a.at);
  if (mFull.length) { native = mFull[0].n; src = 'meas'; }
  else {
    const lo = Math.max(0, ...mUse.map(v => v.n)), hi = Math.max(0, ...mUse.filter(v => v.head).map(v => v.nh));
    if (lo > native) { native = lo; src = 'meas'; }
    if (hi > native) { native = hi; src = 'meas'; headUsed = true; }
    // (12-12-2026: y lo medido con este mismo plan también pone techo a lo calculado: con la GPU al 82 %, como mucho lo que daría al 100 %. Sparking! ZERO:
    // «120 FPS calculados» partida tras partida, con 92 medidos)
    const top = Math.max(0, ...mUse.filter(v => v.same && v.gpu >= 30).map(v => v.n * 100 / v.gpu));
    if (top > 0 && native > top) { native = top; src = 'meas'; }
  }
  // (raw: lo que daría la gráfica; base: lo que da el juego, que con tope del motor -L- no pasa de él)
  const lk = lockOf(g, s), L = lk ? lk.fps : 0, fl = floorOf(g, s);
  const okF = fl.fps > 0 && fl.slow ? OK_FLOOR : OK_FRAC;
  // (C: lo que da el procesador en este juego, si se ha medido -learn, cpuLim: la GPU lejos del máximo y sin llegar al objetivo- con este
  // procesador. El juego no pasa de ahí se baje lo que se baje: el plan no lo espera -más escalado o menos calidad no ayudan; la generación sí-)
  const cpuN = ((cp.cpu || {}).name) || '', C = s.cpuLim && s.cpuLim.fps > 0 && s.cpuLim.cpu === cpuN && !!s.cpuLim.battery === bat && Date.now() - (s.cpuLim.at || 0) < 60 * 864e5 ? s.cpuLim.fps : 0;
  const cpuEstimate = !C && !mUse.length ? model.cpuBudget(cp.cpu,req,bat) : null;
  // Un menú cerrado puede impedir superar el último valor de la lista.
  // Evitar sacrificar calidad para perseguir una cadencia imposible.
  const limProfile = gc?.lim ? gc : gc?.second;
  const limChoices = limProfile?.options?.[limProfile.lim?.key]?.map(Number);
  const maxChoice = limChoices && Math.max(0,...limChoices.filter(n=>n>=20 && n<=1000));
  const hardLimit = maxChoice && s.controls?.lim !== false && !limProfile.lim.on &&
    !(limProfile.lim.zero && limChoices.includes(0));
  const limitForMode = x => hardLimit ? maxChoice * (countsOutput(s,T,x.fg,x.mult,gc?.id) ? 1 : x.mult) : Infinity;
  const cpuRisk = !!cpuEstimate && cpuEstimate < Math.min(T,limitForMode(cands[0])) / (fg ? mult : 1);
  const gcPlus = qPlusOk(gc) && !qNo && (!s.controls?.details || s.controls.details.some(n=>n>0));
  const extraQuality = gcPlus && s.qUp && s.qUp.sig === qSig ? Math.max(0, Math.min(2,s.qUp.n || 0)) : 0;
  const outOf = x => { const raw = modeBase(native * Math.pow(Q_GAIN, qDrop || -extraQuality), H, x.mode, up) * (x.fg ? FG_COST[x.fg] || 0.9 : 1), b = Math.min(raw, L || Infinity, C || cpuEstimate || Infinity); return { raw, base: b, out: x.fg ? b * x.mult : b }; };
  for (const x of cands) Object.assign(x, outOf(x), { key: cKey(x) });
  // (lo más que puede dar cada paso: el objetivo o, con tope del motor, el tope por lo que multiplique la generación)
  const topOf = x => L ? Math.min(T, L * x.mult) : T;
  const goalOf = x => Math.min(topOf(x), limitForMode(x));
  const okOf = x => goalOf(x) * okF;
  const minBase = x => !x.fg || x.base >= Math.min(L || Infinity, Math.max(50, goalOf(x) / x.mult * okF, fl.slow ? fl.fps : 0));
  // (calculado sin medir: con margen -el 11-12-2026 en otro PC se quedaba muy por debajo del objetivo-; lo medido luego lo afina)
  // (con lo que sobraba de GPU -headUsed-, que es una cuenta y no una medida: algo más de margen)
  // (12-12-2026: los márgenes van sobre lo que basta -okOf- y lo medido es una mediana: un poco más que antes para que el 75 % del
  // tiempo quede por encima. Con objetivo 120: 108 medidos, 112 con lo que sobraba de GPU, 115 calculados)
  const marg = (src === 'meas' ? (headUsed ? 1.12 : 1.08) : 1.15);
  const rawC = x => C ? Math.min(x.raw, C) : x.raw;
  // (sin nada aprendido: si ni el paso más rápido -Rendimiento- llega, calidad del juego por debajo desde ya; si lo que frena es el procesador, no)
  // (12-12-2026, el usuario: «si no dan los fps con modo rendimiento, pues baja algún setting») antes, un nivel como mucho: ahora los que hagan
  // falta según el cálculo (cada uno, ~Q_GAIN más FPS), hasta Q_MAX y lo que tenga el juego para bajar (qRoom)
  // (12-12-2026, el usuario: «en el otro PC siguen sin cambiarse los ajustes») dos cosas lo dejaban sin hacer nada en la primera vez: con AMD se
  // contaba AFMF como el doble justo -sin haberla visto generar- y casi siempre «ya llegaba»; y con algo medido, aunque no llegara, no se calculaba.
  // Sin medir, la generación del driver y la de OptiScaler cuentan FGQ; y si ya se ha jugado sin poder medir (noMeas: Windows no deja contar los FPS),
  // nada: la calidad baja hasta que llegue sin ella
  let calc = false;   // (calidad bajada por el cálculo: es porque ni el último paso llega, así que va con él)
  if (gcQ && !(s.q && s.q.sig === qSig)) {
    const last = cands[cands.length - 1], okL = okOf(last), unseen = !!last.fg && !fgSeen(last.fg) && !mUse.some(v => v.lim), sure = (src === 'meas' && !unseen) || !last.fg || !(DRV_FG[last.fg] || last.fg === 'os');
    // (unseen: con algo medido y sin haber visto generar a AFMF, lo medido sin doblar)
    const have = last.fg ? rawC(last) * (sure ? last.mult : s.noMeas || (src === 'meas' && unseen) ? 1 : Math.min(FGQ, last.mult)) : rawC(last);
    const ceiling = Math.min(L || Infinity, C || cpuEstimate || Infinity);
    const useful = Math.min(okL * marg, ceiling * (last.fg ? last.mult : 1));
    if (s.qRoom !== 0 && have < useful && last.raw < ceiling) {
      // (los niveles, con poco margen -1,08 sobre lo que basta-: el cálculo sin medir es aproximado y lo medido luego devuelve lo que sobre, qUp)
      const need = Math.ceil(Math.log(Math.min(okL * 1.08, useful) / Math.max(1, have)) / Math.log(Q_GAIN) - 1e-9);
      const room = qualityRoom;
      // Aprovechar el margen que realmente queda en los valores leídos.
      qDrop = Math.min(room,Q_MAX,Math.max(1,need));
      for (const x of cands) Object.assign(x, outOf(x));
      calc = true;
    }
  }
  let pick = (calc && minBase(cands[cands.length - 1]) && cands[cands.length - 1]) || cands.find(x => (x.fg ? rawC(x) * x.mult : rawC(x)) >= okOf(x) * marg && minBase(x)) || cands.filter(minBase).sort((a, b) => b.out - a.out)[0] || cands[cands.length - 1];
  // Partir de la escala del jugador. Superarla solo después de comprobar el
  // margen de GPU, sin rebasar la resolución elegida en FPS objetivo.
  const initialScale = s.controls?.scale;
  if (up==='res' && initialScale) {
    const max = initialScale / (scaleTarget || 100);
    if (ratioOf(pick.mode)>max) pick = cands.find(z=>ratioOf(z.mode)<=max) || cands.at(-1);
  }
  // lo aprendido en este juego (si nada ha cambiado desde entonces) manda sobre la estimación
  if (s.step && s.stepSig === sig) {
    const learned = cands.find(x => x.key === s.step);
    const m = meas[s.step];
    const trying = s.gpuTrial?.sig===sig && s.gpuTrial.key===s.step && Date.now()-s.gpuTrial.at<14*864e5;
    const backoff = s.gpuBackoff?.sig===sig && Date.now()-s.gpuBackoff.at<7*864e5;
    const missed = m?.sig === sig && m.out > 0 && ((m.out < goalOf(learned || pick) * OK_FRAC && m.reached < OK_MOST && m.gpu >= GPU_GOAL.min) || (m.rough && m.gpuLow >= 88)) && !m.most && !C && !trying && !backoff;
    // Un perfil aprendido antes de descubrir otro modo no debe impedir probarlo.
    if (learned && !(missed && pick.out > learned.out * 1.05 && !s.probe?.try)) {
      pick = learned;
      src = 'learn';
    }
  }
  // el límite: en el objetivo. Con la generación del driver, en lo que sale por pantalla si el límite cuenta los generados (Smooth Motion,
  // medido: DRV_FG) o en la mitad si va a los del juego (AFMF, según AMD; si lo medido dice otra cosa, se aprende)
  // (el límite va al perfil del juego en NVIDIA, antes de abrirlo: el driver solo lo lee al arrancar el juego -medido el 10-12-2026:
  // cambiado con el juego abierto no hace nada-. En AMD / Intel lo pone lib/perf.js mientras se juega)
  // (10-12-2026: con FPS objetivo en este juego, su objetivo -elegido en su ficha o en el menú rápido- es el límite y el puesto a mano en
  // el menú rápido no cuenta (allí se bloquea, lib/perf.js con isActive). Sin FPS objetivo en el juego -plan sin escalado, barePlan-, sí)
  const manual = foWants(g, c) ? 0 : manualOf(g.key);
  // (con tope del motor, el límite no pasa de lo que puede dar: sin generación, el tope; con Smooth Motion, el tope antes de doblarlo)
  const top = topOf(pick);
  // (12-12-2026, el usuario: «si ponemos de FPS objetivo un número, no dejes que el juego pase de ese número») capK: si en una partida el juego
  // pasó del objetivo con el límite puesto (el límite no contaba los fotogramas generados), el límite se corrige con lo medido (learn)
  const ck = !manual && s.capK && s.capK.T === T && s.capK.fg === (pick.fg || null) ? s.capK.k : 1;
  // (12-12-2026: con AFMF, igual que con Smooth Motion: el límite del driver de AMD -Radeon Chill- va a los FPS del juego y AFMF los dobla;
  // AMD: «AFMF 2 now supports Radeon Chill, providing a low latency FPS capping option». Si lo medido dice otra cosa, afmfFrlOut, en learn)
  // (12-12-2026) con tope del motor (L), el juego no pasa de él solo: con la generación del driver el límite va siempre a lo que sale -si el
  // driver contara otra cosa, la mitad lo dejaría a media velocidad-. Y nunca por debajo del mínimo del juego (floorOf): un objetivo de 30 o
  // 40 en uno que va a 60 fijos sería cámara lenta
  const half = drvHalf(pick.fg) && !L, capLo = fl.slow ? (DRV_FG[pick.fg] && !half ? fl.fps * 2 : fl.fps) : 20;
  const capFps = manual ? (f.frl ? manual : 0) : Math.max(capLo, Math.round((half ? top / 2 : top) * ck));
  // (12-12-2026, el usuario: «siguen sin caparse los FPS a los puestos como objetivo, al menos en mi otro PC» -con AMD-) gLim: el límite del
  // propio juego, en sus ajustes, si se sabe dónde (lib/gamecfg.js lim: la tabla, Unreal Engine o lo encontrado por lib/cfgfind.js). Va
  // además del del driver y es el plan B cuando ese no llega: AMD / Intel sin limitador o con el global puesto con el juego ya abierto, NVIDIA
  // sin el .exe del juego o sin NVAPI. Sin generación, el objetivo; con ella, la base (lo que dobla la generación). capK no cuenta: el límite
  // del juego no se salta los fotogramas generados. gLimFull: se ha visto que con la base la generación no doblaba (learn): el objetivo
  const gFull = countsOutput(s,T,pick.fg,pick.mult,gc?.id);
  const fLim = Math.max(fl.slow ? fl.fps : 20, Math.floor(pick.fg && !gFull ? top / pick.mult : top));
  const gLim = gc && s.controls?.lim !== false && (gc.lim || gc.second?.lim || (gc.cv && gc.cv.lim)) && !manual ? fLim : 0;
  const gameMax = gLim && hardLimit && maxChoice < gLim ? maxChoice * (gFull ? 1 : pick.mult) : 0;
  // (el usuario: «en el PC con AMD no se limitan los FPS») osLim: con OptiScaler en el juego, también su limitador ([Framerate]
  // FramerateLimit, con Reflex; en AMD e Intel, con fakenvapi: lib/optiscaler.js), el mismo número que el del juego. Donde el driver no lleva
  // el límite en el perfil del juego (AMD, Intel, NVIDIA sin NVAPI): uno más, dentro del propio juego
  // (12-12-2026, el usuario: «la primera vez que abro los juegos va a 60 fps con el FG, es decir, 30x2») con su generación (OptiFG, que sale
  // como FSR FG) OptiScaler ya parte su límite entre dos él solo (v0.9.5, hooks/Reflex_Hooks.cpp: «if (optiFg_FgState && activeFgOutput ==
  // FSRFG) currentFps /= 2»): puesto en la base (60) quedaba en 30 ×2 = 60. Con su generación va el objetivo entero (él lo parte); con XeFG
  // -Intel- no lo parte: la base. osLimB: lo que deja al juego (la base), para lo medido (learn)
  const osHalf = pick.fg === 'os' && v !== 'intel';
  const osLim = osUse && !manual && !f.frl ? (osHalf ? Math.max(20, Math.round(top)) : fLim) : 0;
  const osLimB = osLim > 0 ? (osHalf ? Math.round(osLim / 2) : osLim) : 0;
  // (lib/gamecfg.js) rtOff: el trazado de rayos del juego fuera desde el primer nivel de calidad bajado («apagar ray tracing si no llega el
  // presupuesto»). texLow: las texturas en Alto si las de más calidad no caben en la VRAM a esta resolución (8 GB a 4K, 6 GB a 1440p, 4 GB)
  // o el PC tiene 8 GB de RAM o menos; si caben, las del usuario
  const vr = gpu.vram || 0, ram = ((cp.cpu || {}).ramMB) || 0;
  const rtOff = !!(gc?.rt || gc?.second?.rt) && qDrop > 0;
  const texLow = !!(gc?.tex || gc?.second?.tex) && ((vr > 0 && ((vr <= 8300 && H >= 1800) || (vr <= 6300 && H >= 1300) || vr <= 4300)) || (ram > 0 && ram <= 8400) || (qDrop > 1 && vr > 0 && vr <= 8300));
  if (L && T > L) hints.push('lock');
  if (fl.slow && T < fl.fps) hints.push('slowMin'); else if (opt.noFg) hints.push('fgSlow');
  // (el modo que hay que elegir en el menú del juego, con su escalado: el del paso elegido)
  for (const x of todo) if (x.k === 'up' && x.mode) x.mode = ['native','auto'].includes(pick.mode) ? 'q' : pick.mode;
  // (12-12-2026: lo que Playnido ya sabe poner en sus ajustes, fuera; lo demás, una vez -todoLearn-)
  { const kept = todoLearn(s, todo, { upW: upWantOf({ up, upName }, t), gcUp:gcUp && !pendingUp, gc }); todo.length = 0; todo.push(...kept); }
  // Mismo plan en la ficha, al preparar y al lanzar. El ensayo solo se guarda tras verificarlo.
  const cpuTrial = C > 0 && C * (pick.mult || 1) < T * 0.9 && Date.now() - s.cpuLim.at < 30 * 864e5 &&
    !(s.cpuQBad && s.cpuQBad.sig === qSig && Date.now() - s.cpuQBad.at < 14 * 864e5);
  const cpuDrop = gcQ && !comp.v && !comp.ac && gamecfg.qCpuKeys(gc).length
    ? (s.cpuQ && s.cpuQ.sig === qSig ? Math.max(0, Math.min(2, s.cpuQ.n || 0)) : cpuTrial || cpuRisk ? 1 : 0) : 0;
  const qUp = qDrop ? 0 : extraQuality;
  const observed = meas[pick.key];
  const sameMeasurement = !!(observed?.sig === sig && (observed.q || 0) === qDrop &&
    (observed.plus || 0) === qUp && (observed.cpu || 0) === cpuDrop &&
    (observed.upName || null) === (upName || null) && (observed.mult || 1) === pick.mult &&
    !observed.dsr && Date.now() - observed.at < 30 * 864e5);
  return { T, H, gpu: { name: gpu.name, vendor: gpu.vendor, fam: gpu.fam, vram: gpu.vram, idx: gpu.idx }, up, fg, comp, cands: cands.map(x => ({ key: x.key, mode: x.mode, fg: x.fg, mult: x.mult, base: Math.round(x.base), out: Math.round(x.out) })),
    pick: { key: pick.key, mode: pick.mode, fg: pick.fg, mult: pick.mult, base: Math.round(pick.base), out: Math.round(Math.min(pick.out, T)) }, cap: capFps, capBy: !capFps ? (manual ? 'manual' : null) : f.frl && !opt.noDriver ? 'nv' : 'perf',
    sameMeasurement, observed:sameMeasurement ? observed : null,
    src, sig, hints, todo, ull: comp.v && f.ull, osInst, manual, lock: L || null, lockSrc: lk ? lk.src : null, floor: fl.fps || 0, slow: fl.slow,
    // (upName: el escalado del juego para esta gráfica; osAdd / osDel: OptiScaler de FPS objetivo, a poner o a quitar antes de abrirlo; osNeed:
    // haría falta y aún no está descargado; osOut: la generación que saca -FSR FG, o XeFG en Intel-; gc: el juego está en lib/gamecfg.js)
    dynamicTarget:up === 'dyn' ? (dynValues?.find(n=>n>=Math.round(top / pick.mult)) || Math.max(20,Math.round(top / pick.mult))) : 0,
    pendingUp, cpuEstimate, disableFg:!pendingFg && (!fgWant || !!fg || !!gc?.fgAuto || !!gc?.fgSelect),
    size: outputSize, requestedH, sizePending:!!fixedRes && requestedH !== render.h && !outputSize && !scaleTarget,
    upName, osAdd: osUse && !osInst, osDel: !opt.noExternal && (osAuto || (osInst && osBad)) && !osUse, osNeed, pendingFg, own, osOut: v === 'intel' ? 'xefg' : 'fsrfg', gc: gc ? gc.id : null, gcUp, fgWant,
    // (qDrop / qSig / gcQ: la calidad del juego; vsOff: el VSync del juego fuera y el del driver puesto -NVIDIA, juegos en lib/gamecfg.js con vs-)
    // (12-12-2026: y en AMD con AFMF, que solo genera con el VSync del juego apagado -AMD: «requires … exclusive or borderless fullscreen
    // mode with V-SYNC disabled»-; el driver de AMD no lo pone: FreeSync, si la pantalla lo tiene)
    // (qUp: la calidad por encima de la del usuario -la GPU iba sobrada: learn-; solo en los de la tabla con q)
    gcPlus, qUp,
    // (cpuDrop: lo que carga al procesador, bajado porque lo que frena es él -learn, cpuQ; lib/gamecfg.js qCpuKeys-)
    cpuDrop,
    qDrop, qSig, gcQ, vsOff: !!(gc?.vs || gc?.cv?.vs || gc?.second?.vs) && (v === 'nvidia' || !!pick.fg || T < scr.hz),
    // (resPct: la escala de resolución que va en los ajustes del juego con up 'res'; capK: la corrección del límite)
    resPct: up === 'res' || scaleWithUp ? scales ? +(100*ratioOf(pick.mode)).toFixed(3) :
      Math.max(Math.ceil(100*Math.min(render.h,540)/render.h), Math.round(scalePercent(pick.mode) * (scaleTarget || 100) / 100)) : 0, capK: ck, gLim,
    // (osLim: el límite de OptiScaler; rtOff / texLow: el trazado de rayos y las texturas del juego; cpuLim: lo medido del procesador)
    osLim, osLimB, rtOff, texLow, gameMax, cpuLim: C || 0,
    // (calib: con cuántos de tus otros juegos medidos se ha corregido el cálculo -src 'calib'-; head: con lo que sobraba de GPU)
    calib: cb ? cb.n : 0, calibK: cb ? Math.round(cb.k * 100) / 100 : 0, head: headUsed, native: Math.round(native * 10) / 10 };
}
// (la escala de resolución de cada paso: lo mismo que DLSS / FSR en ese modo)
const RES_PCT = { r85: 85, r75: 75, native: 100, q: 67, b: 58, p: 50, up: 34 };
// Lo que va al perfil del driver (NVIDIA)
function drsSet(p) {
  const set = [];
  const add = (id, v, ex) => set.push({ id: id >>> 0, v: v >>> 0, ex: !!ex });
  if (p.up === 'dlss' && p.pick.mode !== 'native') {
    add(ID.SR_ON, 1); add(ID.SR_PRESET, 0x00FFFFFF);
    // (RTX 20/30: el modelo más nuevo cuesta bastante más -sin FP8-; aun así es el que mejor se ve en Rendimiento)
    add(ID.SR_MODE, SR_MODE_V[p.pick.mode] != null ? SR_MODE_V[p.pick.mode] : 3);
  }
  if (p.pick.fg === 'dlssg' && feats(st.caps).dlssg) {
    add(ID.FG_ON, 1);
    // (RTX 50: x3 o x4 si hace falta para el objetivo; la generación tiene que estar activada en el juego)
    if (p.gpu.fam === 'rtx50' && feats(st.caps).mfg && p.pick.mult > 2) add(ID.MFG, p.pick.mult - 1);
  }
  if (p.pick.fg === 'sm') add(ID.SM, 1, true);
  // (el VSync del juego se apaga -lib/gamecfg.js, vs-: lo pone el driver, como recomienda NVIDIA con la generación de fotogramas)
  if (p.vsOff) add(ID.VSYNC, VSYNC_ON);
  if (p.capBy === 'nv' && p.cap > 0) add(ID.FRL, p.cap);
  if (p.ull) { add(ID.ULL_CPL, 1, true); add(ID.ULL_ON, 1, true); }
  if (p.hdr) {
    add(HDR_ID.ON, 1, true); add(HDR_ID.PEAK, p.hdr.peak, true); add(HDR_ID.GRAY, p.hdr.gray, true);
    add(HDR_ID.CONTRAST, HDR_LOOK.contrast, true); add(HDR_ID.SAT, HDR_LOOK.sat, true); add(HDR_ID.FILTERS, 1, true);
  }
  return set;
}

// ---------- antes de abrir el juego ----------
async function exesFor(g, t) {
  const s = gst(g.key), folder = gameDir(g), dir = folder ? folder.toLowerCase() + path.sep : '';
  const l = [];
  for (const p of [...(s.exes || []), ...((t && t.exes) || [])]) if (p && /\.exe$/i.test(p) && (!dir || p.toLowerCase().startsWith(dir)) && !l.some(x => x.toLowerCase() === p.toLowerCase())) l.push(p);
  if (g.launch && g.launch.exe && /\.exe$/i.test(g.launch.exe) && !l.some(x => x.toLowerCase() === g.launch.exe.toLowerCase()) && (!dir || g.launch.exe.toLowerCase().startsWith(dir))) l.unshift(g.launch.exe);
  return l.slice(0, 8);
}
let busy = Promise.resolve();
const one = fn => { const p = busy.then(fn, fn); busy = p.catch(() => {}); return p; };
// main.js la llama al darle a Jugar (con un tope de tiempo: el juego se abre igual)
// Cancelar entre operaciones. Una escritura que ya empezó acaba antes
// de arrancar el .exe, incluso si se agotó el tiempo de preparación.
const preparing = new Map();
async function clearLaunch(key,why,j) {
  if (!key || deps.running().includes(key) || (j && st.journal[key] !== j)) return;
  lastLaunch.delete(key);
  guards.delete(key);
  pendDiag.delete(key);
  upSnap.delete(key);
  if (st.journal[key]) await restore(key,why);
}
function cancelLaunch(key, why = 'cancel') {
  const job = preparing.get(key);
  if (job) { job.abort(why); return job.done; }
  const launched = st?.journal?.[key];
  if (!launched) return Promise.resolve();
  return one(() => clearLaunch(key,why,launched)).catch(e=>deps.log(e));
}
function beforeLaunch(g, timeout) {
  if (!g?.key) return Promise.resolve(null);
  const key = g.key;
  cancelTarget(key);
  const previous = preparing.get(key);
  if (previous && !previous.signal.aborted) return previous.done;
  const job = new AbortController();
  preparing.set(key,job);
  const timer = timeout > 0 ? setTimeout(()=>job.abort('timeout'),timeout) : null;
  job.done = one(async()=>{
    if (job.signal.aborted || deps.running().includes(key)) return null;
    let j;
    try { j = await beforeLaunchRun(g,job.signal); }
    catch (e) { deps.log(e); job.abort('error'); }
    if (job.signal.aborted) {
      await clearLaunch(key,job.signal.reason);
      if (['timeout','error'].includes(job.signal.reason)) {
        log(g.title + ': preparación interrumpida (' + job.signal.reason + ')');
        deps.send?.('launchNote',{key,note:'foSkipped'});
      }
      return null;
    }
    if (j) {
      lastLaunch.set(key,Date.now());
      const unseen = () => {
        if (st.journal[key] !== j || deps.running().includes(key)) return;
        if (deps.launching?.(key)) { setTimeout(unseen,30000).unref?.(); return; }
        one(()=>clearLaunch(key,'unseen',j)).catch(e=>deps.log(e));
      };
      setTimeout(unseen,185000).unref?.();
    }
    return j;
  }).catch(e=>{ deps.log(e); return null; }).finally(()=>{
    clearTimeout(timer);
    if (preparing.get(key) === job) preparing.delete(key);
  });
  return job.done;
}
// La biblioteca comparte el objetivo general, con excepciones por juego.
function modeOf(g,c) {
  if (g.fpsEligible === false || notGame(g)) return 'off';
  const m = (c || cfg()).games[g.key]?.mode;
  return m === 'off' || m === 'on' ? m : 'auto';
}
// (también sin FPS objetivo: el límite de FPS puesto a mano -en NVIDIA va al perfil del juego- y el RTX HDR)
const foWants = (g, c) => !!(c.on && g && modeOf(g, c) !== 'off');
// (y si FPS objetivo dejó algo en el juego -sus ajustes, OptiScaler- y ya no lo usa: se quita antes de abrirlo)
function wants(g) { try { const c = cfg(); load(); return !!g && (foWants(g, c) || manualOf(g.key) > 0 || hdrOf(g, c) || !!st.gcfg[g.key] || optiscaler.isAuto(g.key)); } catch { return false; } }
// (sin FPS objetivo en este juego: un plan sin escalado ni generación, solo con el límite puesto a mano)
function barePlan(g) {
  const f = feats(st.caps || {}), manual = manualOf(g.key);
  return { T: 0, H: 0, gpu: {}, up: null, fg: null, comp: { v: false, why: [] }, cands: [], pick: { key: 'none', mode: 'native', fg: null, mult: 1, base: 0, out: 0 },
    cap: manual && f.frl ? manual : 0, capBy: manual ? (f.frl ? 'nv' : 'manual') : null, src: 'none', sig: '', hints: [], todo: [], ull: false, osInst: false, manual, bare: true };
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const HDR_SETTLE = 2000;
const OS_WAIT = 150e3;   // (lo más que se espera a la descarga de OptiScaler al abrir un juego: 70 MB)   // (lo que se espera tras encender el HDR de Windows antes de abrir el juego)
const pendDiag = new Map();   // (juegos abiertos con FPS objetivo sin nada en el diario: para medir igual el primer minuto)
const safeKey = k => String(k).replace(/[^\w.-]+/g, '_').slice(0, 80);
const homeOut = p => String(p || '').split(require('os').homedir()).join('%USERPROFILE%');   // (el registro, sin el nombre del usuario)

// ---------- los ajustes de cualquier juego (lib/cfgfind.js; lo que se pone, lib/gamecfg.js «auto») ----------
// (12-12-2026, el usuario: «¿pero no puedes saber dónde están los ajustes en todos los juegos?»; «sigues sin cambiar los ajustes de los
// juegos») En cada juego (gst: games[key]):
//  cfgAuto: lo encontrado -{ file, src: name | time | ue, fields, keys, unk, at }- o { none, at, time: { at, n } } si no se encontró. Se busca
//           por nombre antes de abrirlo (como mucho CFG_WAIT; sin nada, otra vez a los CFG_RETRY) y por fecha al cerrarlo; si el archivo
//           desaparece, otra vez. En los de Unreal Engine, las claves de escalado de su GameUserSettings.ini (ue: el proyecto)
//  genOff:  lo genérico quitado en este juego: se cerró antes de GEN_QUICK dos veces seguidas con ello puesto (genCheck)
// La tabla de lib/gamecfg.js (comprobada a mano) manda siempre sobre lo genérico. En el registro, una línea con el archivo (sin el nombre
// del usuario) y sus claves de gráficos, también las que no se saben poner: así se sabe qué tiene cada juego en otros PC
const CFG_WAIT = 4000, CFG_FIRST = 12000, CFG_NOW = 30000, CFG_RETRY = 10 * 60e3, GEN_QUICK = 30e3;
const kName = k => cfgfind.bare(k);   // (las claves «sintaxis|nombre», sin la sintaxis)
// (12-12-2026, el usuario: «Sigue sin cambiar los settings de los juegos») ¿lo puesto sigue ahí? Se vuelve a leer el archivo del disco al escribirlo
// (lib/gamecfg.js verify), hasta que el juego arranca (cfgGuard: la nube de Steam o un lanzador pueden devolver el suyo antes), con el juego ya
// abierto y al cerrarse (cfgCheck), y se apunta clave a clave lo que hay de verdad: cfgRes, para la ficha y el registro.
// En este PC, Sparking! ZERO volvía a dejar sus sg.* en 100 y 3 al cerrarse, partida tras partida: lo que manda en él es su propia sección
// (Option_*Quality), y Playnido le seguía poniendo lo que no lee. cfgDead: { clave: { n: las veces seguidas que la ha deshecho, at, own } }; con
// DEAD_N -o a la primera si el juego tiene las suyas y ha deshecho todas las de Unreal, own- deja de ponerse y el plan deja de contar con ella
// (gcOf): pasa a lo que sí lee -su sección; en Unreal, su Engine.ini: lib/gamecfg.js prune- o, sin nada más, se le dice al usuario qué tocar en
// el menú. Antes, con todo deshecho una vez, dos semanas sin tocar nada -cfgLost- y, si solo volvía una parte, nada: se repetía siempre. Si
// alguna queda al cerrarse, su cuenta vuelve a cero. DEAD_DAYS después se prueban otra vez (una actualización puede cambiarlo)
const DEAD_N = 2, DEAD_DAYS = 30;
const cfgLostOf = s => !!(s && s.cfgLost && Date.now() - (s.cfgLost.at || 0) < DEAD_DAYS * 864e5);
const cfgSame = (a, b) => { const x = String(a == null ? '' : a).trim(), y = String(b == null ? '' : b).trim(); return /^-?\d+(\.\d+)?$/.test(x) && /^-?\d+(\.\d+)?$/.test(y) ? Math.abs(+x - +y) < 0.01 : x.toLowerCase() === y.toLowerCase(); };
const deadOf = s => Object.entries((s && s.cfgDead) || {}).filter(([, d]) => d && d.n >= (d.own ? 1 : DEAD_N) && Date.now() - (d.at || 0) < DEAD_DAYS * 864e5).map(([k]) => k);
// (lo que se sabe poner en este juego -lib/gamecfg.js find-, sin las claves de las que no hace caso. En los competitivos y con antitrampas, solo
// lo de siempre: ni la calidad encontrada sin conocer el juego ni variables en su Engine.ini)
// (programas que Steam tiene como juegos: sus ajustes no son gráficos de un juego. Lossless Scaling, Wallpaper Engine, Borderless Gaming, OBS,
// Blender, SteamVR, DisplayFusion)
const NOT_GAME = new Set(['993090', '431960', '388080', '1905180', '365670', '250820', '227260']);
const notGame = g => !!g && g.store === 'steam' && NOT_GAME.has(String(g.id));
function gcOf(g, exes, s) {
  if (notGame(g)) return null;
  if (s.cfgAuto?.src === 'selected' && s.cfgAuto.note) return null;
  let d = gamecfg.find(g, exes, cfgAutoOf(s)); if (!d) return null;
  const source = cfgAutoOf(s);
  if (d.id === 'witcher3' && ['selected','alternate'].includes(source?.src)) {
    d = gamecfg.withProfile(d,source.file,st.caps?.gpu);
  } else if (source?.src !== 'selected' && s.profileId === d.id) d = gamecfg.withProfile(d,s.profileFile,st.caps?.gpu,s.profileFg,s.profileSecond);
  if (d.id === 'witcher3' && d.up && s.controls?.profile===d.id && s.controls.witcher) {
    const w=s.controls.witcher;
    d={...d,fgAuto:Object.keys(w.fg).length ? w.fg : undefined};
    if (w.xess && st.caps?.gpu?.vendor === 'intel' && d.up.other) {
      d.up={...d.up,other:'7',family:'xess'};
      d.mode={key:'XESSQuality',vals:{q:'4',b:'5',p:'6'},known:['0','1','2','3','4','5','6','7']};
    } else if (w.modern && d.mode?.key === 'FSR2Quality') {
      // DX12 con FG tiene una opción adicional, Native AA, en la posición 1.
      d.mode={...d.mode,vals:{q:'2',b:'3',p:'4'},known:['0','1','2','3','4','5']};
    }
  }
  if (s.controls?.profile === d.id && s.controls.mode === false && d.mode) {
    d = {...d};
    delete d.mode;
  }
  if (d.id === 'cdesert' && s.controls?.profile === d.id) {
    d={...d,paAdd:s.controls.paAdd,paFg:s.controls.paFg};
  }
  if (d.id === 'cdesert' && s.controls?.profile === d.id && d.up && s.controls.up) {
    const choices = {...s.controls.scaleOptions}, current = s.controls.tech;
    if (current && current !== 'off') choices[current] = s.controls.scaleValue;
    // Un OptionStringVector vacío hereda el valor de la plantilla. En
    // ese formato autocerrado el juego no enumera las tecnologías.
    if (!Object.keys(s.controls.scaleOptions || {}).length && s.controls.scaleDefaults && s.controls.mode &&
        (current || !s.controls.scaleValue)) {
      choices.dlss ||= 'NVIDIA DLSS 4.0';
      choices.fsr ||= 'AMD FSR Upscaling 3.1';
      // En RDNA 4, migrar también el valor 3.1 guardado por versiones anteriores.
      if (st.caps?.gpu?.fam === 'rdna4' && choices.fsr === 'AMD FSR Upscaling 3.1')
        choices.fsr = 'AMD FSR Upscaling 4.1';
    }
    if (Object.keys(choices).length) d = {...d,up:{...d.up,auto:true,text:d.up.key,choices,check:false}};
  }
  if (d.id === 'witcher3' && s.profileMissing && source?.src !== 'selected') return null;
  const dead = deadOf(s), c = compOf(g), shut = !!c.v || !!c.ac || !!s.genOff || ((s.tech || {}).ac || []).length > 0;
  if (dead.length) d = gamecfg.prune(d, dead);
  if (!shut && d.engine === 'ue' && s.controls?.profile === d.id && s.controls.cv?.length) {
    // Solo los mecanismos de Unreal cuyo Engine.ini ya existe y ha podido leerse.
    d = gamecfg.prune(d,s.controls.cv.map(k=>d[k]?.key).filter(Boolean));
  }
  if (shut) {
    d = {...d};
    for (const k of ['effects','size','dynamic','dynTarget','fgSelect','fgAuto','fg','second','q2','cv','rt','tex','fs','preset']) delete d[k];
    if (c.v || c.ac || d.q?.gen) delete d.q;
    if (d.res?.cv) delete d.res;
  }
  return dead.length && !gamecfg.hasAny(d) ? null : d;
}
// Lo apuntado de un juego frente a lo que hay ahora en su archivo: [{ k, p: antes, v: lo puesto, n: ahora, s: ok | back | other | gone, w: por qué }]
async function cfgRows(key) {
  const rec = st.gcfg[key], out = []; if (!rec) return out;
  for (const r of [rec, rec.eng]) {
    if (!r || !(r.sets || []).length) continue;
    const v = await gamecfg.peek(r);
    for (const x of r.sets) {
      if (cfgSame(x.prev, x.v)) continue;
      const n = v ? v[x.k] : null;
      out.push({ second:r === rec.eng, k: x.k, p: x.prev == null ? null : x.prev, v: x.v, n: n == null ? null : n, s: !v ? 'gone' : cfgSame(n, x.v) ? 'ok' : cfgSame(n, x.prev) ? 'back' : 'other', w: (r.why || {})[x.k] || null });
    }
  }
  return out;
}
const rowsTxt = l => l.map(r => `${kName(r.k)} ${r.p == null ? '(no estaba)' : r.p} → ${r.v}${r.s === 'ok' ? ' ✓' : r.s === 'back' ? ' ✗ (el juego lo ha dejado otra vez en ' + (r.n == null ? 'nada' : r.n) + ')' : r.s === 'gone' ? ' ✗ (el archivo ya no está)' : ' ✗ (ahora ' + (r.n == null ? 'no está' : r.n) + ')'}`).join(', ');
// (apunta las que el juego ha deshecho; una vez por cada vez que se ponen -b, lib/gamecfg.js apply-. Devuelve las que desde ahora no se ponen)
function cfgMark(key, when, rows) {
  const s = gst(key), rec = st.gcfg[key]; if (!rec) return [];
  const was = new Set(deadOf(s));
  // (apuntado y sin saber si se llegó a escribir -Playnido se cerró justo entonces-: que esté como antes no es que el juego no haga caso)
  const pend = new Set([rec, rec.eng].filter(r => r && r.pend).flatMap(r => r.sets || []));
  const sg = rows.filter(r => /^sg\./.test(r.k)), own = sg.length > 0 && sg.every(r => r.s === 'back') && !!(s.cfgAuto && s.cfgAuto.ue && s.cfgAuto.fields && s.cfgAuto.fields.ql);
  for (const r of rows) {
    // Una misma clave en DX11 y DX12 puede tener dos valores distintos.
    // No retirar el control de la versión principal si falla la secundaria.
    if (r.second && rec.id === 'witcher3') continue;
    const x = ((r.second ? rec.eng : rec)?.sets || []).find(y => y.k === r.k);
    if (r.s === 'back' && x && !x.b && !pend.has(x)) {
      x.b = 1; s.cfgDead = s.cfgDead || {};
      const d = s.cfgDead[r.k], n = d && Date.now() - (d.at || 0) < DEAD_DAYS * 864e5 ? d.n || 0 : 0;
      s.cfgDead[r.k] = { n: n + 1, at: Date.now() }; if (own && /^sg\./.test(r.k)) s.cfgDead[r.k].own = 1;
    } else if (r.s === 'ok' && when === 'cierre' && s.cfgDead && s.cfgDead[r.k]) delete s.cfgDead[r.k];
  }
  const now = deadOf(s).filter(k => !was.has(k));
  // (12-12-2026) lo medido y lo aprendido era con esos ajustes sin hacer nada -Sparking! ZERO: «lo frena el procesador», con la escala del juego
  // al 100 % y no al 58-: fuera, y el plan se calcula otra vez con lo que sí lee
  const why = Object.assign({}, rec.why, rec.eng && rec.eng.why);
  if (now.some(k => !/^(?:lim|vsync)$/.test(why[k] || ''))) for (const k of ['meas', 'otherPower', 'q', 'step', 'stepSig', 'note', 'probe', 'gpuTrial', 'gpuBackoff', 'qUp', 'cpuLim', 'qBad', 'part', 'bajo', 'bajoC']) delete s[k];
  if (now.length) { delete s.qRoom; log(`${(deps.game(key) || {}).title || key}: el juego no hace caso de ${now.map(kName).join(', ')} (al cerrarse lo deja como estaba): no se le vuelve a poner`); }
  save(); return now;
}
const CFG_WHEN = { antes: 'antes de abrirlo', partida: 'durante la partida', cierre: 'al cerrarlo' };
// when: 'antes' (la próxima vez que se abre: Playnido pudo estar cerrado al cerrarse el juego), 'partida' o 'cierre'. 'lost': no queda nada de lo puesto
async function cfgCheck(key, when) {
  when = when || 'partida';
  const rec = st.gcfg[key], g = deps.game(key);
  if (!rec || !g) return null;
  const rows = await cfgRows(key); if (!rows.length) return null;
  const s = gst(key), bad = rows.filter(r => r.s !== 'ok');
  s.cfgRes = { at: Date.now(), when, file: rec.file, file2: rec.eng ? rec.eng.file : null, rows: rows.slice(0, 40) };
  // (12-12-2026, el usuario: «pone que va a cambiar los ajustes y no lo hace realmente porque va igual») al cerrarlo, en la misma línea los FPS de la
  // última partida antes de cambiarlos y los de esta: lo escrito, lo que el juego ha dejado y si ha servido, para verlo en el registro de otro PC
  const fpsTxt = () => { const h = s.hist || [], t = rec.at || 0, b = h.filter(x => x.at < t).pop(), a = h.filter(x => x.at > t && Date.now() - x.at < 15 * 60e3).pop(); return a ? ` · FPS: ${b ? 'antes de cambiarlos ' + b.out + ', ' : ''}esta partida ${a.out} (${a.reached} % del tiempo cerca del objetivo)` : ''; };
  if (when !== 'antes' || bad.length) log(`${g.title}: sus ajustes, leídos otra vez ${CFG_WHEN[when]} (${homeOut(rec.file)}): ${!bad.length ? 'todo sigue puesto: ' : ''}${rowsTxt(rows)}${when === 'cierre' ? fpsTxt() : ''}`);
  if (when !== 'antes' || bad.length) diagAfter(g, when, rows);
  if (rows.some(r => r.s !== 'gone')) cfgMark(key, when, rows);
  const ex = await exesFor(g, s.tech);
  if (deadOf(s).length && gamecfg.find(g, ex, cfgAutoOf(s)) && !gcOf(g, ex, s)) { if (!s.cfgLost) log(`${g.title}: no hace caso de nada de lo que Playnido sabe poner en sus ajustes: el plan deja de contar con ellos y la ficha dice qué tocar en su menú`); s.cfgLost = { at: Date.now(), file: rec.file }; }
  else delete s.cfgLost;
  save();
  return rows.every(r => r.s === 'back') ? 'lost' : 'ok';
}
// (entre que se escribe y el juego arranca: la nube de Steam baja la copia de otro PC, o un lanzador guarda la suya. Se vuelve a poner lo de
// Playnido, como mucho tres veces y hasta que el juego está abierto -con él abierto, al salir guardaría lo suyo encima-)
const guards = new Map();
function cfgGuard(key, ms) {
  const rec0 = st.gcfg[key]; if (!rec0) return null;
  const id = {}; guards.set(key, id);
  const end = Date.now() + (ms || 120e3), stat = async () => { const l = []; for (const r of [st.gcfg[key], (st.gcfg[key] || {}).eng]) if (r && r.file) try { const x = await fsp.stat(r.file); l.push(x.mtimeMs + '/' + x.size); } catch { l.push('-'); } return l.join(); };
  return (async () => {
    let last = await stat(), n = 0;
    while (Date.now() < end && guards.get(key) === id && !deps.running().includes(key) && st.gcfg[key]) {
      await new Promise(r => { const h = setTimeout(r, 500); if (h.unref) h.unref(); });
      const now = await stat(); if (now === last) continue;
      last = now;
      const back = (await cfgRows(key)).filter(r => r.s === 'back');
      if (!back.length || guards.get(key) !== id || deps.running().includes(key)) continue;
      if (++n > 3) break;
      await one(() => cfgAgain(key, back)).catch(e => deps.log(e));
      log(`${(deps.game(key) || {}).title || key}: antes de arrancar, la nube de su tienda o su lanzador ha devuelto sus ajustes (${back.map(r => kName(r.k) + ' ' + r.n).join(', ')}): puestos otra vez`);
      last = await stat();
    }
    if (guards.get(key) === id) guards.delete(key);
    return n;
  })();
}
async function cfgAgain(key, back) {
  const rec = st.gcfg[key]; if (!rec) return;
  for (const f of ['', 'eng']) {
    const r = f ? rec.eng : rec; if (!r) continue;
    const want = {}; for (const x of back) if (!!x.second === !!f && (r.sets || []).some(y => y.k === x.k && y.v === x.v)) want[x.k] = x.v;
    if (!Object.keys(want).length) continue;
    const d = Object.assign({}, gamecfg.byId(r.id) || {}, { file: async () => r.file });
    const a = await gamecfg.apply(d, want, r, null);
    if (!a.error) r.sets = a.sets;
  }
  save(true);
}
// (¿lo guarda Steam en su nube? Su lista de lo sincronizado: userdata\<cuenta>\<juego>\remotecache.vdf. Para el registro)
let steamDirP = null;
function steamDir() { return steamDirP || (steamDirP = new Promise(res => execFile('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { windowsHide: true, timeout: 8000 }, (e, out) => { const m = String(out || '').match(/SteamPath\s+REG_SZ\s+(.+?)\s*$/m); res(m ? path.normalize(m[1]) : null); }))); }
async function cloudHas(g, file) {
  if (!g || g.store !== 'steam' || !file) return null;
  try {
    const d = await steamDir(); if (!d) return null;
    for (const u of await fsp.readdir(path.join(d, 'userdata'))) {
      let x; try { x = await fsp.readFile(path.join(d, 'userdata', u, String(g.id), 'remotecache.vdf'), 'utf8'); } catch { continue; }
      if (x.toLowerCase().includes(path.basename(String(file)).toLowerCase() + '"')) return true;
    }
    return false;
  } catch { return null; }
}
const cfgAutoOf = s => s && !s.genOff && s.cfgAuto && !s.cfgAuto.none ? s.cfgAuto : null;
function cfgLog(g, a, how) {
  log(`${g.title}: sus ajustes (${how}): ${homeOut(a.file)}${a.enc ? ' (' + a.enc + ')' : ''}${a.note ? ' · no se pueden cambiar: ' + a.note : ''} · claves: ${(a.keys || []).join(' ') || 'ninguna de gráficos'}${(a.unk || []).length ? ' · no se saben poner: ' + a.unk.join(' ') : ''} · Playnido puede poner: ${cfgfind.fieldsTxt(a.fields) || ((a.fields || {}).ql ? '' : 'nada (ninguna que se sepa poner sin conocer el juego)')}${qlTxt((a.fields || {}).ql)}`);
}
// (la calidad gráfica que hay en el archivo sin conocer el juego -lib/gamecfg.js qFind-: ql. R: lo encontrado -file, kind, vals-)
async function qlOf(R, sec) {
  try {
    if (R.kind === 'reg') return gamecfg.qFind('', Object.entries(R.vals || {}).map(([name, x]) => ({ syn: 'reg', name, val: x && x.val })), { reg: true });
    const z = await fsp.stat(R.file); if (z.size > 2 * 1024 * 1024) return null;
    const { txt } = gamecfg.readTxt(await fsp.readFile(R.file));
    // (12-12-2026: los sg.* de Unreal ya los lleva gamecfg. Si el juego los tiene en su propia sección, la misma línea se cambiaba dos veces y, al dejarlo como
    // estaba, volvía la primera de Playnido en vez de la del usuario)
    const es = cfgfind._t.entries(txt, path.extname(R.file));
    return gamecfg.qFind(txt, sec ? es.filter(x => !/^sg\./i.test(x.name)) : es, sec ? { sec } : {});
  } catch { return null; }
}
const UE_OWN = /^\/script\/(?!engine\.)/i;   // (la sección propia de un juego de Unreal en su GameUserSettings.ini)
const qlTxt = q => q ? ` · calidad: ${q.keys.map(kName).join(' ')}` : '';
// (un juego de Unreal Engine: lo de su sección. false: su archivo no está -aún no se ha abierto nunca, o su carpeta se llama de otra forma-)
async function ueLook(g, s, proj, file) {
  if (!file || !fs.existsSync(file)) return false;
  const a = s.cfgAuto || null, r = await cfgfind.ueExtra(file), fields = Object.assign({}, r ? r.fields : {}), ql = await qlOf({ file }, UE_OWN);
  if (ql) fields.ql = ql;
  if (s.cfgMiss) { delete s.cfgMiss; save(); }
  if (a?.file && a.file.toLowerCase()!==file.toLowerCase()) {
    for (const k of ['cfgLost','cfgDead','qRoom','cfgErr','qBad','qUp','step','stepSig','cpuQBad','probe','upLearn','upAsk','controls']) delete s[k];
  }
  if (a && a.ue === proj && a.file === file && JSON.stringify(a.fields) === JSON.stringify(fields)) return true;
  s.cfgAuto = { ue: proj, file, src: 'ue', fields, keys: r ? r.keys : [], unk: r ? r.unk : [], at: Date.now(), v: cfgfind.VER || 1 }; save();
  if (fields.up || fields.rt || ql || ((r || {}).unk || []).length) log(`${g.title}: en su GameUserSettings.ini (${homeOut(file)}), de su sección: ${cfgfind.fieldsTxt(fields) || 'ningún escalado que se sepa poner'}${qlTxt(ql)}${((r || {}).unk || []).length ? ' · no se saben poner: ' + r.unk.join(' ') : ''}`);
  return true;
}
const CFG_TRIES = 4;
// Antes de abrirlo (beforeLaunchRun, antes del plan: con lo encontrado puede bajar la escala de resolución, poner su límite…) y al cerrarlo (prepare)
const locating = new Map();
function cfgLocate(g,t,exes,ms,localOnly=false) {
  // Compartir la detección iniciada desde la ficha con el arranque.
  if (locating.has(g.key)) return locating.get(g.key);
  const task = locateOnce(g,t,exes,ms,localOnly).then(async () => {
    const s = gst(g.key);
    delete s.controls;
    const d = gcOf(g,exes,s);
    if (!d) return;
    const cur = await gamecfg.read(d);
    if (cur.none) { s.controls = {missing:true}; return; }
    const v = cur.vals;
    const controls = (profile,values,previous) => ({
      size: model.savedSize(profile.size,values,previous),
      scale: model.savedScale(profile,values,previous),
      details: gamecfg.detailSteps(profile,values,previous,s.cpuQ?.n || 0),
      res: !!profile.res && (profile.res.cv || (values[profile.res.key] != null &&
        (parseFloat(values[profile.res.key]) > 0 || (profile.engine === 'ue' && +values[profile.res.key] === 0))))
    });
    s.controls = {...controls(d,v,st.gcfg[g.key]),profile:d.id,tech:d.up && gamecfg.auto.upFam(v[d.up.key]),
      up: !d.up || (d.up.keys || [d.up.key]).some(k=>v[k] != null),
      mode: !d.mode || (v[d.mode.key] != null && (!d.mode.known || d.mode.known.includes(String(v[d.mode.key]).trim()))),
      fg: !d.fg || v[d.fg.key] != null, lim:!!d.cv?.lim || !!(d.lim && v[d.lim.key] != null)};
    if (d.id === 'witcher3' && d.up) {
      const bool = gamecfg.auto.isBool, fg={};
      if (bool(v.FSRFramegen)) fg.fsrfg = 'FSRFramegen';
      if (bool(v.XessFrameGeneration)) fg.xefg = 'XessFrameGeneration';
      if (bool(v.DLSSGMode)) fg.dlssg = 'DLSSGMode';
      else if (v.DLSSGMode == null && bool(v.AllowDLSSG)) fg.dlssg = 'AllowDLSSG';
      const modern = !!(fg.fsrfg || fg.xefg), xess = modern && /^[0-7]$/.test(v.XESSQuality);
      s.controls.witcher={fg,modern,xess};
      if (modern && d.mode?.key === 'FSR2Quality') s.controls.mode = /^[0-5]$/.test(v.FSR2Quality) || (xess && st.caps?.gpu?.vendor === 'intel');
    }
    const fgKeys = Object.values(s.controls.witcher?.fg || d.fgAuto || {});
    s.controls.fgActive = fgKeys.some(k=>gamecfg.auto.boolOn(v[k])) ||
      !!(d.fg && gamecfg.same(v[d.fg.key],d.fg.on)) ||
      !!(d.fgSelect && v[d.fgSelect.key] != null && !gamecfg.same(v[d.fgSelect.key],d.fgSelect.choices.off));
    if (d.id === 'cdesert' && d.up) {
      s.controls.scaleValue = v[d.up.key];
      s.controls.scaleOptions = cur.scaleOptions;
      s.controls.paAdd=cur.paAdd;
      s.controls.paFg=cur.paFg;
      s.controls.scaleDefaults = cur.scaleDefaults || cur.paAdd.includes(d.up.key);
      for (const k of ['up','mode','fg']) if (d[k] && cur.paAdd.includes(d[k].key)) s.controls[k]=true;
    }
    if (d.engine === 'ue' && !s.genOff && !compOf(g).v && !compOf(g).ac) {
      const dead = deadOf(s);
      const cv = ['lim','res'].filter(k => d[k] && v[d[k].key] == null && !dead.includes('cvar|' + gamecfg.CV[k]));
      if (cv.length && await gamecfg.engineOf(d,cv).catch(()=>null)) {
        s.controls.cv = cv;
        for (const k of cv) s.controls[k] = true;
      }
    }
    s.qRoom = gamecfg.qRoom(d,v,st.gcfg[g.key]);
    if (d.second) {
      const second = await gamecfg.read(d.second);
      if (!second.none) {
        const c = controls(d.second,second.vals,st.gcfg[g.key]?.eng);
        s.controls.size ||= c.size;
        if (!s.controls.res) s.controls.scale = c.scale;
        s.controls.details = [...new Set([...s.controls.details,...c.details])];
        s.controls.res ||= c.res;
        s.controls.lim ||= !!(d.second.lim && second.vals[d.second.lim.key] != null);
        s.qRoom = Math.max(s.qRoom,gamecfg.qRoom(d.second,second.vals,st.gcfg[g.key]?.eng));
      }
    }
    if (s.controls.size && deps.display?.list)
      await Promise.race([dispCached().catch(() => null),sleep(1200)]);
  }).finally(() => locating.delete(g.key));
  locating.set(g.key,task);
  return task;
}
// El detector genérico desconoce claves nativas como _graphicsOption y MaxShadowAtlasSize.
async function selectedSettings(g,file,exes) {
  const d = gamecfg.find(g,exes,{src:'selected',file,fields:{}});
  if (!['cdesert','witcher3','e33','kcd2'].includes(d?.id)) return cfgfind.selected(file);
  const stat = await fsp.lstat(file);
  if (!stat.isFile() || !stat.size || stat.size > 4194304) return null;
  await fsp.access(file,fs.constants.W_OK);
  const cur = await gamecfg.read(d);
  const keys = Object.keys(cur.vals || {}).filter(k=>cur.vals[k] != null);
  if (!keys.length) return null;
  return {file,kind:'file',enc:cur.enc,keys,fields:{native:d.id}};
}
async function locateOnce(g, t, exes, ms, localOnly) {
  if (notGame(g)) return;
  const s = gst(g.key), a = s.cfgAuto || null, VER = cfgfind.VER || 1;
  const base = gamecfg.find(g, exes);
  if (['e33','cdesert','witcher3'].includes(base?.id) && s.settingsRevision !== 4) {
    // Recalcular una vez con las nuevas claves sin perder las mediciones ni la copia original.
    for (const k of ['cfgDead','cfgLost','cfgErr','qRoom','q','qBad','qUp','step','stepSig','probe']) delete s[k];
    s.settingsRevision = 4;
    save();
  }
  if (a?.src === 'selected') {
    const r = await selectedSettings(g,a.file,exes).catch(() => null);
    if (!r) { a.fields = {}; a.note = 'El archivo elegido ya no tiene ajustes editables'; save(); }
    else if (a.note || JSON.stringify(r.fields) !== JSON.stringify(a.fields)) await autoSet(g,r,'archivo elegido','selected');
    return;
  }
  const alternate = base && !/^(ue|unity):/.test(base.id);
  if (alternate) {
    // Si la ruta de la ficha no existe en este PC, buscar una alternativa del mismo juego.
    const w3 = base.id === 'witcher3' && await gamecfg.witcherProfiles(g,s);
    const expected = w3 ? w3.file : base.id === 'e33'
      ? await gamecfg.ueCfg('Sandfall','GameUserSettings.ini',{game:g,exe:g.launch?.exe}).catch(()=>null)
      : await base.file().catch(() => null);
    delete s.profileFile; delete s.profileId; delete s.profileFg; delete s.profileKeys;
    delete s.profileSecond; delete s.profileMissing;
    if (w3?.version && !expected) {
      s.profileMissing = true;
      s.cfgMiss = {at:Date.now(),file:w3.version === 12 ? 'dx12user.settings' : 'user.settings'};
      save();
      return;
    }
    if (w3?.second) s.profileSecond = w3.second;
    if (expected && fs.existsSync(expected)) {
      if (s.lastProfilePath && s.lastProfilePath !== expected.toLowerCase()) {
        for (const k of ['cfgDead','cfgLost','cfgErr','qRoom','q','qBad','qUp','step','stepSig','upLearn','upAsk','probe']) delete s[k];
      }
      s.lastProfilePath = expected.toLowerCase();
      delete s.cfgMiss;
      s.profileFile = expected; s.profileId = base.id;
      if (!base.fg && base.id !== 'witcher3') {
        const extra = await cfgfind.analyze(expected).catch(() => null);
        s.profileFg = extra?.fields?.fg || null;
        s.profileKeys = extra?.keys?.filter(k => cfgfind.fgHints([k]).length) || [];
      }
      if (a?.src === 'alternate' || a?.none) { delete s.cfgAuto; save(); }
      return;
    }
  }
  const proj = base && /^ue:/.test(base.id) ? base.id.slice(3) : null;
  if (proj && await ueLook(g, s, proj, await base.file())) return;
  if (a && a.ue && a.ue !== proj && await ueLook(g, s, a.ue, a.file)) return;
  if (proj && !s.cfgMiss) { s.cfgMiss = { at: Date.now(), file: await base.file() }; save(); }
  // (lo ya encontrado: se vuelve a leer -una actualización del juego puede cambiar sus claves-; si ya no está, o se encontró con una versión
  // anterior de lib/cfgfind.js, se busca otra vez)
  const have = !!(a && a.file && !a.ue && (a.kind === 'reg' || fs.existsSync(a.file)));
  if (have && (!alternate || a.src === 'alternate') && a.v === VER && !a.note && Object.keys(a.fields || {}).length) {
    if (a.kind !== 'reg') {
      const r = await cfgfind.analyze(a.file), f0 = Object.assign({}, r ? r.fields : a.fields); delete f0.ql;
      const ql = await qlOf(a); if (ql) f0.ql = ql;
      if (a.second) {
        const other = await cfgfind.selected(a.second.file).catch(()=>null);
        const second = cfgfind.companion(r,other);
        if (!second) { delete a.second; a.v = 0; save(); }
        else { a.second = second; save(); }
      }
      if (JSON.stringify(f0) !== JSON.stringify(a.fields) || (r && JSON.stringify(cfgfind.fgHints(r.keys)) !== JSON.stringify(cfgfind.fgHints(a.keys)))) { Object.assign(a, { fields: f0, at: Date.now() }, r ? { keys: r.keys, unk: r.unk } : {}); save(); cfgLog(g, a, 'leído otra vez'); }
    }
    return;
  }
  if (a && a.file && !a.ue && !have) log(`${g.title}: su archivo de ajustes ya no está (${homeOut(a.file)}): se busca otra vez`);
  // (12-12-2026: antes, sin encontrarlos, tres días sin volver a mirar: un juego recién instalado aún no los ha escrito. Ahora, en cuanto se ha
  // cerrado después de la última búsqueda; tras CFG_TRIES seguidas, cada CFG_RETRY)
  else if (a && a.none && a.v === VER && !((s.endAt || 0) > (a.at || 0) && (a.n || 0) < CFG_TRIES) && Date.now() - (a.at || 0) < CFG_RETRY) return;
  // (13-12-2026, el usuario, desde su PC con AMD: «solo consigues cambiar los ajustes en Kingdom Come 2») en un PC con el disco más lento, la búsqueda
  // se cortaba por tiempo antes de llegar a la carpeta del juego y se daba por «no hay ajustes»: con cada búsqueda cortada (cfgLate), la siguiente
  // tiene más tiempo (hasta ×4) y la cortada no cuenta como intento
  const lateK = Math.min(4, 1 + (s.cfgLate || 0));
  const o = { exes, dir: gameDir(g), skip: [deps.dir], ms: (ms || CFG_WAIT) * lateK - 500 };
  let r = null, none = null, late = false;
  // (13-12-2026) lo de PCGamingWiki de ese juego, si aún no se sabe y hay conexión: como mucho 3 s (lib/pcgw.js; sin conexión, sin esperar)
  // Buscar ya en el disco. La consulta opcional de rutas se solapa con el análisis local.
  if (localOnly) Object.assign(o,{pcgw:false,reg:false,localOnly:true});
  if (!localOnly && cfgfind.locate && !o.roots) try {
    o.pendingPaths = require('./pcgw').get({app:g.store==='steam'?g.id:'',title:g.title},true).catch(()=>null);
  } catch {}
  if (cfgfind.locate) { const L = await cfgfind.locate(g, Object.assign({ enc: true, reg: true }, o)); r = (L && L.best) || null; none = (L && L.none) || null; late = !!(L && L.late); }
  else r = await cfgfind.byName(g, o);
  if (localOnly && (!r?.write || r.cloud || r.rel < 70)) return;
  if (r && r.ue && await ueLook(g, s, r.ue, r.ueFile || r.file)) return;
  if (proj || (r && r.ue)) return;   // (de Unreal y sin su archivo aún: al cerrarlo la primera vez -prepare-)
  if (alternate && r && (!r.write || r.rel < 75 || r.cloud || r.kind !== 'file')) r = null;
  if (alternate && r) { await autoSet(g,r,'ruta alternativa','alternate'); return; }
  if (r) await autoSet(g, r, 'por su nombre' + (r.how ? ', ' + r.how : ''), 'name');
  else if (have) { a.v = VER; save(); }
  else if (late && (s.cfgLate || 0) < 3) { s.cfgLate = (s.cfgLate || 0) + 1; save(); log(`${g.title}: la búsqueda de sus ajustes se ha quedado sin tiempo (${Math.round(o.ms / 1000)} s): la próxima, con más`); }
  else { s.cfgAuto = { none: true, at: Date.now(), n: a && a.none && a.v === VER ? (a.n || 0) + 1 : 1, v: VER, why: none || null, time: (a && a.time) || null }; save(); log(`${g.title}: no se han encontrado sus ajustes por su nombre${none ? ' (' + none + ')' : ''}: se buscan al cerrarlo, por lo que haya escrito en la partida`); }
}
// (apunta lo encontrado por lib/cfgfind.js. write false: se sabe cuál es pero no se puede o no se sabe cambiar -note-)
async function autoSet(g, r, how, src) {
  // (uno de solo lectura también vale: lib/gamecfg.js writeKeep le quita el atributo para escribir y se lo vuelve a poner)
  const s = gst(g.key), fields = Object.assign({}, r.fields), ql = fields.ql || await qlOf(r);
  if (s.cfgAuto && (s.cfgAuto.v !== cfgfind.VER || (s.cfgAuto.file && s.cfgAuto.file.toLowerCase() !== r.file.toLowerCase()))) {
    for (const k of ['cfgLost','cfgDead','qRoom','cfgErr','cfgMiss','qBad','qUp','step','stepSig','cpuQBad','probe','upLearn','upAsk','controls']) delete s[k];
  }
  if (ql) fields.ql = ql;
  s.cfgAuto = { file: r.file, src: r.src || src, how: r.how, fields, keys: r.keys, unk: r.unk, at: Date.now(), v: cfgfind.VER || 1 };
  if (r.second && src === 'name') s.cfgAuto.second = r.second;
  for (const k of ['kind', 'enc']) if (r[k] && r[k] !== 'file' && r[k] !== 'bytes') s.cfgAuto[k] = r[k];
  if (r.write === false && !Object.keys(fields).length) s.cfgAuto.note = r.note || 'no se sabe cambiar';
  save(); cfgLog(g, s.cfgAuto, how);
}
// Al cerrarlo, si no se encontró por nombre: lo que el juego ha escrito durante la partida (t0-t1). (12-12-2026: antes, una vez al día como mucho:
// en las tres primeras partidas, siempre; tras tres sin nada, dos semanas sin buscar)
async function cfgByTime(key, t0, t1) {
  const g = deps.game(key); if (!g || !foWants(g, cfg())) return;
  const s = gst(key), a = s.cfgAuto || null;
  if (s.genOff || a?.src === 'selected') return;
  const b0 = gamecfg.find(g, await exesFor(g, s.tech));
  if (b0 && !/^unity:/.test(b0.id)) {
    const expected = await b0.file().catch(() => null);
    if (/^ue:/.test(b0.id) || expected && fs.existsSync(expected)) return;
  }
  if (a && a.ue) return;
  if (a?.file && !a.note && Object.keys(a.fields || {}).length && (a.kind === 'reg' || fs.existsSync(a.file))) return;
  const tm = (a && a.time) || {};
  if (tm.at && (tm.n || 0) >= 3 && Date.now() - tm.at < 14 * 864e5) return;
  // (los archivos de otros juegos -encontrados o cambiados por Playnido, que también los escribe al dejarlos como estaban-: no son de este)
  const others = [...Object.entries(st.games).filter(([k]) => k !== key).map(([, x]) => x && ((x.cfgAuto && x.cfgAuto.file) || (x.genOff && x.genOff.file))),
    ...Object.entries(st.gcfg).filter(([k]) => k !== key).map(([, x]) => x && x.file)].filter(Boolean);
  const r = await cfgfind.byTime({ title: g.title, exes: await exesFor(g, s.tech), t0, t1, dir: gameDir(g), store: g.store, id: g.id, skip: [deps.dir], skipFiles: others, enc: true });
  // (12-12-2026: solo los que tienen algo que ver con el juego; los de otros programas que escribían mientras tanto, al registro y nada más)
  if (r && r.none) log(`${g.title}: en la partida se han escrito ajustes de otro programa (${(r.other || []).map(homeOut).join(', ')}): no tienen nada que ver con el juego y no se tocan`);
  if (r && !r.none) { await autoSet(g, r, 'por lo escrito en la partida', b0 && !/^unity:/.test(b0.id) ? 'alternate' : 'time'); return; }
  const n = (tm.n || 0) + 1;
  s.cfgAuto = Object.assign({}, a && a.none ? a : { none: true, at: Date.now(), v: cfgfind.VER || 1 }, { time: { at: Date.now(), n } }); save();
  log(`${g.title}: tampoco se han encontrado sus ajustes en lo escrito durante la partida${n >= 3 ? ': no se vuelven a buscar en dos semanas' : ''}`);
}
// ---------- con el juego cerrado: sus ajustes, listos para la próxima vez ----------
// (12-12-2026, el usuario: «Sigue sin cambiar los settings de los juegos») lo del driver y la generación solo se pueden poner al abrir el juego desde
// Playnido, pero sus ajustes están en su archivo: se dejan escritos al cerrarlo, con lo aprendido en la partida, y valen también abriéndolo desde
// Steam, Epic o un acceso directo. Así, además: en la primera partida de un juego -su archivo aún no existía-, desde la segunda ya están; los que
// los reescriben al cerrarse los vuelven a tener; y los que estaban abiertos al darle a Jugar, también.
// outPlan: fuera de Playnido no hay Smooth Motion, AFMF ni el VSync del driver: el límite del juego, en el objetivo y no en la mitad (al
// abrirlo desde Playnido vuelve a la base), y el VSync como lo tenga
function outPlan(p) {
  const absent = !!DRV_FG[p.pick.fg] || (p.pick.fg === 'os' && !p.osInst);
  // Sin el perfil del controlador solo se retira la sincronización si hay
  // un límite propio del juego o se activa su generación nativa.
  if (!absent) return {...p,vsOff:p.vsOff && !!(p.gLim || p.pick.fg)};
  const full = Math.max(p.slow ? p.floor : 0,Math.round(p.lock ? Math.min(p.T,p.lock) : p.T));
  return {...p,vsOff:false,pick:{...p.pick,fg:null,mult:1,out:Math.min(p.T,p.pick.base)},
    gLim:p.gLim ? full : 0,dynamicTarget:p.dynamicTarget ? full : 0};
}
const closedPlan = g => outPlan(planForPlay(g,{...launchOptions(g),noDriver:true,noExternal:!optiscaler.installed(g.key)}));
function launchPending(key) {
  return preparing.has(key) || !!st.journal[key] && Date.now() - (lastLaunch.get(key) || 0) < 180000;
}

// Una búsqueda de fondo a la vez. Solo se serializa con los lanzamientos
// el paso de escritura. Cerrar la ficha no descarta el objetivo.
const targetJobs = new Map();
let background = Promise.resolve();
function cancelTarget(key) {
  const job = targetJobs.get(key);
  if (!job) return;
  targetJobs.delete(key);
  clearTimeout(job.timer);
  job.resolve(null);
}
function cancelTargets() {
  for (const key of targetJobs.keys()) cancelTarget(key);
}
function queueTarget(key, explicit = false, probe = null) {
  cancelTarget(key);
  const g = deps.game(key);
  if (!g || !foWants(g,cfg())) return;
  const s = gst(key);
  if (s.cfgAuto?.none) s.cfgAuto.v = 0;
  if (deps.running().includes(key)) {
    s.targetOnClose = true;
    save(true);
    return liveTarget(key).catch(e => deps.log(e));
  }
  if (launchPending(key)) {
    s.targetOnClose = true;
    save(true);
    return;
  }
  const job = {explicit};
  job.done = new Promise(resolve => { job.resolve = resolve; });
  targetJobs.set(key,job);
  const current = () => targetJobs.get(key) === job;
  job.start = () => {
    if (!current() || job.started) return;
    job.started = true;
    clearTimeout(job.timer);
    const execute = async () => {
      if (!current() || job.active) return;
      job.active = true;
      try {
        if (probe && !job.explicit && !await probe(g,gameDir(g)) && !job.explicit) {
          job.resolve(null);
          return;
        }
        if (!current()) return;
        const r = await prepare(key,current,!!probe && !job.explicit);
        if (!current()) return;
        const c = compOf(g);
        const k = c.v || c.ac ? 'comp' : deps.running().includes(key) ? 'busy' :
          cfgWhat(g,s,closedPlan(g),null,r);
        job.resolve({k, n:Object.keys(r?.set || {}).length + Object.keys(r?.eng?.set || {}).length});
      } catch (e) {
        deps.log(e);
        job.resolve({k:'write',n:0});
      } finally {
        if (current()) targetJobs.delete(key);
      }
    };
    // La ficha abierta puede investigar su archivo sin esperar a todas
    // las búsquedas del objetivo general. Las escrituras pasan por one().
    job.execute = execute;
    if (job.explicit) execute().catch(e => deps.log(e));
    else background = background.then(execute).catch(e => deps.log(e));
  };
  job.timer = setTimeout(job.start,350);
  job.timer.unref?.();
}
function syncTargets(before, after, screen, focus) {
  load();
  const running = new Set(deps.running());
  const general = !before.on || targetOf(before,screen) !== targetOf(after,screen) ||
    resOf(before,screen) !== resOf(after,screen) || before.fg !== after.fg || before.os !== after.os;
  if (!general && !focus) return;
  const installed = general ? (deps.installed?.() || []).filter(g => g?.key && g.installed!==false && foWants(g,after)) : [];
  const native = new Set(installed.filter(g=>gamecfg.known(g,[g.launch?.exe].filter(Boolean))).map(g=>g.key));
  const eligible = new Set(installed.map(g=>g.key));
  const probe = cfgfind.installedProbe();
  const keys = new Set([focus,...running,...Object.keys(st.gcfg),...Object.keys(after.games),...native,...Object.keys(st.games),...eligible]);
  // La biblioteca completa también contiene títulos no instalados. Los que
  // aún no se han inspeccionado se preparan en su primer inicio.
  for (const key of keys) {
    if (!key) continue;
    const gs = after.games[key], s = st.games[key];
    const unseen = key!==focus && !gs && !s?.cfgAuto && !s?.profileFile && !s?.cfgSeen && !s?.last && !st.gcfg[key] && !running.has(key) && !native.has(key);
    if (unseen && !eligible.has(key)) continue;
    if (key !== focus && !running.has(key) && deps.game(key)?.installed === false) continue;
    if (key === focus || !before.on || targetOf(before,screen,gs) !== targetOf(after,screen,gs) ||
        resOf(before,screen,gs) !== resOf(after,screen,gs) || before.fg !== after.fg || before.os !== after.os)
      queueTarget(key,key === focus,unseen ? probe : null);
  }
}
async function prepare(key,current,localOnly=false) {
  const g = deps.game(key); load();
  if (!g || deps.running().includes(key) || launchPending(key) || !foWants(g, cfg())) return null;
  const competitive = compOf(g);
  if (competitive.v || competitive.ac) return null;
  // Documentos y AppData siguen disponibles aunque la tienda no dé la carpeta.
  const s = gst(key); await caps().catch(() => null);
  const stale = () => (current && !current()) || deps.running().includes(key) || launchPending(key) || !foWants(g,cfg());
  const tt = await tech(g), exes = await exesFor(g, tt);
  if (stale()) return null;
  await Promise.all([localOnly ? null : Promise.race([steamInfo(g), sleep(2500)]).catch(() => {}), cfgLocate(g,tt,exes,CFG_FIRST,localOnly)]);
  const commit = async () => {
    if (stale() || compOf(g).v || compOf(g).ac) return null;
    if (s.qRoom === 0) await qRoomNow(key);
    const gd = gcOf(g, exes, s), p = closedPlan(g), r = gd ? await gameCfgApply(g, gd, p, { prep: true }) : null;
    if (!notGame(g)) { const t = cfgSay(g, s, p, gd, r); log(`${g.title}: ${/^cambiados/.test(t) ? 'sus ajustes quedan preparados con el juego cerrado (valen también abriéndolo desde su tienda)' : 'sus ajustes al cerrarlo'}: ${t}`); }
    return r;
  };
  return current ? one(commit) : commit();
}
// (12-12-2026, el usuario: «en el otro PC siguen sin cambiarse») por cada intento, qué ha pasado en una palabra -cfgWhat, para la ficha- y en una frase
// -cfgSay, para el registro-. Antes se salía sin decir nada y no había forma de saber por qué
function cfgWhat(g, s, p, gd, r) {
  if (r?.busy || r?.eng?.busy) return 'busy';
  const error = r?.err || r?.eng?.err;
  if (error) return ['changed','perm','verify'].includes(error) ? error : 'write';
  if (r && (r.bad || []).length) return 'verify';
  if (r && r.none) return 'nuevo';
  const n = r ? Object.keys(r.set || {}).length + Object.keys((r.eng && r.eng.set) || {}).length : 0;
  if (n) return 'done';
  const v = cfgView(g, s, p), k = v ? v.st : 'no';
  if (k === 'ok' && !(v.rows || []).some(x => x.s === 'ok')) return 'nada';
  return k === 'mirar' ? 'no' : k === 'err' ? 'write' : k;
}
const CFG_SAY = { changed:'el archivo ha cambiado antes de guardarlo', done: 'cambiados', busy: 'sin cambiar: está abierto', perm: 'sin cambiar: ' + 'Windows no deja escribir en esa carpeta (protegida o bloqueada por el antivirus)', verify: 'escritos, pero al leerlos otra vez no estaban', write: 'sin cambiar: no se ha podido escribir',
  nuevo: 'sin cambiar: el juego aún no los ha guardado en este PC', no: 'sin cambiar: no se ha encontrado dónde los guarda', ro: 'sin cambiar: se sabe dónde están, pero no se pueden cambiar desde fuera', bin: 'sin cambiar: los guarda en un archivo binario o cifrado',
  sin: 'sin cambiar: no tienen nada que se sepa cambiar', deaf: 'sin cambiar: el juego no hace caso de su archivo', comp: 'sin cambiar la calidad: es competitivo o lleva antitrampas', ok: 'ya estaban puestos', nada: 'sin cambios adicionales' };
function cfgSay(g, s, p, gd, r) {
  const k = cfgWhat(g, s, p, gd, r), gp = (st.caps && st.caps.gpu) || {}, f = (r && r.file) || (s.cfgErr && s.cfgErr.file) || (s.cfgAuto && s.cfgAuto.file) || null;
  return `${CFG_SAY[k] || k}${f ? ' (' + homeOut(f) + ')' : ''} · ${gp.name || 'gráfica sin detectar'}, objetivo ${p.T} a ${p.H}p, plan ${p.pick.key} (${p.src}) con ${Math.round(p.pick.out || 0)} FPS calculados, calidad −${p.qDrop || 0}${s.noMeas ? ', sin poder medir los FPS' : ''}`;
}
// El botón «Cambiar ajustes ahora» de su ficha: con el juego cerrado, busca sus ajustes sin prisa, los cambia, los vuelve a leer y dice qué ha pasado.
// Lo pide el usuario: lo dado por perdido se prueba otra vez y, aunque el cálculo diga que ya llega, baja al menos un nivel -salvo que lo medido en sus
// partidas diga que llega de verdad o que lo que frena es el procesador-. En los competitivos y con antitrampas, nada
async function cfgNow(key,retry = false) {
  const g = deps.game(key); if (!g) return { k: 'no', n: 0 };
  load();
  const end = (k, txt) => { log(`${g.title}: «Cambiar ajustes ahora»: ${txt || CFG_SAY[k] || k}`); return { k, n: 0 }; };
  if (notGame(g)) return end('no', 'es un programa, no un juego');
  if (!foWants(g, cfg())) return end('off', 'sin cambiar: FPS objetivo está apagado o este juego no lo usa');
  if (deps.running().includes(key)) return end('busy');
  const noDir = !gameDir(g) || !fs.existsSync(gameDir(g));   // (14-12-2026: sin su carpeta, sus ajustes igual, por su nombre)
  return one(async () => {
    const s = gst(key); await caps().catch(() => null);
    const tt = noDir ? null : await tech(g), exes = noDir ? [] : await exesFor(g, tt);
    await Promise.race([steamInfo(g), sleep(4000)]).catch(() => {});
    const c = compOf(g); if (c.v || c.ac || s.tech?.ac?.length) return end('comp');
    if (deps.running().includes(key) || launchPending(key)) return end('busy');
    if (retry && s.genOff) {
      delete s.genOff; delete s.genQuick;
      save(true);
    }
    for (const k of ['cfgDead', 'cfgLost', 'cfgErr', 'qBad', 'cpuQBad']) delete s[k];
    if (s.cfgAuto && s.cfgAuto.src !== 'selected') s.cfgAuto.v = 0;
    await cfgLocate(g, tt, exes, CFG_NOW);
    if (deps.running().includes(key) || launchPending(key)) return end('busy');
    if (s.qRoom === 0) await qRoomNow(key);
    const gd = gcOf(g, exes, s); let p = closedPlan(g);
    const m = s.meas && s.meas[p.pick.key], fine = !!(m && m.sig === p.sig && !m.rough && m.reached >= OK_MOST);
    if (gd && p.gcQ && s.qRoom !== 0 && !p.qDrop && !p.qUp && !p.cpuLim && !(p.cpuEstimate && p.pick.raw >= p.cpuEstimate) && !s.gpuTrial && !fine && !(m?.sig === p.sig && m.gpu >= 5 && m.gpu < 80)) { s.q = { drop: 1, sig: p.qSig, at: Date.now(), ask: true }; p = closedPlan(g); }
    const r = gd ? await gameCfgApply(g, gd, p, { prep: true }) : null, k = cfgWhat(g, s, p, gd, r);
    save(true);
    log(`${g.title}: «Cambiar ajustes ahora»: ${cfgSay(g, s, p, gd, r)}`);
    diagCfg(g, p, tt, gd, r, '«Cambiar ajustes ahora»' + (noDir ? ' (sin su carpeta)' : ''));
    return { k, n: r ? Object.keys(r.set || {}).length + Object.keys((r.eng && r.eng.set) || {}).length : 0 };
  });
}
// (lo de después de cerrarse: unos segundos para que el juego, Steam y lib/sinbordes.js acaben de escribir lo suyo; y entonces lo que ha quedado, lo que
// se aprende de ello y lo de la próxima vez. ms: lo que ha durado abierto -si se ha cerrado enseguida, no se toca nada-)
const CLOSE_WAIT = 6500;
async function afterClose(key, from, to, ms) {
  const g = deps.game(key); if (!g || deps.running().includes(key)) return null;
  if (ms >= 20e3 && foWants(g, cfg())) await cfgByTime(key, from, to);
  return one(async () => {
    if (deps.running().includes(key)) return null;
    await cfgCheck(key, 'cierre');
    const s = gst(key), requested = !!s.targetOnClose;
    const firstSave = !st.gcfg[key] && !s.genOff && (s.cfgAuto?.none || s.cfgMiss || s.controls?.missing);
    if (firstSave && s.cfgAuto?.none) s.cfgAuto.v = 0;
    if (requested) { delete s.targetOnClose; save(); }
    return (requested || firstSave || ms >= GEN_QUICK) && foWants(g, cfg()) ? prepare(key) : null;
  });
}
// Un juego que se ve abierto sin haber pasado por Playnido (o que ya estaba abierto al arrancarlo): al registro, con lo que tiene puesto; en AMD e
// Intel, el límite ya -el limitador global vale con el juego abierto-; lo demás, al cerrarlo (afterClose)
const lastLaunch = new Map();
const qWhy = w => ['q','rt','effect'].includes(w);
async function outside(key) {
  const g = deps.game(key), c = cfg(); if (!g || !foWants(g, c)) return null;
  const s = gst(key), mine = Date.now() - (lastLaunch.get(key) || 0) < 10 * 60e3;
  await caps().catch(() => null); await tech(g).catch(() => null);
  const p = closedPlan(g), rows = await cfgRows(key).catch(() => []);
  // (lo que de verdad tiene en su archivo esta partida: si la calidad no está bajada ahí, no cuenta como bajada -learn-)
  if (p.cpuDrop && !rows.some(r => r.w === 'qCpu' && r.s === 'ok')) p.cpuDrop = 0;
  if (p.qDrop > 0 && !rows.some(r => qWhy(r.w) && r.s === 'ok')) p.qDrop = 0;
  if (p.qUp > 0 && !rows.some(r => r.w === 'qPlus' && r.s === 'ok')) p.qUp = 0;
  s.outAt = Date.now(); save();
  log(`${g.title}: ${mine ? 'se ha abierto sin que Playnido llegara a ponerle nada' : 'abierto fuera de Playnido (desde su tienda, su lanzador o ya lo estaba)'}: el driver y la generación de fotogramas solo se ponen abriéndolo desde Playnido. Sus ajustes: ${rows.length ? rowsTxt(rows) : 'nada puesto aún'}. Al cerrarlo quedan preparados para la próxima vez`);
  if (p.capBy === 'perf' && p.T > 0 && !st.journal[key] && deps.running().includes(key)) {
    const cap = Math.round(p.lock ? Math.min(p.T, p.lock) : p.T), n = Math.max(cap, p.slow ? p.floor : 0);
    st.journal[key] = { at: Date.now(), title: g.title, out: true, capPerf: n, did: [{ k: 'cap', n }], todo: [], plan: { T: p.T, H: p.H, pick: { key: 'none', mode: 'native', fg: null, mult: 1, base: 0, out: 0 }, cap: n, capBy: 'perf', up: null, sig: '', src: p.src, out: true } };
    save(true);
    try { await deps.perf.reapply(); } catch (e) { deps.log(e); }
  }
  return p;
}
// (12-12-2026: de DARK SOULS III se había cogido el archivo de la capturadora -ConsoleEnhancer\settings\consoleenhancer.ini-, escrito mientras se
// jugaba) lo encontrado por fecha que no tiene nada que ver con el juego (cfgfind.belongs), fuera; y si se llegó a cambiar, como estaba. Al arrancar
async function cleanAuto() {
  load();
  for (const [key, s] of Object.entries(st.games)) {
    const a = s && s.cfgAuto, f = (a && !a.ue && a.src === 'time' && a.file) || (s && s.genOff && s.genOff.file) || null;
    if (!f) continue;
    const g = deps.game(key); if (!g) continue;   // (sin el juego en la biblioteca no se sabe su nombre: cuando esté)
    if (/^HK/i.test(f)) continue;   // (del registro)
    // (belongs: también lo que dicen su tienda, su motor y su estudio -la carpeta puede no llamarse como el juego-. Si no se puede saber, se queda)
    let own = true;
    try { own = await cfgfind.belongs(g, { exes: await exesFor(g, s.tech), dir: gameDir(g) }, f); } catch (e) { deps.log(e); }
    if (own) continue;
    const rec = st.gcfg[key], same = rec && String(rec.file).toLowerCase() === String(f).toLowerCase();
    if (same && (deps.running().includes(key) || !(await one(() => gcfgUndo(key, 'eran los ajustes de otro programa'))))) continue;
    if (a && a.file === f) delete s.cfgAuto;
    if (s.genOff && s.genOff.file === f) delete s.genOff;
    if (s.upLearn && String(s.upLearn.file).toLowerCase() === String(f).toLowerCase()) { delete s.upLearn; delete s.upAsk; }
    delete s.qRoom; save(true);
    log(`${g.title}: los ajustes apuntados eran de otro programa (${homeOut(f)}): fuera; no se usan`);
  }
}
// (los ajustes del juego como estaban -solo eso, OptiScaler no-)
async function gcfgUndo(key, why) {
  const rec = st.gcfg[key]; if (!rec) return true;
  const title = (deps.game(key) || {}).title || key;
  const r = await gcfgRestore(rec);
  if (r.ok) { delete st.gcfg[key]; save(true); log(`${title}: sus ajustes, como estaban (${why})${r.left && r.left.length ? '; cambiados después en el juego, se dejan: ' + r.left.map(kName).join(', ') : ''}`); }
  else log(`${title}: no se han podido dejar sus ajustes como estaban (${why}): ${r.err || ''}`);
  return !!r.ok;
}
// (4. seguridad: un juego que se cierra antes de GEN_QUICK dos veces seguidas con algo genérico puesto -claves que no se conocían-: fuera
// y ese juego se queda sin lo genérico. ms: lo que ha durado abierto)
async function genCheck(key, ms) {
  const s = gst(key), rec = st.gcfg[key];
  const gen = !!(rec && (/^auto:/.test(rec.id) || (rec.sets || []).some(x => String(x.k).includes('|'))));
  if (!gen || ms >= GEN_QUICK) { if (s.genQuick) { delete s.genQuick; save(); } return; }
  s.genQuick = (s.genQuick || 0) + 1; save();
  if (s.genQuick < 2) return;
  delete s.genQuick; s.genOff = { at: Date.now(), file: rec.file };
  log(`${(deps.game(key) || {}).title || key}: se ha cerrado dos veces seguidas en menos de ${GEN_QUICK / 1000} s con sus ajustes cambiados sin conocer el juego: se dejan como estaban y no se vuelven a tocar`);
  await gcfgUndo(key, 'se cerraba enseguida');
}
// (12-12-2026, el usuario: «en Crimson Desert cuando pongo tu OptiScaler crashea al iniciar el juego») un juego que se cierra de golpe al abrirlo con
// el OptiScaler de Playnido: fuera ya, los archivos del juego como estaban, apuntado (osBad: no se vuelve a poner solo nunca) y avisado.
//  - Se sabe que ha sido un fallo por el registro de eventos de Windows («Application Error», 1000: el .exe, la DLL y el código). Con él, a la primera.
//  - Sin él -Windows no siempre lo apunta, y puede haberlo cerrado el usuario-: dos veces seguidas en menos de OS_NOEV.
//  - Si ya se ha jugado OS_PROOF con esta versión de OptiScaler (osOk), funciona: un fallo suelto es del juego; solo con dos seguidos y apuntados.
// ms: lo que ha durado abierto; la: desde cuándo mirar el registro
const OS_PROOF = 180e3, OS_QUICK = 90e3, OS_NOEV = 45e3, OS_SEEN = 120e3;
function crashEvent(names, since) {
  return new Promise(res => {
    if (!names.length) return res(null);
    const ps = `$e = Get-WinEvent -FilterHashtable @{LogName='Application';ProviderName='Application Error';Id=1000;StartTime=[DateTimeOffset]::FromUnixTimeMilliseconds(${Math.floor(since)}).LocalDateTime} -MaxEvents 20 -ErrorAction SilentlyContinue; if (!$e) { 'none' } else { $e | ForEach-Object { $p = $_.Properties; "$($p[0].Value)|$($p[3].Value)|$($p[6].Value)" } }`;
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 20000 }, (e, out) => {
      for (const l of String(out || '').split(/\r?\n/)) {
        const [a, m, c] = l.trim().split('|');
        if (a && names.includes(a.toLowerCase())) return res({ app: a, mod: m || '', code: c || '' });
      }
      res(null);
    });
  });
}
const exeNames = async (g, s) => (await exesFor(g, s.tech)).map(p => path.basename(p).toLowerCase());
async function osCheck(key, ms, la) {
  const g = deps.game(key); if (!g || !optiscaler.ENABLED || !optiscaler.installed(key)) return null;
  const s = gst(key), proven = !!(s.osOk && s.osOk.v === optiscaler.VERSION);
  if (ms >= OS_PROOF) { delete s.osQuick; if (!proven) s.osOk = { at: Date.now(), v: optiscaler.VERSION }; save(); return 'ok'; }
  if (ms >= OS_QUICK) { if (s.osQuick) { delete s.osQuick; save(); } return null; }
  // (Windows tarda un momento en apuntarlo)
  const names = await exeNames(g, s);
  let ev = await crashEvent(names, la);
  if (!ev) { await sleep(2500); ev = await crashEvent(names, la); }
  if (!ev && (proven || ms >= OS_NOEV)) return null;
  s.osQuick = (s.osQuick || 0) + 1; save();
  if ((!ev || proven) && s.osQuick < 2) { log(`${g.title}: se ha cerrado a los ${Math.round(ms / 1000)} s de abrirse con OptiScaler${ev ? ` (${ev.mod} ${ev.code})` : ', sin fallo apuntado por Windows'}: si vuelve a pasar, se quita`); return 'quick'; }
  return osBadSet(g, s, ev, ms);
}
// (no se ha llegado a ver abierto -se cierra en un segundo-: solo con el fallo apuntado por Windows; si no, puede estar aún en su lanzador)
const osSeen = new Map();
async function osNever(key, at) {
  const g = deps.game(key); if (!g || (osSeen.get(key) || 0) >= at || deps.running().includes(key) || !optiscaler.ENABLED || !optiscaler.installed(key)) return null;
  const s = gst(key), ev = await crashEvent(await exeNames(g, s), at);
  return ev && !(s.osOk && s.osOk.v === optiscaler.VERSION) ? osBadSet(g, s, ev, 0) : null;
}
async function osBadSet(g, s, ev, ms) {
  const r = await one(() => optiscaler.remove({ key: g.key })).catch(e => ({ error: 'copy', msg: e.message }));
  const bad = !!(r && r.error);
  // (si no se ha podido quitar ahora -un archivo en uso-, queda apuntado igual y se quita antes de abrirlo la próxima vez: plan, osDel)
  s.osBad = { at: Date.now(), why: ev ? 'crash' : 'quick', mod: ev ? ev.mod : '', code: ev ? ev.code : '', v: optiscaler.VERSION };
  delete s.osQuick; delete s.osOk; delete s.tech; delete s.step; delete s.stepSig; save(true);
  log(`${g.title}: se cierra al abrirlo con OptiScaler ${optiscaler.VERSION}${ev ? ` (fallo en ${ev.mod}, ${ev.code})` : ' (dos veces seguidas)'}${ms ? ` a los ${Math.round(ms / 1000)} s` : ''}: ${bad ? 'no se ha podido quitar aún (' + r.error + '): antes de abrirlo la próxima vez' : 'quitado, los archivos del juego como estaban'}; no se vuelve a poner en este juego`);
  try { if (deps.send) deps.send('foNote', { k: 'osCrash', key: g.key, title: g.title, left: bad }); } catch {}
  return 'bad';
}
const CFG_ERR = { changed:'ha cambiado antes de guardarlo', perm: 'Windows no deja escribir en esa carpeta: protegida, de solo lectura o el antivirus', write: 'no se puede escribir', verify: 'escrito, pero al leerlo otra vez no estaba', format: 'el archivo no tiene la forma esperada', nofile: 'no está', prev: 'lo puesto antes en otro archivo no se ha podido quitar' };
// Los ajustes del propio juego (lib/gamecfg.js), antes de abrirlo: su escalado y, si está en ventana, pantalla completa sin bordes. did: lo
// que queda puesto por Playnido (dlss, up, fs); vals: lo que tenía (para el registro)
// prep: con el juego cerrado, para la próxima vez (prepare)
async function gameCfgApply(g, gd, p, opt) {
  if (p.windowFx) return null;
  const s = gst(g.key);
  const available = opt?.available || {...launchOptions(g)};
  if (opt?.prep) Object.assign(available,{noDriver:true,noExternal:!optiscaler.installed(g.key)});
  let r, pending = null, upMiss = null;
  // Cada vuelta descarta una capacidad distinta. Nunca reintentar un archivo
  // que se haya bloqueado, cambiado o abierto mientras se calculaba el plan.
  for (let pass = 0; pass < 3; pass++) {
    r = await gameCfgRun(g,gd,p,opt || {});
    const blocked = r?.err || r?.busy || r?.none;
    const missFg = nativeFg(p.pick.fg) && r?.fgSet !== true;
    const missUp = !p.pendingUp && p.gcUp && (r?.upOk === false || r?.modeOk === false);
    if (!blocked && !missFg && !missUp) break;
    if (missFg) {
      pending = p.pick.fg;
      available.noNativeFg = true;
      if (blocked || r?.bad?.length) available.fgUnknown = true;
    }
    if (missUp) {
      upMiss = {name:p.upName,mode:upModeOf(p),techOk:r.upOk === true};
      available.noUp = true;
      if (p.up === 'os') available.noExternal = true;
    }
    if (blocked) {
      available.noConfig = true;
      if (p.pick.fg === 'os') available.noExternal = true;
    }
    const fallback = plan(g,available);
    Object.assign(p,opt?.prep ? outPlan(fallback) : fallback);
    if (pending && p.pick.fg) pending=null;
    if (pending) {
      p.pendingFg = pending;
      p.hints = p.hints.filter(h => h !== 'fgSlow');
    }
    if (blocked) break;
  }
  if (pending) s.pendingFg = pending;
  else if (r?.fgSet || p.pick.fg) delete s.pendingFg;
  if (upMiss && !p.todo.some(x => x.k === 'up') && !['res','dyn'].includes(p.up))
    p.todo.push({k:'up',...upMiss});
  const e = r && (r.err || r.eng?.err || (r.busy || r.eng?.busy ? 'busy' : r.none ? 'none' : (r.bad || []).length ? 'part' : null));
  if (p.cpuDrop && p.cpuLim && r && (r.did || []).includes('qCpu') && (!s.cpuQ || s.cpuQ.sig !== p.qSig)) {
    s.cpuQ = { sig: p.qSig, n: p.cpuDrop, base0: p.cpuLim, at: Date.now() };
  }
  // (cfgErr: lo que ha fallado, para la ficha)
  if (e) s.cfgErr = { e, at: Date.now(), file: r.file || null, bad: r.bad && r.bad.length ? r.bad : undefined }; else delete s.cfgErr;
  if (r && !e) s.cfgSeen = { at: Date.now(), file: r.file };
  if (st.gcfg[g.key] && r && !r.err && !r.busy) { const rows = await cfgRows(g.key); if (rows.length) s.cfgRes = { at: Date.now(), when: 'escrito', file: st.gcfg[g.key].file, file2: st.gcfg[g.key].eng ? st.gcfg[g.key].eng.file : null, rows: rows.slice(0, 40) }; else delete s.cfgRes; }
  save();
  return r;
}
// (13-12-2026: subir la calidad -qUp- solo en un archivo que se puede escribir tal cual: uno de solo lectura lo ha dejado así el usuario o el juego)
function dsrPick(d, load) {
  const [w, h, hz] = d.cur || [], ar = w / h;
  if (!(w > 0 && h > 0)) return null;
  const up = (d.modes || []).filter(m => Array.isArray(m) && m[0] > w && m[0] <= w * 1.5 + 1 && Math.abs(m[0] / m[1] - ar) < 0.01 && Math.abs((m[2] || 0) - hz) <= 1).sort((a, b) => a[0] - b[0]);
  if (load == null) return up[0] || null;
  const choices = up.map(mode=>({mode,cost:Math.pow(mode[0]*mode[1]/(w*h),K)}));
  return model.gpuUpgrade(load,choices)?.mode || null;
}
async function canWrite(f) { try { if (!f || /^(HKCU|HKLM|HKEY_)/i.test(f)) return !!f; await fs.promises.access(f, fs.constants.W_OK); return true; } catch { return false; } }
async function gameCfgRun(g, gd, p, opt) {
  const gpu = (st.caps && st.caps.gpu) || {};
  let prev = st.gcfg[g.key] || null;
  // (las que el juego no lee y ha dejado él como estaban: ya no son de Playnido)
  if (prev) { const D = new Set(deadOf(gst(g.key))); if (D.size) for (const r of [prev, prev.eng]) if (r && r.sets) r.sets = r.sets.filter(x => !(x.b && D.has(x.k))); }
  // (12-12-2026: lo aprendido de lo que el usuario eligió en el menú del juego -upLearn-: sus claves también se leen; solo del mismo archivo)
  const sg0 = gst(g.key), t0 = sg0.tech || {}, ls0 = gd.fmt !== 'reg' && !p.comp?.v && !p.comp?.ac ? learnSets(sg0, p, t0, upWantOf(p, t0)) : [];
  // (12-12-2026: el modo y la generación que ya pone la tabla -gd.mode, gd.fg- no se ponen además con lo aprendido de antes: sería la misma clave con
  // dos valores)
  for (let i = ls0.length - 1; i >= 0; i--) if ([gd.mode, gd.fg].some(d => d && d.key === kName(ls0[i].k))) ls0.splice(i, 1);
  if (ls0.length) gd = Object.assign({}, gd, { learn: ls0 });
  let cur = await gamecfg.read(gd);
  if (cur.none) return { none: true, file: cur.file };
  if (gd.id === 'witcher3') gd = {...gd,file:async () => cur.file};
  const ls = ls0.length && sg0.upLearn && String(sg0.upLearn.file).toLowerCase() === String(cur.file).toLowerCase() ? ls0 : [];
  // (lo aprendido que ya no está en el archivo -otra versión del juego, otros ajustes-: se olvida, y se vuelve a pedir una vez)
  if (ls.some(x => cur.vals[x.k] == null)) {
    log(`${g.title}: lo aprendido de su menú ya no está en sus ajustes (${ls.filter(x => cur.vals[x.k] == null).map(x => cfgfind.bare(x.k)).join(', ')}): se vuelve a aprender`);
    delete sg0.upLearn; delete sg0.upAsk; save();
  }
  // (12-12-2026: lo puesto antes en otro archivo -otro perfil del juego, otro sitio encontrado por lib/cfgfind.js-: como estaba, antes de
  // tocar el de ahora; si no, se perdería lo apuntado y se quedaría cambiado para siempre)
  if (prev?.file && (String(prev.file).toLowerCase() !== String(cur.file).toLowerCase() ||
      (gd.id === 'witcher3' && prev.eng && !gd.second))) {
    await gcfgUndo(g.key, 'otro archivo');
    prev = st.gcfg[g.key] || null;
    if (prev) return { vals: cur.vals, err: 'prev', upOk: false };
    cur = await gamecfg.read(gd);
    if (cur.none) return {none:true,file:cur.file};
  }
  // (la pantalla que el usuario cambió después en el menú del juego es suya: no se vuelve a tocar)
  const userFs = !!(prev && gd.fs && (prev.sets || []).some(x => x.k === gd.fs.key && !gamecfg.same(cur.vals[x.k], x.v) && !(prev.pend && gamecfg.same(cur.vals[x.k], x.prev))));
  // (upWant: el escalado que tiene que quedar puesto en el juego -los que no están en la tabla, lib/gamecfg.js «auto»-: DLSS con el del driver;
  // el del juego que va con esta gráfica; con OptiScaler, uno del que pueda sacar la imagen. limT: el límite del propio juego -plan, gLim-)
  const t = t0, upWant = p.pendingUp ? null : upWantOf(p, t);
  // (rtOff / texLow: el trazado de rayos fuera y las texturas en Alto -plan-)
  // (12-12-2026: upMode, el modo del escalado por su nombre; fgOn / fgName, la generación del propio juego; learn, lo aprendido de su menú)
  const o = { optiScaler:p.up === 'os', vendor: gpu.vendor, rtx: /^rtx/.test(gpu.fam || ''), up: !!p.up && !p.pendingUp && !['res','dyn'].includes(p.up), fg: fgOnOf(p, t) === true, fs: !userFs, qDrop: p.qDrop || 0, cpuDrop: p.cpuDrop || 0, qUp: p.qDrop || !(await canWrite(cur.file)) ? 0 : p.qUp || 0, T: p.T, vsOff: !!p.vsOff, resPct: p.resPct || 0, prev, upWant, limT: p.gLim || 0,
    // (mode: el modo del paso elegido, en los de la tabla con d.mode -también con DLSS del driver u OptiScaler-; fg / fgOff: su generación, con d.fg)
    raiseScale:p.up==='res' && p.src==='learn' && !p.comp?.v && !p.comp?.ac,
    size:p.size, dynamicTarget:p.dynamicTarget, mode: p.up && !p.pendingUp && !['res','dyn'].includes(p.up) ? ({ native: 'q', q: 'q', b: 'b', p: 'p', up:'up' })[p.pick.mode] || null : null, fgOff: fgOnOf(p, t) === false,
    rtOff: !!p.rtOff, texLow: !!p.texLow, upMode: p.pendingUp ? null : upModeOf(p), fgOn: fgOnOf(p, t), fgName: p.pick.fg || null, learn: ls.filter(x => cur.vals[x.k] != null) };
  if (gd.id === 'cdesert') gd = {...gd, paAdd:cur.paAdd};
  const { want, why } = gamecfg.wantOf(gd, cur.vals, o);
  if (o.fg && !gamecfg.fgOk(gd,cur.vals,o,want) && !o.learn.some(e => e.role === 'fg'))
    return {fgSet:false,file:cur.file};
  // (upOk: el escalado queda puesto; si no -la clave no está o con un valor que no se conoce: no se toca-, se elige en el menú del juego)
  // (o lo aprendido de su menú lo deja puesto)

  // (12-12-2026: y el modo -solo con el escalado del juego: el driver y OptiScaler ponen el suyo- y su generación; si no, se eligen en su menú)

  // (con el juego abierto no: al salir guardaría lo suyo encima)
  if (Object.keys(want).length && deps.running().includes(g.key)) { log(`${g.title}: ya estaba abierto: sus ajustes se cambian al cerrarlo`); return { vals: cur.vals, busy: true, upOk:false, file: cur.file }; }
  // (12-12-2026: lo que queda de verdad, leído otra vez del archivo -lib/gamecfg.js verify-: act. bad: lo que no ha quedado)
  let act = cur.vals, bad = [];
  if (prev && prev.pend && !Object.keys(want).length) { delete prev.pend; save(); }
  if (Object.keys(want).length) {
    // (nt: lo que se va a escribir, apuntado antes -saveDisk-. Si al final no se puede, vuelve el apunte de antes)
    const nt = async x => { st.gcfg[g.key] = Object.assign({ id: gd.id, file: x.file, sets: x.sets, why: Object.assign({}, prev && prev.why, why), at: Date.now(), pend: 1 }, prev && prev.eng ? { eng: prev.eng } : {}); await saveDisk(); };
    const r = await gamecfg.apply(gd, want, prev, path.join(deps.dir, 'gamecfg', safeKey(g.key)), nt, cur.vals);
    if (r.error && !r.uncertain && (st.gcfg[g.key] || null) !== prev) { if (prev) st.gcfg[g.key] = prev; else delete st.gcfg[g.key]; save(true); }
    if (r.error) { log(`${g.title}: no se han podido cambiar sus ajustes (${CFG_ERR[r.error] || r.error}): ${homeOut(r.file)}`); return { vals: cur.vals, err: r.error, upOk: false, file: r.file }; }
    bad = r.bad || []; { const a2 = await gamecfg.read(gd); act = a2.vals || cur.vals; }
    // (el apunte del Engine.ini -eng, abajo-, se queda)
    const eng0 = st.gcfg[g.key] && st.gcfg[g.key].eng;
    st.gcfg[g.key] = Object.assign({ id: gd.id, file: r.file, sets: r.sets, why: Object.assign({}, prev && prev.why, why), at: Date.now() }, eng0 ? { eng: eng0 } : {}); save(true);
    const cl = await cloudHas(g, r.file);
    log(`${g.title}: en sus ajustes (${homeOut(r.file)}): ${Object.entries(want).map(([k, v]) => kName(k) + ' ' + (cur.vals[k] == null ? '-' : cur.vals[k]) + ' → ' + (bad.includes(k) ? v + ' ✗ (no ha quedado: ' + (act[k] == null ? 'no está' : act[k]) + ')' : v)).join(', ')} · ${bad.length ? 'comprobado: falta algo' : 'comprobado'}${cur.enc && !['bytes', 'reg'].includes(cur.enc) ? ', ' + cur.enc : ''}${cl ? ', guardado en la nube de Steam' : ''}`);
  }
  const now = k => act[k];
  const upOk = !o.up || gamecfg.upOk(gd,act,o,{}) || o.learn.some(x => x.role === 'tech' && gamecfg.same(now(x.k), x.v));
  const modeOk = !o.up || gamecfg.modeOk(gd,act,o,{});
  const learnedFg = o.learn.filter(e => e.role === 'fg');
  const fgSet = o.fg ? gamecfg.fgOk(gd,act,o,{}) ||
    (learnedFg.length > 0 && learnedFg.every(e => gamecfg.same(now(e.k),e.v))) : null;
  if (!upOk) log(`${g.title}: su escalado no se puede poner en sus ajustes (${o.upWant || p.up}): se elige en su menú`);
  else if (!modeOk) log(g.title + ': no se ha podido confirmar el modo de escalado (' + (o.upMode || p.pick.mode) + ')');
  if (fgSet === false) log(`${g.title}: su generación de fotogramas no se puede poner en sus ajustes (${p.pick.fg}): se activa en su menú`);
  // (cuántos niveles más se puede bajar la calidad -o apagar el trazado de rayos-: para learn)
  if (gd.q || gd.q2 || gd.rt || gd.effects) { const sg = gst(g.key); sg.qRoom = gamecfg.qRoom(gd, cur.vals, prev); }
  // (Unreal Engine: su Engine.ini, si trae el trazado de rayos o su límite -lib/gamecfg.js engineOf-)
  // (12-12-2026: y, en las que el juego no hace caso de las suyas -gcOf, cv-, sus variables ahí: cv, con lo que toca -la escala, desde la del
  // usuario-; keep: las que Playnido puso otras veces, para quitarlas. En Unity, gd.second: su nivel de calidad del registro)
  const cv = {}, kept = (((st.gcfg[g.key] || {}).eng || {}).sets || []).map(x => Object.keys(gamecfg.CV).find(f => 'cvar|' + gamecfg.CV[f] === x.k)).filter(Boolean);
  // (res0: sg.ResolutionQuality a 0 -en algunos de Unreal 5-: no se sabe qué es en ese juego y no se toca; la escala, por su Engine.ini)
  const r0 = gd.res && gd.engine === 'ue' ? parseFloat(cur.vals[gd.res.key]) : NaN;
  if (gd.cv?.res && p.resPct > 0 && p.resPct < 100) cv.res = Math.round(Math.min(p.resPct,r0 >= 10 && r0 <= 100 ? r0 : 100));
  if (gd.cv && gd.cv.lim && p.gLim > 0) cv.lim = p.gLim;
  if (gd.cv && gd.cv.vs && p.vsOff) cv.vs = 0;
  const ge = !p.comp?.v && !p.comp?.ac && (gd.engine === 'ue' || gd.second) ? await gamecfg.engineOf(gd, cv.res ? [...kept, 'res'] : kept).catch(() => null) : null;
  const eng = ge ? await engApply(g, gd, ge, cur.file, Object.assign({}, o, { cv })).catch(e => { deps.log(e); return { err: 'write' }; }) : null;
  const rec = st.gcfg[g.key];
  // (gen: queda algo genérico puesto -lo que se deshace si el juego se cierra enseguida, genCheck-; lim: el límite del propio juego, para el
  // registro: su clave, lo que tenía y lo que queda)
  const gen = !!(rec && (/^auto:/.test(rec.id) || (rec.sets || []).some(x => String(x.k).includes('|'))) && (rec.sets || []).some(x => gamecfg.same(now(x.k), x.v) && (/^auto:/.test(rec.id) || String(x.k).includes('|'))));
  const lim = gd.lim ? { k:kName(gd.lim.key), was:cur.vals[gd.lim.key], now:now(gd.lim.key), enabled:!gd.lim.on || gamecfg.auto.boolOn(now(gd.lim.on)) } : null;
  const did = rec ? (rec.sets || []).filter(x => !gamecfg.same(x.prev, x.v) && gamecfg.same(now(x.k), x.v)).map(x => (rec.why || {})[x.k]) : [];
  return { vals: cur.vals, set: want, bad: [...bad, ...((eng && eng.bad) || [])], upOk, modeOk, fgSet, gen, lim, eng, did: [...new Set([...did, ...((eng && eng.did) || [])].filter(Boolean))], file: cur.file, enc: cur.enc };
}
// El Engine.ini de un juego de Unreal Engine (lib/gamecfg.js engineOf: solo lo que ya trae -su trazado de rayos, su t.MaxFPS-). Lo puesto se
// apunta dentro del apunte del juego (st.gcfg[key].eng) y vuelve con él (gcfgRestore)
async function engApply(g, gd, ge, mainFile, o) {
  const rec0 = st.gcfg[g.key] || null, file = await ge.file();
  const prev = rec0 && rec0.eng && String(rec0.eng.file).toLowerCase() === String(file).toLowerCase() ? rec0.eng : null;
  if (rec0?.eng && !prev) {
    const restored = await gamecfg.restore(gamecfg.byId(rec0.eng.id),rec0.eng);
    if (!restored.ok || restored.gone) return {err:'prev'};
    delete rec0.eng;
    save(true);
  }
  if (ge.id === 'witcher3' && o.limT > 0) o = {...o,limT:o.T};
  const cur = await gamecfg.read(ge); if (cur.none) return ge.engine === 'auto' ? {err:'nofile'} : null;
  const { want, why } = gamecfg.wantOf(ge, cur.vals, Object.assign({}, o, { prev, up: false }, ge.engine === 'ue' ? { fs: false, vsOff: false, qDrop: 0, resPct: 0 } : {}));
  const where = ge.engine === 'ue' ? 'su Engine.ini' : ge.fmt === 'reg' ? 'el registro de Windows' : path.basename(file);
  if (ge.q || ge.effects || ge.rt) { const sg = gst(g.key); sg.qRoom = Math.max(sg.qRoom || 0, gamecfg.qRoom(ge, cur.vals, prev)); }
  let act = cur.vals, bad = [];
  if (Object.keys(want).length) {
    if (deps.running().includes(g.key)) return { vals: cur.vals, busy: true };
    const mk = x => Object.assign({ id: ge.id, file: x.file, sets: x.sets, why: Object.assign({}, prev && prev.why, why), at: Date.now() }, x.pend ? { pend: 1 } : {});
    const had = st.gcfg[g.key] || null, e0 = had && had.eng, nt = async x => { const rec = st.gcfg[g.key] || (st.gcfg[g.key] = { id: gd.id, file: mainFile, sets: [], why: {}, at: Date.now() }); rec.eng = mk(Object.assign({ pend: 1 }, x)); await saveDisk(); };
    const r = await gamecfg.apply(ge, want, prev, path.join(deps.dir, 'gamecfg', safeKey(g.key)), nt, cur.vals);
    if (r.error && !r.uncertain && st.gcfg[g.key]) { if (!had) delete st.gcfg[g.key]; else if (e0) had.eng = e0; else delete had.eng; save(true); }
    if (r.error) { log(`${g.title}: no se ha podido cambiar ${where} (${CFG_ERR[r.error] || r.error}): ${homeOut(r.file)}`); return { vals: cur.vals, err: r.error }; }
    const rec = st.gcfg[g.key] || (st.gcfg[g.key] = { id: gd.id, file: mainFile, sets: [], why: {}, at: Date.now() });
    rec.eng = mk(r); save(true);
    bad = r.bad || []; { const a2 = await gamecfg.read(ge); act = a2.vals || cur.vals; }
    log(`${g.title}: en ${where} (${homeOut(r.file)}): ${Object.entries(want).map(([k, v]) => kName(k) + ' ' + (cur.vals[k] == null ? '-' : cur.vals[k]) + ' → ' + (v == null ? '(quitado)' : v) + (bad.includes(k) ? ' ✗ (no ha quedado)' : '')).join(', ')} · ${bad.length ? 'comprobado: falta algo' : 'comprobado'}`);
  }
  const e = (st.gcfg[g.key] || {}).eng, now = k => act[k], lk = ge.lim ? ge.lim.key : ge.cvs && ge.cvs.lim ? 'cvar|' + gamecfg.CV.lim : null;
  const lim = lk ? { k:kName(lk), was:cur.vals[lk], now:now(lk), enabled:!ge.lim?.on || gamecfg.auto.boolOn(now(ge.lim.on)) } : null;
  return { vals: cur.vals, set: want, bad, lim, did: e ? (e.sets || []).filter(x => gamecfg.same(now(x.k), x.v)).map(x => (e.why || {})[x.k]).filter(Boolean) : [] };
}
// (lo puesto en los ajustes de un juego -y en su Engine.ini-, como estaba)
async function gcfgRestore(rec) {
  const r = await gamecfg.restore(gamecfg.byId(rec.id), rec).catch(e => ({ ok: false, err: e.message }));
  if (!rec.eng) return r;
  const r2 = await gamecfg.restore(gamecfg.byId(rec.eng.id), rec.eng).catch(e => ({ ok: false, err: e.message }));
  if (r2.ok && !r2.gone) delete rec.eng;
  return { ok: !!(r.ok && r2.ok), err: r.err || r2.err, left: [...(r.left || []), ...(r2.left || [])], gone: !!(r.gone || r2.gone) };
}
// (lo que FPS objetivo dejó en un juego para todas las partidas -sus ajustes, OptiScaler puesto por él-: como estaba. Al quitar FPS objetivo
// de ese juego o de todos, o con «Dejar el juego como estaba». Con el juego abierto no: al cerrarlo -onRunning-)
async function unsetGame(key, why) {
  load(); guards.delete(key); if (st.games[key]) delete st.games[key].cfgRes;
  if (deps.running().includes(key)) return { ok: false, running: true };
  const title = (st.gcfg[key] && (deps.game(key) || {}).title) || (deps.game(key) || {}).title || key;
  let ok = true;
  const rec = st.gcfg[key];
  if (rec) {
    const r = await gcfgRestore(rec);
    // (su archivo no está -el juego desinstalado, un disco sin conectar-: se queda apuntado. Al volver a instalarlo, la nube de Steam trae los ajustes que
    // había puesto Playnido, y entonces -antes de abrirlo- vuelven los del usuario)
    if (r.ok && r.gone) { if (!rec.gone) { rec.gone = Date.now(); log(`${title}: el archivo de sus ajustes no está: lo que tenías queda apuntado por si vuelve (${why})`); } save(true); }
    else if (r.ok) { delete st.gcfg[key]; save(true); log(`${title}: sus ajustes, como estaban (${why})${r.left && r.left.length ? '; cambiados después en el juego, se dejan: ' + r.left.map(kName).join(', ') : ''}`); }
    else { ok = false; log(`${title}: no se han podido dejar sus ajustes como estaban (${why}): ${r.err || ''}`); }
  }
  if (optiscaler.isAuto(key)) {
    const r = await optiscaler.remove({ key }).catch(e => ({ error: 'copy', msg: e.message }));
    if (r && r.error) { ok = false; log(`${title}: no se ha podido quitar OptiScaler (${why}): ${r.error}`); }
    else { const s = gst(key); delete s.tech; save(); log(`${title}: OptiScaler quitado (${why})`); }
  }
  return { ok };
}
async function unsetAll(why) {
  load();
  const keys = new Set([...Object.keys(st.gcfg), ...(optiscaler.ENABLED ? optiscaler.list().filter(x => x.auto).map(x => x.key) : [])]);
  for (const k of keys) await one(() => unsetGame(k, why)).catch(e => deps.log(e));
}
async function beforeLaunchRun(g, signal) {
  const cancelled = new Promise(resolve=>signal?.addEventListener('abort',()=>resolve(false),{once:true}));
  const c = cfg();
  if (g) lastLaunch.set(g.key, Date.now());
  if (!g) return null;
  const noDir = !gameDir(g) || !fs.existsSync(gameDir(g));
  if (noDir && notGame(g)) return null;
  // Con enlaces de tienda se conservan el cálculo, los ajustes del usuario,
  // el límite temporal y el seguimiento, aunque no se conozca el ejecutable.
  const foOn = foWants(g, c), hdrWant = hdrOf(g, c);
  load();
  // (sin FPS objetivo en este juego: lo que FPS objetivo dejó en él -sus ajustes, OptiScaler- vuelve a como estaba)
  if ((!foOn || c.games[g.key]?.windowFx === 'yes') && (st.gcfg[g.key] || optiscaler.isAuto(g.key))) await unsetGame(g.key, 'off');
  if (!foOn && !manualOf(g.key) && !hdrWant) return null;
  // (si quedaba algo puesto de antes en este juego, fuera primero)
  if (st.journal[g.key] && !(await restore(g.key, 'relaunch')).ok) {
    log(g.title + ': quedan ajustes anteriores por restaurar');
    deps.send?.('launchNote',{key:g.key,note:'foSkipped'});
    return null;
  }
  if (signal?.aborted) return null;
  const t0 = Date.now();
  if (foOn && deps.send) deps.send('launchNote', {key:g.key,note:'fo'});
  const req = foOn ? steamInfo(g).catch(() => null) : null;
  if (foOn && !gst(g.key).cfgAuto && !gamecfg.known(g, []))
    require('./pcgw').get({app:steamId(g) || '',title:g.title},true).catch(() => {});
  const cp = await caps();
  let t = noDir ? {ac:[],exes:[]} : (await tech(g) || {ac:[],exes:[]});
  if (req) await Promise.race([req, sleep(Math.max(0,2500-(Date.now()-t0)))]);
  // (12-12-2026) los ajustes de cualquier juego: dónde están (lib/cfgfind.js), antes del plan. Como mucho CFG_WAIT: el juego se abre igual
  // (12-12-2026: la primera vez que se buscan, hasta CFG_FIRST: en un disco lento 4 s no bastaban y el juego se abría siempre sin ellos)
  const available = launchOptions(g);
  if (foOn) {
    const ms = gst(g.key).cfgAuto || gst(g.key).cfgSeen ? CFG_WAIT : CFG_FIRST, t1 = Date.now();
    const done = await Promise.race([cancelled,exesFor(g,t).then(x => cfgLocate(g,t,x,ms)).then(() => true),
      sleep(ms * Math.min(4,1 + (gst(g.key).cfgLate || 0)) + 6000).then(() => false)]).catch(e => { deps.log(e); return false; });
    if (signal?.aborted) return null;
    if (!done) available.noConfig = true;
    if (!done) log(`${g.title}: buscar sus ajustes tarda más de ${Math.round((Date.now() - t1) / 1000)} s: se abre sin ellos y se cambian al cerrarlo`);
  }
  // (12-12-2026: lo que ha pasado con lo puesto desde la última vez, antes del plan: las claves de las que el juego no hace caso ya no cuentan -gcOf-; si
  // no hace caso de ninguna -cfgLost-, lo que quedara, también en su Engine.ini, como estaba)
  // PCGamingWiki puede haber resuelto el ID de una edición de otra tienda durante la búsqueda.
  if (foOn && !steamId(g) && !gst(g.key).steam && !reqWait.has(requirementId(g)) && requirementId(g))
    await Promise.race([steamInfo(g),sleep(1200)]).catch(()=>null);
  if (foOn && st.gcfg[g.key] && !deps.running().includes(g.key)) await cfgCheck(g.key, 'antes').catch(e => deps.log(e));
  if (foOn && st.gcfg[g.key] && cfgLostOf(gst(g.key))) await gcfgUndo(g.key, 'el juego no hace caso de ellos').catch(e => deps.log(e));
  // (13-12-2026: el HDR del propio juego -KCD2 se colgaba al encenderlo con OptiFG-: lo lee el plan, hdrGame)
  if (foOn) { try { const h = await gamecfg.hdrOn(gamecfg.known(g, gst(g.key).exes || t.exes)); const sg = gst(g.key); if (h != null && sg.hdrGame !== h) { sg.hdrGame = h; save(); } } catch {} }
  if (foOn && gst(g.key).qRoom === 0) await qRoomNow(g.key).catch(e => deps.log(e));
  let p = foOn ? planForPlay(g,available) : barePlan(g);
  // (12-12-2026, el usuario: «no activas por tu cuenta el reescalado ni cambias ajustes ni activas FG ni nada») en la pantalla de «Abriendo…»,
  // lo que se está haciendo y, al acabar, lo puesto (main.js espera a que acabe antes de abrir el juego)
  const note = (n, x) => { try { if (deps.send) deps.send('launchNote', Object.assign({ key: g.key, note: n }, x || {})); } catch {} };
  if (foOn) note('foPlan',{T:p.T,forecast:model.forecast(p)});
  // (OptiScaler hace falta y aún no está descargado: se espera a la descarga -como mucho OS_WAIT- para ponerlo ya en esta partida y no en la
  // siguiente; si tarda más, sigue de fondo)
  if (foOn && p.osNeed && optiscaler.ENABLED && !optiscaler.ready()) {
    const pr = optiscaler.prefetch().catch(() => null);
    const tick = setInterval(() => { const ps = optiscaler.preState(); if (ps && ps.busy) note('foOs', { pct: ps.pct != null ? ps.pct : null, stage: ps.stage || null }); }, 800);
    try { await Promise.race([pr, sleep(OS_WAIT),cancelled]); } finally { clearInterval(tick); }
    if (signal?.aborted) return null;
    if (optiscaler.ready()) { p = plan(g,available); log(g.title + ': OptiScaler descargado al abrirlo: ya va en esta partida'); }
    note('fo');
  }
  const s = gst(g.key), gpu = (cp && cp.gpu) || {}, nvd = gpu.vendor === 'nvidia';
  const exes = noDir ? [] : await exesFor(g, t);
  const did = [], fails = [];   // (lo que Playnido ha hecho y lo que ha fallado: para la ficha, el menú rápido y el registro)
  // (Smooth Motion bloqueado en el perfil del driver de este juego -«Enabled APIs» a 0, puesto a mano-: con el límite a la mitad, el juego
  // se quedaría a la mitad sin nada que lo doble. Entonces, otra generación)
  if (foOn && p.pick.fg === 'sm' && exes.length) {
    const rd = await perfRun(['--drs', 'read'], { exes, ids: [{ id: ID.SM_API >>> 0, ex: true }] }, 8000);
    if (((rd && rd.exes) || []).some(e => (e.vals || []).some(x => x.id === (ID.SM_API >>> 0) && x.rc === 0 && x.v === 0))) {
      s.smOff = Date.now(); save(); log(g.title + ': Smooth Motion está bloqueado en el perfil del driver de este juego (Enabled APIs = 0): otra generación'); p = plan(g,available);
    }
  }
  const j = { at: Date.now(), title: g.title };
  let cpuApplied = 0, qMiss = false;   // (la calidad del plan no ha quedado en su archivo: esta partida no cuenta como bajada -learn-)
  const setJp = () => { j.plan = { T: p.T, H: p.H, pick: p.pick, cap: p.cap, capBy: p.capBy, up: p.up, sig: p.sig, src: p.src, ull: p.ull, manual: p.manual, bare: !!p.bare, upName: p.upName || null, osOut: p.osOut || null, hdr: j.plan && j.plan.hdr, cpuDrop: cpuApplied, qDrop: qMiss ? 0 : p.qDrop || 0, qUp: qMiss ? 0 : p.qUp || 0, gcPlus: !!p.gcPlus, dsr: !!(j.plan && j.plan.dsr), qSig: p.qSig || null, gcQ: !!p.gcQ, resPct: p.resPct || 0, gLim: p.gLim || 0,
    osLim: p.osLim || 0, osLimB: p.osLimB || 0, rtOff: !!p.rtOff, texLow: !!p.texLow,
    gc:p.gc, size:p.size, windowFx:p.windowFx, lock:p.lock, floor:p.floor, slow:p.slow, dynamicTarget:p.dynamicTarget, forecast:foOn ? model.forecast(p) : null }; };
  setJp();
  let res = null, err = null, hdrErr = null, hdrNow = false, hdrSet = null;
  // los ajustes del propio juego (lib/gamecfg.js)
  const gd = foOn && !available.noConfig && !p.windowFx ? gcOf(g,exes,s) : null;
  let gcr = null;
  const applyConfig = async () => {
    if (!gd || available.noConfig) return gcr;
    try { return await gameCfgApply(g,gd,p,{available}); }
    catch (e) {
      deps.log(e);
      available.noConfig = true;
      if (nativeFg(p.pick.fg)) available.noFg = true;
      p = plan(g,available);
      return {err:'write'};
    }
  };
  if (signal?.aborted || deps.running().includes(g.key)) return null;
  gcr = await applyConfig();
  if (signal?.aborted) return null;
  const recordSettings = () => {
    const changed = gcr?.did || [];
    cpuApplied = changed.includes('qCpu') ? p.cpuDrop || 0 : 0;
    qMiss = (p.qDrop > 0 && !changed.some(qWhy)) || (p.qUp > 0 && !changed.includes('qPlus'));
    for (let i=did.length-1;i>=0;i--) if (did[i].k === 'gcfg') did.splice(i,1);
    setJp();
    if (foOn && !notGame(g)) log(g.title + ': sus ajustes al abrirlo: ' + cfgSay(g,s,p,gd,gcr));
    if (gcr?.err) fails.push('gcfg:' + gcr.err);
    if (gcr?.bad?.length) fails.push('gcfg: no ha quedado ' + gcr.bad.map(kName).join(' '));
    const activeLimit = gcr?.lim || gcr?.eng?.lim;
    const amounts = {q:p.qDrop,res:p.resPct,lim:activeLimit ? (activeLimit.enabled ? +activeLimit.now || 0 : 0) : p.gLim};
    for (const what of changed) did.push({k:'gcfg',what,n:amounts[what]});
  };
  recordSettings();
  // Si el controlador o un complemento no acepta la generación, tampoco
  // puede quedar en disco el tope de FPS partido por dos del plan anterior.
  const replan = async options => {
    Object.assign(available,options);
    p = plan(g,available);
    p.hdr = hdrSet;
    gcr = await applyConfig();
    recordSettings();
  };
  if (hdrWant) {
    const kind = hdrKindOf(cp);
    const d = kind ? await gameDisplay() : null;
    if (!kind) hdrErr = hdrNo(cp);
    else if (!hdrSup(d)) hdrErr = 'screen';
    else if (kind === 'auto') {
      j.ahdr = true; st.journal[g.key] = j; await saveDisk();   // (apuntado antes de tocarlo)
      if (!(await ahdrOn().catch(e => { deps.log(e); return false; }))) { delete j.ahdr; hdrErr = 'ahdr'; }
      else if (!d.hdr.on) {
        j.hdrWin = d.dev; await saveDisk();
        const r = await deps.display.setHdr(d.dev, true).catch(() => null);
        if (!(r && r.ok)) { delete j.hdrWin; hdrErr = 'winhdr'; } else hdrNow = true;
      } else if (hdrOwned(d.dev, g.key)) j.hdrWin = d.dev;
      if (!hdrErr) j.plan.hdr = 'auto';
    } else {
      if (!d.hdr.on) {
        // (apuntado en el diario antes de encenderlo: si Playnido se cae, se apaga al volver a abrirlo)
        j.hdrWin = d.dev; st.journal[g.key] = j; await saveDisk();
        const r = await deps.display.setHdr(d.dev, true).catch(() => null);
        if (!(r && r.ok)) { delete j.hdrWin; hdrErr = 'winhdr'; } else hdrNow = true;
      } else if (hdrOwned(d.dev, g.key)) j.hdrWin = d.dev;   // (encendido por Playnido para otra cosa -una app de vídeo, otro juego-: también es de este, que no se apague mientras se juega)
      if (hdrErr !== 'winhdr') { hdrSet = { peak: 1000, gray: HDR_LOOK.gray }; j.plan.hdr = true; }
    }
    if (hdrErr) log(g.title + ': ' + (hdrKindOf(cp) === 'auto' ? 'HDR automático' : 'RTX HDR') + ' no (' + hdrErr + ')');
    // (11-12-2026, «el kcd2 se abre en ventana (con bordes)»: el HDR de Windows recién encendido cambia el modo de la pantalla; un juego que
    // se abre justo mientras puede leer una pantalla a medias y abrirse en ventana. Un momento para que Windows acabe)
    if (hdrNow) await sleep(HDR_SETTLE);
    if (!hdrErr) did.push({ k: 'hdr', kind: j.plan.hdr === 'auto' ? 'auto' : 'rtx' });
  }
  p.hdr = hdrSet;
  // el perfil del driver de NVIDIA (lo primero que lee el juego al arrancar: antes que poner OptiScaler, que tarda más)
  let set = [];
  const drs = async () => {
    set = nvd && !noDir ? drsSet(p) : [];
    if (!set.length) return [];
    if (!exes.length) { err = 'noexe'; return []; }
    const input = { profile: OWN + String(g.title || g.key).replace(/[\\/:*?"<>|]/g, ' ').trim().slice(0, 80), title: String(g.title || ''), exes, set };
    j.pend = input; st.journal[g.key] = j; await saveDisk();   // (apuntado ANTES de tocar el driver: si Playnido se cae, se deshace luego)
    res = await perfRun(['--drs', 'apply'], input, 15000);
    if (!res || !res.ok) {
      // Un rechazo explícito no llegó a guardar el perfil. Si se perdió
      // la respuesta sí necesitamos conservar el diario para recuperarlo.
      if (res?.ok === false) { delete j.pend; save(true); }
      err = res && res.noadmin ? 'noadmin' : 'drs'; log(g.title + ': no se ha podido poner el perfil (' + (res && res.err || 'sin respuesta') + ')'); return []; }
    if ((res.errors || []).some(e => /nombre compartido/.test(e))) j.shared = true;
    if ((res.errors || []).length) fails.push('drs: ' + res.errors.join('; '));
    j.res = { profiles: res.profiles || [] }; delete j.pend;
    return (res.errors || []).filter(e => /0xB0D384C0/i.test(e));
  };
  // (deshacer lo puesto en el driver -para ponerlo otra vez con otro plan-)
  const undrs = async () => { if (!j.res) return true; const r = await perfRun(['--drs', 'restore'], { profiles: j.res.profiles }, 15000); if (r && r.ok) { delete j.res; res = null; return true; } err = 'drs'; return false; };
  if (signal?.aborted) return null;
  const smFail = await drs();
  if (smFail.length && p.pick.fg === 'sm') {
    // (Smooth Motion rechazado por el driver: con el límite a la mitad, el juego se quedaría a la mitad sin nada que lo doble. No se vuelve
    // a ofrecer con este driver y ya se pone otro plan)
    st.smBroken = true; log('el driver no acepta Smooth Motion: ' + smFail.join(', ') + '; otro plan');
    if (await undrs()) { await replan({noDriver:true}); await drs(); }
  } else if (p.pick.fg === 'sm' && res && res.ok && (res.profiles || []).some(x => (x.keep || []).some(k => (k.id >>> 0) === (ID.SM >>> 0) && !k.cur))) {
    // (Smooth Motion apagado a mano en el perfil de este juego -la app de NVIDIA-: se respeta, pero entonces el límite a la mitad dejaría
    // el juego a la mitad. Otra generación)
    s.smOff = Date.now(); save(); log(g.title + ': Smooth Motion está apagado a mano en el perfil del driver de este juego: se deja y otra generación');
    if (await undrs()) { await replan({noDriver:true}); await drs(); }
  }
  // OptiScaler de FPS objetivo: fuera si ya no hace falta; puesto si hace falta (el paquete ya está abierto: es copiar). Si no se puede
  // poner, otro plan (y no se vuelve a probar en unos días: s.osFail)
  if (p.pick.fg === 'sm' && (!res?.ok || !res.profiles?.length)) {
    fails.push('Smooth Motion sin perfil aplicado');
    await replan({noDriver:true});
  }
  // Solo contar la generación múltiple si el perfil ha aceptado ese multiplicador.
  if (p.pick.fg === 'dlssg' && p.pick.mult > 2) {
    const mfg = ID.MFG >>> 0;
    const rejected = !res?.ok || !res.profiles?.length ||
      (res.errors || []).some(e => e.toLowerCase().includes('0x' + mfg.toString(16))) ||
      res.profiles.some(x => (x.keep || []).some(k => k.id === mfg && k.cur !== p.pick.mult - 1));
    if (rejected) {
      fails.push('Multiplicador sin confirmar');
      await replan({noMfg:true});
    }
  }
  if (p.up === 'dlss' && !p.pendingUp && (!res?.ok || !res.profiles?.length ||
      (res.errors || []).some(e => e.toLowerCase().includes('0x' + (ID.SR_MODE >>> 0).toString(16))))) {
    // Si falla la selección en NVAPI, usar los modos disponibles dentro del juego.
    await replan({noDriverScale:true});
  }
  let osErr = null;
  if (signal?.aborted) return null;
  if (foOn && p.osDel) {
    const r = await optiscaler.remove(g).catch(e => ({ error: 'copy', msg: e.message }));
    if (r && r.error) fails.push('osDel:' + r.error); else { log(g.title + ': OptiScaler quitado (ya no hace falta)'); t = await tech(g, true); }
  }
  if (foOn && p.osAdd) {
    const ctx = osCtx(g, p); ctx.exes = exes; ctx.auto = true;
    note('foOsCopy'); ctx.onProgress = x => { if (x && x.stage === 'copy') note('foOsCopy', { pct: x.pct != null ? x.pct : null }); };
    ctx.conf = osConf(p, gpu, t);
    const r = await optiscaler.install(g, ctx).catch(e => ({ error: 'copy', msg: e.message }));
    if (r && r.error) {
      osErr = r.error; s.osFail = { e: r.error, at: Date.now() }; save(); fails.push('os:' + r.error + (r.msg ? ' ' + r.msg : ''));
      log(g.title + ': no se ha podido poner OptiScaler (' + r.error + '): otro plan');
      await replan({noExternal:true});
      if (nvd && await undrs()) await drs();
    } else { did.push({ k: 'osAdd' }); delete s.osFail; t = await tech(g, true); }
  }
  if (foOn && p.osNeed) optiscaler.prefetch().catch(() => {});   // (de fondo: para la próxima vez)
  // (12-12-2026, el usuario, desde su PC con AMD: «sigues sin ponerles FG a todos») AFMF, la generación de fotogramas del driver de AMD
  // (perf.exe --amd afmf, ADLX): se enciende antes de abrir el juego (AFMF 2 va en pantalla completa o sin bordes, con el VSync del juego
  // apagado) y se apunta en el diario antes de tocarla; al cerrarlo, como estaba (si el usuario ya la tenía encendida, se queda: restore).
  // Si el driver no deja, otro plan y no se vuelve a ofrecer en unos días (st.afmfBroken)
  if (signal?.aborted) return null;
  if (foOn && p.pick.fg === 'afmf') {
    const r = await afmfOn(g, j);
    if (r.ok) did.push({ k: 'afmf' });
    else { fails.push('afmf: ' + r.err); await replan({noDriver:true,noExternal:true}); }
  } else if (foOn && gpu.vendor === 'amd' && !afmfHeld(g.key) && !(st.afmfBroken && Date.now() - st.afmfBroken.at < 3 * 864e5)) {
    // (13-12-2026, el usuario: «Crimson Desert ya trae frame generation, lo abro sin OptiScaler y se abre con AFMF en lugar de la del juego»)
    // AFMF encendida en AMD Software para todos los juegos (o dejada así de antes) se ponía encima de la del juego. Con otro plan -la del
    // juego, OptiFG o ninguna (competitivos)-, apagada mientras dure la partida y, al cerrarlo, otra vez como estaba (restore: afmfDown)
    j.afmfDown = { at: Date.now() }; st.journal[g.key] = j; await saveDisk();   // (apuntado ANTES de tocarla)
    const r = await perfRun(['--amd', 'afmf', '0'], null, 15000).catch(() => null);
    if (r && r.ok && r.was === true) { did.push({ k: 'afmfDown' }); log(`${g.title}: AFMF estaba encendida en AMD Software: apagada en esta partida (${p.pick.fg ? 'va ' + p.pick.fg : 'sin generación'}); al cerrar, como estaba`); }
    else { delete j.afmfDown; save(true); }
  }
  // (13-12-2026, el usuario: «subir gráficos cuando la GPU va sobrada en TODOS los juegos») la capa universal, para los juegos sin receta de
  // ajustes y con el escalado ya en su mejor paso: el escritorio a una resolución mayor que la de la pantalla -DLDSR en NVIDIA, VSR en AMD-, para
  // que un juego en ventana sin bordes se pinte con más resolución. Solo si el driver ya ofrece ese modo (el usuario tiene DLDSR o VSR encendido:
  // Playnido no lo enciende), en modo consola, sin el HDR de Windows puesto (la tele Panasonic se lía con los cambios de modo: display-hdr-quirk) y
  // nunca en competitivos. Se apunta en el diario ANTES de cambiarlo y se devuelve al cerrar el juego o, si Playnido se cayó, al volver a abrirse
  // (restore / restoreAll). Conservar proporción y Hz y no superar el margen medido.
  try {
    const sd = gst(g.key).dsrUp, cons = (deps.readJ('config.json', {}).uiMode || 'consola') !== 'escritorio';
    if (foOn && !p.windowFx && sd?.sig===p.sig && sd.load>0 && !p.gcPlus && !resSetting(c,screenNow(),c.games[g.key]) &&
        cons && deps.display && !p.comp.v && !p.comp.ac && ['nvidia','amd'].includes(gpu.vendor) &&
        !(st.dsrBad?.[g.key] && Date.now()-st.dsrBad[g.key]<14*864e5)) {
      const l = await deps.display.list().catch(() => null), d = Array.isArray(l) ? (l.find(x => x.primary) || l[0]) : null;
      const m = d && !(d.hdr && d.hdr.on) ? dsrPick(d,sd.load) : null;
      if (!m) log(`${g.title}: la gráfica iba sobrada, pero ${!d ? 'no se ha podido leer la pantalla' : d.hdr && d.hdr.on ? 'con el HDR de Windows puesto no se cambia la resolución' : 'el driver no ofrece una resolución mayor que la de la pantalla (DLDSR en NVIDIA, VSR en AMD: se encienden en su panel)'}: nada`);
      else {
        j.dsr = { dev: d.dev, w: d.cur[0], h: d.cur[1], hz: d.cur[2] }; st.journal[g.key] = j; await saveDisk();
        const r = await deps.display.setMode(d.dev, m[0], m[1], m[2]).catch(() => null);
        if (r && r.ok) { did.push({ k: 'dsr', w: m[0], h: m[1] }); if (j.plan) j.plan.dsr = true; save(true); log(`${g.title}: la gráfica iba sobrada: el escritorio a ${m[0]}×${m[1]} (${gpu.vendor === 'amd' ? 'VSR' : 'DLDSR'}) mientras dure la partida; al cerrar, ${d.cur[0]}×${d.cur[1]}`); }
        else { delete j.dsr; save(true); log(`${g.title}: la pantalla no ha aceptado ${m[0]}×${m[1]}: nada`); }
      }
    }
  } catch (e) { deps.log(e); }
  // OptiScaler en este juego: su escalado, la nitidez de las texturas, su generación, su límite y la latencia, en su OptiScaler.ini (y
  // fakenvapi.ini; el juego los lee al arrancar)
  let osR = null;
  if (foOn && optiscaler.installed(g.key)) {
    const r = await optiscaler.configure(g.key, osConf(p, gpu, t)).catch(e => ({ error: e.message }));
    if (!r || r.error || (p.pick.fg === 'os' && !r.fg)) {
      err = err || 'os';
      fails.push('osIni:' + (r?.error || 'sin generación'));
      if (p.pick.fg === 'os' || p.up === 'os') {
        await replan({noExternal:true,noDriver:true,...(p.pick.fg === 'os' ? {noFg:true} : {})});
        if (nvd && await undrs()) await drs();
      }
    }
    else { osR = r; j.os = true; did.push({ k: 'os', up: r.up, mode: r.ratio ? p.pick.mode : null, fg: r.fg ? r.fg.out : null, lim: r.lim || 0, lat: r.lat || null }); }
  }
  // lo hecho en el driver (lo que el usuario ya tenía puesto en el perfil del juego se deja: keep)
  const kept = new Set(((res && res.ok && res.profiles) || []).flatMap(x => (x.keep || []).map(k => (k.id != null ? k.id : k) >>> 0)));
  const inDrs = id => res?.ok && res.profiles?.length && set.some(x => x.id === (id >>> 0)) && !kept.has(id >>> 0) &&
    !(res.errors || []).some(e => e.toLowerCase().includes('0x' + (id >>> 0).toString(16)));
  if (inDrs(ID.SR_MODE)) did.push({ k: 'dlss', mode: p.pick.mode });
  if (inDrs(ID.FG_ON)) did.push({ k: 'dlssg' });
  if (inDrs(ID.SM)) did.push({ k: 'sm' });
  if (inDrs(ID.ULL_ON)) did.push({ k: 'ull' });
  if (inDrs(ID.FRL)) did.push({ k: 'cap', n: p.cap });
  if (p.capBy === 'perf' && p.cap > 0) { j.capPerf = p.cap; did.push({ k: 'cap', n: p.cap }); }   // (AMD / Intel: el límite lo pone lib/perf.js al ver el juego abierto)
  // (12-12-2026, el usuario: «si ponemos de FPS objetivo un número, no dejes que el juego pase de ese número»; «siguen sin caparse los FPS…
  // en mi otro PC») dónde ha quedado el límite y, donde no, por qué (capL: para el registro, diagLaunch). En NVIDIA, si el del perfil del
  // juego no se ha podido poner (sin el .exe, sin respuesta del driver, sin permiso), plan B: el limitador global de lib/perf.js mientras el
  // juego está abierto (el driver lo lee al arrancar cada proceso: vale para el juego que abre su lanzador) y el de los ajustes del juego
  // (el usuario: «en el PC con AMD no se limitan los FPS»: «que el registro diga claramente qué límites se han puesto y cuáles han fallado»)
  // limAt: dónde ha quedado puesto -driver, global, juego, Engine.ini, OptiScaler-; gIdx: la línea del limitador global, que se completa con
  // lo que haya pasado al ponerlo (preLimit, abajo)
  const capL = [], limAt = [];
  let gIdx = -1;
  if (foOn && p.cap > 0 && p.capBy === 'nv') {
    const fk = ((res && res.ok && res.profiles) || []).flatMap(x => (x.keep || []).filter(k => ((k.id != null ? k.id : k) >>> 0) === (ID.FRL >>> 0)).map(k => ({ prof: x.name, cur: k.cur })));
    // (puesto: algún perfil ha cogido el .exe -o ya lo tenía así- y el ajuste no ha fallado)
    const frlErr = res && res.ok ? (res.errors || []).find(e => /0x10835002/i.test(e)) : null;
    const frlOn = inDrs(ID.FRL) && (res.profiles || []).length > 0 && !frlErr;
    if (frlOn) { capL.push(`${p.cap} en el perfil del driver`); limAt.push('drv'); }
    else if (fk.length) { capL.push(`perfil del driver: no, «${fk[0].prof}» ya tiene un límite puesto a mano (${fk[0].cur || 'ninguno'}) y se respeta`); if (+fk[0].cur === p.cap) limAt.push('user'); else j.userCap = +fk[0].cur || 0; }
    else {
      const why = err === 'noexe' ? 'no se sabe el .exe del juego' : err === 'noadmin' ? 'el driver no deja guardar sin administrador' : !res || !res.ok ? 'perf.exe o NVAPI sin respuesta'
        : frlErr || ((res.errors || []).find(e => /compartido/.test(e)) || 'el .exe no ha caído en ningún perfil');
      capL.push(`perfil del driver: no (${why}) → ${p.cap} en el limitador global mientras está abierto`); gIdx = capL.length - 1;
      const di = did.findIndex(x => x.k === 'cap'); if (di >= 0) did.splice(di, 1);
      j.capPerf = p.cap; did.push({ k: 'cap', n: p.cap });
    }
  } else if (foOn && p.cap > 0 && p.capBy === 'perf') { capL.push(`${p.cap} en el limitador global (${nvd ? 'NVIDIA sin NVAPI' + (cp && cp.nvErr ? ': ' + cp.nvErr : '') : gpu.vendor === 'amd' ? 'AMD: Radeon Chill o FRTC' : gpu.vendor === 'intel' ? 'Intel: RivaTuner' : gpu.vendor || '?'})`); gIdx = capL.length - 1; }
  else if (foOn && !(p.cap > 0)) capL.push('sin límite en el driver (' + (p.capBy || 'nada') + ')');
  if (foOn) {
    // (lo que queda en su archivo: un número de FPS es un límite puesto -el de Playnido o uno más bajo del usuario-; 0 o nada, sin límite)
    const gl = gcr && gcr.lim, gn = gl ? parseFloat(gl.now) : NaN, gv = gl ? `${gl.k}=${gl.now == null ? 'no está' : gl.now}` : '-';
    const gOk = !!(gd && gd.lim && gcr && !gcr.none && !gcr.err && !gcr.busy && gn >= 20 && gn <= 1000);
    capL.push(!gd ? (gst(g.key).cfgLost ? 'sus ajustes: el juego no hace caso de ellos' : 'sus ajustes: no se sabe dónde están') : !gd.lim ? 'sus ajustes: sin límite propio que se sepa poner' : gcr.none ? 'sus ajustes: no está su archivo'
      : gcr.err || gcr.busy ? 'sus ajustes: FALLA, no se han podido cambiar (' + (gcr.err || 'el juego está abierto') + ')'
      : gOk ? `${Math.round(gn)} en sus ajustes (${gl.k}${p.pick.fg && gn < p.T - 0.5 ? ', la base de la generación' : ''})`
      : !p.gLim ? `sus ajustes: ${gv} (sin tocar)` : `sus ajustes: ${gv} (no se sabe poner)`);
    if (gOk && gl.enabled && Math.abs(gn-p.gLim)<.5) limAt.push('game');
    // (Unreal Engine: el t.MaxFPS de su Engine.ini, si lo trae)
    const el = gcr && gcr.eng && gcr.eng.lim, en = el ? parseFloat(el.now) : NaN;
    if (el) { const second = gd?.second ? 'su otro archivo' : 'su Engine.ini'; capL.push(en >= 20 && en <= 1000 ? `${Math.round(en)} en ${second} (${el.k})` : `${second}: ${el.k}=${el.now == null ? 'no está' : el.now}${gcr.eng.err || gcr.eng.busy ? ' (FALLA: ' + (gcr.eng.err || 'el juego está abierto') + ')' : ''}`); if (el.enabled && en >= 20 && Math.abs(en-p.gLim)<.5) limAt.push('eng'); }
    // (OptiScaler en el juego: su limitador, con Reflex -en AMD e Intel, por fakenvapi-)
    if (p.osLim > 0) {
      if (osR && osR.lim > 0) { capL.push(`${osR.lim} en OptiScaler (FramerateLimit, con Reflex${osR.lat ? ' → ' + (osR.lat === 'al2' ? 'Anti-Lag 2' : 'XeLL') + ' por fakenvapi' : ''}; solo si el juego trae Reflex${p.osLimB && p.osLimB !== p.osLim ? `; con su generación lo parte él entre dos: el juego, a ${p.osLimB}` : ''})`); limAt.push('os'); }
      else capL.push(`OptiScaler: FALLA, no se ha podido poner su límite (${!optiscaler.installed(g.key) ? 'no está en el juego' : 'su OptiScaler.ini no se ha podido cambiar'})`);
    }
  }
  // lo que le queda al usuario: lo del plan, lo de los ajustes del juego que no se ha podido poner y OptiScaler que no se ha podido poner
  const todo = (p.todo || []).filter(x => !(x.k === 'osAdd' && !osErr));
  if (p.gcUp && (!gcr || gcr.err || gcr.none || gcr.busy || gcr.upOk === false || gcr.modeOk === false) && !todo.some(x => x.k === 'up')) {
    // (12-12-2026: también una vez -todoLearn-)
    const x = { k: 'up', name: p.up === 'dlss' ? 'dlss' : p.up === 'game' ? p.upName : null, mode: upModeOf(p) || undefined };
    x.sig = 'up|' + (upWantOf(p, t || {}) || '') + '|' + (x.mode || ''); x.learn = !!(gd && gd.fmt !== 'reg');
    if (gcr && gcr.upOk && gcr.modeOk === false) x.techOk = true;
    if (!(s.upAsk || {})[x.sig]) todo.unshift(x);
  }
  // (12-12-2026: la generación del juego es la elegida y no se ha podido encender en su archivo -no está, o el juego solo guarda lo que se cambia en
  // su menú-: se le pide al usuario, sin darla por puesta)
  if (foOn && (p.pendingFg || fgOnOf(p, t || {}) === true) && !(gcr && gcr.fgSet === true && !gcr.err && !gcr.busy) && !todo.some(x => x.k === 'fg')) {
    const x = { k: 'fg', name: p.pendingFg || p.pick.fg, sig: 'fg|' + (p.pendingFg || p.pick.fg), learn: true };
    if (!(s.upAsk || {})[x.sig]) todo.push(x);
  }
  // (fgSet: encendida de verdad en sus ajustes -learn: si no, que no llegue puede ser que el usuario no la activó-)
  if (gcr && gcr.fgSet === true && !gcr.err) j.fgSet = true;
  if (osErr) todo.push({ k: 'osErr', e: osErr });
  // (12-12-2026) lo pedido en el menú del juego, dicho ya (upAsk: no se vuelve a pedir) y, si se sabe dónde guarda sus ajustes, su archivo
  // como queda al abrirlo -con lo de Playnido ya puesto-, para aprender al cerrarlo lo que cambie el usuario (upLearnStart / upLearnEnd)
  const asked = foOn ? todo.filter(x => x.sig) : [];
  if (asked.length) {
    s.upAsk = s.upAsk || {}; for (const x of asked) s.upAsk[x.sig] = Date.now(); save();
    if (gcr && gcr.file && !gcr.none && gd && gd.fmt !== 'reg')
      await upLearnStart(g.key, gcr.file, { up: upWantOf(p, t || {}), mode: upModeOf(p), fgName: p.pendingFg || p.pick.fg || null, kinds: asked.map(x => x.k) }).catch(e => deps.log(e));
  }
  const keep = !!(p.windowFx || j.pend || j.res || j.capPerf || j.os || j.hdrWin || j.ahdr || j.afmf || j.afmfDown || j.dsr ||
    (foOn && !p.bare && did.some(x => x.k === 'gcfg')));
  if (keep) { if (err) j.err = err; j.did = did; j.todo = todo; st.journal[g.key] = j; save(true); }
  else if (st.journal[g.key] === j) delete st.journal[g.key];
  // (12-12-2026, el usuario: «siguen sin caparse los FPS… en mi otro PC») el límite global (AMD: Radeon Chill / FRTC; Intel, RivaTuner;
  // NVIDIA sin el perfil del juego) ya antes de abrirlo, no al verlo abierto: el juego arranca con él (lib/perf.js, preLimit). Como mucho
  // 5 s: si perf.exe tarda, el juego se abre igual y el límite llega al verlo abierto. Lo que haya pasado, en la línea del registro (antes iba
  // después de escribirla y no se sabía si se había puesto)
  if (signal?.aborted) return null;
  if (foOn && keep && j.capPerf > 0 && deps.perf && deps.perf.preLimit) {
    const r = await Promise.race([deps.perf.preLimit(g.key).catch(e => { deps.log(e); return null; }), sleep(gpu.vendor === 'amd' ? 35000 : 15000).then(() => 'slow')]);
    const ok = r?.r === 'ok' && (r.n == null || r.n === j.capPerf);
    if (gIdx >= 0) capL[gIdx] += ': ' + limTxt(r); else capL.push('limitador global: ' + limTxt(r));
    if (ok) limAt.push('glob');
    else {
      // (no ha quedado: fuera de lo puesto -se vuelve a probar al verlo abierto-; a los fallos)
      const di = did.findIndex(x => x.k === 'cap' && x.n === j.capPerf); if (di >= 0) did.splice(di, 1);
      if (r?.blockedBy > 0) j.userCap = r.blockedBy;
      fails.push('lim: ' + limTxt(r));
    }
  }
  if (foOn && p.cap > 0 && !limAt.length) log(`${g.title}: el límite de FPS no se ha podido poner en ningún sitio: ${capL.join(' · ')}`);
  j.limitMissing = !!(foOn && p.cap > 0 && !limAt.length);
  if (foOn) {
    const activeLimit = gcr?.lim || gcr?.eng?.lim;
    if (activeLimit?.enabled && +activeLimit.now >= 20 && +activeLimit.now < p.gLim)
      p.gameMax = Math.round(+activeLimit.now * (p.gLim < p.T && !p.lock ? p.pick.mult : 1));
    if (j.userCap > 0 && j.userCap < p.cap)
      p.driverMax = j.userCap * (drvHalf(p.pick.fg) && !p.lock ? 2 : 1);
    j.plan.gameMax=p.gameMax || 0;
    j.plan.driverMax=p.driverMax || 0;
    j.plan.forecast = model.forecast(p);
  }
  const last = { limitMissing:j.limitMissing,userCap:j.userCap,at: Date.now(), plan: j.plan, err: err || null, hdrErr, did, todo, fails: fails.slice(0, 6), sig: p.sig, capL,
    kept: res && res.ok ? (res.profiles || []).reduce((n, x) => n + (x.keep || []).length, 0) : 0, profiles: res && res.ok ? (res.profiles || []).map(x => ({ name: x.name, own: x.own, n: (x.set || []).length })) : [] };
  diagLaunch(g, p, t, gcr, last, Date.now() - t0);
  if (foOn && !notGame(g)) diagCfg(g, p, t, gd, gcr);
  if (foOn && st.gcfg[g.key]) { const gp = cfgGuard(g.key); if (gp) gp.catch(e => deps.log(e)); }
  if (foOn) note('foDone', { did:did.slice(0,8), todo:todo.slice(0,4), T:p.T, forecast:j.plan.forecast, gLim:p.gLim, mult:p.pick?.mult,
    status:cfgWhat(g,s,p,gd,gcr),limitMissing:last.limitMissing,userCap:last.userCap });
  if (!keep) {
    last.err = err || (p.bare || did.length ? null : 'nothing'); s.last = last; save(true);
    // (sin nada que quitar al cerrarlo -solo los ajustes del juego, que se quedan-, pero se mide igual el primer minuto)
    if (foOn && !p.bare) pendDiag.set(g.key, { at: Date.now(), title: g.title, plan: j.plan });
    return null;
  }
  s.last = last;
  save(true);
  // (12-12-2026: con OptiScaler y sin llegar a verlo abierto: ¿se ha cerrado de golpe? -osNever-)
  if (j.os) { const tm = setTimeout(() => osNever(g.key, j.at).catch(e => deps.log(e)), OS_SEEN); if (tm.unref) tm.unref(); }
  return j;
}
// (lo que ha pasado al poner el límite global -lib/perf.js preLimit: { r, n, by, via }-, en palabras para el registro)
function limTxt(r) {
  if (r === 'slow') return 'no confirmado a tiempo, se comprobará al abrirse';
  if (r?.r === 'verify') return 'no confirmado' + (r.actual > 0 ? ' (el controlador indica ' + r.actual + ' FPS)' : '');
  if (!r) return 'FALLA (perf.exe sin respuesta)';
  const VIA = { chill: 'Radeon Chill', frtc: 'FRTC', adl: 'el FRTC de ADL', state: 'lo de antes' };
  const v = String(r.via || ''), via = v.split(':')[0], more = v.includes(':') ? v.split(':').slice(1).join(':').replace(/\|/g, ' ') : '';
  const how = r.by === 'amd' ? VIA[via] || 'el driver de AMD' : r.by === 'rtss' ? 'RivaTuner' : r.by === 'nvidia' ? 'el global de NVIDIA' : null;
  if (r.r === 'ok') return 'puesto' + (how ? ' con ' + how : '');
  if (r.r === 'none') return 'FALLA: este PC no tiene con qué (ni el driver ni RivaTuner)';
  return `FALLA (${r.r}${how ? ', ' + how : ''}${more ? ': ' + more : ''})`;
}
// (AMD, en esa línea: lo que tiene su driver por ADLX -AFMF, con qué va el límite- o por qué no hay ADLX)
function amdDiag(cp) {
  const gp = (cp && cp.gpu) || {}, m = cp && cp.amd;
  if (gp.vendor !== 'amd') return '';
  if (!m) return ', ADLX sin mirar';
  const br = st.afmfBroken && Date.now() - (st.afmfBroken.at || 0) < 7 * 864e5 ? ', AFMF no aceptada (' + st.afmfBroken.err + ')' : '';
  return m.ok ? `, ADLX ${m.ver || '?'}: AFMF ${m.afmf && m.afmf.sup ? 'sí' : 'no'}${br}, límite con ${m.lim === 'chill' ? 'Radeon Chill' : m.lim === 'frtc' ? 'FRTC' : m.adl ? 'el FRTC de ADL' : 'nada del driver'}`
    : `, sin ADLX (${m.err})${m.adl != null ? ', FRTC de ADL ' + (m.adl ? 'sí' : 'no') : ''}`;
}
// La línea del registro de cada vez que se abre un juego con FPS objetivo: todo lo que hace falta para entender qué ha pasado en otro PC
function diagLaunch(g, p, t, gcr, last, ms) {
  try {
    const cp = st.caps || {}, gp = cp.gpu || {}, nv = cp.nv;
    const tt = t || {}, tl = ['dlss', 'dlssg', 'fsr', 'fsrfg', 'xess', 'xefg', 'sl'].filter(k => tt[k]);
    const parts = [
      `gráfica ${gp.name || '?'} (${gp.vendor || '?'}, ${gp.fam || '?'}${gp.vram ? ', ' + Math.round(gp.vram / 1024) + ' GB' : ''}${nv && nv.driver ? ', driver ' + (nv.driver / 100).toFixed(2) : ''}${st.smBroken ? ', Smooth Motion no aceptado' : ''}${amdDiag(cp)})`,
      cpuTxt(cp.cpu),
      p.bare ? 'sin FPS objetivo' : `objetivo ${p.T} FPS a ${p.H}p`,
      `el juego trae: ${tl.length ? tl.join(' ') : 'nada de escalado'}${(tt.ac || []).length ? ', antitrampas ' + tt.ac.join(' ') : ''}${p.comp && p.comp.v ? ', competitivo (' + (p.comp.why || []).join(' ') + ')' : ''}`,
      `plan ${p.pick.key} (${p.src}${p.calib ? ': lo calculado ×' + p.calibK + ' por lo medido en ' + p.calib + ' juegos más' : ''}${p.head ? ': con lo que sobraba de GPU' : ''}), escalado ${p.up || '-'}${p.upName ? '/' + p.upName : ''}, generación ${p.pick.fg || (p.fgWant ? 'ninguna posible' : 'no')}, límite ${p.cap || '-'} (${p.capBy || '-'})${p.qDrop ? ', calidad del juego −' + p.qDrop : ''}${p.rtOff ? ', trazado de rayos fuera' : ''}${p.texLow ? ', texturas en Alto (VRAM)' : ''}${p.cpuLim ? ', el procesador da ~' + p.cpuLim + ' FPS' : ''}`,
      gcr ? `ajustes del juego${p.gc && /^auto:/.test(p.gc) ? ' (sin conocer el juego)' : ''}: ${gcr.none ? 'no está su archivo' : gcr.err ? 'error ' + gcr.err : Object.entries(gcr.vals || {}).map(([k, v]) => kName(k) + '=' + (v == null ? '-' : v)).join(' ') + (Object.keys(gcr.set || {}).length ? ' → ' + Object.entries(gcr.set).map(([k, v]) => kName(k) + '=' + v).join(' ') : ' (sin cambios)')}` : '',
      // (Unreal Engine: lo de su Engine.ini -el trazado de rayos, t.MaxFPS-, si lo trae)
      gcr && gcr.eng && gcr.eng.vals ? `su Engine.ini: ${Object.entries(gcr.eng.vals).map(([k, v]) => kName(k) + '=' + (v == null ? '-' : v)).join(' ')}${Object.keys(gcr.eng.set || {}).length ? ' → ' + Object.entries(gcr.eng.set).map(([k, v]) => kName(k) + '=' + v).join(' ') : ' (sin cambios)'}` : '',
      // (12-12-2026: dónde ha quedado el límite de FPS y, donde no, por qué)
      (last.capL || []).length ? `límite de FPS: ${last.capL.join(' · ')}` : '',
      `hecho: ${last.did.map(x => x.k + (x.mode ? ':' + x.mode : '') + (x.what ? ':' + x.what : '') + (x.n ? ':' + x.n : '') + (x.fg ? ':' + x.fg : '') + (x.lim ? ':lim' + x.lim : '') + (x.lat ? ':' + x.lat : '')).join(' ') || 'nada'}`,
      last.todo.length ? `falta: ${last.todo.map(x => x.k + (x.name ? ':' + x.name : '') + (x.why ? ':' + x.why : '') + (x.e ? ':' + x.e : '')).join(' ')}` : '',
      last.err || last.fails.length ? `fallos: ${[last.err, ...last.fails].filter(Boolean).join(' | ')}` : '',
      last.hdrErr ? 'HDR: ' + last.hdrErr : '',
      `${(ms / 1000).toFixed(1)} s`,
    ].filter(Boolean);
    log(`${g.title}: ${parts.join(' · ')}`);
  } catch (e) { deps.log(e); }
}

// ---------- el diagnóstico de los ajustes de cada juego: logs\ajustes-juego.log ----------
// (14-12-2026, el usuario, desde su otro PC con AMD: «sigue sin cambiar los ajustes de los juegos… es lo que falta y nunca lo consigues») en cada
// arranque con FPS objetivo, un bloque legible por juego: la gráfica (de dónde se ha leído), el nivel elegido, dónde se han buscado sus ajustes y
// qué archivo es (si existe, si se puede escribir, su codificación), cada clave escrita -antes → ahora, comprobada leyéndola otra vez- o por qué
// no se ha escrito nada, y después, al verlo abierto y al cerrarlo, si el juego lo ha vuelto a dejar como estaba. Lo mismo, del último arranque,
// con «Copiar diagnóstico» en su ficha (ipc diag). Sin el nombre del usuario en las rutas (homeOut)
const DIAG_MAX = 1024 * 1024, DIAG_KEEP = 12000;
const pnVer = () => { try { const v = require('electron').app.getVersion(); if (v) return v; } catch {} try { return require('../package.json').version; } catch { return '?'; } };
const diagFile = () => path.join(deps.dir, 'logs', 'ajustes-juego.log');
function diagAdd(g, lines, fresh) {
  try {
    const txt = lines.filter(x => x != null && x !== '').map(x => '  ' + String(x).replace(/\r?\n/g, ' ')).join('\r\n');
    const head = `==== ${new Date().toISOString()} · ${g.title} (${g.key})${fresh ? '' : ' · después'}`;
    const s = gst(g.key);
    s.diagTxt = ((fresh ? '' : (s.diagTxt || '') + '\r\n') + head + '\r\n' + txt).slice(-DIAG_KEEP);
    save();
    const f = diagFile();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    try { if (fs.statSync(f).size > DIAG_MAX) fs.renameSync(f, f + '.1'); } catch {}
    fs.appendFileSync(f, head + '\r\n' + txt + '\r\n', 'utf8');
  } catch (e) { deps.log(e); }
}
const yn = b => b ? 'sí' : 'no';
// (lo de la gráfica, para el diagnóstico)
function diagGpu() {
  const cp = st.caps || {}, gp = cp.gpu || null;
  if (!gp) return [`gráfica: SIN DETECTAR (${cp.gpuSrc || 'perf.exe sin respuesta y nada en el registro'}): el plan cuenta con una media`];
  return [`gráfica: ${gp.name || '?'} · ${gp.vendor || '?'} · familia ${gp.fam || '?'} · VRAM ${gp.vram ? (gp.vram / 1024).toFixed(1) + ' GB' : 'desconocida'} · índice ${gp.idx != null ? (+gp.idx).toFixed(2) : '?'} · leída de ${cp.gpuSrc || 'perf.exe'}${cp.nv && cp.nv.driver ? ' · driver NVIDIA ' + (cp.nv.driver / 100).toFixed(2) : ''}${amdDiag(cp)}`,
    cpuTxt(cp.cpu)];
}
// (cómo es su archivo: existe, se puede escribir, solo lectura)
function diagFileTxt(f) {
  if (!f) return 'ninguno';
  if (/^(HKCU|HKLM|HKEY_)/i.test(f)) return f + ' (registro de Windows)';
  let ex = false, ro = false, sz = 0;
  try { const z = fs.statSync(f); ex = z.isFile(); sz = z.size; ro = !(z.mode & 0o200); } catch {}
  let w = false; if (ex) { try { fs.accessSync(f, fs.constants.W_OK); w = true; } catch {} }
  return `${homeOut(f)} · existe ${yn(ex)}${ex ? ' · ' + sz + ' bytes · se puede escribir ' + yn(w || ro) + (ro ? ' (de solo lectura: Playnido le quita el atributo para escribir y se lo vuelve a poner)' : '') : ''}`;
}
// (qué es lo que se sabe poner en este juego: la tabla, su motor o lo encontrado sin conocerlo)
const diagKind = gd => !gd ? 'ninguna' : /^ue:/.test(gd.id) ? 'Unreal Engine (' + gd.id.slice(3) + ')' : /^unity:/.test(gd.id) ? 'Unity (' + gd.id.slice(6) + ')' : /^auto:/.test(gd.id) ? 'sin conocer el juego (lo encontrado en su archivo)' : 'de la tabla de Playnido (' + gd.id + ')';
// El bloque de cada arranque (beforeLaunchRun) o de «Cambiar ajustes ahora» (how)
function diagCfg(g, p, t, gd, gcr, how) {
  try {
    const s = gst(g.key), a = s.cfgAuto || null, dir = gameDir(g), tt = t || {};
    let dirOk = false; try { dirOk = !!dir && fs.statSync(dir).isDirectory(); } catch {}
    const L = [
      `${how || 'al abrirlo'} · Playnido ${pnVer()} · Windows ${require('os').release()}`,
      ...diagGpu(),
      p && !p.bare ? `nivel elegido: objetivo ${p.T} FPS a ${p.H}p · plan ${p.pick.key} (${p.src}) con ${Math.round(p.pick.out || 0)} FPS calculados · escalado ${p.up || 'ninguno'}${p.upName ? ' (' + p.upName + ')' : ''} · generación ${p.pick.fg || 'ninguna'} · calidad del juego ${p.qDrop ? '−' + p.qDrop : p.qUp ? '+' + p.qUp : 'la tuya'}${p.cpuDrop ? ' · lo que carga al procesador −' + p.cpuDrop + ' (lo frena el procesador' + (p.cpuLim ? ', ' + p.cpuLim + ' FPS' : '') + ')' : p.cpuLim ? ' · lo frena el procesador (' + p.cpuLim + ' FPS)' : ''}${p.resPct ? ' · escala ' + p.resPct + ' %' : ''}${p.gLim ? ' · límite en el juego ' + p.gLim : ''}${p.rtOff ? ' · trazado de rayos fuera' : ''}` : 'sin FPS objetivo',
      `carpeta del juego: ${dir ? homeOut(dir) + ' (existe ' + yn(dirOk) + ')' : 'su tienda no la da'} · motor: ${tt.ue ? 'Unreal Engine' : tt.unity ? 'Unity' : (a && a.engine) || 'por sus archivos'} · .exe: ${(tt.exes || []).slice(0, 3).map(x => path.basename(x)).join(', ') || 'ninguno encontrado'}`,
      `receta: ${diagKind(gd)}`,
      a && a.none ? `dónde guarda sus ajustes: NO ENCONTRADO por su nombre${a.why ? ' (' + a.why + ')' : ''}; ${a.n || 1} intento(s); se buscan otra vez al cerrarlo, por lo que escriba durante la partida`
        : a && a.file ? `dónde guarda sus ajustes: encontrado ${a.how ? '(' + a.how + ')' : a.src === 'ue' ? '(su proyecto de Unreal)' : ''}${a.note ? ' · no se puede cambiar: ' + a.note : ''}` : gd ? 'dónde guarda sus ajustes: lo dice la receta' : '',
      `archivo: ${diagFileTxt((gcr && gcr.file) || (a && a.file) || null)}${gcr && gcr.enc && gcr.enc !== 'bytes' ? ' · ' + gcr.enc : ''}`,
    ];
    if (!gd) L.push('resultado: NADA ESCRITO: ' + (notGame(g) ? 'es un programa, no un juego' : s.genOff ? 'apagado a mano en este juego' : cfgLostOf(s) ? 'el juego no hace caso de lo que se escribe en su archivo' : 'no se sabe dónde guarda sus ajustes'));
    else if (!gcr) L.push('resultado: sin intentar');
    else if (gcr.none) L.push('resultado: NADA ESCRITO: su archivo no está (aún no lo ha creado: ábrelo una vez; se cambia al cerrarlo)');
    else if (gcr.err) L.push(`resultado: FALLA: ${CFG_ERR[gcr.err] || gcr.err}`);
    else if (gcr.busy) L.push('resultado: el juego estaba abierto: se cambia al cerrarlo');
    else {
      const rec = st.gcfg[g.key] || {}, why = Object.assign({}, rec.why, rec.eng && rec.eng.why);
      const set = Object.entries(gcr.set || {}), es = Object.entries((gcr.eng && gcr.eng.set) || {});
      L.push(`leído: ${Object.entries(gcr.vals || {}).map(([k, v]) => kName(k) + '=' + (v == null ? '(no está)' : v)).join(' ') || 'nada'}`);
      if (set.length || es.length) L.push(`escrito: ${[...set, ...es].map(([k, v]) => `${kName(k)} ${gcr.vals && gcr.vals[k] != null ? gcr.vals[k] : (gcr.eng && gcr.eng.vals && gcr.eng.vals[k]) != null ? gcr.eng.vals[k] : '(no estaba)'} → ${v == null ? '(quitado)' : v}${why[k] ? ' [' + why[k] + ']' : ''}${(gcr.bad || []).includes(k) ? ' ✗ NO HA QUEDADO' : ' ✓'}`).join(', ')}`);
      else L.push(`resultado: nada que cambiar: ${(st.gcfg[g.key] || {}).sets && st.gcfg[g.key].sets.length ? 'lo de Playnido ya estaba puesto' : 'con este nivel ya está como debe (o no hay clave para lo que pide el plan)'}`);
      if (gcr.eng && gcr.eng.err) L.push(`Engine.ini: FALLA ${gcr.eng.err}`);
      if (gcr.upOk === false) L.push('escalado: no está en su archivo con un valor que se sepa: se elige en su menú');
    }
    diagAdd(g, L, true);
  } catch (e) { deps.log(e); }
}
// (lo que el juego ha hecho después con lo escrito -cfgCheck-)
function diagAfter(g, when, rows) {
  const bad = rows.filter(r => r.s !== 'ok');
  diagAdd(g, [`${CFG_WHEN[when] || when}: ${!bad.length ? 'todo sigue como lo dejó Playnido' : bad.length === rows.length ? 'EL JUEGO LO HA DESHECHO TODO' : 'el juego ha deshecho una parte'} · ${rowsTxt(rows)}`]);
}
async function diagText(key) {
  const g = deps.game(key) || { key, title: key }, s = gst(key);
  const head = [`Playnido ${pnVer()} · diagnóstico de los ajustes de ${g.title} (${key}) · ${new Date().toISOString()}`, ...diagGpu(), `FPS objetivo: ${cfg().on ? 'encendido' : 'apagado'} · en este juego: ${modeOf(g, cfg())}`];
  return head.filter(Boolean).join('\r\n') + '\r\n\r\n' + (s.diagTxt || 'Aún no hay nada: ábrelo una vez con FPS objetivo (o pulsa «Cambiar ajustes ahora»).') + '\r\n';
}

// ---------- AFMF (AMD): de todo el PC, encendida mientras haya un juego que la use ----------
// j.afmf: { was: false } -la encendió Playnido: se apaga al cerrar el juego-; sin j.afmf, el usuario ya la tenía encendida y se queda. Si ya
// la encendió Playnido para otro juego abierto, también es de este: la apaga el último que se cierre (afmfHeld). was: null, Playnido se
// cayó justo al encenderla (guess: lo que había, según lo último que se sabía)
const afmfHeld = key => { const run = new Set(deps.running()); return Object.entries(st.journal).some(([k, x]) => k !== key && x && x.afmf && x.afmf.was === false && run.has(k)); };
async function afmfOn(g, j) {
  const mine = afmfHeld(g.key), am = (st.caps && st.caps.amd) || {};
  j.afmf = { was: null, guess: !!(am.afmf && am.afmf.on) }; st.journal[g.key] = j; await saveDisk();   // (apuntado ANTES de tocarla)
  const r = await perfRun(['--amd', 'afmf', '1'], null, 15000);
  if (!r || !r.ok) {
    delete j.afmf; save(true);
    const err = !r ? 'perf.exe sin respuesta' : String(r.err || 'error');
    st.afmfBroken = { at: Date.now(), err }; save();
    log(`${g.title}: AFMF no se ha podido encender (${err}): otra generación; con este driver no se vuelve a probar en unos días`);
    return { ok: false, err };
  }
  if (r.was === true && !mine) { delete j.afmf; save(true); log(`${g.title}: AFMF ya estaba encendida (AMD Software): se usa y se deja como está`); return { ok: true, had: true }; }
  j.afmf = { was: false }; save(true);
  log(`${g.title}: AFMF encendida${mine ? ' (ya encendida por Playnido para otro juego abierto)' : ''}: se apaga al cerrar el juego`);
  return { ok: true };
}
// (al cerrar el juego: apagada otra vez si la encendió Playnido y ningún otro juego abierto la usa. true: hecho -o no había nada que hacer-;
// false: no se ha podido y queda en el diario para luego, como mucho 3 veces)
async function afmfOff(key, j) {
  const a = j.afmf;
  if (!a || a.was === true || (a.was == null && a.guess)) return true;
  if (afmfHeld(key)) { log(`${j.title}: AFMF se queda encendida: otro juego abierto la usa`); return true; }
  const r = await perfRun(['--amd', 'afmf', '0'], null, 15000);
  if (r && r.ok) { log(`${j.title}: AFMF apagada otra vez (como estaba)`); return true; }
  a.tries = (a.tries || 0) + 1;
  log(`${j.title}: AFMF no se ha podido apagar (${(r && r.err) || 'sin respuesta'})${a.tries >= 3 ? ': se deja así (se apaga en AMD Software)' : ': se vuelve a probar luego'}`);
  return a.tries >= 3;
}

// ---------- quitar lo puesto ----------
async function restore(key, why) {
  stopWindow(key);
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
  // (AFMF -AMD-: como estaba)
  const afOk = j.afmf ? await afmfOff(key, j).catch(e => { deps.log(e); return false; }) : true;
  // (la resolución del escritorio subida para la partida -dsr-: la de antes)
  let dsOk = true;
  if (j.dsr && deps.display) {
    const r = await deps.display.setMode(j.dsr.dev, j.dsr.w, j.dsr.h, j.dsr.hz).catch(() => null);
    dsOk = !!(r && r.ok) || (j.dsr.tries = (j.dsr.tries || 0) + 1) >= 3;
    log(`${j.title}: el escritorio ${r && r.ok ? 'otra vez a ' + j.dsr.w + '×' + j.dsr.h : 'no ha vuelto a ' + j.dsr.w + '×' + j.dsr.h + (dsOk ? ': se cambia en Ajustes › Pantalla' : ': se vuelve a probar luego')}`);
  }
  // (AFMF apagada solo en esta partida -afmfDown-: otra vez encendida, salvo que otro juego abierto también la tenga apagada: él la vuelve a poner)
  let adOk = true;
  if (j.afmfDown) {
    const run = new Set(deps.running());
    if (!Object.entries(st.journal).some(([k, x]) => k !== key && x && x.afmfDown && run.has(k))) {
      const r = await perfRun(['--amd', 'afmf', '1'], null, 15000).catch(() => null);
      adOk = !!(r && r.ok) || (j.afmfDown.tries = (j.afmfDown.tries || 0) + 1) >= 3;
      log(`${j.title}: AFMF ${r && r.ok ? 'encendida otra vez (como estaba en AMD Software)' : 'no se ha podido volver a encender' + (adOk ? ': se enciende en AMD Software' : ': se vuelve a probar luego')}`);
    }
  }
  const hadCap = !!j.capPerf;
  if (ok && ahOk && afOk && adOk && dsOk) { delete st.journal[key]; save(true); }
  // (solo queda lo que no se ha podido devolver: el HDR automático o AFMF)
  else if (ok) { for (const f of ['hdrWin', 'res', 'pend', 'capPerf']) delete j[f]; if (ahOk) delete j.ahdr; if (afOk) delete j.afmf; if (adOk) delete j.afmfDown; if (dsOk) delete j.dsr; save(true); }
  if (hadCap) {
    // Incluso si hay que reintentar restaurar el perfil, ya no hace falta el límite global.
    if (st.journal[key]?.capPerf) { delete j.capPerf; save(true); }
    try { await (deps.perf.cancelPreLimit ? deps.perf.cancelPreLimit(key) : deps.perf.reapply()); } catch {}
  }
  return { ok: ok && ahOk && afOk && adOk && dsOk };
}
async function restoreAll(why, all) {
  load();
  const run = new Set(deps.running());
  for (const k of Object.keys(st.journal)) {
    // (el HDR de las apps de vídeo no es de FPS objetivo -apagarlo no lo quita-: se apaga al cerrarse la última app (appSync), al
    // arrancar si quedó puesto y no hay juego abierto, o con «Quitarlo todo ya»)
    if (k === APP_KEY && !all && (why !== 'boot' || run.size)) continue;
    const previous = st.journal[k];
    if (all || !run.has(k)) await one(() => {
      if (!all && (deps.running().includes(k) || st.journal[k] !== previous || (why === 'boot' && launchPending(k)))) return;
      return restore(k,why);
    });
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
function limitNow(key) { load(); const j = st.journal[key]; return j?.plan?.capBy === 'nv' && j.res && !j.capPerf && !j.limitMissing ? (j.userCap ?? j.plan.cap) || null : null; }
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
// genFor(key): la generación de fotogramas del driver puesta en ese juego abierto (Smooth Motion, AFMF) → { mult, name }; null: ninguna.
// (12-12-2026, el usuario: «si activas Smooth Motion o AFMF o lo que sea, muestra los FPS que se tienen con él puesto») el contador de
// lib/perf.js -perf.exe, con ETW- enseña con esto las que se ven y, en «Avanzado», las del juego. Solo si se ha puesto de verdad (did). seen:
// ETW ya cuenta las generadas (Smooth Motion: drvEtwOut). La generación de dentro del juego (OptiScaler, DLSS FG…) ETW la cuenta
function genFor(key) {
  try {
    load(); const j = st.journal[String(key || '')];
    const fg = j && j.plan && !j.plan.bare && j.plan.pick ? j.plan.pick.fg : null;
    if (!DRV_FG[fg] || !(j.did || []).some(x => x && x.k === fg)) return null;
    return { mult: Math.max(2, Math.min(4, j.plan.pick.mult || 2)), name: DRV_FG[fg].name, seen: drvEtwOut(fg) };
  } catch { return null; }
}
// (el objetivo de un juego cambiado con él abierto -menú rápido o su ficha-: en NVIDIA el perfil ya lo leyó al abrirse y vale desde la
// próxima vez; en AMD / Intel el límite lo pone lib/perf.js mientras se juega, así que el nuevo ya -capPerf; liveT, para enseñarlo-. El
// plan apuntado no se toca: lo medido hasta ahora es suyo -learn-, y desde ahora esta partida deja de medirse)
async function liveTarget(key) {
  load();
  const j = st.journal[key], r = runs.get(key), g = deps.game(key);
  if (r && !r.done) { r.done = true; r.liveDone = true; setTimeout(measureSync, 0); }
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
      st.journal[APP_KEY] = { at: Date.now(), title: APP_TITLE, app: true, hdrWin: d.dev }; await saveDisk();   // (antes de encenderlo: si Playnido se cae, se apaga al volver)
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
  const want = [...runs.values()].some(r => !r.done || !r.firstDone);
  deps.perf.want('fpsobj', want ? 'full' : 0);
  if (want && !unStats) unStats = deps.perf.onStats(onStats);
  if (!want && unStats) { unStats(); unStats = null; }
}
// (12-12-2026, «sigue mejorando lo de fps objetivo»: en los registros de este PC ninguna partida había servido para aprender -Dark Souls III,
// Sparking! ZERO: partidas de 2-3 minutos y hacían falta 90 muestras, ~2 min después del primero-) MIN_SAMPLES 45: ~1 minuto de juego
// después del primero, que ya da una mediana estable. Lo que no llega se dice en el registro (y en la ficha, si aún no se ha medido nada)
const MEASURE_FROM = 60e3, MEASURE_FOR = 8 * 60e3, MIN_SAMPLES = 45, FIRST_FROM = 10e3, FIRST_TO = 70e3;
// Algunos controladores limitan los FPS de base y otros cuentan también
// los generados. Probar la base solo si el contador del juego se pasa
// durante varios segundos. Una sola prueba por partida, reversible.
async function watchCap(key,r,z,dt) {
  const j=st.journal[key], p=r.plan, x=p?.pick, T=p?.T, a=r.capTrial;
  if (!j || j.plan!==p || !x || !(x.mult>1) || !(nativeFg(x.fg) || x.fg==='os') ||
      p.capBy!=='perf' || p.manual || p.bare || p.lock || j.liveT || r.out || r.manual || r.noLim ||
      r.learnOff || r.done || a?.busy || a?.done || dt<FIRST_FROM || runs.size!==1 ||
      runs.get(key)!==r || !deps.perf?.reapply || j.capPerf!==(a ? a.base : T)) return;
  const base=Math.floor(T/x.mult);
  if (base<20 || dt-(r.capTime||0)<720) return;
  if (dt-(r.capTime||0)>2500) { r.capCount=0; r.capGood=0; }
  r.capTime=dt;
  // Una vez verificada la salida, un vídeo posterior a media frecuencia
  // no debe devolver el límite que producía el exceso.
  if (a) {
    r.capGood=z.gpu>=25 && Math.abs(z.fps-T)<=Math.max(2,T*.04) ? (r.capGood||0)+1 : 0;
    if (r.capGood>=5) { a.done=true; return; }
  }
  const hit=a ? Math.abs(z.fps-base)<=Math.max(2,base*.04) && z.gpu<85 : z.fps>T+Math.max(2,T*.02);
  r.capCount=hit && z.gpu>=25 && z.gpu<=100 ? (r.capCount||0)+1 : 0;
  if (r.capCount<8) return;
  const trial=r.capTrial={base,busy:true,done:!!a};
  r.capCount=0;
  r.samples=[];
  const s=gst(key);
  delete s.part;
  if (!a) delete s.gLimFull;
  const next=a ? T : base;
  j.capPerf=next;
  save(true);
  let result;
  try { result=await deps.perf.reapply(); } catch(e) { deps.log(e); }
  if (st.journal[key]!==j || runs.get(key)!==r || j.liveT || j.capPerf!==next) return;
  trial.busy=false;
  if (result?.r!=='ok' || (result.n!=null && result.n!==next)) {
    trial.done=true;
    j.capPerf=T;
    save(true);
    await deps.perf.reapply();
    return;
  }
  log(`${j.title}: objetivo ${T} FPS, límite del controlador a ${next} tras 8 lecturas consecutivas ${a?'a la mitad del objetivo':'por encima del objetivo'}.`);
}
function onStats(s) {
  if (s && s.etw) statNow = { etw: s.etw, rtss: !!s.rtss };
  if (!s || !Number.isFinite(s.fps) || !(s.fps > 0) || s.fps > 2000) return;
  const app = path.basename(String(s.app || '')).toLowerCase().replace(/\.exe$/, '');   // (ETW: el nombre del proceso; RivaTuner: a veces la ruta)
  for (const [key, r] of runs) {
    const dt = Date.now() - r.t0;
    const names = (gst(key).exes || []).map(p => path.basename(p).toLowerCase().replace(/\.exe$/, ''));
    if (names.length ? !names.includes(app) : (!app || runs.size > 1)) continue;
    // (el primer minuto -de 10 s a 70 s-, para el registro: lo que da nada más abrirlo, aunque no sirva para aprender)
    if (!r.firstDone && dt >= FIRST_FROM && dt <= FIRST_TO && r.first.length < 120) {
      r.first.push({ fps: s.fps, gpu: s.gpu == null ? -1 : s.gpu, pair: s.pair, t: dt }); r.firstApp = app;
    }
    if (r.done || r.learnOff) continue;
    const sig = r.plan?.sig || st.journal[key]?.plan?.sig;
    if (sig && sig.split('|').includes('bat') !== onBattery()) continue;
    if (names.length && dt<=MEASURE_FROM+MEASURE_FOR) watchCap(key,r,s,dt).catch(e=>deps.log(e));
    if (dt < MEASURE_FROM) {
      // En partidas cortas empezar antes si ya hay carga sostenida del juego.
      if (dt < 30e3 || r.first.length < 12 ||
          !r.first.slice(-12).every(z => z.gpu<=100 && z.fps>=15 && (z.gpu>=65 ||
            (names.length && z.gpu>=35 && Math.abs(z.fps-r.plan?.T)<=r.plan?.T*.03)))) continue;
    }
    if (dt > MEASURE_FROM + MEASURE_FOR || r.samples.length >= 480) { r.done = true; setTimeout(measureSync, 0); continue; }
    if (dt - (r.lastMeasure || 0) < 720) continue;
    r.lastMeasure = dt;
    if (app) r.apps.add(app);
    r.samples.push({ fps: s.fps, gpu: s.gpu == null ? -1 : s.gpu, pair: s.pair });
  }
}
async function learnExes(key) {
  try {
    const l = await deps.gameExes(key);
    if (!l || !l.length) return;
    const s = gst(key); s.exes = s.exes || [];
    const api = l.map(gamecfg.witcherApi).find(Boolean);
    if (api) s.witcherApi = api;
    for (const p of l) if (/\.exe$/i.test(p) && !s.exes.some(x => x.toLowerCase() === p.toLowerCase())) s.exes.unshift(p);
    s.exes = s.exes.slice(0, 6); save();
    // (12-12-2026) el .exe que de verdad está abierto no estaba en el perfil del driver al abrirlo (la primera vez no se sabe cuál es: van los
    // que hay en su carpeta): el límite del perfil no le llega en esta partida, desde la próxima sí. Al registro, una vez por partida
    const j = st.journal[key], r = runs.get(key);
    if (j && j.res && j.plan && j.plan.capBy === 'nv' && r && !r.exeSaid) {
      const inProf = new Set((j.res.profiles || []).flatMap(x => x.exes || []).map(x => path.basename(String(x)).toLowerCase()));
      if (inProf.size && !l.some(p => inProf.has(path.basename(p).toLowerCase()))) {
        r.exeSaid = true;
        log(`${j.title}: su .exe (${l.map(x => path.basename(x)).join(', ')}) no estaba en el perfil del driver al abrirlo: lo del driver -el límite- vale desde la próxima vez${j.plan.gLim ? '; en esta partida, el de sus ajustes (' + j.plan.gLim + ')' : ''}`);
      }
    }
  } catch {}
}
const median = a => { if (!a.length) return 0; const b = [...a].sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; };
// (12-12-2026: el percentil q -0,2: lo que da el 20 % más bajo-)
const pct = (a, q) => { if (!a.length) return 0; const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(b.length * q))]; };
// (lo que cuenta el límite del driver con su generación, por lo medido en una partida: DRV_FG. Sin tope del motor -con él, la mitad es su tope-)
function drvLearn(fg, dv, p, T, base, gpuM, pairs, raw, title) {
  // (por parejas: ETW ve los generados, sea la generación que sea)
  if (pairs > 0.6 && !drvFlag(fg, 'etw')) { st[dv.etw] = true; log(dv.name + ': el contador (ETW) ve también los fotogramas generados'); }
  if (!(p.cap > 0) || p.lock) return;
  const frl = drvFlag(fg, 'frl');
  // (12-12-2026: pasar del límite sin parejas ya no cuenta como verlos: en un PC con AMD en el que el límite no se aplica, 80 con el límite en 60 es eso)
  // (el juego a la mitad del límite sin la GPU al máximo: el límite cuenta los generados; desde ahora, el objetivo entero)
  if (!frl && base > p.cap * 0.4 && base < p.cap * 0.6 && gpuM >= 0 && gpuM < 80) { st[dv.frl] = true; log(dv.name + ': el límite del driver cuenta los fotogramas generados; desde ahora, el límite en el objetivo'); }
  // (y al revés: con el límite en el objetivo, el juego solo pasa de la mitad si el límite va a sus FPS)
  else if (frl && base > p.cap * 0.62 && base * 2 > T * 1.15) { st[dv.frl] = false; log(dv.name + ': el límite del driver va a los FPS del juego (iba a ' + Math.round(base) + ' con el límite en ' + p.cap + '): desde ahora, el límite a la mitad'); }
}
// (12-12-2026, el usuario: «evita que pase eso en ningún juego») la red de seguridad, sea cual sea la causa: un juego con mínimo (floorOf)
// que con la generación del driver se ha quedado por debajo de él sin la GPU al máximo va a cámara lenta: desde la próxima vez, sin ella
function slowCheck(s, title, p, x, base, gpuM, first) {
  if (!(p.floor > 0) || !DRV_FG[x.fg] || !(base > 0)) return false;
  if (base >= p.floor * 0.9 || !(gpuM >= 0 && gpuM < 85)) { delete s.slowSus; return false; }
  // (con solo el primer minuto -first- puede ser un vídeo a 30 FPS: hacen falta dos partidas seguidas; con la partida entera -learn-, una)
  if (first && !s.slowSus) { s.slowSus = 1; save(); return false; }
  delete s.slowSus;
  s.fgSlow = { at: Date.now(), fg: x.fg, base: Math.round(base) }; save();
  log(`${title}: iba a ${Math.round(base)} FPS de los suyos (va a ${p.floor}) con ${DRV_FG[x.fg].name} y la GPU al ${Math.round(gpuM)} %: desde la próxima vez, sin ella`);
  return true;
}
const NOMEAS_MS = 5 * 60e3;
const CAPS = [30, 40, 45, 48, 50, 60, 62, 72, 75, 90, 100];   // (los topes que ponen los juegos y los monitores)
let statNow = null;   // { etw, rtss }: de dónde salen los FPS, de la última línea de perf.exe
const noFpsWhy = () => !statNow ? 'perf.exe no contesta: ¿lo ha bloqueado el antivirus?' : statNow.etw === 'denied' && !statNow.rtss ? 'Windows no deja contarlos: falta el permiso del contador de FPS y RivaTuner no está abierto' : 'el contador no ha visto el juego delante';
const sampleKey = p => [p.sig,p.pick?.key,p.qDrop||0,p.cpuDrop||0,p.qUp||0,p.pick?.mult||1,
  p.upName,!!p.dsr,p.gameMax||0,p.driverMax||0].join('|');
const packSamples = (p,rows) => ({k:sampleKey(p),at:Date.now(),s:rows.map(z=>[z.fps,z.gpu,z.pair??null])});
const unpackSamples = part => part.s.map(([fps,gpu,pair])=>({fps,gpu,pair:pair??undefined}));
const recentSamples = part => Array.isArray(part?.s) && part.s.length<=480 &&
  part.s.every(z=>Array.isArray(z) && Number.isFinite(z[0]) && Number.isFinite(z[1])) &&
  part.at<=Date.now() && Date.now()-part.at<7*864e5;
function qualitySample(p,s,rows) {
  if (!p?.sig || !p.pick || p.bare || p.windowFx || p.manual || p.pendingUp || p.pendingFg ||
      p.comp?.v || p.comp?.ac || p.lock || p.gameMax || p.driverMax || p.dsr || DRV_FG[p.pick.fg]) return false;
  const trial=s.gpuTrial;
  const testing=trial?.sig===p.sig && trial.key===p.pick.key &&
    trial.q===(p.qDrop||0) && trial.plus===(p.qUp||0);
  return model.shortGpuRun(rows,p.T,testing);
}
// Si el lanzador se cierra antes de recibir el fin de partida, conservar
// las lecturas. El archivo del juego solo se ajusta cuando ya está cerrado.
function saveMeasurements() {
  if (!st) return;
  for (const [key,r] of runs) {
    const p=r.plan, s=gst(key);
    if (r.learnOff || r.manual || r.capTrial || r.out || st.journal[key]?.liveT || !p) continue;
    const rows=model.cleanSession(r.samples,p.T);
    if (qualitySample(p,s,rows)) s.part=packSamples(p,rows);
    else if (rows.length>=model.GPU_WINDOW) delete s.part;
  }
  save(true);
}
// Recuperar también una partida corta guardada por una versión anterior.
// Comprobar la firma completa antes de consumirla una sola vez.
function planForPlay(g,options) {
  const p=plan(g,options), key=g.key, s=gst(key), part=s.part;
  if (!recentSamples(part) || part.s.length<model.GPU_WINDOW || part.k!==sampleKey(p) ||
      !foWants(g,cfg()) || runs.has(key) || deps.running().includes(key) || s.genOff ||
      s.meas?.[p.pick.key]?.at>part.at) return p;
  const samples=model.cleanSession(unpackSamples(part),p.T);
  if (!qualitySample(p,s,samples)) return p;
  delete s.part;
  const result=learn(key,{plan:p,title:g.title,samples,t0:part.at-samples.length*1000});
  return result ? plan(g,options) : p;
}
function learn(key,saved=null) {
  // (12-12-2026: en AMD e Intel, sin límite ni AFMF que quitar al cerrarlo -solo sus ajustes, que se quedan-, no hay diario: antes no se aprendía nada)
  const r = saved || runs.get(key), j = saved || (r && r.out ? { title: r.title, plan: r.plan } : null) || st.journal[key] || (r && r.plan ? { title: r.title, plan: r.plan } : null), s = gst(key);
  if (!r || !j || !j.plan) return null;
  // (hay PC en los que el contador de la gráfica de Windows da siempre 0: es no saberlo, no que esté parada)
  r.samples = model.cleanSession(r.samples,j.plan.T);
  { const gz = r.samples.filter(z => z.gpu >= 0).map(z => z.gpu); if (gz.length && median(gz) < 5) r.samples = r.samples.map(z => Object.assign({}, z, { gpu: -1 })); }
  // (el juego ha vuelto a dejar su calidad como estaba nada más abrirse -cfgCheck-: esta partida ha ido con la suya, no con la bajada)
  if (j.plan.qDrop > 0 && s.cfgRes && s.cfgRes.when === 'partida' && s.cfgRes.at >= r.t0) { const q = (s.cfgRes.rows || []).filter(x => qWhy(x.w)); if (q.length && q.every(x => x.s === 'back')) { j.plan.qDrop = 0; delete s.probe; } }
  // (12-12-2026) las partidas cortas se suman: con el mismo plan y los mismos ajustes, lo medido en la anterior (part, como mucho de hace una
  // semana) cuenta en esta. Antes, jugando ratos de dos minutos no se aprendía nunca
  if (j.plan.cpuDrop && s.cfgRes && s.cfgRes.when === 'partida' && s.cfgRes.at >= r.t0 &&
      !(s.cfgRes.rows || []).some(x => x.w === 'qCpu' && x.s === 'ok')) j.plan.cpuDrop = 0;
  if (j.plan.qUp && s.cfgRes?.when === 'partida' && s.cfgRes.at >= r.t0 &&
      !(s.cfgRes.rows || []).some(x => x.w === 'qPlus' && x.s === 'ok')) j.plan.qUp = 0;
  const pk=sampleKey(j.plan), part=s.part;
  if (!(r.manual > 0) && r.samples.length < MIN_SAMPLES) {
    if (r.samples.length >= 8 && recentSamples(part) && part.k===pk) {
      r.samples = model.cleanSession([...unpackSamples(part), ...r.samples],j.plan.T);
      if (r.samples.length >= MIN_SAMPLES) log(`${j.title}: partida corta, sumada a la anterior (${r.samples.length} muestras)`);
    }
  }
  const early=!r.manual && !r.capTrial && !j.liveT && r.samples.length<MIN_SAMPLES && qualitySample(j.plan,s,r.samples);
  const enough=early || r.samples.length>=MIN_SAMPLES;
  if (enough) delete s.part;
  else if (!r.manual && !r.capTrial && !j.liveT && r.samples.length>=8) { s.part=packSamples(j.plan,r.samples); save(); }
  // (12-12-2026: jugado de sobra y casi sin FPS medidos no es una partida corta: en ese PC no se pueden contar -el permiso de Windows sin dar, el
  // antivirus que no deja a perf.exe-. El plan no espera a una medida que no va a llegar: noMeas)
  if (!enough && Date.now() - r.t0 > NOMEAS_MS && !(r.manual > 0)) {
    s.noMeas = { at: Date.now(), n: ((s.noMeas || {}).n || 0) + 1, denied:statNow?.etw === 'denied' && !statNow.rtss }; s.note = 'short'; save();
    log(`${j.title}: ${Math.round((Date.now() - r.t0) / 60e3)} minutos jugados y solo ${r.samples.length} muestras de FPS (${noFpsWhy()}): sin medida, sus ajustes se calculan con más margen`);
    return null;
  }
  if (!enough) {
    log(`${j.title}: partida corta para medirla (${r.samples.length} de ${MIN_SAMPLES} muestras válidas): no se aprende de ella`);
    if (!s.meas || !Object.keys(s.meas).length) { s.note = 'short'; save(); }
    return null;
  }
  delete s.noMeas;
  const p = j.plan, T = p.T, x = p.pick;
  // (con un límite puesto a mano por debajo del objetivo -desde antes de abrirlo o cambiado mientras se jugaba-, lo medido es ese límite)
  if (r.manual || (p.manual > 0 && p.manual < T * 0.95)) { log(`${j.title}: con un límite de ${r.manual || p.manual} FPS puesto a mano, esta partida no se usa para aprender`); return null; }
  // lo que se ve y lo del juego, muestra a muestra (realOf): con la generación del driver -Smooth Motion, AFMF-, por las parejas que ve
  // perf.exe o, sin ellas, lo de serie de cada una (DRV_FG); con DLSS FG y OptiScaler ya va contado (los presenta el propio juego)
  const dv = DRV_FG[x.fg] || null, real = r.samples.map(z => realOf(x.fg, x.mult, z));
  let base = median(real.map(z => z.base));
  const gpuM = median(r.samples.filter(z => z.gpu >= 0).map(z => z.gpu)), pairs = r.samples.filter(z => z.pair === 2).length / r.samples.length;
  if (dv) drvLearn(x.fg, dv, p, T, base, gpuM, pairs, r.noLim ? 0 : median(r.samples.map(z => z.fps)), j.title);
  // (Smooth Motion puesto y en toda la partida ni una pareja: el driver no la ha aplicado a este juego)
  if (dv && pairs < 0.1 && drvEtwOut(x.fg) && r.samples.filter(z => z.pair === 1).length > r.samples.length * 0.8) log(`${j.title}: ${dv.name} estaba puesto y no ha generado fotogramas (${Math.round(base)} FPS, todos del juego)`);
  // (12-12-2026, el usuario, con AMD: «pone que ha detectado que tengo 80 FPS») AFMF encendida pero sin haberla visto generar nunca, y el juego sin estar
  // en ningún límite: lo medido, tal cual. Antes 80 se tomaban por 160 y «llegaba»
  // (con algo de holgura según lo que se vio la última vez: en la frontera, 55 y 57 FPS se leían uno como «no genera» y otro como «llega», y los ajustes
  // subían y bajaban en cada partida)
  const m0 = s.meas && s.meas[x.key] && s.meas[x.key].sig === p.sig ? s.meas[x.key] : null, tolU = !m0 ? 0.06 : m0.lim > 0 ? 0.1 : 0.04;
  const unseen = !!dv && !fgSeen(x.fg) && ![p.cap, p.gLim, p.lock].some(v => v > 0 && Math.abs(base - v) <= v * tolU);
  if (unseen) { real.forEach((z, n) => { z.base = z.out = r.samples[n].fps; }); base = median(real.map(z => z.base)); log(`${j.title}: ${dv.name} está puesta, pero no se ha visto que genere fotogramas: cuentan los ${Math.round(base)} FPS medidos`); }
  if (base >= 66) s.seenHi = Math.max(s.seenHi || 0, Math.round(base));
  slowCheck(s, j.title, p, x, base, gpuM);
  const outs = real.map(z => z.out);
  // (12-12-2026) Te: lo más que puede dar este paso, como en el plan (topOf): en un juego con tope -su motor, lockOf-, el tope por lo que
  // multiplique la generación. Antes era siempre el objetivo: un juego con tope de 60 y objetivo de 120 sin generación posible no «llegaba»
  // nunca, y con la GPU al 39 % no se subía la calidad (se quedaba en «cap60»)
  const gg0 = deps.game(key), lk0 = gg0 ? lockOf(gg0, s) : null;
  const Te = Math.min(T, lk0?.fps > 0 ? lk0.fps * (x.mult || 1) : Infinity,
    p.gameMax || Infinity, p.driverMax || Infinity);
  const stats = model.sessionStats(real,Te,p.slow);
  const {threshold:Tok,reached}=stats;
  const gpuAll = r.samples.filter(z => z.gpu >= 0).map(z => z.gpu);
  const below = r.samples.flatMap((z,i) => outs[i] < Tok ? [{ ...z, out: outs[i] }] : []);
  // Una lectura aislada entre muchas ausentes no demuestra un cuello de botella.
  const know = below.filter(z => z.gpu >= 5).length >= Math.max(3, Math.ceil(below.length / 2)), gBelow = know ? median(below.filter(z => z.gpu >= 5).map(z => z.gpu)) : NaN, gAll = median(gpuAll);
  const {load,spare} = model.gpuBudget(r.samples,below);
  const O = median(outs), rawM = median(r.samples.map(z => z.fps));
  // (18-12-2026) most: en el objetivo y con la GPU por debajo del 95 % la mayor parte de la partida (lib/fpsmodel.js gpuMostly): los bajones
  // del resto -cinemáticas, escenas sueltas- no cuentan como que este paso no llega (plan: missed)
  const most = model.gpuMostly(r.samples,outs,Tok);
  // (un tope aprendido que el juego ya pasa -otra versión, un mod que lo quita-: deja de valer; lo mismo con lo medido del procesador)
  if (s.lock && base > s.lock.fps * 1.1) delete s.lock;
  if (s.cpuLim && base > s.cpuLim.fps * 1.1) delete s.cpuLim;
  s.meas = s.meas || {};
  // (12-12-2026) lim: el tope en el que se ha quedado el juego -el de su motor, el límite puesto (con generación de OptiScaler o del juego,
  // el límite va a lo que se ve: la base es su parte), el de sus ajustes o el de OptiScaler-. Con la GPU lejos del máximo, la gráfica daba
  // más: el plan lo usa (plan, «lo que sobraba de GPU»)
  // (12-12-2026: el de OptiScaler, lo que deja al juego -osLimB: con su generación lo parte él entre dos-)
  const osB = p.osLimB > 0 ? p.osLimB : p.osLim;
  const limC = [p.gameMax / x.mult, p.driverMax / x.mult, lk0 && lk0.fps, x.fg && !(dv && drvHalf(x.fg)) ? p.cap / (x.mult || 2) : p.cap, p.gLim, osB].filter(v => v > 0);
  const lim = limC.find(v => Math.abs(base - v) <= v * 0.06) || 0;
  const lastPower=s.meas[x.key];
  if (lastPower?.sig && lastPower.sig.split('|').includes('bat') !== p.sig.split('|').includes('bat'))
    (s.otherPower ||= {})[x.key]=lastPower;
  s.meas[x.key] = { at: Date.now(), out: Math.round(O), base: Math.round(base),
    target:Te, low:stats.low, lowBase:stats.lowBase, high:stats.high, rough:stats.rough, threshold:Tok,
    sustained:stats.sustained, longest:stats.longest, stressBase:stats.stressBase, gpuLow:know ? Math.round(gBelow) : -1,
    gpuLoad:load, plus:p.qUp || 0, cpu:p.cpuDrop || 0, upName:p.upName || null, mult:x.mult || 1, dsr:!!p.dsr,
    gpu: Math.round(gpuAll.length ? gAll : -1), reached: Math.round(reached * 100) / 100, n: r.samples.length, sig: p.sig, fg: x.fg || null, q: p.qDrop || 0, qRoom:s.qRoom, lim: Math.round(lim), most: most || undefined };
  if (!early && !saved) try { calibAdd(key, gg0, s.meas[x.key], x.key, p.H); } catch (e) { deps.log(e); }
  // (12-12-2026, el usuario: «si ponemos de FPS objetivo un número, no dejes que el juego pase de ese número») el juego por encima del
  // objetivo con el límite puesto: si va a 2, 3 o 4 veces el límite, el límite no cuenta los fotogramas generados (se divide); un poco por
  // encima, se ajusta; si no, el límite no se está aplicando (se apunta). Y si sobra GPU y no llega, se devuelve poco a poco. Smooth Motion
  // tiene lo suyo (smFrlOut, arriba)
  let capNote = null;
  // (12-12-2026) con la generación de fotogramas y el límite del propio juego en la base, el juego se ha quedado en esa base sin la GPU al
  // máximo: la generación no ha doblado (o el límite del juego cuenta también los generados). Desde ahora, el del juego en el objetivo
  // (gLimFull). Solo con las que ETW ve -las del propio proceso-: con Smooth Motion ETW cuenta lo mismo funcione o no
  // (lo mismo con el de OptiScaler -osLim, el mismo número-: si el juego se queda en él sin doblar, desde ahora los dos en el objetivo)
  const limX = [p.gLim, osB].filter(v => v > 0);
  // (12-12-2026: y con Smooth Motion cuando el contador ve todos los fotogramas y ninguno va por parejas: el driver no lo aplica a este juego)
  const solo = x.fg === 'sm' && pairs < 0.1 && r.samples.filter(z => z.pair === 1).length > r.samples.length * 0.8;
  // (clavado en la base del límite, la mitad del objetivo, sin doblar y con la gráfica de sobra: en este juego no genera. Sin ella puede dar más que esa mitad)
  if (solo && limX.some(v => Math.abs(base - v) <= v * 0.06) && (gAll < 85 || (gAll < 94 && r.samples.filter(z => Math.abs(z.fps - base) <= base * 0.02).length > r.samples.length * 0.6))) { s.fgDead = { at: Date.now(), fg: 'sm', base: Math.round(base) }; log(`${j.title}: Smooth Motion no funciona en este juego (se quedaba en ${Math.round(base)} FPS): desde la próxima vez, sin ella`); }
  const profile = p.gc || s.controls?.profile;
  const over = outs.filter(n=>n>T+Math.max(2,T*.02)).length >= Math.max(5,outs.length*.1);
  const staleLimit = countsOutput(s,T,x.fg,x.mult,profile) && over;
  if (staleLimit) delete s.gLimFull;
  // Excluir las cargas, menús y vídeos. Si el mismo límite ya produjo los
  // FPS de salida previstos, una pausa a la mitad no lo invalida.
  const active = r.samples.filter(z=>z.gpu>=25 && z.gpu<85);
  const atBase = active.filter(z=>limX.some(v=>Math.abs(z.fps-v)<=v*.04)).length;
  if (profile!=='witcher3' && !r.capTrial && !p.lock && Te===T && !over &&
      (x.fg==='os' || nativeFg(x.fg)) && limX.some(v=>Math.abs(v*x.mult-T)<=x.mult) &&
      active.length>=MIN_SAMPLES && active.length>=r.samples.length*.75 &&
      atBase>=active.length*.9 && stats.high<T*.7 &&
      outs.filter(v=>v>=Tok).length<3 && !(m0?.lim && m0.high>=Tok)) {
    s.gLimFull = {T,fg:x.fg,mult:x.mult,profile,at:Date.now(),verified:true};
    log(`${j.title}: ${atBase} muestras de juego al límite de base. Probar el límite de salida de ${T} FPS.`);
  }
  // (sin limitador en el PC -AMD / Intel sin el del driver ni RivaTuner: firstLog-, lo medido no dice nada del límite: no se corrige)
  if (r.noLim && j.capPerf > 0) log(`${j.title}: el límite global no se ha podido poner (este PC no tiene con qué): ${Math.round(O)} FPS medidos${p.gLim ? ', con el de sus ajustes en ' + p.gLim : ''}`);
  else if (!early && !saved && p.cap > 0 && !p.manual && !p.bare && !dv && !p.out && !staleLimit && !r.capTrial) {
    const k0 = s.capK && s.capK.T === T && s.capK.fg === (x.fg || null) ? s.capK.k : 1, ratio = O / p.cap, m = Math.round(ratio);
    let k = k0;
    if (O > T * 1.06) {
      if (m >= 2 && m <= 4 && Math.abs(ratio - m) <= 0.12 * m) k = k0 / m;
      else if (ratio < 1.5) k = k0 * T / O;
      else log(`${j.title}: iba a ${Math.round(O)} FPS con el límite en ${p.cap}: el límite no se está aplicando`);
    } else if (k0 < 1 && O < T * 0.88 && !(gAll >= 75)) k = k0 * 1.15;
    k = Math.max(0.2, Math.min(1, k));
    if (Math.abs(k - k0) > 0.005) {
      s.capK = { T, fg: x.fg || null, k: Math.round(k * 1000) / 1000, at: Date.now() };
      log(`${j.title}: límite corregido con lo medido (${Math.round(O)} FPS con el límite en ${p.cap}): ×${s.capK.k}`);
      if (k < k0) capNote = 'over';
    }
  }
  // el siguiente paso (de la lista de candidatos de este plan)
  const g = deps.game(key); if (!g) { save(); return null; }
  // (12-12-2026: lo que se ha medido es con la calidad de esta partida: apuntada antes de calcular, o el plan contaría dos veces lo que falta)
  if (p.gcQ && p.qSig && !(s.q && s.q.sig === p.qSig)) s.q = { drop: p.qDrop || 0, sig: p.qSig, at: Date.now() };
  const pl = plan(g); const cands = pl.cands, i = cands.findIndex(z => z.key === x.key);
  // (12-12-2026) pe: lo que elegiría el plan ahora sin lo aprendido, ya con lo medido en esta partida. Si lo medido dice que sobra (o falta)
  // mucho, se va directo a ese paso en vez de uno por partida (convergía en muchas partidas)
  let pe = null; { const s0 = s.step; delete s.step; try { pe = plan(g); } catch {} finally { if (s0 !== undefined) s.step = s0; } }
  const ie = pe ? cands.findIndex(z => z.key === pe.pick.key) : -1;
  const bajoL = s.bajo?.sig===p.sig ? (s.bajo.l || []).filter(z=>Date.now()-z.at < DEAD_DAYS*864e5) : [];
  const okStep = (key,q,plus) => {
    if (bajoL.some(z=>z.k===key && z.q===q && (z.plus||0)===plus)) return false;
    const m = s.meas[key];
    return !m || m.sig!==p.sig || m.q!==q || (m.plus||0)!==plus ||
      Date.now()-m.at >= DEAD_DAYS*864e5 || (!m.rough && m.reached>=OK_MOST) || (m.most && !p.slow);
  };
  let next = x.key, note = null, jumped = false;
  // (la calidad gráfica del juego -lib/gamecfg.js, q-: qd, los niveles por debajo de la del usuario en esta partida; room, los que quedan)
  const qd = p.gcQ ? p.qDrop || 0 : 0, room = s.qRoom != null ? s.qRoom : Q_MAX;
  const qSet = d => {
    s.q = { drop:d, sig:p.qSig, at:Date.now() };
    if (d>0 && s.qUp?.sig===p.qSig) delete s.qUp;
  };
  // (12-12-2026, el usuario: «en Kingdom Come 2 con objetivo 120 a veces baja hasta 80; me da la sensación de que no has cambiado los
  // ajustes») antes, entre el 60 y el 80 % del tiempo en el objetivo no se cambiaba nada: con bajones a 80 la mitad del rato, ahí se
  // quedaba. Ahora, con la GPU al máximo cuando no llega, más escalado o menos calidad
  // Para planes que ya funcionaron, exigir más evidencia antes de volver a bajar la calidad.
  const protectLows = stats.rough || stats.low < Te * .90;
  const held = m0 && !m0.rough && m0.reached >= OK_MOST && m0.q === (p.qDrop || 0) && (m0.plus||0) === (p.qUp||0);
  const dips = stats.rough || reached < (protectLows ? .9 : held ? OK_HOLD : OK_MOST);
  // Conservar los pasos que no sostuvieron los FPS para no alternar entre dos planes.
  const boost = mode => modeBase(1,p.H,mode,p.up);
  // (18-12-2026) mostly: en el objetivo y con la GPU por debajo del 95 % la mayor parte de lo jugado (most). No en los que van a cámara lenta
  // por debajo de su velocidad -p.slow, Sparking! ZERO-: ahí cada bajón es el juego más lento, no una cinemática. Un paso así ha aguantado:
  // no se apunta como que no llega (bajo) ni bloquea volver a él (okStep, m.most)
  const mostly = !over && most && !p.slow;
  if (dips && know && gBelow >= 88 && !mostly) s.bajo = { sig:p.sig, l:[...bajoL.filter(z=>!(z.k===x.key && z.q===qd && (z.plus||0)===(p.qUp||0))),
    {k:x.key,q:qd,plus:p.qUp||0,at:Date.now()}].slice(-8) };
  // No devolver ajustes que ya se vio que frenaban al procesador.
  if (dips && !(know && gBelow >= 88) && p.gcQ && below.length) s.bajoC = { sig: p.sig, q: Math.max(qd, s.bajoC && s.bajoC.sig === p.sig && Date.now() - s.bajoC.at < DEAD_DAYS * 864e5 ? s.bajoC.q : 0), at: Date.now() };
  const qC = !dips && s.bajoC && s.bajoC.sig === p.sig && s.bajoC.q < qd && Date.now() - s.bajoC.at < DEAD_DAYS * 864e5 ? s.bajoC.q + 1 : 0;
  // (los niveles de calidad que hacen falta -cada uno, ~Q_GAIN más FPS-: por lo que va cuando no llega, hasta lo que basta con algo de margen)
  const bOut = median(below.map(z => z.out)), qNeed = bOut > 0 ? Math.max(1, Math.ceil(Math.log(Tok * 1.06 / bOut) / Math.log(Q_GAIN) - 1e-9)) : 1;
  // (12-12-2026: lo bajado la última vez -probe-, ¿ha dado más FPS? En Sparking! ZERO, con la GPU al 82 % y a 46 de 60, se daba por cosa del procesador sin
  // probar nada. Entre el 80 y el 88 % no está claro: se baja un paso y, si no da al menos un 5 % más, era el procesador: se devuelve -cpuLim-)
  const pb = s.probe && s.probe.sig === p.sig && s.probe.key && (s.probe.key !== x.key || s.probe.q !== qd) ? s.probe : null;
  let pbCpu = false;
  if (pb) {
    const gain = base / pb.base, better = gain >= 1.05 || (pb.reached != null && reached >= pb.reached + 0.1);
    if (pb.try && !better && know && gBelow < 88 && dips) {
      // (q: el nivel que sí había servido, si lo había: con él se queda)
      pbCpu = true; s.cpuLim = { battery: p.sig.split('|').includes('bat'), fps: Math.round(base), cpu: ((st.caps || {}).cpu || {}).name || '', at: Date.now(), proof: true, q: pb.util || 0 };
      log(`${j.title}: con un paso menos da lo mismo (${pb.base} → ${Math.round(base)} FPS del juego): no lo frena la gráfica; se devuelve lo bajado`);
    }
    // (la calidad encontrada sin conocer el juego, bajada con la gráfica al máximo y sin ganar nada: no es lo que parece o el juego no la lee)
    else if (!pb.try && pb.key === x.key && qd > pb.q && gain < 1.02 && gBelow >= 88) {
      const gq = gg0 ? gcOf(gg0, s.exes || (s.tech || {}).exes, s) : null;
      if (gq && gq.q && gq.q.gen) { s.qBad = { at: Date.now(), from: pb.base, to: Math.round(base) }; log(`${j.title}: bajar su calidad no ha dado más FPS (${pb.base} → ${Math.round(base)}): se le devuelve`); }
    }
  }
  // (util: el nivel de calidad que se bajó y sí dio más FPS)
  const util = pb && pb.try && pb.key === x.key && !pbCpu && qd > pb.q && base >= pb.base * 1.05 ? qd : (pb && pb.util) || 0;
  delete s.probe;
  const cpuStep = () => {
    // (14-12-2026, el usuario: «sigue sin cambiar los ajustes… hazlo bien ya») con el procesador frenando, antes no se cambiaba nada más: ahora lo que
    // le carga a él (lib/gamecfg.js qCpuKeys), un nivel por partida y como mucho dos. Si con ese nivel no da al menos un 5 % más -base0, lo de antes-,
    // se devuelve y no se vuelve a probar en 14 días (cpuQBad)
    const gq = gg0 ? gcOf(gg0, s.exes || (s.tech || {}).exes, s) : null, cq = s.cpuQ && s.cpuQ.sig === p.qSig ? s.cpuQ : null, cn = cq ? cq.n || 0 : 0;
    const cBad = s.cpuQBad && s.cpuQBad.sig === p.qSig && Date.now() - s.cpuQBad.at < 14 * 864e5 ? s.cpuQBad.n : Infinity;
    if (gq && gamecfg.qCpuKeys(gq).length && !(p.comp && (p.comp.v || p.comp.ac))) {
      if (cq && (p.cpuDrop || 0) >= cn && cn > 0 && base < (cq.base0 || 0) * 1.05) {
        s.cpuQBad = { sig: p.qSig, n: cn, at: Date.now() };
        if (cn > 1) s.cpuQ = { sig: p.qSig, n: cn - 1, base0: cq.base0, at: Date.now() }; else delete s.cpuQ;
        log(`${j.title}: con lo que carga al procesador ${cn} nivel(es) más bajo no ha dado más FPS (${Math.round(base)} frente a ${cq.base0}): se devuelve uno`);
      } else if (cn < 2 && cn + 1 < cBad && (p.cpuDrop || 0) >= cn) {
        s.cpuQ = { sig: p.qSig, n: cn + 1, base0: Math.round(base), at: Date.now() };
        log(`${j.title}: lo frena el procesador (GPU ${Math.round(gBelow)} %, ${Math.round(base)} FPS del juego): la próxima vez, lo que más le carga -${gamecfg.qCpuKeys(gq).map(kName).slice(0, 6).join(', ')}- ${cn + 1} nivel(es) por debajo de lo tuyo`);
      }
    }
  };
  // Probar una sola mejora con la misma generación de fotogramas. Comparar FPS
  // reales y el tramo lento con la partida anterior antes de conservar el cambio.
  const low = Math.min(stats.lowBase,stats.stressBase || Infinity);
  const trial = s.gpuTrial;
  delete s.gpuTrial;
  const plus = p.qUp || 0;
  const tested = trial && trial.sig === p.sig && trial.key === x.key && trial.q === qd &&
    trial.plus === plus && (!trial.mult || trial.mult===x.mult) &&
    (!trial.upName || trial.upName===p.upName) && Date.now() - trial.at < 14 * 864e5;
  // (18-12-2026, el usuario: «tiene que hacer lo mismo en todos los juegos, en The Witcher 3 nada») con la partida en el objetivo y la GPU
  // por debajo del 95 % la mayor parte del tiempo -most-, la prueba se juzga igual que se decidió: solo se devuelve si bajan los FPS del
  // juego o crecen los bajones con la GPU al máximo -gMiss: bajo el objetivo con la GPU al 88 % o más-. Antes, una prueba de la regla
  // anterior se devolvía por menús y cargas (The Witcher 3: 72 % en el objetivo, GPU al 84 % en los bajones, la misma base: se devolvió)
  const gMiss = below.filter(z=>z.gpu>=88).length/Math.max(1,r.samples.length);
  const gPrev = trial && Number.isFinite(trial.gMiss) ? trial.gMiss : trial ? 1-(trial.reached||0) : 0;
  const rollback = tested && (most
    ? base < trial.base*.95 || gMiss > gPrev+.08
    : !stats.ready && (dips || base < trial.base*.95 ||
    low < trial.low*.9 || reached < trial.reached-.08));
  const paused = s.gpuBackoff?.sig === p.sig && Date.now() - s.gpuBackoff.at < 7 * 864e5;
  // (18-12-2026) under: la GPU por debajo del 95 % casi todo el rato (lib/fpsmodel.js gpuUnder). Con eso y el objetivo cumplido, un paso
  // más de calidad del escalado; la calidad gráfica del juego (detalle) sigue pidiendo lo de antes -spare, P75 por debajo del 90 %-
  // (y su P75, que cuenta los tramos en los que no llega: con la GPU al máximo justo ahí, nada)
  const under = load < GPU_GOAL.max && model.gpuUnder(r.samples);
  // mostly: en el objetivo y con la GPU por debajo del 95 % la mayor parte de la partida (lib/fpsmodel.js gpuMostly), aunque haya bajones
  // en el resto: con eso, solo un paso más de calidad del escalado (improve(true))
  const improve = (most=false) => {
    const lm = most ? model.gpuMostlyLoad(r.samples,outs,Tok) : null;
    if (paused || over || p.dsr || !(most || spare || under) || !(most || stats.ready) || !(base>0) || i<0 ||
        pl.sig!==p.sig || pl.upName!==p.upName || x.mult!==cands[i].mult) return;
    const options = [];
    // La resolución dinámica la regula el propio juego. Solo proponer modos
    // que se puedan escribir sin cambiar la generación ni el límite de FPS.
    if (p.up !== 'dyn' && !(pl.pendingUp && p.up !== 'os')) {
      for (const z of cands.slice(0,i)) {
        if (z.fg!==x.fg || z.mult!==x.mult || !okStep(z.key,qd,plus)) continue;
        if (p.up==='res' && (pl.comp.v || pl.comp.ac) && scalePercent(z.mode)>(s.controls?.scale || 100)) continue;
        options.push({key:z.key,q:qd,plus,cost:boost(x.mode)/boost(z.mode)});
      }
    }
    // Los preajustes de escalado son discretos. Cuando el siguiente por sí
    // solo no aprovecha la GPU, probar también un paso pequeño de detalle.
    // Los dos ajustes forman una sola prueba y se recuperan juntos.
    const modes=p.up==='game' && load<=80 && !pl.comp.v && !pl.comp.ac ?
      options.filter(z=>load*z.cost<GPU_GOAL.min) : [];
    const floor = Math.min(qd,Math.max(qC,util,s.cpuLim?.q || 0));
    const level = plus-qd;
    const bad = s.qUpBad?.sig===p.qSig && Date.now()-s.qUpBad.at<14*864e5 ? s.qUpBad.n : Infinity;
    const steps = s.controls?.details?.length ? s.controls.details : [-2,-1,0,1,2];
    if (!most && spare && p.gcQ && pl.gcQ) for (const n of steps) {
      if (n<=level || n>level+1 || (qd>0 && n>0) || (n>0 && (!p.gcPlus || !pl.gcPlus || n>=bad))) continue;
      const q = Math.max(0,-n), extra = Math.max(0,n);
      if (q<floor || !okStep(x.key,q,extra)) continue;
      const cost=Math.pow(Q_GAIN,n-level);
      options.push({key:x.key,q,plus:extra,cost});
      for (const z of modes) if (okStep(z.key,q,extra))
        options.push({key:z.key,q,plus:extra,cost:z.cost*cost});
    }
    // Priorizar un solo salto de FSR si hay margen. Conservar el
    // límite y la generación, y medir el resultado antes del siguiente salto.
    const higher = st.caps?.gpu?.fam === 'rdna4' && p.upName === 'fsr' &&
      ({p:'b',b:'q'})[x.mode];
    const step = higher && cands.find(z=>z.mode===higher && z.fg===x.fg && z.mult===x.mult);
    // (18-12-2026, el usuario: «que aumente la calidad del reescalado») primero el escalado: el modo de más calidad que deja la GPU en el
    // 90-95 % o, si ninguno cabe, el más cercano (aunque la previsión pase del 95 %: si deja de llegar, rollback lo devuelve). Por mayoría, con
    // la carga de lo jugado en el objetivo (lm: en la escala continua, un salto de verdad y no un 1 %). La calidad del juego (detalle), solo
    // cuando ya no queda escalado que subir y la GPU va sobrada (spare)
    // (upAll: con otro modo de escalado -solo o junto con un paso de detalle, que se prueban juntos-; con FSR en RDNA4, solo el siguiente -step-)
    const upAll = options.filter(z=>z.key!==x.key && (!step || z.key===step.key)), ups = upAll.filter(z=>z.q===qd && z.plus===plus);
    const L = lm>=5 ? lm : load;
    let choice = model.gpuUpgrade(L,upAll) || model.upscaleUpgrade(L,ups);
    if (!choice && !most && spare) choice = model.gpuUpgrade(load,options.filter(z=>z.key===x.key));
    if (!choice) return;
    next = choice.key;
    if (choice.q!==qd) { qSet(choice.q); note='qUp'; }
    if (choice.plus!==plus) {
      s.qUp = {sig:p.qSig,n:choice.plus,at:Date.now()};
      note='qPlus';
    }
    s.gpuTrial = {sig:p.sig, at:Date.now(), key:next, q:choice.q, plus:choice.plus, expected:Math.round(choice.expected),
      base, low, reached, mult:x.mult, upName:p.upName, prev:x.key, prevQ:qd, prevPlus:plus, most:most || undefined, gMiss};
    log(`${j.title}: GPU P75 ${Math.round(L)} %${most ? ' jugando en el objetivo (' + Math.round(load) + ' % en los bajones), por debajo del ' + GPU_GOAL.max + ' % la mayor parte del tiempo' : under ? ', por debajo del ' + GPU_GOAL.max + ' % casi todo el rato' : ''}, previsión ${Math.round(choice.expected)} %. Probar ${next}, detalle ${choice.plus-choice.q} y comprobar los FPS.`);
  };
  if (rollback) {
    next = trial.prev; qSet(trial.prevQ);
    s.qUp = {sig:p.qSig, n:trial.prevPlus, at:Date.now()};
    s.gpuBackoff = {sig:p.sig, at:Date.now()};
    note = 'gpuBack';
    log(`${j.title}: la mejora de imagen redujo el rendimiento. Se recupera ${next}.`);
  } else if (p.dsr && dips) {
    delete s.dsrUp;
    st.dsrBad = {...st.dsrBad,[key]:Date.now()};
    note = 'gpuBack';
  } else if (pbCpu) {
    if (know && gBelow < 80 && base > 0) cpuStep();
    qSet(Math.min(pb.q,room));
    if (cands.some(z=>z.key===pb.key)) next=pb.key;
    note = 'cpu';
  } else if (!dips && (stats.ready || !mostly)) {
    improve();
  } else if (mostly) {
    improve(true);
    if (!s.gpuTrial) log(`${j.title}: la GPU va por debajo del ${GPU_GOAL.max} % la mayor parte del tiempo, pero no se sube el escalado: ${paused ? 'se devolvió uno hace menos de 7 días' : i === 0 ? 'ya está en el de más calidad (' + x.key + ')' : 'los de más calidad ya se probaron y no llegaban'}`);
  } else if (plus>0 && (!know || gBelow>=88)) {
    // Devolver el detalle añadido antes de reducir también la resolución.
    s.qUpBad = {sig:p.qSig,n:plus,at:Date.now()};
    if (plus>1) s.qUp = {sig:p.qSig,n:plus-1,at:Date.now()};
    else delete s.qUp;
    note = 'gpuBack';
  } else {
    // (la gráfica al máximo y no llega: más escalado hasta Rendimiento -Ultra rendimiento ya no está en los pasos-; ya en el último, la calidad
    // del juego por debajo -los niveles que hagan falta, como mucho Q_MAX y hasta su mínimo-)
    const qCan = p.gcQ && qd < Math.min(Q_MAX, room);
    // (12-12-2026, el usuario: «sigues sin cambiar los settings del juego en mi otro PC (AMD), y eso que tengo 80 FPS») la regla: si no llega y hay calidad
    // que bajar, se baja la próxima vez. Con la gráfica al máximo (full), lo que haga falta; si no está claro -la gráfica sin lectura o sin ir al
    // máximo: ese contador de Windows no ve todo el trabajo-, se prueba y solo se devuelve si se demuestra que no da más FPS (probe → cpuLim.proof).
    // Quedan fuera el juego clavado en su propio tope de 30 o 60 y el que está en un límite puesto
    const full = know && gBelow >= 88, tried = !!(s.cpuLim && s.cpuLim.proof && !!s.cpuLim.battery === p.sig.split('|').includes('bat'));
    const flat = r.samples.filter(z => Math.abs(z.fps - rawM) <= rawM * 0.04).length >= r.samples.length * 0.7;
    // (12-12-2026: el tope es el de los FPS del juego -base-, no el de lo que se ve con la generación, y hay más que 30 y 60 -CAPS-: casi todo el rato en el
    // mismo número -un procesador justo no es así- y la GPU leída y lejos del máximo. Sin leerla, solo 30 y 60. Antes valía con estar cerca de 60: un juego
    // al que el procesador no le daba para más quedaba como «tope de 60», y uno con tope de 75 bajaba la calidad dos veces para nada. Sin saber si se ve
    // el doble -la de OptiScaler o la del juego-, lo que está en un límite puesto por Playnido no es un tope del juego)
    const fix = r.samples.filter(z => Math.abs(z.fps - rawM) <= rawM * 0.02).length >= r.samples.length * 0.85;
    const inLim = v => [p.cap, p.gLim, osB, p.osLim].some(l => l > 0 && Math.abs(v - l) <= l * 0.06), near = [...CAPS].sort((a, b) => Math.abs(base - a) - Math.abs(base - b))[0];
    const capped = full || inLim(base) || (x.fg && !(pairs > 0.6) && !dv && inLim(rawM)) || Math.abs(base - near) > near * 0.03 ? 0 : (fix && know && gAll < 85 && gBelow < 85) || (flat && [30, 60].includes(near)) ? near : 0;
    const tryIt = !full && !tried && !capped && !(lim > 0) && below.length > 0, gpuSide = !know || gBelow >= 80;
    // (upCan: el modo del escalado lo pone Playnido; si solo se puede elegir en el menú del juego, la calidad no espera a que el usuario lo haga)
    const gx = gg0 ? gcOf(gg0, s.exes || (s.tech || {}).exes, s) : null, upCan = p.up !== 'game' || !!(gx && (gx.mode || gx.upMode));
    if (spare && know && gBelow < 80) {
      if (capped && (!x.fg || fix)) s.lock = {fps:capped, at:Date.now()};
      if (!capped && !lim && reached < .5 && base > 0) {
        s.cpuLim = {battery:p.sig.split('|').includes('bat'), fps:Math.round(base), cpu:st.caps?.cpu?.name || '', at:Date.now(), proof:tried, q:util};
        cpuStep();
      }
      note = capped ? 'cap' + capped : reached >= .5 ? 'cpuDip' : 'cpu';
    } else if (below.length && (full || (tryIt && gpuSide && (i < cands.length - 1 || qCan)))) {
      const nx = i >= 0 && i < cands.length - 1 ? cands[i + 1] : null;
      const qn = full ? qNeed : know ? 1 : Math.min(2, qNeed);
      if (nx) {
        next = nx.key;
        // (con la gráfica al máximo lo medido es fiable: si el plan dice que hace falta más de un paso, directo a ese)
        if (ie > i + 1) { next = cands[ie].key; jumped = true; }
        // (lo que daría ese paso, desde lo medido ahora: el cálculo puede ser optimista)
        const est = z => (full && stats.rough ? Math.max(O*.75, Math.min(O,stats.low)) : O) * boost(z.mode) / boost(x.mode);
        let c2 = cands.find(z => z.key === next);
        if ((!know || (full && p.up==='res')) && est(c2) < Tok * 1.06) { const ok2 = cands.slice(i + 1).find(z => est(z) >= Tok * 1.06) || cands[cands.length - 1]; if (ok2.key !== next) { next = ok2.key; jumped = true; } c2 = ok2; }
        // (12-12-2026, el usuario: «sigue sin cambiarme los ajustes de Kingdom Come 2 y eso que está sobre 80 fps») si lo medido dice que ni en el
        // último paso -Rendimiento- llega a lo que basta, la calidad del juego baja ya, en la misma vez, y no una partida después
        const o2 = Math.min(est(c2), c2.out > 0 && (pe || pl).src === 'meas' ? c2.out : Infinity);
        if (qCan && !upCan) { qSet(Math.min(Q_MAX, room, qd + qn)); note = full ? 'q' : 'qTry'; }
        else if (qCan && c2 === cands[cands.length - 1] && o2 < Tok * 1.06) {
          const n2 = Math.max(1, Math.ceil(Math.log(Tok * 1.06 / o2) / Math.log(Q_GAIN) - 1e-9));
          qSet(Math.min(Q_MAX, room, qd + (full ? n2 : Math.min(n2, know ? 1 : 2)))); note = full ? 'q' : 'qTry';
        }
      }
      else if (qCan) { qSet(Math.min(Q_MAX, room, qd + qn)); note = full ? 'q' : 'qTry'; }
      else note = 'max';
      if (!full || note === 'q') s.probe = { sig: p.sig, key: x.key, q: qd, base: Math.round(base), reached: Math.round(reached * 100) / 100, gpu: know ? Math.round(gBelow) : -1, at: Date.now(), try: !full || undefined, util: util || undefined };
    }
    // (la gráfica lejos del máximo: el escalado no ayudaría, pero la calidad también descarga al procesador. Un nivel, y se mira si sirve)
    else if (tryIt && qCan && gpuSide) {
      qSet(Math.min(Q_MAX, room, qd + 1)); note = 'qTry';
      s.probe = { sig: p.sig, key: x.key, q: qd, base: Math.round(base), reached: Math.round(reached * 100) / 100, gpu: Math.round(gBelow), at: Date.now(), try: true, util: util || undefined };
    }
    // (entre el 50 y el 75 % en lo que basta con la GPU sin ir al máximo: bajones del procesador o de cargas; ni más escalado ni menos
    // calidad ayudan)
    else if (reached >= 0.5) note = 'cpuDip';
    else {
      // (la GPU no va al máximo y no llega: la CPU o un límite del propio juego. Más escalado no ayuda; la generación sí)
      note = capped ? 'cap' + capped : 'cpu';
      // (clavado con la GPU de sobra: el tope del propio juego. Se apunta para el plan -lockOf-)
      if (capped && (!x.fg || fix)) s.lock = { fps: capped, at: Date.now() };
      // (sin tope, la GPU de verdad lejos del máximo: lo que frena es el procesador. Lo que da -la base, sin la generación- se apunta con su
      // nombre: el plan ya no espera más de ahí -cpuLim-. Y la calidad del juego bajada no hace nada: se devuelve un nivel)
      if (!capped && know && gBelow < 80 && base > 0) {
        s.cpuLim = { battery: p.sig.split('|').includes('bat'), fps: Math.round(base), cpu: ((st.caps || {}).cpu || {}).name || '', at: Date.now(), proof: tried || undefined, q: (tried && s.cpuLim && s.cpuLim.q) || undefined };
        cpuStep();
      }
      if (!x.fg) { const fgc = cands.find(z => z.fg && z.mode === x.mode) || cands.find(z => z.fg); if (fgc) next = fgc.key; }
    }
  }
  // Sin controles de imagen queda la resolución virtual que ya ofrece el
  // controlador. Requiere una partida larga y un modo con margen suficiente.
  const settings = cfg();
  if (!p.dsr && s.dsrUp?.sig===p.sig && (!spare || !stats.ready || next!==x.key || s.gpuTrial)) delete s.dsrUp;
  if (!rollback && !paused && !over && !s.gpuTrial && !p.dsr && !p.gcPlus && deps.display &&
      ['nvidia','amd'].includes(st.caps?.gpu?.vendor) && s.dsrUp?.sig!==p.sig &&
      x.key===cands[0]?.key && next===x.key && !note && stats.ready && spare &&
      Date.now()-r.t0>=10*60e3 && !pl.comp.v && !pl.comp.ac && !resSetting(settings,screenNow(),settings.games[key])) {
    s.dsrUp = {at:Date.now(),sig:p.sig,load};
    note = 'dsrPlus';
  }
  // (lo puesto de calidad, si no ha cambiado, se queda apuntado: medido ya, el plan no lo vuelve a calcular)
  if (p.gcQ && !(s.q && s.q.sig === p.qSig)) qSet(qd);
  note = capNote || note;
  s.step = next; s.stepSig = p.sig; s.note = note;
  s.hist = (s.hist || []).concat([{ at: Date.now(), key: x.key, out: Math.round(O), gpu: Math.round(gAll || -1), reached: Math.round(reached * 100) }]).slice(-12);
  save();
  log(`${j.title}: medido ${Math.round(O)} FPS (${Math.round(reached * 100)} % a ${Math.round(Tok)} o más, objetivo ${T}${Te < T ? ', su tope ' + Te : ''}), GPU ${gpuAll.length ? Math.round(gAll) + ' %' : 'sin lectura'}: ${x.key} → ${next}${jumped ? ' (de una vez, por lo medido)' : ''}${p.gcQ ? `, calidad −${qd} → −${(s.q || {}).drop || 0}${qd || (s.q || {}).drop ? '' : ' (' + (room > 0 ? 'sin bajar' : 'ya al mínimo') + ')'}` : ', sin calidad que se sepa bajar'}${p.out ? ', abierto fuera de Playnido' : ''}${note ? ' (' + note + ')' : ''}`);
  return { next, note };
}
// (el primer minuto, en el registro: los FPS que mide perf.exe -los del juego: con Smooth Motion, en pantalla hay el doble-, la GPU y la
// ventana del juego frente a la pantalla. Una vez por partida)
function firstLog(key, r) {
  if (r.firstDone) return;
  r.firstDone = true; setTimeout(measureSync, 0);
  try {
    const p = r.plan || {}, pk = p.pick || {}, a = r.first.map(z => z.fps), gp = r.first.filter(z => z.gpu >= 0).map(z => z.gpu);
    const dv = DRV_FG[pk.fg] || null;   // (la generación del driver: Smooth Motion o AFMF)
    const rl = r.first.map(z => realOf(pk.fg, pk.mult, z)), bM = median(rl.map(z => z.base)), oM = median(rl.map(z => z.out));
    const gen = !dv ? '' : r.first.some(z => z.pair === 2) || !drvEtwOut(pk.fg) || !r.first.some(z => z.pair === 1) ? `: ${Math.round(bM)} del juego ×2 = ${Math.round(oM)} en pantalla con ${dv.name}` : `: ${dv.name} no está generando`;
    const fps = a.length ? `${Math.round(median(a))} FPS de mediana (mín. ${Math.round(Math.min(...a))}, máx. ${Math.round(Math.max(...a))}, ${a.length} muestras${r.firstApp ? ', ' + r.firstApp + '.exe' : ''})${gen}${gp.length ? `, GPU ${Math.round(median(gp))} %` : ''}${p.T ? `; objetivo ${p.T}, límite ${p.cap || '-'}` : ''}`
      : 'sin FPS medidos (el contador no ha visto el juego delante)';
    // (12-12-2026, el usuario: «siguen sin caparse los FPS… en mi otro PC») con el límite en el limitador global (AMD / Intel, o NVIDIA sin
    // el perfil del juego): con qué lo pone este PC -el driver, RivaTuner- o que no hay con qué (noLim: learn no corrige el límite); y si con
    // todo el juego pasa del objetivo
    const j = st.journal[key];
    let lim = '';
    if (j && j.capPerf > 0) {
      let by; try { const i = deps.perf.info ? deps.perf.info(key) : null; by = i ? i.lim : undefined; } catch {}
      r.limBy = by; r.noLim = by === null;
      lim = by === null ? ` · límite global ${j.capPerf}: este PC no tiene con qué ponerlo (ni el driver ni RivaTuner)${p.gLim ? '; queda el de sus ajustes (' + p.gLim + ')' : ': SIN LÍMITE'}` : by ? ` · límite global ${j.capPerf} con ${by}` : ` · límite global ${j.capPerf}: no se sabe con qué`;
    }
    if (a.length >= 30) slowCheck(gst(key), r.title || key, p, pk, bM, gp.length ? median(gp) : -1, true);
    const over = a.length && p.T && oM > Math.max(p.T, p.slow ? p.floor : 0) * 1.06 ?` · PASA del objetivo (${p.T}): el límite no se está cumpliendo` : '';
    log(`${r.title || key}: primer minuto: ${fps}${lim}${over}${r.win ? ' · ' + r.win.txt : ''}`);
    if (pk.fg === 'os' && r.firstApp) apiCheck(r.firstApp).then(a => {
      if (!a) return;
      const s = gst(key), was = s.run12 && s.run12.v;
      s.run12 = { v: a.d3d12, at: Date.now() }; save();
      if (!a.d3d12) log(`${r.title || key}: en esta partida iba en DirectX 11 (no ha cargado d3d12.dll): OptiScaler no puede generarle fotogramas; la próxima vez, otra generación`);
      else if (was === false) log(`${r.title || key}: ahora va en DirectX 12`);
    }).catch(() => {});
  } catch (e) { deps.log(e); }
}
// Solo los modos del controlador necesitan averiguar durante el arranque
// qué cuenta su limitador. Un menú a media frecuencia no prueba cómo
// cuenta el juego su propia generación.
function liveCheck(key, r, last) {
  if (!r || r.liveDone || r.learnOff || runs.get(key) !== r) return null;
  const j = st.journal[key], p = r.plan || {}, x = p.pick || {};
  if (!j || !j.plan || p.bare || !DRV_FG[x.fg] || p.manual > 0 || r.manual || (r.liveN || 0) >= 2) { r.liveDone = true; return null; }
  const dt = Date.now() - r.t0, w = r.first.filter(z => z.t == null || z.t >= dt - 20e3);
  const a = w.map(z => z.fps), gp = w.filter(z => z.gpu >= 0).map(z => z.gpu);
  if (last) r.liveDone = true;
  if (a.length < 12) return null;
  const m = median(a), gM = gp.length ? median(gp) : -1;
  // (clavado: 3 de cada 4 muestras a menos del 8 % de la mediana; con la GPU al máximo lo que frena es ella, no un límite)
  if (a.filter(v => Math.abs(v - m) <= m * 0.08).length / a.length < 0.75 || gM < 25 || gM >= 80) return null;
  const T = j.liveT || p.T, dv = DRV_FG[x.fg] || null, title = r.title || j.title || key, secs = Math.round(dt / 1000);
  if (dv && p.cap > 0) {
    const base = median(w.map(z => realOf(x.fg, x.mult, z).base));
    // (con tope del motor el límite va siempre a lo que sale -plan-: que el juego vaya a la mitad es su tope, no dice nada del driver)
    if (p.lock) return null;
    const frl = drvFlag(x.fg, 'frl'), half = !frl && base > p.cap * 0.4 && base < p.cap * 0.6;
    const back = frl && base > p.cap * 0.62 && base * 2 > T * 1.15;
    if (!half && !back) return null;
    st[dv.frl] = half;
    const g = deps.game(key); let np = null;
    try { np = g ? plan(g) : null; } catch {}
    const nc = np && np.capBy === p.capBy && np.cap > 0 && np.pick.fg === x.fg ? np.cap : Math.max(20, Math.round(half ? p.cap * 2 : p.cap / 2));
    const live = p.capBy === 'perf' && j.capPerf > 0;
    r.liveN = (r.liveN || 0) + 1;
    log(`${title}: a los ${secs} s, ${Math.round(base)} FPS del juego con el límite en ${p.cap} y la GPU al ${Math.round(gM)} %: ` +
      (half ? `el límite de ${dv.name} cuenta los fotogramas generados (${Math.round(base)} ×2 = ${Math.round(base * 2)} en pantalla, objetivo ${T})` : `el límite de ${dv.name} va a los FPS del juego (pasa del objetivo, ${T})`) +
      `: límite a ${nc}${live ? ', corregido ya en esta partida' : ', desde la próxima vez (el del perfil del driver se lee al abrir el juego)'}`);
    if (live) {
      j.capPerf = nc; j.plan.cap = nc; r.samples = []; save(true);
      Promise.resolve().then(() => deps.perf.reapply()).catch(e => deps.log(e));
    } else save();
    return { k: half ? 'frl' : 'frlBack', cap: nc, live };
  }
  return null;
}
// (11-12-2026, el usuario: «detecta tú directamente a qué juegos no se puede poner OptiScaler») con OptiScaler para la generación, con qué va
// de verdad el juego: un .exe que trae DirectX 12 y 11 puede ir con cualquiera de los dos (lo elige el juego o su menú), y en DirectX 11
// OptiFG no genera nada. Si en la partida no ha cargado d3d12.dll, desde ahora otra generación (plan: run11). null: no se sabe (sin
// permiso para mirar el proceso, ya cerrado…)
function apiCheck(exe) {
  return new Promise(res => {
    const n = String(exe || '').replace(/\.exe$/i, '');
    if (!/^[\w .()+-]{1,80}$/.test(n)) return res(null);
    const ps = `$m = @(); foreach ($p in @(Get-Process -Name '${n.replace(/'/g, "''")}' -ErrorAction SilentlyContinue)) { try { $m += @($p.Modules | ForEach-Object { $_.ModuleName.ToLower() }) } catch {} }; if ($m.Count) { [string]($m -contains 'd3d12.dll') + ' ' + [string]($m -contains 'd3d11.dll') } else { 'none' }`;
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 20000 }, (e, out) => {
      const m = String(out || '').trim().match(/^(True|False) (True|False)$/);
      res(m ? { d3d12: m[1] === 'True', d3d11: m[2] === 'True' } : null);
    });
  });
}
// (¿la ventana del juego ocupa toda la pantalla? 11-12-2026, «el kcd2 se abre en ventana (con bordes)»: para saber si pasa y cuándo.
// Las medidas pueden venir en píxeles de verdad o escalados por Windows: vale si coincide con la pantalla en cualquiera de los dos)
async function winCheck(key) {
  const g = deps.game(key); if (!g) return null;
  const dir = (gameDir(g) || '').toLowerCase(), names = (gst(key).exes || []).map(p => p.toLowerCase());
  const l = await require('./winwatch').listx();
  const w = l.filter(x => x.path && !x.tool && !x.min && x.w >= 320 && x.h >= 200 && (names.includes(x.path.toLowerCase()) || (dir && x.path.toLowerCase().startsWith(dir + '\\'))))
    .sort((a, b) => b.w * b.h - a.w * a.h)[0];
  if (!w) return { txt: 'ventana del juego: no encontrada' };
  const scr = screenNow(); let lw = scr.w, lh = scr.h;
  try { const el = require('electron').screen, d = el.getDisplayNearestPoint({ x: w.x + 20, y: w.y + 20 }); lw = d.size.width; lh = d.size.height; } catch {}
  const near = (a, b) => Math.abs(a - b) <= 2;
  const full = (near(w.w, scr.w) && near(w.h, scr.h)) || (near(w.w, lw) && near(w.h, lh));
  const txt = `ventana ${w.w}x${w.h} en ${w.x},${w.y} (pantalla ${scr.w}x${scr.h}${lw !== scr.w ? ' / ' + lw + 'x' + lh : ''})${full ? '' : ': NO ocupa toda la pantalla (¿en ventana con bordes?)'}`;
  { const s = gst(key); if (!full) { s.winSmall = Date.now(); save(); } else if (s.winSmall) { delete s.winSmall; save(); } }
  return { txt, full };
}
const seenAt = new Map();   // (cuándo se ha visto abrirse cada juego: lo que dura abierto -genCheck- y la partida -cfgByTime-)
// (cuánta calidad queda por bajar, con lo que hay ahora en su archivo: el usuario puede haberla subido en el menú en esta partida. Antes valía lo de al
// abrirlo, y un 0 de entonces -«ya está al mínimo»- dejaba el juego sin bajar nada)
async function qRoomNow(key) {
  const g = deps.game(key), s = gst(key); if (!g) return;
  const gd = gcOf(g, await exesFor(g, s.tech), s); if (!gd || !(gd.q || gd.q2 || gd.rt || gd.effects || gd.second)) { delete s.qRoom; return; }
  const prev = st.gcfg[key] || null; let n = null;
  if (gd.q || gd.q2 || gd.rt || gd.effects) { const cur = await gamecfg.read(gd); if (!cur.none) n = gamecfg.qRoom(gd, cur.vals, prev); }
  if (gd.second) { const ge = await gamecfg.engineOf(gd, []).catch(() => null), cur = ge ? await gamecfg.read(ge) : null; if (cur && !cur.none) n = Math.max(n || 0, gamecfg.qRoom(ge, cur.vals, prev && prev.eng)); }
  if (n == null) delete s.qRoom; else s.qRoom = n;
}
// (lo que la actualización ha visto que no llegaba -load, v5-: sus ajustes, puestos ya con el juego cerrado, para que valgan también desde su tienda)
let prepOn = false;
async function prepLater() {
  if (prepOn || !cfg().on) return; prepOn = true;
  try { for (const [k, s] of Object.entries(st.games)) if (s && (s.prep || s.targetOnClose) && deps.game(k) && !deps.running().includes(k)) { delete s.prep; delete s.targetOnClose; save(); await one(() => prepare(k)).catch(e => deps.log(e)); } } finally { prepOn = false; }
}
let overlay=null;
function stopWindow(key) {
  if (overlay && (!key || overlay.key===key)) { overlay.worker.stop(); overlay=null; }
}
async function startWindow(key,r) {
  const g=deps.game(key), s=gst(key);
  if (!g || !deps.windowHost || compOf(g).v || compOf(g).ac || optiscaler.installed(key)) return;
  const exes=await exesFor(g,s.tech);
  const alive=()=>runs.get(key)===r && deps.running().includes(key) && foWants(g,cfg()) &&
    cfg().games[key]?.windowFx==='yes' && !compOf(g).v && !compOf(g).ac;
  if (!alive()) return;
  stopWindow();
  const report=result=>{
    s.windowStatus={...result,at:Date.now()};
    log(g.title+' · Playnido Capture · '+result.code+(result.scale?' · reescalado':'')+(result.fg?' · FSR FG':''));
    save();
  };
  report({code:'espera'});
  const worker=windowFx.watch({host:deps.windowHost,dir:deps.dir,exes,plan:r.plan.windowFx,report,alive});
  overlay={key,worker};
}
async function onRunning(running, ended, started) {
  load();
  for (const k of ended || []) stopWindow(k);
  for (const k of started || []) {
    seenAt.set(k, Date.now()); osSeen.set(k, Date.now());
    const pd = pendDiag.get(k); pendDiag.delete(k);
    const jj = st.journal[k], fresh = pd && Date.now() - pd.at < 5 * 60e3;
    guards.delete(k);
    if (!jj && !fresh) {
      // (12-12-2026: abierto desde Steam u otro lanzador, o ya lo estaba: antes no se apuntaba nada. Se mide el primer minuto, para el registro)
      const p = await outside(k).catch(e => { deps.log(e); return null; }), g = deps.game(k);
      if (!p || !g || !deps.running().includes(k)) continue;
      const r = { t0: Date.now(), samples: [], apps: new Set(), done: true, first: [], firstDone: false, learnOff: true, liveDone: true, plan: Object.assign({}, p, { out: true }), out: true, title: g.title };
      // (12-12-2026, «sigues sin cambiar los settings»: abierto desde Steam no se medía ni se aprendía nada, así que nunca bajaba. Ahora se mide igual y al
      // cerrarlo quedan sus ajustes puestos para la próxima vez, se abra desde donde se abra)
      if (p.sig && !(p.comp && (p.comp.v || p.comp.ac))) { r.done = false; r.learnOff = false; setTimeout(() => { if (runs.get(k) === r) cfgCheck(k, 'partida').then(c => { r.cfg = c; }).catch(e => deps.log(e)); }, 45e3); }
      runs.set(k, r); measureSync();
      setTimeout(() => learnExes(k), 20e3); setTimeout(() => learnExes(k), 90e3);
      setTimeout(() => { if (runs.get(k) === r) firstLog(k, r); }, FIRST_TO + 5e3);
      continue;
    }
    if (jj && jj.plan && jj.plan.bare && !fresh) continue;
    // (learnOff: sin nada puesto que quitar -solo los ajustes del juego-: se mide el primer minuto, para el registro, pero no se aprende)
    const r = { t0: Date.now(), samples: [], apps: new Set(), done: false, first: [], firstDone: false, learnOff: jj ? !!(jj.plan && jj.plan.bare) : !(pd.plan && !pd.plan.bare && pd.plan.pick), plan: (jj && jj.plan) || pd.plan, title: (jj && jj.title) || pd.title };
    runs.set(k, r);
    if (r.plan?.windowFx) {
      r.learnOff=true; r.done=true; r.liveDone=true; r.firstDone=true;
      startWindow(k,r).catch(e=>deps.log(e));
      continue;
    }
    // (12-12-2026: y a los 4 minutos, para los que tardan en enseñar su ventana -compilan sombreadores-)
    setTimeout(() => learnExes(k), 20e3); setTimeout(() => learnExes(k), 90e3); setTimeout(() => learnExes(k), 240e3);
    setTimeout(() => { if (runs.get(k) === r) winCheck(k).then(w => { r.win = w; }).catch(() => {}); }, 25e3);
    // (12-12-2026: ¿lo puesto en sus ajustes sigue ahí? -cfgCheck: juegos, lanzadores o Steam Cloud que los vuelven a escribir al abrirse-)
    setTimeout(() => { if (runs.get(k) === r) cfgCheck(k, 'partida').then(c => { r.cfg = c; }).catch(e => deps.log(e)); }, 45e3);
    setTimeout(() => { if (runs.get(k) === r) firstLog(k, r); }, FIRST_TO + 5e3);
    // (12-12-2026: el límite que cuenta los fotogramas generados -«30x2»-, ya en esta partida: liveCheck)
    for (const [ms, last] of [[30e3, false], [50e3, false], [FIRST_TO - 2e3, true]]) setTimeout(() => { try { liveCheck(k, r, last); } catch (e) { deps.log(e); } }, ms);
  }
  for (const k of ended || []) {
    const t0 = seenAt.get(k); seenAt.delete(k); lastLaunch.delete(k);
    if (st.games[k]) st.games[k].endAt = Date.now();   // (cfgLocate: si no se encontraron sus ajustes, otra vez la próxima)
    // (12-12-2026: lo que el usuario ha elegido en su menú en esta partida, antes que nada -upLearnEnd-)
    if (upSnap.has(k)) await upLearnEnd(k).catch(e => deps.log(e));
    if (runs.has(k)) {
      const r = runs.get(k);
      if (!r.firstDone) firstLog(k, r);
      if (!r.learnOff) { await qRoomNow(k).catch(e => deps.log(e)); try { learn(k); } catch (e) { deps.log(e); } }
      runs.delete(k);
    }
    if (st.journal[k]) await one(() => restore(k, 'ended'));
    // (FPS objetivo quitado de este juego -o de todos- mientras se jugaba: lo que dejó en él, ahora que está cerrado)
    const g = deps.game(k);
    if ((st.gcfg[k] || optiscaler.isAuto(k)) && (!g || !foWants(g, cfg()))) await one(() => unsetGame(k, 'off')).catch(e => deps.log(e));
    // (12-12-2026) lo genérico de sus ajustes, fuera si se ha cerrado enseguida otra vez (genCheck); y, si no se sabía dónde están sus
    // ajustes, se buscan en lo que ha escrito durante la partida (desde que se le dio a Jugar), de fondo
    if (t0) {
      const ms = Date.now() - t0, gs0 = gst(k), la = gs0.last && gs0.last.at;
      await one(() => genCheck(k, ms)).catch(e => deps.log(e));
      await osCheck(k, ms, (la && la <= t0 && t0 - la < 10 * 60e3 ? la : t0) - 2000).catch(e => deps.log(e));
      const from = (la && la <= t0 && t0 - la < 10 * 60e3 ? la : t0) - 15e3, to = Date.now() + 5e3;
      if (g && (foWants(g, cfg()) || st.gcfg[k])) setTimeout(() => afterClose(k, from, to, ms).catch(e => deps.log(e)), CLOSE_WAIT);
    }
  }
  measureSync();
  // (RTX HDR en las apps de vídeo: lo que se dejó para cuando no hubiera juego -encenderlo o apagarlo-, ya)
  if ((ended || []).length && !deps.running().length && (cfg().hdrApps || st.journal[APP_KEY])) appSync('games').catch(e => deps.log(e));
}

// ---------- para la interfaz (Ajustes › FPS objetivo, la ficha del juego y el menú rápido) ----------
let panelReading = null;
async function info(refreshPanel = false) {
  const c = cfg(), cp = await caps().catch(() => null), f = feats(cp || {}), scr = screenNow();
  load();
  // Tanto los juegos de tiendas como los añadidos heredan el ajuste general.
  if (handheldOn(c) && (refreshPanel || !panelReading)) panelReading = await perfRun(['--panel'],null,3000);
  const gm = {};
  const hdrGames=Object.fromEntries(Object.entries(c.games||{}).filter(([,v])=>['yes','no'].includes(v?.hdr)).map(([k,v])=>[k,v.hdr==='yes']));
  for (const [k,gs] of Object.entries(c.games || {})) if (gs?.mode === 'on' || gs?.mode === 'off') gm[k] = gs.mode;
  for (const id of NOT_GAME) gm['steam:' + id] = 'off';
  const raw = Object.assign({}, DEF, deps.readJ('config.json', {}).fpsObj || {});
  return { on: !!c.on, ask: !!raw.on && needAck(raw), needAck: needAck(raw), fps: targetOf(c, scr), fpsSet: c.fps || 0, res: resOf(c, scr), resSet: c.res || 0, fg: c.fg !== false, os: !!c.os, osAvail: optiscaler.ENABLED,
    screen: scr, panel:handheldOn(c) ? panelReading : null, portable:portableInfo(c,scr), fpsOpts: fpsOptions(scr), resOpts: resOptions(scr), gpu: cp && cp.gpu ? { name: cp.gpu.name, vendor: cp.gpu.vendor, fam: cp.gpu.fam, vram: cp.gpu.vram } : null, cpu: cpuInfo(cp),
    gpuGoal:GPU_GOAL, driver: cp && cp.nv ? cp.nv.driver : 0, feats: f, active: Object.keys(st.journal).map(k => ({ key: k, title: st.journal[k].title, app: !!st.journal[k].app })), gm,
    // (kept: los juegos con algo de FPS objetivo que se queda entre partidas -sus ajustes, OptiScaler puesto por él-; «Quitarlo todo ya» lo quita)
    kept: [...new Set([...Object.keys(st.gcfg), ...(optiscaler.ENABLED ? optiscaler.list().filter(x => x.auto).map(x => x.key) : [])])].map(k => ({ key: k, title: (deps.game(k) || {}).title || (optiscaler.list().find(x => x.key === k) || {}).title || k })),
    osGames: optiscaler.ENABLED ? optiscaler.list() : [], osLinks: optiscaler.LINKS, osVer: optiscaler.VERSION, hdrGames, hdr: !!c.hdr, hdrCan: hdrCan(cp || {}),
    // (hdrKind: el HDR de los juegos en este PC -'rtx', 'auto' (el de Windows) o null-; hdrNo: por qué no)
    hdrKind: hdrKindOf(cp || {}), hdrNo: hdrNo(cp || {}), hdrApps: !!c.hdrApps, appHdr: await appHdrInfo(cp).catch(() => ({ can: { ok: false, why: 'nogpu' } })) };
}
// Los ajustes del juego, para su ficha (12-12-2026, el usuario: «Sigue sin cambiar los settings de los juegos»): el archivo, lo cambiado -antes, ahora,
// y si al leerlo otra vez sigue puesto- y, si no se ha podido, por qué (st) y qué tocar en su menú (ask).
//  st: ok | nada (no hace falta cambiar nada: need false) | nuevo (el juego aún no ha escrito su archivo) | no (no se encuentra) | ro (se sabe cuál es
//  y no se puede cambiar) | bin (en un archivo binario o cifrado) | sin (ninguna clave que se sepa poner) | busy | err (e: perm, write, verify…) | comp (competitivo o con
//  antitrampas: su calidad no se toca)
//  ask: [{ k: la clave, w: qué es, v: a qué }] -las que el juego ha dejado otra vez como estaban y las de las que no hace caso-
function cfgView(g, s, p) {
  if (notGame(g)) return null;
  try {
    const a = s.cfgAuto || null, rec = st.gcfg[g.key] || null, R = rec && s.cfgRes ? s.cfgRes : null, ex = s.exes || (s.tech || {}).exes;
    const gd = gcOf(g, ex, s), all = gamecfg.find(g, ex, cfgAutoOf(s)), e = s.cfgErr && s.cfgErr.e;
    const row = r => ({ k: kName(r.k), p: r.p, v: r.v, n: r.n, s: r.s, w: r.w,
      api:rec?.id === 'witcher3' && rec.eng ? r.second ? 'DX11' : 'DX12' : null });
    // (preset: la calidad general puesta en «personalizada» para que el juego lea los grupos -Kingdom Come II-: no es un ajuste más bajado; si el juego
    // la devuelve, se pide sin el número)
    const rows0 = R ? (R.rows || []).map(row) : [], rows = rows0.filter(r => !(r.w === 'preset' && r.s === 'ok'));
    const ask = rows.filter(r => r.s === 'back' || r.s === 'other').map(r => ({ k: r.k, w: r.w, v: r.w === 'preset' ? null : r.v }));
    // (de las que no hace caso, solo las que ya no van por otro lado: en Unreal, la escala, el límite y el VSync pasan a su Engine.ini, y la
    // calidad, a la sección propia del juego)
    const viaCv = k => gd && gd.cv && Object.values(gd.cv).some(x => x.key === k), viaOwn = k => /^sg\./.test(k) && gd && (gd.q2 || (gd.q && gd.q.gen));
    for (const k of deadOf(s)) if (!viaCv(k) && !viaOwn(k) && !ask.some(x => x.k === kName(k))) ask.push({ k: kName(k), w: 'dead', v: null });
    const file = (R && R.file) || (rec && rec.file) || (s.cfgErr && s.cfgErr.file) || (s.cfgSeen && s.cfgSeen.file) || (a && a.file) || (s.cfgMiss && s.cfgMiss.file) || null;
    const sv = e === 'busy' ? 'busy' : e === 'none' || s.cfgMiss ? 'nuevo' : e && e !== 'part' ? 'err' : s.cfgLost ? 'deaf' : rows.length ? 'ok' : a && a.note ? 'ro' : !all ? (a && a.none ? (/binario o cifrado/.test(a.why || '') ? 'bin' : /aún no ha guardado|todavía no ha creado/.test(a.why || '') && !s.endAt ? 'nuevo' : 'no') : 'mirar') : !gamecfg.hasAny(gd) ? (p.comp.v ? 'comp' : 'sin') : 'nada';
    // (need: con lo de ahora no llega -medido- o el plan quiere bajar la calidad)
    const m = s.meas && s.meas[p.pick.key], need = !!(p.qDrop || (m && m.reached < OK_MOST));
    return { st: sv, e: e || null, file: file ? homeOut(file) : null, file2: R && R.file2 ? homeOut(R.file2) : null, rows, when: R ? R.when : null, at: R ? R.at : 0, ask: ask.slice(0, 8), need, out: !!(s.outAt && (!s.last || s.outAt > s.last.at)) };
  } catch (e) { deps.log(e); return null; }
}
// La línea de su ficha (12-12-2026): qué se ha cambiado en el juego o por qué no. { k, n }: low, cambiado; next, se cambia la próxima vez; end, al
// cerrarlo; try, probando si sirve; cpu, se probó y no servía; min, ya al mínimo; ok, llega; new, sin medir; cap; lim; y lo que le pase a su archivo -cfgView.st-
function sayOf(key, s, p, v) {
  const m = s.meas && ((s.meas[p.pick.key]?.sig === p.sig && s.meas[p.pick.key]) || Object.values(s.meas).filter(v => v && v.sig === p.sig).sort((a, b) => (b.at || 0) - (a.at || 0))[0]) || null, fps = m ? m.out : 0, o = { fps, T: p.T, ok: !!(m && !m.rough && m.q > 0 && m.reached >= OK_MOST) };
  if (!v) return null;
  const low = v.rows.filter(r => r.s === 'ok' && (qWhy(r.w) || r.w === 'qCpu')).length, run = deps.running().includes(key);
  if (low) return Object.assign(o, { k: m && s.note === 'qTry' || (m && s.probe && s.probe.try) ? 'try' : 'low', n: low });
  if (['comp', 'err', 'deaf', 'bin', 'ro', 'no', 'sin', 'nuevo', 'busy'].includes(v.st)) return Object.assign(o, { k: v.st });
  if ((p.qDrop > 0 || p.cpuDrop > 0) && s.qRoom !== 0) return Object.assign(o, { k: run ? 'end' : 'next' });
  if (!m) return Object.assign(o, { k: s.noMeas ? 'noMeas' : 'new' });
  if (!m.rough && m.reached >= OK_MOST) return Object.assign(o, { k: 'ok' });
  if (/^cap/.test(s.note || '') || (p.lock && p.lock < p.T)) return Object.assign(o, { k: 'cap' });
  if (p.cpuLim) return Object.assign(o, { k: 'cpu' });
  if (p.gcQ && s.qRoom === 0) return Object.assign(o, { k: 'min' });
  return Object.assign(o, { k: p.gcQ ? 'next' : 'sin' });
}
async function gameInfo(key,settled = false) {
  const g = deps.game(key); if (!g) return { error: 'nogame' };
  load();
  const scan = tech(g).catch(() => null);
  if (settled) await locating.get(key)?.catch(e => deps.log(e));
  const inspect = !settled && foWants(g,cfg()) && !deps.running().includes(key) && !notGame(g)
    ? scan.then(async t => cfgLocate(g,t,await exesFor(g,t),CFG_FIRST)).catch(e => deps.log(e)) : null;
  await Promise.all([caps().catch(() => null), scan, Promise.race([inspect,sleep(600)]),
    Promise.race([steamInfo(g),sleep(1500)]).catch(() => null)]);
  const c = cfg(), s = gst(key), gs = c.games[key] || {}, scr = screenNow();
  const available = launchOptions(g);
  let p = plan(g,available);
  if (inspect && locating.has(key) && DRV_FG[p.pick.fg]) {
    // No anunciar aún una alternativa de driver mientras se buscan los controles del juego.
    await Promise.race([inspect,sleep(1800)]);
    p = plan(g,available);
    if (locating.has(key) && DRV_FG[p.pick.fg]) {
      p = plan(g,{...available,noFg:true});
      p.hints = p.hints.filter(h => h !== 'fgSlow');
    }
  }
  const scanning = !!inspect && locating.has(key);
  const rec = st.gcfg[key];
  if (rec) {
    const rows = await cfgRows(key);
    s.cfgRes = {at:Date.now(),when:'leído',file:rec.file,file2:rec.eng?.file,rows:rows.slice(0,40)};
    if (rows.some(x => x.w === 'fg' && x.s !== 'ok') && nativeFg(p.pick.fg)) s.pendingFg = p.pick.fg;
  }
  if (s.pendingFg && s.pendingFg === p.pick.fg) {
    const fallback=plan(g,{...available,noNativeFg:true});
    Object.assign(p,fallback,{pendingFg:fallback.pick.fg ? null : s.pendingFg});
    p.hints = p.hints.filter(h => h !== 'fgSlow');
  }
  // (le hará falta OptiScaler y aún no está descargado: ya, de fondo, para que esté al abrir el juego)
  p.forecast = model.forecast(p);
  if (p.osNeed && c.on && modeOf(g, c) !== 'off') optiscaler.prefetch().catch(() => {});
  const osi = optiscaler.ENABLED ? await optiscaler.status(g, osCtx(g, p)).catch(() => null) : null;
  // (12-12-2026: uno puesto a mano o con un mod -no lo ha puesto Playnido-: para poder quitarlo desde aquí. Buscándolo por toda la carpeta
  // del juego -osRoot-: en Unreal va en <Proyecto>\Binaries\Win64. osMan: el de Playnido, también si se quedó a medio quitar)
  let osForeign = false;
  if (optiscaler.ENABLED) try { const ex = await exesFor(g, s.tech); osForeign = (await optiscaler.foreign(key, [gameDir(g), ...ex.map(e => path.dirname(e))].filter(Boolean), osRoot(g))).some(x => x.files.length + x.dirs.length > 0); } catch {}
  const osMan = optiscaler.ENABLED && optiscaler.list().some(x => x.key === key), cv0 = cfgView(g, s, p), raw = Object.assign({}, DEF, deps.readJ('config.json', {}).fpsObj || {});
  // (el objetivo de este juego: fpsSet / resSet = lo elegido en su ficha -0, nada-; fpsDef / resDef = lo de serie -Ajustes o la pantalla-)
  return { key, scanning, preparingTarget:targetJobs.has(key), targetOnClose:!!s.targetOnClose, suggestion:model.targetSuggestion(p,fpsOptions(scr)), title: g.title, on: !!c.on, mode: modeOf(g, c), custom: g.store === 'custom', fgSet: gs.fg || 'auto', fgAllowed:c.fg !== false, comp: p.comp, plan: p,
    fpsSet: +gs.fps > 0 ? +gs.fps : 0, resSet: +gs.res > 0 ? +gs.res : 0, fpsDef: targetOf(c, scr), resDef: resOf(c, scr), portable:portableInfo(c,scr), fpsAll: handheldOn(c) ? powerProfile(c,scr).fps : +c.fps || 0, resAll: resSetting(c,scr),
    fpsOpts: fpsOptions(scr), resOpts: resOptions(scr), screen: scr, nv: limitInProfile(), cpu: cpuInfo(st.caps),
    tech: s.tech ? { dlss: !!(s.tech.dlss || s.tech.sl), dlssg: !!s.tech.dlssg, fsr: !!s.tech.fsr, fsrfg: !!s.tech.fsrfg, xess: !!s.tech.xess, xefg: !!s.tech.xefg, ac: s.tech.ac || [] } : null,
    // (11-12-2026: lo puesto en los ajustes del propio juego -gcfg-, si su ventana no ocupaba la pantalla la última vez -winSmall- y si hay
    // algo de FPS objetivo que se queda entre partidas -set: los ajustes del juego, OptiScaler puesto por él-, para «Volver a calcular»)
    windowSelected:gs.windowFx==='yes', windowAvailable:!!deps.windowHost && !!windowFx.engine(),
    windowStatus:s.windowStatus || null,
    gpuGoal:GPU_GOAL, gpuTrial:!!s.gpuTrial && s.gpuTrial.sig===p.sig && s.gpuTrial.key===p.pick.key &&
      s.gpuTrial.q===p.qDrop && s.gpuTrial.plus===p.qUp,
    selectedCfg: s.cfgAuto?.src === 'selected',
    pausedSettings: !!s.genOff && !p.comp.v && !p.comp.ac && !s.tech?.ac?.length,
    gcfg: st.gcfg[key] ? { why: Object.values(st.gcfg[key].why || {}) } : null, winSmall: !!s.winSmall, cfg: cv0, say: sayOf(key, s, p, cv0), ask: !!raw.on && needAck(raw), set: !!(st.gcfg[key] || optiscaler.isAuto(key)),
    req: requirements(g) || null,
    noMeasure: s.noMeas ? s.noMeas.denied ? 'permission' : 'missing' : null,
    recent:Object.values(measurements(s,onBattery())).filter(m=>m?.out > 0 && String(m.sig||'').split('|').includes('bat') === onBattery() && String(m.sig||'').split('|')[2] === p.gpu.name).sort((a,b)=>b.at-a.at)[0] || null,
    last: s.last || null, meas: Object.values(measurements(s,onBattery())).filter(m => m?.sig === p.sig).sort((a,b) => b.at-a.at)[0] || null, note: s.note || null, hist: (s.hist || []).slice(-3),
    applied: !!st.journal[key], running: deps.running().includes(key), os: osi, osOn: !!c.os, osNo: gs.os === 'no', osBad: !!s.osBad, osWarn: !!(gamecfg.known(g, s.exes) || {}).noOs, osForeign, osMan,
    // (appliedT: el objetivo con el que va ahora, si está abierto con lo suyo puesto: si se cambia, en NVIDIA vale desde la próxima vez)
    appliedT: st.journal[key] && st.journal[key].plan && !st.journal[key].plan.bare ? st.journal[key].liveT || st.journal[key].plan.T : 0,
    hdrSet: gs.hdr === 'yes' || gs.hdr === 'no' ? gs.hdr : 'auto', hdrOn: hdrOf(g, c), hdrAll: !!c.hdr, hdrCan: hdrCan(st.caps || {}), hdrKind: hdrKindOf(st.caps || {}), hdrNo: hdrNo(st.caps || {}), hdrApplied: !!(st.journal[key] && st.journal[key].plan && st.journal[key].plan.hdr) };
}
// (dónde buscar un OptiScaler puesto a mano: toda la carpeta del juego -lib/optiscaler.js, foreign-. En los añadidos a mano no: su carpeta,
// la de su .exe, puede ser una con muchos juegos, y se quitaría el de otro)
const osRoot = g => g && g.store !== 'custom' && !String(g.key || '').startsWith('custom:') ? gameDir(g) : null;
// (lo que va en el OptiScaler.ini de un juego con este plan -lib/optiscaler.js configure-: lim, su límite de FPS; lat, la latencia -Reflex
// por fakenvapi en AMD e Intel- con su generación o con su límite. Nunca en competitivos: ahí no hay OptiScaler)
function osConf(p, gpu, t) { return { expedition: p.gc === 'e33', mode: p.up === 'os' ? p.pick.mode : null, fg: p.pick.fg === 'os', vendor: gpu.vendor, fam: gpu.fam, tech: t, lim: p.osLim || 0, lat: !(p.comp && p.comp.v) && (p.pick.fg === 'os' || p.osLim > 0) }; }
// (lo que OptiScaler necesita saber del juego para decir si se puede y dónde va)
function osCtx(g, p) { const s = gst(g.key); return { comp: p.comp, tech: s.tech || {}, gpu: p.gpu && p.gpu.vendor ? p.gpu : (st.caps && st.caps.gpu) || {}, dir: gameDir(g), exes: null, title: g.title, run11: !!(s.run12 && s.run12.v === false && Date.now() - (s.run12.at || 0) < 30 * 864e5) }; }
// El menú rápido (la tarjeta del juego abierto): lo puesto ahora, en corto
function qcInfo(key) {
  load();
  const c = cfg(), j = st.journal[key], g = deps.game(key);
  if (!c.on || !g) return { on: false };
  const s = gst(key), scr = screenNow(), gs = c.games[key] || {}, o = fpsOptions(scr);
  // (10-12-2026: el objetivo de este juego se cambia también aquí -T, con − y +-; nv: en NVIDIA vale desde la próxima vez que se abra.
  // Con FPS objetivo, su objetivo es el límite: el puesto a mano no cuenta -plan-)
  // (11-12-2026: lo que ha hecho Playnido y lo que le falta al usuario -did / todo-, y la gráfica, para llamar a cada cosa por su nombre:
  // DLSS, FSR o XeSS)
  const lt = s.last && !(s.last.plan && s.last.plan.bare) ? s.last : null;
  return { on: true, mode: modeOf(g, c), T: targetOf(c, scr, gs), auto: !(+gs.fps > 0), hz: Math.round(scr.hz || 60), min: o[0], max: o[o.length - 1], nv: limitInProfile(),
    vendor: (((st.caps || {}).gpu) || {}).vendor || null, rtx: /^rtx/.test((((st.caps || {}).gpu) || {}).fam || ''),
    applied: j && j.plan && !j.plan.bare ? { pick: j.plan.pick, gLim:j.plan.gLim || 0, pending:!!s.targetOnClose, T: j.liveT || j.plan.T, H: j.plan.H, cap: j.capPerf > 0 ? j.capPerf : j.plan.cap, src: j.plan.src, up: j.plan.up, upName: j.plan.upName || null, osOut: j.plan.osOut || null, err: j.err || null, os: !!j.os } : null,
    did: j && j.did ? j.did : lt && lt.did || [], todo: j && j.todo ? j.todo : lt && lt.todo || [],
    last: s.last ? { err: s.last.err || null } : null, lock: (lockOf(g, s) || {}).fps || null };
}
function forget(key) {
  const s = gst(key);
  delete s.dsrUp;
  for (const k of ['step', 'stepSig', 'meas', 'note', 'hist', 'tech', 'steam', 'exes', 'last', 'osFail', 'smOff', 'winSmall', 'run12', 'q', 'cpuQ', 'cpuQBad', 'qRoom', 'cfgLost', 'upLearn', 'upAsk', 'gLimFull', 'exeScan', 'fgSlow', 'slowSus', 'seenHi', 'ownOff', 'osBad', 'osQuick', 'osOk', 'cfgDead', 'cfgRes', 'cfgErr', 'cfgMiss', 'probe', 'gpuTrial', 'gpuBackoff', 'qUp', 'qUpBad', 'qBad', 'noMeas', 'cpuLim', 'capK', 'part', 'lock', 'prep', 'ownOff', 'genQuick', 'bajo', 'bajoC', 'fgDead']) delete s[k];
    // (12-12-2026: y lo que este juego aportaba a la corrección de los demás -calibAdd-)
    for (const n of Object.keys(st.calib || {})) if (Array.isArray(st.calib[n])) st.calib[n] = st.calib[n].filter(x => x && x.k !== key);
  save(true);
}
async function chooseSettings(key, reset) {
  const g = deps.game(key);
  if (!g || notGame(g) || !foWants(g,cfg())) return {problem:'Activa FPS objetivo para este juego.'};
  const s = gst(key), c = compOf(g);
  if (deps.running().includes(key)) return {problem:'Cierra el juego antes de cambiar el archivo.'};
  if (!reset && (s.genOff || c.v || c.ac || s.tech?.ac?.length)) return {problem:'Los ajustes genéricos están desactivados para este juego.'};
  let file;
  if (!reset) {
    const {dialog} = require('electron');
    const result = await dialog.showOpenDialog({title:'Elige los ajustes gráficos de ' + g.title,
      properties:['openFile'], filters:[{name:'Ajustes',extensions:['ini','cfg','vcfg','json','jsonc','json5','xml','txt','config','conf','settings','prefs','options','lua','yaml','yml','toml','properties']}]});
    if (result.canceled || !result.filePaths.length) return {cancelled:true};
    file = result.filePaths[0];
  }
  return one(async () => {
    await locating.get(key)?.catch(() => {});
    if (deps.running().includes(key)) return {problem:'Cierra el juego primero.'};
    const r = file && await selectedSettings(g,file,s.exes).catch(() => null);
    if (!reset && !r) return {problem:'No se han encontrado ajustes gráficos editables en ese archivo.'};
    if (r && Object.entries(st.games).some(([k,v]) => k !== key &&
      [v?.cfgAuto?.file,st.gcfg[k]?.file].some(f => f && f.toLowerCase() === file.toLowerCase())))
      return {problem:'El archivo ya pertenece a otro juego.'};
    if (st.gcfg[key] && !await gcfgUndo(key,'cambio de archivo')) return {problem:'No se pudo restaurar el archivo anterior.'};
    for (const k of ['cfgAuto','cfgSeen','cfgMiss','cfgDead','cfgRes','cfgErr','cfgLost','qRoom','qBad','q','step','gpuTrial','upLearn']) delete s[k];
    if (r) await autoSet(g,r,'archivo elegido','selected');
    save(true);
    return {selected:!reset};
  });
}
async function ipc(op, a) {
  load();
  if (op === 'info') return info(true);
  if (op === 'brightness' && handheldOn(cfg()) && [1,-1].includes(a)) {
    const changed = await perfRun(['--panel',a===1?'up':'down'],null,3500);
    const current = await info(true);
    current.brightnessFailed = !changed?.ok || !(current.panel?.brightness >= 0) ||
      (current.panel.brightness - changed.brightness)*a <= 0;
    return current;
  }
  if (op === 'set') {
    const o = a || {}, scr = screenNow(), before = cfg();
    setCfg(x => {
      if ('on' in o) { x.on = !!o.on; x.ack = true; }
      if (['auto','on','off'].includes(o.portable)) x.portable=o.portable;
      for (const battery of [false,true]) {
        const profile=powerProfile(x,scr,battery), id=profile.id;
        for (const type of ['Fps','Res']) {
          const field=id+type, step=+o[field+'Step'];
          if (o[id+'Reset']) { delete x[field]; continue; }
          if (step) x[field]=type==='Fps' ? stepIn(fpsOptions(scr),profile.target,step) : stepIn(resOptions(scr),profile.height,step);
        }
      }
      if ('fps' in o) x.fps = Math.max(0, Math.min(500, +o.fps || 0));
      if ('res' in o) x.res = Math.max(0, Math.min(4320, +o.res || 0));
      // (lo de serie con − y +: un paso en la lista de la pantalla; los Hz o la resolución de la pantalla son «0», que la sigue si cambia)
      if (+o.fpsStep) { const v = stepIn(fpsOptions(scr), targetOf(x, scr), +o.fpsStep); x.fps = v === Math.round(scr.hz || 60) ? 0 : v; }
      if (+o.resStep) { const v = stepIn(resOptions(scr), resOf(x, scr), +o.resStep); x.res = v === scr.h ? 0 : v; }
      if ('fg' in o) x.fg = !!o.fg;
      if (o.autoQuality) { x.res=0; x.fg=true; delete x.batteryRes; delete x.pluggedRes; }
      if ('os' in o) x.os = !!o.os && optiscaler.ENABLED;
      if ('hdr' in o) x.hdr = !!o.hdr;
      if ('hdrApps' in o) x.hdrApps = !!o.hdrApps;
    });
    const after = cfg();
    if (after.on) syncTargets(before,after,scr,o.key);
    if (o.on === false || o.fg === false) stopWindow();
    if (o.on === false) cancelTargets();
    if (o.on === false) { await restoreAll('off'); await unsetAll('off'); }
    // (OptiScaler ya no permitido: fuera el que puso FPS objetivo -el puesto a mano en la ficha, no-; con el juego abierto, al cerrarlo)
    else if (o.os === false && optiscaler.ENABLED) for (const x of optiscaler.list().filter(y => y.auto && !deps.running().includes(y.key))) await optiscaler.remove({ key: x.key }).then(() => { delete gst(x.key).tech; save(); }).catch(e => deps.log(e));
    // (RTX HDR en las apps: con alguna abierta, ya; quitado, el HDR que encendió fuera. Sin esperar: encender el HDR tarda)
    if ('hdrApps' in o) { appGrace = 0; appMiss = 0; appSync('set').catch(e => deps.log(e)); }
    return info();
  }
  if (op === 'gameReady') {
    const key = String(a || ''), job = targetJobs.get(key);
    // Prioridad al juego que se está viendo. El turno en segundo plano
    // se omite si ya se empezó a aplicar desde la ficha.
    if (job) {
      job.explicit=true;
      if (!job.started) job.start();
      else if (!job.active) job.execute?.().catch(e=>deps.log(e));
    }
    const now = await job?.done;
    return {...await gameInfo(key,true),now};
  }
  if (op === 'game') {
    const key = String(a || ''), g = deps.game(key), c = cfg();
    // Una instalación nueva aún no tiene datos locales para los juegos
    // genéricos. La primera visita puede aplicar el objetivo ya elegido.
    if (foWants(g,c) && !targetJobs.has(key) && !deps.running().includes(key) && !launchPending(key)) {
      const s = gst(key);
      if (s.prep) { delete s.prep; queueTarget(key,true); }
      else if (!s.cfgAuto && !s.cfgSeen && !s.profileFile && !st.gcfg[key] && !s.genOff &&
          (+c.games[key]?.fps || +c.fps || handheldOn(c) && powerProfile(c,screenNow()).fps))
        queueTarget(key,true);
    }
    return gameInfo(key);
  }
  if (['cfgChoose','cfgReset','cfgNow','cfgRetry','undo','reset','leave'].includes(op)) cancelTarget(String(a || ''));
  if (op === 'undoAll') cancelTargets();
  if (op === 'qc') return qcInfo(String(a || ''));
  if (op === 'gameSet') {
    const key = String(a && a.key || ''), g = deps.game(key); if (!g) return { error: 'nogame' };
    const scr = screenNow(), tgt = 'fps' in a || +a.fpsStep || 'res' in a || +a.resStep;
    setCfg(x => {
      const gs = x.games[key] = Object.assign({}, x.games[key] || {});
      if (a.mode) gs.mode = ['off', 'on'].includes(a.mode) ? a.mode : 'auto';
      if (a.comp) gs.comp = ['yes', 'no'].includes(a.comp) ? a.comp : 'auto';
      if (a.fg) gs.fg = ['yes','no'].includes(a.fg) ? a.fg : 'auto';
      if (a.windowFx === 'yes' && !compOf(g).v && !compOf(g).ac) gs.windowFx='yes';
      else if (a.windowFx === 'no') delete gs.windowFx;
      if (a.hdr) gs.hdr = ['yes', 'no'].includes(a.hdr) ? a.hdr : 'auto';
      // (10-12-2026) los FPS y la resolución de este juego: un valor, un paso (fpsStep / resStep: ±1 en la lista de la pantalla) o 0 = lo de
      // serie. Lo que coincide con lo de serie no se guarda: así sigue a Ajustes y a la pantalla si cambian
      if ('fps' in a || +a.fpsStep) {
        let v = +a.fpsStep ? stepIn(fpsOptions(scr), targetOf(x, scr, gs), +a.fpsStep) : Math.max(0, Math.min(500, Math.round(+a.fps || 0)));
        if (v > 0 && v < 20) v = 20;
        if (!v || (!handheldOn(x) && v === targetOf(x, scr))) delete gs.fps; else gs.fps = v;
      }
      if ('res' in a || +a.resStep) {
        let v = +a.resStep ? stepIn(resOptions(scr), resOf(x, scr, gs), +a.resStep) : Math.max(0, Math.min(4320, Math.round(+a.res || 0)));
        if (v > 0 && v < 480) v = 480;
        if (!v || (!handheldOn(x) && v === resOf(x, scr))) delete gs.res; else gs.res = v;
      }
      // (lo que coincide con lo de siempre no se guarda: 'on' en un juego de tienda es lo mismo que 'auto', y 'off' en uno añadido a mano)
      if (gs.mode !== 'off') delete gs.mode;
      if (gs.comp !== 'yes' && gs.comp !== 'no') delete gs.comp;
      if (!['yes','no'].includes(gs.fg)) delete gs.fg;
      if (gs.hdr !== 'yes' && gs.hdr !== 'no') delete gs.hdr;
      if (!Object.keys(gs).length) delete x.games[key];
    });
    // (apagado en este juego: lo puesto, fuera ya; si está abierto, al cerrarlo)
    if (a.mode === 'off' && !deps.running().includes(key)) { await one(() => restore(key, 'off')); await one(() => unsetGame(key, 'off')); }
    if (a.windowFx || a.mode==='off' || a.fg || a.comp) stopWindow(key);
    if (a.windowFx==='yes' && cfg().games[key]?.windowFx==='yes' && !deps.running().includes(key)) {
      cancelTarget(key);
      await one(()=>unsetGame(key,'Playnido Capture'));
    }
    if (tgt || a.mode || a.comp || a.fg || a.windowFx==='no') await queueTarget(key,true);
    return a.quick ? qcInfo(key) : gameInfo(key);
  }
  // (12-12-2026: y lo aprendido de su menú -upLearn-, los avisos ya dados -upAsk-, gLimFull y lo buscado en su .exe)
  // (12-12-2026, el usuario: «no entiendo qué diferencia hay entre quitar lo aprendido y quitar lo puesto») leave: «Dejar el juego como estaba» -todo lo
  // puesto, fuera; lo medido, olvidado; y no se vuelve a usar en este juego hasta activarlo-. reset: «Volver a calcular» -solo olvida lo medido-
  if (op === 'leave') {
    const key = String(a || ''), g = deps.game(key); if (!g) return { error: 'nogame' };
    setCfg(x => { const gs = x.games[key] = Object.assign({}, x.games[key] || {}); gs.mode = 'off'; });
    const r = runs.get(key); if (r) r.learnOff = true;
    if (!deps.running().includes(key)) { await one(() => restore(key, 'user')); await one(() => unsetGame(key, 'user')); }
    forget(key); return gameInfo(key);
  }
  if (op === 'reset') { const key = String(a || ''), r = runs.get(key); if (r) r.learnOff = true; forget(key); return gameInfo(key); }
  // (deshacer ya: lo puesto en el driver para este juego fuera. Si el juego está abierto, ya lo ha leído: vale para la próxima vez. Y lo
  // que se queda entre partidas -sus ajustes, OptiScaler de FPS objetivo-, si está cerrado; se vuelve a poner la próxima vez que se abra
  // con FPS objetivo)
  if (op === 'cfgChoose' || op === 'cfgReset') {
    const key = String(a || ''), result = await chooseSettings(key,op === 'cfgReset');
    if (result.problem || result.cancelled) return result;
    if (!result.selected) return gameInfo(key);
    op = 'cfgNow';
  }
  if (op === 'prepare') {
    const key = String(a || '');
    if (targetJobs.has(key)) {
      targetJobs.get(key).start();
      return ipc('gameReady',key);
    }
    await one(() => prepare(key)).catch(e => deps.log(e));
    return gameInfo(key);
  }
  if (op === 'cfgNow' || op === 'cfgRetry') { const key = String(a || ''), now = await cfgNow(key,op === 'cfgRetry').catch(e => { deps.log(e); return { k: 'write', n: 0 }; }); return Object.assign(await gameInfo(key), { now }); }
  if (op === 'undo') { const key = String(a || ''); await one(() => restore(key, 'user')); await one(() => unsetGame(key, 'user')); return gameInfo(key); }
  if (op === 'undoAll') { await restoreAll('user', true); await unsetAll('user'); return info(); }
  // (14-12-2026) «Copiar diagnóstico» de su ficha: lo del último arranque de ese juego (diagText), al portapapeles
  if (op === 'diag') {
    const key = String(a || ''); if (!deps.game(key)) return { error: 'nogame' };
    load(); const text = await diagText(key);
    let copied = false; try { require('electron').clipboard.writeText(text); copied = true; } catch {}
    return { ok: true, copied, text, file: homeOut(diagFile()) };
  }
  if (op === 'osAccept') { const key = String(a || ''); if (!deps.game(key)) return { error: 'nogame' }; gst(key).osRisk = Date.now(); save(); return { ok: true }; }
  if (op === 'osInstall' || op === 'osRemove') {
    const key = String(a || ''), g = deps.game(key);
    if (op === 'osRemove' && !g) { const r = await optiscaler.remove({ key }); return r && r.error ? r : info(); }   // (un juego que ya no está en la biblioteca)
    if (!g) return { error: 'nogame' };
    if (op === 'osInstall' && (!cfg().os || !optiscaler.ENABLED)) return { error: 'osoff' };
    // (12-12-2026, el usuario: «en Arc Raiders me dice que no se usa OptiScaler por el antitrampas y luego da la opción de "Usar en este
    // juego"») con antitrampas o competitivo, nunca: antes de tocar nada -ni lo de «no ponerlo» del usuario- (optiscaler.eligible lo dice también)
    if (op === 'osInstall') { const c = compOf(g); if (c.ac || c.v) return { error: c.ac ? 'ac' : 'comp' }; }
    // (14-12-2026, el usuario) un juego fuera de la lista segura: antes, el aviso (antitrampas, baneo, licencia); «Aceptar» -osAccept- lo recuerda
    if (op === 'osInstall' && !optiscaler.safe(g) && !gst(key).osRisk) return { error: 'risk', title: g.title };
    // (ponerlo a mano: FPS objetivo vuelve a poder ponerlo en este juego)
    if (op === 'osInstall') setCfg(c => { const gs = c.games[key]; if (gs && gs.os === 'no') delete gs.os; });
    if (deps.running().includes(key)) return { error: 'running' };
    // (12-12-2026: y si se cerraba con él -osBad-, se vuelve a probar: lo pide el usuario; si se cierra otra vez, fuera otra vez -osCheck-)
    if (op === 'osInstall') { const s0 = gst(key); delete s0.osBad; delete s0.osQuick; save(); }
    if (op === 'osInstall') await tech(g).catch(() => null);   // (recién quitado por osCheck, no queda lo que trae el juego)
    const p = plan(g), ctx = osCtx(g, p);
    ctx.exes = await exesFor(g, gst(key).tech);
    ctx.onProgress = x => deps.send && deps.send('fpsObjOs', Object.assign({ key }, x));
    const r = op === 'osInstall' ? await optiscaler.install(g, ctx) : await optiscaler.remove(g);
    if (r && r.error) return r;
    return gameInfo(key);
  }
  // (12-12-2026, el usuario: «añade botón de quitar OptiScaler para borrarlo de los archivos») osFind: si el juego lo tiene (puesto por Playnido o
  // a mano / con un mod); osWipe: fuera todo, y FPS objetivo no lo vuelve a poner en ese juego (gs.os 'no'; «Poner OptiScaler» lo deshace)
  if (op === 'osFind' || op === 'osWipe') {
    const key = String(a || ''), g = deps.game(key);
    if (!g || !optiscaler.ENABLED) return { managed: false, foreign: false };
    const t = await tech(g).catch(() => gst(key).tech), exes = await exesFor(g, t);
    const dirs = [gameDir(g), ...exes.map(e => path.dirname(e))].filter(Boolean);
    const managed = optiscaler.list().some(x => x.key === key), fr = await optiscaler.foreign(key, dirs, osRoot(g));
    const n = fr.reduce((m, x) => m + x.files.length + x.dirs.length, 0);
    if (op === 'osFind') return { managed, foreign: n > 0, n };
    if (deps.running().includes(key)) return { error: 'running' };
    const r1 = managed ? await optiscaler.remove(g).catch(e => ({ error: 'copy', msg: e.message })) : null;
    const r2 = n ? await optiscaler.wipeForeign(key, fr).catch(e => ({ error: 'copy', msg: e.message })) : null;
    // (el de Playnido quitado a mano: no lo quiere en este juego. Solo uno puesto a mano: fuera, y Playnido puede poner el suyo si hace falta
    // -con uno puesto a mano no se ponía: «other»-)
    if (managed) setCfg(c => { const gs = c.games[key] || (c.games[key] = {}); gs.os = 'no'; });
    const sg = gst(key); for (const k of ['tech', 'osFail', 'osQuick', 'osOk']) delete sg[k]; save();
    log(`${g.title}: OptiScaler quitado a mano${managed ? ' (el de Playnido: FPS objetivo no lo vuelve a poner en este juego)' : ''}${n ? ` (${n} archivos de uno puesto a mano)` : ''}`);
    const e = (r1 && r1.error) || (r2 && r2.error);
    return e ? { error: e, left: (r2 && r2.left) || (r1 && r1.files) || [] } : { ok: true, managed, moved: r2 ? r2.moved : 0 };
  }
  return null;
}

// ---------- arranque ----------
function init(d) {
  cancelTargets();
  deps = d;
  load();
  migrate();
  deps.perf.setAuto(autoCap,onManual,limitInProfile,limitNow,()=>st.caps?.gpu?.vendor);
  // (Playnido cerrado mal con algo puesto: fuera, si ese juego no está abierto; un poco después, cuando ya se sabe qué hay abierto)
  if (Object.keys(st.journal).length || st.ahdr) setTimeout(() => restoreAll('boot').catch(deps.log), 20e3);
  probeAtBoot = typeof deps.perf.exePath === 'function';
  if (cfg().on || cfg().hdrApps) setTimeout(() => caps().catch(() => {}), 5000);
  // (12-12-2026) OptiScaler, descargado de fondo desde el principio (con FPS objetivo y OptiScaler permitidos): la primera vez que un juego lo
  // necesita ya está, en vez de bajarlo entonces y ponérselo la vez siguiente. Sin conexión no pasa nada: se vuelve a probar al abrir un juego
  setTimeout(() => { try { const c = cfg(); if (c.on && c.os !== false && optiscaler.ENABLED && !optiscaler.ready()) optiscaler.prefetch().catch(() => {}); } catch {} }, 90e3);
  for (const [key,s] of Object.entries(st.games)) {
    if (st.gcfg[key] && recentSamples(s?.part) && s.part.s.length>=model.GPU_WINDOW &&
        qualitySample(s.last?.plan,s,unpackSamples(s.part)) && sampleKey(s.last.plan)===s.part.k) s.prep=true;
  }
  if (Object.values(st.games).some(s => s && (s.prep || s.targetOnClose))) setTimeout(() => prepLater().catch(e => deps.log(e)), 45e3);
  optiscaler.init({ dir: deps.dir, log: deps.log, readJ: deps.readJ, writeJ: deps.writeJ });
  // (12-12-2026: lo apuntado que era de otro programa -cleanAuto-, con la biblioteca ya cargada)
  if (Object.values(st.games).some(s => s && ((s.cfgAuto && s.cfgAuto.src === 'time') || s.genOff))) setTimeout(() => cleanAuto().catch(e => deps.log(e)), 25e3);
}
// (isActive / targetFor / limitFor: lib/perf.js y el menú rápido; appOpened: lib/apps.js al abrir una app)
module.exports = { init, saveMeasurements, stopWindow, HDR_LOOK, HDR_LOOK_OLD, wants, beforeLaunch, cancelLaunch, onRunning, ipc, qcInfo, autoCap, restoreAll, limitInProfile, limitNow, isActive, targetFor, limitFor, appOpened, genFor,
  _t: { steamInfo, nativeGeneration, knownRequirements, pixelFactor, scaleModes, screenNow, dsrPick, qPlusOk, acName, peApis, plan, barePlan, hdrCan, appHdrCan, reqParse, idxOf, famOf, scanDir, drsSet, feats, learn, runs, st: () => st, stepIn, targetOf, resOf, isVideoApp, appSync, videoApps, rtxVideo, migrate,
    ahdrCan, hdrKindOf, ahdrStr, ahdrRead, ahdrWrite, ahdrOn, ahdrOff, restore, beforeLaunchRun, unsetGame, unsetAll, upOf, firstLog, onStats, winCheck, pendDiag,
    selectedSettings, cfgNow, cfgWhat, regGpus, cfgRows, cfgMark, cfgGuard, deadOf, gcOf, prepare, outPlan, afterClose, outside, cfgView, qlOf, guards, cloudHas, cfgLocate, cfgByTime, cleanAuto, genCheck, osCheck, osNever, crashEvent, cfgAutoOf, cfgCheck, cfgLostOf, qRoomNow, prepLater, sayOf, measNative, calibOf, nativeEst, MIN_SAMPLES, seenAt, caps, amdCaps, amdTxt, cpuOf, cpuTxt, limTxt, osConf, gameCfgApply, gcfgRestore,
    planForPlay, sampleKey, qualitySample, liveCheck, watchCap, exeFsr, upLearnEnd, upLearnStart } };
