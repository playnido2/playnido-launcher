// EngineRtShaders.cs - 24-11-2026 (1.3.3, decima ronda, agente RTX). Enhanced RT (experimental): los sombreadores. C# 5
//
// Codigo propio, escrito desde cero para ConsoleEnhancer (GPL-3.0, LICENSE): nada copiado de otras aplicaciones ni de sombreadores ajenos.
// La captura de la consola no trae profundidad ni normales: se ESTIMAN de la propia imagen (relieve por luma: lo que es mas claro que su
// entorno sobresale, lo mas oscuro se hunde; las normales salen del gradiente de ese relieve). Sobre ese campo de alturas se trazan rayos en
// espacio de pantalla (marcha por pasos en varias direcciones, horizonte maximo de cada una): lo que tapa el rayo da la OCLUSION (sombras de
// contacto) y el color de lo que encuentra da la LUZ REBOTADA (iluminacion global de un rebote: lo claro de al lado aclara y tiñe, lo
// oscuro oscurece). Pocas muestras por imagen con ruido que cambia cada imagen y acumulacion temporal reproyectada con vectores de
// movimiento PROPIOS (busqueda por bloques en dos niveles sobre la luma reducida), con rechazo de lo destapado y recorte por la vecindad
// (sin estelas), y un filtro espacial que respeta los bordes. El HUD / texto se protege: lo que no se mueve mientras alrededor si (y los
// bordes muy fuertes) no se toca.
// Todos: cs_5_1 con la raiz comun (Shaders.RootSig: b0 = 16 constantes, t0..t7, u0..u1, s0 lineal con borde fijo).
namespace ConsoleEnhancer.Motor
{
    static class RtShaders
    {
        // 1. Captura (inColor, resolucion de entrada) -> resolucion de trabajo: color en luz lineal (rgb) + luma perceptual (a), y la luma sola
        // c0: ancho y alto de trabajo, factor (1-4) | c1: 1/ancho y 1/alto de la entrada
        public const string Prep = @"
cbuffer C : register(b0) { uint WW, WH, S, P0; float IFW, IFH, P1, P2; uint4 P3; uint4 P4; }
Texture2D<float4> Src : register(t0);
SamplerState L : register(s0);
RWTexture2D<float4> OutC : register(u0);
RWTexture2D<float> OutL : register(u1);
[numthreads(8, 8, 1)]
void main(uint3 id : SV_DispatchThreadID)
{
    if (id.x >= WW || id.y >= WH) return;
    float2 c = (float2(id.xy) + 0.5) * S;          // centro del bloque SxS en pixeles de la entrada
    float3 a;
    if (S <= 2) a = Src.SampleLevel(L, c * float2(IFW, IFH), 0).rgb;
    else
    {
        float o = S * 0.25;
        a = 0.25 * (Src.SampleLevel(L, (c + float2(-o, -o)) * float2(IFW, IFH), 0).rgb + Src.SampleLevel(L, (c + float2(o, -o)) * float2(IFW, IFH), 0).rgb +
                    Src.SampleLevel(L, (c + float2(-o, o)) * float2(IFW, IFH), 0).rgb + Src.SampleLevel(L, (c + float2(o, o)) * float2(IFW, IFH), 0).rgb);
    }
    float y = dot(a, float3(0.2126, 0.7152, 0.0722));
    OutC[id.xy] = float4(pow(max(a, 0), 2.2), y);
    OutL[id.xy] = y;
}";

        // 2. Luma de trabajo -> luma gruesa (1/4 por lado: media de 4x4 con 4 tomas bilineales) y (1.3.4) el color grueso (lineal + luma) para
        // la luz rebotada lejana y el reflejo (suave: 1/4 por lado ya es un desenfoque). c0: ancho y alto gruesos | c1: 1/ancho y 1/alto de trabajo
        public const string Down = @"
cbuffer C : register(b0) { uint CW, CH, P0, P1; float IW, IH, P2, P3; uint4 P4; uint4 P5; }
Texture2D<float> Src : register(t0);
Texture2D<float4> SrcC : register(t1);
SamplerState L : register(s0);
RWTexture2D<float> Out : register(u0);
RWTexture2D<float4> OutC : register(u1);
[numthreads(8, 8, 1)]
void main(uint3 id : SV_DispatchThreadID)
{
    if (id.x >= CW || id.y >= CH) return;
    float2 c = float2(id.xy) * 4.0 + 2.0;
    float2 i = float2(IW, IH);
    Out[id.xy] = 0.25 * (Src.SampleLevel(L, (c + float2(-1, -1)) * i, 0) + Src.SampleLevel(L, (c + float2(1, -1)) * i, 0) +
                         Src.SampleLevel(L, (c + float2(-1, 1)) * i, 0) + Src.SampleLevel(L, (c + float2(1, 1)) * i, 0));
    OutC[id.xy] = 0.25 * (SrcC.SampleLevel(L, (c + float2(-1, -1)) * i, 0) + SrcC.SampleLevel(L, (c + float2(1, -1)) * i, 0) +
                          SrcC.SampleLevel(L, (c + float2(-1, 1)) * i, 0) + SrcC.SampleLevel(L, (c + float2(1, 1)) * i, 0));
}";

        // 3. El relieve estimado: altura = luma (algo suavizada) - su media ancha (de la gruesa), en -1..1; y la fuerza del borde (para el
        // texto / HUD de mucho contraste); (1.3.4) en zw la direccion hacia lo mas claro a gran escala (de donde viene la luz, para las sombras con
        // direccion). c0: ancho y alto de trabajo | c1: 1/ancho, 1/alto gruesos, radio de la media (px gruesos), ganancia | c2: radio de la luz (px gruesos)
        public const string Height = @"
cbuffer C : register(b0) { uint WW, WH, P0, P1; float ICW, ICH, R, G; float RL, Suave, Sil, P7; uint4 P4; }
Texture2D<float> Lw : register(t0);
Texture2D<float> Lc : register(t1);
SamplerState L : register(s0);
RWTexture2D<float4> Out : register(u0);
float Ld(int2 p) { return Lw.Load(int3(clamp(p, int2(0, 0), int2(WW - 1, WH - 1)), 0)); }
// (1.3.13, rt_siluetas) cuanto es la toma q de la MISMA superficie que el punto de luma r: por encima de ~Sil de diferencia es otra cosa (cielo junto a
// un edificio, texto sobre el fondo) y no entra en la media: sin esto el relieve hacia una rampa a cada lado de la silueta = halo
float Misma(float q, float r) { float d = (q - r) / Sil; return exp(-d * d); }
[numthreads(8, 8, 1)]
void main(uint3 id : SV_DispatchThreadID)
{
    if (id.x >= WW || id.y >= WH) return;
    int2 p = int2(id.xy);
    float c = Ld(p), l = Ld(p + int2(-1, 0)), r = Ld(p + int2(1, 0)), u = Ld(p + int2(0, -1)), d = Ld(p + int2(0, 1));
    // (suavizado de radio ~2: el grano de las texturas -grava, hierba- no es relieve; si no, oscurece un poco TODO lo texturado)
    float sm = 0.25 * c + 0.125 * (l + r + u + d) + 0.0625 * (Ld(p + int2(-2, -2)) + Ld(p + int2(2, -2)) + Ld(p + int2(-2, 2)) + Ld(p + int2(2, 2)))
             + 0.0625 * (Ld(p + int2(-2, 0)) + Ld(p + int2(2, 0)) + Ld(p + int2(0, -2)) + Ld(p + int2(0, 2)));
    // The thirteen taps above sum to 1.25. A flat patch must have zero relief.
    sm *= 0.8;
    float2 uv = (float2(p) + 0.5) * 0.25 * float2(ICW, ICH);
    // (1.3.4) aun mas suave (hacia la luma gruesa, ~4x4 px): con la fuerza de ahora el grano fino daba un moteado sucio en suelos y chapas
    // (25-11: la gruesa sola aun dejaba la grava / piedras sueltas como manchas negras: se desenfoca otra vez, ~1,5 px gruesos = ~6 de trabajo;
    // quedan los relieves grandes -base de muros, bajo coches, matorrales- y no el grano de la textura)
    float2 icw = float2(ICW, ICH) * 1.5;
    float lcb;
    if (Sil > 0)
    {
        float acc = 0.2 * sm, ws = 0.2;
        [unroll] for (int i = 0; i < 5; i++)
        {
            float2 oc = i == 0 ? float2(0, 0) : i == 1 ? float2(icw.x, 0) : i == 2 ? float2(-icw.x, 0) : i == 3 ? float2(0, icw.y) : float2(0, -icw.y);
            float q = Lc.SampleLevel(L, uv + oc, 0), w = (i == 0 ? 0.36 : 0.16) * Misma(q, sm);
            acc += w * q; ws += w;
        }
        lcb = acc / ws;
    }
    else
        lcb = 0.36 * Lc.SampleLevel(L, uv, 0) + 0.16 * (Lc.SampleLevel(L, uv + float2(icw.x, 0), 0) + Lc.SampleLevel(L, uv - float2(icw.x, 0), 0) +
                                                        Lc.SampleLevel(L, uv + float2(0, icw.y), 0) + Lc.SampleLevel(L, uv - float2(0, icw.y), 0));
    sm = lerp(sm, lcb, Suave);
    float m = 0, wsum = 0;
    [unroll] for (int k = 0; k < 8; k++)
    {
        float a = k * 0.785398;
        float2 o = float2(cos(a), sin(a)) * R * float2(ICW, ICH);
        float q1 = Lc.SampleLevel(L, uv + o, 0), q2 = Lc.SampleLevel(L, uv + o * 0.5, 0);
        float w1 = Sil > 0 ? Misma(q1, sm) : 1, w2 = Sil > 0 ? Misma(q2, sm) : 1;
        m += w1 * q1 + w2 * q2;
        wsum += w1 + w2;
    }
    // (con siluetas: el peso 2 va a la luma de aqui; si casi nada de alrededor es la misma superficie, el relieve queda en 0)
    m = (m + 2 * (Sil > 0 ? sm : Lc.SampleLevel(L, uv, 0))) / (wsum + 2);
    // (compresion suave: los saltos muy grandes -siluetas contra el cielo, texto- no dan un relieve enorme que oscurezca su borde)
    float x = (sm - m) * G;
    // (29-11, rt_oscuro; 'en Bloodborne apenas se percibe') en lo oscuro la misma forma da una diferencia de luma pequena: relieve relativo a la
    // luma de alrededor (como el ojo: el contraste, no la diferencia), hasta P7 veces; lo claro (media >= 0,35) como antes
    if (P7 > 1) x *= clamp(0.35 / max(m, 0.02), 1.0, P7);
    float h = x / (1 + abs(x));
    float e = max(max(abs(c - l), abs(c - r)), max(abs(c - u), abs(c - d)));
    // de donde viene la luz: gradiente de la luma gruesa a dos escalas grandes (hacia lo mas claro)
    float2 ic = float2(ICW, ICH);
    float2 gl = 0;
    [unroll] for (int j = 1; j <= 2; j++)
    {
        float rr = RL * j;
        gl += float2(Lc.SampleLevel(L, uv + float2(rr, 0) * ic, 0) - Lc.SampleLevel(L, uv - float2(rr, 0) * ic, 0),
                     Lc.SampleLevel(L, uv + float2(0, rr) * ic, 0) - Lc.SampleLevel(L, uv - float2(0, rr) * ic, 0));
    }
    Out[id.xy] = float4(h, e, gl);
}";

        // 4. Vectores gruesos: un hilo = un bloque de 4x4 px gruesos (16x16 de trabajo). Busqueda completa +-5 alrededor de 0 y +-1 alrededor
        // del vector de la imagen anterior en este bloque y sus 4 vecinos (sigue los paneos rapidos que aceleran). Sale (dx, dy) en px gruesos
        // de ahora -> anterior, y el error. c0: ancho y alto gruesos, bloques x / y | c1: historia valida
        public const string MvCoarse = @"
cbuffer C : register(b0) { uint CW, CH, BW, BH; uint Valid, P0, P1, P2; uint4 P3; uint4 P4; }
Texture2D<float> Cur : register(t0);
Texture2D<float> Prev : register(t1);
Texture2D<float4> MvPrev : register(t2);
RWTexture2D<float4> Out : register(u0);
float Lp(Texture2D<float> t, int2 p) { return t.Load(int3(clamp(p, int2(0, 0), int2(CW - 1, CH - 1)), 0)); }
float Sad(int2 o, int2 v)
{
    float s = 0;
    [unroll] for (int y = 0; y < 4; y++) [unroll] for (int x = 0; x < 4; x++) s += abs(Lp(Cur, o + int2(x, y)) - Lp(Prev, o + int2(x, y) + v));
    return s;
}
[numthreads(8, 8, 1)]
void main(uint3 id : SV_DispatchThreadID)
{
    if (id.x >= BW || id.y >= BH) return;
    if (Valid == 0) { Out[id.xy] = float4(0, 0, 0, 0); return; }
    int2 o = int2(id.xy) * 4;
    float best = Sad(o, int2(0, 0)) - 0.02; int2 bv = int2(0, 0);   // (lo quieto, un poco preferido: HUD y fondos lisos)
    for (int y = -5; y <= 5; y++)
        for (int x = -5; x <= 5; x++)
        {
            float s = Sad(o, int2(x, y)) + 0.004 * (abs(x) + abs(y));
            if (s < best) { best = s; bv = int2(x, y); }
        }
    // (1.3.5) giros rapidos: +-5 gruesos son +-60 px a 4K por imagen y un giro normal a 30/s da 100-130 (Fallout 4): busqueda ancha
    // +-12 (+-144 px a 4K) de 2 en 2 y afinada +-1 alrededor de la mejor
    int2 wv = bv; float wb = best;
    for (int y3 = -12; y3 <= 12; y3 += 2)
        for (int x3 = -12; x3 <= 12; x3 += 2)
        {
            if (abs(x3) <= 5 && abs(y3) <= 5) continue;
            float s = Sad(o, int2(x3, y3)) + 0.004 * (abs(x3) + abs(y3));
            if (s < wb) { wb = s; wv = int2(x3, y3); }
        }
    if (any(wv != bv))
    {
        int2 c0 = wv;
        for (int y4 = -1; y4 <= 1; y4++)
            for (int x4 = -1; x4 <= 1; x4++)
            {
                int2 v = c0 + int2(x4, y4);
                float s = Sad(o, v) + 0.004 * (abs(v.x) + abs(v.y));
                if (s < wb) { wb = s; wv = v; }
            }
        best = wb; bv = wv;
    }
    int2 nb[5] = { int2(0, 0), int2(-1, 0), int2(1, 0), int2(0, -1), int2(0, 1) };
    [unroll] for (int k = 0; k < 5; k++)
    {
        int2 b = clamp(int2(id.xy) + nb[k], int2(0, 0), int2(BW - 1, BH - 1));
        int2 c = int2(round(MvPrev.Load(int3(b, 0)).xy));
        if (abs(c.x) <= 4 && abs(c.y) <= 4) continue;   // (ya en la busqueda completa)
        for (int y2 = -1; y2 <= 1; y2++)
            for (int x2 = -1; x2 <= 1; x2++)
            {
                int2 v = c + int2(x2, y2);
                float s = Sad(o, v) + 0.004 * (abs(x2) + abs(y2)) - 0.01;
                if (s < best) { best = s; bv = v; }
            }
    }
    Out[id.xy] = float4(bv, best / 16.0, 0);
}";

