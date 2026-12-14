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
  const reset=await fps.ipc('cfgReset',g.key);
  assert.equal(reset.selectedCfg,false);
  assert.equal(await fs.readFile(file,'utf8'),source);
});
