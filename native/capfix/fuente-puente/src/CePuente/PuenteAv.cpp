// PuenteAv.cpp - (06-12-2026, 2.2.43, RPINTEGRADO) La imagen y el sonido de la PS5 por Remote Play, dentro de CePuentePs5.exe.
// El usuario: "veyra no incluye el remote integrado en su app?" -> "dale": Remote Play de la PS5 sin la app de Sony ni chiaki-ng.
// CePuentePs5 ejecutar --video 1: la sesion de libchiaki pide video (1080p / 60, HEVC si este PC lo decodifica, si no H.264) y sonido. Aqui:
//  - VIDEO: el H.264 / HEVC de la PS5 (Annex B, una imagen por llamada) a una cola; un hilo propio lo pasa al decodificador de Windows
//    (Media Foundation: msmpeg2vdec o la extension HEVC de Microsoft, modo de baja latencia) -> NV12 -> memoria compartida
//    "Local\CePuentePs5Video" (3 ranuras; el motor coge la ultima: src\Motor\Engine\PuenteSource.cs) y el evento "Local\CePuentePs5VideoEv".
//    Formato de la memoria: VidHdr abajo (el motor lo lee igual; version 2: con el color del SPS).
//  - SONIDO: Opus de la PS5 -> libopus (obj\opus, BSD) -> WASAPI compartido en la salida de sonido de Windows, con la cola corta (si pasa
//    de 80 ms se tira lo que llega: mejor un corte que retraso). Volumen con la orden "volumen N" (0-100).
// Codigo propio (no de Veyra). Va en el mismo exe que libchiaki (AGPL-3.0-only, ver CePuentePs5.cpp).
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mftransform.h>
#include <mferror.h>
#include <wmcodecdsp.h>
#include <codecapi.h>
#include <mmdeviceapi.h>
#include <audioclient.h>
#include <stdint.h>
#include <stdio.h>
#include <string>
#include <vector>
#include <deque>
#include <mutex>
#include <thread>
#include <condition_variable>
#include <opus.h>

#pragma comment(lib, "mfplat.lib")
#pragma comment(lib, "mfuuid.lib")
#pragma comment(lib, "wmcodecdspuuid.lib")
#pragma comment(lib, "ole32.lib")

void AvLog(const char* nivel, const std::string& msg);   // (CePuentePs5.cpp: a chiaki.log)

// ------------------------------------------------------------------------------------------------ memoria compartida
#pragma pack(push, 8)
struct VidSlot { volatile LONG64 seq; LONG64 qpc; uint32_t w, h, pitch, fmt; };
struct VidHdr
{
    uint32_t magic, version, nslots, slotBytes;
    volatile LONG latest, reading, writerPid, frames;
    VidSlot slot[3];
    // (version 2, Playnido 10-12-2026) el color segun el SPS de la PS5 (su VUI), para que el motor pase NV12 -> RGB con la matriz y el
    // rango que de verdad lleva la imagen (antes el motor suponia siempre BT.709 limitado): bit 0 = el SPS dice el rango, bit 1 = rango
    // completo, bit 2 = matriz BT.601, bit 3 = BT.2020, bits 8-15 = matrix_coefficients tal cual. 0 = no lo dice (BT.709 limitado)
    volatile LONG color;
};
#pragma pack(pop)
static const uint32_t kMagic = 0x31564543;   // "CEV1"
static const uint32_t kDataOff = 4096;
static const uint32_t kSlotBytes = 3840u * 2160u * 3u / 2u;   // (hasta 4K NV12)
static HANDLE g_map, g_ev;
static VidHdr* g_hdr;
static uint8_t* g_base;
static LONG64 g_seq;
// (10-12-2026, revision) ¿la memoria compartida sigue siendo de este puente? Tiene nombre fijo: tras AvSuelta (el puente se cierra y la
// sesion aun tarda en pararse) o con un puente nuevo que ya hizo AvIniciar (memset y su pid), este no debe escribir mas en ella
static bool EsMia() { return g_hdr && g_hdr->writerPid == (LONG)GetCurrentProcessId(); }

// ------------------------------------------------------------------------------------------------ decodificador
static IMFTransform* g_mft;
static IMFSample* g_out;      // (la muestra de salida, si el decodificador no las da)
static DWORD g_outSize;
static UINT32 g_w, g_h, g_hAl; static LONG g_stride;
static LONGLONG g_t;
static std::mutex g_vmx;      // (el decodificador: lo usa el hilo de decodificar; AvReiniciar lo rehace)
static int g_errores;
// (Playnido 10-12-2026, el usuario: «se sigue viendo borroso») HEVC (H.265): con los mismos Mbps la PS5 da bastante mas detalle que en
// H.264 (sobre todo con movimiento, que es donde se emborronaba). Solo si Windows lo decodifica: extension «Extensiones de video HEVC»
// de Microsoft (viene en muchos PC; sin ella no hay HEVC en Windows 10 / 11). Si el decodificador HEVC no saca imagen con lo que manda la
// PS5, AvHevcFallo() lo dice y la sesion se vuelve a abrir en H.264 (ya no se pide HEVC en toda la ejecucion)
static bool g_hevc;
static volatile LONG g_hevcMal;
static int g_hevcDisp = -1;               // -1 sin mirar, 0 no, 1 si (AvHevcDisponible)
static int g_entradas, g_salidas;         // (de esta sesion: para ver si el HEVC saca imagen)
static const UINT32 kEntW = 1920, kEntH = 1080;   // (lo que se pide a la PS5; si manda otro tamaño, el decodificador avisa con STREAM_CHANGE)

template <class T> static void Rel(T*& p) { if (p) { p->Release(); p = nullptr; } }

