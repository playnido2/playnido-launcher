// perf.exe: el rendimiento para el menú rápido de Playnido (límite de FPS, contador de FPS y datos avanzados).
// (el usuario: «en los juegos, en el menú rápido del botón del centro, añade un limitador de FPS estilo el de la Steam Deck y un activador
// o desactivador de contador de FPS, y avanzado para ver temperaturas de los componentes y uso de RAM y todo eso»)
// (y luego: «lo del límite de FPS añádelo también en AMD e Intel, y los FPS también, y temperatura»; «con el overlay activado en mi PC
// de doble monitor dan lagazos»)
// Sin permisos de administrador y en cualquier PC (NVIDIA, AMD, Intel):
//  - CPU y RAM: Windows (GetSystemTimes, GlobalMemoryStatusEx).
//  - GPU y VRAM: los contadores de Windows («GPU Engine» / «GPU Adapter Memory») con UNA consulta PDH cada 2 s. Antes eran cientos de
//    PerformanceCounter de .NET (uno por proceso y motor) y cada uno volvía a pedir a Windows la categoría entera: decenas de consultas
//    al driver de la gráfica por segundo, que daban tirones en los juegos (sobre todo con AMD y con dos pantallas, con más procesos).
//  - Temperatura de la GPU: la de Windows (D3DKMT, la que enseña el Administrador de tareas), vale para NVIDIA, AMD e Intel; si el driver
//    no la da, NVAPI con NVIDIA. Temperatura de la CPU: la zona térmica de Windows, solo si da un valor de verdad (si no, no se enseña).
//  - FPS: los eventos de Windows (ETW, como PresentMon y la Game Bar) de cada Present de DXGI (DirectX 10/11/12), D3D9 y del kernel
//    gráfico (Vulkan / OpenGL). Hace falta estar en el grupo «Usuarios del registro de rendimiento» (la Game Bar también lo pide) o ser
//    administrador; si no, RivaTuner Statistics Server si está abierto. «permfps» pide ese permiso una vez (Windows lo aplica al reiniciar).
//  - Límite de FPS: NVIDIA (driver, NVAPI), AMD (Radeon Chill o Frame Rate Target Control del driver, con ADLX -AmdX.cs-; sin ADLX, el
//    FRTC de ADL) o RivaTuner (si Windows deja guardar su perfil). Lo de AMD y RivaTuner va en un proceso aparte («--lim»), por si el
//    driver falla: así no se cae el contador.
// Órdenes por la entrada (UTF-8), una por línea: «stats 0|fps|full» (una línea JSON por segundo; «stats 1» = full), «fps <n> [nvidia|amd|rtss]»
// (0 = sin límite), «getfps [..]», «caps», «permfps», «games <carpeta>|<carpeta o .exe>…» (los juegos de PC abiertos: solo con uno de
// ellos delante se mide y se ve el contador; cada uno puede llevar «*<por cuánto>*<nombre>»: la generación de fotogramas del driver puesta
// en él -Games.Set-), «quit».
// Respuestas: «{...}» (los datos), «limit <ok|none|noadmin|error> <n> <quién|-> [con qué]», «curfps <n|-1> <quién|-> [estado]», «caps {...}»,
// «perm <ok|already|cancel|error>».
// (12-12-2026) En AMD, «getfps» da también el estado de antes (Chill, FRTC, Anti-Lag, Boost: AmdX.cs) y «fps <n> amd <estado>» lo devuelve
// tal cual al quitar el límite.
// FPS objetivo (NvProf.cs): «perf.exe --drs caps|apply|restore|read [archivo.json]», el perfil de NVIDIA de un juego (proceso aparte).
// AMD (AmdX.cs): «perf.exe --amd caps2|afmf <1|0>|get», lo que hay en el driver de AMD y AFMF (proceso aparte).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.MemoryMappedFiles;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Windows.Forms;
using Microsoft.Win32;

static class Perf {
  static readonly object outLock = new object();
  public static void Say(string s) { lock (outLock) { try { Console.Out.WriteLine(s); Console.Out.Flush(); } catch { } } }
  public static volatile int level;   // 0 nada, 1 solo FPS, 2 todo
  public static readonly string Self = System.Reflection.Assembly.GetExecutingAssembly().Location;
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();

  static int Panel(int delta) {
    int percent = -1, brightness = -1;
    bool ok = delta == 0;
    try {
      var power = SystemInformation.PowerStatus;
      if ((power.BatteryChargeStatus & BatteryChargeStatus.NoSystemBattery) == 0 &&
          power.BatteryLifePercent >= 0 && power.BatteryLifePercent <= 1)
        percent = (int)Math.Round(100 * power.BatteryLifePercent);
    } catch { }
    try {
      string name = null;
      using (var search = new System.Management.ManagementObjectSearcher(@"root\WMI","SELECT * FROM WmiMonitorBrightness WHERE Active=True"))
      using (var rows = search.Get()) {
        if (rows.Count == 1) foreach (System.Management.ManagementObject row in rows) {
          brightness = Convert.ToInt32(row["CurrentBrightness"]);
          name = row["InstanceName"] as string;
        }
      }
      if (name != null && delta != 0 && brightness >= 0 && brightness <= 100) {
        using (var search = new System.Management.ManagementObjectSearcher(@"root\WMI","SELECT * FROM WmiMonitorBrightnessMethods WHERE Active=True"))
        using (var rows = search.Get()) foreach (System.Management.ManagementObject row in rows) {
          if (!String.Equals(name,row["InstanceName"] as string,StringComparison.OrdinalIgnoreCase)) continue;
          int next = Math.Max(5,Math.Min(100,brightness + delta));
          if (next == brightness || (next-brightness)*delta < 0) break;
          var result = row.InvokeMethod("WmiSetBrightness",new object[]{(uint)0,(byte)next});
          ok = result != null && Convert.ToUInt32(result)==0;
          break;
        }
      }
    } catch { }
    Say("{\"percent\":"+percent+",\"brightness\":"+brightness+",\"ok\":"+(ok?"true":"false")+"}");
    return 0;
  }
  static int Main(string[] args) {
    if (args.Length > 0 && args[0] == "--panel")
      return Panel(args.Length == 2 ? (args[1]=="up" ? 5 : args[1]=="down" ? -5 : 0) : 0);
    try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { try { SetProcessDPIAware(); } catch { } }   // (coordenadas de verdad de las pantallas)
    if (args.Length > 0 && args[0] == "--lim") return Lim.Child(args);
    if (args.Length > 0 && args[0] == "--drs") return NvProf.Run(args);   // (FPS objetivo: el perfil de NVIDIA de un juego, NvProf.cs)
    if (args.Length > 0 && args[0] == "--gpus") return Gpus.Run();       // (FPS objetivo: las gráficas de este PC, de cualquier marca)
    if (args.Length > 0 && args[0] == "--amd") return AmdX.Run(args);    // (FPS objetivo: Chill, FRTC y AFMF del driver de AMD, ADLX)
    if (args.Length > 1 && args[0] == "--permfps-do") return Perm.Do(args[1]);
    if (args.Length > 0 && args[0] == "--once") { level = 2; Etw.Ensure(); Stats.Json(2); Thread.Sleep(2100); Console.WriteLine(Stats.Json(2)); Etw.Stop(); return 0; }
    if (args.Length > 0 && args[0] == "--watch") {   // (pruebas: «--watch <s>», los datos cada segundo)
      int secs = 10; if (args.Length > 1) int.TryParse(args[1], out secs);
      level = 2;
      for (int i = 0; i < secs; i++) { Etw.Ensure(); Console.WriteLine(Stats.Json(2)); Console.WriteLine("  " + Etw.Dump()); Thread.Sleep(1000); }
      Etw.Stop(); return 0;
    }
    if (args.Length > 0 && args[0] == "--caps") { Console.WriteLine(Lim.CapsJson()); return 0; }
    if (args.Length > 1 && args[0] == "--fps") { int n; int.TryParse(args[1], out n); string by, via; string r = Lim.Set(n, args.Length > 2 ? args[2] : null, args.Length > 3 ? args[3] : null, out by, out via); Console.WriteLine("limit " + r + " " + n + " " + (by ?? "-") + (via != null ? " " + via : "")); return 0; }
    if (args.Length > 0 && args[0] == "--getfps") { string by, st; int n = Lim.Get(args.Length > 1 ? args[1] : null, out by, out st); Console.WriteLine("curfps " + n + " " + (by ?? "-") + (st != null ? " " + st : "")); return 0; }
    AppDomain.CurrentDomain.ProcessExit += (s, e) => Etw.Stop();
    Games.Known = true;   // (hasta que lib/perf.js diga qué juegos hay abiertos, ninguno: ni se mide ni se dibuja nada)
    new Thread(() => {
      while (true) {
        int lv = level;
        if (lv < 2 && Hud.Mode == "full") lv = 2; else if (lv < 1 && Hud.Mode == "fps") lv = 1;
        if (lv > 0) { Etw.Ensure(); try { Say(Stats.Json(lv)); } catch (Exception e) { Say("{\"err\":\"" + Esc(e.Message) + "\"}"); } }
        else Etw.Stop();
        Thread.Sleep(1000);
      }
    }) { IsBackground = true }.Start();
    // (en UTF-8, como lo escribe lib/perf.js: las carpetas de los juegos pueden llevar acentos)
    var inp = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
    string l;
    while ((l = inp.ReadLine()) != null) {
      l = l.Trim();
      if (l == "games" || l.StartsWith("games ")) { Games.Set(l.Length > 6 ? l.Substring(6) : ""); Hud.Recheck(); }
      else if (l == "stats 1" || l == "stats full") level = 2;
      else if (l == "stats fps") level = 1;
      else if (l == "stats 0") level = 0;
      else if (l.StartsWith("hud ")) { string m = l.Substring(4).Trim(); Hud.Set(m); if (m == "full") level = 2; else if (m == "fps" && level < 1) level = 1; }
      else if (l.StartsWith("fps ")) {
        string[] a = l.Split(' '); int n;
        if (int.TryParse(a[1], out n)) { string by, via; string r = Lim.Set(n, a.Length > 2 ? a[2] : null, a.Length > 3 ? a[3] : null, out by, out via); Say("limit " + r + " " + n + " " + (by ?? "-") + (via != null ? " " + via : "")); }
      }
      else if (l == "getfps" || l.StartsWith("getfps ")) { string[] a = l.Split(' '); string by, st; int n = Lim.Get(a.Length > 1 ? a[1] : null, out by, out st); Say("curfps " + n + " " + (by ?? "-") + (st != null ? " " + st : "")); }
      else if (l == "caps") Say("caps " + Lim.CapsJson());
      else if (l == "permfps") new Thread(() => Say("perm " + Perm.Ask())) { IsBackground = true }.Start();
      else if (l == "quit") break;
    }
    Etw.Stop();
    return 0;
  }
  public static string Esc(string s) { return (s ?? "").Replace("\\", "\\\\").Replace("\"", "\\\""); }
}

