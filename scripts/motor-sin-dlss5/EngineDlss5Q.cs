using System;
using System.Globalization;
using ConsoleEnhancer.Motor.Native;

namespace ConsoleEnhancer.Motor
{
    // EngineDlss5Q.cs - compilacion del motor de Playnido (10-12-2026). C# 5
    //
    // (Playnido, «Solo de Playnido») sin Neural Rendering (ver EngineDlss5.cs), asi que sin lo de DLSS5Q (el sosten, la creacion aparte,
    // la medida del color). Quedan:
    //  - sus ajustes del ini, que se siguen leyendo para no dar "Ajuste desconocido": dlss5_suave (la clave de la escala aprendida,
    //    EngineAdapta.cs) y test_escena_quieta / test_escena_s (las pruebas con escenas, EscenasReales.cs) como siempre; los de Neural
    //    Rendering no hacen nada;
    //  - lo que el resto del motor usa: rfFi (Engine.cs, EngineRt.cs), d5aList (EngineDred.cs: siempre null) y las llamadas de la medida
    //    de dlss5_medida (Engine.cs), que ya no miden nada.
    partial class Settings
    {
        public bool NrSuave = true;     // dlss5_suave=0: la clave de la escala aprendida de la 1.2.4 (EngineAdapta.cs)

        bool ApplyD5q(string key, string val)
        {
            switch (key.Trim().ToLowerInvariant())
            {
                case "dlss5_suave": { string v = val.Trim().ToLowerInvariant(); NrSuave = !(v == "0" || v == "no" || v == "false" || v == "off"); return true; }
                case "test_escena_quieta": { string v = val.Trim(); EscenasReales.Still = v == "1"; return true; }
                case "test_escena_s": { double d; if (double.TryParse(val.Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out d)) EscenasReales.SceneSecs = Math.Max(1, Math.Min(120, d)); return true; }
                // (de Neural Rendering: se leen y no hacen nada)
                case "dlss5_medida": case "dlss5_bordes": case "dlss5_sosten": case "dlss5_color": case "dlss5_creacion_inmediata": case "dlss5_crear_aparte":
                case "dlss5_eficaz": case "dlss5_aparte_con_gen": case "dlss5_pasadas_de_una": case "dlss5_pasadas_primero":
                    return true;
            }
            return false;
        }
    }

    unsafe partial class Engine
    {
        int rfFi;   // la imagen (lista y su asignador) que se esta grabando (RenderFrame; EngineRt.cs la lee)
#pragma warning disable 0649
        ID3D12GraphicsCommandList d5aList;   // (EngineDred.cs nombra las listas que hay: esta, nunca)
#pragma warning restore 0649

        // (dlss5_medida, solo pruebas: el color antes y despues de DLSS 5) sin Neural Rendering no hay nada que medir
        void D5qMeasure(bool newFrame, int phase) { }
        void D5qSubmitted(ulong v) { }
    }
}
