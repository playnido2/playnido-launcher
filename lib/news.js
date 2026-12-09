// Noticias (pestaña «Noticias»): de videojuegos y de actualidad, en el idioma de Playnido. Salen de los RSS públicos que los propios
// medios ofrecen para esto: de cada noticia, el titular, unas líneas de resumen, la foto y el medio; al pulsarla se abre la noticia
// entera en su web. Se guardan 15 minutos para no pedirlas a cada rato.
const FEEDS = {
  games: {
    es: [['3DJuegos', 'https://www.3djuegos.com/feedburner.xml'], ['Vandal', 'https://vandal.elespanol.com/xml.cgi'], ['Eurogamer.es', 'https://www.eurogamer.es/feed'], ['VidaExtra', 'https://www.vidaextra.com/feedburner.xml']],
    en: [['IGN', 'https://feeds.feedburner.com/ign/all'], ['PC Gamer', 'https://www.pcgamer.com/rss/'], ['Eurogamer', 'https://www.eurogamer.net/feed'], ['GameSpot', 'https://www.gamespot.com/feeds/mashup/'], ['Polygon', 'https://www.polygon.com/rss/index.xml']],
    fr: [['Jeuxvideo.com', 'https://www.jeuxvideo.com/rss/rss.xml'], ['Gamekult', 'https://www.gamekult.com/feed.xml']],
    de: [['Eurogamer.de', 'https://www.eurogamer.de/feed']],
    pt: [['Eurogamer.pt', 'https://www.eurogamer.pt/feed']],
    ja: [['4Gamer.net', 'https://www.4gamer.net/rss/index.xml']],
    ko: [['게임메카', 'https://www.gamemeca.com/rss.php']],
    ru: [['StopGame', 'https://rss.stopgame.ru/rss_news.xml']],
  },
  world: {
    es: [['El País', 'https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/portada'], ['20minutos', 'https://www.20minutos.es/rss/']],
    en: [['BBC News', 'https://feeds.bbci.co.uk/news/rss.xml'], ['NPR', 'https://feeds.npr.org/1001/rss.xml']],
    fr: [['Le Monde', 'https://www.lemonde.fr/rss/une.xml'], ['France 24', 'https://www.france24.com/fr/rss']],
    de: [['tagesschau', 'https://www.tagesschau.de/xml/rss2/']],
    it: [['ANSA', 'https://www.ansa.it/sito/ansait_rss.xml']],
    pt: [['RTP Notícias', 'https://www.rtp.pt/noticias/rss']],
    zh: [['BBC 中文', 'https://feeds.bbci.co.uk/zhongwen/simp/rss.xml']],
    ja: [['NHK', 'https://www3.nhk.or.jp/rss/news/cat0.xml']],
    ko: [['연합뉴스', 'https://www.yna.co.kr/rss/news.xml']],
    tr: [['BBC Türkçe', 'https://feeds.bbci.co.uk/turkce/rss.xml']],
    ru: [['BBC Русская служба', 'https://feeds.bbci.co.uk/russian/rss.xml']],
  },
  // (el usuario: «pon noticias de todo tipo, deportes, política, etc.») cada tema con medios de cada idioma; si en un idioma no hay
  // ninguno, ese tema no sale (no se ponen en otro idioma)
  sport: {
    es: [['Marca', 'https://e00-marca.uecdn.es/rss/portada.xml'], ['El País', 'https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/section/deportes/portada']],
    en: [['BBC Sport', 'https://feeds.bbci.co.uk/sport/rss.xml']],
    fr: [['Le Monde', 'https://www.lemonde.fr/sport/rss_full.xml']],
    de: [['tagesschau', 'https://www.tagesschau.de/sport/index~rss2.xml']],
    it: [['ANSA', 'https://www.ansa.it/sito/notizie/sport/sport_rss.xml']],
    pt: [['RTP Notícias', 'https://www.rtp.pt/noticias/rss/desporto']],
  },
  politics: {
    es: [['El País', 'https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/section/espana/portada'], ['20minutos', 'https://www.20minutos.es/rss/nacional/']],
    en: [['BBC News', 'https://feeds.bbci.co.uk/news/politics/rss.xml']],
    fr: [['Le Monde', 'https://www.lemonde.fr/politique/rss_full.xml']],
    de: [['tagesschau', 'https://www.tagesschau.de/inland/index~rss2.xml']],
    it: [['ANSA', 'https://www.ansa.it/sito/notizie/politica/politica_rss.xml']],
    pt: [['RTP Notícias', 'https://www.rtp.pt/noticias/rss/politica']],
  },
  economy: {
    es: [['El País', 'https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/section/economia/portada']],
    en: [['BBC News', 'https://feeds.bbci.co.uk/news/business/rss.xml']],
    fr: [['Le Monde', 'https://www.lemonde.fr/economie/rss_full.xml']],
    de: [['tagesschau', 'https://www.tagesschau.de/wirtschaft/index~rss2.xml']],
    it: [['ANSA', 'https://www.ansa.it/sito/notizie/economia/economia_rss.xml']],
    pt: [['RTP Notícias', 'https://www.rtp.pt/noticias/rss/economia']],
  },
  tech: {
    es: [['Xataka', 'https://www.xataka.com/feedburner.xml'], ['El País', 'https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/section/tecnologia/portada']],
    en: [['BBC News', 'https://feeds.bbci.co.uk/news/technology/rss.xml']],
    fr: [['Le Monde', 'https://www.lemonde.fr/pixels/rss_full.xml']],
    de: [['heise online', 'https://www.heise.de/rss/heise-atom.xml']],
    it: [['ANSA', 'https://www.ansa.it/sito/notizie/tecnologia/tecnologia_rss.xml']],
  },
  science: {
    es: [['El País', 'https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/section/ciencia/portada']],
    en: [['BBC News', 'https://feeds.bbci.co.uk/news/science_and_environment/rss.xml']],
    fr: [['Le Monde', 'https://www.lemonde.fr/sciences/rss_full.xml']],
  },
  culture: {
    es: [['El País', 'https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/section/cultura/portada']],
    en: [['BBC News', 'https://feeds.bbci.co.uk/news/entertainment_and_arts/rss.xml']],
    fr: [['Le Monde', 'https://www.lemonde.fr/culture/rss_full.xml']],
  },
};
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Playnido/1.0 (+https://playnido2.github.io/playnido/)';
const cache = new Map();

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', ndash: '–', mdash: '—', laquo: '«', raquo: '»', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', iexcl: '¡', iquest: '¿' };
const unent = s => String(s || '').replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] ?? m);
const cdata = s => String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
const text = s => unent(cdata(s).replace(/<[^>]+>/g, ' ')).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const tag = (x, n) => { const m = x.match(new RegExp('<' + n + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + n + '>', 'i')); return m ? m[1] : ''; };

