// Oculta la barra de tareas de Windows mientras se usa Playnido en pantalla completa.
// Un proceso auxiliar de PowerShell recibe por su entrada lo que tiene que hacer:
//  - hide: Playnido delante. La barra se oculta y se vigila: Windows a veces la vuelve a enseñar por su cuenta (una notificación,
//    un cambio de pantalla, Explorer que se reinicia…) y, si no se vigilara, se quedaría a la vista encima de Playnido.
//  - away: Playnido ha perdido el foco pero sigue en pantalla completa. La barra solo sale si de verdad hay delante otra ventana
//    (el menú Inicio, otro programa, un juego…); si el foco se lo ha llevado una ventana invisible o el escritorio, Playnido
//    sigue tapándolo todo y la barra se queda oculta.
//  - guard: como away, con Playnido sin nada en marcha (ni abriendo un juego, ni jugando, ni con la consola): si el foco se lo ha
//    llevado una ventana invisible de otro programa (la consola precargada al arrancar, Steam en segundo plano…), Playnido lo
//    recupera solo. Si no, el mando no hacía nada hasta tocar el teclado o el ratón.
//  - show: la barra a la vista (Playnido minimizado, en ventana o en modo escritorio).
//  Y «hwnd <n>»: la ventana de Playnido, la que se pone delante al recuperar el foco.
// Si Playnido se cierra o se cuelga, la entrada del auxiliar se cierra y vuelve a mostrar la barra antes de terminar.
// Cada cambio queda en taskbar.log (carpeta de datos de Playnido) con la ventana que había delante: si la barra sale cuando no
// debe, ahí se ve quién la ha sacado.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const nx = require('./nxhelper');

