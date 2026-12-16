// FPS objetivo (lib/fpsobjetivo.js): los ajustes del driver de NVIDIA para UN juego, en su perfil de aplicación (DRS), nunca en el global.
// (el usuario: «haz lo de que se pueda activar una opción en el launcher que haga que los juegos de pc lleguen todos a los fps que
// seleccionemos») Antes de abrir el juego, Playnido pone en el perfil de sus .exe el escalado (DLSS), la generación de fotogramas y el
// límite de FPS; el driver los lee al arrancar el proceso. Al cerrarlo (o al volver a abrir Playnido si se cerró mal) se quitan.
//  - Si el .exe ya está en un perfil (los juegos conocidos los traen de serie en el driver) se usa ese; si no, se crea «Playnido · <juego>».
//  - Lo que el usuario tenga puesto en ese perfil (p. ej. con la app de NVIDIA) no se toca: se apunta como «keep».
//  - Se apunta lo que se cambia y cómo estaba, y al deshacer solo se quita lo que sigue igual que lo dejó Playnido.
// Ids de las funciones: nvapi_interface.h (github.com/NVIDIA/nvapi); los de los ajustes: NvApiDriverSettings.h (la misma) salvo los
// ocultos (Smooth Motion 0xB0D384C0, latencia ultra baja 0x0005F543 / 0x10835000), que el NvAPI_DRS_SetSetting público rechaza (-160) y
// van con NvAPI_DRS_SetSettingEx / GetSettingEx / DeleteProfileSettingEx, los de la app de NVIDIA (los mismos que usa Playnido Capture:
// NvProfiles en src\Lanzador\Switch2Magpie.cs de ConsoleEnhancer).
// Órdenes: «perf.exe --drs caps», «--drs apply|restore|read <archivo.json>». Respuesta: una línea JSON por la salida.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;

