// scripts/compile-capture.ps1 -PruebaPanelNido. Las escenas se dibujan en memoria.
// Solo varía el foco en controles que lo muestran. Las listas de objetivos,
// el chat y los subtítulos se evalúan también sobre fondos claros y oscuros.
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Diagnostics;
using System.IO;
using System.Collections.Generic;
using System.Text;
namespace ConsoleEnhancer
{
    static class PruebaPanelNido
    {
        static readonly string[] casos = {
            "Pausa", "Texto sin selección", "Objetivos", "Subtítulos", "Barras", "Fondo",
            "Pausa con fondo complejo", "Centrado", "Translúcido a 720p", "Texto a 720p",
            "Marcador", "Chat", "Tres opciones", "Dos etiquetas", "HUD superior", "HUD inferior", "Pausa con marco", "Separadores uniformes", "Una sola línea"
        };
        static readonly byte[] plano = new byte[640*360*4];
        static readonly string[] es = { "Continuar","Cargar partida","Opciones","Volver al título","Salir del juego" };
        static readonly string[] en = { "Resume", "Load Game", "Settings", "Help", "Quit" };
        static readonly string[] opciones = { "Resolución", "Contraste", "Brillo", "Saturación", "Desenfoque" };

        static byte[] Dibuja(int x, int foco, int dy, int caso, bool clara, string[] textos)
        {
            bool doble = caso==8 || caso==9;
            using (var b = new Bitmap(doble ? 1280 : 640, doble ? 720 : 360,PixelFormat.Format32bppRgb))
            using (var g = Graphics.FromImage(b))
            using (var fuente = new Font("Segoe UI",dy*0.49f,FontStyle.Regular,GraphicsUnit.Pixel))
            using (var centrado=new StringFormat {Alignment=StringAlignment.Center,LineAlignment=StringAlignment.Center})
            using (var barra = new SolidBrush(clara ? Color.FromArgb(32,44,66) : Color.FromArgb(44,122,160)))
            {
                if (doble) g.ScaleTransform(2,2);
                g.TextRenderingHint=System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
                g.Clear(clara ? Color.FromArgb(224,225,230) : Color.FromArgb(29,31,44));
                if (caso == 5 || caso == 6 || caso == 8 || caso==9)
                {
                    Random rnd = new Random(9631+x+dy);
                    for(int i=0;i<(doble ? 75 : 3200);i++)
                        g.DrawLine(Pens.Teal,rnd.Next(640),rnd.Next(360),rnd.Next(640),rnd.Next(360));
                    if (doble) using(var cristal=new SolidBrush(Color.FromArgb(190,clara?Color.Beige:Color.Black))) g.FillRectangle(cristal,x-15,32,175,300);
                    if (caso == 6) g.FillRectangle(Brushes.MidnightBlue,x-12,32,175,300);
                }
                if (caso!=5)
                for(int i=0; i<textos.Length; i++)
                {
                    if (caso==12 && i>=3) break;
                    int y=(360-dy*(caso==12?3:5))/2+i*dy;
                    if(caso==2) y=18+i*dy;
                    if(caso==3) y=295+i*dy/2;
                    if (caso==13) { if(i>=2) break; y=140+i*dy; }
                    if (caso==14) { if(i>=3) break; y=20+i*dy; }
                    if (caso==15) { if(i>=3) break; y=250+i*dy; }
                    if (caso==10) g.FillRectangle(barra,x-7,y+1,158,dy-2);
                    if (caso==11) y = 16+i*dy/2;
                    if(caso>=16) {
                        using(var pluma = new Pen(clara ? Color.FromArgb(86,61,24) : Color.FromArgb(201,157,92),2)) {
                            if (caso==16 && i==foco) g.DrawRectangle(pluma,x-7,y+1,158,dy-2);
                            if (caso==17 || (caso==18 && i==foco)) g.DrawLine(pluma,x-7,y,x+151,y);
                        }
                    }
                    else if (i==foco && caso!=10)
                        g.FillRectangle(barra,x-7,y+1,158,dy-2);
                    if (caso==4) {
                        g.FillRectangle(Brushes.Red,x,y+dy/2,125,6);
                        g.FillRectangle(Brushes.Green,x,y+dy/2,62+i*7,6);
                        continue;
                    }
                    var tinta = clara && i!=foco ? Brushes.Black : Brushes.White;
                    if (caso==10) tinta=Brushes.White;
                    if (caso>=16 && clara) tinta=Brushes.Black;
                    if(caso==7)
                        g.DrawString(textos[i],fuente,tinta,new PointF(x+66,y+dy/2),centrado);
                    else
                        g.DrawString(textos[i],fuente,tinta,x,y+dy/5);
                }
                if(doble)
                using (var reducida=new Bitmap(640,360,PixelFormat.Format32bppRgb))
                {
                    using(var s=Graphics.FromImage(reducida))
                    {
                        s.InterpolationMode=System.Drawing.Drawing2D.InterpolationMode.HighQualityBilinear;
                        s.DrawImage(b,0,0,640,360);
                    }
                    return Lee(reducida);
                }
                return Lee(b);
            }
        }
        static byte[] Lee(Bitmap b)
        {
            BitmapData d=b.LockBits(new Rectangle(0,0,640,360),ImageLockMode.ReadOnly,PixelFormat.Format32bppRgb);
            try { Marshal.Copy(d.Scan0,plano,0,plano.Length); return plano; }
            finally{b.UnlockBits(d);}
        }

