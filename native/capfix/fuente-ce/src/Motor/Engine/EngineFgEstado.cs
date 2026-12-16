using System;
using System.Globalization;
using System.Threading;

namespace ConsoleEnhancer.Motor
{
    unsafe partial class Engine
    {
        // Una orden «set» solo encola preferencias. Esta foto corresponde a una
        // imagen real enviada a presentación por el motor que está en pantalla.
        // No cuenta repintados, imágenes en espera ni fallos de presentación.
        long pnUltimaSalida;
        int pnNumeroSalida;
        static readonly string[] pnTipos = { "no", "efg", "vfg", "fsr3", "xess", "smooth" };

        int PnRutaSalida()
        {
            int tipo = 0, mult = 1;
            if (efgHold && !efgShow && !efgBroken && !efgRota && s.Efg >= 2)
            {
                tipo = 1;
                mult = Math.Min(4, s.Efg);
            }
            else if (fmHold && !fmNoFsr && !fmBroken)
            {
                tipo = VfgOn ? 2 : 3;
                mult = FmK;
            }
            else if (s.SmoothMode > 0)
            {
                // Smooth Motion lo intercala el controlador. Se identifica la
                // ruta del proceso, sin atribuir al motor las imágenes del driver.
                tipo = 5;
                mult = s.SmoothMode == 3 && XeFgMultNow > 1 ? 4 : 2;
            }
            else if (XeFgMultNow > 1) { tipo = 4; mult = XeFgMultNow; }
            else if (ffxFgOn && FgFfx) { tipo = 3; mult = 2; }
            int rt = s.Rt && !rtBroken ? s.RtLevel : 0;
            int reflejo = rt == 0 ? 0 : (int)Math.Round(Math.Max(0f, s.RtRefl) * 100);
            return tipo | (mult << 3) | ((tipo == 1 && s.EfgMode == 1 ? 1 : 0) << 6)
                 | (s.Mode << 7) | (rt << 14) | (reflejo << 16);
        }

        void PnSalida(int ruta)
        {
            uint numero = unchecked((uint)++pnNumeroSalida);
            Interlocked.Exchange(ref pnUltimaSalida, ((long)numero << 32) | (uint)ruta);
        }

        string PnEstadoSalida()
        {
            long foto = Interlocked.Read(ref pnUltimaSalida);
            if (foto == 0 || inStandby) return "pnfg espera";
            int v = (int)(foto & 0x7fffffff);
            return string.Format(CultureInfo.InvariantCulture, "pnfg {0} {1} {2} {3} {4} {5} {6}",
                (uint)(foto >> 32), pnTipos[v & 7], (v >> 3) & 7, (v >> 6) & 1,
                (v >> 7) & 127, (v >> 14) & 3, (v >> 16) & 127);
        }
    }
}