        // 5. Vectores finos: un hilo = un bloque de 8x8 px de trabajo. Candidatos: 0 y los gruesos de su bloque y los 4 vecinos (x4); cada uno
        // +-1 con el error de 16 tomas (una de cada 2x2; los repetidos una vez). Sale (dx, dy) en px de trabajo ahora -> anterior.
        // c0: ancho y alto de trabajo, bloques finos x / y | c1: bloques gruesos x / y, historia valida
        public const string MvFine = @"
cbuffer C : register(b0) { uint WW, WH, FBW, FBH; uint CBW, CBH, Valid, P0; float MSc, P31, P32, P33; uint4 P4; }
Texture2D<float> Cur : register(t0);
Texture2D<float> Prev : register(t1);
Texture2D<float4> MvC : register(t2);
Texture2D<float2> Mvm : register(t3);   // (2.1.3, rt_vectores_motor) los vectores del motor (px de la entrada, ahora -> anterior)
RWTexture2D<float4> Out : register(u0);
float Lp(Texture2D<float> t, int2 p) { return t.Load(int3(clamp(p, int2(0, 0), int2(WW - 1, WH - 1)), 0)); }
float Sad2(int2 o, int2 v)
{
    float s = 0;
    [unroll] for (int y = 0; y < 8; y += 2) [unroll] for (int x = 0; x < 8; x += 2) s += abs(Lp(Cur, o + int2(x, y)) - Lp(Prev, o + int2(x, y) + v));
    return s;
}
[numthreads(8, 8, 1)]
void main(uint3 id : SV_DispatchThreadID)
{
    if (id.x >= FBW || id.y >= FBH) return;
    if (Valid == 0) { Out[id.xy] = float4(0, 0, 0, 0); return; }
    int2 o = int2(id.xy) * 8;
    int2 cb = int2(id.xy) / 2;
    int2 cand[7];
    cand[0] = int2(0, 0);
    int2 nb[5] = { int2(0, 0), int2(-1, 0), int2(1, 0), int2(0, -1), int2(0, 1) };
    [unroll] for (int k = 0; k < 5; k++) cand[k + 1] = int2(round(MvC.Load(int3(clamp(cb + nb[k], int2(0, 0), int2(CBW - 1, CBH - 1)), 0)).xy * 4.0));
    // (2.1.3, rt_vectores_motor) el vector del motor en el centro del bloque (los de DLSS SR / la generacion / Enhanced Aliasing: busqueda a la
    // resolucion de entrada, por punto, con consenso), como 7o candidato: gana si casa mejor que los propios (gruesos, a 1/4 de trabajo)
    int nc = 6;
    if ((P0 & 1) != 0)
    {
        uint iw, ih; Mvm.GetDimensions(iw, ih);
        float2 cm = (float2(o) + 4.0) * MSc;
        float2 mvm = Mvm.Load(int3(clamp(int2(cm), int2(0, 0), int2(iw - 1, ih - 1)), 0)) / MSc;
        if (all(isfinite(mvm)) && all(abs(mvm) < 256)) { cand[6] = int2(round(mvm)); nc = 7; }
    }
    float best = 1e9; int2 bv = int2(0, 0);
    [loop] for (int c = 0; c < nc; c++)
    {
        bool rep = false;
        for (int j = 0; j < c; j++) rep = rep || all(cand[j] == cand[c]);
        if (rep) continue;
        for (int y = -1; y <= 1; y++)
            for (int x = -1; x <= 1; x++)
            {
                int2 v = cand[c] + int2(x, y);
                float s = Sad2(o, v) + 0.003 * (abs(x) + abs(y)) - (c == 0 && x == 0 && y == 0 ? 0.01 : 0.0);
                if (s < best) { best = s; bv = v; }
            }
    }
    // (1.3.5) medio pixel: parabola sobre el error de los vecinos (con vectores enteros la historia se traia con hasta 0,5 px de trabajo
    // -1,5 a 4K- de error cada imagen y el efecto temblaba / se arrastraba en los paneos lentos)
    float s0 = Sad2(o, bv);
    float sxm = Sad2(o, bv - int2(1, 0)), sxp = Sad2(o, bv + int2(1, 0)), sym = Sad2(o, bv - int2(0, 1)), syp = Sad2(o, bv + int2(0, 1));
    // La rejilla gruesa avanza de cuatro en cuatro. El radio de un píxel
    // deja huecos en +/-2, justo donde la parábola se saturaba a medio
    // píxel. Probar primero el vecino mejor usando los costes ya leídos.
    float2 cost = float2(min(sxm,sxp),min(sym,syp));
    [branch] if (min(cost.x,cost.y)+.006 < s0)
    {
        int2 off = int2(sxm<sxp ? -1:1, sym<syp ? -1:1);
        int2 delta = cost.x<cost.y ? int2(off.x,0) : int2(0,off.y);
        float d = min(cost.x,cost.y);
        if (max(cost.x,cost.y)<s0)
        {
            float corner=Sad2(o,bv+off);
            if (corner<d) { d=corner; delta=off; }
        }
        bv+=delta; s0=d;
        sxm=Sad2(o,bv-int2(1,0)); sxp=Sad2(o,bv+int2(1,0));
        sym=Sad2(o,bv-int2(0,1)); syp=Sad2(o,bv+int2(0,1));
    }
    float dx = sxm + sxp - 2 * s0, dy = sym + syp - 2 * s0;
    float2 fr = float2(dx > 1e-4 ? clamp(0.5 * (sxm - sxp) / dx, -0.5, 0.5) : 0, dy > 1e-4 ? clamp(0.5 * (sym - syp) / dy, -0.5, 0.5) : 0);
    // No introducir una deriva subpíxel por la asimetría de un borde
    // cuando el desplazamiento entero ya explica la captura.
    fr *= smoothstep(.003,.012,s0/16.0);
    Out[id.xy] = float4(float2(bv) + fr, s0 / 16.0, 0);
}";

        // 6. El trazado: por cada punto, Dirs rayos en el plano de la imagen (direccion que gira con un ruido propio por punto y por imagen)
        // que marchan Steps pasos sobre el campo de alturas; en cada rayo, el horizonte mas alto encontrado tapa (OCLUSION de contacto).
        // (1.3.4, "no se nota") Ademas:
        //  - SOMBRA CON DIRECCION: un rayo hacia la luz (lo mas claro a gran escala, con un sesgo hacia arriba: casi toda la luz de un juego
        //    viene de arriba) a ~35 grados de elevacion: si el relieve de ese lado sube mas que el rayo, este punto queda en su sombra (sombras
        //    de contacto que caen hacia un lado, no un oscurecido alrededor). Lo muy claro y liso (cielo, lamparas) no proyecta sombra.
        //  - LUZ REBOTADA LEJANA: Dirs x 2 tomas del color grueso (desenfocado) a 1,2-4 radios, pesadas por si su superficie mira hacia ese
        //    lado (normal estimada) y por la distancia: la luz que llega de alrededor RELATIVA a la de aqui, con su color (rel - 1: 0 en una
        //    zona igual, > 0 junto a algo mas claro -lo ilumina y tiñe-, < 0 junto a algo mas oscuro).
        // Sale rgb = luz rebotada (rel - 1, lineal, con signo), a = oclusion total (contacto + sombra, 0 = nada tapa).
        // c0: ancho y alto de trabajo, imagen, Dirs | c1: Steps, radio (px de trabajo), altura (px de trabajo por unidad de relieve), sesgo
        // c2: inicio (px), fuerza de la sombra, radio de la luz lejana (px de trabajo), sesgo hacia arriba de la luz | c3: 1/ancho y 1/alto gruesos
        public const string Trace = @"
cbuffer C : register(b0) { uint WW, WH, Reserved, Dirs; uint Steps; float Rad, Hpx, Bias; float Start, Shd, FarR, Up; float ICW, ICH, Thick, Cont; }
Texture2D<float4> He : register(t0);
Texture2D<float4> Col : register(t1);
Texture2D<float4> CCol : register(t2);
SamplerState L : register(s0);
RWTexture2D<float4> Out : register(u0);
[numthreads(8, 8, 1)]
void main(uint3 id : SV_DispatchThreadID)
{
    if (id.x >= WW || id.y >= WH) return;
    uint nD = Dirs & 255; float Sil = (Dirs >> 8) * 0.001;   // (1.3.13, rt_siluetas, en milesimas)
    float2 isz = 1.0 / float2(WW, WH);
    float2 p = float2(id.xy) + 0.5;
    float yp = Col.Load(int3(id.xy, 0)).a, yp4 = CCol.SampleLevel(L, p * isz, 0).a;
    float4 he = He.Load(int3(id.xy, 0));
    float h0 = he.x * Hpx;
    float3 c0 = Col.Load(int3(id.xy, 0)).rgb;
    float y0 = max(dot(c0, float3(0.2126, 0.7152, 0.0722)), 0.03);
    // normal estimada del relieve (gradiente a 2 px de trabajo)
    float2 gh = float2(He.SampleLevel(L, (p + float2(2, 0)) * isz, 0).x - He.SampleLevel(L, (p - float2(2, 0)) * isz, 0).x,
                       He.SampleLevel(L, (p + float2(0, 2)) * isz, 0).x - He.SampleLevel(L, (p - float2(0, 2)) * isz, 0).x);
    // La antigua cuadrícula 4×4 quedaba fija en pantalla al girar. Con el
    // mismo abanico y la misma distancia en todos los puntos, un desplazamiento
    // entero de la escena también desplaza exactamente las muestras del trazado.
    const float n1 = .25, n2 = .5;
    // He.zw stores luminance gradients at two radii. Use the same light
    // direction for contact, visibility and bounce. Keep a uniform hemisphere
    // when the scene supplies no directional evidence.
    float2 gl = he.zw;
    float2 ld = float2(0, -Up) + gl * 1.5;
    float lg = length(ld);
    float2 sun = ld / max(lg,1e-4);
    float sideLight = smoothstep(.055,.48,length(gl))*saturate(Shd);
    float occ = 0; float3 irr = 0; float wir = 0;
    for (uint k = 0; k < nD; k++)
    {
        float a = (k + n1) * 6.283185 / nD;
        float2 d = float2(cos(a), sin(a));
        float maxS = Bias, o = 0;
        for (uint s = 0; s < Steps; s++)
        {
            float t = (s + n2) / Steps;
            float dist = Start + (Rad - Start) * t * t;   // (no desde el pixel de al lado: lo de al lado es textura, no algo que tape)
            float2 uv = (p + d * dist) * isz;
            if (uv.x < 0 || uv.y < 0 || uv.x > 1 || uv.y > 1) break;
            float dz = He.SampleLevel(L, uv, 0).x * Hpx - h0;
            // grosor: un salto de relieve muy grande es otra cosa por delante / detras (silueta contra el cielo), no un relieve que tape
            float fall = saturate((Thick - dz / Hpx) * 2.0);
            float sn = lerp(Bias, dz * rsqrt(dist * dist + dz * dz), fall);
            // (1.3.5, rt_contacto) lo que tapa de lejos pesa menos ((1-t)^2 en vez de 1-t^2): la sombra se queda pegada al contacto y no deja
            // una banda ancha oscura junto a cada borde (halo que se desliza sobre el fondo al moverse la camara: paralaje)
            // (1.3.13) solo tapa lo que es de la misma superficie (o casi): una silueta con mucho salto de luma no oscurece lo de al lado
            // (rt2) y una LUZ no tapa: algo muy claro (lampara, chispa, nube, nieve al sol) y mas claro que este punto dibujaba un cerco
            // oscuro a su alrededor (el relieve sale de la luma: lo mas claro 'sobresale')
            if (sn > maxS)
            {
                float yq = Col.SampleLevel(L, uv, 0).a;
                if (Sil > 0) sn = lerp(Bias, sn, saturate(2.2 - abs(yq - yp) / Sil));
                sn = lerp(sn, min(sn, Bias), smoothstep(0.68, 0.88, yq) * smoothstep(0.04, 0.16, yq - yp));
            }
            if (sn > maxS) { o += (sn - maxS) * lerp(1.0 - t * t, (1.0 - t) * (1.0 - t) * 1.6, Cont); maxS = sn; }
        }
        float directional = nD>1 ? sideLight*dot(d,sun) : 0;
        occ += o*(1.0+.68*directional);
        float skyView = 1.0-.65*saturate(maxS-Bias);
        // luz que llega de lejos por este lado (color grueso, ya desenfocado), si la superficie mira hacia alli
        float face = saturate(0.55 - dot(gh, d) * 1.5)*skyView*(1.0+.42*directional);
        [unroll] for (int j = 0; j < 2; j++)
        {
            float dist = FarR * (0.3 + 0.7 * (j + n2) * 0.5);
            float2 uv = (p + d * dist) * isz;
            if (uv.x < 0 || uv.y < 0 || uv.x > 1 || uv.y > 1) continue;
            float4 cc = CCol.SampleLevel(L, uv, 0);
            float w = face * (1.0 - 0.5 * (j + n2) * 0.5);
            if (Sil > 0) { float dl = (cc.a - yp4) / (2.5 * Sil); w *= exp(-dl * dl); }
            irr += w * cc.rgb; wir += w;
        }
    }
    occ = saturate(occ / nD);
    // (la DIFERENCIA con el color de aqui, relativa a su luz: una zona de un solo color no cambia -ni se satura-; junto a algo mas claro
    // sube, junto a algo de otro color se tiñe de el)
    // (contra el color DESENFOCADO de aqui, no el del pixel: si no, es un desenfoque que lava la textura)
    float4 cl = CCol.SampleLevel(L, p * isz, 0);
    float yl = max(cl.a * cl.a, 0.03);   // (luma perceptual -> ~lineal)
    if (Sil > 0) { irr += 0.3 * cl.rgb; wir += 0.3; }   // (1.3.13: con pocas tomas validas la luz rebotada tiende a nada, no a la unica que quede)
    float3 gi = wir > 1e-3 ? clamp((irr / wir - cl.rgb) / max(yl, y0 * 0.5), -0.5, 2.0) : float3(0, 0, 0);
    // la sombra con direccion
    float sh = 0;
    if (Shd > 0 && lg > 1e-3)
    {
        ld /= lg;
        float2 jit = float2(-ld.y, ld.x) * (n1 - 0.5) * 0.35;           // (un poco de penumbra: la luz no es un punto)
        float2 dd = normalize(ld + jit);
        float tanE = lerp(.70,.40,sideLight);
        [unroll] for (int s2 = 0; s2 < 6; s2++)
        {
            float t = (s2 + n2) / 6.0;
            float dist = Start + 2.0 * Rad * t;
            float2 uv = (p + dd * dist) * isz;
            if (uv.x < 0 || uv.y < 0 || uv.x > 1 || uv.y > 1) break;
            float4 hs = He.SampleLevel(L, uv, 0);
            float dz = hs.x * Hpx - h0;
            float fall = saturate((Thick - dz / Hpx) * 2.0);
            float ys = CCol.SampleLevel(L, uv, 0).a;
            float sky = 1 - smoothstep(0.78, 0.92, ys) * (1 - smoothstep(0.03, 0.08, hs.y));   // lo muy claro y liso no proyecta
            if (Sil > 0) sky *= saturate(2.2 - abs(ys - yp4) / Sil);   // (1.3.13) ni da sombra con direccion
            float v = saturate((dz - dist * tanE) / (0.45 * Hpx)) * fall * sky * (1.0 - 0.6 * t);   // (1.3.5: umbral mas suave, 0,25 -> 0,45: sin saltos si / no)
            sh = max(sh, v);
        }
    }
    float tot = 1 - (1 - occ) * (1 - Shd * sh);
    Out[id.xy] = float4(gi, saturate(tot));
}";

