// Isolate the material response in the actual final RT filter. Stable and shaky
// history get exactly the same receiver, illumination and camera motion.
int verifySurface() {
    struct FilterCB {
        unsigned w,h,dbg; float tope,ao,gi,str,hud,refl,range,tint,giro,edge,step,borde,giroV;
    } cb{W,H,0,.60f,2.6f*2.8f*1.18f*1.12f,.85f*2.8f,1,1,.36f,.3f,.30f,0,1,3,1,4};
    double recovered[2]={},blink[2]={},glint[2]={},rough[2]={},smooth[2]={},ripple[2]={},jump[2]={},detail[2]={},colorGrain[2]={};
    for(int v=0;v<=1;v++) {
        auto filter=compile(v?"current-rt-Filter.hlsl":"base-rt-Filter.hlsl");
        Img blank(W*H),flow(W*H/64,P{-1,0,.004f,0});
        vector<float> mask(W*H,1);
        auto prev=memory(wide,blank.data()),sil=memory(scalar,mask.data()),pan=memory(wide,flow.data(),W/8,H/8);
        for(int material=0;material<6;material++) {
            double alpha=0,energy=0,delta=0,steps=0,amount=0;
            Img before;
            const int n=material==2?2:14;
            for(int t=0;t<n;t++) {
                Img col(W*H),coarse(W*H/16),lit(W*H),rel(W*H),hud(W*H);
                for(int y=0;y<H;y++) for(int x=0;x<W;x++) {
                    int i=y*W+x, u=material==2 ? x : x-t;
                    unsigned bits=unsigned(u)*189719u+unsigned(y)*7314449u;
                    bits=(bits^(bits>>13))*1140071481u;
                    float grain=(bits&65535)/65535.f-.5f;
                    float noise=.0026f*sinf(.72f*x+.37f*y+2.7f*t);
                    float l=y<78?.65f+.13f*sinf(.2f*u)+.09f*cosf(.35f*y+.11f*u)+.053f*sinf(.77f*u):.26f;
                    if(material==4 && y>=78) {
                        // La compresión hace alternar una zona oscura entre
                        // suelo mate y liso. Un destello perdido dura un fotograma.
                        l=.12f+.002f*sinf(.19f*u)+(t%2?.020f:.004f)*sinf(.84f*x+.72f*y);
                    }
                    if((material==0 || (material==5 && t<5)) && y>=78) {
                        // Matte stone, with seams and a mix of slow / fine variation.
                        l+=.026f*sinf(.27f*u+.42f*y)+.014f*cosf(.85f*u-.4f*y)+.040f*grain;
                        if(y%17==0 || (u+(y/17%2)*18)%36==0) l-=.052f;
                    }
                    if(material==2) {
                        l=.41f+.012f*sinf(.58f*x-.29f*y)+.035f*cosf(.21f*x+.51f*y);
                        float a=.016f+.015f*sinf(.8f*x+.66f*y);
                        lit[i]={a*.32f,a*.2f,a*.4f,a};
                        rel[i]={.028f*sinf(.14f*u+.06f*y),.015f,.005f,-.015f};
                    } else l+=noise;
                    float linear=powf(l,2.2f);
                    col[i]={linear,linear,linear,l};
                    if(material==3 && y>=78) {
                        // Two mineral pigments with equal perceptual luma. A
                        // luma-only material classifier treats this as glass.
                        float k=.064f*sinf(.61f*u+.57f*y)+.06f*grain;
                        col[i]={powf(l+k,2.2f),powf(l-k*.2126f/.7152f,2.2f),linear,l};
                    }
                    auto &p=coarse[(y/4)*(W/4)+x/4];
                    p.r+=col[i].r/16;p.g+=col[i].g/16;p.b+=col[i].b/16;p.a+=l/16;
                    hud[i]={0,t%2?2.f:6.f,1,0};
                }
                auto light=memory(wide),mirror=memory(wide);
                cb.dbg=512|256|32|((material!=2 && t>0)?4:0);
                pass(filter,cb,{memory(wide,lit.data()),memory(wide,rel.data()),memory(wide,col.data()),
                     memory(wide,hud.data()),memory(wide,coarse.data(),W/4,H/4),pan,sil,prev},{light,mirror});
                auto now=values<P>(material!=2?mirror:light,wide);
                for(int y=material!=2?87:12;y<(material!=2?104:H-12);y++) for(int x=38;x<218;x++) {
                    int i=y*W+x;
                    if(!isfinite(now[i].r) || !isfinite(now[i].a)) return 25;
                    if(material==4 && t>1) {
                        // Cambio de luz lineal convertido a niveles de salida.
                        auto lift=[](P q) {
                            float base=powf(.12f,2.2f);
                            return 255*(powf(base*(1-q.a)+q.r,1.f/2.2f)-.12f);
                        };
                        float change=abs(lift(now[i])-lift(before[i-1]));
                        blink[v]+=change;
                        glint[v]+=change>12;
                    }
                    // Pasadas varias imágenes de suelo liso, el reflejo
                    // debe volver sin dejar apagada la zona para siempre.
                    if(material==5 && t>=10) recovered[v]+=now[i].a;
                    alpha+=now[i].a;
                    amount+=abs(now[i].r-1);
                    if(t>0) {
                        energy+=abs(now[i].r);
                        delta+=abs(now[i].r-before[material==2?i:i-1].r);
                        steps++;
                    }
                }
                if(material!=2) prev=mirror;
                before=now;
            }
            double mean=alpha/steps*(n-1)/n;
            if(material==4) {
                blink[v]/=steps*(n-2)/(n-1);
                glint[v]/=steps*(n-2)/(n-1);
                printf("RT %d dark ground blink %.4f, glints %.4f%%\n",v,blink[v],100*glint[v]);
            }
            if(material==5) {
                recovered[v]/=steps*(n-10)/(n-1);
                printf("RT %d recovered gloss %.5f\n",v,recovered[v]);
            }
            if(material==0) rough[v]=mean;
            if(material==3) colorGrain[v]=mean;
            if(material==1) {smooth[v]=mean;ripple[v]=delta/max(1e-8,energy);}
            if(material==2) {jump[v]=delta/steps;detail[v]=amount/steps/2;}
        }
        printf("RT %d color grain reflection %.6f\n",v,colorGrain[v]);
        printf("RT %d mean reflection alpha stone %.6f smooth %.6f, relative pan error %.6f, history step %.6f, lighting change %.6f\n",
               v,rough[v],smooth[v],ripple[v],jump[v],detail[v]);
    }
    // FB84F4BA was already at .000042 for rough stone. Keep that floor and
    // require improvement on a mixed-pigment floor at the same light level.
    if(colorGrain[1]>.005 || colorGrain[1]>colorGrain[0] || smooth[1]<.08 || rough[1]>.00005 || rough[1]>rough[0]+1e-8) return 26;
    if(ripple[1]>ripple[0] || jump[1]>.0001 || jump[1]>jump[0] || detail[1]<detail[0]*.85) return 27;
    if(!(recovered[1]>=.96*recovered[0] && blink[1]<5 && blink[1]<=blink[0] && glint[1]<.08 && glint[1]<=glint[0])) return 39;
    return 0;
}

