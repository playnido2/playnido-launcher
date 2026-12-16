const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const store=require('../lib/storeapi');
const read=f=>fs.readFileSync(require('node:path').join(__dirname,'..',f),'utf8');
const app=read('renderer/app.js');
test('Microsoft and Xbox redeem in the web view without receiving or copying a code',async()=>{
 const src=read('main.js'), calls=[];
 const context={ipcMain:{handle:(k,h)=>context.redeem=h},browser:{open:(w,url)=>calls.push(url)},win:{}};
 const start=src.indexOf('const REDEEM =');
 const end=src.indexOf('\n});',src.indexOf("ipcMain.handle('redeemKey'"))+4;
 vm.runInNewContext(src.slice(start,end),context);
 for(const id of ['ms','xbox']){
   assert.equal(await context.redeem(null,id),true);
   assert.equal(calls.pop(),'https://account.microsoft.com/billing/redeem');
 }
});
test('Store titles on Windows use PC metadata',()=>{
 const ctx={baseTitle:x=>x};
 vm.runInNewContext(app.slice(app.indexOf('const mcPlat ='),app.indexOf('const mcOf ='))+';this.id=mcId;',ctx);
 assert.equal(ctx.id({key:'xbox:example',store:'xbox',title:'Alien Isolation'}),'t:Alien Isolation');
 assert.equal(ctx.id({store:'xbox',title:'Alien Isolation'}),'t:Alien Isolation@xbox');
});
test('Switch presence does not guess the generation or expose hidden games',()=>{
 const {mapFriend}=require('../lib/nsfriends');
 for(const [platform,device] of [[1,'Switch'],['2','Switch 2'],[undefined,'Nintendo Switch / Switch 2']]){
   const f=mapFriend({presence:{platform,state:'ONLINE',game:{name:'Example'}}});
   assert.equal(f.device,device);
   assert.equal(f.state,'playing');
   assert.equal(mapFriend({presence:{platform,state:'OFFLINE',game:{name:'Hidden'}}}).game,null);
 }
});
test('prices coalesce concurrent requests and use the surviving source',async t=>{
 let n=0;
 t.mock.method(global,'fetch',async url=>{
   n++;
   if(url.includes('appdetails')) throw Error('timeout');
   return {ok:true,json:async()=>({response:{store_items:[{appid:12345671,best_purchase_option:{final_price_in_cents:'1249'}},{appid:12345672,is_free:true}]}})};
 });
 const [one,two]=await Promise.all([store.prices(['12345671','12345672']),store.prices(['12345671'])]);
 assert.equal(n,2);
 assert.equal(one['12345671'].price.final,12.49);
 assert.equal(two['12345671'].price.final,12.49);
 assert.equal(one['12345672'].price.final,0);
});
test('a missing store reply can be retried and never becomes a free game',async t=>{
 let empty=true;
 t.mock.method(global,'fetch',async url=>({ok:true,json:async()=>url.includes('appdetails')?{'12345673':{success:true,data:{price_overview:{final:empty?null:1999,currency:'EUR'}}}}:{}}));
 assert.equal((await store.prices(['12345673']))['12345673'].pst,'off');
 empty=false;
 assert.equal((await store.prices(['12345673']))['12345673'].price.final,19.99);
});
test('rail motion is time based, reverses and settles without overshoot',()=>{
 const run=hz=>{
  const r={scrollLeft:0,clientWidth:100,scrollWidth:2000};
  const ctx={verticalRail:()=>false,$:()=>r,window:{matchMedia:()=>({matches:false})},performance:{now:()=>0},requestAnimationFrame:()=>1};
  vm.runInNewContext(app.slice(app.indexOf('let railGoal ='),app.indexOf('function refreshHero()')),ctx);
  const target=offsetLeft=>ctx.railTo({closest:()=>false,offsetLeft,offsetWidth:100});
  target(800);
  for(let i=1;i<=hz/6;i++) ctx.railStep(i*1000/hz);
  const x=r.scrollLeft;
  target(0);
  for(let i=hz/6+1;i<=hz*2;i++) {ctx.railStep(i*1000/hz);assert.ok(r.scrollLeft>=0 && r.scrollLeft<=x);}
  assert.equal(r.scrollLeft,0);
  return x;
 };
 assert.ok(Math.abs(run(60)-run(144))<.01);
});
test('custom avatars preserve legacy styles and new portrait choices',()=>{
 const ctx={window:{}};
 vm.runInNewContext(read('renderer/avatar.js'),ctx);
 const av=ctx.window.PNAV;
 for (let i=0;i<60;i++){
  const o=av.random();
  assert.equal(o.style,3);
  assert.doesNotMatch(av.svg(o),/NaN|undefined/);
  const id=av.encode({...o,style:i%5});
  assert.equal(av.encode(av.decode(id)),id);
 }
});

