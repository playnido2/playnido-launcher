// Camera history is expressed in measured pixels per real frame, not
// instantaneous speed. Include both continuation and rejection of a fast
// reversal, since its outcome is ambiguous without looking at future frames.
int verifyCamera() {
    struct Path {const char* name; int prev,now;float nextA,nextB;};
    const Path paths[]={
        {"accelerate",4,12,20,16}, {"slow",20,12,4,8}, {"brake",20,8,0,2},
        {"reverse",16,-8,-16,-8}, {"recenter",-24,4,4,0}, {"stop",16,0,0,0},
        {"steady",16,16,16,16}, {"start",0,-12,-12,-16}
    };
    double all[2]={},field[2]={},pathEdge[2][8]={},pathField[2][8]={};
    cameraHistory=hardMotion=true;
    for(int next=0;next<2;next++) {
        auto sel=compile(next?"current-sel.hlsl":"base-sel.hlsl");
        auto ref=compile(next?"current-ref.hlsl":"base-ref.hlsl");
        auto fin=compile(next?"current-lat.hlsl":"base-lat.hlsl");
        selectMotion=sel.Get();refineMotion=ref.Get();
        int n=0,j=0;
        for(const auto& path:paths) {
            double contour=0;
            fieldError=0;fieldPixels=0;
            int samples=0;
            for(float sign:{-1.f,1.f}) for(float t:{.25f,.50f,.75f}) for(int fg:{-12,0,8})
            for(float speed:{path.nextA,path.nextB}) {
                instant=1+t;
                pattern=fg==0?Standard:fg<0?ThinLimbs:Cloth;
                previousPan=sign*path.prev;
                // Integrate an easing movement between the last two captures.
                // A zero next interval means the camera has settled.
                float delta=speed==0?0:t*path.now+.5f*t*(1+t)*(speed-path.now);
                targetPan=sign*(path.now+delta);
                contour+=render(fin.Get(),true,int(sign*fg),int(sign*path.now),-3);
                n++;samples++;
            }
            pathEdge[next][j]=contour/samples;
            pathField[next][j]=fieldError/fieldPixels;
            printf("camera %d %s edge %.3f, field %.3f\n",next,path.name,pathEdge[next][j],pathField[next][j]);
            all[next]+=contour;field[next]+=samples*fieldError/fieldPixels;
            j++;
        }
        printf("camera %d n=%d contour %.3f, field %.3f\n",next,n,all[next]/n,field[next]/n);
    }
    for(int j=0;j<8;j++)
        if(pathEdge[1][j]>pathEdge[0][j]+.001 || pathField[1][j]>pathField[0][j]+.001) return 33;
    return all[1]>all[0] || field[1]>field[0] ? 32:0;
}
