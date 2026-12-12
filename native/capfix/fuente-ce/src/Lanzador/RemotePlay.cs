// RemotePlay.cs - (06-12-2026, 2.2.40, REMOTEPLAY) Modo Remote Play: la imagen de la PS5 o la Xbox por la ventana de su app de Remote Play
// en vez de por la capturadora. El usuario: "un modo de remoteplay como hace veyra, con las mismas funciones que la ps5 y xbox en el modo
// de capturadora". Eligio (06-12) coger la ventana de la app oficial: el motor la captura (src\Motor\Engine\WindowSource.cs,
// fuente=ventana) y todo lo de despues es lo mismo que con la capturadora (reescalado, generacion, deteccion de juego y HOME, perfiles).
// La app de Remote Play lleva el mando y el sonido; ConsoleEnhancer no habla el protocolo de Remote Play ni ve la cuenta. C# 5.
//  - remoteplay=no | ps5 | xbox (panel de ajustes, «Fuente de imagen»). Con ps5 / xbox: consola fija (ps5 / xboxseries), sin el sonido
//    de la capturadora, motor encima (topmost=1) y sin dar la consola por apagada por la imagen (power=0).
//  - Las ventanas: PS5 = PS Remote Play (RemotePlay.exe) o chiaki-ng; Xbox = la app de Xbox (XboxPcApp.exe) o xbox.com en Edge.
//    remoteplay_ventana=<lista> las cambia (proceso sin .exe o titulo:<texto>, separadas por ;).
//  - Al abrir el motor, si no hay ninguna de esas ventanas, se abre la app: PS Remote Play o chiaki-ng si estan instalados; en Xbox,
//    xbox.com/play en una ventana de Edge propia (perfil aparte, sin pausar el video cuando la tapa el motor).
// Remote Play siempre va con mas retraso que la capturadora (la consola codifica y manda la imagen por la red).
// (2.2.43, RPINTEGRADO) "veyra no incluye el remote integrado en su app?" -> "dale": remoteplay=ps5 es ahora el Remote Play INTEGRADO de la
// PS5 (sin otra app): CePuentePs5.exe (libchiaki) abre la sesion con imagen (1080p / 60, H.264) y sonido, el motor coge la imagen de su
// memoria compartida (fuente=puente, src\Motor\Engine\PuenteSource.cs) y el puente reproduce el sonido y manda el mando (PuentePs5.cs).
// Se empareja una vez desde el panel (IP, ID de cuenta de PSN y el PIN de la PS5). remoteplay=ps5app = la ventana de PS Remote Play /
// chiaki-ng como en la 2.2.40.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using ConsoleEnhancer.Deteccion;

namespace ConsoleEnhancer
{
    static class RemotePlay
    {
        static volatile string modo = "";
        public static volatile string VentanaIni = "";
        public static string Modo { get { return modo; } }
        public static bool On { get { return modo.Length > 0; } }
        public static bool Integrado { get { return modo == "ps5"; } }   // (2.2.43: el Remote Play de la PS5 dentro de la app)
        public static int VolumenPct() { return Math.Min(100, VolumenConsola.Pct); }   // (el puente: 0-100)
        // (2.2.42) el tamaño del stream (PS Remote Play y Xbox: 1080p como mucho): la ventana de la app se pone a esto y la app lo trata
        // como el tamaño de la captura (Config.VideoSize). remoteplay_tam=1280x720 si la conexion solo da 720p
        public static volatile string Tam = "1920x1080";
        // (Playnido 11-12-2026, el usuario: «mejora la resolucion del remoteplay») remoteplay_vsr=1 (de serie): con Remote Play y DLSS de
        // escalador (el de serie), el motor escala con VFG Upscaling (Video Super Resolution de NVIDIA) si estan sus DLL: ver Ce.EngineUpscaler.
        // remoteplay_vsr=0: como antes (DLSS)
        public static volatile bool Vsr = true;
        // (10-12-2026, Playnido, el usuario: «se sigue viendo borroso») lo que llega de verdad con el Remote Play INTEGRADO: el puente pide
        // siempre 1080p a 60 (CePuentePs5.cpp: CHIAKI_VIDEO_RESOLUTION_PRESET_1080p, CHIAKI_VIDEO_FPS_PRESET_60) y la imagen llega en NV12
        // (PuenteAv.cpp). El motor se abre, se despierta y se relanza (tambien sin telon) con esto y nunca con lo de la capturadora: antes
        // iba con fps=60000/1001 y el formato de la capturadora (su ritmo contaba 59,94), un remoteplay_tam=1280x720 -que es para la ventana
        // de una app- le ponia el enfoque de 720p a una imagen de 1080p y un perfil de 120 podia pedir 120
        public const string TamIntegrado = "1920x1080", FpsIntegrado = "60", FormatoIntegrado = "nv12";
        // El tamaño de la imagen del stream: el del puente con el integrado; el de remoteplay_tam con la ventana de una app (Config.VideoSize)
        public static string TamStream { get { return Integrado ? TamIntegrado : Tam; } }

