// Después de empaquetar (npm run pack): deja las licencias y avisos de Playnido junto a Playnido.exe, para que se lean sin abrir la app
// (Electron ya deja allí su LICENSE y LICENSES.chromium.html).
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const out = path.join(root, process.env.PN_OUT || 'release', 'Playnido-win32-x64');
if (!fs.existsSync(out)) { console.error('post-pack: no está ' + out); process.exit(1); }
fs.copyFileSync(path.join(root, 'renderer', 'licenses.html'), path.join(out, 'LICENSES-Playnido.html'));
console.log('post-pack: LICENSES-Playnido.html');
