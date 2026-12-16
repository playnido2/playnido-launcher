// Ejecuta Sobel, acumulación de interfaz y composición con una luz artificial
// conocida. Con una iluminación neutra no se detectarían fugas del filtro.
using Raw=ComPtr<ID3D11Texture2D>;
const DXGI_FORMAT wide=DXGI_FORMAT_R32G32B32A32_FLOAT, scalar=DXGI_FORMAT_R32_FLOAT, rgb8=DXGI_FORMAT_R8G8B8A8_UNORM;
Raw memory(DXGI_FORMAT format,void* data=nullptr, int w=W,int h=H) {
    return tex(w,h,format,format==wide ? sizeof(P) : 4,D3D11_BIND_UNORDERED_ACCESS|D3D11_BIND_SHADER_RESOURCE,data);
}
template<typename T> vector<T> values(Raw src, DXGI_FORMAT format) {
    auto buf=tex(W,H,format,sizeof(T),0);
    c->CopyResource(buf.Get(),src.Get());
    D3D11_MAPPED_SUBRESOURCE map;
    ck(c->Map(buf.Get(),0,D3D11_MAP_READ,0,&map));
    vector<T> v(W*H);
    for(int y=0;y<H;++y) memcpy(&v[y*W],(char*)map.pData+y*map.RowPitch,W*sizeof(T));
    c->Unmap(buf.Get(),0);
    return v;
}
template<typename T> void pass(ComPtr<ID3D11ComputeShader> sh, const T& cb,initializer_list<Raw> inputs,
                              initializer_list<Raw> outputs,int workgroup=8) {
    static_assert(sizeof(T)==64);
    c->ClearState();
    int slot=0;
    for(const Raw& tex:inputs) {
        ComPtr<ID3D11ShaderResourceView> view;
        if(tex) ck(d->CreateShaderResourceView(tex.Get(),nullptr,&view));
        c->CSSetShaderResources(slot++,1,view.GetAddressOf());
    }
    slot=0;
    for(const Raw& tex:outputs) {
        ComPtr<ID3D11UnorderedAccessView> view;
        ck(d->CreateUnorderedAccessView(tex.Get(),nullptr,&view));
        c->CSSetUnorderedAccessViews(slot++,1,view.GetAddressOf(),nullptr);
    }
    D3D11_BUFFER_DESC def={};
    def.ByteWidth=64;def.BindFlags=D3D11_BIND_CONSTANT_BUFFER;
    D3D11_SUBRESOURCE_DATA init={&cb};
    ComPtr<ID3D11Buffer> buffer;
    ck(d->CreateBuffer(&def,&init,&buffer));
    c->CSSetConstantBuffers(0,1,buffer.GetAddressOf());
    D3D11_SAMPLER_DESC samp={};
    samp.AddressU=samp.AddressV=samp.AddressW=D3D11_TEXTURE_ADDRESS_CLAMP;
    samp.Filter=D3D11_FILTER_MIN_MAG_MIP_LINEAR;samp.MaxLOD=D3D11_FLOAT32_MAX;
    ComPtr<ID3D11SamplerState> sampler;
    ck(d->CreateSamplerState(&samp,&sampler));
    c->CSSetSamplers(0,1,sampler.GetAddressOf());
    c->CSSetShader(sh.Get(),nullptr,0);
    c->Dispatch((W+workgroup-1)/workgroup,(H+7)/8,1);
    c->ClearState();
}
int verifyUi() {
    double first[2]={}, backdrop[2]={}, variation[2]={}, scene[2]={}, ramp[2]={};
    int changedUi[2]={},testedUi[2]={};
    for(int next=0;next<=1;next++) {
        string prefix=next?"current-rt-":"base-rt-";
        auto shader=[&](string key){return compile((prefix+key+".hlsl").c_str());};
        auto sobel=shader("Sobel"),accum=shader("Accum"),comp=shader("Comp"),estab=shader("Estab");
        Img blank(W*H),illum(W*H),refl(W*H);
        vector<unsigned> packed(W*H);
        vector<float> signal(W*H);
        auto no=memory(wide,blank.data()),lastHud=no,lastL=memory(scalar,signal.data());
        auto flow=memory(wide,blank.data(),W/8,H/8);
        Img vectors(W/8*H/8,P{-2.5f,.5f,.01f,0});
        auto pan=memory(wide,vectors.data(),W/8,H/8);
        for(int frame=0;frame<16;frame++) {
            // Menú en movimiento, cambio de foco, texto sobre fondo animado, salida.
            vector<int> kind(W*H);
            int focus=(frame/2)%4;
            int panelX=28+min(frame,5)*4, panelY=19+frame%3;
            Img color(W*H);
            for(int y=0;y<H;y++) for(int x=0;x<W;x++) {
                int i=y*W+x;
                float bg=.41f+.14f*sinf(.093f*x+.07f*y+.15f*frame)+.10f*cosf(.031f*x-.115f*y-.2f*frame);
                // Sin interfaz: relieve fino, movimiento y textura irregular.
                // La protección de menús no debe borrar el efecto del escenario.
                if(frame==12) bg+=.07f*sinf(.72f*x-.37f*y)+.06f*cosf(.18f*x+1.12f*y);
                if(frame==13) {
                    unsigned n=(unsigned(x)*189719u+unsigned(y)*7314449u)^15379u;
                    n=(n^(n>>13))*1140071481u;
                    bg+=.17f*((n&65535)/65535.f-.5f);
                }
                if(frame>=14) bg=y<(frame==14?78:80)?.75f:.26f;
                float l=bg;
                if(frame<10) {
                    int u=x-panelX,v=y-panelY;
                    if(u>=0 && u<138 && v>=0 && v<84) {
                        kind[i]=1;
                        l=frame<5 ? .14f+.065f*bg : .085f+.42f*bg;
                        if(v>=8 && v<76 && u>=5 && u<132 && (v-8)/17==focus) {
                            l=.43f+(frame<5?.036f:.21f)*bg;
                            kind[i]=2;
                        }
                        if(u>=10 && u<96 && v>=12 && v<76 && (v-12)%17<8 &&
                           ((u%7==0 || u%7==4) || (u%7<4 && (v-12)%17%4==0))) {
                            l=.93f;kind[i]=3;
                        }
                    }
                    if(x>47 && x<195 && y>117 && y<128 && (x%7==0 || x%7==4 || (x%7<4 && y%4==0))) {
                        l=.76f+.17f*bg;kind[i]=4;
                    }
                }
                signal[i]=l;
                color[i]={l*l,l*l,l*l,l};
                packed[i]=0xff000000u|unsigned(round(l*255))*0x10101u;
                illum[i]={.86f,.86f,.86f,l};
                refl[i]={.013f,.009f,.019f,.05f};
            }
            auto lum=memory(scalar,signal.data()),rgb=memory(wide,color.data());
            auto sob=memory(DXGI_FORMAT_R16G16_FLOAT),hud=memory(wide),hist=memory(wide);
            unsigned dims[16]={W,H};
            pass(sobel,dims,{lum},{sob});
            struct AC {unsigned w,h,bw,bh,valid;float len,clip,jump;unsigned ha,hb;float rem[6];}
                ac{W,H,W/8,H/8,0xf0000000u|unsigned(frame>0),12,1.25f,1};
            pass(accum,ac,{no,no,frame>0 && frame<=11?pan:flow,lum,lastL,lastHud,rgb,sob},{hist,hud});
            auto dst=memory(rgb8,packed.data()),light=memory(wide,illum.data()),mirror=memory(wide,refl.data());
            struct CC {unsigned w,h,dbg,refl;float ww,wh,scale,protect,low,hi,lift,sat,pad[4];}
                cc{W,H,0,1,W,H,1,1,.05f,.18f,2.5f,.8f};
            pass(comp,cc,{light,mirror,no,hud},{dst},16);
            auto out=values<unsigned>(dst,rgb8);
            int tested[5]={},changed[5]={},all=0,lit=0;
            for(int i=0;i<W*H;i++) {
                int k=kind[i];
                if(k==0) { all++; lit+=packed[i]!=out[i]; }
                if(k==0 && frame<10 && i%W<216) continue;
                tested[k]++;
                changed[k]+=packed[i]!=out[i];

            }
            if(frame<10) {
                scene[next]+=double(lit)/all/10;
                for(int k=1;k<=4;k++) {
                    if(tested[k]==0 || (next && k>1 && changed[k])) return 17;
                    changedUi[next]+=changed[k];testedUi[next]+=tested[k];
                    first[next]+=double(changed[k])/tested[k]/40;
                }
                if(frame==0 || frame==5) printf("RT %d frame %d changed panel %d/%d, focus %d/%d, glyphs %d/%d, subtitles %d/%d\n",
                    next,frame,changed[1],tested[1],changed[2],tested[2],changed[3],tested[3],changed[4],tested[4]);
            }
            if(next && (changed[0]!=tested[0] || changed[1])) printf("frame %d backdrop %d/%d panel leaks %d\n",frame,changed[0],tested[0],changed[1]);
            if(frame<12) backdrop[next]+=double(changed[0])/tested[0]/12;
            if(frame>=10 && next && changed[0] < .95*tested[0]) return 20;
            lastHud=hud;lastL=lum;
        }
        // El factor de luz oscila sobre la misma captura. Luego se enciende
        // otra luz brusca y cambia la escena. No deben quedar restos.
        vector<float> l(W*H,.42f),f(W*H);
        auto flk=memory(scalar,f.data()),prior=no;
        lastL=memory(scalar,l.data());
        float last=0;
        for(int frame=0;frame<36;frame++) {
            float scale=frame<22 ? ((frame%2)==0?.865f:.915f) : (frame==22?1.16f:1.12f);
            if(frame==23) fill(l.begin(),l.end(),.8f);
            // Rampa de luz real sobre una superficie sin cambio de color.
            if(frame>=24) scale=.92f+.014f*(frame-24);
            fill(illum.begin(),illum.end(),P{scale,scale,scale,l[0]});
            auto light=memory(wide,illum.data()),out=memory(wide),temp=memory(scalar),lum=memory(scalar,l.data());
            struct EC {unsigned w,h,bw,bh,valid;float k,lo,hi,vmax,atten,pad[6];}
                ec{W,H,W/8,H/8,unsigned(frame>0 && frame!=24),.85f,.002f,.012f,32,.4f};
            pass(estab,ec,{light,prior,flk,lum,lastL,flow},{out,temp});
            float a=values<P>(out,wide)[W*64+96].r;
            if(!isfinite(a) || (frame>=22 && frame<=24 && abs(a-scale)>.0001f)) return 18;
            if(frame>=6 && frame<22) variation[next]+=abs(last-a)/16;
            if(frame>24) {
                if(a<last-.0001f) return 22;
                ramp[next]+=abs(a-scale)/11;
            }
            last=a;flk=temp;prior=out;lastL=lum;
        }
        printf("RT %d changed UI pixels %d/%d\n",next,changedUi[next],testedUi[next]);
        printf("RT %d ramp MAE %.5f\n",next,ramp[next]);
        printf("RT %d all background lit while panels on %.3f%%\n",next,scene[next]*100);
        printf("RT %d mean changed UI %.3f%%, lit background %.3f%%, factor oscillation %.5f\n",
            next,first[next]*100,backdrop[next]*100,variation[next]);
    }
    if(ramp[1]>ramp[0] || scene[1]<scene[0] || changedUi[1]>changedUi[0] || backdrop[1]<backdrop[0]) return 23;
    // Release 5302 already preserved every UI pixel and cut flicker to .00081.
    if(first[1]!=0 || backdrop[1]<.999 || scene[1]<.79 || variation[1]>.001 || variation[1]>variation[0]+1e-6) return 19;
    return 0;
}
