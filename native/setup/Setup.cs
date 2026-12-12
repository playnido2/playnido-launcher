// PlaynidoSetup.exe: el instalador de la web. Descarga la última versión de Playnido (el .zip completo de GitHub Releases, con
// Playnido Capture), la descomprime en %LOCALAPPDATA%\Programs\Playnido, crea los accesos directos (menú Inicio y escritorio), la
// añade a «Aplicaciones instaladas» de Windows (para desinstalarla desde ahí) y la abre. Sin permisos de administrador.
// Con /uninstall, la quita (lo que usa Windows al desinstalar).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Management;
using System.Net;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Playnido Setup")]
[assembly: AssemblyProduct("Playnido")]
[assembly: AssemblyCompany("Playnido")]
[assembly: AssemblyDescription("Instalador de Playnido · https://playnido2.github.io/playnido/")]
[assembly: AssemblyCopyright("Playnido")]
[assembly: AssemblyVersion("1.0.0.0")]

static class Setup {
  const string URL = "https://github.com/playnido2/playnido-launcher/releases/latest/download/Playnido-win32-x64.zip";
  const string UNKEY = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\Playnido";
  static string Dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "Playnido");
  static readonly bool Es = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "es";
  static string T(string es, string en) { return Es ? es : en; }
  // (solo pruebas: «/prueba <carpeta> [zip]» instala ahí, sin ventana, sin accesos directos ni registro, sin cerrar ni abrir nada)
  static string TestZip; static bool Test;

  [STAThread]
  static int Main(string[] args) {
    ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12 | (SecurityProtocolType)12288;   // (TLS 1.2 y 1.3)
    Application.EnableVisualStyles();
    if (args.Length > 0 && args[0].Equals("/uninstall", StringComparison.OrdinalIgnoreCase)) return Uninstall();
    if (args.Length > 1 && args[0].Equals("/prueba", StringComparison.OrdinalIgnoreCase)) {
      Test = true; Dir = Path.GetFullPath(args[1]); TestZip = args.Length > 2 ? args[2] : null;
      try { Install((x, p) => Console.WriteLine(p + " " + x)); return 0; } catch (Exception ex) { Console.WriteLine("ERROR " + ex.Message); return 1; }
    }
    if (args.Length > 0 && args[0].Equals("/tam", StringComparison.OrdinalIgnoreCase)) { long a, b; Console.WriteLine(Sizes(args.Length > 1 ? args[1] : URL, out a, out b) ? a + " " + b + " " + SizeText(a, b) : "no se sabe"); Console.WriteLine(Antivirus()); return 0; }   // (solo pruebas)
    if (args.Length > 0 && args[0].Equals("/quiet", StringComparison.OrdinalIgnoreCase)) { try { Install((s, p) => { }); return 0; } catch { return 1; } }   // (sin ventana)
    Application.Run(new Win());
    return 0;
  }

  // ---------- la ventana: oscura, con el nombre, una barra y un botón ----------
  class Win : Form {
    readonly Label title = new Label(), status = new Label(), size = new Label();
    readonly Panel bar = new Panel(), fill = new Panel();
    readonly Button go = new Button();
    bool busy;
    public Win() {
      Text = "Playnido Setup"; FormBorderStyle = FormBorderStyle.FixedSingle; MaximizeBox = false; StartPosition = FormStartPosition.CenterScreen;
      ClientSize = new Size(520, 250); BackColor = Color.FromArgb(14, 18, 28); ForeColor = Color.White; Font = new Font("Segoe UI", 10f);
      try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
      title.Text = "Playnido"; title.Font = new Font("Segoe UI", 26f, FontStyle.Bold); title.ForeColor = Color.FromArgb(122, 162, 255);
      title.SetBounds(32, 22, 460, 52);
      status.Text = T("El launcher de estilo consola para tu PC. Se instala en tu usuario y se abre solo.",
                      "The console-style launcher for your PC. It installs for your user and opens by itself.");
      status.SetBounds(34, 80, 452, 48); status.ForeColor = Color.FromArgb(200, 208, 224);
      // (12-12-2026, el usuario: «pone que va a instalar 600 MB y luego descarga 300») lo que se baja y lo que ocupa, leídos del archivo publicado
      size.SetBounds(34, 136, 452, 24); size.ForeColor = Color.FromArgb(140, 152, 176);
      new Thread(() => { long a, b; if (Sizes(URL, out a, out b)) { string t = SizeText(a, b); for (int i = 0; i < 40 && !IsHandleCreated; i++) Thread.Sleep(100); Ui(() => size.Text = t); } }) { IsBackground = true }.Start();
      bar.SetBounds(34, 140, 452, 8); bar.BackColor = Color.FromArgb(40, 48, 66); bar.Visible = false;
      fill.SetBounds(0, 0, 0, 8); fill.BackColor = Color.FromArgb(122, 162, 255); bar.Controls.Add(fill);
      go.Text = T("Instalar", "Install"); go.SetBounds(34, 178, 160, 42); go.FlatStyle = FlatStyle.Flat; go.FlatAppearance.BorderSize = 0;
      go.BackColor = Color.FromArgb(243, 246, 251); go.ForeColor = Color.FromArgb(14, 18, 28); go.Font = new Font("Segoe UI", 11f, FontStyle.Bold);
      go.Click += (s, e) => Start();
      Controls.AddRange(new Control[] { title, status, bar, size, go });
      AcceptButton = go;
      FormClosing += (s, e) => { if (busy && MessageBox.Show(T("¿Cancelar la instalación?", "Cancel the installation?"), "Playnido", MessageBoxButtons.YesNo) == DialogResult.No) e.Cancel = true; };
    }
    void Ui(Action a) { try { if (IsHandleCreated) BeginInvoke(a); } catch { } }
    void Say(string s, int pct) { Ui(() => { status.Text = s; if (pct >= 0) { bar.Visible = true; fill.Width = bar.Width * pct / 100; } }); }
    void Start() {
      busy = true; size.Visible = false; go.Enabled = false; go.Text = T("Instalando…", "Installing…");
      new Thread(() => {
        try { Install(Say); Ui(() => { busy = false; Close(); }); }
        catch (Exception ex) { Ui(() => { busy = false; status.Text = T("No se ha podido instalar: ", "Couldn't install: ") + ex.Message; go.Text = T("Reintentar", "Retry"); go.Enabled = true; }); }
      }) { IsBackground = true }.Start();
    }
  }

  // Lo que se baja (el .zip) y lo que ocupa descomprimido, sin bajarlo: el índice de un .zip va al final, con el tamaño de cada archivo
  static bool Sizes(string url, out long down, out long disk) {
    down = disk = 0;
    try {
      Part(url, 0, 0, ref down);   // (cuánto mide: donde GitHub guarda los archivos no admite pedir «lo último»)
      byte[] t = Part(url, Math.Max(0, down - 65557), down - 1, ref down);
      int e = t.Length - 22; while (e >= 0 && BitConverter.ToUInt32(t, e) != 0x06054b50) e--;
      if (e < 0) return false;
      long len = BitConverter.ToUInt32(t, e + 12), at = BitConverter.ToUInt32(t, e + 16), t0 = down - t.Length;
      byte[] c; int p = 0;
      if (at >= t0) { c = t; p = (int)(at - t0); } else c = Part(url, at, at + len - 1, ref down);
      for (long end = p + len; p + 46 <= end && BitConverter.ToUInt32(c, p) == 0x02014b50; p += 46 + BitConverter.ToUInt16(c, p + 28) + BitConverter.ToUInt16(c, p + 30) + BitConverter.ToUInt16(c, p + 32)) disk += BitConverter.ToUInt32(c, p + 24);
      return down > 0 && disk > 0;
    } catch { return false; }   // (sin conexión: no se dice ninguna cifra)
  }
  static byte[] Part(string url, long a, long b, ref long total) {
    var q = (HttpWebRequest)WebRequest.Create(url);
    q.UserAgent = "PlaynidoSetup/1.0 (+https://playnido2.github.io/playnido/)"; q.Timeout = 15000; q.ReadWriteTimeout = 15000;
    q.AddRange(a, b);
    using (var r = (HttpWebResponse)q.GetResponse()) {
      if (r.StatusCode != HttpStatusCode.PartialContent) throw new IOException();
      string cr = r.Headers["Content-Range"]; total = long.Parse(cr.Substring(cr.IndexOf('/') + 1));
      using (var s = r.GetResponseStream()) using (var m = new MemoryStream()) { s.CopyTo(m); return m.ToArray(); }
    }
  }
  static string SizeText(long a, long b) { return T("Descarga: " + Mb(a) + " MB · Ocupa: " + Mb(b) + " MB", "Download: " + Mb(a) + " MB · On disk: " + Mb(b) + " MB"); }
  static long Mb(long n) { return (n + (1 << 19)) >> 20; }
  // El antivirus activo, con el nombre que da Windows (si hay varios, el que no es Defender). Solo se lee. "" = no se sabe
  static string Antivirus() {
    string n = "";
    try {
      using (var q = new ManagementObjectSearcher(@"root\SecurityCenter2", "SELECT displayName, productState FROM AntiVirusProduct"))
      foreach (ManagementObject o in q.Get()) {
        if (((Convert.ToInt64(o["productState"]) >> 12) & 15) != 1) continue;
        string x = Convert.ToString(o["displayName"]); bool d = x.IndexOf("defender", StringComparison.OrdinalIgnoreCase) >= 0;
        if (n == "" || !d) n = d ? "Microsoft Defender" : x;
      }
    } catch { }
    return n;
  }

  // (12-12-2026, el usuario: «sigue revisando lo de la app de la capturadora en mi otro PC, me da la sensación de que no se descarga o algo»)
  // La descarga (unos 310 MB) era de una vez: un corte y a empezar de cero. Ahora sigue por donde iba y se reintenta sola
  static void Download(string tmp, Action<string, int> say) {
    long total = 0; int fails = 0;
    string mark = tmp + ".txt", tag = "";   // (de qué versión es lo que hay a medias: si la publicada ha cambiado, de nuevo)
    try { tag = File.Exists(mark) && File.Exists(tmp) ? File.ReadAllText(mark) : ""; } catch { }
    if (tag == "") try { File.Delete(tmp); } catch { }
    while (true) {
      long have = File.Exists(tmp) ? new FileInfo(tmp).Length : 0, start = have;
      try {
        var req = (HttpWebRequest)WebRequest.Create(URL);
        req.UserAgent = "PlaynidoSetup/1.0 (+https://playnido2.github.io/playnido/)";
        req.Timeout = 30000; req.ReadWriteTimeout = 45000;
        if (have > 0) req.AddRange(have);
        using (var r = (HttpWebResponse)req.GetResponse()) {
          string now = (r.Headers["ETag"] ?? "") + "|" + (r.Headers["Last-Modified"] ?? "");
          if (have > 0 && (r.StatusCode != HttpStatusCode.PartialContent || now != tag)) {
            if (r.StatusCode == HttpStatusCode.PartialContent) { r.Close(); File.Delete(tmp); tag = ""; continue; }
            have = 0;
          }
          if (have == 0) { tag = now; File.WriteAllText(mark, now); }
          if (r.ContentLength > 0) total = have + r.ContentLength;
          using (var s = r.GetResponseStream())
          using (var o = new FileStream(tmp, have > 0 ? FileMode.Append : FileMode.Create, FileAccess.Write)) {
            var buf = new byte[1 << 16]; int n, last = -1;
            while ((n = s.Read(buf, 0, buf.Length)) > 0) {
              o.Write(buf, 0, n); have += n;
              int pct = total > 0 ? (int)(have * 100 / total) : 0;
              if (pct != last) { last = pct; say(T("Descargando Playnido… ", "Downloading Playnido… ") + pct + " %  (" + Mb(have) + " / " + Mb(total) + " MB)", pct * 85 / 100); }
            }
          }
        }
        if (total == 0 || have >= total) { try { File.Delete(mark); } catch { } return; }
        throw new IOException(T("se ha cortado la conexión", "the connection was cut"));
      }
      catch (Exception ex) {
        var we = ex as WebException; var hr = we == null ? null : we.Response as HttpWebResponse;
        if (hr != null && (int)hr.StatusCode == 416) { try { File.Delete(tmp); } catch { } tag = ""; }   // (lo que había no casa con el archivo)
        else if (hr != null && (int)hr.StatusCode >= 400 && (int)hr.StatusCode < 500 && (int)hr.StatusCode != 429) throw;
        long got = File.Exists(tmp) ? new FileInfo(tmp).Length : 0;
        fails = got > start ? 0 : fails + 1;   // (si ha avanzado, no cuenta: con una red que se corta a ratos, acaba llegando)
        if (fails > 5) throw;
        say(T("Se ha cortado la conexión: sigue en un momento…", "Connection lost: resuming in a moment…"), -1);
        Thread.Sleep(new[] { 1500, 1500, 4000, 10000, 20000, 30000 }[fails]);
      }
    }
  }
  static void Space() {
    long free = long.MaxValue;
    try { free = new DriveInfo(Path.GetPathRoot(Dir)).AvailableFreeSpace; } catch { }
    if (free < 1600L << 20) throw new Exception(T("hacen falta 1,6 GB libres en el disco", "1.6 GB of free disk space are needed"));
  }
  // Cerrar Playnido y lo que abre él: sus ayudantes (el mando, la barra de tareas) se cierran solos al irse Playnido y lo dejan todo como
  // estaba; la capturadora precargada, escondida, se quedaba abierta con sus archivos en uso y no se podía instalar encima
  static List<Process> Mine() {
    var l = new List<Process>(); string cap = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Playnido", "capture") + "\\", dir = Dir + "\\"; int me = Process.GetCurrentProcess().Id;
    foreach (var p in Process.GetProcesses()) try {
      if (p.Id == me) continue;
      string f = p.MainModule.FileName;
      if (f.StartsWith(dir, StringComparison.OrdinalIgnoreCase) || f.StartsWith(cap, StringComparison.OrdinalIgnoreCase)) l.Add(p);
    } catch { }
    return l;
  }
  static void CloseAll() {
    if (Test) return;
    foreach (var p in Mine()) try {
      if (!p.ProcessName.Equals("ConsoleEnhancer", StringComparison.OrdinalIgnoreCase)) continue;
      using (var q = Process.Start(new ProcessStartInfo(p.MainModule.FileName, "--salir") { UseShellExecute = false, CreateNoWindow = true })) q.WaitForExit(5000);   // (que lo deje todo como estaba)
      break;
    } catch { }
    foreach (var p in Process.GetProcessesByName("Playnido")) try { p.Kill(); p.WaitForExit(5000); } catch { }
    for (int i = 0; i < 20 && Mine().Count > 0; i++) Thread.Sleep(500);
    foreach (var p in Mine()) try { p.Kill(); p.WaitForExit(3000); } catch { }
  }
  // (el antivirus mirando un archivo, o uno que tarda en soltarse: se insiste unos segundos)
  static void Extract(ZipArchiveEntry e, string dest) {
    for (int i = 0; ; i++)
      try { e.ExtractToFile(dest, true); return; }
      catch (Exception ex) {
        if (!(ex is IOException || ex is UnauthorizedAccessException) || ex is InvalidDataException || i >= 12) throw;
        Thread.Sleep(500);
      }
  }

  // (12-12-2026, el usuario, en su otro PC: «no viene instalada la app, ya que pone para instalar en Ajustes») el .zip la trae: si un programa
  // o una pieza no está -o no está entero- al acabar de ponerlo, algo lo ha quitado en ese momento. Se pone otra vez y, si vuelve a
  // faltar, se dice cuál
  static List<string> Check(ZipArchive z) {
    for (int i = 0; ; i++) {
      Thread.Sleep(1200);
      var gone = new List<string>();
      foreach (var e in z.Entries) {
        if (!e.FullName.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) && !e.FullName.EndsWith(".dll", StringComparison.OrdinalIgnoreCase) && !e.FullName.EndsWith(".asar", StringComparison.OrdinalIgnoreCase)) continue;
        string f = Path.Combine(Dir, e.FullName);
        try { var fi = new FileInfo(f); if (fi.Exists && fi.Length == e.Length) continue; } catch { }
        gone.Add(Path.GetFileName(f));
        if (i == 0) try { Directory.CreateDirectory(Path.GetDirectoryName(f)); Extract(e, f); } catch { }
      }
      if (gone.Count == 0 || i > 0) return gone;
    }
  }

  static void Install(Action<string, int> say) {
    string tmp = Path.Combine(Path.GetTempPath(), "Playnido-setup.zip");
    // 1) descargar
    Space();
    if (TestZip != null) tmp = TestZip; else Download(tmp, say);
    // 2) cerrar el que haya abierto y descomprimir encima (se conservan los ajustes: están en %APPDATA%\Playnido)
    say(T("Instalando…", "Installing…"), 88);
    CloseAll();
    Directory.CreateDirectory(Dir);
    ZipArchive zip;
    try { zip = ZipFile.OpenRead(tmp); }
    catch (InvalidDataException) { try { File.Delete(tmp); } catch { } throw new Exception(T("la descarga ha llegado mal: pulsa Reintentar", "the download arrived damaged: press Retry")); }
    List<string> gone; long disk = 0;
    using (var z = zip) {
      string root = Path.GetFullPath(Dir + Path.DirectorySeparatorChar);
      foreach (var e in z.Entries) {
        disk += e.Length;
        string dest = Path.GetFullPath(Path.Combine(Dir, e.FullName));
        if (!dest.StartsWith(root, StringComparison.OrdinalIgnoreCase)) continue;   // (nada fuera de la carpeta)
        if (e.FullName.EndsWith("/") || e.FullName.EndsWith("\\")) { Directory.CreateDirectory(dest); continue; }
        Directory.CreateDirectory(Path.GetDirectoryName(dest));
        Extract(e, dest);
      }
      say(T("Comprobando los archivos…", "Checking the files…"), 93);
      gone = Check(z);
    }
    if (TestZip == null) try { File.Delete(tmp); } catch { }
    string exe = Path.Combine(Dir, "Playnido.exe");
    if (!File.Exists(exe)) throw new Exception(T("falta Playnido.exe en la descarga", "Playnido.exe is missing from the download"));
    // (lo que falte lo vuelve a poner Playnido al abrirse -lib/capinstall.js-; aquí, que se sepa por qué)
    if (gone.Count > 0) {
      // (12-12-2026, el usuario: «era por el antivirus»: se dice cuál es y cómo permitir solo esos archivos; nunca que se cierre)
      string q = string.Join(", ", gone.ToArray()), av = Antivirus(); bool def = av == "Microsoft Defender";
      string m = T("Al instalar, han desaparecido estos archivos: " + q + ".\n\nCasi siempre es el antivirus, que los ha puesto en cuarentena" + (av == "" ? "" : " (en este PC: " + av + ")") + ". " + (def ? "En Seguridad de Windows › Protección antivirus y contra amenazas › Historial de protección, búscalos y elige Permitir o Restaurar." : "Búscalos en su cuarentena o en su historial, restáuralos y permite solo esos archivos.") + "\n\nNo hace falta cerrar ni desactivar el antivirus. Playnido se abrirá igualmente; cuando los hayas permitido, pulsa Reintentar en Ajustes › Capturadora.",
        "These files disappeared during the installation: " + q + ".\n\nIt is almost always the antivirus putting them in quarantine" + (av == "" ? "" : " (on this PC: " + av + ")") + ". " + (def ? "In Windows Security › Virus & threat protection › Protection history, find them and choose Allow or Restore." : "Find them in its quarantine or history, restore them and allow only those files.") + "\n\nYou don't need to close or turn off the antivirus. Playnido will open anyway; once you have allowed them, press Retry in Settings › Capture card.");
      if (Test) Console.WriteLine("FALTAN " + q); else MessageBox.Show(m, "Playnido", MessageBoxButtons.OK, MessageBoxIcon.Warning);
    }
    if (Test) { say("listo", 100); return; }
    // 3) accesos directos, «Aplicaciones instaladas» y el propio instalador dentro (para desinstalar)
    say(T("Creando accesos directos…", "Creating shortcuts…"), 95);
    string me = Path.Combine(Dir, "PlaynidoSetup.exe");
    try { if (!Application.ExecutablePath.Equals(me, StringComparison.OrdinalIgnoreCase)) File.Copy(Application.ExecutablePath, me, true); } catch { }
    Link(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "Playnido.lnk"), exe);
    Link(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "Playnido.lnk"), exe);
    using (var k = Registry.CurrentUser.CreateSubKey(UNKEY)) {
      k.SetValue("DisplayName", "Playnido"); k.SetValue("Publisher", "Playnido"); k.SetValue("DisplayIcon", exe);
      k.SetValue("DisplayVersion", FileVersionInfo.GetVersionInfo(exe).ProductVersion ?? "1.0.0");
      k.SetValue("InstallLocation", Dir); k.SetValue("UninstallString", "\"" + me + "\" /uninstall");
      k.SetValue("URLInfoAbout", "https://playnido2.github.io/playnido/");
      if (disk > 0) k.SetValue("EstimatedSize", (int)(disk >> 10), RegistryValueKind.DWord);   // (lo que ocupa, en «Aplicaciones instaladas»)
      k.SetValue("NoModify", 1, RegistryValueKind.DWord); k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
    }
    // 4) abrirlo
    say(T("¡Listo! Abriendo Playnido…", "Done! Opening Playnido…"), 100);
    Process.Start(new ProcessStartInfo(exe) { WorkingDirectory = Dir, UseShellExecute = true });
    Thread.Sleep(800);
  }

  // Un acceso directo .lnk con WScript.Shell (viene con Windows)
  static void Link(string lnk, string target) {
    try {
      Type t = Type.GetTypeFromProgID("WScript.Shell");
      object sh = Activator.CreateInstance(t);
      object sc = t.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, sh, new object[] { lnk });
      Type st = sc.GetType();
      st.InvokeMember("TargetPath", BindingFlags.SetProperty, null, sc, new object[] { target });
      st.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, sc, new object[] { Path.GetDirectoryName(target) });
      st.InvokeMember("Description", BindingFlags.SetProperty, null, sc, new object[] { "Playnido" });
      st.InvokeMember("Save", BindingFlags.InvokeMethod, null, sc, null);
    } catch { }
  }

  static int Uninstall() {
    if (MessageBox.Show(T("¿Desinstalar Playnido? Tus ajustes y cuentas conectadas se quedan en este PC por si lo vuelves a instalar.",
                          "Uninstall Playnido? Your settings and connected accounts stay on this PC in case you reinstall it."), "Playnido", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return 1;
    CloseAll();
    try { File.Delete(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "Playnido.lnk")); } catch { }
    try { File.Delete(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "Playnido.lnk")); } catch { }
    try { Registry.CurrentUser.DeleteSubKeyTree(UNKEY, false); } catch { }
    // (si arrancaba en lugar del escritorio, se devuelve el escritorio de Windows)
    try { using (var k = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows NT\CurrentVersion\Winlogon", true)) { if (k != null && Convert.ToString(k.GetValue("Shell") ?? "").IndexOf("Playnido", StringComparison.OrdinalIgnoreCase) >= 0) k.DeleteValue("Shell", false); } } catch { }
    try { using (var k = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run", true)) { if (k != null) { k.DeleteValue("Playnido", false); k.DeleteValue("electron.app.Playnido", false); } } } catch { }
    // (la carpeta, cuando este programa -que está dentro- ya se haya cerrado)
    Process.Start(new ProcessStartInfo("cmd.exe", "/c timeout /t 2 /nobreak >nul & rmdir /s /q \"" + Dir + "\"") { CreateNoWindow = true, UseShellExecute = false, WorkingDirectory = Path.GetTempPath() });
    MessageBox.Show(T("Playnido se ha desinstalado.", "Playnido has been uninstalled."), "Playnido");
    return 0;
  }
}