// ---------- los datos ----------
static class Stats {
  [DllImport("kernel32.dll")] static extern bool GetSystemTimes(out long idle, out long kernel, out long user);
  [StructLayout(LayoutKind.Sequential)] class MEMX { public uint len = 64; public uint load; public ulong total, avail, tpage, apage, tvirt, avirt, aext; }
  [DllImport("kernel32.dll")] static extern bool GlobalMemoryStatusEx([In, Out] MEMX m);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint f);
  [StructLayout(LayoutKind.Sequential)] struct MONINFO { public int cb; public int l, t, r, b; public int wl, wt, wr, wb; public int flags; }
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MONINFO mi);

  static long pIdle, pKer, pUsr;
  static double Cpu() {
    long i, k, u; if (!GetSystemTimes(out i, out k, out u)) return -1;
    long di = i - pIdle, dt = (k - pKer) + (u - pUsr);
    bool first = pKer == 0;
    pIdle = i; pKer = k; pUsr = u;
    if (first || dt <= 0) return -1;
    return Math.Max(0, Math.Min(100, 100.0 * (dt - di) / dt));
  }

  // La VRAM de la tarjeta (la mayor): lo que dice su driver en el registro
  static double vramTotal = -2;
  static double VramTotal() {
    if (vramTotal != -2) return vramTotal;
    vramTotal = -1;
    try {
      using (var k = Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}")) {
        foreach (string s in k.GetSubKeyNames()) {
          try { using (var d = k.OpenSubKey(s)) { object v = d == null ? null : d.GetValue("HardwareInformation.qwMemorySize"); if (v is long) vramTotal = Math.Max(vramTotal, (long)v); else if (v is byte[] && ((byte[])v).Length >= 8) vramTotal = Math.Max(vramTotal, BitConverter.ToInt64((byte[])v, 0)); } } catch { }
        }
      }
    } catch { }
    return vramTotal;
  }

  // La zona térmica de Windows (sin administrador). Muchos PC de sobremesa dan siempre el mismo número falso (27,85 °C) o nada: si las
  // dos primeras lecturas no valen, no se vuelve a preguntar (cada consulta a WMI cuesta). Se mira en otro hilo, cada 5 s.
  static double czVal = -1; static int czBad; static bool czDead, czBusy; static DateTime czAt = DateTime.MinValue;
  static double CpuTemp() {
    if (czDead) return -1;
    if (!czBusy && (DateTime.UtcNow - czAt).TotalSeconds >= 5) {
      czBusy = true; czAt = DateTime.UtcNow;
      new Thread(() => {
        try {
          double best = -1;
          using (var q = new System.Management.ManagementObjectSearcher(@"root\CIMV2", "SELECT HighPrecisionTemperature FROM Win32_PerfFormattedData_Counters_ThermalZoneInformation"))
            foreach (System.Management.ManagementObject o in q.Get()) {
              double k = Convert.ToDouble(o["HighPrecisionTemperature"]) / 10.0, c = k - 273.15;
              if (c > 25 && c < 115 && Math.Abs(c - 27.85) > 0.05) best = Math.Max(best, c);
            }
          czVal = best;
          if (best < 0 && ++czBad >= 2) czDead = true;
        } catch { czDead = true; czVal = -1; }
        finally { czBusy = false; }
      }) { IsBackground = true }.Start();
    }
    return czVal;
  }

  // GPU (la tarjeta con más uso 3D), su VRAM y su temperatura: cada 2 s (lo más caro de todo)
  static DateTime gAt = DateTime.MinValue; static double gUtil = -1, gVram = -1, gTemp = -1;
  static void Gpu() {
    if ((DateTime.UtcNow - gAt).TotalMilliseconds < 1900) return;
    gAt = DateTime.UtcNow;
    Dictionary<string, double> util, mem;
    Pdh.Read(out util, out mem);
    string best = null; double bu = -1;
    if (util != null) foreach (var kv in util) if (kv.Value > bu) { bu = kv.Value; best = kv.Key; }
    gUtil = bu < 0 ? -1 : Math.Min(100, bu);
    gVram = -1;
    if (mem != null) {
      double v;
      if (best != null && mem.TryGetValue(best, out v)) gVram = v;
      else foreach (var kv in mem) gVram = Math.Max(gVram, kv.Value);
    }
    gTemp = Kmt.Temp(best);
    if (gTemp < 0) gTemp = NvTemp.Get();
  }

  // La pantalla del juego (lo último de delante que era un juego): ahí va el contador
  static IntPtr gameWin = IntPtr.Zero;
  static int[] Mon(bool game, IntPtr fg) {
    if (fg != IntPtr.Zero && game) gameWin = fg;
    if (gameWin == IntPtr.Zero) return null;
    IntPtr m = MonitorFromWindow(gameWin, 2);
    var mi = new MONINFO(); mi.cb = Marshal.SizeOf(typeof(MONINFO));
    if (m == IntPtr.Zero || !GetMonitorInfo(m, ref mi)) return null;
    return new int[] { mi.l, mi.t, mi.r, mi.b };
  }

  static string N(double v, int dec) { return v < 0 ? "null" : Math.Round(v, dec).ToString(CultureInfo.InvariantCulture); }
  public static string Json(int lv) {
    IntPtr fg = GetForegroundWindow();
    int fgPid = Games.PidOf(fg);
    // (10-12-2026) solo con un juego de PC abierto delante (Games): la capturadora, el Remote Play, las apps o Playnido delante -aunque
    // haya un juego detrás- no se miden (ni sus FPS ni lo caro: GPU, temperaturas) y el contador no se ve
    bool game = Games.Is(fgPid);
    string app = null, src = null; double fps = -1; int pair = 0;
    if (Etw.State == "ok") { string a1; double f1 = Etw.Fps(game ? fgPid : 0, out a1, out pair); if (f1 >= 0) { fps = f1; app = a1; src = "etw"; } }
    if (fps < 0) { string a2; double f2 = Rtss.Fps(game ? fgPid : 0, out a2); if (f2 >= 0) { fps = f2; app = a2; src = "rtss"; } }
    else { string a3; Rtss.Fps(0, out a3); }   // (solo para saber si RivaTuner está abierto)
    var sb = new StringBuilder("{");
    sb.Append("\"fps\":").Append(N(fps, 0));
    // (la generación del driver en este juego -Games.GenOf-. «fps»: lo que cuenta ETW, tal cual; «pair»: 2, van por parejas -el juego y el
    // generado: Rate-; «base»: los del juego de verdad; «fpsOut»: los que se ven. (12-12-2026) antes «fps» se doblaba siempre con Smooth
    // Motion creyendo que ETW solo veía los del juego: con 60 en pantalla -30 del juego- el contador decía 122)
    Games.Gen gen = game ? Games.GenOf(Games.DirOf(fgPid)) : null;
    double outF = fps, baseF = fps; bool genOn = false;
    if (gen != null && fps >= 0) {
      if (pair == 2) { baseF = fps / 2; genOn = true; }
      else if (!gen.Seen) { outF = fps * gen.Mult; genOn = true; }          // (AFMF: el driver de AMD los mete sin que ETW los vea)
      else if (pair == 0 || src != "etw") { baseF = fps / gen.Mult; genOn = src == "etw"; }   // (aún sin saberlo -nada más abrirse-)
      sb.Append(",\"fpsOut\":").Append(N(outF, 0)).Append(",\"base\":").Append(N(baseF, 1)).Append(",\"gen\":").Append(genOn ? gen.Mult : 1);
    }
    if (src == "etw" && pair > 0) sb.Append(",\"pair\":").Append(pair);
    sb.Append(",\"etw\":\"").Append(Etw.State).Append("\",\"rtss\":").Append(Rtss.Running ? "true" : "false").Append(",\"game\":").Append(game ? "true" : "false");
    if (src != null) sb.Append(",\"src\":\"").Append(src).Append("\"");
    if (app != null) sb.Append(",\"app\":\"").Append(Perf.Esc(app)).Append("\"");
    int[] mon = Mon(game, fg);
    if (mon != null) sb.Append(",\"mon\":[").Append(mon[0]).Append(',').Append(mon[1]).Append(',').Append(mon[2]).Append(',').Append(mon[3]).Append(']');
    if (Lim.IsKnown) { string lim = Lim.Known(); sb.Append(",\"lim\":").Append(lim == null ? "null" : "\"" + lim + "\""); }
    var hs = new Hud.Snap { fps = outF, baseFps = baseF, etw = Etw.State, rtss = Rtss.Running, mon = mon, fg = Names.Of(fgPid), game = game, gen = genOn ? gen.Mult : 1, genName = gen != null ? gen.Name : null };
    if (lv >= 2 && !game) pKer = 0;   // (sin juego delante no se mide la CPU: al volver, la primera cifra no es la media de todo ese rato)
    if (lv >= 2 && game) {
      double cpu = Cpu();
      var m = new MEMX(); GlobalMemoryStatusEx(m);
      Gpu();
      hs.full = true; hs.cpu = cpu; hs.gpu = gUtil; hs.gpuTemp = gTemp; hs.cpuTemp = CpuTemp();
      hs.ram = (m.total - m.avail) / 1048576.0; hs.ramT = m.total / 1048576.0;
      hs.vram = gVram < 0 ? -1 : gVram / 1048576.0; hs.vramT = VramTotal() < 0 ? -1 : VramTotal() / 1048576.0;
      sb.Append(",\"cpu\":").Append(N(cpu, 0));
      sb.Append(",\"ramUsed\":").Append(N((m.total - m.avail) / 1048576.0, 0)).Append(",\"ramTotal\":").Append(N(m.total / 1048576.0, 0));
      sb.Append(",\"gpu\":").Append(N(gUtil, 0));
      sb.Append(",\"vramUsed\":").Append(N(gVram < 0 ? -1 : gVram / 1048576.0, 0)).Append(",\"vramTotal\":").Append(N(VramTotal() < 0 ? -1 : VramTotal() / 1048576.0, 0));
      sb.Append(",\"gpuTemp\":").Append(N(gTemp, 0)).Append(",\"cpuTemp\":").Append(N(CpuTemp(), 0));
    }
    sb.Append("}");
    Hud.Feed(hs);
    return sb.ToString();
  }
}

