// Los ajustes DEL JUEGO para FPS objetivo (lib/fpsobjetivo.js). En los juegos de la tabla GAMES, Playnido pone él mismo en el archivo de
// configuración del juego lo que hace falta para que el escalado y la generación de fotogramas funcionen de verdad: los ajustes del driver
// de NVIDIA (el modo de DLSS, DLSS FG) y OptiScaler solo actúan si el juego ya tiene el escalado puesto en su menú. Y, si el juego está en
// ventana, lo pasa a pantalla completa. (11-12-2026, el usuario: «no me ha cambiado los ajustes y no llega a los fps»; «el kcd2 no sé por
// qué en el otro pc se abre en ventana (con bordes)»)
// Cómo va:
//  - Solo antes de abrir el juego (con él abierto no: al salir guardaría lo suyo encima) y solo con valores comprobados de cada juego.
//  - Lo de antes se apunta (lib/fpsobjetivo.js lo guarda en fpsobj.json › gcfg) y, la primera vez, una copia del archivo entero tal como
//    estaba (userData\gamecfg\<juego>\) y otra al lado del archivo, <archivo>.bak (una vez: no se sobrescribe). Al quitar FPS objetivo de ese
//    juego (o de todos) vuelve lo de antes, salvo lo que el usuario haya cambiado después en el menú del juego, que es suyo.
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
// «pa»: los de Crimson Desert (Pearl Abyss): <OptionX Name="_clave" _value="valor" /> o _select="valor". Sin ninguno de los dos, la clave está
// con su valor de serie: se lee como '' y, al ponerle uno, se le añade _value (y al dejarlo como estaba, se le quita). Solo claves que ya están
// en el archivo, y una sola vez
const paTag = (txt, k) => { const l = [...txt.matchAll(new RegExp('<[\\w:.-]+\\s(?:[^<>]*\\s)?Name="' + rxEsc(k) + '"[^<>]*>', 'g'))]; return l.length === 1 ? { i: l[0].index, t: l[0][0] } : null; };
const PA_V = /(\s_(?:value|select)=")([^"]*)(")/;
FMT.pa = {
  get: (txt, k) => { const e = paTag(txt, k); if (!e) return null; const m = e.t.match(PA_V); return m ? m[2] : ''; },
  set: (txt, k, v) => {
    const e = paTag(txt, k); if (!e || /["<>&]/.test(v)) return null;
    const t = !PA_V.test(e.t) ? (v === '' ? e.t : e.t.replace(/(\sName="[^"]*")/, (x, a) => a + ' _value="' + v + '"')) : v === '' ? e.t.replace(/\s_value="[^"]*"/, '') : e.t.replace(PA_V, (x, a, b, c) => a + v + c);
    return txt.slice(0, e.i) + t + txt.slice(e.i + e.t.length);
  },
  del: txt => txt,
};
// «auto»: los ajustes de un juego que no está en la tabla, encontrados por lib/cfgfind.js (12-12-2026, el usuario: «¿pero no puedes saber
// dónde están los ajustes en todos los juegos?»; «sigues sin cambiar los ajustes de los juegos»). Cada clave lleva delante su sintaxis,
// «sintaxis|nombre»:
//   ini   Clave=valor (también «Clave = "valor"»)          cfg   seta clave "valor" / clave "valor" (Quake, Source…)
//   json  "clave": valor                                    jnv   { "name": "Clave", "value": valor } (Cyberpunk 2077)
//   xnv   <x name="Clave" value="valor" />                  xat   <x Clave="valor" />            xel   <Clave>valor</Clave>
//   xev   <Clave value="valor" /> (GTA V y muchos otros)
// Solo vale una clave que está UNA vez en el archivo (con dos no se sabe cuál lee el juego: ni se lee ni se toca). Se cambia solo el valor,
// dentro de sus comillas si las tiene; nunca se añade ni se quita ninguna. (jnv: si el objeto lleva «index» -una lista que el juego lee por
// su posición-, tampoco: cambiar solo «value» lo dejaría a medias)
const rxEsc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const JTOK = '("(?:[^"\\\\\\r\\n]|\\\\.)*"|-?\\d+(?:\\.\\d+)?(?:[eE][-+]?\\d+)?|true|false)';
// (dónde está el valor de la clave k en txt: [{ i: dónde empieza, v: el valor sin comillas }], una por cada vez que sale)
function autoFind(txt, k) {
  const s = String(k), bar = s.indexOf('|'); if (bar < 1 || bar === s.length - 1) return [];
  const syn = s.slice(0, bar), name = s.slice(bar + 1), n = rxEsc(name), out = [];
  // (un valor de JSON: con comillas, lo de dentro; si no, el número o true / false tal cual)
  const tok = (r, at) => r[0] === '"' ? { i: at + 1, v: r.slice(1, -1) } : { i: at, v: r };
  if (syn === 'ini' || syn === 'cfg') {
    const rx = syn === 'ini' ? new RegExp('^([ \\t]*' + n + '[ \\t]*=[ \\t]*"?)([^"\\r\\n]*?)"?[ \\t]*$', 'gmi')
      : new RegExp('^([ \\t]*(?:(?:seta|sets|setu|set)[ \\t]+)?' + n + '[ \\t]+"?)([^"\\r\\n]*?)"?[ \\t]*$', 'gmi');
    for (const m of txt.matchAll(rx)) out.push({ i: m.index + m[1].length, v: m[2] });
  } else if (syn === 'json') {
    for (const m of txt.matchAll(new RegExp('("' + n + '"\\s*:\\s*)' + JTOK, 'g'))) out.push(tok(m[2], m.index + m[1].length));
  } else if (syn === 'jnv') {
    for (const m of txt.matchAll(new RegExp('"name"\\s*:\\s*"' + n + '"', 'g'))) {
      // (el objeto que la rodea, sin otros dentro)
      const a = txt.lastIndexOf('{', m.index), b = txt.indexOf('}', m.index);
      if (a < 0 || b < 0 || txt.slice(a + 1, m.index).includes('}') || txt.slice(m.index, b).includes('{')) { out.push({ i: -1, v: null }); continue; }
      const obj = txt.slice(a, b + 1), vs = [...obj.matchAll(new RegExp('("value"\\s*:\\s*)' + JTOK, 'g'))];
      if (vs.length !== 1 || /"index"\s*:/.test(obj)) { out.push({ i: -1, v: null }); continue; }
      out.push(tok(vs[0][2], a + vs[0].index + vs[0][1].length));
    }
  } else if (syn === 'xnv' || syn === 'xat') {
    for (const m of txt.matchAll(/<[\w:.-]+\s[^<>]*>/g)) {
      const tag = m[0];
      if (syn === 'xnv') {
        if (!new RegExp('\\s(?:name|key|id)\\s*=\\s*"' + n + '"', 'i').test(tag)) continue;
        const v = tag.match(/(\s_?(?:value|val|select)\s*=\s*")([^"]*)"/i);   // (_value / _select: Pearl Abyss)
        out.push(v ? { i: m.index + v.index + v[1].length, v: v[2] } : { i: -1, v: null });
      } else {
        for (const v of tag.matchAll(new RegExp('(\\s' + n + '\\s*=\\s*")([^"]*)"', 'g'))) out.push({ i: m.index + v.index + v[1].length, v: v[2] });
      }
    }
  } else if (syn === 'xev') {
    for (const m of txt.matchAll(new RegExp('<' + n + '\\s[^<>]*>', 'g'))) {
      if (/\s(?:name|key|id)\s*=/i.test(m[0])) continue;   // (esos son xnv)
      const v = m[0].match(/(\s(?:value|val)\s*=\s*")([^"]*)"/i);
      if (v) out.push({ i: m.index + v.index + v[1].length, v: v[2] });
    }
  } else if (syn === 'xel') {
    for (const m of txt.matchAll(new RegExp('(<' + n + '(?:\\s[^<>]*)?>)([^<]*)</' + n + '\\s*>', 'g'))) out.push({ i: m.index + m[1].length, v: m[2] });
  }
  return out;
}
FMT.auto = {
  get: (txt, k) => { const l = autoFind(txt, k); return l.length === 1 && l[0].i >= 0 ? l[0].v : null; },
  set: (txt, k, v) => { const l = autoFind(txt, k); if (l.length !== 1 || l[0].i < 0) return null; const { i, v: old } = l[0]; return txt.slice(0, i) + v + txt.slice(i + old.length); },
  del: txt => txt,
};
// (la de cada clave: las «sintaxis|nombre» van con «auto» aunque el juego sea de otro formato -las de escalado que se encuentran en el
// GameUserSettings.ini de un juego de Unreal Engine-)
const fmtK = (fmt, k) => String(k).includes('|') ? FMT.auto : FMT[fmt];
// (de Unreal Engine: los ajustes de %LOCALAPPDATA%\<proyecto>\Saved\Config\<Windows | WinGDK -Xbox / Game Pass->\<archivo>; si están los dos,
// el último que se ha guardado)
// (algunos juegos los guardan en Documentos\My Games\<proyecto>\Saved\Config\…)
async function ueCfg(project, file) {
  const base = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const roots = [path.join(base, project)];
  try { roots.push(path.join(await docsDir(), 'My Games', project)); } catch {}
  const l = [];
  // (12-12-2026: y WindowsClient -Arc Raiders: %LOCALAPPDATA%\PioneerGame\Saved\Config\WindowsClient\GameUserSettings.ini-)
  for (const r of roots) for (const plat of ['Windows', 'WinGDK', 'WindowsNoEditor', 'WindowsClient']) { const f = path.join(r, 'Saved', 'Config', plat, file); try { l.push({ f, t: (await fsp.stat(f)).mtimeMs }); } catch {} }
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
//  lim: el límite de FPS del propio juego: fuera si está por debajo del objetivo (el límite lo pone Playnido). (12-12-2026, el usuario: «si
//       ponemos de FPS objetivo un número, no dejes que el juego pase de ese número»; «siguen sin caparse los FPS… en mi otro PC», con AMD)
//       desde entonces, con o.limT -lib/fpsobjetivo.js, gLim-, el del juego se pone en ese número: el límite de Playnido también dentro del
//       juego (plan B del driver: en AMD / Intel sin limitador, sin el .exe, sin NVAPI…; con generación de fotogramas, la base)
//  fs: la pantalla (also: otras claves que van con ella)
//  res: la escala de resolución del juego (en %): el escalado cuando el juego no trae DLSS, FSR ni XeSS que valgan en esa gráfica (en Unreal
//       Engine 5, con TSR; en el 4, con su TAA). Solo se baja, nunca por encima de la del usuario, y vuelve a la suya cuando no hace falta
//  q.heavy / q.med: (el usuario: «en vez de bajar toda la calidad por igual, bajar primero lo más pesado: sombras, iluminación
//     volumétrica/efectos, vegetación a Medio») lo que más pesa: con el primer nivel, a Medio (med) -o uno menos si ya estaba en Medio o por
//     debajo-; lo demás, desde el segundo; con el tercero, lo pesado uno más por debajo de Medio
//  tex: las texturas: no dan FPS, solo memoria de la gráfica. Se quedan como las tenga el usuario salvo que no quepan (o.texLow -8 GB a 4K,
//     6 GB a 1440p, 4 GB, u 8 GB de RAM o menos: lib/fpsobjetivo.js-): entonces en Alto (high), nunca por debajo; cuando ya caben, las suyas
//  rt: el trazado de rayos: solo interruptores de sí / no que ya están en el archivo del juego (lib/cfgfind.js; nunca se añaden). Apagado
//     cuando no llega (o.rtOff: con la calidad bajada); cuando ya llega, como lo tenía el usuario
// Unreal Engine: GameUserSettings.ini (UGameUserSettings, de serie en todos): sg.* de 0 (bajo), 1 (medio), 2 (alto), 3 (épico) o 4 (cinemático)
const UE_SG = ['sg.ShadowQuality', 'sg.GlobalIlluminationQuality', 'sg.ReflectionQuality', 'sg.EffectsQuality', 'sg.PostProcessQuality', 'sg.FoliageQuality', 'sg.ShadingQuality', 'sg.ViewDistanceQuality'];
const UE_FIELDS = {
  fmt: 'ini', engine: 'ue',
  // (lo pesado: sombras, iluminación global -Lumen en el 5-, efectos -lo volumétrico va ahí- y vegetación)
  q: { keys: UE_SG, min: 0, max: 4, heavy: ['sg.ShadowQuality', 'sg.GlobalIlluminationQuality', 'sg.EffectsQuality', 'sg.FoliageQuality'], med: 1 },
  tex: { key: 'sg.TextureQuality', high: 2, max: 4 },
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
// Cualquier otro juego: lo encontrado en su archivo de ajustes por lib/cfgfind.js (a = { file, fields }; fpsobjetivo.json › games[key].cfgAuto).
// Sin conocer el juego solo se pone lo inequívoco:
//  vs:  el VSync, si su valor es de sí / no (1 / 0, true / false, on / off…): apagado como en Unreal Engine (o.vsOff), con el mismo estilo
//  lim: su límite de FPS, si es un número de FPS (20-1000; el 0 no se sabe qué es en cada juego): en el de Playnido (o.limT) o, sin él, subido
//       al objetivo si está por debajo. Nunca se quita
//  res: la escala de resolución (fracción con decimales de 0,25 a 2, o porcentaje de 25 a 200): como la de Unreal Engine (div: es fracción)
//  up:  el escalado: interruptores de DLSS / FSR / XeSS (el que toca encendido, los otros apagados) o una clave de texto con su nombre (solo
//       si lo que tiene es de ese vocabulario: TAA, TSR, DLSS, FSR, XeSS, None…). Los números (listas por posición) no se saben: no se tocan
const VS_ON = ['1', 'true', 'on', 'yes', 'enabled', 'enable'];
const VS_OFF = { 1: '0', true: 'false', on: 'off', yes: 'no', enabled: 'disabled', enable: 'disable' };
// (el valor contrario con las mayúsculas del de ahora: True → False, ON → OFF, Enabled → Disabled)
const styleAs = (v, cur) => /[a-z]/.test(cur) ? (cur[0] === cur[0].toUpperCase() ? v[0].toUpperCase() + v.slice(1) : v) : cur.toUpperCase() === cur && /[A-Z]/.test(cur) ? v.toUpperCase() : v;
const boolOff = cur => { const c = String(cur == null ? '' : cur).trim(), o = VS_OFF[c.toLowerCase()]; return o == null ? null : styleAs(o, c); };
const boolOn = cur => { const c = String(cur == null ? '' : cur).trim().toLowerCase(); return VS_ON.includes(c); };
const isBool = cur => cur != null && (boolOn(cur) || Object.values(VS_OFF).includes(String(cur).trim().toLowerCase()));
const boolSet = (cur, on) => { const c = String(cur == null ? '' : cur).trim(); if (boolOn(c) === on) return c; if (!on) return boolOff(c); const e = Object.entries(VS_OFF).find(([, off]) => off === c.toLowerCase()); return e ? styleAs(e[0], c) : null; };
// (de qué familia es un valor de texto del escalado: dlss / fsr / xess, off -sin escalado: TAA, TSR, None…- o null si no es de este vocabulario)
function upFam(v) {
  const x = String(v == null ? '' : v).toLowerCase().replace(/[^a-z0-9]/g, '');
  if (/^(nvidia)?dlss\d*(sr)?$/.test(x)) return 'dlss';
  if (/^(amd)?(fsr|fidelityfx|fidelityfxsr|fidelityfxsuperresolution)\d*$/.test(x)) return 'fsr';
  if (/^(intel)?xess\d*$/.test(x)) return 'xess';
  if (/^(taa|tsr|none|off|disabled|native|fxaa|smaa|msaa|temporal|temporalaa|dlaa|nis|default)$/.test(x)) return 'off';
  return null;
}
const UP_NAME = { dlss: 'DLSS', fsr: 'FSR', xess: 'XeSS' };
const upName = (w, cur) => { const n = UP_NAME[w], c = String(cur || ''); return !/[a-z]/.test(c) && /[A-Z]/.test(c) ? n.toUpperCase() : !/[A-Z]/.test(c) && /[a-z]/.test(c) ? n.toLowerCase() : n; };
// (12-12-2026, el usuario: «el launcher tiene que cambiarlos él») el modo del escalado por su nombre: de qué modo es un valor de texto (q, b,
// p, up -Ultra rendimiento-, dlaa) o null si no es de ese vocabulario -los números no se saben: se aprenden (lib/fpsobjetivo.js upLearnEnd)-
function modeFam(v) {
  const x = String(v == null ? '' : v).toLowerCase().replace(/[^a-z]/g, '');
  return /^ultraperf(ormance)?$/.test(x) ? 'up' : /^(max)?perf(ormance)?$/.test(x) ? 'p' : x === 'balanced' ? 'b' : x === 'quality' ? 'q' : /^(dlaa|nativeaa|nativeantialiasing)$/.test(x) ? 'dlaa' : /^ultraquality(plus)?$/.test(x) ? 'uq' : null;
}
// (el nombre del modo con el estilo del de ahora: «Performance», «performance», «PERFORMANCE»; con espacio si el de ahora lo lleva -«Ultra Quality»-)
const MODE_NAME = { p: 'Performance', b: 'Balanced', q: 'Quality' };
const modeName = (m, cur) => { const n = MODE_NAME[m], c = String(cur || ''); if (!n) return null; return !/[a-z]/.test(c) && /[A-Z]/.test(c) ? n.toUpperCase() : !/[A-Z]/.test(c) && /[a-z]/.test(c) ? n.toLowerCase() : n; };
// (los campos de escalado encontrados -{ dlss, fsr, xess: clave de su interruptor; text: la clave de texto }- para el «up» del juego)
function autoUp(u) {
  if (!u) return null;
  const bools = {}; for (const w of ['dlss', 'fsr', 'xess']) if (u[w]) bools[w] = u[w];
  const keys = [u.text, ...Object.values(bools)].filter(Boolean);
  return keys.length ? { auto: true, key: keys[0], text: u.text || null, bools, keys } : null;
}
// (12-12-2026) lo demás encontrado por lib/cfgfind.js: upMode, la clave del modo del escalado por nombre (f.up.mode); fgAuto, el interruptor
// de sí / no de la generación de fotogramas del propio juego (f.fg)
function autoMore(d, f) {
  if (f && f.up && f.up.mode) d.upMode = f.up.mode;
  if (f && f.fg) d.fgAuto = f.fg;
  return d;
}
function autoOf(a, title) {
  const f = a.fields || {}, d = { id: 'auto:' + (path.basename(String(a.file)).replace(/[^\w.-]+/g, '_').slice(0, 60) || 'x'), title: title || path.basename(String(a.file)), fmt: 'auto', engine: 'auto', file: async () => a.file };
  if (f.vs) d.vs = { key: f.vs, on: VS_ON, offOf: boolOff };
  if (f.lim) d.lim = { key: f.lim, gen: true };
  if (f.res && f.res.key) d.res = { key: f.res.key, min: 25, max: 200, div: f.res.frac ? 100 : 0 };
  const up = autoUp(f.up); if (up) d.up = up;
  if (Array.isArray(f.rt) && f.rt.length) d.rt = { keys: f.rt.slice(0, 6) };
  return autoMore(d, f);
}
// Unreal Engine: su Engine.ini (junto a su GameUserSettings.ini), solo si ya trae -una vez- el trazado de rayos con 1 / 0 (r.RayTracing,
// r.RayTracing.*, r.Lumen.HardwareRayTracing…) o su límite de FPS (t.MaxFPS, en Unreal 0 es «sin límite»). Nunca se añade ninguna clave.
// Es otro «archivo» de ese juego (id «ueeng:<proyecto>»), con su propio apunte (lib/fpsobjetivo.js lo guarda con el del juego, eng)
const ENG_KEY = /^[ \t]*(r\.RayTracing(?:\.[\w.]+)?|r\.Lumen\.HardwareRayTracing(?:\.[\w.]+)?|t\.MaxFPS)[ \t]*=/gmi;
async function engineOf(d) {
  if (!d || d.engine !== 'ue' || typeof d.file !== 'function') return null;
  let gus; try { gus = await d.file(); } catch { return null; }
  if (!gus) return null;
  const file = path.join(path.dirname(gus), 'Engine.ini');
  let txt; try { const s = await fsp.stat(file); if (!s.isFile() || s.size > 512 * 1024) return null; txt = await fsp.readFile(file, 'latin1'); } catch { return null; }
  if (txt.includes('\0')) return null;
  const names = new Set(), rt = [];
  let lim = null;
  for (const m of txt.matchAll(ENG_KEY)) names.add(m[1]);
  for (const nm of names) {
    const k = 'ini|' + nm, l = autoFind(txt, k);
    if (l.length !== 1 || l[0].i < 0) continue;   // (dos veces -en dos secciones-: no se sabe cuál vale)
    if (/^t\.maxfps$/i.test(nm)) { if (/^\d+(\.\d+)?$/.test(String(l[0].v).trim())) lim = k; }
    else if (isBool(l[0].v)) rt.push(k);
  }
  if (!rt.length && !lim) return null;
  const proj = String(d.id || '').replace(/^ue:/, '');
  return Object.assign({ id: 'ueeng:' + proj, title: (d.title || proj) + ' (Engine.ini)', fmt: 'auto', engine: 'ue', file: async () => file },
    rt.length ? { rt: { keys: rt.slice(0, 8) } } : {}, lim ? { lim: { key: lim, off: '0' } } : {});
}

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
    //  - upscalingMode (el modo): 0 = Calidad, 1 = Equilibrado, 2 = Rendimiento, 3 = Ultra rendimiento. (12-12-2026, el usuario: «sigue sin
    //    cambiarme los ajustes de Kingdom Come 2… y eso que está sobre 80 fps»: con AMD el modo se planificaba y nadie lo ponía: el juego se
    //    quedaba en Calidad.) Los valores: los de su variable r_SuperResolution_* según un mod de Nexus (kingdomcomedeliverance2/mods/482),
    //    y cuadran con el registro del propio juego en este PC: propone «super resolution type:2, super resolution preset: 2» para una RTX
    //    4060 Ti a 4K y su archivo tiene upscalingTechnology=2, upscalingMode=2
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
    mode: { key: 'upscalingMode', vals: { q: '0', b: '1', p: '2' }, known: ['0', '1', '2', '3'] },
    fs: { key: 'res_fs', windowed: ['0'], set: '2' },
    //  - sys_spec_*: la calidad de cada grupo, 1 bajo, 2 medio, 3 alto, 4 ultra, 5 experimental (sys_spec_full 1-5: un autoexec.cfg de Nexus
    //    para KCD2; el PC del usuario las tiene en 3). Las texturas no se tocan. vsync: 1 / 0 (el PC del usuario: 1)
    q: { keys: ['sys_spec_Shadows', 'sys_spec_GlobalIllumination', 'sys_spec_Light', 'sys_spec_VolumetricEffects', 'sys_spec_Vegetation', 'sys_spec_ObjectDetail', 'sys_spec_Particles', 'sys_spec_PostProcessing', 'sys_spec_Shading', 'sys_spec_Characters'], min: 1, max: 5,
      // (lo pesado primero: sombras, iluminación global, efectos volumétricos y vegetación, a Medio -2-)
      heavy: ['sys_spec_Shadows', 'sys_spec_GlobalIllumination', 'sys_spec_VolumetricEffects', 'sys_spec_Vegetation'], med: 2 },
    vs: { key: 'vsync', off: '0', on: ['1'] },
  },
  {
    // Crimson Desert (motor propio de Pearl Abyss, Direct3D 12, con Denuvo y sin antitrampas -PCGamingWiki-). Trae DLSS 4.5, FSR 4.1 y XeSS 2.1 y su
    // propia generación en todas las gráficas (DLSS FG, FSR FG, XeSS FG): con ella no hace falta OptiScaler ni la del driver. (12-12-2026, el
    // usuario: «en Crimson Desert cuando pongo tu OptiScaler crashea al iniciar el juego y cuando lo he quitado usas AFMF cuando el juego trae
    // FG integrado») OptiScaler se cierra en algunos PC al abrirlo, sin arreglo (optiscaler/OptiScaler, incidencia 1096: 0xc0000005 con la
    // 0.9.0, la 0.9.1 y la 0.9.4, con cualquier nombre de DLL): noOs, FPS objetivo no lo pone solo.
    //  - %LOCALAPPDATA%\Pearl Abyss\CD\save\user_engine_option_save.xml (PCGamingWiki). Las claves y valores, de un archivo de verdad publicado
    //    en los foros de Steam (app 3321460, hilo 805721428305502244). El juego solo guarda lo que se aparta de su plantilla: una clave que no
    //    está no se añade (se pide en su menú)
    //  - _upscaleResolution: 67% Calidad, 59% Equilibrado, 50% Rendimiento, 33% Ultra rendimiento, AA a resolución nativa. _upscaleModeSelect,
    //    el escalado por su nombre («NVIDIA DLSS 4.0»): los de las demás gráficas no se saben, así que solo se mira (check)
    //  - _enableFrameGeneration: True / False como sus demás interruptores; sin valor, el de serie
    id: 'cdesert', title: 'Crimson Desert', steam: ['3321460'], exe: /\\crimsondesert\.exe$/i, fmt: 'pa', noOs: true,
    has: ['dlss', 'dlssg', 'fsr', 'fsrfg', 'xess', 'xefg'],
    file: async () => path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Pearl Abyss', 'CD', 'save', 'user_engine_option_save.xml'),
    up: { key: '_upscaleModeSelect', off: [], check: true },
    mode: { key: '_upscaleResolution', vals: { q: '67%', b: '59%', p: '50%' }, known: ['AA', '67%', '59%', '50%', '33%'] },
    fg: { key: '_enableFrameGeneration', on: 'True', off: 'False', known: ['', 'True', 'False'] },
    vs: { key: '_enableVsync', off: 'Off', on: ['on', 'true'] },
    rt: { keys: ['_enableRaytracing'] },
    // (solo se ponen los nombres vistos en un archivo de verdad -Medium, High-; con uno que no se conoce, no se toca)
    q: { keys: ['_shadowQualityLevelSelect', '_lightingQualityLevelSelect', '_reflectionQualityLevelSelect', '_volumetricFogQualityLevelSelect', '_waterQualityLevelSelect', '_foliageDensityLevelSelect', '_effectQualityLevelSelect'],
      levels: ['Low', 'Medium', 'High', 'Ultra', 'Cinematic'], min: 1, max: 4, heavy: ['_shadowQualityLevelSelect', '_lightingQualityLevelSelect', '_reflectionQualityLevelSelect', '_volumetricFogQualityLevelSelect'], med: 1 },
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
// (auto: lo encontrado por lib/cfgfind.js en este juego -o null-: los de la tabla no lo usan, la tabla manda)
function find(g, exes, auto) {
  if (!g) return null;
  for (const d of GAMES) {
    if (g.store === 'steam' && d.steam && d.steam.includes(String(g.id))) return d;
    if (d.exe && (exes || []).some(p => d.exe.test(String(p || '')))) return d;
  }
  // (los demás, por su motor: Unreal Engine por su <proyecto>-Win64-Shipping.exe -su carpeta de ajustes se llama como el proyecto-; Unity
  // por <juego>_Data\app.info junto a su .exe)
  for (const p of exes || []) {
    const m = String(p || '').match(/\\([^\\]+)-(?:win64|wingdk)-shipping\.exe$/i);
    // (12-12-2026: y las claves de escalado de su sección propia de GameUserSettings.ini, si lib/cfgfind.js las ha encontrado)
    // (y su trazado de rayos, si hay interruptores en esa sección)
    if (m && SAFE(m[1])) {
      const d = ueOf(m[1]), af = auto && auto.ue === m[1] && auto.fields ? auto.fields : null, up = af ? autoUp(af.up) : null;
      if (up) d.up = up;
      if (af && Array.isArray(af.rt) && af.rt.length) d.rt = { keys: af.rt.slice(0, 6) };
      return af ? autoMore(d, af) : d;
    }
  }
  for (const p of exes || []) {
    const ai = String(p || '').replace(/\.exe$/i, '_Data\\app.info');
    if (ai === p) continue;
    if (!appInfo.has(ai)) { let v = null; try { const [co, pr] = fs.readFileSync(ai, 'utf8').split(/\r?\n/).map(x => x.trim()); if (co && pr && SAFE(co) && SAFE(pr)) v = [co, pr]; } catch {} appInfo.set(ai, v); }
    const v = appInfo.get(ai); if (v) return unityOf(v[0], v[1]);
  }
  // (cualquier otro: su archivo de ajustes, encontrado por lib/cfgfind.js)
  if (auto && auto.file && auto.fields && !auto.ue) return autoOf(auto, g.title);
  return null;
}
// (un valor de calidad, en número: tal cual, o su puesto en la lista de nombres del juego -q.levels-; null si no se conoce. qVal: al revés)
const qNum = (q, v) => { const x = String(v == null ? '' : v).trim(); if (q.levels) { const i = q.levels.findIndex(n => n.toLowerCase() === x.toLowerCase()); return i < 0 ? null : i; } return /^-?\d+$/.test(x) ? +x : null; };
const qVal = (q, n) => q.levels ? q.levels[n] : String(n);
const keysOf = d => [d.up && d.up.key, ...((d.up && d.up.keys) || []), d.fs && d.fs.key, ...((d.fs && d.fs.also) || []), d.fg && d.fg.key, d.mode && d.mode.key, ...((d.q && d.q.keys) || []), d.vs && d.vs.key, d.lim && d.lim.key, d.res && d.res.key,
  d.tex && d.tex.key, ...((d.rt && d.rt.keys) || []), ...Object.values(d.upMode || {}), ...Object.values(d.fgAuto || {}), ...((d.learn || []).map(x => x.k))].filter(Boolean);
// (el texto del «archivo»: el archivo, o los valores de la clave del registro)
async function load(d, file) {
  if (d.fmt === 'reg') { const t = await regQuery(file); if (t == null) throw new Error('noreg'); return t; }
  return fsp.readFile(file, 'latin1');
}
async function read(d) {
  const file = await d.file();
  let txt; try { txt = await load(d, file); } catch { return { file, none: true }; }
  const vals = {};
  for (const k of keysOf(d)) vals[k] = fmtK(d.fmt, k).get(txt, k);
  return { file, vals };
}
// Lo que hay que poner (want: { clave: valor }) con lo que tiene ahora: o = { vendor, rtx, up: quiere escalado, fg: quiere generación del
// juego, fs: quitar la ventana }. why: por qué cada cambio (para el registro y la ficha)
function wantOf(d, vals, o) {
  const want = {}, why = {};
  // (known: los valores que se sabe que usa; si el de ahora no es uno de ellos -o no está-, no se toca)
  const okFmt = (u, cur) => !u.known || (cur != null && u.known.some(x => x.toLowerCase() === String(cur).toLowerCase()));
  if (d.up && d.up.auto) autoUpWant(d.up, vals, o, want, why);
  else if (d.up && o.up && okFmt(d.up, vals[d.up.key])) {
    const cur = vals[d.up.key];
    if (o.vendor === 'nvidia' && o.rtx && d.up.nvidia) { if (cur !== d.up.nvidia) { want[d.up.key] = d.up.nvidia; why[d.up.key] = 'dlss'; } }
    else if (d.up.other && (cur == null || d.up.off.includes(cur))) { want[d.up.key] = d.up.other; why[d.up.key] = 'up'; }
  }
  // (la generación del propio juego -d.fg-: encendida si es la elegida -o.fg-; apagada si la pone Playnido y chocarían -o.fgOff-. Solo con la
  // clave en el archivo y con un valor que se conozca -known-)
  if (d.fg && vals[d.fg.key] != null && (o.fg || (o.fgOff && d.fg.off)) && (!d.fg.known || d.fg.known.includes(vals[d.fg.key]))) {
    const t = o.fg ? d.fg.on : d.fg.off;
    if (vals[d.fg.key] !== t) { want[d.fg.key] = t; why[d.fg.key] = o.fg ? 'fg' : 'fgOff'; }
  }
  // (12-12-2026) el modo del escalado por sus valores -d.mode, los juegos de la tabla-: el del paso elegido (o.mode: q, b o p), también con DLSS del
  // driver u OptiScaler, que lo fuerzan ellos: así el menú del juego dice lo mismo y, si lo suyo falla, el juego ya va en ese modo
  if (d.mode && o.mode && d.mode.vals[o.mode] != null && vals[d.mode.key] != null && d.mode.known.includes(String(vals[d.mode.key]).trim())) {
    const t = d.mode.vals[o.mode];
    if (String(vals[d.mode.key]).trim() !== t) { want[d.mode.key] = t; why[d.mode.key] = 'upMode'; }
  }
  if (d.fs && o.fs && vals[d.fs.key] != null && d.fs.windowed.includes(vals[d.fs.key])) {
    want[d.fs.key] = d.fs.set; why[d.fs.key] = 'fs';
    for (const k of d.fs.also || []) if (vals[k] != null && vals[k] !== d.fs.set) want[k] = d.fs.set;
  }
  // (base: lo del usuario -lo de antes de Playnido, si sigue como lo dejó Playnido; si lo ha cambiado después en el juego, lo nuevo-)
  const rs = (o.prev && o.prev.sets) || [];
  const base = k => { const e = rs.find(x => x.k === k); return e && vals[k] === e.v && e.prev != null ? e.prev : vals[k]; };
  if (d.q) {
    const n = Math.max(0, Math.round(o.qDrop || 0)), H = d.q.heavy || null;
    for (const k of d.q.keys) {
      const cur = vals[k], b = base(k);
      const bi = qNum(d.q, b), ci = qNum(d.q, cur);
      if (ci == null || bi == null) continue;
      const lo = Math.min(d.q.min, bi);
      if (bi > d.q.max) continue;   // (un valor que no se conoce: no se toca)
      // (sin lo pesado señalado -Unity: un solo nivel-, todo por igual; con él, lo pesado a Medio desde el primer nivel -y uno menos con el
      // tercero- y lo demás desde el segundo)
      const t = !H ? (n > 0 ? Math.max(lo, bi - n) : bi)
        : H.includes(k) ? (n > 0 ? Math.max(lo, Math.min(bi - 1, d.q.med - (n >= 3 ? 1 : 0))) : bi)
        : (n > 1 ? Math.max(lo, bi - (n - 1)) : bi);
      if (t !== ci) { want[k] = t === bi ? String(b).trim() : qVal(d.q, t); if (t < bi) why[k] = 'q'; }
    }
  }
  // (las texturas: en Alto si no caben -o.texLow-; si no, las del usuario)
  if (d.tex && vals[d.tex.key] != null) {
    const k = d.tex.key, cur = String(vals[k]).trim(), b = String(base(k) == null ? '' : base(k)).trim();
    if (/^-?\d+$/.test(cur) && /^-?\d+$/.test(b) && +b <= d.tex.max) {
      const t = o.texLow ? Math.min(+b, d.tex.high) : +b;
      if (String(t) !== cur) { want[k] = String(t); if (t < +b) why[k] = 'tex'; }
    }
  }
  // (el trazado de rayos: apagado con o.rtOff; si no, como lo tenía el usuario -si Playnido lo había apagado-)
  if (d.rt) for (const k of d.rt.keys || []) {
    const cur = vals[k]; if (cur == null || !isBool(cur)) continue;
    const b = base(k), t = o.rtOff ? boolSet(cur, false) : b != null && isBool(b) ? boolSet(cur, boolOn(b)) : null;
    if (t != null && t !== String(cur).trim()) { want[k] = t; if (o.rtOff) why[k] = 'rt'; }
  }
  // (la escala de resolución: o.resPct, la del paso elegido -lib/fpsobjetivo.js, up 'res'-; sin él, la del usuario)
  // (div: el juego la guarda como fracción -1.0 = 100 %-; los decimales, los que tenga el valor: «100.000000» de Unreal Engine sigue igual)
  if (d.res && vals[d.res.key] != null) {
    const cur = String(vals[d.res.key]).trim(), m = d.res.div || 1, b = parseFloat(base(d.res.key)) * m, c = parseFloat(cur) * m, dec = (cur.split('.')[1] || '').length;
    if (isFinite(b) && isFinite(c) && b >= d.res.min && b <= d.res.max && /^\d+(\.\d+)?$/.test(cur)) {
      const t = o.resPct > 0 ? Math.max(d.res.min, Math.min(b, o.resPct)) : b;
      if (Math.abs(t - c) > 0.01) { want[d.res.key] = d.res.div ? (t / d.res.div).toFixed(Math.max(2, dec)) : dec ? t.toFixed(dec) : String(Math.round(t)); if (t < b) why[d.res.key] = 'res'; }
    }
  }
  if (d.vs && o.vsOff && vals[d.vs.key] != null && d.vs.on.includes(String(vals[d.vs.key]).trim().toLowerCase())) {
    const off = d.vs.offOf ? d.vs.offOf(vals[d.vs.key]) : d.vs.off;
    if (off != null) { want[d.vs.key] = off; why[d.vs.key] = 'vsync'; }
  }
  if (d.lim && o.T > 0 && vals[d.lim.key] != null) {
    const cur = String(vals[d.lim.key]).trim(), v = parseFloat(cur), dec = (cur.split('.')[1] || '').length;
    const num = n => dec ? n.toFixed(dec) : String(Math.round(n));
    if (d.lim.gen) {
      // (sin conocer el juego: solo si ya es un número de FPS -el 0 o un -1 no se sabe qué son- y nunca se quita)
      const t = o.limT > 0 ? o.limT : v < o.T - 0.5 ? o.T : 0;
      if (/^\d+(\.\d+)?$/.test(cur) && v >= 20 && v <= 1000 && t >= 20 && t <= 1000 && Math.abs(v - t) > 0.5) { want[d.lim.key] = num(t); why[d.lim.key] = 'lim'; }
    } else if (o.limT > 0) {
      // (12-12-2026: el de Playnido -limT- también dentro del juego; en Unreal Engine 0 es «sin límite»)
      if (/^\d+(\.\d+)?$/.test(cur) && Math.abs(v - o.limT) > 0.5) { want[d.lim.key] = num(o.limT); why[d.lim.key] = 'lim'; }
    } else if (v > 0 && v < o.T - 0.5) { want[d.lim.key] = d.lim.off; why[d.lim.key] = 'lim'; }
  }
  // (12-12-2026, el usuario: «no entiendo por qué me sigue poniendo qué ajustes tengo que elegir, el launcher tiene que cambiarlos él»)
  //  - upMode: el modo del escalado por su nombre (o.upMode: q, b o p), solo si lo de ahora es de ese vocabulario
  //  - fgAuto: la generación del propio juego (o.fgOn: true, la suya; false, la pone Playnido -OptiScaler, Smooth Motion, AFMF- y chocan)
  //  - o.learn: lo aprendido de lo que el usuario eligió en el menú del juego ([{ k, v, why }], lib/fpsobjetivo.js upLearnEnd): solo claves
  //    que ya están en el archivo y que no lleva ya otra cosa de aquí
  //    (los dos, por escalado: { dlss, fsr, xess, any } y { dlssg, fsrfg, xefg, any })
  const mk = d.upMode && o.up && MODE_NAME[o.upMode] ? d.upMode[o.upWant] || d.upMode.any : null;
  if (mk && vals[mk] != null) {
    const cur = String(vals[mk]).trim(), m = modeFam(cur);
    if (m && m !== o.upMode) { want[mk] = modeName(o.upMode, cur); why[mk] = 'up'; }
  }
  if (d.fgAuto && o.fgOn != null) {
    // (encendida: la que toca -o la única-; apagada: todas)
    const ks = o.fgOn ? [d.fgAuto[o.fgName] || d.fgAuto.any].filter(Boolean) : Object.values(d.fgAuto);
    for (const k of ks) {
      if (!isBool(vals[k])) continue;
      const t = boolSet(vals[k], !!o.fgOn);
      if (t != null && t !== String(vals[k]).trim()) { want[k] = t; why[k] = o.fgOn ? 'fg' : 'fgOff'; }
    }
  }
  const own = new Set(keysOf(Object.assign({}, d, { learn: null })).map(k => String(k).replace(/^[a-z]+\|/, '').toLowerCase()));
  for (const e of o.learn || []) {
    if (!e || !e.k || e.k in want || vals[e.k] == null || own.has(String(e.k).replace(/^[a-z]+\|/, '').toLowerCase())) continue;
    if (String(vals[e.k]).trim() !== String(e.v)) { want[e.k] = String(e.v); why[e.k] = e.why || 'up'; }
  }
  return { want, why };
}
// El escalado de un juego sin conocerlo (d.up.auto, de lib/cfgfind.js). o.upWant: el que tiene que quedar puesto en el juego (dlss, fsr o
// xess; lib/fpsobjetivo.js). Con NVIDIA RTX y DLSS, se pone aunque tuviera otro; en las demás, solo si no tenía ninguno (como en la tabla)
function autoUpWant(u, vals, o, want, why) {
  const w = o.up && o.upWant, nv = o.vendor === 'nvidia' && o.rtx && w === 'dlss';
  if (!w) return;
  const B = u.bools || {}, ks = Object.keys(B).filter(x => isBool(vals[B[x]]));
  if (B[w] && vals[B[w]] != null) {
    const anyOn = ks.some(x => boolOn(vals[B[x]]));
    if (!nv && anyOn) return;
    for (const x of ks) {
      const v = boolSet(vals[B[x]], x === w);
      if (v != null && v !== String(vals[B[x]]).trim()) { want[B[x]] = v; if (x === w) why[B[x]] = nv ? 'dlss' : 'up'; }
    }
    return;
  }
  if (u.text && vals[u.text] != null) {
    const cur = String(vals[u.text]).trim(), fam = upFam(cur);
    if (fam == null || fam === w) return;
    if (nv || fam === 'off') { want[u.text] = upName(w, cur); why[u.text] = nv ? 'dlss' : 'up'; }
  }
}
// Cuántos niveles se puede bajar la calidad (lo que hay en el grupo que más tiene por encima del mínimo; desde lo del usuario)
// (con el trazado de rayos encendido por el usuario, al menos uno: el primer nivel lo apaga)
function qRoom(d, vals, prev) {
  if (!d || !(d.q || d.rt)) return 0;
  const rs = (prev && prev.sets) || [];
  const bOf = k => { const e = rs.find(x => x.k === k); return e && vals[k] === e.v && e.prev != null ? e.prev : vals[k]; };
  let r = 0;
  for (const k of (d.q && d.q.keys) || []) {
    const b = bOf(k);
    const n = qNum(d.q, b);
    if (n != null && n <= d.q.max) r = Math.max(r, n - d.q.min);
  }
  if (d.rt && (d.rt.keys || []).some(k => boolOn(bOf(k)))) r = Math.max(r, 1);
  return r;
}
// Escribe want en el archivo. prevRec: lo apuntado de antes (si ya se había cambiado: lo «de antes» sigue siendo lo del usuario). bakDir:
// dónde guardar la copia del archivo la primera vez. Devuelve el apunte nuevo { file, sets: [{ k, prev, v }] } o { error }
async function apply(d, want, prevRec, bakDir) {
  const file = await d.file();
  let txt; try { txt = await load(d, file); } catch (e) { return { error: 'nofile', file }; }
  const sets = (prevRec && prevRec.file === file ? prevRec.sets || [] : []).map(x => Object.assign({}, x));
  let out = txt;
  for (const [k, v] of Object.entries(want)) {
    const f = fmtK(d.fmt, k), cur = f.get(out, k);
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
    // (la copia de los datos de Playnido: ¿ya estaba? -la primera que se guardó, el archivo como lo tenía el usuario-)
    const pb = bakDir ? path.join(bakDir, path.basename(file)) : null, hadPb = !!(pb && fs.existsSync(pb));
    if (bakDir) { try { await fsp.mkdir(bakDir, { recursive: true }); if (!hadPb) await fsp.writeFile(pb, txt, 'latin1'); } catch {} }
    await bakNext(file, txt, prevRec, hadPb ? pb : null);
    try { await writeKeep(file, out); } catch (e) { return { error: e.code === 'EPERM' || e.code === 'EACCES' ? 'perm' : 'write', file }; }
  }
  return { file, sets, changed: out !== txt };
}
// (escrito aparte y cambiado de nombre: si algo falla a medias, el archivo del juego no se queda roto)
// (12-12-2026: los de solo lectura -puestos así por el usuario, para que el juego no los cambie-: se quita el atributo para escribir y se
// vuelve a poner. Antes fallaban siempre -«perm»- y el plan contaba con lo que no se había podido poner)
async function writeKeep(file, out) {
  const tmp = file + '.playnido-tmp';
  let ro = false;
  try { ro = !((await fsp.stat(file)).mode & 0o200); } catch {}
  try {
    if (ro) await fsp.chmod(file, 0o666);
    await fsp.writeFile(tmp, out, 'latin1'); await fsp.rename(tmp, file);
  } catch (e) { await fsp.unlink(tmp).catch(() => {}); if (ro) await fsp.chmod(file, 0o444).catch(() => {}); throw e; }
  if (ro) await fsp.chmod(file, 0o444).catch(() => {});
  return ro;
}
// (el usuario: «antes de modificar cualquier .ini del juego, deja una copia <archivo>.bak (una vez, la original; no la sobrescribas con
// versiones ya modificadas)») además de la de los datos de Playnido, otra al lado del archivo del juego. Con el archivo como lo tenía el
// usuario: el de ahora si Playnido aún no le tiene nada cambiado; si ya se lo tenía -de antes de haber .bak-, la primera copia de los datos
// de Playnido (pb); sin ninguna de las dos, no se hace. Si ya hay un .bak (de antes, o del propio usuario), no se toca
async function bakNext(file, txt, prevRec, pb) {
  try {
    const b = file + '.bak';
    if (fs.existsSync(b)) return false;
    const pending = !!(prevRec && prevRec.file === file && (prevRec.sets || []).length);
    if (!pending) await fsp.writeFile(b, txt, 'latin1');
    else if (pb) await fsp.copyFile(pb, b);
    else return false;
    return true;
  } catch { return false; }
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
    const fk = fmtK(fmt, s.k), cur = fk.get(out, s.k);
    if (cur !== s.v) { left.push(s.k); continue; }
    // (una clave genérica que ya no se puede cambiar -ahora sale dos veces-: se deja como esté)
    const n = s.prev == null ? fk.del(out, s.k) : fk.set(out, s.k, s.prev);
    if (n == null) { left.push(s.k); continue; }
    out = n;
  }
  if (out !== txt) {
    try { await writeKeep(rec.file, out); } catch (e) { return { ok: false, err: e.message }; }
  }
  return { ok: true, left };
}
// ¿El escalado del juego queda bien puesto (lo que hay o lo que se va a poner)? false: la clave no está o tiene un valor que no se conoce
// -no se ha tocado- y el usuario tiene que elegirlo en el menú del juego
function upOk(d, vals, o, want) {
  if (!d || !d.up) return true;
  if (d.up.auto) {
    // (sin conocer el juego: el interruptor del que toca, encendido, o la clave de texto con su nombre)
    const w = o && o.upWant, B = d.up.bools || {}, now = k => want && k in want ? want[k] : vals[k];
    if (!w) return true;
    if (B[w] && isBool(vals[B[w]])) return boolOn(now(B[w]));
    if (d.up.text && vals[d.up.text] != null) return upFam(now(d.up.text)) === w;
    return false;
  }
  // (check: solo se mira -no se saben los nombres de todos-: en NVIDIA RTX, DLSS; en las demás, cualquiera encendido)
  if (d.up.check) { const f = upFam(String(vals[d.up.key] == null ? '' : vals[d.up.key])); return o.vendor === 'nvidia' && o.rtx ? f === 'dlss' : !!f && f !== 'off' && f !== 'dlss'; }
  if (want && d.up.key in want) return true;
  const cur = vals[d.up.key], lc = x => String(x == null ? '' : x).toLowerCase();
  if (cur == null || (d.up.known && !d.up.known.some(x => lc(x) === lc(cur)))) return false;
  if (o.vendor === 'nvidia' && o.rtx && d.up.nvidia) return lc(cur) === lc(d.up.nvidia);
  return !d.up.off.some(x => lc(x) === lc(cur));
}
// (¿el modo y la generación quedan como se quería? false: la clave no está o tiene un valor que no se conoce -se elige en el menú del juego-)
function modeOk(d, vals, o, want) { return !d || !d.mode || !o.mode || d.mode.vals[o.mode] == null || (d.mode.key in want ? want[d.mode.key] : String(vals[d.mode.key] == null ? '' : vals[d.mode.key]).trim()) === d.mode.vals[o.mode]; }
function fgOk(d, vals, o, want) { return !d || !d.fg || !o.fg || (d.fg.key in want ? want[d.fg.key] : vals[d.fg.key]) === d.fg.on; }
// (lo que se sabe de un juego de la tabla sin mirar su carpeta: has, lo que trae; noOs, que OptiScaler no va en él)
function known(g, exes) { const d = find(g, exes || []); return d && GAMES.includes(d) ? d : null; }
function byId(id) {
  const s = String(id || '');
  if (s.startsWith('ue:')) return SAFE(s.slice(3)) ? ueOf(s.slice(3)) : null;
  if (s.startsWith('unity:')) { const [co, pr] = s.slice(6).split('|'); return co && pr && SAFE(co) && SAFE(pr) ? unityOf(co, pr) : null; }
  // (los genéricos: para dejarlos como estaban basta el formato -el archivo y las claves van en lo apuntado-)
  if (s.startsWith('auto:')) return { id: s, title: s.slice(5), fmt: 'auto', engine: 'auto', file: async () => null };
  if (s.startsWith('ueeng:')) return { id: s, title: s.slice(6) + ' (Engine.ini)', fmt: 'auto', engine: 'ue', file: async () => null };
  return GAMES.find(x => x.id === s) || null;
}
// (auto: para lib/cfgfind.js -dónde está cada clave y qué valores entiende-; _t.setSaved / setDocs: las pruebas, con carpetas de mentira;
// engineOf: el Engine.ini de los de Unreal Engine)
module.exports = { find, known, read, wantOf, upOk, modeOk, fgOk, qRoom, apply, restore, byId, engineOf, GAMES, docsDir, savedGames,
  auto: { find: autoFind, get: FMT.auto.get, upFam, modeFam, isBool, boolOn, VS_ON },
  _t: { FMT, savedGames, setSaved: d => { savedP = Promise.resolve(d); }, setDocs: d => { docsP = Promise.resolve(d); } } };
