const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const test = require('node:test');
const gc = require('../lib/gamecfg');
const cf = require('../lib/cfgfind');

async function roundtrip(t, name, content, options, expected, profile) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pn-gfx-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, name);
  await fs.writeFile(file, content);
  const detected = await cf.analyze(file);
  const d = profile ? { ...profile, file: async () => file } : gc.find({ title: 'Unknown' }, [], detected);
  assert.ok(d);
  const { vals } = await gc.read(d);
  const { want } = gc.wantOf(d, vals, options);
  assert.deepEqual(want, expected);
  const rec = await gc.apply(d, want, null, path.join(dir, 'backup'));
  assert.ok(rec.changed, rec.error);
  const after = await gc.read(d);
  for (const [key, value] of Object.entries(expected)) assert.equal(after.vals[key], value);
  assert.deepEqual(gc.wantOf(d, after.vals, { ...options, prev: rec }).want, {});
  assert.ok((await gc.restore(d, rec)).ok);
  assert.deepEqual(await fs.readFile(file), Buffer.from(content));
}

for (const [ext, content, key, value] of [
  ['ini', 'ShadowQuality=3\r\n', 'ini|ShadowQuality', '2'],
  ['toml', 'ShadowQuality = 3 # comment\n', 'ini|ShadowQuality', '2'],
  ['properties', 'ObjectQuality=3\n', 'ini|ObjectQuality', '2'],
  ['vcfg', '"setting.gpu_level" "3"\n', 'cfg|"setting.gpu_level"', '2'],
  ['txt', 'GstRender.ShadowQuality 3\n', 'cfg|GstRender.ShadowQuality', '2'],
  ['json', '{"graphics":{"ShadowQuality":1,"ObjectQuality":3},"MusicVolume":4}', 'json|ObjectQuality', '2'],
  ['xml', '<Video><ShadowQuality>High</ShadowQuality></Video>', 'xel|ShadowQuality', 'Medium'],
  ['yaml', 'GraphicsPreset: Ultra\n', 'yml|GraphicsPreset', 'High'],
  ['cfg', 'seta ShadowQuality "3"\n', 'cfg|ShadowQuality', '2'],
  ['lua', 'local options = {\n ShadowQuality = 3,\n}\n', 'lua|ShadowQuality', '2']
]) test(ext, t => roundtrip(t, 'graphics.' + ext, content, { qDrop: 1 }, { [key]: value }));

test('CPU', t => roundtrip(t, 'graphics.ini', 'ShadowQuality=Ultra\nLightingQuality=High\n', { cpuDrop: 1 }, { 'ini|ShadowQuality':'High' }));
test('KCD2', t => roundtrip(t, 'attributes.xml', '<Attributes>\n<Attr name="sys_spec_ObjectDetail" value="2" />\n<Attr name="res_quality" value="3" />\n</Attributes>', { cpuDrop: 1 }, { sys_spec_ObjectDetail:'1', res_quality:'0' }, gc.byId('kcd2')));

