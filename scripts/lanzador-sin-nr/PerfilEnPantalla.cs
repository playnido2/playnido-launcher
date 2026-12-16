using System;
using ConsoleEnhancer.Deteccion;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Text.RegularExpressions;

namespace ConsoleEnhancer
{
    // Se contrasta el pedido con dos imágenes distintas del mismo proceso.
    // Una respuesta del motor oculto o del que sale no confirma el relevo.
    sealed class PerfilEnPantalla
    {
        internal readonly Stopwatch Tiempo = Stopwatch.StartNew();
        internal long Orden;
        internal string Juego, Tipo;
        internal int Base, Mult, Baja, Rt = -1, Reflejo;
        internal bool Reenviado;
        internal string Ultimo;
        uint cuadro;
        object emisor;
        static readonly Regex Dato = new Regex(@"""data""\s*:\s*""pnfg (\d{1,10}) (no|efg|vfg|fsr3|xess|smooth) ([1-4]) ([01]) (30|40|60|120) ([0-3]) (\d{1,3})""", RegexOptions.CultureInvariant);

        internal bool Confirma(object motor, string respuesta)
        {
            var m = Dato.Match(respuesta ?? "");
            uint indice;
            if (motor == null || !m.Success || !uint.TryParse(m.Groups[1].Value, out indice))
            {
                emisor = null;
                return false;
            }
            string tipo = m.Groups[2].Value;
            int k = int.Parse(m.Groups[3].Value, CultureInfo.InvariantCulture);
            int lat = int.Parse(m.Groups[4].Value, CultureInfo.InvariantCulture);
            int modo = int.Parse(m.Groups[5].Value, CultureInfo.InvariantCulture);
            int rt = int.Parse(m.Groups[6].Value, CultureInfo.InvariantCulture);
            int reflejo = int.Parse(m.Groups[7].Value, CultureInfo.InvariantCulture);
            Ultimo = m.Value;
            if (modo != Base || (Tipo != null && (tipo != Tipo || k != Mult || (tipo == "efg" && lat != Baja))) ||
                (Rt >= 0 && (Rt != rt || (Rt > 0 && Reflejo != reflejo))))
            {
                emisor = null;
                return false;
            }
            bool confirmado = emisor == motor && indice > cuadro;
            emisor = motor;
            cuadro = indice;
            return confirmado;
        }
    }

    partial class TrayApp
    {
        const string PnLeerSalida = "{\"command\":[\"engine\",\"fg-state\"],\"request_id\":80}";
        PerfilEnPantalla pnEnCurso;
        System.Windows.Forms.Timer pnComprobarTimer;

        static bool PnFilaMotor(string id)
        {
            switch(id)
            {
                case "modo": case "tipo": case "fg": case "efglat": case "efgmul":
                case "fsrmul": case "smx4": case "rt": case "rtq": case "rtref": return true;
                default: return false;
            }
        }

        string PnFilaValor(string id, string defecto)
        {
            FilaAjuste f = AjFila(id);
            return f != null && f.Visible && f.Activa ? f.Val : defecto;
        }

