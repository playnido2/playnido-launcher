using System;

namespace ConsoleEnhancer.Motor
{
    // EngineDlss5Halo.cs - compilacion del motor de Playnido (10-12-2026). C# 5
    //
    // (Playnido, «Solo de Playnido») sin Neural Rendering (ver EngineDlss5.cs), asi que sin su quitahalos. Quedan los ajustes de este
    // archivo que el resto del motor usa (la escala aprendida, el freno de la grafica, la guardia de su memoria, VFG), como siempre; los de
    // Neural Rendering se siguen leyendo para no dar "Ajuste desconocido" y no hacen nada
    partial class Settings
    {
        // (2.1.2, PERFILES) dlss5_reevaluar_ms: tras un cambio de combinacion y ese tiempo sin mas cambios, el calculo de lo que cabe, callado
        // (EngineAdapta.cs; sin Neural Rendering no llega a hacerse)
        public int NrReevalMs = 2500;
        // (2.1.3, ESCALA) dlss5_vuelta: jugando, lo bajado por debajo de lo calculado vuelve solo con 15 s de grafica holgada (EngineAdapta.cs AdaptaVuelta)
        public bool NrVuelta = true;
        // (2.2.1) dlss5_monotono: la escala aprendida con mas pasadas nunca por encima de la de menos pasadas (EngineAdaptaMonotono.cs)
        public bool NrMonotono = true;
        // (2.2.1, GPU REINICIADA) freno_gpu_ms: una imagen con mas grafica que esto (o el pintado parado con la GPU atrasada) frena, antes de
        // que Windows reinicie el driver (TDR a los 2 s). 0 = sin freno (EngineFrenoGpu.cs)
        public int FrenoGpuMs = 250;
        public int FrenoGpuArranqueMs = 1500;   // (2.2.1 r2, EngineFrenoGpu.cs)
        // (2.2.1) vram_guardia: con la memoria de la grafica casi llena no se arranca VFG y, si sigue llena, se frena como arriba
        public bool VramGuardia = true;
        // (2.2.1) vfg_tras_dlss5_ms (EngineFrenoGpu.cs VgPuedeArrancar)
        public int VfgTrasD5Ms = 2500;

        bool ApplyNrHalo(string key, string val)
        {
            switch (key)
            {
                case "dlss5_vuelta": NrVuelta = val.Trim() != "0"; return true;
                case "dlss5_monotono": NrMonotono = val.Trim() != "0"; return true;          // (2.2.1, EngineAdaptaMonotono.cs)
                case "freno_gpu_ms": { int n; if (int.TryParse(val.Trim(), out n)) FrenoGpuMs = Math.Max(0, Math.Min(1500, n)); return true; }   // (2.2.1, EngineFrenoGpu.cs)
                case "freno_gpu_arranque_ms": { int n; if (int.TryParse(val.Trim(), out n)) FrenoGpuArranqueMs = Math.Max(250, Math.Min(1900, n)); return true; }
                case "vram_guardia": VramGuardia = val.Trim() != "0"; return true;           // (2.2.1, EngineFrenoGpu.cs)
                case "vfg_tras_dlss5_ms": { int n; if (int.TryParse(val.Trim(), out n)) VfgTrasD5Ms = Math.Max(0, Math.Min(10000, n)); return true; }   // (2.2.1)
                case "dlss5_reevaluar_ms": { int n; if (int.TryParse(val.Trim(), out n)) NrReevalMs = Math.Max(0, Math.Min(60000, n)); return true; }
                // (de Neural Rendering: se leen y no hacen nada)
                case "dlss5_cal_mediana": case "dlss5_quitahalo": case "dlss5_quitahalo_bloque": case "dlss5_quitahalo_liso":
                    return true;
            }
            return false;
        }
    }
}