// ---------- el contador encima del juego: una ventana de Windows por capas, dibujada aquí ----------
// (09-12-2026, el usuario: «en mi PC AMD al activar el contador de FPS va lagueadísimo, todo a tirones») antes era una ventana de
// Chromium transparente (Electron) siempre encima: con las gráficas AMD, las ventanas de Chromium con aceleración encima de un juego
// dan tirones (lo mismo que pasa con Discord). Ahora es una ventana por capas de Windows de toda la vida (como los contadores que no se
// meten en el juego): se dibuja con GDI+ una vez por segundo, solo si cambia algo, sin GPU ni Chromium. No coge el foco ni el ratón.
static class Hud {
  public class Snap { public double fps = -1, baseFps = -1, cpu = -1, gpu = -1, gpuTemp = -1, cpuTemp = -1, ram = -1, ramT = -1, vram = -1, vramT = -1; public string etw, fg, genName; public bool rtss, full, game; public int[] mon; public int gen = 1; }
  [StructLayout(LayoutKind.Sequential)] struct PT { public int x, y; }
  [StructLayout(LayoutKind.Sequential)] struct SZ { public int cx, cy; }
  [StructLayout(LayoutKind.Sequential, Pack = 1)] struct BLEND { public byte op, flags, alpha, fmt; }
  [DllImport("user32.dll", SetLastError = true)] static extern bool UpdateLayeredWindow(IntPtr h, IntPtr dst, ref PT pt, ref SZ sz, IntPtr src, ref PT spt, int key, ref BLEND bl, int flags);
  [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr h);
  [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr h, IntPtr dc);
  [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
  [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
  [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc, IntPtr o);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr o);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint f);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern IntPtr SetWinEventHook(uint min, uint max, IntPtr mod, WinEv cb, uint pid, uint tid, uint flags);
  delegate void WinEv(IntPtr hook, uint ev, IntPtr hwnd, int obj, int child, uint thread, uint ms);
  static WinEv onFg;   // (que no se lo lleve el recolector mientras Windows la llama)
  static System.Windows.Forms.Timer fgT; static IntPtr fgLast;
  class W : Form {
    protected override CreateParams CreateParams { get { var cp = base.CreateParams; cp.ExStyle |= 0x80000 | 0x20 | 0x80 | 0x8000000 | 0x8; return cp; } }   // LAYERED | TRANSPARENT | TOOLWINDOW | NOACTIVATE | TOPMOST
    protected override bool ShowWithoutActivation { get { return true; } }
  }
  static W w; static Thread th; static volatile string mode = "off"; static bool shown; static string lastKey = "";
  public static string Mode { get { return mode; } }
  public static void Set(string m) {
    if (m != "fps" && m != "full") m = "off";
    mode = m;
    if (m == "off") { Post(HideNow); return; }
    Ensure();
  }
  static void Ensure() {
    if (th != null) return;
    var ready = new ManualResetEvent(false);
    th = new Thread(() => {
      try {
        w = new W { FormBorderStyle = FormBorderStyle.None, ShowInTaskbar = false, StartPosition = FormStartPosition.Manual, AutoScaleMode = AutoScaleMode.None, Text = "Playnido HUD" };
        IntPtr h = w.Handle;   // (la crea sin enseñarla)
        // (otra ventana delante -la capturadora, una app, Playnido…-: si no es un juego, el contador se quita en el acto, sin esperar al
        // segundo siguiente; al volver al juego sale con los datos de ese segundo)
        onFg = (hk, ev, fw, o, c, t, ms) => { if (shown && !FrontIsGame()) HideNow(); };
        SetWinEventHook(3, 3, IntPtr.Zero, onFg, 0, 0, 0);   // EVENT_SYSTEM_FOREGROUND, WINEVENT_OUTOFCONTEXT (llega a este hilo)
        // (Windows no siempre avisa -probado: algún cambio de ventana no llega-, así que mientras se ve, también se mira lo de delante
        // cada 150 ms: solo comparar la ventana, casi nada)
        fgT = new System.Windows.Forms.Timer { Interval = 150 };
        fgT.Tick += (s, e) => { IntPtr f = GetForegroundWindow(); if (f == fgLast) return; fgLast = f; if (shown && !FrontIsGame()) HideNow(); };
        ready.Set();
        Application.Run();
      } catch (Exception e) { Perf.Say("{\"hudErr\":\"" + Perf.Esc(e.Message) + "\"}"); ready.Set(); }
    }) { IsBackground = true, Name = "hud" };
    th.SetApartmentState(ApartmentState.STA);
    th.Start();
    ready.WaitOne(3000);
  }
  static void Post(Action a) { var f = w; if (f == null) return; try { if (f.IsHandleCreated) f.BeginInvoke(a); } catch { } }
  public static void Feed(Snap s) { if (mode == "off" || w == null) return; Post(() => Draw(s)); }
  static void HideNow() { try { if (w != null && shown) ShowWindow(w.Handle, 0); if (fgT != null) fgT.Stop(); } catch { } shown = false; lastKey = ""; }
  static bool FrontIsGame() { return Games.Is(Games.PidOf(GetForegroundWindow())); }
  // (la lista de juegos abiertos ha cambiado -p. ej. se ha cerrado el juego-: si ya no hay uno delante, fuera ya)
  public static void Recheck() { Post(() => { if (shown && !FrontIsGame()) HideNow(); }); }
  static readonly Color Good = Color.FromArgb(0x3d, 0xdc, 0x84), Mid = Color.FromArgb(0xff, 0xd1, 0x66), Bad = Color.FromArgb(0xff, 0x6b, 0x6b), Key = Color.FromArgb(158, 235, 240, 250);
  static Color Heat(double v) { return v >= 85 ? Bad : v >= 75 ? Mid : Good; }
  static string R(double v) { return Math.Round(v).ToString(CultureInfo.InvariantCulture); }
  static string G(double mb) { return (mb / 1024).ToString("0.0", CultureInfo.InvariantCulture); }
  // Cada fila: la etiqueta y trozos de texto con su color
  static void Draw(Snap s) {
    try {
      string m = mode;
      if (m == "off") { HideNow(); return; }
      // (solo encima de un juego de PC abierto: con Playnido delante -su menú rápido o el menú-, la capturadora, el Remote Play, una app
      // o un navegador, no se enseña; tampoco si desde ese segundo ha pasado otra ventana delante)
      if (!s.game || Names.IsPlaynido(s.fg) || !FrontIsGame()) { HideNow(); return; }
      var rows = new List<KeyValuePair<string, List<KeyValuePair<string, Color>>>>();
      Func<string, Color, List<KeyValuePair<string, Color>>> one = (t, c) => new List<KeyValuePair<string, Color>> { new KeyValuePair<string, Color>(t, c) };
      // (con la generación del driver -Smooth Motion, AFMF-: los FPS que se ven en pantalla; en «Avanzado», debajo, cuál y los del juego)
      bool gen = s.gen > 1 && s.fps >= 0;
      string fps = s.fps >= 0 ? R(s.fps) : (s.etw == "denied" && !s.rtss ? "Sin permiso" : "—");
      rows.Add(new KeyValuePair<string, List<KeyValuePair<string, Color>>>("FPS", one(fps, Color.White)));
      if (gen && m == "full") {
        var fgr = one(string.IsNullOrEmpty(s.genName) ? "×" + s.gen : s.genName, Color.White);
        fgr.Add(new KeyValuePair<string, Color>(" · " + R(s.baseFps) + " ×" + s.gen, Key));
        rows.Add(new KeyValuePair<string, List<KeyValuePair<string, Color>>>("FG", fgr));
      }
      if (m == "full") {
        var cpu = one(s.cpu >= 0 ? R(s.cpu) + " %" : "—", Color.White);
        if (s.cpuTemp >= 0) { cpu.Add(new KeyValuePair<string, Color>(" · ", Color.White)); cpu.Add(new KeyValuePair<string, Color>(R(s.cpuTemp) + " °C", Heat(s.cpuTemp))); }
        rows.Add(new KeyValuePair<string, List<KeyValuePair<string, Color>>>("CPU", cpu));
        var gpu = one(s.gpu >= 0 ? R(s.gpu) + " %" : "—", Color.White);
        if (s.gpuTemp >= 0) { gpu.Add(new KeyValuePair<string, Color>(" · ", Color.White)); gpu.Add(new KeyValuePair<string, Color>(R(s.gpuTemp) + " °C", Heat(s.gpuTemp))); }
        rows.Add(new KeyValuePair<string, List<KeyValuePair<string, Color>>>("GPU", gpu));
        if (s.vram >= 0) rows.Add(new KeyValuePair<string, List<KeyValuePair<string, Color>>>("VRAM", one(G(s.vram) + (s.vramT > 0 ? " / " + G(s.vramT) : "") + " GB", Color.White)));
        if (s.ram >= 0) rows.Add(new KeyValuePair<string, List<KeyValuePair<string, Color>>>("RAM", one(G(s.ram) + " / " + G(s.ramT) + " GB", Color.White)));
      }
      int mx = 0, my = 0, mw = GetSystemMetrics(0), mh = GetSystemMetrics(1);
      if (s.mon != null && s.mon.Length == 4 && s.mon[2] > s.mon[0] && s.mon[3] > s.mon[1]) { mx = s.mon[0]; my = s.mon[1]; mw = s.mon[2] - s.mon[0]; mh = s.mon[3] - s.mon[1]; }
      var key = new StringBuilder(m).Append('|').Append(mx).Append(',').Append(my).Append(',').Append(mh);
      foreach (var r in rows) { key.Append('|').Append(r.Key); foreach (var t in r.Value) key.Append(t.Key).Append(t.Value.ToArgb()); }
      IntPtr h = w.Handle;
      if (key.ToString() == lastKey && shown) { SetWindowPos(h, new IntPtr(-1), 0, 0, 0, 0, 0x2 | 0x1 | 0x10); return; }   // (igual que antes: solo que siga encima)
      lastKey = key.ToString();
      float sc = Math.Max(1f, Math.Min(2.5f, mh / 1080f));
      using (var fK = new Font("Segoe UI", 12f * sc, FontStyle.Bold, GraphicsUnit.Pixel))
      using (var fV = new Font("Segoe UI Semibold", 15f * sc, FontStyle.Regular, GraphicsUnit.Pixel))
      using (var fF = new Font("Segoe UI", 22f * sc, FontStyle.Bold, GraphicsUnit.Pixel))
      using (var meas = new Bitmap(1, 1))
      using (var mg = Graphics.FromImage(meas)) {
        mg.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
        var fmt = StringFormat.GenericTypographic; fmt.FormatFlags |= StringFormatFlags.MeasureTrailingSpaces;
        float padX = 12 * sc, padY = 6 * sc, gap = 10 * sc, keyW = 0, valW = 0, rowsH = 0;
        var rh = new List<float>();
        for (int i = 0; i < rows.Count; i++) {
          var r = rows[i]; Font fv = i == 0 ? fF : fV;
          keyW = Math.Max(keyW, mg.MeasureString(r.Key, fK, 1000, fmt).Width);
          float vw = 0; foreach (var t in r.Value) vw += mg.MeasureString(t.Key, fv, 1000, fmt).Width;
          valW = Math.Max(valW, vw);
          float hh = fv.Size * 1.18f; rh.Add(hh); rowsH += hh;   // (el alto de las cifras, sin el hueco de línea de la fuente)
        }
        int W = (int)Math.Ceiling(padX * 2 + keyW + gap + valW) + 2, H = (int)Math.Ceiling(padY * 2 + rowsH + (rows.Count - 1) * 2 * sc) + 2;
        W = Math.Max(W, (int)(70 * sc));
        using (var bmp = new Bitmap(W, H, System.Drawing.Imaging.PixelFormat.Format32bppArgb))
        using (var g = Graphics.FromImage(bmp)) {
          g.SmoothingMode = SmoothingMode.AntiAlias; g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit; g.Clear(Color.Transparent);
          float rad = 12 * sc;
          using (var path = new GraphicsPath()) {
            path.AddArc(0, 0, rad * 2, rad * 2, 180, 90); path.AddArc(W - 1 - rad * 2, 0, rad * 2, rad * 2, 270, 90);
            path.AddArc(W - 1 - rad * 2, H - 1 - rad * 2, rad * 2, rad * 2, 0, 90); path.AddArc(0, H - 1 - rad * 2, rad * 2, rad * 2, 90, 90); path.CloseFigure();
            using (var bg = new SolidBrush(Color.FromArgb(158, 6, 9, 16))) g.FillPath(bg, path);
          }
          float y = padY;
          using (var shadow = new SolidBrush(Color.FromArgb(150, 0, 0, 0))) using (var kb = new SolidBrush(Key)) {
            for (int i = 0; i < rows.Count; i++) {
              var r = rows[i]; Font fv = i == 0 ? fF : fV; float hh = rh[i];
              // (Segoe UI: la línea base está a 1,079 em del punto de dibujo; las dos columnas comparten línea base)
              float vy = y - fv.Size * 0.22f, ky = vy + 1.079f * (fv.Size - fK.Size);
              g.DrawString(r.Key, fK, shadow, padX + 1, ky + 1, fmt); g.DrawString(r.Key, fK, kb, padX, ky, fmt);
              float vw = 0; foreach (var t in r.Value) vw += g.MeasureString(t.Key, fv, 1000, fmt).Width;
              float x = W - padX - vw;
              foreach (var t in r.Value) {
                g.DrawString(t.Key, fv, shadow, x + 1, vy + 1, fmt);
                using (var vb = new SolidBrush(t.Value)) g.DrawString(t.Key, fv, vb, x, vy, fmt);
                x += g.MeasureString(t.Key, fv, 1000, fmt).Width;
              }
              y += hh + 2 * sc;
            }
          }
          IntPtr sdc = GetDC(IntPtr.Zero), mdc = CreateCompatibleDC(sdc), hb = bmp.GetHbitmap(Color.FromArgb(0)), old = SelectObject(mdc, hb);
          try {
            var sz = new SZ { cx = W, cy = H }; var src = new PT(); var dst = new PT { x = mx + (int)(16 * sc), y = my + (int)(16 * sc) };
            var bl = new BLEND { op = 0, flags = 0, alpha = 255, fmt = 1 };
            UpdateLayeredWindow(h, sdc, ref dst, ref sz, mdc, ref src, 0, ref bl, 2);   // ULW_ALPHA
          } finally { SelectObject(mdc, old); DeleteObject(hb); DeleteDC(mdc); ReleaseDC(IntPtr.Zero, sdc); }
        }
      }
      SetWindowPos(h, new IntPtr(-1), 0, 0, 0, 0, 0x2 | 0x1 | 0x10 | 0x40);   // TOPMOST, sin mover ni activar, y a la vista
      shown = true;
      if (fgT != null && !fgT.Enabled) { fgLast = GetForegroundWindow(); fgT.Start(); }
    } catch (Exception e) { Perf.Say("{\"hudErr\":\"" + Perf.Esc(e.Message) + "\"}"); }
  }
}

