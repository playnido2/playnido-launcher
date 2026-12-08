// Lector mínimo del formato de texto KeyValues (VDF) que usa Steam.
function parse(txt) {
  let i = 0;
  const n = txt.length;
  function skip() {
    while (i < n) {
      const c = txt[i];
      if (c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '﻿') i++;
      else if (c === '/' && txt[i + 1] === '/') { while (i < n && txt[i] !== '\n') i++; }
      else break;
    }
  }
  function str() {
    let s = '';
    if (txt[i] === '"') {
      i++;
      while (i < n && txt[i] !== '"') {
        if (txt[i] === '\\' && i + 1 < n) {
          const e = txt[i + 1];
          s += e === 'n' ? '\n' : e === 't' ? '\t' : e;
          i += 2;
        } else s += txt[i++];
      }
      i++;
      return s;
    }
    while (i < n && !/[\s{}"]/.test(txt[i])) s += txt[i++];
    return s;
  }
  function obj() {
    const o = {};
    for (;;) {
      skip();
      if (i >= n) return o;
      if (txt[i] === '}') { i++; return o; }
      const k = str();
      skip();
      if (txt[i] === '{') { i++; o[k] = obj(); }
      else o[k] = str();
    }
  }
  return obj();
}

// Busca una clave sin distinguir mayúsculas (Steam mezcla "apps" y "Apps").
function gi(o, k) {
  if (!o || typeof o !== 'object') return undefined;
  const f = Object.keys(o).find(x => x.toLowerCase() === k.toLowerCase());
  return f === undefined ? undefined : o[f];
}

module.exports = { parse, gi };