        // 6b. (1.3.5) Limpieza en la misma imagen: el trazado lleva un patron fijo 4x4 (giro y paso de los rayos); una ventana 5x5 con los
        // bordes a 0,5 pesa cada fase del patron igual (la -2 y la +2 son la misma) y lo quita del todo en lo liso, sin depender de la
        // historia (que al mover la camara se tira). Respeta los bordes del relieve y de la luma (no mezcla la oclusion de un objeto con la
        // del fondo: sin halos). c0: ancho y alto de trabajo | c1: peso del relieve, peso de la luma
        public const string Den = @"
cbuffer C : register(b0) { uint WW, WH, P0, P1; float Kh, Kl, P2, P3; uint4 P4; uint4 P5; }
Texture2D<float4> Noisy : register(t0);
Texture2D<float4> He : register(t1);
Texture2D<float> Lw : register(t2);
RWTexture2D<float4> Out : register(u0);
[numthreads(8, 8, 1)]
void main(uint3 id : SV_DispatchThreadID)
{
    if (id.x >= WW || id.y >= WH) return;
    int2 p = int2(id.xy);
    float h0 = He.Load(int3(p, 0)).x, l0 = Lw.Load(int3(p, 0));
    float4 acc = 0; float ws = 0;
    [unroll] for (int y = -2; y <= 2; y++) [unroll] for (int x = -2; x <= 2; x++)
    {
        int2 q = clamp(p + int2(x, y), int2(0, 0), int2(WW - 1, WH - 1));
        float w = (abs(x) == 2 ? 0.5 : 1.0) * (abs(y) == 2 ? 0.5 : 1.0);
        float lq = Lw.Load(int3(q, 0));
        w *= exp(-abs(He.Load(int3(q, 0)).x - h0) * Kh - abs(lq - l0) * Kl) * (1.0 - smoothstep(0.05, 0.12, abs(lq - l0)));   // (1.3.7) y corte duro por borde de luma: la sombra del personaje no sangra al cielo
        acc += Noisy.Load(int3(q, 0)) * w; ws += w;
    }
    Out[p] = acc / max(ws, 1e-5);
}";

        // (1.3.11) Sobel de la luma de trabajo de ahora (normalizado: un escalon de d da d), para el A-Trous y para tirar la historia en los bordes
        public const string Sobel = @"
cbuffer C : register(b0) { uint WW, WH, P0, P1; uint4 P2; uint4 P3; uint4 P4; }
Texture2D<float> Lw : register(t0);
// X conserva el Sobel por píxel. Y empaqueta el resumen de la celda
// sin añadir texturas a la tabla de acumulación ni penalizar el filtro.
RWTexture2D<float2> Out : register(u0);
groupshared uint counts;
float L(int2 p) { return Lw.Load(int3(clamp(p, int2(0, 0), int2(WW - 1, WH - 1)), 0)); }
[numthreads(8, 8, 1)]
void main(uint3 id : SV_DispatchThreadID, uint gi : SV_GroupIndex)
{
    if (gi == 0) counts = 0;
    GroupMemoryBarrierWithGroupSync();
    int2 p = min(int2(id.xy),int2(WW-1,WH-1));
    float a0 = L(p + int2(-1, -1)), a1 = L(p + int2(0, -1)), a2 = L(p + int2(1, -1)), b0 = L(p + int2(-1, 0)), b2 = L(p + int2(1, 0));
    float d0 = L(p + int2(-1, 1)), d1 = L(p + int2(0, 1)), d2 = L(p + int2(1, 1));
    float gx = (a2 + 2 * b2 + d2) - (a0 + 2 * b0 + d0), gy = (d0 + 2 * d1 + d2) - (a0 + 2 * a1 + a2);
    float c = L(p);
    float2 s = c - float2(b0,a1), t = c - float2(b2,d1);
    float2 g = max(abs(s),abs(t));
    float contrast = max(g.x,g.y);
    // Un trazo tiene dos flancos opuestos. Para líneas gruesas o suavizadas
    // se buscan saltos con una meseta y poco cambio a lo largo del borde.
    bool stroke = any((s*t > .008) && (min(abs(s),abs(t)) > .060));
    bool vertical = g.x>g.y;
    bool minus = vertical ? abs(s.x)>abs(t.x) : abs(s.y)>abs(t.y);
    float jump = vertical ? (minus?s.x:t.x) : (minus?s.y:t.y);
    float2 adjacent = vertical ? (float2(a1,d1)-(minus ? float2(a0,d0) : float2(a2,d2)))
        : (float2(b0,b2)-(minus ? float2(a0,a2) : float2(d0,d2)));
    float2 discord = abs(adjacent-jump);
    bool repeated = min(discord.x,discord.y)<.037 && max(discord.x,discord.y)<.105;
    bool straight = contrast > .078 && min(g.x,g.y) < .024 && (repeated || contrast>.18)
        && (min(abs(vertical?s.x:s.y),abs(vertical?t.x:t.y)) < .034 || stroke);
    uint v = (stroke?1u:0u) + (straight?256u:0u) + (contrast<.0055?65536u:0u)
        + (contrast>.105?16777216u:0u);
    InterlockedAdd(counts, v);
    GroupMemoryBarrierWithGroupSync();
    if (id.x >= WW || id.y >= WH) return;
    float ink = counts & 255, lines = (counts>>8)&255, plain = (counts>>16)&255, jumps = counts>>24;
    float glyph = max(smoothstep(1,5,ink)*smoothstep(4,11,jumps)*smoothstep(5,9,lines),
        smoothstep(13,23,lines)*smoothstep(15,26,jumps));
    // Se representan exactamente los enteros 0..2047 en R16_FLOAT.
    uint bits = (uint)round(15*glyph) | ((uint)round(7*smoothstep(20,54,plain))<<4)
        | ((uint)round(15*smoothstep(6,14,lines))<<7);
    Out[p] = float2(.25*sqrt(gx*gx+gy*gy),bits);
}";

        // (1.3.11) A-Trous (nucleo B3 5x5 con paso 1 y 2) sobre la oclusion y la luz de ESTA imagen: el peso solo por parecido de luma y croma del
        // color de ahora (sigma_color) y del Sobel; no cruza bordes (la cabeza oscura contra el cielo azul) y no mira imagenes anteriores
        // c0: ancho, alto, paso | c1.x: sigma
        public const string Atrous = @"
cbuffer C : register(b0) { uint WW, WH, Step, P0; float Sigma; float3 P1; uint4 P2; uint4 P3; }
Texture2D<float4> In : register(t0);
Texture2D<float4> Col : register(t1);
Texture2D<float2> Sob : register(t2);
RWTexture2D<float4> Out : register(u0);
float3 Yc(int2 q)   // luma y croma (gamma aproximada: raiz)
{
    float4 c = Col.Load(int3(q, 0));
    float3 g = sqrt(max(c.rgb, 0));
    return float3(c.a, g.r - c.a, g.b - c.a);
}
[numthreads(8, 8, 1)]
void main(uint3 id : SV_DispatchThreadID)
{
    if (id.x >= WW || id.y >= WH) return;
    int2 p = int2(id.xy);
    static const float K[3] = { 0.375, 0.25, 0.0625 };
    float3 c0 = Yc(p); float s0 = Sob.Load(int3(p, 0)).x;
    float inv = 1.0 / (2.0 * Sigma * Sigma);
    float4 acc = 0; float ws = 0;
    [unroll] for (int y = -2; y <= 2; y++) [unroll] for (int x = -2; x <= 2; x++)
    {
        int2 q = clamp(p + int2(x, y) * (int)Step, int2(0, 0), int2(WW - 1, WH - 1));
        float3 d = Yc(q) - c0;
        float w = K[abs(x)] * K[abs(y)] * exp(-dot(d, d) * inv - abs(Sob.Load(int3(q, 0)).x - s0) * 8.0);
        acc += In.Load(int3(q, 0)) * w; ws += w;
    }
    Out[p] = acc / max(ws, 1e-6);
}";

