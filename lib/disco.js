// Guardar un archivo sin que se pueda perder lo que había: a uno aparte, al disco de verdad (flush), y luego se cambia por el bueno (Windows lo
// hace de una vez). Escribiendo encima directamente, si el PC se apagaba o Playnido se cerraba a mitad, quedaba vacío, cortado o lleno de
// ceros: se perdían las horas de juego o las cuentas. copia: deja además el de antes como .bak. Si no se puede guardar (disco lleno) se queda
// lo que había, se apunta y se sigue: no lanza el error
const fs = require('fs'), path = require('path');
const D = module.exports = {
  log: () => {},   // (main.js: a error.log)
  pon(file, data, copia) {
    const tmp = file + '.tmp';
    try {
      fs.writeFileSync(tmp, data, { flush: true });
      if (copia) try { fs.copyFileSync(file, file + '.bak'); } catch {}
      try { fs.renameSync(tmp, file); } catch { fs.writeFileSync(file, data, { flush: true }); }   // (el antivirus u OneDrive lo tienen cogido: encima)
      return true;
    } catch (e) { D.log(`[disco] ${path.basename(file)}: no se ha podido guardar (${e.code || e.message})`); return false; }
  },
  // Leerlo, aunque otro programa lo tenga cogido un momento (el antivirus al arrancar Windows): null si no está o no se puede
  lee(file) {
    for (let i = 0; i < 4; i++) {
      try { return fs.readFileSync(file); }
      catch (e) { if (e.code === 'ENOENT') return null; if (i === 3) D.log(`[disco] ${path.basename(file)}: no se ha podido leer (${e.code || e.message})`); else Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 120); }
    }
    return null;
  },
};
