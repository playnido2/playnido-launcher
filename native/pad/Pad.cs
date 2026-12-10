// pad.exe: el botón central de cualquier mando (Xbox / PS / HOME), como en PS5:
//   - un toque: el menú rápido de Playnido (amigos, música, Discord, Bluetooth, wifi…) encima del juego o de la app. Escribe «tap».
//     Con la consola (ConsoleEnhancer) delante, el toque es el de su menú: Playnido no hace nada.
//   - mantenerlo (0,6 s): de vuelta a Playnido, donde lo dejaste, también desde la consola. Escribe «home».
//     (Windows abre su vista de tareas al mantener el botón Xbox a los ~0,75 s: Playnido salta antes y, si sale, se cierra al momento)
// Lee los mandos con PadHub (el lector de ConsoleEnhancer: XInput, Raw Input HID y lo demás). Lo arranca Playnido y se cierra solo
// cuando Playnido se cierra (su entrada estándar se acaba).
using System;
using System.Runtime.InteropServices;
using System.Threading;
using ConsoleEnhancer;

namespace Playnido {
static class PadMain {
  [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int pid);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, System.Text.StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, System.Text.StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint flags);

  // Windows (la Game Bar nueva) abre la vista de tareas al mantener el botón Xbox: si sale mientras se mantiene el botón central
  // (o justo al soltarlo), se cierra con Esc al instante, para que solo pase lo de Playnido.
  static void NoTaskView() {
    var c = new System.Text.StringBuilder(64);
    GetClassName(GetForegroundWindow(), c, 64);
    string k = c.ToString();
    if (k == "XamlExplorerHostIslandWindow" || k == "MultitaskingViewFrame") { Log("vista de tareas de Windows abierta: se cierra"); keybd_event(0x1B, 0, 0, Inj.Mark); keybd_event(0x1B, 0, 2, Inj.Mark); Thread.Sleep(80); }
  }

  // ---------- qué hay delante ----------
  // (la consola son varios programas: ConsoleEnhancer.exe, ConsoleEnhancerEngine.exe —la imagen de la consola—,
  // «ConsoleEnhancer Settings.exe» —sus ajustes— y CePuente*.exe: cualquiera de ellos delante cuenta; y la Xbox por Remote Play, que la
  // consola abre en xbox.com/play en una ventana de Edge)
  static readonly System.Collections.Generic.Dictionary<uint, string> pidName = new System.Collections.Generic.Dictionary<uint, string>();
  static string NameOf(IntPtr h, out uint pid) {
    GetWindowThreadProcessId(h, out pid);
    string n;
    lock (pidName) if (pidName.TryGetValue(pid, out n)) return n;
    try { n = System.Diagnostics.Process.GetProcessById((int)pid).ProcessName; } catch { n = "?"; }
    lock (pidName) { if (pidName.Count > 400) pidName.Clear(); pidName[pid] = n; }
    return n;
  }
  static bool IsCe(IntPtr h, string name) {
    if (name.StartsWith("ConsoleEnhancer", StringComparison.OrdinalIgnoreCase) || name.StartsWith("CePuente", StringComparison.OrdinalIgnoreCase)) return true;
    if (name.Equals("msedge", StringComparison.OrdinalIgnoreCase)) {
      var t = new System.Text.StringBuilder(256); GetWindowText(h, t, 256);
      if (t.ToString().IndexOf("xbox", StringComparison.OrdinalIgnoreCase) >= 0 && t.ToString().IndexOf("play", StringComparison.OrdinalIgnoreCase) >= 0) return true;
    }
    return false;
  }
  static bool IsSteam(string name) { return name.Equals("steamwebhelper", StringComparison.OrdinalIgnoreCase) || name.Equals("steam", StringComparison.OrdinalIgnoreCase); }
  static bool IsShell(string name) {
    switch (name.ToLowerInvariant()) { case "explorer": case "shellexperiencehost": case "startmenuexperiencehost": case "searchhost": case "textinputhost": case "lockapp": return true; }
    return false;
  }
  static IntPtr win = IntPtr.Zero;     // la ventana de Playnido (nos la dice al arrancar: «hwnd <número>»)
  static volatile string ceMode = "";  // con qué se ha abierto la consola («cemode ps5|xbox|cap|web», vacío si está cerrada)
  static IntPtr qcWin = IntPtr.Zero;   // la del menú rápido («qchwnd <n>»)
  // Lo último de verdad que había delante (ni Playnido, ni su menú rápido, ni Steam, ni Windows) y si era la consola
  static IntPtr realFg = IntPtr.Zero, ceFg = IntPtr.Zero; static DateTime ceSeen = DateTime.MinValue;
  static string fgName = "";
  static readonly uint myPid = (uint)System.Diagnostics.Process.GetCurrentProcess().Id;
  static void Sample() {
    IntPtr fg = GetForegroundWindow();
    if (fg == IntPtr.Zero || fg == win || fg == qcWin) return;
    uint pid; string n = NameOf(fg, out pid);
    if (IsSteam(n) || IsShell(n) || pid == myPid) return;
    realFg = fg;
    if (IsCe(fg, n)) { ceFg = fg; ceSeen = DateTime.UtcNow; }
  }
  // ¿Es la consola lo que hay delante? (también si Steam se acaba de poner delante con el mismo botón: lo de antes era la consola)
  static bool CeDelante() {
    try {
      IntPtr fg = GetForegroundWindow(); uint pid;
      fgName = NameOf(fg, out pid);
      if (IsCe(fg, fgName)) return true;
      if (IsSteam(fgName) && (DateTime.UtcNow - ceSeen).TotalMilliseconds < 1500) { fgName += " (Steam encima de la consola)"; return true; }
      return false;
    } catch { fgName = "?"; return false; }
  }

