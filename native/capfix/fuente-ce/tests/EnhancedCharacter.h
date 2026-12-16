// Compare an independent dark figure with a panning high-contrast background.
// The actual silhouette is rendered from geometry at three different times.
// Only the two captured frames and a block estimator reach the tested shader.
struct PersonRun {
    double edge=0,echo=0,veil=0,back=0;
    int ne=0,nb=0,ns=0,no=0;
};
bool figureAt(int x,int y,int shift,int swing) {
    x-=123+shift;
    y-=69;
    int width=15+(y+18)/11;
    bool hood=(x*x+(y+29)*(y+29)<12*12) || (abs(x)<9 && y<0 && y>-32);
    bool coat=y>-16 && y<42 && abs(x-(y>9?(y-9)*swing/60:0))<width;
    bool leg=y>=34 && y<62 && abs(abs(x)-9-(y-34)/6)<5;
    bool sleeve=y>=-12 && y<25 && abs(abs(x)-21-(y+10)/5-(y+12)*swing/90)<4;
    return hood || coat || leg || sleeve;
}
P characterPixel(int x,int y,int shift,int sway,int bg,int phase,bool noise) {
    int u=x-bg+512;
    float l=.56f+.16f*sinf(.19f*u+.04f*y)+.115f*cosf(.09f*u-.12f*y);
    if(u%37<4) l*=.46f;
    if((u/39+y/14)%3==0) l+=.11f;
    if(figureAt(x,y,shift,sway)) {
        int f=x-shift;
        l=.090f+.029f*cosf(.25f*f+.13f*y)+.017f*sinf(.74f*f+.38f*y);
        if((f+3*y)%42<2) l+=.034f;
    }
    if(noise) l+=.008f*sinf(.97f*x+.72f*y+1.93f*phase);
    l=clamp(l,.015f,.94f);
    return {l*.97f,l,l*1.04f,1};
}
// Run quality interpolation with its own bidirectional selector and the
// same coarse vectors and image pair as the low-latency estimator.
void interpolateCharacter(ComPtr<ID3D11ComputeShader> sel,ComPtr<ID3D11ComputeShader> fin,
        Img& a,Img& b,Img& p,Img& q,int pan,Raw st,Raw cut,Raw out) {
    constexpr int w=W/2,h=H/2,bh1=(h+15)/16,bh3=(h+63)/64;
    vector<float> lp(w*h),lc(w*h);
    auto luma = [](P v) { return .2126f*v.r+.7152f*v.g+.0722f*v.b; };
    for(int y=0;y<H;y++) for(int x=0;x<W;x++) {
        lp[y/2*w+x/2]+=luma(a[y*W+x])*.25f;
        lc[y/2*w+x/2]+=luma(b[y*W+x])*.25f;
    }
    auto fp=memory(wide,p.data(),w/8,h/8),fc=memory(wide,q.data(),w/8,h/8);
    Img p1(w/16*bh1,{pan*.25f,0,0,0}),q1(w/16*bh1,{-pan*.25f,0,0,0}),q3(w/64*bh3,{-pan*.0625f,0,0,0});
    vector<float> blank(64*4);
    auto global=memory(scalar,blank.data(),64,4),vectors=memory(wide,nullptr,W/4,H/4);
    struct SelCB {unsigned qw,qh,bx,by;float t,k,tau,still;unsigned w0,h0,ext,opts,bx1,by1,bx3,by3;}
        sb{W/4,H/4,w/8,h/8,.5f,.01f,.08f,3,w,h,0,0,w/16,bh1,w/64,bh3};
    pass(sel,sb,{memory(scalar,lp.data(),w,h),memory(scalar,lc.data(),w,h),fp,fc,st,
        memory(wide,p1.data(),w/16,bh1),memory(wide,q1.data(),w/16,bh1),memory(wide,q3.data(),w/64,bh3)},
        {vectors,global},16);
    struct FinCB {unsigned w,h,qw,qh;float t,z,s,sg;unsigned ex,cut,w0,h0;float th,tau;unsigned flags;float cost;}
        fb{W,H,W/4,H/4,.5f,.02f,3,.035f,0,0,w,h,.45f,.08f,0x4c702f19,.03f};
    pass(fin,fb,{memory(wide,a.data()),memory(wide,b.data()),vectors,st,cut,fc,fc,fp},{out,global},16);
}
int verifyCharacter(bool quality=false,bool running=false) {
    PersonRun scores[2][4]={};
    float zero=0;
    vector<float> still(W*H/2);
    auto st=memory(DXGI_FORMAT_R32G32_FLOAT,still.data(),W/2,H/2),cut=memory(scalar,&zero,1,1);
    struct FinCB {unsigned w,h,qw,qh;float t,z,s,sg;unsigned ex,cut,w0,h0;float th,tau,stretch;unsigned mode;}
        cb{W,H,W/4,H/4,1.5f,.02f,3,.192f,13,0,W/2,H/2,.45f,.08f,2,0x4c0f27ff};
    for(int v=0;v<=1;v++) {
        string prefix=v?"current-":"base-";
        auto sel=compile((prefix+(quality?"qsel.hlsl":"sel.hlsl")).c_str());
        ComPtr<ID3D11ComputeShader> ref;
        if(!quality) ref=compile((prefix+"ref.hlsl").c_str());
        auto fin=compile((prefix+(quality?"fg.hlsl":"lat.hlsl")).c_str());
        selectMotion=sel.Get();refineMotion=ref.Get();
        for(int mode=0;mode<4;mode++) {
            auto &s=scores[v][mode];
            int frames=0;
            for(int speed:{-36,-20,16,32}) for(int frame=0;frame<6;frame++) {
                int actor=mode==0?0:mode==1?2:mode==2?-6:(frame<3?4:-4);
                if (running) actor=mode==0?4:mode==1?6:mode==2?-8:10;
                int pan=mode==3 && frame>=3?-speed:speed;
                int shift=mode==3 && !running?4*min(frame,6-frame):actor*(frame-2);
                int wall=mode==3?speed*min(frame,6-frame):speed*frame;
                int sway=mode>=2?int(round(7*sinf(.65f*frame))):0;
                int swing=mode>=2?int(round(7*sinf(.65f*(frame+1)))):0;
                int mid=(sway+swing)/2;
                if(running) {
                    auto oscillate=[](float t){return int(round(11*sinf(t*.93f)));};
                    sway=oscillate(frame);swing=oscillate(frame+1);mid=oscillate(frame+1.5f);
                }
                Img a(W*H),b(W*H),m(W*H/16),p(W*H/256),q(W*H/256),gm(64*4);
                for(int y=0;y<H;y++) for(int x=0;x<W;x++) {
                    int i=y*W+x;
                    a[i]=characterPixel(x,y,shift,sway,wall,frame,true);
                    b[i]=characterPixel(x,y,shift+actor,swing,wall+pan,frame+1,true);
                }
                // Synthetic flow is intentionally coarse. Mistaken blocks vary
                // between frames like a change of estimator on a late delivery.
                for(int y=0;y<H/16;y++) for(int x=0;x<W/16;x++) {
                    int i=y*W/16+x,px=16*x+8,py=16*y+8;
                    bool lost=(17*x+7*y+frame*11)%5<(frame%2?1:3);
                    bool pa=!lost && figureAt(px,py,shift,sway);
                    bool pb=!lost && figureAt(px,py,shift+actor,swing);
                    p[i].r=(pa?actor:pan)*.5f;
                    q[i].r=-(pb?actor:pan)*.5f;
                }
                cameraHistory=true;
                previousPan=mode==3 && frame==3?speed:pan;
                panHistory(gm,pan);
                auto out=memory(rgb8);
                if(quality) interpolateCharacter(sel,fin,a,b,p,q,pan,st,cut,out);
                else {
                    predict(a,b,p,q,m,1.5f,pan);
                    pass(fin,cb,{memory(wide,a.data()),memory(wide,b.data()),memory(wide,m.data(),W/4,H/4),st,cut},
                         {out,memory(wide,gm.data(),64,4)},16);
                }
                int goal=shift+actor/2+(quality?0:actor);
                int world=wall+pan/2+(quality?0:pan);
                auto result=values<unsigned>(out,rgb8);
                for(int y=8;y<H-8;y++) for(int x=56;x<W-56;x++) {
                    int i=y*W+x;
                    auto figure=[&](int dx,int dy){return figureAt(x+dx,y+dy,goal,mid);};
                    bool person=figure(0,0);
                    P actual=characterPixel(x,y,goal,mid,world,frame,false);
                    float value=((result[i]>>8)&255)/255.f;
                    float err=abs(value-actual.g)*255;
                    if(person!=figure(-4,0)||person!=figure(4,0)||person!=figure(0,-4)||person!=figure(0,4)) {
                        s.edge+=err;s.ne++;
                    }
                    if(person) {s.veil+=value>actual.g+.12f;s.ns++;}
                    if(!person && actual.g>.35f &&
                       (figureAt(x-pan/2,y,quality?shift:shift+actor,quality?sway:swing)||figureAt(x,y,shift+actor,swing)||
                        (quality && figureAt(x+pan/2,y,shift+actor,swing)))) {
                        s.echo+=value<.24f;s.no++;
                    }
                    if(!person && abs(x-123-shift-actor)>53) {s.back+=err;s.nb++;}
                }
                frames++;
            }
            if(!s.ne || !s.nb || !s.ns || !s.no) return 34;
            s.edge/=s.ne;s.back/=s.nb;s.echo*=100./s.no;s.veil*=100./s.ns;
            printf("character %s %d scene %d n=%d contour %.3f, dark echo %.3f%%, bright veil %.3f%%, background %.3f\n",
               quality?"quality":running?"sprint":"low",v,mode,frames,s.edge,s.echo,s.veil,s.back);
        }
    }
    double oldEcho=0,newEcho=0,oldVeil=0,newVeil=0;
    for(int j=0;j<4;j++) {
        auto a=scores[0][j],b=scores[1][j];
        if(b.edge>a.edge+.001 || b.echo>a.echo+.001 || b.veil>a.veil+.001 || b.back>a.back+.1) return 35;
        oldEcho+=a.echo;newEcho+=b.echo;
        oldVeil+=a.veil;newVeil+=b.veil;
    }
    // Keep the pre-Faro ceilings (means 17.98% and 3.60%) and also require improvement over Faro.
    if(!quality && !running && (scores[1][0].echo>10 || newEcho>4*17.98 || newVeil>4*3.60 ||
       newEcho>.95*oldEcho || newVeil>oldVeil)) return 37;
    // Sprinting tests prediction at t=1.5, including a camera reversal.
    if(running && (newEcho>.88*oldEcho || newVeil>oldVeil)) return 41;
    if(quality && (newEcho>.72*oldEcho || newVeil>.35*oldVeil)) return 40;
    return 0;
}