// ---- (Playnido 10-12-2026, el usuario: «se sigue viendo borroso» y, el dia antes, «la calidad es pesima y va fatal») decodificar en un
// hilo propio. Antes se decodificaba DENTRO de la llamada de libchiaki, en su hilo de red (el que vacia el socket): 9 ms de media y hasta
// 18 por imagen (medido aqui: 1080p a 30 Mbps con el decodificador de Windows). Mientras, la PS5 manda la imagen siguiente de golpe y el
// socket (libchiaki le da 100 KB de cola) se llenaba: paquetes perdidos -> FEC sin arreglo («FEC failed», en rafagas) -> libchiaki
// tira las imagenes hasta una IDR (~120 ms de imagen congelada cada vez: 77 en 3 minutos el 10-12) y la PS5, al ver perdidas, baja la
// calidad. Ahora el hilo de red solo copia la imagen a esta cola y vuelve (y CePuentePs5.cpp agranda la cola del socket)
static std::mutex g_qmx;
static std::condition_variable g_qcv;
static std::deque<std::vector<uint8_t>> g_cola;
static std::thread g_hilo;
static bool g_hiloFin, g_ocupado, g_saltaHastaClave;
static const size_t kColaMax = 20;        // (~1/3 s: si el decodificador se queda tan atras, mejor saltar a la siguiente imagen completa
                                          //  -un corte de ~120 ms- que jugar con un retraso que no para de crecer)
static void (*g_pideIdr)();               // (CePuentePs5.cpp: pide una IDR a la PS5 en la sesion abierta)
// lo que se escribe en chiaki.log cada 10 s con imagen: imagenes/s, Mbps, lo que tarda decodificar, la cola y lo perdido segun libchiaki
static struct { DWORD desde; long long bytes; int img, perdidas, recuperadas, tiradas, colaMax, msN; double msSum, msMax; } g_est;

// ---- (Playnido 10-12-2026) el SPS de la PS5: tamaño, perfil y su VUI (rango y matriz de color). libchiaki le pide a la PS5
// «yuvCoefficient: bt601» y el motor convertia siempre como BT.709: con el SPS se sabe lo que de verdad llega (y queda en chiaki.log)
struct Bits
{
    std::vector<uint8_t> b; size_t pos; bool mal;
    Bits(const uint8_t* p, size_t n) : pos(0), mal(false)
    {
        int ceros = 0; b.reserve(n);
        for (size_t i = 0; i < n; i++) { if (ceros >= 2 && p[i] == 3) { ceros = 0; continue; } b.push_back(p[i]); ceros = p[i] == 0 ? ceros + 1 : 0; }
    }
    uint32_t u(int k) { uint32_t v = 0; while (k-- > 0) { if (pos >= b.size() * 8) { mal = true; return 0; } v = (v << 1) | ((b[pos >> 3] >> (7 - (pos & 7))) & 1u); pos++; } return v; }
    uint32_t ue() { int z = 0; while (!mal && u(1) == 0) if (++z > 31) { mal = true; return 0; } return z == 0 ? 0 : (1u << z) - 1 + u(z); }
    int32_t se() { uint32_t k = ue(); return (k & 1) ? (int32_t)((k + 1) / 2) : -(int32_t)(k / 2); }
};
struct SpsInfo { int perfil = 0, nivel = 0, w = 0, h = 0, bits = 8, refs = 0, prim = 2, transf = 2, matriz = 2, formato = 5; bool tipo = false, completo = false, desc = false; };

static void Vui(Bits& r, SpsInfo& o)
{
    if (r.u(1)) { if (r.u(8) == 255) { r.u(16); r.u(16); } }   // aspect_ratio_info
    if (r.u(1)) r.u(1);                                          // overscan
    if (r.u(1))                                                  // video_signal_type
    {
        o.formato = (int)r.u(3); o.completo = r.u(1) != 0; o.tipo = !r.mal;
        if (r.u(1)) { o.prim = (int)r.u(8); o.transf = (int)r.u(8); o.matriz = (int)r.u(8); o.desc = !r.mal; }
    }
}

static bool Sps264(Bits& r, SpsInfo& o)
{
    o.perfil = (int)r.u(8); r.u(8); o.nivel = (int)r.u(8); r.ue();
    int cf = 1, p = o.perfil;
    if (p == 100 || p == 110 || p == 122 || p == 244 || p == 44 || p == 83 || p == 86 || p == 118 || p == 128 || p == 138 || p == 139 || p == 134 || p == 135)
    {
        cf = (int)r.ue(); if (cf == 3) r.u(1);
        o.bits = 8 + (int)r.ue(); r.ue(); r.u(1);
        if (r.u(1))   // seq_scaling_matrix_present
            for (int i = 0; i < (cf != 3 ? 8 : 12) && !r.mal; i++)
                if (r.u(1)) { int n = i < 6 ? 16 : 64, last = 8, next = 8; for (int j = 0; j < n && !r.mal; j++) { if (next != 0) next = (last + r.se() + 256) % 256; last = next == 0 ? last : next; } }
    }
    r.ue();
    int poc = (int)r.ue();
    if (poc == 0) r.ue();
    else if (poc == 1) { r.u(1); r.se(); r.se(); int k = (int)r.ue(); for (int i = 0; i < k && !r.mal; i++) r.se(); }
    o.refs = (int)r.ue(); r.u(1);
    int wmb = (int)r.ue() + 1, hmu = (int)r.ue() + 1, fmo = (int)r.u(1);
    if (!fmo) r.u(1);
    r.u(1);
    int cl = 0, cr = 0, ct = 0, cb = 0;
    if (r.u(1)) { cl = (int)r.ue(); cr = (int)r.ue(); ct = (int)r.ue(); cb = (int)r.ue(); }
    int sx = cf == 0 || cf == 3 ? 1 : 2, sy = (cf == 1 ? 2 : 1) * (2 - fmo);
    o.w = wmb * 16 - (cl + cr) * sx; o.h = hmu * 16 * (2 - fmo) - (ct + cb) * sy;
    if (r.u(1)) Vui(r, o);
    return !r.mal;
}

