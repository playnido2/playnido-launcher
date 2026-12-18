// Los ajustes DEL JUEGO para FPS objetivo (lib/fpsobjetivo.js). En los juegos de la tabla GAMES, Playnido pone él mismo en el archivo de
// configuración del juego lo que hace falta para que el escalado y la generación de fotogramas funcionen de verdad: los ajustes del driver
// de NVIDIA (el modo de DLSS, DLSS FG) y OptiScaler solo actúan si el juego ya tiene el escalado puesto en su menú. Y, si el juego está en
// ventana, lo pasa a pantalla completa. (11-12-2026, el usuario: «no me ha cambiado los ajustes y no llega a los fps»; «el kcd2 no sé por
// qué en el otro pc se abre en ventana (con bordes)»)
// Cómo va:
//  - Solo antes de abrir el juego (con él abierto no: al salir guardaría lo suyo encima) y solo con valores comprobados de cada juego.
//  - Lo de antes se apunta (lib/fpsobjetivo.js lo guarda en fpsobj.json › gcfg) y, la primera vez, una copia del archivo entero tal como
//    estaba (userData\gamecfg\<juego>\) y otra al lado del archivo, <archivo>.bak (una vez: no se sobrescribe). Al quitar FPS objetivo de ese
//    juego (o de todos) vuelve lo de antes, salvo lo que el usuario haya cambiado después en el menú del juego, que es suyo.
//  - Se cambia valor a valor: lo demás del archivo (orden, sangría, saltos de línea, codificación) se queda igual.
// Para añadir un juego: una entrada en GAMES con cómo se reconoce (su id de Steam, su .exe), dónde está su archivo, su formato y qué claves
// y valores usa. Solo valores comprobados (en el propio archivo del juego, sus notas o fuentes fiables): uno mal puesto rompe el juego.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');

// ---------- dónde está «Partidas guardadas» (Saved Games): se puede mover a otro disco, así que se mira en el registro ----------
// (12-12-2026, el otro PC: «los ajustes siguen sin cambiarse») reg.exe escribe en la página de códigos de la consola -850 en español-: con un nombre de
// usuario o una carpeta con tildes («C:\Users\José\OneDrive\Documentos») la ruta salía rota y no se encontraba ningún archivo. Ahora se prueban las
// tres formas de leerla y vale la que existe; si ninguna existe -OneDrive quitado, un disco que ya no está-, la de siempre, la de OneDrive…
const CP850 = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00ad±‗¾¶§÷¸°¨·¹³²■\u00a0';
const oem = b => Array.from(b, c => c < 128 ? String.fromCharCode(c) : CP850[c - 128]).join('');
const isDir = d => { try { return fs.statSync(d).isDirectory(); } catch { return false; } };
function shellPick(out, defs) {
  const b = Buffer.isBuffer(out) ? out : Buffer.from(String(out || ''), 'utf8'), l = [];
  for (const t of [b.toString('utf8'), oem(b), b.toString('latin1')]) {
    const m = t.match(/REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/m); if (!m) continue;
    const v = m[1].replace(/%([^%]+)%/g, (x, n) => process.env[n] != null ? process.env[n] : x);
    if (v && !/%/.test(v) && path.isAbsolute(v) && !l.includes(v)) l.push(v);
  }
  return l.find(isDir) || defs.find(isDir) || l[0] || defs[0];
}
const shellDir = (name, defs) => new Promise(res => {
  execFile('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders', '/v', name], { windowsHide: true, timeout: 8000, encoding: 'buffer' }, (e, out) => res(shellPick(e ? '' : out, defs)));
});
const oneDrives = () => [process.env.OneDrive, process.env.OneDriveConsumer, process.env.OneDriveCommercial, path.join(os.homedir(), 'OneDrive')].filter((d, i, a) => d && a.indexOf(d) === i);
let savedP = null;
function savedGames() {
  if (!savedP) savedP = shellDir('{4C5C32FF-BB9D-43b0-B5B4-2D72E54EAAA4}', [path.join(os.homedir(), 'Saved Games')]);
  return savedP;
}

