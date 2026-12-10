// Instant Gaming (web de CLAVES) en el comparador de la Tienda y en Tienda › Saldo: solo un enlace a su búsqueda, sin precio.
// (revisión legal, 10-12-2026) Antes, Playnido leía sus páginas de búsqueda (y las de Eneba) haciéndose pasar por Chrome para sacar los
// precios. Su robots.txt no deja leer esas páginas («Disallow: /es/busquedas/», «Disallow: /en/search/»…), en la UE las bases de datos
// tienen un derecho propio (Directiva 96/9, art. 7) y no hay un feed ni una API de precios públicos para sus afiliados. Así que ya no se
// lee nada de su web: la app enseña Instant Gaming como enlace («ver precio») y lo abre con el código de afiliado de Playnido
// (lib/affiliate.js), si está activado. Si su programa de afiliados da un feed o una API de precios, se pediría desde el servidor de
// Playnido, como la de Fanatical (server/worker.js).
const region = require('./region');
// (la región: Ajustes › Región) su web en el idioma de ese país si la tiene (si no, la inglesa); la página de búsqueda se llama distinto
// en cada idioma
const IG_SEARCH = { es: 'busquedas', en: 'search', fr: 'rechercher', de: 'suche', it: 'ricerca', pt: 'pesquisar', nl: 'zoek' };
// Lo que se busca para las tarjetas de saldo de cada consola (los nombres que usa Instant Gaming)
const GIFT_Q = { ps: 'PlayStation Store', nintendo: 'Nintendo eShop', xbox: 'Xbox Live' };
// (el usuario: "¿por qué siguen sin aparecer las keys de consolas?") los nombres de las tiendas de consola traen símbolos y coletillas
// («EA SPORTS FC™ 27», «… - Edición de Archivo», «… PS4 & PS5») y con ellos Instant Gaming no encuentra nada: se busca el nombre limpio
const EDW = 'edici[oó]n|edition|standard|est[aá]ndar|deluxe|ultimate|gold|oro|complete|completa|premium|definitive|definitiva|digital|archivo|cross-gen|bundle|pack|lote|multigeneraci[oó]n|vault';
function cleanTitle(t) {
  return String(t || '').replace(/[™®©]/g, '')
    .replace(new RegExp(`\\s+[-–—]\\s+(?:[^-–—]*\\b(?:${EDW}))[^]*$`, 'i'), '')
    .replace(/\s*\((?:PS4|PS5|Xbox[^)]*|Nintendo Switch[^)]*|Switch[^)]*)\)\s*$/i, '')
    .replace(/\s+(?:para\s+)?(?:PS4|PS5|Xbox Series X\|S|Xbox One|Nintendo Switch(?: 2)?)(?:\s*(?:&|y|and|\/)\s*(?:PS4|PS5|Xbox Series X\|S|Xbox One))?$/i, '')
    .replace(new RegExp(`\\s+(?:${EDW})(?:\\s+(?:${EDW}))*$`, 'i'), '')
    .replace(/\s+/g, ' ').trim() || String(t || '').trim();
}
// La búsqueda de Instant Gaming de ese juego (o, con gift, la de las tarjetas de saldo de esa consola)
function igUrl(title, gift) {
  const l = region.igLang(), q = gift ? GIFT_Q[gift] || 'gift card' : cleanTitle(title);
  return `https://www.instant-gaming.com/${l}/${IG_SEARCH[l] || 'search'}/?query=${encodeURIComponent(q)}`;
}

module.exports = { igUrl, cleanTitle, GIFTS: Object.keys(GIFT_Q) };