const CS = `
using System; using System.Text; using System.Threading; using System.Collections.Generic;
using System.Collections.Concurrent; using System.Runtime.InteropServices;
public static class NexoTB {
  [DllImport("user32.dll")] static extern IntPtr FindWindow(string c, string w);
  [DllImport("user32.dll")] static extern IntPtr FindWindowEx(IntPtr p, IntPtr a, string c, string w);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int n);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RC r);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint f);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MONINFO i);
  public struct MONINFO { public int size; public RC mon, work; public uint flags; }
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int s);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint a, bool i, uint pid);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, int f, StringBuilder s, ref int n);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] static extern uint SendInput(uint n, INPUT[] i, int size);
  public struct RC { public int L, T, R, B; }
  public struct MOUSEINPUT { public int dx, dy; public uint data, flags, time; public IntPtr extra; }
  public struct INPUT { public uint type; public MOUSEINPUT mi; }

  static string logPath = Environment.GetEnvironmentVariable("NEXO_TB_LOG");
  static void Log(string s) {
    if (string.IsNullOrEmpty(logPath)) return;
    try { System.IO.File.AppendAllText(logPath, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff") + "  " + s + "\\r\\n"); } catch {}
  }
  // (qué ventana es: programa, clase, título, tamaño y si es invisible, minimizada, oculta o fuera de las pantallas)
  static string Desc(IntPtr h) {
    if (h == IntPtr.Zero) return "(ninguna)";
    uint pid; GetWindowThreadProcessId(h, out pid);
    string exe = "?"; IntPtr p = OpenProcess(0x1000, false, pid);
    if (p != IntPtr.Zero) { var b = new StringBuilder(1024); int n = 1024; if (QueryFullProcessImageName(p, 0, b, ref n)) exe = System.IO.Path.GetFileName(b.ToString()); CloseHandle(p); }
    var c = new StringBuilder(128); GetClassName(h, c, 128);
    var t = new StringBuilder(128); GetWindowText(h, t, 128);
    RC r; GetWindowRect(h, out r);
    int cl; if (DwmGetWindowAttribute(h, 14, out cl, 4) != 0) cl = 0;
    return exe + " pid " + pid + " [" + c + "] '" + t + "' " + (r.R - r.L) + "x" + (r.B - r.T) + " en " + r.L + "," + r.T
      + (IsWindowVisible(h) ? "" : " invisible") + (IsIconic(h) ? " minimizada" : "") + (cl != 0 ? " oculta" : "") + (MonitorFromWindow(h, 0) == IntPtr.Zero ? " fuera-de-pantalla" : "");
  }

  static List<IntPtr> Bars() {
    var o = new List<IntPtr>();
    IntPtr h = FindWindow("Shell_TrayWnd", null); if (h != IntPtr.Zero) o.Add(h);
    h = IntPtr.Zero;
    while ((h = FindWindowEx(IntPtr.Zero, h, "Shell_SecondaryTrayWnd", null)) != IntPtr.Zero) o.Add(h);
    return o;
  }
  // (solo se toca la que no esté ya como se pide: la vigilancia lo llama a menudo y Explorer no tiene que hacer nada)
  public static bool Set(bool show) {
    bool ch = false;
    foreach (var h in Bars()) if (IsWindowVisible(h) != show) { ShowWindow(h, show ? 5 : 0); ch = true; }
    return ch;
  }
  // ¿Hay delante una ventana de verdad de otro programa? (no una invisible, minimizada, fuera de la pantalla o el escritorio)
  // 0: no (nada, una invisible, el escritorio…) · 1: sí · 2: sí, pero tapando toda su pantalla -un juego, un vídeo, una app que Playnido ha
  // puesto así en modo consola-: es de verdad (no se le quita el foco), pero la barra no hace falta, como hace Windows con la pantalla completa
  public static int InFront(uint me) {
    IntPtr h = GetForegroundWindow();
    if (h == IntPtr.Zero || !IsWindowVisible(h) || IsIconic(h)) return 0;
    uint pid; GetWindowThreadProcessId(h, out pid);
    if (pid == me) return 0;
    int cloaked; if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return 0;
    IntPtr mh = MonitorFromWindow(h, 0);
    if (mh == IntPtr.Zero) return 0;
    RC r; if (!GetWindowRect(h, out r) || r.R - r.L < 40 || r.B - r.T < 40) return 0;
    var sb = new StringBuilder(64); GetClassName(h, sb, 64); string k = sb.ToString();
    if (k == "Progman" || k == "WorkerW") return 0;
    var mi = new MONINFO(); mi.size = Marshal.SizeOf(typeof(MONINFO));
    return GetMonitorInfo(mh, ref mi) && r.L <= mi.mon.L && r.T <= mi.mon.T && r.R >= mi.mon.R && r.B >= mi.mon.B ? 2 : 1;
  }
  static uint PidOf(IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); return p; }
  static IntPtr win = IntPtr.Zero;   // la ventana de Playnido («hwnd <n>»)
  // Poner Playnido delante desde aquí, de fondo: Windows no lo deja sin más. Una entrada vacía del ratón (ni mueve ni pulsa nada)
  // hace que lo permita; si aun así no, una pulsación de Alt (lo mismo que hace pad.exe con el botón central).
  static bool Front() {
    if (win == IntPtr.Zero || !IsWindow(win) || !IsWindowVisible(win) || IsIconic(win)) return false;
    BringWindowToTop(win);
    if (SetForegroundWindow(win) && GetForegroundWindow() == win) return true;
    SendInput(1, new INPUT[1], Marshal.SizeOf(typeof(INPUT)));
    if (SetForegroundWindow(win) && GetForegroundWindow() == win) return true;
    keybd_event(0x12, 0, 0, (UIntPtr)0x504E4431u); keybd_event(0xE8, 0, 0, (UIntPtr)0x504E4431u); keybd_event(0xE8, 0, 2, (UIntPtr)0x504E4431u); keybd_event(0x12, 0, 2, (UIntPtr)0x504E4431u);
    SetForegroundWindow(win);
    return GetForegroundWindow() == win;
  }
  public static void Run(uint me) {
    var q = new BlockingCollection<string>();
    var rd = new Thread(() => { try { string l; while ((l = Console.In.ReadLine()) != null) q.Add(l.Trim()); } catch {} q.CompleteAdding(); });
    rd.IsBackground = true; rd.Start();
    string mode = ""; IntPtr lastFg = IntPtr.Zero;
    // (guard: qué ventana se ha llevado el foco y desde cuándo, y los intentos de recuperarlo, para no pelearse con nadie)
    var clock = System.Diagnostics.Stopwatch.StartNew();
    IntPtr stolenBy = IntPtr.Zero; long stolenAt = 0, pauseUntil = 0; var tries = new List<long>();
    Log("--- en marcha (Playnido pid " + me + ")");
    try {
      while (true) {
        string l; bool cmd = false;
        if (q.TryTake(out l, mode == "hide" || mode == "away" || mode == "guard" ? 150 : -1)) {
          string w = l.Split(' ')[0];
          if (w == "hwnd") { long n; if (long.TryParse(l.Substring(4).Trim(), out n)) win = new IntPtr(n); continue; }
          if (w != "hide" && w != "away" && w != "guard" && w != "show") continue;
          mode = w; cmd = true;
          Log("modo " + l + " · delante: " + Desc(GetForegroundWindow()));
        } else if (q.IsCompleted) break;
        IntPtr f = GetForegroundWindow();
        if (mode == "show") { if (cmd) Set(true); }
        else if (mode == "hide") { if (Set(false) && !cmd) Log("Windows ha vuelto a enseñar la barra: se oculta otra vez · delante: " + Desc(f)); }
        else {
          int fr = InFront(me); bool other = fr == 1;
          if (Set(other)) Log((other ? "SALE la barra" : "se oculta la barra") + " · delante: " + Desc(f) + (fr == 2 ? " (tapa su pantalla)" : ""));
          else if (f != lastFg && !cmd) Log("delante: " + Desc(f) + (fr == 1 ? " (otra ventana)" : fr == 2 ? " (otra ventana, tapando su pantalla)" : " (no cuenta)"));
          // guard: el foco en una ventana que no cuenta de otro programa (con una de Playnido delante, como la tienda, nada). Si sigue así
          // medio segundo (lo que tarda en verse, p. ej., el menú Inicio: hasta entonces no cuenta), Playnido lo recupera; como mucho
          // 8 veces en 20 s: si se lo siguen llevando, se deja medio minuto.
          // (10-12-2026, el usuario: «al cerrar una app tipo Netflix y volver al launcher no se mueve nada con el mando») también una ventana
          // invisible del propio Playnido: el menú rápido recién escondido se quedaba con el foco y Playnido, delante, sin él
          long now = clock.ElapsedMilliseconds;
          if (mode == "guard" && fr == 0 && f != IntPtr.Zero && f != win && win != IntPtr.Zero && (PidOf(f) != me || !IsWindowVisible(f))) {
            if (f != stolenBy) { stolenBy = f; stolenAt = now; }
            else if (now - stolenAt >= 500 && now >= pauseUntil) {
              tries.RemoveAll(t => now - t > 20000);
              if (tries.Count >= 8) { pauseUntil = now + 30000; tries.Clear(); Log("se siguen llevando el foco: medio minuto sin recuperarlo · delante: " + Desc(f)); }
              else { tries.Add(now); bool ok = Front(); Log((ok ? "Playnido recupera el foco" : "Windows no deja recuperar el foco") + " · lo tenía: " + Desc(f)); stolenAt = now; }
            }
          } else stolenBy = IntPtr.Zero;
        }
        lastFg = f;
      }
    } finally { Set(true); Log("--- fin (barra a la vista)"); }
  }
}`;

