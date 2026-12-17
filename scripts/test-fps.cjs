const test = require('node:test');
const assert = require('node:assert/strict');
const fps = require('../lib/fpsobjetivo');
const { plan, scaleModes, screenNow } = fps._t;
const game = {key:'custom:test', title:'Example Racer', store:'custom'};
const config = {fpsObj:{v:99, on:true, fps:120, fg:false, os:false, games:{[game.key]:{mode:'on'}}}};
const state = {v:6,games:{},caps:{}};
let screen, battery = false;
require.cache[require.resolve('electron')] = {exports:{powerMonitor:{isOnBatteryPower:()=>battery}}};
test('hardware matrix', t => {
  t.mock.timers.enable({apis:['setTimeout']});
  fps.init({dir:__dirname,screen:()=>screen,game:()=>game,running:()=>[],
    readJ:(k,b)=>k==='config.json'?config:k==='fpsobj.json'?state:b,log(){},writeJ(){},perf:{setAuto(){}}});
  const devices = [
    null, {vendor:'intel',name:'Intel UHD',fam:'intel',idx:.06},
    {vendor:'amd',name:'Radeon 780M',fam:'rdna3',idx:.3},
    {vendor:'intel',name:'Arc A750',fam:'arc',idx:.8},
    {vendor:'amd',name:'Radeon RX 6800',fam:'rdna2',idx:1.3},
    {vendor:'nvidia',name:'RTX 4060 Ti',fam:'rtx40',idx:1.2}
  ];
  for (const gpu of devices) {
    state.caps.gpu = gpu;
    const s = state.games[game.key] = {tech:{ac:[]},cfgAuto:{file:'graphics.ini',fields:{res:{key:'ini|RenderScale'},ql:{keys:['ini|ShadowQuality']}}}};
    for(const [w,h,hz] of [[1280,720,60],[1920,1080,144],[2560,1440,165],[3440,1440,100],[3840,2160,120],[0,-1,Infinity]]) {
      screen = {w,h,hz};
      const p=plan(game);
      assert.equal(p.T,Math.min(120,screenNow().hz));
      assert.ok(Number.isFinite(p.pick.out));
      assert.equal(p.up,'res');
      assert.ok(p.resPct >= 50 && p.resPct <= 100);
      assert.ok(p.H*p.resPct/100 >= 539);
      assert.equal(p.pick.fg,null);
    }
    screen={w:1920,h:1080,hz:120};
    const base=plan(game);
    s.stepSig=base.sig;s.step='native';
    s.meas={native:{sig:base.sig,gpu:99,base:999,at:Date.now()}};
    assert.equal(plan(game).src,'learn');
    battery=true;
    const bat=plan(game);
    assert.notEqual(bat.sig,base.sig);
    assert.notEqual(bat.src,'learn');
    assert.notEqual(bat.src,'meas');
    battery=false;
    screen.w=2560;
    assert.notEqual(plan(game).sig,base.sig);
    s.qRoom=0;assert.equal(plan(game).qDrop,0);
  }
  assert.deepEqual(scaleModes(720),['native','r85','r75']);
});

