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
