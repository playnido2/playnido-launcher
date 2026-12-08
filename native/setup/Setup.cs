// PlaynidoSetup.exe: el instalador de la web. Descarga la última versión de Playnido (el .zip completo de GitHub Releases, con
// Playnido Capture), la descomprime en %LOCALAPPDATA%\Programs\Playnido, crea los accesos directos (menú Inicio y escritorio), la
// añade a «Aplicaciones instaladas» de Windows (para desinstalarla desde ahí) y la abre. Sin permisos de administrador.
// Con /uninstall, la quita (lo que usa Windows al desinstalar).
using System;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Playnido Setup")]
[assembly: AssemblyProduct("Playnido")]
[assembly: AssemblyVersion("1.0.0.0")]

static class Setup {
  const string URL = "https://github.com/playnido2/playnido-launcher/releases/latest/download/Playnido-win32-x64.zip";
  const string UNKEY = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\Playnido";
  static readonly string Dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "Playnido");
  static readonly bool Es = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "es";
  static string T(string es, string en) { return Es ? es : en; }

  [STAThread]
  static int Main(string[] args) {
    ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12 | (SecurityProtocolType)12288;   // (TLS 1.2 y 1.3)
    Application.EnableVisualStyles();
    if (args.Length > 0 && args[0].Equals("/uninstall", StringComparison.OrdinalIgnoreCase)) return Uninstall();
    if (args.Length > 0 && args[0].Equals("/quiet", StringComparison.OrdinalIgnoreCase)) { try { Install((s, p) => { }); return 0; } catch { return 1; } }   // (sin ventana)
    Application.Run(new Win());
    return 0;
  }

  // ---------- la ventana: oscura, con el nombre, una barra y un botón ----------
  class Win : Form {
    readonly Label title = new Label(), status = new Label();
    readonly Panel bar = new Panel(), fill = new Panel();
    readonly Button go = new Button();
    bool busy;
    public Win() {
      Text = "Playnido Setup"; FormBorderStyle = FormBorderStyle.FixedSingle; MaximizeBox = false; StartPosition = FormStartPosition.CenterScreen;
      ClientSize = new Size(520, 250); BackColor = Color.FromArgb(14, 18, 28); ForeColor = Color.White; Font = new Font("Segoe UI", 10f);
      try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
      title.Text = "Playnido"; title.Font = new Font("Segoe UI", 26f, FontStyle.Bold); title.ForeColor = Color.FromArgb(122, 162, 255);
      title.SetBounds(32, 22, 460, 52);
      status.Text = T("El launcher de estilo consola para tu PC. Se instala en tu usuario (unos 600 MB) y se abre solo.",
                      "The console-style launcher for your PC. It installs for your user (about 600 MB) and opens by itself.");
      status.SetBounds(34, 80, 452, 48); status.ForeColor = Color.FromArgb(200, 208, 224);
      bar.SetBounds(34, 140, 452, 8); bar.BackColor = Color.FromArgb(40, 48, 66); bar.Visible = false;
      fill.SetBounds(0, 0, 0, 8); fill.BackColor = Color.FromArgb(122, 162, 255); bar.Controls.Add(fill);
      go.Text = T("Instalar", "Install"); go.SetBounds(34, 178, 160, 42); go.FlatStyle = FlatStyle.Flat; go.FlatAppearance.BorderSize = 0;
      go.BackColor = Color.FromArgb(243, 246, 251); go.ForeColor = Color.FromArgb(14, 18, 28); go.Font = new Font("Segoe UI", 11f, FontStyle.Bold);
      go.Click += (s, e) => Start();
      Controls.AddRange(new Control[] { title, status, bar, go });
      AcceptButton = go;
      FormClosing += (s, e) => { if (busy && MessageBox.Show(T("¿Cancelar la instalación?", "Cancel the installation?"), "Playnido", MessageBoxButtons.YesNo) == DialogResult.No) e.Cancel = true; };
    }
    void Ui(Action a) { try { if (IsHandleCreated) BeginInvoke(a); } catch { } }
    void Say(string s, int pct) { Ui(() => { status.Text = s; if (pct >= 0) { bar.Visible = true; fill.Width = bar.Width * pct / 100; } }); }
    void Start() {
      busy = true; go.Enabled = false; go.Text = T("Instalando…", "Installing…");
      new Thread(() => {
        try { Install(Say); Ui(() => { busy = false; Close(); }); }
        catch (Exception ex) { Ui(() => { busy = false; status.Text = T("No se ha podido instalar: ", "Couldn't install: ") + ex.Message; go.Text = T("Reintentar", "Retry"); go.Enabled = true; }); }
      }) { IsBackground = true }.Start();
    }
  }

  static void Install(Action<string, int> say) {
    string tmp = Path.Combine(Path.GetTempPath(), "Playnido-setup.zip");
    // 1) descargar
    var req = (HttpWebRequest)WebRequest.Create(URL);
    req.UserAgent = "PlaynidoSetup/1.0 (+https://playnido2.github.io/playnido/)";
    using (var r = (HttpWebResponse)req.GetResponse())
    using (var s = r.GetResponseStream())
    using (var o = File.Create(tmp)) {
      long total = r.ContentLength, got = 0; var buf = new byte[1 << 16]; int n, last = -1;
      while ((n = s.Read(buf, 0, buf.Length)) > 0) {
        o.Write(buf, 0, n); got += n;
        int pct = total > 0 ? (int)(got * 100 / total) : 0;
        if (pct != last) { last = pct; say(T("Descargando Playnido… ", "Downloading Playnido… ") + pct + " %  (" + (got >> 20) + " / " + (total >> 20) + " MB)", pct * 85 / 100); }
      }
    }
    // 2) cerrar el que haya abierto y descomprimir encima (se conservan los ajustes: están en %APPDATA%\Playnido)
    say(T("Instalando…", "Installing…"), 88);
    foreach (var p in Process.GetProcessesByName("Playnido")) try { p.Kill(); p.WaitForExit(5000); } catch { }
    Directory.CreateDirectory(Dir);
    using (var z = ZipFile.OpenRead(tmp)) {
      string root = Path.GetFullPath(Dir + Path.DirectorySeparatorChar);
      foreach (var e in z.Entries) {
        string dest = Path.GetFullPath(Path.Combine(Dir, e.FullName));
        if (!dest.StartsWith(root, StringComparison.OrdinalIgnoreCase)) continue;   // (nada fuera de la carpeta)
        if (e.FullName.EndsWith("/") || e.FullName.EndsWith("\\")) { Directory.CreateDirectory(dest); continue; }
        Directory.CreateDirectory(Path.GetDirectoryName(dest));
        e.ExtractToFile(dest, true);
      }
    }
    try { File.Delete(tmp); } catch { }
    string exe = Path.Combine(Dir, "Playnido.exe");
    if (!File.Exists(exe)) throw new Exception(T("falta Playnido.exe en la descarga", "Playnido.exe is missing from the download"));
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
    foreach (var p in Process.GetProcessesByName("Playnido")) try { p.Kill(); p.WaitForExit(5000); } catch { }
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
