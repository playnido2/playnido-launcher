// Consola.cs - pad.exe: lo del modo consola que no depende del mando (11-12-2026)
//  AltF4: Alt+F4 en una app o un juego no deja ver Windows (ni el escritorio ni «Apagar Windows»): Playnido delante enseguida.
//  BlueCursor: el cursor de Windows azul y redondo (como el de Discord en Playnido) mientras dura el modo consola, y como estaba al salir.
//  Media: los botones de música del menú rápido, con la sesión multimedia de Windows (la app que suena) y lo que suena de verdad.
//  Login: las ventanas para iniciar sesión (Google, Apple, Microsoft, Discord, Epic… en el navegador o en la ventana de un lanzador) se
//    manejan con el mando como las apps de Playnido, y al acabar se vuelve a lo que lo pidió.
using System;
using System.Collections;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Automation;

namespace Playnido {

// ---------- Alt+F4 ----------
// (el usuario: «en el launcher si hacemos el alt f4 a cualquier cosa que no sea el propio launcher no abras windows») al cerrar una app o un
// juego con Alt+F4, Windows pone delante lo que haya detrás: a veces el escritorio (con la barra de tareas) y, si la tecla sigue (repetición
// o un segundo Alt+F4), el escritorio abre «Apagar Windows». En el modo consola anclado:
//  - Alt+F4 con el escritorio, la barra de tareas o nada visible delante no llega (no sale «Apagar Windows») y Playnido se pone delante.
//  - Alt+F4 en otra ventana pasa como siempre; durante 4 s, si lo que queda delante es el escritorio, la barra, nada o «Apagar Windows»
//    (que se cierra), Playnido delante. Si queda otra ventana de verdad (la de detrás, o su «¿guardar?»), se deja.
static class AltF4 {
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int s);
  public static Action<string> Log = s => { }, Say = s => { };
  public static Action<string> Front = s => { };          // (Playnido delante: FrontSure de Pad.cs)
  public static Func<IntPtr> Win = () => IntPtr.Zero, Qc = () => IntPtr.Zero;
  public static volatile bool On;                          // (modo consola anclado: «noshrink 1»)
  static volatile bool armed, eatUp; static DateTime until; static IntPtr closing;
  static string ClassOf(IntPtr h) { var sb = new StringBuilder(64); GetClassName(h, sb, 64); return sb.ToString(); }
  // 0: nada de verdad delante (el escritorio, la barra de tareas, una ventana invisible u oculta) · 1: Playnido · 2: otra ventana
  static int Kind(IntPtr fg) {
    if (fg == IntPtr.Zero) return 0;
    IntPtr root = GetAncestor(fg, 2); if (root == IntPtr.Zero) root = fg;
    string k = ClassOf(root);
    if (k == "Progman" || k == "WorkerW" || k == "Shell_TrayWnd" || k == "Shell_SecondaryTrayWnd") return 0;
    if (!IsWindowVisible(root) || root == Qc()) return 0;
    int ck; if (DwmGetWindowAttribute(root, 14, out ck, 4) == 0 && ck != 0) return 0;
    return root == Win() ? 1 : 2;
  }
  // «Apagar Windows» (el diálogo del escritorio: de Explorer y de la clase de los diálogos)
  static bool Shutdown(IntPtr fg) {
    if (fg == IntPtr.Zero || ClassOf(fg) != "#32770") return false;
    uint pid; GetWindowThreadProcessId(fg, out pid);
    return ProcNames.Of(pid).Equals("explorer", StringComparison.OrdinalIgnoreCase);
  }
  // En el gancho del teclado (rápido, sin esperar a nada): true = la tecla no pasa
  public static bool OnKey(uint vk, uint flags, int msg, bool ours) {
    if (vk != 0x73 || !On) return false;                                    // F4
    if (msg == 0x101 || msg == 0x105) { if (eatUp) { eatUp = false; return true; } return false; }
    if (msg != 0x104 || (flags & 0x20) == 0) return false;                  // WM_SYSKEYDOWN con Alt
    IntPtr fg = GetForegroundWindow();
    int k = Kind(fg);
    // (los de Playnido -con su marca- pasan; tras ellos también se vigila)
    if (k == 0 && !ours) { eatUp = true; ThreadPool.QueueUserWorkItem(_ => Rescue("Alt+F4 con el escritorio o nada delante: no llega (saldría «Apagar Windows»)")); return true; }
    if (k == 2) { IntPtr r = GetAncestor(fg, 2); closing = r != IntPtr.Zero ? r : fg; until = DateTime.UtcNow.AddSeconds(4); armed = true; }
    return false;
  }
  static DateTime lastRescue = DateTime.MinValue;
  static void Rescue(string why) {
    bool quiet = (DateTime.UtcNow - lastRescue).TotalMilliseconds < 1500;   // (la repetición de la tecla: una vez)
    lastRescue = DateTime.UtcNow;
    if (quiet) return;
    Log(why + ": Playnido delante");
    Say("altf4");
    Front("Playnido delante (Alt+F4)");
  }
  // Cada 50 ms (Pad.cs): ¿qué ha quedado delante después de cerrar?
  public static void Tick() {
    if (!armed) return;
    if (DateTime.UtcNow > until || !On) { armed = false; return; }
    IntPtr fg = GetForegroundWindow();
    IntPtr root = fg == IntPtr.Zero ? IntPtr.Zero : GetAncestor(fg, 2);
    if (root != IntPtr.Zero && root == closing && IsWindow(closing) && IsWindowVisible(closing)) return;   // (aún no se ha cerrado)
    if (Shutdown(fg)) { armed = false; PostMessage(fg, 0x0010, IntPtr.Zero, IntPtr.Zero); Rescue("Alt+F4: había salido «Apagar Windows»: se cierra"); return; }
    int k = Kind(fg);
    if (k == 0) { armed = false; Rescue("Alt+F4: al cerrarse, delante se ha quedado el escritorio"); return; }
    if (k == 1 || !IsWindow(closing)) armed = false;   // (Playnido u otra ventana de verdad delante: se deja)
  }
}

