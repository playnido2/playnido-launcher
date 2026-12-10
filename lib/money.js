// Los precios, en la moneda de tu región (Ajustes › Región). Las tiendas oficiales ya dan el precio en la moneda de tu país; lo que
// viene en otra (alguna tienda de PC en dólares o en libras, Steam en dólares en algunos países) se pasa con el
// cambio del día (open.er-api.com; si no responde, el Banco Central Europeo vía frankfurter.app). Se renueva cada 12 horas.
const region = require('./region');

let rates = null, at = 0, loading = null, failAt = 0, disk = false;   // rates: 1 EUR = rates[X] X
// (sin internet, la app tiene que seguir enseñando los precios guardados: el último cambio se guarda en disco -cambio.json- y, mientras
// llega uno nuevo, se usa el de antes; si no hay red, no se vuelve a intentar hasta pasados 10 minutos)
const file = () => { try { return require('path').join(require('electron').app.getPath('userData'), 'cambio.json'); } catch { return null; } };
function fromDisk() {
  if (disk) return; disk = true;
  try { const j = JSON.parse(require('fs').readFileSync(file(), 'utf8')); if (!rates && j && j.rates && j.rates.USD) { rates = j.rates; at = +j.at || 0; } } catch {}
}
function got(r) { rates = r; at = Date.now(); try { const f = file(); if (f) require('fs').writeFile(f, JSON.stringify({ at, rates }), () => {}); } catch {} return rates; }
function refresh() {
  if (loading) return loading;
  if (Date.now() - failAt < 10 * 60e3) return Promise.resolve(rates || { EUR: 1, USD: 1.08 });
  loading = (async () => {
    try {
      const j = await (await fetch('https://open.er-api.com/v6/latest/EUR', { signal: AbortSignal.timeout(8000) })).json();
      if (j && j.rates && j.rates.USD) return got(j.rates);
    } catch {}
    try {
      const j = await (await fetch('https://api.frankfurter.app/latest?from=EUR', { signal: AbortSignal.timeout(8000) })).json();
      if (j && j.rates) return got({ EUR: 1, ...j.rates });
    } catch {}
    failAt = Date.now();
    return rates || { EUR: 1, USD: 1.08 };
  })().finally(() => { loading = null; });
  return loading;
}
async function load() {
  fromDisk();
  if (rates && Date.now() - at < 12 * 3600e3) return rates;
  if (rates) { refresh(); return rates; }   // (el de antes, mientras llega el de hoy)
  return refresh();
}
// v en la moneda «from» → en la de tu región (null si no se sabe pasar)
function conv(v, from, to = region.currency()) {
  if (v == null || !isFinite(v)) return v;
  if (!from || from === to) return v;
  const r = rates || { EUR: 1, USD: 1.08 };
  if (!r[from] || !r[to]) return null;
  return Math.round(v / r[from] * r[to] * 100) / 100;
}
// «1.299,00 €», «$1,299.99», «¥7,980», «R$ 59,90», «29,99 €» → número
function parse(s) {
  let t = String(s == null ? '' : s).replace(/[^\d.,]/g, '');
  if (!/\d/.test(t)) return null;
  const last = Math.max(t.lastIndexOf('.'), t.lastIndexOf(','));
  if (last >= 0 && t.length - last - 1 >= 1 && t.length - last - 1 <= 2) t = t.slice(0, last).replace(/[.,]/g, '') + '.' + t.slice(last + 1);
  else t = t.replace(/[.,]/g, '');
  const n = parseFloat(t);
  return isFinite(n) ? n : null;
}
// ¿Esa línea de texto es un precio en tu moneda? («29,99 €», «US$ 19.99», «¥7,980»…; no «FC 25» ni «-20 %»)
function isPrice(s) {
  const t = String(s || '').trim();
  if (!/\d/.test(t) || /%/.test(t) || t.length > 24) return false;
  const c = region.currency();
  let sym = c; try { sym = (new Intl.NumberFormat('en', { style: 'currency', currency: c }).formatToParts(1).find(p => p.type === 'currency') || {}).value || c; } catch {}
  let nar = sym; try { nar = (new Intl.NumberFormat('en', { style: 'currency', currency: c, currencyDisplay: 'narrowSymbol' }).formatToParts(1).find(p => p.type === 'currency') || {}).value || sym; } catch {}
  const rest = t.replace(/[\d.,\s*]/g, '');
  return !!rest && [c, sym, nar, 'US$', 'R$', 'zł', 'kr', 'Kč', 'Ft', 'lei', 'TL', '₺', 'руб.', '₽', ...(c === 'JPY' || c === 'CNY' ? ['￥', '¥'] : [])].some(x => rest === x.replace(/\s/g, '') || rest.replace(/^[A-Z]{1,2}(?=\$)/, '') === x);
}
module.exports = { load, conv, parse, isPrice, currency: () => region.currency() };
