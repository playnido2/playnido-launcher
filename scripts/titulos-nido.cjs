// Lista local para el reconocimiento de etiquetas. No requiere red ni guarda datos del jugador.
const path = require('node:path');
const fs = require('node:fs');
const out = path.resolve(__dirname, '../native/capfix/fuente-ce/resources/titulos-nido.txt');
const games = require('../assets/metacritic-wp.json').g;
const names = new Set(games.map(([title])=>title.replace(/\s*\((?:\d{4} )?video game\)$/i,'').replace(/[™®©]/g,'').trim())
  .filter(name=>name.length<=90 && name.length>=4 && !/[\n\r]/.test(name)));
fs.writeFileSync(out,Array.from(names).sort().join('\n')+'\n');
console.log(names.size,'títulos para el OCR');