  // ---------- Steam se pone delante con el botón central ----------
  // Steam abre su menú (Big Picture) con el mismo botón aunque se le quite en sus ajustes. Si hasta 2,5 s después de pulsarlo una ventana
  // de Steam se pone delante del juego o de la consola, se minimiza y vuelve lo que había, al momento (antes se veía Steam un instante)
  static DateTime steamGuardUntil = DateTime.MinValue; static IntPtr steamGuardBack = IntPtr.Zero;
  static void ArmGuard() {
    IntPtr fg = GetForegroundWindow(); uint pid; string n = fg != IntPtr.Zero ? NameOf(fg, out pid) : "";
    IntPtr back = fg != IntPtr.Zero && !IsSteam(n) && !IsShell(n) ? fg : (win != IntPtr.Zero ? win : realFg);
    if (back == qcWin && win != IntPtr.Zero) back = win;
    steamGuardBack = back; steamGuardUntil = DateTime.UtcNow.AddMilliseconds(3000);
  }
  static void SteamGuard() {
    if (DateTime.UtcNow > steamGuardUntil) return;
    IntPtr fg = GetForegroundWindow();
    if (fg == IntPtr.Zero || fg == win || fg == qcWin) return;
    uint pid; string n = NameOf(fg, out pid);
    if (!IsSteam(n)) return;
    if (steamGuardBack == IntPtr.Zero || !IsWindow(steamGuardBack)) steamGuardBack = win;
    IntPtr back = steamGuardBack;
    if (back == IntPtr.Zero || !IsWindow(back)) return;
    IntPtr root = GetAncestor(fg, 2);
    ShowWindow(root != IntPtr.Zero ? root : fg, 6);   // SW_MINIMIZE
    ToFront(back);
    Log("Steam se había puesto delante con el botón central: minimizado, vuelve " + (back == ceFg ? "la consola" : "lo de antes"));
    steamGuardUntil = DateTime.MinValue;
  }
  // (el usuario: «se sigue abriendo una cosa negra al dar al botón del centro metido en remote o en capturadora» y «se siguen abriendo cosas de
  // Steam al darle al botón del centro») Steam lee el botón central por su cuenta (su GamepadGuideButtonWatcher, aunque «El botón Guía enfoca
  // Steam» esté quitado) y, al soltarlo, crea su ventana principal: sale en negro mientras carga. Mirarlo cada 50 ms (SteamGuard) la dejaba
  // verse 300-450 ms y minimizarla hacía su animación. Ahora Windows avisa al momento (SetWinEventHook) de cada ventana de Steam que aparece o se
  // pone delante mientras dura la guardia: la que aparece se esconde en el acto (como cerrarla a la bandeja: Steam sigue igual) y la que ya
  // estaba (el usuario la tenía abierta) se minimiza; y vuelve delante lo que había.
  delegate void WinEventProc(IntPtr hook, uint ev, IntPtr hwnd, int idObject, int idChild, uint thread, uint time);
  [DllImport("user32.dll")] static extern IntPtr SetWinEventHook(uint min, uint max, IntPtr mod, WinEventProc fn, uint pid, uint tid, uint flags);
  [StructLayout(LayoutKind.Sequential)] struct WMSG { public IntPtr hwnd; public uint message; public IntPtr wParam, lParam; public uint time; public int x, y; }
  [DllImport("user32.dll")] static extern int GetMessage(out WMSG m, IntPtr h, uint min, uint max);
  [DllImport("user32.dll")] static extern bool TranslateMessage(ref WMSG m);
  [DllImport("user32.dll")] static extern IntPtr DispatchMessage(ref WMSG m);
  static WinEventProc weProc;   // (referencia viva: si el recolector se la llevase, Windows llamaría a nada)
  static int steamHidN;
  static void SteamHookStart() {
    new Thread(() => {
      try {
        weProc = OnWinEvent;
        SetWinEventHook(0x0003, 0x0003, IntPtr.Zero, weProc, 0, 0, 0x0002);   // EVENT_SYSTEM_FOREGROUND, WINEVENT_OUTOFCONTEXT
        SetWinEventHook(0x8002, 0x8002, IntPtr.Zero, weProc, 0, 0, 0x0002);   // EVENT_OBJECT_SHOW
        WMSG m; while (GetMessage(out m, IntPtr.Zero, 0, 0) > 0) { TranslateMessage(ref m); DispatchMessage(ref m); }
      } catch (Exception e) { Log("guardia de Steam: no se ha podido poner el aviso de ventanas (" + e.Message + "); queda la de cada 50 ms"); }
    }) { IsBackground = true, Name = "guardia Steam" }.Start();
  }
  static void OnWinEvent(IntPtr hook, uint ev, IntPtr hwnd, int idObject, int idChild, uint thread, uint time) {
    try {
      if (idObject != 0 || hwnd == IntPtr.Zero || DateTime.UtcNow > steamGuardUntil) return;   // (solo ventanas, y solo durante la guardia)
      if (hwnd == win || hwnd == qcWin || GetAncestor(hwnd, 2) != hwnd) return;
      uint pid; string n = NameOf(hwnd, out pid);
      if (!IsSteam(n)) return;
      if (ev == 0x8002) {
        if (!IsWindowVisible(hwnd)) return;
        WRC r; if (GetWindowRect(hwnd, out r) && (r.R - r.L < 120 || r.B - r.T < 80)) return;   // (sus ventanitas internas no)
        ShowWindow(hwnd, 0);   // SW_HIDE: nueva, ni se llega a ver
      } else {
        if (GetForegroundWindow() != hwnd) return;
        ShowWindow(hwnd, 6);   // SW_MINIMIZE: ya estaba abierta (la tenías tú): como antes
      }
      IntPtr back = steamGuardBack;
      if (back == IntPtr.Zero || !IsWindow(back)) back = win;
      if (back != IntPtr.Zero && IsWindow(back)) ToFront(back);
      if (++steamHidN <= 40) Log("Steam (" + (ev == 0x8002 ? "ventana nueva" : "delante") + ") al pulsar el botón central: " + (ev == 0x8002 ? "escondida" : "minimizada") + " al momento, vuelve " + (back == ceFg ? "la consola" : back == win ? "Playnido" : "lo de antes"));
    } catch { }
  }
  // Guardia de Steam desde ahora hasta «ms» (sin acortar una que ya dure más)
  static void Guard(IntPtr back, int ms) {
    if (back != IntPtr.Zero) steamGuardBack = back;
    DateTime u = DateTime.UtcNow.AddMilliseconds(ms);
    if (u > steamGuardUntil) steamGuardUntil = u;
  }