// ---------- el cursor azul y redondo ----------
// (el usuario: «el cursor del ratón de las apps hazlo en todas como el de Discord, que es azul y redondo») en el modo consola anclado, los
// cursores de Windows (flecha, mano, texto, cruz, ayuda, arrancando) pasan a ser el círculo azul de Playnido (el de browserpad.js: azul
// translúcido con borde blanco), con el centro como punta. Solo en esta sesión de Windows (SetSystemCursor): al salir del modo consola, al
// cerrarse Playnido o pad.exe y al apagar, Windows vuelve a leer los del usuario (SPI_SETCURSORS). Si se cerró de golpe con ellos puestos,
// al arrancar (cursor-azul.txt). Sin ratón (el recuadro de Nav.cs), el cursor apartado a un borde no se ve (uno vacío) hasta que se mueve
static class BlueCursor {
  [DllImport("user32.dll")] static extern bool SetSystemCursor(IntPtr hcur, uint id);
  [DllImport("user32.dll")] static extern bool SystemParametersInfo(uint a, uint b, IntPtr c, uint d);
  [DllImport("user32.dll")] static extern IntPtr CopyIcon(IntPtr h);
  [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr CreateIconIndirect(ref ICONINFO i);
  [DllImport("user32.dll")] static extern bool GetIconInfo(IntPtr h, out ICONINFO i);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out PT p);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(PT p, uint f);
  [DllImport("shcore.dll")] static extern int GetDpiForMonitor(IntPtr m, int t, out uint x, out uint y);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr o);
  [StructLayout(LayoutKind.Sequential)] struct ICONINFO { public bool fIcon; public int x, y; public IntPtr mask, color; }
  [StructLayout(LayoutKind.Sequential)] public struct PT { public int X, Y; }
  // flecha, texto, cruz, flecha arriba, mano, arrancando, ayuda
  static readonly uint[] IDS = { 32512, 32513, 32515, 32516, 32649, 32650, 32651 };
  public static string File;
  public static Action<string> Log = s => { };
  static readonly object lk = new object();
  static bool on, parked, bye; static IntPtr dot, empty; static PT parkAt;
  public static bool Parked { get { return parked; } }
  public static bool On { get { return on; } }
  // (al arrancar: si se quedó puesto -por la marca de esta carpeta de datos o porque la flecha de Windows es un cuadrado con la punta en el
  // centro, como el nuestro, de otra carpeta de datos o de otro pad.exe cerrado de golpe-, los del usuario otra vez. Recargar los del
  // registro no cambia nada si ya eran esos)
  public static void Recover() {
    try {
      bool mark = !string.IsNullOrEmpty(File) && System.IO.File.Exists(File), looks = !mark && LooksOurs();
      if (mark || looks) { Restore(); Log("cursor: el azul se había quedado puesto (" + (mark ? "cierre de golpe" : "la flecha de Windows era la nuestra") + "): el de siempre"); }
    } catch { }
  }
  static bool LooksOurs() {
    ICONINFO ii; IntPtr a = LoadCursor(IntPtr.Zero, new IntPtr(32512));
    if (a == IntPtr.Zero || !GetIconInfo(a, out ii)) return false;
    try {
      if (ii.color == IntPtr.Zero) return false;
      BITMAP bm; if (GetObject(ii.color, Marshal.SizeOf(typeof(BITMAP)), out bm) == 0) return false;
      return bm.w >= 16 && bm.w == bm.h && ii.x == bm.w / 2 && ii.y == bm.h / 2;
    } finally { DeleteObject(ii.mask); if (ii.color != IntPtr.Zero) DeleteObject(ii.color); }
  }
  public static void Set(bool want) {
    lock (lk) {
      if (want == on || (want && bye)) return;
      if (!want) { Restore(); Log("cursor: el de siempre"); return; }
      if (!Apply(false)) { Log("cursor: no se ha podido poner el azul"); return; }
      on = true; parked = false;
      try { if (!string.IsNullOrEmpty(File)) System.IO.File.WriteAllText(File, DateTime.Now.ToString("s")); } catch { }
      Log("cursor: azul y redondo (modo consola)");
    }
  }
  // (al cerrarse Playnido: los del usuario, y el azul ya no se vuelve a poner -otra orden a medias, el mando aún leyéndose-)
  public static void Quit() { lock (lk) { bye = true; if (on) { Restore(); Log("cursor: el de siempre"); } } }
  // Apartado sin ratón: vacío (no se ve medio círculo en el borde); al moverse, otra vez el azul
  public static void Park(bool p) {
    lock (lk) {
      if (!on || p == parked) return;
      parked = p;
      if (p) GetCursorPos(out parkAt);
      Apply(p);
    }
  }
  // (cada lectura del mando: un ratón de verdad lo ha movido → se ve. Más de 150 ms fuera de su sitio: el clic de Nav.cs lo lleva un
  // momento a lo elegido y lo devuelve)
  static DateTime awayFrom = DateTime.MinValue;
  public static void Watch() {
    if (!parked) return;
    PT p; bool away = GetCursorPos(out p) && (Math.Abs(p.X - parkAt.X) > 2 || Math.Abs(p.Y - parkAt.Y) > 2);
    if (!away) { awayFrom = DateTime.MinValue; return; }
    if (awayFrom == DateTime.MinValue) awayFrom = DateTime.UtcNow;
    else if ((DateTime.UtcNow - awayFrom).TotalMilliseconds > 150) { awayFrom = DateTime.MinValue; Park(false); }
  }
  static void Restore() {
    on = false; parked = false;
    try { SystemParametersInfo(0x0057, 0, IntPtr.Zero, 0); } catch { }   // SPI_SETCURSORS: los del usuario, del registro
    try { if (!string.IsNullOrEmpty(File)) System.IO.File.Delete(File); } catch { }
  }
  static bool Apply(bool blank) {
    IntPtr src = blank ? (empty != IntPtr.Zero ? empty : (empty = Make(true))) : (dot != IntPtr.Zero ? dot : (dot = Make(false)));
    if (src == IntPtr.Zero) return false;
    bool ok = true;
    foreach (uint id in IDS) { IntPtr c = CopyIcon(src); if (c == IntPtr.Zero || !SetSystemCursor(c, id)) ok = false; }
    return ok;
  }
  // El tamaño, a la escala de la pantalla principal (el de Discord: 26 px con borde de 3, a escala 1)
  static int Size() {
    uint dx = 96, dy;
    IntPtr old = IntPtr.Zero;
    try { old = Nav.SetThreadDpiAwarenessContext(new IntPtr(-4)); IntPtr m = MonitorFromPoint(new PT(), 1); if (GetDpiForMonitor(m, 0, out dx, out dy) != 0) dx = 96; } catch { dx = 96; }
    finally { if (old != IntPtr.Zero) try { Nav.SetThreadDpiAwarenessContext(old); } catch { } }
    return Math.Max(32, Math.Min(256, (int)Math.Round(32 * dx / 96.0)));
  }
  static IntPtr Make(bool blank) {
    try {
      int S = Size(); float k = S / 32f;
      using (var b = new Bitmap(S, S, PixelFormat.Format32bppArgb)) {
        using (var g = Graphics.FromImage(b)) {
          g.SmoothingMode = SmoothingMode.AntiAlias; g.Clear(Color.Transparent);
          if (!blank) {
            float d = 25 * k, bw = 3 * k, o = (S - d) / 2f;
            using (var sh = new SolidBrush(Color.FromArgb(70, 0, 0, 0))) g.FillEllipse(sh, o + 0.4f * k, o + 1.6f * k, d, d);   // (la sombra de abajo)
            using (var f = new SolidBrush(Color.FromArgb(150, 122, 162, 255))) g.FillEllipse(f, o + bw / 2, o + bw / 2, d - bw, d - bw);
            using (var p = new Pen(Color.White, bw)) g.DrawEllipse(p, o + bw / 2, o + bw / 2, d - bw, d - bw);
          }
        }
        IntPtr ic = b.GetHicon(); ICONINFO ii;
        if (!GetIconInfo(ic, out ii)) { DestroyIcon(ic); return IntPtr.Zero; }
        ii.fIcon = false; ii.x = S / 2; ii.y = S / 2;
        IntPtr cur = CreateIconIndirect(ref ii);
        DeleteObject(ii.mask); DeleteObject(ii.color); DestroyIcon(ic);
        return cur;
      }
    } catch (Exception e) { Log("cursor: " + e.Message); return IntPtr.Zero; }
  }
  // (prueba: «pad.exe --cursortest»: lo pone, dibuja cómo se ve y lo quita)
  public static string Test(string png) {
    Set(true);
    IntPtr c = dot; string r = "puesto: " + on + ", tamaño " + Size();
    // (la flecha que da Windows ahora: ¿es la nuestra? su punta y su tamaño)
    try {
      ICONINFO ii; IntPtr a = LoadCursor(IntPtr.Zero, new IntPtr(32512));
      if (GetIconInfo(a, out ii)) { BITMAP bm; GetObject(ii.color != IntPtr.Zero ? ii.color : ii.mask, Marshal.SizeOf(typeof(BITMAP)), out bm); r += ", la flecha de Windows: " + bm.w + "x" + bm.h + " punta " + ii.x + "," + ii.y; DeleteObject(ii.mask); DeleteObject(ii.color); }
    } catch (Exception e) { r += ", " + e.Message; }
    try {
      using (var b = new Bitmap(Size() * 2, Size() * 2, PixelFormat.Format32bppArgb))
      using (var g = Graphics.FromImage(b)) { g.Clear(Color.FromArgb(40, 44, 52)); IntPtr hdc = g.GetHdc(); DrawIconEx(hdc, Size() / 2, Size() / 2, c, 0, 0, 0, IntPtr.Zero, 3); g.ReleaseHdc(hdc); b.Save(png); r += ", dibujo en " + png; }
    } catch (Exception e) { r += ", sin dibujo (" + e.Message + ")"; }
    Thread.Sleep(300); Set(false);
    return r + ", quitado: " + !on;
  }
  [DllImport("user32.dll")] static extern bool DrawIconEx(IntPtr hdc, int x, int y, IntPtr h, int w, int hh, int step, IntPtr br, int flags);
  [DllImport("user32.dll")] static extern IntPtr LoadCursor(IntPtr inst, IntPtr id);
  [DllImport("gdi32.dll")] static extern int GetObject(IntPtr h, int n, out BITMAP b);
  [StructLayout(LayoutKind.Sequential)] struct BITMAP { public int type, w, h, wb; public ushort planes, bpp; public IntPtr bits; }
}

