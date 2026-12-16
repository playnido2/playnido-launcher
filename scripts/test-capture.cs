// Ejecutar con scripts/test-capture.ps1. No abre ninguna ventana ni necesita una consola.
using System;
using System.Threading;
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
        public static int TestCapture()
        {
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