  // ---------- poner ventanas delante ----------
  // Windows no deja que un programa de fondo se ponga delante: se pide normal y, si no deja, con una pulsación de Alt antes
  [DllImport("shell32.dll")] static extern int SHQueryUserNotificationState(out int s);
  // 3 = hay un juego a pantalla completa exclusiva (Direct3D); Windows tarda en sacarlo de ese modo al cambiar de ventana
  static int Quns() { int q; try { return SHQueryUserNotificationState(out q) == 0 ? q : 0; } catch { return 0; } }
  static int freezeGen;   // (cada «freeze» / «thaw» la sube: un «freeze» que espera no se hace si después ha llegado un «thaw»)
  static void ToFront(IntPtr h) {
    if (h == IntPtr.Zero) return;
    if (IsIconic(h)) ShowWindow(h, 9);   // SW_RESTORE
    if (GetForegroundWindow() == h) return;
    BringWindowToTop(h);
    if (SetForegroundWindow(h) && GetForegroundWindow() == h) return;
    keybd_event(0x12, 0, 0, Inj.Mark); keybd_event(0xE8, 0, 0, Inj.Mark); keybd_event(0xE8, 0, 2, Inj.Mark); keybd_event(0x12, 0, 2, Inj.Mark);   // (Alt con una tecla muda en medio: así la app de delante no abre su barra de menú)
    SetForegroundWindow(h);
  }
  // Delante y que se quede (reintenta 3 s)
  static void FrontSure(IntPtr h, string why) {
    if (h == IntPtr.Zero) return;
    AllowSetForegroundWindow(-1);
    new Thread(() => {
      var sw = System.Diagnostics.Stopwatch.StartNew(); long next = 0;
      while (GetForegroundWindow() != h && sw.ElapsedMilliseconds < 3000) { if (sw.ElapsedMilliseconds >= next) { ToFront(h); next += 300; } Thread.Sleep(15); }
      Log(why + ": " + (GetForegroundWindow() == h ? "delante a los " + sw.ElapsedMilliseconds + " ms" : "Windows no la ha dejado delante"));
    }) { IsBackground = true }.Start();
  }

