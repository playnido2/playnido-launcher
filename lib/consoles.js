// Cuentas: PlayStation (psn-api, no oficial), Xbox (OpenXBL), Nintendo (Control Parental, no oficial)
// y tiendas de PC (Steam con clave web, Epic y GOG). Tokens cifrados con la protección de Windows (safeStorage).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { safeStorage } = require('electron');
// (12-12-2026) psn-api no siempre avisa de un fallo -con PlayStation pidiendo esperar (429) o caída, devuelve { error } como si fuera la
// respuesta- ni tiene tope de espera: los trofeos guardados se cambiaban por una lista vacía y «Actualizar» se quedaba minutos sin acabar
const PSN_MS = 25000;
const psn = new Proxy(require('psn-api'), { get: (o, k) => typeof o[k] !== 'function' ? o[k] : async (...a) => {
  let t; const tope = new Promise((_, no) => { t = setTimeout(() => no(new Error('PlayStation: timeout')), PSN_MS); });
  const r = await Promise.race([o[k](...a), tope]).finally(() => clearTimeout(t));
  if (r && r.error) throw new Error(r.error.message || String(r.error));
  return r;
} });
const disco = require('./disco');

let file = null, acc = {};

function init(userData) {
  file = path.join(userData, 'accounts.dat');
  const raw = disco.lee(file); acc = {};
  try {
    const o = raw && raw.length ? JSON.parse(safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : raw.toString('utf8')) : null;
    if (o && typeof o === 'object' && !Array.isArray(o)) acc = o;
    // (y lo de dentro, del tipo que toca: con «games» que no es una lista, la página no llegaba a arrancar)
    for (const [k, v] of Object.entries(acc)) { if (!v || typeof v !== 'object') delete acc[k]; else for (const l of ['games', 'trophies', 'owned', 'family', 'ach']) if (l in v) { if (Array.isArray(v[l])) v[l] = v[l].filter(Boolean); else delete v[l]; } }
  } catch (e) { disco.log('[cuentas] accounts.dat no se puede leer: ' + e.message); }
}
function save() {
  const s = JSON.stringify(acc);
  disco.pon(file, safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(s) : s);
}
const T = ms => AbortSignal.timeout(ms || 15000);
// Lo que se le dice a la persona si no se ha llegado al servicio (salía «fetch failed» o «net::ERR_INTERNET_DISCONNECTED» tal cual)
const dice = e => /fetch failed|net::ERR_|abort|timeout/i.test(e && e.message || '') ? 'Sin conexión' : e && e.message || String(e);
async function getJson(url, opts = {}) {
  const r = await fetch(url, { signal: T(opts.timeout), ...opts });
  if (!r.ok) { let b = ''; try { b = (await r.text()).slice(0, 300); } catch {} const e = new Error(`${new URL(url).host} respondió ${r.status}`); e.body = b; e.path = new URL(url).pathname; throw e; }
  return r.json();
}
// Ejecuta tareas de pocas en pocas para no saturar los servicios.
async function pool(items, n, fn) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; try { out[k] = await fn(items[k]); } catch { out[k] = null; } } }));
  return out;
}

// "PT12H3M20S" -> minutos
function isoMin(d) {
  const m = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?/.exec(d || '');
  if (!m) return 0;
  return (+m[1] || 0) * 1440 + (+m[2] || 0) * 60 + (+m[3] || 0) + Math.round((+m[4] || 0) / 60);
}

