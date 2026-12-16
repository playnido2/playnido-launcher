// Amigos de Nintendo Switch / Switch 2: la lista de la app Nintendo Switch Online («Coral»), con quién está conectado y a qué juega.
// (el usuario: «y lo de amigos de Switch no voy a poder tenerlo?»)
//
// Nintendo no tiene una forma oficial de leerla. Coral pide en cada inicio de sesión un valor «f» que solo calcula su app, y desde la
// 3.x cifra sus peticiones: eso lo hace el servicio externo nxapi-znca-api (https://github.com/samuelthomas2774/nxapi-znca-api), con el
// cliente «Playnido» registrado en nxapi-auth. Lo que esto se compromete a hacer (política de privacidad publicada y sus condiciones,
// https://github.com/samuelthomas2774/nxapi-znca-api/blob/docs/docs/public-api-terms.md):
//   - antes de iniciar sesión con Nintendo se explica que el id_token, el token de Coral y lo que responde Coral pasan por ese servicio,
//     con su enlace, y solo se sigue si se acepta (renderer/app.js);
//   - la sesión de la cuenta Nintendo y el token de Coral se guardan cifrados (accounts.dat, protección de Windows) y el de Coral se
//     reutiliza hasta que caduca; los tokens de nxapi-auth solo están en memoria y nunca se escriben;
//   - User-Agent «Playnido/<versión> (+web)»; sin timestamp ni request_id; sin reintentos automáticos (salvo volver a entrar una vez en
//     Coral cuando dice que su token ha caducado, como hace su app);
//   - solo se pide la lista cuando se mira (pestaña Amigos o el menú rápido abierto), como mucho una vez por minuto;
//   - al desconectar se borra todo al momento.
// (el protocolo de Coral, sacado de leer nxapi: AGPL, así que aquí no hay código suyo, solo lo que hay que enviar)
const crypto = require('crypto');

const CLIENT = '71b963c1b7b6d119';   // (la app Nintendo Switch Online)
const SCOPE = 'openid user user.birthday user.mii user.screenName';
const ZNC = 'https://api-lp1.znc.srv.nintendo.net';
const ZNCA_API = 'https://nxapi-znca-api.fancy.org.uk/api/znca/';
const NXAUTH_TOKEN = 'https://nxapi-auth.fancy.org.uk/api/oauth/token';
const NXAUTH_CLIENT = 'NVa45BfbII72dxjQLoYrHg';   // (el cliente «Playnido» de nxapi-auth: público, sin secreto)
const NXAUTH_SCOPE = 'ca:gf ca:er ca:dr';
const ZNCA_FALLBACK = '3.6.0';
// X-znca-Client-Version: sus normas piden mandarla siempre y que sea un valor FIJO de la aplicación, nunca sacado sobre la marcha (así saben
// qué programas pueden no ser compatibles con una versión nueva de Coral). Desde la 3.1.0 es un texto al azar que da quien lleva nxapi; este
// es el de la 3.6.0, el que nos indicó en el hilo de Playnido (10-12-2026). Con cada versión nueva de Coral hay que mirar si lo cambia
const NXAUTH_CLIENT_VERSION = process.env.PLAYNIDO_ZNCA_CLIENT_VERSION || '2k7EnRvh__pWRtnN';
const T = ms => AbortSignal.timeout(ms || 20000);
const b64u = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

let store = { get: () => null, set: () => {} }, appVersion = '1.0.0', log = () => {};
const UA = () => `Playnido/${appVersion} (+https://playnido2.github.io/playnido/)`;
function init(o) { store = o.store || store; appVersion = o.version || appVersion; log = o.log || log; }

class NsfError extends Error { constructor(msg, code) { super(msg); this.code = code || null; } }

