'use strict';
const { fail } = require('./parser');
const ranges = new Map(
  Object.entries({
    u8: [0, 255],
    i8: [-128, 127],
    u16: [0, 65535],
    i16: [-32768, 32767],
    i32: [-2147483648, 2147483647],
    q16: [-2147483648, 2147483647],
    f32: [-3.4028234663852886e38, 3.4028234663852886e38],
  }),
);
const promoted = (t) => (['f32', 'q16'].includes(t) ? t : 'i32');
function fit(v, t, at) {
  const [lo, hi] = ranges.get(t);
  if (!Number.isFinite(v) || v < lo || v > hi || (t !== 'f32' && !Number.isInteger(v)))
    fail(at, 'Value ' + v + ' does not fit ' + t + '.');
  return v || 0;
}
function encode(v, t, at) {
  if (!Number.isFinite(v)) fail(at, 'Expected a finite numeric value.');
  return fit(t === 'q16' ? Math.trunc(v * 65536) : t === 'f32' ? Math.fround(v) : v, t, at);
}
const decode = (v, t) => (t === 'q16' ? v / 65536 : v);
function math(op, a, b, c, t, src, at) {
  let v;
  switch (op) {
    case '+':
      v = a + b;
      break;
    case '-':
      v = a - b;
      break;
    case '*':
      v = t === 'q16' ? Number((BigInt(a) * BigInt(b)) / 65536n) : a * b;
      break;
    case '/':
    case '%':
      if (!b) fail(at, 'Cannot divide by zero.');
      v =
        op === '%'
          ? a % b
          : t === 'q16'
            ? Number((BigInt(a) * 65536n) / BigInt(b))
            : t === 'f32'
              ? a / b
              : Math.trunc(a / b);
      break;
    case 'neg':
      v = -a;
      break;
    case 'not':
      return +!a;
    case 'bool':
      return +!!a;
    case '<':
      return +(a < b);
    case '<=':
      return +(a <= b);
    case '>':
      return +(a > b);
    case '>=':
      return +(a >= b);
    case '==':
      return +(a === b);
    case '!=':
      return +(a !== b);
    case 'cast': {
      const n = decode(a, src);
      return encode(t === 'i32' ? Math.trunc(n) : n, t, at);
    }
    case 'raw':
      v = a;
      break;
    case 'sat8':
      v = Math.max(0, Math.min(a, 255));
      break;
    case 'sat_i8':
      v = Math.max(-128, Math.min(a, 127));
      break;
    case 'relu':
      v = Math.max(0, a);
      break;
    case 'mac8':
      v = a + fit(b, 'i8', at) * fit(c, 'i8', at);
      break;
    case 'band':
    case 'bor':
    case 'bxor':
      fit(a, 'u16', at);
      fit(b, 'u16', at);
      v = op === 'band' ? a & b : op === 'bor' ? a | b : a ^ b;
      break;
    case 'shl':
    case 'shr':
      fit(a, 'u16', at);
      if (b < 0 || b > 15) fail(at, 'Shift by 0 to 15 bits.');
      v = op === 'shl' ? (a << b) & 65535 : a >>> b;
      break;
    default:
      throw Error('Unsupported operation ' + op);
  }
  return fit(t === 'f32' ? Math.fround(v) : v, t, at);
}
module.exports = { ranges, promoted, fit, encode, decode, math };
