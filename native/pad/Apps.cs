// Apps.cs - pad.exe: el mando en las apps que abre Playnido (Spotify, Discord, Netflix / Prime Video / Max… en una ventana de Edge) y
// qué programas están sonando (para cerrar las apps que no se usan y no gastar RAM).
//
//  AppMode: con una de esas ventanas delante (y Playnido en modo consola: «appmode 1»), el mando hace de ratón y teclado:
//    stick izquierdo = ratón · stick derecho = rueda · A = clic · B = Esc (atrás) · X = espacio (pausa) · Y = teclado en pantalla
//    cruceta = flechas · LB / RB = Mayús+Tab / Tab · LT / RT = atrás / adelante (Alt+← / Alt+→) · Menú = Intro · Vista = clic derecho
//    R3 = pantalla completa (F11)
//    Playnido dice qué ventanas son: «appnames spotify,discord» (por programa) y «apphwnd +<hwnd>» / «apphwnd -<hwnd>» (ventanas sueltas:
//    las de Edge en modo app, que comparten programa con el Edge normal). «apptv +<hwnd>»: una de esas, de una web para teles (YouTube
//    con la mejora de imagen): se maneja como una tele, A = Intro (elegir) en vez de clic.
//  Audio: «audio» → «audio <pid>,<pid>…»: los programas con sonido activo ahora mismo (sesiones de sonido de Windows, todas las salidas).
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using ConsoleEnhancer;

namespace Playnido {
// La marca de las teclas y clics que pone Playnido (pad.exe y su ayudante de ventanas): así se distinguen de los de Joyxoff
static class Inj {
  public static readonly UIntPtr Mark = new UIntPtr(0x504E4431u);
  public static readonly IntPtr MarkPtr = new IntPtr(0x504E4431);
}

// (10-12-2026, revisión de fallos) el nombre del programa de un número de proceso. Antes cada sitio lo guardaba para siempre (hasta 200-400
// números) y Windows reutiliza los números -con la consola abierta Playnido lanza tasklist cada segundo: rotan deprisa-: una ventana nueva con
// el número de un programa ya cerrado salía con el nombre de aquel (un toque podía no abrir el menú de la consola o abrirlo encima del Remote
// Play, y la mejora de imagen podía no encontrar la ventana nueva de la consola). Ahora se le pregunta a Windows por ese número
// (QueryFullProcessImageName, barato) y se guarda solo 2 s; «cemode» y «webtop» lo vacían
static class ProcNames {
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint a, bool inh, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, int flags, StringBuilder s, ref int n);
  struct E { public string N; public int T; }
  static readonly Dictionary<uint, E> cache = new Dictionary<uint, E>();
  // El nombre sin «.exe» (como Process.ProcessName); "" si no se sabe
  public static string Of(uint pid) {
    int now = Environment.TickCount;
    lock (cache) { E e; if (cache.TryGetValue(pid, out e) && unchecked(now - e.T) < 2000) return e.N; }
    string n = Ask(pid);
    lock (cache) { if (cache.Count > 300) cache.Clear(); cache[pid] = new E { N = n, T = now }; }
    return n;
  }
  public static void Clear() { lock (cache) cache.Clear(); }
  static string Ask(uint pid) {
    IntPtr h = pid > 4 ? OpenProcess(0x1000, false, pid) : IntPtr.Zero;   // PROCESS_QUERY_LIMITED_INFORMATION
    if (h != IntPtr.Zero) {
      try { var sb = new StringBuilder(1024); int n = sb.Capacity; if (QueryFullProcessImageName(h, 0, sb, ref n) && n > 0) return System.IO.Path.GetFileNameWithoutExtension(sb.ToString(0, n)); }
      catch { } finally { CloseHandle(h); }
    }
    try { return System.Diagnostics.Process.GetProcessById((int)pid).ProcessName; } catch { return ""; }
  }
}

