'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const test = require('node:test');
const read = file=>fs.readFileSync(path.join(__dirname,'..','renderer',file),'utf8');
const env = {window:{}};
vm.runInNewContext(read('avatar.js'),env);
const av = env.window.PNAV;
const legacy = 'pa1.9.217b83.85dac2.f2c7a5.0.0.ff7a90.1.526958.1.1.2.1.0.28.29202b.0.3a2a20.0.e04848.0.222831.b.24334c.f4efe6.0.e9cf6b.2.2.2.1.0.c8453c.0.3.0.0.f2e3b3.0.0';

test('los códigos de 27 a 40 campos conservan los rasgos y parten de la apariencia adulta',()=>{
  assert.equal(av.DEF.age,1);
  assert.equal(av.encode(av.decode(legacy)),legacy);
  for(let fields=27; fields<=40;fields++){
    const code = legacy.split('.').slice(0,fields+1).join('.');
    assert.ok(av.valid(code));
    const o = av.profile(code,'Prueba');
    assert.equal(o.age,1);
    assert.equal(o.hair,40);
    assert.equal(o.eyes,1);
    assert.equal(av.encode(o).split('.').slice(0,fields+1).join('.'),code);
  }
  assert.equal(av.profile(null,'Prueba').age,1);
});

test('la edad comparte el campo de estilo sin cambiar pose, colores ni longitud del perfil pa1',()=>{
  for(let age=0;age<4;age++) for(let style=0;style<5;style++) for(let pose=0;pose<5;pose++) {
    const o={...av.DEF,age,style,pose,beard:4,hairC:'f6ba13',beardC:'543322',hairM:2};
    const code=av.encode(o);
    assert.ok(av.valid(code));
    assert.equal(code.split('.').length,41);
    assert.equal(av.encode(av.decode(code)),code);
    const decoded=av.profile(code,'Prueba');
    for(const k of Object.keys(o))assert.equal(decoded[k],o[k],k);
    assert.equal(av.url(o),av.url(code));
    assert.equal(o.hairC,'f6ba13');
    assert.equal(o.beardC,'543322');
  }
  for(const token of ['5','f','ff','123456']){
    const fields=legacy.split('.');
    fields[35]=token;
    assert.equal(av.decode(fields.join('.')).age,1);
  }
});

test('los cuatro ajustes faciales conservan todos los códigos de edad previos y caben en pa1',()=>{
  for(const [age,digit] of [1,0,2,3].entries()){
    const older=legacy.split('.');
    older[35]=((digit << 4)|3).toString(16);
    const original=older.join('.');
    const parsed=av.decode(original);
    assert.equal(parsed.age,age);
    assert.equal(av.encode(parsed),original);
    for(let i=0;i<256;i++){
      const detail={jaw:i&3,lips:i>>2&3,lids:i>>4&3,gray:i>>6&3};
      const id=av.encode({...parsed,...detail});
      assert.ok(av.valid(id));
      assert.equal(id.split('.').length,41);
      const restored=av.decode(id);
      assert.equal(restored.age,age);
      assert.equal(restored.style,3);
      for(const [k,v] of Object.entries(detail))assert.equal(restored[k],v);
      assert.equal(av.encode({...restored,jaw:0,lips:0,lids:0,gray:0}),original);
    }
  }
});

test('la galería ofrece 16 estructuras de cara y los rasgos se pueden ajustar por separado',()=>{
  assert.equal(av.faceSets.length,16);
  const codes=new Set();
  for(const [name,params] of av.faceSets) {
    for(const k of Object.keys(params))assert.ok(['head','jaw','nose','lips','lids','eyeS','eyeD','eyeY','mouthY'].includes(k),name);
    codes.add(av.encode({...av.DEF,...params}));
  }
  assert.equal(codes.size,av.faceSets.length);
  const compare=spec=>av.svg(spec).replace(/a\d+/g,'uid');
  for(const key of ['jaw','lips','lids','gray']){
    const results=[0,1,2,3].map(n=>compare({...av.DEF,age:2,[key]:n}));
    assert.equal(new Set(results).size,4,key);
  }
  for(const [label,o] of av.portraits) {
    const svg=av.svg({...o,age:3,gray:1});
    assert.ok(svg.includes('#'+o.hairC),label);
  }
});

