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
  electronZipDir: process.env.PN_ELECTRON_ZIP_DIR || undefined,
  icon: 'assets/icon.ico',
  // (rutas desde la carpeta del proyecto, con «/»; las mismas reglas de siempre, ahora con su «^» de verdad)
  // Solo incluir los archivos de la aplicación. Los perfiles de prueba y los
  // volcados de tiendas que haya en la raíz no se distribuyen en el portátil.
  ignore: [
    /^\/(?!$|(?:assets|lib|native|node_modules|renderer)(?:\/|$)|(?:browserpad|main|preload|qcpre|storeapi)\.js$|package\.json$|(?:LICENSE|NOTICE|README)(?:[.][^/]+)?$)/,
    /^\/native\/setup/, /^\/native\/capfix\/fuente-ce/, /^\/node_modules\/[.]cache/,
    /\/err\.txt$/, /[.]bak-/, /[.]antes-/, /[.]playnido-tmp$/,
  ],
  asar: { unpack: '**/native/*/bin/*.exe' },
});
console.log('Wrote new app to: ' + paths.join(', '));
