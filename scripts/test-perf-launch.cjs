'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
function start(t,vendor,driver,fn) {
  t.mock.timers.enable({apis:['setTimeout']});
  const commands=[],config={},run=[];
  let active=120,child;
  const spawn=()=>{
    const proc=child=new EventEmitter();
    proc.stdout=new EventEmitter();
    proc.stdout.setEncoding=()=>{};
    proc.stdin=new EventEmitter();
    proc.stdin.write=line=>{
      const cmd=line.trim();
      commands.push(cmd);
      const [verb,arg,by]=cmd.split(' ');
      let out;
      if(verb==='getfps') out=[driver].flat().includes(arg)?'curfps '+fn.get(arg)+' '+arg+(arg==='amd'?' saved':''):'curfps -1 -';
      if(verb==='fps') out='limit '+fn.set(+arg,by,cmd)+' '+arg+' '+by;
      if(verb==='caps') out='caps {"lim":"nvidia"}';
      if(out) queueMicrotask(()=>proc.stdout.emit('data',out+'\n'));
      return true;
    };
    return proc;
  };
  t.mock.method(require('node:child_process'),'spawn',spawn);
  delete require.cache[require.resolve('../lib/perf')];
  const perf=require('../lib/perf');
  perf.init({readJ:()=>config,writeJ(){},running:()=>run,log(){},game:()=>({store:'steam'})});
  perf.setAuto(()=>active,null,null,null,()=>vendor);
  return {perf,config,commands,run,child:()=>child,reset:()=>{active=0;run.length=0;return perf.reapply();}};
}
for (const [vendor,driver] of [['amd','amd'],['nvidia','nvidia'],['intel','rtss'],['amd','rtss']]) {
  test('limit verified before start, after driver reset, then restored '+vendor+' via '+driver,async t=>{
    let n=90;
    const f=start(t,vendor,driver,{get:()=>n,set:(v,by)=>{assert.equal(by,driver);n=v;return 'ok';}});
    assert.equal((await f.perf.preLimit('steam:9')).r,'ok');
    assert.equal(f.config.perf.orig,90);
    assert.equal(f.config.perf.origBy,driver);
    assert.equal(n,120);
    assert.ok(f.commands.includes('getfps '+driver));
    assert.ok(f.commands.at(-1)==='getfps '+driver);
    f.run.push('steam:9');
    n=75;
    await f.perf.onRunning();
    assert.equal(n,120);
    await f.reset();
    assert.equal(n,90);
    assert.equal(f.config.perf.orig,undefined);
    assert.ok(f.commands.includes('fps 90 '+driver+(driver==='amd'?' saved':'')));
  });
}
test('successful command with wrong readback is not an applied cap',async t=>{
  let n=60;
  const f=start(t,'amd','amd',{get:()=>n,set:v=>{n=Math.min(v,90);return 'ok';}});
  const r=await f.perf.preLimit('steam:9');
  assert.equal(r.r,'verify');
  assert.equal(r.actual,90);
  assert.equal(r.blockedBy,60);
  assert.equal(n,60);
  assert.equal(f.config.perf.orig,60);
  await f.reset();
  assert.equal(n,60);
});
test('no supported backend never writes',async t=>{
  const f=start(t,'intel','missing',{get:()=>0,set:()=>{throw new Error('must not write');}});
  assert.equal((await f.perf.preLimit('steam:9')).r,'none');
  assert.ok(!f.commands.some(x=>x.startsWith('fps ')));
  assert.equal(f.config.perf,undefined);
});
test('unavailable driver during restore retains original for retry',async t=>{
  let n=75;
  const f=start(t,'amd','amd',{get:()=>n,set:v=>{if(v===75)return 'none';n=v;return 'ok';}});
  assert.equal((await f.perf.preLimit('steam:9')).r,'ok');
  await f.reset();
  assert.equal(f.config.perf.orig,75);
  assert.equal(f.config.perf.origSt,'saved');
});

test('rejected driver first recovers its previous state, then uses the running RTSS',async t=>{
  const n={amd:0,rtss:90}, events=[];
  const f=start(t,'amd',['amd','rtss'],{get:by=>n[by],set:(v,by)=>{
    events.push([by,v]);
    if (by==='amd' && v===120) { n.amd=60;return 'error'; }
    n[by]=v;return 'ok';
  }});
  const result=await f.perf.preLimit('steam:9');
  assert.equal(result.r,'ok');
  assert.equal(result.by,'rtss');
  assert.deepEqual(events,[['amd',120],['amd',0],['rtss',120]]);
  assert.equal(f.config.perf.origBy,'rtss');
  await f.reset();
  assert.deepEqual(n,{amd:0,rtss:90});
});

test('restore reporting success with a mismatched readback can be retried',async t=>{
  let value=0,stuck=true;
  const f=start(t,'nvidia','nvidia',{get:()=>value,set:v=>{if(v||!stuck)value=v;return 'ok';}});
  assert.equal((await f.perf.preLimit('steam:9')).r,'ok');
  assert.equal((await f.reset()).r,'verify');
  assert.equal(f.config.perf.orig,0);
  stuck=false;
  assert.equal((await f.reset()).r,'ok');
  assert.equal(value,0);
  assert.equal(f.config.perf.orig,undefined);
});

test('failed recovery never stacks a second limiter',async t=>{
  const n={amd:0,rtss:90};
  const f=start(t,'amd',['amd','rtss'],{get:by=>n[by],set:(v,by)=>{n[by]=30;return 'error';}});
  const r=await f.perf.preLimit('steam:9');
  assert.equal(r.r,'error');
  assert.equal(n.rtss,90);
  assert.equal(f.config.perf.origBy,'amd');
  assert.ok(!f.commands.includes('getfps rtss'));
});

test('un segundo juego con el mismo objetivo vuelve a verificar el límite',async t=>{
  let value=90;
  const f=start(t,'nvidia','nvidia',{get:()=>value,set:v=>{value=v;return 'ok';}});
  f.run.push('steam:9');
  assert.equal((await f.perf.reapply()).r,'ok');
  assert.equal(value,120);
  value=60;
  f.run[0]='steam:10';
  assert.equal((await f.perf.reapply()).r,'ok');
  assert.equal(value,120);
  await f.reset();
  assert.equal(value,90);
});
for (const why of ['stop','pipe']) test('no dejar el menú esperando al cerrar rendimiento por '+why,async t=>{
  const f=start(t,'nvidia','nvidia',{get:()=>0,set:()=> 'ok'});
  const request=f.perf.permFps();
  if (why==='stop') f.perf.stop();
  else f.child().stdin.emit('error',new Error('EPIPE'));
  assert.equal((await request).r,'error');
  f.perf.stop();
  const n=f.commands.length;
  assert.equal((await f.perf.permFps()).r,'error');
  assert.equal(f.commands.length,n);
});
