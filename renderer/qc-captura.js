// Menú rápido › Consola: los ajustes de Playnido Capture (capturadora o Remote Play) sin salir del menú rápido.
// (13-12-2026, el usuario: «Integrar los menus de la app de la capturadora y remoteplay a menu rapido del launcher, es decir que se pueda
// configurar todo (lo del vfg y todo eso y que aparezca ahi que juego es y todo eso) dentro del apartado del menu rapido»)
// Las filas son las del menú de la propia consola (las lee y las cambia ella: lib/ce.js orden / OrdenesPlaynido.cs), con sus nombres,
// valores y explicaciones: lo que la consola no deja elegir ahora no sale o sale con su motivo. Como en su menú, nada cambia hasta «Aplicar»:
// mientras se elige, cada cambio se prueba (la consola dice cómo queda: elegir VFG trae su multiplicador) y «Aplicar» lo pone todo a la vez
// y vuelve a la imagen. RTX HDR se guarda al momento y se aplica al volver a abrir la consola.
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
  async function pide(a) {
    try { return await window.qc.call('cap', a) || { error: 'La consola no ha contestado' }; }
    catch (e) { return { error: e?.message || 'La consola no ha contestado' }; }
  }
  function toma(r) {
    if (!r) return;
    if (r.error) msg = ['No se ha podido:', r.error];
    if (r.e) st = r.e;
    if (r.globales) glob = r.globales;
  }
  // El modelo puede cambiar el origen de la fila de FG cuando cambian los
  // FPS de captura. Mantener el tipo elegido al reconstruir la orden.
  function validos(pares, retry = false) {
    const modo = st.filas.find(x => x.id === 'modo');
    return pares.filter(([key, val]) => {
      const row = st.filas.find(x => x.id === key);
      return row && row.activa !== false && row.vals[row.sel] === val &&
        (retry || row.sel !== row.orig || (key === 'tipo' && modo && modo.sel !== modo.orig));
    });
  }
  let alert = null;
  function notice(data) { alert = data; redraw(); }
  async function load(data = null) {
    alert = data;
    const g = ++gen;
    st = null; glob = null; cambios = []; busy = false; msg = null; gNota = false;
    const retry = data?.retry;
    const r = await pide(retry?.length ? { op: 'probar', pares: retry } : { op: 'estado' });
    if (g !== gen) return;
    if (r.restore) return load(r.restore);
    toma(r); if (!r.e) st = false;
    if (retry && st?.filas && r.e?.res === 'probado') {
      cambios = validos(retry, true);
    }
    redraw();
  }
  // (13-12-2026, el usuario: «estando en el GTA 6 he abierto el menú y al volver al menú de la PS5 seguía sin cambiarse al modo menú home hasta
  // que he cerrado y abierto el menú rápido») con la tarjeta a la vista, lo que dice la consola se vuelve a mirar cada poco: juego o menú de la
  // consola, sus filas y botones. Sin cambios a medio elegir (eso no se pisa)
  let vivoBusy = false;
  async function vivo() {
    if (busy || vivoBusy || cambios.length || st === null) return;
    vivoBusy = true; const g = gen;
    try {
      const r = await pide({ op: 'estado' });
      if (g !== gen || busy || cambios.length || !r) return;
      if (r.restore) return load(r.restore);
      if (r.error || !r.e) {
        if (st?.res === 'aplicando') { st = false; toma(r); redraw(); }
        return;
      }
      const key = e => JSON.stringify([e.res === 'aplicando', e.enMenu, e.juego, e.fuente, e.filas, e.botones, e.puede, e.porque]);
      const changed = !st || key(st) !== key(r.e) || (r.globales && JSON.stringify(glob) !== JSON.stringify(r.globales));
      if (r.globales) glob = r.globales;
      if (changed) { if (st?.juego !== r.e.juego || r.e.enMenu) alert = null; st = r.e; msg = null; redraw(); }
    } catch {} finally { vivoBusy = false; }
  }
  // Un paso a la izquierda o a la derecha en una fila (salta lo que la consola no deja elegir)
  async function paso(id, d) {
    if (busy || !st) return;
    const f = (st.filas || []).find(x => x.id === id); if (!f || !f.activa) return;
    if (!Array.isArray(f.vals) || !f.vals.length || ![-1, 1].includes(d)) return;
    let i = f.sel;
    for (let k = 0; k < f.vals.length; k++) { i = (i + d + f.vals.length) % f.vals.length; if (!f.bloq?.[i]) break; }
    if (i === f.sel) { window.sfx && sfx('error'); return; }
    const previous = cambios, before = f.sel;
    // El motor evalúa los pares en orden. Primero modo y tecnología, después sus opciones.
    const order = new Map(st.filas.map((row, index) => [row.id, index + 4]));
    ['cap','modo','fg','tipo'].forEach((key, index) => order.set(key, index));
    cambios = cambios.filter(c => c[0] !== id).concat([[id, f.vals[i]]]).sort((a, b) => order.get(a[0]) - order.get(b[0]));
    msg = null;
    f.sel = i; busy = true; redraw();
    const g = gen, r = await pide({ op: 'probar', pares: cambios });
    if (g !== gen) return;
    busy = false;
    if (r.error || !r.e?.filas || (r.e.res && !/^(probado|ok)/.test(r.e.res))) {
      f.sel = before; cambios = previous;
      msg = [r.error || r.e?.res || 'La consola no ha contestado'];
    } else {
      toma(r);
      cambios = validos(cambios);
    }
    redraw();
  }
  async function aplicar() {
    if (busy || !cambios.length) return;
    busy = true; msg = ['Aplicando…']; redraw();
    const g = gen, r = await pide({ op: 'set', pares: cambios });
    if (g !== gen) return;
    busy = false; toma(r);
    const res = !r.error && r.e?.res || '';
    if (/^(ok|sin cambios)/.test(res)) { cambios = []; msg = ['Hecho']; alert = null; }
    else msg = res.startsWith('espera') ? ['Ahora no se puede:', res.replace(/^espera:\s*/, '')] : res.startsWith('no') ? ['No se ha podido:', res.replace(/^no:\s*/, '')] : r && r.error ? msg : ['La consola no ha contestado'];
    redraw();
  }
  async function global(id, d) {
    const g = (glob || []).find(x => x.id === id); if (!g || busy) return;
    const i = (g.vals.indexOf(g.val) + d + g.vals.length) % g.vals.length;
    busy = true;
    const token = gen, r = await pide({ op: 'global', id, v: g.vals[i] });
    if (token !== gen) return;
    busy = false;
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
    const res = !r.error && r.e?.res || '';
    if (!/^ok/.test(res)) msg = res.startsWith('no') ? ['No se ha podido:', res.replace(/^no:\s*/, '')] : r && r.error ? msg : ['La consola no ha contestado'];
    redraw();
  }
  function fila(f, act) {
    const v = f.txts?.[f.sel] ?? f.vals[f.sel];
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

  function warning() {
    if (!alert || st.enMenu) return '';
    const mul = st.filas?.find(f => f.id === 'efgmul' && f.activa !== false);
    const rt = st.filas?.find(f => f.id === 'rtq' && f.activa !== false);
    const title = alert.error ? 'No se pudo aplicar el perfil' :
      alert.fps > 0 ? `${alert.fps} de ${alert.target} FPS` : `No se alcanzan los ${alert.target} FPS`;
    const tip = alert.error || (rt
      ? 'Baja la intensidad de Nido RT o desactiva los reflejos. Pulsa Aplicar para volver a medir.'
      : mul && Number(mul.vals[mul.orig ?? mul.sel]) > 2
        ? 'Reduce los efectos para mantener el objetivo. Si prefieres menos FPS, baja el multiplicador de Nido FG. Pulsa Aplicar para volver a medir.'
        : 'Reduce la resolución o los efectos y pulsa Aplicar para volver a medir.');
    return `<div class="capNotice" role="alert">${I('alert-triangle') || I('activity')}<div><b>${esc(title)}</b><span>${esc(tip)}</span></div></div>`;
  }
  function perfilFg() {
    if (st.enMenu || st.res === 'aplicando' || !Array.isArray(st.filas)) return '';
    const row = id => st.filas.find(f => f.id === id && f.activa !== false);
    const val = f => f?.vals?.[f.sel], txt = f => f?.txts?.[f.sel];
    const fg = row('fg'), tipo = row('tipo');
    if (!fg || (val(fg) !== '0' && !tipo)) return '';
    const key = val(tipo);
    let name = 'Sin generación';
    if (val(fg) !== '0') {
      name = key === 'efg' ? 'Nido FG' : txt(tipo);
      if (!name) return '';
      const mult = val(row(key === 'efg' ? 'efgmul' : 'fsrmul'));
      if (['efg','vfg','fsr'].includes(key) && /^[234]$/.test(mult)) name += ' ×' + mult;
      const mode = key === 'efg' && txt(row('efglat'));
      if (mode) name += ' · ' + mode;
    }
    const pending = cambios.some(([k]) => ['modo','fg','tipo','efgmul','efglat','fsrmul'].includes(k));
    return '<span class="capFg"><span>' + (pending ? 'Al aplicar' : 'Perfil') + '</span> <b>' + esc(name) + '</b></span>';
  }
  function body() {
    if (st === null) return '<p class="muted">Mirando los ajustes de la consola…</p>';
    if (st === false) return `<p class="muted">${msg ? msg.map(esc).join(' ') : 'Esperando los ajustes de la consola…'}</p><div class="row">${btn('Reintentar', 'capUndo', '', 'refresh-cw')}</div>`;
    const head = `<div class="sub capSource"><span>${esc(FUENTE[st.fuente] || 'Consola')}</span> · ${st.enMenu ? '<span>En el menú de la consola</span>' : st.juego ? '<b>' + esc(juego(st.juego)) + '</b>' : '<span>Juego sin reconocer</span>'}${perfilFg()}</div>`;
    if (st.res === 'aplicando') return head + '<p class="muted" role="status">Comprobando los ajustes en la imagen del juego…</p>';
    let h = '', last = null;
    for (const f of (st.filas || []).filter(x => x.id !== 'de_vignette' && x.vals?.length)) {   // (13-12-2026: De-Vignette quitado; una consola de antes aún la da)
      if (f.seccion !== last) { last = f.seccion; h += `<div class="sub capGroup">${esc(sec(f.seccion))}</div>`; }
      h += fila(f, 'capF');
    }
    if (glob && glob.length) {
      h += `<div class="sub capGroup">Para todos los juegos</div>` + glob.map(g => fila({ id: g.id, nombre: g.nombre, vals: g.vals, txts: g.txts, sel: g.vals.indexOf(g.val), orig: g.vals.indexOf(g.val), bloq: [] }, 'capG')).join('');
      if (gNota) h += '<p class="muted">Guardado: se nota la próxima vez que se abra la consola.</p>';
    }
    const why = st.enMenu ? '<span>Los ajustes de imagen se cambian dentro de cada juego.</span>' : st.puede === 'si' ? '' : st.porque ? '<span>Ahora no se puede aplicar:</span> <span>' + esc(st.porque) + '</span>' : '';
    const bts = (st.botones || []).length ? `<div class="row" style="margin-top:1vh">${st.botones.map(b => btn(esc(b.nombre), 'capB|' + b.id, '', 'gamepad-2')).join('')}</div>` : '';
    const pie = cambios.length ? `<div class="row" style="margin-top:1vh">${btn(busy ? msg?.[0] || 'Comprobando…' : 'Aplicar', 'capApply', 'p', 'check')}${btn('Descartar', 'capUndo', '', 'x')}</div>` : '';
    return head + warning() + (why ? `<p class="muted">${why}</p>` : '') + (msg ? `<p class="muted">${msg.map(x => `<span>${esc(x)}</span>`).join(' ')}</p>` : '') + pie + bts +
      `<div class="body"><div class="scroll"><div class="list">${h || '<span class="muted">Nada que ajustar ahora.</span>'}</div></div></div>`;
  }
  // true si el botón era suyo
  function act(k, v, w) {
    if (st?.res === 'aplicando') return false;
    if (k === 'capF') { paso(v, +w); return true; }
    if (k === 'capG') { global(v, +w); return true; }
    if (k === 'capApply') { aplicar(); return true; }
    if (k === 'capUndo') { load(); return true; }
    if (k === 'capB') { boton(v); return true; }
    return false;
  }
  window.QCAP = { load, body, act, vivo, notice };
})();
