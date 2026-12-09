// Contador de rendimiento encima del juego: «fps» (solo los FPS) o «full» (FPS, CPU, GPU, RAM, VRAM y temperaturas)
const b = document.getElementById('b');
const t = v => v == null ? '—' : Math.round(v) + ' °C';
const heat = v => v == null ? '' : v >= 85 ? 'bad' : v >= 75 ? 'mid' : 'good';
const gb = mb => (mb / 1024).toFixed(1);
window.perf.on(({ mode, s }) => {
  if (!s || mode === 'off') { b.innerHTML = ''; return; }
  // (sin FPS: sin permiso de Windows para contarlos —se pide en el menú rápido— o el juego aún no ha pintado nada)
  const fps = s.fps != null ? `<span class="fps">${Math.round(s.fps)}</span>` : `<span class="v" style="font-size:12px">${s.etw === 'denied' && !s.rtss ? 'Sin permiso' : '—'}</span>`;
  let h = `<div class="r"><span class="k">FPS</span>${fps}</div>`;
  if (mode === 'full') {
    h += `<div class="r"><span class="k">CPU</span><span class="v">${s.cpu == null ? '—' : s.cpu + ' %'}${s.cpuTemp != null ? ` · <span class="${heat(s.cpuTemp)}">${t(s.cpuTemp)}</span>` : ''}</span></div>`;
    h += `<div class="r"><span class="k">GPU</span><span class="v">${s.gpu == null ? '—' : s.gpu + ' %'}${s.gpuTemp != null ? ` · <span class="${heat(s.gpuTemp)}">${t(s.gpuTemp)}</span>` : ''}</span></div>`;
    if (s.vramUsed != null) h += `<div class="r"><span class="k">VRAM</span><span class="v">${gb(s.vramUsed)}${s.vramTotal ? ' / ' + gb(s.vramTotal) : ''} GB</span></div>`;
    if (s.ramUsed != null) h += `<div class="r"><span class="k">RAM</span><span class="v">${gb(s.ramUsed)} / ${gb(s.ramTotal)} GB</span></div>`;
  }
  b.innerHTML = h;
});
