// Empaqueta Playnido (npm run pack) llamando a @electron/packager desde Node y no por su línea de órdenes.
// (10-12-2026) Desde la línea de órdenes, cmd.exe se comía los «^» de los --ignore DOS veces (al lanzar el script de npm y otra en el
// electron-packager.cmd, que vuelve a leer sus argumentos): «^/scripts» llegaba como «/scripts» y quitaba CUALQUIER carpeta scripts,
// también la del código del puente de la PS5, que la AGPL obliga a llevar; y node_modules/.cache (con la cuenta de wrangler) se colaba.
import { packager } from '@electron/packager';

const paths = await packager({
  dir: '.',
  name: 'Playnido',
  platform: 'win32',
  arch: 'x64',
  out: process.env.PN_OUT || 'release',
  overwrite: true,
  icon: 'assets/icon.ico',
  // (rutas desde la carpeta del proyecto, con «/»; las mismas reglas de siempre, ahora con su «^» de verdad)
  ignore: [/^\/release/, /^\/scripts/, /^\/native\/setup/, /^\/native\/capfix\/fuente-ce/, /^\/server/, /^\/node_modules\/[.]cache/, /[.]bak-/, /[.]antes-/],
  asar: { unpack: '**/native/*/bin/*.exe' },
});
console.log('Wrote new app to: ' + paths.join(', '));
