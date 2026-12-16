// Ejecutar con scripts/test-capture.ps1. No abre ninguna ventana ni necesita una consola.
using System;
using System.Threading;
using System.IO;
using System.IO.Pipes;
using System.Text;
namespace ConsoleEnhancer.Motor
{
    unsafe partial class Engine
    {
        static void AssertFrame(bool value) { if (!value) throw new Exception("Datos de imagen incorrectos"); }
        static void TestRows(int bytes, int rows, int padding, bool invert)
        {
            int pitch=bytes+padding;
            byte[] original=new byte[pitch*rows], output=new byte[bytes*rows];
            for(int i=0;i<original.Length;i++) original[i]=(byte)(i*11+i/255);
            fixed(byte* from=original) fixed(byte* to=output)
            {
                CopyRows(invert?from+(rows-1)*pitch:from,invert?-pitch:pitch,to,bytes,bytes,rows);
                for (int y=0;y<rows;y++)
                    for(int x=0;x<bytes;x++)
                        AssertFrame(to[y*bytes+x]==from[(invert?rows-1-y:y)*pitch+x]);
            }
        }
        // Usa la misma tubería, el lector JSON y el despachador del motor. El
        // dispositivo de vídeo no se inicializa. No hay esperas de 3 s por prueba.
        static void TestNidoIpc()
        {
            var motor = new Engine(new Settings { Rt = true }, IntPtr.Zero, 1920, 1080);
            string nombre = "playnido-prueba-menu-" + Guid.NewGuid().ToString("N");
            using (var hecho = new AutoResetEvent(false))
            using (var cliente = new NamedPipeClientStream(".", nombre, PipeDirection.InOut))
            {
                var enlace = new MpvIpc(nombre, cmd => {
                    if (cmd.Count == 2 && cmd[0] == "engine" && cmd[1] == "fg-state")
                        return motor.OnMpvCommand(cmd);
                    if (cmd.Count != 3 || cmd[0] != "script-message" || cmd[1] != "nido-menu") return null;
                    string r = motor.OnMpvCommand(cmd);
                    hecho.Set();
                    return r;
                });
                enlace.Start();
                try
                {
                    cliente.Connect(2500);
                    var salida = new StreamWriter(cliente, new UTF8Encoding(false)) { AutoFlush = true };
                    Action<string> enviar = valor => {
                        salida.WriteLine("{\"command\":[\"script-message\",\"nido-menu\",\"" + valor + "\"]}");
                        if (!hecho.WaitOne(2500)) throw new TimeoutException("No se recibió el aviso de menú");
                    };
                    motor.rtValid = true;
                    motor.rtLastCapture = 99;
                    long inicio = Clock.Now;
                    enviar("3");
                    AssertFrame(motor.RtInMenu(Clock.Now) && !motor.rtValid && motor.rtLastCapture == 0);
                    AssertFrame(!motor.RtInMenu(Clock.Now + (long)(3100 / Clock.TickMs)));
                    AssertFrame(motor.RtInMenu(inicio + (long)(2500 / Clock.TickMs)));
                    enviar("0");
                    AssertFrame(!motor.RtInMenu(Clock.Now) && motor.s.Rt);
                    enviar("3");
                    AssertFrame(motor.RtInMenu(Clock.Now));
                    var lector = new StreamReader(cliente,Encoding.UTF8);
                    Action<string> comprobar = texto => {
                        salida.WriteLine("{\"command\":[\"engine\",\"fg-state\"],\"request_id\":80}");
                        var r=lector.ReadLineAsync();
                        AssertFrame(r.Wait(2000) && r.Result != null && r.Result.Contains("\"request_id\":80")
                            && r.Result.Contains("\"data\":\"pnfg " + texto + "\""));
                    };
                    comprobar("espera");
                    motor.s.Efg=3;
                    motor.s.EfgMode=1;
                    motor.s.Mode=30;
                    motor.s.RtLevel=3;
                    motor.s.RtRefl=0.36f;
                    motor.PnSalida(motor.PnRutaSalida());
                    comprobar("1 no 1 0 30 3 36");  // se pidió pero el motor aún no ha usado la cola de Nido FG
                    motor.efgHold=true;
                    motor.PnSalida(motor.PnRutaSalida());
                    comprobar("2 efg 3 1 30 3 36");
                    motor.s.EfgMode=0;
                    comprobar("2 efg 3 1 30 3 36");  // sigue visible la anterior
                    motor.PnSalida(motor.PnRutaSalida());
                    comprobar("3 efg 3 0 30 3 36");
                    motor.efgBroken=true;
                    motor.rtBroken=true;
                    motor.PnSalida(motor.PnRutaSalida());
                    comprobar("4 no 1 0 30 0 0");
                    motor.inStandby=true;
                    comprobar("espera");
                    Console.WriteLine("OK IPC de generación efectiva, cambio de latencia, fallo y relevo");
                    Console.WriteLine("OK IPC de Nido RT, limpieza temporal, caducidad y vuelta al juego sin alterar el perfil");
                }
                finally { enlace.Stop(); }
            }
        }

        public static int TestCapture()
        {
            TestNidoIpc();
            TestRows(1280,720,0,false);
            TestRows(1920,1620,0,false);
            TestRows(1920*4,1080,32,false);
            TestRows(641*3,480,1,true);
            Console.WriteLine("OK RGB, BGRA y NV12 con filas contiguas, relleno e imagen invertida");
            AssertFrame(PuenteSource.FitsNv12(1920,1080,1920,3110400));
            AssertFrame(!PuenteSource.FitsNv12(1920,1080,1920,3110399));
            AssertFrame(!PuenteSource.FitsNv12(1920,1080,1900,3110400));
            AssertFrame(!PuenteSource.FitsNv12(1920,1079,1920,3110400));
            byte[] samples=new byte[4096+3*24];
            fixed(byte* start=samples)
            {
                IntPtr address=(IntPtr)start;
                *(int*)(start+12)=24;
                *(int*)(start+24)=1;
                Action<int> publish=delegate(int i) {
                    byte* b=(byte*)address, slot=b+32+32*i;
                    *(long*)slot=i+1;
                    *(int*)(slot+16)=*(int*)(slot+20)=*(int*)(slot+24)=4;
                    b[4096+i*24]=(byte)(i+42);
                    *(int*)(b+16)=i;
                };
                publish(0);
                var stream=new PuenteSource();
                int count=0;
                stream.Frame+=delegate(IntPtr data,int pitch,int w,int h,int fmt,long arrival,long seq) {
                    AssertFrame(seq==(count==0?1:3) && *(byte*)data==41+seq);
                    AssertFrame(w==4 && h==4 && pitch==4 && fmt==Shaders.FmtNv12);
                    if (++count==1) { publish(1); publish(2); }
                    else stream.Dispose();
                };
                stream.Loop(start,"Local\\PlaynidoTest"+Guid.NewGuid());
                AssertFrame(count==2 && *(int*)(start+20)==-1);
                var fail=new PuenteSource();
                fail.Frame+=delegate { throw new ApplicationException(); };
                try { fail.Loop(start,"Local\\PlaynidoTest"+Guid.NewGuid()); AssertFrame(false); }
                catch(ApplicationException) { AssertFrame(*(int*)(start+20)==-1); }
            }
            Console.WriteLine("OK Remote Play selecciona el fotograma nuevo, valida el tamaño y libera la memoria al fallar");
            return 0;
        }
    }
    class CaptureTest { public static int Main() { return Engine.TestCapture(); } }
}