test('JSONC, JSON5 and INI preserve menus, comments, quoting and inactive duplicates',async t=>{
  for (const [file,source,syn] of [
    ['graphics.jsonc',`{"Menu":{"MaxFPS":24},"Video":{"MaxFPS":60,/*"MaxFPS":13*/"VSync":true},"Capture":{"VSync":false}}`,'json'],
    ['graphics.json5',`{ Menu: {MaxFPS:30}, Video: {MaxFPS:'60', // MaxFPS: 15
       VSync: true,},Audio:{Volume: 11}}`,'json'],
    ['graphics.ini','[Menu]\r\nMaxFPS=24\r\n[Video]\r\nMaxFPS="60" ; during gameplay\r\nVSync=true\r\n[Capture]\r\nVSync=false\r\n','ini']
  ]) await roundtrip(t,file,source,{T:120,limT:120,vsOff:true},{[syn+'|MaxFPS']:'120',[syn+'|VSync']:'false'});
  for(const text of ['{"Video":{"MaxFPS":60},"Graphics":{"MaxFPS":30}}','{"Menu":{"MaxFPS":60}}','{"Capture":[{"MaxFPS":45}]}','{ // "MaxFPS":60\n "Audio":{"MaxFPS":60} }']) {
    assert.equal(cf.analyzeText(text,'graphics.json').fields.lim,undefined);
  }
});
test('Named config over half a megabyte, with UTF-16 and inline comments',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'pn-user-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const file=path.join(root,'user.settings');
  const source=Buffer.from('\ufeff[Rendering]\r\nLimitFPS="30" ; cap\r\n'+';other=0\r\n'.repeat(32000),'utf16le');
  await fs.writeFile(file,source);
  const detected=await cf.selected(file);
  assert.equal(detected.fields.lim,'ini|LimitFPS');
  const profile=gc.withProfile(gc.byId('witcher3'),file);
  const {vals}=await gc.read(profile);
  const {want}=gc.wantOf(profile,vals,{T:90,limT:90});
  const rec=await gc.apply(profile,want,null,root,null,vals);
  assert.match((await fs.readFile(file)).toString('utf16le'),/LimitFPS="90" ; cap/);
  assert.equal((await gc.restore(profile,rec)).ok,true);
  assert.deepEqual(await fs.readFile(file),source);
});
test('Crimson Desert alternate XML forms retain single quotes, disabled values and comments',async t=>{
  const d=gc.byId('cdesert');
  await roundtrip(t,'user_engine_option_save.xml',
    `<EngineOptionSave _selectPreset='Maximum'><!-- <EnumSelectQualityLevel Name='_modelQualityLevelSelect' _select='Low'/> -->
     <EngineOptionGraphics Name='_graphicsOption' Template='/OS_M_Windows::Default.engineoptiongraphics'>
     <EnumSelectQualityLevel Name='_modelQualityLevelSelect' _select='Maximum'/>
     <OptionBool Name='_enableFrameGeneration' _localStr='NVIDIA DLSS Frame Generation'/>
     </EngineOptionGraphics></EngineOptionSave>`,{qDrop:1,fg:true,fgName:'dlssg',fgOn:true},
    {_selectPreset:'Custom',_modelQualityLevelSelect:'Cinematic',_graphicsOption:'/OS_M_Windows::Custom.engineoptiongraphics',_enableFrameGeneration:'True'},d);
});
test('ambiguous and unrelated values', () => {
  for (const text of ['ShadowQuality=3\nShadowQuality=2','AudioQuality=High\nTextureQuality=3','ShadowQuality=999']) assert.equal(cf.analyzeText(text, 'graphics.ini').fields.ql, undefined);
});

test('discover small quality file before unrelated configuration', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'pn-find-'));
  cf._t.setRoots([root]);
  t.after(() => { cf._t.setRoots(null); return fs.rm(root, { recursive: true, force: true }); });
  const title = 'Example Racer', dir = path.join(root, title);
  await fs.mkdir(dir);
  const file = path.join(dir,'graphics.ini');
  await fs.writeFile(file, 'ShadowQuality=3\nObjectQuality=2\n');
  await fs.writeFile(path.join(dir,'settings.ini'), 'Width=1920\nHeight=1080\nVSync=1\nGamma=1\nBrightness=2\n');
  const r = await cf.locate({ title }, { reg:false, pcgw:false });
  assert.equal(r.best?.file, file);
  assert.equal(r.best.fields.ql.keys.length, 2);
});

test('render scale can be adjusted without changing the display mode', t =>
  roundtrip(t, 'graphics.ini', 'ResolutionScale=100\nShadowQuality=3\nVSync=1\n', {resPct:85}, {'ini|ResolutionScale':'85'}));

