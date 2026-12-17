// scripts/compile-capture.ps1 -PruebaMenuNido. No abre la capturadora.
using System;
namespace ConsoleEnhancer
{
    static class PruebaMenuNido
    {
        static int pruebas;
        static void Exige(bool cumple, string caso)
        {
            if (!cumple) throw new InvalidOperationException(caso);
            pruebas++;
        }

        static void Detector(string consola)
        {
            var n = new MenuNido();
            var d = new MaquinaMenu();
            DateTime t = new DateTime(2026,1,1,12,0,0);
            Action<long, VistaMenu, bool, bool> observa = (ms, vista, fuerte, dentro) => {
                var l = new LecturaMenu { Vista = vista, Fuerte = fuerte, Cambia = 0.1 };
                int paso = d.Observa(l,t.AddMilliseconds(ms),dentro);
                n.DesdeDetector(consola,l,d,paso,dentro,ms);
            };
            observa(0, VistaMenu.Juego,false,true);
            Exige(!n.Visible(consola,0), "El estado inicial del perfil no es prueba de menu");
            observa(300, VistaMenu.Menu,false,false);
            Exige(!n.Visible(consola,300), "Una lectura ambigua de la hora no basta");
            observa(460, VistaMenu.Menu,true,false);
            Exige(n.Visible(consola,460), "Menu confirmado");
            d.Hecho(t.AddMilliseconds(460),true);
            observa(710,VistaMenu.Juego,false,true);
            Exige(n.Visible(consola,710), "Error de lectura aislado al mover el cursor");
            observa(960,VistaMenu.MenuTexto,false,true);
            Exige(n.Visible(consola,1400), "Pantalla de ajustes");
            observa(1500,VistaMenu.Plana,false,true);
            Exige(n.Visible(consola,1750), "Transicion oscura");
            observa(2000,VistaMenu.Juego,false,true);
            observa(2250,VistaMenu.Juego,false,true);
            Exige(!n.Visible(consola,2250), "Vuelta al juego en dos observaciones");
            observa(2400,VistaMenu.Menu,true,false);
            observa(2500,VistaMenu.SinSenal,false,false);
            Exige(!n.Visible(consola,2500), "Señal perdida");
        }

        static void Enlace(string consola)
        {
            var n = new MenuNido();
            var e = new MenuNido.Enlace();
            Func<long,string> comando = t=>e.Mensaje(n.Visible(consola,t),t,false);
            Exige(comando(0)=="0", "Motor limpio al conectar");
            Exige(comando(100)==null, "Sin escrituras por fotograma");
            Exige(n.Observa(consola,true,false,false,200), "Despierta el enlace al entrar");
            Exige(comando(200)=="3", "Suspende el efecto");
            Exige(comando(1199)==null && comando(1200)=="3", "Renovacion tras 1 s");
            Exige(e.Mensaje(n.Visible(consola,1260),1260,true)=="3", "Restablece tras reconectar");
            Exige(!n.Observa(consola,true,false,false,1500), "No interrumpe al renovar el menu");
            Exige(comando(2260)=="3" && comando(3260)=="3", "Menu largo");
            Exige(comando(5700)=="0", "Caducidad sin nuevas lecturas");
            Exige(comando(5800)==null, "Sin liberar dos veces");
            n.Observa(consola,true,false,false,5900);
            Exige(comando(5900)=="3", "Reentrada");
            Exige(!n.Observa(consola,false,true,false,6000), "No interrumpe por una lectura fallida");
            Exige(comando(6100)==null, "Sin parpadeos al fallar una lectura");
            Exige(comando(7700)=="0", "Salida con capturas espaciadas");
            n.Observa(consola,true,false,false,8000);
            Exige(comando(8000)=="3" && !n.Visible("otra",8001) && comando(8002)=="0", "Cambio de consola");
            n.Observa(consola,true,false,false,9000);
            n.Observa(consola,false,true,false,9250);
            Exige(n.Observa(consola,false,true,false,9400), "Despierta al volver al juego");
            n.Observa(consola,true,false,false,9600);
            Exige(n.Observa(consola,false,false,true,9700), "Despierta al perder señal");
            n.Observa(consola,true,false,false,10000);
            n.Observa(consola,false,true,false,10100);
            n.Observa(consola,false,false,false,12400);
            Exige(!n.Visible(consola,12401), "Una lectura neutra no recupera un estado ya caducado");
        }

        static void Transicion(string consola)
        {
            var n = new MenuNido();
            Exige(!n.PorConfirmar(0),"Juego sin muestreo extra");
            n.Observa(consola,true,false,false,200);
            n.Observa(consola,false,true,false,1400);
            Exige(n.PorConfirmar(1800) && n.Visible(consola,2500), "No reactiva RT con una sola lectura dudosa");
            Exige(!n.Observa(consola,true,false,false,2900), "Sin alternar al recuperar tras 1,5 s");
            Exige(!n.PorConfirmar(2900), "Vuelve al ritmo normal");
            n.Observa(consola,false,true,false,3200);
            n.Observa(consola,false,true,false,3500);
            Exige(!n.PorConfirmar(3501) && !n.Visible(consola,3501), "Juego confirmado sin más lecturas");
            n.Observa(consola,true,false,false,4000);
            n.Observa(consola,false,true,false,4200);
            Exige(!n.PorConfirmar(6000) && !n.Visible(consola,6000), "Sin señal adicional no mantiene pausa");
        }

        public static int Main()
        {
            try
            {
                foreach(string c in new[]{"ps5","xboxseries","switch1","switch2"}) { Enlace(c); Transicion(c); }
                foreach(string fg in new[]{"rt=1","vfg_mult=2","fsrfg_multi=3","dlss5=1","rtia=1"})
                {
                    Exige(TrayApp.SinReservaPesada(8,"mode=30 " + fg + " upscaler=fsr4"), "sin motor especulativo " + fg);
                    Exige(!TrayApp.SinReservaPesada(12,fg), "con memoria suficiente " + fg);
                }
                Exige(!TrayApp.SinReservaPesada(8,null),"sin perfil");
                Exige(!TrayApp.SinReservaPesada(8,"rt=0 efg=0 vfg_mult=0 rt_nivel=3"),"sin carga");
                Exige(!TrayApp.SinReservaPesada(8,"pre_rt=1 efg=20 efg=4 efg_modo=latencia"),"Opciones retiradas no reservan memoria");
                Detector("ps5");
                Detector("xboxseries");
                Console.WriteLine("OK {0} comprobaciones de menus y enlace Nido",pruebas);
                return 0;
            }
            catch(Exception e) { Console.Error.WriteLine(e.Message); return 1; }
        }
    }
}