// ---------- nombres de procesos (con caché) y los que no son el juego ----------
static class Names {
  static readonly Dictionary<int, string> cache = new Dictionary<int, string>();
  public static string Of(int pid) {
    if (pid <= 0) return "";
    lock (cache) {
      string n; if (cache.TryGetValue(pid, out n)) return n;
      try { n = Process.GetProcessById(pid).ProcessName; } catch { n = ""; }
      if (cache.Count > 500) cache.Clear();
      cache[pid] = n; return n;
    }
  }
  public static void Forget(int pid) { lock (cache) cache.Remove(pid); }
  // (lo que pinta con DirectX pero no es un juego: Windows, Playnido, navegadores, Steam, Discord…)
  static readonly HashSet<string> notGame = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
    "", "dwm", "playnido", "electron", "perf", "explorer", "shellexperiencehost", "startmenuexperiencehost", "searchhost", "searchapp", "textinputhost",
    "applicationframehost", "lockapp", "systemsettings", "widgets", "widgetservice", "msedge", "msedgewebview2", "chrome", "firefox", "opera", "brave", "vivaldi",
    "steamwebhelper", "steam", "discord", "spotify", "gamebar", "gamebarftserver", "xboxgamebarwidgets", "xboxpcappft", "nvidia overlay", "nvcontainer",
    "radeonsoftware", "amdrsserv", "rtss", "msiafterburner", "obs64", "code", "ms-teams", "teams", "slack", "whatsapp", "taskmgr", "ctfmon", "csrss", "pad", "nxhelper",
    // (10-12-2026, por si acaso -lo que manda es la lista de juegos abiertos, Games-: la capturadora y el Remote Play de Playnido, el de
    // Sony y el de Xbox, más navegadores y apps de vídeo, el overlay y el streaming de Steam, Lossless Scaling, lo de Playnido)
    "consoleenhancer", "consoleenhancerengine", "cepuenteps5", "remoteplay", "xboxpcapp", "xboxapp", "wwahost", "iexplore", "chromium", "librewolf",
    "waterfox", "floorp", "thorium", "gameoverlayui", "gameoverlayui64", "steamservice", "streaming_client", "losslessscaling", "obs32", "vlc",
    "parsecd", "moonlight", "sunshine"
  };
  public static bool NotGame(string n) { return notGame.Contains(n ?? ""); }
  public static bool IsPlaynido(string n) { return string.Equals(n, "playnido", StringComparison.OrdinalIgnoreCase) || string.Equals(n, "electron", StringComparison.OrdinalIgnoreCase); }
}

// ---------- los juegos de PC abiertos: el contador y las cifras, solo con uno de ellos delante ----------
// (10-12-2026, el usuario: «desactiva el contador de FPS y eso de la capturadora y remote y de las aplicaciones, tiene que funcionar
// únicamente en juegos») antes valía cualquier cosa delante que no fuera Playnido: con un juego abierto detrás, el contador salía encima
// de la capturadora, del Remote Play o de Netflix, y medía sus FPS. Ahora lib/perf.js dice qué juegos de PC hay abiertos (sus carpetas,
// las de la biblioteca: «games …»), y solo un proceso de dentro de una de ellas es un juego.
static class Games {
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageNameW(IntPtr h, int flags, StringBuilder buf, ref int size);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, EnumProc cb, IntPtr l);
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("ntdll.dll")] static extern int NtQuerySystemInformation(int cls, ref SPII info, int len, out int ret);
  [StructLayout(LayoutKind.Sequential)] struct SPII { public IntPtr pid; public ushort len, max; public IntPtr buf; }   // SYSTEM_PROCESS_ID_INFORMATION
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern int QueryDosDeviceW(string dev, StringBuilder buf, int max);
  static volatile string[] dirs = new string[0];
  public static volatile bool Known;   // (false: las pruebas --watch / --once, sin lista: vale todo lo que no está en Names.NotGame)
  // (12-12-2026, el usuario: «si activas Smooth Motion o AFMF o lo que sea, muestra los FPS que se tienen con él puesto») la generación de
  // fotogramas del driver que FPS objetivo ha puesto en un juego: «carpeta*2*Smooth Motion*o» («o»: ETW cuenta también los generados -Smooth
  // Motion, medido-; sin ella, no -AFMF de AMD-). La generación de dentro del juego (OptiScaler, DLSS FG, FSR FG) ETW la cuenta: no viene aquí
  public class Gen { public int Mult; public string Name; public bool Seen; }
  static volatile Dictionary<string, Gen> gens = new Dictionary<string, Gen>(StringComparer.OrdinalIgnoreCase);
  public static void Set(string list) {
    var l = new List<string>(); var g = new Dictionary<string, Gen>(StringComparer.OrdinalIgnoreCase);
    foreach (string s in (list ?? "").Split('|')) {
      string[] a = s.Split('*'); string d = a[0].Trim().Replace('/', '\\');
      if (d.Length < 4) continue;
      l.Add(d);
      int m; if (a.Length >= 3 && int.TryParse(a[1].Trim(), out m) && m >= 2 && m <= 4) g[d] = new Gen { Mult = m, Name = a[2].Trim(), Seen = a.Length >= 4 && a[3].Trim() == "o" };
    }
    dirs = l.ToArray(); gens = g; Known = true;
    lock (paths) paths.Clear();
  }
  // La generación del driver en el juego de esa carpeta (null: ninguna)
  public static Gen GenOf(string dir) { Gen v; return dir != null && gens.TryGetValue(dir, out v) ? v : null; }
  // La ruta del .exe de un proceso (sin administrador; otra vez a los 5 s, que Windows reutiliza los números de proceso)
  class P { public string path; public int at; }
  static readonly Dictionary<int, P> paths = new Dictionary<int, P>();
  static string PathOf(int pid) {
    int now = Environment.TickCount;
    lock (paths) { P c; if (paths.TryGetValue(pid, out c) && unchecked(now - c.at) < 5000) return c.path; }
    string r = "";
    IntPtr h = OpenProcess(0x1000, false, pid);   // PROCESS_QUERY_LIMITED_INFORMATION
    if (h != IntPtr.Zero) {
      try { var sb = new StringBuilder(1024); int n = sb.Capacity; if (QueryFullProcessImageNameW(h, 0, sb, ref n)) r = sb.ToString(0, n); } catch { } finally { CloseHandle(h); }
    }
    if (r.Length == 0) r = NtPath(pid);
    lock (paths) { if (paths.Count > 300) paths.Clear(); paths[pid] = new P { path = r, at = now }; }
    return r;
  }
  // (si Windows no deja abrir el proceso -algún antitrampas cierra así el juego-: su ruta sin abrirlo, la que Windows guarda de cada
  // proceso -SystemProcessIdInformation, «\Device\HarddiskVolumeN\…»-, pasada a «C:\…»)
  internal static string NtPath(int pid) {
    IntPtr b = IntPtr.Zero;
    try {
      int sz = 1024;
      for (int k = 0; k < 2; k++) {
        b = Marshal.AllocHGlobal(sz);
        var i = new SPII { pid = new IntPtr(pid), len = 0, max = (ushort)sz, buf = b };
        int ret, st = NtQuerySystemInformation(0x58, ref i, Marshal.SizeOf(typeof(SPII)), out ret);
        if (st == 0) return i.len > 0 && i.len <= sz ? Dos(Marshal.PtrToStringUni(b, i.len / 2)) : "";
        Marshal.FreeHGlobal(b); b = IntPtr.Zero;
        if (st != unchecked((int)0xC0000004) || i.max <= sz) return "";   // (STATUS_INFO_LENGTH_MISMATCH: en max, lo que hace falta)
        sz = i.max;
      }
    } catch { } finally { if (b != IntPtr.Zero) Marshal.FreeHGlobal(b); }
    return "";
  }
  // «\Device\HarddiskVolumeN» → «C:» (las letras de las unidades; otra vez si no está, como mucho cada 10 s: una unidad USB nueva)
  static volatile string[][] devs; static int devsAt;
  static string Dos(string nt) {
    string r = DosIn(devs, nt);
    if (r == null && (devs == null || unchecked(Environment.TickCount - devsAt) > 10000)) {
      var l = new List<string[]>(); var sb = new StringBuilder(1024);
      for (char c = 'A'; c <= 'Z'; c++) { sb.Length = 0; if (QueryDosDeviceW(c + ":", sb, sb.Capacity) > 0 && sb.Length > 0) l.Add(new[] { sb.ToString(), c + ":" }); }
      devs = l.ToArray(); devsAt = Environment.TickCount;
      r = DosIn(devs, nt);
    }
    return r ?? "";
  }
  static string DosIn(string[][] d, string nt) {
    if (d != null) foreach (var x in d) if (nt.StartsWith(x[0] + "\\", StringComparison.OrdinalIgnoreCase)) return x[1] + nt.Substring(x[0].Length);
    return null;
  }
  // (lo que hay en la carpeta de un juego y no es el juego: informes de errores, instaladores, desinstaladores…; como lib/tracker.js)
  static readonly Regex helper = new Regex(@"^(crashreportclient.*|crashpad_handler|.*crashhandler.*|.*crashreport.*|.*errorreport.*|unitycrashhandler(32|64)?|unrealcefsubprocess|cefsharp\.browsersubprocess|qtwebengineprocess|steamerrorreporter(64)?|easyanticheat_(eos_)?setup|vc_?redist.*|dxsetup|ue[45]?prereqsetup.*|unins\d*|.*uninstall.*|bugsplat.*|sentry.*|redprelauncher)$", RegexOptions.IgnoreCase);
  // La carpeta del juego abierto al que pertenece el proceso (null = no es de ningún juego)
  public static string DirOf(int pid) {
    if (pid <= 0) return null;
    if (!Known) return Names.NotGame(Names.Of(pid)) ? null : "";
    var d = dirs; if (d.Length == 0) return null;
    string p = PathOf(pid); if (p.Length == 0) return null;
    string n; try { n = Path.GetFileNameWithoutExtension(p); } catch { return null; }
    if (Names.NotGame(n) || helper.IsMatch(n)) return null;
    foreach (string x in d) if (p.StartsWith(x, StringComparison.OrdinalIgnoreCase)) return x;
    return null;
  }
  public static bool Is(int pid) { return DirOf(pid) != null; }
  // El proceso de una ventana (las apps UWP: la ventana es de ApplicationFrameHost y la de dentro, del juego)
  public static int PidOf(IntPtr w) {
    if (w == IntPtr.Zero) return 0;
    uint pid = 0; try { GetWindowThreadProcessId(w, out pid); } catch { }
    if (pid > 0 && string.Equals(Names.Of((int)pid), "applicationframehost", StringComparison.OrdinalIgnoreCase)) {
      uint inner = 0, outer = pid;
      try { EnumChildWindows(w, (h, l) => { uint p2; GetWindowThreadProcessId(h, out p2); if (p2 != 0 && p2 != outer) { inner = p2; return false; } return true; }, IntPtr.Zero); } catch { }
      if (inner > 0) return (int)inner;
    }
    return (int)pid;
  }
}

