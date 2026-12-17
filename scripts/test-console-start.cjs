'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const main = fs.readFileSync(path.resolve(__dirname,'../main.js'), 'utf8');
function section(first,end) {
  const start = main.indexOf(first), stop = main.indexOf(end,start+1);
  assert.ok(start>=0 && stop>start);
  return main.slice(start,stop);
}
test('una espera de HDMI no devuelve el foco al launcher por un único sondeo vacío', async () => {
  let on = true, polls=0, closes=0;
  const seen=[];
  const env = {
    ceWatch:null, ceMode:'cap', ceGen:3, qcCeRunning:async()=>{polls++; return on;},
    send:(_,v)=>seen.push(v), ce:{pide:()=>false}, dormantOn(){},
    ceClosed:()=>closes++, clearInterval(){}, setInterval:f=>f
  };
  vm.runInNewContext(section('function watchCe()', "ipcMain.handle('ceInfo'")+';watchCe()',env);
  const tick=env.ceWatch;
  await tick();
  on=false; await tick(); await tick();
  on=true; await tick();
  assert.equal(closes,0); assert.deepEqual(seen,[true]);
  let finish;
  env.qcCeRunning=()=>new Promise(r=>{finish=r;polls++;});
  const slow=tick(); await tick();
  assert.equal(polls,5);
  finish(false); await slow;
  env.qcCeRunning=async()=>false;
  await tick(); assert.equal(closes,0);
  await tick(); assert.equal(closes,1);
  env.ceGen++; await tick(); assert.equal(closes,1);
});
test('la apertura comparte la petición, espera el cierre previo y recupera una precarga perdida', async () => {
  let launch, starts=0, release;
  const env={
    path, ipcMain:{handle:(_,fn)=>launch=fn}, cePath:'capture/ConsoleEnhancer.exe',
    capRevisa:async()=>true, ceOpening:null, preStopping:new Promise(r=>{release=r;}),
    qcCeRunning:async()=>false, ceMode:null, ceProc:null, ceGen:1,tx:v=>v, padSend(){},
    pre:{pid:5,shown:false},pidAlive:()=>true,ceRun:async()=>{env.pre=null;return 0;},
    ceComps:async()=>true,preStop:async()=>{},capPatch(){},ceEnsureIni:async()=>true,
    ceIniStop(){},nrOffOnce(){},ce:{setRemote(){}},ceOpened(){},watchCe(){},
    launchDetached(){starts++;return {pid:10,once(){}};}
  };
  vm.runInNewContext(section("ipcMain.handle('ceLaunch'",'// ---------- VFG'),env);
  const pending=launch(null,'cap');
  assert.equal(launch(null,'cap'),pending);
  assert.equal(launch(null,'ps5').busy,'cap');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(starts,0);
  release(); assert.equal(await pending,true);
  assert.equal(starts,1); assert.equal(env.ceProc.pid,10);
  assert.equal(env.ceOpening,null);
});
test('un perfil antiguo no recupera el generador retirado al cambiar de FPS o de GPU', t => {
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'pn-console-test-'));
  const settings=path.join(folder,'settings'), games=path.join(settings,'games');
  const previous=process.env.CE_PC_DIR;
  const modulePath=require.resolve('../lib/ce');
  t.after(()=>{
    if(previous==null)delete process.env.CE_PC_DIR;
    else process.env.CE_PC_DIR=previous;
    delete require.cache[modulePath];
    fs.rmSync(folder,{recursive:true,force:true});
  });
  fs.mkdirSync(games,{recursive:true});
  process.env.CE_PC_DIR=folder;
  delete require.cache[modulePath];
  const ce=require(modulePath);
  fs.writeFileSync(path.join(games,'framegen_type.txt'),'30=efg\n60=enhanced_fg\n');
  for(const gpu of ['nvidia','amd'])for(const fps of ['30','40','60','120']) {
    fs.writeFileSync(path.join(settings,'consoleenhancer.ini'),'gpu_fabricante='+gpu+'\ngeneracion_tipo=efg\ngeneracion_lista_30=efg,enhancedfg,smooth,xess\ngeneracion_lista_60=efg,smooth,fsr3,xess\n');
    fs.writeFileSync(path.join(games,'mode.txt'),fps);
    const type=ce.settings().find(row=>row.id==='gentipo');
    assert.ok(type.options.some(o=>o.v===type.value));
    assert.doesNotMatch(JSON.stringify(type),/\befg\b|enhanced|nido fg/i);
    assert.ok(type.options.every(o=>['smooth','fsr3','xess','vfg'].includes(o.v)));
  }
});
