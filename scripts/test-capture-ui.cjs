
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
