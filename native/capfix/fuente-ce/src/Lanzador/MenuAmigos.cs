// MenuAmigos.cs - (Playnido) la pestaña «Amigos» del menu del boton central: que estan haciendo los amigos (Steam, PlayStation, Xbox,
// Nintendo). Solo abierta desde Playnido (CE_SIN_MARCA): la lista la trae Playnido de las cuentas conectadas alli y la deja al dia cada
// minuto en %APPDATA%\Playnido\amigos.json ({ at, list: [{ n, p, s, g, d }] }: nombre, plataforma, estado -playing / online / offline-,
// juego y dispositivo). Aqui solo se lee: nada sale del PC desde la consola.
// El usuario: "Añade lo de ver que estan haciendo los amigos a la aplicación de la capturadora en el menu del boton del centro en una
// pestaña que se llame amigos"
// C# 5
using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Web.Script.Serialization;
using ConsoleEnhancer.Deteccion;

namespace ConsoleEnhancer
{
    partial class TrayApp
    {
        const int PagAmi = 3;
        // la ultima pestaña: «Amigos» solo abierta desde Playnido
        static int PagUltima { get { return PrismaUi.SinMarca ? PagAmi : PagSon; } }
        static string AmiArchivo { get { return Path.Combine(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Playnido"), "amigos.json"); } }
        const int AmiMax = 150;   // (Playnido, el usuario: "que salgan todos")

        static string AmiGuia()
        {
            return Tx.T("Lo que hacen tus amigos de Steam, PlayStation, Xbox y Nintendo ahora mismo: primero los que están jugando, luego los conectados. Playnido lo trae de tus cuentas y lo pone al día cada minuto mientras juegas. Para añadir cuentas: Playnido › Ajustes › Cuentas.",
                        "What your Steam, PlayStation, Xbox and Nintendo friends are doing right now: those playing first, then those online. Playnido brings it from your accounts and refreshes it every minute while you play. To add accounts: Playnido › Settings › Accounts.");
        }

        static string AmiCorta(string s, int max) { s = (s ?? "").Trim(); return s.Length > max ? s.Substring(0, max - 1).TrimEnd() + "…" : s; }

        static string AmiStr(Dictionary<string, object> d, string k) { object o; return d != null && d.TryGetValue(k, out o) && o != null ? Convert.ToString(o, System.Globalization.CultureInfo.InvariantCulture) : ""; }

        List<FilaAjuste> AmiFilas()
        {
            List<FilaAjuste> l = new List<FilaAjuste>();
            if (!PrismaUi.SinMarca) return l;
            List<Dictionary<string, object>> lista = new List<Dictionary<string, object>>();
            double at = 0;
            try
            {
                if (File.Exists(AmiArchivo))
                {
                    Dictionary<string, object> raiz = new JavaScriptSerializer().DeserializeObject(File.ReadAllText(AmiArchivo, Encoding.UTF8)) as Dictionary<string, object>;
                    if (raiz != null)
                    {
                        object o;
                        if (raiz.TryGetValue("at", out o) && o != null) double.TryParse(Convert.ToString(o, System.Globalization.CultureInfo.InvariantCulture), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out at);
                        object[] arr = raiz.TryGetValue("list", out o) ? o as object[] : null;
                        if (arr != null) foreach (object x in arr) { Dictionary<string, object> d = x as Dictionary<string, object>; if (d != null) lista.Add(d); }
                    }
                }
            }
            catch (Exception ex) { Log.Error("Menu de ajustes: amigos.json de Playnido", ex); }

            int jugando = 0, conectados = 0;
            foreach (Dictionary<string, object> d in lista) { string s = AmiStr(d, "s"); if (s == "playing") jugando++; else if (s == "online") conectados++; }

            // la cabecera: cuantos y de cuando
            FilaAjuste cab = new FilaAjuste { Id = "amiestado", Activa = false, Pagina = PagAmi };
            if (lista.Count == 0)
            {
                cab.Nombre = Tx.T("Aún no hay amigos que enseñar", "No friends to show yet");
                cab.Nota = Tx.T("Conecta tus cuentas en Playnido", "Connect your accounts in Playnido");
            }
            else
            {
                cab.Nombre = jugando > 0 ? Tx.T(jugando == 1 ? "1 amigo jugando" : jugando + " amigos jugando", jugando == 1 ? "1 friend playing" : jugando + " friends playing")
                           : conectados > 0 ? Tx.T(conectados == 1 ? "1 amigo conectado" : conectados + " amigos conectados", conectados == 1 ? "1 friend online" : conectados + " friends online")
                           : Tx.T("Nadie conectado ahora", "Nobody online right now");
                cab.Nombre += Tx.T(" · " + lista.Count + " en total", " · " + lista.Count + " in total");
                if (at > 0)
                {
                    double min = (DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddMilliseconds(at)).TotalMinutes;
                    cab.Nota = min < 1.5 ? Tx.T("Al día", "Up to date") : Tx.T("Hace " + (int)Math.Round(min) + " min", (int)Math.Round(min) + " min ago");
                }
            }
            l.Add(cab);

            int n = 0;
            foreach (Dictionary<string, object> d in lista)
            {
                if (n >= AmiMax) break;
                string s = AmiStr(d, "s"), juego = AmiStr(d, "g"), plat = AmiStr(d, "p"), disp = AmiStr(d, "d");
                // (Playnido, el usuario: "que salgan todos, a que estan jugando y donde, primero los que estan en linea") todos: Playnido los
                // manda ya ordenados (jugando, conectados y desconectados); de los que juegan, el juego y donde (PS5, Xbox Series, PC...)
                string donde = disp.Length > 0 ? disp : plat;
                string estado = s == "playing" ? (juego.Length > 0 ? AmiCorta(juego, 26) : Tx.T("Jugando", "Playing")) + (donde.Length > 0 ? " · " + donde : "")
                              : s == "online" ? Tx.T("Conectado", "Online") + (plat.Length > 0 ? " · " + plat : "") : Tx.T("Desconectado", "Offline");
                FilaAjuste f = new FilaAjuste { Id = "ami:" + n, Nombre = AmiCorta(AmiStr(d, "n"), 26), Boton = true, Pagina = PagAmi, Guia = AmiGuia() };
                f.Ayuda = plat + (disp.Length > 0 && disp != plat ? " · " + disp : "") + (s == "playing" ? " · " + Tx.T("jugando", "playing") : "");
                f.Poner(new List<string> { "ver" }, new List<string> { estado }, "ver", "ver");
                l.Add(f);
                n++;
            }
            FilaAjuste act = new FilaAjuste { Id = "amiact", Nombre = Tx.T("Actualizar la lista", "Refresh the list"), Boton = true, Pagina = PagAmi, Guia = AmiGuia() };
            act.Poner(new List<string> { "leer" }, new List<string> { Tx.T("Actualizar", "Refresh") }, "leer", "leer");
            l.Add(act);
            return l;
        }

        static bool AmiEsMia(string id) { return id == "amiestado" || id == "amiact" || id.StartsWith("ami:", StringComparison.Ordinal); }
    }
}
