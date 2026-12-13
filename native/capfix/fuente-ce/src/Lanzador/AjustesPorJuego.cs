// AjustesPorJuego.cs - (Playnido, 12-12-2026) ajustes del menu que cada juego recuerda por su cuenta. C# 5
//
// El usuario: «He activado el enhanced aliasing en Bloodborne y no sé por qué, por activarlo en Bloodborne, se ha activado también en GTA 6».
// Enhanced Aliasing (games\antidientes.txt), De-Vignette (games\mando_ps5.txt), el modelo / la calidad de DLSS (games\dlss_model_choice.txt),
// el multiplicador de FSR 3 FG / VFG (games\fsr_mult.txt) y la calidad de XeSS FG / VFG (games\xefg_perfil.txt) eran UN valor para toda la
// app, aunque el menu los enseña con el nombre del juego arriba, al lado de los que si son suyos (captura, modo, escalador, generacion).
//
// Ahora van en el perfil del juego (games\profiles.txt, columna 11: «x:dlss=K;sierra=3»; la 10 queda vacia si no hay tipo de generacion).
// Lo de ahora (ExtraJuego.Ahora) se cambia entero al entrar en otro juego, en los mismos sitios que el resto del perfil:
//  - Enhanced Aliasing y De-Vignette, sin elegir en ese juego: No. Un juego nuevo empieza sin ellos, no con los del juego de antes.
//  - Los otros tres, sin elegir en ese juego: lo que habia para toda la app (sus archivos de antes, que ya no se escriben). Un juego nuevo
//    empieza con los de ahora, como la captura o el tipo de generacion.
//  - Sin saber que juego es (curGame null): lo elegido no va a ningun perfil; se queda en games\sin_juego.txt, para lo que nunca se reconoce.
//  - Con el juego en duda: SegAparta (SeguimientoApp.cs), como el resto: se guarda solo si la imagen confirma que era el.
//
// Este archivo no es de ConsoleEnhancer: lo copia scripts\lanzador-playnido.ps1 a fuente-ce; quien lo llama esta en parches.txt.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Threading;

namespace ConsoleEnhancer
{
    partial class GameProfile
    {
        public string Extra = "";   // "dlss=K;sierra=3" (ExtraJuego.Normaliza: en orden y sin lo que es de serie)
        public void ParseExtra(string s)
        {
            s = (s ?? "").Trim();
            Extra = s.StartsWith("x:", StringComparison.Ordinal) ? ExtraJuego.Normaliza(s.Substring(2)) : "";   // (sin «x:», el puente de la 2.0: se ignora)
        }
        // Las columnas 10 y 11 de profiles.txt, con su «|» delante ("" = ninguna)
        public string ColumnasFinales { get { return Extra.Length > 0 ? "|" + PickText + "|x:" + Extra : PickText.Length > 0 ? "|" + PickText : ""; } }
    }

    static class ExtraJuego
    {
        static readonly string[] Claves = { "devig", "dlss", "fsrmul", "sierra", "xeperf" };
        static readonly object cerrojo = new object();
        static string ahora;   // null = sin leer

        static bool Vale(string k, string v)
        {
            switch (k)
            {
                case "devig": return v == "1";                                             // ("0" = de serie: no se escribe)
                case "sierra": return v.Length == 1 && v[0] >= '1' && v[0] <= '4';
                case "dlss": return v == "auto" || Array.IndexOf(Config.DlssPicks, v) >= 0;
                case "fsrmul": return v == "2" || v == "3" || v == "4";
                case "xeperf": return v == "0" || v == "1";
                default: return false;
            }
        }

        public static string De(string extra, string clave)
        {
            foreach (string t in (extra ?? "").Split(';'))
            {
                int i = t.IndexOf('=');
                if (i > 0 && t.Substring(0, i).Trim() == clave) return t.Substring(i + 1).Trim();
            }
            return null;
        }

        public static string Normaliza(string extra)
        {
            StringBuilder sb = new StringBuilder();
            foreach (string k in Claves)
            {
                string v = De(extra, k);
                if (v != null && Vale(k, v)) sb.Append(sb.Length > 0 ? ";" : "").Append(k).Append('=').Append(v);
            }
            return sb.ToString();
        }

        public static string Con(string extra, string clave, string valor)
        {
            StringBuilder sb = new StringBuilder();
            foreach (string k in Claves)
            {
                string v = k == clave ? valor : De(extra, k);
                if (v != null) sb.Append(k).Append('=').Append(v).Append(';');
            }
            return Normaliza(sb.ToString());
        }