static bool Sps265(Bits& r, SpsInfo& o)
{
    r.u(4); int msl = (int)r.u(3); r.u(1);
    r.u(2); r.u(1); o.perfil = (int)r.u(5); r.u(32); r.u(4); r.u(32); r.u(12); o.nivel = (int)r.u(8);   // profile_tier_level general
    int pp[8] = {}, lp[8] = {};
    for (int i = 0; i < msl; i++) { pp[i] = (int)r.u(1); lp[i] = (int)r.u(1); }
    if (msl > 0) for (int i = msl; i < 8; i++) r.u(2);
    for (int i = 0; i < msl; i++) { if (pp[i]) { r.u(32); r.u(32); r.u(24); } if (lp[i]) r.u(8); }
    r.ue();
    int cf = (int)r.ue(); if (cf == 3) r.u(1);
    int w = (int)r.ue(), h = (int)r.ue();
    int cl = 0, cr = 0, ct = 0, cb = 0;
    if (r.u(1)) { cl = (int)r.ue(); cr = (int)r.ue(); ct = (int)r.ue(); cb = (int)r.ue(); }
    int sx = cf == 1 || cf == 2 ? 2 : 1, sy = cf == 1 ? 2 : 1;
    o.w = w - (cl + cr) * sx; o.h = h - (ct + cb) * sy;
    o.bits = 8 + (int)r.ue(); r.ue();
    int lpoc = (int)r.ue() + 4;
    int sub = (int)r.u(1);
    for (int i = sub ? 0 : msl; i <= msl && !r.mal; i++) { o.refs = (int)r.ue() + 1; r.ue(); r.ue(); }
    for (int i = 0; i < 6; i++) r.ue();
    if (r.u(1) && r.u(1))   // scaling_list_enabled + sps_scaling_list_data_present: scaling_list_data()
        for (int sz = 0; sz < 4; sz++)
            for (int m = 0; m < 6 && !r.mal; m += sz == 3 ? 3 : 1)
            {
                if (!r.u(1)) r.ue();
                else { int n = 1 << (4 + (sz << 1)); if (n > 64) n = 64; if (sz > 1) r.se(); for (int k = 0; k < n && !r.mal; k++) r.se(); }
            }
    r.u(1); r.u(1);   // amp, sao
    if (r.u(1)) { r.u(4); r.u(4); r.ue(); r.ue(); r.u(1); }   // pcm
    int nst = (int)r.ue(); if (nst > 64) return false;
    int ndp[65] = {};
    for (int i = 0; i < nst && !r.mal; i++)   // st_ref_pic_set(i)
    {
        if (i != 0 && r.u(1))
        {
            r.u(1); r.ue();
            int n = 0;
            for (int j = 0; j <= ndp[i - 1] && !r.mal; j++) { int usado = (int)r.u(1); if (usado || r.u(1)) n++; }
            ndp[i] = n;
        }
        else
        {
            int neg = (int)r.ue(), pos = (int)r.ue(); if (neg > 16 || pos > 16) return false;
            for (int j = 0; j < neg + pos && !r.mal; j++) { r.ue(); r.u(1); }
            ndp[i] = neg + pos;
        }
    }
    if (r.u(1)) { int n = (int)r.ue(); for (int i = 0; i < n && i < 33 && !r.mal; i++) { r.u(lpoc); r.u(1); } }
    r.u(1); r.u(1);   // temporal_mvp, strong_intra_smoothing
    if (r.u(1)) Vui(r, o);
    return !r.mal;
}

static int TipoNal(const uint8_t* d) { return g_hevc ? (d[0] >> 1) & 0x3F : d[0] & 0x1F; }

// ¿Empieza aqui una imagen completa? (IDR / IRAP, o los parametros que la preceden)
static bool EsClave(const uint8_t* d, size_t n)
{
    size_t lim = n < 16384 ? n : 16384;
    for (size_t i = 0; i + 3 < lim; i++)
        if (d[i] == 0 && d[i + 1] == 0 && d[i + 2] == 1)
        {
            int t = TipoNal(d + i + 3);
            if (g_hevc ? (t >= 16 && t <= 21) || t == 32 || t == 33 : t == 5 || t == 7) return true;
        }
    return false;
}