// Feed a simulated hardware flow field into the production correction shader.
// A moving high-contrast wall surrounds a static dark foreground. The software
// flow is correct on the foreground and wrong on the wall, hardware vice versa.
int verifyOpticalCorrections() {
    const int bx=W/8,by=H/8;
    vector<float> a(W*H),b(W*H),st(W*H*2);
    Img blank(W*H);
    vector<unsigned> packed(bx*by,unsigned(short(-12*16))&65535u);
    for(int y=0;y<H;y++) for(int x=0;x<W;x++) {
        int i=y*W+x;
        auto surface=[&](int u){return .51f+.20f*sinf(.20f*u+.11f*y)+.12f*cosf(.07f*u-.04f*y);};
        float coat=.086f+.013f*cosf(.13f*x+.17f*y);
        bool covered=x>=90 && x<162 && y>=23 && y<123;
        a[i]=covered?coat:surface(x);
        b[i]=covered?coat:surface(x-12);
    }
    auto nv=memory(DXGI_FORMAT_R16G16_SINT,packed.data(),bx,by),prev=memory(scalar,a.data()),cur=memory(scalar,b.data()),
         still=memory(DXGI_FORMAT_R32G32_FLOAT,st.data());
    for(int v=0;v<=1;v++) {
        auto check=compile(v?"current-nv.hlsl":"base-nv.hlsl");
        auto f=memory(wide,blank.data()),r=memory(wide,blank.data());
        struct CB {unsigned bx,by,fw,fh,w,h,minQ,dirs; float threshold,grad,count; unsigned half,check,pad[3];}
            cb{bx,by,bx,by,W,H,4,5,.02f,.06f,3,1,1};
        pass(check,cb,{nv,cur,prev,still},{f,r});
        auto forward=values<P>(f,wide),backward=values<P>(r,wide);
        int bleed=0,kept=0,body=0,wall=0;
        for(int y=4;y<14;y++) for(int x=2;x<bx-2;x++) {
            int i=y*W+x;
            if(x>=12 && x<20) {body++;bleed+=forward[i].r!=0 || backward[i].r!=0;}
            if(x<8 || x>22) {wall++;kept+=forward[i].r==-12 && backward[i].r==12;}
        }
        printf("motion %d bad foreground vectors %d/%d, moving background retained %d/%d\n",v,bleed,body,kept,wall);
        if(v && (bleed || kept!=wall)) return 36;
    }
    return 0;
}