        // Con lo que empieza un juego nuevo o sin reconocer viniendo de otro: lo corregido en el de antes (bordes, esquinas) era solo suyo
        public static string DePartida(string extra) { return Con(Con(extra, "sierra", null), "devig", null); }

        static string SinJuegoFile { get { return Path.Combine(GameProfiles.Carpeta, "sin_juego.txt"); } }

        // Lo del juego de ahora. Al abrir, hasta que se ponga el perfil de uno, lo elegido sin saber que juego era
        public static string Ahora
        {
            get
            {
                string a = ahora;
                if (a != null) return a;
                GameProfiles.Asegura();   // (la primera vez, el paso de lo de toda la app a cada juego: escribe sin_juego.txt)
                lock (cerrojo)
                {
                    if (ahora == null)
                    {
                        string t = null;
                        try { if (File.Exists(SinJuegoFile)) t = File.ReadAllText(SinJuegoFile).Trim(); } catch { }
                        ahora = Normaliza(t);
                    }
                    return ahora;
                }
            }
        }
        public static void PonAhora(string extra) { lock (cerrojo) ahora = Normaliza(extra); }
        public static string Valor(string clave) { return De(Ahora, clave); }
        public static void Cambia(string clave, string valor) { string a = Ahora; lock (cerrojo) ahora = Con(ahora ?? a, clave, valor); }
        internal static void OlvidaPrueba() { lock (cerrojo) ahora = null; }

        // (SaveCurProfile sin juego) para lo que nunca se reconoce: la proxima vez, igual; a ningun perfil
        public static void GuardaSinJuego()
        {
            string a = Ahora;
            try { Directory.CreateDirectory(Path.GetDirectoryName(SinJuegoFile)); Guardado.Escribir(SinJuegoFile, a); }
            catch (Exception ex) { Log.Error("Guardando los ajustes sin juego", ex); }
        }

        // Para el registro (GameProfile.Summary)
        public static string Resumen(string extra)
        {
            StringBuilder sb = new StringBuilder();
            string v;
            if ((v = De(extra, "sierra")) != null) sb.Append(", Enhanced Aliasing ").Append(v);
            if (De(extra, "devig") != null) sb.Append(", De-Vignette");
            if ((v = De(extra, "dlss")) != null) sb.Append(", DLSS ").Append(v);
            if ((v = De(extra, "fsrmul")) != null) sb.Append(", multiplicador x").Append(v);
            if ((v = De(extra, "xeperf")) != null) sb.Append(v == "1" ? ", generacion en Rendimiento" : ", generacion en Calidad");
            return sb.ToString();
        }
    }

    // ---------------------------------------------------------------- de toda la app a cada juego, una vez
    static partial class GameProfiles
    {
        internal static void Asegura() { lock (sync) Load(); }

        sealed class CambioLog { public string Juego; public int Valor; }

