
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const read = f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const view={window:{}};
vm.runInNewContext(read('renderer/avatar.js'),view);
const av=view.window.PNAV;
function localAccount(user,fetch) {
  let disk=JSON.stringify({me:user});
  function open() {
    const mod={exports:{}};
    const deps={
      electron:{app:{getVersion:()=> 'test',getPath:()=>'.'},safeStorage:{isEncryptionAvailable:()=>false}},
      path, './srv':{SERVER:'https://test.invalid',fetch},'./disco':{lee:()=>Buffer.from(disk),pon:(_,s)=>{disk=String(s)}}
    };
    vm.runInNewContext(read('lib/pnserver.js'),{module:mod,require:n=>deps[n],process:{env:{}},Buffer,clearTimeout,setTimeout});
    return mod.exports;
  }
  return open;
}
const sample=i=>av.encode({...av.DEF,age:i,jaw:i,lips:(i+2)%4,lids:3-i,gray:3,beard:2,eyeY:3,pose:4,glass:2,hair:39});

test('El perfil y la lista de amigos conservan las cuatro edades con la base y el servidor locales',async t=>{
  const {DatabaseSync}=require('node:sqlite');
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(read('server/schema.sql'));
  const service=(await import('data:text/javascript;base64,'+Buffer.from(read('server/worker.js')).toString('base64'))).default;
  const env={DB:{prepare(sql){
    const q=db.prepare(sql.replaceAll('?1',':user'));
    return {bind(...args) {
      const values=sql.includes('?1') ? [{user:args[0]}] : args;
      return {first:()=>q.get(...values),run:()=>q.run(...values),all:()=>({results:q.all(...values)})};
    }};
  }}};
  const fetch=(uri,opt)=>service.fetch(new Request('https://test.invalid'+uri,opt),env);
  const users=['a','b'].map((letter,i)=>{
    const u={id:letter.repeat(24),secret:letter.repeat(64),code:'1000000'+i,name:'Prueba'+i,avatar:sample(1)};
    db.prepare('INSERT INTO users (id,secret,code,name,avatar,created) VALUES(?,?,?,?,?,?)')
      .run(u.id,crypto.createHash('sha256').update(u.secret).digest('hex'),u.code,u.name,u.avatar,1);
    return u;
  });
  db.prepare('INSERT INTO links(a,b,state,t) VALUES(?,?,?,?)').run(users[0].id,users[1].id,'friends',1);
  const main=localAccount(users[0],fetch)(),another=localAccount(users[0],fetch),client=another(),friend=localAccount(users[1],fetch)();
  for(let age=0;age<4;age++){
    const code=sample(age);
    assert.equal(code.split('.').length,41);
    await main.avatar(code);
    const data=await friend.list();
    assert.equal(data.friends[0].avatar,code);
    const face=av.profile(data.friends[0].avatar,'Prueba');
    assert.equal(face.age,age);
    assert.deepEqual([face.jaw,face.lips,face.lids,face.gray],[age,(age+2)%4,3-age,3]);
    await client.list();
    assert.equal(client.state().avatar,code);
    assert.equal(another().state().avatar,code);
  }
  await assert.rejects(main.avatar(sample(1)+'.1'));
  assert.equal((await friend.list()).friends[0].avatar,sample(3));
});

test('Una respuesta anterior no revierte la nueva edad al guardar el avatar',async()=>{
  let finish;
  const old=sample(1),edited=sample(3);
  const client=localAccount({id:'local',secret:'test',avatar:old},url=>{
    if(url==='/v1/friends') return new Promise(resolve=>{finish=()=>resolve(Response.json({me:{avatar:old},friends:[]}))});
    return Response.json({ok:true});
  })();
  const response=client.list();
  await client.avatar(edited);
  finish();
  assert.equal((await response).me.avatar,edited);
  assert.equal(client.state().avatar,edited);
});
test('Los selectores del rostro y la edad tienen traducción en cada idioma del launcher',()=>{
  const langs=fs.readdirSync(path.join(__dirname,'../renderer/i18n')).filter(f=>f.endsWith('.json'));
  assert.ok(langs.length);
  for(const file of langs){
    const dict=JSON.parse(read('renderer/i18n/'+file));
    const keys=['Edad','Edad aparente','Rasgos','Mandíbula','Natural','Redondeada','Marcada','Amplia',
      'Forma de labios','Color de labios','Finos','Llenos','Definidos','Párpados','Monopárpado',
      'Encapotados','Profundos','Canas','Según la edad','Sin canas','Sienes','Plateado'];
    for(const key of keys)assert.ok(dict[key]?.trim(),file+' '+key);
  }
});
