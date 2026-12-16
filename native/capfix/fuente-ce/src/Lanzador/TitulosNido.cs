using System;
using System.IO;
using System.Collections.Generic;
using System.Text;
using System.Text.RegularExpressions;

namespace ConsoleEnhancer
{
    // Se aplica al OCR nuevo, nunca al nombre que haya escrito el jugador.
    // Se conserva una lectura desconocida o ambigua, sin fusionar perfiles.
    static class TitulosNido
    {
        sealed class Titulo { internal string Texto, Clave, Serie; }
        static readonly Dictionary<string,List<Titulo>> indice = new Dictionary<string,List<Titulo>>();
        static readonly Regex serie = new Regex(@"\d+|\b(?:[ivx]{1,6}|xl|lx)\b",RegexOptions.CultureInvariant);
        static readonly Regex marca = new Regex(@"^(?:[vytmwfrñ]|vy|vv|ty|ry|tm|jy|jt|tbf|tt|jbf|tv|rn)$",RegexOptions.CultureInvariant);
        static Titulo Leer(string texto)
        {
            string normal = DetectorMenu.Normal(texto);
            var clave = new StringBuilder();
            foreach(char c in normal) if(char.IsLetterOrDigit(c)) clave.Append(c);
            var n = new StringBuilder();
            foreach(Match m in serie.Matches(normal)) n.Append(m.Value).Append('/');
            return new Titulo {Texto=texto,Clave=clave.ToString(),Serie=n.ToString()};
        }
        static TitulosNido()
        {
            var archivo=typeof(TitulosNido).Assembly.GetManifestResourceStream("TitulosNido.txt");
            if (archivo==null) return;
            using (var r=new StreamReader(archivo, Encoding.UTF8))
            {
                string linea;
                while((linea=r.ReadLine())!=null)
                {
                    var t=Leer(linea);
                    if (t.Clave.Length<8) continue;
                    string grupo=t.Clave.Substring(0,2);
                    List<Titulo> lista;
                    if(!indice.TryGetValue(grupo,out lista)) indice[grupo]=lista=new List<Titulo>();
                    lista.Add(t);
                }
            }
        }

        // Una o dos sustituciones interiores, una letra perdida, o ruido del
        // símbolo de marca. El sufijo real de una edición no se elimina.
        static int Coste(string x,string y)
        {
            int m=Math.Min(x.Length,y.Length);
            if(Math.Abs(x.Length-y.Length)>3) return 99;
            int i=0;
            while(i<m && x[i]==y[i]) i++;
            if(i==m)
            {
                if(x.Length==y.Length) return 0;
                if(x.Length>m) return marca.IsMatch(x.Substring(m)) ? 1 : 99;
                return y.Length==m+1 && m>=10 ? 2 : 99;
            }
            int cola=0;
            while(cola<m-i && x[x.Length-1-cola]==y[y.Length-1-cola]) cola++;
            int ancho=Math.Max(x.Length,y.Length)-i-cola;
            if(ancho==1 && i>=3 && cola>=2 && m>=9) return 1;
            if(ancho==2 && m>=10 && cola>=4 && i>=2 && x.Length==y.Length) return 2;
            if(i>=6 && x.Length-i>=3 && x.Length<y.Length && y.IndexOf(x.Substring(i),i,StringComparison.Ordinal)>=i) return 3;
            return 99;
        }

        internal static string Corregir(string nombre)
        {
            if(string.IsNullOrEmpty(nombre) || nombre.Length<8 || nombre.Length>96) return nombre;
            var t=Leer(nombre);
            List<Titulo> l;
            if(t.Clave.Length<8 || !indice.TryGetValue(t.Clave.Substring(0,2),out l)) return nombre;
            int coste=99;
            string mejor=null;
            foreach(var x in l)
            {
                if(x.Clave==t.Clave) return nombre;
                if(x.Serie!=t.Serie) continue;
                int c=Coste(t.Clave,x.Clave);
                if(c>=99) continue;
                if(c<coste) { coste=c; mejor=x.Texto; }
                else if(c==coste) mejor=null;
            }
            return mejor ?? nombre;
        }

        internal static bool EsInterfaz(string n)
        {
            switch(n)
            {
                case "abrir": case "open": case "estado": case "estado onli": case "estado online":
                case "estado en linea": case "online status": case "conectado": case "aparecer desconectado":
                case "aparecer sin conexion": case "appear offline": case "ver perfil": case "view profile":
                case "anadir amigo": case "add friend": case "cambiar de usuario": case "switch user":
                case "gestionar juego": case "manage game": case "opciones del juego": case "todos los programas":
                case "all software": case "programas virtuales": case "tarjetas de juego virtuales":
                case "virtual game cards": case "nintendo eshop": case "configuracion de la consola":
                case "nintendo switch online": case "system settings": case "menu home":
                case "quick resume": case "mis juegos y aplicaciones": case "my games & apps":
                case "grupo y chats": case "instalar todo": case "install all": case "fin de ano":
                    return true;
            }
            return false;
        }
    }
}
