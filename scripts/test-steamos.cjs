'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawnSync}=require('node:child_process');
const bash=process.platform==='win32'?path.join(process.env.ProgramFiles,'Git','bin','bash.exe'):'/bin/bash';
test('Proton profiles preserve game arguments, custom graphics options and exit status',{skip:!fs.existsSync(bash)},t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'playnido-deck-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  fs.copyFileSync(path.join(__dirname,'playnido-steamos.sh'),path.join(dir,'playnido.sh'));
  const run=(args,env={})=>spawnSync(bash,['playnido.sh',...args],{cwd:dir,windowsHide:true,encoding:'utf8',
    env:{...process.env,XDG_CONFIG_HOME:'./config',DXVK_CONFIG:'dxgi.syncInterval = 0',PLAYNIDO_FPS:'',...env}});
  assert.equal(run(['--set','40','60']).status,0);
  assert.equal(run(['--set','12','9999']).status,2);
  for(const [power,override,n] of [['battery','',40],['ac','',60],['battery','45',45],['ac','; exit 0',60]]) {
    const r=run(['bash','-c','echo "$VKD3D_FRAME_RATE|$DXVK_FRAME_RATE|$1|$DXVK_CONFIG"; exit 7','game','a b & c'],{PLAYNIDO_POWER:power,PLAYNIDO_FPS:override});
    assert.equal(r.status,7,r.stderr);
    assert.equal(r.stdout.trim(),n+'|'+n+'|a b & c|dxgi.syncInterval = 0; dxgi.maxFrameRate = '+n+'; d3d9.maxFrameRate = '+n+'; dxvk.maxFrameRate = '+n);
  }
});
