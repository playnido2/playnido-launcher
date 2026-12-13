// i18n.js — cambia al idioma elegido todo lo que sale en pantalla (Ajustes › Idioma; la primera vez, en los primeros pasos).
// La interfaz se escribe en español y aquí, antes de que se pinte, cada texto nuevo se cambia por el suyo (i18n-core.js). Se
// guarda el original de cada texto, así que al volver a español todo vuelve a como era sin tener que abrir otra vez nada.
(() => {
  const ATTRS = ['title', 'placeholder', 'aria-label'];
  const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'PRE']);
  const orig = new WeakMap();   // nodo de texto → el texto en español
  const puesto = new WeakMap(); // nodo de texto → lo que se le puso (para no traducir lo ya traducido)
  const attrOrig = new WeakMap();
  let tr = null, lang = 'es';

  const skip = n => { for (let e = n.parentNode; e && e.nodeType === 1; e = e.parentNode) { if (SKIP.has(e.tagName) || e.hasAttribute('data-noi18n') || e.isContentEditable) return true; } return false; };

  function texto(n) {
    const cur = n.nodeValue;
    if (puesto.get(n) === cur) return;
    orig.set(n, cur);
    if (!tr || !cur || skip(n)) { puesto.set(n, cur); return; }
    const r = tr.tKeep(cur);
    if (r != null && r !== cur) n.nodeValue = r;
    puesto.set(n, n.nodeValue);
  }
  function atributo(el, a) {
    const v = el.getAttribute(a);
    if (v == null) return;
    let m = attrOrig.get(el);
    if (!m) { m = {}; attrOrig.set(el, m); }
    if (m[a] && m[a].puesto === v) return;
    const o = v;
    let r = tr ? tr.t(o) : null;
    if (r == null) r = o;
    m[a] = { orig: o, puesto: r };
    if (r !== v) el.setAttribute(a, r);
  }
  function recorre(root) {
    if (!root) return;
    if (root.nodeType === 3) { texto(root); return; }
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
    if (root.nodeType === 1) { if (SKIP.has(root.tagName)) return; for (const a of ATTRS) if (root.hasAttribute(a)) atributo(root, a); }
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let n;
    while ((n = w.nextNode())) {
      if (n.nodeType === 3) texto(n);
      else { if (SKIP.has(n.tagName)) continue; for (const a of ATTRS) if (n.hasAttribute(a)) atributo(n, a); }
    }
  }
  const mira = muts => {
    for (const m of muts) {
      if (m.type === 'characterData') texto(m.target);
      else if (m.type === 'attributes') atributo(m.target, m.attributeName);
      else for (const n of m.addedNodes) recorre(n);
    }
  };
  const mo = new MutationObserver(mira);
  const observa = () => mo.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });

  // Cambiar de idioma: todo lo que hay en pantalla vuelve a su original y se traduce otra vez
  function set(l, dict) {
    lang = l || 'es';
    tr = lang === 'es' || !dict ? null : I18nCore(dict);
    document.documentElement.lang = lang;
    mo.disconnect();
    const w = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let n;
    while ((n = w.nextNode())) {
      if (n.nodeType === 3) { const o = orig.get(n); if (o != null && n.nodeValue === puesto.get(n)) n.nodeValue = o; puesto.delete(n); texto(n); }
      else { const m = attrOrig.get(n); if (m) for (const a of Object.keys(m)) if (n.getAttribute(a) === m[a].puesto) { n.setAttribute(a, m[a].orig); m[a].puesto = null; } for (const a of ATTRS) if (n.hasAttribute(a)) atributo(n, a); }
    }
    if (tr) observa();
  }

  window.i18n = {
    set,
    lang: () => lang,
    // traducir ya lo que se acaba de pintar, para medirlo con su texto de verdad (las pestañas se medían en español: en alemán la elegida salía cortada)
    now: () => mira(mo.takeRecords()),
    // un texto suelto (un aviso de Windows, el título de la ventana…)
    t: s => { if (!tr || s == null) return s; const r = tr.tKeep(String(s)); return r == null ? s : r; },
    // para fechas y horas
    loc: () => ({ en: 'en-GB', fr: 'fr-FR', de: 'de-DE', it: 'it-IT', pt: 'pt-BR', zh: 'zh-CN', ja: 'ja-JP', ko: 'ko-KR', tr: 'tr-TR', ru: 'ru-RU' })[lang] || 'es-ES',
  };

  // Lo elegido, ya al cargar (antes de pintar nada): se lo da el proceso principal
  try {
    const r = (window.nexo && window.nexo.i18n && window.nexo.i18n()) || (window.qc && window.qc.i18n && window.qc.i18n());
    if (r && r.lang && r.lang !== 'es') { lang = r.lang; tr = I18nCore(r.dict); document.documentElement.lang = lang; }
  } catch {}
  // (12-12-2026, «mejora la fluidez») en español no hay nada que traducir: no se vigila la página (repasaba cada cosa que se pintaba); al elegir otro idioma, set() la recorre entera
  if (document.documentElement && tr) { recorre(document.documentElement); observa(); }
})();
