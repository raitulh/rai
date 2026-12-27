'use strict';
// The generated RV32IM leaf uses caller-saved registers only.
// a0..a4 hold input, output, state, scratch, scratch capacity (words).
const { fail } = require('./parser');
const { ranges } = require('./math');
const Z = 0,
  A = 5,
  B = 6,
  C = 7,
  IN = 10,
  OUT = 11,
  STATE = 12,
  MEM = 13,
  SIZE = 14,
  FUEL = 15,
  U = 16,
  V = 17,
  D = 28,
  X = 29,
  Y = 30,
  T = 31;
const EQ = 0,
  NE = 1,
  LTU = 6,
  GE = 5,
  GEU = 7;
function emit(p) {
  const code = [],
    labels = [],
    jumps = [],
    data = new Map();
  const at = { line: 1, column: 1 };
  if (Math.max(p.layout.words, p.inputs.length, p.outputs.length, p.states.length) > 512)
    fail(at, 'RV32 supports at most 512 words in each buffer.');
  let op = at;
  function put(word) {
    if (code.length >= 131072)
      fail(op, 'RV32 code exceeds 512 KiB. Reduce the tensor size or use the C backend.');
    code.push(word >>> 0);
  }
  const rr = (d, a, b, f = 0, h = 0) =>
    put((h << 25) | (b << 20) | (a << 15) | (f << 12) | (d << 7) | 0x33);
  const imm = (d, a, n, f = 0) => put((n << 20) | (a << 15) | (f << 12) | (d << 7) | 0x13);
  const sub = (d, a, b) => rr(d, a, b, 0, 32);
  const mul = (d, a, b) => rr(d, a, b, 0, 1);
  const li = (d, n) => {
    if (n >= -2048 && n <= 2047) return imm(d, Z, n);
    put(((n + 2048) & 0xfffff000) | (d << 7) | 0x37);
    imm(d, d, n);
  };
  const lw = (d, a, n) => put((n << 20) | (a << 15) | (2 << 12) | (d << 7) | 3);
  const sw = (d, a, n) =>
    put(((n & 0xfe0) << 20) | (d << 20) | (a << 15) | (2 << 12) | ((n & 31) << 7) | 0x23);
  function branch(f, a, b, n) {
    if (n < -4096 || n > 4094 || n % 4) throw Error('Invalid branch distance.');
    put(
      ((n & 4096) << 19) |
        ((n & 2016) << 20) |
        (b << 20) |
        (a << 15) |
        (f << 12) |
        ((n & 30) << 7) |
        ((n & 2048) >> 4) |
        0x63,
    );
  }
  const ret = () => put(0x8067);
  function requireTrue(f, a, b, error = op.line) {
    // Skip the fault return. State and output stores are deferred.
    branch(f, a, b, error >= -2048 && error <= 2047 ? 12 : 16);
    li(IN, error);
    ret();
  }
  function bounds(reg, lo, hi) {
    li(T, lo);
    requireTrue(GE, reg, T);
    li(T, hi);
    requireTrue(GE, T, reg);
  }
  function width(reg, t) {
    if (t !== 'i32') bounds(reg, ...ranges.get(t));
  }
  function clamp(reg, lo, hi) {
    li(T, lo);
    branch(GE, reg, T, 8);
    imm(reg, T, 0);
    if (hi !== undefined) {
      li(T, hi);
      branch(GE, T, reg, 8);
      imm(reg, T, 0);
    }
  }
  function addChecked(minus = false) {
    // Signed overflow changes the expected direction of the comparison.
    if (minus) sub(D, A, B);
    else rr(D, A, B);
    rr(X, D, A, 2);
    rr(Y, minus ? Z : B, minus ? B : Z, 2);
    requireTrue(EQ, X, Y);
  }
  const get = (reg, r, k = 0) => {
    if (data.has(r.i)) li(reg, data.get(r.i)[k]);
    else lw(reg, MEM, 4 * (p.layout.slot[r.i] + k));
  };
  const set = (reg, r, k = 0) => sw(reg, MEM, 4 * (p.layout.slot[r.i] + k));
  function track(o) {
    // Signed 64-bit total X:Y = old*(n-1) + sample + carry.
    // Its magnitude's high word is below n, so 32 division steps suffice.
    const [input, carry] = o.args;
    get(A, o.to);
    li(B, o.n - 1);
    mul(Y, A, B);
    rr(X, A, B, 1, 1);
    for (const arg of [input, carry]) {
      get(A, arg);
      rr(Y, Y, A);
      rr(B, Y, A, 3);
      rr(X, X, B);
      imm(A, A, 0x41f, 5);
      rr(X, X, A);
    }
    imm(U, X, 0x41f, 5);
    rr(Y, Y, U, 4);
    rr(X, X, U, 4);
    sub(Y, Y, U);
    imm(A, Y, 1, 3);
    rr(A, A, U, 7);
    rr(X, X, A);
    li(B, o.n);
    li(V, 32);
    const begin = code.length;
    imm(A, Y, 31, 5);
    imm(Y, Y, 1, 1);
    imm(X, X, 1, 1);
    rr(X, X, A, 6);
    branch(LTU, X, B, 12);
    sub(X, X, B);
    imm(Y, Y, 1);
    imm(V, V, -1);
    branch(NE, V, Z, (begin - code.length) * 4);
    rr(D, Y, U, 4);
    sub(D, D, U);
    rr(X, X, U, 4);
    sub(X, X, U);
    set(X, carry);
    set(D, o.to);
  }
  for (const ptr of [IN, OUT, STATE, MEM]) {
    requireTrue(NE, ptr, Z, -2);
    imm(T, ptr, 3, 7);
    requireTrue(EQ, T, Z, -2);
  }
  li(T, p.layout.words);
  requireTrue(GEU, SIZE, T, -3);
  li(FUEL, 1000000);
  for (const o of p.ops) {
    op = o;
    labels.push(code.length);
    const { to, args } = o,
      [a, b, c] = args;
    const unsupported = () =>
      fail(
        o,
        'RV32 requires integer kernels without trace. Unsupported operation ' +
          o.op +
          '. Try rai c instead.',
      );
    if ((to && to.type !== 'i32') || args.some((r) => r.type !== 'i32')) unsupported();
    li(T, o.cost ?? to?.count ?? 1);
    requireTrue(GEU, FUEL, T);
    sub(FUEL, FUEL, T);
    if (o.op === 'data' && p.layout.constants[to.i]) {
      data.set(to.i, o.values);
      continue;
    }
    if (o.op === 'data' || o.op === 'pack') {
      for (let j = 0; j < to.count; j++) {
        if (o.op === 'data') li(A, o.values[j]);
        else get(A, args[j]);
        set(A, to, j);
      }
      continue;
    }
    if (o.op === 'track') {
      track(o);
      continue;
    }
    if (o.op === 'matmul' || o.op === 'conv1d') {
      for (const r of [a, b])
        for (let j = 0; j < r.count; j++) {
          get(A, r, j);
          width(A, 'i8');
        }
      // k <= 4096 and each product fits 15 magnitude bits.
      const conv = o.op === 'conv1d';
      for (let j = 0; j < (to.count || 1); j++) {
        li(D, 0);
        for (let k = 0; k < (conv ? o.width : o.k); k++) {
          get(A, a, conv ? j * o.stride + k : Math.floor(j / o.cols) * o.k + k);
          get(B, b, conv ? k : k * o.cols + (j % o.cols));
          mul(X, A, B);
          rr(D, D, X);
        }
        set(D, to, j);
      }
      continue;
    }
    if (o.op === 'maxpool1d') {
      for (let j = 0; j < to.count; j++) {
        get(D, a, j * o.stride);
        for (let k = 1; k < o.width; k++) {
          get(A, a, j * o.stride + k);
          branch(GE, D, A, 8);
          imm(D, A, 0);
        }
        set(D, to, j);
      }
      continue;
    }
    if (o.op === 'transpose') {
      for (let i = 0; i < o.rows; i++)
        for (let j = 0; j < o.cols; j++) {
          get(A, a, i * o.cols + j);
          set(A, to, j * o.rows + i);
        }
      continue;
    }
    if (o.op === 'bias' || (o.op === 'relu' && a.shape)) {
      for (let i = 0; i < a.count; i++) {
        get(A, a, i);
        if (o.op === 'bias') {
          get(B, b, i);
          addChecked();
        } else {
          imm(D, A, 0);
          clamp(D, 0);
        }
        set(D, to, i);
      }
      continue;
    }
    if (a) get(A, a);
    if (b) get(B, b);
    if (c) get(C, c);
    switch (o.op) {
      case 'read':
      case 'load': {
        const read = o.op === 'read';
        lw(D, read ? IN : STATE, 4 * o.index);
        width(D, (read ? p.inputs : p.states)[o.index].type);
        break;
      }
      case 'lit':
        li(D, o.value);
        break;
      case 'store':
        width(A, o.width);
        imm(D, A, 0);
        break;
      case 'cast':
      case 'raw':
        imm(D, A, 0);
        break;
      case 'check':
        requireTrue(NE, A, Z);
        continue;
      case 'count':
        bounds(A, 0, 1024);
        continue;
      case 'jmp':
      case 'jz':
      case 'jnz':
        if (o.op !== 'jmp') branch(o.op === 'jz' ? NE : EQ, A, Z, 8);
        jumps.push([code.length, o.target]);
        put(0);
        continue;
      case 'bool':
        rr(D, Z, A, 3);
        break;
      case 'not':
        imm(D, A, 1, 3);
        break;
      case 'neg':
        li(T, -2147483648);
        requireTrue(NE, A, T);
        sub(D, Z, A);
        break;
      case '+':
      case '-':
        addChecked(o.op === '-');
        break;
      case '*':
        mul(D, A, B);
        rr(X, A, B, 1, 1);
        imm(Y, D, 0x41f, 5);
        requireTrue(EQ, X, Y);
        break;
      case '/':
      case '%':
        requireTrue(NE, B, Z);
        if (o.op === '/') {
          li(T, -2147483648);
          branch(NE, A, T, op.line <= 2047 ? 20 : 24);
          li(T, -1);
          requireTrue(NE, B, T);
        }
        rr(D, A, B, o.op === '/' ? 4 : 6, 1);
        break;
      case 'mac8':
        width(B, 'i8');
        width(C, 'i8');
        mul(B, B, C);
        addChecked();
        break;
      case 'sat8':
        imm(D, A, 0);
        clamp(D, 0, 255);
        break;
      case 'sat_i8':
        imm(D, A, 0);
        clamp(D, -128, 127);
        break;
      case 'relu':
        imm(D, A, 0);
        clamp(D, 0);
        break;
      case '==':
      case '!=':
        rr(D, A, B, 4);
        if (o.op === '==') imm(D, D, 1, 3);
        else rr(D, Z, D, 3);
        break;
      case '<':
      case '>=':
        rr(D, A, B, 2);
        if (o.op === '>=') imm(D, D, 1, 4);
        break;
      case '>':
      case '<=':
        rr(D, B, A, 2);
        if (o.op === '<=') imm(D, D, 1, 4);
        break;
      case 'band':
      case 'bor':
      case 'bxor':
        width(A, 'u16');
        width(B, 'u16');
        rr(D, A, B, { band: 7, bor: 6, bxor: 4 }[o.op]);
        break;
      case 'shl':
      case 'shr':
        width(A, 'u16');
        bounds(B, 0, 15);
        rr(D, A, B, o.op === 'shl' ? 1 : 5);
        if (o.op === 'shl') {
          imm(D, D, 16, 1);
          imm(D, D, 16, 5);
        }
        break;
      case 'at':
        bounds(B, 0, a.count - 1);
        if (data.has(a.i)) {
          for (let j = 0; j < a.count; j++) {
            li(X, j);
            const val = data.get(a.i)[j];
            branch(NE, X, B, val >= -2048 && val <= 2047 ? 8 : 12);
            li(D, val);
          }
        } else {
          imm(X, B, 2, 1);
          rr(X, X, MEM);
          lw(D, X, p.layout.slot[a.i] * 4);
        }
        break;
      case 'sum':
        li(D, 0);
        for (let j = 0; j < a.count; j++) {
          imm(A, D, 0);
          get(B, a, j);
          addChecked();
        }
        break;
      case 'argmax':
        li(D, 0);
        for (let j = 1; j < a.count; j++) {
          get(B, a, j);
          branch(GE, A, B, j <= 2047 ? 12 : 16);
          imm(A, B, 0);
          li(D, j);
        }
        break;
      default:
        unsupported();
    }
    set(D, to);
  }
  labels.push(code.length);
  for (const [pc, target] of jumps) {
    const n = (labels[target] - pc) * 4;
    if (!Number.isInteger(n) || n % 4 || Math.abs(n) >= 1048576) throw Error('Invalid RV32 jump.');
    code[pc] =
      (((n & 0x100000) << 11) | ((n & 0x7fe) << 20) | ((n & 0x800) << 9) | (n & 0xff000) | 0x6f) >>>
      0;
  }
  for (const [base, ports] of [
    [OUT, p.outputs],
    [STATE, p.states],
  ])
    ports.forEach((x, i) => {
      get(D, x.r);
      sw(D, base, i * 4);
    });
  li(IN, 0);
  ret();
  const bytes = Buffer.alloc(code.length * 4);
  code.forEach((w, i) => bytes.writeUInt32LE(w, i * 4));
  return bytes;
}

