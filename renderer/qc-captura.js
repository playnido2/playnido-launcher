// Menú rápido › Consola: los ajustes de Playnido Capture (capturadora o Remote Play) sin salir del menú rápido.
// (13-12-2026, el usuario: «Integrar los menus de la app de la capturadora y remoteplay a menu rapido del launcher, es decir que se pueda
// configurar todo (lo del vfg y todo eso y que aparezca ahi que juego es y todo eso) dentro del apartado del menu rapido»)
// Las filas son las del menú de la propia consola (las lee y las cambia ella: lib/ce.js orden / OrdenesPlaynido.cs), con sus nombres,
// valores y explicaciones: lo que la consola no deja elegir ahora no sale o sale con su motivo. Como en su menú, nada cambia hasta «Aplicar»:
// mientras se elige, cada cambio se prueba (la consola dice cómo queda: elegir VFG trae su multiplicador) y «Aplicar» lo pone todo a la vez
// y vuelve a la imagen. RTX HDR y la nitidez (para todos los juegos, en el .ini) se guardan al momento y valen al volver a abrir la consola.
// Lo usa renderer/qc.js: QCAP.body() dentro de la tarjeta «Consola», QCAP.load() al verla y QCAP.act() para sus botones (cap…).
(() => {
  const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const I = n => (window.ICONS && ICONS[n]) || '';
  const btn = (txt, act, cls, ico) => `<button class="b f ${cls || ''}" data-a="${esc(act)}">${ico ? I(ico) : ''}${txt}</button>`;
  // (msg: [texto, lo que dice la consola]: cada trozo en su elemento, que la traducción busca la frase entera)
  let st = null, glob = null, cambios = [], busy = false, msg = null, gNota = false, gen = 0;
  const FUENTE = { cap: 'Capturadora', ps5: 'PS5 Remote Play', ps5app: 'PS5 Remote Play', xbox: 'Xbox Remote Play' };
  const sec = s => { s = String(s || '').toLowerCase(); return s.charAt(0).toUpperCase() + s.slice(1); };
  const juego = j => String(j || '').replace(/^(PS5|PS4|Xbox|Switch 2|Switch|Consola)\s*:\s*/i, '');
  const redraw = () => { try { if (typeof window.redraw === 'function') window.redraw('ce'); } catch {} };
  function pide(a) { return window.qc.call('cap', a); }
  function toma(r) {
    if (!r) return;
    if (r.error) msg = ['No se ha podido:', r.error];
    if (r.e !== undefined) st = r.e || st || false;
    if (r.globales) glob = r.globales;
  }
  async function load() {
    const g = ++gen;
    st = null; glob = null; cambios = []; busy = false; msg = null; gNota = false;
    const r = await pide({ op: 'estado' });
    if (g !== gen) return;
    toma(r); if (r && !r.e && !r.error) st = false;
    redraw();
  }
  // (13-12-2026, el usuario: «estando en el GTA 6 he abierto el menú y al volver al menú de la PS5 seguía sin cambiarse al modo menú home hasta
  // que he cerrado y abierto el menú rápido») con la tarjeta a la vista, lo que dice la consola se vuelve a mirar cada poco: juego o menú de la
  // consola, sus filas y botones. Sin cambios a medio elegir (eso no se pisa)
  let vivoBusy = false;
  async function vivo() {
    if (busy || vivoBusy || cambios.length || !st) return;
    vivoBusy = true; const g = gen;
    try {
      const r = await pide({ op: 'estado' });
      if (g !== gen || busy || cambios.length || !r || r.error || !r.e) return;
      const a = JSON.stringify([st.enMenu, st.juego, st.fuente, (st.filas || []).map(f => [f.id, f.sel, f.activa]), st.botones, st.puede, st.porque]),
        b = JSON.stringify([r.e.enMenu, r.e.juego, r.e.fuente, (r.e.filas || []).map(f => [f.id, f.sel, f.activa]), r.e.botones, r.e.puede, r.e.porque]);
      if (r.globales) glob = r.globales;
      if (a !== b) { st = r.e; redraw(); }
    } catch {} finally { vivoBusy = false; }
  }
  // Un paso a la izquierda o a la derecha en una fila (salta lo que la consola no deja elegir)
  async function paso(id, d) {
    if (busy || !st) return;
    const f = (st.filas || []).find(x => x.id === id); if (!f || !f.activa) return;
    let i = f.sel;
    for (let k = 0; k < f.vals.length; k++) { i = (i + d + f.vals.length) % f.vals.length; if (!f.bloq[i]) break; }
    if (i === f.sel) { window.sfx && sfx('error'); return; }
    cambios = cambios.filter(c => c[0] !== id).concat([[id, f.vals[i]]]);
    f.sel = i; busy = true; redraw();
    const g = gen, r = await pide({ op: 'probar', pares: cambios });
    if (g !== gen) return;
    busy = false; toma(r);
    // (lo que ya está como estaba, fuera de la lista: «Aplicar» sale solo si queda algo distinto)
    if (st && st.filas) cambios = cambios.filter(c => { const x = st.filas.find(y => y.id === c[0]); return x && x.sel !== x.orig; });
    redraw();
  }
  async function aplicar() {
    if (busy || !cambios.length) return;
    busy = true; msg = ['Aplicando…']; redraw();
    const g = gen, r = await pide({ op: 'set', pares: cambios });
    if (g !== gen) return;
    busy = false; toma(r);
    const res = st && st.res || '';
    if (/^ok/.test(res)) { cambios = []; msg = ['Hecho']; }
    else msg = res.startsWith('espera') ? ['Ahora no se puede:', res.replace(/^espera:\s*/, '')] : res.startsWith('no') ? ['No se ha podido:', res.replace(/^no:\s*/, '')] : r && r.error ? msg : ['La consola no ha contestado'];
    redraw();
  }
  async function global(id, d) {
    const g = (glob || []).find(x => x.id === id); if (!g || busy) return;
    const i = (g.vals.indexOf(g.val) + d + g.vals.length) % g.vals.length;
    busy = true; const r = await pide({ op: 'global', id, v: g.vals[i] }); busy = false;
    toma(r); if (!r || !r.error) gNota = true;
    redraw();
  }
  // (13-12-2026: el menú de la consola ya no sale -main.js CE_MENU_PLAYNIDO-: lo que solo estaba allí, aquí) el botón PS de la PS5 con su Remote
  // Play: «Inicio de la PS5» y «Centro de control de la PS5» (la consola dice cuáles hay ahora: st.botones); el menú se cierra y vuelve la imagen
  async function boton(id) {
    if (busy) return;
    busy = true; msg = null; redraw();
    const g = gen, r = await pide({ op: 'boton', id });
    if (g !== gen) return;
    busy = false; toma(r);
    // (el botón PS cambia de juego a menú: se mira otra vez en cuanto la consola lo note)
    setTimeout(vivo, 1200); setTimeout(vivo, 3500);
    const res = st && st.res || '';
    if (!/^ok/.test(res)) msg = res.startsWith('no') ? ['No se ha podido:', res.replace(/^no:\s*/, '')] : r && r.error ? msg : ['La consola no ha contestado'];
    redraw();
  }
  function fila(f, act) {
    const v = f.txts[f.sel] != null ? f.txts[f.sel] : f.vals[f.sel];
    const cambiada = f.sel !== f.orig && f.orig !== undefined;
    const bq = f.bloq && f.bloq[f.sel];
    const sub = [f.nota, f.linea, bq].filter(Boolean).map(esc).join(' · ');
    // (13-12-2026, el usuario: «mejora la manera de desplazarse en los ajustes de consola del menú rápido») cada ajuste es UNA fila: ▲ ▼ de
    // una a otra, ◀ ▶ cambian su valor (renderer/qc.js move, data-stp), Ⓐ el siguiente. Antes cada fila tenía dos botones y se iba de botón en botón
    const t = `<span class="t"><span class="n">${esc(f.id === 'modo' && f.nombre === 'Modo' ? 'Captura' : f.nombre)}</span>${sub ? `<span class="s">${sub}</span>` : ''}</span>`;
    if (f.activa === false) return `<div class="wrow">${t}<span class="wb"><span class="pfv"><b>${esc(v)}</b></span></span></div>`;
    return `<button class="wrow f stp${cambiada ? ' chg' : ''}" data-a="${esc(act + '|' + f.id + '|1')}" data-stp="${esc(act + '|' + f.id)}">${t}<span class="wb">` +
      `<span class="chev" data-d="-1">${I('chevron-left')}</span><span class="pfv"><b>${esc(v)}</b>${cambiada ? ' •' : ''}</span><span class="chev" data-d="1">${I('chevron-right')}</span></span></button>`;
  }
  function body() {
    if (st === null) return '<p class="muted">Mirando los ajustes de la consola…</p>';
    if (st === false) return '<p class="muted">Esta versión de la consola no deja cambiar sus ajustes desde aquí: hazlo en su menú (un toque al botón central con la imagen delante).</p>';
    const head = `<div class="sub"><span>${esc(FUENTE[st.fuente] || 'Consola')}</span> · ${st.enMenu ? '<span>En el menú de la consola</span>' : st.juego ? '<span>Juego:</span> <b>' + esc(juego(st.juego)) + '</b>' : '<span>Juego sin reconocer</span>'}</div>`;
    let h = '', last = null;
    for (const f of (st.filas || []).filter(x => x.id !== 'de_vignette')) {   // (13-12-2026: De-Vignette quitado; una consola de antes aún la da)
      if (f.seccion !== last) { last = f.seccion; h += `<div class="sub" style="margin:1.2vh 0 .4vh">${esc(sec(f.seccion))}</div>`; }
      h += fila(f, 'capF');
    }
    if (glob && glob.length) {
      h += `<div class="sub" style="margin:1.2vh 0 .4vh">Para todos los juegos</div>` + glob.map(g => fila({ id: g.id, nombre: g.nombre, vals: g.vals, txts: g.txts, sel: g.vals.indexOf(g.val), orig: g.vals.indexOf(g.val), bloq: [] }, 'capG')).join('');
      if (gNota) h += '<p class="muted">Guardado: se nota la próxima vez que se abra la consola.</p>';
    }
    const why = st.enMenu ? '<span>Los ajustes de imagen se cambian dentro de cada juego.</span>' : st.puede === 'si' ? '' : st.porque ? '<span>Ahora no se puede aplicar:</span> <span>' + esc(st.porque) + '</span>' : '';
    const bts = (st.botones || []).length ? `<div class="row" style="margin-top:1vh">${st.botones.map(b => btn(esc(b.nombre), 'capB|' + b.id, '', 'gamepad-2')).join('')}</div>` : '';
    const pie = cambios.length ? `<div class="row" style="margin-top:1vh">${btn(busy ? 'Aplicando…' : 'Aplicar', 'capApply', 'p', 'check')}${btn('Descartar', 'capUndo', '', 'x')}</div>` : '';
    return head + (why ? `<p class="muted">${why}</p>` : '') + (msg ? `<p class="muted">${msg.map(x => `<span>${esc(x)}</span>`).join(' ')}</p>` : '') + pie + bts +
      `<div class="body"><div class="scroll"><div class="list">${h || '<span class="muted">Nada que ajustar ahora.</span>'}</div></div></div>`;
  }
  // true si el botón era suyo
  function act(k, v, w) {
    if (k === 'capF') { paso(v, +w); return true; }
    if (k === 'capG') { global(v, +w); return true; }
    if (k === 'capApply') { aplicar(); return true; }
    if (k === 'capUndo') { load(); return true; }
    if (k === 'capB') { boton(v); return true; }
    return false;
  }
  window.QCAP = { load, body, act, vivo };
})();
