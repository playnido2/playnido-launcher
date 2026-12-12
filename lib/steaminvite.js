// Invitaciones y partidas de los amigos de Steam, desde Playnido. (12-12-2026, el usuario: «Si alguien me invita a jugar algo en Steam o
// así, haz que se pueda aceptar desde el launcher»)
// Lo que da Steam sin clave de desarrollador ni la contraseña del usuario (Playnido nunca la ve ni la usa):
//  - Unirse a la partida de un amigo: su perfil de la comunidad (con la sesión del navegador interno, la misma de la lista de amigos:
//    lib/consoles.js, steamFriends) lleva el botón «Unirse a la partida» cuando está en una partida a la que se puede entrar, con su
//    dirección steam://joinlobby/<juego>/<sala>/<su id> o steam://connect/<servidor>. Esa dirección, pasada a Steam, es lo mismo que
//    aceptar su invitación a esa sala (si la sala es solo por invitación, Steam no la enseña: entonces, el chat).
//  - El chat de Steam con ese amigo (steam://friends/message/<id>), donde está su invitación con el botón de Steam para aceptarla. En modo
//    consola su ventana se pone delante y el mando la maneja como las apps (pad.exe, «apphwnd»: el recuadro por sus botones, o de ratón).
//  - Saber que ha llegado una: Steam apunta en logs\webhelper.txt cada aviso que enseña en el escritorio («notificationtoasts_N_desktop …
//    WasHidden 0»). En modo consola, con Playnido delante y sin juego abierto (en el juego, el aviso sale en el overlay de Steam y se
//    acepta allí), se lee el texto del aviso con la accesibilidad de Windows (UI Automation, lo mismo que los lectores de pantalla; no se
//    toca nada de Steam) y, si es una invitación a jugar, Playnido la enseña con «Unirse» / «Aceptar en Steam» para el mando. Si el texto
//    no se puede leer, solo se avisa cuando un amigo de Steam acaba de entrar en una partida a la que te puedes unir.
// No se envía nada en nombre del usuario ni se pulsa nada en Steam por él: aceptar es siempre cosa suya (A en Playnido o en Steam).
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { execFile } = require('child_process');

