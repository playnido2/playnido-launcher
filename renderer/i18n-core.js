// i18n-core.js — Playnido en otros idiomas: la tabla de traducción. La interfaz está escrita en español; con otro idioma, cada texto
// se busca en renderer/i18n/<idioma>.json ("texto en español": "translation"). Lo que cambia dentro de una frase (un nombre, un
// número…) va como {0}, {1}…: «Abriendo {0}…» → «Opening {0}…». Lo que no está en la tabla sale tal cual.
// Lo usan la ventana de Playnido y la del menú rápido (i18n.js, que cambia lo que sale en pantalla) y el proceso principal
// (las notificaciones), así que vale para el navegador y para Node.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.I18nCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const PH = /\{(\d+)\}/g;
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const norm = s => String(s).replace(/\s+/g, ' ').trim();

  return function make(dict) {
    const exact = new Map(), byHead = new Map(), loose = [];
    const cache = new Map();

    function addPattern(k, v) {
      // (una con huecos a los dos lados y casi nada fijo en medio -«{0} en {1}»- encajaba con cualquier frase que no estuviera en la
      // tabla y la dejaba a medias: «siguen on tu cuenta». Esas no se usan)
      if (/^\{\d+\}/.test(k) && /\{\d+\}$/.test(k) && k.replace(PH, '').replace(/[^A-Za-zÁÉÍÓÚáéíóúñÑ]/g, '').length < 4) return;
      // «{0} juegos · {1} completados» → /^(.+?) juegos · (.+?) completados$/ y, al traducir, cada hueco a su sitio
      const parts = k.split(/(\{\d+\})/).filter(p => p !== '');
      const order = [];
      let rx = '^';
      for (const p of parts) {
        const m = p.match(/^\{(\d+)\}$/);
        if (m) { order.push(+m[1]); rx += '(.+?)'; } else rx += esc(p);
      }
      const pat = { re: new RegExp(rx + '$'), order, v, n: k.replace(PH, '').length };
      const head = parts[0] && !/^\{\d+\}$/.test(parts[0]) ? parts[0] : '';
      if (head.length >= 3) { const h = head.slice(0, 3); if (!byHead.has(h)) byHead.set(h, []); byHead.get(h).push(pat); } else loose.push(pat);
    }

    function add(k, v) {
      if (!k || v == null) return;
      if (/\{\d+\}/.test(k)) addPattern(k, v); else if (!exact.has(k)) exact.set(k, v);
    }

    for (const k0 of Object.keys(dict || {})) {
      const v0 = dict[k0];
      if (typeof v0 !== 'string') continue;
      const k = norm(k0), v = v0;
      add(k, v);
      // «· Configuración {0} de {1}»: en pantalla a veces va pegado a otro trozo («Primeros pasos · Configuración 2 de 6»)
      if (/^· /.test(k) && /^· /.test(v)) add(k.slice(2), v.slice(2));
      // Un hueco al principio o al final suele ser HTML (un icono, un <b>…</b>): entonces en pantalla el texto sale sin él.
      // Se guarda también la frase sin ese hueco (si la traducción lo tiene en el mismo sitio): sin el de delante, sin el de
      // detrás y sin los dos
      const vari = (ks, vs, depth) => {
        if (depth > 3) return;
        const kl = ks.match(/^\{(\d+)\}\s*/), vl = vs.match(/^\{(\d+)\}\s*/);
        const kr = ks.match(/\s*\{(\d+)\}$/), vr = vs.match(/\s*\{(\d+)\}$/);
        const pon = (k2, v2) => { if (/[A-Za-zÁÉÍÓÚáéíóúñÑ]{2}/.test(k2.replace(PH, ''))) { add(norm(k2), v2.trim()); vari(k2, v2, depth + 1); } };
        if (kl && vl && kl[1] === vl[1]) pon(ks.slice(kl[0].length), vs.slice(vl[0].length));
        if (kr && vr && kr[1] === vr[1]) pon(ks.slice(0, -kr[0].length), vs.slice(0, -vr[0].length));
      };
      vari(k, v, 0);
    }
    // (cuando encajan varias, la que más texto fijo tiene: «7 jugando · 12 conectados · 17 en total» se quedaba con «{0} en total» y salía a medias)
    for (const l of [loose, ...byHead.values()]) l.sort((a, b) => b.n - a.n);

    function fill(pat, m) {
      return pat.v.replace(PH, (all, n) => {
        const i = pat.order.indexOf(+n);
        if (i < 0) return all;
        const g = m[i + 1];
        // el trozo variable también se traduce si se puede («{0} Primeros pasos{1}» con {1} = « · Configuración 2 de 6»)
        const e = g && g.length < 200 && norm(g) !== norm(m[0]) ? tKeep(g) : null;
        return e != null ? e : g;
      });
    }

    // La traducción de un texto, o null si no está en la tabla
    function t(s) {
      const key = norm(s);
      if (!key || !/[A-Za-zÁÉÍÓÚáéíóúñÑ¿¡]/.test(key)) return null;
      const e = exact.get(key);
      if (e != null) return e;
      if (cache.has(key)) return cache.get(key);
      let r = null;
      const list = byHead.get(key.slice(0, 3));
      if (list) for (const p of list) { const m = p.re.exec(key); if (m) { r = fill(p, m); break; } }
      if (r == null) for (const p of loose) { const m = p.re.exec(key); if (m) { r = fill(p, m); break; } }
      // «Steam · PS4 · Instalado»: trozos sueltos unidos con «·» (cada uno se traduce si está en la tabla)
      if (r == null && key.includes(' · ')) {
        let alguno = false;
        const partes = key.split(' · ').map(x => { const y = x ? t(x) : null; if (y != null) { alguno = true; return y; } return x; });
        if (alguno) r = partes.join(' · ');
      }
      if (cache.size > 5000) cache.clear();
      cache.set(key, r);
      return r;
    }
    // Con los espacios de alrededor como estaban (en pantalla, un texto pegado a un icono o a un <b>)
    function tKeep(s) {
      const r = t(s);
      if (r == null) return null;
      const a = s.match(/^\s*/)[0], b = s.match(/\s*$/)[0];
      return a + r + b;
    }
    return { t, tKeep, size: exact.size };
  };
});