// ---------- FPS por ETW: cuántos Present hace cada proceso (como PresentMon) ----------
static class Etw {
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode)] static extern int StartTraceW(out ulong h, string name, IntPtr props);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode)] static extern int ControlTraceW(ulong h, string name, IntPtr props, uint code);
  [DllImport("advapi32.dll")] static extern int EnableTraceEx2(ulong h, ref Guid prov, uint code, byte level, ulong any, ulong all, uint timeout, IntPtr pars);
  [DllImport("advapi32.dll", SetLastError = true)] static extern ulong OpenTraceW(IntPtr logfile);
  [DllImport("advapi32.dll")] static extern int ProcessTrace([In] ulong[] handles, uint count, IntPtr start, IntPtr end);
  [DllImport("advapi32.dll")] static extern int CloseTrace(ulong h);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate void RecCb(IntPtr rec);

  [DllImport("advapi32.dll", CharSet = CharSet.Unicode)] static extern int QueryAllTracesW([In] IntPtr[] props, uint count, out uint loggers);
  // (una sesión por perf.exe: «Playnido FPS <pid>»; las de un perf.exe que ya no está —cerrado mal— se paran al empezar)
  static readonly string NAME = "Playnido FPS " + Process.GetCurrentProcess().Id;
  static void StopOrphans() {
    const int N = 64, SZ = 120 + 4096;
    var arr = new IntPtr[N];
    try {
      for (int i = 0; i < N; i++) {
        arr[i] = Marshal.AllocHGlobal(SZ); Marshal.Copy(new byte[SZ], 0, arr[i], SZ);
        Marshal.WriteInt32(arr[i], 0, SZ); Marshal.WriteInt32(arr[i], 116, 120); Marshal.WriteInt32(arr[i], 112, 120 + 2048);
      }
      uint n; if (QueryAllTracesW(arr, N, out n) != 0) return;
      for (int i = 0; i < n && i < N; i++) {
        string s = Marshal.PtrToStringUni(IntPtr.Add(arr[i], Marshal.ReadInt32(arr[i], 116))) ?? "";
        if (!s.StartsWith("Playnido FPS")) continue;
        int pid; bool alive = false;
        if (int.TryParse(s.Substring(12).Trim(), out pid)) { try { alive = Process.GetProcessById(pid).ProcessName.Equals("perf", StringComparison.OrdinalIgnoreCase); } catch { } }
        if (!alive) { IntPtr p = Props(); try { ControlTraceW(0, s, p, 1); } catch { } finally { Marshal.FreeHGlobal(p); } }
      }
    } catch { }
    finally { foreach (IntPtr p in arr) if (p != IntPtr.Zero) Marshal.FreeHGlobal(p); }
  }
  static Guid DXGI = new Guid("ca11c036-0102-4a2d-a6ad-f03cfed5d3c9"), D3D9 = new Guid("783aca0a-790e-4d7f-8451-aa850511c6b9"), DXGK = new Guid("802ec45a-1e99-4b83-9920-87c98277ba9d");
  public static volatile string State = "off";   // ok | denied | error | off
  static readonly object L = new object();
  static bool running; static ulong session, trace; static RecCb cb; static IntPtr lfName = IntPtr.Zero, lf = IntPtr.Zero;
  static DateTime failAt = DateTime.MinValue;
  static readonly long freq = Stopwatch.Frequency;

  // EVENT_TRACE_PROPERTIES (120 bytes en x64) + el nombre de la sesión detrás
  static IntPtr Props() {
    int size = 120 + 1024;
    IntPtr p = Marshal.AllocHGlobal(size);
    Marshal.Copy(new byte[size], 0, p, size);
    Marshal.WriteInt32(p, 0, size);            // Wnode.BufferSize
    Marshal.WriteInt32(p, 40, 1);              // Wnode.ClientContext: QPC (las mismas marcas que Stopwatch)
    Marshal.WriteInt32(p, 44, 0x00020000);     // WNODE_FLAG_TRACED_GUID
    Marshal.WriteInt32(p, 48, 64);             // BufferSize (KB)
    Marshal.WriteInt32(p, 52, 4);              // MinimumBuffers
    Marshal.WriteInt32(p, 56, 32);             // MaximumBuffers
    Marshal.WriteInt32(p, 64, 0x100);          // EVENT_TRACE_REAL_TIME_MODE
    Marshal.WriteInt32(p, 68, 1);              // FlushTimer: 1 s
    Marshal.WriteInt32(p, 116, 120);           // LoggerNameOffset
    return p;
  }
  static void StopByName() { IntPtr p = Props(); try { ControlTraceW(0, NAME, p, 1); } catch { } finally { Marshal.FreeHGlobal(p); } }

  // Solo los eventos que hacen falta (filtro por número de evento: Windows 8.1+), así casi no cuesta
  static int Enable(ulong h, Guid g, ulong kw, ushort[] ids, bool needFilter) {
    int fsz = 4 + 2 * ids.Length;
    IntPtr filt = Marshal.AllocHGlobal(fsz), desc = Marshal.AllocHGlobal(16), pars = Marshal.AllocHGlobal(48);
    try {
      Marshal.Copy(new byte[fsz], 0, filt, fsz); Marshal.Copy(new byte[16], 0, desc, 16); Marshal.Copy(new byte[48], 0, pars, 48);
      Marshal.WriteByte(filt, 0, 1);                       // FilterIn
      Marshal.WriteInt16(filt, 2, (short)ids.Length);
      for (int i = 0; i < ids.Length; i++) Marshal.WriteInt16(filt, 4 + 2 * i, (short)ids[i]);
      Marshal.WriteInt64(desc, 0, filt.ToInt64()); Marshal.WriteInt32(desc, 8, fsz); Marshal.WriteInt32(desc, 12, unchecked((int)0x80000200));   // EVENT_FILTER_TYPE_EVENT_ID
      Marshal.WriteInt32(pars, 0, 2);                      // ENABLE_TRACE_PARAMETERS_VERSION_2
      Marshal.WriteInt64(pars, 32, desc.ToInt64()); Marshal.WriteInt32(pars, 40, 1);
      int rc = EnableTraceEx2(h, ref g, 1, 5, kw, 0, 0, pars);
      if (rc != 0 && rc != 5 && !needFilter) rc = EnableTraceEx2(h, ref g, 1, 5, kw, 0, 0, IntPtr.Zero);
      return rc;
    } finally { Marshal.FreeHGlobal(filt); Marshal.FreeHGlobal(desc); Marshal.FreeHGlobal(pars); }
  }

  public static void Ensure() {
    lock (L) {
      if (running || State == "denied") return;
      if ((DateTime.UtcNow - failAt).TotalSeconds < 30) return;
      StopOrphans(); StopByName();   // (las que se quedaron de una vez que perf.exe se cerró mal)
      IntPtr p = Props(); ulong h; int rc;
      try { rc = StartTraceW(out h, NAME, p); } finally { Marshal.FreeHGlobal(p); }
      if (rc != 0) { State = rc == 5 ? "denied" : "error"; failAt = DateTime.UtcNow; return; }
      session = h;
      int e1 = Enable(h, DXGI, 0x2, new ushort[] { 42, 55 }, false);                  // Present_Start, PresentMultiplaneOverlay_Start
      int e2 = Enable(h, D3D9, 0x2, new ushort[] { 1 }, false);                       // Present_Start
      Enable(h, DXGK, 0x8000000, new ushort[] { 168, 184 }, true);                    // Flip_Info, Present_Info (Vulkan / OpenGL); solo con filtro
      if (e1 != 0 && e2 != 0) { StopSession(); State = (e1 == 5 || e2 == 5) ? "denied" : "error"; failAt = DateTime.UtcNow; return; }
      cb = OnEvent;
      lfName = Marshal.StringToHGlobalUni(NAME);
      lf = Marshal.AllocHGlobal(448);   // EVENT_TRACE_LOGFILEW (x64)
      Marshal.Copy(new byte[448], 0, lf, 448);
      Marshal.WriteIntPtr(lf, 8, lfName);                                    // LoggerName
      Marshal.WriteInt32(lf, 28, 0x100 | 0x10000000);                        // PROCESS_TRACE_MODE_REAL_TIME | EVENT_RECORD
      Marshal.WriteIntPtr(lf, 424, Marshal.GetFunctionPointerForDelegate(cb)); // EventRecordCallback
      ulong t = OpenTraceW(lf);
      if (t == ulong.MaxValue || t == 0xFFFFFFFFUL) { StopSession(); FreeLf(); State = "error"; failAt = DateTime.UtcNow; return; }
      trace = t; running = true; State = "ok";
      ulong[] hs = new ulong[] { t };
      new Thread(() => { try { ProcessTrace(hs, 1, IntPtr.Zero, IntPtr.Zero); } catch { } }) { IsBackground = true, Name = "etw" }.Start();
    }
  }
  static void StopSession() { IntPtr p = Props(); try { ControlTraceW(session, null, p, 1); } catch { } finally { Marshal.FreeHGlobal(p); } session = 0; }
  static void FreeLf() { if (lf != IntPtr.Zero) { Marshal.FreeHGlobal(lf); lf = IntPtr.Zero; } if (lfName != IntPtr.Zero) { Marshal.FreeHGlobal(lfName); lfName = IntPtr.Zero; } }
  public static void Stop() {
    lock (L) {
      if (!running) return;
      running = false;
      StopSession();
      try { CloseTrace(trace); } catch { }
      trace = 0;
      if (State == "ok") State = "off";
      lock (rings) rings.Clear();
      // (lf y su nombre se quedan: ProcessTrace puede estar terminando con ellos; son 500 bytes)
    }
  }

  // Las marcas de tiempo de los Present de cada proceso: 0 = DXGI / D3D9, 1 = Present del kernel, 2 = Flip del kernel
  class Ring { public long[] t = new long[512]; public int n, i; public long last; }
  static readonly Dictionary<long, Ring> rings = new Dictionary<long, Ring>();
  static void OnEvent(IntPtr r) {
    try {
      uint d1 = unchecked((uint)Marshal.ReadInt32(r, 24));      // EVENT_HEADER.ProviderId.Data1
      int id = (ushort)Marshal.ReadInt16(r, 40);                 // EventDescriptor.Id
      int kind;
      if (d1 == 0xCA11C036u) { if (id != 42 && id != 55) return; kind = 0; }
      else if (d1 == 0x783ACA0Au) { if (id != 1) return; kind = 0; }
      else if (d1 == 0x802EC45Au) { if (id == 184) kind = 1; else if (id == 168) kind = 2; else return; }
      else return;
      int pid = Marshal.ReadInt32(r, 12);
      long ts = Marshal.ReadInt64(r, 16);
      long key = ((long)pid << 2) | (uint)kind;
      lock (rings) {
        Ring g; if (!rings.TryGetValue(key, out g)) { if (rings.Count > 400) return; g = new Ring(); rings[key] = g; }
        g.t[g.i] = ts; g.i = (g.i + 1) % g.t.Length; if (g.n < g.t.Length) g.n++; g.last = ts;
      }
    } catch { }
  }
  // Fotogramas por segundo del último segundo (con las marcas de los eventos: el retraso de ETW no importa).
  // pair: 2 = van por parejas: el juego hace su Present y el driver mete el generado pegado a él (medido el 12-12-2026 con Smooth Motion,
  // driver 610.88, en DirectX 11 y 12: 16,3 ms / 0,3 ms / 16,3 ms…; sin él, todos iguales). Entonces los FPS del juego son la mitad. 1 = no;
  // 0 = aún no se sabe. Con parejas se cuentan parejas enteras: si no, según dónde caiga el corte salían 61, 122 o 125 con 60 y 120 clavados
  static double Rate(Ring g, long now) { int p; return Rate(g, now, out p); }
  static double Rate(Ring g, long now, out int pair) {
    pair = 0;
    if (g == null || g.n < 2 || now - g.last > freq * 5 / 2) return -1;
    long[] v = new long[g.t.Length]; int m = 0, n = g.n, i0 = g.i;
    long last = g.t[(i0 - 1 + g.t.Length) % g.t.Length], from = last - freq;
    for (int k = 0; k < n; k++) {
      long x = g.t[(i0 - 1 - k + 2 * g.t.Length) % g.t.Length];
      if (x < from) break;
      v[m++] = x;
    }
    if (m < 2 || v[0] <= v[m - 1]) return m == 1 ? 1 : -1;
    int alt = 0, tot = 0;
    for (int k = 0; k + 2 < m; k++) { long a = v[k] - v[k + 1], b = v[k + 1] - v[k + 2]; long lo = Math.Min(a, b), hi = Math.Max(a, b); if (hi <= 0) continue; tot++; if (lo < hi * 0.3) alt++; }
    if (tot >= 12) pair = alt >= tot * 0.75 ? 2 : 1;
    int c = m - 1; if (pair == 2) c &= ~1;
    return c * (double)freq / (v[0] - v[c]);
  }
  static double PidRate(int pid, long now, out int pair) {
    pair = 0; Ring a, b, c;
    lock (rings) { rings.TryGetValue(((long)pid << 2) | 0, out a); rings.TryGetValue(((long)pid << 2) | 1, out b); rings.TryGetValue(((long)pid << 2) | 2, out c); }
    double dx = Rate(a, now, out pair);
    if (dx >= 0) return dx;
    pair = 0;
    return Math.Max(Rate(b, now), Rate(c, now));   // (sin DirectX: lo del kernel, sin sumar Present y Flip del mismo fotograma)
  }
  // Los FPS del juego de delante (fgPid, ya mirado que es un juego; 0 = no hay ninguno delante: no se mide nada): los suyos si pinta él;
  // si no, los del proceso de ESE juego que más pinta (alguno abre otro .exe de su carpeta para dibujar)
  public static double Fps(int fgPid, out string app, out int pair) {
    app = null; pair = 0;
    long now = Stopwatch.GetTimestamp();
    var pids = new HashSet<int>();
    lock (rings) {
      var old = new List<long>();
      foreach (var kv in rings) { if (now - kv.Value.last > freq * 10) old.Add(kv.Key); else pids.Add((int)(kv.Key >> 2)); }
      foreach (long k in old) { rings.Remove(k); Names.Forget((int)(k >> 2)); }
    }
    string gd = Games.DirOf(fgPid); if (gd == null) return -1;
    if (pids.Contains(fgPid)) { double f = PidRate(fgPid, now, out pair); if (f >= 0) { app = Names.Of(fgPid); return f; } }
    double best = -1; int bp = 0;
    foreach (int p in pids) { if (p == fgPid || Games.DirOf(p) != gd) continue; int pr; double f = PidRate(p, now, out pr); if (f > best) { best = f; bp = p; pair = pr; } }
    if (best >= 0) app = Names.Of(bp);
    return best;
  }
  public static string Dump() {
    long now = Stopwatch.GetTimestamp(); var sb = new StringBuilder("temp windows=" + Kmt.Temp(null) + " nvapi=" + NvTemp.Get() + " · etw=" + State + ":");
    var keys = new List<long>(); lock (rings) keys.AddRange(rings.Keys);
    foreach (long k in keys) { Ring g; lock (rings) rings.TryGetValue(k, out g); sb.Append(' ').Append(Names.Of((int)(k >> 2))).Append('/').Append(k >> 2).Append('#').Append(k & 3).Append('=').Append(Math.Round(Rate(g, now))); }
    return sb.ToString();
  }
}

