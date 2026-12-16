const test = require('node:test');
const assert = require('node:assert/strict');
const wp = require('../lib/wpmc');
test('Crimson Desert conserva su nota tras el cambio de nombre en Steam', () => {
  assert.equal(wp.localApp('3321460'), 77);
  assert.equal(wp.localApp('3321460', 'Crimson Desert Enhanced'), 77);
  assert.equal(wp.localName('Crimson Desert Enhanced', 'pc'), 77);
  assert.equal(wp.localName('Crimson Desert Enhanced', 'ps'), 77);
  assert.equal(wp.localName('Crimson Desert Enhanced', 'xbox'), null);
});
test('offline scores are present and in range', () => {
  const games = wp.local().g;
  assert.ok(games.length > 9000);
  for (const g of games) {
    const { l } = wp.infoOf(g);
    assert.ok(l.length && l.every(x => x.s > 0 && x.s <= 100), g[0]);
  }
});
test('platform and edition', () => {
  assert.equal(wp.localName('Bloodborne', 'ps'), 92);
  assert.equal(wp.localName('Bloodborne', 'pc'), null);
  assert.equal(wp.localName('Mario Kart 8 Deluxe', 'switch'), 92);
  assert.equal(wp.localName('Leyendas Pokémon: Arceus', 'switch'), 83);
  assert.equal(wp.localName('Kingdom Come: Deliverance II', 'pc'), 89);
  assert.equal(wp.localName('Kingdom Come: Deliverance II', 'ps'), 88);
  assert.equal(wp.pick({ l: [83, 91].map(s => ({ s, p: 'pc', gen: 1 })) }, 'pc'), null);
});

test('PCGamingWiki rejects duplicates, placeholders and other Steam games', () => {
  const {score} = require('../lib/pcmc');
  const row = value => '{{Infobox game/row/reception|Metacritic|example|' + value + '}}';
  const page = '|steam appid = 123\n' + row(83);
  assert.equal(score(page, 123),83);
  assert.equal(score(page, 456),null);
  assert.equal(score(page + row(76)),null);
  assert.equal(score(row('rating')),null);
  assert.equal(score(row(0)),null);
});
test('alternate titles stay on the selected platform', () => {
  assert.equal(wp.localName('Dying Light 2 Stay Human: Reloaded Edition','pc'),77);
  assert.equal(wp.localName('Fortnite','switch'),84);
  assert.equal(wp.localName('Fortnite','ps'),78);
  assert.equal(wp.localName('Where Winds Meet (F2P)','ps'),74);
});

test('Kakarot Switch includes the expansion, the Steam expansion is separate', () => {
  const name = 'DRAGON BALL Z: KAKAROT + A NEW POWER AWAKENS SET';
  assert.equal(wp.localApp('851850'),73);
  assert.equal(wp.localName(name,'switch'),78);
  assert.ok(!wp.localName(name,'pc'));
  assert.ok(!wp.originalScore('1292130',name,'pc'));
});
test('DQ XI and XI S use different review rows', () => {
  const name = 'DRAGON QUEST® XI S: Echoes of an Elusive Age™ - Definitive Edition';
  assert.equal(wp.localName('Dragon Quest XI','ps'),86);
  assert.equal(wp.localName(name,'ps'),91);
  assert.equal(wp.localName(name,'switch'),91);
  assert.equal(wp.localName('DQ11 S','xbox'),92);
  assert.equal(wp.localName('Dragon Quest XI S: Ecos de un pasado perdido - Edición definitiva','ps'),91);
  assert.ok(!wp.localName(name,'pc'));
  assert.equal(wp.originalScore('1295510',name,'pc'),80);
  assert.equal(wp.localApp('742120'),80);
});
test('only use a same-platform original for recognized edition suffixes', () => {
  assert.equal(wp.originalScore(null,'Cyberpunk 2077 Enhanced Edition','pc'),86);
  assert.equal(wp.originalScore(null,'Cyberpunk 2077 Remake','pc'),null);
  assert.equal(wp.originalScore(null,'Bloodborne Remastered','pc'),null);
  assert.equal(wp.originalScore(null,'Cyberpunk 2077 DLC Enhanced Edition','pc'),null);
});

