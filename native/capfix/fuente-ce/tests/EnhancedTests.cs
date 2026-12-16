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
            Check(EfgPredictionScale(33, 66) == .5 && EfgPredictionScale(33, 34) == 1, "Elapsed motion after missed input");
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
            Check(!EfgNvCanPair(true), "No NVOF wait during initialization");
            efgNvOpened=true;
            Check(!EfgNvCanPair(true), "First image primes NVOF");
            efgNvHaveCur=true;
            Check(EfgNvCanPair(true) && !EfgNvCanPair(false), "NVOF consecutive pair only");
            efgNvBusy=true;
            Check(!EfgNvCanPair(true), "NVOF no stale output while late");
            efgNvBusy=false; efgNvHaveCurReset=true;
            Check(!EfgNvCanPair(true), "NVOF re-primes after a dropped capture");
            efgNvOpened=efgNvHaveCur=efgNvHaveCurReset=false;
            int mode=s.EfgMode,mult=s.Efg,hardware=s.EfgNvof;
            s.EfgMode=1;s.Efg=2;s.EfgNvof=2;
            int pause=0;
            for(int i=0;i<24;i++) pause+=EfgNvRecordArrival(i>=2,at);
            Check(pause==0 && EfgNvBudgetOpen(at),"Isolated NVOF misses keep hardware available");
            for(int k=0;k<4;k++) {
                int delay=0;
                for(int i=0;i<20;i++) delay=EfgNvRecordArrival((i+1)%5!=0,at);
                Check(delay==(2<<Math.Min(k,2)) && !EfgNvBudgetOpen(at+ms) && efgNvHaveCurReset,
                    "Repeated deadlines use local flow");
                Check(EfgNvBudgetOpen(at+(delay*1000+1)*ms), "Hardware retry after bounded interval");
            }
            s.EfgNvof=1;
            Check(EfgNvBudgetOpen(at) && efgNvSuspensions==0,"Manual hardware setting remains available");
            s.EfgNvof=2;s.EfgMode=0;
            Check(EfgNvRecordArrival(false,at)==0 && efgNvSamples==0,"Quality mode ignores low-latency cooldown");
            s.EfgMode=mode;s.Efg=mult;s.EfgNvof=hardware;efgNvHaveCurReset=false;
            Check(CaptureHistory.Interrupted(0, at, 16.67), "First frame");
            Check(!CaptureHistory.Interrupted(at, at + 33 * ms, 16.67), "One dropped frame");
            Check(CaptureHistory.Interrupted(at, at + 70 * ms, 16.67), "Interrupted 60 Hz signal");
            Check(!CaptureHistory.Interrupted(at, at + 70 * ms, 33.33), "30 Hz jitter");
            Check(CaptureHistory.Interrupted(at, at - ms, 33.33), "Reversed clock");
            s.Efg = 2;
            EfgNoteCapture(1, at, true, true);
            EfgNoteCapture(2, at + ms, false, true);
            slotSeq[0] = 2; slotArrival[0] = at + ms;
            bool rep;
            Check(EfgContentOf(0, out rep) == at && rep, "Duplicate timestamp");
            EfgNoteCapture(2, at + 40 * ms, true, true);
            slotArrival[0] = at + 40 * ms;
            Check(EfgContentOf(0, out rep) == slotArrival[0] && !rep, "Reused sequence number");
            EfgJob j = new EfgJob { Arrival = at, Seq = 1, RealMs = 16.67, K = 2, Phase = 0.5 };
            EfgRitmoNuevo(j);
            Check(j.Reset, "No interpolation before first real frame");
            efgPrevSeq = j.Seq++;
            j.Arrival += 17 * ms; j.Reset = false;
            EfgRitmoNuevo(j);
            Check(!j.Reset, "Valid pair");
            efgPrevSeq = j.Seq++;
            j.Arrival += 100 * ms; j.Rep = true;
            efgPrevContent = at; efgPrevRealAt = at;
            EfgRitmoNuevo(j);
            Check(j.Reset && !j.Rep && efgPrevContent == 0 && efgPrevRealAt == 0, "Resume after pause");
            efgPrevSeq = j.Seq++;
            j.Arrival += 17 * ms; j.Reset = false; j.K = 3;
            EfgRitmoNuevo(j);
            Check(j.Reset, "Multiplier changed");
            efgPrevSeq = j.Seq++;
            j.Arrival += 17 * ms; j.Reset = false; j.Phase = 0;
            EfgRitmoNuevo(j);
            Check(j.Reset, "Mode changed");
            j.Seq += 2; j.Arrival += 17 * ms; j.Reset = false;
            EfgRitmoNuevo(j);
            Check(j.Reset, "Out of order jobs");
            bool cede;
            long future = Clock.Now + 200 * ms;
            Check(!EfgCede(future, 8.33, out cede), "Free time for prediction");
            Check(EfgCede(Clock.Now - 10 * ms, 8.33, out cede) && !cede, "Late prediction");
            s.EfgSaltoFino = true; efgLcur = 1;
            efgJobs.Enqueue(new EfgJob { Arrival = future + ms });
            Check(EfgCede(future, 8.33, out cede) && cede, "Next real frame has priority");
            Check(!EfgCede(future - 16 * ms, 8.33, out cede), "Prediction before next real frame");
        }

        void CheckShaders()
        {
            List<string> shaders = new List<string>();
            foreach (Type t in new Type[] {typeof(RtShaders), typeof(EfgShaders), typeof(EfgLatShaders),
                typeof(EfgNvShaders), typeof(EfgGiroShaders), typeof(EfgPlanoShaders), typeof(EfgCercaShaders), typeof(EfgLatImpShaders)})
                foreach (FieldInfo field in t.GetFields(BindingFlags.Static | BindingFlags.Public))
                    if (field.IsLiteral && field.FieldType == typeof(string) && ((string)field.GetValue(null)).Contains("void main("))
                        shaders.Add((string)field.GetValue(null));
            shaders.Add(EfgFinSrc(true));
            string[] camera = EfgLatSources();
            Check(camera[1].Contains("#define CAMERA_FIN 1") && camera[2].Contains("#define CAMERA_FIN 1")
                && camera[3].Contains("#define CAMERA_FIN 1"), "Single camera prediction in the default low-latency path");
            shaders.AddRange(camera);
            // Compile both the normal path and profiles that have no acceleration
            // model or deliberately keep the original brake in motion selection.
            s.EfgLatAcel = 0f;
            camera = EfgLatSources();
            Check(!camera[1].Contains("#define CAMERA_FIN 1") && !camera[2].Contains("#define ACEL "),
                "Braking without camera acceleration remains supported");
            shaders.AddRange(camera);
            s.EfgLatAcel = .75f;
            s.EfgLatSobrepaso = false;
            s.EfgLatFinGlobal = s.EfgLatAcelG = true;
            shaders.AddRange(EfgLatSources());
            s.EfgLatSobrepaso = true;
            s.EfgLatFinGlobal = s.EfgLatAcelG = false;
            s.EfgCalTexto = s.EfgCalTexto2 = s.EfgCalFinGlobal = true;
            s.EfgCalParche = 1;
            shaders.Add(EfgFinSrc(true));
            HashSet<string> unique = new HashSet<string>(shaders);
            foreach (string source in unique)
                if (D3DCompilerApi.Compile(CsFull(source), "main", "cs_5_1").Length == 0)
                    throw new Exception("Empty shader");
            Check(unique.Count >= 30, unique.Count + " compute shaders, including RT and both FG profiles");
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