        // Ventanas, vallas, gradas y luces sobre un fondo con horizonte.
        // Las barras y la retícula son estáticas mientras el escenario se desplaza.
        static void Escenas(PanelJuegoNido p)
        {
            int falsos=0;
            using (var b=new Bitmap(640,360,PixelFormat.Format32bppRgb))
            using (var g=Graphics.FromImage(b))
            using (var fondo=new System.Drawing.Drawing2D.LinearGradientBrush(new Rectangle(0,0,640,360),Color.LightSteelBlue,Color.DarkSlateGray,90))
            using (var fuente=new Font("Segoe UI",10,FontStyle.Bold,GraphicsUnit.Pixel))
            {
                for(int caso=0;caso<4;caso++)
                for(int f=0;f<80;f++)
                {
                    var r=new Random(710+f/10);
                    g.FillRectangle(fondo,0,0,640,360);
                    int alto=16+(f/10)*4;
                    int izq=(f*3)%48;
                    for(int i=0;i<6;i++) {
                        int x=i*139-izq-62,y=40+r.Next(100);
                        g.FillRectangle(Brushes.DarkSlateGray,x,y,138,290);
                        for (int j=0;j<7;j++)
                        for (int k=0;k<6;k++)
                            g.FillRectangle(r.Next(4)==0?Brushes.DarkKhaki:Brushes.Black,x+5+19*j,y+4+alto*k,6+r.Next(10),alto/2);
                    }
                    if(caso==1)
                        for(int x=izq-48;x<640;x+=12)g.FillRectangle(Brushes.Silver,x,110,4,150);
                    if(caso==2)
                        for(int j=0;j<7;j++) {
                            int y=88+j*alto;
                            g.FillRectangle(j==2?Brushes.Brown:Brushes.DarkGray,0,y,640,alto-2);
                            for(int x=izq-48;x<640;x+=19)
                                g.FillRectangle(r.Next(3)==0?Brushes.Goldenrod:Brushes.Black,x,y+alto/4,5+r.Next(9),alto/2);
                        }
                    if(caso==3)
                        for(int j=0;j<100;j++)
                            g.FillEllipse(j%2==0?Brushes.Black:Brushes.AntiqueWhite,r.Next(640)-izq,r.Next(360),r.Next(3,12),r.Next(3,15));
                    g.FillRectangle(Brushes.DarkRed,27,24,138,6);
                    g.FillRectangle(Brushes.IndianRed,27,24,135-f,6);
                    g.DrawString("Objetivo  " + (235-f) + " m",fuente,Brushes.White,23,32);
                    g.DrawEllipse(Pens.White,311,171,18,18);
                    g.DrawString("32 / 96",fuente,Brushes.White,565,315);
                    if(p.Detecta(Lee(b),2560)) {
                        if(falsos++<4) Console.WriteLine("Falso positivo en fondo {0} imagen {1}",caso,f);
                    }
                }
            }
            Console.WriteLine("Geometría en movimiento, falsos {0}/320",falsos);
            if(falsos>0)throw new Exception("El escenario se confundió con una pausa");
        }
        static int Main()
        {
            try { return Probar(); }
            catch(Exception e) { Console.Error.WriteLine(e); return 1; }
        }

        static int Probar()
        {
            TrayApp.CompruebaNido(Dibuja(60,2,24,0,false,es));
            var p=new PanelJuegoNido();
            Escenas(p);
            int pos=0,neg=0,tp=0,fp=0;
            if(p.Detecta(null,2560)||p.Detecta(new byte[100],2560)||p.Detecta(new byte[640*360*4],1)) throw new Exception("Formato");
            for(int caso=0;caso<casos.Length;caso++)
            {
                int ok=0,all=0;
                foreach(var txt in new[]{es,en,opciones})
                foreach(int dy in new[]{16,22,28,34})
                foreach(int x in new[]{48,246,445})
                foreach(bool clara in new[]{false,true})
                for(int f=0;f<5;f++)
                {
                    bool fijo = caso==1 || caso==2 || caso==3 || caso==5 || caso==9 || caso==10 || caso==11 || caso==17;
                    if ((fijo && f>0) || (caso>=12 && caso<=15 && f>=3) || (caso==13 && f>=2)) continue;
                    if ((caso==5 && (clara || txt!=es)) || (caso==4 && txt!=es) || (caso==6 && clara)) continue;
                    byte[] pixels=Dibuja(x,fijo?-1:f,dy,caso,clara,txt);
                    bool detecta=p.Detecta(pixels,2560);
                    bool debe=caso==0||caso==6||caso==7||caso==8||caso==12||caso==16;
                    if (debe){pos++; if(detecta)tp++;}
                    else {neg++; if(detecta)fp++;}
                    if(detecta==debe) ok++;
                    all++;
                }
                Console.WriteLine("{0}: {1}/{2}",casos[caso],ok,all);
                // No ocultar la pérdida de un tipo de pausa en el promedio de los demás.
                if (ok*100 < all*98) throw new Exception(casos[caso]);
            }
            byte[] muestra=Dibuja(60,2,24,0,false,es);
            var sw=Stopwatch.StartNew();
            for(int i=0; i<250; i++) p.Detecta(muestra,2560);
            Console.WriteLine("Pausa {0}/{1}, falsos {2}/{3}, coste {4:N3} ms/lectura",tp,pos,fp,neg,sw.Elapsed.TotalMilliseconds/250);
            return (tp*100<pos*99 || fp>0) ? 1:0;
        }
    }
    partial class TrayApp
    {
        static void ExigeNido(bool ok, string error)
        {
            if (!ok) throw new Exception(error);
        }