test('GPU headroom restores resolution and quality, with rollback on regression', t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const {runs,learn} = fps._t;
  screen = {w:3840,h:2160,hz:120};
  state.journal = {};
  state.caps.gpu = {vendor:'nvidia',name:'RTX 4060 Ti',fam:'rtx40',idx:1.2};
  function start(mode='p',drop=2) {
    const s = state.games[game.key] = {tech:{ac:[]},cfgAuto:{file:'graphics.ini',fields:{
      res:{key:'ini|RenderScale'},ql:{keys:['ini|ShadowQuality','ini|EffectsQuality','ini|TextureQuality']}}}};
    const p = plan(game);
    s.stepSig=p.sig; s.step=mode; s.q={sig:p.qSig,drop};
    return s;
  }
  function play(gpu,base=120) {
    const p=plan(game);
    const samples=Array.from({length:100},(_,i)=>({gpu:typeof gpu==='function'?gpu(i):gpu,fps:base+i%5-2}));
    runs.set(game.key,{out:true,title:game.title,plan:p,t0:Date.now()-400000,samples});
    try { learn(game.key); } finally { runs.delete(game.key); }
    return plan(game);
  }
  let s=start();
  assert.equal(plan(game).resPct,50);
  assert.equal(play(55,76).resPct,50);
  assert.ok(!s.gpuTrial);
  s=start();
  let p=play(55);
  assert.ok(p.resPct>50);
  assert.ok(s.gpuTrial.expected>=90 && s.gpuTrial.expected<=95);
  assert.equal(p.qDrop,2);
  assert.ok(s.gpuTrial);
  p=play(96,60);
  assert.equal(p.resPct,50);
  assert.equal(p.qDrop,2);
  assert.ok(s.gpuBackoff);
  assert.equal(play(55).resPct,50);
  s=start('native');
  assert.equal(play(58).qDrop,1);
  assert.equal(play(60).qDrop,0);
  s=start('native',0);
  assert.equal(play(55).qUp,1);
  assert.equal(play(97,60).qUp,0);
  s=start('native',0);
  assert.ok(play(98,76).resPct<100);
  assert.ok(!s.gpuTrial);
  s=start();
  play(i=>i<5?35:-1);
  assert.ok(!s.gpuTrial);
  s=start();
  play(i=>i<35?98:45);
  assert.ok(!s.gpuTrial);
});

test('offline pre-launch estimate on different GPUs, storefronts and resolutions',()=>{
  const {nativeEst,knownRequirements,reqParse}=fps._t;
  const witcher={key:'gog:witcher',title:'The Witcher 3: Wild Hunt',store:'gog'};
  const desert={key:'custom:cd',title:'Crimson Desert Enhanced',store:'custom'};
  const gpu={idx:1,vram:8192};
  assert.ok(knownRequirements(witcher).idx < knownRequirements(desert).idx);
  assert.ok(nativeEst(witcher,gpu,1080)>nativeEst(desert,gpu,1080));
  assert.ok(nativeEst(desert,gpu,1080)>nativeEst(desert,gpu,2160));
  assert.ok(nativeEst(witcher,gpu,1080)>nativeEst(witcher,{idx:1,vram:4096},1080));
  const req=reqParse('Memory: 16 GB RAM<br>Graphics: RTX 2060 Super<br>Additional Notes: VRAM 8 GB');
  assert.equal(req.ram,16);assert.equal(req.vram,8);
  assert.equal(plan(desert).gcQ,true);
  assert.equal(plan(witcher).gcQ,true);
});

test('native controls beat driver interpolation even after an old failed session', t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  config.fpsObj.fg = true;
  screen = {w:1920,h:1080,hz:120};
  state.caps.nv = {ex:true,driver:60000,settings:[]};
  state.caps.amd = {afmf:{sup:true}};
  for (const [vendor,fam,fg,driver] of [
    ['nvidia','rtx40','dlssg','sm'], ['amd','rdna3','fsrfg','afmf'], ['intel','arc','xefg',null]
  ]) {
    state.caps.gpu = {vendor,fam,idx:1.5};
    const s = state.games[game.key] = {tech:{ac:[]},ownOff:{at:Date.now(),name:fg}};
    assert.equal(plan(game).pick.fg,driver);
    s.tech[fg]=true;
    // A DLL alone cannot activate native generation. Use a confirmed driver if available.
    assert.equal(plan(game).pendingFg,driver ? null : fg);
    assert.equal(plan(game).pick.fg,driver);
    s.cfgAuto={file:'graphics.ini',fields:{fg:{[fg]:'ini|FrameGeneration'}}};
    assert.equal(plan(game).pick.fg,fg);
    delete s.tech[fg];
    s.cfgAuto.fields.fg={any:'ini|FrameGeneration'};
    assert.equal(plan(game).pick.fg,'nativefg');
  }
  config.fpsObj.fg = false;
  assert.equal(plan(game).pick.fg,null);
  assert.equal(fps._t.nativeGeneration({vendor:'nvidia',fam:'rtx30'},{dlssg:true,fsrfg:true}), 'fsrfg');
});