        PerfilEnPantalla PnPedido(long n, List<KeyValuePair<string,string>> pares)
        {
            bool fg = false, rt = false, modo = false;
            foreach (var p in pares)
            {
                if (!PnFilaMotor(p.Key)) continue;
                if (p.Key == "modo") modo = true;
                else if (p.Key.StartsWith("rt",StringComparison.Ordinal)) rt = true;
                else fg = true;
            }
            if (!fg && !rt && !modo) return null;
            var pedido = new PerfilEnPantalla { Orden=n, Juego=curGame };
            pedido.Base = int.Parse(PnFilaValor("modo",cfg.ModoFps.ToString(CultureInfo.InvariantCulture)),CultureInfo.InvariantCulture);
            if (fg)
            {
                pedido.Tipo = pedido.Base == 120 || PnFilaValor("fg","0") != "1" ? "no" : PnFilaValor("tipo","no");
                pedido.Mult = pedido.Tipo == "no" ? 1 : 2;
                if (pedido.Tipo == "smooth" && PnFilaValor("smx4","2") == "4") pedido.Mult = 4;
                if (pedido.Tipo == "efg")
                {
                    pedido.Mult = int.Parse(PnFilaValor("efgmul","2"),CultureInfo.InvariantCulture);
                    pedido.Baja = PnFilaValor("efglat","0") == "1" ? 1 : 0;
                }
                if (pedido.Tipo == "fsr3" || pedido.Tipo == "vfg")
                    pedido.Mult = int.Parse(PnFilaValor("fsrmul","2"),CultureInfo.InvariantCulture);
            }
            if (rt)
            {
                string tipo = PnFilaValor("rt","0");
                if (tipo == "0") pedido.Rt = 0;
                if (tipo == "n")
                {
                    pedido.Rt = int.Parse(PnFilaValor("rtq","2"),CultureInfo.InvariantCulture);
                    int r = int.Parse(PnFilaValor("rtref","1"),CultureInfo.InvariantCulture);
                    pedido.Reflejo = Config.PesoReflejo(pedido.Rt, r);
                }
            }
            return !fg && !modo && pedido.Rt < 0 ? null : pedido;
        }

        void PnInicia(PerfilEnPantalla pedido)
        {
            pnEnCurso = pedido;
            if (pnComprobarTimer == null)
            {
                pnComprobarTimer = new System.Windows.Forms.Timer { Interval=180 };
                pnComprobarTimer.Tick += delegate { PnComprobar(); };
            }
            pnComprobarTimer.Start();
        }

        void PnFin(string resultado)
        {
            var pedido = pnEnCurso;
            pnEnCurso = null;
            if (pnComprobarTimer != null) pnComprobarTimer.Stop();
            if (pedido == null || pnHecho != pedido.Orden || resultado == null) return;
            Log.Write("Playnido: perfil " + pedido.Orden + " tras " + pedido.Tiempo.ElapsedMilliseconds +
                " ms, " + resultado + " (" + (pedido.Ultimo ?? "sin lectura de pantalla") + ")");
            PnEstado(pedido.Orden, resultado, true);
        }

        bool PnListo()
        {
            return Config.EngineActive && ipcUp && lsReady && !applying && !passesBusy && !homeBusy &&
                   !relaunchEngine && relaunchSize == null && relevo == null && !InHome;
        }

        void PnRespuesta(Process origen, string mensaje)
        {
            // Solo se ejecuta en el hilo de la interfaz. Revalidar el motor aquí:
            // el relevo puede terminar entre leer la tubería y tratar el mensaje.
            var p = pnEnCurso;
            if (p == null || p.Orden != pnHecho || origen != mpv || p.Juego != curGame || !PnListo()) return;
            if (p.Confirma(origen,mensaje)) PnFin("ok");
        }

        void PnComprobar()
        {
            var p = pnEnCurso;
            if (p == null || p.Orden != pnHecho || userExit) { PnFin(null); return; }
            if (p.Juego != curGame || InHome)
            {
                PnFin("cancelado"); // no llevar el perfil de este juego al siguiente
                return;
            }
            if (p.Tiempo.ElapsedMilliseconds >= 22000)
            {
                PnFin("no: " + Tx.T("La imagen no confirma los ajustes. Vuelve a aplicarlos.",
                                     "The new settings could not be confirmed. Apply them again."));
                return;
            }
            if (!PnListo()) return;
            lock (cmdQueue) cmdQueue.Add(PnLeerSalida);
            if (p.Reenviado || p.Tiempo.ElapsedMilliseconds < 1500 || p.Ultimo == null) return;
            // Solo una vez y sin interrumpir una carga. Reenviar en caliente
            // incluso si la copia local dice que la orden ya se había escrito.
            p.Reenviado = true;
            try
            {
                if (EngineIdentityDiff(mpv) != null)
                    RelevoSiOtraIdentidad(Tx.T("Aplicando ajustes", "Applying settings"), null);
                else
                {
                    lock (cmdQueue) engineSent = null;
                    SyncEngine();
                }
            }
            catch(Exception e) { Log.Error("Playnido: reenvío del perfil",e); }
        }
    }
}