// ---------- la música: la sesión multimedia de Windows ----------
// (el usuario: «los atajos de donde pone música de pasar canción y eso no funcionan») antes se pulsaban las teclas multimedia sin marcarlas como
// extendidas y con el menú rápido delante (con el foco), y no llegaban. Ahora, como el panel multimedia de Windows: la sesión de la app que
// suena (GlobalSystemMediaTransportControlsSessionManager: Spotify, Chrome, Edge, la app de la Store…) recibe anterior / reproducir / siguiente y
// dice qué suena y si está en pausa. Si no hay sesión: a Spotify por su ventana (WM_APPCOMMAND) y, si no, la tecla multimedia extendida.
// «media» → «media <app>\x1f<estado>\x1f<título>\x1f<artista>\x1f<cómo>»; «media play|next|prev» → lo mismo, ya hecho
static class Media {
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint type);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  delegate bool EP(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EP f, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  public static Action<string> Log = s => { };
  static readonly BlockingCollection<Action> q = new BlockingCollection<Action>();
  static Thread th;
  static Type tMgr, tSes, tProps; static MethodInfo asTask; static object mgr; static bool broken; static int errs;
  public static void Ask(string cmd, Action<string> reply) {
    if (th == null) { th = new Thread(() => { foreach (var a in q.GetConsumingEnumerable()) { try { a(); } catch (Exception e) { if (errs++ < 5) Log("música: " + e.GetType().Name + " " + e.Message); } } }) { IsBackground = true, Name = "media" }; th.SetApartmentState(ApartmentState.MTA); th.Start(); }
    q.Add(() => { string r = ""; try { r = Do(cmd); } catch (Exception e) { if (errs++ < 5) Log("música: " + e.Message); } reply(r); });
  }
  static object Await(object op, Type res) {
    var t = (Task)asTask.MakeGenericMethod(res).Invoke(null, new[] { op });
    if (!t.Wait(2500)) return null;
    return t.GetType().GetProperty("Result").GetValue(t, null);
  }
  static bool Init() {
    if (mgr != null) return true;
    if (broken) return false;
    try {
      tMgr = Type.GetType("Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime");
      tSes = Type.GetType("Windows.Media.Control.GlobalSystemMediaTransportControlsSession, Windows.Media.Control, ContentType=WindowsRuntime");
      tProps = Type.GetType("Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType=WindowsRuntime");
      var asm = Assembly.Load("System.Runtime.WindowsRuntime, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089");
      asTask = asm.GetType("System.WindowsRuntimeSystemExtensions").GetMethods().First(m => m.Name == "AsTask" && m.IsGenericMethod && m.GetParameters().Length == 1 && m.GetParameters()[0].ParameterType.Name.StartsWith("IAsyncOperation"));
      mgr = Await(tMgr.GetMethod("RequestAsync").Invoke(null, null), tMgr);
      if (mgr == null) throw new Exception("sin respuesta");
      return true;
    } catch (Exception e) { broken = true; Log("música: sin la sesión multimedia de Windows (" + e.Message + "): con las teclas multimedia"); return false; }
  }
  static string Aumid(object s) { try { return (string)tSes.GetProperty("SourceAppUserModelId").GetValue(s, null) ?? ""; } catch { return ""; } }
  static string Status(object s) {
    try { var pi = tSes.GetMethod("GetPlaybackInfo").Invoke(s, null); return pi == null ? "" : pi.GetType().GetProperty("PlaybackStatus").GetValue(pi, null).ToString(); } catch { return ""; }
  }
  // La sesión que manda: la que suena (la actual de Windows primero); si nada suena, la de Spotify (la tarjeta se llama así); si no, la
  // que Windows da como actual; si no, la primera. Las de Playnido (el tráiler o la música de fondo del launcher) no cuentan
  static bool Own(object s) { string a = Aumid(s); return a.IndexOf("playnido", StringComparison.OrdinalIgnoreCase) >= 0 || a.IndexOf("electron", StringComparison.OrdinalIgnoreCase) >= 0; }
  static object Pick() {
    if (!Init()) return null;
    var all = new List<object>();
    try { foreach (var s in (IEnumerable)tMgr.GetMethod("GetSessions").Invoke(mgr, null)) all.Add(s); } catch { }
    var l = all.Where(s => !Own(s)).ToList();
    object cur = null; try { cur = tMgr.GetMethod("GetCurrentSession").Invoke(mgr, null); } catch { }
    if (cur != null && Own(cur)) cur = null;
    if (cur != null && Status(cur) == "Playing") return cur;
    foreach (var s in l) if (Status(s) == "Playing") return s;
    foreach (var s in l) if (Aumid(s).IndexOf("spotify", StringComparison.OrdinalIgnoreCase) >= 0) return s;
    if (cur != null) return cur;
    return l.Count > 0 ? l[0] : null;   // (solo las de Playnido: Spotify por su ventana o la tecla multimedia)
  }
  static string Clean(string s) { return (s ?? "").Replace("\x1f", " ").Replace("\r", " ").Replace("\n", " ").Trim(); }
  static string Describe(object s, string how) {
    if (s == null) return "\x1f\x1f\x1f\x1f" + how;
    string title = "", artist = "";
    try {
      var p = Await(tSes.GetMethod("TryGetMediaPropertiesAsync").Invoke(s, null), tProps);
      if (p != null) { title = (string)tProps.GetProperty("Title").GetValue(p, null); artist = (string)tProps.GetProperty("Artist").GetValue(p, null); }
    } catch { }
    return Clean(Aumid(s)) + "\x1f" + Status(s) + "\x1f" + Clean(title) + "\x1f" + Clean(artist) + "\x1f" + how;
  }
  static string Do(string cmd) {
    var s = Pick();
    string how = "";
    if (cmd == "play" || cmd == "next" || cmd == "prev") {
      bool ok = false;
      if (s != null) {
        try {
          string m = cmd == "play" ? "TryTogglePlayPauseAsync" : cmd == "next" ? "TrySkipNextAsync" : "TrySkipPreviousAsync";
          object r = Await(tSes.GetMethod(m).Invoke(s, null), typeof(bool));
          ok = r is bool && (bool)r;
        } catch { }
        if (ok) how = "sesión";
      }
      if (!ok) how = Fallback(cmd);
      Log("música: " + (cmd == "play" ? "reproducir / pausa" : cmd == "next" ? "siguiente" : "anterior") + " (" + how + (s != null ? ", " + Aumid(s) : "") + ")");
      Thread.Sleep(cmd == "play" ? 250 : 450);   // (que la app lo cuente ya: la tarjeta, al día)
      if (s == null) s = Pick();   // (la misma: al pausarla, la tarjeta sigue siendo de ella)
    }
    return Describe(s, how);
  }
  // Sin sesión: a la ventana de Spotify (su orden de app, como las teclas multimedia) y, si no está, la tecla multimedia (extendida)
  static string Fallback(string cmd) {
    int ac = cmd == "play" ? 14 : cmd == "next" ? 11 : 12;   // APPCOMMAND_MEDIA_PLAY_PAUSE / NEXTTRACK / PREVIOUSTRACK
    IntPtr sp = IntPtr.Zero;
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (!ProcNames.Of(pid).Equals("Spotify", StringComparison.OrdinalIgnoreCase)) return true;
      var sb = new StringBuilder(8); if (GetWindowText(h, sb, 8) == 0) return true;
      sp = h; return false;
    }, IntPtr.Zero);
    if (sp != IntPtr.Zero) { PostMessage(sp, 0x0319, sp, new IntPtr(ac << 16)); return "Spotify por su ventana"; }
    byte vk = (byte)(cmd == "play" ? 0xB3 : cmd == "next" ? 0xB0 : 0xB1);
    byte sc = (byte)MapVirtualKey(vk, 0);
    keybd_event(vk, sc, 1, Inj.Mark); keybd_event(vk, sc, 1 | 2, Inj.Mark);   // KEYEVENTF_EXTENDEDKEY
    return "tecla multimedia";
  }
}

