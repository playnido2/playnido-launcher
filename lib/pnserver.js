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
    if (!r.ok) { const e = new Error(j.error || 'http ' + r.status); e.code = j.error; e.status = r.status; throw e; }
    return j;
  } catch (e) { if (!e.status && e.code !== 'auth') { const o = new Error('offline'); o.code = 'offline'; throw o; } throw e; }
  finally { clearTimeout(t); }
}

// ---------- amigos ----------
function state() { const s = load(); return { ready: ready(), on: !!s.me, code: s.me && s.me.code, name: s.me && s.me.name, avatar: (s.me && s.me.avatar) || '', login: (s.me && s.me.login) || '' }; }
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
async function accountCreate(login, pw, name, avatarUrl) {
  const s = load(); if (s.me) return state();
  check(login, pw);
  const r = await req('POST', '/v1/account', { login: cleanLogin(login), key: await pwKey(login, pw), name, avatar: AVS.test(avatarUrl || '') ? avatarUrl : undefined });
  s.me = { id: r.id, secret: r.secret, code: r.code, name: r.name, login: r.login, avatar: r.avatar || '' }; lastSync = ''; save();
  return state();
}
async function login(login, pw) {
  const s = load(); if (s.me) return state();
  check(login, pw);
  const r = await req('POST', '/v1/login', { login: cleanLogin(login), key: await pwKey(login, pw) });
  s.me = { id: r.id, secret: r.secret, code: r.code, name: r.name, login: r.login, avatar: r.avatar || '' }; lastSync = ''; save();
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
// Salir en este PC: el perfil sigue en el servidor (se vuelve a entrar con usuario y contraseña). Solo con cuenta: sin ella no se podría volver
async function logout() {
  const s = load(); if (!s.me) return state();
  if (!s.me.login) throw Object.assign(new Error('nologin'), { code: 'nologin' });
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
  try { return await req('GET', '/v1/friends', null, true); }
  catch (e) { if (e.status === 401) { delete s.me; save(); } throw e; }   // (borrado en el servidor: se vuelve a empezar)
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

module.exports = { SERVER, WEB, claimStart, claimCheck, ready, state, enable, loginFree, accountCreate, login, protect, changePassword, logout, rename, avatar, sync, list, add, answer, remove, ping, pingClear, disable, feedback, threads, threadSeen, reply };
