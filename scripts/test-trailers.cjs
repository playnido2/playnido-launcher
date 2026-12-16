'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const test = require('node:test');
const trailers = require('../lib/trailers');
const { parseDash, mediaUrl } = require('../lib/trailer-media');

const host = 'https://video.akamai.steamstatic.com/store_trailers/';
const xbox = 'https://cdn.trailers.xboxservices.com/trailers/video.mpd';
const ps = 'https://vulcan.dl.playstation.net/video/';
const manifest = '<MPD mediaPresentationDuration="PT6.1S"><Period>' +
  '<AdaptationSet mimeType="video/mp4" codecs="avc1.4d4028">' +
  '<SegmentTemplate timescale="100" duration="300" initialization="$RepresentationID$/init.mp4" media="$RepresentationID$/$Number%05d$.m4s"/>' +
  '<Representation id="low" height="720"/><Representation id="high" height="1080"/>' +
  '<Representation id="ultra" height="2160"/></AdaptationSet></Period></MPD>';

function network(t, handler) {
  const calls = [];
  t.mock.method(global, 'fetch', async url => {
    calls.push(url);
    const v = await handler(url);
    if (!v) return new Response(null, {status:404});
    return new Response(typeof v === 'string' ? v : JSON.stringify(v));
  });
  return calls;
}

test('DASH de Steam, duración fija, 1080p y pista de reserva', () => {
  const r = parseDash(manifest, host+'video.mpd');
  assert.equal(r.video.init, host+'high/init.mp4');
  assert.equal(r.video.segs.length, 3);
  assert.equal(r.video.segs[2], host+'high/00003.m4s');
  assert.equal(r.backup.height, 720);
  assert.equal(r.audio, null);
});

test('DASH con SegmentTimeline, BaseURL y selección de idioma', () => {
  const r = parseDash('<MPD><Period duration="PT7S"><BaseURL>hd/</BaseURL>' +
    '<AdaptationSet contentType="video"><Representation id="v" codecs="avc1.4d4028" height="720">' +
    '<SegmentTemplate timescale="10" initialization="v.mp4" media="$Time$.m4s">' +
    '<SegmentTimeline><S t="30" d="20" r="-1"/><S t="70" d="30"/></SegmentTimeline>' +
    '</SegmentTemplate></Representation></AdaptationSet>' +
    '<AdaptationSet mimeType="audio/mp4" codecs="mp4a.40.2">' +
    '<SegmentTemplate duration="3" initialization="$RepresentationID$.mp4" media="a$Number$"/>' +
    '<Representation id="en" lang="en" bandwidth="300"/><Representation id="es" lang="es-ES" bandwidth="128"/>' +
    '</AdaptationSet></Period></MPD>',xbox);
  assert.deepEqual(r.video.segs, [30,50,70].map(n => new URL('hd/'+n+'.m4s',xbox).href));
  assert.equal(r.audio.init,new URL('hd/es.mp4',xbox).href);
});

test('rechaza dominios ajenos, contenido protegido y duraciones rotas', async () => {
  assert.equal(mediaUrl('https://steamstatic.com.invalid/file.mp4'), null);
  assert.equal(mediaUrl('https://video.akamai.steamstatic.com:7000/path'), null);
  assert.equal(parseDash(manifest.replace('duration="300"', 'duration="0"'), host), null);
  assert.equal(parseDash(manifest.replace('<SegmentTemplate','<ContentProtection/><SegmentTemplate'),host),null);
  assert.equal(parseDash(manifest.replace('media="','media="//example.com/'),host),null);
  await assert.rejects(trailers.seg('file:///etc/test'));
});