// (el usuario: "al mover una vez hacia abajo o arriba se mueve dos seguidos en YouTube") Joyxoff (convierte el mando en ratón y teclado)
// también actuaba en las apps de Playnido: cada botón iba dos veces (el de Joyxoff y el de Playnido) y su Ⓐ hacía clic encima de la imagen
// de la consola. Con una app de Playnido delante, las teclas y los clics que pone otro programa (no un teclado o ratón de verdad, ni los
// de Playnido, que llevan su marca) no llegan. Como hace la consola con la imagen delante (mando_bloquear_joyxoff)
static class NoJoy {
  delegate IntPtr HookProc(int code, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern IntPtr SetWindowsHookEx(int id, HookProc fn, IntPtr mod, uint thread);
  [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr h, int code, IntPtr w, IntPtr l);
  [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string n);
  [StructLayout(LayoutKind.Sequential)] struct KB { public uint vk, scan, flags, time; public UIntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct MS { public int x, y; public uint data, flags, time; public UIntPtr extra; }
  static HookProc kp, mp; static IntPtr kh, mh;
  public static Action<string> Log = s => { };
  public static Action<string> Say = s => { };
  // (13-12-2026, el usuario: «que se pueda dar a subir volumen con el teclado como siempre») con Playnido como interfaz de Windows no hay
  // explorador, que es quien hace caso de las teclas de volumen: las hace pad.exe (Core Audio) y Playnido enseña el volumen (volkey)
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string cls, string title);
  static DateTime shellAt = DateTime.MinValue; static bool shellUp = true;
  static bool ShellUp() { if ((DateTime.UtcNow - shellAt).TotalSeconds > 5) { shellAt = DateTime.UtcNow; shellUp = FindWindow("Shell_TrayWnd", null) != IntPtr.Zero; } return shellUp; }
  static bool VolKey(KB k, int msg) {
    if (k.vk < 0xAD || k.vk > 0xAF || k.extra == Inj.Mark || ShellUp()) return false;
    if (msg == 0x100 || msg == 0x104) {
      string a = k.vk == 0xAD ? "mute t" : k.vk == 0xAF ? "step 2" : "step -2";
      new Thread(() => { try { Say("volkey " + Audio.Volume(a)); } catch { } }) { IsBackground = true }.Start();
    }
    return true;
  }
  static int swallowed; static DateTime lastLog = DateTime.MinValue;
  public static void Start() {
    var th = new Thread(() => {
      kp = Kb; mp = Ms;
      IntPtr mod = GetModuleHandle(null);
      kh = SetWindowsHookEx(13, kp, mod, 0);   // WH_KEYBOARD_LL
      mh = SetWindowsHookEx(14, mp, mod, 0);   // WH_MOUSE_LL
      Application.Run();
    }) { IsBackground = true, Name = "nojoy" };
    th.SetApartmentState(ApartmentState.STA); th.Start();
  }
  static bool On { get { return AppMode.Active || WebTop.AppFg; } }   // (con el mando manejando la app -como ratón o sin él- y con la mejora de imagen: YouTube dentro de Playnido)
  static void Count() {
    swallowed++;
    if ((DateTime.UtcNow - lastLog).TotalSeconds > 30) { lastLog = DateTime.UtcNow; Log("app delante: teclas o clics de otro programa (Joyxoff) bloqueados (" + swallowed + ")"); swallowed = 0; }
  }
  // (el usuario: «bloquea la tecla F11 y en general poder hacer pequeñas las ventanas con el teclado») en modo consola, las teclas
  // que sacan una ventana de pantalla completa o la encogen no hacen nada: F11, Win+↓ / ← / → / M / D / Inicio y Alt+Espacio.
  // Las que pone Playnido (con su marca: pantalla completa de las apps) sí pasan.
  public static volatile bool NoShrink;
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  static bool Down(int vk) { return (GetAsyncKeyState(vk) & 0x8000) != 0; }
  static bool Shrink(KB k, int msg) {
    if (msg != 0x100 && msg != 0x104 && msg != 0x101 && msg != 0x105) return false;   // (pulsar y soltar)
    if (k.extra == Inj.Mark) return false;
    uint vk = k.vk;
    if (vk == 0x7A) return true;   // F11
    bool win = Down(0x5B) || Down(0x5C);
    if (win && (vk == 0x28 || vk == 0x25 || vk == 0x27 || vk == 0x4D || vk == 0x44 || vk == 0x24)) {
      // (una tecla «tonta» para que al soltar Win no se abra el menú Inicio)
      if (msg == 0x100 || msg == 0x104) keybd_event(0xE8, 0, 0, Inj.Mark); keybd_event(0xE8, 0, 2, Inj.Mark);
      return true;
    }
    if (vk == 0x20 && ((k.flags & 0x20) != 0 || Down(0x12))) return true;   // Alt+Espacio (el menú de la ventana: Minimizar, Tamaño…)
    return false;
  }
  static IntPtr Kb(int code, IntPtr w, IntPtr l) {
    // (11-12-2026) Alt+F4 con el escritorio delante no llega -saldría «Apagar Windows»- y, tras cerrar una app, Playnido delante (Consola.cs)
    if (code >= 0 && AltF4.On) { var k0 = (KB)Marshal.PtrToStructure(l, typeof(KB)); try { if (AltF4.OnKey(k0.vk, k0.flags, w.ToInt32(), k0.extra == Inj.Mark)) return new IntPtr(1); } catch { } }
    if (code >= 0) { try { if (VolKey((KB)Marshal.PtrToStructure(l, typeof(KB)), w.ToInt32())) return new IntPtr(1); } catch { } }
    if (code >= 0 && NoShrink && Shrink((KB)Marshal.PtrToStructure(l, typeof(KB)), w.ToInt32())) return new IntPtr(1);
    if (code >= 0 && On) {
      var k = (KB)Marshal.PtrToStructure(l, typeof(KB));
      // (13-12-2026, el usuario: «que se pueda subir el volumen con el teclado como siempre») las teclas de volumen y multimedia de muchos teclados
      // y portátiles las manda su programa (Logitech, Razer, las teclas Fn), así que llegan como «inyectadas»: esas pasan siempre
      bool media = k.vk >= 0xAD && k.vk <= 0xB3;
      if (!media && (k.flags & 0x10) != 0 && k.extra != Inj.Mark) { Count(); return new IntPtr(1); }   // LLKHF_INJECTED y sin la marca
    }
    return CallNextHookEx(kh, code, w, l);
  }
  static IntPtr Ms(int code, IntPtr w, IntPtr l) {
    if (code >= 0 && On) {
      var m = (MS)Marshal.PtrToStructure(l, typeof(MS));
      if ((m.flags & 0x1) != 0 && m.extra != Inj.Mark && w.ToInt32() != 0x200) { Count(); return new IntPtr(1); }   // LLMHF_INJECTED (clics y rueda; moverlo, sí)
    }
    return CallNextHookEx(mh, code, w, l);
  }
}

static class AppMode {
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint flags);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] static extern void mouse_event(uint f, int x, int y, int d, UIntPtr e);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out Pt p);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RC r);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  delegate bool MonEnum(IntPtr m, IntPtr dc, ref RC r, IntPtr d);
  [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, MonEnum f, IntPtr d);
  [StructLayout(LayoutKind.Sequential)] struct Pt { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] struct RC { public int L, T, R, B; }

  // «appmode 1»: el mando hace de ratón en las apps. «appmode 0» (Ajustes › Mando como ratón: No): sin ratón, un recuadro que se mueve
  // por los botones de la app con la cruceta (Nav.cs). (el usuario: «en Spotify con 2 o más monitores y en Discord el modo no ratón no
  // funciona, no deja mover nada») antes, con «No», el mando no hacía nada en las apps.
  public static volatile bool Enabled;
  // «uimode 1»: Playnido en modo consola: el mando maneja la app en cuanto se pone delante. En modo escritorio (como un launcher más),
  // solo cuando se toca el mando con la app delante: con el teclado y el ratón la app va como siempre (sin pista ni cursor apartado)
  public static volatile bool ConsoleUi = true;
  // (el usuario: «al abrir apps con el mando en el menú rápido sigue yendo con el ratón en vez de ir con el mando») con el menú rápido
  // abierto encima de una app, el mando es del menú, aunque Windows no le haya dado el foco: aquí nada («qcopen 1/0»; 10 min como mucho)
  public static DateTime QcUntil = DateTime.MinValue;
  public static bool QcOpen { get { return DateTime.UtcNow < QcUntil; } }
  public static Action<string> Log = s => { };
  static readonly object sync = new object();
  static readonly HashSet<string> names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
  static readonly HashSet<long> hwnds = new HashSet<long>();
  static readonly HashSet<long> tvs = new HashSet<long>();
  // («appown +<hwnd>»: una ventana de Playnido con una app dentro -Discord-: sin ratón, el mando lo lleva su página -browserpad.js-)
  static readonly HashSet<long> owns = new HashSet<long>();
  // (12-12-2026, el usuario: «al dar a desinstalar se abre bien lo de desinstalar pero no se puede dar con el mando») «appdlg +<hwnd>»: un
  // diálogo de otro programa que se contesta con el teclado (el de desinstalar o instalar de Steam): A = Intro, B = Esc, arriba / abajo =
  // flechas, sin ratón ni recuadro (FeedDlg). Antes lo hacía la ventana de Playnido leyendo el
  // mando, pero con otra ventana delante Chromium no recibe el mando (Windows.Gaming.Input solo da el mando a la ventana activa): aquí sí
  static readonly HashSet<long> dlgs = new HashSet<long>();

  public static void SetNames(string csv) {
    lock (sync) { names.Clear(); foreach (string n in (csv ?? "").Split(',')) { string t = n.Trim(); if (t.Length > 0) names.Add(t); } }
  }
  public static void Hwnd(string arg) {
    if (string.IsNullOrEmpty(arg)) return;
    long h; bool add = arg[0] != '-';
    if (!long.TryParse(arg.TrimStart('+', '-'), out h)) return;
    lock (sync) { if (add) hwnds.Add(h); else { hwnds.Remove(h); tvs.Remove(h); owns.Remove(h); dlgs.Remove(h); chats.Remove(h); webs.Remove(h); } }
  }
  public static void Dlg(string arg) {
    Hwnd(arg);
    long h; if (!string.IsNullOrEmpty(arg) && arg[0] != '-' && long.TryParse(arg.TrimStart('+'), out h)) lock (sync) dlgs.Add(h);
  }
  // (12-12-2026, el usuario: «haz que si doy al botón B se cierre el chat de Steam si abro») «appchat +<hwnd>»: el chat de Steam abierto desde
  // Playnido. Esc ahí no hace nada: B cierra la ventana (como su X) y se vuelve a Playnido («chatb <hwnd>», main.js). Con un menú suyo abierto
  // encima, B es Esc y solo cierra el menú; con el teclado en pantalla, B cierra primero el teclado (Osk.On)
  static readonly HashSet<long> chats = new HashSet<long>();
  public static void Chat(string arg) {
    Hwnd(arg);
    long h; if (!string.IsNullOrEmpty(arg) && arg[0] != '-' && long.TryParse(arg.TrimStart('+'), out h)) lock (sync) chats.Add(h);
  }
  // (12-12-2026, el usuario: «si doy al B en key4games déjame salir de la web») «appweb +<hwnd>»: la ventana de Chrome / Edge de una tienda abierta
  // desde Playnido (Key4Games, AllYouPlay: lib/apps.js openWeb). Esc ahí no hace nada: B la cierra, como el chat de Steam, y se vuelve a
  // Playnido («webb <hwnd>», main.js). Solo en modo consola (en escritorio la ventana es tuya: B sigue siendo Esc)
  static readonly HashSet<long> webs = new HashSet<long>();
  public static void Web(string arg) {
    Hwnd(arg);
    long h; if (!string.IsNullOrEmpty(arg) && arg[0] != '-' && long.TryParse(arg.TrimStart('+'), out h)) lock (sync) webs.Add(h);
  }
  delegate bool EnumTop(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumTop f, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr h, int c);
  [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
  // ¿Hay un menú suyo abierto encima? (ventana suelta del mismo programa, sin título, por delante del chat y tocándolo)
  static bool MenuOver(IntPtr chat) {
    uint pid; GetWindowThreadProcessId(chat, out pid); RC c; if (!GetWindowRect(chat, out c)) return false;
    bool found = false;
    EnumWindows((h, l) => {
      if (h == chat) return false;
      uint p; GetWindowThreadProcessId(h, out p); RC r;
      if (p == pid && IsWindowVisible(h) && GetWindowTextLength(h) == 0 && GetWindowRect(h, out r) && r.R - r.L > 20 && r.B - r.T > 20 && r.L < c.R && r.R > c.L && r.T < c.B && r.B > c.T) { found = true; return false; }
      return true;
    }, IntPtr.Zero);
    return found;
  }
  static bool ChatClose() {
    IntPtr fg = GetForegroundWindow(); long v = fg.ToInt64(); bool web;
    lock (sync) { web = !chats.Contains(v) && webs.Contains(v); if (!chats.Contains(v) && !(web && ConsoleUi)) return false; }
    if (MenuOver(fg)) return false;
    PostMessage(fg, 0x0010, IntPtr.Zero, IntPtr.Zero);   // WM_CLOSE
    if (web) { Log("B: cerrada la ventana de la tienda"); Console.WriteLine("webb " + v); }
    else { Log("B: cerrado el chat de Steam"); Console.WriteLine("chatb " + v); }
    Console.Out.Flush();
    // (si no hace caso, minimizado: que no se quede delante)
    ThreadPool.QueueUserWorkItem(_ => { Thread.Sleep(1500); if (IsWindow(fg) && IsWindowVisible(fg)) ShowWindowAsync(fg, 6); });
    return true;
  }
  public static void Own(string arg) {
    Hwnd(arg);
    long h; if (!string.IsNullOrEmpty(arg) && arg[0] != '-' && long.TryParse(arg.TrimStart('+'), out h)) lock (sync) owns.Add(h);
  }
  public static void Tv(string arg) {
    Hwnd(arg);
    long h; if (!string.IsNullOrEmpty(arg) && arg[0] != '-' && long.TryParse(arg.TrimStart('+'), out h)) lock (sync) tvs.Add(h);
  }
  static string NameOf(uint pid) { return ProcNames.Of(pid); }   // (10-12-2026: sin guardarlo para siempre; ProcNames)
  // ¿La ventana de delante es de una app de Playnido? (root: su ventana principal; tv: de una web para teles)
  static bool gameDlg;   // (lo de delante es un aviso de un juego -GameDlg-: también izquierda / derecha, para elegir botón)
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, System.Text.StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);
  static IntPtr lastNo; static DateTime lastNoAt;
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, System.Text.StringBuilder s, int n);
  static string ClassTitle(IntPtr h) { var sb = new System.Text.StringBuilder(120); GetWindowText(h, sb, 120); return "«" + sb + "»"; }
  static bool GameDlg(IntPtr h) {
    var sb = new System.Text.StringBuilder(32); GetClassName(h, sb, 32);
    if (sb.ToString() != "#32770" || !IsWindowVisible(h)) return false;
    if (h == lastNo && (DateTime.UtcNow - lastNoAt).TotalSeconds < 2) return false;   // (no se mira la ruta del programa en cada lectura)
    bool btn = false;
    for (IntPtr c = FindWindowEx(h, IntPtr.Zero, "Button", null); c != IntPtr.Zero && !btn; c = FindWindowEx(h, c, "Button", null)) btn = IsWindowVisible(c) && GetWindowTextLength(c) > 0;
    bool ok = btn && AutoPlay.InGameDir(h);
    if (!ok) { lastNo = h; lastNoAt = DateTime.UtcNow; }
    return ok;
  }
  // (prueba: «juego.exe --gamedlgtest» -una copia de pad.exe en otra carpeta: pad.exe no cuenta-. Un aviso #32770 fuera de la pantalla, sin
  // activarse: ¿es un aviso del juego? Salida = fallos)
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateWindowEx(int ex, string cls, string t, uint st, int x, int y, int w, int h, IntPtr p, IntPtr m, IntPtr i, IntPtr l);
  [DllImport("user32.dll")] static extern bool DestroyWindow(IntPtr h);
  public static int GameDlgTest() {
    int bad = 0; Action<bool, string> ok = (v, n) => { Console.WriteLine((v ? "bien: " : "MAL: ") + n); if (!v) bad++; };
    string me = System.IO.Path.GetDirectoryName(System.Diagnostics.Process.GetCurrentProcess().MainModule.FileName);
    IntPtr d = CreateWindowEx(0x08000000 | 0x80, "#32770", "Low available memory", 0x80000000 | 0x10000000, -20000, -20000, 400, 200, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);
    IntPtr b = CreateWindowEx(0, "Button", "Aceptar", 0x40000000 | 0x10000000, 10, 10, 90, 30, d, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);
    IntPtr s = CreateWindowEx(0x08000000 | 0x80, "#32770", "Kingdom Come: Deliverance II", 0x80000000 | 0x10000000, -20000, -20000, 400, 200, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);
    ok(d != IntPtr.Zero && b != IntPtr.Zero, "aviso de prueba creado");
    AutoPlay.TestDir(me); lastNo = IntPtr.Zero;
    ok(GameDlg(d), "aviso con botón de un programa de la carpeta del juego: con el mando");
    lastNo = IntPtr.Zero; ok(!GameDlg(s), "ventana #32770 sin botones (la de carga de KCD2): no se toca");
    AutoPlay.TestDir(@"c:\otra carpeta\juego"); lastNo = IntPtr.Zero;
    ok(!GameDlg(d), "el mismo aviso, de un programa de fuera de la carpeta del juego: no se toca");
    AutoPlay.TestDir(me); lastNo = IntPtr.Zero; DestroyWindow(b);
    ok(!GameDlg(d), "sin su botón: no se toca");
    DestroyWindow(d); DestroyWindow(s);
    return bad;
  }
  static bool AppFront(out IntPtr root, out bool tv, out bool own, out bool dlg) {
    root = IntPtr.Zero; tv = false; own = false; dlg = false; gameDlg = false;
    IntPtr fg = GetForegroundWindow();
    if (fg == IntPtr.Zero) return false;
    root = GetAncestor(fg, 2);   // GA_ROOT
    if (root == IntPtr.Zero) root = fg;
    lock (sync) {
      tv = tvs.Contains(fg.ToInt64()) || tvs.Contains(root.ToInt64());
      own = owns.Contains(fg.ToInt64()) || owns.Contains(root.ToInt64());
      dlg = dlgs.Contains(fg.ToInt64()) || dlgs.Contains(root.ToInt64());
      if (hwnds.Contains(fg.ToInt64()) || hwnds.Contains(root.ToInt64())) return true;
    }
    // (13-12-2026, el usuario: «al abrir KCD2 me salta un aviso de que hay poca RAM, haz que esos avisos pueda aceptarlos con el mando») un
    // cuadro de aviso de Windows (#32770, con botones) de un programa de la carpeta del juego que se está abriendo -el «Low available memory»
    // de Kingdom Come, el «Out of memory», el informe de fallo de su BugSplat, los de cualquier juego-: con el mando, como los de Steam
    if (GameDlg(fg)) { dlg = true; gameDlg = true; return true; }
    uint pid; GetWindowThreadProcessId(fg, out pid);
    string n = NameOf(pid);
    lock (sync) if (n.Length > 0 && names.Contains(n)) return true;
    // (11-12-2026, el usuario: «en Riot he clicado en iniciar sesión con Google y no va con mando») una ventana para iniciar sesión (la página de
    // Google, Apple, Microsoft… que abre un lanzador en el navegador, o su ventana de cuenta): también, en el modo consola (Consola.cs)
    return ConsoleUi && Login.Is(fg, root);
  }

  // Lo que hace el mando en la app de delante: nada · ratón · tele (flechas e Intro: webs para teles) · sin ratón (el recuadro, Nav.cs) ·
  // página (sin ratón en una ventana de Playnido: lo lleva su página; aquí nada, pero Joyxoff sigue sin llegar)
  // · diálogo (DLG: Intro, Esc y Tab; «appdlg»)
  const int NONE = 0, MOUSE = 1, TV = 2, NAV = 3, PAGE = 4, DLG = 5;
  static int mode, want; static IntPtr modeWin, wantWin;
  static Rectangle monB;   // (la pantalla de la app, en píxeles de verdad)
  public static bool Active { get { return mode != NONE; } }
  static bool TvFront { get { return mode == TV; } }

  static uint prev; static bool lDown, rDown; static DateTime nextCheck = DateTime.MinValue, rep = DateTime.MinValue;
  static uint held; static double mx, my, wy, wx;

  static void Key(byte vk, bool ext = false) { uint f = ext ? 1u : 0u; keybd_event(vk, 0, f, Inj.Mark); keybd_event(vk, 0, f | 2, Inj.Mark); }
  static void Combo(byte mod, byte vk, bool ext = false) { keybd_event(mod, 0, 0, Inj.Mark); Key(vk, ext); keybd_event(mod, 0, 2, Inj.Mark); }
  static void ReleaseAll() {
    if (lDown) { mouse_event(0x0004, 0, 0, 0, Inj.Mark); lDown = false; }
    if (rDown) { mouse_event(0x0010, 0, 0, 0, Inj.Mark); rDown = false; }
  }
  // (¿se ha tocado el mando? -modo escritorio-)
  static bool Touched(PadSnapshot s) {
    const int D = 11000;
    return (s.Buttons & ~PadBtn.Guide) != 0 || Math.Abs((int)s.LX) > D || Math.Abs((int)s.LY) > D || Math.Abs((int)s.RX) > D || Math.Abs((int)s.RY) > D || s.LT > 120 || s.RT > 120;
  }

  // En cada lectura del mando (cada 10 ms). guideHeld: con el botón central pulsado no se hace nada (es el de Playnido).
  // (con 2 o más pantallas, cada una con su escala: el cursor y las pantallas se miran «por monitor», con sus coordenadas de verdad)
  public static void Feed(PadSnapshot s, bool guideHeld) {
    IntPtr old = IntPtr.Zero; try { old = SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch { }
    try { BlueCursor.Watch(); } catch { }   // (apartado y sin verse: un ratón de verdad lo mueve → se ve)
    try { Feed2(s, guideHeld); }
    finally { if (old != IntPtr.Zero) try { SetThreadDpiAwarenessContext(old); } catch { } }
  }
  static void Feed2(PadSnapshot s, bool guideHeld) {
    DateTime now = DateTime.UtcNow;
    if (QcOpen) {
      if (mode != NONE) SetMode(NONE, IntPtr.Zero, s);
      want = NONE; prev = s.Buttons;
      if (now >= nextCheck) { nextCheck = now.AddMilliseconds(150); IdleHide(now); }
      return;
    }
    if (now >= nextCheck) {
      nextCheck = now.AddMilliseconds(150);
      IntPtr root = IntPtr.Zero; bool tv = false, own = false, dlg = false, a = false;
      try { a = AppFront(out root, out tv, out own, out dlg); } catch { }
      want = !a ? NONE : dlg ? DLG : tv ? TV : Enabled ? MOUSE : own ? PAGE : NAV; wantWin = a ? root : IntPtr.Zero;
      if (want == DLG && (mode != DLG || wantWin != modeWin)) dlgGameNow = gameDlg;
      if (mode != NONE && want == mode && wantWin == modeWin) {
        if (mode == NAV) Nav.Tick();
        // (la app se ha ido a otra pantalla -menú rápido › Pasar a la otra pantalla-: el cursor va con ella y ya no se sale de la nueva)
        Rectangle nb = Rectangle.Empty; try { nb = Screen.FromHandle(modeWin).Bounds; } catch { }
        if (!nb.IsEmpty && nb != monB) {
          bool moved = !monB.IsEmpty; monB = nb;
          Pt p; RC r;
          if (moved && mode == MOUSE && GetCursorPos(out p) && !nb.Contains(p.X, p.Y) && GetWindowRect(modeWin, out r)) { parked = false; SetCursorPos((r.L + r.R) / 2, (r.T + r.B) / 2); }
        }
      }
      if (want == NONE && mode == NONE) IdleHide(now);
    }
    if (want != mode || (want != NONE && wantWin != modeWin)) {
      if (want == NONE || mode != NONE || ConsoleUi || (!guideHeld && Touched(s))) { SetMode(want, wantWin, s); prev = s.Buttons; return; }
    }
    if (mode == NONE || mode == PAGE || Osk.On || guideHeld) { prev = s.Buttons; if (mode == MOUSE && (Osk.On || guideHeld)) { parked = false; seenOk = false; } return; }
    if (mode == NAV) { FeedNav(s, now); return; }
    if (mode == DLG) { FeedDlg(s, now); return; }
    uint b = s.Buttons;
    // (web para teles: el stick izquierdo, como la cruceta)
    if (TvFront) {
      double sx = s.LX / 32768.0, sy = s.LY / 32768.0;
      if (Math.Max(Math.Abs(sx), Math.Abs(sy)) > 0.6) b |= Math.Abs(sx) > Math.Abs(sy) ? (sx > 0 ? PadBtn.Right : PadBtn.Left) : (sy > 0 ? PadBtn.Up : PadBtn.Down);
    }
    uint down = b & ~prev, up = prev & ~b;
    // ¿Se va a usar el ratón (stick izquierdo, rueda, clic)? Si el cursor estaba escondido, vuelve a su sitio antes
    // (una web para teles -YouTube en su ventana, con la mejora de imagen-: en Chrome no lee el mando ella sola; van las flechas e Intro
    // de aquí. El movimiento doble era Joyxoff, que ahora no llega: NoJoy)
    bool mouseUse = !TvFront && (Math.Abs(s.LX) > 0.16 * 32768 || Math.Abs(s.LY) > 0.16 * 32768 || Math.Abs(s.RY) > 0.2 * 32768 || Math.Abs(s.RX) > 0.35 * 32768
      || (b & PadBtn.A) != 0 || (b & PadBtn.View) != 0);
    if (!TvFront) Cursor(now, mouseUse);
    // cruceta = flechas (con repetición)
    uint dir = b & PadBtn.Dpad;
    if ((down & PadBtn.Dpad) != 0) { held = dir; rep = now.AddMilliseconds(380); Dir(down); }
    else if (dir != 0 && dir == held && now >= rep) { rep = now.AddMilliseconds(90); Dir(dir); }
    else if (dir == 0) held = 0;
    // A = clic izquierdo (se mantiene mientras se mantiene: arrastrar), Vista = clic derecho
    if (TvFront) { if ((down & PadBtn.A) != 0) Key(0x0D); }   // (web para teles: A = Intro)
    else if ((down & PadBtn.A) != 0 && !lDown) { mouse_event(0x0002, 0, 0, 0, Inj.Mark); lDown = true; }
    if ((up & PadBtn.A) != 0 && lDown) { mouse_event(0x0004, 0, 0, 0, Inj.Mark); lDown = false; }
    if (!TvFront && (down & PadBtn.View) != 0 && !rDown) { mouse_event(0x0008, 0, 0, 0, Inj.Mark); rDown = true; }
    if ((up & PadBtn.View) != 0 && rDown) { mouse_event(0x0010, 0, 0, 0, Inj.Mark); rDown = false; }
    if ((down & PadBtn.B) != 0 && !ChatClose()) Key(0x1B);       // Esc
    if ((down & PadBtn.X) != 0) Key(0x20);                       // espacio
    if ((down & PadBtn.Y) != 0) Osk.Show(IntPtr.Zero);           // teclado en pantalla
    if ((down & PadBtn.Start) != 0) Key(0x0D);                   // Intro
    if ((down & PadBtn.LB) != 0) Combo(0x10, 0x09);              // Mayús+Tab
    if ((down & PadBtn.RB) != 0) Key(0x09);                      // Tab
    if ((down & PadBtn.R3) != 0) Key(0x7A);                      // F11
    bool lt = s.LT > 140, rt = s.RT > 140;
    if (lt && !Trig(0x0400)) Combo(0x12, 0x25, true);            // Alt+← atrás
    if (rt && !Trig(0x0800)) Combo(0x12, 0x27, true);            // Alt+→ adelante
    trig = (lt ? 0x0400u : 0) | (rt ? 0x0800u : 0);
    // stick izquierdo = ratón (acelerado), sin salirse de la pantalla de la app (con 2 o más pantallas se iba a la de Playnido y un clic
    // allí dejaba la app detrás)
    double ax = s.LX / 32768.0, ay = -s.LY / 32768.0, m = Math.Sqrt(ax * ax + ay * ay);
    if (m > 0.16 && !TvFront) {
      double k = (m - 0.16) / (1 - 0.16), sp = (3 + 26 * k * k) * (monB.Height > 0 ? monB.Height : 1080) / 1080.0;
      mx += ax / m * k * sp; my += ay / m * k * sp;
      int dx = (int)mx, dy = (int)my; mx -= dx; my -= dy;
      if (dx != 0 || dy != 0) {
        Pt p; GetCursorPos(out p);
        int x = p.X + dx, y = p.Y + dy;
        if (!monB.IsEmpty) {
          if (!monB.Contains(p.X, p.Y)) { RC r; if (GetWindowRect(modeWin, out r)) { x = (r.L + r.R) / 2; y = (r.T + r.B) / 2; } }   // (estaba en otra pantalla: a la app)
          x = Math.Max(monB.Left, Math.Min(monB.Right - 1, x)); y = Math.Max(monB.Top, Math.Min(monB.Bottom - 1, y));
        }
        SetCursorPos(x, y);
      }
    }
    // stick derecho = rueda
    double ry = s.RY / 32768.0, rx = s.RX / 32768.0;
    if (!TvFront && Math.Abs(ry) > 0.2) { wy += Math.Sign(ry) * Math.Pow(Math.Abs(ry), 2) * 30; int n = (int)wy; if (n != 0) { mouse_event(0x0800, 0, 0, n, Inj.Mark); wy -= n; } } else wy = 0;
    if (!TvFront && Math.Abs(rx) > 0.35) { wx += Math.Sign(rx) * Math.Pow(Math.Abs(rx), 2) * 24; int n = (int)wx; if (n != 0) { mouse_event(0x01000, 0, 0, n, Inj.Mark); wx -= n; } } else wx = 0;
    prev = b;
  }
  static uint trig;
  static bool Trig(uint bit) { return (trig & bit) != 0; }

  static void SetMode(int m, IntPtr root, PadSnapshot s) {
    int was = mode; IntPtr wasWin = modeWin;
    if (was == MOUSE) ReleaseAll();
    if (was == NAV && (m != NAV || root != wasWin)) Nav.Leave();
    mode = m; modeWin = m == NONE ? IntPtr.Zero : root;
    parked = false; seenOk = false; idleFrom = DateTime.UtcNow; held = 0; navHeld = 0; wy = wx = 0; navScroll = 0; navScrolling = false;
    // (12-12-2026, el usuario, con 2 pantallas: «al cerrar Discord se queda el cursor azul») antes cada cambio de modo volvía a enseñar el
    // cursor azul (Park(false)): en Discord -PAGE, con su propio cursor del mando (browserpad.js)- el de Windows se quedaba a la vista y quieto
    // (donde estaba, o medio círculo en el borde de su pantalla, donde lo había apartado «center») y, al cerrarla o salir el menú rápido
    // -NONE-, seguía ahí sin que nada lo moviera ni lo escondiera.
    // Ahora solo se enseña como ratón (MOUSE); sin ratón -NAV, PAGE- se aparta y no se ve; con Playnido o un juego delante se queda como
    // estaba (IdleHide). Un ratón de verdad lo vuelve a enseñar (BlueCursor.Watch)
    if (m == MOUSE) BlueCursor.Park(false);
    stillFrom = DateTime.MinValue;
    trig = (s.LT > 140 ? 0x0400u : 0) | (s.RT > 140 ? 0x0800u : 0);   // (un gatillo que ya estaba apretado no cuenta)
    if (m == NONE) { monB = Rectangle.Empty; return; }
    try { monB = Screen.FromHandle(root).Bounds; } catch { monB = Rectangle.Empty; }
    if (m == NAV) { Nav.Enter(root); ParkAway(root); }
    if (m == PAGE) ParkAway(root);
    if (m == DLG && dlgGameNow && (m != was || root != wasWin)) Log("mando en un aviso del juego (" + ClassTitle(root) + "): A aceptar, B cancelar, izquierda / derecha elegir botón");
    if (m != was) {
      Log(m == TV ? "mando como en una tele en una app" : m == MOUSE ? "mando como ratón en una app" : m == PAGE ? "mando sin ratón en una app de Playnido: lo lleva su página" : m == DLG ? "mando en un diálogo (A Intro, B Esc)" : "mando sin ratón en una app: un recuadro por sus botones");
      if (m != PAGE && m != DLG) Pista.Mostrar(m, root);   // (un diálogo: lo que hace cada botón lo dice Playnido, en su aviso)
      else if (m == DLG && dlgGameNow) Pista.Mostrar(m, root);   // (el aviso de un juego: eso no lo dice nadie; la pista, sí)
    }
  }

  // ---------- sin ratón (Nav.cs) ----------
  //   cruceta o stick izquierdo = moverse · A = pulsar · B = Esc (cerrar) · X = reproducir / pausa · Y = teclado · Vista = su menú
  //   LB / RB = Mayús+Tab / Tab · LT / RT = atrás / adelante · Menú = Intro · R3 = pantalla completa · stick derecho = desplazar
  static uint navHeld; static DateTime navRep = DateTime.MinValue, navScrollAt = DateTime.MinValue; static double navScroll; static bool navScrolling;
  static void FeedNav(PadSnapshot s, DateTime now) {
    uint b = s.Buttons;
    double sx = s.LX / 32768.0, sy = s.LY / 32768.0;
    if (Math.Max(Math.Abs(sx), Math.Abs(sy)) > 0.6) b |= Math.Abs(sx) > Math.Abs(sy) ? (sx > 0 ? PadBtn.Right : PadBtn.Left) : (sy > 0 ? PadBtn.Up : PadBtn.Down);
    uint down = b & ~prev;
    uint dir = b & PadBtn.Dpad;
    if ((down & PadBtn.Dpad) != 0) { navHeld = dir; navRep = now.AddMilliseconds(420); NavDir(down); }
    else if (dir != 0 && dir == navHeld && now >= navRep) { navRep = now.AddMilliseconds(150); NavDir(dir); }
    else if (dir == 0) navHeld = 0;
    if ((down & PadBtn.A) != 0) Nav.Press();
    if ((down & PadBtn.B) != 0 && !ChatClose()) Nav.KeyFollow(0, 0x1B, false);           // Esc (cierra menús y diálogos)
    if ((down & PadBtn.X) != 0) Key(0xB3);                       // reproducir / pausa (la tecla multimedia: va a lo que suena)
    if ((down & PadBtn.Y) != 0) Osk.Show(IntPtr.Zero, Nav.CurRect());
    if ((down & PadBtn.Start) != 0) Key(0x0D);
    if ((down & PadBtn.View) != 0) Nav.Menu();
    if ((down & PadBtn.LB) != 0) Nav.KeyFollow(0x10, 0x09, false);       // Mayús+Tab
    if ((down & PadBtn.RB) != 0) Nav.KeyFollow(0, 0x09, false);          // Tab
    if ((down & PadBtn.R3) != 0) Key(0x7A);
    bool lt = s.LT > 140, rt = s.RT > 140;
    if (lt && !Trig(0x0400)) Nav.KeyFollow(0x12, 0x25, true);            // Alt+← atrás
    if (rt && !Trig(0x0800)) Nav.KeyFollow(0x12, 0x27, true);            // Alt+→ adelante
    trig = (lt ? 0x0400u : 0) | (rt ? 0x0800u : 0);
    // stick derecho = desplazar lo que hay bajo el recuadro (la rueda, mandada a la ventana: sin cursor). Al soltarlo, el recuadro vuelve
    double ry = s.RY / 32768.0;
    if (Math.Abs(ry) > 0.25) {
      navScroll += Math.Sign(ry) * Math.Pow(Math.Abs(ry), 1.6) * 30;
      if (now >= navScrollAt && Math.Abs(navScroll) >= 30) { int n = (int)navScroll; navScroll -= n; navScrollAt = now.AddMilliseconds(40); Nav.Scroll(n); navScrolling = true; }
    } else { navScroll = 0; if (navScrolling) { navScrolling = false; Nav.Settle(); } }
    prev = b;
  }
  // ---------- un diálogo («appdlg»: el de Steam al desinstalar o instalar) ----------
  //   A / Menú = Intro (aceptar: su botón principal) · B = Esc (cancelar) · arriba / abajo (cruceta o stick) = flechas (desplazar un texto)
  // (probado el 12-12-2026 con el «Desinstalar» de Steam: B lo cierra sin desinstalar nada. Cambiar de botón -Tab- no: Steam no marca cuál
  // está elegido -ni lo da por accesibilidad-, y Ⓐ podía pulsar uno distinto del que se cree. Solo aceptar o cancelar, como dice Playnido)
  static void FeedDlg(PadSnapshot s, DateTime now) {
    uint b = s.Buttons;
    double sy = s.LY / 32768.0;
    if (Math.Abs(sy) > 0.6 && Math.Abs(sy) > Math.Abs(s.LX / 32768.0)) b |= sy > 0 ? PadBtn.Up : PadBtn.Down;
    uint down = b & ~prev, dir = b & (PadBtn.Up | PadBtn.Down);
    if ((down & (PadBtn.Up | PadBtn.Down)) != 0) { held = dir; rep = now.AddMilliseconds(400); DlgDir(down); }
    else if (dir != 0 && dir == held && now >= rep) { rep = now.AddMilliseconds(120); DlgDir(dir); }
    else if (dir == 0) held = 0;
    if ((down & (PadBtn.A | PadBtn.Start)) != 0) Key(0x0D);      // Intro
    if ((down & PadBtn.B) != 0) Key(0x1B);                        // Esc
    // (el aviso de un juego -GameDlg-: un cuadro de Windows, que sí marca el botón elegido: izquierda / derecha lo cambian -Mayús+Tab / Tab-)
    if (dlgGameNow) {
      if ((down & PadBtn.Left) != 0) Combo(0x10, 0x09);
      if ((down & PadBtn.Right) != 0) Key(0x09);
    }
    prev = b;
  }
  static bool dlgGameNow;
  static void DlgDir(uint d) { if ((d & PadBtn.Up) != 0) Key(0x26, true); else if ((d & PadBtn.Down) != 0) Key(0x28, true); }
  static void NavDir(uint d) {
    if ((d & PadBtn.Up) != 0) Nav.Move('u'); else if ((d & PadBtn.Down) != 0) Nav.Move('d');
    else if ((d & PadBtn.Left) != 0) Nav.Move('l'); else if ((d & PadBtn.Right) != 0) Nav.Move('r');
  }

  // (el usuario: "en las apps de navegador si no se está utilizando el ratón quita el cursor") a los 3 s sin usar el ratón (ni el del
  // mando ni uno de verdad) el cursor se aparta a un borde de la pantalla de la app, donde no se ve ni deja botones de la web a la vista;
  // al volver a usarlo, vuelve donde estaba
  static bool parked, seenOk; static Pt saved, parkAt, seen; static DateTime idleFrom = DateTime.MinValue;
  static void Cursor(DateTime now, bool use) {
    Pt p; if (!GetCursorPos(out p)) return;
    if (parked && (p.X != parkAt.X || p.Y != parkAt.Y)) { parked = false; idleFrom = now; BlueCursor.Park(false); }   // (lo ha movido un ratón de verdad)
    if (parked && use) { SetCursorPos(saved.X, saved.Y); parked = false; idleFrom = now; BlueCursor.Park(false); GetCursorPos(out p); }
    if (!parked && (use || !seenOk || p.X != seen.X || p.Y != seen.Y)) idleFrom = now;
    if (!parked && (now - idleFrom).TotalMilliseconds > 3000) {
      saved = p; Point a = ParkPoint(monB.IsEmpty ? Screen.FromPoint(new Point(p.X, p.Y)).Bounds : monB);
      SetCursorPos(a.X, a.Y);
      GetCursorPos(out parkAt); parked = true;
      BlueCursor.Park(true);   // (11-12-2026: el cursor azul y redondo, apartado, no se ve -medio círculo en el borde-; Consola.cs)
    }
    if (!parked) { GetCursorPos(out seen); seenOk = true; }
  }
  // (12-12-2026, el usuario, con 2 pantallas: al cerrar Discord el cursor azul se quedaba a la vista -y quieto- en la otra pantalla: con
  // Playnido, un juego o el menú rápido delante -NONE- nada lo movía ni lo escondía) en el modo consola anclado (el cursor azul puesto), si
  // lleva un momento quieto fuera de la ventana de delante, se esconde donde está, sin moverlo. Encima de ella, no: Playnido lo esconde él
  // (body.nocur, a los 3 s) y un juego, lo suyo. Un ratón de verdad lo vuelve a enseñar (BlueCursor.Watch)
  static Pt stillAt; static IntPtr stillFg; static DateTime stillFrom = DateTime.MinValue; static int hideLogs;
  static void IdleHide(DateTime now) {
    Pt p;
    if (!BlueCursor.On || BlueCursor.Parked || !GetCursorPos(out p)) { stillFrom = DateTime.MinValue; return; }
    IntPtr fg = GetForegroundWindow();
    if (stillFrom == DateTime.MinValue || p.X != stillAt.X || p.Y != stillAt.Y || fg != stillFg) { stillAt = p; stillFg = fg; stillFrom = now; return; }
    if ((now - stillFrom).TotalMilliseconds < 1200 || fg == IntPtr.Zero) return;
    IntPtr root = GetAncestor(fg, 2); if (root == IntPtr.Zero) root = fg;
    RC r; if (!GetWindowRect(root, out r) || Rectangle.FromLTRB(r.L, r.T, r.R, r.B).Contains(p.X, p.Y)) { stillFrom = DateTime.MaxValue; return; }   // (encima de lo de delante: lo decide eso; hasta que se mueva o cambie)
    BlueCursor.Park(true);
    stillFrom = DateTime.MinValue;
    if (hideLogs < 5) { hideLogs++; Log("cursor: quieto fuera de lo de delante (en otra pantalla): escondido hasta que se mueva"); }
  }
  // (prueba sin mando: «pad.exe --cursorapptest». Con el cursor azul puesto y una ventana de prueba delante: quieto fuera de ella se esconde;
  // un ratón de verdad lo enseña; una app de Playnido sin ratón -PAGE- lo aparta y lo esconde; al cerrarla sigue escondido; vuelve al moverlo.
  // Mueve el cursor un momento y lo deja donde estaba; el cursor de Windows, como estaba)
  public static int CursorTest() {
    IntPtr old = IntPtr.Zero; try { old = SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch { }
    Pt home; GetCursorPos(out home);
    Form f = null; var ready = new ManualResetEvent(false); int fails = 0;
    var th = new Thread(() => { f = new Form { Text = "Playnido cursor test", StartPosition = FormStartPosition.Manual, Left = 120, Top = 120, Width = 420, Height = 300, ShowInTaskbar = false }; f.Shown += (o, e) => ready.Set(); Application.Run(f); });
    th.SetApartmentState(ApartmentState.STA); th.IsBackground = true; th.Start();
    try {
      ready.WaitOne(5000); IntPtr h = IntPtr.Zero; f.Invoke((Action)(() => h = f.Handle));
      Enabled = false; ConsoleUi = true; BlueCursor.Set(true);
      Nav.TestFront(h);
      Func<uint, PadSnapshot> snap = b => new PadSnapshot { Buttons = b, Count = 1 };
      Action<int> feed = ms => { for (int i = 0; i < ms / 10; i++) { Feed(snap(0), false); Thread.Sleep(10); } };
      Action<string, bool> check = (what, ok) => { Console.WriteLine((ok ? "bien: " : "MAL:  ") + what); if (!ok) fails++; };
      RC r; GetWindowRect(h, out r);
      Pt p;
      feed(300);
      SetCursorPos(r.R + 60, r.B + 60); feed(1700);
      check("quieto fuera de lo de delante (NONE): escondido", BlueCursor.Parked);
      SetCursorPos(r.R + 100, r.B + 100); feed(400);
      check("movido con un ratón: se ve", !BlueCursor.Parked);
      SetCursorPos((r.L + r.R) / 2, (r.T + r.B) / 2); feed(400);
      check("encima de lo de delante (NONE): no se esconde", !BlueCursor.Parked);
      Own("+" + h); feed(400);
      GetCursorPos(out p);
      check("app de Playnido sin ratón (PAGE, " + (mode == PAGE ? "sí" : "modo " + mode) + "): apartado de la ventana y escondido", mode == PAGE && BlueCursor.Parked && !(p.X >= r.L && p.X < r.R && p.Y >= r.T && p.Y < r.B));
      Hwnd("-" + h); feed(600);
      check("la app ya no lo es (NONE, como al cerrarla): sigue escondido", mode == NONE && BlueCursor.Parked);
      GetCursorPos(out p); SetCursorPos(p.X - 80, p.Y - 80); feed(400);
      check("movido con un ratón: se ve otra vez", !BlueCursor.Parked);
      Own("+" + h); feed(400); Enabled = true; feed(400);
      check("como ratón (MOUSE): se ve", mode == MOUSE && !BlueCursor.Parked);
      Hwnd("-" + h); Enabled = false; feed(300);
    } catch (Exception e) { Console.WriteLine("error: " + e.Message); fails++; }
    finally {
      try { BlueCursor.Set(false); } catch { }
      SetCursorPos(home.X, home.Y);
      try { f.Invoke((Action)(() => f.Close())); } catch { }
      if (old != IntPtr.Zero) try { SetThreadDpiAwarenessContext(old); } catch { }
    }
    Console.WriteLine(fails == 0 ? "todo bien" : fails + " mal");
    return fails;
  }
  // Dónde se aparta el cursor: un borde de esa pantalla que no dé a otra (si no, la flecha se vería en la de al lado)
  static Point ParkPoint(Rectangle b) {
    var mons = new List<Rectangle>();
    try { EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (IntPtr m, IntPtr dc, ref RC r, IntPtr d) => { mons.Add(Rectangle.FromLTRB(r.L, r.T, r.R, r.B)); return true; }, IntPtr.Zero); } catch { }
    int u = Math.Max(48, b.Height / 22);   // (lo que ocupa la flecha, con la escala que tenga)
    Point[] cand = { new Point(b.Right - 1, b.Top + b.Height / 2), new Point(b.Left + b.Width / 2, b.Bottom - 1), new Point(b.Right - 1, b.Bottom - 1), new Point(b.Left + b.Width / 2, b.Top) };
    foreach (var c in cand) {
      var arrow = new Rectangle(c.X, c.Y, u, u); bool clash = false;
      foreach (var o in mons) if (o != b && o.IntersectsWith(arrow)) { clash = true; break; }
      if (!clash) return c;
    }
    return cand[0];
  }
  // Sin ratón: el cursor, fuera de la app (encima de ella marcaba cosas al pasar por encima); y «center» con «Mando como ratón: No»
  // (12-12-2026: fuera de la app -en otra pantalla- tampoco se ve: se esconde donde está, sin moverlo)
  static void ParkAway(IntPtr h) {
    Pt p; RC r;
    if (!GetCursorPos(out p) || !GetWindowRect(h, out r)) return;
    var w = Rectangle.FromLTRB(r.L, r.T, r.R, r.B);
    if (!w.Contains(p.X, p.Y)) { BlueCursor.Park(true); return; }
    Point a = ParkPoint(Screen.FromHandle(h).Bounds);
    SetCursorPos(a.X, a.Y);
    BlueCursor.Park(true);
  }
  public static void ParkOn(IntPtr h) {
    IntPtr old = IntPtr.Zero; try { old = SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch { }
    try { if (IsWindow(h)) { Point a = ParkPoint(Screen.FromHandle(h).Bounds); SetCursorPos(a.X, a.Y); BlueCursor.Park(true); } }
    catch { }
    finally { if (old != IntPtr.Zero) try { SetThreadDpiAwarenessContext(old); } catch { } }
  }
  static void Dir(uint d) {
    if ((d & PadBtn.Up) != 0) Key(0x26, true); else if ((d & PadBtn.Down) != 0) Key(0x28, true);
    else if ((d & PadBtn.Left) != 0) Key(0x25, true); else if ((d & PadBtn.Right) != 0) Key(0x27, true);
  }
}

// ---------- la mejora de imagen de una app de navegador: la imagen de la consola encima de la app ----------
// «webtop <hwnd> [px de arriba que no son imagen]» / «webtop 0». La app (Chrome / Edge) tiene que estar delante con el foco (el mando y el teclado van a ella), pero
// así se ponía por encima de la imagen de la consola y se veía la ventana de la app, pequeña (a 1920x1080 en una tele 4K). Mientras la
// app está delante, las ventanas grandes de la consola van encima de todo; si se pone delante otra cosa (Playnido, el menú de la
// consola…) dejan de estarlo y se quedan detrás de ella. El menú rápido de Playnido va encima de todo igualmente.
static class WebTop {
  delegate bool EP(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EP f, IntPtr l);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint flags);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RC r);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint f);
  struct RC { public int L, T, R, B; }
  const uint SWP = 0x0001 | 0x0002 | 0x0010 | 0x0200;   // NOSIZE, NOMOVE, NOACTIVATE, NOOWNERZORDER
  static readonly IntPtr TOPMOST = new IntPtr(-1), NOTOPMOST = new IntPtr(-2);
  public static Action<string> Log = s => { };
  static long app; static Thread th; static int top = -1;   // (top: -1, lo que toque por el navegador; 0 en Chrome entero, con sus pestañas)
  public static volatile bool AppFg;   // (la ventana con la mejora delante)
  static readonly List<IntPtr> tops = new List<IntPtr>();
  public static void Set(string arg) {
    var w = (arg ?? "").Trim().Split(' '); long h; int t; if (!long.TryParse(w[0], out h)) h = 0;
    top = w.Length > 1 && int.TryParse(w[1], out t) ? t : -1; app = h;
    if (h != 0 && th == null) { th = new Thread(Run) { IsBackground = true, Name = "webtop" }; th.Start(); }
    Log(h != 0 ? "mejora de imagen: la consola encima de la app (ventana " + h + ")" : "mejora de imagen: fin");
  }
  static bool Ce(uint pid) { return PName(pid).StartsWith("ConsoleEnhancer", StringComparison.OrdinalIgnoreCase); }   // (10-12-2026: ProcNames, caduca)
  // Las ventanas de la consola que tapan la pantalla (su imagen y su pantalla de carga; no sus menús)
  static List<IntPtr> Big() {
    var l = new List<IntPtr>(); var sc = Screen.PrimaryScreen.Bounds;
    EnumWindows((h, x) => {
      if (!IsWindowVisible(h) || IsIconic(h)) return true;
      RC r; if (!GetWindowRect(h, out r)) return true;
      if ((r.R - r.L) < sc.Width * 0.9 || (r.B - r.T) < sc.Height * 0.9) return true;
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (Ce(pid)) l.Add(h);
      return true;
    }, IntPtr.Zero);
    return l;
  }
  static bool Topmost(IntPtr h) { return (GetWindowLong(h, -20) & 0x8) != 0; }
  // ---------- (Nav.cs) dónde enseña la consola la app con la mejora ----------
  // (10-12-2026, el usuario: «en Netflix hay un círculo azul que se mueve por sitios vacíos y no por donde debería») la consola captura de
  // la ventana de la app su área de cliente sin la barra de título de Chrome / Edge (32 px: ventana_arriba, RemotePlay.ArribaWeb), recortada
  // a 16:9 si no lo es (Motor/Engine/WindowSource.cs, Area), y la enseña escalada en la ventana grande de su motor, centrada y sin deformar.
  // El recuadro del mando se dibujaba donde está la ventana de verdad (más pequeña, debajo): ahora, donde se ve. S = lo capturado (en
  // pantalla); D = el área de cliente de la ventana del motor. Se llama desde el hilo de Nav (por monitor: píxeles de verdad)
  [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h, out RC r);
  [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr h, ref PT p);
  struct PT { public int X, Y; }
  static string PName(uint pid) { return ProcNames.Of(pid); }
  public static bool Map(IntPtr w, out Rectangle S, out Rectangle D) {
    S = D = Rectangle.Empty;
    long a = app; if (a == 0 || w == IntPtr.Zero) return false;
    if (w.ToInt64() != a && GetAncestor(w, 2).ToInt64() != a) return false;
    IntPtr h = new IntPtr(a);
    RC cr; var o = new PT(); if (!IsWindow(h) || !GetClientRect(h, out cr) || !ClientToScreen(h, ref o)) return false;
    int cw = cr.R - cr.L, ch = cr.B - cr.T;
    uint pid; GetWindowThreadProcessId(h, out pid); string pn = PName(pid).ToLowerInvariant();
    int arriba = pn == "chrome" || pn == "msedge" || pn == "brave" || pn == "vivaldi" || pn == "opera" || pn == "chromium" ? 32 : 0;
    if (top >= 0) arriba = top;
    if ((GetWindowLong(h, -16) & 0x00C00000) != 0x00C00000) arriba = 0;   // (el vídeo a pantalla completa: sin barra de título, como en la consola)
    if (arriba > 0 && ch > arriba + 16) { o.Y += arriba; ch -= arriba; }
    if (cw * 9 > ch * 16 + 16) { int nw = ch * 16 / 9; o.X += (cw - nw) / 2; cw = nw; }
    else if (ch * 16 > cw * 9 + 16) { int nh = cw * 9 / 16; o.Y += (ch - nh) / 2; ch = nh; }
    if (cw < 64 || ch < 64) return false;
    S = new Rectangle(o.X, o.Y, cw, ch);
    IntPtr big = IntPtr.Zero; long bigA = 0;
    EnumWindows((x, l) => {
      if (!IsWindowVisible(x) || IsIconic(x)) return true;
      uint p; GetWindowThreadProcessId(x, out p);
      if (!PName(p).Equals("ConsoleEnhancerEngine", StringComparison.OrdinalIgnoreCase)) return true;
      RC r; if (!GetWindowRect(x, out r)) return true;
      long ar = (long)(r.R - r.L) * (r.B - r.T);
      if (r.R - r.L >= 640 && ar > bigA) { bigA = ar; big = x; }
      return true;
    }, IntPtr.Zero);
    if (big == IntPtr.Zero) return false;
    RC bc; var bo = new PT(); if (!GetClientRect(big, out bc) || !ClientToScreen(big, ref bo)) return false;
    D = new Rectangle(bo.X, bo.Y, bc.R - bc.L, bc.B - bc.T);
    return D.Width > 0 && D.Height > 0;
  }
  static void Drop(IntPtr fg) {
    if (tops.Count == 0) return;
    foreach (IntPtr h in tops) if (IsWindow(h)) {
      SetWindowPos(h, NOTOPMOST, 0, 0, 0, 0, SWP);
      if (fg != IntPtr.Zero) SetWindowPos(h, fg, 0, 0, 0, 0, SWP);   // (detrás de lo que hay delante, no encima)
    }
    tops.Clear();
  }
  static void Run() {
    DateTime nextScan = DateTime.MinValue;
    while (true) {
      Thread.Sleep(30);
      try {
        long a = app;
        IntPtr fg = GetForegroundWindow();
        if (a == 0) { AppFg = false; if (tops.Count > 0) Drop(IntPtr.Zero); continue; }
        IntPtr root = fg == IntPtr.Zero ? IntPtr.Zero : GetAncestor(fg, 2);
        AppFg = fg.ToInt64() == a || root.ToInt64() == a;
        if (AppFg) {
          DateTime now = DateTime.UtcNow;
          if (tops.Count == 0 || now >= nextScan) {
            nextScan = now.AddMilliseconds(400);
            bool up = false;
            foreach (IntPtr h in Big()) if (!tops.Contains(h) || !Topmost(h)) { SetWindowPos(h, TOPMOST, 0, 0, 0, 0, SWP); if (!tops.Contains(h)) tops.Add(h); up = true; }
            tops.RemoveAll(h => !IsWindow(h));
            // (10-12-2026, el usuario: «al escribir el código de Netflix no abre el teclado») el recuadro y el teclado del mando, otra vez
            // encima de la consola recién subida (si no, la imagen de la consola los tapaba)
            if (up) { Ring.Raise(); Osk.Raise(); }
          }
        } else if (tops.Count > 0 && fg != IntPtr.Zero && !tops.Contains(fg) && !tops.Contains(root) && !Topmost(fg)) Drop(root != IntPtr.Zero ? root : fg);
      } catch { }
    }
  }
}