// ---------- GPU y VRAM: los contadores de Windows, con una sola consulta PDH (comodín) ----------
static class Pdh {
  [DllImport("pdh.dll", CharSet = CharSet.Unicode)] static extern uint PdhOpenQueryW(string src, IntPtr user, out IntPtr q);
  [DllImport("pdh.dll", CharSet = CharSet.Unicode)] static extern uint PdhAddEnglishCounterW(IntPtr q, string path, IntPtr user, out IntPtr c);
  [DllImport("pdh.dll")] static extern uint PdhCollectQueryData(IntPtr q);
  [DllImport("pdh.dll", CharSet = CharSet.Unicode)] static extern uint PdhGetFormattedCounterArrayW(IntPtr c, uint fmt, ref uint size, out uint count, IntPtr buf);
  static IntPtr q = IntPtr.Zero, cEng = IntPtr.Zero, cMem = IntPtr.Zero; static bool dead;
  public static string Adapter(string inst) { int i = inst.IndexOf("luid_", StringComparison.OrdinalIgnoreCase); if (i < 0) return ""; int j = inst.IndexOf("_phys", i, StringComparison.OrdinalIgnoreCase); return (j > i ? inst.Substring(i, j - i) : inst.Substring(i)).ToLowerInvariant(); }
  static Dictionary<string, double> Arr(IntPtr c, bool sum) {
    if (c == IntPtr.Zero) return null;
    uint size = 0, count; uint rc = PdhGetFormattedCounterArrayW(c, 0x200 | 0x8000, ref size, out count, IntPtr.Zero);   // DOUBLE | NOCAP100
    if (rc != 0x800007D2 || size == 0) return null;   // PDH_MORE_DATA
    IntPtr buf = Marshal.AllocHGlobal((int)size);
    try {
      if (PdhGetFormattedCounterArrayW(c, 0x200 | 0x8000, ref size, out count, buf) != 0) return null;
      var d = new Dictionary<string, double>();
      for (int k = 0; k < count; k++) {
        IntPtr it = IntPtr.Add(buf, k * 24);   // PDH_FMT_COUNTERVALUE_ITEM_W: nombre, estado, valor
        uint st = unchecked((uint)Marshal.ReadInt32(it, 8)); if (st > 1) continue;
        string a = Adapter(Marshal.PtrToStringUni(Marshal.ReadIntPtr(it, 0)) ?? "");
        double v = BitConverter.Int64BitsToDouble(Marshal.ReadInt64(it, 16));
        double s; d.TryGetValue(a, out s); d[a] = sum ? s + v : Math.Max(s, v);
      }
      return d;
    } finally { Marshal.FreeHGlobal(buf); }
  }
  public static void Read(out Dictionary<string, double> util, out Dictionary<string, double> mem) {
    util = null; mem = null;
    if (dead) return;
    try {
      if (q == IntPtr.Zero) {
        if (PdhOpenQueryW(null, IntPtr.Zero, out q) != 0) { dead = true; return; }
        if (PdhAddEnglishCounterW(q, @"\GPU Engine(*engtype_3D)\Utilization Percentage", IntPtr.Zero, out cEng) != 0) cEng = IntPtr.Zero;
        if (PdhAddEnglishCounterW(q, @"\GPU Adapter Memory(*)\Dedicated Usage", IntPtr.Zero, out cMem) != 0) cMem = IntPtr.Zero;
        if (cEng == IntPtr.Zero && cMem == IntPtr.Zero) { dead = true; return; }
      }
      if (PdhCollectQueryData(q) != 0) return;
      util = Arr(cEng, true); mem = Arr(cMem, false);
    } catch { dead = true; }
  }
}

// ---------- temperatura de la GPU que da Windows (D3DKMT, como el Administrador de tareas): NVIDIA, AMD e Intel ----------
static class Kmt {
  [StructLayout(LayoutKind.Sequential)] struct ENUM2 { public uint n; public IntPtr p; }
  [StructLayout(LayoutKind.Sequential)] struct QAI { public uint h; public int type; public IntPtr data; public uint size; }
  [DllImport("gdi32.dll")] static extern int D3DKMTEnumAdapters2(ref ENUM2 e);
  [DllImport("gdi32.dll")] static extern int D3DKMTQueryAdapterInfo(ref QAI q);
  [DllImport("gdi32.dll")] static extern int D3DKMTCloseAdapter(ref uint h);
  static List<KeyValuePair<uint, string>> ads; static bool dead; static DateTime enumAt = DateTime.MinValue;
  static void Enum() {
    if (ads != null) foreach (var a in ads) { uint h = a.Key; try { D3DKMTCloseAdapter(ref h); } catch { } }
    ads = new List<KeyValuePair<uint, string>>(); enumAt = DateTime.UtcNow;
    var e = new ENUM2();
    if (D3DKMTEnumAdapters2(ref e) != 0 || e.n == 0 || e.n > 64) return;
    IntPtr buf = Marshal.AllocHGlobal((int)e.n * 20);   // D3DKMT_ADAPTERINFO: hAdapter, LUID, NumOfSources, bPrecise…
    try {
      e.p = buf;
      if (D3DKMTEnumAdapters2(ref e) != 0) return;
      for (int i = 0; i < e.n; i++) {
        IntPtr it = IntPtr.Add(buf, i * 20);
        uint h = unchecked((uint)Marshal.ReadInt32(it, 0)), lo = unchecked((uint)Marshal.ReadInt32(it, 4)); int hi = Marshal.ReadInt32(it, 8);
        ads.Add(new KeyValuePair<uint, string>(h, string.Format("luid_0x{0:x8}_0x{1:x8}", unchecked((uint)hi), lo)));
      }
    } finally { Marshal.FreeHGlobal(buf); }
  }
  // La de la tarjeta con más uso (si se sabe) o la más alta; -1 si el driver no la da
  public static double Temp(string luid) {
    if (dead) return -1;
    try {
      if (ads == null || (ads.Count == 0 && (DateTime.UtcNow - enumAt).TotalSeconds > 60)) Enum();
      double best = -1, mine = -1; bool fail = false;
      IntPtr pd = Marshal.AllocHGlobal(64);
      try {
        foreach (var a in ads) {
          Marshal.Copy(new byte[64], 0, pd, 64);   // D3DKMT_ADAPTER_PERFDATA (PhysicalAdapterIndex 0)
          var q = new QAI(); q.h = a.Key; q.type = 62; q.data = pd; q.size = 64;   // KMTQAITYPE_ADAPTERPERFDATA
          int rc = D3DKMTQueryAdapterInfo(ref q);
          if (rc != 0) { if (rc == unchecked((int)0xC0000008)) fail = true; continue; }   // (STATUS_INVALID_HANDLE: la tarjeta ha cambiado)
          uint t = unchecked((uint)Marshal.ReadInt32(pd, 56));   // Temperature, en décimas de grado
          if (t == 0 || t > 1500) continue;
          double c = t / 10.0;
          best = Math.Max(best, c);
          if (luid != null && string.Equals(a.Value, luid, StringComparison.OrdinalIgnoreCase)) mine = c;
        }
      } finally { Marshal.FreeHGlobal(pd); }
      if (fail) ads = null;
      return mine >= 0 ? mine : best;
    } catch { dead = true; return -1; }
  }
}

// ---------- FPS de RivaTuner Statistics Server (su memoria compartida RTSSSharedMemoryV2; solo leerla) ----------
static class Rtss {
  public static bool Running;
  // (como Etw.Fps: solo el juego de delante -fgPid, 0 = ninguno- o, si no pinta él, otro proceso de ese juego; si no, solo Running)
  public static double Fps(int fgPid, out string app) {
    app = null; Running = false;
    string gd = Games.DirOf(fgPid);
    try {
      using (var mm = MemoryMappedFile.OpenExisting("RTSSSharedMemoryV2", MemoryMappedFileRights.Read))
      using (var v = mm.CreateViewAccessor(0, 0, MemoryMappedFileAccess.Read)) {
        if (v.ReadUInt32(0) != 0x52545353) return -1;   // 'RTSS'
        if (v.ReadUInt32(4) < 0x00020000) return -1;
        Running = true;
        if (gd == null) return -1;
        uint esz = v.ReadUInt32(8), off = v.ReadUInt32(12), cnt = v.ReadUInt32(16);
        double best = -1, fgFps = -1; string bestApp = null, fgApp = null; uint nowTick = (uint)Environment.TickCount;
        for (uint i = 0; i < cnt && i < 256; i++) {
          long b = off + (long)i * esz;
          uint pid = v.ReadUInt32(b); if (pid == 0) continue;
          uint t0 = v.ReadUInt32(b + 268), t1 = v.ReadUInt32(b + 272), fr = v.ReadUInt32(b + 276);
          if (t1 <= t0 || unchecked(nowTick - t1) > 3000) continue;   // (sin datos de los últimos segundos)
          double f = 1000.0 * fr / (t1 - t0);
          var nb = new byte[260]; v.ReadArray(b + 4, nb, 0, 260);
          string name = Encoding.Default.GetString(nb); int z = name.IndexOf('\0'); if (z >= 0) name = name.Substring(0, z);
          name = Path.GetFileNameWithoutExtension(name);
          if (pid == (uint)fgPid) { fgFps = f; fgApp = name; }
          else if (f > best && Games.DirOf((int)pid) == gd) { best = f; bestApp = name; }
        }
        if (fgFps >= 0) { app = fgApp; return fgFps; }
        app = bestApp; return best;
      }
    } catch { return -1; }
  }
}

