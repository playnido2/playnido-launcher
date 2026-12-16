using System;
using System.Diagnostics;
using System.IO;

namespace ConsoleEnhancer
{
    // El detector analiza capturas ligeras. El enlace lee este estado, sin OCR
    // en el hilo del motor y sin modificar los ajustes guardados del juego.
    sealed class MenuNido
    {
        readonly object sync = new object();
        readonly Stopwatch reloj = Stopwatch.StartNew();
        string consola;
        long caduca, salida;
        int ausencias;

        internal long Ahora { get { return reloj.ElapsedMilliseconds; } }

        internal bool Observa(string fuente, bool confirmado, bool juego, bool corte, long ahora)
        {
            lock (sync)
            {
                bool antes = ahora < caduca && (salida == 0 || ahora < salida);
                if (corte || consola != fuente || !antes)
                {
                    consola = fuente;
                    caduca = salida = 0;
                    ausencias = 0;
                }
                if (corte) return antes;
                if (confirmado)
                {
                    // Cubre los intervalos largos entre capturas a 4K. Con la
                    // señal perdida, un cambio de consola o un juego se libera antes.
                    caduca = ahora + 4200;
                    salida = 0;
                    ausencias = 0;
                }
                else if (juego && ahora < caduca)
                {
                    // Un fallo de lectura aislado al mover el cursor no debe
                    // hacer que se encienda y apague RT en fotogramas seguidos.
                    if (++ausencias >= 2) caduca = 0;
                    else salida = ahora + 1650;   // La siguiente lectura a 4K puede tardar 1,5 s.
                }
                else if (!juego)
                {
                    ausencias = 0;
                    salida = 0;
                }
                return antes != (ahora < caduca);
            }
        }

        internal bool DesdeDetector(string fuente, LecturaMenu lectura, MaquinaMenu maquina, int decision, bool enMenu, long ahora)
        {
            VistaMenu vista = lectura.Vista;
            bool reloj = vista == VistaMenu.Menu && (decision > 0 || lectura.Fuerte || enMenu || maquina.InicioAhora);
            bool texto = vista == VistaMenu.MenuTexto && enMenu && maquina.Outs == 0;
            return Observa(fuente, reloj || texto, vista == VistaMenu.Juego || (vista == VistaMenu.MenuTexto && !texto),
                    decision < 0 || vista == VistaMenu.SinSenal, ahora);
        }

        internal bool Visible(string fuente, long ahora)
        {
            lock (sync)
            {
                if (consola != fuente || ahora >= caduca || (salida > 0 && ahora >= salida))
                {
                    caduca = 0;
                    return false;
                }
                return true;
            }
        }

        // Solo una captura de confirmación anticipada ante una posible salida.
        // Durante el juego no se aumenta la frecuencia de muestreo.
        internal bool PorConfirmar(long ahora)
        {
            lock (sync) return salida > ahora && ahora < caduca;
        }

        // Cada tubería tiene su propio estado. Un reinicio o un relevo durante
        // el menú necesita el valor actual aunque no haya cambiado la imagen.
        internal sealed class Enlace
        {
            bool enviado, activo;
            long renovar;
            internal string Mensaje(bool visible, long ahora, bool conecta)
            {
                if (!conecta && enviado && visible == activo && (!visible || ahora < renovar)) return null;
                enviado = true;
                activo = visible;
                renovar = ahora + 1000;
                return visible ? "3" : "0";
            }
        }
    }

    partial class TrayApp
    {
        readonly MenuNido menuNido = new MenuNido();
        readonly MenuNido pausaNido = new MenuNido();
        PanelJuegoNido panelNido;

        // La pausa del juego y el menú del sistema son señales independientes.
        // Detectar un panel solo altera el efecto, nunca el juego o su perfil.
        void NidoPanel(ConsolaPerfil c, byte[] px, int paso, bool sinSenal)
        {
            bool omitir = sinSenal || !Config.EngineActive || Config.RtOffSesion ||
                          cfg.HomeNative || !cfg.EnhancedRtOn;
            // Un relevo del motor puede completar dos capturas a la vez.
            // Solo se protege el búfer de trabajo, nunca se bloquea el enlace.
            lock (pausaNido)
            {
                if (omitir && panelNido == null) return;
                if (panelNido == null) panelNido = new PanelJuegoNido();
                bool panel = !omitir && panelNido.Detecta(px, paso);
                if (pausaNido.Observa(c.Clave, panel, !panel, omitir, menuNido.Ahora))
                    linkWake.Set();
            }
        }

        bool NidoVisible(long ahora)
        {
            string c = Consolas.Actual.Clave;
            bool sistema = menuNido.Visible(c, ahora);
            bool pausa = pausaNido.Visible(c, ahora);
            return sistema || pausa;
        }

        double NidoIntervalo(double normal)
        {
            if (normal <= 0.30 || !Config.EngineActive || Config.RtOffSesion || cfg.HomeNative) return normal;
            long ahora = menuNido.Ahora;
            bool pausa = pausaNido.PorConfirmar(ahora);
            if ((!pausa && !menuNido.PorConfirmar(ahora)) || !cfg.EnhancedRtOn) return normal;
            // El reloj de Switch 1 no se lee más de una vez por segundo.
            if (!pausa && Consolas.Actual == Consolas.Switch1) return Math.Min(normal,1.05);
            return Math.Min(normal, cfg.CaptureNow == "3840x2160" ? 0.60 : 0.30);
        }

        void NidoLectura(ConsolaPerfil c, bool confirmado, bool juego, bool corte)
        {
            if (menuNido.Observa(c.Clave, confirmado, juego, corte, menuNido.Ahora) && Config.EngineActive)
                linkWake.Set();
        }

        void NidoVistaConsola(ConsolaPerfil c, LecturaMenu lectura, int decision, bool enMenu)
        {
            if (menuNido.DesdeDetector(c.Clave, lectura, menuMaq, decision, enMenu, menuNido.Ahora) && Config.EngineActive)
                linkWake.Set();
        }

        void NidoEnvia(StreamWriter w, MenuNido.Enlace enlace, bool nuevo)
        {
            if (!Config.EngineActive) return;
            long ahora = menuNido.Ahora;
            string valor = enlace.Mensaje(NidoVisible(ahora), ahora, nuevo);
            if (valor != null) w.WriteLine(JsonCmd("script-message", "nido-menu", valor));
        }
    }
}