static SpsInfo g_spsVisto; static bool g_spsHay;
static void MiraSps(const uint8_t* d, size_t n)
{
    size_t lim = n < 16384 ? n : 16384;
    for (size_t i = 0; i + 4 < lim; i++)
    {
        if (!(d[i] == 0 && d[i + 1] == 0 && d[i + 2] == 1) || TipoNal(d + i + 3) != (g_hevc ? 33 : 7)) continue;
        size_t s = i + 3 + (g_hevc ? 2 : 1), e = s;
        while (e + 2 < n && !(d[e] == 0 && d[e + 1] == 0 && (d[e + 2] == 1 || (d[e + 2] == 0 && e + 3 < n && d[e + 3] == 1)))) e++;
        if (e + 2 >= n) e = n;
        Bits r(d + s, e > s ? e - s : 0);
        SpsInfo o;
        bool ok = g_hevc ? Sps265(r, o) : Sps264(r, o);
        // (valores que no existen en la norma = el SPS se ha leido mal: mejor el color de siempre que uno equivocado)
        if (ok && o.tipo && (o.formato > 5 || (o.desc && (o.matriz > 14 || o.matriz == 3 || o.prim < 1 || (o.prim > 12 && o.prim != 22) || o.prim == 3 || o.transf < 1 || o.transf > 18 || o.transf == 3))))
            ok = false;
        if (!ok) { if (!g_spsHay) { g_spsHay = true; AvLog("W", "Video: el SPS de la PS5 no se ha podido leer entero (se sigue con el color de siempre: BT.709 limitado)"); } return; }
        LONG c = 0;
        if (o.tipo) { c |= 1; if (o.completo) c |= 2; }
        if (o.desc) { c |= 1 | ((o.matriz & 0xFF) << 8); if (o.matriz == 5 || o.matriz == 6) c |= 4; else if (o.matriz == 9 || o.matriz == 10) c |= 8; }
        if (EsMia()) InterlockedExchange(&g_hdr->color, c);
        if (!g_spsHay || o.perfil != g_spsVisto.perfil || o.w != g_spsVisto.w || o.h != g_spsVisto.h || o.tipo != g_spsVisto.tipo || o.completo != g_spsVisto.completo || o.matriz != g_spsVisto.matriz || o.desc != g_spsVisto.desc)
        {
            g_spsHay = true; g_spsVisto = o;
            const char* mat = o.matriz == 1 ? "BT.709" : o.matriz == 5 || o.matriz == 6 ? "BT.601" : o.matriz == 9 || o.matriz == 10 ? "BT.2020" : "sin decir";
            char b[320]; _snprintf_s(b, sizeof b, _TRUNCATE, "Video: SPS de la PS5: %s perfil %d nivel %d, %dx%d, %d bits, %d referencias; VUI: %s, matriz %d (%s), primarios %d, transferencia %d%s",
                g_hevc ? "HEVC" : "H.264", o.perfil, o.nivel, o.w, o.h, o.bits, o.refs, o.tipo ? (o.completo ? "rango completo" : "rango limitado") : "sin rango",
                o.matriz, mat, o.prim, o.transf, o.tipo || o.desc ? "" : " (el motor sigue con BT.709 limitado)");
            AvLog("I", b);
        }
        return;
    }
}

static bool PonSalida()
{
    for (DWORD i = 0;; i++)
    {
        IMFMediaType* t = nullptr;
        if (FAILED(g_mft->GetOutputAvailableType(0, i, &t))) return false;
        GUID sub; t->GetGUID(MF_MT_SUBTYPE, &sub);
        if (sub == MFVideoFormat_NV12)
        {
            HRESULT hr = g_mft->SetOutputType(0, t, 0);
            Rel(t);
            if (FAILED(hr)) return false;
            IMFMediaType* c = nullptr;
            if (SUCCEEDED(g_mft->GetOutputCurrentType(0, &c)))
            {
                MFGetAttributeSize(c, MF_MT_FRAME_SIZE, &g_w, &g_hAl);
                g_h = g_hAl;
                MFVideoArea a; UINT32 n = 0;
                if (SUCCEEDED(c->GetBlob(MF_MT_MINIMUM_DISPLAY_APERTURE, (UINT8*)&a, sizeof a, &n)) && a.Area.cy > 0) { g_h = (UINT32)a.Area.cy; if (a.Area.cx > 0) g_w = (UINT32)a.Area.cx; }
                UINT32 st = 0; g_stride = SUCCEEDED(c->GetUINT32(MF_MT_DEFAULT_STRIDE, &st)) ? (LONG)st : 0;
                Rel(c);
            }
            MFT_OUTPUT_STREAM_INFO si = {}; g_mft->GetOutputStreamInfo(0, &si); g_outSize = si.cbSize;
            Rel(g_out);
            char b[160]; _snprintf_s(b, sizeof b, _TRUNCATE, "Video: decodificador %s listo, %ux%u (alto alineado %u, paso %ld)", g_hevc ? "HEVC" : "H.264", g_w, g_h, g_hAl, g_stride);
            AvLog("I", b);
            return true;
        }
        Rel(t);
    }
}

// El decodificador HEVC de Windows (el de la extension de Microsoft; sincrono, como el de H.264)
static IMFTransform* CreaHevc()
{
    MFT_REGISTER_TYPE_INFO ti = { MFMediaType_Video, MFVideoFormat_HEVC };
    IMFActivate** a = nullptr; UINT32 n = 0; IMFTransform* t = nullptr;
    if (SUCCEEDED(MFTEnumEx(MFT_CATEGORY_VIDEO_DECODER, MFT_ENUM_FLAG_SYNCMFT | MFT_ENUM_FLAG_LOCALMFT | MFT_ENUM_FLAG_SORTANDFILTER, &ti, nullptr, &a, &n)))
    {
        for (UINT32 i = 0; i < n; i++) { if (!t && FAILED(a[i]->ActivateObject(IID_PPV_ARGS(&t)))) t = nullptr; a[i]->Release(); }
        CoTaskMemFree(a);
    }
    return t;
}

static HRESULT TipoEntrada(IMFTransform* t, bool hevc)
{
    IMFMediaType* in = nullptr; MFCreateMediaType(&in);
    in->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video);
    in->SetGUID(MF_MT_SUBTYPE, hevc ? MFVideoFormat_HEVC : MFVideoFormat_H264);
    in->SetUINT32(MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive);
    // (el de HEVC no ofrece ninguna salida sin el tamaño: ProcessInput daba MF_E_TRANSFORM_TYPE_NOT_SET; si la PS5 manda otro, STREAM_CHANGE)
    MFSetAttributeSize(in, MF_MT_FRAME_SIZE, kEntW, kEntH); MFSetAttributeRatio(in, MF_MT_FRAME_RATE, 60, 1);
    HRESULT hr = t->SetInputType(0, in, 0); Rel(in);
    return hr;
}