// Las gráficas de este PC por DXGI (cualquier marca): nombre, fabricante, modelo y VRAM dedicada. «perf.exe --gpus» → una línea JSON.
// (y el procesador -nombre, núcleos de verdad e hilos- y la RAM total: «cpu» y «ramMB», para FPS objetivo)
static class Gpus {
  [DllImport("dxgi.dll")] static extern int CreateDXGIFactory1(ref Guid riid, out IntPtr f);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetLogicalProcessorInformation(IntPtr buf, ref uint len);
  [StructLayout(LayoutKind.Sequential)] sealed class MemStatus { public uint len = 64, load; public ulong total, avail, pageTotal, pageAvail, virtTotal, virtAvail, extAvail; }
  [DllImport("kernel32.dll")] static extern bool GlobalMemoryStatusEx([In, Out] MemStatus m);
  // (los núcleos de verdad: las entradas RelationProcessorCore -0- de SYSTEM_LOGICAL_PROCESSOR_INFORMATION; su Relationship va detrás de
  // ProcessorMask y cada una ocupa 32 bytes en 64 bits. 0: no se sabe)
  static int Cores() {
    try {
      uint len = 0; GetLogicalProcessorInformation(IntPtr.Zero, ref len);
      if (len == 0 || len > (1u << 20)) return 0;
      IntPtr b = Marshal.AllocHGlobal((int)len);
      try {
        if (!GetLogicalProcessorInformation(b, ref len)) return 0;
        int sz = IntPtr.Size == 8 ? 32 : 24, n = 0;
        for (int o = 0; o + sz <= (int)len; o += sz) if (Marshal.ReadInt32(b, o + IntPtr.Size) == 0) n++;
        return n;
      } finally { Marshal.FreeHGlobal(b); }
    } catch { return 0; }
  }
  static string CpuJson() {
    string name = null;
    try { using (var k = Microsoft.Win32.Registry.LocalMachine.OpenSubKey(@"HARDWARE\DESCRIPTION\System\CentralProcessor\0")) if (k != null) name = k.GetValue("ProcessorNameString") as string; } catch { }
    long ram = 0; try { var m = new MemStatus(); if (GlobalMemoryStatusEx(m)) ram = (long)(m.total / 1048576); } catch { }
    string device = "";
    try {
      using (var k = Microsoft.Win32.Registry.LocalMachine.OpenSubKey(@"HARDWARE\DESCRIPTION\System\BIOS"))
        if (k != null) device = (k.GetValue("SystemManufacturer") + " " + k.GetValue("SystemProductName") + " " + k.GetValue("SystemFamily")).Trim();
    } catch { }
    return ",\"device\":\"" + Perf.Esc(device) + "\",\"cpu\":{\"name\":" + (string.IsNullOrWhiteSpace(name) ? "null" : "\"" + Perf.Esc(name.Trim()) + "\"") + ",\"cores\":" + Cores() + ",\"threads\":" + Environment.ProcessorCount + "},\"ramMB\":" + ram;
  }
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int FnEnum(IntPtr self, uint i, out IntPtr a);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int FnDesc(IntPtr self, IntPtr desc);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate uint FnRelease(IntPtr self);
  static T Slot<T>(IntPtr obj, int i) where T : class { IntPtr vt = Marshal.ReadIntPtr(obj); return Marshal.GetDelegateForFunctionPointer(Marshal.ReadIntPtr(vt, i * IntPtr.Size), typeof(T)) as T; }
  public static int Run() {
    var sb = new StringBuilder("{\"ok\":true,\"gpus\":[");
    try { Console.OutputEncoding = new UTF8Encoding(false); } catch { }
    IntPtr f = IntPtr.Zero;
    try {
      Guid iid = new Guid("770aae78-f26f-4dba-a829-253c83d1b387");   // IDXGIFactory1
      if (CreateDXGIFactory1(ref iid, out f) == 0) {
        bool first = true;
        IntPtr desc = Marshal.AllocHGlobal(320);
        try {
          for (uint i = 0; i < 16; i++) {
            IntPtr a;
            if (Slot<FnEnum>(f, 12)(f, i, out a) != 0) break;   // IDXGIFactory1::EnumAdapters1
            try {
              Marshal.Copy(new byte[320], 0, desc, 320);
              if (Slot<FnDesc>(a, 10)(a, desc) != 0) continue;   // IDXGIAdapter1::GetDesc1 (DXGI_ADAPTER_DESC1)
              string name = Marshal.PtrToStringUni(desc) ?? "";
              int ven = Marshal.ReadInt32(desc, 256), dev = Marshal.ReadInt32(desc, 260), flags = Marshal.ReadInt32(desc, 304);
              long vram = Marshal.ReadInt64(desc, 272), shared = Marshal.ReadInt64(desc, 288);
              if ((flags & 2) != 0) continue;   // (DXGI_ADAPTER_FLAG_SOFTWARE: el de Microsoft, sin gráfica)
              if (!first) sb.Append(','); first = false;
              sb.Append("{\"name\":\"").Append(Perf.Esc(name.Trim())).Append("\",\"ven\":").Append(ven).Append(",\"dev\":").Append(dev)
                .Append(",\"vramMB\":").Append(vram / 1048576).Append(",\"sharedMB\":").Append(shared / 1048576).Append('}');
            } finally { Slot<FnRelease>(a, 2)(a); }
          }
        } finally { Marshal.FreeHGlobal(desc); }
      }
    } catch { }
    finally { if (f != IntPtr.Zero) try { Slot<FnRelease>(f, 2)(f); } catch { } }
    sb.Append(']').Append(CpuJson()).Append('}');
    Console.Out.WriteLine(sb.ToString()); Console.Out.Flush();
    return 0;
  }
}

static class NvProf {
  [DllImport("nvapi64.dll", EntryPoint = "nvapi_QueryInterface", CallingConvention = CallingConvention.Cdecl)] static extern IntPtr Q(uint id);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnVoid();
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnOutHandle(out IntPtr h);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnHandle(IntPtr h);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnFindApp(IntPtr s, IntPtr name, out IntPtr prof, IntPtr app);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnFindProfile(IntPtr s, IntPtr name, out IntPtr prof);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnCreateProfile(IntPtr s, IntPtr info, out IntPtr prof);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnProfInfo(IntPtr s, IntPtr prof, IntPtr info);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnProf(IntPtr s, IntPtr prof);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnCreateApp(IntPtr s, IntPtr prof, IntPtr app);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnDelApp(IntPtr s, IntPtr prof, IntPtr appName);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnGetSetting(IntPtr s, IntPtr prof, uint id, IntPtr setting);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnGetSettingEx(IntPtr s, IntPtr prof, uint id, IntPtr setting, IntPtr x);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnSetSetting(IntPtr s, IntPtr prof, IntPtr setting);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnSetSettingEx(IntPtr s, IntPtr prof, IntPtr setting, uint a, uint b);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnDelSetting(IntPtr s, IntPtr prof, uint id);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnEnumIds([In, Out] uint[] ids, ref uint max);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnEnumGpus([Out] IntPtr[] h, out int n);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnGpuBytes(IntPtr g, [In, Out] byte[] b);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnGpuU32(IntPtr g, out uint v);
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnDriver(out uint v, [In, Out] byte[] b);

