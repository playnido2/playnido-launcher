'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const fps = require('../lib/fpsobjetivo');
const cf = require('../lib/cfgfind');
const gc = require('../lib/gamecfg');
const model = require('../lib/fpsmodel');
require.cache[require.resolve('electron')] = {loaded:true,exports:{app:null,powerMonitor:{isOnBatteryPower:()=>false}}};
const cp = {name:'AMD Ryzen 5 3600',cores:6,threads:12,ramMB:16384};
const devices = {
  nvidia:{name:'RTX 4060 Ti',idx:1.2,vendor:'nvidia',fam:'rtx40',vram:8192},
  amd:{name:'RX 6600',idx:.8,vendor:'amd',fam:'rdna2',vram:8192},
  intel:{name:'Arc A750',idx:.8,vendor:'intel',fam:'arc',vram:8192},
  basic:{name:'Intel HD',idx:.12,vendor:'intel',fam:'intel',vram:512},
};
const state = {v:6,games:{},journal:{},gcfg:{}};
let seq=0;
async function setup(t,device,source,opt={}) {
  t.mock.timers.enable({apis:['setTimeout']});
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'playnido-launch-'));
  const root=path.join(dir,'install');
  const data=path.join(dir,'data');
  const title='Example Racer '+(++seq), key='custom:test'+seq;
  const g={key,title,store:'custom'};
  if (!opt.noDir) g.launch={exe:path.join(root,'ExampleRacer.exe')};
  const notes=[],errors=[],logs=[];
  const file=path.join(root, opt.file || 'graphics.json');
  const config={fpsObj:{v:99,on:true,ack:true,fps:120,fg:true,os:false,games:{[key]:{mode:'on',...opt.settings}}}};
  state.caps={at:Date.now(),gpuSrc:'test',gpu:devices[device],cpu:cp,amd:{},...opt.caps};
  delete state.afmfBroken;
  delete state.smBroken;
  t.after(async()=>{
    fps._t.guards.delete(key);
    delete state.journal[key]; delete state.gcfg[key];
    cf._t.setRoots(null);
    cf._t.setReg(null);
    await fs.rm(dir,{recursive:true,force:true});
  });
  await fs.mkdir(root);
  await fs.mkdir(data);
  await fs.writeFile(file,source);
  cf._t.setRoots([dir]);
  cf._t.setReg(async()=>[]);
  const s=state.games[key]={cfgAuto:{...await cf.selected(file),src:'selected',file}};
  const deps={dir:data,ask:true,game:k=>k===key?g:null,running:()=>[],
    screen:()=>opt.screen || {w:3840,h:2160,hz:120},
    readJ:(k,b)=>k==='config.json'?config:k==='fpsobj.json'?state:b, writeJ(){},
    log:e=>{if(e instanceof Error) errors.push(e);else logs.push(e);},
    send:(event,x)=>{if(event==='launchNote') notes.push(x);},
    perf:{setAuto(){},preLimit:async()=>opt.limit || {r:'ok'}}};
  fps.init(deps);
  const run=async()=>{
    const j=await fps.beforeLaunch(g);
    assert.deepEqual(errors,[]);
    assert.ok(j?.plan,JSON.stringify(notes));
    assert.deepEqual(notes.slice(-3).map(n=>n.note),['fo','foPlan','foDone']);
    assert.ok(j.plan.forecast.low>0 && j.plan.forecast.low<=j.plan.forecast.high && j.plan.forecast.high<=j.plan.T);
    return j.plan;
  };
  const undo=async()=>{
    const r=await fps._t.unsetGame(key,'test');
    assert.equal(r.ok,true);
    assert.equal(await fs.readFile(file,'utf8'),source);
  };
  return {file,g,key,s,notes,run,undo,config,deps,root,dir,errors,read:async()=>JSON.parse(await fs.readFile(file,'utf8'))};
}

