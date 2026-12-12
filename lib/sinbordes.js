// El menú rápido y los FPS, encima del juego (12-12-2026, el usuario: «en Dark Souls 3 no entiendo por qué al darle al botón del centro se va a otra
// pantalla en vez de abrir ahí el menú rápido, y además no puedo ver los FPS»).
// Un juego a pantalla completa EXCLUSIVA se queda la pantalla entera para él: Windows no puede pintar nada encima (ni el contador) y, en cuanto otra
// ventana coge el foco (el menú), el juego se minimiza solo y se ve lo de detrás. En las partidas del usuario (pad.log, 12-12): «vuelta (ventana …,
// estaba minimizada)» después de cada menú. La solución es que el juego vaya a pantalla completa SIN BORDES, sin meter nada dentro de él (nada de
// inyectar: antitrampas):
//  1. Los que solo ofrecen «pantalla completa» o «ventana» (TABLA): antes de abrirlos se pone «ventana» en SU archivo de ajustes y, al salir su
//     ventana, pad.exe le quita el marco y la pone a pantalla completa («bless»). Al cerrarlo, su ajuste vuelve a como estaba. Comprobado que
//     Smooth Motion funciona igual así, también con las ventanas D3D11 antiguas.
//  2. Cualquier otro que esté en exclusiva cuando se pide el menú (o al abrirse, con el contador puesto): se le manda su propio Alt+Intro, el atajo de
//     Windows para pasar de pantalla completa a ventana («unexcl» de pad.exe), y después lo mismo. Si no hace caso, no se insiste (noExcl): el menú
//     sale con la imagen del juego detrás y lo explica.
// Nunca con antitrampas. Solo en modo consola. Si el juego cambia su ajuste mientras se juega (lo ha elegido la persona), se queda el suyo.
const fs = require('fs'), path = require('path'), os = require('os');

const FILE = 'sinbordes.json';
let d = null;   // { readJ, writeJ, log, pad, consola, running, game, screen, antiCheat, wins }
let st = { prev: {}, no: {}, yes: {}, noExcl: {} };   // prev: lo de antes de cada juego (mientras está abierto); no: ya no tocar su archivo; yes / noExcl: le hace caso, o no, a Alt+Intro
const save = () => { try { d.writeJ(FILE, st); } catch (e) { d.log(e); } };
const APPDATA = () => process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');

// FromSoftware (Dark Souls III, Sekiro): GraphicsConfig.xml en UTF-16, <ScreenMode>FULLSCREEN|WINDOW</ScreenMode> y la resolución de cada modo
// (comprobado con el de Dark Souls III de este PC; Sekiro usa el mismo archivo). Elden Ring no: lleva antitrampas y ya trae «sin bordes»
const xmlFrom = file => ({
  file,
  // → { buf, prev } con «ventana» puesto, o null si no hace falta (ya en ventana o sin bordes) o no es lo que se espera
  make(buf) {
    const enc = buf.length > 3 && buf[1] === 0 ? 'utf16le' : buf.length > 2 && buf[0] === 0xFF && buf[1] === 0xFE ? 'utf16le' : 'utf8';
    const t = buf.toString(enc), m = t.match(/<ScreenMode>\s*FULLSCREEN\s*<\/ScreenMode>/); if (!m) return null;
    const val = k => { const x = t.match(new RegExp('<' + k + '>\\s*(\\d+)\\s*</' + k + '>')); return x ? x[1] : null; };
    let n = t.replace(m[0], '<ScreenMode>WINDOW</ScreenMode>');
    const prev = { mode: m[0] };
    // (en ventana, con la resolución que tenía a pantalla completa: misma calidad y mismos FPS; Windows la estira a la pantalla)
    for (const k of ['Width', 'Height']) {
      const fk = 'Resolution-FullScreen' + k, wk = 'Resolution-WindowScreen' + k, f = val(fk), w = val(wk);
      if (f && w && f !== w) { prev[wk] = w; n = n.replace(new RegExp('(<' + wk + '>\\s*)\\d+(\\s*</' + wk + '>)'), (_, a, b) => a + f + b); }
    }
    return { buf: Buffer.from(n, enc), prev, enc };
  },
  // → { buf } con lo de antes; { mine: false } si el juego o la persona lo han cambiado; null si no se entiende
  undo(buf, prev) {
    const enc = buf.length > 3 && buf[1] === 0 ? 'utf16le' : buf.length > 2 && buf[0] === 0xFF && buf[1] === 0xFE ? 'utf16le' : 'utf8';
    let t = buf.toString(enc);
    const m = t.match(/<ScreenMode>\s*([^<]*?)\s*<\/ScreenMode>/); if (!m) return null;
    if (m[1] !== 'WINDOW') return { mine: false };
    t = t.replace(m[0], prev.mode);
    for (const [k, v] of Object.entries(prev)) if (k !== 'mode') t = t.replace(new RegExp('(<' + k + '>\\s*)\\d+(\\s*</' + k + '>)'), (_, a, b) => a + v + b);
    return { buf: Buffer.from(t, enc), mine: true };
  },
});
const TABLA = [
  Object.assign({ id: 'ds3', steam: '374320' }, xmlFrom(() => path.join(APPDATA(), 'DarkSoulsIII', 'GraphicsConfig.xml'))),
  Object.assign({ id: 'sekiro', steam: '814380' }, xmlFrom(() => path.join(APPDATA(), 'Sekiro', 'GraphicsConfig.xml'))),
];
const entry = g => g && TABLA.find(x => g.key === 'steam:' + x.steam || String(g.appid || g.id || '') === x.steam);
// (entero o nada: si se va la luz a medias, queda el de antes)
function put(f, buf) { const t = f + '.playnido'; fs.writeFileSync(t, buf); try { fs.renameSync(t, f); } catch (e) { try { fs.unlinkSync(t); } catch {} fs.writeFileSync(f, buf); } }