// ---------- el límite de FPS: NVIDIA, AMD o RivaTuner ----------
static class Lim {
  static string fixedBy, amdVia; static bool fixedKnown;   // nvidia / amd (no cambia mientras perf.exe vive); amdVia: chill / frtc (ADLX) o adl
  static int amdTries;
  public static bool IsKnown { get { return fixedKnown; } }
  public static string Known() { return fixedKnown ? (fixedBy ?? (RtssLim.Usable() ? "rtss" : null)) : null; }
  public static string Best() {
    if (!fixedKnown) {
      bool again = false;
      if (Nv.Ok) fixedBy = "nvidia";
      // (AMD: con ADLX -Radeon Chill o FRTC, AmdX.cs- o, si no, el FRTC de ADL. «caps 1 <mín> <máx> [chill|frtc]»)
      // (el usuario: «en el PC con AMD no se limitan los FPS») antes se esperaba 8 s y el otro perf.exe tiene hasta 9,5 s (Watchdog, AmdX.cs):
      // con ADLX lenta al arrancar -el driver ocupado, recién encendido el PC- se cortaba y, para toda la vida de este perf.exe, «no hay con
      // qué». Ahora se le espera entero y, sin respuesta (o «caps 0 timeout»), no se da por sabido: se vuelve a mirar la próxima vez (3 veces)
      else if (AdlLim.Present() || AmdX.Present()) {
        string[] r = Child("amd caps", 11000);
        string c = r != null && r.Length > 0 ? r[r.Length - 1] : "";
        if (c.StartsWith("caps 1")) { fixedBy = "amd"; string[] p = c.Split(' '); amdVia = p.Length > 4 ? p[4] : "adl"; }
        else if ((r == null || c.StartsWith("caps 0 timeout")) && ++amdTries < 3) again = true;
      }
      fixedKnown = !again;
    }
    if (fixedBy != null) return fixedBy;
    return RtssLim.Usable() ? "rtss" : null;
  }
  public static string CapsJson() { string b = Best(); return "{\"lim\":" + (b == null ? "null" : "\"" + b + "\"") + (b == "amd" && amdVia != null ? ",\"via\":\"" + amdVia + "\"" : "") + "}"; }
  static string Pick(string by) {
    if (by == "nvidia" || by == "amd" || by == "rtss") {
      // En un equipo híbrido el primer driver disponible puede ser el de la otra GPU.
      if (by == "rtss") return RtssLim.Usable() ? by : null;
      if (by == "nvidia") return Nv.Ok ? by : null;
      return (AdlLim.Present() || AmdX.Present()) ? by : null;
    }
    return Best();
  }
  // (st: en AMD con ADLX, todo lo de antes -Chill, FRTC, Anti-Lag, Boost- en una palabra, para devolverlo tal cual: AmdX.cs)
  public static int Get(string want, out string by, out string st) {
    by = Pick(want); st = null;
    if (by == "nvidia") return NvLimit.Get();
    if (by == "amd" || by == "rtss") {
      // (10,5 s: lo que puede tardar el otro perf.exe con AMD -Watchdog de 9,5 s, AmdX.cs-; con 8 s se cortaba antes y, sin saber lo de antes,
      // lib/perf.js no ponía el límite)
      string[] r = Child(by + " get", 10500);
      if (r != null) foreach (string l in r) if (l.StartsWith("curfps ")) {
        string[] p = l.Substring(7).Trim().Split(' '); int n;
        if (int.TryParse(p[0], out n)) { if (by == "amd" && p.Length > 1 && p[1].Length > 0) st = p[1]; return n; }
      }
      return -1;
    }
    return -1;
  }
  // (st: el estado de antes, para devolverlo -AMD-; via: con qué se ha puesto -chill, frtc, adl, state- y, si falla, por qué)
  public static string Set(int n, string want, string st, out string by, out string via) {
    by = Pick(want); via = null;
    if (n < 0 || n > 1000) return "error";
    if (by == "nvidia") return NvLimit.Set(n);
    if (by == "amd" || by == "rtss") {
      bool withSt = by == "amd" && !string.IsNullOrEmpty(st) && st.IndexOf(' ') < 0 && st.IndexOf('"') < 0;
      string[] r = Child(by + " set " + n + (withSt ? " " + st : ""), 10000);
      if (r != null) foreach (string l in r) if (l.StartsWith("limit ")) {
        string[] p = l.Substring(6).Trim().Split(' ');
        if (by == "amd") via = (p.Length > 2 && p[2] != "-" ? p[2] : "adl") + (p.Length > 3 ? ":" + p[3] : "");
        return p[0];
      }
      if (by == "amd") via = r == null ? "nochild" : "noanswer";
      return "error";
    }
    return "none";
  }
  // Otro perf.exe para lo de AMD / RivaTuner: si su driver o su DLL fallan, se cae ese, no el contador
  static string[] Child(string args, int ms) {
    try {
      var psi = new ProcessStartInfo(Perf.Self, "--lim " + args) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true };
      using (var p = Process.Start(psi)) {
        var t = p.StandardOutput.ReadToEndAsync();
        if (!p.WaitForExit(ms)) { try { p.Kill(); } catch { } return null; }
        return t.Wait(1000) ? t.Result.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries) : null;
      }
    } catch { return null; }
  }
  // «--lim amd caps|caps2|get|set <n> [estado]», «--lim rtss get|set <n>». AMD: primero ADLX (AmdX.cs); sin ella, el FRTC de ADL
  public static int Child(string[] a) {
    if (a.Length < 3) return 1;
    int n = 0; if (a.Length > 3) int.TryParse(a[3], out n);
    try {
      if (a[1] == "amd") { int rx = AmdX.LimChild(a[2], n, a.Length > 4 ? a[4] : null); return rx >= 0 ? rx : AdlLim.Run(a[2], n); }
      if (a[1] == "rtss") return RtssLim.Run(a[2], n);
    } catch (Exception e) { Console.WriteLine("err " + e.Message); }
    return 1;
  }
}

// ---------- AMD: Frame Rate Target Control del driver (ADL, atiadlxx.dll), global, como el de NVIDIA ----------
// (12-12-2026: solo si no hay ADLX -drivers viejos-; con ella, Radeon Chill o el FRTC de ADLX: AmdX.cs)
static class AdlLim {
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr LoadLibraryW(string n);
  [DllImport("kernel32.dll", CharSet = CharSet.Ansi)] static extern IntPtr GetProcAddress(IntPtr m, string n);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate IntPtr MallocCb(int size);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnCreate(MallocCb cb, int conn, out IntPtr ctx);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnCtx(IntPtr ctx);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnCount(IntPtr ctx, out int n);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnIdxOut(IntPtr ctx, int idx, out int v);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnCaps(IntPtr ctx, int idx, out int sup, out int ver);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnIdxPtr(IntPtr ctx, int idx, IntPtr p);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnSet(IntPtr ctx, int idx, FpsIn s);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnIdx(IntPtr ctx, int idx);
  [StructLayout(LayoutKind.Sequential)] struct FpsIn { public int size, global, ac, dc, r0, r1, r2, r3, r4, r5; }   // ADLFPSSettingsInput
  static MallocCb keep;
  static T Fn<T>(IntPtr m, string name) where T : class { IntPtr p = GetProcAddress(m, name); return p == IntPtr.Zero ? null : Marshal.GetDelegateForFunctionPointer(p, typeof(T)) as T; }
  public static bool Present() {
    string sys = Environment.GetFolderPath(Environment.SpecialFolder.System);
    return File.Exists(Path.Combine(sys, "atiadlxx.dll"));
  }
  public static int Run(string op, int n) {
    IntPtr m = LoadLibraryW("atiadlxx.dll");
    if (m == IntPtr.Zero) { Console.WriteLine(op == "set" ? "limit none" : op == "get" ? "curfps -1" : "caps 0"); return 1; }
    var create = Fn<FnCreate>(m, "ADL2_Main_Control_Create"); var destroy = Fn<FnCtx>(m, "ADL2_Main_Control_Destroy");
    var count = Fn<FnCount>(m, "ADL2_Adapter_NumberOfAdapters_Get"); var active = Fn<FnIdxOut>(m, "ADL2_Adapter_Active_Get");
    var caps = Fn<FnCaps>(m, "ADL2_FPS_Caps"); var get = Fn<FnIdxPtr>(m, "ADL2_FPS_Settings_Get"); var set = Fn<FnSet>(m, "ADL2_FPS_Settings_Set");
    var reset = Fn<FnIdx>(m, "ADL2_FPS_Settings_Reset");
    if (create == null || count == null || caps == null || get == null || set == null) { Console.WriteLine(op == "set" ? "limit none" : op == "get" ? "curfps -1" : "caps 0"); return 1; }
    keep = size => Marshal.AllocHGlobal(size);
    IntPtr ctx;
    if (create(keep, 1, out ctx) != 0) { Console.WriteLine(op == "set" ? "limit error" : op == "get" ? "curfps -1" : "caps 0"); return 1; }
    IntPtr outBuf = Marshal.AllocHGlobal(256);
    try {
      int na; if (count(ctx, out na) != 0 || na < 1) na = 0;
      int idx = -1;
      for (int i = 0; i < na && i < 64; i++) {
        int act = 1; if (active != null && active(ctx, i, out act) != 0) act = 0;
        if (act != 1) continue;
        int sup, ver; if (caps(ctx, i, out sup, out ver) == 0 && sup == 1) { idx = i; break; }
      }
      if (idx < 0) { Console.WriteLine(op == "set" ? "limit none" : op == "get" ? "curfps -1" : "caps 0"); return 1; }
      // ADLFPSSettingsOutput: tamaño, activo en AC, en DC, actual AC, actual DC, máx AC, mín AC, máx DC, mín DC
      Func<int[]> read = () => {
        Marshal.Copy(new byte[256], 0, outBuf, 256); Marshal.WriteInt32(outBuf, 0, 36);
        if (get(ctx, idx, outBuf) != 0) return null;
        var v = new int[9]; for (int k = 0; k < 9; k++) v[k] = Marshal.ReadInt32(outBuf, 4 * k); return v;
      };
      int[] cur = read();
      if (op == "caps") { Console.WriteLine(cur != null ? "caps 1 " + cur[6] + " " + cur[5] : "caps 0"); return 0; }
      if (op == "get") { Console.WriteLine("curfps " + (cur == null ? -1 : cur[1] != 0 ? cur[3] : 0)); return 0; }
      if (op == "set") {
        int rc;
        if (n == 0) rc = reset != null ? reset(ctx, idx) : set(ctx, idx, new FpsIn { size = 40, global = 1, ac = 0, dc = 0 });
        else {
          int lo = cur != null && cur[6] > 0 ? cur[6] : 1, hi = cur != null && cur[5] >= lo ? cur[5] : 1000;
          if (n < lo || n > hi) { Console.WriteLine("limit none " + n); return 1; }
          rc = set(ctx, idx, new FpsIn { size = 40, global = 1, ac = n, dc = n });
        }
        int[] now = read();
        bool ok = rc == 0 && now != null && (n == 0 ? now[1] == 0 || now[3] == 0 : now[1] != 0 && now[3] == n);
        Console.WriteLine("limit " + (ok ? "ok" : rc == -10 ? "noadmin" : "error") + " " + n);   // (ADL_ERR_NO_ADMINISTRATOR_PRIVILEGES = -10)
        return ok ? 0 : 1;
      }
      return 1;
    } finally { Marshal.FreeHGlobal(outBuf); try { if (destroy != null) destroy(ctx); } catch { } }
  }
}

