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