// Sideways pans over high contrast masonry, foliage and railings. The noisy
// run adds signal noise, subpixel flow errors and a five-frame stop. Follow
// both the world-space correspondence and the fixed screen position.
int verifyMaskPan(bool noisy=false,bool fractional=false) {
    double falseMask[2][3]={},flicker[2][3]={},uiLoss[2][3]={};
    for(int v=0;v<=1;v++) {
        string prefix=v?"current-rt-":"base-rt-";
        auto sobel=compile((prefix+"Sobel.hlsl").c_str()),accum=compile((prefix+"Accum.hlsl").c_str());
        Img blank(W*H),flow(W*H/64,P{-2,0,.005f,0});
        vector<float> signal(W*H);
        auto no=memory(wide,blank.data()),pan=memory(wide,flow.data(),W/8,H/8);
        for(int scene=0;scene<3;scene++) {
            Raw lastHud=no,lastL=memory(scalar,signal.data());
            Img before;
            double count=0,target=0;
            float offset=0;
            for(int t=0;t<(noisy?21:14);t++) {
                float step=noisy && t>=9 && t<=13 ? 0 : fractional?1.625f:2;
                offset+=step;
                if(noisy) {
                    fill(flow.begin(),flow.end(),P{-float(step)+.032f*sinf(t*1.72f),0,.005f,0});
                    pan=memory(wide,flow.data(),W/8,H/8);
                }
                Img col(W*H);
                vector<int> ui(W*H);
                for(int y=0;y<H;y++) for(int x=0;x<W;x++) {
                    int i=y*W+x;
                    auto scenery=[&](int u) {
                        float l=.43f+.032f*sinf(.19f*u+.22f*y)+.028f*cosf(.54f*y-.11f*u);
                        if(scene==0) {
                            if(y%14<2 || (u+(y/14%2)*14)%28<2) l-=.135f;
                        } else if(scene==1) {
                            l+=.135f*sinf(.3f*u-.65f*y)+.099f*cosf(.82f*u+.16f*y)+.048f*sinf(1.37f*u-.39f*y);
                        } else if(y>=44 && y<117 && (u%11<3 || y<47 || y>=114)) {
                            l=.14f+.026f*sinf(.27f*u+.11f*y);
                        }
                        return l;
                    };
                    float u=x-offset+66;
                    int at=int(floorf(u));
                    float l=scenery(at);
                    if(fractional) l+=(u-at)*(scenery(at+1)-l);
                    // Translucent counter over the pan plus a small white aiming mark.
                    bool glyph=x>16 && x<61 && y>14 && y<26 && (x%7==0 || x%7==4 || (x%7<4 && y%4==0));
                    bool aim=(abs(x-128)<5 && y==72) || (abs(y-72)<5 && x==128);
                    if(glyph || aim) {l=.88f+.10f*l;ui[i]=1;}
                    if(noisy) l+=.0035f*sinf(x*.91f+y*1.34f+2.03f*t);
                    signal[i]=l;col[i]={l*l,l*l,l*l,l};
                }
                auto lum=memory(scalar,signal.data()),rgb=memory(wide,col.data());
                auto sob=memory(DXGI_FORMAT_R16G16_FLOAT),hud=memory(wide),hist=memory(wide);
                unsigned dims[16]={W,H};
                pass(sobel,dims,{lum},{sob});
                struct AC {unsigned w,h,bw,bh,valid;float len,clip,jump;unsigned ha,hb;float rem[6];}
                    ac{W,H,W/8,H/8,0xf0000000u|unsigned(t>0),12,1.25f,1};
                pass(accum,ac,{no,no,pan,lum,lastL,lastHud,rgb,sob},{hist,hud});
                auto now=values<P>(hud,wide);
                auto weight=[](float a){float t=clamp((a-.20f)/.34f,0.f,1.f);return t*t*(3-2*t);};
                if(t>=3) for(int y=4;y<H-4;y++) for(int x=8;x<W-8;x++) {
                    int i=y*W+x;
                    float cur=weight(now[i].r);
                    if(!isfinite(cur)) return 28;
                    if(ui[i]) {uiLoss[v][scene]+=1-cur;target++;}
                    if(x<85 && y<40 || abs(x-128)<17 && abs(y-72)<17) continue;
                    falseMask[v][scene]+=cur;
                    int previous=i-int(step);
                    float last=weight(before[previous].r);
                    if(fractional) last+=(step-int(step))*(weight(before[previous-1].r)-last);
                    flicker[v][scene]+=abs(cur-last);
                    count++;
                }
                before=now;lastHud=hud;lastL=lum;
            }
            falseMask[v][scene]/=count;flicker[v][scene]/=count;uiLoss[v][scene]/=target;
            printf("mask %d scene %d noisy %d background masked %.5f, motion-corrected change %.5f, glyph loss %.5f\n",
                v,scene,noisy?fractional?2:1:0,falseMask[v][scene],flicker[v][scene],uiLoss[v][scene]);
        }
    }
    for(int j=0;j<3;j++)
        if(falseMask[1][j]>.02 || flicker[1][j]>.005 || uiLoss[1][j]>.001 ||
           falseMask[1][j]>falseMask[0][j]+1e-6 || flicker[1][j]>flicker[0][j]+1e-6 || uiLoss[1][j]>uiLoss[0][j]+1e-6) return 29;
    return 0;
}

