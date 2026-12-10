using System;

namespace ConsoleEnhancer.Motor
{
    // EngineDlss5.cs - compilacion del motor de Playnido (10-12-2026). C# 5
    //
    // (Playnido, el usuario: «Solo de Playnido») el motor que lleva Playnido no tiene Neural Rendering ("DLSS 5"): usaba una DLL de
    // NVIDIA (nvngx_dlssnr.dll) que no se puede usar fuera de sus juegos. Aqui no queda nada de el: ni el cargador (PrismaNr.dll /
    // PrismaNrAmd.dll), ni sus shaders (mezcla, reduccion, antiparpadeo, quitahalos), ni la creacion aparte, ni el guardian. Este archivo,
    // EngineDlss5Q.cs, EngineDlss5Amd.cs y EngineDlss5Halo.cs son versiones minimas (scripts\motor-sin-dlss5 de Playnido;
    // scripts\motor-playnido.ps1 las pone encima del motor de ConsoleEnhancer al compilar) con solo lo que el resto del motor usa, para
    // no cambiar ningun otro archivo:
    //  - nunca se carga nada y nrW es siempre 0 (sin crear): la escala que se adapta, la escalera, el freno de la grafica, x4 y la
    //    Vibrancia RTX van como sin DLSS 5;
    //  - si alguien pide dlss5=1 (un lanzador de antes), se dice una vez que no esta (NrFail: "switch2-dlss5 roto", el lanzador lo apaga
    //    en esa sesion, src\Lanzador\MotorDlss5.cs) y se sigue sin el, como el original cuando falta PrismaNr.dll;
    //  - el calculo tras Aplicar (CalEmpieza / CalTick) sigue, como el original sin DLSS 5: solo mira los fps del modo.
    unsafe partial class Engine
    {
        // La primera tabla de las de DLSS 5: las de detras se siguen contando desde aqui (EngineLinear.cs, EngineSrVec.cs: TNr + n;
        // Engine.cs: TablesCount = ... + 50), asi que se queda aunque ya no la use nadie
        const int TNr = TQBase + TQCount + 1 + TRCount;

        // Lo que el resto del motor lee (EngineAdapta.cs, EngineEscalera.cs, EngineFrenoGpu.cs, EngineDvc.cs...): sin Neural Rendering,
        // siempre lo de serie (por eso el compilador avisaria de que nunca cambian)
#pragma warning disable 0414, 0649
        bool nrInited, nrBroken;           // nunca iniciado / pedido y no disponible en esta sesion (ya dicho)
        int nrW, nrPasses;                 // como se creo: 0 = sin crear (siempre)
        long nrCreatedAt;                  // cuando se creo (0 = nunca)
        double nrCreateMs;
        int nrOver, nrOverHard;            // (EngineFrenoGpu.cs los pone a 0)
        bool nrFloorSaid;                  // (EngineAdapta.cs)
        long nrLowerAt;                    // (EngineFrenoGpu.cs)
        string nrAvisoPend;                // (EngineAdapta.cs: sin Neural Rendering no hay nada que decir)
        string nrBuenoClave = ""; int nrBuenoPct, nrBuenoPasadas;   // (EngineAdapta.cs: la escala buena de la combinacion; aqui ninguna)
#pragma warning restore 0414, 0649
        // (los topes del guardian: EngineAdapta.cs y EngineFrenoGpu.cs los miran y los ponen; sin Neural Rendering no frenan nada)
        readonly System.Collections.Generic.Dictionary<string, int> nrPassCap = new System.Collections.Generic.Dictionary<string, int>();
        readonly System.Collections.Generic.Dictionary<string, int> nrPctCap = new System.Collections.Generic.Dictionary<string, int>();
        readonly System.Collections.Generic.HashSet<string> nrNoAyuda = new System.Collections.Generic.HashSet<string>();

        // Sin Neural Rendering no hay pasadas que quitar (EngineAdapta.cs y EngineEscalera.cs solo llegan aqui con AdNrActivo)
        void AvisoPasadas(int antes, int ahora) { }

