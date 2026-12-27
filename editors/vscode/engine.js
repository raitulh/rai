const Rai=(()=>{const mods=Object.create(null), cache=Object.create(null);cache["./package.json"]={"version":"0.10.0-alpha.1"};
mods["./parser"] = (module,require)=>{
'use strict';
class RaiError extends Error {
  constructor(at, msg) {
    super(msg);
    this.name = 'RaiError';
    this.line = at.line;
    this.column = at.column;
    if (at.module) this.module = at.module;
  }
  report(s) {
    return (
      (this.module ? this.module + '.rai · ' : '') +
      'Line ' +
      this.line +
      ', column ' +
      this.column +
      ' · ' +
      this.message +
      '\n' +
      s.split(/\r\n?|\n/)[this.line - 1] +
      '\n' +
      ' '.repeat(this.column - 1) +
      '^'
    );
  }
}
function fail(at, m) {
  throw new RaiError(at, m);
}
const aliases = new Map(
  Object.entries({
    print: 'show',
    ব্যবহার: 'use',
    গঠন: 'struct',
    তালিকা: 'enum',
    ইনপুট: 'input',
    আউটপুট: 'output',
    স্মৃতি: 'state',
    মসৃণ: 'track',
    ধাপে: 'over',
    ধরি: 'let',
    বদলাও: 'set',
    দেখাও: 'show',
    ধাপ: 'trace',
    প্রতি: 'every',
    যদি: 'if',
    নাহলে: 'else',
    বার: 'repeat',
    হিসেবে: 'as',
    ফাংশন: 'fn',
    যাচাই: 'check',
    সত্য: 'true',
    মিথ্যা: 'false',
    এবং: 'and',
    অথবা: 'or',
    না: 'not',
  }).map(([a, b]) => [a.normalize('NFC'), b]),
);
const keys = new Set(aliases.values());
const units = new Map(
  Object.entries({
    mm: ['mm', 1],
    cm: ['mm', 10],
    m: ['mm', 1000],
    us: ['us', 1],
    ms: ['us', 1000],
    s: ['us', 1000000],
    mV: ['mV', 1],
    V: ['mV', 1000],
    deg: ['deg', 1],
    pct: ['pct', 1],
  }),
);
function lex(src) {
  if (typeof src !== 'string') throw new TypeError('Source must be a string');
  if (src.length > 192000) fail({ line: 1, column: 1 }, 'Source exceeds 192,000 characters.');
  const pattern =
    /#[^\r\n]*|\r\n?|\n|[^\S\r\n]+|[0-9০-৯]+(?:\.[0-9০-৯]+)?(?:[a-zA-Z]+)?|[\p{L}_][\p{L}\p{M}\p{N}_]*|=>|==|!=|>=|<=|[-+*/%(),{}[\].:=<>;]|./guy;
  let line = 1,
    base = 0;
  const out = [];
  for (const m of src.matchAll(pattern)) {
    let raw = m[0],
      k = raw,
      t = 'op',
      at = { line, column: m.index - base + 1, start: m.index, end: m.index + raw.length };
    if (/[\u202a-\u202e\u2066-\u2069]/.test(raw)) fail(at, 'Remove bidirectional controls.');
    if (/^[\r\n]/.test(raw)) {
      k = '\n';
      t = 'line';
      base = at.end;
      line++;
    } else if (/^\s/.test(raw)) continue;
    else if (raw[0] === '#') t = 'comment';
    else if (/^[0-9০-৯]/.test(raw)) {
      const s = raw.replace(/[০-৯]/g, (d) => d.charCodeAt(0) - 0x9e6),
        u = s.match(/[a-zA-Z]+$/)?.[0] || '';
      if (u && !units.has(u))
        fail(at, 'Unknown unit ' + u + '. Try cm, mm, ms, us, V, mV, pct or deg.');
      const [dim, scale] = units.get(u) || ['', 1];
      let n = Number(s.slice(0, s.length - u.length)) * scale;
      if (dim && !Number.isInteger(n)) {
        if (Math.abs(n - Math.round(n)) > 1e-8) fail(at, 'Use a whole number of ' + dim + '.');
        n = Math.round(n);
      }
      if (!Number.isFinite(n)) fail(at, 'Number is too large.');
      Object.assign(at, { num: n, dim, real: s.includes('.') && !dim });
      t = k = 'numlit';
    } else if (/^[\p{L}_]/u.test(raw)) {
      k = raw.normalize('NFC');
      k = aliases.get(k) || k;
      t = keys.has(k) ? 'key' : 'name';
    } else if (!'-+*/%(),{}[].:=<>;!'.includes(raw[0]) || raw === '!')
      fail(at, 'Unexpected character ' + JSON.stringify(raw) + '.');
    out.push({ ...at, t, k, raw });
  }
  out.push({
    line,
    column: src.length - base + 1,
    t: 'end',
    k: null,
    raw: '',
    start: src.length,
    end: src.length,
  });
  return out;
}
const precedence = new Map(
  [['or'], ['and'], ['==', '!='], ['>', '<', '>=', '<='], ['+', '-'], ['*', '/', '%']].flatMap(
    (a, i) => a.map((x) => [x, i + 1]),
  ),
);
function parse(src) {
  const ts = lex(src).filter((t) => t.t !== 'comment');
  let pos = 0,
    depth = 0;
  const here = () => ts[pos],
    key = () => here().k,
    take = () => ts[pos++],
    eat = (k) => key() === k && take();
  function expect(k) {
    return eat(k) || fail(here(), 'Expected “' + k + '”.');
  }
  function name() {
    return here().t === 'name' ? take().k : fail(here(), 'Expected a name.');
  }
  function enter() {
    if (++depth > 90) fail(here(), 'Too much nesting.');
  }
  function lines() {
    while (eat('\n')) {}
  }
  function list(end, read) {
    const arr = [];
    lines();
    if (eat(end)) return arr;
    do {
      lines();
      arr.push(read());
      lines();
    } while (eat(','));
    expect(end);
    return arr;
  }
  function atom() {
    const at = here(),
      op = key();
    if (at.t === 'numlit' || op === 'true' || op === 'false') {
      take();
      return {
        kind: 'num',
        at,
        value: at.num ?? Number(op === 'true'),
        real: at.real,
        dim: at.dim || '',
      };
    }
    if (eat('-') || eat('not')) return { kind: 'unary', at, op, x: expr(7) };
    if (eat('(')) {
      const a = expr();
      expect(')');
      return a;
    }
    if (eat('[')) return { kind: 'array', at, args: list(']', expr) };
    let id = name();
    if (eat('.')) {
      const member = name();
      if (key() !== '(') return { kind: 'member', id, member, at };
      id += '.' + member;
    }
    if (eat('(')) return { kind: 'call', id, at, args: list(')', expr) };
    return { kind: 'ref', id, at };
  }
  function expr(min = 1) {
    enter();
    let a = atom();
    while (precedence.get(key()) >= min) {
      const at = take();
      a = { kind: 'binary', op: at.k, at, a, b: expr(precedence.get(at.k) + 1) };
    }
    depth--;
    return a;
  }
  function block() {
    lines();
    expect('{');
    enter();
    const body = sequence();
    expect('}');
    depth--;
    return body;
  }
  function stmt() {
    const at = here(),
      kind = key();
    if (eat('use')) return { kind, at, id: name() };
    if (eat('struct') || eat('enum')) {
      const id = name();
      expect('{');
      const fields = list('}', name);
      if (!fields.length || fields.length > 64 || new Set(fields).size !== fields.length)
        fail(at, 'Choose 1 to 64 distinct member names.');
      return { kind, at, id, fields };
    }
    if (eat('track')) {
      const id = name();
      expect('=');
      const x = expr();
      expect('over');
      const n = here();
      if (n.t !== 'numlit' || n.real || n.dim || n.num < 1 || n.num > 1024)
        fail(n, 'Use a smoothing window from 1 to 1024.');
      take();
      return { kind, id, at, x, n: n.num };
    }
    if (eat('every')) {
      const t = here();
      if (t.dim !== 'us' || t.num < 1 || t.num > 2147483647)
        fail(t, 'Choose a positive interval such as 10ms.');
      take();
      return { kind, at, us: t.num, body: block() };
    }
    if (at.t === 'name' && ts[pos + 1].k === '=') {
      const id = name();
      take();
      return { kind: 'assign', at, id, x: expr() };
    }
    if (eat('input') || eat('output') || eat('state') || eat('let') || eat('set')) {
      const id = name(),
        type = kind !== 'set' && eat(':') ? name() : null;
      expect('=');
      return { kind, at, id, type, x: expr() };
    }
    if (eat('trace') || eat('show') || eat('check')) {
      const start = here().start,
        x = expr();
      return { kind, at, x, label: kind === 'show' ? '' : src.slice(start, ts[pos - 1].end) };
    }
    if (eat('if')) {
      const x = expr(),
        yes = block(),
        saved = pos;
      lines();
      let no = [];
      if (eat('else')) no = block();
      else pos = saved;
      return { kind, at, x, yes, no };
    }
    if (eat('repeat')) {
      const x = expr(),
        id = eat('as') ? name() : null;
      return { kind, at, x, id, body: block() };
    }
    if (eat('fn')) {
      const id = name();
      expect('(');
      const params = list(')', name);
      if (new Set(params).size !== params.length) fail(at, 'Use distinct parameters.');
      expect('=>');
      return { kind, at, id, params, x: expr() };
    }
    fail(at, 'Try print 6 * 7 or input sample = 80.');
  }
  function sequence() {
    const list = [];
    while (key() !== null && key() !== '}') {
      if (eat('\n') || eat(';')) continue;
      list.push(stmt());
      if (!['\n', ';', null, '}'].includes(key())) fail(here(), 'Start another line here.');
    }
    return list;
  }
  const body = sequence();
  if (key() !== null) fail(here(), 'Extra closing brace.');
  return body;
}
// A conservative formatter preserves line boundaries, punctuation, comments and spelling.
function format(s) {
  parse(s);
  let indent = 0,
    buf = [],
    line = [];
  function flush() {
    if (!line.length) return;
    const pad = Math.max(0, indent - (line[0].k === '}' || line[0].k === ']' ? 1 : 0));
    let str = '',
      prev = '',
      unary = false;
    for (const [index, t] of line.entries()) {
      const k = t.k;
      const minus =
        k === '-' &&
        (precedence.has(prev) ||
          ['', '=', '(', '[', ',', '=>', 'show', 'trace', 'check', 'not', 'if'].includes(prev));
      const space =
        str &&
        ![')', ']', ',', ':', ';', '.'].includes(k) &&
        !['(', '[', '.'].includes(prev) &&
        !unary &&
        !(k === '(' && line[index - 1]?.t === 'name');
      str += (space ? ' ' : '') + t.raw.trimEnd();
      if (['{', '['].includes(k)) indent++;
      if (['}', ']'].includes(k)) indent--;
      prev = k;
      unary = minus;
    }
    buf.push('    '.repeat(pad) + str);
    line = [];
  }
  for (const t of lex(s)) {
    if (t.t === 'end' || t.t === 'line') flush();
    else line.push(t);
  }
  const out = buf.join('\n') + '\n';
  const sig = (x) =>
    lex(x)
      .filter((t) => !['line', 'comment'].includes(t.t))
      .map((t) => t.raw);
  if (JSON.stringify(sig(s)) !== JSON.stringify(sig(out)))
    throw Error('Formatting changed tokens.');
  parse(out);
  return out;
}
module.exports = { lex, parse, format, RaiError, fail, units };

};
mods["./layout"] = (module,require)=>{
'use strict';
const { fail } = require('./parser');
// Non-overlapping live intervals can share slots in the native register array.
// Whole tensors are kept contiguous. Endpoints at the same instruction overlap.
function layout(p, options) {
  if (options.optimize !== undefined && typeof options.optimize !== 'boolean')
    throw new TypeError('optimize must be boolean.');
  // Each data instruction creates a unique immutable tensor. Keep its logical
  // register for the VM and debugger, but omit it from native live intervals.
  const optimized = options.optimize !== false;
  const constants = Object.create(null);
  const owners = Object.create(null),
    pool = new Map();
  let constantBytes = 0,
    savedConstantBytes = 0;
  if (optimized)
    for (const op of p.ops) {
      if (op.op !== 'data') continue;
      const compact = op.to.type === 'i32' && op.values.every((x) => x >= -128 && x <= 127);
      constants[op.to.i] = compact ? 'i8' : op.to.type;
      // Consumers carry the shape. Identical typed tables share storage.
      const key =
        constants[op.to.i] + ':' + op.values.map((x) => (Object.is(x, -0) ? '-0' : x)).join(',');
      const bytes = op.to.count * (compact ? 1 : 4);
      if (pool.has(key)) savedConstantBytes += bytes;
      else {
        pool.set(key, op.to.i);
        constantBytes += bytes;
      }
      owners[op.to.i] = pool.get(key);
    }
  const cap = options.maxConstantBytes;
  if (cap !== undefined) {
    if (!Number.isSafeInteger(cap) || cap < 0)
      throw new TypeError('Use a non-negative integer constant budget.');
    if (constantBytes > cap)
      fail(
        { line: 1, column: 1 },
        'Kernel needs ' + constantBytes + ' constant bytes. Budget is ' + cap + '.',
      );
  }
  const ranges = new Map(),
    loops = [];
  function touch(r, pc) {
    if (!r || constants[r.i]) return;
    let t = ranges.get(r.i);
    if (!t) ranges.set(r.i, (t = { id: r.i, size: r.count || 1, first: pc }));
    t.last = pc;
  }
  p.ops.forEach((o, i) => {
    touch(o.to, i);
    for (const arg of o.args) touch(arg, i);
    if (o.op === 'jmp' && o.target < i) loops.push([o.target, i]);
  });
  for (const x of [...p.states, ...p.outputs]) touch(x.r, p.ops.length);
  // Values originating outside a loop stay live across its back edge.
  const until = [],
    free = [],
    slot = Object.create(null);
  let end = 0;
  function release(t) {
    let i = 0;
    const base = slot[t.id];
    while (i < free.length && free[i].start < base) i++;
    let stop = base + t.size;
    if (free[i]?.start === stop) stop = free.splice(i, 1)[0].end;
    if (i && free[i - 1].end === base) free[i - 1].end = stop;
    else free.splice(i, 0, { start: base, end: stop });
  }
  let cursor = 0;
  for (const t of ranges.values()) {
    for (const [start, stop] of loops)
      if (t.first < start && t.last >= start) t.last = Math.max(t.last, stop);
    while (cursor < t.first) {
      for (const done of until[cursor] || []) release(done);
      cursor++;
    }
    const i = free.findIndex((b) => b.end - b.start >= t.size);
    if (i < 0) {
      slot[t.id] = end;
      end += t.size;
    } else {
      const b = free[i];
      slot[t.id] = b.start;
      b.start += t.size;
      if (b.start === b.end) free.splice(i, 1);
    }
    (until[t.last] ??= []).push(t);
  }
  const words = Math.max(1, end),
    scratchBytes = words * 4;
  if (options.maxScratchBytes !== undefined) {
    const budget = options.maxScratchBytes;
    if (!Number.isSafeInteger(budget) || budget < 0)
      throw new TypeError('Use a non-negative whole number of scratch bytes.');
    if (scratchBytes > budget)
      fail(
        { line: 1, column: 1 },
        'Kernel needs ' + scratchBytes + ' scratch bytes. Budget is ' + budget + '.',
      );
  }
  return {
    slot,
    words,
    scratchBytes,
    constants,
    constantBytes,
    owners,
    savedConstantBytes,
    optimized,
    originalBytes: Math.max(1, p.regs) * 4,
  };
}
module.exports = { layout };

};
mods["./modules"] = (module,require)=>{
'use strict';
const { parse, fail, RaiError } = require('./parser');
// These functions use the same parser and type checks as project code.
const library = Object.freeze({
  robotics:
    [
      'use signal',
      'fn deadband(x, band) => relu(x - band) - relu(-x - band)',
      'fn slew(previous, goal, step) => previous + signal.clip(goal - previous, -step, step)',
      'fn left(speed, turn) => signal.clip(speed - turn, -255, 255)',
      'fn right(speed, turn) => signal.clip(speed + turn, -255, 255)',
      'fn gate(command, valid) => (valid == 1) * command',
      'fn proportional(goal, measured, gain, limit) => signal.clip((goal - measured) * gain, -limit, limit)',
    ].join('\n') + '\n',
  motion:
    'fn duty(clearance, stop) => sat8(raw(clearance - stop) / 2)\nfn enabled(valid, pwm) => (valid == 1) * pwm\n',
  signal:
    'fn clip(x, low, high) => low + relu(x - low) - relu(x - high)\nfn mean(a, b) => (a + b) / 2\n',
});
function link(ast, opts, builtins) {
  const order = [],
    loaded = new Set(),
    active = new Set(),
    imports = new Set();
  let chars = 0;
  function load(at, id) {
    if (active.has(id)) fail(at, 'Cyclic import: ' + [...active, id].join(' → '));
    if (loaded.has(id)) return;
    if (active.size >= 12 || loaded.size + active.size >= 32)
      fail(at, 'Limit imports to 32 modules and 12 nested levels.');
    if (id.length > 64) fail(at, 'Module names cannot exceed 64 characters.');
    const source = Object.hasOwn(library, id)
      ? library[id]
      : opts.modules && Object.hasOwn(opts.modules, id)
        ? opts.modules[id]
        : opts.loadModule?.(id);
    if (typeof source !== 'string')
      fail(at, 'Module “' + id + '” not found. Add modules/' + id + '.rai.');
    if ((chars += source.length) > 192000) fail(at, 'Imported source exceeds 192,000 characters.');
    active.add(id);
    try {
      const nodes = parse(source);
      // Token positions stay local to the module for accurate diagnostics.
      walk(nodes, (n) => {
        if (n.at) n.at.module = id;
      });
      visit(nodes, id);
    } catch (e) {
      if (e instanceof RaiError && !e.module) e.module = id;
      throw e;
    }
    active.delete(id);
    loaded.add(id);
  }
  function walk(nodes, callback) {
    const stack = nodes.slice();
    while (stack.length) {
      const n = stack.pop();
      callback(n);
      for (const key of ['x', 'a', 'b']) if (n[key]) stack.push(n[key]);
      for (const key of ['args', 'yes', 'no', 'body'])
        if (n[key]) for (const x of n[key]) stack.push(x);
    }
  }
  function visit(nodes, unit) {
    const local = new Set(),
      allowed = unit ? new Set() : imports;
    let started = false;
    for (const n of nodes) {
      if (n.kind === 'use') {
        if (started) fail(n.at, 'Place use declarations at the beginning of a file.');
        if (allowed.has(n.id) || builtins.has(n.id))
          fail(n.at, 'Duplicate or reserved module name ' + n.id + '.');
        load(n.at, n.id);
        allowed.add(n.id);
        continue;
      }
      started = true;
      if (unit && n.kind !== 'fn')
        fail(n.at, 'A library may contain only use and fn declarations.');
      walk([n], (e) => {
        if (e.kind === 'use') fail(e.at, 'Use modules at the beginning of a file.');
        if (e.kind !== 'call') return;
        const dot = e.id.indexOf('.');
        if (dot >= 0) {
          const owner = e.id.slice(0, dot);
          if (!allowed.has(owner))
            fail(e.at, 'Add “use ' + owner + '” before calling ' + e.id + '.');
        } else if (unit && !builtins.has(e.id)) {
          if (!local.has(e.id))
            fail(e.at, 'Declare ' + e.id + ' before calling it in ' + unit + '.');
          e.id = unit + '.' + e.id;
        }
      });
      if (unit) {
        if (builtins.has(n.id) || allowed.has(n.id)) fail(n.at, 'Reserved name ' + n.id + '.');
        local.add(n.id);
        n.id = unit + '.' + n.id;
      }
      order.push(n);
    }
  }
  visit(ast, null);
  return { body: order, imports, modules: [...loaded] };
}
module.exports = { link, library };

};
mods["./math"] = (module,require)=>{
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

};
mods["./compiler"] = (module,require)=>{
'use strict';
const { link } = require('./modules');
const { layout } = require('./layout');
const { parse, fail } = require('./parser');
const { ranges, promoted, fit, encode, decode, math } = require('./math');
const arity = new Map(
  Object.entries({
    f32: 1,
    q16: 1,
    i32: 1,
    raw: 1,
    mac8: 3,
    sat_i8: 1,
    sat8: 1,
    band: 2,
    bor: 2,
    bxor: 2,
    shl: 2,
    shr: 2,
    conv1d: 3,
    maxpool1d: 3,
    transpose: 1,
    dense: 3,
    add_bias: 2,
    softmax: 1,
    half: 1,
    quantize: 2,
    dequantize: 2,
    dot8: 2,
    matmul: 2,
    relu: 1,
    at: 2,
    len: 1,
    argmax: 1,
    sum: 1,
  }),
);
function similar(x, y) {
  if (x === y) return false;
  if (x.toLowerCase() === y.toLowerCase()) return true;
  if (Math.min(x.length, y.length) < 3 || Math.abs(x.length - y.length) > 1) return false;
  let i = 0;
  while (i < x.length && x[i] === y[i]) i++;
  if (x.length === y.length)
    return (
      x.slice(i + 1) === y.slice(i + 1) ||
      (x[i] === y[i + 1] && x[i + 1] === y[i] && x.slice(i + 2) === y.slice(i + 2))
    );
  return x.length > y.length ? x.slice(i + 1) === y.slice(i) : x.slice(i) === y.slice(i + 1);
}
function compile(src, options = {}) {
  const { body: ast, imports, modules } = link(parse(src), options, arity),
    records = new Map(),
    enums = new Map(),
    inputs = [],
    states = [],
    outputs = [],
    ops = [],
    warnings = [],
    functions = new Map();
  let regs = 0,
    depth = 0,
    budget = 50000,
    periodUs = 0,
    conditional = 0,
    callSite;
  const scalar = (r, at) => {
    if (r.fields) fail(at, 'Select a struct field with a dot.');
    if (r.shape) fail(at, 'Select a lane with at(vector, index) or use a reduction.');
    return r;
  };
  const integer = (r, at) => {
    scalar(r, at);
    if (r.type !== 'i32' || r.dim) fail(at, 'An integer without units is required.');
    return r;
  };
  function alloc(at, type = 'i32', dim = '', shape = null) {
    const count = shape ? shape.reduce((a, b) => a * b, 1) : 1;
    if (count > 4096 || regs + count > 32768) fail(at, 'Register or tensor limit exceeded.');
    const r = { i: regs, type, dim, ...(shape ? { shape, count } : {}) };
    regs += count;
    return r;
  }
  function emit(at, op, to, args = [], more = {}) {
    if (ops.length >= 8192) fail(at, 'More than 8,192 instructions.');
    const pos = at.module && callSite ? callSite : at;
    const row = { op, line: pos.line, column: pos.column, to, args, ...more };
    ops.push(row);
    return row;
  }
  function literal(at, n, t = 'i32', dim = '') {
    const r = alloc(at, t, dim);
    r.value = fit(n, t, at);
    emit(at, 'lit', r, [], { value: r.value });
    return r;
  }
  function compute(at, op, args, type = 'i32', dim = '') {
    const r = alloc(at, type, dim);
    if (args.every((x) => x.value !== undefined) && !conditional)
      r.value = math(op, args[0]?.value, args[1]?.value, args[2]?.value, type, args[0].type, at);
    emit(at, op, r, args);
    return r;
  }
  function same(at, a, b) {
    scalar(a, at);
    scalar(b, at);
    if (a.type !== b.type)
      fail(at, 'Mixed numeric types. Convert explicitly using f32(), q16() or i32().');
    if (a.dim !== b.dim)
      fail(at, 'Incompatible units ' + (a.dim || 'scalar') + ' and ' + (b.dim || 'scalar') + '.');
  }
  function assign(at, r, x, t) {
    same(at, r, x);
    if (x.value !== undefined) fit(x.value, t, at);
    emit(at, 'store', r, [x], { width: t });
  }
  function evaluate(n, env) {
    if (++depth > 128 || --budget < 0) fail(n.at, 'Expression too complex.');
    const r = lower(n, env);
    depth--;
    return r;
  }
  function lower(n, env) {
    const { at, kind, id, op } = n,
      ev = (x) => evaluate(x, env),
      read = (x) => scalar(ev(x), x.at);
    if (kind === 'num' || (kind === 'unary' && op === '-' && n.x.kind === 'num')) {
      const l = kind === 'num' ? n : n.x,
        v = kind === 'num' ? l.value : -l.value;
      return literal(at, l.real ? Math.fround(v) : v, l.real ? 'f32' : 'i32', l.dim);
    }
    if (kind === 'member') {
      const choices = enums.get(id);
      if (choices) {
        const i = choices.indexOf(n.member);
        if (i < 0) fail(at, 'Unknown variant ' + id + '.' + n.member + '.');
        return literal(at, i);
      }
      const value = env.get(id)?.r.fields?.get(n.member);
      if (!value) fail(at, 'Unknown field ' + id + '.' + n.member + '.');
      return value;
    }
    if (kind === 'ref') {
      if (!env.has(id)) {
        const hint = [...env.keys()].find((k) => similar(k, id));
        fail(
          at,
          'Unknown name “' +
            id +
            '”. ' +
            (hint ? 'Did you mean “' + hint + '”?' : 'Define it first.'),
        );
      }
      return env.get(id).r;
    }
    if (kind === 'unary') {
      const x = read(n.x);
      return op === '-' ? compute(at, 'neg', [x], x.type, x.dim) : compute(at, 'not', [x]);
    }
    if (kind === 'binary') {
      const a = read(n.a);
      if (op === 'and' || op === 'or') {
        const r = compute(at, 'bool', [a]);
        delete r.value;
        const jump = emit(at, op === 'and' ? 'jz' : 'jnz', null, [r]);
        conditional++;
        const b = read(n.b);
        conditional--;
        emit(at, 'bool', r, [b]);
        jump.target = ops.length;
        return r;
      }
      const b = read(n.b);
      if (op === '*' || op === '/') {
        if (a.type !== b.type) fail(at, 'Mixed types. Use explicit numeric conversion.');
        if ((op === '*' && a.dim && b.dim) || (op === '/' && b.dim && a.dim !== b.dim))
          fail(at, 'Unsupported combination of physical units.');
        return compute(at, op, [a, b], a.type, op === '*' ? a.dim || b.dim : b.dim ? '' : a.dim);
      }
      same(at, a, b);
      if (op === '%' && a.type !== 'i32') fail(at, 'Remainder needs integers.');
      return ['+', '-', '%'].includes(op)
        ? compute(at, op, [a, b], a.type, a.dim)
        : compute(at, op, [a, b]);
    }
    if (kind === 'array') {
      const matrix = n.args[0]?.kind === 'array',
        rows = matrix ? n.args : [n],
        cols = rows[0]?.args.length;
      if (
        !cols ||
        rows.some((row) => row.kind !== 'array' || row.args.length !== cols) ||
        rows.length * cols > 4096
      )
        fail(at, 'Use a rectangular tensor with 1 to 4096 lanes.');
      const shape = matrix ? [rows.length, cols] : [cols],
        flat = rows.flatMap((row) => row.args);
      const constant = flat.every(
        (x) => x.kind === 'num' || (x.kind === 'unary' && x.op === '-' && x.x.kind === 'num'),
      );
      if (constant) {
        const values = flat.map((x) => {
          const val = x.kind === 'num' ? x : x.x;
          if (val.dim) fail(val.at, 'Tensor lanes must be dimensionless.');
          return { value: x.kind === 'num' ? val.value : -val.value, real: !!val.real };
        });
        if (values.some((x) => x.real !== values[0].real))
          fail(at, 'Use one numeric type in a tensor. Write 1.0 for an f32 lane.');
        const type = values[0].real ? 'f32' : 'i32';
        const r = alloc(at, type, '', shape);
        emit(at, 'data', r, [], { values: values.map((x) => encode(x.value, type, at)) });
        return r;
      }
      const parts = flat.map(read);
      if (parts.some((x) => x.dim || x.type !== parts[0].type || !['i32', 'f32'].includes(x.type)))
        fail(at, 'Tensor lanes must all be unitless i32 or all f32.');
      const r = alloc(at, parts[0].type, '', shape);
      emit(at, 'pack', r, parts);
      return r;
    }
    const fn = functions.get(id),
      expected = fn?.params.length ?? records.get(id)?.length ?? arity.get(id);
    if (expected === undefined) fail(at, 'Unknown function ' + id + '.');
    if (n.args.length !== expected) fail(at, id + ' expects ' + expected + ' argument(s).');
    const args = n.args.map(ev),
      [a, b] = args;
    if (fn) {
      const prior = callSite;
      if (fn.at.module && !at.module) callSite = at;
      const result = evaluate(fn.x, new Map(fn.params.map((param, i) => [param, { r: args[i] }])));
      callSite = prior;
      return result;
    }
    if (records.has(id)) {
      const fields = new Map();
      records.get(id).forEach((key, i) => {
        const x = scalar(args[i], at);
        // Snapshot mutable scalar values. A field has no independent heap allocation.
        const copy = alloc(at, x.type, x.dim);
        assign(at, copy, x, x.type);
        fields.set(key, copy);
      });
      return { fields };
    }
    if (['i32', 'q16', 'f32', 'raw'].includes(id)) {
      scalar(a, at);
      if (id !== 'raw' && a.dim) fail(at, 'Use raw() to get the base-unit number first.');
      return compute(at, id === 'raw' ? 'raw' : 'cast', args, id === 'raw' ? a.type : id);
    }
    if (['half', 'quantize', 'dequantize'].includes(id)) {
      if (a.fields || a.dim || a.type !== (id === 'dequantize' ? 'i32' : 'f32'))
        fail(
          at,
          id + ' expects unitless ' + (id === 'dequantize' ? 'integer' : 'f32') + ' values.',
        );
      if (b) {
        scalar(b, at);
        if (b.type !== 'f32' || b.dim || b.value <= 0) fail(at, 'Use a positive f32 scale.');
      }
      const r = alloc(at, id === 'quantize' ? 'i32' : 'f32', '', a.shape);
      emit(at, id, r, args, { cost: (a.count || 1) * (id === 'half' ? 32 : 2) });
      return r;
    }
    if (id === 'transpose') {
      if (a.shape?.length !== 2) fail(at, 'transpose expects a matrix.');
      const [rows, cols] = a.shape;
      const r = alloc(at, a.type, '', [cols, rows]);
      emit(at, id, r, [a], { rows, cols });
      return r;
    }
    if (id === 'conv1d' || id === 'maxpool1d') {
      if (a.shape?.length !== 1) fail(at, id + ' expects a vector.');
      const conv = id === 'conv1d';
      if (conv && (b.shape?.length !== 1 || b.type !== a.type))
        fail(at, 'Use a kernel vector matching the signal type.');
      function size(x, name) {
        if (
          x.type !== 'i32' ||
          x.dim ||
          !Number.isInteger(x.value) ||
          x.value < 1 ||
          x.value > 4096
        )
          fail(at, name + ' must be a constant integer from 1 to 4096.');
        return x.value;
      }
      const width = conv ? b.count : size(b, 'Window'),
        stride = size(args[2], 'Stride');
      if (width > a.count) fail(at, 'Window exceeds the input length.');
      const count = 1 + Math.floor((a.count - width) / stride);
      const cost = count * width + (conv && a.type === 'i32' ? a.count + width : 0);
      if (cost > 1000000) fail(at, 'Reduce the window size or increase the stride.');
      const r = alloc(at, a.type, '', [count]);
      emit(at, id, r, conv ? [a, b] : [a], { width, stride, cost });
      return r;
    }
    if (id === 'softmax') {
      if (a.shape?.length !== 1 || a.type !== 'f32') fail(at, 'softmax expects an f32 vector.');
      const r = alloc(at, 'f32', '', a.shape);
      emit(at, id, r, args, { cost: a.count * 4 });
      return r;
    }
    function bias(x, v) {
      if (
        x.shape?.length !== 1 ||
        v.shape?.length !== 1 ||
        v.type !== x.type ||
        v.count !== x.count
      )
        fail(at, 'Bias must match the output vector width and type.');
      const r = alloc(at, x.type, '', x.shape);
      emit(at, 'bias', r, [x, v]);
      return r;
    }
    if (id === 'add_bias') return bias(a, b);
    if (['matmul', 'dot8', 'dense'].includes(id)) {
      if (id === 'dense' && (a.shape?.length !== 1 || b.shape?.length !== 2))
        fail(at, 'dense expects a vector, an input-by-output matrix and a bias vector.');
      if (a.type !== b.type || (id === 'dot8' && a.type !== 'i32'))
        fail(at, 'Use matching tensor types. dot8 accepts integer vectors only.');
      if (!a.shape || !b.shape || a.shape.at(-1) !== b.shape[0])
        fail(at, 'Tensor shapes must align.');
      const m = a.shape.length === 1 ? 1 : a.shape[0],
        k = b.shape[0],
        cols = b.shape[1] || 1;
      if (id === 'dot8' && (a.shape.length !== 1 || b.shape.length !== 1))
        fail(at, 'dot8 needs two vectors.');
      const outShape = a.shape.slice(0, -1).concat(b.shape.slice(1));
      const r = alloc(at, a.type, '', outShape.length ? outShape : null);
      emit(at, 'matmul', r, args, { m, k, cols, cost: m * k * cols });
      return id === 'dense' ? bias(r, args[2]) : r;
    }
    if (id === 'relu' && !a.shape && a.type === 'f32') return compute(at, 'relu', args, 'f32');
    if (['at', 'len', 'sum', 'argmax'].includes(id) || (id === 'relu' && a.shape)) {
      if (!a.shape) fail(at, 'Expected a vector or matrix.');
      if (id === 'len') return literal(at, a.count);
      if (id === 'at') {
        integer(b, at);
        if (b.value !== undefined && (b.value < 0 || b.value >= a.count))
          fail(at, 'Lane index outside tensor.');
      }
      const r = alloc(at, id === 'argmax' ? 'i32' : a.type, '', id === 'relu' ? a.shape : null);
      emit(at, id, r, args, { cost: id === 'at' ? 1 : a.count });
      return r;
    }
    args.forEach((x) => integer(x, at));
    return compute(at, id, args);
  }
  function block(body, env, top = false) {
    for (const n of body) {
      const { at, id } = n,
        read = (x) => scalar(evaluate(x, env), x.at),
        exists = () =>
          env.has(id) ||
          (arity.has(id) &&
            (n.kind === 'fn' ||
              n.kind === 'struct' ||
              ![
                'conv1d',
                'transpose',
                'maxpool1d',
                'half',
                'dense',
                'softmax',
                'quantize',
                'dequantize',
                'add_bias',
              ].includes(id))) ||
          functions.has(id) ||
          imports.has(id) ||
          records.has(id) ||
          enums.has(id);
      const kind = n.kind === 'assign' ? (env.has(id) ? 'set' : 'let') : n.kind;
      if (kind === 'struct' || kind === 'enum') {
        if (!top || periodUs) fail(at, 'Declare types at file scope.');
        if (exists()) fail(at, id + ' is already defined.');
        (kind === 'struct' ? records : enums).set(id, n.fields);
        continue;
      }
      if (kind === 'every') {
        if (!top || periodUs || body.at(-1) !== n)
          fail(at, 'Use one final every block at the top level.');
        periodUs = n.us;
        block(n.body, env, true);
        continue;
      }
      if (['input', 'output', 'state', 'let', 'fn', 'track'].includes(kind)) {
        if (!top && kind !== 'let')
          fail(at, 'Declare ports, state and functions at the top level.');
        if (exists()) fail(at, id + ' is already defined.');
        if (n.kind === 'assign') {
          const near = [...env.keys()].find((k) => similar(k, id));
          if (near) {
            const message =
              'New name “' +
              id +
              '” resembles “' +
              near +
              '”. Use let for a new name or set for an update.';
            if (options.strict) fail(at, message);
            warnings.push({ line: at.line, column: at.column, message });
          }
        }
        if (kind === 'fn') {
          const stack = [n.x];
          while (stack.length) {
            const e = stack.pop();
            if (
              e.kind === 'member' &&
              !n.params.includes(e.id) &&
              !enums.get(e.id)?.includes(e.member)
            )
              fail(e.at, 'Choose a parameter field or a declared variant.');
            if (e.kind === 'ref' && !n.params.includes(e.id))
              fail(e.at, 'Use only declared function arguments.');
            if (
              e.kind === 'call' &&
              (functions.get(e.id)?.params.length ??
                records.get(e.id)?.length ??
                arity.get(e.id)) !== e.args.length
            )
              fail(e.at, 'Unknown, recursive or invalid function call.');
            if (e.args) stack.push(...e.args);
            if (e.a) stack.push(e.a, e.b);
            if (e.x) stack.push(e.x);
          }
          functions.set(id, n);
          continue;
        }
        if (kind === 'input' || kind === 'state') {
          let v = n.x,
            sgn = 1;
          if (v.kind === 'unary' && v.op === '-') {
            v = v.x;
            sgn = -1;
          }
          if (v.kind !== 'num') fail(at, 'Defaults must be numeric literals.');
          const type = n.type || (v.real ? 'f32' : 'i32');
          if (!ranges.has(type)) fail(at, 'Unknown type ' + type + '.');
          if (v.dim && promoted(type) !== 'i32') fail(at, 'Units use integer base values.');
          const value = encode(sgn * v.value, type, at),
            r = alloc(at, promoted(type), v.dim);
          const ports = kind === 'input' ? inputs : states;
          emit(at, kind === 'input' ? 'read' : 'load', r, [], { index: ports.length });
          if (options.symbols) r.debugName = id;
          ports.push({ name: id, type, dim: v.dim, r, value, line: at.line });
          env.set(id, { r, type, ro: kind === 'input' });
          continue;
        }
        const v = evaluate(n.x, env);
        if (kind === 'track') {
          scalar(v, at);
          if (v.type !== 'i32') fail(at, 'track uses integer signals.');
          const r = alloc(at, 'i32', v.dim),
            carry = alloc(at),
            index = states.length;
          states.push(
            { name: id, r, type: 'i32', dim: v.dim, value: 0 },
            { name: '$' + id, r: carry, type: 'i32', dim: '', value: 0, hidden: true },
          );
          emit(at, 'load', r, [], { index });
          emit(at, 'load', carry, [], { index: index + 1 });
          if (options.symbols) r.debugName = id;
          emit(at, 'track', r, [v, carry], { n: n.n });
          outputs.push({ name: id, type: 'i32', dim: v.dim, r });
          env.set(id, { r, ro: true });
          continue;
        }
        if (v.fields) {
          if (n.type || kind !== 'let') fail(at, 'Store a struct in an untyped local.');
          env.set(id, { r: v, ro: true });
          continue;
        }
        if (v.shape) {
          if (n.type || kind !== 'let') fail(at, 'Only untyped locals hold tensors.');
          env.set(id, { r: v, ro: true });
          continue;
        }
        const type = n.type || v.type;
        if (!ranges.has(type)) fail(at, 'Unknown type ' + type + '.');
        const r = alloc(at, promoted(type), v.dim);
        if (options.symbols) r.debugName = id;
        assign(at, r, v, type);
        env.set(id, { r, type });
        if (kind === 'output') outputs.push({ name: id, type, dim: v.dim, r });
      } else if (kind === 'set') {
        const slot = env.get(id);
        if (!slot || slot.ro) fail(at, 'Cannot update ' + id + '. Use a declared mutable value.');
        assign(at, slot.r, read(n.x), slot.type);
      } else if (kind === 'if') {
        const branch = emit(at, 'jz', null, [read(n.x)]);
        block(n.yes, new Map(env));
        const skip = n.no.length ? emit(at, 'jmp', null) : null;
        branch.target = ops.length;
        if (skip) {
          block(n.no, new Map(env));
          skip.target = ops.length;
        }
      } else if (kind === 'repeat') {
        const count = alloc(at);
        assign(at, count, integer(read(n.x), at), 'i32');
        emit(at, 'count', null, [count]);
        const index = literal(at, 0),
          one = literal(at, 1);
        delete index.value;
        const local = new Map(env);
        if (id) {
          if (exists()) fail(at, 'Choose a new index name.');
          if (options.symbols) index.debugName = id;
          local.set(id, { r: index, ro: true });
        }
        const start = ops.length,
          branch = emit(at, 'jz', null, [compute(at, '<', [index, count])]);
        block(n.body, local);
        emit(at, '+', index, [index, one]);
        emit(at, 'jmp', null, [], { target: start });
        branch.target = ops.length;
      } else emit(at, kind === 'check' ? 'check' : 'trace', null, [read(n.x)], { label: n.label });
    }
  }
  block(ast, new Map(), true);
  const p = { inputs, states, outputs, ops, regs, warnings, periodUs, modules };
  p.layout = layout(p, options);
  return p;
}
module.exports = { compile, arity };

};
mods["./c99"] = (module,require)=>{
'use strict';
const { ranges } = require('./math');
const cname = (p, i) => 'p' + i + (/^[a-zA-Z0-9_]+$/.test(p.name) ? '_' + p.name.slice(0, 22) : '');
const ctypes = {
  i8: 'int8_t',
  u8: 'uint8_t',
  i16: 'int16_t',
  u16: 'uint16_t',
  i32: 'int32_t',
  q16: 'int32_t',
  f32: 'float',
};
const lit = (n, type) =>
  type === 'f32' ? n.toExponential(9) + 'f' : n === -2147483648 ? 'INT32_MIN' : String(n);
function generateC(p, { sparse = true } = {}) {
  const code = [
    '/* Rai ' +
      require('./package.json').version +
      '. Q16.16 fields use signed raw integer storage. */',
    '#define RAI_SCRATCH_BYTES ' + p.layout.scratchBytes + 'UL',
    '#define RAI_CONSTANT_BYTES ' + p.layout.constantBytes + 'UL',
    '#define RAI_SCRATCH_WORDS ' + p.layout.words + 'UL',
    '#include <stdint.h>',
    '#include <float.h>',
    '#ifndef RAI_TRACE',
    '#define RAI_TRACE(line, value) ((void)(value))',
    '#endif',
    '#define RAI_PERIOD_US ' + p.periodUs + 'UL',
  ];
  const line = (s) => code.push(s),
    put = (s) => line('    ' + s);
  if (p.ops.some((o) => o.op === 'softmax')) line('#include <math.h>');
  line('typedef union { int32_t i; float f; } RaiSlot;');
  if (p.ops.some((o) => o.op === 'matmul' && o.to.type === 'i32')) {
    line('#ifdef RAI_ACCEL_I8');
    line(
      'int32_t RAI_ACCEL_I8(const RaiSlot*,const RaiSlot*,RaiSlot*,uint32_t,uint32_t,uint32_t);',
    );
    line('#endif');
  }
  if (p.ops.some((o) => o.op === 'half' || o.op === 'quantize')) {
    line('static int32_t rai_round_even(float x){');
    put('float a=x<0?-x:x; int32_t n=(int32_t)a; float f=a-(float)n;');
    put('if(f>0.5f || (f==0.5f && (n&1)))++n;');
    put('return x<0?-n:n;');
    line('}');
  }
  for (const [type, fields] of [
    ['Inputs', p.inputs],
    ['Outputs', p.outputs],
    ['State', p.states],
  ]) {
    line('typedef struct {');
    fields.forEach((x, i) =>
      put(ctypes[x.type] + ' ' + cname(x, i) + ';' + (x.dim ? ' /* ' + x.dim + ' */' : '')),
    );
    if (!fields.length) put('uint8_t unused;');
    line('} Rai' + type + ';');
  }
  for (const [name, list] of [
    ['INPUTS', p.inputs],
    ['STATE', p.states],
  ])
    line(
      '#define RAI_DEFAULT_' +
        name +
        ' { ' +
        (list.map((x) => lit(x.value, x.type)).join(', ') || 0) +
        ' }',
    );
  line('int32_t rai_tick(const RaiInputs *in, RaiOutputs *out, RaiState *state);');
  line(
    'int32_t rai_tick_into(const RaiInputs *in, RaiOutputs *out, RaiState *state, RaiSlot *r, uint32_t words) {',
  );
  put('if (!in || !out || !state || !r) return -2;');
  put('if (words < RAI_SCRATCH_WORDS) return -3;');
  put(
    'typedef char RaiStorageCheck[sizeof(RaiSlot)*RAI_SCRATCH_WORDS==RAI_SCRATCH_BYTES ? 1 : -1];',
  );
  put('(void)sizeof(RaiStorageCheck);');
  put('int64_t w=0; uint32_t fuel=1000000UL;');
  put('(void)w; (void)fuel; (void)r; (void)in; (void)out; (void)state;');
  const { constants, owners, optimized } = p.layout;
  const data = new Map();
  for (const o of p.ops) {
    if (o.op !== 'data' || !constants[o.to.i]) continue;
    data.set(o.to.i, o.values);
    if (owners[o.to.i] !== o.to.i) continue;
    put(
      'static const ' +
        ctypes[constants[o.to.i]] +
        ' rai_d' +
        o.to.i +
        '[] = {' +
        o.values.map((x) => lit(x, o.to.type)).join(', ') +
        '};',
    );
    put('(void)rai_d' + o.to.i + ';');
  }
  const ref = (x) =>
    constants[x.i]
      ? 'rai_d' + owners[x.i] + '[0]'
      : 'r[' + p.layout.slot[x.i] + '].' + (x.type === 'f32' ? 'f' : 'i');
  const lane = (x, i) =>
    constants[x.i]
      ? 'rai_d' + owners[x.i] + '[' + i + ']'
      : 'r[' + p.layout.slot[x.i] + '+(' + i + ')].' + (x.type === 'f32' ? 'f' : 'i');
  const targets = new Set(p.ops.map((x) => x.target));
  const finite = (x) => '!(' + x + ' >= -FLT_MAX && ' + x + ' <= FLT_MAX)';
  p.ops.forEach((o, ix) => {
    const { op, to, args } = o,
      [a, b, c] = args.map(ref),
      [A, B] = args,
      d = to ? ref(to) : null;
    const assign = (x) => put(d + ' = ' + x + ';');
    const guard = (x) => put('if (' + x + ') return ' + o.line + ';');
    function wide(x) {
      put('w = ' + x + ';');
      guard('w < INT32_MIN || w > INT32_MAX');
      assign('(int32_t)w');
    }
    function range(x, lo, hi) {
      guard(x + ' < (' + lo + ') || ' + x + ' > ' + hi);
    }
    function loop(n, body) {
      put('for (uint32_t j=0; j<' + n + 'U; ++j) {');
      body();
      put('}');
    }
    if (targets.has(ix)) line('L' + ix + ':');
    put('/* ' + op + ' at line ' + o.line + ' */');
    const cost = o.cost ?? to?.count ?? 1;
    guard('fuel < ' + cost + 'U');
    put('fuel -= ' + cost + 'U;');
    switch (op) {
      case 'read':
      case 'load': {
        const input = op === 'read',
          ports = input ? p.inputs : p.states;
        assign((input ? 'in' : 'state') + '->' + cname(ports[o.index], o.index));
        break;
      }
      case 'store':
        if (['i8', 'i16', 'u8', 'u16'].includes(o.width)) range(a, ...ranges.get(o.width));
        assign(a);
        break;
      case 'lit':
        assign(lit(o.value, to.type));
        break;
      case 'track':
        put('w=(int64_t)' + d + ' * ' + (o.n - 1) + ' + ' + a + ' + ' + b + ';');
        assign('(int32_t)(w / ' + o.n + ')');
        put(b + '=(int32_t)(w % ' + o.n + ');');
        break;
      case 'neg':
        if (to.type === 'f32') assign('-' + a);
        else wide('-(int64_t)' + a);
        break;
      case 'bool':
        assign('!!' + a);
        break;
      case 'not':
        assign('!' + a);
        break;
      case '<':
      case '>':
      case '<=':
      case '>=':
      case '==':
      case '!=':
        assign(a + ' ' + op + ' ' + b);
        break;
      case '+':
      case '-':
      case '*':
      case '/':
      case '%': {
        if (op === '/' || op === '%') guard(b + ' == 0');
        if (to.type === 'f32') assign(a + ' ' + op + ' ' + b);
        else if (to.type === 'q16' && op === '*') wide('(int64_t)' + a + ' * ' + b + ' / 65536LL');
        else if (to.type === 'q16' && op === '/') wide('(int64_t)' + a + ' * 65536LL / ' + b);
        else wide('(int64_t)' + a + ' ' + op + ' ' + b);
        break;
      }
      case 'raw':
        assign(a);
        break;
      case 'cast': {
        if (to.type === A.type) assign(a);
        else if (to.type === 'f32') assign('(float)' + a + (A.type === 'q16' ? ' / 65536.0f' : ''));
        else if (A.type === 'f32') {
          const scale = to.type === 'q16' ? '65536.0' : '1.0';
          guard(
            '(double)' +
              a +
              ' * ' +
              scale +
              ' >= 2147483648.0 || (double)' +
              a +
              ' * ' +
              scale +
              ' < -2147483648.0',
          );
          assign('(int32_t)((double)' + a + ' * ' + scale + ')');
        } else if (to.type === 'q16') wide('(int64_t)' + a + ' * 65536LL');
        else assign(a + ' / 65536L');
        break;
      }
      case 'band':
      case 'bor':
      case 'bxor':
        range(a, 0, 65535);
        range(b, 0, 65535);
        assign(a + { band: ' & ', bor: ' | ', bxor: ' ^ ' }[op] + b);
        break;
      case 'shl':
      case 'shr':
        range(a, 0, 65535);
        range(b, 0, 15);
        assign('(int32_t)(((uint32_t)' + a + (op === 'shl' ? ' << ' : ' >> ') + b + ') & 65535UL)');
        break;
      case 'sat8':
      case 'sat_i8': {
        const [lo, hi] = ranges.get(op === 'sat8' ? 'u8' : 'i8');
        assign(
          a + ' < ' + lo + ' ? ' + lo + ' : (' + a + ' > ' + hi + ' ? ' + hi + ' : ' + a + ')',
        );
        break;
      }
      case 'mac8':
        range(b, -128, 127);
        range(c, -128, 127);
        wide('(int64_t)' + a + ' + (int64_t)' + b + ' * ' + c);
        break;
      case 'pack':
        args.forEach((x, i) => put(lane(to, i) + ' = ' + ref(x) + ';'));
        break;
      case 'data':
        if (constants[to.i]) break;
        put(
          '{ static const ' +
            ctypes[to.type] +
            ' data[] = {' +
            o.values.map((x) => lit(x, to.type)).join(', ') +
            '};',
        );
        loop(to.count, () => put(lane(to, 'j') + ' = data[j];'));
        put('}');
        break;
      case 'half':
      case 'quantize':
      case 'dequantize': {
        if (op !== 'half') guard(b + ' <= 0.0f');
        loop(A.count || 1, () => {
          const x = lane(A, 'j'),
            y = lane(to, 'j');
          if (op === 'half') {
            put('float x=' + x + '; float mag=x<0?-x:x;');
            guard('mag>=65520.0f');
            put('float q=0x1p-24f; while(mag>=2048.0f*q)q*=2.0f;');
            put(y + '=(float)rai_round_even(x/q)*q;');
          } else if (op === 'quantize') {
            put('double ratio=(double)' + x + '/(double)' + b + ';');
            put(y + '=ratio<=-128.0?-128:(ratio>=127.0?127:rai_round_even((float)ratio));');
          } else {
            if (constants[A.i] !== 'i8') range(x, -128, 127);
            put(y + '=(float)' + x + '*' + b + ';');
            guard(finite(y));
          }
        });
        break;
      }
      case 'softmax': {
        put('{ float top=' + a + '; float total=0;');
        loop(A.count, () => put('if(' + lane(A, 'j') + '>top)top=' + lane(A, 'j') + ';'));
        loop(A.count, () => {
          put('double diff=(double)' + lane(A, 'j') + '-top;');
          put(lane(to, 'j') + '=diff < -104.0 ? 0.0f : expf((float)diff);');
          put('total+=' + lane(to, 'j') + ';');
        });
        loop(A.count, () => put(lane(to, 'j') + '/=total;'));
        put('}');
        break;
      }
      case 'bias':
        loop(A.count, () => {
          const y = lane(to, 'j'),
            left = lane(A, 'j'),
            right = lane(B, 'j');
          if (A.type === 'f32') {
            put(y + '=' + left + '+' + right + ';');
            guard(finite(y));
          } else {
            put('w=(int64_t)' + left + '+' + right + ';');
            guard('w<INT32_MIN || w>INT32_MAX');
            put(y + '=(int32_t)w;');
          }
        });
        break;
      case 'transpose':
        loop(to.count, () =>
          put(
            lane(to, 'j') +
              '=' +
              lane(A, '(j%' + o.rows + 'U)*' + o.cols + 'U+j/' + o.rows + 'U') +
              ';',
          ),
        );
        break;
      case 'conv1d':
      case 'maxpool1d': {
        const conv = op === 'conv1d',
          fp = A.type === 'f32',
          start = 'j*' + o.stride + 'U';
        if (conv && !fp)
          for (const x of [A, B])
            if (constants[x.i] !== 'i8') loop(x.count, () => range(lane(x, 'j'), -128, 127));
        loop(to.count, () => {
          const x = lane(A, start + '+k');
          put((fp ? 'float' : 'int32_t') + ' total=' + (conv ? '0' : lane(A, start)) + ';');
          put('for(uint32_t k=' + (conv ? 0 : 1) + '; k<' + o.width + 'U; ++k){');
          if (!conv) put('if(' + x + '>total)total=' + x + ';');
          else if (fp) {
            put('volatile float product=' + x + '*' + lane(B, 'k') + '; total+=product;');
            guard(finite('total'));
          } else put('total+=' + x + '*' + lane(B, 'k') + ';');
          put('}');
          put(lane(to, 'j') + '=total;');
        });
        break;
      }
      case 'matmul': {
        const fp = A.type === 'f32';
        if (!fp) {
          // A lane is reused in several products. Validate it once per operand.
          // The compiler caps k at 4096, so every valid INT8 dot product fits i32.
          if (!optimized) put('#ifdef RAI_ACCEL_I8');
          for (const src of [A, B]) {
            if (constants[src.i] !== 'i8') loop(src.count, () => range(lane(src, 'j'), -128, 127));
          }
          if (optimized) put('#ifdef RAI_ACCEL_I8');
          put('{');
          // Keep the existing accelerator ABI. Adapters take contiguous 32-bit slots.
          for (const id of new Set([A.i, B.i])) {
            if (data.has(id))
              put(
                'static const RaiSlot wide' +
                  id +
                  '[] = {' +
                  data
                    .get(id)
                    .map((x) => '{' + lit(x, 'i32') + '}')
                    .join(', ') +
                  '};',
              );
          }
          const ptr = (x) => (data.has(x.i) ? 'wide' + x.i : '&r[' + p.layout.slot[x.i] + ']');
          guard('RAI_ACCEL_I8(' + [ptr(A), ptr(B), ptr(to), o.m, o.k, o.cols].join(',') + ')!=0');
          put('}');
          put('#else');
        }
        put('for (uint32_t i=0; i<' + o.m + 'U; ++i) {');
        // Bound emitted code size. Preserve the original fuel charge and validate
        // every source lane, even lanes with zero weight. FP32 order is unchanged.
        const weights =
          sparse &&
          !fp &&
          o.cols <= 32 &&
          B.count <= 256 &&
          constants[B.i] === 'i8' &&
          data.get(B.i);
        if (weights && weights.filter(Boolean).length * 4 <= weights.length) {
          put('/* sparse INT8 projection */');
          for (let j = 0; j < o.cols; j++) {
            const terms = [];
            for (let k = 0; k < o.k; k++) {
              const weight = weights[k * o.cols + j];
              if (weight) terms.push(lane(A, 'i*' + o.k + '+' + k) + ' * (' + weight + ')');
            }
            put(lane(to, 'i*' + o.cols + '+' + j) + ' = ' + (terms.join(' + ') || '0') + ';');
          }
        } else if (optimized && !fp && o.cols >= 4) {
          // Contiguous reads from each weight row, independent output columns.
          const y = lane(to, 'i*' + o.cols + '+j');
          // Shapes are nonempty. Seed from row zero to avoid a library memset
          // on freestanding targets that do not provide the C runtime.
          loop(o.cols, () => put(y + '=' + lane(A, 'i*' + o.k) + '*' + lane(B, 'j') + ';'));
          put('for(uint32_t k=1; k<' + o.k + 'U; ++k){');
          put('const int32_t x=' + lane(A, 'i*' + o.k + '+k') + ';');
          loop(o.cols, () => put(y + '+=x*' + lane(B, 'k*' + o.cols + '+j') + ';'));
          put('}');
        } else
          loop(o.cols, () => {
            put((fp ? 'float' : 'int32_t') + ' total=0;');
            put('for(uint32_t k=0; k<' + o.k + 'U; ++k){');
            const left = lane(A, 'i*' + o.k + '+k'),
              right = lane(B, 'k*' + o.cols + '+j');
            if (fp) {
              put('volatile float product=' + left + '*' + right + '; total+=product;');
              guard(finite('total'));
            } else {
              if (!optimized) {
                range(left, -128, 127);
                range(right, -128, 127);
              }
              put('total += ' + left + ' * ' + right + ';');
            }
            put('}');
            put(lane(to, 'i*' + o.cols + '+j') + ' = total;');
          });
        put('}');
        if (!fp) put('#endif');
        break;
      }
      case 'sum':
        assign('0');
        loop(A.count, () => {
          if (A.type === 'f32') {
            put(d + '+=' + lane(A, 'j') + ';');
            guard(finite(d));
          } else wide('(int64_t)' + d + ' + ' + lane(A, 'j'));
        });
        break;
      case 'at':
        range(b, 0, A.count - 1);
        assign(lane(A, b));
        break;
      case 'argmax':
        assign('0');
        loop(A.count, () =>
          put('if (' + lane(A, 'j') + ' > ' + lane(A, d) + ') ' + d + '=(int32_t)j;'),
        );
        break;
      case 'relu':
        if (A.shape)
          loop(A.count, () =>
            put(lane(to, 'j') + ' = ' + lane(A, 'j') + ' < 0 ? 0 : ' + lane(A, 'j') + ';'),
          );
        else assign(a + ' < 0 ? 0 : ' + a);
        break;
      case 'trace':
        put(
          'RAI_TRACE(' +
            o.line +
            ', ' +
            (A.type === 'q16' ? '((double)' + a + '/65536.0)' : a) +
            ');',
        );
        break;
      case 'count':
        range(a, 0, 1024);
        break;
      case 'check':
        guard('!' + a);
        break;
      case 'jz':
      case 'jnz':
      case 'jmp':
        put(
          (op === 'jmp' ? '' : 'if (' + (op === 'jz' ? '!' : '') + a + ') ') +
            'goto L' +
            o.target +
            ';',
        );
        break;
      default:
        throw Error('Unsupported instruction ' + op);
    }
    if (to?.type === 'f32') guard(finite(d));
  });
  if (targets.has(p.ops.length)) line('L' + p.ops.length + ':');
  for (const [name, list] of [
    ['out', p.outputs],
    ['state', p.states],
  ])
    list.forEach((x, i) =>
      put(name + '->' + cname(x, i) + ' = (' + ctypes[x.type] + ')' + ref(x.r) + ';'),
    );
  put('return 0;');
  line('}');
  line('int32_t rai_tick(const RaiInputs *in, RaiOutputs *out, RaiState *state) {');
  put('RaiSlot scratch[RAI_SCRATCH_WORDS];');
  put('return rai_tick_into(in, out, state, scratch, RAI_SCRATCH_WORDS);');
  line('}');
  line(
    'int32_t rai_step(const RaiInputs *in, RaiOutputs *out) { RaiState s = RAI_DEFAULT_STATE; return rai_tick(in, out, &s); }',
  );
  if (p.periodUs)
    line(`
typedef struct { uint32_t last; uint8_t started; } RaiClock;
/* 0 committed, -1 not due, positive source line on failure. Poll at least once per counter wrap. */
int32_t rai_poll(uint32_t now, RaiClock *clock, const RaiInputs *in, RaiOutputs *out, RaiState *state, uint32_t *missed) {
    if (!clock || !in || !out || !state || !missed) return -2;
    uint32_t elapsed = now - clock->last;
    *missed = 0;
    if (clock->started && elapsed < RAI_PERIOD_US) return -1;
    int32_t err = rai_tick(in, out, state);
    if (err) return err;
    if (clock->started) *missed = elapsed / RAI_PERIOD_US - 1;
    clock->last = clock->started ? now - elapsed % RAI_PERIOD_US : now;
    clock->started = 1;
    return 0;
}`);
  return code.join('\n') + '\n';
}
module.exports = { cname, ctypes, generateC };

};
mods["./sdk"] = (module,require)=>{
'use strict';
const { generateC } = require('./c99');

// Emit a single translation unit so simple microcontroller projects need no linker setup.
function sdk(p) {
  return `#ifndef RAI_DEVICE_H
#define RAI_DEVICE_H
${generateC(p)}
/* Synchronous callbacks return zero for success. Fill every input on success.
   On a fault the callback owns device-specific recovery. Never retain pointers.
   Do not call rai_device_poll recursively or from concurrent contexts. */
typedef struct {
    void *context;
    int (*read)(void *, RaiInputs *);
    int (*write)(void *, const RaiOutputs *);
    void (*fault)(void *, int32_t);
} RaiIO;
typedef struct {
    RaiState state;
    uint32_t last;
    uint32_t missed;
    uint8_t started;
} RaiDevice;
#define RAI_DEVICE_INIT { RAI_DEFAULT_STATE, 0, 0, 0 }
enum { RAI_EARLY=-1, RAI_BAD_IO=-2, RAI_READ_FAILED=-3, RAI_WRITE_FAILED=-4 };
static inline int32_t rai_device_poll(RaiDevice *device, const RaiIO *io, uint32_t now) {
    if (!device || !io || !io->read || !io->write || !io->fault) return RAI_BAD_IO;
${
  p.periodUs
    ? `    uint32_t elapsed = now - device->last;
    if (device->started && elapsed < RAI_PERIOD_US) return RAI_EARLY;`
    : ''
}
    RaiInputs in = RAI_DEFAULT_INPUTS;
    RaiState pending = device->state;
    RaiOutputs out = {0};
    int32_t status = io->read(io->context, &in) ? RAI_READ_FAILED : 0;
    if (!status) status = rai_tick(&in, &out, &pending);
    if (!status && io->write(io->context, &out)) status = RAI_WRITE_FAILED;
    if (status) {
        io->fault(io->context, status);
        return status;
    }
    device->state = pending;
${
  p.periodUs
    ? `    device->missed = device->started ? elapsed / RAI_PERIOD_US - 1 : 0;
    device->last = device->started ? now - elapsed % RAI_PERIOD_US : now;`
    : `    device->missed = 0;
    device->last = now;`
}
    device->started = 1;
    return 0;
}
#endif
`;
}
module.exports = { sdk };

};
mods["./sim"] = (module,require)=>{
'use strict';
const { fail } = require('./parser');
const { math, fit, encode, decode } = require('./math');
const at = { line: 1, column: 1 };
const f = Math.fround;
function nearest(x) {
  const mag = Math.abs(x),
    base = Math.trunc(mag),
    frac = mag - base;
  return Math.sign(x) * (base + Number(frac > 0.5 || (frac === 0.5 && base & 1)));
}
function half(x, o) {
  if (Math.abs(x) >= 65520) fail(o, 'Value exceeds binary16 range.');
  let quantum = 2 ** -24;
  while (Math.abs(x) >= 2048 * quantum) quantum *= 2;
  return nearest(x / quantum) * quantum;
}

function simulate(p, overrides = {}, previous = {}, options = {}, visit) {
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides))
    fail(at, 'Expected an input record.');
  const values = new Map(),
    r = new Float64Array(p.regs),
    traces = [],
    events = [];
  for (const [raw, v] of Object.entries(overrides)) {
    const name = raw.normalize('NFC');
    if (values.has(name) || !p.inputs.some((x) => x.name === name))
      fail(at, 'Duplicate or unknown input ' + name + '.');
    values.set(name, v);
  }
  let pc = 0,
    steps = 0,
    checks = 0,
    traceCount = 0;
  while (pc < p.ops.length) {
    const o = p.ops[pc++],
      { op, to, args } = o,
      [a, b, c] = args.map((x) => r[x.i]),
      dst = to?.i,
      A = args[0],
      B = args[1];
    steps += o.cost ?? to?.count ?? 1;
    if (steps > 1000000) fail(o, 'One million operations exceeded.');
    let v;
    switch (op) {
      case 'lit':
        v = o.value;
        break;
      case 'read': {
        const x = p.inputs[o.index];
        if (options.strict && !values.has(x.name))
          fail(o, 'Missing required reading ' + x.name + '.');
        v = values.has(x.name) ? encode(values.get(x.name), x.type, o) : x.value;
        break;
      }
      case 'load': {
        const s = p.states[o.index];
        v = Object.hasOwn(previous, s.name) ? previous[s.name] : s.value;
        break;
      }
      case 'store':
        v = fit(a, o.width, o);
        break;
      case 'track': {
        const total = r[dst] * (o.n - 1) + a + b;
        v = Math.trunc(total / o.n);
        r[B.i] = total - v * o.n;
        break;
      }
      case 'data':
        r.set(o.values, dst);
        break;
      case 'pack':
        args.forEach((x, i) => (r[dst + i] = r[x.i]));
        break;
      case 'half':
      case 'quantize':
      case 'dequantize': {
        if (op !== 'half' && !(b > 0)) fail(o, 'Scale must be positive.');
        for (let j = 0; j < (A.count || 1); j++) {
          const x = r[A.i + j];
          if (op === 'half') r[dst + j] = half(x, o);
          if (op === 'quantize') r[dst + j] = nearest(Math.min(127, Math.max(-128, f(x / b))));
          if (op === 'dequantize') r[dst + j] = fit(f(fit(x, 'i8', o) * b), 'f32', o);
        }
        break;
      }
      case 'softmax': {
        let top = a,
          total = 0;
        for (let j = 1; j < A.count; j++) top = Math.max(top, r[A.i + j]);
        for (let j = 0; j < A.count; j++) {
          const delta = r[A.i + j] - top;
          r[dst + j] = delta < -104 ? 0 : f(Math.exp(f(delta)));
          total = f(total + r[dst + j]);
        }
        for (let j = 0; j < A.count; j++) r[dst + j] = f(r[dst + j] / total);
        break;
      }
      case 'bias':
        for (let j = 0; j < A.count; j++) {
          const value = r[A.i + j] + r[B.i + j];
          r[dst + j] = fit(A.type === 'f32' ? f(value) : value, A.type, o);
        }
        break;
      case 'transpose':
        for (let i = 0; i < o.rows; i++)
          for (let j = 0; j < o.cols; j++) r[dst + j * o.rows + i] = r[A.i + i * o.cols + j];
        break;
      case 'conv1d':
      case 'maxpool1d': {
        const conv = op === 'conv1d',
          fp = A.type === 'f32';
        if (conv && !fp)
          for (const x of [A, B]) for (let i = 0; i < x.count; i++) fit(r[x.i + i], 'i8', o);
        for (let j = 0; j < to.count; j++) {
          const start = A.i + j * o.stride;
          let acc = conv ? 0 : r[start];
          for (let k = conv ? 0 : 1; k < o.width; k++) {
            const x = r[start + k];
            if (!conv) {
              if (x > acc) acc = x;
            } else if (fp) acc = fit(f(acc + f(x * r[B.i + k])), 'f32', o);
            else acc += x * r[B.i + k];
          }
          r[dst + j] = acc;
        }
        break;
      }
      case 'matmul':
        for (let i = 0; i < o.m; i++)
          for (let j = 0; j < o.cols; j++) {
            let sum = 0;
            for (let k = 0; k < o.k; k++) {
              const x = r[A.i + i * o.k + k],
                y = r[B.i + k * o.cols + j];
              if (A.type === 'f32') sum = fit(f(sum + f(x * y)), 'f32', o);
              else sum += fit(x, 'i8', o) * fit(y, 'i8', o);
            }
            r[dst + i * o.cols + j] = sum;
          }
        break;
      case 'at':
        if (b < 0 || b >= A.count) fail(o, 'Lane index outside tensor.');
        v = r[A.i + b];
        break;
      case 'sum':
        v = 0;
        for (let i = 0; i < A.count; i++)
          v = fit(A.type === 'f32' ? f(v + r[A.i + i]) : v + r[A.i + i], A.type, o);
        break;
      case 'argmax':
        v = 0;
        for (let i = 1; i < A.count; i++) if (r[A.i + i] > r[A.i + v]) v = i;
        break;
      case 'relu':
        if (A.shape) {
          for (let i = 0; i < A.count; i++) r[dst + i] = Math.max(0, r[A.i + i]);
        } else v = Math.max(0, a);
        break;
      case 'jz':
        if (!a) pc = o.target;
        break;
      case 'jnz':
        if (a) pc = o.target;
        break;
      case 'jmp':
        pc = o.target;
        break;
      case 'count':
        if (a < 0 || a > 1024) fail(o, 'Repeat count must be from 0 to 1024.');
        break;
      case 'check':
        if (!a) fail(o, 'Check failed · ' + o.label);
        checks++;
        break;
      case 'trace':
        if (++traceCount <= 256)
          traces.push({ line: o.line, label: o.label, value: decode(a, A.type), unit: A.dim });
        break;
      default:
        v = math(op, a, b, c, to.type, A.type, o);
    }
    if (v !== undefined) r[dst] = v;
    if (visit) visit(o, r);
    if (options.debug && events.length < 2048)
      events.push({
        line: o.line,
        op,
        reg: dst,
        value: to
          ? to.shape
            ? Array.from(r.slice(dst, dst + Math.min(to.count, 12)))
            : decode(r[dst], to.type)
          : undefined,
      });
  }
  const raw = Object.fromEntries(p.states.map((x) => [x.name, r[x.r.i]]));
  const state = Object.fromEntries(
    p.states.filter((s) => !s.hidden).map((s) => [s.name, decode(raw[s.name], s.type)]),
  );
  return {
    raw,
    result: {
      state,
      ports: p.outputs.map((x) => ({
        name: x.name,
        type: x.type,
        unit: x.dim,
        value: decode(r[x.r.i], x.type),
      })),
      steps,
      checks,
      traceCount,
      traces,
      events,
    },
  };
}
function machine(p, options = {}) {
  let memory = {},
    tick = 0,
    last = null;
  const snapshot = () =>
    Object.fromEntries(
      p.states
        .filter((x) => !x.hidden)
        .map((x) => [
          x.name,
          decode(Object.hasOwn(memory, x.name) ? memory[x.name] : x.value, x.type),
        ]),
    );
  function step(values = {}, commit = true) {
    const { raw, result } = simulate(p, values, memory, options);
    result.timeUs = p.periodUs ? tick * p.periodUs : null;
    result.tick = tick + 1;
    if (commit) {
      memory = raw;
      tick++;
    }
    return result;
  }
  return Object.freeze({
    tick: (values) => step(values),
    preview: (values) => step(values, false),
    snapshot,
    reset() {
      memory = {};
      tick = 0;
      last = null;
    },
    poll(now, values) {
      if (
        !p.periodUs ||
        !Number.isSafeInteger(now) ||
        now < 0 ||
        !Number.isSafeInteger(now + p.periodUs)
      )
        fail(at, 'Expected a scheduled program and a nonnegative timestamp in microseconds.');
      if (last !== null && now < last) fail(at, 'Time moved backwards.');
      if (last !== null && now - last < p.periodUs) return null;
      const skipped = last === null ? 0 : Math.floor((now - last) / p.periodUs) - 1;
      const result = step(values);
      last = last === null ? now : last + (skipped + 1) * p.periodUs;
      return { ...result, timeUs: last, missed: skipped };
    },
  });
}
module.exports = { simulate, machine };

};
mods["./inference"] = (module,require)=>{
'use strict';
const { fail } = require('./parser');
const { compile } = require('./compiler');
const { simulate } = require('./sim');

// One forward-mode derivative of a straight-line, stateless FP32 computation.
// Follow the same executed instructions instead of approximating with a step size.
function gradient(source, wrt, inputs = {}, options = {}) {
  const p = compile(source, options);
  const origin = { line: 1, column: 1 };
  if (!p.inputs.some((x) => x.name === wrt && x.type === 'f32'))
    fail(origin, 'Differentiate with respect to one f32 input.');
  if (p.states.length || p.periodUs)
    fail(origin, 'Use a stateless, unscheduled expression for grad.');
  const outputs = p.outputs.filter((x) => x.type === 'f32');
  if (!outputs.length) fail(origin, 'Expose at least one f32 output.');
  const tangent = new Float64Array(p.regs);
  function visit(o, r) {
    const { op, to, args } = o;
    if (['jmp', 'jz', 'jnz', 'half', 'quantize', 'dequantize', 'cast'].includes(op))
      fail(o, 'Unsupported gradient operation ' + op + '.');
    if (!to || to.type !== 'f32') return;
    const dst = to.i,
      A = args[0],
      B = args[1],
      x = A?.i,
      y = B?.i;
    const dx = tangent[x],
      dy = tangent[y];
    let v;
    switch (op) {
      case 'lit':
      case 'data':
        return;
      case 'read':
        v = +(p.inputs[o.index].name === wrt);
        break;
      case 'store':
      case 'raw':
        v = dx;
        break;
      case 'neg':
        v = -dx;
        break;
      case '+':
        v = dx + dy;
        break;
      case '-':
        v = dx - dy;
        break;
      case '*':
        v = dx * r[y] + r[x] * dy;
        break;
      case '/':
        v = (dx * r[y] - dy * r[x]) / (r[y] * r[y]);
        break;
      case 'pack':
        args.forEach((a, j) => (tangent[dst + j] = tangent[a.i]));
        break;
      case 'at':
        v = tangent[x + r[y]];
        break;
      case 'sum':
        v = 0;
        for (let j = 0; j < A.count; j++) v += tangent[x + j];
        break;
      case 'relu':
        for (let j = 0; j < (A.count || 1); j++)
          tangent[dst + j] = r[x + j] > 0 ? tangent[x + j] : 0;
        break;
      case 'bias':
        for (let j = 0; j < A.count; j++) tangent[dst + j] = tangent[x + j] + tangent[y + j];
        break;
      case 'transpose':
        for (let i = 0; i < o.rows; i++)
          for (let j = 0; j < o.cols; j++)
            tangent[dst + j * o.rows + i] = tangent[x + i * o.cols + j];
        break;
      case 'conv1d':
        for (let j = 0; j < to.count; j++) {
          let acc = 0;
          for (let k = 0; k < o.width; k++) {
            const a = x + j * o.stride + k,
              b = y + k;
            acc += tangent[a] * r[b] + r[a] * tangent[b];
          }
          tangent[dst + j] = acc;
        }
        break;
      case 'maxpool1d':
        for (let j = 0; j < to.count; j++) {
          const start = x + j * o.stride;
          let best = start;
          for (let k = 1; k < o.width; k++) if (r[start + k] > r[best]) best = start + k;
          tangent[dst + j] = tangent[best];
        }
        break;
      case 'matmul':
        for (let i = 0; i < o.m; i++)
          for (let j = 0; j < o.cols; j++) {
            let total = 0;
            for (let k = 0; k < o.k; k++) {
              const left = x + i * o.k + k,
                right = y + k * o.cols + j;
              total += tangent[left] * r[right] + r[left] * tangent[right];
            }
            tangent[dst + i * o.cols + j] = total;
          }
        break;
      case 'softmax': {
        let total = 0;
        for (let j = 0; j < A.count; j++) total += r[dst + j] * tangent[x + j];
        for (let j = 0; j < A.count; j++) tangent[dst + j] = r[dst + j] * (tangent[x + j] - total);
        break;
      }
      default:
        fail(o, 'No derivative for ' + op + '.');
    }
    if (v !== undefined) tangent[dst] = v;
    for (let j = 0; j < (to.count || 1); j++)
      if (!Number.isFinite(tangent[dst + j])) fail(o, 'Gradient overflow.');
  }
  simulate(p, inputs, {}, options, visit);
  return Object.fromEntries(outputs.map((x) => [x.name, tangent[x.r.i]]));
}

function kernels(src, options = {}) {
  const p = compile(src, options);
  return p.ops
    .filter((o) => o.op === 'matmul')
    .map(({ m, k, cols: n, to, line }) => {
      const t = to.type;
      const wgsl = [
        '// Row-major ' +
          m +
          'x' +
          k +
          ' times ' +
          k +
          'x' +
          n +
          '. Use ' +
          Math.ceil((m * n) / 64) +
          ' workgroups.',
        '@group(0) @binding(0) var<storage, read> lhs: array<' + t + '>;',
        '@group(0) @binding(1) var<storage, read> rhs: array<' + t + '>;',
        '@group(0) @binding(2) var<storage, read_write> result: array<' + t + '>;',
        '@compute @workgroup_size(64)',
        'fn main(@builtin(global_invocation_id) id: vec3<u32>) {',
        '  let index = id.x;',
        '  if (index >= ' + m * n + 'u) { return; }',
        '  let row = index / ' + n + 'u;',
        '  let col = index % ' + n + 'u;',
        '  var total: ' + t + ' = ' + (t === 'i32' ? '0i' : '0.0') + ';',
        '  for (var p = 0u; p < ' + k + 'u; p++) {',
        '    total += lhs[row * ' + k + 'u + p] * rhs[p * ' + n + 'u + col];',
        '  }',
        '  result[index] = total;',
        '}',
        '',
      ].join('\n');
      return { line, type: t, m, k, n, workgroups: Math.ceil((m * n) / 64), wgsl };
    });
}
module.exports = { gradient, kernels };

};
mods["./index"] = (module,require)=>{
'use strict';
const { RaiError, format, lex } = require('./parser');
const { compile } = require('./compiler');
const { machine } = require('./sim');
const { decode } = require('./math');
const { generateC, cname } = require('./c99');
const version = require('./package.json').version;
const createMachine = (src, opts = {}) => machine(compile(src, opts), opts);
const run = (src, inputs, opts) => createMachine(src, opts).tick(inputs);
const emitC = (src, opts) => generateC(compile(src, opts));
function check(src, opts) {
  const p = compile(src, opts);
  function fields(list) {
    return list.map((x, i) => ({
      name: x.name,
      type: x.type,
      cName: cname(x, i),
      unit: x.dim,
      internal: !!x.hidden,
      ...(x.value !== undefined ? { initial: decode(x.value, x.type) } : {}),
    }));
  }
  return {
    warnings: p.warnings,
    modules: p.modules,
    scratchBytes: p.layout.scratchBytes,
    constantBytes: p.layout.constantBytes,
    savedConstantBytes: p.layout.savedConstantBytes,
    optimized: p.layout.optimized,
    originalBytes: p.layout.originalBytes,
    periodUs: p.periodUs,
    instructions: p.ops.length,
    registers: p.regs,
    inputs: fields(p.inputs),
    outputs: fields(p.outputs),
    states: fields(p.states),
  };
}
const { gradient, kernels } = require('./inference');
module.exports = {
  gradient,
  kernels,
  RaiError,
  version,
  check,
  createMachine,
  emitC,
  emitSDK: (src, opts) => require('./sdk').sdk(compile(src, opts)),
  run,
  format,
  lex,
  compile,
};

};
function get(k){if(cache[k])return cache[k];const m={exports:{}};mods[k](m,get);return cache[k]=m.exports}return get("./index")})();
module.exports=Rai;