test('Witcher 3 DX11 and DX12, redirected Documents and restoration', async t => {
  const d=gc.find({title:'The Witcher 3: Wild Hunt',store:'gog'},[]);
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'pn-docs-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const folder=path.join(root,'The Witcher 3');
  await fs.mkdir(folder);
  for(const name of ['user.settings','dx12user.settings']){
    await fs.writeFile(path.join(folder,name),'[Rendering]');
    assert.equal(await gc.witcherSettings([root]),path.join(folder,name));
    await fs.utimes(path.join(folder,name),new Date(1000),new Date(1000));
    await roundtrip(t,name,'[Rendering]\r\nMaxSpotShadowSize=512\r\nHairWorksLevel=2\r\n[Rendering/SpeedTree]\r\nGrassDistanceScale=1.0\r\n[Engine]\r\nLimitFPS=60\r\n',{T:120,limT:120,qDrop:1},{MaxSpotShadowSize:'256',HairWorksLevel:'1',GrassDistanceScale:'0.75',LimitFPS:'120'},d);
  }
});
test('Crimson Desert inherited quality, XML selection and template roundtrip', async t=>{
  const d=gc.find({title:'Crimson Desert Enhanced'},[]);
  await roundtrip(t,'user_engine_option_save.xml',
    '<EngineOptionGraphics Name="_graphicsOption" Template="/OS_M_Windows::High.engineoptiongraphics">\n<EnumSelectQualityLevel Name="_shadowQualityLevelSelect"/>\n<EnumSelectQualityLevel Name="_lightingQualityLevelSelect" _select="High"/>\n<EnumSelectResolutionScale Name="_upscaleResolution" _select="AA"/>\n</EngineOptionGraphics>',
    {qDrop:1,mode:'q'},{_shadowQualityLevelSelect:'Medium',_lightingQualityLevelSelect:'Medium',_graphicsOption:'/OS_M_Windows::Custom.engineoptiongraphics',_upscaleResolution:'67%'},d);
});
test('GPU effects can rise while CPU distance falls',()=>{
  const {want}=gc.wantOf({engine:'ue',q:{keys:['ViewDistanceQuality','EffectsQuality'],min:0,max:4}},{ViewDistanceQuality:'2',EffectsQuality:'1'},{cpuDrop:1,qUp:1});
  assert.deepEqual(want,{ViewDistanceQuality:'1',EffectsQuality:'2'});
});

for(const [name,text,options,expected] of [
  ['graphics.json','{"ShadowQuality":{"default":4,"currentValue":3},"ui":{"value":4}}',{qDrop:1},{'jobj|ShadowQuality':'2'}],
  ['video.json','[{"Key":"ShadowQuality","Value":3},{"Key":"MusicVolume","Value":20}]',{qDrop:1},{'jnv|ShadowQuality':'2'}],
  ['user.config','<configuration><setting name="ShadowQuality" serializeAs="String"><value>High</value></setting></configuration>',{qDrop:1},{'xsetting|ShadowQuality':'Medium'}],
  ['graphics.xml','<options><entry key="ShadowQuality"> 3 </entry></options>',{qDrop:1},{'xtext|ShadowQuality':'2'}],
  ['graphics.yml','graphics:\n  VSync: true\n  MaxFPS: 60\n  RenderScale: 1.0\n',{vsOff:true,T:120,limT:120,resPct:85},{'yml|VSync':'false','yml|MaxFPS':'120','yml|RenderScale':'0.85'}],
  ['video.prefs','RenderScale=100%\n',{resPct:75},{'ini|RenderScale':'75%'}],
  ['graphics.options','ResolutionScale=1\n',{resPct:67},{'ini|ResolutionScale':'0.67'}]
]) test('generic '+name,t=>roundtrip(t,name,text,options,expected));

test('small files in game folder and explicitly linked settings',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'pn-select-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const title='Example Racer',dir=path.join(root,title);
  await fs.mkdir(dir);
  const file=path.join(dir,'graphics.ini');
  await fs.writeFile(file,'RenderScale=100%\n');
  const r=await cf.locate({title},{roots:[root],reg:false,pcgw:false});
  assert.equal(r.best?.file,file);
  const selected=await cf.selected(file);
  const d=gc.find({title:'The Witcher 3'},[],{...selected,src:'selected'});
  assert.equal(await d.file(),file);
  assert.equal(d.res.key,'ini|RenderScale');
  await fs.writeFile(file,'MusicVolume=85\n');
  assert.equal(await cf.selected(file),null);
  await fs.writeFile(file,'ShadowQuality=2\nShadowQuality=3\n');
  assert.equal(await cf.selected(file),null);
  await fs.writeFile(file,Buffer.alloc(64));
  assert.equal(await cf.selected(file),null);
});