  const uint IdInitialize = 0x0150E828, IdCreateSession = 0x0694D52E, IdDestroySession = 0xDAD9CFF8, IdLoadSettings = 0x375DBD6B,
             IdSaveSettings = 0xFCBC7E14, IdCreateProfile = 0xCC176068, IdDeleteProfile = 0x17093206, IdGetProfileInfo = 0x61CD6FD6,
             IdFindProfileByName = 0x7E4A9A0B, IdCreateApplication = 0x4347A9DE, IdFindApplicationByName = 0xEEE566B2, IdDeleteApplication = 0x2C694BC6,
             IdSetSetting = 0x577DD202, IdGetSetting = 0x73BF8338, IdDeleteProfileSetting = 0xE4A26362, IdEnumAvailableSettingIds = 0xF020614A,
             IdSetSettingEx = 0x8A2CF5F5, IdGetSettingEx = 0xEA99498D, IdDeleteProfileSettingEx = 0xD20D29DF,
             IdEnumPhysicalGPUs = 0xE5AC921F, IdGetFullName = 0xCEEE8E9F, IdGetArchInfo = 0xD8265D24, IdGetFrameBuffer = 0x46FBEB03,
             IdGetDriverAndBranch = 0x2926AAAD;
  const int NvOk = 0, NvSettingNotFound = -160, NvProfileNotFound = -163, NvExeNotFound = -166;
  // NVDRS_SETTING_V1 / NVDRS_PROFILE_V1 / NVDRS_APPLICATION_V1 (nvapi.h) y sus campos
  const int StringBytes = 4096, SettingSize = 12320, SetIdOff = 4100, SetTypeOff = 4104, SetLocOff = 4108, SetIsPreOff = 4112, SetCurOff = 8220,
            ProfileSize = 4116, ProfGpuOff = 4100, ProfPreOff = 4104, AppSize = 12296, AppNameOff = 8, AppFriendlyOff = 4104;
  // (el nombre de los perfiles que crea Playnido: solo esos se borran enteros)
  public const string OwnPrefix = "Playnido · ";

  static T F<T>(uint id) where T : class { IntPtr p = Q(id); return p == IntPtr.Zero ? null : Marshal.GetDelegateForFunctionPointer(p, typeof(T)) as T; }
  static T Must<T>(uint id) where T : class { T f = F<T>(id); if (f == null) throw new InvalidOperationException("NVAPI sin la función 0x" + id.ToString("X8")); return f; }

  public static int Run(string[] a) {
    string op = a.Length > 1 ? a[1] : "caps";
    string res;
    try { Console.OutputEncoding = new UTF8Encoding(false); } catch { }   // (el nombre del perfil, con «·», tiene que llegar tal cual a Playnido)
    try {
      bool nv;
      try { nv = Must<FnVoid>(IdInitialize)() == NvOk; } catch { nv = false; }   // (sin nvapi64.dll: no es NVIDIA)
      if (!nv) res = "{\"ok\":false,\"nv\":false}";
      else if (op == "caps") res = Caps();
      else {
        if (a.Length < 3) throw new ArgumentException("falta el archivo");
        var ser = new JavaScriptSerializer { MaxJsonLength = 8 << 20 };
        var inp = ser.DeserializeObject(File.ReadAllText(a[2], Encoding.UTF8)) as Dictionary<string, object>;
        if (inp == null) throw new ArgumentException("JSON no válido");
        res = op == "apply" ? Apply(inp) : op == "restore" ? Restore(inp) : op == "read" ? Read(inp) : "{\"ok\":false,\"err\":\"orden desconocida\"}";
      }
    } catch (Exception e) { res = "{\"ok\":false,\"err\":\"" + Perf.Esc(e.GetType().Name + ": " + e.Message) + "\"}"; }
    Console.Out.WriteLine(res); Console.Out.Flush();
    return res.StartsWith("{\"ok\":true") ? 0 : 1;
  }

