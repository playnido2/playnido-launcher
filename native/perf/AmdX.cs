// AMD con ADLX (amdadlx64.dll, la que trae el driver de AMD): Radeon Chill, Frame Rate Target Control (FRTC), AMD Fluid Motion Frames
// (AFMF), Anti-Lag y Boost, sin el SDK: se carga la DLL, se inicia ADLX y se llama a cada método por la tabla de funciones (vtable) de su
// interfaz.
// (12-12-2026, el usuario, desde su otro PC, con gráfica AMD: «siguen sin caparse los FPS a los puestos como objetivo»; «sigues sin
// ponerles FG a todos») El límite de AMD iba solo por el FRTC de ADL (ADL2_FPS_*, AdlLim en Perf.cs): una API de los tiempos de Windows 7
// («FPS Global Settings», en el grupo de PowerPlay de la documentación de ADL) que AMD ya no explica para las Radeon de ahora; y el FRTC,
// según AMD, solo vale «in full-screen applications»: en ventana sin bordes -como van casi todos los juegos de hoy- no limita. Con ADLX:
//  - el límite, con Radeon Chill y su mínimo = su máximo (vale también sin bordes y, según AMD, con AFMF 2: «AFMF 2 now supports Radeon
//    Chill, providing a low latency FPS capping option»); sin Chill, el FRTC de ADLX; sin ADLX (driver viejo), el de ADL de antes (AdlLim);
//  - AFMF, encendida o apagada. Es de todo el PC (ADLX: «AMD Fluid Motion Frames settings are global for all the supported GPUs»), como en
//    AMD Software.
// Chill no va a la vez que Anti-Lag ni Boost: al encenderla, el driver los apaga (ADLX, I3DSettings.h). Por eso lo de antes se lee entero
// (el «estado»: Chill, sus FPS, FRTC, Anti-Lag y Boost) y se devuelve tal cual al quitar el límite.
// Los índices de cada vtable son los de las cabeceras C oficiales de ADLX (github.com/GPUOpen-LibrariesAndSDKs/ADLX, SDK/Include, la v2.0:
// ADLXVersion.h 2.0.0.125, commit 58f816d del 09-12-2026), las estructuras «…Vtbl» de ADLXDefines.h, ICollections.h, ISystem.h,
// I3DSettings.h e I3DSettings1.h, comprobados también con las clases de C++ de esas cabeceras y con los ejemplos en C (Samples/C/3DGraphics:
// AFMF, Chill). ADLX no cambia nunca una interfaz que ya existe (lo nuevo va en otra: IADLX3DSettingsServices1, 2, 3…), así que valen con
// cualquier driver que tenga esa interfaz. Un índice mal puesto llamaría a otra función: todo esto va en un proceso aparte («--amd …» o
// «--lim amd …»), con un tiempo máximo, y Playnido y el contador siguen aunque falle.
// Órdenes: «perf.exe --amd caps2» (una línea JSON con lo que hay), «--amd afmf 1|0» ({"ok","was","now"}), «--amd get», «--amd lim <n>
// [estado]» (pruebas); y las de «--lim amd caps|caps2|get|set <n> [estado]» (Lim.Child en Perf.cs).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.ExceptionServices;
using System.Runtime.InteropServices;
using System.Security;
using System.Text;
using System.Threading;
using Microsoft.Win32;

static class AmdX {
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr LoadLibraryExW(string n, IntPtr f, uint flags);
  [DllImport("kernel32.dll", CharSet = CharSet.Ansi)] static extern IntPtr GetProcAddress(IntPtr m, string n);
  const uint LOAD_WITH_ALTERED_SEARCH_PATH = 0x8;