test('frame generation on disk requires both the master and vendor switch', async t=>{
  const options = {fgOn:true,fg:true,fgName:'dlssg'};
  const text = '[Graphics]\nbEnableFrameGeneration=False\nDLSSFG=False\nFSR3FG=True\nXeSSFG=False\nFrameGenerationMode=0\nbSupportsDLSSFG=True\n';
  const d=gc.find({title:'Example'},[],cf.analyzeText(text,'graphics.ini'));
  const wanted={'ini|bEnableFrameGeneration':'True','ini|DLSSFG':'True','ini|FSR3FG':'False'};
  assert.equal(gc.fgOk(d,{},options),false);
  assert.equal(gc.fgOk(d,{'ini|DLSSFG':'True'},options),false);
  assert.equal(gc.fgOk(d,wanted,options),true);
  await roundtrip(t,'graphics.ini',text,options,wanted);
});
test('Unreal built-in settings section and boolean modes',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'pn-ue-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const file=path.join(root,'GameUserSettings.ini');
  await fs.writeFile(file,'[/Script/Engine.GameUserSettings]\nbUseFSR3FG=False\nFrameGenerationMode=Off\nDLSSFGMode=1\n');
  const r=await cf.ueExtra(file);
  assert.deepEqual(r.fields.fg,{fsrfg:'ini|bUseFSR3FG',any:'ini|FrameGenerationMode'});
});
test('Witcher DX12 on RTX writes DLSS and DLSSG, DX11 preserves them', async t=>{
  const base=gc.find({title:'The Witcher 3'},[]), gpu={fam:'rtx40'};
  const d=gc.withProfile(base,'dx12user.settings',gpu);
  assert.equal(gc.withProfile(base,'user.settings',gpu).fgAuto,undefined);
  await roundtrip(t,'dx12user.settings','[Rendering]\nAllowDLSS=false\nAllowDLSSG=false\nAAMode=2\nDLSSQuality=0\n',
    {vendor:'nvidia',rtx:true,up:true,upWant:'dlss',mode:'b',fg:true,fgName:'dlssg',fgOn:true},
    {AllowDLSS:'true',AllowDLSSG:'true',AAMode:'6',DLSSQuality:'2'},d);
});
test('Crimson Desert switches native FG without touching unrelated settings',async t=>{
  const d=gc.find({title:'Crimson Desert'},[]);
  await roundtrip(t,'user_engine_option_save.xml','<EngineOptionGraphics><OptionBool Name="_enableFrameGeneration" _value="False"/></EngineOptionGraphics>',
    {fg:true,fgName:'fsrfg',fgOn:true},{_enableFrameGeneration:'True'},d);
});

test('unlimited in-game FPS cap and companion switch, leave menu and dynamic values alone',async t=>{
  await roundtrip(t,'video.ini','FrameRateLimit=0.000000\nbUseFrameRateLimit=False\nMenuFPS=0\nDRS_TargetFPS=0\nFPS=0\n',
    {T:120,limT:120},{'ini|FrameRateLimit':'120.000000','ini|bUseFrameRateLimit':'True'});
});
test('Crimson Desert template without individual quality switches',async t=>{
  const d=gc.find({title:'Crimson Desert'},[]);
  await roundtrip(t,'user_engine_option_save.xml','<EngineOptionGraphics Name="_graphicsOption" Template="/OS_M_Windows::High.engineoptiongraphics"/>',
    {qDrop:1},{_graphicsOption:'/OS_M_Windows::Medium.engineoptiongraphics'},d);
});