const baseTitle = require('../renderer/game-title');
test('Las tiendas comparten una ficha y mantienen sus identificadores', () => {
  const name = 'Red Dead Redemption';
  const sw = { title: name + ' – Nintendo Switch™ 2 Edition', store:'nintendo', id:'sw' };
  const pc = { title: name, id:'2668510' };
  const ps = { title: name + ' (PS4 & PS5)', store:'ps', id:'ps' };
  const sequel = { title:name + ' 2', id:'2' };
  const dlc = { title:name + ': Undead Nightmare', id:'3' };
  for (const suffix of [' - Nintendo Switch 2 Edition',' (Switch 2)',' - Xbox Series X|S',' - Steam',' - Edición para Nintendo Switch 2'])
    assert.equal(baseTitle(name + suffix), name);
  assert.deepEqual(baseTitle.group([sw,ps,pc,sequel,dlc]),[pc,sequel,dlc]);
  assert.equal(sw.id,'sw');
  assert.match(sw.title,/Edition/);
});
test('La referencia de otra plataforma queda etiquetada y la propia tiene prioridad', t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const api = require('../lib/storeapi');
  const id = 't:Red Dead Redemption - Nintendo Switch 2 Edition@switch';
  const native = 't:Fortnite@switch', other = 't:God of War Ragnarök@switch';
  const r = api.mcScores([id,native,other,{id:'1292130',t:'DRAGON BALL Z: KAKAROT + A NEW POWER AWAKENS SET'}],false);
  assert.equal(r[id],83);
  assert.equal(r.__f[id],'ref:PC');
  assert.equal(r[native],84);
  assert.equal(r.__f[native],'wikipedia');
  assert.equal(r.__f[other],'ref:PC');
  assert.ok(!r['1292130']);
});

test('Metacritic separates editions and platforms',()=>{
  assert.equal(wp.localName('Kingdom Come: Deliverance - Royal Edition','switch'),69);
  assert.equal(wp.localName('Kingdom Come: Deliverance - Royal Edition','pc'),76);
  assert.equal(wp.localName('It Takes Two','switch'),83);
  assert.equal(wp.localApp('1426210'),89);
  assert.equal(wp.localApp('1659040'),87);
  assert.equal(wp.localApp('236870'),83);
  assert.equal(wp.localName('HITMAN World of Assassination','pc'),87);
  assert.equal(wp.pick({l:[{p:'',s:91}],pls:['ps','pc']},'ps',{first:true}),null);
  const a=require('../lib/storeapi');
  const r=a.mcScores([{id:'1295510',t:'DRAGON QUEST XI S: Echoes of an Elusive Age - Definitive Edition'}],false);
  assert.equal(r['1295510'],91);
  assert.equal(r.__f['1295510'],'ref:Switch');
});

test('Director’s Cut and other storefront spellings work with missing Steam scores',()=>{
  const api=require('../lib/storeapi');
  const variants=["Ghost of Tsushima DIRECTOR'S CUT",'Ghost of Tsushima™ DIRECTOR’S CUT','Ghost of Tsushima: Directors Cut','Ghost of Tsushima – Edición del Director','Ghost of Tsushima (Director’s Cut) - PC'];
  const ids=variants.map(t=>'t:'+t);
  const r=api.mcScores(['2215430',...ids,'t:Ghost of Tsushima Director’s Cut@ps','t:Ghost of Tsushima: Legends','t:Ghost of Tsushima Director’s Cut Upgrade'],false);
  for(const id of ['2215430',...ids]) assert.equal(r[id],88,id);
  assert.equal(r['t:Ghost of Tsushima Director’s Cut@ps'],87);
  assert.ok(!r['t:Ghost of Tsushima: Legends']);
  assert.ok(!r['t:Ghost of Tsushima Director’s Cut Upgrade']);
  assert.equal(wp.localApp('2215430'),88);
  assert.equal(wp.localName('Death Stranding Director’s Cut','pc'),85);
  assert.equal(wp.localName('Death Stranding','pc'),86);
  assert.equal(wp.localName('The Elder Scrolls V Skyrim Special Edition','pc'),74);
  assert.equal(wp.localName('The Elder Scrolls V Skyrim','pc'),94);
  assert.equal(wp.localName('Mafia: Definitive Edition','pc'),78);
});

