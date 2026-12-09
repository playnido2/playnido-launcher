// Avatares de Playnido: se dibujan aquí (SVG), pieza a pieza y con el color que se quiera. Nada se descarga de fuera.
// Un avatar se guarda como texto corto: «pa1.» y sus valores en hexadecimal separados por puntos (los colores, 6 cifras).
// (el usuario: «haz un creador de avatar y que se pueda modificar muchísimo para hacerlo como queramos y con color»)
(() => {
  // Campos, en orden. n: cuántas opciones hay; c: es un color
  const F = [
    ['bgP', 6], ['bg', 'c'], ['bg2', 'c'], ['skin', 'c'], ['head', 5], ['mark', 7], ['markC', 'c'],
    ['eyes', 11], ['eyeC', 'c'], ['eyeS', 3], ['eyeD', 3], ['brows', 7], ['nose', 5], ['mouth', 11],
    ['hair', 16], ['hairC', 'c'], ['beard', 6], ['beardC', 'c'], ['hat', 10], ['hatC', 'c'], ['glass', 7], ['glassC', 'c'],
    ['top', 7], ['topC', 'c'], ['top2', 'c'], ['ear', 4], ['earC', 'c'],
  ];
  const DEF = { bgP: 1, bg: 'eba13a', bg2: 'f4efe6', skin: 'f2c7a5', head: 0, mark: 0, markC: 'ff7a90', eyes: 1, eyeC: '3b7bd9', eyeS: 1, eyeD: 1,
    brows: 2, nose: 1, mouth: 0, hair: 1, hairC: '3a2a20', beard: 0, beardC: '3a2a20', hat: 0, hatC: 'e04848', glass: 0, glassC: '222831',
    top: 0, topC: '4f9573', top2: 'f4efe6', ear: 0, earC: 'e9cf6b' };
  const hexOk = s => /^[0-9a-f]{6}$/.test(s);
  function decode(str) {
    const o = { ...DEF };
    const p = String(str || '').split('.'); if (p[0] !== 'pa1') return o;
    F.forEach(([k, n], i) => { const v = p[i + 1]; if (v == null) return;
      if (n === 'c') { if (hexOk(v)) o[k] = v; } else { const x = parseInt(v, 16); if (x >= 0 && x < n) o[k] = x; } });
    return o;
  }
  const encode = o => 'pa1.' + F.map(([k, n]) => n === 'c' ? (hexOk(o[k]) ? o[k] : DEF[k]) : Math.max(0, Math.min(n - 1, o[k] | 0)).toString(16)).join('.');
  const valid = s => typeof s === 'string' && s.length < 260 && new RegExp(`^pa1(\\.[0-9a-f]{1,6}){${F.length}}$`).test(s);

  // Colores: más claro / más oscuro
  function shade(h, a) {
    const n = parseInt(h, 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    const f = v => Math.round(a < 0 ? v * (1 + a) : v + (255 - v) * a);
    return '#' + [f(r), f(g), f(b)].map(v => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('');
  }
  const C = h => '#' + h;
  const INK = '#2a2124';   // (tinta cálida: el contorno de todo, como un dibujo a mano)
  const LINE = 2.6;

  // Medidas de la cabeza según su forma: [semiancho, alto arriba, alto abajo]
  const HEADS = [[44, 48, 48], [40, 52, 52], [45, 46, 50], [50, 46, 46], [42, 50, 44]];
  function headPath(t, cx = 100, cy = 90) {
    const [w, up, dn] = HEADS[t];
    if (t === 2) return `M${cx - w} ${cy - up + 26} Q${cx - w} ${cy - up} ${cx - w + 26} ${cy - up} L${cx + w - 26} ${cy - up} Q${cx + w} ${cy - up} ${cx + w} ${cy - up + 26} L${cx + w} ${cy + dn - 30} Q${cx + w} ${cy + dn} ${cx} ${cy + dn} Q${cx - w} ${cy + dn} ${cx - w} ${cy + dn - 30} Z`;
    if (t === 4) return `M${cx - w} ${cy - 6} C${cx - w} ${cy - up - 8} ${cx + w} ${cy - up - 8} ${cx + w} ${cy - 6} C${cx + w} ${cy + 24} ${cx + 18} ${cy + dn} ${cx} ${cy + dn} C${cx - 18} ${cy + dn} ${cx - w} ${cy + 24} ${cx - w} ${cy - 6} Z`;
    return `M${cx - w} ${cy} C${cx - w} ${cy - up * 1.33} ${cx + w} ${cy - up * 1.33} ${cx + w} ${cy} C${cx + w} ${cy + dn * 1.33} ${cx - w} ${cy + dn * 1.33} ${cx - w} ${cy} Z`;
  }

  // ---- piezas ----
  // (el usuario: «lo de los avatares sigue siendo muy IA») sin degradados ni rayos: fondos planos, y los dibujos del fondo tono sobre tono
  // (el segundo color, muy suave), como un cromo o una pegatina
  function background(o, id) {
    const a = C(o.bg), b = C(o.bg2), soft = `fill="${b}" opacity=".22"`;
    const base = `<rect width="200" height="200" fill="${a}"/>`;
    if (o.bgP === 0) return base;
    if (o.bgP === 1) return base + `<circle cx="100" cy="96" r="74" ${soft}/>`;
    if (o.bgP === 2) { let d = ''; for (let y = 12; y < 200; y += 24) for (let x = (y / 24 % 2) * 12 + 8; x < 200; x += 24) d += `<circle cx="${x}" cy="${y}" r="2.6"/>`; return base + `<g ${soft}>${d}</g>`; }
    if (o.bgP === 3) { let d = ''; for (let i = -200; i < 400; i += 30) d += `<path d="M${i} 0 L${i + 12} 0 L${i - 188} 200 L${i - 200} 200 Z"/>`; return base + `<g ${soft}>${d}</g>`; }
    if (o.bgP === 4) { let d = ''; for (let y = 18; y < 200; y += 26) d += `<path d="M-10 ${y} q12.5 -8 25 0 t25 0 t25 0 t25 0 t25 0 t25 0 t25 0 t25 0 t25 0" fill="none" stroke="${b}" stroke-width="3" stroke-linecap="round"/>`; return base + `<g opacity=".25">${d}</g>`; }
    return base + `<path d="M0 132 L200 132 L200 200 L0 200 Z" fill="${b}"/><path d="M0 132 L200 132" stroke="${INK}" stroke-width="${LINE}" opacity=".35"/>`;
  }
  function body(o) {
    const c = C(o.topC), dk = shade(o.topC, -.25), lt = shade(o.topC, .25), sk = C(o.skin), skd = shade(o.skin, -.18), t2 = C(o.top2);
    const torso = 'M28 205 C28 168 58 150 100 150 C142 150 172 168 172 205 Z';
    let h = `<path d="M86 118 L114 118 L114 160 L86 160 Z" fill="${skd}" stroke="${INK}" stroke-width="${LINE}"/>`;
    if (o.top === 1) h += `<path d="M64 156 C70 138 130 138 136 156 L124 166 C112 156 88 156 76 166 Z" fill="${dk}"/>`;   // capucha
    h += `<path d="${torso}" fill="${c}" stroke="${INK}" stroke-width="${LINE}" stroke-linejoin="round"/>`;
    if (o.top === 0) h += `<path d="M84 151 Q100 168 116 151" fill="${skd}" stroke="${dk}" stroke-width="3"/>`;
    if (o.top === 1) h += `<path d="M84 152 Q100 170 116 152" fill="${skd}"/><path d="M92 165 L90 186 M108 165 L110 186" stroke="${t2}" stroke-width="2.6" stroke-linecap="round"/><path d="M70 205 L70 190 Q100 182 130 190 L130 205" fill="${dk}" opacity=".35"/>`;
    if (o.top === 2) h += `<path d="M86 151 Q100 166 114 151" fill="${skd}"/><path d="M84 149 L100 166 L92 176 L78 156 Z M116 149 L100 166 L108 176 L122 156 Z" fill="${t2}"/><path d="M100 168 L100 205" stroke="${dk}" stroke-width="2"/><circle cx="100" cy="180" r="2" fill="${dk}"/><circle cx="100" cy="193" r="2" fill="${dk}"/>`;
    if (o.top === 3) h += `<path d="M86 150 L100 176 L114 150 Z" fill="${skd}"/><path d="M84 150 L100 178 L116 150" fill="none" stroke="${dk}" stroke-width="3"/>`;
    if (o.top === 4) h += `<clipPath id="tc"><path d="${torso}"/></clipPath><g clip-path="url(#tc)" fill="${t2}" opacity=".85"><rect x="0" y="172" width="200" height="7"/><rect x="0" y="188" width="200" height="7"/></g><path d="M84 151 Q100 168 116 151" fill="${skd}" stroke="${lt}" stroke-width="4"/>`;
    if (o.top === 5) h += `<path d="M86 151 L100 205 L114 151 Z" fill="${t2}"/><path d="M84 150 L96 205 L72 205 L64 170 Z M116 150 L104 205 L128 205 L136 170 Z" fill="${dk}"/><path d="M86 151 Q100 162 114 151" fill="${skd}"/>`;
    if (o.top === 6) h += `<path d="M84 151 Q100 168 116 151" fill="${skd}" stroke="${dk}" stroke-width="3"/><path d="M88 176 L112 176 L112 196 L88 196 Z" fill="${t2}" opacity=".9" rx="3"/><path d="M93 186 L98 181 L103 186 L98 191 Z M103 186 L107 182" fill="${c}"/>`;   // camiseta con dibujo
    return h;
  }
  function ears(o) {
    const w = HEADS[o.head][0], sk = C(o.skin), skd = shade(o.skin, -.15);
    let h = `<ellipse cx="${100 - w - 2}" cy="96" rx="9" ry="12" fill="${sk}" stroke="${INK}" stroke-width="${LINE}"/><ellipse cx="${100 - w - 1}" cy="96" rx="4.5" ry="7" fill="${skd}"/>
      <ellipse cx="${100 + w + 2}" cy="96" rx="9" ry="12" fill="${sk}" stroke="${INK}" stroke-width="${LINE}"/><ellipse cx="${100 + w + 1}" cy="96" rx="4.5" ry="7" fill="${skd}"/>`;
    const e = C(o.earC);
    if (o.ear === 1) h += `<circle cx="${100 - w - 3}" cy="108" r="3" fill="${e}"/><circle cx="${100 + w + 3}" cy="108" r="3" fill="${e}"/>`;
    if (o.ear === 2) h += `<circle cx="${100 - w - 3}" cy="113" r="5" fill="none" stroke="${e}" stroke-width="2.4"/><circle cx="${100 + w + 3}" cy="113" r="5" fill="none" stroke="${e}" stroke-width="2.4"/>`;
    if (o.ear === 3) h += `<path d="M${100 - w - 3} 107 l0 8 l-4 6 l8 0 l-4 -6" fill="${e}"/><path d="M${100 + w + 3} 107 l0 8 l-4 6 l8 0 l-4 -6" fill="${e}"/>`;
    return h;
  }
  function marks(o) {
    const m = C(o.markC), sk = shade(o.skin, -.35);
    if (o.mark === 1) return `<ellipse cx="72" cy="110" rx="9" ry="5" fill="${m}" opacity=".45"/><ellipse cx="128" cy="110" rx="9" ry="5" fill="${m}" opacity=".45"/>`;
    if (o.mark === 2) return [[66, 104], [72, 108], [78, 104], [70, 112], [122, 104], [128, 108], [134, 104], [130, 112]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.5" fill="${sk}"/>`).join('');
    if (o.mark === 3) return `<path d="M124 80 L136 112" stroke="${shade(o.skin, -.3)}" stroke-width="2.4" stroke-linecap="round"/><path d="M126 90 L134 88 M128 98 L136 96 M131 106 L138 104" stroke="${shade(o.skin, -.3)}" stroke-width="1.6"/>`;
    if (o.mark === 4) return `<circle cx="126" cy="116" r="2.4" fill="${sk}"/>`;
    if (o.mark === 5) return `<path d="M60 102 L82 106 M60 110 L80 112 M140 102 L118 106 M140 110 L120 112" stroke="${m}" stroke-width="3.4" stroke-linecap="round"/>`;
    if (o.mark === 6) return `<path d="M68 106 l3 -6 l3 6 l-6 -3.5 l6 0 Z M126 106 l3 -6 l3 6 l-6 -3.5 l6 0 Z" fill="${m}"/>`;
    return '';
  }
  function eyes(o) {
    const s = [.82, 1, 1.22][o.eyeS], d = [13, 17, 21][o.eyeD], y = 92, ec = C(o.eyeC), sk = C(o.skin);
    const one = (x, kind) => {
      const t = `translate(${x} ${y}) scale(${s})`;
      if (kind === 0) return `<g transform="${t}"><circle r="4.8" fill="${INK}"/><circle cx="1.5" cy="-1.6" r="1.4" fill="#fff"/></g>`;
      if (kind === 1) return `<g transform="${t}"><ellipse rx="8.5" ry="9.5" fill="#fff"/><circle cy="1" r="6" fill="${ec}"/><circle cy="1" r="3.2" fill="${INK}"/><circle cx="2.4" cy="-1.8" r="1.8" fill="#fff"/></g>`;
      if (kind === 2) return `<g transform="${t}"><path d="M-7 2 Q0 -7 7 2" fill="none" stroke="${INK}" stroke-width="3.2" stroke-linecap="round"/></g>`;
      if (kind === 3) return `<g transform="${t}"><ellipse rx="8.5" ry="8" fill="#fff"/><circle cy="2" r="5.4" fill="${ec}"/><circle cy="2" r="2.8" fill="${INK}"/><path d="M-10 -9 L10 -9 L10 0 Q0 -3 -10 0 Z" fill="${sk}"/><path d="M-9 0 Q0 -3 9 0" fill="none" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/></g>`;
      if (kind === 5) return `<g transform="${t}"><ellipse rx="7.5" ry="11" fill="${INK}"/><ellipse cy="2" rx="6" ry="8" fill="${ec}"/><ellipse cx="-2" cy="-4" rx="2.6" ry="3.4" fill="#fff"/><circle cx="2.6" cy="5" r="1.4" fill="#fff"/><path d="M-9 -9 Q0 -15 9 -9" fill="none" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/></g>`;
      if (kind === 6) return `<g transform="${t}"><ellipse rx="8.5" ry="9" fill="#fff"/><circle cy="1.5" r="5.6" fill="${ec}"/><circle cy="1.5" r="3" fill="${INK}"/><path d="M${x < 100 ? '-11 -11 L11 -3 L11 -12' : '11 -11 L-11 -3 L-11 -12'} Z" fill="${sk}"/><path d="M${x < 100 ? '-10 -9 L10 -2' : '10 -9 L-10 -2'}" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/></g>`;
      if (kind === 7) { const p = Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 4 : 10, a = -Math.PI / 2 + i * Math.PI / 5; return `${(r * Math.cos(a)).toFixed(1)} ${(r * Math.sin(a)).toFixed(1)}`; }).join(' L'); return `<g transform="${t}"><path d="M${p} Z" fill="${ec}" stroke="${INK}" stroke-width="1.4" stroke-linejoin="round"/></g>`; }
      if (kind === 8) return `<g transform="${t}"><path d="M0 8 C-12 -1 -9 -10 -4 -10 C-1.5 -10 0 -7.5 0 -6 C0 -7.5 1.5 -10 4 -10 C9 -10 12 -1 0 8 Z" fill="${ec}" stroke="${INK}" stroke-width="1.2"/></g>`;
      if (kind === 9) return `<g transform="${t}"><path d="M-8 -1 Q0 7 8 -1" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"/><path d="M-7 1 L-10 5 M0 4 L0 8 M7 1 L10 5" stroke="${INK}" stroke-width="2" stroke-linecap="round"/></g>`;
      if (kind === 10) return `<g transform="${t}"><rect x="-8" y="-3" width="16" height="6" rx="3" fill="${INK}"/><rect x="-6" y="-2" width="5" height="2" rx="1" fill="${ec}"/></g>`;   // ojos de píxel
      return '';
    };
    if (o.eyes === 4) return one(100 - d, 1) + one(100 + d, 2);
    return one(100 - d, o.eyes) + one(100 + d, o.eyes);
  }
  function brows(o) {
    const d = [13, 17, 21][o.eyeD], y = 92 - 15 - (o.eyeS === 2 ? 3 : 0), c = shade(o.hairC, -.1);
    const L = 100 - d, R = 100 + d;
    const st = w => `fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round"`;
    if (o.brows === 1) return `<path d="M${L - 8} ${y} L${L + 8} ${y} M${R - 8} ${y} L${R + 8} ${y}" ${st(3.4)}/>`;
    if (o.brows === 2) return `<path d="M${L - 9} ${y + 2} Q${L} ${y - 6} ${L + 9} ${y + 1} M${R - 9} ${y + 1} Q${R} ${y - 6} ${R + 9} ${y + 2}" ${st(3.4)}/>`;
    if (o.brows === 3) return `<path d="M${L - 9} ${y - 4} L${L + 9} ${y + 3} M${R + 9} ${y - 4} L${R - 9} ${y + 3}" ${st(3.8)}/>`;
    if (o.brows === 4) return `<path d="M${L - 9} ${y + 3} L${L + 8} ${y - 4} M${R + 9} ${y + 3} L${R - 8} ${y - 4}" ${st(3.4)}/>`;
    if (o.brows === 5) return `<path d="M${L - 10} ${y + 1} Q${L} ${y - 6} ${L + 10} ${y} M${R - 10} ${y} Q${R} ${y - 6} ${R + 10} ${y + 1}" ${st(6.5)}/>`;
    if (o.brows === 6) return `<path d="M${L - 9} ${y} Q${L} ${y - 4} ${L + 9} ${y} M${R - 9} ${y - 5} Q${R} ${y - 11} ${R + 9} ${y - 5}" ${st(3.4)}/>`;
    return '';
  }
  function nose(o) {
    const c = shade(o.skin, -.22);
    if (o.nose === 1) return `<ellipse cx="100" cy="104" rx="4" ry="3" fill="${c}"/>`;
    if (o.nose === 2) return `<path d="M100 94 Q95 106 101 108" fill="none" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/>`;
    if (o.nose === 3) return `<path d="M93 106 Q100 112 107 106" fill="none" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/><ellipse cx="100" cy="102" rx="6" ry="5" fill="${shade(o.skin, -.1)}"/>`;
    if (o.nose === 4) return `<circle cx="96" cy="106" r="1.6" fill="${c}"/><circle cx="104" cy="106" r="1.6" fill="${c}"/>`;
    return '';
  }
  function mouth(o) {
    const M = '#6b2433', T = '#ff8c9a', y = 118;
    const st = `fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"`;
    switch (o.mouth) {
      case 0: return `<path d="M88 ${y} Q100 ${y + 10} 112 ${y}" ${st}/>`;
      case 1: return `<path d="M86 ${y - 2} Q100 ${y + 16} 114 ${y - 2} Z" fill="${M}"/><path d="M88 ${y - 1} L112 ${y - 1} L111 ${y + 3} L89 ${y + 3} Z" fill="#fff"/>`;
      case 2: return `<ellipse cx="100" cy="${y + 2}" rx="6" ry="7" fill="${M}"/><ellipse cx="100" cy="${y + 6}" rx="4" ry="2.6" fill="${T}"/>`;
      case 3: return `<path d="M90 ${y + 2} L110 ${y + 2}" ${st}/>`;
      case 4: return `<path d="M89 ${y + 3} Q102 ${y + 6} 112 ${y - 3}" ${st}/>`;
      case 5: return `<path d="M88 ${y} Q100 ${y + 8} 112 ${y}" ${st}/><path d="M96 ${y + 4} L104 ${y + 4} L104 ${y + 10} Q100 ${y + 15} 96 ${y + 10} Z" fill="${T}" stroke="${INK}" stroke-width="1.6"/>`;
      case 6: return `<path d="M89 ${y + 6} Q100 ${y - 3} 111 ${y + 6}" ${st}/>`;
      case 7: return `<path d="M88 ${y} Q94 ${y + 7} 100 ${y} Q106 ${y + 7} 112 ${y}" ${st}/>`;
      case 8: return `<path d="M84 ${y - 4} L116 ${y - 4} Q116 ${y + 18} 100 ${y + 18} Q84 ${y + 18} 84 ${y - 4} Z" fill="${M}"/><path d="M86 ${y - 4} L114 ${y - 4} L113 ${y + 1} L87 ${y + 1} Z" fill="#fff"/><ellipse cx="100" cy="${y + 12}" rx="8" ry="4" fill="${T}"/>`;
      case 9: return `<rect x="87" y="${y - 4}" width="26" height="11" rx="4" fill="#fff" stroke="${INK}" stroke-width="2.4"/><path d="M93.5 ${y - 4} L93.5 ${y + 7} M100 ${y - 4} L100 ${y + 7} M106.5 ${y - 4} L106.5 ${y + 7} M87 ${y + 1.5} L113 ${y + 1.5}" stroke="${INK}" stroke-width="1.4"/>`;
      case 10: return `<path d="M89 ${y} Q100 ${y + 10} 111 ${y}" ${st}/><path d="M93 ${y + 3} L95 ${y + 8} L97 ${y + 4} M103 ${y + 4} L105 ${y + 8} L107 ${y + 3}" fill="#fff" stroke="${INK}" stroke-width="1.2"/>`;   // colmillos
    }
    return '';
  }
  function beard(o) {
    const c = C(o.beardC), w = HEADS[o.head][0];
    if (o.beard === 1) return `<path d="M${100 - w + 4} 104 Q${100 - w + 8} 140 100 140 Q${100 + w - 8} 140 ${100 + w - 4} 104 Q${100 + w - 12} 126 100 126 Q${100 - w + 12} 126 ${100 - w + 4} 104 Z" fill="${c}" opacity=".35"/>`;
    if (o.beard === 2) return `<path d="M84 114 Q92 106 100 111 Q108 106 116 114 Q108 112 100 116 Q92 112 84 114 Z" fill="${c}"/>`;
    if (o.beard === 3) return `<path d="M86 113 Q93 107 100 111 Q107 107 114 113 Q107 112 100 115 Q93 112 86 113 Z M92 126 Q100 124 108 126 L104 138 Q100 141 96 138 Z" fill="${c}"/>`;
    if (o.beard === 4) return `<path d="M${100 - w + 2} 96 Q${100 - w + 2} 146 100 148 Q${100 + w - 2} 146 ${100 + w - 2} 96 L${100 + w - 8} 98 Q${100 + w - 10} 112 112 118 Q100 112 88 118 Q${100 - w + 10} 112 ${100 - w + 8} 98 Z" fill="${c}"/><path d="M86 112 Q100 104 114 112 Q100 110 86 112 Z" fill="${c}"/>`;
    if (o.beard === 5) return `<path d="M${100 - w + 1} 94 Q${100 - w + 4} 140 100 142 Q${100 + w - 4} 140 ${100 + w - 1} 94 L${100 + w - 5} 95 Q${100 + w - 8} 133 100 134 Q${100 - w + 8} 133 ${100 - w + 5} 95 Z" fill="${c}"/>`;
    return '';
  }
  // Pelo: la parte de detrás (antes de la cabeza) y la de delante
  function hairBack(o) {
    const c = shade(o.hairC, -.12);
    switch (o.hair) {
      case 6: return `<circle cx="100" cy="74" r="66" fill="${c}"/>`;
      case 8: return `<path d="M50 80 Q46 34 100 32 Q154 34 150 80 L156 160 Q130 172 100 168 Q70 172 44 160 Z" fill="${c}"/>`;
      case 9: return `<path d="M138 70 Q172 74 166 120 Q162 146 150 156 Q158 128 144 104 Z" fill="${c}"/>`;
      case 11: return `<path d="M48 84 Q46 34 100 32 Q154 34 152 84 L152 128 Q140 134 132 128 L68 128 Q60 134 48 128 Z" fill="${c}"/>`;
      case 13: return `<circle cx="42" cy="104" r="17" fill="${c}"/><circle cx="158" cy="104" r="17" fill="${c}"/><circle cx="38" cy="128" r="13" fill="${c}"/><circle cx="162" cy="128" r="13" fill="${c}"/>`;
      case 15: return `<path d="M52 80 Q44 40 100 30 Q156 40 148 80 L150 190 L50 190 Z" fill="${c}"/>`;
    }
    return '';
  }
  function hairFront(o, sombra) {
    const c = C(o.hairC), w = HEADS[o.head][0], k = (w / 44).toFixed(3), up = HEADS[o.head][1];
    // (con contorno de tinta y, debajo, la sombra plana que el pelo echa en la frente)
    const g = s => `<g transform="translate(100 ${90 - up}) scale(${k} 1) translate(-100 -42)">${sombra ? `<g transform="translate(0 6)" fill="${shade(o.skin, -.22)}" stroke="none">${s.replace(/ (fill|stroke|stroke-width|opacity)="[^"]*"/g, '')}</g>` : `<g stroke="${INK}" stroke-width="${(LINE / k).toFixed(2)}" stroke-linejoin="round">${s}</g>`}</g>`;
    const cap = `M55 92 C50 50 74 34 100 34 C126 34 150 50 145 92 C140 70 126 60 100 60 C74 60 60 70 55 92 Z`;
    switch (o.hair) {
      case 1: return g(`<path d="${cap}" fill="${c}"/><path d="M70 60 Q86 50 108 56" fill="none" stroke="${shade(o.hairC, .18)}" stroke-width="3" stroke-linecap="round" opacity=".6"/>`);
      case 2: return g(`<path d="M56 84 C52 52 74 38 100 38 C126 38 148 52 144 84 C140 66 126 56 100 56 C74 56 60 66 56 84 Z" fill="${c}" opacity=".6"/>`);
      case 3: return g(`<path d="M55 92 L52 60 L64 66 L62 40 L78 54 L84 28 L96 48 L106 24 L114 48 L128 30 L132 54 L146 44 L142 66 L150 62 L145 92 C140 70 126 60 100 60 C74 60 60 70 55 92 Z" fill="${c}"/>`);
      case 4: return g(`<path d="${cap}" fill="${c}"/><path d="M60 82 C64 56 96 44 128 52 C110 52 92 62 82 74 C74 80 66 84 60 82 Z" fill="${c}"/><path d="M60 82 C66 62 92 52 120 54" fill="none" stroke="${shade(o.hairC, .2)}" stroke-width="2.4" opacity=".6"/>`);
      case 5: return g([[60, 72, 12], [70, 56, 13], [86, 46, 13], [100, 42, 14], [116, 46, 13], [131, 56, 13], [141, 72, 12], [56, 88, 9], [145, 88, 9]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`).join(''));
      case 6: return g(`<path d="M54 86 C50 48 74 34 100 34 C126 34 150 48 146 86 C138 66 124 58 100 58 C76 58 62 66 54 86 Z" fill="${c}"/>`);
      case 7: return g(`<circle cx="100" cy="26" r="15" fill="${c}"/><path d="${cap}" fill="${c}"/><path d="M88 32 Q100 26 112 32" stroke="${shade(o.hairC, -.3)}" stroke-width="2" fill="none"/>`);
      case 8: return g(`<path d="M55 96 C50 50 74 34 100 34 C126 34 150 50 145 96 C140 72 122 58 102 56 L100 64 L98 56 C78 58 60 72 55 96 Z" fill="${c}"/>`);
      case 9: return g(`<path d="${cap}" fill="${c}"/><circle cx="142" cy="66" r="6" fill="${shade(o.hairC, -.35)}"/>`);
      case 10: return g(`<path d="M88 64 L86 30 Q100 8 114 30 L112 64 Q100 58 88 64 Z" fill="${c}"/><path d="M58 86 C56 72 64 64 74 62 M142 86 C144 72 136 64 126 62" stroke="${c}" stroke-width="3" opacity=".5" fill="none"/>`);
      case 11: return g(`<path d="M54 96 C48 48 74 34 100 34 C126 34 152 48 146 96 L140 78 C128 70 120 68 100 68 C80 68 72 70 60 78 Z" fill="${c}"/>`);
      case 12: return g(`<path d="M54 92 C50 48 74 34 100 34 C126 34 150 48 146 92 L144 76 L60 76 Z" fill="${c}"/><path d="M60 76 L144 76 L142 82 L62 82 Z" fill="${shade(o.hairC, -.15)}"/>`);
      case 13: return g(`<path d="${cap}" fill="${c}"/><circle cx="58" cy="78" r="5" fill="${shade(o.hairC, -.35)}"/><circle cx="142" cy="78" r="5" fill="${shade(o.hairC, -.35)}"/>`);
      case 14: return g(`<path d="M55 92 C50 50 74 34 100 34 C126 34 150 50 145 92 C138 74 130 66 122 62 Q118 76 104 80 Q110 70 108 62 Q92 72 74 74 Q80 68 82 62 C70 68 60 78 55 92 Z" fill="${c}"/>`);   // flequillo despeinado
      case 15: return g(`<path d="M55 100 C50 50 74 34 100 34 C126 34 150 50 145 100 C140 72 122 58 100 58 C78 58 60 72 55 100 Z" fill="${c}"/>`);
    }
    return '';
  }
  function hat(o) {
    const c = C(o.hatC), dk = shade(o.hatC, -.25), lt = shade(o.hatC, .3), up = HEADS[o.head][1], top = 90 - up, w = HEADS[o.head][0];
    switch (o.hat) {
      case 1: return `<path d="M${100 - w - 2} ${top + 30} C${100 - w} ${top - 8} ${100 + w} ${top - 8} ${100 + w + 2} ${top + 30} Z" fill="${c}"/><path d="M${100 - w - 4} ${top + 30} L${100 + w + 34} ${top + 30} Q${100 + w + 34} ${top + 38} ${100 + w + 20} ${top + 38} L${100 - w - 4} ${top + 36} Z" fill="${dk}"/><circle cx="100" cy="${top - 1}" r="3.5" fill="${dk}"/>`;
      case 2: return `<path d="M${100 - w - 3} ${top + 32} C${100 - w} ${top - 22} ${100 + w} ${top - 22} ${100 + w + 3} ${top + 32} Z" fill="${c}"/><rect x="${100 - w - 5}" y="${top + 22}" width="${2 * w + 10}" height="14" rx="7" fill="${dk}"/><circle cx="100" cy="${top - 14}" r="9" fill="${lt}"/>`;
      case 3: return `<path d="M${100 - w - 6} 96 C${100 - w - 6} ${top - 14} ${100 + w + 6} ${top - 14} ${100 + w + 6} 96" fill="none" stroke="${dk}" stroke-width="7"/><rect x="${100 - w - 16}" y="82" width="16" height="28" rx="7" fill="${c}"/><rect x="${100 + w}" y="82" width="16" height="28" rx="7" fill="${c}"/><path d="M${100 - w - 8} 106 Q${100 - w - 8} 124 86 126" fill="none" stroke="${dk}" stroke-width="2.4"/><circle cx="86" cy="126" r="3.2" fill="${dk}"/>`;
      case 4: return `<path d="M68 ${top + 14} L66 ${top - 18} L83 ${top - 2} L100 ${top - 24} L117 ${top - 2} L134 ${top - 18} L132 ${top + 14} Z" fill="${c}" stroke="${dk}" stroke-width="2"/><circle cx="100" cy="${top + 2}" r="4" fill="#e0364a"/><circle cx="82" cy="${top + 6}" r="3" fill="#3b7bd9"/><circle cx="118" cy="${top + 6}" r="3" fill="#2fbf8f"/>`;
      case 5: return `<path d="M${100 - w - 1} ${top + 26} Q100 ${top + 12} ${100 + w + 1} ${top + 26} L${100 + w} ${top + 38} Q100 ${top + 24} ${100 - w} ${top + 38} Z" fill="${c}"/><path d="M${100 + w - 2} ${top + 30} L${100 + w + 16} ${top + 44} L${100 + w + 6} ${top + 48} Z" fill="${dk}"/>`;
      case 6: return `<path d="M${100 - w + 2} ${top + 18} L${100 - w + 4} ${top - 18} L${100 - w + 30} ${top + 4} Z M${100 + w - 2} ${top + 18} L${100 + w - 4} ${top - 18} L${100 + w - 30} ${top + 4} Z" fill="${c}"/><path d="M${100 - w + 8} ${top + 10} L${100 - w + 9} ${top - 8} L${100 - w + 22} ${top + 4} Z M${100 + w - 8} ${top + 10} L${100 + w - 9} ${top - 8} L${100 + w - 22} ${top + 4} Z" fill="${lt}"/>`;
      case 7: return `<path d="M${100 - w + 12} ${top + 14} Q${100 - w - 2} ${top - 4} ${100 - w + 4} ${top - 20} Q${100 - w + 14} ${top - 2} ${100 - w + 26} ${top + 6} Z M${100 + w - 12} ${top + 14} Q${100 + w + 2} ${top - 4} ${100 + w - 4} ${top - 20} Q${100 + w - 14} ${top - 2} ${100 + w - 26} ${top + 6} Z" fill="${c}"/>`;
      case 8: return `<ellipse cx="100" cy="${top - 14}" rx="34" ry="8" fill="none" stroke="${c}" stroke-width="5"/><ellipse cx="100" cy="${top - 14}" rx="34" ry="8" fill="none" stroke="#fff" stroke-width="1.5" opacity=".6"/>`;
      case 9: return `<path d="M${100 - w - 14} ${top + 28} L${100 + w + 14} ${top + 28} Q${100 + w} ${top + 20} ${100 + 16} ${top + 18} L${100 + 6} ${top - 44} L${100 - 20} ${top + 18} Q${100 - w} ${top + 20} ${100 - w - 14} ${top + 28} Z" fill="${c}"/><path d="M${100 - 18} ${top + 10} L${100 + 14} ${top + 10} L${100 + 15} ${top + 17} L${100 - 19} ${top + 17} Z" fill="${lt}"/><path d="M98 ${top - 16} l2 -5 l2 5 l5 0 l-4 3 l2 5 l-5 -3 l-5 3 l2 -5 l-4 -3 Z" fill="#ffd84a"/>`;   // mago
    }
    return '';
  }
  function glasses(o) {
    const d = [13, 17, 21][o.eyeD], y = 92, c = C(o.glassC), L = 100 - d, R = 100 + d;
    switch (o.glass) {
      case 1: return `<g fill="rgba(255,255,255,.12)" stroke="${c}" stroke-width="3"><circle cx="${L}" cy="${y}" r="11.5"/><circle cx="${R}" cy="${y}" r="11.5"/></g><path d="M${L + 11.5} ${y} Q100 ${y - 4} ${R - 11.5} ${y} M${L - 11.5} ${y - 2} L${L - 24} ${y - 5} M${R + 11.5} ${y - 2} L${R + 24} ${y - 5}" stroke="${c}" stroke-width="3" fill="none"/>`;
      case 2: return `<g fill="rgba(255,255,255,.12)" stroke="${c}" stroke-width="3.4"><rect x="${L - 13}" y="${y - 9}" width="26" height="18" rx="4"/><rect x="${R - 13}" y="${y - 9}" width="26" height="18" rx="4"/></g><path d="M${L + 13} ${y - 2} L${R - 13} ${y - 2} M${L - 13} ${y - 4} L${L - 24} ${y - 6} M${R + 13} ${y - 4} L${R + 24} ${y - 6}" stroke="${c}" stroke-width="3.4"/>`;
      case 3: return `<path d="M${L - 15} ${y - 9} L${L + 13} ${y - 9} Q${L + 13} ${y + 12} ${L - 1} ${y + 12} Q${L - 15} ${y + 12} ${L - 15} ${y - 9} Z M${R - 13} ${y - 9} L${R + 15} ${y - 9} Q${R + 15} ${y + 12} ${R + 1} ${y + 12} Q${R - 13} ${y + 12} ${R - 13} ${y - 9} Z" fill="${INK}" stroke="${c}" stroke-width="2.4"/><path d="M${L + 13} ${y - 7} L${R - 13} ${y - 7} M${L - 15} ${y - 8} L${L - 24} ${y - 8} M${R + 15} ${y - 8} L${R + 24} ${y - 8}" stroke="${c}" stroke-width="3"/><path d="M${L - 9} ${y - 5} L${L - 3} ${y - 5}" stroke="#fff" stroke-width="2" opacity=".6" stroke-linecap="round"/>`;
      case 4: return `<rect x="${L - 22}" y="${y - 10}" width="${2 * d + 44}" height="20" rx="10" fill="${c}" opacity=".85"/><rect x="${L - 16}" y="${y - 4}" width="${2 * d + 32}" height="4" rx="2" fill="#fff" opacity=".55"/>`;
      case 5: return `<g fill="${c}" stroke="${INK}" stroke-width="1.6">${[L, R].map(x => `<path d="M${x} ${y + 11} C${x - 18} ${y} ${x - 12} ${y - 13} ${x - 5} ${y - 11} C${x - 2} ${y - 10} ${x} ${y - 7} ${x} ${y - 5} C${x} ${y - 7} ${x + 2} ${y - 10} ${x + 5} ${y - 11} C${x + 12} ${y - 13} ${x + 18} ${y} ${x} ${y + 11} Z"/>`).join('')}</g><path d="M${L + 10} ${y - 4} L${R - 10} ${y - 4}" stroke="${INK}" stroke-width="2"/>`;
      case 6: return `<path d="M${R - 12} ${y - 10} Q${R} ${y - 14} ${R + 12} ${y - 10} Q${R + 13} ${y + 8} ${R} ${y + 11} Q${R - 13} ${y + 8} ${R - 12} ${y - 10} Z" fill="${c}"/><path d="M${R - 12} ${y - 8} L${L - 24} ${y - 22} M${R + 12} ${y - 8} L${R + 26} ${y - 4}" stroke="${c}" stroke-width="2.4"/>`;   // parche
    }
    return '';
  }

  let uid = 0;
  function svg(spec, vb) {
    const o = typeof spec === 'string' ? decode(spec) : { ...DEF, ...spec };
    const id = 'a' + (++uid);
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb || '0 0 200 200'}">${background(o, id)}<g stroke="${INK}" stroke-width="${LINE}" stroke-linejoin="round">${hairBack(o)}</g>${body(o)}${ears(o)}
      <path d="${headPath(o.head)}" fill="${C(o.skin)}" stroke="${INK}" stroke-width="${LINE}"/>
      <clipPath id="h${id}"><path d="${headPath(o.head)}"/></clipPath><g clip-path="url(#h${id})" opacity=".5">${hairFront(o, true)}</g>
      ${marks(o)}${beard(o)}${nose(o)}${mouth(o)}${eyes(o)}${brows(o)}${hairFront(o)}<g stroke="${INK}" stroke-width="${LINE}" stroke-linejoin="round">${hat(o)}</g>${glasses(o)}</svg>`;
  }
  const url = (spec, vb) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg(spec, vb));

  // Al azar (para empezar o para inspirarse)
  const SKINS = ['ffe0c8', 'f2c7a5', 'e8b088', 'd39a6e', 'b97a4e', '8d5532', '5e3a22', '9be3a6', '9cc7ff', 'c9a6ff'];
  const HAIRS = ['1f1a17', '3a2a20', '6b4426', 'a8662f', 'e0b45a', 'f2e3b3', 'b8b8c0', 'e04848', 'ff7ac0', '4a7ce0', '2fbf8f', '9b5de5', 'ffffff'];
  const VIVID = ['c8453c', 'e3784d', 'eba13a', 'e9cf6b', '9cb86a', '4f9573', '4f9fa3', '4d79a8', '33507a', '6d5a9c', 'a95f8c', '45434a', 'f4efe6', 'd9cfbf'];
  // (fondos: tonos de cartel, que no se peleen con la ropa)
  const BGS = ['eba13a', 'e9cf6b', 'e3784d', 'e7a5a0', '9cb86a', '4f9fa3', '4d79a8', '6d5a9c', 'd9cfbf', 'a8754a'];
  function random(base) {
    const r = n => Math.floor(Math.random() * n), pick = a => a[r(a.length)];
    const o = { ...DEF, ...(base || {}) };
    for (const [k, n] of F) if (n !== 'c') o[k] = r(n);
    o.skin = pick(SKINS.slice(0, 7).concat(Math.random() < .12 ? SKINS.slice(7) : [])); o.hairC = pick(HAIRS); o.beardC = o.hairC;
    o.bg = pick(BGS); o.bg2 = pick(['f4efe6', '24232a', 'ffffff']); do { o.topC = pick(VIVID); } while (o.topC === o.bg); o.top2 = pick(['ffffff', '222831', 'f0c43a']); o.hatC = pick(VIVID); o.glassC = pick(['222831', 'f0c43a', 'e04848', '4a7ce0', 'f2f4f8']);
    o.eyeC = pick(['5a3a22', '8a6234', '3f7d4a', '4d79a8', '6f8aa0']); o.hatC = pick(VIVID.filter(c => c !== o.bg));
    if (o.hairC === 'e04848' || o.hairC === 'ff7ac0' || o.hairC === '4a7ce0' || o.hairC === '2fbf8f' || o.hairC === '9b5de5') { if (Math.random() < .7) o.hairC = pick(HAIRS.slice(0, 7)); } o.beardC = o.hairC; o.markC = pick(['ff7a90', 'e04848', '4a7ce0', 'f0c43a']); o.earC = pick(['f0c43a', 'c0c8d4', 'e04848']);
    if (Math.random() < .55) o.beard = 0; if (Math.random() < .6) o.hat = 0; if (Math.random() < .55) o.glass = 0; if (Math.random() < .5) o.mark = 0;
    if (o.eyes > 9 || Math.random() < .3) o.eyes = 1; o.eyeS = 1; o.eyeD = 1; if (Math.random() < .3) o.ear = 0;
    return o;
  }
  window.PNAV = { F, DEF, decode, encode, valid, svg, url, random, SKINS, HAIRS, VIVID, shade };
})();
