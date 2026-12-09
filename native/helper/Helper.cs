// nxhelper.exe: los ayudantes de Playnido que antes eran procesos de PowerShell abiertos todo el rato (~70 MB de RAM cada uno; este,
// ~10 MB). El usuario: "reduce el uso de la ram lo máximo que se pueda, la gente a la hora de jugar busca que el launcher deje al pc
// exprimirse al máximo". Mismo código y mismo protocolo que antes:
//   nxhelper.exe ww        las ventanas (lib/winwatch.js: «<id> TAB orden TAB args» → «<id TAB respuesta»)
//   nxhelper.exe tb <pid>  la barra de tareas (lib/taskbar.js: hide / away / guard / show / hwnd <n> por la entrada)
//   nxhelper.exe procs     los programas abiertos, cada 10 s (lib/tracker.js: las rutas separadas por |)
// Si se cierra Playnido, su entrada o su salida se cierran y el ayudante acaba.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

static class NxHelper {
  static int Main(string[] a) {
    string m = a.Length > 0 ? a[0] : "";
    try {
      if (m == "ww") return Ww();
      if (m == "tb" && a.Length > 1) { uint pid; if (!uint.TryParse(a[1], out pid)) return 2; NexoTB.Run(pid); return 0; }
      if (m == "procs") return Procs();
    } catch { return 3; }
    return 1;
  }

  static StreamWriter Out() {
    var o = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
    o.AutoFlush = true; o.NewLine = "\n";
    return o;
  }

  static int Ww() {
    var inp = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
    var o = Out();
    o.WriteLine("<0\tready");
    string l;
    while ((l = inp.ReadLine()) != null) {
      string[] p = l.Split('\t');
      string r = "";
      try {
        switch (p.Length > 1 ? p[1] : "") {
          case "fg": r = NxW.Fg(); break;
          case "list": r = NxW.List(); break;
          case "listx": r = NxW.ListX(); break;
          case "hide": NxW.Hide(long.Parse(p[2])); break;
          case "mon": r = NxW.Mon(long.Parse(p[2])); break;
          case "min": NxW.Min(long.Parse(p[2])); break;
          case "close": NxW.Close(long.Parse(p[2])); break;
          case "max": NxW.Max(long.Parse(p[2])); break;
          case "front": NxW.Front(long.Parse(p[2])); break;
          case "key": NxW.Key(int.Parse(p[2]), p.Length > 3 && p[3] == "1"); break;
        }
      } catch { }
      try { o.WriteLine("<" + p[0] + "\t" + r); } catch { return 0; }
    }
    return 0;
  }

  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint a, bool i, int pid);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, int f, StringBuilder s, ref int n);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  delegate bool EnumP(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumP f, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [StructLayout(LayoutKind.Sequential)] struct RCT { public int L, T, R, B; }
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RCT r);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int n);
  // Cada 4 s (antes 10: al cerrar un juego, Playnido tardaba en enterarse): las rutas de los programas abiertos y, tras un tabulador,
  // las de los que tienen una ventana a la vista (el usuario: «he cerrado Expedition 33 y se piensa que sigo en el juego»: muchos juegos
  // dejan procesos de fondo un rato -informes de errores, ayudantes-; sin ninguna ventana del juego, Playnido lo da por cerrado)
  static int Procs() {
    var o = Out();
    var paths = new Dictionary<int, string>();   // (la ruta de cada proceso, una vez)
    var sb = new StringBuilder(1024);
    while (true) {
      var set = new SortedSet<string>(StringComparer.OrdinalIgnoreCase);
      var alive = new HashSet<int>();
      foreach (Process pr in Process.GetProcesses()) {
        int id = pr.Id; pr.Dispose();
        alive.Add(id);
        string p;
        if (!paths.TryGetValue(id, out p)) {
          p = "";
          IntPtr h = OpenProcess(0x1000, false, id);   // PROCESS_QUERY_LIMITED_INFORMATION
          if (h != IntPtr.Zero) { sb.Length = 0; int n = sb.Capacity; if (QueryFullProcessImageName(h, 0, sb, ref n)) p = sb.ToString(); CloseHandle(h); }
          paths[id] = p;
        }
        if (p.Length > 0) set.Add(p);
      }
      foreach (int id in new List<int>(paths.Keys)) if (!alive.Contains(id)) paths.Remove(id);
      var withWin = new SortedSet<string>(StringComparer.OrdinalIgnoreCase);
      try {
        EnumWindows((hw, l) => {
          if (!IsWindowVisible(hw)) return true;
          int ck; if (DwmGetWindowAttribute(hw, 14, out ck, 4) == 0 && ck != 0) return true;   // (escondidas por Windows)
          RCT r; GetWindowRect(hw, out r);
          if (!IsIconic(hw) && (r.R - r.L < 160 || r.B - r.T < 120)) return true;
          uint pid; GetWindowThreadProcessId(hw, out pid);
          string wp; if (paths.TryGetValue((int)pid, out wp) && wp.Length > 0) withWin.Add(wp);
          return true;
        }, IntPtr.Zero);
      } catch { }
      try { o.WriteLine(string.Join("|", set) + "\t" + string.Join("|", withWin)); } catch { return 0; }
      Thread.Sleep(4000);
    }
  }
}