// La pista de los botones, arriba, unos segundos al entrar en una app (sin quitar el foco). En la pantalla de la app (con 2 o más
// pantallas salía siempre en la principal) y nítida con cualquier escala (por monitor). Los textos, en el idioma de Playnido (Tx)
sealed class Pista : Form {
  static Pista me; static Thread ui; static DateTime hasta; static int modo; static IntPtr target;
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  public static void Mostrar(int m, IntPtr t) {
    modo = m; target = t;
    try {
      if (ui == null) {
        ui = new Thread(() => { try { Nav.SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch { } me = new Pista(); Application.Run(me); }) { IsBackground = true };
        ui.SetApartmentState(ApartmentState.STA); ui.Start();
        for (int i = 0; i < 100 && (me == null || !me.IsHandleCreated); i++) Thread.Sleep(20);
      }
      hasta = DateTime.UtcNow.AddSeconds(modo == 3 ? 7 : 5);
      me.BeginInvoke((Action)(() => { try { me.Place(); me.Visible = true; me.Invalidate(); me.t.Start(); } catch { } }));
    } catch { }
  }
  readonly System.Windows.Forms.Timer t = new System.Windows.Forms.Timer { Interval = 250 };
  float px = 17;
  Pista() {
    FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; TopMost = true; StartPosition = FormStartPosition.Manual;
    BackColor = Color.FromArgb(14, 18, 28); Opacity = 0.97; DoubleBuffered = true;
    Load += (s, e) => { Visible = false; };
    t.Tick += (s, e) => { if (DateTime.UtcNow > hasta) { t.Stop(); Visible = false; } };
    var h = Handle;
  }
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams { get { var p = base.CreateParams; p.ExStyle |= 0x08000000 | 0x00000008 | 0x00000080 | 0x00000020; return p; } }   // NOACTIVATE, TOPMOST, TOOLWINDOW, TRANSPARENT
  const string TxtPc = "Mando como ratón  ·  A clic  ·  B atrás  ·  X pausa  ·  Y teclado  ·  Stick derecho: desplazar  ·  Botón central: menú rápido";
  const string TxtTv = "Cruceta: moverte  ·  A elegir  ·  B atrás  ·  X pausa  ·  Y teclado  ·  Botón central: menú rápido";
  const string TxtNav = "Cruceta: moverte  ·  A elegir  ·  B cerrar  ·  LT atrás  ·  X pausa  ·  Y teclado  ·  Stick derecho: desplazar  ·  Botón central: menú rápido";
  const string TxtDlg = "A aceptar  ·  B cancelar  ·  Cruceta: elegir botón";
  static string Txt { get { return modo == 2 ? Tx.T("pista.tv", TxtTv) : modo == 3 ? Tx.T("pista.nav", TxtNav) : modo == 5 ? Tx.T("pista.dlg", TxtDlg) : Tx.T("pista.pc", TxtPc); } }
  void Place() {
    IntPtr w = target != IntPtr.Zero ? target : GetForegroundWindow();
    var sc = (w != IntPtr.Zero ? Screen.FromHandle(w) : Screen.FromPoint(new Point(0, 0))).Bounds;
    px = sc.Height / 1080f * 17;
    using (var f = new Font("Segoe UI Semibold", px, GraphicsUnit.Pixel)) {
      Size sz = TextRenderer.MeasureText(Txt, f);
      int wd = Math.Min(sz.Width + (int)(px * 2.4), sc.Width - (int)(px * 2)), h = (int)(px * 2.6);
      Bounds = new Rectangle(sc.Left + (sc.Width - wd) / 2, sc.Top + (int)(px * 1.5), wd, h);
      using (var gp = new System.Drawing.Drawing2D.GraphicsPath()) { int d = h; gp.AddArc(0, 0, d, d, 90, 180); gp.AddArc(wd - d, 0, d, d, 270, 180); gp.CloseFigure(); Region = new Region(gp); }
    }
  }
  protected override void OnPaint(PaintEventArgs e) {
    e.Graphics.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
    using (var f = new Font("Segoe UI Semibold", px, GraphicsUnit.Pixel))
      TextRenderer.DrawText(e.Graphics, Txt, f, ClientRectangle, Color.FromArgb(243, 246, 251), TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis);
  }
}

// ---------- qué programas suenan (sesiones de sonido de Windows) ----------
static class Audio {
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorCo { }
  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceEnumerator {
    [PreserveSig] int EnumAudioEndpoints(int dataFlow, int stateMask, out IMMDeviceCollection devices);
    [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint);
    [PreserveSig] int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string id, out IMMDevice device);
    [PreserveSig] int RegisterEndpointNotificationCallback(IntPtr client);
    [PreserveSig] int UnregisterEndpointNotificationCallback(IntPtr client);
  }
  [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceCollection { [PreserveSig] int GetCount(out int n); [PreserveSig] int Item(int i, out IMMDevice d); }
  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDevice {
    [PreserveSig] int Activate(ref Guid iid, int clsCtx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
    [PreserveSig] int OpenPropertyStore(int access, out IntPtr props);
    [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
    [PreserveSig] int GetState(out int state);
  }
  [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionManager2 {
    [PreserveSig] int GetAudioSessionControl(IntPtr guid, int flags, out IntPtr ctl);
    [PreserveSig] int GetSimpleAudioVolume(IntPtr guid, int flags, out IntPtr vol);
    [PreserveSig] int GetSessionEnumerator(out IAudioSessionEnumerator e);
    [PreserveSig] int RegisterSessionNotification(IntPtr n);
    [PreserveSig] int UnregisterSessionNotification(IntPtr n);
    [PreserveSig] int RegisterDuckNotification(IntPtr id, IntPtr n);
    [PreserveSig] int UnregisterDuckNotification(IntPtr n);
  }
  [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionEnumerator { [PreserveSig] int GetCount(out int n); [PreserveSig] int GetSession(int i, [MarshalAs(UnmanagedType.IUnknown)] out object s); }
  [ComImport, Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionControl2 {
    [PreserveSig] int GetState(out int state);
    [PreserveSig] int GetDisplayName(out IntPtr n);
    [PreserveSig] int SetDisplayName(IntPtr n, IntPtr ctx);
    [PreserveSig] int GetIconPath(out IntPtr p);
    [PreserveSig] int SetIconPath(IntPtr p, IntPtr ctx);
    [PreserveSig] int GetGroupingParam(out Guid g);
    [PreserveSig] int SetGroupingParam(IntPtr g, IntPtr ctx);
    [PreserveSig] int RegisterAudioSessionNotification(IntPtr n);
    [PreserveSig] int UnregisterAudioSessionNotification(IntPtr n);
    [PreserveSig] int GetSessionIdentifier(out IntPtr s);
    [PreserveSig] int GetSessionInstanceIdentifier(out IntPtr s);
    [PreserveSig] int GetProcessId(out uint pid);
    [PreserveSig] int IsSystemSoundsSession();
    [PreserveSig] int SetDuckingPreference(bool b);
  }
  // Los procesos con una sesión de sonido activa (sonando) en cualquier salida
  public static string ActivePids() {
    var set = new HashSet<uint>();
    Exception err = null;
    var th = new Thread(() => {
      try {
        var en = (IMMDeviceEnumerator)new MMDeviceEnumeratorCo();
        IMMDeviceCollection col; if (en.EnumAudioEndpoints(0, 1, out col) != 0) return;   // eRender, DEVICE_STATE_ACTIVE
        int nd; col.GetCount(out nd);
        Guid iid = new Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F");
        for (int d = 0; d < nd; d++) {
          IMMDevice dev; if (col.Item(d, out dev) != 0) continue;
          object o; if (dev.Activate(ref iid, 23, IntPtr.Zero, out o) != 0) continue;
          var mgr = (IAudioSessionManager2)o;
          IAudioSessionEnumerator se; if (mgr.GetSessionEnumerator(out se) != 0) continue;
          int ns; se.GetCount(out ns);
          for (int i = 0; i < ns; i++) {
            object so; if (se.GetSession(i, out so) != 0) continue;
            var c2 = so as IAudioSessionControl2; if (c2 == null) continue;
            int st; uint pid;
            if (c2.GetState(out st) == 0 && st == 1 && c2.GetProcessId(out pid) == 0 && pid != 0) set.Add(pid);
            Marshal.ReleaseComObject(so);
          }
          Marshal.ReleaseComObject(se); Marshal.ReleaseComObject(mgr); Marshal.ReleaseComObject(dev);
        }
        Marshal.ReleaseComObject(col); Marshal.ReleaseComObject(en);
      } catch (Exception e) { err = e; }
    }) { IsBackground = true };
    th.SetApartmentState(ApartmentState.MTA); th.Start(); th.Join(3000);
    var sb = new StringBuilder();
    foreach (uint p in set) { if (sb.Length > 0) sb.Append(','); sb.Append(p); }
    return sb.ToString();
  }

  // ---------- silenciar un programa (el juego o la consola mientras Playnido o su menú están delante) ----------
  [ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISimpleAudioVolume {
    [PreserveSig] int SetMasterVolume(float v, ref Guid ctx);
    [PreserveSig] int GetMasterVolume(out float v);
    [PreserveSig] int SetMute(bool m, ref Guid ctx);
    [PreserveSig] int GetMute(out bool m);
  }
  static readonly HashSet<uint> muted = new HashSet<uint>();   // (los que se han silenciado aquí: solo esos se devuelven)
  // (12-12-2026) y el nombre de su programa, apuntado en silenciados.txt: Windows recuerda el silencio de cada programa aunque se cierre. Si
  // pad.exe se cerraba de golpe, se apagaba el PC o el juego se cerraba silenciado, ese juego se quedaba mudo también las demás veces, hasta
  // quitárselo a mano en el mezclador de Windows. Ahora, en cuanto vuelve a tener sonido, se le devuelve (se mira cada 10 s, solo si queda alguno)
  public static string File; public static Action<string> Log;
  static readonly HashSet<string> deuda = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
  static readonly object turno = new object();
  public static int Gen;   // (cuántas veces se ha devuelto el sonido: un «mute» que se quede atrás de su «unmute» ya no silencia nada)
  static void Save() { try { if (File == null) return; if (deuda.Count == 0) System.IO.File.Delete(File); else System.IO.File.WriteAllText(File, string.Join("|", new List<string>(deuda).ToArray())); } catch { } }
  public static void Recover() {
    try { if (File != null && System.IO.File.Exists(File)) foreach (string n in System.IO.File.ReadAllText(File).Split('|')) if (n.Trim().Length > 0) lock (muted) deuda.Add(n.Trim()); } catch { }
    new Thread(() => { while (true) { try { Devuelve(); } catch { } Thread.Sleep(10000); } }) { IsBackground = true, Priority = ThreadPriority.BelowNormal }.Start();
  }
  static void Devuelve() {
    lock (turno) {
      lock (muted) if (deuda.Count == 0 || muted.Count > 0) return;   // (con algo silenciado ahora mismo, no: se devuelve al quitarle el silencio)
      Guid g = Guid.Empty; var hechos = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
      Sessions((pid, sv) => { string n = NameOfPid(pid); lock (muted) if (n.Length == 0 || !deuda.Contains(n)) return; bool m; if (sv.GetMute(out m) == 0 && m) sv.SetMute(false, ref g); hechos.Add(n); });
      if (hechos.Count == 0) return;
      lock (muted) { deuda.ExceptWith(hechos); Save(); }
      if (Log != null) Log("sonido devuelto a " + string.Join(", ", new List<string>(hechos).ToArray()) + " (se quedó silenciado la otra vez)");
    }
  }
  static void Sessions(Action<uint, ISimpleAudioVolume> fn) {
    var th = new Thread(() => {
      try {
        var en = (IMMDeviceEnumerator)new MMDeviceEnumeratorCo();
        IMMDeviceCollection col; if (en.EnumAudioEndpoints(0, 1, out col) != 0) return;
        int nd; col.GetCount(out nd);
        Guid iid = new Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F");
        for (int d = 0; d < nd; d++) {
          IMMDevice dev; if (col.Item(d, out dev) != 0) continue;
          object o; if (dev.Activate(ref iid, 23, IntPtr.Zero, out o) != 0) continue;
          var mgr = (IAudioSessionManager2)o;
          IAudioSessionEnumerator se; if (mgr.GetSessionEnumerator(out se) != 0) continue;
          int ns; se.GetCount(out ns);
          for (int i = 0; i < ns; i++) {
            object so; if (se.GetSession(i, out so) != 0) continue;
            var c2 = so as IAudioSessionControl2; var sv = so as ISimpleAudioVolume;
            uint pid; if (c2 != null && sv != null && c2.GetProcessId(out pid) == 0 && pid != 0) { try { fn(pid, sv); } catch { } }
            Marshal.ReleaseComObject(so);
          }
          Marshal.ReleaseComObject(se); Marshal.ReleaseComObject(mgr); Marshal.ReleaseComObject(dev);
        }
        Marshal.ReleaseComObject(col); Marshal.ReleaseComObject(en);
      } catch { }
    }) { IsBackground = true };
    th.SetApartmentState(ApartmentState.MTA); th.Start(); th.Join(3000);
  }
  static string NameOfPid(uint pid) { try { return System.Diagnostics.Process.GetProcessById((int)pid).ProcessName; } catch { return ""; } }
  // «mute <pids> | <nombres>»: silencia esas sesiones (por pid o por el nombre del programa, p. ej. ConsoleEnhancerEngine)
  public static void Mute(string arg, int gen) {
    var pids = new HashSet<uint>(); var names = new List<string>();
    string[] parts = (arg ?? "").Split('|');
    foreach (string t in parts[0].Split(',')) { uint n; if (uint.TryParse(t.Trim(), out n)) pids.Add(n); }
    if (parts.Length > 1) foreach (string t in parts[1].Split(',')) if (t.Trim().Length > 0) names.Add(t.Trim());
    Guid g = Guid.Empty;
    lock (turno) Sessions((pid, sv) => {
      if (gen != Volatile.Read(ref Gen)) return;
      bool hit = pids.Contains(pid);
      if (!hit && names.Count > 0) { string n = NameOfPid(pid); foreach (string x in names) if (n.Equals(x, StringComparison.OrdinalIgnoreCase)) hit = true; }
      if (!hit) return;
      bool m; if (sv.GetMute(out m) == 0 && m && !muted.Contains(pid)) return;   // (ya estaba silenciado por el usuario: no es nuestro)
      sv.SetMute(true, ref g); string nm = NameOfPid(pid); lock (muted) { muted.Add(pid); if (nm.Length > 0 && deuda.Add(nm)) Save(); }
    });
  }
  public static void Unmute() {
    Guid g = Guid.Empty; var hechos = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    Interlocked.Increment(ref Gen);
    lock (turno) {
      Sessions((pid, sv) => { bool ours; lock (muted) ours = muted.Contains(pid); if (ours && sv.SetMute(false, ref g) == 0) hechos.Add(NameOfPid(pid)); });
      lock (muted) { muted.Clear(); deuda.ExceptWith(hechos); Save(); }
    }
  }

  // ---------- el mezclador de volumen (menú rápido › Sonido), como el de Windows: el volumen de cada programa ----------
  // «mixer» lo dice; «mixer set 0-100 <nombre>», «mixer step ±n <nombre>», «mixer mute t <nombre>»: lo cambia (todas las sesiones de
  // ese programa, en todas las salidas) y lo dice. Responde «mixer nombre/título/0-100/0-1/sonando|…» (el nombre es el del programa)
  static string Title(uint pid, string n) {
    try { var p = System.Diagnostics.Process.GetProcessById((int)pid); string d = p.MainModule.FileVersionInfo.FileDescription; if (!string.IsNullOrEmpty(d)) return d.Trim(); } catch { }
    return n;
  }
  // (12-12-2026, el usuario: «me ponía que kcd2 estaba en silencio y realmente estaba sonando») se enseñaba la primera sesión del programa tal cual:
  // con el menú rápido delante el juego lo silencia Playnido (lockGame) y salía «En silencio»; y con varias sesiones (otra salida, una vieja ya
  // parada) podía salir la que no suena. Ahora: lo que se oirá al volver (lo silenciado por Playnido cuenta como con sonido), mirando las sesiones
  // que suenan si hay alguna; y el botón pone todas sus sesiones igual (antes cada una se cambiaba al revés de como estaba, y podían quedar cruzadas)
  class Mix { public string Title; public List<uint> Pids = new List<uint>(); public bool On, Mute = true, Held; public float Vol = -1, VolAll = 0; }
  static Dictionary<string, Mix> MixRows(List<string> order) {
    var rows = new Dictionary<string, Mix>(StringComparer.OrdinalIgnoreCase);
    var ses = new List<object[]>();
    Sessions((pid, sv) => {
      string n = NameOfPid(pid); if (n.Length == 0) return;
      float v; sv.GetMasterVolume(out v); bool m; sv.GetMute(out m);
      var c2 = sv as IAudioSessionControl2; int st = 0; if (c2 != null) c2.GetState(out st);
      bool ours; lock (muted) ours = muted.Contains(pid);
      Mix r; if (!rows.TryGetValue(n, out r)) { r = new Mix { Title = Title(pid, n).Replace("/", " ").Replace("|", " ") }; rows[n] = r; if (order != null) order.Add(n); }
      if (!r.Pids.Contains(pid)) r.Pids.Add(pid);
      if (ours) r.Held = true;
      if (st == 1) r.On = true;
      ses.Add(new object[] { n, v, m && !ours, st == 1 });
    });
    foreach (object[] x in ses) {   // (las que suenan, si hay alguna; si no, todas)
      Mix r = rows[(string)x[0]]; if (r.On && !(bool)x[3]) continue;
      float v = (float)x[1]; bool m = (bool)x[2];
      r.VolAll = Math.Max(r.VolAll, v); if (!m) { r.Mute = false; r.Vol = Math.Max(r.Vol, v); }
    }
    foreach (Mix r in rows.Values) if (r.Vol < 0) r.Vol = r.VolAll;
    return rows;
  }
  public static string Mixer(string arg) {
    string[] a = (arg ?? "").Trim().Split(new[] { ' ' }, 3);
    string op = a.Length >= 1 ? a[0] : "", val = a.Length >= 2 ? a[1] : "", target = a.Length >= 3 ? a[2] : "";
    Guid g = Guid.Empty; Mix t;
    if (op.Length > 0 && MixRows(null).TryGetValue(target, out t)) {
      int k = 0; bool num = int.TryParse(val, out k);
      bool want = op == "mute" ? (val == "t" ? !t.Mute : val == "1") : false;
      float to = op == "set" && num ? Math.Max(0, Math.Min(100, k)) / 100f : op == "step" && num ? Math.Max(0, Math.Min(100, (int)Math.Round(t.Vol * 100) + k)) / 100f : -1;
      bool unmute = op == "mute" ? !want : to >= 0 && k > 0;
      Sessions((pid, sv) => {
        string n = NameOfPid(pid); if (!n.Equals(target, StringComparison.OrdinalIgnoreCase)) return;
        if (to >= 0) sv.SetMasterVolume(to, ref g);
        bool m; sv.GetMute(out m); bool ours; lock (muted) ours = muted.Contains(pid);
        if (op == "mute" && want) { sv.SetMute(true, ref g); lock (muted) { muted.Remove(pid); if (deuda.Remove(n)) Save(); } }   // (lo quiere así: se queda al volver)
        else if (unmute && m && !ours) {
          // (con el menú delante y el juego en pausa, el sonido le vuelve al volver al juego, como el resto de sus sesiones)
          if (t.Held) lock (muted) { muted.Add(pid); if (deuda.Add(n)) Save(); }
          else { sv.SetMute(false, ref g); lock (muted) if (deuda.Remove(n)) Save(); }
        }
      });
    }
    var order = new List<string>(); var rows = MixRows(order);
    var sb = new StringBuilder("mixer ");
    for (int i = 0; i < order.Count; i++) { Mix r = rows[order[i]]; if (i > 0) sb.Append('|'); sb.Append(order[i] + "/" + r.Title + "/" + (int)Math.Round(r.Vol * 100) + "/" + (r.Mute ? "1" : "0") + "/" + (r.On ? "1" : "0")); }
    return sb.ToString();
  }

  // ---------- el volumen de Windows (menú rápido y Ajustes › Sonido de Playnido) ----------
  [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioEndpointVolume {
    [PreserveSig] int RegisterControlChangeNotify(IntPtr n);
    [PreserveSig] int UnregisterControlChangeNotify(IntPtr n);
    [PreserveSig] int GetChannelCount(out uint n);
    [PreserveSig] int SetMasterVolumeLevel(float db, ref Guid ctx);
    [PreserveSig] int SetMasterVolumeLevelScalar(float v, ref Guid ctx);
    [PreserveSig] int GetMasterVolumeLevel(out float db);
    [PreserveSig] int GetMasterVolumeLevelScalar(out float v);
    [PreserveSig] int SetChannelVolumeLevel(uint ch, float db, ref Guid ctx);
    [PreserveSig] int SetChannelVolumeLevelScalar(uint ch, float v, ref Guid ctx);
    [PreserveSig] int GetChannelVolumeLevel(uint ch, out float db);
    [PreserveSig] int GetChannelVolumeLevelScalar(uint ch, out float v);
    [PreserveSig] int SetMute(bool m, ref Guid ctx);
    [PreserveSig] int GetMute(out bool m);
  }
  // «vol» (lo dice), «vol set 0-100», «vol step ±n», «vol mute 0/1/t»: responde «vol <0-100> <0/1>»
  public static string Volume(string arg) {
    string r = "vol -1 0";
    var th = new Thread(() => {
      try {
        var en = (IMMDeviceEnumerator)new MMDeviceEnumeratorCo();
        IMMDevice dev; if (en.GetDefaultAudioEndpoint(0, 1, out dev) != 0) return;   // eRender, eMultimedia
        Guid iid = new Guid("5CDF2C82-841E-4546-9722-0CF74078229A"); object o;
        if (dev.Activate(ref iid, 23, IntPtr.Zero, out o) != 0) return;
        var ev = (IAudioEndpointVolume)o; Guid g = Guid.Empty;
        float v; ev.GetMasterVolumeLevelScalar(out v); bool m; ev.GetMute(out m);
        string[] a = (arg ?? "").Trim().Split(' ');
        int n;
        if (a.Length >= 2 && a[0] == "set" && int.TryParse(a[1], out n)) { v = Math.Max(0, Math.Min(100, n)) / 100f; ev.SetMasterVolumeLevelScalar(v, ref g); if (m && n > 0) { m = false; ev.SetMute(false, ref g); } }
        else if (a.Length >= 2 && a[0] == "step" && int.TryParse(a[1], out n)) { v = Math.Max(0, Math.Min(100, (int)Math.Round(v * 100) + n)) / 100f; ev.SetMasterVolumeLevelScalar(v, ref g); if (m && n > 0) { m = false; ev.SetMute(false, ref g); } }
        else if (a.Length >= 2 && a[0] == "mute") { m = a[1] == "t" ? !m : a[1] == "1"; ev.SetMute(m, ref g); }
        ev.GetMasterVolumeLevelScalar(out v); ev.GetMute(out m);
        r = "vol " + (int)Math.Round(v * 100) + " " + (m ? 1 : 0);
        Marshal.ReleaseComObject(o); Marshal.ReleaseComObject(dev); Marshal.ReleaseComObject(en);
      } catch { }
    }) { IsBackground = true };
    th.SetApartmentState(ApartmentState.MTA); th.Start(); th.Join(3000);
    return r;
  }
}

// ---------- el juego quieto (sin leer el mando) mientras Playnido o su menú están delante ----------
static class Freeze {
  [DllImport("ntdll.dll")] static extern int NtSuspendProcess(IntPtr h);
  [DllImport("ntdll.dll")] static extern int NtResumeProcess(IntPtr h);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint a, bool inh, int pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  static readonly List<int> frozen = new List<int>();
  public static Action<string> Log;
  public static string File;   // (los congelados, por si pad.exe se cerrase de golpe: al volver a abrirse los reanuda)
  static void Save() { try { if (File != null) System.IO.File.WriteAllText(File, string.Join(",", frozen.ConvertAll(x => x.ToString()).ToArray())); } catch { } }
  public static void Recover() {
    try { if (File == null || !System.IO.File.Exists(File)) return; string t = System.IO.File.ReadAllText(File); System.IO.File.Delete(File);
      foreach (string x in t.Split(',')) { int pid; if (!int.TryParse(x.Trim(), out pid) || pid <= 4) continue; IntPtr h = OpenProcess(0x0800, false, pid); if (h == IntPtr.Zero) continue; try { NtResumeProcess(h); } finally { CloseHandle(h); } }
    } catch { }
  }
  public static void On(string arg) {
    lock (frozen) {
      foreach (string t in (arg ?? "").Split(',')) {
        int pid; if (!int.TryParse(t.Trim(), out pid) || pid <= 4 || frozen.Contains(pid)) continue;
        IntPtr h = OpenProcess(0x0800, false, pid);   // PROCESS_SUSPEND_RESUME
        if (h == IntPtr.Zero) continue;
        try { if (NtSuspendProcess(h) == 0) frozen.Add(pid); } finally { CloseHandle(h); }
      }
      Save();
      if (Log != null && frozen.Count > 0) Log("juego en pausa mientras Playnido está delante (" + frozen.Count + " procesos)");
    }
  }
  public static void Off() {
    lock (frozen) {
      foreach (int pid in frozen) { IntPtr h = OpenProcess(0x0800, false, pid); if (h == IntPtr.Zero) continue; try { NtResumeProcess(h); } finally { CloseHandle(h); } }
      if (Log != null && frozen.Count > 0) Log("juego reanudado");
      frozen.Clear();
      try { if (File != null) System.IO.File.Delete(File); } catch { }
    }
  }
}

// (10-12-2026, el usuario: «el botón del centro sigue sin ir bien para la consola») Windows 11 24H2 / 25H2 abre su vista de tareas al mantener
// el botón Xbox (~0,75 s): se llevaba el primer plano a mitad del botón PS de la PS5 por Remote Play (y a mitad de «mantener = volver a
// Playnido» con lo demás); pad.exe la cerraba con Esc, pero se veía y el botón podía leerse suelto desde ahí. Lo decide un ajuste de Windows
// por usuario: HKCU\Software\Microsoft\GameBar, valor NexusOpensTaskSwitcher (DWORD). Explorer (twinui.pcshell.dll) lo lee en cada pulsación
// larga: 0 = la pulsación larga va a la Game Bar, como antes de existir esa vista de tareas (con «abrir la Game Bar con el botón Xbox» quitado,
// no hace nada). Solo en el modo consola de Playnido («uimode 1»): se pone a 0 y se deja como estaba al volver al modo escritorio, al
// cerrarse Playnido, al apagar Windows o, si pad.exe se cerró de golpe, en cuanto vuelve a abrirse (lo de antes queda en tareas-xbox.txt
// de la carpeta de datos, como frozen.txt). Si alguien lo cambia entre medias, se deja lo suyo. No se toca con un perfil de pruebas
// (NEXO_USERDATA) ni en Windows anteriores a 24H2 (no abren esa vista con el mando). Prueba sin tocar el de verdad: pad.exe --tareastest
static class TareasXbox {
  public static string File;                                    // tareas-xbox.txt: «no» (no estaba), «sin-clave» (ni la clave) o el número de antes
  public static Action<string> Log = s => { };
  public static string Clave = @"Software\Microsoft\GameBar";   // (--tareastest usa otra)
  static bool prueba;                                           // (--tareastest: sin mirar el perfil ni la versión de Windows)
  const string Valor = "NexusOpensTaskSwitcher";
  static readonly object sync = new object();
  static bool puesto, avisado;
  static Microsoft.Win32.RegistryKey Hkcu { get { return Microsoft.Win32.Registry.CurrentUser; } }

  static string PorQueNo() {
    if (prueba) return null;
    if (string.IsNullOrEmpty(File)) return "sin carpeta de datos";
    if (!string.IsNullOrEmpty(Environment.GetEnvironmentVariable("NEXO_USERDATA"))) return "perfil de pruebas (NEXO_USERDATA)";
    try {
      using (var k = Microsoft.Win32.Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion")) {
        int b; if (k == null || !int.TryParse(Convert.ToString(k.GetValue("CurrentBuildNumber")), out b)) return "no se sabe la versión de Windows";
        if (b < 26100) return "Windows " + b + ": no abre la vista de tareas con el botón Xbox";
      }
    } catch (Exception e) { return "no se sabe la versión de Windows (" + e.Message + ")"; }
    return null;
  }

  // «uimode 1|0»
  public static void Consola(bool on) {
    lock (sync) {
      if (!on) { Dejar("modo escritorio"); return; }
      if (puesto) return;
      string no = PorQueNo();
      if (no != null) { if (!avisado) { avisado = true; Log("vista de tareas al mantener el botón Xbox: no se toca (" + no + ")"); } return; }
      try {
        string antes;
        using (var k = Hkcu.OpenSubKey(Clave, false)) {
          object v = k != null ? k.GetValue(Valor) : null;
          if (k == null) antes = "sin-clave";
          else if (v == null) antes = "no";
          else if (v is int) antes = ((int)v).ToString(System.Globalization.CultureInfo.InvariantCulture);
          else { if (!avisado) { avisado = true; Log("vista de tareas al mantener el botón Xbox: " + Valor + " no es un número: no se toca"); } return; }
        }
        puesto = true;
        if (antes == "0" && !System.IO.File.Exists(File)) { Log("modo consola: la vista de tareas al mantener el botón Xbox ya estaba quitada (" + Valor + " = 0, tuyo: no se toca)"); return; }
        // (primero se apunta lo de antes: si no se puede apuntar, no se cambia. Si ya estaba apuntado -no se pudo dejar como estaba-, vale lo apuntado)
        if (!System.IO.File.Exists(File)) System.IO.File.WriteAllText(File, antes);
        using (var k = Hkcu.CreateSubKey(Clave)) k.SetValue(Valor, 0, Microsoft.Win32.RegistryValueKind.DWord);
        Log("modo consola: Windows ya no abre su vista de tareas al mantener el botón Xbox (" + Valor + " = 0; antes: " +
            (antes == "no" ? "sin poner" : antes == "sin-clave" ? "sin la clave GameBar" : antes) + ")");
      } catch (Exception e) { puesto = false; Log("vista de tareas al mantener el botón Xbox: no se ha podido quitar (" + e.Message + ")"); }
    }
  }

  // Como estaba (lo de tareas-xbox.txt), si nadie lo ha cambiado entre medias
  public static void Dejar(string por) {
    lock (sync) {
      puesto = false;
      string antes = null;
      try { if (!string.IsNullOrEmpty(File) && System.IO.File.Exists(File)) antes = System.IO.File.ReadAllText(File).Trim(); } catch { }
      if (antes == null) return;
      try {
        bool suyo = false;
        using (var k = Hkcu.OpenSubKey(Clave, true)) {
          object v = k != null ? k.GetValue(Valor) : null;
          if (k != null && v is int && (int)v == 0) {
            int n;
            if (antes != "no" && antes != "sin-clave" && int.TryParse(antes, out n)) k.SetValue(Valor, n, Microsoft.Win32.RegistryValueKind.DWord);
            else k.DeleteValue(Valor, false);
          } else suyo = true;
        }
        if (antes == "sin-clave" && !suyo) {
          bool vacia;
          using (var k = Hkcu.OpenSubKey(Clave, false)) vacia = k != null && k.ValueCount == 0 && k.SubKeyCount == 0;
          if (vacia) Hkcu.DeleteSubKey(Clave, false);
        }
        System.IO.File.Delete(File);
        Log(suyo ? "vista de tareas al mantener el botón Xbox: alguien la ha cambiado mientras tanto, se deja así (" + por + ")"
                 : "vista de tareas al mantener el botón Xbox: como estaba (" + por + ")");
      } catch (Exception e) { Log("vista de tareas al mantener el botón Xbox: no se ha podido dejar como estaba (" + e.Message + "); se reintenta al volver a abrir pad.exe"); }
    }
  }

  // Al arrancar pad.exe: si el anterior se cerró de golpe con el ajuste quitado, como estaba (el modo consola lo vuelve a quitar enseguida)
  public static void Recover() { Dejar("pad.exe se había cerrado sin dejarlo como estaba"); }

  // pad.exe --tareastest: todo contra una clave de prueba (HKCU\Software\PlaynidoPruebaTareas, se borra al acabar), nunca la de verdad
  public static int Test() {
    const string Raiz = @"Software\PlaynidoPruebaTareas";
    prueba = true; Clave = Raiz + @"\GameBar";
    File = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "playnido-tareastest-" + System.Diagnostics.Process.GetCurrentProcess().Id + ".txt");
    Log = s => Console.WriteLine("  log: " + s);
    int fallos = 0;
    Func<object> val = () => { using (var k = Hkcu.OpenSubKey(Clave)) return k == null ? (object)"(sin clave)" : (k.GetValue(Valor) ?? "(sin valor)"); };
    Action<string, object> mira = (que, esperado) => { object v = val(); bool ok = Equals(Convert.ToString(v), Convert.ToString(esperado)); if (!ok) fallos++; Console.WriteLine((ok ? "OK    " : "FALLO ") + que + ": " + v + (ok ? "" : " (se esperaba " + esperado + ")")); };
    Action<string, bool> archivo = (que, debe) => { bool hay = System.IO.File.Exists(File); if (hay != debe) fallos++; Console.WriteLine((hay == debe ? "OK    " : "FALLO ") + que + ": archivo " + (hay ? "está" : "no está")); };
    Action<object> pon = v => { using (var k = Hkcu.CreateSubKey(Clave)) { if (v == null) k.DeleteValue(Valor, false); else k.SetValue(Valor, v, Microsoft.Win32.RegistryValueKind.DWord); } };
    Action reinicia = () => { puesto = false; avisado = false; };   // (otro pad.exe)
    try {
      try { Hkcu.DeleteSubKeyTree(Raiz, false); } catch { }
      Console.WriteLine("1. sin la clave GameBar");
      Consola(true); mira("modo consola", 0); archivo("modo consola", true);
      Dejar("prueba"); mira("al salir", "(sin clave)"); archivo("al salir", false);
      Console.WriteLine("2. clave sin el valor; uimode 1 dos veces");
      pon(null); Consola(true); Consola(true); mira("modo consola", 0);
      Consola(false); mira("modo escritorio", "(sin valor)"); archivo("modo escritorio", false);
      Console.WriteLine("3. valor 1");
      pon(1); Consola(true); mira("modo consola", 0); Dejar("prueba"); mira("al salir", 1);
      Console.WriteLine("4. pad.exe cerrado de golpe y vuelto a abrir");
      pon(null); Consola(true); mira("modo consola", 0); reinicia(); Recover(); mira("al volver a abrir", "(sin valor)"); archivo("al volver a abrir", false);
      Console.WriteLine("5. alguien lo cambia mientras tanto");
      pon(null); reinicia(); Consola(true); pon(1); Dejar("prueba"); mira("al salir", 1); archivo("al salir", false);
      Console.WriteLine("6. ya estaba a 0 (del usuario)");
      pon(0); reinicia(); Consola(true); archivo("modo consola", false); Dejar("prueba"); mira("al salir", 0);
      Console.WriteLine("7. no se puede apuntar lo de antes: no se cambia");
      pon(null); reinicia(); string f0 = File; File = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "playnido-no-existe-" + Guid.NewGuid().ToString("N"), "t.txt");
      Consola(true); mira("modo consola", "(sin valor)"); File = f0;
    } finally {
      try { Hkcu.DeleteSubKeyTree(Raiz, false); } catch { }
      try { System.IO.File.Delete(File); } catch { }
      using (var k = Hkcu.OpenSubKey(Raiz)) Console.WriteLine(k == null ? "clave de prueba borrada" : "¡la clave de prueba sigue ahí!");
    }
    Console.WriteLine(fallos == 0 ? "todo bien" : fallos + " fallos");
    return fallos;
  }
}
}