static bool CreaDecoder()
{
    Rel(g_out); Rel(g_mft); g_w = g_h = g_hAl = 0;
    if (g_hevc) g_mft = CreaHevc();
    else if (FAILED(CoCreateInstance(CLSID_CMSH264DecoderMFT, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&g_mft)))) g_mft = nullptr;
    if (!g_mft)
    {
        AvLog("E", g_hevc ? "Video: no se pudo crear el decodificador HEVC de Windows" : "Video: no hay decodificador H.264 de Windows (Media Foundation)");
        if (g_hevc) InterlockedExchange(&g_hevcMal, 1);
        return false;
    }
    IMFAttributes* at = nullptr;
    if (SUCCEEDED(g_mft->GetAttributes(&at))) { at->SetUINT32(CODECAPI_AVLowLatencyMode, TRUE); Rel(at); }
    HRESULT hr = TipoEntrada(g_mft, g_hevc);
    if (FAILED(hr)) { AvLog("E", g_hevc ? "Video: el decodificador no acepta HEVC" : "Video: el decodificador no acepta H.264"); if (g_hevc) InterlockedExchange(&g_hevcMal, 1); Rel(g_mft); return false; }
    PonSalida();   // (puede fallar hasta la primera imagen: entonces llega STREAM_CHANGE)
    g_mft->ProcessMessage(MFT_MESSAGE_NOTIFY_BEGIN_STREAMING, 0);
    g_mft->ProcessMessage(MFT_MESSAGE_NOTIFY_START_OF_STREAM, 0);
    g_t = 0;
    return true;
}

static void Publica(const uint8_t* y, const uint8_t* uv, LONG pitch)
{
    if (!EsMia() || g_w == 0 || g_h == 0 || (uint64_t)g_w * g_h * 3 / 2 > kSlotBytes) return;
    LONG lat = g_hdr->latest, rd = g_hdr->reading, k = 0;
    for (; k < 3; k++) if (k != lat && k != rd) break;
    if (k >= 3) k = (lat + 1) % 3;
    uint8_t* d = g_base + kDataOff + (size_t)k * kSlotBytes;
    for (UINT32 r = 0; r < g_h; r++) memcpy(d + (size_t)r * g_w, y + (size_t)r * pitch, g_w);
    uint8_t* du = d + (size_t)g_w * g_h;
    for (UINT32 r = 0; r < g_h / 2; r++) memcpy(du + (size_t)r * g_w, uv + (size_t)r * pitch, g_w);
    VidSlot& s = g_hdr->slot[k];
    LARGE_INTEGER q; QueryPerformanceCounter(&q);
    if (!EsMia()) return;   // (se la ha quedado otro puente mientras se copiaba: ni el hueco ni «latest» son ya de este)
    s.w = g_w; s.h = g_h; s.pitch = g_w; s.fmt = 3; s.qpc = q.QuadPart;
    MemoryBarrier();
    s.seq = ++g_seq;
    MemoryBarrier();
    InterlockedExchange(&g_hdr->latest, k);
    InterlockedIncrement(&g_hdr->frames);
    g_salidas++;
    SetEvent(g_ev);
}

static void Saca()
{
    for (;;)
    {
        MFT_OUTPUT_STREAM_INFO si = {}; g_mft->GetOutputStreamInfo(0, &si);
        bool propias = (si.dwFlags & (MFT_OUTPUT_STREAM_PROVIDES_SAMPLES | MFT_OUTPUT_STREAM_CAN_PROVIDE_SAMPLES)) != 0;
        if (!propias) Rel(g_out);   // (una muestra nueva por imagen: reutilizarla da E_FAIL en el decodificador de Windows)
        if (!propias && !g_out && si.cbSize > 0)
        {
            IMFMediaBuffer* b = nullptr;
            if (FAILED(MFCreateMemoryBuffer(si.cbSize, &b))) return;
            MFCreateSample(&g_out); g_out->AddBuffer(b); Rel(b); g_outSize = si.cbSize;
        }
        MFT_OUTPUT_DATA_BUFFER ob = {}; ob.pSample = propias ? nullptr : g_out;
        DWORD st = 0;
        HRESULT hr = g_mft->ProcessOutput(0, 1, &ob, &st);
        if (ob.pEvents) ob.pEvents->Release();
        if (hr == MF_E_TRANSFORM_NEED_MORE_INPUT) return;
        if (hr == MF_E_TRANSFORM_STREAM_CHANGE) { if (!PonSalida()) return; continue; }
        if (FAILED(hr)) { if (++g_errores < 5) { char e[80]; _snprintf_s(e, sizeof e, _TRUNCATE, "Video: ProcessOutput 0x%08lX", (unsigned long)hr); AvLog("E", e); } return; }
        IMFMediaBuffer* buf = nullptr;
        if (ob.pSample && SUCCEEDED(ob.pSample->ConvertToContiguousBuffer(&buf)))
        {
            IMF2DBuffer* b2 = nullptr; BYTE* p = nullptr; LONG pitch = 0;
            if (SUCCEEDED(buf->QueryInterface(IID_PPV_ARGS(&b2))) && SUCCEEDED(b2->Lock2D(&p, &pitch)))
            {
                Publica(p, p + (size_t)pitch * g_hAl, pitch);
                b2->Unlock2D();
            }
            else
            {
                DWORD max = 0, cur = 0;
                if (SUCCEEDED(buf->Lock(&p, &max, &cur)))
                {
                    pitch = g_stride > 0 ? g_stride : (LONG)g_w;
                    Publica(p, p + (size_t)pitch * g_hAl, pitch);
                    buf->Unlock();
                }
            }
            Rel(b2); Rel(buf);
        }
        if (propias) Rel(ob.pSample);
    }
}