const SCRIPT = `Add-Type -TypeDefinition @'
${CS}
'@
[NexoTB]::Run(${process.pid})`;

let proc = null, state = null, hwnd = null;

function logFile() {
  try {
    const f = path.join(require('electron').app.getPath('userData'), 'taskbar.log');
    // (que no crezca sin fin: pasado medio mega se queda lo último)
    if (fs.existsSync(f) && fs.statSync(f).size > 512 * 1024) { const b = fs.readFileSync(f); fs.writeFileSync(f, b.subarray(b.length - 128 * 1024)); }
    return f;
  } catch { return ''; }
}
function start() {
  if (proc) return;
  // (nxhelper.exe: el mismo C# sin PowerShell, ~60 MB menos; si no está, PowerShell)
  const exe = nx.exe(), opts = { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'], env: { ...process.env, NEXO_TB_LOG: logFile() } };
  proc = exe ? spawn(exe, ['tb', String(process.pid)], opts) : spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')], opts);
  proc.on('exit', () => { proc = null; state = null; });
  proc.on('error', () => { proc = null; if (exe) nx.broke(); });
  proc.stdin.on('error', () => {});
  if (hwnd) try { proc.stdin.write('hwnd ' + hwnd + '\n'); } catch {}
}
// La ventana de Playnido (la que se pone delante en guard)
function setWin(h) {
  hwnd = String(h);
  if (proc && !proc.stdin.writableEnded) try { proc.stdin.write('hwnd ' + hwnd + '\n'); } catch {}
}
function set(mode, why) {
  if (!proc) start();
  if (!proc || state === mode || proc.stdin.writableEnded) return;
  state = mode;
  try { proc.stdin.write(mode + (why ? ' (' + why + ')' : '') + '\n'); } catch {}
}
function stop() {
  if (!proc || proc.stdin.writableEnded) return;
  try { proc.stdin.write('show\n'); proc.stdin.end(); } catch {}
}

// away(true): guard (Playnido sin nada en marcha: si una ventana invisible le quita el foco, lo recupera)
module.exports = { hide: () => set('hide'), away: guard => set(guard ? 'guard' : 'away'), show: why => set('show', why), setWin, stop, CS };
