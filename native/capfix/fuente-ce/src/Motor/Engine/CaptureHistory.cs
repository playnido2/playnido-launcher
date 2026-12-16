using System;

namespace ConsoleEnhancer.Motor
{
    // Un fotograma perdido no justifica reiniciar el filtro. Si se pierden varios,
    // los vectores anteriores ya no corresponden a la siguiente imagen real.
    internal static class CaptureHistory
    {
        internal static bool Interrupted(long previous, long current, double periodMs)
        {
            if (previous <= 0 || current <= previous) return true;
            return Clock.Ms(previous, current) > Math.Max(50.0, periodMs * 2.5);
        }
    }
}
