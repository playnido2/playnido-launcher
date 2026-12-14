// Avatares de Playnido: se dibujan aquí (SVG), pieza a pieza y con el color que se quiera. Nada se descarga de fuera.
// Un avatar se guarda como texto corto: «pa1.» y sus valores en hexadecimal separados por puntos (los colores, 6 cifras).
// (el usuario: «haz un creador de avatar y que se pueda modificar muchísimo para hacerlo como queramos y con color»)
// (el usuario, otra vez: «mejora el creador de avatar, que parezca menos IA») Ahora parecen dibujados a mano, como los de una consola:
// trazo de tinta que tiembla un poco y grano de papel (o limpio, o de pegatina), sombras planas de dibujo animado (nada de degradados),
// la cabeza se puede ladear, y los ojos y la boca se suben o se bajan como en los editores de las consolas. Más piezas en todo.
// Los avatares de antes siguen valiendo: los campos nuevos van al final y, si faltan, se ponen los de por defecto.
(() => {
  // Campos, en orden. n: cuántas opciones hay; c: es un color. (No se cambia el orden: solo se añaden campos al final, hasta 40)
  const F = [
    ['bgP', 9], ['bg', 'c'], ['bg2', 'c'], ['skin', 'c'], ['head', 5], ['mark', 9], ['markC', 'c'],
    ['eyes', 14], ['eyeC', 'c'], ['eyeS', 3], ['eyeD', 3], ['brows', 7], ['nose', 5], ['mouth', 14],
    ['hair', 32], ['hairC', 'c'], ['beard', 8], ['beardC', 'c'], ['hat', 18], ['hatC', 'c'], ['glass', 9], ['glassC', 'c'],
    ['top', 11], ['topC', 'c'], ['top2', 'c'], ['ear', 4], ['earC', 'c'],
    // (nuevos)
    // (13-12-2026: style 3 = realista; los de antes, del 0 al 2, se ven igual que siempre)
    ['eyeY', 5], ['mouthY', 5], ['tilt', 5], ['build', 3], ['acc', 7], ['accC', 'c'], ['earS', 4], ['style', 5], ['blush', 2],
    // (09-12-2026, el usuario: «añade más personalización y peinados de hoy en día») mechas de color
    ['hairM', 3], ['hairMC', 'c'],
  ];
  const OLD = 27;   // (los avatares de antes tienen 27 campos)
  const DEF = { bgP: 1, bg: 'eba13a', bg2: 'f4efe6', skin: 'f2c7a5', head: 0, mark: 0, markC: 'ff7a90', eyes: 1, eyeC: '3b7bd9', eyeS: 1, eyeD: 1,
    brows: 2, nose: 1, mouth: 0, hair: 1, hairC: '3a2a20', beard: 0, beardC: '3a2a20', hat: 0, hatC: 'e04848', glass: 0, glassC: '222831',
    top: 0, topC: '4f9573', top2: 'f4efe6', ear: 0, earC: 'e9cf6b',
    eyeY: 2, mouthY: 2, tilt: 2, build: 1, acc: 0, accC: 'c8453c', earS: 0, style: 4, blush: 1, hairM: 0, hairMC: 'f2e3b3' };
  const hexOk = s => /^[0-9a-f]{6}$/.test(s);
  function decode(str) {
    const o = { ...DEF, style: 0 };
    const p = String(str || '').split('.'); if (p[0] !== 'pa1') return o;
    F.forEach(([k, n], i) => { const v = p[i + 1]; if (v == null) return;
      if (n === 'c') { if (hexOk(v)) o[k] = v; } else { const x = parseInt(v, 16); if (x >= 0 && x < n) o[k] = x; } });
    // (los de antes no tenían colorete por defecto)
    if (p.length - 1 <= OLD) o.blush = 0;
    return o;
  }
  const encode = o => 'pa1.' + F.map(([k, n]) => n === 'c' ? (hexOk(o[k]) ? o[k] : DEF[k]) : Math.max(0, Math.min(n - 1, o[k] | 0)).toString(16)).join('.');
  // (vale con los campos de antes —27— o con los de ahora; el servidor de amigos acepta de 20 a 40)
  const VALID_RX = new RegExp(`^pa1(\\.[0-9a-f]{1,6}){${OLD},40}$`);
  const valid = s => typeof s === 'string' && s.length < 300 && VALID_RX.test(s);

  // Colores: más claro / más oscuro
  function shade(h, a) {
    const n = parseInt(h, 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    const f = v => Math.round(a < 0 ? v * (1 + a) : v + (255 - v) * a);
    return '#' + [f(r), f(g), f(b)].map(v => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('');
  }
  // Un poco más cálido u oscuro, para las sombras planas (como un rotulador encima)
  function warm(h, a) {
    const n = parseInt(h, 16); const r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    const k = 1 - a; return '#' + [r * k + 40 * a, g * k + 14 * a, b * k + 30 * a].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  }
  const C = h => '#' + h;
  // (tinta cálida: el contorno de todo, como un dibujo a mano. En el estilo realista -REAL, 13-12-2026- el contorno es más fino y suave; la
  // piel, el pelo y la ropa llevan volumen -degradados y sombras difuminadas- y la cara, otras proporciones. svg() lo cambia mientras pinta)
  const INK0 = '#2a2124', LINE0 = 2.6;
  let INK = INK0, LINE = LINE0, REAL = false, RID = '';

  // Medidas de la cabeza según su forma: [semiancho, alto arriba, alto abajo]
  const HEADS0 = [[44, 48, 48], [40, 52, 52], [45, 46, 50], [50, 46, 46], [42, 50, 44]];
  // (realista: más estrecha y con más barbilla, como una cabeza de verdad)
  const HEADSR = [[41, 49, 53], [38, 52, 56], [42, 47, 54], [46, 47, 50], [40, 51, 48]];
  let HEADS = HEADS0;
  function headPath(t, cx = 100, cy = 90) {
    const [w, up, dn] = HEADS[t];
    if (t === 2) return `M${cx - w} ${cy - up + 26} Q${cx - w} ${cy - up} ${cx - w + 26} ${cy - up} L${cx + w - 26} ${cy - up} Q${cx + w} ${cy - up} ${cx + w} ${cy - up + 26} L${cx + w} ${cy + dn - 30} Q${cx + w} ${cy + dn} ${cx} ${cy + dn} Q${cx - w} ${cy + dn} ${cx - w} ${cy + dn - 30} Z`;
    if (t === 4) return `M${cx - w} ${cy - 6} C${cx - w} ${cy - up - 8} ${cx + w} ${cy - up - 8} ${cx + w} ${cy - 6} C${cx + w} ${cy + 24} ${cx + 18} ${cy + dn} ${cx} ${cy + dn} C${cx - 18} ${cy + dn} ${cx - w} ${cy + 24} ${cx - w} ${cy - 6} Z`;
    // (ovalada y redonda: un poco más llenas de mofletes que de sien, como una cara de verdad)
    return `M${cx - w} ${cy} C${cx - w} ${cy - up * 1.33} ${cx + w} ${cy - up * 1.33} ${cx + w} ${cy} C${cx + w} ${cy + dn * 1.28} ${cx - w * 0.96} ${cy + dn * 1.36} ${cx - w} ${cy} Z`;
  }
  // Dónde va cada cosa de la cara (como los editores de consola: los ojos y la boca se suben o se bajan)
  const EYO = [-7, -3.5, 0, 3.5, 7], MOO = [-6, -3, 0, 3.5, 7], TILT = [-8, -4, 0, 4, 8];
  // (realista: los ojos en la mitad de la cabeza y la boca un poco más abajo)
  const eyeY = o => 92 + EYO[o.eyeY] + (REAL ? 3 : 0), mouthY = o => 118 + MOO[o.mouthY] + (REAL ? 5 : 0), noseY = o => 104 + (EYO[o.eyeY] + MOO[o.mouthY]) / 2 + (REAL ? 4.5 : 0);

  // ---- piezas ----
  // (sin degradados ni rayos: fondos planos y los dibujos del fondo tono sobre tono, como un cromo o una pegatina)
  function background(o, id) {
    const a = C(o.bg), b = C(o.bg2), soft = `fill="${b}" opacity=".22"`;
    const base = `<rect x="-60" y="-60" width="320" height="320" fill="${a}"/>`;   // (más grande: las miniaturas que miran por encima o por debajo)
    if (o.bgP === 0) return base;
    if (o.bgP === 1) return base + `<circle cx="100" cy="96" r="74" ${soft}/>`;
    if (o.bgP === 2) { let d = ''; for (let y = 12; y < 200; y += 24) for (let x = (y / 24 % 2) * 12 + 8; x < 200; x += 24) d += `<circle cx="${x}" cy="${y}" r="2.6"/>`; return base + `<g ${soft}>${d}</g>`; }
    if (o.bgP === 3) { let d = ''; for (let i = -200; i < 400; i += 30) d += `<path d="M${i} 0 L${i + 12} 0 L${i - 188} 200 L${i - 200} 200 Z"/>`; return base + `<g ${soft}>${d}</g>`; }
    if (o.bgP === 4) { let d = ''; for (let y = 18; y < 200; y += 26) d += `<path d="M-10 ${y} q12.5 -8 25 0 t25 0 t25 0 t25 0 t25 0 t25 0 t25 0 t25 0 t25 0" fill="none" stroke="${b}" stroke-width="3" stroke-linecap="round"/>`; return base + `<g opacity=".25">${d}</g>`; }
    if (o.bgP === 5) return base + `<path d="M0 132 L200 132 L200 200 L0 200 Z" fill="${b}"/><path d="M0 132 L200 132" stroke="${INK}" stroke-width="${LINE}" opacity=".35"/>`;
    if (o.bgP === 6) { let d = ''; for (let y = 0; y < 200; y += 25) for (let x = (y / 25 % 2) * 25; x < 200; x += 50) d += `<rect x="${x}" y="${y}" width="25" height="25"/>`; return base + `<g fill="${b}" opacity=".16">${d}</g>`; }   // cuadros
    if (o.bgP === 7) {   // confeti (siempre el mismo dibujo: que no cambie al tocar otra cosa)
      let s = 11, d = ''; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
      for (let i = 0; i < 26; i++) { const x = r() * 200, y = r() * 200, k = r(), an = Math.round(r() * 180);
        d += k < .4 ? `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="9" height="3.4" rx="1.5" transform="rotate(${an} ${x.toFixed(1)} ${y.toFixed(1)})"/>` : k < .7 ? `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.8"/>` : `<path d="M${x.toFixed(1)} ${y.toFixed(1)} l4 -7 l4 7 Z" transform="rotate(${an} ${x.toFixed(1)} ${y.toFixed(1)})"/>`; }
      return base + `<g fill="${b}" opacity=".4">${d}</g>`;
    }
    let d = '';   // tramas: puntos de imprenta, más gordos hacia abajo
    for (let y = 6; y < 200; y += 11) for (let x = (y / 11 % 2) * 5.5 + 3; x < 200; x += 11) d += `<circle cx="${x}" cy="${y}" r="${(0.4 + y / 200 * 3.4).toFixed(2)}"/>`;
    return base + `<g fill="${b}" opacity=".3">${d}</g>`;
  }
  const TORSO = ['M40 205 C40 172 64 153 100 153 C136 153 160 172 160 205 Z', 'M28 205 C28 168 58 150 100 150 C142 150 172 168 172 205 Z', 'M16 205 C16 164 52 147 100 147 C148 147 184 164 184 205 Z'];
  function body(o, id) {
    const c = C(o.topC), dk = shade(o.topC, -.25), lt = shade(o.topC, .25), sk = C(o.skin), skd = shade(o.skin, -.18), t2 = C(o.top2);
    const torso = TORSO[o.build] || TORSO[1];
    // (realista: el cuello más fino, con la sombra difuminada que le echa la barbilla)
    let h = REAL ? `<path d="M88 118 L112 118 L113 160 L87 160 Z" fill="${skd}" stroke="${INK}" stroke-width="${LINE}"/><ellipse cx="100" cy="${90 + HEADS[o.head][2] + 2}" rx="${HEADS[o.head][0] * .55}" ry="9" fill="${shade(o.skin, -.45)}" opacity=".55" filter="url(#b${id})"/>`
      : `<path d="M86 118 L114 118 L114 160 L86 160 Z" fill="${skd}" stroke="${INK}" stroke-width="${LINE}"/>`;
    if (o.top === 1) h += `<path d="M64 156 C70 138 130 138 136 156 L124 166 C112 156 88 156 76 166 Z" fill="${dk}"/>`;   // capucha
    if (o.top === 9) h += `<path d="M84 128 L116 128 L118 158 L82 158 Z" fill="${c}" stroke="${INK}" stroke-width="${LINE}"/><path d="M84 136 L116 136 M84 144 L117 144" stroke="${dk}" stroke-width="2"/>`;   // cuello alto
    h += `<path d="${torso}" fill="${REAL ? `url(#tg${id})` : c}" stroke="${INK}" stroke-width="${LINE}" stroke-linejoin="round"/>`;
    // sombra plana en el lado de la derecha (la luz viene de arriba a la izquierda); en el realista, difuminada y con un par de pliegues
    h += `<clipPath id="tc${id}"><path d="${torso}"/></clipPath><g clip-path="url(#tc${id})">` + (REAL ? `<ellipse cx="176" cy="204" rx="46" ry="52" fill="${dk}" opacity=".3" filter="url(#b${id})"/><path d="M62 186 Q70 176 78 172 M138 186 Q130 176 122 172" fill="none" stroke="${dk}" stroke-width="2.2" opacity=".35" filter="url(#b1${id})"/>`
      : `<ellipse cx="176" cy="204" rx="46" ry="52" fill="${dk}" opacity=".45"/>`);
    if (o.top === 4) h += `<g fill="${t2}" opacity=".85"><rect x="0" y="172" width="200" height="7"/><rect x="0" y="188" width="200" height="7"/></g>`;
    if (o.top === 7) h += `<path d="M70 176 L130 176 L134 205 L66 205 Z" fill="${t2}" stroke="${INK}" stroke-width="2"/><path d="M76 176 L72 150 M124 176 L128 150" stroke="${t2}" stroke-width="7" stroke-linecap="round"/><circle cx="76" cy="178" r="3" fill="${INK}"/><circle cx="124" cy="178" r="3" fill="${INK}"/>`;   // peto
    if (o.top === 10) h += `<path d="M0 140 L72 140 Q64 176 76 205 L0 205 Z M200 140 L128 140 Q136 176 124 205 L200 205 Z M80 140 Q100 180 120 140 Z" fill="${sk}"/><path d="M72 146 Q64 176 76 205 M128 146 Q136 176 124 205 M82 148 Q100 180 118 148" fill="none" stroke="${INK}" stroke-width="2.2"/>`;   // camiseta de tirantes
    h += `</g>`;
    if (o.top === 10) h += `<path d="${torso}" fill="none" stroke="${INK}" stroke-width="${LINE}" stroke-linejoin="round"/>`;
    if (o.top === 0) h += `<path d="M84 151 Q100 168 116 151" fill="${skd}" stroke="${dk}" stroke-width="3"/>`;
    if (o.top === 1) h += `<path d="M84 152 Q100 170 116 152" fill="${skd}"/><path d="M92 165 L90 186 M108 165 L110 186" stroke="${t2}" stroke-width="2.6" stroke-linecap="round"/><path d="M70 205 L70 190 Q100 182 130 190 L130 205" fill="${dk}" opacity=".35"/>`;
    if (o.top === 2) h += `<path d="M86 151 Q100 166 114 151" fill="${skd}"/><path d="M84 149 L100 166 L92 176 L78 156 Z M116 149 L100 166 L108 176 L122 156 Z" fill="${t2}" stroke="${INK}" stroke-width="1.6"/><path d="M100 168 L100 205" stroke="${dk}" stroke-width="2"/><circle cx="100" cy="180" r="2" fill="${dk}"/><circle cx="100" cy="193" r="2" fill="${dk}"/>`;
    if (o.top === 3) h += `<path d="M86 150 L100 176 L114 150 Z" fill="${skd}"/><path d="M84 150 L100 178 L116 150" fill="none" stroke="${dk}" stroke-width="3"/>`;
    if (o.top === 4) h += `<path d="M84 151 Q100 168 116 151" fill="${skd}" stroke="${lt}" stroke-width="4"/>`;
    if (o.top === 5) h += `<path d="M86 151 L100 205 L114 151 Z" fill="${t2}"/><path d="M84 150 L96 205 L72 205 L64 170 Z M116 150 L104 205 L128 205 L136 170 Z" fill="${dk}" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/><path d="M86 151 Q100 162 114 151" fill="${skd}"/>`;
    if (o.top === 6) h += `<path d="M84 151 Q100 168 116 151" fill="${skd}" stroke="${dk}" stroke-width="3"/><rect x="87" y="175" width="26" height="22" rx="4" fill="${t2}" opacity=".9"/><path d="M93 186 L98 181 L103 186 L98 191 Z M103 186 L107 182" fill="${c}"/>`;   // camiseta con dibujo
    if (o.top === 7) h += `<path d="M84 151 Q100 166 116 151" fill="${skd}" stroke="${dk}" stroke-width="3"/>`;
    if (o.top === 8) h += `<path d="M84 151 Q100 168 116 151" fill="${t2}" stroke="${INK}" stroke-width="1.6"/><path d="M86 153 Q100 165 114 153" fill="${skd}"/><path d="M40 176 L52 168 M160 176 L148 168" stroke="${t2}" stroke-width="5"/><text x="100" y="199" text-anchor="middle" font-family="Arial Black,Arial,sans-serif" font-weight="900" font-size="24" fill="${t2}" stroke="${INK}" stroke-width="1.2">7</text>`;   // de equipo
    return h;
  }
  // Cosas del cuello (bufanda, pajarita…): encima de la ropa y debajo de la barbilla
  function acc(o) {
    const c = C(o.accC), dk = shade(o.accC, -.28), lt = shade(o.accC, .3);
    switch (o.acc) {
      case 1: return `<path d="M72 146 Q100 162 128 146 L132 160 Q100 178 68 160 Z" fill="${c}" stroke="${INK}" stroke-width="${LINE}" stroke-linejoin="round"/><path d="M110 164 L114 196 L128 194 L121 160 Z" fill="${c}" stroke="${INK}" stroke-width="${LINE}" stroke-linejoin="round"/><path d="M114 182 L126 180 M113 188 L127 186" stroke="${dk}" stroke-width="2"/><path d="M78 156 L82 151 M90 160 L93 154 M104 160 L106 154" stroke="${lt}" stroke-width="2" stroke-linecap="round"/>`;   // bufanda
      case 2: return `<path d="M100 160 L84 151 L84 169 Z M100 160 L116 151 L116 169 Z" fill="${c}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/><rect x="95.5" y="155.5" width="9" height="9" rx="2.5" fill="${dk}" stroke="${INK}" stroke-width="2"/>`;   // pajarita
      case 3: return `<path d="M82 151 Q100 176 118 151" fill="none" stroke="${c}" stroke-width="2.4"/><circle cx="100" cy="166" r="5" fill="${c}" stroke="${INK}" stroke-width="1.8"/><circle cx="98.5" cy="164.5" r="1.4" fill="#fff" opacity=".7"/>`;   // collar
      case 4: return `<path d="M74 148 Q100 176 126 148" fill="none" stroke="${INK}" stroke-width="5"/><path d="M74 148 Q100 176 126 148" fill="none" stroke="${c}" stroke-width="2.6"/><rect x="62" y="140" width="16" height="22" rx="7" fill="${c}" stroke="${INK}" stroke-width="${LINE}" transform="rotate(-20 70 151)"/><rect x="122" y="140" width="16" height="22" rx="7" fill="${c}" stroke="${INK}" stroke-width="${LINE}" transform="rotate(20 130 151)"/>`;   // cascos al cuello
      case 5: return `<path d="M80 148 L120 148 L100 176 Z" fill="${c}" stroke="${INK}" stroke-width="${LINE}" stroke-linejoin="round"/><circle cx="92" cy="155" r="1.6" fill="${lt}"/><circle cx="106" cy="157" r="1.6" fill="${lt}"/><circle cx="100" cy="166" r="1.6" fill="${lt}"/>`;   // pañuelo
      case 6: return `<path d="M62 158 L56 205 M138 158 L144 205" stroke="${INK}" stroke-width="12" stroke-linecap="round"/><path d="M62 158 L56 205 M138 158 L144 205" stroke="${c}" stroke-width="8" stroke-linecap="round"/><rect x="51" y="182" width="11" height="7" rx="2" fill="${dk}" stroke="${INK}" stroke-width="1.4"/><rect x="138" y="182" width="11" height="7" rx="2" fill="${dk}" stroke="${INK}" stroke-width="1.4"/>`;   // mochila
    }
    return '';
  }
  function ears(o) {
    const w = HEADS[o.head][0], sk = REAL ? `url(#sk${RID})` : C(o.skin), skd = shade(o.skin, -.15), L = 100 - w, R = 100 + w;
    const st = `stroke="${INK}" stroke-width="${LINE}" stroke-linejoin="round"`;
    let h;
    if (o.earS === 2) h = `<path d="M${L + 3} 86 Q${L - 12} 80 ${L - 20} 68 Q${L - 16} 92 ${L - 4} 108 Q${L + 2} 104 ${L + 3} 96 Z" fill="${sk}" ${st}/><path d="M${L - 2} 90 Q${L - 9} 84 ${L - 13} 78 Q${L - 10} 94 ${L - 3} 102 Z" fill="${skd}"/>`
      + `<path d="M${R - 3} 86 Q${R + 12} 80 ${R + 20} 68 Q${R + 16} 92 ${R + 4} 108 Q${R - 2} 104 ${R - 3} 96 Z" fill="${sk}" ${st}/><path d="M${R + 2} 90 Q${R + 9} 84 ${R + 13} 78 Q${R + 10} 94 ${R + 3} 102 Z" fill="${skd}"/>`;
    else {
      const [rx, ry, ix, iy] = o.earS === 1 ? [6.5, 9, 3.2, 5] : o.earS === 3 ? [13, 16, 6.5, 10] : [9, 12, 4.5, 7];
      h = `<ellipse cx="${L - 2}" cy="96" rx="${rx}" ry="${ry}" fill="${sk}" ${st}/><ellipse cx="${L - 1}" cy="96" rx="${ix}" ry="${iy}" fill="${skd}"/>
      <ellipse cx="${R + 2}" cy="96" rx="${rx}" ry="${ry}" fill="${sk}" ${st}/><ellipse cx="${R + 1}" cy="96" rx="${ix}" ry="${iy}" fill="${skd}"/>`;
    }
    const e = C(o.earC), ey = o.earS === 1 ? 104 : o.earS === 3 ? 112 : 108;
    if (o.ear === 1) h += `<circle cx="${L - 3}" cy="${ey}" r="3" fill="${e}" stroke="${INK}" stroke-width="1"/><circle cx="${R + 3}" cy="${ey}" r="3" fill="${e}" stroke="${INK}" stroke-width="1"/>`;
    if (o.ear === 2) h += `<circle cx="${L - 3}" cy="${ey + 5}" r="5" fill="none" stroke="${e}" stroke-width="2.4"/><circle cx="${R + 3}" cy="${ey + 5}" r="5" fill="none" stroke="${e}" stroke-width="2.4"/>`;
    if (o.ear === 3) h += `<path d="M${L - 3} ${ey - 1} l0 8 l-4 6 l8 0 l-4 -6" fill="${e}"/><path d="M${R + 3} ${ey - 1} l0 8 l-4 6 l8 0 l-4 -6" fill="${e}"/>`;
    return h;
  }
  function marks(o) {
    const m = C(o.markC), sk = shade(o.skin, -.35), ny = noseY(o);
    if (o.mark === 1) return `<ellipse cx="72" cy="110" rx="9" ry="5" fill="${m}" opacity=".45"/><ellipse cx="128" cy="110" rx="9" ry="5" fill="${m}" opacity=".45"/>`;
    if (o.mark === 2) return [[66, 104], [72, 108], [78, 104], [70, 112], [122, 104], [128, 108], [134, 104], [130, 112]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.5" fill="${sk}"/>`).join('');
    if (o.mark === 3) return `<path d="M124 80 L136 112" stroke="${shade(o.skin, -.3)}" stroke-width="2.4" stroke-linecap="round"/><path d="M126 90 L134 88 M128 98 L136 96 M131 106 L138 104" stroke="${shade(o.skin, -.3)}" stroke-width="1.6"/>`;
    if (o.mark === 4) return `<circle cx="126" cy="116" r="2.4" fill="${sk}"/>`;
    if (o.mark === 5) return `<path d="M60 102 L82 106 M60 110 L80 112 M140 102 L118 106 M140 110 L120 112" stroke="${m}" stroke-width="3.4" stroke-linecap="round"/>`;
    if (o.mark === 6) return `<path d="M68 106 l3 -6 l3 6 l-6 -3.5 l6 0 Z M126 106 l3 -6 l3 6 l-6 -3.5 l6 0 Z" fill="${m}"/>`;
    if (o.mark === 7) return `<g transform="rotate(-24 126 112)"><rect x="114" y="107" width="24" height="10" rx="4" fill="#f3dcc0" stroke="${INK}" stroke-width="1.6"/><rect x="122" y="107" width="8" height="10" fill="#e6c8a6"/><circle cx="117.5" cy="110" r=".8" fill="${INK}"/><circle cx="134.5" cy="114" r=".8" fill="${INK}"/></g>`;   // tirita
    if (o.mark === 8) return [[88, ny - 3], [93, ny - 6], [96, ny - 1], [104, ny - 1], [107, ny - 6], [112, ny - 3], [91, ny + 1], [109, ny + 1]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.3" fill="${sk}"/>`).join('');   // pecas en la nariz
    return '';
  }
  // (realista: ojo almendrado con el blanco algo cálido, iris con degradado y su aro, brillo, la línea de las pestañas, el pliegue del
  // párpado y la sombra que este echa sobre el ojo. Los párpados medio cerrados de 3, 6, 12 y 13, con piel por encima; 4 guiña)
  function eyesReal(o) {
    const s = [.84, .95, 1.07][o.eyeS] * (o.eyes === 5 ? 1.12 : 1), d = [13, 17, 21][o.eyeD] + 1, y = eyeY(o), sd = shade(o.skin, -.3), lash = '#231815';
    const top = { 3: 3.2, 12: 2, 6: 1.2, 13: 3.8 }[o.eyes] || 0, bot = o.eyes === 12 ? 1.6 : 0, lidY = -6.6 + top * 2.2;
    const eye = 'M-10 .5 Q-5 -6.6 1 -6.6 Q7 -6 10 -.5 Q5 5 -.5 5.2 Q-6.5 5 -10 .5 Z';
    const one = (x, closed) => {
      const t = `translate(${x} ${y}) scale(${x > 100 ? -s : s} ${s})`, k = `e${RID}${x > 100 ? 'r' : 'l'}`;
      if (closed) return `<g transform="${t}"><path d="M-9 0 Q0 5 9 -.5" fill="none" stroke="${lash}" stroke-width="1.8" stroke-linecap="round"/><path d="M-9 -5 Q0 -10 9 -5" fill="none" stroke="${sd}" stroke-width="1" opacity=".5"/></g>`;
      return `<g transform="${t}"><clipPath id="${k}"><path d="${eye}"/></clipPath>` +
        `<path d="M-10.5 -7.5 Q0 -13.5 10.5 -6.5" fill="none" stroke="${sd}" stroke-width="1.1" opacity=".55"/>` +
        `<path d="${eye}" fill="#f6f1ea"/><g clip-path="url(#${k})"><circle cy="-.6" r="5" fill="url(#ir${RID})"/><circle cy="-.6" r="5" fill="none" stroke="${shade(o.eyeC, -.5)}" stroke-width=".9"/><circle cy="-.6" r="2.3" fill="#120d0c"/><circle cx="-1.8" cy="-2.6" r="1.25" fill="#fff" opacity=".95"/><circle cx="1.8" cy="1.4" r=".6" fill="#fff" opacity=".6"/>` +
        `<path d="M-11 -8 L11 -8 L11 ${(lidY + 2.4).toFixed(1)} Q0 ${(lidY - 1).toFixed(1)} -11 ${(lidY + 3).toFixed(1)} Z" fill="#000" opacity=".16"/>` +
        (top ? `<path d="M-11 -9 L11 -9 L11 ${(lidY + 1).toFixed(1)} Q0 ${(lidY - 2.4).toFixed(1)} -11 ${(lidY + 1.6).toFixed(1)} Z" fill="url(#sk${RID})"/>` : '') +
        (bot ? `<path d="M-11 7 L11 7 L11 ${(5 - bot * 1.6).toFixed(1)} Q0 ${(5.4 - bot * 2.4).toFixed(1)} -11 ${(4 - bot).toFixed(1)} Z" fill="url(#sk${RID})"/>` : '') + `</g>` +
        `<path d="${top ? `M-10.5 ${(lidY + 1.6).toFixed(1)} Q0 ${(lidY - 2.4).toFixed(1)} 10.5 ${(lidY + 1).toFixed(1)}` : 'M-10.5 .6 Q-5 -7.2 1 -7.2 Q7 -6.6 10.5 -.6'}" fill="none" stroke="${lash}" stroke-width="2" stroke-linecap="round"/>` +
        `<path d="M-8.8 -3.2 L-11.8 -5.4${o.eyes === 11 ? ' M-6.8 -5 L-9.4 -8.2 M-4.2 -6.2 L-6 -9.6' : ''}" stroke="${lash}" stroke-width="1.3" stroke-linecap="round"/>` +
        `<path d="M-8 2.8 Q-1 6.6 8.4 1.6" fill="none" stroke="${sd}" stroke-width=".9" opacity=".6"/>` +
        (o.eyes === 13 ? `<path d="M-7 7.5 Q0 10.5 7 7" fill="none" stroke="${sd}" stroke-width="1.2" opacity=".5"/>` : '') + `</g>`;
    };
    return one(100 - d, false) + one(100 + d, o.eyes === 4);
  }
  function eyes(o) {
    if (REAL && ![2, 7, 8, 9, 10].includes(o.eyes)) return eyesReal(o);   // (estrellas, corazones, cerrados, risa y píxel: los de dibujo)
    const s = [.82, 1, 1.22][o.eyeS], d = [13, 17, 21][o.eyeD], y = eyeY(o), ec = C(o.eyeC), sk = C(o.skin), ecd = shade(o.eyeC, -.35);
    // (párpado de tinta arriba: así parecen dibujados, no pegados)
    const lid = (w, up = -8.6) => `<path d="M${-w} ${up + 3.4} Q0 ${up - 3} ${w} ${up + 3.4}" fill="none" stroke="${INK}" stroke-width="2.8" stroke-linecap="round"/>`;
    const one = (x, kind) => {
      const t = `translate(${x} ${y}) scale(${x > 100 ? -s : s} ${s})`;   // (el de la derecha, en espejo)
      if (kind === 0) return `<g transform="${t}"><ellipse rx="4.6" ry="5.2" fill="${INK}"/><circle cx="-1.5" cy="-1.8" r="1.4" fill="#fff"/></g>`;
      if (kind === 1) return `<g transform="${t}"><ellipse rx="8.5" ry="9.5" fill="#fff"/><circle cx="-.5" cy="1" r="6" fill="${ec}"/><path d="M-6 -1 Q0 -6 6 -1 Z" fill="${ecd}" opacity=".5"/><circle cx="-.5" cy="1" r="3.2" fill="${INK}"/><circle cx="-2.6" cy="-1.8" r="1.8" fill="#fff"/>${lid(8.8)}</g>`;
      if (kind === 2) return `<g transform="${t}"><path d="M-7 2 Q0 -7 7 2" fill="none" stroke="${INK}" stroke-width="3.2" stroke-linecap="round"/></g>`;
      if (kind === 3) return `<g transform="${t}"><ellipse rx="8.5" ry="8" fill="#fff"/><circle cy="2" r="5.4" fill="${ec}"/><circle cy="2" r="2.8" fill="${INK}"/><path d="M-10 -9 L10 -9 L10 0 Q0 -3 -10 0 Z" fill="${sk}"/><path d="M-9 0 Q0 -3 9 0" fill="none" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/></g>`;
      if (kind === 5) return `<g transform="${t}"><ellipse rx="7.5" ry="11" fill="${INK}"/><ellipse cy="2" rx="6" ry="8" fill="${ec}"/><ellipse cx="-2" cy="-4" rx="2.6" ry="3.4" fill="#fff"/><circle cx="2.6" cy="5" r="1.4" fill="#fff"/><path d="M-9 -9 Q0 -15 9 -9" fill="none" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/></g>`;
      if (kind === 6) return `<g transform="${t}"><ellipse rx="8.5" ry="9" fill="#fff"/><circle cy="1.5" r="5.6" fill="${ec}"/><circle cy="1.5" r="3" fill="${INK}"/><path d="M-11 -11 L11 -3 L11 -12 Z" fill="${sk}"/><path d="M-10 -9 L10 -2" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/></g>`;
      if (kind === 7) { const p = Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 4 : 10, a = -Math.PI / 2 + i * Math.PI / 5; return `${(r * Math.cos(a)).toFixed(1)} ${(r * Math.sin(a)).toFixed(1)}`; }).join(' L'); return `<g transform="${t}"><path d="M${p} Z" fill="${ec}" stroke="${INK}" stroke-width="1.4" stroke-linejoin="round"/></g>`; }
      if (kind === 8) return `<g transform="${t}"><path d="M0 8 C-12 -1 -9 -10 -4 -10 C-1.5 -10 0 -7.5 0 -6 C0 -7.5 1.5 -10 4 -10 C9 -10 12 -1 0 8 Z" fill="${ec}" stroke="${INK}" stroke-width="1.2"/></g>`;
      if (kind === 9) return `<g transform="${t}"><path d="M-8 -1 Q0 7 8 -1" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"/><path d="M-7 1 L-10 5 M0 4 L0 8 M7 1 L10 5" stroke="${INK}" stroke-width="2" stroke-linecap="round"/></g>`;
      if (kind === 10) return `<g transform="${t}"><rect x="-8" y="-3" width="16" height="6" rx="3" fill="${INK}"/><rect x="-6" y="-2" width="5" height="2" rx="1" fill="${ec}"/></g>`;   // ojos de píxel
      if (kind === 11) return `<g transform="${t}"><ellipse rx="8.5" ry="9.5" fill="#fff"/><circle cx="-.5" cy="1" r="6" fill="${ec}"/><circle cx="-.5" cy="1" r="3.2" fill="${INK}"/><circle cx="-2.6" cy="-1.8" r="1.8" fill="#fff"/>${lid(9.2)}<path d="M7 -6 L12 -10 M8.6 -2.6 L13.6 -5" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/></g>`;   // pestañas
      if (kind === 12) return `<g transform="${t}"><ellipse rx="8.5" ry="7" fill="#fff"/><circle cy="1" r="5" fill="${ec}"/><circle cy="1" r="2.6" fill="${INK}"/><path d="M-11 -9 L11 -9 L11 -2 Q0 -4.5 -11 -1 Z M-11 9 L11 9 L11 5 Q0 3.5 -11 5 Z" fill="${sk}"/><path d="M-9.5 -1.4 Q0 -4.6 9.5 -2.4" fill="none" stroke="${INK}" stroke-width="2.8" stroke-linecap="round"/></g>`;   // decididos
      if (kind === 13) return `<g transform="${t}"><ellipse cy="1" rx="4.4" ry="4" fill="${INK}"/><path d="M-7.5 -1.5 Q0 -4 7.5 -1.5" fill="none" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/><path d="M-6 7.5 Q0 10.5 6 7.5" fill="none" stroke="${shade(o.skin, -.3)}" stroke-width="1.8" stroke-linecap="round"/></g>`;   // cansados
      return '';
    };
    if (o.eyes === 4) return one(100 - d, 1) + one(100 + d, 2);
    return one(100 - d, o.eyes) + one(100 + d, o.eyes);
  }
  function brows(o) {
    const d = [13, 17, 21][o.eyeD], y = eyeY(o) - 15 - (o.eyeS === 2 ? 3 : 0), c = shade(o.hairC, -.1);
    const L = 100 - d, R = 100 + d;
    const st = w => `fill="none" stroke="${c}" stroke-width="${REAL ? w * .8 : w}" stroke-linecap="round"${REAL ? ' opacity=".88"' : ''}`;
    // (un poco distintas la una de la otra, como en una cara de verdad)
    if (o.brows === 1) return `<path d="M${L - 8} ${y} L${L + 8} ${y - .6} M${R - 8} ${y - .4} L${R + 8} ${y + .4}" ${st(3.4)}/>`;
    if (o.brows === 2) return `<path d="M${L - 9} ${y + 2} Q${L - 1} ${y - 6} ${L + 9} ${y + 1} M${R - 9} ${y + 1} Q${R + 1} ${y - 5} ${R + 9} ${y + 2.5}" ${st(3.4)}/>`;
    if (o.brows === 3) return `<path d="M${L - 9} ${y - 4} L${L + 9} ${y + 3} M${R + 9} ${y - 4} L${R - 9} ${y + 3}" ${st(3.8)}/>`;
    if (o.brows === 4) return `<path d="M${L - 9} ${y + 3} L${L + 8} ${y - 4} M${R + 9} ${y + 3} L${R - 8} ${y - 4}" ${st(3.4)}/>`;
    if (o.brows === 5) return `<path d="M${L - 10} ${y + 1} Q${L} ${y - 6} ${L + 10} ${y} M${R - 10} ${y} Q${R} ${y - 6} ${R + 10} ${y + 1}" ${st(6.5)}/>`;
    if (o.brows === 6) return `<path d="M${L - 9} ${y} Q${L} ${y - 4} ${L + 9} ${y} M${R - 9} ${y - 5} Q${R} ${y - 11} ${R + 9} ${y - 5}" ${st(3.4)}/>`;
    return '';
  }
  // (realista: la sombra del tabique, la de debajo de la punta, un brillo y las aletas; cada nariz, de un tamaño)
  function noseReal(o) {
    const y = noseY(o), k = [.75, 1, 1.12, 1.28, .9][o.nose], c = shade(o.skin, -.32), w = 5.5 * k;
    return `<path d="M${97 - k} ${y - 15 * k} Q${95.5 - k} ${y - 6} ${100 - w} ${y + 1}" fill="none" stroke="${c}" stroke-width="1.6" opacity=".4" filter="url(#b1${RID})"/>` +
      `<ellipse cx="100" cy="${y + 1.5}" rx="${w + 1.5}" ry="${3.6 * k}" fill="${c}" opacity=".3" filter="url(#b1${RID})"/>` +
      `<ellipse cx="100.5" cy="${y - 2}" rx="${1.5 * k}" ry="${2.6 * k}" fill="#fff" opacity=".22"/>` +
      `<path d="M${100 - w} ${y + 2.4} q${1.6 * k} ${1.9 * k} ${3.6 * k} ${.5 * k} M${100 + w} ${y + 2.4} q${-1.6 * k} ${1.9 * k} ${-3.6 * k} ${.5 * k}" fill="none" stroke="${c}" stroke-width="1.5" stroke-linecap="round" opacity=".85"/>`;
  }
  function nose(o) {
    if (REAL) return noseReal(o);
    const c = shade(o.skin, -.22), y = noseY(o);
    if (o.nose === 1) return `<path d="M96 ${y + 1} Q100 ${y + 4} 104 ${y + 1}" fill="none" stroke="${c}" stroke-width="2.4" stroke-linecap="round"/><ellipse cx="99" cy="${y - 1}" rx="3.6" ry="2.6" fill="${c}" opacity=".55"/>`;
    if (o.nose === 2) return `<path d="M100 ${y - 10} Q95 ${y + 2} 101 ${y + 4}" fill="none" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/>`;
    if (o.nose === 3) return `<ellipse cx="100" cy="${y - 2}" rx="6" ry="5" fill="${shade(o.skin, -.1)}"/><path d="M93 ${y + 2} Q100 ${y + 8} 107 ${y + 2}" fill="none" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/>`;
    if (o.nose === 4) return `<circle cx="96" cy="${y + 2}" r="1.6" fill="${c}"/><circle cx="104" cy="${y + 2}" r="1.6" fill="${c}"/>`;
    return '';
  }
  // (realista: las bocas cerradas con labios -el de arriba más oscuro, brillo en el de abajo- y su sombra debajo; las abiertas, las de dibujo)
  const mix = (a, b, t) => '#' + [16, 8, 0].map(s => Math.round(((parseInt(a, 16) >> s) & 255) * (1 - t) + ((parseInt(b, 16) >> s) & 255) * t).toString(16).padStart(2, '0')).join('');
  function mouthReal(o) {
    const y = mouthY(o), k = { 0: 2.6, 3: 0, 4: 1.4, 6: -2.4, 13: 3.6 }[o.mouth], w = o.mouth === 13 ? 13 : 11;
    const lip = mix(o.skin, 'b8545a', .45).slice(1), x0 = 100 - w, x1 = 100 + w, yc = y - k, sk = o.mouth === 4 ? 1.6 : 0;
    const yl = yc + sk, yr = yc - sk, ym = y + k * .25;   // (4, media sonrisa: la comisura de la derecha más alta)
    return `<path d="M${x0} ${yl} Q${100 - w * .45} ${ym - 4.2} 100 ${ym - 2.6} Q${100 + w * .45} ${ym - 4.2} ${x1} ${yr} Q100 ${ym + .6} ${x0} ${yl} Z" fill="${shade(lip, -.22)}"/>` +
      `<path d="M${x0 + .5} ${yl + .3} Q100 ${ym + 1} ${x1 - .5} ${yr + .3} Q${100 + w * .5} ${ym + 6.2} 100 ${ym + 6.4} Q${100 - w * .5} ${ym + 6.2} ${x0 + .5} ${yl + .3} Z" fill="#${lip}"/>` +
      `<ellipse cx="100" cy="${ym + 3.4}" rx="${w * .32}" ry="1.2" fill="${shade(lip, .35)}" opacity=".55"/>` +
      `<path d="M${x0} ${yl} Q100 ${ym + 1.2} ${x1} ${yr}" fill="none" stroke="${shade(lip, -.55)}" stroke-width="1.3" stroke-linecap="round"/>` +
      (k > 1.5 ? `<path d="M${x0 - 1.5} ${yl - 1.4} q-.6 1.6 .4 3 M${x1 + 1.5} ${yr - 1.4} q.6 1.6 -.4 3" fill="none" stroke="${shade(o.skin, -.3)}" stroke-width="1" opacity=".6"/>` : '') +
      `<ellipse cx="100" cy="${ym + 10}" rx="5" ry="1.8" fill="${shade(o.skin, -.3)}" opacity=".3" filter="url(#b1${RID})"/>`;
  }
  function mouth(o) {
    if (REAL && [0, 3, 4, 6, 13].includes(o.mouth)) return mouthReal(o);
    const M = '#6b2433', T = '#ff8c9a', y = mouthY(o);
    const st = `fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"`;
    switch (o.mouth) {
      case 0: return `<path d="M88 ${y} Q101 ${y + 10} 112 ${y - 1}" ${st}/>`;
      case 1: return `<path d="M86 ${y - 2} Q100 ${y + 16} 114 ${y - 2} Z" fill="${M}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/><path d="M88 ${y - 1} L112 ${y - 1} L111 ${y + 3} L89 ${y + 3} Z" fill="#fff"/>`;
      case 2: return `<ellipse cx="100" cy="${y + 2}" rx="6" ry="7" fill="${M}" stroke="${INK}" stroke-width="2"/><ellipse cx="100" cy="${y + 6}" rx="4" ry="2.6" fill="${T}"/>`;
      case 3: return `<path d="M90 ${y + 2} Q100 ${y + 3} 110 ${y + 1.4}" ${st}/>`;
      case 4: return `<path d="M89 ${y + 3} Q102 ${y + 6} 112 ${y - 3}" ${st}/><path d="M112 ${y - 3} l3 -1" ${st}/>`;
      case 5: return `<path d="M88 ${y} Q100 ${y + 8} 112 ${y}" ${st}/><path d="M96 ${y + 4} L104 ${y + 4} L104 ${y + 10} Q100 ${y + 15} 96 ${y + 10} Z" fill="${T}" stroke="${INK}" stroke-width="1.6"/>`;
      case 6: return `<path d="M89 ${y + 6} Q100 ${y - 3} 111 ${y + 6}" ${st}/>`;
      case 7: return `<path d="M88 ${y} Q94 ${y + 7} 100 ${y} Q106 ${y + 7} 112 ${y}" ${st}/>`;
      case 8: return `<path d="M84 ${y - 4} L116 ${y - 4} Q116 ${y + 18} 100 ${y + 18} Q84 ${y + 18} 84 ${y - 4} Z" fill="${M}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/><path d="M86 ${y - 4} L114 ${y - 4} L113 ${y + 1} L87 ${y + 1} Z" fill="#fff"/><ellipse cx="100" cy="${y + 12}" rx="8" ry="4" fill="${T}"/>`;
      case 9: return `<rect x="87" y="${y - 4}" width="26" height="11" rx="4" fill="#fff" stroke="${INK}" stroke-width="2.4"/><path d="M93.5 ${y - 4} L93.5 ${y + 7} M100 ${y - 4} L100 ${y + 7} M106.5 ${y - 4} L106.5 ${y + 7} M87 ${y + 1.5} L113 ${y + 1.5}" stroke="${INK}" stroke-width="1.4"/>`;
      case 10: return `<path d="M89 ${y} Q100 ${y + 10} 111 ${y}" ${st}/><path d="M93 ${y + 3} L95 ${y + 8} L97 ${y + 4} M103 ${y + 4} L105 ${y + 8} L107 ${y + 3}" fill="#fff" stroke="${INK}" stroke-width="1.2"/>`;   // colmillos
      case 11: return `<path d="M86 ${y + 2} q3.5 -4 7 0 t7 0 t7 0 t7 0" ${st}/>`;   // nerviosa
      case 12: return `<ellipse cx="104" cy="${y + 2}" rx="3.6" ry="4.2" fill="${M}" stroke="${INK}" stroke-width="2.4"/><path d="M114 ${y - 6} q4 -3 6 1 M117 ${y + 1} q4 -1 6 3" fill="none" stroke="${INK}" stroke-width="1.6" stroke-linecap="round" opacity=".7"/>`;   // silbando
      case 13: return `<path d="M84 ${y - 3} Q100 ${y + 14} 116 ${y - 3}" ${st}/><path d="M82 ${y - 6} q1 3 3 4 M118 ${y - 6} q-1 3 -3 4" ${st} stroke-width="2.2"/>`;   // contenta
    }
    return '';
  }
  function beard(o) {
    const c = REAL ? `url(#bp${RID})` : C(o.beardC), w = HEADS[o.head][0], my = MOO[o.mouthY] + (REAL ? 4 : 0);
    const mv = (s, k = 1) => `<g transform="translate(0 ${my * k})">${s}</g>`;
    const stI = `stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"`;
    if (o.beard === 1) return `<path d="M${100 - w + 4} 104 Q${100 - w + 8} 140 100 140 Q${100 + w - 8} 140 ${100 + w - 4} 104 Q${100 + w - 12} 126 100 126 Q${100 - w + 12} 126 ${100 - w + 4} 104 Z" fill="${c}" opacity=".35"/>`;
    if (o.beard === 2) return mv(`<path d="M84 114 Q92 106 100 111 Q108 106 116 114 Q108 112 100 116 Q92 112 84 114 Z" fill="${c}" ${stI}/>`);
    if (o.beard === 3) return mv(`<path d="M86 113 Q93 107 100 111 Q107 107 114 113 Q107 112 100 115 Q93 112 86 113 Z M92 126 Q100 124 108 126 L104 138 Q100 141 96 138 Z" fill="${c}" ${stI}/>`);
    if (o.beard === 4) return `<path d="M${100 - w + 2} 96 Q${100 - w + 2} 146 100 148 Q${100 + w - 2} 146 ${100 + w - 2} 96 L${100 + w - 8} 98 Q${100 + w - 10} 112 112 ${118 + my} Q100 ${112 + my} 88 ${118 + my} Q${100 - w + 10} 112 ${100 - w + 8} 98 Z" fill="${c}" ${stI}/>` + mv(`<path d="M86 112 Q100 104 114 112 Q100 110 86 112 Z" fill="${c}"/>`);
    if (o.beard === 5) return `<path d="M${100 - w + 1} 94 Q${100 - w + 4} 140 100 142 Q${100 + w - 4} 140 ${100 + w - 1} 94 L${100 + w - 5} 95 Q${100 + w - 8} 133 100 134 Q${100 - w + 8} 133 ${100 - w + 5} 95 Z" fill="${c}"/>`;
    if (o.beard === 6) return mv(`<path d="M100 111 Q92 106 84 112 Q78 116 74 108 Q74 118 84 118 Q94 117 100 114 Q106 117 116 118 Q126 118 126 108 Q122 116 116 112 Q108 106 100 111 Z" fill="${c}" ${stI}/>`);   // bigotón
    if (o.beard === 7) return `<path d="M${100 - w + 3} 98 Q${100 - w + 2} 150 100 172 Q${100 + w - 2} 150 ${100 + w - 3} 98 L${100 + w - 9} 100 Q${100 + w - 12} 114 112 ${119 + my} Q100 ${113 + my} 88 ${119 + my} Q${100 - w + 12} 114 ${100 - w + 9} 100 Z" fill="${c}" ${stI}/><path d="M92 140 Q96 152 100 160 M108 140 Q104 152 100 160" stroke="${shade(o.beardC, -.3)}" stroke-width="1.6" fill="none"/>` + mv(`<path d="M86 112 Q100 104 114 112 Q100 110 86 112 Z" fill="${c}"/>`);   // barba larga
    return '';
  }
  // Pelo: la parte de detrás (antes de la cabeza) y la de delante
  function hairBack(o) {
    const c = REAL ? `url(#hk${RID})` : shade(o.hairC, -.12);
    switch (o.hair) {
      case 6: return `<circle cx="100" cy="74" r="66" fill="${c}"/>`;
      case 8: return `<path d="M50 80 Q46 34 100 32 Q154 34 150 80 L156 160 Q130 172 100 168 Q70 172 44 160 Z" fill="${c}"/>`;
      case 9: return `<path d="M138 70 Q172 74 166 120 Q162 146 150 156 Q158 128 144 104 Z" fill="${c}"/>`;
      case 11: return `<path d="M48 84 Q46 34 100 32 Q154 34 152 84 L152 128 Q140 134 132 128 L68 128 Q60 134 48 128 Z" fill="${c}"/>`;
      case 13: return `<circle cx="42" cy="104" r="17" fill="${c}"/><circle cx="158" cy="104" r="17" fill="${c}"/><circle cx="38" cy="128" r="13" fill="${c}"/><circle cx="162" cy="128" r="13" fill="${c}"/>`;
      case 15: return `<path d="M52 80 Q44 40 100 30 Q156 40 148 80 L150 190 L50 190 Z" fill="${c}"/>`;
      case 17: return `<path d="M62 100 Q56 150 70 164 L130 164 Q144 150 138 100 Z" fill="${c}"/>`;   // mullet
      case 18: return `<path d="M50 84 Q48 36 100 34 Q152 36 150 84 L153 128 Q150 138 138 134 L62 134 Q50 138 47 128 Z" fill="${c}"/>`;   // bob
      case 19: { let d = ''; for (let y = 112; y <= 176; y += 11) for (const x of [50, 150]) d += `<ellipse cx="${x}" cy="${y}" rx="${y > 168 ? 6 : 9}" ry="7.5" fill="${c}"/>`; return d + `<circle cx="50" cy="184" r="3.6" fill="${C(o.hatC)}"/><circle cx="150" cy="184" r="3.6" fill="${C(o.hatC)}"/>`; }   // trenzas
      case 24: return `<path d="M50 84 Q46 36 100 34 Q154 36 150 84 L155 132 L145 124 L147 144 L135 132 L131 148 L120 134 L80 134 L69 148 L65 132 L53 144 L55 124 L45 132 Z" fill="${c}"/>`;   // corte lobo
      case 25: { let d = ''; for (const x of [44, 53, 62, 138, 147, 156]) d += `<rect x="${x - 4.5}" y="76" width="9" height="${x < 100 ? 96 - (x - 44) : 96 - (156 - x)}" rx="4.5" fill="${c}"/>`; return d; }   // rastas
      case 27: return `<path d="M124 46 Q168 38 170 86 Q170 126 150 152 Q158 114 148 88 Q140 64 120 56 Z" fill="${c}"/>`;   // coleta alta
      case 29: return `<path d="M50 84 Q44 36 100 32 Q156 36 150 84 Q162 104 150 122 Q162 140 152 160 Q158 178 146 188 L54 188 Q42 178 48 160 Q38 140 50 122 Q38 104 50 84 Z" fill="${c}"/>`;   // ondas largas
      case 31: return `<path d="M50 84 Q48 36 100 34 Q152 36 150 84 L152 126 Q148 134 136 132 L64 132 Q52 134 48 126 Z" fill="${c}"/>`;   // bob con flequillo
    }
    return '';
  }
  function hairFront(o, sombra) {
    const c = REAL ? `url(#hp${RID})` : C(o.hairC), w = HEADS[o.head][0], k = (w / 44).toFixed(3), up = HEADS[o.head][1], lt = shade(o.hairC, .22);
    // (con contorno de tinta y, debajo, la sombra plana que el pelo echa en la frente)
    const g = s => `<g transform="translate(100 ${90 - up}) scale(${k} 1) translate(-100 -42)">${sombra ? `<g transform="translate(0 6)" fill="${shade(o.skin, -.22)}" stroke="none">${s.replace(/ (fill|stroke|stroke-width|opacity)="[^"]*"/g, '')}</g>` : `<g stroke="${INK}" stroke-width="${(LINE / k).toFixed(2)}" stroke-linejoin="round">${s}</g>`}</g>`;
    // brillo del pelo: una mancha plana más clara, de cómic (sin contorno; en la sombra no sale)
    const shine = sombra || REAL ? '' : `<path d="M68 58 Q80 44 100 42 Q84 50 76 62 Z" fill="${lt}" stroke="none" opacity=".75"/>`;
    const cap = `M55 92 C50 50 74 34 100 34 C126 34 150 50 145 92 C140 70 126 60 100 60 C74 60 60 70 55 92 Z`;
    switch (o.hair) {
      case 1: return g(`<path d="${cap}" fill="${c}"/>${shine}`) + mecha(o, g);
      case 2: return g(`<path d="M56 84 C52 52 74 38 100 38 C126 38 148 52 144 84 C140 66 126 56 100 56 C74 56 60 66 56 84 Z" fill="${c}" opacity=".6"/>`) + mecha(o, g);
      case 3: return g(`<path d="M55 92 L52 60 L64 66 L62 40 L78 54 L84 28 L96 48 L106 24 L114 48 L128 30 L132 54 L146 44 L142 66 L150 62 L145 92 C140 70 126 60 100 60 C74 60 60 70 55 92 Z" fill="${c}"/>`) + mecha(o, g);
      case 4: return g(`<path d="${cap}" fill="${c}"/><path d="M60 82 C64 56 96 44 128 52 C110 52 92 62 82 74 C74 80 66 84 60 82 Z" fill="${c}"/>${shine}`) + mecha(o, g);
      case 5: return g([[60, 72, 12], [70, 56, 13], [86, 46, 13], [100, 42, 14], [116, 46, 13], [131, 56, 13], [141, 72, 12], [56, 88, 9], [145, 88, 9]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`).join('')) + mecha(o, g);
      case 6: return g(`<path d="M54 86 C50 48 74 34 100 34 C126 34 150 48 146 86 C138 66 124 58 100 58 C76 58 62 66 54 86 Z" fill="${c}"/>`) + mecha(o, g);
      case 7: return g(`<circle cx="100" cy="26" r="15" fill="${c}"/><path d="${cap}" fill="${c}"/><path d="M88 32 Q100 26 112 32" stroke="${shade(o.hairC, -.3)}" stroke-width="2" fill="none"/>${shine}`) + mecha(o, g);
      case 8: return g(`<path d="M55 96 C50 50 74 34 100 34 C126 34 150 50 145 96 C140 72 122 58 102 56 L100 64 L98 56 C78 58 60 72 55 96 Z" fill="${c}"/>${shine}`) + mecha(o, g);
      case 9: return g(`<path d="${cap}" fill="${c}"/><circle cx="142" cy="66" r="6" fill="${shade(o.hairC, -.35)}"/>${shine}`) + mecha(o, g);
      case 10: return g(`<path d="M88 64 L86 30 Q100 8 114 30 L112 64 Q100 58 88 64 Z" fill="${c}"/><path d="M58 86 C56 72 64 64 74 62 M142 86 C144 72 136 64 126 62" stroke="${c}" stroke-width="3" opacity=".5" fill="none"/>`) + mecha(o, g);
      case 11: return g(`<path d="M54 96 C48 48 74 34 100 34 C126 34 152 48 146 96 L140 78 C128 70 120 68 100 68 C80 68 72 70 60 78 Z" fill="${c}"/>${shine}`) + mecha(o, g);
      case 12: return g(`<path d="M54 92 C50 48 74 34 100 34 C126 34 150 48 146 92 L144 76 L60 76 Z" fill="${c}"/><path d="M60 76 L144 76 L142 82 L62 82 Z" fill="${shade(o.hairC, -.15)}"/>`) + mecha(o, g);
      case 13: return g(`<path d="${cap}" fill="${c}"/><circle cx="58" cy="78" r="5" fill="${shade(o.hairC, -.35)}"/><circle cx="142" cy="78" r="5" fill="${shade(o.hairC, -.35)}"/>${shine}`) + mecha(o, g);
      case 14: return g(`<path d="M55 92 C50 50 74 34 100 34 C126 34 150 50 145 92 C138 74 130 66 122 62 Q118 76 104 80 Q110 70 108 62 Q92 72 74 74 Q80 68 82 62 C70 68 60 78 55 92 Z" fill="${c}"/>`) + mecha(o, g);   // flequillo despeinado
      case 15: return g(`<path d="M55 100 C50 50 74 34 100 34 C126 34 150 50 145 100 C140 72 122 58 100 58 C78 58 60 72 55 100 Z" fill="${c}"/>${shine}`) + mecha(o, g);
      case 16: return g(`<path d="${cap}" fill="${c}"/><path d="M60 66 C56 34 92 16 122 24 C144 30 152 48 146 70 C138 52 120 46 102 50 C86 52 70 58 60 66 Z" fill="${c}"/><path d="M80 34 Q104 24 128 34" fill="none" stroke="${lt}" stroke-width="3" stroke-linecap="round" opacity=".8"/>`) + mecha(o, g);   // tupé
      case 17: return g(`<path d="M55 92 C50 50 74 34 100 34 C126 34 150 50 145 92 C140 70 126 62 100 62 C74 62 60 70 55 92 Z" fill="${c}"/><path d="M76 60 L82 52 L90 60 L98 50 L106 60 L114 52 L122 60" fill="none" stroke="${shade(o.hairC, -.3)}" stroke-width="2"/>`) + mecha(o, g);   // mullet
      case 18: return g(`<path d="M55 96 C50 50 74 34 100 34 C126 34 150 50 145 96 C142 74 134 66 126 62 C108 70 84 70 64 64 C60 72 56 82 55 96 Z" fill="${c}"/>${shine}`) + mecha(o, g);   // bob
      case 19: return g(`<path d="${cap}" fill="${c}"/><path d="M100 36 L100 58" stroke="${shade(o.hairC, -.3)}" stroke-width="2.4"/>${shine}`) + mecha(o, g);   // trenzas (la raya en medio)
      case 20: return g(`<circle cx="66" cy="40" r="17" fill="${c}"/><circle cx="134" cy="40" r="17" fill="${c}"/><path d="M58 36 Q66 30 74 36 M126 36 Q134 30 142 36" fill="none" stroke="${shade(o.hairC, -.3)}" stroke-width="2"/><path d="${cap}" fill="${c}"/>${shine}`) + mecha(o, g);   // moños
      case 21: return g(`<path d="M56 84 C52 52 74 38 100 38 C126 38 148 52 144 84 C140 66 126 56 100 56 C74 56 60 66 56 84 Z" fill="${c}" opacity=".5"/><path d="M58 70 C58 36 96 24 124 30 C146 36 154 54 148 72 C140 58 124 50 104 52 C86 54 70 60 58 70 Z" fill="${c}"/><path d="M84 36 Q110 30 134 42" fill="none" stroke="${lt}" stroke-width="3" stroke-linecap="round" opacity=".8"/>`) + mecha(o, g);   // rapado a los lados
      // (09-12-2026: peinados de ahora)
      case 22: return g(`<path d="M56 86 C52 52 74 38 100 38 C126 38 148 52 144 86 C140 66 126 56 100 56 C74 56 60 66 56 86 Z" fill="${c}" opacity=".45"/><path d="M64 68 C62 42 80 33 100 33 C120 33 138 42 136 68 L131 64 L127 69 L121 63 L115 69 L109 63 L103 69 L97 63 L91 69 L85 63 L79 69 L73 63 L68 68 Z" fill="${c}"/>${shine}`) + mecha(o, g);   // degradado (crop)
      case 23: return g(`<path d="M54 98 C50 50 74 34 100 34 C126 34 150 50 146 98 C142 80 132 64 113 58 Q104 55 100 45 Q96 55 87 58 C68 64 58 80 54 98 Z" fill="${c}"/><path d="M100 36 L100 46" stroke="${shade(o.hairC, -.32)}" stroke-width="2.2" fill="none"/>${shine}`) + mecha(o, g);   // cortinilla (raya en medio)
      case 24: return g(`<path d="M53 96 C47 48 74 31 100 31 C126 31 153 48 147 96 L141 80 L137 91 L131 72 L123 81 L117 66 L109 77 L100 64 L91 77 L83 66 L77 81 L69 72 L63 91 L59 80 Z" fill="${c}"/>${shine}`) + mecha(o, g);   // corte lobo
      case 25: return g(`<path d="${cap}" fill="${c}"/>${[62, 76, 90, 104, 118, 132].map((x, i) => `<rect x="${x - 4.5}" y="${i % 2 ? 30 : 34}" width="9" height="${i % 2 ? 26 : 22}" rx="4.5" fill="${c}"/>`).join('')}<rect x="57" y="62" width="9" height="30" rx="4.5" fill="${c}"/><rect x="134" y="62" width="9" height="30" rx="4.5" fill="${c}"/>`) + mecha(o, g);   // rastas
      case 26: return g(`<path d="M56 86 C52 52 74 38 100 38 C126 38 148 52 144 86 C140 66 126 56 100 56 C74 56 60 66 56 86 Z" fill="${c}" opacity=".45"/><circle cx="100" cy="22" r="13" fill="${c}"/><path d="M66 66 C62 40 80 32 100 32 C120 32 138 40 134 66 C126 54 114 50 100 50 C86 50 74 54 66 66 Z" fill="${c}"/><path d="M80 44 Q100 36 120 44" fill="none" stroke="${shade(o.hairC, -.3)}" stroke-width="2"/><path d="M90 30 Q100 24 110 30" stroke="${shade(o.hairC, -.3)}" stroke-width="2" fill="none"/>`) + mecha(o, g);   // moño alto
      case 27: return g(`<path d="M55 90 C50 48 74 34 100 34 C126 34 150 48 145 90 C140 68 126 58 100 58 C74 58 60 68 55 90 Z" fill="${c}"/><path d="M72 50 Q100 40 128 50 M66 62 Q100 50 134 62" fill="none" stroke="${shade(o.hairC, -.28)}" stroke-width="1.8"/><rect x="122" y="38" width="12" height="9" rx="3" fill="${shade(o.hatC, -.1)}" transform="rotate(30 128 42)"/>${shine}`) + mecha(o, g);   // coleta alta
      case 28: return g(`<path d="M55 90 C50 48 74 34 100 34 C130 34 150 50 146 88 C142 74 138 68 132 64 C116 72 94 76 70 79 C64 82 58 86 55 90 Z" fill="${c}"/><path d="M74 72 Q100 68 128 58" fill="none" stroke="${shade(o.hairC, -.3)}" stroke-width="2"/>${shine}`) + mecha(o, g);   // pixie
      case 29: return g(`<path d="M55 100 C50 50 74 34 100 34 C126 34 150 50 145 100 C140 76 128 62 106 58 L100 47 L94 58 C72 62 60 76 55 100 Z" fill="${c}"/>${shine}`) + mecha(o, g);   // ondas largas
      case 30: return g(`<path d="${cap}" fill="${c}"/>${[[60, 62], [69, 50], [80, 42], [91, 37], [100, 35], [109, 37], [120, 42], [131, 50], [140, 62]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="6.5" ry="11" fill="${c}"/>`).join('')}`) + mecha(o, g);   // twists
      case 31: return g(`<path d="M54 102 C48 50 74 34 100 34 C126 34 152 50 146 102 L139 102 L137 72 L63 72 L61 102 Z" fill="${c}"/><path d="M63 72 L137 72" stroke="${shade(o.hairC, -.3)}" stroke-width="1.6"/>${shine}`) + mecha(o, g);   // bob con flequillo
    }
    return '';
  }
  // Mechas de color (encima del pelo de delante): una o las dos de delante («money piece»)
  function mecha(o, g) {
    if (!o.hairM || !o.hair || o.hair === 2) return '';
    const m = C(o.hairMC);
    const one = `<path d="M84 36 Q70 46 64 64 Q62 74 64 82 Q70 66 78 56 Q84 46 92 40 Z" fill="${m}"/>`;
    const two = one + `<path d="M116 36 Q130 46 136 64 Q138 74 136 82 Q130 66 122 56 Q116 46 108 40 Z" fill="${m}"/>`;
    return g(o.hairM === 1 ? one : two);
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
      case 10: return `<path d="M${100 - w - 3} ${top + 30} C${100 - w} ${top - 10} ${100 + w} ${top - 10} ${100 + w + 3} ${top + 30} Q100 ${top + 20} ${100 - w - 3} ${top + 30} Z" fill="${c}"/><g fill="${lt}" stroke="none"><circle cx="84" cy="${top + 6}" r="2.4"/><circle cx="100" cy="${top + 1}" r="2.4"/><circle cx="116" cy="${top + 6}" r="2.4"/><circle cx="92" cy="${top + 15}" r="2.4"/><circle cx="108" cy="${top + 15}" r="2.4"/></g><path d="M${100 + w - 2} ${top + 24} L${100 + w + 18} ${top + 32} L${100 + w + 8} ${top + 40} Z M${100 + w - 2} ${top + 24} L${100 + w + 14} ${top + 18} L${100 + w + 16} ${top + 28} Z" fill="${dk}"/>`;   // pañuelo
      case 11: return `<ellipse cx="100" cy="${top + 26}" rx="${w + 26}" ry="9" fill="${dk}"/><path d="M${100 - w + 6} ${top + 26} L${100 - w + 12} ${top - 14} Q100 ${top - 4} ${100 + w - 12} ${top - 14} L${100 + w - 6} ${top + 26} Z" fill="${c}"/><path d="M${100 - w + 8} ${top + 14} L${100 + w - 8} ${top + 14} L${100 + w - 7} ${top + 23} L${100 - w + 7} ${top + 23} Z" fill="${INK}" opacity=".75" stroke="none"/>`;   // sombrero
      case 12: return `<path d="M${100 - w - 2} ${top + 30} C${100 - w} ${top - 8} ${100 + w} ${top - 8} ${100 + w + 2} ${top + 30} Z" fill="${c}"/><path d="M${100 - w + 2} ${top + 18} L${100 - w - 22} ${top + 6} Q${100 - w - 26} ${top + 14} ${100 - w - 16} ${top + 20} L${100 - w + 2} ${top + 26} Z" fill="${dk}"/><path d="M90 ${top + 30} Q100 ${top + 18} 110 ${top + 30} Z" fill="${shade(o.skin, -.2)}"/><path d="M92 ${top + 26} L108 ${top + 26}" stroke="${dk}" stroke-width="2"/>`;   // gorra al revés
      case 13: { const fx = 100 + w - 10, fy = top + 22; return `<g transform="translate(${fx} ${fy})">${[0, 72, 144, 216, 288].map(a => `<ellipse cx="0" cy="-7" rx="5" ry="7" fill="${c}" transform="rotate(${a})"/>`).join('')}<circle r="4.4" fill="#ffd84a"/></g>`; }   // flor
      // (09-12-2026: de ahora)
      case 14: return `<path d="M${100 - w + 1} ${top + 30} C${100 - w + 3} ${top - 6} ${100 + w - 3} ${top - 6} ${100 + w - 1} ${top + 30}" fill="none" stroke="${c}" stroke-width="7" stroke-linecap="round"/>`;   // diadema
      case 15: return `<path d="M${100 - w + 3} ${top + 24} L${100 - w + 9} ${top - 10} Q100 ${top - 17} ${100 + w - 9} ${top - 10} L${100 + w - 3} ${top + 24} Z" fill="${c}"/><path d="M${100 - w - 15} ${top + 36} Q100 ${top + 16} ${100 + w + 15} ${top + 36} L${100 + w + 6} ${top + 24} Q100 ${top + 8} ${100 - w - 6} ${top + 24} Z" fill="${dk}"/>`;   // gorro de pescador
      case 16: { let d = `<path d="M${100 - w - 3} ${top + 30} C${100 - w} ${top - 16} ${100 + w} ${top - 16} ${100 + w + 3} ${top + 30} Z" fill="${c}"/><rect x="${100 - w - 5}" y="${top + 16}" width="${2 * w + 10}" height="18" rx="6" fill="${dk}"/>`;
        for (let x = 100 - w + 2; x < 100 + w; x += 8) d += `<path d="M${x} ${top + 19} L${x} ${top + 31}" stroke="${lt}" stroke-width="1.6" opacity=".55"/>`; return d; }   // gorro beanie
      case 17: return `<rect x="${100 - w + 8}" y="${top + 14}" width="18" height="6" rx="3" fill="${c}" transform="rotate(-28 ${100 - w + 17} ${top + 17})"/><rect x="${100 - w + 12}" y="${top + 26}" width="18" height="6" rx="3" fill="${lt}" transform="rotate(-28 ${100 - w + 21} ${top + 29})"/>`;   // pinzas
    }
    return '';
  }
  function glasses(o) {
    const d = [13, 17, 21][o.eyeD], y = eyeY(o), c = C(o.glassC), L = 100 - d, R = 100 + d;
    switch (o.glass) {
      case 1: return `<g fill="rgba(255,255,255,.12)" stroke="${c}" stroke-width="3"><circle cx="${L}" cy="${y}" r="11.5"/><circle cx="${R}" cy="${y}" r="11.5"/></g><path d="M${L + 11.5} ${y} Q100 ${y - 4} ${R - 11.5} ${y} M${L - 11.5} ${y - 2} L${L - 24} ${y - 5} M${R + 11.5} ${y - 2} L${R + 24} ${y - 5}" stroke="${c}" stroke-width="3" fill="none"/>`;
      case 2: return `<g fill="rgba(255,255,255,.12)" stroke="${c}" stroke-width="3.4"><rect x="${L - 13}" y="${y - 9}" width="26" height="18" rx="4"/><rect x="${R - 13}" y="${y - 9}" width="26" height="18" rx="4"/></g><path d="M${L + 13} ${y - 2} L${R - 13} ${y - 2} M${L - 13} ${y - 4} L${L - 24} ${y - 6} M${R + 13} ${y - 4} L${R + 24} ${y - 6}" stroke="${c}" stroke-width="3.4"/>`;
      case 3: return `<path d="M${L - 15} ${y - 9} L${L + 13} ${y - 9} Q${L + 13} ${y + 12} ${L - 1} ${y + 12} Q${L - 15} ${y + 12} ${L - 15} ${y - 9} Z M${R - 13} ${y - 9} L${R + 15} ${y - 9} Q${R + 15} ${y + 12} ${R + 1} ${y + 12} Q${R - 13} ${y + 12} ${R - 13} ${y - 9} Z" fill="${INK}" stroke="${c}" stroke-width="2.4"/><path d="M${L + 13} ${y - 7} L${R - 13} ${y - 7} M${L - 15} ${y - 8} L${L - 24} ${y - 8} M${R + 15} ${y - 8} L${R + 24} ${y - 8}" stroke="${c}" stroke-width="3"/><path d="M${L - 9} ${y - 5} L${L - 3} ${y - 5}" stroke="#fff" stroke-width="2" opacity=".6" stroke-linecap="round"/>`;
      case 4: return `<rect x="${L - 22}" y="${y - 10}" width="${2 * d + 44}" height="20" rx="10" fill="${c}" opacity=".85"/><rect x="${L - 16}" y="${y - 4}" width="${2 * d + 32}" height="4" rx="2" fill="#fff" opacity=".55"/>`;
      case 5: return `<g fill="${c}" stroke="${INK}" stroke-width="1.6">${[L, R].map(x => `<path d="M${x} ${y + 11} C${x - 18} ${y} ${x - 12} ${y - 13} ${x - 5} ${y - 11} C${x - 2} ${y - 10} ${x} ${y - 7} ${x} ${y - 5} C${x} ${y - 7} ${x + 2} ${y - 10} ${x + 5} ${y - 11} C${x + 12} ${y - 13} ${x + 18} ${y} ${x} ${y + 11} Z"/>`).join('')}</g><path d="M${L + 10} ${y - 4} L${R - 10} ${y - 4}" stroke="${INK}" stroke-width="2"/>`;
      case 6: return `<path d="M${R - 12} ${y - 10} Q${R} ${y - 14} ${R + 12} ${y - 10} Q${R + 13} ${y + 8} ${R} ${y + 11} Q${R - 13} ${y + 8} ${R - 12} ${y - 10} Z" fill="${c}"/><path d="M${R - 12} ${y - 8} L${L - 24} ${y - 22} M${R + 12} ${y - 8} L${R + 26} ${y - 4}" stroke="${c}" stroke-width="2.4"/>`;   // parche
      case 7: return `<circle cx="${R}" cy="${y}" r="11" fill="rgba(255,255,255,.14)" stroke="${c}" stroke-width="3"/><path d="M${R + 8} ${y + 8} Q${R + 16} ${y + 30} ${R + 6} ${y + 48}" fill="none" stroke="${c}" stroke-width="1.4" stroke-dasharray="2 2.4"/>`;   // monóculo
      case 8: return `<g fill="rgba(255,255,255,.1)" stroke="${c}" stroke-width="2.4"><path d="M${L - 14} ${y - 8} L${L + 13} ${y - 8} Q${L + 13} ${y + 10} ${L} ${y + 10} Q${L - 14} ${y + 10} ${L - 14} ${y - 8} Z"/><path d="M${R - 13} ${y - 8} L${R + 14} ${y - 8} Q${R + 14} ${y + 10} ${R} ${y + 10} Q${R - 13} ${y + 10} ${R - 13} ${y - 8} Z"/></g><path d="M${L - 16} ${y - 9} L${L + 14} ${y - 9} M${R - 14} ${y - 9} L${R + 16} ${y - 9}" stroke="${c}" stroke-width="6" stroke-linecap="round"/><path d="M${L + 13} ${y - 6} Q100 ${y - 10} ${R - 13} ${y - 6}" stroke="${c}" stroke-width="3" fill="none"/>`;   // de pasta
    }
    return '';
  }

  // Estilos de dibujo: 0 a mano (el trazo tiembla un poco, como hecho con rotulador, y el fondo tiene grano de papel),
  // 1 limpio, 2 pegatina (borde blanco alrededor). Las «semillas» son fijas: el temblor no cambia al tocar otra pieza.
  function defs(o, id) {
    if (o.style === 0) return `<filter id="w${id}" x="-6%" y="-6%" width="112%" height="112%"><feTurbulence type="fractalNoise" baseFrequency=".042" numOctaves="2" seed="4" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="2.7" xChannelSelector="R" yChannelSelector="G"/></filter>`
      + `<filter id="g${id}" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="1" seed="9"/><feColorMatrix values="0 0 0 0 .16  0 0 0 0 .12  0 0 0 0 .1  0 0 0 1.9 -.95"/></filter>`;
    if (o.style === 2) return `<filter id="w${id}" x="-12%" y="-12%" width="124%" height="124%"><feMorphology in="SourceAlpha" operator="dilate" radius="4.2" result="d"/><feFlood flood-color="#fffdf7"/><feComposite in2="d" operator="in" result="b"/>`
      + `<feOffset in="d" dy="3.5" result="d2"/><feFlood flood-color="#000" flood-opacity=".28"/><feComposite in2="d2" operator="in" result="s"/><feMerge><feMergeNode in="s"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`;
    // 3 realista: la piel con volumen (más clara arriba a la izquierda, de donde viene la luz), el iris, la ropa, el pelo y la barba con
    // degradado y mechones finos (un patrón: vale para cualquier peinado), dos difuminados para las sombras y una viñeta suave en el fondo
    if (o.style === 3) {
      const hair = (pid, base) => `<linearGradient id="${pid}g" x1="0" y1="24" x2="0" y2="190" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${shade(base, .22)}"/><stop offset=".3" stop-color="#${base}"/><stop offset="1" stop-color="${shade(base, -.4)}"/></linearGradient>` +
        `<pattern id="${pid}" patternUnits="userSpaceOnUse" width="200" height="200"><rect width="200" height="200" fill="url(#${pid}g)"/><g fill="none" stroke-linecap="round">` +
        Array.from({ length: 22 }, (_, i) => { const x = 34 + i * 6.3, b = (i % 3 - 1) * 9; return `<path d="M${x.toFixed(1)} 26 Q${(x + (i % 2 ? 7 : -6)).toFixed(1)} 92 ${(x + b).toFixed(1)} 196" stroke="${i % 4 === 1 ? '#fff' : '#000'}" stroke-width="${i % 2 ? .9 : 1.3}" opacity="${i % 4 === 1 ? .13 : .17}"/>`; }).join('') +
        `<path d="M66 60 Q84 40 114 40" stroke="#fff" stroke-width="6" opacity=".13"/></g></pattern>`;
      return `<radialGradient id="sk${id}" cx=".4" cy=".36" r=".72"><stop offset="0" stop-color="${shade(o.skin, .14)}"/><stop offset=".6" stop-color="#${o.skin}"/><stop offset="1" stop-color="${warm(o.skin, .22)}"/></radialGradient>` +
        `<radialGradient id="ir${id}"><stop offset="0" stop-color="${shade(o.eyeC, .35)}"/><stop offset=".55" stop-color="#${o.eyeC}"/><stop offset="1" stop-color="${shade(o.eyeC, -.4)}"/></radialGradient>` +
        `<linearGradient id="tg${id}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${shade(o.topC, .12)}"/><stop offset=".5" stop-color="#${o.topC}"/><stop offset="1" stop-color="${shade(o.topC, -.25)}"/></linearGradient>` +
        `<radialGradient id="vg${id}" cx=".5" cy=".42" r=".78"><stop offset="0" stop-color="#fff" stop-opacity=".16"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".3"/></radialGradient>` +
        hair('hp' + id, o.hairC) + hair('hk' + id, shade(o.hairC, -.14).slice(1)) + hair('bp' + id, o.beardC) +
        `<filter id="b${id}" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3"/></filter><filter id="b1${id}" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="1.2"/></filter>`;
    }
    return '';
  }

  let uid = 0;
  // Retrato de tinta. El tramado se recorta con la silueta de la cara.
  function inkEyes(o) {
    if ([7,8,10].includes(o.eyes)) return eyes(o);
    const y = eyeY(o), d = [13,17,21][o.eyeD], scale = [.8,1,1.14][o.eyeS];
    return [-1,1].map(side => {
      const kind = o.eyes === 4 ? (side === 1 ? 9 : 1) : o.eyes;
      const t = `translate(${100 + side*d} ${y}) scale(${-side*scale} ${scale})`;
      const lid = kind === 2 ? 'M-10 2Q-4 -12 9 0Q-2 -5 -10 4Z'
        : kind === 9 ? 'M-10 -2Q-4 4 9 -1Q-1 9 -10 -2Z' : '';
      if (lid) return `<path transform="${t}" fill="${INK}" d="${lid}"/>`;
      if (!kind) return `<ellipse transform="${t}" rx="3.3" ry="5.6" fill="${INK}"/>`;
      const flat = [3,13].includes(kind), sharp = [6,12].includes(kind);
      const h = flat ? .53 : kind === 5 ? 1.28 : sharp ? .75 : 1;
      return `<g transform="${t} rotate(${kind===6?19:sharp?9:-4}) scale(1 ${h})">
        <path d="M-10 -3 Q-4 -10 9 -3 L8 3 Q-2 10 -9 3Z" fill="#fff5df"/>
        <ellipse cx="1" rx="5.7" ry="5.9" fill="${INK}"/><path d="M-3 1Q1 4 5 0Q2 9 -3 1Z" fill="${C(o.eyeC)}"/>
        <path d="M-13 -2 Q-6 -13 9 -5 L11 -1 Q0 -7 -8 -2 L-9 2Z" fill="${INK}"/>
        <path d="M-7 5 L-2 7 L-9 6Z" fill="${INK}"/>
        ${kind===11?'<path d="M-7 -4L-14 -9L-10 -2M-5 -5L-9 -12L-9 -3" fill="'+INK+'"/>':''}
        ${kind===13?'<path d="M-10 10Q-3 15 3 10" stroke="'+INK+'" fill="none" stroke-width="2"/>':''}
        </g>`;
    }).join('');
  }
  function inkFeatures(o) {
    const n = noseY(o), m = mouthY(o), shadow = warm(o.skin,.28);
    const nosePath = ['', 'M97 -2L93 2L101 5L105 2L98 2Z','M100 -9L91 3L101 6L96 2Z','M94 -3Q88 5 101 6Q109 5 106 0L103 3L95 2Z','M96 0L100 3L104 0Z'][o.nose];
    const lips = ({0:'M87 -1Q99 4 114 -4Q103 8 90 2L86 3Z',3:'M89 1L110 -1L112 2L92 3Z',4:'M89 1Q104 3 112 -6L116 -4L112 -3Q106 6 89 1Z',6:'M88 4Q98 -6 113 2L110 4Q98 0 88 4Z',13:'M87 -3Q99 6 113 -3Q100 12 87 -3Z'})[o.mouth];
    return `<g transform="translate(0 ${n})"><path d="M99 -6L109 4L101 6L95 2Z" fill="${shadow}" opacity="${o.nose ? .64 : 0}"/><path d="${nosePath}" fill="${INK}"/></g>`
      + (lips ? `<g transform="translate(0 ${m})"><path d="${lips}" fill="${INK}"/><path d="M96 7l9 -1 -4 3Z" fill="${shadow}"/></g>` : mouth(o))
      + inkEyes(o) + brows(o);
  }
  function inkHair(o) {
    if (![1,3,14,22].includes(o.hair)) return hairFront(o);
    const w=HEADS[o.head][0]/44, y=90-HEADS[o.head][1];
    const fringe = ({
      1:'L144 84L135 75L129 59Q101 72 80 66L84 61L67 69L59 88Z',
      3:'L145 85L133 65L129 72L120 55L108 68L108 59L83 74L88 61L67 74L59 88Z',
      14:'L144 89L131 64L130 75L118 60Q109 77 94 78L98 70L76 76L82 64L67 71L59 89Z',
      22:'L144 84L133 66L133 56L118 62L121 57L95 64L98 60L69 63L66 74L58 85Z'
    })[o.hair];
    const crown = o.hair===3 || o.hair===14 ? 'M55 85L49 60L58 63L56 40L68 44L86 21L87 32L118 17L115 28L139 25L135 35L152 42L146 52L153 54L144 77' : 'M55 84Q48 50 66 44L61 40Q79 28 98 30L113 25L110 30Q147 28 145 68';
    return `<g transform="translate(100 ${y}) scale(${w} 1) translate(-100 -42)">
      <path d="${crown}${fringe}" stroke="${INK}" stroke-width="3.6" stroke-linejoin="round" fill="${C(o.hairC)}"/>
      <path fill="${o.hairM?C(o.hairMC):shade(o.hairC,.21)}" d="M64 54L76 42L95 37L78 48L85 47Z ${o.hairM===2?'M106 45L128 36L113 48L118 46L104 52Z':''}"/>
      <path d="M122 37Q140 41 142 62L133 49L136 55Z" fill="${INK}" opacity=".68"/></g>`;
  }
  function svg(spec, vb) {
    const o = typeof spec === 'string' ? decode(spec) : { ...DEF, ...spec };
    const id = 'a' + (++uid);
    // (el estilo realista cambia el contorno, las medidas de la cabeza y dónde va cada cosa mientras se pinta este; luego, como estaba)
    const was = [INK, LINE, REAL, RID, HEADS];
    REAL = o.style === 3; INK = REAL ? 'rgba(38,26,24,.62)' : INK0; LINE = REAL ? 1.7 : LINE0; HEADS = REAL ? HEADSR : HEADS0; RID = id;
    try {
    const ink = o.style === 4;
    if (ink) { INK='#191927'; LINE=3.5; }
    const hp = headPath(o.head), sk = REAL ? `url(#sk${id})` : C(o.skin), [hw, hu, hd] = HEADS[o.head];
    const rot = TILT[o.tilt] ? `transform="rotate(${TILT[o.tilt]} 100 150)"` : '';
    const fx = o.style === 0 || o.style === 2 ? `filter="url(#w${id})"` : '';
    // la sombra plana de la cara (lado derecho y bajo la barbilla) y el colorete de siempre; en el realista, difuminada, con luz en el
    // pómulo y la frente
    const faceShade = ink ? `<path d="M118 36L161 52V150H58L65 118L86 131L105 131L122 117L136 89Z" fill="${warm(o.skin,.25)}"/><path d="M134 47L146 104L125 141H85L115 125L127 107Z" fill="url(#dots${id})"/>` : REAL ? `<ellipse cx="${100 + hw * .95}" cy="104" rx="${hw * .5}" ry="${(hu + hd) * .62}" fill="${warm(o.skin, .32)}" opacity=".42" filter="url(#b${id})"/><ellipse cx="100" cy="${90 + hd + 6}" rx="${hw * .8}" ry="14" fill="${warm(o.skin, .3)}" opacity=".35" filter="url(#b${id})"/>` +
      `<ellipse cx="${100 - hw * .45}" cy="${eyeY(o) + 13}" rx="10" ry="6" fill="#fff" opacity=".13" filter="url(#b${id})"/><ellipse cx="94" cy="${90 - hu * .55}" rx="16" ry="7" fill="#fff" opacity=".1" filter="url(#b${id})"/>`
      : `<path d="${hp}" fill="${warm(o.skin, .14)}"/><path d="${hp}" transform="translate(-7 -5)" fill="${sk}"/>`;
    const bl = REAL ? `opacity=".17" filter="url(#b1${id})"` : 'opacity=".22"';
    const blush = o.blush ? `<ellipse cx="${100 - [13, 17, 21][o.eyeD] - 4}" cy="${eyeY(o) + 15}" rx="7.5" ry="4.2" fill="#ff7a7a" ${bl}/><ellipse cx="${100 + [13, 17, 21][o.eyeD] + 4}" cy="${eyeY(o) + 15}" rx="7.5" ry="4.2" fill="#ff7a7a" ${bl}/>` : '';
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb || (ink ? '12 12 176 176' : '0 0 200 200')}"><defs>${defs(o, id)}${ink ? `<pattern id="dots${id}" patternUnits="userSpaceOnUse" width="4" height="4" patternTransform="rotate(28)"><circle cx="2" cy="2" r=".95" fill="${INK}" opacity=".57"/></pattern>`:''}<clipPath id="h${id}"><path d="${hp}"/></clipPath></defs>${background(o, id)}${o.style === 0 ? `<rect x="-60" y="-60" width="320" height="320" filter="url(#g${id})" opacity=".32"/>` : ''}${REAL ? `<rect x="-60" y="-60" width="320" height="320" fill="url(#vg${id})"/>` : ''}
      <g ${fx}><g ${rot}><g stroke="${INK}" stroke-width="${LINE}" stroke-linejoin="round">${hairBack(o)}</g></g>${body(o, id)}${acc(o)}<g ${rot}>${ears(o)}
      <path d="${hp}" fill="${sk}"/>
      <g clip-path="url(#h${id})">${faceShade}<g opacity="${REAL ? ".38" : ".5"}"${REAL ? ` filter="url(#b${id})"` : ''}>${ink ? '' : hairFront(o, true)}</g></g>
      <path d="${hp}" fill="none" stroke="${INK}" stroke-width="${LINE + .3}"/>
      ${ink && o.blush ? `<path d="M65 103l-3 5m8 -6l-4 7m9 -7l-4 6m54 -4l-3 5m8 -6l-4 7m9 -7l-4 6" stroke="#ab4037" opacity=".8" stroke-width="2"/>` : blush}${marks(o)}${beard(o)}${ink ? inkFeatures(o)+inkHair(o) : nose(o)+mouth(o)+eyes(o)+brows(o)+hairFront(o)} <g stroke="${INK}" stroke-width="${LINE}" stroke-linejoin="round">${hat(o)}</g>${glasses(o)}</g></g></svg>`;
    } finally { [INK, LINE, REAL, RID, HEADS] = was; }
  }
  const url = (spec, vb) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg(spec, vb));

  // Al azar (para empezar o para inspirarse)
  const SKINS = ['ffe0c8', 'f2c7a5', 'e8b088', 'd39a6e', 'b97a4e', '8d5532', '5e3a22', '9be3a6', '9cc7ff', 'c9a6ff'];
  const HAIRS = ['1f1a17', '3a2a20', '6b4426', 'a8662f', 'e0b45a', 'f2e3b3', 'b8b8c0', 'e04848', 'ff7ac0', '4a7ce0', '2fbf8f', '9b5de5', 'ffffff'];
  const VIVID = ['c8453c', 'e3784d', 'eba13a', 'e9cf6b', '9cb86a', '4f9573', '4f9fa3', '4d79a8', '33507a', '6d5a9c', 'a95f8c', '45434a', 'f4efe6', 'd9cfbf'];
  // (fondos: tonos de cartel, que no se peleen con la ropa)
  const BGS = ['eba13a', 'e9cf6b', 'e3784d', 'e7a5a0', '9cb86a', '4f9fa3', '4d79a8', '6d5a9c', 'd9cfbf', 'a8754a'];
  function random(base) {
    const r = n => Math.floor(Math.random() * n), pick = a => a[r(a.length)], ch = p => Math.random() < p;
    const o = { ...DEF, ...(base || {}) };
    for (const [k, n] of F) if (n !== 'c') o[k] = r(n);
    o.skin = pick(SKINS.slice(0, 7).concat(ch(.05) ? SKINS.slice(7) : [])); o.hairC = pick(HAIRS); o.beardC = o.hairC;
    o.bg = pick(BGS); o.bg2 = pick(['f4efe6', '24232a', 'ffffff']); do { o.topC = pick(VIVID); } while (o.topC === o.bg); o.top2 = pick(['ffffff', '222831', 'f0c43a']); o.hatC = pick(VIVID); o.glassC = pick(['222831', 'f0c43a', 'e04848', '4a7ce0', 'f2f4f8']);
    o.eyeC = pick(['5a3a22', '8a6234', '3f7d4a', '4d79a8', '6f8aa0']); o.hatC = pick(VIVID.filter(c => c !== o.bg)); o.accC = pick(VIVID.filter(c => c !== o.topC));
    if (['e04848', 'ff7ac0', '4a7ce0', '2fbf8f', '9b5de5'].includes(o.hairC)) { if (ch(.7)) o.hairC = pick(HAIRS.slice(0, 7)); } o.beardC = o.hairC; o.markC = pick(['ff7a90', 'e04848', '4a7ce0', 'f0c43a']); o.earC = pick(['f0c43a', 'c0c8d4', 'e04848']);
    if (ch(.55)) o.beard = 0; if (ch(.6)) o.hat = 0; if (ch(.55)) o.glass = 0; if (ch(.5)) o.mark = 0; if (ch(.6)) o.acc = 0;
    if (o.eyes === 7 || o.eyes === 8 || o.eyes === 10 || ch(.3)) o.eyes = pick([0, 1, 1, 11, 12]); o.eyeS = ch(.7) ? 1 : r(3); o.eyeD = ch(.7) ? 1 : r(3); if (ch(.3)) o.ear = 0;
    // (la cara, casi siempre en su sitio; a veces un poco más arriba o más abajo, y la cabeza ladeada de vez en cuando)
    o.eyeY = ch(.6) ? 2 : pick([1, 3]); o.mouthY = ch(.6) ? 2 : pick([1, 3]); o.tilt = ch(.55) ? 2 : pick([1, 3]); o.build = ch(.6) ? 1 : r(3);
    o.earS = ch(.8) ? 0 : r(4); o.style = 4; o.blush = ch(.25) ? 1 : 0;
    // (13-12-2026: al azar, en el estilo realista, y casi siempre con una boca cerrada -las abiertas son de dibujo-)
    if (ch(.75)) o.mouth = pick([0, 0, 3, 4, 13]); if (o.nose === 0) o.nose = 1;
    o.hairM = ch(.8) ? 0 : 1 + r(2); o.hairMC = pick(['f2e3b3', 'ff7ac0', '4a7ce0', '9b5de5', 'e04848', '2fbf8f', 'ffffff']);
    return o;
  }
  window.PNAV = { F, DEF, decode, encode, valid, svg, url, random, SKINS, HAIRS, VIVID, shade };
})();
