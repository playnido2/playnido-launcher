const {app,ipcMain,BrowserWindow}=require('electron'), path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
app.setPath('userData',fs.mkdtempSync(path.join(require('os').tmpdir(),'pn-qc-')));
app.whenReady().then(async()=>{
 const w=new BrowserWindow({width:1280,height:720,show:false,frame:false,transparent:true,backgroundColor:'#00000000',webPreferences:{backgroundThrottling:false,preload:path.resolve('qcpre.js'),sandbox:true,contextIsolation:true}});
 const wc=w.webContents;
 wc.on('console-message',(e)=>{if(e.level==='error')console.log(e.message)});
 ipcMain.on('i18nDict',e=>e.returnValue={lang:'es',dict:{}});
 let ack;
 ipcMain.handle('qc',(_,cmd,arg)=>{if(cmd==='mounted'){ w.setOpacity(0);w.showInactive();return true } if(cmd==='painted')ack(arg);return null});
 await w.loadFile(path.resolve('renderer/qc.html'));
 for(let seq=1;seq<=6;seq++){
   const ce=seq!==4;
   const ready=new Promise(r=>ack=r);
   const started=Date.now();
   wc.send('qc:show',{ce,ceMode:ce?'cap':null,card:ce?'ce':null,from:'other',games:[],seq});
   assert.equal(await Promise.race([ready,new Promise(r=>setTimeout(()=>r('timeout'),2500))]),seq);
   const result=await wc.executeJavaScript("({title:document.querySelector('#label').textContent,visible:document.body.classList.contains('show'),panel:document.querySelector('#panel').childElementCount})");
   assert.ok(result.visible && result.panel>0 && w.getOpacity()===0);
   console.log(seq, Date.now()-started,result);
   wc.send('qc:hide');w.hide();
 }
 app.quit()
}).catch(e=>{console.error(e);app.exit(1)})