        public const string Ps5Ventanas = "RemotePlay;chiaki;chiaki-ng";
        public const string XboxVentanas = "XboxPcApp;titulo:xbox";

        public static string Normaliza(string val)
        {
            string v = (val ?? "").Trim().ToLowerInvariant();
            return v == "ps5" || v == "playstation" ? "ps5" : v == "ps5app" ? "ps5app" : v == "xbox" || v == "xboxseries" ? "xbox" :
                   v == "web" ? "web" : "";   // (08-12-2026, WEBVFG: la app de navegador de Playnido -Netflix, YouTube, DAZN...-, su ventana en remoteplay_ventana=hwnd:<n>)
        }

        public static void Poner(string val)
        {
            string antes = modo;
            modo = Normaliza(val);
            if (modo == antes) return;
            if (modo.Length > 0) Consolas.Configurar(modo == "xbox" ? "xboxseries" : modo == "web" ? "otra" : "ps5");
            else Consolas.Configurar(Ce.IniLeer("consola") ?? "auto");
            if (antes == "ps5" && modo != "ps5") { try { PuentePs5.Detener(); } catch { } }
            Log.Write("Remote Play: " + (modo == "ps5" ? "ps5 integrado (CePuentePs5: imagen, sonido y mando)" : modo.Length > 0 ? modo + " (la imagen por la ventana de su app, no por la capturadora)" : "no (capturadora)"));
        }

        public static string Ventanas
        {
            get
            {
                if (VentanaIni.Length > 0) return VentanaIni;
                return modo == "ps5app" ? Ps5Ventanas : modo == "xbox" ? XboxVentanas : "";
            }
        }

        public static void ArgsMotor(List<string> a)
        {
            if (!On) return;
            if (Integrado)
            {
                a.Add("fuente=puente");   // (2.2.43: la imagen del puente, PuenteSource.cs)
                a.Add("power=0");
                try { if (!PuentePs5.Corriendo) PuentePs5.Iniciar(); } catch (Exception ex) { Log.Error("Remote Play integrado: arrancando el puente", ex); }
                return;
            }
            a.Add("fuente=ventana");
            a.Add("ventana=" + Ventanas);
            a.Add("ventana_tam=" + Tam);   // (2.2.42: la ventana a los pixeles del stream, sin que la app lo agrande)
            // (08-12-2026, WEBVFG) la ventana de app de Chrome / Edge que abre Playnido (a escala 1, --force-device-scale-factor=1) pinta
            // su barra de titulo dentro: 31 px medidos en los dos; fuera de la imagen. (WEBVFG2) La ventana propia de Playnido para YouTube
            // con la mejora no tiene marco ni barra: ahi nada (antes se cortaban 32 px de arriba y la ventana se ponia a 1920x1112)
            if (modo == "web") { int arr = ArribaWeb(); if (arr > 0) a.Add("ventana_arriba=" + arr); }
            a.Add("topmost=1");   // (la app de Remote Play tiene el foco para el mando; el motor se ve encima)
            a.Add("power=0");     // (una imagen negra de la app no es la consola apagada)
            try { AbrirSiFalta(); } catch (Exception ex) { Log.Error("Remote Play: abriendo la app", ex); }
        }

        // (08-12-2026, WEBVFG2) la ventana de la app de navegador de Playnido (remoteplay_ventana=hwnd:<n>), o cero
        public static IntPtr WebHwnd()
        {
            if (modo != "web") return IntPtr.Zero;
            foreach (string part in (VentanaIni ?? "").Split(';'))
            {
                string t = part.Trim();
                long n;
                if (t.StartsWith("hwnd:", StringComparison.OrdinalIgnoreCase) && long.TryParse(t.Substring(5), out n) && n != 0)
                {
                    IntPtr h = new IntPtr(n);
                    return IsWindow(h) ? h : IntPtr.Zero;
                }
            }
            return IntPtr.Zero;
        }
        [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);

