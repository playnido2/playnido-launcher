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
    if (code >= 0 && NoShrink && Shrink((KB)Marshal.PtrToStructure(l, typeof(KB)), w.ToInt32())) return new IntPtr(1);
    if (code >= 0 && On) {
      var k = (KB)Marshal.PtrToStructure(l, typeof(KB));
      if ((k.flags & 0x10) != 0 && k.extra != Inj.Mark) { Count(); return new IntPtr(1); }   // LLKHF_INJECTED y sin la marca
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
  static readonly Dictionary<uint, string> pidName = new Dictionary<uint, string>();

  public static void SetNames(string csv) {
    lock (sync) { names.Clear(); foreach (string n in (csv ?? "").Split(',')) { string t = n.Trim(); if (t.Length > 0) names.Add(t); } }
  }
  public static void Hwnd(string arg) {
    if (string.IsNullOrEmpty(arg)) return;
    long h; bool add = arg[0] != '-';
    if (!long.TryParse(arg.TrimStart('+', '-'), out h)) return;
    lock (sync) { if (add) hwnds.Add(h); else { hwnds.Remove(h); tvs.Remove(h); owns.Remove(h); } }
  }
  public static void Own(string arg) {
    Hwnd(arg);
    long h; if (!string.IsNullOrEmpty(arg) && arg[0] != '-' && long.TryParse(arg.TrimStart('+'), out h)) lock (sync) owns.Add(h);
  }
  public static void Tv(string arg) {
    Hwnd(arg);
    long h; if (!string.IsNullOrEmpty(arg) && arg[0] != '-' && long.TryParse(arg.TrimStart('+'), out h)) lock (sync) tvs.Add(h);
  }
  static string NameOf(uint pid) {
    string n;
    lock (sync) if (pidName.TryGetValue(pid, out n)) return n;
    try { n = System.Diagnostics.Process.GetProcessById((int)pid).ProcessName; } catch { n = ""; }
    lock (sync) { if (pidName.Count > 400) pidName.Clear(); pidName[pid] = n; }
    return n;
  }
  // ¿La ventana de delante es de una app de Playnido? (root: su ventana principal; tv: de una web para teles)
  static bool AppFront(out IntPtr root, out bool tv, out bool own) {
    root = IntPtr.Zero; tv = false; own = false;
    IntPtr fg = GetForegroundWindow();
    if (fg == IntPtr.Zero) return false;
    root = GetAncestor(fg, 2);   // GA_ROOT
    if (root == IntPtr.Zero) root = fg;
    lock (sync) {
      tv = tvs.Contains(fg.ToInt64()) || tvs.Contains(root.ToInt64());
      own = owns.Contains(fg.ToInt64()) || owns.Contains(root.ToInt64());
      if (hwnds.Contains(fg.ToInt64()) || hwnds.Contains(root.ToInt64())) return true; if (names.Count == 0) return false;
    }
    uint pid; GetWindowThreadProcessId(fg, out pid);
    string n = NameOf(pid);
    lock (sync) return n.Length > 0 && names.Contains(n);
  }

  // Lo que hace el mando en la app de delante: nada · ratón · tele (flechas e Intro: webs para teles) · sin ratón (el recuadro, Nav.cs) ·
  // página (sin ratón en una ventana de Playnido: lo lleva su página; aquí nada, pero Joyxoff sigue sin llegar)
  const int NONE = 0, MOUSE = 1, TV = 2, NAV = 3, PAGE = 4;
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
    try { Feed2(s, guideHeld); }
    finally { if (old != IntPtr.Zero) try { SetThreadDpiAwarenessContext(old); } catch { } }
  }
  static void Feed2(PadSnapshot s, bool guideHeld) {
    DateTime now = DateTime.UtcNow;
    if (QcOpen) { if (mode != NONE) SetMode(NONE, IntPtr.Zero, s); want = NONE; prev = s.Buttons; return; }
    if (now >= nextCheck) {
      nextCheck = now.AddMilliseconds(150);
      IntPtr root = IntPtr.Zero; bool tv = false, own = false, a = false;
      try { a = AppFront(out root, out tv, out own); } catch { }
      want = !a ? NONE : tv ? TV : Enabled ? MOUSE : own ? PAGE : NAV; wantWin = a ? root : IntPtr.Zero;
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
    }
    if (want != mode || (want != NONE && wantWin != modeWin)) {
      if (want == NONE || mode != NONE || ConsoleUi || (!guideHeld && Touched(s))) { SetMode(want, wantWin, s); prev = s.Buttons; return; }
    }
    if (mode == NONE || mode == PAGE || Osk.On || guideHeld) { prev = s.Buttons; if (mode == MOUSE && (Osk.On || guideHeld)) { parked = false; seenOk = false; } return; }
    if (mode == NAV) { FeedNav(s, now); return; }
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
    if ((down & PadBtn.B) != 0) Key(0x1B);                       // Esc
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
    trig = (s.LT > 140 ? 0x0400u : 0) | (s.RT > 140 ? 0x0800u : 0);   // (un gatillo que ya estaba apretado no cuenta)
    if (m == NONE) { monB = Rectangle.Empty; return; }
    try { monB = Screen.FromHandle(root).Bounds; } catch { monB = Rectangle.Empty; }
    if (m == NAV) { Nav.Enter(root); ParkAway(root); }
    if (m != was) {
      Log(m == TV ? "mando como en una tele en una app" : m == MOUSE ? "mando como ratón en una app" : m == PAGE ? "mando sin ratón en una app de Playnido: lo lleva su página" : "mando sin ratón en una app: un recuadro por sus botones");
      if (m != PAGE) Pista.Mostrar(m, root);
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
    if ((down & PadBtn.B) != 0) Nav.KeyFollow(0, 0x1B, false);           // Esc (cierra menús y diálogos)
    if ((down & PadBtn.X) != 0) Key(0xB3);                       // reproducir / pausa (la tecla multimedia: va a lo que suena)
    if ((down & PadBtn.Y) != 0) Osk.Show(IntPtr.Zero);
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
    if (parked && (p.X != parkAt.X || p.Y != parkAt.Y)) { parked = false; idleFrom = now; }   // (lo ha movido un ratón de verdad)
    if (parked && use) { SetCursorPos(saved.X, saved.Y); parked = false; idleFrom = now; GetCursorPos(out p); }
    if (!parked && (use || !seenOk || p.X != seen.X || p.Y != seen.Y)) idleFrom = now;
    if (!parked && (now - idleFrom).TotalMilliseconds > 3000) {
      saved = p; Point a = ParkPoint(monB.IsEmpty ? Screen.FromPoint(new Point(p.X, p.Y)).Bounds : monB);
      SetCursorPos(a.X, a.Y);
      GetCursorPos(out parkAt); parked = true;
    }
    if (!parked) { GetCursorPos(out seen); seenOk = true; }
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
  static void ParkAway(IntPtr h) {
    Pt p; RC r;
    if (!GetCursorPos(out p) || !GetWindowRect(h, out r)) return;
    var w = Rectangle.FromLTRB(r.L, r.T, r.R, r.B);
    if (!w.Contains(p.X, p.Y)) return;
    Point a = ParkPoint(Screen.FromHandle(h).Bounds);
    SetCursorPos(a.X, a.Y);
  }
  public static void ParkOn(IntPtr h) {
    IntPtr old = IntPtr.Zero; try { old = SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch { }
    try { if (IsWindow(h)) { Point a = ParkPoint(Screen.FromHandle(h).Bounds); SetCursorPos(a.X, a.Y); } }
    catch { }
    finally { if (old != IntPtr.Zero) try { SetThreadDpiAwarenessContext(old); } catch { } }
  }
  static void Dir(uint d) {
    if ((d & PadBtn.Up) != 0) Key(0x26, true); else if ((d & PadBtn.Down) != 0) Key(0x28, true);
    else if ((d & PadBtn.Left) != 0) Key(0x25, true); else if ((d & PadBtn.Right) != 0) Key(0x27, true);
  }
}

// ---------- la mejora de imagen de una app de navegador: la imagen de la consola encima de la app ----------
// «webtop <hwnd>» / «webtop 0». La app (Chrome / Edge) tiene que estar delante con el foco (el mando y el teclado van a ella), pero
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
  static long app; static Thread th;
  public static volatile bool AppFg;   // (la ventana con la mejora delante)
  static readonly List<IntPtr> tops = new List<IntPtr>();
  static readonly Dictionary<uint, bool> isCe = new Dictionary<uint, bool>();
  public static void Set(string arg) {
    long h; if (!long.TryParse((arg ?? "").Trim(), out h)) h = 0;
    app = h;
    if (h != 0 && th == null) { th = new Thread(Run) { IsBackground = true, Name = "webtop" }; th.Start(); }
    Log(h != 0 ? "mejora de imagen: la consola encima de la app (ventana " + h + ")" : "mejora de imagen: fin");
  }
  static bool Ce(uint pid) {
    bool r; if (isCe.TryGetValue(pid, out r)) return r;
    string n = ""; try { n = System.Diagnostics.Process.GetProcessById((int)pid).ProcessName; } catch { }
    r = n.StartsWith("ConsoleEnhancer", StringComparison.OrdinalIgnoreCase);
    if (isCe.Count > 200) isCe.Clear(); isCe[pid] = r; return r;
  }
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
            foreach (IntPtr h in Big()) if (!tops.Contains(h) || !Topmost(h)) { SetWindowPos(h, TOPMOST, 0, 0, 0, 0, SWP); if (!tops.Contains(h)) tops.Add(h); }
            tops.RemoveAll(h => !IsWindow(h));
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
  static string Txt { get { return modo == 2 ? Tx.T("pista.tv", TxtTv) : modo == 3 ? Tx.T("pista.nav", TxtNav) : Tx.T("pista.pc", TxtPc); } }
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
  public static void Mute(string arg) {
    var pids = new HashSet<uint>(); var names = new List<string>();
    string[] parts = (arg ?? "").Split('|');
    foreach (string t in parts[0].Split(',')) { uint n; if (uint.TryParse(t.Trim(), out n)) pids.Add(n); }
    if (parts.Length > 1) foreach (string t in parts[1].Split(',')) if (t.Trim().Length > 0) names.Add(t.Trim());
    Guid g = Guid.Empty;
    Sessions((pid, sv) => {
      bool hit = pids.Contains(pid);
      if (!hit && names.Count > 0) { string n = NameOfPid(pid); foreach (string x in names) if (n.Equals(x, StringComparison.OrdinalIgnoreCase)) hit = true; }
      if (!hit) return;
      bool m; if (sv.GetMute(out m) == 0 && m && !muted.Contains(pid)) return;   // (ya estaba silenciado por el usuario: no es nuestro)
      sv.SetMute(true, ref g); lock (muted) muted.Add(pid);
    });
  }
  public static void Unmute() {
    Guid g = Guid.Empty;
    Sessions((pid, sv) => { bool ours; lock (muted) ours = muted.Contains(pid); if (ours) sv.SetMute(false, ref g); });
    lock (muted) muted.Clear();
  }

  // ---------- el mezclador de volumen (menú rápido › Sonido), como el de Windows: el volumen de cada programa ----------
  // «mixer» lo dice; «mixer set 0-100 <nombre>», «mixer step ±n <nombre>», «mixer mute t <nombre>»: lo cambia (todas las sesiones de
  // ese programa, en todas las salidas) y lo dice. Responde «mixer nombre/título/0-100/0-1/sonando|…» (el nombre es el del programa)
  static string Title(uint pid, string n) {
    try { var p = System.Diagnostics.Process.GetProcessById((int)pid); string d = p.MainModule.FileVersionInfo.FileDescription; if (!string.IsNullOrEmpty(d)) return d.Trim(); } catch { }
    return n;
  }
  public static string Mixer(string arg) {
    string[] a = (arg ?? "").Trim().Split(new[] { ' ' }, 3);
    string op = a.Length >= 1 ? a[0] : "", val = a.Length >= 2 ? a[1] : "", target = a.Length >= 3 ? a[2] : "";
    var rows = new Dictionary<string, string[]>(StringComparer.OrdinalIgnoreCase);
    var order = new List<string>();
    Guid g = Guid.Empty;
    Sessions((pid, sv) => {
      string n = NameOfPid(pid); if (n.Length == 0) return;
      if (op.Length > 0 && n.Equals(target, StringComparison.OrdinalIgnoreCase)) {
        float v0; sv.GetMasterVolume(out v0); bool m0; sv.GetMute(out m0); int k;
        if (op == "set" && int.TryParse(val, out k)) { sv.SetMasterVolume(Math.Max(0, Math.Min(100, k)) / 100f, ref g); if (m0 && k > 0) sv.SetMute(false, ref g); }
        else if (op == "step" && int.TryParse(val, out k)) { sv.SetMasterVolume(Math.Max(0, Math.Min(100, (int)Math.Round(v0 * 100) + k)) / 100f, ref g); if (m0 && k > 0) sv.SetMute(false, ref g); }
        else if (op == "mute") { bool want = val == "t" ? !m0 : val == "1"; sv.SetMute(want, ref g); lock (muted) muted.Remove(pid); }
      }
      float v; sv.GetMasterVolume(out v); bool m; sv.GetMute(out m);
      var c2 = sv as IAudioSessionControl2; int st = 0; if (c2 != null) c2.GetState(out st);
      string[] r;
      if (!rows.TryGetValue(n, out r)) { r = new[] { n, Title(pid, n).Replace("/", " ").Replace("|", " "), ((int)Math.Round(v * 100)).ToString(), m ? "1" : "0", st == 1 ? "1" : "0" }; rows[n] = r; order.Add(n); }
      else if (st == 1) r[4] = "1";
    });
    var sb = new StringBuilder("mixer ");
    for (int i = 0; i < order.Count; i++) { if (i > 0) sb.Append('|'); sb.Append(string.Join("/", rows[order[i]])); }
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
}
