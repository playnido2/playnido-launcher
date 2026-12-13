// Wifi para el menú rápido (botón central): la red de ahora, las que hay cerca y conectarse, con el mando.
// Va con netsh (lo trae Windows). Las redes nuevas con contraseña se guardan como un perfil de Windows (WPA2 / WPA3 personal).
// En Windows 11 24H2 netsh pide el permiso de ubicación para ver las redes: si no lo hay, se dice y se ofrece el panel de Windows.
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

// (cmd con chcp 65001: la salida en UTF-8, con sus tildes)
const netshX = args => new Promise(r => execFile('cmd.exe', ['/d', '/s', '/c', 'chcp 65001 >nul & netsh ' + args], { windowsHide: true, timeout: 15000, maxBuffer: 4 << 20 }, (e, out) => r({ ok: !e, out: String(out || '') })));
const netsh = async args => (await netshX(args)).out;
const val = (txt, rx) => { const m = txt.match(rx); return m ? m[1].trim() : null; };
// (12-12-2026) netsh habla en el idioma de Windows: solo se entendía en español y en inglés, y en los demás (alemán, francés, japonés…) el wifi salía
// siempre «sin conectar», sin señal, sin saber qué redes están guardadas o abiertas y sin poder conectarse. Ahora se mira lo que es igual en todos:
// SSID, GUID, el %, el orden de las líneas y el enlace al panel de ubicación
const noPerm = t => /ms-settings:privacy-location/i.test(t) || (/ubicaci[oó]n|location/i.test(t) && /permis|permission/i.test(t));
const campos = blk => blk.split(/\r?\n/).map(l => (l.match(/^\s+\S.*?\s*[:：]\s*(.*)$/) || [])[1]).filter(x => x != null).map(x => x.trim());

// La conexión por cable (sin wifi): { name, connected }
async function wired() {
  const t = await netsh('interface show interface');
  const l = t.split(/\r?\n/).map(x => x.trim().split(/\s{2,}/)).filter(c => c.length >= 4 && /^(conectado|connected)$/i.test(c[1]) && !/loopback|vethernet|wi-?fi|wlan|bluetooth/i.test(c[3]));
  if (l.length) return { name: l[0][3], connected: true };
  // (en otros idiomas: los adaptadores que tienen dirección de verdad)
  const n = /\b(conectado|connected)\b/i.test(t) ? null : Object.entries(os.networkInterfaces()).find(([k, a]) => !/loopback|vethernet|virtual|vmware|wi-?fi|wlan|bluetooth/i.test(k) && a.some(x => !x.internal && x.family === 'IPv4' && !/^169\.254\./.test(x.address)));
  return n ? { name: n[0], connected: true } : { connected: false };
}
async function status() {
  const t = await netsh('wlan show interfaces');
  if (noPerm(t)) return { perm: true };
  if (!/^\s+GUID\s*[:：]/mi.test(t)) return { none: true, wired: await wired() };
  const state = val(t, /^\s*(?:Estado|State)\s*:\s*(.+)$/mi) || '';
  const ssid = val(t, /^\s*SSID\s*[:：]\s*(.+)$/mi);
  const signal = +(val(t, /^\s+\S.*?[:：]\s*(?=\d+\s*%|%\s*\d+)%?\s*(\d+)/m) || 0);   // (en turco, «%87»)
  // (conectada: lo dice, o -en otro idioma- tiene red y señal; buscándola o sin red, no salen)
  return { on: true, connected: /^(conectado|connected)$/i.test(state) || (!!ssid && signal > 0 && !/^(?:des|dis|asoc|assoc|auten|authen|detec|disco)/i.test(state)), ssid, signal };
}
async function networks() {
  const [t, p] = await Promise.all([netsh('wlan show networks mode=bssid'), netsh('wlan show profiles')]);
  if (noPerm(t)) return { perm: true, list: [] };
  const saved = new Set(campos(p).filter(Boolean));   // (las líneas con sangría son los perfiles: «Perfil de todos los usuarios : Casa»)
  const list = [];
  for (const blk of t.split(/^SSID \d+\s*:/m).slice(1)) {
    const ssid = blk.split(/\r?\n/)[0].trim();
    if (!ssid) continue;
    // (debajo del nombre, siempre en este orden: tipo de red, autenticación y cifrado)
    const c = campos(blk.slice(blk.indexOf('\n'))), auth = c[1] || '';
    const signal = Math.max(0, ...[...blk.matchAll(/[:：]\s*(?=\d+\s*%|%\s*\d+)%?\s*(\d+)/g)].map(m => +m[1]));
    if (!list.some(n => n.ssid === ssid)) list.push({ ssid, auth, signal, saved: saved.has(ssid), open: !!auth && !/WPA|RSNA|SAE|OWE|802\.1x|compartida|shared/i.test(auth) });
  }
  return { list: list.sort((a, b) => b.signal - a.signal).slice(0, 12) };
}
const xmlEsc = s => String(s).replace(/[<>&'"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
async function connect(ssid, pass) {
  ssid = String(ssid || '').slice(0, 64);
  if (!ssid) return { error: 'Falta la red' };
  const q = s => '"' + String(s).replace(/"/g, '') + '"';
  if (pass != null) {
    // Perfil nuevo (con la contraseña) en un archivo temporal que se borra enseguida
    const nets = (await networks()).list || [];
    const n = nets.find(x => x.ssid === ssid) || { auth: 'WPA2-Personal' };
    const open = !!n.open, wpa3 = /WPA3/i.test(n.auth);
    const auth = open ? 'open' : wpa3 ? 'WPA3SAE' : 'WPA2PSK', enc = open ? 'none' : 'AES';
    const xml = `<?xml version="1.0"?><WLANProfile xmlns="http://www.microsoft.com/networking/WLAN/profile/v1"><name>${xmlEsc(ssid)}</name><SSIDConfig><SSID><name>${xmlEsc(ssid)}</name></SSID></SSIDConfig>` +
      `<connectionType>ESS</connectionType><connectionMode>auto</connectionMode><MSM><security><authEncryption><authentication>${auth}</authentication><encryption>${enc}</encryption><useOneX>false</useOneX></authEncryption>` +
      (open ? '' : `<sharedKey><keyType>passPhrase</keyType><protected>false</protected><keyMaterial>${xmlEsc(pass)}</keyMaterial></sharedKey>`) + `</security></MSM></WLANProfile>`;
    const f = path.join(os.tmpdir(), 'playnido-wifi-' + process.pid + '.xml');
    try { fs.writeFileSync(f, xml); await netsh(`wlan add profile filename=${q(f)} user=current`); } finally { try { fs.unlinkSync(f); } catch {} }
  }
  const { ok, out } = await netshX(`wlan connect name=${q(ssid)} ssid=${q(ssid)}`);
  if (!ok && !/correctamente|successfully/i.test(out)) return { error: out.trim().split(/\r?\n/).pop() || 'No se ha podido conectar' };
  // (se espera a que de verdad esté conectada)
  for (let i = 0; i < 16; i++) { await new Promise(r => setTimeout(r, 500)); const s = await status(); if (s.connected && s.ssid === ssid) return { ok: true }; }
  return { error: 'No se ha conectado (¿contraseña mal?)' };
}
const disconnect = () => netsh('wlan disconnect');
module.exports = { status, networks, connect, disconnect, wired };
