// Avatares de Playnido: se dibujan aquí (SVG), pieza a pieza y con el color que se quiera. Nada se descarga de fuera.
// Un avatar se guarda como texto corto: «pa1.» y sus valores en hexadecimal separados por puntos (los colores, 6 cifras).
// Los ajustes antiguos de trazo se leen para mantener la compatibilidad con el formato pa1.
// Los avatares de antes siguen valiendo: los campos nuevos van al final y, si faltan, se ponen los de por defecto.
(() => {
  // Campos, en orden. n: cuántas opciones hay; c: es un color. (No se cambia el orden: solo se añaden campos al final, hasta 40)
  const F = [
    ['bgP', 17], ['bg', 'c'], ['bg2', 'c'], ['skin', 'c'], ['head', 7], ['mark', 9], ['markC', 'c'],
    ['eyes', 14], ['eyeC', 'c'], ['eyeS', 3], ['eyeD', 3], ['brows', 9], ['nose', 7], ['mouth', 14],
    ['hair', 46], ['hairC', 'c'], ['beard', 8], ['beardC', 'c'], ['hat', 18], ['hatC', 'c'], ['glass', 12], ['glassC', 'c'],
    ['top', 19], ['topC', 'c'], ['top2', 'c'], ['ear', 4], ['earC', 'c'],
    // (nuevos)
    // style conserva el trazo antiguo y comparte campo con la edad aparente.
    ['eyeY', 5], ['mouthY', 5], ['tilt', 5], ['build', 3], ['acc', 7], ['accC', 'c'], ['earS', 4], ['style', 5], ['blush', 2],
    // Mechas de color, tinte de labios y pose.
    ['hairM', 3], ['hairMC', 'c'], ['lip',8], ['pose',5],
  ];
  const OLD = 27;   // (los avatares de antes tienen 27 campos)
  const DEF = { age:1, jaw:0, lips:0, lids:0, gray:0, pose:0, lip:0, bgP: 9, bg: '217b83', bg2: '85dac2', skin: 'f2c7a5', head: 0, mark: 0, markC: 'ff7a90', eyes: 0, eyeC: '526958', eyeS: 1, eyeD: 1,
    brows: 2, nose: 1, mouth: 0, hair: 40, hairC: '29202b', beard: 0, beardC: '3a2a20', hat: 0, hatC: 'e04848', glass: 0, glassC: '222831',
    top: 11, topC: '24334c', top2: 'f4efe6', ear: 0, earC: 'e9cf6b',
    eyeY: 2, mouthY: 2, tilt: 2, build: 1, acc: 0, accC: 'c8453c', earS: 0, style: 3, blush: 0, hairM: 0, hairMC: 'f2e3b3' };
  const hexOk = s => /^[0-9a-f]{6}$/.test(s);
  // pa1 tiene 40 campos de hasta seis cifras hexadecimales. En «style»
  // se leen de derecha a izquierda: trazo, edad aparente y cuatro ajustes.
  // Los ceros iniciales se omiten, por lo que un perfil anterior se guarda igual.
  const AGE_NIBBLE = [1,0,2,3];
  const DETAIL_KEYS = ['jaw','lips','lids','gray'];
  function unpackStyle(o, value) {
    if (!/^[0-3]{0,5}[0-4]$/.test(value)) return;
    const packed = parseInt(value,16);
    o.style = packed & 15;
    o.age = AGE_NIBBLE.indexOf(packed >> 4 & 15);
    DETAIL_KEYS.forEach((key,i) => { o[key] = packed >> (8+i*4) & 15; });
  }
  function packStyle(o, style) {
    const age = AGE_NIBBLE[o.age] ?? AGE_NIBBLE[DEF.age];
    let packed = style | (age << 4);
    DETAIL_KEYS.forEach((key,i) => {
      const n = o[key] | 0;
      if (n >= 1 && n <= 3) packed |= n << (8+i*4);
    });
    return packed;
  }
  function decode(str) {
    const o = { ...DEF, style: 0 };
    const p = String(str || '').split('.'); if (p[0] !== 'pa1') return o;
    F.forEach(([k, n], i) => { const v = p[i + 1]; if (v == null) return;
      if (k === 'style') unpackStyle(o,v);
      else if (n === 'c') { if (hexOk(v)) o[k] = v; } else {
        const x = parseInt(v, 16);
        if (x >= 0 && x < n) o[k] = x;
      }
    });
    // (los de antes no tenían colorete por defecto)
    if (p.length - 1 <= OLD) o.blush = 0;
    return o;
  }
  const encode = o => 'pa1.' + F.map(([k,n]) => {
    if (n === 'c') return hexOk(o[k]) ? o[k] : DEF[k];
    const value = Math.max(0, Math.min(n - 1, o[k] | 0));
    return (k === 'style' ? packStyle(o, value) : value).toString(16);
  }).join('.');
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
  function mix(a,b,t) {
    return [0,2,4].map(i=>Math.round(parseInt(a.slice(i,i+2),16)*(1-t)+parseInt(b.slice(i,i+2),16)*t).toString(16).padStart(2,'0')).join('');
  }
  const C = h => '#' + h;
  // Todos los perfiles, incluidos los pa1 antiguos, comparten esta ilustración.
  const INK='#241d28', LINE=1.86;
  const skinTone=(o,t)=>C(mix(o.skin,'5f1728',t));
  let RID='';
  const HEADS=[[42,51,53],[39,52,57],[43,50,54],[46,49,51],[41,52,52],[41,50,56],[39,49,52]];
  const turn = o=>o.pose===1?-1:o.pose===2?1:0;
  const gaze = o=>o.pose===3?-1:o.pose===4?1:0;

  // El cráneo comparte anclajes con los peinados. La mandíbula se define
  // a partir de los pómulos y del mentón para todos los ángulos y edades.
  function jaw(o) {
    const [w,,d]=HEADS[o.head];
    const factor=[.85,.78,.9,.88,.72,.74,.72][o.head];
    const width=w*(factor+[-.069,.012,.025,.042][o.age])+[0,-2.4,1.9,5.3][o.jaw];
    const chin=[13.4,11.9,17.4,16,10.5,11.4,10.3][o.head]+[-2,1.9,2,2.1][o.age]+[0,-1.7,2.4,5][o.jaw];
    const edge=[8,6,2,4,6,3.8,5][o.head]+[1.2,0,-.25,.25][o.age];
    return {cx:100+turn(o)*6.8, y:90+d+[-1.2,1.8,2,2.5][o.age]+[0,-1,1.3,1][o.jaw],
      width:Math.min(w-1,width), chin, edge:[edge,9.5,1.25,4][o.jaw]};
  }
  function headPath(o) {
    const [w,u]=HEADS[o.head],{cx,y,width,chin,edge}=jaw(o);
    const side=s=>{
      const x=100+s*width+turn(o)*1.8;
      return {jaw:x, chin:cx+s*chin, temple:100+s*w};
    };
    const r=side(1),l=side(-1);
    // Las curvas de la quijada y del mentón comparten la tangente en ambos lados.
    return `M${l.temple} 88 C${l.temple-2} ${90-u*1.35} ${r.temple+2} ${90-u*1.35} ${r.temple} 88
      C${r.temple} 102 ${r.jaw+edge*.77} ${y-28} ${r.jaw} ${y-21}
      C${r.jaw-edge} ${y-12} ${r.chin+6} ${y-6.5} ${r.chin} ${y-3.1}
      C${r.chin-4.5} ${y-.55} ${cx+6} ${y} ${cx} ${y}
      C${cx-6} ${y} ${l.chin+4.5} ${y-.55} ${l.chin} ${y-3.1}
      C${l.chin-6} ${y-6.5} ${l.jaw+edge} ${y-12} ${l.jaw} ${y-21}
      C${l.jaw-edge*.77} ${y-28} ${l.temple} 102 ${l.temple} 88Z`;
  }
  const EYO=[-4,-2,0,2,4],MOO=[-3.2,-1.6,0,1.6,3.2],TILT=[-8,-4,0,4,8];
  const eyeY=o=>89+EYO[o.eyeY]+[.4,0,.35,.8][o.age];
  const mouthY=o=>120+MOO[o.mouthY]+[0,0,.5,1.3][o.age];
  const noseY=o=>eyeY(o)*.45+mouthY(o)*.55+[-1,0,.65,1.3][o.age]+[0,-.8,1,.2,-1.6,1.5,.4][o.nose];
  const eyeDist=o=>[14.15,16.9,19.5][o.eyeD];
  const faceX=o=>100+turn(o)*7.65;
  function facePlanes(o) {
    const {cx,y,width}=jaw(o), x=faceX(o), m=mouthY(o), n=noseY(o), age=o.age;
    const cheek=skinTone(o,.21), crease=warm(o.skin,.57);
    const signs=[-1,1].map(s=>`<g transform="translate(${x+s*(eyeDist(o)+7)} ${eyeY(o)+12}) scale(${s} 1)">
      ${o.blush?`<path d="M-9 5Q-4 -1 9 -3Q11 2 6 5Q-3 9 -9 5Z" fill="#dc5652" opacity=".53"/>
        <path d="M-3.5 .4l-1.6 3.2M-.5 -.3l-1.5 4M2.4 -.8L1 2" fill="none" stroke="${skinTone(o,.62)}" stroke-width="1"/>`:''}
      ${age===1?`<path d="${s===1?'M-14 -4Q-10 -2 -5 -3Q-10 -.9 -14 -4':'M-6 -4L-1 -5.3Q-2.5 -4 -6 -4'}" fill="${crease}"/>`:''}
      ${age>1?`<path d="M-16 -5Q-11 0 -7 -1M1 -8q3 .2 5 2${age===3?'M-12 1q2 1 4 .5M1.5 -6q3 1 3 2M0 -10l5 -.5':''}" fill="none" stroke="${crease}" stroke-width="1"/>`:''}
    </g>`).join('');
    const folds=age>1?[-1,1].map(s=>`<g transform="translate(${x+turn(o)*2} ${n}) scale(${s} 1)">
      <path d="M9 3Q16 10 16 17Q13 9 9 3${age===3?'M13 16Q17 23 14 25Q15 23 13 16':''}" fill="${crease}"/>
    </g>`).join(''):'';
    const branch=100+width*.73;
    const chin=(!o.beard||o.beard===2||o.beard===5||o.beard===6)&&age>0;
    return `<path d="M134 45Q131 60 136 89C136 106 ${branch-1} 118 ${branch} 124Q119 135 ${cx-6} ${y-1}L103 159H159V30Z" fill="${cheek}"/>
      ${chin?`<path d="M${x-6} ${m+8.8}q6 1.7 12 -.1q-4 4.2 -12 .1" fill="${skinTone(o,.39)}"/>`:''}
      ${age>1?`<path d="M-17 -21Q-13 -23 -6 -21T15 -21M-12 -26Q-1 -24 12 -26${age===3?'M-14 -30Q-7 -32 2 -30M-3 -13L-4 -18M2 -13L4 -17':''}" transform="translate(${x} ${eyeY(o)})" fill="none" stroke="${crease}" stroke-width=".95"/>`:''}
      ${signs}${folds}`;
  }
  const eyelids = [
    ['M-9.2 -.55C-5 -4.7 2 -5.3 8.5 1.15','Q-.1 5.3 -6.5 1.4Q-8 .4 -9.2 -.55Z'],
    ['M-8.8 0C-5.8 -6.4 3.2 -6.2 8.45 1.1','C3 4.65 -4.4 4.8 -8.8 0Z'],
    null,
    ['M-9 -1Q-.4 -2.7 8.7 .3','Q-2 5.9 -9 -1Z'],
    null,
    ['M-9 0C-6 -6.5 4 -7.5 8.4 1.3','C4.8 5 -4.8 6 -9 0Z'],
    ['M-9 -1.7Q-1 -4.4 8.9 .5','C4.3 3.7 -5 5.3 -9 -2.1Z'],
    null,null,null,
    ['M-8 -2H-6V-4H6V-2H8V0','V2H5V4H-5V2H-8Z'],
    ['M-9.2 -.8C-5 -5.3 2 -5.65 8.8 1.2','C4.2 3 -3.8 5.7 -9.2 -.8Z'],
    ['M-9 -.8Q-4 -4.4 3 -2.85Q6 -1.95 8.9 1.1','Q-3 5.3 -9 -.8Z'],
    ['M-9 1.3C-6 -2.1 3 -4 8.5 0','Q1 5.4 -9 1.3Z']
  ];
  function features(o) {
    const y=eyeY(o);
    return [-1,1].map(side=>{
      const k=o.eyes===4?(side===1?9:0):o.eyes;
      const far=turn(o)===side, sz=[.86,1,1.12][o.eyeS], x=faceX(o)+side*eyeDist(o);
      const look=(gaze(o)*2.95+turn(o)*.92)*-side-.36;
      const height=[.98,1.02,1,.81,1,1.11,.95,1.08,1.08,1,1,1,1,.9][k]*[1.07,.95,.9,.85][o.age]*[1,.89,.82,.96][o.lids];
      const tilt=[0,0,0,-3,0,0,7,0,0,0,0,3,4,-5][k];
      const brow=[
        '',
        'M-13 1Q-9 -2.3 -6 -2.3L8 -2L9 .75Q-7 -.8 -13 1Z',
        'M-13 2C-6 -5.4 -4 -3.25 8 -1.2L8.7 1.9Q4 1.75 -3 -.15Q-7 -1.3 -13 2Z',
        'M-13 -.8C-8 -5.4 -4 -1 9 2.45L8 5.9C2 4.8 -5 -1.9 -13 -.8Z',
        'M-13 4Q-9 .7 3 -2Q7 -3 8 -4L9 -1Q6 1 -2 1.5Q-10 2.7 -13 4Z',
        'M-13 1.1Q-8 -4 -4 -3.5L9 -2.6L8 1.5Q5 2 -4 .6Q-8 .2 -13 1.1Z',
        side===1?'M-13 -.6Q-7 -7 0 -6L8 -4L9 -.7C1 -3 -5 -5.4 -13 -.6Z':'M-13 2Q-8 -3 -4 -2L9 -.1L9 3Q-7 -.8 -13 2Z',
        'M-13 2Q-9 -2 -5 -2.5L-7 .5ZM-4 .4L-2 -2.45L8 -1L9 2Q0 .4 -4 .4Z',
        'M-13 3Q-8 -4.4 -3 -3L8 0L9 1.45L-4 -1Q-7 -1.5 -13 3Z'
      ][o.brows];
      const closed=k===2||k===9, wing=k===11||k===5;
      const browInk=warm(o.hairC,.38), bx=side===1?-.7:.45;
      const iris=k===7?'<path d="M0 -4L1 -1L4 -1L2 1L2.7 3.8L0 2L-2.7 3.8L-2 1L-4 -1L-1 -1Z" fill="#ffb628" stroke="#382326" stroke-width=".75"/>'
        :k===8?'<path d="M0 -2C-3 -6 -8 -2 0 4C8 -2 3 -6 0 -2Z" fill="#d82b58"/>'
        :k===10?`<path d="M-3 -4H3V4H-3Z" fill="${C(o.eyeC)}" stroke="${INK}" stroke-width="1"/>`
        :`<ellipse cy=".2" rx="3.04" ry="3.43" fill="${C(o.eyeC)}" stroke="${INK}" stroke-width="1.5"/><path d="M-2 -2Q1 -4 1.8 -1.5Q3 1 -1 1.5Q-3 .8 -2 -2Z" fill="${INK}"/>`;
      const [upper,lower]=eyelids[k] || eyelids[1], contour=upper+lower;
      const fold=[
        'M-9 -3.4Q-5 -7.5 2 -5.9Q-3 -6.2 -9 -3.4',
        'M-10 -.4Q-8 -1.3 -6 -3Q-8 -1 -10 .2',
        'M-12 -1.2Q-5 -9 7 -3.3Q-5 -5 -9 0Z',
        'M-10 -2Q-4 -12 7 -4.2Q-3 -8 -10 -2Z'
      ][o.lids];
      const id=RID+(side<0?'l':'r');
      return `<g transform="translate(${x} ${y+bx*.41}) scale(${-side*(far?.8:1)} 1)">
        ${o.lids>1?`<path d="M-12 -7Q-8 -10 8 -8L10 0Q-1 -5 -10 -1Z" fill="${skinTone(o,o.lids===3?.34:.22)}"/>`:''}
        ${brow?`<path transform="translate(0 ${-9.8+(1-height)*1.6+bx}) rotate(${side===1?1.8:-1.8})" d="${brow}" fill="${browInk}" stroke="${INK}" stroke-width=".95" stroke-linejoin="round"/>`:''}
        <g transform="rotate(${tilt}) scale(${sz} ${sz*height})">
          ${closed?`<path d="${k===2?'M-8.8 1Q0 -6.5 8 1':'M-8.7 -1Q0 3 8 0'}" fill="none" stroke="${INK}" stroke-width="2.5" stroke-linecap="round"/>`
          :`<path d="${fold}" fill="${INK}"/>
          <clipPath id="${id}"><path d="${contour}"/></clipPath>
          <path d="${contour}" fill="#ffefd7"/>
          <g clip-path="url(#${id})"><g transform="translate(${look} 0) scale(1 ${1/height})">${iris}</g></g>
          <path d="${upper}" stroke="${INK}" stroke-width="${wing?2.45:2.06}" fill="none" stroke-linecap="round"/>
          <path d="M-8 .2Q-5 3.6 1 3Q-7 5 -9 -1Z" fill="${INK}"/>
          ${wing?`<path fill="${INK}" d="M-13 -4.5Q-9 -2 -4 -4L-8 .4Q-11 0 -13 -4.5M-10 -6Q-8 -4 -3 -4L-7 -2Z"/>`:''}`}
        </g></g>`;
    }).join('');
  }
  // Las siluetas de perfil tienen un puente distinto al del frente.
  // El trazo se interrumpe en la punta para dejar respirar el color del papel.
  const NOSES = [
    null,
    ['M-2.1 -4.7Q-3.1 -2.6 -4.9 -1.75Q-6.7 .6 -3.5 1.7Q-1.8 2.7 -.35 2.6M1.7 1.6Q3 .62 4.5 1.3',
     'M-1 -7Q-2.6 -2 -5 -1.6C-7.6 .1 -4.6 3 -1.3 2.7M1.5 1.75Q3 .6 4 1.4',
     'M-5 .3Q0 1.7 .6 -.7Q3 -1.5 5 1.2Q2 4 -1 3.5Q-4.8 3.1 -5 .3Z'],
    ['M-1.9 -11Q-2 -7 -5.5 -2T-1.2 2.7M1 1.8Q3.1 .7 4.2 1.5',
     'M-.7 -13.1C-4 -10 -1.3 -9 -6.8 -3Q-9.2 .4 -1 2.9M1 1.8Q3.1 .7 4.2 1.5',
     'M-5.7 -.4Q-4.4 1.2 5.2 .8Q2 5 -1 3Z'],
    ['M-7 -1Q-8 1.2 -6 2M-4.6 1.5Q-3 1.4 -2.1 2.4M1.6 2.4Q3.6 .8 5.6 1.7Q7.8 1.4 7 -1.2',
     'M-3 -5C-7.9 -4.5 -8.7 1 -4.3 2.6M-.4 2.4Q2.2 .65 4.6 1.8',
     'M-7 .4Q-5 -3 0 -.3Q5 -2 7 0Q5.9 2 3.5 2Q.5 5 -3.5 2.6Q-7 2 -7 .4Z'],
    ['M-3.9 .1Q-2.2 2.8 .2 2.1M2 1.3l1.2 -.3',
     'M-2.1 -3.9Q-6.4 1.4 -1.5 2M1.4 1.6l1.9 -.42',
     'M-4 -.2Q-2 .2 -.4 -.8Q1.5 -.2 4 .3Q2 3 -1 2Z'],
    ['M-2.8 -12.4L-4.35 -1.8Q-4.6 .2 -1.4 2M1.3 1.3L3.8 .55M6.5 -2Q7 0 6 1.3',
     'M-1.6 -14L-5.4 -.5Q-4.8 1.6 -1 2.5M1 2Q3.1 .3 4.5 1.4M6 -2Q6.6 -.6 6.1 .2',
     'M-4.4 -.75L-.8 -3.2L2.5 -.2L6 .35L1.5 2.85L-.7 3.4Z'],
    ['M-7.95 -3Q-10 1.8 -6.6 1.9M-5.3 1.3Q-3.8 1.25 -1.7 2.6M1.6 2.5Q4.35 .45 6.9 1.8Q9.2 1.4 8 -1.7',
     'M-5 -4Q-9 -2.2 -7 .9Q-5.8 1.5 -3 2.5M.3 2.4Q3.8 0 5.7 1.5M7 -2.6Q9 0 7 1.1',
     'M-8 -.6Q-3 -2 0 0Q3 -1.9 7.5 -.45Q8 2.2 6 2.1Q1 3 -.5 3.7L-5.7 1.9Z']
  ];
  function nose(o){
    if (!o.nose) return '';
    const n=noseY(o), t=turn(o), dir=t===1?-1:1;
    const [front,side,shade]=NOSES[o.nose];
    return `<g transform="translate(${faceX(o)+t*2.15} ${n}) scale(${dir} 1) skewX(${Math.abs(t)*-8})">
      <path d="${shade}" fill="${skinTone(o,.34)}"/>
      <path d="${t?side:front}" stroke="${INK}" stroke-width="1.58" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    </g>`;
  }
  const LIPS = [
    [13.1,-1.7,-1.55,1], [13.6,-1.95,-1.9,-.35], null, [11.85,.1,.25,.1],
    [12.4,.15,-3,.35], [11,-1.8,-1.8,-.4], [11,1.58,1.36,-1.2], [10,0,0,.4],
    [13.6,-2.65,-2.72,-.72], [9.7,.1,.17,.1], [11.6,-2,-2,-.12], [10.4,1.6,1.78,-1.34],
    null, [12.1,-.8,-.83,.41]
  ];
  function mouth(o) {
    const k=o.mouth, ink=warm(o.skin,.91), t=o.lips;
    const lip=o.lip?['','b32d46','713242','d76d5a','824133','662545','dc648a','a71c40'][o.lip]:mix(o.skin,'a03945',.49);
    const line=INK;
    const body=[1,.61,1.39,1.16][t]*[1.04,1,.95,.89][o.age]*(k===9?.56:1);
    const x=faceX(o)+turn(o)*.66;
    const minSpace=k===2?14.1:k===12?11.8:0;
    const y=Math.max(mouthY(o),noseY(o)+minSpace);
    const upper=warm(lip,.19);
    if(!LIPS[k]) {
      const r=k===2?4.7:2.9,h=k===2?5:2.45;
      return `<g transform="translate(${x} ${y})">
        <ellipse rx="${r+1.9*body}" ry="${h+2.6*body}" fill="#${lip}"/>
        <ellipse rx="${r}" ry="${h}" fill="#451b29" stroke="${line}"/>
      </g>`;
    }
    const [span,l,r,a]=LIPS[k];
    const w=span*[1,.94,1.065,1.13,.97,.99,.94][o.head];
    const slant=[0,4,13].includes(k)?[-1.2,1.1,-.41,.84,-1.48,1.2,-2.1][o.head]:0;
    const peak=[3.35,3.35,3.6,4.65][t]*body, cupid=[2.09,2.22,2.6,1.62][t]*body;
    const chin=[3.66,3.52,4.1,4.02][t]*body;
    const gap=[0,5.1,0,0,0,5.5,0,0,8.15,0,6.42,3.3,0,3.25][k];
    const edge=`M${-w} ${l}C${-w*.58} ${l*.65} -4 ${a-peak} 0 ${a-cupid}C3.9 ${a-peak} ${w*.61} ${r*.67} ${w} ${r}`;
    const join=k===7?`M${-w} 0Q-5 4 0 .1Q5 4 ${w} 0`:
      `M${-w} ${l}C${-w*.52} ${a+.1} -4 ${a-.71} -1.22 ${a}Q0 ${a+.36} 1.36 ${a}C4 ${a-.71} ${w*.58} ${a} ${w} ${r}`;
    const curve=d=>`C${w*.53} ${d-.1} 5 ${d+.26} 0 ${d+.36}C-5 ${d+.43} ${-w*.58} ${d-.18} ${-w} ${l}Z`;
    const bottom=a+gap, color=o.lip?1:t===2?.76:t===1?.37:.5;
    const inside=join+curve(bottom);
    const teeth=[1,8,13].includes(k), tooth=k===13?2:k===1?3.3:3.85;
    return `<g transform="translate(${x} ${y}) rotate(${slant})" stroke-linecap="round" stroke-linejoin="round">
      <path d="${edge}${curve(bottom+chin)}" fill="#${lip}" opacity="${color}"/>
      <path d="${edge}Q${w*.6} ${a} 0 ${a+.3}Q${-w*.61} ${a} ${-w} ${l}" fill="${upper}" opacity="${color}"/>
      ${t!==1?`<path d="M-4 ${bottom+chin+.25}q3.5 1.5 8 -.3q-3.9 2.9 -8 .3" fill="${INK}"/>`:''}
      ${gap?`<clipPath id="mouth${RID}"><path d="${inside}"/></clipPath>
        <g clip-path="url(#mouth${RID})">
          <path d="${inside}" fill="#4a1c29"/>
          ${teeth?`<path d="M-11 -4H11L10 ${a+tooth-1.4}Q.5 ${a+tooth+1.9} -10 ${a+tooth-1.3}Z" fill="#fffdf3"/>`:''}
          ${k===10?'<path d="M-8 -1L-5 3.5L-3 -.5M8 -1L5 3.5L3 -.5" fill="#fff"/>':''}
          ${k===8?'<path d="M-7 7Q0 3 7 7V11H-7Z" fill="#ce5a6c"/>':''}
        </g>`:''}
      <path d="${join}" fill="none" stroke="${line}" stroke-width="${gap?1.22:1.85}"/>
      ${k===5?'<path d="M-4 1Q0 2 4 1V5Q0 12 -4 5Z" fill="#ed8194"/>':''}
      <path d="M${-w-.64} ${l+.73}q.2 -1.25 1.8 -.42M${w+.68} ${r+.7}q-.35 -1.2 -1.8 -.36" stroke="${ink}" stroke-width=".8" opacity=".53" fill="none"/>
    </g>`;
  }
  function background(o) {
    const a = C(o.bg), b = C(o.bg2), soft = `fill="${b}" opacity=".22"`;
    const base = `<rect x="-60" y="-60" width="320" height="320" fill="${a}"/>`;   // (más grande: las miniaturas que miran por encima o por debajo)

    if (o.bgP>=13){
      const dusk=shade(o.bg,-.57), halo=shade(o.bg2,.6);
      const sky=base+`<path d="M0 75Q86 68 200 68V180H0Z" fill="${b}" opacity=".21"/>`;
      const stars=Array.from({length:26},(_,i)=>`<circle cx="${(i*59+9)%200}" cy="${i*97%99}" r="${.45+(i%3)*.35}"/>`).join('');
      if (o.bgP===13) return sky+`<circle cx="158" cy="68" r="29" fill="${halo}"/><path d="M0 72L43 113L144 108L168 94L178 100L200 78V180H0Z" fill="${a}"/>
        <path d="M0 94L37 119L144 140L200 101V200H0" fill="${dusk}"/><path d="M0 127L61 143L200 137V171H0" fill="${b}" opacity=".58"/>
        <path d="M12 47q4 -2 9 2q2 -6 9 -5q-5 0 -9 8q-5 -5 -9 -5M32 37q4 1 5 3q4 -4 7 -3q-5 2 -7 5Z" fill="${dusk}"/>`;
      if (o.bgP===14) return sky+`<g fill="${halo}">${stars}</g><circle cx="37" cy="46" r="16" fill="${halo}"/>
        ${[0,1].map(j=>`<g fill="${j?dusk:a}">${Array.from({length:12},(_,i)=>`<rect x="${i*18-6+j*8}" y="${84+(i*29+19*j)%34+j*22}" width="19" height="120"/>`).join('')}</g>`).join('')}
        <path d="M28 132V72M165 142V89" stroke="${dusk}" stroke-width="2"/><path d="M19 141H23M177 129H183M39 132H43M153 115H164M185 114H189" stroke="${b}" stroke-width="3"/>`;
      if (o.bgP===15) return base+`<g stroke="${b}" stroke-width="5" fill="none"><path d="M-14 145L63 -8M-10 228L108 -8M130 198L204 50M158 202L215 88"/><path opacity=".2" stroke-width="18" d="M-14 145L63 -8M-10 228L108 -8M130 198L204 50M158 202L215 88"/></g><circle cx="101" cy="99" r="76" fill="${b}" opacity=".45"/>`;
      return sky+`<g fill="${halo}">${stars}</g><g transform="rotate(-27 100 100)" fill="none" stroke="${halo}"><ellipse cx="100" cy="90" rx="117" ry="44" stroke-width="2"/><ellipse cx="100" cy="90" rx="116" ry="39" opacity=".48"/></g>
        <circle cx="173" cy="50" r="16" fill="${b}"/><path d="M162 39Q189 45 177 65Q198 48 175 34Z" fill="${a}" opacity=".7"/>`;
    }
    if(o.bgP===9) return base+`<circle cx="92" cy="111" r="79" fill="${b}" opacity=".79"/><circle cx="92" cy="111" r="84" fill="none" stroke="${b}" opacity=".64"/>`;
    if(o.bgP===10) return base+`<path fill="${b}" d="M0 0H142L22 200H0Z"/><path d="M160 0L40 200" stroke="${b}" stroke-width="5"/>`;
    if(o.bgP===11) return base+`<path d="M0 176Q10 10 126 36T207 92L220 201H-4Z" fill="${b}"/><path d="M-5 118Q62 -58 210 66" stroke="${b}" stroke-width="7" fill="none"/>`;
    if(o.bgP===12) return base+`<path d="M25 168V100A75 75 0 0 1 175 100V168" stroke="${b}" stroke-width="7" fill="none"/><path d="M35 182V100A65 65 0 0 1 165 100V182" fill="${b}"/>`;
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
  const TORSO=[20,7,-7].map(x=>`M${x} 212L${x+4} 188Q${x+6} 171 ${x+23} 164L75 146Q82 144 88 146Q100 151 112 146Q118 144 125 146L${177-x} 164Q${194-x} 171 ${196-x} 188L${200-x} 212Z`);
  function body(o, id) {
    const c = C(o.topC), dk = shade(o.topC, -.25), lt = shade(o.topC, .25), sk = C(o.skin), skd = shade(o.skin, -.18), t2 = C(o.top2);
    const torso = TORSO[o.build] || TORSO[1];
    const {width,cx,y}=jaw(o);
    const neck=[15.8,18.3,21.5][o.build]+Math.max(-2,Math.min(1.7,(width-34)*.21));
    const shadeY=Math.min(141,y-7.5);
    let h=`<path d="M${98-neck} 112H${102+neck}Q${98+neck} 135 ${101+neck} 143L133 154L100 176L67 154L${99-neck} 143Q${102-neck} 135 ${98-neck} 112Z" fill="${skd}"/>
      <path d="M${101-neck} 138Q${106-neck} 144 98 151Q85 147 ${96-neck} 145Z" fill="${sk}" opacity=".57"/>
      <path d="M${100+neck} 134Q${97+neck} 146 105 152L${105+neck} 146L${100+neck} 142Z" fill="${warm(o.skin,.44)}" opacity=".58"/>
      <path d="M${100-neck} 121L${100+neck} 122L${99.6+neck} ${shadeY-2}Q${cx+1} ${shadeY+10.4} ${100.4-neck} ${shadeY-3}Z" fill="${warm(o.skin,.47)}"/>`;
    if (o.top === 1) h += `<path d="M64 156 C70 138 130 138 136 156 L124 166 C112 156 88 156 76 166 Z" fill="${dk}"/>`;   // capucha
    if (o.top === 9) h += `<path d="M84 128 L116 128 L118 158 L82 158 Z" fill="${c}" stroke="${INK}" stroke-width="${LINE}"/><path d="M84 136 L116 136 M84 144 L117 144" stroke="${dk}" stroke-width="2"/>`;   // cuello alto
    h += `<path d="${torso}" fill="${c}" stroke="${INK}" stroke-width="${LINE}" stroke-linejoin="round"/>`;
    // Pliegues y costuras recortados al perfil de los hombros.
    h += `<clipPath id="tc${id}"><path d="${torso}"/></clipPath><g clip-path="url(#tc${id})">
      <path d="M133 156Q154 182 148 211H168Q158 168 133 156M54 158L32 190L57 167L49 183Z" fill="${dk}"/>`;
    if (o.top === 4) h += `<g fill="${t2}" opacity=".85"><rect x="0" y="172" width="200" height="7"/><rect x="0" y="188" width="200" height="7"/></g>`;
    if (o.top === 7) h += `<path d="M70 176 L130 176 L134 205 L66 205 Z" fill="${t2}" stroke="${INK}" stroke-width="2"/><path d="M76 176 L72 150 M124 176 L128 150" stroke="${t2}" stroke-width="7" stroke-linecap="round"/><circle cx="76" cy="178" r="3" fill="${INK}"/><circle cx="124" cy="178" r="3" fill="${INK}"/>`;   // peto
    if (o.top === 10) h += `<path d="M0 140 L72 140 Q64 176 76 205 L0 205 Z M200 140 L128 140 Q136 176 124 205 L200 205 Z M80 140 Q100 180 120 140 Z" fill="${sk}"/><path d="M72 146 Q64 176 76 205 M128 146 Q136 176 124 205 M82 148 Q100 180 118 148" fill="none" stroke="${INK}" stroke-width="2.2"/>`;   // camiseta de tirantes
    if(o.top>=11 && o.top<=14) h+=`<path fill="${t2}" d="${['M26 160L56 149L46 206H13ZM174 160L144 149L154 206H187Z','M0 150H200V172L100 193L0 172Z','M82 142L100 200L118 142Z','M20 200L68 148H72L32 200ZM180 200L132 148H128L168 200Z'][o.top-11]}"/>`;
    h += `<path d="M42 200Q53 176 74 164Q59 177 59 200ZM141 200Q141 179 126 164Q146 175 158 200Z" fill="${dk}" opacity=".25"/></g>`;
    if(o.top>=11 && o.top<=14) h+=`<path fill="${dk}" d="M80 143Q100 154 120 143L121 156Q100 171 79 156Z"/><path d="M80 147Q100 160 120 147" stroke="${t2}" stroke-width="2.1" fill="none"/><path d="M99 164V204" stroke="${dk}" stroke-width="3"/><rect x="98" y="165" width="4" height="8" rx="1" fill="#e2dcc7"/>`;

    if (o.top>=15) {
      const collar=`<path d="M81 144Q100 154 119 144L121 152Q100 165 79 152Z" fill="${dk}"/>`;
      const badge=`<path d="M126 168L130 171L126 179L117 171L122 170L125 174Z" fill="${t2}"/>`;
      const trim=`<path d="M47 176L69 160M153 176L131 160" fill="none" stroke="${t2}" stroke-width="2.2" stroke-linecap="round"/>`;
      const inner=`<path d="M76 146Q100 158 124 146L113 203H87Z" fill="${t2}"/>`;
      const seam=`<path d="M100 156V202" stroke="${dk}" stroke-width="2"/><rect x="98" y="165" width="4" height="7" fill="${lt}" rx="1"/>`;
      if(o.top===15) h+=inner+`<path d="M84 139L69 148L59 169L74 166L94 196ZM116 139L131 148L141 169L126 166L106 196Z" fill="${lt}" stroke="${dk}" stroke-width="1.25"/><path d="M65 181L84 180M135 181L116 180" stroke="${dk}" stroke-width="3"/><circle cx="76" cy="155" r="2" fill="${t2}"/><circle cx="124" cy="155" r="2" fill="${t2}"/>`;
      if(o.top===16) h+=collar+trim+`<path d="M69 145Q42 124 66 121L94 148L100 162ZM131 145Q158 124 134 121L106 148L100 162Z" fill="${dk}" stroke="${c}" stroke-width="3"/><path d="M64 138Q90 150 100 162Q110 150 136 138L131 155Q117 158 111 176L100 164L89 176Q83 158 69 155Z" fill="${c}" stroke="${lt}" stroke-width="1.4"/>`+seam+badge;
      if(o.top===17) h+=`<path d="M81 136Q100 148 119 136L121 151Q100 164 79 151Z" fill="${dk}"/><path d="M81 141Q100 152 119 141M81 146Q100 157 119 146M81 151Q100 162 119 151" stroke="${lt}" stroke-width="1" fill="none"/>`+`<g clip-path="url(#tc${id})">${Array.from({length:18},(_,i)=>`<path d="M${31+i*8} 152L${31+i*8} 207" stroke="${t2}" opacity=".28" stroke-width="1.35"/>`).join('')}</g>`;
      if (o.top===18) h+=collar+`<g clip-path="url(#tc${id})"><path d="M22 150L67 143L47 165L143 168L178 144L189 163L154 182L47 178L9 190Z" fill="${t2}"/><path d="M20 192L68 178L140 181L190 158" fill="none" stroke="${t2}" stroke-width="2"/></g>`+seam;
    }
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
  const earScale=o=>[1,.76,1,1.22][o.earS];
  function ears(o) {
    const w=HEADS[o.head][0], edge=skinTone(o,.43);
    return [-1,1].map(side=>`<g transform="translate(${100+side*(w-1.6)} 94) scale(${side*earScale(o)} ${earScale(o)})">
      <path d="${o.earS===2?'M-4 -5Q12 -13 18 -25Q14 5 4 11Q-2 17 -4 -5':'M-5 -7C-2 -15 12 -18 9 -4Q7 7 3 11Q.5 15 -4 11Z'}" fill="${C(o.skin)}" stroke="${INK}" stroke-width="2.1"/>
      <path d="${o.earS===2?'M0 -3Q8 -11 14 -17L3 7L-1 6':'M-.5 -4Q4 -12 6 -8Q7 -6 4 -1Q2 1 4 4Q2 8 -.5 6Z'}" fill="${edge}" opacity=".65"/>
      <path d="M-1 -3Q6 -11 6 -5Q4 -6 3 -4Q.5 -1 2.5 2" fill="none" stroke="${INK}" stroke-width="1.3" stroke-linecap="round"/>
    </g>`).join('');
  }
  function studs(o){
    if (!o.ear) return '';
    const framed=[33,37,38,43].includes(o.hair);
    const w=HEADS[o.head][0]-(framed?3:0),L=100-w,R=100+w;
    const e=C(o.earC), ey=94+earScale(o)*9.1;
    let h=framed?[-1,1].map(s=>`<g transform="translate(${100+s*(w+1)} ${ey})scale(${s} 1)">
      <path d="M-1 -8Q5 -10 3 -2Q1 3 -2 1L-3 -1Z" fill="${shade(o.skin,-.095)}"/>
      <path d="M0 -5Q2 -6 .5 -3" fill="none" stroke="${warm(o.skin,.36)}" stroke-width="1.25"/></g>`).join(''):'';
    if (o.ear === 1) h += `<circle cx="${L - 1}" cy="${ey}" r="3" fill="${e}" stroke="${INK}" stroke-width="1"/><circle cx="${R + 1}" cy="${ey}" r="3" fill="${e}" stroke="${INK}" stroke-width="1"/>`;
    if (o.ear === 2) h += `<circle cx="${L - 1}" cy="${ey + 5}" r="5" fill="none" stroke="${e}" stroke-width="2.4"/><circle cx="${R + 1}" cy="${ey + 5}" r="5" fill="none" stroke="${e}" stroke-width="2.4"/>`;
    if (o.ear === 3) h += `<path d="M${L - 1} ${ey - 1} l0 8 l-4 6 l8 0 l-4 -6" fill="${e}"/><path d="M${R + 1} ${ey - 1} l0 8 l-4 6 l8 0 l-4 -6" fill="${e}"/>`;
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

  // Silueta, mechones interiores y reflejos para cada corte.
  const cuts=[
    ['M55 94L52 67C38 57 42 39 61 39L52 30Q77 32 91 23Q116 12 135 30L150 26L142 41Q157 52 145 77L143 97L135 75L133 57Q124 68 111 70L118 58Q104 72 88 71L98 59Q84 71 68 67L62 89Z',
    'M49 52Q63 49 81 39Q65 52 49 52M65 62Q85 57 99 40Q94 54 65 62M90 34Q118 7 134 37Q120 20 90 34M99 62Q122 40 127 43Q109 61 99 62',
    'M51 40Q83 41 106 23Q93 39 51 40M75 64Q88 60 97 48Q94 58 75 64M98 53L113 41L105 50L124 39Q111 50 98 53'],
    ['M57 89Q47 64 58 38Q75 16 101 31Q119 18 143 44L148 79L142 95L135 65Q114 58 101 41Q86 61 64 67L60 100L56 119Q50 109 57 89',
    'M51 65Q58 39 95 33Q66 46 51 65M68 59Q89 42 100 35Q91 54 68 59M109 33Q135 34 144 69Q128 44 109 33',
    'M59 49Q72 26 96 32L79 36L83 34Z M105 32Q133 43 138 61L120 45L125 47Z'],
    ['M55 92L51 58Q43 58 46 47Q37 42 47 34Q42 22 60 25Q60 14 75 19Q90 8 100 20Q114 10 126 22Q146 16 145 32Q165 30 154 52Q165 65 147 67L143 91L136 68Q125 66 127 57Q117 66 111 55Q103 70 86 59Q75 70 65 60L61 86Z',
    'M58 67Q46 56 60 49Q52 64 71 58M76 58Q66 49 80 46Q75 55 88 57M90 51Q81 38 96 40Q90 46 100 51M114 57Q106 46 121 44Q115 51 124 55M128 50Q138 36 144 46Q134 41 128 50M63 40Q61 24 78 28Q63 31 63 40M102 32Q108 16 121 30Q107 25 102 32',
    'M47 40Q47 29 60 29Q54 30 47 40M60 46Q69 30 78 42Q68 38 60 46M75 37Q75 28 87 28Q80 30 75 37M89 33Q96 17 110 30Q99 26 89 33M121 39Q123 23 141 35Q131 31 121 39M100 54Q103 38 114 44Q105 44 100 54'],
    ['M60 80Q49 103 65 131Q82 157 55 177Q60 156 44 148Q28 136 33 115L26 124C13 97 47 88 38 55Q50 18 87 29Q111 10 135 28Q160 44 155 71Q148 102 174 103Q166 117 157 111C164 126 185 144 146 169Q157 145 140 133L135 101Q144 76 129 61L136 78Q103 64 103 37Q90 68 68 70L84 54Q59 63 60 80',
    'M40 118Q31 111 51 71Q45 115 56 131Q38 127 44 103M45 75Q42 36 93 33Q57 44 45 75M99 29Q130 8 148 47Q130 24 99 29M151 115Q176 135 148 152Q163 135 151 115M109 36Q130 59 144 67Q128 64 109 36',
    'M28 117C23 92 61 77 44 54C50 85 17 88 28 117M55 64Q61 35 99 29Q67 44 55 64M64 46Q73 35 84 36L74 39L79 36Z M102 31Q138 19 144 55Q127 29 102 31M139 58C168 81 128 87 168 104C133 96 163 75 139 58M34 126Q54 143 58 148L48 132Z'],
    ['M56 90L53 64Q38 48 53 34Q70 16 105 27L130 25Q159 37 143 91L135 78L133 56Q116 65 96 62L112 52Q94 63 76 64L81 55L65 67L61 87Z',
    'M60 67Q45 43 73 35Q54 46 60 67M64 54Q76 27 120 33Q89 33 64 54M82 53Q110 27 132 49Q111 39 82 53',
    'M51 45Q60 22 107 29Q70 29 51 45M65 51Q93 30 113 37L91 40L103 36Z M110 53Q122 41 137 47L121 47Z'],
    ['M54 91L50 59Q42 38 66 29Q57 23 49 25Q70 12 98 24Q141 12 151 51L144 94L136 74L132 57Q120 73 106 73Q117 62 116 53C98 84 83 63 77 89Q70 82 77 69Q70 75 61 70L60 92Z',
    'M54 66C44 30 95 42 106 25C91 43 53 34 54 66M63 66Q85 44 93 47L68 62M81 63Q107 49 110 37Q103 61 81 63M116 66Q130 48 128 39Q137 51 116 66M135 37L145 68L137 53Z',
    'M52 56Q54 27 87 35Q66 35 52 56M78 52Q91 40 110 30Q102 43 78 52M87 64Q113 49 118 36Q118 51 87 64M119 27Q143 26 146 54Q138 33 119 27']
  ];

  // Cada corte tiene sus propios trazos interiores. El color de mechas
  // sigue el pelo original y no depende del ángulo de la cabeza.
  const strokes = [
    'M49 56C65 32 95 50 114 33Q99 47 77 44Q63 43 49 56M70 64L97 42Q90 57 70 64',
    'M38 130C29 92 70 68 56 48C73 73 36 95 38 130M149 74Q143 94 160 110Q141 105 149 74',
    'M56 46C52 28 79 27 76 43Q71 30 56 46M88 51C80 32 104 30 107 41Q89 34 88 51M112 53Q110 36 126 36Q116 40 112 53',
    'M59 57Q59 35 86 31Q68 39 59 57M105 34Q139 26 143 66Q134 28 105 34',
    'M56 44Q77 39 105 39Q75 44 56 44M71 53Q90 43 106 45Q83 48 71 53',
    'M54 111Q46 58 66 44Q54 62 54 111M83 69Q79 43 91 33Q85 46 83 69M98 68Q97 55 102 39Q102 51 98 68',
    'M63 59Q63 41 73 41L66 59M80 48Q75 31 90 30Q83 33 80 48M120 32Q132 36 132 48Q126 37 120 32',
    'M52 56Q69 47 79 42Q73 52 52 56M75 64Q101 56 111 42Q103 61 75 64',
    'M55 57Q69 56 95 42Q85 54 55 57M85 62Q109 38 127 39Q110 45 85 62',
    'M56 62Q60 36 93 36Q70 40 56 62M104 37Q120 35 138 54Q122 43 104 37',
    'M56 44C44 32 78 21 78 44Q69 30 56 44M70 56C73 41 91 43 90 58Q80 47 70 56M110 33Q113 14 128 25Q119 22 110 33M121 53Q124 31 142 44Q124 39 121 53',
    'M43 136C33 105 60 93 52 58C69 90 39 106 43 136M69 51Q77 38 98 32Q86 40 69 51M147 101Q141 118 155 139Q137 128 147 101',
    'M52 50Q69 28 96 31Q65 36 52 50M81 55Q94 38 126 39Q100 43 81 55',
    'M52 51Q54 34 87 36Q63 39 52 51M78 52Q92 37 110 32Q86 48 78 52'
  ];
  function locks(o) {
    const k=o.hair;
    const accent=o.hairM?C(o.hairMC):C(mix(o.hairC,'ffe5b5',.25));
    return `<path d="${strokes[k-32]}" fill="${accent}"/>`;
  }
  function hairStudio(o){
    const [shape,dark,streak]=cuts[o.hair-40], ink=warm(o.hairC,.64), color=C(o.hairC);
    const light=o.hairM?C(o.hairMC):C(mix(o.hairC,'ffe5b5',.25));
    const buns=o.hair===41?[65,133]:o.hair===44?[99]:[];
    const band=buns.map(x=>`<g transform="translate(${x} 25) rotate(${x-100})">
      <path d="M-19 10C-36 -27 13 -25 19 -12Q28 -2 17 15Z" fill="${color}" stroke="${INK}" stroke-width="2.1"/>
      <path d="M-20 1Q-9 -24 13 -13Q-7 -16 -20 1M-10 3Q-2 -15 12 -9Q0 -7 -10 3" fill="${light}"/>
      <path d="M-18 7Q0 3 19 8" stroke="${C(o.top2)}" stroke-width="4" fill="none"/></g>`).join('');
    return `<g transform="translate(100 ${90-HEADS[o.head][1]}) scale(${HEADS[o.head][0]/44} 1) translate(-100 -42)">
      ${band}<path d="${shape}" transform="translate(0 3)" fill="${warm(o.skin,.6)}" opacity=".34"/>
      <path d="${shape}" fill="${color}" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>
      <path d="${dark}" fill="${ink}"/>
      ${o.hairM===2?`<path d="${streak}" fill="${light}"/>`:''}
      ${locks(o)}</g>`;
  }
  // Los cortes cortos, los flequillos y las rayas no peinan los mechones
  // en la misma dirección. Estos trazos comparten el recorte de cada pieza.
  function hairGrain(o) {
    const k=o.hair;
    if(k>31) return '';
    const shadeC=warm(o.hairC,.55), light=C(mix(o.hairC,'ffe5b5',.27));
    if(k===2) return `<pattern id="buzz${RID}" width="6" height="4.5" patternUnits="userSpaceOnUse"><path d="M.8 .2L.5 2M2.8 2L3.2 4M5.2 .2L5 2" stroke="${shadeC}" stroke-width="1"/></pattern>
      <rect x="46" y="33" width="108" height="55" fill="url(#buzz${RID})" opacity=".8"/>`;
    if([5,6,25,30].includes(k)) {
      const row=(n,cy,dy)=>Array.from({length:n},(_,i)=>{
        const t=i/(n-1), x=56+88*t, y=cy+dy*(2*t-1)**2+Math.sin(i*2.7)*3;
        return `<g transform="translate(${x} ${y}) rotate(${(t-.5)*95})" fill="none" stroke-linecap="round">
        <path d="M-5 1Q-8 -7 0 -7M-2 2Q-4 -1 -2 -3" stroke="${light}" stroke-width="1.34"/>
        <path d="M-5 7Q5 11 5 -1" stroke="${shadeC}" stroke-width="2"/></g>`;
      }).join('');
      return row(8,41,20)+row(7,54,24);
    }
    const swept=[1,3,4,10,14,16,21,28].includes(k);
    if(swept) return `<path d="M57 54C71 65 100 30 126 36C98 37 77 69 57 54M67 71Q83 56 111 51Q88 58 67 71M93 60Q110 49 127 49Q114 45 93 60M133 41Q147 50 145 79Q140 54 133 41" fill="${shadeC}"/>
      <path d="M59 60C72 64 94 33 120 34C104 35 82 48 73 58ZM74 70Q90 50 118 46Q92 52 74 70M129 43Q145 55 142 81Q140 56 129 43" fill="${light}"/>`;
    const fringe=[11,12,17,18,22,24,31].includes(k);
    return [-1,1].map(s=>`<g transform="translate(100 0) scale(${s} 1)">
      ${fringe?`<path d="M2 32Q8 57 1 79Q13 59 2 32M12 32Q22 52 15 79Q25 54 12 32M17 31Q35 53 27 81Q39 50 17 31" fill="${shadeC}"/>
      <path d="M1 34Q8 58 3 66Q6 51 1 34M10 31Q19 50 15 67Q16 49 10 31M16 31Q29 47 28 70Q35 48 16 31" fill="${light}"/>`
        :`<path d="M1 36Q10 51 26 56Q9 55 1 36M2 39Q14 61 33 63Q12 65 2 39M9 35Q32 47 39 61Q33 41 9 35" fill="${shadeC}"/>
      <path d="M3 36Q11 46 23 51Q11 43 3 36M8 36Q19 36 32 51Q14 37 8 36M4 35Q6 54 18 58Q8 52 4 35" fill="${light}"/>`}
    </g>`).join('');
  }
  // Los mechones de las sienes y los reflejos se enmascaran con el
  // propio corte para no pintar el rostro, la frente ni los accesorios.
  function hair(o) {
    if (!o.hair) return '';
    const base=crop(o), k=o.hair;
    const silver=o.silver, ink=warm(o.hairC,.55);
    if(k>31 && !silver) return base;
    const sides=[-1,1].map(s=>`<g transform="translate(100 0) scale(${s} 1)">
      <path d="M38 52Q48 62 51 84L45 115Q39 97 38 68Z" fill="${ink}" opacity=".27"/>
      <path d="M40 57Q45 74 42 94M36 58Q41 75 40 92" fill="none" stroke="${ink}" stroke-width="1.3" opacity=".58"/>
      ${silver?`<path d="M29 49Q41 54 46 83L45 119C37 102 37 78 29 49Z" fill="#d9d4ce" opacity="${silver*.46}"/>
        <path d="M31 55Q40 64 40 96M36 57Q43 69 43 90M36 67Q38 81 39 100M39 54Q46 73 46 81" stroke="#eee9e1" fill="none" stroke-width=".78" opacity="${silver*.74}"/>`:''}
    </g>`).join('');
    return `<g id="cut${RID}">${base}</g>
      <mask id="trim${RID}" mask-type="alpha" x="0" y="-20" width="200" height="220" maskUnits="userSpaceOnUse"><use href="#cut${RID}"/></mask>
      <g mask="url(#trim${RID})"><g transform="translate(100 ${90-HEADS[o.head][1]}) scale(${HEADS[o.head][0]/44} 1) translate(-100 -42)">
        <g opacity=".8">${hairGrain(o)}</g>${sides}
      </g></g>`;
  }
  function crop(o) {
    if(o.hair<32) return hairFront(o);
    if(o.hair>=40) return hairStudio(o);
    const color=C(o.hairC), shadeC=warm(o.hairC,.52);
    const shape=[
      'M56 96L51 58L43 64Q46 42 71 32L59 32Q84 16 108 25Q134 20 141 44Q155 57 143 96L135 75L132 60L123 68L129 55Q118 64 101 66L108 57Q87 72 66 73L65 86Z',
      'M60 75Q51 95 59 123T50 176L41 136L33 154Q28 137 39 100C48 70 28 59 62 35Q86 13 111 33Q140 17 157 62Q154 109 173 121Q156 128 155 116Q176 162 145 179Q154 158 142 136L137 84Q128 51 109 48Q94 68 67 67L62 99Z',
      'M55 90L51 59Q39 42 59 34Q57 17 79 25Q85 12 104 22Q124 16 134 34Q157 35 147 59L143 95L136 73L131 58Q119 67 117 58Q111 70 100 59Q88 70 82 59Q76 74 66 64L62 86Z',
      'M57 96Q43 60 59 37Q83 14 100 31Q125 17 143 42Q158 65 142 96Q139 71 125 64L129 77Q100 67 100 42Q97 65 78 72L79 65L64 78Z',
      'M55 97L50 51Q45 33 65 36Q77 15 118 26L114 19Q152 27 144 69L141 95L135 81L132 53Q110 69 70 58L63 66L61 89Z',
      'M42 121Q47 107 44 74Q44 13 100 28Q149 12 154 71L159 131L139 129L135 78L121 76L115 62L115 76L87 77L85 68L82 77L65 76L61 130L42 134Z',
      'M54 95Q37 46 63 36Q73 19 96 24Q124 17 140 41Q152 51 144 92Q136 69 117 58L103 62L88 58L69 66Z',
      'M55 97L52 76Q30 49 67 35L58 29Q89 15 110 27C143 18 153 38 146 69L146 96L134 73L132 54Q123 67 121 84L114 65Q101 72 72 71Q61 80 64 90Z'
    ][o.hair-32];
    const waves=[
      'M54 53Q75 21 117 34Q88 34 71 53L77 46ZM82 53Q100 35 124 39Q106 40 95 51L100 44Z',
      'M42 105Q56 74 51 59Q56 34 88 31Q54 41 59 66Q54 91 42 105M70 56Q81 33 105 36L87 43L89 40Z',
      'M58 42Q53 28 72 35Q62 34 58 42M75 35Q78 20 92 32Q79 28 75 35M96 35Q108 20 120 37Q107 28 96 35M81 51Q90 31 102 46Q90 40 81 51',
      'M53 66Q54 27 94 32Q69 33 53 66M63 61Q71 39 93 37Q75 46 63 61M103 35Q126 22 140 53Q122 32 103 35',
      'M61 46Q76 22 111 31L94 32L100 34Q79 32 61 46M71 48L103 39L94 44Z',
      'M53 86Q49 36 83 34Q64 39 53 86M69 56Q77 31 94 33L82 39L83 38Z',
      'M57 63Q60 28 91 32Q70 36 57 63M116 31Q139 32 141 59Q139 43 116 31',
      'M49 53Q55 34 97 30L80 34L88 36Q64 35 49 53M66 54Q84 40 109 42L88 45Z'
    ][o.hair-32];
    const streak=o.hairM===2?C(o.hairMC):shadeC;
    return `<g transform="translate(100 ${90-HEADS[o.head][1]}) scale(${HEADS[o.head][0]/44} 1) translate(-100 -42)">
      <path d="${shape}" transform="translate(0 3)" fill="${warm(o.skin,.5)}" opacity=".39"/>
      <path d="${shape}" fill="${color}" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>
      <path d="${waves}" fill="${streak}"/>
      ${o.hair===38?[-1,1].map(s=>`<g transform="translate(100 0) scale(${s} 1)"><path d="M11 28Q36 39 37 61M4 28Q21 39 23 54M0 29V53" fill="none" stroke="${shadeC}" stroke-width="2.7"/>${Array.from({length:10},(_,i)=>`<ellipse cx="${45+i*.85}" cy="${69+i*9}" rx="7" ry="9" fill="${color}" stroke="${shadeC}"/>`).join('')}<path d="M46 147h13" stroke="${C(o.earC)}" stroke-width="4"/></g>`).join(''):''}${locks(o)}</g>`;
  }
  function beard(o) {
    const b=o.beard;
    if(!b) return '';
    const c=C(o.beardC), ink=warm(o.beardC,.59);
    const m=mouthY(o),w=HEADS[o.head][0],x=faceX(o),{cx,y,chin,width}=jaw(o);
    const light=C(mix(o.beardC,'fbe8c2',o.silver>0?.49:.27));
    const gap=Math.min(5.8,(m-noseY(o))*.46);
    const stache=`<g transform="translate(${x+turn(o)*.8} ${m-gap})" stroke-linejoin="round">
      <path d="${b===6?'M0 -1C-11 -7 -15 12 -23 2C-21 11 -9 8 -1 2.45Q1 2 3 3C10 8.6 21 9 23 1C14 11 11 -7 0 -1Z':
        'M-16 5.6C-13 .9 -7 -3 -1.6 -1.8L0 -.6L1 -1.9Q9 -3 16 6Q8 2 3 2L.5 1L0 0L-1.6 1.8Q-12 2.8 -16 5.6Z'}"
        fill="${c}" stroke="${INK}" stroke-width="1.21"/>
      <path d="${b===6?'M-14 5Q-10 3 -8 1M-10 5Q-6 2 -5 1M8 3Q13 7 15 6':'M-10 1.9Q-8 .3 -5 -.2M3 .1Q7 .2 9 1'}"
        fill="none" stroke="${light}" stroke-width="1.03"/>
      </g>`;
    if(b===2||b===6) return stache;
    if(b===5) return [-1,1].map(s=>`<g transform="translate(${100+s*(w-1.6)} 86) scale(${-s} 1)">
      <path d="M-1 -5Q0 22 2 24L3 22L5 27L6 24L9 25L6 -3Z" fill="${c}" stroke="${INK}" stroke-width="1.3"/>
      <path d="M2 12L3 18M4 13L6 21" stroke="${light}" stroke-width="1" fill="none"/>
    </g>`).join('');
    const full=b===7, shadow=b===1;
    const hem=`M${98-w} 81L${104-w} 88C${106-w} 101 ${x-29} ${m-9} ${x-22} ${m-6}
      C${x-13} ${m-1.7} ${x-16} ${m+8} ${x-5} ${m+8}Q${x-2.5} ${m+5.9} ${x} ${m+6.6}
      Q${x+2.5} ${m+5.9} ${x+5} ${m+8}C${x+16} ${m+8} ${x+13} ${m-1.7} ${x+22} ${m-6}
      C${x+29} ${m-9} ${94+w} 101 ${96+w} 88L${102+w} 81`;
    const contour=`C${w+103} ${y-31} ${101+width} ${y-9} ${cx+chin+8} ${y+1}l-1 -2Q${cx+chin} ${y+12} ${cx+7} ${y+13}l.8 -2l-5 5l-3 -2Q${cx-chin*.86} ${y+16} ${cx-chin-8} ${y+1}l3 .35C${99-width} ${y-10} ${97-w} ${y-31} ${98-w} 81Z`;
    const shape=b===3?`M${x-12} ${m+7}Q${x-7} ${m+10} ${x-3.5} ${m+7}Q${x} ${m+5.4} ${x+3.5} ${m+7}Q${x+7} ${m+10} ${x+12} ${m+7}Q${cx+14} ${y-2} ${cx+6} ${y+2}L${cx+7} ${y-1}L${cx+1} ${y+4}Q${cx-13} ${y+2} ${x-12} ${m+7}Z`
      :hem+(full?contour:'V170H39Z');
    // La sombra lleva pequeños grupos de trazos a lo largo de la mandíbula.
    // La barba larga tiene un perfil propio y mechones que sobresalen del mentón.
    const hatch=shadow?`<path d="M-8 -7l1 2M0 -10l-.2 2M9 -7l.3 -2.4M4 -4l.35 -2.2M-20 -13l1.5 2M19 -12l.7 -2M24 -17l.6 -2.5"/>`
      :`<path d="M-18 -9l-5 -6M-6 -4l-3 -5M-3 -4l-2.6 -6M9 -5l4 -5M20 -13l5 -7M27 -23l2 -6"/>`;
    const sides=shadow?`M-8 -3l-.2 -2.2M-2 -3l-.1 -2M7 -9l1.1 -1.7M-19 -9l-2 -3M-14 -7l-1.8 -3M13 -8l1.5 -2M18 -11l1 -2M-27 -20l-1 -3M-24 -17l-.8 -3M-23 -21l-.7 -2M-28 -27l-.7 -2M24 -13l1.5 -2M28 -22l.4 -3M30 -26l.6 -3`:
      `M0 -12Q-3 -5 -1 0L-5 -5L-3 1L-14 -5L-7 2L-15 0L-20 -11L-16 4H24L25 -16L18 -8L22 -14L10 -5L11 -11L5 -5L4 -11L1 -7Z`;
    return `<g ${full||b===3?'':`clip-path="url(#h${RID})"`}>
      <path d="${shape}" fill="${c}" stroke="${INK}" stroke-width="${shadow?0:1.55}" opacity="${shadow?.27:1}" stroke-linejoin="round"/>
      <clipPath id="beard${RID}"><path d="${shape}"/></clipPath>
      <g clip-path="url(#beard${RID})">
        <g transform="translate(${cx} ${y})" stroke-linecap="round">
          <path d="${sides}" fill="${shadow?'none':ink}" stroke="${shadow?ink:'none'}" stroke-width="1.1" opacity=".8"/>
          <g stroke="${shadow?ink:light}" stroke-width="1.05" fill="none" opacity=".75">${hatch}</g>
          ${full?`<path d="M-29 -11L-20 -6Q-15 2 -2 9L-4 3L1 8L10 3L8 9Q22 6 35 -17L19 17L0 26Z" fill="${ink}"/>
            <path d="M-14 -1l8 6M-12 4l4 3M5 6q6 -2 12 -9M13 3l7 -6" fill="none" stroke="${light}" stroke-width="1.25"/>`:''}
        </g>
      </g>
      <g opacity="${shadow?.28:1}">${stache}</g>
    </g>`;
  }
  function hairBack(o) {
    const c = warm(o.hairC,.33);
    switch (o.hair) {
      case 6: return `<circle cx="100" cy="74" r="62" fill="${c}"/>` + Array.from({length:24},(_,i)=>{
        const a=i*Math.PI/12, rx=54.7+Math.sin(i*3.4)*2;
        return `<g transform="translate(${100+rx*Math.cos(a)} ${74+rx*Math.sin(a)}) rotate(${15*i}) scale(${.92+i%3*.065})">
          <path d="M-9 -10Q-3 -18 3 -12Q13 -16 13 -4Q20 4 9 10Q7 17 -8 12Z" fill="${c}"/>
          <path d="M2 -9Q8 -11 10 -4Q7 -8 4 -6M-3 -2Q1 -7 5 -3Q0 -4 -1 1" fill="${shade(o.hairC,.14)}"/>
        </g>`;
      }).join('');
      case 8: return `<path d="M50 80 Q46 34 100 32 Q154 34 150 80 L156 160 Q130 172 100 168 Q70 172 44 160 Z" fill="${c}"/>`;
      case 9: return `<path d="M138 70 Q172 74 166 120 Q162 146 150 156 Q158 128 144 104 Z" fill="${c}"/>`;
      case 11: return `<path d="M48 84 Q46 34 100 32 Q154 34 152 84 L152 128 Q140 134 132 128 L68 128 Q60 134 48 128 Z" fill="${c}"/>`;
      case 13: return `<path d="M75 61Q33 60 39 113L52 126L54 102Q50 78 79 80M125 61Q167 60 161 113L148 126L146 102Q150 78 121 80" fill="${c}"/><circle cx="42" cy="104" r="17" fill="${c}"/><circle cx="158" cy="104" r="17" fill="${c}"/><circle cx="38" cy="128" r="13" fill="${c}"/><circle cx="162" cy="128" r="13" fill="${c}"/>`;
      case 15: return `<path d="M51 80Q44 32 100 30Q156 35 149 80Q148 139 157 181L150 171L151 191L144 182L135 193H67L55 181L54 191L47 182L40 188Q53 146 51 80Z" fill="${c}"/>`;
      case 17: return `<path d="M62 100 Q56 150 70 164 L130 164 Q144 150 138 100 Z" fill="${c}"/>`;   // mullet
      case 18: return `<path d="M50 84 Q48 36 100 34 Q152 36 150 84 L153 128 Q150 138 138 134 L62 134 Q50 138 47 128 Z" fill="${c}"/>`;   // bob
      case 19: { let d = `<path d="M83 48Q40 52 43 114L57 114Q53 91 80 78M117 48Q160 52 157 114L143 114Q147 91 120 78" fill="${c}"/>`; for (let y = 112; y <= 176; y += 11) for (const x of [50, 150]) d += `<ellipse cx="${x}" cy="${y}" rx="${y > 168 ? 6 : 9}" ry="7.5" fill="${c}"/>`; return d + `<circle cx="50" cy="184" r="3.6" fill="${C(o.hatC)}"/><circle cx="150" cy="184" r="3.6" fill="${C(o.hatC)}"/>`; }   // trenzas
      case 24: return `<path d="M50 84 Q46 36 100 34 Q154 36 150 84 L155 132 L145 124 L147 144 L135 132 L131 148 L120 134 L80 134 L69 148 L65 132 L53 144 L55 124 L45 132 Z" fill="${c}"/>`;   // corte lobo
      case 25: { let d = `<path d="M83 44Q44 42 39 84L66 91H134L161 84Q157 42 117 44Z" fill="${c}"/>`; for (const x of [44, 53, 62, 138, 147, 156]) d += `<rect x="${x - 4.5}" y="76" width="9" height="${x < 100 ? 96 - (x - 44) : 96 - (156 - x)}" rx="4.5" fill="${c}"/>`; return d; }   // rastas
      case 27: return `<path d="M124 46 Q168 38 170 86 Q170 126 150 152 Q158 114 148 88 Q140 64 120 56 Z" fill="${c}"/>`;   // coleta alta
      case 29: return `<path d="M50 84 Q44 36 100 32 Q156 36 150 84 Q162 104 150 122 Q162 140 152 160 Q158 178 146 188 L54 188 Q42 178 48 160 Q38 140 50 122 Q38 104 50 84 Z" fill="${c}"/>`;   // ondas largas
      case 31: return `<path d="M50 84 Q48 36 100 34 Q152 36 150 84 L152 126 Q148 134 136 132 L64 132 Q52 134 48 126 Z" fill="${c}"/>`;   // bob con flequillo
    }
    return '';
  }
  function hairFront(o) {
    const c = C(o.hairC), w = HEADS[o.head][0], k = (w / 44).toFixed(3), up = HEADS[o.head][1], lt = shade(o.hairC, .22);
    // Los contornos se adaptan al ancho de cada cráneo.
    const g = s => `<g transform="translate(100 ${90 - up}) scale(${k} 1) translate(-100 -42)" stroke="${INK}" stroke-width="${(LINE / k).toFixed(2)}" stroke-linejoin="round">${s}</g>`;
    const cap = `M55 92 C50 50 74 34 100 34 C126 34 150 50 145 92 C140 70 131 58 119 61Q101 58 90 61Q80 64 76 63C66 65 61 75 55 92 Z`;
    switch (o.hair) {
      case 1: return g(`<path d="M55 92Q46 48 63 44L57 43Q71 28 91 33L87 29Q137 21 146 61L145 92L137 72L134 57Q127 63 111 65L119 57Q100 68 81 64L87 60L66 66L61 84Z" fill="${c}"/>`) + mecha(o, g);
      case 2: return g(`<path d="M56 84 C52 52 74 38 100 38 C126 38 148 52 144 84 C140 66 126 56 100 56 C74 56 60 66 56 84 Z" fill="${c}" opacity=".6"/>`) + mecha(o, g);
      case 3: return g(`<path d="M55 92 L52 60 L64 66 L62 40 L78 54 L84 28 L96 48 L106 24 L114 48 L128 30 L132 54 L146 44 L142 66 L150 62 L145 92 C140 70 126 60 100 60 C74 60 60 70 55 92 Z" fill="${c}"/>`) + mecha(o, g);
      case 4: return g(`<path d="${cap}" fill="${c}"/><path d="M60 82 C64 56 96 44 128 52 C110 52 92 62 82 74 C74 80 66 84 60 82 Z" fill="${c}"/>`) + mecha(o, g);
      case 5: return g([[60, 72, 12], [70, 56, 13], [86, 46, 13], [100, 42, 14], [116, 46, 13], [131, 56, 13], [141, 72, 12], [56, 88, 9], [145, 88, 9]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`).join('')) + mecha(o, g);
      case 6: return g(`<path d="M54 86 C50 48 74 34 100 34 C126 34 150 48 146 86 Q132 83 134 72Q125 72 122 61Q110 65 103 58Q92 65 85 61Q76 70 70 67Q66 78 59 74Z" fill="${c}"/>`) + mecha(o, g);
      case 7: return g(`<circle cx="100" cy="26" r="15" fill="${c}"/><path d="${cap}" fill="${c}"/><path d="M88 32 Q100 26 112 32" stroke="${shade(o.hairC, -.3)}" stroke-width="2" fill="none"/>`) + mecha(o, g);
      case 8: return g(`<path d="M55 96 C50 50 74 34 100 34 C126 34 150 50 145 96 C140 72 122 58 102 56 L100 64 L98 56 C78 58 60 72 55 96 Z" fill="${c}"/>`) + mecha(o, g);
      case 9: return g(`<path d="${cap}" fill="${c}"/><circle cx="142" cy="66" r="6" fill="${shade(o.hairC, -.35)}"/>`) + mecha(o, g);
      case 10: return g(`<path d="${cap}" fill="${c}" opacity=".28"/><path d="M81 63L77 43L84 47L89 25L93 34Q103 17 117 19L110 27L123 25L117 40L125 37L119 61Q100 56 81 63Z" fill="${c}"/><path d="M84 55Q94 29 111 25Q96 33 84 55M94 55Q103 32 118 30Q104 40 94 55" fill="${lt}"/>`) + mecha(o, g);
      case 11: return g(`<path d="M54 96 C48 48 74 34 100 34 C126 34 152 48 146 96 L140 78 C128 70 120 68 100 68 C80 68 72 70 60 78 Z" fill="${c}"/>`) + mecha(o, g);
      case 12: return g(`<path d="M54 92 C50 48 74 34 100 34 C126 34 150 48 146 92 L136 75L119 77L116 67L113 77L96 78L94 69L92 78L74 76L74 66L71 76L62 76Z" fill="${c}"/>`) + mecha(o, g);
      case 13: return g(`<path d="${cap}" fill="${c}"/><circle cx="58" cy="78" r="5" fill="${shade(o.hairC, -.35)}"/><circle cx="142" cy="78" r="5" fill="${shade(o.hairC, -.35)}"/>`) + mecha(o, g);
      case 14: return g(`<path d="M55 92 C50 50 74 34 100 34 C126 34 150 50 145 92 C138 74 130 66 122 62 Q118 76 104 80 Q110 70 108 62 Q92 72 74 74 Q80 68 82 62 C70 68 60 78 55 92 Z" fill="${c}"/>`) + mecha(o, g);   // flequillo despeinado
      case 15: return g(`<path d="M55 100 C50 50 74 34 100 34 C126 34 150 50 145 100 C140 72 122 58 100 58 C78 58 60 72 55 100 Z" fill="${c}"/>`) + mecha(o, g);
      case 16: return g(`<path d="${cap}" fill="${c}"/><path d="M60 66 C56 34 92 16 122 24 C144 30 152 48 146 70 C138 52 120 46 102 50 C86 52 70 58 60 66 Z" fill="${c}"/><path d="M80 34 Q104 24 128 34" fill="none" stroke="${lt}" stroke-width="3" stroke-linecap="round" opacity=".8"/>`) + mecha(o, g);   // tupé
      case 17: return g(`<path d="M55 92 C50 50 74 34 100 34 C126 34 150 50 145 92 C140 70 126 62 100 62 C74 62 60 70 55 92 Z" fill="${c}"/><path d="M76 60 L82 52 L90 60 L98 50 L106 60 L114 52 L122 60" fill="none" stroke="${shade(o.hairC, -.3)}" stroke-width="2"/>`) + mecha(o, g);   // mullet
      case 18: return g(`<path d="M55 96 C50 50 74 34 100 34 C126 34 150 50 145 96 C142 74 134 66 126 62 C108 70 84 70 64 64 C60 72 56 82 55 96 Z" fill="${c}"/>`) + mecha(o, g);   // bob
      case 19: return g(`<path d="${cap}" fill="${c}"/><path d="M100 36 L100 58" stroke="${shade(o.hairC, -.3)}" stroke-width="2.4"/>`) + mecha(o, g);   // trenzas (la raya en medio)
      case 20: return g(`<circle cx="66" cy="40" r="17" fill="${c}"/><circle cx="134" cy="40" r="17" fill="${c}"/><path d="M58 36 Q66 30 74 36 M126 36 Q134 30 142 36" fill="none" stroke="${shade(o.hairC, -.3)}" stroke-width="2"/><path d="${cap}" fill="${c}"/>`) + mecha(o, g);   // moños
      case 21: return g(`<path d="M56 84 C52 52 74 38 100 38 C126 38 148 52 144 84 C140 66 126 56 100 56 C74 56 60 66 56 84 Z" fill="${c}" opacity=".5"/><path d="M58 70 C58 36 96 24 124 30 C146 36 154 54 148 72 C140 58 124 50 104 52 C86 54 70 60 58 70 Z" fill="${c}"/><path d="M84 36 Q110 30 134 42" fill="none" stroke="${lt}" stroke-width="3" stroke-linecap="round" opacity=".8"/>`) + mecha(o, g);   // rapado a los lados
      // (09-12-2026: peinados de ahora)
      case 22: return g(`<path d="M56 86 C52 52 74 38 100 38 C126 38 148 52 144 86 C140 66 126 56 100 56 C74 56 60 66 56 86 Z" fill="${c}" opacity=".45"/><path d="M64 68 C62 42 80 33 100 33 C120 33 138 42 136 68 L131 64 L127 69 L121 63 L115 69 L109 63 L103 69 L97 63 L91 69 L85 63 L79 69 L73 63 L68 68 Z" fill="${c}"/>`) + mecha(o, g);   // degradado (crop)
      case 23: return g(`<path d="M54 98 C50 50 74 34 100 34 C126 34 150 50 146 98 C142 80 132 64 113 58 Q104 55 100 45 Q96 55 87 58 C68 64 58 80 54 98 Z" fill="${c}"/><path d="M100 36 L100 46" stroke="${shade(o.hairC, -.32)}" stroke-width="2.2" fill="none"/>`) + mecha(o, g);   // cortinilla (raya en medio)
      case 24: return g(`<path d="M53 96 C47 48 74 31 100 31 C126 31 153 48 147 96 L141 80 L137 91 L131 72 L123 81 L117 66 L109 77 L100 64 L91 77 L83 66 L77 81 L69 72 L63 91 L59 80 Z" fill="${c}"/>`) + mecha(o, g);   // corte lobo
      case 25: return g(`<path d="${cap}" fill="${c}"/>${[62, 76, 90, 104, 118, 132].map((x, i) => `<rect x="${x - 4.5}" y="${i % 2 ? 30 : 34}" width="9" height="${i % 2 ? 26 : 22}" rx="4.5" fill="${c}"/>`).join('')}<rect x="57" y="62" width="9" height="30" rx="4.5" fill="${c}"/><rect x="134" y="62" width="9" height="30" rx="4.5" fill="${c}"/>`) + mecha(o, g);   // rastas
      case 26: return g(`<path d="M56 86 C52 52 74 38 100 38 C126 38 148 52 144 86 C140 66 126 56 100 56 C74 56 60 66 56 86 Z" fill="${c}" opacity=".45"/><circle cx="100" cy="22" r="13" fill="${c}"/><path d="M66 66 C62 40 80 32 100 32 C120 32 138 40 134 66 C126 54 114 50 100 50 C86 50 74 54 66 66 Z" fill="${c}"/><path d="M80 44 Q100 36 120 44" fill="none" stroke="${shade(o.hairC, -.3)}" stroke-width="2"/><path d="M90 30 Q100 24 110 30" stroke="${shade(o.hairC, -.3)}" stroke-width="2" fill="none"/>`) + mecha(o, g);   // moño alto
      case 27: return g(`<path d="M55 90 C50 48 74 34 100 34 C126 34 150 48 145 90 C140 68 126 58 100 58 C74 58 60 68 55 90 Z" fill="${c}"/><path d="M72 50 Q100 40 128 50 M66 62 Q100 50 134 62" fill="none" stroke="${shade(o.hairC, -.28)}" stroke-width="1.8"/><rect x="122" y="38" width="12" height="9" rx="3" fill="${shade(o.hatC, -.1)}" transform="rotate(30 128 42)"/>`) + mecha(o, g);   // coleta alta
      case 28: return g(`<path d="M55 90 C50 48 74 34 100 34 C130 34 150 50 146 88 C142 74 138 68 132 64 C116 72 94 76 70 79 C64 82 58 86 55 90 Z" fill="${c}"/><path d="M74 72 Q100 68 128 58" fill="none" stroke="${shade(o.hairC, -.3)}" stroke-width="2"/>`) + mecha(o, g);   // pixie
      case 29: return g(`<path d="M55 100 C50 50 74 34 100 34 C126 34 150 50 145 100 C140 76 128 62 106 58 L100 47 L94 58 C72 62 60 76 55 100 Z" fill="${c}"/>`) + mecha(o, g);   // ondas largas
      case 30: return g(`<path d="${cap}" fill="${c}"/>${[[60, 62], [69, 50], [80, 42], [91, 37], [100, 35], [109, 37], [120, 42], [131, 50], [140, 62]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="6.5" ry="11" fill="${c}"/>`).join('')}`) + mecha(o, g);   // twists
      case 31: return g(`<path d="M54 102 C48 50 74 34 100 34 C126 34 152 50 146 102 L139 102 L137 72 Q123 74 110 72 L108 64 L105 73Q76 74 63 72L61 102Z" fill="${c}"/><path d="M63 72 L137 72" stroke="${shade(o.hairC, -.3)}" stroke-width="1.6"/>`) + mecha(o, g);   // bob con flequillo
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

  const coversHair=hat=>[1,2,9,10,11,12,15,16].includes(hat);
  function headwear(o,w) {
    const k=o.hat,primary=C(o.hatC),edge=warm(o.hatC,.56),light=shade(o.hatC,.39);
    const cap=`<path d="M-51 3Q-50 -43 0 -43Q50 -43 51 3Z" fill="${primary}"/>`;
    const seam=`<path d="M-26 0Q-25 -37 0 -43Q26 -36 26 0" fill="none" stroke="${edge}" stroke-width="1" opacity=".3"/>`;
    let crown=cap+seam;
    if(k===1||k===12){
      const visor=k===1?`<path d="M-52 -1Q8 -14 70 -2Q75 7 61 8Q1 2 -52 6Z" fill="${edge}"/>
      <path d="M-51 -2Q-8 -15 45 -8L70 -2Q40 -1 -51 5Z" fill="${primary}"/>
      <path d="M3 -28L15 -22L3 -16Z" fill="${light}"/>`
      :`<path d="M-45 0L-69 1Q-68 11 -43 7" fill="${edge}"/>
        <path d="M-51 4Q-43 -2 -17 -2C-16 -23 16 -23 17 -2Q44 -1 51 4" fill="${C(o.hairC)}"/>
        <rect x="-18" y="-4" width="36" height="6" rx="3" fill="${edge}"/>`;
      crown+=`<ellipse cy="-43" rx="5" ry="3" fill="${edge}"/>${visor}`;
    }else if(k===2||k===16){
      const ribs=Array.from({length:22},(_,i)=>`M${i*4.6-48} -9v11`).join('');
      crown+=`<rect x="-53" y="-14" width="106" height="21" rx="7" fill="${primary}"/>
        <path d="${ribs}" stroke="${edge}" stroke-width="1.6" stroke-linecap="round" opacity=".41"/>
        <rect x="14" y="-10" width="14" height="12" rx="2" fill="#ffefdb"/><path d="M18 -7L23 -4L18 -1Z" fill="${edge}"/>`+
        (k===2?`<circle cy="-49" r="11" fill="${primary}"/>`:'');
    }else if(k===9){
      crown=`<path d="M-45 -3Q-28 -29 4 -61Q9 -39 46 0" fill="${primary}"/>
        <path d="M0 -43L3 -37H10L5 -32L6 -26L0 -29L-6 -26L-5 -32L-10 -37H-3Z" fill="#ffe998"/>
        <path d="M-65 4Q0 -24 65 4Q61 9 23 5Q-4 0 -65 7Z" fill="${primary}"/>`;
    }else if(k===11||k===15){
      crown=`<path d="M-45 -4L-37 -36Q-33 -42 0 -37Q35 -43 39 -36L45 -3Z" fill="${primary}"/>
        <path d="M-43 -12Q0 -19 43 -12L46 -3H-46Z" fill="${edge}"/>
        <path d="${k===11?'M-64 -1Q0 -13 64 -1Q59 7 22 5Q-15 4 -64 6Z':'M-49 -7Q0 -12 49 -7L60 9Q0 1 -60 9Z'}" fill="${primary}"/>`;
    }else if(k===10){
      crown+=`<path d="M-51 3Q0 -18 51 3" fill="none" stroke="${edge}" stroke-width="5"/>`+
        [-30,-15,0,15,30].map(x=>`<circle cx="${x}" cy="${x*x/90-26}" r="2" fill="${light}"/>`).join('');
    }
    return `<g transform="translate(100 68) scale(${w/44} 1)" stroke="none">
      <path d="M-40 7Q0 0 40 7" fill="none" stroke="${warm(o.skin,.5)}" stroke-width="4" opacity=".44"/>${crown}</g>`;
  }
  function hat(o) {
    const c = C(o.hatC), dk = shade(o.hatC, -.25), lt = shade(o.hatC, .3), up = HEADS[o.head][1], top = 90 - up, w = HEADS[o.head][0];
    if(coversHair(o.hat))return headwear(o,w);
    switch (o.hat) {
      case 3: return `<path d="M${100 - w - 6} 96 C${100 - w - 6} ${top - 14} ${100 + w + 6} ${top - 14} ${100 + w + 6} 96" fill="none" stroke="${dk}" stroke-width="7"/><rect x="${100 - w - 16}" y="82" width="16" height="28" rx="7" fill="${c}"/><rect x="${100 + w}" y="82" width="16" height="28" rx="7" fill="${c}"/><path d="M${100 - w - 8} 106 Q${100 - w - 8} 124 86 126" fill="none" stroke="${dk}" stroke-width="2.4"/><circle cx="86" cy="126" r="3.2" fill="${dk}"/>`;
      case 4: return `<path d="M68 ${top + 14} L66 ${top - 18} L83 ${top - 2} L100 ${top - 24} L117 ${top - 2} L134 ${top - 18} L132 ${top + 14} Z" fill="${c}" stroke="${dk}" stroke-width="2"/><circle cx="100" cy="${top + 2}" r="4" fill="#e0364a"/><circle cx="82" cy="${top + 6}" r="3" fill="#3b7bd9"/><circle cx="118" cy="${top + 6}" r="3" fill="#2fbf8f"/>`;
      case 5: return `<path d="M${100 - w - 1} ${top + 26} Q100 ${top + 12} ${100 + w + 1} ${top + 26} L${100 + w} ${top + 38} Q100 ${top + 24} ${100 - w} ${top + 38} Z" fill="${c}"/><path d="M${100 + w - 2} ${top + 30} L${100 + w + 16} ${top + 44} L${100 + w + 6} ${top + 48} Z" fill="${dk}"/>`;
      case 6: return `<path d="M${100 - w + 2} ${top + 18} L${100 - w + 4} ${top - 18} L${100 - w + 30} ${top + 4} Z M${100 + w - 2} ${top + 18} L${100 + w - 4} ${top - 18} L${100 + w - 30} ${top + 4} Z" fill="${c}"/><path d="M${100 - w + 8} ${top + 10} L${100 - w + 9} ${top - 8} L${100 - w + 22} ${top + 4} Z M${100 + w - 8} ${top + 10} L${100 + w - 9} ${top - 8} L${100 + w - 22} ${top + 4} Z" fill="${lt}"/>`;
      case 7: return `<path d="M${100 - w + 12} ${top + 14} Q${100 - w - 2} ${top - 4} ${100 - w + 4} ${top - 20} Q${100 - w + 14} ${top - 2} ${100 - w + 26} ${top + 6} Z M${100 + w - 12} ${top + 14} Q${100 + w + 2} ${top - 4} ${100 + w - 4} ${top - 20} Q${100 + w - 14} ${top - 2} ${100 + w - 26} ${top + 6} Z" fill="${c}"/>`;
      case 8: return `<ellipse cx="100" cy="${top - 14}" rx="34" ry="8" fill="none" stroke="${c}" stroke-width="5"/><ellipse cx="100" cy="${top - 14}" rx="34" ry="8" fill="none" stroke="#fff" stroke-width="1.5" opacity=".6"/>`;
      case 13: { const fx = 100 + w - 10, fy = top + 22; return `<g transform="translate(${fx} ${fy})">${[0, 72, 144, 216, 288].map(a => `<ellipse cx="0" cy="-7" rx="5" ry="7" fill="${c}" transform="rotate(${a})"/>`).join('')}<circle r="4.4" fill="#ffd84a"/></g>`; }   // flor
      // (09-12-2026: de ahora)
      case 14: return `<path d="M${100 - w + 1} ${top + 30} C${100 - w + 3} ${top - 6} ${100 + w - 3} ${top - 6} ${100 + w - 1} ${top + 30}" fill="none" stroke="${c}" stroke-width="7" stroke-linecap="round"/>`;   // diadema
      case 17: return `<rect x="${100 - w + 8}" y="${top + 14}" width="18" height="6" rx="3" fill="${c}" transform="rotate(-28 ${100 - w + 17} ${top + 17})"/><rect x="${100 - w + 12}" y="${top + 26}" width="18" height="6" rx="3" fill="${lt}" transform="rotate(-28 ${100 - w + 21} ${top + 29})"/>`;   // pinzas
    }
    return '';
  }
  function glasses(o) {
    const d = eyeDist(o), y = eyeY(o), c = C(o.glassC), L = 100 - d, R = 100 + d;
    if(o.glass>=9){
      const shape=['M-16 -14L-12 5Q-5 18 7 11Q12 8 13 -9Q5 -15 -16 -14Z','M-13 -10L2 -14L13 -7L11 8L1 14L-11 8Z','M-15 -10Q-13 15 -3 13T13 -10Q0 -16 -15 -10Z'][o.glass-9];
      return `<path d="M${L+10} ${y-3}h${d*2-20}M${L-12} ${y-5}l-12 -3M${R+12} ${y-5}l12 -3" stroke="${c}" stroke-width="2"/>`+[-1,1].map(s=>`<g transform="translate(${100+s*d} ${y})scale(${-s} 1)"><path d="${shape}" fill="${o.glass===11?'#241d35cc':'#ffe6d41c'}" stroke="${c}" stroke-width="${o.glass===10?1.5:2.4}"/><path d="M-9 -4L-4 -6L-8 2Z" fill="white" opacity=".45"/></g>`).join('');
    }
    switch (o.glass) {
      case 1: return `<g fill="rgba(255,255,255,.12)" stroke="${c}" stroke-width="2.6"><circle cx="${L}" cy="${y}" r="13.5"/><circle cx="${R}" cy="${y}" r="13.5"/></g><path d="M${L + 13.5} ${y} Q100 ${y - 4} ${R - 13.5} ${y} M${L - 13.5} ${y - 2} L${L - 24} ${y - 5} M${R + 13.5} ${y - 2} L${R + 24} ${y - 5}" stroke="${c}" stroke-width="2.6" fill="none"/>`;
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

  let uid=0;
  function svg(spec,vb){
    const o=typeof spec==='string'?decode(spec):decode(encode({...DEF,...spec}));
    const silver=[[0,0,.16,.56][o.age],0,.055,.78][o.gray];
    o.silver=[[0,0,.57,.97][o.age],0,1,.76][o.gray];
    if (silver) {
      o.hairC=mix(o.hairC,'e2dfd9',silver);
      o.beardC=mix(o.beardC,'e2dfd9',silver);
    }
    const angle=turn(o),id=RID='a'+(++uid),hp=headPath(o);
    const paper=background(o);
    const rot=`translate(100 91) scale(.976 1.019) translate(-100 -98) rotate(${TILT[o.tilt]-angle*1.6} 100 130)`;
    const back=o.hair===33 || o.hair===37 ? hairBack({...o,hair:o.hair===33?29:18}) : hairBack(o);
    const underHat=svg=>coversHair(o.hat)?`<g clip-path="url(#under${id})">${svg}</g>`:svg;
    const head=`<g transform="${rot}">${ears(o)}<path d="${hp}" fill="${C(o.skin)}"/>
      <g clip-path="url(#h${id})">
        ${facePlanes(o)}
        <g transform="translate(${angle*4} 0)">${marks(o)}</g>
      </g>
      <path d="${hp}" fill="none" stroke="${INK}" stroke-width="2.26"/>
      ${beard(o)}${nose(o)}${mouth(o)}${features(o)}${underHat(hair(o))}
      <g stroke="${INK}" stroke-width="${LINE}" stroke-linejoin="round">${hat(o)}</g>${studs(o)}<g transform="translate(${angle*5} 0)">${glasses(o)}</g></g>`;
    const box=vb || (o.hair===41 ? '0 -20 200 200' :
      o.hat || [6,7,20,26,42,44].includes(o.hair) ? '0 -14 200 200' :
      [3,5,10,16,21,32,33,34,35,36,38,39,40,43,45].includes(o.hair) ? '9 -5 182 182':'14 5 172 172');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}"><defs>
      <clipPath id="h${id}"><path d="${hp}"/></clipPath>
      <clipPath id="under${id}"><path d="M0 84Q10 59 100 59T200 84V240H0Z"/></clipPath>
      </defs>
      <rect x="-60" y="-60" width="320" height="320" fill="${C(o.bg)}"/><g transform="translate(-8 -8) scale(1.08)">${paper}</g>
      <g transform="${rot}">${underHat(back)}</g>
      <g transform="rotate(${angle*3.1-TILT[o.tilt]*.19} 100 144)">${body(o,id)}${acc(o)}</g>${head}</svg>`;
  }

  // Las imágenes se usan en rejillas que se redibujan con el mando. Reutilizar
  // su URL evita que cada foco fuerce otra decodificación del mismo avatar.
  const cache=new Map();
  function url(spec,vb){
    const id=typeof spec==='string'?spec:encode({...DEF,...spec});
    const key=id+'|'+(vb||'');
    if (!cache.has(key)){
      if (cache.size>=128) cache.delete(cache.keys().next().value);
      cache.set(key,'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg(id,vb)));
    }
    return cache.get(key);
  }

  // Al azar (para empezar o para inspirarse)
  const SKINS = ['ffe0c8', 'f2c7a5', 'e8b088', 'd39a6e', 'b97a4e', '8d5532', '5e3a22', '9be3a6', '9cc7ff', 'c9a6ff'];
  const HAIRS = ['1f1a17', '3a2a20', '6b4426', 'a8662f', 'e0b45a', 'f2e3b3', 'b8b8c0', 'e04848', 'ff7ac0', '4a7ce0', '2fbf8f', '9b5de5', 'ffffff'];
  const VIVID = ['c8453c', 'e3784d', 'eba13a', 'e9cf6b', '9cb86a', '4f9573', '4f9fa3', '4d79a8', '33507a', '6d5a9c', 'a95f8c', '45434a', 'f4efe6', 'd9cfbf'];
  // (fondos: tonos de cartel, que no se peleen con la ropa)
  const portraits=[
    ['Kai',32,0,'da9563','241c29',12,7,4,0,0,11,'233754','f2eddb',9,'047581','9fe5ca'],
    ['Mara',33,4,'a35b3e','2c1923',11,2,0,0,0,9,'18465a','edc785',11,'e06744','ffbe74'],
    ['Leo',34,2,'76422f','221a23',1,5,1,1,10,14,'135859','e4c374',10,'fad477','eb8342'],
    ['Lía',37,6,'f2b996','572e35',11,8,4,0,9,12,'771f40','f7cdba',12,'6a5ca4','ccb5de'],
    ['Noa',35,1,'f0bd95','97523c',1,1,0,0,0,1,'8c3935','e4b785',9,'334261','b2bbd4'],
    ['Hugo',36,2,'c78458','31232c',6,7,3,4,0,11,'863e2a','f0c895',11,'252a44','db7259'],
    ['Iris',38,0,'83412d','302131',11,2,1,0,0,13,'522d53','eac186',12,'125566','80cabd'],
    ['Alex',39,5,'ffd3ac','bf8746',12,1,0,0,0,14,'28354a','f7b348',10,'578498','8be0db'],
    ['Sam',32,3,'694132','221522',0,5,4,3,11,9,'283945','f5ebc7',9,'bc6849','f0cd83'],
    ['Vera',33,1,'f7c9a8','a5442c',1,2,13,0,10,2,'e6bca3','fff5cc',11,'323b6d','788dd6'],
    ['Nico',35,2,'cf9264','262032',12,6,0,1,0,5,'334673','efe4c8',10,'2e8981','faca66'],
    ['Sol',37,4,'e4a178','202033',11,2,0,0,0,9,'22454d','dfb577',12,'f5ae5d','fff3c9'],
    ['Elio',32,5,'cf8657','37343f',0,2,1,1,0,18,'124657','e36e4d',14,'2f4068','d6a1a0'],
    ['Inés',33,4,'e7b492','322133',11,8,4,0,9,15,'5a4254','f1c79d',11,'678c8e','a8e4de'],
    ['Omar',36,2,'a86748','151a26',6,1,1,4,0,17,'813724','eeae73',13,'164356','f9b585'],
    ['Nora',39,6,'e0a37c','55212b',1,5,0,0,1,16,'354567','9ed6c9',16,'471847','e57a91']
  ].map(([label,hair,head,skin,hairC,eyes,brows,mouth,beard,glass,top,topC,top2,bgP,bg,bg2],i)=>[label,
    {...DEF,hair,head,skin,hairC,eyes,brows,mouth,beard,beardC:hairC,glass,top,topC,top2,bgP,bg,bg2,
     eyeC:['688e8b','784626','593023','834f29'][i%4],ear:eyes===11?2:0,lip:eyes===11?1:0,nose:i%3+1,mark:i===9?2:0,tilt:i%4===0?1:2}]);
  const additions=[
    {hair:40,pose:2,bgP:13,bg:'174466',bg2:'ffb375',top:16,topC:'254565',top2:'e3c697'},
    {hair:43,pose:1,top:15,bgP:16,bg:'312450',bg2:'f89675'},
    {hair:42,pose:0,top:18,glass:1,bgP:15,bg:'17564f',bg2:'f9ca71'},
    {hair:41,pose:2,bgP:14,bg:'423a74',bg2:'ed93a3',top:17,mark:8},
    {hair:45,pose:1,bgP:16,bg:'213866',bg2:'5ca7ac',top:17,eyeC:'3d746d',mark:2},
    {pose:2,top:15,bgP:9},
    {pose:0,bgP:14,bg:'153e52',bg2:'f79769'},
    {hair:44,pose:1,bgP:13,bg:'617d9a',bg2:'ffc175',top:16},
    {hair:42,pose:1,bgP:12,bg:'68476a',bg2:'e8785e'},
    {hair:43,pose:0,eyeC:'2b775c',bgP:9},
    {pose:2,top:18,bgP:15,bg:'2a3244',bg2:'63c6c3'},
    {pose:0,bgP:16,bg:'b24442',bg2:'ffd174'}
  ];
  additions.forEach((patch,i)=>Object.assign(portraits[i][1],patch));
  // Cada punto de partida tiene una estructura propia. La galería puede
  // probarla sobre el avatar actual, conservando su edad, expresión y colores.
  const faceSets=[
    // mandíbula, nariz, grosor del labio, párpado, tamaño de ojos,
    // separación de ojos, altura de ojos y altura de la boca
    [2,5,1,3,1,1,1,2], [1,3,2,0,1,2,2,3], [3,6,0,2,1,1,2,2], [1,4,3,1,1,1,3,2],
    [0,2,1,2,1,1,1,3], [2,5,0,0,1,2,2,2], [1,6,2,3,1,1,1,2], [0,1,3,1,1,2,2,2],
    [2,6,2,0,0,2,2,1], [1,4,1,3,1,0,2,3], [3,1,0,0,1,1,2,2], [0,3,3,2,1,1,1,1],
    [2,2,2,3,1,1,1,3], [0,5,2,1,1,0,2,3], [0,6,0,3,1,2,1,2], [1,1,3,0,1,1,2,1]
  ].map(([jaw,nose,lips,lids,eyeS,eyeD,eyeY,mouthY],i)=>{
    const [label,o]=portraits[i];
    const shape={head:o.head,jaw,nose,lips,lids,eyeS,eyeD,eyeY,mouthY};
    Object.assign(o,shape);
    return [label,shape];
  });
  function random() {
    const pick=a=>a[Math.floor(Math.random()*a.length)];
    const o={...pick(portraits)[1]}, clothes=pick(portraits)[1];
    for(const k of ['top','topC','top2','bg','bg2','bgP'])o[k]=clothes[k];
    o.pose=pick([0,0,1,2,3,4]);
    o.eyeC=pick(['522e21','629378','365f77','9d642d']);
    o.nose=pick([1,1,2,3,4,5,6]);o.mouth=pick([0,1,3,4,13]);
    o.ear=pick([0,1,2,3]);o.glass=pick([0,0,0,1,9,10,11]);
    o.tilt=pick([1,2,2,3]);o.blush=pick([0,0,1]);o.mark=pick([0,0,0,2,4,8]);
    return o;
  }
  function profile(avatar, name) {
    if(valid(avatar)) return decode(avatar);
    // Las antiguas URL no contienen rasgos de pa1. Mantener el avatar local
    // estable a partir de su semilla hasta que la persona elija los suyos.
    let hash=0;
    for (const c of String(avatar || name || '')) hash=(Math.imul(hash,31)+c.charCodeAt(0))>>>0;
    // Mantener la asignación original de los perfiles sin un avatar personalizado.
    return {...portraits[hash%12][1]};
  }
  window.PNAV = { F, DEF, profile, decode, encode, valid, svg, url, random, portraits, faceSets, SKINS, HAIRS, VIVID, shade };
})();
