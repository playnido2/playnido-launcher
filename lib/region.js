// La región de Playnido (Ajustes › Región; la primera vez, en los primeros pasos): de qué país son las tiendas que se miran
// (Steam, PlayStation, Xbox, Nintendo, Epic, GOG…), en qué moneda salen los precios y qué claves salen (solo las que se pueden
// canjear en ese país).
// (el usuario: "en ajustes y al abrir por primera vez, elegir región…"; "¿por qué no hay todos los países del mundo en región?")
// Todos los países, cada uno con su moneda (lib/money.js pasa a ella lo que viene en euros o en dólares) y el idioma de sus tiendas
// («l»: no el de Playnido, que va aparte en Ajustes › Idioma). El nombre de cada país lo pone la interfaz en tu idioma.
// cc moneda idioma
const DATA = `
AD EUR es|AE AED en|AF AFN en|AG XCD en|AI XCD en|AL ALL en|AM AMD ru|AO AOA pt|AR ARS es|AT EUR de|AU AUD en|AW AWG en|AZ AZN en|
BA BAM en|BB BBD en|BD BDT en|BE EUR fr|BF XOF fr|BG BGN en|BH BHD en|BI BIF fr|BJ XOF fr|BM BMD en|BN BND en|BO BOB es|BR BRL pt|
BS BSD en|BT BTN en|BW BWP en|BY BYN ru|BZ BZD en|CA CAD en|CD CDF fr|CF XAF fr|CG XAF fr|CH CHF de|CI XOF fr|CL CLP es|CM XAF fr|
CN CNY zh|CO COP es|CR CRC es|CU CUP es|CV CVE pt|CY EUR en|CZ CZK en|DE EUR de|DJ DJF fr|DK DKK en|DM XCD en|DO DOP es|DZ DZD fr|
EC USD es|EE EUR en|EG EGP en|ER ERN en|ES EUR es|ET ETB en|FI EUR en|FJ FJD en|FM USD en|FR EUR fr|GA XAF fr|GB GBP en|GD XCD en|
GE GEL en|GH GHS en|GI GIP en|GL DKK en|GM GMD en|GN GNF fr|GQ XAF es|GR EUR en|GT GTQ es|GW XOF pt|GY GYD en|HK HKD zh|HN HNL es|
HR EUR en|HT HTG fr|HU HUF en|ID IDR en|IE EUR en|IL ILS en|IN INR en|IQ IQD en|IR IRR en|IS ISK en|IT EUR it|JM JMD en|JO JOD en|
JP JPY ja|KE KES en|KG KGS ru|KH KHR en|KI AUD en|KM KMF fr|KN XCD en|KP KPW ko|KR KRW ko|KW KWD en|KY KYD en|KZ KZT ru|LA LAK en|
LB LBP en|LC XCD en|LI CHF de|LK LKR en|LR LRD en|LS LSL en|LT EUR en|LU EUR fr|LV EUR en|LY LYD en|MA MAD fr|MC EUR fr|MD MDL en|
ME EUR en|MG MGA fr|MH USD en|MK MKD en|ML XOF fr|MM MMK en|MN MNT en|MO MOP zh|MR MRU fr|MT EUR en|MU MUR en|MV MVR en|MW MWK en|
MX MXN es|MY MYR en|MZ MZN pt|NA NAD en|NE XOF fr|NG NGN en|NI NIO es|NL EUR nl|NO NOK en|NP NPR en|NR AUD en|NZ NZD en|OM OMR en|
PA PAB es|PE PEN es|PG PGK en|PH PHP en|PK PKR en|PL PLN pl|PR USD es|PS ILS en|PT EUR pt|PW USD en|PY PYG es|QA QAR en|RO RON en|
RS RSD en|RU RUB ru|RW RWF en|SA SAR en|SB SBD en|SC SCR en|SD SDG en|SE SEK en|SG SGD en|SI EUR en|SK EUR en|SL SLE en|SM EUR it|
SN XOF fr|SO SOS en|SR SRD en|SS SSP en|ST STN pt|SV USD es|SY SYP en|SZ SZL en|TD XAF fr|TG XOF fr|TH THB en|TJ TJS ru|TL USD pt|
TM TMT ru|TN TND fr|TO TOP en|TR TRY tr|TT TTD en|TV AUD en|TW TWD zh|TZ TZS en|UA UAH en|UG UGX en|US USD en|UY UYU es|UZ UZS ru|
VA EUR it|VC XCD en|VE VES es|VN VND en|VU VUV en|WS WST en|XK EUR en|YE YER en|ZA ZAR en|ZM ZMW en|ZW USD en`;
const REGIONS = DATA.split('|').map(s => s.trim()).filter(Boolean).map(s => { const [cc, cur, l] = s.split(/\s+/); return { cc, cur, l }; });
const nameOf = (cc, lang = 'es') => { try { return new Intl.DisplayNames([lang], { type: 'region' }).of(cc) || cc; } catch { return cc; } };
const ES = REGIONS.find(r => r.cc === 'ES');

