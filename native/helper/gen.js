// Saca el C# de lib/winwatch.js y lib/taskbar.js (el mismo que corrían dentro de PowerShell) a ww.gen.cs y tb.gen.cs, para compilarlos
// en bin\nxhelper.exe (build.bat). El código sigue estando en un solo sitio: esos dos módulos
const fs = require('fs'), path = require('path');
const head = '// Generado por native/helper/gen.js: no tocar (el código está en ';
fs.writeFileSync(path.join(__dirname, 'ww.gen.cs'), head + 'lib/winwatch.js)\r\n' + require('../../lib/winwatch.js').CS + '\r\n');
fs.writeFileSync(path.join(__dirname, 'tb.gen.cs'), head + 'lib/taskbar.js)\r\n' + require('../../lib/taskbar.js').CS + '\r\n');
console.log('gen ok');