        // ---- El calculo tras Aplicar (adapta_recalcula, EngineAdapta.cs; la pantalla de carga del lanzador, PantallaCalculo.cs), como el
        // original sin DLSS 5: se acaba con 5 s seguidos llegando a los fps del modo (la escalera: EscSuma) y 12 s como poco, o a los 40 s;
        // "nollega" solo si no queda nada que bajar. Callado (al entrar en un juego con su perfil): 2 s y sin nada al lanzador
        bool calActivo;
        // (29-11) jugando, lo calculado queda fijo (EngineAdapta.cs, EngineEscalera.cs, EngineX4D5.cs lo miran)
        bool D5FijoAhora { get { return s.Dlss5FijoJugando && !calActivo && (calGuardiaHasta == 0 || Clock.SinceMs(calGuardiaHasta) >= 0); } }
        long calGuardiaHasta;
        long calDesde, calTickAt;
        int calOk;
        bool calCallado;
        void CalEmpieza()
        {
            calActivo = true; calDesde = Clock.Now; calOk = 0; calCallado = false;
            Log.Write("Calculo tras aplicar: se miden los fps con los ajustes nuevos");
        }
        void CalEmpiezaCallado(string por)
        {
            calActivo = true; calDesde = Clock.Now; calOk = 0; calCallado = true;
            Log.Write("Ajustes ya puestos (" + por + "): se vuelven a medir los fps, sin pantalla de carga");
        }
        void CalTick(long now)
        {
            if (!calActivo) return;
            double tms = Clock.Ms(calDesde, now);
            calOk++;   // (sin Neural Rendering no hay que esperar a que quepa)
            // (29-11) con el DLSS automatico aun puede bajar el modelo: no es "nada que bajar"
            bool nadaQueBajar = s.ModeloFijo || !EscSrActivo || EscPrevio(s.Preset) == null;
            string veredicto = null;
            bool efg = s.Efg >= 2 && EfgWanted();
            int okPide = calCallado ? 2 : 5;
            bool largo = calCallado || tms >= 12000;
            if (calOk >= okPide && largo && escN >= 8)
            {
                EscVentana v = EscSuma(8, EscObjetivo);
                bool falta = v.Falta >= Math.Max(2, v.Esperadas * 0.04) || (efg && v.Salt > Math.Max(3, (v.Salt + v.Inv) * 0.04));
                // (2.2.1 r3) las saltadas de Enhanced FG van a rachas: tambien la ventana larga de la escalera (4 s, el 3 %)
                if (efg && !falta && escN >= 16)
                {
                    EscVentana v16 = EscSuma(16, EscObjetivo);
                    if (v16.Salt > Math.Max(4, (v16.Salt + v16.Inv) * 0.03)) falta = true;
                }
                if (!falta) veredicto = "ok";
                else if (nadaQueBajar) veredicto = "nollega";
            }
            // (sin haberlo medido no se dice que no llega: a los 40 s -20 s callado-, "nollega" solo con el aviso fijo de la escalera puesto)
            if (veredicto == null && tms > (calCallado ? 20000 : 40000)) veredicto = escAvisoFijo != null && nadaQueBajar ? "nollega" : "ok";
            if (veredicto == null) return;
            calActivo = false;
            calGuardiaHasta = Clock.Now + 20 * System.Diagnostics.Stopwatch.Frequency;
            if (calCallado)
            {
                calCallado = false;
                Log.Write("Reevaluacion tras el perfil acabada en " + tms.ToString("0", IC) + " ms: " + veredicto);
                return;
            }
            if (veredicto == "ok") EscTrasAplicarEmpieza();   // (2.2.2: el primer minuto de juego, EngineEscalera.cs)
            // (lo mismo que el original manda sin DLSS 5: % y pasadas de lo creado, nada)
            int pct = nrW >= inW ? 100 : (int)Math.Round(100.0 * nrW / Math.Max(1, inW));
            Ev("switch2-d5cal", "fin", pct.ToString(IC), nrPasses.ToString(IC), veredicto);   // (la pantalla de carga se va)
            Log.Write("Calculo tras aplicar acabado en " + tms.ToString("0", IC) + " ms: " + veredicto);
        }

        // (en espera, EngineStandby.cs) no hay nada que soltar
        void ReleaseDlss5(string why) { }

        // En el paso 1b de RenderFrame (Engine.cs), como siempre
        void RecordDlss5(bool newFrame)
        {
            TestHangStep();   // 20-11 (CIERRES): prueba_cuelgue_ms (EngineCuelgue.cs), en el mismo sitio de siempre
            if (!s.Nr || nrBroken || !newFrame || inColor == null || mvec == null || depth == null) return;
            if (!nrInited) NrIniciar("");   // (no esta: se dice una vez y se sigue sin el; EngineDlss5Amd.cs)
        }

        void NrFail(string why)
        {
            nrBroken = true;
            Log.Write("Neural Rendering no disponible: " + why + " (se sigue sin Neural Rendering)");
            // (al lanzador, que lo apaga en esta sesion: src\Lanzador\MotorDlss5.cs)
            try { Ev("switch2-dlss5", "roto", why.Replace("\"", "'").Replace("\\", "/")); } catch { }
        }

        void DisposeDlss5() { nrInited = false; }
    }
}
