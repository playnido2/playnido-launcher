// Tiempos de captura compartidos por VFG y la presentación de FSR.
namespace ConsoleEnhancer.Motor
{
    unsafe partial class Engine
    {
        long capLastTime;
        readonly long[] capTimeSeq = new long[16], capTimeAt = new long[16];
        int capTimePos;
        long capContentId, capLastId;
        readonly bool[] capTimeRep = new bool[16];

        void NoteCaptureTime(long seq, long arrival, bool isNew, bool pass)
        {
            if (!VfgOn) return;
            lock (capTimeSeq)
            {
                if (isNew) { capLastTime = arrival; capContentId++; }
                if (!pass) return;
                capTimeSeq[capTimePos] = seq;
                capTimeAt[capTimePos] = isNew || capLastTime == 0 ? arrival : capLastTime;
                capTimeRep[capTimePos] = capLastId != 0 && capContentId == capLastId;
                capLastId = capContentId;
                capTimePos = (capTimePos + 1) % capTimeSeq.Length;
            }
        }

        int CaptureIndex(long seq)
        {
            if (seq >= 0)
                for (int n = 1; n <= capTimeSeq.Length; n++)
                {
                    int i = (capTimePos - n + capTimeSeq.Length) % capTimeSeq.Length;
                    if (capTimeSeq[i] == seq && capTimeAt[i] > 0) return i;
                }
            return -1;
        }
        bool IsRepeatSeq(long seq)
        {
            lock (capTimeSeq)
            {
                int i = CaptureIndex(seq);
                return i >= 0 && capTimeRep[i];
            }
        }
        long ContentTimeOf(int slot)
        {
            if (slot < 0) return Clock.Now;
            long seq = slotSeq[slot], a = slotArrival[slot];
            lock (capTimeSeq)
            {
                int i = CaptureIndex(seq);
                if (i < 0 || capTimeAt[i] > a) return a;
                return capTimeAt[i];
            }
        }
    }
}