        // Lo de arriba de la ventana que no es imagen: 32 px en las ventanas de app de Chrome / Edge (su barra de titulo va dentro); 0 en
        // las demas (la de Playnido, sin marco)
        static int ArribaWeb()
        {
            // (Playnido 12-12-2026) lo dice quien la abre: en Chrome entero, 0 (arriba van sus pestañas, no una barra de título)
            int dicho;
            if (int.TryParse(Environment.GetEnvironmentVariable("CE_WEB_ARRIBA") ?? "", out dicho) && dicho >= 0 && dicho <= 400) return dicho;
            IntPtr h = WebHwnd();
            if (h == IntPtr.Zero) return 32;
            try
            {
                uint pid;
                GetWindowThreadProcessId(h, out pid);
                using (Process p = Process.GetProcessById((int)pid))
                {
                    string n = p.ProcessName.ToLowerInvariant();
                    bool chrome = n == "chrome" || n == "msedge" || n == "brave" || n == "vivaldi" || n == "opera" || n == "chromium";
                    return chrome ? 32 : 0;
                }
            }
            catch { return 32; }
        }

        // ------------------------------------------------------------------ ¿esta abierta la ventana?
        [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
        delegate bool EnumProc(IntPtr h, IntPtr l);
        [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
        [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder sb, int n);

        public static bool HayVentana(string spec)
        {
            List<string> procs = new List<string>(), titles = new List<string>();
            foreach (string p in (spec ?? "").Split(';'))
            {
                string t = p.Trim();
                if (t.Length == 0) continue;
                if (t.StartsWith("titulo:", StringComparison.OrdinalIgnoreCase)) titles.Add(t.Substring(7).Trim().ToLowerInvariant());
                else procs.Add((t.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? t.Substring(0, t.Length - 4) : t).ToLowerInvariant());
            }
            int me = Process.GetCurrentProcess().Id;
            bool hay = false;
            Dictionary<uint, string> names = new Dictionary<uint, string>();
            EnumWindows(delegate (IntPtr h, IntPtr l)
            {
                if (!IsWindowVisible(h)) return true;
                uint pid; GetWindowThreadProcessId(h, out pid);
                if (pid == (uint)me) return true;
                string pn;
                if (!names.TryGetValue(pid, out pn)) { try { pn = Process.GetProcessById((int)pid).ProcessName.ToLowerInvariant(); } catch { pn = ""; } names[pid] = pn; }
                if (pn == "consoleenhancerengine") return true;
                if (procs.Contains(pn)) { hay = true; return false; }
                if (titles.Count > 0)
                {
                    StringBuilder sb = new StringBuilder(256); GetWindowText(h, sb, 256);
                    string tl = sb.ToString().ToLowerInvariant();
                    foreach (string t in titles) if (tl.Contains(t)) { hay = true; return false; }
                }
                return true;
            }, IntPtr.Zero);
            return hay;
        }

        // ------------------------------------------------------------------ abrir la app
        static DateTime ultimaVez = DateTime.MinValue;

        public static string Ps5App()
        {
            List<string> c = new List<string>();
            foreach (string pf in new[] { Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles) })
                if (!string.IsNullOrEmpty(pf)) { c.Add(Path.Combine(pf, @"Sony\PS Remote Play\RemotePlay.exe")); c.Add(Path.Combine(pf, @"chiaki-ng\chiaki.exe")); }
            string la = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            c.Add(Path.Combine(la, @"Programs\chiaki-ng\chiaki.exe"));
            foreach (string p in c) if (File.Exists(p)) return p;
            return null;
        }

        static string Edge()
        {
            foreach (string pf in new[] { Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles) })
            {
                if (string.IsNullOrEmpty(pf)) continue;
                string p = Path.Combine(pf, @"Microsoft\Edge\Application\msedge.exe");
                if (File.Exists(p)) return p;
            }
            return null;
        }

