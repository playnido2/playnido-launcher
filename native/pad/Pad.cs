// pad.exe: el botón central de cualquier mando (Xbox / PS / HOME), como en PS5:
//   - un toque: el menú rápido de Playnido (amigos, música, Discord, Bluetooth, wifi…) encima del juego o de la app. Escribe «tap».
//     Con la consola (ConsoleEnhancer) delante, el toque es el de su menú: Playnido no hace nada.
//   - mantenerlo (0,6 s): de vuelta a Playnido, donde lo dejaste, también desde la consola. Escribe «home».
//     Con el Remote Play de la PS5 delante, mantenerlo es el botón PS de la PS5 (lo manda el puente de la consola): Playnido no hace nada.
//     (Windows 11 abre su vista de tareas al mantener el botón Xbox a los ~0,75 s: en el modo consola de Playnido se le quita mientras dura
//     -TareasXbox, Apps.cs- y, si aun así sale, se cierra al momento)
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
  [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern void SwitchToThisWindow(IntPtr h, bool altTab);

  // Windows (la Game Bar nueva) abre la vista de tareas al mantener el botón Xbox: si sale mientras se mantiene el botón central
  // (o justo al soltarlo), se cierra con Esc al instante, para que solo pase lo de Playnido.
  // (10-12-2026) en el modo consola Windows ya no la abre (TareasXbox, Apps.cs): esto queda para cuando no se ha podido quitar
  static bool IsTaskView(IntPtr h) {
    var c = new System.Text.StringBuilder(64);
    GetClassName(h, c, 64);
    string k = c.ToString();
    return k == "XamlExplorerHostIslandWindow" || k == "MultitaskingViewFrame";
  }
  static int tvEscN;   // (Esc seguidos a la misma vista de tareas: al registro solo el primero)
  static int tvGen, tvVuelta = -1;   // (cada pulsación del botón central sube tvGen; tvVuelta: la última que ya ha puesto la consola delante)
  static bool NoTaskView() {
    if (!IsTaskView(GetForegroundWindow())) { tvEscN = 0; return false; }
    if (tvEscN++ == 0) Log("vista de tareas de Windows abierta: se cierra");
    keybd_event(0x1B, 0, 0, Inj.Mark); keybd_event(0x1B, 0, 2, Inj.Mark); Thread.Sleep(80);
    return true;
  }

  // ---------- qué hay delante ----------
  // (la consola son varios programas: ConsoleEnhancer.exe, ConsoleEnhancerEngine.exe —la imagen de la consola—,
  // «ConsoleEnhancer Settings.exe» —sus ajustes— y CePuente*.exe: cualquiera de ellos delante cuenta; y la Xbox por Remote Play, que la
  // consola abre en xbox.com/play en una ventana de Edge)
  // (10-12-2026: el nombre caduca a los 2 s -Windows reutiliza los números de proceso-; ProcNames, Apps.cs)
  static string NameOf(IntPtr h, out uint pid) {
    GetWindowThreadProcessId(h, out pid);
    string n = ProcNames.Of(pid);
    return n.Length > 0 ? n : "?";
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
    if (fg == IntPtr.Zero) return;
    if (fg == win || fg == qcWin) { goodFg = fg; return; }
    uint pid; string n = NameOf(fg, out pid);
    if (IsSteam(n) || IsShell(n) || pid == myPid) return;
    if (Ghost(fg, n)) { GhostOut(fg); return; }
    goodFg = fg;
    realFg = fg;
    if (IsCe(fg, n)) { ceFg = fg; ceSeen = DateTime.UtcNow; }
  }
  // ---------- la consola precargada, escondida, no se queda el foco ----------
  // (12-12-2026, Dark Souls III: «al darle a cerrar juego se queda parado el launcher y tengo que mantener el botón del centro») 10 s después de
  // volver a Playnido se precarga la consola (ConsoleEnhancer --precarga, sin nada a la vista) y, al crear sus ventanas -una de 2x2 fuera de la
  // pantalla, otra invisible-, Windows les daba el foco: Playnido se veía pero el mando no movía nada y un toque del botón central era «la
  // consola». Sin la consola abierta («cemode» vacío), una ventana suya que no se ve devuelve el foco a lo de antes, al momento
  static IntPtr goodFg = IntPtr.Zero;   // (lo último delante que se veía: Playnido, el menú rápido, un juego o una app)
  static int ghostN, ghostFrom;
  static bool Seen(IntPtr h) {
    if (!IsWindowVisible(h) || IsIconic(h) || MonitorFromWindow(h, 0) == IntPtr.Zero) return false;
    WRC r; return GetWindowRect(h, out r) && r.R - r.L >= 40 && r.B - r.T >= 40;
  }
  static bool Ghost(IntPtr h, string name) { return ceMode == "" && AppMode.ConsoleUi && name.StartsWith("ConsoleEnhancer", StringComparison.OrdinalIgnoreCase) && !Seen(h); }
  static void GhostOut(IntPtr h) {
    IntPtr back = goodFg != IntPtr.Zero && IsWindow(goodFg) && Seen(goodFg) ? goodFg : win;
    if (back == IntPtr.Zero || !Seen(back)) return;   // (Playnido minimizado: no hay nada que devolver)
    int now = Environment.TickCount;
    if (unchecked(now - ghostFrom) > 20000) { ghostFrom = now; ghostN = 0; }
    if (++ghostN > 12) { if (ghostN == 13) Log("la consola precargada se lleva el foco una y otra vez: se deja 20 s"); return; }
    ToFront(back);
    if (ghostN <= 3) Log("la consola precargada, escondida, se había llevado el foco: " + (GetForegroundWindow() == back ? "devuelto" : "Windows no lo ha dejado devolver") + (back == win ? " a Playnido" : ""));
  }
  // ¿Es la consola lo que hay delante? (también si Steam se acaba de poner delante con el mismo botón: lo de antes era la consola)
  static bool CeDelante() {
    try {
      IntPtr fg = GetForegroundWindow(); uint pid;
      fgName = NameOf(fg, out pid);
      if (Ghost(fg, fgName)) { fgName = "Playnido (la consola precargada, escondida, con el foco)"; return false; }
      if (IsCe(fg, fgName)) return true;
      if (IsSteam(fgName) && (DateTime.UtcNow - ceSeen).TotalMilliseconds < 1500) { fgName += " (Steam encima de la consola)"; return true; }
      // (10-12-2026, el usuario: «el botón del centro sigue sin ir bien para la consola») la vista de tareas de Windows (explorer) que acaba
      // de abrir el mismo botón encima de la consola sigue siendo la consola: antes, un toque con ella aún delante abría el menú rápido de
      // Playnido encima del Remote Play («toque: menú rápido (delante: explorer)») y luego la consola y el menú se peleaban por el primer plano
      if (IsShell(fgName) && ceMode != "" && ceFg != IntPtr.Zero && IsWindow(ceFg) && (DateTime.UtcNow - ceSeen).TotalMilliseconds < 2000) { fgName += " (vista de tareas encima de la consola)"; return true; }
      return false;
    } catch { fgName = "?"; return false; }
  }

  // ---------- Steam se pone delante con el botón central ----------
  // Steam abre su menú (Big Picture) con el mismo botón aunque se le quite en sus ajustes. Si hasta 2,5 s después de pulsarlo una ventana
  // de Steam se pone delante del juego o de la consola, se minimiza y vuelve lo que había, al momento (antes se veía Steam un instante)
  static DateTime steamGuardUntil = DateTime.MinValue; static IntPtr steamGuardBack = IntPtr.Zero;
  // (14-12-2026, el usuario: «¿es necesario que se abra la cosa blanca al darle al botón del centro en la aplicación de la capturadora?») era
  // la ventana de Steam que tenías minimizada: Steam la restaura al soltar el botón (con su animación, y en blanco mientras se repinta) y
  // aquí se volvía a minimizar (otra animación): se veía un fogonazo blanco. Ahora, al PULSAR -Steam hace lo suyo al soltar-, sus ventanas
  // minimizadas se esconden; si Steam las saca, se esconden en el acto sin llegar a pintarse (como las nuevas), y al acabar la guardia
  // vuelven a quedar minimizadas como estaban (SW_SHOWMINNOACTIVE: sin ponerse delante). Las que se veían detrás no se minimizan: solo
  // vuelve delante lo que había (sin animación)
  delegate bool SgEnum(IntPtr h, IntPtr l);
  [DllImport("user32.dll", EntryPoint = "EnumWindows")] static extern bool SgEnumWindows(SgEnum f, IntPtr l);
  static readonly System.Collections.Generic.List<IntPtr> steamPreHid = new System.Collections.Generic.List<IntPtr>();
  static System.Threading.Timer steamPreT;
  static void SteamPreHide(int ms) {
    try {
      var L = new System.Collections.Generic.List<IntPtr>();
      SgEnumWindows((h, l) => { try { if (IsWindowVisible(h) && IsIconic(h)) { uint p; if (IsSteam(NameOf(h, out p))) L.Add(h); } } catch { } return true; }, IntPtr.Zero);
      lock (steamPreHid) foreach (IntPtr h in L) { if (!steamPreHid.Contains(h)) { ShowWindow(h, 0); steamPreHid.Add(h); } }
      if (L.Count > 0) Log("botón central: " + L.Count + " ventana(s) de Steam minimizadas escondidas mientras dura la guardia");
      if (steamPreHid.Count > 0) {
        if (steamPreT != null) steamPreT.Dispose();
        steamPreT = new System.Threading.Timer(_ => SteamPreBack(), null, ms + 1500, System.Threading.Timeout.Infinite);
      }
    } catch { }
  }
  static void SteamPreBack() {
    if (DateTime.UtcNow < steamGuardUntil) { steamPreT = new System.Threading.Timer(_ => SteamPreBack(), null, 1000, System.Threading.Timeout.Infinite); return; }
    lock (steamPreHid) { foreach (IntPtr h in steamPreHid) try { if (IsWindow(h) && !IsWindowVisible(h)) ShowWindow(h, 7); } catch { } steamPreHid.Clear(); }   // SW_SHOWMINNOACTIVE
  }
  static bool SteamPre(IntPtr h) { lock (steamPreHid) return steamPreHid.Contains(h); }
  static void ArmGuard() {
    IntPtr fg = GetForegroundWindow(); uint pid; string n = fg != IntPtr.Zero ? NameOf(fg, out pid) : "";
    IntPtr back = fg != IntPtr.Zero && !IsSteam(n) && !IsShell(n) ? fg : (win != IntPtr.Zero ? win : realFg);
    if (back == qcWin && win != IntPtr.Zero) back = win;
    steamGuardBack = back; steamGuardUntil = DateTime.UtcNow.AddMilliseconds(3000);
  }
  static IntPtr GuardTarget() {
    IntPtr h = steamGuardBack;
    if (h != IntPtr.Zero && IsWindow(h) && IsWindowVisible(h)) return h;
    if (ceMode != "" && ceFg != IntPtr.Zero && IsWindow(ceFg) && IsWindowVisible(ceFg)) return ceFg;
    return win;
  }
  static void SteamBehind(IntPtr h) {
    if (SteamPre(h) || IsIconic(h)) { ShowWindow(h, 0); return; }
    // La ventana de Steam ya abierta puede restaurarse sin EVENT_OBJECT_SHOW.
    // Déjala al fondo sin animación, conservando su estado y su botón de la barra.
    if (ceMode != "" && IsWindowVisible(h))
      SetWindowPos(h, new IntPtr(1), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010 | 0x4000);
  }
  static void SteamGuard() {
    if (DateTime.UtcNow > steamGuardUntil) return;
    IntPtr fg = GetForegroundWindow();
    if (fg == IntPtr.Zero || fg == win || fg == qcWin) return;
    uint pid; string n = NameOf(fg, out pid);
    if (!IsSteam(n)) return;
    IntPtr back = GuardTarget();
    if (back == IntPtr.Zero || !IsWindow(back)) return;
    IntPtr root = GetAncestor(fg, 2); if (root == IntPtr.Zero) root = fg;
    SteamBehind(root);
    ToFront(back);
    Log("Steam al fondo con el botón central, vuelve " + (back == ceFg ? "la consola" : "lo de antes"));
    // En captura Steam puede crear otra ventana tras tomar el foco.
    if (ceMode == "") steamGuardUntil = DateTime.MinValue;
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
  // (12-12-2026, el usuario: «se sigue abriendo la ventana de Fan Control en mi otro PC, tiene que ocultarse todas las apps de ese estilo»)
  // en modo consola Playnido esconde (o tapa, si van como administrador) las ventanas de otros programas que salen solas, mirándolas cada
  // 700 ms: hasta entonces se veían. Con «extguard 1» este aviso de Windows le dice al momento que ha aparecido o se ha puesto delante una
  // ventana de otro programa («extwin <hwnd>»), y Playnido la mira ya. Como mucho un aviso cada 60 ms (los de en medio, juntos en uno)
  static volatile bool extGuard = false;
  static int extLast = 0, extPend = 0;
  static Timer extTimer;
  static void ExtSee(IntPtr h) {
    try {
      if (GetAncestor(h, 2) != h || !IsWindowVisible(h)) return;
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (pid == myPid) return;
      int now = Environment.TickCount;
      if (unchecked(now - extLast) >= 60) { extLast = now; Say("extwin " + h.ToInt64()); }
      else if (Interlocked.Exchange(ref extPend, 1) == 0) extTimer = new Timer(_ => { extPend = 0; extLast = Environment.TickCount; Say("extwin " + h.ToInt64()); }, null, 90, Timeout.Infinite);
    } catch { }
  }
  // «mouse x y down|up» (píxeles de verdad; «up» donde esté): el botón Ⓐ de la persona, en los marcos de otras webs dentro de la página (las
  // casillas «no soy un robot», los pagos con tarjeta), a los que no llegan los clics que manda Electron
  [DllImport("user32.dll", EntryPoint = "SetCursorPos")] static extern bool MCur(int x, int y);
  [DllImport("user32.dll", EntryPoint = "mouse_event")] static extern void MEv(uint f, int x, int y, int d, UIntPtr e);
  [DllImport("user32.dll", EntryPoint = "SetThreadDpiAwarenessContext")] static extern IntPtr MDpi(IntPtr c);
  static void MouseAt(string a) {
    string[] p = a.Trim().Split(' '); int x, y;
    if (p[p.Length - 1] == "up") { MEv(0x0004, 0, 0, 0, Inj.Mark); return; }
    if (p.Length < 3 || !int.TryParse(p[0], out x) || !int.TryParse(p[1], out y)) return;
    IntPtr old = IntPtr.Zero; try { old = MDpi(new IntPtr(-4)); } catch { }
    try { MCur(x, y); Thread.Sleep(30); MEv(0x0002, 0, 0, 0, Inj.Mark); }
    finally { if (old != IntPtr.Zero) try { MDpi(old); } catch { } }
  }
  static void OnWinEvent(IntPtr hook, uint ev, IntPtr hwnd, int idObject, int idChild, uint thread, uint time) {
    if (extGuard && idObject == 0 && hwnd != IntPtr.Zero && hwnd != win && hwnd != qcWin) ExtSee(hwnd);
    try { uint gp; if (ev == 0x0003 && idObject == 0 && hwnd != IntPtr.Zero && hwnd != win && hwnd != qcWin && ceMode == "" && Ghost(hwnd, NameOf(hwnd, out gp)) && GetForegroundWindow() == hwnd) GhostOut(hwnd); } catch { }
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
        // (la que estaba minimizada y se ha escondido al pulsar: otra vez escondida. La que se veía detrás: se queda detrás, sin minimizarla)
        SteamBehind(hwnd);
      }
      IntPtr back = GuardTarget();
      if (back != IntPtr.Zero && IsWindow(back)) ToFront(back);
      if (++steamHidN <= 40) Log("Steam (" + (ev == 0x8002 ? "ventana nueva" : "delante") + ") al pulsar el botón central: " + (ev == 0x8002 || SteamPre(hwnd) ? "escondida" : "detrás") + " al momento, vuelve " + (back == ceFg ? "la consola" : back == win ? "Playnido" : "lo de antes"));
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
  // (12-12-2026) un juego o una app colgados (o recién salidos de la pausa) no contestan: ShowWindow y BringWindowToTop se quedaban esperando a
  // su ventana (medido: indefinidamente) y con ellos el hilo de pad.exe que la ponía delante. Sin contestar en 150 ms, se le pide sin esperar
  [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr h, uint m, IntPtr w, IntPtr l, uint f, uint ms, out IntPtr r);
  static bool Colgada(IntPtr h) { IntPtr r; return SendMessageTimeout(h, 0, IntPtr.Zero, IntPtr.Zero, 0x0002, 150, out r) == IntPtr.Zero; }   // (WM_NULL, SMTO_ABORTIFHUNG)
  static void ToFront(IntPtr h) {
    if (h == IntPtr.Zero) return;
    bool hung = Colgada(h);
    if (IsIconic(h)) { if (hung) ShowWindowAsync(h, 9); else ShowWindow(h, 9); }   // SW_RESTORE
    if (GetForegroundWindow() == h) return;
    if (!hung) BringWindowToTop(h);
    if (SetForegroundWindow(h) && GetForegroundWindow() == h) return;
    keybd_event(0x12, 0, 0, Inj.Mark); keybd_event(0xE8, 0, 0, Inj.Mark); keybd_event(0xE8, 0, 2, Inj.Mark); keybd_event(0x12, 0, 2, Inj.Mark);   // (Alt con una tecla muda en medio: así la app de delante no abre su barra de menú)
    SetForegroundWindow(h);
  }
  [DllImport("user32.dll", EntryPoint = "GetWindowLongW")] static extern int Estilo(IntPtr h, int i);
  // Encima de las demás sin quitarle el foco a nada. (12-12-2026) con HWND_TOP, Windows no la sube por encima de la ventana que tiene el foco
  // (da «bien» y no hace nada, comprobado): siempre encima un instante y otra vez normal, sí. Una que ya es «siempre encima» se queda como está
  static void Encima(IntPtr h) {
    if (!IsWindow(h)) return;
    const uint f = 0x0001 | 0x0002 | 0x0010 | 0x4000;   // SWP_NOSIZE | NOMOVE | NOACTIVATE | ASYNCWINDOWPOS (12-12-2026: con la app colgada, se quedaba esperando y con ella todas las órdenes de Playnido)
    bool top = (Estilo(h, -20) & 0x8) != 0;   // WS_EX_TOPMOST
    SetWindowPos(h, new IntPtr(-1), 0, 0, 0, 0, f);
    if (!top) SetWindowPos(h, new IntPtr(-2), 0, 0, 0, 0, f);
  }
  // Delante y que se quede (reintenta 3 s)
  // (10-12-2026, el usuario: «al salir de Netflix…») mantener el botón central (Home), o un toque (Tap), cancela lo que aún se esté poniendo delante: antes,
  // una app pedida delante justo antes (el menú rápido, «volver a la app») podía seguir reintentando y ponerse otra vez encima de Playnido
  static int frontGen;
  // (10-12-2026, el usuario: «he abierto Dark Souls… y se ha vuelto a buguear») un juego a pantalla completa exclusiva se minimiza solo al
  // perder el foco (el menú rápido encima). Al volver, Windows lo ponía delante pero se quedaba minimizado (156x24, sin pintarse): se veía
  // Playnido y el mando no hacía nada. Delante de verdad = delante y no minimizada; si está delante minimizada, se le pide que se restaure
  // ella misma (como su botón de la barra de tareas), ya con el foco
  // Y con su tamaño: el 10-12 Dark Souls III salió delante sin minimizar pero de 156x24 (el tamaño de una minimizada, sin pintarse).
  // Tiny: así de pequeña (menos de 300x50 sin escalar, la barrita de una minimizada con cualquier escala; ninguna ventana de verdad)
  static bool Tiny(IntPtr h) { WRC r; return GetWindowRect(h, out r) && r.R - r.L < 300 && r.B - r.T < 50; }
  static bool Up(IntPtr h) { return GetForegroundWindow() == h && !IsIconic(h) && !Tiny(h); }
  static string NotUp(IntPtr h) {
    if (!IsWindow(h)) return "se ha cerrado";
    if (GetForegroundWindow() != h) return "Windows no la ha dejado delante" + (IsIconic(h) ? " (minimizada)" : "");
    WRC r; GetWindowRect(h, out r);
    return IsIconic(h) ? "delante, pero sigue minimizada" : "delante, pero sin su tamaño (" + (r.R - r.L) + "x" + (r.B - r.T) + ")";
  }
  // n: intentos hechos. El primero, como siempre (ToFront); después, si sigue minimizada detrás, como Alt+Tab (la restaura y la pone delante
  // a la vez: restaurada sin el foco, un juego a pantalla completa exclusiva se vuelve a minimizar); delante pero minimizada, que se restaure ella.
  // Delante, sin minimizar y diminuta: está volviendo a su tamaño (se espera)
  static void Raise(IntPtr h, ref int n) {
    bool fg = GetForegroundWindow() == h, min = IsIconic(h);
    if (n == 0 || (!fg && !min)) ToFront(h);
    else if (!fg) { keybd_event(0x12, 0, 0, Inj.Mark); keybd_event(0xE8, 0, 0, Inj.Mark); keybd_event(0xE8, 0, 2, Inj.Mark); keybd_event(0x12, 0, 2, Inj.Mark); SwitchToThisWindow(h, true); }
    else if (!min) { }
    else if (n % 2 == 1) PostMessage(h, 0x0112, (IntPtr)0xF120, IntPtr.Zero);   // WM_SYSCOMMAND SC_RESTORE
    else ShowWindowAsync(h, 9);   // SW_RESTORE
    n++;
  }
  // (11-12-2026) lo del modo consola anclado de Consola.cs: el cursor azul, Alt+F4 sin Windows a la vista y las ventanas de iniciar sesión
  // tapando su pantalla. En modo escritorio o consola «libre», nada
  static void Consola() {
    bool on = AppMode.ConsoleUi && NoJoy.NoShrink;
    AltF4.On = on; Login.Anchored = on;
    BlueCursor.Set(on);
  }
  static void FrontSure(IntPtr h, string why) {
    if (h == IntPtr.Zero) return;
    AllowSetForegroundWindow(-1);
    int gen = frontGen;
    new Thread(() => {
      var sw = System.Diagnostics.Stopwatch.StartNew(); long next = 0; int n = 0;
      while (gen == frontGen && !Up(h) && sw.ElapsedMilliseconds < 3000) { if (sw.ElapsedMilliseconds >= next) { Raise(h, ref n); next += 300; } Thread.Sleep(15); }
      Log(why + ": " + (Up(h) ? "delante a los " + sw.ElapsedMilliseconds + " ms" : gen != frontGen ? "ya no (se ha pulsado el botón central)" : NotUp(h)));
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
    if (f0 != IntPtr.Zero && Ghost(f0, n)) { f0 = win; n = ""; }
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
    Interlocked.Increment(ref frontGen);   // (lo que se estuviera poniendo delante, ya no: FrontSure)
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
    Interlocked.Increment(ref frontGen);   // (10-12-2026) lo que se estuviera poniendo delante (una vuelta que reintenta), ya no: sale el menú
    IntPtr f0 = GetForegroundWindow();
    if (f0 != qcWin && f0 != win) Remember();
    // Esperar a fronth: el menú aún está oculto y no tiene su primer fotograma.
    AllowSetForegroundWindow(-1);
    Say("tap");
    Log("toque: menú rápido (delante: " + fgName + ")");
  }
  // «back»: vuelve al juego (o a la consola o la app) que había delante al pulsar el botón central
  // (10-12-2026) reintenta hasta que está delante y entera (un juego minimizado solo al salir el menú rápido -Dark Souls III-: hasta 4 s,
  // lo que tarda en volver a su pantalla completa); antes, un solo intento. «back no» si ya no está (la app se ha cerrado) o no ha
  // vuelto: Playnido se pone delante (main.js backFailed), nunca sin nada delante y el mando sin hacer nada
  static void Back() {
    IntPtr h = lastFg;
    if (h == IntPtr.Zero || !IsWindow(h)) h = realFg;
    BackTo(h);
  }
  // («backh <hwnd>»: lo mismo con una ventana concreta -«Volver al juego» del menú rápido, la del juego por su carpeta-)
  static void BackTo(IntPtr h) {
    homeGuardUntil = DateTime.MinValue;   // (se ha pedido volver: ya no se impide)
    if (h == IntPtr.Zero || !IsWindow(h) || !IsWindowVisible(h)) { Say("back no"); Log("vuelta: lo de antes ya no está (se ha cerrado)"); return; }
    bool min = IsIconic(h); int gen = frontGen;
    AllowSetForegroundWindow(-1);
    new Thread(() => {
      var sw = System.Diagnostics.Stopwatch.StartNew(); long next = 0; int n = 0; bool slow = min;   // (minimizada o diminuta: hasta 4 s)
      while (gen == frontGen && IsWindow(h) && !Up(h)) {
        if (IsIconic(h) || Tiny(h)) slow = true;
        if (sw.ElapsedMilliseconds >= (slow ? 4000 : 2000)) break;
        if (sw.ElapsedMilliseconds >= next) { Raise(h, ref n); next = sw.ElapsedMilliseconds + 300; }
        Thread.Sleep(15);
      }
      bool ok = Up(h);
      Say(ok ? "back ok" : gen != frontGen ? "back skip" : "back no");   // (skip: se ha pulsado el botón central mientras -Playnido ya vuelve o sale el menú-)
      Log("vuelta (ventana " + h + (min ? ", estaba minimizada" : "") + "): " + (ok ? "delante a los " + sw.ElapsedMilliseconds + " ms" + (n > 1 ? " (" + n + " intentos)" : "") : gen != frontGen ? "ya no (se ha pulsado el botón central)" : NotUp(h)));
    }) { IsBackground = true }.Start();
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
    // (--dlgtest: lo mismo con un diálogo -«appdlg»-; «a» = A, «b» = B)
    if (args.Length > 1 && (args[0] == "--apptest" || args[0] == "--dlgtest" || args[0] == "--chattest")) {   // (prueba sin mando del modo de las apps, con pulsaciones de mentira: pad.exe --apptest <hwnd> d r rs …)
      long th; if (!long.TryParse(args[1], out th)) return;
      Action<string> pr = m => Console.WriteLine("log: " + m);
      AppMode.Log = pr; Nav.Log = pr;
      AppMode.Enabled = false; AppMode.ConsoleUi = true;
      if (args[0] == "--dlgtest") AppMode.Dlg("+" + th); else if (args[0] == "--chattest") AppMode.Chat("+" + th); else AppMode.Hwnd("+" + th);
      Nav.TestFront(new IntPtr(th));
      Func<uint, PadSnapshot> snap = b => new PadSnapshot { Buttons = b, Count = 1 };
      for (int i = 0; i < 90; i++) { AppMode.Feed(snap(0), false); Thread.Sleep(10); }
      Console.WriteLine("empieza: " + Nav.TestDesc());
      for (int k = 2; k < args.Length; k++) {
        string c = args[k];
        uint b = c == "d" ? PadBtn.Down : c == "u" ? PadBtn.Up : c == "l" ? PadBtn.Left : c == "r" ? PadBtn.Right : c == "rb" ? PadBtn.RB : c == "b" ? PadBtn.B : c == "a" ? PadBtn.A : 0;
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
    // (prueba: pad.exe --exttest <segundos>: los avisos «extwin» de las ventanas que aparecen o se ponen delante, sin nada más)
    if (args.Length > 1 && args[0] == "--exttest") { int s; if (!int.TryParse(args[1], out s)) s = 5; extGuard = true; SteamHookStart(); Thread.Sleep(s * 1000); return; }
    if (args.Length > 0 && args[0] == "--lista") {   // (diagnóstico: los mandos que ve)
      PadHub.Shared.Start(); Thread.Sleep(1500); PadSnapshot q; PadHub.Shared.Poll(out q);
      Console.WriteLine(PadHub.Shared.Inventory()); return;
    }
    if (args.Length > 0 && args[0] == "--audio") { Console.WriteLine(Audio.ActivePids()); return; }   // (diagnóstico: quién suena)
    if (args.Length > 0 && args[0] == "--tareastest") { Environment.Exit(TareasXbox.Test() == 0 ? 0 : 1); }   // (prueba: el ajuste de la vista de tareas, en una clave de prueba)
    // (11-12-2026, pruebas de Consola.cs: el cursor azul -lo pone, lo dibuja y lo quita-, qué ve en una ventana para iniciar sesión, la música)
    if (args.Length > 1 && args[0] == "--cursortest") { BlueCursor.Log = m => Console.WriteLine("log: " + m); Console.WriteLine(BlueCursor.Test(args[1])); return; }
    if (args.Length > 0 && args[0] == "--gamedlgtest") Environment.Exit(AppMode.GameDlgTest());   // (13-12-2026: los avisos de los juegos con el mando)
    if (args.Length > 0 && args[0].StartsWith("--osktest=")) Environment.Exit(Osk.Test(args[0].Substring(10)));   // (13-12-2026: el teclado en pantalla sin enseñarlo ni escribir: dónde va, B, foto)
    if (args.Length > 0 && args[0] == "--cursorapptest") { BlueCursor.Log = AppMode.Log = m => Console.WriteLine("log: " + m); Environment.Exit(AppMode.CursorTest()); }   // (12-12-2026: el cursor azul al cambiar de app, Apps.cs)
    if (args.Length > 1 && args[0] == "--logintest") { long lh; if (long.TryParse(args[1], out lh)) Console.WriteLine(Login.Test(new IntPtr(lh))); return; }
    if (args.Length > 0 && args[0] == "--mediatest") {
      Media.Log = m => Console.WriteLine("log: " + m);
      var done = new ManualResetEvent(false);
      Media.Ask(args.Length > 1 ? args[1] : "", r => { Console.WriteLine("media " + r.Replace("\x1f", " | ")); done.Set(); });
      done.WaitOne(10000); return;
    }
    // (10-12-2026) antes de leer la entrada -una de las primeras órdenes es «uimode»-: la vista de tareas del botón Xbox, como estaba si el
    // pad.exe de antes se cerró de golpe con ella quitada (TareasXbox, Apps.cs); y al apagar Windows o cerrar la sesión, también como estaba
    {
      string d0 = Environment.GetEnvironmentVariable("PLAYNIDO_DATA");
      if (!string.IsNullOrEmpty(d0)) { logFile = System.IO.Path.Combine(d0, "pad.log"); TareasXbox.File = System.IO.Path.Combine(d0, "tareas-xbox.txt"); }
      TareasXbox.Log = Log; TareasXbox.Recover();
      try { Microsoft.Win32.SystemEvents.SessionEnded += (o, e) => TareasXbox.Dejar("Windows se apaga o se cierra la sesión"); } catch { }
      // (11-12-2026) el cursor de Windows, como estaba si el pad.exe de antes se cerró de golpe con el azul puesto (Consola.cs)
      if (!string.IsNullOrEmpty(d0)) BlueCursor.File = System.IO.Path.Combine(d0, "cursor-azul.txt");
      BlueCursor.Log = Log; BlueCursor.Recover();
      try { Microsoft.Win32.SystemEvents.SessionEnded += (o, e) => BlueCursor.Set(false); } catch { }
      AltF4.Log = Log; AltF4.Say = Say; AltF4.Win = () => win; AltF4.Qc = () => qcWin; AltF4.Front = why => { if (win != IntPtr.Zero && IsWindow(win) && IsWindowVisible(win)) FrontSure(win, why); };
      Login.Log = Log; Login.Say = Say; Login.Win = () => win; Login.Qc = () => qcWin; Login.Cover = h => Cover(h); Login.Front = (h, why) => FrontSure(h, why);
      Media.Log = Log;
    }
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
          else if (l.StartsWith("extguard ")) extGuard = l.EndsWith("1");   // (12-12-2026: avisar de las ventanas de otros programas, ExtSee)
          else if (l == "back") Back();
          else if (l.StartsWith("backh ") && long.TryParse(l.Substring(6), out n)) BackTo(new IntPtr(n));
          else if (l == "front") FrontSure(win, "Playnido delante (al cerrar un juego, una app o la consola)");
          else if (l.StartsWith("fronth ") && long.TryParse(l.Substring(7), out n)) {
            IntPtr target = new IntPtr(n);
            if (target == qcWin && IsWindowVisible(target)) steamGuardBack = target;
            FrontSure(target, "menú rápido delante");
          }
          else if (l.StartsWith("mouse ")) MouseAt(l.Substring(6));   // (12-12-2026: el clic del mando, con el ratón de Windows: lib/browser.js)
          else if (l.StartsWith("key ")) { int vk; if (int.TryParse(l.Substring(4), out vk) && vk > 0 && vk < 256) { keybd_event((byte)vk, 0, 0, Inj.Mark); keybd_event((byte)vk, 0, 2, Inj.Mark); } }
          else if (l.StartsWith("appmode ")) AppMode.Enabled = l.EndsWith("1");
          else if (l.StartsWith("uimode ")) { AppMode.ConsoleUi = l.EndsWith("1"); TareasXbox.Consola(AppMode.ConsoleUi); Consola(); }   // (modo consola o escritorio; y la vista de tareas del botón Xbox, Apps.cs)
          else if (l.StartsWith("txt ")) Tx.Set(l.Substring(4));                     // (los textos que se ven, en el idioma de Playnido)
          // (una ventanita que no se deja esconder -va como administrador- ha salido encima de la app de delante: la app, otra vez encima,
          // sin cambiar el foco)
          else if (l.StartsWith("raise ") && long.TryParse(l.Substring(6), out n)) { Encima(new IntPtr(n)); }
          else if (l.StartsWith("bless ") || l.StartsWith("excl ") || l.StartsWith("unexcl ")) SinBordes.Do(l, Say, Log);   // (12-12-2026: SinBordes.cs)
          else if (l.StartsWith("noshrink ")) { NoJoy.NoShrink = l.EndsWith("1"); Consola(); }
          // (11-12-2026) la música del menú rápido: «media» (qué suena) y «media play|next|prev» (Consola.cs). La respuesta, en base64 de
          // UTF-8 (la salida de pad.exe va en la página de códigos de la consola: «Canción» llegaba rota)
          else if (l == "media" || l.StartsWith("media ")) Media.Ask(l.Length > 6 ? l.Substring(6).Trim() : "", r => Say("media " + Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes(r ?? ""))));
          else if (l.StartsWith("cemode")) { ceMode = l.Length > 7 ? l.Substring(7).Trim() : ""; ProcNames.Clear(); }   // (con qué está abierta la consola: cap, ps5, xbox, web; sus ventanas son de procesos nuevos)
          else if (l.StartsWith("appnames")) AppMode.SetNames(l.Length > 9 ? l.Substring(9) : "");
          else if (l.StartsWith("apphwnd ")) AppMode.Hwnd(l.Substring(8).Trim());
          else if (l.StartsWith("apptv ")) AppMode.Tv(l.Substring(6).Trim());
          else if (l.StartsWith("appchat ")) AppMode.Chat(l.Substring(8).Trim());   // (el chat de Steam: B lo cierra)
          else if (l.StartsWith("appweb ")) AppMode.Web(l.Substring(7).Trim());   // (la ventana de una tienda -Key4Games-: en modo consola, B la cierra)
          else if (l.StartsWith("appdlg ")) AppMode.Dlg(l.Substring(7).Trim());   // (un diálogo de Steam: A Intro, B Esc)
          else if (l.StartsWith("appown ")) AppMode.Own(l.Substring(7).Trim());
          else if (l.StartsWith("webtop ")) { ProcNames.Clear(); WebTop.Set(l.Substring(7)); }
          else if (l == "audio") new Thread(() => Say("audio " + Audio.ActivePids())) { IsBackground = true }.Start();
          else if (l.StartsWith("mute ")) { string a = l.Substring(5); int ag = Volatile.Read(ref Audio.Gen); new Thread(() => Audio.Mute(a, ag)) { IsBackground = true }.Start(); }
          else if (l == "unmute") { Interlocked.Increment(ref Audio.Gen); new Thread(Audio.Unmute) { IsBackground = true }.Start(); }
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
      // (12-12-2026, el usuario: «he cerrado el launcher y sigue apareciendo el círculo azul en el cursor») el cursor, lo primero -antes iba
      // detrás del sonido y la vista de tareas, y se cerraba el programa sin llegar-; y, si algo de lo demás se queda colgado, fuera a los 6 s
      new Thread(() => { Thread.Sleep(6000); Log("al cerrarse: algo no ha acabado en 6 s, se sale igual"); System.Diagnostics.Process.GetCurrentProcess().Kill(); }) { IsBackground = true }.Start();
      try { BlueCursor.Quit(); } catch { }                             // (el cursor de Windows, y ya no se vuelve a poner el azul)
      try { Freeze.Off(); } catch { }                                  // (Playnido se ha cerrado: el juego, como estaba)
      try { TareasXbox.Dejar("Playnido se ha cerrado"); } catch { }   // (y la vista de tareas del botón Xbox)
      try { AutoPlay.Stop(); } catch { }                               // (12-12-2026: la ventana de un lanzador escondida mientras se abría el juego: se quedaba abierta e invisible)
      try { Audio.Unmute(); } catch { }
      Environment.Exit(0);
    }) { IsBackground = true }.Start();
    string dir = Environment.GetEnvironmentVariable("PLAYNIDO_DATA");
    if (!string.IsNullOrEmpty(dir)) logFile = System.IO.Path.Combine(dir, "pad.log");
    if (!string.IsNullOrEmpty(dir)) { Freeze.File = System.IO.Path.Combine(dir, "frozen.txt"); Freeze.Recover(); }
    if (!string.IsNullOrEmpty(dir)) { Audio.File = System.IO.Path.Combine(dir, "silenciados.txt"); Audio.Log = Log; Audio.Recover(); }
    Freeze.Log = Log;
    AutoPlay.Say = Say; AutoPlay.Log = Log; AppMode.Log = Log; WebTop.Log = Log; NoJoy.Log = Log; NoJoy.Say = Say; Nav.Log = Log; NoJoy.Start();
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
      if ((now - sampleAt).TotalMilliseconds >= 50) { sampleAt = now; try { Sample(); SteamGuard(); HomeGuard(); AltF4.Tick(); } catch { } }
      if (g && !prev) {
        at = now; fired = false; ce = CeDelante();
        Interlocked.Increment(ref tvGen);   // (una vuelta de la consola pendiente de la pulsación de antes ya no vale)
        Log("botón central: pulsado (delante: " + fgName + ")" + (ce ? " — la consola: un toque es el menú rápido; mantenido, " + (ceMode == "ps5" ? "el botón PS de la PS5" : "Playnido") : ""));
        if (ce) { steamGuardBack = ceFg != IntPtr.Zero && IsWindow(ceFg) ? ceFg : realFg; steamGuardUntil = now.AddMilliseconds(2500); SteamPreHide(2500); }
        // (el usuario: «para salir del reposo he dado al botón del centro y se ha abierto Steam») con cualquier cosa delante -también Playnido,
        // en su reposo o en su inicio-: si Steam se pone delante con este botón, se esconde y vuelve lo que había
        else { ArmGuard(); SteamPreHide(3000); }
      }
      if (!g && prev) {
        Log("botón central: suelto (" + (int)(now - at).TotalMilliseconds + " ms)");
        // (Steam hace lo suyo al SOLTAR el botón: la guardia cuenta desde aquí; vuelve lo que esté delante ahora -Playnido tras mantener-)
        IntPtr fgNow = GetForegroundWindow(); uint fp; string fn = fgNow != IntPtr.Zero ? NameOf(fgNow, out fp) : "";
        Guard(fgNow != IntPtr.Zero && fgNow != qcWin && !IsSteam(fn) && !IsShell(fn) ? fgNow : IntPtr.Zero, 2500);
      }
      if (g) relAt = now;
      // (10-12-2026, el usuario: «bloquea que en el Remote Play al mantener el botón del centro vuelva al launcher») con el Remote Play de
      // la PS5 delante, mantener el botón es su botón PS: si Windows abre su vista de tareas, al cerrarla vuelve la imagen de la consola (antes
      // se quedaba delante lo que hubiera detrás, Playnido)
      // (después, el usuario: «el botón del centro sigue sin ir bien para la consola») una sola vuelta por pulsación (antes, un hilo por cada
      // Esc: hasta cuatro), cuando la vista de tareas ya se ha ido, y solo si no ha habido otra pulsación ni está delante el menú rápido de
      // Playnido (antes la consola se ponía encima del menú recién abierto). Si delante ha quedado Playnido, justo eso es lo que se tapa
      if ((now - relAt).TotalMilliseconds < 600 && NoTaskView() && ce && ceMode == "ps5" && ceFg != IntPtr.Zero && IsWindow(ceFg) && tvVuelta != tvGen) {
        tvVuelta = tvGen;
        IntPtr back = ceFg; int gen = tvGen;
        new Thread(() => {
          var sw = System.Diagnostics.Stopwatch.StartNew();
          while (sw.ElapsedMilliseconds < 1500 && IsTaskView(GetForegroundWindow())) Thread.Sleep(15);
          Func<bool> vale = () => gen == Volatile.Read(ref tvGen) && (qcWin == IntPtr.Zero || GetForegroundWindow() != qcWin);
          if (!vale()) { Log("vista de tareas cerrada: la consola no se pone delante (ha habido otra pulsación o está el menú rápido de Playnido)"); return; }
          ToFront(back); Thread.Sleep(250); if (vale() && GetForegroundWindow() != back) ToFront(back);
          Log("vista de tareas cerrada con el Remote Play de la PS5: la imagen de la consola otra vez delante (" + (GetForegroundWindow() == back ? "sí" : "Windows no la ha dejado") + ", a los " + sw.ElapsedMilliseconds + " ms)");
        }) { IsBackground = true }.Start();
      }
      // (el usuario: «si mantengo el botón del mando en el Remote Play, en vez de hacer la función de PS5 de ir al menú de PS5 se vuelve al
      // launcher; tiene que hacer lo de PS5») con el Remote Play de la PS5 delante, mantener el botón es el botón PS de la PS5 (el puente lo
      // manda desde los 0,6 s y, desde ahí, al menos 1,5 s: una pulsación larga, la que lleva a su inicio): Playnido no hace nada. A Playnido
      // se vuelve desde el menú de la consola (un toque) o al cerrarla.
      if (g && !fired && (now - at).TotalMilliseconds >= LONG_MS) {
        fired = true;
        if (ce && ceMode == "ps5" && !fgName.Contains("Steam")) Log("mantenido con el Remote Play de la PS5 delante: es el botón PS de la PS5 (no se vuelve a Playnido)");
        else Home();
      }
      // (13-12-2026, el usuario: «pasa todos los ajustes que tiene la app al menú rápido … y quita el menú de la app, que funcione como si
      // estuviera en un juego») con la consola delante, un toque también es el menú rápido de Playnido (en su tarjeta Consola, con todos sus
      // ajustes: renderer/qc-captura.js); la consola ya no abre el suyo (CE_MENU_PLAYNIDO, OrdenesPlaynido.cs). Antes, con ella delante,
      // aquí nada: el toque era de su menú
      if (!g && prev && !fired) { fired = true; Tap(); }
      prev = g;
      Thread.Sleep(10);
    }
  }
}
}
