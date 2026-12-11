// Desinstalar un juego del PC (Opciones › Desinstalar), de principio a fin y a la vista.
// (11-12-2026, el usuario: «dándole a Opciones sobre un juego de nuestro ordenador, da opción de desinstalar»)
// (12-12-2026, el usuario: «Lo de desinstalar no está muy fino: no se sabe bien si se ha borrado o se está borrando o qué, y creo que no
// funciona») antes se abría el desinstalador y ya: Playnido no decía nada más, en modo consola escondía las ventanas pequeñas del
// desinstalador («¿Seguro que quieres desinstalar…?» parecía la de un programa de fondo: main.js, extTick), el mando no llegaba a ellas, la
// de Xbox (Configuración de Windows) no se podía usar sin ratón y la biblioteca no se enteraba. Ahora:
//  - Lo hace su tienda o el desinstalador que el juego dejó apuntado en Windows (preguntan antes de borrar): Playnido no borra archivos.
//    Steam: su ventana de desinstalar (A acepta, B cancela). Epic (no tiene desinstalador aparte): su biblioteca, con el mando como en las
//    apps. Xbox / Microsoft Store: Windows, como el botón Desinstalar de Configuración (tras confirmarlo en Playnido); si no deja,
//    Configuración. Riot: el Riot Client. Los demás (GOG, EA, Ubisoft, Battle.net, Rockstar…): su desinstalador.
//  - Se dice cada paso (a la ventana, «uninst»: open, dialog, admin, removing, waiting, done, cancel, fail, stopped). Las ventanas del
//    desinstalador se ponen delante y el mando las maneja como las apps (pad.exe, «apphwnd»); mientras dura no se esconde ninguna ventana
//    (main.js, extTick). Lo que pide permiso de administrador (el aviso de Windows y lo que va como administrador) no deja usar el mando: se dice.
//  - Se comprueba de verdad: su manifiesto (Steam, Epic), su paquete (Xbox) o que su tienda ya no lo da por instalado (lo mismo que lee la
//    biblioteca, lib/library.js). Si el desinstalador se cierra y sigue ahí sin que se haya borrado nada, «No se ha desinstalado».
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

let deps = null;
// deps: { ww, padSend, padOk() (pad.exe en marcha), send(info), log, steamUri, steamFind(before), setPadTarget(h), openExternal(url), launchDetached(exe, args, cwd),
//         riotClient(), scanStore(store), isMine(path), after(info), uninstEntry(g), procRunning(name), xboxRemove(pfn), xboxHas(pfn),
//         epicDir (pruebas), runFile(file, args) (pruebas) }
let job = null;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const exists = p => { try { fs.accessSync(p); return true; } catch { return false; } };
const T = { tick: 700, openWait: 60000, total: 30 * 60e3, cancelQuiet: 20000, stall: 90000, noperm: 15000, check: 2500, checkPs: 5000, steamTick: 1500, steamDlg: 500 };   // (las pruebas los acortan)
function init(d, t) { deps = d; if (t) Object.assign(T, t); }
const busy = () => !!job;
const state = () => job ? { key: job.g.key, title: job.g.title, stage: job.stage, how: job.how } : null;
const gameDir = g => { const d = String(g.dir || '').replace(/[\\/]+$/, ''); return /\.exe$/i.test(d) ? path.dirname(d) : d; };