// ---------- los formatos ----------
// «attr»: XML de CryEngine (Kingdom Come), una línea por ajuste: <Attr name="clave" value="valor" />
// Conservar las posiciones del texto original para escribir solo el valor.
let lastXml, activeXml;
function xmlGraphics(txt) {
  if (lastXml === txt) return activeXml;
  const stack = [];
  let hidden = 0;
  const mask = s => ' '.repeat(s.length);
  const out = txt.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<\/?[\w:.-]+(?:\s[^<>]*)?\/?>|[^<]+/g, raw => {
    if (raw.startsWith('<!') || raw.startsWith('<?')) return mask(raw);
    if (raw[0] !== '<') return hidden ? mask(raw) : raw;
    if (raw[1] === '/') {
      const was = hidden;
      if (stack.pop()) hidden--;
      return was ? mask(raw) : raw;
    }
    const tag = raw.replace(/"[^"]*"|'[^']*'/g,v => v[0] === '"' ? v : '"' + v.slice(1,-1).replace(/"/g,' ') + '"');
    const element = /^<([\w:.-]+)/.exec(tag)[1];
    const section = /^(section|group|category|block)$/i.test(element) && tag.match(/\s(?:name|id|key)\s*=\s*"([^"]+)"/i);
    const skip = !graphicsSection(element) || (section && !graphicsSection(section[1]));
    if (!/\/>$/.test(raw)) {
      stack.push(skip);
      if (skip) hidden++;
    }
    return skip || hidden ? mask(raw) : tag;
  });
  lastXml = txt;
  return activeXml = out;
}
function attrTokens(txt,k) {
  const name=new RegExp('\\sname\\s*=\\s*"'+rxEsc(k)+'"','i');
  const hits=[];
  for(const tag of xmlGraphics(txt).matchAll(/<Attr\b[^<>]*>/gi)) {
    if (!name.test(tag[0])) continue;
    const values=[...tag[0].matchAll(/(\svalue\s*=\s*")([^"]*)"/gi)];
    if (values.length!==1) return [null,null];
    const v=values[0];
    hits.push({i:tag.index+v.index+v[1].length,v:v[2]});
  }
  return hits;
}
const FMT = {
  attr: {
    get: (txt, k) => { const a=attrTokens(txt,k); return a.length===1 ? a[0].v : null; },
    set: (txt, k, v) => {
      const a=attrTokens(txt,k);
      if (a.length>1) return null;
      if (a.length===1) return txt.slice(0,a[0].i)+v+txt.slice(a[0].i+a[0].v.length);
      // (no estaba: una línea nueva antes del cierre, con la sangría y el salto de línea del archivo)
      const eol = /\r\n/.test(txt) ? '\r\n' : '\n', ind = (txt.match(/\n([ \t]*)<Attr\s/i) || [])[1] || '\t';
      const i = txt.search(/<\/Attributes>/i); if (i < 0) return null;
      return txt.slice(0, i) + ind.replace(/^\n/, '') + '<Attr name="' + k + '" value="' + v + '" />' + eol + txt.slice(i);
    },
    del: (txt, k) => txt.replace(new RegExp('[ \\t]*<Attr\\s+name="' + k + '"\\s+value="[^"]*"\\s*/>\\r?\\n?', 'i'), ''),
  },
  // «ini»: los .ini de Unreal Engine (GameUserSettings.ini), «Clave=valor» en una línea. Solo se cambia una clave que ya está (no se añaden:
  // en estos el nombre y el formato de la clave salen del propio archivo del juego). Un .ini en UTF-16 no casa y no se toca
  ini: {
    get: (txt,k) => FMT.auto.get(txt,'ini|' + k),
    set: (txt,k,v) => FMT.auto.set(txt,'ini|' + k,v),
    del: txt => txt,
  },
};
// «reg»: valores REG_DWORD de una clave del registro (Unity guarda ahí sus ajustes: HKCU\Software\<empresa>\<juego>). El «archivo» es la
// clave; su texto, «nombre=valor» por línea (lo que se lee con reg query). Solo se cambian valores que ya están
// (12-12-2026: y REG_SZ, con las claves «reg|nombre» de lib/cfgfind.js -los juegos que guardan ahí lo suyo-: el tipo de cada valor se conserva)
const regName = k => String(k).replace(/^reg\|/, '');
const regRx = k => new RegExp('^' + regName(k).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '=(.*)$', 'mi');
FMT.reg = {
  get: (txt, k) => { const m = txt.match(regRx(k)); return m ? m[1].trim() : null; },
  set: (txt, k, v) => regRx(k).test(txt) ? txt.replace(regRx(k), x => x.slice(0, x.indexOf('=') + 1) + v) : null,
  del: txt => txt,
};
const regQuery = key => new Promise(res => execFile('reg', ['query', key], { windowsHide: true, timeout: 10000 }, (e, out) => {
  if (e) return res(null);
  const l = [];
  for (const m of String(out || '').matchAll(/^\s{2,}(.+?)\s{2,}REG_DWORD\s{2,}0x([0-9a-f]+)\s*$/gmi)) { l.push(m[1] + '=' + parseInt(m[2], 16)); regType.set(key + '|' + m[1].toLowerCase(), 'REG_DWORD'); }
  for (const m of String(out || '').matchAll(/^\s{2,}(.+?)\s{2,}REG_SZ\s{2,}([^\r\n]*?)\s*$/gmi)) { l.push(m[1] + '=' + m[2]); regType.set(key + '|' + m[1].toLowerCase(), 'REG_SZ'); }
  res(l.join('\n'));
}));
const regType = new Map();
const regSet = (key, k, v) => { const n = regName(k), ty = regType.get(key + '|' + n.toLowerCase()) || 'REG_DWORD'; return new Promise(res => execFile('reg', ['add', key, '/v', n, '/t', ty, '/d', ty === 'REG_DWORD' ? String(v >>> 0) : String(v), '/f'], { windowsHide: true, timeout: 10000 }, e => res(!e))); };
// (BOM: la marca del principio -UTF-8 leído como latin1 o UTF-16-. En un archivo sin secciones, la primera clave va justo detrás y no casaba)
const BOM = '(?:\\uFEFF|\\xEF\\xBB\\xBF)?';
// «pa»: los de Crimson Desert (Pearl Abyss): <OptionX Name="_clave" _value="valor" /> o _select="valor". Sin ninguno de los dos, la clave está
// con su valor de serie: se lee como '' y, al ponerle uno, se le añade _value (y al dejarlo como estaba, se le quita). Solo claves que ya están
// en el archivo, y una sola vez
const PA_LEVEL = /^(?:Low|Medium|High|Ultra|Cinematic|Maximum|Custom|Default)$/;
const PA_PRESET = /(\s_selectPreset\s*=\s*["'])([^"']*)(["'])/;
const PA_TEMPLATE = /(\sTemplate\s*=\s*["'])(\/OS_M_Windows::(?:Low|Medium|High|Ultra|Cinematic|Maximum|Custom|Default)\.engineoptiongraphics)(["'])/;
const PA_V = /(\s_(?:value|select)\s*=\s*["'])([^"']*)(["'])/;
function paTag(txt,k) {
  const pattern = k === '_selectPreset' ? /<EngineOptionSave\b[^<>]*>/g :
    new RegExp('<[\\w:.-]+\\s(?:[^<>]*\\s)?Name\\s*=\\s*["\']' + rxEsc(k) + '["\'][^<>]*>', 'g');
  const xml = txt.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>/g, m=>' '.repeat(m.length));
  const l = [...xml.matchAll(pattern)];
  return l.length === 1 ? {i:l[0].index,t:l[0][0]} : null;
}
function paScaleOptions(txt) {
  const e = paTag(txt,'_upscaleModeSelect'), choices = {};
  if (!e || !/^<OptionStringVector\b/.test(e.t) || /\/>$/.test(e.t)) return choices;
  const start = e.i + e.t.length, end = txt.indexOf('</OptionStringVector>',start);
  if (end < 0 || end-start > 8192) return choices;
  const list = txt.slice(start,end).replace(/<!--[\s\S]*?-->/g,'');
  if (/<OptionStringVector\b/.test(list)) return choices;
  for (const [,value] of list.matchAll(/<OptionStringElement\b[^<>]*\s_value\s*=\s*["']([^"'<>]{1,60})["'][^<>]*>/g)) {
    const kind = upFam(value);
    if (kind && kind !== 'off') choices[kind] ||= value;
  }
  return choices;
}
function paLevel(base) {
  const preset = base('_selectPreset');
  if (PA_LEVEL.test(preset) && !['Custom','Default'].includes(preset)) return preset;
  return String(base('_graphicsOption')).match(/::(\w+)\.engineoptiongraphics$/)?.[1];
}
// Pearl Abyss omite las opciones heredadas. Sólo se crean estas etiquetas
// en su sección original, si el esquema y el contenedor son inequívocos.
const PA_ENGINE = /(\sTemplate\s*=\s*["'])(\/OS_M_Windows::(?:Low|Medium|High|Ultra|Cinematic|Maximum|Default)\.engineoption)(["'])/;
const PA_DEFAULTS = {
  _graphicsOption: ['','EngineOptionGraphics',['Low','Medium','High','Ultra','Cinematic','Maximum'].map(x=>'/OS_M_Windows::'+x+'.engineoptiongraphics')],
  _upscaleModeSelect: ['Resolution','OptionStringVector', ['AMD FSR Upscaling 3.1','AMD FSR Upscaling 4.1','NVIDIA DLSS 4.0']],
  _upscaleResolution: ['Resolution','EnumSelectResolutionScale',['67%','59%','50%','33%']],
  _enableFrameGeneration: ['Video','OptionBool',['True','False']],
  _frameGenerationModeSelect: ['Video','OptionStringVector',['AMD FSR Frame Generation','NVIDIA DLSS Frame Generation','Intel XeSS Frame Generation']]
};
function paSlot(txt,k) {
  if (!Object.hasOwn(PA_DEFAULTS,k) || !/<EngineOptionSave\b[^>]*\bReflectObjectXMLDataVersion=["']9["']/.test(txt) ||
      !/<\/EngineOptionSave>\s*$/.test(txt) || /<!DOCTYPE|<!\[CDATA\[/.test(txt) ||
      new RegExp('\\bName\\s*=\\s*["\']'+k+'["\']').test(txt)) return null;
  const [section] = PA_DEFAULTS[k], tag = 'EngineOption'+section;
  const e = paTag(txt,section ? '_'+section.toLowerCase()+'Option' : '_option');
  if (!e || !e.t.startsWith('<'+tag+' ') || e.t.endsWith('/>')) return null;
  if (!section) {
    const r = paTag(txt,'_resolutionOption'), close = '</EngineOptionResolution>';
    if (!r || r.i <= e.i || !PA_ENGINE.test(e.t) || !/_check__graphicsOption="True"/.test(e.t)) return null;
    const end = txt.indexOf(close,r.i);
    if (end < 0 || end !== txt.lastIndexOf(close) || end >= txt.indexOf('</EngineOption>',e.i)) return null;
    const pad = txt.slice(0,r.i).match(/\r?\n[ \t]*$/)?.[0] || '';
    return {at:end+close.length,pad,sep:''};
  }
  const end = txt.indexOf('</'+tag+'>',e.i);
  if (end < 0 || txt.lastIndexOf('</'+tag+'>') !== end || /<EngineOption\w*\b/.test(txt.slice(e.i+e.t.length,end))) return null;
  const indent = txt.slice(0,end).match(/(?:\r?\n)([ \t]*)$/);
  return {at:end, sep:indent ? indent[0] : '', pad:indent ? (indent[1].includes('\t') ? '\t' : '  ') : ''};
}
function paInsert(txt,k,v) {
  const slot = paSlot(txt,k);
  if (!slot || !PA_DEFAULTS[k][2].includes(v)) return null;
  const tag = PA_DEFAULTS[k][1], attr = k === '_graphicsOption' ? 'Template' : tag.startsWith('Enum') ? '_select' : '_value';
  return txt.slice(0,slot.at)+slot.pad+'<'+tag+' Name="'+k+'" '+attr+'="'+v+'"/>'+slot.sep+txt.slice(slot.at);
}
function paDelete(txt,k) {
  const e = paTag(txt,k);
  if (!e || !Object.hasOwn(PA_DEFAULTS,k)) return null;
  const [,tag] = PA_DEFAULTS[k];
  if (k === '_graphicsOption') {
    if (!PA_DEFAULTS[k][2].some(v=>e.t === '<EngineOptionGraphics Name="_graphicsOption" Template="'+v+'"/>')) return null;
    return txt.slice(0,e.i).replace(/\r?\n[ \t]*$/,'')+txt.slice(e.i+e.t.length);
  }
  // Si el juego ha añadido información a la etiqueta, conservarla.
  if (!new RegExp('^<'+tag+'\\s+Name="'+k+'"\\s+_(?:select|value)="[^"]*"\\s*/>$').test(e.t)) return null;
  const a = txt.slice(0,e.i), b = txt.slice(e.i+e.t.length);
  return /(?:^|\n)[ \t]*$/.test(a) && /^[ \t]*\r?\n/.test(b)
    ? a.replace(/[ \t]*$/,'')+b.replace(/^[ \t]*\r?\n/,'') : a+b;
}
FMT.pa = {
  get: (txt,k) => {
    const e = paTag(txt,k);
    if (!e) return null;
    if (k === '_option') return e.t.match(PA_ENGINE)?.[2] || null;
    if (k === '_graphicsOption') return e.t.match(PA_TEMPLATE)?.[2] || null;
    if (k === '_selectPreset') {
      const v = e.t.match(PA_PRESET)?.[2];
      return PA_LEVEL.test(v) ? v : null;
    }
    return e.t.match(PA_V)?.[2] ?? '';
  },
  set: (txt,k,v) => {
    const e = paTag(txt,k);
    if (!e) return paInsert(txt,k,v);
    if (/["'<>&]/.test(v)) return null;
    let t;
    if (k === '_option') {
      if (!PA_ENGINE.test(e.t) || !PA_ENGINE.test(' Template="'+v+'"')) return null;
      t = e.t.replace(PA_ENGINE,(_,a,b,c)=>a+v+c);
    } else if (k === '_graphicsOption' || k === '_selectPreset') {
      const template = k === '_graphicsOption', pattern = template ? PA_TEMPLATE : PA_PRESET;
      if (!pattern.test(e.t) || !(template ? pattern.test(' Template="' + v + '"') : PA_LEVEL.test(v))) return null;
      t = e.t.replace(pattern,(_,a,b,c)=>a+v+c);
    } else if (PA_V.test(e.t)) {
      t = v === '' ? e.t.replace(/\s_(?:value|select)\s*=\s*["'][^"']*["']/,'') : e.t.replace(PA_V, (_,a,b,c)=>a+v+c);
    } else {
      const attr = /^<EnumSelect/.test(e.t) ? '_select' : '_value';
      t = v === '' ? e.t : e.t.replace(/(\sName\s*=\s*["'][^"']*["'])/, a=>a+' '+attr+'="'+v+'"');
    }
    return txt.slice(0,e.i) + t + txt.slice(e.i+e.t.length);
  },
  del: paDelete,
};
// «auto»: los ajustes de un juego que no está en la tabla, encontrados por lib/cfgfind.js (12-12-2026, el usuario: «¿pero no puedes saber
// dónde están los ajustes en todos los juegos?»; «sigues sin cambiar los ajustes de los juegos»). Cada clave lleva delante su sintaxis,
// «sintaxis|nombre»:
//   ini   Clave=valor (también «Clave = "valor"»)          cfg   seta clave "valor" / clave "valor" (Quake, Source…)
//   json  "clave": valor                                    jnv   { "name": "Clave", "value": valor } (Cyberpunk 2077)
//   xnv   <x name="Clave" value="valor" />                  xat   <x Clave="valor" />            xel   <Clave>valor</Clave>
//   xev   <Clave value="valor" /> (GTA V y muchos otros)
// Solo vale una clave que está UNA vez en el archivo (con dos no se sabe cuál lee el juego: ni se lee ni se toca). Se cambia solo el valor,
// dentro de sus comillas si las tiene; nunca se añade ni se quita ninguna. (jnv: si el objeto lleva «index» -una lista que el juego lee por
// su posición-, solo si trae también la lista -«values»- y cuadran: se cambian los dos -12-12-2026: en Cyberpunk 2077 va así toda su calidad, y no se
// tocaba ninguna-. Sin la lista, ni se lee: cambiar solo «value» lo dejaría a medias)
const rxEsc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const JTOK = '("(?:[^"\\\\\\r\\n]|\\\\.)*"|-?\\d+(?:\\.\\d+)?(?:[eE][-+]?\\d+)?|true|false)';
// (dónde está el valor de la clave k en txt: [{ i: dónde empieza, v: el valor sin comillas }], una por cada vez que sale)
// Opciones declaradas por el propio juego. Conservar su grafía y, si
// también guarda el índice, cambiar ambos dentro de la misma escritura.
function enumToken(obj, at, token) {
  const invalid = {i:-1,v:null};
  // Índice sin etiqueta solo si se llama currentIndex y lleva su tabla.
  // «index» a secas también puede ser el orden del menú.
  const values = [...obj.matchAll(/"(?:values|options|choices|allowedValues)"\s*:\s*(\[[^\[\]]*\])/gi)];
  let opts;
  if (values.length) {
    if (values.length !== 1) return invalid;
    let list;
    try { list = JSON.parse(values[0][1]); } catch { return invalid; }
    if (list.length < 2 || !(list.every(x => typeof x === 'string' && !/["\\\r\n]/.test(x)) ||
        list.every(Number.isSafeInteger))) return invalid;
    if (token && typeof list[0] === 'string' && obj[token.i - at - 1] !== '"') return invalid;
    opts = list.map(String);
    if (new Set(opts).size !== opts.length || token && !opts.includes(token.v)) return invalid;
    if (token) token.opts = opts;
  }
  if (/"(?:index|currentIndex)"\s*:/i.test(obj)) {
    const ix = [...obj.matchAll(/("(?:index|currentIndex)"\s*:\s*)(\d+)(?=\s*[,}])/gi)];
    if (ix.length !== 1 || !opts || !opts[+ix[0][2]] || [...obj.matchAll(/"(?:index|currentIndex)"\s*:/gi)].length !== 1) return invalid;
    const pos = {i:at + ix[0].index + ix[0][1].length,v:ix[0][2]};
    if (!token) {
      if (!/^"currentIndex"/i.test(ix[0][1]) || /"(?:value|currentValue)"\s*:/i.test(obj)) return invalid;
      return {i:pos.i,v:opts[+pos.v],opts,indexLength:pos.v.length};
    }
    if (opts[+pos.v] !== token.v) return invalid;
    token.ix = pos;
  }
  return token || invalid;
}

// Ocultar las secciones de menús, audio, etc. sin cambiar la posición de
// ningún carácter. La escritura y la detección deben ver los mismos campos.
let lastIni, activeIni, lastJson, activeJson;
function iniGraphics(txt) {
  if (txt === lastIni) return activeIni;
  let hidden = false;
  const result = txt.replace(/^[^\r\n]+/gm,line=>{
    const sec = line.match(/^\s*\[([^\]\r\n]{1,200})\]\s*(?:[;#].*)?$/);
    if (sec) hidden = !graphicsSection(sec[1]);
    return hidden ? ' '.repeat(line.length) : line;
  });
  lastIni = txt;
  return activeIni = result;
}
function jsonGraphics(txt) {
  if (txt === lastJson) return activeJson;
  // JSON, JSONC y escalares simples de JSON5. No se serializa de nuevo el
  // documento, que puede contener comentarios, codificación local o BOM.
  const tokens = /"(?:[^"\\\r\n]|\\.)*"|'(?:[^'\\\r\n]|\\.)*'|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|[a-zA-Z_$][\w$.-]*|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|[^\s]/g;
  const fields = new Map(), chunks = [];
  let depth = 0, hidden = -1, start = 0, end = 0, key = null, prev = '', name = '';
  const mask = (i,j) => { chunks.push(txt.slice(end,i),' '.repeat(j-i)); end = j; };
  for (const m of txt.matchAll(tokens)) {
    const t = m[0], i = m.index, quote = t[0] === '"' || t[0] === "'";
    if (t.startsWith('//') || t.startsWith('/*')) {
      if (hidden < 0) mask(i,i+t.length);
      continue;
    }
    if (t === '{' || t === '[') {
      if (hidden < 0 && key && !graphicsSection(key)) { hidden = depth; start = i; }
      depth++;
    } else if (t === '}' || t === ']') {
      depth--;
      if (depth === hidden && hidden >= 0) { mask(start,i+1); hidden = -1; }
    } else if (t === ':') {
      key = name; prev = t; continue;
    } else if (hidden < 0 && key && prev === ':' && key.length <= 80 && !key.includes('|') &&
        (quote && !t.includes('\\') && t.length <= 202 || /^(?:true|false|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)$/.test(t))) {
      if (!fields.has(key)) fields.set(key,[]);
      fields.get(key).push({i:i+Number(quote),v:quote ? t.slice(1,-1) : t});
    }
    name = quote ? t.slice(1,-1) : /^[a-zA-Z_$]/.test(t) ? t : '';
    key = null;
    prev = t;
  }
  if (hidden >= 0) mask(start,txt.length);
  chunks.push(txt.slice(end));
  lastJson = txt;
  return activeJson = {text:chunks.join(''),fields};
}
// Lectura y escritura comparten el mismo rango de bytes. Algunos juegos
// ponen comillas en la clave, otros solo en el valor o en ambos.
function assignment(line, plain=false) {
  const head = /^(?:\uFEFF|\xEF\xBB\xBF)?[ \t]*(?:(seta|sets|setu|set)[ \t]+)?(["']?)([A-Za-z_][\w.\-:[\]]{0,79})\2([ \t]*=[ \t]*|[ \t]+)/i.exec(line);
  if (!head) return null;
  const syn=head[4].includes('=')?'ini':'cfg';
  const rest=line.slice(head[0].length);
  const quoted=rest[0]==='"'||rest[0]==="'";
  if(syn==='cfg' && !head[1] && !quoted && !plain && !/^GstRender\./i.test(head[3])) return null;
  let v,comment;
  if (quoted) {
    const end=rest.indexOf(rest[0],1);
    if(end<0) return null;
    v=rest.slice(1,end);
    comment=rest.slice(end+1).trimStart();
    if(comment && !/^(?:;|#|\/\/)/.test(comment)) return null;
  } else {
    const end=rest.search(/;|#|\/\//);
    v=(end<0?rest:rest.slice(0,end)).trimEnd();
    if (/["']/.test(v) || (syn==='cfg' && !head[1] && !/^[-\w.:]{1,60}$/.test(v))) return null;
    comment=end<0?'':rest.slice(end);
  }
  const opts=syn==='ini' && comment?.match(/\b(?:values?|options?|choices|levels)[ \t]*[:=][ \t]*(.+)/i)?.[1].split(/[,|/]/).map(y=>y.trim()).filter(Boolean);
  const name=syn==='cfg' && !head[1] && head[2]==='"' ? '"'+head[3]+'"' : head[3];
  return {syn,name,i:head[0].length+Number(quoted),v,...(opts?.length>1 && opts.includes(v)?{opts}:{})};
}
let indexedText, indexedFields;
function iniFields(raw) {
  if(raw===indexedText) return indexedFields;
  const map=new Map();
  for(const m of iniGraphics(raw).matchAll(/[^\r\n]+/g)) {
    const x=assignment(m[0],true);
    if (!x) continue;
    const k=x.syn+'|'+x.name.replace(/^["']|["']$/g,'').toLowerCase();
    if(!map.has(k)) map.set(k,[]);
    const a=map.get(k);
    if(a.length<2) a.push({i:m.index+x.i,v:x.v,...(x.opts?{opts:x.opts}:{})});
  }
  indexedText=raw;
  return indexedFields=map;
}
function autoFind(txt, k) {
  const s = String(k), bar = s.indexOf('|'); if (bar < 1 || bar === s.length - 1) return [];
  const syn = s.slice(0, bar), name = s.slice(bar + 1), n = rxEsc(name), out = [];
  // (un valor de JSON: con comillas, lo de dentro; si no, el número o true / false tal cual)
  const tok = (r, at) => r[0] === '"' ? { i: at + 1, v: r.slice(1, -1) } : { i: at, v: r };
  if (syn === 'json') return jsonGraphics(txt).fields.get(name) || [];
  if (syn.startsWith('x')) txt = xmlGraphics(txt);
  if (syn === 'jnv' || syn === 'jobj') txt = jsonGraphics(txt).text;
  if (syn === 'ini' || syn === 'cfg') {
    return iniFields(txt).get(syn+'|'+name.replace(/^["']|["']$/g,'').toLowerCase()) || [];
  } else if (syn === 'lua') {
    // (13-12-2026: Lua -«ShadowQuality = 3,», «["Quality"] = "High",»-: el valor, sin la coma ni el comentario de detrás, que se quedan)
    for (const m of txt.matchAll(new RegExp('^(' + BOM + '[ \\t]*(?:\\[[ \\t]*"?)?' + n + '(?:"?[ \\t]*\\])?[ \\t]*=[ \\t]*"?)([^",{}\\r\\n]*?)"?[ \\t]*,?[ \\t]*(?:--[^\\r\\n]*)?$', 'gm'))) out.push({ i: m.index + m[1].length, v: m[2] });
  } else if (syn === 'yml') {
    // (13-12-2026: «clave: valor» -YAML y parecidos-: solo un valor simple en su línea)
    for (const m of txt.matchAll(new RegExp('^(' + BOM + '[ \\t]*["\']?' + n + '["\']?[ \\t]*:[ \\t]*["\']?)([-\\w.%]{1,60})["\']?,?[ \\t]*$', 'gm'))) out.push({ i: m.index + m[1].length, v: m[2] });
  } else if (syn === 'xtext') {
    const re = new RegExp('(<(entry|option|setting|property)\\s[^<>]*?\\b(?:name|key|id)\\s*=\\s*"' + n + '"[^<>]*>\\s*)([^<>]{1,80}?)\\s*</\\2>', 'gi');
    for (const m of txt.matchAll(re)) out.push({i:m.index+m[1].length,v:m[3]});
  } else if (syn === 'xsetting') {
    const re = new RegExp('(<setting\\s[^<>]*?\\bname\\s*=\\s*"' + n + '"[^<>]*>\\s*<value>\\s*)([^<>]{1,80}?)\\s*</value>\\s*</setting>', 'gi');
    for (const m of txt.matchAll(re)) out.push({i:m.index+m[1].length,v:m[2]});
  } else if (syn === 'jobj') {
    const re = new RegExp('("' + n + '"\\s*:\\s*\\{)([^{}]{1,2048})\\}', 'g');
    for (const m of txt.matchAll(re)) {
      const vs = [...m[2].matchAll(new RegExp('("(?:value|currentValue)"\\s*:\\s*)' + JTOK, 'gi'))];
      if (vs.length > 1 || /"(?:name|key|id)"\s*:/i.test(m[2])) return [];
      out.push(enumToken(m[0],m.index,vs.length && tok(vs[0][2],m.index+m[1].length+vs[0].index+vs[0][1].length)));
    }
  } else if (syn === 'jnv') {
    for (const m of txt.matchAll(new RegExp('"(?:name|key|id)"\\s*:\\s*"' + n + '"', 'gi'))) {
      // (el objeto que la rodea, sin otros dentro)
      const a = txt.lastIndexOf('{', m.index), b = txt.indexOf('}', m.index);
      if (a < 0 || b < 0 || txt.slice(a + 1, m.index).includes('}') || txt.slice(m.index, b).includes('{')) { out.push({ i: -1, v: null }); continue; }
      const obj = txt.slice(a, b + 1), vs = [...obj.matchAll(new RegExp('("(?:value|currentValue)"\\s*:\\s*)' + JTOK, 'gi'))];
      if ([...obj.matchAll(/"(?:name|key|id)"\s*:\s*"/gi)].length !== 1) return [];
      if (vs.length > 1) { out.push({ i: -1, v: null }); continue; }
      const t = vs.length && tok(vs[0][2], a + vs[0].index + vs[0][1].length);
      out.push(enumToken(obj,a,t));
    }
  } else if (syn === 'xnv' || syn === 'xat') {
    for (const m of txt.matchAll(/<[\w:.-]+\s[^<>]*>/g)) {
      const tag = m[0];
      if (syn === 'xnv') {
        if (!new RegExp('\\s(?:name|key|id)\\s*=\\s*"' + n + '"', 'i').test(tag)) continue;
        const v = tag.match(/(\s_?(?:value|val|select)\s*=\s*")([^"]*)"/i);   // (_value / _select: Pearl Abyss)
        out.push(v ? { i: m.index + v.index + v[1].length, v: v[2] } : { i: -1, v: null });
      } else {
        for (const v of tag.matchAll(new RegExp('(\\s' + n + '\\s*=\\s*")([^"]*)"', 'g'))) out.push({ i: m.index + v.index + v[1].length, v: v[2] });
      }
    }
  } else if (syn === 'xev') {
    for (const m of txt.matchAll(new RegExp('<' + n + '\\s[^<>]*>', 'g'))) {
      if (/\s(?:name|key|id)\s*=/i.test(m[0])) continue;   // (esos son xnv)
      const v = m[0].match(/(\s(?:value|val)\s*=\s*")([^"]*)"/i);
      if (v) out.push({ i: m.index + v.index + v[1].length, v: v[2] });
    }
  } else if (syn === 'xel') {
    for (const m of txt.matchAll(new RegExp('(<' + n + '(?:\\s[^<>]*)?>)([^<]*)</' + n + '\\s*>', 'g'))) out.push({ i: m.index + m[1].length, v: m[2] });
  }
  return out;
}
// «cvar|nombre»: una variable de consola de Unreal Engine en la sección [SystemSettings] de su Engine.ini. Es la única clave que Playnido añade si
// no estaba (y quita al dejarlo como estaba): lo documenta Epic -las variables de esa sección se leen al arrancar y mandan sobre las de la
// calidad (ECVF_SetBySystemSettingsIni por encima de ECVF_SetByScalability y SetByGameSetting)-. Solo cuando el juego no hace caso de lo suyo
// (cvOf): v null la quita
const cvSec = txt => { const m = /^(?:\uFEFF|\xEF\xBB\xBF)?[ \t]*\[SystemSettings\][ \t]*(?:\r?\n|$)/mi.exec(txt); if (!m) return null; const a = m.index + m[0].length, r = /^[ \t]*\[[^\]\r\n]+\][ \t]*$/m.exec(txt.slice(a)); return { h: m.index, a, b: r ? a + r.index : txt.length }; };
const cvRx = k => new RegExp('^([ \\t]*' + rxEsc(String(k).replace(/^cvar\|/, '')) + '[ \\t]*=[ \\t]*)([^\\r\\n]*?)[ \\t]*(\\r?\\n|$)', 'mi');
FMT.cvar = {
  get: (txt, k) => { const s = cvSec(txt), m = s && txt.slice(s.a, s.b).match(cvRx(k)); return m ? m[2] : null; },
  set: (txt, k, v) => {
    if (v == null) return FMT.cvar.del(txt, k);
    const s = cvSec(txt), eol = /\r\n/.test(txt) || !/\n/.test(txt) ? '\r\n' : '\n', nm = String(k).replace(/^cvar\|/, '');
    if (!s) return txt + (txt && !/\n$/.test(txt) ? eol : '') + (txt ? eol : '') + '[SystemSettings]' + eol + nm + '=' + v + eol;
    const body = txt.slice(s.a, s.b);
    if (cvRx(k).test(body)) return txt.slice(0, s.a) + body.replace(cvRx(k), (x, a, b, c) => a + v + c) + txt.slice(s.b);
    return txt.slice(0, s.a) + (s.a === txt.length && !/\n$/.test(txt) ? eol : '') + nm + '=' + v + eol + txt.slice(s.a);
  },
  del: (txt, k) => {
    const s = cvSec(txt); if (!s) return txt;
    const body = txt.slice(s.a, s.b).replace(cvRx(k), '');
    // (la sección que se queda vacía, fuera también)
    return body.trim() ? txt.slice(0, s.a) + body + txt.slice(s.b) : txt.slice(0, s.h).replace(/(\r?\n)\r?\n$/, '$1') + txt.slice(s.b);
  },
};
FMT.auto = {
  get: (txt, k) => { const l = autoFind(txt, k); return l.length === 1 && l[0].i >= 0 ? l[0].v : null; },
  set: (txt, k, v) => { const l = autoFind(txt, k); if (l.length !== 1 || l[0].i < 0) return null; const { i, v: old, ix, opts, indexLength } = l[0];
    const put = (t, at, n, x) => t.slice(0, at) + x + t.slice(at + n);
    if (opts && !opts.includes(v)) return null;
    if (indexLength) return put(txt, i, indexLength, opts.indexOf(v));
    if (!ix) return put(txt, i, old.length, v);
    // (valor y posición en la lista, los dos: primero el que va después, para que el otro no se mueva)
    const n = opts.indexOf(v); if (n < 0) return null;
    return ix.i > i ? put(put(txt, ix.i, ix.v.length, String(n)), i, old.length, v) : put(put(txt, i, old.length, v), ix.i, ix.v.length, String(n));
  },
  del: txt => txt,
};
// (la de cada clave: las «sintaxis|nombre» van con «auto» aunque el juego sea de otro formato -las de escalado que se encuentran en el
// GameUserSettings.ini de un juego de Unreal Engine-)
const fmtK = (fmt, k) => { const s = String(k); return s.startsWith('cvar|') ? FMT.cvar : s.startsWith('reg|') ? FMT.reg : s.includes('|') ? FMT.auto : FMT[fmt]; };
// (de Unreal Engine: los ajustes de %LOCALAPPDATA%\<proyecto>\Saved\Config\<Windows | WinGDK -Xbox / Game Pass->\<archivo>; si están los dos,
// el último que se ha guardado)
// (algunos juegos los guardan en Documentos\My Games\<proyecto>\Saved\Config\…)
// (12-12-2026: o en la carpeta del propio juego -o.dir, la del proyecto: Deep Rock Galactic, «FSD\Saved\Config\WindowsNoEditor»- o donde los haya encontrado
// lib/cfgfind.js -o.at: Life is Strange 2, en «Dontnod\<cuenta>\LIS2»-: se encontraban y no se usaban)
async function ueCfg(project, file, o = {}) {
  o ||= {};
  const base = o.local || process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const roots = new Set([path.join(base, project)]);
  const id=String(o.game?.id || '').split('!')[0];
  const gdk=o.game?.store==='xbox' || /-wingdk-shipping\.exe$/i.test(o.exe || '');
  const win=!gdk && (/-win64-shipping\.exe$/i.test(o.exe || '') || ['steam','gog','epic'].includes(o.game?.store));
  const pkg = gdk && /^[\w.-]+_[a-z0-9]{13}$/i.test(id) ? path.join(base,'Packages',id) : null;
  if (pkg) for (const dir of ['LocalState',path.join('LocalCache','Local'),path.join('LocalCache','LocalLow'), 'LocalCache'])
    roots.add(path.join(pkg,dir,project));
  for (const d of o.documents || [await docsDir().catch(()=>null), ...moreDocs()]) if (d) {
    roots.add(path.join(d,'My Games',project));
    roots.add(path.join(d,project));
  }
  if(o.dir) roots.add(o.dir);
  const candidates = new Set();
  if(o.at) candidates.add(path.join(path.dirname(o.at),file));
  for(const root of roots) for(const plat of ['Windows','WinGDK','WindowsNoEditor','WindowsClient','Win64'])
    candidates.add(path.join(root,'Saved','Config',plat,file));
  const found = [];
  await Promise.all([...candidates].map(async f=>{
    try {
      const st = await fsp.lstat(f);
      if(!st.isFile() || !st.size || st.size>4194304) return;
      const isGdk=path.basename(path.dirname(f)).toLowerCase()==='wingdk';
      const packaged=pkg && f.toLowerCase().startsWith(pkg.toLowerCase()+path.sep);
      let score=(gdk ? isGdk : win && !isGdk) ? 2 : 0;
      if(packaged) score+=3;
      if (/^gameusersettings\.ini$/i.test(file)) {
        const text=iniGraphics(readTxt(await fsp.readFile(f)).txt);
        if (!/^[ \t]*(?:sg\.\w+|ResolutionSize[XY]|bUseVSync|FrameRateLimit|FullScreenMode|CurrentSelectedUpscaler|(?:Max|Target)FPS|\w*(?:DLSS|FrameGeneration|Upscaler)\w*)[ \t]*=/im.test(text)) {
          if (!/^[ \t]*[\w.]+[ \t]*=[^\r\n]+/m.test(text)) return;
        } else score+=10;
      }
      found.push({f,score,t:st.mtimeMs});
    } catch {}
  }));
  found.sort((a,b)=>b.score-a.score || b.t-a.t || a.f.localeCompare(b.f));
  return found[0]?.f || path.join(base,project,'Saved','Config',gdk?'WinGDK':'Windows',file);
}
// (Documentos: se puede mover a otro disco u OneDrive; como «Partidas guardadas», del registro)
let docsP = null;
function docsDir() {
  if (docsP) return docsP;
  // (en la aplicación, la que da Windows; fuera de ella -las pruebas-, la del registro)
  try { const a = require('electron').app, d = a && a.getPath && a.getPath('documents'); if (d && isDir(d)) return (docsP = Promise.resolve(d)); } catch {}
  return (docsP = shellDir('Personal', [path.join(os.homedir(), 'Documents'), ...oneDrives().flatMap(d => [path.join(d, 'Documentos'), path.join(d, 'Documents')])]));
}
// (los otros sitios donde pueden estar: hay juegos que escriben siempre en la de toda la vida, y otros en la de OneDrive)
function moreDocs() { return [path.join(os.homedir(), 'Documents'), path.join(os.homedir(), 'Saved Games'), ...oneDrives().flatMap(d => [path.join(d, 'Documentos'), path.join(d, 'Documents'), path.join(d, 'Saved Games')])].filter(isDir); }

// ---------- lo de cada motor (Unreal Engine, Unity): vale para cualquier juego hecho con él ----------
// (11-12-2026, el usuario: «tienes que cambiar tú los ajustes de cualquier juego si activo FPS objetivo»; «en Kingdom Come 2 me iba a 40 FPS»)
//  q: la calidad gráfica, por grupos (keys), que FPS objetivo baja por niveles desde la del usuario (qDrop) cuando la gráfica va al máximo y
//     no llega, y devuelve cuando sobra; min: el nivel más bajo. Las texturas no (no dan FPS: solo memoria) ni el suavizado (va con el escalado)
//  vs: el VSync del juego: en NVIDIA se apaga y lo pone el driver (vsOff), como recomienda NVIDIA con la generación de fotogramas (y con el
//      VSync del juego a 120 Hz, si no llega a 60 baja de golpe a 40)
//  lim: el límite de FPS del propio juego: fuera si está por debajo del objetivo (el límite lo pone Playnido). (12-12-2026, el usuario: «si
//       ponemos de FPS objetivo un número, no dejes que el juego pase de ese número»; «siguen sin caparse los FPS… en mi otro PC», con AMD)
//       desde entonces, con o.limT -lib/fpsobjetivo.js, gLim-, el del juego se pone en ese número: el límite de Playnido también dentro del
//       juego (plan B del driver: en AMD / Intel sin limitador, sin el .exe, sin NVAPI…; con generación de fotogramas, la base)
//  fs: la pantalla (also: otras claves que van con ella)
//  res: la escala de resolución del juego (en %): el escalado cuando el juego no trae DLSS, FSR ni XeSS que valgan en esa gráfica (en Unreal
//       Engine 5, con TSR; en el 4, con su TAA). Solo se baja, nunca por encima de la del usuario, y vuelve a la suya cuando no hace falta
//  q.heavy / q.med: (el usuario: «en vez de bajar toda la calidad por igual, bajar primero lo más pesado: sombras, iluminación
//     volumétrica/efectos, vegetación a Medio») lo que más pesa: con el primer nivel, a Medio (med) -o uno menos si ya estaba en Medio o por
//     debajo-; lo demás, desde el segundo; con el tercero, lo pesado uno más por debajo de Medio
//  tex: las texturas: no dan FPS, solo memoria de la gráfica. Se quedan como las tenga el usuario salvo que no quepan (o.texLow -8 GB a 4K,
//     6 GB a 1440p, 4 GB, u 8 GB de RAM o menos: lib/fpsobjetivo.js-): entonces en Alto (high), nunca por debajo; cuando ya caben, las suyas
//  rt: el trazado de rayos: solo interruptores de sí / no que ya están en el archivo del juego (lib/cfgfind.js; nunca se añaden). Apagado
//     cuando no llega (o.rtOff: con la calidad bajada); cuando ya llega, como lo tenía el usuario
// Unreal Engine: GameUserSettings.ini (UGameUserSettings, de serie en todos): sg.* de 0 (bajo), 1 (medio), 2 (alto), 3 (épico) o 4 (cinemático)
const UE_SG = ['sg.ShadowQuality', 'sg.GlobalIlluminationQuality', 'sg.ReflectionQuality', 'sg.EffectsQuality', 'sg.PostProcessQuality', 'sg.FoliageQuality', 'sg.ShadingQuality', 'sg.ViewDistanceQuality'];
const UE_FIELDS = {
  fmt: 'ini', engine: 'ue',
  // (lo pesado: sombras, iluminación global -Lumen en el 5-, efectos -lo volumétrico va ahí- y vegetación)
  q: { keys: UE_SG, min: 0, max: 4, heavy: ['sg.ShadowQuality', 'sg.GlobalIlluminationQuality', 'sg.EffectsQuality', 'sg.FoliageQuality'], med: 1 },
  size: { w:'ResolutionSizeX', h:'ResolutionSizeY', also:[['LastUserConfirmedResolutionSizeX','LastUserConfirmedResolutionSizeY']] },
  tex: { key: 'sg.TextureQuality', high: 2, max: 4 },
  vs: { key: 'bUseVSync', off: 'False', on: ['true', '1'] },
  lim: { key: 'FrameRateLimit', off: '0.000000' },
  fs: { key: 'FullscreenMode', windowed: ['2'], set: '1', also: ['LastConfirmedFullscreenMode', 'PreferredFullscreenMode'] },
  // (sg.ResolutionQuality: el porcentaje de resolución de UGameUserSettings, de 10 a 100)
  res: { key: 'sg.ResolutionQuality', min: 10, max: 100 },
};
const ueOf = (project, o) => Object.assign({ id: 'ue:' + project, title: project, file: () => ueCfg(project, 'GameUserSettings.ini', o) }, UE_FIELDS);
// Unity: HKCU\Software\<empresa>\<juego> (los dos, en <juego>_Data\app.info), UnityGraphicsQuality_h1669003810: el nivel de calidad de Unity
// (0 el más bajo; cuántos hay lo decide cada juego). Muchos juegos tienen además su menú propio: esto solo baja el nivel de Unity
const unityOf = (company, product, nq) => ({ id: 'unity:' + company + '|' + product, title: product, fmt: 'reg', engine: 'unity',
  file: async () => 'HKCU\\Software\\' + company + '\\' + product, q: { keys: ['UnityGraphicsQuality_h1669003810'], min: 0, max: nq > 1 ? nq - 1 : 9 },
  // (12-12-2026) la pantalla: «Screenmanager Fullscreen mode», el enum FullScreenMode de Unity -0 exclusiva, 1 sin bordes, 2 maximizada (macOS), 3
  // en ventana-; como en los demás, solo si estaba en ventana
  fs: { key: 'Screenmanager Fullscreen mode_h3630240806', windowed: ['3'], set: '1' } });
// (los ajustes propios de un juego de Unity -un .json de LocalLow, sus PlayerPrefs en el registro-, encontrados por lib/cfgfind.js: en su misma clave del
// registro, junto al nivel de Unity; en un archivo, ese manda y lo del registro va aparte -second, como el Engine.ini de Unreal-)
function unityMore(d, auto, title) {
  if (!auto || !auto.file || !auto.fields || auto.ue || !Object.keys(auto.fields).length) return d;
  if (auto.kind === 'reg') return String(auto.file).toLowerCase() === ('HKCU\\Software\\' + d.id.slice(6).replace('|', '\\')).toLowerCase() ? autoReg(d, auto.fields) : d;
  return Object.assign(autoOf(auto, title), { second: d });
}
const SAFE = x => /^[^\\/:*?"<>|\r\n]{1,80}$/.test(x) && !/^\.+$/.test(x.trim());
// (13-12-2026) Cuántos niveles de calidad tiene un juego de Unity: los de su QualitySettings, en <juego>_Data\globalgamemanagers (el archivo
// serializado de Unity; sin descomprimir: si va dentro de data.unity3d comprimido, no se sabe). Ahí está la lista m_QualitySettings: su tamaño
// (int32) y, en cada nivel, su nombre (int32 de longitud + el texto, alineado a 4). Solo se da por buena si el primer nombre es uno de los de
// siempre -«Very Low», «Fastest», «Low»…- justo detrás de un tamaño razonable y aparecen también otros nombres de la lista más adelante; si no,
// null (y se usa el máximo de antes, 9, con los valores que el juego ya tenga)
const UQ_NAMES = /^(very ?low|lowest|low|medium|med|high|very ?high|ultra|ultra ?high|epic|fastest|fast|simple|good|beautiful|fantastic|potato|minimal|normal|max(imum)?|performance|balanced|quality|default|mobile|pc|console)$/i;
const uqC = new Map();
function unityLevels(dataDir) {
  const f = path.join(dataDir, 'globalgamemanagers');
  if (uqC.has(f)) return uqC.get(f);
  let n = null;
  try {
    const st = fs.statSync(f); if (st.size > 64 << 20) throw 0;
    const b = fs.readFileSync(f);
    const str = i => { if (i + 4 > b.length) return null; const L = b.readInt32LE(i); if (L < 2 || L > 24 || i + 4 + L > b.length) return null; const t = b.toString('latin1', i + 4, i + 4 + L); return /^[\x20-\x7e]+$/.test(t) ? t : null; };
    for (let i = 4; i < b.length - 8 && n == null; i += 4) {
      const t = str(i); if (!t || !/^(very ?low|lowest|fastest|low|potato|minimal)$/i.test(t)) continue;
      const N = b.readInt32LE(i - 4); if (N < 2 || N > 12) continue;
      // (los demás nombres de la lista, más adelante: como mucho 4 KB por nivel)
      let more = 0;
      for (let j = i + 4 + t.length; j < Math.min(b.length - 8, i + N * 4096); j++) { const u = str(j); if (u && u !== t && UQ_NAMES.test(u)) { more++; j += 3 + u.length; } }
      if (more >= Math.min(2, N - 1) && more <= N * 2) n = N;
    }
  } catch {}
  uqC.set(f, n);
  return n;
}
// Cualquier otro juego: lo encontrado en su archivo de ajustes por lib/cfgfind.js (a = { file, fields }; fpsobjetivo.json › games[key].cfgAuto).
// Sin conocer el juego solo se pone lo inequívoco:
//  vs:  el VSync, si su valor es de sí / no (1 / 0, true / false, on / off…): apagado como en Unreal Engine (o.vsOff), con el mismo estilo
//  lim: su límite de FPS, si es un número de FPS (20-1000; el 0 no se sabe qué es en cada juego): en el de Playnido (o.limT) o, sin él, subido
//       al objetivo si está por debajo. Nunca se quita
//  res: la escala de resolución (fracción con decimales de 0,25 a 2, o porcentaje de 25 a 200): como la de Unreal Engine (div: es fracción)
//  up:  el escalado: interruptores de DLSS / FSR / XeSS (el que toca encendido, los otros apagados) o una clave de texto con su nombre (solo
//       si lo que tiene es de ese vocabulario: TAA, TSR, DLSS, FSR, XeSS, None…). Los números (listas por posición) no se saben: no se tocan
const VS_ON = ['1', 'true', 'on', 'yes', 'enabled', 'enable'];
const VS_OFF = { 1: '0', true: 'false', on: 'off', yes: 'no', enabled: 'disabled', enable: 'disable' };
// (el valor contrario con las mayúsculas del de ahora: True → False, ON → OFF, Enabled → Disabled)
const styleAs = (v, cur) => /[a-z]/.test(cur) ? (cur[0] === cur[0].toUpperCase() ? v[0].toUpperCase() + v.slice(1) : v) : cur.toUpperCase() === cur && /[A-Z]/.test(cur) ? v.toUpperCase() : v;
const boolOff = cur => { const c = String(cur == null ? '' : cur).trim(), o = VS_OFF[c.toLowerCase()]; return o == null ? null : styleAs(o, c); };
const boolOn = cur => { const c = String(cur == null ? '' : cur).trim().toLowerCase(); return VS_ON.includes(c); };
const isBool = cur => cur != null && (boolOn(cur) || Object.values(VS_OFF).includes(String(cur).trim().toLowerCase()));
const boolSet = (cur, on) => { const c = String(cur == null ? '' : cur).trim(); if (boolOn(c) === on) return c; if (!on) return boolOff(c); const e = Object.entries(VS_OFF).find(([, off]) => off === c.toLowerCase()); return e ? styleAs(e[0], c) : null; };
// (de qué familia es un valor de texto del escalado: dlss / fsr / xess, off -sin escalado: TAA, TSR, None…- o null si no es de este vocabulario)
// En los INI de Unreal el nombre puede llevar el tipo de la enumeración.
const upParts = v => {
  const x = String(v ?? '').trim();
  const m = x.match(/^([A-Za-z][\w.]{0,64}::|(?:e?(?:dlss|fsr|xess)\d*(?:mode|quality|preset)?|upscaler|upscaling)_)([A-Za-z][\w -]*)$/i);
  return m ? [m[1],m[2]] : ['',x];
};
function upFam(v) {
  const x = upParts(v)[1].toLowerCase().replace(/[^a-z0-9]/g, '');
  if (/^(nvidia)?dlss\d*(?:superresolution|upscaling|sr)?\d*$/.test(x)) return 'dlss';
  if (/^(amd)?(fsr\d*(?:upscaling|superresolution)?|fidelityfx|fidelityfxsr|fidelityfxsuperresolution)\d*$/.test(x)) return 'fsr';
  if (/^(intel)?xess\d*(?:upscaling|superresolution|sr)?\d*$/.test(x)) return 'xess';
  if (/^(taa|taau|tsr|none|off|disabled|native|nativeaa|fxaa|smaa|msaa|temporal|temporalaa|dlaa|nis|default)$/.test(x)) return 'off';
  return null;
}
const UP_NAME = { dlss: 'DLSS', fsr: 'FSR', xess: 'XeSS' };
const upName = (w, cur) => { const n = UP_NAME[w], c = String(cur || ''); return !/[a-z]/.test(c) && /[A-Z]/.test(c) ? n.toUpperCase() : !/[A-Z]/.test(c) && /[a-z]/.test(c) ? n.toLowerCase() : n; };
// (12-12-2026, el usuario: «el launcher tiene que cambiarlos él») el modo del escalado por su nombre: de qué modo es un valor de texto (q, b,
// p, up -Ultra rendimiento-, dlaa) o null si no es de ese vocabulario -los números no se saben: se aprenden (lib/fpsobjetivo.js upLearnEnd)-
function modeFam(v) {
  const x = upParts(v)[1].toLowerCase().replace(/[\s_-]/g, '');
  return /^ultraperf(ormance)?$/.test(x) ? 'up' : /^(max)?perf(ormance)?$/.test(x) ? 'p' : x === 'balanced' ? 'b' : /^(max)?quality$/.test(x) ? 'q' : /^(dlaa|nativeaa|nativeantialiasing)$/.test(x) ? 'dlaa' : /^ultraquality(plus)?$/.test(x) ? 'uq' : null;
}
// (el nombre del modo con el estilo del de ahora: «Performance», «performance», «PERFORMANCE»; con espacio si el de ahora lo lleva -«Ultra Quality»-)
const upOff = v => /^(?:off|none|disabled|disable)$/i.test(upParts(v)[1]);
const upDefault = v => /^(?:auto|automatic|default|native)$/i.test(upParts(v)[1]);
const MODE_NAME = { p: 'Performance', b: 'Balanced', q: 'Quality', up:'UltraPerformance' };
const modeName = (m, cur) => { const n = MODE_NAME[m], c = String(cur || ''); if (!n) return null; return !/[a-z]/.test(c) && /[A-Z]/.test(c) ? n.toUpperCase() : !/[A-Z]/.test(c) && /[a-z]/.test(c) ? n.toLowerCase() : n; };
// (12-12-2026, el usuario: «Sigue sin cambiar los settings de los juegos») la calidad gráfica de un juego que no se conoce. Antes solo se bajaba en los
// de la tabla y en Unreal Engine (sg.*); en los demás, nada, aunque estuviera escrita en su archivo. ents: las claves de lib/cfgfind.js
// (entries). Devuelve { keys, heavy, preset, names } o null:
//  - por su nombre (Low, Medium, High, Ultra…, «HIGH»): el orden se sabe. Solo se escriben Low / Medium / High -los que tienen todos-, con el
//    estilo del archivo y, si el archivo usa otra palabra para ese nivel (Mid, Normal), la suya (names)
//  - con números de 1 a 6, solo si hay 3 o más (ShadowQuality=3, EffectsLevel=2…): más alto, más calidad, como en Unreal, Unity y CryEngine.
//    Nunca por debajo de 1 (el 0 puede ser «apagado»), y si lo medido dice que bajarlos no da más FPS, se devuelven (lib/fpsobjetivo.js qBad)
//  - preset: la calidad general. Por nombre, baja con lo demás; con un número solo si no hay ninguna otra (un «personalizado» suele ser un
//    número más y no se sabe cuál)
// Ni las texturas ni el suavizado (como en los demás), ni lo del escalado
const Q_RANK = { verylow: 0, lowest: 0, minimum: 0, low: 1, medium: 2, med: 2, mid: 2, middle: 2, normal: 2, moderate: 2, high: 3, veryhigh: 4, higher: 4, ultra: 5, epic: 5, extreme: 5, max: 5, maximum: 5, highest: 5, best: 5, insane: 5, ultrahigh: 5, cinematic: 6, psycho: 6, original: 2, ultraplus: 6 };   // (original: lo de la consola, entre Bajo y Alto -God of War-)
const qRank0 = v => { const r = Q_RANK[v.toLowerCase().replace(/[^a-z]/g, '')]; return r == null || /\d/.test(v) ? null : r; };
// (con el nombre de su lista delante -12-12-2026: «kSettingLevel_High», Red Dead Redemption 2; «EQuality::High»-: cuenta lo de después. [lo de delante, el nombre])
const qCut = v => {
  const s = String(v == null ? '' : v).trim(); if (qRank0(s) != null) return ['', s];
  for (const m of s.matchAll(/::|[_.]/g)) { const a = s.slice(0, m.index + m[0].length), b = s.slice(a.length); if (/^[A-Za-z][\w:.]*$/.test(a) && /^[A-Za-z]/.test(b) && qRank0(b) != null) return [a, b]; }
  return ['', s];
};
const qRank = v => qRank0(qCut(v)[1]);
const Q_HEAVY = /shadow|globalillum|^gi(quality|level)|lighting|volumetric|atmospher|fog|cloud|effect|fxquality|particle|foliage|vegetation|grass|reflection|^ssr/;
const Q_REST = /gpulevel|postprocess|shading|shade|shader|viewdistance|drawdistance|lod|detail|water|terrain|object|geometry|mesh|crowd|hair|fur|model|occlusion|ssao|hbao|depthoffield|dofquality|bloom|motionblur|tessellation|character|environment|world/;
const Q_PRESET = /^(b|e|m)?(overall|global|general|graphics?|video|rendering|render|visual)?(quality|graphics|detail)(preset|level|settings?|mode)?$|qualitypreset|graphicspreset|qualitysetting$/;
const Q_NOT = new Set(['texture', 'textures', 'antialiasing', 'anti', 'aa', 'dlss', 'fsr', 'xess', 'upscale', 'upscaler', 'upscaling', 'super', 'sharpness', 'sharpening', 'audio', 'sound', 'voice', 'music', 'video', 'movie',
  'stream', 'streaming', 'network', 'net', 'server', 'online', 'mouse', 'input', 'resolution', 'scale', 'percent', 'frame', 'fps', 'photo', 'replay', 'record', 'capture', 'hdr', 'min', 'max', 'auto', 'default', 'last', 'confirmed',
  'benchmark', 'recommended', 'menu', 'ui', 'hud', 'map', 'minimap', 'bias', 'raytracing', 'rt', 'rtx', 'color', 'colour', 'blind', 'enable', 'enabled', 'use', 'is', 'count', 'num', 'version', 'distance_min', 'damage', 'npc', 'difficulty', 'cursor', 'subtitle', 'subtitles', 'font', 'text', 'language']);
const qWords = s => String(s || '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const graphicsSection = s => !/^(?:audio|sound|music|voice|controls?|input|accessibility|network|ui|menus?|main[ _-]?menu|background|inactive|loading|lobby|cinematics?|cutscenes?|debug|editor|benchmark|photo(?:mode)?|replay|capture|streaming|gameplay|defaults?|recommended)(?:[. _-]?(?:settings|options))?$/i.test(String(s || '').trim());
function qFind(txt, ents, o) {
  o = o || {};
  const named = [], num = [], pre = [], names = {}, opts = {}, seen = new Set(['reg|unitygraphicsquality_h1669003810']);
  for (const e of ents || []) {
    if (!e || !e.name || !graphicsSection(e.sec) || (o.sec && !o.sec.test(e.sec || ''))) continue;
    const k = e.syn + '|' + e.name; if (seen.has(k.toLowerCase())) continue; seen.add(k.toLowerCase());
    const val = String(e.val == null ? '' : e.val).trim(), r = qRank(val), n = /^[0-6]$/.test(val) ? +val : null;
    if (r == null && n == null) continue;
    const ws = qWords(e.name.replace(/_h\d{6,}$/, '')), kn = ws.join('');   // (_h123…: la huella de los PlayerPrefs de Unity)
    // (12-12-2026: «ShadowMapQuality» y, con palabras, «CascadedShadowsResolution=High» -Cyberpunk 2077- también son calidad)
    if (ws.some(w => Q_NOT.has(w) && !(w === 'map' && ws.includes('shadow')) && !(w === 'resolution' && r != null && Q_HEAVY.test(kn))) || /antialias|textur/.test(kn)) continue;
    const isPre = Q_PRESET.test(kn), hv = Q_HEAVY.test(kn), rest = Q_REST.test(kn);
    if (!isPre && !hv && !rest) continue;
    // (14-12-2026: y los de CryEngine -sys_spec_Shadows=4, sin «quality» en el nombre- y Source -setting.gpu_level-, cuyo rango se sabe -Q_RANGES-)
    if (n != null && !isPre && !/quality|level|detail|setting|lod$|^sysspec/.test(kn) && !/quality|scalab/i.test(e.sec || '')) continue;
    // (solo las que están una vez)
    if (!o.reg) { const l = autoFind(txt, k); if (l.length !== 1 || l[0].i < 0) continue; if (l[0].opts) opts[k] = l[0].opts; }
    if (r != null && (r === 1 || r === 2 || r === 3) && !names[r]) names[r] = qCut(val)[1];
    (isPre ? pre : r != null ? named : num).push({ k, heavy: hv, named: r != null, sure: /quality|^sysspec|gpulevel/.test(kn) || qRangeMax(k) != null });
  }
  // (14-12-2026, el otro PC: «solo cambia los ajustes en Kingdom Come 2») con números, antes hacían falta 3 claves: un juego con solo «ShadowQuality=3» y
  // «EffectQuality=3» se quedaba sin bajar nada. Con 2 vale si las dos dicen en su nombre que son calidad (o su rango se sabe por el motor)
  const numOk = num.length >= (o.min || 3) || (!o.min && num.length && num.every(x => x.sure));
  const useNamed = named.length >= 2 || (!o.min && named.some(x => x.sure || x.heavy));
  let use = useNamed ? [...named, ...(numOk ? num : [])] : numOk ? [...num, ...named] : [];
  let ps = use.length ? pre.filter(x => x.named) : pre.length === 1 ? pre : [];
  use = use.slice(0, 24); ps = ps.slice(0, 2);
  if (!use.length && !ps.length) return null;
  return { keys: [...use, ...ps].map(x => x.k), heavy: use.filter(x => x.heavy).map(x => x.k), preset: ps.map(x => x.k), names, opts };
}
const qGen = f => ({ gen: true, keys: f.keys || [], heavy: f.heavy || [], preset: f.preset || [], names: f.names || {}, opts: f.opts || {}, min: 1, max: 6 });
// (el nivel que toca en una de esas: n, los niveles que se baja. Lo pesado primero, como en los demás -con nombre, a Medio desde el primero-)
function qGenTo(q, k, bi, named, n) {
  const lo = Math.min(1, bi);
  if (!(n > 0) || bi < 1) return bi;
  if (q.preset.includes(k)) return Math.max(lo, named ? (bi >= 4 ? 4 - n : bi - n) : bi - n);
  const h = q.heavy.includes(k) || !q.heavy.length || (q.activeHeavy === false);
  if (!named) return Math.max(lo, h ? bi - n : bi - (n - 1));
  if (h) return Math.max(lo, Math.min(bi - 1, n >= 3 ? 1 : 2));
  return n > 1 ? Math.max(lo, Math.min(bi - (n - 1), 3)) : bi;
}
const Q_NAME = { 0: 'Low', 1: 'Low', 2: 'Medium', 3: 'High' };
// (14-12-2026, el usuario: «sigue sin cambiar los ajustes de los juegos»; su registro: «GPU 26 %… calidad −2 → −0 (cpu)») cuando lo que frena es el
// procesador -la gráfica lejos del máximo-, bajar la calidad no da FPS y Playnido la dejaba como estaba: no cambiaba nada. Lo que sí descarga al
// procesador: la distancia de dibujado y el detalle de objetos (LOD), la vegetación, los personajes y la gente, la física, las partículas y las
// sombras (sus llamadas de dibujo). o.cpuDrop: esos, tantos niveles por debajo de los del usuario (lib/fpsobjetivo.js learn, cpuQ)
const Q_CPU = /viewdist|drawdist|lod|levelofdetail|objectdetail|objectquality|mesh|geometry|crowd|population|npc|density|physic|simulation|character|vegetation|foliage|grass|particle|shadow|world/;
const qCpu = k => !/texture/i.test(k) && Q_CPU.test(qWords(String(k).split('|').pop().replace(/_h\d{6,}$/, '')).join(''));
const qCpuKeys = d => !d ? [] : [d.q, d.q2].filter(Boolean).flatMap(q => (q.keys || []).filter(k => qCpu(k) && !(q.preset || []).includes(k)));
// (13-12-2026, subir la calidad -qUp- por motor, sin conexión) los niveles en número cuyo máximo se sabe por el motor (PCGamingWiki y los archivos
// de cada uno): Source / Source 2 (video.txt, videoconfig: setting.gpu_level 0-3, cpu y memoria 0-2), CryEngine (sys_spec_* 1-4) y Frostbite
// (PROFSAVE_profile: GstRender.*Quality 0-3). Sin máximo conocido ni lista de valores en el archivo, un número no se sube
const Q_RANGES = [[/^setting\.gpu_level$/i, 3], [/^setting\.(cpu|gpu_mem|mem)_level$/i, 2], [/^sys_spec_(?!full$)/i, 4],
  [/^GstRender\.(Shadow|Effects|Mesh|Terrain|Undergrowth|Lighting|PostProcess|AmbientOcclusion)Quality$/i, 3]];
const qRangeMax = k => { const n = String(k).split('|').pop().trim().replace(/^"|"$/g, ''); const r = Q_RANGES.find(x => x[0].test(n)); return r ? r[1] : null; };
const qGenVal = (q, r, cur, k) => {
  // (si el archivo trae la lista de valores de esa clave, uno de ellos: el de ese nivel, el que haya por debajo o el siguiente por encima que aún baje)
  const l = ((q.opts || {})[k] || []).map(x => [qRank(x), x]).filter(x => x[0] != null).sort((a, b) => a[0] - b[0]), c = qRank(cur);
  if (l.length) { const x = [...l].reverse().find(z => z[0] <= r) || l[0]; return x[0] < c ? x[1] : cur; }
  const [pre, t] = qCut(cur); return pre + qNameAs(q, r, t);
};
const qNameAs = (q, r, cur) => styleAs((q.names && q.names[r]) ? String(q.names[r]).toLowerCase() : Q_NAME[r].toLowerCase(), /[a-z]/.test(String(cur)) && /^[A-Z]/.test(String(cur)) ? 'Aa' : String(cur));
// (los campos de escalado encontrados -{ dlss, fsr, xess: clave de su interruptor; text: la clave de texto }- para el «up» del juego)
function autoUp(u) {
  if (!u) return null;
  const bools = {}; for (const w of ['dlss', 'fsr', 'xess']) if (u[w]) bools[w] = u[w];
  const keys = [u.text, ...Object.values(bools),u.enable].filter(Boolean);
  return (u.text || Object.keys(bools).length || (u.enable && u.mode)) ? { auto: true, enable:u.enable, choices:u.choices, key: keys[0], text: u.text || null, bools, keys } : null;
}
// (12-12-2026) lo demás encontrado por lib/cfgfind.js: upMode, la clave del modo del escalado por nombre (f.up.mode); fgAuto, el interruptor
// de sí / no de la generación de fotogramas del propio juego (f.fg)
function autoMore(d, f) {
  if (f?.options) d.options = f.options;
  if (f?.effects?.length) d.effects = f.effects;
  if (f?.tex && !d.tex) d.tex = {key:f.tex, high:2, max:6, gen:true};
  if (f?.size && !d.size) d.size = f.size;
  if (f?.dynamic) d.dynamic = f.dynamic;
  if (f?.dynamic && f.dynTarget) d.dynTarget = f.dynTarget;
  if (f?.up?.mode) { d.upMode = f.up.mode; d.modeOptions = f.up.modeOptions; d.modeSwitches = f.up.switches; }
  if (f?.fgSelect) d.fgSelect = f.fgSelect;
  if (f && f.fg) d.fgAuto = f.fg;
  if (f && f.ql && (f.ql.keys || []).length) { if (d.q) d.q2 = qGen(f.ql); else d.q = qGen(f.ql); }
  return d;
}
// (las del registro -lib/cfgfind.js, kind 'reg'; las de un juego de Unity van además de su nivel de calidad-)
const vsOf = k => ({ key: k, on: VS_ON, offOf: boolOff });
function autoReg(d, f) {
  if (f.vs) d.vs = vsOf(f.vs);
  if (f.lim) d.lim = { key: f.lim, gen: true, zero:!!f.zeroLimit, on: f.limOn || null };
  if (f.res && f.res.key && !f.res.frac) d.res = { key: f.res.key, min: 25, max: 200, div: 0 };
  const up = autoUp(f.up); if (up) d.up = up;
  if (Array.isArray(f.rt) && f.rt.length) d.rt = { keys: f.rt.slice(0, 6) };
  return autoMore(d, f);
}
function autoOf(a, title) {
  const f = a.fields || {};
  if (a.kind === 'reg') return autoReg({ id: 'autoreg:' + String(a.file), title: title || String(a.file), fmt: 'reg', engine: 'auto', file: async () => a.file }, f);
  const d = { id: 'auto:' + (path.basename(String(a.file)).replace(/[^\w.-]+/g, '_').slice(0, 60) || 'x'), title: title || path.basename(String(a.file)), fmt: 'auto', engine: 'auto', file: async () => a.file };
  if (a.second?.file && a.second.fields) d.second = autoOf({file:a.second.file,fields:a.second.fields},title);
  if (f.vs) d.vs = { key: f.vs, on: VS_ON, offOf: boolOff };
  if (f.lim) d.lim = { key: f.lim, gen: true, zero:!!f.zeroLimit, on: f.limOn || null };
  if (f.res && f.res.key) d.res = { key: f.res.key, min: 25, max: 200, div: f.res.frac ? 100 : 0 };
  const up = autoUp(f.up); if (up) d.up = up;
  if (Array.isArray(f.rt) && f.rt.length) d.rt = { keys: f.rt.slice(0, 6) };
  return autoMore(d, f);
}
// Unreal Engine: su Engine.ini (junto a su GameUserSettings.ini), solo si ya trae -una vez- el trazado de rayos con 1 / 0 (r.RayTracing,
// r.RayTracing.*, r.Lumen.HardwareRayTracing…) o su límite de FPS (t.MaxFPS, en Unreal 0 es «sin límite»). Nunca se añade ninguna clave.
// Es otro «archivo» de ese juego (id «ueeng:<proyecto>»), con su propio apunte (lib/fpsobjetivo.js lo guarda con el del juego, eng)
const ENG_KEY = /^[ \t]*(r\.RayTracing(?:\.[\w.]+)?|r\.Lumen\.HardwareRayTracing(?:\.[\w.]+)?|t\.MaxFPS)[ \t]*=/gmi;
async function engineOf(d, keep) {
  if (d && d.second) return d.second;   // (Unity: su nivel de calidad del registro, además de su archivo)
  if (!d || d.engine !== 'ue' || typeof d.file !== 'function') return null;
  let gus; try { gus = await d.file(); } catch { return null; }
  if (!gus) return null;
  const file = path.join(path.dirname(gus), 'Engine.ini');
  let txt; try { const s = await fsp.stat(file); if (!s.isFile() || s.size > 512 * 1024) return null; txt = readTxt(await fsp.readFile(file)).txt; } catch { return null; }
  if (txt.includes('\0')) return null;
  const names = new Set(), rt = [];
  let lim = null;
  for (const m of txt.matchAll(ENG_KEY)) names.add(m[1]);
  for (const nm of names) {
    const k = 'ini|' + nm, l = autoFind(txt, k);
    if (l.length !== 1 || l[0].i < 0) continue;   // (dos veces -en dos secciones-: no se sabe cuál vale)
    if (/^t\.maxfps$/i.test(nm)) { if (/^\d+(\.\d+)?$/.test(String(l[0].v).trim())) lim = k; }
    else if (isBool(l[0].v)) rt.push(k);
  }
  const cvs = Object.assign({}, d.cv || {}); if (lim) delete cvs.lim;
  // (keep: las que Playnido puso otra vez y ya no hacen falta, para poder quitarlas -lib/fpsobjetivo.js engApply-)
  for (const f of keep || []) if (CV[f]) cvs[f] = cvs[f] || true;
  if (!rt.length && !lim && !Object.keys(cvs).length) return null;
  const proj = String(d.id || '').replace(/^ue:/, '');
  return Object.assign({ id: 'ueeng:' + proj, title: (d.title || proj) + ' (Engine.ini)', fmt: 'auto', engine: 'ue', file: async () => file },
    rt.length ? { rt: { keys: rt.slice(0, 8) } } : {}, lim ? { lim: { key: lim, off: '0' } } : {}, Object.keys(cvs).length ? { cvs, cvKeys: Object.keys(cvs).map(f => 'cvar|' + CV[f]) } : {});
}

// ---------- la tabla de juegos ----------
// up: la clave del escalado del juego y sus valores (nvidia: el que va en NVIDIA RTX -DLSS-; other: el de las demás si estaba apagado;
//     off: los valores de «sin escalado»). fs: la clave de la pantalla y qué valores son «en ventana» (windowed) y cuál se pone (set).
//     fg: la clave de la generación de fotogramas del juego (si la tiene). mode: la del modo del escalado (si se sabe).
async function chooseProfile(files, valid) {
  for (const {file} of files.sort((a,b)=>b.at-a.at)) {
    try {
      const buf = await fsp.readFile(file);
      if (valid.test(readTxt(buf).txt)) return file;
    } catch {}
  }
  return files[0]?.file || null;
}
async function crimsonSettings(root = process.env.LOCALAPPDATA || path.join(os.homedir(),'AppData','Local')) {
  const dir = path.join(root,'Pearl Abyss','CD','save'), name = 'user_engine_option_save.xml';
  // Solo el XML del juego, bien en la raíz o bajo la identidad del jugador.
  const dirs = async p => (await fsp.readdir(p,{withFileTypes:true}).catch(()=>[]))
    .filter(x=>x.isDirectory() && /^(?:\d{1,32}|[a-f0-9]{16,64}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}|steam|xbox|epic|gog|default)$/i.test(x.name))
    .slice(0,64).map(x=>path.join(p,x.name));
  const sub = await dirs(dir);
  const nested = (await Promise.all(sub.filter(x=>/^(?:steam|xbox|epic|gog)$/i.test(path.basename(x))).map(dirs))).flat();
  const files = [];
  for (const folder of [dir,...sub,...nested]) {
    const file = path.join(folder,name), st = await fsp.lstat(file).catch(()=>null);
    if (st?.isFile() && st.size && st.size < 4194304) files.push({file,at:st.mtimeMs});
  }
  for(const entry of files.sort((a,b)=>b.at-a.at)) {
    try {
      const txt=readTxt(await fsp.readFile(entry.file)).txt;
      if (['_graphicsOption','_selectPreset','_upscaleModeSelect','_enableFrameGeneration','_enableVsync','_upscaleResolution', ...byId('cdesert').q.keys]
        .some(k=>FMT.pa.get(txt,k)!=null)) return entry.file;
    } catch {}
  }
  return files[0]?.file || path.join(dir,name);
}
const WITCHER_OPTIONS = /^\s*(?:LimitFPS|VSync|EnableRT|MaxCubeShadowSize|HairWorksLevel|MaxSpotShadowSize|GrassDistanceScale|FoliageDistanceScale|AllowDLSS|AAMode|MaxTextureSize|MaxShadowAtlasSize)\s*=/mi;
async function witcherSettings(roots) {
  const files = [];
  for (const root of new Set(roots || [await docsDir(), ...moreDocs()])) {
    if (!root) continue;
    for (const name of ['dx12user.settings','user.settings']) {
      const file = path.join(root,'The Witcher 3',name);
      const stat = await fsp.stat(file).catch(() => null);
      if (stat?.isFile() && stat.size < 4194304) files.push({file, at:stat.mtimeMs});
    }
  }
  return chooseProfile(files,WITCHER_OPTIONS);
}

function witcherApi(exe) {
  const match = /(?:^|[\\/])x64(_dx12)?[\\/]witcher3\.exe$/i.exec(exe || '');
  return match ? match[1] ? 12 : 11 : null;
}
async function witcherProfiles(g, s, roots) {
  const version = witcherApi(g.launch?.exe) || s.witcherApi || (s.exes || []).map(witcherApi).find(Boolean);
  const candidates = [];
  for (const root of new Set(roots || [await docsDir(),...moreDocs()])) {
    if (!root) continue;
    const valid = {};
    let at = 0;
    for (const api of version ? [version] : [12,11]) {
      const file = path.join(root,'The Witcher 3',api === 12 ? 'dx12user.settings' : 'user.settings');
      try {
        const stat = await fsp.lstat(file);
        if (!stat.isFile() || !stat.size || stat.size > 4194304) continue;
        const text = readTxt(await fsp.readFile(file)).txt;
        if (!WITCHER_OPTIONS.test(iniGraphics(text))) continue;
        valid[api] = file;
        at = Math.max(at,stat.mtimeMs);
      } catch {}
    }
    if (at) candidates.push({at,valid});
  }
  // Puede haber copias antiguas en Documentos local y en el redirigido.
  // Los perfiles de ambas API se emparejan solo dentro de una misma carpeta.
  const valid = candidates.sort((a,b)=>b.at-a.at)[0]?.valid;
  if (version) return {file:valid?.[version] || null,version};
  return valid ? {file:valid[12] || valid[11],second:valid[12] && valid[11]} : {};
}
const GAMES = [
  {
    id:'witcher3', title:'The Witcher 3: Wild Hunt', steam:['292030'],
    exe: /(?:^|[\\/])witcher3\.exe$/i, fmt:'ini', file:witcherSettings,
    lim:{key:'LimitFPS',off:'0'}, vs:{key:'VSync',off:'false',on:['true']},
    q:{keys:['MaxSpotShadowSize','MaxCubeShadowSize','GrassDistanceScale','FoliageDistanceScale','HairWorksLevel','MaxShadowAtlasSize','CascadeShadowDistanceScale0','CascadeShadowDistanceScale1','CascadeShadowDistanceScale2','CascadeShadowDistanceScale3'],
      min:0,max:4, ranges:{MaxShadowAtlasSize:[1024,2048,3072,4096,8192],
        ...Object.fromEntries([0,1,2,3].map(i=>['CascadeShadowDistanceScale'+i,[.5,.75,1,1.5,2]])), MaxSpotShadowSize:[128,256,512,1024,2048], MaxCubeShadowSize:[128,256,512,1024,2048],
        GrassDistanceScale:[.5,.75,1,1.5,2], FoliageDistanceScale:[.5,.75,1,1.5,2], HairWorksLevel:[0,1,2]}}
  },
  {
    // Kingdom Come: Deliverance II (CryEngine, Direct3D 12). Trae DLSS 4 (con DLAA), FSR 4 / 3.1 y XeSS 2, y ninguna generación de
    // fotogramas (PCGamingWiki; el registro del propio juego en este PC carga nvngx_dlss.dll, amd_fidelityfx_upscaler_dx12.dll y libxess.dll,
    // y ninguna de generación). Sus ajustes: %USERPROFILE%\Saved Games\kingdomcome2\profiles\<perfil activo>\attributes.xml (PCGamingWiki),
    // el perfil activo en profiles\settings.xml.
    //  - upscalingTechnology: 2 = DLSS (comprobado: lo que el juego propone solo con una RTX -«super resolution type:2» en su kcd.log- y un
    //    informe de un mod en GitHub), 0 = sin escalado, 1 = FSR (según la comunidad; en AMD / Intel solo se pone si estaba sin escalado, y la
    //    ficha dice «el escalado del juego», no «FSR»).
    // En attributes.xml solo solicitar los modos conocidos 0–2. Los números de
    // las variables de consola de FSR y DLSS no definen este selector del menú.
    //  - res_fs: 0 = en ventana, 1 = pantalla completa, 2 = pantalla completa sin bordes (según la comunidad, en el primer Kingdom Come; el
    //    PC del usuario lo tiene en 2 y se abre a pantalla completa). En ventana -0- se pone 2.
    id: 'kcd2', title: 'Kingdom Come: Deliverance II', steam: ['1771300'], exe: /\\bin\\win64[^\\]*\\kingdomcome\.exe$/i, fmt: 'attr',
    file: async () => {
      const root = path.join(await savedGames(), 'kingdomcome2', 'profiles');
      let prof = 'default';
      try {
        const buf=await fsp.readFile(path.join(root,'settings.xml'));
        const raw=readTxt(buf);
        const txt=raw.enc==='bytes' && Buffer.from(buf.toString('utf8'),'utf8').equals(buf) ? buf.toString('utf8') : raw.txt;
        const selected=FMT.attr.get(txt,'ActiveProfile');
        if (selected && SAFE(selected) && selected.trim()===selected && selected.length<=64) prof=selected;
      } catch {}
      const f = path.join(root, prof, 'attributes.xml');
      if (fs.existsSync(f) || prof!=='default') return f;
      // (12-12-2026: sin el del perfil apuntado -otro nombre, settings.xml sin escribir aún-, el último que haya usado el juego)
      let best = null;
      try { for (const d of await fsp.readdir(root)) { try { const p = path.join(root, d, 'attributes.xml'), z = await fsp.stat(p); if (!best || z.mtimeMs > best.t) best = { p, t: z.mtimeMs }; } catch {} } } catch {}
      return best ? best.p : f;
    },
    size: { w:'res_x', h:'res_y' },
    tex: {key:'sys_spec_Texture', high:2, max:5},
    up: { key: 'upscalingTechnology', nvidia: '2', other: '1', off: ['0'], known:['0','1','2','3'] },
    mode: { key: 'upscalingMode', vals: { q: '0', b: '1', p: '2' }, known: ['0', '1', '2', '3'] },
    fs: { key: 'res_fs', windowed: ['0'], set: '2' },
    //  - sys_spec_*: la calidad de cada grupo, 1 bajo, 2 medio, 3 alto, 4 ultra, 5 experimental (sys_spec_full 1-5: un autoexec.cfg de Nexus
    //    para KCD2; el PC del usuario las tiene en 3). Las texturas no se tocan. vsync: 1 / 0 (el PC del usuario: 1)
    q: { keys: ['sys_spec_Shadows', 'sys_spec_GlobalIllumination', 'sys_spec_Light', 'sys_spec_VolumetricEffects', 'sys_spec_Vegetation', 'sys_spec_ObjectDetail', 'sys_spec_Particles', 'sys_spec_PostProcessing', 'sys_spec_Shading', 'sys_spec_Characters'], min: 1, max: 5,
      // (lo pesado primero: sombras, iluminación global, efectos volumétricos y vegetación, a Medio -2-)
      heavy: ['sys_spec_Shadows', 'sys_spec_GlobalIllumination', 'sys_spec_VolumetricEffects', 'sys_spec_Vegetation'], med: 2 },
    vs: { key: 'vsync', off: '0', on: ['1'] },
    //  - res_quality: la calidad general del menú (0 = personalizada, 1-5 los preajustes). (12-12-2026, tercera queja del usuario: «pone en fps
    //    objetivo que va a cambiar los ajustes y no lo hace realmente porque va igual») El juego solo lee los sys_spec_* del archivo con ella en 0:
    //    comprobado en su WHGame.dll (1.5.6, el que lee el perfil: «cmp [res_quality],0 / jne» se salta r_AntialiasingMode y todos los sys_spec_*)
    //    y en su kcd.log de este PC (con res_quality 3, tras el perfil carga config/HighSpec.cfg = sys_spec_Full 3, todo en Alto; en el arranque del
    //    3-10-2026, con ella en personalizada, ningún preajuste). Con los sys_spec_* bajados y ella en 3, el juego seguía en Alto y al cerrarse los
    //    volvía a guardar en 3. Se pone en 0 mientras alguno esté por debajo de lo del usuario, y vuelve a lo suyo con lo demás
    preset: { key: 'res_quality', custom: '0', known: ['0', '1', '2', '3', '4', '5'] },
    //  - r_HDROutput: 1 = el HDR del juego encendido (su menú). (13-12-2026, el usuario: «al activar el HDR del juego se crashea»: su kcd.log,
    //    «D3D12 Device Removed», tiempo de espera de la GPU, con la generación de OptiScaler puesta) solo se mira: con él encendido, sin OptiFG
    hdr: { key: 'r_HDROutput', on: ['1'] },
  },
  {
    // Crimson Desert (motor propio de Pearl Abyss, Direct3D 12, con Denuvo y sin antitrampas -PCGamingWiki-). Trae DLSS 4.5, FSR 4.1 y XeSS 2.1 y su
    // propia generación en todas las gráficas (DLSS FG, FSR FG, XeSS FG): con ella no hace falta OptiScaler ni la del driver. (12-12-2026, el
    // usuario: «en Crimson Desert cuando pongo tu OptiScaler crashea al iniciar el juego y cuando lo he quitado usas AFMF cuando el juego trae
    // FG integrado») OptiScaler se cierra en algunos PC al abrirlo, sin arreglo (optiscaler/OptiScaler, incidencia 1096: 0xc0000005 con la
    // 0.9.0, la 0.9.1 y la 0.9.4, con cualquier nombre de DLL): noOs, FPS objetivo no lo pone solo.
    //  - %LOCALAPPDATA%\Pearl Abyss\CD\save\user_engine_option_save.xml (PCGamingWiki). Las claves y valores, de un archivo de verdad publicado
    //    en los foros de Steam (app 3321460, hilo 805721428305502244). Las excepciones de la plantilla se gestionan en PA_DEFAULTS.
    // La plantilla guarda por separado el nombre de la tecnología y la escala. Se respetan las opciones del propio XML.
    //  - _enableFrameGeneration: True / False como sus demás interruptores; sin valor, el de serie
    cvKeys: ['_selectPreset','_frameGenerationModeSelect','_option'],
    preset: {key:'_graphicsOption',custom:'/OS_M_Windows::Custom.engineoptiongraphics'},
    id: 'cdesert', title: 'Crimson Desert', steam: ['3321460'], exe: /(?:^|[\\/])crimsondesert\.exe$/i, fmt: 'pa', noOs: true,
    has: ['dlss', 'dlssg', 'fsr', 'fsrfg', 'xess', 'xefg'],
    file: crimsonSettings,
    up: { key: '_upscaleModeSelect', off: [], check: true },
    mode: { key: '_upscaleResolution', vals: { q: '67%', b: '59%', p: '50%', up:'33%' }, known: ['', 'AA', '100%', '67%', '59%', '50%', '33%'] },
    fg: { key: '_enableFrameGeneration', on: 'True', off: 'False', known: ['', 'True', 'False'] },
    vs: { key: '_enableVsync', off: 'Off', on: ['on', 'true'] },
    rt: { keys: ['_enableRaytracing','_enableRaytracedDirectionalLightShadows','_enableRayReconstruction'] },
    // Solo se modifican los niveles reconocidos en las opciones o en la plantilla.
    q: { keys: ['_shadowQualityLevelSelect', '_lightingQualityLevelSelect', '_reflectionQualityLevelSelect', '_volumetricFogQualityLevelSelect', '_waterQualityLevelSelect', '_foliageDensityLevelSelect', '_effectQualityLevelSelect', '_modelQualityLevelSelect', '_simulationQualityLevelSelect', '_postProcessingQualityLevelSelect'],
      levels: ['Low', 'Medium', 'High', 'Ultra', 'Cinematic', 'Maximum'], min: 0, max: 5, heavy: ['_shadowQualityLevelSelect', '_lightingQualityLevelSelect', '_reflectionQualityLevelSelect', '_volumetricFogQualityLevelSelect'], med: 1 },
  },
  {
    // Clair Obscur: Expedition 33 (Unreal Engine 5, Direct3D 12). Trae DLSS y XeSS (no FSR) y, desde su parche 1.4.0, DLSS FG y XeSS FG,
    // que se activan en el archivo si tiene un interruptor reconocido.
    //  - %LOCALAPPDATA%\Sandfall\Saved\Config\Windows (Steam) o WinGDK (Game Pass)\GameUserSettings.ini, sección
    //    [/Script/SandFall.ConfigurableGameUserSettings], CurrentSelectedUpscaler = DLSS | XeSS | … (una guía de mods de Nexus; no comprobado
    //    en un PC con el juego). Por eso solo se cambia si la clave ya está y con uno de esos nombres (lo dice el archivo: el formato es ese)
    //  - Con OptiScaler, entrada DLSS. Sin él se conserva la selección nativa según GPU.
    ...UE_FIELDS, id: 'e33', title: 'Clair Obscur: Expedition 33', steam: ['1903340'], exe: /\\sandfall-win(64|gdk)-shipping\.exe$/i,
    has:['dlss','xess','dlssg','xefg'],
    file: () => ueCfg('Sandfall', 'GameUserSettings.ini'),
    mode: { key:'CurrentSelectedUpscalerQualityMode', vals:{q:'2',b:'1',p:'0',up:'3'}, known:['0','1','2','3'] },
    up: { key: 'CurrentSelectedUpscaler', nvidia: 'DLSS', other: 'XeSS', off: ['TSR', 'None', 'Off', 'TAA', 'FXAA', ''], known: ['DLSS', 'XeSS', 'TSR', 'FSR', 'None', 'Off', 'TAA', 'FXAA', 'DLAA'] },
  },
];

const ueAt = a => Object.assign(ueOf(a.ue), { file: async () => fs.existsSync(a.file) ? a.file : ueCfg(a.ue, 'GameUserSettings.ini') });
function ueMore(d, auto) {
  const af = auto && auto.ue && 'ue:' + auto.ue === d.id && auto.fields ? auto.fields : null, up = af ? autoUp(af.up) : null;
  if (up) d.up = up;
  if (af && Array.isArray(af.rt) && af.rt.length) d.rt = { keys: af.rt.slice(0, 6) };
  return af ? autoMore(d, af) : d;
}
// (12-12-2026, el usuario: «Sigue sin cambiar los settings de los juegos») un juego que no hace caso de una clave: la lee, pone lo suyo encima y al cerrarse
// deja la de antes (Sparking! ZERO: sus sg.* vuelven a 100 y 3 cada vez, porque lo que manda es su propia sección, Option_*Quality). dead: esas
// claves -lib/fpsobjetivo.js cfgMark-: fuera de lo que se sabe poner, y el plan deja de contar con ellas. En Unreal, la escala de resolución, el
// límite y el VSync pasan a su Engine.ini, [SystemSettings] (cv: r.ScreenPercentage, t.MaxFPS, r.VSync), que manda sobre lo de sus ajustes
const CV = { res: 'r.ScreenPercentage', lim: 't.MaxFPS', vs: 'r.VSync' };
function prune(d, dead) {
  const D = new Set((dead || []).map(String)); if (!d || !D.size) return d;
  const x = Object.assign({}, d), ue = d.engine === 'ue', cv = {};
  const qCut = q => { if (!q) return q; const keys = q.keys.filter(k => !D.has(k)); return keys.length === q.keys.length ? q : keys.length ? Object.assign({}, q, { keys }) : null; };
  x.q = qCut(d.q); x.q2 = qCut(d.q2); if (!x.q && x.q2) { x.q = x.q2; x.q2 = null; }
  for (const f of ['res', 'lim', 'vs']) if (d[f] && D.has(d[f].key)) { if (ue && !D.has('cvar|' + CV[f])) { cv[f] = d[f]; if (f !== 'res') delete x[f]; else x.res = Object.assign({}, d.res, { cv: true }); } else delete x[f]; }
  for (const f of ['tex', 'fs', 'fg', 'mode']) if (d[f] && D.has(d[f].key)) delete x[f];
  if (d.fgSelect && D.has(d.fgSelect.key)) delete x.fgSelect;
  if (d.effects) {
    x.effects = d.effects.filter(e => !D.has(e.key));
    if (!x.effects.length) delete x.effects;
  }
  if (d.size && (D.has(d.size.w) || D.has(d.size.h))) delete x.size;
  if (D.has(d.dynamic)) delete x.dynamic;
  if (!x.dynamic || D.has(d.dynTarget)) delete x.dynTarget;
  if (d.preset && (D.has(d.preset.key) || !x.q)) delete x.preset;   // (la calidad general va con los grupos: sin ellos, ni se toca)
  if (d.up && (d.up.keys || [d.up.key]).every(k => D.has(k))) delete x.up;
  if (d.rt) { const keys = (d.rt.keys || []).filter(k => !D.has(k)); if (keys.length) x.rt = { keys }; else delete x.rt; }
  for (const f of ['upMode', 'fgAuto']) if (d[f]) { const o = Object.fromEntries(Object.entries(d[f]).filter(([, k]) => !D.has(k))); if (Object.keys(o).length) x[f] = o; else delete x[f]; }
  if (Object.keys(cv).length) x.cv = cv;
  if (d.second) x.second = prune(d.second, dead);
  for (const f of ['q', 'q2']) if (!x[f]) delete x[f];
  return x;
}
// (¿queda algo que poner?)
const hasAny = d => !!d && (['q', 'res', 'lim', 'vs', 'tex', 'fs', 'fg', 'mode', 'up', 'rt', 'effects', 'size', 'dynTarget', 'upMode', 'fgAuto', 'fgSelect', 'cv'].some(f => d[f]) || hasAny(d.second));
// El juego de la tabla que es este (por su id de Steam o por su .exe dentro de su carpeta); null si no está
const appInfo = new Map();   // (app.info ya leídos: el plan se calcula a menudo)
// (auto: lo encontrado por lib/cfgfind.js en este juego -o null-: los de la tabla no lo usan, la tabla manda)
function find(g, exes, auto) {
  if (!g) return null;
  if (auto?.file && auto.fields && ['selected','alternate'].includes(auto.src)) {
    const native = find(g,exes);
    const name = path.basename(auto.file).toLowerCase();
    if (native?.id === 'e33' && name === 'gameusersettings.ini') return {...native,file:async () => auto.file};
    if ((native?.id === 'kcd2' && name === 'attributes.xml' && /kingdomcome2/i.test(auto.file)) ||
        (native?.id === 'witcher3' && ['user.settings','dx12user.settings'].includes(name)) ||
        (native?.id === 'cdesert' && name === 'user_engine_option_save.xml'))
      return {...native,file:async () => auto.file};
    return autoOf(auto,g.title);
  }
  for (const d of GAMES) {
    const title = String(g.title || '').replace(/[®™]/g,'').trim();
    if (d.id === 'witcher3' && /^(?:the )?witcher 3(?:\s*:\s*wild hunt)?(?:\s*[-–—:]\s*(?:remastered|(?:complete|game of the year) edition))?$/i.test(title)) return d;
    if (d.id === 'cdesert' && /^crimson desert(?:\s*[-–:]?\s*(?:enhanced|deluxe)(?: edition)?)?$/i.test(title)) return d;
    if (d.id === 'kcd2' && /^kingdom come\s*:?\s*deliverance (?:ii|2)(?:\s*[-–:]?\s*(?:gold|royal|deluxe) edition)?$/i.test(title)) return d;
    if (d.id === 'e33' && /^(?:clair obscur\s*:?\s*)?expedition 33(?:\s*[-–:]?\s*deluxe edition)?$/i.test(title)) return d;
    if (g.store === 'steam' && d.steam && d.steam.includes(String(g.id))) return d;
    if (d.exe && (exes || []).some(p => d.exe.test(String(p || '')))) return d;
  }
  // (los demás, por su motor: Unreal Engine por su <proyecto>-Win64-Shipping.exe -su carpeta de ajustes se llama como el proyecto-; Unity
  // por <juego>_Data\app.info junto a su .exe)
  for (const p of exes || []) {
    const m = String(p || '').match(/(?:^|[\\/])([^\\/]+)-(?:win64|wingdk)-shipping\.exe$/i);
    // (12-12-2026: y las claves de escalado de su sección propia de GameUserSettings.ini, si lib/cfgfind.js las ha encontrado)
    // (y su trazado de rayos, si hay interruptores en esa sección)
    if (m && SAFE(m[1])) {
      const pd = String(p).match(/^(.+)\\binaries\\[^\\]+\\[^\\]+$/i);
      return ueMore(auto && auto.ue && auto.ue !== m[1] && SAFE(auto.ue) && auto.file ? ueAt(auto) : ueOf(m[1], { game:g, exe:p, dir: pd ? pd[1] : null, at: auto && auto.ue === m[1] && auto.file ? auto.file : null }), auto);
    }
  }
  // (12-12-2026: los de Unreal con otro .exe -sin «-Win64-Shipping»-, reconocidos por su GameUserSettings.ini: lib/cfgfind.js, R.ue)
  if (auto && auto.ue && auto.file && SAFE(auto.ue)) return ueMore(ueAt(auto), auto);
  for (const p of exes || []) {
    const ai = String(p || '').replace(/\.exe$/i, '_Data\\app.info');
    if (ai === p) continue;
    if (!appInfo.has(ai)) { let v = null; try { const [co, pr] = fs.readFileSync(ai, 'utf8').split(/\r?\n/).map(x => x.trim()); if (co && pr && SAFE(co) && SAFE(pr)) v = [co, pr]; } catch {} appInfo.set(ai, v); }
    const v = appInfo.get(ai); if (v) return unityMore(unityOf(v[0], v[1], unityLevels(path.dirname(ai))), auto, g.title);
  }
  // (cualquier otro: su archivo de ajustes, encontrado por lib/cfgfind.js)
  if (auto && auto.file && auto.fields && !auto.ue) return autoOf(auto, g.title);
  return null;
}
// (un valor de calidad, en número: tal cual, o su puesto en la lista de nombres del juego -q.levels-; null si no se conoce. qVal: al revés)
const qNum = (q, v) => { const x = String(v == null ? '' : v).trim(); if (q.levels) { const i = q.levels.findIndex(n => n.toLowerCase() === x.toLowerCase()); return i < 0 ? null : i; } return /^-?\d+$/.test(x) ? +x : null; };
const qVal = (q, n) => q.levels ? q.levels[n] : String(n);
// ¿El mismo valor, aunque esté escrito de otra forma? Muchos juegos reescriben su archivo al cerrarse con lo suyo: 58 → 58.000000, 0.58 →
// 0.5799999833106995 (los decimales de Unity), False → false. Comparado letra a letra, lo puesto por Playnido parecía cambiado por el usuario: lo de
// antes se perdía y «Dejar el juego como estaba» no lo devolvía
const NUM = /^-?\d+(\.\d+)?$/;
const same = (a, b) => { if (a == null || b == null) return a == null && b == null; const x = String(a).trim(), y = String(b).trim(); return NUM.test(x) && NUM.test(y) ? Math.abs(+x - +y) < 0.0099 : x.toLowerCase() === y.toLowerCase(); };
// (¿lo que hay es lo que puso Playnido? v0: lo suyo de la vez anterior, mientras no se sabe si lo nuevo se ha llegado a escribir -apply, note-)
const mine = (e, cur) => same(cur, e.v) || ('v0' in e && same(cur, e.v0));
const sameFile = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();   // (la misma ruta con otras mayúsculas)
const keysOf = d => [d.up && d.up.key, ...((d.up && d.up.keys) || []), d.fs && d.fs.key, ...((d.fs && d.fs.also) || []), d.fg && d.fg.key, d.mode && d.mode.key, ...((d.q && d.q.keys) || []), ...((d.q2 && d.q2.keys) || []), ...(d.cvKeys || []), d.vs && d.vs.key, d.lim && d.lim.key, d.lim && d.lim.on, d.res && d.res.key,
  d.fgSelect?.key, d.size?.w, d.size?.h, ...(d.size?.also || []).flat(), d.dynamic, d.dynTarget, ...(d.effects || []).map(e => e.key),
  d.tex && d.tex.key, d.preset && d.preset.key, ...((d.rt && d.rt.keys) || []), ...Object.values(d.upMode || {}), ...Object.values(d.fgAuto || {}), ...((d.learn || []).map(x => x.k))].filter(Boolean);
// (el texto del «archivo»: el archivo, o los valores de la clave del registro)
async function load(d, file) { return (await loadE(d, file)).txt; }
// (12-12-2026, el usuario: «sigue sin cambiar los settings de los juegos») DARK SOULS III, ELDEN RING, Sekiro… guardan los suyos en UTF-16: leídos
// como los demás no casaba ninguna clave y no se tocaban. enc: 'bytes' -ASCII, UTF-8 o ANSI: latin1 de ida y vuelta, byte a byte igual-,
// 'utf16le' o 'utf16be' (con su marca del principio si la llevaba)
function readTxt(buf) {
  const le = buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe, be = buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff;
  if (buf.length % 2 === 0 && buf.length >= 4) {
    if (le || (!be && buf[0] && !buf[1] && buf[2] && !buf[3])) return { txt: buf.toString('utf16le'), enc: 'utf16le' };
    if (be || (!buf[0] && buf[1] && !buf[2] && buf[3])) return { txt: Buffer.from(buf).swap16().toString('utf16le'), enc: 'utf16be' };
  }
  return { txt: buf.toString('latin1'), enc: 'bytes' };
}
const encTxt = (txt, enc) => enc === 'utf16le' ? Buffer.from(txt, 'utf16le') : enc === 'utf16be' ? Buffer.from(txt, 'utf16le').swap16() : Buffer.from(txt, 'latin1');
async function loadE(d, file) {
  if (d.fmt === 'reg') { const t = await regQuery(file); if (t == null) throw new Error('noreg'); return { txt: t, enc: 'reg' }; }
  const buf = await fsp.readFile(file);
  return Object.assign(readTxt(buf), { buf });
}
async function read(d) {
  const file = await d.file();
  if (!file) return { file: null, none: true };
  let l; try { l = await loadE(d, file); } catch { return { file, none: true }; }
  const vals = {};
  for (const k of keysOf(d)) vals[k] = fmtK(d.fmt, k).get(l.txt, k);
  return {file,vals,enc:l.enc,...(d.id === 'cdesert' ? {scaleOptions:paScaleOptions(l.txt),
    paAdd:Object.keys(PA_DEFAULTS).filter(k=>paSlot(l.txt,k)),
    paFg:paTag(l.txt,'_enableFrameGeneration')?.t.match(/\s_localStr="([^"]+)"/)?.[1],
    scaleDefaults:/^<OptionStringVector\b[^<>]*\/>$/.test(paTag(l.txt,'_upscaleModeSelect')?.t || '')} : {})};
}
// (lo que hay ahora de verdad en el archivo de lo apuntado -rec: { id, file, sets }-: para comprobar que sigue puesto. null: el archivo ya no está)
async function peek(rec) {
  const d = byId(rec.id) || {}, fmt = d.fmt || rec.fmt || 'attr';
  let txt; try { txt = await load({ fmt }, rec.file); } catch { return null; }
  const vals = {};
  for (const x of rec.sets || []) vals[x.k] = fmtK(fmt, x.k).get(txt, x.k);
  return vals;
}
// Lo que hay que poner (want: { clave: valor }) con lo que tiene ahora: o = { vendor, rtx, up: quiere escalado, fg: quiere generación del
// juego, fs: quitar la ventana }. why: por qué cada cambio (para el registro y la ficha)
function withProfile(d,file,gpu,fg,second) {
  if (!file || !d) return d;
  if (d.id === 'cdesert') return {...d,file:async () => file};
  if (d.id === 'witcher3') {
    d = {...d,file:async () => file,...(second ? {second:{...d,file:async () => second}} : {})};
    if (path.basename(file).toLowerCase() !== 'dx12user.settings') return d;
    d.rt = {keys:['EnableRT']};
    d.cvKeys = ['AllowDLSS','AllowDLSSG','DLSSGMode','FSRFramegen','XessFrameGeneration','XeLowLatency','AMDAntiLag','ReflexMode','XESSQuality','FSR2Quality'];
    if (!/^rtx/.test(gpu?.fam || '')) {
      // FSR 2 es una opción de DX12 también en Intel y GTX. AAMode
      // elige la técnica, FSR2Quality solo selecciona su preajuste.
      return {...d,up:{key:'AAMode',other:'5',family:'fsr',known:['0','1','2','3','4','5','6','7'],off:[]},
        mode:{key:'FSR2Quality',vals:{q:'1',b:'2',p:'3'},known:['0','1','2','3','4']}};
    }
    return {...d, fgAuto:{dlssg:'AllowDLSSG'},
      up:{key:'AAMode',nvidia:'6',known:['0','1','2','3','4','5','6','7'],off:[]},
      mode:{key:'DLSSQuality',vals:{q:'1',b:'2',p:'3'},known:['0','1','2','3','4','5']}};
  }
  return {...d,file:async()=>file,...(!d.fg && fg ? {fgAuto:fg} : {})};
}
// Comparar solo valores que el juego admite. Un paso parcial reparte los
// cambios entre grupos, nunca escribe un valor intermedio en un selector.
function detailAt(d, vals, base, cpuDrop, level) {
  const want = {}, why = {};
  const o = {cpuDrop, qDrop:Math.max(0,-level), qUp:Math.max(0,level)};
  for (const q of [d.q, d.q2]) if (q && q.gen) {
    const n = Math.max(0, Math.round(o.qDrop || 0));
    const activeHeavy = q.heavy.some(k => q.keys.includes(k) && (qRank(base(k)) ?? Number(base(k))) > 1);
    const levels = { ...q, activeHeavy };
    for (const k of q.keys) {
      const cur = String(vals[k] == null ? '' : vals[k]).trim(), b = String(base(k) == null ? '' : base(k)).trim();
      const br = qRank(b), named = br != null, bi = named ? br : /^[0-6]$/.test(b) ? +b : null;
      if (bi == null || (qRank(cur) == null && !/^[0-6]$/.test(cur))) continue;
      let t = qGenTo(levels, k, bi, named, n), cpu = false;
      const cd = Math.max(0, Math.round(o.cpuDrop || 0));
      if (cd > 0 && qCpu(k) && !q.preset.includes(k)) { const tc = Math.max(Math.min(1, bi), Math.min(named ? 3 : bi, bi - cd)); if (tc < t) { t = tc; cpu = true; } }
      let v = t >= bi ? b : named ? qGenVal(q, t, b, k) : String(t), plus = false;
      // (13-12-2026: subir -qUp-, solo con la lista de valores de esa clave en el archivo: el siguiente por encima, 1 o 2 pasos. Nunca el último
      // de la lista si es más de «alto» -ultra, cinemático-)
      const up = n > 0 || qCpu(k) && cd > 0 ? 0 : Math.max(0, Math.min(2, Math.round(o.qUp || 0)));
      if (up && !q.preset.includes(k)) {
        const ol = ((q.opts || {})[k] || []).map(x => String(x).trim()), ranks = ol.map(x => named ? qRank(x) : /^-?\d+$/.test(x) ? +x : null);
        const ord = ol.map((x, i) => [ranks[i], x]).filter(z => z[0] != null).sort((a, c) => a[0] - c[0]);
        const ci = ord.findIndex(z => z[0] === bi), lim = named ? 4 : Infinity;
        if (ci >= 0 && ord.length > 1) { const z = ord[Math.min(ci + up, ord.length - 1 - (ord.length > 3 ? 1 : 0))]; if (z && z[0] > bi && z[0] <= lim) { v = z[1]; plus = true; } }
        else if (!ord.length && !named && qRangeMax(k) != null && bi < qRangeMax(k)) { v = String(Math.min(qRangeMax(k), bi + up)); plus = true; }
        // (13-12-2026: sin rango conocido, el que dice el propio archivo: el nivel más alto que ya tienen sus otras claves de calidad en número -al menos
        // 3 de ellas-; nunca por encima de ese)
        else if (!ord.length && !named && qRangeMax(k) == null) { const nums = q.keys.map(x => String(vals[x] == null ? '' : vals[x]).trim()).filter(x => /^[0-6]$/.test(x)).map(Number);
          const top = nums.length >= 3 ? Math.max(...nums) : -1; if (top > bi) { v = String(Math.min(top, bi + up)); plus = true; } }
      }
      if (!same(v, cur)) { want[k] = v; if (t < bi) why[k] = cpu ? 'qCpu' : 'q'; else if (plus) why[k] = 'qPlus'; }
    }
  }
  if (d.q && !d.q.gen) {
    const n = Math.max(0, Math.round(o.qDrop || 0)), H = d.q.heavy || null;
    const hasHeavy = H?.some(k => vals[k] != null && (vals[k] === '' || qNum(d.q,base(k)) > d.q.min));
    for (const k of d.q.keys) {
      const cur = vals[k], b = base(k);
      const range = d.q.ranges?.[k];
      if (range) {
        if (b == null || cur == null || !String(b).trim() || !String(cur).trim()) continue;
        const i = range.indexOf(+b);
        if (i < 0 || !range.includes(+cur)) continue;
        const cpu = qCpu(k) ? o.cpuDrop || 0 : 0;
        const delta = Math.max(cpu,n) || -(o.qUp || 0);
        const j = Math.max(0, Math.min(range.length-1, i-delta));
        if (+cur !== range[j]) {
          want[k] = j === i ? b : String(range[j]);
          if (j !== i) why[k] = j>i ? 'qPlus' : cpu>n ? 'qCpu' : 'q';
        }
        continue;
      }
      // Algunas opciones de Pearl Abyss heredan el nivel de la plantilla.
      const inherited = d.id === 'cdesert' && paLevel(base);
      const bi = qNum(d.q, b === '' && inherited ? inherited : b), ci = qNum(d.q, cur === '' && inherited ? inherited : cur);
      if (ci == null || bi == null) continue;
      const lo = Math.min(d.q.min, bi);
      if (bi > d.q.max) continue;   // (un valor que no se conoce: no se toca)
      // (sin lo pesado señalado -Unity: un solo nivel-, todo por igual; con él, lo pesado a Medio desde el primer nivel -y uno menos con el
      // tercero- y lo demás desde el segundo)
      // (13-12-2026: up, la GPU iba sobrada -lib/fpsobjetivo.js learn, qUp-: esos niveles por encima de lo del usuario, sin pasar del máximo conocido)
      const cd = Math.max(0, Math.round(o.cpuDrop || 0));
      const up = n > 0 || qCpu(k) && cd > 0 ? 0 : Math.max(0, Math.min(2, Math.round(o.qUp || 0)));
      // (en Unreal, como mucho Épico -3-: Cinemático -4- es para capturas y pesa mucho más; lo que ya estuviera ahí se queda)
      const upMax = d.engine === 'ue' ? Math.max(bi, Math.min(d.q.max, 3)) : d.q.max;
      let t = up ? Math.min(upMax, bi + up)
        : !hasHeavy ? (n > 0 ? Math.max(lo, bi - n) : bi)
        : H.includes(k) ? (n > 0 ? Math.max(lo, Math.min(bi - 1, d.q.med - (n >= 3 ? 1 : 0))) : bi)
        : (n > 1 ? Math.max(lo, bi - (n - 1)) : bi), cpu = false;
      if (cd > 0 && qCpu(k)) { const tc = Math.max(lo, bi - cd); if (tc < t) { t = tc; cpu = true; } }
      if (t !== ci) { want[k] = t === bi ? String(b).trim() : qVal(d.q, t); if (t < bi) why[k] = cpu ? 'qCpu' : 'q'; else if (t > bi) why[k] = 'qPlus'; }
    }
  }
  return {want,why};
}
function detailKeys(d, vals, a, b) {
  const preset = new Set([...(d.q?.preset || []), ...(d.q2?.preset || [])]);
  const keys = [...new Set([...Object.keys(a.want),...Object.keys(b.want)])]
    .filter(k=>!same(a.want[k] ?? vals[k], b.want[k] ?? vals[k]));
  if (keys.some(k=>preset.has(k))) return [];
  // Recuperar primero los efectos gráficos que no cargan también la CPU.
  return keys.sort((x,y)=>Number(qCpu(x))-Number(qCpu(y)));
}
function detailSteps(d, vals, prev, cpuDrop = 0) {
  const steps = [];
  if (!d.q && !d.q2) return steps;
  const base = k => {
    const e = prev?.sets?.find(item=>item.k===k);
    return e && mine(e,vals[k]) && e.prev!=null ? e.prev : vals[k];
  };
  let a = detailAt(d,vals,base,cpuDrop,-3);
  for (let n=-3; n<2; n++) {
    const b = detailAt(d,vals,base,cpuDrop,n+1);
    const count = detailKeys(d,vals,a,b).length;
    const parts = count>=4 ? 4 : count>=2 ? 2 : 1;
    for (let i=1;i<parts;i++) steps.push(n+i/parts);
    if (count || n<0) steps.push(n+1);
    a=b;
  }
  return steps;
}
function detailPlan(d, vals, base, o) {
  const level = (o.qUp || 0) - (o.qDrop || 0), n = Math.floor(level);
  const a = detailAt(d,vals,base,o.cpuDrop,n);
  if (n===level) return a;
  const b = detailAt(d,vals,base,o.cpuDrop,n+1);
  const keys = detailKeys(d,vals,a,b);
  for (const k of keys.slice(0,Math.round(keys.length*(level-n)))) {
    if (k in b.want) a.want[k]=b.want[k]; else delete a.want[k];
    if (k in b.why) a.why[k]=b.why[k]; else delete a.why[k];
  }
  return a;
}
function wantOf(d, vals, o) {

  const want = {}, why = {};
  // (known: los valores que se sabe que usa; si el de ahora no es uno de ellos -o no está-, no se toca)
  const okFmt = (u, cur) => !u.known || (cur != null && u.known.some(x => x.toLowerCase() === String(cur).toLowerCase()));
  if (d.id === 'witcher3' && d.up && o.up && o.upWant === 'dlss' && isBool(vals.AllowDLSS) && !boolOn(vals.AllowDLSS)) {
    want.AllowDLSS = boolSet(vals.AllowDLSS,true); why.AllowDLSS = 'dlss';
  }
  if (d.id === 'witcher3' && d.up && o.fg && d.fgAuto?.[o.fgName]) {
    // Los interruptores de latencia incompatibles impiden elegir el proveedor en DX12.
    const latency = {ReflexMode:o.fgName === 'dlssg',XeLowLatency:o.fgName === 'xefg'};
    if (o.fgName !== 'fsrfg') latency.AMDAntiLag = false;
    if (o.fgName === 'dlssg') latency.AllowDLSSG = true;
    for (const [k,on] of Object.entries(latency)) {
      if (k === 'ReflexMode' && vals[k] === '2') {
        if (!on) { want[k]='0'; why[k]='latency'; }
      } else if (isBool(vals[k]) && boolOn(vals[k]) !== on) {
        want[k]=boolSet(vals[k],on); why[k]='latency';
      }
    }
  }
  if (d.id === 'cdesert') {
    const add = k => d.paAdd?.includes(k) && vals[k] == null;
    const migrateFsr = o.upWant === 'fsr' && d.up?.choices?.fsr === 'AMD FSR Upscaling 4.1' &&
      vals[d.up.key] === 'AMD FSR Upscaling 3.1';
    if (o.up && d.up && (add(d.up.key) || migrateFsr) && d.up.choices?.[o.upWant]) {
      want[d.up.key]=d.up.choices[o.upWant]; why[d.up.key]='up';
    }
    if (o.up && d.mode && add(d.mode.key) && d.mode.vals[o.mode]) {
      want[d.mode.key]=d.mode.vals[o.mode]; why[d.mode.key]='upMode';
    }
    if (o.fg && d.fg) {
      if (add(d.fg.key)) { want[d.fg.key]=d.fg.on; why[d.fg.key]='fg'; }
      const k='_frameGenerationModeSelect', names=PA_DEFAULTS[k][2];
      const name = names[{fsrfg:0,dlssg:1,xefg:2}[o.fgName]];
      if (name && (names.includes(vals[k]) || (add(k) && d.paFg === name)) && vals[k] !== name) {
        want[k]=name; why[k]='fg';
      }
    }
  }
  if (d.id === 'e33' && o.optiScaler && d.up) {
    const k = d.up.key;
    if (okFmt(d.up, vals[k]) && !same(vals[k], 'DLSS')) { want[k] = 'DLSS'; why[k] = 'up'; }
  } else if (d.up && d.up.auto) autoUpWant(d.up, vals, o, want, why);
  else if (d.up && o.up && okFmt(d.up, vals[d.up.key])) {
    const cur = vals[d.up.key];
    if (o.vendor === 'nvidia' && o.rtx && d.up.nvidia) { if (cur !== d.up.nvidia) { want[d.up.key] = d.up.nvidia; why[d.up.key] = 'dlss'; } }
    else if (d.up.other && !same(cur,d.up.other) && (!o.upWant || o.upWant === (d.up.family || (d.id === 'e33' ? 'xess' : 'fsr')))) { want[d.up.key] = d.up.other; why[d.up.key] = 'up'; }
  }
  // (la generación del propio juego -d.fg-: encendida si es la elegida -o.fg-; apagada si la pone Playnido y chocarían -o.fgOff-. Solo con la
  // clave en el archivo y con un valor que se conozca -known-)
  if (d.fg && vals[d.fg.key] != null && (o.fg || (o.fgOff && d.fg.off)) && (!d.fg.known || d.fg.known.some(x => same(x,vals[d.fg.key])))) {
    const t = o.fg ? d.fg.on : d.fg.off;
    if (!same(vals[d.fg.key],t)) { want[d.fg.key] = t; why[d.fg.key] = o.fg ? 'fg' : 'fgOff'; }
  }
  // (12-12-2026) el modo del escalado por sus valores -d.mode, los juegos de la tabla-: el del paso elegido (o.mode: q, b o p), también con DLSS del
  // driver u OptiScaler, que lo fuerzan ellos: así el menú del juego dice lo mismo y, si lo suyo falla, el juego ya va en ese modo
  if (d.mode && o.mode && d.mode.vals[o.mode] != null && vals[d.mode.key] != null && d.mode.known.includes(String(vals[d.mode.key]).trim())) {
    const t = d.mode.vals[o.mode];
    if (String(vals[d.mode.key]).trim() !== t) { want[d.mode.key] = t; why[d.mode.key] = 'upMode'; }
  }
  if (d.fs && o.fs && vals[d.fs.key] != null && d.fs.windowed.includes(vals[d.fs.key])) {
    want[d.fs.key] = d.fs.set; why[d.fs.key] = 'fs';
    for (const k of d.fs.also || []) if (vals[k] != null && vals[k] !== d.fs.set) want[k] = d.fs.set;
  }
  // (base: lo del usuario -lo de antes de Playnido, si sigue como lo dejó Playnido; si lo ha cambiado después en el juego, lo nuevo-)
  const rs = (o.prev && o.prev.sets) || [];
  const base = k => { const e = rs.find(x => x.k === k); return e && mine(e, vals[k]) && e.prev != null ? e.prev : vals[k]; };
  const details = detailPlan(d,vals,base,o);
  Object.assign(want,details.want);
  Object.assign(why,details.why);
  // (la calidad general -d.preset, Kingdom Come II-: en «personalizada» mientras algún grupo esté por debajo de lo del usuario; si no, la del
  // usuario. Sin ella el juego carga su preajuste encima de lo bajado)
  if (d.preset && d.q && vals[d.preset.key] != null) {
    const P = d.preset, k = P.key, cur = String(vals[k]).trim(), b = String(base(k) == null ? '' : base(k)).trim();
    const off = d.q.keys.some(x => { const v = x in want ? want[x] : vals[x]; return v != null && base(x) != null && !same(v, base(x)); });
    const template = d.id === 'cdesert' && b.match(/^\/OS_M_Windows::(Medium|High|Ultra|Cinematic|Maximum)\.engineoptiongraphics$/);
    if (template && !d.q.keys.some(x => vals[x] != null)) {
      const n = Math.max(0, Math.round(o.qDrop || 0));
      const level = Math.max(d.q.min,d.q.levels.indexOf(template[1]) - n);
      const target = b.replace(template[1],d.q.levels[level]);
      if (target !== cur) { want[k] = target; if (n) why[k] = 'q'; }
    } else if (!P.known || P.known.includes(b)) {
      const t = off ? P.custom : b;
      if (t !== cur) { want[k] = t; why[k] = 'preset'; }
    }
  }
  // (las texturas: en Alto si no caben -o.texLow-; si no, las del usuario)
  // Solo cambiar ambos ejes si el juego ya guardaba una pareja válida.
  // Al salir del modo automático se restauran las claves aún gestionadas.
  if (d.id === 'cdesert' && d.q && vals._selectPreset != null) {
    const k = '_selectPreset', before = base(k), level = d.q.levels.indexOf(before);
    const groups = d.q.keys.filter(x => vals[x] != null);
    const custom = groups.some(x => !same(want[x] ?? vals[x],base(x)));
    const n = Math.max(0,Math.round(o.qDrop || 0));
    let target = custom ? 'Custom' : !groups.length && level > 0 && n ? d.q.levels[Math.max(0,level-n)] : before;
    // El perfil personalizado guarda la calidad aparte de la plantilla general.
    // Mantener esa separación incluso al migrar un perfil ya gestionado.
    if (o.up && vals._option && d.mode?.vals[o.mode] && d.up &&
        (want[d.up.key] || vals[d.up.key]) && (want[d.mode.key] || vals[d.mode.key])) {
      const graphics = '_graphicsOption';
      const inserted = rs.some(e=>e.k === graphics && e.prev == null && mine(e,vals[graphics]));
      if ((inserted || (!vals[graphics] && d.paAdd?.includes(graphics))) && d.q.levels.includes(target)) {
        want[graphics] = '/OS_M_Windows::'+target+'.engineoptiongraphics';
        why[graphics] = 'q';
        if (want[graphics] === vals[graphics]) { delete want[graphics]; delete why[graphics]; }
      }
      if (want[graphics] || vals[graphics]) {
        target = 'Custom';
        const def = '/OS_M_Windows::Default.engineoption';
        if (vals._option !== def) { want._option = def; why._option = 'preset'; }
      }
    }
    if (target !== vals[k]) { want[k] = target; why[k] = !groups.length && n ? 'q' : 'preset'; }
  }
  if (d.size) for (const [wk,hk] of [[d.size.w,d.size.h], ...(d.size.also || [])]) {
    if (!/^\d+$/.test(vals[wk]) || !/^\d+$/.test(vals[hk]) || +vals[wk] < 640 || +vals[hk] < 360) continue;
    const target = o.size || [base(wk),base(hk)];
    if ([wk,hk].some((k,i)=>d.options?.[k] && !d.options[k].includes(String(target[i])))) continue;
    for (const [i,k] of [wk,hk].entries()) if (!same(vals[k],target[i])) {
      want[k] = String(target[i]); why[k] = 'size';
    }
  }
  for (const {key:k,tier} of d.effects || []) {
    if (!isBool(vals[k]) || !isBool(base(k))) continue;
    const enabled = boolOn(base(k)) && !(Math.ceil(o.qDrop || 0) >= tier);
    if (boolOn(vals[k]) !== enabled) { want[k] = boolSet(vals[k],enabled); why[k] = 'effect'; }
  }
  if (d.dynamic && isBool(vals[d.dynamic]) && isBool(base(d.dynamic))) {
    const k = d.dynTarget, value = String(vals[k] || '');
    const valid = k && /^\d{2,3}(?:\.0+)?$/.test(value) && +value >= 20 && +value <= 500;
    const target = valid && o.dynamicTarget >= 20 && o.dynamicTarget <= 500 ? Math.round(o.dynamicTarget) : 0;
    const fixedMode = o.up && (MODE_NAME[o.upMode] || d.mode?.vals[o.mode]);
    const enabled = !!target || (boolOn(base(d.dynamic)) && !fixedMode && !(o.resPct > 0 && o.resPct < 100));
    if (valid) {
      const next = !target ? base(k) : d.options?.[k] ? d.options[k].find(v=>+v === target) : target.toFixed((value.split('.')[1] || '').length);
      if (next != null && !same(next,value)) { want[k]=next; why[k]='dynamic'; }
    }
    if (boolOn(vals[d.dynamic]) !== enabled) { want[d.dynamic] = boolSet(vals[d.dynamic],enabled); why[d.dynamic] = 'dynamic'; }
  }
  if (d.tex && vals[d.tex.key] != null) {
    const k = d.tex.key, cur = String(vals[k]).trim(), b = String(base(k) == null ? '' : base(k)).trim();
    if (d.tex.gen && qRank(cur) != null && qRank(b) != null) {
      const t = o.texLow && qRank(b) > 2 ? qGenVal({opts:d.tex.opts || {}},2,b,k) : b;
      if (!same(t,cur)) { want[k] = t; why[k] = 'tex'; }
    } else if (/^\d+$/.test(cur) && /^\d+$/.test(b) && +b <= d.tex.max) {
      const t = o.texLow ? Math.min(+b, d.tex.high) : +b;
      if (String(t) !== cur) { want[k] = String(t); if (t < +b) why[k] = 'tex'; }
    }
  }
  // (el trazado de rayos: apagado con o.rtOff; si no, como lo tenía el usuario -si Playnido lo había apagado-)
  if (d.rt) for (const k of d.rt.keys || []) {
    const cur = vals[k]; if (cur == null || !isBool(cur)) continue;
    const b = base(k), t = o.rtOff ? boolSet(cur, false) : b != null && isBool(b) ? boolSet(cur, boolOn(b)) : null;
    if (t != null && t !== String(cur).trim()) { want[k] = t; if (o.rtOff) why[k] = 'rt'; }
  }
  // (la escala de resolución: o.resPct, la del paso elegido -lib/fpsobjetivo.js, up 'res'-; sin él, la del usuario)
  // (div: el juego la guarda como fracción -1.0 = 100 %-; los decimales, los que tenga el valor: «100.000000» de Unreal Engine sigue igual)
  if (d.res && !d.res.cv && vals[d.res.key] != null) {
    const rawScale = String(vals[d.res.key]).trim(), suffix = rawScale.endsWith('%') ? '%' : '';
    const cur = rawScale.replace(/%$/, ''), m = d.res.div || 1, b = parseFloat(base(d.res.key)) * m, c = parseFloat(cur) * m, dec = (cur.split('.')[1] || '').length;
    if (d.engine === 'ue' && b === 0 && Number.isFinite(c) && c >= 0 && c <= 100) {
      const t = o.resPct > 0 && o.resPct < 100 ? o.resPct : 0;
      if (Math.abs(t-c) > .01) {
        want[d.res.key] = t > 0 ? t.toFixed(dec) : base(d.res.key);
        if (t) why[d.res.key]='res';
      }
    } else if (isFinite(b) && isFinite(c) && b >= d.res.min && b <= d.res.max && /^\d+(\.\d+)?$/.test(cur)) {
      const max = o.raiseScale ? Math.min(100,d.res.max) : b;
      const t = o.resPct > 0 ? Math.max(d.res.min, Math.min(max, o.resPct)) : b;
      if (Math.abs(t - c) > 0.01) {
        const choices = d.options?.[d.res.key];
        const target = choices ? choices.find(x=>Math.abs(parseFloat(x)*m-t)<.01)
          : (d.res.div ? (t / d.res.div).toFixed(Math.max(2, dec)) : dec ? t.toFixed(dec) : String(Math.round(t))) + suffix;
        if (target != null) { want[d.res.key] = target; if (t !== b) why[d.res.key] = 'res'; }
      }
    }
  }
  if (d.vs && o.vsOff && vals[d.vs.key] != null && d.vs.on.includes(String(vals[d.vs.key]).trim().toLowerCase())) {
    const off = d.vs.offOf ? d.vs.offOf(vals[d.vs.key]) : d.vs.off;
    if (off != null) { want[d.vs.key] = off; why[d.vs.key] = 'vsync'; }
  }
  if (d.lim && o.T > 0 && vals[d.lim.key] != null) {
    const cur = String(vals[d.lim.key]).trim(), v = parseFloat(cur), dec = (cur.split('.')[1] || '').length;
    const num = n => dec ? n.toFixed(dec) : String(Math.round(n));
    if (d.lim.gen) {
      const numericCap = /^\d+(\.\d+)?$/.test(cur) && ((v >= 20 && v <= 1000) || (v === 0 && d.lim.zero && o.limT > 0));
      const t = o.limT > 0 ? o.limT : v < o.T - 0.5 ? o.T : 0;
      const sw = d.lim.on ? vals[d.lim.on] : null;
      if (numericCap && t >= 20 && t <= 1000) {
        // Si el menú salta de 60 a 144, dejar pasar 120 al limitador del
        // controlador. Un interruptor nunca debe activar el antiguo tope.
        const list = d.options?.[d.lim.key]?.filter(x=>+x >= 20 && +x <= 1000).sort((a,b)=>a-b);
        const choice = list ? list.find(x=>+x >= t) : num(t);
        const disable = choice == null && isBool(sw);
        const next = choice ?? (d.lim.zero && d.options?.[d.lim.key]?.find(x=>+x === 0) || (!disable && list?.at(-1)));
        if (next && Math.abs(v - +next) > .5) { want[d.lim.key] = next; why[d.lim.key] = 'lim'; }
        if (o.limT > 0 && sw != null && isBool(sw) && boolOn(sw) === disable) {
          const x = boolSet(sw,!disable);
          if (x != null) { want[d.lim.on] = x; why[d.lim.on] = 'lim'; }
        }
      }
    } else if (o.limT > 0) {
      // (12-12-2026: el de Playnido -limT- también dentro del juego; en Unreal Engine 0 es «sin límite»)
      if (/^\d+(\.\d+)?$/.test(cur) && Math.abs(v - o.limT) > 0.5) { want[d.lim.key] = num(o.limT); why[d.lim.key] = 'lim'; }
    } else if (v > 0 && v < o.T - 0.5) { want[d.lim.key] = d.lim.off; why[d.lim.key] = 'lim'; }
  }
  // (12-12-2026: las variables de Unreal en su Engine.ini -cv, prune-: o.cv = { res, lim, vs } con lo que toca; sin ello, lo que hubiera)
  for (const f of Object.keys(d.cvs || {})) {
    const k = 'cvar|' + CV[f], cur = vals[k], v = o.cv && o.cv[f] != null ? String(o.cv[f]) : null, e = rs.find(x => x.k === k);
    if (v != null) { if (cur !== v) want[k] = v; why[k] = { res: 'res', lim: 'lim', vs: 'vsync' }[f]; }
    else if (e && mine(e, cur)) want[k] = e.prev == null ? null : e.prev;
  }
  // (12-12-2026, el usuario: «no entiendo por qué me sigue poniendo qué ajustes tengo que elegir, el launcher tiene que cambiarlos él»)
  //  - upMode: el modo del escalado por su nombre (o.upMode: q, b o p), solo si lo de ahora es de ese vocabulario
  //  - fgAuto: la generación del propio juego (o.fgOn: true, la suya; false, la pone Playnido -OptiScaler, Smooth Motion, AFMF- y chocan)
  //  - o.learn: lo aprendido de lo que el usuario eligió en el menú del juego ([{ k, v, why }], lib/fpsobjetivo.js upLearnEnd): solo claves
  //    que ya están en el archivo y que no lleva ya otra cosa de aquí
  //    (los dos, por escalado: { dlss, fsr, xess, any } y { dlssg, fsrfg, xefg, any })
  const mk = d.upMode && o.up && MODE_NAME[o.upMode] ? d.upMode[o.upWant] || d.upMode.any : null;
  if (mk && vals[mk] != null) {
    const cur = String(vals[mk]).trim(), m = modeFam(cur);
    const [prefix,label] = upParts(cur);
    const options = d.modeOptions?.[mk];
    const v = options ? options.find(x => modeFam(x) === o.upMode) : prefix + modeName(o.upMode,label);
    if (v && (m || options || upOff(cur) || upDefault(cur)) && m !== o.upMode) { want[mk] = v; why[mk] = 'upMode'; }
  }
  // Si cada reescalador tiene su propio interruptor de modo, desactivar
  // solo los otros modos que el juego permite poner explícitamente en Off.
  if (mk && modeFam(want[mk] ?? vals[mk]) === o.upMode && !d.up?.text) {
    for (const [family,off] of Object.entries(d.modeSwitches || {})) {
      const key = d.upMode[family];
      if (key && key !== mk && d.modeOptions?.[key]?.includes(off) && modeFam(vals[key])) {
        want[key] = off;
        why[key] = 'up';
      }
    }
  }
  if (d.fgSelect && o.fgOn != null) {
    const {key, choices} = d.fgSelect;
    const value = choices[o.fgOn ? o.fgName : 'off'];
    if (value && vals[key] != null && !same(vals[key],value)) {
      want[key] = value;
      why[key] = o.fgOn ? 'fg' : 'fgOff';
    }
  }
  if (d.fgAuto && o.fgOn != null) {
    // (encendida: la que toca -o la única-; apagada: todas)
    const master = d.fgAuto.any, selected = d.fgAuto[o.fgName];
    for (const k of new Set(Object.values(d.fgAuto))) {
      if (o.fgOn && !selected && k !== master) continue;
      const enable = !!o.fgOn && (k === master || k === selected);
      if (!isBool(vals[k])) continue;
      const t = boolSet(vals[k], enable);
      if (t != null && t !== String(vals[k]).trim()) { want[k] = t; why[k] = enable ? 'fg' : 'fgOff'; }
    }
  }
  if (o.fgOn == null && !o.fg && !o.fgOff) {
    const managed = rs.filter(e => ['fg','fgOff'].includes(o.prev?.why?.[e.k])).map(e=>e.k);
    for (const k of [d.fg?.key,d.fgSelect?.key,...Object.values(d.fgAuto || {}),...managed].filter(Boolean)) {
      const prev = rs.find(e => e.k === k);
      if (prev && mine(prev,vals[k]) && prev.prev != null && !same(prev.prev,vals[k])) {
        want[k] = prev.prev;
      }
    }
  }
  const own = new Set(keysOf(Object.assign({}, d, { learn: null })).map(k => String(k).replace(/^[a-z]+\|/, '').toLowerCase()));
  for (const e of o.learn || []) {
    if (!e || !e.k || e.k in want || vals[e.k] == null || own.has(String(e.k).replace(/^[a-z]+\|/, '').toLowerCase())) continue;
    if (!same(vals[e.k], e.v)) { want[e.k] = String(e.v); why[e.k] = e.why || 'up'; }
  }
  return { want, why };
}
// El escalado de un juego sin conocerlo (d.up.auto, de lib/cfgfind.js). o.upWant: el que tiene que quedar puesto en el juego (dlss, fsr o
// xess; lib/fpsobjetivo.js). Con NVIDIA RTX y DLSS, se pone aunque tuviera otro; en las demás, solo si no tenía ninguno (como en la tabla)
function autoUpWant(u, vals, o, want, why) {
  const w = o.up && o.upWant, nv = o.vendor === 'nvidia' && o.rtx && w === 'dlss';
  if (!w) return;
  const B = u.bools || {}, ks = Object.keys(B).filter(x => isBool(vals[B[x]]));
  if (u.choices && !u.choices[w]) return;
  if (u.enable && isBool(vals[u.enable]) && !boolOn(vals[u.enable])) {
    want[u.enable] = boolSet(vals[u.enable],true);
    why[u.enable] = 'up';
  }
  if (ks.includes(w) || (u.text && vals[u.text] != null)) {
    for (const x of ks) {
      const v = boolSet(vals[B[x]], x === w);
      if (v != null && v !== String(vals[B[x]]).trim()) { want[B[x]] = v; if (x === w) why[B[x]] = nv ? 'dlss' : 'up'; }
    }
  }
  if (u.text && vals[u.text] != null) {
    const cur = String(vals[u.text]).trim(), fam = upFam(cur);
    if ((fam == null && !(u.choices && !cur)) || fam === w) return;
    const [prefix,label] = upParts(cur);
    const v = u.choices ? u.choices[w] : prefix + upName(w,label);
    if (v && (nv || fam === 'off' || w === 'fsr' || w === 'xess' || o.optiScaler)) { want[u.text] = v; why[u.text] = nv ? 'dlss' : 'up'; }
  }
}
// Cuántos niveles se puede bajar la calidad (lo que hay en el grupo que más tiene por encima del mínimo; desde lo del usuario)
// (con el trazado de rayos encendido por el usuario, al menos uno: el primer nivel lo apaga)
function qRoom(d, vals, prev) {
  if (!d || !(d.q || d.q2 || d.rt || d.effects)) return 0;
  const rs = (prev && prev.sets) || [];
  const bOf = k => { const e = rs.find(x => x.k === k); return e && mine(e, vals[k]) && e.prev != null ? e.prev : vals[k]; };
  let r = 0;
  if (d.id === 'cdesert' && d.q && !d.q.keys.some(x => vals[x] != null)) {
    const level = paLevel(bOf);
    if (level) r = Math.max(0,d.q.levels.indexOf(level) - d.q.min);
  }
  for (const q of [d.q, d.q2]) if (q) for (const k of q.keys || []) {
    const raw = bOf(k);
    const b = raw === '' && d.id === 'cdesert' ? paLevel(bOf) : raw;
    const n = q.ranges?.[k] ? q.ranges[k].indexOf(+b) : q.gen ? (qRank(b) != null ? qRank(b) : qNum({}, b)) : qNum(q, b);
    if (n != null && n <= q.max) r = Math.max(r, n - q.min);
  }
  for (const e of d.effects || []) if (boolOn(bOf(e.key))) r = Math.max(r,e.tier);
  if (d.rt && (d.rt.keys || []).some(k => boolOn(bOf(k)))) r = Math.max(r, 1);
  return r;
}
// Escribe want en el archivo. prevRec: lo apuntado de antes (si ya se había cambiado: lo «de antes» sigue siendo lo del usuario). bakDir:
// dónde guardar la copia del archivo la primera vez. Devuelve el apunte nuevo { file, sets: [{ k, prev, v }] } o { error }
// note: con el apunte ya calculado y ANTES de tocar nada (lib/fpsobjetivo.js lo guarda en el disco): si Playnido se cierra o se va la luz justo al
// escribir, lo que tenía el usuario ya está apuntado
async function apply(d, want, prevRec, bakDir, note, expected) {
  const file = await d.file();
  let L; try { L = await loadE(d, file); } catch (e) { return { error: 'nofile', file }; }
  const txt = L.txt;
  const old = prevRec && sameFile(prevRec.file, file) ? prevRec.sets || [] : [];
  let sets = old.map(x => Object.assign({}, x));
  let out = txt;
  want = Object.assign({}, want);
  for (const [k, v] of Object.entries(want)) {
    const f = fmtK(d.fmt, k), cur = f.get(out, k);
    if (expected && k in expected && f.get(txt,k) !== expected[k]) return {error:'changed',file};
    // (la misma línea, ya cambiada con otro nombre -otra sección, otra lectura del mismo archivo-: una sola vez, o lo «de antes» sería lo de Playnido)
    if (cur !== f.get(txt, k)) { delete want[k]; continue; }
    if (cur === v) continue;
    const n = f.set(out,k,v);
    // Un selector limitado a los valores del menú no bloquea el resto de ajustes.
    // La verificación lo dejará marcado como pendiente.
    if (n == null && f === FMT.auto && autoFind(txt,k)[0]?.opts) continue;
    if (n == null) return {error:'format',file};
    out = n;
    const e = sets.find(x => x.k === k);
    // (cambiado por el usuario en el juego después de Playnido: lo suyo pasa a ser lo «de antes»)
    // (b: ya contada como deshecha por el juego -lib/fpsobjetivo.js cfgMark-; puesta otra vez, se vuelve a mirar)
    if (e) { if (!mine(e, cur)) e.prev = cur; e.v = v; delete e.b; delete e.v0; } else sets.push({ k, prev: cur, v });
  }
  sets = sets.filter(x => !(x.v == null && x.prev == null));   // (una variable de Unreal añadida por Playnido y ya quitada)
  if (out !== txt && note) await note({ file, sets: sets.map(x => { const e = old.find(y => y.k === x.k), c = fmtK(d.fmt, x.k).get(txt, x.k); return Object.assign({}, x, e && mine(e, c) && !same(c, x.v) ? { v0: c } : {}); }) });
  if (d.fmt === 'reg') {
    // (una que no entra no para las demás: verify dice cuáles han quedado, y solo esas se apuntan)
    let n = 0, no = 0; for (const [k, v] of Object.entries(want)) if (FMT.reg.get(txt, k) !== v) { n++; if (!(await regSet(file, k, v))) no++; }
    if (n && no === n) return { error: 'write', file };
    return verify(d, file, want, { file, sets, changed: out !== txt, fmt: d.fmt }, old);
  }
  if (out !== txt) {
    // (la copia de los datos de Playnido: ¿ya estaba? -la primera que se guardó, el archivo como lo tenía el usuario-)
    const pb = bakDir ? path.join(bakDir, path.basename(file)) : null, hadPb = !!(pb && fs.existsSync(pb));
    if (bakDir) { try { await fsp.mkdir(bakDir, { recursive: true }); if (!hadPb) await fsp.writeFile(pb, L.buf); } catch {} }
    await bakNext(file, L.buf, prevRec, hadPb ? pb : null);
    try { await writeKeep(file, encTxt(out, L.enc), L.buf); } catch (e) { return { error: e.code === 'ECHANGED' ? 'changed' : e.code === 'EPERM' || e.code === 'EACCES' ? 'perm' : 'write', file }; }
  }
  return verify(d, file, want, { file, sets, changed: out !== txt }, old);
}
// (12-12-2026, el usuario: «sigue sin cambiar los settings de los juegos») nunca se dice que algo se ha cambiado sin haberlo leído después: el
// archivo, otra vez del disco. bad: lo que no ha quedado (otro programa lo ha vuelto a escribir, una carpeta protegida…); con nada puesto, error
// (old: lo apuntado antes; de una clave que no ha quedado y sigue con lo que Playnido le puso otra vez, ese apunte vale: es lo que sabe lo del usuario)
async function verify(d, file, want, r, old) {
  let t2; try { t2 = await load(d, file); } catch { return { error:'verify', file, uncertain:r.changed }; }
  const now = k => fmtK(d.fmt, k).get(t2, k), bad = Object.entries(want).filter(([k, v]) => { const c = now(k); return v == null ? c != null : c !== v; }).map(([k]) => k);
  if (!bad.length) return r;
  if (bad.length === Object.keys(want).length) return { error:'verify', file, uncertain:r.changed };
  return Object.assign(r, { bad, sets: r.sets.map(x => !bad.includes(x.k) ? x : (old || []).find(y => y.k === x.k && mine(y, now(x.k)))).filter(Boolean) });
}
// (escrito aparte y cambiado de nombre: si algo falla a medias, el archivo del juego no se queda roto)
// (12-12-2026: los de solo lectura -puestos así por el usuario, para que el juego no los cambie-: se quita el atributo para escribir y se
// vuelve a poner. Antes fallaban siempre -«perm»- y el plan contaba con lo que no se había podido poner)
async function writeKeep(file, out, original) {
  const unchanged = async () => {
    if (original && !(await fsp.readFile(file)).equals(original))
      throw Object.assign(new Error('El archivo ha cambiado mientras se preparaban sus ajustes'),{code:'ECHANGED'});
  };
  await unchanged();
  const tmp = file + '.playnido-tmp';
  let ro = false;
  try { ro = !((await fsp.stat(file)).mode & 0o200); } catch {}
  try {
    if (ro) await fsp.chmod(file, 0o666);
    const data = Buffer.isBuffer(out) ? out : Buffer.from(out, 'latin1');
    // (12-12-2026: carpetas donde se puede cambiar el archivo pero no crear otro al lado, o que no dejan sustituirlo: se escribe en él. Si tampoco,
    // está protegida -el acceso controlado a carpetas de Windows contesta a veces «no existe»- y se dice así: «perm»)
    const inPlace = async e => { await unchanged(); if (!['EPERM', 'EACCES', 'ENOENT', 'EBUSY'].includes(e.code) || !fs.existsSync(file)) throw e; try { await fsp.writeFile(file, data, { flag: 'r+' }); await fsp.truncate(file, data.length); } catch (e2) { throw Object.assign(e2, e2.code === 'ENOENT' ? { code: 'EACCES' } : {}); } };
    // (flush: en el disco de verdad antes de sustituir al bueno; con un corte de luz justo después, Windows podía dejar el archivo a ceros)
    try { await fsp.writeFile(tmp, data, { flush: true }).catch(() => fsp.writeFile(tmp, data)); } catch (e) { await inPlace(e); if (ro) await fsp.chmod(file, 0o444).catch(() => {}); return ro; }
    // (12-12-2026: el archivo un momento en uso -el antivirus, OneDrive o Steam subiéndolo a su nube-: se vuelve a probar)
    for (let i = 0; ; i++) { try { await unchanged(); await fsp.rename(tmp, file); break; } catch (e) { if (i >= 4 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) { await inPlace(e); await fsp.unlink(tmp).catch(() => {}); break; } await new Promise(r => setTimeout(r, 150 * (i + 1))); } }
  } catch (e) { await fsp.unlink(tmp).catch(() => {}); if (ro) await fsp.chmod(file, 0o444).catch(() => {}); throw e; }
  if (ro) await fsp.chmod(file, 0o444).catch(() => {});
  return ro;
}
// (el usuario: «antes de modificar cualquier .ini del juego, deja una copia <archivo>.bak (una vez, la original; no la sobrescribas con
// versiones ya modificadas)») además de la de los datos de Playnido, otra al lado del archivo del juego. Con el archivo como lo tenía el
// usuario: el de ahora si Playnido aún no le tiene nada cambiado; si ya se lo tenía -de antes de haber .bak-, la primera copia de los datos
// de Playnido (pb); sin ninguna de las dos, no se hace. Si ya hay un .bak (de antes, o del propio usuario), no se toca
async function bakNext(file, txt, prevRec, pb) {
  try {
    const b = file + '.bak';
    if (fs.existsSync(b)) return false;
    const pending = !!(prevRec && sameFile(prevRec.file, file) && (prevRec.sets || []).length);
    if (!pending) await fsp.writeFile(b, Buffer.isBuffer(txt) ? txt : Buffer.from(txt, 'latin1'));
    else if (pb) await fsp.copyFile(pb, b);
    else return false;
    return true;
  } catch { return false; }
}
// Deja lo apuntado como estaba: solo lo que sigue como lo dejó Playnido (lo que el usuario haya cambiado después, se queda). left: claves
// que se dejan por eso
async function restore(d, rec) {
  if (!rec || !rec.file) return { ok: true };
  const fmt = (d && d.fmt) || rec.fmt || 'attr';
  let L; try { L = await loadE({ fmt }, rec.file); } catch { return { ok: true, gone: true }; }
  const txt = L.txt;
  const f = FMT[fmt];
  if (fmt === 'reg') {
    const left = [];
    for (const s of rec.sets || []) {
      const cur = f.get(txt, s.k);
      if (cur === s.prev) continue;   // (ya está como lo tenía)
      if (!mine(s, cur)) { if (!same(cur, s.prev)) left.push(s.k); continue; }
      if (s.prev != null && s.prev !== s.v && !(await regSet(rec.file, s.k, s.prev))) return { ok: false, err: 'reg' };
    }
    return { ok: true, left };
  }
  let out = txt; const left = [];
  for (const s of rec.sets || []) {
    const fk = fmtK(fmt, s.k), cur = fk.get(out, s.k);
    if (cur === s.prev) continue;   // (ya está como lo tenía)
    if (!mine(s, cur)) { if (!same(cur, s.prev)) left.push(s.k); continue; }
    // (una clave genérica que ya no se puede cambiar -ahora sale dos veces-: se deja como esté)
    const n = s.prev == null ? fk.del(out, s.k) : fk.set(out, s.k, s.prev);
    if (n == null) { left.push(s.k); continue; }
    out = n;
  }
  if (out !== txt) {
    try { await writeKeep(rec.file, encTxt(out, L.enc), L.buf); } catch (e) { return { ok: false, err: e.message }; }
  } else await fsp.unlink(rec.file + '.playnido-tmp').catch(() => {});   // (de una escritura cortada a medias)
  return { ok: true, left };
}
// ¿El escalado del juego queda bien puesto (lo que hay o lo que se va a poner)? false: la clave no está o tiene un valor que no se conoce
// -no se ha tocado- y el usuario tiene que elegirlo en el menú del juego
function upOk(d, vals, o, want) {
  if (!d || !d.up) return true;
  if (d.id === 'witcher3' && o.upWant === 'dlss' && isBool(vals.AllowDLSS) && !boolOn(want?.AllowDLSS ?? vals.AllowDLSS)) return false;
  if (d.id === 'e33' && o?.optiScaler) return same(want?.[d.up.key] ?? vals[d.up.key], 'DLSS');
  if (d.up.auto) {
    // (sin conocer el juego: el interruptor del que toca, encendido, o la clave de texto con su nombre)
    const w = o && o.upWant, B = d.up.bools || {}, now = k => want && k in want ? want[k] : vals[k];
    if (!w) return true;
    if (d.id === 'cdesert' && d.up.choices?.[w]) return now(d.up.key) === d.up.choices[w];
    const writable = Object.keys(B).filter(k => isBool(vals[B[k]]));
    const text = d.up.text && vals[d.up.text] != null;
    if (d.up.enable && !boolOn(now(d.up.enable))) return false;
    return !!(writable.includes(w) || text || (d.up.enable && d.upMode?.[w])) && writable.every(k => boolOn(now(B[k])) === (k === w)) &&
      (!text || upFam(now(d.up.text)) === w);
  }
  // (check: solo se mira -no se saben los nombres de todos-: en NVIDIA RTX, DLSS; en las demás, cualquiera encendido)
  if (d.up.check) {
    const family = upFam(vals[d.up.key]);
    return !!family && family !== 'off' && (!o.upWant || family === o.upWant) &&
      (family !== 'dlss' || o.vendor === 'nvidia' && o.rtx);
  }
  if (want && d.up.key in want) return true;
  const cur = vals[d.up.key], lc = x => String(x == null ? '' : x).toLowerCase();
  if (cur == null || (d.up.known && !d.up.known.some(x => lc(x) === lc(cur)))) return false;
  if (o.vendor === 'nvidia' && o.rtx && d.up.nvidia) return lc(cur) === lc(d.up.nvidia);
  if (d.up.other) return lc(cur) === lc(d.up.other);
  return !d.up.off.some(x => lc(x) === lc(cur));
}
// (¿el modo y la generación quedan como se quería? false: la clave no está o tiene un valor que no se conoce -se elige en el menú del juego-)
function modeOk(d, vals, o, want = {}) {
  const value = k => k in want ? want[k] : vals[k];
  if (o.up && d?.dynamic && !o.dynamicTarget && (MODE_NAME[o.upMode] || d.mode?.vals[o.mode]) && boolOn(value(d.dynamic))) return false;
  if (d?.mode && o.mode && d.mode.vals[o.mode] != null)
    return same(value(d.mode.key),d.mode.vals[o.mode]);
  const key = d?.upMode?.[o.upWant] || d?.upMode?.any;
  if (key && MODE_NAME[o.upMode] && modeFam(value(key)) !== o.upMode) return false;
  if (o.up && o.resPct > 0 && d?.res && !d.res.cv && o.resPct < 100) {
    const pct = parseFloat(value(d.res.key)) * (d.res.div || 1);
    if (!Number.isFinite(pct) || pct <= 0 || pct > o.resPct + .51) return false;
  }
  return true;
}
function fgOk(d, vals, o, want = {}) {
  if (!o.fg) return true;
  const value = k => k in want ? want[k] : vals[k];
  if (d?.fg) return same(value(d.fg.key), d.fg.on);
  if (d?.fgSelect) {
    const match = d.fgSelect.choices[o.fgName];
    if (!match || !same(value(d.fgSelect.key),match)) return false;
    if (!d.fgAuto) return true;
  }
  const keys = [d?.fgAuto?.[o.fgName], d?.fgAuto?.any].filter(Boolean);
  return keys.length > 0 && keys.every(k => boolOn(value(k))) &&
    (!d.fgAuto[o.fgName] || Object.values(d.fgAuto).every(k => keys.includes(k) || !boolOn(value(k))));
}
// (lo que se sabe de un juego de la tabla sin mirar su carpeta: has, lo que trae; noOs, que OptiScaler no va en él)
// (13-12-2026) ¿el HDR del propio juego está encendido? (las de la tabla con d.hdr). null: no se sabe
async function hdrOn(d) {
  if (!d || !d.hdr) return null;
  try { const file = await d.file(); if (!file) return null; const l = await loadE(d, file), v = fmtK(d.fmt, d.hdr.key).get(l.txt, d.hdr.key); return v == null ? null : d.hdr.on.includes(String(v)); } catch { return null; }
}
function known(g, exes) { const d = find(g, exes || []); return d && GAMES.includes(d) ? d : null; }   // (la tabla)
function byId(id) {
  const s = String(id || '');
  if (s.startsWith('ue:')) return SAFE(s.slice(3)) ? ueOf(s.slice(3)) : null;
  if (s.startsWith('unity:')) { const [co, pr] = s.slice(6).split('|'); return co && pr && SAFE(co) && SAFE(pr) ? unityOf(co, pr) : null; }
  // (los genéricos: para dejarlos como estaban basta el formato -el archivo y las claves van en lo apuntado-)
  if (s.startsWith('autoreg:')) return { id: s, title: s.slice(8), fmt: 'reg', engine: 'auto', file: async () => s.slice(8) };
  if (s.startsWith('auto:')) return { id: s, title: s.slice(5), fmt: 'auto', engine: 'auto', file: async () => null };
  if (s.startsWith('ueeng:')) return { id: s, title: s.slice(6) + ' (Engine.ini)', fmt: 'auto', engine: 'ue', file: async () => null };
  return GAMES.find(x => x.id === s) || null;
}
// (auto: para lib/cfgfind.js -dónde está cada clave y qué valores entiende-; _t.setSaved / setDocs: las pruebas, con carpetas de mentira;
// engineOf: el Engine.ini de los de Unreal Engine)
module.exports = { ueCfg, crimsonSettings, withProfile, witcherApi, witcherProfiles, witcherSettings, qRangeMax, qCpuKeys, find, known, hdrOn, prune, hasAny, CV, qFind, qRank, peek, readTxt, encTxt, read, same, wantOf, upOk, modeOk, fgOk, qRoom, detailSteps, apply, restore, byId, engineOf, GAMES, docsDir, savedGames, moreDocs,
  auto: { graphicsSection, assignment, iniGraphics, xmlGraphics, jsonGraphics, find: autoFind, get: FMT.auto.get, upFam, modeFam, upOff, upDefault, isBool, boolOn, VS_ON },
  _t: { shellPick, writeKeep, FMT, savedGames, setSaved: d => { savedP = Promise.resolve(d); }, setDocs: d => { docsP = Promise.resolve(d); } } };
