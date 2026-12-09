// Graba trailer.html a WebM (1920x1080, 30 fps). electron main.js <carpeta de capturas> <salida.webm>
// Con SAMPLES=1,5,9 solo saca esos fotogramas (en segundos) como PNG junto a la salida, para revisarlos.
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), path = require('path');
const [media, out] = process.argv.slice(-2);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.whenReady().then(async () => {
  const w = new BrowserWindow({ width: 1920, height: 1080, show: true, x: 0, y: 0, frame: false, useContentSize: true, webPreferences: { backgroundThrottling: false } });
  await w.loadFile(path.join(__dirname, 'trailer.html'));
  await w.webContents.executeJavaScript(`window.MEDIA_DIR = ${JSON.stringify('file:///' + media.replace(/\\/g, '/'))}; 1`);
  if (process.env.SAMPLES) {
    await w.webContents.executeJavaScript('LOAD_ONLY()');
    for (const t of process.env.SAMPLES.split(',')) {
      await w.webContents.executeJavaScript(`DRAW_AT(${+t}); new Promise(r => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => r(1))), 250))`);
      const img = await w.webContents.capturePage();
      fs.writeFileSync(path.join(path.dirname(out), 'sample_' + t + '.png'), img.resize({ width: 960 }).toPNG());
    }
    app.quit(); return;
  }
  const b64 = await w.webContents.executeJavaScript(`RUN().then(a => { let s = ''; for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); })`);
  const buf = Buffer.from(b64, 'base64');
  fs.writeFileSync(out, buf);
  console.log('ok', out, buf.length);
  app.quit();
});
