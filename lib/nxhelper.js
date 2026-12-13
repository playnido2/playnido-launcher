// nxhelper.exe (native/helper): los ayudantes de ventanas (winwatch), barra de tareas (taskbar) y programas abiertos (tracker) sin
// PowerShell: ~10 MB de RAM cada uno en vez de ~70 (el usuario: "reduce el uso de la ram lo máximo que se pueda"). Mismo código C#
// y mismo protocolo; si falta o no arranca, como antes (PowerShell)
const path = require('path');
const fs = require('fs');
const EXE = path.join(__dirname.replace(/app\.asar(?=[\\/]|$)/, 'app.asar.unpacked'), '..', 'native', 'helper', 'bin', 'nxhelper.exe');
let broken = false;
module.exports = {
  exe: () => { try { return !broken && fs.existsSync(EXE) ? EXE : null; } catch { return null; } },
  // (e: el error al abrirlo. Sin memoria libre en ese momento -ENOMEM- no es que no funcione: se vuelve a probar, no se pasa a PowerShell, que
  // gasta más. Dice si se ha dado por perdido)
  broke: e => { if (e && e.code === 'ENOMEM') return false; return broken = true; },
};
