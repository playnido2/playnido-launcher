// Nav.cs - pad.exe: el mando SIN ratón en las apps de fuera de Playnido (Spotify; Netflix, Prime Video… en Edge), como en una consola.
// (el usuario: «en Spotify al tener 2 o más monitores y en Discord el modo no ratón no funciona, no deja mover nada») con «Mando como
// ratón: No» el mando no hacía nada en las apps. Ahora la cruceta (o el stick izquierdo) mueve un recuadro por los botones, enlaces y
// listas de la app, Ⓐ pulsa lo elegido y el stick derecho desplaza, sin cursor. Lo que hay en la ventana se lee con la accesibilidad de
// Windows (UI Automation, lo mismo que usan los lectores de pantalla): no se toca ni se cambia nada de la app. Discord va en una ventana
// de Playnido: allí lo hace browserpad.js. Va en cualquier pantalla y con cualquier escala (los hilos de aquí son «por monitor»: las
// coordenadas, las de verdad).
//   cruceta / stick izquierdo = moverse · A = pulsar · B = Esc · X = reproducir / pausa · Y = teclado · Vista = su menú · LB / RB = Tab
//   LT / RT = atrás / adelante · Menú = Intro · R3 = pantalla completa · stick derecho = desplazar
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Automation;
using System.Windows.Forms;

