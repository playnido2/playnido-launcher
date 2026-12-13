// Iniciar Playnido con Windows. Tres modos:
//  - 'no'
//  - 'sesion': al iniciar sesión, como cualquier programa (se ve el escritorio un momento). Se quita la espera que Windows
//    pone a los programas de inicio (StartupDelayInMSec = 0) para que salga lo antes posible.
//  - 'consola': Playnido ES la interfaz de Windows para tu usuario (en vez del escritorio): al encender, directo al launcher,
//    sin escritorio ni barra de tareas. "Ir al escritorio" (Ajustes) abre el escritorio normal cuando lo necesites.
//    Solo para tu usuario (HKCU\…\Winlogon\Shell); si algo fallase: Ctrl+Alt+Supr → Administrador de tareas → Ejecutar "explorer".
const { app } = require('electron');
const { execFile, spawn } = require('child_process');

const WL = 'HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Winlogon';
const SER = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Serialize';
const reg = args => new Promise(r => execFile('reg.exe', args, { windowsHide: true, timeout: 10000 }, (e, out) => r(e ? null : out)));
const ARGS = ['--autostart'];

// (12-12-2026: con lib/regq.js. Con Playnido en una carpeta con acentos -C:\Users\José\Downloads- la ruta llegaba rota: Ajustes decía que no se
// iniciaba con Windows aunque sí, y «Ir al escritorio» abría una carpeta en vez del escritorio)
async function shellValue() {
  const o = await require('./regq').lee([WL, '/v', 'Shell']);
  const m = o && o.match(/Shell\s+REG_\w+\s+(.*)/);
  return m ? m[1].trim() : null;
}
async function mode() {
  const s = await shellValue();
  if (s && s.toLowerCase().includes(process.execPath.toLowerCase())) return 'consola';
  return app.getLoginItemSettings({ path: process.execPath, args: ARGS }).openAtLogin ? 'sesion' : 'no';
}
// ¿Es una entrada nuestra de antes (otra carpeta o nombre, p. ej. NexoPlay.exe) o apunta a un programa que ya no existe?
// Entonces se puede sustituir: si no, al encender se quedaría la pantalla en negro.
function staleOurs(s) {
  if (/--autostart\s+--shell\b/i.test(s)) return true;
  const m = s.match(/^"([^"]+)"/) || s.match(/^(\S+\.exe)/i);
  return !!(m && /[\\/]/.test(m[1]) && !require('fs').existsSync(m[1]));
}
async function setMode(m) {
  const exe = process.execPath;
  app.setLoginItemSettings({ openAtLogin: m === 'sesion', path: exe, args: ARGS });
  const s = await shellValue();
  const ours = !!s && (s.toLowerCase().includes(exe.toLowerCase()) || staleOurs(s));
  if (m === 'consola') {
    if (s && !ours && !/^"?explorer(.exe)?"?$/i.test(s)) throw new Error('Tu usuario ya tiene otra interfaz de Windows configurada; no la cambio.');
    if (!(await reg(['add', WL, '/v', 'Shell', '/t', 'REG_SZ', '/d', `"${exe}" --autostart --shell`, '/f']))) throw new Error('Windows no ha dejado cambiar el inicio');
  } else if (ours) await reg(['add', WL, '/v', 'Shell', '/t', 'REG_SZ', '/d', 'explorer.exe', '/f']);   // (el escritorio normal)
  if (m !== 'no') await reg(['add', SER, '/v', 'StartupDelayInMSec', '/t', 'REG_DWORD', '/d', '0', '/f']);
  return mode();
}

// ¿Está Playnido haciendo de interfaz de Windows (sin escritorio)?
const isShell = () => process.argv.includes('--shell');
const explorerRunning = () => new Promise(r => execFile('tasklist.exe', ['/FI', 'IMAGENAME eq explorer.exe', '/NH'], { windowsHide: true }, (e, o) => r(!e && /explorer\.exe/i.test(o || ''))));
// ¿Está el escritorio de verdad (la barra de tareas)? Un explorer.exe abierto como ventana de carpetas no cuenta
const PS_TRAY = "Add-Type -Name W -Namespace P -MemberDefinition '[DllImport(\"user32.dll\",CharSet=CharSet.Unicode)] public static extern System.IntPtr FindWindow(string c,string n);';" +
  "if([P.W]::FindWindow('Shell_TrayWnd',$null) -ne [System.IntPtr]::Zero){'si'}else{'no'}";
const trayPresent = () => new Promise(r => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS_TRAY], { windowsHide: true }, (e, o) => r(/si/.test(String(o || '')))));
const sleep = ms => new Promise(r => setTimeout(r, ms));
// (el usuario: "le he dado a salir de Playnido y no ha abierto Windows") con Playnido como interfaz de Windows (modo consola),
// explorer.exe abierto a secas solo abre una ventana de carpetas: mira qué interfaz tiene puesta el usuario. Se le pone el escritorio
// un momento, se abre y, en cuanto sale la barra de tareas, se deja otra vez Playnido para el próximo encendido.
async function openDesktop() {
  if (await trayPresent()) return false;
  const s = await shellValue();
  const ours = !!s && s.toLowerCase().includes(process.execPath.toLowerCase());
  if (ours) await reg(['add', WL, '/v', 'Shell', '/t', 'REG_SZ', '/d', 'explorer.exe', '/f']);
  try {
    // (un explorer de carpetas suelto recibiría la orden y no haría de escritorio: fuera antes)
    if (await explorerRunning()) { await new Promise(r => execFile('taskkill.exe', ['/IM', 'explorer.exe', '/F'], { windowsHide: true }, () => r())); await sleep(600); }
    const p = spawn(process.env.WINDIR ? process.env.WINDIR + '\\explorer.exe' : 'explorer.exe', [], { detached: true, stdio: 'ignore' });
    p.on('error', () => {}); p.unref();
    for (let i = 0; i < 20 && !(await trayPresent()); i++) await sleep(400);
  } finally {
    if (ours) await reg(['add', WL, '/v', 'Shell', '/t', 'REG_SZ', '/d', s, '/f']);
  }
  return true;
}
// Volver al modo consola desde el escritorio (Playnido abierto otra vez): el escritorio fuera, como al encender
async function closeDesktop() {
  if (!(await explorerRunning())) return false;
  await new Promise(r => execFile('taskkill.exe', ['/IM', 'explorer.exe', '/F'], { windowsHide: true }, () => r()));
  return true;
}
module.exports = { mode, setMode, isShell, openDesktop, closeDesktop, explorerRunning };