// ---------- ¿sigue instalado? ----------
function steamManifest(g) {
  const sa = path.dirname(path.dirname(gameDir(g)));
  return path.basename(sa).toLowerCase() === 'steamapps' ? path.join(sa, `appmanifest_${g.id}.acf`) : null;
}
const steamThere = g => exists(steamManifest(g) || gameDir(g));
const epicDir = () => (deps && deps.epicDir) || path.join(process.env.PROGRAMDATA || 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
function epicHas(id) {
  const dir = epicDir();
  let files = []; try { files = fs.readdirSync(dir).filter(f => f.endsWith('.item')); } catch { return false; }
  for (const f of files) {
    try { const m = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); if (m.AppName === id && m.InstallLocation && exists(m.InstallLocation)) return true; } catch {}
  }
  return false;
}
async function present(g) {
  if (g.store === 'steam') return steamThere(g);
  if (g.store === 'epic') return epicHas(g.id);
  if (g.store === 'xbox') { const v = await Promise.resolve(deps.xboxHas(g.id)).catch(() => null); return v !== false; }
  const d = gameDir(g);
  if (d && d.length > 3 && !exists(d)) return false;
  const l = await Promise.resolve(deps.scanStore(g.store)).catch(() => null);
  return Array.isArray(l) ? l.some(x => x.key === g.key) : true;   // (si no se puede mirar, se da por que sigue)
}
// Lo que se ve de fuera (para saber si se está borrando algo): cuántas cosas hay en su carpeta y en las de dentro (o que ya no está) y, en
// Steam, su manifiesto. (no la fecha de la carpeta: algunos desinstaladores escriben su registro dentro nada más abrirse, antes de que se
// confirme nada)
function sig(g) {
  const d = gameDir(g);
  let s;
  try {
    const l = fs.readdirSync(d, { withFileTypes: true });
    let n = l.length;
    for (const e of l) if (e.isDirectory()) { try { n += fs.readdirSync(path.join(d, e.name)).length; } catch {} }
    s = String(n);
  } catch { s = 'x'; }
  if (g.store === 'steam') { const m = steamManifest(g); try { s += '|' + fs.statSync(m).mtimeMs; } catch { s += '|x'; } }
  return s;
}

// ---------- el trabajo ----------
function emit(stage, extra) {
  if (!job) return;
  job.stage = stage;
  try { deps.send({ key: job.g.key, title: job.g.title, store: job.g.store, how: job.how, stage, ...(extra || {}) }); } catch {}
}
async function finish(stage, extra) {
  const j = job; if (!j) return;
  for (const h of j.tracked) deps.padSend('apphwnd -' + h);
  if (j.padT) deps.setPadTarget(null);
  emit(stage, extra);
  job = null;
  deps.log(`[desinstalar] ${j.g.title}: ${stage}${extra && extra.why ? ' (' + extra.why + (extra.detail ? ': ' + extra.detail : '') + ')' : ''} a los ${Math.round((Date.now() - j.t0) / 1000)} s`);
  // (lo de delante al acabar: si es lo suyo -el desinstalador, su tienda- o nada, Playnido vuelve delante con el resultado; si no, un aviso)
  let fg = null; try { fg = await deps.ww.fg(); } catch {}
  const ours = !fg || j.tracked.has(String(fg.hwnd)) || !!(j.rx && j.rx.test(fg.path || '')) || /\\(explorer|steam|steamwebhelper)\.exe$/i.test(fg.path || '') || deps.isMine(fg.path);
  try { deps.after({ stage, g: j.g, ours, ...(extra || {}) }); } catch (e) { deps.log(e); }
}
// («Dejar de esperar»: Playnido deja de mirarlo; lo que esté abierto sigue a lo suyo)
function stop() { if (job) job.stop = true; return true; }

function start(g) {
  if (!deps) return { ok: false, why: 'none' };
  if (job) return { ok: false, why: job.g.key === g.key ? 'already' : 'busy' };
  const how = g.store === 'steam' ? 'steam' : g.store === 'epic' ? 'epic' : g.store === 'xbox' ? 'xbox' : g.store === 'riot' && deps.riotClient() ? 'riot' : 'uninst';
  job = { g, how, t0: Date.now(), tracked: new Set(), stop: false, stage: 'start', rx: null, padT: false };
  const j = job;
  const run = how === 'steam' ? steamRun : how === 'epic' ? epicRun : how === 'xbox' ? xboxRun : how === 'riot' ? riotRun : uninstRun;
  run(g).catch(e => { deps.log(e); if (job === j) finish('fail', { why: 'error', detail: String((e && e.message) || e).slice(0, 120) }); });
  return { ok: true, how };
}

// (las ventanas que no son de ningún desinstalador: Windows, Playnido, la consola, overlays…)
const SKIP_RX = /\\(explorer|ShellExperienceHost|StartMenuExperienceHost|SearchHost|SearchApp|TextInputHost|LockApp|ApplicationFrameHost|SystemSettings|consent|dwm|csrss|ctfmon|Playnido|electron|pad|nxhelper|bt|ConsoleEnhancer[^\\]*|CePuente[^\\]*|Playnido Capture[^\\]*|GameBar[^\\]*|XboxGameBarWidgets|NVIDIA Overlay|nvcontainer|RTSS|FanControl|OneDrive)\.exe$/i;
const listSet = async () => { try { return new Set((await deps.ww.list()).map(w => String(w.hwnd))); } catch { return new Set(); } };