// (Playnido 10-12-2026, HEVC) el decodificador HEVC de Windows no suelta una imagen hasta ver el principio de la siguiente (su AUD): con
// la PS5 eso era una imagen entera de retraso (16,7 ms a 60/s; medido: tras la entrada k habia k imagenes, con H.264 k + 1). Se quita el
// AUD del principio de cada imagen y se pone uno al final (solo si trae imagen: no a las cabeceras sueltas VPS/SPS/PPS): así sale en
// cuanto entra, como en H.264 (medido: misma imagen y mismo PSNR)
static const uint8_t kAudHevc[] = { 0, 0, 0, 1, 0x46, 0x01, 0x50 };   // (AUD, nal_unit_type 35, pic_type 2: cualquier tipo de imagen)

static size_t SiguienteInicio(const uint8_t* d, size_t n, size_t i)   // (el siguiente 00 00 01 desde i, o n)
{
    for (; i + 3 <= n; i++) if (d[i] == 0 && d[i + 1] == 0 && d[i + 2] == 1) return i;
    return n;
}

static void Decodifica(const uint8_t* data, size_t n)
{
    if (!g_mft && !CreaDecoder()) return;
    size_t ini = 0; bool audFinal = false;
    if (g_hevc)
    {
        size_t k = SiguienteInicio(data, n, 0);
        if (k + 4 < n && ((data[k + 3] >> 1) & 0x3F) == 35)   // (empieza por AUD: se salta hasta la NAL siguiente, con su 00 de delante si lo tiene)
        {
            size_t j = SiguienteInicio(data, n, k + 5);
            ini = j < n && j > 0 && data[j - 1] == 0 ? j - 1 : j;
        }
        for (size_t i = SiguienteInicio(data, n, ini); i + 3 < n; i = SiguienteInicio(data, n, i + 3))
            if (((data[i + 3] >> 1) & 0x3F) < 32) { audFinal = true; break; }   // (0-31: NAL con imagen)
        if (ini >= n) return;
    }
    size_t len = n - ini + (audFinal ? sizeof kAudHevc : 0);
    IMFMediaBuffer* b = nullptr; IMFSample* s = nullptr;
    if (FAILED(MFCreateMemoryBuffer((DWORD)len, &b))) return;
    BYTE* p = nullptr; b->Lock(&p, nullptr, nullptr); memcpy(p, data + ini, n - ini); if (audFinal) memcpy(p + (n - ini), kAudHevc, sizeof kAudHevc); b->Unlock(); b->SetCurrentLength((DWORD)len);
    MFCreateSample(&s); s->AddBuffer(b);
    s->SetSampleTime(g_t); s->SetSampleDuration(166667); g_t += 166667;
    HRESULT hr = g_mft->ProcessInput(0, s, 0);
    if (hr == MF_E_NOTACCEPTING) { Saca(); hr = g_mft->ProcessInput(0, s, 0); }
    if (FAILED(hr) && ++g_errores < 5) { char e[80]; _snprintf_s(e, sizeof e, _TRUNCATE, "Video: ProcessInput 0x%08lX", (unsigned long)hr); AvLog("E", e); }
    Rel(s); Rel(b);
    g_entradas++;
    Saca();
    // (HEVC) 3 s de imagen sin que salga ninguna, o fallos seguidos: este decodificador no puede con lo que manda la PS5 -> H.264
    if (g_hevc && g_salidas == 0 && (g_entradas >= 180 || g_errores >= 30) && !g_hevcMal)
    {
        InterlockedExchange(&g_hevcMal, 1);
        char e[200]; _snprintf_s(e, sizeof e, _TRUNCATE, "Video: el decodificador HEVC de Windows no saca imagen (%d entradas, %d fallos): la sesion se vuelve a abrir en H.264", g_entradas, g_errores);
        AvLog("E", e);
    }
}

static void Estadistica(double ms)
{
    char b[260]; b[0] = 0;
    {
        std::lock_guard<std::mutex> lk(g_qmx);
        DWORD now = GetTickCount();
        if (g_est.desde == 0) g_est.desde = now;
        g_est.msSum += ms; g_est.msN++; if (ms > g_est.msMax) g_est.msMax = ms;
        DWORD t = now - g_est.desde;
        if (t >= 10000)
        {
            double s = t / 1000.0;
            _snprintf_s(b, sizeof b, _TRUNCATE, "Video: %s %ux%u, %.1f img/s, %.1f Mbps, decodificar %.1f ms (peor %.1f), cola hasta %d, perdidas %d (FEC las arreglo en %d), tiradas %d",
                g_hevc ? "HEVC" : "H.264", g_w, g_h, g_est.img / s, g_est.bytes * 8.0 / s / 1e6, g_est.msN ? g_est.msSum / g_est.msN : 0.0, g_est.msMax, g_est.colaMax,
                g_est.perdidas, g_est.recuperadas, g_est.tiradas);
            memset(&g_est, 0, sizeof g_est); g_est.desde = now;
        }
    }
    if (b[0]) AvLog("I", b);
}