function init(o) {
  d = o;
  const r = d.readJ(FILE, null); if (r && typeof r === 'object') st = Object.assign(st, r);
  for (const k of ['prev', 'no', 'yes', 'noExcl']) if (!st[k] || typeof st[k] !== 'object') st[k] = {};
  // (Playnido se cerró con el juego abierto: lo suyo, como estaba, en cuanto se sepa que ya no lo está)
  setTimeout(() => { for (const k of Object.keys(st.prev)) if (!d.running().includes(k)) back(k); }, 15000);
}
const on = g => !!(d && g && d.consola() && d.ok() && !d.antiCheat(g));

// antes de abrirlo
function before(g) {
  try {
    const e = entry(g); if (!e || !on(g) || st.no[g.key]) return false;
    if (st.prev[g.key]) back(g.key);
    const f = e.file(); let buf; try { buf = fs.readFileSync(f); } catch { return false; }   // (aún no se ha abierto nunca: sin archivo)
    const r = e.make(buf); if (!r) return false;
    st.prev[g.key] = r.prev; save();   // (apuntado ANTES de tocar el archivo)
    put(f, r.buf);
    // (si al final no se abre -cancelado, Steam no puede-, como estaba)
    const p = st.prev[g.key]; setTimeout(() => { if (st.prev[g.key] === p && !d.running().includes(g.key)) back(g.key); }, 5 * 60e3);
    d.log(`[sin bordes] ${g.title}: pantalla completa sin bordes mientras se juega (el menú rápido y los FPS, encima)`);
    return true;
  } catch (e) { d.log(e); return false; }
}
// al cerrarlo
function back(key) {
  const prev = st.prev[key]; if (!prev) return;
  const g = d.game(key) || { key }, e = entry(g) || TABLA.find(x => key === 'steam:' + x.steam);
  try {
    if (e) {
      const f = e.file(), r = e.undo(fs.readFileSync(f), prev);
      if (r && r.mine) put(f, r.buf);
      else if (r) { st.no[key] = 1; d.log(`[sin bordes] ${g.title || key}: se ha cambiado su pantalla completa en sus opciones: se queda la suya`); }
    }
    delete st.prev[key]; save();
  } catch (err) { if (err && err.code === 'ENOENT') { delete st.prev[key]; save(); } else d.log(err); }
}
function onRunning(running, ended) { for (const k of ended || []) if (st.prev[k]) setTimeout(() => { if (!d.running().includes(k)) back(k); }, 4000); }

// Su ventana ya está: sin marco y a pantalla completa, varias veces en los primeros segundos (algunos cambian de ventana al cargar)
const mine = key => !!st.prev[key] || !!(live && live.key === key && live.ok);
let live = null;   // { key, ok } (pasado a ventana con Alt+Intro en esta partida)
async function shown(key) {
  if (!d) return;
  const g = d.game(key); if (!on(g)) return;
  if (!live || live.key !== key) live = { key, ok: false, tried: false };
  const me = live;
  for (const t of [300, 1200, 2500, 4000, 7000, 15000, 30000]) {
    await new Promise(r => setTimeout(r, t));
    if (live !== me || !d.running().includes(key)) return;
    if (d.busy()) continue;   // (con el menú rápido delante, no)
    if (mine(key)) { const w = await d.win(key).catch(() => null); if (w && !w.min) await d.pad('bless', w.hwnd, 2500); }
    // (a los pocos segundos, uno que sigue en exclusiva: una sola vez, y solo si hace falta ya -el contador de FPS puesto- o si otras veces se ha
    // dejado; si no, al pedir el menú rápido)
    else if (!me.tried && t >= 4000 && (st.yes[key] || d.hud())) { const w = await d.win(key).catch(() => null); if (w && await excl(key, w.hwnd)) return; }
  }
}
// ¿Está en exclusiva? Entonces se pasa a ventana sin bordes. → true si se puede pintar encima (también si no estaba en exclusiva), false si no hay
// manera, null si no se sabe
async function excl(key, hwnd) {
  const g = d && d.game(key); if (!g || !hwnd) return null;
  const q = await d.pad('excl', hwnd, 800);
  if (!q) return null;
  if (!/^si/.test(q)) return true;
  if (!on(g) || st.noExcl[key]) return false;
  if (live && live.key === key) live.tried = true;
  const r = await d.pad('unexcl', hwnd, 4500), ok = /^ok/.test(r || '');
  if (ok) { if (!live || live.key !== key) live = { key, tried: true }; live.ok = true; st.yes[key] = 1; save(); }
  else if (r) { st.noExcl[key] = 1; save(); }
  d.log(`[sin bordes] ${g.title}: estaba a pantalla completa exclusiva: ${ok ? 'pasado a sin bordes' : 'no se deja (' + (r || 'sin respuesta') + '): el menú rápido saldrá con su imagen detrás'}`);
  return ok;
}
module.exports = { init, before, onRunning, shown, excl, entry, TABLA };