// Espera a que ya no esté (done), mirando mientras: sus ventanas (delante y con el mando), el aviso de administrador y si se borra algo.
// o: { rx: las ventanas de su tienda; grab: también una suya que ya estuviera abierta (Epic, Configuración: la ventana es el desinstalador);
//      openWait: lo que se espera a que salga algo; noOpenWhy; cancelOnClose: false = cerrar sus ventanas no es cancelar }
async function watch(g, before, o) {
  const j = job;
  j.rx = o.rx || null;
  const t0 = Date.now(), PS_STORE = !['steam', 'epic', 'riot'].includes(g.store), base = sig(g);
  let lastSig = base, changedAt = 0, sawWin = false, goneAt = 0, lastCheck = 0, admin = false, consentNow = false, consentAt = 0, n = 0, removing = false, dialog = false;
  while (job === j) {
    if (j.stop) return finish('stopped');
    await sleep(T.tick); n++;
    if (j.stop) return finish('stopped');
    // sus ventanas: las nuevas (que no son de Playnido ni de Windows) y las de su tienda
    let all = null, fg = null;
    try { [all, fg] = await Promise.all([deps.ww.list(), deps.ww.fg()]); } catch {}
    if (all) {
      for (const w of all) {
        const h = String(w.hwnd), p = w.path || '', store = !!(j.rx && j.rx.test(p));
        if (j.tracked.has(h) || w.min || deps.isMine(p) || (SKIP_RX.test(p) && !store)) continue;
        const isNew = !before.has(h) && w.w >= 120 && w.h >= 60;
        const ok = store ? (isNew || (fg && String(fg.hwnd) === h) || (o.grab && !j.tracked.size && w.w >= 400 && w.h >= 300)) : (isNew && !o.onlyStore);
        if (!ok) continue;
        j.tracked.add(h);
        deps.padSend('apphwnd +' + h);   // (el mando, como en las apps: de ratón o con el recuadro; A pulsa, B Esc)
        deps.padSend('fronth ' + h); Promise.resolve(deps.ww.front(h)).catch(() => {});
        // (admin: ha pasado por el aviso de Windows, así que su ventana va como administrador y el mando no llega a ella)
        if (!dialog) { dialog = true; emit('dialog', { title: String(w.title || '').slice(0, 80), admin }); }
      }
      const alive = [...j.tracked].filter(h => all.some(w => String(w.hwnd) === h && !w.min));
      if (alive.length) { sawWin = true; goneAt = 0; } else if (sawWin && !goneAt) goneAt = Date.now();
    }
    // (el aviso de Windows para dar permiso de administrador: va en su escritorio seguro, donde el mando no llega)
    if (n % 2 === 0 && Date.now() - t0 < 10 * 60e3 && (!sawWin || admin)) {
      consentNow = !!(await Promise.resolve(deps.procRunning('consent.exe')).catch(() => false));
      if (consentNow) { consentAt = Date.now(); if (!admin) { admin = true; emit('admin'); } }
    }
    // ¿se está borrando algo?
    const s = sig(g);
    if (s !== lastSig) { lastSig = s; changedAt = Date.now(); if (!removing) { removing = true; emit('removing'); } }
    // ¿sigue? (cada 2,5 s; 5 s si su tienda se lee con PowerShell)
    if (Date.now() - lastCheck > (PS_STORE ? T.checkPs : T.check)) { lastCheck = Date.now(); if (!(await present(g))) return finish('done'); if (job !== j) return; }
    if (!sawWin && !removing) {
      // no ha salido nada: o no se ha dado permiso en el aviso de Windows, o el desinstalador no se ha abierto
      const fail = admin ? (!consentNow && Date.now() - consentAt > T.noperm ? 'noperm' : null) : (Date.now() - t0 > o.openWait ? (o.noOpenWhy || 'noopen') : null);
      if (fail) return (await present(g)) ? finish('fail', { why: fail }) : finish('done');
    }
    // se han cerrado sus ventanas y sigue ahí: sin haberse borrado nada, se ha cancelado; si se estaba borrando y se ha parado, no ha podido
    const quietFor = Date.now() - Math.max(goneAt, changedAt);
    if (o.cancelOnClose !== false && goneAt && quietFor > (removing ? T.stall : T.cancelQuiet)) {
      if (!(await present(g))) return finish('done');
      return removing ? finish('fail', { why: 'stuck' }) : finish('cancel');
    }
    if (Date.now() - t0 > T.total) return finish('fail', { why: 'timeout' });
  }
}