let deps = null;
// deps: { fetchText(url) → { status, url, text } (con la sesión del navegador interno), steamUri(uri), steamDir() → la carpeta de Steam o
//         null, ww { list, listx, front }, padSend(l), send(ch, d), log(m), consoleMode(), gameBusy() (un juego abierto o abriéndose),
//         focused() (Playnido delante), friends() → amigos (los de Steam: plat 'steam'), notify({ name, game, kind }), extAllow(ms),
//         uiaText(hwnd) (pruebas) }
const T = { poll: 1500, cache: 30000, chatFind: 15000, chatMax: 10 * 60e3, chatTick: 1000, uia: 6000, again: 2 * 60e3, settle: 350 };
function init(d, t) { deps = d; if (t) Object.assign(T, t); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = m => { try { deps.log('[steam] ' + m); } catch {} };
const STEAM_RX = /\\steam(webhelper)?\.exe$/i;
const isMain = w => /^steam$/i.test(String(w.title || '').trim());
const okId = id => /^\d{17}$/.test(String(id || ''));
const unhtml = t => String(t || '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

// ---------- la partida de un amigo: ¿se puede entrar? (su perfil) ----------
// (solo direcciones de Steam con esta forma exacta: nada que pueda llevar órdenes al juego; la de una sala, con el id de ese amigo)
function joinUrl(u, id) {
  let m = String(u || '').match(/^steam:\/\/joinlobby\/(\d{1,10})\/(\d{15,20})\/(\d{17})\/?$/);
  if (m) return m[3] === String(id) ? { kind: 'lobby', appid: m[1], url: `steam://joinlobby/${m[1]}/${m[2]}/${m[3]}` } : null;
  m = String(u || '').match(/^steam:\/\/connect\/([A-Za-z0-9.-]{1,253}(?::\d{1,5})?)\/?$/);
  if (m) return { kind: 'server', appid: null, url: 'steam://connect/' + m[1] };
  return null;
}
// El bloque «En partida» de su perfil (profile_in_game): a qué juega y, si se puede entrar, su botón «Unirse a la partida». Se mira solo en
// ese bloque (en los comentarios del perfil podría haber cualquier enlace)
function parseProfile(html, id) {
  const h = String(html || '');
  if (!h) return null;
  const sid = (h.match(/"steamid":"(\d{17})"/) || [])[1];
  if (sid && sid !== String(id)) return null;   // (otra página: una redirección, el inicio de sesión)
  const i = h.indexOf('class="profile_in_game');
  if (i < 0) return { inGame: false, game: null, join: null, private: /profile_private_info/.test(h) };
  let blk = h.slice(i, i + 5000);
  const e = blk.indexOf('responsive_count_link_area'); if (e > 0) blk = blk.slice(0, e);
  const inGame = /^class="profile_in_game[^"]*\bin-game\b/.test(blk) || /class="profile_in_game_name"/.test(blk);
  const game = unhtml((blk.match(/class="profile_in_game_name"[^>]*>([\s\S]*?)<\/div>/) || [])[1] || '') || null;
  let join = null;
  for (const m of blk.matchAll(/href\s*=\s*"(steam:\/\/[^"]+)"/gi)) { join = joinUrl(m[1].replace(/&amp;/g, '&').trim(), id); if (join) break; }
  return { inGame, game, join: inGame ? join : null, private: false };
}
const cache = new Map();   // id → { at, v }
async function joinInfo(id, fresh) {
  id = String(id || ''); if (!okId(id)) return null;
  const c = cache.get(id);
  if (!fresh && c && Date.now() - c.at < T.cache) return c.v;
  let v = null;
  try {
    const r = await deps.fetchText(`https://steamcommunity.com/profiles/${id}/?l=english`);
    if (r && r.status === 200) v = parseProfile(r.text, id);
  } catch {}   // (sin conexión o Steam sin responder: como si no se pudiera)
  cache.set(id, { at: Date.now(), v }); if (cache.size > 300) cache.delete(cache.keys().next().value);
  return v;
}
// Unirse: la dirección de su perfil de ahora mismo (la sala de hace un rato puede no existir ya), a Steam
async function join(id) {
  if (!okId(id)) return { error: 'noid' };
  const v = await joinInfo(id, true);
  if (!v) return { error: 'offline' };
  if (!v.join) return { error: v.private ? 'private' : v.inGame ? 'nojoin' : 'nogame' };
  await deps.steamUri(v.join.url);
  log(`unirse a la partida de un amigo (${v.join.kind}${v.join.appid ? ' ' + v.join.appid : ''})`);
  return { ok: true, game: v.game, kind: v.join.kind };
}

// ---------- el chat de Steam con un amigo (su invitación, con el botón de Steam para aceptarla) ----------
let chat = null;
// (su ventana: una de Steam nueva -no la grande, ni la lista de amigos-, de tamaño de ventana; o, si ya estaba abierta, la que lleva su nombre)
function findChat(all, before, name) {
  const ok = w => STEAM_RX.test(w.path || '') && !w.min && !isMain(w) && w.w >= 300 && w.h >= 250 && !/^(lista de amigos|friends list|amigos|friends)$/i.test(String(w.title || '').trim());
  // (si Steam abre a la vez su lista de amigos -en otro idioma no se reconoce por el título-, la que lleva su nombre primero)
  const n = String(name || '').trim().toLowerCase(), hasN = w => !!n && String(w.title || '').toLowerCase().includes(n);
  const nw = all.filter(w => ok(w) && !before.has(String(w.hwnd)));
  if (nw.length) return nw.find(hasN) || nw[0];
  return all.find(w => ok(w) && hasN(w)) || null;
}
async function openChat(id, name) {
  const uri = okId(id) ? 'steam://friends/message/' + id : 'steam://open/friends';
  const before = new Set((await deps.ww.list().catch(() => [])).map(w => String(w.hwnd)));
  if (deps.extAllow) deps.extAllow(60000);
  await deps.steamUri(uri);
  // (modo escritorio: Steam como siempre, con el ratón)
  if (!deps.consoleMode()) return { ok: true };
  if (chat) chat.stop = true;
  const me = chat = { at: Date.now(), hwnd: null, stop: false };
  deps.send('steamChat', { stage: 'open' });
  (async () => {
    try {
      let w = null;
      for (const t0 = Date.now(); !w && !me.stop && Date.now() - t0 < T.chatFind;) { await sleep(T.chatTick); w = findChat(await deps.ww.list().catch(() => []), before, name); }
      if (!w) { if (!me.stop) { deps.send('steamChat', { stage: 'nowin' }); log('el chat de Steam no se ha abierto (¿Steam sin iniciar sesión?)'); } return; }
      me.hwnd = String(w.hwnd);
      await deps.ww.front(me.hwnd).catch(() => {});
      deps.padSend('appchat +' + me.hwnd);   // (el mando, como en las apps: A pulsa lo elegido; B cierra el chat -padClosed-)
      deps.send('steamChat', { stage: 'pad' });
      // (hasta que se cierre, o se vuelva a Playnido -botón central- y se quede en él, o 10 minutos)
      let back = 0;
      for (const t0 = Date.now(); !me.stop && Date.now() - t0 < T.chatMax;) {
        await sleep(T.chatTick);
        const all = await deps.ww.list().catch(() => null);
        if (me.stop) break;
        if (all && !all.some(x => String(x.hwnd) === me.hwnd && !x.min)) { if (deps.closed && !deps.gameBusy()) deps.closed(); break; }   // (cerrado desde su X: a Playnido también)
        if (deps.focused()) { if (++back >= 5) break; } else back = 0;
        if (deps.gameBusy()) break;   // (aceptada: el juego se abre)
      }
      deps.padSend('apphwnd -' + me.hwnd);
    } catch (e) { log('chat: ' + e.message); }
    finally { if (chat === me) { chat = null; deps.send('steamChat', { stage: 'end' }); } }
  })();
  return { ok: true };
}
// B en el chat (pad.exe, «chatb <hwnd>»): ya se está cerrando
function padClosed(hwnd) { if (!chat || chat.hwnd !== String(hwnd)) return; chat.stop = true; if (deps.closed) deps.closed(); }
// (con el chat de Steam delante: main.js no esconde ventanas -extTick-)
const busy = () => !!(chat && !chat.stop && (chat.hwnd || Date.now() - chat.at < T.chatFind + 2000));

// ---------- los avisos de Steam en el escritorio (modo consola) ----------
// El texto del aviso, con UI Automation (un PowerShell aparte, con la ventana por variable de entorno: nada de fuera va en el script)
const UIA_PS = `$ErrorActionPreference='Stop'; [Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$e = [Windows.Automation.AutomationElement]::FromHandle([IntPtr][long]$env:PN_HWND)
$o = New-Object System.Collections.Generic.List[string]
$n = $e.Current.Name; if ($n) { $o.Add($n) }
$all = $e.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition)
$i = 0; foreach ($x in $all) { if (++$i -gt 400) { break }; $n = $x.Current.Name; if ($n -and -not $o.Contains($n)) { $o.Add($n) } }
[Console]::Out.Write(($o -join [char]10))`;
function uiaText(hwnd) {
  if (deps.uiaText) return Promise.resolve(deps.uiaText(hwnd)).catch(() => '');
  if (!/^\d+$/.test(String(hwnd))) return Promise.resolve('');
  return new Promise(res => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', UIA_PS],
    { windowsHide: true, timeout: T.uia, maxBuffer: 1 << 20, env: { ...process.env, PN_HWND: String(hwnd) } }, (e, out) => res(e ? '' : String(out || '').slice(0, 4000))));
}
// ¿Es una invitación a jugar? (en los idiomas de Steam; las de amistad y de grupos no)
const INV_RX = /invit|convid|eingeladen|einladung|приглаш|davet|招待|초대|邀请|邀請|zaprosi|uitgenodigd|pozval|kutsu/i;
const PLAY_RX = /\bplay|\bgame\b|lobby|jugar|partida|juego|jouer|partie|\bjeu\b|spielen|\bspiel|giocare|partita|gioco|jogar|jogo|играть|игр|oyna|プレイ|ゲーム|플레이|게임|玩|游戏|遊戲|grać|gry|spelen/i;
const NOT_RX = /friend request|be (your )?friends?|solicitud de amistad|ser tu amig|freundschaftsanfrage|demande d'ami|richiesta di amicizia|pedido de amizade|в друзья|arkadaşlık|フレンド申請|친구 요청|好友请求|好友邀請|好友邀请|zaproszenie do znajomych/i;
function parseInvite(text, friends) {
  const t = String(text || '');
  if (!t || !INV_RX.test(t) || !PLAY_RX.test(t) || NOT_RX.test(t)) return null;
  const lines = t.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  // (quién: un amigo de Steam con ese nombre, en una línea suya o dentro del texto -los más largos primero, para no confundir «Ana» y «Anabel»-)
  const st = (friends || []).filter(f => f && f.plat === 'steam' && f.name && String(f.name).trim().length >= 2).sort((a, b) => String(b.name).length - String(a.name).length);
  const f = st.find(x => lines.includes(String(x.name).trim())) || st.find(x => String(x.name).trim().length >= 3 && t.includes(String(x.name).trim())) || null;
  const game = f && f.game && t.toLowerCase().includes(String(f.game).toLowerCase()) ? f.game : (f && f.game) || null;
  return { id: f ? String(f.id) : null, name: f ? f.name : (lines[0] || null), avatar: f ? f.avatar || null : null, game, text: lines.slice(0, 4).join(' · ').slice(0, 300) };
}
const offered = new Map();   // (lo ya enseñado: amigo|sala → cuándo)
function offer(o) {
  const k = (o.id || o.name || '?') + '|' + (o.join ? o.join.url : o.game || '');
  if (Date.now() - (offered.get(k) || 0) < T.again) return false;
  offered.set(k, Date.now()); if (offered.size > 100) offered.delete(offered.keys().next().value);
  const d = { id: o.id || null, name: o.name || null, avatar: o.avatar || null, game: o.game || null, join: o.join ? { kind: o.join.kind, appid: o.join.appid } : null, maybe: !!o.maybe };
  deps.send('steamInvite', d);
  if (!deps.focused()) deps.notify(d);
  log(`${o.maybe ? 'aviso de Steam con un amigo en una partida abierta' : 'invitación de Steam'}${o.join ? ' (se puede unir desde Playnido)' : ' (se acepta en el chat de Steam)'}`);
  return true;
}
const joinSeen = new Map();   // (amigo → la sala en la que se le vio por última vez: para el aviso sin texto, solo las nuevas)
async function onToast() {
  await sleep(T.settle);   // (que se pinte)
  const all = await deps.ww.listx().catch(() => []);
  // (el aviso: una ventanita de Steam -no la grande-, que no coge el foco o va siempre encima)
  const cand = all.filter(w => STEAM_RX.test(w.path || '') && !w.min && !isMain(w) && w.w >= 150 && w.w <= 1800 && w.h >= 40 && w.h <= 480 && (w.noact || w.top || w.tool))
    .sort((a, b) => (/notificationtoast/i.test(b.title) - /notificationtoast/i.test(a.title)) || (a.w * a.h - b.w * b.h)).slice(0, 2);
  let text = '';
  for (const w of cand) { const t = await uiaText(w.hwnd); if (t) text += (text ? '\n' : '') + t; }
  const fr = await Promise.resolve(deps.friends()).catch(() => []) || [];
  const inv = parseInvite(text, fr);
  if (inv) {
    const j = inv.id ? await joinInfo(inv.id, true) : null;
    return offer(Object.assign(inv, { join: j && j.join, game: inv.game || (j && j.game) || null }));
  }
  if (text) return false;   // (se ha leído y no es una invitación: un mensaje, un logro, una descarga…)
  // (no se ha podido leer: solo si un amigo de Steam acaba de entrar en una partida a la que te puedes unir -puede ser su invitación-)
  for (const f of fr.filter(x => x && x.plat === 'steam' && x.state === 'playing' && okId(x.id)).slice(0, 6)) {
    const j = await joinInfo(f.id);
    const url = j && j.join ? j.join.url : null, was = joinSeen.get(String(f.id));
    joinSeen.set(String(f.id), url);
    if (url && url !== was) return offer({ id: String(f.id), name: f.name, avatar: f.avatar, game: f.game || j.game, join: j.join, maybe: true });
  }
  return false;
}
// El registro de Steam (webhelper.txt): lo nuevo desde la última vez
const TOAST_RX = /notificationtoasts_\d+_desktop[^\r\n]*WasHidden 0/;
let wt = null, wFile = null, wPos = -1, wBusy = false, sDir = { at: 0, v: null };
function steamDir() { if (Date.now() - sDir.at > 10 * 60e3) { let v = null; try { v = deps.steamDir(); } catch {} sDir = { at: Date.now(), v }; } return sDir.v; }
async function tick() {
  if (wBusy) return; wBusy = true;
  try {
    const dir = steamDir(); if (!dir) return;
    const f = path.join(dir, 'logs', 'webhelper.txt');
    let st; try { st = await fsp.stat(f); } catch { return; }
    // (la primera vez, desde el final; si Steam ha empezado el archivo de nuevo, también: lo de antes ya pasó)
    if (wFile !== f || wPos < 0 || st.size < wPos) { wFile = f; wPos = st.size; return; }
    if (st.size === wPos) return;
    const n = Math.min(st.size - wPos, 256 * 1024), b = Buffer.alloc(n);
    const fh = await fsp.open(f, 'r'); try { await fh.read(b, 0, n, st.size - n); } finally { await fh.close().catch(() => {}); }
    wPos = st.size;
    if (!TOAST_RX.test(b.toString('utf8'))) return;
    if (!deps.consoleMode() || deps.gameBusy()) return;   // (modo escritorio: el aviso de Steam se ve y se pulsa; en un juego, su overlay)
    await onToast();
  } catch (e) { log('avisos: ' + e.message); }
  finally { wBusy = false; }
}
// (cada 1,5 s: un aviso de Steam dura unos 5 s y hay que leerlo mientras se ve. Es un stat del archivo; se lee solo si ha crecido. La carpeta
// de Steam -el registro de Windows-, cada 10 minutos)
function watch(on) {
  if (!on) { clearInterval(wt); wt = null; wPos = -1; return; }
  if (!wt) wt = setInterval(() => { tick(); }, T.poll);
}
module.exports = { init, joinInfo, join, openChat, padClosed, busy, watch, _t: { parseProfile, joinUrl, parseInvite, findChat, onToast, tick, offer, T, reset: () => { cache.clear(); offered.clear(); joinSeen.clear(); chat = null; wFile = null; wPos = -1; sDir = { at: 0, v: null }; } } };
