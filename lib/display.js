// Ajustes › Pantalla: resolución, hercios y HDR de cada pantalla, desde Playnido (sin abrir la configuración de Windows).
// (el usuario: «en ajustes, cambiar resoluciones y hercios y activar HDR, pero que sea de la propia app») Con user32: las resoluciones
// y frecuencias que da el controlador de la gráfica (EnumDisplaySettings / ChangeDisplaySettingsEx) y el HDR de Windows («color
// avanzado», DisplayConfigGetDeviceInfo / DisplayConfigSetDeviceInfo). Un cambio de resolución o hercios se deshace solo si no se
// confirma (main.js), como hace Windows.
const { execFile } = require('child_process');

const CS = `
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public static class PnDisp {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct DD { public int cb; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string Name; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string Str; public int Flags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string Id; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string Key; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct DM {
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string DeviceName;
    public short SpecVersion, DriverVersion, Size, DriverExtra; public int Fields;
    public int PosX, PosY, Orientation, FixedOutput;
    public short Color, Duplex, YResolution, TTOption, Collate;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string FormName;
    public short LogPixels; public int BitsPerPel, W, H, DisplayFlags, Hz;
    public int ICMMethod, ICMIntent, MediaType, DitherType, Res1, Res2, PanW, PanH;
  }
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool EnumDisplayDevices(string dev, int i, ref DD d, int flags);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool EnumDisplaySettings(string dev, int mode, ref DM dm);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int ChangeDisplaySettingsEx(string dev, ref DM dm, IntPtr hwnd, int flags, IntPtr p);

  [StructLayout(LayoutKind.Sequential)] struct LUID { public uint Low; public int High; }
  [StructLayout(LayoutKind.Sequential)] struct PSRC { public LUID Adapter; public uint Id; public uint ModeIdx; public uint Status; }
  [StructLayout(LayoutKind.Sequential)] struct RAT { public uint Num, Den; }
  [StructLayout(LayoutKind.Sequential)] struct PTGT { public LUID Adapter; public uint Id; public uint ModeIdx; public int Tech; public int Rot; public int Scal; public RAT Refresh; public int Scan; public int Avail; public uint Status; }
  [StructLayout(LayoutKind.Sequential)] struct PATH { public PSRC Src; public PTGT Tgt; public uint Flags; }
  [StructLayout(LayoutKind.Explicit, Size = 64)] struct MODE { [FieldOffset(0)] public int Type; }
  [StructLayout(LayoutKind.Sequential)] struct HDR { public int Type; public int Size; public LUID Adapter; public uint Id; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct SRCNAME { public HDR H; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string Gdi; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct TGTNAME { public HDR H; public uint Flags; public int Tech; public ushort Man; public ushort Prod; public uint Conn;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 64)] public string Friendly; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string Path; }
  [StructLayout(LayoutKind.Sequential)] struct ACGET { public HDR H; public uint Value; public int Enc; public uint Bits; }
  [StructLayout(LayoutKind.Sequential)] struct ACGET2 { public HDR H; public uint Value; public int Enc; public uint Bits; public int Mode; }
  [StructLayout(LayoutKind.Sequential)] struct ACSET { public HDR H; public uint Value; }
  [DllImport("user32.dll")] static extern int GetDisplayConfigBufferSizes(uint f, out uint np, out uint nm);
  [DllImport("user32.dll")] static extern int QueryDisplayConfig(uint f, ref uint np, [Out] PATH[] p, ref uint nm, [Out] MODE[] m, IntPtr topo);
  [DllImport("user32.dll")] static extern int DisplayConfigGetDeviceInfo(ref SRCNAME r);
  [DllImport("user32.dll")] static extern int DisplayConfigGetDeviceInfo(ref TGTNAME r);
  [DllImport("user32.dll")] static extern int DisplayConfigGetDeviceInfo(ref ACGET r);
  [DllImport("user32.dll")] static extern int DisplayConfigGetDeviceInfo(ref ACGET2 r);
  [DllImport("user32.dll")] static extern int DisplayConfigSetDeviceInfo(ref ACSET r);

  static string J(string s) { return "\\"" + (s ?? "").Replace("\\\\", "\\\\\\\\").Replace("\\"", "\\\\\\"") + "\\""; }
  // Las pantallas activas por su nombre de Windows (\\\\.\\DISPLAY1): su nombre de verdad y su HDR
  class Tgt { public string Name = ""; public bool Sup, On; public LUID Adapter; public uint Id; }
  static Dictionary<string, Tgt> Targets() {
    var r = new Dictionary<string, Tgt>(StringComparer.OrdinalIgnoreCase);
    uint np, nm; if (GetDisplayConfigBufferSizes(2, out np, out nm) != 0) return r;
    var ps = new PATH[np]; var ms = new MODE[nm];
    if (QueryDisplayConfig(2, ref np, ps, ref nm, ms, IntPtr.Zero) != 0) return r;
    for (int i = 0; i < np; i++) {
      var sn = new SRCNAME(); sn.H.Type = 1; sn.H.Size = Marshal.SizeOf(typeof(SRCNAME)); sn.H.Adapter = ps[i].Src.Adapter; sn.H.Id = ps[i].Src.Id;
      if (DisplayConfigGetDeviceInfo(ref sn) != 0 || string.IsNullOrEmpty(sn.Gdi)) continue;
      var t = new Tgt { Adapter = ps[i].Tgt.Adapter, Id = ps[i].Tgt.Id };
      var tn = new TGTNAME(); tn.H.Type = 2; tn.H.Size = Marshal.SizeOf(typeof(TGTNAME)); tn.H.Adapter = t.Adapter; tn.H.Id = t.Id;
      if (DisplayConfigGetDeviceInfo(ref tn) == 0) t.Name = tn.Friendly ?? "";
      var ac = new ACGET(); ac.H.Type = 9; ac.H.Size = Marshal.SizeOf(typeof(ACGET)); ac.H.Adapter = t.Adapter; ac.H.Id = t.Id;
      if (DisplayConfigGetDeviceInfo(ref ac) == 0) { t.Sup = (ac.Value & 1) != 0 && (ac.Value & 8) == 0; t.On = (ac.Value & 2) != 0; }
      // (10-12-2026: la tele Panasonic del usuario da «admite: no» con el HDR encendido -valor 0x2-. Desde Windows 11 24H2 se mira
      // también la info 2 (tipo 15): modo 2 = HDR de verdad -con la gestión de color de una pantalla SDR también sale «color avanzado»-.
      // Encendido = admite)
      var a2 = new ACGET2(); a2.H.Type = 15; a2.H.Size = Marshal.SizeOf(typeof(ACGET2)); a2.H.Adapter = t.Adapter; a2.H.Id = t.Id;
      if (DisplayConfigGetDeviceInfo(ref a2) == 0) { t.On = a2.Mode == 2; if ((a2.Value & 0x10) != 0) t.Sup = true; }
      if (t.On) t.Sup = true;
      if (!r.ContainsKey(sn.Gdi)) r[sn.Gdi] = t;
    }
    return r;
  }
  public static string List() {
    var tg = Targets();
    var sb = new StringBuilder("[");
    var dd = new DD(); dd.cb = Marshal.SizeOf(typeof(DD)); bool first = true;
    for (int i = 0; EnumDisplayDevices(null, i, ref dd, 0); i++, dd.cb = Marshal.SizeOf(typeof(DD))) {
      if ((dd.Flags & 1) == 0) continue;   // (solo las que están en el escritorio)
      var cur = new DM(); cur.Size = (short)Marshal.SizeOf(typeof(DM));
      if (!EnumDisplaySettings(dd.Name, -1, ref cur)) continue;
      var seen = new HashSet<string>(); var modes = new StringBuilder();
      // (11-12-2026: el modo que se está usando, siempre en la lista; una vez llegó sin los de esa resolución y no salían sus hercios)
      { string ck = cur.W + "," + cur.H + "," + cur.Hz; seen.Add(ck); modes.Append("[" + ck + "]"); }
      var m = new DM(); m.Size = (short)Marshal.SizeOf(typeof(DM));
      for (int j = 0; EnumDisplaySettings(dd.Name, j, ref m); j++) {
        if (m.BitsPerPel != cur.BitsPerPel || m.W < 800 || m.H < 600) continue;
        string k = m.W + "," + m.H + "," + m.Hz; if (!seen.Add(k)) continue;
        if (modes.Length > 0) modes.Append(','); modes.Append("[" + k + "]");
      }
      Tgt t; tg.TryGetValue(dd.Name, out t);
      if (!first) sb.Append(','); first = false;
      sb.Append("{\\"dev\\":" + J(dd.Name) + ",\\"name\\":" + J(t != null && t.Name.Length > 0 ? t.Name : dd.Str) + ",\\"primary\\":" + ((dd.Flags & 4) != 0 ? "true" : "false") +
        ",\\"x\\":" + cur.PosX + ",\\"y\\":" + cur.PosY + ",\\"cur\\":[" + cur.W + "," + cur.H + "," + cur.Hz + "],\\"modes\\":[" + modes + "],\\"hdr\\":{\\"sup\\":" + (t != null && t.Sup ? "true" : "false") + ",\\"on\\":" + (t != null && t.On ? "true" : "false") + "}}");
    }
    return sb.Append("]").ToString();
  }
  public static string SetMode(string dev, int w, int h, int hz) {
    var dm = new DM(); dm.Size = (short)Marshal.SizeOf(typeof(DM));
    if (!EnumDisplaySettings(dev, -1, ref dm)) return "no";
    dm.W = w; dm.H = h; if (hz > 0) dm.Hz = hz;
    dm.Fields = 0x80000 | 0x100000 | (hz > 0 ? 0x400000 : 0);
    int r = ChangeDisplaySettingsEx(dev, ref dm, IntPtr.Zero, 1, IntPtr.Zero);   // CDS_UPDATEREGISTRY
    return r == 0 ? "ok" : r == 1 ? "restart" : "error " + r;
  }
  public static string SetHdr(string dev, bool on) {
    Tgt t; if (!Targets().TryGetValue(dev, out t)) return "no";
    // (aunque diga que no lo admite se prueba: hay pantallas que lo dicen mal; si Windows no deja, entonces sí es «nosup»)
    var s = new ACSET(); s.H.Type = 10; s.H.Size = Marshal.SizeOf(typeof(ACSET)); s.H.Adapter = t.Adapter; s.H.Id = t.Id; s.Value = on ? 1u : 0u;
    int r = DisplayConfigSetDeviceInfo(ref s);
    return r == 0 ? "ok" : !t.Sup ? "nosup" : "error " + r;
  }
}`;