test('Expedition 33 uses DLSS input with OptiScaler, including AMD and Intel', async t=>{
  const d=gc.find({title:'Expedition 33'},[]);
  for (const vendor of ['amd','intel','nvidia']) {
    const o={vendor,rtx:vendor==='nvidia',up:true,optiScaler:true,upWant:'dlss'};
    await roundtrip(t,'GameUserSettings.ini','[Graphics]\nCurrentSelectedUpscaler=XeSS\n',o,{CurrentSelectedUpscaler:'DLSS'},d);
    assert.ok(gc.upOk(d,{CurrentSelectedUpscaler:'DLSS'},o,{}));
    assert.ok(!gc.upOk(d,{CurrentSelectedUpscaler:'XeSS'},o,{}));
  }
});
test('Crimson Desert alternate profile, XML spacing and inherited values',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'pn-crimson-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const folder=path.join(root,'Pearl Abyss','CD','save','12345');
  await fs.mkdir(folder,{recursive:true});
  const name='user_engine_option_save.xml', file=path.join(folder,name);
  const text='<EngineOptionGraphics Name = "_graphicsOption" Template = "/OS_M_Windows::High.engineoptiongraphics"><EnumSelect Name = "_shadowQualityLevelSelect" _select = "High" /></EngineOptionGraphics>';
  await fs.writeFile(file,text);
  await fs.writeFile(path.join(folder,'..',name),'');
  assert.equal(await gc.crimsonSettings(root),file);
  await roundtrip(t,name,text,{qDrop:1},{_graphicsOption:'/OS_M_Windows::Custom.engineoptiongraphics',_shadowQualityLevelSelect:'Medium'},gc.byId('cdesert'));
});
test('Witcher 3 ignores newer empty profiles and handles more shadow settings',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'pn-docs-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const folder=path.join(root,'The Witcher 3');
  await fs.mkdir(folder);
  const text='[Rendering]\nMaxShadowAtlasSize=4096\nCascadeShadowDistanceScale0=1.5\n';
  const file=path.join(folder,'user.settings');
  await fs.writeFile(file,text);
  await fs.writeFile(path.join(folder,'dx12user.settings'),'[Rendering]');
  assert.equal(await gc.witcherSettings([root]),file);
  await roundtrip(t,'user.settings',text,{qDrop:1},{MaxShadowAtlasSize:'3072',CascadeShadowDistanceScale0:'1'},gc.byId('witcher3'));
});

test('native profiles can be linked even when the generic parser has no matching keys',async t=>{
  const {selectedSettings}=require('../lib/fpsobjetivo')._t;
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'native-profile-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  for (const [title,name,txt,id] of [
    ['Crimson Desert','user_engine_option_save.xml','<EngineOptionGraphics Name="_graphicsOption" Template="/OS_M_Windows::High.engineoptiongraphics"/>','cdesert'],
    ['The Witcher 3','user.settings','[Rendering]\nMaxShadowAtlasSize=4096','witcher3']
  ]) {
    const file=path.join(dir,name);
    await fs.writeFile(file,txt);
    const r=await selectedSettings({title},file,[]);
    assert.equal(r.fields.native,id);
    await fs.writeFile(file,'[Audio]\nVolume=99');
    assert.equal(await selectedSettings({title},file,[]),null);
  }
});

test('Crimson Desert medium with a single editable quality group still has a useful step',async t=>{
  const d=gc.byId('cdesert');
  await roundtrip(t,'user_engine_option_save.xml','<EnumSelect Name="_waterQualityLevelSelect" _select="Medium"/>',
    {qDrop:1},{_waterQualityLevelSelect:'Low'},d);
});

