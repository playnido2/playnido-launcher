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
float renderRT(ID3D11ComputeShader *cs, int test, const Img* prior=nullptr, Img* save=nullptr, bool cut=false)
{
    const bool trace=test>=20;
    const bool shade=(test>=9 && test<=13) || test==17 || test==18;
    Img col(W * H), mask(W * H), nil(W * H), relief(W * H), motion(W * H);
    for (int y = 0; y < H; ++y)
        for (int x = 0; x < W; ++x)
        {
            bool top = y < 78;
            float l = (top && test != 1 ? .75f : .26f);
            if (test == 5 && !top)
                l = 0;
            if (test == 7 && top && x != 128)
                l = .26;
            if (trace) {
                l=.36f;
                relief[y*W+x]={x>=130 && test!=22 ? .32f : 0.f,.02f,test==20 ? .60f : -.60f,0};
            }
            if (test == 14 && top) l = .726f;
            if (test == 15 && top) l = .494f;
            if (test == 16) motion[y*W+x] = { top ? -8.f : 8.f,0,0,0 };
            if (shade) {
                l = .32f + .11f * sinf(x*.16f) + .09f * sinf(y*.25f);
                if (test==12) l=0;
                if (test==13) l=.50f;
                if (test<=11) relief[y*W+x] = {(l-.32f)*.65f,.02f,0,.015f};
                if (test==17 || test==18) {
                    l=.4f;
                    relief[y*W+x]={.021f*clamp(x-128,-5,5),.02f,test==17?.65f:-.65f,0};
                }
            }
            col[y * W + x] = {powf(l, 2.2f), powf(l, 2.2f), powf(l, 2.2f), l};
            mask[y * W + x] = {float(test == 11 || (test == 2 && top) || (test == 3 && !top)), 6.f, (test == 4 && top) ? 20.f : 0.f,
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
    bind(0, trace ? relief.data() : nil.data());
    bind(1, trace ? col.data() : relief.data());
    bind(2, col.data());
    bind(3, mask.data());
    bind(4, col.data());
    bind(5, motion.data());
    bind(7, prior ? const_cast<P*>(prior->data()) : nil.data());
    vector<float> dil(W * H, 1.f);
    bind(6, dil.data(), DXGI_FORMAT_R32_FLOAT, 4);
    struct C
    {
        unsigned w, h, dbg;
        float tope, ao, gi, str, hud, refl, range, tint, giro, edge, step, borde, giroV;
    } cb{W, H, 512, .6, 2.6, .85, 1, 1, test == 6 || shade ? 0.f : test == 8 ? .12f : .36f, .3, .3, 0, 1, 3, 1, 4};
    if(prior && !cut) cb.dbg |= 4;
    if (shade) { float level=test==9?1.1f:2.8f; cb.ao*=level; cb.gi*=level; }
    D3D11_BUFFER_DESC def = {};
    def.ByteWidth = 64;
    def.BindFlags = D3D11_BIND_CONSTANT_BUFFER;
    D3D11_SUBRESOURCE_DATA init = {&cb};
    struct TraceCB {
        unsigned w,h,frame,dirs,steps;
        float rad,hpx,bias,start,shd,farR,up,icw,ich,thick,cont;
    } traceCB{W,H,0,4u|(150u<<8),6,12,12,.05f,2,.8f,16,0,1.f/W,1.f/H,1.3f,0};
    if(trace) init.pSysMem=&traceCB;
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
    c->CopyResource(read.Get(), trace || shade ? out.Get() : ref.Get());
    D3D11_MAPPED_SUBRESOURCE map;
    ck(c->Map(read.Get(), 0, D3D11_MAP_READ, 0, &map));
    auto at = [&](int x, int y) { return ((P *)((char *)map.pData + y * map.RowPitch))[x]; };
    if(trace) {
        double occ=0;
        for(int y=32;y<112;y++) for(int x=124;x<128;x++) {
            P k=at(x,y);
            if(!isfinite(k.r+k.g+k.b+k.a) || k.a<0 || k.a>1) exit(16);
            occ+=k.a;
        }
        c->Unmap(read.Get(),0);
        c->ClearState();
        return float(occ/(80*4));
    }
    if(shade) {
        float centerShade=at(128,72).r;
        double error=0;
        for(int y=0;y<H;y++) for(int x=0;x<W;x++) {
            P k=at(x,y);
            if(!isfinite(k.r+k.g+k.b) || k.r<.65f || k.r>1.3f) exit(9);
            error+=abs(k.r-1)*col[y*W+x].a*255;
        }
        c->Unmap(read.Get(),0);
        c->ClearState();
        return (test==17 || test==18) ? centerShade : float(error/(W*H));
    }
    P floor = at(128, 92);
    printf("test %d, alpha %.4f, energy %.4f\n", test, floor.a, floor.r);
    for (int y = 0; y < H; y++)
        for (int x = 0; x < W; x++)
        {
            P v = at(x, y);
            if(save) (*save)[y*W+x]=v;
            if (!isfinite(v.r + v.g + v.b + v.a) || v.a < 0 || v.a > .361f || v.r > v.a + .0001f ||
                (y < 66 && v.a != 0))
                exit(4);
        }
    c->Unmap(read.Get(), 0);
    c->ClearState();
    return test==14 || test==15 ? floor.r : floor.a;
}

#include "EnhancedUi.h"
#include "EnhancedSurface.h"
#include "EnhancedNight.h"
int main(int argc, char** argv)
{
    ck(D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_WARP, nullptr, 0, nullptr, 0, D3D11_SDK_VERSION, &d, nullptr, &c));
    if(argc>1 && string(argv[1])=="night") return DarkScene::verify();
    if(argc>1 && string(argv[1])=="ui") return verifyUi();
    if(argc>1 && string(argv[1])=="fractional") return verifyMaskPan(true,true);
    if(argc>1 && string(argv[1])=="surface") {
        int result=verifySurface();
        if(result) return result;
        result=verifyMaskPan();
        if(result) return result;
        result=verifyMaskPan(true);
        return result?result:verifyTemporal();
    }
    auto f = compile("rt-filter.hlsl");
    // 0 suelo liso, 1 sin borde, 2 HUD en origen, 3 HUD en destino, 4 movimiento
    // independiente, 5 banda negra, 6 efecto desactivado, 7 línea fina, 8 reflejo suave.
    Img prior(W*H);
    float strong = renderRT(f.Get(), 0, nullptr, &prior);
    if (!(strong > 0))
        return 1;
    for (int k = 1; k <= 7; k++)
        if (renderRT(f.Get(), k) > 0)
            return 5;
    float soft = renderRT(f.Get(), 8);
    if (!(soft > 0 && soft < strong))
        return 6;

    float lowRT=renderRT(f.Get(),9), highRT=renderRT(f.Get(),10);
    printf("RT relative to off, synthetic scene mean change (0-255) low %.2f high %.2f\n", lowRT,highRT);
    if(!(highRT>lowRT && highRT>2.0))return 8;
    for(int test:{11,12,13}) if(renderRT(f.Get(),test)>.01)return 9;
    // Real hit history is accepted only when the surface, motion and lighting
    // agree. Absent contact, HUD, motion in the opposite direction and cuts reset it.
    float lit=renderRT(f.Get(),17), back=renderRT(f.Get(),18);
    printf("Directional response %.4f, %.4f\n",lit,back);
    if(!(lit<.985f && back>1.015f)) return 12;
    float raw=renderRT(f.Get(),14), stable=renderRT(f.Get(),14,&prior);
    float before=prior[92*W+128].r;
    printf("Reflection energy %.5f, next %.5f, stabilized %.5f\n",before,raw,stable);
    if(!(before>stable && stable>raw) || abs(raw-renderRT(f.Get(),14,&prior,nullptr,true))>.0001f) return 13;
    if(abs(renderRT(f.Get(),15)-renderRT(f.Get(),15,&prior))>.0001f) return 14;
    for(int k: {1,2,3,4,5,6,7,16}) if(renderRT(f.Get(),k,&prior)>.0001f) return 15;
    // Sobresaliente a la derecha, con luz a la derecha o a la izquierda.
    // Muestreamos ciclos completos del patrón de trazado y también un plano sin oclusores.
    for(const char* variant:{"base-rt-Trace.hlsl","current-rt-Trace.hlsl"}) {
        auto trace=compile(variant);
        float forward=renderRT(trace.Get(),20), reverse=renderRT(trace.Get(),21), flat=renderRT(trace.Get(),22);
        printf("%s contact %.4f, reverse %.4f, flat %.4f\n",variant,forward,reverse,flat);
        if(variant[0]=='c' && (!(forward>reverse+.015f) || flat>.001f)) return 16;
    }
    return 0;
}
