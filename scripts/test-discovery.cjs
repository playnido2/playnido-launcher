
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const read=name=>fs.readFileSync(require.resolve('../renderer/'+name),'utf8');
const app=read('app.js');
const {article,read:restore,latest}=require('../renderer/bulletin');
const news=require('../lib/news');

test('la cronología no duplica enlaces de portada ni variantes de un titular',()=>{
  const entry=(id,src,title,when)=>article({title,src,link:`https://example.org/${id}`,when},'world');
  const a=entry('news?ref=2&utm_source=feed','Revista A','El museo de los medios abre una nueva sala',50);
  const recent=entry('news?ref=2#intro','Canal B','Vuelven las visitas al museo',200);
  const b=entry('otros','Canal C','Vuelven las visitas al museo',100);
  const alt=entry('other','Canal B','EL MUSEO de los medios abre una NUEVA sala.',10);
  const c=entry('last','Noticias','Un titular para la mañana de hoy',0);
  assert.equal(a.url,recent.url);
  assert.deepEqual(latest([[a,alt],[recent,c]]).map(x=>x.src),['Canal B','Canal B','Noticias']);
  assert.deepEqual(latest([[a,c],[alt]]).map(x=>x.src),['Revista A','Noticias']);
  assert.equal(b.url,'https://example.org/otros');
  assert.equal(latest([null,undefined,[recent]])[0].link,recent.link);
});
test('la biblioteca local acepta artículos válidos y tolera datos incompletos',()=>{
  const row={link:'https://example.org/a',title:'Titular',category:'games',img:'x',when:'fecha'};
  assert.deepEqual(restore('{',['games']),[]);
  const saved=restore(JSON.stringify([row,row,null,{...row,link:''},{...row,category:'unlisted',link:'https://example.org/b'}]),['games']);
  assert.equal(saved.length,1);
  assert.equal(saved[0].img,'');
  assert.equal(saved[0].when,0);
  assert.equal(saved[0].src,'example.org');
  assert.equal(article({title:'Noticia',link:'file:///ejemplo'},'games'),null);
});
test('una actualización de RSS comparte solicitudes y conserva las noticias si se corta la red',async t=>{
  let num=0,mode='ok',now=Date.now();
  t.mock.method(Date,'now',()=>now);
  t.mock.method(global,'fetch',async()=>{
    const index=++num;
    if(mode==='offline')throw Error('offline');
    const xml='<rss><channel><item><title>Portada '+index+'</title><link>https://example.org/'+index+'</link></item></channel></rss>';
    return {ok:true,headers:new Headers(),arrayBuffer:async()=>Buffer.from(xml)};
  });
  const count=news.sources('games','es','ES').src.length;
  const [a,b]=await Promise.all([news.list('games','es','ES'),news.list('games','es','ES',true)]);
  assert.equal(a.length,count);assert.equal(num,count);assert.deepEqual(a,b);
  now+=31000;
  await news.list('games','es','ES');assert.equal(num,count);
  const changed=await news.list('games','es','ES',true);
  assert.notDeepEqual(a,changed);
  now+=31000;mode='offline';
  assert.deepEqual(await news.list('games','es','ES',true),changed);
});
test('precio, claves, juegos gratuitos, orden alfabético y descuentos respetan la selección',()=>{
  const ctx={prefs:{},sec:'ofertas',i18n:{loc:()=>'es'},priceSum:x=>x};
  const source=app.slice(app.indexOf('const SHOP_SORTS ='),app.indexOf('function enterSection('));
  vm.runInNewContext(source,ctx);
  const items=[{id:'a',title:'Bruma'},{id:'b',title:'Norte 10',off:{eur:0}},{id:'c',title:'Alba',off:{eur:36,disc:30},key:{eur:12,disc:70}},{id:'d',title:'Norte 2',off:{eur:14,disc:40}}];
  const order=sort=>{ctx.prefs.sSort=sort;return ctx.sSorted(items).map(x=>x.id).join('')};
  assert.equal(order('low'),'bcda');
  items[0].off={eur:3,disc:80};
  assert.equal(order('low'),'bcda');
  vm.runInNewContext('priceRank.clear()',ctx);
  assert.equal(order('low'),'bacd');
  assert.equal(order('sale'),'acdb');
  assert.equal(order('az'),'cadb');
  assert.equal(order('store'),'abcd');
});
test('una búsqueda atrasada conserva la consulta más reciente y su selección',async()=>{
  let resolve;
  const ctx={api:{storeSearch:q=>q==='uno'?new Promise(r=>resolve=r):Promise.resolve({items:[{id:'22'}]})},
    lastKey:{},shopGen:0,tab:'tienda',sec:'',searchTerm:'',priceRank:new Map(),shop:{},searchStatus:null,
    secKey:()=>ctx.sec+':'+ctx.searchTerm,render(){},shopLearn:async()=>{},shopFill(){}};
  vm.runInNewContext(app.slice(app.indexOf('async function runSearch('),app.indexOf('function searchIntro(')),ctx);
  const first=ctx.runSearch('uno');
  await ctx.runSearch('dos');
  resolve({items:[{id:'1'}]});await first;
  assert.equal(ctx.lastKey.tienda,'s:22');
  assert.equal(ctx.searchTerm,'dos');
  assert.equal(ctx.shop['buscar:uno'],undefined);
});
test('las poses se guardan en el último campo disponible y se leen retratos anteriores',()=>{
  const ctx={window:{}};
  vm.runInNewContext(read('avatar.js'),ctx);
  const av=ctx.window.PNAV,old=av.encode(av.DEF).split('.').slice(0,40).join('.');
  assert.equal(av.decode(old).pose,0);
  assert.equal(av.F.length,40);
  assert.equal(av.portraits.length,16);
  for(const [,o] of av.portraits) for(let pose=0;pose<5;pose++){
    const id=av.encode({...o,pose});
    assert.ok(av.valid(id));assert.equal(av.decode(id).pose,pose);
    const markup=av.svg(id);
    assert.doesNotMatch(markup,/NaN|undefined|Infinity/);
    const ids=new Set(Array.from(markup.matchAll(/ id="(\w+)"/g),m=>m[1]));
    for(const [,ref] of markup.matchAll(/url\(#(\w+)\)/g)) assert.ok(ids.has(ref),ref);
  }
});