// Steam: steam://uninstall/<id> y su ventana, con el mando desde Playnido (A acepta, B cancela, cruceta para moverse; main.js 'padKey')
async function steamRun(g) {
  const j = job;
  const before = await listSet();
  emit('open');
  await deps.steamUri(`steam://uninstall/${g.id}`);
  let dlg = null;
  for (const t0 = Date.now(); Date.now() - t0 < T.openWait && !dlg;) {
    if (j.stop) return finish('stopped');
    await sleep(T.steamDlg);
    dlg =(await Promise.resolve(deps.steamFind(before)).catch(() => []))[0];
    if (!dlg && !steamThere(g)) return finish('done');
  }
  if (!dlg) return finish('fail', { why: 'nodialog' });
  j.rx = /\\steam(webhelper)?\.exe$/i;
  await Promise.resolve(deps.ww.front(dlg.hwnd)).catch(() => {});
  // (12-12-2026, el usuario: «al dar a desinstalar se abre bien lo de desinstalar pero no se puede dar con el mando») el mando lo lleva
  // pad.exe («appdlg»: A Intro = Desinstalar, B Esc = Cancelar), que lee el mando aunque Playnido esté detrás. Antes lo leía la ventana de
  // Playnido (padFwd) y, con la de Steam delante, Chromium no recibe el mando. Sin pad.exe, como antes (fwd)
  const viaPad = !!(deps.padOk && deps.padOk());
  const grab = h => {
    if (viaPad) { j.tracked.add(String(h)); deps.padSend('appdlg +' + h); deps.padSend('fronth ' + h); }
    else { j.padT = true; deps.setPadTarget(h); }
  };
  grab(dlg.hwnd); emit('dialog', { fwd: !viaPad, title: String(dlg.title || '').slice(0, 80) });
  const base = sig(g);
  let quiet = 0, cur = String(dlg.hwnd);
  for (const t0 = Date.now(); Date.now() - t0 < 5 * 60e3;) {
    if (j.stop) return finish('stopped');
    await sleep(T.tick);
    const open = await Promise.resolve(deps.steamFind(before)).catch(() => []);
    if (!open.length) { if (++quiet >= 3) break; continue; }
    quiet = 0;
    if (!open.some(w => String(w.hwnd) === cur)) { cur = String(open[0].hwnd); grab(open[0].hwnd); emit('dialog', { fwd: !viaPad, title: String(open[0].title || '').slice(0, 80) }); }
  }
  j.padT = false; deps.setPadTarget(null);
  for (const h of j.tracked) deps.padSend('apphwnd -' + h);
  j.tracked.clear();
  // (cerrada su ventana: si se ha aceptado, Steam lo borra -y su manifiesto-; si se ha cancelado, no cambia nada)
  if (!steamThere(g)) return finish('done');
  let last = sig(g), changedAt = last !== base ? Date.now() : 0, removing = !!changedAt;
  emit(removing ? 'removing' : 'waiting');
  for (const t0 = Date.now(); ;) {
    if (j.stop) return finish('stopped');
    await sleep(Math.max(T.tick, T.steamTick));
    if (!steamThere(g)) return finish('done');
    const s = sig(g);
    if (s !== last) { last = s; changedAt = Date.now(); if (!removing) { removing = true; emit('removing'); } }
    const q = Date.now() - (changedAt || t0);
    if (!removing && q > T.cancelQuiet + 3 * T.steamTick) return finish('cancel');
    if (removing && q > T.stall) return finish('fail', { why: 'stuck' });
    if (Date.now() - t0 > T.total) return finish('fail', { why: 'timeout' });
  }
}

// Epic: no tiene desinstalador aparte ni una dirección para desinstalar: su biblioteca (los tres puntos del juego › Desinstalar), con el
// mando como en las apps, y se mira su manifiesto
async function epicRun(g) {
  if (!epicHas(g.id)) return finish('done');
  const before = await listSet();
  emit('open');
  const ok = await Promise.resolve(deps.openExternal('com.epicgames.launcher://store/library')).then(() => true, () => false);
  if (!ok) return finish('fail', { why: 'noepic' });
  // (si se abre de cero, el launcher de Epic tarda: se actualiza e inicia sesión)
  return watch(g, before, { rx: /\\EpicGamesLauncher\.exe$/i, grab: true, onlyStore: true, openWait: Math.max(T.openWait, 120000), noOpenWhy: 'noepic' });
}

