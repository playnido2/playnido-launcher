// Validación de la cadena completa de Nido RT a nivel alto. Un desplazamiento
// conocido deja medir el cambio de la iluminación AÑADIDA por el motor sobre el
// mismo punto de la escena. El cuantizado y el ruido ya visibles se descuentan.
// No se entrega al motor el campo de movimiento de referencia.
namespace DarkScene {
struct Constants {
    unsigned v[16]{};
    explicit Constants(unsigned w=W,unsigned h=H) {v[0]=w;v[1]=h;}
    void fields(int n,initializer_list<float> values) {
        for(float f:values) { memcpy(v+n,&f,4);n++; }
    }
};
float night(float x, float y, int scene) {
    // Mampostería oscura, reja recortada contra ventanas, farol y suelo.
    float lit=sinf(.052f*x+.013f*y),tile=cosf(.32f*x-.16f*y)*sinf(.57f*y+.036f*x);
    float l=.245f+.092f*lit+.026f*tile+.016f*sinf(.72f*x+.64f*y)+.058f*sinf(.04f*y);
    float b=x+float(int(y/9)%2)*11;
    if(fmodf(y,9.f)<1.25f || fmodf(b,23.f)<1.5f) l*=.78f;
    float u=fmodf(x,151.f);
    if(u<29 && y>19 && y<74 && (u-14)*(u-14)+(y-41)*(y-41)*.38f<351)
        l=.61f+.075f*tile+.08f*lit;
    if(y<90 && u<38 && (fmodf(x,10.5f)<1.25f || abs(y-60)<1.35f)) l=.058f+.02f*tile;
    if(u>97 && u<103 && y>24 && y<96) l=.051f;
    if(u>93 && u<107 && y>13 && y<29) l=.9f;
    if(y>=95) {
        l=.165f+.05f*lit+.057f*tile+.022f*sinf(1.67f*x-2.53f*y);
        if(scene==2 && y>95) l=.168f+.0017f*tile;
    }
    return l;
}
struct Result {
    double delta=0, energy=0, mask=0, jumps=0, count=0, floor=0;
};
int verify() {
    constexpr int scenes=8;
    Result metrics[2][scenes]{};
    for(int v=0;v<2;v++) {
        string prefix=v?"current-rt-":"base-rt-";
        auto shader=[&](string key){return compile((prefix+key+".hlsl").c_str());};
        auto prep=shader("Prep"),down=shader("Down"),height=shader("Height");
        auto mvc=shader("MvCoarse"),mvf=shader("MvFine"),trace=shader("Trace");
        auto sobel=shader("Sobel"),den=shader("Atrous"),dil=shader("Dilate"),acc=shader("Accum");
        auto filter=shader("Filter"),flat=shader("Flat"),est=shader("Estab"),comp=shader("Comp");
        const int CW=W/4,CH=H/4;
        for(int scene=0;scene<scenes;scene++) {
            Result& m=metrics[v][scene];
            auto pl=memory(scalar),pc=memory(scalar,nullptr,CW,CH),pm=memory(wide,nullptr,CW/4,CH/4);
            auto ph=memory(wide),pu=memory(wide),pr=memory(wide),ps=memory(wide),pf=memory(scalar);
            vector<float> last(W*H),lastUi(W*H);
            // 0 ruido de captura, 1 giro subpíxel, 2 giro con superficie mojada,
            // 3 paneo lento al pasar por una zona oscura.
            // 4 giro a la izquierda con grano de color, 5 cambio de sentido
            // con una breve pausa. La referencia interpola hacia ambos lados.
            auto position=[&](int t) {
            if(scene>=6) return 3.625f*min(t,15-t);
            if(scene==4) return -1.625f*t;
                if(scene==5) return 4.875f*min(min(t,7),16-t);
                return (scene==0?0.f:scene==1?3.375f:scene==2?6.f:.375f)*t;
            };
            for(int t=0;t<16;t++) {
                float dx=position(t)-position(t-1);
                int step=int(floorf(dx));
                float sub=dx-step;
                vector<unsigned> packed(W*H);
                for(int y=0;y<H;y++) for(int x=0;x<W;x++) {
                    int i=y*W+x;
                    float a=x+position(t)+200;
                    float l=0;
                    for(float k:{.125f,.375f,.625f,.875f}) l+=.25f*night(a+k,float(y),scene);
                    if(scene==3) l=.12f+.55f*l+.035f*cosf(.09f*a+.062f*y);
                    if(y>51 && abs(x-128)<(y<67?8:14+(y-67)/6))
                        l=.063f+.032f*sinf(x*.73f+y*.14f)+.008f*sinf(y*.62f);
                    l+=.0038f*sinf(1.7f*t+1.6f*x+.27f*y)+.005f*cosf(.82f*t+.66f*x-.47f*y);
                // Un cartel gris pasa por encima de una pared sin relieve. La
                // segunda toma descubre la pared después de un giro y se para.
                if (scene>=6 && (scene==6 || t>=4)) {
                    l=y<78 ? .64f+.069f*cosf(.072f*a)+.027f*sinf(.4f*a)
                       : (scene==6 ? .34f : .19f)+.0018f*cosf(x*.61f+t*.42f);
                    if (scene==7 && t>=8) l=.19f;
                }
                unsigned val=unsigned(max(.0f,min(1.f,l))*255+.5f);
                    packed[i]=0xff000000u+val*0x010101u;
                    if(scene==4) {
                        auto byte=[](float v) {return unsigned(clamp(v,0.f,1.f)*255+.5f);};
                        float noise=.013f*cosf(.38f*y-.54f*x+1.3f*t);
                        unsigned red=byte(l*1.13f+noise),blue=byte(l*.83f-noise);
                        packed[i]=0xff000000u|(red<<16)|(val<<8)|blue;
                    }
                }
                Raw target=memory(rgb8,packed.data()),color=memory(wide),lum=memory(scalar);
                auto coarse=memory(wide,nullptr,CW,CH),cl=memory(scalar,nullptr,CW,CH);
                auto mv=memory(wide,nullptr,W/8,H/8),cm=memory(wide,nullptr,CW/4,CH/4);
                auto relief=memory(wide),light=memory(wide),tmp=memory(wide),sob=memory(DXGI_FORMAT_R16G16_FLOAT);
                auto hud=memory(wide),hist=memory(wide),d0=memory(scalar),d1=memory(scalar);
                auto a=memory(wide),b=memory(wide),g=memory(wide),r=memory(wide),s=memory(wide),f=memory(scalar);
                Constants q;
                q.v[2]=1;q.fields(4,{1.f/W,1.f/H});
                pass(prep,q,{target},{color,lum});
                q=Constants(CW,CH);q.fields(4,{1.f/W,1.f/H});
                pass(down,q,{lum,color},{cl,coarse});
                q=Constants();q.fields(4,{1.f/CW,1.f/CH,.0125f*H,1.25f,3,1,.15f,3});
                pass(height,q,{lum,cl},{relief});
                q=Constants(CW,CH);q.v[2]=CW/4;q.v[3]=CH/4;q.v[4]=t>0;
                pass(mvc,q,{cl,pc,pm},{cm});
                q=Constants();q.v[2]=W/8;q.v[3]=H/8;q.v[4]=CW/4;q.v[5]=CH/4;q.v[6]=t>0;
                pass(mvf,q,{lum,pl,cm},{mv});
                q=Constants();q.v[3]=4+(150<<8);q.v[4]=6;
                q.fields(5,{.05f*H,.05f*H,.05f,3,2.24f,.12f*H,1,1.f/CW,1.f/CH,1.3f,0});
                pass(trace,q,{relief,color,coarse},{light});
                q=Constants();pass(sobel,q,{lum},{sob});
                q.v[2]=1;q.fields(4,{.025f});pass(den,q,{light,color,sob},{tmp});
                q.v[2]=2;pass(den,q,{tmp,color,sob},{light});
                q=Constants();q.v[2]=W/8;q.v[3]=H/8;q.v[4]=0xf0000000u|unsigned(t>0);
                q.fields(5,{12,1.25f,1});q.v[8]=0x287b3933;q.v[9]=0x2bae3a00;
                q.fields(10,{.015f,0,14,.15f,.08f});
                pass(acc,q,{light,ph,mv,lum,pl,pu,color,sob},{hist,hud});
                q=Constants();q.v[2]=1;pass(dil,q,{relief},{d0});
                q.v[2]=0;pass(dil,q,{d0},{d1});
                q.v[2]=256+32+512+(80<<10)+(35<<24)+(t?4:0);
                q.fields(3,{.60f,2.6f*2.8f*1.18f*1.12f,.85f*2.8f,1,1,.36f,.3f,.30f,0,1,3,1,4});
                pass(filter,q,{hist,relief,color,hud,coarse,mv,d1,pr},{a,r});
                q=Constants();q.v[2]=1;q.fields(4,{5,.12f,.30f});pass(flat,q,{a,relief},{b});
                q.v[2]=0;pass(flat,q,{b,relief},{g});
                q=Constants();q.v[2]=W/8;q.v[3]=H/8;q.v[4]=t>0;
                q.fields(5,{.85f,.002f,.012f,32,.4f});
                pass(est,q,{g,ps,pf,lum,pl,mv},{s,f});
                q=Constants();q.v[3]=1;q.fields(4,{float(W),float(H),1,1,.05f,.18f,2.5f,.8f});
                pass(comp,q,{s,r,relief,hud},{target},16);
                auto result=values<unsigned>(target,rgb8);
                auto masks=values<P>(hud,wide);
                vector<float> now(W*H),mask(W*H);
                for(int i=0;i<W*H;i++) {
                    now[i]=float(int((result[i]>>8)&255)-int((packed[i]>>8)&255));
                    mask[i]=masks[i].r>.4f?1.f:0.f;
                }
                for(int y=12;t>=4 && y<H-8;y++) for(int x=16;x<W-20;x++) {
                    int i=y*W+x;
                if(scene<6 && abs(x-128)<36) continue;
                if(scene>=6 && (y<89 || y>111)) continue;
                    int j=i+step;
                    float change=abs(now[i]-(last[j]+sub*(last[j+1]-last[j])));
                    m.delta+=change;m.energy+=abs(now[i]);m.mask+=abs(mask[i]-lastUi[j]);
                    m.jumps+=change>=5;m.count++;
                    if(y>105) m.floor+=change;
                }
                last.swap(now);lastUi.swap(mask);
                pl=lum;pc=cl;pm=cm;ph=hist;pu=hud;pr=r;ps=s;pf=f;
            }
            printf("Dark RT %d scene %d delta %.4f, energy %.4f, jumps %.4f%%, HUD %.4f%%, ground %.4f\n",
                v,scene,m.delta/m.count,m.energy/m.count,100*m.jumps/m.count,100*m.mask/m.count,m.floor/m.count);
        }
    }
    for(int j=0;j<scenes;j++) {
        const auto& a=metrics[0][j];const auto& b=metrics[1][j];
        // La reducción no debe conseguirse apagando la iluminación.
        if(j>=6) {
            // Evitar franjas o restos en movimiento. Se admite el redondeo de 8 bits.
            if(!(b.energy/b.count<1.6 && b.delta/b.count<.40 && b.jumps==0)) return 40;
            continue;
        }
        if(!(b.energy>.80*a.energy && b.delta<=1.01*a.delta && b.jumps<=a.jumps*1.02)) return 37;
        if(j==0 && b.mask>b.count*.01) return 38;
        if(j>0 && b.jumps>b.count*.0018) return 38;
    }
    return 0;
}
}
