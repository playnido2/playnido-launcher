// Prueba el flujo real del botón central sin iniciar la consola ni tocar el perfil.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
function section(from, to) {
  const start = source.indexOf(from), end = source.indexOf(to, start + from.length);
  assert.ok(start >= 0 && end > start, from);
  return source.slice(start, end);
}
const tick = () => new Promise(resolve => setImmediate(resolve));
function launcher(fail, slow = false) {
  let dispatch, now = 500000, attempts = 0, last;
  const calls = [], timers = [], bounds = { x: 0, y: 0, width: 1920, height: 1080 };
  class Window extends EventEmitter {
    constructor(opts) {
      super();
      this.isMain = !opts;
      this.mini = !opts;
      this.top = !!opts;
      this.visible = false;
      this.focused = false;
      this.webContents = Object.assign(new EventEmitter(), {
        mainFrame: {}, setWindowOpenHandler() {}, isCrashed: () => false,
        setBackgroundThrottling: b => calls.push(['throttle', b]),
        send: (channel, msg) => {
          const {event, data} = this.isMain ? msg : {event:channel, data:msg};
          calls.push([event, data, this.isMain]);
          if (event !== 'qc:show') return;
          queueMicrotask(async () => {
            if (!this.isMain && fail === 'paint') return this.crash();
            const seq = this.isMain ? msg.seq : undefined;
            if (await dispatch(this.event(), 'mounted', data.seq, seq))
              await dispatch(this.event(), 'painted', data.seq, seq);
          });
        }
      });
      if (opts) { attempts++; last = this; }
    }
    getNativeWindowHandle() { const b=Buffer.alloc(8);b.writeBigUInt64LE(this.isMain?11n:22n);return b; }
    event() { return {sender:this.webContents, senderFrame:this.webContents.mainFrame}; }
    async loadFile() {
      if (fail === 'load') throw Error('loadFile');
      if (fail === 'early') return this.crash();
      this.webContents.emit('did-finish-load');
    }
    crash() { this.webContents.emit('render-process-gone', {}, {reason:'launch-failed', exitCode:63}); }
    getBounds() { return bounds; }
    isDestroyed() { return !!this.dead; }
    isAlwaysOnTop() { return this.top; }
    setAlwaysOnTop(t) { this.top=t; }
    showInactive() { this.visible=true; }
    isVisible() { return this.visible; }
    hide() { this.visible=this.focused=false; }
    destroy() { this.dead=true;this.emit('closed'); }
    isMinimized() { return this.mini; }
    minimize() { this.mini=true;this.focused=false; }
    restore() { this.mini=false;this.visible=true; }
    isFocused() { return this.focused; }
    focus() { this.focused=true; }
    setOpacity() {}
    moveTop() {}
  }
  const win = new Window();
  const env = {
    win, __dirname:root, fs, path, BrowserWindow:Window,
    ipcMain:{handle: (name, fn) => { dispatch=fn; }},
    Date:{now:()=>now}, setTimeout:(f,n)=>{timers.push([f,n]);return f;}, clearTimeout(){},
    sleep:ms=>ms===650 && slow ? Promise.resolve() : new Promise(()=>{}),
    appQuitting:false, gpuGoneAt:0, dormant:true, ceMode:'cap',
    screen:{getPrimaryDisplay:()=>({bounds}),getAllDisplays:()=>[bounds]},
    pageErrLog(){}, perf:{qcOpen:b=>calls.push(['open',b])},
    padSend:s=>calls.push([s]), friendsGet:async()=>({list:[]}), friendsCache:null,
    logErr:e=>calls.push(['error',String(e)]), lockGame:async()=>calls.push(['lock']), unlockGame:()=>calls.push(['unlock']),
    ww:{fg:async()=>({path:'C:\\capture\\ConsoleEnhancerEngine.exe',hwnd:'314'})},
    qcContext:async()=>slow? new Promise(()=>{}) : {ce:true,from:'other',games:[],card:env.card()},
    qcAskCur:null,qcPrevFg:null,qcCard:null
  };
  vm.runInNewContext([
    section('let qcWin = null,','let qcAppNow ='),
    section('let qcKeepUntil =','let qcProfileWrite ='),
    section('function qcClose(back, fast)','async function gameWindow('),
    section("ipcMain.handle('qc',",'\n});')+'\n});',
    'Object.assign(this,{warm:qcWarm,show:qcShow,close:qcClose,card:()=>qcCard,state:()=>({open:qcOpen,inline:!!qcInline,seq:qcSeq})});'
  ].join('\n'),env);
  return {env, calls, win, menu:()=>last, attempts:()=>attempts,
    retry:()=>{now+=61000;fail='';}, dispatch:(...args)=>dispatch(...args)};
}
for (const stage of ['early','load','paint']) {
  test('el menú sobrevive a un fallo de ventana ('+stage+') y recupera la superposición',async()=>{
    const x=launcher(stage);
    x.env.warm();
    await x.env.show();await tick();
    const first=x.env.state();
    assert.ok(first.open && first.inline);
    assert.ok(x.calls.some(([k,v,inline])=>k==='qc:show'&&inline&&v.card==='ce'));
    assert.equal(x.calls.filter(([k])=>k==='back').length,0);
    assert.ok(x.win.focused);
    assert.equal(await x.dispatch(x.win.event(),'close',null,first.seq),true);
    assert.equal(x.calls.filter(([k])=>k==='back').length,1);
    assert.ok(!x.win.top && !x.env.state().open);
    await x.env.show();
    assert.equal(x.attempts(),1);
    assert.equal(await x.dispatch(x.win.event(),'close',null,first.seq),null);
    assert.equal(await x.dispatch(x.menu().event(),'close'),null);
    assert.equal(await x.dispatch({...x.win.event(),senderFrame:{}},'close',null,x.env.state().seq),null);
    assert.equal(x.env.state().open,true);
    x.env.close(true);x.retry();
    await x.env.show();
    assert.ok(!x.env.state().inline && x.menu().isFocused());
    assert.equal(x.attempts(),2);
    assert.equal(await x.dispatch(x.win.event(),'close',null,x.env.state().seq),null);
    assert.equal(await x.dispatch(x.menu().event(),'close'),true);
  });
}
test('si la página cae una vez visible, el mismo toque recupera la ficha y conserva el foco del juego',async()=>{
  const x=launcher();
  x.env.warm(); const old=x.menu();
  await x.env.show();assert.equal(x.attempts(),1);
  old.crash();await tick();
  assert.ok(x.env.state().open && x.env.state().inline && x.win.focused);
  old.emit('closed');assert.ok(x.env.state().open);
  assert.equal(x.calls.filter(([k])=>k==='lock').length,1);
  assert.equal(x.calls.filter(([k])=>k==='back').length,0);
  x.env.close(true);
  assert.equal(x.calls.filter(([k])=>k==='back').length,1);
});
test('la consola conserva la ficha de imagen aunque no respondan los ayudantes de Windows',async()=>{
  const x=launcher('early',true);
  await x.env.show();
  assert.ok(x.calls.some(([k,v])=>k==='qc:show'&&v.ce&&v.card==='ce'&&v.ceMode==='cap'));
});
test('mantener la guía durante la carga cancela la apertura pendiente',async()=>{
  const x=launcher();
  const show=x.env.show();x.env.close(false,true);
  await show;
  assert.ok(!x.env.state().open && !x.calls.some(([k])=>k==='qc:show'));
});