test('unmapped frame generation selector keeps the driver off until verified',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  config.fpsObj.fg = true;
  screen = {w:1920,h:1080,hz:120};
  state.caps.gpu={vendor:'nvidia',fam:'rtx40',idx:1.2};
  state.caps.nv={ex:true,driver:60000,settings:[]};
  const s = state.games[game.key] = {tech:{ac:[]},cfgAuto:{file:'video.ini',keys:['FrameGenerationMode=2'],fields:{lim:'ini|MaxFPS'}}};
  assert.equal(plan(game).pendingFg,'nativefg');
  assert.equal(plan(game).pick.fg,null);
  assert.equal(plan(game).gLim,120);
  s.cfgAuto.keys=['bSupportsFrameGeneration=True'];
  assert.equal(plan(game).pick.fg,'sm');
  const e33={key:'steam:1903340',store:'steam',id:'1903340',title:'Clair Obscur: Expedition 33'};
  assert.equal(plan(e33).own,'dlssg');
  assert.equal(plan(e33).pick.fg,'sm');
  assert.equal(plan(e33).pendingFg,null);
  config.fpsObj.fg = false;
});

test('Expedition 33 with user OptiScaler selects supported inputs and outputs',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const os=require('../lib/optiscaler');
  t.mock.method(os,'installed',()=>true);
  t.mock.method(os,'isAuto',()=>false);
  t.mock.method(os,'canFg',()=>true);
  const g={key:'steam:1903340',store:'steam',id:'1903340',title:'Clair Obscur: Expedition 33'};
  config.fpsObj.fg = true;
  for (const [vendor,fam] of [['intel','arc'],['amd','rdna3'],['nvidia','rtx40']]) {
    const gpu=state.caps.gpu={vendor,fam,idx:.8};
    state.games[g.key]={tech:{ac:[],dlss:true,xess:true}};
    const p=plan(g);
    assert.equal(p.up,'os');
    assert.equal(p.upName,'dlss');
    assert.equal(p.pendingUp,false);
    const conf=fps._t.osConf(p,gpu,state.games[g.key].tech);
    assert.notEqual(os._t.confSets({},conf).Upscalers.Dx12Upscaler,'xess');
  }
});