  // ---- las funciones que exporta la DLL (ADLX.h, ADLX_CDECL_CALL) ----
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnFullVer(out ulong v);                         // ADLXQueryFullVersion
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnVer(out IntPtr s);                            // ADLXQueryVersion
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnInit(ulong ver, out IntPtr sys);              // ADLXInitialize(WithIncompatibleDriver)
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnInit2(ulong ver, out IntPtr sys, out IntPtr map);   // ADLXInitialize2 (las nuevas)
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)] delegate int FnTerm();                                       // ADLXTerminate
  // ---- los métodos de las interfaces (ADLX_STD_CALL: en 64 bits, la convención de siempre). El primer parámetro, el objeto (pThis) ----
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int MRelease(IntPtr self);   // (adlx_long: 32 bits en Windows)
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int MQI(IntPtr self, [MarshalAs(UnmanagedType.LPWStr)] string iid, out IntPtr p);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int MOutPtr(IntPtr self, out IntPtr p);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int MGpuOutPtr(IntPtr self, IntPtr gpu, out IntPtr p);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate uint MUint(IntPtr self);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int MAt(IntPtr self, uint i, out IntPtr p);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int MOutBool(IntPtr self, out byte b);   // (adlx_bool: 1 byte -bool en C++, uint8 en C-)
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int MInBool(IntPtr self, byte b);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int MOutInt(IntPtr self, out int v);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int MInInt(IntPtr self, int v);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int MOutUint(IntPtr self, out uint v);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int MOutRange(IntPtr self, out IntRange r);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int MOutStr(IntPtr self, out IntPtr s);
  [StructLayout(LayoutKind.Sequential)] struct IntRange { public int min, max, step; }   // ADLX_IntRange (ADLXStructures.h: minValue, maxValue, step)

  // ---- los índices de las vtables (ver arriba: ADLX v2.0, SDK/Include) ----
  // IADLXInterface (ADLXDefines.h, IADLXInterfaceVtbl): 0 Acquire, 1 Release, 2 QueryInterface. Todas las de abajo, salvo IADLXSystem,
  // heredan de ella y empiezan igual
  const int IF_Release = 1, IF_QueryInterface = 2;
  // IADLXSystem (ISystem.h, IADLXSystemVtbl; NO hereda de IADLXInterface: no se libera): 0 GetHybridGraphicsType, 1 GetGPUs,
  // 2 QueryInterface, 3 GetDisplaysServices, 4 GetDesktopsServices, 5 GetGPUsChangedHandling, 6 EnableLog, 7 Get3DSettingsServices, …
  const int SYS_GetGPUs = 1, SYS_Get3DSettingsServices = 7;
  // IADLXGPUList (ISystem.h, IADLXGPUListVtbl): 0-2 IADLXInterface; IADLXList (ICollections.h): 3 Size, 4 Empty, 5 Begin, 6 End, 7 At,
  // 8 Clear, 9 Remove_Back, 10 Add_Back; IADLXGPUList: 11 At_GPUList, 12 Add_Back_GPUList
  const int GL_Size = 3, GL_At = 11;
  // IADLXGPU (ISystem.h, IADLXGPUVtbl): 0-2 IADLXInterface, 3 VendorId, 4 ASICFamilyType, 5 Type, 6 IsExternal, 7 Name, 8 DriverPath,
  // 9 PNPString, 10 HasDesktops, 11 TotalVRAM, …
  const int GPU_VendorId = 3, GPU_Type = 5, GPU_Name = 7, GPU_TotalVRAM = 11;
  const int GPUTYPE_DISCRETE = 2;   // (ADLXDefines.h, ADLX_GPU_TYPE: 0 no se sabe, 1 integrada, 2 dedicada)
  // IADLX3DSettingsServices (I3DSettings.h, IADLX3DSettingsServicesVtbl): 0-2 IADLXInterface, 3 GetAntiLag, 4 GetChill, 5 GetBoost,
  // 6 GetImageSharpening, 7 GetEnhancedSync, 8 GetWaitForVerticalRefresh, 9 GetFrameRateTargetControl, 10 GetAntiAliasing,
  // 11 GetMorphologicalAntiAliasing, 12 GetAnisotropicFiltering, 13 GetTessellation, 14 GetRadeonSuperResolution, 15 GetResetShaderCache,
  // 16 Get3DSettingsChangedHandling. IADLX3DSettingsServices1 (I3DSettings1.h, IADLX3DSettingsServices1Vtbl): lo mismo y
  // 17 GetAMDFluidMotionFrames (se pide con QueryInterface(L"IADLX3DSettingsServices1"), como en Samples/C/3DGraphics/AFMF)
  const int S3D_GetAntiLag = 3, S3D_GetChill = 4, S3D_GetBoost = 5, S3D_GetFRTC = 9, S3D1_GetAFMF = 17;
  // IADLX3DChill (I3DSettings.h, IADLX3DChillVtbl): 3 IsSupported, 4 IsEnabled, 5 GetFPSRange, 6 GetMinFPS, 7 GetMaxFPS, 8 SetEnabled,
  // 9 SetMinFPS, 10 SetMaxFPS
  const int CH_IsSupported = 3, CH_IsEnabled = 4, CH_GetFPSRange = 5, CH_GetMinFPS = 6, CH_GetMaxFPS = 7, CH_SetEnabled = 8, CH_SetMinFPS = 9, CH_SetMaxFPS = 10;
  // IADLX3DFrameRateTargetControl (I3DSettings.h, IADLX3DFrameRateTargetControlVtbl): 3 IsSupported, 4 IsEnabled, 5 GetFPSRange, 6 GetFPS,
  // 7 SetEnabled, 8 SetFPS
  const int FR_IsSupported = 3, FR_IsEnabled = 4, FR_GetFPSRange = 5, FR_GetFPS = 6, FR_SetEnabled = 7, FR_SetFPS = 8;
  // IADLX3DAMDFluidMotionFrames (I3DSettings1.h, IADLX3DAMDFluidMotionFramesVtbl): 3 IsSupported, 4 IsEnabled, 5 SetEnabled
  const int AF_IsSupported = 3, AF_IsEnabled = 4, AF_SetEnabled = 5;
  // IADLX3DAntiLag (I3DSettings.h, IADLX3DAntiLagVtbl): 3 IsSupported, 4 IsEnabled, 5 SetEnabled
  const int AL_IsSupported = 3, AL_IsEnabled = 4, AL_SetEnabled = 5;
  // IADLX3DBoost (I3DSettings.h, IADLX3DBoostVtbl): 3 IsSupported, 4 IsEnabled, 5 GetResolutionRange, 6 GetResolution, 7 SetEnabled,
  // 8 SetResolution
  const int BO_IsSupported = 3, BO_IsEnabled = 4, BO_SetEnabled = 7;

  // ADLX_RESULT (ADLXDefines.h): 0 OK, 1 ALREADY_ENABLED, 2 ALREADY_INITIALIZED, 3 FAIL, 4 INVALID_ARGS, 5 BAD_VER, …, 12 NOT_SUPPORTED
  const int R_BAD_VER = 5;
  static bool Ok(int rc) { return rc == 0 || rc == 1 || rc == 2; }   // (ADLX_SUCCEEDED)
  static ulong MakeVer(ulong a, ulong b, ulong c, ulong d) { return (a << 48) | (b << 32) | (c << 16) | d; }   // (ADLX_MAKE_FULL_VER)
  static readonly ulong SdkVer = MakeVer(2, 0, 0, 125);   // (la de las cabeceras usadas: ADLXVersion.h)

  static T Fn<T>(IntPtr m, string name) where T : class { IntPtr p = GetProcAddress(m, name); return p == IntPtr.Zero ? null : Marshal.GetDelegateForFunctionPointer(p, typeof(T)) as T; }
  // El método idx de la vtable del objeto o
  static T M<T>(IntPtr o, int idx) where T : class {
    if (o == IntPtr.Zero) throw new InvalidOperationException("objeto nulo");
    IntPtr vt = Marshal.ReadIntPtr(o); if (vt == IntPtr.Zero) throw new InvalidOperationException("sin vtable");
    IntPtr f = Marshal.ReadIntPtr(vt, idx * IntPtr.Size); if (f == IntPtr.Zero) throw new InvalidOperationException("sin método " + idx);
    return Marshal.GetDelegateForFunctionPointer(f, typeof(T)) as T;
  }
  // (-1: no se sabe)
  static int B(IntPtr o, int idx) { if (o == IntPtr.Zero) return -1; byte b; return Ok(M<MOutBool>(o, idx)(o, out b)) ? (b != 0 ? 1 : 0) : -1; }
  static int I(IntPtr o, int idx) { if (o == IntPtr.Zero) return -1; int v; return Ok(M<MOutInt>(o, idx)(o, out v)) ? v : -1; }
  static IntRange Rg(IntPtr o, int idx) { IntRange r; if (o == IntPtr.Zero || !Ok(M<MOutRange>(o, idx)(o, out r))) r = new IntRange { min = -1, max = -1, step = 0 }; return r; }
  static int SetB(IntPtr o, int idx, bool v) { return M<MInBool>(o, idx)(o, (byte)(v ? 1 : 0)); }
  static int SetI(IntPtr o, int idx, int v) { return M<MInInt>(o, idx)(o, v); }
  static int Clamp(int n, IntRange r) { if (r.min > 0 && n < r.min) n = r.min; if (r.max > 0 && n > r.max) n = r.max; return n; }
  static string Str(IntPtr o, int idx) { try { IntPtr s; return Ok(M<MOutStr>(o, idx)(o, out s)) && s != IntPtr.Zero ? Marshal.PtrToStringAnsi(s) : null; } catch { return null; } }

  // ---------- la DLL: la de System32 (la pone el driver); si no está, la de la carpeta del driver de la Radeon ----------
  // (con la ruta entera: nunca una amdadlx64.dll que alguien deje junto a perf.exe)
  static IEnumerable<string> DriverDirs() {
    var l = new List<string>();
    try {
      using (var k = Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}")) {
        if (k != null) foreach (string s in k.GetSubKeyNames()) {
          try {
            using (var d = k.OpenSubKey(s)) {
              if (d == null || ((d.GetValue("MatchingDeviceId") as string) ?? "").IndexOf("ven_1002", StringComparison.OrdinalIgnoreCase) < 0) continue;
              var um = d.GetValue("UserModeDriverName") as string[];
              if (um != null) foreach (string f in um) { string dir = string.IsNullOrEmpty(f) ? null : Path.GetDirectoryName(f); if (!string.IsNullOrEmpty(dir) && !l.Contains(dir)) l.Add(dir); }
            }
          } catch { }
        }
      }
    } catch { }
    return l;
  }
  public static bool Present() {
    try {
      if (File.Exists(Path.Combine(Environment.SystemDirectory, "amdadlx64.dll"))) return true;
      foreach (string d in DriverDirs()) if (File.Exists(Path.Combine(d, "amdadlx64.dll"))) return true;
    } catch { }
    return false;
  }
  static IntPtr Load(out string where) {
    where = null;
    var dirs = new List<string> { Environment.SystemDirectory }; dirs.AddRange(DriverDirs());
    foreach (string d in dirs) {
      string p = Path.Combine(d, "amdadlx64.dll");
      if (!File.Exists(p)) continue;
      IntPtr m = LoadLibraryExW(p, IntPtr.Zero, LOAD_WITH_ALTERED_SEARCH_PATH);
      if (m != IntPtr.Zero) { where = d.Equals(Environment.SystemDirectory, StringComparison.OrdinalIgnoreCase) ? "system32" : "driver"; return m; }
    }
    return IntPtr.Zero;
  }

  // ---------- una sesión de ADLX: la gráfica AMD con la que se juega y sus ajustes ----------
  sealed class X : IDisposable {
    public IntPtr Sys, S3d, S3d1, Gpu, Chill, Frtc, Afmf, AntiLag, Boost;
    public bool ChillSup, FrtcSup, AfmfSup, AntiLagSup, BoostSup;
    public string Ver, How, Where, GpuName; public int GpuType = -1, Gpus; public uint GpuVram; public ulong Full;
    public FnTerm Term;
    readonly List<IntPtr> held = new List<IntPtr>();
    public IntPtr Hold(IntPtr p) { if (p != IntPtr.Zero) held.Add(p); return p; }
    [HandleProcessCorruptedStateExceptions, SecurityCritical]
    public void Dispose() {
      for (int i = held.Count - 1; i >= 0; i--) { try { M<MRelease>(held[i], IF_Release)(held[i]); } catch { } }
      held.Clear();
      if (Term != null) { try { Term(); } catch { } Term = null; }
    }
  }
  static string lastErr;
  static X Open() {
    lastErr = null;
    string where; IntPtr m = Load(out where);
    if (m == IntPtr.Zero) { lastErr = "nodll"; return null; }
    var fullVer = Fn<FnFullVer>(m, "ADLXQueryFullVersion"); var ver = Fn<FnVer>(m, "ADLXQueryVersion");
    var init2 = Fn<FnInit2>(m, "ADLXInitialize2"); var init2x = Fn<FnInit2>(m, "ADLXInitializeWithIncompatibleDriver2");
    var init = Fn<FnInit>(m, "ADLXInitialize"); var initx = Fn<FnInit>(m, "ADLXInitializeWithIncompatibleDriver");
    var term = Fn<FnTerm>(m, "ADLXTerminate");
    if ((init2 == null && init == null) || term == null) { lastErr = "noinit"; return null; }
    var x = new X { Where = where };
    try { ulong f; if (fullVer != null && Ok(fullVer(out f))) x.Full = f; } catch { }
    try { IntPtr s; if (ver != null && Ok(ver(out s)) && s != IntPtr.Zero) x.Ver = Marshal.PtrToStringAnsi(s); } catch { }
    // (la versión que se pide: la de la DLL, sin pasar de la de las cabeceras con que está hecho esto; si la DLL no la entiende, la 1.0)
    ulong want = x.Full != 0 && x.Full < SdkVer ? x.Full : SdkVer;
    IntPtr sys = IntPtr.Zero, map; int rc = -1;
    foreach (ulong v in new[] { want, MakeVer(1, 0, 0, 0) }) {
      sys = IntPtr.Zero;
      if (init2 != null) { rc = init2(v, out sys, out map); x.How = "init2"; } else { rc = init(v, out sys); x.How = "init"; }
      if ((Ok(rc) && sys != IntPtr.Zero) || rc != R_BAD_VER) break;
    }
    // (un driver que ADLX no da por compatible: con menos funciones, pero lo que haya, vale. ADLX lo explica así en su guía de compatibilidad)
    if (!(Ok(rc) && sys != IntPtr.Zero)) {
      int rc0 = rc; sys = IntPtr.Zero;
      if (init2x != null) { rc = init2x(want, out sys, out map); x.How = "incompat2"; }
      else if (initx != null) { rc = initx(want, out sys); x.How = "incompat"; }
      if (!(Ok(rc) && sys != IntPtr.Zero)) { lastErr = "init rc=" + rc0 + "/" + rc; return null; }
    }
    x.Sys = sys; x.Term = term;
    try {
      // la gráfica: la dedicada con más VRAM (en los PC con Ryzen 7000 / 9000 también está la integrada del procesador)
      IntPtr list;
      if (!Ok(M<MOutPtr>(sys, SYS_GetGPUs)(sys, out list)) || list == IntPtr.Zero) { lastErr = "nogpus"; x.Dispose(); return null; }
      x.Hold(list);
      uint n = M<MUint>(list, GL_Size)(list); x.Gpus = (int)n;
      for (uint i = 0; i < n && i < 16; i++) {
        IntPtr g; if (!Ok(M<MAt>(list, GL_At)(list, i, out g)) || g == IntPtr.Zero) continue;
        x.Hold(g);
        int t = -1; try { t = I(g, GPU_Type); } catch { }
        uint vr = 0; try { uint v; if (Ok(M<MOutUint>(g, GPU_TotalVRAM)(g, out v))) vr = v; } catch { }
        bool better = x.Gpu == IntPtr.Zero || (t == GPUTYPE_DISCRETE && x.GpuType != GPUTYPE_DISCRETE) || ((t == GPUTYPE_DISCRETE) == (x.GpuType == GPUTYPE_DISCRETE) && vr > x.GpuVram);
        if (better) { x.Gpu = g; x.GpuType = t; x.GpuVram = vr; x.GpuName = Str(g, GPU_Name); }
      }
      if (x.Gpu == IntPtr.Zero) { lastErr = "nogpu"; x.Dispose(); return null; }
      IntPtr s3d;
      if (!Ok(M<MOutPtr>(sys, SYS_Get3DSettingsServices)(sys, out s3d)) || s3d == IntPtr.Zero) { lastErr = "no3d"; x.Dispose(); return null; }
      x.S3d = x.Hold(s3d);
      IntPtr p;
      if (Ok(M<MGpuOutPtr>(s3d, S3D_GetChill)(s3d, x.Gpu, out p))) x.Chill = x.Hold(p);
      if (Ok(M<MGpuOutPtr>(s3d, S3D_GetFRTC)(s3d, x.Gpu, out p))) x.Frtc = x.Hold(p);
      if (Ok(M<MGpuOutPtr>(s3d, S3D_GetAntiLag)(s3d, x.Gpu, out p))) x.AntiLag = x.Hold(p);
      if (Ok(M<MGpuOutPtr>(s3d, S3D_GetBoost)(s3d, x.Gpu, out p))) x.Boost = x.Hold(p);
      // AFMF: en IADLX3DSettingsServices1 (drivers con ADLX 1.2 o posterior)
      IntPtr s1;
      if (Ok(M<MQI>(s3d, IF_QueryInterface)(s3d, "IADLX3DSettingsServices1", out s1)) && s1 != IntPtr.Zero) {
        x.S3d1 = x.Hold(s1);
        if (Ok(M<MOutPtr>(s1, S3D1_GetAFMF)(s1, out p))) x.Afmf = x.Hold(p);
      }
      x.ChillSup = B(x.Chill, CH_IsSupported) == 1;
      x.FrtcSup = B(x.Frtc, FR_IsSupported) == 1;
      x.AfmfSup = B(x.Afmf, AF_IsSupported) == 1;
      x.AntiLagSup = B(x.AntiLag, AL_IsSupported) == 1;
      x.BoostSup = B(x.Boost, BO_IsSupported) == 1;
      return x;
    } catch (Exception e) { lastErr = "open: " + e.Message; x.Dispose(); return null; }
  }

  // ---------- lo que hay puesto (el «estado»), para devolverlo luego ----------
  // En una palabra, sin espacios (va por la línea de órdenes): «c<0|1>:<mín>:<máx>_f<0|1>:<fps>_a<0|1>_b<0|1>», solo lo que la gráfica tiene
  // (c Chill, f FRTC, a Anti-Lag, b Boost); «x» si no tiene nada de eso
  sealed class State {
    public int c = -1, cmin = -1, cmax = -1, f = -1, ffps = -1, a = -1, b = -1;
    public string Token() {
      var l = new List<string>();
      if (c >= 0) l.Add("c" + c + ":" + cmin + ":" + cmax);
      if (f >= 0) l.Add("f" + f + ":" + ffps);
      if (a >= 0) l.Add("a" + a);
      if (b >= 0) l.Add("b" + b);
      return l.Count > 0 ? string.Join("_", l.ToArray()) : "x";
    }
    public static State Parse(string t) {
      var s = new State();
      foreach (string p in (t ?? "").Split('_')) {
        if (p.Length < 2) continue;
        string[] v = p.Substring(1).Split(':');
        Func<int, int> at = i => { int r; return i < v.Length && int.TryParse(v[i], out r) ? r : -1; };
        switch (p[0]) {
          case 'c': s.c = at(0); s.cmin = at(1); s.cmax = at(2); break;
          case 'f': s.f = at(0); s.ffps = at(1); break;
          case 'a': s.a = at(0); break;
          case 'b': s.b = at(0); break;
        }
      }
      return s;
    }
    // (el límite que hay: Chill con el mínimo = el máximo, o el FRTC; Chill con dos valores, su máximo)
    public int Limit() {
      int chill = c == 1 && cmax > 0 ? cmax : 0;
      int frtc = f == 1 && ffps > 0 ? ffps : 0;
      return chill > 0 && frtc > 0 ? Math.Min(chill, frtc) : Math.Max(chill, frtc);
    }
  }
  static State Read(X x) {
    var s = new State();
    if (x.ChillSup) { s.c = B(x.Chill, CH_IsEnabled); s.cmin = I(x.Chill, CH_GetMinFPS); s.cmax = I(x.Chill, CH_GetMaxFPS); }
    if (x.FrtcSup) { s.f = B(x.Frtc, FR_IsEnabled); s.ffps = I(x.Frtc, FR_GetFPS); }
    if (x.AntiLagSup) s.a = B(x.AntiLag, AL_IsEnabled);
    if (x.BoostSup) s.b = B(x.Boost, BO_IsEnabled);
    return s;
  }
  // Chill a min = max = v (el orden, para no dejar nunca el mínimo por encima del máximo)
  static bool ChillTo(X x, int min, int max) {
    int curMax = I(x.Chill, CH_GetMaxFPS);
    int r1, r2;
    if (curMax >= 0 && min > curMax) { r1 = SetI(x.Chill, CH_SetMaxFPS, max); r2 = SetI(x.Chill, CH_SetMinFPS, min); }
    else { r1 = SetI(x.Chill, CH_SetMinFPS, min); r2 = SetI(x.Chill, CH_SetMaxFPS, max); }
    if (!Ok(r1) || !Ok(r2)) { r1 = SetI(x.Chill, CH_SetMaxFPS, max); r2 = SetI(x.Chill, CH_SetMinFPS, min); }   // (otra vuelta, al revés)
    return I(x.Chill, CH_GetMinFPS) == min && I(x.Chill, CH_GetMaxFPS) == max;
  }

  // El límite: n > 0 con Chill (min = max = n) o, sin Chill, con el FRTC; n = 0 sin estado (lo de antes de ADLX), el FRTC fuera. via: con qué
  static bool Recoverable(X x, State s) {
    return (!x.ChillSup || s.c == 0 || (s.c == 1 && s.cmin > 0 && s.cmax >= s.cmin)) &&
           (!x.FrtcSup || s.f == 0 || (s.f == 1 && s.ffps > 0));
  }

  static string SetLimit(X x, int n, out string via, out int got) {
    via = null; got = -1;
    State original = Read(x);
    if (!Recoverable(x, original)) { lastErr = "estado de AMD incompleto"; return "error"; }
    if (n <= 0) {
      if (!x.FrtcSup) return "none";
      via = "frtc"; SetB(x.Frtc, FR_SetEnabled, false);
      return B(x.Frtc, FR_IsEnabled) == 0 ? "ok" : "error";
    }
    // Chill puede desactivar Anti-Lag y Boost. Necesitamos poder reponerlos.
    bool canChill = x.ChillSup && (!x.AntiLagSup || original.a >= 0) && (!x.BoostSup || original.b >= 0);
    if (canChill && Clamp(n, Rg(x.Chill, CH_GetFPSRange)) == n) {
      via = "chill";
      int rc = SetB(x.Chill, CH_SetEnabled, true);
      bool vals = ChillTo(x, n, n);
      if (x.FrtcSup && original.f == 1 && original.ffps < n)
        SetB(x.Frtc, FR_SetEnabled, false);
      State now = Read(x); got = now.cmax;
      if (now.c == 1 && vals && now.cmin == n && got == n && now.Limit() == n) return "ok";
      lastErr = "chill rc=" + rc + " on=" + now.c + " min=" + now.cmin + " max=" + got;
      // No dejar un Chill a medias si hay que probar el otro limitador.
      if (Restore(x, original) != "ok") return "error";
    }
    if (x.FrtcSup && Clamp(n, Rg(x.Frtc, FR_GetFPSRange)) == n) {
      via = "frtc";
      if (x.ChillSup && original.c == 1) SetB(x.Chill, CH_SetEnabled, false);
      int rc1 = SetB(x.Frtc, FR_SetEnabled, true), rc2 = SetI(x.Frtc, FR_SetFPS, n);
      State now = Read(x); got = now.ffps;
      if (now.f == 1 && got == n && now.c != 1 && now.Limit() == n) return "ok";
      lastErr = (lastErr != null ? lastErr + "; " : "") + "frtc rc=" + rc1 + "/" + rc2 + " fps=" + got;
      Restore(x, original);
      return "error";
    }
    return via == null ? "none" : "error";
  }

  static string Restore(X x, State s) {
    if (s.c >= 0 && x.ChillSup) {
      // (sus FPS, con Chill aún encendida -como la dejó el límite-; si al final va apagada, que no hayan entrado no importa)
      if (s.cmin > 0 && s.cmax >= s.cmin) ChillTo(x, s.cmin, s.cmax);
      if (s.c == 0) SetB(x.Chill, CH_SetEnabled, false);
    }
    if (s.f >= 0 && x.FrtcSup) { if (s.ffps > 0) SetI(x.Frtc, FR_SetFPS, s.ffps); SetB(x.Frtc, FR_SetEnabled, s.f == 1); }
    // (Anti-Lag y Boost: los apagó el driver al encender Chill)
    if (s.a == 1 && x.AntiLagSup && B(x.AntiLag, AL_IsEnabled) != 1) SetB(x.AntiLag, AL_SetEnabled, true);
    if (s.b == 1 && x.BoostSup && B(x.Boost, BO_IsEnabled) != 1) SetB(x.Boost, BO_SetEnabled, true);
    if (s.c == 1 && x.ChillSup) { SetB(x.Chill, CH_SetEnabled, true); if (s.cmin > 0 && s.cmax >= s.cmin) ChillTo(x, s.cmin, s.cmax); }
    State now = Read(x);
    var bad = new List<string>();
    if (s.c >= 0 && x.ChillSup && now.c != s.c) bad.Add("chill");
    if (s.c == 1 && x.ChillSup && s.cmin > 0 && (now.cmin != s.cmin || now.cmax != s.cmax)) bad.Add("chill fps");
    if (s.f >= 0 && x.FrtcSup && now.f != s.f) bad.Add("frtc");
    if (s.f == 1 && x.FrtcSup && s.ffps > 0 && now.ffps != s.ffps) bad.Add("frtc fps");
    if (s.a == 1 && x.AntiLagSup && now.a != 1) bad.Add("antilag");
    if (s.b == 1 && x.BoostSup && now.b != 1) bad.Add("boost");
    if (bad.Count == 0) return "ok";
    lastErr = "restore: " + string.Join(",", bad.ToArray()) + " (ahora " + now.Token() + ")";
    return "error";
  }

  static string J(string s) { return s == null ? "null" : "\"" + Perf.Esc(s) + "\""; }
  static string Jb(int v) { return v == 1 ? "true" : v == 0 ? "false" : "null"; }
  static string CapsJson(X x) {
    var sb = new StringBuilder("{\"ok\":true");
    sb.Append(",\"ver\":").Append(J(x.Ver)).Append(",\"init\":").Append(J(x.How)).Append(",\"dll\":").Append(J(x.Where));
    sb.Append(",\"gpu\":{\"name\":").Append(J(x.GpuName)).Append(",\"type\":").Append(x.GpuType).Append(",\"vram\":").Append(x.GpuVram).Append("},\"gpus\":").Append(x.Gpus);
    if (x.ChillSup) { var r = Rg(x.Chill, CH_GetFPSRange); sb.Append(",\"chill\":{\"sup\":true,\"on\":").Append(Jb(B(x.Chill, CH_IsEnabled))).Append(",\"min\":").Append(I(x.Chill, CH_GetMinFPS)).Append(",\"max\":").Append(I(x.Chill, CH_GetMaxFPS)).Append(",\"rmin\":").Append(r.min).Append(",\"rmax\":").Append(r.max).Append('}'); }
    else sb.Append(",\"chill\":{\"sup\":false,\"has\":").Append(x.Chill != IntPtr.Zero ? "true" : "false").Append('}');
    if (x.FrtcSup) { var r = Rg(x.Frtc, FR_GetFPSRange); sb.Append(",\"frtc\":{\"sup\":true,\"on\":").Append(Jb(B(x.Frtc, FR_IsEnabled))).Append(",\"fps\":").Append(I(x.Frtc, FR_GetFPS)).Append(",\"rmin\":").Append(r.min).Append(",\"rmax\":").Append(r.max).Append('}'); }
    else sb.Append(",\"frtc\":{\"sup\":false,\"has\":").Append(x.Frtc != IntPtr.Zero ? "true" : "false").Append('}');
    sb.Append(",\"afmf\":{\"sup\":").Append(x.AfmfSup ? "true" : "false").Append(",\"has\":").Append(x.Afmf != IntPtr.Zero ? "true" : "false").Append(",\"s1\":").Append(x.S3d1 != IntPtr.Zero ? "true" : "false");
    if (x.AfmfSup) sb.Append(",\"on\":").Append(Jb(B(x.Afmf, AF_IsEnabled)));
    sb.Append('}');
    sb.Append(",\"al\":{\"sup\":").Append(x.AntiLagSup ? "true" : "false"); if (x.AntiLagSup) sb.Append(",\"on\":").Append(Jb(B(x.AntiLag, AL_IsEnabled))); sb.Append('}');
    sb.Append(",\"boost\":{\"sup\":").Append(x.BoostSup ? "true" : "false"); if (x.BoostSup) sb.Append(",\"on\":").Append(Jb(B(x.Boost, BO_IsEnabled))); sb.Append('}');
    sb.Append(",\"lim\":").Append(x.ChillSup ? "\"chill\"" : x.FrtcSup ? "\"frtc\"" : "null");
    sb.Append(",\"state\":").Append(J(Read(x).Token()));
    return sb.Append('}').ToString();
  }
  // El FRTC de ADL de antes (AdlLim, Perf.cs), para el registro: lo que dice su «caps» (sin ADLX es lo único que hay)
  static string AdlJson() {
    bool dll = File.Exists(Path.Combine(Environment.SystemDirectory, "atiadlxx.dll"));
    if (!dll) return "{\"dll\":false}";
    var sw = new StringWriter(); TextWriter old = Console.Out;
    try { Console.SetOut(sw); AdlLim.Run("caps", 0); } catch (Exception e) { sw.WriteLine("err " + e.Message); } finally { Console.SetOut(old); }
    string l = sw.ToString().Trim();
    string[] p = l.Split(' ');
    return "{\"dll\":true,\"sup\":" + (l.StartsWith("caps 1") ? "true" : "false") + (p.Length >= 4 ? ",\"min\":" + p[2] + ",\"max\":" + p[3] : "") + ",\"out\":" + J(l) + "}";
  }

  // (si el driver se queda colgado en una llamada, el proceso se cierra solo: quien lo llamó no se queda esperando)
  static void Watchdog(int ms, string line) {
    new Thread(() => { Thread.Sleep(ms); try { Console.Out.WriteLine(line); Console.Out.Flush(); } catch { } try { Process.GetCurrentProcess().Kill(); } catch { Environment.Exit(3); } }) { IsBackground = true }.Start();
  }

  // ---------- «perf.exe --amd caps2 | afmf <1|0> | get | lim <n> [estado]»: una línea JSON ----------
  [HandleProcessCorruptedStateExceptions, SecurityCritical]
  public static int Run(string[] a) {
    string op = a.Length > 1 ? a[1] : "caps2";
    Watchdog(12000, "{\"ok\":false,\"err\":\"timeout\"}");
    X x = null;
    try {
      x = Open();
      if (op == "caps2") {
        if (x == null) { Console.WriteLine("{\"ok\":false,\"err\":" + J(lastErr) + ",\"adl\":" + AdlJson() + "}"); return 1; }
        string j = CapsJson(x); x.Dispose(); x = null;
        Console.WriteLine(j.Substring(0, j.Length - 1) + ",\"adl\":" + AdlJson() + "}");
        return 0;
      }
      if (x == null) { Console.WriteLine("{\"ok\":false,\"err\":" + J(lastErr) + "}"); return 1; }
      if (op == "afmf") {
        bool on = a.Length > 2 && a[2] == "1";
        if (!x.AfmfSup) { Console.WriteLine("{\"ok\":false,\"err\":\"" + (x.Afmf == IntPtr.Zero ? (x.S3d1 == IntPtr.Zero ? "noifc" : "noafmf") : "nosup") + "\"}"); return 1; }
        int was = B(x.Afmf, AF_IsEnabled), rc = 0;
        if (was != (on ? 1 : 0)) rc = SetB(x.Afmf, AF_SetEnabled, on);
        int now = B(x.Afmf, AF_IsEnabled);
        bool ok = now == (on ? 1 : 0);
        Console.WriteLine("{\"ok\":" + (ok ? "true" : "false") + ",\"was\":" + Jb(was) + ",\"now\":" + Jb(now) + ",\"rc\":" + rc + (ok ? "" : ",\"err\":\"rc=" + rc + "\"") + "}");
        return ok ? 0 : 1;
      }
      if (op == "get") { State s = Read(x); Console.WriteLine("{\"ok\":true,\"n\":" + s.Limit() + ",\"state\":" + J(s.Token()) + "}"); return 0; }
      if (op == "lim") {
        int n = 0; if (a.Length > 2) int.TryParse(a[2], out n);
        string via = null, r; int got = -1;
        if (a.Length > 3) { r = Restore(x, State.Parse(a[3])); via = "state"; } else r = SetLimit(x, n, out via, out got);
        Console.WriteLine("{\"ok\":" + (r == "ok" ? "true" : "false") + ",\"r\":" + J(r) + ",\"via\":" + J(via) + ",\"got\":" + got + ",\"err\":" + J(r == "ok" ? null : lastErr) + ",\"state\":" + J(Read(x).Token()) + "}");
        return r == "ok" ? 0 : 1;
      }
      Console.WriteLine("{\"ok\":false,\"err\":\"op\"}"); return 1;
    } catch (Exception e) { Console.WriteLine("{\"ok\":false,\"err\":" + J(e.GetType().Name + ": " + e.Message) + "}"); return 1; }
    finally { if (x != null) x.Dispose(); }
  }

  // ---------- «perf.exe --lim amd caps|caps2|get|set <n> [estado]» (Lim.Child, Perf.cs) ----------
  // Las respuestas de siempre: «caps 1 <mín> <máx> <chill|frtc>», «curfps <n> <estado>», «limit <ok|error|none> <n> <chill|frtc|state>».
  // -1: sin ADLX (o sin Chill ni FRTC en ella): que siga el FRTC de ADL de antes
  [HandleProcessCorruptedStateExceptions, SecurityCritical]
  public static int LimChild(string op, int n, string st) {
    if (op == "caps2") return Run(new[] { "--amd", "caps2" });
    // («caps 0 timeout»: no ha contestado a tiempo -no es que no haya con qué-: Lim.Best en Perf.cs lo vuelve a mirar luego)
    Watchdog(9500, op == "set" ? "limit error " + n + " timeout" : op == "get" ? "curfps -1" : "caps 0 timeout");
    X x = null;
    try {
      x = Open();
      if (x == null || !(x.ChillSup || x.FrtcSup)) return -1;
      if (op == "caps") {
        var r = x.ChillSup ? Rg(x.Chill, CH_GetFPSRange) : Rg(x.Frtc, FR_GetFPSRange);
        Console.WriteLine("caps 1 " + r.min + " " + r.max + " " + (x.ChillSup ? "chill" : "frtc"));
        return 0;
      }
      if (op == "get") { State s = Read(x); Console.WriteLine("curfps " + (Recoverable(x, s) ? s.Limit() : -1) + " " + s.Token()); return 0; }
      if (op == "set") {
        string via; int got; string r;
        if (!string.IsNullOrEmpty(st) && st != "x") { r = Restore(x, State.Parse(st)); via = "state"; }
        else r = SetLimit(x, n, out via, out got);
        Console.WriteLine("limit " + r + " " + n + " " + (via ?? "-") + (r == "ok" || lastErr == null ? "" : " " + lastErr.Replace(' ', '|')));
        return r == "ok" ? 0 : 1;
      }
      return -1;
    } catch (Exception e) {
      Console.WriteLine(op == "set" ? "limit error " + n + " - " + (e.GetType().Name + ":" + e.Message).Replace(' ', '|') : op == "get" ? "curfps -1" : "caps 0");
      return 1;
    } finally { if (x != null) x.Dispose(); }
  }
}
