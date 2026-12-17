// Playnido Capture es opcional. Se usa una instancia local separada del
// lanzador de consolas, conectada exclusivamente a la ventana del juego.
const fs = require('fs');
const path = require('path');
const {spawn} = require('child_process');
const {DIR, BUNDLED} = require('./capinstall');
const file = f => { try {return fs.statSync(f).isFile() && fs.statSync(f).size>0;} catch {return false;} };
function engine(roots=[DIR,path.dirname(BUNDLED)]) {
  for (const dir of roots) {
    const exe=path.join(dir,'engine','ConsoleEnhancerEngine.exe');
    if (file(exe) && file(path.join(dir,'engine','CeFsrFg.dll')) &&
        ['loader','upscaler','framegeneration'].every(k=>file(path.join(dir,'fsr','amd_fidelityfx_'+k+'_dx12.dll'))))
      return {dir,exe};
  }
  return null;
}
function profile(screen,target,allowFG) {
  // El motor tiene cadencias de entrada fijas. No anunciar un objetivo
  // que la pantalla o el modo de captura no puedan mostrar.
  const ceiling=Math.min(screen.hz+1,target);
  const input=ceiling>=120 ? 60 : 30;
  if (ceiling<60 || screen.w<960 || screen.h<540) return null;
  const maxH=Math.min(1080,Math.floor(screen.h*.75));
  const h=Math.max(540,maxH & ~1), w=2*Math.round(h*screen.w/screen.h/2);
  if (w>4096 || w<640) return null;
  return {w,h,input:allowFG ? input : 60,fg:allowFG,output:allowFG ? input*2 : 60};
}
function args(e,p,hwnd,logDir) {
  if (!/^[1-9]\d{0,18}$/.test(String(hwnd))) throw Error('Ventana no válida');
  const size=p.w+'x'+p.h;
  return ['fuente=ventana','ventana=hwnd:'+hwnd,'ventana_tam='+size,'capture='+size,
    'fps=60/1','mode='+p.input,'format=rgb24','dedupe=1','topmost=1','power=0',
    'streamline=0','upscaler=fsr4','sharp=0.50','fg='+(p.fg?1:0),'fg_tipo=fsr3',
    'aa=1','adapta=0','entrada=0','nosig_hold_ms=4000','black_secs=15',
    'ipc=pn-ventana-'+process.pid+'-'+Date.now(),'datos='+logDir,
    'dlls_sr='+path.join(e.dir,'xess')+';'+path.join(e.dir,'fsr')];
}
function matches(win,exes) {
  if (!win || win.min || win.w<640 || win.h<360 || !win.pid || !win.path ||
      !/^[1-9]\d{0,18}$/.test(String(win.hwnd))) return false;
  const name=path.basename(win.path);
  return !/launcher|crash|helper|anticheat|report|setup|playnido|browser|installer|updater/i.test(name) &&
    exes.some(x=>path.resolve(x).toLowerCase()===path.resolve(win.path).toLowerCase());
}
function status(text,p) {
  const started=/Fuente ventana: imagen \d+x\d+/i.test(text);
  const fg=/FSR 3 FG: cadena y generaci.n .*listas|Generaci.n \(FSR 3 FG\)/i.test(text);
  const sizes=text.match(/Escalador: .*?(\d+)x(\d+) -> (\d+)x(\d+)/i);
  const scale=!!sizes && +sizes[3]>+sizes[1] && +sizes[4]>+sizes[2];
  if (!started) return null;
  return {code:'imagen',fg:!!p.fg && fg,scale};
}
function watch({host,exes,plan,dir,report,alive},options={}) {
  const e=options.engine || engine(), launch=options.spawn || spawn;
  let child=null, timer=null, closed=false, tries=0, last='', stable=0, hwnd, pid, ready=false;
  const stop = reason => {
    if (closed) return;
    closed=true;
    clearTimeout(timer);
    if (child && child.exitCode==null) {try {child.kill();} catch {}}
    if (reason) report({code:reason});
    else if (!ready) report({code:'fin'});
  };
  async function tick() {
    if (closed) return;
    if (!alive()) return stop();
    if (!e || !host || host.busy()) return stop('ocupado');
    const win=await host.fg();
    if (closed || !alive()) return stop();
    if (!child) {
      if (++tries>150) return stop('sinVentana');
      if (!matches(win,exes)) { stable=0; last=''; return; }
      const id=[win.hwnd,win.pid,win.w,win.h].join('|');
      stable=id===last ? stable+1 : 1;
      last=id;
      if (stable<4) return;
      hwnd=String(win.hwnd); pid=win.pid;
      const root=path.join(dir,'logs','fps-ventana');
      fs.mkdirSync(root,{recursive:true});
      const logDir=fs.mkdtempSync(path.join(root,'sesion-'));
      // Sólo se lee el archivo de esta sesión. El motor lo crea al arrancar.
      const logfile=path.join(logDir,'engine.log');
      child=launch(e.exe,args(e,plan,hwnd,logDir),{cwd:path.dirname(e.exe),windowsHide:true,stdio:'ignore'});
      child.once('error',()=>stop('motor'));
      child.once('exit',()=>{
        stop(ready ? null : 'motor');
        // El resultado resumido ya queda en el historial del juego.
        fs.promises.unlink(logfile).then(()=>fs.promises.rmdir(logDir)).catch(()=>{});
      });
      tries=0;
      child.logfile=logfile;
      report({code:'iniciando'});
      return;
    }
    if (win?.pid === child.pid) {
      if (!await host.valid(hwnd,pid,exes) || closed || ++tries>40) return stop('sinVentana');
      await host.front(hwnd);
    } else if (win?.pid!==pid || String(win.hwnd)!==hwnd || !matches(win,exes)) return stop(ready ? null : 'sinVentana');
    if (!ready) {
      if (++tries>40) return stop('motor');
      let text='';
      try { text=await fs.promises.readFile(child.logfile,'utf8'); } catch {return;}
      if (closed) return;
      const result=status(text,plan);
      if (result) {ready=true; report(result);}
    }
  }
  async function loop() {
    try {await tick();} catch {stop('motor');}
    if (!closed) {timer=setTimeout(loop,800); timer.unref?.();}
  }
  if (!options.manual) loop();
  return {stop,tick};
}
module.exports={engine,profile,watch,matches,_t:{args,status}};
