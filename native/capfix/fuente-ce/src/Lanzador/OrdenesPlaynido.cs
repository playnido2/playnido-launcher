// OrdenesPlaynido.cs - (Playnido, 13-12-2026) el menu rapido de Playnido ve y cambia los ajustes de la consola abierta. C# 5
//
// El usuario: «Integrar los menus de la app de la capturadora y remoteplay a menu rapido del launcher, es decir que se pueda configurar todo
// (lo del vfg y todo eso y que aparezca ahi que juego es y todo eso) dentro del apartado del menu rapido».
//
// Playnido escribe settings\playnido_orden.txt: «n=<numero>» y, si hay que cambiar algo, una linea «id=valor» por fila del menu de ajustes
// (las mismas filas y valores que el menu: cap, modo, fg, tipo, fsrmul, esc, sierra, de_vignette, vol...), en orden. Esta app lo mira cada
// 0,3 s (solo la fecha del archivo) y, con un numero nuevo, en el hilo de la interfaz:
//  - pone esas filas como si se eligieran con el mando en el menu (AjPruebaPon: con lo que depende de cada una, AjustesTrasCambio) y le da a
//    «Aplicar» (AjustesAplicar: lo mismo que el boton del menu; lo que va en marcha, en marcha, y si no la imagen se reabre una vez). Si el menu
//    estaba abierto en la tele, se cierra antes (lo pedido en Playnido manda). Se mira lo mismo que para abrir el menu (AjustesPuede: en el menu
//    de la consola, cambiando de imagen...), salvo que la imagen este delante: delante esta el menu rapido;
//  - escribe settings\playnido_estado.json: el numero hecho y como ha ido, el juego, Remote Play o capturadora, si ahora se puede cambiar (y
//    por que no) y las filas de las pestañas Ajustes y Sonido (nombre, valores, el elegido, los que no se pueden elegir y por que, su seccion
//    y su explicacion), en el idioma de la app. Tras aplicar, otra vez a los 2,5 s (lo que dice el motor de verdad: «va DLSS M»...).
// Con «probar=1» solo pone las filas (con lo que depende de cada una) y dice como queda el menu, sin aplicar: Playnido lo usa mientras se
// elige, y al final manda lo mismo sin «probar» (como «Aplicar» en el menu).
// Sin orden nueva no hace nada. Una orden de antes de abrirse la app no se hace (solo se apunta su numero).
// «boton=ps5_inicio» / «boton=ps5_centro»: el boton PS de la PS5 (como las filas «Inicio de la PS5» y «Centro de control de la PS5» de su
// menu); el estado dice cuales hay ahora («botones»).
//
// (13-12-2026, el usuario: «pasa todos los ajustes que tiene la app (VFG, DLSS, FSR y todo) al menu rapido al apartado de la aplicacion y quita
// el menu de la app, vamos que funcione como si estuviera en un juego») abierta desde Playnido con CE_MENU_PLAYNIDO=1, el menu de esta app ya
// no sale (AjustesPedir, parche en AjustesGuia.cs: PnMenuDePlaynido): el boton central es de Playnido (pad.exe abre su menu rapido en la
// tarjeta Consola, como en un juego de PC) y lo demas que lo abria (Ctrl+O, Esc, la bandeja, el boton GameChat, «no se llega a los fps»)
// escribe settings\playnido_pide.txt: Playnido lo ve y abre su menu rapido en esa tarjeta.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Threading;
using ConsoleEnhancer.Deteccion;

namespace ConsoleEnhancer
{
    partial class TrayApp
    {
        static string PnOrdenArchivo { get { return Path.Combine(Paths.Datos, "playnido_orden.txt"); } }
        static string PnEstadoArchivo { get { return Path.Combine(Paths.Datos, "playnido_estado.json"); } }
        Thread pnHilo;
        long pnHecho = -1;

