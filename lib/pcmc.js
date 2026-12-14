// Solo la fila de Metacritic de la ficha de PC. Los marcadores "rating" no son notas.
const { norm } = require('./wdmc');
const { stripEd } = require('./wpmc');
const API = 'https://www.pcgamingwiki.com/w/api.php';
const headers = { 'User-Agent': 'Playnido/1.0 (Windows game launcher; +https://playnido2.github.io/playnido/)' };

function score(text, app) {
  const ids = [...text.matchAll(/\|\s*steam appid(?:\s+side)?\s*=\s*([\d, ]+)/gi)]
    .flatMap(m => m[1].split(/[, ]+/)).filter(Boolean);
  if (app && ids.length && !ids.includes(String(app))) return null;
  const found = new Set([...text.matchAll(/\{\{\s*Infobox game\/row\/reception\s*\|\s*Metacritic\s*\|[^|{}\n]+\|\s*(100|[1-9]\d?)\s*\}\}/gi)].map(m => +m[1]));
  return found.size === 1 ? [...found][0] : null;
}

function title(t) {
  return String(t || '').replace(/[™®©]/g, '').replace(/\s+/g,' ').trim()
    .replace(/(?:\s+[-–—:]?)?\s+(?:game of the year edition|goty edition|complete edition|gold edition|deluxe edition|ultimate edition|standard edition)$/i,'')
    .replace(/\s*[-–—:]$/, '').trim();
}

async function lookup(list) {
  const items = list.filter(x => x.p === 'pc' && x.t && !/[|{}\[\]<>#]/.test(x.t));
  const titles = [...new Set(items.map(x => title(x.t)).filter(Boolean))];
  if (!titles.length) return {};
  const params = new URLSearchParams({action:'query',prop:'revisions',rvprop:'content',rvslots:'main',
    format:'json',formatversion:'2',redirects:'1',titles:titles.join('|')});
  const r = await fetch(API + '?' + params, {headers, signal:AbortSignal.timeout(20000)});
  if (!r.ok) throw Error('PCGamingWiki ' + r.status);
  const data = await r.json();
  if (!data.query?.pages || data.continue) throw Error('PCGamingWiki: respuesta incompleta');
  const out = {};
  for (const x of items) {
    const matches = data.query.pages.filter(p => p.ns === 0 && !p.missing &&
      [norm(x.t), stripEd(x.t)].includes(norm(p.title)));
    const text = matches.length === 1 && matches[0].revisions?.[0]?.slots?.main?.content;
    out[x.id] = text ? score(text, x.app) : null;
  }
  return out;
}
module.exports = {lookup, score};