// ---------- RivaTuner Statistics Server: su límite global (RTSSHooks64.dll), si está abierto y Windows deja guardar su perfil ----------
static class RtssLim {
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr LoadLibraryW(string n);
  [DllImport("kernel32.dll", CharSet = CharSet.Ansi)] static extern IntPtr GetProcAddress(IntPtr m, string n);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnProfile([MarshalAs(UnmanagedType.LPStr)] string p);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnProp([MarshalAs(UnmanagedType.LPStr)] string name, IntPtr v, uint size);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate void FnVoid();
  public static string Dir() {
    try {
      using (var k = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\WOW6432Node\Unwinder\RTSS") ?? Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Unwinder\RTSS")) {
        string d = k == null ? null : k.GetValue("InstallDir") as string;
        if (d != null && File.Exists(Path.Combine(d, "RTSSHooks64.dll"))) return d;
      }
    } catch { }
    string def = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "RivaTuner Statistics Server");
    return File.Exists(Path.Combine(def, "RTSSHooks64.dll")) ? def : null;
  }
  static DateTime at = DateTime.MinValue; static bool usable;
  // Abierto (su memoria compartida) y con su carpeta de perfiles escribible (sin administrador, normalmente no lo es)
  public static bool Usable() {
    if ((DateTime.UtcNow - at).TotalSeconds < 20) return usable;
    at = DateTime.UtcNow; usable = false;
    try {
      using (MemoryMappedFile.OpenExisting("RTSSSharedMemoryV2", MemoryMappedFileRights.Read)) { }
      string d = Dir(); if (d == null) return false;
      string t = Path.Combine(d, "Profiles", "~playnido.tmp");
      using (new FileStream(t, FileMode.Create, FileAccess.Write, FileShare.None, 1, FileOptions.DeleteOnClose)) { }
      usable = true;
    } catch { }
    return usable;
  }
  public static int Run(string op, int n) {
    string d = Dir(); if (d == null) { Console.WriteLine(op == "set" ? "limit none" : "curfps -1"); return 1; }
    IntPtr m = LoadLibraryW(Path.Combine(d, "RTSSHooks64.dll"));
    if (m == IntPtr.Zero) { Console.WriteLine(op == "set" ? "limit none" : "curfps -1"); return 1; }
    Func<string, IntPtr> P = s => GetProcAddress(m, s);
    if (P("LoadProfile") == IntPtr.Zero || P("GetProfileProperty") == IntPtr.Zero || P("SetProfileProperty") == IntPtr.Zero || P("SaveProfile") == IntPtr.Zero || P("UpdateProfiles") == IntPtr.Zero) { Console.WriteLine(op == "set" ? "limit none" : "curfps -1"); return 1; }
    var load = (FnProfile)Marshal.GetDelegateForFunctionPointer(P("LoadProfile"), typeof(FnProfile));
    var save = (FnProfile)Marshal.GetDelegateForFunctionPointer(P("SaveProfile"), typeof(FnProfile));
    var getp = (FnProp)Marshal.GetDelegateForFunctionPointer(P("GetProfileProperty"), typeof(FnProp));
    var setp = (FnProp)Marshal.GetDelegateForFunctionPointer(P("SetProfileProperty"), typeof(FnProp));
    var upd = (FnVoid)Marshal.GetDelegateForFunctionPointer(P("UpdateProfiles"), typeof(FnVoid));
    IntPtr v = Marshal.AllocHGlobal(4);
    try {
      load("");   // (el perfil global)
      if (op == "get") {
        Marshal.WriteInt32(v, 0, 0);
        if (getp("FramerateLimit", v, 4) == 0) { Console.WriteLine("curfps -1"); return 1; }
        int lim = Marshal.ReadInt32(v, 0);
        Marshal.WriteInt32(v, 0, 0);
        int den = getp("FramerateLimitDenominator", v, 4) != 0 ? Marshal.ReadInt32(v, 0) : 0;
        Console.WriteLine("curfps " + (den > 1 ? lim / den : lim)); return 0;
      }
      if (op == "set") {
        Marshal.WriteInt32(v, 0, 0);
        bool hasDen = getp("FramerateLimitDenominator", v, 4) != 0;
        Marshal.WriteInt32(v, 0, n);
        if (setp("FramerateLimit", v, 4) == 0) { Console.WriteLine("limit error"); return 1; }
        if (hasDen) { Marshal.WriteInt32(v, 0, 1); setp("FramerateLimitDenominator", v, 4); }
        if (save("") == 0) { Console.WriteLine("limit noadmin"); return 1; }
        upd();
        Console.WriteLine("limit ok"); return 0;
      }
      return 1;
    } finally { Marshal.FreeHGlobal(v); }
  }
}

// ---------- el permiso para contar FPS (grupo «Usuarios del registro de rendimiento», S-1-5-32-559), como la Game Bar ----------
static class Perm {
  [DllImport("netapi32.dll", CharSet = CharSet.Unicode)] static extern int NetLocalGroupAddMembers(string server, string group, int level, IntPtr buf, int count);
  // Pide permiso de administrador una vez (UAC) y mete al usuario en el grupo. Windows lo aplica al volver a iniciar sesión.
  public static string Ask() {
    try {
      string sid = WindowsIdentity.GetCurrent().User.Value;
      var psi = new ProcessStartInfo(Perf.Self, "--permfps-do " + sid) { UseShellExecute = true, Verb = "runas", WindowStyle = ProcessWindowStyle.Hidden };
      using (var p = Process.Start(psi)) {
        if (!p.WaitForExit(180000)) return "error";
        return p.ExitCode == 0 ? "ok" : p.ExitCode == 2 ? "already" : "error";
      }
    } catch (System.ComponentModel.Win32Exception e) { return e.NativeErrorCode == 1223 ? "cancel" : "error"; }
    catch { return "error"; }
  }
  public static int Do(string sid) {
    try {
      string grp = new SecurityIdentifier("S-1-5-32-559").Translate(typeof(NTAccount)).Value;
      int bs = grp.IndexOf('\\'); if (bs >= 0) grp = grp.Substring(bs + 1);
      var s = new SecurityIdentifier(sid);
      byte[] b = new byte[s.BinaryLength]; s.GetBinaryForm(b, 0);
      IntPtr psid = Marshal.AllocHGlobal(b.Length), info = Marshal.AllocHGlobal(IntPtr.Size);
      try {
        Marshal.Copy(b, 0, psid, b.Length); Marshal.WriteIntPtr(info, psid);   // LOCALGROUP_MEMBERS_INFO_0
        int rc = NetLocalGroupAddMembers(null, grp, 0, info, 1);
        return rc == 0 ? 0 : rc == 1378 ? 2 : 1;   // (ERROR_MEMBER_IN_ALIAS: ya estaba)
      } finally { Marshal.FreeHGlobal(psid); Marshal.FreeHGlobal(info); }
    } catch { return 1; }
  }
}

// ---------- NVAPI (NVIDIA): temperatura de la GPU (si Windows no la da) y el límite de FPS del driver ----------
static class Nv {
  [DllImport("nvapi64.dll", EntryPoint = "nvapi_QueryInterface", CallingConvention = CallingConvention.Cdecl)]
  static extern IntPtr QueryInterface(uint id);
  static bool? ok;
  public static bool Ok {
    get {
      if (ok.HasValue) return ok.Value;
      try { ok = Fn<FnVoid>(0x0150E828)() == 0; } catch { ok = false; }   // NvAPI_Initialize (sin nvapi64.dll: no es NVIDIA)
      return ok.Value;
    }
  }
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] public delegate int FnVoid();
  public static T Fn<T>(uint id) where T : class {
    IntPtr p = QueryInterface(id);
    if (p == IntPtr.Zero) throw new InvalidOperationException("NVAPI 0x" + id.ToString("X8"));
    return Marshal.GetDelegateForFunctionPointer(p, typeof(T)) as T;
  }
}
static class NvTemp {
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnEnum([Out] IntPtr[] gpus, out int count);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnThermal(IntPtr gpu, int sensor, IntPtr settings);
  static IntPtr gpu = IntPtr.Zero; static bool dead;
  public static double Get() {
    if (dead) return -1;
    try {
      if (!Nv.Ok) { dead = true; return -1; }
      if (gpu == IntPtr.Zero) {
        var l = new IntPtr[64]; int n;
        if (Nv.Fn<FnEnum>(0xE5AC921F)(l, out n) != 0 || n < 1) { dead = true; return -1; }   // NvAPI_EnumPhysicalGPUs
        gpu = l[0];
      }
      // NV_GPU_THERMAL_SETTINGS v2: versión, cuántos y 3 sensores de 20 bytes (controlador, mín, máx, actual, objetivo)
      int size = 8 + 3 * 20;
      IntPtr s = Marshal.AllocHGlobal(size);
      try {
        Marshal.Copy(new byte[size], 0, s, size);
        Marshal.WriteInt32(s, 0, size | (2 << 16));
        if (Nv.Fn<FnThermal>(0xE3640A56)(gpu, 15, s) != 0) return -1;   // NvAPI_GPU_GetThermalSettings, todos los sensores
        int cnt = Marshal.ReadInt32(s, 4); if (cnt < 1) return -1;
        return Marshal.ReadInt32(s, 8 + 12);   // el primero: la GPU
      } finally { Marshal.FreeHGlobal(s); }
    } catch { dead = true; return -1; }
  }
}
static class NvLimit {
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnOutHandle(out IntPtr h);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnHandle(IntPtr h);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnGlobal(IntPtr session, out IntPtr profile);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnGetSetting(IntPtr session, IntPtr profile, uint id, IntPtr setting);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnSetSetting(IntPtr session, IntPtr profile, IntPtr setting);
  const uint IdCreateSession = 0x0694D52E, IdDestroySession = 0xDAD9CFF8, IdLoadSettings = 0x375DBD6B, IdSaveSettings = 0xFCBC7E14,
             IdGetCurrentGlobalProfile = 0x617BFF9F, IdGetSetting = 0x73BF8338, IdSetSetting = 0x577DD202;
  const uint FrlFps = 0x10835002;   // «Max Frame Rate» del panel de NVIDIA (0 = apagado)
  const int SettingSize = 12320, SettingIdOffset = 4100, SettingCurrentOffset = 8220;
  static IntPtr Alloc(List<IntPtr> mem, int size) {
    IntPtr p = Marshal.AllocHGlobal(size); mem.Add(p);
    Marshal.Copy(new byte[size], 0, p, size);
    Marshal.WriteInt32(p, 0, size | (1 << 16));
    return p;
  }
  // El límite que hay ahora (-1 = no se sabe / no es NVIDIA)
  public static int Get() {
    if (!Nv.Ok) return -1;
    var mem = new List<IntPtr>(); IntPtr session = IntPtr.Zero;
    try {
      if (Nv.Fn<FnOutHandle>(IdCreateSession)(out session) != 0) return -1;
      if (Nv.Fn<FnHandle>(IdLoadSettings)(session) != 0) return -1;
      IntPtr prof; if (Nv.Fn<FnGlobal>(IdGetCurrentGlobalProfile)(session, out prof) != 0) return -1;
      IntPtr s = Alloc(mem, SettingSize);
      int rc = Nv.Fn<FnGetSetting>(IdGetSetting)(session, prof, FrlFps, s);
      if (rc != 0) return 0;   // (sin poner: apagado)
      return Marshal.ReadInt32(s, SettingCurrentOffset);
    } catch { return -1; }
    finally { if (session != IntPtr.Zero) try { Nv.Fn<FnHandle>(IdDestroySession)(session); } catch { } foreach (IntPtr p in mem) Marshal.FreeHGlobal(p); }
  }
  public static string Set(int fps) {
    if (fps < 0 || fps > 1000) return "error";
    if (!Nv.Ok) return "none";
    var mem = new List<IntPtr>(); IntPtr session = IntPtr.Zero;
    try {
      if (Nv.Fn<FnOutHandle>(IdCreateSession)(out session) != 0) return "error";
      if (Nv.Fn<FnHandle>(IdLoadSettings)(session) != 0) return "error";
      IntPtr prof; if (Nv.Fn<FnGlobal>(IdGetCurrentGlobalProfile)(session, out prof) != 0) return "error";
      IntPtr w = Alloc(mem, SettingSize);
      Marshal.WriteInt32(w, SettingIdOffset, (int)FrlFps);
      Marshal.WriteInt32(w, SettingCurrentOffset, fps);
      if (Nv.Fn<FnSetSetting>(IdSetSetting)(session, prof, w) != 0) return "error";
      int sv = Nv.Fn<FnHandle>(IdSaveSettings)(session);
      return sv == 0 ? "ok" : "noadmin";
    } catch { return "error"; }
    finally { if (session != IntPtr.Zero) try { Nv.Fn<FnHandle>(IdDestroySession)(session); } catch { } foreach (IntPtr p in mem) Marshal.FreeHGlobal(p); }
  }
}
