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
  [DllImport("user32.dll")] static extern bool SystemParametersInfo(uint a, uint b, ref MINMET c, uint d);
  public struct MINMET { public int size, width, hgap, vgap, arrange; }
  delegate bool EnumP(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumP f, IntPtr l);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int hh, uint f);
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
  // ---------- las ventanas minimizadas, fuera de la vista ----------
  // (11-12-2026, el usuario: «me ha vuelto a pasar lo de que se abra Fan Control en pequeño y luego aparece abajo a la izquierda en la
  // esquina en minimizado») Windows deja una ventana minimizada como una barrita abajo a la izquierda cuando no tiene botón en la barra de
  // tareas (Fan Control al irse a la bandeja, las de herramientas, las de un programa con «no salir en la barra») aunque Explorer pida
  // esconderlas; y sin Explorer (Playnido como interfaz de Windows) pasa con todas. Mientras la barra la lleva Playnido (hide / away /
  // guard): Windows esconde las minimizadas (SPI_SETMINIMIZEDMETRICS con ARW_HIDE; solo para esta sesión, se deja como estaba al volver
  // a «show», al acabar y, si quedó puesto por un cierre de golpe, al arrancar) y las que aun así se quedan a la vista se llevan fuera de
  // la pantalla, donde Windows deja las demás (al restaurarlas vuelven a su sitio de siempre)
  static string minFile = Environment.GetEnvironmentVariable("NEXO_TB_MINFILE");
  static bool minOn;
  static MINMET MinGet() { var m = new MINMET(); m.size = Marshal.SizeOf(typeof(MINMET)); SystemParametersInfo(0x002B, (uint)m.size, ref m, 0); return m; }
  static void MinHide(bool on) {
    try {
      if (on) {
        if (minOn) return;
        minOn = true;
        var m = MinGet();
        if ((m.arrange & 8) != 0) return;   // (ya las esconde: Explorer lo pone al arrancar)
        if (!string.IsNullOrEmpty(minFile) && !System.IO.File.Exists(minFile)) System.IO.File.WriteAllText(minFile, m.arrange.ToString());
        int was = m.arrange; m.arrange = m.arrange | 8;
        if (SystemParametersInfo(0x002C, (uint)m.size, ref m, 0)) Log("ventanas minimizadas: escondidas mientras dura el modo consola (antes " + was + ")");
      } else {
        minOn = false;
        if (string.IsNullOrEmpty(minFile) || !System.IO.File.Exists(minFile)) return;
        int v;
        if (int.TryParse(System.IO.File.ReadAllText(minFile).Trim(), out v)) { var m = MinGet(); m.arrange = v; SystemParametersInfo(0x002C, (uint)m.size, ref m, 0); Log("ventanas minimizadas: como estaban (" + v + ")"); }
        System.IO.File.Delete(minFile);
      }
    } catch {}
  }
  // (solo las que siguen así medio segundo después: una que se está restaurando -un juego que vuelve- no se toca)
  static Dictionary<IntPtr, int> barSeen = new Dictionary<IntPtr, int>();
  static HashSet<IntPtr> barLogged = new HashSet<IntPtr>();
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  // (con las coordenadas de verdad -por monitor-: si no, con la escala de Windows, las de fuera de la pantalla no parecían estarlo)
  static void MinSweep() {
    IntPtr old = IntPtr.Zero; try { old = SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch {}
    try { MinSweep2(); } finally { if (old != IntPtr.Zero) try { SetThreadDpiAwarenessContext(old); } catch {} }
  }
  static void MinSweep2() {
    var l = new List<IntPtr>();
    EnumWindows((h, p) => { if (IsWindowVisible(h) && IsIconic(h)) l.Add(h); return true; }, IntPtr.Zero);
    var now = new Dictionary<IntPtr, int>();
    foreach (IntPtr h in l) {
      // (las escondidas por Windows están en -32000; con la escala de Windows se leen como -10667 o así. Las barritas de los programas sin
      // escala -Fan Control- se leen mal -en píxeles de verdad, o multiplicadas-: por eso no se mira en qué pantalla caen, solo que no estén ahí)
      RC r; if (!GetWindowRect(h, out r) || r.L <= -10000 || r.T <= -10000) continue;
      int ck; if (DwmGetWindowAttribute(h, 14, out ck, 4) == 0 && ck != 0) continue;
      int n; barSeen.TryGetValue(h, out n); n++; now[h] = n;
      if (n < 2) continue;
      string d = Desc(h);
      if (!IsIconic(h)) continue;
      bool ok = SetWindowPos(h, IntPtr.Zero, -32000, -32000, 0, 0, 0x0001 | 0x0004 | 0x0010 | 0x0200);   // NOSIZE | NOZORDER | NOACTIVATE | NOOWNERZORDER
      RC r2; GetWindowRect(h, out r2);
      // (se ha restaurado justo entre medias: a su sitio)
      if (!IsIconic(h) && r2.L <= -10000) SetWindowPos(h, IntPtr.Zero, r.L, r.T, 0, 0, 0x0001 | 0x0004 | 0x0010 | 0x0200);
      if (barLogged.Count > 300) barLogged.Clear();
      if (barLogged.Add(h)) Log("minimizada a la vista (abajo a la izquierda): " + (ok && r2.L <= -10000 ? "fuera de la pantalla" : "Windows no deja moverla (¿va como administrador?)") + " · " + d);
    }
    barSeen = now;
  }
  // ---------- el cursor de Windows, al cerrarse Playnido ----------
  // (12-12-2026, el usuario: «he cerrado el launcher y sigue apareciendo el círculo azul en el cursor») lo devuelve pad.exe al cerrarse; si
  // no llega a hacerlo (se ha cerrado de golpe), su marca -cursor-azul.txt- sigue ahí: se devuelve desde aquí, que se acaba después. Si la
  // marca cambia es que Playnido se ha vuelto a abrir: es cosa suya
  [DllImport("user32.dll", EntryPoint = "SystemParametersInfo")] static extern bool SpiPlain(uint a, uint b, IntPtr c, uint d);
  static void CursorBack() {
    try {
      string f = Environment.GetEnvironmentVariable("NEXO_TB_CURSOR");
      if (string.IsNullOrEmpty(f) || !System.IO.File.Exists(f)) return;
      string was = System.IO.File.ReadAllText(f);
      for (int i = 0; i < 32; i++) { Thread.Sleep(250); if (!System.IO.File.Exists(f)) return; }
      if (System.IO.File.ReadAllText(f) != was) return;
      SpiPlain(0x0057, 0, IntPtr.Zero, 0);
      System.IO.File.Delete(f);
      Log("el cursor azul se había quedado puesto (pad.exe no ha acabado bien): el de siempre");
    } catch {}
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
    MinHide(false);   // (si quedó puesto de una vez que se cerró de golpe)
    long sweepAt = 0;
    try {
      while (true) {
        string l; bool cmd = false;
        if (q.TryTake(out l, mode == "hide" || mode == "away" || mode == "guard" ? 150 : -1)) {
          string w = l.Split(' ')[0];
          if (w == "hwnd") { long n; if (long.TryParse(l.Substring(4).Trim(), out n)) win = new IntPtr(n); continue; }
          if (w != "hide" && w != "away" && w != "guard" && w != "show") continue;
          mode = w; cmd = true;
          Log("modo " + l + " · delante: " + Desc(GetForegroundWindow()));
          MinHide(w != "show");
        } else if (q.IsCompleted) break;
        if (mode != "show" && clock.ElapsedMilliseconds - sweepAt >= 500) { sweepAt = clock.ElapsedMilliseconds; try { MinSweep(); } catch {} }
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
    } finally { Set(true); MinHide(false); Log("--- fin (barra a la vista)"); CursorBack(); }
  }
}`;

const SCRIPT = `Add-Type -TypeDefinition @'
${CS}
'@
[NexoTB]::Run(${process.pid})`;

let proc = null, state = null, hwnd = null, logAt = 0;

function logFile() {
  try {
    const f = path.join(require('electron').app.getPath('userData'), 'taskbar.log'); logAt = Date.now();
    // (que no crezca sin fin: pasado medio mega se queda lo último. Al abrir el ayudante y, con Playnido semanas sin cerrarse, cada hora: set)
    if (fs.existsSync(f) && fs.statSync(f).size > 512 * 1024) { const b = fs.readFileSync(f); fs.writeFileSync(f, b.subarray(b.length - 128 * 1024)); }
    return f;
  } catch { return ''; }
}
function start() {
  if (proc) return;
  // (nxhelper.exe: el mismo C# sin PowerShell, ~60 MB menos; si no está, PowerShell)
  // (NEXO_TB_MINFILE: cómo dejaba Windows las ventanas minimizadas antes del modo consola, por si Playnido se cierra de golpe)
  // (NEXO_TB_CURSOR: la marca del cursor azul de pad.exe; ver CursorBack)
  let minFile = '', cur = ''; try { const d = require('electron').app.getPath('userData'); minFile = path.join(d, 'minimizadas.txt'); cur = path.join(d, 'cursor-azul.txt'); } catch {}
  const exe = nx.exe(), opts = { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'], env: { ...process.env, NEXO_TB_LOG: logFile(), NEXO_TB_MINFILE: minFile, NEXO_TB_CURSOR: cur } };
  // (12-12-2026: si Windows o el antivirus no dejan abrirlo, o se cierra con un fallo nada más abrirse, con PowerShell. Y, abierto otra vez por
  // lo que sea, se le dice el modo de nuevo: tras no poder abrirse se daba por dicho y la barra de tareas se quedaba a la vista)
  let p = null; const t0 = Date.now();
  try { p = exe ? spawn(exe, ['tb', String(process.pid)], opts) : spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')], opts); }
  catch (e) { if (exe && nx.broke(e)) start(); return; }
  proc = p; state = null;
  const fuera = (mal, e) => { if (proc !== p) return; proc = null; state = null; if (exe && mal) nx.broke(e); };
  p.on('exit', code => fuera(code && Date.now() - t0 < 3000));
  p.on('error', e => fuera(true, e));
  proc.stdin.on('error', () => {});
  if (hwnd) try { proc.stdin.write('hwnd ' + hwnd + '\n'); } catch {}
}
// La ventana de Playnido (la que se pone delante en guard)
function setWin(h) {
  hwnd = String(h);
  if (proc && !proc.stdin.writableEnded) try { proc.stdin.write('hwnd ' + hwnd + '\n'); } catch {}
}
function set(mode, why) {
  if (proc && Date.now() - logAt > 3600e3) logFile();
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
