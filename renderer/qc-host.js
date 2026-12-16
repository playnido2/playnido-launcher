// Si el proceso de la ventana flotante falla, el mismo menú puede abrirse en
// un documento local dentro del launcher. Solo el marco creado aquí recibe
// la interfaz y el identificador de esta apertura.
(() => {
  if (window.qc) return;
  if (window !== parent) {
    if (location.href === 'about:srcdoc') window.qc = parent.playnidoQuickFrame(window);
    return;
  }
  if (!window.nexo?.onQuickFrame) return;
  let active;
  window.playnidoQuickFrame = source => {
    const view = active;
    if (!view || view.frame.contentWindow !== source || view.connected) return;
    view.connected = true;
    return {
      call: (cmd, value) => active === view ? nexo.quickCall(view.seq, cmd, value) : Promise.resolve(null),
      i18n: () => nexo.i18n(),
      // El marco srcdoc local no recibe Gamepad en todas las versiones
      // de Chromium. El lector de la ventana superior sí tiene el mando.
      pads: () => active === view ? navigator.getGamepads?.() || [] : [],
      on: (event, handler) => {
        if (active === view && typeof handler === 'function') view.events.set(event, handler);
      }
    };
  };
  function hide() {
    const view = active;
    if (!view) return;
    try { view.events.get('qc:hide')?.(); } finally {
      active = null;
      view.frame.remove();
      view.events.clear();
      if (view.before?.isConnected) view.before.focus({ preventScroll: true });
    }
  }
  nexo.onQuickFrame(({ seq, event, data, html }) => {
    if (event !== 'qc:show') {
      if (active?.seq !== seq) return;
      if (event === 'qc:hide') hide();
      else if (event === 'focus') active.frame.focus();
      else if (active.ready) active.events.get(event)?.(data);
      else active.pending.set(event, data);
      return;
    }
    hide();
    const frame = document.createElement('iframe');
    const view = active = { seq, frame, events: new Map(), pending: new Map(), before: document.activeElement };
    frame.id = 'qcInline';
    frame.title = 'Menú rápido';
    if (data.from === 'other') frame.className = 'overGame';
    frame.onload = () => {
      if (active !== view || view.ready) return;
      const show = view.events.get('qc:show');
      if (!show) return;
      view.ready = true;
      frame.focus();
      show(data);
      for (const [channel, message] of view.pending) view.events.get(channel)?.(message);
      view.pending.clear();
    };
    frame.srcdoc = html;
    document.body.append(frame);
  });
})();
