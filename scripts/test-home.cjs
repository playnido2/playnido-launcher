
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const read=f=>fs.readFileSync(path.resolve(__dirname,'..',f),'utf8');
const app=read('renderer/app.js');
function code(from,to){
 const start=app.indexOf(from),end=app.indexOf(to,start+from.length);
 assert.ok(start>=0&&end>start,'missing '+from);
 return app.slice(start,end);
}
test('each settings entry is visible exactly once and has a tab for direct navigation',()=>{
 const ctx=vm.createContext({lastKey:{}});
 const keys=vm.runInContext(code('const SETTING_TABS=','let progressView=')+';SETTING_TABS.flatMap(t=>t[3])',ctx);
 const entries=Array.from(code('const panels={','return settingTab()[3]').matchAll(/tile\('(\w+)'/g),m=>m[1]);
 assert.deepEqual([...keys].sort(),entries.sort());
 assert.equal(keys.length,new Set(keys).size);
 for(const key of keys){
  ctx.lastKey.ajustes=key;
  assert.ok(vm.runInContext('settingTab()[3].includes(lastKey.ajustes)',ctx),key);
 }
});
test('console filters handle a game with multiple platforms and sort by last played',()=>{
 const games=[{title:'One',last:1,plats:{ps5:11,xbox:5}},{title:'Two',last:2,plats:{ps4:4}},{title:'Three',last:3,plats:{switch:1}}];
 const ctx=vm.createContext({consoleGames:()=>games,I:k=>k,B:k=>k,conOn:()=>true,conGrp:p=>p.startsWith('ps')?'ps':p,
  CON_GROUPS:[['ps','PS'],['xbox','Xbox'],['switch','Switch']]});
 vm.runInContext(code("let consoleView='links';","function consoleIcon("),ctx);
 const select=k=>vm.runInContext(`consoleView='${k}';consoleEntries().map(e=>e.title).join(',')`,ctx);
 assert.equal(select('ps'),'Two,One');assert.equal(select('xbox'),'One');
 assert.equal(select('switch'),'Three');assert.equal(select('all'),'Three,Two,One');
 assert.equal(games[0].title,'One');
 games.length=0;assert.equal(select('ps'),'');
 assert.equal(vm.runInContext('consoleView',ctx),'links');
});
test('progress view never treats missing totals as 100% and preserves play time order',()=>{
 const games=[{last:1,a:[{cur:0,total:0}]},{last:7,a:[{cur:1,total:2},{cur:3,total:3}]},{last:3,a:[]}];
 const ctx=vm.createContext({achFor:e=>e.a,unified:()=>games});
 vm.runInContext(code('function allAchievements(','function platformPic(')+code('function progressItems(','let libraryGrid='),ctx);
 const select=k=>vm.runInContext(`progressView='${k}';progressItems().map(e=>e.last).join(',')`,ctx);
 assert.equal(select('complete'),'7');assert.equal(select('recent'),'7,3,1');assert.equal(select('time'),'1,7,3');
});

test('platform details use console time and date even for a game played on PC',()=>{
 const ctx=vm.createContext({conOn:k=>k!=='switch',conGrp:k=>k.startsWith('ps')?'ps':k,
  entry:{plats:{pc:500,ps4:4,ps5:11,xbox:42,switch:61},last:999,lastByPlatform:{pc:999,ps4:20,ps5:51,xbox:9,switch:675}}});
 vm.runInContext(code('function consoleRecord(','function activeConsoleGame('),ctx);
 const choose=filter=>JSON.parse(vm.runInContext(`JSON.stringify(consoleRecord(entry,'${filter}'))`,ctx));
 const all=choose('all');
 assert.equal(all.cp,'ps5');
 assert.equal(all.total,57);
 assert.equal(all.last,51);
 assert.deepEqual(choose('ps').plats,{ps5:11,ps4:4});
 assert.equal(choose('xbox').cp,'xbox');
 assert.equal(choose('xbox').last,9);
 assert.equal(choose('xbox').total,42);
 assert.equal(ctx.entry.plats.pc,500);
});
test('almost complete picks the closest set, handles unknown totals and never rounds up to full completion',()=>{
 const ctx=vm.createContext({achFor:g=>g.sets,unified:()=>ctx.list,progressView:'near',list:[
  {k:'A',sets:[{cur:1,total:20},{cur:8,total:10}]},
  {k:'B',sets:[{cur:0,total:0}]},{k:'C',sets:[{cur:1,total:1}]},
  {k:'D',sets:[{cur:199,total:200}]},{k:'E',sets:[{cur:'9',total:'10'}]},
  {k:'F',sets:[{cur:0,total:4}]},{k:'G',sets:[{cur:1,total:6}]}
 ]});
 vm.runInContext(code('function progressSeries(','function artThumb(')+code('function progressItems(','let libraryGrid='),ctx);
 assert.equal(vm.runInContext("progressItems().map(g=>g.k).join('')",ctx),'DEAG');
 assert.equal(vm.runInContext('earnedPercent({cur:299,total:300})',ctx),99);
 assert.equal(vm.runInContext("earnedPercent({cur:'9',total:'10'})",ctx),90);
 assert.equal(vm.runInContext('earnedPercent({cur:0,total:0})',ctx),0);
 assert.equal(vm.runInContext('earnedPercent({cur:3,total:3})',ctx),100);
});
test('progress totals combine multiple systems once per game with and without recorded hours',()=>{
 const ctx=vm.createContext({achievements:()=>[{cur:22},{cur:3}],allAchievements:g=>g.done});
 vm.runInContext(code('function progressData(','const totalsByPlatform='),ctx);
 const totals=vm.runInContext('progressData([{plats:{pc:11,ps5:17},done:true},{plats:{pc:9,xbox:null}},{plats:{pc:null}}])',ctx);
 assert.deepEqual(JSON.parse(JSON.stringify(totals)),{rows:[['pc',20],['ps5',17]],time:37,played:3,completed:1,earned:25});
});
test('opening an app keeps its original cover until the matching handoff, even on focus changes',()=>{
 const element={classList:{contains:()=>true,remove:()=>{}},querySelector:()=>({})};
 let hook,done=0;
 const ctx=vm.createContext({appPending:{entered:true},launchingNow:null,$:()=>element,api:{on:(k,f)=>{hook=f}},
   clearTimeout:()=>{},setTimeout:()=>1,trKill:()=>{},musicLevel:()=>{},launchDone:()=>{done++;ctx.launchingNow=null}});
 vm.runInContext(code('function appFinish(id)',"window.addEventListener('blur',()=>{if(!appPending")+code("api.on('appCover',","api.on('ceOff',"),ctx);
 hook({kicker:'Abriendo…'});
 assert.equal(ctx.appPending.covered,true);
 assert.equal(ctx.launchingNow,'_vfg');
 vm.runInContext('appFinish({})',ctx);
 assert.equal(ctx.appPending.covered,true);
 hook(null);
 assert.equal(ctx.appPending,null);
 assert.equal(done,1);
 hook(null);
 assert.equal(done,1);
});
test('grid movement keeps columns, handles the last short row and returns to the selected cover',()=>{
 const rows=Array.from({length:10},(_,i)=>({offsetTop:Math.floor(i/4)*100,closest:k=>k==='#rail',focus(){ctx.focus=i;}}));
 for(const [i,tile] of rows.entries()){tile.nextElementSibling=rows[i+1];tile.previousElementSibling=rows[i-1];}
 const header={closest:k=>k==='#sub',focus(){ctx.focus=-1}};
 const rail={lastElementChild:rows[9],querySelector:()=>rows[1]};
 const ctx=vm.createContext({inDetail:()=>false,verticalRail:()=>true,tab:'juegos',sound:()=>{},bump:()=>{},trEnded:null,
   $:k=>k==='rail'?rail:{querySelector:()=>header},getComputedStyle:()=>({gridTemplateColumns:'100px 100px 100px 100px'})});
 vm.runInContext(code('function sectionMove(','let railLast ='),ctx);
 for(const [start,dir,expected] of [[1,'d',5],[6,'d',9],[5,'u',1],[0,'u',-1],[-1,'d',1],[3,'r',4],[4,'l',3]]){
  assert.equal(ctx.sectionMove(rows[start]||header,dir),true);
  assert.equal(ctx.focus,expected);
 }
});
test('avatar editing starts with outfits and keeps saved profile codes usable with hats',()=>{
 const ctx={window:{}};
 vm.runInNewContext(read('renderer/avatar.js'),ctx);
 const av=ctx.window.PNAV;
 const cats=vm.runInNewContext(code('const AV_N =','let avEd =')+';AV_CATS',{PNAV:av});
 assert.equal(cats[0][3][0][0],'outfits');
 assert.doesNotMatch(code('const AV_N =','function avPad('),/retrato|portraits/i);
 for(const hat of [1,2,9,10,11,12,15,16])for(const hair of [0,6,25,32,40,41,42,45]){
  const spec={...av.DEF,hair,hat},id=av.encode(spec),markup=av.svg(id);
  assert.equal(av.encode(av.decode(id)),id);
  assert.equal(markup.match(/clip-path="url\(#under/g)?.length,2);
  assert.doesNotMatch(markup,/NaN|undefined|Infinity/);
 }
});

function rankingContext() {
 const ctx=vm.createContext({prefs:{gSort:'mc'},baseTitle:t=>t,conGrp:p=>p});
 vm.runInContext(code('function gSort(f)', 'const gameItems = memo')+
   code('const gameTitles =','function mcAsk(')+'\nthis.put=mcPut;',ctx);
 return ctx;
}
test('Metacritic ranks the highest visible score first even in online and co-op filters',()=>{
 const ctx=rankingContext();
 const games=['Norte 10','Norte 2','Sur','Este','Oeste','Alba'].map((title,i)=>({
   title,key:'steam:'+i,coreOnline:i%3,coreCoop:2-i%3,last:i
 }));
 ctx.put({0:90,1:90,2:66,3:100,4:null,5:0});
 for(const filter of ['all','cat:online','cat:coop','st:steam','inst']){
  assert.deepEqual(games.slice().sort(ctx.gSort(filter)).map(g=>g.title),
    ['Este','Norte 2','Norte 10','Sur','Alba','Oeste']);
 }
 ctx.prefs.gSort='recent';
 assert.equal(games.slice().sort(ctx.gSort('cat:coop'))[0].title,'Este');
});
test('a late score replaces the old rank and respects the game platform',()=>{
 const ctx=rankingContext();
 const pc={title:'Bruma',key:'steam:22'},ps={title:'Bruma',key:'cg:b',e:{plats:{ps5:true}}};
 const list=[pc,ps],by=ctx.gSort('all');
 ctx.put({22:92,'t:Bruma@ps5':75});
 assert.equal(list.sort(by)[0],pc);
 ctx.put({'t:Bruma@ps5':96});
 assert.equal(list.sort(by)[0],ps);
 ctx.put({'t:Bruma@ps5':101});
 assert.equal(list.sort(by)[0],pc);
});

test('late ratings reorder the visible library in place without moving unrelated cards',()=>{
 const ctx=rankingContext(), moves=[], pending=[];
 const games=[95,80,62,null].map((score,i)=>({key:'steam:'+i,title:'Game '+i,score}));
 const children=games.map(g=>({
  dataset:{k:g.key},
  badge:{textContent:'Metacritic '+(g.score??'—'),set outerHTML(s){this.textContent=s.replace(/<[^>]+>/g,'');}},
  querySelector(){return this.badge;},
  get nextElementSibling(){return children[children.indexOf(this)+1]||null;}
 }));
 const list={children,contains:()=>false,moveBefore(el,next){
  moves.push(el.dataset.k);
  children.splice(children.indexOf(el),1);
  children.splice(next ? children.indexOf(next) : children.length,0,el);
 }};
 Object.assign(ctx,{document:{activeElement:null,querySelectorAll:()=>[]},deskLib:()=>false,tab:'juegos',
  gameItems:()=>games,$:()=>list,railLast:{},lastInputAt:1,mcCls:()=>'',setTimeout:f=>pending.push(f)});
 vm.runInContext('const mcLabel=g=>mcOf(g)??"—";'+code('let mcReT =',"api.on('mcReady'"),ctx);
 ctx.put({0:95,1:80,2:62,3:null});
 ctx.put({3:99});ctx.mcRe();
 ctx.put({1:57});ctx.mcRe();
 assert.equal(pending.length,1);
 pending.shift()();
 assert.deepEqual(children.map(t=>t.dataset.k),['steam:3','steam:0','steam:2','steam:1']);
 assert.deepEqual(moves.sort(),['steam:1','steam:3']);
 assert.equal(children[0].badge.textContent,'Metacritic 99');
 ctx.prefs.gSort='recent';ctx.put({3:1});ctx.mcRe();pending.shift()();
 assert.equal(children[0].dataset.k,'steam:3');
 assert.equal(children[0].badge.textContent,'Metacritic 1');
});
test('the first score batch can select the leader until the user moves or launches a game',()=>{
 const ctx=rankingContext();
 const first={dataset:{k:'a'}},list={firstElementChild:first};
 Object.assign(ctx,{lastInputAt:0,launchingNow:false,document:{activeElement:first,body:{}},deskLib:()=>false});
 vm.runInContext(code('let mcReT =','function mcRe()'),ctx);
 ctx.mcAutoStart(true);
 assert.ok(ctx.mcFollowFirst(list));
 ctx.launchingNow=true;
 assert.equal(ctx.mcFollowFirst(list),false);
 ctx.launchingNow=false;ctx.lastInputAt++;
 assert.equal(ctx.mcFollowFirst(list),false);
 ctx.deskLib=()=>true;ctx.dSel='a';ctx.document.activeElement=ctx.document.body;
 ctx.mcAutoStart(true);
 assert.ok(ctx.mcFollowFirst(list));
 ctx.dSel='b';
 assert.equal(ctx.mcFollowFirst(list),false);
});
test('all enabled console tabs have an icon and stay in the bumper navigation order',()=>{
 const ctx=vm.createContext({desk:()=>false,conOK:()=>true});
 const tabs=vm.runInContext(code('const TABS =','const SECS =')+app.match(/const tabList = [^;]*;/)[0]+'tabList()',ctx);
 const icons=vm.runInNewContext(read('renderer/icons.js')+';window.ICONS',{window:{}});
 assert.deepEqual(Array.from(tabs,([k])=>k),
   ['juegos','consola','tienda','amigos','horas','apps','noticias','cuentas','ajustes','energia']);
 for(const [k,label,icon] of tabs)assert.ok(label&&icons[icon],k);
 ctx.conOK=()=>false;
 assert.equal(vm.runInContext("tabList().some(([k])=>k==='consola')",ctx),false);
 ctx.desk=()=>true;
 assert.equal(vm.runInContext("tabList().some(([k])=>k==='energia')",ctx),false);
});
test('all ten locales have the library, progress and console tabs and no retired avatar headings',()=>{
 const files=fs.readdirSync(path.resolve(__dirname,'../renderer/i18n')).filter(p=>p.endsWith('.json'));
 assert.ok(files.length>=10);
 for(const f of files){
  const dict=JSON.parse(read('renderer/i18n/'+f));
  for(const key of ['Mi biblioteca','Vista de cuadrícula','Más jugados','Conexiones','Mis juegos','Dispositivos','Conectadas'])assert.ok(dict[key],`${key} (${f})`);
  assert.ok(!dict['Tu retrato']&&!dict['Retratos']);
 }
});