        // (Playnido) desde el constructor: el hilo que mira la orden
        void PlaynidoOrdenes()
        {
            if (pnHilo != null) return;
            DateTime visto = DateTime.MinValue;
            try { if (File.Exists(PnOrdenArchivo)) { visto = File.GetLastWriteTimeUtc(PnOrdenArchivo); pnHecho = PnNumero(PnLeer()); } } catch { }
            pnHilo = new Thread(delegate ()
            {
                while (!userExit)
                {
                    Thread.Sleep(300);
                    try
                    {
                        if (!File.Exists(PnOrdenArchivo)) continue;
                        DateTime w = File.GetLastWriteTimeUtc(PnOrdenArchivo);
                        if (w == visto) continue;
                        visto = w;
                        string t = PnLeer();
                        long n = PnNumero(t);
                        if (n < 0 || n == pnHecho) continue;
                        pnHecho = n;
                        OnUi(delegate { PnHacer(n, t); });
                    }
                    catch { }
                }
            }) { IsBackground = true, Name = "ordenes de Playnido" };
            pnHilo.Start();
        }

        static string PnLeer() { try { return File.ReadAllText(PnOrdenArchivo, Encoding.UTF8); } catch { return null; } }

        static long PnNumero(string t)
        {
            if (t == null) return -1;
            foreach (string l in t.Split('\n'))
            {
                string x = l.Trim();
                long n;
                if (x.StartsWith("n=", StringComparison.Ordinal) && long.TryParse(x.Substring(2), NumberStyles.Integer, CultureInfo.InvariantCulture, out n)) return n;
            }
            return -1;
        }

        // (Playnido) ¿abierta desde Playnido con su menu rapido? (se mira cada vez: la autoprueba lo cambia)
        static bool PnMenuRapido { get { return Environment.GetEnvironmentVariable("CE_MENU_PLAYNIDO") == "1"; } }
        static string PnPideArchivo { get { return Path.Combine(Paths.Datos, "playnido_pide.txt"); } }

        // AjustesPedir: true = el menu de esta app no se abre (lo hace el menu rapido de Playnido)
        bool PnMenuDePlaynido(string desde)
        {
            if (!PnMenuRapido) return false;
            AjColaQuitar();
            // (el boton central: pad.exe ya abre el menu rapido; aqui nada, o se abriria dos veces)
            if (desde != null && desde.StartsWith("boton central", StringComparison.Ordinal)) { Log.Write("Menu de ajustes: boton central: es el menu rapido de Playnido, este no sale"); PnTomar("menu rapido de Playnido"); return true; }
            try
            {
                string tmp = PnPideArchivo + ".tmp";
                File.WriteAllText(tmp, "t=" + DateTime.UtcNow.Ticks.ToString(CultureInfo.InvariantCulture) + "\r\ndesde=" + (desde ?? "").Replace("\r", " ").Replace("\n", " ") + "\r\n", new UTF8Encoding(false));
                if (File.Exists(PnPideArchivo)) File.Delete(PnPideArchivo);
                File.Move(tmp, PnPideArchivo);
            }
            catch (Exception ex) { Log.Error("Playnido: pedir su menu rapido", ex); }
            Log.Write("Menu de ajustes (" + desde + "): lo abre Playnido, en su menu rapido");
            PnTomar("menu rapido de Playnido");   // (sale encima: que la imagen no le quite el primer plano; vuelve al volver a ella)
            return true;
        }

