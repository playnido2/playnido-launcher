using System;
using System.Runtime.InteropServices;
using ConsoleEnhancer.Motor.Capture;

namespace ConsoleEnhancer.Motor
{
    // Puente entre el motor y el modulo de captura: la GC573 con DirectShow (Media Foundation no la abre: 0xC00D36B4)
    class CaptureSource : IFrameSource
    {
        public event FrameHandler Frame;
        readonly DsCapture cap;
        readonly string name;
        public string Name { get { return name; } }
        public volatile bool NoSignal;
        public volatile bool DedupeStamp;   // (1.3.7) EngineCaidas.cs
        long lastStamp = long.MinValue; int stampDrops; long stampDupTotal;

        CaptureSource(DsCapture cap, string name) { this.cap = cap; this.name = name; }

        static CaptureFormat[] Prefs(string f)
        {
            switch (f)
            {
                case "rgb24": return new[] { CaptureFormat.RGB24 };
                case "rgb32": return new[] { CaptureFormat.RGB32 };
                case "yuy2": return new[] { CaptureFormat.YUY2 };
                case "nv12": return new[] { CaptureFormat.NV12 };
                case "mjpg": return new[] { CaptureFormat.MJPG };   // 23-11 (1.2.4, SINMPV): con el MJPEG Decompressor de Windows (DsCapture.cs)
                case "uyvy": return new[] { CaptureFormat.UYVY };   // (Playnido 09-12: Blackmagic / AJA; se pasa a YUY2 al llegar, UyvyToYuy2)
                // (Playnido 09-12) el mismo orden que el asistente (Capturadoras.Mejor): YUY2 > NV12 > RGB24 > RGB32 > UYVY > MJPEG. Antes
                // RGB24 primero: la GC573 lista 4K RGB24 a 60 y da 53, y el RGB de las Elgato puede salir negro (lo dice el catalogo); UYVY
                // no estaba (sin mpv desde 1.2.4, una Blackmagic o una AJA -solo UYVY / HDYC- se quedaban sin imagen)
                // (23-11, SINMPV: y MJPEG la ultima: solo si ninguna sin comprimir llega a esos fps a ese tamaño -las USB 2.0 a 1080p-)
                default: return new[] { CaptureFormat.YUY2, CaptureFormat.NV12, CaptureFormat.RGB24, CaptureFormat.RGB32, CaptureFormat.UYVY, CaptureFormat.MJPG };
            }
        }

        public static IFrameSource Open(Settings s)
        {
            CaptureOptions o = new CaptureOptions();
            o.DeviceName = s.Device;
            // 18-11 (MOTOR-CE): device_path= exacto, device= subcadena o la primera capturadora que no parezca virtual (EngineUniversal.cs)
            string dev = CaptureChoice.Apply(s, o);
            if (dev == null) return null;
            o.Width = s.CapW; o.Height = s.CapH;
            o.FpsNum = s.FpsNum; o.FpsDen = s.FpsDen;
            o.Preference = Prefs(s.CapFormat);
            o.DeliverOnSourceThread = true;     // sin el salto de hilo (17 us en vez de 43)
            o.NoSignalMs = 1000;
            DsCapture c = new DsCapture(o);
            CaptureSource src = new CaptureSource(c, "capturadora " + dev + " " + s.CapW + "x" + s.CapH + " (DirectShow)");
            c.OnFrame = src.OnCapFrame;
            c.OnEvent = src.OnCapEvent;
            return src;
        }

        void OnCapFrame(IntPtr data, int pitch, int width, int height, CaptureFormat format, long qpcArrival, long sampleTime100ns, long sequence)
        {
            int fmt;
            switch (format)
            {
                case CaptureFormat.RGB24: fmt = Shaders.FmtBgr24; break;
                case CaptureFormat.RGB32: case CaptureFormat.ARGB32: fmt = Shaders.FmtBgrx32; break;
                case CaptureFormat.YUY2: fmt = Shaders.FmtYuy2; break;
                case CaptureFormat.NV12: fmt = Shaders.FmtNv12; break;
                case CaptureFormat.UYVY: data = UyvyToYuy2(data, pitch, width, height); pitch = width * 2; fmt = Shaders.FmtYuy2; break;
                default:
                    if (!unsupportedSaid) { unsupportedSaid = true; Log.Write("Captura: formato " + format + " sin pintar (el motor pinta YUY2, NV12, RGB24, RGB32, UYVY y MJPEG)"); }
                    return;
            }
            NoSignal = false;
            // (1.3.7) la misma muestra entregada dos veces (misma marca de tiempo): con generacion no se procesa dos veces; como mucho 3 seguidas
            if (DedupeStamp && sampleTime100ns != 0)
            {
                if (sampleTime100ns == lastStamp && stampDrops < 3)
                {
                    stampDrops++; stampDupTotal++;
                    if (stampDupTotal == 1) Log.Write("Captura: imagen con la misma marca de tiempo que la anterior: se quita (dedupe_marca)");
                    return;
                }
                lastStamp = sampleTime100ns; stampDrops = 0;
            }
            DelayStat();
            FrameHandler f = Frame;
            if (f != null) f(data, pitch, width, height, fmt, qpcArrival, sequence);
        }

