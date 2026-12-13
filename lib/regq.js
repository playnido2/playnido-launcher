// Leer el registro de Windows con reg.exe. Escribe con la página de códigos antigua (850 en España), y una ruta con acentos -C:\Users\José\…,
// D:\Vídeos\Steam- llegaba rota: esa tienda o ese juego «no estaba». Si el texto llega roto se pregunta otra vez en UTF-8 (un cmd más, 40 ms; en
// los demás PC no cambia nada). Siempre con un tope, y «» si no está la clave o no se puede leer
const cp = require('child_process');
const OPT = { windowsHide: true, timeout: 10000, maxBuffer: 16 << 20 };
const roto = (s, a) => /[\ufffd?]/.test(s) && a.every(x => !/["%&|<>^\r\n]/.test(x));   // (con esos signos cmd entendería otra cosa: se deja como ha llegado)
const enUtf8 = a => ['/d', '/s', '/c', '"chcp 65001 >nul & reg query ' + a.map(x => `"${x}"`).join(' ') + '"'];
const una = (f, a, o) => new Promise(r => { try { cp.execFile(f, a, { ...OPT, ...o }, (e, out) => r(e ? '' : String(out || ''))); } catch { r(''); } });
async function lee(a) {
  const s = await una('reg', ['query', ...a]);
  return roto(s, a) ? await una('cmd.exe', enUtf8(a), { windowsVerbatimArguments: true }) || s : s;
}
function leeYa(a) {   // (sin esperar: lo que se mira una vez al abrir algo)
  const O = { ...OPT, timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] };
  let s = ''; try { s = String(cp.execFileSync('reg', ['query', ...a], O)); } catch { return ''; }
  if (roto(s, a)) try { s = String(cp.execFileSync('cmd.exe', enUtf8(a), { ...O, windowsVerbatimArguments: true })) || s; } catch {}
  return s;
}
module.exports = { lee, leeYa };
