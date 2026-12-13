// Ventanas de Windows (un PowerShell que se queda abierto): qué ventana está delante, qué ventanas hay,
// minimizar una, traerla al frente y pulsar teclas en ella. Lo usa Playnido para:
//  - que al abrir un juego no se vea Steam en grande (se minimiza su ventana principal) y saber cuándo sale el juego;
//  - manejar con el mando el diálogo de instalar de Steam (A = Intro, B = Esc, cruceta = Tab).
const { spawn } = require('child_process');
const nx = require('./nxhelper');

const CS = `
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class NxW {
  delegate bool EP(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EP f, IntPtr l);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte sc, uint fl, UIntPtr ex);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RC r);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint a, bool i, uint pid);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, int f, StringBuilder s, ref int n);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  public struct RC { public int L, T, R, B; }
  static Dictionary<uint, string> paths = new Dictionary<uint, string>();
  static string PathOf(uint pid) {
    string p; if (paths.TryGetValue(pid, out p)) return p;
    p = ""; IntPtr h = OpenProcess(0x1000, false, pid);
    if (h != IntPtr.Zero) { var sb = new StringBuilder(1024); int n = 1024; if (QueryFullProcessImageName(h, 0, sb, ref n)) p = sb.ToString(); CloseHandle(h); }
    if (paths.Count > 500) paths.Clear();
    paths[pid] = p; return p;
  }
  static string Info(IntPtr h) {
    if (h == IntPtr.Zero) return "";
    uint pid; GetWindowThreadProcessId(h, out pid);
    var sb = new StringBuilder(512); GetWindowText(h, sb, 512); RC r; GetWindowRect(h, out r);
    return h.ToInt64() + "\\t" + pid + "\\t" + PathOf(pid) + "\\t" + (r.R - r.L) + "\\t" + (r.B - r.T) + "\\t" + (IsIconic(h) ? 1 : 0) + "\\t" + sb.ToString().Replace("\\t", " ").Replace("\\n", " ").Replace("\\r", " ");
  }
  public static string Fg() { return Info(GetForegroundWindow()); }
  public static string List() {
    var o = new List<string>();
    EnumWindows((h, l) => {
      if (IsWindowVisible(h) && (GetWindowLong(h, -20) & 0x80) == 0 && GetWindowTextLengthOk(h)) o.Add(Info(h));
      return true;
    }, IntPtr.Zero);
    return string.Join("\\u001e", o);
  }
  // (modo consola, esconder lo que sale solo: también las ventanitas sin título o de herramientas -avisos de Fan Control y similares-;
  // no las capas transparentes que no reciben clics, como los overlays de NVIDIA o de Steam, ni las ocultas por Windows)
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int n);
  // (el usuario: «se siguen abriendo ventanas pequeñas como la de Fan Control») los avisos de esos programas suelen ser ventanas que no
  // cogen el foco (WS_EX_NOACTIVATE) y se saltaban: ahora también salen, con su estilo y posición, para que Playnido decida
  // (tool|estilo extendido en hex|x|y + la info de siempre)
  // (12-12-2026, el usuario: «se sigue abriendo la ventana de Fan Control en mi otro PC») Fan Control, MSI Afterburner, HWiNFO… van como
  // administrador, y Windows no deja que un programa sin esos permisos esconda ni minimice sus ventanas (ShowWindow da «acceso denegado»;
  // comprobado con MSI Afterburner el 12-12-2026). Ahora se sabe de entrada (el proceso va elevado: su TokenElevation) para no perder
  // intentos y taparla al momento. Un proceso que no se deja mirar (protegido): no se sabe, 0
  [DllImport("advapi32.dll")] static extern bool OpenProcessToken(IntPtr p, uint a, out IntPtr t);
  [DllImport("advapi32.dll")] static extern bool GetTokenInformation(IntPtr t, int c, out int v, int n, out int r);
  static Dictionary<uint, bool> elev = new Dictionary<uint, bool>();
  static bool meElev = false, meElevKnown = false;
  static bool ElevOf(uint pid) {
    bool e; if (elev.TryGetValue(pid, out e)) return e;
    e = false; IntPtr p = OpenProcess(0x1000, false, pid);
    if (p != IntPtr.Zero) { IntPtr t; if (OpenProcessToken(p, 8, out t)) { int v, r; if (GetTokenInformation(t, 20, out v, 4, out r)) e = v != 0; CloseHandle(t); } CloseHandle(p); }
    if (elev.Count > 500) elev.Clear();
    elev[pid] = e; return e;
  }
  [DllImport("kernel32.dll")] static extern uint GetCurrentProcessId();
  // (va elevado y este programa no: no se le puede esconder -ShowWindow-, pero sí minimizar: Min)
  static bool Untouchable(uint pid) {
    if (!meElevKnown) { meElev = ElevOf(GetCurrentProcessId()); meElevKnown = true; }
    return !meElev && ElevOf(pid);
  }
  public static string ListX() {
    var o = new List<string>();
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      int ex = GetWindowLong(h, -20); int ck; if (DwmGetWindowAttribute(h, 14, out ck, 4) == 0 && ck != 0) return true;
      if ((ex & 0x20) != 0) return true;   // (WS_EX_TRANSPARENT: capas que no reciben clics, como los overlays)
      bool tool = (ex & 0x80) != 0 || !GetWindowTextLengthOk(h);
      RC r; GetWindowRect(h, out r);
      uint pid; GetWindowThreadProcessId(h, out pid);
      o.Add((tool ? "1" : "0") + "|" + ex.ToString("x") + "|" + r.L + "|" + r.T + "|" + (Untouchable(pid) ? "1" : "0") + "\\t" + Info(h));
      return true;
    }, IntPtr.Zero);
    return string.Join("\\u001e", o);
  }
  // En qué pantalla está una ventana: su número contando de izquierda a derecha (como main.js sortedDisplays y pad.exe place)
  delegate bool MonEnum(IntPtr m, IntPtr dc, ref RC r, IntPtr d);
  [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, MonEnum f, IntPtr d);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint f);
  public static string Mon(long v) {
    var mons = new List<KeyValuePair<IntPtr, RC>>();
    EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (IntPtr m, IntPtr dc, ref RC r, IntPtr d) => { mons.Add(new KeyValuePair<IntPtr, RC>(m, r)); return true; }, IntPtr.Zero);
    mons.Sort((a, b) => a.Value.L != b.Value.L ? a.Value.L.CompareTo(b.Value.L) : a.Value.T.CompareTo(b.Value.T));
    IntPtr cur = MonitorFromWindow(new IntPtr(v), 2);
    for (int i = 0; i < mons.Count; i++) if (mons[i].Key == cur) return i.ToString();
    return "";
  }
  // (12-12-2026) una ventana colgada (un juego que «No responde», uno en pausa) no contesta: ShowWindow y BringWindowToTop se quedaban esperándola
  // y, con ellas, este ayudante entero: cada orden siguiente (qué hay delante, la lista de ventanas) acababa a los 8 s sin respuesta, una tras otra.
  // Sin contestar en 150 ms, se le pide sin esperar
  [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr h, int c);
  [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr h, uint m, IntPtr w, IntPtr l, uint f, uint ms, out IntPtr r);
  static bool Hung(IntPtr h) { IntPtr r; return SendMessageTimeout(h, 0, IntPtr.Zero, IntPtr.Zero, 0x0002, 150, out r) == IntPtr.Zero; }   // (WM_NULL, SMTO_ABORTIFHUNG)
  static void Show(IntPtr h, int c) { if (Hung(h)) ShowWindowAsync(h, c); else ShowWindow(h, c); }
  public static void Hide(long h) { Show(new IntPtr(h), 0); }
  static bool GetWindowTextLengthOk(IntPtr h) { var sb = new StringBuilder(2); return GetWindowText(h, sb, 2) > 0; }
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  // (12-12-2026, el usuario: «al abrir juegos sigue apareciéndome la ventana de Fan Control delante») ShowWindow no puede con las que van como
  // administrador (acceso denegado), pero el mensaje de su botón de minimizar sí les llega: es como las minimiza la barra de tareas, que tampoco
  // es administrador (comprobado con el Administrador de tareas elevado). Solo minimizarla: el programa sigue en marcha, con lo suyo
  public static void Min(long h) { IntPtr w = new IntPtr(h); Show(w, 6); if (!IsIconic(w)) PostMessage(w, 0x0112, (IntPtr)0xF020, IntPtr.Zero); }
  public static void Max(long h) { Show(new IntPtr(h), 3); }
  public static void Close(long h) { PostMessage(new IntPtr(h), 0x10, IntPtr.Zero, IntPtr.Zero); }
  public static void Front(long v) {
    IntPtr h = new IntPtr(v); bool hung = Hung(h);
    if (IsIconic(h)) { if (hung) ShowWindowAsync(h, 9); else ShowWindow(h, 9); }
    keybd_event(0x12, 0, 0, (UIntPtr)0x504E4431u); keybd_event(0xE8, 0, 0, (UIntPtr)0x504E4431u); keybd_event(0xE8, 0, 2, (UIntPtr)0x504E4431u); keybd_event(0x12, 0, 2, (UIntPtr)0x504E4431u);   // (Alt: Windows deja cambiar la ventana de delante)
    if (!hung) BringWindowToTop(h);
    SetForegroundWindow(h);
  }
  public static void Key(int vk, bool shift) {
    if (shift) keybd_event(0x10, 0, 0, (UIntPtr)0x504E4431u);
    keybd_event((byte)vk, 0, 0, (UIntPtr)0x504E4431u); keybd_event((byte)vk, 0, 2, (UIntPtr)0x504E4431u);
    if (shift) keybd_event(0x10, 0, 2, (UIntPtr)0x504E4431u);
  }
}`;

