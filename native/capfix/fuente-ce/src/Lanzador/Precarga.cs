// Precarga.cs - 07-12-2026 (2.3, Playnido). El usuario: "haz lo de que la consola abra al instante".
//
// Abrir la app costaba ~6,6 s hasta ver la consola: ~1,9 s de la app (arrancar el proceso, leer todo, la pantalla de carga) y ~4,7 s del
// motor (Streamline: slInit + slSetD3DDevice, la capturadora, la primera imagen). Playnido la deja PRECARGADA mientras se esta en el
// launcher: ConsoleEnhancer.exe --precarga hace lo mismo que al abrirse pero sin enseñar nada:
//  - Main: lo que no se nota fuera (leer el ini, los componentes, las escalas y el VRR del perfil de NVIDIA del motor, que se lee al
//    arrancar su proceso) se hace ya; lo que si se nota (que el PC no se suspenda, el plan de energia y los programas de segundo plano,
//    el escritorio negro, Afterburner, el aviso de Defender, el inicio con Windows) espera a que se enseñe: AlMostrar.
//  - TrayApp: sin icono en la bandeja ni pantalla de carga; la preparacion de la sesion (WorkerPrep: lo ultimo elegido con el mando,
//    la consola, el modo) y el motor arrancado ya EN ESPERA (standby=1: Streamline, el dispositivo y DLSS listos, sin la capturadora,
//    escondido y sin pintar; EngineStandby.cs). Luego espera.
//  - "Mostrar" (Playnido, por pad.exe, o una segunda ConsoleEnhancer.exe): la pantalla de carga delante con el texto que da Playnido
//    (precarga_mostrar.txt: titulo= y kicker=), lo de AlMostrar y la sesion de siempre (Worker), que en vez de abrir un motor nuevo
//    DESPIERTA el que espera (~0,5 s: RunMpv -> StandbyForWake). La consola en ~1 s.
//  - "Salir" (Local\ConsoleEnhancer_Salir, el de --salir): se cierra como siempre (el motor en espera con ella).
// Mientras se espera no hay ganchos de teclado ni de raton, ni sonido, ni nada abierto con la capturadora: la consola y el resto del PC
// ni se enteran. Playnido la cierra al abrir un juego del PC (que tenga toda la memoria) y la vuelve a abrir al volver al launcher.
// C# 5
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace ConsoleEnhancer
{
    static class CePrecarga
    {
        public static bool Activa;   // --precarga
        public const string EventoMostrar = "Local\\ConsoleEnhancer_PrecargaMostrar";
        const string EventoSalir = "Local\\ConsoleEnhancer_Salir";   // (el de --salir: ImagenCe.cs CeSalidaRemota)
        public static string Fichero { get { return Path.Combine(Paths.Datos, "precarga_mostrar.txt"); } }
        public static Action AlMostrar;   // (Main: lo que se nota fuera de la app, al enseñarse)
        public static bool Mostrada;

        public static void MirarArgumentos(string[] args)
        {
            foreach (string a in args) if (a == "--precarga") Activa = true;
        }

        // ConsoleEnhancer.exe --mostrar (Playnido al pulsar Jugar): 0 = la precarga se enseña; 2 = no hay ninguna esperando (abrir normal)
        public static int Mostrar()
        {
            return Avisar() ? 0 : 2;
        }

        [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int pid);

        // La orden de enseñarse se oye desde el principio: si llega mientras se prepara, se enseña en cuanto acaba
        static EventWaitHandle mostrarEv;
        // (y el pid en precarga.pid mientras espera: si Playnido se cierra mal, al volver la reconoce como suya y no como «la consola abierta»)
        static string PidFichero { get { return Path.Combine(Paths.Datos, "precarga.pid"); } }
        public static void Escuchar()
        {
            if (mostrarEv != null) return;
            mostrarEv = new EventWaitHandle(false, EventResetMode.AutoReset, EventoMostrar);
            try { File.WriteAllText(PidFichero, System.Diagnostics.Process.GetCurrentProcess().Id.ToString()); } catch { }
        }
        static void Olvidar()
        {
            mostrarEv = null;
            try { File.Delete(PidFichero); } catch { }
        }

        // Hasta la orden: true = enseñarse; false = cerrarse (Salir, o la app cerrandose: hayQueSalir)
        public static bool Esperar(Func<bool> hayQueSalir)
        {
            Escuchar();
            using (EventWaitHandle mostrar = mostrarEv)
            using (EventWaitHandle salir = new EventWaitHandle(false, EventResetMode.AutoReset, EventoSalir))
            {
                Log.Write("Precarga: lista; esperando a que Playnido la enseñe");
                while (true)
                {
                    int i = WaitHandle.WaitAny(new WaitHandle[] { mostrar, salir }, 1000);
                    if (i == 0) { Mostrada = true; Olvidar(); return true; }
                    if (i == 1) { Olvidar(); return false; }   // (si lo coge el --salir de la app, QuitRequested pone userExit: hayQueSalir)
                    if (hayQueSalir()) { Olvidar(); return false; }
                }
            }
        }

        // Segunda ConsoleEnhancer.exe con una precarga esperando (Playnido sin pad.exe, un acceso directo...): le da el texto y la enseña
        public static bool Avisar()
        {
            EventWaitHandle ev;
            if (!EventWaitHandle.TryOpenExisting(EventoMostrar, out ev)) return false;
            // (esta la acaba de abrir Playnido, que esta delante: puede dejar a la precarga ponerse delante; si no, Windows no la deja)
            try { AllowSetForegroundWindow(-1); } catch { }
            using (ev)
            {
                try
                {
                    string t = (Environment.GetEnvironmentVariable("CE_TITULO") ?? "").Trim(), k = (Environment.GetEnvironmentVariable("CE_KICKER") ?? "").Trim();
                    if (t.Length > 0 || k.Length > 0) File.WriteAllText(Fichero, "titulo=" + t + "\nkicker=" + k + "\n", new UTF8Encoding(false));
                }
                catch { }
                ev.Set();
            }
            Log.Write("Ya hay una precarga esperando: se le pide que se enseñe");
            return true;
        }

        // El texto de la pantalla de carga: el que Playnido enseña al pulsar (para que el paso de uno a otro no se note)
        public static void LeerTextos()
        {
            try
            {
                if (!File.Exists(Fichero)) return;
                foreach (string l in File.ReadAllLines(Fichero, Encoding.UTF8))
                {
                    int e = l.IndexOf('=');
                    if (e <= 0) continue;
                    string k = l.Substring(0, e).Trim(), v = l.Substring(e + 1).Trim();
                    if (k == "titulo") SplashForm.PnTitulo = v;
                    else if (k == "kicker") SplashForm.PnKicker = v;
                }
                File.Delete(Fichero);
            }
            catch (Exception ex) { Log.Error("Precarga: el texto de la pantalla de carga", ex); }
        }
    }

    partial class TrayApp
    {
        volatile bool workerPrepDone;

        // (--precarga) la preparacion y el motor en espera; con la orden, la pantalla de carga y la sesion de siempre
        // (Process: System.Diagnostics)
        void PrecargaLoop()
        {
            bool mostrar = true;
            try
            {
                CePrecarga.Escuchar();
                System.Diagnostics.Stopwatch sw = System.Diagnostics.Stopwatch.StartNew();
                if (File.Exists(cfg.EnginePath))
                {
                    WorkerPrep();
                    IntPtr antes = GetForegroundWindow();
                    if (StandbyOn()) PrestartStandby();   // (espera a que este listo, hasta 25 s)
                    else Log.Write("Precarga: sin motor en espera (motor_en_espera=0 o un motor que no lo sabe hacer): solo se adelanta la app");
                    // (el motor escondido no deberia quedarse el primer plano; si lo ha cogido, a la ventana de antes -Playnido-: no hay imagen aun)
                    try
                    {
                        System.Diagnostics.Process se = standbyEngine;
                        uint pid;
                        IntPtr fg = GetForegroundWindow();
                        if (se != null && fg != IntPtr.Zero && antes != IntPtr.Zero && fg != antes)
                        {
                            GetWindowThreadProcessId(fg, out pid);
                            if (pid == (uint)se.Id) { ForceForeground(antes); Log.Write("Precarga: el motor en espera se habia quedado el primer plano: devuelto"); }
                        }
                    }
                    catch { }
                }
                Log.Write("Precarga: preparada en " + sw.ElapsedMilliseconds + " ms" + (standbyEngine != null ? " con el motor en espera (pid " + standbyEngine.Id + ")" : ""));
                mostrar = CePrecarga.Esperar(delegate { return userExit; });
            }
            catch (Exception ex)
            {
                // (algo raro preparandose: sin enseñarse sola -nadie la ha pedido-; espera la orden igual y al enseñarse el Worker repite lo que falte)
                Log.Error("Precarga", ex);
                try { mostrar = CePrecarga.Esperar(delegate { return userExit; }); }
                catch (Exception ex2) { Log.Error("Precarga: esperando la orden", ex2); mostrar = false; }
            }
            if (!mostrar)
            {
                Log.Write("Precarga: cerrada sin enseñarse");
                if (!userExit) OnUi(QuitRequested);
                return;
            }
            CePrecarga.LeerTextos();
            PnSoltar("la precarga se enseña");   // (09-12-2026)
            Log.Write("Precarga: se enseña (" + (standbyEngine != null ? "el motor en espera se despierta" : "sin motor en espera") + ")");
            OnUi(delegate
            {
                try { if (CePrecarga.AlMostrar != null) CePrecarga.AlMostrar(); } catch (Exception ex) { Log.Error("Precarga: al enseñarse", ex); }
                tray.Visible = true;
                if (splash != null)
                {
                    splash.Show();
                    ForceForeground(splash.Handle);   // (la abrio Playnido hace rato: sin esto Windows no la deja ponerse delante)
                    splash.Activate();
                }
                Thread t = new Thread(Worker);
                t.IsBackground = true;
                t.Name = "CeWorker";
                t.Start();
            });
        }
    }
}