  // Una app en otra pantalla: delante (el mando pasa a manejarla, como ratón) y el puntero en medio de ella, en esa pantalla
  [StructLayout(LayoutKind.Sequential)] struct WRC { public int L, T, R, B; }
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out WRC r);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  // «place <hwnd> <n|next>»: una ventana de fuera a la pantalla n (de izquierda a derecha) o a la siguiente, maximizada. Antes lo hacía
  // PowerShell (1-2 s en arrancar y compilar): la app se veía primero en la pantalla de Playnido (el usuario: «con más de una pantalla,
  // cuando seleccionamos que se abra en la otra, primero se abre en la de Playnido y luego se va a la otra»). Responde «place ok|same|no|una»
  delegate bool MonEnum(IntPtr m, IntPtr dc, ref WRC r, IntPtr d);
  [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, MonEnum f, IntPtr d);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint f);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int hh, uint f);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  static string Place(IntPtr h, string mon) {
    IntPtr old = IntPtr.Zero; try { old = SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch { }   // (por monitor: coordenadas de verdad)
    try {
      var mons = new System.Collections.Generic.List<Tuple<IntPtr, WRC>>();
      EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (IntPtr m, IntPtr dc, ref WRC r, IntPtr d) => { mons.Add(Tuple.Create(m, r)); return true; }, IntPtr.Zero);
      mons.Sort((a, b) => a.Item2.L != b.Item2.L ? a.Item2.L.CompareTo(b.Item2.L) : a.Item2.T.CompareTo(b.Item2.T));
      if (mons.Count < 2) return "una";
      IntPtr cur = MonitorFromWindow(h, 2); int i = 0;
      for (int k = 0; k < mons.Count; k++) if (mons[k].Item1 == cur) i = k;
      int j; if (mon == "next") j = (i + 1) % mons.Count; else if (!int.TryParse(mon, out j)) return "no";
      if (j < 0 || j >= mons.Count) return "no";
      if (j == i) return "same";
      WRC n = mons[j].Item2;
      ShowWindow(h, 9);   // SW_RESTORE (fuera de maximizada / pantalla completa)
      SetWindowPos(h, IntPtr.Zero, n.L + 40, n.T + 40, Math.Min(1280, n.R - n.L - 80), Math.Min(800, n.B - n.T - 80), 0x0044);   // NOZORDER | SHOWWINDOW
      ShowWindow(h, 3);   // SW_MAXIMIZE
      return "ok";
    } catch { return "no"; }
    finally { if (old != IntPtr.Zero) try { SetThreadDpiAwarenessContext(old); } catch { } }
  }
  // «cover <hwnd>» (modo consola): una app de escritorio -Spotify, las de la Microsoft Store…- tapando toda su pantalla, también la franja
  // de la barra de tareas (maximizada, Windows le deja esa franja y la barra se veía debajo). Restaurada y del tamaño del monitor, contando
  // los bordes invisibles de Windows 10/11 (la diferencia entre su rectángulo y el que se ve)
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out WRC r, int n);
  static void Cover(IntPtr h) {
    new Thread(() => {
      try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch { }
      try {
        for (int i = 0; i < 2 && IsWindow(h); i++) {
          if (IsZoomed(h)) { ShowWindow(h, 9); Thread.Sleep(150); }   // SW_RESTORE
          var m = System.Windows.Forms.Screen.FromHandle(h).Bounds;
          WRC w, f; if (!GetWindowRect(h, out w)) return;
          int l = 0, t = 0, r = 0, b = 0;
          if (DwmGetWindowAttribute(h, 9, out f, 16) == 0 && f.R > f.L) { l = Math.Max(0, f.L - w.L); t = Math.Max(0, f.T - w.T); r = Math.Max(0, w.R - f.R); b = Math.Max(0, w.B - f.B); }
          SetWindowPos(h, IntPtr.Zero, m.X - l, m.Y - t, m.Width + l + r, m.Height + t + b, 0x0014);   // NOZORDER | NOACTIVATE
          Thread.Sleep(200);
          WRC g; if (DwmGetWindowAttribute(h, 9, out g, 16) == 0 && Math.Abs(g.L - m.X) <= 2 && Math.Abs(g.T - m.Y) <= 2 && Math.Abs(g.R - m.Right) <= 2 && Math.Abs(g.B - m.Bottom) <= 2) {
            Log("app tapando toda su pantalla (" + m.Width + "x" + m.Height + ")"); return;
          }
        }
        Log("la app no ha querido tapar toda su pantalla");
      } catch (Exception e) { Log("cover: " + e.Message); }
    }) { IsBackground = true }.Start();
  }
  // (por monitor: con una escala distinta en cada pantalla, el centro de verdad. Con «Mando como ratón: No» el cursor no va en medio de
  // la app -marcaría lo que tenga debajo-: a un borde de su pantalla)
  static void CenterOn(IntPtr h) {
    FrontSure(h, "app de otra pantalla delante");
    new Thread(() => {
      Thread.Sleep(250);
      if (!AppMode.Enabled) { AppMode.ParkOn(h); return; }
      try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch { }
      WRC r; if (GetWindowRect(h, out r)) SetCursorPos((r.L + r.R) / 2, (r.T + r.B) / 2);
    }) { IsBackground = true }.Start();
  }

  // ---------- vuelta a Playnido (mantener) ----------
  // «home» al momento (Playnido se prepara) y «ready» cuando de verdad está delante y Windows ya ha sacado al juego de la pantalla
  // completa exclusiva: entonces Playnido lanza la animación
  static int homeBusy;
  static IntPtr lastFg = IntPtr.Zero;   // lo que había delante al pulsar (el juego o la consola): «back» lo vuelve a poner
  static void Remember() {
    IntPtr f0 = GetForegroundWindow();
    uint pid; string n = f0 != IntPtr.Zero ? NameOf(f0, out pid) : "";
    if (f0 != IntPtr.Zero && f0 != win && f0 != qcWin && !IsSteam(n) && !IsShell(n)) lastFg = f0;
    else if (realFg != IntPtr.Zero && IsWindow(realFg) && f0 != win) lastFg = realFg;
    steamGuardBack = f0 == win && win != IntPtr.Zero ? win : lastFg; steamGuardUntil = DateTime.UtcNow.AddMilliseconds(2500);
  }
  // (el usuario: «he entrado en la consola por capturadora, he mantenido el botón del centro para volver al launcher y vuelve, pero al
  // de nada vuelve a entrar en la capturadora») la consola (o un juego) también ve el botón y a los 1-2 s se vuelve a poner delante sola.
  // Durante 5 s después de mantener, si lo de antes se pone delante sin que se haya pedido volver («back»), Playnido otra vez delante
  static DateTime homeGuardUntil = DateTime.MinValue; static IntPtr homeGuardFrom = IntPtr.Zero; static int homeGuardN;
  static void HomeGuard() {
    if (DateTime.UtcNow > homeGuardUntil || win == IntPtr.Zero) return;
    IntPtr fg = GetForegroundWindow();
    if (fg == IntPtr.Zero || fg == win || fg == qcWin) return;
    uint pid; string n = NameOf(fg, out pid);
    if (IsSteam(n) || IsShell(n) || pid == myPid) return;
    IntPtr root = GetAncestor(fg, 2);
    if (!(fg == homeGuardFrom || (root != IntPtr.Zero && root == homeGuardFrom) || IsCe(fg, n))) return;
    if (++homeGuardN > 12) { homeGuardUntil = DateTime.MinValue; Log("vuelta a Playnido: " + n + " se pone delante una y otra vez: se deja"); return; }
    ToFront(win);
    if (homeGuardN <= 2) Log("vuelta a Playnido: " + n + " se había vuelto a poner delante sola (sin pedirlo): Playnido otra vez delante");
  }
  static void Home() {
    if (Interlocked.Exchange(ref homeBusy, 1) == 1) return;
    if (GetForegroundWindow() != qcWin) Remember();
    homeGuardFrom = lastFg; homeGuardN = 0; homeGuardUntil = DateTime.UtcNow.AddMilliseconds(5000);
    int q0 = Quns();
    AllowSetForegroundWindow(-1); Say("home");
    // (vuelve Playnido: si Steam abre su ventana con el mismo botón -al soltarlo-, se esconde y se queda Playnido delante)
    steamGuardBack = win; steamGuardUntil = DateTime.UtcNow.AddMilliseconds(3500);
    new Thread(() => {
      var sw = System.Diagnostics.Stopwatch.StartNew();
      try {
        Thread.Sleep(30); ToFront(win);
        long next = 300;
        while (GetForegroundWindow() != win && sw.ElapsedMilliseconds < 3000) { Thread.Sleep(15); if (sw.ElapsedMilliseconds > next) { ToFront(win); next += 300; } }
        long tFront = sw.ElapsedMilliseconds;
        if (q0 == 3) { while (Quns() == 3 && sw.ElapsedMilliseconds < 3500) Thread.Sleep(20); Thread.Sleep(250); }
        Say("ready");
        Log("mantenido: vuelve a Playnido (ventana " + win + (win == IntPtr.Zero ? ", ¡sin ventana!" : "") + "; delante a los " + tFront + " ms" +
            (q0 == 3 ? ", el juego estaba a pantalla completa exclusiva" : "") + "; animación a los " + sw.ElapsedMilliseconds + " ms; delante: " + (GetForegroundWindow() == win ? "Playnido" : "otra") + ")");
      } finally { Interlocked.Exchange(ref homeBusy, 0); }
    }) { IsBackground = true }.Start();
  }
  // Un toque: el menú rápido (lo enseña Playnido y nos pide ponerlo delante con «fronth»)
  static void Tap() {
    IntPtr f0 = GetForegroundWindow();
    if (f0 != qcWin && f0 != win) Remember();
    if (qcWin != IntPtr.Zero) steamGuardBack = qcWin;   // (sale el menú rápido: si Steam se pone delante, vuelve el menú, no el juego)
    AllowSetForegroundWindow(-1);
    Say("tap");
    Log("toque: menú rápido (delante: " + fgName + ")");
  }
  // «back»: vuelve al juego (o a la consola o la app) que había delante al pulsar el botón central
  static void Back() {
    homeGuardUntil = DateTime.MinValue;   // (se ha pedido volver: ya no se impide)
    IntPtr h = lastFg;
    if (h == IntPtr.Zero || !IsWindow(h)) h = realFg;
    if (h == IntPtr.Zero || !IsWindow(h) || !IsWindowVisible(h)) { Say("back no"); return; }
    ToFront(h);
    Say(GetForegroundWindow() == h ? "back ok" : "back no");
    Log("vuelta (ventana " + h + "): " + (GetForegroundWindow() == h ? "delante" : "Windows no la ha dejado delante"));
  }
  // «trim <pid,pid…>»: libera memoria (vacía la memoria de trabajo de los demás programas; lo que necesiten vuelve solo, de la
  // RAM en espera) para que el juego tenga la máxima RAM libre. No se tocan los procesos de la lista (el juego), ni los del sistema,
  // ni los de la consola, la tarjeta gráfica o el sonido (vaciarlos daba tirones al rato de empezar)
  [DllImport("psapi.dll")] static extern bool EmptyWorkingSet(IntPtr h);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint a, bool inh, int pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  static readonly string[] NoTrim = { "System", "Idle", "Registry", "smss", "csrss", "wininit", "winlogon", "services", "lsass", "dwm", "audiodg", "MemCompression", "fontdrvhost", "Secure System",
                                      "NVDisplay.Container", "nvcontainer", "nvsphelper64", "NVIDIA Overlay", "RadeonSoftware", "atiesrxx", "atieclxx", "AMDRSServ", "igfxEM", "IntelGraphicsSoftware",
                                      "audiodg", "AudioSrv", "RtkAudUService64", "AVerMedia", "AVerQuick", "StreamingCenter" };
  static bool Protected(string n) {
    if (Array.IndexOf(NoTrim, n) >= 0) return true;
    return n.StartsWith("ConsoleEnhancer", StringComparison.OrdinalIgnoreCase) || n.StartsWith("CePuente", StringComparison.OrdinalIgnoreCase) || n.StartsWith("AVer", StringComparison.OrdinalIgnoreCase) || n.StartsWith("mpv", StringComparison.OrdinalIgnoreCase);
  }
  static void Trim(string arg) {
    var skip = new System.Collections.Generic.HashSet<int>();
    foreach (string t in (arg ?? "").Split(',')) { int n; if (int.TryParse(t.Trim(), out n)) skip.Add(n); }
    long antes = 0, despues = 0; int n2 = 0;
    foreach (var p in System.Diagnostics.Process.GetProcesses()) {
      try {
        if (skip.Contains(p.Id) || p.Id <= 4 || Protected(p.ProcessName)) continue;
        long w = p.WorkingSet64;
        IntPtr h = OpenProcess(0x0100 | 0x0400, false, p.Id);   // PROCESS_SET_QUOTA | PROCESS_QUERY_INFORMATION
        if (h == IntPtr.Zero) continue;
        try { if (EmptyWorkingSet(h)) { n2++; antes += w; p.Refresh(); despues += p.WorkingSet64; } } finally { CloseHandle(h); }
      } catch { } finally { p.Dispose(); }
    }
    long mb = Math.Max(0, (antes - despues) / (1024 * 1024));
    Say("trim " + mb);
    Log("memoria liberada: " + mb + " MB de " + n2 + " programas");
  }
  static readonly object outLock = new object();
  static void Say(string s) { lock (outLock) { try { Console.Out.WriteLine(s); Console.Out.Flush(); } catch { } } }
  // Registro (pad.log en la carpeta de datos de Playnido): qué mandos ve y cada pulsación del botón central, para saber qué falla
  static string logFile;
  static void Log(string s) {
    try {
      if (logFile == null) return;
      var fi = new System.IO.FileInfo(logFile);
      if (fi.Exists && fi.Length > 200000) System.IO.File.Delete(logFile);
      System.IO.File.AppendAllText(logFile, DateTime.Now.ToString("dd/MM HH:mm:ss.fff") + "  " + s + Environment.NewLine);
    } catch { }
  }
  // Mantener el botón: a los 0,6 s (Windows abre su vista de tareas a los ~0,75 s y desde ahí el botón se lee como suelto)
  const int LONG_MS = 600;

  static void Main(string[] args) {
    // (un fallo en una de sus ventanas -la pista, el teclado, el recuadro- no saca el cuadro de error de Windows: al registro)
    try {
      System.Windows.Forms.Application.SetUnhandledExceptionMode(System.Windows.Forms.UnhandledExceptionMode.CatchException);
      System.Windows.Forms.Application.ThreadException += (o, e) => Log("error en una ventana: " + e.Exception.GetType().Name + " " + e.Exception.Message);
    } catch { }
    if (args.Length > 1 && args[0] == "--navtest") {   // (prueba sin mando del modo sin ratón: pad.exe --navtest <hwnd> d d r a s- w …)
      long th; if (!long.TryParse(args[1], out th)) return;
      Nav.Log = m => Console.WriteLine("log: " + m);
      var rest = new string[args.Length - 2]; Array.Copy(args, 2, rest, 0, rest.Length);
      Nav.Test(new IntPtr(th), rest); return;
    }
    if (args.Length > 1 && args[0] == "--apptest") {   // (prueba sin mando del modo de las apps, con pulsaciones de mentira: pad.exe --apptest <hwnd> d r rs …)
      long th; if (!long.TryParse(args[1], out th)) return;
      Action<string> pr = m => Console.WriteLine("log: " + m);
      AppMode.Log = pr; Nav.Log = pr;
      AppMode.Enabled = false; AppMode.ConsoleUi = true; AppMode.Hwnd("+" + th);
      Nav.TestFront(new IntPtr(th));
      Func<uint, PadSnapshot> snap = b => new PadSnapshot { Buttons = b, Count = 1 };
      for (int i = 0; i < 90; i++) { AppMode.Feed(snap(0), false); Thread.Sleep(10); }
      Console.WriteLine("empieza: " + Nav.TestDesc());
      for (int k = 2; k < args.Length; k++) {
        string c = args[k];
        uint b = c == "d" ? PadBtn.Down : c == "u" ? PadBtn.Up : c == "l" ? PadBtn.Left : c == "r" ? PadBtn.Right : c == "rb" ? PadBtn.RB : c == "b" ? PadBtn.B : 0;
        if (c == "rs" || c == "rs+") { for (int i = 0; i < 60; i++) { var sn = snap(0); sn.RY = (short)(c == "rs" ? -30000 : 30000); AppMode.Feed(sn, false); Thread.Sleep(10); } }
        else if (c == "wait") { for (int i = 0; i < 400; i++) { AppMode.Feed(snap(0), false); Thread.Sleep(10); } }
        else if (c == "held") { for (int i = 0; i < 120; i++) { AppMode.Feed(snap(PadBtn.Down), false); Thread.Sleep(10); } }
        else for (int i = 0; i < 5; i++) { AppMode.Feed(snap(b), false); Thread.Sleep(10); }
        for (int i = 0; i < 70; i++) { AppMode.Feed(snap(0), false); Thread.Sleep(10); }
        Console.WriteLine(c + " -> " + Nav.TestDesc());
      }
      return;
    }
    if (args.Length > 1 && args[0] == "--covertest") { long ch; if (long.TryParse(args[1], out ch)) { logFile = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "playnido-covertest.log"); try { System.IO.File.Delete(logFile); } catch { } Cover(new IntPtr(ch)); Thread.Sleep(1500); try { Console.Write(System.IO.File.ReadAllText(logFile)); } catch { Console.WriteLine("(sin log)"); } } return; }   // (prueba: pad.exe --covertest <hwnd>)
    if (args.Length > 0 && args[0] == "--notv") { NoTaskView(); return; }   // (prueba: cierra la vista de tareas si está delante)
    if (args.Length > 0 && args[0] == "--lista") {   // (diagnóstico: los mandos que ve)
      PadHub.Shared.Start(); Thread.Sleep(1500); PadSnapshot q; PadHub.Shared.Poll(out q);
      Console.WriteLine(PadHub.Shared.Inventory()); return;
    }
    if (args.Length > 0 && args[0] == "--audio") { Console.WriteLine(Audio.ActivePids()); return; }   // (diagnóstico: quién suena)
    // Lo que manda Playnido por la entrada (una orden por línea). Cuando se cierra la entrada (Playnido se ha cerrado), este programa también.
    new Thread(() => {
      try {
        string l;
        while ((l = Console.In.ReadLine()) != null) {
          l = l.Trim(); long n;
          if (l.StartsWith("hwnd ") && long.TryParse(l.Substring(5), out n)) win = new IntPtr(n);
          else if (l.StartsWith("qchwnd ") && long.TryParse(l.Substring(7), out n)) qcWin = new IntPtr(n);
          else if (l == "home") Home();
          else if (l == "tap") Tap();
          else if (l.StartsWith("qcopen ")) AppMode.QcUntil = l.EndsWith("1") ? DateTime.UtcNow.AddMinutes(10) : DateTime.MinValue;
          else if (l.StartsWith("place ")) { string[] p = l.Split(' '); long ph; if (p.Length >= 3 && long.TryParse(p[1], out ph)) { string r = Place(new IntPtr(ph), p[2]); Say("place " + r); Log("ventana a otra pantalla (" + p[2] + "): " + r); } else Say("place no"); }
          else if (l == "guard") { steamGuardBack = win; steamGuardUntil = DateTime.UtcNow.AddMilliseconds(3000); }
          else if (l == "back") Back();
          else if (l == "front") FrontSure(win, "Playnido delante (al cerrar la consola)");
          else if (l.StartsWith("fronth ") && long.TryParse(l.Substring(7), out n)) FrontSure(new IntPtr(n), "menú rápido delante");
          else if (l.StartsWith("key ")) { int vk; if (int.TryParse(l.Substring(4), out vk) && vk > 0 && vk < 256) { keybd_event((byte)vk, 0, 0, Inj.Mark); keybd_event((byte)vk, 0, 2, Inj.Mark); } }
          else if (l.StartsWith("appmode ")) AppMode.Enabled = l.EndsWith("1");
          else if (l.StartsWith("uimode ")) AppMode.ConsoleUi = l.EndsWith("1");   // (modo consola o escritorio)
          else if (l.StartsWith("txt ")) Tx.Set(l.Substring(4));                     // (los textos que se ven, en el idioma de Playnido)
          // (una ventanita que no se deja esconder -va como administrador- ha salido encima de la app de delante: la app, otra vez encima,
          // sin cambiar el foco)
          else if (l.StartsWith("raise ") && long.TryParse(l.Substring(6), out n)) { IntPtr rh = new IntPtr(n); if (IsWindow(rh)) SetWindowPos(rh, IntPtr.Zero, 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010); }
          else if (l.StartsWith("noshrink ")) NoJoy.NoShrink = l.EndsWith("1");
          else if (l.StartsWith("cemode")) ceMode = l.Length > 7 ? l.Substring(7).Trim() : "";   // (con qué está abierta la consola: cap, ps5, xbox, web)
          else if (l.StartsWith("appnames")) AppMode.SetNames(l.Length > 9 ? l.Substring(9) : "");
          else if (l.StartsWith("apphwnd ")) AppMode.Hwnd(l.Substring(8).Trim());
          else if (l.StartsWith("apptv ")) AppMode.Tv(l.Substring(6).Trim());
          else if (l.StartsWith("appown ")) AppMode.Own(l.Substring(7).Trim());
          else if (l.StartsWith("webtop ")) WebTop.Set(l.Substring(7));
          else if (l == "audio") new Thread(() => Say("audio " + Audio.ActivePids())) { IsBackground = true }.Start();
          else if (l.StartsWith("mute ")) { string a = l.Substring(5); new Thread(() => Audio.Mute(a)) { IsBackground = true }.Start(); }
          else if (l == "unmute") new Thread(Audio.Unmute) { IsBackground = true }.Start();
          else if (l == "vol" || l.StartsWith("vol ")) { string a = l.Length > 4 ? l.Substring(4) : ""; new Thread(() => Say(Audio.Volume(a))) { IsBackground = true }.Start(); }
          else if (l.StartsWith("url ") && long.TryParse(l.Substring(4), out n)) { IntPtr uh = new IntPtr(n); new Thread(() => Say("url " + Playnido.PageUrl.Get(uh))) { IsBackground = true }.Start(); }
          else if (l == "mixer" || l.StartsWith("mixer ")) { string a = l.Length > 6 ? l.Substring(6) : ""; new Thread(() => Say(Audio.Mixer(a))) { IsBackground = true }.Start(); }
          else if (l.StartsWith("center ") && long.TryParse(l.Substring(7), out n)) CenterOn(new IntPtr(n));
          else if (l.StartsWith("cover ") && long.TryParse(l.Substring(6), out n)) Cover(new IntPtr(n));
          // (un juego a pantalla completa exclusiva tiene que soltar la pantalla antes de pausarlo: en pausa a medio cambio, la pantalla se
          // quedaba en negro y el juego mal al volver -Dark Souls III-. Se espera hasta 2 s a que Windows lo saque de ese modo; si no, no se pausa)
          else if (l.StartsWith("freeze ")) {
            string a = l.Substring(7); int gen = Interlocked.Increment(ref freezeGen);
            new Thread(() => {
              var sw = System.Diagnostics.Stopwatch.StartNew();
              while (Quns() == 3 && sw.ElapsedMilliseconds < 2000 && Volatile.Read(ref freezeGen) == gen) Thread.Sleep(40);
              if (Volatile.Read(ref freezeGen) != gen) return;
              if (Quns() == 3) { Log("el juego sigue a pantalla completa exclusiva: no se pausa (solo silenciado)"); return; }
              Thread.Sleep(150);
              if (Volatile.Read(ref freezeGen) == gen) Freeze.On(a);
            }) { IsBackground = true }.Start();
          }
          else if (l == "thaw") { Interlocked.Increment(ref freezeGen); Freeze.Off(); }
          else if (l.StartsWith("trim")) { string a = l.Length > 5 ? l.Substring(5) : ""; new Thread(() => Trim(a)) { IsBackground = true, Priority = ThreadPriority.BelowNormal }.Start(); }
          else if (l == "autoplay stop") AutoPlay.Stop();
          else if (l.StartsWith("autoplay ")) AutoPlay.Start(l.Substring(9));
        }
      } catch { }
      try { Freeze.Off(); Audio.Unmute(); } catch { }   // (Playnido se ha cerrado: el juego, como estaba)
      Environment.Exit(0);
    }) { IsBackground = true }.Start();
    string dir = Environment.GetEnvironmentVariable("PLAYNIDO_DATA");
    if (!string.IsNullOrEmpty(dir)) logFile = System.IO.Path.Combine(dir, "pad.log");
    if (!string.IsNullOrEmpty(dir)) { Freeze.File = System.IO.Path.Combine(dir, "frozen.txt"); Freeze.Recover(); }
    Freeze.Log = Log;
    AutoPlay.Say = Say; AutoPlay.Log = Log; AppMode.Log = Log; WebTop.Log = Log; NoJoy.Log = Log; Nav.Log = Log; NoJoy.Start();
    SteamHookStart();
    PadHub hub = PadHub.Shared;
    hub.Start();
    Log("--- arranca pad.exe");
    new Thread(() => { Thread.Sleep(2500); try { PadSnapshot q; hub.Poll(out q); Log("mandos: " + q.Count + Environment.NewLine + hub.Inventory()); } catch (Exception e) { Log("mandos: error " + e.Message); } }) { IsBackground = true }.Start();
    bool prev = false, fired = false, ce = false; DateTime at = DateTime.MinValue, relAt = DateTime.MinValue, sampleAt = DateTime.MinValue;
    while (true) {
      PadSnapshot s; try { hub.Poll(out s); } catch { Thread.Sleep(200); continue; }
      AutoPlay.Feed(s);   // (el teclado en pantalla, si está abierto)
      bool g = (s.Buttons & PadBtn.Guide) != 0;
      try { AppMode.Feed(s, g || prev); } catch { }
      DateTime now = DateTime.UtcNow;
      if ((now - sampleAt).TotalMilliseconds >= 50) { sampleAt = now; try { Sample(); SteamGuard(); HomeGuard(); } catch { } }
      if (g && !prev) {
        at = now; fired = false; ce = CeDelante();
        Log("botón central: pulsado (delante: " + fgName + ")" + (ce ? " — la consola: un toque es su menú; mantenido, Playnido" : ""));
        if (ce) { steamGuardBack = ceFg != IntPtr.Zero && IsWindow(ceFg) ? ceFg : realFg; steamGuardUntil = now.AddMilliseconds(2500); }
        // (el usuario: «para salir del reposo he dado al botón del centro y se ha abierto Steam») con cualquier cosa delante -también Playnido,
        // en su reposo o en su inicio-: si Steam se pone delante con este botón, se esconde y vuelve lo que había
        else ArmGuard();
      }
      if (!g && prev) {
        Log("botón central: suelto (" + (int)(now - at).TotalMilliseconds + " ms)");
        // (Steam hace lo suyo al SOLTAR el botón: la guardia cuenta desde aquí; vuelve lo que esté delante ahora -Playnido tras mantener-)
        IntPtr fgNow = GetForegroundWindow(); uint fp; string fn = fgNow != IntPtr.Zero ? NameOf(fgNow, out fp) : "";
        Guard(fgNow != IntPtr.Zero && fgNow != qcWin && !IsSteam(fn) && !IsShell(fn) ? fgNow : IntPtr.Zero, 2500);
      }
      if (g) relAt = now;
      if ((now - relAt).TotalMilliseconds < 600) NoTaskView();
      // (el usuario: «si mantengo el botón del mando en el Remote Play, en vez de hacer la función de PS5 de ir al menú de PS5 se vuelve al
      // launcher; tiene que hacer lo de PS5») con el Remote Play de la PS5 delante, mantener el botón es el botón PS de la PS5 (el puente lo
      // manda a partir de 1 s): Playnido no hace nada. A Playnido se vuelve desde el menú de la consola (un toque) o al cerrarla.
      if (g && !fired && (now - at).TotalMilliseconds >= LONG_MS) {
        fired = true;
        if (ce && ceMode == "ps5" && !fgName.Contains("Steam")) Log("mantenido con el Remote Play de la PS5 delante: es el botón PS de la PS5 (no se vuelve a Playnido)");
        else Home();
      }
      if (!g && prev && !fired) { fired = true; if (!ce) Tap(); }
      prev = g;
      Thread.Sleep(10);
    }
  }
}
}
