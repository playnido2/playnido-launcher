using System;

namespace ConsoleEnhancer.Motor
{
    // EngineDlss5Amd.cs - compilacion del motor de Playnido (10-12-2026). C# 5
    //
    // (Playnido, «Solo de Playnido») sin Neural Rendering en AMD tampoco (ver EngineDlss5.cs): ni PrismaNrAmd.dll ni lo de engine\amd.
    // Quedan NrIniciar, que dice que no esta, y NrAmdQuiere, que sigue en la clave de la escala aprendida (EngineAdapta.cs: "|nra" solo
    // con dlss5=1 en una grafica AMD; asi las filas de siempre se siguen encontrando)
    unsafe partial class Engine
    {
        bool GpuAmd { get { return gpu.VendorId == 0x1002 || gpu.VendorId == 0x1022; } }
        bool NrAmdQuiere { get { return s.NrAmd && GpuAmd; } }

        // (RecordDlss5 y CambioIniciaDlss5, EngineCambioCaptura.cs) nunca se inicia: se dice una vez (NrFail) y se sigue sin el
        bool NrIniciar(string donde)
        {
            NrFail("esta compilacion del motor (Playnido) no lleva Neural Rendering");
            return false;
        }
    }
}