test('commercial editions reuse a unique base, DLC and sequels stay distinct',()=>{
  for(const label of ['Special Edition','Edición Especial','Digital Deluxe Edition','Limited Edition','Collector’s Edition','Edición de lujo','Game of the Year Edition','Anniversary Edition','Edición de coleccionista','Digital Ultimate Edition']){
    const t='Fallout 4 – '+label;
    assert.equal(wp.editionTitle(t),'Fallout 4');
    assert.equal(wp.localName(t,'pc'),84,label);
  }
  assert.equal(wp.editionTitle('Game II: The Return - Ultimate Edition'),'Game II: The Return');
  for(const t of ['Game + DLC Special Edition','Game Season Pass Deluxe Edition','Game Upgrade Pack Gold Edition','Game Remake Special Edition']) assert.equal(wp.editionTitle(t),t);
  const r=require('../lib/storeapi').mcScores(['t:Bloodborne Special Edition'],false);
  assert.equal(r['t:Bloodborne Special Edition'],92);
  assert.equal(r.__f['t:Bloodborne Special Edition'],'ref:PS');
});
test('abbreviated review platforms are recognized without guessing their order',()=>{
  const info=wp.parse('{{Video game reviews|MC={{abbr|PS5|PlayStation 5}}: 80/100<br/>{{abbr|Win|Windows}}: 83/100<br/>{{abbr|XSXS|Xbox Series X/S}}: 85/100}}');
  assert.equal(wp.pick(info,'pc'),83);
  assert.equal(wp.pick(info,'ps'),80);
  assert.equal(wp.pick(info,'xbox'),85);
  assert.equal(wp.localName('Lies of P Complete Edition','pc'),83);
  assert.equal(wp.localName('Grand Theft Auto: The Trilogy – The Definitive Edition','switch'),46);
});

test('Phasmophobia preserves platform scores when Steam has cached a miss',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const api=require('../lib/storeapi');
  api._t.mcPut('739630',null);
  const items=['739630','t:Phasmophobia','t:Phasmophobia@ps','t:Phasmophobia@xbox','t:Phasmophobia DLC'];
  const r=api.mcScores(items,false);
  for(const id of items.slice(0,3)){
    assert.equal(r[id],76);
    assert.equal(r.__f[id],'ref:PS5');
  }
  assert.equal(r[items[3]],75);
  assert.equal(r.__f[items[3]],'ref:Xbox Series X');
  assert.ok(!r[items[4]]);
  api._t.mcPut('739630',{score:81});
  const native=api.mcScores(['739630'],false);
  assert.equal(native['739630'],81);
  assert.equal(native.__f['739630'],'steam');
  api._t.mcPut('739630',null);
});

test('a console score can be used without a bundled Wikipedia article',()=>{
  const id='t:The Last of Us';
  const r=require('../lib/storeapi').mcScores([id],false);
  assert.equal(r[id],95);
  assert.equal(r.__f[id],'ref:PS');
});