test('XML con orden inverso, comillas simples y secciones inactivas mantiene todos los demás ajustes',async t=>{
  const xml="<Settings><Section name='Menu'><entry name='MaxFPS' value='24'/></Section><!-- <option name='VSync' value='0'/> --><Video><option value='30' name='MaxFPS'/><option id='VSync' value='true'/></Video><Capture><MaxFPS>15</MaxFPS></Capture></Settings>";
  await roundtrip(t,'graphics.xml',xml,{T:90,limT:90,vsOff:true},{'xnv|MaxFPS':'90','xnv|VSync':'false'});
  assert.equal(cf.analyzeText("<Settings><Menu><MaxFPS>30</MaxFPS></Menu></Settings>",'graphics.xml').fields.lim,undefined);
  await roundtrip(t,'attributes.xml',"<Attributes><Attr value='2' name='sys_spec_ObjectDetail' /><Attr name='res_quality' value='3' /></Attributes>",{cpuDrop:1},{sys_spec_ObjectDetail:'1',res_quality:'0'},gc.byId('kcd2'));
});
test('Witcher 3 busca el DirectX solicitado en todas las carpetas y no cruza perfiles',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'pn-witcher-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const roots=['Documentos','Nube','Documentos viejos'].map(n=>path.join(root,n));
  for (const dir of roots) await fs.mkdir(path.join(dir,'The Witcher 3'),{recursive:true});
  const local=path.join(roots[0],'The Witcher 3','user.settings');
  const cloud=path.join(roots[1],'The Witcher 3','dx12user.settings');
  const old=path.join(roots[2],'The Witcher 3','dx12user.settings');
  for(const f of [local,cloud,old]) await fs.writeFile(f,'[Graphics]\nLimitFPS=60');
  await fs.utimes(old,1000,1000);
  assert.equal((await gc.witcherProfiles({},{witcherApi:12},roots)).file,cloud);
  assert.equal((await gc.witcherProfiles({},{witcherApi:11},roots)).file,local);
  assert.equal((await gc.witcherProfiles({},{witcherApi:12},[roots[0]])).file,null);
  assert.equal((await gc.witcherProfiles({},{},roots)).second,undefined);
});
test('Crimson Desert selecciona el XML del usuario en la subcarpeta correcta, incluso en UTF-16',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'pn-crimson-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const save=path.join(root,'Pearl Abyss','CD','save'),folder=path.join(save,'Steam','0123456789abcdef0');
  await fs.mkdir(folder,{recursive:true});
  const name='user_engine_option_save.xml';
  await fs.writeFile(path.join(folder,name),'\ufeff<EngineOptionSave _selectPreset="Ultra"/>','utf16le');
  await fs.writeFile(path.join(save,name),'<!-- <Option Name="_enableVsync" _value="On"/> -->');
  assert.equal(await gc.crimsonSettings(root),path.join(folder,name));
});
test('Unreal separa WinGDK, Steam y Microsoft Store, incluidos paquetes con identificador de app',async t=>{
  const local=await fs.mkdtemp(path.join(os.tmpdir(),'pn-ue-'));
  t.after(()=>fs.rm(local,{recursive:true,force:true}));
  const id='Publisher.Title_1p23g45678901',name='GameUserSettings.ini';
  const save=async(folder,kind)=>{
    const dir=path.join(folder,'Project','Saved','Config',kind);
    await fs.mkdir(dir,{recursive:true});
    const p=path.join(dir,name);
    await fs.writeFile(p,'[ScalabilityGroups]\nsg.ShadowQuality=3\n');
    return p;
  };
  const boxed=await save(path.join(local,'Packages',id,'LocalCache','Local'),'WinGDK');
  const desktop=await save(local,'WindowsNoEditor');
  const xbox=await save(local,'WinGDK');
  await fs.utimes(xbox,Date.now()/1000+15,Date.now()/1000+15);
  const file=game=>gc.ueCfg('Project',name,{local,game,documents:[]});
  assert.equal(await file({store:'xbox',id:id+'!Game'}),boxed);
  assert.equal(await file({store:'xbox'}),xbox);
  assert.equal(await file({store:'steam'}),desktop);
  await fs.writeFile(boxed,'[UserSettings]\n');
  assert.equal(await file({store:'xbox',id}),xbox);
});

test('El lector y el escritor de INI, TOML y CFG comparten claves entrecomilladas y comentarios',async t=>{
  for (const [file,source,syn] of [
    ['video.ini',"[Menu]\nMaxFPS=24\n[Display]\n'MaxFPS'='30';fps\nVSync='true'#ojo\n",'ini'],
    ['video.toml',"[Display]\n'MaxFPS'=30 # original\nVSync=true#texto",'ini'],
    ['video.cfg','"MaxFPS" "30" // fps\nseta "VSync" "true" // sync','cfg'],
    ['video.cfg',"set MaxFPS 30 // fps\r\nset VSync true ; sync",'cfg']
  ]) await roundtrip(t,file,source,{T:90,limT:90,vsOff:true},{[syn+'|'+(source.startsWith('"')?'"MaxFPS"':'MaxFPS')]:'90',[syn+'|VSync']:'false'});
  assert.equal(cf.analyzeText('MaxFPS=60\n"MaxFPS" = 90','video.ini').fields.lim,undefined);
});
