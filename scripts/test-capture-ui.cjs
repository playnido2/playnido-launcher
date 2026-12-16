
'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const tick = () => new Promise(resolve => setImmediate(resolve));
function quickCapture(call) {
  const window = {qc:{call:(_,data)=>call(data)}};
  vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, '../renderer/qc-captura.js'), 'utf8'), {window});
  return window.QCAP;
}
function state(pairs=[],res='ok') {
  const row = (id,vals,txts,orig) => {
    const value = pairs.find(([k])=>k===id)?.[1];
    return {id,nombre:id,vals,txts,activa:true,sel:value == null ? orig : vals.indexOf(value),orig,seccion:'Imagen'};
  };
  return {e:{res,fuente:'cap',puede:'si',juego:'PS5: <Juego>',filas:[
    row('efglat',['0','1'],['Calidad','Latencia baja'],0),
    row('rtref',['0','1','2','3'],['No','Auto','Suaves','Intensos'],1)
  ]}};
}
test('quick menu previews FG and RT together and passes options in native order', async()=>{
  let applied;
  const capture = quickCapture(({op,pares})=>{
    if (op==='set') applied=pares;
    return state(pares,op==='probar'?'probado':'ok');
  });
  await capture.load();
  assert.match(capture.body(),/&lt;Juego&gt;/);
  for(const id of ['rtref','efglat','rtref']) {
    capture.act('capF',id,'1');
    await tick();
  }
  assert.match(capture.body(),/Intensos/);
  assert.match(capture.body(),/Latencia baja/);
  capture.act('capApply');
  await tick();
  assert.deepEqual(JSON.parse(JSON.stringify(applied)),[['efglat','1'],['rtref','3']]);
  assert.match(capture.body(),/Hecho/);
});
test('failed previews restore selection and a timeout cannot confirm an old command',async()=>{
  let failing=true;
  const capture = quickCapture(({op,pares})=>{
    if(op==='probar'&&failing) throw Error('Señal perdida');
    return op==='set'?{e:null}:state(pares);
  });
  await capture.load();
  capture.act('capF','efglat',1);await tick();
  assert.match(capture.body(),/Señal perdida/);
  assert.doesNotMatch(capture.body(),/capApply|Latencia baja/);
  failing=false;
  capture.act('capF','efglat',1);await tick();
  capture.act('capApply');await tick();
  assert.doesNotMatch(capture.body(),/Hecho/);
  assert.match(capture.body(),/no ha contestado/);
  capture.act('capUndo');await tick();
  assert.doesNotMatch(capture.body(),/capApply/);
});
test('a late preview cannot overwrite the next visit to the console',async()=>{
  let complete;
  const capture=quickCapture(({op,pares})=>op==='probar'
    ? new Promise(resolve=>{complete=()=>resolve(state(pares,'probado'));})
    : state());
  await capture.load();
  capture.act('capF','rtref',1);
  await capture.load();
  complete();await tick();
  assert.doesNotMatch(capture.body(),/capApply|Suaves/);
});

test('FPS hint survives a preview, disappears with the next view and escapes errors', async()=>{
  const capture=quickCapture(({pares})=>state(pares,'probado'));
  await capture.load({target:120,fps:106});
  assert.match(capture.body(),/106 de 120 FPS/);
  capture.act('capF','efglat',1);await tick();
  assert.match(capture.body(),/volver a medir/);
  await capture.load();
  assert.doesNotMatch(capture.body(),/106 de 120 FPS/);
  await capture.load({error:'<error>',retry:[['efglat','1']]});
  assert.match(capture.body(),/&lt;error&gt;/);
  assert.match(capture.body(),/capApply/);
  capture.notice({target:60,fps:0});
  assert.match(capture.body(),/No se alcanzan los 60 FPS/);
  assert.doesNotMatch(capture.body(),/0 de 60/);
});

test('Apply releases focus before the command, queues a rapid reopen and restores failed changes', async()=>{
  const src=fs.readFileSync(path.resolve(__dirname,'../main.js'),'utf8');
  const log=[];
  let release, result='ok',next=0;
  const env = {
    qcSeq:0,ceGen:44,qcOpen:true,ceMode:'cap',
    qcClose:(back,fast)=>{assert.ok(back&&fast);env.qcOpen=false;env.qcSeq++;log.push('close');},
    qcWin:{isDestroyed:()=>false,hide:()=>log.push('hide')},
    qcShow:(card,notice)=>{log.push([card,notice]);return Promise.resolve();},
    ceRunning:async()=>true,logErr:err=>{throw err;},
    ce:{
      orden:pairs=>{log.push(pairs.length?'set':'read');return ++next;},
      espera:async n=>{if(n===1)await new Promise(r=>release=r);return {n,res:result};},
      globales:()=>[]
    }
  };
  vm.runInNewContext(src.slice(src.indexOf('let qcProfileWrite ='),src.indexOf('function qcClose(')),env);
  const input={op:'set',pares:[['rt','n']]};
  const applying=env.qcCap(input);
  const refresh=env.qcCap({op:'estado'});
  await tick();
  assert.deepEqual(log,['close','hide','set']);
  release();
  await Promise.all([applying,refresh]);
  assert.deepEqual(log,['close','hide','set','read']);
  env.qcOpen=true;result='no: señal perdida';
  await env.qcCap(input);
  assert.equal(log.at(-1)[0],'ce');
  assert.equal(log.at(-1)[1].error,'señal perdida');
  assert.deepEqual(log.at(-1)[1].retry,input.pares);
});