  // ---------- lo que tiene este PC: driver, gráficas y qué ajustes de los de FPS objetivo conoce el driver ----------
  static readonly uint[] Known = { 0x10E41E01, 0x10E41DF3, 0x10AFB768, 0x10E41DF5, 0x10E41E03, 0x10E41DF1, 0x104D6667, 0x10308298, 0x10CF4125, 0x10562D0F, 0x10835002 };
  static string Caps() {
    var sb = new StringBuilder("{\"ok\":true,\"nv\":true");
    uint ver = 0; byte[] br = new byte[64];
    try { if (Must<FnDriver>(IdGetDriverAndBranch)(out ver, br) != NvOk) ver = 0; } catch { }
    sb.Append(",\"driver\":").Append(ver).Append(",\"branch\":\"").Append(Perf.Esc(Ansi(br))).Append("\"");
    sb.Append(",\"gpus\":[");
    try {
      var h = new IntPtr[64]; int n;
      if (Must<FnEnumGpus>(IdEnumPhysicalGPUs)(h, out n) == NvOk)
        for (int i = 0; i < n && i < 64; i++) {
          byte[] nm = new byte[64]; byte[] ai = new byte[16]; uint fb = 0;
          BitConverter.GetBytes(16u | (2u << 16)).CopyTo(ai, 0);
          var fn = F<FnGpuBytes>(IdGetFullName); if (fn != null) fn(h[i], nm);
          var fa = F<FnGpuBytes>(IdGetArchInfo); int arch = 0; if (fa != null && fa(h[i], ai) == NvOk) arch = BitConverter.ToInt32(ai, 4);
          var ff = F<FnGpuU32>(IdGetFrameBuffer); if (ff == null || ff(h[i], out fb) != NvOk) fb = 0;
          if (i > 0) sb.Append(',');
          sb.Append("{\"name\":\"").Append(Perf.Esc(Ansi(nm))).Append("\",\"arch\":").Append(arch).Append(",\"vramMB\":").Append(fb / 1024).Append('}');
        }
    } catch { }
    sb.Append("],\"settings\":[");
    try {
      uint[] ids = new uint[16384]; uint max = (uint)ids.Length;
      var have = new HashSet<uint>();
      if (Must<FnEnumIds>(IdEnumAvailableSettingIds)(ids, ref max) == NvOk) for (int i = 0; i < max && i < ids.Length; i++) have.Add(ids[i]);
      bool first = true;
      foreach (uint id in Known) if (have.Contains(id)) { if (!first) sb.Append(','); first = false; sb.Append(id); }
    } catch { }
    sb.Append("],\"ex\":").Append(Q(IdSetSettingEx) != IntPtr.Zero && Q(IdGetSettingEx) != IntPtr.Zero && Q(IdDeleteProfileSettingEx) != IntPtr.Zero ? "true" : "false");
    sb.Append('}');
    return sb.ToString();
  }

  // ---------- una sesión de DRS ----------
  sealed class S : IDisposable {
    public IntPtr H; readonly List<IntPtr> mem = new List<IntPtr>();
    public S() {
      if (Must<FnOutHandle>(IdCreateSession)(out H) != NvOk) throw new InvalidOperationException("CreateSession");
      int rc = Must<FnHandle>(IdLoadSettings)(H);
      if (rc != NvOk) throw new InvalidOperationException("LoadSettings " + rc);
    }
    public IntPtr Alloc(int size) {
      IntPtr p = Marshal.AllocHGlobal(size); mem.Add(p);
      Marshal.Copy(new byte[size], 0, p, size);
      Marshal.WriteInt32(p, 0, size | (1 << 16));
      return p;
    }
    public IntPtr Str(string s) {
      IntPtr p = Marshal.AllocHGlobal(StringBytes); mem.Add(p);
      Marshal.Copy(new byte[StringBytes], 0, p, StringBytes);
      WriteStr(p, 0, s);
      return p;
    }
    public void Dispose() {
      if (H != IntPtr.Zero) { try { Must<FnHandle>(IdDestroySession)(H); } catch { } H = IntPtr.Zero; }
      foreach (IntPtr p in mem) Marshal.FreeHGlobal(p);
      mem.Clear();
    }
  }
  static void WriteStr(IntPtr block, int off, string s) {
    if (s.Length > 2000) s = s.Substring(0, 2000);
    byte[] b = Encoding.Unicode.GetBytes(s);
    Marshal.Copy(b, 0, new IntPtr(block.ToInt64() + off), b.Length);
  }
  static string ReadStr(IntPtr block, int off) { return Marshal.PtrToStringUni(new IntPtr(block.ToInt64() + off)) ?? ""; }
  static string Ansi(byte[] b) { int n = Array.IndexOf(b, (byte)0); return Encoding.ASCII.GetString(b, 0, n < 0 ? b.Length : n).Trim(); }