        // (hilo de la interfaz) la orden n
        void PnHacer(long n, string t)
        {
            string res = "ok";
            List<KeyValuePair<string, string>> pares = new List<KeyValuePair<string, string>>();
            foreach (string l in t.Split('\n'))
            {
                string x = l.Trim();
                int i = x.IndexOf('=');
                if (i <= 0 || x.StartsWith("n=", StringComparison.Ordinal) || x[0] == '#') continue;
                pares.Add(new KeyValuePair<string, string>(x.Substring(0, i).Trim(), x.Substring(i + 1).Trim()));
            }
            bool aplicado = false, probar = false;
            PerfilEnPantalla pendiente = null; // Playnido: el pedido es una copia independiente del menú
            string boton = null;
            for (int i = pares.Count - 1; i >= 0; i--) if (pares[i].Key == "probar") { probar = pares[i].Value == "1"; pares.RemoveAt(i); }
            for (int i = pares.Count - 1; i >= 0; i--) if (pares[i].Key == "boton") { boton = pares[i].Value; pares.RemoveAt(i); }
            try
            {
                if (boton != null)
                {
                    // (el boton PS de la PS5, como sus filas del menu: Ps5BotonPide)
                    if (boton != Ps5InicioId && boton != Ps5CentroId) res = "no: " + boton;
                    else if (!RemotePlay.Integrado || !PuentePs5.Conectado) res = "no: " + Tx.T("el Remote Play de la PS5 no esta conectado", "PS5 Remote Play is not connected");
                    else { Ps5BotonPide(boton); res = "ok"; }
                }
                else if (probar)
                {
                    // (probar=1: como moverse por el menu sin «Aplicar»: las filas a esos valores, con lo que depende de cada una -elegir VFG
                    // trae su multiplicador-, y el estado de ese menu; no se aplica nada)
                    if (!ajustesAbierto) { AjustesModelo(); foreach (KeyValuePair<string, string> p in pares) AjPruebaPon(p.Key, p.Value); }
                    res = "probado";
                }
                else if (pares.Count > 0)
                {
                    if (ajustesAbierto) AjustesCerrar("Playnido");
                    string no = null, aviso = null;
                    AjPuede r = PnPuede(out no, out aviso);
                    if (r != AjPuede.Si) res = (r == AjPuede.Espera ? "espera: " : "no: ") + (aviso ?? no ?? "");
                    else
                    {
                        AjustesModelo();
                        List<string> malas = new List<string>();
                        foreach (KeyValuePair<string, string> p in pares)
                        {
                            int codigo = AjPruebaPon(p.Key, p.Value);
                            if (codigo == 2 || (codigo != 0 && PnFilaMotor(p.Key))) malas.Add(p.Key + "=" + p.Value);
                        }
                        // Playnido: comprobar también dependencias que hayan cambiado al elegir otra fila.
                        foreach (KeyValuePair<string, string> p in pares)
                            if (PnFilaMotor(p.Key) && PnFilaValor(p.Key,null) != p.Value) malas.Add(p.Key);
                        if (malas.Count > 0) Log.Write("Playnido: del menu rapido no se pueden elegir ahora: " + string.Join(", ", malas.ToArray()));
                        if (malas.Count > 0) res = "no: " + Tx.T("Hay ajustes no disponibles para esta captura.", "Some settings are unavailable for this capture.");
                        else if (AjCambios() == 0)
                        {
                            // Playnido: al reintentar, comprobar la imagen aunque el archivo ya tenga el valor.
                            if (Config.EngineActive) pendiente = PnPedido(n, pares);
                            res = "sin cambios";
                        }
                        else if (ajFpsBloqueo && !PnTocaImagen()) res = "no: " + Tx.T("no se llega a los fps: cambia algo de la imagen", "fps not reached: change a picture setting");
                        else
                        {
                            Log.Write("Playnido: ajustes desde el menu rapido (orden " + n.ToString(CultureInfo.InvariantCulture) + ")");
                            PerfilEnPantalla foto = Config.EngineActive || cfg.EngineNow ? PnPedido(n, pares) : null;
                            AjustesAplicar();
                            pendiente = foto; // Playnido: no confirmar al encolar el cambio
                            aplicado = true;
                        }
                    }
                }
            }
            catch (Exception ex) { res = "no: " + ex.Message; Log.Error("Playnido: orden del menu rapido", ex); }
            if (pendiente != null)
            {
                PnEstado(n, "aplicando", false); // Playnido: conservar la selección hasta confirmar
                PnInicia(pendiente);
                return;
            }
            PnEstado(n, res, !probar);
            if (aplicado) ThreadPool.QueueUserWorkItem(delegate { Thread.Sleep(2500); OnUi(delegate { if (pnHecho == n) PnEstado(n, res, true); }); });
        }