test('una ficha con un manifiesto roto puede reproducir otro vídeo y saltar URLs fallidas', async t => {
  const calls = network(t, url => {
    if (url.includes('appdetails')) return { 1192:{ data:{ movies:[
      {dash_h264:host+'404.mpd'}, {dash_h264:host+'ok.mpd'}, {webm:{max:host+'ok.webm'}}
    ] } } };
    if (url.endsWith('ok.mpd')) return manifest;
  });
  const a = await Promise.all([trailers.info({id:1192}),trailers.info({id:'1192'})]);
  assert.equal(calls.filter(u => u.includes('appdetails')).length,1);
  assert.equal(calls.filter(u => u.endsWith('ok.mpd')).length,1);
  assert.equal(a[0].video.height,1080);
  assert.equal((await trailers.info({id:1192,skip:[a[0].manifest]})).src,host+'ok.webm');
});

test('si falta movies, recupera el vídeo del AppID correcto en el catálogo de Steam', async t => {
  network(t,url => {
    if (url.includes('appdetails')) return {1193:{data:{name:'Prueba'}}};
    if (url.includes('GetItems')) return {response:{store_items:[{appid:1193,trailers:{highlights:[
      {adaptive_trailers:[{encoding:'dash_h264',cdn_path:'1194/incorrecto.mpd'}]},
      {adaptive_trailers:[{encoding:'dash_h264',cdn_path:'1193/correcto.mpd'}]}
    ]}}]}};
    if (url.endsWith('.mpd')) return manifest;
  });
  assert.equal((await trailers.info({id:1193})).manifest,host+'1193/correcto.mpd');
});

test('la saga, el año y el AppID distinguen entregas y versiones', async t => {
  network(t,url => {
    if (url.includes('storesearch')) return {items:[
      {id:582,name:'DemoGame III'}, {id:583,name:'DemoGame II'},
      {id:584,name:'DemoGame II (2005)'}, {id:585,name:'DemoGame II Soundtrack'}
    ]};
    if (url.includes('appids=583')) return {583:{data:{release_date:{date:'2023'}}}};
  });
  assert.equal(await trailers.findId('DemoGame 2',2019),'584');
  assert.equal(await trailers.findId('DemoGame 2: Gold Edition',2023),'583');
  assert.equal(await trailers.findId('DemoGame 4'),null);
  assert.equal(await trailers.findId("The Witcher 3: Wild Hunt"),'292030');
  assert.equal(await trailers.findId('Crimson Desert',2026),'3321460');
  assert.equal(await trailers.findId('S.T.A.L.K.E.R. 2'),'1643320');
  assert.equal(await trailers.findId('Expedition 33'),'1903340');
});

test('Xbox utiliza el SKU sin seleccionar trailers de otro producto', async t => {
  const product = (ProductId,DASH) => ({ProductId,LocalizedProperties:[{CMSVideos:[{VideoPurpose:'HeroTrailer',DASH}]}]});
  network(t,url => url.includes('/products?') ? {Products:[
    product('XXXXXXXXXXXX',host+'otro.mpd'), product('PPPPPPPPPPPP',xbox)
  ]} : manifest);
  assert.equal((await trailers.info({store:'xbox',sku:'x:PPPPPPPPPPPP'})).manifest,xbox);
});

test('PlayStation sólo reproduce el producto abierto y descarta las recomendaciones', async t => {
  const page = 'https://store.playstation.com/es-es/product/P1234';
  const video = name => ({media:[{type:'VIDEO',role:'PREVIEW',url:ps+name+'.mp4'}]});
  network(t,url => url===page && '<script type="application/json">'+JSON.stringify({cache:{
    'Product:P1235':video('otro'),'Product:P1234':video('mio')
  }})+'</script>');
  assert.equal((await trailers.info({store:'ps',url:page})).src,ps+'mio.mp4');
});

test('el MP4 de Nintendo corresponde a la galería y al NSUID seleccionados', async t => {
  const item = id => ({resourceType:'video', publicId:'/store/software/switch2/'+id+'/Video/'+'a'.repeat(64)});
  network(t,url => {
    if (url.includes('nintendo-europe.com')) return {response:{docs:[
      {title:'Carreras',title_master_s:'Racing',url:'/es-es/Juegos/carreras.html',system_names_txt:['Nintendo Switch 2']}
    ]}};
    if (url.endsWith('racing-switch-2/')) {
      const state = {
        first:{name:'Otro',urlKey:'other-switch-2',nsuid:123,productGallery:[item(123)]},
        game:{name:'Racing',urlKey:'racing-switch-2',nsuid:456,productGallery:[item(123),item(456)]}
      };
      return '<script id="__NEXT_DATA__">'+JSON.stringify({props:{pageProps:{initialApolloState:state}}})+'</script>';
    }
  });
  const info = await trailers.info({title:'Carreras',store:'nintendo'});
  assert.ok(info.src.includes('/switch2/456/Video/'));
});