  // El perfil de un .exe (IntPtr.Zero si no está en ninguno) y el nombre con el que está en él
  static IntPtr ProfileOf(S s, string exe, out int rc) { string m; return ProfileOf(s, exe, out rc, out m); }
  static IntPtr ProfileOf(S s, string exe, out int rc, out string matched) {
    IntPtr prof, app = s.Alloc(AppSize);
    rc = Must<FnFindApp>(IdFindApplicationByName)(s.H, s.Str(exe), out prof, app);
    matched = rc == NvOk ? ReadStr(app, AppNameOff) : null;
    return rc == NvOk ? prof : IntPtr.Zero;
  }
  // Nombres de .exe que llevan muchos juegos: el driver tiene perfiles de serie que los cogen TODOS («Game.exe», «Launcher.exe»...).
  // Ahí no se toca nada: el juego va al perfil de Playnido con su carpeta («mijuego/game.exe»), que es más concreto y gana
  static readonly string[] GenericNames = { "game.exe", "launcher.exe", "start.exe", "play.exe", "client.exe", "main.exe", "app.exe", "run.exe",
    "game64.exe", "game_x64.exe", "gameclient.exe", "win64.exe", "x64.exe", "bin.exe", "application.exe", "program.exe", "engine.exe",
    "player.exe", "runtime.exe", "default.exe", "release.exe", "shipping.exe", "nw.exe", "electron.exe", "java.exe", "javaw.exe", "python.exe" };
  static bool Generic(string exe) {
    string n = exe.Replace('\\', '/'); n = n.Substring(n.LastIndexOf('/') + 1).ToLowerInvariant();
    return Array.IndexOf(GenericNames, n) >= 0 || n.Length <= 7;
  }
  static string ProfileName(S s, IntPtr prof, out bool predefined) {
    IntPtr info = s.Alloc(ProfileSize);
    predefined = false;
    if (Must<FnProfInfo>(IdGetProfileInfo)(s.H, prof, info) != NvOk) return null;
    predefined = Marshal.ReadInt32(info, ProfPreOff) != 0;
    return ReadStr(info, 4);
  }
  static IntPtr FindProfile(S s, string name) {
    IntPtr prof;
    int rc = Must<FnFindProfile>(IdFindProfileByName)(s.H, s.Str(name), out prof);
    return rc == NvOk ? prof : IntPtr.Zero;
  }

  // Un ajuste tal como lo ve el perfil: rc (0 = hay valor, propio o heredado), valor, dónde está (0 este perfil, 1 global, 2 base,
  // 3 de serie) y si es el de serie del perfil (predefinido)
  struct Cur { public int rc; public uint v; public int loc; public bool pre; }
  static Cur Get(S s, IntPtr prof, uint id, bool ex) {
    IntPtr st = s.Alloc(SettingSize);
    int rc = Must<FnGetSetting>(IdGetSetting)(s.H, prof, id, st);
    if (rc == NvSettingNotFound && ex) {
      var gx = F<FnGetSettingEx>(IdGetSettingEx);
      if (gx != null) { st = s.Alloc(SettingSize); rc = gx(s.H, prof, id, st, s.Alloc(64)); }
    }
    var c = new Cur { rc = rc };
    if (rc == NvOk) { c.v = (uint)Marshal.ReadInt32(st, SetCurOff); c.loc = Marshal.ReadInt32(st, SetLocOff); c.pre = Marshal.ReadInt32(st, SetIsPreOff) != 0; }
    return c;
  }
  static int Set(S s, IntPtr prof, uint id, uint v, bool ex) {
    IntPtr w = s.Alloc(SettingSize);
    Marshal.WriteInt32(w, SetIdOff, unchecked((int)id));
    Marshal.WriteInt32(w, SetTypeOff, 0);   // NVDRS_DWORD_TYPE
    Marshal.WriteInt32(w, SetCurOff, unchecked((int)v));
    int rc = ex ? NvSettingNotFound : Must<FnSetSetting>(IdSetSetting)(s.H, prof, w);
    // (los ocultos: el SetSetting público los rechaza como si no existieran; van con el de la app de NVIDIA)
    if (rc == NvSettingNotFound) { var sx = F<FnSetSettingEx>(IdSetSettingEx); if (sx != null) rc = sx(s.H, prof, w, 0, 0); }
    return rc;
  }
  static int Del(S s, IntPtr prof, uint id, bool ex) {
    int rc = ex ? NvSettingNotFound : Must<FnDelSetting>(IdDeleteProfileSetting)(s.H, prof, id);
    if (rc == NvSettingNotFound && ex) { var dx = F<FnDelSetting>(IdDeleteProfileSettingEx); if (dx != null) rc = dx(s.H, prof, id); }
    return rc;
  }
  static uint U(object o) { if (o is int) return unchecked((uint)(int)o); if (o is long) return unchecked((uint)(long)o); if (o is decimal) return (uint)(decimal)o; if (o is double) return (uint)(double)o; return Convert.ToUInt32(o, CultureInfo.InvariantCulture); }
  static bool B(Dictionary<string, object> d, string k) { object o; return d.TryGetValue(k, out o) && o is bool && (bool)o; }
  static string Str(Dictionary<string, object> d, string k) { object o; return d.TryGetValue(k, out o) && o != null ? o.ToString() : null; }
  static object[] Arr(Dictionary<string, object> d, string k) { object o; return d.TryGetValue(k, out o) ? o as object[] : null; }
  static string Q2(string s) { return "\"" + Perf.Esc(s ?? "") + "\""; }

