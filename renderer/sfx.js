// Sonidos y vibración del menú rápido (renderer/qc.js): los mismos toques de Playnido (renderer/app.js, generados al momento, sin
// archivos) y una vibración cortita del mando al hacer algo, para que cada acción se note.
// (09-12-2026, el usuario: «las acciones del menú rápido hazlas con mejores animaciones y con sonido al clicar y que se sienta al hacer
// una acción»)
(() => {
  let ac = null, bus = null, noise = null;
  function audio() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return ac; }
    ac = new AudioContext();
    // (un eco de sala muy corto y suave, como el de Playnido)
    const verb = ac.createConvolver(), len = Math.floor(ac.sampleRate * 1.2), ir = ac.createBuffer(2, len, ac.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 4); }
    verb.buffer = ir;
    const wet = ac.createGain(); wet.gain.value = 0.14;
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 6000;
    bus = ac.createGain(); bus.gain.value = 0.85;
    bus.connect(lp); lp.connect(ac.destination); lp.connect(wet).connect(verb).connect(ac.destination);
    noise = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.3), ac.sampleRate);
    const nd = noise.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    return ac;
  }
  function bell(f, t, len, vol) {
    for (const [mul, v, dec] of [[1, 1, 1], [2.01, 0.22, 0.4], [3.98, 0.05, 0.22]]) {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = 'sine'; o.frequency.value = f * mul;
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol * v, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + len * dec);
      o.connect(g).connect(bus); o.start(t); o.stop(t + len * dec + 0.05);
    }
  }
  function drop(t, f, vol, len) {
    len = len || 0.11;
    for (const [mul, v, l] of [[1, 1, 1], [2.5, 0.18, 0.45]]) {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(f * mul * 1.32, t); o.frequency.exponentialRampToValueAtTime(f * mul, t + 0.03);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol * v, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + len * l);
      o.connect(g).connect(bus); o.start(t); o.stop(t + len * l + 0.03);
    }
  }
  function tap(t, f, vol) {
    const o = ac.createOscillator(), g = ac.createGain(), lp = ac.createBiquadFilter();
    o.type = 'sine'; o.frequency.setValueAtTime(f * 1.06, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.02);
    lp.type = 'lowpass'; lp.frequency.value = 900;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    o.connect(lp).connect(g).connect(bus); o.start(t); o.stop(t + 0.12);
  }
  // un «clac» de botón: tic seco de ruido filtrado y un golpecito grave
  function clack(t, vol) {
    const s = ac.createBufferSource(); s.buffer = noise;
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3400; bp.Q.value = 1.6;
    const g = ac.createGain(); g.gain.setValueAtTime(vol * 1.4, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.018);
    s.connect(bp).connect(g).connect(bus); s.start(t); s.stop(t + 0.03);
    tap(t, 170, vol * 0.7);
  }
  // un soplo suave (abrir / cerrar el menú): ruido filtrado que sube o baja
  function whoosh(t, up, vol) {
    const s = ac.createBufferSource(); s.buffer = noise;
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.9;
    bp.frequency.setValueAtTime(up ? 500 : 1800, t); bp.frequency.exponentialRampToValueAtTime(up ? 1800 : 450, t + 0.22);
    const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.06); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
    s.connect(bp).connect(g).connect(bus); s.start(t); s.stop(t + 0.3);
  }
  let lastMove = 0;
  window.SFX = kind => {
    try {
      audio();
      const t = ac.currentTime + 0.004;
      switch (kind) {
        case 'move': { const fast = performance.now() - lastMove < 160; lastMove = performance.now(); tap(t, 330 * (1 + (Math.random() - 0.5) * 0.02), fast ? 0.045 : 0.07); break; }
        case 'select': clack(t, 0.07); drop(t + 0.01, 880, 0.08, 0.13); bell(1318.5, t + 0.045, 0.45, 0.03); break;
        case 'back': drop(t, 587.3, 0.08, 0.13); bell(880, t + 0.05, 0.4, 0.022); break;
        case 'toggle': clack(t, 0.06); drop(t + 0.01, 987.8, 0.08, 0.12); break;
        case 'ok': [880, 1108.7, 1318.5].forEach((f, i) => bell(f, t + i * 0.06, 0.9, 0.032)); break;
        case 'open': whoosh(t, true, 0.05); bell(659.3, t + 0.05, 0.7, 0.022); bell(987.8, t + 0.11, 0.8, 0.02); break;
        case 'close': whoosh(t, false, 0.04); break;
        case 'error': drop(t, 392, 0.09, 0.16); drop(t + 0.12, 349.2, 0.08, 0.18); break;
      }
    } catch {}
  };
  // Vibración corta del mando (los que Windows deja: Xbox y la mayoría de los compatibles; los demás, nada)
  window.HAPTIC = (strong = 0.18, weak = 0.45, ms = 38) => {
    try {
      for (const gp of navigator.getGamepads ? navigator.getGamepads() : []) {
        if (gp && gp.vibrationActuator && gp.vibrationActuator.playEffect) gp.vibrationActuator.playEffect('dual-rumble', { startDelay: 0, duration: ms, weakMagnitude: weak, strongMagnitude: strong }).catch(() => {});
      }
    } catch {}
  };
})();
