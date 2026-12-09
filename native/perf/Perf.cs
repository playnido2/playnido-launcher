// perf.exe: el rendimiento para el menú rápido de Playnido (límite de FPS, contador de FPS y datos avanzados).
// (el usuario: «en los juegos, en el menú rápido del botón del centro, añade un limitador de FPS estilo el de la Steam Deck y un activador
// o desactivador de contador de FPS, y avanzado para ver temperaturas de los componentes y uso de RAM y todo eso»)
// Sin permisos de administrador y en cualquier PC:
//  - CPU y RAM: Windows (GetSystemTimes, GlobalMemoryStatusEx).
//  - GPU y VRAM: los contadores de Windows («GPU Engine» / «GPU Adapter Memory»), valen para NVIDIA, AMD e Intel.
//  - Temperatura de la GPU: NVIDIA (NVAPI). Temperatura de la placa / CPU: la zona térmica de Windows, si da un valor de verdad.
//  - FPS: de RivaTuner Statistics Server (su memoria compartida), si está abierto. Medir los FPS de otro programa sin él necesita
//    permisos de administrador (ETW), así que no se hace.
//  - Límite de FPS: el del driver de NVIDIA (perfil global, «Max Frame Rate»). Sin NVIDIA se dice que no se puede.
// Órdenes por la entrada, una por línea: «stats 1/0» (una línea JSON por segundo), «fps <n>» (0 = sin límite), «getfps».
// Respuestas: «{...}» (los datos), «limit <ok|nonvidia|noadmin|error> <n>», «curfps <n|-1>».
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO.MemoryMappedFiles;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Win32;

static class Perf {
  static readonly object outLock = new object();
  static void Say(string s) { lock (outLock) { try { Console.Out.WriteLine(s); Console.Out.Flush(); } catch { } } }
  static volatile bool statsOn;

