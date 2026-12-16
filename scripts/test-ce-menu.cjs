const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

test('La captura acepta peticiones manuales y medidas recientes de un perfil', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pn-menu-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  process.env.CE_PC_DIR = dir;
  const ce = require('../lib/ce');
  fs.mkdirSync(path.join(dir, 'settings'));
  const file = path.join(dir,'settings','playnido_pide.txt');
  let stamp = 1700000000;
  function request(from) {
    fs.writeFileSync(file, 't=1\r\ndesde=' + from + '\r\n');
    fs.utimesSync(file,stamp,stamp++);
    return ce.pide();
  }
  assert.equal(request('Ctrl+O'),false);
  for (const from of ['no se llega a los fps','target fps not reached','boton central',''])
    assert.equal(request(from),false);
  for (const from of ['Ctrl+O','Esc','bandeja','boton GameChat']) {
    assert.equal(request(from),true);
    assert.equal(ce.pide(),false);
  }
  assert.equal(request('perfil-fps 120 90'),false, 'medida caducada');
  stamp = Math.floor(Date.now()/1000);
  for (const reason of ['perfil-fps 120 130','perfil-fps -1 3','perfil-fps 120 120','perfil-fps 0 0','perfil-fps 120 90x'])
    assert.equal(request(reason), false);
  assert.deepEqual(request('perfil-fps 120 106'), {target:120,fps:106});
  assert.equal(ce.pide(),false);
  assert.deepEqual(request('perfil-fps 60 0'), {target:60,fps:0});
});

const vm = require('node:vm');
test('La fila de FPS de versiones anteriores se presenta como Captura', async () => {
  const fila = {id:'modo',nombre:'Modo',txts:['30 fps'],vals:['30'],sel:0};
  const window = {qc:{call:async()=>({e:{fuente:'cap', filas:[fila]}})}};
  vm.runInNewContext(fs.readFileSync(require.resolve('../renderer/qc-captura.js'),'utf8'),{window});
  await window.QCAP.load();
  const html = window.QCAP.body();
  assert.match(html,/>Captura<.*>30 fps</);
  assert.match(html,/capF\|modo\|1/);
});

test('El aviso solo acompaña a enlaces activos de Key4Games', () => {
  const src = fs.readFileSync(require.resolve('../renderer/app.js'),'utf8');
  const functions = ['const keyDelivery =','function keyCard(','function giftCard('].map(start=>{
    const i=src.indexOf(start);
    return src.slice(i,src.indexOf('\n}',i)+2);
  });
  const noop=()=>'';
  const ctx = {B:noop,SHOP_BRAND:{},I:noop,esc:String,offerPrice:noop,igTag:noop,
    giftAsk:noop,k4gAsk:noop,giftKey:String,igG:{steam:{v:{}}},k4gOf:()=>[{a:20,p:18}],
    payPrice:(_,p)=>p,GIFT:{steam:[]},moneyFmt:String};
  vm.runInNewContext(functions.join('\n'),ctx);
  const offer={id:'key4games',name:'Key4Games',act:'buy',eur:18};
  for (const html of [ctx.keyCard([offer],18),ctx.offerRows([offer]),ctx.giftCard('steam')])
    assert.match(html,/9:00 CET/);
  assert.doesNotMatch(ctx.offerRows([{...offer,id:'ig'},{...offer,act:'',gone:true}]),/9:00 CET/);
});

test('PS5 rate survives pairing settings without changing host or codec, sharpness is gone',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pn-video-'));
  const prev=process.env.CE_PC_DIR, key=require.resolve('../lib/ce');
  const old=require.cache[key];
  t.after(()=>{
    fs.rmSync(dir,{recursive:true,force:true});
    if (prev==null) delete process.env.CE_PC_DIR; else process.env.CE_PC_DIR=prev;
    if(old) require.cache[key]=old; else delete require.cache[key];
  });
  process.env.CE_PC_DIR=dir;delete require.cache[key];
  const ce=require('../lib/ce');
  assert.equal((await ce.remoteInfo(null)).ps5.bitrate,30000);
  const file=path.join(dir,'settings','puente','conexion.txt');
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,'# ajustes\r\nhost=192.0.2.1\r\ncuenta=ejemplo\r\nbitrate=12000\r\ncodec=h264\r\nBitRate=18000\r\n');
  assert.equal(ce.setVideoRate(45000),45000);
  const text=fs.readFileSync(file,'utf8');
  assert.equal(text,'# ajustes\r\nhost=192.0.2.1\r\ncuenta=ejemplo\r\ncodec=h264\r\nbitrate=45000\r\n');
  assert.throws(()=>ce.setVideoRate(60000));
  assert.equal((await ce.remoteInfo(null)).ps5.bitrate,45000);
  assert.throws(()=>ce.globalSet('upscale_sharpen','0.5'));
  assert.ok(!ce.globales().some(o=>o.id==='upscale_sharpen'));
});

test('el selector distingue dos entradas iguales y admite decimales, intervalos y RGB32', t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pn-devices-'));
  const prev=process.env.CE_PC_DIR,key=require.resolve('../lib/ce');
  t.after(()=>{
    delete require.cache[key];
    if(prev==null)delete process.env.CE_PC_DIR;else process.env.CE_PC_DIR=prev;
    fs.rmSync(dir,{recursive:true,force:true});
  });
  const d=path.join(dir,'settings');fs.mkdirSync(d);
  const id=v=>require('node:crypto').createHash('sha256').update(v.toUpperCase()).digest('hex');
  process.env.CE_PC_DIR=dir;delete require.cache[key];
  fs.writeFileSync(path.join(d,'consoleenhancer.ini'),'device=HDMI ABC\r\ndevice_path=puerto2\r\nvideo_size=1920x1080\r\npixel_format=bgr0\r\n');
  fs.writeFileSync(path.join(d,'hardware.txt'),[
    '  HDMI ABC [capture card, 90 pts]', '    video_id='+id('puerto1'), '      3840x2160 NV12 60 fps',
    '  HDMI ABC [capture card, 90 pts]', '    video_id='+id('puerto2'), '      1920x1080 RGB32 59.94 fps | 1280x720 MJPEG 120 (59,94-120) fps',
    '      2560x1440 YUY2 120 fps | 3840x2160 P010 60 fps',
  ].join('\r\n'));
  const ce=require('../lib/ce');
  const c=ce.capture();
  assert.deepEqual(c.sizes,['1920x1080','1280x720']);assert.deepEqual(c.pixes,['bgr0']);
  assert.throws(()=>ce.captureSet('size','3840x2160'));
  assert.equal(ce.captureSet('size','1280x720').pix,'mjpeg');
});