namespace Playnido {
static class Nav {
  [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RC r);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(PT p);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] static extern void mouse_event(uint f, int x, int y, int d, UIntPtr e);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out PT p);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [StructLayout(LayoutKind.Sequential)] struct RC { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] public struct PT { public int X, Y; }
  public static Action<string> Log = s => { };

  sealed class Item { public AutomationElement E; public Rectangle R; public string Name = "", Aid = "", Fw = ""; public int Ct, Rank; public bool Focusable; public int[] Rid; }
  static readonly BlockingCollection<Action> q = new BlockingCollection<Action>();
  static Thread th;
  static IntPtr win;                       // la ventana que se maneja (la de delante)
  static List<Item> items = new List<Item>();
  static DateTime itemsAt = DateTime.MinValue;
  static Item cur;                         // lo elegido
  static Point last; static bool hasLast;  // (dónde estaba lo elegido: si desaparece, se va a lo más cercano a ese sitio)
  static int gen;                          // (cada Enter / Leave la sube: lo que estaba en cola para otra ventana ya no se hace)
  static Condition cond; static CacheRequest cr;
  static int slowLogs;

  public static int Pending { get { return q.Count; } }
  static void Start() {
    if (th != null) return;
    th = new Thread(() => {
      try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch { }
      try { Init(); } catch (Exception e) { Log("sin ratón: no hay accesibilidad (" + e.Message + ")"); }
      foreach (var a in q.GetConsumingEnumerable()) { try { a(); } catch (Exception e) { Log("sin ratón: " + e.GetType().Name + " " + e.Message); } }
    }) { IsBackground = true, Name = "nav" };
    th.SetApartmentState(ApartmentState.MTA); th.Start();
  }
  static void Post(Action a) { Start(); int g = Volatile.Read(ref gen); q.Add(() => { if (g == Volatile.Read(ref gen)) a(); }); }
  // Una ventana delante: se empieza por lo que tenga el foco (o por lo de arriba a la izquierda)
  public static void Enter(IntPtr h) {
    Interlocked.Increment(ref gen);
    Post(() => { win = h; items = new List<Item>(); itemsAt = DateTime.MinValue; cur = null; hasLast = false; lastW = WinRect(); Pick(true); });
  }
  public static void Leave() { Interlocked.Increment(ref gen); Post(() => { win = IntPtr.Zero; cur = null; items = new List<Item>(); Ring.Off(); }); }
  public static void Move(char d) { if (q.Count < 2) Post(() => DoMove(d)); }
  public static void Press() { Post(DoPress); }
  // (dónde se ve lo elegido, en la pantalla: el teclado en pantalla -Y- no lo tapa)
  public static Rectangle CurRect() { var c = cur; try { return c == null ? Rectangle.Empty : Shown(Clip(c.R)); } catch { return Rectangle.Empty; } }
  // (stick derecho: mientras se desplaza, sin recuadro; al soltarlo -Settle-, otra vez, en lo mismo si sigue a la vista)
  public static void Scroll(int units) { if (q.Count < 4) Post(() => { Ring.Off(); Wheel(units); itemsAt = DateTime.MinValue; }); }
  public static void Settle() { Post(() => { Thread.Sleep(160); if (!Fresh(true)) return; if (cur == null) Pick(false); else Select(cur, false); }); }
  // (cada 150 ms con la app delante: si la ventana se ha movido -a otra pantalla, maximizada…- o minimizado, el recuadro va con ella)
  static Rectangle lastW, lastS, lastD;
  public static void Tick() {
    if (q.Count > 0) return;
    Post(() => {
      // (y si la consola empieza o deja de enseñar la app -se pone o se quita la mejora-, el recuadro va a donde se ve)
      var W = WinRect(); Rectangle S, D; if (!WebTop.Map(win, out S, out D)) { S = Rectangle.Empty; D = Rectangle.Empty; }
      if (W == lastW && S == lastS && D == lastD) return;
      bool first = lastW.IsEmpty; lastW = W; lastS = S; lastD = D;
      if (first) return;
      if (W.IsEmpty || IsIconic(win)) { Ring.Off(); return; }
      Thread.Sleep(150);
      if (!Fresh(true)) return;
      if (cur == null) Pick(false); else Select(cur, false);
    });
  }
  // (tras Tab / Mayús+Tab: el recuadro va a lo que tiene el foco)
  // (teclas que pueden mover el foco -Tab, Mayús+Tab, Esc, atrás, adelante-: las manda este hilo, para saber dónde estaba el foco antes
  // y llevar el recuadro allí solo si la app lo ha movido)
  public static void KeyFollow(byte mod, byte vk, bool ext) {
    Post(() => {
      var f0 = FocusRid();
      if (!Front()) return;
      if (mod != 0) keybd_event(mod, 0, 0, Inj.Mark);
      Key(vk, ext);
      if (mod != 0) keybd_event(mod, 0, 2, Inj.Mark);
      Thread.Sleep(220); FollowFocus(f0);
    });
  }
  // (Vista: el menú de lo elegido, con la tecla de menú)
  public static void Menu() { Post(() => { if (cur != null && cur.Focusable) try { cur.E.SetFocus(); } catch { } var f0 = FocusRid(); Key(0x5D, false); Thread.Sleep(300); FollowFocus(f0); }); }

  // ---------- lo que se puede elegir en la ventana ----------
  // (10-12-2026: Spinner = los campos de números de las webs, <input type=number>: los del código que llega por correo)
  static readonly ControlType[] TYPES = { ControlType.Button, ControlType.Hyperlink, ControlType.ListItem, ControlType.MenuItem, ControlType.TabItem, ControlType.Edit,
    ControlType.CheckBox, ControlType.RadioButton, ControlType.ComboBox, ControlType.TreeItem, ControlType.DataItem, ControlType.Slider, ControlType.SplitButton, ControlType.Spinner };
  static void Init() {
    var l = new List<Condition>(); foreach (var t in TYPES) l.Add(new PropertyCondition(AutomationElement.ControlTypeProperty, t));
    cond = new AndCondition(new OrCondition(l.ToArray()), new PropertyCondition(AutomationElement.IsOffscreenProperty, false), new PropertyCondition(AutomationElement.IsEnabledProperty, true));
    cr = new CacheRequest();
    cr.Add(AutomationElement.BoundingRectangleProperty); cr.Add(AutomationElement.NameProperty); cr.Add(AutomationElement.ControlTypeProperty); cr.Add(AutomationElement.IsKeyboardFocusableProperty);
    cr.Add(AutomationElement.RuntimeIdProperty); cr.Add(AutomationElement.AutomationIdProperty); cr.Add(AutomationElement.FrameworkIdProperty);
  }
  // (con el mismo sitio, la que mejor se pulsa: un botón o un enlace antes que la fila que lo lleva)
  static int RankOf(int ct) {
    if (ct == ControlType.Button.Id || ct == ControlType.Hyperlink.Id || ct == ControlType.MenuItem.Id || ct == ControlType.TabItem.Id || ct == ControlType.SplitButton.Id) return 3;
    if (ct == ControlType.DataItem.Id) return 1;
    return 2;
  }
  static Rectangle WinRect() { RC r; return win != IntPtr.Zero && GetWindowRect(win, out r) ? Rectangle.FromLTRB(r.L, r.T, r.R, r.B) : Rectangle.Empty; }
  static Rectangle R(System.Windows.Rect b) { return new Rectangle((int)Math.Round(b.X), (int)Math.Round(b.Y), (int)Math.Round(b.Width), (int)Math.Round(b.Height)); }
  static bool Ok(System.Windows.Rect b) { return !b.IsEmpty && !double.IsInfinity(b.Width) && !double.IsNaN(b.Width) && !double.IsInfinity(b.Height) && b.Width >= 6 && b.Height >= 6; }
  static Point Center(Rectangle r) { return new Point(r.Left + r.Width / 2, r.Top + r.Height / 2); }

  // Lee la ventana (si lo de antes tiene más de medio segundo) y vuelve a encontrar lo elegido en lo nuevo
  static bool Fresh(bool force) {
    if (cond == null || win == IntPtr.Zero || !IsWindow(win) || IsIconic(win)) return false;
    if (!force && items.Count > 0 && (DateTime.UtcNow - itemsAt).TotalMilliseconds < 500) return true;
    var W = WinRect(); if (W.IsEmpty) return false;
    Rectangle S, D; mapped = WebTop.Map(win, out S, out D); if (!mapped) S = Rectangle.Empty;
    var sw = System.Diagnostics.Stopwatch.StartNew();
    AutomationElementCollection all;
    using (cr.Activate()) all = AutomationElement.FromHandle(win).FindAll(TreeScope.Descendants, cond);
    var by = new Dictionary<string, int>(); var l = new List<Item>();
    foreach (AutomationElement e in all) {
      System.Windows.Rect b; string nm, aid, fw; int ct; bool fo; int[] rid;
      try {
        b = e.Cached.BoundingRectangle; nm = e.Cached.Name ?? ""; ct = e.Cached.ControlType.Id; fo = e.Cached.IsKeyboardFocusable;
        aid = e.Cached.AutomationId ?? ""; fw = e.Cached.FrameworkId ?? ""; rid = e.GetCachedPropertyValue(AutomationElement.RuntimeIdProperty) as int[];
      } catch { continue; }
      if (!Ok(b)) continue;
      // (los botones de la ventana de Windows -minimizar, maximizar, cerrar-: en una consola no se ven ni se eligen)
      if (fw == "Win32" && (aid == "Minimize" || aid == "Maximize" || aid == "Restore" || aid == "Close" || aid == "Minimize-Restore")) continue;
      var r = R(b);
      var x = Rectangle.Intersect(r, W);
      if ((long)x.Width * x.Height * 2 < (long)r.Width * r.Height) continue;          // (casi entera dentro de la ventana)
      if (r.Width >= W.Width - 8 && r.Height >= W.Height - 8) continue;              // (lo que ocupa toda la ventana: la página entera)
      // (con la mejora de imagen: lo que la consola no enseña -la barra de título de Chrome, fuera de lo capturado-, no se elige)
      if (!S.IsEmpty) { var xs = Rectangle.Intersect(r, S); if ((long)xs.Width * xs.Height * 2 < (long)r.Width * r.Height) continue; }
      // (botones sin nombre en la franja de arriba: los de la ventana -minimizar, maximizar, cerrar- que algunas apps, como Spotify, se
      // dibujan ellas mismas. En una consola no se eligen: dejarían la app pequeña o la cerrarían sin saber qué eran)
      if (nm.Trim().Length == 0 && ct == ControlType.Button.Id && r.Top - W.Top < Math.Max(r.Height, 24)) continue;
      var it = new Item { E = e, R = r, Name = nm, Ct = ct, Rank = RankOf(ct), Focusable = fo, Aid = aid, Fw = fw, Rid = rid };
      string k = r.X + "," + r.Y + "," + r.Width + "," + r.Height; int i;
      if (by.TryGetValue(k, out i)) { if (it.Rank > l[i].Rank || (it.Rank == l[i].Rank && l[i].Name.Length == 0 && nm.Length > 0)) l[i] = it; continue; }
      by[k] = l.Count; l.Add(it);
    }
    items = l; itemsAt = DateTime.UtcNow;
    if (sw.ElapsedMilliseconds > 700 && slowLogs++ < 5) Log("sin ratón: leer la ventana tarda " + sw.ElapsedMilliseconds + " ms (" + l.Count + " cosas)");
    Rebind();
    return true;
  }
  static bool Same(int[] a, int[] b) {
    if (a == null || b == null || a.Length != b.Length) return false;
    for (int i = 0; i < a.Length; i++) if (a[i] != b[i]) return false;
    return true;
  }
  // Lo elegido, en lo leído ahora: el mismo elemento (aunque se haya desplazado); si no, lo del mismo sitio o con el mismo nombre más cerca
  static void Rebind() {
    if (cur == null) return;
    Item best = null; double bd = double.MaxValue; var c0 = Center(cur.R);
    if (cur.Rid != null) foreach (var it in items) if (Same(it.Rid, cur.Rid)) { cur = it; return; }
    foreach (var it in items) {
      if (it.R == cur.R && it.Ct == cur.Ct) { best = it; break; }
      if (cur.Name.Length > 0 && it.Name == cur.Name && it.Ct == cur.Ct) { var c = Center(it.R); double d = Math.Abs(c.X - c0.X) + Math.Abs(c.Y - c0.Y); if (d < bd) { bd = d; best = it; } }
    }
    cur = best;
  }
  static void Pick(bool useFocus) {
    if (!Fresh(true) || items.Count == 0) { cur = null; Ring.Off(); return; }
    Item best = null;
    if (useFocus) best = FocusItem();
    if (best == null) {
      var W = WinRect(); Point p = hasLast ? last : new Point(W.Left, W.Top);
      double bd = double.MaxValue;
      foreach (var it in items) { var c = Center(it.R); double d = Math.Abs(c.X - p.X) + Math.Abs(c.Y - p.Y) * 1.3; if (d < bd) { bd = d; best = it; } }
    }
    Select(best, false);
  }
  static Rectangle Clip(Rectangle r) { var W = WinRect(); var x = W.IsEmpty ? r : Rectangle.Intersect(r, W); return x.Width > 0 && x.Height > 0 ? x : r; }
  // (10-12-2026, el usuario: «en Netflix hay un círculo azul que se mueve por sitios vacíos y no por donde debería») con la mejora de
  // imagen la consola enseña la app ampliada, encima de ella: el recuadro va donde se ve cada cosa, no donde está en la ventana de verdad
  // (WebTop.Map, Apps.cs). Sin la mejora, igual que antes
  static volatile bool mapped;   // (lo de la última lectura: con la mejora, FromPoint da la consola, no la app: Seen no sirve)
  static Rectangle Shown(Rectangle r) {
    Rectangle S, D; if (!WebTop.Map(win, out S, out D)) return r;
    double k = Math.Min((double)D.Width / S.Width, (double)D.Height / S.Height);
    double ox = D.X + (D.Width - S.Width * k) / 2, oy = D.Y + (D.Height - S.Height * k) / 2;
    var m = new Rectangle((int)Math.Round(ox + (r.X - S.X) * k), (int)Math.Round(oy + (r.Y - S.Y) * k), (int)Math.Round(r.Width * k), (int)Math.Round(r.Height * k));
    var img = new Rectangle((int)Math.Round(ox), (int)Math.Round(oy), (int)Math.Round(S.Width * k), (int)Math.Round(S.Height * k));
    var x = Rectangle.Intersect(m, img); return x.Width > 0 && x.Height > 0 ? x : m;
  }
  static void Select(Item it, bool focus) {
    cur = it;
    if (it == null) { Ring.Off(); return; }
    if (focus && it.Focusable) {
      // (con el foco en ella, Intro, Espacio o la tecla de menú van a ella; y la app la trae a la vista si estaba medio fuera)
      try { it.E.SetFocus(); } catch { }
      Thread.Sleep(25);
      try { var b = it.E.Current.BoundingRectangle; if (Ok(b)) { var r = R(b); if (r != it.R) { it.R = r; itemsAt = DateTime.MinValue; } } } catch { }
    }
    last = Center(it.R); hasLast = true;
    Ring.Show(Shown(Clip(it.R)));
  }

  // ---------- moverse: lo más cercano hacia ese lado (antes lo de la misma fila o columna) ----------
  // Hacia un lado cuenta lo que empieza pasado el borde de la elegida (con un poco de margen) y lo de dentro de ella (de una fila, su
  // botón de «más»). Así, desde la portada de la lista de la izquierda, a la derecha se va al centro y no a la fila de abajo, que
  // empieza más a la izquierda. De lo que valga, el primero que se vea de verdad (no tapado por la barra de arriba o un menú)
  static Item Best(char d) {
    Rectangle a = cur.R; Point ca = Center(a);
    var cands = new List<KeyValuePair<double, Item>>();
    foreach (var it in items) {
      if (ReferenceEquals(it, cur)) continue;
      var r = it.R;
      if (r.Contains(a)) continue;   // (lo que contiene a la elegida: su fila, su tarjeta, su lista)
      Point cb = Center(r); int dx = cb.X - ca.X, dy = cb.Y - ca.Y;
      bool inner = a.Contains(r);
      int tol = Math.Min(a.Width, r.Width) / 4, tolV = Math.Min(a.Height, r.Height) / 4;
      bool ok = d == 'l' ? dx < -6 && (inner || r.Right <= a.Left + tol) : d == 'r' ? dx > 6 && (inner || r.Left >= a.Right - tol)
              : d == 'u' ? dy < -6 && (inner || r.Bottom <= a.Top + tolV) : dy > 6 && (inner || r.Top >= a.Bottom - tolV);
      if (!ok) continue;
      double gap, off, score;
      if (d == 'l' || d == 'r') {
        gap = d == 'r' ? r.Left - a.Right : a.Left - r.Right; if (gap < 0) gap = Math.Abs(dx) / 4.0;
        int ov = Math.Min(r.Bottom, a.Bottom) - Math.Max(r.Top, a.Top);
        off = ov > 0 ? 0 : -ov;
        score = gap + off * 3 + Math.Abs(dy) * 0.15 + Math.Abs(dx) * 0.01;
      } else {
        gap = d == 'd' ? r.Top - a.Bottom : a.Top - r.Bottom; if (gap < 0) gap = Math.Abs(dy) / 4.0;
        int ov = Math.Min(r.Right, a.Right) - Math.Max(r.Left, a.Left);
        off = ov > 0 ? 0 : -ov;
        score = gap + off * 2 + Math.Abs(dx) * 0.1;
      }
      cands.Add(new KeyValuePair<double, Item>(score, it));
    }
    cands.Sort((x, y) => x.Key.CompareTo(y.Key));
    for (int i = 0; i < cands.Count && i < 6; i++) if (Seen(cands[i].Value)) return cands[i].Value;
    return cands.Count > 0 ? cands[0].Value : null;
  }
  // ¿Se ve de verdad? Lo que hay en su centro es ella o algo suyo (y no la barra de arriba, un menú o un diálogo que la tapan)
  static bool Seen(Item it) {
    if (mapped) return true;
    try {
      var c = Center(Clip(it.R));
      var e = AutomationElement.FromPoint(new System.Windows.Point(c.X, c.Y));
      if (e == null) return true;
      if (it.Rid != null && Same(e.GetRuntimeId(), it.Rid)) return true;
      var b = e.Current.BoundingRectangle;
      return !Ok(b) || it.R.Contains(R(b));
    } catch { return true; }
  }
  static void DoMove(char d) {
    if (!Fresh(false)) return;
    if (cur == null) { Pick(false); return; }
    var best = Best(d);
    if (best == null && (d == 'u' || d == 'd')) {
      // (al final de lo que se ve: se desplaza y se mira otra vez)
      Wheel(d == 'd' ? -360 : 360); Thread.Sleep(260);
      if (!Fresh(true)) return;
      if (cur == null) { Pick(false); return; }
      best = Best(d);
    }
    if (best != null) Select(best, true); else Ring.Bump(d);
  }

  // ---------- pulsar ----------
  static bool Editable(Item it) {
    if (it.Ct == ControlType.Edit.Id) return true;
    // (10-12-2026, el usuario: «al escribir el código de Netflix del correo no abre el teclado») un campo de números (Spinner) en el que se
    // escribe también es un campo de texto: con Ⓐ, el teclado
    if (it.Ct != ControlType.ComboBox.Id && it.Ct != ControlType.Spinner.Id) return false;
    try { object p; return it.E.TryGetCurrentPattern(ValuePattern.Pattern, out p) && !((ValuePattern)p).Current.IsReadOnly; } catch { return false; }
  }
  static void DoPress() {
    if (!Fresh(false)) return;
    if (cur == null) { Pick(false); return; }
    var it = cur; object p; string how = null;
    var f0 = FocusRid(); var before = new HashSet<string>(); foreach (var x in items) if (x.Rid != null) before.Add(string.Join(".", x.Rid));
    try {
      if (Editable(it)) { try { it.E.SetFocus(); } catch { } Thread.Sleep(60); Osk.Show(IntPtr.Zero, Shown(Clip(it.R))); return; }   // (un campo de texto: el teclado)
      if (it.E.TryGetCurrentPattern(InvokePattern.Pattern, out p)) { ((InvokePattern)p).Invoke(); how = "invoke"; }
      else if (it.E.TryGetCurrentPattern(TogglePattern.Pattern, out p)) { ((TogglePattern)p).Toggle(); how = "toggle"; }
      else if (it.E.TryGetCurrentPattern(ExpandCollapsePattern.Pattern, out p)) {
        var ec = (ExpandCollapsePattern)p; if (ec.Current.ExpandCollapseState == ExpandCollapseState.Collapsed) ec.Expand(); else ec.Collapse(); how = "expand";
      }
      else if (it.E.TryGetCurrentPattern(SelectionItemPattern.Pattern, out p)) { ((SelectionItemPattern)p).Select(); how = "select"; }
    } catch { how = null; }
    if (how == null) {
      // (si no se deja pulsar así, como una persona: Intro con el foco en ella o, si no se puede enfocar, un clic en su centro)
      if (it.Focusable) { try { it.E.SetFocus(); } catch { } Thread.Sleep(30); Key(0x0D, false); }
      else Click(Clip(it.R));
    }
    // (lo que cambie en la app -otra página, un menú-: se vuelve a leer. Si la app ha movido el foco a algo nuevo -un menú que se abre,
    // un diálogo- o a un campo de texto -Buscar-, el recuadro va allí; con el campo de texto, también el teclado, como en una consola)
    Thread.Sleep(380);
    if (!Fresh(true)) return;
    int[] fr; var f = FocusItem(out fr);
    bool moved = fr != null && !Same(fr, f0);
    if (moved && f != null && !ReferenceEquals(f, cur) && (f.Rid == null || !before.Contains(string.Join(".", f.Rid)) || Editable(f))) {
      Select(f, false);
      if (Editable(f)) Osk.Show(IntPtr.Zero, Shown(Clip(f.R)));
    }
    else if (cur == null) Pick(false); else Ring.Show(Shown(Clip(cur.R)));
  }
  // Lo que tiene el foco de la app, entre lo elegible (null si no está)
  static Item FocusItem() { int[] rid; return FocusItem(out rid); }
  static Item FocusItem(out int[] rid) {
    rid = null;
    try {
      var f = AutomationElement.FocusedElement; if (f == null) return null;
      rid = f.GetRuntimeId();
      foreach (var it in items) if (Same(it.Rid, rid)) return it;
      var b = f.Current.BoundingRectangle; if (!Ok(b)) return null; var r = R(b);
      foreach (var it in items) if (it.R == r) return it;
    } catch { }
    return null;
  }
  static int[] FocusRid() { try { var f = AutomationElement.FocusedElement; return f == null ? null : f.GetRuntimeId(); } catch { return null; } }

  // ---------- desplazar: la rueda, mandada a lo que hay bajo el recuadro (sin mover el cursor) ----------
  static void Wheel(int units) {
    var W = WinRect(); if (W.IsEmpty) return;
    Point c = cur != null ? Center(Clip(cur.R)) : Center(W);
    IntPtr t = WindowFromPoint(new PT { X = c.X, Y = c.Y });
    if (t == IntPtr.Zero || GetAncestor(t, 2) != GetAncestor(win, 2)) t = win;
    PostMessage(t, 0x020A, new IntPtr(units << 16), new IntPtr(((c.Y & 0xFFFF) << 16) | (c.X & 0xFFFF)));
  }
  // (tras Tab, Esc, atrás…: el recuadro va a lo que tenga el foco; si no hay nada con foco a la vista, se queda donde estaba o en lo más cercano)
  // (f0: el foco de antes. Si no ha cambiado -con algo que no coge el foco elegido, el foco sigue en lo de antes-, el recuadro no salta)
  static void FollowFocus(int[] f0) {
    if (!Fresh(true)) return;
    int[] fr; var it = FocusItem(out fr);
    if (it != null && fr != null && !Same(fr, f0)) { Select(it, false); return; }
    if (cur == null) Pick(false); else Ring.Show(Shown(Clip(cur.R)));
  }
  // (las teclas y los clics, solo con la app de verdad delante: si no, irían a otra ventana)
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  static bool Front() { IntPtr f = GetForegroundWindow(); return f != IntPtr.Zero && win != IntPtr.Zero && GetAncestor(f, 2) == GetAncestor(win, 2); }
  static void Key(byte vk, bool ext) { if (!Front()) return; uint f = ext ? 1u : 0u; keybd_event(vk, 0, f, Inj.Mark); keybd_event(vk, 0, f | 2, Inj.Mark); }
  static void Click(Rectangle r) {
    if (!Front()) return;
    PT old; GetCursorPos(out old);
    var c = Center(r); SetCursorPos(c.X, c.Y); Thread.Sleep(30);
    mouse_event(0x0002, 0, 0, 0, Inj.Mark); Thread.Sleep(45); mouse_event(0x0004, 0, 0, 0, Inj.Mark); Thread.Sleep(30);
    SetCursorPos(old.X, old.Y);
  }

  // ---------- prueba sin mando: «pad.exe --navtest <hwnd> <órdenes>» (u d l r a s+ s- y w=espera) ----------
  static int shots;
  [DllImport("gdi32.dll")] static extern bool BitBlt(IntPtr d, int x, int y, int w, int h, IntPtr s, int sx, int sy, int op);
  [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr h);
  [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr h, IntPtr dc);
  public static void Test(IntPtr h, string[] cmds) {
    try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch { }   // (las coordenadas de la prueba, las de verdad, como las del hilo de Nav)
    Enter(h); Thread.Sleep(900);
    Console.WriteLine("empieza: " + Desc());
    foreach (string c in cmds) {
      if (c == "w") { Thread.Sleep(700); continue; }
      if (c.StartsWith("=")) {   // (=Nombre: elige lo que se llama así)
        string want = c.Substring(1).Replace('_', ' ');
        Post(() => { Fresh(true); foreach (var it in items) if (it.Name.StartsWith(want)) { Select(it, false); break; } });
        for (int i = 0; i < 100 && q.Count > 0; i++) Thread.Sleep(20); Thread.Sleep(300);
        Console.WriteLine(c + " -> " + Desc()); continue;
      }
      if (c == "front") {   // (la ventana delante, como hace pad.exe: Alt con una tecla muda en medio)
        keybd_event(0x12, 0, 0, Inj.Mark); keybd_event(0xE8, 0, 0, Inj.Mark); keybd_event(0xE8, 0, 2, Inj.Mark); keybd_event(0x12, 0, 2, Inj.Mark);
        SetForegroundWindow(h); Thread.Sleep(500); Console.WriteLine("front: " + Front()); continue;
      }
      if (c == "tab") { KeyFollow(0, 0x09, false); for (int i = 0; i < 100 && q.Count > 0; i++) Thread.Sleep(20); Thread.Sleep(300); Console.WriteLine(c + " -> " + Desc()); continue; }
      if (c == "esc") { KeyFollow(0, 0x1B, false); for (int i = 0; i < 100 && q.Count > 0; i++) Thread.Sleep(20); Thread.Sleep(300); Console.WriteLine(c + " -> " + Desc()); continue; }
      if (c == "osk?") { Console.WriteLine("teclado: " + (Osk.On ? "abierto" : "cerrado")); continue; }
      // (prueba de la mejora de imagen: la ventana como «la app con la mejora», como hace Playnido con «webtop <hwnd>»)
      if (c == "webtop") { WebTop.Set(h.ToInt64().ToString()); Thread.Sleep(500); Rectangle S, D; Console.WriteLine("webtop: " + (WebTop.Map(h, out S, out D) ? "capturado " + S + " -> enseñado en " + D : "sin la ventana del motor")); continue; }
      if (c == "webtop0") { WebTop.Set("0"); Thread.Sleep(300); Console.WriteLine("webtop: fin"); continue; }
      // (prueba: foto de donde la consola enseña la app, con el recuadro y el teclado encima; a %TEMP%\playnido-navshot-N.png)
      if (c == "shot") {
        Rectangle S, D; if (!WebTop.Map(h, out S, out D)) { Console.WriteLine("shot: sin la ventana del motor"); continue; }
        var R = Rectangle.Inflate(D, 24, 24);
        using (var b = new Bitmap(R.Width, R.Height)) {
          using (var g = Graphics.FromImage(b)) { IntPtr dd = g.GetHdc(), sd = GetDC(IntPtr.Zero); BitBlt(dd, 0, 0, R.Width, R.Height, sd, R.X, R.Y, 0x00CC0020 | 0x40000000); ReleaseDC(IntPtr.Zero, sd); g.ReleaseHdc(dd); }   // (SRCCOPY | CAPTUREBLT: también las ventanas por capas, como el recuadro)
          string f = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "playnido-navshot-" + (++shots) + ".png"); b.Save(f); Console.WriteLine("shot: " + f);
        }
        continue;
      }
      if (c == "dump") { Post(Dump); for (int i = 0; i < 100 && q.Count > 0; i++) Thread.Sleep(20); Thread.Sleep(300); continue; }
      if (c == "a") Press(); else if (c == "s+" || c == "s-") { for (int i = 0; i < 6; i++) { Scroll(c == "s+" ? 120 : -120); Thread.Sleep(40); } Settle(); } else if (c.Length == 1) Move(c[0]);
      for (int i = 0; i < 100 && q.Count > 0; i++) Thread.Sleep(20);
      Thread.Sleep(c == "a" ? 900 : 350);
      Console.WriteLine(c + " -> " + Desc());
    }
    Leave(); Thread.Sleep(400);
  }
  public static string TestDesc() { for (int i = 0; i < 150 && q.Count > 0; i++) Thread.Sleep(20); return Desc(); }
  public static void TestFront(IntPtr h) {
    keybd_event(0x12, 0, 0, Inj.Mark); keybd_event(0xE8, 0, 0, Inj.Mark); keybd_event(0xE8, 0, 2, Inj.Mark); keybd_event(0x12, 0, 2, Inj.Mark);
    SetForegroundWindow(h); Thread.Sleep(400);
  }
  // (prueba: con la mejora de imagen, dónde va el recuadro)
  static string DescMap(Item c) { Rectangle S, D; if (!WebTop.Map(win, out S, out D)) return ""; var m = Shown(Clip(c.R)); return "{recuadro en " + m.X + "," + m.Y + " " + m.Width + "x" + m.Height + "} "; }
  // (prueba: lo que se ve en la ventana, sin los nombres -pueden ser datos de la persona-)
  static void Dump() {
    Fresh(true);
    foreach (var it in items) Console.WriteLine("  " + ControlType.LookupById(it.Ct).ProgrammaticName.Replace("ControlType.", "") + " " + it.R.X + "," + it.R.Y + " " + it.R.Width + "x" + it.R.Height + " fw=" + it.Fw + " id=" + (it.Aid.Length > 24 ? it.Aid.Substring(0, 24) : it.Aid) + (it.Focusable ? " foco" : "") + " len=" + it.Name.Length);
  }
  static string Desc() { var c = cur; return c == null ? "(nada)" : DescMap(c) + c.Name.Replace("\n", " ") + " [" + ControlType.LookupById(c.Ct).ProgrammaticName.Replace("ControlType.", "") + " " + c.R.X + "," + c.R.Y + " " + c.R.Width + "x" + c.R.Height + "] de " + items.Count; }
}

