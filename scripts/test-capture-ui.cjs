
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
    ceProc:null,pre:null,ceRunning:async()=>true,logErr:err=>{throw err;},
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
  assert.equal((await refresh).e.res,'aplicando');
  release();
  await applying;
  await env.qcCap({op:'estado'});
  assert.deepEqual(log,['close','hide','set','read']);
  env.qcOpen=true;result='no: señal perdida';
  await env.qcCap(input);
  assert.equal(log.at(-1)[0],'ce');
  assert.equal(log.at(-1)[1].error,'señal perdida');
  assert.deepEqual(log.at(-1)[1].retry,input.pares);
});

test('un cambio de modo no descarta el tipo de FG ni envía antes el multiplicador',async()=>{
  let wrote;
  const capture=quickCapture(({op,pares=[]})=>{
    if(op==='set') wrote=JSON.parse(JSON.stringify(pares));
    const selected=Object.fromEntries(pares);
    const row=(id,vals)=>({id,nombre:id,vals,txts:vals,activa:true,
      sel:vals.indexOf(selected[id]||vals[0]),orig:0,seccion:'Imagen'});
    const tipo=row('tipo',['vfg','efg']);
    if(selected.modo)tipo.orig=tipo.sel; // motor anterior que recalculaba el origen
    return {e:{res:op==='probar'?'probado':'ok',puede:'si',filas:[
      row('efgmul',['2','3']),tipo,row('fg',['0','1']),row('modo',['60','30'])]}};
  });
  await capture.load();
  for(const id of ['modo','fg','tipo','efgmul']){
    capture.act('capF',id,1); await tick();
  }
  capture.act('capApply');await tick();
  assert.deepEqual(wrote,[['modo','30'],['fg','1'],['tipo','efg'],['efgmul','3']]);
});
test('el menú espera la imagen y permite reintentar un valor ya guardado',async()=>{
  let value='aplicando', requests=0;
  const capture=quickCapture(({op,pares})=>{
    requests++;
    const s=state(pares,op==='probar'?'probado':value);
    const row=s.e.filas[0];
    row.sel=row.orig=1;
    return s;
  });
  await capture.load();
  assert.match(capture.body(),/Comprobando los ajustes/);
  capture.act('capF','efglat',1);await tick();
  assert.equal(requests,1);
  value='ok';await capture.vivo();
  assert.doesNotMatch(capture.body(),/Comprobando los ajustes/);
  await capture.load({error:'Sin confirmar',retry:[['efglat','1']]});
  assert.match(capture.body(),/capApply/);
  capture.act('capApply');await tick();
  assert.match(capture.body(),/Hecho/);
});
test('el acuse inicial y otros números de orden nunca confirman el perfil',async()=>{
  const src=fs.readFileSync(path.resolve(__dirname,'../lib/ce.js'),'utf8');
  let ms=0,seen=0;
  const env={Date:{now:()=>ms},setTimeout:f=>{ms+=500;f();},
    estadoLee:()=>ms<500?{n:39,res:'ok'}:{n:40,res:ms<7500?'aplicando':'ok'}};
  vm.runInNewContext(src.slice(src.indexOf('async function espera(n,'),src.indexOf('const PIDE =')),env);
  assert.equal((await env.espera(40,6000,()=>seen++)).res,'ok');
  assert.equal(seen,1);
  assert.equal(ms,7500);
  env.estadoLee=()=>({n:40,res:'aplicando'});
  assert.equal(await env.espera(40,6000),null);
  ms=0;
  assert.equal(await env.espera(40,6000,undefined,()=>ms<500),null);
  assert.equal(ms,500);
});
test('el estado no pisa la orden pendiente al reabrir el menú y una vista previa termina antes de aplicar',async()=>{
  const src=fs.readFileSync(path.resolve(__dirname,'../main.js'),'utf8');
  let n=0,finish,confirm;
  const env={qcSeq:5,ceGen:10,qcOpen:false,ceMode:'cap',ceProc:null,pre:null,ceRunning:async()=>true,logErr:e=>{throw e;},
    ce:{orden:()=>++n,globales:()=>[],espera:async(id,ms,callback)=>{
      if(id===1)await new Promise(r=>finish=r);
      if(id===2){callback({n:2,res:'aplicando'}); await new Promise(r=>confirm=r);}
      return {n:id,res:'ok'};
    }}};
  vm.runInNewContext(src.slice(src.indexOf('let qcProfileWrite ='),src.indexOf('function qcClose(')),env);
  const a=env.qcCap({op:'probar',pares:[['tipo','efg']]});
  const b=env.qcCap({op:'set',pares:[['tipo','efg']]});
  await tick();assert.equal(n,1);
  finish();await a;await tick();
  assert.equal(n,2);
  assert.equal((await env.qcCap({op:'estado'})).e.res,'aplicando');
  assert.equal(n,2);
  confirm();assert.equal((await b).e.res,'ok');
  assert.equal((await env.qcCap({op:'estado'})).e.n,3);
});