test('wait for the actual game window when the process appears first',async()=>{
 const src=read('main.js'),i=src.indexOf('function watchLaunch(');
 const actions=[],windows=[];
 let tick;
 const ctx={launching:null, apWins:new Map(),apShown:new Set(),tracker:{running:new Set(['g']),paths:[]},
   setInterval:fn=>{tick=fn},clearInterval(){},padSend(){},apStop(){},send:(k,d)=>actions.push(k),isSteamMain:()=>false,
   LAUNCHER_EXE_RX:/launcher/i,LAUNCHER_OUT_RX:/launcher/i,STEAM_RX:/steam/i,SHELLISH_RX:/explorer/i,
   ww:{list:async()=>windows,fg:async()=>null,front:async hwnd=>actions.push(hwnd)},
   win:{isDestroyed:()=>false,minimize:()=>actions.push('min')},sinbordes:{shown:async()=>{}},logErr(){},dormantOn(){},sleep:()=>new Promise(()=>{})};
 vm.runInNewContext(src.slice(i,src.indexOf('\n}',i)+2),ctx);
 ctx.watchLaunch('g','D:/Games/Example');
 await tick();
 assert.deepEqual(actions,[]);
 windows.push({path:'D:\\Games\\Example\\Launcher.exe',hwnd:'launcher',w:1500,h:900});
 await tick();
 assert.deepEqual(actions,[]);
 windows.push({path:'D:\\Games\\Example\\Game.exe',hwnd:'splash',w:400,h:250},
              {path:'D:\\Games\\Example\\Game.exe',hwnd:'game',w:1280,h:720});
 await tick();
 assert.deepEqual(actions,['launched','game','homeAnim']);
});
test('Store refresh joins simultaneous requests and preserves other platforms',async()=>{
 const src=read('main.js'),i=src.indexOf('let msScan =');
 let calls=0;
 const ctx={games:[{store:'steam',key:'steam:1'},{store:'xbox',key:'xbox:old'}],
   ipcMain:{handle:(_,fn)=>ctx.refresh=fn},app:{getPath:()=>''},
   library:{scanStore:async()=>{calls++;return [{key:'xbox:new',store:'xbox'}]}},
   gameart:{apply(){}},tracker:{setTargets(){}},writeJ(){},artLater(){}};
 vm.runInNewContext(src.slice(i,src.indexOf("ipcMain.handle('scan',",i)),ctx);
 const [one,two]=await Promise.all([ctx.refresh(),ctx.refresh()]);
 assert.equal(calls,1);
 assert.equal(one,two);
 assert.deepEqual(one.map(g=>g.key),['steam:1','xbox:new']);
});
test('an available GetItems response can finish without waiting for appdetails',async t=>{
 let slow=false;
 t.mock.method(global,'fetch',async url=>{
   if(url.includes('appdetails')&&slow) return new Promise(()=>{});
   return {ok:true,json:async()=>url.includes('appdetails')?{'12450001':{success:true,data:{price_overview:{final:1999,currency:'EUR'}}}}:
     {response:{store_items:[{appid:12450002,best_purchase_option:{final_price_in_cents:'2499'}}]}}};
 });
 await store.prices(['12450001']);
 slow=true;
 const r=await store.prices(['12450002'],150);
 assert.equal(r['12450002'].price.final,24.99);
});

test('one local portrait renderer for old ids, presets, and every editor control',()=>{
  const ctx={window:{}};
  vm.runInNewContext(read('renderer/avatar.js'),ctx);
  const av=ctx.window.PNAV;
  const {names,cats}=vm.runInNewContext(app.slice(app.indexOf('const AV_N ='),app.indexOf('let avEd ='))+
    ';({names:AV_N,cats:AV_CATS})',{PNAV:av});
  const all=cats.flatMap(c=>c[3].map(t=>t[0]));
  assert.ok(!all.includes('style'));
  assert.ok(av.portraits.length>=12);
  for(const [field,n] of av.F){
    if(field==='style') continue;
    assert.ok(all.includes(field),field);
    if(n==='c')continue;
    assert.equal(names[field].length,n,field);
    for(let i=0;i<n;++i)assert.doesNotMatch(av.svg({[field]:i}),/undefined|NaN/);
  }
  for(const [,o] of av.portraits){
    const id=av.encode(o);
    assert.ok(av.valid(id));
    assert.equal(av.encode(av.decode(id)),id);
    assert.equal(av.url(o),av.url(id));
    const normalize=s=>s.replace(/a\d+/g,'uid');
    assert.equal(normalize(av.svg({...o,style:0})),normalize(av.svg({...o,style:4})));
  }
});
