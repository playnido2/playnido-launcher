// Lanzadores de los juegos (el de Rockstar, el de Paradox, el de 2K, el de CD Projekt…): al abrir un juego desde Playnido, si sale la
// ventana de un lanzador con su botón «Jugar», se esconde y se pulsa sola, sin que se vea. Si lo que pide es iniciar sesión, se enseña
// y sale el teclado de Playnido (con el mando: cruceta y A para escribir, stick izquierdo y gatillo derecho como ratón).
// Lo pide Playnido por la entrada de pad.exe («autoplay <carpeta del juego>», «autoplay stop») y pad.exe avisa por su salida:
//   «ap hide <hwnd>» (escondida: Playnido no la cuenta como el juego), «ap show <hwnd>» (no era un lanzador), «ap click <hwnd> <botón>»,
//   «ap login <hwnd>» (pide iniciar sesión: se enseña) y «ap loginend <hwnd>».
// Los botones se buscan con la accesibilidad de Windows (UI Automation), que llega a los de cualquier programa.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Automation;
using System.Windows.Forms;
using ConsoleEnhancer;

namespace Playnido {
static class AutoPlay {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] struct POINT { public int X, Y; }
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] static extern IntPtr GetWindowLongPtr(IntPtr h, int i);
  [DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")] static extern IntPtr SetWindowLongPtr(IntPtr h, int i, IntPtr v);
  [DllImport("user32.dll")] static extern bool SetLayeredWindowAttributes(IntPtr h, uint key, byte alpha, uint flags);
  [DllImport("user32.dll")] static extern bool GetLayeredWindowAttributes(IntPtr h, out uint key, out byte alpha, out uint flags);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] static extern bool ScreenToClient(IntPtr h, ref POINT p);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint acc, bool inh, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, int f, StringBuilder s, ref int n);

  public static Action<string> Say = s => { }, Log = s => { };

  // Las tiendas (sus ventanas no se tocan: Playnido ya se ocupa de la de Steam), Windows, Playnido y la consola
  static readonly Regex NoTocar = new Regex(@"\\(steam|steamwebhelper|epicgameslauncher|epicwebhelper|eadesktop|eabackgroundservice|origin|upc|ubisoftconnect|uplaywebcore|battle\.net|agent|blizzard.*|galaxyclient|galaxy.*|riotclient.*|playnido|electron|consoleenhancer|pad|explorer|searchhost|shellexperiencehost|startmenuexperiencehost|textinputhost|applicationframehost|systemsettings|lockapp|conhost|windowsterminal|taskmgr|gamebar.*|xboxpcapp.*)\.exe$", RegexOptions.IgnoreCase);
  // Programas que son lanzadores aunque no estén en la carpeta del juego (el de Rockstar, el de Paradox, el de 2K…)
  static readonly Regex EsLanzador = new Regex(@"(launcher|prelauncher|paradox|dowser|playgtav|rockstar|2k)[^\\]*\.exe$", RegexOptions.IgnoreCase);
  // Ventanas de motores de juego: esas son el juego, no se esconden nunca
  static readonly Regex DeJuego = new Regex(@"^(UnityWndClass|UnrealWindow|LaunchUnrealUWindowsClient|SDL_app|GLFW30|Valve001|CryENGINE|D3D Window|OgreD3D11Wnd|Direct3DWindowClass|FNA.*|MonoGame.*)$", RegexOptions.IgnoreCase);
  // El botón de jugar (sus nombres en los idiomas que más se ven)
  static readonly Regex Jugar = new Regex(@"^\W*(jugar|jugar ahora|play|play now|play game|launch|launch game|lanzar|iniciar|iniciar juego|start|start game|empezar|comenzar|continuar|continue|resume|reanudar|jouer|spielen|gioca|jogar)\W*$", RegexOptions.IgnoreCase);
  static readonly Regex Caption = new Regex(@"^(Minimize|Maximize|Restore|Close|Help|Minimize-Restore)$", RegexOptions.IgnoreCase);
  static readonly Regex Sesion = new Regex(@"contrase|password|e-?mail|correo|usuario|username|user name|iniciar sesi|sign ?in|log ?in|acceder|identif", RegexOptions.IgnoreCase);

  class Ven { public IntPtr H; public DateTime Seen; public bool Hidden, Clicked, Login, Done; public int Clicks; public DateTime ClickAt; public byte Alpha = 255; public bool WasLayered; }
  static readonly object lk = new object();
  static Thread th; static volatile int gen;
  static string dir = "";
  static HashSet<IntPtr> before = new HashSet<IntPtr>();
  static readonly Dictionary<IntPtr, Ven> vens = new Dictionary<IntPtr, Ven>();
  static DateTime until;

  public static void Start(string d) {
    Stop();
    dir = (d == "-" ? "" : d).Trim().TrimEnd('\\').ToLowerInvariant();
    if (dir.Length > 0) dir += "\\";
    before = new HashSet<IntPtr>(TopWindows());
    int g = ++gen;
    until = DateTime.UtcNow.AddSeconds(120);
    Log("lanzador: vigilando (carpeta del juego: " + (dir == "" ? "ninguna" : dir) + ")");
    th = new Thread(() => Loop(g)) { IsBackground = true };
    th.SetApartmentState(ApartmentState.STA);
    th.Start();
  }
  public static void Stop() {
    gen++;
    lock (lk) {
      foreach (var v in vens.Values) Release(v);
      vens.Clear();
    }
    Osk.AnyLogin = false; Osk.Ocultar();
  }
  // Una ventana escondida que sigue abierta al acabar se minimiza y se vuelve a hacer visible (así no queda una ventana invisible)
  static void Release(Ven v) {
    if (!v.Hidden || !IsWindow(v.H)) return;
    ShowWindow(v.H, 6);   // SW_MINIMIZE
    Unhide(v);
  }

  static List<IntPtr> TopWindows() {
    var l = new List<IntPtr>();
    EnumWindows((h, p) => { if (IsWindowVisible(h) && GetWindow(h, 4) == IntPtr.Zero) l.Add(h); return true; }, IntPtr.Zero);   // (GW_OWNER: solo las principales)
    return l;
  }
  static string ExeOf(IntPtr h) {
    uint pid; GetWindowThreadProcessId(h, out pid);
    IntPtr p = OpenProcess(0x1000, false, pid);
    if (p == IntPtr.Zero) return "";
    try { var sb = new StringBuilder(1024); int n = sb.Capacity; return QueryFullProcessImageName(p, 0, sb, ref n) ? sb.ToString() : ""; } finally { CloseHandle(p); }
  }
  // (¿es de un programa de la carpeta del juego que se ha abierto desde Playnido? -los avisos del juego, Apps.cs GameDlg-)
  public static void TestDir(string d) { dir = d.Trim().TrimEnd('\\').ToLowerInvariant() + "\\"; }   // (prueba: --gamedlgtest)
  public static bool InGameDir(IntPtr h) { string d = dir; if (d.Length <= 3) return false; string e = ExeOf(h); return e.Length > 0 && e.ToLowerInvariant().StartsWith(d) && !NoTocar.IsMatch(e); }
  static string ClassOf(IntPtr h) { var sb = new StringBuilder(128); GetClassName(h, sb, 128); return sb.ToString(); }

  static bool Candidate(IntPtr h) {
    if (IsIconic(h)) return false;
    RECT r; if (!GetWindowRect(h, out r)) return false;
    int w = r.R - r.L, hh = r.B - r.T, sw = GetSystemMetrics(0), sh = GetSystemMetrics(1);
    if (w < 250 || hh < 150) return false;
    if (w >= sw * 0.95 && hh >= sh * 0.95) return false;   // (a pantalla completa: el juego)
    if (DeJuego.IsMatch(ClassOf(h))) return false;
    string exe = ExeOf(h);
    if (exe == "" || NoTocar.IsMatch(exe)) return false;
    bool inDir = dir.Length > 3 && exe.ToLowerInvariant().StartsWith(dir);
    return inDir || (EsLanzador.IsMatch(exe) && !before.Contains(h));
  }

  const int GWL_EXSTYLE = -20, WS_EX_LAYERED = 0x80000;
  static void HideWin(Ven v) {
    if (v.Hidden) return;
    long ex = GetWindowLongPtr(v.H, GWL_EXSTYLE).ToInt64();
    v.WasLayered = (ex & WS_EX_LAYERED) != 0;
    if (v.WasLayered) { uint k, f; byte a; if (GetLayeredWindowAttributes(v.H, out k, out a, out f) && (f & 2) != 0) v.Alpha = a; }
    else SetWindowLongPtr(v.H, GWL_EXSTYLE, new IntPtr(ex | WS_EX_LAYERED));
    v.Hidden = SetLayeredWindowAttributes(v.H, 0, 0, 2);   // LWA_ALPHA: transparente del todo (sigue abierta y funcionando)
    if (!v.Hidden && !v.WasLayered) SetWindowLongPtr(v.H, GWL_EXSTYLE, new IntPtr(ex));
    if (v.Hidden) Say("ap hide " + v.H.ToInt64());
  }
  static void Unhide(Ven v) {
    if (!v.Hidden) return;
    SetLayeredWindowAttributes(v.H, 0, v.Alpha, 2);
    if (!v.WasLayered) { long ex = GetWindowLongPtr(v.H, GWL_EXSTYLE).ToInt64(); SetWindowLongPtr(v.H, GWL_EXSTYLE, new IntPtr(ex & ~WS_EX_LAYERED)); }
    v.Hidden = false;
  }
  public static void Front(IntPtr h) {
    if (IsIconic(h)) ShowWindow(h, 9);
    BringWindowToTop(h);
    if (SetForegroundWindow(h) && GetForegroundWindow() == h) return;
    keybd_event(0x12, 0, 0, Inj.Mark); keybd_event(0xE8, 0, 0, Inj.Mark); keybd_event(0xE8, 0, 2, Inj.Mark); keybd_event(0x12, 0, 2, Inj.Mark);   // (Alt con una tecla muda en medio: así la app de delante no abre su barra de menú)
    SetForegroundWindow(h);
  }

  static void Loop(int g) {
    while (g == gen && DateTime.UtcNow < until) {
      try {
        foreach (IntPtr h in TopWindows()) {
          if (g != gen) return;
          Ven v;
          lock (lk) vens.TryGetValue(h, out v);
          if (v == null) {
            if (!Candidate(h)) continue;
            v = new Ven { H = h, Seen = DateTime.UtcNow };
            lock (lk) vens[h] = v;
            HideWin(v);
            Log("lanzador: ventana «" + Title(h) + "» de " + System.IO.Path.GetFileName(ExeOf(h)) + (v.Hidden ? " (escondida)" : " (no se pudo esconder)"));
          }
          if (!v.Done) Look(v);
        }
        lock (lk) {
          foreach (var v in vens.Values) if (!v.Done && !IsWindow(v.H)) { v.Done = true; if (v.Login) { Osk.AnyLogin = false; Say("ap loginend " + v.H.ToInt64()); Osk.Ocultar(); } }
        }
      } catch (Exception e) { Log("lanzador: error " + e.Message); }
      Thread.Sleep(250);
    }
    if (g == gen) { Log("lanzador: fin de la vigilancia"); lock (lk) { foreach (var v in vens.Values) Release(v); } Osk.Ocultar(); }
  }
  static string Title(IntPtr h) { try { return AutomationElement.FromHandle(h).Current.Name; } catch { return ""; } }

  // Lo que hay en la ventana: su botón de jugar, campos para iniciar sesión, o nada (no es un lanzador: se enseña)
  static void Look(Ven v) {
    double age = (DateTime.UtcNow - v.Seen).TotalSeconds;
    AutomationElement root;
    try { root = AutomationElement.FromHandle(v.H); } catch { return; }
    AutomationElementCollection all;
    try {
      all = root.FindAll(TreeScope.Descendants, new OrCondition(
        new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button),
        new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Hyperlink),
        new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit),
        new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Text)));
    } catch { return; }
    AutomationElement play = null, firstEdit = null;
    int named = 0; bool pass = false, loginWords = false;
    foreach (AutomationElement e in all) {
      string n; ControlType ct; bool en, pw;
      // (12-12-2026) los botones de la barra de título de Windows (minimizar, maximizar, cerrar) no cuentan: con ellos una ventana sin nada
      // dentro que se pueda leer -el lanzador de Larian, un juego en ventana- «tenía nombres» y se quedaba escondida 25 s en vez de 3
      try { var c = e.Current; n = (c.Name ?? "").Trim(); ct = c.ControlType; en = c.IsEnabled; pw = c.IsPassword; if (ct == ControlType.Button && Caption.IsMatch(c.AutomationId ?? "")) continue; if (c.IsOffscreen && ct != ControlType.Edit) { if (n.Length > 0) named++; continue; } } catch { continue; }
      if (n.Length > 0) named++;
      if (ct == ControlType.Edit) {
        if (firstEdit == null) firstEdit = e;
        if (pw) pass = true;
        if (Sesion.IsMatch(n)) loginWords = true;
      } else if (Sesion.IsMatch(n) && n.Length < 40) loginWords = true;
      if ((ct == ControlType.Button || ct == ControlType.Hyperlink) && en && play == null && Jugar.IsMatch(n)) play = e;
    }
    bool login = pass || (firstEdit != null && loginWords && play == null);
    if (login && !v.Login) {
      v.Login = true; Unhide(v); Front(v.H);
      until = DateTime.UtcNow.AddMinutes(10);
      try { if (firstEdit != null) firstEdit.SetFocus(); } catch { }
      Osk.AnyLogin = true; Say("ap login " + v.H.ToInt64()); Log("lanzador: pide iniciar sesión: se enseña con el teclado");
      Osk.Show(v.H);
      return;
    }
    if (v.Login) {
      if (!login) {   // ya ha iniciado sesión: se vuelve a esconder y se sigue buscando el botón de jugar
        v.Login = false; Osk.AnyLogin = false; Osk.Ocultar(); Say("ap loginend " + v.H.ToInt64()); HideWin(v); v.Seen = DateTime.UtcNow;
        until = DateTime.UtcNow.AddSeconds(120);
      }
      return;
    }
    if (play != null) {
      if (v.Clicks > 0 && (DateTime.UtcNow - v.ClickAt).TotalSeconds < 5) return;   // (le da tiempo a reaccionar)
      // (12-12-2026) pulsado 3 veces y su botón de jugar sigue ahí 12 s después: algo lo para (un aviso suyo, como el «los datos no
      // coinciden» del de Larian). Antes se quedaba escondido sin que se viera nada; ahora se enseña, con el mando (PadFor)
      if (v.Clicks >= 3) {
        if ((DateTime.UtcNow - v.ClickAt).TotalSeconds > 12) {
          v.Done = true; Unhide(v); Say("ap show " + v.H.ToInt64());
          Log("lanzador: «" + Title(v.H) + "» pulsado 3 veces y sigue ahí: se enseña");
          PadFor(v);
        }
        return;
      }
      string name; try { name = play.Current.Name.Trim(); } catch { name = "?"; }
      Thread.Sleep(v.Clicks == 0 ? 400 : 0);   // (que termine de cargar)
      bool ok = Press(v.H, play);
      v.Clicks++; v.ClickAt = DateTime.UtcNow; v.Clicked = true;
      Say("ap click " + v.H.ToInt64() + " " + name); Log("lanzador: pulsado «" + name + "»" + (ok ? "" : " (con clic)"));
      return;
    }
    if (v.Clicked) return;
    // Nada que se pueda pulsar: si no tiene ni un nombre en 3 s, no es un lanzador (un juego en ventana); si los tiene pero no hay
    // botón de jugar en 25 s, se enseña para que lo veas tú
    if ((named == 0 && age > 3) || age > 25) {
      v.Done = true; Unhide(v); Say("ap show " + v.H.ToInt64());
      Log("lanzador: «" + Title(v.H) + "» " + (named == 0 ? "no es un lanzador (se enseña)" : "sin botón de jugar: se enseña"));
      PadFor(v);
    }
  }
  // (12-12-2026, el usuario: «en el launcher de Larian salta una notificación que pone "los datos no coinciden" y no puedo quitarla porque no
  // puedo controlarlo con el mando») lo que se enseña sin haber encontrado «Jugar» y es de un lanzador de verdad (por su .exe: el de Larian es
  // <juego>\Launcher\LariLauncher.exe y no deja ver sus botones a la accesibilidad, así que salía como «no es un lanzador»): Playnido le pone
  // el mando como en las apps («ap pad <hwnd>» → «apphwnd +<hwnd>»). Nunca una ventana de motor de juego (DeJuego) ni la de un juego cuyo
  // .exe no lo parezca
  static readonly Regex PareceLanzador = new Regex(@"\\[^\\]*(launcher|patcher|bootstrap|dowser|playgtav|playrdr2)[^\\]*\.exe$|\\lari[^\\]*\.exe$|\\launcher\\[^\\]*\.exe$", RegexOptions.IgnoreCase);
  static void PadFor(Ven v) {
    try {
      string exe = ExeOf(v.H);
      if (exe.Length == 0 || !IsWindow(v.H) || DeJuego.IsMatch(ClassOf(v.H)) || !PareceLanzador.IsMatch(exe)) return;
      Say("ap pad " + v.H.ToInt64());
      Log("lanzador: «" + Title(v.H) + "» de " + System.IO.Path.GetFileName(exe) + ": con el mando, como las apps");
    } catch { }
  }
  static bool Press(IntPtr h, AutomationElement e) {
    try { object p; if (e.TryGetCurrentPattern(InvokePattern.Pattern, out p)) { ((InvokePattern)p).Invoke(); return true; } } catch { }
    try {   // sin «Invoke»: un clic en su centro, mandado a la ventana (está escondida, así no hace falta el ratón)
      var r = e.Current.BoundingRectangle;
      var pt = new POINT { X = (int)(r.Left + r.Width / 2), Y = (int)(r.Top + r.Height / 2) };
      ScreenToClient(h, ref pt);
      var lp = new IntPtr((pt.Y << 16) | (pt.X & 0xFFFF));
      PostMessage(h, 0x0200, IntPtr.Zero, lp); PostMessage(h, 0x0201, new IntPtr(1), lp); PostMessage(h, 0x0202, IntPtr.Zero, lp);
    } catch { }
    return false;
  }

  // El mando, mientras está el teclado (lo llama el bucle de pad.exe en cada lectura)
  public static void Feed(PadSnapshot s) { Osk.Feed(s); }
}

