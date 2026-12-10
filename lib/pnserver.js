// Conexión con el servidor de Playnido (server/worker.js): Amigos de Playnido e «Ideas y problemas».
// Solo se usa si lo activas (amigos) o si envías un mensaje (ideas y problemas). La identidad de amigos (id + clave secreta) y los
// enlaces de tus mensajes se guardan en tu PC cifrados con la protección de Windows (safeStorage), como las cuentas.
const { app, safeStorage } = require('electron');
const fs = require('fs'), path = require('path');

const SERVER = process.env.PLAYNIDO_SERVER || 'https://playnido.playnido2.workers.dev';   // (la variable, solo para probar en local)
const WEB = process.env.PLAYNIDO_WEB || 'https://playnido2.github.io/playnido/';
const file = () => path.join(app.getPath('userData'), 'pnserver.bin');
let st = null;
function load() {
  if (st) return st;
  try {
    const raw = fs.readFileSync(file());
    st = JSON.parse(safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : raw.toString('utf8')) || {};
  } catch { st = {}; }
  st.threads = st.threads || [];
  return st;
}
function save() {
  const s = JSON.stringify(st);
  try { fs.writeFileSync(file(), safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(s) : s); } catch {}
}
const ready = () => !/PENDIENTE/.test(SERVER);

async function req(method, p, body, auth) {
  if (!ready()) throw new Error('offline');
  const h = { 'content-type': 'application/json', 'user-agent': 'Playnido/' + app.getVersion() };
  if (auth) { const s = load(); if (!s.me) throw new Error('auth'); h.authorization = `Bearer ${s.me.id}.${s.me.secret}`; }
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(SERVER + p, { method, headers: h, body: body ? JSON.stringify(body) : undefined, signal: ctl.signal });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error || 'http ' + r.status); e.code = j.error; e.status = r.status; if (j.email) e.email = String(j.email).slice(0, 120); if (typeof j.ticket === 'string' && /^[a-f0-9]{48}$/.test(j.ticket)) e.ticket = j.ticket; throw e; }
    return j;
  } catch (e) { if (!e.status && e.code !== 'auth') { const o = new Error('offline'); o.code = 'offline'; throw o; } throw e; }
  finally { clearTimeout(t); }
}

