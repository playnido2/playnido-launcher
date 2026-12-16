using System;
using System.Collections.Generic;
using System.Threading;
using ConsoleEnhancer.Deteccion;

namespace ConsoleEnhancer
{
    static class PruebaDeteccionNido
    {
        static int n,mal;
        static void Exige(bool ok, string t) { n++; if(!ok){mal++;Console.WriteLine("Fallo: "+t);} }
        static void Nombre(string valor,string espera)
        {
            string real=TitulosNido.Corregir(valor);
            Exige(real==espera,valor+" => "+real+" esperado "+espera);
        }
        static void Captura(string nombre, TipoCaptura tipo)
        {
            var c=new CapturadoraInfo {Nombre=nombre,Bus="USB"};
            DetectorCapturadoras.Clasificar(c);
            Exige(c.Tipo==tipo,nombre+" => "+c.Tipo);
        }
        static int Main()
        {
            var a=new CapturadoraInfo { Nombre="USB Video", DevicePath=@"\\?\USB#VID_1234&PID_1234#A#{a}" };
            var b=new CapturadoraInfo { Nombre="USB Video", DevicePath=@"\\?\USB#VID_1234&PID_1234#B#{a}" };
            var l=new List<CapturadoraInfo>{a,b};
            string[] otra={"USB Video", @"\\?\USB#VID_1234&PID_1234#C#{a}"};
            DetectorCapturadoras.UnirFuentes(l,new List<string[]> {new[]{"USB Video",b.DevicePath.ToLowerInvariant()},otra,otra});
            Exige(!a.EnMediaFoundation && b.EnMediaFoundation && l.Count==3 && !l[2].EnDirectShow,"mismo nombre, puertos distintos");
            DetectorCapturadoras.UnirFuentes(l,new List<string[]> {new[]{"Entrada",a.DevicePath.Replace("{a}","{mf}")}});
            Exige(a.EnMediaFoundation && l.Count==3,"mismo nodo");
            var errores=new List<string>();
            int video=0;
            using(var salir=new ManualResetEvent(false))
            {
                DetectorCapturadoras.Explorar(260, errores, delegate {video=1;}, delegate { salir.WaitOne(1200); }, delegate {throw new Exception("bloqueo MF");});
                salir.Set();
            }
            Exige(video==1 && errores.Count==2,"el vídeo se conserva si se cuelga el audio y falla MF");
            foreach(string k in new[]{"HDMI to USB Camera","Carte d'acquisition USB","USB3 Video","キャプチャ ボード","USB 采集卡","캡처 보드","USB видеозахват","SDI Input","Tarjeta de captura","Video Grabber"})
                Captura(k,TipoCaptura.Capturadora);
            Captura("OBS Virtual Camera HDMI",TipoCaptura.Virtual);
            Captura("Integrated UVC Camera",TipoCaptura.Webcam);
            a.Formatos=new List<FormatoCaptura>{
                new FormatoCaptura{Ancho=3840,Alto=2160,FpsMax=60,Subtipo="H264"},
                new FormatoCaptura{Ancho=3840,Alto=2160,FpsMax=120,FpsMin=120,Subtipo="YUY2"},
                new FormatoCaptura{Ancho=1920,Alto=1080,FpsMax=60000.0/1001,Subtipo="RGB32"}
            };
            Exige(a.Mejor(2160,60)==a.Formatos[2],"59.94 real frente a 120 fijo");
            foreach(string s in new[]{"Bloodbornevv","Bloodbornev","BloodborneJt","Bloodbornery","BloodborneTbf","Blandborne","Bloodborne M"}) Nombre(s,"Bloodborne");
            foreach(string s in new[]{"Rocket Leagu","Rocket LeagueF","Rocket agu","Rocket ague"}) Nombre(s,"Rocket League");
            foreach(string s in new[]{"Grand Theft Auto V","Grand Theft Auto VI","Grand Theft Auto VII","Bloodborne II","Bloodborne2","Bloodborne Remastered","Hades II","Forza Horizon 4","Forza Horizon 5","Juego especial 47","Xenoblade Chronicles X"}) Nombre(s,s);
            Nombre("Forza Horizon 5v","Forza Horizon 5");
            Exige(JuegoConsola.LimpiaEtiqueta("Bloodbornevv")=="Bloodborne","etiqueta PS");
            Exige(GameNames.Clean("Rocket LeagueF",true)=="Rocket League","etiqueta Switch");
            foreach(string s in new[]{"Estado onli","Abrir","FIN DE AÑO","Estado online","Add friend"}) Exige(JuegoConsola.LecturaBasura(s),s);
            string f;
            foreach(var c in new[]{Consolas.Switch1,Consolas.Switch2})
                Exige(DetectorMenu.EsPantallaConsola("Configuración de la consola\nMandos y sensores",c,out f),"menú "+c.Clave);
            Exige(DetectorMenu.EsPantallaConsola("Personalizar la guía",Consolas.XboxSeries,out f),"guía");
            Exige(DetectorMenu.EsPantallaConsola("Centro de bienvenida",Consolas.Ps5,out f),"inicio");
            bool picker;
            Exige(!HomeHints.IsConsoleScreen("Unlock new outfits and update your character",out picker),"texto de juego");
            Exige(HomeHints.IsConsoleScreen("Tarjetas de juego virtuales",out picker),"Switch");
            Console.WriteLine("{0} pruebas de detección, {1} fallos",n,mal);
            return mal==0 ? 0 : 1;
        }
    }
}