// ---------- el teclado en pantalla (encima de todo, sin quitar el foco a la ventana en la que se escribe) ----------
sealed class Osk : Form {
  [DllImport("user32.dll")] static extern uint SendInput(uint n, INPUT[] i, int size);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out Pt p);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern void mouse_event(uint f, int x, int y, int d, UIntPtr e);
  [StructLayout(LayoutKind.Sequential)] struct Pt { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] struct INPUT { [FieldOffset(0)] public uint type; [FieldOffset(8)] public KEYBDINPUT ki; [FieldOffset(8)] public long pad0; [FieldOffset(16)] public long pad1; [FieldOffset(24)] public long pad2; [FieldOffset(32)] public long pad3; }

  static Osk me; static Thread ui; static volatile bool on;
  // (el modo mando de las apps, Apps.cs, se calla mientras está el teclado)
  // (13-12-2026, el usuario: «no se me cierra el teclado en Key4Games al darle al Enter ni al B del mando») el botón que cierra el teclado
  // -B, Start, ⏎- lo leía también, en la misma lectura del mando, el modo de la app (Apps.cs, que va después): B cerraba además la ventana
  // de la tienda o mandaba Esc, Start daba otro Intro y A en ⏎ volvía a pulsar el campo de texto, que volvía a abrir el teclado. Ese botón
  // es solo del teclado: un momento después de cerrarse, el modo de la app sigue callado (y lo que siga apretado ya no cuenta)
  static DateTime offAt = DateTime.MinValue;
  public static bool On { get { return on || (DateTime.UtcNow - offAt).TotalMilliseconds < 250; } }
  static readonly string[][] LOW = {
    new[] { "1","2","3","4","5","6","7","8","9","0","@" },
    new[] { "q","w","e","r","t","y","u","i","o","p","⌫" },
    new[] { "a","s","d","f","g","h","j","k","l","ñ","⏎" },
    new[] { "⇧","z","x","c","v","b","n","m",".","-","_" },
    new[] { ".com","espacio","Tab ⇥","Ocultar" } };
  static readonly string[][] SYM = {
    new[] { "!","\"","#","$","%","&","/","(",")","=","?" },
    new[] { "+","*","¿","¡","'","[","]","{","}","\\","⌫" },
    new[] { "<",">",";",":",",","|","~","^","`","€","⏎" },
    new[] { "⇧","á","é","í","ó","ú","ü","ç","ª","º","·" },
    new[] { ".com","espacio","Tab ⇥","Ocultar" } };
  static int r, c; static bool shift, sym;

  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  // (en la pantalla de la ventana en la que se escribe: con 2 o más pantallas salía siempre en la principal. Por monitor: nítido con
  // cualquier escala)
  public static void Show(IntPtr target) { Show(target, Rectangle.Empty); }
  // (avoid: dónde está el campo en el que se escribe, en la pantalla: el teclado no lo tapa -arriba si el campo está abajo-)
  static Rectangle avoid;
  public static void Show(IntPtr target, Rectangle avoidRect) {
    if (ui == null) {
      ui = new Thread(() => { try { Nav.SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch { } me = new Osk(); Application.Run(me); }) { IsBackground = true };
      ui.SetApartmentState(ApartmentState.STA); ui.Start();
      for (int i = 0; i < 100 && (me == null || !me.IsHandleCreated); i++) Thread.Sleep(20);
    }
    on = true; r = 1; c = 0; avoid = avoidRect; shown = null; Peek();
    IntPtr w = target != IntPtr.Zero ? target : GetForegroundWindow();
    try { me.BeginInvoke((Action)(() => { try { me.Place(w); me.Visible = true; me.Invalidate(); } catch { } })); } catch { }
  }
  // (10-12-2026) otra vez encima de todo, sin activarse: la consola con la mejora de imagen (WebTop, Apps.cs) se pone encima al subirla
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint f);
  public static void Raise() {
    if (!on || me == null || !me.IsHandleCreated) return;
    try { me.BeginInvoke((Action)(() => { try { if (me.Visible) SetWindowPos(me.Handle, new IntPtr(-1), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010); } catch { } })); } catch { }
  }
  public static void Ocultar() {
    if (on) offAt = DateTime.UtcNow;
    on = false;
    try { if (me != null && me.IsHandleCreated) me.BeginInvoke((Action)(() => me.Visible = false)); } catch { }
  }

  Osk() {
    FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; TopMost = true; StartPosition = FormStartPosition.Manual;
    BackColor = Color.FromArgb(16, 21, 31); DoubleBuffered = true;
    Load += (s, e) => { Visible = false; };
    var h = Handle;   // (crea la ventana ya)
  }
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams { get { var p = base.CreateParams; p.ExStyle |= 0x08000000 | 0x00000008 | 0x00000080; return p; } }   // NOACTIVATE, TOPMOST, TOOLWINDOW
  void Place(IntPtr hw) {
    var sc = (hw != IntPtr.Zero ? Screen.FromHandle(hw) : Screen.FromPoint(new Point(0, 0))).Bounds;
    int w = Math.Min(sc.Width - 40, (int)(sc.Width * 0.58)), h = (int)(w * 0.44);
    var at = new Rectangle(sc.Left + (sc.Width - w) / 2, sc.Bottom - h - (int)(sc.Height * 0.04), w, h);
    // (13-12-2026, el usuario: «no se ve bien cómo escribo el correo») el campo quedaba debajo del teclado: si lo tapa, el teclado va arriba
    if (!avoid.IsEmpty && at.IntersectsWith(avoid)) { var up = at; up.Y = sc.Top + (int)(sc.Height * 0.04); var a1 = Rectangle.Intersect(at, avoid); var a2 = Rectangle.Intersect(up, avoid); if ((long)a2.Width * a2.Height < (long)a1.Width * a1.Height) at = up; }
    Bounds = at;
    using (var gp = new System.Drawing.Drawing2D.GraphicsPath()) {
      int rad = h / 12; var b = new Rectangle(0, 0, w, h);
      gp.AddArc(b.Left, b.Top, rad * 2, rad * 2, 180, 90); gp.AddArc(b.Right - rad * 2, b.Top, rad * 2, rad * 2, 270, 90);
      gp.AddArc(b.Right - rad * 2, b.Bottom - rad * 2, rad * 2, rad * 2, 0, 90); gp.AddArc(b.Left, b.Bottom - rad * 2, rad * 2, rad * 2, 90, 90);
      gp.CloseFigure(); Region = new Region(gp);
    }
  }
  static string[][] Keys { get { return sym ? SYM : LOW; } }
  static string Label(string k) { return k.Length == 1 && shift && !sym ? k.ToUpperInvariant() : k; }
  // (lo que se lee en las teclas: «espacio» y «Ocultar», en el idioma de Playnido)
  static string Cap(string k) { return k == "espacio" ? Tx.T("osk.space", k) : k == "Ocultar" ? Tx.T("osk.hide", k) : Label(k); }

  protected override void OnPaint(PaintEventArgs e) {
    var g = e.Graphics; g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias; g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
    int W = ClientSize.Width, H = ClientSize.Height, pad = W / 60, hintH = H / 10;
    // (arriba, lo que hay escrito en el campo -leído con la accesibilidad de Windows; una contraseña, con puntos-: se ve lo que se escribe
    // aunque la web lo tape, lo autocomplete o lo pinte mal)
    int lineH = H / 8;
    int rows = 5, rowH = (H - pad * 2 - hintH - lineH) / rows, top = pad + lineH;
    using (var f = new Font("Segoe UI Semibold", rowH * 0.32f, GraphicsUnit.Pixel))
    using (var fs = new Font("Segoe UI", hintH * 0.42f, GraphicsUnit.Pixel))
    using (var kb = new SolidBrush(Color.FromArgb(34, 41, 56))) using (var sb = new SolidBrush(Color.FromArgb(122, 162, 255)))
    using (var tw = new SolidBrush(Color.FromArgb(243, 246, 251))) using (var tk = new SolidBrush(Color.FromArgb(5, 7, 11))) using (var mu = new SolidBrush(Color.FromArgb(170, 180, 200))) {
      using (var lf = new Font("Segoe UI", lineH * 0.46f, GraphicsUnit.Pixel)) using (var lb = new SolidBrush(Color.FromArgb(8, 11, 17))) {
        var lr = new Rectangle(pad + 3, pad, W - pad * 2 - 6, lineH - 6);
        using (var gp = Round(lr, lineH / 5)) g.FillPath(lb, gp);
        string t = shown ?? ""; var inner = Rectangle.Inflate(lr, -lineH / 3, 0);
        // (lo último escrito, siempre a la vista: si no cabe, se corta por delante)
        while (t.Length > 1 && g.MeasureString(t + "|", lf).Width > inner.Width) t = t.Substring(1);
        if (t.Length > 0 && t != (shown ?? "")) t = "…" + t.Substring(Math.Min(1, t.Length));
        g.DrawString(t + "|", lf, tw, inner, new StringFormat { Alignment = StringAlignment.Near, LineAlignment = StringAlignment.Center, FormatFlags = StringFormatFlags.NoWrap });
      }
      var ks = Keys;
      for (int i = 0; i < ks.Length; i++) {
        int n = ks[i].Length, kw = (W - pad * 2) / (i == 4 ? 11 : n);
        int x = pad;
        for (int j = 0; j < n; j++) {
          int span = i == 4 ? (j == 1 ? 5 : 2) : 1;
          var rc = new Rectangle(x + 3, top + i * rowH + 3, kw * span - 6, rowH - 6);
          bool sel = i == r && j == c, act = (ks[i][j] == "⇧" && shift);
          using (var gp = Round(rc, rowH / 5)) g.FillPath(sel ? sb : act ? new SolidBrush(Color.FromArgb(70, 90, 140)) : kb, gp);
          var sfm = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center };
          g.DrawString(Cap(ks[i][j]), f, sel ? tk : tw, rc, sfm);
          x += kw * span;
        }
      }
      var hr = new Rectangle(pad, H - hintH - pad / 2, W - pad * 2, hintH);
      g.DrawString(Tx.T("osk.hint", "A escribir · X borrar · Y espacio · LB / RB mover · LT mayús. · RT símbolos · Start Intro · B cerrar · Stick izq. + L3: ratón"), fs, mu, hr, new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center });
    }
  }
  static System.Drawing.Drawing2D.GraphicsPath Round(Rectangle b, int rad) {
    var gp = new System.Drawing.Drawing2D.GraphicsPath(); int d = rad * 2;
    gp.AddArc(b.Left, b.Top, d, d, 180, 90); gp.AddArc(b.Right - d, b.Top, d, d, 270, 90);
    gp.AddArc(b.Right - d, b.Bottom - d, d, d, 0, 90); gp.AddArc(b.Left, b.Bottom - d, d, d, 90, 90); gp.CloseFigure(); return gp;
  }

  // ---- lo que hay escrito en el campo que tiene el foco (tras cada tecla; fuera del hilo del teclado: la accesibilidad puede tardar) ----
  static volatile string shown; static int peekGen;
  static void Peek() {
    int g = Interlocked.Increment(ref peekGen);
    ThreadPool.QueueUserWorkItem(_ => {
      Thread.Sleep(90);   // (que la web haya cogido la tecla)
      if (g != Volatile.Read(ref peekGen)) return;
      string t = null;
      try {
        var e = AutomationElement.FocusedElement; object p;
        if (e != null && e.TryGetCurrentPattern(ValuePattern.Pattern, out p)) {
          string v = ((ValuePattern)p).Current.Value ?? "";
          t = e.Current.IsPassword ? new string('•', v.Length) : v.Replace("\r", " ").Replace("\n", " ");
        }
      } catch { }
      if (g != Volatile.Read(ref peekGen)) return;
      shown = t; Redraw();
    });
  }
  // ---- escribir en la ventana que tiene el foco ----
  static void Uni(string s) {
    foreach (char ch in s) {
      var a = new INPUT[2];
      a[0].type = 1; a[0].ki = new KEYBDINPUT { scan = ch, flags = 4, extra = Inj.MarkPtr };
      a[1].type = 1; a[1].ki = new KEYBDINPUT { scan = ch, flags = 4 | 2, extra = Inj.MarkPtr };
      SendInput(2, a, Marshal.SizeOf(typeof(INPUT)));
    }
  }
  static void Vk(ushort vk, bool withShift = false, bool ext = false) {
    var l = new List<INPUT>(); uint e = ext ? 1u : 0u;
    if (withShift) l.Add(new INPUT { type = 1, ki = new KEYBDINPUT { vk = 0x10, extra = Inj.MarkPtr } });
    l.Add(new INPUT { type = 1, ki = new KEYBDINPUT { vk = vk, flags = e, extra = Inj.MarkPtr } });
    l.Add(new INPUT { type = 1, ki = new KEYBDINPUT { vk = vk, flags = e | 2, extra = Inj.MarkPtr } });
    if (withShift) l.Add(new INPUT { type = 1, ki = new KEYBDINPUT { vk = 0x10, flags = 2, extra = Inj.MarkPtr } });
    SendInput((uint)l.Count, l.ToArray(), Marshal.SizeOf(typeof(INPUT)));
  }
  static void Press() {
    string k = Keys[r][c];
    switch (k) {
      case "⌫": Vk(0x08); break;
      case "⏎": Vk(0x0D); Ocultar(); return;   // (Intro: escrito, y el teclado se va, como en las consolas)
      case "⇧": shift = !shift; break;
      case "espacio": Uni(" "); break;
      case "Tab ⇥": Vk(0x09); break;
      case "Ocultar": Ocultar(); return;
      default: Uni(Label(k)); if (shift && k.Length == 1 && !sym) shift = false; break;
    }
    Peek(); Redraw();
  }
  static void Redraw() { try { if (me != null) me.BeginInvoke((Action)(() => me.Invalidate())); } catch { } }
  static void Mover(int dr, int dc) {
    int nr = Math.Max(0, Math.Min(Keys.Length - 1, r + dr));
    if (nr != r) {   // al cambiar de fila se queda en la tecla que hay más o menos encima
      double pos = Col(r, c); r = nr; int best = 0; double bd = 1e9;
      for (int j = 0; j < Keys[r].Length; j++) { double d = Math.Abs(Col(r, j) - pos); if (d < bd) { bd = d; best = j; } }
      c = best;
    } else c = (c + dc + Keys[r].Length) % Keys[r].Length;
    Redraw();
  }
  static double Col(int row, int j) { if (row != 4) return j + 0.5; int[] st = { 0, 2, 7, 9 }, sp = { 2, 5, 2, 2 }; return st[j] + sp[j] / 2.0; }

  static uint prev; static DateTime rep = DateTime.MinValue, bsRep = DateTime.MinValue; static uint held; static bool ltPrev, rtPrev, l3Down; static double mx, my;
  public static void Feed(PadSnapshot s) {
    if (!on && (s.Buttons & PadBtn.View) != 0 && (prev & PadBtn.View) == 0 && me != null && me.Visible == false && AnyLogin) { Show(IntPtr.Zero); }
    if (!on) { prev = s.Buttons; return; }
    uint b = s.Buttons, down = b & ~prev; DateTime now = DateTime.UtcNow;
    uint dir = b & PadBtn.Dpad;
    if ((down & PadBtn.Dpad) != 0) { held = dir; rep = now.AddMilliseconds(380); Step(down); }
    else if (dir != 0 && dir == held && now >= rep) { rep = now.AddMilliseconds(85); Step(dir); }
    // Como en las consolas: A escribir · X borrar (mantener: sigue borrando) · Y espacio · LB / RB mover el cursor del texto ·
    // LT mayúsculas · RT símbolos · Start Intro (y se cierra) · B o Vista cerrar
    if ((down & PadBtn.A) != 0) Press();
    if ((down & PadBtn.X) != 0) { Vk(0x08); bsRep = now.AddMilliseconds(420); Peek(); }
    else if ((b & PadBtn.X) != 0 && now >= bsRep) { Vk(0x08); bsRep = now.AddMilliseconds(70); Peek(); }
    if ((down & PadBtn.Y) != 0) { Uni(" "); Peek(); }
    if ((down & PadBtn.LB) != 0) Vk(0x25, false, true);
    if ((down & PadBtn.RB) != 0) Vk(0x27, false, true);
    bool lt = s.LT > 120, rt = s.RT > 120;
    if (lt && !ltPrev) { shift = !shift; Redraw(); }
    if (rt && !rtPrev) { sym = !sym; c = Math.Min(c, Keys[r].Length - 1); Redraw(); }
    ltPrev = lt; rtPrev = rt;
    if ((down & PadBtn.Start) != 0) { Vk(0x0D); Ocultar(); }
    if ((down & (PadBtn.B | PadBtn.View)) != 0) { if (l3Down) { mouse_event(0x0004, 0, 0, 0, Inj.Mark); l3Down = false; } Ocultar(); prev = b; return; }
    // stick izquierdo = ratón, gatillo derecho = clic
    double ax = s.LX / 32768.0, ay = -s.LY / 32768.0;
    if (Math.Abs(ax) < 0.18) ax = 0; if (Math.Abs(ay) < 0.18) ay = 0;
    if (ax != 0 || ay != 0) {
      Pt p; GetCursorPos(out p);
      double sp = 22 * Screen.PrimaryScreen.Bounds.Width / 1920.0;
      mx += ax * Math.Abs(ax) * sp; my += ay * Math.Abs(ay) * sp;
      int dx = (int)mx, dy = (int)my; mx -= dx; my -= dy;
      if (dx != 0 || dy != 0) SetCursorPos(p.X + dx, p.Y + dy);
    }
    // L3 (pulsar el stick) = clic
    bool l3 = (b & PadBtn.L3) != 0;
    if (l3 && !l3Down) { mouse_event(0x0002, 0, 0, 0, Inj.Mark); l3Down = true; }
    if (!l3 && l3Down) { mouse_event(0x0004, 0, 0, 0, Inj.Mark); l3Down = false; }
    prev = b;
  }
  // (prueba: «pad.exe --osktest=<foto.png>». Sin enseñarlo ni mandar teclas: dónde va con el campo abajo y arriba, que B lo cierra y su
  // botón no le llega al modo de la app en esa lectura, y una foto con un correo escrito. Salida = fallos)
  public static int Test(string png) {
    int bad = 0; Action<bool, string> ok = (v, n) => { Console.WriteLine((v ? "bien: " : "MAL: ") + n); if (!v) bad++; };
    me = new Osk(); var sc = Screen.PrimaryScreen.Bounds;
    avoid = new Rectangle(sc.Left + sc.Width / 3, sc.Bottom - sc.Height / 5, sc.Width / 3, sc.Height / 20); me.Place(IntPtr.Zero);
    ok(me.Bounds.Top < sc.Top + sc.Height / 10, "campo abajo: el teclado va arriba (" + me.Bounds + ")");
    avoid = new Rectangle(sc.Left + sc.Width / 3, sc.Top + sc.Height / 6, sc.Width / 3, sc.Height / 20); me.Place(IntPtr.Zero);
    ok(me.Bounds.Bottom > sc.Bottom - sc.Height / 10, "campo arriba: el teclado va abajo (" + me.Bounds + ")");
    avoid = Rectangle.Empty; me.Place(IntPtr.Zero);
    ok(me.Bounds.Bottom > sc.Bottom - sc.Height / 10, "sin campo: abajo, como siempre");
    on = true; prev = 0; var s = new PadSnapshot(); Feed(s);
    s.Buttons = PadBtn.B; Feed(s);
    ok(!on, "B cierra el teclado");
    ok(On, "en esa misma lectura el modo de la app no ve la B (no cierra la tienda ni manda Esc)");
    Thread.Sleep(300); ok(!On, "300 ms después, el mando vuelve a la app");
    shown = "jugadora22@ejemplo.com"; sym = false; shift = false; r = 0; c = 10;
    using (var b = new Bitmap(me.Width, me.Height)) { me.DrawToBitmap(b, new Rectangle(0, 0, me.Width, me.Height)); b.Save(png); }
    Console.WriteLine("foto: " + png);
    return bad;
  }
  public static volatile bool AnyLogin;
  static void Step(uint d) {
    if ((d & PadBtn.Up) != 0) Mover(-1, 0); else if ((d & PadBtn.Down) != 0) Mover(1, 0);
    else if ((d & PadBtn.Left) != 0) Mover(0, -1); else if ((d & PadBtn.Right) != 0) Mover(0, 1);
  }
}
}

namespace Playnido {
// La dirección de la página que se ve en una ventana de Chrome / Edge (su barra de direcciones, con UI Automation): para crear un
// acceso directo desde el menú rápido. «url <hwnd>» → «url <dirección>» (vacío si no hay)
static class PageUrl {
  public static string Get(System.IntPtr h) {
    string r = "";
    var th = new System.Threading.Thread(() => {
      try {
        var root = System.Windows.Automation.AutomationElement.FromHandle(h);
        var cond = new System.Windows.Automation.PropertyCondition(System.Windows.Automation.AutomationElement.ControlTypeProperty, System.Windows.Automation.ControlType.Edit);
        var e = root.FindFirst(System.Windows.Automation.TreeScope.Descendants, cond);
        object p;
        if (e != null && e.TryGetCurrentPattern(System.Windows.Automation.ValuePattern.Pattern, out p)) r = ((System.Windows.Automation.ValuePattern)p).Current.Value ?? "";
      } catch { }
    }) { IsBackground = true };
    th.SetApartmentState(System.Threading.ApartmentState.MTA); th.Start(); th.Join(4000);
    return r.Replace("\r", "").Replace("\n", "");
  }
}
}