  static void Main(string[] args) {
    if (args.Length > 0 && args[0] == "--once") { Console.WriteLine(Stats.Json()); Thread.Sleep(1100); Console.WriteLine(Stats.Json()); return; }
    if (args.Length > 1 && args[0] == "--fps") { int n; int.TryParse(args[1], out n); Console.WriteLine("limit " + NvLimit.Set(n) + " " + n); return; }
    if (args.Length > 0 && args[0] == "--getfps") { Console.WriteLine("curfps " + NvLimit.Get()); return; }
    new Thread(() => {
      while (true) {
        if (statsOn) { try { Say(Stats.Json()); } catch (Exception e) { Say("{\"err\":\"" + Esc(e.Message) + "\"}"); } }
        Thread.Sleep(1000);
      }
    }) { IsBackground = true }.Start();
    string l;
    while ((l = Console.In.ReadLine()) != null) {
      l = l.Trim();
      if (l == "stats 1") statsOn = true;
      else if (l == "stats 0") statsOn = false;
      else if (l.StartsWith("fps ")) { int n; if (int.TryParse(l.Substring(4), out n)) Say("limit " + NvLimit.Set(n) + " " + n); }
      else if (l == "getfps") Say("curfps " + NvLimit.Get());
      else if (l == "quit") break;
    }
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

  static long pIdle, pKer, pUsr;
  static double Cpu() {
    long i, k, u; if (!GetSystemTimes(out i, out k, out u)) return -1;
    long di = i - pIdle, dt = (k - pKer) + (u - pUsr);
    bool first = pKer == 0;
    pIdle = i; pKer = k; pUsr = u;
    if (first || dt <= 0) return -1;
    return Math.Max(0, Math.Min(100, 100.0 * (dt - di) / dt));
  }

  // GPU: la suma de los motores 3D (por proceso) de cada tarjeta; la que más
  static List<PerformanceCounter> eng = new List<PerformanceCounter>(), mem = new List<PerformanceCounter>();
  static DateTime engAt = DateTime.MinValue;
  static void Refresh() {
    foreach (var c in eng) c.Dispose(); foreach (var c in mem) c.Dispose();
    eng.Clear(); mem.Clear();
    try {
      var cat = new PerformanceCounterCategory("GPU Engine");
      foreach (string n in cat.GetInstanceNames()) if (n.IndexOf("engtype_3D", StringComparison.OrdinalIgnoreCase) >= 0) { try { var c = new PerformanceCounter("GPU Engine", "Utilization Percentage", n, true); c.NextValue(); eng.Add(c); } catch { } }
    } catch { }
    try {
      var cat = new PerformanceCounterCategory("GPU Adapter Memory");
      foreach (string n in cat.GetInstanceNames()) { try { var c = new PerformanceCounter("GPU Adapter Memory", "Dedicated Usage", n, true); mem.Add(c); } catch { } }
    } catch { }
    engAt = DateTime.UtcNow;
  }
  static string Adapter(string inst) { int i = inst.IndexOf("luid_", StringComparison.OrdinalIgnoreCase); if (i < 0) return ""; int j = inst.IndexOf("_phys", i, StringComparison.OrdinalIgnoreCase); return j > i ? inst.Substring(i, j - i) : inst.Substring(i); }
  static void Gpu(out double util, out double vramUsed) {
    if ((DateTime.UtcNow - engAt).TotalSeconds > 5) Refresh();
    var by = new Dictionary<string, double>();
    foreach (var c in eng) { try { double v = c.NextValue(); string a = Adapter(c.InstanceName); double s; by.TryGetValue(a, out s); by[a] = s + v; } catch { } }
    util = -1; foreach (var v in by.Values) util = Math.Max(util, Math.Min(100, v));
    vramUsed = -1; foreach (var c in mem) { try { vramUsed = Math.Max(vramUsed, c.NextValue()); } catch { } }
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
  // La zona térmica de Windows (sin administrador). Muchos PC de sobremesa dan siempre el mismo número falso (27,85 °C): ese no
  static DateTime czAt = DateTime.MinValue; static double czVal = -1; static bool czDead;
  static double CpuTemp() {
    if (czDead) return -1;
    if ((DateTime.UtcNow - czAt).TotalSeconds < 3) return czVal;
    czAt = DateTime.UtcNow;
    try {
      double best = -1;
      using (var q = new System.Management.ManagementObjectSearcher(@"root\CIMV2", "SELECT HighPrecisionTemperature FROM Win32_PerfFormattedData_Counters_ThermalZoneInformation"))
        foreach (System.Management.ManagementObject o in q.Get()) {
          double k = Convert.ToDouble(o["HighPrecisionTemperature"]) / 10.0, c = k - 273.15;
          if (c > 25 && c < 115 && Math.Abs(c - 27.85) > 0.05) best = Math.Max(best, c);
        }
      czVal = best;
    } catch { czDead = true; czVal = -1; }
    return czVal;
  }
  static string N(double v, int dec) { return v < 0 ? "null" : Math.Round(v, dec).ToString(CultureInfo.InvariantCulture); }
  public static string Json() {
    double cpu = Cpu();
    var m = new MEMX(); GlobalMemoryStatusEx(m);
    double util, vu; Gpu(out util, out vu);
    double gt = NvTemp.Get();
    uint fgPid = 0; try { GetWindowThreadProcessId(GetForegroundWindow(), out fgPid); } catch { }
    string app; double fps = Rtss.Fps(fgPid, out app);
    var sb = new StringBuilder("{");
    sb.Append("\"cpu\":").Append(N(cpu, 0));
    sb.Append(",\"ramUsed\":").Append(N((m.total - m.avail) / 1048576.0, 0)).Append(",\"ramTotal\":").Append(N(m.total / 1048576.0, 0));
    sb.Append(",\"gpu\":").Append(N(util, 0));
    sb.Append(",\"vramUsed\":").Append(N(vu < 0 ? -1 : vu / 1048576.0, 0)).Append(",\"vramTotal\":").Append(N(VramTotal() < 0 ? -1 : VramTotal() / 1048576.0, 0));
    sb.Append(",\"gpuTemp\":").Append(N(gt, 0)).Append(",\"cpuTemp\":").Append(N(CpuTemp(), 0));
    sb.Append(",\"fps\":").Append(N(fps, 0)).Append(",\"rtss\":").Append(Rtss.Running ? "true" : "false");
    if (app != null) sb.Append(",\"app\":\"").Append(Perf.Esc(app)).Append("\"");
    sb.Append("}");
    return sb.ToString();
  }
}

// ---------- FPS de RivaTuner Statistics Server (su memoria compartida RTSSSharedMemoryV2; solo leerla) ----------
static class Rtss {
  public static bool Running;
  public static double Fps(uint fgPid, out string app) {
    app = null; Running = false;
    try {
      using (var mm = MemoryMappedFile.OpenExisting("RTSSSharedMemoryV2", MemoryMappedFileRights.Read))
      using (var v = mm.CreateViewAccessor(0, 0, MemoryMappedFileAccess.Read)) {
        if (v.ReadUInt32(0) != 0x52545353) return -1;   // 'RTSS'
        if (v.ReadUInt32(4) < 0x00020000) return -1;
        Running = true;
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
          name = System.IO.Path.GetFileNameWithoutExtension(name);
          if (pid == fgPid) { fgFps = f; fgApp = name; }
          if (f > best) { best = f; bestApp = name; }
        }
        if (fgFps >= 0) { app = fgApp; return fgFps; }
        app = bestApp; return best;
      }
    } catch { return -1; }
  }
}

// ---------- NVAPI (NVIDIA): temperatura de la GPU y el límite de FPS del driver ----------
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
    if (!Nv.Ok) return "nonvidia";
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
