// Compilar junto al lanzador con /main:ConsoleEnhancer.TrayApp y una carpeta de prueba vacía.
using System;
using System.IO;
using System.Collections.Generic;

namespace ConsoleEnhancer
{
    partial class TrayApp
    {
        static void Verify(bool test, string condition)
        {
            if (!test) throw new Exception(condition);
            Console.WriteLine("OK " + condition);
        }
        static int Main(string[] args)
        {
            try
            {
                if (args.Length != 1 || !args[0].StartsWith("--datos=")) return 2;
                string dir = Path.GetFullPath(args[0].Substring(8));
                if (Directory.Exists(dir) && Directory.GetFiles(dir, "*", SearchOption.AllDirectories).Length > 0) return 2;
                Verify(Paths.Datos == dir, "Isolated profile");
                Config cfg = new Config();
                Verify(cfg.EnhancedRtLevel == 0, "RT initially off");
                Consolas.Reiniciar("ps5");
                RemotePlay.Poner("");
                TrayApp t = new TrayApp(cfg, true);
                t.lsReady = true;
                t.curGame = "PS5: Prueba";
                t.AjustesModelo();
                bool fg = Config.EfgEnMenu();
                if (fg)
                {
                    t.AjPruebaPon("modo", "60");
                    t.AjPruebaPon("fg", "1");
                    t.AjPruebaPon("tipo", "efg");
                    t.AjPruebaPon("efglat", "1");
                }
                t.AjPruebaPon("rt", "n");
                t.AjPruebaPon("rtq", "3");
                t.AjPruebaPon("rtref", "3");
                Dictionary<string,string> e;
                HashSet<string> changed;
                List<string> desc;
                t.AjRecoge(out e, out changed, out desc);
                t.RtAplicar(e);
                if (fg)
                {
                    t.EfgAplicar(e);
                    Verify(cfg.EfgLiveArgs(true).Contains("efg_modo=latencia") &&
                           File.ReadAllText(Path.Combine(dir, @"games\efg.txt")).Trim().EndsWith(";1"), "Low latency saved");
                }
                Verify(cfg.EnhancedRtLiveArgs().Contains("rt_nivel=3 rt_reflejos=0.36"), "RT strength + strong reflections");
                Verify(File.ReadAllText(Path.Combine(dir, @"games\enhanced_rt_reflections.txt")).Trim() == "3", "Reflection saved");
                t.AjustesModelo();
                Verify(t.AjFila("rtref").Val == "3", "Reopen menu");
                t.AjPruebaPon("rtref", "0");
                t.AjRecoge(out e, out changed, out desc);
                t.RtAplicar(e);
                Verify(cfg.EnhancedRtLiveArgs().Contains("rt_nivel=3 rt_reflejos=0"), "Reflections off without disabling RT");
                cfg.HomeNative = true;
                Verify(cfg.EnhancedRtLiveArgs().EndsWith("rt=0"), "Home bypass");
                cfg.HomeNative = false;
                Config.RtOffSesion = true;
                Verify(cfg.EnhancedRtLiveArgs().EndsWith("rt=0"), "Crash bypass");
                t.AjustesModelo();
                Verify(t.AjFila("rt").Val == "0" && !t.AjFila("rtref").Visible, "Disabled after GPU failure");
                t.AjRecoge(out e, out changed, out desc);
                t.RtAplicar(e);
                Verify(Config.RtOffSesion && cfg.EnhancedRtLevel == 3, "Unrelated changes cannot reactivate RT");
                t.AjPruebaPon("rt", "n");
                t.AjRecoge(out e, out changed, out desc);
                t.RtAplicar(e);
                Verify(!Config.RtOffSesion && cfg.EnhancedRtOn, "Explicit retry");
                Verify(Config.GenNombre("efg")=="Nido FG" && RtNombre.Contains("Nido RT"), "New display names");
                Environment.SetEnvironmentVariable("CE_MENU_PLAYNIDO","1");
                t.CalPantallaSiToca(e, new HashSet<string>{"rtref"}, desc);
                int request=t.pnPerfilPendiente;
                Verify(request>0 && t.calPantalla==null && t.calTimer==null,"Live background verification");
                t.PnAvisaPerfil(request+1,19);
                Verify(!File.Exists(PnPideArchivo), "Unrelated measurement ignored");
                t.PnAvisaPerfil(request,19);
                Verify(File.Exists(PnPideArchivo) && File.ReadAllText(PnPideArchivo).Contains("desde=perfil-fps "), "FPS request");
                File.Delete(PnPideArchivo);
                t.PnAvisaPerfil(request,19);
                Verify(!File.Exists(PnPideArchivo),"Only once per application");
                t.CalPantallaSiToca(e, new HashSet<string>{"efglat"}, desc);
                t.curGame = "PS5: Otro";
                t.PnAvisaPerfil(t.pnPerfilPendiente,19);
                Verify(!File.Exists(PnPideArchivo),"Different game ignored");
                return 0;
            }
            catch(Exception e) { Console.Error.WriteLine(e); return 1; }
        }
    }
}