        // 7. Acumulacion temporal: la historia de la imagen anterior traida con los vectores finos (bilineal), recortada a la media +-1,25
        // desviaciones de la vecindad 3x3 de lo de ahora y tirada donde la luma reproyectada no casa (destapado, corte de escena). El HUD:
        // lo que no cambia en su sitio con movimiento alrededor (y con detalle) sube la mascara; lo que cambia la baja; quieto todo, se queda.
        // c0: ancho y alto de trabajo, bloques finos x / y | c1: historia valida, largo maximo, -, - | c2: 1/ancho, 1/alto de trabajo
        public const string Accum = @"
cbuffer C : register(b0) { uint WW, WH, FBW, FBH; uint Valid; float MaxLen, Clip, P1; uint HistA, HistB; float Lim, Des; float4 Rj; }
Texture2D<float4> Noisy : register(t0);
Texture2D<float4> HistP : register(t1);
Texture2D<float4> Mv : register(t2);
Texture2D<float> Lc : register(t3);
Texture2D<float> Lp : register(t4);
Texture2D<float4> HudP : register(t5);
Texture2D<float4> ColN : register(t6);   // (1.3.7) el color de trabajo de AHORA (lineal): base N
Texture2D<float2> SobN : register(t7);    // (1.3.11) Sobel de la luma de ahora
SamplerState L : register(s0);
RWTexture2D<float4> Hist : register(u0);
RWTexture2D<float4> Hud : register(u1);
float LcAt(int2 p) { return Lc.Load(int3(clamp(p, int2(0, 0), int2(WW - 1, WH - 1)), 0)); }
// (1.3.7) 'tono' escalar del base: (azul - rojo) / suma, en -1..1. Cielo azul ~ +0,45; cabeza / roca oscura y gris ~ 0; piedra calida < 0. Se guarda en Hud.w
// y asi la imagen anterior lo trae reproyectado sin otra textura
float Tone(float3 c) { return (c.b - c.r) / (c.r + c.g + c.b + 0.02); }
float2 MvAt(float2 px) { return Mv.SampleLevel(L, px / 8.0 / float2(FBW, FBH), 0).xy; }
// (1.3.6, ghosting) El recorte de la historia se hace en YCoCg (la luz rebotada lleva signo y color: el recorte por canal RGB dejaba pasar
// tintes viejos como texturas fantasma flotando) con una caja (AABB) y proyectando HACIA el centro de la caja en vez de recortar cada canal
float3 ToYc(float3 c) { return float3(0.25 * c.r + 0.5 * c.g + 0.25 * c.b, 0.5 * c.r - 0.5 * c.b, -0.25 * c.r + 0.5 * c.g - 0.25 * c.b); }
float3 FromYc(float3 c) { return float3(c.x + c.y - c.z, c.x + c.z, c.x - c.y - c.z); }
// La pantalla completa no se invalida por un subtítulo. Buscamos señales
// en una vecindad local y prolongamos la protección solo por paneles lisos.
float3 UiHints(int2 p)
{
    uint v = (uint)SobN.Load(int3(p,0)).y;
    return float3(v&15,(v>>4)&7,v>>7)/float3(15,7,15);
}
groupshared uint uiNear, uiFar, uiSides, screenVotes, movedDetail;
float ScreenUi(uint2 pos, uint gi, uint2 gid, out float vicinity, out float movingPatch, out float followError)
{
    if (gi==0) { uiNear=0; uiFar=0; uiSides=0; screenVotes=0; movedDetail=0; }
    GroupMemoryBarrierWithGroupSync();
    int2 offset = int2(gi%8,gi/8)-3;
    if (gi%8 == 7) offset = int2((int)(gi/8)-4,gi<32 ? 7 : -7);
    else if (gi>=56) offset = int2((gi%2)==0 ? -7 : 7,(int)(gi%8)-3);
    int2 q = (int2(gid)+offset)*8;
    if (all(q>=0) && all(q<int2(WW,WH)))
    {
        float3 hints = UiHints(q);
        uint bits=(hints.x>.54?1u:0u) + (hints.z>.52?256u:0u) + (hints.y>.70?65536u:0u);
        if (all(abs(offset)<=1))
        {
            uint bit = 1u<<(offset.x+4+3*offset.y);
            InterlockedOr(uiNear, (hints.x>.54?bit:0u) | (hints.z>.03?(bit<<9):0u));
        }
        InterlockedAdd(uiFar,bits);
        if ((bits&65535u)!=0)
        {
            uint sides = 0;
            if (abs(offset.y)<=1) sides |= offset.x<0 ? 1u : offset.x>0 ? 2u : 0u;
            if (abs(offset.x)<=1) sides |= offset.y<0 ? 4u : offset.y>0 ? 8u : 0u;
            if(all(abs(offset)<=3))
                sides |= (1u<<(offset.x+7)) | (1u<<(offset.y+14));
            if (offset.y==0) sides |= offset.x<0 ? 1u<<20 : offset.x>0 ? 2u<<20 : 0u;
            if (offset.x==0) sides |= offset.y<0 ? 4u<<20 : offset.y>0 ? 8u<<20 : 0u;
            InterlockedOr(uiSides,sides);
        }
    }
    float followsPixel=0, aboveNoise=0;
    followError=1;
    // An evenly spaced moving fence or brick wall can look exactly like
    // text to a single-frame shape detector. Compare screen-locked and
    // reprojected evidence in the same 8x8 cell. Pad partial workgroups
    // until after both barriers. Ambiguous regions still favour the HUD.
    if ((Valid&1)!=0)
    {
        int2 q = min(int2(pos),int2(WW-1,WH-1));
        float2 center = float2(q)+.5;
        float2 motion = MvAt(center);
        float curr = Lc.Load(int3(q,0));
        float fixedError = abs(curr-Lp.Load(int3(q,0)));
        followError = abs(curr-Lp.SampleLevel(L,(center+motion)/float2(WW,WH),0));
        // A non-integral reprojection filters a sharp edge a second time.
        // Permit only the expected reconstruction error and never turn a
        // screen-locked edge into a moving one.
        float edgeStrength=SobN.Load(int3(q,0)).x;
        float2 phase=abs(motion-round(motion));
        float blur=min(.10 + .30*fixedError,1.4*max(phase.x,phase.y)*edgeStrength);
        followError=max(0,followError-blur);
        float advantage = fixedError-followError;
        float evidence = smoothstep(.40,1.35,length(motion));
        // Diferencia contra el píxel sin reproyectar. Guardar margen
        // para que un trazo fijo sobre un fondo con ruido conserve su máscara.
        aboveNoise = smoothstep(.045,.100,fixedError);
        float world = evidence*(1-smoothstep(.010,.036,followError));
        float screen = evidence*smoothstep(.010,.060,-advantage)*(1-smoothstep(.026,.070,fixedError));
        float coherent=world*smoothstep(.003,.008,advantage)*smoothstep(.006,.010,edgeStrength);
        // Un borde de una verja puede no coincidir al subpíxel, pero sí
        // explicarse mucho mejor con la cámara que con la pantalla quieta.
        // No extender ese voto al rótulo fijo superpuesto dentro de la celda.
        followsPixel = evidence * (1-smoothstep(.025,.083,followError))
                     * (1-smoothstep(.007,.032,followError-fixedError));
        // Do not turn the first/last 8 columns into a pulsing masked strip
        // when only part of the footprint has entered the camera frustum.
        if (any(center+motion<.5) || any(center+motion>float2(WW,WH)-.5))
        {
            screen=0;world=evidence;coherent=0;
        }
        // Los fondos semitransparentes de los paneles también se desplazan,
        // pero se atenúa el contraste. Contar solo cambios bien explicados.
        InterlockedAdd(movedDetail,(uint)round(world*smoothstep(.017,.045,advantage)*15));
        InterlockedAdd(screenVotes,(uint)round(world*15)+((uint)round(screen*15)<<10)+
            ((uint)round(coherent*15)<<20));
    }
    GroupMemoryBarrierWithGroupSync();
    float follows = (screenVotes&1023)/15.0;
    float anchored = ((screenVotes>>10)&1023)/15.0;
    float moving = (screenVotes>>20)/15.0;
    movingPatch = smoothstep(55,61.0,follows-10*anchored)*smoothstep(1,4,moving)
        *(1-smoothstep(.017,.048,followError));
    float3 own = UiHints(int2(min(pos,uint2(WW-1,WH-1))));
    // Máscara 3x3 de celdas que alcanzan al píxel. Solo tres píxeles de
    // margen junto a un texto, sin retirar iluminación a un bloque entero.
    uint2 at = pos&7;
    uint cols = 0x92u | (at.x<3?0x49u:at.x>=5?0x124u:0u);
    uint rows = 0x38u | (at.y<3?7u:at.y>=5?0x1c0u:0u);
    uint area = cols&rows;
    float nearText=(uiNear&area)!=0 ? 1:0, nearLines=((uiNear>>9)&area)!=0 ? 1:0;
    float farText=uiFar&255, farLines=(uiFar>>8)&255, farFlat=uiFar>>16;
    float panel = max(own.y,own.z);
    if (farFlat>=4 && farText>=1) movingPatch=0;
    // Los contornos de paneles necesitan también la evidencia de las celdas vecinas.
    // Una sola línea horizontal puede ser el horizonte. Exigir extensión
    // en ambos ejes antes de clasificar paneles que no contienen letras.
    uint across = countbits((uiSides>>4)&127), down = countbits((uiSides>>11)&127);
    bool corner = min(across,down)>=2 && farLines<.86*across*down;
    bool layout = corner || min(across,down)>=3;
    float support = max(smoothstep(0,2,farText),layout?smoothstep(3,6,farLines)*smoothstep(2,4,farFlat):0);
    vicinity = saturate(max(nearText,support));
    // Un panel translúcido sigue mostrando parte del juego en su interior.
    // Exigir bordes en varios lados impide extenderlo por toda la escena.
    uint sidesSeen = uiSides&15;
    bool enclosed = countbits(sidesSeen)>=3 || ((sidesSeen==3 || sidesSeen==12) && farText>=2);
    float block = max(support * max(panel,enclosed?1.0:0.0),
        smoothstep(5,10,farText)*smoothstep(4,8,farFlat));
    uint aligned = (uiSides>>20)&15;
    uint around = countbits(aligned);
    bool surrounded = around>=3 || ((aligned&3)==3 || (aligned&12)==12);
    if (!(farFlat>=4 && farText>=1))
    {
        float strong = smoothstep(14,24,movedDetail/15.0);
        float track = smoothstep(21,42,follows-3*anchored) * smoothstep(5,14,moving)
                    * max(strong,smoothstep(7,15,movedDetail/15.0)*(1-smoothstep(2,5,farText)));
        float mark = smoothstep(.65,.78,LcAt(min(int2(pos),int2(WW-1,WH-1))));
        movingPatch=max(movingPatch,track*followsPixel*(1-mark*(1-aboveNoise)));
    }
    float adjacent = max(nearText,nearLines*smoothstep(.0,.48,support));
    float edge = SobN.Load(int3(min(pos,uint2(WW-1,WH-1)),0)).x;
    float candidate = saturate(max(max(own.x,adjacent),block));
    [branch] if (vicinity>.10)
    {
        int2 p = min(int2(pos),int2(WW-1,WH-1));
        float l = LcAt(p);
        // En una esquina del panel hay un salto en dos ejes. Una pendiente
        // suave que atraviesa la celda es fondo, aunque haya rótulos al lado.
        float2 right = abs(l-float2(LcAt(p+int2(3,0)),LcAt(p+int2(0,3))));
        float2 left  = abs(l-float2(LcAt(p-int2(3,0)),LcAt(p-int2(0,3))));
        float2 edges = max(left,right);
        float2 same = min(left,right);
        float contact = uiNear!=0 ? smoothstep(.009,.022,max(edges.x,edges.y))
            *(1-smoothstep(.011,.025,max(same.x,same.y))) : 0;
        float border = smoothstep(.076,.130,max(edges.x,edges.y));
        float flat = 1-smoothstep(.0175,.028,edge);
        float sharp = smoothstep(.026,.043,edge);
        if (!surrounded && around==0 && !enclosed) candidate = max(own.x,adjacent);
        if (!enclosed && around<2 && own.z<.5 && own.x<.5)
            candidate *= max(sharp,1-smoothstep(.015,.033,max(same.x,same.y)));
        // Las superficies que continúan fuera del recuadro no reciben
        // su máscara solo por encontrarse dentro de la misma celda.
        float plateau = 1-smoothstep(.021,.038,max(same.x,same.y));
        if (!surrounded) candidate *= max(max(flat*plateau,sharp),border);
        candidate = max(candidate,contact);
        // Las rampas continuas de la escena también pueden atravesar la
        // caja del texto. No eliminarlas por encontrar trazos a ambos lados.
        float continuous = smoothstep(.025,.037,max(same.x,same.y))
            * (1-smoothstep(.10,.21,max(edges.x,edges.y)))
            * (1-smoothstep(.055,.12,edge));
        candidate *= 1-.95*continuous;
    }
    return candidate;
}
[numthreads(8, 8, 1)]
void main(uint3 id : SV_DispatchThreadID, uint gi : SV_GroupIndex, uint3 gid : SV_GroupID)
{
    // Primero el grupo entero, incluidas las celdas incompletas de la derecha.
    bool protectUi = (Valid & 0x10000000u) != 0;
    float graphic = 0, vicinity = 0;
    float movingPatch=0, followError=1;
    if (protectUi)
    {
        graphic = ScreenUi(id.xy,gi,gid.xy,vicinity,movingPatch,followError);
    }
    if (id.x >= WW || id.y >= WH) return;
    int2 p = int2(id.xy);
    float2 pc = float2(p) + 0.5;
    float4 n = Noisy.Load(int3(p, 0));
    float toneN = Tone(ColN.Load(int3(p, 0)).rgb);
    if ((Valid & 1) == 0) { Hist[p] = n; Hud[p] = float4(graphic, 1, 0, toneN); return; }
    float4 m1 = 0, m2 = 0; float lmin = 9, lmax = -9;
    float4 vmin = 9, vmax = -9;   // (1.3.5, SOMBRAS) caja (AABB) de la vecindad 3x3
    float3 y1 = 0, y2 = 0, ymin = 9, ymax = -9;   // (1.3.6) lo mismo del color en YCoCg
    [unroll] for (int y = -1; y <= 1; y++) [unroll] for (int x = -1; x <= 1; x++)
    {
        int2 q = clamp(p + int2(x, y), int2(0, 0), int2(WW - 1, WH - 1));
        float4 v = Noisy.Load(int3(q, 0)); m1 += v; m2 += v * v; vmin = min(vmin, v); vmax = max(vmax, v);
        float3 yc = ToYc(v.rgb); y1 += yc; y2 += yc * yc; ymin = min(ymin, yc); ymax = max(ymax, yc);
        float l = Lc.Load(int3(q, 0)); lmin = min(lmin, l); lmax = max(lmax, l);
    }
    m1 /= 9; m2 /= 9; y1 /= 9; y2 /= 9;
    float4 sd = sqrt(max(m2 - m1 * m1, 0));
    float3 ysd = sqrt(max(y2 - y1 * y1, 0));
    float2 mv = MvAt(pc);
    float mvMax = length(mv), mvDiff = 0, pan = 0;
    [unroll] for (int k = 0; k < 4; k++)
    {
        float2 o = float2(k & 1 ? 12 : -12, k & 2 ? 12 : -12);
        float2 localMv = MvAt(pc + o);
        mvMax = max(mvMax, length(localMv));
        pan += smoothstep(.5,1.8,length(localMv))*.25;
        mvDiff = max(mvDiff, length(localMv - mv));
    }
    float lc = LcAt(p), l0 = Lp.Load(int3(p, 0));
    float gr = max(max(abs(lc - LcAt(p + int2(1, 0))), abs(lc - LcAt(p + int2(-1, 0)))), max(abs(lc - LcAt(p + int2(0, 1))), abs(lc - LcAt(p + int2(0, -1)))));
    float4 hp = HudP.Load(int3(p, 0));
    // La máscara está en coordenadas de pantalla. Un cambio de escena o de
    // contenido la libera inmediatamente. Una pérdida breve de contraste no.
    float diff = abs(lc-l0);
    // Negative alpha is an internal scene flag, invisible to mask readers.
    // Keep an identified wall lit while the pan stops. Changes to content,
    // a newly displayed HUD, or a shot change invalidate it immediately.
    if (protectUi && hp.x<0)
    {
        float same = 1-smoothstep(.010,.026,max(diff,abs(toneN-hp.w)));
        movingPatch=max(movingPatch,same*(1-smoothstep(.010,.028,followError)));
    }
    // El historial de pantalla protege el HUD al parar. Durante un giro,
    // seguir la etiqueta del escenario en su posición reproyectada, aunque
    // cambie de bloque de 8x8. Una aparición fija o un cambio de tono la
    // invalidan. Los paneles y trazos claros siguen teniendo prioridad.
    [branch] if (protectUi && graphic>.05 && movingPatch<.98 && diff>.026 && lc<.74 && dot(mv,mv)>1.0)
    {
        int2 old = int2(floor(pc+mv));
        float4 mark = HudP.Load(int3(old,0));
        float followed = smoothstep(.026,.068,diff) * (1-smoothstep(.008,.025,followError))
                       * (1-smoothstep(.024,.095,abs(toneN-mark.w)));
        if (mark.x<0) movingPatch=max(movingPatch,followed);
    }
    graphic *= 1-movingPatch;
    float retained = (1-smoothstep(.025,.115,diff))*(1-smoothstep(.04,.19,abs(toneN-hp.w)));
    // Tras cerrar un panel, la cámara puede seguir girando sobre la zona
    // despejada. El movimiento solo no basta para retener una máscara lisa.
    retained *= max(vicinity,smoothstep(.15,1.5,mvMax)*smoothstep(.035,.095,gr));
    // A small fixed reticle remains a HUD when the player stops panning.
    if (protectUi && hp.x>.54 && diff<.015 && lmax-lmin>.24 && (lc>.74 || (lc<.11 && movingPatch<.25)))
        graphic=max(graphic,.84);
    float hud = max(graphic,max(0,hp.x-.13)*retained*(1-movingPatch));
    if (mvMax > 1.5 && (pan>=.42 || vicinity>.1 || followError>.025 || lc>.74) && protectUi && movingPatch<.25)
    {
        float d0 = abs(lc - l0);
        // (1.3.13, rt_hud_estricto) antes +0,3 / -0,15: en asfalto, roca o pared con grano en movimiento coincidia lo bastante a menudo como para subir
        // sola (manchas sin efecto que cambiaban de sitio). Un HUD de verdad esta quieto imagen tras imagen: sube despacio y baja deprisa
        bool estricto = (Valid & 0x40000000u) != 0;
        if (d0 < .040 && (gr>.19 || ((lc>.74 || lc<.11) && lmax-lmin>.24))) hud=max(hud,.84);
        if (d0 < .014 && gr > .04 && (vicinity>.1 || followError>.025 || gr>.13))
            hud = max(hud,min(1,hp.x + (estricto ? .23 : .34)));
        // Los iconos con bordes contrastados y quietos se reconocen aunque
        // el fondo esté en movimiento detrás de una capa semitransparente.
        if (d0 < .010 && gr>.105)
        {
            int2 axis = abs(lc-LcAt(p+int2(1,0))) > abs(lc-LcAt(p+int2(0,1))) ? int2(1,0) : int2(0,1);
            int2 nb = min(p+axis,int2(WW-1,WH-1));
            float ngh = LcAt(nb);
            if (abs(lc-ngh)>.095 && abs(ngh-Lp.Load(int3(nb,0)))<.017) hud=max(hud,.82);
        }
    }
    // (1.3.6, ghosting) desoclusion: los vectores de los 4 vecinos (a 12 px) difieren de el de aqui = borde de algo que se mueve contra el fondo,
    // lo destapado no tiene historia valida; y movimiento rapido: los vectores fallan y la historia arrastra texturas viejas
    // El ruido de cuantización puede cruzar el umbral de texto de
    // un bloque entero sin que haya aparecido un panel. Si todo el
    // entorno inmediato sigue en el mismo sitio, conservar la decisión.
    [branch] if (protectUi && abs(hud-hp.x)>.04 && diff<.02 && abs(hp.w-toneN)<.04 && dot(mv,mv)<.85)
    {
        float change = diff;
        [unroll] for (int k=0;k<4;k++)
        {
            int2 q=clamp(p+int2(k&1 ? 2:-2,k&2 ? 2:-2),int2(0,0),int2(WW-1,WH-1));
            change=max(change,abs(LcAt(q)-Lp.Load(int3(q,0))));
        }
        hud = lerp(hud,max(0,hp.x),.9*(1-smoothstep(.011,.026,change)));
    }
    float disoc = saturate((mvDiff - 1.5) / 4.0);
    float fast = saturate((mvMax - 6.0) / 14.0);
    float2 mu = hud > 0.5 ? float2(0, 0) : mv;
    float2 pp = pc + mu;
    bool ok = all(pp >= 0.5) && all(pp <= float2(WW, WH) - 0.5);
    float2 uvp = pp / float2(WW, WH);
    float lr = Lp.SampleLevel(L, uvp, 0);
    // (1.3.7) en lo oscuro la luma casa por poco aunque la historia sea de otra cosa (retencion extra = estelas): tolerancia relativa a la luma
    float lcm = max(lc, lr);
    float tolL = lerp(0.008, 0.025, smoothstep(0.0, 0.12, lcm));
    if (lr < lmin - tolL || lr > lmax + tolL) ok = false;   // (1.3.6: 0,04 -> 0,025)
    if (disoc > 0.6 && hud < 0.5) ok = false;   // (1.3.7: 0,85 -> 0,6)
    // (1.3.7, fantasmas) RECHAZO ESTRICTO de desoclusion ANTES de acumular: el base de ahora (N) contra el base anterior reproyectado (N-1 en uv + mv; los
    // vectores van de ahora a la anterior, asi que uv_prev = uv - (movimiento real), con el signo y la escala de los vectores de este motor): si la luma o
    // el tono cambian de golpe (el cielo que se descubre tras la silueta oscura) la superficie es otra y la historia se tira ENTERA (peso 0). Igual con el
    // flujo rapido (giro): alli los vectores fallan y la historia arrastra siluetas. Des = rt_desoc (0 = apagado), Rj = flujo (px de trabajo), tono, luma.
    float4 prevHud = HudP.SampleLevel(L, uvp, 0);
    float chP = prevHud.w;
    if (Des > 0)
    {
        float kD = 1.0 / max(Des, 0.05);
        float dl = abs(lc - lr);
        float thrL = (Rj.z * kD + 0.3 * gr) * lerp(0.6, 1.0, smoothstep(0.0, 0.12, lcm));
        float dch = abs(toneN - chP) * smoothstep(0.02, 0.1, lcm);
        if (dl > thrL || dch > Rj.y * kD) ok = false;
        if (Rj.x > 0 && mvMax > Rj.x * kD) ok = false;
    }
    // (1.3.7) la historia se trae de uv + mv (los vectores van de ahora a la anterior): fuera de [0,1], o en el borde de la imagen donde el
    // movimiento es discontinuo, no hay historia valida
    if (disoc > 0.3 && (pp.x < 1.0 || pp.y < 1.0 || pp.x > WW - 1.0 || pp.y > WH - 1.0)) ok = false;
    // (2.2.0, rt_mov_estable: bit 29 de Valid) el usuario: ""con Enhanced RT, al moverse las sombras parpadean"". La historia se tiraba ENTERA con
    // cualquier movimiento de mas de rt_hist_flujo (1,5 px de trabajo) y se acortaba con la velocidad: moviendo la camara cada imagen salia del
    // trazado de esa imagen sola (ruido nuevo cada vez = parpadeo). Ahora, con la reproyeccion valida (ok: la luma casa, sin desoclusion), la
    // historia sigue pesando en movimiento (la caja YCoCg, apretada con la velocidad, quita las estelas); solo el giro brusco (8 veces el umbral)
    // la tira; el salto de luma tolera el detalle de la textura (medio pixel de reproyeccion en un borde); y donde queda poca historia, lo de
    // ahora entra alisado con su vecindad 3x3 en vez de tal cual
    bool movEst = (Valid & 0x20000000u) != 0;
    float len = ok ? min(prevHud.y + 1, MaxLen) : 1;
    len = lerp(len, 1, saturate(max(disoc * 0.9, fast * (movEst ? 0.35 : 0.8))));
    float spPrev = ok ? prevHud.z : hp.z;
    // (1.3.5, SOMBRAS, rt_salto = P1 > 0) saltos bruscos (la senal HDMI en 2D: cortes, destellos, arranques de giro): la luma reproyectada se aparta
    // de la de ahora, o la velocidad salta contra la suavizada de antes -> la historia casi no pesa (alfa hacia 1), el recorte se aprieta
    // y ademas se limita a la caja (min / max) de la vecindad 3x3
    float jump = 0;
    if (P1 > 0)
    {
        float jl = saturate((abs(lc - lr) - 0.05) / 0.15), jf = saturate((mvMax - spPrev - 3.0) / 6.0);
        jump = saturate(max(jl, jf) * P1);
        len = lerp(len, 1, jump);
    }
    float4 h = HistP.SampleLevel(L, uvp, 0);
    // (1.3.5) lo de ahora ya viene limpio (paso 6b): la vecindad es fiable y el recorte deja poca deriva (sin estelas)
    float ce = Clip * (1 - 0.5 * jump) * (1 - 0.6 * max(disoc, fast));   // (1.3.6: la caja se aprieta con desoclusion o movimiento rapido)
    // AABB en YCoCg = interseccion de la caja de varianza y la de min / max de la vecindad; la historia se proyecta hacia su centro
    float3 bc = y1, be = ce * ysd + 0.02;
    float3 lo = max(bc - be, ymin - 0.03), hi = min(bc + be, ymax + 0.03);
    lo = min(lo, bc); hi = max(hi, bc);
    float3 cc = 0.5 * (lo + hi), ee = 0.5 * (hi - lo) + 1e-5;
    float3 hv = ToYc(h.rgb) - cc;
    float3 ar = abs(hv) / ee;
    float mx = max(ar.x, max(ar.y, ar.z));
    if (mx > 1) hv /= mx;
    h.rgb = FromYc(cc + hv);
    h.a = clamp(h.a, m1.a - ce * sd.a - 0.02, m1.a + ce * sd.a + 0.02);
    if (P1 > 0) h.a = clamp(h.a, vmin.a - 0.02, vmax.a + 0.02);
    // (1.3.7) mezcla temporal: la historia pesa como mucho 0,75 (quieto; antes hasta 1 - 1/8), 0 con desoclusion o sin historia valida y menos
    // en lo oscuro (soft-knee de la luma por debajo de 0,06: sin retencion extra en negros, donde una estela se ve mas)
    float knee = smoothstep(0.0, 0.06, lcm);
    float hMax = f16tof32(HistA), hLuma = f16tof32(HistA >> 16), hFlow = f16tof32(HistB), hSob = f16tof32(HistB >> 16);
    float hw = ok ? min(1.0 - 1.0 / len, hMax) : 0.0;
    hw *= lerp(0.35, 1.0, knee);
    hw *= 1.0 - smoothstep(0.2, 0.6, disoc);
    // (1.3.11) corte instantaneo (0, sin transicion): salto de luma contra la anterior reproyectada, flujo, o borde de la imagen de ahora
    if (!movEst)
    {
        if ((hLuma > 0 && abs(lc - lr) > hLuma) || (hFlow > 0 && mvMax > hFlow) || (hSob > 0 && SobN.Load(int3(p, 0)).x > hSob)) hw = 0.0;
    }
    else
    {
        float sob = SobN.Load(int3(p, 0)).x;
        if ((hLuma > 0 && abs(lc - lr) > hLuma + 0.5 * gr) || (hFlow > 0 && mvMax > hFlow * 8.0) || (hSob > 0 && sob > hSob * 1.6)) hw = 0.0;
        else if (ok && disoc < 0.3)
        {
            // en movimiento (por encima del umbral de antes) un suelo de historia que baja con la velocidad y en los bordes fuertes
            float movT = hFlow > 0 ? saturate((mvMax - hFlow) / (hFlow * 6.0)) : 0;
            float suelo = lerp(0.55, 0.3, movT) * (hSob > 0 ? 1.0 - smoothstep(hSob, hSob * 1.6, sob) : 1.0) * lerp(0.35, 1.0, knee);
            if (mvMax > hFlow) hw = max(hw, min(suelo, hMax));
        }
        // poca historia: lo de ahora alisado con su vecindad (menos ruido nuevo cada imagen)
        n = lerp(n, m1, 0.6 * (1.0 - saturate(hw / 0.4)) * (1.0 - saturate(gr / 0.08)));
    }
    float4 r = lerp(n, h, hw);
    // (1.3.6, ronda 13, rt_limite) Limite de cambio por imagen: la historia (sin recortar, ya reproyectada) solo puede moverse Lim hacia lo de ahora. Con el
    // movimiento la historia se tira / se acorta y lo de ahora pasaba entero: cada variacion de la estimacion (bordes que reman medio pixel, la vecindad que
    // cambia) era un parpadeo. Asi los saltos sueltos se alisan en varias imagenes; lo que se mueve con el contenido no pierde nada (ya viene reproyectado)
    // y lo nuevo (destapado, corte: ok = falso, o salto fuerte de luma) entra directo.
    // (1.3.6, ghosting) el limite parte de la historia YA recortada (antes de la sin recortar: dejaba pasar justo la estela que el recorte quitaba) y
    // no se aplica con desoclusion ni movimiento rapido (alli lo de ahora entra directo)
    if (ok && Lim > 0 && jump < 0.5 && disoc < 0.3 && fast < (movEst ? 0.6 : 0.3) && lcm > 0.06)
        r = h + clamp(r - h, -Lim, Lim);
    if (Valid & 0x80000000u) r = clamp(r, vmin, vmax);   // (1.3.11) dentro de la envolvente 3x3 de lo de ahora: nada de N-1 se queda marcado
    Hist[p] = r;
    // (1.3.5) velocidad local SUAVIZADA en el tiempo (reproyectada; ~5 imagenes): con la de cada imagen la bajada del efecto al girar
    // iba y venia con el ruido de los vectores y era ella misma un parpadeo
    float spd = spPrev + (mvMax - spPrev) * (mvMax > spPrev ? 0.5 : 0.12);   // (1.3.6: baja deprisa al empezar a girar, vuelve despacio al parar: sin 'respirar')
    // The negative marker already distinguishes tracked scene pixels from
    // real UI. Its magnitude carries a one-frame recovery hint to Filter
    // when the projected material was masked in the last capture.
    // Require consecutive samples. On a stop or reversal a single
    // untracked mask must not dim a newly visible surface.
    float recover=ok ? smoothstep(1,2.8,prevHud.y)*smoothstep(.13,.5,prevHud.x)*(1-smoothstep(.021,.08,followError)) : 0;
    float world=-.015625-recover*.0625;
    Hud[p] = float4(movingPatch>.90 && hud<.1 ? world : hud, len, spd, toneN);
}";

