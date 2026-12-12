// AntiSierra.cs - 27-11-2026 (1.3.13). C# 5
//
// El usuario: "añade en los ajustes algun filtro o algo para reducir los dientes de sierra porque he puesto bloodborne reescalado desde 1080p
// con dlss 4.5 y seguia habiendo los mismos parpadeos en las texturas con dientes de sierra". El filtro esta en el motor
// (src\Motor\Engine\EngineSierra.cs: suaviza los bordes escalonados y estabiliza en el tiempo con los vectores, antes del reescalado).
// Aqui: la fila del menu (No / Suave / Medio / Fuerte), guardada en games\antidientes.txt, y 'sierra=N' al motor (en marcha, sin reabrir).
using System;
using System.Collections.Generic;
using System.IO;
using System.Threading;
using ConsoleEnhancer.Deteccion;

namespace ConsoleEnhancer
{
    partial class Config
    {
        // (Playnido, 12-12-2026, el usuario: «he activado el enhanced aliasing en Bloodborne y se ha activado también en GTA 6») de cada juego, en
        // su perfil (AjustesPorJuego.cs); games\antidientes.txt, el valor para todos de antes, solo se lee una vez (GameProfiles.MigraExtras)
        public int Sierra { get { string v = ExtraJuego.Valor("sierra"); return v != null ? v[0] - '0' : 0; } }
        public static void SierraSet(int nivel) { ExtraJuego.Cambia("sierra", Math.Max(0, Math.Min(4, nivel)).ToString()); }   // (29-11: 4 = Maximo)
        public string SierraLiveArgs() { return " sierra=" + (HomeNative ? 0 : Sierra); }
    }

    partial class TrayApp
    {
        FilaAjuste SierraFila()
        {
            FilaAjuste f = new FilaAjuste { Id = "sierra", Nombre = Tx.T("Enhanced Aliasing", "Enhanced Aliasing") };
            // (04-12, el usuario: "en el antialiasing pon dos opciones, suave y fuerte, no pongas 5") No / Suave (1) / Fuerte (3); lo guardado de
            // antes en Medio (2) se ve como Suave y en Maximo (4) como Fuerte (sigue igual hasta que se toque la fila: SierraAplicar)
            int n = cfg.Sierra;
            string v = n <= 0 ? "0" : n <= 2 ? "1" : "3";
            f.Poner(new List<string> { "0", "1", "3" }, new List<string> { Tx.T("No", "Off"), Tx.T("Suave", "Soft"), Tx.T("Fuerte", "Strong") }, v, v);
            return f;
        }

        void SierraAplicar(Dictionary<string, string> e)
        {
            string v = AjVal(e, "sierra");
            int n;
            if (v == null || !int.TryParse(v, out n) || n == cfg.Sierra) return;
            FilaAjuste f = AjFila("sierra");
            if (f != null && !f.Cambiada) return;   // (04-12: Medio / Maximo de antes, vistos como Suave / Fuerte, no se cambian sin tocar la fila)
            Config.SierraSet(n);
            Log.Write("Enhanced Aliasing: " + (n == 0 ? "apagado" : "nivel " + n) + " (menu de ajustes)");
        }

        // (AjustesAplicar) solo ha cambiado esta fila: sin reabrir la imagen
        bool SierraSoloEsto(Dictionary<string, string> e, HashSet<string> cambiadas)
        {
            if (cambiadas.Count != 1 || !cambiadas.Contains("sierra")) return false;
            SierraAplicar(e);
            ThreadPool.QueueUserWorkItem(delegate { try { SyncEngine(); } catch (Exception ex) { Log.Error("Enhanced Aliasing: al motor", ex); } });
            ThreadPool.QueueUserWorkItem(delegate { SaveCurProfile(); });   // (Playnido: antes solo iba al valor de toda la app)
            return true;
        }
    }
}