// ---------- iniciar sesión con el mando ----------
// (el usuario: «en Riot he clicado en iniciar sesión con Google y no va con mando eso, arregla eso siempre que haya con Google o con cualquier
// cosa que se pueda iniciar sesión») el botón «Continuar con Google / Apple / Facebook / Microsoft / Discord…» de un lanzador (Riot Client,
// Epic, EA, Ubisoft, Battle.net, Rockstar…) abre el navegador del sistema o una ventana web suya, que no era una app de Playnido: el mando no
// hacía nada. Ahora, en el modo consola, una ventana delante que es para iniciar sesión se maneja con el mando como las apps (con ratón o con
// el recuadro de Nav.cs, según «Mando como ratón»; Ⓨ o Ⓐ en un campo: el teclado en pantalla):
//  - de un navegador (Chrome, Edge, Firefox, Brave, Opera…): por su dirección (la de su barra, con la accesibilidad de Windows; sin barra, por
//    el título): las páginas de iniciar sesión de Google, Apple, Microsoft, Facebook, Discord, Riot, Epic, EA, Ubisoft, Battle.net, Rockstar,
//    GOG, Twitch, PlayStation, Nintendo, Amazon, Steam… y cualquiera con /login, /signin, /oauth, /authorize…;
//  - de un lanzador o de Windows (su ventana de cuenta): si tiene un campo de contraseña, o de correo o usuario;
//  - lo que salga encima de una de esas (el «¿Abrir Riot Client?» del navegador).
// En el modo consola anclado, la del navegador tapando su pantalla (sin barra de tareas ni escritorio a la vista). Al acabar (la página deja de
// ser de iniciar sesión, o se cierra) se vuelve a lo que había delante antes (el lanzador que lo pidió, o Playnido). Avisa a Playnido con
// «login +<hwnd>» / «login -<hwnd>» (para no esconderla como una ventana que sale sola)
static class Login {
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint c);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RC r);
  [StructLayout(LayoutKind.Sequential)] struct RC { public int L, T, R, B; }
  public static Action<string> Log = s => { }, Say = s => { };
  public static Action<IntPtr> Cover = h => { };
  public static Action<IntPtr, string> Front = (h, w) => { };
  public static Func<IntPtr> Win = () => IntPtr.Zero, Qc = () => IntPtr.Zero;
  public static volatile bool Anchored;

  static readonly Regex Browser = new Regex(@"^(chrome|msedge|firefox|brave|opera|opera_gx|vivaldi|chromium|iexplore|librewolf|waterfox|thorium|floorp|yandex|arc)$", RegexOptions.IgnoreCase);
  static readonly Regex Launcher = new Regex(@"^(riot ?client.*|riotclient.*|leagueclient.*|epicgameslauncher|epicwebhelper|eadesktop|ealauncher|eabackgroundservice|origin.*|upc|ubisoftconnect|uplaywebcore|ubisoftgamelauncher.*|battle\.net|blizzard.*|rockstar.*|socialclubhelper|launcherpatcher|playgtav|galaxyclient.*|amazon ?games.*|itch|msedgewebview2|wwahost|microsoft\.aad\.brokerplugin|credentialuibroker|xboxpcapp.*|gamingservicesui|minecraftlauncher|bethesdanetlauncher|paradox ?launcher.*|wgc|wargaminggamecenter|steamwebhelper|steam)$", RegexOptions.IgnoreCase);
  static readonly Regex NoTocar = new Regex(@"^(playnido|electron|pad|nxhelper|consoleenhancer.*|cepuente.*|explorer|searchhost|shellexperiencehost|startmenuexperiencehost|textinputhost|lockapp|applicationframehost|systemsettings|taskmgr|conhost|windowsterminal)$", RegexOptions.IgnoreCase);
  static readonly Regex DeJuego = new Regex(@"^(UnityWndClass|UnrealWindow|LaunchUnrealUWindowsClient|SDL_app|GLFW30|Valve001|CryENGINE|D3D Window|OgreD3D11Wnd|Direct3DWindowClass)$", RegexOptions.IgnoreCase);
  // (la dirección de la barra va sin «https://»)
  static readonly Regex Url = new Regex(@"^(https?://)?(" +
    @"accounts\.google\.[a-z.]+|myaccount\.google\.com/signin|appleid\.apple\.com|idmsa\.apple\.com|account\.apple\.com|login\.live\.com|login\.microsoftonline\.com|account\.live\.com|signup\.live\.com|login\.microsoft\.com|sisu\.xboxlive\.com|" +
    @"([a-z0-9-]+\.)?facebook\.com/(login|dialog|v[0-9.]+/dialog|oauth|checkpoint)|(www\.)?instagram\.com/accounts/login|discord(app)?\.com/(oauth2|login|register)|" +
    @"([a-z0-9-]+\.)?(auth|account|login|signin|sso|id)\.riotgames\.com|([a-z0-9-]+\.)?epicgames\.com/id|accounts\.ea\.com|signin\.ea\.com|([a-z0-9-]+\.)?ea\.com/(login|signin)|" +
    @"connect\.ubisoft\.com|account\.ubisoft\.com|([a-z0-9-]+\.)?battle\.net/(login|oauth)|account\.battle\.net|signin\.rockstargames\.com|socialclub\.rockstargames\.com/(signin|login)|" +
    @"login\.gog\.com|auth\.gog\.com|(www\.)?twitch\.tv/login|id\.twitch\.tv|(api\.)?(twitter|x)\.com/(i/oauth2|oauth|login|i/flow/login)|github\.com/(login|session)|" +
    @"([a-z0-9-]+\.)?account\.sony\.com|id\.sonyentertainmentnetwork\.com|accounts\.nintendo\.com|(www\.)?amazon\.[a-z.]+/ap/|accounts\.spotify\.com|" +
    @"steamcommunity\.com/(openid|login)|store\.steampowered\.com/login|login\.steampowered\.com|login\.yahoo\.com|auth\.services\.adobe\.com|login\.ubi\.com" +
    @")", RegexOptions.IgnoreCase);
  static readonly Regex UrlPath = new Regex(@"/(login|log-in|signin|sign-in|sign_in|signup|oauth2?|authorize|auth/|sso/|openid)|[?&](client_id|redirect_uri|response_type)=", RegexOptions.IgnoreCase);
  static readonly Regex Title = new Regex(@"iniciar sesi|inicia sesi|sign ?in|log ?in|acceder|anmelden|connexion|se connecter|accedi|entrar|cuenta de google|google account|apple ?id|cuenta microsoft|microsoft account|oauth|authoriz|autoriza|iniciar sessão", RegexOptions.IgnoreCase);
  static readonly Regex Campo = new Regex(@"contrase|password|passwort|mot de passe|e-?mail|correo|usuario|username|user name|nombre de usuario|tel[eé]fono|phone|riot id|cuenta|account|identif", RegexOptions.IgnoreCase);

  sealed class St { public bool Login, Busy, Browser, Covered; public DateTime At, Since; public string Title = "", How = ""; public IntPtr From, Before; }
  static readonly Dictionary<IntPtr, St> st = new Dictionary<IntPtr, St>();
  static readonly BlockingCollection<Action> q = new BlockingCollection<Action>();
  static Thread th;
  // (lo último de delante que se sabe que no es para iniciar sesión -Playnido, el lanzador-: adonde se vuelve al acabar. Before: lo que
  // había delante justo antes de ponerse delante esa ventana)
  static IntPtr lastOther, lastRoot;

  static string ClassOf(IntPtr h) { var sb = new StringBuilder(64); GetClassName(h, sb, 64); return sb.ToString(); }
  static string TitleOf(IntPtr h) { var sb = new StringBuilder(256); GetWindowText(h, sb, 256); return sb.ToString(); }
  static bool Desk(IntPtr h) { string k = ClassOf(h); return k == "Progman" || k == "WorkerW" || k == "Shell_TrayWnd" || k == "Shell_SecondaryTrayWnd"; }

  // ¿Es para iniciar sesión la ventana de delante? (lo sabido; si no se sabe aún, se mira en otro hilo y, mientras, no). Cada 150 ms (Apps.cs)
  public static bool Is(IntPtr fg, IntPtr root) {
    Sweep(root);
    IntPtr prevRoot = lastRoot; lastRoot = root;
    if (root == IntPtr.Zero) return false;
    if (root == Qc()) return false;
    if (root == Win()) { lastOther = root; return false; }
    uint pid; GetWindowThreadProcessId(root, out pid);
    string n = ProcNames.Of(pid);
    uint wpid; IntPtr w = Win(); if (w != IntPtr.Zero) { GetWindowThreadProcessId(w, out wpid); if (wpid == pid) { lastOther = w; return false; } }   // (las de Playnido: browserpad.js)
    if (n.Length == 0 || NoTocar.IsMatch(n)) return false;
    // (lo que sale encima de una de iniciar sesión -su «¿Abrir…?»-: también)
    IntPtr o = GetWindow(root, 4);   // GW_OWNER
    for (int i = 0; o != IntPtr.Zero && i < 4; i++, o = GetWindow(o, 4)) {
      St so; lock (st) if (st.TryGetValue(o, out so) && so.Login) return true;
    }
    bool br = Browser.IsMatch(n), la = Launcher.IsMatch(n);
    string title = TitleOf(root);
    if (!br && !la && !Title.IsMatch(title)) { lastOther = root; return false; }
    if (DeJuego.IsMatch(ClassOf(root))) { lastOther = root; return false; }
    St s;
    lock (st) {
      if (!st.TryGetValue(root, out s)) { s = new St { Browser = br }; st[root] = s; }
      if (root != prevRoot) {   // (se acaba de poner delante)
        s.Before = lastOther != root ? lastOther : IntPtr.Zero;
        if (s.Login && (s.From == IntPtr.Zero || !IsWindow(s.From))) s.From = s.Before;
      }
      DateTime now = DateTime.UtcNow;
      if (!s.Busy && (title != s.Title || (now - s.At).TotalMilliseconds > (s.Login ? 1200 : 2500))) {
        s.Busy = true; s.Title = title;
        IntPtr r = root; string nn = n;
        Post(() => Check(r, nn, s));
      }
      if (!s.Login && !s.Busy && s.At != DateTime.MinValue) lastOther = root;   // (ya mirada: no es para iniciar sesión)
      return s.Login;
    }
  }
  static void Post(Action a) {
    if (th == null) {
      th = new Thread(() => {
        try { Nav.SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch { }
        foreach (var x in q.GetConsumingEnumerable()) { try { x(); } catch (Exception e) { Log("iniciar sesión: " + e.GetType().Name + " " + e.Message); } }
      }) { IsBackground = true, Name = "login" };
      th.SetApartmentState(ApartmentState.MTA); th.Start();
    }
    if (q.Count < 4) q.Add(a);
  }
  // En el hilo de aquí: ¿qué es?
  static void Check(IntPtr h, string n, St s) {
    bool login = false; string how = "";
    try {
      if (!IsWindow(h)) return;
      if (s.Browser) {
        string u = UrlOf(h);
        if (u.Length > 0) { login = Url.IsMatch(u) || UrlPath.IsMatch(u); how = "página " + Host(u); }
        else { login = Title.IsMatch(s.Title) || HasLoginFields(h); how = "ventana de " + n; }
      } else {
        // (Steam a pantalla completa es su Big Picture: ya va con el mando)
        RC r; var sc = System.Windows.Forms.Screen.FromHandle(h).Bounds;
        if (n.StartsWith("steam", StringComparison.OrdinalIgnoreCase) && GetWindowRect(h, out r) && r.R - r.L >= sc.Width && r.B - r.T >= sc.Height) login = false;
        else { login = HasLoginFields(h); how = "ventana de " + n; }
      }
    } finally {
      DateTime now = DateTime.UtcNow;
      bool was;
      lock (st) { was = s.Login; s.At = now; s.Busy = false; if (login) { s.Login = true; s.How = how; } }
      if (login && !was) Began(h, n, s);
      else if (!login && was) {
        // (un momento sin serlo -va de una página a otra del inicio de sesión-: hasta 2,5 s no cuenta)
        if (s.Since == DateTime.MinValue) s.Since = now;
        else if ((now - s.Since).TotalMilliseconds >= 2500) Ended(h, s, "ya no es de iniciar sesión");
      }
      if (login) s.Since = DateTime.MinValue;
    }
  }
  static string Host(string u) { var m = Regex.Match(u, @"^(https?://)?([^/?#]+)"); return m.Success ? m.Groups[2].Value : "?"; }
  static void Began(IntPtr h, string n, St s) {
    s.From = s.Before;
    Log("iniciar sesión: " + s.How + " (" + n + "): con el mando" + (s.From != IntPtr.Zero ? "; al acabar, vuelve lo de antes" : ""));
    Say("login +" + h.ToInt64());
    // (la del navegador, tapando su pantalla: ni barra de tareas ni escritorio a la vista)
    if (s.Browser && Anchored && !s.Covered) { s.Covered = true; Cover(h); }
  }
  static void Ended(IntPtr h, St s, string why) {
    lock (st) { s.Login = false; s.Since = DateTime.MinValue; }
    Say("login -" + h.ToInt64());
    IntPtr fg = GetForegroundWindow(), fr = fg == IntPtr.Zero ? IntPtr.Zero : GetAncestor(fg, 2);
    IntPtr back = s.From != IntPtr.Zero && IsWindow(s.From) && IsWindowVisible(s.From) ? s.From : Win();
    // (solo si sigue delante ella -o nada-: si ya has ido a otra cosa, no se toca. La ventana de un lanzador que deja de pedir la cuenta
    // -ya has entrado- es el propio lanzador: se queda)
    bool gone = !IsWindow(h) || !IsWindowVisible(h) || IsIconic(h);
    bool mine = (fr == h && (s.Browser || gone)) || fg == IntPtr.Zero || (gone && (fr == IntPtr.Zero || Desk(fr)));
    Log("iniciar sesión: fin (" + why + ")" + (mine && back != IntPtr.Zero ? ": vuelve " + (back == Win() ? "Playnido" : "lo que lo pidió") : ""));
    if (mine && back != IntPtr.Zero) Front(back, "vuelta tras iniciar sesión");
  }
  // (las que se cierran siendo de iniciar sesión: fin)
  static DateTime sweepAt = DateTime.MinValue;
  // (y las que siguen abiertas cuando ya ha vuelto delante lo que lo pidió -el «¿Abrir Riot Client?» del navegador lo pone delante-: fin,
  // y Playnido ya puede esconderla)
  static void Sweep(IntPtr fgRoot) {
    DateTime now = DateTime.UtcNow;
    if ((now - sweepAt).TotalMilliseconds < 600) return;
    sweepAt = now;
    List<KeyValuePair<IntPtr, St>> gone, back;
    lock (st) {
      gone = st.Where(kv => !IsWindow(kv.Key) || !IsWindowVisible(kv.Key) || IsIconic(kv.Key)).ToList();
      back = st.Where(kv => kv.Value.Login && fgRoot != IntPtr.Zero && fgRoot != kv.Key && fgRoot == kv.Value.From).ToList();
    }
    foreach (var kv in gone) {
      bool was; lock (st) { was = kv.Value.Login; st.Remove(kv.Key); }
      if (was) Ended(kv.Key, kv.Value, "se ha cerrado");
    }
    foreach (var kv in back) if (!gone.Contains(kv)) Ended(kv.Key, kv.Value, "ha vuelto delante lo que lo pidió");
    lock (st) if (st.Count > 60) st.Clear();
  }
  // La dirección de la barra (Chrome, Edge, Brave, Opera, Vivaldi: un campo de texto en la barra de arriba; Firefox: el suyo). Sin barra (una
  // ventana en modo app): vacía
  // (el primer campo de texto del árbol es el de la barra -va antes que la página-, como PageUrl de AutoPlay.cs; y tiene que estar arriba y
  // parecer una dirección: en una ventana sin barra, el primero es un campo de la página -el correo que se escribe-)
  static string UrlOf(IntPtr h) {
    try {
      var root = AutomationElement.FromHandle(h);
      var e = root.FindFirst(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit));
      if (e == null) return "";
      RC r; GetWindowRect(h, out r);
      var b = e.Current.BoundingRectangle;
      if (b.IsEmpty || b.Top - r.T > 160 * System.Windows.Forms.Screen.FromHandle(h).Bounds.Height / 1080.0 + 40) return "";
      object p; if (!e.TryGetCurrentPattern(ValuePattern.Pattern, out p)) return "";
      string v = (((ValuePattern)p).Current.Value ?? "").Trim();
      if (v.Length > 3 && v.IndexOf(' ') < 0 && v.IndexOf('.') > 0 && (v.IndexOf('@') < 0 || v.IndexOf('/') > 0)) return v;
    } catch { }
    return "";
  }
  // ¿Un campo de contraseña, o uno de correo / usuario?
  static bool HasLoginFields(IntPtr h) {
    try {
      var root = AutomationElement.FromHandle(h);
      var cond = new AndCondition(new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit), new PropertyCondition(AutomationElement.IsOffscreenProperty, false));
      int n = 0;
      foreach (AutomationElement e in root.FindAll(TreeScope.Descendants, cond)) {
        if (++n > 40) break;
        try { var c = e.Current; if (c.IsPassword || Campo.IsMatch(c.Name ?? "") || Campo.IsMatch(c.HelpText ?? "")) return true; } catch { }
      }
    } catch { }
    return false;
  }
  // (prueba: «pad.exe --logintest <hwnd>»: qué se ve en ella)
  public static string Test(IntPtr h) {
    uint pid; GetWindowThreadProcessId(h, out pid); string n = ProcNames.Of(pid);
    string u = Browser.IsMatch(n) ? UrlOf(h) : "";
    bool f = HasLoginFields(h);
    return "programa " + n + (Browser.IsMatch(n) ? " (navegador)" : Launcher.IsMatch(n) ? " (lanzador)" : "") + " · título «" + TitleOf(h) + "» · dirección «" + u + "» · " +
      (u.Length > 0 ? (Url.IsMatch(u) || UrlPath.IsMatch(u) ? "página de iniciar sesión" : "otra página") : Title.IsMatch(TitleOf(h)) ? "título de iniciar sesión" : "título normal") + " · campos de cuenta: " + (f ? "sí" : "no");
  }
}
}
