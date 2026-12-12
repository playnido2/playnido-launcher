// El menú rápido y los FPS encima del juego (lib/sinbordes.js): quitarle el marco a su ventana y ponerla a pantalla completa, saber si está a pantalla
// completa exclusiva y pedirle que salga de ella con su propio Alt+Intro. Todo desde fuera, con mensajes y estilos de ventana normales: nada dentro
// del proceso del juego. Cada orden contesta con una línea: «bless|excl|unexcl <hwnd> <respuesta>».
using System;
using System.Runtime.InteropServices;
using System.Threading;

static class SinBordes {
  [StructLayout(LayoutKind.Sequential)] struct RC { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] struct MI { public int cb; public RC M, W; public int f; }
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr h, int c);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RC r);
  [DllImport("user32.dll", EntryPoint = "GetWindowLongW")] static extern int GetL(IntPtr h, int i);
  [DllImport("user32.dll", EntryPoint = "SetWindowLongW", SetLastError = true)] static extern int SetL(IntPtr h, int i, int v);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int c, uint f);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint f);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MI i);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [DllImport("shell32.dll")] static extern int SHQueryUserNotificationState(out int s);
  const int MARCO = 0x00C00000 | 0x00040000 | 0x00080000 | 0x00020000 | 0x00010000;   // CAPTION | THICKFRAME | SYSMENU | MINIMIZEBOX | MAXIMIZEBOX
  const int MARCO_EX = 0x1 | 0x100 | 0x200 | 0x20000;   // DLGMODALFRAME | WINDOWEDGE | CLIENTEDGE | STATICEDGE

  // (3 = QUNS_RUNNING_D3D_FULL_SCREEN: un programa de Direct3D a pantalla completa exclusiva)
  static bool Exclusiva() { int q; try { return SHQueryUserNotificationState(out q) == 0 && q == 3; } catch { return false; } }
  static bool Llena(IntPtr h, out RC m) {
    var i = new MI { cb = Marshal.SizeOf(typeof(MI)) }; m = new RC(); RC r;
    if (!GetMonitorInfo(MonitorFromWindow(h, 2), ref i) || !GetWindowRect(h, out r)) return false;
    m = i.M; return r.L == m.L && r.T == m.T && r.R == m.R && r.B == m.B;
  }
  static string Quitar(IntPtr h) {
    if (!IsWindow(h)) return "no: cerrada";
    if (IsIconic(h)) return "no: minimizada";
    RC m; int st = GetL(h, -16); bool llena = Llena(h, out m);
    if (llena && (st & 0x00C00000) != 0x00C00000 && (st & 0x00040000) == 0) return "ya";
    for (int i = 0; i < 2; i++) {
      SetL(h, -16, (GetL(h, -16) & ~MARCO) | unchecked((int)0x80000000)); SetL(h, -20, GetL(h, -20) & ~MARCO_EX);
      if ((GetL(h, -16) & 0x00C00000) == 0x00C00000) return "no: no se deja (¿va como administrador?)";
      SetWindowPos(h, IntPtr.Zero, m.L, m.T, m.R - m.L, m.B - m.T, 0x0004 | 0x0010 | 0x0020 | 0x0200);   // NOZORDER | NOACTIVATE | FRAMECHANGED | NOOWNERZORDER
      Thread.Sleep(250);
      if (Llena(h, out m)) return "ok";
    }
    return "no: su tamaño lo cambia el juego";
  }
  static string Salir(IntPtr h) {
    // (Alt+Intro a SU ventana: lo atiende Direct3D -o el propio juego- y pasa a ventana. No es una pulsación del teclado: no llega a ninguna otra)
    PostMessage(h, 0x0104, (IntPtr)0x0D, (IntPtr)0x201C0001); PostMessage(h, 0x0105, (IntPtr)0x0D, (IntPtr)unchecked((int)0xE01C0001));
    for (int i = 0; i < 100 && Exclusiva(); i++) Thread.Sleep(25);
    if (Exclusiva()) return "no: no hace caso a Alt+Intro";
    Thread.Sleep(350);
    if (IsIconic(h)) { ShowWindowAsync(h, 9); Thread.Sleep(350); }
    string r = Quitar(h); if (r.StartsWith("no")) return r;
    Thread.Sleep(300); return Exclusiva() ? "no: ha vuelto a exclusiva" : "ok";
  }
  public static void Do(string l, Action<string> say, Action<string> log) {
    string[] p = l.Split(' '); long n; if (p.Length < 2 || !long.TryParse(p[1], out n)) return;
    IntPtr h = new IntPtr(n);
    if (p[0] == "excl") { say("excl " + n + " " + (Exclusiva() ? "si" : "no")); return; }
    new Thread(() => {
      string r; try { try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch { } r = p[0] == "unexcl" ? Salir(h) : Quitar(h); } catch (Exception e) { r = "no: " + e.Message; }
      if (r != "ya") log((p[0] == "unexcl" ? "pantalla completa exclusiva → sin bordes" : "ventana del juego sin bordes") + ": " + r);
      say(p[0] + " " + n + " " + r);
    }) { IsBackground = true }.Start();
  }
}