        // Lo que dice el registro de una opcion: en que juego se eligio cada vez. null si no se sabe cual era (sin reconocer o en duda)
        static void LeeRegistro(string carpeta, List<CambioLog> sierra, List<CambioLog> devig, out int sierraAntes)
        {
            sierraAntes = -1;   // lo que iba al motor antes del primer cambio visto (-1 = no sale)
            string juego = null; bool duda = false;
            foreach (string n in new[] { "consoleenhancer.log.old", "consoleenhancer.log" })
            {
                string f = Path.Combine(carpeta, n);
                if (!File.Exists(f)) continue;
                using (FileStream fs = new FileStream(f, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                using (StreamReader sr = new StreamReader(fs, Encoding.UTF8))
                {
                    string l;
                    while ((l = sr.ReadLine()) != null)
                    {
                        if (l.Length < 26 || l[4] != '-') continue;
                        string m = l.Substring(23).TrimStart();
                        if (sierra.Count == 0)
                        {
                            int i = m.IndexOf(" sierra=", StringComparison.Ordinal);
                            if (i >= 0 && i + 8 < m.Length && char.IsDigit(m[i + 8])) sierraAntes = Math.Max(sierraAntes, m[i + 8] - '0');   // (en el menu de la consola siempre va 0)
                        }
                        string q = Entre(m, "Juego: \"", "\" -> sus ajustes") ?? Entre(m, "Juego nuevo: \"", "\"") ?? Entre(m, "Ajustes de \"", "\" guardados");
                        if (q == null && m.StartsWith("Consola ", StringComparison.Ordinal))
                        {
                            int i = m.IndexOf("los ajustes de toda la consola de partida, \"", StringComparison.Ordinal);
                            if (i >= 0) q = Entre(m.Substring(i), "los ajustes de toda la consola de partida, \"", "\"");
                            else if (m.Contains("ningun juego en marcha")) { juego = null; duda = false; }
                        }
                        if (q != null) { juego = q; duda = false; continue; }
                        if (m.StartsWith("Juego: (sin nombre)", StringComparison.Ordinal) || m.Contains("\" ya no es el juego en marcha")) { juego = null; duda = false; continue; }
                        if (m.StartsWith("Juego detectado: ", StringComparison.Ordinal)) { duda = !m.StartsWith("Juego detectado: otra vez", StringComparison.Ordinal); continue; }
                        if (m.StartsWith("Ajustes cambiados con \"", StringComparison.Ordinal)) { duda = true; continue; }
                        if (!m.EndsWith("(menu de ajustes)", StringComparison.Ordinal)) continue;
                        int v;
                        if (m.StartsWith("Enhanced Aliasing: apagado", StringComparison.Ordinal)) sierra.Add(new CambioLog { Juego = duda ? null : juego, Valor = 0 });
                        else if (m.StartsWith("Enhanced Aliasing: nivel ", StringComparison.Ordinal) && int.TryParse(m.Substring(25, 1), out v)) sierra.Add(new CambioLog { Juego = duda ? null : juego, Valor = v });
                        else if (m.StartsWith("De-Vignette: ", StringComparison.Ordinal)) devig.Add(new CambioLog { Juego = duda ? null : juego, Valor = m.StartsWith("De-Vignette: encendido", StringComparison.Ordinal) ? 1 : 0 });
                    }
                }
            }
        }
        static string Entre(string m, string a, string b)
        {
            if (!m.StartsWith(a, StringComparison.Ordinal)) return null;
            int i = m.IndexOf(b, a.Length, StringComparison.Ordinal);
            return i > a.Length ? m.Substring(a.Length, i - a.Length) : null;
        }

        // Lo que le toca a los juegos en los que no se eligio nada: lo que habia antes de que se encendiera en otro. -1 = no se puede saber
        static int BaseDe(List<CambioLog> c, int valorAhora, int antes)
        {
            if (valorAhora == 0) return 0;
            if (c.Count == 0 || c[c.Count - 1].Valor != valorAhora) return -1;   // (encendido antes de lo que guarda el registro)
            int i = c.Count - 1;
            for (; i >= 0 && c[i].Valor > 0; i--) if (c[i].Juego == null) return -1;   // (encendido sin saber en cual: quitarlo del resto podria quitarselo a el)
            if (i >= 0) return 0;
            return antes;   // (el primer cambio visto ya lo enciende: lo que iba al motor hasta entonces)
        }

        static void MigraExtras()
        {
            string marca = Path.Combine(Dir, "ajustes_por_juego.txt");
            try
            {
                if (cargaFallida || File.Exists(marca)) return;
                int sierraToda = 0; bool devigToda = false;
                string f = Path.Combine(Dir, "antidientes.txt");
                if (File.Exists(f)) { string v = File.ReadAllText(f).Trim(); if (v.Length == 1 && v[0] >= '0' && v[0] <= '4') sierraToda = v[0] - '0'; }
                f = Path.Combine(Dir, "mando_ps5.txt");
                if (File.Exists(f)) foreach (string l in File.ReadAllLines(f)) if (l.Trim() == "de_vignette=1") devigToda = true;
                List<CambioLog> sierra = new List<CambioLog>(), devig = new List<CambioLog>();
                int antes = -1;
                try { LeeRegistro(Path.Combine(Path.GetDirectoryName(Dir), "logs"), sierra, devig, out antes); }
                catch (Exception ex) { sierra.Clear(); devig.Clear(); antes = -1; Log.Error("Ajustes por juego: leyendo el registro", ex); }
                StringBuilder sb = new StringBuilder();
                string sin = "";
                sin = Reparte("sierra", "Enhanced Aliasing", sierra, sierraToda, BaseDe(sierra, sierraToda, antes), sin, sb);
                sin = Reparte("devig", "De-Vignette", devig, devigToda ? 1 : 0, BaseDe(devig, devigToda ? 1 : 0, -1), sin, sb);
                bool algo = false;
                foreach (GameProfile p in list) if (p.Extra.Length > 0) algo = true;
                if (algo) SaveAll();
                if (sin.Length > 0) Guardado.Escribir(Path.Combine(Dir, "sin_juego.txt"), sin);
                Directory.CreateDirectory(Dir);
                Guardado.Escribir(marca, "Enhanced Aliasing y De-Vignette ya son de cada juego (games\\profiles.txt): " + sb);
                Log.Write("Ajustes por juego: Enhanced Aliasing y De-Vignette dejan de valer para todos:" + sb);
            }
            catch (Exception ex) { Log.Error("Ajustes por juego: pasando los de toda la app", ex); }
        }

        static string Reparte(string clave, string nombre, List<CambioLog> cambios, int toda, int resto, string sin, StringBuilder sb)
        {
            Dictionary<GameProfile, int> suyo = new Dictionary<GameProfile, int>();
            // (con un registro que no cuadra con lo guardado no se toca nada: falta algun cambio)
            if (cambios.Count > 0 && cambios[cambios.Count - 1].Valor == toda)
                foreach (CambioLog c in cambios)
                {
                    GameProfile p = c.Juego != null ? Find(c.Juego) : null;
                    if (p != null) suyo[p] = c.Valor;
                }
            int demas = resto >= 0 ? resto : toda;   // (sin saberlo, se quedan como estaban: no se borra lo elegido)
            sb.Append(" ").Append(nombre).Append(":");
            foreach (GameProfile p in list)
            {
                int v;
                bool es = suyo.TryGetValue(p, out v);
                if (!es) v = demas;
                if (De0(p.Extra, clave)) p.Extra = ExtraJuego.Con(p.Extra, clave, v.ToString(CultureInfo.InvariantCulture));
                if (es) sb.Append(" \"").Append(p.Name).Append("\" ").Append(v).Append(" (elegido en el),");
            }
            sb.Append(suyo.Count > 0 ? " el resto " : " todos ").Append(demas).Append(resto >= 0 ? "." : " (no se sabe en cual se eligio: como estaban).");
            return ExtraJuego.Con(sin, clave, demas.ToString(CultureInfo.InvariantCulture));
        }
        static bool De0(string extra, string clave) { return ExtraJuego.De(extra, clave) == null; }
    }

    // ---------------------------------------------------------------- --test-porjuego=<informe> (con --datos=<carpeta de prueba>)
    partial class TrayApp
    {
        void PonSolo(string id, string valor)
        {
            if (id == "de_vignette") return;   // (13-12-2026: De-Vignette quitado; lo guardado en un juego ya no se pone)
            // como el menu: la fila de ahora, cambiada, y «Aplicar» (AjustesAplicar / AjPonerEstado)
            Dictionary<string, string> e = new Dictionary<string, string>();
            HashSet<string> cam = new HashSet<string> { id };
            FilaAjuste f = id == "sierra" ? SierraFila() : id == "de_vignette" ? DvFilas()[0] : id == "xeperf" ? XeFgPerfilFila() : FsrMulFila();
            f.Visible = f.Activa = true;
            f.Sel = f.Vals.IndexOf(valor);
            ajFilas = new List<FilaAjuste> { f };
            e[id] = valor;
            if (id == "sierra") SierraSoloEsto(e, cam);
            else if (id == "xeperf") XeFgPerfilSoloEsto(e, cam);
            else if (id == "de_vignette") DvSoloEsto(cam);
            else { FsrMulAplicar(e); SaveCurProfile(); }
            Thread.Sleep(400);   // (lo guarda un hilo del pool)
        }

        internal static int PruebaPorJuego(string informe)
        {
            if (PruebaSeguimientoJuego.DatosDeVerdad()) return -1;   // (nunca con los ajustes del usuario)
            StringBuilder sb = new StringBuilder();
            int mal = 0;
            Action<string, bool> mira = delegate(string t, bool ok) { if (!ok) mal++; sb.Append(ok ? "  bien  " : "  MAL   ").Append(t).Append("\r\n"); };
            string dir = Path.Combine(Paths.Datos, "porjuego_prueba"), g = Path.Combine(dir, "games"), logs = Path.Combine(dir, "logs");
            const string BB = "PS5: Bloodborne", GTA = "PS5: Grand Theft Auto VI";
            const string P0 = "Consola|1920x1080|3|1|0|1|60|1|1\r\n" + BB + "|1920x1080|3|1|0|1|60|1|1|,smooth\r\n" + GTA + "|1920x1080|3|1|0|1|60|1|1|smooth,vfg\r\n";
            Func<string, string> linea = delegate(string n) { foreach (string l in File.ReadAllLines(Path.Combine(g, "profiles.txt"))) if (l.StartsWith(n + "|", StringComparison.Ordinal)) return l; return ""; };
            Action<string, string, string> prepara = delegate(string perfiles, string toda, string registro)
            {
                if (Directory.Exists(dir)) Directory.Delete(dir, true);
                Directory.CreateDirectory(g); Directory.CreateDirectory(logs);
                File.WriteAllText(Path.Combine(g, "profiles.txt"), perfiles, new UTF8Encoding(false));
                if (toda != null) File.WriteAllText(Path.Combine(g, "antidientes.txt"), toda);
                if (registro != null) File.WriteAllText(Path.Combine(logs, "consoleenhancer.log"), registro, new UTF8Encoding(false));
                GameProfiles.CarpetaDePrueba(g);
                ExtraJuego.PonAhora("");
            };
            try
            {
                Consolas.Reiniciar("ps5");
                // ---- 1. elegido en un juego, a otro y vuelta
                prepara(P0, null, null);
                TrayApp t = new TrayApp(new Config(), true);
                // (lo que habia para todos: lo que se ve en un juego en el que no se ha elegido nada)
                int multAntes = Config.FsrMult, perfAntes = t.cfg.XeFgPerfil; string dlssAntes = Config.DlssPick;
                string mult = multAntes == 4 ? "3" : "4", perf = perfAntes == 1 ? "0" : "1", dlss = dlssAntes == "K" ? "J" : "K";
                string deGta = "|x:devig=1;dlss=" + dlss + ";fsrmul=" + mult + ";xeperf=" + perf;
                Func<bool> bbBien = delegate { return t.curGame == BB && t.cfg.Sierra == 3 && !DeVignette.On && Config.FsrMult == multAntes && t.cfg.XeFgPerfil == perfAntes && Config.DlssPick == dlssAntes; };
                Func<bool> gtaBien = delegate { return t.curGame == GTA && t.cfg.Sierra == 0 && DeVignette.On && Config.FsrMult == mult[0] - '0' && t.cfg.XeFgPerfil == perf[0] - '0' && Config.DlssPick == dlss; };
                t.EnterGame(BB);
                t.PonSolo("sierra", "3");
                mira("Enhanced Aliasing en Bloodborne: al motor" + t.cfg.SierraLiveArgs() + "; su perfil: " + linea(BB), t.cfg.Sierra == 3 && linea(BB).EndsWith("|,smooth|x:sierra=3", StringComparison.Ordinal));
                t.EnterGame(GTA);
                mira("en GTA VI:" + t.cfg.SierraLiveArgs() + "; su perfil: " + linea(GTA), t.curGame == GTA && t.cfg.Sierra == 0 && linea(GTA).EndsWith("|smooth,vfg", StringComparison.Ordinal));
                t.PonSolo("de_vignette", "1"); t.PonSolo("fsrmul", mult); t.PonSolo("xeperf", perf); Config.DlssPick = dlss; t.SaveCurProfile();
                mira("en GTA VI, De-Vignette, multiplicador, calidad y modelo de DLSS: " + linea(GTA), gtaBien() && linea(GTA).EndsWith(deGta, StringComparison.Ordinal));
                t.EnterGame(BB);
                mira("vuelta a Bloodborne: lo suyo, y en el resto lo que habia para todos (x" + Config.FsrMult + ", calidad " + t.cfg.XeFgPerfil + ", DLSS \"" + Config.DlssPick + "\")", bbBien());
                // ---- 2. cerrar y abrir
                GameProfiles.CarpetaDePrueba(g); ExtraJuego.PonAhora("");
                t = new TrayApp(new Config(), true);
                t.EnterGame(GTA);
                mira("cerrar y abrir, GTA VI: lo suyo", gtaBien());
                t.EnterGame(BB);
                mira("cerrar y abrir, Bloodborne: lo suyo", bbBien());
                // ---- 3. un juego sin reconocer
                string antesBB = linea(BB), antesGTA = linea(GTA);
                t.enterSure = false;
                t.EnterGame("PS5: Astro Bxt");
                mira("a un juego sin reconocer: ninguno en marcha y Enhanced Aliasing en No", t.curGame == null && t.cfg.Sierra == 0);
                t.PonSolo("sierra", "1");
                mira("elegido sin saber que juego es: va (" + t.cfg.Sierra + ") y no se guarda en Bloodborne ni en GTA VI", t.cfg.Sierra == 1 && linea(BB) == antesBB && linea(GTA) == antesGTA);
                t.EnterGame(BB);
                mira("reconocido Bloodborne: lo suyo (" + t.cfg.Sierra + ")", t.cfg.Sierra == 3 && linea(BB) == antesBB);
                // ---- 4. en duda: se aparta, y si era otro se descarta
                t.seguimiento.Fijar(BB, 1, DateTime.Now);
                Poner(t.seguimiento, EstadoJuego.Dudoso);
                bool dudoso = t.JuegoDudoso(BB);
                t.PonSolo("sierra", "0");
                mira("con Bloodborne en duda: apartado, su perfil sigue igual", dudoso && linea(BB) == antesBB);
                t.EnterGame(GTA);
                mira("era GTA VI: lo apartado se descarta y GTA VI va con lo suyo", linea(BB) == antesBB && linea(GTA) == antesGTA && gtaBien());
                // ---- 5. un juego nuevo
                t.EnterGame(BB);
                t.enterSure = true; t.enterConfirmed = true;
                t.EnterGame("PS5: Returnal");
                mira("un juego nuevo viniendo de Bloodborne empieza sin Enhanced Aliasing: " + linea("PS5: Returnal"), t.curGame == "PS5: Returnal" && t.cfg.Sierra == 0 && linea("PS5: Returnal").Length > 0 && !linea("PS5: Returnal").Contains("sierra"));
                // ---- 6. lo de antes (un valor para todos)
                const string L = "2026-12-12 03:57:46.979  Juego: \"" + BB + "\" -> sus ajustes: 1080p\r\n2026-12-12 03:59:42.094  Enhanced Aliasing: nivel 3 (menu de ajustes)\r\n";
                prepara(P0, "3", "2026-12-12 03:57:00.000  Motor propio: fg=0 sierra=0\r\n" + L);
                GameProfiles.Asegura();
                mira("antes en 3, encendido en Bloodborne segun el registro: se queda solo en el", linea(BB).EndsWith("x:sierra=3", StringComparison.Ordinal) && !linea(GTA).Contains("sierra") && !linea("Consola").Contains("sierra"));
                prepara(P0, "0", L + "2026-12-12 12:59:40.059  Juego: \"" + GTA + "\" -> sus ajustes: 1440p\r\n2026-12-12 13:02:29.949  Enhanced Aliasing: apagado (menu de ajustes)\r\n");
                GameProfiles.Asegura();
                mira("apagado despues en GTA VI: vuelve a Bloodborne, GTA VI sigue sin el", linea(BB).EndsWith("x:sierra=3", StringComparison.Ordinal) && !linea(GTA).Contains("sierra"));
                prepara(P0, "3", null);
                GameProfiles.Asegura();
                mira("antes en 3 y sin registro: no se sabe en cual, todos como estaban", linea(BB).EndsWith("x:sierra=3", StringComparison.Ordinal) && linea(GTA).EndsWith("x:sierra=3", StringComparison.Ordinal));
                prepara(P0, "3", "2026-12-12 03:57:46.979  Juego: \"" + BB + "\" -> sus ajustes: 1080p\r\n2026-12-12 03:58:00.000  Juego detectado: \"" + BB + "\" -> sin confirmar (Negro)\r\n" +
                                 "2026-12-12 03:59:42.094  Enhanced Aliasing: nivel 3 (menu de ajustes)\r\n");
                GameProfiles.Asegura();
                mira("encendido con el juego en duda: todos como estaban", linea(GTA).EndsWith("x:sierra=3", StringComparison.Ordinal));
                prepara(P0 + "PS5: Vieja|1920x1080|3|1|0|1|60|1|1|smooth,|puente:1\r\n", null, null);
                mira("una columna 11 de la 2.0 (el puente) se ignora", GameProfiles.Find("PS5: Vieja").Extra == "" && GameProfiles.Find("PS5: Vieja").Pick60 == "smooth");
            }
            catch (Exception ex) { mira("excepcion: " + ex, false); }
            finally { GameProfiles.CarpetaDePrueba(null); ExtraJuego.OlvidaPrueba(); }
            sb.Insert(0, "--test-porjuego: " + (mal == 0 ? "todo bien" : mal + " MAL") + "\r\n");
            File.WriteAllText(informe, sb.ToString(), Encoding.UTF8);
            return mal;
        }
    }
}
