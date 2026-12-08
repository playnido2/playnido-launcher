// Wifi para el menú rápido (botón central): la red de ahora, las que hay cerca y conectarse, con el mando.
// Va con netsh (lo trae Windows). Las redes nuevas con contraseña se guardan como un perfil de Windows (WPA2 / WPA3 personal).
// En Windows 11 24H2 netsh pide el permiso de ubicación para ver las redes: si no lo hay, se dice y se ofrece el panel de Windows.
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

// (cmd con chcp 65001: la salida en UTF-8, con sus tildes)
const netsh = args => new Promise(r => execFile('cmd.exe', ['/d', '/s', '/c', 'chcp 65001 >nul & netsh ' + args], { windowsHide: true, timeout: 15000, maxBuffer: 4 << 20 }, (e, out) => r(String(out || ''))));
const val = (txt, rx) => { const m = txt.match(rx); return m ? m[1].trim() : null; };
const noPerm = t => /ubicaci[oó]n|location/i.test(t) && /permis|permission/i.test(t);

// La conexión por cable (sin wifi): { name, connected }
async function wired() {
  const t = await netsh('interface show interface');
  const l = t.split(/\r?\n/).map(x => x.trim().split(/\s{2,}/)).filter(c => c.length >= 4 && /^(conectado|connected)$/i.test(c[1]) && !/loopback|vethernet|wi-?fi|wlan|bluetooth/i.test(c[3]));
  return l.length ? { name: l[0][3], connected: true } : { connected: false };
}
async function status() {
  const t = await netsh('wlan show interfaces');
  if (/no hay ninguna interfaz|there is no wireless interface|no wireless interface/i.test(t)) return { none: true, wired: await wired() };
  if (noPerm(t)) return { perm: true };
  const state = val(t, /^\s*(?:Estado|State)\s*:\s*(.+)$/mi) || '';
  const ssid = val(t, /^\s*SSID\s*:\s*(.+)$/mi);
  const signal = +(val(t, /^\s*(?:Señal|Senal|Signal)\s*:\s*(\d+)\s*%/mi) || 0);
  return { on: true, connected: /^(conectado|connected)$/i.test(state), ssid, signal };
}
async function networks() {
  const [t, p] = await Promise.all([netsh('wlan show networks mode=bssid'), netsh('wlan show profiles')]);
  if (noPerm(t)) return { perm: true, list: [] };
  const saved = new Set([...p.matchAll(/^\s*(?:Perfil de todos los usuarios|All User Profile|Perfil de usuario actual|Current User Profile)\s*:\s*(.+)$/gmi)].map(m => m[1].trim()));
  const list = [];
  for (const blk of t.split(/^SSID \d+\s*:/m).slice(1)) {
    const ssid = blk.split(/\r?\n/)[0].trim();
    if (!ssid) continue;
    const auth = val(blk, /(?:Autenticaci[oó]n|Authentication)\s*:\s*(.+)$/mi) || '';
    const signal = Math.max(0, ...[...blk.matchAll(/(?:Señal|Senal|Signal)\s*:\s*(\d+)\s*%/gi)].map(m => +m[1]));
    if (!list.some(n => n.ssid === ssid)) list.push({ ssid, auth, signal, saved: saved.has(ssid), open: /abierta|open/i.test(auth) });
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
    const open = /abierta|open/i.test(n.auth), wpa3 = /WPA3/i.test(n.auth);
    const auth = open ? 'open' : wpa3 ? 'WPA3SAE' : 'WPA2PSK', enc = open ? 'none' : 'AES';
    const xml = `<?xml version="1.0"?><WLANProfile xmlns="http://www.microsoft.com/networking/WLAN/profile/v1"><name>${xmlEsc(ssid)}</name><SSIDConfig><SSID><name>${xmlEsc(ssid)}</name></SSID></SSIDConfig>` +
      `<connectionType>ESS</connectionType><connectionMode>auto</connectionMode><MSM><security><authEncryption><authentication>${auth}</authentication><encryption>${enc}</encryption><useOneX>false</useOneX></authEncryption>` +
      (open ? '' : `<sharedKey><keyType>passPhrase</keyType><protected>false</protected><keyMaterial>${xmlEsc(pass)}</keyMaterial></sharedKey>`) + `</security></MSM></WLANProfile>`;
    const f = path.join(os.tmpdir(), 'playnido-wifi-' + process.pid + '.xml');
    try { fs.writeFileSync(f, xml); await netsh(`wlan add profile filename=${q(f)} user=current`); } finally { try { fs.unlinkSync(f); } catch {} }
  }
  const out = await netsh(`wlan connect name=${q(ssid)} ssid=${q(ssid)}`);
  if (!/correctamente|successfully/i.test(out)) return { error: out.trim().split(/\r?\n/).pop() || 'No se ha podido conectar' };
  // (se espera a que de verdad esté conectada)
  for (let i = 0; i < 16; i++) { await new Promise(r => setTimeout(r, 500)); const s = await status(); if (s.connected && s.ssid === ssid) return { ok: true }; }
  return { error: 'No se ha conectado (¿contraseña mal?)' };
}
const disconnect = () => netsh('wlan disconnect');
module.exports = { status, networks, connect, disconnect, wired };