async function finishTarget(t,f) {
  const wait = fps.ipc('gameReady',f.key);
  t.mock.timers.tick(370);
  const info = await wait;
  assert.deepEqual(f.errors,[]);
  assert.equal(info.preparingTarget,false);
  return info;
}
test('A global FPS change reaches the saved game file after leaving settings and respects overrides',async t=>{
  const f=await setup(t,'amd','{"MaxFPS":30,"VSync":true,"Audio":57}');
  await fps.ipc('set',{fps:60});
  assert.equal((await finishTarget(t,f)).now.k,'done');
  assert.deepEqual(await f.read(),{MaxFPS:60,VSync:false,Audio:57});
  for (const fpsValue of [100,90,75]) await fps.ipc('gameSet',{key:f.key,fps:fpsValue});
  const ready=await finishTarget(t,f);
  assert.equal(ready.now.k,'done');
  assert.equal((await f.read()).MaxFPS,75);
  await fps.ipc('set',{fps:90});
  assert.equal((await fps.ipc('game',f.key)).preparingTarget,false);
  assert.equal((await f.read()).MaxFPS,75);
  await fps.ipc('gameSet',{key:f.key,fps:0});
  await finishTarget(t,f);
  assert.equal((await f.read()).MaxFPS,90);
  await f.undo();
});
test('Pending FPS updates are cancelled on opt out and deferred while a game is running',async t=>{
  const f=await setup(t,'intel','{"MaxFPS":30}');
  await fps.ipc('gameSet',{key:f.key,fps:90});
  await fps.ipc('gameSet',{key:f.key,mode:'off'});
  t.mock.timers.tick(500);
  assert.equal((await f.read()).MaxFPS,30);
  f.deps.running=()=>[f.key];
  const pending=await fps.ipc('gameSet',{key:f.key,mode:'auto',fps:60});
  assert.equal(pending.targetOnClose,true);
  assert.equal((await f.read()).MaxFPS,30);
  f.deps.running=()=>[];
  await fps._t.afterClose(f.key,0,500,500);
  assert.equal((await f.read()).MaxFPS,60);
  await f.undo();
});
for (const api of [0,11,12]) test('Witcher 3 automatically prepares the right DirectX settings, API '+(api||'unknown'),async t=>{
  const f=await setup(t,'amd','{}');
  f.g.title='The Witcher 3: Wild Hunt — Remastered';
  f.s.steam={version:2,at:Date.now(),id:'292030'};
  if (api) {
    f.g.launch.exe=path.join(f.root,'bin',api===12?'x64_dx12':'x64','witcher3.exe');
    await fs.mkdir(path.dirname(f.g.launch.exe),{recursive:true});
  }
  delete f.s.cfgAuto;
  gc._t.setDocs(f.dir);
  t.after(()=>gc._t.setDocs(null));
  const folder=path.join(f.dir,'The Witcher 3');
  await fs.mkdir(folder);
  const fixture=async n=>{
    const file=path.join(folder,n===12?'dx12user.settings':'user.settings');
    const original='[Viewport]\r\nVSync=true\r\n[Rendering]\r\nMaxSpotShadowSize=1024\r\nLimitFPS=30\r\n';
    await fs.writeFile(file,original);
    if (api===n) await fs.utimes(file,1000,1000);
    return {n,file,original};
  };
  const pair=[await fixture(12),await fixture(11)];
  if (api===0) {
    delete f.config.fpsObj.games[f.key];
    f.deps.installed=()=>[f.g];
    await fps.ipc('set',{fps:60});
  } else await fps.ipc('gameSet',{key:f.key,fps:60});
  const info=await finishTarget(t,f);
  assert.equal(info.now.k,'done');
  for(const {n,file,original} of pair) {
    const current=await fs.readFile(file,'utf8');
    if (!api || api===n) assert.match(current,/LimitFPS=60/);
    else assert.equal(current,original);
  }
  await fps.ipc('undo',f.key);
  for(const {file,original} of pair) assert.equal(await fs.readFile(file,'utf8'),original);
});
test('Crimson Desert on another PC discovers a numeric profile, including a current AMD scaler and root preset',async t=>{
  const f=await setup(t,'amd','{}',{settings:{fg:'no'}});
  f.g.title='Crimson Desert Enhanced';
  f.s.steam={version:2,at:Date.now(),id:'3321460'};
  delete f.s.cfgAuto;
  const old=process.env.LOCALAPPDATA;
  process.env.LOCALAPPDATA=f.dir;
  t.after(()=>{if(old==null)delete process.env.LOCALAPPDATA;else process.env.LOCALAPPDATA=old});
  const folder=path.join(f.dir,'Pearl Abyss','CD','save','123456');
  await fs.mkdir(folder,{recursive:true});
  const file=path.join(folder,'user_engine_option_save.xml');
  const xml=`<EngineOptionSave ReflectObjectXMLDataVersion="9" _selectPreset="Ultra">
  <EngineOptionResolution Name="_resolutionOption">
  <OptionStringVector Name="_upscaleModeSelect" _value="AMD FSR Upscaling 4.1"/>
  <EnumSelectResolutionScale Name="_upscaleResolution" _select="AA"/>
  </EngineOptionResolution>
  <EngineOptionGraphics Name="_graphicsOption">
  <EnumSelectQualityLevel Name="_modelQualityLevelSelect" _select="Cinematic"/>
  <EnumSelectQualityLevel Name="_lightingQualityLevelSelect"/>
  <OptionBool Name="_enableRaytracing" _value="True"/>
  <OptionStringVector Name="_postProcessingQualityLevelSelect" _value="Cinematic"/>
  </EngineOptionGraphics></EngineOptionSave>`;
  await fs.writeFile(file,xml);
  await fps.ipc('gameSet',{key:f.key,fps:110});
  const info=await finishTarget(t,f);
  assert.equal(info.now.k,'done');
  const current=await fs.readFile(file,'utf8');
  assert.match(current,/_selectPreset="Custom"/);
  assert.match(current,/_upscaleResolution" _select="(?:67|59|50|33)%"/);
  assert.match(current,/AMD FSR Upscaling 4\.1/);
  assert.match(current,/_lightingQualityLevelSelect" _select="(?:Medium|Low)"/);
  await fps.ipc('undo',f.key);
  assert.equal(await fs.readFile(file,'utf8'),xml);
});

test('A generic installation with no cached settings applies the saved target on first visit', async t=>{
  const f=await setup(t,'amd','{"Menu":{"MaxFPS":24},"Video":{"MaxFPS":30,"VSync":true},"MusicVolume":51}');
  delete f.s.cfgAuto;
  f.config.fpsObj.fps=60;
  const opening=await fps.ipc('game',f.key);
  assert.equal(opening.preparingTarget,true);
  const ready=await finishTarget(t,f);
  assert.equal(ready.now.k,'done');
  assert.deepEqual(await f.read(),{Menu:{MaxFPS:24},Video:{MaxFPS:60,VSync:false},MusicVolume:51});
  await f.undo();
});
test('Unaccepted changes on a new PC leave graphics files alone',async t=>{
  const f=await setup(t,'nvidia','{"MaxFPS":30,"VSync":true}');
  delete f.config.fpsObj.ack;
  const state=await fps.ipc('gameSet',{key:f.key,fps:90});
  t.mock.timers.tick(1000);
  assert.equal(state.ask,true);
  assert.equal(state.preparingTarget,false);
  assert.equal((await f.read()).MaxFPS,30);
  await fps.ipc('set',{on:true,key:f.key});
  await finishTarget(t,f);
  assert.equal((await f.read()).MaxFPS,90);
  await f.undo();
});
test('Witcher 3 DX12 without a generation switch keeps the full cap on RTX and retains settings through launch',async t=>{
  const f=await setup(t,'nvidia','{}');
  f.g.title='The Witcher 3: Wild Hunt';
  f.s.steam={version:2,at:Date.now(),id:'292030'};
  gc._t.setDocs(f.dir);
  t.after(()=>gc._t.setDocs(null));
  const folder=path.join(f.dir,'The Witcher 3');
  await fs.mkdir(folder);
  const file=path.join(folder,'dx12user.settings');
  const source='[Viewport]\nVSync=true\n[Rendering]\nLimitFPS=30\nEnableRT=true\nMaxShadowAtlasSize=4096\n';
  await fs.writeFile(file,source);
  delete f.s.cfgAuto;
  await fps.ipc('gameSet',{key:f.key,fps:90});
  await finishTarget(t,f);
  assert.match(await fs.readFile(file,'utf8'),/LimitFPS=90/);
  const plan=await f.run();
  assert.equal(plan.gLim,90);
  assert.equal(plan.pick.fg,null);
  assert.match(await fs.readFile(file,'utf8'),/LimitFPS=90/);
  await fps.ipc('undo',f.key);
  assert.equal(await fs.readFile(file,'utf8'),source);
});

test('Two early exits pause generic settings until the user explicitly retries',async t=>{
  const f=await setup(t,'amd','{"MaxFPS":30}');
  f.s.genOff={at:Date.now(),file:f.file};
  await fps.ipc('gameSet',{key:f.key,fps:60});
  assert.equal((await finishTarget(t,f)).pausedSettings,true);
  assert.equal((await f.read()).MaxFPS,30);
  const retry=await fps.ipc('cfgRetry',f.key);
  assert.equal(retry.pausedSettings,false);
  assert.equal((await f.read()).MaxFPS,60);
  await f.undo();
});
const option = (value,values)=>({currentIndex:values.indexOf(value),value,values});
const graphics = {
  Upscaler:option('Off',['Off','DLSS','FSR3','XeSS']),
  FrameGeneration:option('Off',['Off','DLSS','FSR3','XeSS']),
  UpscalingQuality:option('Quality',['Quality','Balanced','Performance','Ultra Performance']),
  ShadowQuality:'Ultra',TextureQuality:'Ultra',RayTracing:true,MaxFPS:30,VSync:true,
  VolumetricFog:true,AmbientOcclusion:true,Tessellation:true,MusicVolume:75,
  FrameGenerationSupported:false,MaxFPSInMenu:30,ScreenWidth:3840,ScreenHeight:2160
};
for (const [device,up,fg] of [['nvidia','DLSS','dlssg'],['amd','FSR3','fsrfg'],['intel','XeSS','xefg']]) {
  test('prelaunch selects actual options and verifies both indexes on '+device, async t=>{
    const f=await setup(t,device,JSON.stringify(graphics));
    const p=await f.run(), current=await f.read();
    assert.equal(p.pick.fg,fg);
    for(const k of ['Upscaler','FrameGeneration','UpscalingQuality']) {
      const o=current[k];
      assert.equal(o.values[o.currentIndex],o.value);
      if (k!=='UpscalingQuality') assert.equal(o.value,up);
    }
    assert.equal(current.FrameGenerationSupported,false);
    assert.equal(current.MaxFPSInMenu,30);
    assert.equal(current.MaxFPS,60);
    assert.equal(current.VSync,false);
    assert.equal(current.MusicVolume,75);
    assert.equal(f.notes.at(-1).status,'done');
    assert.ok(f.s.cfgRes.rows.every(r=>r.s==='ok'));
    assert.equal(p.forecast.generated,true);
    assert.ok(p.forecast.base<=60);
    await f.undo();
  });
}
for (const [device,fg,caps] of [['nvidia','sm',{nv:{ex:true,driver:60000,settings:[]}}],['amd','afmf',{amd:{ok:true,afmf:{sup:true}}}]]) {
  test('driver unavailable on '+device+' removes half-rate cap before launch',async t=>{
    const f=await setup(t,device,'{"MaxFPS":30,"ShadowQuality":"High","RenderScale":100}',{caps,screen:{w:1920,h:1080,hz:120}});
    const p=await f.run();
    assert.equal(f.notes.find(x=>x.note==='foPlan').forecast.generated,true,fg);
    assert.equal(p.pick.fg,null);
    assert.equal(p.gLim,120);
    assert.equal((await f.read()).MaxFPS,120);
    assert.equal(f.notes.at(-1).forecast.generated,false);
    assert.equal(f.s.last.did.some(x=>x.k===fg || x.what==='lim' && x.n===60),false);
    await f.undo();
  });
}
test('without an install folder or driver a linked file still works and switches off FG',async t=>{
  const f=await setup(t,'basic','{"MaxFPS":0,"FrameGeneration":true,"VSync":true,"ScreenWidth":3840,"ScreenHeight":2160}',{noDir:true,settings:{fg:'no'}});
  const p=await f.run(), current=await f.read();
  assert.equal(p.pick.fg,null);
  assert.equal(current.FrameGeneration,false);
  assert.equal(current.MaxFPS,120);
  assert.equal(current.ScreenHeight,p.H);
  assert.ok(p.H<2160);
  assert.equal(current.ScreenWidth/current.ScreenHeight,16/9);
  await f.undo();
});

test('split settings are discovered before launch and both are restored',async t=>{
  const source='ShadowQuality=Ultra\nVolumetricFog=1\nTessellation=1\nAmbientOcclusion=1\n';
  const display='[Screen]\nMaxFPS=30\nEnableFPSLimit=false\nVSync=true\nScreenWidth=3840\nScreenHeight=2160\n';
  const f=await setup(t,'basic',source,{file:'graphics.ini'});
  const file2=path.join(f.root,'Display.ini');
  await fs.writeFile(file2,display);
  await fs.writeFile(path.join(f.root,'Display.backup.ini'),display);
  const detected=await cf.locate(f.g,{dir:f.root,roots:[f.dir],reg:false,pcgw:false});
  assert.equal(detected.best?.file,f.file);
  assert.equal(detected.best.second?.file,file2);
  assert.equal(detected.best.second.fields.lim,'ini|MaxFPS');
  t.mock.method(require('../lib/pcgw'),'get',async()=>null);
  delete f.s.cfgAuto;
  const p=await f.run();
  assert.ok(p.qDrop>0);
  assert.equal(p.gLim,120);
  assert.equal(p.H,720);
  const got=await fs.readFile(f.file,'utf8');
  assert.match(got,/VolumetricFog=0/);
  assert.match(got,/Tessellation=0/);
  assert.match(got,/AmbientOcclusion=0/);
  const actual=await fs.readFile(file2,'utf8');
  assert.match(actual,/MaxFPS=120/);
  assert.match(actual,/ScreenWidth=1280/);
  assert.match(actual,/ScreenHeight=720/);
  assert.match(actual,/EnableFPSLimit=true/);
  assert.equal(f.s.cfgRes.file2,file2);
  assert.equal(await fs.readFile(path.join(f.root,'Display.backup.ini'),'utf8'),display);
  await fps._t.cfgLocate(f.g,null,[]);
  assert.equal(f.s.cfgAuto.second.file,file2);
  await f.undo();
  assert.equal(await fs.readFile(file2,'utf8'),display);
  await fs.writeFile(path.join(f.root,'Video.json'),'{"MaxFPS":60,"VSync":false}');
  const ambiguous=await cf.locate(f.g,{dir:f.root,roots:[f.dir],reg:false,pcgw:false});
  assert.equal(ambiguous.best.second,undefined);
});

test('second writer during preflight is preserved and its edits are never rolled back',async t=>{
  const f=await setup(t,'amd','{"MaxFPS":30,"ShadowQuality":"Ultra","Music":9}');
  const d=fps._t.gcOf(f.g,[],f.s), cur=await gc.read(d);
  const external='{"MaxFPS":60,"ShadowQuality":"Low","Music":7}';
  const r=await gc.apply(d,{'json|MaxFPS':'120'},null,f.dir,async()=>fs.writeFile(f.file,external),cur.vals);
  assert.equal(r.error,'changed');
  assert.equal(await fs.readFile(f.file,'utf8'),external);
  const r2=await gc.apply(d,{'json|MaxFPS':'120'},null,null,null,cur.vals);
  assert.equal(r2.error,'changed');
  const r3=await gc.apply(d,{'json|MaxFPS':'120'},null);
  assert.equal((await f.read()).MaxFPS,120);
  await fs.writeFile(f.file,'{"MaxFPS":90,"ShadowQuality":"Medium","Music":5}');
  assert.deepEqual((await gc.restore(d,r3)).left,['json|MaxFPS']);
  assert.deepEqual(await f.read(),{MaxFPS:90,ShadowQuality:'Medium',Music:5});
});

test('manual setting, conflicting driver and unknown numeric selectors are not counted as applied',async t=>{
  const f=await setup(t,'basic','{"FrameGenerationMode":7,"Upscaler":2,"DLSSQuality":4,"MusicVolume":100,"ShadowQuality":"Low"}',{limit:{r:'unsupported'}});
  const p=await f.run();
  assert.equal(p.pick.fg,null);
  assert.equal(p.pick.mode,'native');
  assert.equal(f.notes.at(-1).limitMissing,true);
  assert.equal(f.notes.at(-1).did.some(x=>x.k==='cap'),false);
  assert.equal((await f.read()).FrameGenerationMode,7);
  assert.equal((await f.read()).Upscaler,2);
  await f.undo();
});

test('closed game with only non-graphics sections and ambiguous switches',async t=>{
  const text='[Audio]\nQuality=High\nVSync=true\nMaxFPS=60\n[Capture]\nShadowQuality=3\n[Graphics]\nMaxFPSInMenu=30\nFrameGenerationSupported=1\n';
  assert.deepEqual(cf.analyzeText(text,'graphics.ini').fields,{});
  const f=await setup(t,'basic','{"MaxFPS":30,"ShadowQuality":"High","FrameGeneration":false}');
  f.deps.running=()=>[f.key];
  const r=await fps._t.prepare(f.key);
  assert.equal(r,null);
  assert.equal((await f.read()).MaxFPS,30);
  f.deps.running=()=>[];
  f.config.fpsObj.ack=false;
  assert.equal(await fps.beforeLaunch(f.g),null);
  assert.equal((await f.read()).MaxFPS,30);
});

test('adaptive resolution targets rendered frames and leaves other rates alone',async t=>{
  const ini='[Video]\nbUseDynamicResolution=False\nDynamicResolutionTargetFPS=45.000\nRenderScale=100\nMaxFPS=30\nFrameGeneration=On\n[Capture]\nCaptureFPS=24\n[Menu]\nMenuFPS=60\n';
  const f=await setup(t,'amd',ini,{file:'Video.ini'});
  const p=await f.run();
  assert.equal(p.up,'dyn');
  assert.equal(p.pick.fg,'nativefg');
  assert.equal(p.dynamicTarget,60);
  assert.equal((await fs.readFile(f.file,'utf8')),ini.replace('False','True').replace('45.000','60.000').replace('MaxFPS=30','MaxFPS=60'));
  assert.equal(await fps._t.prepare(f.key),null);
  await f.undo();
});

test('disabled dynamic selector with no meaningful target is never guessed',async t=>{
  for(const data of ['DRS_TargetFPS=0\nbUseDynamicResolution=False','DRS_TargetFPS=60','DynamicResolutionEnabled=0\nDRS_TargetFPS=30\nDynResTargetFPS=60']){
    const fields=cf.analyzeText(data,'graphics.ini').fields;
    assert.equal(fields.dynTarget,undefined);
    assert.equal(fields.lim,undefined);
  }
});
test('inactive settings, anti-cheat and preferences',async t=>{
  const f=await setup(t,'nvidia',JSON.stringify(graphics),{settings:{comp:'yes'}});
  const p=await f.run();
  assert.equal(p.qDrop,0);
  assert.equal(p.pick.fg,null);
  assert.deepEqual(p.size,null);
  const c=await f.read();
  assert.equal(c.ShadowQuality,'Ultra');
  assert.equal(c.VolumetricFog,true);
  assert.equal(c.RayTracing,true);
  assert.equal(c.AmbientOcclusion,true);
  await f.undo();
});
test('cross-store requirements only for an unambiguous principal ID',async t=>{
  const wiki=require('../lib/pcgw');
  const {primaryApp,setDisk}=wiki._t;
  assert.equal(primaryApp('|steam appid = 1890\n|steam appid side = 87'), '1890');
  for(const text of ['|steam appid side = 89','|steam appid = 89, 90','|steam appid = 1\n|steam appid = 42']) assert.equal(primaryApp(text),null);
  const f=await setup(t,'intel','{"MaxFPS":60}');
  const cached={page:f.g.title,app:'3210',at:Date.now(),cfg:[]};
  const id='t:'+f.g.title.toLowerCase();
  setDisk({g:{[id]:cached}});
  t.after(()=>setDisk({g:{}}));
  let hits=0;
  t.mock.method(global,'fetch',async url=>{
    hits++;
    assert.match(url,/appids=3210&/);
    const pr={recommended:'Processor: Intel Core i7-10700K<br>Memory: 16 GB RAM<br>Graphics: RTX 3080<br>1440p 60 FPS'};
    return {ok:true,json:async()=>({3210:{success:true,data:{pc_requirements:pr}}})};
  });
  const a={...f.g,key:'epic:test',store:'epic'};
  const [steam,epic]=await Promise.all([fps._t.steamInfo(f.g),fps._t.steamInfo(a)]);
  assert.equal(hits,1);
  assert.equal(steam.req.res,1440);
  assert.equal(epic.req.idx,1.5);
  assert.equal(state.games[a.key].steam.req.gpu,'RTX 3080');
  assert.equal(fps._t.plan(f.g).src,'est');
  cached.page='Another title';
  assert.equal(wiki.cachedApp(f.g.title),null);
});
test('the game window waits for console startup and preload shutdown',async()=>{
  const js=await fs.readFile(path.join(__dirname,'../main.js'),'utf8');
  const start=js.indexOf('windowHost: {');
  const end=js.indexOf('installed: () =>',start);
  assert.ok(start>=0 && end>start);
  const env={ww:{},appQuitting:false,ceOpening:null,preStopping:null,ceMode:null,webVfg:null,pre:null,capAuto:null};
  const host=vm.runInNewContext('({'+js.slice(start,end)+'}).windowHost',env);
  assert.equal(host.busy(),false);
  for (const key of ['ceOpening','preStopping','ceMode','webVfg']) {
    env[key]={};
    assert.equal(host.busy(),true,key);
    env[key]=null;
  }
  assert.equal(host.busy(),false);
});
test('launch shows the target and only labels base FPS when the game limit matches the multiplier',async t=>{
  const js=await fs.readFile(path.join(__dirname,'../renderer/app.js'),'utf8');
  const menu=js.slice(js.indexOf('let foInfo ='),js.indexOf('async function foAct('));
  const launch=js.slice(js.indexOf("api.on('launchNote', d =>"),js.indexOf("api.on('launched', d =>"));
  let handler;
  const note={};
  vm.runInNewContext(menu+'\n'+launch,{api:{on:(k,f)=>{handler=f;}},launchingNow:'test',esc:String,I:()=>'',setTimeout,clearTimeout,
    $:()=>({querySelector:()=>({querySelector:()=>note})})});
  const forecast={low:80,high:92,generated:true,base:44,mult:2};
  handler({key:'test',note:'foPlan',T:120,forecast});
  assert.match(note.textContent,/Preparando el juego para 120 FPS/);
  assert.doesNotMatch(note.textContent,/80–92|44 FPS de base/);
  handler({key:'test',note:'foDone',T:120,forecast,gLim:60,mult:2,status:'changed',limitMissing:true});
  assert.match(note.innerHTML,/Objetivo de 120 FPS · 60 FPS de base ×2/);
  assert.match(note.innerHTML,/archivo ha cambiado/);
  assert.match(note.innerHTML,/Límite de FPS sin confirmar/);
  handler({key:'test',note:'foDone',T:120,forecast,gLim:120,mult:2,status:'ok'});
  assert.doesNotMatch(note.innerHTML,/FPS de base/);
});

for (const zero of [false,true]) test('Unreal '+(zero?'zero scale':'missing scale and cap')+' and exact restoration',async t=>{
  const ini='[/Script/Engine.GameUserSettings]\r\nbUseVSync=True\r\nResolutionSizeX=3840\r\nResolutionSizeY=2160\r\n[ScalabilityGroups]\r\nsg.ShadowQuality=3\r\n'+(zero?'sg.ResolutionQuality=0.000000\r\n':'');
  const f=await setup(t,'basic',ini,{file:'GameUserSettings.ini'});
  const engine=path.join(f.root,'Engine.ini');
  const original='[Core.System]\r\nPaths=../../../Engine/Content\r\n';
  await fs.writeFile(engine,original);
  f.s.cfgAuto={ue:'ExampleRacer',file:f.file,fields:{}};
  const p=await f.run();
  assert.equal(p.up,'res');
  assert.equal(p.gLim,120);
  const a=await fs.readFile(f.file,'utf8'), b=await fs.readFile(engine,'utf8');
  assert.match(b,/t\.MaxFPS=120/);
  if(zero) {
    assert.match(a,/sg.ResolutionQuality=[1-9]\d\.000000/);
    assert.doesNotMatch(b,/r\.ScreenPercentage/);
  } else assert.match(b,/r\.ScreenPercentage=[1-9]\d/);
  assert.match(b,/Paths=\.\.\/\.\.\/\.\.\/Engine\/Content/);
  await f.undo();
  assert.equal(await fs.readFile(engine,'utf8'),original);
});
test('hybrid PC, battery, CPU and different display modes',()=>{
  const nv={name:'NVIDIA GeForce GTX 1050',vram:2048},amd={name:'AMD Radeon RX 7900 XT',vram:16384};
  assert.equal(model.chooseAdapter([nv,amd],fps._t.idxOf),amd);
  assert.equal(model.chooseAdapter([amd,nv],fps._t.idxOf),amd);
  assert.equal(model.chooseAdapter([{name:'Microsoft Basic Render Driver',vram:32000}],fps._t.idxOf),null);
  const screen={w:3440,h:1440,hz:120};
  assert.deepEqual(model.dimensions(screen,1080,[[1920,1080,120],[2580,1080,120]]),[2580,1080]);
  assert.equal(model.dimensions(screen,1080,[[1920,1080,120],[2580,1080,60]]),null);
  assert.equal(model.dimensions(screen,1080,null),null);
  assert.ok(model.cpuBudget(cp,null,true)<model.cpuBudget(cp,null,false));
  assert.ok(model.cpuBudget({name:'Intel Core i3-6100',cores:2},null,false)<model.cpuBudget(cp,null,false));
  assert.equal(model.cpuBudget({},null,false),null);
});

test('user-selected resolution takes precedence, unknown width and height in UI remain intact',async t=>{
  const f=await setup(t,'basic','[Video]\nScreenWidth=3840\nScreenHeight=2160\n[UI]\nDisplayWidth=1200\nDisplayHeight=800\n',{file:'display.ini',settings:{res:1440}});
  const p=await f.run();
  assert.equal(p.H,1440);
  assert.equal(p.forecast.short,true);
  assert.match(await fs.readFile(f.file,'utf8'),/ScreenWidth=2560\nScreenHeight=1440\n\[UI\]\nDisplayWidth=1200\nDisplayHeight=800/);
  await f.undo();
});

test('invalid enum, duplicate selector and unavailable values do not break a valid cap',async t=>{
  const ini=JSON.stringify({
    ShadowQuality:{value:'High',values:['Low','Medium','High'],index:1},
    Upscaler:{value:'Off',values:['Off','XeSS'],index:0},
    MaxFPS:30,MusicVolume:99
  });
  const f=await setup(t,'amd',ini);
  const d=fps._t.gcOf(f.g,[],f.s);
  const r=await gc.apply(d,{'jobj|Upscaler':'DLSS','json|MaxFPS':'120'},null);
  assert.deepEqual(r.bad,['jobj|Upscaler']);
  assert.equal(r.sets.length,1);
  assert.equal((await f.read()).MaxFPS,120);
  assert.equal((await f.read()).Upscaler.value,'Off');
  assert.equal((await f.read()).ShadowQuality.value,'High');
  assert.equal((await gc.restore(d,r)).ok,true);
  assert.equal(await fs.readFile(f.file,'utf8'),ini);
  assert.equal(cf.analyzeText('FrameGeneration=true\nFrameGeneration=false\n','video.ini').fields.fg,undefined);
});

test('manually added games inherit global choice and explicit off survives subsequent preference changes',async t=>{
  const f=await setup(t,'intel','{"MaxFPS":30,"ShadowQuality":"Ultra"}');
  f.g.custom=true;
  f.g.fpsEligible=true;
  delete f.config.fpsObj.games[f.key];
  assert.ok(fps.wants(f.g));
  assert.equal((await f.run()).gLim,120);
  assert.equal((await f.read()).MaxFPS,120);
  const info=await fps.ipc('gameSet',{mode:'off',key:f.key});
  assert.equal(info.mode,'off');
  assert.equal((await f.read()).MaxFPS,30);
  assert.equal(f.config.fpsObj.games[f.key].mode,'off');
  await fps.ipc('gameSet',{fps:90,key:f.key});
  assert.equal(fps.wants(f.g),false);
  await fps.ipc('gameSet',{mode:'auto',key:f.key});
  assert.ok(fps.wants(f.g));
  assert.equal((await f.run()).gLim,90);
  await f.undo();
  f.g.fpsEligible=false;
  assert.equal(fps.wants(f.g),false);
  assert.equal(require('../lib/perf').pcExecutable('C:\\Program Files\\Discord\\Discord.exe'),false);
});

test('preflight uses existing 1080p coordinates on a 4K monitor and respects participant changes',async t=>{
  const f=await setup(t,'nvidia','{"ScreenWidth":1920,"ScreenHeight":1080,"MaxFPS":30,"ShadowQuality":2}',{settings:{fg:'no'}});
  const p=await f.run();
  assert.ok(p.H<=1080);
  assert.equal(p.H,(await f.read()).ScreenHeight);
  assert.ok((await f.read()).ScreenWidth<=1920);
  assert.equal(model.savedSize({w:'x',h:'y'},{x:'1280',y:'720'},{sets:[{k:'x',prev:'1920',v:'1280'},{k:'y',prev:'1080',v:'720'}]}).h,1080);
  assert.equal(model.savedSize({w:'x',h:'y'},{x:'1440',y:'810'},{sets:[{k:'x',prev:'1920',v:'1280'},{k:'y',prev:'1080',v:'720'}]}).h,810);
  await f.undo();
});

test('unsupported upscaler falls back to local render scale without inflating the estimate',async t=>{
  const f=await setup(t,'amd','{"Upscaler":"Off","FSRQuality":"Quality","RenderScale":100,"MaxFPS":30}');
  const original=gc.apply;
  t.mock.method(gc,'apply',async(d,want,...args)=>{
    const entries=Object.entries(want).filter(([k])=>!k.endsWith('|Upscaler'));
    return original(d,Object.fromEntries(entries),...args);
  });
  const p=await f.run();
  assert.equal(p.up,'res');
  assert.equal((await f.read()).Upscaler,'Off');
  assert.equal((await f.read()).RenderScale,p.resPct);
  assert.ok(p.resPct<100);
  assert.equal((await f.read()).MaxFPS,120);
  await f.undo();
});
test('unwritable game profile falls back without claiming FG or quality gains',async t=>{
  const f=await setup(t,'nvidia',JSON.stringify(graphics),{noDir:true,limit:{r:'none'}});
  const apply=t.mock.method(gc,'apply',async()=>({error:'perm',file:f.file}));
  const p=await f.run();
  assert.equal(apply.mock.callCount(),1);
  assert.equal(p.pick.fg,null);
  assert.equal(p.qDrop,0);
  assert.equal(p.pick.mode,'native');
  assert.equal(p.forecast.generated,false);
  assert.equal(f.notes.at(-1).status,'perm');
  assert.equal(f.notes.at(-1).limitMissing,true);
  assert.equal(f.notes.at(-1).did.length,0);
  await f.undo();
});
test('single FSR switch without associated presets selects engine default, not an invented ratio',async t=>{
  const f=await setup(t,'amd','{"EnableFSR":false,"MaxFPS":30}');
  const p=await f.run();
  assert.equal(p.pick.mode,'auto');
  assert.equal((await f.read()).EnableFSR,true);
  await f.undo();
});
test('monitor limit, controller permission and previous measurement shown on the first screen',async t=>{
  const f=await setup(t,'amd','{"MaxFPS":30}',{screen:{w:1920,h:1080,hz:60}});
  f.s.noMeas={denied:true};
  f.s.meas={native:{sig:'120|2160|RX 6600||',base:80,out:80,at:Date.now(),gpu:99}};
  const info=await fps.ipc('game',f.key);
  const js=await fs.readFile(path.join(__dirname,'../renderer/app.js'),'utf8');
  const menu=js.slice(js.indexOf('let foInfo ='),js.indexOf('async function foAct('));
  const html=vm.runInNewContext(menu+'\nfoGameHtml(info)',{
    info,esc:String,btn:(label,action)=>label+' '+action,I:()=>'',setTimeout,clearTimeout
  });
  assert.equal(info.fpsAll,120);
  assert.equal(info.plan.T,60);
  assert.match(html,/60 FPS<\/b>.*Objetivo general/);
  assert.match(html,/Última partida.*80 FPS.*GPU.*99 %.*90–95 %/);
  assert.match(html,/Permitir contar FPS/);
});

test('index-only graphic menus update declared choices and restore their original bytes',async t=>{
  const choices=['Off','DLSS','FSR3','XeSS'];
  const f=await setup(t,'amd',JSON.stringify({
    Upscaler:{currentIndex:0,options:choices},
    opts:[{name:'FrameGeneration',currentIndex:0,values:choices}],
    ShadowQuality:{currentIndex:3,choices:['Low','Medium','High','Ultra']},
    MaxFPS:{currentIndex:0,values:[30,60,90,120]},
    MusicVolume:{currentIndex:1,choices:['Off','High']}
  },null,2));
  const p=await f.run(), current=await f.read();
  assert.equal(p.pick.fg,'fsrfg');
  assert.equal(current.Upscaler.currentIndex,2);
  assert.equal(current.opts[0].currentIndex,2);
  assert.equal(current.MaxFPS.currentIndex,1);
  assert.equal(current.MusicVolume.currentIndex,1);
  assert.ok(current.ShadowQuality.currentIndex<3);
  assert.equal('value' in current.Upscaler,false);
  await f.undo();
});

test('out-of-range or ambiguous menu indexes cannot drive the plan',()=>{
  const vals={values:['Off','FSR3','DLSS']};
  for (const o of [{index:1},{currentIndex:3},{currentIndex:0,value:null},
    {currentIndex:1,options:['A','B']},{currentIndex:0,values:['Off','Off']},
    {currentIndex:1,index:0},{currentIndex:0,value:'DLSS'}]) {
    const txt=JSON.stringify({FrameGeneration:{...vals,...o}});
    assert.equal(gc.auto.get(txt,'jobj|FrameGeneration'),null,txt);
    assert.equal(cf.analyzeText(txt,'video.json').fields.fg,undefined);
  }
});

test('forecast distinguishes a recent exact measurement from an extrapolation',()=>{
  const base={src:'meas',T:120,pick:{out:100,base:100,mult:1}};
  const same=model.forecast({...base,sameMeasurement:true}), projected=model.forecast(base);
  assert.equal(same.projected,false);
  assert.equal(projected.projected,true);
  assert.ok(projected.low<same.low && projected.high>same.high);
});

test('common folders are not treated as one installation',()=>{
  for (const dir of [os.homedir(),os.tmpdir(),path.parse(os.homedir()).root,
    path.join(os.homedir(),'Downloads'),path.join(os.homedir(),'Desktop'),
    path.join(os.homedir(),'Games','steamapps','common'),'../']) {
    assert.equal(model.installFolder(dir),null,dir);
  }
  const game=path.join(os.homedir(),'Downloads','Example Racer');
  assert.equal(model.installFolder(game),game);
});

test('a late scan updates its own preview only while the same untouched game is visible',async()=>{
  const js=await fs.readFile(path.join(__dirname,'../renderer/app.js'),'utf8');
  const menu=js.slice(js.indexOf('async function foGame(key)'),js.indexOf('function foOvDraw('));
  for (const action of ['stay','edit','switch','reopen']) {
    const calls=[],drawn=[];
    const ui={overlay(){},btn(){},foG:null,foOvDraw(){drawn.push(ui.foG.r.fps);}};
    ui.api={fpsObj:async op=>{
      calls.push(op);
      if(op==='game') return {scanning:true,fps:90};
      if(action==='edit') ui.foG.seq=1;
      if(action==='switch') ui.foG={key:'b'};
      if(action==='reopen') ui.foG={key:'a'};
      return {fps:120};
    }};
    await vm.runInNewContext(menu+"\nfoGame('a')",ui);
    assert.deepEqual(calls,['game','gameReady']);
    assert.deepEqual(drawn,action==='stay'?[90,120]:[90]);
  }
});

test('a slow search is shared with the final preview and reads the game only once',async t=>{
  const f=await setup(t,'amd',JSON.stringify(graphics));
  let release,started;
  const wait=new Promise(resolve=>{release=resolve;});
  const ready=new Promise(resolve=>{started=resolve;});
  const selected=cf.selected;
  const spy=t.mock.method(cf,'selected',async file=>{started();await wait;return selected(file);});
  const early=fps.ipc('game',f.key);
  await ready;
  t.mock.timers.tick(2500);
  const a=await early;
  assert.equal(a.scanning,true);
  const late=fps.ipc('gameReady',f.key);
  release();
  const b=await late;
  assert.equal(b.scanning,false);
  assert.equal(b.plan.pick.fg,'fsrfg');
  assert.equal(spy.mock.callCount(),1);
});

test('FPS menus choose the next supported step above the cap',async t=>{
  const f=await setup(t,'amd',JSON.stringify({MaxFPS:option(30,[30,60,144,240]),EnableFPSLimit:false,VSync:true}));
  const p=await f.run(),cur=await f.read();
  assert.equal(cur.MaxFPS.value,144);
  assert.equal(cur.MaxFPS.currentIndex,2);
  assert.equal(cur.EnableFPSLimit,true);
  assert.equal(p.cap,120);
  assert.equal(f.notes.at(-1).limitMissing,false);
  await f.undo();
});

test('a lower-only FPS menu does not activate the old limiter',async t=>{
  const f=await setup(t,'amd',JSON.stringify({MaxFPS:option(30,[30,60]),EnableFPSLimit:true,ShadowQuality:'High'}));
  await f.run();
  const cur=await f.read();
  assert.equal(cur.EnableFPSLimit,false);
  assert.equal(cur.MaxFPS.value,30);
  await f.undo();
});

test('a display menu never applies half a size pair, and render scale follows advertised steps',async t=>{
  const f=await setup(t,'basic',JSON.stringify({
    ScreenWidth:option(3840,[1920,3840]),ScreenHeight:option(2160,[1440,2160]),
    MaxFPS:30,RenderScale:option('100%',['60%','80%','100%'])
  }),{settings:{res:1440}});
  const plan=await f.run(),cur=await f.read();
  assert.equal(cur.ScreenWidth.value,3840);
  assert.equal(cur.ScreenHeight.value,2160);
  assert.equal(plan.resPct,60);
  assert.equal(cur.RenderScale.value,'60%');
  assert.equal(cur.RenderScale.currentIndex,0);
  await f.undo();
});

test('unavailable dynamic target prefers a valid scale over an unsuitable rate',async t=>{
  const f=await setup(t,'basic',JSON.stringify({MaxFPS:30,RenderScale:100,DynamicResolution:false,
    DynamicResolutionTargetFPS:option(30,[30,60])}));
  const p=await f.run(),cur=await f.read();
  assert.equal(cur.DynamicResolution,false);
  assert.equal(cur.DynamicResolutionTargetFPS.value,30);
  assert.equal(p.up,'res');
  assert.ok(cur.RenderScale < 100);
  await f.undo();
});

test('a hard menu limit also constrains the displayed forecast',async t=>{
  const f=await setup(t,'amd',JSON.stringify({MaxFPS:option(30,[30,60]),VSync:true}));
  const preview=await fps.ipc('game',f.key);
  assert.equal(preview.plan.forecast.gameMax,60);
  const p=await f.run();
  assert.equal((await f.read()).MaxFPS.value,60);
  assert.ok(p.forecast.high<=60);
  assert.ok(f.notes.at(-1).did.some(x=>x.what==='lim' && x.n===60));
  await f.undo();
});

test('boot recovery preserves newly prepared sessions; cancellation releases a temporary limit',async t=>{
  const f=await setup(t,'amd','{"MaxFPS":30,"ShadowQuality":"Ultra"}');
  const cancel=t.mock.fn(async()=>({r:'ok'}));
  f.deps.perf.cancelPreLimit=cancel;
  const p=await f.run();
  assert.equal(fps.autoCap(f.key),p.cap);
  await fps.restoreAll('boot');
  assert.equal(fps.autoCap(f.key),p.cap);
  assert.equal(cancel.mock.callCount(),0);
  await fps.cancelLaunch(f.key);
  assert.equal(fps.autoCap(f.key),0);
  assert.equal(cancel.mock.callCount(),1);
  assert.deepEqual(cancel.mock.calls[0].arguments,[f.key]);
  await f.undo();
});

test('a cancelled or timed-out search does not edit after launch',async t=>{
  const source='{"MaxFPS":30,"VSync":true}';
  const f=await setup(t,'amd',source);
  let release,started;
  const wait=new Promise(resolve=>{release=resolve;});
  const ready=new Promise(resolve=>{started=resolve;});
  const selected=cf.selected;
  t.mock.method(cf,'selected',async file=>{started();await wait;return selected(file);});
  const run=fps.beforeLaunch(f.g,5000);
  assert.equal(fps.beforeLaunch(f.g),run);
  await ready;
  t.mock.timers.tick(5000);
  assert.equal(await run,null);
  assert.equal(f.notes.at(-1).note,'foSkipped');
  release();
  await fps._t.cfgLocate(f.g,f.s.tech,[]);
  assert.equal(await fs.readFile(f.file,'utf8'),source);
  assert.equal(fps.autoCap(f.key),0);
  assert.deepEqual(f.errors,[]);
});

test('cancel while the limiter is working waits for it and cleans up',async t=>{
  const f=await setup(t,'amd','{"MaxFPS":30,"VSync":true}');
  let release,started;
  const limiter=new Promise(resolve=>{release=resolve;});
  const ready=new Promise(resolve=>{started=resolve;});
  const order=[];
  f.deps.perf.preLimit=async()=>{started();await limiter;order.push('applied');return {r:'ok'};};
  f.deps.perf.cancelPreLimit=async()=>{order.push('cleared');};
  const run=fps.beforeLaunch(f.g);
  await ready;
  const done=fps.cancelLaunch(f.key);
  release();
  await done;
  assert.equal(await run,null);
  assert.deepEqual(order,['applied','cleared']);
  assert.equal(fps.autoCap(f.key),0);
  assert.equal(state.journal[f.key],undefined);
  await f.undo();
});


test('legacy requested quality never counts nonexistent steps when predicting a lower resolution',async t=>{
  const f=await setup(t,'amd','{"ScreenWidth":3840,"ScreenHeight":2160,"ShadowQuality":"Medium","MaxFPS":30}');
  const sig='120|2160|RX 6600||';
  f.s.q={sig:'120|2160|RX 6600',drop:3};
  f.s.meas={native:{sig,base:86,out:86,at:Date.now(),gpu:93,n:66,reached:.09,q:3}};
  f.s.step='native';f.s.stepSig=sig;
  await fps._t.cfgLocate(f.g,null,[]);
  assert.equal(f.s.qRoom,1);
  f.config.fpsObj.res=2160;
  const fixed=fps._t.plan(f.g);
  assert.equal(fixed.qDrop,1);
  assert.equal(fixed.pick.out,86);
  delete f.config.fpsObj.res;
  const p=await f.run();
  assert.equal(p.H,1440);
  assert.equal(p.forecast.projected,true);
  assert.equal(f.s.meas.native.q,3);
  assert.equal((await f.read()).ScreenHeight,1440);
  await f.undo();
});

test('a prepared profile that never started releases the global limit',async t=>{
  const f=await setup(t,'amd','{"MaxFPS":30}');
  const p=await f.run();
  assert.equal(fps.autoCap(f.key),p.cap);
  t.mock.timers.tick(186000);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(fps.autoCap(f.key),0);
  await f.undo();
});

test('handheld family and APU estimates leave external desktop GPUs alone',()=>{
  for (const [device,cpu,label] of [['ASUSTeK ROG Ally X RC72LA','','ROG Ally'],['Valve Galileo','','Steam Deck'],
    ['','AMD Custom APU 0405','Steam Deck'],['Lenovo Legion Go S','','Legion Go'],['MSI Claw A1M','','MSI Claw'],
    ['AYANEO 2','','AYANEO'],['GPD WIN 4','','GPD Win'],['','AMD Ryzen Z1 Extreme','Ryzen Z']])
    assert.equal(model.handheld(device,cpu),label);
  assert.equal(model.handheld('ROG Strix','AMD Ryzen 7 7800X3D'),null);
  assert.equal(model.apuIndex('Steam Deck','',{vendor:'amd',name:'AMD Radeon Graphics'}),.16);
  assert.equal(model.apuIndex('ROG Ally','AMD Ryzen Z1 Extreme',{vendor:'amd',name:'Radeon RX 7900 XT'}),null);
  assert.deepEqual([60,90,120,144].map(hz=>model.portableTarget(hz,true)),[30,45,40,48]);
  assert.deepEqual(model.dimensions({w:2560,h:1600,hz:144},800),[1280,800]);
  assert.deepEqual(model.dimensions({w:1920,h:1080,hz:120},900),[1600,900]);
});
test('profiles follow power at launch, with independent resolution and game overrides',async t=>{
  const f=await setup(t,'amd','{"ScreenWidth":2560,"ScreenHeight":1600,"MaxFPS":30,"ShadowQuality":"High"}',
    {screen:{w:2560,h:1600,hz:144},caps:{handheld:'Legion Go'}});
  f.config.fpsObj.fps=0;
  let battery=false;
  t.mock.method(require('electron').powerMonitor,'isOnBatteryPower',()=>battery);
  assert.equal(fps.targetFor(f.key),60);
  await fps.ipc('set',{batteryFpsStep:-1,batteryResStep:-1,pluggedFpsStep:1});
  assert.equal(fps.targetFor(f.key),72);
  battery=true;
  const r=await fps.ipc('game',f.key);
  assert.equal(r.portable.battery,true);
  assert.equal(r.plan.T,45);
  assert.equal(r.plan.requestedH,1200);
  const a=await f.run();
  assert.equal(a.T,45);
  assert.deepEqual(a.size,[1920,1200]);
  assert.equal((await f.read()).ScreenHeight,1200);
  await fps.cancelLaunch(f.key);
  battery=false;
  assert.equal(fps.targetFor(f.key),72);
  f.config.fpsObj.games[f.key].fps=90;
  battery=true;
  assert.equal(fps.targetFor(f.key),90);
  delete f.config.fpsObj.games[f.key].fps;
  await fps.ipc('set',{batteryReset:true});
  assert.equal(fps.targetFor(f.key),48);
  await fps.ipc('set',{portable:'off'});
  assert.equal(fps.targetFor(f.key),144);
  await f.undo();
});
test('handheld mode displays the target controls for the active power source',async t=>{
  const f=await setup(t,'intel','{"MaxFPS":30}');
  f.config.fpsObj.fps=0;
  assert.equal(fps.targetFor(f.key),120);
  const info=await fps.ipc('set',{portable:'on'});
  assert.equal(info.fps,60);
  const js=await fs.readFile(path.join(__dirname,'../renderer/app.js'),'utf8');
  const menu=js.slice(js.indexOf('let foInfo ='),js.indexOf('async function foAct('));
  for (const battery of [false,true]) {
    const active=battery?'battery':'plugged', other=battery?'plugged':'battery';
    const html=vm.runInNewContext(menu+'\nfoInfo=info;foHtml()',{
      info:{...info,portable:{...info.portable,battery}},esc:String,btn:(label,act)=>act,I:()=>''
    });
    assert.ok(html.includes(battery?'Con batería':'Con corriente'));
    for (const step of [-1,1]) assert.ok(html.includes('foSet|'+active+'FpsStep|'+step));
    assert.ok(!html.includes('foSet|'+other+'FpsStep'));
    assert.doesNotMatch(html,/ResStep|foSet\|brightness/);
  }
  assert.equal(await fps.ipc('brightness',9),null);
});

test('power modes retain separate measured forecasts when using the same game preset',async t=>{
  const f=await setup(t,'amd','{"MaxFPS":60}',{screen:{w:1920,h:1080,hz:120},caps:{handheld:'ROG Ally'}});
  let bat=false;
  t.mock.method(require('electron').powerMonitor,'isOnBatteryPower',()=>bat);
  const a=fps._t.plan(f.g);
  bat=true;
  const b=fps._t.plan(f.g);
  const m=(sig,out)=>({sig,out,base:out,gpu:98,at:Date.now(),q:0,n:80});
  f.s.meas={[a.pick.key]:m(a.sig,94)};
  f.s.otherPower={[b.pick.key]:m(b.sig,55)};
  assert.equal((await fps.ipc('game',f.key)).plan.pick.out,55);
  bat=false;
  assert.equal((await fps.ipc('game',f.key)).plan.pick.out,94);
});

for (const [title,file,source,match] of [
  ['Crimson Desert','user_engine_option_save.xml','<EngineOptionGraphics Name="_graphicsOption" Template="/OS_M_Windows::Ultra.engineoptiongraphics"><EnumSelect Name="_shadowQualityLevelSelect" _select="Ultra" /></EngineOptionGraphics>',/_select="(?:Low|Medium|High)"/],
  ['The Witcher 3: Wild Hunt','dx12user.settings','[Rendering]\nMaxShadowAtlasSize=4096\nCascadeShadowDistanceScale0=1.5\nLimitFPS=60\n',/MaxShadowAtlasSize=(?:1024|2048|3072)/]
]) for (const device of ['amd','intel','nvidia']) test(title+' applies before launch and restores on '+device,async t=>{
  const f=await setup(t,device,source,{file,noDir:true});
  f.g.title=title;
  f.config.fpsObj.fg=false;
  const p=await f.run();
  assert.ok(p.qDrop>0, JSON.stringify({game:p.gc,room:f.s.qRoom,quality:p.qDrop}));
  assert.match(await fs.readFile(f.file,'utf8'),match);
  await f.undo();
});

test('Migration retains the FPS target, removes obsolete modes and honours explicit opt-out',async t=>{
  const f=await setup(t,'nvidia',JSON.stringify(graphics));
  const c=f.config.fpsObj;
  Object.assign(c,{v:4,priority:'response',on:false});
  c.games[f.key].priority='stable';
  fps._t.migrate();
  assert.equal(c.priority,undefined);
  assert.equal(c.games[f.key].priority,undefined);
  assert.equal(c.on,false);
  assert.equal(c.fps,120);
  c.on=true;
  assert.equal(fps._t.plan(f.g).pick.fg,'dlssg');
});

for (const gpu of ['nvidia','amd','intel','basic']) test('El objetivo global prepara un juego instalado sin perfil previo en '+gpu,async t=>{
  const f=await setup(t,gpu,'{"MaxFPS":30,"VSync":true,"Menu":{"MaxFPS":30}}');
  delete f.s.cfgAuto;
  delete f.config.fpsObj.games[f.key];
  f.g.installed=true;
  f.deps.installed=()=>[f.g];
  await fps.ipc('set',{fps:60});
  t.mock.timers.tick(360);
  // No abrir la ficha del juego. El trabajo debe completarse en segundo plano.
  const realWait=require('node:timers/promises').setImmediate;
  const end=Date.now()+5000;
  while(Date.now()<end && !(state.gcfg[f.key]?.sets?.length && !state.gcfg[f.key]?.pend)) {
    await realWait();
    if(f.errors.length)break;
  }
  assert.deepEqual(f.errors,[]);
  assert.equal((await f.read()).MaxFPS,60);
  assert.equal((await f.read()).Menu.MaxFPS,30);
  await f.undo();
});

for (const [device,name] of [['amd','FSR'],['intel','XeSS'],['nvidia','DLSS']]) {
  test('FPS objetivo activa el interruptor, el selector y un modo desactivado en '+device,async t=>{
    const f=await setup(t,device,JSON.stringify({EnableUpscaling:false,AntiAliasing:'TAA',Upscaler:'Off',
      DLSSMode:'Off',FSRMode:'Off',XeSSMode:'Off',MenuUpscaler:'Off',MaxFPS:30}),{settings:{fg:'no'}});
    await fps.ipc('gameSet',{key:f.key,fps:120});
    await finishTarget(t,f);
    const prepared=await f.read();
    assert.equal(prepared.EnableUpscaling,true);
    assert.equal(prepared.Upscaler.toLowerCase(),name.toLowerCase());
    assert.equal(prepared.AntiAliasing,'TAA');
    assert.equal(prepared.MenuUpscaler,'Off');
    assert.match(prepared[name+'Mode'],/^(Quality|Balanced|Performance)$/);
    const p=await f.run(), active=await f.read();
    assert.equal(p.upName,name.toLowerCase());
    assert.equal(gc.auto.modeFam(active[name+'Mode']),p.pick.mode);
    for(const k of ['DLSS','FSR','XeSS']) if(k!==name)assert.equal(active[k+'Mode'],'Off');
    await f.undo();
  });
}
test('El modo usa la grafía de Unreal y cambia de calidad según los FPS',async t=>{
  const str='[Graphics]\nbEnableFSR=True\nFSRMode=EFSRMode::Off\nMaxFPS=30\n';
  const f=await setup(t,'amd',str,{file:'graphics.ini',settings:{fg:'no'},screen:{w:1920,h:1080,hz:165}});
  await fps.ipc('gameSet',{key:f.key,fps:30});
  await finishTarget(t,f);
  const a=await fs.readFile(f.file,'utf8');
  assert.match(a,/FSRMode=EFSRMode::Quality/);
  await fps.ipc('gameSet',{key:f.key,fps:165});
  await finishTarget(t,f);
  const b=await fs.readFile(f.file,'utf8');
  assert.match(b,/FSRMode=EFSRMode::Performance/);
  await f.undo();
});
test('Si solo hay selector e interruptor, ajustar la escala interna expuesta',async t=>{
  const f=await setup(t,'amd','{"EnableFSR":false,"RenderScale":100,"MaxFPS":60}',{settings:{fg:'no'}});
  const p=await f.run(),v=await f.read();
  assert.equal(v.EnableFSR,true); assert.equal(v.RenderScale,p.resPct);
  assert.ok(v.RenderScale>=50 && v.RenderScale<100);
  await f.undo();
});
for(const device of ['amd','intel','nvidia']) test('Witcher 3 DX12 alterna la técnica y el modo en '+device,async t=>{
  const f=await setup(t,device,'[PostProcess]\r\nAAMode=3\r\nAllowDLSS=false\r\nDLSSQuality=0\r\nFSR2Quality=0\r\nLimitFPS=30\r\n',
    {file:'dx12user.settings',settings:{fg:'no'}});
  f.g.title='The Witcher 3';
  const p=await f.run(), next=await fs.readFile(f.file,'utf8');
  const nv=device==='nvidia', expected=({q:1,b:2,p:3})[p.pick.mode];
  assert.ok(expected);
  assert.ok(next.includes('AAMode='+(nv?'6':'5')));
  assert.ok(next.includes('DLSSQuality='+(nv?expected:0)));
  assert.ok(next.includes('FSR2Quality='+(nv?0:expected)));
  assert.ok(next.includes('AllowDLSS='+nv));
  await f.undo();
});
for(const device of ['amd','nvidia']) test('Crimson Desert activa una plantilla sin opciones y respeta AA al restaurar en '+device,async t=>{
  const f=await setup(t,device,'<EngineOptionSave ReflectObjectXMLDataVersion="9"><EngineOptionResolution Name="_resolutionOption"><OptionStringVector Name="_upscaleModeSelect" _value="Off"/><EnumSelectResolutionScale Name="_upscaleResolution" _select="AA"/></EngineOptionResolution></EngineOptionSave>',
    {file:'user_engine_option_save.xml',settings:{fg:'no'}});
  f.g.title='Crimson Desert';
  const p=await f.run(), next=await fs.readFile(f.file,'utf8');
  assert.ok(next.includes(device==='nvidia'?'NVIDIA DLSS 4.0':'AMD FSR Upscaling 3.1'),next);
  assert.ok(next.includes('_select="'+({q:67,b:59,p:50,up:33})[p.pick.mode]+'%"'));
  await f.undo();
});
test('Expedition 33 aplica y comprueba el modo numérico junto al selector',async t=>{
  const f=await setup(t,'nvidia','[/Script/SandFall.ConfigurableGameUserSettings]\nCurrentSelectedUpscaler=Off\nCurrentSelectedUpscalerQualityMode=2\nFrameRateLimit=30.000000\n',
    {file:'GameUserSettings.ini',settings:{fg:'no'}});
  f.g.title='Expedition 33';
  const p=await f.run(), next=await fs.readFile(f.file,'utf8');
  assert.match(next,/CurrentSelectedUpscaler=DLSS/);
  assert.ok(next.includes('CurrentSelectedUpscalerQualityMode='+({q:2,b:1,p:0,up:3})[p.pick.mode]));
  await f.undo();
});

test('un modo de calidad compartido desactiva la resolución dinámica y respeta los índices',async t=>{
  const option=(value,values)=>({currentIndex:values.indexOf(value),values});
  const f=await setup(t,'amd',JSON.stringify({Upscaler:option('Off',['Off','FSR3','XeSS']),
    DynamicResolution:true,UpscalerQuality:'Off',RenderScale:100,DlssSharpness:0.25,ShadowQuality:'High'}),{settings:{fg:'no'}});
  const p=await f.run(),v=await f.read();
  assert.equal(v.Upscaler.currentIndex,1);
  assert.equal(v.DynamicResolution,false);
  assert.equal(gc.auto.modeFam(v.UpscalerQuality),p.pick.mode);
  assert.equal(v.DlssSharpness,0.25);
  await f.undo();
});
test('el modo único DLSSMode puede pasar de Off a Calidad sin controlador adicional',async t=>{
  const f=await setup(t,'nvidia','{"DLSSMode":"Off","MaxFPS":30}',{settings:{fg:'no'}});
  const p=await f.run();
  assert.equal(gc.auto.modeFam((await f.read()).DLSSMode),p.pick.mode);
  assert.equal(p.upName,'dlss');
  await f.undo();
});
