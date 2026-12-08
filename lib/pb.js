// Codificador y lector mínimos de protobuf (lo que usa Steam en sus servicios internos).
function varint(n) { n = BigInt(n); const o = []; while (n > 127n) { o.push(Number(n & 127n) | 128); n >>= 7n; } o.push(Number(n)); return o; }

// fields: [[número, valor]] con valor entero/booleano (varint), texto o Buffer (bytes) o array de enteros (repetido).
function encode(fields) {
  const out = [];
  for (const [f, v] of fields) {
    if (v == null) continue;
    if (typeof v === 'object' && v.f64 != null) { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(v.f64)); out.push(...varint((f << 3) | 1), ...b); continue; }
    if (Array.isArray(v)) { for (const x of v) out.push(...varint(f << 3), ...varint(x)); continue; }
    if (typeof v === 'string' || Buffer.isBuffer(v)) { const b = Buffer.isBuffer(v) ? v : Buffer.from(v, 'utf8'); out.push(...varint((f << 3) | 2), ...varint(b.length), ...b); continue; }
    out.push(...varint(f << 3), ...varint(typeof v === 'boolean' ? (v ? 1 : 0) : v));
  }
  return Buffer.from(out);
}

// Devuelve { número: [valores] }; los valores de longitud variable son Buffer.
function decode(buf) {
  const res = {};
  let i = 0;
  const rv = () => { let r = 0n, s = 0n; for (;;) { const b = buf[i++]; r |= BigInt(b & 127) << s; if (!(b & 128)) break; s += 7n; } return r; };
  while (i < buf.length) {
    const key = Number(rv()), f = key >> 3, t = key & 7;
    let v;
    if (t === 0) { const x = rv(); v = x <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(x) : x; }
    else if (t === 1) { v = buf.readBigUInt64LE(i); i += 8; }
    else if (t === 2) { const l = Number(rv()); v = buf.subarray(i, i + l); i += l; }
    else if (t === 5) { v = buf.readUInt32LE(i); i += 4; }
    else break;
    (res[f] = res[f] || []).push(v);
  }
  return res;
}
const str = b => (b ? b.toString('utf8') : '');

module.exports = { encode, decode, str };