        // 8. Filtro espacial que respeta los bordes (3x3 con paso 2-3 segun lo que lleva acumulado): peso por distancia, por parecido del
        // relieve y de la luma. Y aqui mismo (a la resolucion de trabajo, barato) el FACTOR final de la imagen: k = 1 - ao * oclusion + gi *
        // luz rebotada (menos en lo muy oscuro: no aplasta los negros), con el HUD y los bordes muy fuertes protegidos; sale k^(1/2,2) (con
        // gamma pura, (c^2,2 * k)^(1/2,2) = c * k^(1/2,2): la mezcla a 4K es una multiplicacion) y en a la luma de trabajo (para subir de
        // resolucion respetando los bordes). c0: ancho y alto de trabajo, depuracion | c1: fuerza AO, fuerza GI, fuerza total, proteger HUD
        // (1.3.12, GHOSTING) cuanto de cerca queda un borde: el maximo del relieve de alrededor (hasta 18 puntos), en dos pasadas (filas y
        // columnas) y SIN huecos. Antes el filtro miraba 8 direcciones a 5, 11 y 18 puntos: cada borde salia repetido a esas distancias (copias
        // fantasma de los trazos sobre las zonas lisas). c0: ancho, alto, 1 = filas (lee .y del relieve) / 0 = columnas (lee lo de las filas)
        public const string Dilate = @"
cbuffer C : register(b0) { uint WW, WH, Rows, P0; uint4 P1; uint4 P2; uint4 P3; }
Texture2D<float4> A : register(t0);
RWTexture2D<float> Dst : register(u0);
[numthreads(8, 8, 1)]
void main(uint3 id : SV_DispatchThreadID)
{
    if (id.x >= WW || id.y >= WH) return;
    int2 p = int2(id.xy), mx = int2(WW - 1, WH - 1), dir = Rows != 0 ? int2(1, 0) : int2(0, 1);
    float m = 0;
    [unroll] for (int d = -18; d <= 18; d++)
    {
        float k = abs(d);
        float w = k <= 5 ? 1.0 : k <= 11 ? lerp(1.0, 0.9, (k - 5) / 6.0) : lerp(0.9, 0.7, (k - 11) / 7.0);
        float4 v = A.Load(int3(clamp(p + dir * d, int2(0, 0), mx), 0));
        m = max(m, w * (Rows != 0 ? v.y : v.x));
    }
    Dst[p] = m;
}";

        // (1.3.12, MANCHAS / rt2, 'parece de baja resolucion') el factor es LUZ: no puede llevar el dibujo de la imagen a la resolucion de
        // trabajo (contornos negros escalonados de ~3 px de salida junto a cada borde y salpicado en las texturas). Se promedia (dos pasadas,
        // +-24 puntos, tomas apretadas cerca y separadas lejos): en lo LISO ancho (+-12 de desviacion) y solo con lo liso de luma casi igual;
        // en lo demas corto (rt_difusion puntos) y hasta con saltos de textura (< 0,12): la sombra queda blanda, con la misma fuerza media, y
        // solo respeta las siluetas de verdad (salto > 0,3). c0: ancho, alto, 1 = filas / 0 = columnas | c1.x: rt_difusion
        // t0 = lo que se promedia (rgb el factor, a la luma), t1 = relieve
        public const string Flat = @"
cbuffer C : register(b0) { uint WW, WH, Rows, P0; float Spread, Lo, Hi, P1; uint4 P2; uint4 P3; }
Texture2D<float4> A : register(t0);
Texture2D<float4> He : register(t1);
RWTexture2D<float4> Dst : register(u0);
[numthreads(8, 8, 1)]
void main(uint3 id : SV_DispatchThreadID)
{
    if (id.x >= WW || id.y >= WH) return;
    int2 p = int2(id.xy), mx = int2(WW - 1, WH - 1), dir = Rows != 0 ? int2(1, 0) : int2(0, 1);
    float4 c = A.Load(int3(p, 0));
    float liso = 1.0 - smoothstep(0.02, 0.06, He.Load(int3(p, 0)).y);
    float kd = Spread > 0 ? 0.5 / (Spread * Spread) : 1e3;
    float3 acc = 0; float ws = 0;
    [unroll] for (int k = -12; k <= 12; k++)
    {
        int d = k + (k * abs(k)) / 12;                 // 0, 1, 2, 3, 5, 7, 9, 11, 13, 15, 18, 21, 24
        float gap = 1.0 + abs(k) / 6.0;                // lo que representa cada toma
        int2 q = clamp(p + dir * d, int2(0, 0), mx);
        float4 v = A.Load(int3(q, 0));
        float dl = abs(v.a - c.a);
        float wl = exp(-d * d / 288.0) * exp(-dl * 22.0) * (1.0 - 0.95 * smoothstep(0.02, 0.06, He.Load(int3(q, 0)).y));
        float wd = exp(-d * d * kd) * (1.0 - smoothstep(Lo, Hi, dl));
        float w = gap * lerp(wd, wl, liso);
        acc += v.rgb * w; ws += w;
    }
    Dst[p] = float4(ws > 1e-4 ? acc / ws : c.rgb, c.a);
}";

