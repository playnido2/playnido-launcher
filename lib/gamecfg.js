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
};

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
  },
];

// El juego de la tabla que es este (por su id de Steam o por su .exe dentro de su carpeta); null si no está
function find(g, exes) {
  if (!g) return null;
  for (const d of GAMES) {
    if (g.store === 'steam' && d.steam && d.steam.includes(String(g.id))) return d;
    if (d.exe && (exes || []).some(p => d.exe.test(String(p || '')))) return d;
  }
  return null;
}
async function read(d) {
  const file = await d.file();
  let txt; try { txt = await fsp.readFile(file, 'latin1'); } catch { return { file, none: true }; }
  const f = FMT[d.fmt], vals = {};
  for (const k of [d.up && d.up.key, d.fs && d.fs.key, d.fg && d.fg.key, d.mode && d.mode.key].filter(Boolean)) vals[k] = f.get(txt, k);
  return { file, vals };
}
// Lo que hay que poner (want: { clave: valor }) con lo que tiene ahora: o = { vendor, rtx, up: quiere escalado, fg: quiere generación del
// juego, fs: quitar la ventana }. why: por qué cada cambio (para el registro y la ficha)
function wantOf(d, vals, o) {
  const want = {}, why = {};
  if (d.up && o.up) {
    const cur = vals[d.up.key];
    if (o.vendor === 'nvidia' && o.rtx && d.up.nvidia) { if (cur !== d.up.nvidia) { want[d.up.key] = d.up.nvidia; why[d.up.key] = 'dlss'; } }
    else if (d.up.other && (cur == null || d.up.off.includes(cur))) { want[d.up.key] = d.up.other; why[d.up.key] = 'up'; }
  }
  if (d.fg && o.fg && vals[d.fg.key] !== d.fg.on) { want[d.fg.key] = d.fg.on; why[d.fg.key] = 'fg'; }
  if (d.fs && o.fs && vals[d.fs.key] != null && d.fs.windowed.includes(vals[d.fs.key])) { want[d.fs.key] = d.fs.set; why[d.fs.key] = 'fs'; }
  return { want, why };
}
// Escribe want en el archivo. prevRec: lo apuntado de antes (si ya se había cambiado: lo «de antes» sigue siendo lo del usuario). bakDir:
// dónde guardar la copia del archivo la primera vez. Devuelve el apunte nuevo { file, sets: [{ k, prev, v }] } o { error }
async function apply(d, want, prevRec, bakDir) {
  const file = await d.file();
  let txt; try { txt = await fsp.readFile(file, 'latin1'); } catch (e) { return { error: 'nofile', file }; }
  const f = FMT[d.fmt];
  const sets = (prevRec && prevRec.file === file ? prevRec.sets || [] : []).map(x => Object.assign({}, x));
  let out = txt;
  for (const [k, v] of Object.entries(want)) {
    const cur = f.get(out, k);
    if (cur === v) continue;
    const n = f.set(out, k, v); if (n == null) return { error: 'format', file };
    out = n;
    const e = sets.find(x => x.k === k);
    if (e) e.v = v; else sets.push({ k, prev: cur, v });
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
  let txt; try { txt = await fsp.readFile(rec.file, 'latin1'); } catch { return { ok: true, gone: true }; }
  const f = FMT[(d && d.fmt) || rec.fmt || 'attr'];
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
const byId = id => GAMES.find(x => x.id === id) || null;
// (_t.setSaved: las pruebas, con una carpeta «Partidas guardadas» de mentira)
module.exports = { find, read, wantOf, apply, restore, byId, GAMES, _t: { FMT, savedGames, setSaved: d => { savedP = Promise.resolve(d); } } };
