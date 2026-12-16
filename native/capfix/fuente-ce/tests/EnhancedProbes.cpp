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
    LowContrast,
    Diagonal,
    Swing,
    Occluded,
    FastPan,
    RaisedArm,
    Crossing,
    Cloth,
    Climbing
};
int pattern = 0;
bool hardMotion = false, variableLight = false;
float instant = 0;
bool cameraHistory = false;
float previousPan = 0, targetPan = 0;
double fieldError = 0;
int fieldPixels = 0;
void panHistory(Img& gm,int bg) {
    gm[0].r=bg*.5f;gm[3].r=1;
    if(cameraHistory) {gm[64].r=previousPan*.5f;gm[67].r=1;}
}
bool pillar(int x, int y, int shift)
{
    return abs(x-97+shift-y/9)<7 || abs(x-159+shift-y/9)<4;
}
bool body(int x, int y, int shift)
{
    x -= 117 + shift;
    y -= 70;
    if(pattern==Diagonal) y-=int(round(.5f*shift));
    if(pattern==Climbing) y+=int(round(.75f*shift));
    if (pattern == Turning)
        x -= int(round((y + 12) * shift / 64.));
    int a = abs(x);
    if(pattern==RaisedArm && x>=17) {
        int lift=clamp(shift,-18,18);
        return (x<46 && abs(y+8+(x-17)*(12+lift)/27)<3) ||
            (x>=44 && x<49 && abs(y+20+lift)<5);
    }
    if(pattern==Swing && y>=-10 && y<28 && abs(x-((y+10)*shift/64))>16) {
        int arm = abs(x-((y+10)*shift/64));
        return abs(arm-20-(y+10)/5)<3;
    }
    return (x * x + (y + 29) * (y + 29) < 13 * 13) || (a < 7 && y >= -17 && y < -8) ||
           (a < 18 - y / 9 && y >= -12 && y <= 24) ||
           (y > 24 && y < 65 && abs(a - 8 - (y - 24) / 6) < (pattern == ThinLimbs ? 3 : 6)) ||
           (y >= -10 && y < 20 && abs(a - 19 - y / 4) < (pattern == 3 ? 2 : 5));
}
P pixel(int x, int y, int sx, int bg)
{
    if(pattern==Crossing && pillar(x,y,sx)) return {.18f,.18f,.16f,1};
    if(pattern==Occluded && (abs(x-107)<4 || abs(x-143)<5)) return {.13f,.24f,.078f,1};
    if (body(x, y, sx))
    {
        if(pattern==Diagonal) y-=int(round(.5f*sx));
        if(pattern==Climbing) y+=int(round(.75f*sx));
        if(pattern==Cloth) {
            float k=.39f+.19f*sinf(.61f*(x-sx)+.85f*y);
            return {k,.23f,.096f+.46f*k,1};
        }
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
    if(pattern>=RaisedArm) {
        float l=.34f+.12f*sinf(.22f*g+.13f*y)+.16f*cosf(.09f*g-.17f*y);
        return {l*.78f,.15f+l,.22f+l*.73f,1};
    }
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
// Starting with block motion for the two real frames, exercise prediction,
 // forward/backward selection, and both refinement passes before synthesis.
ID3D11ComputeShader *selectMotion = nullptr, *refineMotion = nullptr;
void predict(const Img& a,const Img& b,Img& p,Img& q,Img& m,float t,int bg)
{
    const int w=W/2,h=H/2;
    vector<float> lp(w*h),lc(w*h),still(w*h*2);
    auto luma = [](P v) { return .2126f*v.r+.7152f*v.g+.0722f*v.b; };
    for(int y=0;y<H;y++) for(int x=0;x<W;x++) {
        lp[y/2*w+x/2] += luma(a[y*W+x])*.25f;
        lc[y/2*w+x/2] += luma(b[y*W+x])*.25f;
    }
    auto bind = [&](int slot,int width,int height,const void* ptr,DXGI_FORMAT fmt=DXGI_FORMAT_R32G32B32A32_FLOAT,int bytes=16) {
        auto image=tex(width,height,fmt,bytes,D3D11_BIND_SHADER_RESOURCE,const_cast<void*>(ptr));
        ComPtr<ID3D11ShaderResourceView> srv;
        ck(d->CreateShaderResourceView(image.Get(),nullptr,&srv));
        c->CSSetShaderResources(slot,1,srv.GetAddressOf());
    };
    bind(0,w,h,lp.data(),DXGI_FORMAT_R32_FLOAT,4);bind(1,w,h,lc.data(),DXGI_FORMAT_R32_FLOAT,4);
    bind(2,w/8,h/8,p.data());bind(3,w/8,h/8,q.data());
    bind(4,w,h,still.data(),DXGI_FORMAT_R32G32_FLOAT,8);
    int h1=(h+15)/16, h3=(h+63)/64;
    Img p1(w/16*h1,{bg*.25f,0,0,0}),q1(w/16*h1,{-bg*.25f,0,0,0}),q3(w/64*h3,{-bg*.0625f,0,0,0});
    bind(5,w/16,h1,p1.data());bind(6,w/16,h1,q1.data());bind(7,w/64,h3,q3.data());
    Img gm(64*4);
    panHistory(gm,bg);
    auto model=tex(64,4,DXGI_FORMAT_R32G32B32A32_FLOAT,16,D3D11_BIND_UNORDERED_ACCESS,gm.data());
    auto dst=tex(w/2,h/2,DXGI_FORMAT_R32G32B32A32_FLOAT,16,D3D11_BIND_UNORDERED_ACCESS);
    auto cpu=tex(w/2,h/2,DXGI_FORMAT_R32G32B32A32_FLOAT,16,0);
    ComPtr<ID3D11UnorderedAccessView> ov,gv;
    ck(d->CreateUnorderedAccessView(dst.Get(),nullptr,&ov));
    ck(d->CreateUnorderedAccessView(model.Get(),nullptr,&gv));
    ID3D11UnorderedAccessView* u[]={ov.Get(),gv.Get()};
    c->CSSetUnorderedAccessViews(0,2,u,nullptr);
    D3D11_SAMPLER_DESC samp={};
    samp.AddressU=samp.AddressV=samp.AddressW=D3D11_TEXTURE_ADDRESS_CLAMP;
    samp.Filter=D3D11_FILTER_MIN_MAG_MIP_LINEAR;samp.MaxLOD=D3D11_FLOAT32_MAX;
    ComPtr<ID3D11SamplerState> sampler;
    ck(d->CreateSamplerState(&samp,&sampler));c->CSSetSamplers(0,1,sampler.GetAddressOf());
    for(int pass=0;pass<3;pass++) {
        if(pass) bind(5,w/2,h/2,m.data());
        struct Constants {
            unsigned width,height,bx,by;float t,k,tau,still;
            unsigned w,h,flags; float zd,lam,hole;unsigned pad;float zp;
        } cb{w/2,h/2,w/8,h/8,t,.01f,.08f,3,w,h,2|16|64|128,pass?.01f:.25f,.01f,.005f,0,0};
        if(cameraHistory && pass==2) cb.flags|=2048;  // production braking is on the last refinement
        D3D11_BUFFER_DESC def={};def.ByteWidth=sizeof(cb);def.BindFlags=D3D11_BIND_CONSTANT_BUFFER;
        D3D11_SUBRESOURCE_DATA init={&cb};ComPtr<ID3D11Buffer> buffer;
        ck(d->CreateBuffer(&def,&init,&buffer));c->CSSetConstantBuffers(0,1,buffer.GetAddressOf());
        c->CSSetShader(pass?refineMotion:selectMotion,nullptr,0);
        c->Dispatch((w/2+15)/16,(h/2+7)/8,1);
        c->CopyResource(cpu.Get(),dst.Get());
        D3D11_MAPPED_SUBRESOURCE map;
        ck(c->Map(cpu.Get(),0,D3D11_MAP_READ,0,&map));
        for(int y=0;y<h/2;y++) memcpy(m.data()+y*w/2,(char*)map.pData+y*map.RowPitch,w/2*sizeof(P));
        c->Unmap(cpu.Get(),0);
    }
    c->ClearState();
}
// Exposure and a moving patch of light, plus block noise only in the two
// captured frames. The target is the underlying clean scene at time t.
P lighting(P p, int x, int y, float t, bool capture) {
    float gain=.93f+.048f*t+.083f*sinf(.065f*x+.034f*y+.52f*t);
    float noise=capture?.009f*sinf(1.47f*(x/4)+.74f*(y/4)+2.17f*t):0.f;
    return {p.r*gain+noise,p.g*gain+noise,p.b*gain+noise,1};
}
double render(ID3D11ComputeShader *cs, bool lat, int fg, int bg, int phase, bool cut = false, bool text=false)
{
    float t = instant > 0 ? instant : lat ? (pattern == LongerPrediction ? 1.75f : 1.5f) : .5f;
    int tx = phase + int(fg * t);
    Img a(W * H), b(W * H), m(W * H / 16), p(W * H / 256), q(W * H / 256);
    for (int y = 0; y < H; ++y)
        for (int x = 0; x < W; ++x)
        {
            a[y * W + x] = pixel(x, y, phase, 0);
            b[y * W + x] = pixel(x, y, phase + fg, bg);
            if(variableLight) {
                a[y*W+x]=lighting(a[y*W+x],x,y,0,true);
                b[y*W+x]=lighting(b[y*W+x],x,y,1,true);
            }
            if(text && x>=51 && x<=193 && y>=70 && y<=94) {
                float v=x%2?.88f:.08f;
                a[y*W+x]=b[y*W+x]={v,v,v,1};
            }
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
            if(pattern==Occluded && (abs(x*4+2-107)<4 || abs(x*4+2-143)<5)) v=0;
            m[y * W / 4 + x] = {v * .5f, pattern==Diagonal && track ? .25f*fg:0.f, t, .002f};
        }
    for (int y = 0; y < H / 16; y++)
        for (int x = 0; x < W / 16; x++)
        {
            p[y * W / 16 + x] = {(body(x * 16 + 8, y * 16 + 8, phase) ? fg : bg) * .5f, 0, 0, 0};
            q[y * W / 16 + x] = {(body(x * 16 + 8, y * 16 + 8, phase + fg) ? fg : bg) * -.5f, 0, 0, 0};
            int px=x*16+8,py=y*16+8,idx=y*W/16+x;
            if(pattern==Diagonal) {
                if(body(px,py,phase)) p[idx].g=.25f*fg;
                if(body(px,py,phase+fg)) q[idx].g=-.25f*fg;
            }
            if(pattern==Crossing) {
                if(pillar(px,py,phase)) p[idx].r=-.5f*fg;
                if(pillar(px,py,phase+fg)) q[idx].r=.5f*fg;
            }
            if(pattern==Climbing) {
                if(body(px,py,phase)) p[idx].g=-.375f*fg;
                if(body(px,py,phase+fg)) q[idx].g=.375f*fg;
            }
            if(pattern==Cloth && ((17*x+37*y)%5)==0) {
                p[idx].r+=.5f;
                q[idx].r+=.5f;
            }
            if(pattern==Occluded && (abs(px-107)<4 || abs(px-143)<5)) { p[idx]={};q[idx]={}; }
        }
    if(selectMotion) predict(a,b,p,q,m,t,bg);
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
    if(hardMotion && lat) {
        Img gm(64*4);
        panHistory(gm,bg);
        c->UpdateSubresource(global.Get(),0,nullptr,gm.data(),64*sizeof(P),0);
    }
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
        cb.mode = 0x4c0f27ff | (hardMotion ? 2048u:0u);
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
            if(text && (x<51 || x>=193 || y<70 || y>=94)) continue;
            bool contour = center != body(x-3,y,tx) || center != body(x+3,y,tx) ||
                           center != body(x,y+3,tx) || center != body(x,y-3,tx);
            if (!cameraHistory && !text && !cut && !contour) continue;
            P v = cut || text ? b[y * W + x] : pixel(x, y, tx, int(bg * t));
            if(cameraHistory) {
                int i=int(floorf(targetPan));
                float a=targetPan-i;
                P l=pixel(x,y,tx,i),r=pixel(x,y,tx,i+1);
                v={l.r+(r.r-l.r)*a,l.g+(r.g-l.g)*a,l.b+(r.b-l.b)*a,1};
            }
            if(variableLight) v=lighting(v,x,y,t,false);
            auto u = (unsigned char *)map.pData + y * map.RowPitch + 4 * x;
            double delta = (abs(v.r * 255 - u[0]) + abs(v.g * 255 - u[1]) + abs(v.b * 255 - u[2])) / 3.;

            if(cameraHistory) {
                if(!center && !contour) {fieldError+=delta;fieldPixels++;}
                if(!contour) continue;
            }
            err += delta * 3;
            count += 3;
        }

    c->Unmap(read.Get(), 0);
    c->ClearState();
    return err / count;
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
#include "EnhancedCamera.h"
#include "EnhancedCharacter.h"
#include "EnhancedNight.h"
int main(int argc, char** argv)
{
    ck(D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_WARP, nullptr, 0, nullptr, 0, D3D11_SDK_VERSION, &d, nullptr, &c));
    if(argc>1 && string(argv[1])=="night") return DarkScene::verify();
    if(argc>1 && string(argv[1])=="ui") return verifyUi();
    if(argc>1 && string(argv[1])=="camera") return verifyCamera();
    if(argc>1 && (string(argv[1])=="character" || string(argv[1])=="character-low")) {
        int flow=verifyOpticalCorrections();
        if (flow) return flow;
        int prediction=verifyCharacter();
        if (!prediction) prediction=verifyCharacter(false,true);
        if (prediction || string(argv[1])=="character-low") return prediction;
        return verifyCharacter(true);
    }
    if(argc>1 && string(argv[1])=="fractional") return verifyMaskPan(true,true);
    if(argc>1 && string(argv[1])=="surface") {
        int result=verifySurface();
        if(result) return result;
        result=verifyMaskPan();
        if(result) return result;
        result=verifyMaskPan(true);
        return result?result:verifyTemporal();
    }
    if(argc>1) {
        bool mixed=string(argv[1])=="mixed";
        variableLight=string(argv[1])=="exposure";
        hardMotion=string(argv[1])=="fast" || mixed || variableLight;
        double totals[2]={},byScene[Climbing+1]={};
        for(int next=0;next<2;next++) {
            auto sel=compile(next?"current-sel.hlsl":"base-sel.hlsl");
            auto ref=compile(next?"current-ref.hlsl":"base-ref.hlsl");
            auto fin=compile(next?"current-lat.hlsl":"base-lat.hlsl");
            selectMotion=sel.Get();refineMotion=ref.Get();
            int n=0;
            vector<int> scenes=variableLight ? vector<int>{ThinLimbs,Swing,Occluded,Cloth}:
                                           mixed ? vector<int>{RaisedArm,Crossing,Cloth,Climbing}:
                                           hardMotion ? vector<int>{Diagonal,Swing,Occluded,FastPan}:
                                           vector<int>{Standard,ThinLimbs,Turning,LowContrast};
            for(int scene:scenes) {
                pattern=scene;double mae=0;
                for(float t:{1.25f,1.50f,1.75f}) {
                    instant=t;
                    for(int fg:{0,4,-8,12}) for(int bg:{-16,8,20}) {
                        // La misma métrica en paneos rápidos con oclusores, giro
                        // de las extremidades y movimiento vertical independiente.
                        if(variableLight) mae+=render(fin.Get(),true,-fg,-bg*2,7);
                        else if(mixed) mae+=render(fin.Get(),true,-fg*2,-bg,-5);
                        else mae+=render(fin.Get(),true,hardMotion?fg*2:fg,hardMotion?bg*2:bg,hardMotion?3:1);
                        n++;
                    }
                }
                printf("model %d case %d MAE %.3f\n",next,scene,mae/36.);
                if(!next) byScene[scene]=mae;
                else if(mae>byScene[scene]+.001) return 24;
                totals[next]+=mae;
            }
            printf("model %d mean, %d predictions %.3f\n",next,n,totals[next]/n);
        }
        return totals[1]>totals[0]?11:0;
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
        if (lat) for(float t : {1.25f,1.50f,1.75f}) {
            instant=t;
            double before=0,after=0;
            int n=0;
            for(int scene:{Standard,ThinLimbs,Turning,Noisy,LowContrast}) {
                pattern=scene;
                for(int fg:{0,4,-8,12}) for(int bg:{-16,8,20}) for(int shift:{0,2}) {
                    before+=render(prev.Get(),lat,fg,bg,shift);
                    after+=render(next.Get(),lat,fg,bg,shift);
                    n++;
                }
            }
            printf("x4 t=%.2f n=%d contour MAE %.3f -> %.3f\n",t,n,before/n,after/n);
            if(!(after<=before)) return 10;
            instant=0;
        }
        pattern = Standard;
        if(lat) {
            double text = render(next.Get(),true,24,-32,1,false,true);
            printf("Static text over moving character MAE %.3f\n",text);
            if(text>.51) return 21;
        }
        auto ae = render(next.Get(), lat, 6, -14, 2, true);
        printf("cut MAE %.3f\n", ae);
        if (ae > .51)
            return 3;
    }
    return 0;
}
