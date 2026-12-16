const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const test = require('node:test');
const fps = require('../lib/fpsobjetivo');

test('choose, apply, verify and unlink settings outside the install directory', async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pn-external-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const file=path.join(dir,'graphics.json');
  const source='{"ShadowQuality":{"value":3},"MusicVolume":85}';
  await fs.writeFile(file,source);
  const g={key:'custom:test',title:'Unknown Racer',store:'custom'};
  const config={fpsObj:{on:true,ack:true,fps:120,fg:false,os:false,games:{[g.key]:{mode:'on'}}}};
  const state={v:6,games:{},caps:{gpuSrc:'test',at:Date.now(),cpu:{name:'Example'},gpu:{name:'Test GPU',vendor:'intel',idx:.5}}};
  require.cache[require.resolve('electron')]={loaded:true,exports:{app:null,powerMonitor:{isOnBatteryPower:()=>false},
    dialog:{showOpenDialog:async()=>({filePaths:[file]})}}};
  fps.init({dir,game:()=>g,running:()=>[],screen:()=>({w:1920,h:1080,hz:120}),
    readJ:(k,b)=>k==='config.json'?config:k==='fpsobj.json'?state:b,log(){},writeJ(){},perf:{setAuto(){}}});
  const info=await fps.ipc('cfgChoose',g.key);
  assert.equal(info.selectedCfg,true,info.problem);
  assert.equal(info.now.k,'done');
  const changed=JSON.parse(await fs.readFile(file,'utf8'));
  assert.ok(changed.ShadowQuality.value<3);
  assert.equal(changed.MusicVolume,85);
  assert.ok(info.cfg.rows.some(r=>r.s==='ok'));
  await fs.writeFile(file,source);
  const external=await fps.ipc('game',g.key);
  assert.ok(external.cfg.rows.some(r=>r.s==='back'));
  assert.ok(!external.cfg.rows.some(r=>r.s==='ok'));
  const reset=await fps.ipc('cfgReset',g.key);
  assert.equal(reset.selectedCfg,false);
  assert.equal(await fs.readFile(file,'utf8'),source);

  const initial='{"FrameGeneration":false,"MaxFPS":0,"MusicVolume":85}';
  await fs.writeFile(file,initial);
  config.fpsObj.fg=true;
  const enabled=await fps.ipc('cfgChoose',g.key);
  assert.equal(enabled.plan.pick.fg,'nativefg');
  const js=await fs.readFile(path.join(__dirname,'../renderer/app.js'),'utf8');
  const menu=js.slice(js.indexOf('let foInfo ='),js.indexOf('async function foAct('));
  const html=require('node:vm').runInNewContext(menu+'\nfoGameHtml(info)',{
    info:enabled,esc:String,btn:(label,action)=>label+' '+action,I:()=>'',setTimeout,clearTimeout
  });
  assert.doesNotMatch(html,/Prioridad|Equilibrio|Respuesta|Estabilidad|foG\|resStep|Aplicar ahora/);
  assert.match(html,/foG\|fpsStep/);
  const expanded=require('node:vm').runInNewContext(menu+'\nfoG={more:true};foGameHtml(info)',{
    info:enabled,esc:String,btn:(label,action)=>label+' '+action,I:()=>'',setTimeout,clearTimeout
  });
  assert.match(expanded,/Aplicar ahora/);
  assert.match(html,/Generación de fotogramas del juego/);
  assert.doesNotMatch(html,/foDiag|foReset|foLeave|foCfgChoose|Smooth Motion|AFMF|Copiar diagnóstico/);
  const native=JSON.parse(await fs.readFile(file,'utf8'));
  assert.equal(native.FrameGeneration,true);
  assert.equal(native.MaxFPS,enabled.plan.gLim);
  assert.equal(native.MusicVolume,85);
  await fps.ipc('gameSet',{key:g.key,fps:60});
  await fps.ipc('prepare',g.key);
  const limited=JSON.parse(await fs.readFile(file,'utf8'));
  assert.equal(limited.FrameGeneration,false);
  assert.equal(limited.MaxFPS,60);
  await fps.ipc('gameSet',{key:g.key,fps:120});
  const stale=fps._t.gcOf(g,[],state.games[g.key]);
  const p=fps._t.plan(g);
  assert.equal(p.pick.fg,'nativefg');
  await fs.writeFile(file,'{"MaxFPS":60,"MusicVolume":85}');
  await fps._t.gameCfgApply(g,stale,p,{prep:true});
  assert.equal(p.pick.fg,null);
  assert.equal(p.pendingFg,'nativefg');
  assert.equal(JSON.parse(await fs.readFile(file,'utf8')).MaxFPS,120);
});
