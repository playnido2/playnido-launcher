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
