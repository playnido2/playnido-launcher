'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');

// Compilar los métodos reales contra un adaptador en memoria. Este binario
// de prueba no contiene las llamadas nativas de ADLX ni del controlador.
test('AMD native limits, conflicting caps, retries and recovery', {skip:process.platform!=='win32'}, async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'playnido-amd-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const csc=path.join(process.env.WINDIR,'Microsoft.NET','Framework64','v4.0.30319','csc.exe');
  const src=await fs.readFile(path.join(__dirname,'../native/perf/AmdX.cs'),'utf8');
  const methods=src.slice(src.indexOf('  sealed class State {'),src.indexOf('  static string J(string s)'));
  const clamp=src.match(/  static int Clamp\(int n, IntRange r\)[^\n]*/)[0];
  assert.ok(methods.includes('static string SetLimit('));
  const code=`
using System;
using System.Collections.Generic;
class Sim {
  class X {
    public int Chill=0, Frtc=1, AntiLag=2, Boost=3;
    public bool ChillSup=true, FrtcSup=true, AntiLagSup=true, BoostSup=true;
  }
  static string lastErr;
  const int CH_GetMinFPS=1, CH_SetMinFPS=1, CH_GetMaxFPS=2, CH_SetMaxFPS=2,
    FR_SetFPS=3, FR_GetFPS=3, CH_GetFPSRange=0, FR_GetFPSRange=0,
    CH_IsEnabled=0, FR_IsEnabled=0, AL_IsEnabled=0, BO_IsEnabled=0,
    CH_SetEnabled=0, FR_SetEnabled=0, AL_SetEnabled=0, BO_SetEnabled=0;
  struct IntRange {public int min,max;}
  static int[] on, values;
  static bool failC,failF;
  static int writes;
  static void Reset() {
    on=new int[]{0,0,1,1}; values=new int[]{0,30,90,75};
    writes=0; failC=false; failF=false;
  }
  static int B(int d,int i) {return on[d];}
  static int I(int d,int i) {return values[i];}
  static int SetB(int d,int i,bool v) {
    writes++; on[d]=v?1:0;
    if(d==0 && v) on[2]=on[3]=0;
    return 0;
  }
  static int SetI(int d,int i,int n) {
    writes++;
    if(n==120 && ((failC && i==1) || (failF && i==3))) return -1;
    values[i]=n; return 0;
  }
  static bool Ok(int r) {return r==0;}
  static IntRange Rg(int d,int i) {return new IntRange{min=30,max=d==0?144:240};}
  ${clamp}
  ${methods}
  static void Check(bool ok,string reason) {if(!ok) throw new Exception(reason+" "+lastErr);}
  public static void Main() {
    var x=new X(); string via; int got;
    Reset(); on[1]=1;
    var state=Read(x);
    Check(SetLimit(x,120,out via,out got)=="ok" && via=="chill" && Read(x).Limit()==120,"remove FRTC ceiling");
    Check(Restore(x,State.Parse(state.Token()))=="ok" && Read(x).Token()==state.Token(),"restore FRTC and boost");
    Reset(); failC=true; state=Read(x);
    Check(SetLimit(x,120,out via,out got)=="ok" && via=="frtc" && on[0]==0 && on[2]==1 && on[3]==1,"partial Chill");
    Check(Restore(x,state)=="ok" && Read(x).Token()==state.Token(),"restore after retry");
    Reset(); failC=failF=true; state=Read(x);
    Check(SetLimit(x,120,out via,out got)=="error" && Read(x).Token()==state.Token(),"rollback both");
    Reset(); on[0]=1; on[2]=on[3]=0; state=Read(x);
    Check(SetLimit(x,180,out via,out got)=="ok" && via=="frtc" && Read(x).Limit()==180,"above Chill range");
    Check(Restore(x,state)=="ok" && Read(x).Token()==state.Token(),"restore Chill");
    Reset();
    Check(SetLimit(x,300,out via,out got)=="none" && writes==0,"reject unsupported cap");
    on[0]=-1;
    Check(SetLimit(x,60,out via,out got)=="error" && writes==0,"reject unreadable state");
    Reset(); on[1]=1; state=Read(x); state.ffps=120; failF=true;
    Check(Restore(x,state)=="error","check active FRTC value");
    Console.WriteLine("OK");
  }
}`;
  await fs.writeFile(path.join(dir,'Sim.cs'),code);
  const opts={cwd:dir,windowsHide:true,encoding:'utf8',timeout:20000};
  execFileSync(csc,['/nologo','/out:Sim.exe','/codepage:65001','Sim.cs'],opts);
  assert.equal(execFileSync(path.join(dir,'Sim.exe'),[],opts).trim(),'OK');
});