test('FPS stability keeps sustained drops, ignores isolated loading and an initial idle cap',()=>{
  const m=require('../lib/fpsmodel');
  const idle=Array(40).fill({fps:60,gpu:24});
  const play=Array.from({length:120},(_,i)=>({fps:i<20 ? 95 : 120,gpu:98}));
  const noisy=idle.concat(play);
  noisy[110]={fps:4,gpu:4};
  const clean=m.cleanSession([...noisy,{fps:NaN},{fps:Infinity}]);
  assert.equal(clean.length,119);
  assert.equal(m.cleanSession(idle).length,40);
  const v=m.sessionStats(clean.map(z=>({base:z.fps/2,out:z.fps})),120);
  assert.equal(v.lowBase,48); assert.equal(v.low,95); assert.equal(v.high,120);
  assert.equal(v.rough,true); assert.equal(v.threshold,114);
  assert.equal(v.sustained,20); assert.equal(v.ready,false);
  const sample={...v,n:119,base:60,out:120};
  const p={T:120,pick:{base:60,mult:2,fg:'dlssg',out:120},src:'meas',observed:sample,sameMeasurement:true};
  assert.equal(m.forecast(p).low,95);
  assert.equal(m.forecast(p).short,true);
  const recent={...p,observed:{...sample,target:120,high:123}};
  assert.equal(m.forecast(recent).high,123);
  const capped={...recent,driverMax:75};
  assert.ok(m.forecast(capped).projected);
  assert.equal(m.forecast(capped).high,75);
  assert.equal(m.targetSuggestion({...recent,observed:{...sample,target:90}},[60,90]),null);
  assert.ok(m.forecast({...p,sameMeasurement:false}).projected);
  assert.equal(m.sessionStats(Array(100).fill({base:103,out:103}),120).reached,0);
});
test('One FPS target compensates for sustained lows even with a 120 FPS median', t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const {runs,learn}=fps._t;
  screen={w:2560,h:1440,hz:120};
  state.caps.gpu={vendor:'nvidia',name:'RTX 4060 Ti',fam:'rtx40',idx:1.2};
  config.fpsObj.fg=false;
  const gs=config.fpsObj.games[game.key]={priority:'stable'};
  const s=state.games[game.key]={tech:{ac:[]},cfgAuto:{file:'graphics.ini',fields:{
    res:{key:'ini|RenderScale'},ql:{keys:['ini|ShadowQuality']}}}};
  const p=plan(game);
  s.stepSig=p.sig;s.step='native';s.q={sig:p.qSig,drop:0};
  const samples=Array.from({length:100},(_,i)=>({gpu:98,fps:i<16?91:120}));
  runs.set(game.key,{out:true,title:game.title,plan:plan(game),t0:Date.now()-400000,samples});
  try {learn(game.key);} finally {runs.delete(game.key);}
  assert.equal(s.meas.native.out,120);
  assert.equal(s.meas.native.low,91);
  assert.ok(plan(game).resPct<100);
  gs.priority='response';
  assert.equal(plan(game).sig,p.sig);
  config.fpsObj.fg=true;
  assert.equal(plan(game).priority,undefined);
  delete gs.priority;
});

test('suggest a sustainable frame cap only from same settings or a known limit',()=>{
  const {targetSuggestion} = require('../lib/fpsmodel');
  const p={T:120,pick:{mult:1},sameMeasurement:true,observed:{n:100,low:91,out:115,rough:true}};
  const steps=[30,45,60,90,120,165];
  assert.deepEqual(targetSuggestion(p,steps),{fps:90,reason:'session'});
  p.sameMeasurement=false;
  assert.equal(targetSuggestion(p,steps),null);
  p.lock=60;
  assert.deepEqual(targetSuggestion(p,steps),{fps:60,reason:'cap'});
  p.pick.mult=2;
  assert.equal(targetSuggestion(p,steps),null);
  p.gameMax=45;p.slow=true;p.floor=60;
  assert.equal(targetSuggestion(p,steps),null);
});

test('Una pausa a 30 FPS entre dos tramos de juego no baja la calidad',()=>{
  const m=require('../lib/fpsmodel');
  const playing=Array.from({length:50},(_,i)=>({fps:118+i%4,gpu:92}));
  const stopped=Array(35).fill({fps:30,gpu:15});
  assert.equal(m.cleanSession([...playing,...stopped,...playing]).length,100);
  assert.equal(m.cleanSession([...playing,...stopped.map(x=>({...x,gpu:94})),...playing]).length,135);
  assert.equal(m.cleanSession([...playing,...stopped.map(x=>({...x,gpu:-1})),...playing]).length,135);
  assert.equal(m.cleanSession([...playing,...stopped]).length,85);
});
test('30 segundos exigentes cuentan aunque el percentil 10 siga al máximo',()=>{
  const m=require('../lib/fpsmodel');
  const s=m.sessionStats(Array.from({length:480},(_,i)=>({out:i>=450?72:120,base:i>=450?36:60})),120);
  assert.equal(s.low,120);assert.equal(s.longest,30);assert.equal(s.stressBase,36);
  assert.equal(s.rough,true);assert.equal(s.ready,false);
  const sparse=m.sessionStats(Array.from({length:480},(_,i)=>({out:i%16?120:72,base:i%16?60:36})),120);
  assert.equal(sparse.rough,false);
});