// ================= PlayStation =================
async function psnConnect(npsso) {
  const code = await psn.exchangeNpssoForAccessCode(npsso);
  const t = await psn.exchangeAccessCodeForAuthTokens(code);
  if (!t.accessToken) throw new Error('PlayStation no conectada');
  acc.psn = { refresh: t.refreshToken, access: t.accessToken, exp: Date.now() + t.expiresIn * 1000, connected: Date.now(), accountId: idFromToken(t.idToken) || undefined };
  try { acc.psn.user = (await psn.getProfileFromAccountId({ accessToken: t.accessToken }, 'me')).onlineId; } catch {}
  save();
  await psnSync();
  return status();
}
// El ID de cuenta de PlayStation que viene dentro del id_token (un JWT: su «sub»), si lo trae
function idFromToken(t) {
  try { const p = JSON.parse(Buffer.from(String(t || '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')); const s = String(p.sub || p.user_id || ''); return /^\d{5,20}$/.test(s) ? s : null; } catch { return null; }
}
// (renovar la sesión, una vez aunque la pidan a la vez la biblioteca y los amigos)
let psnRen = null;
function psnAuth() { return psnRen || (psnRen = psnAuth1().finally(() => { psnRen = null; })); }
async function psnAuth1() {
  const a = acc.psn;
  if (!a) throw new Error('PlayStation no conectada');
  if (a.access && a.exp > Date.now() + 60000) return { accessToken: a.access };
  const t = await psn.exchangeRefreshTokenForAuthTokens(a.refresh);
  if (!t.accessToken) throw new Error('PlayStation no conectada');   // (la sesión ha caducado, o su servidor falla)
  Object.assign(a, { refresh: t.refreshToken || a.refresh, access: t.accessToken, exp: Date.now() + t.expiresIn * 1000 });
  if (!a.accountId) { const id = idFromToken(t.idToken); if (id) a.accountId = id; }
  save();
  return { accessToken: t.accessToken };
}
async function psnSync() {
  const auth = await psnAuth(), a = acc.psn;   // (a: si se desconecta mientras, lo que llegue ya no va a ningún sitio)
  const titles = [];
  for (let offset = 0; offset < 2000;) {
    const r = await psn.getUserPlayedGames(auth, 'me', { limit: 200, offset });
    titles.push(...(r.titles || []));
    if (!r.nextOffset || r.nextOffset <= offset) break;
    offset = r.nextOffset;
  }
  a.games = titles.map(t => ({
    title: t.localizedName || t.name, platform: /ps5/i.test(t.category) ? 'ps5' : 'ps4',
    minutes: isoMin(t.playDuration), last: t.lastPlayedDateTime ? Math.floor(Date.parse(t.lastPlayedDateTime) / 1000) : 0,
    img: t.localizedImageUrl || t.imageUrl || null,
    app: /app/i.test(t.category || '') && !/game/i.test(t.category || ''), // Netflix, DAZN, YouTube…
  }));
  // Trofeos: resumen del perfil y progreso por juego
  try {
    const s = await psn.getUserTrophyProfileSummary(auth, 'me');
    a.trophySummary = { level: s.trophyLevel, progress: s.progress, earned: s.earnedTrophies };
  } catch {}
  try {
    const list = [];
    for (let offset = 0; offset < 2000;) {
      const r = await psn.getUserTitles(auth, 'me', { limit: 800, offset });
      list.push(...(r.trophyTitles || []));
      if (!r.nextOffset || r.nextOffset <= offset) break;
      offset = r.nextOffset;
    }
    a.trophies = list.map(t => ({
      id: t.npCommunicationId, service: t.npServiceName, title: t.trophyTitleName, img: t.trophyTitleIconUrl,
      platform: t.trophyTitlePlatform, progress: t.progress, earned: t.earnedTrophies, defined: t.definedTrophies,
      last: t.lastUpdatedDateTime ? Math.floor(Date.parse(t.lastUpdatedDateTime) / 1000) : 0,
    }));
  } catch {}
  a.synced = Date.now();
  save();
}
// (el usuario: "en inglés pone «y» en vez de «and» en Progreso") los nombres y descripciones de trofeos y logros se pedían siempre en
// español: ahora en el idioma de Playnido (main.js langApply → setLang)
let uiLang = 'es';
const HTTP_LANG = { es: 'es-ES', en: 'en-GB', fr: 'fr-FR', de: 'de-DE', it: 'it-IT', pt: 'pt-BR', zh: 'zh-CN', ja: 'ja-JP', ko: 'ko-KR', tr: 'tr-TR', ru: 'ru-RU' };
const httpLang = () => HTTP_LANG[uiLang] || 'es-ES';
function setLang(l) { uiLang = l || 'es'; try { steamweb.setLang(uiLang); } catch {} }
async function psnTrophyList(id, service) {
  const auth = await psnAuth();
  const opt = service ? { npServiceName: service } : undefined;
  // (nombres y descripciones en el idioma de Playnido cuando el juego los tiene)
  const [def, mine] = await Promise.all([psn.getTitleTrophies(auth, id, 'all', { ...(opt || {}), headerOverrides: { 'Accept-Language': httpLang() } }), psn.getUserTrophiesEarnedForTitle(auth, 'me', id, 'all', opt)]);
  const earned = new Map((mine.trophies || []).map(t => [t.trophyId, t]));
  return (def.trophies || []).map(t => {
    const e = earned.get(t.trophyId) || {};
    return { name: t.trophyName || 'Trofeo oculto', desc: t.trophyDetail || '', img: t.trophyIconUrl, type: t.trophyType, earned: !!e.earned, date: e.earnedDateTime || null, rate: e.trophyEarnedRate || null };
  });
}

// ================= Xbox (OpenXBL) =================
const XBL = 'https://xbl.io/api/v2/';
async function xbl(key, p) {
  const r = await fetch(XBL + p, { headers: { 'X-Authorization': key, Accept: 'application/json', 'Accept-Language': httpLang() }, signal: T() });
  if (r.status === 401 || r.status === 403) throw new Error('La clave de OpenXBL no es válida');
  if (!r.ok) throw new Error(`OpenXBL respondió ${r.status}`);
  return r.json();
}
// Agregar a alguien en Xbox (con la clave de OpenXBL del usuario; en Xbox agregar es seguir: si os seguís los dos, sois amigos)
async function xboxAdd(xuid) {
  if (!acc.xbox || !/^\d{10,20}$/.test(String(xuid))) throw new Error('No se puede agregar en Xbox');
  const r = await fetch(XBL + 'friends/' + xuid, { method: 'PUT', headers: { 'X-Authorization': acc.xbox.key, Accept: 'application/json' }, signal: T() });
  if (!r.ok) throw new Error(`OpenXBL respondió ${r.status}`);
  return true;
}
async function xboxConnect(key) {
  key = String(key || '').trim();
  if (key.length < 20) throw new Error('La clave es demasiado corta');
  const me = await xbl(key, 'account');
  const u = me && me.profileUsers && me.profileUsers[0];
  const tag = u && (u.settings || []).find(s => s.id === 'Gamertag');
  acc.xbox = { key, user: tag ? tag.value : null, xuid: u ? u.id : null, connected: Date.now() };
  save();
  await xboxSync();
  return status();
}
async function xboxSync() {
  const a = acc.xbox;
  const h = await xbl(a.key, 'player/titleHistory');
  const titles = (h.titles || []).filter(t => !t.type || /game/i.test(t.type)).slice(0, 60);
  const antes = new Map((a.games || []).map(g => [g.titleId, g.minutes]));   // (las horas que no se puedan mirar ahora -OpenXBL da pocas preguntas por hora-: las de antes)
  a.games = await pool(titles, 4, async t => {
    let minutes = antes.get(t.titleId) ?? null;
    try {
      const s = await xbl(a.key, `achievements/stats/${t.titleId}`);
      const found = JSON.stringify(s).match(/"name"\s*:\s*"MinutesPlayed"[^}]*?"value"\s*:\s*"?(\d+)/i);
      if (found) minutes = +found[1];
    } catch {}
    return {
      title: t.name, platform: (t.devices || []).some(d => /XboxSeries|XboxOne|Xbox360/i.test(d)) ? 'xbox' : 'xboxpc', minutes,
      last: t.titleHistory && t.titleHistory.lastTimePlayed ? Math.floor(Date.parse(t.titleHistory.lastTimePlayed) / 1000) : 0,
      img: t.displayImage || null, titleId: t.titleId,
      ach: t.achievement ? { cur: t.achievement.currentAchievements, total: t.achievement.totalAchievements, gs: t.achievement.currentGamerscore, gsTotal: t.achievement.totalGamerscore, pct: t.achievement.progressPercentage } : null,
    };
  });
  a.games = a.games.filter(Boolean);
  a.synced = Date.now();
  save();
}
async function xboxAchList(titleId) {
  const r = await xbl(acc.xbox.key, `achievements/title/${titleId}`);
  return (r.achievements || []).map(x => ({
    name: x.name, desc: x.progressState === 'Achieved' ? x.description : (x.lockedDescription || x.description),
    img: (x.mediaAssets || [])[0] ? x.mediaAssets[0].url : null, type: 'xbox', earned: x.progressState === 'Achieved',
    date: x.progression && x.progression.timeUnlocked && !/^0001/.test(x.progression.timeUnlocked) ? x.progression.timeUnlocked : null,
    score: ((x.rewards || []).find(w => w.type === 'Gamerscore') || {}).value || null,
  }));
}

// ================= Nintendo (Control Parental: horas de Switch / Switch 2) =================
const NA_CLIENT = '54789befb391a838';
const NA_REDIRECT = `npf${NA_CLIENT}://auth`;
const NA_SCOPES = ['openid', 'user', 'user.mii', 'moonUser:administration', 'moonDevice:create', 'moonOwnedDevice:administration', 'moonParentalControlSetting', 'moonParentalControlSetting:update', 'moonParentalControlSettingState', 'moonPairingState', 'moonSmartDevice:administration', 'moonDailySummary', 'moonMonthlySummary'];
const MOON = 'https://api-lp1.pctl.srv.nintendo.net/moon';
let ZNMA_VERSION = '2.7.0', ZNMA_BUILD = '750';
const b64u = b => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
let naPending = null;

// Historial de juego de la cuenta Nintendo (el de la app Nintendo Store): horas totales por juego
// en todas tus consolas desde que vinculaste la cuenta. Es la fuente principal; Control Parental queda de respaldo.
const NH_CLIENT = '5c38e31cd085304b';
const NH_UA = 'com.nintendo.znej/1.13.0 (Android/7.1.2)';
function nintendoAuthUrl() {
  const verifier = b64u(crypto.randomBytes(32));
  const state = b64u(crypto.randomBytes(36));
  naPending = { verifier, state };
  const q = new URLSearchParams({
    state, redirect_uri: `npf${NH_CLIENT}://auth`, client_id: NH_CLIENT, scope: 'openid user user.mii user.email user.links[].id', response_type: 'session_token_code',
    session_token_code_challenge: b64u(crypto.createHash('sha256').update(verifier).digest()), session_token_code_challenge_method: 'S256', theme: 'login_form',
  });
  return { url: 'https://accounts.nintendo.com/connect/1.0.0/authorize?' + q, prefix: `npf${NH_CLIENT}://`, scheme: `npf${NH_CLIENT}` };
}
async function naToken(sessionToken) {
  const t = await getJson('https://accounts.nintendo.com/connect/1.0.0/api/token', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': 'Dalvik/2.1.0 (Linux; U; Android 8.0.0)' },
    body: JSON.stringify({ client_id: NA_CLIENT, session_token: sessionToken, grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer-session-token' }),
  });
  return t.access_token;
}
async function nhToken(sessionToken) {
  const t = await getJson('https://accounts.nintendo.com/connect/1.0.0/api/token', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': NH_UA },
    body: JSON.stringify({ client_id: NH_CLIENT, session_token: sessionToken, grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer-session-token' }),
  });
  return t.access_token;
}
async function nintendoConnect(redirectUrl) {
  const p = new URLSearchParams(redirectUrl.split('#')[1] || '');
  const code = p.get('session_token_code');
  if (!code || !naPending) throw new Error('Nintendo no devolvió el código de sesión');
  if (redirectUrl.startsWith(`npf${NH_CLIENT}`)) {
    const st = await getJson('https://accounts.nintendo.com/connect/1.0.0/api/session_token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', 'User-Agent': NH_UA, 'X-Platform': 'Android', 'X-ProductVersion': '2.5.0' },
      body: new URLSearchParams({ client_id: NH_CLIENT, session_token_code: code, session_token_code_verifier: naPending.verifier }).toString(),
    });
    naPending = null;
    const access = await nhToken(st.session_token);
    let user = null;
    try { const me = await getJson('https://api.accounts.nintendo.com/2.0.0/users/me', { headers: { Authorization: `Bearer ${access}`, Accept: 'application/json', 'User-Agent': NH_UA } }); user = me.nickname || me.screenName || null; } catch {}
    acc.nintendo = Object.assign(acc.nintendo || {}, { hist: st.session_token, user: user || (acc.nintendo && acc.nintendo.user) || null, connected: Date.now() });
    save();
    await nintendoSync();
    return status();
  }
  const st = await getJson('https://accounts.nintendo.com/connect/1.0.0/api/session_token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', 'User-Agent': 'NASDKAPI; Android' },
    body: new URLSearchParams({ client_id: NA_CLIENT, session_token_code: code, session_token_code_verifier: naPending.verifier }).toString(),
  });
  naPending = null;
  const access = await naToken(st.session_token);
  const me = await getJson('https://api.accounts.nintendo.com/2.0.0/users/me', { headers: { Authorization: `Bearer ${access}`, Accept: 'application/json', 'Accept-Language': 'es-ES', 'User-Agent': 'NASDKAPI; Android' } });
  acc.nintendo = { session: st.session_token, naId: me.id, user: me.nickname || me.screenName || null, connected: Date.now() };
  save();
  await nintendoSync();
  return status();
}
async function moon(access, p) {
  // Si Nintendo exige una versión más nueva de su app, se sube el número interno y se reintenta.
  for (let i = 0; ; i++) {
    try { return await moon1(access, p); }
    catch (e) {
      if (i >= 30 || !/update_required/.test(e.body || '')) throw e;
      ZNMA_BUILD = String(+ZNMA_BUILD + 50);
      if (acc.nintendo) { acc.nintendo.build = ZNMA_BUILD; save(); }
    }
  }
}
async function moon1(access, p) {
  return getJson(MOON + p, { headers: {
    Authorization: `Bearer ${access}`, 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8',
    'X-Moon-App-Id': 'com.nintendo.znma', 'X-Moon-Os': 'ANDROID', 'X-Moon-Os-Version': '26', 'X-Moon-Model': '',
    'X-Moon-TimeZone': Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Madrid', 'X-Moon-Os-Language': 'es-ES', 'X-Moon-App-Language': 'es-ES',
    'X-Moon-App-Display-Version': ZNMA_VERSION, 'X-Moon-App-Internal-Version': ZNMA_BUILD,
    'User-Agent': `moon_ANDROID/${ZNMA_VERSION} (com.nintendo.znma; build:${ZNMA_BUILD}; ANDROID 26)`,
  } });
}
async function nintendoHistory(a) {
  const access = await nhToken(a.hist);
  const h = await getJson('https://app-api.znej.nintendo.com/api/v2.0/users/me/play_histories', { headers: { Authorization: `Bearer ${access}`, 'User-Agent': NH_UA, Accept: 'application/json', 'gentry-locale': 'es-ES' } });
  const byTitle = new Map();
  for (const x of h.playHistories || []) {
    // El mismo juego puede salir una vez por tipo de consola (Switch / Switch 2): se suman.
    const k = x.titleName;
    const e = byTitle.get(k) || { title: x.titleName, platform: 'switch', minutes: 0, last: 0, img: x.imageUrl || x.imageUri || null };
    e.minutes += x.totalPlayedMinutes || 0;
    e.last = Math.max(e.last, (Date.parse(x.lastPlayedAt) / 1000) || 0);
    byTitle.set(k, e);
  }
  return [...byTitle.values()];
}
async function nintendoSync() {
  const a = acc.nintendo;
  if (a.hist) {
    a.games = await nintendoHistory(a);
    a.source = 'historial';
    a.synced = Date.now();
    save();
    return;
  }
  if (a.build && +a.build > +ZNMA_BUILD) ZNMA_BUILD = a.build;
  const access = await naToken(a.session);
  const devices = await moon(access, `/v1/users/${a.naId}/devices`);
  const byApp = new Map(); let falta = false;   // (falta: algún mes no ha llegado)
  const addTime = (id, sec, info) => {
    if (!byApp.has(id)) byApp.set(id, { title: id, sec: 0, img: null, last: 0 });
    const e = byApp.get(id);
    e.sec += sec || 0;
    if (info) { e.title = info.title || e.title; e.img = (info.imageUri && (info.imageUri.large || info.imageUri.medium)) || e.img; }
  };
  for (const d of devices.items || []) {
    const id = d.deviceId;
    const list = await moon(access, `/v1/devices/${id}/monthly_summaries`).catch(() => { falta = true; return { items: [] }; });
    const months = (list.items || []).map(x => x.month);
    const done = new Set(months);
    for (const m of months) {
      const s = await moon(access, `/v1/devices/${id}/monthly_summaries/${m}`).catch(() => null);
      if (!s) { falta = true; continue; }
      const info = new Map((s.playedApps || []).map(x => [x.applicationId, x]));
      const monthEnd = (Date.parse(m + '-28') / 1000) || 0;
      // Formato actual: segundos por juego en insights.rankings.byTime (de toda la consola).
      const byTime = (s.insights && s.insights.rankings && s.insights.rankings.byTime) || null;
      if (byTime) for (const r of byTime) addTime(r.applicationId, r.units, info.get(r.applicationId));
      // Formato antiguo: tiempo por jugador dentro de playedApps.
      else for (const pl of [s.anonymousPlayer, ...(s.devicePlayers || [])].filter(Boolean))
        for (const x of pl.playedApps || []) addTime(x.applicationId, x.playingTime, info.get(x.applicationId));
      for (const x of s.playedApps || []) { addTime(x.applicationId, 0, x); const e = byApp.get(x.applicationId); e.last = Math.max(e.last, monthEnd); }
    }
    // Los días del mes en curso que aún no tienen resumen mensual
    const daily = await moon(access, `/v1/devices/${id}/daily_summaries`).catch(() => { falta = true; return { items: [] }; });
    for (const s of daily.items || []) {
      if (done.has(String(s.date).slice(0, 7))) continue;
      const info = new Map((s.playedApps || []).map(x => [x.applicationId, x]));
      for (const pl of [s.anonymousPlayer, ...(s.devicePlayers || [])].filter(Boolean))
        for (const x of pl.playedApps || []) addTime(x.applicationId, x.playingTime, info.get(x.applicationId));
      for (const x of s.playedApps || []) if (byApp.has(x.applicationId)) byApp.get(x.applicationId).last = Math.max(byApp.get(x.applicationId).last, Date.parse(s.date) / 1000 || 0);
    }
  }
  a.devices = (devices.items || []).length;
  const antes = a.games || [];
  a.games = [...byApp.values()].map(e => ({ title: e.title, platform: 'switch', minutes: Math.round(e.sec / 60), last: e.last, img: e.img }));
  // (con algún mes sin llegar, las horas salían de menos, o ningún juego: no bajan de las que ya había)
  if (falta) for (const g of antes) { const n = a.games.find(x => x.title === g.title); if (!n) a.games.push(g); else n.minutes = Math.max(n.minutes, g.minutes || 0); }
  a.synced = Date.now();
  save();
}