// Subpixel camera movement, jitter in the estimated relief, compression noise,
// a value step and a visibility cut. Compare the output with the known shading,
// not with the previous frame. A delayed or blurred response also incurs error.
int verifyTemporal() {
    double mae[2][2]={};
    for(int v=0;v<=1;v++) {
        auto stab=compile(v?"current-rt-Estab.hlsl":"base-rt-Estab.hlsl");
        Img blank(W*H),flow(W*H/64),col(W*H);
        vector<float> lum(W*H),truth(W*H),f(W*H);
        auto no=memory(wide,blank.data());
        for(int scene=0;scene<2;scene++) {
            float dx=scene==0?1.375f:0.f,dy=scene==0?-.625f:0.f;
            fill(flow.begin(),flow.end(),P{-dx,-dy,.005f,0});
            auto motion=memory(wide,flow.data(),W/8,H/8),lastL=memory(scalar,f.data()),prior=no,flk=lastL;
            double count=0;
            for(int t=0;t<27;t++) {
                for(int y=0;y<H;y++) for(int x=0;x<W;x++) {
                    int i=y*W+x;
                    float a=x-t*dx,b=y-t*dy;
                    float base=.37f+.05f*sinf(.19f*a+.25f*b)+.060f*cosf(.15f*b-.26f*a);
                    float noise=(scene?.012f:.004f)*sinf(x*1.1f-y*1.5f+t*2.35f);
                    float k=.93f+.062f*sinf(.11f*a+.09f*b)+.034f*cosf(.13f*b-.06f*a);
                    float lightNoise=.043f*cosf(.13f*x+.14f*y+t*2.76f)+.024f*sinf(.49f*x-.24f*y+1.79f*t);
                    if(t==24) {k+=.27f;lightNoise=0;}
                    if(t>24) {base+=.31f; k=1.09f;lightNoise=0;}
                    lum[i]=base+noise;truth[i]=k;
                    col[i]={k+lightNoise,k+lightNoise,k+lightNoise,lum[i]};
                }
                auto current=memory(wide,col.data()),l=memory(scalar,lum.data()),out=memory(wide),temp=memory(scalar);
                struct EC {unsigned w,h,bw,bh,valid;float k,lo,hi,vmax,atten,pad[6];}
                    ec{W,H,W/8,H/8,unsigned(t>0 && t!=26),.85f,.002f,.012f,32,.4f};
                pass(stab,ec,{current,prior,flk,l,lastL,motion},{out,temp});
                auto result=values<P>(out,wide);
                for(int y=22;y<H-22;y++) for(int x=42;x<W-42;x++) {
                    int i=y*W+x;
                    float diff=abs(result[i].r-truth[i]);
                    if(!isfinite(diff) || (t>=24 && diff>.0001f)) return 30;
                    if(t>=5 && t<24) {mae[v][scene]+=diff;count++;}
                }
                prior=out;lastL=l;flk=temp;
            }
            mae[v][scene]/=count;
            printf("RT %d temporal shading MAE scene %d %.6f\n",v,scene,mae[v][scene]);
        }
    }
    return mae[1][0]>.0052 || mae[1][1]>.0052 || mae[1][0]>mae[0][0] || mae[1][1]>mae[0][1] ? 31 : 0;
}