static void HiloDecodifica()
{
    CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_ABOVE_NORMAL);
    LARGE_INTEGER fq; QueryPerformanceFrequency(&fq);
    for (;;)
    {
        std::vector<uint8_t> f;
        {
            std::unique_lock<std::mutex> lk(g_qmx);
            g_ocupado = false;
            g_qcv.wait(lk, [] { return g_hiloFin || !g_cola.empty(); });
            if (g_hiloFin) break;
            f.swap(g_cola.front()); g_cola.pop_front();
            if (g_saltaHastaClave) { if (!EsClave(f.data(), f.size())) { g_est.tiradas++; continue; } g_saltaHastaClave = false; }
            g_ocupado = true;
        }
        LARGE_INTEGER t0, t1; QueryPerformanceCounter(&t0);
        { std::lock_guard<std::mutex> lk(g_vmx); MiraSps(f.data(), f.size()); Decodifica(f.data(), f.size()); }
        QueryPerformanceCounter(&t1);
        Estadistica((t1.QuadPart - t0.QuadPart) * 1000.0 / fq.QuadPart);
    }
    CoUninitialize();
}

bool AvIniciar()
{
    CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    if (FAILED(MFStartup(MF_VERSION, MFSTARTUP_LITE))) { AvLog("E", "Video: MFStartup"); return false; }
    uint64_t total = kDataOff + 3ull * kSlotBytes;
    g_map = CreateFileMappingW(INVALID_HANDLE_VALUE, nullptr, PAGE_READWRITE, (DWORD)(total >> 32), (DWORD)total, L"Local\\CePuentePs5Video");
    if (!g_map) { AvLog("E", "Video: no se pudo crear la memoria compartida"); return false; }
    g_base = (uint8_t*)MapViewOfFile(g_map, FILE_MAP_ALL_ACCESS, 0, 0, 0);
    if (!g_base) return false;
    g_hdr = (VidHdr*)g_base;
    memset(g_hdr, 0, sizeof *g_hdr);
    g_hdr->version = 2; g_hdr->nslots = 3; g_hdr->slotBytes = kSlotBytes; g_hdr->latest = -1; g_hdr->reading = -1; g_hdr->writerPid = (LONG)GetCurrentProcessId();
    MemoryBarrier();
    g_hdr->magic = kMagic;
    g_ev = CreateEventW(nullptr, FALSE, FALSE, L"Local\\CePuentePs5VideoEv");
    { std::lock_guard<std::mutex> lk(g_qmx); g_hiloFin = false; }
    if (!g_hilo.joinable()) g_hilo = std::thread(HiloDecodifica);
    AvLog("I", "Video: memoria compartida lista (3 ranuras NV12) y el hilo que decodifica en marcha");
    return true;
}

// ¿Hay decodificador HEVC en este PC? Prueba de verdad (crearlo, ponerle HEVC 1080p y ver que da NV12), una vez por ejecucion
bool AvHevcDisponible()
{
    if (g_hevcMal) return false;
    if (g_hevcDisp >= 0) return g_hevcDisp == 1;
    IMFTransform* t = CreaHevc();
    bool ok = false;
    if (t && SUCCEEDED(TipoEntrada(t, true)))
        for (DWORD i = 0; !ok; i++)
        {
            IMFMediaType* o = nullptr;
            if (FAILED(t->GetOutputAvailableType(0, i, &o))) break;
            GUID sub; if (SUCCEEDED(o->GetGUID(MF_MT_SUBTYPE, &sub)) && sub == MFVideoFormat_NV12) ok = true;
            Rel(o);
        }
    Rel(t);
    g_hevcDisp = ok ? 1 : 0;
    AvLog("I", ok ? "Video: este PC decodifica HEVC (H.265, extension de Microsoft): se pide HEVC a la PS5 (mas detalle con los mismos Mbps)"
                  : "Video: este PC no decodifica HEVC (falta la extension «Extensiones de video HEVC» de Microsoft): se pide H.264");
    return ok;
}

bool AvHevcFallo() { return g_hevcMal != 0; }

void AvPideIdr(void (*f)()) { std::lock_guard<std::mutex> lk(g_qmx); g_pideIdr = f; }

void AvReiniciar(bool hevc)
{
    { std::lock_guard<std::mutex> lk(g_qmx); g_cola.clear(); g_saltaHastaClave = false; memset(&g_est, 0, sizeof g_est); }
    std::lock_guard<std::mutex> lk(g_vmx);
    g_hevc = hevc && !g_hevcMal;
    g_errores = 0; g_entradas = 0; g_salidas = 0; g_spsHay = false;
    if (EsMia()) InterlockedExchange(&g_hdr->color, 0);
    CreaDecoder();
}

// Desde el hilo de red de libchiaki: solo se copia la imagen a la cola (ver arriba). perdidas / recuperada: lo que dice libchiaki de esta
// imagen (imagenes perdidas antes de ella; arreglada con FEC), para chiaki.log
void AvVideo(const uint8_t* data, size_t n, int perdidas, bool recuperada)
{
    bool pedir = false; void (*idr)() = nullptr;
    {
        std::lock_guard<std::mutex> lk(g_qmx);
        g_est.bytes += (long long)n; g_est.img++; if (perdidas > 0) g_est.perdidas += perdidas; if (recuperada) g_est.recuperadas++;
        if (g_cola.size() >= kColaMax) { g_est.tiradas += (int)g_cola.size(); g_cola.clear(); g_saltaHastaClave = true; pedir = true; idr = g_pideIdr; }
        g_cola.emplace_back(data, data + n);
        if ((int)g_cola.size() > g_est.colaMax) g_est.colaMax = (int)g_cola.size();
    }
    g_qcv.notify_one();
    if (pedir)
    {
        char w[160]; _snprintf_s(w, sizeof w, _TRUNCATE, "Video: el decodificador se ha quedado atras (%u imagenes en cola): se tiran y se pide una imagen completa a la PS5", (unsigned)kColaMax);
        AvLog("W", w);
        if (idr) idr();
    }
}

// (prueba-video) espera a que la cola se vacie y el decodificador acabe, como mucho ms
void AvEspera(int ms)
{
    for (int t = 0; t < ms; t += 5)
    {
        { std::lock_guard<std::mutex> lk(g_qmx); if (g_cola.empty() && !g_ocupado) return; }
        Sleep(5);
    }
}