const PS = `$ErrorActionPreference='SilentlyContinue'; [Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -TypeDefinition @'
${CS}
'@
[Console]::Out.WriteLine('<0' + [char]9 + 'ready'); [Console]::Out.Flush()
while ($true) {
  $l = [Console]::In.ReadLine(); if ($l -eq $null) { break }
  $p = $l.Split([char]9); $r = ''
  try {
    switch ($p[1]) {
      'fg' { $r = [NxW]::Fg() }
      'list' { $r = [NxW]::List() }
      'listx' { $r = [NxW]::ListX() }
      'hide' { [NxW]::Hide([long]$p[2]) }
      'mon' { $r = [NxW]::Mon([long]$p[2]) }
      'min' { [NxW]::Min([long]$p[2]) }
      'close' { [NxW]::Close([long]$p[2]) }
      'max' { [NxW]::Max([long]$p[2]) }
      'front' { [NxW]::Front([long]$p[2]) }
      'key' { [NxW]::Key([int]$p[2], $p[3] -eq '1') }
    }
  } catch {}
  [Console]::Out.WriteLine('<' + $p[0] + [char]9 + $r); [Console]::Out.Flush()
}`;

let ps = null, buf = '', seq = 0;
const waiting = new Map();
function start() {
  // (nxhelper.exe: el mismo C# sin PowerShell, ~60 MB menos; si no está, PowerShell)
  // (12-12-2026: si Windows o el antivirus no dejan abrirlo, o se cierra sin haber dicho nada, con PowerShell; antes cada orden fallaba)
  const exe = nx.exe(); let p = null, vivo = false;
  try { p = exe ? spawn(exe, ['ww'], { windowsHide: true }) : spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(PS, 'utf16le').toString('base64')], { windowsHide: true }); }
  catch (e) { ps = null; if (exe && nx.broke(e)) start(); return; }
  ps = p;
  // (si se cierra -o no llega a abrirse- se suelta lo que esperaba y la próxima orden abre otro; escribirle mientras se cierra
  // daba EPIPE en error.log)
  buf = '';
  const gone = () => { if (ps !== p) return; ps = null; buf = ''; for (const cb of waiting.values()) cb(''); waiting.clear(); };
  p.on('error', e => { if (exe) nx.broke(e); gone(); });
  p.stdin.on('error', () => {});
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', d => {
    if (ps !== p) return;
    buf += d; vivo = true;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1);
      if (line[0] !== '<') continue;
      const tab = line.indexOf('\t'), id = line.slice(1, tab), cb = waiting.get(id);
      if (cb) { waiting.delete(id); cb(line.slice(tab + 1)); }
    }
  });
  p.on('exit', () => { if (exe && !vivo && ps === p) nx.broke(); gone(); });
}
function cmd(...a) {
  if (ps && (ps.stdin.destroyed || ps.stdin.writableEnded)) { const old = ps; ps = null; try { old.kill(); } catch {} for (const cb of waiting.values()) cb(''); waiting.clear(); }
  if (!ps) start();
  if (!ps) return Promise.resolve('');
  return new Promise(res => {
    const id = String(++seq);
    const t = setTimeout(() => { waiting.delete(id); res(''); }, 8000);
    waiting.set(id, v => { clearTimeout(t); res(v); });
    try { ps.stdin.write([id, ...a].join('\t') + '\n'); } catch { waiting.delete(id); clearTimeout(t); res(''); }
  });
}
const parse = s => { const f = String(s || '').split('\t'); return f.length < 7 ? null : { hwnd: f[0], pid: +f[1], path: f[2], w: +f[3], h: +f[4], min: f[5] === '1', title: f.slice(6).join(' ') }; };