        // (28-11, "el enhanced rt hace que zonas donde ya parpadean parpadeen mucho mas") El factor sale de la luma de ESTA imagen: donde la
        // captura ya parpadea (hierba, vallas, texturas finas con dientes) cada destello cambia el relieve y la sombra lo sigue en el mismo
        // sentido y la acumulacion tira la historia (la luma no casa): el factor tiembla, el doble que en lo estable (medido: en proporcion no
        // multiplica el parpadeo de la captura; es su propio temblor, que se suma). Aqui, despues de todo el filtrado: lo que
        // parpadea la entrada en este punto (cambio de la luma frente a la anterior reproyectada, sin contar lo que cambia la media de alrededor:
        // eso es contenido nuevo), recordado unas imagenes (sube deprisa, baja despacio); alli el factor se mezcla con el de la imagen anterior
        // reproyectado (no sigue al destello) y se baja algo el efecto. Con la imagen quieta y estable no cambia nada (peso 0).
        // c0: ancho, alto, FBW, FBH | c1: valida, peso maximo, umbral bajo y alto del parpadeo | c2: velocidad tope (px de trabajo), bajada
        public const string Estab = @"
cbuffer C : register(b0) { uint WW, WH, FBW, FBH; uint Valid; float K, Lo, Hi; float Vmax, Aten, P0, P1; uint4 P3; }
Texture2D<float4> Cur : register(t0);
Texture2D<float4> Prev : register(t1);
Texture2D<float> FlkP : register(t2);
Texture2D<float> Lc : register(t3);
Texture2D<float> Lp : register(t4);
Texture2D<float4> Mv : register(t5);
SamplerState L : register(s0);
RWTexture2D<float4> Out : register(u0);
RWTexture2D<float> Flk : register(u1);
[numthreads(8, 8, 1)]
void main(uint3 id : SV_DispatchThreadID)
{
    if (id.x >= WW || id.y >= WH) return;
    int2 p = int2(id.xy), mx = int2(WW - 1, WH - 1);
    float4 c = Cur.Load(int3(p, 0));
    if (Valid == 0 || (K <= 0 && Aten <= 0)) { Out[p] = c; Flk[p] = 0; return; }
    float2 pc = float2(p) + 0.5;
    float2 mv = Mv.SampleLevel(L, pc / 8.0 / float2(FBW, FBH), 0).xy;
    float2 pp = pc + mv;
    bool ok = pp.x >= 0.5 && pp.y >= 0.5 && pp.x <= WW - 0.5 && pp.y <= WH - 0.5;
    // Un borde recién visible no hereda ni el factor de sombra ni el parpadeo.
    if (!ok) { Out[p] = c; Flk[p] = 0; return; }
    float2 isz = 1.0 / float2(WW, WH), uvp = pp * isz;
    float lc = Lc.Load(int3(p, 0)), lr = Lp.SampleLevel(L, uvp, 0);
    float m = 0, mp = 0, lmin = 9, lmax = -9, patchError=0;
    float3 fmin = 9, fmax = -9;
    [unroll] for (int y = -1; y <= 1; y++) [unroll] for (int x = -1; x <= 1; x++)
    {
        int2 q = clamp(p + int2(x, y), int2(0, 0), mx);
        float l = Lc.Load(int3(q, 0)); m += l; lmin = min(lmin, l); lmax = max(lmax, l);
        float lp = Lp.SampleLevel(L, (pp + float2(x, y)) * isz, 0);
        mp += lp;
        patchError += min(.15,abs(l-lp));
        float3 f = Cur.Load(int3(q, 0)).rgb; fmin = min(fmin, f); fmax = max(fmax, f);
    }
    m /= 9; mp /= 9;
    // el cambio de este punto que la vecindad explica (la textura sigue ahi y sus puntos cambian); si cambia la media es otra cosa
    // Un cambio de luz en todo el bloque no es parpadeo de un píxel aislado.
    float change = abs(m - mp);
    if (lr < lmin - 0.04 || lr > lmax + 0.04 || change >= 0.12)
    {
        Out[p] = c; Flk[p] = 0; return;
    }
    float confidence = 1.0 - smoothstep(0.03, 0.12, change);
    float inst = max(abs(lc - lr) - 1.5 * change, 0.0);
    // En luz fija guardamos la diferencia con el factor recién emitido.
    // Valores negativos distinguen el residuo de la envolvente de ruido.
    // Si hay desoclusión o la señal cambia, no se reutiliza el residuo.
    // This field switches between signed residual and positive variance.
    // Linear interpolation across both encodings is not a valid history.
    float history = FlkP.Load(int3(clamp(int2(pp),int2(0,0),mx),0));
    float fp = max(0,history);
    float fe = confidence * lerp(fp, inst, inst > fp ? 0.5 : 0.12);
    float s = smoothstep(Lo, Hi, fe);
    float slow = 1.0 - smoothstep(0.5 * Vmax, Vmax, length(mv));
    float4 h = Prev.SampleLevel(L, uvp, 0);
    // El relieve estimado puede variar aunque la señal no lo haga.
    // Promediar el factor de luz, nunca el color de la captura.
    float3 delta = abs(h.rgb-c.rgb);
    float drift = max(delta.r,max(delta.g,delta.b));
    float sameSurface = (1-smoothstep(.012,.065,max(change,abs(lc-lr))))
        * (1-smoothstep(.025,.11,abs(h.a-lc)));
    float range = 1-smoothstep(.052,.15,drift);
    float keep = sameSurface*range;
    float w = K * max(s*range,.87*keep) * slow * confidence;
    float eps = lerp(.016,.052,keep);
    h.rgb = clamp(h.rgb, fmin - eps, fmax + eps);
    float3 energy = float3(.2126,.7152,.0722);
    float previous = history+1;
    float stepNow = dot(c.rgb-h.rgb,energy);
    bool steady = keep>.96 && slow>.92 && K>0 && fe<Lo;
    bool tracked = steady && abs(previous)<.064;
    // Un cambio sostenido sí debe pasar. Si la iluminación alterna de signo
    // con la misma superficie, cancelar el vaivén solo en la luminancia.
    float repeat = tracked && previous*stepNow>0 ? smoothstep(.003,.022,abs(previous)) : 0;
    // Keep fine relief from sparkling under subpixel camera motion or small
    // capture noise. A sustained ramp and a changed surface continue to pass.
    float phaseShift = smoothstep(.15,.80,length(mv));
    float jitter = max(phaseShift,smoothstep(.001,.005,fe));
    float continuity = sameSurface*(1-smoothstep(.085,.15,drift))*slow*confidence;
    // A small oscillating residual may survive the spatial clamp when a
    // subpixel pan alternates the sampling phase. Stabilize the light factor
    // only, retaining the current capture and the response to a real ramp.
    float noisyBlend = jitter*(1-repeat);
    float protection=smoothstep(.245,.31,min(lc,lr))*(1-smoothstep(.045,.11,patchError/9));
    float residual = smoothstep(.008-.003*protection,.028-.006*protection,drift)*(1-smoothstep(.062,.11,drift));
    // Increase retention only on tracked midtones. Near black, small
    // exposure and quantization steps are more reliable in the current
    // frame than in a stretched ramp of old brightness.
    float stableWeight=K*(1+(.085+.035*protection)*residual*noisyBlend*phaseShift);
    w = lerp(w,min(max(K,.94),stableWeight)*continuity,noisyBlend);
    // El tapiz de detalles cambia de fase durante cada giro. Si la
    // vecindad reproyectada aún coincide, estabilizar el factor y dejar
    // intactos los píxeles de la captura. Cortes y oclusiones no heredan luz.
    float reliable = (1-smoothstep(.011,.05,patchError/9)) *
                     (1-smoothstep(.021,.088,abs(lc-lr))) * slow * confidence;
    float lighting = 1-smoothstep(.10,.19,drift);
    float panWeight = reliable * lighting * max(phaseShift,smoothstep(.002,.006,fe));
    // En un paneo lento bien resuelto ya se aplica la compensación de
    // fase. Reservar la protección extra para el ruido y los giros.
    float noiseOrTurn = max(1-phaseShift,smoothstep(.007,.018,patchError/9));
    w = max(w,min(.93,K*1.08)*panWeight*noiseOrTurn);
    // El parpadeo más visible es el destello aislado en la penumbra
    // al cambiar de dirección. Limitar su primer paso, sin arrastrar
    // sobre un borde recién descubierto o un cambio sostenido de luz.
    float unstable = smoothstep(.032,.094,drift) * (1-smoothstep(.107,.20,drift));
    float safety = (1-smoothstep(.25,.55,m)) * reliable * unstable * (1-repeat) * saturate(K*1.2) * noiseOrTurn;
    float3 r = lerp(c.rgb,h.rgb,w*(1-(.5-.30*jitter)*repeat));
    r = lerp(r,h.rgb+clamp(r-h.rgb,-.014,.014),safety);
    if (tracked && previous*stepNow<0)
    {
        float mid = .5*(dot(c.rgb+h.rgb,energy)+previous);
        float flip = smoothstep(.003,.014,abs(stepNow-previous))*saturate(K*1.1);
        r += clamp(mid-dot(r,energy),-.025,.025)*flip;
    }
    r = lerp(r, 1.0, Aten * smoothstep(Hi, 4.0 * Hi, fe)*(1-max(keep,panWeight)));
    // Si la zona acaba de quedarse sin relieve, no arrastrar la iluminación
    // de lo que había antes. La comprobación incluye los nueve vecinos.
    float3 extent = max(abs(fmin-1),abs(fmax-1));
    float evidence = max(extent.r,max(extent.g,extent.b));
    float erase = (1-smoothstep(.0001,.0015,evidence)) * smoothstep(.010,.045,drift);
    r = lerp(r,c.rgb,erase*(1-smoothstep(.004,.010,lmax-lmin)));
    Flk[p] = steady ? clamp(dot(c.rgb-r,energy),-.062,.062)-1 : fe;

    Out[p] = float4(r, c.a);
}";