        public static void AbrirSiFalta()
        {
            if (!On || modo == "web" || (DateTime.Now - ultimaVez).TotalSeconds < 20) return;   // (los relevos del motor: no abrirla dos veces; web: la abre Playnido)
            if (HayVentana(Ventanas)) return;
            ultimaVez = DateTime.Now;
            if (modo == "ps5app")
            {
                string app = Ps5App();
                if (app == null) { Log.Write("Remote Play PS5: no hay ninguna ventana de " + Ventanas + " ni esta instalado PS Remote Play / chiaki-ng: abrela a mano"); return; }
                Process.Start(new ProcessStartInfo(app) { UseShellExecute = true, WorkingDirectory = Path.GetDirectoryName(app) });
                Log.Write("Remote Play PS5: abierto " + app);
            }
            else
            {
                string edge = Edge();
                if (edge == null) { Log.Write("Remote Play Xbox: no hay ninguna ventana de " + Ventanas + " ni Edge: abre la app de Xbox a mano"); return; }
                // (perfil propio: es otra instancia de Edge y valen las opciones; sin pausar el video tapado por el motor)
                string perfil = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"ConsoleEnhancer\edge_xbox");
                Directory.CreateDirectory(perfil);
                string args = "--app=https://www.xbox.com/play --user-data-dir=\"" + perfil + "\" --start-maximized --no-first-run " +
                              "--disable-features=CalculateNativeWinOcclusion --disable-backgrounding-occluded-windows --disable-renderer-backgrounding";
                Process.Start(new ProcessStartInfo(edge, args) { UseShellExecute = false });
                Log.Write("Remote Play Xbox: abierto xbox.com/play en Edge (perfil " + perfil + ")");
            }
        }
    }

    // (10-12-2026, Playnido) La espera de la imagen con el Remote Play INTEGRADO (WaitForSignal y RunMpv, Switch2Magpie.cs). Con la PS5
    // apagada, en reposo o con Remote Play ya abierto en otro dispositivo, el motor (fuente=puente) esta bien y esperando la imagen del puente:
    // antes se cerraba a los 60 s como uno colgado («El motor propio no da imagen en 60 s: se cierra»), se abria otro cada minuto y a los ~20
    // intentos salia «No se puede abrir la capturadora», sin capturadora. Ahora:
    //  - el motor que ya arranco (su enlace) se deja esperando mientras el puente conecta, espera a la PS5 o reintenta; solo se cierra y se abre
    //    otro, como siempre, si no llega a arrancar o si la sesion lleva abierta 45 s sin imagen (eso si seria el motor o el puente);
    //  - la pantalla de carga (y la etiqueta del menu de ajustes, MenuControles.cs) dice lo que pasa con la PS5: PuentePs5.FraseEspera;
    //  - si el puente se para (la PS5 no contesta y lo deja: «sesion-detenido»), se vuelve a arrancar a los 10 s (antes lo hacia cada motor
    //    relanzado, ArgsMotor);
    //  - solo se deja de esperar con un motivo de Remote Play: lo que no se arregla solo (sin emparejar, credenciales dañadas, sin el puente,
    //    el mismo fallo 3 veces seguidas: PuentePs5.SinArreglo) o 20 min sin imagen. RunMpv lo dice con Fatal (RpAviso), nunca la capturadora
    partial class TrayApp
    {
        const int RpEsperaMaxMin = 20;          // sin imagen de la PS5 tanto tiempo seguido: se deja (lo que tardaban los ~20 intentos de antes)
        const int RpConectadoSinImagenS = 45;   // la sesion abierta y el motor sin imagen tanto: se cierra el motor y se abre otro, como siempre
        const int RpPuenteOtraVezS = 10;        // el puente parado sin imagen: se vuelve a arrancar a los tantos s
        DateTime rpEsperaDesde = DateTime.MinValue;     // desde cuando se espera la imagen de la PS5 (se quita al llegar)
        DateTime rpPuenteParadoEn = DateTime.MinValue;  // desde cuando esta parado el puente sin imagen
        volatile string rpRendido;                       // el motivo de dejar de esperar (RunMpv: Fatal con el)
        int rpMotorDicho = -1;                           // el motor del que ya se dijo que sigue esperando (una vez al registro)

        // WaitForSignal, pasado engineMaxSecs sin imagen: true = el motor sigue esperando a la PS5 (no se cierra)
        bool RpMotorEspera(Process p)
        {
            // (no llego a arrancar -sin enlace-: colgado con la grafica o NVIDIA; se cierra como siempre)
            if (capEnlaceDe != p) return false;
            double con = PuentePs5.ConectadoSegundos;
            if (con >= RpConectadoSinImagenS)
            {
                Log.Write("Remote Play integrado: la sesion con la PS5 lleva " + (int)con + " s abierta y el motor sigue sin imagen: se cierra y se abre otro");
                return false;
            }
            if (rpMotorDicho != p.Id)
            {
                rpMotorDicho = p.Id;
                Log.Write("Remote Play integrado: el motor (pid " + p.Id + ") esta en marcha esperando la imagen de la PS5 (" + PuentePs5.FraseEspera() + "): no se cierra");
            }
            return true;
        }

        // WaitForSignal, cada vuelta sin imagen: vigila el puente (lo arranca otra vez si se ha parado) y dice si se deja de esperar (rpRendido)
        bool RpRendirse()
        {
            // (con otra fuente de imagen elegida mientras tanto, el puente parado es lo que toca: ni se arranca ni se deja de esperar por el)
            if (!RemotePlay.Integrado) return false;
            DateTime now = DateTime.Now;
            if (rpEsperaDesde == DateTime.MinValue) rpEsperaDesde = now;
            // (emparejando desde el panel: el puente esta parado a proposito -PuentePs5.Emparejar- y el «sin emparejar» de antes ya no vale)
            if (PuentePs5.Emparejando) { rpPuenteParadoEn = DateTime.MinValue; return false; }
            string fin = PuentePs5.SinArreglo();
            if (fin == null && (now - rpEsperaDesde).TotalMinutes >= RpEsperaMaxMin)
                fin = Deteccion.Tx.T("La PS5 no ha dado imagen en " + RpEsperaMaxMin + " minutos (" + PuentePs5.FraseEspera(true) + ")",
                                     "The PS5 has given no picture in " + RpEsperaMaxMin + " minutes (" + PuentePs5.FraseEspera(true) + ")");
            if (fin != null)
            {
                rpRendido = fin;
                Log.Write("Remote Play integrado: se deja de esperar la imagen de la PS5: " + fin);
                return true;
            }
            if (PuentePs5.Corriendo) { rpPuenteParadoEn = DateTime.MinValue; return false; }
            if (rpPuenteParadoEn == DateTime.MinValue) { rpPuenteParadoEn = now; return false; }
            if ((now - rpPuenteParadoEn).TotalSeconds < RpPuenteOtraVezS) return false;
            rpPuenteParadoEn = DateTime.MinValue;
            Log.Write("Remote Play integrado: el puente se ha parado sin imagen de la PS5 (" + PuentePs5.FraseEspera() + "): se vuelve a arrancar");
            try { PuentePs5.Iniciar(); } catch (Exception ex) { Log.Error("Remote Play integrado: arrancando el puente otra vez", ex); }
            return false;
        }

        // RunMpv: el aviso al dejar de esperar (Fatal). rendido = el motivo de RpRendirse; si no, el de los intentos (como el de la capturadora)
        static string RpAviso(string rendido, int intentos)
        {
            if (rendido != null)
                return Deteccion.Tx.T("Remote Play de la PS5: " + rendido + ".", "PS5 Remote Play: " + rendido + ".");
            if (RemotePlay.Integrado)
                return Deteccion.Tx.T("Remote Play de la PS5: no llega su imagen (" + intentos + " intentos; " + PuentePs5.FraseEspera(true) + "). ¿Está encendida, con Remote Play activado y en la misma red?",
                                      "PS5 Remote Play: its picture does not arrive (" + intentos + " tries; " + PuentePs5.FraseEspera(true) + "). Is it on, with Remote Play enabled and on the same network?");
            if (RemotePlay.Modo == "web")   // (la app de navegador de Playnido: Netflix, YouTube...)
                return Deteccion.Tx.T("No llega la imagen de la ventana de la app (" + intentos + " intentos). ¿Sigue abierta?",
                                      "The picture of the app's window does not arrive (" + intentos + " tries). Is it still open?");
            return Deteccion.Tx.T("Remote Play: no llega la imagen de la ventana de la app (" + intentos + " intentos). ¿Está abierta la app de Remote Play?",
                                  "Remote Play: the picture of the app's window does not arrive (" + intentos + " tries). Is the Remote Play app open?");
        }

        // ---------------- prueba sin PS5 ni puente (dentro de --test-menu-ajustes, AjustesSelfTest, con RemotePlay.modo ya en "ps5") ----------------
        // (10-12-2026, Playnido) el motor con lo del puente y lo que dice y decide la espera de la imagen, con las lineas del puente puestas a
        // mano (PuentePs5.Linea; el puente no se arranca). Sin EngineArgs: arrancaria el puente (RemotePlay.ArgsMotor)
        static void RpPrueba(System.Text.StringBuilder sb, ref int fails, Func<TrayApp> jugando, Process yo)
        {
            int f = 0;
            Action<string, bool, string> ok = delegate (string titulo, bool r, string dato)
            {
                if (!r) f++;
                sb.Append(r ? "OK    " : "FALLO ").Append(titulo).Append(dato != null ? ": " + dato : "").Append("\r\n");
            };
            System.Globalization.CultureInfo ic = System.Globalization.CultureInfo.InvariantCulture;
            string tamAntes = RemotePlay.Tam;
            try
            {
                // (el usuario: «se sigue viendo borroso»; log del 09-12 13:30:40: el motor del puente con fps=60000/1001 y, en el menu de la
                // consola, la captura de 4K sin enfoque). remoteplay_tam=1280x720 es para la ventana de una app: con el integrado no cuenta
                RemotePlay.Tam = "1280x720";
                TrayApp a = jugando();
                a.cfg.Capturas120 = new[] { "1920x1080", "2560x1440" }; a.cfg.Mode120 = true; a.cfg.HomeNative = true;
                string set = EngineSessionSet(a.cfg, false);
                ok("Remote Play integrado: el motor con lo del puente (perfil de 120, menu de la consola, remoteplay_tam=1280x720)",
                   set.StartsWith("capture=1920x1080 fps=60 format=nv12 ", StringComparison.Ordinal), set.Length > 60 ? set.Substring(0, 60) + "..." : set);
                double enMenu = EngineSharpen(a.cfg);
                a.cfg.HomeNative = false;
                double enJuego = EngineSharpen(a.cfg);
                ok("Remote Play integrado: el enfoque de 1080p tambien en el menu de la consola", enMenu > 0 && Math.Abs(enMenu - enJuego) < 1e-9,
                   "menu " + enMenu.ToString("0.00", ic) + ", juego " + enJuego.ToString("0.00", ic));
                a.cfg.Mode120 = false; a.cfg.CapMode = true; a.cfg.Mode40 = true;
                ok("Remote Play integrado: sin 120 (el stream llega a 60) y el modo 40 a 60",
                   !a.cfg.Captura120Ok("1920x1080") && a.cfg.FramerateNow == RemotePlay.FpsIntegrado && a.Aviso120NoCabe().Contains("Remote Play"), a.Aviso120NoCabe());
                ok("Remote Play integrado: sin repuestos de la capturadora", CapturaSegura.Efectivo(a.cfg).Key == "1920x1080@60@nv12", CapturaSegura.Efectivo(a.cfg).Key);
            }
            finally { RemotePlay.Tam = tamAntes; }

            System.Reflection.MethodInfo linea = typeof(PuentePs5).GetMethod("Linea", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Static);
            if (linea == null) { f++; sb.Append("FALLO no se encuentra PuentePs5.Linea para la prueba de la espera de la PS5\r\n"); }
            else if (!PuentePs5.Disponible)
                ok("Remote Play integrado sin el puente (puente\\CePuentePs5.exe): se deja de esperar con su motivo", PuentePs5.SinArreglo() != null, PuentePs5.FraseEspera());
            else if (PuentePs5.Corriendo)
                ok("(la espera de la PS5 no se prueba: hay un puente en marcha)", true, null);
            else
            {
                Action<string> dice = delegate (string l) { linea.Invoke(null, new object[] { "CE-PUENTE " + l }); };
                bool inglesAntes = Tx.Ingles;
                try
                {
                    // (en los dos idiomas: los textos son de Tx.T y la logica compara con lo que da cada uno)
                    foreach (bool ingles in new[] { false, true })
                    {
                        Tx.Ingles = ingles;
                        sb.Append(ingles ? "(la espera de la PS5, en ingles)\r\n" : "(la espera de la PS5, en español)\r\n");
                        dice("arrancado pid=1"); dice("conectando host=192.0.2.1");
                        ok("Espera: conectando", PuentePs5.FraseEspera() == Tx.T("Conectando con la PS5…", "Connecting to the PS5…") && PuentePs5.SinArreglo() == null, PuentePs5.FraseEspera());
                        dice("conectando reposo La consola esta en reposo");
                        ok("Espera: la PS5 en reposo (y en el aviso final, sin «se conecta en cuanto la enciendas»)", PuentePs5.FraseEspera().Contains(Tx.T("en reposo", "rest mode")) &&
                           PuentePs5.FraseEspera(true) == Tx.T("La PS5 está en reposo", "The PS5 is in rest mode"), PuentePs5.FraseEspera());
                        // (log del usuario 10-12 13:30:18-13:30:31: «already in use» cada 1,5 s hasta conectar)
                        dice("conectando host=192.0.2.1"); dice("caida sesion Remote Play on Console is already in use [http=403 razon=0x80108b10]"); dice("conectando host=192.0.2.1");
                        ok("Espera: la PS5 ya en uso (HTTP 403), reintentando", PuentePs5.FraseEspera().Contains(Tx.T("ya está en uso", "already in use")) && PuentePs5.SinArreglo() == null, PuentePs5.FraseEspera());
                        string apagada = "sesion Unknown Session Request Error [http=0 razon=0x00000000]";
                        dice("caida " + apagada);
                        ok("Espera: la PS5 apagada (sin respuesta, http=0) no es «rechazó la sesión (código HTTP 0)»",
                           PuentePs5.FraseEspera().StartsWith(Tx.T("No se encuentra la PS5", "Can't find the PS5"), StringComparison.Ordinal) && !PuentePs5.Motivo(apagada).Contains("HTTP 0"), PuentePs5.FraseEspera() + " / " + PuentePs5.Motivo(apagada));
                        string reposo = "Remote has disconnected from Stream Connection the because Server shut down [http=200 razon=0x00000000]";   // (log 10-12 13:38:04)
                        ok("Motivo: la PS5 apagada o en reposo jugando (texto de libchiaki)", PuentePs5.Motivo(reposo) == Tx.T("La PS5 se apagó o entró en reposo", "The PS5 shut down or went to rest mode"), PuentePs5.Motivo(reposo));
                        // (los demas textos de chiaki_quit_reason_string que antes no se reconocian)
                        string corta = "Remote has disconnected from Stream Connection [http=200 razon=0x00000000]", psn = "The Console Registration using PSN has failed [http=0 razon=0x00000000]",
                               cuelga = "sesion Remote Play on Console has crashed [http=0 razon=0x00000000]", ctrl = "Ctrl failed to connect [http=200 razon=0x00000000]";
                        ok("Motivo: la PS5 corta la sesion, PSN, Remote Play colgado, control sin conectar (textos de libchiaki)",
                           PuentePs5.Motivo(corta) == Tx.T("La PS5 cortó la sesión", "The PS5 ended the session") && PuentePs5.Motivo(psn) == Tx.T("Credenciales caducadas: vuelve a emparejar", "Credentials expired: pair again") &&
                           PuentePs5.Motivo(cuelga) == Tx.T("Remote Play de la PS5 falló: reinicia la consola", "Remote Play on the PS5 failed: restart the console") && PuentePs5.Motivo(ctrl).StartsWith(Tx.T("No se alcanza la PS5", "Cannot reach the PS5"), StringComparison.Ordinal),
                           PuentePs5.Motivo(corta) + " / " + PuentePs5.Motivo(psn) + " / " + PuentePs5.Motivo(cuelga) + " / " + PuentePs5.Motivo(ctrl));
                        dice("error sesion-detenido Unknown Session Request Error [http=0 razon=0x00000000]"); dice("parado ok");
                        ok("Espera: el puente parado tras no contestar la PS5: se reintenta, sin rendirse",
                           PuentePs5.FraseEspera().EndsWith(Tx.T(" · se reintenta", " · retrying"), StringComparison.Ordinal) && PuentePs5.SinArreglo() == null, PuentePs5.FraseEspera());
                        dice("arrancado pid=1"); dice("conectado Sesion de Remote Play abierta (imagen, sonido y mando)");
                        ok("Espera: la PS5 conectada, sin imagen aun", PuentePs5.FraseEspera() == Tx.T("PS5 conectada · esperando su imagen", "PS5 connected · waiting for its picture"), PuentePs5.FraseEspera());
                        // el motor que ya arranco (su enlace) no se cierra a los 60 s esperando a la PS5; el que no llego a arrancar, como siempre
                        dice("conectando host=192.0.2.1");
                        TrayApp b = jugando(); b.capEnlaceDe = yo;
                        ok("Espera: el motor que ya arranco sigue esperando a la PS5", b.RpMotorEspera(yo), null);
                        b.capEnlaceDe = null;
                        ok("Espera: el motor que no llego a arrancar se cierra como siempre", !b.RpMotorEspera(yo), null);
                        // la sesion abierta y el motor sin imagen: se espera hasta RpConectadoSinImagenS y despues se cierra y se abre otro. El
                        // puente «en marcha» es este mismo proceso, solo para ConectadoSegundos: no se le manda nada y se quita enseguida
                        System.Reflection.FieldInfo fProc = typeof(PuentePs5).GetField("proc", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Static),
                                                    fCon = typeof(PuentePs5).GetField("conectadoEn", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Static);
                        if (fProc == null || fCon == null) { f++; sb.Append("FALLO no se encuentra PuentePs5.proc / conectadoEn\r\n"); }
                        else
                        {
                            dice("conectado Sesion de prueba");
                            bool recien, pasado; double segs;
                            try
                            {
                                fProc.SetValue(null, yo);
                                b = jugando(); b.capEnlaceDe = yo;
                                recien = b.RpMotorEspera(yo);
                                fCon.SetValue(null, DateTime.Now.AddSeconds(-(RpConectadoSinImagenS + 5)));
                                segs = PuentePs5.ConectadoSegundos;
                                pasado = !b.RpMotorEspera(yo);
                            }
                            finally { fProc.SetValue(null, null); }
                            ok("Espera: la PS5 conectada sin imagen: el motor espera " + RpConectadoSinImagenS + " s y luego se cierra y se abre otro", recien && pasado && segs >= RpConectadoSinImagenS,
                               segs.ToString("0", ic) + " s");
                            dice("conectando host=192.0.2.1");
                        }
                        b = jugando();
                        ok("Espera: sin rendirse mientras la PS5 puede llegar (y sin arrancar el puente aun)", !b.RpRendirse() && b.rpRendido == null, null);
                        b.rpEsperaDesde = DateTime.Now.AddMinutes(-(RpEsperaMaxMin + 1));
                        ok("Espera: " + RpEsperaMaxMin + " min sin imagen: se deja con un aviso de Remote Play",
                           b.RpRendirse() && b.rpRendido != null && RpAviso(b.rpRendido, 3).Contains("Remote Play"), b.rpRendido != null ? RpAviso(b.rpRendido, 3) : null);
                        dice("error credenciales Credenciales danadas: hay que emparejar otra vez"); dice("parado ok");
                        b = jugando();
                        ok("Espera: credenciales dañadas: se deja de esperar ya", b.RpRendirse() && b.rpRendido != null, b.rpRendido != null ? RpAviso(b.rpRendido, 3) : null);
                        ok("A los 20 intentos con Remote Play, nunca «la capturadora»", !RpAviso(null, 20).Contains(Tx.T("capturadora", "capture card")), RpAviso(null, 20));
                        // la etiqueta del menu de ajustes (MenuControles.cs) con una frase larga y poco sitio: lo primero, sin pisar el titulo
                        using (System.Drawing.Bitmap bm = new System.Drawing.Bitmap(8, 8))
                        using (System.Drawing.Graphics g = System.Drawing.Graphics.FromImage(bm))
                        using (System.Drawing.Font fe = PrismaUi.BodyFont(17))
                        {
                            string corto = Tx.T("La PS5 rechazó la conexión", "The PS5 refused the connection");
                            string largo = PuentePs5.Motivo("sesion Connection Refused in Session Request [http=0 razon=0x00000000]") + Tx.T(" · se reintenta", " · retrying");
                            string r1 = AjCabeEtiqueta(g, largo, fe, MenuEstilo.Mide(g, corto, fe) + 4), r2 = AjCabeEtiqueta(g, largo, fe, 5000);
                            ok("Menu de ajustes: la frase de la PS5 recortada a lo que cabe", largo.StartsWith(corto + " (", StringComparison.Ordinal) && r1 == corto && r2 == largo, r1);
                        }
                        // con otra fuente de imagen elegida mientras se espera: ni se deja de esperar ni se arranca el puente
                        System.Reflection.FieldInfo modo = typeof(RemotePlay).GetField("modo", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Static);
                        if (modo != null)
                        {
                            try
                            {
                                modo.SetValue(null, "ps5app");
                                b = jugando();
                                ok("Espera: con otra fuente de imagen elegida, el puente no cuenta", !b.RpRendirse() && b.rpRendido == null, null);
                                ok("La ventana de PS Remote Play: el aviso de los 20 intentos, de Remote Play", RpAviso(null, 20).Contains("Remote Play") && !RpAviso(null, 20).Contains(Tx.T("capturadora", "capture card")), RpAviso(null, 20));
                                modo.SetValue(null, "web");
                                ok("La app de navegador de Playnido: sus avisos, sin Remote Play", !RpAviso(null, 20).Contains("Remote Play") && b.Aviso120NoCabe().Contains(Tx.T("la imagen de la app", "the app's picture")),
                                   RpAviso(null, 20) + " / " + b.Aviso120NoCabe());
                            }
                            finally { modo.SetValue(null, "ps5"); }
                        }
                        // sin emparejar (CePuentePs5.cpp: lo dice al arrancar y se queda sin consola): se deja de esperar ya; emparejando desde el
                        // panel (el puente parado a proposito, PuentePs5.Emparejar), no, y emparejada se sigue esperando
                        dice("arrancado pid=1"); dice("error sin-credenciales Hay que emparejar primero con la PS5");
                        b = jugando();
                        ok("Espera: sin emparejar: se deja de esperar ya", b.RpRendirse() && b.rpRendido != null, b.rpRendido != null ? RpAviso(b.rpRendido, 3) : null);
                        System.Reflection.FieldInfo emp = typeof(PuentePs5).GetField("emparejando", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Static);
                        if (emp == null) { f++; sb.Append("FALLO no se encuentra PuentePs5.emparejando\r\n"); }
                        else
                        {
                            emp.SetValue(null, true);
                            try
                            {
                                b = jugando();
                                ok("Espera: emparejando desde el panel: se sigue esperando", !b.RpRendirse() && b.rpRendido == null &&
                                   PuentePs5.FraseEspera() == Tx.T("Emparejando con la PS5…", "Pairing with the PS5…"), PuentePs5.FraseEspera());
                                PuentePs5.Detener();   // (lo que hace Emparejar; sin un puente en marcha solo cambia el estado)
                            }
                            finally { emp.SetValue(null, false); }
                            ok("Espera: emparejada: se sigue esperando (y el puente se arranca a los " + RpPuenteOtraVezS + " s)", !b.RpRendirse() && b.rpRendido == null, PuentePs5.FraseEspera());
                        }
                        dice("conectado Sesion de prueba"); dice("parado ok");   // (como estaba: sin error guardado)
                    }
                }
                finally { Tx.Ingles = inglesAntes; }
            }
            fails += f;
        }
    }
}
