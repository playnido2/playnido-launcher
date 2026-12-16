// scripts/compile-capture.ps1 -PruebaPerfilNido. Solo perfiles de prueba aislados.
using System;
using System.IO;
using System.Collections.Generic;
using System.Globalization;
using ConsoleEnhancer.Deteccion;

namespace ConsoleEnhancer
{
    partial class TrayApp
    {
        static int pnChecks;
        static void ExigeFg(bool ok, string texto)
        {
            if (!ok) throw new Exception(texto);
            pnChecks++;
        }

        static string PnLinea(string datos)
        {
            return "{\"data\":\"pnfg " + datos + "\",\"request_id\":80,\"error\":\"success\"}";
        }

        static void PruebaConfirmacion()
        {
            var a = new object();
            var b = new object();
            var p = new PerfilEnPantalla { Tipo="efg", Base=30, Mult=3, Baja=1, Rt=3, Reflejo=36 };
            foreach(string error in new [] { "espera", "1 vfg 3 0 30 3 36", "2 efg 3 0 30 3 36",
                "3 efg 2 1 30 3 36", "4 efg 3 1 60 3 36", "5 efg 3 1 30 0 0", "6 efg 3 1 30 3 16" })
                ExigeFg(!p.Confirma(a,PnLinea(error)),error);
            ExigeFg(!p.Confirma(a,PnLinea("12 efg 3 1 30 3 36")),"Solo la primera");
            ExigeFg(!p.Confirma(a,PnLinea("12 efg 3 1 30 3 36")),"La imagen no avanza");
            ExigeFg(!p.Confirma(b,PnLinea("21 efg 3 1 30 3 36")),"Motor distinto");
            ExigeFg(p.Confirma(b,PnLinea("22 efg 3 1 30 3 36")),"Dos imágenes del mismo motor");
            ExigeFg(!p.Confirma(b,PnLinea("23 efg 3 0 30 3 36")),"Ya no está en latencia baja");
            ExigeFg(!p.Confirma(b,PnLinea("24 efg 3 1 30 3 36")),"Reanudación");
            ExigeFg(!p.Confirma(b,PnLinea("25 efg 3 1 30 3 36X")),"Datos incompletos");
            ExigeFg(!p.Confirma(b,PnLinea("26 efg 3 1 30 3 36")),"Nueva muestra tras el error");
            foreach(string t in new[]{"no 1","xess 2","smooth 2","vfg 4","fsr3 3"})
            {
                p=new PerfilEnPantalla {Tipo=t.Split(' ')[0],Mult=int.Parse(t.Split(' ')[1]),Base=30};
                ExigeFg(!p.Confirma(b,PnLinea("1 "+t+" 0 30 3 36")) && p.Confirma(b,PnLinea("2 "+t+" 0 30 3 36")),t);
            }
        }

        static void PruebaRelevo()
        {
            string viejo="fg=0 mode=30 efg=2 efg_modo=latencia fsrfg_multi=0 vfg_mult=0 rt=1";
            string nuevo="fg=0 mode=30 efg=0 fsrfg_multi=0 vfg_mult=3 rt=0";
            string a=LiveGeneracionDe(nuevo,viejo);
            string b=LiveGeneracionDe(viejo,nuevo);
            string c=LiveSinGeneracion(nuevo);
            ExigeFg(a.Contains("efg=2") && a.Contains("vfg_mult=0") && !a.Contains("vfg_mult=3") && a.Contains("rt=0"),"VFG se filtró al proceso anterior");
            ExigeFg(b.Contains("efg=0") && b.Contains("vfg_mult=3") && !b.Contains("vfg_mult=0") && b.Contains("rt=1"),"Inverso");
            ExigeFg(!c.Contains("vfg_mult=3") && c.Contains("vfg_mult=0"),"VFG quedó activa al apagar");
        }

        static void PruebaAplicarFg()
        {
            string d = Environment.GetEnvironmentVariable("CE_PC_DIR");
            ExigeFg(!string.IsNullOrEmpty(d) && Paths.Datos == d && !File.Exists(Path.Combine(d, @"games\efg.txt")), "Falta el perfil aislado");
            Pantalla.HzPrueba = 120;
            Config.EngineActive = true;
            Config cfg = new Config();
            Consolas.Reiniciar("ps5");
            RemotePlay.Poner("");
            cfg.VideoSize = "1920x1080";
            cfg.CapMode = false;
            cfg.FgAvailable = true;
            cfg.FgPick30 = "smooth";
            var t=new TrayApp(cfg,true);
            t.lsReady=true;
            t.curGame="PS5: Prueba";
            t.AjustesModelo();
            var orden = new List<KeyValuePair<string,string>>();
            foreach (string kv in new[]{"modo=30","fg=1","tipo=efg","efgmul=3","efglat=1","rt=n","rtq=3","rtref=3"})
            {
                var a = kv.Split('=');
                orden.Add(new KeyValuePair<string,string>(a[0],a[1]));
                int r = t.AjPruebaPon(a[0],a[1]);
                ExigeFg(r==0,"Fila no aceptada: "+kv+" ("+r+")");
            }
            var p=t.PnPedido(101,orden);
            ExigeFg(p.Tipo=="efg" && p.Mult==3 && p.Baja==1 && p.Base==30 && p.Rt==3 && p.Reflejo==36,"Pedido completo");
            HashSet<string> cambios; Dictionary<string,string> valores; List<string> desc;
            t.AjRecoge(out valores,out cambios,out desc);
            ExigeFg(AjVal(valores,"tipo")=="efg" && AjVal(valores,"efgmul")=="3","Selección en captura nueva");
            t.AjustesModelo(); // reproducir el refresco del hilo de UI antes de que arranque el de aplicación
            t.EfgAplicar(valores);
            t.RtAplicar(valores);
            ExigeFg(Config.EfgMult==3 && Config.EfgLow,"Se perdió el multiplicador tras el refresco");
            ExigeFg(File.ReadAllText(Path.Combine(d,@"games\efg.txt")).Trim()=="3;1","Perfil en disco");
            cfg.CapMode=true;
            cfg.FgPick30="efg";
            ExigeFg(cfg.EfgLiveArgs(true).Contains("efg=3 efg_modo=latencia"),"Orden en partida");
            cfg.FgPick30="fsr3";
            ExigeFg(cfg.FsrMulLiveArgs(false).Contains("vfg_mult=0"),"Limpiar VFG cuando el motor vuelve a FSR");
        }

        public static int Main(string[] args)
        {
            try
            {
                PruebaConfirmacion();
                PruebaRelevo();
                PruebaAplicarFg();
                Console.WriteLine("OK {0} controles de FG, RT, perfil y relevo",pnChecks);
                return 0;
            }
            catch(Exception e) { Console.Error.WriteLine(e); return 1; }
        }
    }
}