// ---------- amigos ----------
function state() { const s = load(); return { ready: ready(), on: !!s.me, code: s.me && s.me.code, name: s.me && s.me.name, avatar: (s.me && s.me.avatar) || '', login: (s.me && s.me.login) || '', google: !!(s.me && s.me.google), gmail: (s.me && s.me.google && s.me.gmail) || '', gon: typeof s.gon === 'boolean' ? s.gon : null,
  email: s.me && typeof s.me.email === 'string' ? s.me.email : null, eok: !!(s.me && s.me.eok), news: !!(s.me && s.me.news) }; }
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
async function setEmail(email, news) {
  const s = load(); if (!s.me) throw Object.assign(new Error('auth'), { code: 'auth' });
  const b = {};
  if (email != null) { b.email = cleanEmail(email); checkEmail(b.email); }
  if (typeof news === 'boolean') b.news = news;
  const r = await req('POST', '/v1/me/email', b, true);
  noteMail(s.me, r); save();
  return state();
}
// ---------- cuenta: usuario y contraseña ----------
// (el usuario: «que cada uno tenga que crear una cuenta con su contraseña y así, al crear el perfil, haya una vinculación de sus cuentas a su
// perfil y lo tenga bien protegido») la contraseña no sale del PC: se estira aquí (PBKDF2-SHA256, 210.000 vueltas, con el usuario de sal)
// y al servidor solo va esa clave, que él vuelve a cifrar con su propia sal. Con el usuario y la contraseña se entra en el mismo perfil
// desde otro PC.
const LOGIN_RX = /^[a-z0-9][a-z0-9._-]{2,19}$/;
const cleanLogin = l => String(l || '').trim().toLowerCase();
function pwKey(login, pw) {
  return new Promise((res, rej) => require('crypto').pbkdf2(String(pw), 'playnido|' + cleanLogin(login), 210000, 32, 'sha256', (e, k) => e ? rej(e) : res(k.toString('hex'))));
}
function check(login, pw) {
  if (!LOGIN_RX.test(cleanLogin(login))) { const e = new Error('login'); e.code = 'login'; throw e; }
  if (pw != null && String(pw).length < 8) { const e = new Error('short'); e.code = 'pwshort'; throw e; }
}
async function loginFree(login) { check(login); return (await req('POST', '/v1/account/free', { login: cleanLogin(login) })).free; }
async function accountCreate(login, pw, name, avatarUrl, email, news) {
  const s = load(); if (s.me) return state();
  check(login, pw); email = cleanEmail(email); checkEmail(email);
  const r = await req('POST', '/v1/account', { login: cleanLogin(login), key: await pwKey(login, pw), name, avatar: AVS.test(avatarUrl || '') ? avatarUrl : undefined, email, news: !!news });
  noteG(s, r); s.me = { id: r.id, secret: r.secret, code: r.code, name: r.name, login: r.login, avatar: r.avatar || '' }; noteMail(s.me, r); lastSync = ''; save();
  return state();
}
async function login(login, pw) {
  const s = load(); if (s.me) return state();
  check(login, pw);
  const r = await req('POST', '/v1/login', { login: cleanLogin(login), key: await pwKey(login, pw) });
  noteG(s, r); s.me = { id: r.id, secret: r.secret, code: r.code, name: r.name, login: r.login, avatar: r.avatar || '', google: !!r.google }; noteMail(s.me, r); lastSync = ''; save();
  return state();
}
// ---------- entrar con Google, con el móvil (server/worker.js: código QR de google.com/device y un código corto) ----------
// (el usuario: «al crear la cuenta pide que se vincule un correo electrónico y que haya que confirmar», gratis) Google ya ha confirmado el
// correo: se vincula tu cuenta de Google a la de Playnido para entrar sin contraseña o recuperarla (o se crea la cuenta con ella). Si la
// cuenta no tenía correo, el servidor guarda el de Google como confirmado; aquí se guarda (cifrado) para enseñarlo en este PC.
const googleStart = () => req('POST', '/v1/google/start', {});
// link: vincularla a tu cuenta (con sesión); si no, entrar con ella
async function googlePoll(device, link) {
  const s = load();
  if (link && !s.me) throw Object.assign(new Error('auth'), { code: 'auth' });
  if (!link && s.me) return { ...state(), done: true };
  const r = await req('POST', '/v1/google/poll', { device }, !!link);
  if (r.pending) return { pending: true, slow: !!r.slow };
  const gmail = String(r.gmail || '').slice(0, 120);
  s.gon = true;
  if (link) { if (!s.me) throw Object.assign(new Error('auth'), { code: 'auth' }); s.me.google = true; s.me.gmail = gmail; noteMail(s.me, r); save(); return { ...state(), done: true }; }
  if (load().me) return { ...state(), done: true };
  s.me = { id: r.id, secret: r.secret, code: r.code, name: r.name, login: r.login, avatar: r.avatar || '', google: true, gmail }; noteMail(s.me, r); lastSync = ''; save();
  return { ...state(), done: true };
}
// Crear la cuenta solo con Google: con el vale que dio el servidor al ver que esa cuenta de Google aún no tenía cuenta de Playnido
async function googleCreate(ticket, name, avatarUrl, news) {
  const s = load(); if (s.me) return state();
  if (!/^[a-f0-9]{48}$/.test(String(ticket || ''))) throw Object.assign(new Error('ticket'), { code: 'ticket' });
  const r = await req('POST', '/v1/google/create', { ticket, name: String(name || '').slice(0, 24), avatar: AVS.test(avatarUrl || '') ? avatarUrl : undefined, news: !!news });
  s.gon = true; s.me = { id: r.id, secret: r.secret, code: r.code, name: r.name, login: r.login || '', avatar: r.avatar || '', google: true, gmail: String(r.gmail || '').slice(0, 120) }; noteMail(s.me, r); lastSync = ''; save();
  return state();
}
async function googleOff() {
  const s = load(); if (!s.me) throw Object.assign(new Error('auth'), { code: 'auth' });
  await req('POST', '/v1/me/google/off', {}, true);
  s.me.google = false; delete s.me.gmail; save();
  return state();
}
// ¿Olvidaste la contraseña? Después de entrar con Google, una nueva sin la de antes (el servidor solo lo deja durante 15 minutos)
async function resetPassword(pw) {
  const s = load(); if (!s.me || !s.me.login) throw Object.assign(new Error('auth'), { code: 'auth' });
  check(s.me.login, pw);
  await req('POST', '/v1/me/account', { key: await pwKey(s.me.login, pw) }, true);
  return state();
}
// Un perfil de antes de las cuentas: se le pone usuario y contraseña
async function protect(login, pw) {
  const s = load(); if (!s.me) throw Object.assign(new Error('auth'), { code: 'auth' });
  check(login, pw);
  const r = await req('POST', '/v1/me/account', { login: cleanLogin(login), key: await pwKey(login, pw) }, true);
  s.me.login = r.login; save();
  return state();
}
async function changePassword(oldPw, pw) {
  const s = load(); if (!s.me || !s.me.login) throw Object.assign(new Error('auth'), { code: 'auth' });
  check(s.me.login, pw);
  await req('POST', '/v1/me/account', { old: await pwKey(s.me.login, oldPw), key: await pwKey(s.me.login, pw) }, true);
  return state();
}
// Salir en este PC: el perfil sigue en el servidor (se vuelve a entrar con usuario y contraseña, o con Google). Sin ninguno no se podría volver
async function logout() {
  const s = load(); if (!s.me) return state();
  if (!s.me.login && !s.me.google) throw Object.assign(new Error('nologin'), { code: 'nologin' });
  try { await req('POST', '/v1/logout', null, true); } catch (e) { if (e.code !== 'offline' && e.status !== 401) throw e; }
  delete s.me; lastSync = ''; save();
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
async function avatar(url) { const s = load(); url = AVS.test(url || '') ? url : ''; await req('PUT', '/v1/me', { avatar: url || null }, true); s.me.avatar = url; save(); return state(); }
async function rename(name) { const s = load(); await req('PUT', '/v1/me', { name }, true); s.me.name = String(name).slice(0, 24); save(); return state(); }
let lastSync = '';
async function sync(status) {
  const s = load(); if (!s.me) return;
  const j = JSON.stringify(status);
  if (j === lastSync) return;   // (solo si ha cambiado algo)
  await req('PUT', '/v1/me', { status }, true);
  lastSync = j;
}
async function list() {
  const s = load(); if (!s.me) return null;
  let r;
  try { r = await req('GET', '/v1/friends', null, true); }
  catch (e) { if (e.status === 401) { delete s.me; save(); } throw e; }   // (borrado en el servidor: se vuelve a empezar)
  // (vinculada o desvinculada desde otro PC: este se entera aquí; el correo solo lo sabe el PC en el que se vinculó)
  if (s.me && r && r.me && typeof r.me.google === 'boolean' && !!s.me.google !== r.me.google) { s.me.google = r.me.google; if (!r.me.google) delete s.me.gmail; save(); }
  if (s.me && r && r.me && noteMail(s.me, r.me)) save();
  if (noteG(s, r)) save();
  return r;
}
const add = code => req('POST', '/v1/friends/add', { code }, true);
const answer = (id, accept) => req('POST', '/v1/friends/answer', { id, accept: !!accept }, true);
const remove = id => req('POST', '/v1/friends/remove', { id }, true);
const ping = (id, plat) => req('POST', '/v1/friends/ping', { id, plat }, true);
const pingClear = (from, plat) => req('POST', '/v1/friends/ping/clear', { from, plat }, true);
async function disable() {
  const s = load(); if (!s.me) return state();
  try { await req('DELETE', '/v1/me', null, true); } catch (e) { if (e.status !== 401) throw e; }
  delete s.me; lastSync = ''; save();
  return state();
}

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

module.exports = { SERVER, WEB, claimStart, claimCheck, ready, state, enable, loginFree, accountCreate, login, googleStart, googlePoll, googleCreate, setEmail, googleOff, resetPassword, protect, changePassword, logout, rename, avatar, sync, list, add, answer, remove, ping, pingClear, disable, feedback, threads, threadSeen, reply };
