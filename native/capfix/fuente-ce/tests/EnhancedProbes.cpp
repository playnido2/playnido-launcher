// Sombras, reflejos y contornos sintéticos en WARP, sin tocar la salida del monitor.
// El error de reconstrucción no mide el tiempo de respuesta ni el rendimiento de una GPU.
#define NOMINMAX
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <d3d11.h>
#include <d3dcompiler.h>
#include <fstream>
#include <sstream>
#include <vector>
#include <wrl/client.h>
using Microsoft::WRL::ComPtr;
using namespace std;
void ck(HRESULT h)
{
    if (FAILED(h))
    {
        printf("error %x\n", unsigned(h));
        exit(2);
    }
}
ComPtr<ID3D11Device> d;
ComPtr<ID3D11DeviceContext> c;
struct P
{
    float r, g, b, a;
};
using Img = vector<P>;
const int W = 256, H = 144;
enum Case
{
    Standard,
    Noisy,
    LongerPrediction,
    ThinLimbs,
    Turning,
    LowContrast
};
int pattern = 0;
bool body(int x, int y, int shift)
{
    x -= 117 + shift;
    y -= 70;
    if (pattern == Turning)
        x -= int(round((y + 12) * shift / 64.));
    int a = abs(x);
    return (x * x + (y + 29) * (y + 29) < 13 * 13) || (a < 7 && y >= -17 && y < -8) ||
           (a < 18 - y / 9 && y >= -12 && y <= 24) ||
           (y > 24 && y < 65 && abs(a - 8 - (y - 24) / 6) < (pattern == ThinLimbs ? 3 : 6)) ||
           (y >= -10 && y < 20 && abs(a - 19 - y / 4) < (pattern == 3 ? 2 : 5));
}
P pixel(int x, int y, int sx, int bg)
{
    if (body(x, y, sx))
    {
        if (pattern == LowContrast)
            return {.245f, .407f, .27f, 1};
        int u = x - sx;
        if (y < 52)
            return {.68f, .39f, .21f, 1};
        if (y > 96)
            return {.16f, .16f, .29f, 1};
        return {float((u * 3 + y * 5) & 15) / 512 + .58f, .08f, .18f, 1};
    }
    int g = (x - bg + 1024);
    return {0.06f + float((g / 9 + y / 11) % 3) * .07f, .46f + float((g / 6 + y / 5) % 2) * .22f,
            .33f + float((g + 5 * y) % 30) * .009f, 1};
}
ComPtr<ID3D11Texture2D> tex(int w, int h, DXGI_FORMAT f, int bytes, UINT bind, void *data = nullptr)
{
    D3D11_TEXTURE2D_DESC t = {};
    t.Width = w;
    t.Height = h;
    t.ArraySize = t.MipLevels = t.SampleDesc.Count = 1;
    t.Format = f;
    t.BindFlags = bind;
    if (!bind)
    {
        t.Usage = D3D11_USAGE_STAGING;
        t.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
    }
    D3D11_SUBRESOURCE_DATA sub = {data, UINT(bytes * w), 0};
    ComPtr<ID3D11Texture2D> o;
    ck(d->CreateTexture2D(&t, data ? &sub : nullptr, &o));
    return o;
}
ComPtr<ID3D11ComputeShader> compile(const char *name)
{
    ifstream file(name);
    ostringstream os;
    os << file.rdbuf();
    string s = os.str();
    ComPtr<ID3DBlob> code, err;
    auto hr = D3DCompile(s.data(), s.size(), name, nullptr, nullptr, "main", "cs_5_0", D3DCOMPILE_OPTIMIZATION_LEVEL3,
                         0, &code, &err);
    if (FAILED(hr) && err)
        printf("%s\n", (char *)err->GetBufferPointer());
    ck(hr);
    ComPtr<ID3D11ComputeShader> cs;
    ck(d->CreateComputeShader(code->GetBufferPointer(), code->GetBufferSize(), nullptr, &cs));
    return cs;
}
// Vectores conocidos por bloques de 4 x 4. La prueba aísla la reconstrucción final.
// Comparar el RGB con la referencia en una franja de tres píxeles a cada lado.
double render(ID3D11ComputeShader *cs, bool lat, int fg, int bg, int phase, bool cut = false)
{
    float t = lat ? (pattern == LongerPrediction ? 1.75f : 1.5f) : .5f;
    int tx = phase + int(fg * t);
    Img a(W * H), b(W * H), m(W * H / 16), p(W * H / 256), q(W * H / 256);
    for (int y = 0; y < H; ++y)
        for (int x = 0; x < W; ++x)
        {
            a[y * W + x] = pixel(x, y, phase, 0);
            b[y * W + x] = pixel(x, y, phase + fg, bg);
        }
    for (int y = 0; y < H / 4; y++)
        for (int x = 0; x < W / 4; x++)
        {
            bool track = body(x * 4 + 2, y * 4 + 2, tx);
            if (pattern == Noisy && ((x * 237 + y * 839 + phase * 13) % 11) == 3)
                track = !track;
            int v = track ? fg : bg;
            if (track && pattern == Turning)
                v += int(round((y * 4 + 2 - 70 + 12) * fg / 64.));
            if (pattern == 1)
                v += ((x * 419 + y * 883 + phase * 13) % 3) - 1;
            m[y * W / 4 + x] = {v * .5f, 0, t, .002f};
        }
    for (int y = 0; y < H / 16; y++)
        for (int x = 0; x < W / 16; x++)
        {
            p[y * W / 16 + x] = {(body(x * 16 + 8, y * 16 + 8, phase) ? fg : bg) * .5f, 0, 0, 0};
            q[y * W / 16 + x] = {(body(x * 16 + 8, y * 16 + 8, phase + fg) ? fg : bg) * -.5f, 0, 0, 0};
        }
    auto out = tex(W, H, DXGI_FORMAT_R8G8B8A8_UNORM, 4, D3D11_BIND_UNORDERED_ACCESS);
    auto read = tex(W, H, DXGI_FORMAT_R8G8B8A8_UNORM, 4, 0);
    auto global =
        tex(64, 4, lat ? DXGI_FORMAT_R32G32B32A32_FLOAT : DXGI_FORMAT_R32_FLOAT, 16, D3D11_BIND_UNORDERED_ACCESS);
    ComPtr<ID3D11UnorderedAccessView> ov, gv;
    ck(d->CreateUnorderedAccessView(out.Get(), nullptr, &ov));
    ck(d->CreateUnorderedAccessView(global.Get(), nullptr, &gv));
    ID3D11UnorderedAccessView *u[] = {ov.Get(), gv.Get()};
    const float zero[4] = {};
    c->ClearUnorderedAccessViewFloat(gv.Get(), zero);
    c->CSSetUnorderedAccessViews(0, 2, u, nullptr);
    auto bind = [&](UINT i, int w, int h, void *data, DXGI_FORMAT f = DXGI_FORMAT_R32G32B32A32_FLOAT, int bytes = 16) {
        auto input = tex(w, h, f, bytes, D3D11_BIND_SHADER_RESOURCE, data);
        ComPtr<ID3D11ShaderResourceView> v;
        ck(d->CreateShaderResourceView(input.Get(), nullptr, &v));
        c->CSSetShaderResources(i, 1, v.GetAddressOf());
    };
    bind(0, W, H, a.data());
    bind(1, W, H, b.data());
    bind(2, W / 4, H / 4, m.data());
    vector<float> still(W * H / 2, 0);
    float cutV = cut ? 1.f : 0.f;
    bind(3, W / 2, H / 2, still.data(), DXGI_FORMAT_R32G32_FLOAT, 8);
    bind(4, 1, 1, &cutV, DXGI_FORMAT_R32_FLOAT, 4);
    bind(6, W / 16, H / 16, q.data());
    bind(7, W / 16, H / 16, p.data());
    struct C
    {
        unsigned w, h, qw, qh;
        float t, z, s, sg;
        unsigned ex, cut, w0, h0;
        float th, tau;
        union {
            float stretch;
            unsigned flags;
        };
        union {
            unsigned mode;
            float cost;
        };
    } cb{};
    cb.w = W;
    cb.h = H;
    cb.qw = W / 4;
    cb.qh = H / 4;
    cb.t = t;
    cb.z = .02f;
    cb.s = 3;
    cb.sg = lat ? .192f : .035f;
    cb.ex = lat ? 13 : 0;
    cb.w0 = W / 2;
    cb.h0 = H / 2;
    cb.th = .45f;
    cb.tau = .08f;
    if (lat)
    {
        cb.stretch = 2;
        cb.mode = 0x4c0f27ff;
    }
    else
    {
        cb.flags = 0x4c702f19;
        cb.cost = .03f;
    }
    D3D11_BUFFER_DESC def = {};
    def.ByteWidth = 64;
    def.BindFlags = D3D11_BIND_CONSTANT_BUFFER;
    D3D11_SUBRESOURCE_DATA init = {&cb};
    ComPtr<ID3D11Buffer> buffer;
    ck(d->CreateBuffer(&def, &init, &buffer));
    c->CSSetConstantBuffers(0, 1, buffer.GetAddressOf());
    D3D11_SAMPLER_DESC samp = {};
    samp.AddressU = samp.AddressV = samp.AddressW = D3D11_TEXTURE_ADDRESS_CLAMP;
    samp.Filter = D3D11_FILTER_MIN_MAG_MIP_LINEAR;
    samp.MaxLOD = D3D11_FLOAT32_MAX;
    ComPtr<ID3D11SamplerState> sampler;
    ck(d->CreateSamplerState(&samp, &sampler));
    c->CSSetSamplers(0, 1, sampler.GetAddressOf());
    c->CSSetShader(cs, nullptr, 0);
    c->Dispatch(W / 16, H / 8, 1);
    c->CopyResource(read.Get(), out.Get());
    D3D11_MAPPED_SUBRESOURCE map;
    ck(c->Map(read.Get(), 0, D3D11_MAP_READ, 0, &map));
    int count = 0;
    double err = 0;

    double ie = 0, oe = 0;
    for (int y = 4; y < H - 4; ++y)
        for (int x = 32; x < W - 32; ++x)
        {
            bool center = body(x, y, tx);
            if (!cut && center == body(x - 3, y, tx) && center == body(x + 3, y, tx) && center == body(x, y + 3, tx) &&
                center == body(x, y - 3, tx))
                continue;
            P v = cut ? b[y * W + x] : pixel(x, y, tx, int(bg * t));
            auto u = (unsigned char *)map.pData + y * map.RowPitch + 4 * x;
            double delta = (abs(v.r * 255 - u[0]) + abs(v.g * 255 - u[1]) + abs(v.b * 255 - u[2])) / 3.;

            err += delta * 3;
            count += 3;
        }

    c->Unmap(read.Get(), 0);
    c->ClearState();
    return err / count;
}
float renderRT(ID3D11ComputeShader *cs, int test)
{
    Img col(W * H), mask(W * H), nil(W * H);
    for (int y = 0; y < H; ++y)
        for (int x = 0; x < W; ++x)
        {
            bool top = y < 78;
            float l = (top && test != 1 ? .75f : .26f);
            if (test == 5 && !top)
                l = 0;
            if (test == 7 && top && x != 128)
                l = .26;
            col[y * W + x] = {powf(l, 2.2f), powf(l, 2.2f), powf(l, 2.2f), l};
            mask[y * W + x] = {float((test == 2 && top) || (test == 3 && !top)), 6.f, (test == 4 && top) ? 20.f : 0.f,
                               0};
        }
    auto out = tex(W, H, DXGI_FORMAT_R32G32B32A32_FLOAT, 16, D3D11_BIND_UNORDERED_ACCESS);
    auto read = tex(W, H, DXGI_FORMAT_R32G32B32A32_FLOAT, 16, 0);
    auto ref = tex(W, H, DXGI_FORMAT_R32G32B32A32_FLOAT, 16, D3D11_BIND_UNORDERED_ACCESS);
    ComPtr<ID3D11UnorderedAccessView> ov, gv;
    ck(d->CreateUnorderedAccessView(out.Get(), nullptr, &ov));
    ck(d->CreateUnorderedAccessView(ref.Get(), nullptr, &gv));
    ID3D11UnorderedAccessView *u[] = {ov.Get(), gv.Get()};
    c->CSSetUnorderedAccessViews(0, 2, u, nullptr);
    auto bind = [&](UINT i, void *data, DXGI_FORMAT f = DXGI_FORMAT_R32G32B32A32_FLOAT, int bytes = 16) {
        auto input = tex(W, H, f, bytes, D3D11_BIND_SHADER_RESOURCE, data);
        ComPtr<ID3D11ShaderResourceView> v;
        ck(d->CreateShaderResourceView(input.Get(), nullptr, &v));
        c->CSSetShaderResources(i, 1, v.GetAddressOf());
    };
    bind(0, nil.data());
    bind(1, nil.data());
    bind(2, col.data());
    bind(3, mask.data());
    bind(4, col.data());
    bind(5, nil.data());
    vector<float> dil(W * H, 1.f);
    bind(6, dil.data(), DXGI_FORMAT_R32_FLOAT, 4);
    struct C
    {
        unsigned w, h, dbg;
        float tope, ao, gi, str, hud, refl, range, tint, giro, edge, step, borde, giroV;
    } cb{W, H, 512, .6, 2.6, .85, 1, 1, test == 6 ? 0.f : test == 8 ? .12f : .36f, .3, .3, 0, 1, 3, 1, 4};
    D3D11_BUFFER_DESC def = {};
    def.ByteWidth = 64;
    def.BindFlags = D3D11_BIND_CONSTANT_BUFFER;
    D3D11_SUBRESOURCE_DATA init = {&cb};
    ComPtr<ID3D11Buffer> buffer;
    ck(d->CreateBuffer(&def, &init, &buffer));
    c->CSSetConstantBuffers(0, 1, buffer.GetAddressOf());
    D3D11_SAMPLER_DESC samp = {};
    samp.AddressU = samp.AddressV = samp.AddressW = D3D11_TEXTURE_ADDRESS_CLAMP;
    samp.Filter = D3D11_FILTER_MIN_MAG_MIP_LINEAR;
    samp.MaxLOD = D3D11_FLOAT32_MAX;
    ComPtr<ID3D11SamplerState> sampler;
    ck(d->CreateSamplerState(&samp, &sampler));
    c->CSSetSamplers(0, 1, sampler.GetAddressOf());
    c->CSSetShader(cs, nullptr, 0);
    c->Dispatch(W / 8, H / 8, 1);
    c->CopyResource(read.Get(), ref.Get());
    D3D11_MAPPED_SUBRESOURCE map;
    ck(c->Map(read.Get(), 0, D3D11_MAP_READ, 0, &map));
    auto at = [&](int x, int y) { return ((P *)((char *)map.pData + y * map.RowPitch))[x]; };
    P floor = at(128, 92);
    printf("test %d, alpha %.4f, energy %.4f\n", test, floor.a, floor.r);
    for (int y = 0; y < H; y++)
        for (int x = 0; x < W; x++)
        {
            P v = at(x, y);
            if (!isfinite(v.r + v.g + v.b + v.a) || v.a < 0 || v.a > .361f || v.r > v.a + .0001f ||
                (y < 66 && v.a != 0))
                exit(4);
        }
    c->Unmap(read.Get(), 0);
    c->ClearState();
    return floor.a;
}