// ------------------------------------------------------------------------------------------------ sonido
static std::mutex g_amx;
static OpusDecoder* g_opus;
static IAudioClient* g_ac;
static IAudioRenderClient* g_rc;
static UINT32 g_bufFrames, g_rate = 48000, g_ch = 2;
static bool g_arrancado;
static volatile LONG g_vol = 100;
static int16_t g_pcm[5760 * 8];

static void AudioCierra()
{
    if (g_ac && g_arrancado) g_ac->Stop();
    Rel(g_rc); Rel(g_ac); g_arrancado = false;
    if (g_opus) { opus_decoder_destroy(g_opus); g_opus = nullptr; }
}

void AvAudioCab(int canales, int hz)
{
    std::lock_guard<std::mutex> lk(g_amx);
    AudioCierra();
    g_ch = canales > 0 && canales <= 8 ? canales : 2; g_rate = hz > 0 ? hz : 48000;
    int err = 0;
    g_opus = opus_decoder_create((opus_int32)g_rate, (int)g_ch, &err);
    if (!g_opus) { AvLog("E", "Sonido: libopus no arranca"); return; }
    IMMDeviceEnumerator* en = nullptr; IMMDevice* dev = nullptr;
    if (FAILED(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, IID_PPV_ARGS(&en)))) return;
    if (SUCCEEDED(en->GetDefaultAudioEndpoint(eRender, eConsole, &dev)) && SUCCEEDED(dev->Activate(__uuidof(IAudioClient), CLSCTX_ALL, nullptr, (void**)&g_ac)))
    {
        WAVEFORMATEX wf = {}; wf.wFormatTag = WAVE_FORMAT_PCM; wf.nChannels = (WORD)g_ch; wf.nSamplesPerSec = g_rate; wf.wBitsPerSample = 16;
        wf.nBlockAlign = (WORD)(g_ch * 2); wf.nAvgBytesPerSec = g_rate * wf.nBlockAlign;
        HRESULT hr = g_ac->Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY, 1000000, 0, &wf, nullptr);
        if (SUCCEEDED(hr)) { g_ac->GetBufferSize(&g_bufFrames); g_ac->GetService(IID_PPV_ARGS(&g_rc)); }
        if (!g_rc) { char e[80]; _snprintf_s(e, sizeof e, _TRUNCATE, "Sonido: WASAPI 0x%08lX", (unsigned long)hr); AvLog("E", e); Rel(g_ac); }
        else { char b[120]; _snprintf_s(b, sizeof b, _TRUNCATE, "Sonido: %u canales a %u Hz, Opus -> WASAPI (cola de %u muestras)", g_ch, g_rate, g_bufFrames); AvLog("I", b); }
    }
    Rel(dev); Rel(en);
}

void AvAudio(const uint8_t* data, size_t n)
{
    std::lock_guard<std::mutex> lk(g_amx);
    if (!g_opus || !g_rc) return;
    int fr = opus_decode(g_opus, data, (opus_int32)n, g_pcm, 5760, 0);
    if (fr <= 0) return;
    LONG v = g_vol;
    if (v < 100) { int tot = fr * (int)g_ch; for (int i = 0; i < tot; i++) g_pcm[i] = (int16_t)(g_pcm[i] * v / 100); }
    UINT32 pad = 0; if (FAILED(g_ac->GetCurrentPadding(&pad))) return;
    if (pad > g_rate * 80 / 1000) return;   // (mas de 80 ms en cola: se tira, mejor un corte que retraso)
    UINT32 libre = g_bufFrames - pad, w = (UINT32)fr < libre ? (UINT32)fr : libre;
    BYTE* p = nullptr;
    if (w > 0 && SUCCEEDED(g_rc->GetBuffer(w, &p))) { memcpy(p, g_pcm, (size_t)w * g_ch * 2); g_rc->ReleaseBuffer(w, 0); }
    if (!g_arrancado && pad + w >= g_rate * 20 / 1000) { g_ac->Start(); g_arrancado = true; }
}

int AvImagenes() { return g_hdr ? (int)g_hdr->frames : 0; }

void AvVolumen(int pct) { InterlockedExchange(&g_vol, pct < 0 ? 0 : pct > 100 ? 100 : pct); }

// (10-12-2026) la memoria compartida tiene nombre fijo: con un puente nuevo ya escribiendo en ella, el viejo no la marca como cerrada
void AvSuelta()
{
    { std::lock_guard<std::mutex> lk(g_amx); AudioCierra(); }   // (10-12-2026, revision: y el sonido calla ya; el del puente nuevo no se mezcla con este)
    if (!g_hdr) return;
    LONG yo = (LONG)GetCurrentProcessId();
    if (InterlockedCompareExchange(&g_hdr->writerPid, 0, yo) == yo) g_hdr->latest = -1;
}

void AvFin()
{
    { std::lock_guard<std::mutex> lk(g_amx); AudioCierra(); }
    { std::lock_guard<std::mutex> lk(g_qmx); g_hiloFin = true; g_cola.clear(); }   // (el hilo que decodifica acaba lo que tenga entre manos y sale)
    g_qcv.notify_all();
    if (g_hilo.joinable()) g_hilo.join();
    { std::lock_guard<std::mutex> lk(g_vmx); Rel(g_out); Rel(g_mft); }
    AvSuelta();
    if (g_base) UnmapViewOfFile(g_base);
    if (g_map) CloseHandle(g_map);
    if (g_ev) CloseHandle(g_ev);
    g_base = nullptr; g_hdr = nullptr; g_map = g_ev = nullptr;
    MFShutdown();
}