test('el tráiler del editor tiene prioridad sobre la entrevista más reciente', async t => {
  network(t,url => url.includes('konami.com') &&
    '<a href="https://youtube.com/embed/aaaaaaaaaaa"><img alt="eFootball CONNECT"></a>'+
    '<a href="https://youtube.com/embed/bbbbbbbbbbb"><img alt="eFootball Ver. 6"></a>');
  assert.equal(await trailers.yt({id:1665460,title:'eFootball™'}),'bbbbbbbbbbb');
});

test('Nintendo respeta las secuelas y prueba otro enlace oficial si falla el primero', async t => {
  network(t,url => {
    if (url.includes('nintendo-europe.com')) return {response:{docs:[
      {title:'Prueba 2',url:'/es-es/Juegos/otro.html'},{title:'Prueba 3',url:'/es-es/Juegos/mio.html'}
    ]}};
    if (url.includes('/mio.html')) return '<iframe src="https://youtube.com/embed/aaaaaaaaaaa"></iframe> "video_id":"bbbbbbbbbbb"';
    if (url.includes('/otro.html')) return '"video_id":"ccccccccccc"';
  });
  assert.equal(await trailers.yt({title:'Prueba 3',skip:['aaaaaaaaaaa']}),'bbbbbbbbbbb');
});

// Ejecuta el mismo controlador de la interfaz sin arrancar Electron ni leer
// preferencias del equipo. Las pruebas controlan los eventos del reproductor.
const source = fs.readFileSync(path.resolve(__dirname,'../renderer/app.js'),'utf8');
const player = source.slice(source.indexOf('let trTimer = null'),source.indexOf('// Nombre de la plataforma para los botones:'));
const step = () => new Promise(resolve => setImmediate(resolve));
function renderer(api) {
  function element() {
    const s = new Set();
    return {classList:{add:(...a)=>a.forEach(k=>s.add(k)), remove:(...a)=>a.forEach(k=>s.delete(k)),
      contains:k=>s.has(k),toggle:(k,on)=>on?s.add(k):s.delete(k)}};
  }
  const events={}, body=element(), video=Object.assign(element(),{
    videoWidth:1280, paused:true, play(){this.paused=false;return Promise.resolve();}, pause(){this.paused=true;},
    removeAttribute(k){delete this[k];},load(){}
  });
  const frames=[],toast=[];
  const nodes={bgVid:video,bgImg:Object.assign(element(),{insertBefore:el=>frames.push(el)}),ov:element()};
  const ctx = {
    api:{trailer:async()=>null,ytTrailer:async()=>null,...api},
    MediaSource:{isTypeSupported:()=>false},
    document:{body,hasFocus:()=>true,createElement:()=>Object.assign(element(),{contentWindow:{postMessage(){}},remove(){this.removed=true;}})},
    window:{addEventListener:(k,fn)=>events[k]=fn},
    $:id=>nodes[id],setTimeout,clearTimeout,trSound:false,trCalled:false,sound(){},musicLevel(){},toast:m=>toast.push(m),
    launchingNow:false,running:new Set(),ceInfo:null,tab:'juegos'
  };
  vm.runInNewContext(player,ctx);
  const event=(el,event,info)=>events.message({source:el.contentWindow,origin:'https://www.youtube-nocookie.com',data:JSON.stringify({event,info})});
  return {ctx,video,body,frames,toast,event};
}
test('al cambiar de juego se ignoran respuestas tardías y B cancela la espera', async () => {
  let first;
  const {ctx,video,body} = renderer({trailerInfo:({id})=>id===1 ? new Promise(resolve=>{first=resolve;}) : Promise.resolve({src:'segundo.mp4'})});
  ctx.trailer({id:1,title:'Uno'}); ctx.trViewOn();
  assert.ok(body.classList.contains('trLoading'));
  assert.ok(!body.classList.contains('trview'));
  ctx.trViewOff();
  ctx.trailer({id:2,title:'Dos'}); ctx.trViewOn();
  await step(); first({src:'primero.mp4'}); await step();
  assert.equal(video.src,'segundo.mp4');
  assert.ok(body.classList.contains('trview'));
  video.onended(); await step();
  assert.ok(!body.classList.contains('trview'));
  assert.ok(!video.src);
});