        public const string Filter = @"
cbuffer C : register(b0) { uint WW, WH, DbgF; float Tope; float Ao, Gi, Str, HudOn; float Refl, RRange, Tint, Giro; float EdgeK, StepMax; float Borde, GiroV; }   // (1.3.7) EdgeK, StepMax: antes FBW / FBH (sin uso)
Texture2D<float4> Hist : register(t0);
Texture2D<float4> He : register(t1);
Texture2D<float4> Col : register(t2);
Texture2D<float4> Hud : register(t3);
Texture2D<float4> CCol : register(t4);
Texture2D<float4> Mv : register(t5);
Texture2D<float> Dil : register(t6);
Texture2D<float4> PrevR : register(t7);
SamplerState L : register(s0);
RWTexture2D<float4> Out : register(u0);
RWTexture2D<float4> OutR : register(u1);
[numthreads(8, 8, 1)]
void main(uint3 id : SV_DispatchThreadID)
{
    if (id.x >= WW || id.y >= WH) return;
    int2 p = int2(id.xy);
    uint Dbg = DbgF & 3; bool HaloOn = (DbgF & 256) != 0, Halo2 = (DbgF & 32) != 0;   // (29-11, agente 2002: bit 32 = rt_halo=2)   // (2.1.2: & 15, sin rt_rodilla_media -16- ni los bits 6-7 de rt_oscuro_auto)
    float4 he0 = He.Load(int3(p, 0));
    float4 c0 = Col.Load(int3(p, 0));
    float h0 = he0.x, l0 = c0.a;
    // Never switch footprints when reprojection fails. The history weight already
    // tracks disocclusions. Alternating taps made still lit detail shimmer.
    int st = max(1, (int)StepMax - 1);
    float sg = 0, fineRough = 0;
    {
        int2 mx = int2(WW - 1, WH - 1);
        float a0 = Col.Load(int3(clamp(p + int2(-1, -1), int2(0, 0), mx), 0)).a, a1 = Col.Load(int3(clamp(p + int2(0, -1), int2(0, 0), mx), 0)).a, a2 = Col.Load(int3(clamp(p + int2(1, -1), int2(0, 0), mx), 0)).a;
        float b0 = Col.Load(int3(clamp(p + int2(-1, 0), int2(0, 0), mx), 0)).a, b2 = Col.Load(int3(clamp(p + int2(1, 0), int2(0, 0), mx), 0)).a;
        float d0 = Col.Load(int3(clamp(p + int2(-1, 1), int2(0, 0), mx), 0)).a, d1 = Col.Load(int3(clamp(p + int2(0, 1), int2(0, 0), mx), 0)).a, d2 = Col.Load(int3(clamp(p + int2(1, 1), int2(0, 0), mx), 0)).a;
        float gx = (a2 + 2 * b2 + d2) - (a0 + 2 * b0 + d0), gy = (d0 + 2 * d1 + d2) - (a0 + 2 * a1 + a2);
        sg = sqrt(gx * gx + gy * gy);
        // Un Sobel pequeño no implica una superficie lisa: los granos
        // y las juntas opuestas se cancelan en la primera derivada.
        float4 lap = abs(float4(b0+b2,a1+d1,a0+d2,a2+d0)-2*l0);
        fineRough = dot(lap,.125);
    }
    float kE = EdgeK * (1.0 + 3.0 * smoothstep(0.05, 0.3, sg));
    float4 acc = 0; float ws = 0; float lsum = 0, floorSqr = 0, variation = 0;
    [unroll] for (int y = -1; y <= 1; y++) [unroll] for (int x = -1; x <= 1; x++)
    {
        int2 q = clamp(p + int2(x, y) * st, int2(0, 0), int2(WW - 1, WH - 1));
        float lq = Col.Load(int3(q, 0)).a;
        lsum += lq;
        variation += min(.08,abs(lq-l0));
        if (y>=0) floorSqr += (lq-l0)*(lq-l0);
        float lm = Col.Load(int3(clamp(p + int2(x, y) * st / 2, int2(0, 0), int2(WW - 1, WH - 1)), 0)).a;
        float w = exp(-0.5 * (x * x + y * y)) * exp(-abs(He.Load(int3(q, 0)).x - h0) * 6.0 * kE) * exp(-(abs(lq - l0) + abs(lm - l0)) * 10.0 * kE) * (1.0 - smoothstep(0.05, 0.12, max(abs(lq - l0), abs(lm - l0))));
        acc += Hist.Load(int3(q, 0)) * w; ws += w;
    }
    float4 f = acc / max(ws, 1e-4);
    float hud = 0, recovering=0;
    [unroll] for (int k = 0; k < 5; k++)
    {
        int2 o = k == 0 ? int2(0, 0) : int2(k & 1 ? 2 : -2, k & 2 ? 2 : -2);
        float mask=Hud.Load(int3(clamp(p + o, int2(0, 0), int2(WW - 1, WH - 1)), 0)).x;
        hud=max(hud,mask);
        recovering=max(recovering,-mask);
    }
    float scene = 1 - HudOn * smoothstep(0.20,0.54,hud);
    [branch] if (scene<=0 && Dbg==0)
    {
        Out[p]=float4(1,1,1,l0);
        OutR[p]=0;
        return;
    }
    float prot = scene * (1 - 0.7 * smoothstep(0.22, 0.45, he0.y));
    // (1.3.5: muchos fallos al mover la camara) Al girar / panear rapido el relieve estimado cambia de una imagen a otra (paralaje, lo que
    // entra en pantalla) y el efecto fuerte se ve temblar y arrastrarse: se baja con la velocidad local suavizada en el tiempo (paso 7, px
    // de trabajo por imagen; 6 = ~18 px a 4K: nada; 30 = ~90 px a 4K, giro normal a 30/s: -Giro). Quieto o andando despacio queda entero.
    if (Giro > 0)
    {
        float vm = 0;
        [unroll] for (int k9 = 0; k9 < 5; k9++)
        {
            float2 o9 = k9 == 0 ? float2(0, 0) : float2(k9 & 1 ? 24 : -24, k9 & 2 ? 24 : -24);
            vm += 0.2 * Hud.SampleLevel(L, (float2(p) + 0.5 + o9) / float2(WW, WH), 0).z;
        }
        prot *= 1 - Giro * smoothstep(GiroV, GiroV * 5.0, vm);   // (1.3.6: GiroV 6 -> 4 px de trabajo: empieza a bajar antes, en los paneos lentos)
    }
    // (1.3.6, ronda 13, rt_borde) Sin profundidad ni normales, el 'relieve' de una zona LISA (el capó rojo de un coche junto a una carretera clara, una
    // pared de un solo color) sale de ser mas oscura o clara que lo que la rodea: salian MANCHAS blandas sobre superficies planas, que se mueven distinto
    // al contenido al girar. Un contacto real es un borde: el efecto solo vale cerca de un borde / de detalle (desvanece a ~13 px de trabajo de el).
    if (Borde > 0)
    {
        float es = he0.y;
        [unroll] for (int kb = 0; kb < 8; kb++)
        {
            float2 db = float2(cos(kb * 0.785398), sin(kb * 0.785398));
            es = max(es, He.Load(int3(clamp(p + int2(round(db * 3.0)), int2(0, 0), int2(WW - 1, WH - 1)), 0)).y);
        }
        float en = Dil.Load(int3(p, 0));   // (1.3.12: continuo, sin copias; paso Dilate)
        // (1.3.13, con rt_siluetas) con suelo: de 'nada' a 'todo' en el umbral se veian parches de carretera / pared con y sin efecto
        bool suave = (DbgF & 512) != 0;
        prot *= lerp(1.0, lerp(suave ? 0.45 : 0.0, 1.0, smoothstep(suave ? 0.012 : 0.025, 0.09, en)), Borde);
        // (texto / iconos / HUD: trazos muy contrastados y finos; aunque la mascara de HUD aun no se haya aprendido -camara quieta- no reciben sombra a su alrededor)
        prot *= 1.0 - 0.7 * Borde * smoothstep(0.25, 0.5, es);
    }
    float yl = dot(c0.rgb, float3(0.2126, 0.7152, 0.0722));        // luma lineal de aqui
    float kneeT = (DbgF >> 24) > 0 ? (DbgF >> 24) * 0.001 : 0.06;   // (29-11, rt_rodilla en milesimas; 0 = 0,06 como antes)
    // (29-11, rt_rodilla_media) la rodilla con la luma media de alrededor (9 tomas), no la de este punto: en lo oscuro el ruido del video hacia
    // que cada punto entrara y saliera de la rodilla de una imagen a otra (el temblor que subia con rt_rodilla 0,02)
    float ykn = (DbgF & 16) != 0 ? pow(saturate(lsum / 9.0), 2.2) : yl;
    // (2.1.2, rt_oscuro_auto 1-3; 'que en juegos oscuros como Bloodborne se note mas') la rodilla y la luz rebotada RELATIVAS a lo que hay
    // alrededor (como el ojo, o la exposicion de la luz indirecta de otros RT de pantalla): la luma media de una zona ancha (9 tomas del color
    // grueso a +-1/8 de la imagen) baja la rodilla en una escena oscura entera (nunca por debajo de 0,004: el negro de verdad sigue sin efecto)
    // y sube la luz rebotada hasta x1,5 / x2 / x2,6 donde todo es oscuro. En una escena con luz normal no cambia nada
    uint oscA = (DbgF >> 6) & 3;
    float giExp = 1.0;
    if (oscA > 0)
    {
        float la = 0;
        float2 uvc = (float2(p) + 0.5) / float2(WW, WH);
        [unroll] for (int ka = 0; ka < 9; ka++)
            la += CCol.SampleLevel(L, uvc + float2((ka % 3) - 1, (ka / 3) - 1) * 0.125, 0).a;
        float laL = pow(saturate(la / 9.0), 2.2);
        float rel = oscA == 1 ? 0.7 : oscA == 2 ? 0.5 : 0.35;
        kneeT = min(kneeT, max(0.004, laL * rel));
        // (la luz rebotada x giExp solo con 2-3: medido en Witcher 3 de noche, con ella el lado claro de los bordes ganaba > 4 niveles -halo-)
        giExp = oscA == 1 ? 1.0 : clamp(0.05 / max(laL, 0.005), 1.0, oscA == 2 ? 1.5 : 2.0);
        // (con la rodilla mas baja, en lo muy oscuro el ruido del video hacia entrar y salir cada punto: la rodilla con la luma media de
        // alrededor, como rt_rodilla_media; medido en Witcher 3 de noche: el temblor relativo 0,32 -> ver CHANGELOG 2.1.2)
        ykn = pow(saturate(lsum / 9.0), 2.2);
    }
    float knee = smoothstep(0.0, kneeT, ykn);                          // (1.3.7) soft-knee de la luminancia por debajo de 0,06
    // (1.3.11, rt_halo; RT139) sin profundidad, junto a una silueta la rampa del relieve estimado oscurece (o levanta) el LADO CLARO y LISO del borde:
    // el halo. lado = lo liso de aqui con algo mucho mas oscuro a <= 16 px de trabajo; sil = algo oscuro rodeado de claro y liso (cielo / neblina):
    // ahi la luz rebotada del cielo lo aclaraba y lo teñia. Lo texturado y lo lejos de bordes fuertes no cambia
    float lado = 0, sil = 0;
    if (HaloOn)
    {
        float mn = l0, sky = 0;
        static const float2 D8[8] = { float2(1, 0), float2(0.7, 0.7), float2(0, 1), float2(-0.7, 0.7), float2(-1, 0), float2(-0.7, -0.7), float2(0, -1), float2(0.7, -0.7) };
        [unroll] for (int k = 0; k < 8; k++)
        {
            [unroll] for (int j = 0; j < 3; j++)
            {
                int2 q = clamp(p + int2(round(D8[k] * (j == 0 ? 4.0 : j == 1 ? 9.0 : 15.0))), int2(0, 0), int2(WW - 1, WH - 1));
                float lq = Col.Load(int3(q, 0)).a;
                mn = min(mn, lq);
                if (lq > l0 + 0.10 && lq > 0.40 && He.Load(int3(q, 0)).y < 0.035) sky += 1.0 / 24.0;
            }
        }
        // (solo cielo / fondo claro de verdad: claro, liso y con mucho contraste; en lo demas el efecto se queda como estaba)
        lado = (1.0 - smoothstep(0.02, 0.05, he0.y)) * smoothstep(0.28, 0.45, l0 - mn) * smoothstep(0.52, 0.66, l0);
        if (Halo2)
        {
            // (29-11, agente 2002, rt_halo=2) medido (GTA V, Fallout 4): el halo que quedaba era OCLUSION en el lado claro y liso de siluetas de contraste
            // medio (cielo con neblina sobre arboles, colinas): fuera del umbral de arriba (0,28 de salto, luma > 0,52). Con salto desde 0,15 y luma
            // desde 0,35, y mirando tambien a 22 puntos
            float mn2 = mn;
            [unroll] for (int k2 = 0; k2 < 8; k2++)
                mn2 = min(mn2, Col.Load(int3(clamp(p + int2(round(D8[k2] * 22.0)), int2(0, 0), int2(WW - 1, WH - 1)), 0)).a);
            lado = max(lado, (1.0 - smoothstep(0.02, 0.05, he0.y)) * smoothstep(0.15, 0.30, l0 - mn2) * smoothstep(0.35, 0.50, l0));
        }
        sil = smoothstep(0.25, 0.5, sky);
    }
    float aoK = Ao * (0.1 + 0.9 * knee);                             // lo muy oscuro: poca oclusion (no aplasta los negros)   // (1.3.7: 0,3 + 0,7 x 0,002-0,04 -> 0,1 + 0,9 x 0-0,06)
    // (25-11) lo muy claro y liso (cielo, nubes, lamparas) no recibe sombra: con la fuerza de la 1.3.4 el cielo salia con manchas oscuras
    aoK *= 1 - smoothstep(0.22, 0.55, yl) * (1 - smoothstep(0.03, 0.09, he0.y));
    aoK *= 1.0 - lado;   // (1.3.11, rt_halo)
    // (1.3.4) la luz rebotada llega con signo (rel - 1). (25-11) Antes entraba entera como luz: levantaba las sombras hasta x2 y la imagen
    // salia lavada y plana (las sombras del juego aclaradas, -16 en los claros, +7 en los medios). Ahora: la LUZ que aporta es poca y
    // acotada (solo en la sombra, hasta +30 %) y lo que se ve es el COLOR que tiñe lo de al lado (sin cambiar su luz); nunca oscurece.
    float3 gi = f.rgb;
    float sombra = 1 - 0.75 * smoothstep(0.1, 0.5, yl);
    float giL = dot(max(gi, 0), float3(0.2126, 0.7152, 0.0722));
    float giS = dot(gi, float3(0.2126, 0.7152, 0.0722));
    float3 giC = clamp(gi - giS, -0.3, 0.3);                        // el tinte (color de lo de al lado respecto al de aqui)   // (1.3.6: +-0,2 -> +-0,3: rebotes de color mas visibles)
    float3 giK = (0.45 * min(giL * giExp, 1.0) * sombra).xxx + giC * Tint * (0.5 + 0.5 * sombra);   // (1.3.6: luz rebotada en sombra 0,3 -> 0,45)   // (2.1.2: x giExp, rt_oscuro_auto)
    giK *= 0.2 + 0.8 * knee;   // (1.3.7) la luz rebotada tampoco levanta los negros
    giK = giK * (1.0 - lado);
    giK = lerp(giK, min(giK, 0.0), sil);   // (1.3.11) silueta contra el cielo: la luz rebotada no la aclara
    float3 k3 = max(1 - aoK * f.a + Gi * giK, 1.0 - Tope);   // (1.3.6: Tope 0,35; antes 0,6: sin bandas muy oscuras junto a siluetas)   // (25-11: nunca mas de un 60 % mas oscuro: sin manchas negras en armas / objetos cercanos)
    // (1.3.6, 'que se note') contraste local: lo que sobresale / esta mas iluminado que su entorno (relieve > 0) gana luz y lo hundido la pierde; los
    // claros fuertes casi no lo reciben (sin quemar) y el factor total sigue acotado por Tope y por 1,3
    // (1.3.13, rt_realce en los bits 17-23 de DbgF, en centesimas) de serie 0: aclaraba cada piedra y oscurecia cada junta segun el relieve
    // estimado por el brillo, a la resolucion de trabajo: manchas claras que se veian como imagen de poca resolucion
    float cl = ((DbgF >> 17) & 127) * 0.01 * he0.x * (1.0 - smoothstep(0.55, 0.9, yl)) * (1.0 - lado);
    k3 *= 1.0 + (cl > 0 ? cl * (1.0 - sil) : cl);
    k3 = clamp(k3, 1.0 - Tope, 1.3);
    // (1.3.13, rt_contorno en los bits 10-16 de DbgF, en centesimas) justo en la silueta (salto grande en este punto o en los de al lado) el factor
    // no oscurece: el punto intermedio del borde salia 'hundido' respecto a su vecino claro y dibujaba un contorno negro alrededor de todo
    float ctk = ((DbgF >> 10) & 127) * 0.01;
    if (ctk > 0)
    {
        float em = he0.y;
        int2 mx2 = int2(WW - 1, WH - 1);
        em = max(em, max(He.Load(int3(clamp(p + int2(1, 0), int2(0, 0), mx2), 0)).y, He.Load(int3(clamp(p - int2(1, 0), int2(0, 0), mx2), 0)).y));
        em = max(em, max(He.Load(int3(clamp(p + int2(0, 1), int2(0, 0), mx2), 0)).y, He.Load(int3(clamp(p - int2(0, 1), int2(0, 0), mx2), 0)).y));
        k3 = lerp(k3, max(k3, 1.0), ctk * smoothstep(0.12, 0.28, em));
    }
    // Broad relief follows the light field instead of the dilation of very fine
    // edges. Keep this term independent of that mask on dark, smooth surfaces.
    float2 uvLight = (float2(p)+0.5) / float2(WW,WH);
    float2 delta = max(3.0, WH*0.022) / float2(WW,WH);
    float4 wide = 0;
    float4 slopes = 0;
    float env = 0, contactShadow = 0;
    [unroll] for (int j=0; j<4; ++j)
    {
        float2 offset = float2(j<2 ? (j==0 ? 1 : -1) : 0, j>=2 ? (j==2 ? 1 : -1) : 0) * delta;
        float4 tap = CCol.SampleLevel(L,uvLight+offset,0);
        float diff = tap.a-l0;
        float local = 1.0-smoothstep(0.14,0.37,abs(diff));
        float wLight = local * (j==3 ? 1.35 : j==2 ? 0.65 : 1.0);
        // Use the short-range relief to estimate a local normal. Weight
        // samples by material continuity to prevent rims on sky silhouettes.
        float4 nearH = He.SampleLevel(L, uvLight + offset*0.52, 0);
        slopes[j] = clamp(nearH.x-h0,-.16,.16)*local*(1.0-smoothstep(.12,.32,nearH.y));
        env += wLight;
        wide += tap*wLight;
        contactShadow += max(0.0,diff-0.012)*wLight;
    }
    wide = (wide + c0) / (env+1.0);
    float lbase = 0.65*wide.a+0.35*(lsum/9.0);
    float relief = clamp(he0.x * 2.45 + (l0-lbase) * 0.85, -0.22,0.22);
    // The local light direction comes from two large luminance gradients.
    // Sides facing a light receive diffuse energy, recesses retain contact shadow.
    float2 dz = slopes.yw-slopes.xz;
    float3 normal = normalize(float3(dz,.22));
    float3 light = normalize(float3(he0.zw + float2(0,-.085),.33));
    float slope = clamp(dot(normal,light)-light.z,-.5,.5);
    float cavity = max(0.0,dot(slopes,0.25));
    float3 yWeights = float3(0.2126,0.7152,0.0722);
    float wideY = dot(wide.rgb,yWeights);
    float3 reflected = clamp(((wide.rgb-wideY)-(c0.rgb-yl))/(0.10+wideY),-0.42,0.42);
    float shadows = min(0.20,contactShadow*0.37 + 0.15*sqrt(saturate(f.a)) + .70*cavity);
    float3 fill = (0.32*max(wide.a-l0,0.0) + 0.22*min(giL,0.6)) + Tint*0.46*reflected;
    float3 bounce = fill * (1.0-smoothstep(0.30,0.86,l0)) * (1.0-sil);
    float depth = smoothstep(0.025,0.13,l0)*(1.0-smoothstep(0.72,0.97,l0));
    float material = scene * depth * (1.0-0.82*smoothstep(0.11,0.36,he0.y)) * (1.0-lado);
    material *= 1.0-0.38*smoothstep(6.0,28.0,Hud.Load(int3(p,0)).z);
    float3 sculpt = (relief + slope*0.42 - shadows)*min(Ao*0.135,1.15) + bounce*min(Gi*0.52,1.28);
    float3 kk = lerp(1, k3, saturate(Str * prot));
    kk = clamp(kk + saturate(Str*material)*clamp(sculpt,-0.30,0.32),max(0.46,1.0-Tope),1.42);
    // Fade only newly exposed light. Keep the actual scene and HUD intact.
    float energy=abs(dot(kk-1.0,yWeights))*l0;
    float release=lerp(.034,.94,smoothstep(.021,.052,energy));
    kk=lerp(kk,1,release*HudOn*saturate((recovering-.015625)*16));
    // Las diferencias grandes de luminancia a mucha distancia no demuestran
    // relieve en este punto. Sobre paredes, niebla y fondos casi lisos no
    // proyectar la sombra ni la dominante de los objetos que pasan cerca.
    float supportHere = max(smoothstep(.022,.115,variation+.12*min(.15,sg)),
                           smoothstep(.024,.060,length(dz))*smoothstep(.08,.30,length(he0.zw)));
    float3 gain = kk-1;
    float peakGain = max(abs(gain.x),max(abs(gain.y),abs(gain.z)));
    float3 r = pow(1 + gain * (supportHere / (1 + .72*peakGain*peakGain)), 1.0 / 2.2);
    // Reflejo de pantalla. Sólo proyectar un borde horizontal sobre una zona
    // uniforme inferior. La interfaz, las bandas negras y la geometría con
    // movimiento propio no deben convertirse en un espejo.
    float4 rf = 0;
    float2 isz = 1.0 / float2(WW, WH);
    float2 center = float2(p) + 0.5;
    float v = center.y * isz.y;
    [branch] if (Refl > 0 && Dbg == 0 && v > 0.43 && l0 > 0.035 && l0 < 0.82 && scene > 0.05)
    {
        float speed = Hud.Load(int3(p, 0)).z;
        float flat = (1.0 - smoothstep(0.025, 0.075, abs(lsum / 9.0 - l0))) *
                     (1.0 - smoothstep(0.038, 0.13, max(he0.y, sg * 0.45)));
        float surface = flat * smoothstep(0.43, 0.61, v) * smoothstep(0.035, 0.095, l0)
                        * (1.0 - smoothstep(0.66, 0.82, l0)) * (1.0 - smoothstep(6.0, 27.0, speed));
        // Solo una región lisa y continua admite reflexión. Combinar el
        // relieve fino con el entorno inferior y lateral para no convertir
        // cada piedra de una calzada en un pequeño espejo independiente.
        float roughness = max(fineRough,sqrt(floorSqr*.20));
        surface *= 1-smoothstep(.0035,.018,roughness);
        // El grano de una captura oscura puede parecer pulido en un único
        // fotograma. Requerir una señal más limpia cuanto menor sea la luz.
        surface *= 1-(1-smoothstep(.13,.22,l0))*smoothstep(.0008,.0032,roughness);
        [branch] if (surface>.015)
        {
            float2 baseUV = center*isz;
            float2 offset = max(5.0,WH*.018)*isz;
            float4 a = Col.SampleLevel(L,baseUV+offset*float2(-1,.35),0);
            float4 b = Col.SampleLevel(L,baseUV+offset*float2(1,.35),0);
            float4 d = Col.SampleLevel(L,baseUV+offset*float2(-.43,1),0);
            float4 e = Col.SampleLevel(L,baseUV+offset*float2(.43,1),0);
            float4 dl = float4(a.a,b.a,d.a,e.a)-l0;
            float spreadL = sqrt(.25*dot(dl,dl));
            float3 chroma = abs(a.rgb+b.rgb+d.rgb+e.rgb-4*c0.rgb);
            float grain = max(spreadL,.13*max(chroma.r,max(chroma.g,chroma.b)));
            // Equal-luma mineral pigments can have opposing hues whose mean
            // cancels out. Test chroma variation in the existing receiver taps.
            float2 hueA = a.rb-a.g, hueB = b.rb-b.g;
            float2 hueD = d.rb-d.g, hueE = e.rb-e.g;
            float2 minerals = abs(hueA-hueB)+abs(hueD-hueE);
            grain = max(grain,.12*max(minerals.x,minerals.y)/(.12+yl));
            roughness = max(roughness,.64*grain);
            surface *= 1-smoothstep(.006,.026,grain);
        }
        [branch] if (surface > 0.015)
        {
            float rangePx = max(1.0, RRange * WH);
            float rise = max(1.0, rangePx / 16.0);
            float hit = -1;
            // Primero localizar el cambio de superficie y después refinar la
            // posición para que el reflejo no salte un paso entero al moverse.
            [loop] for (int j = 1; j <= 16; j++)
            {
                float y = center.y - j * rise;
                if (y < 0.36 * WH) break;
                float lq = Col.SampleLevel(L, float2(center.x,y) * isz, 0).a;
                if (abs(lq-l0)>.105) { hit=y; break; }
            }
            if (hit > 0)
            {
                float bottom = hit + rise;
                [unroll] for (int b = 0; b < 3; b++)
                {
                    float mid = 0.5 * (hit + bottom);
                    float lq = Col.SampleLevel(L, float2(center.x,mid) * isz, 0).a;
                    if (abs(lq-l0)>.105) hit=mid; else bottom=mid;
                }
                float dd = center.y - (hit + bottom) * 0.5;
                float dn = saturate(dd / rangePx);
                float2 mirror = float2(center.x, center.y - 2.0 * dd) * isz;
                float2 contact = float2(center.x, hit - 1.0) * isz;
                float2 side = float2(3.0 * isz.x, 0);
                float left = Col.SampleLevel(L, contact - side, 0).a;
                float right = Col.SampleLevel(L, contact + side, 0).a;
                // Un solo trazo vertical o una letra no forman una superficie.
                float support = smoothstep(.10,.19,min(abs(left-l0),abs(right-l0)));
                support *= smoothstep(.008,.028,(left-l0)*(right-l0));
                // No reflejar una pequeña mancha que comparte el color del
                // borde pero no la altura del contacto con el suelo.
                float2 beside = float2(max(5.0,WH*.016)*isz.x,0);
                float2 foot = float2(center.x, bottom+2.0)*isz;
                float2 floorL = float2(Col.SampleLevel(L,foot-beside,0).a,Col.SampleLevel(L,foot+beside,0).a);
                support *= 1-smoothstep(.012,.050,max(abs(floorL.x-l0),abs(floorL.y-l0)));
                float4 sourceMask = Hud.SampleLevel(L, mirror, 0);
                float4 lineMask = Hud.SampleLevel(L, contact, 0);
                float visible = 1.0 - smoothstep(0.15, 0.55, max(sourceMask.x, lineMask.x));
                visible *= 1.0 - smoothstep(2.0, 9.0, abs(sourceMask.z - speed));
                // Speed alone cannot distinguish an object travelling in the
                // opposite direction at the same speed as the camera.
                float2 flowSize = 8.0 * ceil(float2(WW,WH)/8.0);
                float3 floorMv = Mv.SampleLevel(L,center/flowSize,0).xyz;
                float3 sourceMv = Mv.SampleLevel(L,mirror*float2(WW,WH)/flowSize,0).xyz;
                float diffMv = length(floorMv.xy-sourceMv.xy);
                visible *= 1.0-smoothstep(3.0,11.0,diffMv);
                visible *= smoothstep(0.025, 0.085, mirror.y) * (1.0 - smoothstep(0.68, 1.0, dn));
                // The flat surface itself is the evidence. Applying the detail mask
                // here again erased reflections precisely on smooth floors.
                float flowError = max(floorMv.z,sourceMv.z);
                visible *= 1-smoothstep(.022,.11,flowError);
                // Incidencia más rasante cerca del horizonte. El ajuste es
                // un máximo, no la opacidad uniforme de un espejo.
                float grazing = saturate((1-v)/.57);
                float gloss = 1-smoothstep(.001,.016,roughness);
                float fresnel = (.19+.40*grazing*grazing)*(.42+.58*gloss);
                float amount = saturate(Refl)*surface*scene*visible*support*fresnel*(1-.69*dn);
                [branch] if (amount > 0.002)
                {
                    float radius = 1.0+5.0*dn+3.0*(1-gloss);
                    float2 spread = float2(0,radius*isz.y);
                    float3 sharp = Col.SampleLevel(L, mirror, 0).rgb;
                    float2 blurX = float2(.72*radius*isz.x,0);
                    float3 soft = CCol.SampleLevel(L,mirror,0).rgb*.36 +
                        (CCol.SampleLevel(L,mirror+spread,0).rgb+CCol.SampleLevel(L,mirror-spread,0).rgb+
                         CCol.SampleLevel(L,mirror+blurX,0).rgb+CCol.SampleLevel(L,mirror-blurX,0).rgb)*.16;
                    float3 rc = lerp(soft,sharp,.35*gloss*(1-dn));
                    rf = float4(rc * amount, amount);
                    // Reproject only current valid hits. The mask is never held
                    // across a missing contact, exposed surface, text or a cut.
                    float2 lastUV = (center+floorMv.xy)*isz;
                    [branch] if ((DbgF & 4) != 0 && all(lastUV>0) && all(lastUV<1))
                    {
                        float4 old = PrevR.SampleLevel(L,lastUV,0);
                        float3 prior = old.rgb / max(.002,old.a);
                        float3 dcol = abs(prior-rc);
                        float err = max(dcol.x,max(dcol.y,dcol.z));
                        float stable = (1-smoothstep(.06,.18,err))
                            * (1-smoothstep(.015,.09,max(floorMv.z,sourceMv.z)))
                            * (1-smoothstep(1.0,5.0,diffMv))
                            * (1-smoothstep(.18,.67,abs(old.a-amount)/amount));
                        float3 nearColor = clamp(prior,min(sharp,soft)-.042,max(sharp,soft)+.042);
                        // A smooth receiver with a stable source can integrate
                        // subpixel noise longer. Release on an illumination change.
                        float still=1-smoothstep(.010,.045,err);
                        rc = lerp(rc,nearColor,(.78+.115*still)*stable);
                        float catchUp=smoothstep(.15,.24,(amount-old.a)/amount)*smoothstep(.88,.97,gloss);
                        amount = lerp(amount,clamp(old.a,amount*.73,amount*1.21),(.68+.16*still)*stable*(1-catchUp));
                    // El reflejo ya confirmado sigue el movimiento. Si la
                    // compresión hace cruzar el umbral de rugosidad se exige
                    // continuidad antes de recuperar todo el brillo. El color
                    // es siempre el del impacto actual, sin cola al perderlo.
                        float rising=max(amount-old.a,0);
                        // Delay a new glint until a smooth reflecting surface survives
                        // more than one capture. A rough patch loses its reflection
                        // immediately, even when it was bright in the previous view.
                        float confirmed=smoothstep(.0038,.012,old.a*.36/max(Refl,.10));
                        float stability=1-smoothstep(.0013,.0045,roughness);
                        float trust=lerp(lerp(.002,.049,stability),.80,confirmed);
                        amount-=rising*(1-trust)*smoothstep(.15,.55,rising/max(.002,amount));
                        // Limit a rise in linear reflected light over dark rough patches.
                        // A missing contact still drops to zero immediately.
                        float risk=(1-smoothstep(.020,.065,yl))*smoothstep(.0014,.0032,roughness);
                        amount=lerp(amount,min(amount,old.a*1.12+.004),risk);
                        rf = float4(rc*amount,amount);
                    }
                }
            }
        }
    }
    OutR[p] = rf;
    if (Dbg == 1) r = (1 - f.a).xxx;
    else if (Dbg == 2) r = pow(saturate(0.5 + 0.5 * giK), 1.0 / 2.2);
    else if (Dbg == 3) r = (0.6 * (1 - prot)).xxx;
    Out[p] = float4(r, l0);
}";

