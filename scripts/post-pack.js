// Después de empaquetar (npm run pack): deja las licencias y avisos de Playnido junto a Playnido.exe, para que se lean sin abrir la app
// (Electron ya deja allí su LICENSE y LICENSES.chromium.html).
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const out = path.join(root, process.env.PN_OUT || 'release', 'Playnido-win32-x64');
if (!fs.existsSync(out)) { console.error('post-pack: no está ' + out); process.exit(1); }
fs.copyFileSync(path.join(root, 'renderer', 'licenses.html'), path.join(out, 'LICENSES-Playnido.html'));
console.log('post-pack: LICENSES-Playnido.html');

// Un paquete sin las DLL, los recursos de Chromium y los idiomas puede generarse
// sin avisos y fallar al abrir la aplicación. Completar solo el mismo runtime.
const electronVersion = require('electron/package.json').version;
const dist = path.join(path.dirname(require.resolve('electron/package.json')), 'dist');
const versionOf = dir => {
  const file=path.join(dir, 'version');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : '';
};
const ready = file => fs.existsSync(file) && fs.statSync(file).isFile() && fs.statSync(file).size > 0;
const required = ['Playnido.exe','resources/app.asar','version','locales/en-US.pak','locales/es.pak',
  'chrome_100_percent.pak','chrome_200_percent.pak','resources.pak','icudtl.dat','v8_context_snapshot.bin','ffmpeg.dll',
  'd3dcompiler_47.dll','LICENSE','LICENSES.chromium.html'];
if (process.platform==='win32' && process.arch==='x64' && versionOf(dist)===electronVersion &&
    (!versionOf(out) || versionOf(out)===electronVersion)) {
  const libraries=fs.readdirSync(dist).filter(f=>/^(?:LICENSE|LICENSES\.chromium\.html|version|vk_swiftshader_icd\.json|[\w-]+\.(?:dll|pak|bin|dat))$/i.test(f));
  const locales=fs.readdirSync(path.join(dist,'locales')).filter(f=>/^[\w-]+\.pak$/.test(f)).map(f=>'locales/'+f);
  const runtime=[...libraries,...locales];
  let added=0;
  for (const name of runtime) {
    const target=path.join(out,name);
    if (!fs.existsSync(target)) {
      fs.mkdirSync(path.dirname(target),{recursive:true});
      fs.copyFileSync(path.join(dist,name),target,fs.constants.COPYFILE_EXCL);
      added++;
    }
  }
  required.push(...runtime);
  console.log('post-pack: Electron',electronVersion,'·',runtime.length,'archivos ·',added,'recuperados');
}
const missing=[...new Set(required)].filter(name=>!ready(path.join(out,name)));
if (missing.length) throw Error('Paquete incompleto. Faltan '+missing.join(', '));
if (versionOf(out)!==electronVersion) throw Error('Versión de Electron inesperada en '+out);
