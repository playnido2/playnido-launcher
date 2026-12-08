// Host.cs - el ayudante Bluetooth de Playnido (bt.exe). C# 5, se compila con el csc de .NET Framework 4.8 que trae Windows (build.bat).
// Playnido lo abre al entrar en Ajustes → Bluetooth y le habla por stdin / stdout, una línea por mensaje:
//   entra (órdenes):  lee | busca 1 | busca 0 | empareja <id> | pin 1 <código> | pin 0 | conecta <id> 1|0 | olvida <id> | salida <id> | salida
//   sale (estado):    un JSON por línea cada vez que algo cambia (como mucho cada 0,4 s)
// Al cerrarse stdin (Playnido se cierra o sale del menú) se para la búsqueda y termina.
using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace Playnido
{
    static class Tx { public static string T(string es, string en) { return es; } }

    static class Log
    {
        public static void Write(string s) { try { Console.Error.WriteLine(s); } catch (Exception) { } }
        public static void Error(string que, Exception ex) { Write(que + ": " + ex.Message); }
    }

    // Un archivo clave=valor en la carpeta de datos de Playnido (la salida de sonido de antes, para poder volver a ella)
    sealed class KvArchivo
    {
        readonly string ruta;
        public KvArchivo(string nombre)
        {
            string dir = Environment.GetEnvironmentVariable("PLAYNIDO_DATA");
            if (string.IsNullOrEmpty(dir)) dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Playnido");
            ruta = Path.Combine(dir, "bt_" + Path.GetFileName(nombre));
        }
        Dictionary<string, string> Todo()
        {
            Dictionary<string, string> d = new Dictionary<string, string>();
            try { foreach (string l in File.ReadAllLines(ruta, Encoding.UTF8)) { int i = l.IndexOf('='); if (i > 0) d[l.Substring(0, i)] = l.Substring(i + 1); } } catch (Exception) { }
            return d;
        }
        public string Get(string k, string def) { string v; return Todo().TryGetValue(k, out v) ? v : def; }
        public void Set(string k, string v)
        {
            Dictionary<string, string> d = Todo(); d[k] = v ?? "";
            StringBuilder sb = new StringBuilder();
            foreach (KeyValuePair<string, string> kv in d) sb.Append(kv.Key).Append('=').Append(kv.Value).Append('\n');
            try { Directory.CreateDirectory(Path.GetDirectoryName(ruta)); File.WriteAllText(ruta, sb.ToString(), new UTF8Encoding(false)); } catch (Exception) { }
        }
    }

    static class Program
    {
        static volatile bool fin;

        [MTAThread]
        static int Main()
        {
            Console.OutputEncoding = new UTF8Encoding(false);
            Console.InputEncoding = new UTF8Encoding(false);
            IBtFuente f = BtGestor.Fuente;
            f.Lee();
            Thread lector = new Thread(delegate ()
            {
                try
                {
                    string l;
                    while ((l = Console.In.ReadLine()) != null) { try { Orden(f, l.Trim()); } catch (Exception ex) { Log.Error("orden", ex); } }
                }
                catch (Exception) { }
                fin = true;
            }) { IsBackground = true };
            lector.Start();

            JavaScriptSerializer js = new JavaScriptSerializer();
            string ultimo = null;
            DateTime leido = DateTime.UtcNow;
            while (!fin)
            {
                // los emparejados se vuelven a leer cada 5 s sin buscar (para ver si se conecta o desconecta un mando o unos cascos)
                if (!f.Buscando && (DateTime.UtcNow - leido).TotalSeconds > 5) { f.Lee(); leido = DateTime.UtcNow; }
                string s;
                try { s = js.Serialize(Estado(f)); } catch (Exception ex) { Log.Error("estado", ex); s = null; }
                if (s != null && s != ultimo) { ultimo = s; try { Console.Out.WriteLine(s); Console.Out.Flush(); } catch (Exception) { break; } }
                Thread.Sleep(400);
            }
            try { f.Busca(false); } catch (Exception) { }
            return 0;
        }

        static void Orden(IBtFuente f, string l)
        {
            string[] p = l.Split(new[] { ' ' }, 3);
            string a = p.Length > 1 ? p[1] : "", b = p.Length > 2 ? p[2] : "";
            switch (p[0])
            {
                case "lee": f.Lee(); break;
                case "busca": f.Busca(a == "1"); break;
                case "empareja": f.Empareja(a); break;
                case "pin": f.ResponderPin(a == "1", b); break;
                case "conecta": f.Conecta(a, b == "1"); break;
                case "olvida": f.Olvida(a); break;
                case "salida": f.PonSalida(a); break;
            }
        }

        static Dictionary<string, object> Estado(IBtFuente f)
        {
            List<object> devs = new List<object>();
            foreach (BtDisp d in f.Lista())
                devs.Add(new Dictionary<string, object> {
                    { "id", d.Id }, { "nombre", d.Nombre.Length > 0 ? d.Nombre : BtModelo.TipoTexto(d.Tipo) }, { "tipo", BtModelo.Icono(d.Tipo) }, { "tipoTxt", BtModelo.TipoTexto(d.Tipo) },
                    { "estado", BtModelo.Estado(d) }, { "acciones", BtModelo.Acciones(d) }, { "emparejado", d.Emparejado }, { "conectado", d.Conectado },
                    { "barras", BtModelo.Barras(d.Senal) }, { "contenedor", d.Contenedor == Guid.Empty ? "" : d.Contenedor.ToString() } });
            List<object> sal = new List<object>();
            foreach (BtSalida s in f.Salidas())
                sal.Add(new Dictionary<string, object> { { "id", s.Id }, { "nombre", s.Nombre }, { "contenedor", s.Contenedor == Guid.Empty ? "" : s.Contenedor.ToString() }, { "serie", s.DeSerie } });
            BtPin pin = f.Pin;
            return new Dictionary<string, object> {
                { "radio", f.HayRadio }, { "buscando", f.Buscando }, { "segundos", f.Segundos }, { "total", BtModelo.SegundosBusqueda },
                { "msg", f.Mensaje }, { "mal", f.MensajeMal }, { "salidaCambiada", f.SalidaCambiada },
                { "pin", pin == null ? null : new Dictionary<string, object> { { "clase", pin.Clase.ToString() }, { "disp", pin.Dispositivo }, { "codigo", pin.Codigo } } },
                { "devs", devs }, { "salidas", sal } };
        }
    }
}