test('un fallo después de reabrir permite reintentar solo en el mismo juego',async()=>{
  const src=fs.readFileSync(path.resolve(__dirname,'../main.js'),'utf8');
  let n=0, finish, juego='Juego A';
  const env={qcSeq:5,ceGen:10,qcOpen:false,ceMode:'cap',ceProc:null,pre:null,ceRunning:async()=>true,logErr:e=>{throw e;},
    ce:{orden:()=>++n,globales:()=>[],espera:async(id,ms,callback)=>{
      if(ms===6000){
        callback({n:id,res:'aplicando',juego});
        await new Promise(r=>finish=r);
        return {n:id,res:'no: sin imagen',juego};
      }
      return {n:id,res:'ok',juego};
    }}};
  vm.runInNewContext(src.slice(src.indexOf('let qcProfileWrite ='),src.indexOf('function qcClose(')),env);
  for(const cambio of [false,true]) {
    env.qcOpen=false;
    const set=env.qcCap({op:'set',pares:[['tipo','efg']]});
    await tick(); env.qcSeq++;env.qcOpen=true;
    assert.equal((await env.qcCap({op:'estado'})).e.res,'aplicando');
    finish();await set;
    if(cambio) juego='Juego B';
    const result=await env.qcCap({op:'estado'});
    if (cambio) assert.equal(result.restore,undefined);
    else {
      assert.equal(result.restore.error,'sin imagen');
      assert.deepEqual(result.restore.retry,[['tipo','efg']]);
    }
    assert.equal((await env.qcCap({op:'estado'})).restore,undefined);
  }
});

test('la recuperación del estado conserva el aviso y el valor que falló',async()=>{
  let turn=0;
  const capture=quickCapture(({op,pares})=>{
    if(++turn===1) return state([], 'aplicando');
    if(op==='estado') return {...state([],'ok'),restore:{error:'No se confirmó',retry:[['efglat','1']]}};
    return state(pares,'probado');
  });
  await capture.load();
  await capture.vivo();
  assert.match(capture.body(),/No se confirmó/);
  assert.match(capture.body(),/capApply/);
  assert.equal(turn,3);
});

test('la cabecera de la capturadora distingue el perfil de VFG de la selección de Nido FG pendiente', async()=>{
  const q = quickCapture(({pares=[]})=>{
    const preview=pares.some(([k,v])=>k==='tipo'&&v==='efg');
    const r=state(pares,preview?'probado':'ok');
    r.e.filas.push(
      {id:'fg',vals:['1','0'],sel:0,orig:0},
      {id:'tipo',activa:true,vals:['vfg','efg'],txts:['NVIDIA VFG','Nido FG (experimental)'],sel:preview?1:0,orig:0},
      {id:preview?'efgmul':'fsrmul',vals:[preview?'3':'2'],sel:0,orig:0});
    return r;
  });
  await q.load();
  assert.match(q.body(),/Perfil<\/span> <b>NVIDIA VFG ×2/);
  q.act('capF','tipo',1);await tick();
  assert.match(q.body(),/Al aplicar<\/span> <b>Nido FG ×3 · Calidad/);
});

test('un perfil en ejecución no abre procesos auxiliares por cada ajuste', async()=>{
  const text=fs.readFileSync(path.resolve(__dirname,'../main.js'),'utf8');
  const env={ceMode:'cap',ceProc:{pid:101},pre:null,pidAlive:pid=>pid===101,ceRunning:()=>false};
  vm.runInNewContext(text.slice(text.indexOf('function qcCeRunning()'),text.indexOf('let qcProfilePending =')),env);
  assert.equal(await env.qcCeRunning(),true);
  env.ceProc=null;env.pre={pid:101,shown:true};
  assert.equal(await env.qcCeRunning(),true);
  env.pre.shown=false;
  assert.equal(await env.qcCeRunning(),false);
  env.pre={pid:102,shown:true};
  assert.equal(await env.qcCeRunning(),false);
});