  sealed class Prof { public IntPtr H; public string Name; public bool Own, Created, Predef; public List<string> Apps = new List<string>(); public List<string> Exes = new List<string>(); }

  // El nombre con el que va un .exe en el perfil de Playnido: con su carpeta («win64/juego.exe»), como los perfiles de serie del driver
  // con nombres que se repiten (game.exe, launcher.exe): así no se lo lleva otro programa que se llame igual
  static string AppName(string exe) {
    string p = exe.Replace('\\', '/').TrimEnd('/');
    int i = p.LastIndexOf('/'); if (i < 0) return p.ToLowerInvariant();
    int j = p.LastIndexOf('/', i - 1);
    string dir = p.Substring(j + 1, i - j - 1);
    return ((dir.Length > 0 && dir.IndexOf(':') < 0 ? dir + "/" : "") + p.Substring(i + 1)).ToLowerInvariant();
  }
  static List<string> Exes(Dictionary<string, object> inp) {
    var l = new List<string>();
    foreach (object o in Arr(inp, "exes") ?? new object[0]) {
      string e = (o ?? "").ToString().Trim();
      if (e.Length > 4 && e.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) && !l.Exists(x => string.Equals(x, e, StringComparison.OrdinalIgnoreCase))) l.Add(e);
    }
    return l;
  }

  // ---------- poner: {profile, title, exes:[rutas completas o nombres], set:[{id, v, ex}]} ----------
  // (con la ruta completa, el driver dice qué perfil usará de verdad ese .exe, también los de serie que van con carpeta)
  static string Apply(Dictionary<string, object> inp) {
    string own = Str(inp, "profile"); if (string.IsNullOrEmpty(own) || !own.StartsWith(OwnPrefix)) throw new ArgumentException("perfil propio sin el prefijo");
    var exes = Exes(inp);
    if (exes.Count == 0) throw new ArgumentException("sin .exe");
    var want = new List<object[]>();   // [id, valor, ex]
    foreach (object o in Arr(inp, "set") ?? new object[0]) { var d = o as Dictionary<string, object>; if (d == null) continue; want.Add(new object[] { U(d["id"]), U(d["v"]), B(d, "ex") }); }
    var errs = new List<string>();
    var profs = new List<Prof>();
    using (var s = new S()) {
      Prof mine = null;
      var shared = new List<string>();
      foreach (string exe in exes) {
        string matched; int rc; IntPtr p = ProfileOf(s, exe, out rc, out matched);
        // (el .exe cae en un perfil de serie de un nombre que llevan muchos juegos, sin carpeta: no se toca ese perfil)
        if (rc == NvOk && matched != null && matched.IndexOf('/') < 0 && Generic(exe)) {
          bool pre0; string pn = ProfileName(s, p, out pre0);
          if (pn == null || !pn.StartsWith(OwnPrefix)) { shared.Add(exe); rc = NvExeNotFound; }
        }
        if (rc == NvOk) {
          bool pre; string name = ProfileName(s, p, out pre);
          if (name == null) { errs.Add(exe + ": GetProfileInfo"); continue; }
          Prof pr = profs.Find(x => x.Name == name);
          if (pr == null) { pr = new Prof { H = p, Name = name, Own = name.StartsWith(OwnPrefix), Predef = pre }; profs.Add(pr); }
          pr.Exes.Add(exe);
          if (pr.Own && name == own) mine = pr;
        } else if (rc == NvExeNotFound) {
          // (en ningún perfil: al de Playnido de este juego, creado si hace falta)
          if (mine == null) {
            IntPtr mp = FindProfile(s, own);
            bool created = false;
            if (mp == IntPtr.Zero) {
              IntPtr info = s.Alloc(ProfileSize);
              WriteStr(info, 4, own);
              Marshal.WriteInt32(info, ProfGpuOff, 3);   // (GeForce y Quadro / RTX profesionales)
              int crc = Must<FnCreateProfile>(IdCreateProfile)(s.H, info, out mp);
              if (crc != NvOk) { errs.Add("CreateProfile " + crc); continue; }
              created = true;
            }
            mine = new Prof { H = mp, Name = own, Own = true, Created = created };
            profs.Add(mine);
          }
          string an = AppName(exe);
          if (mine.Apps.Contains(an)) { mine.Exes.Add(exe); continue; }
          IntPtr app = s.Alloc(AppSize);
          WriteStr(app, AppNameOff, an);
          string title = Str(inp, "title"); if (!string.IsNullOrEmpty(title)) WriteStr(app, AppFriendlyOff, title);
          int arc = Must<FnCreateApp>(IdCreateApplication)(s.H, mine.H, app);
          if (arc != NvOk) { errs.Add(an + ": CreateApplication " + arc); continue; }
          mine.Apps.Add(an); mine.Exes.Add(exe);
        } else errs.Add(exe + ": FindApplicationByName " + rc);
      }
      // (los de nombre repetido: el driver tiene que coger ya el perfil de Playnido; si sigue cogiendo el de serie, ese .exe se queda sin
      // ajustes antes que tocar un perfil que usan otros programas)
      foreach (string exe in shared) {
        int rc2; IntPtr p2 = ProfileOf(s, exe, out rc2);
        bool pre2; string n2 = rc2 == NvOk ? ProfileName(s, p2, out pre2) : null;
        if (n2 == own) continue;
        string an = AppName(exe);
        var del = F<FnDelApp>(IdDeleteApplication);
        if (mine != null && mine.Apps.Contains(an) && del != null && del(s.H, mine.H, s.Str(an)) == NvOk) { mine.Apps.Remove(an); mine.Exes.Remove(exe); }
        errs.Add(exe + ": nombre compartido con «" + (n2 ?? "?") + "», sin ajustes");
      }
      if (mine != null && mine.Created && mine.Apps.Count == 0) {
        // (al final no ha hecho falta: fuera el perfil vacío)
        if (Must<FnProf>(IdDeleteProfile)(s.H, mine.H) == NvOk) profs.Remove(mine);
      }
      bool changed = profs.Exists(p => p.Apps.Count > 0 || p.Created);
      var outp = new StringBuilder("{\"ok\":true,\"profiles\":[");
      bool firstP = true;
      foreach (Prof p in profs) {
        var set = new StringBuilder(); var keep = new StringBuilder();
        foreach (object[] w in want) {
          uint id = (uint)w[0], v = (uint)w[1]; bool ex = (bool)w[2];
          Cur c = Get(s, p.H, id, ex);
          bool here = c.rc == NvOk && c.loc == 0;
          if (here && c.v == v) continue;   // (ya está así: nada que hacer ni que deshacer)
          // (un valor del usuario en un perfil que no es de Playnido -la app de NVIDIA, el panel, Profile Inspector-: se respeta)
          if (here && !c.pre && !p.Own) { if (keep.Length > 0) keep.Append(','); keep.Append("{\"id\":").Append(id).Append(",\"cur\":").Append(c.v).Append('}'); continue; }
          int rc = Set(s, p.H, id, v, ex);
          if (rc != NvOk) { errs.Add(p.Name + " 0x" + id.ToString("X8") + ": " + rc); continue; }
          changed = true;
          if (set.Length > 0) set.Append(',');
          set.Append("{\"id\":").Append(id).Append(",\"v\":").Append(v).Append(",\"ex\":").Append(ex ? "true" : "false");
          if (c.rc == NvOk) set.Append(",\"prev\":").Append(c.v).Append(",\"prevLoc\":").Append(c.loc).Append(",\"prevPre\":").Append(c.pre ? "true" : "false");
          set.Append('}');
        }
        if (!firstP) outp.Append(','); firstP = false;
        outp.Append("{\"name\":").Append(Q2(p.Name)).Append(",\"own\":").Append(p.Own ? "true" : "false").Append(",\"created\":").Append(p.Created ? "true" : "false")
            .Append(",\"predef\":").Append(p.Predef ? "true" : "false").Append(",\"exes\":[").Append(string.Join(",", p.Exes.ConvertAll(Q2).ToArray())).Append("]")
            .Append(",\"apps\":[").Append(string.Join(",", p.Apps.ConvertAll(Q2).ToArray())).Append("],\"set\":[").Append(set).Append("],\"keep\":[").Append(keep).Append("]}");
      }
      outp.Append(']');
      int save = changed ? Must<FnHandle>(IdSaveSettings)(s.H) : NvOk;
      if (save != NvOk) return "{\"ok\":false,\"err\":\"SaveSettings " + save + "\",\"noadmin\":" + (save == -137 ? "true" : "false") + "}";
      outp.Append(",\"saved\":").Append(changed ? "true" : "false");
      if (errs.Count > 0) outp.Append(",\"errors\":[").Append(string.Join(",", errs.ConvertAll(Q2).ToArray())).Append(']');
      outp.Append('}');
      return outp.ToString();
    }
  }

  // ---------- quitar: lo que devolvió «apply» ({profiles:[...]}) ----------
  static string Restore(Dictionary<string, object> inp) {
    var errs = new List<string>(); int undone = 0, left = 0, gone = 0;
    bool changed = false;
    using (var s = new S()) {
      foreach (object o in Arr(inp, "profiles") ?? new object[0]) {
        var p = o as Dictionary<string, object>; if (p == null) continue;
        string name = Str(p, "name"); if (string.IsNullOrEmpty(name)) continue;
        IntPtr h = FindProfile(s, name);
        if (h == IntPtr.Zero) { gone++; continue; }
        if (B(p, "own") && name.StartsWith(OwnPrefix)) {
          // (el perfil de Playnido de este juego: fuera entero, con sus .exe)
          int rc = Must<FnProf>(IdDeleteProfile)(s.H, h);
          if (rc == NvOk) { changed = true; undone++; } else errs.Add(name + ": DeleteProfile " + rc);
          continue;
        }
        foreach (object so in Arr(p, "set") ?? new object[0]) {
          var d = so as Dictionary<string, object>; if (d == null) continue;
          uint id = U(d["id"]), v = U(d["v"]); bool ex = B(d, "ex");
          Cur c = Get(s, h, id, ex);
          // (solo si sigue como lo dejó Playnido: si el usuario lo ha cambiado después, es suyo)
          if (c.rc != NvOk || c.loc != 0 || c.v != v) { left++; continue; }
          int rc = Del(s, h, id, ex);
          if (rc == NvOk || rc == NvSettingNotFound) { changed = true; undone++; } else errs.Add(name + " 0x" + id.ToString("X8") + ": " + rc);
        }
      }
      int save = changed ? Must<FnHandle>(IdSaveSettings)(s.H) : NvOk;
      if (save != NvOk) return "{\"ok\":false,\"err\":\"SaveSettings " + save + "\"}";
      var sb = new StringBuilder("{\"ok\":true,\"undone\":").Append(undone).Append(",\"left\":").Append(left).Append(",\"gone\":").Append(gone);
      if (errs.Count > 0) sb.Append(",\"errors\":[").Append(string.Join(",", errs.ConvertAll(Q2).ToArray())).Append(']');
      return sb.Append('}').ToString();
    }
  }

  // ---------- mirar (sin cambiar nada): {exes:[..], ids:[{id, ex}]} → el perfil de cada .exe y los valores ----------
  static string Read(Dictionary<string, object> inp) {
    var sb = new StringBuilder("{\"ok\":true,\"exes\":[");
    using (var s = new S()) {
      bool first = true;
      foreach (string exe in Exes(inp)) {
        if (!first) sb.Append(','); first = false;
        int rc; IntPtr p = ProfileOf(s, exe, out rc);
        sb.Append("{\"exe\":").Append(Q2(exe));
        if (rc != NvOk) { sb.Append(",\"rc\":").Append(rc).Append('}'); continue; }
        bool pre; string name = ProfileName(s, p, out pre);
        sb.Append(",\"profile\":").Append(Q2(name)).Append(",\"predef\":").Append(pre ? "true" : "false").Append(",\"vals\":[");
        bool f2 = true;
        foreach (object io in Arr(inp, "ids") ?? new object[0]) {
          var d = io as Dictionary<string, object>; if (d == null) continue;
          uint id = U(d["id"]); Cur c = Get(s, p, id, B(d, "ex"));
          if (!f2) sb.Append(','); f2 = false;
          sb.Append("{\"id\":").Append(id).Append(",\"rc\":").Append(c.rc);
          if (c.rc == NvOk) sb.Append(",\"v\":").Append(c.v).Append(",\"loc\":").Append(c.loc).Append(",\"pre\":").Append(c.pre ? "true" : "false");
          sb.Append('}');
        }
        sb.Append("]}");
      }
    }
    return sb.Append("]}").ToString();
  }
}