// (lo que PowerShell escribe en su salida de errores llega como «#< CLIXML <Objs…>», con avisos como «Preparando módulos para el
// primer uso»: de ahí solo se saca el texto de los errores, para error.log; en pantalla nunca sale eso, sale un aviso normal)
const psErr = s => {
  s = String(s || '');
  if (!/^#< CLIXML/.test(s)) return s.trim();
  const dec = x => x.replace(/_x([0-9A-F]{4})_/gi, (a, h) => String.fromCharCode(parseInt(h, 16))).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  return [...s.matchAll(/<S S="Error">([\s\S]*?)<\/S>/g)].map(m => dec(m[1])).join('').trim();
};
function run(call) {
  const ps = `$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; [Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -TypeDefinition @'
${CS}
'@
${call}`;
  return new Promise(r => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')],
    { windowsHide: true, timeout: 30000, maxBuffer: 8 << 20 }, (e, so, se) => r({ out: String(so || '').trim(), err: e ? (psErr(se) || e.message || 'error').slice(0, 600) : null })));
}
const q = s => "'" + String(s).replace(/'/g, "''") + "'";

// (10-12-2026) La pantalla que se ha visto alguna vez con el HDR encendido lo admite aunque Windows diga que no (la tele Panasonic del
// usuario lo dice mal): se apunta en hdr-pantallas.json, para poder volver a encenderlo desde Playnido cuando esté apagado
const fs = require('fs'), path = require('path');
function seenFile() { try { return path.join(require('electron').app.getPath('userData'), 'hdr-pantallas.json'); } catch { return null; } }
function seenMark(l) {
  const f = seenFile(); if (!f) return;
  let s = []; try { s = JSON.parse(fs.readFileSync(f, 'utf8')); if (!Array.isArray(s)) s = []; } catch {}
  const nuevas = l.filter(d => d && d.hdr && d.hdr.on && d.name && !s.includes(d.name)).map(d => d.name);
  if (nuevas.length) { s.push(...nuevas); try { fs.writeFileSync(f, JSON.stringify(s)); } catch {} }
  for (const d of l) if (d && d.hdr && !d.hdr.sup && s.includes(d.name)) d.hdr.sup = true;
}
// (si falla -p. ej. al encender el PC, con muchos PowerShell arrancando a la vez-, se prueba otra vez antes de rendirse)
let lastErr = null;
async function list() {
  for (let i = 0; i < 2; i++) {
    const r = await run('[PnDisp]::List()');
    try { const l = JSON.parse(r.out); if (Array.isArray(l)) { lastErr = null; seenMark(l); return l; } } catch {}
    lastErr = r.err || ('salida: ' + r.out.slice(0, 200));
    if (i === 0) await new Promise(ok => setTimeout(ok, 1500));
  }
  return { error: 'No se ha podido leer la pantalla. Vuelve a entrar en un momento.', detail: lastErr };
}
async function setMode(dev, w, h, hz) {
  const r = await run(`[PnDisp]::SetMode(${q(dev)}, ${+w | 0}, ${+h | 0}, ${+hz | 0})`);
  return r.out === 'ok' ? { ok: true } : { error: r.out === 'restart' ? 'Hace falta reiniciar el PC para ese cambio' : 'La pantalla no ha aceptado ese modo' };
}
async function setHdr(dev, on) {
  const r = await run(`[PnDisp]::SetHdr(${q(dev)}, $${on ? 'true' : 'false'})`);
  return r.out === 'ok' ? { ok: true } : { error: r.out === 'nosup' ? 'Esta pantalla no tiene HDR' : 'Windows no ha dejado cambiar el HDR' };
}
module.exports = { list, setMode, setHdr };
