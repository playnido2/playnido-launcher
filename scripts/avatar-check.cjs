const {app,BrowserWindow}=require('electron'),fs=require('fs'),path=require('path')
const root=process.cwd(),read=x=>fs.readFileSync(path.join(root,'renderer',x),'utf8')
app.disableHardwareAcceleration();app.setPath('userData',fs.mkdtempSync(path.join(require('os').tmpdir(),'pn-view-')))
app.whenReady().then(async()=>{
const w=new BrowserWindow({width:1280,height:720,webPreferences:{offscreen:true},useContentSize:true,show:false})
const src=read('app.js'),js=src.slice(src.indexOf('const AV_N ='),src.indexOf('const pnHead ='))
await w.loadFile(path.join(root,'scripts','avatar-check.html'))
const run=s=>w.webContents.executeJavaScript(s)
await run(read('icons.js')+';'+read('avatar.js'))
await run("var $=id=>document.getElementById(id),pnSt={name:'Alex',avatar:PNAV.encode({...PNAV.DEF,hair:22,style:3})},I=k=>ICONS[k],esc=s=>s,overlay=()=>{},sound=()=>{};"+src.split('\n').find(x=>x.startsWith('const btn ='))+'\n'+js+';window.act=avAct;window.ed=()=>avEd;avOpen();void 0')
for(const tab of ['looks','outfits','cara']){
if(tab==='outfits')await run("act('avSub','1')");if(tab==='cara')await run("act('avCat','cara');act('avSub','1')")
await run('Promise.all(Array.from(document.images).map(i=>i.decode())).then(()=>document.fonts.ready).then(()=>true)')
await new Promise(r=>setTimeout(r,350))
fs.writeFileSync(path.join(root,process.env.PN_PREVIEW || 'scripts',tab+'.png'),(await w.webContents.capturePage()).resize({width:820}).toPNG())
}
console.log(await run(`(()=>{act('avMix','skin','0:-5');let h=ed().o.skin;act('avUndo');if(h===ed().o.skin)throw Error('undo');act('avRedo');if(h!==ed().o.skin)throw Error('redo');act('avCat','looks');for(let [n,k] of ['outfits','faces','papers'].entries()){act('avSub',String(n+1));for(let i=0;i<9;i++){act('avLook',k,String(i));if(!PNAV.valid(PNAV.encode(ed().o))||!document.querySelector('.avLooks .on'))throw Error(k)}}return 'OK'})()`))
app.quit()
}).catch(e=>{console.error(e);app.exit(1)})