        // (Playnido 09-12) UYVY / HDYC (U Y0 V Y1): Blackmagic, AJA y algunas Magewell solo dan esto; el motor pinta YUY2 (Y0 U Y1 V). Se
        // cambian de sitio los dos bytes de cada par, 8 bytes de una vez, en un bufer que se reusa (el motor copia la imagen antes de volver:
        // Engine.OnFrame). ~1 ms a 1080p y ~3 a 4K en una CPU de 2018: mejor que la pantalla en negro de antes
        IntPtr swapBuf = IntPtr.Zero; long swapLen;
        bool unsupportedSaid;
        unsafe IntPtr UyvyToYuy2(IntPtr data, int pitch, int width, int height)
        {
            int row = width * 2;
            long need = (long)row * height;
            if (swapLen < need)
            {
                if (swapBuf != IntPtr.Zero) Marshal.FreeHGlobal(swapBuf);
                swapBuf = Marshal.AllocHGlobal(new IntPtr(need)); swapLen = need;
                Log.Write("Captura: UYVY -> YUY2 (" + width + "x" + height + ")");
            }
            byte* dst = (byte*)swapBuf;
            int n8 = row >> 3;
            for (int y = 0; y < height; y++)
            {
                byte* s = (byte*)data + (long)y * pitch;
                byte* d = dst + (long)y * row;
                ulong* s8 = (ulong*)s; ulong* d8 = (ulong*)d;
                for (int i = 0; i < n8; i++) { ulong x = s8[i]; d8[i] = ((x & 0x00FF00FF00FF00FFUL) << 8) | ((x >> 8) & 0x00FF00FF00FF00FFUL); }
                for (int b = n8 << 3; b + 1 < row; b += 2) { d[b] = s[b + 1]; d[b + 1] = s[b]; }
            }
            return swapBuf;
        }

        // 18-11 (LATENCIA): de la marca de tiempo de la muestra (reloj del grafo) a la entrega al motor, una vez por apertura a las
        // 600 imagenes (~10 s): si el driver de la capturadora guarda imagenes en su cola, se ve aqui
        readonly double[] delays = new double[600];
        int delayN;
        void DelayStat()
        {
            if (delayN > delays.Length) return;
            FrameExtra fx = cap.CurrentFrame;
            if (!fx.HasClockDelay) return;
            if (delayN < delays.Length) { delays[delayN++] = fx.ClockDelay100ns / 10000.0; return; }
            delayN++;
            double[] a = (double[])delays.Clone();
            Array.Sort(a);
            Log.Write(string.Format(System.Globalization.CultureInfo.InvariantCulture,
                "Captura: de la marca de tiempo de la muestra a la entrega {0:0.0} ms (p05 {1:0.0}, p95 {2:0.0}, max {3:0.0}; {4} imagenes)",
                a[a.Length / 2], a[a.Length / 20], a[a.Length * 19 / 20], a[a.Length - 1], a.Length));
        }

        void OnCapEvent(CaptureEvent ev, string detail)
        {
            if (ev == CaptureEvent.NoSignal) NoSignal = true;
            if (ev != CaptureEvent.StreamTick) Log.Write("Captura: " + ev + (string.IsNullOrEmpty(detail) ? "" : " " + detail));
        }

        // 16-11 (espera): tras Dispose, true = el hilo de captura ha terminado (grafo de DirectShow parado y soltado: otro proceso
        // puede abrir la capturadora). false = sigue vivo pasado su tiempo de parada (la capturadora puede seguir abierta)
        public bool Released { get { return !cap.IsRunning; } }

        public void Start() { cap.Start(); }
        public void Dispose()
        {
            try { cap.Stop(); }
            finally
            {
                cap.Dispose();
                // (el bufer de UYVY solo si el hilo de captura ya no esta: si sigue vivo, puede estar escribiendo en el)
                if (swapBuf != IntPtr.Zero && !cap.IsRunning) { Marshal.FreeHGlobal(swapBuf); swapBuf = IntPtr.Zero; swapLen = 0; }
            }
        }
    }
}
