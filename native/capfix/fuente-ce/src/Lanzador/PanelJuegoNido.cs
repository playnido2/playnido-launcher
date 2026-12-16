using System;

namespace ConsoleEnhancer
{
    // Lista de pausa / ajustes del juego. Trabaja sobre los mismos 640x360 BGRA
    // de HomeLabel, sin otro volcado de la GPU ni lecturas del OCR de Windows.
    // Una columna de texto sola (objetivos, chat) no basta. Se busca también
    // una banda o un marco que destaque frente a las dos filas adyacentes.
    sealed class PanelJuegoNido
    {
        const int W = 640, H = 360, Ventanas = (W-128)/16+1;
        // Columnas solapadas de 128 puntos, cada 16. Se reutilizan por captura.
        struct Fila { public int y, inicio, fin, alto; public bool glifos; }
        readonly Fila[] filas = new Fila[48];
        readonly byte[] bordes = new byte[Ventanas * H];
        readonly ushort[] primero = new ushort[Ventanas * H], ultimo = new ushort[Ventanas * H];

        void Borde(int i, int x)
        {
            if (bordes[i]++ == 0) primero[i] = (ushort)x;
            ultimo[i] = (ushort)x;
        }

        // Al cambiar el foco, el color del relleno puede ser más claro o más
        // oscuro. Dos franjas dentro de la fila evitan depender de los glifos.
        static bool Seleccion(byte[] px, int paso, int x, int y, int dy)
        {
            if (y - dy * 3 / 2 < 0 || y + dy * 3 / 2 >= H) return false;
            int arriba = (y - dy / 4) * paso, abajo = (y + dy / 4) * paso;
            int salto = dy * paso;
            int buenas = 0;
            for (int a=x+2; a<x+128; a+=4)
            {
                int i = arriba + a*4, j = abajo + a*4;
                // Los puntos de arriba y abajo de la misma banda deben tener
                // el mismo relleno. No confundir un subrayado o una barra de vida.
                if (Math.Abs(px[i+1] - px[j+1]) > 25) continue;
                int suma = 0;
                for (int k = 0; k < 3; k++)
                {
                    int d1 = px[i+k] - px[i+k-salto];
                    int d2 = px[j+k] - px[j+k+salto];
                    if (d1*d2 > 0) suma += Math.Min(Math.Abs(d1),Math.Abs(d2));
                }
                if (suma >= 96 && ++buenas >= 14) return true;
            }
            return false;
        }

        // Menús con un marco fino alrededor del elemento elegido. La línea
        // debe tener contraste a ambos lados y cubrir la mayor parte del ancho.
        static bool Linea(byte[] px, int paso, int x, int centro, int radio)
        {
            for (int y=Math.Max(3,centro-radio);y<=Math.Min(H-4,centro+radio);y++)
            {
                int puntos=0;
                for (int a=x+2;a<x+128;a+=4)
                {
                    int i=y*paso+a*4;
                    int d1=px[i+1]-px[i+1-3*paso], d2=px[i+1]-px[i+1+3*paso];
                    if (d1*d2>0 && Math.Min(Math.Abs(d1),Math.Abs(d2))>=42) puntos++;
                    if (puntos>=20) return true;
                }
            }
            return false;
        }

        static bool Marco(byte[] px,int paso,int x,int y,int dy)
        {
            int r=Math.Max(3,dy/7);
            return Linea(px,paso,x,y-dy/2,r) && Linea(px,paso,x,y+dy/2,r)
                && !Linea(px,paso,x,y-3*dy/2,r) && !Linea(px,paso,x,y+3*dy/2,r);
        }

        bool Columna(byte[] px, int paso, int ventana)
        {
            int n=0, b=ventana*H;
            for (int y=24; y<335; y++)
            {
                if (bordes[b+y] < 5) continue;
                int a=y, izq=W, der=0, total=0, min=128, max=0;
                while (y<335 && bordes[b+y]>=4)
                {
                    izq=Math.Min(izq,primero[b+y]);
                    der=Math.Max(der,ultimo[b+y]);
                    min=Math.Min(min,(int)bordes[b+y]);
                    max=Math.Max(max,(int)bordes[b+y]);
                    total+=bordes[b+y];
                    y++;
                }
                int alto=y-a;
                if (alto < 3 || alto > 20 || der-izq<10 || total<22) continue;
                if (n==filas.Length) return false;
                filas[n++] = new Fila { y=(a+y-1)/2, inicio=izq, fin=der, alto=alto, glifos=max-min>=2 };
            }
            // Las pausas breves de tres opciones son habitualmente un diálogo
            // central. Exigir esa posición evita los grupos de mensajes del HUD.
            for (int a=0; a+2<n; a++)
            {
                int dy=(filas[a+2].y-filas[a].y+1)/2;
                if (dy<14 || dy>49 || filas[a+1].y>242 || filas[a+1].y<116) continue;
                int izq=W, der=0, centroMin=W*2, centroMax=0, corta=W, larga=0;
                // Ventanas, vallas y gradas también tienen columnas regulares.
                // En una letra cambia el número de trazos a distintas alturas.
                int letras=0;
                bool regular=true;
                for (int j=0; j<3; j++)
                {
                    Fila f=filas[a+j];
                    if (f.glifos) letras++;
                    if (Math.Abs(f.y-filas[a].y-dy*j)>3 || f.alto*4>dy*3) { regular=false; break; }
                    izq=Math.Min(izq,f.inicio);
                    der=Math.Max(der,f.inicio);
                    centroMin=Math.Min(centroMin,f.inicio+f.fin);
                    centroMax=Math.Max(centroMax,f.inicio+f.fin);
                    corta=Math.Min(corta,f.fin-f.inicio);
                    larga=Math.Max(larga,f.fin-f.inicio);
                }
                if (!regular || letras<2 || (der-izq>10 && centroMax-centroMin>20) || larga-corta<7) continue;
                for (int j=0; j<3; j++)
                    if (Seleccion(px,paso,ventana*16,filas[a+j].y,dy) ||
                        Marco(px,paso,ventana*16,filas[a+j].y,dy)) return true;
            }
            return false;
        }

        public bool Detecta(byte[] px, int paso)
        {
            if (px == null || paso < W*4 || paso > px.Length/H) return false;
            Array.Clear(bordes,0,bordes.Length);
            for (int y=24; y<335; y++)
            {
                int i=paso*y;
                int previo=(px[i]+2*px[i+1]+px[i+2]) >> 2;
                for (int x=1; x<W; x++)
                {
                    i+=4;
                    int l=(px[i]+2*px[i+1]+px[i+2]) >> 2;
                    int d=l-previo;
                    previo=l;
                    if (d>-29 && d<29) continue;
                    int v=x>>4;
                    int fin=Math.Min(Ventanas-1,v);
                    for (int j=Math.Max(0,v-7);j<=fin;j++) Borde(j*H+y,x);
                }
            }
            for (int i=0; i<Ventanas; i++) if (Columna(px,paso,i)) return true;
            return false;
        }
    }
}
