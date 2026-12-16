// Conexión con el servidor de Playnido (server/worker.js): Amigos de Playnido e «Ideas y problemas».
// Solo se usa si lo activas (amigos) o si envías un mensaje (ideas y problemas). La identidad de amigos (id + clave secreta) y los
// enlaces de tus mensajes se guardan en tu PC cifrados con la protección de Windows (safeStorage), como las cuentas.
const { app, safeStorage } = require('electron');
const path = require('path');

const disco = require('./disco');
const srv = require('./srv'), SERVER = srv.SERVER;   // (la puerta al servidor: con un corte, no se queda esperando)
const WEB = process.env.PLAYNIDO_WEB || 'https://playnido2.github.io/playnido/';
const file = () => path.join(app.getPath('userData'), 'pnserver.bin');
let st = null;
function load() {
  if (st) return st;
  const raw = disco.lee(file());
  try { st = raw && raw.length ? JSON.parse(safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : raw.toString('utf8')) : null; }
  catch (e) { disco.log('[amigos] pnserver.bin no se puede leer: ' + e.message); }
  if (!st || typeof st !== 'object' || Array.isArray(st)) st = {};
  if (!Array.isArray(st.threads)) st.threads = [];
  if (st.me && (typeof st.me !== 'object' || !st.me.id || !st.me.secret)) delete st.me;   // (a medias: sin cuenta, y se puede volver a entrar)
  return st;
}
function save() {
  const s = JSON.stringify(st);
  try { disco.pon(file(), safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(s) : s); } catch {}
}
const ready = () => !/PENDIENTE/.test(SERVER);

async function req(method, p, body, auth) {
  if (!ready()) throw new Error('offline');
  const h = { 'content-type': 'application/json', 'user-agent': 'Playnido/' + app.getVersion() };
  if (auth) { const s = load(); if (!s.me) throw new Error('auth'); h.authorization = `Bearer ${s.me.id}.${s.me.secret}`; }
  try {
    const r = await srv.fetch(p, { method, headers: h, body: body ? JSON.stringify(body) : undefined }, 15000);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error || 'http ' + r.status); e.code = j.error; e.status = r.status; if (j.email) e.email = String(j.email).slice(0, 120); if (typeof j.ticket === 'string' && /^[a-f0-9]{48}$/.test(j.ticket)) e.ticket = j.ticket; if (j.error === 'platother' && typeof j.name === 'string') e.name2 = j.name.slice(0, 40); throw e; }
    return j;
  } catch (e) { if (!e.status && e.code !== 'auth') { const o = new Error('offline'); o.code = 'offline'; throw o; } throw e; }
}

// ---------- amigos ----------
function state() { const s = load(); return { ready: ready(), on: !!s.me, code: s.me && s.me.code, name: s.me && s.me.name, avatar: (s.me && s.me.avatar) || '', login: (s.me && s.me.login) || '', haspw: hasPw(s.me), google: !!(s.me && s.me.google), gmail: (s.me && s.me.google && s.me.gmail) || '', gon: typeof s.gon === 'boolean' ? s.gon : null,
  email: s.me && typeof s.me.email === 'string' ? s.me.email : null, eok: !!(s.me && s.me.eok), news: !!(s.me && s.me.news) }; }