        // Lo de AjustesPuede sin mirar que la imagen este delante (delante esta el menu rapido de Playnido)
        AjPuede PnPuede(out string no, out string aviso)
        {
            Func<bool> antes = ajDelantePrueba;
            ajDelantePrueba = delegate { return true; };
            try { return AjustesPuede(out no, out aviso); }
            finally { ajDelantePrueba = antes; }
        }

        bool PnTocaImagen()
        {
            foreach (FilaAjuste f in ajFilas) if (f.Cambiada && Array.IndexOf(CalFilas, f.Id) >= 0) return true;
            return false;
        }

        // (hilo de la interfaz) settings\playnido_estado.json
        void PnEstado(long n, string res, bool rehacer)
        {
            try
            {
                // (con el menu abierto en la tele no se rehace el modelo: se perderia lo que se este eligiendo alli; rehacer = false: el de probar)
                if (rehacer && !ajustesAbierto) AjustesModelo();
                string no = null, aviso = null;
                AjPuede r = AjPuede.No;
                try { r = PnPuede(out no, out aviso); } catch { }
                StringBuilder sb = new StringBuilder(4096);
                sb.Append("{\"n\":").Append(n.ToString(CultureInfo.InvariantCulture));
                sb.Append(",\"res\":").Append(PnJ(res));
                sb.Append(",\"t\":").Append(((long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalMilliseconds).ToString(CultureInfo.InvariantCulture));
                sb.Append(",\"pid\":").Append(System.Diagnostics.Process.GetCurrentProcess().Id.ToString(CultureInfo.InvariantCulture));
                sb.Append(",\"juego\":").Append(PnJ(curGame));
                sb.Append(",\"fuente\":").Append(PnJ(RemotePlay.On ? RemotePlay.Modo : "cap"));
                sb.Append(",\"enMenu\":").Append(Ps5EnHome() ? "true" : "false");
                sb.Append(",\"menuAbierto\":").Append(ajustesAbierto ? "true" : "false");
                sb.Append(",\"puede\":").Append(PnJ(r == AjPuede.Si ? "si" : r == AjPuede.Espera ? "espera" : "no"));
                sb.Append(",\"porque\":").Append(PnJ(aviso ?? no));
                sb.Append(",\"menuPlaynido\":").Append(PnMenuRapido ? "true" : "false");
                sb.Append(",\"botones\":[");
                FilaAjuste[] bts = Ps5BotonFilas();
                for (int i = 0; i < bts.Length; i++) sb.Append(i > 0 ? "," : "").Append("{\"id\":").Append(PnJ(bts[i].Id)).Append(",\"nombre\":").Append(PnJ(bts[i].Nombre)).Append(",\"ayuda\":").Append(PnJ(bts[i].Guia)).Append('}');
                sb.Append(']');
                sb.Append(",\"filas\":[");
                bool primera = true;
                foreach (FilaAjuste f in ajFilas)
                {
                    if (!f.Visible || f.Boton || (f.Pagina != 0 && f.Pagina != PagSon) || f.Vals.Count == 0) continue;
                    if (f.Id.StartsWith("bt", StringComparison.Ordinal) || f.Id.StartsWith("ami", StringComparison.Ordinal)) continue;
                    if (!primera) sb.Append(',');
                    primera = false;
                    sb.Append("{\"id\":").Append(PnJ(f.Id)).Append(",\"nombre\":").Append(PnJ(f.Nombre)).Append(",\"nota\":").Append(PnJ(f.Nota));
                    sb.Append(",\"grupo\":").Append(f.Pagina == PagSon ? "2" : f.Grupo.ToString(CultureInfo.InvariantCulture)).Append(",\"seccion\":").Append(PnJ(f.Pagina == PagSon ? Tx.T("SONIDO", "SOUND") : AjGrupoNombre(f.Grupo)));
                    sb.Append(",\"activa\":").Append(f.Activa ? "true" : "false").Append(",\"sel\":").Append(f.Sel.ToString(CultureInfo.InvariantCulture)).Append(",\"orig\":").Append(f.Orig.ToString(CultureInfo.InvariantCulture));
                    sb.Append(",\"vals\":["); for (int i = 0; i < f.Vals.Count; i++) sb.Append(i > 0 ? "," : "").Append(PnJ(f.Vals[i])); sb.Append(']');
                    sb.Append(",\"txts\":["); for (int i = 0; i < f.Vals.Count; i++) sb.Append(i > 0 ? "," : "").Append(PnJ(i < f.Txts.Count ? f.Txts[i] : f.Vals[i])); sb.Append(']');
                    sb.Append(",\"bloq\":["); for (int i = 0; i < f.Vals.Count; i++) sb.Append(i > 0 ? "," : "").Append(PnJ(f.Bloqueado(i) ? f.Bloq[i] : "")); sb.Append(']');
                    string ex = null; try { ex = AjExplica(f); } catch { }
                    sb.Append(",\"linea\":").Append(PnJ(f.Ayuda)).Append(",\"ayuda\":").Append(PnJ(ex)).Append('}');
                }
                sb.Append("]}");
                string tmp = PnEstadoArchivo + ".tmp";
                File.WriteAllText(tmp, sb.ToString(), new UTF8Encoding(false));
                if (File.Exists(PnEstadoArchivo)) File.Replace(tmp, PnEstadoArchivo, null); else File.Move(tmp, PnEstadoArchivo);
            }
            catch (Exception ex) { Log.Error("Playnido: estado para el menu rapido", ex); }
        }

        // ---------------------------------------------------------------- --test-playnido=<informe> (con --datos=<carpeta de prueba>)
        // La orden y el estado sin motor: el numero, el estado que lee Playnido (JSON valido, con las filas del menu), la captura con la capturadora
        // (4K) y con Remote Play (hasta 1080p) y una orden que llega sin imagen (no se aplica: «espera», dicho en el estado)
        internal static int PruebaPlaynido(string informe)
        {
            if (PruebaSeguimientoJuego.DatosDeVerdad()) return -1;   // (nunca con los ajustes del usuario)
            StringBuilder sb = new StringBuilder();
            int mal = 0;
            Action<string, bool> mira = delegate(string t, bool ok) { if (!ok) mal++; sb.Append(ok ? "  bien  " : "  MAL   ").Append(t).Append("\r\n"); };
            Func<Dictionary<string, object>> lee = delegate
            {
                try { return new System.Web.Script.Serialization.JavaScriptSerializer().Deserialize<Dictionary<string, object>>(File.ReadAllText(PnEstadoArchivo, Encoding.UTF8)); }
                catch (Exception ex) { sb.Append("  (estado: " + ex.Message + ")\r\n"); return null; }
            };
            Func<Dictionary<string, object>, string, Dictionary<string, object>> fila = delegate(Dictionary<string, object> e, string id)
            {
                if (e == null || !(e["filas"] is System.Collections.ArrayList)) return null;
                foreach (object o in (System.Collections.ArrayList)e["filas"]) { Dictionary<string, object> f = o as Dictionary<string, object>; if (f != null && (string)f["id"] == id) return f; }
                return null;
            };
            Func<Dictionary<string, object>, string> vals = delegate(Dictionary<string, object> f)
            {
                if (f == null) return "(sin fila)";
                List<string> l = new List<string>(); foreach (object o in (System.Collections.ArrayList)f["vals"]) l.Add((string)o); return string.Join(",", l.ToArray());
            };
            try
            {
                mira("el numero de la orden", PnNumero("n=17\r\ncap=1920x1080\r\n") == 17 && PnNumero("cap=1920x1080") == -1 && PnNumero(null) == -1);
                Consolas.Reiniciar("ps5");
                RemotePlay.Poner("");
                TrayApp t = new TrayApp(new Config(), true);
                t.lsReady = true;
                t.curGame = "PS5: Grand Theft Auto VI";
                t.PnEstado(1, "ok", true);
                Dictionary<string, object> e = lee();
                Dictionary<string, object> cap = fila(e, "cap");
                mira("estado con la capturadora: juego " + (e != null ? e["juego"] : null) + ", fuente " + (e != null ? e["fuente"] : null) + ", captura " + vals(cap),
                     e != null && (string)e["juego"] == t.curGame && (string)e["fuente"] == "cap" && vals(cap).Contains("3840x2160") && fila(e, "modo") != null);
                RemotePlay.Poner("ps5");
                t.PnEstado(2, "ok", true);
                e = lee(); cap = fila(e, "cap");
                string v = vals(cap);
                mira("estado con Remote Play: fuente " + (e != null ? e["fuente"] : null) + ", captura " + v, e != null && (string)e["fuente"] == "ps5" && !v.Contains("2560x1440") && !v.Contains("3840x2160"));
                mira("Remote Play: la captura mas cercana a 4K es " + Consolas.Actual.CapturaCercana("3840x2160") + " y a 1440p " + Consolas.Actual.CapturaCercana("2560x1440"),
                     Consolas.Actual.CapturaCercana("3840x2160") == "1920x1080" && Consolas.Actual.CapturaCercana("2560x1440") == "1920x1080" && Consolas.Actual.CapturaCercana("1280x720") == "1280x720");
                mira("Remote Play: el aviso de 4K: " + Consolas.Actual.AvisoCaptura("3840x2160", "4K"), (Consolas.Actual.AvisoCaptura("3840x2160", "4K") ?? "").Contains("Remote Play da como mucho 1080p"));
                RemotePlay.Poner("");
                mira("sin Remote Play, 4K vuelve a valer: " + Consolas.Actual.CapturaCercana("3840x2160"), Consolas.Actual.CapturaCercana("3840x2160") == "3840x2160");
                t.PnHacer(4, "n=4\r\nprobar=1\r\nfg=1\r\ntipo=vfg\r\n");
                e = lee();
                Dictionary<string, object> tipo = fila(e, "tipo"), mul = fila(e, "fsrmul");
                mira("probar VFG (sin aplicar): tipo " + (tipo != null ? vals(tipo) + " elegido " + tipo["sel"] : "(sin fila)") + ", multiplicador " + vals(mul) + " (" + (e != null ? e["res"] : null) + ")",
                     e != null && (string)e["res"] == "probado" && tipo != null && ((System.Collections.ArrayList)tipo["vals"])[Convert.ToInt32(tipo["sel"])].ToString() == "vfg" && mul != null && vals(mul).Contains("3"));
                t.PnHacer(7, "n=7\r\nprobar=1\r\nrt=n\r\nrtq=3\r\nrtref=3\r\n");
                e = lee();
                Dictionary<string, object> rtq = fila(e, "rtq");
                mira("Nido RT: encendido con intensidad alta en la vista previa",
                     fila(e, "rt") != null && vals(rtq) == "1,2,3" && Convert.ToInt32(rtq["sel"]) == 2);
                Dictionary<string, object> reflections = fila(e, "rtref");
                mira("Nido RT: control de reflejos", vals(reflections) == "0,1,2,3" && Convert.ToInt32(reflections["sel"]) == 3);
                mira("Nido RT: reflejos Auto, suaves, intensos y apagados",
                     Config.RtReflectionArgs(1,1) == " rt_reflejos=0" && Config.RtReflectionArgs(3,1) == " rt_reflejos=0.24" &&
                     Config.RtReflectionArgs(1,2) == " rt_reflejos=0.12" && Config.RtReflectionArgs(1,3) == " rt_reflejos=0.36" &&
                     Config.RtReflectionArgs(3,0) == " rt_reflejos=0");
                t.PnHacer(8, "n=8\r\nprobar=1\r\nrt=0\r\n");
                e = lee();
                mira("Nido RT: apagado sin intensidad", fila(e, "rt") != null && fila(e, "rtq") == null && fila(e, "rtref") == null);
                bool ofrece = Config.EfgEnMenu();
                mira("Nido FG: respetar los Hz de la pantalla", vals(fila(e, "tipo")).Contains("efg") == ofrece);
                if (ofrece)
                {
                    t.PnHacer(9, "n=9\r\nprobar=1\r\nmodo=30\r\nfg=1\r\ntipo=efg\r\nefglat=1\r\nrt=n\r\n");
                    e = lee();
                    Dictionary<string, object> lat = fila(e, "efglat");
                    mira("Nido FG: multiplicador, baja latencia y RT a la vez",
                         vals(fila(e, "efgmul")) == "2,3,4" && vals(lat) == "0,1" && Convert.ToInt32(lat["sel"]) == 1 && fila(e, "rtq") != null);
                }
                t.PnHacer(3, "n=3\r\nfsrmul=3\r\n");
                e = lee();
                mira("orden sin imagen: no se aplica y lo dice (" + (e != null ? e["res"] : null) + ")", e != null && Convert.ToInt64(e["n"]) == 3 && ((string)e["res"]).StartsWith("espera", StringComparison.Ordinal) && Convert.ToString(e["puede"]) == "espera");
                // (13-12-2026) el boton PS sin la PS5 conectada: no se manda y lo dice; el estado lleva la lista de botones (vacia: sin conexion)
                t.PnHacer(5, "n=5\r\nboton=ps5_centro\r\n");
                e = lee();
                mira("boton PS sin la PS5 conectada: " + (e != null ? e["res"] : null), e != null && ((string)e["res"]).StartsWith("no:", StringComparison.Ordinal) && e["botones"] is System.Collections.ArrayList && ((System.Collections.ArrayList)e["botones"]).Count == 0);
                // el menu de esta app abierta desde Playnido (CE_MENU_PLAYNIDO=1): no sale; Ctrl+O lo pide a Playnido, el boton central no
                string antes = Environment.GetEnvironmentVariable("CE_MENU_PLAYNIDO");
                try
                {
                    Environment.SetEnvironmentVariable("CE_MENU_PLAYNIDO", "1");
                    try { File.Delete(PnPideArchivo); } catch { }
                    t.AjustesPedir("boton central");
                    mira("con Playnido, el boton central no abre este menu ni lo pide (pad.exe ya abre el menu rapido)", !t.ajustesAbierto && !File.Exists(PnPideArchivo));
                    t.AjustesPedir("Ctrl+O");
                    string pide = File.Exists(PnPideArchivo) ? File.ReadAllText(PnPideArchivo, Encoding.UTF8) : "";
                    mira("con Playnido, Ctrl+O no abre este menu: lo pide a Playnido (" + pide.Replace("\r\n", " ").Trim() + ")", !t.ajustesAbierto && pide.Contains("desde=Ctrl+O"));
                    t.PnEstado(6, "ok", true); e = lee();
                    mira("el estado dice que el menu es el de Playnido", e != null && e.ContainsKey("menuPlaynido") && (bool)e["menuPlaynido"]);
                }
                finally { Environment.SetEnvironmentVariable("CE_MENU_PLAYNIDO", antes); try { File.Delete(PnPideArchivo); } catch { } }
            }
            catch (Exception ex) { mal++; sb.Append("  MAL   excepcion: " + ex + "\r\n"); }
            finally { try { RemotePlay.Poner(""); } catch { } }
            sb.Insert(0, "--test-playnido: " + (mal == 0 ? "todo bien" : mal + " MAL") + "\r\n");
            try { File.WriteAllText(informe, sb.ToString(), new UTF8Encoding(false)); } catch { }
            return mal;
        }

        static string PnJ(string s)
        {
            if (s == null) return "null";
            StringBuilder b = new StringBuilder(s.Length + 2);
            b.Append('"');
            foreach (char c in s)
            {
                if (c == '"' || c == '\\') b.Append('\\').Append(c);
                else if (c < 0x20) b.Append("\\u").Append(((int)c).ToString("x4", CultureInfo.InvariantCulture));
                else b.Append(c);
            }
            return b.Append('"').ToString();
        }
    }
}
