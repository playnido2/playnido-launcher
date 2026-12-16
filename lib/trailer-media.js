'use strict';

// Sólo los servidores de vídeo de las tiendas. Tanto el manifiesto como las
// rutas que declara y las peticiones del reproductor pasan por esta comprobación.
function mediaUrl(value, base) {
  if (!value || typeof value !== 'string') return null;
  try {
    const u = new URL(value.replace(/&amp;/g, '&'), base);
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
    if (/(^|\.)steamstatic\.com$/i.test(u.hostname) ||
        (u.hostname === 'cdn.trailers.xboxservices.com' && u.pathname.startsWith('/trailers/')) ||
        (u.hostname === 'cdn-dynmedia-1.microsoft.com' && u.pathname.startsWith('/is/content/microsoftassets/')) ||
        (u.hostname === 'vulcan.dl.playstation.net' && /\.mp4$/i.test(u.pathname))) return u.href;
  } catch {}
  return null;
}

const attrs = s => Object.fromEntries([...String(s).matchAll(/([\w:.-]+)\s*=\s*(["'])(.*?)\2/g)].map(m => [m[1], m[3]]));
function elements(xml, tag) {
  const re = new RegExp('<'+tag+'\\b([^>]*?)(?:\\s*\\/>|>([\\s\\S]*?)<\\/'+tag+'\\s*>)', 'gi');
  return [...xml.matchAll(re)].map(m => ({ a: attrs(m[1]), body: m[2] || '' }));
}
function duration(text) {
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?$/i.exec(text || '');
  return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
}
function baseOf(xml, fallback) {
  const base = xml.match(/<BaseURL\b[^>]*>([^<]+)<\/BaseURL>/i)?.[1]?.trim();
  return base ? mediaUrl(base, fallback) : fallback;
}
function trackOf(rep, template, base, total) {
  if (!base || !template) return null;
  const a = template.a;
  if (!a.media || !a.initialization || !/^[\w.-]+$/.test(rep.id || '')) return null;
  const scale = +(a.timescale || 1), start = +(a.startNumber ?? 1);
  if (!Number.isSafeInteger(scale) || scale < 1 || !Number.isSafeInteger(start) || start < 0) return null;
  const fill = (pattern, n, t) => {
    const p = pattern.replace(/\$(RepresentationID|Bandwidth|Number|Time)(?:%0(\d{1,2})d)?\$/g, (_, key, width) => {
      const val = { RepresentationID: rep.id, Bandwidth: rep.bandwidth, Number: n, Time: t }[key];
      return String(val).padStart(+width || 0, '0');
    });
    return p.includes('$') ? null : mediaUrl(p, base);
  };
  const init = fill(a.initialization, start, 0), segs = [];
  if (!init) return null;
  const timeline = elements(template.body, 'S').map(s => s.a);
  if (!timeline.length) timeline.push({ d: a.duration, r: -1 });
  let time = 0, elapsed = 0;
  // El límite también acota manifiestos incompletos o bucles r="-1".
  for (let i = 0; i < timeline.length && elapsed < total * scale && segs.length < 240; i++) {
    const s = timeline[i], d = +s.d, r = +(s.r || 0);
    if (s.t != null) time = +s.t;
    if (!Number.isSafeInteger(d) || d <= 0 || !Number.isSafeInteger(r) || r < -1 ||
        !Number.isSafeInteger(time) || time < 0) return null;
    const count = r < 0 ? Math.ceil((timeline[i+1]?.t != null ? +timeline[i+1].t - time : total * scale - elapsed) / d) : r + 1;
    for (let j = 0; j < count && elapsed < total * scale && segs.length < 240; j++) {
      const u = fill(a.media, start + segs.length, time);
      if (!u) return null;
      segs.push(u);
      elapsed += d;
      time += d;
    }
  }
  if (!segs.length) return null;
  return { mime: rep.mimeType, codecs: rep.codecs, height: +rep.height || null, init, segs };
}

// Steam suele indicar una duración fija. Xbox declara los intervalos reales
// (SegmentTimeline). En ambos casos los atributos pueden heredarse del grupo.
function parseDash(text, url, { maxHeight = 1080, seconds = 120, lang = 'es' } = {}) {
  if (!mediaUrl(url) || typeof text !== 'string' || text.length > 1024 * 1024) return null;
  const xml = text.replace(/<!--[\s\S]*?-->/g, '').replace(/<(\/?)\w+:/g, '<$1');
  const head = attrs(xml.match(/<MPD\b([^>]*)>/i)?.[1]);
  const period = elements(xml, 'Period')[0] || { a: {}, body: xml };
  const total = Math.min(seconds, duration(period.a.duration) || duration(head.mediaPresentationDuration) || seconds);
  const top = baseOf(xml.split(/<Period\b/i)[0], url);
  const root = baseOf(period.body.split(/<AdaptationSet\b/i)[0], top);
  if (!top || !root) return null;
  const tracks = { video: [], audio: [] };
  for (const set of elements(period.body, 'AdaptationSet')) {
    if (/<ContentProtection\b/i.test(set.body)) continue;
    const prefix = set.body.split(/<Representation\b/i)[0];
    const folder = baseOf(prefix, root);
    if (!folder) continue;
    const inherited = elements(prefix, 'SegmentTemplate')[0];
    for (const r of elements(set.body, 'Representation')) {
      const rep = { ...set.a, ...r.a };
      const type = rep.contentType || rep.mimeType?.split('/')[0];
      if (type !== 'video' && type !== 'audio') continue;
      rep.mimeType ||= type + '/mp4';
      if (rep.mimeType !== type + '/mp4' || !/^[a-z0-9._-]{1,60}$/i.test(rep.codecs || '')) continue;
      const own = elements(r.body, 'SegmentTemplate')[0];
      const template = own && inherited ? { a: { ...inherited.a, ...own.a }, body: own.body.trim() || inherited.body } : own || inherited;
      const track = trackOf(rep, template, baseOf(r.body, folder), total);
      if (!track) continue;
      tracks[type].push({ track, height: +rep.height || 0, rate: +rep.bandwidth || 0, local: rep.lang?.split('-')[0] === lang });
    }
  }
  const videos = tracks.video.sort((a,b) => b.height - a.height || b.rate - a.rate);
  const video = (videos.find(t => t.height <= maxHeight) || videos.at(-1))?.track;
  if (!video) return null;
  const backup = videos.find(t => t.height > 0 && t.height <= 720 && t.height < video.height)?.track;
  const audio = tracks.audio.sort((a,b) => Number(b.local) - Number(a.local) || b.rate - a.rate)[0]?.track || null;
  return { video, audio, ...(backup ? { backup } : {}) };
}

module.exports = { mediaUrl, parseDash };