test('Ediciones de tienda, nombres traducidos y títulos codificados', () => {
  const cases = {
    't:Mount &amp; Blade II: Bannerlord':77,
    't:F.E.A.R. Platinum':88,
    't:Fallout 4 GOTY Edition':84,
    't:Fallout 4 Edición de lujo digital':84,
    't:Skyrim Special Edition':74,
    't:Pokémon Espada@switch':80,
    't:Final Fantasy VII Remake Intergrade@switch':89,
    't:Divinity: Original Sin II':93,
    't:Divinity: Original Sin 2 - Definitive Edition':95,
    't:Grand Theft Auto V (PlayStation®5)@ps':81,
    't:Grand Theft Auto V@xbox':79,
    't:Grand Theft Auto V Enhanced':96,
    't:Red Dead Redemption 2':93
  };
  const r = require('../lib/storeapi').mcScores(Object.keys(cases), false);
  for (const [id,s] of Object.entries(cases)) assert.equal(r[id],s,id);
  assert.equal(r.__f['t:Grand Theft Auto V Enhanced'],'original');
  assert.equal(r.__f['t:F.E.A.R. Platinum'],'original');
  assert.equal(wp.stripEd('Fallout 4 DLC Deluxe'),'fallout 4 dlc deluxe');
});

test('El año y el AppID separan remakes y originales', () => {
  const api = require('../lib/storeapi');
  const r = api.mcScores(['254700','2050650','t:Resident Evil 4','t:Resident Evil 4 (2023)',
    't:Resident Evil 4 (2005)',{id:'t:Overwatch@ps', y:2016}],false);
  assert.equal(r['254700'],79);
  assert.equal(r['2050650'],91);
  assert.ok(!r['t:Resident Evil 4']);
  assert.equal(r['t:Resident Evil 4 (2005)'],79);
  assert.equal(r['t:Resident Evil 4 (2023)'],91);
  assert.equal(r['t:Overwatch@ps'],90);
});

test('PC edition overrides mismatched cached scores without changing console ratings',()=>{
 const api=require('../lib/storeapi');
 for(const [id,title,score] of [['1643320','Stalker 2',73],['275850','No Man’s Sky',61],['214490','Alien Isolation',81]]){
   api._t.mcPut(id,{score:95});
   const r=api.mcScores([id,'t:'+title],false);
   assert.equal(r[id],score);
   assert.equal(r['t:'+title],score);
 }
 assert.equal(api.mcScores(['t:Alien: Isolation@ps'],false)['t:Alien: Isolation@ps'],79);
});

test('No Man’s Sky keeps Metacritic platform and generation on every lookup',()=>{
 const api=require('../lib/storeapi');
 const prefix="t:No Man's Sky";
 const scores={ps:71,ps4:71,ps5:82,xbox:77,switch:83,switch2:91};
 const ids=Object.keys(scores).map(p=>prefix+'@'+p);
 const result=api.mcScores(['275850',prefix,'t:No Mans Sky','t:No Man’s Sky',...ids],false);
 for(const id of ['275850',prefix,'t:No Mans Sky','t:No Man’s Sky'])assert.equal(result[id],61);
 for(const [p,n] of Object.entries(scores))assert.equal(result[prefix+'@'+p],n);
 assert.equal(result.__f[prefix+'@ps'],'ref:PS4');
 assert.equal(result.__f[prefix+'@switch2'],'ref:Switch 2');
 assert.deepEqual(result.__platforms['275850'].slice(0,2),[['PC',61],['PS4',71]]);
});

test('console aliases and updates keep their own review set',()=>{
 const api=require('../lib/storeapi');
 const cases={'t:STALKER 2@ps5':80,'t:S.T.A.L.K.E.R. 2: Heart of Chornobyl@xbox':73,
   't:Alien Isolation@switch':83,'t:Alien: Isolation@ps':79,'t:No Man’s Sky: Beyond@ps':83};
 const result=api.mcScores(Object.keys(cases),false);
 for(const [id,value] of Object.entries(cases))assert.equal(result[id],value,id);
 assert.equal(result.__f['t:STALKER 2@ps5'],'ref:PS5');
});