// Xbox / Microsoft Store: Windows lo desinstala (Remove-AppxPackage, lo mismo que el botón Desinstalar de Configuración), sin más ventanas.
// Si Windows no deja, Configuración de ese juego (con el mando como en las apps)
async function xboxRun(g) {
  const j = job;
  emit('removing');
  const r = await Promise.resolve(deps.xboxRemove(g.id)).catch(e => ({ err: String((e && e.message) || e) }));
  if (j.stop) return finish('stopped');
  if ((await Promise.resolve(deps.xboxHas(g.id)).catch(() => null)) === false) return finish('done');
  const code = (((r && r.err) || '').match(/0x[0-9a-f]{8}/i) || [''])[0];
  deps.log(`[desinstalar] Windows no ha quitado ${g.id}: ${String((r && r.err) || '?').replace(/\s+/g, ' ').slice(0, 200)}`);
  j.how = 'settings';
  const before = await listSet();
  emit('open', { detail: code });
  const ok = await Promise.resolve(deps.openExternal('ms-settings:appsfeatures-app?' + encodeURIComponent(g.id))).then(() => true, () => false);
  if (!ok) return finish('fail', { why: 'xbox', detail: code });
  return watch(g, before, { rx: /\\(SystemSettings|ApplicationFrameHost)\.exe$/i, onlyStore: true, openWait: T.openWait, noOpenWhy: 'xbox' });
}

// Riot: el Riot Client (--uninstall-product, lo mismo que apunta en Windows), en la rama del juego (live, pbe…)
async function riotRun(g) {
  const rc = deps.riotClient();
  const before = await listSet();
  emit('open');
  const pl = String(g.key).includes('.') ? String(g.key).split('.').pop() : 'live';
  deps.launchDetached(rc, [`--uninstall-product=${g.id}`, `--uninstall-patchline=${pl}`], path.dirname(rc));
  return watch(g, before, { rx: /\\Riot ?Client[^\\]*\.exe$/i, openWait: T.openWait });
}

// Los demás: el desinstalador apuntado en Windows (por su carpeta o su nombre) o, si no hay, el de su instalador en la carpeta del juego
// (GOG -Inno Setup-: unins000.exe). Las ventanas de su tienda si lo hace ella (Ubisoft Connect, EA app, Battle.net, Rockstar), al ponerse delante
const STORE_RX = { ubisoft: /\\(upc|UbisoftConnect|UplayWebCore|Uplay)\.exe$/i, ea: /\\(EADesktop|EALauncher)\.exe$/i, battlenet: /\\(Battle\.net|Agent|Blizzard Uninstaller)\.exe$/i,
  rockstar: /\\Rockstar Games\\Launcher\\[^\\]*\.exe$/i, gog: /\\GalaxyClient\.exe$/i };
async function uninstRun(g) {
  const before = await listSet();
  emit('open');
  let u = await Promise.resolve(deps.uninstEntry(g)).catch(() => null);
  if (!u) {
    const d = gameDir(g);
    const inno = d && ['unins000.exe', 'unins001.exe'].map(n => path.join(d, n)).find(exists);
    if (inno) u = '"' + inno + '"';
  }
  if (!u || !runUninst(u)) return finish('fail', { why: 'none' });
  return watch(g, before, { rx: STORE_RX[g.store] || null, openWait: T.openWait });
}
// Un desinstalador («"C:\…\unins000.exe" /args» o «MsiExec.exe /X{…}»), con ShellExecute: si pide administrador, sale el aviso de Windows
function splitCmd(cmd) {
  const s = String(cmd || '').trim();
  const m = s.match(/^"([^"]+)"\s*(.*)$/) || s.match(/^(.+?\.exe)(?:\s+(.*))?$/i);
  return m ? { file: m[1], args: (m[2] || '').trim() } : null;
}
function runUninst(cmd) {
  const c = splitCmd(cmd);
  if (!c) return false;
  if (deps.runFile) return deps.runFile(c.file, c.args);
  const ps = '$a = @{ FilePath = $env:PN_UF }; if ($env:PN_UA) { $a.ArgumentList = $env:PN_UA }; Start-Process @a';
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, env: { ...process.env, PN_UF: c.file, PN_UA: c.args } }, err => { if (err) deps.log(err); });
  return true;
}

module.exports = { init, start, stop, busy, state, present, splitCmd, epicHas, steamManifest };
