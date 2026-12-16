// Tráiler de Playnido: genera el MP4 (H.264 + AAC, 1920x1080, 30 fps) fotograma a fotograma, fuera de pantalla (no tapa nada ni
// depende de que el PC vaya rápido: cada fotograma se dibuja y se codifica con WebCodecs; la música se hace aparte, sin prisas).
//   electron main.js <carpeta de la web con img y fonts> <salida.mp4> (TRAILER_LANG=en para inglés)
// Con SAMPLES=1,5,9 solo saca esos instantes (en segundos) como PNG junto a la salida, para revisarlos.
// Con POSTER=5.2 además guarda <salida>-poster.webp con ese instante.
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), path = require('path');
const [media, out] = process.argv.slice(-2);
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, width: 1920, height: 1080, useContentSize: true, webPreferences: { offscreen: true, backgroundThrottling: false } });
  w.webContents.on('console-message', e => console.log('[tráiler]', e.message));
  await w.loadFile(path.join(__dirname, 'trailer.html'), {query:{lang:process.env.TRAILER_LANG === 'en' ? 'en' : 'es'}});
  await w.webContents.executeJavaScript(`window.MEDIA_DIR = ${JSON.stringify('file:///' + media.replace(/\\/g, '/'))}; LOAD()`);
  const save = (file, dataUrl) => fs.writeFileSync(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
  if (process.env.SAMPLES) {
    for (const t of process.env.SAMPLES.split(',')) save(path.join(path.dirname(out), 'sample_' + t + '.png'), await w.webContents.executeJavaScript(`SHOT(${+t}, 'image/png')`));
    app.quit(); return;
  }
  if (process.env.POSTER) save(out.replace(/\.mp4$/i, '') + '-poster.webp', await w.webContents.executeJavaScript(`SHOT(${+process.env.POSTER}, 'image/webp', 0.86)`));
  const t0 = Date.now();
  const b64 = await w.webContents.executeJavaScript(`ENCODE().then(a => { let s = ''; for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); })`);
  const buf = Buffer.from(b64, 'base64');
  fs.writeFileSync(out, buf);
  console.log('ok', out, (buf.length / 1048576).toFixed(1) + ' MB', ((Date.now() - t0) / 1000).toFixed(0) + ' s');
  app.quit();
});