        // Entrada del perfil, modelo de edición a 120 Hz y salida real hacia el
        // motor en memoria. No modifica la pantalla ni las preferencias del PC.
        public static void CompruebaNido(byte[] pausa)
        {
            string d = Environment.GetEnvironmentVariable("CE_PC_DIR");
            ExigeNido(!string.IsNullOrEmpty(d) && Paths.Datos == d && !File.Exists(Path.Combine(d, @"games\efg.txt")), "Falta el perfil aislado");
            Pantalla.HzPrueba = 120;
            Config.EngineActive = true;
            Config cfg = new Config();
            Consolas.Reiniciar("ps5");
            RemotePlay.Poner("");
            var t = new TrayApp(cfg,true);
            t.lsReady = true;
            t.curGame = "PS5: Prueba";
            t.AjustesModelo();
            t.AjPruebaPon("modo","30");
            t.AjPruebaPon("fg","1");
            t.AjPruebaPon("tipo","efg");
            t.AjPruebaPon("efglat","1");
            t.AjPruebaPon("rt","n");
            t.AjPruebaPon("rtq","3");
            Dictionary<string,string> e;
            HashSet<string> changed;
            List<string> desc;
            t.AjRecoge(out e,out changed,out desc);
            t.RtAplicar(e);
            t.EfgAplicar(e);
            ExigeNido(Config.EfgLow && cfg.EfgLiveArgs(true).Contains("efg_modo=latencia"), "No llegó el modo baja latencia");
            ExigeNido(cfg.EnhancedRtLevel == 3, "RT alto");
            cfg.HomeNative=false;
            t.AjustesModelo();
            ExigeNido(t.AjFila("efglat").Val=="1", "No se conservó el modo de FG");
            string antes=cfg.EnhancedRtLiveArgs()+cfg.EfgLiveArgs(true);
            var detector=new MenuNido.Enlace();
            var juego=new byte[640*360*4];
            using (var ms=new MemoryStream())
            using (var w=new StreamWriter(ms,new UTF8Encoding(false)) { AutoFlush=true })
            {
                Action<string> orden=esperado=>{
                    t.NidoEnvia(w,detector,false);
                    string json=Encoding.UTF8.GetString(ms.ToArray()).Trim();
                    ExigeNido(json==(esperado==null?"":"{\"command\":[\"script-message\",\"nido-menu\",\""+esperado+"\"]}"), "Orden inesperada "+json+" (se esperaba "+esperado+")");
                    ms.SetLength(0);
                };
                var c=Consolas.Actual;
                t.NidoPanel(c,juego,2560,false); orden("0");
                ExigeNido(t.NidoIntervalo(1.2)==1.2,"Cambió el muestreo durante el juego");
                t.NidoPanel(c,pausa,2560,false); orden("3");
                t.NidoPanel(c,juego,2560,false); orden(null);
                ExigeNido(t.NidoIntervalo(1.2)<=0.6,"No confirma la salida al juego");
                t.NidoPanel(c,pausa,2560,false); orden(null);
                t.NidoLectura(c,true,false,false);
                t.NidoPanel(c,juego,2560,false); orden(null);
                t.NidoPanel(c,juego,2560,false); orden(null);
                t.NidoLectura(c,false,true,false); orden(null);
                t.NidoLectura(c,false,true,false); orden("0");
                t.NidoPanel(c,pausa,2560,false); orden("3");
                t.NidoPanel(c,pausa,2560,true); orden("0");
                ExigeNido(antes==cfg.EnhancedRtLiveArgs()+cfg.EfgLiveArgs(true),"Cambió el perfil guardado");
                Config.RtOffSesion=true;
                t.NidoPanel(c,pausa,2560,false); orden(null);
            }
            Console.WriteLine("OK perfil de RT y FG de baja latencia a 120 Hz simulados, pausa, menú superpuesto, pérdida de señal y recuperación");
        }
    }
}
