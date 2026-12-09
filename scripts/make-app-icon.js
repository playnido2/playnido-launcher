// Dibuja el icono de Playnido: un nido de ramitas con un montón de consolas dentro (todas genéricas, de ninguna marca), sobre el
// degradado azul de la app. Escribe en assets/: icon.svg, icon.png (512 px), icon-256.png e icon.ico (16-256 px; hasta 32 px va una
// versión con menos consolas y más grandes, para que se entienda en la barra de tareas).
// Uso: npx electron scripts/make-app-icon.js [--out carpeta] [--frames]   (lo pinta el Chromium de Electron)
const fs = require('fs');
const path = require('path');

function build(small) {
  let seed = 20261210;
  const rnd = () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const R = (a, b) => a + (b - a) * rnd();
  const pick = a => a[Math.floor(rnd() * a.length)];
  const f = n => (Math.round(n * 10) / 10).toString();
  const lerp = (a, b, t) => a + (b - a) * t;
  const W = small ? 1.8 : 1;                               // grosor de las ramitas (en pequeño, menos y más gordas)

  // ---- el nido ----
  const CX = 512, CY = 660;
  const O = { cx: CX, cy: CY, rx: 362, ry: 104 };          // borde de fuera
  const I = { cx: CX, cy: CY - 14, rx: 286, ry: 64 };      // el hueco
  const BH = 232;                                          // fondo del cuenco: CY + BH
  const SPLIT = CY - 8;                                    // por encima, la parte de atrás del borde

  // una ramita: un arco de elipse (como lista de puntos), con su sombra y su brillo
  const arc = (cx, cy, rx, ry, rot, a0, a1) => {
    const n = Math.max(6, Math.ceil(Math.abs(a1 - a0) / 0.04)), c = Math.cos(rot), s = Math.sin(rot), p = [];
    for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n, x = rx * Math.cos(a), y = ry * Math.sin(a); p.push(f(cx + x * c - y * s) + ',' + f(cy + x * s + y * c)); }
    return 'M' + p.join('L');
  };
  const hex = c => { const n = parseInt(c.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  const mix = (c, d, t) => { const a = hex(c), b = hex(d); return '#' + a.map((v, i) => Math.round(lerp(v, b[i], t)).toString(16).padStart(2, '0')).join(''); };
  const twig = (d, w, col, hi = 0.55) => { w *= W;
    return `<path d="${d}" stroke="${mix(col, '#1a0c03', 0.35)}" stroke-width="${f(w + 3)}"/><path d="${d}" stroke="${col}" stroke-width="${f(w)}"/>` +
      `<path d="${d}" stroke="${mix(col, '#fff3d6', 0.45)}" stroke-width="${f(w * 0.32)}" stroke-opacity="${hi}" transform="translate(0,${f(-w * 0.24)})"/>`; };
  const DARK = ['#4b2a10', '#5a3314', '#663b18'];
  const MID = ['#7a4a20', '#8c5726', '#9b622c', '#a86c31'];
  const LIGHT = ['#b87a3a', '#c88b45', '#d69d55', '#e3b46c', '#efc98a'];

  const ringTwigs = (a0, a1, n, pal, wmin, wmax) => {
    let s = '';
    for (let i = 0; i < n; i++) {
      const u = R(0.05, 1.05), span = R(0.55, 1.5), a = R(a0 - 0.2, a1 - span + 0.2);
      s += twig(arc(CX + R(-8, 8), lerp(I.cy, O.cy, u) + R(-4, 4), lerp(I.rx, O.rx, u), lerp(I.ry, O.ry, u), R(-0.05, 0.05), a, a + span), R(wmin, wmax), pick(pal));
    }
    return s;
  };
  const bowlTwigs = (n, cross) => {
    let s = '';
    for (let i = 0; i < n; i++) {
      const t = R(0.0, 1.02), span = R(0.5, 1.3), a = R(0.0, Math.PI - span);
      const col = t > 0.7 ? pick(DARK.concat(MID.slice(0, 2))) : pick(MID.concat(LIGHT.slice(0, 2)));
      s += twig(arc(CX + R(-10, 10), CY + R(-6, 6), O.rx * (1 - 0.05 * t) + R(-6, 6), lerp(O.ry, BH, t), R(-0.09, 0.09), a, a + span), R(13, 22), col, 0.4);
    }
    // ramitas cruzadas: es lo que hace que parezca un nido y no una cesta
    for (let i = 0; i < cross; i++) {
      const a = R(0.15, Math.PI - 0.15), t = R(0.15, 0.9), x = CX + O.rx * 0.95 * Math.cos(a) * (1 - 0.15 * t), y = CY + lerp(O.ry, BH, t) * Math.sin(a) * 0.96;
      const ang = R(-0.7, 0.7) + (rnd() < 0.5 ? 0 : Math.PI), len = R(50, 120);
      const d = `M${f(x - Math.cos(ang) * len / 2)},${f(y - Math.sin(ang) * len / 2)}Q${f(x + R(-12, 12))},${f(y + R(-12, 12))} ${f(x + Math.cos(ang) * len / 2)},${f(y + Math.sin(ang) * len / 2)}`;
      s += twig(d, R(9, 15), pick(MID.concat(LIGHT.slice(0, 3))), 0.45);
    }
    return s;
  };
  // puntas de ramitas que se salen por los lados
  const sticks = () => {
    const L = [[CX - O.rx + 20, CY - 6, -2.75, 78], [CX - O.rx + 40, CY + 40, 2.85, 70], [CX - O.rx + 12, CY - 34, -2.5, 52],
               [CX + O.rx - 20, CY - 4, -0.4, 80], [CX + O.rx - 38, CY + 44, 0.3, 64], [CX + O.rx - 10, CY - 30, -0.7, 50],
               [CX - 140, CY + BH - 30, 2.2, 56], [CX + 170, CY + BH - 44, 0.95, 50]];
    let s = '';
    for (let [x, y, a, len] of L) {
      len *= 0.62; const x2 = x + Math.cos(a) * len, y2 = y + Math.sin(a) * len;
      s += twig(`M${f(x)},${f(y)}Q${f((x + x2) / 2 + R(-8, 8))},${f((y + y2) / 2 + R(-8, 8))} ${f(x2)},${f(y2)}`, R(9, 12), pick(LIGHT), 0.5);
      const fa = a + (rnd() < 0.5 ? 0.6 : -0.6), fx = x + Math.cos(a) * len * 0.55, fy = y + Math.sin(a) * len * 0.55;
      s += twig(`M${f(fx)},${f(fy)}L${f(fx + Math.cos(fa) * 22)},${f(fy + Math.sin(fa) * 22)}`, 7, pick(LIGHT), 0.5);
    }
    return s;
  };

  // ---- las consolas (cada una centrada en 0,0) ----
  const INK = '#262d42';
  const gamepad = () => {
    const body = 'M-120,-95 H120 C175,-95 205,-60 215,-10 L240,95 C248,135 222,160 190,160 C165,160 148,146 138,124 L112,72 H-112 L-138,124 C-148,146 -165,160 -190,160 C-222,160 -248,135 -240,95 L-215,-10 C-205,-60 -175,-95 -120,-95 Z';
    return `<path d="${body}" fill="url(#gpB)"/><path d="${body}" fill="url(#gpE)"/>
  <g fill="${INK}"><rect x="-177" y="-21" width="84" height="30" rx="8"/><rect x="-150" y="-48" width="30" height="84" rx="8"/>
  <circle cx="135" cy="-42" r="16"/><circle cx="135" cy="30" r="16"/><circle cx="99" cy="-6" r="16"/><circle cx="171" cy="-6" r="16"/></g>
  <circle cx="-60" cy="64" r="38" fill="#c9d1df"/><circle cx="-60" cy="61" r="28" fill="${INK}"/><circle cx="-66" cy="54" r="9" fill="#4a5674"/>
  <circle cx="60" cy="64" r="38" fill="#c9d1df"/><circle cx="60" cy="61" r="28" fill="${INK}"/><circle cx="54" cy="54" r="9" fill="#4a5674"/>
  <path d="M-11,-56 L17,-40 L-11,-24 Z" fill="#3d7bff" stroke="#3d7bff" stroke-width="8" stroke-linejoin="round"/>`;
  };
  const handheld = () => `<rect x="-222" y="-102" width="444" height="204" rx="74" fill="url(#hhB)"/>
  <rect x="-132" y="-82" width="264" height="164" rx="16" fill="#0c111e"/>
  <rect x="-119" y="-69" width="238" height="138" rx="9" fill="url(#scr)"/>
  <path d="M-119,-60 a9,9 0 0 1 9,-9 H10 L-80,69 H-110 a9,9 0 0 1 -9,-9 Z" fill="#fff" opacity=".13"/>
  <path d="M-18,-32 L30,0 L-18,32 Z" fill="#fff" stroke="#fff" stroke-width="12" stroke-linejoin="round"/>
  <circle cx="-177" cy="-38" r="28" fill="#121726"/><circle cx="-177" cy="-41" r="20" fill="#3b4563"/>
  <g fill="#121726"><rect x="-200" y="31" width="46" height="16" rx="5"/><rect x="-185" y="16" width="16" height="46" rx="5"/></g>
  <g fill="#121726"><circle cx="177" cy="-60" r="11"/><circle cx="177" cy="-18" r="11"/><circle cx="156" cy="-39" r="11"/><circle cx="198" cy="-39" r="11"/></g>
  <circle cx="177" cy="40" r="28" fill="#121726"/><circle cx="177" cy="37" r="20" fill="#3b4563"/>`;
  const retro = () => `<rect x="-106" y="-166" width="212" height="332" rx="30" fill="url(#rtB)"/>
  <rect x="-85" y="-143" width="170" height="136" rx="16" fill="#262b40"/>
  <rect x="-65" y="-125" width="130" height="100" rx="6" fill="url(#rtS)"/>
  <path d="M-65,-119 a6,6 0 0 1 6,-6 H5 L-40,-25 H-59 a6,6 0 0 1 -6,-6 Z" fill="#fff" opacity=".18"/>
  <g fill="#262b40"><rect x="-84" y="46" width="68" height="23" rx="6"/><rect x="-61.5" y="23.5" width="23" height="68" rx="6"/></g>
  <circle cx="44" cy="72" r="19" fill="#8e1d35"/><circle cx="80" cy="44" r="19" fill="#8e1d35"/>
  <g stroke="#bf3448" stroke-width="8" stroke-linecap="round"><path d="M38,142 l30,-21"/><path d="M56,151 l30,-21"/><path d="M74,160 l24,-17"/></g>
  <g fill="#bf3448"><rect x="-44" y="114" width="32" height="11" rx="5.5" transform="rotate(-25 -28 119.5)"/><rect x="-4" y="114" width="32" height="11" rx="5.5" transform="rotate(-25 12 119.5)"/></g>`;
  const box = () => `<rect x="-210" y="-60" width="420" height="120" rx="24" fill="url(#hcB)"/>
  <path d="M-210,12 H210 V36 a24,24 0 0 1 -24,24 H-186 a24,24 0 0 1 -24,-24 Z" fill="#1b2132"/>
  <rect x="-168" y="30" width="126" height="9" rx="4.5" fill="#62b4ff"/>
  <rect x="24" y="-26" width="156" height="11" rx="5.5" fill="#8d98b0"/>
  <circle cx="180" cy="35" r="8" fill="#62b4ff"/>`;
  const tower = () => `<rect x="-82" y="-200" width="164" height="400" rx="30" fill="url(#twB)"/>
  <rect x="-82" y="-200" width="40" height="400" rx="20" fill="#ffffff" opacity=".07"/>
  <rect x="34" y="-168" width="12" height="300" rx="6" fill="#62b4ff"/>
  <rect x="34" y="-168" width="12" height="300" rx="6" fill="#62b4ff" filter="url(#led)"/>
  <circle cx="-30" cy="158" r="11" fill="#62b4ff"/>
  <rect x="-52" y="-150" width="58" height="10" rx="5" fill="#3a4360"/>`;
  const place = ([g, x, y, rot, sc]) => `<g transform="translate(${x},${y}) rotate(${rot}) scale(${sc})" filter="url(#sh)">${g()}</g>`;

  // dentro del nido (de atrás adelante) y el mando, que rebosa por delante
  const inside = small
    ? [[retro, 690, 440, 14, 1.0], [handheld, 405, 590, -10, 0.96]]
    : [[tower, 520, 380, 10, 0.92], [box, 372, 468, -26, 0.9], [retro, 708, 432, 16, 0.92], [handheld, 392, 592, -11, 0.88]];
  const spill = small ? [gamepad, 600, 688, 9, 0.98] : [gamepad, 622, 690, 10, 0.86];
  const view = small ? 'translate(512,548) scale(1.16) translate(-512,-600)' : 'translate(512,560) scale(1.1) translate(-512,-600)';

  const ellipsePath = e => `M${e.cx - e.rx},${e.cy}a${e.rx},${e.ry} 0 1 0 ${2 * e.rx},0a${e.rx},${e.ry} 0 1 0 ${-2 * e.rx},0Z`;
  const ellipse = (e, extra = '') => `<ellipse cx="${e.cx}" cy="${e.cy}" rx="${e.rx}" ry="${e.ry}" ${extra}/>`;
  const ringPath = ellipsePath(O) + ' ' + ellipsePath(I);
  const bowlPath = `M${CX - O.rx},${CY}A${O.rx},${O.ry} 0 0 0 ${CX + O.rx},${CY}A${O.rx},${BH} 0 0 1 ${CX - O.rx},${CY}Z`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
<defs>
  <clipPath id="tile"><rect x="34" y="34" width="956" height="956" rx="228"/></clipPath>
  <linearGradient id="bg" x1="0" y1="0" x2="0.55" y2="1"><stop offset="0" stop-color="#0d1640"/><stop offset="1" stop-color="#3667ec"/></linearGradient>
  <radialGradient id="glow" cx="0.5" cy="0.4" r="0.5"><stop offset="0" stop-color="#9cc0ff" stop-opacity=".42"/><stop offset="1" stop-color="#9cc0ff" stop-opacity="0"/></radialGradient>
  <filter id="sh" x="-40%" y="-40%" width="180%" height="180%"><feDropShadow dx="0" dy="12" stdDeviation="13" flood-color="#070b1d" flood-opacity=".5"/></filter>
  <filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="22"/></filter>
  <filter id="led" x="-200%" y="-20%" width="500%" height="140%"><feGaussianBlur stdDeviation="9"/></filter>
  <linearGradient id="gpB" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#d3dae7"/></linearGradient>
  <radialGradient id="gpE" cx="0.5" cy="0.15" r="0.7"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#9aa6bd" stop-opacity=".35"/></radialGradient>
  <linearGradient id="hhB" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3d4662"/><stop offset="1" stop-color="#1e2435"/></linearGradient>
  <linearGradient id="scr" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2a6cff"/><stop offset="1" stop-color="#5fd0ff"/></linearGradient>
  <linearGradient id="rtB" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="#ff8088"/><stop offset="1" stop-color="#e2405a"/></linearGradient>
  <linearGradient id="rtS" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b8f1ff"/><stop offset="1" stop-color="#58b6ff"/></linearGradient>
  <linearGradient id="twB" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#2c3450"/><stop offset="1" stop-color="#161b2a"/></linearGradient>
  <linearGradient id="hcB" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4f7fc"/><stop offset="1" stop-color="#b6bfd0"/></linearGradient>
  <radialGradient id="hole" cx="0.5" cy="0.7" r="0.7"><stop offset="0" stop-color="#2a1608"/><stop offset="1" stop-color="#4a2a10"/></radialGradient>
  <linearGradient id="ao" x1="0" y1="${I.cy - 70}" x2="0" y2="${I.cy + I.ry}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#1a0b02" stop-opacity="0"/><stop offset="1" stop-color="#1a0b02" stop-opacity=".6"/></linearGradient>
  <linearGradient id="bowlShade" x1="0" y1="${CY}" x2="0" y2="${CY + BH}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#1a0b02" stop-opacity=".05"/><stop offset="1" stop-color="#1a0b02" stop-opacity=".55"/></linearGradient>
  <radialGradient id="bowlSide" cx="${CX}" cy="${CY}" r="${O.rx}" gradientUnits="userSpaceOnUse"><stop offset=".6" stop-color="#1a0b02" stop-opacity="0"/><stop offset="1" stop-color="#1a0b02" stop-opacity=".45"/></radialGradient>
  <clipPath id="back"><path clip-rule="evenodd" d="M0,0H1024V${SPLIT}H0Z ${ellipsePath(I)}"/></clipPath>
  <clipPath id="front"><path clip-rule="evenodd" d="M0,${SPLIT}H1024V1024H0Z ${ellipsePath(I)}"/></clipPath>
  <clipPath id="holeC">${ellipse(I)}</clipPath>
  <clipPath id="bowlC"><path d="${bowlPath}"/></clipPath>
</defs>
<g clip-path="url(#tile)">
<rect width="1024" height="1024" fill="url(#bg)"/>
<rect width="1024" height="1024" fill="url(#glow)"/>
<g transform="${view}">
<ellipse cx="${CX}" cy="${CY + BH - 6}" rx="300" ry="46" fill="#050a20" opacity=".5" filter="url(#soft)"/>
<g stroke-linecap="round" stroke-linejoin="round" fill="none">
  ${ellipse(I, 'fill="url(#hole)"')}
  <g clip-path="url(#back)"><path d="${ringPath}" fill-rule="evenodd" fill="#6a3f1b"/>${ringTwigs(Math.PI, 2 * Math.PI, small ? 12 : 26, MID.concat(LIGHT.slice(0, 3)), 12, 20)}</g>
</g>
${inside.map(place).join('\n')}
<rect x="0" y="${I.cy - 80}" width="1024" height="${I.ry + 90}" fill="url(#ao)" clip-path="url(#holeC)"/>
<g stroke-linecap="round" stroke-linejoin="round" fill="none">
  <path d="${bowlPath}" fill="#5c3415"/>
  ${bowlTwigs(small ? 16 : 46, small ? 7 : 22)}
  <rect width="1024" height="1024" fill="url(#bowlShade)" clip-path="url(#bowlC)"/>
  <rect width="1024" height="1024" fill="url(#bowlSide)" clip-path="url(#bowlC)"/>
  <g clip-path="url(#front)"><path d="${ringPath}" fill-rule="evenodd" fill="#8a5526"/>${ringTwigs(0, Math.PI, small ? 14 : 34, LIGHT.concat(MID.slice(2)), 13, 22)}</g>
  ${small ? '' : sticks()}
</g>
${place(spill)}
</g>
</g>
</svg>`;
}

// ---- de SVG a PNG e ICO ----
// En la página: lo pinta grande (el tamaño pedido por 2, 4, 8…, hasta pasar de 1024) y lo reduce a la mitad hasta el tamaño pedido.
function draw(b64, n, big) {
  return new Promise((ok, ko) => {
    const im = new Image();
    im.onload = () => {
      let k = big, c = document.createElement('canvas'); c.width = c.height = k; c.getContext('2d').drawImage(im, 0, 0, k, k);
      while (k > n) { const h = k / 2, d = document.createElement('canvas'); d.width = d.height = h; const x = d.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, h, h); c = d; k = h; }
      ok(c.toDataURL('image/png'));
    };
    im.onerror = () => ko(new Error('el SVG no carga'));
    im.src = 'data:image/svg+xml;base64,' + b64;
  });
}
// .ico con un PNG por tamaño (lo que usa Windows desde Vista)
function ico(frames) {
  const head = Buffer.alloc(6 + 16 * frames.length);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(frames.length, 4);
  let off = head.length;
  frames.forEach(({ n, png }, i) => {
    const e = 6 + 16 * i;
    head.writeUInt8(n >= 256 ? 0 : n, e); head.writeUInt8(n >= 256 ? 0 : n, e + 1); head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(png.length, e + 8); head.writeUInt32LE(off, e + 12); off += png.length;
  });
  return Buffer.concat([head, ...frames.map(fr => fr.png)]);
}

const arg = process.argv.indexOf('--out');
const out = arg > 0 ? path.resolve(process.argv[arg + 1]) : path.join(__dirname, '..', 'assets');
const SMALL = 32;   // hasta aquí, la versión sencilla
const svgs = { full: build(false), small: build(true) };
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'icon.svg'), svgs.full);
if (!process.versions.electron) { console.log('icon.svg listo; para los PNG y el .ico: npx electron scripts/make-app-icon.js'); process.exit(0); }

const { app, BrowserWindow } = require('electron');
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  try {
    const w = new BrowserWindow({ show: false, width: 400, height: 300 });
    await w.loadURL('about:blank');
    const render = async (which, n) => {
      let big = n; while (big < 1024) big *= 2;
      const b64 = Buffer.from(svgs[which].replace('<svg ', `<svg width="${big}" height="${big}" `)).toString('base64');
      const url = await w.webContents.executeJavaScript(`(${draw})(${JSON.stringify(b64)}, ${n}, ${big})`);
      return Buffer.from(url.split(',')[1], 'base64');
    };
    fs.writeFileSync(path.join(out, 'icon.png'), await render('full', 512));
    fs.writeFileSync(path.join(out, 'icon-256.png'), await render('full', 256));
    const frames = [];
    for (const n of [256, 128, 96, 64, 48, 40, 32, 24, 20, 16]) frames.push({ n, png: await render(n <= SMALL ? 'small' : 'full', n) });
    fs.writeFileSync(path.join(out, 'icon.ico'), ico(frames));
    if (process.argv.includes('--frames')) for (const { n, png } of frames) fs.writeFileSync(path.join(out, `frame-${n}.png`), png);
    console.log('icon.svg, icon.png, icon-256.png e icon.ico listos en', out);
  } catch (e) { console.error('No se pudo:', e && e.message); process.exitCode = 1; }
  app.exit(process.exitCode || 0);
});