test('salta un códec incompatible y un vídeo que falla, sin quedarse en negro', async () => {
  const {ctx,video,body,toast} = renderer({trailerInfo:async q=>[
    {manifest:'uno.mpd',video:{mime:'video/mp4',codecs:'av01'}},{src:'dos.mp4'},{src:'tres.mp4'}
  ][q.skip.length]});
  ctx.trailer({id:5,title:'Cinco'}); ctx.trViewOn(); await step();
  assert.equal(video.src,'dos.mp4');
  video.onerror(); await step();
  assert.equal(video.src,'tres.mp4');
  video.onerror(); await step();
  assert.ok(!body.classList.contains('trview'));
  assert.ok(!body.classList.contains('trLoading'));
  assert.equal(toast.length,1);
});

test('MediaSource reintenta un fragmento, tolera audio incompatible y libera el vídeo', async () => {
  const calls=[], bytes=[], revoked=[];
  let ms;
  const info = parseDash(manifest,host+'video.mpd');
  info.audio = {mime:'audio/mp4',codecs:'incapaz',init:'no',segs:[]};
  const {ctx,video} = renderer({trailerInfo:async()=>({...info,manifest:'test.mpd'}),trailerSeg:async url=>{
    calls.push(url);
    if (calls.length===1) throw Error('fallo temporal');
    return url;
  }});
  ctx.MediaSource = class {
    static isTypeSupported(s){return s.startsWith('video/mp4');}
    constructor(){this.readyState='open';ms=this;}
    addEventListener(k,f){if(k==='sourceopen')queueMicrotask(f);}
    addSourceBuffer(){return {buffered:{length:0},appendBuffer(b){bytes.push(b);queueMicrotask(this.onupdateend);}};}
    endOfStream(){this.ended=true;}
  };
  ctx.URL = {createObjectURL:()=> 'blob:prueba',revokeObjectURL:u=>revoked.push(u)};
  ctx.trailer({id:42,title:'Video'}); ctx.trViewOn(); await step();
  assert.deepEqual(calls,[info.video.init,info.video.init,...info.video.segs]);
  assert.deepEqual(bytes,[info.video.init,...info.video.segs]);
  assert.ok(ms.ended);
  assert.ok(!ctx.trSound);
  video.onended(); await step();
  assert.deepEqual(revoked,['blob:prueba']);
});

test('conserva el título con AppID, limita YouTube a X y retira el marco fallido', async () => {
  const list=[];
  const {ctx,frames,body,event} = renderer({trailerInfo:async()=>null,ytTrailer:async q=>{
    list.push(q.title);
    return q.skip.length?'bbbbbbbbbbb':'aaaaaaaaaaa';
  }});
  ctx.trailer({id:1665460,title:'eFootball'}); await ctx.trailerFull(true);
  assert.equal(list.length,0);
  ctx.trViewOn(); await step();
  assert.deepEqual(list,['eFootball']);
  event(frames[0],'onError',150); await step();
  assert.equal(frames[0].removed,true);
  assert.match(frames[1].src,/bbbbbbbbbbb/);
  event(frames[1],'onStateChange',0); await step();
  assert.equal(frames[1].removed,true);
  assert.ok(!body.classList.contains('trview'));
});