const KEYS = { enter: [0x0D], esc: [0x1B], tab: [0x09], shifttab: [0x09, 1], space: [0x20], left: [0x25], up: [0x26], right: [0x27], down: [0x28], f11: [0x7A] };
module.exports = {
  warm: () => { if (!ps) start(); },
  fg: async () => parse(await cmd('fg')),
  list: async () => String(await cmd('list') || '').split('\u001e').map(parse).filter(Boolean),
  // (con tool: true las de herramientas o sin título)
  // (tool: de herramientas o sin título; noact: no coge el foco -avisos-; top: siempre encima; x, y: dónde está; el: va como
  // administrador y Playnido no -no se la puede esconder ni minimizar-)
  listx: async () => String(await cmd('listx') || '').split('\u001e').map(s => {
    const i = s.indexOf('\t'), w = parse(s.slice(i + 1)); if (!w) return null;
    const [tool, ex, x, y, el] = s.slice(0, i).split('|'), e = parseInt(ex, 16) || 0;
    w.tool = tool === '1'; w.noact = !!(e & 0x8000000); w.top = !!(e & 0x8); w.x = +x || 0; w.y = +y || 0; w.el = el === '1';
    return w;
  }).filter(Boolean),
  hide: h => cmd('hide', h),
  // (la pantalla de una ventana, contando de izquierda a derecha; -1 si no se sabe)
  mon: async h => { const r = String(await cmd('mon', h) || '').trim(); return r === '' ? -1 : +r; },
  minimize: h => cmd('min', h),
  close: h => cmd('close', h),
  maximize: h => cmd('max', h),
  front: h => cmd('front', h),
  key: name => { const k = KEYS[name]; return k ? cmd('key', k[0], k[1] ? '1' : '0') : Promise.resolve(''); },
  stop: () => { try { ps && ps.kill(); } catch {} },
  CS,   // (native/helper/gen.js)
};