// (¿tiene contraseña? Lo dice el servidor; las sesiones de antes de la 1.0.2 no lo sabían: entonces, la tenían las que tenían usuario)
const hasPw = me => !!(me && (typeof me.haspw === 'boolean' ? me.haspw : me.login));
// (tu usuario, si tiene contraseña y con qué está estirada, como lo dice el servidor)
const noteAcct = (me, r) => {
  if (!me || !r || typeof r.haspw !== 'boolean') return false;
  const n = { name: typeof r.name === 'string' && r.name ? r.name.slice(0, 24) : me.name, login: String(r.login || '').slice(0, 20), haspw: r.haspw, pwv: r.pwv ? 1 : 0 };
  if (me.name === n.name && me.login === n.login && me.haspw === n.haspw && me.pwv === n.pwv) return false;
  Object.assign(me, n); return true;
};
// (la sal de la contraseña: el correo; en las cuentas de antes, el usuario)
const saltOf = me => me.pwv ? me.email : me.login;
// (gon: si el servidor tiene «Entrar con Google»; se apunta con cada respuesta que lo diga)
const noteG = (s, r) => { if (r && typeof r.gon === 'boolean' && s.gon !== r.gon) { s.gon = r.gon; return true; } return false; };
// (el correo de la cuenta, como lo dice el servidor: cuál es, si está confirmado y si quiere novedades)
const noteMail = (me, r) => {
  if (!me || !r || typeof r.email !== 'string') return false;
  const e = r.email.slice(0, 120), ok = !!r.eok, n = !!r.news;
  if (me.email === e && !!me.eok === ok && !!me.news === n) return false;
  me.email = e; me.eok = ok; me.news = n; return true;
};
// ---------- correo ----------
// (el usuario: «no podría mandar correos a la gente si no ponen uno») obligatorio al crear la cuenta; las novedades, solo si se marca
const EMAIL_RX = /^[^\s@<>"'(),;:\\[\]]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,24}$/;
const cleanEmail = e => String(e || '').trim().toLowerCase();
function checkEmail(e) { if (e.length > 120 || !EMAIL_RX.test(e)) { const x = new Error('email'); x.code = 'email'; throw x; } }
// (cambiar un correo que ya había: con la contraseña actual o, en las cuentas de Google, con el vale de volver a entrar con Google)
async function setEmail(email, news, oldPw, ticket) {
  const s = load(); if (!s.me) throw Object.assign(new Error('auth'), { code: 'auth' });
  const b = {};
  if (email != null) { b.email = cleanEmail(email); checkEmail(b.email); }
  // (con contraseña, cambiar el correo es cambiar la sal: va la de ahora y la misma estirada con el correo nuevo)
  if (b.email && b.email !== (s.me.email || '') && hasPw(s.me)) {
    if (!oldPw) throw Object.assign(new Error('oldneeded'), { code: 'oldneeded' });
    b.old = await pwKey(saltOf(s.me), oldPw); b.key = await pwKey(b.email, oldPw);
  }
  if (ticket && /^[a-f0-9]{48}$/.test(ticket)) b.ticket = ticket;
  if (typeof news === 'boolean') b.news = news;
  const r = await req('POST', '/v1/me/email', b, true);
  noteMail(s.me, r); noteAcct(s.me, r); save();
  return state();
}
// ---------- cuenta: usuario, correo y contraseña ----------
// (el usuario: «que cada uno tenga que crear una cuenta con su contraseña y así, al crear el perfil, haya una vinculación de sus cuentas a su
// perfil y lo tenga bien protegido») la contraseña no sale del PC: se estira aquí (PBKDF2-SHA256, 210.000 vueltas, con el correo de sal)
// y al servidor solo va esa clave, que él vuelve a cifrar con su propia sal. Con el correo y la contraseña se entra en el mismo perfil
// desde otro PC. (el usuario: «en Play y así el usuario es lo que se ve y no se puede cambiar») el usuario es lo que ven tus amigos: único
// y fijo. Las cuentas de antes tienen la contraseña estirada con el usuario: entran con él, y al entrar se pasa sola al correo.
const LOGIN_RX = /^[a-z0-9][a-z0-9._-]{2,19}$/;
const USER_RX = /^[A-Za-z0-9][A-Za-z0-9._-]{2,15}$/;
function checkUser(u) { if (!USER_RX.test(String(u || '').trim())) { const e = new Error('login'); e.code = 'login'; throw e; } }
function checkPw(pw) { if (String(pw || '').length < 8) { const e = new Error('short'); e.code = 'pwshort'; throw e; } }
const meFrom = (r, extra) => { const me = { id: r.id, secret: r.secret, code: r.code, name: r.name, login: r.login || '', avatar: r.avatar || '', ...extra }; noteAcct(me, r); noteMail(me, r); return me; };
const cleanLogin = l => String(l || '').trim().toLowerCase();
function pwKey(login, pw) {
  return new Promise((res, rej) => require('crypto').pbkdf2(String(pw), 'playnido|' + cleanLogin(login), 210000, 32, 'sha256', (e, k) => e ? rej(e) : res(k.toString('hex'))));
}
function check(login, pw) {
  if (!LOGIN_RX.test(cleanLogin(login))) { const e = new Error('login'); e.code = 'login'; throw e; }
  if (pw != null && String(pw).length < 8) { const e = new Error('short'); e.code = 'pwshort'; throw e; }
}
async function loginFree(user) { checkUser(user); return (await req('POST', '/v1/account/free', { login: String(user).trim(), v: 1 })).free; }
async function accountCreate(user, pw, email, avatarUrl, news) {
  const s = load(); if (s.me) return state();
  user = String(user || '').trim(); checkUser(user); checkPw(pw); email = cleanEmail(email); checkEmail(email);
  const r = await req('POST', '/v1/account', { v: 1, user, key: await pwKey(email, pw), email, avatar: AVS.test(avatarUrl || '') ? avatarUrl : undefined, news: !!news });
  noteG(s, r); s.me = meFrom(r); lastSync = ''; lastLib = ''; libAt = 0; delete s.web; delete s.libUp; save();
  return state();
}
// Entrar con el correo y la contraseña. Las cuentas de antes: con su usuario (si escriben el correo, el servidor dice «legacy» y la app pide
// también el usuario). Al entrar así, la contraseña pasa a estar estirada con el correo, y la próxima vez ya se entra con él
async function login(id, pw, user) {
  const s = load(); if (s.me) return state();
  id = String(id || '').trim(); checkPw(pw);
  const mail = id.includes('@');
  if (mail) checkEmail(cleanEmail(id)); else if (!LOGIN_RX.test(cleanLogin(id))) throw Object.assign(new Error('wrong'), { code: 'wrong' });
  let r, keyL = '';
  try { r = mail ? await req('POST', '/v1/login', { email: cleanEmail(id), key: await pwKey(id, pw) }) : await req('POST', '/v1/login', { login: cleanLogin(id), key: keyL = await pwKey(id, pw) }); }
  catch (e) {
    if (!(mail && e.code === 'legacy' && user)) throw e;
    if (!LOGIN_RX.test(cleanLogin(user))) throw Object.assign(new Error('wrong'), { code: 'wrong' });
    r = await req('POST', '/v1/login', { login: cleanLogin(user), key: keyL = await pwKey(user, pw) });
  }
  noteG(s, r); s.me = meFrom(r, { google: !!r.google }); lastSync = ''; lastLib = ''; libAt = 0; delete s.web; delete s.libUp; save();
  if (s.me.haspw && !s.me.pwv && s.me.email && keyL) {
    try { const k = await req('POST', '/v1/me/account', { old: keyL, key: await pwKey(s.me.email, pw), v: 1, rekey: true }, true); noteAcct(s.me, k); save(); } catch {}
  }
  return state();
}
// Elegir tu usuario (una vez: las cuentas de Google de antes, que no tenían)
async function setUser(user) {
  const s = load(); if (!s.me) throw Object.assign(new Error('auth'), { code: 'auth' });
  user = String(user || '').trim(); checkUser(user);
  const r = await req('POST', '/v1/me/user', { user }, true);
  noteAcct(s.me, r); save();
  return state();
}
// ---------- entrar con Google, con el móvil (server/worker.js: código QR de google.com/device y un código corto) ----------
// (el usuario: «al crear la cuenta pide que se vincule un correo electrónico y que haya que confirmar», gratis) Google ya ha confirmado el
// correo: se vincula tu cuenta de Google a la de Playnido para entrar sin contraseña o recuperarla (o se crea la cuenta con ella). Si la
// cuenta no tenía correo, el servidor guarda el de Google como confirmado; aquí se guarda (cifrado) para enseñarlo en este PC.
const googleStart = () => req('POST', '/v1/google/start', {});
// link: vincularla a tu cuenta (con sesión); si no, entrar con ella. reauth: volver a entrar con la de tu perfil, para cambiar el correo
async function googlePoll(device, link, reauth) {
  const s = load();
  if (link && !s.me) throw Object.assign(new Error('auth'), { code: 'auth' });
  if (!link && s.me) return { ...state(), done: true };
  const r = await req('POST', '/v1/google/poll', reauth ? { device, reauth: true } : { device }, !!link);
  if (r.pending) return { pending: true, slow: !!r.slow };
  if (reauth) return { ...state(), done: true, reauth: /^[a-f0-9]{48}$/.test(r.reauth || '') ? r.reauth : '' };
  const gmail = String(r.gmail || '').slice(0, 120);
  s.gon = true;
  if (link) { if (!s.me) throw Object.assign(new Error('auth'), { code: 'auth' }); s.me.google = true; s.me.gmail = gmail; noteMail(s.me, r); save(); return { ...state(), done: true }; }
  if (load().me) return { ...state(), done: true };
  s.me = meFrom(r, { google: true, gmail }); lastSync = ''; lastLib = ''; libAt = 0; delete s.web; delete s.libUp; save();
  return { ...state(), done: true };
}
// Crear la cuenta solo con Google: con el vale que dio el servidor al ver que esa cuenta de Google aún no tenía cuenta de Playnido
async function googleCreate(ticket, user, avatarUrl, news) {
  const s = load(); if (s.me) return state();
  if (!/^[a-f0-9]{48}$/.test(String(ticket || ''))) throw Object.assign(new Error('ticket'), { code: 'ticket' });
  user = String(user || '').trim(); checkUser(user);
  const r = await req('POST', '/v1/google/create', { ticket, user, avatar: AVS.test(avatarUrl || '') ? avatarUrl : undefined, news: !!news });
  s.gon = true; s.me = meFrom(r, { google: true, gmail: String(r.gmail || '').slice(0, 120) }); lastSync = ''; lastLib = ''; libAt = 0; delete s.web; delete s.libUp; save();
  return state();
}
async function googleOff() {
  const s = load(); if (!s.me) throw Object.assign(new Error('auth'), { code: 'auth' });
  await req('POST', '/v1/me/google/off', {}, true);
  s.me.google = false; delete s.me.gmail; save();
  return state();
}
// ¿Olvidaste la contraseña? Después de entrar con Google, una nueva sin la de antes (el servidor solo lo deja durante 15 minutos)
// (la nueva, estirada con el correo; sin correo -cuentas de antes-, con el usuario)
const newKey = async (me, pw) => me.email ? { key: await pwKey(me.email, pw), v: 1 } : { key: await pwKey(me.login, pw) };
async function resetPassword(pw) {
  const s = load(); if (!s.me || !hasPw(s.me)) throw Object.assign(new Error('auth'), { code: 'auth' });
  checkPw(pw);
  const r = await req('POST', '/v1/me/account', await newKey(s.me, pw), true);
  noteAcct(s.me, r); save();
  return state();
}
// Un perfil de antes de las cuentas (sin Google): se le pone usuario, correo (si no tenía) y contraseña
async function protect(user, email, pw) {
  const s = load(); if (!s.me) throw Object.assign(new Error('auth'), { code: 'auth' });
  user = String(user || '').trim(); checkUser(user); checkPw(pw);
  email = s.me.email || cleanEmail(email); checkEmail(email);
  const r = await req('POST', '/v1/me/account', { user, email, key: await pwKey(email, pw) }, true);
  noteAcct(s.me, r); noteMail(s.me, r); save();
  return state();
}
async function changePassword(oldPw, pw) {
  const s = load(); if (!s.me || !hasPw(s.me)) throw Object.assign(new Error('auth'), { code: 'auth' });
  checkPw(pw);
  const r = await req('POST', '/v1/me/account', { old: await pwKey(saltOf(s.me), oldPw), ...(await newKey(s.me, pw)) }, true);
  noteAcct(s.me, r); save();
  return state();
}
// Salir en este PC: el perfil sigue en el servidor (se vuelve a entrar con usuario y contraseña, o con Google). Sin ninguno no se podría volver
async function logout() {
  const s = load(); if (!s.me) return state();
  if (!hasPw(s.me) && !s.me.google) throw Object.assign(new Error('nologin'), { code: 'nologin' });
  try { await req('POST', '/v1/logout', null, true); } catch (e) { if (e.code !== 'offline' && e.status !== 401) throw e; }
  delete s.me; lastSync = ''; lastLib = ''; libAt = 0; delete s.web; delete s.libUp; delete s.mk; save();
  return state();
}
// Registro en la web: un código de un solo uso para la web, y recoger el perfil cuando esté
let claimNow = '';
function claimStart() { claimNow = require('crypto').randomBytes(24).toString('hex'); return { claim: claimNow, url: WEB + 'register.html#c=' + claimNow }; }
async function claimCheck() {
  const s = load(); if (s.me) return state();
  if (!claimNow) return { waiting: false };
  try {
    const r = await req('POST', '/v1/claim', { claim: claimNow });
    s.me = { id: r.id, secret: r.secret, code: r.code, name: r.name, avatar: r.avatar || '' }; save(); claimNow = '';
    return state();
  } catch (e) { if (e.code === 'pending') return { waiting: true }; throw e; }
}
async function enable(name) {
  const s = load();
  if (s.me) return state();
  const r = await req('POST', '/v1/register', { name });
  s.me = { id: r.id, secret: r.secret, code: r.code, name: r.name }; save();
  return state();
}
const AVS = /^(pa1(\.[0-9a-f]{1,6}){20,40}|https:\/\/api\.dicebear\.com\/9\.x\/(lorelei|notionists)\/svg\?[\w=&,%.-]+)$/;
async function avatar(url) {
  const s = load(), owner = s.me;
  if (url && (typeof url !== 'string' || url.length >= 300 || !AVS.test(url))) throw new Error('avatar');
  await req('PUT', '/v1/me', {avatar:url || null}, true);
  if (owner && owner === s.me) { owner.avatar = url || ''; save(); }
  return state();
}
async function rename(name) { const s = load(); await req('PUT', '/v1/me', { name }, true); s.me.name = String(name).slice(0, 24); save(); return state(); }
let lastSync = '';
async function sync(status) {
  const s = load(); if (!s.me) return;
  const j = JSON.stringify(status);
  if (j === lastSync) return;   // (solo si ha cambiado algo)
  await req('PUT', '/v1/me', { status }, true);
  lastSync = j;
}
// (el usuario: «que en la web se pueda ver nuestro progreso, trofeos y todos los juegos que tenemos») tu biblioteca, resumida (nombre, portada,
// plataformas, horas, última vez, logros y trofeos de cada juego), para verla en la web. Solo si has entrado en la web hace menos de 180 días
// (el servidor lo dice: me.web) y no lo has quitado en tu perfil (off: se borra del servidor). Solo si ha cambiado, y como mucho cada 10 minutos
let lastLib = '', libAt = 0;
async function lib(data, off) {
  const s = load(); if (!s.me) return { ok: false };
  if (off) { if (s.webLib !== false || s.libUp) { await req('DELETE', '/v1/me/lib', null, true); s.libUp = false; s.webLib = false; lastLib = ''; save(); } return { ok: true, off: true }; }
  if (s.webLib === false) { s.webLib = true; save(); }
  if (!s.web || !data || !Array.isArray(data.games)) return { ok: false, web: !!s.web };
  const j = JSON.stringify(data);
  if (j === lastLib || Date.now() - libAt < 10 * 60e3) return { ok: true, same: j === lastLib };
  libAt = Date.now();
  await req('PUT', '/v1/me/lib', data, true);
  lastLib = j; if (!s.libUp) { s.libUp = true; save(); }
  return { ok: true, up: true };
}
async function list() {
  const s = load(); if (!s.me) return null;
  const owner = s.me, before = owner.avatar;
  let r;
  try { r = await req('GET', '/v1/friends', null, true); }
  catch (e) { if (s.me !== owner) return null; if (e.status === 401) { delete s.me; save(); } throw e; }   // (borrado en el servidor: se vuelve a empezar)
  // (vinculada o desvinculada desde otro PC: este se entera aquí; el correo solo lo sabe el PC en el que se vinculó)
  if (s.me !== owner) return null;
  // La consulta puede terminar después de guardar un cambio en el editor.
  // Se descarta el avatar antiguo de esa respuesta, también en la vista.
  if (r?.me && typeof r.me.avatar === 'string') {
    const remote = r.me.avatar;
    if (owner.avatar !== before || (remote && (remote.length >= 300 || !AVS.test(remote)))) r.me.avatar = owner.avatar || '';
    else if (remote !== (owner.avatar || '')) { owner.avatar = remote; save(); }
  }
  if (s.me && r && r.me && typeof r.me.google === 'boolean' && !!s.me.google !== r.me.google) { s.me.google = r.me.google; if (!r.me.google) delete s.me.gmail; save(); }
  if (s.me && r && r.me && noteMail(s.me, r.me)) save();
  if (s.me && r && r.me && noteAcct(s.me, r.me)) save();
  if (noteG(s, r)) save();
  if (r && r.me && typeof r.me.web === 'boolean' && !!s.web !== r.me.web) { s.web = r.me.web; save(); }
  return r;
}
const add = code => req('POST', '/v1/friends/add', { code }, true);
// Cuentas de PlayStation, Steam y Xbox vinculadas a tu cuenta (la huella del ID, tu nombre y, en Steam y Xbox, el ID; nunca la sesión)
const platLink = (plat, h, name, pid) => req('POST', '/v1/me/plats', { plat, h, name, pid }, true);
const platOff = plat => req('POST', '/v1/me/plats/off', { plat }, true);
// (revisión de seguridad, 10-12-2026: «Arreglar y subir») la de Steam se vincula demostrando que es tuya: inicias sesión en Steam en tu
// navegador y Steam se lo confirma al servidor (server/worker.js). De aquí solo sale un código de un solo uso y, de la de Steam de este PC,
// su huella y su nombre, para ponérselo si es la misma; su sesión no sale del PC. l: el idioma de la app (las páginas de Steam, en el mismo)
const steamStart = (id, name, l) => req('POST', '/v1/me/plats/steam', { h: /^\d{17}$/.test(String(id || '')) ? require('crypto').createHash('sha256').update('playnido-link:steam:' + id).digest('hex').slice(0, 32) : undefined, name: String(name || '').slice(0, 40) || undefined, l: /^[a-z]{2}$/.test(String(l || '')) ? String(l) : undefined }, true);
const steamPoll = n => req('POST', '/v1/me/plats/steam/poll', { n: /^[a-f0-9]{32}$/.test(String(n || '')) ? String(n) : '' }, true);
const answer = (id, accept) => req('POST', '/v1/friends/answer', { id, accept: !!accept }, true);
const remove = id => req('POST', '/v1/friends/remove', { id }, true);
const ping = (id, plat) => req('POST', '/v1/friends/ping', { id, plat }, true);
const pingClear = (from, plat) => req('POST', '/v1/friends/ping/clear', { from, plat }, true);
async function disable() {
  const s = load(); if (!s.me) return state();
  try { await req('DELETE', '/v1/me', null, true); } catch (e) { if (e.status !== 401) throw e; }
  delete s.me; lastSync = ''; lastLib = ''; libAt = 0; delete s.web; delete s.libUp; delete s.mk; save();
  return state();
}

// ---------- tus listas de juegos en la cuenta (server/worker.js: «tus listas de juegos») ----------
// (11-12-2026, el usuario: «La cuenta que guarde también qué juegos tenemos puestos en pasados y todo eso y juegos que no tengo») las
// marcas Jugando, Pasados y No lo tengo de cada juego van a tu cuenta y vuelven en tus otros PC. s.mk = { id: la cuenta, m: { <juego>:
// { s, t, i, u, up } }, at: lo último visto del servidor (w), off: las has quitado de tu cuenta }. <juego>: tienda:id (steam:620…) o
// cg:u:<nombre>; s: playing | done | hidden | '' (quitada); u: cuándo se cambió (ms; por juego gana la más reciente); up: 0 = falta
// subirla (sin conexión se queda aquí y se sube al volver), 1 = ya está en el servidor, -1 = el servidor no la quiere (no se reintenta).
// Al entrar en la cuenta, las de este PC que la cuenta no tiene se suben con u = 1 (pierden ante cualquiera que ya tuviera la cuenta)
const MK_RX = /^[a-z][a-z0-9]{1,11}:[^\u0000-\u001f\u007f<>"'\\]{1,150}$/, MK_S = new Set(['playing', 'done', 'hidden', 'watch', '']);   // (watch: Tienda › Seguimiento, 13-12-2026; un servidor de antes la rechaza -rej- y se queda en este PC)
const MK_DAY = 864e5;
let mkFull = '', mkPullAt = 0, mkWait = 0, mkBusy = null, mkTimer = null;
function mkState(s) {
  if (!s.mk || typeof s.mk !== 'object' || !s.mk.m || s.mk.id !== s.me.id) { s.mk = { id: s.me.id, m: {}, at: 0 }; mkFull = ''; }
  return s.mk;
}
// (solo portadas de internet: nunca una ruta de este PC)
const mkHttps = u => typeof u === 'string' && u.length < 400 && /^https:\/\/[\w.-]+\/[^\s"'<>\\]*$/.test(u) ? u : undefined;
const mkClean = x => x && typeof x.k === 'string' && MK_RX.test(x.k) && MK_S.has(x.s) ? { k: x.k, s: x.s, t: x.s ? String(x.t || '').slice(0, 120) : undefined, i: x.s ? mkHttps(x.i) : undefined } : null;
const mkOut = st => { const o = {}; for (const [k, v] of Object.entries(st.m)) o[k] = v.s ? { s: v.s, t: v.t, i: v.i, u: v.u } : { s: '', u: v.u }; return o; };
const mkOff = s => { s.mk = { id: s.me.id, m: {}, at: 0, off: true }; mkFull = ''; save(); return { on: true, off: true, marks: null }; };
// Lo que cambias aquí (al poner o quitar una marca): se apunta ya y se sube enseguida; sin conexión, en cuanto vuelva
function marksSet(list) {
  const s = load(); if (!s.me || !Array.isArray(list)) return { on: false };
  const st = mkState(s); if (st.off) return { on: true, off: true, marks: null };
  for (const x of list.slice(0, 50)) {
    const c = mkClean(x); if (!c) continue;
    const cur = st.m[c.k], u = Math.max(Date.now(), cur ? cur.u + 1 : 0);
    st.m[c.k] = { s: c.s, t: c.t, i: c.i, u, up: 0 };
  }
  save(); clearTimeout(mkTimer); mkTimer = setTimeout(() => marksSync({}).catch(() => {}), 1500);
  return { on: true, marks: mkOut(st) };
}
// Subir lo pendiente y traer lo nuevo. o: { mk, mko } (lo que dice /v1/friends: cuándo cambió la última y si las has quitado de tu cuenta),
// local: las marcas de este PC (se suben las que la cuenta no tiene), force: traerlas todas
function marksSync(o) {
  const run = () => mkSyncNow(o || {}).finally(() => { mkBusy = null; });
  mkBusy = mkBusy ? mkBusy.then(run, run) : run();
  return mkBusy;
}
async function mkSyncNow(o) {
  const s = load(); if (!s.me || !ready()) return { on: false };
  let st = mkState(s);
  // (las has quitado o vuelto a poner en otro PC: lo dice /v1/friends)
  if (typeof o.mk === 'number') { if (o.mko === true && !st.off) return mkOff(s); if (o.mko !== true && st.off) { delete st.off; mkFull = ''; save(); } }
  if (st.off) return { on: true, off: true, marks: null };
  if (Date.now() < mkWait) return { on: true, marks: mkOut(st), wait: true };   // (el servidor aún no las tiene o pidió esperar)
  // (404: un servidor de antes de las listas, aún sin subir: igual que 503, se vuelve a probar a la media hora)
  const fail = e => { if (e.status === 503 || e.status === 429 || e.status === 404) mkWait = Date.now() + 30 * 60e3; return { on: true, marks: mkOut(st), error: e.code || 'error' }; };
  const full = mkFull !== s.me.id || o.force;
  if (full || (typeof o.mk === 'number' ? o.mk > st.at : Date.now() - mkPullAt > 15 * 60e3)) {
    // (se vuelve a pedir un poco de antes: dos peticiones casi a la vez pueden llegar al servidor en otro orden)
    let r; try { r = await req('GET', '/v1/me/marks?since=' + (full ? 0 : Math.max(0, st.at - 600e3)), null, true); } catch (e) { return fail(e); }
    if (r.off) return mkOff(s);
    if (!load().me || s.mk !== st) return { on: false };   // (has salido de la cuenta mientras tanto)
    const seen = new Set();
    for (const x of Array.isArray(r.marks) ? r.marks : []) {
      if (!x || typeof x.k !== 'string' || !MK_RX.test(x.k) || !MK_S.has(x.s)) continue;
      seen.add(x.k);
      const cur = st.m[x.k], u = Math.max(0, +x.u || 0);
      if (cur && cur.u > u) continue;   // (la de aquí es más reciente: si falta subirla, se sube; si no, ya llegará)
      if (cur && cur.up === 0 && cur.u === u) continue;
      st.m[x.k] = { s: x.s, t: x.s ? String(x.t || '').slice(0, 120) : undefined, i: x.s ? mkHttps(x.i) : undefined, u, up: 1 };
    }
    if (full) {
      // (las que estaban en el servidor y ya no están -quitadas hace más de 90 días en otro PC-: aquí también fuera)
      for (const [k, v] of Object.entries(st.m)) if (v.up === 1 && v.s && !seen.has(k)) st.m[k] = { s: '', u: v.u, up: 1 };
      mkFull = s.me.id;
    }
    st.at = Math.max(st.at, +r.w || 0); mkPullAt = Date.now();
  }
  if (mkFull === s.me.id && Array.isArray(o.local)) for (const x of o.local.slice(0, 5000)) {
    const c = mkClean(x); if (c && c.s && !st.m[c.k]) st.m[c.k] = { s: c.s, t: c.t, i: c.i, u: 1, up: 0 };
  }
  for (const [k, v] of Object.entries(st.m)) if (!v.s && v.up !== 0 && Date.now() - v.u > 400 * MK_DAY) delete st.m[k];
  save();
  const pend = Object.entries(st.m).filter(([, v]) => v.up === 0), parts = [];
  // (de 200 en 200 y sin pasar de 64 KB por petición -el servidor no acepta más de 96 KB-: títulos y portadas largos no la dejan atascada)
  for (const e of pend) {
    const b = Buffer.byteLength(JSON.stringify({ k: e[0], s: e[1].s, t: e[1].t, i: e[1].i, u: e[1].u })) + 1, l = parts[parts.length - 1];
    if (l && l.list.length < 200 && l.b + b < 64e3) { l.list.push(e); l.b += b; } else parts.push({ list: [e], b });
  }
  for (const { list: part } of parts) {
    let r; try { r = await req('POST', '/v1/me/marks', { marks: part.map(([k, v]) => ({ k, s: v.s, t: v.t, i: v.i, u: v.u })) }, true); }
    catch (e) { if (e.status === 400) { for (const [k, v] of part) if (st.m[k] === v) v.up = -1; save(); } return fail(e); }
    if (r.off) return mkOff(s);
    const rej = new Set(Array.isArray(r.rej) ? r.rej : []);
    for (const [k, v] of part) if (st.m[k] === v) v.up = rej.has(k) ? -1 : 1;   // (si ha cambiado mientras se subía, sigue pendiente)
    save();
  }
  return { on: true, marks: mkOut(st), pending: Object.values(st.m).filter(v => v.up === 0).length };
}
// «Tus listas en tu cuenta» en tu perfil: off = true las borra del servidor (en todos tus PC dejan de guardarse); false, vuelven
async function marksOff(off) {
  const s = load(); if (!s.me) throw Object.assign(new Error('auth'), { code: 'auth' });
  const r = await req('POST', '/v1/me/marks/off', { off: !!off }, true);
  if (r.off) return mkOff(s);
  const st = mkState(s); delete st.off; mkFull = ''; save();
  return { on: true, off: false, marks: mkOut(st) };
}
const marksState = () => { const s = load(); return s.me ? { on: true, off: !!(s.mk && s.mk.id === s.me.id && s.mk.off) } : { on: false }; };

// ---------- ideas y problemas ----------
async function feedback(kind, body, contact) {
  try { return await feedbackNow(kind, body, contact); }
  catch (e) { if (e.code !== 'offline') throw e; const s = load(); (s.outbox = s.outbox || []).push({ kind, body, contact, t: Date.now() }); s.outbox = s.outbox.slice(-20); save(); return { queued: true }; }
}
// Lo que se escribió sin conexión: se envía en cuanto se puede (lo llama la comprobación de respuestas)
async function flushOutbox() {
  const s = load(); if (!s.outbox || !s.outbox.length) return 0; let n = 0;
  while (s.outbox.length) { const m = s.outbox[0]; try { await feedbackNow(m.kind, m.body, m.contact); } catch (e) { if (e.code === 'offline') break; } s.outbox.shift(); save(); n++; }
  return n;
}
async function feedbackNow(kind, body, contact) {
  const r = await req('POST', '/v1/feedback', { kind, body, contact, source: 'app', ver: app.getVersion() });
  const s = load();
  s.threads.unshift({ token: r.token, kind, title: String(body).split('\n')[0].slice(0, 120), t: Date.now(), seen: 1 });
  s.threads = s.threads.slice(0, 50); save();
  return { ok: true, url: r.url };
}
// Tus conversaciones, con cuántas respuestas nuevas hay del desarrollador
async function threads() {
  try { await flushOutbox(); } catch {}
  const s = load(), out = [];
  for (const th of s.threads.slice(0, 20)) {
    try {
      const d = await req('GET', '/v1/thread/' + th.token);
      const dev = d.messages.filter(m => m.dev).length;
      out.push({ token: th.token, kind: d.kind, title: d.title, state: d.state, updated: d.updated, messages: d.messages, fresh: Math.max(0, dev - (th.seenDev || 0)), url: SERVER + '/t/' + th.token });
    } catch (e) { if (e.status === 404) th.gone = 1; }
  }
  if (s.threads.some(t => t.gone)) { s.threads = s.threads.filter(t => !t.gone); save(); }
  return out;
}
function threadSeen(token, devCount) { const s = load(), th = s.threads.find(t => t.token === token); if (th) { th.seenDev = devCount; save(); } }
const reply = (token, body) => req('POST', '/v1/thread/' + token, { body });

module.exports = { SERVER, WEB, claimStart, claimCheck, ready, state, enable, loginFree, accountCreate, login, googleStart, googlePoll, googleCreate, setEmail, setUser, platLink, platOff, googleOff, resetPassword, protect, changePassword, logout, rename, avatar, sync, lib, list, add, answer, remove, ping, pingClear, disable, feedback, threads, threadSeen, reply, steamStart, steamPoll, marksSet, marksSync, marksOff, marksState };