int main()
{
    ck(D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_WARP, nullptr, 0, nullptr, 0, D3D11_SDK_VERSION, &d, nullptr, &c));
    auto f = compile("rt-filter.hlsl");
    // 0 suelo liso, 1 sin borde, 2 HUD en origen, 3 HUD en destino, 4 movimiento
    // independiente, 5 banda negra, 6 efecto desactivado, 7 línea fina, 8 reflejo suave.
    float strong = renderRT(f.Get(), 0);
    if (!(strong > 0))
        return 1;
    for (int k = 1; k <= 7; k++)
        if (renderRT(f.Get(), k) > 0)
            return 5;
    float soft = renderRT(f.Get(), 8);
    if (!(soft > 0 && soft < strong))
        return 6;

    for (bool lat : {false, true})
    {
        auto prev = compile(lat ? "base-lat.hlsl" : "base-fg.hlsl");
        auto next = compile(lat ? "current-lat.hlsl" : "current-fg.hlsl");
        for (int group = 0; group < 2; ++group)
        {
            double before = 0, after = 0;
            int n = 0;
            for (pattern = group * 3; pattern < group * 3 + 3; ++pattern)
            {
                if (!lat && pattern == LongerPrediction)
                    continue;
                for (int fg : {0, 4, -8, 12})
                    for (int bg : {-16, 8, 20})
                        for (int shift : {0, 1, 2, 3})
                        {
                            before += render(prev.Get(), lat, fg, bg, shift);
                            after += render(next.Get(), lat, fg, bg, shift);
                            n++;
                        }
            }
            printf("%s group %d n=%d contour MAE (0-255) %.3f -> %.3f\n", lat ? "low" : "quality", group, n, before / n,
                   after / n);
            if (!(after <= before))
                return 7;
        }
        pattern = Standard;
        auto ae = render(next.Get(), lat, 6, -14, 2, true);
        printf("cut MAE %.3f\n", ae);
        if (ae > .51)
            return 3;
    }
    return 0;
}