test('la ilustración usa tintas planas en todas las poses y distingue cada forma de nariz',()=>{
  const normalize=markup=>markup.replace(/a\d+/g,'uid');
  for(let pose=0;pose<5;pose++) {
    const faces=new Set();
    for(let nose=0;nose<7;nose++)faces.add(normalize(av.svg({...av.DEF,pose,nose})));
    assert.equal(faces.size,7);
    for(const [,o] of av.portraits) {
      const svg=av.svg({...o,pose});
      assert.doesNotMatch(svg,/<(?:radialGradient|linearGradient|filter|feGaussianBlur)\b/);
      const ids=new Set(Array.from(svg.matchAll(/ id="(\w+)"/g),m=>m[1]));
      for(const [,ref] of svg.matchAll(/(?:url\(#|href="#)(\w+)/g))assert.ok(ids.has(ref),ref);
    }
  }
});

test('cada edad cambia la forma del rostro incluso sin pelo ni barba y todos los recursos SVG se resuelven',()=>{
  for(let head=0; head<7; head++) {
    const shapes=new Set();
    for(let age=0; age<4;age++){
      const svg=av.svg({...av.DEF,head,age,hair:0,beard:0});
      shapes.add(svg.match(/<clipPath id="ha\d+"><path d="([^"]+)"/)[1]);
    }
    assert.equal(shapes.size,4);
  }
  for(let age=0; age<4;age++) for(let hair=0;hair<46;hair++) {
    const o={...av.portraits[hair%16][1],age,hair,head:hair%7,hat:hair%18,earS:hair%4,beard:hair%8,eyes:hair%14,eyeY:hair%5,
      jaw:hair%4,lips:(age+hair)%4,lids:(hair>>1)%4,gray:(hair>>2)%4,mouth:hair%14,nose:hair%7,mouthY:4-hair%5};
    const svg=av.svg(o);
    assert.doesNotMatch(svg,/NaN|undefined|Infinity/);
    const ids=new Set(Array.from(svg.matchAll(/ id="(\w+)"/g),m=>m[1]));
    for(const [,ref] of svg.matchAll(/(?:url\(#|href="#)(\w+)/g))assert.ok(ids.has(ref),ref);
  }
});

test('el editor personaliza un solo avatar y conserva el perfil activo y los datos anteriores',async()=>{
  const src=read('app.js'), start=src.indexOf('const AV_N ='), end=src.indexOf('function pnHero(',start);
  assert.ok(start>0 && end>start);
  let profile=av.encode({...av.decode(legacy),style:2,age:1,pose:1,hat:2});
  const previous=JSON.stringify([legacy]), store=new Map([['avatar.shelf',previous]]);
  const writes=[], storageCalls=[];
  const ctx=vm.createContext({
    PNAV:av,i18n:{t:s=>s},esc:s=>s,pnSt:{name:'Prueba',avatar:profile},
    api:{pnAvatar:async code=>{writes.push(code);profile=code;return {};},pnState:async()=>({name:'Prueba',avatar:profile})},
    localProfileKey:k=>k,localStorage:{
      getItem:k=>{storageCalls.push(k);return store.get(k);},
      setItem:(k,v)=>{storageCalls.push(k);store.set(k,v);},
      removeItem:k=>{storageCalls.push(k);store.delete(k);}
    },
    document:{activeElement:null},overlay(){},closeOv(){},sound(){},toast(){},render(){},pnLoad:async()=>{}
  });
  const api=vm.runInContext(src.slice(start,end)+'\navRender=()=>{}; ({avOpen,avAct,avPad,avPanel,current:()=>avEd})',ctx);
  api.avOpen();
  const current=api.current();
  assert.equal(av.encode(current.o),profile);
  assert.equal(current.cat,'looks');
  assert.ok(!('saved' in current) && !('shelf' in current));
  assert.doesNotMatch(src.slice(start,end),/avRestore|avPin|avCollection|Mis diseños|avBadge/);
  for(const key of ['outfits','features','faces','papers']){
    const html=api.avPanel();
    assert.equal((html.match(/data-act="avLook\|/g)||[]).length,key==='faces'?9:16);
    assert.doesNotMatch(html,/avNm/);
    const labels=Array.from(html.matchAll(/aria-label="([^"]+)"/g),m=>m[1]);
    assert.equal(labels.length,key==='faces'?9:16);
    if(key==='features'){
      for(const [name] of av.portraits)assert.ok(!html.includes('aria-label="'+name+'"'));
      assert.ok(labels.every(label=>label.includes('Mandíbula') && label.includes('Nariz')));
      assert.equal(new Set(labels).size,16);
    }
    api.avPad(k=>k===7);
  }
  api.avPad(k=>k===5);
  assert.equal(current.cat,'edad');
  const pane=api.avPanel();
  assert.equal((pane.match(/data-act="avSet\|age\|/g)||[]).length,4);
  for(let age=0;age<4;age++)assert.ok(pane.includes(av.url({...current.o,age})),String(age));
  assert.equal(current.o.age,1);
  api.avAct('avSet','age','3');
  api.avPad(k=>k===3);
  assert.equal(current.o.age,1);
  api.avAct('avRedo');
  api.avAct('avSet','gray','2');
  const before={...current.o};
  api.avAct('avLook','features','3');
  for(const k of ['age','skin','hair','mouth','pose','top','gray'])assert.equal(current.o[k],before[k],k);
  for(const [k,v] of Object.entries(av.faceSets[3][1]))assert.equal(current.o[k],v,k);
  for(const [key,value] of [['jaw',3],['lids',2],['lips',1]])api.avAct('avSet',key,String(value));
  api.avAct('avLook','outfits','2');
  const edited=av.encode(current.o);
  assert.equal(writes.length,0);
  api.avAct('avRnd');
  assert.equal(current.o.age,3);
  assert.equal(current.o.gray,2);
  api.avPad(k=>k===3);
  assert.equal(av.encode(current.o),edited);
  await api.avPad(k=>k===9);
  assert.deepEqual(writes,[edited]);
  assert.equal(av.decode(profile).age,3);
  api.avOpen();
  assert.equal(api.current().o.age,3);
  assert.equal(av.encode(api.current().o),profile);
  assert.equal(av.decode(profile).style,2);
  assert.deepEqual(storageCalls,[]);
  assert.equal(store.get('avatar.shelf'),previous);
  for(const [k,v] of Object.entries({jaw:3,lids:2,lips:1,gray:2}))assert.equal(api.current().o[k],v,k);
});