// ================= Tiendas de PC: juegos que tienes (instalados o no) =================
// Steam: con la sesión del navegador interno (sin clave de desarrollador). Ver steamweb.js.
const steamweb = require('./steamweb');
async function steamConnect() {
  acc.steam = Object.assign(acc.steam || {}, { connected: Date.now() });
  delete acc.steam.key;
  try { await steamSync(); } catch (err) { delete acc.steam; save(); throw err; }
  return status();
}
async function steamSync() {
  const a = acc.steam, r = await steamweb.sync();
  // (lo que Steam no haya contestado -el grupo familiar, los logros de algunos juegos- se queda como estaba, no se vacía)
  const vistos = new Set(r.ach.map(x => x.id));
  Object.assign(a, { id: r.steamid, user: r.user, owned: r.owned, family: r.famMal ? a.family || [] : r.family.map(({ type, ...g }) => g), ach: r.achMal ? [...r.ach, ...(a.ach || []).filter(x => !vistos.has(x.id))] : r.ach, synced: Date.now() });
  save();
}
const steamAchList = appid => steamweb.achList(appid);

// ---------- Epic: lo que el launcher de Epic ya guarda en este PC (sin iniciar sesión desde Playnido) ----------
// (el usuario: «hazlo lo más legal posible») Antes se iniciaba sesión en Epic con el identificador del launcher oficial: eso es de Epic,
// no de Playnido. Ahora se lee la caché del catálogo que el propio launcher de Epic guarda en el PC (los juegos de tu biblioteca,
// también los gratis reclamados). Las horas, las cuenta Playnido al jugar.
const EPIC_CACHE = [
  path.join(process.env.PROGRAMDATA || 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Catalog', 'catcache.bin'),
  path.join(process.env.LOCALAPPDATA || '', 'EpicGamesLauncher', 'Saved', 'Data', 'Catalog', 'catcache.bin'),
];
// (el usuario: «al conectar el launcher de Epic pone que hay 0 juegos, pero luego salen en Juegos») en otros PC el catálogo guardado
// puede no estar, estar en otro formato (lista dentro de un objeto) o traer los juegos sin «categories»: solo se contaban esos. Ahora
// se juntan con los juegos instalados (sus manifiestos, lo mismo que lee la biblioteca), así nunca dice 0 si los hay
function epicInstalled() {
  const dir = path.join(process.env.PROGRAMDATA || 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
  let files = []; try { files = fs.readdirSync(dir).filter(f => f.endsWith('.item')); } catch { return []; }
  const out = [];
  for (const f of files) {
    try {
      const m = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      if (m.bIsIncompleteInstall || (m.MainGameAppName && m.MainGameAppName !== m.AppName)) continue;
      if (Array.isArray(m.AppCategories) && m.AppCategories.length && !m.AppCategories.includes('games')) continue;
      if (m.AppName && m.DisplayName) out.push({ id: m.AppName, title: m.DisplayName, ns: m.CatalogNamespace, cat: m.CatalogItemId, tile: null, hero: null, minutes: 0 });
    } catch {}
  }
  return out;
}
function epicCatalog() {
  const f = EPIC_CACHE.find(p => { try { return fs.statSync(p).size > 0; } catch { return false; } });
  if (!f) return null;
  let list;
  try {
    const raw = fs.readFileSync(f, 'utf8').trim();
    try { list = JSON.parse(Buffer.from(raw, 'base64').toString('utf8')); } catch { list = JSON.parse(raw); }
  } catch { return null; }
  if (list && !Array.isArray(list)) list = list.elements || list.items || list.data || Object.values(list).find(Array.isArray) || [];
  const isGame = it => { const c = it.categories || []; return !c.length || c.some(x => x && (x.path === 'games' || x.path === 'applications')); };
  return (Array.isArray(list) ? list : []).filter(it => it && it.title && it.namespace !== 'ue' && !it.mainGameItem && isGame(it))
    .filter(it => !(it.categories || []).some(x => x && /^(addons|digitalextras|engines|plugins)/.test(x.path || '')))
    .map(it => {
      const img = k => ((it.keyImages || []).find(x => x.type === k) || {}).url || null;
      const app = ((it.releaseInfo || [])[0] || {}).appId || it.id;
      return { id: app, title: it.title, ns: it.namespace, cat: it.id, tile: img('DieselGameBoxTall') || img('Thumbnail'), hero: img('DieselGameBox') || img('DieselGameBoxTall'), minutes: 0 };
    });
}
function epicLocal() {
  const cat = epicCatalog() || [], inst = epicInstalled();
  if (!cat.length && !inst.length) throw new Error('No está el launcher de Epic en este PC (o aún no ha cargado tu biblioteca: ábrelo una vez con tu cuenta)');
  const seen = new Set(), out = [];
  for (const g of [...cat, ...inst]) if (g.title && g.id && !seen.has(g.id)) { seen.add(g.id); out.push(g); }
  return out;
}
async function epicConnect() {
  acc.epic = { user: 'Launcher de Epic de este PC', owned: epicLocal(), connected: Date.now(), synced: Date.now() };
  save();
  return status();
}
async function epicSync() {
  acc.epic.owned = epicLocal(); acc.epic.synced = Date.now(); save();
}

// GOG: con la sesión iniciada en el navegador interno (cookies), sin tokens.
// (solo: al actualizar, no al conectar. Si mientras se ha desconectado la cuenta, no se vuelve a poner)
async function gogSync(sessionFetch, solo) {
  const owned = [];
  for (let page = 1; page < 30; page++) {
    const r = await sessionFetch(`https://www.gog.com/account/getFilteredProducts?mediaType=1&page=${page}&sortBy=title`);
    if (!r.ok) throw new Error('No hay sesión de GOG');
    const j = await r.json();
    for (const p of j.products || []) {
      const im = p.image ? (p.image.startsWith('//') ? 'https:' + p.image : p.image) : null;
      owned.push({ id: String(p.id), title: p.title, tile: im ? im + '_392.jpg' : null, hero: im ? im + '_bg_crop_1366x655.jpg' : null, url: p.url ? 'https://www.gog.com' + p.url : null });
    }
    if (page >= (j.totalPages || 1)) break;
  }
  if (solo && !acc.gog) return;
  acc.gog = Object.assign(acc.gog || {}, { owned, synced: Date.now(), connected: (acc.gog && acc.gog.connected) || Date.now() });
  try { const u = await (await sessionFetch('https://menu.gog.com/v1/account/basic')).json(); if (u.username && acc.gog) acc.gog.user = u.username; } catch {}
  save();
}

// Riot: con la sesión iniciada en su web (cookies). Riot no da horas ni historial sin clave de desarrollador: se guarda tu Riot ID
// y sus juegos (todos gratis con la cuenta) salen en tu biblioteca para instalarlos con el Riot Client o abrirlos.
const RIOT_GAMES = [['league_of_legends', 'League of Legends'], ['valorant', 'VALORANT'], ['bacon', 'Legends of Runeterra'], ['lion', '2XKO']];
let riotArtFn = async () => null;   // (la pone main.js: library.riotArt con la carpeta de datos)
const riotName = u => u && (u.alias && u.alias.game_name ? u.alias.game_name + (u.alias.tag_line ? '#' + u.alias.tag_line : '') : u.username) || null;
async function riotSync(sessionFetch, user, art, solo) {
  if (!user) { try { const r = await sessionFetch('https://account.riotgames.com/api/account/v1/user'); if (r.ok) user = riotName(await r.json()); } catch {} }
  if (solo && !acc.riot) return;
  // (las carátulas: las de ahora si llegan; si no, las que ya tenía guardadas)
  const before = new Map(((acc.riot && acc.riot.owned) || []).map(o => [o.id, o]));
  const owned = RIOT_GAMES.map(([id, title]) => { const a = (art && art[id]) || before.get(id) || {}; return { id, title, tile: a.tile || null, hero: a.hero || null }; });
  acc.riot = Object.assign(acc.riot || {}, { owned, synced: Date.now(), connected: (acc.riot && acc.riot.connected) || Date.now() });
  if (user) acc.riot.user = user; else if (!acc.riot.user) acc.riot.user = 'Cuenta de Riot';
  save();
}

// ================= estado y sincronización =================
// Amigos de Switch (lib/nsfriends.js): su sesión, con las demás cuentas (cifrada)
const nsf = require('./nsfriends');
nsf.init({ store: { get: () => acc.nsf || null, set: v => { if (v) acc.nsf = v; else delete acc.nsf; save(); } }, version: (() => { try { return require('electron').app.getVersion(); } catch { return '1.0.0'; } })() });
function disconnect(which) { delete frAntes[which]; if (which === 'nsf') nsf.disconnect(); delete acc[which]; save(); return status(); }
function status() {
  const pick = (a, extra) => a && Object.assign({ user: a.user || null, synced: a.synced || null, games: a.games || [] }, extra);
  return {
    psn: pick(acc.psn, { trophies: (acc.psn && acc.psn.trophies) || [], trophySummary: acc.psn && acc.psn.trophySummary }),
    nsf: nsf.status(),
    xbox: pick(acc.xbox), nintendo: pick(acc.nintendo, { devices: acc.nintendo && acc.nintendo.devices, source: acc.nintendo && (acc.nintendo.hist ? 'historial' : 'control') }),
    steam: pick(acc.steam, { owned: (acc.steam && acc.steam.owned) || [], family: (acc.steam && acc.steam.family) || [], ach: (acc.steam && acc.steam.ach) || [] }),
    epic: pick(acc.epic, { owned: (acc.epic && acc.epic.owned) || [] }),
    gog: pick(acc.gog, { owned: (acc.gog && acc.gog.owned) || [] }),
    riot: pick(acc.riot, { owned: (acc.riot && acc.riot.owned) || [] }),
  };
}
async function syncAll(sessionFetch) {
  const errors = {};
  const run = (k, fn) => acc[k] ? fn().catch(e => { if (!acc[k]) return; errors[k] = dice(e); if (e.body) errors[k + '_detalle'] = (e.path || '') + ' ' + e.body; }) : null;
  await Promise.all([run('psn', psnSync), run('xbox', xboxSync), run('nintendo', nintendoSync), run('steam', steamSync), run('epic', epicSync), run('gog', () => gogSync(sessionFetch, true)), run('riot', async () => riotSync(sessionFetch, null, await riotArtFn().catch(() => null), true))]);
  return { ...status(), errors };
}
async function achList(kind, id, extra) {
  if (kind === 'psn') return psnTrophyList(id, extra);
  if (kind === 'xbox') return xboxAchList(id);
  if (kind === 'steam') return steamAchList(id);
  return [];
}

// Prueba de versiones (solo diagnóstico)
async function moonDump() {
  const a = acc.nintendo, access = await naToken(a.session), out = { months: [] };
  const dev = await moon(access, `/v1/users/${a.naId}/devices`);
  out.devices = (dev.items || []).map(d => ({ gen: d.device && d.device.platformGeneration, fw: d.device && d.device.firmwareVersion && d.device.firmwareVersion.displayedVersion, keys: Object.keys(d) }));
  for (const d of dev.items || []) {
    const r = await moon(access, `/v1/devices/${d.deviceId}/monthly_summaries`);
    for (const it of r.items || []) {
      const mm = await moon(access, `/v1/devices/${d.deviceId}/monthly_summaries/${it.month}`);
      const bt = ((mm.insights || {}).rankings || {}).byTime || [];
      out.months.push({ m: it.month, total: (mm.insights || {}).thisMonth && mm.insights.thisMonth.playingTime, days: Object.values(mm.dailySummaries || {}).reduce((s, x) => s + (x.playingTime || 0), 0), byTime: bt.map(x => x.units + ':' + (x.ratio)), apps: (mm.playedApps || []).length });
    }
    const dl = await moon(access, `/v1/devices/${d.deviceId}/daily_summaries`);
    out.daily = (dl.items || []).filter(x => x.playingTime).slice(0, 4).map(x => ({ date: x.date, t: x.playingTime, apps: (x.playedApps || []).length, players: (x.devicePlayers || []).map(p => (p.playedApps || []).map(q => q.playingTime)), anon: x.anonymousPlayer && (x.anonymousPlayer.playedApps || []).map(q => q.playingTime) }));
  }
  return out;
}
async function moonProbe(list) {
  const a = acc.nintendo, access = await naToken(a.session), out = [];
  for (const [v, b] of list) {
    ZNMA_VERSION = v; ZNMA_BUILD = b;
    try { await moon(access, `/v1/users/${a.naId}/devices`); out.push(v + '/' + b + ' OK'); break; }
    catch (e) { out.push(v + '/' + b + ' ' + ((e.body || '').match(/errorCode":"([^"]+)/) || [])[1]); }
  }
  return out;
}
// ================= Amigos: quién está conectado, a qué juega, y sus horas y trofeos =================
// (nombre y foto de cada amigo: cambian poco. El usuario: "me salen todo números en amigos": se pedían todos los perfiles en cada arranque
// y PlayStation acababa respondiendo «demasiadas peticiones» (429), y entonces salía el número de cuenta. Ahora se guardan en disco
// (psn-profiles.json) y solo se vuelven a pedir pasada una semana; si la petición falla, se queda el nombre de antes y se reintenta luego)
let psnProfiles = null;
const PROF_TTL = 7 * 864e5;
const profFile = () => path.join(path.dirname(file), 'psn-profiles.json');
function profLoad() {
  if (psnProfiles) return psnProfiles;
  psnProfiles = new Map();
  try { for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(profFile(), 'utf8')))) psnProfiles.set(k, v); } catch {}
  return psnProfiles;
}
let profSaveT = null;
const profSave = () => { clearTimeout(profSaveT); profSaveT = setTimeout(() => disco.pon(profFile(), JSON.stringify(Object.fromEntries(psnProfiles))), 1000); };
let profBlockedUntil = 0;   // (tras un 429, un rato sin pedir perfiles)
async function psnFriends() {
  const auth = await psnAuth();
  const ids = [];
  for (let offset = 0; offset < 3000;) {
    const r = await psn.getUserFriendsAccountIds(auth, 'me', { limit: 1000, offset });
    ids.push(...(r.friends || []));
    if (!r.nextOffset || r.nextOffset <= offset) break;
    offset = r.nextOffset;
  }
  const profs = profLoad();
  // (13-12-2026, el usuario: «tarda mucho en detectar a qué está jugando alguien») la presencia de todos de una vez -de 100 en 100, lo que pide
  // la app de PlayStation- en vez de una petición por amigo: así se puede mirar cada 30 s sin que PlayStation responda «demasiadas peticiones».
  // Si esa petición falla, como antes, uno a uno
  const bpAll = new Map();
  try {
    for (let i = 0; i < ids.length; i += 100) {
      const part = ids.slice(i, i + 100);
      const r = await fetch('https://m.np.playstation.com/api/userProfile/v1/internal/users/basicPresences?type=primary&accountIds=' + part.join(','), { headers: { Authorization: 'Bearer ' + auth.accessToken, 'Accept-Language': 'es-ES' }, signal: AbortSignal.timeout(15000) });
      if (!r.ok) break;
      const j = await r.json().catch(() => null);
      for (const b of (j && j.basicPresences) || []) if (b && b.accountId) bpAll.set(String(b.accountId), b);
    }
  } catch {}
  const out = await pool(ids, 3, async id => {
    let p = profs.get(id);
    if ((!p || !p.ok || Date.now() - (p.at || 0) > PROF_TTL) && Date.now() > profBlockedUntil) {
      let pr = null;
      try { pr = await psn.getProfileFromAccountId(auth, id); }
      catch (e) { if (/too many/i.test(e.message || '')) profBlockedUntil = Date.now() + 10 * 60e3; }
      if (pr && pr.onlineId) {
        const SZ = { xl: 4, l: 3, m: 2, s: 1 }, av = (pr.avatars || []).slice().sort((a, b) => (SZ[b.size] || 0) - (SZ[a.size] || 0))[0];
        p = { name: pr.onlineId, avatar: av ? av.url.replace(/^http:/, 'https:') : null, ok: true, at: Date.now() };
        profs.set(id, p); profSave();
      }
    }
    if (!p) p = { name: id, avatar: null };
    const bp = bpAll.get(String(id)) || ((await psn.getBasicPresence(auth, id).catch(() => null)) || {}).basicPresence || {};
    const pi = bp.primaryPlatformInfo || {}, g = (bp.gameTitleInfoList || [])[0];
    const online = (pi.onlineStatus || bp.onlineStatus) === 'online';
    return { plat: 'psn', id, name: p.name, avatar: p.avatar, state: online ? (g ? 'playing' : 'online') : 'offline',
      game: online && g ? g.titleName : null, gameImg: online && g ? (g.conceptIconUrl || g.npTitleIconUrl || null) : null,
      device: String(pi.platform || bp.platform || '').toUpperCase().replace('PS4', 'PS4') || null,
      last: Date.parse(pi.lastOnlineDate || bp.lastOnlineDate || bp.lastAvailableDate || '') / 1000 || 0 };
  });
  return out.filter(Boolean);
}
async function psnRawProbe() {
  const auth = await psnAuth(), out = {};
  const r = await psn.getUserFriendsAccountIds(auth, 'me', { limit: 1000 });
  out.total = (r.friends || []).length;
  const pres = [];
  for (const id of (r.friends || []).slice(0, 40)) { try { const b = await psn.getBasicPresence(auth, id); pres.push(JSON.stringify(b).slice(0, 300)); } catch (e) { pres.push('ERR ' + e.message); } }
  out.pres = pres;
  const id = r.friends[0];
  for (const [n, f] of [['played', () => psn.getUserPlayedGames(auth, id, { limit: 5 })], ['titles', () => psn.getUserTitles(auth, id, { limit: 5 })], ['sum', () => psn.getUserTrophyProfileSummary(auth, id)]]) { try { out[n] = JSON.stringify(await f()).slice(0, 400); } catch (e) { out[n] = 'ERR ' + e.message; } }
  return out;
}
async function psnFriendDetail(id) {
  const auth = await psnAuth(), out = { games: [], trophies: [], level: null, private: false };
  try {
    for (let offset = 0; offset < 1000;) {
      const r = await psn.getUserPlayedGames(auth, id, { limit: 200, offset });
      out.games.push(...(r.titles || []).map(t => ({ title: t.localizedName || t.name, platform: /ps5/i.test(t.category) ? 'ps5' : 'ps4', minutes: isoMin(t.playDuration), last: t.lastPlayedDateTime ? Math.floor(Date.parse(t.lastPlayedDateTime) / 1000) : 0, img: t.localizedImageUrl || t.imageUrl || null, app: /app/i.test(t.category || '') && !/game/i.test(t.category || '') })));
      if (!r.nextOffset || r.nextOffset <= offset) break;
      offset = r.nextOffset;
    }
  } catch { out.private = true; }
  try { const s = await psn.getUserTrophyProfileSummary(auth, id); if (!s.error) { out.level = s.trophyLevel; out.earned = s.earnedTrophies; } } catch {}
  try {
    const r = await psn.getUserTitles(auth, id, { limit: 800 });
    if (r.error) throw new Error('privado');
    out.trophies = (r.trophyTitles || []).map(t => ({ title: t.trophyTitleName, platform: t.trophyTitlePlatform, img: t.trophyTitleIconUrl, progress: t.progress, earned: t.earnedTrophies, defined: t.definedTrophies, last: t.lastUpdatedDateTime ? Math.floor(Date.parse(t.lastUpdatedDateTime) / 1000) : 0 }));
  } catch {}
  return out;
}
// Steam: la página de amigos de tu perfil (con la sesión del navegador interno)
const unhtml = t => String(t || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
async function steamFriends(sessionFetch) {
  const r = await sessionFetch('https://steamcommunity.com/my/friends/?l=spanish');
  const html = await r.text();
  if (!/friend_block_v2/.test(html)) { if (/login/i.test(r.url || '')) throw new Error('Inicia sesión en Steam'); return []; }
  const out = [];
  for (const blk of html.split(/(?=<div[^>]*class="selectable friend_block_v2)/).slice(1)) {
    const id = (blk.match(/data-steamid="(\d+)"/) || [])[1]; if (!id) continue;
    const cls = (blk.match(/class="selectable friend_block_v2 persona ([^"]*)"/) || [])[1] || '';
    const avatar = (blk.match(/<img src="([^"]+)"/) || [])[1] || null;
    const content = (blk.match(/<div class="friend_block_content">([\s\S]*?)<\/div>/) || [])[1] || '';
    const name = unhtml(content.split(/<br\s*\/?>/i)[0]).trim();
    const lastTxt = unhtml((blk.match(/<span class="friend_last_online_text">([\s\S]*?)<\/span>/) || [])[1] || '').trim();
    const playing = /in-game/.test(cls);
    // (el usuario: "no sale a qué juega la gente de Steam") el nombre del juego va dentro de friend_small_text, a veces en un <span> propio:
    // se toma todo el texto del bloque menos el nombre, el estado y la última conexión
    const STATUS = /^(in-game|en partida|jugando|en el juego|en juego|online|en l[ií]nea|conectad[oa]|offline|desconectad[oa]|ausente|away|snooze|busy|ocupad[oa])$/i;
    const lines = unhtml(content).split('\n').map(x => x.trim()).filter(Boolean).slice(1).filter(x => !STATUS.test(x) && x !== lastTxt && !/^(última conexión|last online)/i.test(x));
    const game = playing ? (lines.join(' ').replace(/^(jugando a|playing)\s+/i, '').trim() || null) : null;
    out.push({ plat: 'steam', id, name, avatar: avatar && avatar.replace('_medium.', '_full.'), state: playing ? 'playing' : /online/.test(cls) ? 'online' : 'offline', game, gameImg: null, device: 'PC', lastText: lastTxt || null });
  }
  // los que juegan sin nombre de juego en la lista: su mini perfil (el que sale al pasar el ratón en Steam) lo dice
  await pool(out.filter(f => f.state === 'playing' && !f.game).slice(0, 20), 4, async f => {
    try {
      const acct = (BigInt(f.id) - 76561197960265728n).toString();
      const h = await (await fetch(`https://steamcommunity.com/miniprofile/${acct}?l=spanish`, { signal: AbortSignal.timeout(8000) })).text();
      const m = h.match(/class="miniprofile_game_name"[^>]*>([^<]+)</) || h.match(/class="game_name"[^>]*>([^<]+)</);
      if (m) f.game = unhtml(m[1]).trim();
    } catch {}
  });
  return out;
}
// Xbox (OpenXBL): amigos con su estado (no probado con una cuenta real: depende de lo que devuelva OpenXBL)
async function xboxFriends() {
  const r = await xbl(acc.xbox.key, 'friends');
  return (r.people || []).map(p => {
    const on = /online/i.test(p.presenceState || '');
    const det = (p.presenceDetails || []).find(d => d.IsPrimary) || (p.presenceDetails || [])[0] || {};
    const txt = String(p.presenceText || det.PresenceText || '').trim();
    const idle = !txt || /^(online|en l[ií]nea|conectad[oa]|home|inicio|xbox app|aplicaci[oó]n xbox)$/i.test(txt);
    return { plat: 'xbox', id: String(p.xuid), name: p.gamertag || p.displayName || String(p.xuid), avatar: p.displayPicRaw || null,
      state: on ? (idle ? 'online' : 'playing') : 'offline', game: on && !idle ? txt.replace(/^(jugando a |playing )/i, '') : null, gameImg: null,
      device: det.Device ? String(det.Device).replace(/^Scarlett$/i, 'Xbox Series').replace(/^Durango$/i, 'Xbox One').replace(/^WindowsOneCore|Win32$/i, 'PC') : null, last: 0 };
  });
}
// live: alguien está mirando (la pestaña Amigos, el menú rápido): solo entonces se piden los de Switch (si no, los últimos)
// (12-12-2026: si un servicio falla un momento -sin red, «demasiadas peticiones»-, sus amigos de hace un rato siguen en la lista, no desaparecen)
const frAntes = {};
async function friends(sessionFetch, live) {
  const errors = {}, list = [];
  const run = async (k, fn) => {
    const de = acc[k]; if (!de) return;
    try { const l = await fn(); if (!acc[k]) return; frAntes[k] = { de, at: Date.now(), l }; list.push(...l); }
    catch (e) { errors[k] = dice(e); const a = frAntes[k]; if (a && a.de === de && Date.now() - a.at < 15 * 60e3) list.push(...a.l); }
  };
  await Promise.all([run('psn', psnFriends), run('steam', () => steamFriends(sessionFetch)), run('xbox', xboxFriends), run('nsf', () => nsf.list(!!live))]);
  return { list, errors };
}
async function friendDetail(plat, id) {
  if (plat === 'psn') return psnFriendDetail(id);
  if (plat === 'steam') { try { return { games: await steamweb.friendGames(id), trophies: [] }; } catch { return { games: [], trophies: [], private: true }; } }
  return { games: [], trophies: [] };
}
// Tu ID de cuenta de PSN (para emparejar el Remote Play de la PS5 sin tener que buscarlo): se busca tu propio nombre
// El ID de cuenta (para emparejar el Remote Play de la PS5). (el usuario, en otro PC: «no se ha podido saber tu ID de cuenta de
// PlayStation») antes solo se buscaba por el nombre en el buscador de PSN, que falla con nombres parecidos, si el perfil no se había
// podido leer o con PSN respondiendo 429. Ahora, por orden: el ya guardado, el del id_token al renovar la sesión, el de la lista de
// dispositivos de la cuenta (dms.api, lo devuelve directo) y, por último, el buscador
async function psnAccountId() {
  const a = acc.psn; if (!a) return null;
  if (a.accountId) return a.accountId;
  const keep = id => { id = id && String(id); if (!/^\d{5,20}$/.test(id || '')) return null; a.accountId = id; save(); return id; };
  let auth = null, err = null;
  try { a.exp = 0; auth = await psnAuth(); if (a.accountId) return a.accountId; } catch (e) { err = e; }   // (renovar trae el id_token)
  if (!auth) throw err || new Error('PlayStation no conectada');
  try { const r = await psn.getAccountDevices(auth); if (keep(r && r.accountId)) return a.accountId; } catch (e) { err = e; }
  try { const me = await psn.getProfileFromAccountId(auth, 'me'); if (me) { if (keep(me.accountId)) return a.accountId; if (me.onlineId) a.user = me.onlineId; } } catch (e) { err = e; }
  if (a.user) {
    try {
      const r = await psn.makeUniversalSearch(auth, a.user, 'SocialAllAccounts');
      const hit = ((((r || {}).domainResponses || [])[0] || {}).results || []).map(x => x.socialMetadata || {}).find(m => String(m.onlineId || '').toLowerCase() === a.user.toLowerCase());
      if (hit && keep(hit.accountId)) return a.accountId;
    } catch (e) { err = e; }
  }
  if (err) throw err;
  return null;
}
module.exports = {
  friends, friendDetail, psnRawProbe, psnAccountId, nsf,
  xboxAdd, steamId: () => (acc.steam && acc.steam.id) || null, xboxXuid: () => (acc.xbox && acc.xbox.xuid) || null,
  moonDump, moonProbe, _acc: () => acc, init, setLang, status, syncAll, disconnect, achList,
  psnConnect, xboxConnect, nintendoAuthUrl, nintendoConnect, dice,
  steamConnect, setSteamSession: steamweb.setSession, epicConnect, gogSync, riotSync, riotName, setRiotArt: fn => { riotArtFn = fn; }, has: k => !!acc[k],
};
