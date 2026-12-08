// La región de Playnido (Ajustes › Región; la primera vez, en los primeros pasos): de qué país son las tiendas que se miran
// (Steam, PlayStation, Xbox, Nintendo, Epic, GOG…) y qué claves salen (solo las que se pueden canjear en ese país).
// (el usuario: "en ajustes y al abrir por primera vez, elegir región para que salgan webs de su región y claves que se puedan canjear
// en su región")
// Por ahora, países con euro: todos los precios de Playnido van en euros (el comparador, las claves, las de consola).
// «l» = el idioma de las tiendas en ese país (no el de Playnido, que va aparte: Ajustes › Idioma).
// «eneba» = cómo acaban las direcciones de Eneba de las claves que valen en ese país (…-spain, …-europe, …-global).
const REGIONS = [
  { cc: 'ES', n: 'España', l: 'es', eneba: 'spain' },
  { cc: 'PT', n: 'Portugal', l: 'pt', eneba: 'portugal' },
  { cc: 'FR', n: 'France', l: 'fr', eneba: 'france' },
  { cc: 'BE', n: 'Belgique / België', l: 'fr', eneba: 'belgium' },
  { cc: 'LU', n: 'Luxembourg', l: 'fr', eneba: 'luxembourg' },
  { cc: 'DE', n: 'Deutschland', l: 'de', eneba: 'germany' },
  { cc: 'AT', n: 'Österreich', l: 'de', eneba: 'austria' },
  { cc: 'IT', n: 'Italia', l: 'it', eneba: 'italy' },
  { cc: 'NL', n: 'Nederland', l: 'nl', eneba: 'netherlands' },
  { cc: 'IE', n: 'Ireland', l: 'en', eneba: 'ireland' },
];
let cur = REGIONS[0];
function set(cc) { cur = REGIONS.find(r => r.cc === String(cc || '').toUpperCase()) || REGIONS[0]; return cur.cc; }
// La de Windows (es-ES, fr-BE…), si es una de la lista; si no, España
function guess(locale) {
  const m = String(locale || '').match(/[-_]([A-Za-z]{2})$/);
  const r = m && REGIONS.find(x => x.cc === m[1].toUpperCase());
  return r ? r.cc : 'ES';
}
const cc = () => cur.cc;                                  // ES
const lang = () => cur.l;                                 // es
const loc = () => `${cur.l}-${cur.cc}`;                   // es-ES (Xbox, Microsoft, Epic, GOG…)
const locLow = () => loc().toLowerCase();                 // es-es (PlayStation, Nintendo…)
// Epic solo tiene algunas: es-ES, fr, de, it, pt-BR; las demás en inglés
const epic = () => ({ es: 'es-ES', fr: 'fr', de: 'de', it: 'it', pt: 'pt-BR' })[cur.l] || 'en-US';
// GOG: /es/, /fr/, /de/; las demás, /en/
const gog = () => (['es', 'fr', 'de'].includes(cur.l) ? cur.l : 'en');
// Nintendo Europa (searching.nintendo-europe.com/<l>/…): una por idioma
const nin = () => cur.l;
// ¿Esa clave se puede canjear aquí? Instant Gaming: lista de países permitidos y prohibidos de cada producto
// (algunas, como las tarjetas de Nintendo, traen ["worldwide"] en vez de países: valen en todos)
const igOk = (white, black) => (!white || !white.length || white.includes(cur.cc) || white.some(x => /^(worldwide|global|ww)$/i.test(x)))
  && !(black || []).includes(cur.cc);
// Eneba: por cómo acaba la dirección del producto
const ENEBA_ANY = ['global', 'europe', 'eu', 'emea'];
function enebaOk(slug) {
  const s = String(slug || '').toLowerCase();
  return ENEBA_ANY.some(x => s.endsWith('-' + x)) || s.endsWith('-' + cur.eneba);
}
const list = () => REGIONS.map(r => ({ cc: r.cc, n: r.n }));
module.exports = { REGIONS, set, guess, cc, lang, loc, locLow, epic, gog, nin, igOk, enebaOk, list, get: () => ({ cc: cur.cc, n: cur.n }) };
