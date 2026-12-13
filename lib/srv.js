// La puerta al servidor de Playnido: todas las peticiones de la app pasan por aquí (precios de la Tienda, amigos, cuenta, interruptores).
// (12-12-2026, el usuario: «mejora lo rápido que cargan las cosas en la tienda y se ven los precios») desde su conexión el servidor deja de
// contestar a ratos -la operadora bloquea direcciones de Cloudflare, por ejemplo los días de partido; desde fuera contesta- y cada petición se
// quedaba esperando entera, de 8 a 15 s, una detrás de otra: la Tienda parecía colgada. Ahora, si hace más de un minuto que no contesta nada, se
// mira primero si se llega (solo conectar: 2,5 s, una vez para todas las que esperan) y, si no, las demás fallan al momento un rato corto
// (15 s, 30 s y, como mucho, un minuto) y se vuelve a mirar. Quien la usa hace lo mismo que sin conexión: enseñar lo último que se supo.
const net = require('net');
const SERVER = process.env.PLAYNIDO_SERVER || 'https://playnido.playnido2.workers.dev';   // (la variable, solo para probar en local)
const U = (() => { try { return new URL(SERVER); } catch { return null; } })();
const PORT = U ? +U.port || (U.protocol === 'http:' ? 80 : 443) : 443;
const PROBE = 2500, TRUST = 60e3, WAITS = [15e3, 30e3, 60e3];
let okAt = 0, downUntil = 0, fails = 0, probing = null;
const subs = new Set();
let isUp = true, again = null;
const down = () => Date.now() < downUntil;
const tell = up => { if (up === isUp) return; isUp = up; for (const f of subs) { try { f(up); } catch {} } };
function bad() {
  // (las que ya estaban esperando cuando dejó de contestar fallan después, una tras otra: no cuentan como fallos nuevos. Antes, cinco a la vez subían la
  // espera a un minuto y la Tienda no se enteraba de que había vuelto hasta mucho después -pruebas/tienda/corte2.js: nunca, en 50 s-)
  if (down()) return;
  okAt = 0; downUntil = Date.now() + WAITS[Math.min(fails, WAITS.length - 1)]; fails++;
  tell(false);
  // (quien escucha -la Tienda abierta- se entera de que ha vuelto sin tener que pedirle nada: al acabar la espera se mira solo si se llega)
  if (subs.size) { clearTimeout(again); again = setTimeout(() => reach().then(ok => { if (ok) tell(true); }), downUntil - Date.now() + 50); if (again.unref) again.unref(); }
}
function good() { okAt = Date.now(); downUntil = 0; fails = 0; tell(true); }
// ¿Se llega? Solo se conecta: no se pide nada
const connects = ms => new Promise(res => {
  let end = false, s = null;
  const fin = ok => { if (end) return; end = true; clearTimeout(t); try { s && s.destroy(); } catch {} res(ok); };
  const t = setTimeout(() => fin(false), ms);
  try { s = net.connect({ host: U.hostname.replace(/^\[|\]$/g, ''), port: PORT, autoSelectFamily: true }); s.on('connect', () => fin(true)); s.on('error', () => fin(false)); } catch { fin(false); }
});
async function reach() {
  if (!U) return false;
  if (down()) return false;
  if (Date.now() - okAt < TRUST) return true;
  if (!probing) probing = connects(PROBE).then(ok => { probing = null; if (!ok) bad(); return ok; });
  return probing;
}
const offline = () => { const e = new Error('el servidor de Playnido no contesta'); e.code = 'SRV_DOWN'; return e; };
// Como fetch, pero con la ruta («/v1/…») y un tope de tiempo (ms, para la respuesta entera). Falla con code 'SRV_DOWN' si no se llega
async function srvFetch(path, opts, ms) {
  if (!await reach()) throw offline();
  try { const r = await fetch(SERVER + path, { ...(opts || {}), signal: AbortSignal.timeout(ms || 10000) }); good(); return r; }
  catch (e) { bad(); throw e; }
}
// onChange(f): f(true) cuando vuelve a contestar, f(false) cuando deja de hacerlo. Devuelve cómo dejar de escuchar
const onChange = f => { subs.add(f); return () => subs.delete(f); };
module.exports = { SERVER, fetch: srvFetch, reach, down, onChange };
