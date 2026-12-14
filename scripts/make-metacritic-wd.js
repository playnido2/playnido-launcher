// Baja de Wikidata todas las notas de Metacritic de videojuegos (lib/wdmc.js build) y las deja en assets/metacritic-wd.json, que va dentro de la app.
// Uso: node scripts/make-metacritic-wd.js   (la app las vuelve a bajar sola una vez por semana)
const fs = require('fs'), path = require('path');
const wd = require('../lib/wdmc');
wd.build(m => console.log(m)).then(o => {
  if (o.i.length < 300) throw new Error('muy pocas: ' + o.i.length);
  const f = path.join(__dirname, '..', 'assets', 'metacritic-wd.json');
  fs.writeFileSync(f, JSON.stringify(o));
  console.log('guardado', f, Math.round(fs.statSync(f).size / 1024) + ' KB');
}).catch(e => { console.error(e.message); process.exit(1); });