function image(x) {
  const pick = [
    /<media:content[^>]+url="([^"]+)"[^>]*(?:medium="image"|type="image)/i, /<media:content[^>]+(?:medium="image"|type="image[^"]*")[^>]*url="([^"]+)"/i,
    /<media:thumbnail[^>]+url="([^"]+)"/i, /<enclosure[^>]+url="([^"]+)"[^>]+type="image/i, /<enclosure[^>]+type="image[^"]*"[^>]+url="([^"]+)"/i,
    /<media:content[^>]+url="([^"]+\.(?:jpe?g|png|webp)[^"]*)"/i, /<img[^>]+src=["']([^"']+)["']/i, /&lt;img[^&]+src=&quot;([^&]+)&quot;/i,
  ];
  // (las de la BBC vienen a 240 px: se piden más grandes)
  for (const r of pick) { const m = x.match(r); if (m) return unent(m[1]).replace(/^http:/, 'https:').replace(/\/ace\/ws\/\d+\//, '/ace/ws/800/'); }
  return null;
}
function parse(xml, src) {
  const out = [];
  const items = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  for (const x of items) {
    const title = text(tag(x, 'title'));
    let link = text(tag(x, 'link')); if (!link) { const m = x.match(/<link[^>]+href="([^"]+)"/i); link = m ? unent(m[1]) : ''; }
    if (!title || !/^https?:\/\//.test(link)) continue;
    const when = Date.parse(text(tag(x, 'pubDate') || tag(x, 'dc:date') || tag(x, 'updated') || tag(x, 'published'))) || 0;
    let sum = text(tag(x, 'description') || tag(x, 'summary') || tag(x, 'content:encoded') || tag(x, 'content'));
    if (sum.length > 280) sum = sum.slice(0, 277).replace(/\s+\S*$/, '') + '…';   // (solo unas líneas: la noticia entera, en su web)
    out.push({ title, link, when, sum, img: image(x), src });
  }
  return out;
}
async function feed(src, url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/xml, text/xml, */*' }, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(r.status);
  const buf = Buffer.from(await r.arrayBuffer());
  const head = buf.slice(0, 200).toString('latin1'), enc = (head.match(/encoding=["']([\w-]+)/i) || [])[1] || (r.headers.get('content-type') || '').match(/charset=([\w-]+)/i)?.[1] || 'utf-8';
  let xml; try { xml = new TextDecoder(enc.toLowerCase()).decode(buf); } catch { xml = buf.toString('utf8'); }
  return parse(xml, src);
}
async function list(kind, lang) {
  if (!FEEDS[kind]) kind = 'games';
  // (videojuegos y actualidad, si no los hay en tu idioma, en inglés; los otros temas, solo en tu idioma: si no hay, null y no sale)
  if (kind !== 'games' && kind !== 'world' && !FEEDS[kind][lang]) return null;
  const L = FEEDS[kind][lang] ? lang : 'en';
  const k = kind + ':' + L, c = cache.get(k);
  if (c && Date.now() - c.t < 15 * 60e3) return c.items;
  const res = await Promise.all(FEEDS[kind][L].map(([s, u]) => feed(s, u).catch(() => [])));
  const seen = new Set(), items = [];
  // (de cada medio, por turnos y lo más nuevo primero: que no salgan veinte seguidas del mismo)
  const per = res.map(l => l.sort((a, b) => b.when - a.when));
  for (let i = 0; items.length < 60 && per.some(l => l[i]); i++) for (const l of per) { const it = l[i]; if (!it) continue; const key = it.title.toLowerCase(); if (seen.has(key)) continue; seen.add(key); items.push(it); }
  items.sort((a, b) => b.when - a.when);
  if (items.length) cache.set(k, { t: Date.now(), items });
  return items.length ? items : (c ? c.items : []);
}
module.exports = { list, FEEDS };
