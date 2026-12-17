// Compilar junto con src/Motor y src/Version.cs usando /main:ConsoleEnhancer.Motor.Engine.
// Sin ventana, GPU, capturadora, ajustes del usuario ni caché de sombreadores.
using System;
using System.Collections.Generic;
using System.Reflection;
using ConsoleEnhancer.Motor.Native;

namespace ConsoleEnhancer.Motor
{
    partial class Engine
    {
        static void Check(bool ok, string name)
        {
            if (!ok) throw new Exception(name);
            Console.WriteLine("OK " + name);
        }
        void CheckFrames()
        {
            Check(s.RtGrid(1080, 0) == 2 && s.RtGrid(1080, 2) == 2, "RT 1080p maintains 540p");
            Check(s.RtGrid(2160, 2) == 4 && s.RtGrid(720, 1) == 1, "RT automatic grid");
            s.RtScale = 3; Check(s.RtGrid(1080, 2) == 3, "RT manual grid"); s.RtScale = 0;
            PerfilFps m = new PerfilFps();
            int fps = 0;
            bool fired = false;
            for (int i=0;i<16;i++) fired |= m.Muestra(250,8,i%2==0?7:8,22,0,0,30,4,out fps);
            Check(!fired, "120 fps stable");
            for (int i=0;i<16;i++) fired |= m.Muestra(250,8,i%2==0?7:8,i<8?13:23,0,0,30,4,out fps);
            Check(!fired, "Single dip does not reopen");
            for (int i=0;i<16;i++) fired |= m.Muestra(250,3,3,7,0,0,30,4,out fps);
            Check(!fired, "Static source is not GPU pressure");
            for (int i=0;i<16;i++) fired |= m.Muestra(250,8,i%2==0?7:8,19,0,0,30,4,out fps);
            Check(fired && fps==106, "30 real plus 76 generated with no explicit skips");
            fired = false;
            for (int i=0;i<16;i++) fired |= m.Muestra(250,15,12,0,0,3,60,1,out fps);
            Check(fired && fps==48, "60 Hz profile without FG");
            long at = Clock.Now;
            long ms = (long)Math.Round(1.0 / Clock.TickMs);
            rtValid = true; rtLastCapture = at;
            SetRtMenu("3", at);
            Check(RtInMenu(at + 2990 * ms) && !rtValid && rtLastCapture == 0, "HOME resets both RT histories");
            SetRtMenu("3", at + ms * 1000);
            Check(RtInMenu(at + 3500 * ms) && !RtInMenu(at + 4020 * ms), "Menu refresh and expiry");
            SetRtMenu("30", at);
            SetRtMenu("NaN", at);
            Check(RtInMenu(at + ms) && !RtInMenu(at + 8050 * ms), "Bounded menu signal");
            SetRtMenu("0", at);
            Check(!RtInMenu(at + ms), "Exit menu without waiting");
            float a = RtResumeGain(), b = RtResumeGain(), c = RtResumeGain();
            Check(a>0 && a<.30f && a<b && b<c && c<1 && RtResumeGain()==1 && RtResumeGain()==1,
                "RT soft return on four real frames");
            Check(s.Apply("efg","4") && s.Apply("efg_cola","1"),"Legacy flags ignored");
            Check(typeof(Settings).GetField("Efg")==null && typeof(Engine).Assembly.GetType("ConsoleEnhancer.Motor.EfgShaders")==null,
                "No retired generator or shaders compiled");
        }

        void CheckShaders()
        {
            List<string> shaders = new List<string>();
            Type t = typeof(RtShaders);
                foreach (FieldInfo field in t.GetFields(BindingFlags.Static | BindingFlags.Public))
                    if (field.IsLiteral && field.FieldType == typeof(string) && ((string)field.GetValue(null)).Contains("void main("))
                        shaders.Add((string)field.GetValue(null));
            HashSet<string> unique = new HashSet<string>(shaders);
            foreach (string source in unique)
                if (D3DCompilerApi.Compile(CsFull(source), "main", "cs_5_1").Length == 0)
                    throw new Exception("Empty shader");
            Check(unique.Count >= 15, unique.Count + " RT compute shaders");
        }

        static int Main()
        {
            try
            {
                Engine e = new Engine(new Settings(), IntPtr.Zero, 1920, 1080);
                e.CheckFrames();
                e.CheckShaders();
                return 0;
            }
            catch (Exception ex) { Console.Error.WriteLine(ex); return 1; }
        }
    }
}