// ---------- iniciar sesión con la cuenta Nintendo (la de la app Nintendo Switch Online) ----------
let pending = null;
function authUrl() {
  const verifier = b64u(crypto.randomBytes(32)), state = b64u(crypto.randomBytes(36));
  pending = { verifier, state };
  const q = new URLSearchParams({
    state, redirect_uri: `npf${CLIENT}://auth`, client_id: CLIENT, scope: SCOPE, response_type: 'session_token_code',
    session_token_code_challenge: b64u(crypto.createHash('sha256').update(verifier).digest()), session_token_code_challenge_method: 'S256', theme: 'login_form',
  });
  return { url: 'https://accounts.nintendo.com/connect/1.0.0/authorize?' + q, prefix: `npf${CLIENT}://`, scheme: `npf${CLIENT}` };
}
async function json(r, what) {
  let j = null; try { j = await r.json(); } catch {}
  if (!r.ok) throw new NsfError(`${what}: ${(j && (j.error_description || j.errorMessage || j.error)) || 'respondió ' + r.status}`, (j && j.error) || r.status);
  return j;
}
async function naToken(session) {
  const r = await fetch('https://accounts.nintendo.com/connect/1.0.0/api/token', { method: 'POST', signal: T(),
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': 'Dalvik/2.1.0 (Linux; U; Android 12)' },
    body: JSON.stringify({ client_id: CLIENT, session_token: session, grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer-session-token' }) });
  if (r.status === 400 || r.status === 401) { store.set(null); throw new NsfError('Tu sesión de Nintendo ha caducado: vuelve a conectar los amigos de Switch', 'relogin'); }
  return json(r, 'Cuenta Nintendo');
}
async function naUser(access) {
  const r = await fetch('https://api.accounts.nintendo.com/2.0.0/users/me', { signal: T(), headers: { Authorization: 'Bearer ' + access, Accept: 'application/json', 'User-Agent': 'NASDKAPI; Android' } });
  return json(r, 'Cuenta Nintendo');
}
async function connect(redirectUrl) {
  const p = new URLSearchParams(String(redirectUrl).split('#')[1] || '');
  const code = p.get('session_token_code');
  if (!code || !pending) throw new NsfError('Nintendo no ha devuelto el código de sesión');
  if (p.get('state') && p.get('state') !== pending.state) throw new NsfError('La respuesta de Nintendo no es la esperada: vuelve a intentarlo');
  const r = await fetch('https://accounts.nintendo.com/connect/1.0.0/api/session_token', { method: 'POST', signal: T(),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', 'User-Agent': 'NASDKAPI; Android' },
    body: new URLSearchParams({ client_id: CLIENT, session_token_code: code, session_token_code_verifier: pending.verifier }).toString() });
  pending = null;
  const st = await json(r, 'Cuenta Nintendo');
  const t = await naToken(st.session_token);
  const me = await naUser(t.access_token);
  store.set({ session: st.session_token, naId: me.id, lang: me.language || 'es-ES', user: me.nickname || me.screenName || null, connected: Date.now() });
  cache = null;
  // (se comprueba ya, con la lista: si algo falla se ve al conectar y no la primera vez que se mira)
  try { await list(true); } catch (e) { log(e); return { warn: e.message }; }
  return { ok: true };
}

// ---------- nxapi-znca-api (en memoria) ----------
let nx = null, nxVer = null;
async function nxToken() {
  if (nx && nx.exp > Date.now() + 30000) return nx;
  const body = new URLSearchParams({ client_id: NXAUTH_CLIENT });
  if (nx && nx.refresh) { body.set('grant_type', 'refresh_token'); body.set('refresh_token', nx.refresh); }
  else { body.set('grant_type', 'client_credentials'); body.set('scope', NXAUTH_SCOPE); }
  const r = await fetch(NXAUTH_TOKEN, { method: 'POST', signal: T(), headers: { Accept: 'application/json', 'User-Agent': UA() }, body });
  let j = null; try { j = await r.json(); } catch {}
  if (!r.ok && nx && nx.refresh && j && j.error === 'invalid_grant') { nx = null; return nxToken(); }   // (lo que dicen sus normas)
  if (!r.ok) throw new NsfError('nxapi-znca-api: ' + ((j && (j.error_description || j.error)) || 'respondió ' + r.status));
  nx = { token: j.access_token, exp: Date.now() + (j.expires_in || 600) * 1000, refresh: j.refresh_token || null };
  return nx;
}
async function zncaVersion() {
  if (nxVer) return nxVer;
  try {
    const r = await fetch(ZNCA_API + 'config', { signal: T(10000), headers: { 'User-Agent': UA(), Accept: 'application/json' } });
    const j = await r.json(); nxVer = String(j.nso_version || (j.versions && j.versions[0] && j.versions[0].version) || ZNCA_FALLBACK);
  } catch { nxVer = ZNCA_FALLBACK; }
  return nxVer;
}
async function nxCall(pathName, body, accept) {
  const t = await nxToken(), ver = await zncaVersion();
  const h = { 'Content-Type': 'application/json', Accept: accept || 'application/json', 'User-Agent': UA(), Authorization: 'Bearer ' + t.token, 'X-znca-Platform': 'Android', 'X-znca-Version': ver, 'X-znca-Client-Version': NXAUTH_CLIENT_VERSION };
  const r = await fetch(ZNCA_API + pathName, { method: 'POST', signal: T(30000), headers: h, body: JSON.stringify(body) });
  if (r.status === 401) nx = null;   // (el siguiente intento, cuando se vuelva a mirar, pide otro)
  if (!r.ok) {
    let j = null; try { j = await r.json(); } catch {}
    const e = j && (j.error_message || j.error_description || j.error);
    if ((j && j.error === 'incompatible_client') || /X-znca-Client-Version/i.test(String(e || ''))) { log(new Error('[amigos de Switch] nxapi-znca-api: ' + e)); throw new NsfError('el servicio que usa Playnido para hablar con Nintendo (nxapi) aún no tiene dado de alta este Playnido: se arregla en una actualización', 'client_version'); }
    throw new NsfError(r.status === 429 ? 'nxapi-znca-api: demasiadas peticiones, espera un rato' : 'nxapi-znca-api: ' + (e || 'respondió ' + r.status), j && j.error);
  }
  return r;
}
const decrypt = async bytes => (await nxCall('decrypt-response', { data: Buffer.from(bytes).toString('base64') }, 'text/plain')).text();

// ---------- Coral ----------
async function coralHeaders(extra) {
  const ver = await zncaVersion();
  return Object.assign({ 'X-Platform': 'Android', 'X-ProductVersion': ver, 'Content-Type': 'application/octet-stream', Accept: 'application/octet-stream,application/json',
    'Accept-Language': 'es-ES', 'User-Agent': `com.nintendo.znca/${ver}(Android/12)`, Pragma: 'no-cache', 'Cache-Control': 'no-cache' }, extra || {});
}
async function coralSend(pathName, encrypted, token) {
  const r = await fetch(ZNC + pathName, { method: 'POST', signal: T(30000), headers: await coralHeaders(token ? { Authorization: 'Bearer ' + token } : null), body: encrypted });
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (!r.ok) throw new NsfError(`Nintendo Switch Online respondió ${r.status}`, r.status);
  let j; try { j = JSON.parse(await decrypt(bytes)); } catch (e) { if (e instanceof NsfError) throw e; throw new NsfError('Nintendo Switch Online ha respondido algo que no se entiende'); }
  if (j.status === 9407) throw new NsfError('Tu cuenta Nintendo no está vinculada a ninguna consola Switch: vincúlala en la consola y vuelve a intentarlo', 9407);
  if (j.status !== 0) throw new NsfError('Nintendo Switch Online: ' + (j.errorMessage || 'error ' + j.status), j.status);
  return j.result;
}
async function coralLogin(a) {
  const t = await naToken(a.session);
  const parameter = { naIdToken: t.id_token, language: a.lang || 'es-ES', timestamp: 0, requestId: '', f: '' };
  const f = await (await nxCall('f', { hash_method: '1', token: t.id_token, na_id: a.naId, encrypt_token_request: { url: ZNC + '/v4/Account/Login', parameter } })).json();
  if (!f.encrypted_token_request) throw new NsfError('nxapi-znca-api no ha devuelto la petición cifrada');
  const res = await coralSend('/v4/Account/Login', Buffer.from(f.encrypted_token_request, 'base64'), null);
  const c = res.webApiServerCredential || {};
  if (!c.accessToken) throw new NsfError('Nintendo Switch Online no ha dado acceso');
  const cur = store.get(); if (!cur) throw new NsfError('Desconectado');
  cur.coral = { token: c.accessToken, exp: Date.now() + (c.expiresIn || 7200) * 1000, id: res.user && res.user.id };
  if (res.user && res.user.name) cur.user = cur.user || res.user.name;
  store.set(cur);
  return cur.coral;
}
async function coralCall(pathName, parameter) {
  let a = store.get(); if (!a) throw new NsfError('Amigos de Switch sin conectar');
  if (!a.coral || a.coral.exp < Date.now() + 60000) await coralLogin(a);
  const go = async () => {
    a = store.get();
    const enc = await (await nxCall('encrypt-request', { url: ZNC + pathName, token: a.coral.token, data: JSON.stringify({ parameter: parameter || {} }) })).json();
    return coralSend(pathName, Buffer.from(enc.data, 'base64url'), a.coral.token);
  };
  try { return await go(); }
  catch (e) {
    // (9404: el token de Coral ha caducado antes de tiempo: se entra otra vez, una sola, como hace su app)
    if (e.code !== 9404 && e.code !== 9403) throw e;
    await coralLogin(store.get()); return go();
  }
}

// ---------- la lista ----------
let cache = null, busy = null, version = 0;
const MIN_GAP = 60000;
function mapFriend(f) {
  const p = f.presence || {}, g = p.game || {}, st = String(p.state || '');
  const playing = st === 'PLAYING' || (st === 'ONLINE' && !!g.name);
  const platform = String(p.platform ?? '').trim().toUpperCase();
  const device = /^(2|SWITCH[ _-]?2)$/.test(platform) ? 'Switch 2' : /^(1|SWITCH)$/.test(platform) ? 'Switch' : 'Nintendo Switch / Switch 2';
  return { plat: 'switch', id: String(f.nsaId || f.id), name: f.name, avatar: f.imageUri || null,
    state: playing ? 'playing' : st === 'ONLINE' ? 'online' : 'offline', game: playing ? g.name || null : null, gameImg: playing ? g.imageUri || null : null,
    device, last: p.logoutAt || p.updatedAt || 0, fav: !!f.isFavoriteFriend };
}
// live: se está mirando (si no, lo último que se trajo)
async function list(live) {
  if (!store.get()) return [];
  if (!live || (cache && Date.now() - cache.at < MIN_GAP)) return cache ? cache.list : [];
  if (!busy) busy = (async () => {
    const current = version;
    try { const r = await coralCall('/v4/Friend/List', {}); if (version !== current || !store.get()) return []; cache = { at: Date.now(), list: (r.friends || []).map(mapFriend) }; return cache.list; }
    finally { busy = null; }
  })();
  return busy;
}
function disconnect() { version++; store.set(null); cache = null; nx = null; pending = null; }
const status = () => { const a = store.get(); return a ? { user: a.user || null, connected: a.connected || null, friends: cache ? cache.list.length : null, games: [] } : null; };

module.exports = { mapFriend, init, authUrl, connect, list, disconnect, status, CLIENT };