        // 9. Mezcla en la imagen (inColor, resolucion de entrada, en su sitio): color x el factor, subido de la resolucion de trabajo con las
        // 4 muestras de alrededor pesadas por su parecido de luma con el pixel (sin halos: el efecto no cruza los bordes de los objetos).
        // c0: ancho y alto de la entrada, depuracion | c1: ancho y alto de trabajo como float, factor
        public const string Comp = @"
cbuffer C : register(b0) { uint FW, FH, Dbg, RefOn; float WWf, WHf, Sf, HudOn; float ChromaLo, ChromaHi, LiftRoom, SatUp; uint4 P4; }
Texture2D<float4> Filt : register(t0);
Texture2D<float4> Ref : register(t1);
Texture2D<float4> Mask : register(t3);
RWTexture2D<unorm float4> Dst : register(u0);
[numthreads(16, 8, 1)]
void main(uint3 id : SV_DispatchThreadID)
{
    if (id.x >= FW || id.y >= FH) return;
    float4 c = Dst[id.xy];
    // (1.3.13, 'parece de poca resolucion') el factor sale de las 9 muestras de alrededor con pesos suaves en el espacio, y la luma solo separa
    // los bordes de verdad (diferencia > 0,12). Antes, 4 muestras elegidas punto a punto por su luma: dentro de una textura cada punto cogia
    // un factor distinto y salian contornos escalonados y manchas (como pintado, a baja resolucion)
    // (rt2) pesos B-spline cuadratica: continuos al cambiar de muestra central (la gaussiana recortada daba un escalon cada punto de trabajo)
    float2 w = (float2(id.xy) + 0.5) * float2(WWf,WHf) / float2(FW,FH) - 0.5;
    int2 b = int2(floor(w + 0.5));
    float2 t = w - b;
    int2 mx = int2(WWf - 1, WHf - 1);
    // La difusión y el reescalado se hacen después del filtro. Impedir que
    // vuelvan a pintar texto, iconos o reflejos sobre el HUD ya protegido.
    float ui = 0;
    if (HudOn>0 && Dbg==0)
    {
        ui = smoothstep(.20,.54,Mask.Load(int3(clamp(b,int2(0,0),mx),0)).x);
        if (ui>=1) return;
    }
    float ly = dot(c.rgb, float3(0.2126, 0.7152, 0.0722));
    float3 acc = 0; float4 accR = 0; float ws = 0;
    // No source reflection exists above the horizon, including the 3x3 footprint.
    bool hasRefl = RefOn != 0 && b.y+1.5 > WHf*.43;
    [unroll] for (int y = -1; y <= 1; y++)
        [unroll] for (int x = -1; x <= 1; x++)
        {
            int3 q = int3(clamp(b + int2(x, y), int2(0, 0), mx), 0);
            float4 f = Filt.Load(q);
            float2 bs = float2(x == 0 ? 0.75 - t.x * t.x : 0.5 * (0.5 + x * t.x) * (0.5 + x * t.x), y == 0 ? 0.75 - t.y * t.y : 0.5 * (0.5 + y * t.y) * (0.5 + y * t.y));
            float k0 = bs.x * bs.y * (exp(-max(0, abs(f.a - ly) - 0.12) * 12.0) + 2e-3) + 1e-7;
            acc += f.rgb * k0; ws += k0;
            [branch] if (hasRefl)
            {
                float rangeWeight = 1.0 - smoothstep(0.045, 0.16, abs(f.a - ly));
                accR += Ref.Load(q) * (k0 * rangeWeight);
            }
        }
    float3 k = acc / ws;
    if (Dbg == 0)
    {
        // (rt2, 'cuerpos grises') con el color de ESTE punto, a la resolucion de entrada:
        // 1. el tinte del factor (lo que cambia el color: la luz rebotada) solo en lo neutro: en algo con color propio (piel, ropa, toldo) mover
        //    sus canales hacia el color de los vecinos le quitaba el suyo = gris
        float mxc = max(c.r, max(c.g, c.b)), mnc = min(c.r, min(c.g, c.b));
        float neutro = 1.0 - smoothstep(ChromaLo, ChromaHi, (mxc - mnc) / max(mxc, 0.08));
        float kl = dot(k, float3(0.2126, 0.7152, 0.0722));
        k = kl + (k - kl) * neutro;
        // 2. aclarar nunca recorta un canal: con el canal mas alto cerca del blanco, subia solo a los otros dos = lavado, blanquecino
        k = k <= 1.0 ? k : 1.0 + (k - 1.0) * saturate((1.0 - mxc) * LiftRoom);
    }
    float3 r = c.rgb * k;
    if (Dbg == 0 && SatUp > 0)
    {
        // 3. lo que aclara es luz que rebota SOBRE este color: sube tambien un poco su color (subir solo la luma se ve como un velo gris)
        float up = max(dot(k, float3(0.2126, 0.7152, 0.0722)) - 1.0, 0.0);
        float yr = dot(r, float3(0.2126, 0.7152, 0.0722));
        r = yr + (r - yr) * (1.0 + SatUp * up);
    }
    if (hasRefl)
    {
        float4 rr = accR / ws;
        // Color premultiplicado para no oscurecer los límites de la máscara.
        // Rampa continua en vez de un escalón de luz sobre negro.
        if (rr.a > .0007)
        {
            rr *= smoothstep(.0007,.005,rr.a);
            // Una silueta clara sobre gris plano no basta para deducir un
            // espejo. Acotar la luz añadida en la salida evita que al cruzar el
            // umbral de contacto se dibuje una franja gris que sigue a la cámara.
            float3 src = rr.rgb / max(rr.a,1e-5);
            float peak = max(src.r,max(src.g,src.b));
            float chroma = peak-min(src.r,min(src.g,src.b));
            float accent = max(smoothstep(.065,.24,chroma),smoothstep(.59,.93,peak));
            float3 reflected = pow(max(pow(saturate(r),2.2)*(1-rr.a)+rr.rgb,0),1.0/2.2);
            float3 delta = reflected-r;
            float peakDelta = max(abs(delta.r),max(abs(delta.g),abs(delta.b)));
            float budget = lerp(.001,.084,accent) * smoothstep(.045,.23,ly);
            r += delta*(budget/max(budget+peakDelta,1e-5));
        }
    }
    if (Dbg == 1 || Dbg == 2) r = k;
    else if (Dbg == 3) r = lerp(c.rgb, float3(1, 0, 0), k.x);
    Dst[id.xy] = float4(lerp(saturate(r),c.rgb,ui), c.a);
}";
    }
}
