// Noticias (pestaña «Noticias»): de videojuegos, actualidad, deportes, política… de los periódicos y webs de tu región (Ajustes › Región),
// en su idioma. Salen de los RSS públicos que los propios medios ofrecen para esto: de cada noticia, el titular, unas líneas de resumen, la
// foto y el medio; al pulsarla se abre la noticia entera en su web. Se guardan 15 minutos para no pedirlas a cada rato.
// (09-12-2026, el usuario: «en vez de que si pongo China añades un apartado que es de China, lo que tienes que hacer es que todas las
// noticias sean de periódicos chinos, y así con todas las regiones; que carguen otra vez de internet si cambio de región (si se puede hacer
// y es legal)») cada país, sus medios en todos los temas que tengan; los países que no están aquí, los de su idioma (Latinoamérica, los
// latinoamericanos). Solo RSS que los medios dan para leerlos en lectores y apps: nada de buscadores (Bing, Google…) ni de medios vetados
// en la UE (RT, Sputnik, RIA Nóvosti, Izvestia, Lenta…). Todos comprobados el 09-12-2026 (que respondan y con noticias de ese día).
const EP = s => `https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/${s}`;
const UNI = c => `https://www.eluniversal.com.mx/arc/outboundfeeds/rss/${c ? 'category/' + c + '/' : ''}?outputType=xml`;
const CLA = s => `https://www.clarin.com/rss/${s}/`;
const IB = c => `https://www.infobae.com/arc/outboundfeeds/rss/${c ? 'category/' + c + '/' : ''}`;
const ET = s => `https://www.eltiempo.com/rss/${s}.xml`;
const LT = c => `https://www.latercera.com/arc/outboundfeeds/rss/${c ? 'category/' + c + '/' : ''}?outputType=xml`;
const ECP = c => `https://elcomercio.pe/arcio/rss/${c ? 'category/' + c + '/' : ''}`;
const NPR = n => `https://feeds.npr.org/${n}/rss.xml`;
const BBC = s => `https://feeds.bbci.co.uk/${s}/rss.xml`;
const CBC = s => `https://www.cbc.ca/webfeed/rss/rss-${s}`;
const ABC = n => `https://www.abc.net.au/news/feed/${n}/rss.xml`;
const HINDU = s => `https://www.thehindu.com/${s}/feeder/default.rss`;
const RTE = s => `https://www.rte.ie/feeds/rss/?index=/${s}/`;
const LM = s => `https://www.lemonde.fr/${s}/rss_full.xml`;
const TS = s => `https://www.tagesschau.de/${s}/index~rss2.xml`;
const SRF = s => `https://www.srf.ch/${s}`;
const ANSA = s => `https://www.ansa.it/sito/notizie/${s}/${s}_rss.xml`;
const RTP = s => `https://www.rtp.pt/noticias/rss${s ? '/' + s : ''}`;
const G1 = s => `https://g1.globo.com/rss/g1/${s ? s + '/' : ''}`;
const NHK = n => `https://news.web.nhk/n-data/conf/na/rss/cat${n}.xml`;
const YNA = c => `https://www.yna.co.kr/rss/${c}.xml`;
const CNS = c => `https://www.chinanews.com.cn/rss/${c}.xml`;
const RTHK = s => `https://rthk9.rthk.hk/rthk/news/rss/c_expressnews_${s}.xml`;
const CNA = s => `https://feeds.feedburner.com/rsscna/${s}`;
const LTN = s => `https://news.ltn.com.tw/rss/${s}.xml`;
const NTV = s => `https://www.ntv.com.tr/${s}.rss`;
const HUR = s => `https://www.hurriyet.com.tr/rss/${s}`;
const NOS = s => `https://feeds.nos.nl/${s}`;
const RMF = s => `https://www.rmf24.pl/${s ? s + '/' : ''}feed`;
// Webs de videojuegos de cada sitio
const GAMES = {
  es: [['3DJuegos', 'https://www.3djuegos.com/feedburner.xml'], ['Vandal', 'https://vandal.elespanol.com/xml.cgi'], ['Eurogamer.es', 'https://www.eurogamer.es/feed'], ['VidaExtra', 'https://www.vidaextra.com/feedburner.xml']],
  la: [['IGN Latinoamérica', 'https://latam.ign.com/feed.xml']],
  us: [['IGN', 'https://feeds.feedburner.com/ign/all'], ['Polygon', 'https://www.polygon.com/rss/index.xml'], ['GameSpot', 'https://www.gamespot.com/feeds/mashup/'], ['Kotaku', 'https://kotaku.com/rss']],
  gb: [['Eurogamer', 'https://www.eurogamer.net/feed'], ['Rock Paper Shotgun', 'https://www.rockpapershotgun.com/feed'], ['PC Gamer', 'https://www.pcgamer.com/rss/'], ['The Guardian', 'https://www.theguardian.com/games/rss']],
  fr: [['Jeuxvideo.com', 'https://www.jeuxvideo.com/rss/rss.xml'], ['Gamekult', 'https://www.gamekult.com/feed.xml']],
  de: [['Eurogamer.de', 'https://www.eurogamer.de/feed'], ['PC Games', 'https://www.pcgames.de/feed.cfm?menu_alias=home']],
  tw: [['巴哈姆特 GNN', 'https://gnn.gamer.com.tw/rss.xml'], ['4Gamers', 'https://www.4gamers.com.tw/rss/latest-news']],
};
// País → sus medios por tema («l»: su idioma; «up»: de dónde sacar videojuegos, tecnología, ciencia y cultura si no tiene propios).
// Las claves «XX-idioma» son para un país con más de un idioma, si Playnido está en ese (Canadá en francés, Suiza en francés…)
const C = {
  ES: { l: 'es', games: GAMES.es, world: [['El País', EP('portada')], ['20minutos', 'https://www.20minutos.es/rss/']],
    sport: [['Mundo Deportivo', 'https://www.mundodeportivo.com/rss/home.xml'], ['El País', EP('section/deportes/portada')]],
    politics: [['El País', EP('section/espana/portada')], ['20minutos', 'https://www.20minutos.es/rss/nacional/']], economy: [['El País', EP('section/economia/portada')]],
    tech: [['Xataka', 'https://www.xataka.com/feedburner.xml'], ['El País', EP('section/tecnologia/portada')]], science: [['El País', EP('section/ciencia/portada')]], culture: [['El País', EP('section/cultura/portada')]] },
  // (el resto de Latinoamérica)
  LA: { l: 'es', up: 'ES', games: GAMES.la, world: [['BBC News Mundo', BBC('mundo')], ['Infobae', IB('america')]], sport: [['Infobae', IB('deportes')]], tech: [['Infobae', IB('tecno')]], culture: [['Infobae', IB('cultura')]] },
  MX: { l: 'es', up: 'LA', world: [['El Universal', UNI('')]], politics: [['El Universal', UNI('nacion')]], economy: [['Expansión', 'https://expansion.mx/rss']], sport: [['El Universal', UNI('deportes')]],
    tech: [['Xataka México', 'https://www.xataka.com.mx/feedburner.xml'], ['El Universal', UNI('techbit')]], culture: [['El Universal', UNI('cultura')]] },
  AR: { l: 'es', up: 'LA', world: [['Clarín', CLA('lo-ultimo')], ['La Nación', 'https://www.lanacion.com.ar/arc/outboundfeeds/rss/?outputType=xml']], politics: [['Clarín', CLA('politica')], ['Infobae', IB('politica')]],
    economy: [['Clarín', CLA('economia')], ['Infobae', IB('economia')]], sport: [['Olé', 'https://www.ole.com.ar/rss/ultimas-noticias/'], ['Infobae', IB('deportes')]], tech: [['Clarín', CLA('tecnologia')], ['Infobae', IB('tecno')]],
    culture: [['Clarín', CLA('cultura')], ['Infobae', IB('cultura')]] },
  CO: { l: 'es', up: 'LA', world: [['El Tiempo', ET('colombia')]], politics: [['El Tiempo', ET('politica')]], economy: [['El Tiempo', ET('economia')]], sport: [['El Tiempo', ET('deportes')]], tech: [['El Tiempo', ET('tecnosfera')]], culture: [['El Tiempo', ET('cultura')]] },
  CL: { l: 'es', up: 'LA', world: [['La Tercera', LT('')], ['Cooperativa', 'https://www.cooperativa.cl/noticias/site/tax/port/all/rss_3___1.xml']], politics: [['La Tercera', LT('politica')]], sport: [['El Deportivo', LT('el-deportivo')]] },
  PE: { l: 'es', up: 'LA', world: [['El Comercio', ECP('')], ['RPP', 'https://rpp.pe/rss']], politics: [['El Comercio', ECP('politica')]], economy: [['El Comercio', ECP('economia')]], sport: [['Depor', ECP('deporte-total')]] },
  US: { l: 'en', games: GAMES.us, world: [['NPR', NPR(1001)], ['NBC News', 'https://feeds.nbcnews.com/nbcnews/public/news']], politics: [['NPR', NPR(1014)]], economy: [['NPR', NPR(1006)]],
    sport: [['CBS Sports', 'https://www.cbssports.com/rss/headlines/'], ['Yahoo Sports', 'https://sports.yahoo.com/rss/']], tech: [['The Verge', 'https://www.theverge.com/rss/index.xml'], ['Ars Technica', 'https://feeds.arstechnica.com/arstechnica/index'], ['NPR', NPR(1019)]],
    science: [['NPR', NPR(1007)]], culture: [['NPR', NPR(1008)]] },
  GB: { l: 'en', games: GAMES.gb, world: [['BBC News', BBC('news')]], politics: [['BBC News', BBC('news/politics')]], economy: [['BBC News', BBC('news/business')]], sport: [['BBC Sport', BBC('sport')]],
    tech: [['BBC News', BBC('news/technology')]], science: [['BBC News', BBC('news/science_and_environment')]], culture: [['BBC News', BBC('news/entertainment_and_arts')], ['The Guardian', 'https://www.theguardian.com/uk/culture/rss']] },
  IE: { l: 'en', up: 'GB', world: [['RTÉ News', RTE('news')]], economy: [['RTÉ News', RTE('news/business')]], sport: [['RTÉ Sport', RTE('sport')]] },
  CA: { l: 'en', up: 'US', world: [['CBC News', CBC('canada')]], politics: [['CBC News', CBC('politics')]], economy: [['CBC News', CBC('business')]], sport: [['CBC Sports', CBC('sports')]], tech: [['CBC News', CBC('technology')]], culture: [['CBC News', CBC('arts')]] },
  'CA-fr': { l: 'fr', up: 'FR', world: [['Radio-Canada', 'https://ici.radio-canada.ca/rss/4159']] },
  AU: { l: 'en', up: 'US', world: [['ABC News', ABC(51120)]], politics: [['ABC News', ABC(51892)]], sport: [['ABC Sport', ABC(45924)]] },
  IN: { l: 'en', up: 'US', world: [['The Hindu', HINDU('news/national')]], economy: [['The Hindu', HINDU('business')]], sport: [['The Hindu', HINDU('sport')]], tech: [['The Hindu', HINDU('sci-tech/technology')]],
    science: [['The Hindu', HINDU('sci-tech/science')]], culture: [['The Hindu', HINDU('entertainment')]] },
  FR: { l: 'fr', games: GAMES.fr, world: [['Le Monde', 'https://www.lemonde.fr/rss/une.xml'], ['France 24', 'https://www.france24.com/fr/rss']], politics: [['Le Monde', LM('politique')]], economy: [['Le Monde', LM('economie')]],
    sport: [['L’Équipe', 'https://dwh.lequipe.fr/api/edito/rss?path=/'], ['Le Monde', LM('sport')]], tech: [['Le Monde', LM('pixels')], ['Numerama', 'https://www.numerama.com/feed/']], science: [['Le Monde', LM('sciences')]], culture: [['Le Monde', LM('culture')]] },
  BE: { l: 'fr', up: 'FR', world: [['RTBF', 'https://rss.rtbf.be/article/rss/highlight_rtbf_info.xml'], ['Le Soir', 'https://www.lesoir.be/rss2/2/cible_principale'], ['La Libre', 'https://www.lalibre.be/arc/outboundfeeds/rss/?outputType=xml']],
    sport: [['DH Les Sports+', 'https://www.dhnet.be/arc/outboundfeeds/rss/section/sports/?outputType=xml']] },
  'BE-nl': { l: 'nl', up: 'NL', world: [['VRT NWS', 'https://www.vrt.be/vrtnws/nl.rss.articles.xml']] },
  DE: { l: 'de', games: GAMES.de, world: [['tagesschau', 'https://www.tagesschau.de/xml/rss2/']], politics: [['tagesschau', TS('inland')]], economy: [['tagesschau', TS('wirtschaft')]],
    sport: [['tagesschau', TS('sport')], ['kicker', 'https://newsfeed.kicker.de/news/aktuell']], tech: [['heise online', 'https://www.heise.de/rss/heise-atom.xml']], science: [['tagesschau', TS('wissen')]], culture: [['DER SPIEGEL', 'https://www.spiegel.de/kultur/index.rss']] },
  AT: { l: 'de', up: 'DE', world: [['ORF', 'https://rss.orf.at/news.xml'], ['DER STANDARD', 'https://www.derstandard.at/rss']], sport: [['ORF Sport', 'https://rss.orf.at/sport.xml']], tech: [['DER STANDARD', 'https://www.derstandard.at/rss/web']],
    science: [['ORF Science', 'https://rss.orf.at/science.xml']] },
  CH: { l: 'de', up: 'DE', world: [['SRF', SRF('news/bnf/rss/1646')]], economy: [['SRF', SRF('news/bnf/rss/1926')]], sport: [['SRF Sport', SRF('sport/bnf/rss/718')]] },
  'CH-fr': { l: 'fr', up: 'FR', world: [['RTS', 'https://www.rts.ch/info/?format=rss/news']] },
  IT: { l: 'it', games: [['Multiplayer.it', 'https://multiplayer.it/feed/rss/homepage/'], ['Spaziogames', 'https://www.spaziogames.it/feed']], world: [['ANSA', 'https://www.ansa.it/sito/ansait_rss.xml']], politics: [['ANSA', ANSA('politica')]],
    economy: [['ANSA', ANSA('economia')]], sport: [['ANSA', ANSA('sport')]], tech: [['ANSA', 'https://www.ansa.it/canale_tecnologia/notizie/tecnologia_rss.xml'], ['HDblog', 'https://www.hdblog.it/feed/']],
    science: [['ANSA', 'https://www.ansa.it/canale_scienza_tecnica/notizie/scienzaetecnica_rss.xml']], culture: [['ANSA', ANSA('cultura')]] },
  PT: { l: 'pt', games: [['Eurogamer.pt', 'https://www.eurogamer.pt/feed'], ['IGN Portugal', 'https://pt.ign.com/feed.xml']], world: [['RTP Notícias', RTP('')], ['Observador', 'https://observador.pt/feed/'], ['Público', 'https://feeds.feedburner.com/PublicoRSS']],
    politics: [['RTP Notícias', RTP('politica')]], economy: [['RTP Notícias', RTP('economia')]], sport: [['Record', 'https://www.record.pt/rss'], ['RTP Notícias', RTP('desporto')]], tech: [['Pplware', 'https://pplware.sapo.pt/feed/']], culture: [['RTP Notícias', RTP('cultura')]] },
  BR: { l: 'pt', games: [['IGN Brasil', 'https://br.ign.com/feed.xml']], world: [['g1', G1('')]], politics: [['g1', G1('politica')]], economy: [['g1', G1('economia')]], sport: [['ge', 'https://ge.globo.com/rss/ge/']],
    tech: [['g1', G1('tecnologia')], ['Tecmundo', 'https://rss.tecmundo.com.br/feed']], culture: [['g1', G1('pop-arte')]] },
  JP: { l: 'ja', games: [['4Gamer.net', 'https://www.4gamer.net/rss/index.xml'], ['GAME Watch', 'https://game.watch.impress.co.jp/data/rss/1.0/gmw/feed.rdf']],
    world: [['NHK', NHK(0)], ['NHK', NHK(6)], ['朝日新聞', 'https://www.asahi.com/rss/asahi/newsheadlines.rdf'], ['毎日新聞', 'https://mainichi.jp/rss/etc/mainichi-flash.rss']], politics: [['NHK', NHK(4)]], economy: [['NHK', NHK(5)]],
    sport: [['NHK', NHK(7)], ['毎日新聞', 'https://mainichi.jp/rss/etc/mainichi-sports.rss']], tech: [['ITmedia', 'https://rss.itmedia.co.jp/rss/2.0/itmedia_all.xml'], ['Impress Watch', 'https://www.watch.impress.co.jp/data/rss/1.0/ipw/feed.rdf'], ['GIGAZINE', 'https://gigazine.net/news/rss_2.0/']],
    science: [['NHK', NHK(3)]], culture: [['NHK', NHK(2)]] },
  KR: { l: 'ko', games: [['게임메카', 'https://www.gamemeca.com/rss.php'], ['인벤', 'https://www.inven.co.kr/webzine/news/rss.php']], world: [['연합뉴스', YNA('news')], ['연합뉴스', YNA('international')]], politics: [['연합뉴스', YNA('politics')]],
    economy: [['연합뉴스', YNA('economy')]], sport: [['연합뉴스', YNA('sports')]], tech: [['연합뉴스', YNA('industry')], ['ZDNet Korea', 'https://feeds.feedburner.com/zdkorea']], culture: [['연합뉴스', YNA('culture')]] },
  CN: { l: 'zh', games: [['机核', 'https://www.gcores.com/rss'], ['游研社', 'https://www.yystv.cn/rss/feed']], world: [['中国新闻网', CNS('importnews')], ['中国新闻网', CNS('world')]], politics: [['中国新闻网', CNS('china')]],
    economy: [['中国新闻网', CNS('finance')]], sport: [['中国新闻网', CNS('sports')]], tech: [['IT之家', 'https://www.ithome.com/rss/'], ['爱范儿', 'https://www.ifanr.com/feed'], ['少数派', 'https://sspai.com/feed']],
    science: [['中国新闻网', CNS('health')]], culture: [['中国新闻网', CNS('culture')]] },
  HK: { l: 'zh', up: 'TW', world: [['香港電台', RTHK('clocal')], ['明報', 'https://news.mingpao.com/rss/ins/s00001.xml'], ['香港電台', RTHK('cinternational')]], economy: [['香港電台', RTHK('cfinance')]], sport: [['香港電台', RTHK('csport')]],
    tech: [['unwire.hk', 'https://unwire.hk/feed/']] },
  TW: { l: 'zh', games: GAMES.tw, world: [['中央社', CNA('intworld')], ['自由時報', LTN('all')]], politics: [['中央社', CNA('politics')], ['自由時報', LTN('politics')]], economy: [['中央社', CNA('finance')], ['自由時報', LTN('business')]],
    sport: [['中央社', CNA('sport')], ['自由時報', LTN('sports')]], tech: [['中央社', CNA('technology')], ['TechNews 科技新報', 'https://technews.tw/feed/']], science: [['中央社', CNA('lifehealth')]], culture: [['中央社', CNA('culture')], ['自由時報', LTN('entertainment')]] },
  RU: { l: 'ru', games: [['StopGame', 'https://rss.stopgame.ru/rss_news.xml'], ['Игромания', 'https://www.igromania.ru/rss/news.rss']], world: [['Медуза', 'https://meduza.io/rss/all'], ['Новая газета Европа', 'https://novayagazeta.eu/feed/rss'], ['Би-би-си', BBC('russian')]],
    sport: [['Чемпионат', 'https://www.championat.com/rss/news/']], tech: [['3DNews', 'https://3dnews.ru/news/rss/'], ['Хабр', 'https://habr.com/ru/rss/news/?fl=ru']] },
  TR: { l: 'tr', games: [['Oyungezer', 'https://oyungezer.com.tr/rss']], world: [['Hürriyet', HUR('gundem')], ['NTV', NTV('gundem')], ['BBC News Türkçe', BBC('turkce')]], politics: [['NTV', NTV('turkiye')]], economy: [['Hürriyet', HUR('ekonomi')]],
    sport: [['Hürriyet', HUR('spor')]], tech: [['Webtekno', 'https://www.webtekno.com/rss.xml'], ['ShiftDelete.Net', 'https://shiftdelete.net/feed'], ['NTV', NTV('teknoloji')]] },
  NL: { l: 'nl', up: 'GB', world: [['NOS', NOS('nosnieuwsalgemeen')]], politics: [['NOS', NOS('nosnieuwspolitiek')]], economy: [['NOS', NOS('nosnieuwseconomie')]], sport: [['NOS Sport', NOS('nossportalgemeen')]],
    tech: [['NOS', NOS('nosnieuwstech')], ['NU.nl', 'https://www.nu.nl/rss/Tech']], science: [['NU.nl', 'https://www.nu.nl/rss/Wetenschap']], culture: [['NOS', NOS('nosnieuwscultuurenmedia')]] },
  PL: { l: 'pl', up: 'GB', games: [['GRYOnline.pl', 'https://www.gry-online.pl/rss/news.xml']], world: [['RMF24', RMF('')], ['TVN24', 'https://tvn24.pl/najnowsze.xml'], ['Polsat News', 'https://www.polsatnews.pl/rss/wszystkie.xml']],
    politics: [['RMF24', RMF('fakty/polska')]], economy: [['RMF24', RMF('ekonomia')]], sport: [['RMF24', RMF('sport')]], science: [['RMF24', RMF('nauka')]], culture: [['RMF24', RMF('kultura')]] },
};
// Los países que no están: los medios de su idioma (el de lib/region.js); los de habla hispana de América, los latinoamericanos
const LANG_HOME = { es: 'ES', en: 'GB', fr: 'FR', de: 'DE', it: 'IT', pt: 'PT', ja: 'JP', ko: 'KR', zh: 'HK', ru: 'RU', tr: 'TR', nl: 'NL', pl: 'PL' };
const LATAM = new Set(['BO', 'CR', 'CU', 'DO', 'EC', 'GT', 'HN', 'NI', 'PA', 'PR', 'PY', 'SV', 'UY', 'VE']);
// Temas de cada país (actualidad, política, economía, deportes): solo de sus medios; los demás (videojuegos, tecnología, ciencia, cultura)
// también de los de su zona o idioma («up»). Videojuegos y actualidad salen siempre
const OWN = new Set(['world', 'politics', 'economy', 'sport']);
const KINDS = ['games', 'world', 'sport', 'politics', 'economy', 'tech', 'science', 'culture'];
function home(cc) {
  cc = String(cc || '').toUpperCase();
  if (C[cc]) return cc;
  if (LATAM.has(cc)) return 'LA';
  let l = 'en'; try { const r = require('./region').REGIONS.find(x => x.cc === cc); if (r) l = r.l; } catch {}
  return LANG_HOME[l] || 'GB';
}
// De dónde sale cada tema: { key, src } (null: ese tema no sale en esa región)
function sources(kind, uiLang, cc) {
  if (!KINDS.includes(kind)) return null;
  const h = home(cc), v = C[h + '-' + String(uiLang || '').slice(0, 2)];
  const chain = [];
  if (v) chain.push([h + '-' + uiLang, v]);
  chain.push([h, C[h]]);
  if (!OWN.has(kind) || kind === 'world') {
    for (let up = (v && v.up) || C[h].up || LANG_HOME[C[h].l], n = 0; up && C[up] && n < 3; up = C[up].up, n++) if (!chain.some(([k]) => k === up)) chain.push([up, C[up]]);
    if (kind === 'games' || kind === 'world') chain.push(['GB', C.GB]);
  }
  for (const [k, c] of chain) if (c && c[kind]) return { key: k, src: c[kind] };
  return null;
}
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Playnido/1.0 (+https://playnido2.github.io/playnido/)';
const cache = new Map(), pending = new Map();

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', ndash: '–', mdash: '—', laquo: '«', raquo: '»', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', iexcl: '¡', iquest: '¿' };
// (un número que no es ningún carácter se quita: antes daba error y, por un titular, ese medio se quedaba sin ninguna noticia)
const chr = n => n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
const unent = s => String(s || '').replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => e[0] === '#' ? chr(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] ?? m);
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
  for (const r of pick) { const m = x.match(r); if (m) return unent(m[1]).replace(/^\/\//, 'https://').replace(/^http:/, 'https:').replace(/\/ace\/ws\/\d+\//, '/ace/ws/800/'); }
  return null;
}
function parse(xml, src) {
  const out = [];
  const items = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  for (const x of items) {
    const title = text(tag(x, 'title'));
    let link = text(tag(x, 'link')); if (!link) { const m = x.match(/<link[^>]+href="([^"]+)"/i); link = m ? unent(m[1]) : ''; }
    if (link.startsWith('//')) link = 'https:' + link;   // (enlaces «sin protocolo», como los de Oyungezer)
    if (!title || !/^https?:\/\//.test(link)) continue;
    let when = Date.parse(text(tag(x, 'pubDate') || tag(x, 'dc:date') || tag(x, 'updated') || tag(x, 'published'))) || 0;
    // (algunos medios ponen su hora local como si fuera la universal: unas horas «en el futuro» son «ahora»; días por delante, no es noticia)
    if (when > Date.now() + 12 * 36e5) continue; if (when > Date.now()) when = Date.now();
    let sum = text(tag(x, 'description') || tag(x, 'summary') || tag(x, 'content:encoded') || tag(x, 'content'));
    // (12-12-2026, revisión legal: Directiva 2019/790 art. 15, solo «extractos muy breves» de las publicaciones de prensa) 150 caracteres
    if (sum.length > 150) sum = sum.slice(0, 147).replace(/\s+\S*$/, '') + '…';   // (solo unas líneas: la noticia entera, en su web)
    let img = image(x), from = src;
    const ns = text(tag(x, 'News:Source')); if (ns) from = ns;
    const bi = (x.match(/<News:Image>([^<]+)<\/News:Image>/i) || [])[1]; if (bi) img = unent(bi).replace(/^http:/, 'https:') + '&w=800&h=450&c=14';
    const real = link.match(/[?&]url=([^&]+)/); if (/bing\.com\/news\/apiclick/.test(link) && real) { try { link = decodeURIComponent(real[1]); } catch {} }
    if (!from) try { from = new URL(link).hostname.replace(/^www\./, ''); } catch {}
    out.push({ title, link, when, sum, img, src: from });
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
async function list(kind, lang, cc, refresh=false) {
  // (los temas que tu región no tiene: null y esa fila no sale)
  const s = sources(kind, lang, cc); if (!s) return null;
  const src = s.src, k = kind + ':' + s.key, c = cache.get(k);
  if (pending.has(k)) return pending.get(k);
  if (c && Date.now() - c.t < (refresh ? 30e3 : 15 * 60e3)) return c.items;
  const job=collect(src,k,c).finally(()=>pending.delete(k));
  pending.set(k,job);
  return job;
}
async function collect(src,k,c){
  const res = await Promise.all(src.map(([s, u]) => feed(s, u).catch(() => [])));
  const seen = new Set(), items = [];
  // (de cada medio, por turnos y lo más nuevo primero: que no salgan veinte seguidas del mismo)
  const per = res.map(l => l.sort((a, b) => b.when - a.when));
  for (let i = 0; items.length < 60 && per.some(l => l[i]); i++) for (const l of per) { const it = l[i]; if (!it || items.length >= 60) continue; const key = it.title.toLowerCase(); if (seen.has(key)) continue; seen.add(key); items.push(it); }
  items.sort((a, b) => b.when - a.when);
  if (items.length) cache.set(k, { t: Date.now(), items });
  return items.length ? items : (c ? c.items : []);
}
module.exports = { list, sources, C };