// ---------- el recuadro de lo elegido: encima de la app, sin quitarle el foco ni los clics ----------
sealed class Ring : Form {
  [DllImport("user32.dll")] static extern bool UpdateLayeredWindow(IntPtr h, IntPtr dst, ref PT pos, ref SZ size, IntPtr src, ref PT srcPos, int key, ref BLEND b, int flags);
  [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr h);
  [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr h, IntPtr dc);
  [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
  [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
  [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc, IntPtr o);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr o);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int n);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint f);
  [StructLayout(LayoutKind.Sequential)] struct PT { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] struct SZ { public int W, H; }
  [StructLayout(LayoutKind.Sequential, Pack = 1)] struct BLEND { public byte Op, Flags, Alpha, Format; }

  static Ring me; static Thread ui;
  Rectangle shown = Rectangle.Empty, from, to; DateTime at; int dur; bool vis;
  readonly System.Windows.Forms.Timer t = new System.Windows.Forms.Timer { Interval = 15 };

  static void Ensure() {
    if (ui != null) return;
    ui = new Thread(() => {
      try { Nav.SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch { }
      me = new Ring(); Application.Run(me);
    }) { IsBackground = true, Name = "ring" };
    ui.SetApartmentState(ApartmentState.STA); ui.Start();
    for (int i = 0; i < 100 && (me == null || !me.IsHandleCreated); i++) Thread.Sleep(20);
  }
  public static void Show(Rectangle r) {
    if (r.Width <= 0 || r.Height <= 0) { Off(); return; }
    Ensure(); if (me == null) return;
    try { me.BeginInvoke((Action)(() => me.Go(r, 110))); } catch { }
  }
  // (10-12-2026) otra vez encima de todo (la consola con la mejora se pone encima al subirla: WebTop, Apps.cs)
  public static void Raise() {
    if (me == null) return;
    try { me.BeginInvoke((Action)(() => { if (me.vis) SetWindowPos(me.Handle, new IntPtr(-1), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010); })); } catch { }
  }
  public static void Off() {
    if (me == null) return;
    try { me.BeginInvoke((Action)(() => { me.t.Stop(); me.shown = Rectangle.Empty; me.vis = false; ShowWindow(me.Handle, 0); })); } catch { }
  }
  // (sin nada hacia ese lado: un pequeño rebote, como en Playnido)
  public static void Bump(char d) {
    if (me == null) return;
    try { me.BeginInvoke((Action)(() => {
      if (me.shown.IsEmpty) return; var s = me.shown; int k = Math.Max(6, s.Height / 14);
      var o = d == 'l' ? new Point(-k, 0) : d == 'r' ? new Point(k, 0) : d == 'u' ? new Point(0, -k) : new Point(0, k);
      var b = s; b.Offset(o); me.from = b; me.to = s; me.at = DateTime.UtcNow; me.dur = 170; me.t.Start(); me.Step();
    })); } catch { }
  }
  Ring() {
    FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; StartPosition = FormStartPosition.Manual; TopMost = true;
    t.Tick += (s, e) => Step();
    var h = Handle;   // (crea la ventana ya)
  }
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams { get { var p = base.CreateParams; p.ExStyle |= 0x08000000 | 0x00000008 | 0x00000080 | 0x00000020 | 0x00080000; return p; } }   // NOACTIVATE, TOPMOST, TOOLWINDOW, TRANSPARENT, LAYERED
  void Go(Rectangle r, int ms) {
    from = shown.IsEmpty ? r : shown; to = r; at = DateTime.UtcNow; dur = ms;
    Step(); t.Start();
  }
  void Step() {
    double k = dur <= 0 ? 1 : Math.Min(1, (DateTime.UtcNow - at).TotalMilliseconds / dur);
    double e = 1 - Math.Pow(1 - k, 3);
    var r = new Rectangle((int)(from.X + (to.X - from.X) * e), (int)(from.Y + (to.Y - from.Y) * e), (int)(from.Width + (to.Width - from.Width) * e), (int)(from.Height + (to.Height - from.Height) * e));
    Draw(r); shown = r;
    if (k >= 1) t.Stop();
  }
  void Draw(Rectangle r) { try { Draw2(r); } catch { } }
  void Draw2(Rectangle r) {
    var sc = Screen.FromRectangle(r).Bounds;
    float u = Math.Max(1f, sc.Height / 1080f);   // (el grosor, a la escala de esa pantalla)
    int bw = Math.Max(3, (int)(4 * u));
    // (un poco separado de lo elegido: así tapa las esquinas del borde que dibujan algunas apps -Spotify- al darle el foco, que asomaban
    // por fuera de las esquinas redondas)
    float rad = Math.Min(Math.Min(r.Width, r.Height) / 2f, 12 * u);
    int gap = (int)(rad * 0.35f + 2 * u);
    int pad = gap + bw + (int)(8 * u) + 2;
    int W = r.Width + pad * 2, H = r.Height + pad * 2;
    if (W <= 0 || H <= 0 || W > 16000 || H > 16000) return;
    using (var bmp = new Bitmap(W, H, PixelFormat.Format32bppArgb)) {
      using (var g = Graphics.FromImage(bmp)) {
        g.SmoothingMode = SmoothingMode.AntiAlias; g.Clear(Color.Transparent);
        float o = gap + bw / 2f;
        var ring = new RectangleF(pad - o, pad - o, r.Width + o * 2, r.Height + o * 2);
        float rr = rad + o;
        // (brillo suave alrededor y el borde, como el de Playnido y el de las tiendas)
        for (int i = 4; i >= 1; i--)
          using (var p = new Pen(Color.FromArgb(18 + (4 - i) * 10, 122, 162, 255), bw + i * 3 * u)) using (var gp = Round(ring, rr)) g.DrawPath(p, gp);
        using (var p = new Pen(Color.FromArgb(255, 122, 162, 255), bw)) using (var gp = Round(ring, rr)) g.DrawPath(p, gp);
      }
      IntPtr sdc = GetDC(IntPtr.Zero), mdc = CreateCompatibleDC(sdc), hb = IntPtr.Zero, old = IntPtr.Zero;
      try {
        hb = bmp.GetHbitmap(Color.FromArgb(0)); old = SelectObject(mdc, hb);
        var pos = new PT { X = r.X - pad, Y = r.Y - pad }; var size = new SZ { W = W, H = H }; var src = new PT();
        var bl = new BLEND { Op = 0, Flags = 0, Alpha = 255, Format = 1 };
        UpdateLayeredWindow(Handle, sdc, ref pos, ref size, mdc, ref src, 0, ref bl, 2);
      } finally {
        if (old != IntPtr.Zero) SelectObject(mdc, old);
        if (hb != IntPtr.Zero) DeleteObject(hb);
        DeleteDC(mdc); ReleaseDC(IntPtr.Zero, sdc);
      }
    }
    if (!vis) { vis = true; ShowWindow(Handle, 4); }   // SW_SHOWNOACTIVATE
    SetWindowPos(Handle, new IntPtr(-1), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010);   // (encima de todo, sin quitar el foco)
  }
  static GraphicsPath Round(RectangleF b, float rad) {
    var gp = new GraphicsPath(); float d = Math.Max(1, rad * 2);
    if (d > b.Width) d = b.Width; if (d > b.Height) d = b.Height;
    gp.AddArc(b.Left, b.Top, d, d, 180, 90); gp.AddArc(b.Right - d, b.Top, d, d, 270, 90);
    gp.AddArc(b.Right - d, b.Bottom - d, d, d, 0, 90); gp.AddArc(b.Left, b.Bottom - d, d, d, 90, 90);
    gp.CloseFigure(); return gp;
  }
}

// ---------- los textos que se ven (pistas, teclado): en el idioma de Playnido ----------
// Playnido los manda al arrancar pad.exe: «txt <clave> <texto en base64>». Sin ellos, en español.
static class Tx {
  static readonly Dictionary<string, string> d = new Dictionary<string, string>();
  public static void Set(string arg) {
    int i = (arg ?? "").IndexOf(' '); if (i <= 0) return;
    try { string v = Encoding.UTF8.GetString(Convert.FromBase64String(arg.Substring(i + 1).Trim())); lock (d) d[arg.Substring(0, i)] = v; } catch { }
  }
  public static string T(string k, string def) { lock (d) { string v; return d.TryGetValue(k, out v) && v.Length > 0 ? v : def; } }
}
}