let cur = ES;
function set(cc) { cur = REGIONS.find(r => r.cc === String(cc || '').toUpperCase()) || ES; return cur.cc; }
// La de Windows (es-ES, en-US…); si no se sabe, España
function guess(locale) {
  const m = String(locale || '').match(/[-_]([A-Za-z]{2})$/);
  const r = m && REGIONS.find(x => x.cc === m[1].toUpperCase());
  return r ? r.cc : 'ES';
}
const cc = () => cur.cc;                                  // ES
const currency = () => cur.cur;                           // EUR
const lang = () => cur.l;                                 // es
const loc = () => `${cur.l}-${cur.cc}`;                   // es-ES (Xbox, Microsoft, Epic, GOG…)
const locLow = () => loc().toLowerCase();                 // es-es (PlayStation, Nintendo…)
// Epic solo tiene algunas: es-ES, fr, de, it, pt-BR…; las demás en inglés
const epic = () => ({ es: cur.cc === 'ES' ? 'es-ES' : 'es-MX', fr: 'fr', de: 'de', it: 'it', pt: 'pt-BR', pl: 'pl', ru: 'ru', ja: 'ja', ko: 'ko', zh: 'zh-CN', tr: 'tr' })[cur.l] || 'en-US';
// GOG: /es/, /fr/, /de/, /ru/, /pl/, /zh/…; las demás, /en/
const gog = () => (['es', 'fr', 'de', 'ru', 'pl', 'zh', 'pt'].includes(cur.l) ? cur.l : 'en');
// Nintendo Europa (searching.nintendo-europe.com/<l>/…): una por idioma de los suyos
const nin = () => (['es', 'en', 'fr', 'de', 'it', 'nl', 'pt', 'ru'].includes(cur.l) ? cur.l : 'en');
// ¿Esa clave se puede canjear aquí? Instant Gaming: lista de países permitidos y prohibidos de cada producto
// (algunas, como las tarjetas de Nintendo, traen ["worldwide"] en vez de países: valen en todos)
const igOk = (white, black) => (!white || !white.length || white.includes(cur.cc) || white.some(x => /^(worldwide|global|ww)$/i.test(x)))
  && !(black || []).includes(cur.cc);
// Instant Gaming: su web en ese idioma si la tiene; si no (chino, japonés, coreano, ruso, turco…), la inglesa
// (el usuario: «he puesto mi región China y no me salía ni una clave»: se buscaba en instant-gaming.com/zh/, que no existe)
const igLang = () => (['es', 'en', 'fr', 'de', 'it', 'pt', 'nl'].includes(cur.l) ? cur.l : 'en');
const enebaOk = () => false;   // (Eneba: quitada)
const list = () => REGIONS.map(r => ({ cc: r.cc, cur: r.cur }));
module.exports = { REGIONS, set, guess, cc, currency, lang, igLang, loc, locLow, epic, gog, nin, igOk, enebaOk, list, get: () => ({ cc: cur.cc, n: nameOf(cur.cc), cur: cur.cur }) };