// A relocatable ELF function with immediate constants, relative branches and no imports.
function object(text) {
  const names = Buffer.from('\0.text\0.symtab\0.strtab\0.shstrtab\0.note.GNU-stack\0');
  const strings = Buffer.from('\0rai_rv32_tick\0');
  const base = 52,
    sym = base + text.length,
    str = sym + 32,
    shstr = str + strings.length;
  const table = (shstr + names.length + 3) & ~3;
  const file = Buffer.alloc(table + 6 * 40);
  const u16 = (at, n) => file.writeUInt16LE(n, at),
    u32 = (at, n) => file.writeUInt32LE(n, at);
  file.set([0x7f, 69, 76, 70, 1, 1, 1]);
  u16(16, 1);
  u16(18, 243);
  u32(20, 1);
  u32(32, table);
  u16(40, 52);
  u16(46, 40);
  u16(48, 6);
  u16(50, 4);
  text.copy(file, base);
  strings.copy(file, str);
  names.copy(file, shstr);
  u32(sym + 16, 1);
  u32(sym + 24, text.length);
  file[sym + 28] = 0x12;
  u16(sym + 30, 1);
  function section(i, name, type, flags, offset, size, align, link = 0, info = 0, entry = 0) {
    [names.indexOf(name + '\0'), type, flags, 0, offset, size, link, info, align, entry].forEach(
      (n, j) => u32(table + i * 40 + j * 4, n),
    );
  }
  section(1, '.text', 1, 6, base, text.length, 4);
  section(2, '.symtab', 2, 0, sym, 32, 4, 3, 1, 16);
  section(3, '.strtab', 3, 0, str, strings.length, 1);
  section(4, '.shstrtab', 3, 0, shstr, names.length, 1);
  section(5, '.note.GNU-stack', 1, 0, base, 0, 1);
  return file;
}
function assembly(text) {
  const lines = [
    '.section .text.rai_rv32_tick,"ax",@progbits',
    '.balign 4',
    '.global rai_rv32_tick',
    '.type rai_rv32_tick, @function',
    'rai_rv32_tick:',
  ];
  for (let i = 0; i < text.length; i += 4)
    lines.push('  .word 0x' + text.readUInt32LE(i).toString(16).padStart(8, '0'));
  return lines.concat('.size rai_rv32_tick, .-rai_rv32_tick', '').join('\n');
}
function generate(p, format = 'o') {
  const text = emit(p);
  if (!['o', 'S', 'bin'].includes(format)) throw Error('Use .o, .S or .bin for RV32.');
  return {
    textBytes: text.length,
    bytes: format === 'o' ? object(text) : format === 'S' ? assembly(text) : text,
  };
}
module.exports = { generate };
